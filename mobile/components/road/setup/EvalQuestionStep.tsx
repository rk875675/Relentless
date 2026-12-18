// One R Score question as a normal page: same centered layout as "What level?" (title, options, Continue).
// Question text and options come from the server catalog (eval_questions), as the personalizing pop-ups use them.

import { View } from 'react-native';
import type { EvalQuestion } from '@/lib/road/types';
import { OptionButton, PrimaryButton, StepLayout, stepStyles } from './ui';

type Props = {
  question: EvalQuestion;
  value: number | undefined;
  onAnswer: (key: string, value: number) => void;
  onContinue: () => void;
};

export function EvalQuestionStep({ question, value, onAnswer, onContinue }: Props) {
  return (
    <StepLayout
      title={question.text}
      footer={<PrimaryButton label="Continue" onPress={onContinue} disabled={value === undefined} />}
    >
      <View style={stepStyles.group}>
        {question.options.map((opt) => (
          <OptionButton
            key={`${question.key}:${opt.value}`}
            label={opt.label}
            selected={value === opt.value}
            onPress={() => onAnswer(question.key, opt.value)}
          />
        ))}
      </View>
    </StepLayout>
  );
}
