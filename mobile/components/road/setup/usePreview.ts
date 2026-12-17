import { useCallback, useEffect, useRef, useState } from 'react';
import { previewRoad } from '@/lib/road/onboarding';
import type { PreviewResponse, SetupAnswers } from '@/lib/road/types';

export type PreviewState =
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | { status: 'ready'; data: PreviewResponse };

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
    previewRoad(answers)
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
