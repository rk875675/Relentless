import { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import StreakSheet from '@/components/StreakSheet';
import { streakFreezeIsAvailable } from '@/lib/streak-freeze';
import { colors } from '@/lib/theme';
import { MEET_GOLD, STREAK_FLAME } from '@/lib/road/colors';
import { useRoadHeaderStats } from '@/lib/road/use-header-stats';
import type { ActiveRoad } from '@/lib/road/types';
import { RScoreRing } from './RScoreRing';

type Props = {
  road: ActiveRoad;
  /** Toolkit passes its screen title; Road Home leaves it off to show the wordmark and R Score ring. */
  title?: string;
};

export function RoadHeader({ road, title }: Props) {
  const router = useRouter();
  const { streak, streakError, totalCompletions } = useRoadHeaderStats();
  const [streakSheetVisible, setStreakSheetVisible] = useState(false);
  const nextMeet = road.next_meet;

  return (
    <View style={styles.header}>
      {title ? (
        <Text style={styles.title} numberOfLines={1}>{title}</Text>
      ) : (
        <Text style={styles.brand} numberOfLines={1}>RELENTLESS</Text>
      )}
      <View style={styles.right}>
        {!title && road.r_score ? <RScoreRing value={road.r_score.value} size="small" /> : null}
        <TouchableOpacity
          style={styles.pill}
          activeOpacity={0.8}
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            router.push('/road-meets' as any);
          }}
          accessibilityRole="button"
          accessibilityLabel={
            nextMeet ? `${nextMeet.days_until} days to your next meet. Meets and races` : 'Add a meet or race'
          }
        >
          <Ionicons name="flag" size={15} color={MEET_GOLD} />
          <Text style={styles.flagText}>{nextMeet ? `${nextMeet.days_until}d` : '+'}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.pill}
          activeOpacity={0.8}
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            setStreakSheetVisible(true);
          }}
          accessibilityRole="button"
          accessibilityLabel="View your streak"
        >
          <Text style={[styles.streakNum, streakError && styles.streakNumMuted]}>
            {streakError && !streak ? '—' : streak?.current_streak ?? 0}
          </Text>
          <Ionicons name="flame" size={16} color={streakError && !streak ? colors.textMuted : STREAK_FLAME} />
        </TouchableOpacity>
      </View>
      <StreakSheet
        visible={streakSheetVisible}
        onClose={() => setStreakSheetVisible(false)}
        currentStreak={streak?.current_streak ?? 0}
        longestStreak={streak?.longest_streak ?? 0}
        totalLessons={totalCompletions}
        recentActiveDates={streak?.recent_active_dates ?? []}
        freezeAvailable={streakFreezeIsAvailable(streak)}
        freezeResetsOn={streak?.streak_freeze_resets_on ?? null}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    height: 40,
  },
  // Same type as today's Home header.
  brand: {
    flexShrink: 1,
    fontSize: 24,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: 3,
  },
  title: {
    flexShrink: 1,
    fontSize: 28,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.4,
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  // Same pill as Home's countdown / streak pills.
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.surface,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: colors.border,
  },
  flagText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.accentLight,
    letterSpacing: 0.5,
  },
  streakNum: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  streakNumMuted: {
    color: colors.textMuted,
  },
});
