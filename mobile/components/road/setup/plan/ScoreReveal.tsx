import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { colors } from '@/lib/theme';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const RING = 104;
const STROKE = 10;
const RADIUS = (RING - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const GLOW = 168;
const HOLD_MS = 500;

type Props = {
  start: number;
  end: number;
  /** "by Mar 6", or null when there is no end date. */
  byLine: string | null;
};

function pct(value: number): number {
  return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) / 100 : 0;
}

/**
 * The plan's R Score reveal: the "?" from the onboarding badge holds for a beat, then the ring sweeps to today's score
 * while the number counts up, and a fainter arc runs on to the projected score.
 */
export function ScoreReveal({ start, end, byLine }: Props) {
  const anim = useRef({
    mystery: new Animated.Value(1),
    number: new Animated.Value(0),
    sweep: new Animated.Value(0),
    ghost: new Animated.Value(0),
    text: new Animated.Value(0),
  }).current;
  const s = pct(start);
  const e = Math.max(s, pct(end));

  useEffect(() => {
    const run = Animated.sequence([
      Animated.delay(HOLD_MS),
      Animated.parallel([
        Animated.timing(anim.mystery, { toValue: 0, duration: 180, useNativeDriver: true }),
        Animated.timing(anim.number, { toValue: 1, duration: 220, useNativeDriver: true }),
      ]),
      // strokeDashoffset is not a native-driver prop
      Animated.timing(anim.sweep, { toValue: 1, duration: 1100, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
      Animated.parallel([
        Animated.timing(anim.ghost, { toValue: 1, duration: 700, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
        Animated.timing(anim.text, { toValue: 1, duration: 420, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]),
    ]);
    run.start(({ finished }) => {
      if (finished) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    });
    return () => run.stop();
  }, [anim]);

  const offset = (frac: Animated.AnimatedInterpolation<number>) =>
    frac.interpolate({ inputRange: [0, 1], outputRange: [CIRCUMFERENCE, 0], extrapolate: 'clamp' });
  const nowFrac = anim.sweep.interpolate({ inputRange: [0, 1], outputRange: [0, s] });
  const ghostFrac = anim.ghost.interpolate({ inputRange: [0, 1], outputRange: [s, e] });

  return (
    <View style={styles.row} accessible accessibilityLabel={`R Score ${Math.round(s * 100)}, projected ${Math.round(e * 100)}${byLine ? ` ${byLine}` : ''}`}>
      <View style={styles.ringBox}>
        <Svg width={GLOW} height={GLOW} style={styles.glow} pointerEvents="none">
          <Defs>
            <RadialGradient id="revealGlow" cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor={colors.accent} stopOpacity={0.3} />
              <Stop offset="1" stopColor={colors.accent} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Circle cx={GLOW / 2} cy={GLOW / 2} r={GLOW / 2} fill="url(#revealGlow)" />
        </Svg>
        <Svg width={RING} height={RING}>
          <Circle cx={RING / 2} cy={RING / 2} r={RADIUS} stroke={colors.ringTrack} strokeWidth={STROKE} fill="none" />
          <AnimatedCircle
            cx={RING / 2}
            cy={RING / 2}
            r={RADIUS}
            stroke={colors.accent}
            strokeOpacity={0.45}
            strokeWidth={STROKE}
            fill="none"
            strokeDasharray={`${CIRCUMFERENCE}`}
            strokeDashoffset={offset(ghostFrac)}
            strokeLinecap="round"
            transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
            opacity={anim.ghost.interpolate({ inputRange: [0, 0.05, 1], outputRange: [0, 1, 1] })}
          />
          <AnimatedCircle
            cx={RING / 2}
            cy={RING / 2}
            r={RADIUS}
            stroke={colors.accentLight}
            strokeWidth={STROKE}
            fill="none"
            strokeDasharray={`${CIRCUMFERENCE}`}
            strokeDashoffset={offset(nowFrac)}
            strokeLinecap="round"
            transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
          />
        </Svg>
        <View style={[StyleSheet.absoluteFill, styles.center]}>
          <Animated.Text style={[styles.mystery, { opacity: anim.mystery }]}>?</Animated.Text>
          <Animated.View style={{ opacity: anim.number }}>
            <Count progress={anim.sweep} to={Math.round(s * 100)} />
          </Animated.View>
          <Text style={styles.caption}>R SCORE</Text>
        </View>
      </View>

      <Animated.View
        style={[
          styles.text,
          { opacity: anim.text, transform: [{ translateX: anim.text.interpolate({ inputRange: [0, 1], outputRange: [-8, 0] }) }] },
        ]}
      >
        <Text style={styles.line} numberOfLines={1} adjustsFontSizeToFit>
          {`R Score ${Math.round(s * 100)} \u2192 ${Math.round(e * 100)}`}
        </Text>
        {byLine ? <Text style={styles.by}>{byLine}</Text> : null}
      </Animated.View>
    </View>
  );
}

/** The number inside the ring, counting with the sweep. Owns its own state so only this text re-renders per frame. */
function Count({ progress, to }: { progress: Animated.Value; to: number }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    const id = progress.addListener(({ value }) => setN(Math.round(Math.min(1, Math.max(0, value)) * to)));
    return () => progress.removeListener(id);
  }, [progress, to]);
  return <Text style={styles.number}>{n}</Text>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  ringBox: { width: RING, height: RING, alignItems: 'center', justifyContent: 'center' },
  glow: { position: 'absolute', top: (RING - GLOW) / 2, left: (RING - GLOW) / 2 },
  center: { alignItems: 'center', justifyContent: 'center' },
  mystery: { position: 'absolute', fontSize: 38, fontWeight: '800', color: colors.white },
  number: { fontSize: 34, lineHeight: 38, fontWeight: '800', color: colors.white, fontVariant: ['tabular-nums'], letterSpacing: -0.5 },
  caption: { position: 'absolute', bottom: 22, fontSize: 8.5, fontWeight: '700', letterSpacing: 1.4, color: colors.textSecondary },
  text: { flex: 1 },
  line: { fontSize: 26, lineHeight: 31, fontWeight: '800', letterSpacing: -0.4, color: colors.white },
  by: { marginTop: 4, fontSize: 16, lineHeight: 21, fontWeight: '600', color: colors.textSecondary },
});
