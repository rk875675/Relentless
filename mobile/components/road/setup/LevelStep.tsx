import { View } from 'react-native';
import type { Level } from '@/lib/road/types';
import { OptionButton, PrimaryButton, StepLayout, stepStyles } from './ui';

export const LEVEL_OPTIONS: { value: Level; label: string }[] = [
  { value: 'high_school', label: 'High school' },
  { value: 'college', label: 'College' },
  { value: 'adult', label: 'Adult' },
];

type Props = {
  level: Level | null;
  onLevel: (level: Level) => void;
  onContinue: () => void;
};

export function LevelStep({ level, onLevel, onContinue }: Props) {
  return (
    <StepLayout
      title="What level?"
      footer={<PrimaryButton label="Continue" onPress={onContinue} disabled={!level} />}
    >
      <View style={stepStyles.group}>
        {LEVEL_OPTIONS.map((opt) => (
          <OptionButton key={opt.value} label={opt.label} selected={level === opt.value} onPress={() => onLevel(opt.value)} />
        ))}
      </View>
    </StepLayout>
  );
}
