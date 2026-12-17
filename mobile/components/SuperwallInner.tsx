import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { isAskToBuyFailure, notifyAskToBuy } from '@/lib/ask-to-buy';
import {
  SUPERWALL_ENABLED,
  SUPERWALL_IOS_API_KEY,
  SUPERWALL_ONBOARDING_PLACEMENT,
} from '@/lib/superwall-config';
import { useAuth } from '@/lib/auth-context';
import { analytics } from '@/lib/analytics';
import {
  trackPurchaseStarted,
  trackPurchaseCompleted,
  trackPurchaseFailed,
  trackPurchaseRestored,
  trackPaywallPresented,
} from '@/lib/lifecycle-analytics';
import { syncSubscriptionWithBackend } from '@/lib/purchases-sync';
import { emitTrustedPaywallPurchase } from '@/lib/trusted-paywall-purchase';
import {
  extractPaywallPresentationProps,
  extractPurchaseProductProps,
  loadLocalAttribution,
} from '@/lib/purchase-analytics';
let SuperwallProvider: any = ({ children }: { children: ReactNode }) => <>{children}</>;
let useSuperwallEvents: any = () => {};
let useUser: any = () => ({ identify: async () => {}, signOut: async () => {} });
let useSuperwall: any = () => ({ isConfigured: false });

if (SUPERWALL_ENABLED) {
  try {
    console.log('[Superwall] Loading expo-superwall module...');
    const sw = require('expo-superwall');
    SuperwallProvider = sw.SuperwallProvider;
    useSuperwallEvents = sw.useSuperwallEvents;
    useUser = sw.useUser;
    useSuperwall = sw.useSuperwall;
    console.log('[Superwall] Module loaded OK');
  } catch (e: any) {
    console.warn('[Superwall] Failed to load module:', e?.message);
  }
}

function extractOriginalTransactionId(params: Record<string, unknown>): string | undefined {
  const seen = new Set<unknown>();
  const read = (v: unknown): string | undefined => {
    if (!v || typeof v !== 'object' || seen.has(v)) return undefined;
    seen.add(v);
    const obj = v as Record<string, unknown>;
    // Only accept fields whose name explicitly contains "original" — these are
    // guaranteed to be the numeric Apple originalTransactionId, not a JWS string.
    // Fields like storeTransactionId / transactionId can be JWS-signed blobs on
    // some Superwall SDK versions; passing them to the App Store Server API
    // causes consistent 404 failures.
    const id =
      obj.originalTransactionIdentifier ??
      obj.originalTransactionIdentifierIOS ??
      obj.originalTransactionId ??
      obj.original_transaction_id ??
      obj.original_transaction_identifier;
    if (typeof id === 'string' && id.length > 0) return id;

    for (const nested of [obj.transaction, obj.storeTransaction, obj.restoreType, obj.event, obj.params]) {
      const nestedId = read(nested);
      if (nestedId) return nestedId;
    }
    return undefined;
  };
  return read(params);
}

/**
 * Extract a JWS-signed transaction info string from Superwall's event data.
 * In some Superwall SDK versions, fields like `storeTransactionId` or
 * `transactionId` carry the full Apple-signed JWS blob (3 dot-separated
 * base64url segments). Passing this directly to the server lets it decode
 * the entitlement locally without calling Apple's App Store Server API,
 * which is unreliable in the sandbox environment.
 */
function extractSignedTransactionInfo(params: Record<string, unknown>): string | undefined {
  const isJws = (v: unknown): v is string =>
    typeof v === 'string' && v.split('.').length === 3 && v.length > 50;

  const seen = new Set<unknown>();
  const read = (v: unknown): string | undefined => {
    if (!v || typeof v !== 'object' || seen.has(v)) return undefined;
    seen.add(v);
    const obj = v as Record<string, unknown>;
    for (const key of ['signedTransactionInfo', 'storeTransactionId', 'transactionId', 'jwsRepresentation']) {
      if (isJws(obj[key])) return obj[key] as string;
    }
    for (const nested of [obj.transaction, obj.storeTransaction, obj.restoreType, obj.event, obj.params]) {
      const found = read(nested);
      if (found) return found;
    }
    return undefined;
  };
  return read(params);
}

function isSandboxEnvironmentName(value: unknown): boolean | null {
  if (typeof value !== 'string' || value.length === 0) return null;
  const name = value.toLowerCase();
  if (name === 'sandbox' || name === 'xcode' || name === 'localtesting') return true;
  if (name === 'production') return false;
  return null;
}

/**
 * TestFlight and Xcode purchases are sandbox, and there is one PostHog project,
 * so an untagged sandbox purchase counts as revenue in the same funnels as a
 * real one. Superwall carries the flag itself (`sw.events_rep.isSandbox`), and
 * Apple's signed transaction names its environment, but which one is present
 * varies by SDK version — so check the payload first and fall back to the JWS.
 * Returns null when neither is readable: we tag nothing rather than guess.
 */
function extractIsSandbox(
  params: Record<string, unknown>,
  signedTx: string | undefined,
): boolean | null {
  const seen = new Set<unknown>();
  const read = (v: unknown): boolean | null => {
    if (!v || typeof v !== 'object' || seen.has(v)) return null;
    seen.add(v);
    const obj = v as Record<string, unknown>;
    for (const key of ['isSandbox', 'is_sandbox', 'sandbox']) {
      if (typeof obj[key] === 'boolean') return obj[key] as boolean;
    }
    for (const key of ['environment', 'storeEnvironment', 'appStoreEnvironment']) {
      const named = isSandboxEnvironmentName(obj[key]);
      if (named !== null) return named;
    }
    for (const nested of [obj.transaction, obj.storeTransaction, obj.restoreType, obj.event, obj.params, obj.product]) {
      const found = read(nested);
      if (found !== null) return found;
    }
    return null;
  };

  const fromPayload = read(params);
  if (fromPayload !== null) return fromPayload;

  if (!signedTx) return null;
  try {
    const segment = signedTx.split('.')[1];
    if (!segment) return null;
    const base64 = segment.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const { environment } = JSON.parse(atob(padded)) as { environment?: unknown };
    return isSandboxEnvironmentName(environment);
  } catch {
    return null;
  }
}

/** Dev-only. Apple's reason for a failed purchase, without receipts or signed transactions. */
function summarizePurchaseError(merged: Record<string, unknown>): unknown {
  const redact = (value: unknown, depth: number): unknown => {
    if (depth > 4 || value == null) return value ?? null;
    if (typeof value === 'string') {
      if (/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value)) return '[redacted]';
      return value.slice(0, 400);
    }
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    if (Array.isArray(value)) return value.slice(0, 6).map((item) => redact(item, depth + 1));
    if (typeof value === 'object') {
      const out: Record<string, unknown> = {};
      for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
        if (/jws|token|receipt|signed/i.test(key)) continue;
        out[key] = redact(item, depth + 1);
      }
      return out;
    }
    return null;
  };
  return redact(merged, 0);
}

function SuperwallIdentitySync() {
  const { session } = useAuth();
  const { identify, signOut: superwallSignOut } = useUser();
  const { isConfigured } = useSuperwall((s: any) => ({ isConfigured: s.isConfigured }));

  useEffect(() => {
    if (!isConfigured) return;
    if (session?.user?.id) {
      // Supabase user ids are UUIDs. Superwall uses that value as StoreKit's
      // appAccountToken so Apple Server Notifications can resolve the account.
      identify(session.user.id, { restorePaywallAssignments: true }).catch(() => {});
    } else {
      superwallSignOut().catch(() => {});
    }
  }, [session?.user?.id, identify, superwallSignOut, isConfigured]);
  return null;
}

function SuperwallPurchaseSync() {
  const { refreshUserState, optimisticGrantAccess } = useAuth();
  const { dismiss } = useSuperwall((s: any) => ({ dismiss: s.dismiss }));
  const transactionInFlight = useRef(false);
  // Set only by Apple's "Needs parental approval" failure. While set, the
  // ACTIVE status Apple sends once the parent approves counts as the purchase.
  const askToBuyPending = useRef(false);
  const sawAppCloseDuringTransaction = useRef(false);
  // Track whether a trusted purchase happened within the current paywall session.
  // Reset on paywallOpen, set on trusted transactionComplete.
  // Used to distinguish a post-purchase paywallClose from a no-purchase dismiss.
  const sessionPurchasedRef = useRef(false);

  useSuperwallEvents({
    onSuperwallEvent: (eventInfo: { event?: unknown; params?: Record<string, unknown> }) => {
      const ev = eventInfo.event as unknown as Record<string, unknown> | undefined;
      const params = (eventInfo.params ?? {}) as Record<string, unknown>;
      const name = typeof ev?.event === 'string' ? ev.event : '';
      const merged: Record<string, unknown> = { ...params, ...ev };
      if (__DEV__) {
        // Diagnostic for paywall reliability (e.g. annual button skipping the Apple sheet,
        // or Continue tap silently being rejected after sign-out reset).
        // Strip transaction blob to keep the log readable; keep product id and event name.
        const productId =
          (merged.productId as string | undefined) ??
          ((merged.transaction as Record<string, unknown> | undefined)?.productIdentifier as
            | string
            | undefined) ??
          ((merged.product as Record<string, unknown> | undefined)?.productIdentifier as
            | string
            | undefined);

        // For paywallPresentationRequest, the `status` and `reason` fields tell us
        // exactly WHY a request did or didn't show a paywall (e.g. userIsSubscribed,
        // noConfig, paywallAlreadyPresented, noRuleMatch). Surface them.
        const statusType =
          (merged.status as { status?: string; type?: string } | undefined)?.status ??
          (merged.status as { type?: string } | undefined)?.type ??
          undefined;
        const reasonType =
          (merged.reason as { reason?: string; type?: string } | undefined)?.reason ??
          (merged.reason as { type?: string } | undefined)?.type ??
          undefined;

        console.log('[Superwall][event]', name || '(unnamed)', {
          productId: productId ?? null,
          hasTransaction: Boolean(merged.transaction),
          hasRestoreType: Boolean(merged.restoreType),
          ...(statusType ? { status: statusType } : {}),
          ...(reasonType ? { reason: reasonType } : {}),
        });
      }

      // -----------------------------------------------------------------------
      // Metric 1 — paywall_dismissed: sheet closed without a trusted purchase.
      // Does NOT fire after a successful purchase (sessionPurchasedRef guards it).
      // -----------------------------------------------------------------------
      if (name === 'paywallOpen') {
        const paywall = extractPaywallPresentationProps(merged);
        trackPaywallPresented({
          source: 'superwall',
          placement: paywall.placement ?? SUPERWALL_ONBOARDING_PLACEMENT,
          paywall_id: paywall.paywall_id,
          paywall_identifier: paywall.paywall_identifier,
          variant: paywall.variant,
        });
      }
      if (name === 'transactionStart') {
        transactionInFlight.current = true;
        sawAppCloseDuringTransaction.current = false;
        const product = extractPurchaseProductProps(merged);
        void loadLocalAttribution().then((attribution) => {
          trackPurchaseStarted({ source: 'superwall', ...product, ...attribution });
        });
      }
      if (name === 'appClose' && transactionInFlight.current) {
        sawAppCloseDuringTransaction.current = true;
      }
      if (name === 'paywallClose') {
        if (!sessionPurchasedRef.current) {
          const paywall = extractPaywallPresentationProps(merged);
          analytics.capture('paywall_dismissed', {
            placement: paywall.placement ?? SUPERWALL_ONBOARDING_PLACEMENT,
            paywall_id: paywall.paywall_id,
            paywall_identifier: paywall.paywall_identifier,
            variant: paywall.variant,
          });
        }
        sessionPurchasedRef.current = false;
        transactionInFlight.current = false;
        sawAppCloseDuringTransaction.current = false;
      }

      if (name === 'transactionFail' && isAskToBuyFailure(merged)) {
        askToBuyPending.current = true;
        // The waiting screen is a RN Modal, which renders behind Superwall's
        // native paywall unless the paywall is closed first.
        dismiss?.().catch(() => {});
        notifyAskToBuy('pending');
      }

      if (name === 'transactionFail' || name === 'transactionAbandon') {
        if (__DEV__) console.log('[Superwall][purchaseError]', name, summarizePurchaseError(merged));
        const product = extractPurchaseProductProps(merged);
        void loadLocalAttribution().then((attribution) => {
          trackPurchaseFailed({ source: 'superwall', reason: name, ...product, ...attribution });
        });
        transactionInFlight.current = false;
        sawAppCloseDuringTransaction.current = false;
      }

      if (name === 'transactionComplete' || name === 'transactionRestore') {
        // Annual purchases were observed firing `transactionComplete` WITHOUT
        // a following `onSubscriptionStatusChange ACTIVE` event, so without an
        // optimistic grant here the user is dumped back to the paywall after
        // the sheet closes. Granting on the purchase event itself makes both
        // products (monthly + annual) route forward consistently.
        //
        // Safety: only treat it as a real purchase if StoreKit actually showed
        // the Apple sheet. In logs, the real sheet sends the app inactive
        // (`appClose`) between transactionStart and transactionComplete. Sticky
        // sandbox subscriptions can emit transactionComplete without that; do
        // not grant locally for those, or both products skip payment.
        const trustedAppleSheetPurchase = sawAppCloseDuringTransaction.current;
        const oid = extractOriginalTransactionId(merged);
        const signedTx = extractSignedTransactionInfo(merged);
        if (__DEV__ && trustedAppleSheetPurchase && !oid) {
          console.log('[Superwall][purchaseMissingOriginalTransactionId]');
        }
        if (__DEV__ && trustedAppleSheetPurchase) {
          console.log('[Superwall][purchase]', {
            hasOid: Boolean(oid),
            hasSignedTx: Boolean(signedTx),
            // null here means we could not read the environment, so the event
            // ships untagged and would land in production funnels.
            isSandbox: extractIsSandbox(merged, signedTx),
          });
        }
        if (trustedAppleSheetPurchase) {
          sessionPurchasedRef.current = true;
          if (askToBuyPending.current) {
            askToBuyPending.current = false;
            notifyAskToBuy('approved');
          }
          optimisticGrantAccess();
          emitTrustedPaywallPurchase({ originalTransactionId: oid, signedTransactionInfo: signedTx });
          const isSandbox = extractIsSandbox(merged, signedTx);
          const sandboxProps = isSandbox === null ? {} : { is_sandbox: isSandbox };
          if (name === 'transactionComplete') {
            const product = extractPurchaseProductProps(merged);
            void loadLocalAttribution().then((attribution) => {
              trackPurchaseCompleted({
                source: 'superwall',
                original_transaction_id: oid ?? null,
                ...sandboxProps,
                ...product,
                ...attribution,
              });
            });
          } else {
            const product = extractPurchaseProductProps(merged);
            void loadLocalAttribution().then((attribution) => {
              trackPurchaseRestored({
                source: 'superwall',
                original_transaction_id: oid ?? null,
                ...sandboxProps,
                ...product,
                ...attribution,
              });
            });
          }
        } else if (transactionInFlight.current && oid) {
          // The user tapped a plan their Apple ID already owns, so StoreKit
          // returned it without a sheet. Never grant locally: signup's
          // post-paywall verification must confirm it with the server.
          if (__DEV__) console.log('[Superwall][alreadyOwned]', name, 'verifying with server');
          emitTrustedPaywallPurchase({ originalTransactionId: oid, signedTransactionInfo: signedTx });
        } else if (__DEV__) {
          console.log('[Superwall][purchaseIgnored]', name, 'without Apple sheet');
        }
        if (trustedAppleSheetPurchase && oid) {
          syncSubscriptionWithBackend(oid, signedTx).finally(() => { refreshUserState().catch(() => {}); });
        } else if (trustedAppleSheetPurchase) {
          refreshUserState().catch(() => {});
        }
        transactionInFlight.current = false;
        sawAppCloseDuringTransaction.current = false;
      }
    },
    onSubscriptionStatusChange: (status: { status?: string }) => {
      if (__DEV__) {
        console.log('[Superwall][subscriptionStatus]', status?.status ?? '(no status)');
      }
      if (status.status === 'ACTIVE') {
        const trustedAppleSheetPurchase = transactionInFlight.current && sawAppCloseDuringTransaction.current;
        if (trustedAppleSheetPurchase) {
          optimisticGrantAccess();
          emitTrustedPaywallPurchase();
          refreshUserState().catch(() => {});
        } else if (askToBuyPending.current) {
          // Parent approved. Signup verifies the purchase with the server
          // before onboarding completes.
          askToBuyPending.current = false;
          if (__DEV__) console.log('[Superwall][askToBuyApproved]');
          notifyAskToBuy('approved');
          dismiss?.().catch(() => {});
          optimisticGrantAccess();
          emitTrustedPaywallPurchase();
          refreshUserState().catch(() => {});
        } else if (__DEV__) {
          console.log('[Superwall][activeIgnored]', 'without Apple sheet');
        }
      }
    },
  });
  return null;
}

export default function SuperwallInner({ children }: { children: ReactNode }) {
  console.log('[Superwall] SuperwallInner rendering...');
  return (
    <SuperwallProvider
      apiKeys={{ ios: SUPERWALL_IOS_API_KEY }}
      onConfigurationError={(err: Error) => { console.warn('[Superwall] configuration error', err?.message); }}
    >
      <SuperwallIdentitySync />
      <SuperwallPurchaseSync />
      {children}
    </SuperwallProvider>
  );
}
