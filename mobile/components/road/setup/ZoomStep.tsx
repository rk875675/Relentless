import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Easing,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { monthDayUpper } from '@/lib/road/format';
import { loadRoadOnboarding } from '@/lib/road/onboarding';
import type { Course, EventGroup, RoadDay } from '@/lib/road/types';
import { colors, spacing } from '@/lib/theme';
import { RoadSceneView, getSceneGeometry, type SceneReveal } from '../RoadScene';
import { getSkia } from '../travel/skiaModule';
import { TravelShot } from '../travel/TravelShot';
import type { PreviewState } from './usePreview';
import { ErrorNote, PrimaryButton, TextLinkButton } from './ui';

/** The scene is rendered this many times larger than its final size and the camera scales it down, so it stays sharp. */
const ZOOM = 2.2;
/** Space kept clear above the final scene for the message panel. */
const TOP_RESERVE = 94;
const PANEL_TOP = 12;
const PANEL_H = 80;
/** Part of the scene (viewBox y, from the top) that must be visible at the end: the meet pin, its label and the finish band. */
const VISIBLE_H = 440;
/** Where the meet sits in the card at the start, as a fraction of the card height. */
const MEET_FOCUS_Y = 0.62;
const GOLD = '#ECCB5B';

/** Same mapping as the server (`courseOf` in supabase/functions/road/view.ts). */
function courseOf(group: EventGroup | null): Course {
  if (group === 'cross_country') return 'xc';
  if (group === 'track_distance') return 'track';
  return 'marathon';
}

function daysAwayText(days: number): string {
  if (days <= 0) return 'today';
  if (days === 1) return 'tomorrow';
  return `${days} days away`;
}

const SHELL_DAY: RoadDay = {
  date: '',
  day_number: 1,
  weekday: 'Mon',
  status: 'today_todo',
  kind: 'first',
  lesson: null,
  meet: null,
};
const NO_DAYS: RoadDay[] = [];

type Props = {
  preview: PreviewState;
  onRetry: () => void;
  onContinue: () => void;
  /**
   * The athlete's event group picks the course (cross country, track or marathon scene). The flow should pass
   * `draft.event_group`; when omitted, it is read from the saved onboarding draft.
   */
  eventGroup?: EventGroup | null;
};

const timing = (
  value: Animated.Value,
  toValue: number,
  duration: number,
  easing: (t: number) => number = Easing.out(Easing.cubic),
) => Animated.timing(value, { toValue, duration, easing, useNativeDriver: true });

/** Delays a native animation by `ms` (spring has no `delay` option). */
const at = (ms: number, anim: Animated.CompositeAnimation) => Animated.sequence([Animated.delay(ms), anim]);

/** Opacity + small rise, for the message texts that cross-fade inside the panel. */
function fadeStyle(v: Animated.Value) {
  return {
    opacity: v,
    transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }],
  };
}

/**
 * The first meet, on the athlete's own course. The scene fades in zoomed on the meet, the camera pulls back to the whole
 * road while the stops appear from the top, then Continue fades in.
 */
export function ZoomStep({ preview, onRetry, onContinue, eventGroup }: Props) {
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const [savedGroup, setSavedGroup] = useState<EventGroup | null | undefined>(undefined);
  const [reduceMotion, setReduceMotion] = useState<boolean | null>(null);
  const [done, setDone] = useState(false);

  const v = useRef({
    scene: new Animated.Value(0),
    cam: new Animated.Value(0),
    panel: new Animated.Value(0),
    intro: new Animated.Value(0),
    calib: new Animated.Value(0),
    final: new Animated.Value(0),
    loading: new Animated.Value(0),
    footer: new Animated.Value(0),
    meet: new Animated.Value(0),
    meetLabel: new Animated.Value(0),
    route: new Animated.Value(0),
    today: new Animated.Value(0),
    next1: new Animated.Value(0),
    next2: new Animated.Value(0),
  }).current;

  // Course: from the flow when it passes the group, otherwise from the saved onboarding draft.
  useEffect(() => {
    if (eventGroup !== undefined) return;
    let cancelled = false;
    void loadRoadOnboarding().then((saved) => {
      if (!cancelled) setSavedGroup(saved?.draft.event_group ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [eventGroup]);
  const group = eventGroup !== undefined ? eventGroup : savedGroup;
  const course: Course | null = group === undefined ? null : courseOf(group);

  useEffect(() => {
    let cancelled = false;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((on) => {
        if (!cancelled) setReduceMotion(on);
      })
      .catch(() => {
        if (!cancelled) setReduceMotion(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const data = preview.status === 'ready' ? preview.data : null;
  const day1 = data?.days[0] ?? null;
  const meet = data?.first_meet ?? null;

  // ---- geometry: render at ZOOM x the final size, camera = scale (1 -> 1/ZOOM) + translate -------------------------------
  const geo = useMemo(() => {
    if (!box || !course) return null;
    const g = getSceneGeometry(course);
    const fitW = Math.max(1, Math.min(box.w, ((box.h - TOP_RESERVE) * g.width) / VISIBLE_H));
    const renderW = Math.round(fitW * ZOOM);
    const kr = renderW / g.width;
    const renderH = Math.round(g.height * kr);
    const endScale = fitW / renderW;
    // Start: the meet body centred horizontally, MEET_FOCUS_Y down the card.
    const dx = g.meet.x * kr - renderW / 2;
    const dy = (g.meet.y - g.meet.pinW * 0.6) * kr - renderH / 2;
    const startTy = box.h * MEET_FOCUS_Y - box.h / 2 - dy;
    // End: whole scene, top edge just under the message panel.
    const endTy = TOP_RESERVE + (renderH * endScale) / 2 - box.h / 2;
    return {
      renderW,
      renderH,
      left: (box.w - renderW) / 2,
      top: (box.h - renderH) / 2,
      endScale,
      startTx: -dx,
      startTy,
      endTy,
    };
  }, [box, course]);

  const cameraStyle = useMemo(() => {
    if (!geo) return null;
    const range = { inputRange: [0, 1] };
    return {
      transform: [
        { translateX: v.cam.interpolate({ ...range, outputRange: [geo.startTx, 0] }) },
        { translateY: v.cam.interpolate({ ...range, outputRange: [geo.startTy, geo.endTy] }) },
        { scale: v.cam.interpolate({ ...range, outputRange: [1, geo.endScale] }) },
      ],
    };
  }, [geo, v]);

  const reveal = useMemo<SceneReveal>(() => {
    const clampOpacity = (a: Animated.Value, upTo: number) =>
      a.interpolate({ inputRange: [0, upTo], outputRange: [0, 1], extrapolate: 'clamp' });
    // Stops drop ~12 pt on screen; the scene is ZOOM x larger when drawn, so the drop is in rendered pixels.
    const drop = (a: Animated.Value, px: number) => a.interpolate({ inputRange: [0, 1], outputRange: [-px, 0] });
    return {
      // Spring p overshoots 1 a little: the pin drops past its spot and settles back.
      meet: { opacity: clampOpacity(v.meet, 0.3), translateY: drop(v.meet, 44) },
      meetLabel: { opacity: v.meetLabel, translateY: drop(v.meetLabel, 8 * ZOOM) },
      route: { opacity: v.route },
      today: { opacity: v.today, translateY: drop(v.today, 12 * ZOOM) },
      next1: { opacity: v.next1, translateY: drop(v.next1, 12 * ZOOM) },
      next2: { opacity: v.next2, translateY: drop(v.next2, 12 * ZOOM) },
    };
  }, [v]);

  // ---- shell while loading ---------------------------------------------------------------------------------------
  useEffect(() => {
    if (preview.status === 'loading') {
      v.footer.setValue(0);
      v.loading.setValue(0);
      timing(v.loading, 1, 500).start();
      timing(v.scene, 0.5, 600).start();
    } else if (preview.status === 'error') {
      v.loading.setValue(0);
      v.scene.setValue(0);
      v.footer.setValue(1);
    } else {
      timing(v.loading, 0, 200).start();
    }
  }, [preview.status, v]);

  // ---- the reveal, once the data, the layout and the motion setting are known -----------------------------------------
  // With Skia available the reveal is the travelling-road shot (TravelShot); otherwise (or if it fails) the static reveal below.
  const [shotFailed, setShotFailed] = useState(false);
  const skiaOk = useMemo(() => getSkia() != null, []);
  const useShot = skiaOk && !shotFailed && !!data && !!meet && !!course && reduceMotion !== null && !!box && (data?.days.length ?? 0) > 0;
  useEffect(() => {
    if (!useShot) return;
    setDone(false);
    v.footer.setValue(0);
  }, [useShot, v]);
  const onShotLanded = () => {
    setDone(true);
    timing(v.footer, 1, 450).start();
  };

  const canPlay = !!data && !!geo && reduceMotion !== null && !useShot;
  useEffect(() => {
    if (!canPlay) return;
    setDone(false);

    const showEnd = () => {
      v.scene.setValue(1);
      v.cam.setValue(1);
      v.panel.setValue(1);
      v.intro.setValue(0);
      v.calib.setValue(0);
      v.final.setValue(1);
      v.meet.setValue(1);
      v.meetLabel.setValue(1);
      v.route.setValue(1);
      v.today.setValue(1);
      v.next1.setValue(1);
      v.next2.setValue(1);
      v.footer.setValue(1);
    };

    if (reduceMotion || !meet || !day1) {
      showEnd();
      setDone(true);
      return;
    }

    v.cam.setValue(0);
    v.panel.setValue(0);
    v.intro.setValue(0);
    v.calib.setValue(0);
    v.final.setValue(0);
    v.meet.setValue(0);
    v.meetLabel.setValue(0);
    v.route.setValue(0);
    v.today.setValue(0);
    v.next1.setValue(0);
    v.next2.setValue(0);
    v.footer.setValue(0);

    const inOut = Easing.bezier(0.65, 0, 0.35, 1);
    const run = Animated.parallel([
      // 1. the scene fades in, already zoomed on the meet; the pin drops in and settles; the first-meet message
      timing(v.scene, 1, 500),
      at(250, timing(v.panel, 1, 350)),
      at(300, timing(v.intro, 1, 400)),
      at(450, Animated.spring(v.meet, { toValue: 1, friction: 7, tension: 70, useNativeDriver: true })),
      // 2. "calibrating": the camera pulls back while the stops appear from the top
      at(1900, timing(v.intro, 0, 250, Easing.in(Easing.cubic))),
      at(2050, timing(v.calib, 1, 300)),
      at(2100, timing(v.cam, 1, 1900, inOut)),
      at(2650, timing(v.today, 1, 480)),
      at(3050, timing(v.next1, 1, 480)),
      at(3450, timing(v.next2, 1, 480)),
      at(3800, timing(v.route, 1, 500)),
      at(3850, timing(v.meetLabel, 1, 450)),
      // 3. the road is set: message, then Continue
      at(4100, timing(v.calib, 0, 250, Easing.in(Easing.cubic))),
      at(4350, timing(v.final, 1, 400)),
      at(4400, timing(v.footer, 1, 450)),
    ]);
    run.start();
    const enable = setTimeout(() => setDone(true), 4400);

    return () => {
      clearTimeout(enable);
      run.stop();
    };
  }, [canPlay, reduceMotion, meet, day1, v]);

  const onCardLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) setBox((b) => (b && b.w === width && b.h === height ? b : { w: width, h: height }));
  };

  const meetName = meet?.name?.trim() ? meet.name.trim() : 'Your first meet';
  const meetNameInline = meet?.name?.trim() ? meet.name.trim() : 'your first meet';
  const dateLine = meet
    ? `${monthDayUpper(meet.date)}${meet.days_until >= 0 ? `  ·  ${daysAwayText(meet.days_until)}` : ''}`
    : '';

  const sceneDay = day1 ?? SHELL_DAY;

  return (
    <View style={styles.root}>
      <View style={styles.card} onLayout={onCardLayout}>
        {preview.status === 'error' ? (
          <View style={styles.center}>
            <ErrorNote message={preview.error} />
            <TextLinkButton label="Try again" onPress={onRetry} />
          </View>
        ) : (
          <>
            {useShot && data && meet && course && box ? (
              <TravelShot
                days={data.days}
                meet={meet}
                course={course}
                box={box}
                reduceMotion={reduceMotion === true}
                meetName={meetName}
                dateLine={dateLine}
                onLanded={onShotLanded}
                onFail={() => setShotFailed(true)}
              />
            ) : null}
            {!useShot && geo && cameraStyle && course ? (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.sceneWrap,
                  { left: geo.left, top: geo.top, width: geo.renderW, height: geo.renderH, opacity: v.scene },
                  cameraStyle,
                ]}
              >
                <RoadSceneView
                  course={course}
                  days={data?.days ?? NO_DAYS}
                  today={sceneDay}
                  nextMeet={meet}
                  mode="preview"
                  width={geo.renderW}
                  textScale={ZOOM}
                  reveal={reveal}
                />
              </Animated.View>
            ) : null}

            <View style={[styles.panelHost, useShot && styles.hidden]} pointerEvents="none">
              <Animated.View style={[styles.panel, { opacity: v.panel }]}>
                <Animated.View style={[styles.panelText, fadeStyle(v.intro)]}>
                  <Text style={styles.eyebrow}>This is your first meet</Text>
                  <Text style={styles.meetName} numberOfLines={1}>
                    {meetName}
                  </Text>
                  <Text style={styles.meetDate} numberOfLines={1}>
                    {dateLine}
                  </Text>
                </Animated.View>
                <Animated.View style={[styles.panelText, fadeStyle(v.calib)]}>
                  <Text style={styles.status}>Calibrating your road…</Text>
                </Animated.View>
                <Animated.View style={[styles.panelText, fadeStyle(v.final)]}>
                  <Text style={styles.status} numberOfLines={2}>
                    {`Your road to ${meetNameInline} is set`}
                  </Text>
                </Animated.View>
              </Animated.View>
              <Animated.View style={[styles.loadingPill, { opacity: v.loading }]}>
                <ActivityIndicator size="small" color={colors.accentLight} />
              </Animated.View>
            </View>
          </>
        )}
      </View>
      <Animated.View
        style={[
          styles.footer,
          {
            opacity: v.footer,
            transform: [{ translateY: v.footer.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }],
          },
        ]}
      >
        <PrimaryButton
          label="Continue"
          onPress={onContinue}
          disabled={preview.status === 'loading' || (preview.status === 'ready' && !done)}
        />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: spacing.xl },
  card: {
    flex: 1,
    marginTop: spacing.md,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
    overflow: 'hidden',
  },
  hidden: { display: 'none' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  sceneWrap: { position: 'absolute' },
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
  meetName: { fontSize: 21, lineHeight: 27, fontWeight: '800', color: colors.white, textAlign: 'center' },
  meetDate: { fontSize: 13, lineHeight: 17, fontWeight: '600', letterSpacing: 0.3, color: colors.textSecondary },
  status: { fontSize: 18, lineHeight: 24, fontWeight: '800', color: colors.white, textAlign: 'center' },
  loadingPill: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: { paddingTop: spacing.sm, paddingBottom: spacing.xl },
});
