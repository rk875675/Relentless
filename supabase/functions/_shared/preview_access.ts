// Extra listener for one unpublished pack.
// programs.preview_user_id null keeps the normal is_dev gate
// (production_ready = false is visible to every dev account).
// When set on a pack that is not live yet, ONLY that account can see it
// and play its lessons. Other accounts, including other is_dev accounts, cannot.
// A preview_user_id on a live pack still hides it from other non-dev accounts
// only; is_dev accounts can still see that live pack.

export function previewLockedOut(
  previewUserId: string | null | undefined,
  userId: string,
  isDev = false,
): boolean {
  if (isDev) return false;
  return typeof previewUserId === "string" &&
    previewUserId.length > 0 &&
    previewUserId !== userId;
}

export function canSeeUnreleased(
  previewUserId: string | null | undefined,
  userId: string,
  isDev: boolean,
): boolean {
  if (typeof previewUserId === "string" && previewUserId.length > 0) {
    return previewUserId === userId;
  }
  return isDev;
}
