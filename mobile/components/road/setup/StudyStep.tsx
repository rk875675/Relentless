// Proof (onboarding, after the second R Score question page): one finding, drawn so the gap reads at a glance.
// Source: Marcora, Staiano & Manning (2009), Journal of Applied Physiology 106:857-864. Randomized crossover: the same
// 16 cyclists rode to exhaustion twice, once after 90 min of a draining mental task (640 s on average) and once after
// 90 min of neutral documentaries (754 s). Mentally drained, they quit 15% sooner.

import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { colors, spacing } from '@/lib/theme';
import { PrimaryButton, StepLayout } from './ui';

const FRESH_S = 754;
const DRAINED_S = 640;
/** The bars start at 8:00 (drawn with an axis break) so the 15% gap is visible. */
const AXIS_FROM_S = 480;
const DRAINED_PCT = (DRAINED_S - AXIS_FROM_S) / (FRESH_S - AXIS_FROM_S);
const SOONER_PCT = Math.round((1 - DRAINED_S / FRESH_S) * 100);
const GROW_MS = 1000;
const BAR_H = 38;
const DRAINED_GRAY = '#4A4A4E';

function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function StudyStep({ onContinue }: { onContinue: () => void }) {
  const anim = useRef({ fresh: new Animated.Value(0), drained: new Animated.Value(0), gap: new Animated.Value(0) }).current;

  // Both bars grow at the same speed; the drained one stops early, then the gap it left is marked.
  useEffect(() => {
    const grow = (v: Animated.Value, ms: number) =>
      Animated.timing(v, { toValue: 1, duration: ms, easing: Easing.out(Easing.quad), useNativeDriver: true });
    const run = Animated.sequence([
      Animated.delay(300),
      Animated.parallel([grow(anim.fresh, GROW_MS), grow(anim.drained, Math.round(GROW_MS * DRAINED_PCT))]),
      Animated.timing(anim.gap, { toValue: 1, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]);
    run.start();
    return () => run.stop();
  }, [anim]);

  return (
    <StepLayout title="Your head quits before your legs do" footer={<PrimaryButton label="Continue" onPress={onContinue} />}>
      <View
        style={styles.card}
        accessible
        accessibilityLabel={`Time until exhaustion: ${clock(FRESH_S)} with a fresh mind, ${clock(DRAINED_S)} mentally drained, ${SOONER_PCT}% sooner`}
      >
        <View style={styles.rowHead}>
          <Text style={styles.label}>Fresh mind</Text>
          <Text style={styles.time}>{clock(FRESH_S)}</Text>
        </View>
        <View style={styles.bar}>
          <Animated.View style={[styles.fill, styles.freshFill, { width: '100%', transform: [{ scaleX: anim.fresh }] }]} />
          <AxisBreak />
        </View>

        <View style={[styles.rowHead, styles.rowGap]}>
          <Text style={[styles.label, styles.muted]}>Mentally drained</Text>
          <Text style={[styles.time, styles.muted]}>{clock(DRAINED_S)}</Text>
        </View>
        <View style={styles.bar}>
          <Animated.View style={[styles.gap, { left: `${DRAINED_PCT * 100}%`, opacity: anim.gap }]}>
            <Text style={styles.gapText}>{`${SOONER_PCT}% sooner`}</Text>
          </Animated.View>
          <Animated.View
            style={[styles.fill, { width: `${DRAINED_PCT * 100}%`, backgroundColor: DRAINED_GRAY, transform: [{ scaleX: anim.drained }] }]}
          />
          <AxisBreak />
        </View>

        <Text style={styles.axis}>Time until exhaustion, same test</Text>
      </View>

      <Text style={styles.caption}>Same 16 cyclists. Same test. Only their mind changed.</Text>
      <Text style={styles.source}>Marcora et al., Journal of Applied Physiology, 2009</Text>
    </StepLayout>
  );
}

/** Two slanted cuts near the start of a bar: the axis does not start at zero. */
function AxisBreak() {
  return (
    <>
      <View pointerEvents="none" style={[styles.cut, { left: 14 }]} />
      <View pointerEvents="none" style={[styles.cut, { left: 21 }]} />
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    paddingHorizontal: 18,
    paddingTop: 20,
    paddingBottom: 16,
    borderRadius: 22,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rowHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 10 },
  rowGap: { marginTop: 22 },
  label: { fontSize: 16, fontWeight: '700', color: colors.white },
  time: { fontSize: 22, fontWeight: '800', color: colors.white, fontVariant: ['tabular-nums'], letterSpacing: -0.3 },
  muted: { color: colors.textSecondary },
  bar: { height: BAR_H, justifyContent: 'center' },
  fill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: 11,
    transformOrigin: ['0%', '50%', 0],
  },
  freshFill: { backgroundColor: colors.accent },
  gap: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    marginLeft: 6,
    borderRadius: 11,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: 'rgba(154, 154, 154, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gapText: { fontSize: 14, fontWeight: '800', color: colors.textPrimary },
  cut: {
    position: 'absolute',
    top: -4,
    bottom: -4,
    width: 3,
    backgroundColor: colors.surface,
    transform: [{ rotate: '20deg' }],
  },
  axis: { marginTop: 14, fontSize: 12, lineHeight: 16, fontWeight: '600', color: colors.textMuted, textAlign: 'center' },
  caption: {
    marginTop: spacing.lg,
    fontSize: 16,
    lineHeight: 23,
    fontWeight: '600',
    color: colors.textSecondary,
    textAlign: 'center',
  },
  source: { marginTop: spacing.sm, fontSize: 12, lineHeight: 16, fontWeight: '500', color: colors.textMuted, textAlign: 'center' },
});
