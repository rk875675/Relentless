import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import type { EventGroup, RoadCatalog } from '@/lib/road/types';
import { colors } from '@/lib/theme';
import { EventGroupIcon } from './EventGroupIcons';
import { ErrorNote, OptionButton, PrimaryButton, StepLayout } from './ui';

const OUT_MS = 140;
const IN_MS = 220;

export type EventStepHandle = {
  /** Events beat → groups beat. True when this page handled Back. */
  consumeBack: () => boolean;
};

type Props = {
  catalog: RoadCatalog;
  eventGroup: EventGroup | null;
  event: string | null;
  /** Sets the picked group and event together; null means nothing is picked. */
  onChange: (group: EventGroup | null, event: string | null) => void;
  onContinue: () => void;
  /** Track & Field one-time prompt: adds the "Sprints, jumps, or throws" row. */
  showNotDistanceRow?: boolean;
  onNotDistance?: () => void;
  notDistanceBusy?: boolean;
  error?: string | null;
};

/**
 * Two beats on one page: pick a group, then that group's events replace the tiles.
 * Back (in-page, progress bar, or swipe) returns to the groups so a different one can be picked.
 * On the groups beat, tapping the selected group unselects it (same as the other intake pages).
 * Continue needs a group and one of its events (or "Sprints, jumps, or throws" on the Track & Field prompt).
 */
export const EventStep = forwardRef<EventStepHandle, Props>(function EventStep(
  {
    catalog,
    eventGroup,
    event,
    onChange,
    onContinue,
    showNotDistanceRow,
    onNotDistance,
    notDistanceBusy,
    error,
  },
  ref,
) {
  const [notDistance, setNotDistance] = useState(false);
  const openGroup = catalog.event_groups.find((g) => g.key === eventGroup) ?? null;
  const [beat, setBeat] = useState<'groups' | 'events'>(openGroup ? 'events' : 'groups');
  const fade = useRef(new Animated.Value(1)).current;
  const x = useRef(new Animated.Value(0)).current;
  const moving = useRef(false);
  const beatRef = useRef(beat);
  beatRef.current = beat;
  const eventGroupRef = useRef(eventGroup);
  eventGroupRef.current = eventGroup;
  const busyRef = useRef(!!notDistanceBusy);
  busyRef.current = !!notDistanceBusy;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const play = (next: 'groups' | 'events', dir: 1 | -1) => {
    if (moving.current) return;
    moving.current = true;
    Animated.parallel([
      Animated.timing(fade, { toValue: 0, duration: OUT_MS, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      Animated.timing(x, { toValue: dir * -18, duration: OUT_MS, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]).start(({ finished }) => {
      if (!finished) {
        moving.current = false;
        return;
      }
      setBeat(next);
      x.setValue(dir * 18);
      Animated.parallel([
        Animated.timing(fade, { toValue: 1, duration: IN_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.timing(x, { toValue: 0, duration: IN_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]).start(() => {
        moving.current = false;
      });
    });
  };

  const tapGroup = (group: EventGroup) => {
    if (notDistanceBusy || moving.current) return;
    setNotDistance(false);
    if (eventGroup === group) {
      onChange(null, null);
      return;
    }
    onChange(group, null);
    play('events', 1);
  };

  const goToGroups = () => {
    if (beatRef.current !== 'events') return false;
    if (busyRef.current || moving.current) return true;
    onChangeRef.current(eventGroupRef.current, null);
    play('groups', -1);
    return true;
  };

  useImperativeHandle(ref, () => ({ consumeBack: goToGroups }));

  const tapNotDistance = () => {
    if (notDistanceBusy || moving.current) return;
    if (!notDistance) onChange(null, null);
    setNotDistance(!notDistance);
  };

  const canContinue = notDistance || (!!openGroup && !!event && openGroup.events.includes(event));
  const showingEvents = beat === 'events' && !!openGroup;

  return (
    <StepLayout
      title="What do you run?"
      footer={
        <PrimaryButton
          label="Continue"
          onPress={notDistance ? () => onNotDistance?.() : onContinue}
          disabled={!canContinue}
          loading={notDistanceBusy}
        />
      }
    >
      <Animated.View style={{ opacity: fade, transform: [{ translateX: x }] }}>
        {showingEvents && openGroup ? (
          <View>
            <TouchableOpacity
              style={styles.backRow}
              onPress={() => {
                Haptics.selectionAsync();
                goToGroups();
              }}
              accessibilityRole="button"
              accessibilityLabel="Back to event groups"
            >
              <Ionicons name="chevron-back" size={18} color={colors.textSecondary} />
              <Text style={styles.backLabel}>{openGroup.label}</Text>
            </TouchableOpacity>
            <View style={styles.eventGrid}>
              {openGroup.events.map((name) => {
                const on = event === name;
                return (
                  <TouchableOpacity
                    key={name}
                    style={[styles.event, on && styles.eventOn]}
                    onPress={() => {
                      Haptics.selectionAsync();
                      onChange(openGroup.key, on ? null : name);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                  >
                    <Text style={[styles.eventText, on && styles.eventTextOn]}>{name}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        ) : (
          <View>
            <View style={styles.tileGrid}>
              {catalog.event_groups.map((group) => {
                const on = eventGroup === group.key && !notDistance;
                return (
                  <TouchableOpacity
                    key={group.key}
                    style={[styles.tile, on && styles.tileOn]}
                    activeOpacity={0.8}
                    onPress={() => {
                      Haptics.selectionAsync();
                      tapGroup(group.key);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                  >
                    <View style={styles.tileIcon}>
                      <EventGroupIcon group={group.key} color={on ? colors.accentLight : colors.textSecondary} />
                    </View>
                    <Text style={[styles.tileLabel, on && styles.tileLabelOn]}>{group.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {showNotDistanceRow ? (
              <View style={styles.notDistance}>
                <OptionButton label="Sprints, jumps, or throws" selected={notDistance} onPress={tapNotDistance} />
              </View>
            ) : null}
          </View>
        )}
      </Animated.View>
      {error ? <ErrorNote message={error} /> : null}
    </StepLayout>
  );
});

const styles = StyleSheet.create({
  tileGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  tile: {
    width: '47.5%',
    flexGrow: 1,
    minHeight: 118,
    gap: 10,
    paddingVertical: 18,
    paddingHorizontal: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileOn: { borderColor: colors.accent, backgroundColor: colors.accentSubtle },
  tileIcon: { height: 44, alignItems: 'center', justifyContent: 'center' },
  tileLabel: { fontSize: 16, lineHeight: 21, fontWeight: '700', color: colors.textPrimary, textAlign: 'center' },
  tileLabelOn: { color: colors.accentLight },
  notDistance: { marginTop: 12 },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    marginBottom: 16,
    paddingVertical: 4,
  },
  backLabel: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  eventGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  event: {
    width: '47.5%',
    flexGrow: 1,
    minHeight: 56,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingVertical: 14,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eventOn: { borderColor: colors.accent, backgroundColor: colors.accentSubtle },
  eventText: { fontSize: 16, fontWeight: '700', color: colors.textSecondary, textAlign: 'center' },
  eventTextOn: { color: colors.accentLight },
});
