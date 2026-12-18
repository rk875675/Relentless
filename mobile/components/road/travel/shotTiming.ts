// Timing of the onboarding shot (pure functions of elapsed time; see TravelShot.tsx for the timeline).
export const SHOT_HOLD_MS = 800;
/** Camera framing: starts a touch wide and pushes in to 1. The scene is rendered at the largest size, so it is only ever scaled down. */
export const PUSH_FROM = 0.94;

/** Fast ease-in, fast cruise, ease-out. (Quint is too slow at both ends for a 2-4 s shot: it barely moves for the first third.) */
export const easeInOutShot = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);

export function shotDurationMs(days: number): number {
  return Math.max(2200, Math.min(4000, 1400 + 100 * days));
}

export const shotTotalMs = (days: number) => SHOT_HOLD_MS + shotDurationMs(days);

/** The focus day (fractional index into the days) `t` ms into the shot: the meet day during the hold, Day 1 (0) at the end. */
export function shotFocus(meetIdx: number, t: number): number {
  if (meetIdx <= 0) return 0;
  const p = Math.max(0, Math.min(1, (t - SHOT_HOLD_MS) / shotDurationMs(meetIdx)));
  return meetIdx * (1 - easeInOutShot(p));
}

/** Camera push (scale <= 1) and vertical drift (px) at `t`. */
export function shotCamera(meetIdx: number, t: number): { scale: number; drift: number } {
  if (meetIdx <= 0) return { scale: 1, drift: 0 };
  const p = Math.max(0, Math.min(1, (t - SHOT_HOLD_MS) / shotDurationMs(meetIdx)));
  return {
    scale: PUSH_FROM + 0.01 * Math.min(1, t / SHOT_HOLD_MS) + 0.05 * easeInOutShot(p),
    drift: 10 * (1 - Math.min(1, t / shotTotalMs(meetIdx))),
  };
}
