import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { colors } from '@/lib/theme';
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

/**
 * The four groups are intake-style option rows (gap 12). Tapping a group opens its events as a compact
 * two-column chip grid right under it; the group holding the chosen event shows the selected state.
 */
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
          const hasPick = eventGroup === group.key && !!event;
          return (
            <View key={group.key}>
              <TouchableOpacity
                style={[styles.row, hasPick && styles.rowActive]}
                onPress={() => {
                  Haptics.selectionAsync();
                  setOpen(isOpen ? null : group.key);
                }}
                accessibilityRole="button"
                accessibilityState={{ expanded: isOpen }}
              >
                <Text style={[styles.rowText, hasPick && styles.rowTextActive]}>{group.label}</Text>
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
          <TouchableOpacity
            style={styles.row}
            disabled={notDistanceBusy}
            onPress={() => {
              Haptics.selectionAsync();
              onNotDistance?.();
            }}
            accessibilityRole="button"
          >
            {notDistanceBusy ? (
              <ActivityIndicator size="small" color={colors.textSecondary} />
            ) : (
              <Text style={styles.rowText}>Sprints, jumps, or throws</Text>
            )}
          </TouchableOpacity>
        ) : null}
      </View>
      {error ? <ErrorNote message={error} /> : null}
    </StepLayout>
  );
}

const styles = StyleSheet.create({
  // Same as the intake option row.
  row: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingVertical: 16,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowActive: { borderColor: colors.accent, backgroundColor: colors.accentSubtle },
  rowText: { fontSize: 16, fontWeight: '600', color: colors.textSecondary, textAlign: 'center' },
  rowTextActive: { color: colors.accentLight },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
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
  chipText: { fontSize: 15, fontWeight: '600', color: colors.textSecondary },
  chipTextSelected: { color: colors.accentLight },
});
