import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useFocusEffect } from '@react-navigation/native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/lib/auth-context';
import { bustCache } from '@/lib/api-cache';
import { colors } from '@/lib/theme';
import { writeRoadWidget } from '@/lib/widget-snapshot';
import { devResetRoad } from '@/lib/road/api';
import { refreshRoad, useRoadState } from '@/lib/road/state';
import { useRoadHeaderStats } from '@/lib/road/use-header-stats';
import type { ActiveRoad, Course } from '@/lib/road/types';
import { Skeleton } from '@/components/Skeleton';
import { DoneCard } from './DoneCard';
import { RoadHeader } from './RoadHeader';
import { RoadPushPrompt } from './RoadPushPrompt';
import { RScoreBadge } from './RScoreBadge';
import { FocusDayCard } from './FocusDayCard';
import { TodayCard } from './TodayCard';
import { WeekStrip } from './WeekStrip';
import { roadIndices, TravelRoad, type TravelRoadHandle } from './travel/TravelRoad';
import { weekFor } from './travel/week';

const TAB_ROW_HEIGHT = 56;
/** The compact notice banner at the top of the road area. */
const BANNER_H = 40;
const BANNER_GAP = 8;
/** The road area starts this far below the week strip (its marginTop). */
const ROAD_AREA_GAP = 8;
/** R Score badge: ~10 pt below the week strip, 12 pt from the right edge. */
const BADGE_BELOW_STRIP = 10;
const BADGE_RIGHT = 12;

const TESTER_COURSES: Course[] = ['track', 'marathon', 'xc'];
const COURSE_LABEL: Record<Course, string> = {
  track: 'Track',
  marathon: 'Marathon',
  xc: 'XC',
};
function RoadHomeSkeleton() {
  return (
    <View style={styles.screen}>
      <View style={styles.top}>
        <Skeleton width="60%" height={28} borderRadius={8} />
        <Skeleton width="100%" height={62} borderRadius={14} style={styles.skeletonGap} />
        <Skeleton width="100%" height={150} borderRadius={18} style={styles.skeletonGap} />
      </View>
    </View>
  );
}

function RoadHomeBody({ road, isTester }: { road: ActiveRoad; isTester: boolean }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session, hasPremiumAccess, isOptimisticGrant } = useAuth();
  const userId = session?.user?.id ?? null;
  const { totalCompletions, streak } = useRoadHeaderStats();
  useFocusEffect(
    useCallback(() => {
      void refreshRoad();
    }, []),
  );

  const todayDate = road.today.date;

  // Home-screen widget snapshot. Mirrors LegacyHome: written when the data changes, never with an
  // unknown streak (so a failed fetch can't overwrite a good value with 0). Skipped while lapsed so
  // the lapsed snapshot written by the root layout stays in place.
  const widgetLapsed = !hasPremiumAccess && !isOptimisticGrant;
  const widgetStreak = streak ? streak.current_streak : null;
  const widgetLessonTitle = road.today.lesson?.title ?? '';
  const widgetDone = road.today.status === 'today_done';
  const meet = road.next_meet;
  const widgetMeetDays = meet ? meet.days_until : null;
  const widgetMeetName = meet ? meet.name : null;
  const widgetMeetKind = meet ? meet.kind : null;
  const rValue = road.r_score ? road.r_score.value : null;
  const rMind = road.r_score ? road.r_score.mindfulness : 0;
  const rAccept = road.r_score ? road.r_score.acceptance : 0;
  const rCommit = road.r_score ? road.r_score.commitment : 0;
  const widgetRoadDay = road.day_number;
  useEffect(() => {
    if (widgetLapsed || widgetStreak == null) return;
    writeRoadWidget({
      roadDay: widgetRoadDay,
      lessonTitle: widgetLessonTitle,
      todayDone: widgetDone,
      streak: widgetStreak,
      rScore:
        rValue == null
          ? null
          : { value: rValue, mindfulness: rMind, acceptance: rAccept, commitment: rCommit },
      nextMeet:
        widgetMeetDays != null && widgetMeetKind != null
          ? { days: widgetMeetDays, name: widgetMeetName, kind: widgetMeetKind }
          : null,
    });
  }, [
    widgetLapsed,
    widgetStreak,
    widgetRoadDay,
    widgetLessonTitle,
    widgetDone,
    widgetMeetDays,
    widgetMeetName,
    widgetMeetKind,
    rValue,
    rMind,
    rAccept,
    rCommit,
    todayDate,
  ]);

  const openLesson = useCallback(
    (practice: boolean) => {
      const id = road.today.lesson?.id;
      if (!id) return;
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      bustCache('/lessons/next', '/progress', '/streak');
      router.push({
        pathname: '/lesson/[id]',
        params: practice ? { id, road: '1', practice: '1' } : { id, road: '1' },
      } as any);
    },
    [road.today.lesson?.id, router],
  );

  const todayDone = road.today.status === 'today_done';

  // Tester-only local course switcher (cycles Track / Marathon / XC instantly without mutating DB).
  const [courseOverride, setCourseOverride] = useState<Course | null>(null);
  const activeCourse: Course = isTester && courseOverride ? courseOverride : road.course;
  const displayRoad = useMemo(
    () => (activeCourse === road.course ? road : { ...road, course: activeCourse }),
    [road, activeCourse],
  );
  const cycleCourse = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {});
    setCourseOverride((cur) => {
      const current = cur ?? road.course;
      const idx = TESTER_COURSES.indexOf(current);
      return TESTER_COURSES[(idx + 1) % TESTER_COURSES.length];
    });
  }, [road.course]);

  // The travelling Road reports the focused whole day (index into road.days); the card and the week strip follow it.
  const todayIdx = useMemo(() => roadIndices(road).today, [road]);
  const [focus, setFocus] = useState(todayIdx);
  const travelRef = useRef<TravelRoadHandle>(null);
  const focusIdx = Math.max(0, Math.min(focus, road.days.length - 1));
  const focusDay = road.days[focusIdx] ?? road.today;
  const focusIsToday = focusIdx === todayIdx;
  const [cardH, setCardH] = useState(0);
  const stripWeek = useMemo(() => weekFor(road, focusDay.date), [road, focusDay.date]);
  const selectDate = useCallback(
    (date: string) => {
      const i = road.days.findIndex((d) => d.date === date);
      if (i >= 0) travelRef.current?.travelTo(i);
    },
    [road.days],
  );

  const confirmReset = useCallback(() => {
    Alert.alert('Reset my road?', 'Deletes your road so setup can run again.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reset',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await devResetRoad();
              await refreshRoad({ fresh: true });
            } catch (err) {
              Alert.alert('Could not reset', err instanceof Error ? err.message : 'Please try again.');
            }
          })();
        },
      },
    ]);
  }, []);

  // One compact banner, the most important notice first: pending reflection, then finish setup, then season complete.
  const reflection = road.pending_reflection;
  const banner = reflection
    ? {
        text: `How did ${reflection.name ?? 'your meet'} go?`,
        action: undefined as string | undefined,
        onPress: () => router.push(`/road-reflection?meetId=${encodeURIComponent(reflection.id)}` as any),
      }
    : road.needs_finish_setup
      ? { text: 'Finish your road', action: undefined, onPress: () => router.push('/road-finish' as any) }
      : road.season_complete
        ? { text: 'Season complete', action: 'Add a meet', onPress: () => router.push('/road-meets' as any) }
        : null;

  return (
    <View style={styles.screen}>
      <View style={styles.top}>
        <RoadHeader road={road} />
        {isTester ? (
          // Tester-only reset: hold the RELENTLESS wordmark for ~1 s (RoadHeader is untouched; this sits over the wordmark).
          <Pressable
            style={styles.wordmarkHold}
            delayLongPress={1000}
            onLongPress={confirmReset}
            accessibilityLabel="RELENTLESS. Press and hold to reset your road (tester)"
          />
        ) : null}
        <View style={styles.week}>
          <WeekStrip week={stripWeek} focusDate={focusDay.date} onSelectDate={selectDate} />
        </View>
      </View>

      {/* the whole rest of the screen is the road: fixed, no scrolling, no bounce */}
      <View style={[styles.roadArea, { paddingBottom: TAB_ROW_HEIGHT + insets.bottom + 8 }]}>
        <TravelRoad
          ref={travelRef}
          road={displayRoad}
          onAddMeet={() => router.push('/road-meets' as any)}
          onFocusDay={setFocus}
          topInset={banner ? BANNER_H + BANNER_GAP : 0}
          occludedBottom={cardH}
        >
          <View onLayout={(e) => setCardH(Math.round(e.nativeEvent.layout.height))}>
            {!focusIsToday ? (
              <FocusDayCard
                day={focusDay}
                when={focusIdx > todayIdx ? 'future' : 'past'}
                onBackToToday={() => travelRef.current?.travelTo(todayIdx)}
              />
            ) : todayDone ? (
              <DoneCard day={road.today} quote={road.quote} onPractice={() => openLesson(true)} />
            ) : (
              <TodayCard day={road.today} onStart={() => openLesson(false)} />
            )}
          </View>
        </TravelRoad>
        {isTester ? (
          <Pressable
            onPress={cycleCourse}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Switch course mode, currently ${COURSE_LABEL[activeCourse]}`}
            style={({ pressed }) => [
              styles.courseSwitch,
              { top: BADGE_BELOW_STRIP - ROAD_AREA_GAP + (banner ? BANNER_H + BANNER_GAP : 0) },
              pressed && styles.courseSwitchPressed,
            ]}
          >
            <Ionicons name="swap-horizontal" size={12} color={colors.textSecondary} />
            <Text style={styles.courseSwitchText}>{COURSE_LABEL[activeCourse]}</Text>
          </Pressable>
        ) : null}
        {road.r_score ? (
          <View
            pointerEvents="box-none"
            style={[
              styles.badge,
              { top: BADGE_BELOW_STRIP - ROAD_AREA_GAP + (banner ? BANNER_H + BANNER_GAP : 0) },
            ]}
          >
            <RScoreBadge value={road.r_score.value} />
          </View>
        ) : null}
        {banner ? (
          <TouchableOpacity
            style={styles.banner}
            activeOpacity={0.85}
            onPress={banner.onPress}
            accessibilityRole="button"
          >
            <Text style={styles.bannerText} numberOfLines={1}>{banner.text}</Text>
            {banner.action ? (
              <Text style={styles.bannerAction}>{banner.action}</Text>
            ) : (
              <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
            )}
          </TouchableOpacity>
        ) : null}
      </View>

      <RoadPushPrompt userId={userId} totalCompletions={totalCompletions} />
    </View>
  );
}

export default function RoadHome() {
  const { response } = useRoadState();
  const road = response?.state === 'active' ? response.road : null;
  if (!road) return <RoadHomeSkeleton />;
  return <RoadHomeBody road={road} isTester={response?.is_tester === true} />;
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  top: {
    paddingHorizontal: 20,
    paddingTop: 64,
  },
  week: {
    marginTop: 12,
  },
  skeletonGap: {
    marginTop: 16,
  },
  roadArea: {
    flex: 1,
    marginTop: 8,
  },
  badge: {
    position: 'absolute',
    right: BADGE_RIGHT,
    zIndex: 20,
    elevation: 20,
  },
  courseSwitch: {
    position: 'absolute',
    left: BADGE_RIGHT,
    zIndex: 20,
    elevation: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(24, 24, 28, 0.86)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  courseSwitchPressed: {
    opacity: 0.72,
  },
  courseSwitchText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary,
    letterSpacing: 0.2,
  },
  wordmarkHold: {
    position: 'absolute',
    left: 20,
    top: 64,
    width: 150,
    height: 40,
  },
  banner: {
    position: 'absolute',
    top: 0,
    left: 20,
    right: 20,
    height: BANNER_H,
    zIndex: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
  },
  bannerText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  bannerAction: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.accentLight,
  },
});

