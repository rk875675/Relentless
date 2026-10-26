import * as SplashScreen from 'expo-splash-screen';
import { Component, ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';
import { LOCKUP_GAP, LOCKUP_MARK_SIZE, RelentlessMark, Wordmark } from '@/components/brand/RelentlessMark';
import { markIntroDone, measureIntroTarget, onAppReady } from '@/lib/app-intro';
import { colors } from '@/lib/theme';

/** Mark and wordmark have both settled; a short still beat, then the handoff. */
const ASSEMBLE_MS = 980;
const GLIDE_MS = 480;
const REVEAL_MS = 560;
const LOADER_DELAY_MS = 300;
/** The intro never holds the app longer than this, ready or not. */
const MAX_INTRO_MS = 6500;

SplashScreen.setOptions({ fade: true, duration: 150 });

let nativeSplashHidden = false;
function hideNativeSplash() {
  if (nativeSplashHidden) return;
  nativeSplashHidden = true;
  SplashScreen.hideAsync().catch(() => {});
}

const easeOut = Easing.out(Easing.cubic);
const easeInOut = Easing.inOut(Easing.cubic);

/**
 * Interpolation over the master timeline. Native-driven interpolations ignore
 * `easing`, so the curve is sampled into the ranges instead.
 */
function seg(
  t: Animated.Value,
  start: number,
  end: number,
  from: number,
  to: number,
  easing: (v: number) => number = easeOut,
) {
  const samples = easing === Easing.linear ? 1 : 24;
  const inputRange: number[] = [];
  const outputRange: number[] = [];
  for (let i = 0; i <= samples; i++) {
    const p = i / samples;
    inputRange.push(start + (end - start) * p);
    outputRange.push(from + (to - from) * easing(p));
  }
  return t.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
}

function measureInWindow(ref: View | null) {
  return new Promise<{ x: number; y: number; width: number; height: number } | null>((resolve) => {
    if (!ref) return resolve(null);
    let settled = false;
    const done = (value: { x: number; y: number; width: number; height: number } | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const timer = setTimeout(() => done(null), 200);
    ref.measureInWindow((x, y, width, height) => {
      clearTimeout(timer);
      done(Number.isFinite(x) && width > 0 ? { x, y, width, height } : null);
    });
  });
}

function AppIntroInner({ onFinished }: { onFinished: () => void }) {
  const S = LOCKUP_MARK_SIZE;
  const t = useRef(new Animated.Value(0)).current;
  const glide = useRef(new Animated.Value(0)).current;
  const handX = useRef(new Animated.Value(0)).current;
  const handY = useRef(new Animated.Value(0)).current;
  /** Starts opaque. A plain value, not an interpolation, so the first frame is dark. */
  const veil = useRef(new Animated.Value(1)).current;
  const reduceFade = useRef(new Animated.Value(1)).current;
  const loaderOpacity = useRef(new Animated.Value(0)).current;
  const loaderSweep = useRef(new Animated.Value(0)).current;
  const lockupRef = useRef<View>(null);
  const [exiting, setExiting] = useState(false);

  const flags = useRef({ started: false, assembled: false, ready: false, exitStarted: false, reduceMotion: false });
  const finished = useRef(false);
  const reduceMotionKnown = useRef<Promise<void> | null>(null);

  const a = useMemo(() => {
    const glideE = seg(glide, 0, 1, 0, 1, easeInOut);
    return {
      markOpacity: seg(t, 40, 620, 0, 1, easeOut),
      wordOpacity: seg(t, 280, 820, 0, 1, easeOut),
      settle: seg(t, 0, 820, 0.985, 1, easeOut),
      glideX: Animated.multiply(glideE, handX),
      glideY: Animated.multiply(glideE, handY),
      loaderX: seg(loaderSweep, 0, 1, -40, 120, easeInOut),
    };
  }, [t, glide, handX, handY, loaderSweep]);

  const finish = (handedOff: boolean) => {
    if (finished.current) return;
    finished.current = true;
    markIntroDone(handedOff);
    // Let the welcome lockup paint under the overlay before it unmounts.
    setTimeout(onFinished, 80);
  };

  const exit = async () => {
    const f = flags.current;
    if (f.exitStarted) return;
    f.exitStarted = true;
    loaderOpacity.stopAnimation();
    loaderSweep.stopAnimation();
    Animated.timing(loaderOpacity, { toValue: 0, duration: 150, useNativeDriver: true }).start();

    const [target, own] = await Promise.all([measureIntroTarget(), measureInWindow(lockupRef.current)]);
    const canHandOff = !f.reduceMotion && !!own && !!target && Math.abs(target.width - own.width) < 2;

    if (canHandOff) {
      handX.setValue(target.x - own.x);
      handY.setValue(target.y - own.y);
      // Welcome shows its content now, under the still-opaque backdrop.
      markIntroDone(true);
    }

    let opened = false;
    const openUp = () => {
      if (opened) return;
      opened = true;
      setExiting(true);
      Animated.timing(veil, {
        toValue: 0,
        duration: REVEAL_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start(() => finish(canHandOff));
      // If the native animation never calls back, still get off the screen.
      setTimeout(() => finish(canHandOff), REVEAL_MS + 400);
    };
    if (canHandOff) {
      Animated.timing(glide, { toValue: 1, duration: GLIDE_MS, easing: Easing.linear, useNativeDriver: true }).start(
        openUp,
      );
      setTimeout(openUp, GLIDE_MS + 400);
    } else {
      openUp();
    }
  };

  const maybeExit = () => {
    const f = flags.current;
    if (f.assembled && f.ready) void exit();
  };

  const showLoader = () => {
    const f = flags.current;
    if (f.ready || f.exitStarted) return;
    Animated.timing(loaderOpacity, { toValue: 1, duration: 250, useNativeDriver: true }).start();
    Animated.loop(
      Animated.timing(loaderSweep, { toValue: 1, duration: 1100, easing: Easing.linear, useNativeDriver: true }),
    ).start();
  };

  const start = async () => {
    const f = flags.current;
    if (f.started) return;
    f.started = true;
    await reduceMotionKnown.current;
    hideNativeSplash();
    const onAssembled = () => {
      f.assembled = true;
      setTimeout(showLoader, LOADER_DELAY_MS);
      maybeExit();
    };
    if (f.reduceMotion) {
      t.setValue(ASSEMBLE_MS);
      reduceFade.setValue(0);
      Animated.timing(reduceFade, { toValue: 1, duration: 300, useNativeDriver: true }).start(onAssembled);
      return;
    }
    Animated.timing(t, {
      toValue: ASSEMBLE_MS,
      duration: ASSEMBLE_MS,
      easing: Easing.linear,
      useNativeDriver: true,
    }).start(onAssembled);
  };

  useEffect(() => {
    reduceMotionKnown.current = Promise.race([
      AccessibilityInfo.isReduceMotionEnabled()
        .then((v) => {
          flags.current.reduceMotion = v;
        })
        .catch(() => {}),
      new Promise<void>((r) => setTimeout(r, 150)),
    ]);
    const unsubscribe = onAppReady(() => {
      flags.current.ready = true;
      maybeExit();
    });
    const cap = setTimeout(() => {
      flags.current.assembled = true;
      flags.current.ready = true;
      void start();
      void exit();
    }, MAX_INTRO_MS);
    return () => {
      unsubscribe();
      clearTimeout(cap);
    };
    // Mount-only: the intro runs once per cold start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Animated.View
      pointerEvents={exiting ? 'none' : 'auto'}
      style={[StyleSheet.absoluteFill, styles.root, { backgroundColor: colors.background, opacity: veil }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={() => {
        void start();
      }}
    >
      <View style={styles.center} pointerEvents="none">
        <Animated.View
          ref={lockupRef}
          collapsable={false}
          style={[styles.lockup, { opacity: reduceFade, transform: [{ translateX: a.glideX }, { translateY: a.glideY }] }]}
        >
          <Animated.View style={{ opacity: a.markOpacity, transform: [{ scale: a.settle }] }}>
            <RelentlessMark size={S} />
          </Animated.View>
          <View style={{ height: LOCKUP_GAP }} />
          <Animated.View style={{ opacity: a.wordOpacity }}>
            <Wordmark />
          </Animated.View>
          <Animated.View style={[styles.loaderTrack, { opacity: loaderOpacity }]}>
            <Animated.View style={[styles.loaderBar, { transform: [{ translateX: a.loaderX }] }]} />
          </Animated.View>
        </Animated.View>
      </View>
    </Animated.View>
  );
}

class IntroErrorBoundary extends Component<{ children: ReactNode; onError: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    hideNativeSplash();
    markIntroDone(false);
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Cold-start intro over the plain native splash: the lockup fades in, then hands off to the first screen. */
export function AppIntro() {
  const [visible, setVisible] = useState(true);
  if (!visible) return null;
  return (
    <IntroErrorBoundary onError={() => setVisible(false)}>
      <AppIntroInner onFinished={() => setVisible(false)} />
    </IntroErrorBoundary>
  );
}

const styles = StyleSheet.create({
  root: { zIndex: 1000, elevation: 1000 },
  center: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  lockup: { alignItems: 'center' },
  loaderTrack: {
    position: 'absolute',
    top: '100%',
    marginTop: 36,
    width: 120,
    height: 2,
    borderRadius: 1,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  loaderBar: {
    width: 40,
    height: 2,
    borderRadius: 1,
    backgroundColor: colors.accentLight,
  },
});
