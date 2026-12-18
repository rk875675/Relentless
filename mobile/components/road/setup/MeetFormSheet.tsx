// Add / edit sheet for a meet or time trial (docs/PRD_zoe_road.md section 2, step 5).
// Reusable: the in-app Meets screen passes its own save/delete handlers.

import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { FutureDatePicker } from '@/components/FutureDatePicker';
import * as Haptics from 'expo-haptics';
import { colors, spacing } from '@/lib/theme';
import type { MeetInput, MeetKind, Ymd } from '@/lib/road/types';

export const MEET_NAME_MAX = 80;

const KINDS: { value: MeetKind; label: string }[] = [
  { value: 'meet', label: 'Meet / race' },
  { value: 'time_trial', label: 'Time trial' },
];

export function dateToYmd(d: Date): Ymd {
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

export function ymdToDate(ymd: Ymd): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** "Jan 30" */
export function formatMeetDate(ymd: Ymd): string {
  const d = ymdToDate(ymd);
  return d ? `${MONTHS[d.getMonth()]} ${d.getDate()}` : ymd;
}

function startOfToday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

type Props = {
  /** The entry being edited; omit to add a new one. */
  initial?: MeetInput | null;
  onSave: (meet: MeetInput) => void;
  onCancel: () => void;
  /** Shown only when editing an existing entry. */
  onDelete?: () => void;
  /** Disables Save while the caller is saving. */
  busy?: boolean;
  /** Message from a failed save. */
  error?: string | null;
};

export function MeetFormSheet({ initial, onSave, onCancel, onDelete, busy, error }: Props) {
  const { height: windowHeight } = useWindowDimensions();
  const [kind, setKind] = useState<MeetKind>(initial?.kind ?? 'meet');
  const [name, setName] = useState(initial?.name ?? '');
  const [date, setDate] = useState<Date | null>(() => (initial ? ymdToDate(initial.date) : null));
  const [pickerOpen, setPickerOpen] = useState(false);
  const today = startOfToday();

  const openPicker = () => {
    Haptics.selectionAsync();
    // Opening the picker commits to a date, so "today" is a deliberate choice, not an unset field.
    if (!date) setDate(today);
    setPickerOpen((open) => (Platform.OS === 'ios' ? !open : true));
  };

  const onDateChange = (selected: Date) => {
    setDate(selected);
  };

  const canSave = !!date && !busy;

  const save = () => {
    if (!date || busy) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const trimmed = name.trim().slice(0, MEET_NAME_MAX);
    onSave({ kind, name: trimmed.length > 0 ? trimmed : null, date: dateToYmd(date) });
  };

  const dateLabel = date ? formatMeetDate(dateToYmd(date)) : 'Select a date';

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onCancel}>
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={styles.backdrop} onPress={onCancel} accessibilityLabel="Close" />
        <ScrollView
          style={[styles.sheetScroll, { maxHeight: windowHeight * 0.92 }]}
          contentContainerStyle={styles.sheet}
          keyboardShouldPersistTaps="handled"
          bounces={false}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.handle} />
          <Text style={styles.title}>{initial ? 'Edit meet or race' : 'Add a meet or race'}</Text>

          <View style={styles.kinds}>
            {KINDS.map((k) => {
              const selected = kind === k.value;
              return (
                <TouchableOpacity
                  key={k.value}
                  style={[styles.kind, selected && styles.kindSelected]}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setKind(k.value);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                >
                  <Text style={[styles.kindText, selected && styles.kindTextSelected]}>{k.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <TouchableOpacity style={styles.field} onPress={openPicker} accessibilityRole="button">
            <Text style={styles.fieldLabel}>Date</Text>
            <Text style={date ? styles.fieldValue : styles.fieldPlaceholder}>{dateLabel}</Text>
          </TouchableOpacity>

          {pickerOpen ? (
            <FutureDatePicker value={date ?? today} minimumDate={today} onChange={onDateChange} />
          ) : null}

          <TextInput
            style={styles.input}
            value={name}
            onChangeText={(t) => setName(t.slice(0, MEET_NAME_MAX))}
            placeholder="Name (optional)"
            placeholderTextColor={colors.textMuted}
            maxLength={MEET_NAME_MAX}
            autoCapitalize="words"
            autoCorrect
            returnKeyType="done"
          />

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <TouchableOpacity
            style={[styles.save, !canSave && styles.saveDisabled]}
            disabled={!canSave}
            onPress={save}
            accessibilityRole="button"
          >
            <Text style={styles.saveText}>Save</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.secondary} onPress={onCancel} accessibilityRole="button" hitSlop={8}>
            <Text style={styles.secondaryText}>Cancel</Text>
          </TouchableOpacity>
          {onDelete ? (
            <TouchableOpacity style={styles.secondary} onPress={onDelete} accessibilityRole="button" hitSlop={8}>
              <Text style={styles.deleteText}>Delete</Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.6)' },
  sheetScroll: { flexGrow: 0 },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xl,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginBottom: spacing.md,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.white,
    lineHeight: 30,
    textAlign: 'center',
    marginBottom: spacing.lg,
  },
  kinds: { flexDirection: 'row', gap: 8, marginBottom: spacing.md },
  kind: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
  },
  kindSelected: { borderColor: colors.accent, backgroundColor: colors.accentSubtle },
  kindText: { fontSize: 16, fontWeight: '600', color: colors.textSecondary },
  kindTextSelected: { color: colors.accentLight },
  field: {
    minHeight: 52,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  fieldLabel: { fontSize: 14, fontWeight: '500', color: colors.textSecondary },
  fieldValue: { fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  fieldPlaceholder: { fontSize: 16, fontWeight: '600', color: colors.textMuted },
  input: {
    marginTop: spacing.md,
    minHeight: 52,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    paddingHorizontal: 16,
    fontSize: 16,
    fontWeight: '600',
    color: colors.white,
  },
  error: { marginTop: spacing.sm, fontSize: 14, color: colors.error, textAlign: 'center' },
  save: {
    marginTop: spacing.lg,
    backgroundColor: colors.accent,
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
  },
  saveDisabled: { opacity: 0.4 },
  saveText: { color: colors.white, fontSize: 16, fontWeight: '700' },
  secondary: { alignItems: 'center', paddingTop: spacing.md },
  secondaryText: { color: colors.textSecondary, fontSize: 15, fontWeight: '600' },
  deleteText: { color: colors.error, fontSize: 15, fontWeight: '600' },
});
