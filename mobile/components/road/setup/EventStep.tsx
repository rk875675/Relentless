import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, spacing } from '@/lib/theme';
import type { EventGroup, RoadCatalog } from '@/lib/road/types';
import { ErrorNote, PrimaryButton, StepLayout, stepStyles } from './ui';

type Props = {
  catalog: RoadCatalog;
  eventGroup: EventGroup | null;
  event: string | null;
  onSelect: (group: EventGroup, event: string) => void;
  onContinue: () => void;
  /** Track & Field one-time prompt: adds the "Sprints, jumps, or throws" row. */
  showNotDistanceRow?: boolean;
  onNotDistance?: () => void;
  notDistanceBusy?: boolean;
  error?: string | null;
};

export function EventStep({
  catalog,
  eventGroup,
  event,
  onSelect,
  onContinue,
  showNotDistanceRow,
  onNotDistance,
  notDistanceBusy,
  error,
}: Props) {
  const [open, setOpen] = useState<EventGroup | null>(eventGroup);

  return (
    <StepLayout
      title="What do you run?"
      align="top"
      footer={<PrimaryButton label="Continue" onPress={onContinue} disabled={!event || notDistanceBusy} />}
    >
      <View style={stepStyles.group}>
        {catalog.event_groups.map((group) => {
          const isOpen = open === group.key;
          return (
            <View key={group.key} style={stepStyles.card}>
              <TouchableOpacity
                style={styles.header}
                activeOpacity={0.8}
                onPress={() => {
                  Haptics.selectionAsync();
                  setOpen(isOpen ? null : group.key);
                }}
                accessibilityRole="button"
                accessibilityState={{ expanded: isOpen }}
              >
                <Text style={[styles.headerText, isOpen && styles.headerTextOpen]}>{group.label}</Text>
                <Ionicons
                  name={isOpen ? 'chevron-down' : 'chevron-forward'}
                  size={18}
                  color={isOpen ? colors.textPrimary : colors.textMuted}
                />
              </TouchableOpacity>
              {isOpen ? (
                <View style={styles.grid}>
                  {group.events.map((name) => {
                    const selected = eventGroup === group.key && event === name;
                    return (
                      <TouchableOpacity
                        key={name}
                        style={[styles.chip, selected && styles.chipSelected]}
                        onPress={() => {
                          Haptics.selectionAsync();
                          onSelect(group.key, name);
                        }}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                      >
                        <Text style={[styles.chipText, selected && styles.chipTextSelected]} numberOfLines={1}>
                          {name}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ) : null}
            </View>
          );
        })}

        {showNotDistanceRow ? (
          <View style={stepStyles.card}>
            <TouchableOpacity
              style={styles.header}
              activeOpacity={0.8}
              disabled={notDistanceBusy}
              onPress={() => {
                Haptics.selectionAsync();
                onNotDistance?.();
              }}
              accessibilityRole="button"
            >
              <Text style={styles.headerText}>Sprints, jumps, or throws</Text>
              {notDistanceBusy ? (
                <ActivityIndicator size="small" color={colors.textSecondary} />
              ) : (
                <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
              )}
            </TouchableOpacity>
          </View>
        ) : null}
      </View>
      {error ? <ErrorNote message={error} /> : null}
    </StepLayout>
  );
}

const styles = StyleSheet.create({
  header: {
    height: 52,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerText: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.textPrimary },
  headerTextOpen: { fontWeight: '700' },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 12,
    paddingBottom: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  chip: {
    width: '48.5%',
    flexGrow: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
  chipSelected: { borderWidth: 1.5, borderColor: colors.accent, backgroundColor: colors.accentSubtle },
  chipText: { fontSize: 14, fontWeight: '600', color: colors.textSecondary },
  chipTextSelected: { color: colors.accentLight, fontWeight: '700' },
});
