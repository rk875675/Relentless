import { useEffect, useRef, useState } from 'react';
import { Animated, PanResponder, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors } from '@/lib/theme';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;

type Props = {
  value: Date;
  onChange: (date: Date) => void;
  /** Dates before this day are not selectable. Defaults to today. */
  minimumDate?: Date;
  /** When false, nothing is filled until the user taps a day. */
  showSelection?: boolean;
};

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

function addMonths(d: Date, delta: number): Date {
  return new Date(d.getFullYear(), d.getMonth() + delta, 1);
}

function ymd(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function isBeforeDay(a: Date, b: Date): boolean {
  return startOfDay(a).getTime() < startOfDay(b).getTime();
}

function monthHasSelectableDay(month: Date, min: Date): boolean {
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  return last.getTime() >= startOfDay(min).getTime();
}

/** 6 weeks, including the trailing days of the next month (and leading days of the previous). */
function buildCells(cursor: Date): Date[] {
  const firstWeekday = new Date(cursor.getFullYear(), cursor.getMonth(), 1).getDay();
  const start = new Date(cursor.getFullYear(), cursor.getMonth(), 1 - firstWeekday);
  const cells: Date[] = [];
  for (let i = 0; i < 42; i++) {
    cells.push(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  }
  return cells;
}

function chunkWeeks(cells: Date[]): Date[][] {
  const weeks: Date[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/**
 * Month calendar for a future date.
 * Days that spill past the end of the month stay tappable, so choosing a day
 * after December 31 selects January of the next year. The year is not a
 * separate step.
 */
export function FutureDatePicker({ value, onChange, minimumDate, showSelection = true }: Props) {
  const min = startOfDay(minimumDate ?? new Date());
  const minRef = useRef(min);
  minRef.current = min;

  const [cursor, setCursor] = useState(() => startOfMonth(isBeforeDay(value, min) ? min : value));
  const cursorRef = useRef(cursor);
  cursorRef.current = cursor;

  const emitted = useRef(ymd(value));
  const valueKey = ymd(value);
  const valueRef = useRef(value);
  valueRef.current = value;
  const today = startOfDay(new Date());

  useEffect(() => {
    if (valueKey === emitted.current) return;
    emitted.current = valueKey;
    const incoming = valueRef.current;
    const next = startOfMonth(isBeforeDay(incoming, minRef.current) ? minRef.current : incoming);
    cursorRef.current = next;
    setCursor(next);
  }, [valueKey]);

  const opacity = useRef(new Animated.Value(1)).current;
  const offset = useRef(new Animated.Value(0)).current;
  const animating = useRef(false);

  const goTo = (next: Date, haptic: boolean): boolean => {
    const current = cursorRef.current;
    if (current.getFullYear() === next.getFullYear() && current.getMonth() === next.getMonth()) return false;
    if (isBeforeDay(new Date(next.getFullYear(), next.getMonth() + 1, 0), minRef.current)) return false;
    if (animating.current) return false;
    animating.current = true;
    if (haptic) void Haptics.selectionAsync().catch(() => {});
    const forward =
      next.getFullYear() > current.getFullYear() ||
      (next.getFullYear() === current.getFullYear() && next.getMonth() > current.getMonth());
    Animated.parallel([
      Animated.timing(opacity, { toValue: 0, duration: 90, useNativeDriver: true }),
      Animated.timing(offset, { toValue: forward ? -18 : 18, duration: 90, useNativeDriver: true }),
    ]).start(({ finished }) => {
      if (!finished) {
        animating.current = false;
        opacity.setValue(1);
        offset.setValue(0);
        return;
      }
      cursorRef.current = next;
      setCursor(next);
      offset.setValue(forward ? 18 : -18);
      Animated.parallel([
        Animated.timing(opacity, { toValue: 1, duration: 160, useNativeDriver: true }),
        Animated.spring(offset, { toValue: 0, useNativeDriver: true, friction: 8, tension: 90 }),
      ]).start(() => {
        animating.current = false;
      });
    });
    return true;
  };

  const goToRef = useRef(goTo);
  goToRef.current = goTo;

  const shift = (delta: 1 | -1): boolean => {
    const next = addMonths(cursorRef.current, delta);
    if (delta < 0 && !monthHasSelectableDay(next, minRef.current)) return false;
    return goToRef.current(next, true);
  };
  const shiftRef = useRef(shift);
  shiftRef.current = shift;

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 18 && Math.abs(g.dx) > Math.abs(g.dy) * 1.4,
      onPanResponderMove: (_, g) => {
        if (animating.current) return;
        offset.setValue(Math.max(-56, Math.min(56, g.dx * 0.35)));
      },
      onPanResponderRelease: (_, g) => {
        if (animating.current) return;
        const moved = g.dx < -40 ? shiftRef.current(1) : g.dx > 40 ? shiftRef.current(-1) : false;
        if (!moved) Animated.spring(offset, { toValue: 0, useNativeDriver: true, friction: 8 }).start();
      },
      onPanResponderTerminate: () => {
        Animated.spring(offset, { toValue: 0, useNativeDriver: true, friction: 8 }).start();
      },
      onPanResponderTerminationRequest: () => true,
    }),
  ).current;

  const canGoBack = monthHasSelectableDay(addMonths(cursor, -1), min);
  const weeks = chunkWeeks(buildCells(cursor));

  const pick = (date: Date) => {
    if (isBeforeDay(date, minRef.current)) return;
    const day = startOfDay(date);
    emitted.current = ymd(day);
    onChange(day);
    void Haptics.selectionAsync().catch(() => {});
    const month = startOfMonth(day);
    if (month.getFullYear() !== cursorRef.current.getFullYear() || month.getMonth() !== cursorRef.current.getMonth()) {
      goToRef.current(month, false);
    }
  };

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.nav}
          onPress={() => shift(-1)}
          disabled={!canGoBack}
          accessibilityRole="button"
          accessibilityLabel="Previous month"
          hitSlop={6}
        >
          <Ionicons name="chevron-back" size={22} color={canGoBack ? colors.accentLight : colors.textMuted} />
        </TouchableOpacity>
        <Text style={styles.title} accessibilityRole="header">
          {MONTHS[cursor.getMonth()]} {cursor.getFullYear()}
        </Text>
        <TouchableOpacity
          style={styles.nav}
          onPress={() => shift(1)}
          accessibilityRole="button"
          accessibilityLabel="Next month"
          hitSlop={6}
        >
          <Ionicons name="chevron-forward" size={22} color={colors.accentLight} />
        </TouchableOpacity>
      </View>

      <View style={styles.weekdays}>
        {WEEKDAYS.map((label, i) => (
          <Text key={`${label}-${i}`} style={styles.weekday}>
            {label}
          </Text>
        ))}
      </View>

      <Animated.View
        style={{ opacity, transform: [{ translateX: offset }] }}
        {...pan.panHandlers}
      >
        {weeks.map((week, wi) => (
          <View key={wi} style={styles.week}>
            {week.map((date) => {
              const enabled = !isBeforeDay(date, min);
              const inMonth = date.getMonth() === cursor.getMonth();
              const selected = showSelection && sameDay(date, value);
              const isToday = sameDay(date, today);
              const label = date.toLocaleDateString('en-US', {
                weekday: 'long',
                month: 'long',
                day: 'numeric',
                year: 'numeric',
              });
              const body = (
                <View style={[styles.day, selected && styles.dayOn, isToday && !selected && styles.dayToday]}>
                  <Text
                    style={[
                      styles.dayText,
                      !inMonth && styles.dayTextOutside,
                      !enabled && styles.dayTextDisabled,
                      isToday && !selected && enabled && styles.dayTextToday,
                      selected && styles.dayTextOn,
                    ]}
                  >
                    {date.getDate()}
                  </Text>
                </View>
              );
              if (!enabled) {
                return (
                  <View key={ymd(date)} style={styles.cell}>
                    {body}
                  </View>
                );
              }
              return (
                <TouchableOpacity
                  key={ymd(date)}
                  style={styles.cell}
                  onPress={() => pick(date)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  accessibilityState={{ selected }}
                >
                  {body}
                </TouchableOpacity>
              );
            })}
          </View>
        ))}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { width: '100%', alignSelf: 'stretch', marginTop: 4 },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: 2 },
  nav: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: {
    flex: 1,
    textAlign: 'center',
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  weekdays: { flexDirection: 'row', marginBottom: 2 },
  weekday: {
    flex: 1,
    textAlign: 'center',
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMuted,
  },
  week: { flexDirection: 'row' },
  cell: { flex: 1, height: 42, alignItems: 'center', justifyContent: 'center' },
  day: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  dayOn: { backgroundColor: colors.accent },
  dayToday: { borderWidth: 1, borderColor: colors.accentLight },
  dayText: { fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  dayTextOutside: { color: colors.textSecondary },
  dayTextDisabled: { color: colors.textMuted },
  dayTextToday: { color: colors.accentLight },
  dayTextOn: { color: colors.white, fontWeight: '800' },
});
