import { View } from 'react-native';
import type { AreaOption, StruggleArea } from '@/lib/road/types';
import { OptionButton, PrimaryButton, StepLayout, stepStyles } from './ui';

type Props = {
  areas: AreaOption[];
  selected: StruggleArea[];
  onToggle: (area: StruggleArea) => void;
  onContinue: () => void;
};

export const MAX_WEAK_AREAS = 2;

export function WeakAreasStep({ areas, selected, onToggle, onContinue }: Props) {
  return (
    <StepLayout
      title="Which are you weakest at?"
      subtitle="[Pick 2]"
      footer={<PrimaryButton label="Continue" onPress={onContinue} disabled={selected.length !== MAX_WEAK_AREAS} />}
    >
      <View style={stepStyles.group}>
        {areas.map((area) => (
          <OptionButton
            key={area.key}
            label={area.label}
            selected={selected.includes(area.key)}
            onPress={() => onToggle(area.key)}
          />
        ))}
      </View>
    </StepLayout>
  );
}
