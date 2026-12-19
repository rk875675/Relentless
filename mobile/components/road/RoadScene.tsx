import { memo, type ReactNode, useMemo, useState } from 'react';
import {
  Animated,
  type LayoutChangeEvent,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle, Defs, Ellipse, G, Line, Path, RadialGradient, Rect, Stop, SvgXml } from 'react-native-svg';
import { colors } from '@/lib/theme';
import { topicColorHex } from '@/lib/road/colors';
import { diffDays, monthDayUpper, weekdayFullUpper } from '@/lib/road/format';
import type { ActiveRoad, Course, Meet, RoadDay } from '@/lib/road/types';
import marathonScene from './scenes/marathon';
import trackScene from './scenes/track';
import xcScene from './scenes/xc';
import type { RoadSceneAsset } from './scenes/types';

export const SCENES: Record<Course, RoadSceneAsset> = {
  marathon: marathonScene,
  track: trackScene,
  xc: xcScene,
};

/** Scene y where the docked Today / Done card starts (the card overlaps the scene's bottom edge). */
export const CARD_TOP = 393;
export const CARD_SIDE_INSET = 18;
/** Mockup gold (pin outline, eyebrow text). */
export const GOLD = '#ECCB5B';
const PIN_W = 40;
const MAX_LABEL_W = 170;

/** Label anchor per course, in scene units (from the approved mockup layout): the edge nearest the pin and the label top. */
type Anchor = { edge: number; top: number };
type Anchors = { past: Anchor; today: Anchor; next1: Anchor; next2: Anchor; meet: Anchor };
// `today` is only used by the preview scene (Road Home's today label is the docked card). It follows the same
// pattern as the other anchors: edge = pin x -/+ the course's usual pin-to-label gap, top = pin tip y - 31.
export const ANCHORS: Record<Course, Anchors> = {
  marathon: {
    today: { edge: 99.7, top: 131 },
    past: { edge: 140.2, top: 58 },
    next1: { edge: 232.1, top: 207 },
    next2: { edge: 281.6, top: 276 },
    meet: { edge: 127.5, top: 334 },
  },
  track: {
    today: { edge: 139.7, top: 129 },
    past: { edge: 142.6, top: 56 },
    next1: { edge: 255.5, top: 236 },
    next2: { edge: 266.7, top: 296 },
    meet: { edge: 198.9, top: 344 },
  },
  xc: {
    today: { edge: 100.5, top: 131 },
    past: { edge: 234.6, top: 56 },
    next1: { edge: 196.1, top: 201.6 },
    next2: { edge: 227.3, top: 277.6 },
    meet: { edge: 166, top: 335.5 },
  },
};
/** The narrow marathon road puts labels far from their pins; the mockup joins them with a hairline tick. */
const HAIRLINES: Record<Course, boolean> = { marathon: true, track: false, xc: false };
/** Ground contact shadow radii used by the mockup, per stop. */
const SHADOW_RX = { today: 13, next1: 15, next1Done: 17, next2: 13, meet: 12 };

const PIN_SHAPE = 'M20 47C16.6 40.6 4 31.6 4 18a16 16 0 0 1 32 0c0 13.6-12.6 22.6-16 29z';
const CHECK_PATH = 'M13.4 18.4 18 22.8 26.6 14';
const LOCK_BODY = { x: 14.8, y: 17, width: 10.4, height: 7.8, rx: 1.8 };
const LOCK_SHACKLE = 'M17.2 17v-2.2a2.8 2.8 0 0 1 5.6 0V17';

export type PinKind = 'today' | 'doneToday' | 'done' | 'hollow' | 'lock' | 'next' | 'meet' | 'addMeet' | 'todayFree';

/** One map pin, tip at (x, y) in scene units, `w` wide (the symbol is 40 x 50, tip at 20,49). */
export function Pin({
  kind,
  x,
  y,
  w,
  opacity = 1,
  backing = false,
}: {
  kind: PinKind;
  x: number;
  y: number;
  w: number;
  opacity?: number;
  /** Opaque pin-shaped backing so a dimmed pin does not show the scene through it. */
  backing?: boolean;
}) {
  const s = w / PIN_W;
  let shadow = '#111113';
  let fill = '#26262A';
  let stroke: string | null = '#4A4A52';
  let strokeW = 1.6;
  let dash: string | undefined;
  let glyph: ReactNode = null;

  const lock = (c: string) => (
    <>
      <Rect {...LOCK_BODY} fill="none" stroke={c} strokeWidth={1.8} />
      <Path d={LOCK_SHACKLE} fill="none" stroke={c} strokeWidth={1.8} strokeLinecap="round" />
    </>
  );
  const check = (
    <Path
      d={CHECK_PATH}
      fill="none"
      stroke="#F2F2F7"
      strokeWidth={2.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );

  switch (kind) {
    case 'today':
      shadow = '#493680';
      fill = '#7059B8';
      stroke = null;
      glyph = <Path d="M16.2 11.4v13.2L26.6 18z" fill="#ffffff" />;
      break;
    case 'doneToday':
      shadow = '#1F1933';
      fill = '#322854';
      stroke = '#9B82D4';
      strokeW = 1.5;
      glyph = check;
      break;
    case 'done':
      shadow = '#1F1933';
      fill = '#322854';
      stroke = '#7059B8';
      glyph = check;
      break;
    case 'hollow':
    case 'todayFree':
      shadow = '#111113';
      fill = '#1A1A1D';
      stroke = '#6B6B73';
      dash = '3 2.5';
      break;
    case 'lock':
      glyph = lock('#8C8C94');
      break;
    case 'next':
      shadow = '#141416';
      fill = '#272434';
      stroke = '#9B82D4';
      strokeW = 1.8;
      glyph = lock('#9B82D4');
      break;
    case 'meet':
      shadow = '#59460F';
      fill = '#2E2716';
      stroke = GOLD;
      strokeW = 1.9;
      glyph = (
        <>
          <Path d="M15.8 26.5V10.5" fill="none" stroke={GOLD} strokeWidth={2.1} strokeLinecap="round" />
          <Path d="M15.8 11h10l-2.7 3.5 2.7 3.5h-10z" fill={GOLD} />
        </>
      );
      break;
    case 'addMeet':
      shadow = '#59460F';
      fill = '#2E2716';
      stroke = GOLD;
      strokeW = 1.9;
      dash = '3.2 2.6';
      glyph = <Path d="M20 11.5v13M13.5 18h13" fill="none" stroke={GOLD} strokeWidth={2.1} strokeLinecap="round" />;
      break;
  }

  return (
    <G transform={`translate(${x - 20 * s} ${y - 49 * s}) scale(${s})`}>
      {backing ? <Path d={PIN_SHAPE} fill="#252528" /> : null}
      <G opacity={opacity}>
        <G transform="translate(0 2.5)">
          <Path d={PIN_SHAPE} fill={shadow} />
        </G>
        <Path
          d={PIN_SHAPE}
          fill={fill}
          stroke={stroke ?? undefined}
          strokeWidth={stroke ? strokeW : undefined}
          strokeDasharray={dash}
        />
        {glyph}
      </G>
    </G>
  );
}

function groundShadow(x: number, y: number, rx: number, ring?: { stroke: string; width: number; opacity: number }) {
  return (
    <Ellipse
      cx={x}
      cy={y}
      rx={rx}
      ry={rx / 2}
      fill="#111114"
      fillOpacity={0.88}
      stroke={ring?.stroke}
      strokeWidth={ring?.width}
      strokeOpacity={ring?.opacity}
    />
  );
}

/** The scene art. Memoized so the 17-36 KB strings are parsed once per course / size, not on every Road render. */
const SceneArt = memo(function SceneArt({
  xml,
  width,
  height,
}: {
  xml: string;
  width: number;
  height: number;
}) {
  return <SvgXml xml={xml} width={width} height={height} />;
});

type Segment = { text: string; color: string };
type LabelSpec = {
  key: string;
  side: 'left' | 'right';
  edge: number;
  top: number;
  dotColor?: string;
  eyebrow: Segment[];
  title: string;
  check?: boolean;
  strong?: boolean;
  faint?: boolean;
  dim?: boolean;
};

function weekdayOrTomorrow(day: RoadDay, todayYmd: string): string {
  const diff = diffDays(todayYmd, day.date);
  return diff === 1 ? 'TOMORROW' : weekdayFullUpper(day.weekday);
}

function upcomingEyebrow(day: RoadDay, todayYmd: string, isNext1: boolean, todayDone: boolean): string {
  const minutes = day.lesson ? ` · ${day.lesson.minutes} MIN` : '';
  if (isNext1 && todayDone) return `UP NEXT${minutes}`;
  return `${weekdayOrTomorrow(day, todayYmd)}${minutes}`;
}

export function raceTag(course: Course, meet: Meet | null): string {
  if (!meet) return '';
  const date = monthDayUpper(meet.date);
  if (meet.kind === 'time_trial') return `TIME TRIAL · ${date}`;
  return `${course === 'marathon' ? 'RACE' : 'MEET'} · ${date}`;
}

/** Text sizes for a scene rendered `u` times larger than normal (the preview camera renders big, then scales the whole scene down). */
function scaledText(u: number) {
  return {
    label: { gap: 3 * u },
    dot: { width: 6 * u, height: 6 * u, borderRadius: 3 * u },
    eyebrow: {
      fontSize: 10.5 * u,
      lineHeight: 13 * u,
      letterSpacing: 0.5 * u,
      textShadowOffset: { width: 0, height: u },
      textShadowRadius: 7 * u,
    },
    eyebrowFaint: { fontSize: 9.5 * u, lineHeight: 12 * u },
    title: {
      fontSize: 14 * u,
      lineHeight: 17 * u,
      textShadowOffset: { width: 0, height: u },
      textShadowRadius: 7 * u,
    },
    titleFaint: { fontSize: 12.5 * u, lineHeight: 15.5 * u },
    titleCheck: { marginLeft: 4 * u },
  };
}

function Label({
  spec,
  k,
  sceneW,
  u = 1,
  anim,
}: {
  spec: LabelSpec;
  k: number;
  sceneW: number;
  u?: number;
  anim?: StopReveal;
}) {
  const right = spec.side === 'left';
  const edgePx = spec.edge * k;
  const maxWidth = Math.max(60 * u, Math.min(MAX_LABEL_W * u, right ? edgePx - 6 * u : sceneW - edgePx - 6 * u));
  const position = right ? { right: sceneW - edgePx } : { left: edgePx };
  const align = right ? styles.alignEnd : styles.alignStart;
  const ts = u === 1 ? null : scaledText(u);
  const inner = (
    <>
      <View style={[styles.eyebrowRow, right && styles.rowEnd, ts && ts.label]}>
        {spec.dotColor ? <View style={[styles.dot, ts && ts.dot, { backgroundColor: spec.dotColor }]} /> : null}
        {spec.eyebrow.map((seg, i) => (
          <Text
            key={i}
            style={[styles.eyebrow, spec.faint && styles.eyebrowFaint, ts && ts.eyebrow, spec.faint && ts && ts.eyebrowFaint, { color: seg.color }]}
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
            spec.strong && styles.titleStrong,
            spec.faint && styles.titleFaint,
            right && styles.textRight,
            ts && ts.title,
            spec.faint && ts && ts.titleFaint,
          ]}
          numberOfLines={2}
        >
          {spec.title}
        </Text>
        {spec.check ? (
          <Ionicons
            name="checkmark"
            size={11 * u}
            color={colors.textPrimary}
            style={[styles.titleCheck, ts && ts.titleCheck]}
          />
        ) : null}
      </View>
    </>
  );
  const style = [
    styles.label,
    ts && ts.label,
    position,
    { top: spec.top * k, maxWidth },
    align,
    spec.dim && styles.dimPast,
    spec.faint && styles.faintLabel,
  ];
  if (anim) {
    return (
      <Animated.View
        pointerEvents="none"
        style={[
          style,
          { opacity: anim.opacity },
          anim.translateY ? { transform: [{ translateY: anim.translateY }] } : null,
        ]}
      >
        {inner}
      </Animated.View>
    );
  }
  return (
    <View pointerEvents="none" style={style}>
      {inner}
    </View>
  );
}

/** Animated value (or interpolation of one) driven by the caller; must be native-driver compatible. */
export type RevealValue = Animated.Value | Animated.AnimatedInterpolation<number>;
/** How one piece of the scene appears. `translateY` is in rendered pixels of this scene (pre-camera). */
export type StopReveal = { opacity: RevealValue; translateY?: RevealValue };
/**
 * Per-piece reveal for the onboarding zoom step. A missing key renders that piece statically.
 * `route` is the dotted line into the meet; `meetLabel` is the meet's text (the pin itself is `meet`).
 */
export type SceneReveal = Partial<Record<'today' | 'next1' | 'next2' | 'meet' | 'meetLabel' | 'route', StopReveal>>;

export type RoadSceneViewProps = {
  course: Course;
  /** Road Home: the road's days (past, today, upcoming). Preview: Day 1 (= today) through the first meet. */
  days: RoadDay[];
  today: RoadDay;
  nextMeet: Meet | null;
  onAddMeet?: () => void;
  /** 'home' (default): past stop + docked card. 'preview': no past stop, today is Day 1 and gets a label. */
  mode?: 'home' | 'preview';
  /** Docked over the scene's bottom edge (the Today / Done card). */
  children?: ReactNode;
  /** Render at exactly this width (px) instead of measuring the parent. */
  width?: number;
  /** Label text size multiplier for a scene rendered `textScale` times larger than normal. Default 1. */
  textScale?: number;
  /** Animate the stops in (zoom step). Stops render as separate small layers instead of one overlay. */
  reveal?: SceneReveal;
};

/** Scene size (viewBox units) and the meet stop, for callers that position a camera over the scene. */
export function getSceneGeometry(course: Course) {
  const asset = SCENES[course] ?? SCENES.marathon;
  const meet = asset.stops[4];
  return {
    width: asset.width,
    height: asset.height,
    meet: { x: meet.x, y: meet.y, pinW: meet.scale * PIN_W },
  };
}

type StopKey = 'today' | 'next1' | 'next2' | 'meet';
type Box = { x0: number; y0: number; x1: number; y1: number };

export function RoadSceneView({
  course,
  days,
  today: todayDay,
  nextMeet: meet,
  onAddMeet,
  mode = 'home',
  children,
  width: widthProp,
  textScale = 1,
  reveal,
}: RoadSceneViewProps) {
  const win = useWindowDimensions();
  const [measured, setMeasured] = useState<number | null>(null);
  const width = widthProp ?? measured ?? win.width;
  const asset = SCENES[course] ?? SCENES.marathon;
  const k = width / asset.width;
  const sceneH = Math.round(asset.height * k);
  const preview = mode === 'preview';
  const todayDone = !preview && todayDay.status === 'today_done';
  const todayTodo = preview || todayDay.status === 'today_todo';
  const todayYmd = todayDay.date;

  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    if (w > 0 && w !== measured) setMeasured(w);
  };

  const pastDay = useMemo(() => {
    if (preview) return null;
    for (let i = days.length - 1; i >= 0; i--) {
      const d = days[i];
      if ((d.status === 'done' || d.status === 'missed') && d.lesson) return d;
    }
    return null;
  }, [days, preview]);

  const nextDays = useMemo(
    () =>
      days
        .filter((d) => (preview ? d.date > todayYmd : d.status === 'upcoming') && d.lesson)
        .slice(0, 2),
    [days, preview, todayYmd],
  );

  const [past, today, next1, next2, meetStop] = asset.stops;
  const anchors = ANCHORS[course] ?? ANCHORS.marathon;
  const hairlines = HAIRLINES[course] ?? false;

  const pastDone = pastDay?.status === 'done';
  const next1Day = nextDays[0] ?? null;
  const next2Day = nextDays[1] ?? null;
  const pw = (stop: { scale: number }) => stop.scale * PIN_W;
  const todayW = pw(today) * (todayDone ? 0.92 : 1);

  const labels: (LabelSpec & { stop?: StopKey })[] = [];
  if (pastDay?.lesson) {
    labels.push({
      key: 'past',
      side: past.label,
      ...anchors.past,
      dotColor: topicColorHex(pastDay.lesson.color),
      eyebrow: [{ text: `${pastDay.lesson.topic} · ${pastDay.lesson.minutes} min`, color: '#B4B4BC' }],
      title: pastDay.lesson.title,
      check: pastDone,
      dim: true,
    });
  }
  if (preview && todayDay.lesson) {
    labels.push({
      key: 'today',
      stop: 'today',
      side: today.label,
      ...anchors.today,
      eyebrow: [{ text: `TODAY · ${todayDay.lesson.minutes} MIN`, color: colors.accentLight }],
      title: todayDay.lesson.title,
      strong: true,
    });
  }
  if (next1Day?.lesson) {
    labels.push({
      key: 'next1',
      stop: 'next1',
      side: next1.label,
      ...anchors.next1,
      eyebrow: [{ text: upcomingEyebrow(next1Day, todayYmd, true, todayDone), color: colors.accentLight }],
      title: next1Day.lesson.title,
    });
  }
  if (next2Day?.lesson) {
    labels.push({
      key: 'next2',
      stop: 'next2',
      side: next2.label,
      ...anchors.next2,
      eyebrow: [{ text: upcomingEyebrow(next2Day, todayYmd, false, todayDone), color: '#B4B4BC' }],
      title: next2Day.lesson.title,
      faint: true,
    });
  }
  if (meet) {
    labels.push({
      key: 'meet',
      stop: 'meet',
      side: meetStop.label,
      ...anchors.meet,
      eyebrow: [
        { text: raceTag(course, meet), color: GOLD },
        ...(meet.days_until >= 0 ? [{ text: `${meet.days_until}d`, color: colors.accentLight }] : []),
      ],
      title: meet.name ?? 'Meet',
      strong: true,
    });
  }

  // Hairline ticks from a pin to its label (marathon only).
  const ticks: { key: string; x1: number; x2: number; y: number; highlight: boolean }[] = [];
  if (hairlines) {
    const add = (
      key: string,
      stop: { x: number; label: 'left' | 'right' },
      anchor: Anchor,
      pinW: number,
      highlight = false,
    ) => {
      const fromRight = stop.label === 'right';
      ticks.push({
        key,
        x1: fromRight ? stop.x + pinW / 2 + 0.5 : stop.x - pinW / 2 - 0.5,
        x2: fromRight ? anchor.edge - 8 : anchor.edge + 8,
        y: anchor.top + 14,
        highlight,
      });
    };
    if (pastDay?.lesson) add('past', past, anchors.past, pw(past));
    if (preview && todayDay.lesson) add('today', today, anchors.today, pw(today));
    if (next1Day?.lesson) add('next1', next1, anchors.next1, pw(next1), todayDone);
    if (next2Day?.lesson) add('next2', next2, anchors.next2, pw(next2));
    add('meet', meetStop, anchors.meet, pw(meetStop));
  }
  const tickEl = (t: (typeof ticks)[number]) => (
    <G key={t.key}>
      <Line
        x1={t.x1}
        y1={t.y}
        x2={t.x2}
        y2={t.y}
        stroke={t.highlight ? '#7059B8' : '#45454E'}
        strokeWidth={t.highlight ? 1.2 : 1}
        strokeOpacity={t.highlight ? 0.7 : 1}
      />
      <Circle cx={t.x2} cy={t.y} r={t.highlight ? 2.2 : 2} fill="#9B82D4" />
    </G>
  );

  const todayKind: PinKind = todayDone ? 'doneToday' : todayTodo ? 'today' : 'todayFree';
  const meetGround = groundShadow(meetStop.x, meetStop.y, SHADOW_RX.meet);
  const next2Ground = next2Day ? groundShadow(next2.x, next2.y, SHADOW_RX.next2) : null;
  const next1Ground = next1Day
    ? todayDone
      ? groundShadow(next1.x, next1.y, SHADOW_RX.next1Done, { stroke: '#9B82D4', width: 1.2, opacity: 0.6 })
      : groundShadow(next1.x, next1.y, SHADOW_RX.next1)
    : null;
  // The focus stop stands in a soft pool of light on the road (a feathered radial gradient flattened like the road, no outline).
  const todayGround = (
    <>
      <Defs>
        <RadialGradient id="focusPool" cx="0.5" cy="0.5" r="0.5">
          <Stop offset="0" stopColor="#D8D4F5" stopOpacity={0.3} />
          <Stop offset="0.45" stopColor="#D8D4F5" stopOpacity={0.13} />
          <Stop offset="1" stopColor="#D8D4F5" stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Ellipse cx={today.x} cy={today.y} rx={38} ry={17} fill="url(#focusPool)" />
      {groundShadow(today.x, today.y, SHADOW_RX.today)}
    </>
  );
  const meetPin = <Pin kind={meet ? 'meet' : 'addMeet'} x={meetStop.x} y={meetStop.y} w={pw(meetStop)} />;
  const next2Pin = next2Day ? <Pin kind="lock" x={next2.x} y={next2.y} w={pw(next2)} /> : null;
  const next1Pin = next1Day ? (
    <Pin kind={todayDone ? 'next' : 'lock'} x={next1.x} y={next1.y} w={pw(next1)} />
  ) : null;
  const todayPin = <Pin kind={todayKind} x={today.x} y={today.y} w={todayW} />;

  // ---- reveal mode (zoom step): each stop is its own small layer so it can fade and drop on the native thread,
  // and no layer is ever as large as the whole (already oversized) scene.
  const animStyle = (rev: StopReveal | undefined) =>
    rev
      ? [{ opacity: rev.opacity }, rev.translateY ? { transform: [{ translateY: rev.translateY }] } : null]
      : null;

  const layer = (key: string, stop: { x: number; y: number }, content: ReactNode, rev: StopReveal | undefined) => {
    const t = ticks.find((tk) => tk.key === key);
    const box: Box = {
      x0: Math.min(stop.x - 40, t ? Math.min(t.x1, t.x2) - 4 : Infinity),
      x1: Math.max(stop.x + 40, t ? Math.max(t.x1, t.x2) + 4 : -Infinity),
      y0: stop.y - 62,
      y1: stop.y + 18,
    };
    const bw = box.x1 - box.x0;
    const bh = box.y1 - box.y0;
    return (
      <Animated.View
        key={`layer-${key}`}
        pointerEvents="none"
        style={[
          { position: 'absolute', left: box.x0 * k, top: box.y0 * k, width: bw * k, height: bh * k },
          animStyle(rev),
        ]}
      >
        <Svg width={bw * k} height={bh * k} viewBox={`${box.x0} ${box.y0} ${bw} ${bh}`}>
          {content}
          {t ? tickEl(t) : null}
        </Svg>
      </Animated.View>
    );
  };

  // Dotted route from stop to stop, ground contact to ground contact (S-curve like the road).
  const chain: { key: StopKey; x: number; y: number }[] = [{ key: 'today', x: today.x, y: today.y }];
  if (next1Day) chain.push({ key: 'next1', x: next1.x, y: next1.y });
  if (next2Day) chain.push({ key: 'next2', x: next2.x, y: next2.y });
  if (meet) chain.push({ key: 'meet', x: meetStop.x, y: meetStop.y });
  const routeSegments = reveal
    ? chain.slice(1).map((to, i) => {
        const from = chain[i];
        const midY = (from.y + to.y) / 2;
        const x0 = Math.min(from.x, to.x) - 6;
        const x1 = Math.max(from.x, to.x) + 6;
        const y0 = from.y - 4;
        const y1 = to.y + 4;
        const rev = to.key === 'meet' ? reveal.route : reveal[to.key];
        return (
          <Animated.View
            key={`route-${to.key}`}
            pointerEvents="none"
            style={[
              { position: 'absolute', left: x0 * k, top: y0 * k, width: (x1 - x0) * k, height: (y1 - y0) * k },
              rev ? { opacity: rev.opacity } : null,
            ]}
          >
            <Svg width={(x1 - x0) * k} height={(y1 - y0) * k} viewBox={`${x0} ${y0} ${x1 - x0} ${y1 - y0}`}>
              <Path
                d={`M${from.x} ${from.y}C${from.x} ${midY} ${to.x} ${midY} ${to.x} ${to.y}`}
                fill="none"
                stroke={colors.accentLight}
                strokeOpacity={0.85}
                strokeWidth={2.2}
                strokeLinecap="round"
                strokeDasharray="0.1 5.5"
              />
            </Svg>
          </Animated.View>
        );
      })
    : null;

  return (
    <View onLayout={widthProp ? undefined : onLayout} style={[styles.root, widthProp ? { width: widthProp } : null]}>
      <View style={{ width, height: sceneH, overflow: 'hidden', backgroundColor: colors.background }}>
        <SceneArt xml={asset.svg} width={width} height={sceneH} />
        {meet && asset.finishBand ? <SceneArt xml={asset.finishBand} width={width} height={sceneH} /> : null}

        {reveal ? (
          <>
            {routeSegments}
            {layer('meet', meetStop, <>{meetGround}{meetPin}</>, reveal.meet)}
            {next2Day ? layer('next2', next2, <>{next2Ground}{next2Pin}</>, reveal.next2) : null}
            {next1Day ? layer('next1', next1, <>{next1Ground}{next1Pin}</>, reveal.next1) : null}
            {layer('today', today, <>{todayGround}{todayPin}</>, reveal.today)}
            {labels.map((spec) => (
              <Label
                key={spec.key}
                spec={spec}
                k={k}
                sceneW={width}
                u={textScale}
                anim={spec.stop === 'meet' ? reveal.meetLabel : spec.stop ? reveal[spec.stop] : undefined}
              />
            ))}
          </>
        ) : (
          <Svg
            style={StyleSheet.absoluteFill}
            width={width}
            height={sceneH}
            viewBox={`0 0 ${asset.width} ${asset.height}`}
            pointerEvents="none"
          >
            {/* ground marks */}
            {meetGround}
            {next2Ground}
            {next1Ground}
            {todayGround}

            {/* hairlines */}
            {ticks.map(tickEl)}

            {/* pins, far to near; today last so it sits on top */}
            {pastDay ? (
              <Pin
                kind={pastDone ? 'done' : 'hollow'}
                x={past.x}
                y={past.y}
                w={pw(past)}
                opacity={pastDone ? 0.68 : 0.5}
                backing
              />
            ) : null}
            {meetPin}
            {next2Pin}
            {next1Pin}
            {todayPin}
          </Svg>
        )}

        {reveal
          ? null
          : labels.map((spec) => <Label key={spec.key} spec={spec} k={k} sceneW={width} u={textScale} />)}

        {!meet && onAddMeet ? (
          <>
            <Pressable
              onPress={onAddMeet}
              accessibilityRole="button"
              accessibilityLabel="Add a meet"
              hitSlop={10}
              style={{
                position: 'absolute',
                left: (meetStop.x - pw(meetStop) / 2) * k,
                top: (meetStop.y - pw(meetStop) * 1.225) * k,
                width: pw(meetStop) * k,
                height: pw(meetStop) * 1.25 * k,
              }}
            />
            <AddMeetLabel side={meetStop.label} anchor={anchors.meet} k={k} sceneW={width} onPress={onAddMeet} />
          </>
        ) : null}
      </View>

      {children ? (
        <View
          style={[
            styles.dock,
            { marginTop: -(sceneH - CARD_TOP * k), marginHorizontal: CARD_SIDE_INSET },
          ]}
        >
          {children}
        </View>
      ) : null}
    </View>
  );
}

type Props = {
  road: Pick<ActiveRoad, 'course' | 'days' | 'today' | 'next_meet'>;
  onAddMeet: () => void;
  /** Docked over the scene's bottom edge (the Today / Done card). */
  children?: ReactNode;
};

/** Road Home's scene: adapts the active road to the plain-data scene view. */
export function RoadScene({ road, onAddMeet, children }: Props) {
  return (
    <RoadSceneView
      course={road.course}
      days={road.days}
      today={road.today}
      nextMeet={road.next_meet}
      onAddMeet={onAddMeet}
      mode="home"
    >
      {children}
    </RoadSceneView>
  );
}

export function AddMeetLabel({
  side,
  anchor,
  k,
  sceneW,
  onPress,
}: {
  side: 'left' | 'right';
  anchor: Anchor;
  k: number;
  sceneW: number;
  onPress: () => void;
}) {
  const right = side === 'left';
  const edgePx = anchor.edge * k;
  const position = right ? { right: sceneW - edgePx } : { left: edgePx };
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      hitSlop={8}
      style={[styles.label, position, { top: (anchor.top + 8) * k }, right ? styles.alignEnd : styles.alignStart]}
    >
      <Text style={[styles.title, styles.titleStrong, styles.addMeet]}>+ Add a meet</Text>
    </Pressable>
  );
}

const SHADOW = {
  textShadowColor: 'rgba(0, 0, 0, 0.9)',
  textShadowOffset: { width: 0, height: 1 },
  textShadowRadius: 7,
} as const;

const styles = StyleSheet.create({
  root: {
    width: '100%',
  },
  dock: {
    zIndex: 2,
  },
  label: {
    position: 'absolute',
    gap: 3,
  },
  alignStart: {
    alignItems: 'flex-start',
  },
  alignEnd: {
    alignItems: 'flex-end',
  },
  dimPast: {
    opacity: 0.68,
  },
  faintLabel: {
    opacity: 0.84,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rowEnd: {
    justifyContent: 'flex-end',
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  eyebrow: {
    fontSize: 10.5,
    lineHeight: 13,
    fontWeight: '700',
    letterSpacing: 0.5,
    ...SHADOW,
  },
  eyebrowFaint: {
    fontSize: 9.5,
    lineHeight: 12,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    maxWidth: '100%',
  },
  title: {
    flexShrink: 1,
    fontSize: 14,
    lineHeight: 17,
    fontWeight: '600',
    color: '#ECECF2',
    ...SHADOW,
  },
  titleStrong: {
    fontWeight: '700',
    color: colors.textPrimary,
  },
  titleFaint: {
    fontSize: 12.5,
    lineHeight: 15.5,
    color: '#D2D2DA',
  },
  textRight: {
    textAlign: 'right',
  },
  titleCheck: {
    marginLeft: 4,
  },
  addMeet: {
    color: GOLD,
  },
});
