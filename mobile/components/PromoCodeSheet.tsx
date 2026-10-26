import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  AppState,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { copyText, isClipboardAvailable } from '@/lib/clipboard';
import { useAuth } from '@/lib/auth-context';
import { analytics } from '@/lib/analytics';
import {
  redeemPromoCode,
  validatePromoCode,
  type PromoCodeType,
  type ValidatedPromoCode,
} from '@/lib/promo-codes';
import { savePendingPromoCode } from '@/lib/promo-code-state';
import {
  clearPendingAppleOfferCode,
  clearPendingReferralClaim,
  savePendingAppleOfferCode,
  savePendingReferralClaim,
  type PendingReferralClaim,
} from '@/lib/referral-claim-state';
import {
  claimReferralCode,
  isReferralEnabled,
  latestStoreKitPurchaseAt,
  looksLikeAppleOfferCode,
  looksLikeOfferCode,
  presentAppleOfferCodeSheet,
  reconcileReferralPurchase,
  recognizeReferralCode,
  watchStoreKitPurchases,
  type ReferralCadence,
  type ReferralClaimErrorCode,
} from '@/lib/referral';
import { restorePurchasesViaStoreKit } from '@/lib/iap-restore';
import { colors, spacing } from '@/lib/theme';
import {
  trackReferralCadenceSelected,
  trackReferralCodeRecognized,
  trackReferralOfferSheetPresented,
  trackReferralOfferSheetResult,
} from '@/lib/referral-analytics';

// ---------------------------------------------------------------------------
// HUMAN INPUT NEEDED — placeholder copy. Every user-facing string for the
// promo-code sheet lives in this one block; review/replace before release.
//
// The referral strings below are additionally constrained by PRD 10.5.9: they
// must anchor on the teammate's first payment rather than trial completion.
// Rule 3 is satisfied by naming the invitee's real period — they have already
// chosen monthly or annual before the redeem pane appears.
//
// "20% off" is permitted because every configured point is at least 20% below
// list: $4.99→$3.99, $39.99→$31.99, $59.99→$47.99, $7.99→$6.39 (20.03%).
//
// Per PRD 10.5.9 as amended 2026-09-12, the copy does not have to state that
// the price returns to full afterward — see the note in
// mobile/app/referral/index.tsx.
// ---------------------------------------------------------------------------
const COPY = {
  title: 'Enter your code',
  placeholder: 'Code',
  submit: 'Apply code',
  cancel: 'Cancel',
  invalid: 'This code is not valid.',
  network: 'Could not check your code. Please try again.',
  alreadyUsed: 'This code has already been used.',
  alreadyEntitled: 'You already have an active subscription.',
  redeemFailed: 'Could not redeem your code. Please try again.',
  // --- referral path ---
  cadenceTitle: 'Choose your plan',
  cadenceMonthly: 'Monthly',
  cadenceAnnual: 'Annual',
  cadenceBack: 'Back',
  redeemTitle: 'Redeem in the App Store',
  // Cadence-aware: the invitee has already chosen their plan by this point, so
  // the copy names the real period instead of saying "billing period".
  //
  // HUMAN INPUT NEEDED — the location of Apple's code field is NOT asserted
  // here. "Redeem Code" is the sheet's own title, which is stable, but where
  // the field sits on it varies by iOS version and is not documented. Confirm
  // on device during the sandbox pass, then make this more specific if the
  // layout is reliable.
  redeemInstructions: (cadence: ReferralCadence, canCopy: boolean) =>
    `${canCopy ? 'Tap the code to copy it, then tap Continue' : 'Tap Continue'} to open Apple's Redeem Code screen and enter it there for 20% off your first ${cadence === 'annual' ? 'year' : 'month'}.`,
  codeCopied: 'Copied',
  redeemOpen: 'Continue',
  redeemDone: 'Done',
  redeemCheckingTitle: 'Activating your subscription…',
  redeemCheckingBody: 'Confirming your purchase with Apple. This usually takes a few seconds.',
  referralUnavailable: 'This offer is temporarily unavailable. Please try again later.',
  referralSelfShare: 'You cannot use your own invite.',
  referralAlreadyReceived: 'This account has already used a referral offer.',
  // --- App Store Connect offer code path (HUMAN INPUT NEEDED: placeholder) ---
  appleRedeemInstructions: (canCopy: boolean) =>
    `${canCopy ? 'Tap the code to copy it, then tap Continue' : 'Tap Continue'} to open Apple's Redeem Code screen and enter it there.`,
};

/** Which pane of the sheet is showing. Entry is the only creator-path pane. */
type Step = 'entry' | 'cadence' | 'redeem';

function referralErrorCopy(code: ReferralClaimErrorCode): string {
  switch (code) {
    case 'SELF_SHARE':
    case 'RECIPROCITY_BLOCKED':
      return COPY.referralSelfShare;
    case 'ALREADY_RECEIVED':
      return COPY.referralAlreadyReceived;
    case 'POOL_UNAVAILABLE':
      return COPY.referralUnavailable;
    case 'NETWORK':
      return COPY.network;
    // INVALID_CODE, FEATURE_DISABLED and RATE_LIMITED all collapse into the
    // generic error so the sheet never reveals which code system was probed,
    // or that a referral system exists at all (PRD 10.5.7).
    default:
      return COPY.invalid;
  }
}

type PromoCodeSheetProps = {
  visible: boolean;
  onClose: () => void;
  /**
   * Signed-in path: the code was redeemed; refresh state + route. 'apple' means
   * an App Store Connect offer code, which only a device restore can link.
   * promoType is set for a promo.relentless redemption.
   */
  onRedeemed: (kind?: 'apple', promoType?: PromoCodeType) => void;
  /** Pre-auth path: the code was validated and stashed; continue to signup. */
  onValidatedPreAuth: (validated: ValidatedPromoCode) => void;
  /**
   * Pre-auth referral path: the code and cadence are stashed, but claiming
   * needs an account first. The paywall routes to signup, WITHOUT the
   * post-paywall flow — that one demands a verified purchase, and this user
   * has not bought anything yet.
   */
  onReferralPreAuth?: () => void;
  /**
   * Set when the paywall reopens the sheet after signup to finish a stashed
   * referral claim. Sends the sheet straight to the claim step.
   */
  resumeReferral?: PendingReferralClaim | null;
  /**
   * Set when the paywall reopens the sheet after signup with an App Store
   * Connect offer code entered pre-auth. Sends the sheet straight to redeem.
   */
  resumeAppleCode?: string | null;
  /**
   * Profile entry. Only a promo.relentless code can succeed. Unknown strings
   * stay invalid and are not handed to Apple or the referral offer flow.
   */
  creatorOnly?: boolean;
};

export function PromoCodeSheet({
  visible,
  onClose,
  onRedeemed,
  onValidatedPreAuth,
  onReferralPreAuth,
  resumeReferral,
  resumeAppleCode,
  creatorOnly = false,
}: PromoCodeSheetProps) {
  const { session } = useAuth();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [step, setStep] = useState<Step>('entry');
  const [issuedCode, setIssuedCode] = useState('');
  // Kept so the redeem copy can name the actual period the invitee bought,
  // rather than a generic one.
  const [issuedCadence, setIssuedCadence] = useState<ReferralCadence>('monthly');
  // 'apple': the redeem pane is showing a code this app does not own; Apple
  // validates it inside its own sheet.
  const [redeemKind, setRedeemKind] = useState<'referral' | 'apple'>('referral');
  const [checkingPurchase, setCheckingPurchase] = useState(false);
  const dismissedWhileChecking = useRef(false);

  // Resolved once, not per render: an older binary has no clipboard module, in
  // which case the copy must not promise a tap that does nothing.
  const canCopyCode = useRef(isClipboardAvailable()).current;
  const copiedOpacity = useRef(new Animated.Value(0)).current;
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
    };
  }, []);

  const handleCopyCode = async () => {
    if (!issuedCode) return;
    if (!(await copyText(issuedCode))) return;

    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    // Re-tapping restarts the badge rather than queueing a second fade.
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    copiedOpacity.setValue(0);
    Animated.timing(copiedOpacity, {
      toValue: 1,
      duration: 140,
      useNativeDriver: true,
    }).start();
    copiedTimer.current = setTimeout(() => {
      Animated.timing(copiedOpacity, {
        toValue: 0,
        duration: 260,
        useNativeDriver: true,
      }).start();
    }, 1200);
  };

  const reset = () => {
    setCode('');
    setBusy(false);
    setError('');
    setStep('entry');
    setIssuedCode('');
    setRedeemKind('referral');
    setCheckingPurchase(false);
  };

  const handleClose = () => {
    if (busy) return;
    reset();
    onClose();
  };

  // Apple reports nothing when its sheet is cancelled, so the purchase check
  // keeps running after this; a late redemption still reaches onRedeemed.
  const handleDismissWhileChecking = () => {
    dismissedWhileChecking.current = true;
    reset();
    onClose();
  };

  // Resuming after signup: the code and cadence were chosen before the account
  // existed, so claim now rather than making the user type it a second time.
  const resumeStarted = useRef(false);
  useEffect(() => {
    if (!visible || !resumeReferral || !session || resumeStarted.current) return;
    resumeStarted.current = true;
    setCode(resumeReferral.code);
    void handleCadence(resumeReferral.cadence, resumeReferral.code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, resumeReferral, session]);

  const resumeAppleStarted = useRef(false);
  useEffect(() => {
    if (!visible || !resumeAppleCode || !session || resumeAppleStarted.current) return;
    resumeAppleStarted.current = true;
    void clearPendingAppleOfferCode();
    showAppleRedeem(resumeAppleCode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, resumeAppleCode, session]);

  /** Hand a code this app does not own to Apple's redemption sheet. */
  const showAppleRedeem = (appleCode: string) => {
    setBusy(false);
    setRedeemKind('apple');
    setIssuedCode(appleCode);
    setStep('redeem');
    void copyText(appleCode);
  };

  /**
   * Creator lookup missed. Referral codes go to the cadence picker; anything
   * else that could be an App Store Connect offer code goes to Apple's sheet.
   */
  const routeUnownedCode = async (trimmed: string) => {
    const referralOn =
      looksLikeOfferCode(trimmed) &&
      (session || onReferralPreAuth) &&
      (await isReferralEnabled());
    if (referralOn) {
      const kind = await recognizeReferralCode(trimmed);
      // An unanswered check falls back to the referral path, which is what
      // every referral-shaped code did before this check existed.
      if (kind === 'referral' || kind === 'error') {
        setBusy(false);
        // The invitee picks a plan before redemption, and is always issued a
        // code for the current live SKU for that cadence (PRD 10.5.4).
        trackReferralCodeRecognized({ has_account: !!session });
        setStep('cadence');
        return;
      }
    }

    if (!looksLikeAppleOfferCode(trimmed) || (!session && !onReferralPreAuth)) {
      setError(COPY.invalid);
      setBusy(false);
      return;
    }

    // No account yet: redeeming starts the subscription, which has to attach
    // to an account, so sign up first and resume from the paywall.
    if (!session) {
      await savePendingAppleOfferCode(trimmed);
      reset();
      onReferralPreAuth?.();
      return;
    }

    showAppleRedeem(trimmed);
  };

  const handleSubmit = async () => {
    const trimmed = code.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError('');

    const validated = await validatePromoCode(trimmed);
    if (!validated.ok) {
      // Creator codes take precedence and their path is unchanged (PRD
      // 10.5.10). Only a string the creator system does not recognize is
      // offered to the referral system, and the two are told apart by which
      // table owns the code rather than by inspecting the string — creator
      // codes have no reserved format, so no prefix or length test would be
      // safe. The profile entry never offers that second path.
      if (validated.reason === 'invalid' && !creatorOnly) {
        await routeUnownedCode(trimmed);
        return;
      }
      setError(validated.reason === 'invalid' ? COPY.invalid : COPY.network);
      setBusy(false);
      return;
    }

    // Client-side capture (works pre-auth; merges into the person on identify)
    // — this is the first step of the Phase 2 creator funnel.
    analytics.capture('promo_code_validated', {
      promo_code: validated.data.code,
      promo_creator: validated.data.creator.slug,
      promo_code_type: validated.data.type,
      promo_months: validated.data.months,
    });

    if (session) {
      const redeemed = await redeemPromoCode(validated.data.code);
      setBusy(false);
      if (!redeemed.ok) {
        setError(
          redeemed.errorCode === 'CODE_FULLY_REDEEMED'
            ? COPY.alreadyUsed
            : redeemed.errorCode === 'ALREADY_ENTITLED'
              ? COPY.alreadyEntitled
              : redeemed.errorCode === 'INVALID_CODE'
                ? COPY.invalid
                : redeemed.error ?? COPY.redeemFailed,
        );
        return;
      }
      reset();
      onRedeemed(undefined, validated.data.type);
      return;
    }

    await savePendingPromoCode({
      code: validated.data.code,
      type: validated.data.type,
      months: validated.data.months,
      creatorName: validated.data.creator.name,
      creatorSlug: validated.data.creator.slug,
      validatedAt: new Date().toISOString(),
    });
    setBusy(false);
    reset();
    onValidatedPreAuth(validated.data);
  };

  // -------------------------------------------------------------------------
  // Referral path (PRD 10.5.4)
  // -------------------------------------------------------------------------

  const handleCadence = async (cadence: ReferralCadence, codeOverride?: string) => {
    if (busy) return;
    const entered = (codeOverride ?? code).trim();
    if (!entered) return;

    // No account yet: the claim has to wait, because binding the code to a
    // user is what makes attribution work at all.
    if (!session) {
      trackReferralCadenceSelected({ cadence, has_account: false });
      await savePendingReferralClaim({
        code: entered,
        cadence,
        savedAt: new Date().toISOString(),
      });
      reset();
      onReferralPreAuth?.();
      return;
    }

    setBusy(true);
    setError('');

    trackReferralCadenceSelected({ cadence, has_account: true });
    const claimed = await claimReferralCode(entered, cadence);
    setBusy(false);

    if (!claimed.ok) {
      // A stashed claim that the server rejects must not follow the user
      // around; they can re-enter a code from here.
      void clearPendingReferralClaim();
      setError(referralErrorCopy(claimed.errorCode));
      setStep('entry');
      return;
    }

    void clearPendingReferralClaim();

    // Not necessarily the string they typed: choosing the other cadence
    // issues the code for that plan instead, so the redeem pane has to show
    // whatever the server actually bound.
    setIssuedCode(claimed.code);
    setIssuedCadence(cadence);
    setStep('redeem');
    void copyText(claimed.code);
  };

  const handlePresentRedemption = async () => {
    if (busy) return;
    setBusy(true);
    const isReferral = redeemKind === 'referral';
    if (isReferral) trackReferralOfferSheetPresented({ cadence: issuedCadence });

    // presentCodeRedemptionSheetIOS often resolves when the sheet *opens*,
    // not when it closes. Confirm as soon as StoreKit sees a new purchase or
    // the app returns from Apple — do not leave the user on the copy pane.
    const beforeAt = await latestStoreKitPurchaseAt();
    let confirmed = false;
    let advanced = false;
    const advance = () => {
      if (advanced) return;
      advanced = true;
      setBusy(false);
      setCheckingPurchase(false);
      reset();
      onRedeemed(isReferral ? undefined : 'apple');
    };
    // Waiting only helps while StoreKit has not surfaced the purchase yet. Once
    // restore reaches the server and is refused (e.g. this Apple ID's
    // subscription belongs to another account), retrying just burns the
    // per-user billing rate limit that signup's own verification also uses.
    let serverRefusals = 0;
    const APPLE_MAX_SERVER_REFUSALS = 2;
    const confirmIfPurchased = async (): Promise<boolean> => {
      if (confirmed) return true;
      if ((await latestStoreKitPurchaseAt()) > beforeAt) {
        confirmed = true;
        return true;
      }
      if (!isReferral && serverRefusals >= APPLE_MAX_SERVER_REFUSALS) return false;
      const restored = await restorePurchasesViaStoreKit().catch(() => null);
      if (restored?.ok) {
        confirmed = true;
        return true;
      }
      if (restored && !restored.ok && restored.reason === 'sync_failed') serverRefusals += 1;
      if (isReferral && (await reconcileReferralPurchase().catch(() => false))) {
        confirmed = true;
        return true;
      }
      return false;
    };
    // The retry loop and the foreground listener can overlap; one restore at a time.
    let inFlight: Promise<boolean> | null = null;
    const confirmOnce = (): Promise<boolean> => {
      if (!inFlight) {
        inFlight = confirmIfPurchased().finally(() => {
          inFlight = null;
        });
      }
      return inFlight;
    };

    const stopWatch = watchStoreKitPurchases(() => {
      confirmed = true;
      advance();
    });
    let sawBackground = AppState.currentState !== 'active';
    const appSub = AppState.addEventListener('change', (next) => {
      if (next !== 'active') {
        sawBackground = true;
        return;
      }
      if (!sawBackground) return;
      if (!advanced && !dismissedWhileChecking.current) setCheckingPurchase(true);
      void confirmOnce().then((ok) => {
        if (ok) advance();
      });
    });

    dismissedWhileChecking.current = false;
    await presentAppleOfferCodeSheet();
    setCheckingPurchase(true);
    if (await confirmOnce()) {
      appSub.remove();
      stopWatch();
      if (isReferral) trackReferralOfferSheetResult({ confirmed: true, cadence: issuedCadence });
      advance();
      return;
    }

    // An App Store Connect code has no invite for the server to reconcile, so
    // the device restore is the only link. StoreKit can surface the redeemed
    // subscription a minute or more after Apple's sheet closes (observed in
    // sandbox), and the sheet itself is often still open during the first tries.
    const RETRY_DELAYS_MS = isReferral
      ? [2000, 4000, 8000]
      : [2000, 3000, 5000, 5000, 5000, 10000, 10000, 10000, 15000, 15000, 20000, 20000];
    for (const ms of RETRY_DELAYS_MS) {
      if (advanced) break;
      if (!isReferral && serverRefusals >= APPLE_MAX_SERVER_REFUSALS) break;
      await new Promise<void>((r) => setTimeout(r, ms));
      if (advanced) break;
      if (await confirmOnce()) {
        advance();
        break;
      }
    }
    appSub.remove();
    stopWatch();
    if (!advanced) {
      setBusy(false);
      setCheckingPurchase(false);
    }
    if (isReferral) trackReferralOfferSheetResult({ confirmed, cadence: issuedCadence });
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={handleClose}>
      <Pressable style={styles.backdrop} onPress={handleClose}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.avoider}
        >
          {/* Stop backdrop-press from closing when tapping the card itself. */}
          <Pressable style={styles.card} onPress={() => {}}>
            {step === 'cadence' ? (
              <>
                <Text style={styles.title}>{COPY.cadenceTitle}</Text>

                {(['monthly', 'annual'] as const).map((cadence) => (
                  <TouchableOpacity
                    key={cadence}
                    style={[styles.button, styles.cadenceButton, busy && styles.buttonDisabled]}
                    onPress={() => {
                      void handleCadence(cadence);
                    }}
                    disabled={busy}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.buttonText}>
                      {cadence === 'monthly' ? COPY.cadenceMonthly : COPY.cadenceAnnual}
                    </Text>
                  </TouchableOpacity>
                ))}

                {busy ? <ActivityIndicator color={colors.white} style={styles.spinner} /> : null}

                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={() => {
                    if (!busy) setStep('entry');
                  }}
                  disabled={busy}
                  activeOpacity={0.7}
                >
                  <Text style={styles.cancelText}>{COPY.cadenceBack}</Text>
                </TouchableOpacity>
              </>
            ) : step === 'redeem' ? (
              checkingPurchase ? (
                <>
                  <ActivityIndicator size="large" color={colors.accentLight} style={styles.spinner} />
                  <Text style={styles.title}>{COPY.redeemCheckingTitle}</Text>
                  <Text style={styles.instructions}>{COPY.redeemCheckingBody}</Text>
                  {redeemKind === 'apple' ? (
                    <TouchableOpacity
                      style={styles.cancelBtn}
                      onPress={handleDismissWhileChecking}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.cancelText}>{COPY.redeemDone}</Text>
                    </TouchableOpacity>
                  ) : null}
                </>
              ) : (
              <>
                <Text style={styles.title}>{COPY.redeemTitle}</Text>

                {/* Apple's redemption sheet cannot be pre-filled, so the
                    code must be easy to copy. The whole pill is a button so
                    the tap target is obvious; a clipboard icon reinforces
                    the affordance; the Text stays selectable for long-press
                    on older binaries without a clipboard module. */}
                <TouchableOpacity
                  onPress={() => {
                    void handleCopyCode();
                  }}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel={`Copy code ${issuedCode}`}
                  style={styles.codePill}
                >
                  <Text style={styles.issuedCode} selectable>
                    {issuedCode}
                  </Text>
                  <View style={styles.copyHint}>
                    <Ionicons name="copy-outline" size={14} color={colors.accentLight} />
                    <Text style={styles.copyHintText}>Tap to copy</Text>
                  </View>
                  <Animated.View
                    style={[styles.copiedBadge, { opacity: copiedOpacity }]}
                    pointerEvents="none"
                  >
                    <Text style={styles.copiedBadgeText}>{COPY.codeCopied}</Text>
                  </Animated.View>
                </TouchableOpacity>

                <Text style={styles.instructions}>
                  {redeemKind === 'apple'
                    ? COPY.appleRedeemInstructions(canCopyCode)
                    : COPY.redeemInstructions(issuedCadence, canCopyCode)}
                </Text>

                <TouchableOpacity
                  style={[styles.button, busy && styles.buttonDisabled]}
                  onPress={() => {
                    void handlePresentRedemption();
                  }}
                  disabled={busy}
                  activeOpacity={0.85}
                >
                  {busy ? (
                    <ActivityIndicator color={colors.white} />
                  ) : (
                    <Text style={styles.buttonText}>{COPY.redeemOpen}</Text>
                  )}
                </TouchableOpacity>

                {/* Closing here is safe: the code stays bound to this account,
                    so re-entering it resolves to the same invite. */}
                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={handleClose}
                  disabled={busy}
                  activeOpacity={0.7}
                >
                  <Text style={styles.cancelText}>{COPY.redeemDone}</Text>
                </TouchableOpacity>
              </>
              )
            ) : (
              <>
            <Text style={styles.title}>{COPY.title}</Text>

            <TextInput
              style={styles.input}
              placeholder={COPY.placeholder}
              placeholderTextColor={colors.textMuted}
              value={code}
              onChangeText={(v) => {
                setCode(v);
                if (error) setError('');
              }}
              autoCapitalize="characters"
              autoCorrect={false}
              autoComplete="off"
              autoFocus
              editable={!busy}
              onSubmitEditing={handleSubmit}
              returnKeyType="go"
            />

            {error ? <Text style={styles.error}>{error}</Text> : null}

            <TouchableOpacity
              style={[styles.button, (busy || !code.trim()) && styles.buttonDisabled]}
              onPress={handleSubmit}
              disabled={busy || !code.trim()}
              activeOpacity={0.85}
            >
              {busy ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <Text style={styles.buttonText}>{COPY.submit}</Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={handleClose}
              disabled={busy}
              activeOpacity={0.7}
            >
              <Text style={styles.cancelText}>{COPY.cancel}</Text>
            </TouchableOpacity>
              </>
            )}
          </Pressable>
        </KeyboardAvoidingView>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  avoider: { width: '100%' },
  card: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xl,
    paddingBottom: spacing.xl + 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.white,
    marginBottom: spacing.lg,
    textAlign: 'center',
  },
  input: {
    backgroundColor: colors.background,
    color: colors.white,
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.md,
    letterSpacing: 1,
  },
  error: {
    color: '#ff6b6b',
    fontSize: 14,
    marginBottom: spacing.md,
    textAlign: 'center',
  },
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
  cadenceButton: { marginBottom: spacing.md },
  spinner: { marginTop: spacing.sm },
  // Pill container makes the entire code region obviously tappable.
  codePill: {
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1,
    borderColor: colors.accentLight,
    borderRadius: 14,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  issuedCode: {
    color: colors.white,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: 3,
    textAlign: 'center',
  },
  copyHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 6,
  },
  copyHintText: {
    color: colors.accentLight,
    fontSize: 12,
    fontWeight: '600',
  },
  // Floats over the code pill when tapped.
  copiedBadge: {
    position: 'absolute',
    alignSelf: 'center',
    bottom: 6,
    backgroundColor: colors.accent,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  copiedBadgeText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  instructions: {
    color: colors.textMuted,
    fontSize: 14,
    textAlign: 'center',
    marginBottom: spacing.lg,
    lineHeight: 20,
  },
  cancelBtn: {
    marginTop: spacing.md,
    alignItems: 'center',
    paddingVertical: 8,
  },
  cancelText: { color: colors.textMuted, fontSize: 14 },
});
