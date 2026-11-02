import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  DevSettings,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Updates from 'expo-updates';
import { useRouter } from 'expo-router';
import { CommonActions, useNavigation } from '@react-navigation/native';
import { markInAppAuthHubEntry } from '@/lib/auth-hub-entry';
import { useAuth } from '@/lib/auth-context';
import { analytics } from '@/lib/analytics';
import { trackOnboardingPaywallViewed, trackOnboardingPaywallDismissed } from '@/lib/onboarding-analytics';
import { ONBOARDING_PROGRESS } from '@/lib/onboarding-progress';
import { colors, spacing } from '@/lib/theme';
import {
  PROMO_CODE_CUSTOM_ACTION,
  SUPERWALL_ENABLED,
  SUPERWALL_ONBOARDING_PLACEMENT,
} from '@/lib/superwall-config';
import { SubscriptionLegalDisclosure } from '@/components/onboarding/SubscriptionLegalDisclosure';
import { PromoCodeSheet } from '@/components/PromoCodeSheet';
import { findActiveDevicePurchase, restoreFailureMessage, restorePurchasesViaStoreKit } from '@/lib/iap-restore';
import { clearPaywallResumeFlag, saveOnboardingProgress } from '@/lib/onboarding-local-state';
import {
  clearTrustedPaywallPurchase,
  emitTrustedPaywallPurchase,
  subscribeTrustedPaywallPurchase,
} from '@/lib/trusted-paywall-purchase';
import { isReferralEnabled, reconcileReferralPurchase } from '@/lib/referral';
import {
  loadPendingAppleOfferCode,
  loadPendingReferralClaim,
  type PendingReferralClaim,
} from '@/lib/referral-claim-state';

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

// Lock window to defeat Continue/Restore button-spam (StoreKit + Superwall both
// tolerate a single in-flight presentation; multiple back-to-back taps can race
// the entitlement state update). Long enough to cover the time between tap and
// Superwall sheet visible, short enough to not feel broken.
const PRESENTATION_LOCK_MS = 1500;

// How long after tapping Continue we wait for a paywallOpen event before
// declaring the presentation silently failed (stale SDK config).
const PRESENT_WATCHDOG_MS = 5000;

/**
 * Set when a code redemption hands off to the sync overlay. Module scope so it
 * survives the navPhase remount of this screen — which otherwise drops the
 * overlay and shows the raw paywall — but not an app reload, which is what
 * keeps the reload fallback below from ever looping.
 */
let redeemFinishingUntil = 0;
const REDEEM_FINISH_WINDOW_MS = 30_000;
/** One reload per JS session, and only after a redemption in it. */
let redeemReloadArmed = false;
/** Still on this screen this long after access + onboarding: navigation was swallowed. */
const STUCK_RESET_MS = 1200;
const STUCK_RELOAD_MS = 2800;

function reloadApp(): void {
  if (__DEV__) {
    DevSettings.reload();
    return;
  }
  void Updates.reloadAsync().catch(() => {});
}

type PaywallSuperwallProps = {
  sport?: string;
  competitionDate?: string;
};

export function PaywallSuperwall({ sport, competitionDate }: PaywallSuperwallProps) {
  const router = useRouter();
  const {
    session,
    completeOnboarding,
    hasPremiumAccess,
    onboardingComplete,
    refreshUserState,
    updateCompetitionDate,
    updateSport,
  } = useAuth();
  const navigation = useNavigation();

  const [isOpening, setIsOpening] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  /**
   * True while we are polling the backend for the entitlement after a referral
   * offer-code redemption. Covers the gap between Apple confirming the purchase
   * and our DB being updated so the user never sees the raw paywall after paying.
   *
   * null  → not syncing
   * false → timed out (show fallback message)
   */
  const [syncingSubscription, setSyncingSubscription] = useState<boolean | null>(() =>
    Date.now() < redeemFinishingUntil ? true : null,
  );
  /**
   * Set true the moment the user taps Continue. The navigate-to-signup effect
   * below requires this — it stops a passive entitlement grant (e.g. Superwall
   * detecting an existing sandbox sub during preload) from skipping the paywall
   * and dumping the user straight into signup before they ever interacted.
   */
  const [userOpenedPaywall, setUserOpenedPaywall] = useState(false);
  const lockUntil = useRef(0);

  useEffect(() => {
    saveOnboardingProgress({ sport, competitionDate });
    trackOnboardingPaywallViewed({
      step_key: 'paywall',
      step_index: ONBOARDING_PROGRESS.sportSelection + 1,
    });
  }, [sport, competitionDate]);

  // Email confirmation has no session on the signup screen, so sport and
  // competition date are not written there. Once this screen is open with a
  // session, persist the answers the paywall route already carries.
  useEffect(() => {
    if (!session) return;
    const comp = typeof competitionDate === 'string' ? competitionDate : '';
    const sportTrim = typeof sport === 'string' ? sport.trim() : '';
    if (comp) void updateCompetitionDate(comp).catch(() => {});
    if (sportTrim) void updateSport(sportTrim).catch(() => {});
  }, [session, sport, competitionDate, updateCompetitionDate, updateSport]);

  const { registerPlacement, preloadPaywalls, isConfigured, getPresentationResult, dismiss } = useSuperwall((s: any) => ({
    registerPlacement: s.registerPlacement,
    preloadPaywalls: s.preloadPaywalls,
    isConfigured: s.isConfigured,
    getPresentationResult: s.getPresentationResult,
    dismiss: s.dismiss,
  }));

  // Preload the onboarding paywall whenever this screen mounts and Superwall
  // is configured. The SDK's cached paywall config can go stale when the app
  // is backgrounded — registerPlacement then fires `triggerFire` and
  // `paywallPresentationRequest` but never `paywallOpen`, so tapping Continue
  // looks like nothing happens. Re-preload on every foreground transition too.
  useEffect(() => {
    if (!isConfigured || !preloadPaywalls) return;
    preloadPaywalls([SUPERWALL_ONBOARDING_PLACEMENT]).catch(() => {});
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        preloadPaywalls([SUPERWALL_ONBOARDING_PLACEMENT]).catch(() => {});
      }
    });
    return () => sub.remove();
  }, [isConfigured, preloadPaywalls]);

  const navigatedToSignup = useRef(false);
  // Let the polling loop in handlePromoRedeemed bail early once the entitlement
  // is confirmed — avoids spurious setState after unmount.
  const hasPremiumAccessRef = useRef(hasPremiumAccess);
  useEffect(() => {
    hasPremiumAccessRef.current = hasPremiumAccess;
  }, [hasPremiumAccess]);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  // True on the instance whose handlePromoRedeemed loop owns the overlay.
  const ownsRedeemLoop = useRef(false);

  const navigateToSignup = (extraParams?: Record<string, string>) => {
    if (navigatedToSignup.current) return;
    navigatedToSignup.current = true;
    router.replace({
      pathname: '/(onboarding)/signup' as any,
      params: {
        postPaywall: 'true',
        ...(sport ? { sport } : {}),
        ...(competitionDate ? { competitionDate } : {}),
        ...extraParams,
      },
    });
  };

  /**
   * Signup route for a pre-auth referral invitee.
   *
   * Deliberately omits postPaywall: that flow requires a verified purchase and
   * throws without one. This invitee has not bought anything yet — redeeming
   * the offer code IS their purchase, and it can only happen once the account
   * exists, because claiming binds the code to a user.
   */
  const navigateToSignupForReferral = () => {
    if (navigatedToSignup.current) return;
    navigatedToSignup.current = true;
    setPromoSheetVisible(false);
    // Clear the in-memory trusted purchase so signup.tsx cannot see a stale
    // Superwall event value and mistakenly enter the post-paywall purchase
    // verification loop. This path has no Apple purchase yet — the invitee
    // redeems the offer code after account creation.
    clearTrustedPaywallPurchase();
    router.replace({
      pathname: '/(onboarding)/signup' as any,
      params: {
        ...(sport ? { sport } : {}),
        ...(competitionDate ? { competitionDate } : {}),
      },
    });
  };

  // -------------------------------------------------------------------------
  // Promo codes: the Superwall paywall's "Have a code?" element fires the
  // PROMO_CODE_CUSTOM_ACTION custom action. Dismiss the Superwall sheet (a RN
  // Modal would render behind its native view controller) and open the native
  // code-entry sheet. Signed-in users redeem inside the sheet immediately;
  // pre-auth users get the validated code stashed and continue to signup,
  // where the redemption runs right after the account exists.
  // -------------------------------------------------------------------------
  const [promoSheetVisible, setPromoSheetVisible] = useState(false);

  // A referral invitee who chose a plan before signing up comes back here with
  // an account. Reopen the sheet and finish the claim rather than making them
  // type the code again. Inert unless the feature is on and a stash exists.
  const [resumeReferral, setResumeReferral] = useState<PendingReferralClaim | null>(null);
  const [resumeAppleCode, setResumeAppleCode] = useState<string | null>(null);
  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    void (async () => {
      const appleCode = await loadPendingAppleOfferCode();
      if (cancelled) return;
      if (appleCode) {
        setResumeAppleCode(appleCode);
        setPromoSheetVisible(true);
        return;
      }
      if (!(await isReferralEnabled())) return;
      const pending = await loadPendingReferralClaim();
      if (!pending || cancelled) return;
      setResumeReferral(pending);
      setPromoSheetVisible(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [session]);

  // Timestamp of the last paywallOpen event. Used by the presentation watchdog
  // below to detect the documented stale-config failure where registerPlacement
  // fires triggerFire but the paywall never actually presents.
  const lastPaywallOpenAt = useRef(0);
  const registerFailedAt = useRef(0);

  useSuperwallEvents({
    onSuperwallEvent: (eventInfo: { event?: unknown }) => {
      const ev = eventInfo.event as Record<string, unknown> | undefined;
      const name = typeof ev?.event === 'string' ? ev.event : '';
      if (name === 'paywallOpen') lastPaywallOpenAt.current = Date.now();
    },
    onCustomPaywallAction: (name: string) => {
      if (name !== PROMO_CODE_CUSTOM_ACTION) return;
      dismiss?.().catch(() => {});
      setPromoSheetVisible(true);
    },
  });

  const handlePromoRedeemed = (kind?: 'apple') => {
    setPromoSheetVisible(false);
    setResumeReferral(null);
    setResumeAppleCode(null);

    // Show a loading screen immediately — never leave the user staring at the
    // paywall after they just paid. Poll until the entitlement flips active
    // (the server may need a few seconds to process the Apple notification or
    // drain the pending-notification queue). The effect below calls
    // completeOnboarding the moment hasPremiumAccess becomes true.
    redeemFinishingUntil = Date.now() + REDEEM_FINISH_WINDOW_MS;
    redeemReloadArmed = true;
    ownsRedeemLoop.current = true;
    setSyncingSubscription(true);

    void (async () => {
      // Restore may attach the newest StoreKit receipt on this phone — which
      // can be the sharer's sandbox subscription. Always reconcile afterward
      // so the offer-code Apple id wins even if hasPremiumAccess is already true.
      await restorePurchasesViaStoreKit().catch(() => {});
      await refreshUserState().catch(() => {});

      const POLL_INTERVALS_MS = [0, 2000, 4000, 6000, 10000];
      // Restore shares the per-user billing rate limit with signup's own
      // verification; stop once the server has refused this subscription twice.
      let appleRefusals = 0;
      for (const ms of POLL_INTERVALS_MS) {
        if (ms > 0) await new Promise<void>((r) => setTimeout(r, ms));
        try {
          if (kind === 'apple') {
            // An App Store Connect offer code has no invite to reconcile; only
            // a device restore can link its subscription. The navPhase remount
            // replaces this instance once access lands; stop restoring then.
            if (!mountedRef.current || hasPremiumAccessRef.current) return;
            if (ms === 0) continue;
            const restored = await restorePurchasesViaStoreKit().catch(() => null);
            if (restored?.ok) await refreshUserState().catch(() => {});
            else if (restored && restored.reason === 'sync_failed') appleRefusals += 1;
            if (hasPremiumAccessRef.current) return;
            if (appleRefusals >= 2) break;
            continue;
          }
          const ok = await reconcileReferralPurchase();
          if (ok) {
            await refreshUserState().catch(() => {});
            if (hasPremiumAccessRef.current) return;
          }
        } catch {}
      }
      // All retries exhausted: surface a fallback message so the user is not
      // silently stuck.
      if (!mountedRef.current) return;
      redeemFinishingUntil = 0;
      setSyncingSubscription(false);
    })();
  };

  // Carry the code in the nav params as well as the AsyncStorage stash —
  // if the stash write is ever lost, signup.tsx falls back to the param so a
  // promo signup can never silently degrade into a purchase-restore signup.
  const handlePromoValidatedPreAuth = (validated: { code: string }) => {
    setPromoSheetVisible(false);
    navigateToSignup({ promo: 'true', promoCode: validated.code });
  };

  // Only a trusted purchase event (emitted from SuperwallInner after the Apple
  // sheet was observed) may move a user to signup. Raw `hasPremiumAccess` /
  // ACTIVE state is not enough because monthly sandbox sticky subscriptions
  // can emit ACTIVE without a new payment sheet.
  //
  // Both authenticated and unauthenticated users go through signup.tsx so the
  // subscription is synced to the DB before onboarding is marked complete. The
  // previous session-branch called completeOnboarding() immediately without
  // awaiting the sync, causing `onboarding_completed=true` + `status='none'`
  // in the DB for new accounts where the Apple Server API is slow to index the
  // first transaction — resulting in 403s on every tab API call.
  useEffect(() => {
    return subscribeTrustedPaywallPurchase(() => {
      if (!userOpenedPaywall) return;
      navigateToSignup();
    });
  }, [userOpenedPaywall, router, sport, competitionDate]);

  // Authenticated users can still be routed by the normal local entitlement
  // state. Unauthenticated users are intentionally excluded here to prevent
  // no-payment monthly ACTIVE events from skipping the paywall.
  // Guard: if this component already sent the user to signup, do not call
  // completeOnboarding here — signup.tsx owns that step and will only call it
  // after the purchase is verified. Calling it here first would mark
  // onboarding_completed=true in the DB before entitlement is confirmed,
  // trapping the user in a paywall loop on the next cold start.
  useEffect(() => {
    if (!hasPremiumAccess) return;
    if (navigatedToSignup.current) return;
    if (session) {
      completeOnboarding({ requireUser: true }).catch(() => {});
    }
  }, [hasPremiumAccess, session, completeOnboarding]);

  // Still mounted after onboarding completed with access: RouteGuard's
  // replace('/(tabs)') was swallowed (the post-OAuth navigation state it
  // documents). Try the full reset signup.tsx uses; right after a redemption,
  // where even that has been observed to drop, fall back to a reload — cold
  // start routes a subscribed, onboarded user straight to tabs. Unmounting
  // (i.e. navigation worked) cancels both.
  useEffect(() => {
    if (!hasPremiumAccess || !onboardingComplete || !session) return;
    if (navigatedToSignup.current) return;
    const resetTimer = setTimeout(() => {
      if (navigatedToSignup.current || !navigation.isFocused()) return;
      const root = navigation.getParent() ?? navigation;
      try {
        root.dispatch(CommonActions.reset({ index: 0, routes: [{ name: '(tabs)' }] }));
      } catch {
        router.replace('/(tabs)' as any);
      }
    }, STUCK_RESET_MS);
    const reloadTimer = setTimeout(() => {
      if (!redeemReloadArmed || navigatedToSignup.current || !navigation.isFocused()) return;
      redeemReloadArmed = false;
      redeemFinishingUntil = 0;
      reloadApp();
    }, STUCK_RELOAD_MS);
    return () => {
      clearTimeout(resetTimer);
      clearTimeout(reloadTimer);
    };
  }, [hasPremiumAccess, onboardingComplete, session, navigation, router]);

  // A remounted instance inherits the overlay (see redeemFinishingUntil) but
  // not the loop that ends it, so it ends it itself at the window's close.
  useEffect(() => {
    if (syncingSubscription !== true || hasPremiumAccess || ownsRedeemLoop.current) return;
    const t = setTimeout(() => {
      redeemFinishingUntil = 0;
      setSyncingSubscription(false);
    }, Math.max(0, redeemFinishingUntil - Date.now()));
    return () => clearTimeout(t);
  }, [syncingSubscription, hasPremiumAccess]);

  const acquireLock = (): boolean => {
    const now = Date.now();
    if (now < lockUntil.current) return false;
    lockUntil.current = now + PRESENTATION_LOCK_MS;
    return true;
  };

  const openPaywall = async () => {
    setUserOpenedPaywall(true);
    if (!acquireLock()) return;
    setIsOpening(true);

    // Pre-check: if Superwall won't present (e.g. device already has an
    // active subscription → noAudienceMatch), skip straight to signup so the
    // user isn't stuck with a dead Continue button.
    //
    // Guard: only shortcut to signup when our backend actually confirms the
    // user has premium access. Superwall's internal StoreKit subscription
    // cache can go stale — an expired sandbox subscription may still read as
    // "subscribed" inside the SDK, causing getPresentationResult to return
    // UserIsSubscribed / noAudienceMatch even though the user genuinely needs
    // to re-subscribe. Without this guard, the expired user is dumped into
    // signup's post-paywall verification flow, which fails and surfaces
    // "Setup needs another try — could not verify your subscription."
    if (getPresentationResult) {
      try {
        const result = await getPresentationResult(SUPERWALL_ONBOARDING_PLACEMENT);
        if (__DEV__) console.log('[Superwall] getPresentationResult:', JSON.stringify(result));
        if (result?.type && result.type !== 'Paywall') {
          if (hasPremiumAccess) {
            navigateToSignup();
            setIsOpening(false);
            return;
          }
          if (__DEV__) console.log('[Superwall] pre-check returned', result.type, 'but hasPremiumAccess is false — skipping signup shortcut');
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
        setTimeout(() => setIsOpening(false), PRESENTATION_LOCK_MS);
      });

    // Watchdog for the stale-config failure documented above: registerPlacement
    // resolves, triggerFire/preload events fire, but the paywall never presents
    // (no paywallOpen) — leaving a silently dead Continue button. Purely
    // additive: no-ops when the paywall opened, the pre-check routed to signup,
    // or registerPlacement already surfaced its own error alert. Otherwise
    // re-prime the SDK config (what an app restart effectively does) so the
    // next tap works, and reuse the existing failure alert.
    setTimeout(() => {
      if (lastPaywallOpenAt.current >= tapAt) return;
      if (registerFailedAt.current >= tapAt) return;
      if (navigatedToSignup.current) return;
      preloadPaywalls?.([SUPERWALL_ONBOARDING_PLACEMENT])?.catch?.(() => {});
      analytics.capture('paywall_present_failed', {
        placement: SUPERWALL_ONBOARDING_PLACEMENT,
      });
      Alert.alert(
        'Subscription unavailable',
        'Could not open the subscription options. Please try again.',
        [{ text: 'OK' }],
      );
    }, PRESENT_WATCHDOG_MS);
  };

  const handleRestore = () => {
    if (isRestoring || isOpening) return;
    if (!session) {
      // No account yet, but this Apple ID may already own the subscription
      // (bought, then quit before signup). Signup's post-paywall verification
      // attaches it to the account that gets created; the server still decides.
      if (!acquireLock()) return;
      setIsRestoring(true);
      void findActiveDevicePurchase()
        .then((purchase) => {
          if (purchase) {
            emitTrustedPaywallPurchase({
              originalTransactionId: purchase.originalTransactionId,
              signedTransactionInfo: purchase.signedTransactionInfo,
            });
            navigateToSignup();
            return;
          }
          promptSignInToRestore();
        })
        .finally(() => setIsRestoring(false));
      return;
    }
    if (!acquireLock()) return;
    setIsRestoring(true);
    void (async () => {
      try {
        const res = await restorePurchasesViaStoreKit();
        if (res.ok) {
          await refreshUserState().catch(() => {});
        } else {
          Alert.alert(
            'Restore purchases',
            restoreFailureMessage(
              res,
              'No active subscription was found on this Apple ID. Tap Continue to start a free trial.',
            ),
          );
        }
      } finally {
        setIsRestoring(false);
      }
    })();
  };

  const promptSignInToRestore = () => {
    Alert.alert(
      'Sign in to restore',
      'Restore purchases requires an existing account. Please sign in first.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign In',
          onPress: () => {
            markInAppAuthHubEntry();
            router.push({ pathname: '/(auth)' as any, params: { from: 'app' } });
          },
        },
      ],
    );
  };

  const continueDisabled = isOpening;

  /**
   * X returns to sport-selection with full back history when possible.
   * For replace-style entries (cold start saved progress), fall back to a fresh replace.
   * Clear the saved reachedPaywall flag so the next reload doesn't bounce them back.
   */
  const handleClose = () => {
    trackOnboardingPaywallDismissed({
      step_key: 'paywall',
      step_index: ONBOARDING_PROGRESS.sportSelection + 1,
      button_key: 'close',
    });
    void clearPaywallResumeFlag();
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace({
      pathname: '/(onboarding)/sport-selection' as any,
      params: sport ? { sport } : {},
    });
  };

  // -------------------------------------------------------------------------
  // Post-redemption loading overlay — shown after the user pays via an offer
  // code while we wait for the entitlement to sync. Covers the whole screen
  // so the user never sees the raw paywall after paying.
  // -------------------------------------------------------------------------
  if (syncingSubscription === true || syncingSubscription === false) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.syncOverlay}>
          {syncingSubscription ? (
            <>
              <ActivityIndicator size="large" color={colors.accentLight} />
              <Text style={styles.syncTitle}>Activating your subscription…</Text>
              <Text style={styles.syncBody}>
                Confirming your purchase with Apple. This usually takes a few seconds.
              </Text>
            </>
          ) : (
            <>
              <Text style={styles.syncTitle}>Almost there</Text>
              <Text style={styles.syncBody}>
                Your purchase was received but activation is taking longer than expected.
                Tap below to finish setup, or come back in a moment.
              </Text>
              <TouchableOpacity
                style={styles.button}
                onPress={() => {
                  setSyncingSubscription(null);
                  void restorePurchasesViaStoreKit().then((res) => {
                    if (res.ok) refreshUserState().catch(() => {});
                  }).catch(() => {});
                }}
                activeOpacity={0.85}
              >
                <Text style={styles.buttonText}>Try Restore Purchases</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.headerRow}>
        <View style={styles.headerSpacer} />
        <TouchableOpacity
          style={styles.closeBtn}
          onPress={handleClose}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          accessibilityRole="button"
          accessibilityLabel="Close"
        >
          <Ionicons name="close" size={28} color={colors.textSecondary} />
        </TouchableOpacity>
      </View>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.topSection}>
          <Text style={styles.badge}>RELENTLESS PREMIUM</Text>
          <Text style={styles.title}>Unlock Relentless</Text>
          <Text style={styles.body}>
            Get full access to daily mindset training, MAC progress tracking, and tools to help you
            compete with confidence.
          </Text>
        </View>

        <View style={styles.bottomSection}>
          <SubscriptionLegalDisclosure />

          <View style={styles.dots}>
            <View style={styles.dot} />
            <View style={styles.dot} />
            <View style={styles.dot} />
            <View style={styles.dot} />
            <View style={styles.dot} />
            <View style={[styles.dot, styles.dotActive]} />
          </View>

          <TouchableOpacity
            style={[styles.button, continueDisabled && styles.buttonDisabled]}
            onPress={openPaywall}
            disabled={continueDisabled}
            activeOpacity={0.85}
          >
            {isOpening ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Text style={styles.buttonText}>Continue</Text>
            )}
          </TouchableOpacity>

          <View style={styles.footerRow}>
            <TouchableOpacity
              style={styles.footerLink}
              onPress={handleRestore}
              disabled={isRestoring || isOpening}
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Restore purchases"
            >
              {isRestoring ? (
                <ActivityIndicator color={colors.textMuted} />
              ) : (
                <Text style={styles.footerLinkText}>Restore purchases</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>

        <PromoCodeSheet
          visible={promoSheetVisible}
          onClose={() => {
            setPromoSheetVisible(false);
            setResumeReferral(null);
            setResumeAppleCode(null);
          }}
          onRedeemed={handlePromoRedeemed}
          onValidatedPreAuth={handlePromoValidatedPreAuth}
          onReferralPreAuth={navigateToSignupForReferral}
          resumeReferral={resumeReferral}
          resumeAppleCode={resumeAppleCode}
        />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  syncOverlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    gap: spacing.lg,
  },
  syncTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.white,
    textAlign: 'center',
  },
  syncBody: {
    fontSize: 15,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 22,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingBottom: 4,
  },
  headerSpacer: { flex: 1 },
  closeBtn: { padding: 4 },
  scroll: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.lg,
  },
  topSection: { paddingTop: spacing.lg },
  badge: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.accentLight,
    letterSpacing: 2,
    marginBottom: spacing.md,
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    color: colors.white,
    marginBottom: spacing.md,
    lineHeight: 36,
  },
  body: {
    fontSize: 16,
    color: colors.textSecondary,
    lineHeight: 24,
    marginBottom: spacing.md,
  },
  bottomSection: { marginTop: spacing.xl },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    marginBottom: spacing.lg,
  },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.border },
  dotActive: { backgroundColor: colors.accentLight, width: 24 },
  button: {
    backgroundColor: colors.accent,
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
    minHeight: 52,
    justifyContent: 'center',
  },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { color: colors.white, fontSize: 16, fontWeight: '700' },
  footerRow: {
    marginTop: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 28,
  },
  footerLink: {
    paddingVertical: 4,
    minWidth: 100,
    alignItems: 'center',
  },
  footerLinkText: { color: colors.textMuted, fontSize: 14 },
});
