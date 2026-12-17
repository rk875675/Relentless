import { StyleSheet, Text, View } from 'react-native';
import { colors, spacing } from '@/lib/theme';
import type { Health, Level } from '@/lib/road/types';
import { OptionButton, PrimaryButton, StepLayout, stepStyles } from './ui';

const LEVELS: { value: Level; label: string }[] = [
  { value: 'high_school', label: 'High school' },
  { value: 'college', label: 'College' },
  { value: 'adult', label: 'Adult' },
];

// "Injured / coming back" is one answer: the contract's Health is 'healthy' | 'injured'.
const HEALTH: { value: Health; label: string }[] = [
  { value: 'healthy', label: 'Healthy' },
  { value: 'injured', label: 'Injured / coming back' },
];

type Props = {
  level: Level | null;
  health: Health | null;
  onLevel: (level: Level) => void;
  onHealth: (health: Health) => void;
  onContinue: () => void;
};

export function IntakeStep({ level, health, onLevel, onHealth, onContinue }: Props) {
  return (
    <StepLayout
      align="top"
      footer={<PrimaryButton label="Continue" onPress={onContinue} disabled={!level || !health} />}
    >
      <Text style={styles.question}>What level?</Text>
      <View style={stepStyles.group}>
        {LEVELS.map((opt) => (
          <OptionButton key={opt.value} label={opt.label} selected={level === opt.value} onPress={() => onLevel(opt.value)} />
        ))}
      </View>
      <Text style={[styles.question, styles.second]}>Are you healthy right now?</Text>
      <View style={stepStyles.group}>
        {HEALTH.map((opt) => (
          <OptionButton key={opt.value} label={opt.label} selected={health === opt.value} onPress={() => onHealth(opt.value)} />
        ))}
      </View>
    </StepLayout>
  );
}

const styles = StyleSheet.create({
  question: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.white,
    lineHeight: 30,
    textAlign: 'center',
    marginBottom: spacing.md,
    marginTop: spacing.md,
  },
  second: { marginTop: spacing.xl },
});
