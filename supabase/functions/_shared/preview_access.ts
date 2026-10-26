// Extra listener for one unpublished pack.
// programs.preview_user_id null keeps the normal is_dev gate
// (production_ready = false is visible to every dev account).
// When set, that account can also see the pack and play its lessons.
// Dev accounts still can. Every other account cannot.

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
  if (isDev) return true;
  return typeof previewUserId === "string" &&
    previewUserId.length > 0 &&
    previewUserId === userId;
}
