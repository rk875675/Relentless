// Meets & races: upcoming list, add/edit/delete, past reflections (docs/PRD_zoe_road.md sections 4–5).

import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RecalibrationView } from '@/components/road/RecalibrationView';
import { formatMeetDate } from '@/components/road/setup/MeetFormSheet';
import { MAX_MEETS, MeetFormSheet } from '@/components/road/setup/MeetsStep';
import { stepStyles } from '@/components/road/setup/ui';
import { createRoadMeet, deleteRoadMeet, updateRoadMeet } from '@/lib/road/api';
import { MEET_GOLD } from '@/lib/road/colors';
import { setRoadResponse, useRoadState } from '@/lib/road/state';
import type { ActiveRoad, Meet, MeetInput, Recalibration } from '@/lib/road/types';
import { colors, spacing } from '@/lib/theme';

type SheetState = { id: string | null };

function errorText(err: unknown): string {
  if (err instanceof Error && err.message.trim().length > 0) return err.message;
  return 'Something went wrong. Please try again.';
}

function meetName(meet: Pick<Meet, 'kind' | 'name'>): string {
  return meet.name ?? (meet.kind === 'time_trial' ? '[Time trial]' : '[Meet]');
}

/** Passed, unreflected, and still inside the 7-day window the server uses for pending_reflection. */
function canReflect(meet: Meet): boolean {
  return meet.days_until < 0 && meet.days_until >= -7 && !meet.reflected;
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

function MeetsBody({ road }: { road: ActiveRoad }) {
  const router = useRouter();
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recalibration, setRecalibration] = useState<Recalibration | null>(null);
  const busyRef = useRef(false);
  const mounted = useRef(true);
  const recalTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const upcoming = road.meets.filter((m) => m.days_until >= 0);
  const past = road.meets.filter((m) => m.days_until < 0).reverse();
  const canAdd = road.meets.length < MAX_MEETS;
  const editingMeet = sheet?.id ? road.meets.find((m) => m.id === sheet.id) ?? null : null;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (recalTimer.current) clearTimeout(recalTimer.current);
    };
  }, []);

  useEffect(() => {
    if (sheet?.id && !road.meets.some((m) => m.id === sheet.id)) {
      setSheet(null);
      setError(null);
    }
  }, [sheet, road.meets]);

  // The form sheet is a Modal that has just closed; iOS can drop a second Modal presented in the same moment,
  // so the before/after view waits for the sheet's dismissal to finish.
  const showRecalibration = (r: Recalibration) => {
    if (recalTimer.current) clearTimeout(recalTimer.current);
    recalTimer.current = setTimeout(() => {
      if (mounted.current) setRecalibration(r);
    }, 450);
  };

  const openSheet = (id: string | null) => {
    if (busyRef.current) return;
    setError(null);
    setSheet({ id });
  };

  const closeSheet = () => {
    if (busyRef.current) return;
    setSheet(null);
    setError(null);
  };

  const save = async (input: MeetInput) => {
    if (!sheet || busyRef.current) return;
    const id = sheet.id;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const resp = id ? await updateRoadMeet(id, input) : await createRoadMeet(input);
      setRoadResponse(resp.road);
      if (!mounted.current) return;
      setSheet(null);
      if (resp.recalibration) showRecalibration(resp.recalibration);
    } catch (err) {
      if (mounted.current) setError(errorText(err));
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const remove = async (id: string) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const resp = await deleteRoadMeet(id);
      setRoadResponse(resp.road);
      if (!mounted.current) return;
      setSheet(null);
      if (resp.recalibration) showRecalibration(resp.recalibration);
    } catch (err) {
      if (mounted.current) setError(errorText(err));
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const askDelete = () => {
    if (!sheet?.id || busyRef.current) return;
    const id = sheet.id;
    Alert.alert('[Delete this meet?]', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void remove(id) },
    ]);
  };

  const showSheet = sheet !== null && (sheet.id === null || editingMeet !== null);

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.backWrap}>
        <BackButton />
      </View>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.title}>Meets & races</Text>
        {road.meets.length === 0 ? (
          <Text style={styles.empty}>[No meets yet. Add your next meet or a time trial.]</Text>
        ) : null}

        {upcoming.length > 0 || canAdd ? (
          <View style={stepStyles.card}>
            {upcoming.map((meet, index) => (
              <View key={meet.id} style={[styles.row, index > 0 && styles.rowBorder]}>
                <TouchableOpacity
                  style={styles.rowMain}
                  activeOpacity={0.7}
                  onPress={() => openSheet(meet.id)}
                  accessibilityRole="button"
                >
                  <Ionicons name="flag" size={16} color={MEET_GOLD} />
                  <Text style={styles.name} numberOfLines={1}>
                    {meetName(meet)}
                  </Text>
                  <View style={styles.meta}>
                    <Text style={styles.days}>{`${meet.days_until}d`}</Text>
                    <Text style={styles.date}>{formatMeetDate(meet.date)}</Text>
                  </View>
                </TouchableOpacity>
              </View>
            ))}
            {canAdd ? (
              <TouchableOpacity
                style={[styles.row, styles.addRow, upcoming.length > 0 && styles.rowBorder]}
                activeOpacity={0.7}
                onPress={() => {
                  void Haptics.selectionAsync();
                  openSheet(null);
                }}
                accessibilityRole="button"
              >
                <Ionicons name="add" size={18} color={colors.accentLight} />
                <Text style={styles.addText}>Add a meet or race</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        {past.length > 0 ? (
          <>
            <Text style={stepStyles.sectionLabel}>Past</Text>
            <View style={stepStyles.card}>
              {past.map((meet, index) => (
                <View key={meet.id} style={[styles.row, index > 0 && styles.rowBorder]}>
                  <View style={styles.rowMain}>
                    <Ionicons name="flag" size={16} color={MEET_GOLD} />
                    <Text style={styles.name} numberOfLines={1}>
                      {meetName(meet)}
                    </Text>
                    <Text style={styles.date}>{formatMeetDate(meet.date)}</Text>
                  </View>
                  {canReflect(meet) ? (
                    <TouchableOpacity
                      onPress={() =>
                        router.push(`/road-reflection?meetId=${encodeURIComponent(meet.id)}` as any)
                      }
                      hitSlop={8}
                      accessibilityRole="button"
                    >
                      <Text style={styles.reflect}>Reflect</Text>
                    </TouchableOpacity>
                  ) : meet.reflected ? (
                    <View style={styles.check}>
                      <Ionicons name="checkmark" size={20} color={colors.success} />
                    </View>
                  ) : null}
                </View>
              ))}
            </View>
          </>
        ) : null}
      </ScrollView>

      {showSheet && sheet ? (
        <MeetFormSheet
          key={sheet.id ?? 'new'}
          initial={
            sheet.id && editingMeet
              ? { kind: editingMeet.kind, name: editingMeet.name, date: editingMeet.date }
              : null
          }
          busy={busy}
          error={error}
          onSave={(input) => void save(input)}
          onCancel={closeSheet}
          onDelete={sheet.id ? askDelete : undefined}
        />
      ) : null}

      {recalibration ? (
        <RecalibrationView recalibration={recalibration} onDone={() => setRecalibration(null)} />
      ) : null}
    </SafeAreaView>
  );
}

export default function RoadMeetsScreen() {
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

  return <MeetsBody road={road} />;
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
    paddingBottom: spacing.xl,
  },
  title: {
    fontSize: 26,
    fontWeight: '800',
    color: colors.white,
    lineHeight: 36,
    textAlign: 'center',
    marginBottom: spacing.xl,
  },
  empty: {
    fontSize: 15,
    lineHeight: 22,
    color: colors.textSecondary,
    textAlign: 'center',
    marginBottom: spacing.lg,
  },
  row: {
    minHeight: 64,
    paddingLeft: 14,
    paddingRight: 8,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  rowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { flex: 1, fontSize: 16, lineHeight: 20, fontWeight: '600', color: colors.textPrimary },
  meta: { alignItems: 'flex-end' },
  days: { fontSize: 14, fontWeight: '700', color: colors.accentLight },
  date: { fontSize: 13, fontWeight: '500', color: colors.textSecondary },
  addRow: { gap: 12, paddingRight: 14 },
  addText: { fontSize: 16, lineHeight: 20, fontWeight: '600', color: colors.accentLight },
  reflect: { fontSize: 15, fontWeight: '700', color: colors.accentLight, paddingHorizontal: 8 },
  check: { width: 40, alignItems: 'center', justifyContent: 'center' },
});
