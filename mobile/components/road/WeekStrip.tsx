import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '@/lib/theme';
import { dayOfMonth } from '@/lib/road/format';
import type { WeekDay } from '@/lib/road/types';

type Props = {
  week: WeekDay[];
  /**
   * The day the road is focused on (travelling Road). When set it gets the filled highlight and today, if it is
   * elsewhere, keeps an outline. Without it the strip shows today as before.
   */
  focusDate?: string;
  /** Tap a day to travel to it. */
  onSelectDate?: (date: string) => void;
};

/** Mon-Sun of the current week. Done = small dot, today = filled purple, today done = check. */
export function WeekStrip({ week, focusDate, onSelectDate }: Props) {
  return (
    <View style={styles.row}>
      {week.map((day) => {
        const isTodayTodo = day.status === 'today_todo';
        const isTodayDone = day.status === 'today_done';
        const dim = day.status === 'missed' || day.status === 'before_start';
        const tracking = focusDate != null;
        const focused = tracking && day.date === focusDate;
        // filled purple: today (travelling off), or the focused day
        const filled = tracking ? focused && !isTodayDone : isTodayTodo;
        const doneBox = isTodayDone && (!tracking || focused);
        const outline = tracking && !focused && (isTodayTodo || isTodayDone);
        const content = (
          <View
            style={[
              styles.day,
              filled && styles.dayToday,
              doneBox && styles.dayTodayDone,
              outline && (isTodayDone ? styles.dayOutlineDone : styles.dayOutline),
              dim && !focused && styles.dim,
            ]}
          >
            <Text style={[styles.label, filled && styles.onAccent]}>{day.weekday}</Text>
            <Text style={[styles.num, isTodayDone && styles.numDone, filled && styles.onAccent]}>
              {dayOfMonth(day.date) ?? ''}
            </Text>
            <View style={styles.mark}>
              {day.status === 'done' ? <View style={styles.dot} /> : null}
              {isTodayDone ? <Ionicons name="checkmark" size={12} color={colors.textPrimary} /> : null}
            </View>
          </View>
        );
        if (!onSelectDate) return <View key={day.date} style={styles.cell}>{content}</View>;
        return (
          <Pressable
            key={day.date}
            style={({ pressed }) => [styles.cell, pressed && styles.cellPressed]}
            onPress={() => onSelectDate(day.date)}
            accessibilityRole="button"
            accessibilityLabel={`${day.weekday} ${dayOfMonth(day.date) ?? ''}`}
          >
            {content}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: 3,
    height: 62,
  },
  cell: {
    flex: 1,
  },
  cellPressed: {
    opacity: 0.7,
  },
  day: {
    flex: 1,
    alignItems: 'center',
    paddingTop: 7,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  dayToday: {
    backgroundColor: colors.accent,
  },
  dayTodayDone: {
    backgroundColor: colors.surface,
    borderColor: colors.textSecondary,
  },
  dayOutline: {
    borderColor: 'rgba(155, 130, 212, 0.7)',
  },
  dayOutlineDone: {
    borderColor: colors.textSecondary,
  },
  dim: {
    opacity: 0.4,
  },
  label: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  num: {
    marginTop: 2,
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '700',
    color: colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  numDone: {
    color: colors.textPrimary,
  },
  onAccent: {
    color: colors.white,
  },
  mark: {
    height: 10,
    marginTop: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.accentLight,
  },
});
