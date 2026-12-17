import { useRef } from 'react';
import type { EvalQuestion } from '@/lib/road/types';
import { OptionButton, StepLayout, stepStyles } from './ui';
import { View } from 'react-native';

type Props = {
  question: EvalQuestion;
  /** Previously picked value (coming back to this question). */
  selected: number | null;
  /** Records the answer; the flow advances. */
  onAnswer: (value: number) => void;
};

/** One R Score question per screen. Tapping an option answers and advances (same pattern as onboarding-intake). */
export function EvalStep({ question, selected, onAnswer }: Props) {
  const answeredRef = useRef(false);
  return (
    <StepLayout title={question.text}>
      <View style={stepStyles.group}>
        {question.options.map((opt) => (
          <OptionButton
            key={`${question.key}:${opt.value}`}
            label={opt.label}
            selected={selected === opt.value}
            onPress={() => {
              if (answeredRef.current) return;
              answeredRef.current = true;
              onAnswer(opt.value);
            }}
          />
        ))}
      </View>
    </StepLayout>
  );
}
