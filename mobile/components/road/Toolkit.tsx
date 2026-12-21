import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useFocusEffect } from '@react-navigation/native';
import { useRouter } from 'expo-router';
import { colors, spacing, TAB_BAR_CLEARANCE } from '@/lib/theme';
import { topicColorHex } from '@/lib/road/colors';
import { refreshRoad, useRoadState } from '@/lib/road/state';
import type { ActiveRoad } from '@/lib/road/types';
import { Skeleton } from '@/components/Skeleton';
import { RoadHeader } from './RoadHeader';
import { apiFetch } from '@/lib/api';
import { getCached, setCached } from '@/lib/api-cache';

const PACKS_CACHE_KEY = '/programs?include_active=1';

type ReviewPack = {
  id: string;
  title: string;
  coach_name: string;
  started?: boolean;
  current_day?: number | null;
  total_days?: number | null;
  completed?: boolean;
  review_only?: boolean;
};

function ToolkitSkeleton() {
  return (
    <View style={styles.screen}>
      <View style={styles.content}>
        <Skeleton width="45%" height={28} borderRadius={8} />
        <Skeleton width="100%" height={56} borderRadius={16} style={styles.skeletonGap} />
        <Skeleton width="100%" height={56} borderRadius={16} style={styles.skeletonGap} />
      </View>
    </View>
  );
}

function ToolkitBody({ road }: { road: ActiveRoad }) {
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);
  const [reviewPacks, setReviewPacks] = useState<ReviewPack[]>(() => {
    const cached = getCached<{ items?: ReviewPack[] }>(PACKS_CACHE_KEY);
    return (cached?.items ?? []).filter((pack) => pack.review_only === true);
  });
  const oldPack = road.old_pack;

  const fetchReviewPacks = useCallback(async () => {
    const { data } = await apiFetch<{ items?: ReviewPack[] }>(PACKS_CACHE_KEY);
    if (!data) return;
    setCached(PACKS_CACHE_KEY, data);
    setReviewPacks((data.items ?? []).filter((pack) => pack.review_only === true));
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refreshRoad();
      void fetchReviewPacks();
    }, [fetchReviewPacks]),
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([refreshRoad(), fetchReviewPacks()]);
    setRefreshing(false);
  }, [fetchReviewPacks]);

  const openLesson = useCallback(
    (id: string) => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      router.push({ pathname: '/lesson/[id]', params: { id, road: '1', practice: '1' } } as any);
    },
    [router],
  );

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={colors.accent} />
      }
    >
      <RoadHeader road={road} title="Toolkit" />

      {oldPack ? (
        <TouchableOpacity
          style={[styles.row, styles.packRow]}
          activeOpacity={0.8}
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            router.push(`/pack/${oldPack.program_id}` as any);
          }}
          accessibilityRole="button"
        >
          <Text style={styles.rowTitle} numberOfLines={2}>
            {`Continue ${oldPack.title} · Day ${oldPack.day} of ${oldPack.total}`}
          </Text>
          <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
        </TouchableOpacity>
      ) : null}

      {reviewPacks.length > 0 ? (
        <View style={styles.group}>
          <View style={styles.groupHeader}>
            <Text style={styles.groupTitle}>Lesson Packs</Text>
          </View>
          <View style={styles.card}>
            {reviewPacks.map((pack, index) => {
              const total = pack.total_days ?? 0;
              const progress = pack.completed
                ? 'Completed'
                : pack.started && typeof pack.current_day === 'number' && total
                  ? `Day ${pack.current_day} of ${total}`
                  : total
                    ? `${total} lessons`
                    : pack.coach_name;
              return (
                <TouchableOpacity
                  key={pack.id}
                  style={[styles.row, index > 0 && styles.rowDivider]}
                  activeOpacity={0.8}
                  onPress={() => {
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                    router.push(`/pack/${pack.id}` as any);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={pack.title}
                >
                  <View style={styles.packText}>
                    <Text style={styles.rowTitle} numberOfLines={2}>{pack.title}</Text>
                    <Text style={styles.packMeta} numberOfLines={1}>
                      {`${pack.coach_name} · ${progress}`}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      ) : null}

      {road.toolkit.length === 0 ? (
        <Text style={styles.empty}>Finished lessons show up here.</Text>
      ) : (
        road.toolkit.map((group) => (
          <View key={group.topic} style={styles.group}>
            <View style={styles.groupHeader}>
              <View style={[styles.dot, { backgroundColor: topicColorHex(group.color) }]} />
              <Text style={styles.groupTitle}>{group.topic}</Text>
            </View>
            <View style={styles.card}>
              {group.lessons.map((lesson, index) => (
                <TouchableOpacity
                  key={lesson.id}
                  style={[styles.row, index > 0 && styles.rowDivider]}
                  activeOpacity={0.8}
                  onPress={() => openLesson(lesson.id)}
                  accessibilityRole="button"
                >
                  <Text style={styles.rowTitle} numberOfLines={2}>{lesson.title}</Text>
                  <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
                </TouchableOpacity>
              ))}
            </View>
          </View>
        ))
      )}
    </ScrollView>
  );
}

export default function Toolkit() {
  const { response } = useRoadState();
  const road = response?.state === 'active' ? response.road : null;
  if (!road) return <ToolkitSkeleton />;
  return <ToolkitBody road={road} />;
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 64,
    paddingBottom: TAB_BAR_CLEARANCE,
  },
  skeletonGap: {
    marginTop: 16,
  },
  group: {
    marginTop: spacing.lg,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  groupTitle: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 1.2,
    color: colors.textMuted,
    textTransform: 'uppercase',
  },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingLeft: 16,
    paddingRight: 14,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  packRow: {
    marginTop: spacing.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
  },
  rowTitle: {
    flex: 1,
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  packText: {
    flex: 1,
  },
  packMeta: {
    marginTop: 2,
    fontSize: 13,
    color: colors.textSecondary,
  },
  empty: {
    marginTop: spacing.lg,
    fontSize: 14,
    color: colors.textSecondary,
    textAlign: 'center',
  },
});
