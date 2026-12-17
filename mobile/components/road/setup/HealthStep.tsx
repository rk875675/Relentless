import { View } from 'react-native';
import type { Health } from '@/lib/road/types';
import { OptionButton, PrimaryButton, StepLayout, stepStyles } from './ui';

// "Injured / coming back" is one answer: the contract's Health is 'healthy' | 'injured'.
const HEALTH_OPTIONS: { value: Health; label: string }[] = [
  { value: 'healthy', label: 'Healthy' },
  { value: 'injured', label: 'Injured / coming back' },
];

type Props = {
  health: Health | null;
  onHealth: (health: Health) => void;
  onContinue: () => void;
};

export function HealthStep({ health, onHealth, onContinue }: Props) {
  return (
    <StepLayout
      title="Are you healthy right now?"
      footer={<PrimaryButton label="Continue" onPress={onContinue} disabled={!health} />}
    >
      <View style={stepStyles.group}>
        {HEALTH_OPTIONS.map((opt) => (
          <OptionButton key={opt.value} label={opt.label} selected={health === opt.value} onPress={() => onHealth(opt.value)} />
        ))}
      </View>
    </StepLayout>
  );
}
