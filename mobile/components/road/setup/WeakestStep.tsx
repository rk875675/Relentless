import { StyleSheet, Text, View } from 'react-native';
import { colors, spacing } from '@/lib/theme';
import type { AreaOption } from '@/lib/road/types';
import { OptionButton, PrimaryButton, StepLayout, stepStyles } from './ui';

type Props = {
  /** Areas with their topics, adult-hidden topics already removed for adults. */
  areas: AreaOption[];
  selected: string[];
  onToggle: (topic: string) => void;
  onContinue: () => void;
};

export const MAX_WEAK_TOPICS = 2;

export function WeakestStep({ areas, selected, onToggle, onContinue }: Props) {
  return (
    <StepLayout
      title="Which are you weakest at?"
      subtitle="[Pick up to 2]"
      align="top"
      footer={<PrimaryButton label="Continue" onPress={onContinue} />}
    >
      {areas
        .filter((area) => area.topics.length > 0)
        .map((area, index) => (
          <View key={area.key}>
            <Text style={[styles.areaLabel, index === 0 && styles.areaLabelFirst]}>{area.label}</Text>
            <View style={stepStyles.group}>
              {area.topics.map((topic) => (
                <OptionButton key={`${area.key}:${topic}`} label={topic} selected={selected.includes(topic)} onPress={() => onToggle(topic)} />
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
