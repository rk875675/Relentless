// "Meet your R Score" (onboarding, right after "What do you run?"): a light first look at the score. The ring fills,
// drains and swings while the number follows it, then settles on "?"; every later step keeps a small "?" badge in the
// progress row until the plan screen reveals the number. R Score = (M + A + C) / 3, shown 0-100 (docs/PRD_zoe_road.md
// section 6).

import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Stop } from 'react-native-svg';
import { colors, spacing } from '@/lib/theme';
import { PrimaryButton, StepLayout } from './ui';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const RING = 208;
const STROKE = 16;
const RADIUS = (RING - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const GLOW = 300;
/** Where the ring wobbles once the "?" is coming in. */
const REST = 0.4;
/** Final rest after the short end bobble: halfway around the ring. */
const STOP = 0.5;

export function ScoreIntroStep({ onContinue }: { onContinue: () => void }) {
  const fill = useRef(new Animated.Value(0)).current;
  const number = useRef(new Animated.Value(1)).current;
  const mystery = useRef(new Animated.Value(0)).current;
  const [reduceMotion, setReduceMotion] = useState<boolean | null>(null);
  const [settled, setSettled] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((on) => {
        if (!cancelled) setReduceMotion(on);
      })
      .catch(() => {
        if (!cancelled) setReduceMotion(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (reduceMotion === null) return;
    // strokeDashoffset is not a native-driver prop, so the ring runs on the JS driver
    const to = (value: number, ms: number, easing: (t: number) => number) =>
      Animated.timing(fill, { toValue: value, duration: ms, easing, useNativeDriver: false });
    const settle = Animated.parallel([
      Animated.timing(number, { toValue: 0, duration: 200, useNativeDriver: true }),
      Animated.spring(mystery, { toValue: 1, friction: 6, tension: 110, useNativeDriver: true }),
    ]);
    const intro = reduceMotion
      ? Animated.sequence([to(STOP, 1, Easing.linear), settle])
      : Animated.sequence([
          Animated.delay(320),
          to(0.94, 1300, Easing.out(Easing.cubic)),
          Animated.delay(140),
          to(0.16, 1050, Easing.inOut(Easing.cubic)),
          to(0.62, 760, Easing.inOut(Easing.cubic)),
          to(REST, 620, Easing.inOut(Easing.quad)),
        ]);
    // Number → "?" while the ring keeps moving. One spring eases to halfway and settles; no stepped cuts.
    const finish = reduceMotion
      ? null
      : Animated.parallel([
          settle,
          Animated.spring(fill, {
            toValue: STOP,
            friction: 9,
            tension: 26,
            useNativeDriver: false,
          }),
        ]);
    intro.start(({ finished }) => {
      if (!finished) return;
      setSettled(true);
      if (finish) finish.start();
    });
    return () => {
      intro.stop();
      finish?.stop();
    };
  }, [reduceMotion, fill, number, mystery]);

  const dashOffset = fill.interpolate({ inputRange: [0, 1], outputRange: [CIRCUMFERENCE, 0], extrapolate: 'clamp' });

  return (
    <StepLayout footer={<PrimaryButton label="Continue" onPress={onContinue} />}>
      <View style={styles.stage} accessible accessibilityLabel="Your R Score, revealed with your plan">
        <Svg width={GLOW} height={GLOW} style={styles.glow} pointerEvents="none">
          <Defs>
            <RadialGradient id="scoreGlow" cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor={colors.accent} stopOpacity={0.34} />
              <Stop offset="0.55" stopColor={colors.accent} stopOpacity={0.1} />
              <Stop offset="1" stopColor={colors.accent} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Circle cx={GLOW / 2} cy={GLOW / 2} r={GLOW / 2} fill="url(#scoreGlow)" />
        </Svg>
        <View style={styles.ring}>
          <Svg width={RING} height={RING}>
            <Defs>
              <LinearGradient id="scoreArc" x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0" stopColor={colors.accentLight} />
                <Stop offset="1" stopColor={colors.accent} />
              </LinearGradient>
            </Defs>
            <Circle cx={RING / 2} cy={RING / 2} r={RADIUS} stroke={colors.ringTrack} strokeWidth={STROKE} fill="none" />
            <AnimatedCircle
              cx={RING / 2}
              cy={RING / 2}
              r={RADIUS}
              stroke="url(#scoreArc)"
              strokeWidth={STROKE}
              fill="none"
              strokeDasharray={`${CIRCUMFERENCE}`}
              strokeDashoffset={dashOffset}
              strokeLinecap="round"
              transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
            />
          </Svg>
          <View style={[StyleSheet.absoluteFill, styles.center]}>
            <Animated.View style={[styles.center, { opacity: number }]}>
              <Count value={fill} live={!settled} />
            </Animated.View>
            <Animated.Text
              style={[
                styles.mystery,
                { opacity: mystery, transform: [{ scale: mystery.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) }] },
              ]}
            >
              ?
            </Animated.Text>
            <Text style={styles.caption}>R SCORE</Text>
          </View>
        </View>
      </View>

      <Text style={styles.title}>Meet your R Score</Text>
      <Text style={styles.body}>How ready your head is to race. You'll see yours with your plan.</Text>
    </StepLayout>
  );
}

/** The number under the sweeping ring. Owns its own state so only this text re-renders per frame; stops once hidden. */
function Count({ value, live }: { value: Animated.Value; live: boolean }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!live) return;
    const id = value.addListener(({ value: v }) => setN(Math.round(Math.min(1, Math.max(0, v)) * 100)));
    return () => value.removeListener(id);
  }, [value, live]);
  return <Text style={styles.number}>{n}</Text>;
}

const styles = StyleSheet.create({
  stage: { width: GLOW, height: GLOW, alignSelf: 'center', alignItems: 'center', justifyContent: 'center', marginBottom: spacing.sm },
  glow: { position: 'absolute', top: 0, left: 0 },
  ring: { width: RING, height: RING },
  center: { alignItems: 'center', justifyContent: 'center' },
  number: { fontSize: 64, lineHeight: 72, fontWeight: '800', color: colors.white, fontVariant: ['tabular-nums'], letterSpacing: -1 },
  mystery: {
    position: 'absolute',
    fontSize: 72,
    lineHeight: 80,
    fontWeight: '800',
    color: colors.white,
  },
  caption: {
    position: 'absolute',
    bottom: 50,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 2,
    color: colors.textSecondary,
  },
  title: { fontSize: 30, lineHeight: 36, fontWeight: '800', color: colors.white, textAlign: 'center', letterSpacing: -0.4 },
  body: {
    marginTop: spacing.sm + 4,
    fontSize: 17,
    lineHeight: 24,
    fontWeight: '500',
    color: colors.textSecondary,
    textAlign: 'center',
  },
});
