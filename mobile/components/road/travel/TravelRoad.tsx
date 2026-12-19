// The travelling Road scene (Variant A art, approved travel prototype). Scrolling moves time day by day: the focused day
// stands on the road, future stops come up from the near end, pass the focus and recede toward the horizon, and the road
// paint and roadside props move along with them.
//
//   - Skia is a native module. It is loaded only through ./skiaModule (guarded); when it is not in the binary, or anything
//     throws while drawing, this renders the static RoadScene instead. The app never depends on Skia being there.
//   - The focus day (fractional) is the single source of truth. Our own drag + release physics drive it (no ScrollView):
//     the road follows the finger 1:1, a release projects with the velocity and settles on a whole day with a critically
//     damped spring, so it feels sticky like an iOS picker rather than a free scroll.
//   - Per frame: geometry in plain JS, one SkPicture for all moving art (one Canvas prop), RN views for pins and labels.
//     The static art is drawn once (memoized Canvas) and never touched again. The per-frame state lives in here; the rest
//     of Road Home only hears about the focused whole day when it changes.
import {
  Component,
  forwardRef,
  memo,
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AccessibilityInfo,
  Animated,
  AppState,
  Easing,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type PanResponderGestureState,
  PanResponder,
  type PanResponderInstance,
  PixelRatio,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Svg, { Ellipse } from 'react-native-svg';
import type { SkPicture } from '@shopify/react-native-skia';
import { colors } from '@/lib/theme';
import type { ActiveRoad, Course } from '@/lib/road/types';
import { AddMeetLabel, ANCHORS, CARD_SIDE_INSET, CARD_TOP, GOLD, Pin, RoadScene, SCENES } from '../RoadScene';
import { createGeometry, type Geometry } from './geometry';
import { createAssets, createWorld, type Assets, type World } from './world';
import { AmbientBackLayer, AmbientFrontLayer } from './AmbientLayer';
import { buildVisuals, raceTagFor, type DayVisual } from './dayVisuals';
import {
  hitStop,
  labelLayoutScale,
  pinLayoutScale,
  placeLabel,
  placePin,
  PIN_BOX_H,
  PIN_BOX_W,
  snapPx,
  StopsLayout,
  TICK_MAX,
  type Placement,
  type StopFrame,
} from './stops';
import { getSkia, type SkiaModule } from './skiaModule';
import type { TravelModel } from './types';
import marathonModel from './models/marathon';
import trackModel from './models/track';
import xcModel from './models/xc';

const MODELS: Record<Course, TravelModel> = { marathon: marathonModel, track: trackModel, xc: xcModel };

/** Finger travel per day (pt). A normal thumb drag (~120-240 pt) moves 1-2 days; the road follows the finger 1:1. */
export const PT_PER_DAY = 120;
/** Touch slop (pt) before a touch counts as a drag; subtracted, so the road does not jump when it starts moving. */
const DRAG_SLOP = 6;
/** Release projection: where the road would coast to (s of velocity). Small, so a flick is a nudge, not a fling. */
const FLICK_S = 0.22;
/** A release never moves more than this many whole days from where the finger let go. */
const MAX_JUMP = 3;
/** A drag of at least this many pt in one direction commits to the next day that way, however slow. */
const COMMIT_PT = 30;
/** Critically damped spring rate (rad/s): settles in ~0.4 s with no wobble. Slower for long trips (Back to today). */
const SPRING_W = 15;
const SPRING_W_FAR = 11;
/** Rubber band past the first / last day: how far (in days) the road can be pulled, and how fast it stiffens. */
const RB_MAX = 1.1;
const RB_K = 0.55;
/** A touch that moves less than this (pt) and ends within TAP_MS is a tap on a stop. */
const TAP_SLOP = 8;
const TAP_MS = 500;
const SCENE_W = 393;
const SCENE_H = 574;
/** Meet chip: height (pt), gap above the docked card's top edge (pt), and half its widest plausible width (edge clamp). */
const CHIP_H = 28;
const CHIP_GAP = 11;
const CHIP_HALF_W = 80;

export type TravelRoadHandle = {
  /**
   * Animate the road to a day with the same spring as a release: an index into `road.days`, or a 'YYYY-MM-DD' date.
   * A date (or index) that is not in `road.days` does nothing.
   */
  travelTo: (target: number | string) => void;
  /** Alias of `travelTo(index)`. */
  scrollToDay: (index: number) => void;
};

/** What the travelling road needs of a road (Road Home's ActiveRoad, or the onboarding preview shaped like one). */
export type TravelRoadData = Pick<ActiveRoad, 'course' | 'days' | 'today' | 'next_meet'>;

type Props = {
  road: TravelRoadData;
  onAddMeet?: () => void;
  /** Called with the focused whole day (index into `road.days`) whenever it changes. */
  onFocusDay?: (index: number) => void;
  /** Road Home: space (px) kept clear at the top of the road area for an overlay banner; the chips sit below it. */
  topInset?: number;
  /**
   * Road Home: how many points at the bottom of the road area the docked card covers (its measured height). The meet
   * chip stands just above that strip and labels are kept out of it. Absent / 0: estimated from the card's dock row.
   */
  occludedBottom?: number;
  /** Docked over the scene's bottom edge (the card for the focused day). */
  children?: ReactNode;
  /**
   * Controlled mode: the fractional focus day (index into `road.days`). Renders no gesture layer, no chips and no static
   * fallback; everything is positioned from this value. Used by the onboarding shot (TravelShot).
   */
  focus?: number;
  /** `false` = controlled mode too (no input). Default true: Road Home's gesture-driven mode, filling its parent. */
  interactive?: boolean;
  /** Render at exactly this width (px) instead of measuring the parent. */
  width?: number;
  /** Controlled mode: called when Skia drawing throws, so the caller can show its own fallback. */
  onError?: () => void;
};

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Index of today / the meet in `road.days`. */
export function roadIndices(road: TravelRoadData): { today: number; meet: number | null } {
  const today = Math.max(0, road.days.findIndex((d) => d.date === road.today.date));
  const meet = road.next_meet ? road.days.findIndex((d) => d.date === road.next_meet?.date) : -1;
  return { today, meet: meet >= 0 ? meet : null };
}

/* ------------------------------------------------------------------ public component with the safety net */

export const TravelRoad = forwardRef<TravelRoadHandle, Props>(function TravelRoad(props, ref) {
  const S = getSkia();
  if (props.focus !== undefined || props.interactive === false) {
    // controlled: no static fallback here, the caller owns it
    if (!S) return null;
    return (
      <SceneBoundary fallback={null} onError={props.onError}>
        <SkiaTravelRoad S={S} {...props} handleRef={ref} />
      </SceneBoundary>
    );
  }
  const fallback = <StaticFallback {...props} />;
  if (!S) return fallback;
  return (
    <SceneBoundary fallback={fallback}>
      <SkiaTravelRoad S={S} {...props} handleRef={ref} />
    </SceneBoundary>
  );
});

const noop = () => {};

/** The existing static scene: today's card, no travel. */
function StaticFallback({ road, onAddMeet, onFocusDay, children }: Props) {
  const { today } = roadIndices(road);
  useEffect(() => {
    onFocusDay?.(today);
  }, [today, onFocusDay]);
  return (
    <FillArea>
      <RoadScene road={road} onAddMeet={onAddMeet ?? noop}>
        {children}
      </RoadScene>
    </FillArea>
  );
}

/**
 * Road Home's fixed full-screen area: fills its parent and clips. The stage (the scene) is pinned to the area's top and
 * sized from the screen width only; on a short screen the scene's bottom is cropped, never its top.
 */
function FillArea({
  children,
  dock,
  dockTop = 0,
  overlay,
  rootRef,
  panHandlers,
  topRef,
  onSize,
}: {
  children: ReactNode;
  /** The docked card (laid out over the scene's bottom, outside the stage). */
  dock?: ReactNode;
  /** Where the dock's top rests (px from the area's top) when the card is short enough. */
  dockTop?: number;
  overlay?: ReactNode;
  rootRef?: Ref<View>;
  panHandlers?: PanResponderInstance['panHandlers'];
  /** Written with the stage's top offset (px; always 0) each render, for hit testing. */
  topRef?: { current: number };
  onSize?: (width: number, height: number) => void;
}) {
  const [h, setH] = useState(0);
  const ready = h > 0;
  // The scene is pinned to the area's top edge, always: its position never depends on the docked card.
  const top = 0;
  if (topRef) topRef.current = top;
  return (
    <View
      ref={rootRef}
      collapsable={false}
      style={styles.fill}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        setH(Math.round(height));
        onSize?.(Math.round(width), Math.round(height));
      }}
      {...panHandlers}
    >
      <View style={[styles.stage, { top, opacity: ready ? 1 : 0 }]}>{children}</View>
      {dock ? (
        // The card overlays the scene's bottom. Its top rests at dockTop; a taller card (or a short screen) shrinks the
        // spacer so the card ends at the area's bottom edge and covers more of the scene. The scene itself never moves.
        <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { opacity: ready ? 1 : 0 }]}>
          <View pointerEvents="none" style={{ height: dockTop, flexShrink: 1 }} />
          <View style={[styles.dock, { marginHorizontal: CARD_SIDE_INSET }]}>{dock}</View>
        </View>
      ) : null}
      {overlay}
    </View>
  );
}

class SceneBoundary extends Component<
  { fallback: ReactNode; children: ReactNode; onError?: () => void },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    if (__DEV__) console.warn('[road] travel scene failed, showing the static scene:', error);
    this.props.onError?.();
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/* ------------------------------------------------------------------ pieces */

/** Drawn once per course/size; never re-renders while the road travels. */
const StaticLayer = memo(function StaticLayer({
  S,
  assets,
  k,
  width,
  height,
}: {
  S: SkiaModule;
  assets: Assets;
  k: number;
  width: number;
  height: number;
}) {
  const { Canvas, Group, Picture } = S;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Canvas style={{ width, height }}>
        <Group transform={[{ scale: k }]}>
          <Picture picture={assets.bg} />
          {assets.road ? <Picture picture={assets.road} /> : null}
        </Group>
      </Canvas>
    </View>
  );
});

// Crisp, smooth pins and labels. iOS rasterizes an RN view (text, SVG) once at its laid-out size and device scale; a
// `transform: scale` then just stretches or shrinks that bitmap. So each pin and label is laid out ONCE, at the largest
// scale it ever reaches (a constant: it never re-lays out or re-wraps while the road moves), and shown with a continuous
// transform scale <= 1: it only ever shrinks, which stays crisp. Per frame the only inputs are the position, the scale and
// the opacity; positions are rounded to the device pixel (1 / PixelRatio) and nothing else. See placePin / placeLabel.
const PR = PixelRatio.get();
const snap = (v: number) => snapPx(v, PR);

const PinGlyph = memo(function PinGlyph({
  kind,
  opacity,
  backing,
  w,
  h,
}: Pick<DayVisual, 'kind'> & { opacity: number; backing: boolean; w: number; h: number }) {
  return (
    <Svg width={w} height={h} viewBox="0 -1 40 53" style={styles.pinSvg}>
      <Pin kind={kind} x={20} y={49} w={40} opacity={opacity} backing={backing} />
    </Svg>
  );
});

const LabelBody = memo(function LabelBody({ vis, right, M }: { vis: DayVisual; right: boolean; M: number }) {
  const shadow = {
    textShadowColor: SHADOW.textShadowColor,
    textShadowOffset: { width: 0, height: SHADOW.textShadowOffset.height * M },
    textShadowRadius: SHADOW.textShadowRadius * M,
  };
  return (
    <>
      <View style={[styles.eyebrowRow, { gap: 6 * M }, right && styles.rowEnd]}>
        {vis.dotColor ? (
          <View style={{ width: 6 * M, height: 6 * M, borderRadius: 3 * M, backgroundColor: vis.dotColor }} />
        ) : null}
        {vis.eyebrow.map((seg, i) => (
          <Text
            key={i}
            style={[
              styles.eyebrow,
              vis.meet && styles.eyebrowMeet,
              shadow,
              {
                fontSize: (vis.meet ? 11.5 : vis.faint ? 9.5 : 10.5) * M,
                lineHeight: (vis.meet ? 14 : vis.faint ? 12 : 13) * M,
                letterSpacing: (vis.meet ? 0.8 : 0.5) * M,
                color: seg.color,
              },
            ]}
            numberOfLines={1}
          >
            {seg.text}
          </Text>
        ))}
      </View>
      <View style={[styles.titleRow, right && styles.rowEnd]}>
        <Text
          style={[
            styles.title,
            shadow,
            vis.strong && styles.titleStrong,
            vis.meet && styles.titleMeet,
            vis.faint && styles.titleFaint,
            { fontSize: (vis.meet ? 17 : vis.faint ? 12.5 : 14) * M, lineHeight: (vis.meet ? 21 : vis.faint ? 15.5 : 17) * M },
            right && styles.textRight,
          ]}
          numberOfLines={2}
        >
          {vis.title}
        </Text>
        {vis.check ? (
          <Ionicons name="checkmark" size={11 * M} color={colors.textPrimary} style={{ marginLeft: 4 * M }} />
        ) : null}
      </View>
    </>
  );
});

/**
 * Soft gold glow on the ground under the meet's pin, with a slow, subtle pulse. The pulse runs on the native thread
 * (Animated, native driver: opacity + scale only), so it costs no JS per frame; position and size follow the pin.
 */
const GLOW_GOLD = '236, 203, 91';
const MeetGlow = memo(function MeetGlow({ x, y, s, sMax, k, opacity }: { x: number; y: number; s: number; sMax: number; k: number; opacity: number }) {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 1900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  const ringScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.14] });
  const ringOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.9, 0.35] });
  const haloOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.75, 1] });
  // laid out once at the pin's largest size, then scaled (about its centre) and moved: no per-frame layout
  const ew = 52 * sMax * 1.5 * k;
  const eh = ew / 2;
  const r = Math.min(1, s / sMax);
  const disc = (scale: number, alpha: number) => ({
    position: 'absolute' as const,
    left: ew * ((1 - scale) / 2),
    top: eh * ((1 - scale) / 2),
    width: ew * scale,
    height: eh * scale,
    borderRadius: ew * scale,
    backgroundColor: `rgba(${GLOW_GOLD}, ${alpha})`,
  });
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: ew,
        height: eh,
        opacity,
        transformOrigin: [ew / 2, eh / 2, 0],
        transform: [{ translateX: snap(x * k - ew / 2) }, { translateY: snap(y * k - eh / 2) }, { scale: r }],
      }}
    >
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: haloOpacity }]}>
        <View style={disc(2.1, 0.05)} />
        <View style={disc(1.55, 0.08)} />
        <View style={disc(1, 0.14)} />
      </Animated.View>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          {
            borderRadius: ew,
            borderWidth: 1.2 * k,
            borderColor: `rgba(${GLOW_GOLD}, 0.7)`,
            opacity: ringOpacity,
            transform: [{ scale: ringScale }],
          },
        ]}
      />
    </View>
  );
});

// per-render scratch (read straight into styles; StopView runs once per stop, one after the other)
const pinPl: Placement = { tx: 0, ty: 0, scale: 1, ox: 0, oy: 0 };
const labelPl: Placement = { tx: 0, ty: 0, scale: 1, ox: 0, oy: 0 };

type Layouts = { pin: number; pinMeet: number; label: number };

function StopView({ fr, vis, k, L }: { fr: StopFrame; vis: DayVisual; k: number; L: Layouts }) {
  const lab = fr.label;
  const right = lab?.side === 'L'; // label on the left of the pin: text aligns to the right edge

  const Lp = vis.meet ? L.pinMeet : L.pin;
  const pk = k * Lp; // points per pin-box unit: constant
  // the pin lifts off the road as it arrives at the focus; its ground shadow stays on the road
  const pin = placePin(fr.x, fr.y - fr.lift, fr.s, Lp, k, PR, pinPl);
  // (laid out once at the largest shadow, then scaled about its centre like everything else)
  const shW = 31.2 * Lp * k;
  const shH = 15.6 * Lp * k;
  const shR = Math.min(1, fr.sg / Lp);

  let label: ReactNode = null;
  if (lab && lab.opacity > 0.01) {
    const M = k * L.label; // points per label unit: constant
    const bw = lab.boxW * M;
    const lp = placeLabel(lab, L.label, k, PR, labelPl);
    const o = lab.opacity * (vis.dim ? 0.68 : vis.faint ? 0.84 : 1);
    label = (
      <View
        pointerEvents="none"
        style={[
          styles.labelBox,
          {
            width: bw,
            gap: 3 * M,
            opacity: o,
            alignItems: right ? 'flex-end' : 'flex-start',
            transformOrigin: right ? ['100%', 0, 0] : [0, 0, 0],
            transform: [{ translateX: lp.tx }, { translateY: lp.ty }, { scale: lp.scale }],
          },
        ]}
      >
        {lab.tickAlpha > 0.01 ? (
          // the hairline toward the pin: a fixed-length view scaled along x about the end that touches the label
          <View
            style={[
              styles.tick,
              {
                top: 14 * M,
                height: M,
                width: TICK_MAX * M,
                left: right ? bw + 8 * M : -8 * M - TICK_MAX * M,
                opacity: lab.tickAlpha,
                transformOrigin: right ? [0, 0, 0] : ['100%', 0, 0],
                transform: [{ scaleX: Math.max(0.001, lab.tick / TICK_MAX) }],
              },
            ]}
          />
        ) : null}
        {lab.tickAlpha > 0.01 ? (
          <View
            style={[
              styles.tickDot,
              { top: 12.5 * M, width: 4 * M, height: 4 * M, borderRadius: 2 * M, left: right ? bw + 6 * M : -10 * M, opacity: lab.tickAlpha },
            ]}
          />
        ) : null}
        <LabelBody vis={vis} right={right} M={M} />
      </View>
    );
  }

  return (
    <>
      <View
        pointerEvents="none"
        style={[
          styles.groundShadow,
          {
            width: shW,
            height: shH,
            borderRadius: shH,
            opacity: fr.pe * 0.88 * (1 - 0.22 * fr.h),
            transformOrigin: [shW / 2, shH / 2, 0],
            transform: [{ translateX: snap(fr.x * k - shW / 2) }, { translateY: snap(fr.y * k - shH / 2) }, { scale: shR }],
          },
        ]}
      />
      <View
        pointerEvents="none"
        style={[
          styles.pinBox,
          {
            width: PIN_BOX_W * pk,
            height: PIN_BOX_H * pk,
            opacity: fr.pe,
            transformOrigin: [pin.ox, pin.oy, 0],
            transform: [{ translateX: pin.tx }, { translateY: pin.ty }, { scale: pin.scale }],
          },
        ]}
      >
        <PinGlyph kind={vis.kind} opacity={vis.pinOpacity} backing={vis.backing} w={PIN_BOX_W * pk} h={PIN_BOX_H * pk} />
      </View>
      {label}
    </>
  );
}

/** The "+ Add a meet" marker at the near end (no meet yet): the same pin and label as the static scene, fixed in place. */
const AddMeetMarker = memo(function AddMeetMarker({ course, width, onAddMeet }: { course: Course; width: number; onAddMeet: () => void }) {
  const asset = SCENES[course] ?? SCENES.marathon;
  const k = width / asset.width;
  const stop = asset.stops[4];
  const w = stop.scale * 40;
  const anchors = ANCHORS[course] ?? ANCHORS.marathon;
  return (
    <>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Svg style={StyleSheet.absoluteFill} width={width} height={Math.round(asset.height * k)} viewBox={`0 0 ${asset.width} ${asset.height}`}>
          <Ellipse cx={stop.x} cy={stop.y} rx={12} ry={6} fill="#111114" fillOpacity={0.88} />
          <Pin kind="addMeet" x={stop.x} y={stop.y} w={w} />
        </Svg>
      </View>
      <Pressable
        onPress={onAddMeet}
        accessibilityRole="button"
        accessibilityLabel="Add a meet"
        hitSlop={10}
        style={{
          position: 'absolute',
          left: (stop.x - w / 2) * k,
          top: (stop.y - w * 1.225) * k,
          width: w * k,
          height: w * 1.25 * k,
        }}
      />
      <AddMeetLabel side={stop.label} anchor={anchors.meet} k={k} sceneW={width} onPress={onAddMeet} />
    </>
  );
});

/* ------------------------------------------------------------------ the Skia scene */

function SkiaTravelRoad({
  S,
  road,
  onAddMeet,
  onFocusDay,
  children,
  handleRef,
  focus,
  interactive,
  topInset = 0,
  occludedBottom,
  width: widthProp,
}: Props & { S: SkiaModule; handleRef: Ref<TravelRoadHandle> }) {
  const controlled = focus !== undefined || interactive === false;
  const win = useWindowDimensions();
  const [measured, setMeasured] = useState<number | null>(null);
  const [areaH, setAreaH] = useState(0);
  const width = widthProp ?? measured ?? win.width;
  const k = width / SCENE_W;
  const sceneH = Math.round(SCENE_H * k);

  const course = road.course;
  const model = MODELS[course] ?? MODELS.marathon;
  const { today: todayIdx, meet: meetIdx } = useMemo(() => roadIndices(road), [road]);
  const count = road.days.length;
  const meet = meetIdx != null ? road.next_meet : null;

  const geo: Geometry = useMemo(() => createGeometry(model), [model]);
  const assets: Assets = useMemo(() => createAssets(S, model), [S, model]);
  const world: World = useMemo(() => createWorld(S, geo, assets), [S, geo, assets]);

  // Dispose replaced static asset pictures shortly after a course switch so switching courses never piles up SkPictures.
  const prevAssetsRef = useRef<Assets | null>(null);
  const staleAssetsRef = useRef<Assets[]>([]);
  useEffect(() => {
    const prev = prevAssetsRef.current;
    prevAssetsRef.current = assets;
    if (!prev || prev === assets) return;
    staleAssetsRef.current.push(prev);
    const id = setTimeout(() => {
      const batch = staleAssetsRef.current.splice(0);
      for (const a of batch) {
        a.bg.dispose();
        a.road?.dispose();
        a.fog.dispose();
        for (const sp of a.sprites) sp.dispose();
      }
    }, 180);
    return () => clearTimeout(id);
  }, [assets]);
  useEffect(
    () => () => {
      const batch = staleAssetsRef.current.splice(0);
      for (const a of batch) {
        a.bg.dispose();
        a.road?.dispose();
        a.fog.dispose();
        for (const sp of a.sprites) sp.dispose();
      }
    },
    [],
  );

  // Ambient layer pauses when Reduce Motion is on or the app is backgrounded.
  const [reduceMotion, setReduceMotion] = useState(false);
  const [appActive, setAppActive] = useState(() => AppState.currentState === 'active');
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((on) => {
        if (alive) setReduceMotion(on);
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setAppActive(state === 'active'));
    return () => sub.remove();
  }, []);
  const ambientActive = !reduceMotion && appActive;
  const timeline = useMemo(() => ({ today: todayIdx, meet: meetIdx }), [todayIdx, meetIdx]);
  const visuals = useMemo(
    () => buildVisuals(course, road.days, todayIdx, meet, meetIdx, model.label.sides),
    [course, road.days, todayIdx, meet, meetIdx, model],
  );
  const layout = useMemo(() => {
    const l = new StopsLayout(geo, visuals.map((v) => v.spec), count, meetIdx != null, controlled);
    if (!controlled) l.settle(todayIdx);
    return l;
  }, [geo, visuals, count, meetIdx, todayIdx, controlled]);

  // pos = the one source of truth: fractional day index, driven by the drag / spring below (or by `focus` when
  // controlled). It may sit slightly outside [0, last] while rubber-banding.
  const lastIdx = Math.max(0, count - 1);
  const [pos, setPos] = useState(todayIdx);
  const [, setTick] = useState(0);
  const f = controlled ? clamp(focus ?? todayIdx, 0, lastIdx) : clamp(pos, -RB_MAX, lastIdx + RB_MAX);

  // ---- gesture + physics (JS only; nothing here runs in controlled mode)
  const posRef = useRef(todayIdx);
  const rafRef = useRef(0);
  const springing = useRef(false);
  const lastIdxRef = useRef(lastIdx);
  lastIdxRef.current = lastIdx;
  const countRef = useRef(count);
  countRef.current = count;

  const render = useCallback((x: number) => {
    posRef.current = x;
    setPos(x);
  }, []);

  const stopSpring = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    springing.current = false;
  }, []);

  /** Critically damped spring to `target` (a whole day), from the current position with initial velocity v0 (days/s). */
  const springTo = useCallback(
    (target: number, v0 = 0) => {
      stopSpring();
      const x0 = posRef.current;
      if (Math.abs(x0 - target) < 0.0008 && Math.abs(v0) < 0.01) {
        render(target);
        return;
      }
      const w = Math.abs(x0 - target) > 4 ? SPRING_W_FAR : SPRING_W;
      const A = x0 - target;
      const B = v0 + w * A;
      const t0 = performance.now();
      springing.current = true;
      const step = () => {
        const t = (performance.now() - t0) / 1000;
        const e = Math.exp(-w * t);
        const x = target + (A + B * t) * e;
        const v = (B - w * (A + B * t)) * e;
        if (t > 2 || (Math.abs(x - target) < 0.0008 && Math.abs(v) < 0.01)) {
          springing.current = false;
          render(target);
          return;
        }
        render(x);
        rafRef.current = requestAnimationFrame(step);
      };
      rafRef.current = requestAnimationFrame(step);
    },
    [render, stopSpring],
  );

  const travelTo = useCallback(
    (target: number | string) => {
      if (controlled) return;
      const i = typeof target === 'string' ? road.days.findIndex((d) => d.date === target) : Math.round(target);
      if (i < 0 || i > lastIdxRef.current) return;
      springTo(i, 0);
    },
    [controlled, road.days, springTo],
  );
  useImperativeHandle(handleRef, () => ({ travelTo, scrollToDay: (i: number) => travelTo(i) }), [travelTo]);

  // start on (and follow) today
  const hapticDayRef = useRef(todayIdx);
  useEffect(() => {
    if (controlled) return;
    stopSpring();
    hapticDayRef.current = todayIdx;
    render(todayIdx);
  }, [controlled, todayIdx, render, stopSpring]);
  useEffect(() => stopSpring, [stopSpring]);

  // report the focused whole day upward only when it changes; a light tick per day change, like an iOS picker
  const focusIdx = clamp(Math.round(f), 0, lastIdx);
  const onFocusRef = useRef(onFocusDay);
  onFocusRef.current = onFocusDay;
  useEffect(() => {
    if (controlled) return;
    onFocusRef.current?.(focusIdx);
    if (hapticDayRef.current !== focusIdx) {
      hapticDayRef.current = focusIdx;
      void Haptics.selectionAsync().catch(() => {});
    }
  }, [controlled, focusIdx]);

  const rootRef = useRef<View>(null);
  const stageTopRef = useRef(0);
  const kRef = useRef(k);
  kRef.current = k;
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const framesRef = useRef<StopFrame[]>([]);
  const lastUpdateRef = useRef(0);
  // pins and labels are laid out once at the largest scale they reach (see the note above PinGlyph)
  const L: Layouts = useMemo(() => ({ pin: pinLayoutScale(geo, false), pinMeet: pinLayoutScale(geo, true), label: labelLayoutScale(geo) }), [geo]);

  // `active`: a single-finger drag is driving the road. A second finger (pinch/zoom) ends it; `multi` then ignores the
  // rest of that touch sequence (the pan centroid of two fingers is not a drag).
  const gesture = useRef({ startPos: 0, t0: 0, pageX: 0, pageY: 0, samples: [] as { t: number; y: number }[], active: false, multi: false });

  /** Rubber band: past either end the road still follows, but with growing resistance. */
  const rubber = (raw: number) => {
    const last = lastIdxRef.current;
    const band = (x: number) => RB_MAX * (1 - 1 / ((x * RB_K) / RB_MAX + 1));
    if (raw < 0) return -band(-raw);
    if (raw > last) return last + band(raw - last);
    return raw;
  };

  /** Finger let go: project with the velocity, round to a whole day, cap the jump, spring there. */
  const release = (dy: number, vyPtPerS: number) => {
    const at = posRef.current;
    const last = lastIdxRef.current;
    const outside = at < 0 || at > last;
    const startDay = Math.round(gesture.current.startPos);
    const projected = at - (vyPtPerS * FLICK_S) / PT_PER_DAY;
    let target = Math.round(projected);
    // a short deliberate drag still commits to the next day that way (up = later days)
    if (target === startDay && Math.abs(dy) >= COMMIT_PT) target = startDay + (dy < 0 ? 1 : -1);
    target = clamp(target, Math.ceil(at - MAX_JUMP), Math.floor(at + MAX_JUMP));
    target = clamp(target, 0, last);
    springTo(target, outside ? 0 : clamp(-vyPtPerS / PT_PER_DAY, -8, 8));
  };

  const fingerVelocity = () => {
    const s = gesture.current.samples;
    if (s.length < 2) return 0;
    const a = s[0];
    const b = s[s.length - 1];
    if (performance.now() - b.t > 90 || b.t - a.t < 16) return 0; // paused before lifting: no fling
    return ((b.y - a.y) / (b.t - a.t)) * 1000;
  };

  const onTapAt = (pageX: number, pageY: number) => {
    rootRef.current?.measureInWindow((x, y) => {
      const kk = kRef.current;
      const hit = hitStop(framesRef.current, layoutRef.current.specs, (pageX - x) / kk, (pageY - y - stageTopRef.current) / kk);
      if (hit != null) travelTo(hit);
    });
  };

  /** Ends any drag in progress without a fling and settles to the nearest day. Safe to call when nothing is dragging. */
  const cancelDrag = () => {
    const gs = gesture.current;
    if (!gs.active) return;
    gs.active = false;
    gs.samples = [];
    springTo(clamp(Math.round(posRef.current), 0, lastIdxRef.current), 0);
  };

  const api = useRef({ release, onTapAt, cancelDrag });
  api.current = { release, onTapAt, cancelDrag };

  // Backgrounded (or interrupted by a system overlay) mid-drag: no touch-end will arrive, so settle right away. On
  // return, if the road is resting between days with nothing driving it, settle it too.
  useEffect(() => {
    if (controlled) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        api.current.cancelDrag();
      } else if (!gesture.current.active && !springing.current) {
        const at = posRef.current;
        const target = clamp(Math.round(at), 0, lastIdxRef.current);
        if (Math.abs(at - target) > 0.0008) springTo(target, 0);
      }
    });
    return () => sub.remove();
  }, [controlled, springTo]);

  // One handler set for the whole area: taps on buttons (cards, chips) win first; a vertical drag anywhere else drives the road.
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (e: GestureResponderEvent, g: PanResponderGestureState) =>
          g.numberActiveTouches === 1 && e.nativeEvent.touches.length <= 1 && Math.abs(g.dy) > 8 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e: GestureResponderEvent) => {
          stopSpring();
          const gs = gesture.current;
          gs.startPos = posRef.current;
          gs.t0 = performance.now();
          gs.pageX = e.nativeEvent.pageX;
          gs.pageY = e.nativeEvent.pageY;
          gs.samples = [];
          gs.active = true;
          gs.multi = false;
        },
        // every touch-down after the first (a pinch starting): not a drag
        onPanResponderStart: (_e: GestureResponderEvent, g: PanResponderGestureState) => {
          if (g.numberActiveTouches > 1) {
            gesture.current.multi = true;
            api.current.cancelDrag();
          }
        },
        onPanResponderMove: (_e: GestureResponderEvent, g: PanResponderGestureState) => {
          const gs = gesture.current;
          if (!gs.active) return;
          if (g.numberActiveTouches > 1) {
            // a second finger (pinch): not a drag. Drop the gesture and settle; ignore the rest of this touch sequence.
            gs.multi = true;
            api.current.cancelDrag();
            return;
          }
          const now = performance.now();
          gs.samples.push({ t: now, y: g.dy });
          while (gs.samples.length > 2 && now - gs.samples[0].t > 100) gs.samples.shift();
          const dyEff = g.dy - clamp(g.dy, -DRAG_SLOP, DRAG_SLOP);
          render(rubber(gs.startPos - dyEff / PT_PER_DAY));
        },
        onPanResponderRelease: (_e: GestureResponderEvent, g: PanResponderGestureState) => {
          const gs = gesture.current;
          if (!gs.active) return; // already cancelled (second finger / terminate): the road has settled
          gs.active = false;
          const tap = Math.hypot(g.dx, g.dy) < TAP_SLOP && performance.now() - gs.t0 < TAP_MS;
          api.current.release(g.dy, tap ? 0 : fingerVelocity());
          if (tap) api.current.onTapAt(gs.pageX, gs.pageY);
        },
        onPanResponderTerminate: () => api.current.cancelDrag(),
      }),
    // handlers read everything through refs; created once
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // ---- per-frame work (plain JS + one Skia picture)
  // The docked card's top edge in scene units: normally CARD_TOP (the dock row); a taller card ends at the area's bottom
  // and covers more of the scene, so its measured height can only pull this edge higher. It never moves the scene.
  const measuredCoverTop = !controlled && occludedBottom && occludedBottom > 0 && areaH > 0 ? (areaH - occludedBottom) / k : CARD_TOP;
  const coverTop = Math.min(CARD_TOP, Math.max(measuredCoverTop, CARD_TOP - 60));
  const meetChipOpacity = meetIdx != null ? clamp((meetIdx - f - 3.7) / 0.7, 0, 1) : 0;
  const showMeetChip = !controlled && !!meet && meetIdx != null && meetChipOpacity > 0;
  // labels stay out of the covered strip, and out of the chip standing just above it while the chip shows
  const labelCeiling = controlled ? Infinity : coverTop - 4 - (showMeetChip ? ((CHIP_H + CHIP_GAP) / k) * meetChipOpacity : 0);
  const nowMs = performance.now();
  const dtMs = lastUpdateRef.current ? nowMs - lastUpdateRef.current : 16.7;
  lastUpdateRef.current = nowMs;
  const frames = layout.update(f, labelCeiling, dtMs);
  framesRef.current = frames;
  let meetFrame: StopFrame | undefined;
  if (meetIdx != null) {
    for (let n = 0; n < frames.length; n++) if (frames[n].i === meetIdx) meetFrame = frames[n];
  }
  const picture = world.draw(f, timeline, k);
  // Each frame's picture is disposed two commits after it was shown (the native view holds its own reference to the picture
  // it displays). Left to the garbage collector, which cannot see their native size, they pile up while the road moves.
  const shownRef = useRef<SkPicture[]>([]);
  useEffect(() => {
    const shown = shownRef.current;
    if (shown[shown.length - 1] !== picture) shown.push(picture);
    while (shown.length > 3) shown.shift()?.dispose();
  });
  useEffect(
    () => () => {
      // (the newest may still be on the view until it unmounts: the collector takes that one)
      const shown = shownRef.current;
      for (let i = 0; i < shown.length - 1; i++) shown[i].dispose();
      shownRef.current = [];
    },
    [],
  );
  // labels ease toward their targets; keep frames coming until they have settled (the road may already have stopped)
  useEffect(() => {
    if (!layout.busy) return;
    const id = requestAnimationFrame(() => setTick((n) => n + 1));
    return () => cancelAnimationFrame(id);
  });

  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    if (w > 0 && w !== measured) setMeasured(w);
  };
  const onAreaSize = (w: number, h: number) => {
    if (w > 0 && w !== measured) setMeasured(w);
    setAreaH(h);
  };

  // ---- chips
  // The frame goes straight to Skia's native view (no React canvas): a canvas would record each frame into a composite
  // picture of its own, which keeps the frame alive until the collector gets to it.
  const { SkiaPictureView } = S;

  const stage = (
    <>
      <View style={{ width, height: sceneH, overflow: 'hidden', backgroundColor: colors.background }}>
        <StaticLayer S={S} assets={assets} k={k} width={width} height={sceneH} />
        <AmbientBackLayer course={course} width={width} height={sceneH} k={k} active={ambientActive} />
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <SkiaPictureView picture={picture} style={{ width, height: sceneH }} />
        </View>
        <AmbientFrontLayer course={course} width={width} height={sceneH} k={k} active={ambientActive} />

        {/* pins and labels: laid out once, moved and scaled (<= 1) per frame; see the note above PinGlyph */}
        <View pointerEvents="none" style={[styles.overlay, { width: SCENE_W * k, height: SCENE_H * k }]}>
          {meetFrame && meetFrame.pe > 0.02 ? (
            <MeetGlow x={meetFrame.x} y={meetFrame.y} s={meetFrame.s} sMax={L.pinMeet} k={k} opacity={meetFrame.pe} />
          ) : null}
          {frames.map((fr) => {
            const vis = visuals[fr.i];
            return vis ? <StopView key={fr.i} fr={fr} vis={vis} k={k} L={L} /> : null;
          })}
        </View>

        {!controlled && meetIdx == null && onAddMeet ? <AddMeetMarker course={course} width={width} onAddMeet={onAddMeet} /> : null}

        {showMeetChip && meet && meetIdx != null ? (
          // A gold pill CHIP_GAP above the docked card's top edge (the card is drawn over the scene's bottom, so the chip
          // can never be under it), centred on the road's near end and kept clear of the screen edges.
          <View
            pointerEvents="box-none"
            style={[styles.meetChipRow, { top: snap(coverTop * k - CHIP_GAP - CHIP_H) }]}
          >
            <Pressable
              onPress={() => travelTo(meetIdx)}
              accessibilityRole="button"
              accessibilityLabel={`Go to ${raceTagFor(course, meet)}`}
              disabled={meetChipOpacity < 0.5}
              style={[
                styles.meetChip,
                {
                  opacity: meetChipOpacity,
                  transform: [{ translateX: snap(clamp(geo.cx(coverTop - (CHIP_GAP + CHIP_H / 2) / k) * k - width / 2, -(width / 2 - 8 - CHIP_HALF_W), width / 2 - 8 - CHIP_HALF_W)) }],
                },
              ]}
            >
              <Ionicons name="flag" size={12} color={GOLD} />
              <Text style={styles.meetChipText}>{raceTagFor(course, meet)}</Text>
              {meet.days_until >= 0 ? <Text style={styles.meetChipDays}>{`${meet.days_until}d`}</Text> : null}
            </Pressable>
          </View>
        ) : null}
      </View>

      {controlled && children ? (
        <View style={[styles.dock, { marginTop: -(sceneH - CARD_TOP * k), marginHorizontal: CARD_SIDE_INSET }]}>{children}</View>
      ) : null}
    </>
  );

  if (controlled) {
    return (
      <View onLayout={widthProp ? undefined : onLayout} style={[styles.root, widthProp ? { width: widthProp } : null]}>
        {stage}
      </View>
    );
  }

  // Road Home: fills the fixed screen area; one pan responder over all of it (road, cards, empty space)
  return (
    <FillArea
      rootRef={rootRef}
      panHandlers={pan.panHandlers}
      topRef={stageTopRef}
      onSize={onAreaSize}
      dock={children}
      dockTop={CARD_TOP * k}
    >
      {stage}
    </FillArea>
  );
}

const SHADOW = {
  textShadowColor: 'rgba(0, 0, 0, 0.9)',
  textShadowOffset: { width: 0, height: 1 },
  textShadowRadius: 7,
} as const;

const styles = StyleSheet.create({
  root: { width: '100%' },
  fill: { flex: 1, width: '100%', overflow: 'hidden' },
  stage: { position: 'absolute', left: 0, right: 0 },
  dock: { zIndex: 2 },
  overlay: {
    position: 'absolute',
    left: 0,
    top: 0,
  },
  // pins and labels are laid out once (see StopView); only their transform and opacity change per frame
  pinBox: { position: 'absolute', left: 0, top: 0 },
  pinSvg: { position: 'absolute', left: 0, top: 0 },
  groundShadow: { position: 'absolute', left: 0, top: 0, backgroundColor: '#111114' },
  labelBox: { position: 'absolute', left: 0, top: 0 },
  tick: { position: 'absolute', backgroundColor: '#45454E' },
  tickDot: { position: 'absolute', backgroundColor: '#9B82D4' },
  eyebrowRow: { flexDirection: 'row', alignItems: 'center' },
  rowEnd: { justifyContent: 'flex-end' },
  eyebrow: { fontWeight: '700' },
  eyebrowMeet: { fontWeight: '800' },
  titleRow: { flexDirection: 'row', alignItems: 'center', maxWidth: '100%' },
  title: { flexShrink: 1, fontWeight: '600', color: '#ECECF2' },
  titleStrong: { fontWeight: '700', color: colors.textPrimary },
  titleMeet: { fontWeight: '800' },
  titleFaint: { color: '#D2D2DA' },
  textRight: { textAlign: 'right' },
  meetChipRow: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  meetChip: {
    height: CHIP_H,
    paddingLeft: 10,
    paddingRight: 12,
    borderRadius: CHIP_H / 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#241E0C',
    borderWidth: 1,
    borderColor: 'rgba(236, 203, 91, 0.6)',
  },
  meetChipText: { fontSize: 10.5, fontWeight: '700', letterSpacing: 0.5, color: GOLD },
  meetChipDays: { fontSize: 10.5, fontWeight: '700', letterSpacing: 0.5, color: '#F5DE8C' },
});
