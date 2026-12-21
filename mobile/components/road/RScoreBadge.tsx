import { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { colors } from '@/lib/theme';

type Props = {
  /** R Score, 0-100. The ring fills value / 100. Null hides it: an empty ring with "?" (onboarding, before the plan). */
  value: number | null;
};

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const RING = 46;
const STROKE = 4.5;
const RADIUS = (RING - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const CORNER = 22;

function clampPct(value: number | null): number {
  return value !== null && Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
}

/**
 * The R Score as a floating badge: ring + number + tiny caption on a raised dark surface (hairline highlight rim,
 * soft drop shadow, faint top highlight). Fades and scales in on mount; the ring sweeps when the value changes.
 */
export function RScoreBadge({ value }: Props) {
  const hidden = value === null;
  const pct = clampPct(value);
  const enter = useRef(new Animated.Value(0)).current;
  const sweep = useRef(new Animated.Value(pct)).current;
  const first = useRef(true);

  useEffect(() => {
    Animated.timing(enter, {
      toValue: 1,
      duration: 320,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [enter]);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    // strokeDashoffset is not a native-driver prop
    Animated.timing(sweep, {
      toValue: pct,
      duration: 700,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [pct, sweep]);

  const dashOffset = sweep.interpolate({
    inputRange: [0, 100],
    outputRange: [CIRCUMFERENCE, 0],
    extrapolate: 'clamp',
  });

  const scale = enter.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] });

  return (
    <Animated.View
      style={[styles.shadow, { opacity: enter, transform: [{ scale }] }]}
      accessibilityRole="text"
      accessibilityLabel={hidden ? 'R Score, revealed with your plan' : `R Score ${Math.round(pct)}`}
    >
      <View style={styles.face}>
        <View pointerEvents="none" style={styles.topHighlight} />
        <View style={{ width: RING, height: RING }}>
          <Svg width={RING} height={RING}>
            <Circle
              cx={RING / 2}
              cy={RING / 2}
              r={RADIUS}
              stroke={colors.ringTrack}
              strokeWidth={STROKE}
              fill="none"
            />
            <AnimatedCircle
              cx={RING / 2}
              cy={RING / 2}
              r={RADIUS}
              stroke={colors.accentLight}
              strokeWidth={STROKE}
              fill="none"
              strokeDasharray={`${CIRCUMFERENCE}`}
              strokeDashoffset={dashOffset}
              strokeLinecap="round"
              transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
            />
          </Svg>
          <View style={[StyleSheet.absoluteFill, styles.center]}>
            <Text style={styles.value}>{hidden ? '?' : Math.round(pct)}</Text>
          </View>
        </View>
        <Text style={styles.caption}>R SCORE</Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // Outer view owns the shadow (no overflow clipping here, so iOS draws it).
  shadow: {
    borderRadius: CORNER,
    backgroundColor: colors.surface,
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.6,
        shadowRadius: 16,
      },
      default: { elevation: 16 },
    }),
  },
  face: {
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 9,
    borderRadius: CORNER,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  // Faint light from above: a lighter band over the top half of the face.
  topHighlight: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '48%',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  center: { alignItems: 'center', justifyContent: 'center' },
  value: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  caption: {
    fontSize: 8.5,
    fontWeight: '700',
    letterSpacing: 1.4,
    color: colors.textSecondary,
  },
});
