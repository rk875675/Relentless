import { z } from "https://esm.sh/zod@3";
import { createServiceClient } from "../_shared/supabase.ts";
import {
  corsHeaders,
  generateRequestId,
  errorResponse,
  successResponse,
} from "../_shared/response.ts";
import { getUser } from "../_shared/auth.ts";
import { checkRateLimit } from "../_shared/ratelimit.ts";
import {
  checkIdempotencyKey,
  storeIdempotencyKey,
} from "../_shared/idempotency.ts";
import { verifyAppleJws } from "../_shared/apple_jws.ts";
import { otidClaimedByOtherUser } from "../_shared/otid_guard.ts";
import { capturePostHogEvent, entitlementPersonSet, isSandboxEnvironment } from "../_shared/posthog.ts";
import {
  lookupSubscriptionAttribution,
  transactionAnalyticsProperties,
  type AppleTransactionInfo,
} from "../_shared/subscription_analytics.ts";
import { emitReferralRewardRelease } from "../_shared/referral_analytics.ts";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const BUNDLE_ID = "com.relentlessmentaltoughness.relentless";

const APPLE_PRODUCTION_URL =
  "https://api.storekit.itunes.apple.com/inApps/v1/subscriptions";
const APPLE_SANDBOX_URL =
  "https://api.storekit-sandbox.itunes.apple.com/inApps/v1/subscriptions";
const APPLE_PRODUCTION_TRANSACTION_URL =
  "https://api.storekit.itunes.apple.com/inApps/v1/transactions";
const APPLE_SANDBOX_TRANSACTION_URL =
  "https://api.storekit-sandbox.itunes.apple.com/inApps/v1/transactions";

/**
 * Apple App Store Server API subscription status codes.
 * https://developer.apple.com/documentation/appstoreserverapi/status
 */
const APPLE_STATUS = {
  ACTIVE: 1,
  EXPIRED: 2,
  BILLING_RETRY: 3,  // grace period — treat as active
  BILLING_GRACE: 4,  // billing grace — treat as active
  REVOKED: 5,
} as const;

const RestoreBodySchema = z.object({
  originalTransactionId: z.string().min(1).max(256),
  /** Apple-signed JWS from StoreKit. Used as a fallback when Apple's REST API is unavailable. */
  signedTransactionInfo: z.string().min(1).max(16384).optional(),
}).strict();

// ---------------------------------------------------------------------------
// Entry
// ---------------------------------------------------------------------------

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const requestId = generateRequestId();

  if (req.method !== "POST") {
    return errorResponse(405, "VALIDATION_ERROR", "Method not allowed", requestId);
  }

  const url = new URL(req.url);
  const pathMatch = url.pathname.match(/\/purchases(?:\/(.+))?$/);
  const subPath = (pathMatch?.[1] ?? "").replace(/\/$/, "");

  if (subPath !== "restore") {
    return errorResponse(404, "NOT_FOUND", "Unknown purchases path", requestId);
  }

  const supabase = createServiceClient();
  const auth = await getUser(req, supabase, requestId);
  if (!auth.ok) return auth.response;

  const rl = await checkRateLimit(auth.userId, requestId, "billing");
  if (!rl.ok) return rl.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return errorResponse(400, "VALIDATION_ERROR", "Invalid JSON body", requestId);
  }

  const parsed = RestoreBodySchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid request body",
      requestId,
    );
  }

  const { originalTransactionId, signedTransactionInfo: clientSignedTx } = parsed.data;

  const idempotencyKey = req.headers.get("Idempotency-Key");
  if (!idempotencyKey) {
    return errorResponse(400, "VALIDATION_ERROR", "Idempotency-Key header is required", requestId);
  }

  const idem = await checkIdempotencyKey(supabase, idempotencyKey, auth.userId, requestId);
  if (idem.replay) return idem.response;

  // ---------------------------------------------------------------------------
  // Apple App Store Server API verification
  // ---------------------------------------------------------------------------

  const privateKey = Deno.env.get("APPLE_IAP_PRIVATE_KEY") ?? "";
  const keyId = Deno.env.get("APPLE_IAP_KEY_ID") ?? "";
  const issuerId = Deno.env.get("APPLE_IAP_ISSUER_ID") ?? "";

  if (!privateKey || !keyId || !issuerId) {
    console.error("[purchases/restore] Apple IAP secrets not configured");
    return errorResponse(500, "INTERNAL_ERROR", "Purchase verification not configured", requestId);
  }

  let appleToken: string;
  try {
    appleToken = await buildAppleJwt(privateKey, keyId, issuerId);
  } catch (err) {
    console.error("[purchases/restore] Failed to build Apple JWT", err);
    return errorResponse(500, "INTERNAL_ERROR", "Failed to build purchase verification token", requestId);
  }

  // Try subscription status first; fall back to direct transaction lookup if
  // Superwall/StoreKit gave us a transaction id rather than an original id.
  let resolvedEntitlement: ResolvedEntitlement | null = null;
  let isSandbox = false;

  const productionResult = await fetchAppleSubscription(
    APPLE_PRODUCTION_URL,
    originalTransactionId,
    appleToken,
  );

  if (productionResult.ok) {
    resolvedEntitlement = resolveEntitlement(productionResult.data);
  } else if (productionResult.shouldTryOtherEnvironment) {
    // Try sandbox. For brand-new purchases the Apple sandbox Server API can
    // take several seconds to index the transaction — retry up to 2 extra
    // times with a 3 s delay before falling back to transaction lookup.
    let sandboxResult = await fetchAppleSubscription(
      APPLE_SANDBOX_URL,
      originalTransactionId,
      appleToken,
    );
    for (let attempt = 1; attempt <= 2 && !sandboxResult.ok && sandboxResult.shouldTryOtherEnvironment; attempt++) {
      await new Promise<void>((r) => setTimeout(r, 3000));
      sandboxResult = await fetchAppleSubscription(
        APPLE_SANDBOX_URL,
        originalTransactionId,
        appleToken,
      );
    }
    if (sandboxResult.ok) {
      resolvedEntitlement = resolveEntitlement(sandboxResult.data);
      isSandbox = true;
    } else {
      const transactionResult = await verifyViaTransactionLookup(
        originalTransactionId,
        appleToken,
      );
      if (transactionResult.ok) {
        resolvedEntitlement = transactionResult.entitlement;
        isSandbox = transactionResult.isSandbox;
      } else {
        // All Apple REST API paths failed. If the client sent the StoreKit-issued
        // signed transaction info (JWS), use it as a last-resort fallback — but
        // ONLY after cryptographically verifying Apple's signature + x5c chain.
        // An unverified JWS can be forged, so it must never grant entitlement.
        if (clientSignedTx) {
          const directResult = await resolveEntitlementFromVerifiedClientJws(clientSignedTx);
          if (directResult && directResult.entitlementStatus !== "none") {
            resolvedEntitlement = directResult;
            isSandbox = isSandboxFromVerifiedTransaction(clientSignedTx);
            console.warn("[purchases/restore] Used Apple-verified client signedTransactionInfo fallback (Apple API unavailable)", { requestId });
          }
        }
        if (!resolvedEntitlement) {
          console.error("[purchases/restore] Apple verification failed", {
            requestId,
            subscriptionStatus: sandboxResult.status,
            subscriptionErrorCode: sandboxResult.errorCode,
            transactionStatus: transactionResult.status,
            transactionErrorCode: transactionResult.errorCode,
          });
          return errorResponse(
            422,
            "VALIDATION_ERROR",
            "Purchase could not be verified with Apple",
            requestId,
          );
        }
      }
    }
  } else {
    const transactionResult = await verifyViaTransactionLookup(
      originalTransactionId,
      appleToken,
    );
    if (transactionResult.ok) {
      resolvedEntitlement = transactionResult.entitlement;
      isSandbox = transactionResult.isSandbox;
    } else {
      // All Apple REST API paths failed. Try the client-provided JWS fallback —
      // but only after verifying Apple's signature + x5c chain, so a forged
      // token can never grant an entitlement.
      if (clientSignedTx) {
        const directResult = await resolveEntitlementFromVerifiedClientJws(clientSignedTx);
        if (directResult && directResult.entitlementStatus !== "none") {
          resolvedEntitlement = directResult;
          isSandbox = isSandboxFromVerifiedTransaction(clientSignedTx);
          console.warn("[purchases/restore] Used Apple-verified client signedTransactionInfo fallback (Apple API unavailable)", { requestId });
        }
      }
      if (!resolvedEntitlement) {
        console.error("[purchases/restore] Apple verification failed", {
          requestId,
          subscriptionStatus: productionResult.status,
          subscriptionErrorCode: productionResult.errorCode,
          transactionStatus: transactionResult.status,
          transactionErrorCode: transactionResult.errorCode,
        });
        return errorResponse(
          422,
          "VALIDATION_ERROR",
          "Purchase could not be verified with Apple",
          requestId,
        );
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Determine entitlement status from Apple response
  // ---------------------------------------------------------------------------

  if (!resolvedEntitlement) {
    console.error("[purchases/restore] Apple verification did not produce entitlement", { requestId });
    return errorResponse(
      422,
      "VALIDATION_ERROR",
      "Purchase could not be verified with Apple",
      requestId,
    );
  }

  const { entitlementStatus, productId, expiresAt } = resolvedEntitlement;

  // ---------------------------------------------------------------------------
  // Update entitlements table
  // ---------------------------------------------------------------------------

  // Read the current row before overwriting: `status` detects a first-ever
  // subscription (below), and source/expires_at guard a live promo grant.
  const { data: existingEnt } = await supabase
    .from("entitlements")
    .select("status, source, expires_at, product_id, original_transaction_id")
    .eq("user_id", auth.userId)
    .maybeSingle();
  const previousStatus: string | null = existingEnt?.status ?? null;

  // A promo grant is server-authoritative and has no Apple transaction behind
  // it, so an Apple result that carries no access must never overwrite one that
  // is still live (null expires_at = lifetime). Otherwise a promo user with an
  // old lapsed Apple subscription loses the access they legitimately hold the
  // moment they tap Restore.
  //
  // A lifetime grant stays lifetime. Restore must not replace it with a
  // still-active Apple subscription: that flip would end access when Apple
  // expires, which is how a paying ambassador loses the grant they just
  // redeemed. A dated promo grant can still convert when Apple reports access.
  const promoStillLive = existingEnt?.source === "promo" &&
    (existingEnt.status === "trial" || existingEnt.status === "active") &&
    (existingEnt.expires_at === null ||
      new Date(existingEnt.expires_at).getTime() > Date.now());
  const lifetimePromo = existingEnt?.source === "promo" &&
    existingEnt.status === "active" &&
    existingEnt.expires_at === null;
  const appleGrantsAccess = entitlementStatus === "trial" ||
    entitlementStatus === "active";

  if (
    existingEnt?.original_transaction_id !== originalTransactionId &&
    await otidClaimedByOtherUser(supabase, originalTransactionId, auth.userId)
  ) {
    console.warn(
      "[purchases/restore] Refusing to attach an Apple subscription already bound to another account",
      { requestId },
    );
    const keptBody = {
      entitlement_status: existingEnt?.status ?? "none",
      product_id: existingEnt?.product_id ?? null,
    };
    await storeIdempotencyKey(supabase, idempotencyKey, auth.userId, 200, keptBody);
    return successResponse(keptBody, requestId);
  }

  if (lifetimePromo || (promoStillLive && !appleGrantsAccess)) {
    console.warn(
      "[purchases/restore] Kept live promo entitlement",
      { requestId, appleStatus: entitlementStatus, lifetimePromo },
    );
    if (lifetimePromo) {
      const { error: pendingDeleteErr } = await supabase
        .from("pending_apple_notifications")
        .delete()
        .eq("original_transaction_id", originalTransactionId);
      if (pendingDeleteErr) {
        console.warn(
          "[purchases/restore] Failed to drop pending notifications for lifetime promo",
          pendingDeleteErr,
        );
      }
    }
    const promoResponseBody = {
      entitlement_status: existingEnt!.status,
      product_id: null,
    };
    await storeIdempotencyKey(
      supabase,
      idempotencyKey,
      auth.userId,
      200,
      promoResponseBody,
    );
    return successResponse(promoResponseBody, requestId);
  }

  // Locked write. A lifetime promo that landed after the read above stays
  // lifetime. A dated promo can still convert to Apple.
  const { data: appleWrite, error: updateErr } = await supabase.rpc(
    "apply_apple_entitlement",
    {
      p_user_id: auth.userId,
      p_status: entitlementStatus,
      p_product_id: productId ?? null,
      p_write_product_id: true,
      p_original_transaction_id: originalTransactionId,
      p_set_original_transaction_id: true,
      p_expires_at: expiresAt ?? null,
      p_reset_starts_at: true,
      p_set_renewal: false,
      p_auto_renew_status: null,
      p_renewal_product_id: null,
      p_renewal_offer_identifier: null,
      p_renewal_offer_type: null,
    },
  );

  if (updateErr) {
    console.error("[purchases/restore] Failed to update entitlements", updateErr);
    return errorResponse(500, "INTERNAL_ERROR", "Failed to update entitlement", requestId);
  }

  if (appleWrite === "kept_lifetime") {
    console.warn("[purchases/restore] Kept lifetime promo that won the write race", { requestId });
    await supabase
      .from("pending_apple_notifications")
      .delete()
      .eq("original_transaction_id", originalTransactionId);
    const promoResponseBody = {
      entitlement_status: "active",
      product_id: null,
    };
    await storeIdempotencyKey(supabase, idempotencyKey, auth.userId, 200, promoResponseBody);
    return successResponse(promoResponseBody, requestId);
  }

  // Record audit event
  await supabase.from("entitlement_events").insert({
    user_id: auth.userId,
    event_type: "restore",
    product_id: productId ?? null,
    metadata: {
      original_transaction_id: originalTransactionId,
      entitlement_status: entitlementStatus,
      is_sandbox: isSandbox,
      expires_at: expiresAt ?? null,
    },
  });

  // Reconcile any Apple Server Notifications that arrived before this
  // entitlement row existed (INITIAL_BUY race condition). The authoritative
  // subscription state is already written above from Apple's API, so the
  // pending notifications are moot. Delete them and log for observability.
  const { data: pendingRows, error: pendingSelectErr } = await supabase
    .from("pending_apple_notifications")
    .select("id, notification_type, subtype, created_at")
    .eq("original_transaction_id", originalTransactionId);

  if (pendingSelectErr) {
    console.warn("[purchases/restore] Could not query pending_apple_notifications", pendingSelectErr);
  } else if (pendingRows && pendingRows.length > 0) {
    console.log("[purchases/restore] Reconciling pending Apple notifications", {
      count: pendingRows.length,
      types: pendingRows.map((p: { notification_type: string | null; subtype: string | null }) =>
        `${p.notification_type ?? "?"}/${p.subtype ?? "?"}`,
      ),
      originalTransactionId,
      requestId,
    });
    const { error: deleteErr } = await supabase
      .from("pending_apple_notifications")
      .delete()
      .eq("original_transaction_id", originalTransactionId);
    if (deleteErr) {
      console.warn("[purchases/restore] Failed to delete reconciled pending notifications", deleteErr);
    }
  }

  // ---------------------------------------------------------------------------
  // Referral reward release on the restore path (PRD 10.5.5).
  //
  // apple-notifications fires release_referral_reward when an offer-code
  // SUBSCRIBED/DID_RENEW arrives, but only when there is already an entitlement
  // row indexed to that OTID. For INITIAL_BUY the race is common: the first
  // notification arrives before /purchases/restore has run, so the handler
  // saves it to pending and no reward is released.
  //
  // We close the gap here: after the entitlement is authoritative, check
  // apple_notification_log for the earliest offerType=3 event on this OTID
  // (the actual SUBSCRIBED INITIAL_BUY) and call the same reward function.
  // The function is idempotent (ON CONFLICT DO NOTHING), so a redelivered
  // notification or a second restore never double-pays.
  // ---------------------------------------------------------------------------
  try {
    if (entitlementStatus === "active") {
    const { data: offerLog } = await supabase
      .from("apple_notification_log")
      .select("offer_identifier, offer_type, product_id")
      .eq("original_transaction_id", originalTransactionId)
      .eq("offer_type", 3)
      .not("offer_identifier", "is", null)
      .order("signed_date", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (offerLog?.offer_identifier) {
      const { data: rewardResult, error: rewardErr } = await supabase.rpc(
        "release_referral_reward",
        {
          p_invitee_user_id: auth.userId,
          p_original_transaction_id: originalTransactionId,
          p_offer_identifier: offerLog.offer_identifier,
          p_product_id: offerLog.product_id ?? productId ?? null,
        },
      );
      if (rewardErr) {
        console.error("[purchases/restore] Referral reward release failed", {
          originalTransactionId,
          offerIdentifier: offerLog.offer_identifier,
          error: rewardErr.message,
          requestId,
        });
      } else {
        console.log("[purchases/restore] Referral reward release", {
          originalTransactionId,
          offerIdentifier: offerLog.offer_identifier,
          result: rewardResult,
          requestId,
        });
      }
      await emitReferralRewardRelease({
        distinctId: auth.userId,
        rpc: rewardErr ? null : (rewardResult as { result?: string } | null),
        rpcError: rewardErr?.message ?? null,
        source: "purchases_restore",
        originalTransactionId,
        offerIdentifier: offerLog.offer_identifier,
        productId: offerLog.product_id ?? productId ?? null,
        environment: isSandbox ? "Sandbox" : "Production",
      });
    }
    }
  } catch (rewardEx) {
    // A referral problem must never break the restore response.
    console.error("[purchases/restore] Referral reward release threw", rewardEx, { requestId });
  }

  // Fire trial_started exactly once: only when transitioning from a non-active
  // state into trial or active. Re-syncs (e.g. app restarts) will see the DB
  // already at trial/active and skip the event. Person entitlement_status is
  // rewritten on every restore so a later expiry cannot leave it stuck on active.
  const isNewSubscription =
    previousStatus === null || previousStatus === "none" || previousStatus === "expired";
  const decodedTx = clientSignedTx
    ? decodeJwtPayload<AppleTransactionInfo>(clientSignedTx)
    : null;
  const attribution = await lookupSubscriptionAttribution(
    supabase,
    auth.userId,
    originalTransactionId,
  );
  const analyticsProps = {
    ...transactionAnalyticsProperties(decodedTx),
    product_id: productId ?? decodedTx?.productId ?? null,
    original_transaction_id: originalTransactionId,
    is_sandbox: isSandbox,
    is_trial: entitlementStatus === "trial",
    ...attribution,
    $set: entitlementPersonSet(entitlementStatus),
  };
  if (isNewSubscription && (entitlementStatus === "trial" || entitlementStatus === "active")) {
    await capturePostHogEvent(auth.userId, "trial_started", analyticsProps);
  } else {
    await capturePostHogEvent(auth.userId, "$set", {
      is_sandbox: isSandbox,
      $set: entitlementPersonSet(entitlementStatus),
    });
  }

  const responseBody = {
    entitlement_status: entitlementStatus,
    product_id: productId ?? null,
  };

  await storeIdempotencyKey(supabase, idempotencyKey, auth.userId, 200, responseBody);

  return successResponse(responseBody, requestId);
});

// ---------------------------------------------------------------------------
// Apple JWT builder (App Store Server API — ES256)
// ---------------------------------------------------------------------------

async function buildAppleJwt(
  privateKeyPem: string,
  keyId: string,
  issuerId: string,
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);

  const header = { alg: "ES256", kid: keyId, typ: "JWT" };
  const payload = {
    iss: issuerId,
    iat: now,
    exp: now + 3600,
    aud: "appstoreconnect-v1",
    bid: BUNDLE_ID,
  };

  const encode = (obj: unknown) =>
    btoa(JSON.stringify(obj)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

  const headerB64 = encode(header);
  const payloadB64 = encode(payload);
  const signingInput = `${headerB64}.${payloadB64}`;

  const keyDer = pemToDer(privateKeyPem);
  const cryptoKey = await crypto.subtle.importKey(
    "pkcs8",
    keyDer,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );

  const signatureBuffer = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    cryptoKey,
    new TextEncoder().encode(signingInput),
  );

  const signatureB64 = btoa(String.fromCharCode(...new Uint8Array(signatureBuffer)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

  return `${signingInput}.${signatureB64}`;
}

function pemToDer(pem: string): ArrayBuffer {
  const b64 = pem
    .replace(/-----BEGIN PRIVATE KEY-----/, "")
    .replace(/-----END PRIVATE KEY-----/, "")
    .replace(/\s/g, "");
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

// ---------------------------------------------------------------------------
// Apple API fetch
// ---------------------------------------------------------------------------

type AppleSubscriptionResponse = {
  data?: Array<{
    lastTransactions?: Array<{
      status: number;
      productId?: string;
      expiresDate?: number;
      signedTransactionInfo?: string;
    }>;
  }>;
};

type ResolvedEntitlement = {
  entitlementStatus: string;
  productId: string | null;
  expiresAt: string | null;
};

type FetchResult =
  | { ok: true; data: AppleSubscriptionResponse }
  | {
      ok: false;
      shouldTryOtherEnvironment: boolean;
      status: number;
      errorCode?: string;
    };

type TransactionFetchResult =
  | { ok: true; signedTransactionInfo: string }
  | { ok: false; shouldTryOtherEnvironment: boolean; status: number; errorCode?: string };

async function fetchAppleSubscription(
  baseUrl: string,
  originalTransactionId: string,
  token: string,
): Promise<FetchResult> {
  const res = await fetch(`${baseUrl}/${originalTransactionId}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (res.status === 200) {
    const data = await res.json() as AppleSubscriptionResponse;
    return { ok: true, data };
  }

  // Sandbox transactions queried against production can return different 404
  // bodies across StoreKit/App Store Server API paths. Any production 404 is
  // safe to retry against sandbox; sandbox failures still return false.
  if (res.status === 404) {
    let errCode: string | undefined;
    try {
      const body = await res.json() as { errorCode?: number | string };
      errCode = body.errorCode == null ? undefined : String(body.errorCode);
    } catch { /* noop */ }
    return { ok: false, shouldTryOtherEnvironment: true, status: res.status, errorCode: errCode };
  }

  return { ok: false, shouldTryOtherEnvironment: false, status: res.status };
}

async function fetchAppleTransaction(
  baseUrl: string,
  transactionId: string,
  token: string,
): Promise<TransactionFetchResult> {
  const res = await fetch(`${baseUrl}/${transactionId}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (res.status === 200) {
    const data = await res.json() as { signedTransactionInfo?: string };
    if (typeof data.signedTransactionInfo === "string" && data.signedTransactionInfo.length > 0) {
      return { ok: true, signedTransactionInfo: data.signedTransactionInfo };
    }
    return { ok: false, shouldTryOtherEnvironment: false, status: res.status };
  }

  if (res.status === 404) {
    let errCode: string | undefined;
    try {
      const body = await res.json() as { errorCode?: number | string };
      errCode = body.errorCode == null ? undefined : String(body.errorCode);
    } catch { /* noop */ }
    return { ok: false, shouldTryOtherEnvironment: true, status: res.status, errorCode: errCode };
  }

  return { ok: false, shouldTryOtherEnvironment: false, status: res.status };
}

async function verifyViaTransactionLookup(
  transactionId: string,
  token: string,
): Promise<
  | { ok: true; entitlement: ResolvedEntitlement; isSandbox: boolean }
  | { ok: false; status: number; errorCode?: string }
> {
  const productionResult = await fetchAppleTransaction(
    APPLE_PRODUCTION_TRANSACTION_URL,
    transactionId,
    token,
  );
  if (productionResult.ok) {
    return {
      ok: true,
      entitlement: resolveEntitlementFromSignedTransaction(productionResult.signedTransactionInfo),
      isSandbox: false,
    };
  }
  if (!productionResult.shouldTryOtherEnvironment) {
    return { ok: false, status: productionResult.status, errorCode: productionResult.errorCode };
  }

  const sandboxResult = await fetchAppleTransaction(
    APPLE_SANDBOX_TRANSACTION_URL,
    transactionId,
    token,
  );
  if (sandboxResult.ok) {
    return {
      ok: true,
      entitlement: resolveEntitlementFromSignedTransaction(sandboxResult.signedTransactionInfo),
      isSandbox: true,
    };
  }
  return { ok: false, status: sandboxResult.status, errorCode: sandboxResult.errorCode };
}

// ---------------------------------------------------------------------------
// Entitlement resolution from Apple response
// ---------------------------------------------------------------------------

function resolveEntitlement(data: AppleSubscriptionResponse): ResolvedEntitlement {
  const transactions = data.data?.[0]?.lastTransactions ?? [];

  // Find most recent transaction — prefer active/grace states
  const sorted = [...transactions].sort((a, b) => {
    const priority = (s: number) =>
      s === APPLE_STATUS.ACTIVE || s === APPLE_STATUS.BILLING_GRACE || s === APPLE_STATUS.BILLING_RETRY
        ? 0
        : 1;
    return priority(a.status) - priority(b.status);
  });

  const tx = sorted[0];
  if (!tx) {
    return { entitlementStatus: "none", productId: null, expiresAt: null };
  }

  const isActive =
    tx.status === APPLE_STATUS.ACTIVE ||
    tx.status === APPLE_STATUS.BILLING_GRACE ||
    tx.status === APPLE_STATUS.BILLING_RETRY;

  // productId and expiresDate live inside the signedTransactionInfo JWS,
  // not at the top level of the subscription status response.
  const txPayload = tx.signedTransactionInfo
    ? decodeJwtPayload<AppleTransactionPayload>(tx.signedTransactionInfo)
    : null;

  const productId = tx.productId ?? txPayload?.productId ?? null;
  const expiresAt = tx.expiresDate
    ? new Date(tx.expiresDate).toISOString()
    : txPayload?.expiresDate
      ? new Date(txPayload.expiresDate).toISOString()
      : null;

  return {
    entitlementStatus: isActive
      ? isFreeTrialTransaction(tx.signedTransactionInfo)
        ? "trial"
        : "active"
      : "expired",
    productId,
    expiresAt,
  };
}

type AppleTransactionPayload = AppleTransactionInfo;

/**
 * Apple-authenticated path for the client-provided StoreKit JWS fallback.
 *
 * Unlike Apple's REST API responses (which arrive over Apple's authenticated
 * TLS endpoint), the client-supplied JWS is attacker-controllable. We therefore
 * verify the ES256 signature and the x5c certificate chain against Apple's
 * pinned root BEFORE trusting any claim. Returns null when the JWS is not
 * genuinely Apple-signed, so a forged token can never grant an entitlement.
 */
async function resolveEntitlementFromVerifiedClientJws(
  signedTransactionInfo: string,
): Promise<ResolvedEntitlement | null> {
  const verified = await verifyAppleJws<AppleTransactionPayload>(signedTransactionInfo);
  if (!verified.ok) return null;
  if (verified.payload.bundleId !== BUNDLE_ID) return null;
  return resolveEntitlementFromSignedTransaction(signedTransactionInfo);
}

function resolveEntitlementFromSignedTransaction(signedTransactionInfo: string): ResolvedEntitlement {
  const payload = decodeJwtPayload<AppleTransactionPayload>(signedTransactionInfo);
  if (!payload || payload.bundleId !== BUNDLE_ID) {
    return { entitlementStatus: "none", productId: null, expiresAt: null };
  }

  const expiresAt = payload.expiresDate
    ? new Date(payload.expiresDate).toISOString()
    : null;
  const isActive = payload.expiresDate ? payload.expiresDate > Date.now() : false;

  return {
    entitlementStatus: isActive
      ? isFreeTrialTransaction(signedTransactionInfo)
        ? "trial"
        : "active"
      : "expired",
    productId: payload.productId ?? null,
    expiresAt,
  };
}

function isFreeTrialTransaction(signedTransactionInfo?: string): boolean {
  if (!signedTransactionInfo) return false;

  const payload = decodeJwtPayload<AppleTransactionPayload>(signedTransactionInfo);
  if (!payload) return false;

  return (
    payload.isTrialPeriod === true ||
    payload.is_trial_period === true ||
    payload.offerDiscountType?.toUpperCase() === "FREE_TRIAL"
  );
}

/** Environment claim from a JWS that has already passed signature verification. */
function isSandboxFromVerifiedTransaction(signedTransactionInfo: string): boolean {
  const payload = decodeJwtPayload<{ environment?: unknown }>(signedTransactionInfo);
  return typeof payload?.environment === "string" && isSandboxEnvironment(payload.environment);
}

function decodeJwtPayload<T>(jwt: string): T | null {
  const payload = jwt.split(".")[1];
  if (!payload) return null;

  try {
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(
      normalized.length + ((4 - (normalized.length % 4)) % 4),
      "=",
    );
    return JSON.parse(atob(padded)) as T;
  } catch {
    return null;
  }
}
