import type { ReactNode } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing } from '@/lib/theme';

type Props = {
  step: number;
  total: number;
  onBack?: () => void;
  /** Fills the empty slot right of the bar (the road onboarding's hidden R Score). */
  right?: ReactNode;
};

export function ProgressBar({ step, total, onBack, right }: Props) {
  const router = useRouter();
  const pct = Math.min(Math.max(step / total, 0), 1) * 100;
  const showBack = step >= 1;

  return (
    <View style={styles.container}>
      {showBack ? (
        <TouchableOpacity onPress={onBack ?? (() => router.back())} style={styles.backBtn} hitSlop={12}>
          <Ionicons name="chevron-back" size={22} color={colors.textSecondary} />
        </TouchableOpacity>
      ) : (
        <View style={styles.placeholder} />
      )}
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${pct}%` }]} />
      </View>
      {right ? <View style={styles.right}>{right}</View> : <View style={styles.placeholder} />}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  backBtn: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholder: { width: 28 },
  // Fixed row height: a slightly taller child overlaps the padding instead of pushing the screen down.
  right: { minWidth: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  track: {
    flex: 1,
    height: 3,
    backgroundColor: colors.border,
    borderRadius: 1.5,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    backgroundColor: colors.accent,
    borderRadius: 1.5,
  },
});
