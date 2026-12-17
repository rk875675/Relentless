import { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { getDeviceLocalCalendarYmd } from '@/lib/device-calendar';
import { MEET_GOLD } from '@/lib/road/colors';
import { diffDays } from '@/lib/road/format';
import type { MeetInput } from '@/lib/road/types';
import { colors } from '@/lib/theme';
import { MeetFormSheet, formatMeetDate } from './MeetFormSheet';
import { PrimaryButton, StepLayout, TextLinkButton, stepStyles } from './ui';

export { MeetFormSheet } from './MeetFormSheet';

export const MAX_MEETS = 20;

type Props = {
  meets: MeetInput[];
  onChange: (meets: MeetInput[]) => void;
  onContinue: () => void;
  onSkip: () => void;
};

type Editing = { index: number | null };

function sortByDate(list: MeetInput[]): MeetInput[] {
  return [...list].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export function MeetsStep({ meets, onChange, onContinue, onSkip }: Props) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const today = getDeviceLocalCalendarYmd();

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
      align="top"
      footer={
        <>
          <PrimaryButton label="Continue" onPress={onContinue} disabled={meets.length === 0} />
          <TextLinkButton label="Skip for now" onPress={onSkip} />
        </>
      }
    >
      <View style={stepStyles.group}>
        {meets.map((meet, index) => {
          const days = diffDays(today, meet.date);
          const fallback = meet.kind === 'time_trial' ? '[Time trial]' : '[Meet]';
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
