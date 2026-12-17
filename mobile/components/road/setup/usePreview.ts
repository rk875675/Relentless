import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { getCached, setCached } from '@/lib/api-cache';
import { HOME_PROGRAM_ANCHOR_HEADERS } from '@/lib/device-calendar';
import { previewRoad } from '@/lib/road/onboarding';
import type { PreviewRequest, PreviewResponse, SetupAnswers } from '@/lib/road/types';

export type PreviewState =
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | { status: 'ready'; data: PreviewResponse };

type Start = NonNullable<PreviewRequest['start']>;

type ProgressScores = {
  mindfulness_score?: number;
  acceptance_score?: number;
  commitment_score?: number;
};

function startFromProgress(progress: ProgressScores | null): Start | null {
  if (!progress) return null;
  const { mindfulness_score: m, acceptance_score: a, commitment_score: c } = progress;
  if (typeof m !== 'number' || typeof a !== 'number' || typeof c !== 'number') return null;
  if (![m, a, c].every((v) => Number.isFinite(v))) return null;
  return { mindfulness: m, acceptance: a, commitment: c };
}

/** The athlete's current M/A/C from GET /progress (cache first, then the network). Null when unavailable. */
async function loadCurrentScores(): Promise<Start | null> {
  const cached = startFromProgress(getCached<ProgressScores>('/progress'));
  if (cached) return cached;
  try {
    const res = await apiFetch<ProgressScores>('/progress', { headers: { ...HOME_PROGRAM_ANCHOR_HEADERS } });
    if (res.error || !res.data) return null;
    setCached('/progress', res.data);
    return startFromProgress(res.data);
  } catch {
    return null;
  }
}

/** POST /road/preview with the athlete's current scores as `start` (the route is public; the session is optional). */
async function previewWithStart(answers: SetupAnswers, start: Start): Promise<PreviewResponse> {
  const body: PreviewRequest = { answers, start };
  const res = await apiFetch<PreviewResponse>('/road/preview', { method: 'POST', body });
  const data = res.data;
  if (res.error || !data || !data.r_score || typeof data.r_score.value !== 'number' || !Array.isArray(data.days)) {
    throw new Error(res.error ?? 'Something went wrong. Please try again.');
  }
  return data;
}

async function fetchPreview(answers: SetupAnswers): Promise<PreviewResponse> {
  // Migrated/switched answers carry no R Score pop-up answers (eval: null): they keep their earned scores, so the
  // projection starts from those. Onboarding sends none and the server scores the pop-up answers.
  if (answers.eval === null) {
    const start = await loadCurrentScores();
    if (start) {
      try {
        return await previewWithStart(answers, start);
      } catch {
        // Fall through to the anonymous preview below rather than blocking the athlete.
      }
    }
  }
  return previewRoad(answers);
}

/**
 * POST /road/preview for the current answers, shared by the zoom and plan steps. Only runs while `active`;
 * the result is kept per answer set so stepping between the two screens does not refetch.
 */
export function usePreview(answers: SetupAnswers | null, active: boolean): { state: PreviewState; retry: () => void } {
  const key = answers ? JSON.stringify(answers) : null;
  const [state, setState] = useState<PreviewState>({ status: 'loading' });
  const cacheRef = useRef<{ key: string; data: PreviewResponse } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!active || !answers || !key) return;
    if (cacheRef.current?.key === key) {
      setState({ status: 'ready', data: cacheRef.current.data });
      return;
    }
    let cancelled = false;
    setState({ status: 'loading' });
    fetchPreview(answers)
      .then((data) => {
        if (cancelled) return;
        cacheRef.current = { key, data };
        setState({ status: 'ready', data });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setState({
          status: 'error',
          error: err instanceof Error ? err.message : 'Something went wrong. Please try again.',
        });
      });
    return () => {
      cancelled = true;
    };
    // `answers` is derived from `key`; the key is the real dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, active, attempt]);

  const retry = useCallback(() => {
    cacheRef.current = null;
    setAttempt((n) => n + 1);
  }, []);

  return { state, retry };
}
