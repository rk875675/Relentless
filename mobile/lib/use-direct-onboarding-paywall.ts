import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState } from 'react-native';
import { useRouter } from 'expo-router';
import { useIsFocused } from '@react-navigation/native';
import { useAuth } from '@/lib/auth-context';
import { analytics } from '@/lib/analytics';
import { trackOnboardingPaywallViewed } from '@/lib/onboarding-analytics';
import { clearPaywallResumeFlag, saveOnboardingProgress } from '@/lib/onboarding-local-state';
import { ONBOARDING_PROGRESS } from '@/lib/onboarding-progress';
import {
  PROMO_CODE_CUSTOM_ACTION,
  SUPERWALL_ENABLED,
  SUPERWALL_ONBOARDING_PLACEMENT,
} from '@/lib/superwall-config';
import { clearTrustedPaywallPurchase, subscribeTrustedPaywallPurchase } from '@/lib/trusted-paywall-purchase';

let useSuperwall: any = () => ({
  registerPlacement: async () => {},
  preloadPaywalls: async () => {},
  isConfigured: false,
});
let useSuperwallEvents: any = () => {};
if (SUPERWALL_ENABLED) {
  try {
    useSuperwall = require('expo-superwall').useSuperwall;
    useSuperwallEvents = require('expo-superwall').useSuperwallEvents;
  } catch {}
}

/** Same timings as components/onboarding/PaywallSuperwall.tsx. */
const PRESENTATION_LOCK_MS = 1500;
const PRESENT_WATCHDOG_MS = 5000;

/**
 * Opens the Superwall onboarding paywall straight from the screen that calls it, with no
 * intermediate paywall screen. Mirrors PaywallSuperwall's pre-auth paths: a trusted purchase goes
 * to post-paywall signup, a "Have a code?" tap opens the code sheet. Signup is pushed (not replaced)
 * so the caller stays underneath, the same stack the paywall screen leaves after its own replace.
 *
 * Only for a user without a session; `canPresentDirect` is false otherwise and the caller keeps
 * routing to /(onboarding)/paywall, which owns the signed-in redemption and sync flows.
 */
export function useDirectOnboardingPaywall() {
  const router = useRouter();
  const isFocused = useIsFocused();
  const { session, hasPremiumAccess } = useAuth();
  const canPresentDirect = SUPERWALL_ENABLED && !session;

  const { registerPlacement, preloadPaywalls, isConfigured, getPresentationResult, dismiss } = useSuperwall((s: any) => ({
    registerPlacement: s.registerPlacement,
    preloadPaywalls: s.preloadPaywalls,
    isConfigured: s.isConfigured,
    getPresentationResult: s.getPresentationResult,
    dismiss: s.dismiss,
  }));

  const focusedRef = useRef(isFocused);
  focusedRef.current = isFocused;
  const userOpenedRef = useRef(false);
  const navigatedRef = useRef(false);
  const lockUntil = useRef(0);
  const lastPaywallOpenAt = useRef(0);
  const registerFailedAt = useRef(0);
  const promoOpeningRef = useRef(false);
  const sportRef = useRef<string | undefined>(undefined);
  const [opening, setOpening] = useState(false);
  const [promoSheetVisible, setPromoSheetVisible] = useState(false);

  useEffect(() => {
    if (!canPresentDirect || !isConfigured || !preloadPaywalls) return;
    preloadPaywalls([SUPERWALL_ONBOARDING_PLACEMENT]).catch(() => {});
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') preloadPaywalls([SUPERWALL_ONBOARDING_PLACEMENT]).catch(() => {});
    });
    return () => sub.remove();
  }, [canPresentDirect, isConfigured, preloadPaywalls]);

  const pushSignup = useCallback(
    (extraParams?: Record<string, string>) => {
      if (navigatedRef.current) return;
      navigatedRef.current = true;
      const sport = sportRef.current;
      router.push({
        pathname: '/(onboarding)/signup' as any,
        params: { ...(sport ? { sport } : {}), ...extraParams },
      });
    },
    [router],
  );

  // A paywall opened by another screen (the /paywall screen pushed on top) is not ours to handle.
  const ownsPresentation = () => userOpenedRef.current && focusedRef.current;

  useSuperwallEvents({
    onSuperwallEvent: (eventInfo: { event?: unknown }) => {
      const ev = eventInfo.event as Record<string, unknown> | undefined;
      const name = typeof ev?.event === 'string' ? ev.event : '';
      if (name === 'paywallOpen') lastPaywallOpenAt.current = Date.now();
      // Closing without buying returns to the caller, like the paywall screen's X: drop the resume flag.
      // A purchase resumes from the persisted trusted purchase instead, which RouteGuard checks first.
      if (name === 'paywallClose' && ownsPresentation() && !navigatedRef.current && !promoOpeningRef.current) {
        void clearPaywallResumeFlag();
      }
    },
    onCustomPaywallAction: (name: string) => {
      if (name !== PROMO_CODE_CUSTOM_ACTION || !ownsPresentation()) return;
      promoOpeningRef.current = true;
      dismiss?.().catch(() => {});
      setPromoSheetVisible(true);
    },
  });

  useEffect(() => {
    return subscribeTrustedPaywallPurchase(() => {
      if (!ownsPresentation()) return;
      pushSignup({ postPaywall: 'true' });
    });
  }, [pushSignup]);

  const open = useCallback(
    async (sport?: string) => {
      if (!canPresentDirect) return;
      const now = Date.now();
      if (now < lockUntil.current) return;
      lockUntil.current = now + PRESENTATION_LOCK_MS;
      userOpenedRef.current = true;
      navigatedRef.current = false;
      promoOpeningRef.current = false;
      sportRef.current = sport;
      setOpening(true);

      // Cold start resumes at /(onboarding)/paywall, exactly as if the paywall screen had opened.
      void saveOnboardingProgress({ sport });
      trackOnboardingPaywallViewed({
        step_key: 'paywall',
        step_index: ONBOARDING_PROGRESS.sportSelection + 1,
      });

      // See PaywallSuperwall.openPaywall: only shortcut to signup when the backend confirms access.
      if (getPresentationResult) {
        try {
          const result = await getPresentationResult(SUPERWALL_ONBOARDING_PLACEMENT);
          if (result?.type && result.type !== 'Paywall' && hasPremiumAccess) {
            pushSignup({ postPaywall: 'true' });
            setOpening(false);
            return;
          }
        } catch {}
      }

      const tapAt = Date.now();
      registerPlacement(SUPERWALL_ONBOARDING_PLACEMENT)
        .catch((err: unknown) => {
          registerFailedAt.current = Date.now();
          const msg =
            err instanceof Error && err.message
              ? err.message
              : 'Could not open the subscription options. Please try again.';
          Alert.alert('Subscription unavailable', msg, [{ text: 'OK' }]);
        })
        .finally(() => {
          setTimeout(() => setOpening(false), PRESENTATION_LOCK_MS);
        });

      setTimeout(() => {
        if (lastPaywallOpenAt.current >= tapAt) return;
        if (registerFailedAt.current >= tapAt) return;
        if (navigatedRef.current) return;
        preloadPaywalls?.([SUPERWALL_ONBOARDING_PLACEMENT])?.catch?.(() => {});
        analytics.capture('paywall_present_failed', { placement: SUPERWALL_ONBOARDING_PLACEMENT });
        Alert.alert('Subscription unavailable', 'Could not open the subscription options. Please try again.', [
          { text: 'OK' },
        ]);
      }, PRESENT_WATCHDOG_MS);
    },
    [canPresentDirect, getPresentationResult, hasPremiumAccess, pushSignup, registerPlacement, preloadPaywalls],
  );

  const promoSheetProps = {
    visible: promoSheetVisible,
    onClose: () => setPromoSheetVisible(false),
    // Pre-auth only: the sheet never redeems without a session.
    onRedeemed: () => setPromoSheetVisible(false),
    onValidatedPreAuth: (validated: { code: string }) => {
      setPromoSheetVisible(false);
      pushSignup({ postPaywall: 'true', promo: 'true', promoCode: validated.code });
    },
    // No Apple purchase on this path; see PaywallSuperwall.navigateToSignupForReferral.
    onReferralPreAuth: () => {
      setPromoSheetVisible(false);
      clearTrustedPaywallPurchase();
      pushSignup();
    },
  };

  return { canPresentDirect, open, opening, promoSheetProps };
}
