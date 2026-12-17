import { MAC_ORDER, type MacCategory } from '@/lib/mac-categories';

/**
 * Stepped gains for the Nth completion of a tag today (1-indexed).
 * Keep in sync with `S.GAIN_STEPS` in `supabase/functions/_shared/scoring.ts`
 * and the `complete_lesson` SQL. The save response is still authoritative:
 * the completion screen replaces this preview if the numbers differ.
 */
const GAIN_STEPS = [8, 3.5, 2, 1, 0.5] as const;

export type MacScoreSnapshot = Record<MacCategory, number>;
export type GainDelta = { amount: number; reason: string };

function clampScore(n: number): number {
  return Math.max(0, Math.min(100, n));
}

/**
 * Paint the workout-complete rings before `/complete` returns.
 * `tagDailyCounts` is how many lessons with that tag were already saved today,
 * not including this one. A same-day replay earns no gain.
 */
export function predictLessonGains(input: {
  lessonId: string;
  lessonTitle: string;
  categories: readonly string[];
  scores: MacScoreSnapshot;
  tagDailyCounts: Partial<Record<MacCategory, number>>;
  completedTodayLessonIds: readonly string[];
}): { scores: MacScoreSnapshot; deltas: Record<string, GainDelta> } {
  const scores: MacScoreSnapshot = { ...input.scores };
  const deltas: Record<string, GainDelta> = {};
  if (input.completedTodayLessonIds.includes(input.lessonId)) {
    return { scores, deltas };
  }

  for (const cat of MAC_ORDER) {
    if (!input.categories.includes(cat)) continue;
    const prior = input.tagDailyCounts[cat] ?? 0;
    const dailyCount = prior + 1;
    const idx = Math.min(Math.max(dailyCount - 1, 0), GAIN_STEPS.length - 1);
    const gain = GAIN_STEPS[idx];
    scores[cat] = clampScore(scores[cat] + gain);
    const amountText = gain.toFixed(1);
    const reason = dailyCount > 1
      ? `${cat} session #${dailyCount} today (+${amountText})`
      : `Completed "${input.lessonTitle}" (+${amountText})`;
    deltas[cat] = { amount: gain, reason };
  }

  return { scores, deltas };
}

/** True when the on-screen rings already match the save, so we don't restart the gain animation. */
export function celebrationMatches(
  shownScores: MacScoreSnapshot | null,
  shownDeltas: Record<string, { amount: number }> | null,
  nextScores: MacScoreSnapshot,
  nextDeltas: Record<string, { amount: number }>,
): boolean {
  if (!shownScores || !shownDeltas) return false;
  for (const cat of MAC_ORDER) {
    if (Math.abs(shownScores[cat] - nextScores[cat]) > 0.05) return false;
    const shown = shownDeltas[cat]?.amount ?? 0;
    const next = nextDeltas[cat]?.amount ?? 0;
    if (Math.abs(shown - next) > 0.05) return false;
  }
  return true;
}
