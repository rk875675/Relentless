import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { colors } from '@/lib/theme';
import { MEET_GOLD, ROAD_HERO_BORDER, topicColorHex } from '@/lib/road/colors';
import type { Meet, RoadDay } from '@/lib/road/types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function shortDate(day: RoadDay): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day.date);
  if (!m) return day.date;
  return `${day.weekday}, ${MONTHS[Number(m[2]) - 1] ?? ''} ${Number(m[3])}`;
}

function meetName(meet: Meet): string {
  return meet.name ?? (meet.kind === 'time_trial' ? 'Time trial' : 'Meet');
}

type Props = {
  /** The day with status `today_todo`. */
  day: RoadDay;
  onStart: () => void;
};

export function TodayCard({ day, onStart }: Props) {
  const lesson = day.lesson;
  const meet = day.meet;
  const isCore = lesson?.topic_progress == null;
  const topicLine = lesson
    ? isCore
      ? lesson.topic
      : `${lesson.topic} · ${lesson.topic_progress!.done} of ${lesson.topic_progress!.total}`
    : null;
  const canStart = lesson != null && lesson.id != null;
  const date = shortDate(day);

  return (
    <View style={[styles.card, meet ? styles.cardRace : null]}>
      {meet ? (
        <View style={styles.raceBlock}>
          <Text style={styles.raceEyebrow}>{meet.kind === 'time_trial' ? 'TIME TRIAL' : 'RACE DAY'}</Text>
          <Text style={styles.raceName} numberOfLines={2}>{meetName(meet)}</Text>
          <Text style={styles.raceMeta} numberOfLines={1}>{`${date} · Today`}</Text>
        </View>
      ) : null}
      <View style={[styles.kickerRow, meet ? styles.lessonAfterRace : null]}>
        <Text style={styles.kicker}>{`TODAY · DAY ${day.day_number}`}</Text>
        {lesson ? <Text style={styles.minutes}>{`${lesson.minutes} min`}</Text> : null}
      </View>
      <Text style={styles.title} numberOfLines={2}>{lesson ? lesson.title : 'Free day'}</Text>
      {lesson && topicLine ? (
        <View style={styles.details}>
          <View style={[styles.dot, { backgroundColor: topicColorHex(lesson.color) }]} />
          <Text style={styles.detailText} numberOfLines={1}>{topicLine}</Text>
        </View>
      ) : null}
      {canStart ? (
        <TouchableOpacity style={styles.button} activeOpacity={0.85} onPress={onStart} accessibilityRole="button">
          <Text style={styles.buttonText}>Start lesson</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: ROAD_HERO_BORDER,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 12,
  },
  cardRace: {
    borderWidth: 1,
    borderColor: MEET_GOLD,
  },
  raceBlock: {
    marginBottom: 2,
  },
  raceEyebrow: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '700',
    letterSpacing: 0.8,
    color: MEET_GOLD,
  },
  raceName: {
    marginTop: 5,
    fontSize: 22,
    lineHeight: 26,
    fontWeight: '800',
    letterSpacing: -0.4,
    color: colors.textPrimary,
  },
  raceMeta: {
    marginTop: 4,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  lessonAfterRace: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  kickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  kicker: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '700',
    letterSpacing: 0.4,
    color: colors.accentLight,
  },
  minutes: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  title: {
    marginTop: 5,
    fontSize: 19,
    lineHeight: 23,
    fontWeight: '800',
    letterSpacing: -0.35,
    color: colors.textPrimary,
  },
  details: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    paddingTop: 9,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  detailText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  button: {
    height: 44,
    marginTop: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: colors.accent,
  },
  buttonText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.white,
  },
});
