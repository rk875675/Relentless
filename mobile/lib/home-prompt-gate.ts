/**
 * Optional Home prompts (push pre-prompt, referral popup, goal-date sheet)
 * share one slot per app launch, so a user never gets them back to back.
 * Whichever claims first wins; the rest retry on a later launch. Streak
 * mechanics (freebie modal, miss reflection) are not optional and do not
 * use this slot.
 */
let claimedForUserId: string | null = null;

export function homePromptSlotAvailable(userId: string): boolean {
  return claimedForUserId !== userId;
}

/** Returns false if the slot was already spent this launch. */
export function claimHomePromptSlot(userId: string): boolean {
  if (claimedForUserId === userId) return false;
  claimedForUserId = userId;
  return true;
}
