import { StyleSheet, Text, View } from 'react-native';
import { colors, spacing } from '@/lib/theme';
import type { AreaOption } from '@/lib/road/types';
import { ChipButton, PrimaryButton, StepLayout, stepStyles } from './ui';

type Props = {
  /** Only the two areas picked on the previous page, with their topics (adult-hidden topics already removed for adults). */
  areas: AreaOption[];
  selected: string[];
  onToggle: (topic: string) => void;
  onContinue: () => void;
};

export const MAX_WEAK_TOPICS = 3;

/** Two areas of up to 4 topics each: a two-column chip grid per area so the page fits without scrolling. */
export function WeakestStep({ areas, selected, onToggle, onContinue }: Props) {
  return (
    <StepLayout
      title="[Which of these are you weakest at?]"
      subtitle="[Pick up to 3]"
      footer={<PrimaryButton label="Continue" onPress={onContinue} />}
    >
      {areas
        .filter((area) => area.topics.length > 0)
        .map((area, index) => (
          <View key={area.key}>
            <Text style={[styles.areaLabel, index === 0 && styles.areaLabelFirst]}>{area.label}</Text>
            <View style={stepStyles.chipGrid}>
              {area.topics.map((topic) => (
                <ChipButton key={`${area.key}:${topic}`} label={topic} selected={selected.includes(topic)} onPress={() => onToggle(topic)} />
              ))}
            </View>
          </View>
        ))}
    </StepLayout>
  );
}

const styles = StyleSheet.create({
  areaLabel: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.5,
    color: colors.textMuted,
    textTransform: 'uppercase',
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  areaLabelFirst: { marginTop: 0 },
});
