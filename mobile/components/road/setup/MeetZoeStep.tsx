import { useEffect, useRef } from 'react';
import { Animated, Image, StyleSheet, Text, View } from 'react-native';
import { colors, spacing } from '@/lib/theme';
import { PrimaryButton, StepLayout } from './ui';

const ZOE_PHOTO = require('../../../assets/road/zoe-frank.png') as number;

// Zoe's bio values are not known yet (docs/PRD_zoe_road.md section 2). A row with a null value is hidden;
// fill the value in once Zoe supplies it and the row appears.
type BioRow = { key: string; value: string | null };
const BIO_ROWS: readonly BioRow[] = [
  { key: 'Degree', value: null },
  { key: 'Running', value: null },
  { key: 'From', value: null },
];

/** Same entrance as we-can-train / unlocked-potential: the card fades in after 160 ms and springs from 0.94. */
export function MeetZoeStep({ onContinue }: { onContinue: () => void }) {
  const cardFade = useRef(new Animated.Value(0)).current;
  const cardScale = useRef(new Animated.Value(0.94)).current;

  useEffect(() => {
    const delay = setTimeout(() => {
      Animated.parallel([
        Animated.timing(cardFade, { toValue: 1, duration: 340, useNativeDriver: true }),
        Animated.spring(cardScale, { toValue: 1, friction: 7, tension: 80, useNativeDriver: true }),
      ]).start();
    }, 160);
    return () => clearTimeout(delay);
  }, [cardFade, cardScale]);

  const rows = BIO_ROWS.filter((row) => row.value !== null && row.value.trim() !== '');

  return (
    <StepLayout footer={<PrimaryButton label="Start this road" onPress={onContinue} />}>
      <View style={styles.center}>
        <Image source={ZOE_PHOTO} style={styles.photo} accessibilityLabel="Zoe Frank" />
        <Text style={styles.name}>Zoe Frank</Text>
      </View>
      {rows.length > 0 ? (
        <Animated.View style={[styles.card, { opacity: cardFade, transform: [{ scale: cardScale }] }]}>
          {rows.map((row, index) => (
            <View key={row.key} style={[styles.row, index > 0 && styles.rowBorder]}>
              <Text style={styles.rowKey}>{row.key}</Text>
              <Text style={styles.rowValue}>{row.value}</Text>
            </View>
          ))}
        </Animated.View>
      ) : null}
    </StepLayout>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', marginBottom: spacing.xl },
  photo: {
    width: 140,
    height: 140,
    borderRadius: 70,
    backgroundColor: colors.surface,
  },
  name: {
    marginTop: spacing.md,
    fontSize: 28,
    fontWeight: '800',
    lineHeight: 36,
    color: colors.white,
    textAlign: 'center',
  },
  // we-can-train `pillarCard`.
  card: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  row: {
    minHeight: 54,
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
  },
  rowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  rowKey: { fontSize: 15, lineHeight: 22, fontWeight: '500', color: colors.textSecondary },
  rowValue: {
    flexShrink: 1,
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '600',
    color: colors.textPrimary,
    textAlign: 'right',
  },
});
