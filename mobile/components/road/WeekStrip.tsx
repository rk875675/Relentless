import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '@/lib/theme';
import { dayOfMonth } from '@/lib/road/format';
import type { WeekDay } from '@/lib/road/types';

type Props = {
  week: WeekDay[];
};

/** Mon-Sun of the current week. Done = small dot, today = filled purple, today done = check. */
export function WeekStrip({ week }: Props) {
  return (
    <View style={styles.row}>
      {week.map((day) => {
        const isTodayTodo = day.status === 'today_todo';
        const isTodayDone = day.status === 'today_done';
        const dim = day.status === 'missed' || day.status === 'before_start';
        return (
          <View
            key={day.date}
            style={[styles.day, isTodayTodo && styles.dayToday, isTodayDone && styles.dayTodayDone, dim && styles.dim]}
          >
            <Text style={[styles.label, isTodayTodo && styles.onAccent]}>{day.weekday}</Text>
            <Text style={[styles.num, isTodayDone && styles.numDone, isTodayTodo && styles.onAccent]}>
              {dayOfMonth(day.date) ?? ''}
            </Text>
            <View style={styles.mark}>
              {day.status === 'done' ? <View style={styles.dot} /> : null}
              {isTodayDone ? <Ionicons name="checkmark" size={12} color={colors.textPrimary} /> : null}
            </View>
          </View>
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
