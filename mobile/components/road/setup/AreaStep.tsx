import { View } from 'react-native';
import type { AreaOption, StruggleArea } from '@/lib/road/types';
import { OptionButton, PrimaryButton, StepLayout, stepStyles } from './ui';

type Props = {
  areas: AreaOption[];
  selected: StruggleArea | null;
  onSelect: (area: StruggleArea) => void;
  onContinue: () => void;
};

export function AreaStep({ areas, selected, onSelect, onContinue }: Props) {
  return (
    <StepLayout
      title="Where is it hardest for you?"
      footer={<PrimaryButton label="Continue" onPress={onContinue} disabled={!selected} />}
    >
      <View style={stepStyles.group}>
        {areas.map((area) => (
          <OptionButton key={area.key} label={area.label} selected={selected === area.key} onPress={() => onSelect(area.key)} />
        ))}
      </View>
    </StepLayout>
  );
}
