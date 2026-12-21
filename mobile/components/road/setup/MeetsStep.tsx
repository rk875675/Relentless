import { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { getDeviceLocalCalendarYmd } from '@/lib/device-calendar';
import { MEET_GOLD } from '@/lib/road/colors';
import { diffDays } from '@/lib/road/format';
import type { Course, MeetInput } from '@/lib/road/types';
import { colors } from '@/lib/theme';
import { MeetFormSheet, formatMeetDate } from './MeetFormSheet';
import { CourseBanner } from './plan/PlanCards';
import { RoadPreview } from './plan/RoadPreview';
import type { PreviewState } from './usePreview';
import { PrimaryButton, StepLayout, TextLinkButton, stepStyles } from './ui';

export { MeetFormSheet } from './MeetFormSheet';

export const MAX_MEETS = 20;

type Props = {
  meets: MeetInput[];
  /** The athlete's course (from "What do you run?"), for the road card. */
  course?: Course;
  preview?: PreviewState;
  onChange: (meets: MeetInput[]) => void;
  onContinue: () => void;
  onSkip: () => void;
};

function daysToLine(days: number, name: string): string {
  if (days <= 0) return `${name} is today`;
  return `${days} ${days === 1 ? 'day' : 'days'} to ${name}`;
}

/**
 * Their road, as soon as a meet is added: the course art, the days to the first meet, and a strip from today with a
 * flag for every upcoming meet placed by its date.
 */
function RoadCard({
  upcoming,
  course,
  today,
  preview,
}: {
  upcoming: MeetInput[];
  course?: Course;
  today: string;
  preview?: PreviewState;
}) {
  const first = upcoming[0];
  if (!first) return null;
  const toFirst = Math.max(0, diffDays(today, first.date) ?? 0);
  const span = Math.max(1, diffDays(today, upcoming[upcoming.length - 1].date) ?? 1);
  const name = first.name ?? (first.kind === 'time_trial' ? 'Time trial' : 'Meet');
  const ready = preview?.status === 'ready' ? preview.data : null;
  return (
    <View style={styles.road}>
      {course && ready ? (
        <RoadPreview course={course} days={ready.days} meet={ready.first_meet} />
      ) : course ? (
        <CourseBanner course={course} />
      ) : null}
      <View style={styles.roadMain}>
        <Text style={styles.roadKicker}>Your road</Text>
        <Text style={styles.roadTitle} numberOfLines={1}>
          {daysToLine(toFirst, name)}
        </Text>
        <View style={styles.track}>
          <View style={styles.trackToday} />
          {upcoming.map((m, i) => {
            const at = Math.min(1, Math.max(0, (diffDays(today, m.date) ?? 0) / span));
            return <Ionicons key={`${m.date}:${i}`} name="flag" size={14} color={MEET_GOLD} style={[styles.trackFlag, { left: `${at * 100}%` }]} />;
          })}
        </View>
      </View>
    </View>
  );
}

type Editing = { index: number | null };

function sortByDate(list: MeetInput[]): MeetInput[] {
  return [...list].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export function MeetsStep({ meets, course, preview, onChange, onContinue, onSkip }: Props) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const today = getDeviceLocalCalendarYmd();
  const upcoming = sortByDate(meets).filter((m) => m.date >= today);

  const close = () => setEditing(null);

  const save = (meet: MeetInput) => {
    if (!editing) return;
    const next = [...meets];
    if (editing.index === null) next.push(meet);
    else next[editing.index] = meet;
    onChange(sortByDate(next));
    close();
  };

  const remove = (index: number) => {
    Haptics.selectionAsync();
    onChange(meets.filter((_, i) => i !== index));
  };

  const initial = editing && editing.index !== null ? meets[editing.index] ?? null : null;

  return (
    <StepLayout
      title="Meets & races"
      subtitle="Your road is built around them"
      footer={
        <>
          <PrimaryButton label="Continue" onPress={onContinue} disabled={meets.length === 0} />
          <TextLinkButton label="Skip for now" onPress={onSkip} />
        </>
      }
    >
      <RoadCard upcoming={upcoming} course={course} today={today} preview={preview} />
      <View style={stepStyles.group}>
        {meets.map((meet, index) => {
          const days = diffDays(today, meet.date);
          const fallback = meet.kind === 'time_trial' ? 'Time trial' : 'Meet';
          return (
            <View key={`${meet.date}:${index}`} style={styles.row}>
              <TouchableOpacity
                style={styles.rowMain}
                activeOpacity={0.7}
                onPress={() => setEditing({ index })}
                accessibilityRole="button"
              >
                <Ionicons name="flag" size={16} color={MEET_GOLD} />
                <Text style={styles.name} numberOfLines={1}>
                  {meet.name ?? fallback}
                </Text>
                <View style={styles.meta}>
                  {days !== null ? <Text style={styles.days}>{days === 0 ? 'Today' : `${days}d`}</Text> : null}
                  <Text style={styles.date}>{formatMeetDate(meet.date)}</Text>
                </View>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.trash}
                onPress={() => remove(index)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Delete"
              >
                <Ionicons name="trash-outline" size={18} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
          );
        })}
        {meets.length < MAX_MEETS ? (
          <TouchableOpacity
            style={[styles.row, styles.addRow]}
            activeOpacity={0.7}
            onPress={() => {
              Haptics.selectionAsync();
              setEditing({ index: null });
            }}
            accessibilityRole="button"
          >
            <Ionicons name="add" size={18} color={colors.accentLight} />
            <Text style={styles.addText}>Add a meet or race</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {editing ? (
        <MeetFormSheet
          initial={initial}
          onSave={save}
          onCancel={close}
          onDelete={
            editing.index !== null
              ? () => {
                  remove(editing.index as number);
                  close();
                }
              : undefined
          }
        />
      ) : null}
    </StepLayout>
  );
}

const styles = StyleSheet.create({
  road: {
    marginBottom: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  roadMain: { paddingHorizontal: 14, paddingTop: 12, paddingBottom: 14 },
  roadKicker: { fontSize: 11, lineHeight: 14, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase', color: colors.textSecondary },
  roadTitle: { marginTop: 3, fontSize: 15, lineHeight: 20, fontWeight: '700', color: colors.textPrimary },
  // The strip: today on the left, each meet's flag along it by date. Flags sit on the line, so the line keeps an inset.
  track: { height: 4, marginTop: 16, marginLeft: 4, marginRight: 10, borderRadius: 2, backgroundColor: colors.surfaceLight },
  trackToday: { position: 'absolute', left: -4, top: -4, width: 12, height: 12, borderRadius: 6, backgroundColor: colors.accent },
  trackFlag: { position: 'absolute', top: -13, marginLeft: -2 },
  // Same box as the intake option row (border 1, radius 12).
  row: {
    minHeight: 56,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingLeft: 16,
    paddingRight: 8,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
  },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { flex: 1, fontSize: 16, lineHeight: 20, fontWeight: '600', color: colors.textPrimary },
  meta: { alignItems: 'flex-end' },
  days: { fontSize: 14, fontWeight: '700', color: colors.accentLight },
  date: { fontSize: 13, fontWeight: '500', color: colors.textSecondary },
  trash: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  addRow: { gap: 8, paddingRight: 16, justifyContent: 'center' },
  addText: { fontSize: 16, lineHeight: 20, fontWeight: '600', color: colors.accentLight },
});
