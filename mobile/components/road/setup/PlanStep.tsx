import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { apiFetch } from '@/lib/api';
import { getCached, setCached } from '@/lib/api-cache';
import { HOME_PROGRAM_ANCHOR_HEADERS, getDeviceLocalCalendarYmd } from '@/lib/device-calendar';
import { MEET_GOLD } from '@/lib/road/colors';
import { diffDays } from '@/lib/road/format';
import type { RoadDraft } from '@/lib/road/onboarding';
import type { AreaOption } from '@/lib/road/types';
import { colors, spacing } from '@/lib/theme';
import { RoadPath } from '../RoadPath';
import { RScoreRing } from '../RScoreRing';
import { formatMeetDate } from './MeetFormSheet';
import type { PreviewState } from './usePreview';
import { ErrorNote, PrimaryButton, StepLayout, TextLinkButton, stepStyles, type FlowMode } from './ui';

type Props = {
  mode: FlowMode;
  draft: RoadDraft;
  areas: AreaOption[];
  preview: PreviewState;
  onRetryPreview: () => void;
  /** Onboarding: "Continue" (to the paywall). Migrated/switched: "Start this road". */
  onContinue: () => void;
  busy?: boolean;
  error?: string | null;
};

type ProgressScores = {
  mindfulness_score?: number;
  acceptance_score?: number;
  commitment_score?: number;
};

function scoreFromProgress(progress: ProgressScores | null): number | null {
  if (!progress) return null;
  const { mindfulness_score: m, acceptance_score: a, commitment_score: c } = progress;
  if (typeof m !== 'number' || typeof a !== 'number' || typeof c !== 'number') return null;
  return Math.round((m + a + c) / 3);
}

/** Migrated/switched users keep their earned scores; the R Score is their average (docs/PRD_zoe_road.md section 6). */
function useCurrentRScore(enabled: boolean): number | null {
  const [value, setValue] = useState<number | null>(() =>
    enabled ? scoreFromProgress(getCached<ProgressScores>('/progress')) : null,
  );

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void apiFetch<ProgressScores>('/progress', { headers: { ...HOME_PROGRAM_ANCHOR_HEADERS } }).then((res) => {
      if (cancelled || !res.data || res.error) return;
      setCached('/progress', res.data);
      const next = scoreFromProgress(res.data);
      if (next !== null) setValue(next);
    });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return value;
}

export function PlanStep({ mode, draft, areas, preview, onRetryPreview, onContinue, busy, error }: Props) {
  const isOnboarding = mode === 'onboarding';
  const currentScore = useCurrentRScore(!isOnboarding);
  const previewScore = preview.status === 'ready' ? preview.data.r_score.value : null;
  const score = isOnboarding ? previewScore : currentScore;

  const area = areas.find((a) => a.key === draft.struggle_area) ?? null;
  const firstMeet = draft.meets[0] ?? null;
  const daysToMeet = firstMeet ? diffDays(getDeviceLocalCalendarYmd(), firstMeet.date) : null;
  const meetName = firstMeet ? firstMeet.name ?? (firstMeet.kind === 'time_trial' ? '[Time trial]' : '[Meet]') : null;

  let lessonsLine: string | null = null;
  if (preview.status === 'ready') {
    const n = preview.data.days.filter((d) => d.lesson !== null).length;
    lessonsLine = firstMeet
      ? `[${n} ${n === 1 ? 'lesson' : 'lessons'} to your first meet]`
      : `[${n} ${n === 1 ? 'lesson' : 'lessons'} in your first week]`;
  }

  const startLabel = isOnboarding ? 'Continue' : 'Start this road';
  // Onboarding never waits on the preview (the road is built after signup); a failed preview must not trap the athlete.
  const continueDisabled = busy || (!isOnboarding && preview.status === 'loading');

  return (
    <StepLayout
      title="[Here's your plan]"
      align="top"
      footer={
        <>
          {error ? <ErrorNote message={error} /> : null}
          <PrimaryButton label={startLabel} onPress={onContinue} disabled={continueDisabled} loading={busy} />
        </>
      }
    >
      <View style={styles.ringWrap}>
        {score !== null ? (
          <RScoreRing value={score} size="large" />
        ) : (
          <View style={styles.ringPlaceholder}>
            {preview.status === 'error' ? null : <ActivityIndicator color={colors.accentLight} />}
          </View>
        )}
        <Text style={styles.ringLabel}>R Score</Text>
      </View>

      <View style={[stepStyles.card, styles.profile]}>
        <Text style={styles.cardTitle}>[Your performance profile]</Text>
        <ProfileRow label="[Hardest area]" value={area ? area.label : '—'} />
        <ProfileRow
          label="[Sounds like you]"
          value={draft.phrase_texts.length > 0 ? draft.phrase_texts.join('\n') : '—'}
        />
        <ProfileRow
          label="[Weakest at]"
          value={draft.weak_topics.length > 0 ? draft.weak_topics.join(', ') : '[None picked]'}
          last
        />
      </View>

      {firstMeet && meetName ? (
        <View style={[stepStyles.card, styles.meetCard]}>
          <Text style={styles.cardTitle}>[First meet]</Text>
          <Text style={styles.meetName} numberOfLines={1}>
            {meetName}
          </Text>
          <Text style={styles.meetMeta}>
            {formatMeetDate(firstMeet.date)}
            {daysToMeet !== null ? ` · ${daysToMeet === 0 ? 'Today' : `${daysToMeet} days away`}` : ''}
          </Text>
        </View>
      ) : null}

      {lessonsLine ? <Text style={styles.lessons}>{lessonsLine}</Text> : null}

      <View style={[stepStyles.card, styles.pathCard]}>
        {preview.status === 'ready' ? (
          <ScrollView nestedScrollEnabled showsVerticalScrollIndicator={false} contentContainerStyle={styles.pathPad}>
            <RoadPath days={preview.data.days} compact />
          </ScrollView>
        ) : preview.status === 'loading' ? (
          <View style={styles.pathEmpty}>
            <ActivityIndicator color={colors.accentLight} />
          </View>
        ) : (
          <View style={styles.pathEmpty}>
            <ErrorNote message={preview.error} />
            <TextLinkButton label="Try again" onPress={onRetryPreview} />
          </View>
        )}
      </View>
    </StepLayout>
  );
}

function ProfileRow({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return (
    <View style={[styles.profileRow, !last && styles.profileRowBorder]}>
      <Text style={styles.profileKey}>{label}</Text>
      <Text style={styles.profileValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  ringWrap: { alignItems: 'center', marginTop: spacing.sm },
  ringPlaceholder: { width: 120, height: 120, alignItems: 'center', justifyContent: 'center' },
  ringLabel: {
    marginTop: spacing.sm,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.5,
    color: colors.textSecondary,
  },
  profile: { marginTop: spacing.lg, paddingTop: 14 },
  cardTitle: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.5,
    color: colors.textMuted,
    paddingHorizontal: 16,
    paddingBottom: 6,
  },
  profileRow: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 16,
  },
  profileRowBorder: { borderBottomWidth: 1, borderBottomColor: colors.border },
  profileKey: { fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.textSecondary },
  profileValue: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.textPrimary,
    textAlign: 'right',
  },
  meetCard: { marginTop: spacing.md, paddingVertical: 14 },
  meetName: {
    paddingHorizontal: 16,
    fontSize: 17,
    fontWeight: '700',
    color: MEET_GOLD,
  },
  meetMeta: {
    paddingHorizontal: 16,
    marginTop: 2,
    fontSize: 14,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  lessons: {
    marginTop: spacing.md,
    fontSize: 15,
    fontWeight: '700',
    color: colors.accentLight,
    textAlign: 'center',
  },
  pathCard: { marginTop: spacing.md, height: 260, overflow: 'hidden' },
  pathPad: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  pathEmpty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.md },
});
