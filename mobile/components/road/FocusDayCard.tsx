import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '@/lib/theme';
import { ROAD_HERO_BORDER, topicColorHex } from '@/lib/road/colors';
import type { Meet, RoadDay } from '@/lib/road/types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const GOLD = '#ECCB5B';

/** "Mon, Jan 18" */
function shortDate(day: RoadDay): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day.date);
  if (!m) return day.date;
  return `${day.weekday}, ${MONTHS[Number(m[2]) - 1] ?? ''} ${Number(m[3])}`;
}

type Props = {
  day: RoadDay;
  /** 'future': locked until its date. 'past': done or missed. */
  when: 'future' | 'past';
  /** The road's next meet, to label race day. */
  meet: Meet | null;
};

/**
 * Docked card for a focused day that is not today (the travelling Road). Future: date, title, lock and when it
 * unlocks. Past: done or missed. Today keeps TodayCard / DoneCard.
 */
export function FocusDayCard({ day, when, meet }: Props) {
  const lesson = day.lesson;
  const isRace = meet != null && meet.date === day.date;
  const title = lesson ? lesson.title : isRace ? meet?.name ?? '[Meet]' : '[Free day]';
  const date = shortDate(day);

  if (when === 'past') {
    const done = day.status === 'done';
    return (
      <View style={[styles.card, styles.cardPast]}>
        <View style={styles.banner}>
          <View style={styles.badge}>
            <View style={[styles.check, !done && styles.checkMissed]}>
              {done ? <Ionicons name="checkmark" size={15} color={colors.white} /> : null}
            </View>
            <Text style={styles.badgeText} numberOfLines={1}>{done ? `Done · ${date}` : `[Missed · ${date}]`}</Text>
          </View>
          <Text style={styles.day}>{`Day ${day.day_number}`}</Text>
        </View>
        <View style={styles.summary}>
          <View style={[styles.bar, { backgroundColor: lesson ? topicColorHex(lesson.color) : colors.border }]} />
          <View style={styles.summaryText}>
            {lesson ? <Text style={styles.lessonTopic} numberOfLines={1}>{`${lesson.topic} · ${lesson.minutes} min`}</Text> : null}
            <Text style={styles.lessonTitle} numberOfLines={2}>{title}</Text>
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.card, styles.cardFuture]}>
      <View style={styles.kickerRow}>
        <Text style={[styles.kicker, isRace && styles.kickerRace]} numberOfLines={1}>
          {`${date.toUpperCase()} · ${isRace ? 'RACE DAY' : `DAY ${day.day_number}`}`}
        </Text>
        {lesson ? <Text style={styles.minutes}>{`${lesson.minutes} min`}</Text> : null}
      </View>
      <Text style={styles.title} numberOfLines={2}>{title}</Text>
      <View style={styles.details}>
        <Ionicons name="lock-closed" size={13} color="#8C8C94" />
        <Text style={styles.detailText} numberOfLines={1}>{`[Unlocks on ${date}]`}</Text>
        {isRace && meet?.name && lesson ? <Text style={styles.detailRight} numberOfLines={1}>{meet.name}</Text> : null}
        {!isRace && lesson ? <Text style={styles.detailRight} numberOfLines={1}>{lesson.topic}</Text> : null}
      </View>
      <View style={styles.locked}>
        <Text style={styles.lockedText}>[Locked]</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 12,
  },
  cardFuture: {
    borderWidth: 1.5,
    borderColor: ROAD_HERO_BORDER,
  },
  cardPast: {
    borderWidth: 1,
    borderColor: colors.border,
    paddingTop: 15,
    paddingBottom: 13,
  },
  kickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  kicker: {
    flexShrink: 1,
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '700',
    letterSpacing: 0.4,
    color: colors.accentLight,
  },
  kickerRace: {
    color: GOLD,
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
  detailText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  detailRight: {
    flexShrink: 1,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  locked: {
    height: 44,
    marginTop: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: '#2C2C31',
    borderWidth: 1,
    borderColor: '#3A3A40',
  },
  lockedText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#77777F',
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
  checkMissed: {
    backgroundColor: 'transparent',
    borderWidth: 1.5,
    borderColor: '#6B6B73',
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
  lessonTopic: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  lessonTitle: {
    marginTop: 2,
    fontSize: 15,
    lineHeight: 19,
    fontWeight: '700',
    color: colors.textPrimary,
  },
});
