import { createServiceClient } from "../_shared/supabase.ts";
import { verifyAppleJws, type AppleJwsResult } from "../_shared/apple_jws.ts";
import { capturePostHogEvent, entitlementPersonSet } from "../_shared/posthog.ts";
import {
  countRenewalNumber,
  lookupSubscriptionAttribution,
  resolveUserByAppAccountToken,
  transactionAnalyticsProperties,
  type AppleTransactionInfo,
} from "../_shared/subscription_analytics.ts";
import {
  emitReferralRewardRelease,
  emitSharerRewardApplied,
  isSandboxEnvironment,
} from "../_shared/referral_analytics.ts";

// ---------------------------------------------------------------------------
// Apple App Store Server Notifications v2 — PostHog proxy
//
// This function sits BETWEEN Apple and Superwall:
//   Apple → this function → (1) PostHog events  (2) forward raw body to Superwall
//
// Set ONE URL in App Store Connect → Subscriptions → App Store Server Notifications
// for both Production and Sandbox:
//   https://tnetahaviblrrjixzvbd.supabase.co/functions/v1/apple-notifications
//
// Supabase secrets required (all already set):
//   POSTHOG_API_KEY              — PostHog project API key
//   POSTHOG_HOST                 — PostHog ingest host
//   SUPERWALL_APPLE_WEBHOOK_URL  — Superwall Option 2 URL (Settings → Revenue Tracking)
// ---------------------------------------------------------------------------

const BUNDLE_ID = "com.relentlessmentaltoughness.relentless";

// Apple offerType 3 is a subscription offer code — the mechanism the referral
// invitee redeems. 1 is introductory, 2 promotional, 4 win-back.
const APPLE_OFFER_TYPE_CODE = 3;

// offerType 2 is a signed promotional offer — the sharer's half of the reward.
const APPLE_OFFER_TYPE_PROMOTIONAL = 2;

// Notifications that mean money actually moved for an offer-code subscription.
// An intro-eligible invitee trials first and converts at DID_RENEW; a lapsed
// subscriber starts paying immediately at SUBSCRIBED.
const REWARDING_NOTIFICATIONS = new Set(["SUBSCRIBED", "DID_RENEW", "OFFER_REDEEMED"]);

// ---------------------------------------------------------------------------
// JWS decode helper (matches purchases/index.ts — decode only, no sig verify)
// ---------------------------------------------------------------------------

function decodeJwtPayload<T>(jwt: string): T | null {
  const parts = jwt.split(".");
  if (parts.length !== 3) return null;
  try {
    const normalized = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(
      normalized.length + ((4 - (normalized.length % 4)) % 4),
      "=",
    );
    return JSON.parse(atob(padded)) as T;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// PostHog: every Apple notification, with Apple's decoded transaction fields.
// Analytics failures are swallowed by capturePostHogEvent.
// ---------------------------------------------------------------------------

async function emitSubscriptionStateSynced(args: {
  supabase: ReturnType<typeof createServiceClient>;
  distinctId: string;
  processPerson: boolean;
  notificationType: string | undefined;
  subtype: string;
  environment: string | null;
  previousStatus: string | null;
  newStatus: string | null;
  txInfo: AppleTransactionInfo | null;
  originalTransactionId: string | null;
  productId: string | null;
  insertId?: string;
}): Promise<void> {
  const txProps = transactionAnalyticsProperties(args.txInfo);
  const attribution = args.processPerson
    ? await lookupSubscriptionAttribution(
      args.supabase,
      args.distinctId,
      args.originalTransactionId,
    )
    : { attribution_code: null, attribution_creator: null, attribution_source: null };
  const renewalNumber = args.originalTransactionId
    ? await countRenewalNumber(
      args.supabase,
      args.originalTransactionId,
      args.txInfo?.transactionId ?? null,
    )
    : null;

  const properties: Record<string, unknown> = {
    notification_type: args.notificationType ?? null,
    subtype: args.subtype || null,
    previous_status: args.previousStatus,
    new_status: args.newStatus,
    environment: args.environment,
    is_sandbox: isSandboxEnvironment(args.environment),
    renewal_number: renewalNumber,
    ...txProps,
    product_id: txProps.product_id ?? args.productId,
    original_transaction_id: txProps.original_transaction_id ?? args.originalTransactionId,
    ...attribution,
  };

  if (!args.processPerson) {
    properties.$process_person_profile = false;
  } else if (args.newStatus) {
    properties.$set = entitlementPersonSet(args.newStatus);
  }

  await capturePostHogEvent(
    args.distinctId,
    "subscription_state_synced",
    properties,
    args.insertId ? { insertId: args.insertId } : undefined,
  );
}

// ---------------------------------------------------------------------------
// Forward the raw Apple payload to Superwall unchanged
// ---------------------------------------------------------------------------

async function forwardToSuperwall(rawBody: string): Promise<void> {
  const superwallUrl = Deno.env.get("SUPERWALL_APPLE_WEBHOOK_URL") ?? "";
  if (!superwallUrl) {
    console.warn("[apple-notifications] SUPERWALL_APPLE_WEBHOOK_URL is not set; skipping Superwall forward");
    return;
  }
  try {
    const res = await fetch(superwallUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: rawBody,
    });
    if (!res.ok) {
      console.error("[apple-notifications] Superwall forward HTTP", res.status);
      return;
    }
    console.log("[apple-notifications] Superwall forward OK", res.status);
  } catch (err) {
    console.error("[apple-notifications] Superwall forward failed:", err);
  }
}

// ---------------------------------------------------------------------------
// Apple notification payload types (App Store Server Notifications v2)
// ---------------------------------------------------------------------------

type NotificationPayload = {
  notificationType?: string;
  subtype?: string;
  notificationUUID?: string;
  version?: string;
  signedDate?: number;
  data?: {
    bundleId?: string;
    bundleVersion?: string;
    environment?: string;
    signedTransactionInfo?: string;
    signedRenewalInfo?: string;
  };
};

type RenewalInfo = {
  originalTransactionId?: string;
  productId?: string;
  autoRenewProductId?: string;
  autoRenewStatus?: number; // 0 = off (user cancelled), 1 = on
  gracePeriodExpiresDate?: number;
  // Offer riding on the UPCOMING renewal: how Apple reports a redeemed
  // promotional offer before it has actually been charged.
  offerIdentifier?: string;
  offerType?: number;
  offerDiscountType?: string;
};

type TransactionInfo = AppleTransactionInfo;

// ---------------------------------------------------------------------------
// Entitlement status mapping (mirrors purchases/index.ts semantics:
// Apple BILLING_RETRY/BILLING_GRACE are treated as active)
// ---------------------------------------------------------------------------

type SyncedEntitlement = {
  status: "trial" | "active" | "expired";
  expiresAt: string | null;
};

function isFreeTrialTx(txInfo: TransactionInfo): boolean {
  return (
    txInfo.isTrialPeriod === true ||
    txInfo.is_trial_period === true ||
    txInfo.offerDiscountType?.toUpperCase() === "FREE_TRIAL"
  );
}

function computeSyncedEntitlement(
  notificationType: string,
  txInfo: TransactionInfo,
  renewalInfo: RenewalInfo | null,
): SyncedEntitlement {
  if (notificationType === "REFUND" || notificationType === "REVOKE") {
    return {
      status: "expired",
      expiresAt: new Date(txInfo.revocationDate ?? Date.now()).toISOString(),
    };
  }

  if (notificationType === "EXPIRED" || notificationType === "GRACE_PERIOD_EXPIRED") {
    return {
      status: "expired",
      expiresAt: txInfo.expiresDate
        ? new Date(txInfo.expiresDate).toISOString()
        : new Date().toISOString(),
    };
  }

  if (notificationType === "DID_FAIL_TO_RENEW") {
    // Billing retry / billing grace. purchases/restore treats both as active,
    // so keep access here too. requireEntitlement denies any row whose
    // expires_at is in the past, so we must NOT leave the lapsed expiry in
    // place: use the grace-period end when Apple provides one, otherwise null
    // (Apple always follows up with DID_RENEW or EXPIRED, which resolves it).
    return {
      status: "active",
      expiresAt: renewalInfo?.gracePeriodExpiresDate
        ? new Date(renewalInfo.gracePeriodExpiresDate).toISOString()
        : null,
    };
  }

  // Everything else (SUBSCRIBED, DID_RENEW, OFFER_REDEEMED, RENEWAL_EXTENDED,
  // REFUND_REVERSED, DID_CHANGE_RENEWAL_PREF, DID_CHANGE_RENEWAL_STATUS, ...):
  // recompute from the latest transaction's expiry, same as purchases/index.ts.
  const isActive = txInfo.expiresDate ? txInfo.expiresDate > Date.now() : false;
  return {
    status: isActive ? (isFreeTrialTx(txInfo) ? "trial" : "active") : "expired",
    expiresAt: txInfo.expiresDate ? new Date(txInfo.expiresDate).toISOString() : null,
  };
}

// ---------------------------------------------------------------------------
// Notification ledger (apple_notification_log)
//
// Two jobs: dedupe by notificationUUID, and persist the offer metadata Apple
// gives us. Both are best-effort — a ledger failure must never drop or delay a
// real billing event, so every path here degrades to "act on it anyway".
// ---------------------------------------------------------------------------

type ServiceClient = ReturnType<typeof createServiceClient>;

type OfferMeta = {
  offer_identifier: string | null;
  offer_type: number | null;
  offer_discount_type: string | null;
  renewal_offer_identifier: string | null;
  renewal_offer_type: number | null;
};

function extractOfferMeta(
  txInfo: TransactionInfo | null,
  renewalInfo: RenewalInfo | null,
): OfferMeta {
  return {
    offer_identifier: txInfo?.offerIdentifier ?? null,
    offer_type: typeof txInfo?.offerType === "number" ? txInfo.offerType : null,
    offer_discount_type: txInfo?.offerDiscountType ?? null,
    renewal_offer_identifier: renewalInfo?.offerIdentifier ?? null,
    renewal_offer_type:
      typeof renewalInfo?.offerType === "number" ? renewalInfo.offerType : null,
  };
}

/**
 * "fresh"     — not seen before (or a previous attempt did not complete): act on it.
 * "duplicate" — already applied end-to-end: skip database writes.
 */
async function claimNotification(
  supabase: ServiceClient,
  notificationUuid: string | null,
  row: Record<string, unknown>,
): Promise<"fresh" | "duplicate"> {
  // Apple always sends notificationUUID, but a missing one must not cost us a
  // real event — fall through and process it as today.
  if (!notificationUuid) return "fresh";
  try {
    const { error } = await supabase
      .from("apple_notification_log")
      .insert({ ...row, notification_uuid: notificationUuid });
    if (!error) return "fresh";

    if (error.code === "23505") {
      const { data: existing } = await supabase
        .from("apple_notification_log")
        .select("processed_at")
        .eq("notification_uuid", notificationUuid)
        .maybeSingle();
      if (existing?.processed_at) {
        console.log("[apple-notifications] Duplicate notification, already applied", notificationUuid);
        return "duplicate";
      }
      // Claimed but never completed — a prior attempt failed midway. Retry it.
      return "fresh";
    }

    console.error("[apple-notifications] Ledger insert failed; processing anyway", error);
    return "fresh";
  } catch (err) {
    console.error("[apple-notifications] Ledger unavailable; processing anyway", err);
    return "fresh";
  }
}

async function markNotificationProcessed(
  supabase: ServiceClient,
  notificationUuid: string | null,
): Promise<void> {
  if (!notificationUuid) return;
  try {
    await supabase
      .from("apple_notification_log")
      .update({ processed_at: new Date().toISOString() })
      .eq("notification_uuid", notificationUuid);
  } catch (err) {
    console.error("[apple-notifications] Failed to mark notification processed", err);
  }
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  // Read as text so we can forward the exact raw bytes to Superwall.
  let rawBody: string;
  let body: unknown;
  try {
    rawBody = await req.text();
    body = JSON.parse(rawBody);
  } catch {
    return new Response("Bad Request", { status: 400 });
  }

  const signedPayload =
    body && typeof body === "object" && "signedPayload" in body
      ? (body as { signedPayload?: unknown }).signedPayload
      : undefined;

  if (typeof signedPayload !== "string") {
    // Still forward to Superwall even if we can't parse — don't drop their events.
    await forwardToSuperwall(rawBody);
    console.warn("[apple-notifications] Missing signedPayload");
    return new Response("OK", { status: 200 });
  }

  // Verify Apple's signature on the outer signedPayload before trusting or
  // acting on ANY of its contents. A payload whose Apple signature cannot be
  // verified is a forgery and is rejected.
  let verification: AppleJwsResult<NotificationPayload>;
  try {
    verification = await verifyAppleJws<NotificationPayload>(signedPayload);
  } catch (err) {
    // The verifier itself failed unexpectedly. Do NOT break Superwall's
    // pipeline (they verify Apple signatures independently): forward the raw
    // payload but do not act on it ourselves.
    console.error("[apple-notifications] verifier crashed; forwarding without acting", err);
    await forwardToSuperwall(rawBody);
    return new Response("OK", { status: 200 });
  }

  if (!verification.ok) {
    console.warn("[apple-notifications] Rejected: Apple signature could not be verified");
    return new Response("Unauthorized", { status: 401 });
  }

  const notification = verification.payload;

  const { notificationType, data } = notification;

  if (data?.bundleId && data.bundleId !== BUNDLE_ID) {
    console.warn("[apple-notifications] bundleId mismatch:", data.bundleId);
    return new Response("OK", { status: 200 });
  }

  const subtype = notification.subtype ?? "";
  console.log("[apple-notifications]", notificationType ?? "(unknown)", subtype);

  // Superwall must receive EVERY notification regardless of what we do with it.
  // Collected async work (forward + analytics) is awaited together before
  // returning 200, so nothing is orphaned by runtime termination.
  const pendingWork: PromiseLike<unknown>[] = [forwardToSuperwall(rawBody)];
  // Apple retries only on non-2xx. A 200 after a failed entitlement write
  // drops the notification forever (schema-cache misses do this).
  let entitlementWriteFailed = false;

  // Both inner JWS blobs live inside the Apple-verified outer payload, so
  // decode-only (no second signature check) is sound here.
  const txInfo = data?.signedTransactionInfo
    ? decodeJwtPayload<TransactionInfo>(data.signedTransactionInfo)
    : null;
  const renewalInfo = data?.signedRenewalInfo
    ? decodeJwtPayload<RenewalInfo>(data.signedRenewalInfo)
    : null;

  const originalTransactionId =
    txInfo?.originalTransactionId ?? renewalInfo?.originalTransactionId ?? null;

  if (!originalTransactionId || (txInfo?.bundleId && txInfo.bundleId !== BUNDLE_ID)) {
    // TEST / malformed inner payload: Superwall already got the raw body.
    // Still record the type in PostHog so we are not maintaining an allowlist.
    pendingWork.push(
      capturePostHogEvent(
        `apple:${notification.notificationUUID ?? "unknown"}`,
        "subscription_state_synced",
        {
          notification_type: notificationType ?? null,
          subtype: subtype || null,
          environment: data?.environment ?? null,
          is_sandbox: isSandboxEnvironment(data?.environment ?? null),
          $process_person_profile: false,
        },
        notification.notificationUUID
          ? { insertId: `subscription_state_synced:${notification.notificationUUID}` }
          : undefined,
      ),
    );
    await Promise.allSettled(pendingWork);
    return new Response("OK", { status: 200 });
  }

  const supabase = createServiceClient();

  // Record the notification and its offer metadata, and stop here if this exact
  // notification has already been applied. Superwall has already been forwarded
  // to above, so dedupe never withholds anything from their pipeline.
  const offerMeta = extractOfferMeta(txInfo, renewalInfo);
  const notificationUuid = notification.notificationUUID ?? null;
  const claim = await claimNotification(supabase, notificationUuid, {
    notification_type: notificationType ?? null,
    subtype: subtype || null,
    original_transaction_id: originalTransactionId,
    product_id:
      txInfo?.productId ?? renewalInfo?.productId ?? renewalInfo?.autoRenewProductId ?? null,
    transaction_id: txInfo?.transactionId ?? null,
    environment: data?.environment ?? null,
    signed_date: notification.signedDate
      ? new Date(notification.signedDate).toISOString()
      : null,
    ...offerMeta,
  });

  if (claim === "duplicate") {
    await Promise.allSettled(pendingWork);
    return new Response("OK", { status: 200 });
  }

  // Look up the owning user via the indexed original_transaction_id column.
  const { data: entRow } = await supabase
    .from("entitlements")
    .select("user_id, status, source, expires_at")
    .eq("original_transaction_id", originalTransactionId)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const tokenUserId = entRow?.user_id
    ? null
    : await resolveUserByAppAccountToken(supabase, txInfo?.appAccountToken);

  // A lifetime promo clears original_transaction_id, so a later renewal will
  // miss the row and may still match appAccountToken. That match must not
  // queue a pending notification that Restore could apply, and must not
  // rewrite the person's entitlement.
  let tokenLifetimeLocked = false;
  if (tokenUserId) {
    const { data: tokenEnt } = await supabase
      .from("entitlements")
      .select("status, source, expires_at")
      .eq("user_id", tokenUserId)
      .maybeSingle();
    tokenLifetimeLocked = tokenEnt?.source === "promo" &&
      tokenEnt.status === "active" &&
      tokenEnt.expires_at === null;
  }

  if (tokenLifetimeLocked && tokenUserId) {
    console.warn(
      "[apple-notifications] Kept lifetime promo; ignored Apple notification",
      originalTransactionId,
      tokenUserId,
    );
    pendingWork.push(markNotificationProcessed(supabase, notificationUuid));
    pendingWork.push(
      emitSubscriptionStateSynced({
        supabase,
        distinctId: tokenUserId,
        processPerson: false,
        notificationType,
        subtype,
        environment: data?.environment ?? null,
        previousStatus: "active",
        newStatus: "active",
        txInfo,
        originalTransactionId,
        productId: txInfo?.productId ?? renewalInfo?.productId ?? renewalInfo?.autoRenewProductId ?? null,
        insertId: notificationUuid
          ? `subscription_state_synced:${notificationUuid}`
          : undefined,
      }),
    );
    await Promise.allSettled(pendingWork);
    return new Response("OK", { status: 200 });
  }

  if (!entRow?.user_id) {
    console.warn(
      "[apple-notifications] No entitlement row for originalTransactionId",
      originalTransactionId,
      tokenUserId ? `(appAccountToken matched ${tokenUserId})` : "",
      "— saving to pending_apple_notifications for reconciliation by purchases/restore",
    );
    // Persist so purchases/restore can reconcile once the user's row exists.
    // This is the dead-letter queue for the INITIAL_BUY race condition.
    const { error: pendingErr } = await supabase
      .from("pending_apple_notifications")
      .insert({
        original_transaction_id: originalTransactionId,
        notification_type: notificationType ?? null,
        subtype: subtype || null,
        raw_body: rawBody,
      });
    if (pendingErr) {
      console.error("[apple-notifications] Failed to save pending notification", pendingErr);
    } else {
      console.log("[apple-notifications] Pending notification saved", {
        originalTransactionId,
        notificationType,
        subtype,
      });
      // Queued for purchases/restore to reconcile; a redelivery must not queue
      // a second copy of the same notification.
      pendingWork.push(markNotificationProcessed(supabase, notificationUuid));
    }
    const pendingStatus = txInfo && notificationType
      ? computeSyncedEntitlement(notificationType, txInfo, renewalInfo).status
      : null;
    pendingWork.push(
      emitSubscriptionStateSynced({
        supabase,
        distinctId: tokenUserId ?? `otid:${originalTransactionId}`,
        processPerson: Boolean(tokenUserId),
        notificationType,
        subtype,
        environment: data?.environment ?? null,
        previousStatus: null,
        newStatus: pendingStatus,
        txInfo,
        originalTransactionId,
        productId: txInfo?.productId ?? renewalInfo?.productId ?? renewalInfo?.autoRenewProductId ?? null,
        insertId: notificationUuid
          ? `subscription_state_synced:${notificationUuid}`
          : undefined,
      }),
    );
    await Promise.allSettled(pendingWork);
    return new Response("OK", { status: 200 });
  }

  // -------------------------------------------------------------------------
  // Entitlement sync: write Apple's latest state to the database. This is what
  // keeps trial→paid conversions, renewals, expirations, refunds, revokes and
  // billing grace in sync so paying users are never locked out by a stale
  // expires_at (and lapsed users lose access without waiting for a restore).
  // -------------------------------------------------------------------------

  const lifetimeLocked = entRow.source === "promo" &&
    entRow.status === "active" &&
    entRow.expires_at === null;
  let keptLifetime = lifetimeLocked;

  if (lifetimeLocked) {
    console.warn("[apple-notifications] Kept lifetime promo; skipped entitlement sync", {
      userId: entRow.user_id,
      notificationType,
    });
    pendingWork.push(markNotificationProcessed(supabase, notificationUuid));
  } else if (txInfo && notificationType) {
    const synced = computeSyncedEntitlement(notificationType, txInfo, renewalInfo);
    const productId =
      txInfo.productId ?? renewalInfo?.productId ?? renewalInfo?.autoRenewProductId ?? null;

    const { data: appleWrite, error: updateErr } = await supabase.rpc(
      "apply_apple_entitlement",
      {
        p_user_id: entRow.user_id,
        p_status: synced.status,
        p_product_id: productId,
        p_write_product_id: Boolean(productId),
        p_original_transaction_id: null,
        p_set_original_transaction_id: false,
        p_expires_at: synced.expiresAt,
        p_reset_starts_at: false,
        p_set_renewal: Boolean(renewalInfo),
        p_auto_renew_status: typeof renewalInfo?.autoRenewStatus === "number"
          ? renewalInfo.autoRenewStatus
          : null,
        p_renewal_product_id: renewalInfo
          ? (renewalInfo.autoRenewProductId ?? renewalInfo.productId ?? null)
          : null,
        p_renewal_offer_identifier: renewalInfo ? (renewalInfo.offerIdentifier ?? null) : null,
        p_renewal_offer_type: renewalInfo && typeof renewalInfo.offerType === "number"
          ? renewalInfo.offerType
          : null,
      },
    );

    if (updateErr) {
      entitlementWriteFailed = true;
      console.error("[apple-notifications] Failed to update entitlement", {
        userId: entRow.user_id,
        notificationType,
        error: updateErr,
      });
    } else if (appleWrite === "kept_lifetime") {
      console.warn("[apple-notifications] Kept lifetime promo that won the write race", {
        userId: entRow.user_id,
        notificationType,
      });
      keptLifetime = true;
      pendingWork.push(markNotificationProcessed(supabase, notificationUuid));
    } else {
      console.log("[apple-notifications] Entitlement synced", {
        userId: entRow.user_id,
        notificationType,
        subtype,
        previousStatus: entRow.status,
        newStatus: synced.status,
        expiresAt: synced.expiresAt,
      });

      pendingWork.push(
        supabase.from("entitlement_events").insert({
          user_id: entRow.user_id,
          event_type: "apple_notification",
          product_id: productId,
          metadata: {
            notification_type: notificationType,
            subtype: subtype || null,
            previous_status: entRow.status,
            new_status: synced.status,
            expires_at: synced.expiresAt,
            original_transaction_id: originalTransactionId,
            environment: data?.environment ?? null,
            auto_renew_status: renewalInfo?.autoRenewStatus ?? null,
            ...offerMeta,
          },
        }),
      );

      pendingWork.push(markNotificationProcessed(supabase, notificationUuid));
    }
  }

  // Forward every Apple notification type to PostHog (no allowlist). Person
  // entitlement_status is rewritten on every event so it cannot go stale.
  // A kept lifetime grant must not be rewritten to Apple's status.
  const syncedForAnalytics = !keptLifetime && txInfo && notificationType
    ? computeSyncedEntitlement(notificationType, txInfo, renewalInfo)
    : null;
  pendingWork.push(
    emitSubscriptionStateSynced({
      supabase,
      distinctId: entRow.user_id,
      processPerson: !keptLifetime,
      notificationType,
      subtype,
      environment: data?.environment ?? null,
      previousStatus: entRow.status,
      newStatus: keptLifetime ? "active" : (syncedForAnalytics?.status ?? entRow.status),
      txInfo,
      originalTransactionId,
      productId: txInfo?.productId ?? renewalInfo?.productId ?? renewalInfo?.autoRenewProductId ?? null,
      insertId: notificationUuid
        ? `subscription_state_synced:${notificationUuid}`
        : undefined,
    }),
  );

  // -------------------------------------------------------------------------
  // Referral reward release (PRD 10.5.5)
  //
  // Apple has confirmed a transaction carrying an offer CODE that is not a
  // free trial, which is the only thing that can release a teammate-share
  // reward. Whether it actually does is decided in SQL: it requires a claimed
  // invite whose issued code carries exactly this reference name, and both
  // caps unused. A code redeemed outside our flow finds no invite and pays
  // nobody.
  //
  // Deliberately not gated on referral_offer_enabled. Apple has already
  // charged this account a discounted price, so the reward is a fact to
  // record rather than a choice; the kill switch stops new invites, claims
  // and offer signing. Failures here are logged and swallowed — a referral
  // problem must never cost us a billing notification.
  // -------------------------------------------------------------------------

  if (
    txInfo &&
    notificationType &&
    txInfo.offerType === APPLE_OFFER_TYPE_CODE &&
    typeof txInfo.offerIdentifier === "string" &&
    txInfo.offerIdentifier.length > 0 &&
    !isFreeTrialTx(txInfo) &&
    REWARDING_NOTIFICATIONS.has(notificationType)
  ) {
    const offerIdentifier = txInfo.offerIdentifier;
    const rewardProductId =
      txInfo.productId ?? renewalInfo?.productId ?? renewalInfo?.autoRenewProductId ?? null;
    pendingWork.push((async () => {
      try {
        const { data, error } = await supabase.rpc("release_referral_reward", {
          p_invitee_user_id: entRow.user_id,
          p_original_transaction_id: originalTransactionId,
          p_offer_identifier: offerIdentifier,
          p_product_id: rewardProductId,
        });
        if (error) {
          console.error("[apple-notifications] Referral reward release failed", {
            originalTransactionId,
            notificationType,
            error: error.message,
          });
        } else {
          console.log("[apple-notifications] Referral reward release", {
            originalTransactionId,
            notificationType,
            result: data,
          });
        }
        await emitReferralRewardRelease({
          distinctId: entRow.user_id,
          rpc: error ? null : (data as { result?: string } | null),
          rpcError: error?.message ?? null,
          source: "apple_notification",
          originalTransactionId,
          offerIdentifier,
          productId: rewardProductId,
          environment: data?.environment ?? null,
        });
      } catch (err) {
        console.error("[apple-notifications] Referral reward release threw", err);
      }
    })());
  }

  // -------------------------------------------------------------------------
  // Sharer reward applied (PRD 10.5.6)
  //
  // "Applied" means Apple reports the signed offer attached to the sharer's
  // next renewal. Minting the signature is not enough — the sharer may never
  // complete the purchase — so this is the only thing that sets the applied
  // state, and never the client. offerType 2 is a promotional offer; the SQL
  // side also matches the reference name, so an unrelated promotional offer
  // on the same subscription cannot mark a referral reward applied.
  // -------------------------------------------------------------------------

  if (
    renewalInfo?.offerType === APPLE_OFFER_TYPE_PROMOTIONAL &&
    typeof renewalInfo.offerIdentifier === "string" &&
    renewalInfo.offerIdentifier.length > 0
  ) {
    const sharerOffer = renewalInfo.offerIdentifier;
    pendingWork.push((async () => {
      try {
        const { data, error } = await supabase.rpc("confirm_sharer_offer_applied", {
          p_original_transaction_id: originalTransactionId,
          p_offer_identifier: sharerOffer,
        });
        if (error) {
          console.error("[apple-notifications] Sharer offer confirm failed", {
            originalTransactionId,
            error: error.message,
          });
        } else {
          // no_reward is the normal case for any non-referral promotional offer.
          console.log("[apple-notifications] Sharer offer confirm", {
            originalTransactionId,
            offerIdentifier: sharerOffer,
            result: data,
          });
        }
        await emitSharerRewardApplied({
          distinctId: entRow.user_id,
          rpc: error ? null : (data as { result?: string } | null),
          rpcError: error?.message ?? null,
          source: "apple_notification",
          originalTransactionId,
          offerIdentifier: sharerOffer,
          environment: data?.environment ?? null,
        });
      } catch (err) {
        console.error("[apple-notifications] Sharer offer confirm threw", err);
      }
    })());
  }

  // -------------------------------------------------------------------------
  // trial_cancelled analytics (pre-existing behavior, unchanged semantics):
  // user turned auto-renew OFF while in a free trial.
  // -------------------------------------------------------------------------

  if (
    notificationType === "DID_CHANGE_RENEWAL_STATUS" &&
    renewalInfo?.autoRenewStatus === 0
  ) {
    const inTrial = entRow.status === "trial" || (txInfo ? isFreeTrialTx(txInfo) : false);
    if (inTrial) {
      console.log("[apple-notifications] Firing trial_cancelled for user", entRow.user_id);
      pendingWork.push(
        capturePostHogEvent(entRow.user_id, "trial_cancelled", {
          product_id: renewalInfo.productId ?? renewalInfo.autoRenewProductId ?? null,
          original_transaction_id: originalTransactionId,
          is_trial: true,
          environment: data?.environment ?? null,
        }),
      );
    }
  }

  await Promise.allSettled(pendingWork);
  if (entitlementWriteFailed) {
    return new Response("Entitlement update failed", { status: 500 });
  }
  return new Response("OK", { status: 200 });
});
