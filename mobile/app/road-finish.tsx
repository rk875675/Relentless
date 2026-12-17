// Finish your road: hard days, transition, biggest meet (docs/PRD_zoe_road.md sections 2 and 4).

import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RecalibrationView } from '@/components/road/RecalibrationView';
import { formatMeetDate } from '@/components/road/setup/MeetFormSheet';
import { ErrorNote, OptionButton, PrimaryButton, stepStyles } from '@/components/road/setup/ui';
import { finishRoadSetup } from '@/lib/road/api';
import { setRoadResponse, useRoadState } from '@/lib/road/state';
import type { ActiveRoad, Meet, Recalibration } from '@/lib/road/types';
import { colors, spacing } from '@/lib/theme';

const WEEKDAYS: { value: number; label: string }[] = [
  { value: 0, label: 'Mon' },
  { value: 1, label: 'Tue' },
  { value: 2, label: 'Wed' },
  { value: 3, label: 'Thu' },
  { value: 4, label: 'Fri' },
  { value: 5, label: 'Sat' },
  { value: 6, label: 'Sun' },
];

const TRANSITION: { value: boolean; label: string }[] = [
  { value: true, label: 'Yes' },
  { value: false, label: 'No' },
];

function errorText(err: unknown): string {
  if (err instanceof Error && err.message.trim().length > 0) return err.message;
  return 'Something went wrong. Please try again.';
}

function meetOptionLabel(meet: Meet): string {
  const name = meet.name ?? (meet.kind === 'time_trial' ? '[Time trial]' : '[Meet]');
  return `${name} · ${formatMeetDate(meet.date)}`;
}

function BackButton() {
  const router = useRouter();
  return (
    <TouchableOpacity
      style={styles.back}
      hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
      onPress={() => {
        if (router.canGoBack()) router.back();
        else router.replace('/(tabs)' as any);
      }}
      accessibilityRole="button"
      accessibilityLabel="Back"
    >
      <Ionicons name="chevron-back" size={30} color={colors.accentLight} />
      <Text style={styles.backText}>Back</Text>
    </TouchableOpacity>
  );
}

function FinishForm({ road }: { road: ActiveRoad }) {
  const router = useRouter();
  const [hardDays, setHardDays] = useState<number[]>([]);
  const [transition, setTransition] = useState<boolean | null>(null);
  const [bigMeetId, setBigMeetId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recalibration, setRecalibration] = useState<Recalibration | null>(null);
  const savingRef = useRef(false);
  const mounted = useRef(true);

  const upcoming = road.meets.filter((m) => m.days_until >= 0);
  const showBig = upcoming.length >= 2;
  const selectedBig = showBig && bigMeetId && upcoming.some((m) => m.id === bigMeetId) ? bigMeetId : null;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const done = () => {
    router.replace('/(tabs)' as any);
  };

  const toggleDay = (day: number) => {
    if (savingRef.current) return;
    void Haptics.selectionAsync();
    setHardDays((prev) => {
      const next = prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day];
      next.sort((a, b) => a - b);
      return next;
    });
  };

  const save = async () => {
    if (transition === null || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const resp = await finishRoadSetup({
        hard_days: hardDays,
        transition,
        big_meet_id: selectedBig,
      });
      setRoadResponse(resp.road);
      if (!mounted.current) return;
      if (resp.recalibration) setRecalibration(resp.recalibration);
      else done();
    } catch (err) {
      if (mounted.current) setError(errorText(err));
    } finally {
      savingRef.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.backWrap}>
        <BackButton />
      </View>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.title}>[Finish your road]</Text>

        <Text style={styles.question}>Which days are your hard workouts?</Text>
        <View style={styles.chips}>
          {WEEKDAYS.map((day) => {
            const selected = hardDays.includes(day.value);
            return (
              <TouchableOpacity
                key={day.value}
                style={[styles.chip, selected && styles.chipOn]}
                onPress={() => toggleDay(day.value)}
                disabled={saving}
                accessibilityRole="button"
                accessibilityState={{ selected }}
              >
                <Text style={[styles.chipText, selected && styles.chipTextOn]}>{day.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={[styles.question, styles.later]}>Are you in a transition?</Text>
        <Text style={styles.helper}>(transferring, new team, last season)</Text>
        <View style={stepStyles.group}>
          {TRANSITION.map((opt) => (
            <OptionButton
              key={opt.label}
              label={opt.label}
              selected={transition === opt.value}
              onPress={() => {
                if (savingRef.current) return;
                setTransition(opt.value);
              }}
            />
          ))}
        </View>

        {showBig ? (
          <>
            <Text style={[styles.question, styles.later]}>Which meet matters most to you?</Text>
            <View style={stepStyles.group}>
              <OptionButton label="None" selected={selectedBig === null} onPress={() => setBigMeetId(null)} />
              {upcoming.map((meet) => (
                <OptionButton
                  key={meet.id}
                  label={meetOptionLabel(meet)}
                  selected={selectedBig === meet.id}
                  onPress={() => setBigMeetId(meet.id)}
                />
              ))}
            </View>
          </>
        ) : null}
      </ScrollView>
      <View style={styles.footer}>
        {error ? <ErrorNote message={error} /> : null}
        <PrimaryButton
          label="Save"
          onPress={() => void save()}
          disabled={transition === null}
          loading={saving}
        />
      </View>
      {recalibration ? (
        <RecalibrationView
          recalibration={recalibration}
          onDone={() => {
            setRecalibration(null);
            done();
          }}
        />
      ) : null}
    </SafeAreaView>
  );
}

export default function RoadFinishScreen() {
  const router = useRouter();
  const { response, hydrated } = useRoadState();
  const road = response?.state === 'active' ? response.road : null;
  const left = useRef(false);

  useEffect(() => {
    if (!hydrated || road || left.current) return;
    left.current = true;
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)' as any);
  }, [hydrated, road, router]);

  if (!road) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.accentLight} />
      </View>
    );
  }

  return <FinishForm road={road} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  loading: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backWrap: { paddingHorizontal: spacing.xl, paddingTop: spacing.xs },
  back: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start' },
  backText: { fontSize: 17, fontWeight: '600', color: colors.accentLight, marginLeft: -1 },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
  },
  title: {
    fontSize: 26,
    fontWeight: '800',
    color: colors.white,
    lineHeight: 36,
    textAlign: 'center',
    marginBottom: spacing.lg,
  },
  question: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.white,
    lineHeight: 30,
    textAlign: 'center',
    marginBottom: spacing.md,
  },
  later: { marginTop: spacing.xl },
  helper: {
    fontSize: 15,
    lineHeight: 22,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: -spacing.sm,
    marginBottom: spacing.md,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  chip: {
    minWidth: 64,
    height: 44,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipOn: {
    borderWidth: 1.5,
    borderColor: colors.accent,
    backgroundColor: colors.accentSubtle,
  },
  chipText: { fontSize: 14, fontWeight: '600', color: colors.textSecondary },
  chipTextOn: { color: colors.accentLight, fontWeight: '700' },
  footer: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xl,
  },
});
