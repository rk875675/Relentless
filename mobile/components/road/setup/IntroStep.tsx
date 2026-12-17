import { StyleSheet, Text } from 'react-native';
import { colors } from '@/lib/theme';
import { PrimaryButton, StepLayout } from './ui';

/** Existing-user intro (docs/PRD_zoe_road.md section 3). Copy is a placeholder. Title style = intake question title. */
export function IntroStep({ onContinue }: { onContinue: () => void }) {
  return (
    <StepLayout footer={<PrimaryButton label="Continue" onPress={onContinue} />}>
      <Text style={styles.title}>
        {"[Relentless is now Zoe's road for distance runners. Answer a few questions to build yours.]"}
      </Text>
    </StepLayout>
  );
}

const styles = StyleSheet.create({
  title: {
    fontSize: 26,
    fontWeight: '800',
    color: colors.white,
    lineHeight: 36,
    textAlign: 'center',
  },
});
