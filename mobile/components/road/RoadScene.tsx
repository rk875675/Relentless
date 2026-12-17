import { memo, type ReactNode, useMemo, useState } from 'react';
import {
  type LayoutChangeEvent,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle, Ellipse, G, Line, Path, Rect, SvgXml } from 'react-native-svg';
import { colors } from '@/lib/theme';
import { topicColorHex } from '@/lib/road/colors';
import { diffDays, monthDayUpper, weekdayFullUpper } from '@/lib/road/format';
import type { ActiveRoad, Course, RoadDay } from '@/lib/road/types';
import marathonScene from './scenes/marathon';
import trackScene from './scenes/track';
import xcScene from './scenes/xc';
import type { RoadSceneAsset } from './scenes/types';

const SCENES: Record<Course, RoadSceneAsset> = {
  marathon: marathonScene,
  track: trackScene,
  xc: xcScene,
};

/** Scene y where the docked Today / Done card starts (the card overlaps the scene's bottom edge). */
const CARD_TOP = 393;
const CARD_SIDE_INSET = 18;
/** Mockup gold (pin outline, eyebrow text). */
const GOLD = '#ECCB5B';
const PIN_W = 40;
const MAX_LABEL_W = 170;

/** Label anchor per course, in scene units (from the approved mockup layout): the edge nearest the pin and the label top. */
type Anchor = { edge: number; top: number };
type Anchors = { past: Anchor; next1: Anchor; next2: Anchor; meet: Anchor };
const ANCHORS: Record<Course, Anchors> = {
  marathon: {
    past: { edge: 140.2, top: 58 },
    next1: { edge: 232.1, top: 207 },
    next2: { edge: 281.6, top: 276 },
    meet: { edge: 127.5, top: 334 },
  },
  track: {
    past: { edge: 142.6, top: 56 },
    next1: { edge: 255.5, top: 236 },
    next2: { edge: 266.7, top: 296 },
    meet: { edge: 198.9, top: 344 },
  },
  xc: {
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

type PinKind = 'today' | 'doneToday' | 'done' | 'hollow' | 'lock' | 'next' | 'meet' | 'addMeet' | 'todayFree';

/** One map pin, tip at (x, y) in scene units, `w` wide (the symbol is 40 x 50, tip at 20,49). */
function Pin({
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

function raceTag(road: ActiveRoad): string {
  const meet = road.next_meet;
  if (!meet) return '';
  const date = monthDayUpper(meet.date);
  if (meet.kind === 'time_trial') return `TIME TRIAL · ${date}`;
  return `${road.course === 'marathon' ? 'RACE' : 'MEET'} · ${date}`;
}

function Label({ spec, k, sceneW }: { spec: LabelSpec; k: number; sceneW: number }) {
  const right = spec.side === 'left';
  const edgePx = spec.edge * k;
  const maxWidth = Math.max(60, Math.min(MAX_LABEL_W, right ? edgePx - 6 : sceneW - edgePx - 6));
  const position = right ? { right: sceneW - edgePx } : { left: edgePx };
  const align = right ? styles.alignEnd : styles.alignStart;
  return (
    <View
      pointerEvents="none"
      style={[styles.label, position, { top: spec.top * k, maxWidth }, align, spec.dim && styles.dimPast, spec.faint && styles.faintLabel]}
    >
      <View style={[styles.eyebrowRow, right && styles.rowEnd]}>
        {spec.dotColor ? <View style={[styles.dot, { backgroundColor: spec.dotColor }]} /> : null}
        {spec.eyebrow.map((seg, i) => (
          <Text
            key={i}
            style={[styles.eyebrow, spec.faint && styles.eyebrowFaint, { color: seg.color }]}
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
          ]}
          numberOfLines={2}
        >
          {spec.title}
        </Text>
        {spec.check ? <Ionicons name="checkmark" size={11} color={colors.textPrimary} style={styles.titleCheck} /> : null}
      </View>
    </View>
  );
}

type Props = {
  road: ActiveRoad;
  onAddMeet: () => void;
  /** Docked over the scene's bottom edge (the Today / Done card). */
  children?: ReactNode;
};

export function RoadScene({ road, onAddMeet, children }: Props) {
  const win = useWindowDimensions();
  const [measured, setMeasured] = useState<number | null>(null);
  const width = measured ?? win.width;
  const asset = SCENES[road.course] ?? SCENES.marathon;
  const k = width / asset.width;
  const sceneH = Math.round(asset.height * k);
  const meet = road.next_meet;
  const todayDone = road.today.status === 'today_done';
  const todayTodo = road.today.status === 'today_todo';
  const todayYmd = road.today.date;

  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    if (w > 0 && w !== measured) setMeasured(w);
  };

  const pastDay = useMemo(() => {
    for (let i = road.days.length - 1; i >= 0; i--) {
      const d = road.days[i];
      if ((d.status === 'done' || d.status === 'missed') && d.lesson) return d;
    }
    return null;
  }, [road.days]);

  const nextDays = useMemo(
    () => road.days.filter((d) => d.status === 'upcoming' && d.lesson).slice(0, 2),
    [road.days],
  );

  const [past, today, next1, next2, meetStop] = asset.stops;
  const anchors = ANCHORS[road.course] ?? ANCHORS.marathon;
  const hairlines = HAIRLINES[road.course] ?? false;

  const pastDone = pastDay?.status === 'done';
  const next1Day = nextDays[0] ?? null;
  const next2Day = nextDays[1] ?? null;
  const pw = (stop: { scale: number }) => stop.scale * PIN_W;
  const todayW = pw(today) * (todayDone ? 0.92 : 1);

  const labels: LabelSpec[] = [];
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
  if (next1Day?.lesson) {
    labels.push({
      key: 'next1',
      side: next1.label,
      ...anchors.next1,
      eyebrow: [{ text: upcomingEyebrow(next1Day, todayYmd, true, todayDone), color: colors.accentLight }],
      title: next1Day.lesson.title,
    });
  }
  if (next2Day?.lesson) {
    labels.push({
      key: 'next2',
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
      side: meetStop.label,
      ...anchors.meet,
      eyebrow: [
        { text: raceTag(road), color: GOLD },
        ...(meet.days_until >= 0 ? [{ text: `${meet.days_until}d`, color: colors.accentLight }] : []),
      ],
      title: meet.name ?? '[Meet]',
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
    if (next1Day?.lesson) add('next1', next1, anchors.next1, pw(next1), todayDone);
    if (next2Day?.lesson) add('next2', next2, anchors.next2, pw(next2));
    add('meet', meetStop, anchors.meet, pw(meetStop));
  }

  const todayKind: PinKind = todayDone ? 'doneToday' : todayTodo ? 'today' : 'todayFree';
  const todayRingRx = 30;

  return (
    <View onLayout={onLayout} style={styles.root}>
      <View style={{ width, height: sceneH, overflow: 'hidden', backgroundColor: colors.background }}>
        <SceneArt xml={asset.svg} width={width} height={sceneH} />
        {meet && asset.finishBand ? <SceneArt xml={asset.finishBand} width={width} height={sceneH} /> : null}

        <Svg
          style={StyleSheet.absoluteFill}
          width={width}
          height={sceneH}
          viewBox={`0 0 ${asset.width} ${asset.height}`}
          pointerEvents="none"
        >
          {/* ground marks */}
          {groundShadow(meetStop.x, meetStop.y, SHADOW_RX.meet)}
          {next2Day ? groundShadow(next2.x, next2.y, SHADOW_RX.next2) : null}
          {next1Day
            ? todayDone
              ? groundShadow(next1.x, next1.y, SHADOW_RX.next1Done, { stroke: '#9B82D4', width: 1.2, opacity: 0.6 })
              : groundShadow(next1.x, next1.y, SHADOW_RX.next1)
            : null}
          {todayDone ? (
            <Ellipse
              cx={today.x}
              cy={today.y}
              rx={todayRingRx}
              ry={todayRingRx / 2}
              fill="none"
              stroke="#52525B"
              strokeWidth={1.2}
            />
          ) : (
            <Ellipse
              cx={today.x}
              cy={today.y}
              rx={todayRingRx}
              ry={todayRingRx / 2}
              fill="#7059B8"
              fillOpacity={0.16}
              stroke="#9B82D4"
              strokeOpacity={0.7}
              strokeWidth={1.2}
            />
          )}
          {groundShadow(today.x, today.y, SHADOW_RX.today)}

          {/* hairlines */}
          {ticks.map((t) => (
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
          ))}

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
          <Pin kind={meet ? 'meet' : 'addMeet'} x={meetStop.x} y={meetStop.y} w={pw(meetStop)} />
          {next2Day ? <Pin kind="lock" x={next2.x} y={next2.y} w={pw(next2)} /> : null}
          {next1Day ? <Pin kind={todayDone ? 'next' : 'lock'} x={next1.x} y={next1.y} w={pw(next1)} /> : null}
          <Pin kind={todayKind} x={today.x} y={today.y} w={todayW} />
        </Svg>

        {labels.map((spec) => (
          <Label key={spec.key} spec={spec} k={k} sceneW={width} />
        ))}

        {!meet ? (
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

function AddMeetLabel({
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
