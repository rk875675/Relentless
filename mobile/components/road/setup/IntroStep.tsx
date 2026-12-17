import { StyleSheet, Text } from 'react-native';
import { colors, spacing } from '@/lib/theme';
import { PrimaryButton, StepLayout } from './ui';

/** Existing-user intro (docs/PRD_zoe_road.md section 3). Copy is a placeholder. */
export function IntroStep({ onContinue }: { onContinue: () => void }) {
  return (
    <StepLayout footer={<PrimaryButton label="Continue" onPress={onContinue} />}>
      <Text style={styles.body}>
        {"[Relentless is now Zoe's road for distance runners. Answer a few questions to build yours.]"}
      </Text>
    </StepLayout>
  );
}

const styles = StyleSheet.create({
  body: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.white,
    lineHeight: 34,
    textAlign: 'center',
    paddingHorizontal: spacing.sm,
  },
});
