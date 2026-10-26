import { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, useWindowDimensions, View } from 'react-native';

type Props = {
  /** Increment to fire a burst; 0 renders nothing. */
  burstKey: number;
  colors: readonly string[];
  count?: number;
};

type Piece = {
  x: number;
  drift: number;
  delay: number;
  duration: number;
  spin: number;
  w: number;
  h: number;
  color: string;
};

export default function ConfettiBurst({ burstKey, colors, count = 36 }: Props) {
  const { width, height } = useWindowDimensions();
  const progress = useRef(new Animated.Value(0)).current;

  const pieces = useMemo<Piece[]>(() => {
    if (burstKey === 0) return [];
    return Array.from({ length: count }, (_, i) => ({
      x: Math.random() * width,
      drift: (Math.random() - 0.5) * 120,
      delay: Math.random() * 0.25,
      duration: 0.6 + Math.random() * 0.4,
      spin: (Math.random() < 0.5 ? -1 : 1) * (360 + Math.random() * 540),
      w: 6 + Math.random() * 4,
      h: 10 + Math.random() * 6,
      color: colors[i % colors.length],
    }));
  }, [burstKey, count, width, colors]);

  useEffect(() => {
    if (burstKey === 0) return;
    progress.setValue(0);
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration: 2200,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [burstKey, progress]);

  if (pieces.length === 0) return null;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {pieces.map((p, i) => {
        const start = p.delay;
        const end = Math.min(1, p.delay + p.duration);
        const translateY = progress.interpolate({
          inputRange: [0, start, end, 1],
          outputRange: [-40, -40, height * 0.85, height * 0.85],
        });
        const translateX = progress.interpolate({
          inputRange: [0, start, end, 1],
          outputRange: [0, 0, p.drift, p.drift],
        });
        const rotate = progress.interpolate({
          inputRange: [0, 1],
          outputRange: ['0deg', `${p.spin}deg`],
        });
        const opacity = progress.interpolate({
          inputRange: [0, start, Math.max(start, end - 0.1), end, 1],
          outputRange: [0, 1, 1, 0, 0],
        });
        return (
          <Animated.View
            key={`${burstKey}-${i}`}
            style={{
              position: 'absolute',
              left: p.x,
              top: 0,
              width: p.w,
              height: p.h,
              borderRadius: 2,
              backgroundColor: p.color,
              opacity,
              transform: [{ translateX }, { translateY }, { rotate }],
            }}
          />
        );
      })}
    </View>
  );
}
