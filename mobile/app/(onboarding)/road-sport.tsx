import { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { ProgressBar } from '@/components/onboarding/ProgressBar';
import { getRoadOnboardingProgress } from '@/lib/onboarding-progress';
import { clearPendingRoadSetup } from '@/lib/road/onboarding';
import { colors, spacing } from '@/lib/theme';
import { useOnboardingPopWithFade } from '@/lib/use-onboarding-pop-with-fade';

type Choice = 'distance' | 'other';

const OPTIONS: { value: Choice; label: string }[] = [
  { value: 'distance', label: 'Distance running' },
  { value: 'other', label: 'Other' },
];

/** Branch screen after "You have untapped potential" (docs/PRD_zoe_road.md section 2). Only reached when the road branch is on. */
export default function RoadSportScreen() {
  const router = useRouter();
  const [selected, setSelected] = useState<Choice | null>(null);
  const fade = useRef(new Animated.Value(0)).current;
  const { shellTranslateX, panHandlers, onPop } = useOnboardingPopWithFade();

  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 380, useNativeDriver: true }).start();
  }, [fade]);

  // The road flow's length depends on the server catalog, so this bar uses a typical count (18 screens with a meet).
  const progress = getRoadOnboardingProgress(-1, 18);

  const handleContinue = () => {
    if (!selected) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (selected === 'distance') {
      router.push('/(onboarding)/road' as any);
      return;
    }
    // Today's flow continues unchanged. A road setup saved earlier in this onboarding must not follow them to signup.
    void clearPendingRoadSetup();
    router.push('/(onboarding)/mac-teaser' as any);
  };

  return (
    <SafeAreaView style={styles.container}>
      <ProgressBar step={progress.step} total={progress.total} onBack={onPop} />
      <View style={styles.flex} {...panHandlers}>
        <Animated.View style={[styles.inner, { opacity: fade, transform: [{ translateX: shellTranslateX }] }]}>
          <View style={styles.topSection}>
            <Text style={styles.title}>{"What's your sport?"}</Text>
            <View style={styles.options}>
              {OPTIONS.map((opt) => (
                <TouchableOpacity
                  key={opt.value}
                  style={[styles.optionBtn, selected === opt.value && styles.optionBtnActive]}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setSelected(opt.value);
                  }}
                >
                  <Text style={[styles.optionText, selected === opt.value && styles.optionTextActive]}>{opt.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
          <View style={styles.bottom}>
            <TouchableOpacity
              style={[styles.button, !selected && styles.buttonDisabled]}
              disabled={!selected}
              onPress={handleContinue}
            >
              <Text style={styles.buttonText}>Continue</Text>
            </TouchableOpacity>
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
    fontSize: 26,
    fontWeight: '800',
    color: colors.white,
    lineHeight: 36,
    textAlign: 'center',
    marginBottom: spacing.xl,
  },
  options: { gap: 12 },
  optionBtn: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
  },
  optionBtnActive: { borderColor: colors.accent, backgroundColor: colors.accentSubtle },
  optionText: { fontSize: 16, fontWeight: '600', color: colors.textSecondary },
  optionTextActive: { color: colors.accentLight },
  bottom: { paddingBottom: spacing.xl },
  button: {
    backgroundColor: colors.accent,
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
  },
  buttonDisabled: { opacity: 0.4 },
  buttonText: { color: colors.white, fontSize: 16, fontWeight: '700' },
});
