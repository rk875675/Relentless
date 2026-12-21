// Shared building blocks for the road setup steps. Every value here is copied from
// app/(onboarding)/onboarding-intake.tsx (layout, type, option rows, Continue button) and
// app/(onboarding)/sport-selection.tsx (title + hint for long lists):
//   inner      flex 1, space-between, paddingHorizontal spacing.xl
//   topSection flex 1, content centered and fixed (scrolls only as a safety net when it cannot fit)
//   title      26 / 800 / lineHeight 36, centered, marginBottom spacing.xl (lineHeight 34 + marginBottom spacing.sm with a hint)
//   hint       13 / 600 / colors.textMuted, centered, marginBottom spacing.lg
//   option     border 1 colors.border, radius 12, paddingVertical 16, centered 16 / 600 textSecondary, gap 12
//   selected   borderColor accent, bg accentSubtle, text accentLight
//   button     bg accent, radius 12, paddingVertical 16, 16 / 700 white, disabled opacity 0.4, bottom paddingBottom spacing.xl
//   haptics    selectionAsync on option tap, impactAsync(Light) on Continue

import { useState, type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { colors, spacing } from '@/lib/theme';

export type FlowMode = 'onboarding' | 'migrated' | 'switched';

type LayoutProps = {
  title?: string;
  subtitle?: string;
  children?: ReactNode;
  footer?: ReactNode;
};

/**
 * Body + pinned footer. Every question is a fixed, vertically centered body: no scrolling and no bounce,
 * so the answer choices never move. Only as a safety net (very small phones, long meet lists) does the body
 * fall back to scrolling, and only when the measured content is taller than the space it has.
 * The flow supplies the progress bar and the transition wrapper.
 */
export function StepLayout({ title, subtitle, children, footer }: LayoutProps) {
  const [available, setAvailable] = useState(0);
  const [content, setContent] = useState(0);
  const overflows = available > 0 && content > available + 1;
  return (
    <View style={styles.inner}>
      <View style={styles.topSection} onLayout={(e) => setAvailable(e.nativeEvent.layout.height)}>
        <ScrollView
          style={styles.flex}
          contentContainerStyle={[styles.scroll, styles.scrollCenter]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          scrollEnabled={overflows}
          bounces={false}
          alwaysBounceVertical={false}
          overScrollMode="never"
          onContentSizeChange={(_w, h) => setContent(h)}
        >
          {title ? <Text style={[styles.title, subtitle ? styles.titleWithHint : null]}>{title}</Text> : null}
          {subtitle ? <Text style={styles.hint}>{subtitle}</Text> : null}
          {children}
        </ScrollView>
      </View>
      {footer ? <View style={styles.bottom}>{footer}</View> : null}
    </View>
  );
}

type ButtonProps = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
};

export function PrimaryButton({ label, onPress, disabled, loading }: ButtonProps) {
  const off = disabled || loading;
  return (
    <TouchableOpacity
      style={[styles.button, off && styles.buttonDisabled]}
      disabled={off}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress();
      }}
      accessibilityRole="button"
    >
      {loading ? <ActivityIndicator color={colors.white} /> : <Text style={styles.buttonText}>{label}</Text>}
    </TouchableOpacity>
  );
}

export function TextLinkButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <TouchableOpacity style={styles.link} onPress={onPress} accessibilityRole="button" hitSlop={8}>
      <Text style={styles.linkText}>{label}</Text>
    </TouchableOpacity>
  );
}

type OptionProps = {
  label: string;
  selected: boolean;
  onPress: () => void;
};

/** Full-width choice, the intake `optionBtn`. */
export function OptionButton({ label, selected, onPress }: OptionProps) {
  return (
    <TouchableOpacity
      style={[styles.option, selected && styles.optionActive]}
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityState={{ selected }}
    >
      <Text style={[styles.optionText, selected && styles.optionTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

/** Compact two-column choice: the exact chip of the "What do you run?" sub-events (EventStep). Wraps long labels. */
export function ChipButton({ label, selected, onPress, hidden = false }: OptionProps & { hidden?: boolean }) {
  if (hidden) {
    // An empty slot: same size as a chip, invisible and inert.
    return (
      <View style={[styles.chip, styles.chipHidden]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Text style={styles.chipText}>{label}</Text>
      </View>
    );
  }
  return (
    <TouchableOpacity
      style={[styles.chip, selected && styles.chipSelected]}
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityState={{ selected }}
    >
      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
    </TouchableOpacity>
  );
}

export function ErrorNote({ message }: { message: string }) {
  return <Text style={styles.error}>{message}</Text>;
}

export const stepStyles = StyleSheet.create({
  /** The intake option list: `options: { gap: 12 }`. */
  group: { gap: 12 },
  /** Wrapping container for `ChipButton`s (EventStep's sub-event grid). */
  chipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.5,
    color: colors.textMuted,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
  },
});

const styles = StyleSheet.create({
  inner: { flex: 1, justifyContent: 'space-between', paddingHorizontal: spacing.xl },
  topSection: { flex: 1 },
  flex: { flex: 1 },
  scroll: { flexGrow: 1 },
  scrollCenter: { justifyContent: 'center', paddingVertical: spacing.sm },
  title: {
    fontSize: 26,
    fontWeight: '800',
    color: colors.white,
    lineHeight: 36,
    textAlign: 'center',
    marginBottom: spacing.xl,
  },
  titleWithHint: { lineHeight: 34, marginBottom: spacing.sm },
  hint: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textMuted,
    textAlign: 'center',
    marginBottom: spacing.lg,
  },
  bottom: { paddingTop: spacing.sm, paddingBottom: spacing.xl },
  button: {
    backgroundColor: colors.accent,
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 52,
  },
  buttonDisabled: { opacity: 0.4 },
  buttonText: { color: colors.white, fontSize: 16, fontWeight: '700' },
  link: { alignItems: 'center', paddingTop: spacing.md },
  linkText: { color: colors.textSecondary, fontSize: 15, fontWeight: '600' },
  option: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingVertical: 16,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  optionActive: { borderColor: colors.accent, backgroundColor: colors.accentSubtle },
  optionText: { fontSize: 16, fontWeight: '600', color: colors.textSecondary, textAlign: 'center' },
  optionTextActive: { color: colors.accentLight },
  chip: {
    width: '48.5%',
    flexGrow: 1,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingVertical: 12,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipSelected: { borderColor: colors.accent, backgroundColor: colors.accentSubtle },
  chipHidden: { opacity: 0 },
  chipText: { fontSize: 15, fontWeight: '600', color: colors.textSecondary, textAlign: 'center' },
  chipTextSelected: { color: colors.accentLight },
  error: { fontSize: 14, color: colors.error, textAlign: 'center', marginTop: spacing.sm },
});
