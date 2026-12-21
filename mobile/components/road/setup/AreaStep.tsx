import type { ComponentProps } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import type { AreaOption, PhraseOption, StruggleArea } from '@/lib/road/types';
import { colors } from '@/lib/theme';
import { PrimaryButton, StepLayout } from './ui';

type IconName = ComponentProps<typeof Ionicons>['name'];

const ICON: Record<StruggleArea, IconName> = {
  before_races: 'moon-outline',
  during_races: 'stopwatch-outline',
  believing: 'shield-checkmark-outline',
  training_life: 'calendar-outline',
};

/** The phrase shown on each tile: one of Zoe's phrases from that area, picked by topic. */
const EXAMPLE_TOPIC: Record<StruggleArea, string> = {
  before_races: 'Nerves',
  during_races: 'Resilience',
  believing: 'Confidence',
  training_life: 'Motivation',
};

type Props = {
  areas: AreaOption[];
  /** Zoe's phrases the athlete can see (adult-hidden topics already removed). */
  phrases: PhraseOption[];
  selected: StruggleArea | null;
  onSelect: (area: StruggleArea) => void;
  onContinue: () => void;
};

/** Four tiles, each with one of Zoe's phrases, so a runner recognizes the area instead of guessing what it means. */
export function AreaStep({ areas, phrases, selected, onSelect, onContinue }: Props) {
  const exampleFor = (area: AreaOption): string | null =>
    phrases.find((p) => p.topic === EXAMPLE_TOPIC[area.key])?.text ?? phrases.find((p) => area.topics.includes(p.topic))?.text ?? null;

  return (
    <StepLayout
      title="Where is it hardest for you?"
      footer={<PrimaryButton label="Continue" onPress={onContinue} disabled={!selected} />}
    >
      <View style={styles.grid}>
        {areas.map((area) => {
          const on = selected === area.key;
          const example = exampleFor(area);
          return (
            <TouchableOpacity
              key={area.key}
              style={[styles.tile, on && styles.tileOn]}
              activeOpacity={0.8}
              onPress={() => {
                Haptics.selectionAsync();
                onSelect(area.key);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
            >
              <Ionicons name={ICON[area.key] ?? 'ellipse-outline'} size={22} color={on ? colors.accentLight : colors.textSecondary} />
              <Text style={styles.label}>{area.label}</Text>
              {example ? (
                <Text style={styles.example} numberOfLines={3}>
                  {`\u201C${example}\u201D`}
                </Text>
              ) : null}
            </TouchableOpacity>
          );
        })}
      </View>
    </StepLayout>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  // Same rim and selected state as the intake option rows.
  tile: {
    width: '47.5%',
    flexGrow: 1,
    minHeight: 132,
    gap: 8,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tileOn: { borderColor: colors.accent, backgroundColor: colors.accentSubtle },
  label: { fontSize: 17, lineHeight: 22, fontWeight: '700', color: colors.textPrimary },
  example: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: colors.textSecondary },
});
