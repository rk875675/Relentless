/** Linear progress across post-welcome onboarding (welcome has no bar). */
export const ONBOARDING_TOTAL_STEPS = 14;

export const ONBOARDING_PROGRESS = {
  /** Intake questions (3 choice Qs) → steps 1–3. */
  intakeStart: 1,
  unlockedPotential: 4,
  macTeaser: 5,
  macQuestion: 6,
  weCanTrain: 7,
  lessonStructure: 8,
  grantIntro: 9,
  onboardingTrophy: 10,
  /** Tutorial wizard: 3 steps → 11–13. */
  tutorialStart: 11,
  sportSelection: 14,
  /** Road branch ("What's your sport?"), right after unlockedPotential. The road flow has its own total. */
  roadSport: 5,
} as const;

/**
 * Progress for the road onboarding screens. `index` is the 0-based position in the flow's current
 * screen sequence, `count` its length; the total leaves one slot for the paywall.
 */
export function getRoadOnboardingProgress(index: number, count: number): { step: number; total: number } {
  return {
    step: ONBOARDING_PROGRESS.roadSport + index + 1,
    total: ONBOARDING_PROGRESS.roadSport + count + 1,
  };
}

/**
 * Map intake question index to linear progress.
 * All 3 questions are contiguous — no mid-intake break.
 */
export function getIntakeProgressStep(questionIndex: number): number {
  return ONBOARDING_PROGRESS.intakeStart + questionIndex;
}
