// Post-race reflection (docs/PRD_zoe_road.md section 4). Query: meetId.

import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RecalibrationView } from '@/components/road/RecalibrationView';
import { ErrorNote, OptionButton, PrimaryButton, stepStyles } from '@/components/road/setup/ui';
import { saveRoadReflection } from '@/lib/road/api';
import { setRoadResponse, useRoadState } from '@/lib/road/state';
import type { Meet, MeetResult, Recalibration } from '@/lib/road/types';
import { colors, spacing } from '@/lib/theme';

const RESULTS: { value: MeetResult; label: string }[] = [
  { value: 'great', label: 'Great' },
  { value: 'not_my_best', label: 'Not my best' },
  { value: 'bad', label: 'Bad race' },
];

const TEXT_MAX = 2000;

function errorText(err: unknown): string {
  if (err instanceof Error && err.message.trim().length > 0) return err.message;
  return 'Something went wrong. Please try again.';
}

function blankToNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function BackButton() {
  const router = useRouter();
  return (
    <View style={styles.backWrap}>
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
    </View>
  );
}

function ReflectionForm({ meet }: { meet: Meet }) {
  const router = useRouter();
  const [result, setResult] = useState<MeetResult | null>(null);
  const [wentWell, setWentWell] = useState('');
  const [wasHard, setWasHard] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recalibration, setRecalibration] = useState<Recalibration | null>(null);
  const savingRef = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const leave = () => {
    router.back();
  };

  const save = async () => {
    if (!result || savingRef.current) return;
    Keyboard.dismiss();
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const resp = await saveRoadReflection(meet.id, {
        result,
        went_well: blankToNull(wentWell),
        was_hard: blankToNull(wasHard),
      });
      setRoadResponse(resp.road);
      if (!mounted.current) return;
      if (resp.recalibration) setRecalibration(resp.recalibration);
      else leave();
    } catch (err) {
      if (mounted.current) setError(errorText(err));
    } finally {
      savingRef.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.screen}>
      <BackButton />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.title}>{`[How did ${meet.name ?? 'your meet'} go?]`}</Text>

          <Text style={styles.question}>How did it go?</Text>
          <View style={stepStyles.group}>
            {RESULTS.map((opt) => (
              <OptionButton
                key={opt.value}
                label={opt.label}
                selected={result === opt.value}
                onPress={() => setResult(opt.value)}
              />
            ))}
          </View>

          <Text style={[styles.question, styles.later]}>What went well?</Text>
          <TextInput
            style={styles.input}
            value={wentWell}
            onChangeText={(t) => setWentWell(t.slice(0, TEXT_MAX))}
            multiline
            maxLength={TEXT_MAX}
            textAlignVertical="top"
            autoCapitalize="sentences"
            accessibilityLabel="What went well?"
          />

          <Text style={[styles.question, styles.later]}>What was hard?</Text>
          <TextInput
            style={styles.input}
            value={wasHard}
            onChangeText={(t) => setWasHard(t.slice(0, TEXT_MAX))}
            multiline
            maxLength={TEXT_MAX}
            textAlignVertical="top"
            autoCapitalize="sentences"
            accessibilityLabel="What was hard?"
          />
        </ScrollView>
        <View style={styles.footer}>
          {error ? <ErrorNote message={error} /> : null}
          <PrimaryButton label="Save" onPress={() => void save()} disabled={result === null} loading={saving} />
        </View>
      </KeyboardAvoidingView>
      {recalibration ? (
        <RecalibrationView
          recalibration={recalibration}
          onDone={() => {
            setRecalibration(null);
            leave();
          }}
        />
      ) : null}
    </SafeAreaView>
  );
}

export default function RoadReflectionScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ meetId?: string | string[] }>();
  const meetId = Array.isArray(params.meetId) ? params.meetId[0] : params.meetId;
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

  const meet = meetId ? road.meets.find((m) => m.id === meetId) ?? null : null;
  if (!meet) {
    return (
      <SafeAreaView style={styles.screen}>
        <BackButton />
        <View style={styles.missing}>
          <Text style={styles.missingText}>[This meet is no longer on your road]</Text>
        </View>
      </SafeAreaView>
    );
  }

  return <ReflectionForm meet={meet} />;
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
  input: {
    minHeight: 96,
    maxHeight: 140,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  footer: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xl,
  },
  missing: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    paddingBottom: 96,
  },
  missingText: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
    color: colors.textSecondary,
    textAlign: 'center',
  },
});
