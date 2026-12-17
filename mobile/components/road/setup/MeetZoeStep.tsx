import { Image, StyleSheet, Text, View } from 'react-native';
import { colors, spacing } from '@/lib/theme';
import { PrimaryButton, StepLayout, stepStyles } from './ui';

const ZOE_PHOTO = require('../../../assets/road/zoe-frank.png') as number;

// Bracketed values stay placeholders until Zoe supplies them (docs/PRD_zoe_road.md section 2).
const BIO_ROWS = [
  { key: 'Degree', value: '[Degree]' },
  { key: 'Running', value: '[Running background]' },
  { key: 'From', value: '[Personal detail]' },
] as const;

export function MeetZoeStep({ onContinue }: { onContinue: () => void }) {
  return (
    <StepLayout footer={<PrimaryButton label="Start this road" onPress={onContinue} />}>
      <View style={styles.center}>
        <Image source={ZOE_PHOTO} style={styles.photo} accessibilityLabel="Zoe Frank" />
        <Text style={styles.name}>Zoe Frank</Text>
      </View>
      <View style={[stepStyles.card, styles.bio]}>
        {BIO_ROWS.map((row, index) => (
          <View key={row.key} style={[styles.row, index > 0 && styles.rowBorder]}>
            <Text style={styles.rowKey}>{row.key}</Text>
            <Text style={styles.rowValue}>{row.value}</Text>
          </View>
        ))}
      </View>
    </StepLayout>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center' },
  photo: {
    width: 140,
    height: 140,
    borderRadius: 70,
    backgroundColor: colors.surface,
  },
  name: {
    marginTop: spacing.md,
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '800',
    letterSpacing: -0.4,
    color: colors.white,
    textAlign: 'center',
  },
  bio: { marginTop: 22, borderRadius: 18 },
  row: {
    minHeight: 54,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
  },
  rowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  rowKey: { fontSize: 14, lineHeight: 18, fontWeight: '500', color: colors.textSecondary },
  rowValue: {
    flexShrink: 1,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.textPrimary,
    textAlign: 'right',
  },
});
