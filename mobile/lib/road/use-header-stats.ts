// Streak + lifetime completions for the Road/Toolkit header. Reads and writes the same
// api-cache keys ('/streak', '/progress') and uses the same headers as Home, so the two stay in sync.

import { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { apiFetch } from '../api';
import { getCached, setCached } from '../api-cache';
import { HOME_PROGRAM_ANCHOR_HEADERS } from '../device-calendar';

export type RoadStreak = {
  current_streak: number;
  longest_streak: number;
  last_activity_date: string | null;
  freebie_used?: boolean;
  streak_freeze_available?: boolean;
  streak_freeze_resets_on?: string | null;
  recent_active_dates?: string[];
};

type RoadProgress = {
  total_completions?: number;
};

export type RoadHeaderStats = {
  streak: RoadStreak | null;
  streakError: boolean;
  /** Lifetime lesson completions; null while unknown. */
  totalCompletions: number | null;
  refreshed: boolean;
};

export function useRoadHeaderStats(): RoadHeaderStats {
  const [streak, setStreak] = useState<RoadStreak | null>(() => getCached<RoadStreak>('/streak'));
  const [progress, setProgress] = useState<RoadProgress | null>(() => getCached<RoadProgress>('/progress'));
  const [streakError, setStreakError] = useState(false);
  const [refreshed, setRefreshed] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      const headers = { ...HOME_PROGRAM_ANCHOR_HEADERS };
      void (async () => {
        const [streakRes, progressRes] = await Promise.all([
          apiFetch<RoadStreak>('/streak', { headers }),
          apiFetch<RoadProgress>('/progress', { headers }),
        ]);
        if (cancelled) return;
        if (streakRes.data && !streakRes.error) {
          setStreak(streakRes.data);
          setCached('/streak', streakRes.data);
          setStreakError(false);
        } else {
          setStreakError(true);
        }
        if (progressRes.data && !progressRes.error) {
          setProgress(progressRes.data);
          setCached('/progress', progressRes.data);
        }
        setRefreshed(true);
      })();
      return () => {
        cancelled = true;
      };
    }, []),
  );

  const total = progress?.total_completions;
  return {
    streak,
    streakError,
    totalCompletions: typeof total === 'number' ? total : null,
    refreshed,
  };
}
