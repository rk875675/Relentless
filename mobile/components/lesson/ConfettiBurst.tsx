import { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, useWindowDimensions, View } from 'react-native';

type Props = {
  /** Increment to fire a burst; 0 renders nothing. */
  burstKey: number;
  colors: readonly string[];
  count?: number;
};

type Piece = {
  /** Horizontal displacement at peak/end from center origin. */
  vx: number;
  /** Upward launch height (negative px) before gravity takes over. */
  peakY: number;
  /** Final fall distance below origin (positive px). */
  fallY: number;
  /** Slight horizontal flutter offset near the end. */
  sway: number;
  delay: number;
  spin: number;
  w: number;
  h: number;
  radius: number;
  color: string;
};

export default function ConfettiBurst({ burstKey, colors, count = 48 }: Props) {
  const { width, height } = useWindowDimensions();
  const progress = useRef(new Animated.Value(0)).current;

  const originX = width * 0.5;
  const originY = height * 0.30;

  const pieces = useMemo<Piece[]>(() => {
    if (burstKey === 0) return [];
    const palette = [...colors, '#F2F2F7'];
    return Array.from({ length: count }, (_, i) => {
      // Fan evenly across left & right with organic jitter so bursts feel full, not clumpy.
      const baseAngle = -Math.PI * 0.88 + (i / Math.max(1, count - 1)) * (Math.PI * 0.76);
      const angle = baseAngle + (Math.random() - 0.5) * 0.24;
      const power = 0.55 + Math.random() * 0.65;
      const spreadX = Math.cos(angle) * width * (0.46 * power);
      const peakY = Math.sin(angle) * (150 + Math.random() * 140) - 30;
      const fallY = height * (0.42 + Math.random() * 0.28);
      const isDot = i % 5 === 0;
      const isRibbon = i % 3 === 0 && !isDot;
      const w = isDot ? 6 : isRibbon ? 5 : 7 + Math.random() * 3;
      const h = isDot ? 6 : isRibbon ? 15 + Math.random() * 5 : 9 + Math.random() * 4;
      return {
        vx: spreadX,
        peakY,
        fallY,
        sway: (Math.random() - 0.5) * 44,
        delay: 0.005 + Math.random() * 0.075,
        spin: (Math.random() < 0.5 ? -1 : 1) * (240 + Math.random() * 420),
        w,
        h,
        radius: isDot ? 3 : 2,
        color: palette[i % palette.length],
      };
    });
  }, [burstKey, count, width, height, colors]);

  useEffect(() => {
    if (burstKey === 0) return;
    progress.setValue(0);
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration: 2100,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [burstKey, progress]);

  if (pieces.length === 0) return null;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {pieces.map((p, i) => {
        const s = p.delay;
        const p1 = Math.min(0.95, s + 0.16);
        const p2 = Math.min(0.97, s + 0.36);
        const p3 = Math.min(0.99, s + 0.72);

        // Ballistic arc: fast pop upward -> apex hang -> smooth gravity drift
        const translateY = progress.interpolate({
          inputRange: [0, s, p1, p2, p3, 1],
          outputRange: [0, 0, p.peakY * 0.85, p.peakY, p.peakY * 0.15 + p.fallY * 0.52, p.fallY],
        });
        const translateX = progress.interpolate({
          inputRange: [0, s, p1, p2, p3, 1],
          outputRange: [0, 0, p.vx * 0.68, p.vx * 0.94, p.vx + p.sway * 0.6, p.vx + p.sway],
        });
        const rotate = progress.interpolate({
          inputRange: [0, s, 1],
          outputRange: ['0deg', '0deg', `${p.spin}deg`],
        });
        // Subtle 3D paper-flutter tumble
        const scaleX = progress.interpolate({
          inputRange: [0, s, p1, p2, p3, 1],
          outputRange: [0.2, 1, 0.35, 1, 0.3, 0.9],
        });
        const scale = progress.interpolate({
          inputRange: [0, s, Math.min(0.94, s + 0.08), 1],
          outputRange: [0.1, 0.1, 1, 0.85],
        });
        const opacity = progress.interpolate({
          inputRange: [0, s, Math.min(0.94, s + 0.05), p3, 1],
          outputRange: [0, 0, 1, 0.9, 0],
        });

        return (
          <Animated.View
            key={`${burstKey}-${i}`}
            style={{
              position: 'absolute',
              left: originX - p.w / 2,
              top: originY - p.h / 2,
              width: p.w,
              height: p.h,
              borderRadius: p.radius,
              backgroundColor: p.color,
              opacity,
              transform: [{ translateX }, { translateY }, { scale }, { rotate }, { scaleX }],
            }}
          />
        );
      })}
    </View>
  );
}
