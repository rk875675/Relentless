// Shared building blocks for the road setup steps. Same look as app/(onboarding)/onboarding-intake.tsx.

import { type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { colors, spacing } from '@/lib/theme';

export type FlowMode = 'onboarding' | 'migrated' | 'switched';

type LayoutProps = {
  title?: string;
  subtitle?: string;
  children?: ReactNode;
  footer?: ReactNode;
  /** Vertically center short content (intake style). Long, growing lists use 'top'. */
  align?: 'center' | 'top';
};

/** Scrollable body + pinned footer. The flow supplies the progress bar and the transition wrapper. */
export function StepLayout({ title, subtitle, children, footer, align = 'center' }: LayoutProps) {
  return (
    <View style={styles.root}>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={[styles.scroll, align === 'center' ? styles.scrollCenter : styles.scrollTop]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {title ? <Text style={styles.title}>{title}</Text> : null}
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        {children}
      </ScrollView>
      {footer ? <View style={styles.footer}>{footer}</View> : null}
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

export function ErrorNote({ message }: { message: string }) {
  return <Text style={styles.error}>{message}</Text>;
}

export const stepStyles = StyleSheet.create({
  group: { gap: 12 },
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
  root: { flex: 1, paddingHorizontal: spacing.xl },
  flex: { flex: 1 },
  scroll: { flexGrow: 1, paddingBottom: spacing.md },
  scrollCenter: { justifyContent: 'center' },
  scrollTop: { justifyContent: 'flex-start', paddingTop: spacing.md },
  title: {
    fontSize: 26,
    fontWeight: '800',
    color: colors.white,
    lineHeight: 36,
    textAlign: 'center',
    marginBottom: spacing.xl,
  },
  subtitle: {
    fontSize: 15,
    color: colors.textSecondary,
    lineHeight: 22,
    textAlign: 'center',
    marginTop: -spacing.md,
    marginBottom: spacing.lg,
  },
  footer: { paddingBottom: spacing.xl, paddingTop: spacing.sm },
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
  error: { fontSize: 14, color: colors.error, textAlign: 'center', marginTop: spacing.sm },
});
