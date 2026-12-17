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
  const oldPack = road.old_pack;

  useFocusEffect(
    useCallback(() => {
      void refreshRoad();
    }, []),
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await refreshRoad();
    setRefreshing(false);
  }, []);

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

      {road.toolkit.length === 0 ? (
        <Text style={styles.empty}>[Finished lessons show up here.]</Text>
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
  empty: {
    marginTop: spacing.lg,
    fontSize: 14,
    color: colors.textSecondary,
    textAlign: 'center',
  },
});
