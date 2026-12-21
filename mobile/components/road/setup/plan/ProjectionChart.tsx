import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';
import { MEET_GOLD } from '@/lib/road/colors';
import { colors } from '@/lib/theme';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const HEIGHT = 176;
const PLOT_TOP = 52; // room for the value bubbles above the line
const PLOT_BOTTOM = HEIGHT - 12;
const PAD_X = 18;
const BUBBLE_H = 30;
const DRAW_MS = 950;
/** The daily series steps up one lesson at a time; the curve goes through this many evenly spaced days instead. */
const MAX_KNOTS = 7;

type Pt = { x: number; y: number };

/** Evenly spaced days of the series (first and last kept), so the line shows the trend rather than each daily step. */
function knots(series: number[]): { i: number; v: number }[] {
  const n = series.length;
  if (n <= MAX_KNOTS) return series.map((v, i) => ({ i, v }));
  return Array.from({ length: MAX_KNOTS }, (_, k) => {
    const i = Math.round((k * (n - 1)) / (MAX_KNOTS - 1));
    return { i, v: series[i] };
  });
}

/** Monotone cubic (Fritsch-Carlson) through the points: smooth, never overshoots the data. */
function monotonePath(pts: Pt[]): string {
  const n = pts.length;
  if (n === 0) return '';
  if (n === 1) return `M${pts[0].x} ${pts[0].y}`;
  const dx: number[] = [];
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const d = pts[i + 1].x - pts[i].x || 1;
    dx.push(d);
    slope.push((pts[i + 1].y - pts[i].y) / d);
  }
  const t: number[] = new Array(n).fill(0);
  t[0] = slope[0];
  t[n - 1] = slope[n - 2];
  for (let i = 1; i < n - 1; i++) {
    t[i] = slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2;
  }
  for (let i = 0; i < n - 1; i++) {
    if (slope[i] === 0) {
      t[i] = 0;
      t[i + 1] = 0;
      continue;
    }
    const a = t[i] / slope[i];
    const b = t[i + 1] / slope[i];
    const s = a * a + b * b;
    if (s > 9) {
      const tau = 3 / Math.sqrt(s);
      t[i] = tau * a * slope[i];
      t[i + 1] = tau * b * slope[i];
    }
  }
  let d = `M${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d +=
      ` C${(pts[i].x + h).toFixed(2)} ${(pts[i].y + t[i] * h).toFixed(2)}` +
      ` ${(pts[i + 1].x - h).toFixed(2)} ${(pts[i + 1].y - t[i + 1] * h).toFixed(2)}` +
      ` ${pts[i + 1].x.toFixed(2)} ${pts[i + 1].y.toFixed(2)}`;
  }
  return d;
}

type Props = {
  /** Projected R Score after each day (index-spaced; the first is the start). */
  points: number[];
  startValue: number;
  endValue: number;
  startLabel: string;
  endLabel: string;
  /** Gold flag + ring at the end when the road ends on a meet. */
  hasMeet: boolean;
};

export function ProjectionChart({ points, startValue, endValue, startLabel, endLabel, hasMeet }: Props) {
  const [width, setWidth] = useState(0);
  const draw = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(0)).current;

  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    if (w !== width) setWidth(w);
  };

  const geometry = useMemo(() => {
    if (width <= 0) return null;
    const series = points.length >= 2 ? points : [points[0] ?? startValue, points[0] ?? endValue];
    let min = Math.min(...series);
    let max = Math.max(...series);
    if (max - min < 4) {
      // A (nearly) flat projection still draws a calm line in the middle of the plot.
      const mid = (max + min) / 2;
      min = mid - 2;
      max = mid + 2;
    }
    const plotW = width - PAD_X * 2;
    const plotH = PLOT_BOTTOM - PLOT_TOP - 8;
    const pts: Pt[] = knots(series).map(({ i, v }) => ({
      x: PAD_X + (plotW * i) / (series.length - 1),
      y: PLOT_BOTTOM - 4 - ((v - min) / (max - min)) * plotH,
    }));
    let length = 0;
    for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    const line = monotonePath(pts);
    const first = pts[0];
    const last = pts[pts.length - 1];
    const area = `${line} L${last.x.toFixed(2)} ${PLOT_BOTTOM} L${first.x.toFixed(2)} ${PLOT_BOTTOM} Z`;
    return { pts, line, area, first, last, length: Math.ceil(length * 1.15) + 4 };
  }, [width, points, startValue, endValue]);

  useEffect(() => {
    if (!geometry) return;
    draw.setValue(0);
    fade.setValue(0);
    const anim = Animated.sequence([
      Animated.delay(260),
      Animated.timing(draw, { toValue: 1, duration: DRAW_MS, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
      Animated.timing(fade, { toValue: 1, duration: 260, useNativeDriver: false }),
    ]);
    anim.start();
    return () => anim.stop();
    // Re-run only when the line itself changes (width / data), not on every layout tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geometry?.line]);

  const dashOffset = geometry ? draw.interpolate({ inputRange: [0, 1], outputRange: [geometry.length, 0] }) : 0;
  const gridYs = [PLOT_TOP, (PLOT_TOP + PLOT_BOTTOM) / 2, PLOT_BOTTOM];

  return (
    <View
      accessible
      accessibilityLabel={`Projected R Score from ${startValue} today to ${endValue} on ${endLabel}`}
    >
      <View style={{ height: HEIGHT }} onLayout={onLayout}>
        {geometry ? (
          <>
            <Svg width={width} height={HEIGHT}>
              <Defs>
                <LinearGradient id="planArea" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={colors.accent} stopOpacity={0.28} />
                  <Stop offset="1" stopColor={colors.accent} stopOpacity={0} />
                </LinearGradient>
              </Defs>
              {gridYs.map((y) => (
                <Line
                  key={y}
                  x1={0}
                  x2={width}
                  y1={y}
                  y2={y}
                  stroke={colors.border}
                  strokeWidth={1}
                  strokeDasharray="3 6"
                />
              ))}
              <AnimatedPath d={geometry.area} fill="url(#planArea)" opacity={fade} />
              {/* soft glow under the line */}
              <AnimatedPath
                d={geometry.line}
                fill="none"
                stroke={colors.accent}
                strokeOpacity={0.35}
                strokeWidth={11}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={[geometry.length, geometry.length]}
                strokeDashoffset={dashOffset}
              />
              <AnimatedPath
                d={geometry.line}
                fill="none"
                stroke={colors.accentLight}
                strokeWidth={3.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={[geometry.length, geometry.length]}
                strokeDashoffset={dashOffset}
              />
              <Circle cx={geometry.first.x} cy={geometry.first.y} r={6.5} fill={colors.surface} stroke={colors.textSecondary} strokeWidth={3} />
              <AnimatedCircle
                cx={geometry.last.x}
                cy={geometry.last.y}
                r={14}
                fill={hasMeet ? MEET_GOLD : colors.accentLight}
                fillOpacity={0.18}
                opacity={fade}
              />
              <AnimatedCircle
                cx={geometry.last.x}
                cy={geometry.last.y}
                r={7}
                fill={colors.surface}
                stroke={hasMeet ? MEET_GOLD : colors.accentLight}
                strokeWidth={3}
                opacity={fade}
              />
            </Svg>
            <View
              pointerEvents="none"
              style={[styles.bubble, styles.bubbleStart, { top: Math.max(0, geometry.first.y - BUBBLE_H - 12) }]}
            >
              <Text style={styles.bubbleStartText}>{startValue}</Text>
            </View>
            <Animated.View
              pointerEvents="none"
              style={[styles.bubble, styles.bubbleEnd, { top: Math.max(0, geometry.last.y - BUBBLE_H - 12), opacity: fade }]}
            >
              <Text style={styles.bubbleEndText}>{endValue}</Text>
            </Animated.View>
          </>
        ) : null}
      </View>
      <View style={styles.axis}>
        <Text style={styles.axisText}>{startLabel}</Text>
        <View style={styles.axisEnd}>
          {hasMeet ? <Ionicons name="flag" size={13} color={MEET_GOLD} /> : null}
          <Text style={styles.axisText}>{endLabel}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: {
    position: 'absolute',
    height: BUBBLE_H,
    minWidth: 46,
    paddingHorizontal: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bubbleStart: { left: 0, backgroundColor: colors.surfaceLight },
  bubbleEnd: { right: 0, backgroundColor: colors.accent },
  bubbleStartText: { fontSize: 15, fontWeight: '800', color: colors.textPrimary },
  bubbleEndText: { fontSize: 15, fontWeight: '800', color: colors.white },
  axis: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 },
  axisEnd: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  axisText: { fontSize: 13, fontWeight: '600', color: colors.textSecondary },
});
