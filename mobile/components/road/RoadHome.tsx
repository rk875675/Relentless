import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  RefreshControl,
  ScrollView,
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
import type { ActiveRoad } from '@/lib/road/types';
import { Skeleton } from '@/components/Skeleton';
import { DoneCard } from './DoneCard';
import { RoadHeader } from './RoadHeader';
import { RoadPushPrompt } from './RoadPushPrompt';
import { FocusDayCard } from './FocusDayCard';
import { TodayCard } from './TodayCard';
import { WeekStrip } from './WeekStrip';
import { roadIndices, TravelRoad, type TravelRoadHandle } from './travel/TravelRoad';
import { weekFor } from './travel/week';

const TAB_ROW_HEIGHT = 56;
const SCROLL_TOP_PAD = 12;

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
  const [refreshing, setRefreshing] = useState(false);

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

  // The travelling Road reports the focused whole day (index into road.days); the card and the week strip follow it.
  const todayIdx = useMemo(() => roadIndices(road).today, [road]);
  const [focus, setFocus] = useState(todayIdx);
  const travelRef = useRef<TravelRoadHandle>(null);
  const focusIdx = Math.max(0, Math.min(focus, road.days.length - 1));
  const focusDay = road.days[focusIdx] ?? road.today;
  const focusIsToday = focusIdx === todayIdx;
  const stripWeek = useMemo(() => weekFor(road, focusDay.date), [road, focusDay.date]);
  const selectDate = useCallback(
    (date: string) => {
      const i = road.days.findIndex((d) => d.date === date);
      if (i >= 0) travelRef.current?.scrollToDay(i);
    },
    [road.days],
  );

  const confirmReset = useCallback(() => {
    Alert.alert('Reset my road?', '[Deletes your road so setup can run again.]', [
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

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await refreshRoad();
    setRefreshing(false);
  }, []);

  const reflection = road.pending_reflection;

  return (
    <View style={styles.screen}>
      <View style={styles.top}>
        <RoadHeader road={road} />
        <View style={styles.week}>
          <WeekStrip week={stripWeek} focusDate={focusDay.date} onSelectDate={selectDate} />
        </View>
      </View>

      <ScrollView
        style={styles.flex}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: TAB_ROW_HEIGHT + insets.bottom + 24 }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={colors.accent} />
        }
      >
        {reflection || road.needs_finish_setup || road.season_complete ? (
          <View style={styles.notices}>
          {reflection ? (
            <TouchableOpacity
              style={styles.notice}
              activeOpacity={0.85}
              onPress={() => router.push(`/road-reflection?meetId=${encodeURIComponent(reflection.id)}` as any)}
              accessibilityRole="button"
            >
              <Text style={styles.noticeText}>{`[How did ${reflection.name ?? 'your meet'} go?]`}</Text>
              <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
            </TouchableOpacity>
          ) : null}
          {road.needs_finish_setup ? (
            <TouchableOpacity
              style={styles.notice}
              activeOpacity={0.85}
              onPress={() => router.push('/road-finish' as any)}
              accessibilityRole="button"
            >
              <Text style={styles.noticeText}>[Finish your road]</Text>
              <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
            </TouchableOpacity>
          ) : null}
          {road.season_complete ? (
            <View style={styles.notice}>
              <Text style={styles.noticeText}>[Season complete]</Text>
              <TouchableOpacity
                onPress={() => router.push('/road-meets' as any)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
              >
                <Text style={styles.noticeAction}>Add a meet</Text>
              </TouchableOpacity>
            </View>
          ) : null}
          </View>
        ) : null}

        <TravelRoad
          ref={travelRef}
          road={road}
          onAddMeet={() => router.push('/road-meets' as any)}
          onFocusDay={setFocus}
        >
          {!focusIsToday ? (
            <FocusDayCard day={focusDay} when={focusIdx > todayIdx ? 'future' : 'past'} meet={road.next_meet} />
          ) : todayDone ? (
            <DoneCard day={road.today} quote={road.quote} onPractice={() => openLesson(true)} />
          ) : (
            <TodayCard day={road.today} onStart={() => openLesson(false)} />
          )}
        </TravelRoad>

        <View style={styles.listSection}>
          {isTester ? (
            <TouchableOpacity style={styles.resetBtn} onPress={confirmReset} accessibilityRole="button">
              <Text style={styles.resetText}>Reset my road (tester)</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </ScrollView>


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
  flex: {
    flex: 1,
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
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
  },
  noticeText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  noticeAction: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.accentLight,
  },
  scrollContent: {
    paddingTop: SCROLL_TOP_PAD,
  },
  notices: {
    paddingHorizontal: 20,
    marginBottom: 12,
  },
  listSection: {
    paddingHorizontal: 20,
    paddingTop: 26,
  },
  resetBtn: {
    alignSelf: 'center',
    marginTop: 28,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  resetText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textMuted,
  },
});
