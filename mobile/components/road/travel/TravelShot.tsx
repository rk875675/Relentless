// The onboarding showcase as one "high speed movie camera" shot on the travelling road (used by ZoomStep when Skia is
// available): hold on the finish, then fly up the whole path to Day 1 with every lesson stop streaming past the focus
// spot, and land on today's play pin. The focus day is driven by requestAnimationFrame inside <ShotRoad>, so only the
// travel road re-renders per frame; the message panel and the day counter change a handful of times in total.
//
// Timeline (ms):
//   0 .. 350        scene fades in on the finish (meet pin + finish band at the focus spot)
//   0 .. HOLD       hold on the finish, "[This is your first meet]" with the meet name and date
//   HOLD .. +T      the shot: focus meet day -> Day 1, ease-in-out cubic (fast in, fast cruise, ease out), T = 1400 + 100 ms per day, clamped to 2200..4000
//   +T              landed on Day 1, "[Day 1 starts today]" + "[Your road to {meet} is set]", then Continue (via onLanded)
// Reduce motion: no shot, the landed state is shown at once.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { colors } from '@/lib/theme';
import type { Course, Meet, RoadDay } from '@/lib/road/types';
import { TravelRoad, type TravelRoadData } from './TravelRoad';

import { SHOT_HOLD_MS, shotCamera, shotDurationMs, shotFocus, shotTotalMs } from './shotTiming';

const FADE_IN_MS = 350;
/** Space kept clear above the scene for the message panel (same as ZoomStep). */
const TOP_RESERVE = 94;
const PANEL_TOP = 12;
const PANEL_H = 80;
/** Part of the scene (viewBox y from the top) that must be visible: the focus spot plus the stops streaming past it. */
const VISIBLE_H = 500;
const GOLD = '#ECCB5B';

type Phase = 'hold' | 'travel' | 'landed';

type Props = {
  days: RoadDay[];
  meet: Meet;
  course: Course;
  /** The card the shot lives in. */
  box: { w: number; h: number };
  reduceMotion: boolean;
  meetName: string;
  dateLine: string;
  /** Called once the camera has landed on Day 1 (Continue fades in). */
  onLanded: () => void;
  /** Called if Skia drawing throws: the caller shows its static reveal instead. */
  onFail: () => void;
};

export function TravelShot({ days, meet, course, box, reduceMotion, meetName, dateLine, onLanded, onFail }: Props) {
  // the preview's days shaped like a road: Day 1 is today, everything after it is still to come
  const road = useMemo<TravelRoadData | null>(() => {
    if (!days.length) return null;
    const shaped = days.map((d, i) => ({ ...d, status: i === 0 ? ('today_todo' as const) : d.status === 'today_todo' ? ('upcoming' as const) : d.status }));
    const found = shaped.findIndex((d) => d.date === meet.date);
    const next = found >= 0 ? meet : { ...meet, date: shaped[shaped.length - 1].date };
    return { course, days: shaped, today: shaped[0], next_meet: next };
  }, [days, meet, course]);
  const meetIdx = road ? Math.max(0, road.days.findIndex((d) => d.date === road.next_meet?.date)) : 0;

  const [phase, setPhase] = useState<Phase>(reduceMotion ? 'landed' : 'hold');
  const [day, setDay] = useState(meetIdx + 1);
  const v = useRef({
    scene: new Animated.Value(reduceMotion ? 1 : 0),
    intro: new Animated.Value(reduceMotion ? 0 : 1),
    travel: new Animated.Value(0),
    final: new Animated.Value(reduceMotion ? 1 : 0),
  }).current;
  const landedRef = useRef(onLanded);
  landedRef.current = onLanded;

  useEffect(() => {
    if (!reduceMotion) Animated.timing(v.scene, { toValue: 1, duration: FADE_IN_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [reduceMotion, v]);

  // panel texts cross-fade on phase changes only
  useEffect(() => {
    const t = (a: Animated.Value, to: number, ms: number) =>
      Animated.timing(a, { toValue: to, duration: ms, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    if (phase === 'travel') Animated.parallel([t(v.intro, 0, 160), t(v.travel, 1, 220)]).start();
    if (phase === 'landed') {
      Animated.parallel([t(v.intro, 0, 160), t(v.travel, 0, 160), t(v.final, 1, 380)]).start();
      landedRef.current();
    }
  }, [phase, v]);

  const geo = useMemo(() => {
    const fitW = Math.max(1, Math.min(box.w, (((box.h - TOP_RESERVE) * 393) / VISIBLE_H)));
    const w = Math.round(fitW);
    return { w, h: Math.round((574 / 393) * w), left: Math.round((box.w - w) / 2) };
  }, [box]);

  if (!road) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Animated.View style={{ position: 'absolute', left: geo.left, top: TOP_RESERVE, width: geo.w, height: geo.h, opacity: v.scene }}>
        <ShotRoad road={road} meetIdx={meetIdx} width={geo.w} height={geo.h} reduceMotion={reduceMotion} onPhase={setPhase} onDay={setDay} onFail={onFail} />
      </Animated.View>

      <View style={styles.panelHost}>
        <View style={styles.panel}>
          <Animated.View style={[styles.panelText, fade(v.intro)]}>
            <Text style={styles.eyebrow}>[This is your first meet]</Text>
            <Text style={styles.meetName} numberOfLines={1}>{meetName}</Text>
            <Text style={styles.meetDate} numberOfLines={1}>{dateLine}</Text>
          </Animated.View>
          <Animated.View style={[styles.panelText, fade(v.travel)]}>
            <Text style={styles.calib}>[Calibrating your road…]</Text>
            <DayCounter day={day} />
          </Animated.View>
          <Animated.View style={[styles.panelText, fade(v.final)]}>
            <Text style={styles.eyebrowAccent}>[Day 1 starts today]</Text>
            <Text style={styles.status} numberOfLines={2}>{`[Your road to ${meetName} is set]`}</Text>
          </Animated.View>
        </View>
      </View>
    </View>
  );
}

function fade(a: Animated.Value) {
  return { opacity: a, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }] };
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
  height,
  reduceMotion,
  onPhase,
  onDay,
  onFail,
}: {
  road: TravelRoadData;
  meetIdx: number;
  width: number;
  height: number;
  reduceMotion: boolean;
  onPhase: (p: Phase) => void;
  onDay: (day: number) => void;
  onFail: () => void;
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
    let phase: Phase = 'hold';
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

  const f = shotFocus(meetIdx, t);
  // cinematic push: a slow creep during the hold, then in with the flight; scale <= 1 (rendered at full size, never scaled up)
  const cam = reduceMotion ? { scale: 1, drift: 0 } : shotCamera(meetIdx, t);
  const push = cam.scale;
  const drift = cam.drift;
  return (
    <View
      style={{
        width,
        height,
        transformOrigin: `${width / 2}px ${(162 / 574) * height}px`,
        transform: [{ translateY: drift }, { scale: push }],
      }}
    >
      <TravelRoad road={road} focus={f} interactive={false} width={width} onError={onFail} />
    </View>
  );
}

const styles = StyleSheet.create({
  panelHost: { position: 'absolute', top: PANEL_TOP, left: 14, right: 14, height: PANEL_H },
  panel: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 16,
    backgroundColor: 'rgba(22, 22, 24, 0.82)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  panelText: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    gap: 2,
  },
  eyebrow: { fontSize: 12.5, lineHeight: 16, fontWeight: '700', letterSpacing: 0.4, color: GOLD },
  eyebrowAccent: { fontSize: 12.5, lineHeight: 16, fontWeight: '700', letterSpacing: 0.4, color: colors.accentLight },
  meetName: { fontSize: 21, lineHeight: 27, fontWeight: '800', color: colors.white, textAlign: 'center' },
  meetDate: { fontSize: 13, lineHeight: 17, fontWeight: '600', letterSpacing: 0.3, color: colors.textSecondary },
  calib: { fontSize: 12.5, lineHeight: 16, fontWeight: '700', letterSpacing: 0.4, color: colors.textSecondary },
  counter: { fontSize: 26, lineHeight: 32, fontWeight: '800', color: colors.white, fontVariant: ['tabular-nums'] },
  status: { fontSize: 18, lineHeight: 24, fontWeight: '800', color: colors.white, textAlign: 'center' },
});
