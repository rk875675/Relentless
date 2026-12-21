import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import { colors } from '@/lib/theme';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const BOX = 42;
const STROKE = 3.5;
const RADIUS = (BOX - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** Partial ring amounts that change after each answered R Score question. Never the real score. */
const MYSTERY_FILL = [0.36, 0.61, 0.28, 0.69, 0.44] as const;

function mysteryFill(answered: number): number {
  const i = Math.max(0, Math.min(MYSTERY_FILL.length - 1, Math.floor(answered)));
  return MYSTERY_FILL[i];
}

/**
 * The hidden R Score under the progress bar (onboarding, from "Meet your R Score" until the plan): a ring with "?".
 * The ring stays partly filled and jumps to a different partial amount after each question. Never the score itself.
 */
export function ScoreMystery({ answered, onGone }: { answered: number; onGone?: () => void }) {
  const target = mysteryFill(answered);
  const sweep = useRef(new Animated.Value(target)).current;
  const enter = useRef(new Animated.Value(0)).current;
  const pop = useRef(new Animated.Value(1)).current;
  const shake = useRef(new Animated.Value(0)).current;
  const fly = useRef(new Animated.Value(0)).current;
  const first = useRef(true);
  const taps = useRef(0);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    Animated.spring(enter, { toValue: 1, friction: 6, tension: 120, useNativeDriver: true }).start();
  }, [enter]);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    Animated.timing(sweep, { toValue: target, duration: 650, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
    Animated.sequence([
      Animated.timing(pop, { toValue: 1.16, duration: 150, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.spring(pop, { toValue: 1, friction: 5, tension: 140, useNativeDriver: true }),
    ]).start();
  }, [target, sweep, pop]);


  useEffect(() => {
    if (gone) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(6400),
        Animated.timing(shake, { toValue: 1, duration: 70, useNativeDriver: true }),
        Animated.timing(shake, { toValue: -1, duration: 70, useNativeDriver: true }),
        Animated.timing(shake, { toValue: 0.6, duration: 70, useNativeDriver: true }),
        Animated.timing(shake, { toValue: 0, duration: 70, useNativeDriver: true }),
        Animated.delay(5200),
        Animated.timing(fly, { toValue: 1, duration: 520, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.delay(280),
        Animated.timing(fly, { toValue: 0, duration: 420, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [gone, shake, fly]);

  const dismiss = () => {
    taps.current += 1;
    void Haptics.selectionAsync();
    if (taps.current < 2) {
      Animated.sequence([
        Animated.timing(shake, { toValue: 1, duration: 60, useNativeDriver: true }),
        Animated.timing(shake, { toValue: -1, duration: 60, useNativeDriver: true }),
        Animated.timing(shake, { toValue: 0, duration: 60, useNativeDriver: true }),
      ]).start();
      return;
    }
    Animated.timing(fly, { toValue: 1.4, duration: 380, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(({ finished }) => {
      if (!finished) return;
      setGone(true);
      onGone?.();
    });
  };

  if (gone) return null;

  const dashOffset = sweep.interpolate({ inputRange: [0, 1], outputRange: [CIRCUMFERENCE, 0], extrapolate: 'clamp' });
  const shakeX = shake.interpolate({ inputRange: [-1, 1], outputRange: [-3, 3] });
  const flyY = fly.interpolate({ inputRange: [0, 1, 1.4], outputRange: [0, -18, -72] });
  const flyOpacity = fly.interpolate({ inputRange: [0, 1, 1.4], outputRange: [1, 0.15, 0] });

  return (
    <Pressable onPress={dismiss} hitSlop={10} accessibilityRole="button" accessibilityLabel="R Score, revealed with your plan">
      <Animated.View
        style={{ opacity: enter, transform: [{ scale: Animated.multiply(enter.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }), pop) }, { translateX: shakeX }] }}
      >
        <View style={styles.box}>
          <Svg width={BOX} height={BOX}>
            <Circle cx={BOX / 2} cy={BOX / 2} r={RADIUS} stroke={colors.ringTrack} strokeWidth={STROKE} fill="none" />
            <AnimatedCircle
              cx={BOX / 2}
              cy={BOX / 2}
              r={RADIUS}
              stroke={colors.accentLight}
              strokeWidth={STROKE}
              fill="none"
              strokeDasharray={`${CIRCUMFERENCE}`}
              strokeDashoffset={dashOffset}
              strokeLinecap="round"
              transform={`rotate(-90 ${BOX / 2} ${BOX / 2})`}
            />
          </Svg>
          <View style={[StyleSheet.absoluteFill, styles.center]}>
            <Animated.Text style={[styles.mark, { opacity: flyOpacity, transform: [{ translateY: flyY }] }]}>?</Animated.Text>
          </View>
        </View>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { width: BOX, height: BOX },
  center: { alignItems: 'center', justifyContent: 'center' },
  mark: { fontSize: 20, fontWeight: '800', color: colors.white },
});
