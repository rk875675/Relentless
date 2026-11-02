import { deviceHadAccount, loadOnboardingProgress } from '@/lib/onboarding-local-state';
import { findActiveDevicePurchase } from '@/lib/iap-restore';
import {
  emitTrustedPaywallPurchase,
  loadPersistedTrustedPaywallPurchase,
} from '@/lib/trusted-paywall-purchase';

export type PaywallResume = {
  pathname: '/(onboarding)/paywall';
  params: { sport?: string; competitionDate?: string };
};

export type SignupResume = {
  pathname: '/(onboarding)/signup';
  params: { postPaywall: 'true'; sport?: string; competitionDate?: string };
};

/**
 * A device that already paid but has no account must land on signup, not the
 * paywall: the paywall's Continue/Restore both dead-end without a session
 * once the Apple ID owns the subscription. Two signals, either is enough:
 * the purchase persisted at Apple-sheet time, or an unexpired subscription
 * StoreKit reports for this Apple ID. The StoreKit signal only counts on a
 * device that has never had a signed-in account: after a sign-out the Apple ID
 * still owns the subscription, but it already belongs to that account.
 * The purchase is re-emitted so signup's post-paywall verification can attach
 * it to the account that gets created.
 */
export async function pendingSignupResumeForPurchase(): Promise<SignupResume | null> {
  const persisted = await loadPersistedTrustedPaywallPurchase();
  const purchase =
    persisted ?? ((await deviceHadAccount()) ? null : await findActiveDevicePurchase());
  if (!purchase) return null;
  if (!persisted) {
    emitTrustedPaywallPurchase({
      originalTransactionId: purchase.originalTransactionId,
      signedTransactionInfo: purchase.signedTransactionInfo,
    });
  }
  const saved = await loadOnboardingProgress();
  const params: SignupResume['params'] = { postPaywall: 'true' };
  if (saved?.sport) params.sport = saved.sport;
  if (saved?.competitionDate) params.competitionDate = saved.competitionDate;
  return { pathname: '/(onboarding)/signup', params };
}

/**
 * Signed-in onboarding should return to the paywall when this device already
 * reached it. A stashed offer code is redeemed by the paywall itself.
 * Params come from that saved visit so the screen does not overwrite it with blanks.
 */
export async function pendingPaywallResume(): Promise<PaywallResume | null> {
  const saved = await loadOnboardingProgress();
  if (!saved?.reachedPaywall) return null;
  const params: PaywallResume['params'] = {};
  if (saved.sport) params.sport = saved.sport;
  if (saved.competitionDate) params.competitionDate = saved.competitionDate;
  return { pathname: '/(onboarding)/paywall', params };
}
