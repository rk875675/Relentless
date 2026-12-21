// The onboarding first-meet reveal, laid out exactly like Road Home: the athlete's course scene full width and pinned
// to the top, the meet card docked over the scene's bottom edge, the R Score badge top right. The camera holds on the
// meet, then the road travels up to Day 1 with every lesson stop streaming past the focus spot, as when the athlete
// drags the road on Road Home. The focus day is driven by requestAnimationFrame inside <ShotRoad>, so only the travel
// road re-renders per frame; the card changes a handful of times in total.
//
// Timeline (ms):
//   0 .. HOLD       hold on the meet: the card shows the meet, its date and how far away it is
//   HOLD .. +T      the road travels from the meet to Day 1 (ease-in-out, T = 1400 + 100 ms per day, clamped to 2200..4000)
//                   while the card counts the days down
//   +T              landed on Day 1: "Day 1 starts today" + "Your road to {meet} is set", then Continue (via onLanded)
// Reduce motion: no travel, the landed state is shown at once.
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { MEET_GOLD, ROAD_HERO_BORDER } from '@/lib/road/colors';
import type { Course, Meet, RoadDay } from '@/lib/road/types';
import { colors } from '@/lib/theme';
import { RScoreBadge } from '../RScoreBadge';
import { TravelRoad, type TravelRoadData } from './TravelRoad';

import { SHOT_HOLD_MS, shotFocus, shotTotalMs } from './shotTiming';

const FADE_IN_MS = 350;
/** Same spot as Road Home's badge: just under the top of the road area, 12 pt from the right edge. */
const BADGE_TOP = 2;
const BADGE_RIGHT = 12;

export type ShotPhase = 'hold' | 'travel' | 'landed';

type Props = {
  days: RoadDay[];
  meet: Meet;
  course: Course;
  /** Width of the road area. The scene fills it and is pinned to its top, as on Road Home. */
  width: number;
  reduceMotion: boolean;
  meetName: string;
  meetNameInline?: string;
  dateLine: string;
  /** The preview's R Score, shown in Road Home's badge. */
  rScore: number | null;
  /** Onboarding keeps the score for the plan screen: the badge shows "?". */
  hideScore?: boolean;
  /** Called once the road has landed on Day 1 (Continue turns on). */
  onLanded: () => void;
  /** Called if Skia drawing throws: the caller shows its static reveal instead. */
  onFail: () => void;
};

export function TravelShot({
  days,
  meet,
  course,
  width,
  reduceMotion,
  meetName,
  meetNameInline,
  dateLine,
  rScore,
  hideScore = false,
  onLanded,
  onFail,
}: Props) {
  // the preview's days shaped like a road: Day 1 is today, everything after it is still to come
  const road = useMemo<TravelRoadData | null>(() => {
    if (!days.length) return null;
    const shaped = days.map((d, i) => ({ ...d, status: i === 0 ? ('today_todo' as const) : d.status === 'today_todo' ? ('upcoming' as const) : d.status }));
    const found = shaped.findIndex((d) => d.date === meet.date);
    const next = found >= 0 ? meet : { ...meet, date: shaped[shaped.length - 1].date };
    return { course, days: shaped, today: shaped[0], next_meet: next };
  }, [days, meet, course]);
  const meetIdx = road ? Math.max(0, road.days.findIndex((d) => d.date === road.next_meet?.date)) : 0;

  const [phase, setPhase] = useState<ShotPhase>(reduceMotion ? 'landed' : 'hold');
  const [day, setDay] = useState(meetIdx + 1);
  const scene = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;
  const landedRef = useRef(onLanded);
  landedRef.current = onLanded;

  useEffect(() => {
    if (!reduceMotion) Animated.timing(scene, { toValue: 1, duration: FADE_IN_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [reduceMotion, scene]);

  useEffect(() => {
    if (phase === 'landed') landedRef.current();
  }, [phase]);

  if (!road) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Animated.View style={{ opacity: scene }}>
        <ShotRoad road={road} meetIdx={meetIdx} width={width} reduceMotion={reduceMotion} onPhase={setPhase} onDay={setDay} onFail={onFail}>
          <FirstMeetCard phase={phase} day={day} meetName={meetName} meetNameInline={meetNameInline} dateLine={dateLine} />
        </ShotRoad>
      </Animated.View>
      {hideScore || rScore != null ? (
        <View style={styles.badge}>
          <RScoreBadge value={hideScore ? null : rScore} />
        </View>
      ) : null}
    </View>
  );
}

type CardProps = {
  phase: ShotPhase;
  day: number;
  meetName: string;
  meetNameInline?: string;
  dateLine: string;
};

/**
 * Road Home's docked card for this moment: the race card (gold rim, gold eyebrow, meet name, date) while the camera is
 * on the meet, a day count while the road travels, then Day 1 with the hero rim of Road Home's Today card.
 */
export function FirstMeetCard({ phase, day, meetName, meetNameInline, dateLine }: CardProps) {
  const v = useRef({
    hold: new Animated.Value(phase === 'landed' ? 0 : 1),
    travel: new Animated.Value(0),
    landed: new Animated.Value(phase === 'landed' ? 1 : 0),
  }).current;

  // cross-fade on phase changes only
  useEffect(() => {
    const t = (a: Animated.Value, to: number, ms: number) =>
      Animated.timing(a, { toValue: to, duration: ms, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    if (phase === 'travel') Animated.parallel([t(v.hold, 0, 160), t(v.travel, 1, 220)]).start();
    if (phase === 'landed') Animated.parallel([t(v.hold, 0, 160), t(v.travel, 0, 160), t(v.landed, 1, 380)]).start();
  }, [phase, v]);

  return (
    <View style={styles.card}>
      <Animated.View pointerEvents="none" style={[styles.heroRim, { opacity: v.landed }]} />
      <Animated.View style={{ opacity: v.hold }}>
        <Text style={styles.raceEyebrow}>This is your first meet</Text>
        <Text style={styles.raceName} numberOfLines={2}>
          {meetName}
        </Text>
        <Text style={styles.raceMeta} numberOfLines={1}>
          {dateLine}
        </Text>
      </Animated.View>
      <Animated.View style={[styles.layer, { opacity: v.travel }]}>
        <Text style={styles.mutedEyebrow}>Calibrating your road…</Text>
        <DayCounter day={day} />
      </Animated.View>
      <Animated.View style={[styles.layer, { opacity: v.landed }]}>
        <Text style={styles.kicker}>Day 1 starts today</Text>
        <Text style={styles.title} numberOfLines={2}>{`Your road to ${meetNameInline ?? meetName} is set`}</Text>
      </Animated.View>
    </View>
  );
}

/** Re-renders only when the whole day changes. */
const DayCounter = memo(function DayCounter({ day }: { day: number }) {
  return <Text style={styles.counter}>{`Day ${day}`}</Text>;
});

/** Owns the animation clock. Re-renders every frame; nothing else in the step does. */
function ShotRoad({
  road,
  meetIdx,
  width,
  reduceMotion,
  onPhase,
  onDay,
  onFail,
  children,
}: {
  road: TravelRoadData;
  meetIdx: number;
  width: number;
  reduceMotion: boolean;
  onPhase: (p: ShotPhase) => void;
  onDay: (day: number) => void;
  onFail: () => void;
  children: ReactNode;
}) {
  const [t, setT] = useState(reduceMotion ? shotTotalMs(meetIdx) : 0);
  const cb = useRef({ onPhase, onDay });
  cb.current = { onPhase, onDay };

  useEffect(() => {
    if (reduceMotion || meetIdx <= 0) {
      cb.current.onDay(1);
      cb.current.onPhase('landed');
      return;
    }
    const total = shotTotalMs(meetIdx);
    let raf = 0;
    let start = -1;
    let phase: ShotPhase = 'hold';
    let lastDay = -1;
    const tick = (now: number) => {
      if (start < 0) start = now;
      const el = Math.min(total, now - start);
      if (phase === 'hold' && el >= SHOT_HOLD_MS) {
        phase = 'travel';
        cb.current.onPhase('travel');
      }
      const d = Math.round(shotFocus(meetIdx, el)) + 1;
      if (d !== lastDay) {
        lastDay = d;
        cb.current.onDay(d);
      }
      setT(el);
      if (el < total) raf = requestAnimationFrame(tick);
      else cb.current.onPhase('landed');
    };
    // start the clock after the first frames, so building the scene is not counted as hold time
    raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(raf);
  }, [reduceMotion, meetIdx]);

  return (
    <TravelRoad road={road} focus={shotFocus(meetIdx, t)} interactive={false} width={width} onError={onFail}>
      {children}
    </TravelRoad>
  );
}

// Card type and spacing are Road Home's (TodayCard / FocusDayCard).
const styles = StyleSheet.create({
  badge: { position: 'absolute', top: BADGE_TOP, right: BADGE_RIGHT },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: MEET_GOLD,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 14,
  },
  heroRim: {
    ...StyleSheet.absoluteFillObject,
    margin: -1,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: ROAD_HERO_BORDER,
    backgroundColor: colors.surface,
  },
  layer: { position: 'absolute', left: 14, right: 14, top: 14 },
  raceEyebrow: { fontSize: 11, lineHeight: 14, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase', color: MEET_GOLD },
  raceName: { marginTop: 5, fontSize: 22, lineHeight: 26, fontWeight: '800', letterSpacing: -0.4, color: colors.textPrimary },
  raceMeta: { marginTop: 4, fontSize: 12, lineHeight: 16, fontWeight: '600', color: colors.textSecondary },
  mutedEyebrow: { fontSize: 11, lineHeight: 14, fontWeight: '700', letterSpacing: 0.4, textTransform: 'uppercase', color: colors.textSecondary },
  counter: { marginTop: 5, fontSize: 22, lineHeight: 26, fontWeight: '800', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  kicker: { fontSize: 11, lineHeight: 14, fontWeight: '700', letterSpacing: 0.4, textTransform: 'uppercase', color: colors.accentLight },
  title: { marginTop: 5, fontSize: 19, lineHeight: 23, fontWeight: '800', letterSpacing: -0.35, color: colors.textPrimary },
});
