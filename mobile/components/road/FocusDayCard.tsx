import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors } from '@/lib/theme';
import { MEET_GOLD, ROAD_HERO_BORDER, topicColorHex } from '@/lib/road/colors';
import type { Meet, RoadDay } from '@/lib/road/types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Mon, Jan 18" */
function shortDate(day: RoadDay): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day.date);
  if (!m) return day.date;
  return `${day.weekday}, ${MONTHS[Number(m[2]) - 1] ?? ''} ${Number(m[3])}`;
}

function meetName(meet: Meet): string {
  return meet.name ?? (meet.kind === 'time_trial' ? 'Time trial' : 'Meet');
}

function raceEyebrow(meet: Meet): string {
  return meet.kind === 'time_trial' ? 'TIME TRIAL' : 'RACE DAY';
}

function daysAwayLabel(days: number): string {
  if (days <= 0) return 'Today';
  if (days === 1) return '1 day away';
  return `${days} days away`;
}

function RaceBlock({ meet, date }: { meet: Meet; date: string }) {
  const away = meet.days_until < 0 ? null : daysAwayLabel(meet.days_until);
  return (
    <View style={styles.raceBlock}>
      <Text style={styles.raceEyebrow}>{raceEyebrow(meet)}</Text>
      <Text style={styles.raceName} numberOfLines={2}>{meetName(meet)}</Text>
      <Text style={styles.raceMeta} numberOfLines={1}>{away ? `${date} · ${away}` : date}</Text>
    </View>
  );
}

function BackToToday({ onPress }: { onPress: () => void }) {
  return (
    <TouchableOpacity
      style={styles.backToday}
      activeOpacity={0.7}
      onPress={() => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel="Back to today"
    >
      <Ionicons name="arrow-undo" size={15} color={colors.textSecondary} />
      <Text style={styles.backTodayText}>Back to today</Text>
    </TouchableOpacity>
  );
}

type Props = {
  day: RoadDay;
  /** 'future': locked until its date. 'past': done or missed. */
  when: 'future' | 'past';
  onBackToToday: () => void;
};

/**
 * Docked card for a focused day that is not today (the travelling Road). Future: date, title, lock and when it
 * unlocks. Past: done or missed. Today keeps TodayCard / DoneCard. Meet days get a race-day header.
 */
export function FocusDayCard({ day, when, onBackToToday }: Props) {
  const lesson = day.lesson;
  const meet = day.meet;
  const title = lesson ? lesson.title : meet ? meetName(meet) : 'Free day';
  const date = shortDate(day);

  if (when === 'past') {
    const done = day.status === 'done';
    return (
      <View style={[styles.card, styles.cardPast, meet ? styles.cardRace : null]}>
        {meet ? <RaceBlock meet={meet} date={date} /> : null}
        <View style={[styles.banner, meet ? styles.lessonAfterRace : null]}>
          <View style={styles.badge}>
            <View style={[styles.check, !done && styles.checkMissed]}>
              {done ? <Ionicons name="checkmark" size={15} color={colors.white} /> : null}
            </View>
            <Text style={styles.badgeText} numberOfLines={1}>{done ? `Done · ${date}` : `Missed · ${date}`}</Text>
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
        <BackToToday onPress={onBackToToday} />
      </View>
    );
  }

  return (
    <View style={[styles.card, styles.cardFuture, meet ? styles.cardRace : null]}>
      {meet ? <RaceBlock meet={meet} date={date} /> : null}
      <View style={[styles.kickerRow, meet ? styles.lessonAfterRace : null]}>
        <Text style={styles.kicker} numberOfLines={1}>
          {meet ? `DAY ${day.day_number}` : `${date.toUpperCase()} · DAY ${day.day_number}`}
        </Text>
        {lesson ? <Text style={styles.minutes}>{`${lesson.minutes} min`}</Text> : null}
      </View>
      <Text style={styles.title} numberOfLines={2}>{title}</Text>
      <View style={styles.details}>
        <Ionicons name="lock-closed" size={13} color="#8C8C94" />
        <Text style={styles.detailText} numberOfLines={1}>{`Unlocks on ${date}`}</Text>
        {lesson ? <Text style={styles.detailRight} numberOfLines={1}>{lesson.topic}</Text> : null}
      </View>
      <BackToToday onPress={onBackToToday} />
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
  backToday: {
    height: 44,
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 12,
    backgroundColor: 'transparent',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  backTodayText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textSecondary,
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
