import { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FutureDatePicker } from '@/components/FutureDatePicker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { ProgressBar } from '@/components/onboarding/ProgressBar';
import { ONBOARDING_TOTAL_STEPS } from '@/lib/onboarding-progress';

/** Legacy: this screen is no longer in the active onboarding flow but stays
 *  in the tree so live users who saved it as their resume screen don't crash.
 *  The old progress index was 19 out of 19. */
const LEGACY_STEP_INDEX = 14;
import { loadOnboardingAnswers, saveOnboardingAnswers } from '@/lib/onboarding-local-state';
import { trackOnboardingCompetitionDateAdded, trackOnboardingButtonClicked } from '@/lib/onboarding-analytics';
import { colors, spacing } from '@/lib/theme';
import { useOnboardingPopWithFade } from '@/lib/use-onboarding-pop-with-fade';

function formatDate(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${mm}/${dd}/${yyyy}`;
}

function toISODate(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

export default function CompetitionDateScreen() {
  const router = useRouter();
  const { shellTranslateX, panHandlers, onPop } = useOnboardingPopWithFade();
  const { sport: sportParam } = useLocalSearchParams<{ sport?: string | string[] }>();
  const sportFromPrev = Array.isArray(sportParam) ? sportParam[0] : sportParam;
  const [date, setDate] = useState<Date | null>(null);
  const fade = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    loadOnboardingAnswers().then((saved) => {
      if (saved.competitionDate) setDate(new Date(saved.competitionDate));
    });
  }, []);

  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 400, useNativeDriver: true }).start();
  }, [fade]);

  const today = new Date();

  const onChange = (selected: Date) => {
    setDate(selected);
    saveOnboardingAnswers({ competitionDate: toISODate(selected) });
  };

  const goToPaywall = (compDate?: string) => {
    const sport = sportFromPrev?.trim();
    router.push({
      pathname: '/(onboarding)/paywall' as any,
      params: {
        ...(compDate ? { competitionDate: compDate } : {}),
        ...(sport ? { sport } : {}),
      },
    });
  };

  const saveAndContinue = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (date) {
      trackOnboardingCompetitionDateAdded({
        step_key: 'competition_date',
        step_index: LEGACY_STEP_INDEX,
        button_key: 'save_continue',
      });
    }
    goToPaywall(date ? toISODate(date) : undefined);
  };

  const skip = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    trackOnboardingButtonClicked({
      step_key: 'competition_date',
      step_index: LEGACY_STEP_INDEX,
      button_key: 'skip',
    });
    goToPaywall();
  };

  return (
    <SafeAreaView style={styles.container}>
      <ProgressBar
        step={LEGACY_STEP_INDEX}
        total={ONBOARDING_TOTAL_STEPS}
        onBack={onPop}
      />
      <View style={styles.flex} {...panHandlers}>
        <Animated.View style={[styles.inner, { opacity: fade, transform: [{ translateX: shellTranslateX }] }]}>
        <View style={styles.topSection}>
          <Text style={styles.title}>{"When's your next competition?"}</Text>
          <Text style={styles.body}>
            {"We'll use this to build your countdown and keep your training on track. You can skip this and add it later."}
          </Text>

          <FutureDatePicker
            value={date ?? today}
            minimumDate={today}
            showSelection={date != null}
            onChange={onChange}
          />
          {date ? <Text style={styles.selectedLabel}>{formatDate(date)}</Text> : null}
        </View>

        <View style={styles.bottomSection}>
          <TouchableOpacity
            style={styles.button}
            onPress={date ? saveAndContinue : skip}
          >
            <Text style={styles.buttonText}>
              {date ? 'Save & Continue' : 'Skip'}
            </Text>
          </TouchableOpacity>
          {date ? (
            <TouchableOpacity style={styles.skipButton} onPress={skip}>
              <Text style={styles.skipText}>Skip for now</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        </Animated.View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  inner: { flex: 1, justifyContent: 'space-between', paddingHorizontal: spacing.xl },
  topSection: { flex: 1, justifyContent: 'center' },
  title: {
    fontSize: 28,
    fontWeight: '800',
    color: colors.white,
    marginBottom: spacing.sm,
    lineHeight: 36,
  },
  body: {
    fontSize: 16,
    color: colors.textSecondary,
    lineHeight: 24,
    marginBottom: spacing.lg,
  },
  selectedLabel: {
    fontSize: 14,
    color: colors.accentLight,
    textAlign: 'center',
    marginTop: spacing.sm,
    fontWeight: '600',
  },
  bottomSection: { paddingBottom: spacing.xl },
  button: {
    backgroundColor: colors.accent,
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
  },
  buttonText: { color: colors.white, fontSize: 16, fontWeight: '700' },
  skipButton: { marginTop: spacing.md, alignItems: 'center' },
  skipText: { color: colors.textMuted, fontSize: 14 },
});
