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
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type PanResponderGestureState,
  PanResponder,
  type PanResponderInstance,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Svg, { Ellipse } from 'react-native-svg';
import { colors } from '@/lib/theme';
import type { ActiveRoad, Course } from '@/lib/road/types';
import { AddMeetLabel, ANCHORS, CARD_SIDE_INSET, CARD_TOP, GOLD, Pin, RoadScene, SCENES } from '../RoadScene';
import { createGeometry, type Geometry } from './geometry';
import { createAssets, createWorld, type Assets, type World } from './world';
import { buildVisuals, raceTagFor, type DayVisual } from './dayVisuals';
import { hitStop, LABEL_BOX_W, StopsLayout, type StopFrame } from './stops';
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
const PIN_BOX_W = 52;
const PIN_BOX_H = 69;
const PIN_TIP_X = 26;
const PIN_TIP_Y = 65;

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
 * Road Home's fixed full-screen area: fills its parent and clips. The stage inside keeps the scene's own layout (card
 * docked at CARD_TOP); on a short screen it is lifted just enough that the docked card still ends inside the area.
 */
function FillArea({
  children,
  overlay,
  rootRef,
  panHandlers,
  topRef,
  onSize,
}: {
  children: ReactNode;
  overlay?: ReactNode;
  rootRef?: Ref<View>;
  panHandlers?: PanResponderInstance['panHandlers'];
  /** Written with the stage's current top offset (px, <= 0) each render, for hit testing. */
  topRef?: { current: number };
  onSize?: (width: number, height: number) => void;
}) {
  const [h, setH] = useState(0);
  const [stageH, setStageH] = useState(0);
  const ready = h > 0 && stageH > 0;
  const top = ready ? Math.min(0, h - stageH) : 0;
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
      <View
        onLayout={(e) => {
          // ratchet: the docked card changes height between days, and the scene must not jump when it does
          const sh = Math.round(e.nativeEvent.layout.height);
          setStageH((prev) => Math.max(prev, sh));
        }}
        style={[styles.stage, { top, opacity: ready ? 1 : 0 }]}
      >
        {children}
      </View>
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

const PinGlyph = memo(function PinGlyph({ kind, opacity, backing }: Pick<DayVisual, 'kind'> & { opacity: number; backing: boolean }) {
  return (
    <Svg width={PIN_BOX_W} height={PIN_BOX_H} viewBox="0 -1 40 53" style={styles.pinSvg}>
      <Pin kind={kind} x={20} y={49} w={40} opacity={opacity} backing={backing} />
    </Svg>
  );
});

const LabelBody = memo(function LabelBody({ vis, right }: { vis: DayVisual; right: boolean }) {
  return (
    <>
      <View style={[styles.eyebrowRow, right && styles.rowEnd]}>
        {vis.dotColor ? <View style={[styles.dot, { backgroundColor: vis.dotColor }]} /> : null}
        {vis.eyebrow.map((seg, i) => (
          <Text key={i} style={[styles.eyebrow, vis.faint && styles.eyebrowFaint, { color: seg.color }]} numberOfLines={1}>
            {seg.text}
          </Text>
        ))}
      </View>
      <View style={[styles.titleRow, right && styles.rowEnd]}>
        <Text
          style={[styles.title, vis.strong && styles.titleStrong, vis.faint && styles.titleFaint, right && styles.textRight]}
          numberOfLines={2}
        >
          {vis.title}
        </Text>
        {vis.check ? <Ionicons name="checkmark" size={11} color={colors.textPrimary} style={styles.titleCheck} /> : null}
      </View>
    </>
  );
});

function StopView({ fr, vis }: { fr: StopFrame; vis: DayVisual }) {
  const lab = fr.label;
  const right = lab?.side === 'L'; // label on the left of the pin: text aligns to the right edge
  return (
    <>
      <View
        pointerEvents="none"
        style={[
          styles.pinBox,
          {
            opacity: fr.pe,
            transform: [{ translateX: fr.x - PIN_TIP_X }, { translateY: fr.y - PIN_TIP_Y }, { scale: fr.s }],
          },
        ]}
      >
        <View style={styles.groundShadow} />
        <PinGlyph kind={vis.kind} opacity={vis.pinOpacity} backing={vis.backing} />
      </View>
      {lab && lab.opacity > 0.01 ? (
        <View
          pointerEvents="none"
          style={[
            styles.labelBox,
            {
              left: lab.left,
              top: lab.top,
              opacity: lab.opacity * (vis.dim ? 0.68 : vis.faint ? 0.84 : 1),
              alignItems: right ? 'flex-end' : 'flex-start',
              transformOrigin: right ? '100% 0px' : '0px 0px',
              transform: [{ scale: lab.scale }],
            },
          ]}
        >
          {lab.tick > 0 ? (
            <>
              <View
                style={[
                  styles.tick,
                  { width: lab.tick, left: right ? LABEL_BOX_W + 8 : -8 - lab.tick },
                ]}
              />
              <View style={[styles.tickDot, { left: right ? LABEL_BOX_W + 6 : -10 }]} />
            </>
          ) : null}
          <LabelBody vis={vis} right={right} />
        </View>
      ) : null}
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
  width: widthProp,
}: Props & { S: SkiaModule; handleRef: Ref<TravelRoadHandle> }) {
  const controlled = focus !== undefined || interactive === false;
  const win = useWindowDimensions();
  const [measured, setMeasured] = useState<number | null>(null);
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

  const gesture = useRef({ startPos: 0, t0: 0, pageX: 0, pageY: 0, samples: [] as { t: number; y: number }[] });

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

  const api = useRef({ release, onTapAt });
  api.current = { release, onTapAt };

  // One handler set for the whole area: taps on buttons (cards, chips) win first; a vertical drag anywhere else drives the road.
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_e: GestureResponderEvent, g: PanResponderGestureState) =>
          Math.abs(g.dy) > 8 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e: GestureResponderEvent) => {
          stopSpring();
          const gs = gesture.current;
          gs.startPos = posRef.current;
          gs.t0 = performance.now();
          gs.pageX = e.nativeEvent.pageX;
          gs.pageY = e.nativeEvent.pageY;
          gs.samples = [];
        },
        onPanResponderMove: (_e: GestureResponderEvent, g: PanResponderGestureState) => {
          const gs = gesture.current;
          const now = performance.now();
          gs.samples.push({ t: now, y: g.dy });
          while (gs.samples.length > 2 && now - gs.samples[0].t > 100) gs.samples.shift();
          const dyEff = g.dy - clamp(g.dy, -DRAG_SLOP, DRAG_SLOP);
          render(rubber(gs.startPos - dyEff / PT_PER_DAY));
        },
        onPanResponderRelease: (_e: GestureResponderEvent, g: PanResponderGestureState) => {
          const gs = gesture.current;
          const tap = Math.hypot(g.dx, g.dy) < TAP_SLOP && performance.now() - gs.t0 < TAP_MS;
          api.current.release(g.dy, tap ? 0 : fingerVelocity());
          if (tap) api.current.onTapAt(gs.pageX, gs.pageY);
        },
        onPanResponderTerminate: (_e: GestureResponderEvent, g: PanResponderGestureState) => api.current.release(g.dy, 0),
      }),
    // handlers read everything through refs; created once
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // ---- per-frame work (plain JS + one Skia picture)
  const frames = layout.update(f);
  framesRef.current = frames;
  const picture = world.draw(f, timeline);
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
  const onAreaSize = (w: number) => {
    if (w > 0 && w !== measured) setMeasured(w);
  };

  // ---- chips
  const awayFromToday = Math.abs(f - todayIdx) > 0.45;
  const meetChipOpacity = meetIdx != null ? clamp((meetIdx - f - 3.7) / 0.7, 0, 1) : 0;
  const { Canvas, Group, Picture } = S;
  const focusDone = road.days[focusIdx]?.status === 'today_done' || road.days[focusIdx]?.status === 'done';
  const ringX = geo.cx(geo.Y(0));
  const ringY = geo.Y(0);

  const stage = (
    <>
      <View style={{ width, height: sceneH, overflow: 'hidden', backgroundColor: colors.background }}>
        <StaticLayer S={S} assets={assets} k={k} width={width} height={sceneH} />
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Canvas style={{ width, height: sceneH }}>
            <Group transform={[{ scale: k }]}>
              <Picture picture={picture} />
            </Group>
          </Canvas>
        </View>

        {/* pins and labels, positioned per frame in scene units */}
        <View pointerEvents="none" style={[styles.overlay, { transform: [{ scale: k }] }]}>
          <View
            style={[
              styles.ring,
              {
                left: ringX - 30,
                top: ringY - 15,
                backgroundColor: focusDone ? 'transparent' : 'rgba(112, 89, 184, 0.16)',
                borderColor: focusDone ? '#52525B' : 'rgba(155, 130, 212, 0.7)',
              },
            ]}
          />
          {frames.map((fr) => {
            const vis = visuals[fr.i];
            return vis ? <StopView key={fr.i} fr={fr} vis={vis} /> : null;
          })}
        </View>

        {!controlled && meetIdx == null && onAddMeet ? <AddMeetMarker course={course} width={width} onAddMeet={onAddMeet} /> : null}

        {!controlled && meet && meetIdx != null && meetChipOpacity > 0 ? (
          <View pointerEvents="box-none" style={[styles.meetChipRow, { top: CARD_TOP * k - 14 }]}>
            <Pressable
              onPress={() => travelTo(meetIdx)}
              accessibilityRole="button"
              disabled={meetChipOpacity < 0.5}
              style={[styles.meetChip, { opacity: meetChipOpacity }]}
            >
              <Ionicons name="flag" size={12} color={GOLD} />
              <Text style={styles.meetChipText}>{raceTagFor(course, meet)}</Text>
              {meet.days_until >= 0 ? <Text style={styles.meetChipDays}>{`${meet.days_until}d`}</Text> : null}
            </Pressable>
          </View>
        ) : null}
      </View>

      {children ? (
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
  const backChip = awayFromToday ? (
    <Pressable
      onPress={() => travelTo(todayIdx)}
      accessibilityRole="button"
      accessibilityLabel="Back to today"
      style={[styles.backChip, { top: topInset + 10 }]}
    >
      <Text style={styles.backArrow}>{f > todayIdx ? '↑' : '↓'}</Text>
      <Text style={styles.backText}>Back to today</Text>
    </Pressable>
  ) : null;
  return (
    <FillArea rootRef={rootRef} panHandlers={pan.panHandlers} topRef={stageTopRef} onSize={onAreaSize} overlay={backChip}>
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
    width: SCENE_W,
    height: SCENE_H,
    transformOrigin: '0px 0px',
  },
  ring: {
    position: 'absolute',
    width: 60,
    height: 30,
    borderRadius: 30,
    borderWidth: 1.2,
  },
  pinBox: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: PIN_BOX_W,
    height: PIN_BOX_H,
    transformOrigin: `${PIN_TIP_X}px ${PIN_TIP_Y}px`,
  },
  pinSvg: { position: 'absolute', left: 0, top: 0 },
  groundShadow: {
    position: 'absolute',
    left: 10.4,
    top: PIN_TIP_Y - 7.8,
    width: 31.2,
    height: 15.6,
    borderRadius: 16,
    backgroundColor: '#111114',
    opacity: 0.88,
  },
  labelBox: { position: 'absolute', width: LABEL_BOX_W, gap: 3 },
  tick: { position: 'absolute', top: 14, height: 1, backgroundColor: '#45454E' },
  tickDot: { position: 'absolute', top: 12.5, width: 4, height: 4, borderRadius: 2, backgroundColor: '#9B82D4' },
  eyebrowRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowEnd: { justifyContent: 'flex-end' },
  dot: { width: 6, height: 6, borderRadius: 3 },
  eyebrow: { fontSize: 10.5, lineHeight: 13, fontWeight: '700', letterSpacing: 0.5, ...SHADOW },
  eyebrowFaint: { fontSize: 9.5, lineHeight: 12 },
  titleRow: { flexDirection: 'row', alignItems: 'center', maxWidth: '100%' },
  title: { flexShrink: 1, fontSize: 14, lineHeight: 17, fontWeight: '600', color: '#ECECF2', ...SHADOW },
  titleStrong: { fontWeight: '700', color: colors.textPrimary },
  titleFaint: { fontSize: 12.5, lineHeight: 15.5, color: '#D2D2DA' },
  textRight: { textAlign: 'right' },
  titleCheck: { marginLeft: 4 },
  backChip: {
    position: 'absolute',
    right: 18,
    height: 28,
    paddingLeft: 10,
    paddingRight: 12,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(37, 37, 38, 0.94)',
    borderWidth: 1,
    borderColor: 'rgba(155, 130, 212, 0.55)',
  },
  backArrow: { fontSize: 14, lineHeight: 16, fontWeight: '700', color: colors.accentLight },
  backText: { fontSize: 12, fontWeight: '700', color: colors.textPrimary },
  meetChipRow: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  meetChip: {
    height: 28,
    paddingLeft: 8,
    paddingRight: 10,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(34, 28, 12, 0.92)',
    borderWidth: 1,
    borderColor: 'rgba(236, 203, 91, 0.5)',
  },
  meetChipText: { fontSize: 10.5, fontWeight: '700', letterSpacing: 0.5, color: GOLD },
  meetChipDays: { fontSize: 10.5, fontWeight: '700', letterSpacing: 0.5, color: '#F5DE8C' },
});
