/** True when this week's freeze has not been used. Missing server fields fall back to the old flag. */
export function streakFreezeIsAvailable(streak: {
  streak_freeze_available?: boolean;
  freebie_used?: boolean;
} | null | undefined): boolean {
  if (!streak) return true;
  if (typeof streak.streak_freeze_available === 'boolean') return streak.streak_freeze_available;
  return streak.freebie_used !== true;
}
