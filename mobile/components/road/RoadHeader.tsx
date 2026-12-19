import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import StreakSheet from '@/components/StreakSheet';
import { streakFreezeIsAvailable } from '@/lib/streak-freeze';
import { colors } from '@/lib/theme';
import { MEET_GOLD, STREAK_FLAME } from '@/lib/road/colors';
import { useRoadHeaderStats } from '@/lib/road/use-header-stats';
import type { ActiveRoad } from '@/lib/road/types';
type Props = {
  road: ActiveRoad;
  /** Toolkit passes its screen title; Road Home leaves it off to show the wordmark. */
  title?: string;
  /** Road Home: true while the focused day isn't today. Shows a quiet "Today" control between the wordmark and the pills. */
  showBackToToday?: boolean;
  onBackToToday?: () => void;
};

const BACK_H = 28;
const BACK_SLOT_GAP = 8;
/** Free width needed for the labelled pill (icon + "Today"); below it the control collapses to an icon-only circle. */
const BACK_LABEL_MIN_W = 76;

export function RoadHeader({ road, title, showBackToToday = false, onBackToToday }: Props) {
  const router = useRouter();
  const { streak, streakError, totalCompletions } = useRoadHeaderStats();
  const [streakSheetVisible, setStreakSheetVisible] = useState(false);
  const nextMeet = road.next_meet;

  // The control lives in an absolutely-positioned slot between the left title and the right pills, so it never shifts either.
  const [leftW, setLeftW] = useState(0);
  const [rightW, setRightW] = useState(0);
  const [headerW, setHeaderW] = useState(0);
  const slotW = Math.max(0, headerW - leftW - rightW - BACK_SLOT_GAP * 2);
  const showLabel = slotW >= BACK_LABEL_MIN_W;
  const [backMounted, setBackMounted] = useState(showBackToToday);
  const backAnim = useRef(new Animated.Value(showBackToToday ? 1 : 0)).current;
  useEffect(() => {
    if (showBackToToday) setBackMounted(true);
    Animated.timing(backAnim, {
      toValue: showBackToToday ? 1 : 0,
      duration: 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished && !showBackToToday) setBackMounted(false);
    });
  }, [showBackToToday, backAnim]);
  const backScale = backAnim.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] });

  return (
    <View style={styles.header} onLayout={(e) => setHeaderW(e.nativeEvent.layout.width)}>
      {title ? (
        <Text style={styles.title} numberOfLines={1} onLayout={(e) => setLeftW(e.nativeEvent.layout.width)}>{title}</Text>
      ) : (
        <Text style={styles.brand} numberOfLines={1} onLayout={(e) => setLeftW(e.nativeEvent.layout.width)}>RELENTLESS</Text>
      )}
      {backMounted && onBackToToday ? (
        <View
          pointerEvents="box-none"
          style={[styles.backSlot, { left: leftW + BACK_SLOT_GAP, right: rightW + BACK_SLOT_GAP }]}
        >
          <Animated.View style={{ opacity: backAnim, transform: [{ scale: backScale }] }}>
            <TouchableOpacity
              style={[styles.backBtn, !showLabel && styles.backBtnIcon]}
              activeOpacity={0.7}
              disabled={!showBackToToday}
              onPress={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                onBackToToday();
              }}
              accessibilityRole="button"
              accessibilityLabel="Back to today"
              hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
            >
              <Ionicons name="arrow-undo" size={14} color={colors.textSecondary} />
              {showLabel ? <Text style={styles.backText}>Today</Text> : null}
            </TouchableOpacity>
          </Animated.View>
        </View>
      ) : null}
      <View style={styles.right} onLayout={(e) => setRightW(e.nativeEvent.layout.width)}>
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
  backSlot: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backBtn: {
    height: BACK_H,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 11,
    borderRadius: BACK_H / 2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  backBtnIcon: {
    width: BACK_H,
    paddingHorizontal: 0,
  },
  backText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
    letterSpacing: 0.2,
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
