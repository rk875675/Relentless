import { type ReactNode } from 'react';
import { type LayoutChangeEvent, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '@/lib/theme';
import { MEET_GOLD, topicColorHex } from '@/lib/road/colors';
import { diffDays, monthDayUpper, weekdayFullUpper } from '@/lib/road/format';
import type { Meet, RoadDay } from '@/lib/road/types';

type Props = {
  /** Past days first, then today, then upcoming days. Onboarding passes a plain list with no header. */
  days: RoadDay[];
  /** Tapping today's row. When omitted today's row is not pressable. */
  onStartToday?: () => void;
  /** Tighter rows, for embedding (e.g. the onboarding plan screen). */
  compact?: boolean;
  /** Reports today's row top (y inside this component) so a parent ScrollView can scroll to it. */
  onTodayLayout?: (y: number) => void;
};

const LEFT_W = 44;
const PIN_BOX = 44;
const LINE_W = 2;

type Item =
  | { key: string; kind: 'day'; day: RoadDay; tag: string }
  | { key: string; kind: 'meet'; day: RoadDay; meet: Meet };

function lessonTag(day: RoadDay, todayIndex: number, index: number, todayDone: boolean, todayYmd: string | null): string {
  const minutes = day.lesson?.minutes;
  const suffix = minutes != null ? ` · ${minutes} MIN` : '';
  if (day.status === 'upcoming') {
    // The first day after a finished today reads "UP NEXT"; otherwise tomorrow / the weekday.
    if (todayDone && index === todayIndex + 1) return `UP NEXT${suffix}`;
    if (todayYmd && diffDays(todayYmd, day.date) === 1) return `TOMORROW${suffix}`;
    return `${weekdayFullUpper(day.weekday)}${suffix}`;
  }
  if (day.status === 'today_todo' || day.status === 'today_done') return `TODAY · DAY ${day.day_number}`;
  return `${day.weekday.toUpperCase()} · DAY ${day.day_number}`;
}

function buildItems(days: RoadDay[]): Item[] {
  const todayIndex = days.findIndex((d) => d.status === 'today_todo' || d.status === 'today_done');
  const todayDone = todayIndex >= 0 && days[todayIndex].status === 'today_done';
  const todayYmd = todayIndex >= 0 ? days[todayIndex].date : null;
  const items: Item[] = [];
  days.forEach((day, index) => {
    items.push({
      key: `day-${day.date}`,
      kind: 'day',
      day,
      tag: lessonTag(day, todayIndex, index, todayDone, todayYmd),
    });
    if (day.meet) items.push({ key: `meet-${day.date}`, kind: 'meet', day, meet: day.meet });
  });
  return items;
}

function Pin({ item }: { item: Item }) {
  if (item.kind === 'meet') {
    return (
      <View style={[styles.pinSmall, styles.pinMeet]}>
        <Ionicons name="flag" size={14} color={MEET_GOLD} />
      </View>
    );
  }
  switch (item.day.status) {
    case 'today_todo':
      return (
        <View style={styles.pinToday}>
          <Ionicons name="play" size={20} color={colors.white} style={styles.playNudge} />
        </View>
      );
    case 'today_done':
      return (
        <View style={styles.pinToday}>
          <Ionicons name="checkmark" size={22} color={colors.white} />
        </View>
      );
    case 'done':
      return (
        <View style={[styles.pinSmall, styles.pinDone]}>
          <Ionicons name="checkmark" size={14} color={colors.white} />
        </View>
      );
    case 'missed':
    case 'free':
      return <View style={[styles.pinSmall, styles.pinHollow]} />;
    default:
      return (
        <View style={[styles.pinSmall, styles.pinLocked]}>
          <Ionicons name="lock-closed" size={12} color={colors.textMuted} />
        </View>
      );
  }
}

function Row({
  item,
  isFirst,
  isLast,
  compact,
  onPress,
  onLayout,
  children,
}: {
  item: Item;
  isFirst: boolean;
  isLast: boolean;
  compact: boolean;
  onPress?: () => void;
  onLayout?: (e: LayoutChangeEvent) => void;
  children: ReactNode;
}) {
  const pad = compact ? 6 : 10;
  const pinCenter = pad + PIN_BOX / 2;
  const line = {
    left: (LEFT_W - LINE_W) / 2,
    top: isFirst ? pinCenter : 0,
    ...(isLast ? { height: isFirst ? 0 : pinCenter } : { bottom: 0 }),
  };
  const body = (
    <View style={[styles.row, { paddingVertical: pad }]}>
      {isFirst && isLast ? null : <View style={[styles.line, line]} />}
      <View style={styles.pinCol}>
        <Pin item={item} />
      </View>
      <View style={styles.textCol}>{children}</View>
    </View>
  );
  return (
    <View onLayout={onLayout}>
      {onPress ? (
        <TouchableOpacity activeOpacity={0.8} onPress={onPress} accessibilityRole="button">
          {body}
        </TouchableOpacity>
      ) : (
        body
      )}
    </View>
  );
}

export function RoadPath({ days, onStartToday, compact = false, onTodayLayout }: Props) {
  const items = buildItems(days);

  return (
    <View>
      {items.map((item, index) => {
        const isFirst = index === 0;
        const isLast = index === items.length - 1;

        if (item.kind === 'meet') {
          const { meet } = item;
          const past = meet.days_until < 0;
          return (
            <Row key={item.key} item={item} isFirst={isFirst} isLast={isLast} compact={compact}>
              <View style={[styles.textRow, past && styles.dimmed]}>
                <View style={styles.flex}>
                  <Text style={[styles.tag, styles.tagMeet]} numberOfLines={1}>
                    {`${meet.kind === 'time_trial' ? 'TIME TRIAL' : 'MEET'} · ${monthDayUpper(meet.date)}`}
                  </Text>
                  <Text style={[styles.title, styles.titleStrong]} numberOfLines={1}>
                    {meet.name ?? '[Meet]'}
                  </Text>
                </View>
                {!past ? <Text style={styles.days}>{`${meet.days_until}d`}</Text> : null}
              </View>
            </Row>
          );
        }

        const { day } = item;
        const isToday = day.status === 'today_todo' || day.status === 'today_done';
        const isPast = day.status === 'done' || day.status === 'missed' || day.status === 'free';
        const lesson = day.lesson;
        return (
          <Row
            key={item.key}
            item={item}
            isFirst={isFirst}
            isLast={isLast}
            compact={compact}
            onPress={isToday ? onStartToday : undefined}
            onLayout={isToday && onTodayLayout ? (e) => onTodayLayout(e.nativeEvent.layout.y) : undefined}
          >
            <View style={isPast && day.status !== 'missed' ? styles.dimmed : undefined}>
              <View style={styles.tagRow}>
                {lesson ? <View style={[styles.dot, { backgroundColor: topicColorHex(lesson.color) }]} /> : null}
                <Text style={[styles.tag, isToday && styles.tagToday]} numberOfLines={1}>
                  {lesson ? item.tag : `${day.weekday.toUpperCase()} · DAY ${day.day_number}`}
                </Text>
              </View>
              <Text style={[styles.title, isToday && styles.titleStrong]} numberOfLines={2}>
                {lesson ? lesson.title : '[Free day]'}
              </Text>
            </View>
          </Row>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  line: {
    position: 'absolute',
    width: LINE_W,
    backgroundColor: colors.accent,
    opacity: 0.45,
  },
  pinCol: {
    width: LEFT_W,
    height: PIN_BOX,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textCol: {
    flex: 1,
    minHeight: PIN_BOX,
    justifyContent: 'center',
    paddingLeft: 12,
  },
  textRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  flex: {
    flex: 1,
  },
  dimmed: {
    opacity: 0.55,
  },
  tagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  tag: {
    fontSize: 10.5,
    lineHeight: 13,
    fontWeight: '700',
    letterSpacing: 0.5,
    color: colors.textSecondary,
  },
  tagToday: {
    color: colors.accentLight,
  },
  tagMeet: {
    color: MEET_GOLD,
  },
  title: {
    marginTop: 3,
    fontSize: 14,
    lineHeight: 17,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  titleStrong: {
    fontWeight: '700',
  },
  days: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.2,
    color: colors.accentLight,
  },
  pinSmall: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinToday: {
    width: PIN_BOX,
    height: PIN_BOX,
    borderRadius: PIN_BOX / 2,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playNudge: {
    marginLeft: 3,
  },
  pinDone: {
    backgroundColor: colors.accent,
    opacity: 0.6,
  },
  pinHollow: {
    backgroundColor: colors.background,
    borderWidth: 2,
    borderColor: colors.textMuted,
  },
  pinLocked: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pinMeet: {
    backgroundColor: colors.background,
    borderWidth: 1.5,
    borderColor: MEET_GOLD,
  },
});
