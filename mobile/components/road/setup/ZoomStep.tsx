import { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { loadRoadOnboarding } from '@/lib/road/onboarding';
import type { Course, EventGroup, RoadDay } from '@/lib/road/types';
import { colors, spacing } from '@/lib/theme';
import { RoadSceneView } from '../RoadScene';
import { RScoreBadge } from '../RScoreBadge';
import { getSkia } from '../travel/skiaModule';
import { FirstMeetCard, TravelShot } from '../travel/TravelShot';
import { formatMeetDate } from './MeetFormSheet';
import type { PreviewState } from './usePreview';
import { ErrorNote, PrimaryButton, TextLinkButton } from './ui';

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
  /** Onboarding: the badge shows "?" (the score is revealed on the plan screen). */
  hideScore?: boolean;
};

/**
 * The first meet, on the athlete's own course, laid out like Road Home: the scene full width under the progress bar,
 * the meet card docked over its bottom edge, the R Score badge top right. With Skia the road travels from the meet back
 * to Day 1 (TravelShot); without it (or if it fails) the static scene shows the landed state at once.
 */
export function ZoomStep({ preview, onRetry, onContinue, eventGroup, hideScore = false }: Props) {
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const [savedGroup, setSavedGroup] = useState<EventGroup | null | undefined>(undefined);
  const [reduceMotion, setReduceMotion] = useState<boolean | null>(null);
  const [landed, setLanded] = useState(false);
  const [shotFailed, setShotFailed] = useState(false);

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
  const rScore = data?.r_score?.value ?? null;

  const skiaOk = useMemo(() => getSkia() != null, []);
  const known = !!box && !!course && reduceMotion !== null;
  const useShot = known && skiaOk && !shotFailed && !!data && !!meet && (data?.days.length ?? 0) > 0;
  const showStatic = known && !!data && !useShot;

  useEffect(() => {
    if (useShot) setLanded(false);
  }, [useShot]);

  const onAreaLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) setBox((b) => (b && b.w === width && b.h === height ? b : { w: width, h: height }));
  };

  const meetName = meet?.name?.trim() ? meet.name.trim() : 'Your first meet';
  const meetNameInline = meet?.name?.trim() ? meet.name.trim() : 'your first meet';
  // "Sat, Mar 6 · 47 days away", as on Road Home's race card
  const meetDay = meet ? data?.days.find((d) => d.date === meet.date) : undefined;
  const dateLabel = meet ? (meetDay ? `${meetDay.weekday}, ${formatMeetDate(meet.date)}` : formatMeetDate(meet.date)) : '';
  const dateLine = meet && meet.days_until >= 0 ? `${dateLabel} · ${daysAwayText(meet.days_until)}` : dateLabel;

  const continueDisabled = preview.status === 'loading' || (preview.status === 'ready' && useShot && !landed);

  return (
    <View style={styles.root}>
      <View style={styles.area} onLayout={onAreaLayout}>
        {preview.status === 'error' ? (
          <View style={styles.center}>
            <ErrorNote message={preview.error} />
            <TextLinkButton label="Try again" onPress={onRetry} />
          </View>
        ) : null}

        {preview.status === 'loading' && box && course ? (
          <>
            <View style={styles.shell} pointerEvents="none">
              <RoadSceneView course={course} days={NO_DAYS} today={SHELL_DAY} nextMeet={null} mode="preview" width={box.w} />
            </View>
            <View style={styles.center} pointerEvents="none">
              <ActivityIndicator size="small" color={colors.accentLight} />
            </View>
          </>
        ) : null}

        {useShot && data && meet && course && box ? (
          <TravelShot
            days={data.days}
            meet={meet}
            course={course}
            width={box.w}
            reduceMotion={reduceMotion === true}
            meetName={meetName}
            meetNameInline={meetNameInline}
            dateLine={dateLine}
            rScore={rScore}
            hideScore={hideScore}
            onLanded={() => setLanded(true)}
            onFail={() => setShotFailed(true)}
          />
        ) : null}

        {showStatic && data && course && box ? (
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <RoadSceneView course={course} days={data.days} today={day1 ?? SHELL_DAY} nextMeet={meet} mode="preview" width={box.w}>
              <FirstMeetCard phase="landed" day={1} meetName={meetName} meetNameInline={meetNameInline} dateLine={dateLine} />
            </RoadSceneView>
            {hideScore || rScore != null ? (
              <View style={styles.badge}>
                <RScoreBadge value={hideScore ? null : rScore} />
              </View>
            ) : null}
          </View>
        ) : null}
      </View>

      <View style={styles.footer}>
        <PrimaryButton label="Continue" onPress={onContinue} disabled={continueDisabled} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  // Road Home's road area: full width, the scene pinned to the top, a short screen crops the scene's bottom
  area: { flex: 1, marginTop: spacing.sm, overflow: 'hidden', backgroundColor: colors.background },
  shell: { ...StyleSheet.absoluteFillObject, opacity: 0.45 },
  center: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  badge: { position: 'absolute', top: 2, right: 12 },
  footer: { paddingHorizontal: spacing.xl, paddingTop: spacing.sm, paddingBottom: spacing.xl },
});
