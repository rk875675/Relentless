// Whisper-subtle, scene-integrated ambient micro-animations for all three courses (marathon, xc, track).
// Every animation runs strictly on the native UI thread (`useNativeDriver: true`: opacity + transform only),
// so it costs 0 JS per frame, allocates 0 Skia pictures, and never triggers React re-renders.
//
// Split into two layers so depth order stays physically accurate:
//   - AmbientBackLayer: sits between StaticLayer and SkiaPictureView (behind moving props, finish gantry, horizon fog).
//   - AmbientFrontLayer: sits above SkiaPictureView and below pins/labels (faint airborne motes, leaves, fireflies).
import { memo, useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Defs, Ellipse, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import type { Course } from '@/lib/road/types';

type LayerProps = {
  course: Course;
  width: number;
  height: number;
  k: number;
  active: boolean;
};

/** Starts an Animated.CompositeAnimation after an optional stagger, and stops cleanly on cleanup. */
function startStaggered(anim: Animated.CompositeAnimation, delay: number): () => void {
  if (delay <= 0) {
    anim.start();
    return () => anim.stop();
  }
  const id = setTimeout(() => anim.start(), delay);
  return () => {
    clearTimeout(id);
    anim.stop();
  };
}

/* ------------------------------------------------------------------ primitives */

/** Soft pulsing glow dot (spire beacon, bridge lamp halo, dusk glow). */
const PulseOrb = memo(function PulseOrb({
  x,
  y,
  r,
  color,
  minO,
  maxO,
  dur,
  delay = 0,
  scaleMax = 1.18,
  k,
}: {
  x: number;
  y: number;
  r: number;
  color: string;
  minO: number;
  maxO: number;
  dur: number;
  delay?: number;
  scaleMax?: number;
  k: number;
}) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: dur / 2, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: dur / 2, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    return startStaggered(loop, delay);
  }, [v, dur, delay]);

  const size = r * 2 * k;
  const opacity = v.interpolate({ inputRange: [0, 1], outputRange: [minO, maxO] });
  const scale = v.interpolate({ inputRange: [0, 1], outputRange: [1, scaleMax] });

  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: (x - r) * k,
        top: (y - r) * k,
        width: size,
        height: size,
        borderRadius: size,
        backgroundColor: color,
        opacity,
        transform: [{ scale }],
      }}
    />
  );
});

/** Soft radial SVG glow that gently breathes (rasterized once by iOS, native-driven opacity). */
const SoftGlow = memo(function SoftGlow({
  id,
  x,
  y,
  rx,
  ry,
  color,
  minO,
  maxO,
  dur,
  delay = 0,
  k,
}: {
  id: string;
  x: number;
  y: number;
  rx: number;
  ry: number;
  color: string;
  minO: number;
  maxO: number;
  dur: number;
  delay?: number;
  k: number;
}) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: dur / 2, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: dur / 2, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    return startStaggered(loop, delay);
  }, [v, dur, delay]);

  const w = rx * 2 * k;
  const h = ry * 2 * k;
  const opacity = v.interpolate({ inputRange: [0, 1], outputRange: [minO, maxO] });

  return (
    <Animated.View
      pointerEvents="none"
      style={{ position: 'absolute', left: (x - rx) * k, top: (y - ry) * k, width: w, height: h, opacity }}
    >
      <Svg width={w} height={h} viewBox="0 0 100 100">
        <Defs>
          <RadialGradient id={id} cx="50%" cy="50%" r="50%">
            <Stop offset="0%" stopColor={color} stopOpacity="1" />
            <Stop offset="55%" stopColor={color} stopOpacity="0.35" />
            <Stop offset="100%" stopColor={color} stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Ellipse cx="50" cy="50" rx="50" ry="50" fill={`url(#${id})`} />
      </Svg>
    </Animated.View>
  );
});

/** Distant skyline window softly brightening and dimming on an organic rhythm. */
const WindowBlink = memo(function WindowBlink({
  x,
  y,
  maxO,
  holdDark,
  fadeMs,
  holdLit,
  delay,
  k,
}: {
  x: number;
  y: number;
  maxO: number;
  holdDark: number;
  fadeMs: number;
  holdLit: number;
  delay: number;
  k: number;
}) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, delay: holdDark, duration: fadeMs, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, delay: holdLit, duration: fadeMs, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    return startStaggered(loop, delay);
  }, [v, holdDark, fadeMs, holdLit, delay]);

  const opacity = v.interpolate({ inputRange: [0, 1], outputRange: [0, maxO] });

  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: x * k,
        top: y * k,
        width: Math.max(1.4, 1.5 * k),
        height: Math.max(1.6, 1.7 * k),
        borderRadius: 0.5 * k,
        backgroundColor: '#F5EBD4',
        opacity,
      }}
    />
  );
});

/** Thin horizontal water ripple that gently glides sideways while fading in and out. */
const WaterRipple = memo(function WaterRipple({
  x,
  y,
  w,
  dx,
  maxO,
  dur,
  delay,
  k,
}: {
  x: number;
  y: number;
  w: number;
  dx: number;
  maxO: number;
  dur: number;
  delay: number;
  k: number;
}) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(v, { toValue: 1, duration: dur, easing: Easing.linear, useNativeDriver: true }),
    );
    return startStaggered(loop, delay);
  }, [v, dur, delay]);

  const opacity = v.interpolate({
    inputRange: [0, 0.35, 0.65, 1],
    outputRange: [0, maxO, maxO, 0],
  });
  const translateX = v.interpolate({ inputRange: [0, 1], outputRange: [-dx * k, dx * k] });

  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: x * k,
        top: y * k,
        width: w * k,
        height: Math.max(1, 1.15 * k),
        borderRadius: k,
        backgroundColor: '#A9CEE9',
        opacity,
        transform: [{ translateX }],
      }}
    />
  );
});

/** Faint vertical lamp reflection on the river gently shivering below the stone bridge. */
const BridgeReflection = memo(function BridgeReflection({
  x,
  y,
  h,
  dur,
  delay,
  k,
}: {
  x: number;
  y: number;
  h: number;
  dur: number;
  delay: number;
  k: number;
}) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: dur / 2, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: dur / 2, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    return startStaggered(loop, delay);
  }, [v, dur, delay]);

  const opacity = v.interpolate({ inputRange: [0, 1], outputRange: [0.05, 0.2] });
  const translateX = v.interpolate({ inputRange: [0, 1], outputRange: [-0.9 * k, 0.9 * k] });
  const scaleY = v.interpolate({ inputRange: [0, 1], outputRange: [0.88, 1.16] });

  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: x * k,
        top: y * k,
        width: Math.max(1, 1.25 * k),
        height: h * k,
        borderRadius: k,
        backgroundColor: '#F2EBD9',
        opacity,
        transform: [{ translateX }, { scaleY }],
      }}
    />
  );
});

/** Soft feathered valley mist wisp drifting very slowly across a ridge. */
const MistBand = memo(function MistBand({
  id,
  x,
  y,
  w,
  h,
  dx,
  minO,
  maxO,
  dur,
  delay,
  k,
}: {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  dx: number;
  minO: number;
  maxO: number;
  dur: number;
  delay: number;
  k: number;
}) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: dur / 2, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: dur / 2, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    return startStaggered(loop, delay);
  }, [v, dur, delay]);

  const opacity = v.interpolate({ inputRange: [0, 0.5, 1], outputRange: [minO, maxO, minO] });
  const translateX = v.interpolate({ inputRange: [0, 1], outputRange: [-dx * k, dx * k] });

  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: (x - w / 2) * k,
        top: (y - h / 2) * k,
        width: w * k,
        height: h * k,
        opacity,
        transform: [{ translateX }],
      }}
    >
      <Svg width={w * k} height={h * k} viewBox="0 0 200 60">
        <Defs>
          <RadialGradient id={id} cx="50%" cy="50%" r="50%">
            <Stop offset="0%" stopColor="#7C948B" stopOpacity="1" />
            <Stop offset="55%" stopColor="#657D74" stopOpacity="0.45" />
            <Stop offset="100%" stopColor="#526961" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Ellipse cx="100" cy="30" rx="100" ry="30" fill={`url(#${id})`} />
      </Svg>
    </Animated.View>
  );
});

/** Tiny autumn leaf or meadow seed carried gently across a dusk breeze. */
const DriftLeaf = memo(function DriftLeaf({
  x,
  y,
  dx,
  dy,
  w,
  h,
  color,
  maxO,
  dur,
  delay,
  k,
}: {
  x: number;
  y: number;
  dx: number;
  dy: number;
  w: number;
  h: number;
  color: string;
  maxO: number;
  dur: number;
  delay: number;
  k: number;
}) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(v, { toValue: 1, duration: dur, easing: Easing.linear, useNativeDriver: true }),
    );
    return startStaggered(loop, delay);
  }, [v, dur, delay]);

  const opacity = v.interpolate({
    inputRange: [0, 0.18, 0.78, 1],
    outputRange: [0, maxO, maxO * 0.85, 0],
  });
  const translateX = v.interpolate({ inputRange: [0, 1], outputRange: [0, dx * k] });
  const translateY = v.interpolate({
    inputRange: [0, 0.35, 0.7, 1],
    outputRange: [0, dy * 0.25 * k, dy * 0.78 * k, dy * k],
  });
  const rotate = v.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['-18deg', '32deg', '74deg'] });

  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: x * k,
        top: y * k,
        width: w * k,
        height: h * k,
        borderRadius: w * k,
        backgroundColor: color,
        opacity,
        transform: [{ translateX }, { translateY }, { rotate }],
      }}
    />
  );
});

/** Quiet dusk firefly or evening air mote: drifts a few px and winks softly with a faint halo. */
const Firefly = memo(function Firefly({
  x,
  y,
  dx,
  dy,
  color,
  maxO,
  darkMs,
  glowMs,
  delay,
  size = 2,
  k,
}: {
  x: number;
  y: number;
  dx: number;
  dy: number;
  color: string;
  maxO: number;
  darkMs: number;
  glowMs: number;
  delay: number;
  size?: number;
  k: number;
}) {
  const glow = useRef(new Animated.Value(0)).current;
  const drift = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const glowLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(glow, { toValue: 1, delay: darkMs, duration: glowMs * 0.45, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(glow, { toValue: 0, duration: glowMs * 0.55, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    const driftLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(drift, { toValue: 1, duration: (darkMs + glowMs) * 0.65, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(drift, { toValue: 0, duration: (darkMs + glowMs) * 0.65, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    const stopGlow = startStaggered(glowLoop, delay);
    const stopDrift = startStaggered(driftLoop, delay);
    return () => {
      stopGlow();
      stopDrift();
    };
  }, [glow, drift, darkMs, glowMs, delay]);

  const opacity = glow.interpolate({ inputRange: [0, 1], outputRange: [0, maxO] });
  const translateX = drift.interpolate({ inputRange: [0, 1], outputRange: [-dx * k, dx * k] });
  const translateY = drift.interpolate({ inputRange: [0, 1], outputRange: [-dy * k, dy * k] });
  const halo = size * 3.8 * k;
  const core = size * k;

  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: x * k - halo / 2,
        top: y * k - halo / 2,
        width: halo,
        height: halo,
        alignItems: 'center',
        justifyContent: 'center',
        opacity,
        transform: [{ translateX }, { translateY }],
      }}
    >
      <View
        style={{
          position: 'absolute',
          width: halo,
          height: halo,
          borderRadius: halo,
          backgroundColor: color,
          opacity: 0.28,
        }}
      />
      <View style={{ width: core, height: core, borderRadius: core, backgroundColor: color }} />
    </Animated.View>
  );
});

/** Sleek feathered light sheen gliding along a rotated track LED ribbon segment. */
const LedGlide = memo(function LedGlide({
  id,
  cx,
  cy,
  angleDeg,
  span,
  streakW,
  streakH,
  color,
  maxO,
  dur,
  pauseMs,
  delay,
  k,
}: {
  id: string;
  cx: number;
  cy: number;
  angleDeg: number;
  span: number;
  streakW: number;
  streakH: number;
  color: string;
  maxO: number;
  dur: number;
  pauseMs: number;
  delay: number;
  k: number;
}) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, delay: pauseMs, duration: dur, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: 0, useNativeDriver: true }),
      ]),
    );
    return startStaggered(loop, delay);
  }, [v, dur, pauseMs, delay]);

  const opacity = v.interpolate({
    inputRange: [0, 0.18, 0.82, 1],
    outputRange: [0, maxO, maxO, 0],
  });
  const translateX = v.interpolate({
    inputRange: [0, 1],
    outputRange: [(-span / 2) * k, (span / 2) * k],
  });
  const w = streakW * k;
  const h = streakH * k;

  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: cx * k - w / 2,
        top: cy * k - h / 2,
        width: w,
        height: h,
        opacity,
        transform: [{ rotate: `${angleDeg}deg` }, { translateX }],
      }}
    >
      <Svg width={w} height={h} viewBox="0 0 100 10">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0%" stopColor={color} stopOpacity="0" />
            <Stop offset="50%" stopColor={color} stopOpacity="1" />
            <Stop offset="100%" stopColor={color} stopOpacity="0" />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="10" rx="5" fill={`url(#${id})`} />
      </Svg>
    </Animated.View>
  );
});

/** Brief, distant camera flash in the arena seating bowl — quiet, rare, realistic. */
const StandsFlash = memo(function StandsFlash({
  x,
  y,
  waitMs,
  delay,
  maxO = 0.5,
  k,
}: {
  x: number;
  y: number;
  waitMs: number;
  delay: number;
  maxO?: number;
  k: number;
}) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, delay: waitMs, duration: 85, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: 290, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]),
    );
    return startStaggered(loop, delay);
  }, [v, waitMs, delay]);

  const opacity = v.interpolate({ inputRange: [0, 1], outputRange: [0, maxO] });
  const scale = v.interpolate({ inputRange: [0, 1], outputRange: [0.65, 1.35] });
  const box = 10 * k;

  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: x * k - box / 2,
        top: y * k - box / 2,
        width: box,
        height: box,
        alignItems: 'center',
        justifyContent: 'center',
        opacity,
        transform: [{ scale }],
      }}
    >
      <View
        style={{
          position: 'absolute',
          width: 7 * k,
          height: 7 * k,
          borderRadius: 7 * k,
          backgroundColor: '#FFFDF5',
          opacity: 0.25,
        }}
      />
      <View style={{ position: 'absolute', width: 7.5 * k, height: Math.max(0.8, 0.9 * k), backgroundColor: '#FFFDF5', opacity: 0.6 }} />
      <View style={{ position: 'absolute', width: Math.max(0.8, 0.9 * k), height: 7.5 * k, backgroundColor: '#FFFDF5', opacity: 0.6 }} />
      <View style={{ width: 2.2 * k, height: 2.2 * k, borderRadius: 2.2 * k, backgroundColor: '#FFFFFF' }} />
    </Animated.View>
  );
});

/** Whisper-faint airborne stadium mote slowly drifting in overhead arena light. */
const AirMote = memo(function AirMote({
  x,
  y,
  dx,
  dy,
  r,
  maxO,
  dur,
  delay,
  k,
}: {
  x: number;
  y: number;
  dx: number;
  dy: number;
  r: number;
  maxO: number;
  dur: number;
  delay: number;
  k: number;
}) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(v, { toValue: 1, duration: dur, easing: Easing.linear, useNativeDriver: true }),
    );
    return startStaggered(loop, delay);
  }, [v, dur, delay]);

  const opacity = v.interpolate({ inputRange: [0, 0.3, 0.7, 1], outputRange: [0, maxO, maxO, 0] });
  const translateX = v.interpolate({ inputRange: [0, 1], outputRange: [-dx * k, dx * k] });
  const translateY = v.interpolate({ inputRange: [0, 1], outputRange: [-dy * k, dy * k] });
  const d = r * 2 * k;

  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: (x - r) * k,
        top: (y - r) * k,
        width: d,
        height: d,
        borderRadius: d,
        backgroundColor: '#DCE6F5',
        opacity,
        transform: [{ translateX }, { translateY }],
      }}
    />
  );
});

/* ------------------------------------------------------------------ courses */

// Exact scene coordinates matched to parts-travel/{env-static,xc-env,track-env}.mjs (393 x 574 space).
const MARATHON_WINDOWS: [number, number, number, number, number, number][] = [
  // x, y, holdDark, fadeMs, holdLit, delay
  [8, 26, 4200, 1600, 2600, 400],
  [23, 33.6, 5600, 1800, 2200, 2100],
  [43, 33.2, 4800, 1500, 3100, 900],
  [71, 27.8, 6200, 1700, 2400, 3400],
  [77, 12, 5100, 1400, 2800, 1500],
  [99, 31.6, 6800, 1600, 2000, 4300],
  [210.7, 34.8, 5400, 1500, 2500, 2800],
  [275.2, 30.6, 6000, 1700, 2200, 1100],
];

const MARATHON_BRIDGE_LAMPS = [306.1, 320.1, 334.1, 348.1, 362.1, 376.1, 390.1];

const MARATHON_RIPPLES: [number, number, number, number, number, number, number][] = [
  // x, y, w, dx, maxO, dur, delay (all strictly right of the river bank)
  [246, 56, 11, 3.5, 0.16, 5800, 300],
  [316, 70, 13, 4.0, 0.18, 6400, 2100],
  [280, 81, 10, 3.2, 0.14, 5200, 3700],
  [334, 134, 14, 4.5, 0.18, 6900, 900],
  [356, 158, 12, 3.8, 0.15, 6100, 2900],
  [282, 200, 16, 5.0, 0.18, 7200, 1400],
  [340, 232, 18, 5.5, 0.2, 6600, 4100],
  [260, 266, 15, 4.8, 0.16, 7800, 600],
  [326, 314, 19, 5.5, 0.18, 7400, 3300],
  [346, 372, 21, 6.0, 0.16, 8200, 1900],
];

const MarathonBack = memo(function MarathonBack({ k }: { k: number }) {
  return (
    <>
      {/* Downtown spire aviation beacon (cx = 34.5, spire tip near top-left) */}
      <SoftGlow id="mb-spire" x={34.5} y={2} rx={9} ry={9} color="#ECCB5B" minO={0.08} maxO={0.34} dur={3800} k={k} />
      <PulseOrb x={34.5} y={1.8} r={1.6} color="#F7DF8D" minO={0.22} maxO={0.85} dur={3800} scaleMax={1.25} k={k} />

      {/* Distant skyline windows subtly shifting at dusk */}
      {MARATHON_WINDOWS.map(([x, y, holdDark, fadeMs, holdLit, delay], i) => (
        <WindowBlink key={i} x={x} y={y} maxO={0.5} holdDark={holdDark} fadeMs={fadeMs} holdLit={holdLit} delay={delay} k={k} />
      ))}

      {/* Stone arch bridge lamp halos + shivering water reflections */}
      {MARATHON_BRIDGE_LAMPS.map((lx, i) => (
        <PulseOrb
          key={`bl-${i}`}
          x={lx}
          y={89.6}
          r={3.8}
          color="#F2EBD9"
          minO={0.05}
          maxO={0.22}
          dur={4600 + (i % 3) * 900}
          delay={i * 520}
          scaleMax={1.18}
          k={k}
        />
      ))}
      {MARATHON_BRIDGE_LAMPS.filter((_, i) => i % 2 === 0).map((lx, i) => (
        <BridgeReflection key={`br-${i}`} x={lx - 0.5} y={111.5} h={6.5 + (i % 2) * 2} dur={3600 + i * 700} delay={i * 640} k={k} />
      ))}

      {/* Subtle dusk river water shimmers */}
      {MARATHON_RIPPLES.map(([x, y, w, dx, maxO, dur, delay], i) => (
        <WaterRipple key={`wr-${i}`} x={x} y={y} w={w} dx={dx} maxO={maxO} dur={dur} delay={delay} k={k} />
      ))}
    </>
  );
});

const MarathonFront = memo(function MarathonFront({ k }: { k: number }) {
  return (
    <>
      {/* Faint evening motes drifting over the dark park on the left */}
      <Firefly x={32} y={158} dx={4} dy={5} color="#E6D7A8" maxO={0.28} darkMs={3400} glowMs={3200} delay={600} size={1.8} k={k} />
      <Firefly x={68} y={248} dx={5} dy={4} color="#DCE6F5" maxO={0.22} darkMs={4200} glowMs={3600} delay={2400} size={1.6} k={k} />
      <Firefly x={28} y={328} dx={4} dy={6} color="#E6D7A8" maxO={0.26} darkMs={3800} glowMs={3000} delay={1300} size={1.8} k={k} />
      <Firefly x={84} y={404} dx={5} dy={4} color="#DCE6F5" maxO={0.2} darkMs={4600} glowMs={3400} delay={3200} size={1.6} k={k} />
    </>
  );
});

const XcBack = memo(function XcBack({ k }: { k: number }) {
  return (
    <>
      {/* Warm twilight horizon glow gently breathing behind the upper-left ridge */}
      <SoftGlow id="xc-dusk" x={94} y={30} rx={95} ry={34} color="#E8B860" minO={0.03} maxO={0.09} dur={9200} k={k} />

      {/* Valley mist wisps drifting lazily behind the far and mid crests */}
      <MistBand id="xc-m1" x={125} y={26} w={190} h={22} dx={14} minO={0.05} maxO={0.14} dur={18000} delay={0} k={k} />
      <MistBand id="xc-m2" x={290} y={84} w={210} h={28} dx={-16} minO={0.04} maxO={0.13} dur={21000} delay={2200} k={k} />
      <MistBand id="xc-m3" x={92} y={108} w={200} h={30} dx={15} minO={0.05} maxO={0.14} dur={19500} delay={4500} k={k} />
    </>
  );
});

const XcFront = memo(function XcFront({ k }: { k: number }) {
  return (
    <>
      {/* Drifting autumn leaves & meadow seeds carried on the dusk breeze */}
      <DriftLeaf x={18} y={136} dx={96} dy={38} w={3.4} h={1.9} color="#C89B54" maxO={0.38} dur={12500} delay={500} k={k} />
      <DriftLeaf x={268} y={168} dx={84} dy={34} w={3.0} h={1.7} color="#A86440" maxO={0.34} dur={14000} delay={3800} k={k} />
      <DriftLeaf x={44} y={264} dx={112} dy={42} w={2.4} h={2.0} color="#D9D0BA" maxO={0.32} dur={11500} delay={7200} k={k} />
      <DriftLeaf x={236} y={310} dx={95} dy={36} w={3.5} h={1.9} color="#C89B54" maxO={0.36} dur={13200} delay={1900} k={k} />
      <DriftLeaf x={14} y={392} dx={104} dy={32} w={3.2} h={1.8} color="#9E5E3C" maxO={0.34} dur={14800} delay={5600} k={k} />

      {/* Quiet dusk meadow fireflies blinking low in the grass off either side of the trail */}
      <Firefly x={34} y={190} dx={4} dy={4} color="#EED484" maxO={0.5} darkMs={4200} glowMs={2600} delay={400} size={2} k={k} />
      <Firefly x={352} y={232} dx={5} dy={4} color="#EED484" maxO={0.46} darkMs={5100} glowMs={2800} delay={2700} size={1.9} k={k} />
      <Firefly x={24} y={334} dx={4} dy={5} color="#EED484" maxO={0.48} darkMs={4600} glowMs={2500} delay={1600} size={2} k={k} />
      <Firefly x={364} y={362} dx={4} dy={4} color="#EED484" maxO={0.44} darkMs={5600} glowMs={2700} delay={3900} size={1.9} k={k} />
      <Firefly x={54} y={442} dx={5} dy={4} color="#EED484" maxO={0.42} darkMs={4800} glowMs={2400} delay={5200} size={1.8} k={k} />
    </>
  );
});

// Distant camera flashes placed strictly inside the right-hand stadium seating bowl.
const TRACK_FLASHES: [number, number, number, number][] = [
  // x, y, waitMs, delay
  [224, 34, 8600, 1200],
  [292, 68, 9800, 4100],
  [356, 108, 7900, 6800],
  [264, 46, 11200, 2900],
  [372, 146, 9200, 5400],
];

const TrackBack = memo(function TrackBack({ k }: { k: number }) {
  return (
    <>
      {/* Subtle overhead arena soffit glow breathing softly at top-right */}
      <SoftGlow id="tr-soffit" x={335} y={30} rx={115} ry={34} color="#DCE6F5" minO={0.03} maxO={0.08} dur={7400} k={k} />

      {/* Sleek LED ribbon light sheens gliding along the dasher wall blue & gold bands */}
      <LedGlide
        id="tr-led-b"
        cx={179}
        cy={74.2}
        angleDeg={32.65}
        span={172}
        streakW={52}
        streakH={2.6}
        color="#8BC6FF"
        maxO={0.45}
        dur={6800}
        pauseMs={2400}
        delay={400}
        k={k}
      />
      <LedGlide
        id="tr-led-g"
        cx={322}
        cy={172.5}
        angleDeg={40.56}
        span={112}
        streakW={42}
        streakH={2.1}
        color="#F8DF8A"
        maxO={0.38}
        dur={6200}
        pauseMs={3200}
        delay={3600}
        k={k}
      />

      {/* Gentle ambient glow wave along the LED ribbon bend */}
      <SoftGlow id="tr-rb1" x={156} y={59} rx={14} ry={6} color="#5BA8FF" minO={0.03} maxO={0.16} dur={5600} delay={0} k={k} />
      <SoftGlow id="tr-rb2" x={238} y={111} rx={16} ry={7} color="#5BA8FF" minO={0.03} maxO={0.16} dur={5600} delay={900} k={k} />
      <SoftGlow id="tr-rb3" x={316} y={168} rx={18} ry={8} color="#ECCB5B" minO={0.03} maxO={0.14} dur={5600} delay={1800} k={k} />

      {/* Rare, subtle distant camera flashes in the seating bowl */}
      {TRACK_FLASHES.map(([x, y, waitMs, delay], i) => (
        <StandsFlash key={`fl-${i}`} x={x} y={y} waitMs={waitMs} delay={delay} k={k} />
      ))}
    </>
  );
});

const TrackFront = memo(function TrackFront({ k }: { k: number }) {
  return (
    <>
      {/* Whisper-faint stadium floodlight air motes drifting over the infield and lanes */}
      <AirMote x={56} y={142} dx={7} dy={5} r={1.0} maxO={0.2} dur={10500} delay={400} k={k} />
      <AirMote x={164} y={196} dx={-6} dy={6} r={0.9} maxO={0.18} dur={12200} delay={2600} k={k} />
      <AirMote x={82} y={286} dx={8} dy={-5} r={1.0} maxO={0.22} dur={11400} delay={4800} k={k} />
      <AirMote x={238} y={268} dx={-7} dy={5} r={0.9} maxO={0.18} dur={13000} delay={1500} k={k} />
      <AirMote x={122} y={388} dx={6} dy={-6} r={1.0} maxO={0.2} dur={11800} delay={3700} k={k} />
      <AirMote x={304} y={348} dx={-6} dy={4} r={0.9} maxO={0.16} dur={12600} delay={6200} k={k} />
    </>
  );
});

/* ------------------------------------------------------------------ exports */

/** Background atmospheric animations: sits behind moving props, finish gantry, and horizon fog. */
export const AmbientBackLayer = memo(function AmbientBackLayer({ course, width, height, k, active }: LayerProps) {
  if (!active || width <= 0 || height <= 0) return null;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.clip]}>
      {course === 'marathon' ? <MarathonBack k={k} /> : course === 'xc' ? <XcBack k={k} /> : <TrackBack k={k} />}
    </View>
  );
});

/** Foreground airborne atmosphere: sits above the moving road picture and below pins/labels. */
export const AmbientFrontLayer = memo(function AmbientFrontLayer({ course, width, height, k, active }: LayerProps) {
  if (!active || width <= 0 || height <= 0) return null;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.clip]}>
      {course === 'marathon' ? <MarathonFront k={k} /> : course === 'xc' ? <XcFront k={k} /> : <TrackFront k={k} />}
    </View>
  );
});

const styles = StyleSheet.create({
  clip: {
    overflow: 'hidden',
  },
});
