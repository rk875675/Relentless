// Extra listener for unpublished packs.
// programs.preview_user_id null keeps the normal is_dev gate
// (production_ready = false is visible to every dev account).
// When set on a pack that is not live yet, ONLY that account can see it
// and play its lessons. Other accounts, including other is_dev accounts, cannot.
// A preview_user_id on a live pack still hides it from other non-dev accounts
// only; is_dev accounts can still see that live pack.
//
// programs.preview_user_ids, when non-empty, is an exclusive allowlist:
// ONLY those accounts can see the pack and play its lessons, even if the
// pack is live and even if the caller is is_dev.

export type PreviewLock = {
  preview_user_id?: string | null;
  preview_user_ids?: string[] | null;
};

function exclusivePreviewIds(
  previewUserIds: string[] | null | undefined,
): string[] {
  if (!Array.isArray(previewUserIds)) return [];
  return previewUserIds.filter((id) => typeof id === "string" && id.length > 0);
}

export function previewLockedOut(
  previewUserId: string | null | undefined,
  userId: string,
  isDev = false,
  previewUserIds?: string[] | null,
): boolean {
  const exclusive = exclusivePreviewIds(previewUserIds);
  if (exclusive.length > 0) return !exclusive.includes(userId);
  if (isDev) return false;
  return typeof previewUserId === "string" &&
    previewUserId.length > 0 &&
    previewUserId !== userId;
}

export function canSeeUnreleased(
  previewUserId: string | null | undefined,
  userId: string,
  isDev: boolean,
  previewUserIds?: string[] | null,
): boolean {
  const exclusive = exclusivePreviewIds(previewUserIds);
  if (exclusive.length > 0) return exclusive.includes(userId);
  if (typeof previewUserId === "string" && previewUserId.length > 0) {
    return previewUserId === userId;
  }
  return isDev;
}

export function isExclusivePreviewPack(
  previewUserIds: string[] | null | undefined,
): boolean {
  return exclusivePreviewIds(previewUserIds).length > 0;
}
