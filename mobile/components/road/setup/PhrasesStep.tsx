import { View } from 'react-native';
import type { PhraseOption } from '@/lib/road/types';
import { OptionButton, PrimaryButton, StepLayout, stepStyles } from './ui';

type Props = {
  /** Already filtered to the chosen area (and without adult-hidden topics for adults). */
  phrases: PhraseOption[];
  selected: string[];
  onToggle: (phrase: PhraseOption) => void;
  onContinue: () => void;
  /** At least one phrase must be picked. False only when the catalog has none for this area. */
  required?: boolean;
};

export const MAX_PHRASES = 2;

export function PhrasesStep({ phrases, selected, onToggle, onContinue, required = true }: Props) {
  return (
    <StepLayout
      title="Which sounds most like you?"
      subtitle="[Pick 1 or 2]"
      align="top"
      footer={<PrimaryButton label="Continue" onPress={onContinue} disabled={required && selected.length === 0} />}
    >
      <View style={stepStyles.group}>
        {phrases.map((phrase) => (
          <OptionButton
            key={phrase.text}
            label={phrase.text}
            selected={selected.includes(phrase.text)}
            onPress={() => onToggle(phrase)}
          />
        ))}
      </View>
    </StepLayout>
  );
}
