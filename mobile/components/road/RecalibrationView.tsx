// Full-screen before/after of the upcoming road (docs/PRD_zoe_road.md section 4).

import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PrimaryButton } from '@/components/road/setup/ui';
import { topicColorHex } from '@/lib/road/colors';
import { monthDayUpper } from '@/lib/road/format';
import type { LessonCard, Recalibration, RecalibrationDay } from '@/lib/road/types';
import { colors, spacing } from '@/lib/theme';

type Props = {
  recalibration: Recalibration;
  onDone: () => void;
};

function lessonTitle(lesson: LessonCard | null): string {
  return lesson?.title ?? '[Free day]';
}

function TitleLine({ lesson, dim }: { lesson: LessonCard | null; dim?: boolean }) {
  return (
    <View style={styles.titleLine}>
      <View
        style={[
          styles.dot,
          { backgroundColor: topicColorHex(lesson?.color ?? 'grey') },
          dim && styles.dotDim,
        ]}
      />
      <Text style={[styles.lesson, dim && styles.lessonDim]} numberOfLines={2}>
        {lessonTitle(lesson)}
      </Text>
    </View>
  );
}

function DayRow({ day }: { day: RecalibrationDay }) {
  return (
    <View style={[styles.row, day.changed && styles.rowChanged]}>
      <Text style={styles.when}>{`${day.weekday.toUpperCase()} · ${monthDayUpper(day.date)}`}</Text>
      {day.changed ? <TitleLine lesson={day.before} dim /> : null}
      <TitleLine lesson={day.after} />
    </View>
  );
}

export function RecalibrationView({ recalibration, onDone }: Props) {
  const title = recalibration.changed ? '[Your road changed]' : "[Your road didn't change]";

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onDone}>
      <SafeAreaView style={styles.screen}>
        <Text style={styles.title}>{title}</Text>
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
        >
          {recalibration.days.map((day) => (
            <DayRow key={day.date} day={day} />
          ))}
        </ScrollView>
        <View style={styles.footer}>
          <PrimaryButton label="Done" onPress={onDone} />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.xl,
  },
  flex: { flex: 1 },
  title: {
    fontSize: 26,
    fontWeight: '800',
    color: colors.white,
    lineHeight: 36,
    textAlign: 'center',
    marginTop: spacing.sm,
    marginBottom: spacing.lg,
  },
  list: {
    paddingBottom: spacing.md,
    gap: 8,
  },
  row: {
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  rowChanged: {
    borderWidth: 1,
    borderColor: colors.accentLight,
  },
  when: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    letterSpacing: 0.4,
    color: colors.textSecondary,
  },
  titleLine: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginTop: 6,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    marginTop: 6,
  },
  dotDim: { opacity: 0.45 },
  lesson: {
    flex: 1,
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  lessonDim: {
    color: colors.textMuted,
    textDecorationLine: 'line-through',
  },
  footer: {
    paddingTop: spacing.sm,
    paddingBottom: spacing.xl,
  },
});
