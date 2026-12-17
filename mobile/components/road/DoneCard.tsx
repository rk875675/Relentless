import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '@/lib/theme';
import { topicColorHex } from '@/lib/road/colors';
import type { RoadDay } from '@/lib/road/types';

type Props = {
  /** The day with status `today_done`. */
  day: RoadDay;
  /** Today's journal-prompt answer, once today is done. */
  quote: string | null;
  onPractice: () => void;
};

export function DoneCard({ day, quote, onPractice }: Props) {
  const lesson = day.lesson;
  const canPractice = lesson != null && lesson.id != null;

  return (
    <View style={styles.card}>
      <View style={styles.banner}>
        <View style={styles.badge}>
          <View style={styles.check}>
            <Ionicons name="checkmark" size={15} color={colors.white} />
          </View>
          <Text style={styles.badgeText}>You're good for today</Text>
        </View>
        <Text style={styles.day}>{`Day ${day.day_number}`}</Text>
      </View>
      {lesson ? (
        <View style={styles.summary}>
          <View style={[styles.bar, { backgroundColor: topicColorHex(lesson.color) }]} />
          <View style={styles.summaryText}>
            <Text style={styles.lessonTitle} numberOfLines={1}>{lesson.title}</Text>
            {quote ? <Text style={styles.quote} numberOfLines={3}>{`"${quote}"`}</Text> : null}
          </View>
        </View>
      ) : null}
      {canPractice ? (
        <TouchableOpacity style={styles.button} activeOpacity={0.85} onPress={onPractice} accessibilityRole="button">
          <Ionicons name="refresh" size={15} color={colors.accentLight} />
          <Text style={styles.buttonText}>Practice again</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingTop: 15,
    paddingBottom: 13,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    flexShrink: 1,
  },
  check: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    flexShrink: 1,
    fontSize: 16.5,
    lineHeight: 20,
    fontWeight: '800',
    letterSpacing: -0.35,
    color: colors.textPrimary,
  },
  day: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginTop: 11,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  bar: {
    width: 3,
    alignSelf: 'stretch',
    minHeight: 32,
    borderRadius: 2,
  },
  summaryText: {
    flex: 1,
  },
  lessonTitle: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  quote: {
    marginTop: 2,
    fontSize: 15,
    lineHeight: 19,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  button: {
    height: 40,
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceLight,
  },
  buttonText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.textPrimary,
  },
});
