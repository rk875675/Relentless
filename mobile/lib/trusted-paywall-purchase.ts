import AsyncStorage from '@react-native-async-storage/async-storage';

export type TrustedPaywallPurchase = {
  originalTransactionId?: string;
  /** Apple-signed JWS from StoreKit — lets the server verify without calling Apple's REST API. */
  signedTransactionInfo?: string;
};

type TrustedPaywallPurchaseListener = (purchase: TrustedPaywallPurchase) => void;

const STORAGE_KEY = '@relentless/trusted_paywall_purchase';

const listeners = new Set<TrustedPaywallPurchaseListener>();
let lastTrustedPaywallPurchase: TrustedPaywallPurchase | null = null;

export function emitTrustedPaywallPurchase(purchase: TrustedPaywallPurchase = {}) {
  lastTrustedPaywallPurchase = purchase;
  // Survive an app kill between the Apple sheet and signup: the next cold
  // start reads this back and resumes at signup instead of the paywall.
  AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(purchase)).catch(() => {});
  listeners.forEach((listener) => {
    try {
      listener(purchase);
    } catch {
      // Purchase navigation must not crash because of a listener.
    }
  });
}

export function subscribeTrustedPaywallPurchase(listener: TrustedPaywallPurchaseListener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getLastTrustedPaywallPurchase(): TrustedPaywallPurchase | null {
  return lastTrustedPaywallPurchase;
}

/**
 * Restore the in-memory value from disk (cold start). Returns the purchase
 * when one was persisted, so the caller can route to signup. Does not notify
 * listeners: nothing is in progress, this is a resume.
 */
export async function loadPersistedTrustedPaywallPurchase(): Promise<TrustedPaywallPurchase | null> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TrustedPaywallPurchase;
    if (!parsed || typeof parsed !== 'object') return null;
    lastTrustedPaywallPurchase = parsed;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Clear the trusted purchase value, in memory and on disk.
 *
 * Call this once the purchase is attached to an account, on sign-out, and
 * before navigating to signup on paths where no Apple purchase has occurred
 * (e.g. the referral invitee path), so a stale value from a prior Superwall
 * session cannot force isPostPaywall=true in signup.tsx.
 */
export function clearTrustedPaywallPurchase(): void {
  lastTrustedPaywallPurchase = null;
  AsyncStorage.removeItem(STORAGE_KEY).catch(() => {});
}
