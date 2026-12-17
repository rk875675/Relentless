import { useCallback, useRef, useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { LOCKUP_GAP, LOCKUP_MARK_SIZE, RelentlessMark, Wordmark } from '@/components/brand/RelentlessMark';
import { consumeIntroHandoff, IntroTarget, setIntroTargetMeasurer, useIntroDone } from '@/lib/app-intro';
import { markInAppAuthHubEntry } from '@/lib/auth-hub-entry';
import { useAuth } from '@/lib/auth-context';
import { clearOnboardingProgress, loadOnboardingScreen } from '@/lib/onboarding-local-state';
import { trackOnboardingButtonClicked, trackOnboardingStarted } from '@/lib/onboarding-analytics';
import { colors, spacing } from '@/lib/theme';

const VALID_ONBOARDING_SCREENS = new Set([
  'relentless-intro', 'onboarding-intake', 'unlocked-potential',
  'mac-teaser', 'mac-framework', 'mac-question', 'mac-detail', 'mac-setup',
  'we-can-train', 'lesson-structure', 'grant-intro', 'onboarding-trophy',
  'tutorial', 'tutorial-home', 'tutorial-home-detail',
  'tutorial-library', 'tutorial-library-detail', 'tutorial-profile',
  'sport-selection', 'competition-date', 'paywall', 'signup',
  'what-you-get', 'exercise-a', 'exercise-m', 'exercise-c',
  'study-a', 'study-b', 'social-proof', 'effort-response',
  'why-relentless', 'how-it-works',
  'road-sport', 'road',
]);

export default function WelcomeScreen() {
  const router = useRouter();
  const { session, onboardingComplete } = useAuth();
  const [savedScreen, setSavedScreen] = useState<string | null>(null);
  const [showUI, setShowUI] = useState(false);
  const fadeTitle = useRef(new Animated.Value(0)).current;
  const fadeTagline = useRef(new Animated.Value(0)).current;
  const fadeCta = useRef(new Animated.Value(0)).current;
  const [ctaLive, setCtaLive] = useState(false);
  const lockupRef = useRef<View>(null);
  const introDone = useIntroDone();

  useFocusEffect(
    useCallback(() => {
      if (!showUI) return;
      setIntroTargetMeasurer(
        () =>
          new Promise<IntroTarget | null>((resolve) => {
            const node = lockupRef.current;
            if (!node) return resolve(null);
            node.measureInWindow((x, y, width, height) =>
              resolve(width > 0 ? { x, y, width, height } : null),
            );
          }),
      );
      return () => setIntroTargetMeasurer(null);
    }, [showUI]),
  );

  useEffect(() => {
    if (session) {
      setShowUI(true);
      return;
    }
    loadOnboardingScreen().then((s) => {
      if (s && VALID_ONBOARDING_SCREENS.has(s)) {
        setSavedScreen(s);
        router.push(`/(onboarding)/${s}` as any);
        setTimeout(() => setShowUI(true), 500);
      } else {
        if (s) clearOnboardingProgress();
        setShowUI(true);
      }
    });
  }, [router, session]);

  useEffect(() => {
    if (!showUI || !introDone) return;
    const ease = Easing.out(Easing.cubic);
    const reveal = (v: Animated.Value, duration: number) =>
      Animated.timing(v, { toValue: 1, duration, easing: ease, useNativeDriver: true });
    setCtaLive(true);
    // The intro's iris opens onto this screen already composed, so nothing staggers in.
    if (consumeIntroHandoff()) {
      [fadeTitle, fadeTagline, fadeCta].forEach((v) => v.setValue(1));
      return;
    }
    const seq = Animated.stagger(200, [reveal(fadeTitle, 500), reveal(fadeTagline, 500), reveal(fadeCta, 500)]);
    seq.start();
    return () => {
      seq.stop();
      fadeTitle.stopAnimation();
      fadeTagline.stopAnimation();
      fadeCta.stopAnimation();
    };
  }, [showUI, introDone, fadeCta, fadeTagline, fadeTitle]);

  const rise = (v: Animated.Value, by: number) => ({
    opacity: v,
    transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [by, 0] }) }],
  });

  if (!showUI) {
    return <View style={{ flex: 1, backgroundColor: colors.background }} />;
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.inner}>
        <View style={styles.hero}>
          <Animated.View ref={lockupRef} collapsable={false} style={[styles.lockup, { opacity: fadeTitle }]}>
            <RelentlessMark size={LOCKUP_MARK_SIZE} />
            <View style={{ height: LOCKUP_GAP }} />
            <Wordmark />
          </Animated.View>
        </View>

        <View style={styles.bottom}>
          <Animated.Text style={[styles.headline, rise(fadeTagline, 12)]}>
            Build a mind so tough it <Text style={styles.headlineMuted}>scares people.</Text>
          </Animated.Text>

          <Animated.View style={rise(fadeCta, 18)} pointerEvents={ctaLive ? 'auto' : 'none'}>
          <TouchableOpacity
            style={styles.button}
            activeOpacity={0.85}
            onPress={() => {
              if (!savedScreen) {
                trackOnboardingStarted({ step_key: 'welcome', step_index: 0 });
              }
              trackOnboardingButtonClicked({
                step_key: 'welcome',
                step_index: 0,
                button_key: savedScreen ? 'continue' : 'get_started',
              });
              const target = savedScreen || 'onboarding-intake';
              router.push(`/(onboarding)/${target}` as any);
            }}
          >
            <Text style={styles.buttonText}>{savedScreen ? 'Continue' : 'Get Started'}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.signInLink}
            onPress={() => {
              trackOnboardingButtonClicked({
                step_key: 'welcome',
                step_index: 0,
                button_key: 'sign_in',
              });
              markInAppAuthHubEntry();
              router.push({ pathname: '/(auth)' as any, params: { from: 'signin' } });
            }}
          >
            <Text style={styles.signInText}>
              Already have an account? <Text style={styles.signInStrong}>Sign In</Text>
            </Text>
          </TouchableOpacity>
          </Animated.View>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  inner: { flex: 1, paddingHorizontal: spacing.lg },
  hero: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  lockup: { alignItems: 'center' },
  bottom: { paddingBottom: spacing.md },
  headline: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: colors.white,
    marginBottom: spacing.xl,
  },
  headlineMuted: { color: colors.textSecondary },
  button: {
    height: 56,
    borderRadius: 16,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { color: colors.white, fontSize: 17, fontWeight: '600', letterSpacing: 0.2 },
  signInLink: { marginTop: 14, paddingVertical: 10, alignItems: 'center' },
  signInText: { color: colors.textSecondary, fontSize: 15 },
  signInStrong: { color: colors.white, fontWeight: '600' },
});
