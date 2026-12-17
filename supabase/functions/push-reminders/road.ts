// Zoe Road reminder rules (docs/PRD_zoe_road.md sections 1, 8, 9).
// Pure decisions only: index.ts does the reads. Non-road users never pass
// through any of this except the identity checks.

/** Road users' lessons live in this program (same id as functions/road/data.ts). */
export const ROAD_PROGRAM_ID = "54a672c5-8b06-532a-bb6b-dd4c0efcf302";

export type RoadFlag = { enabled: boolean; testerIds: string[] };

/** `feature_flags` row `zoe_road`. A missing row means off with no testers. */
export function parseRoadFlag(row: { enabled?: unknown; metadata?: unknown } | null | undefined): RoadFlag {
  const meta = (row?.metadata ?? null) as { tester_ids?: unknown } | null;
  const ids = Array.isArray(meta?.tester_ids)
    ? (meta!.tester_ids as unknown[]).filter((x): x is string => typeof x === "string")
    : [];
  return { enabled: row?.enabled === true, testerIds: ids };
}

/** The road is available to this user: switch on, or listed as a tester. */
export function roadIsAvailable(flag: RoadFlag, userId: string): boolean {
  return flag.enabled || flag.testerIds.includes(userId);
}

/** Only these users can be on the road, so only these need a road_profiles lookup. */
export function roadCandidateIds(flag: RoadFlag, userIds: readonly string[]): string[] {
  if (flag.enabled) return [...userIds];
  return userIds.filter((id) => flag.testerIds.includes(id));
}

/** On the road: an active road profile AND the road is available to them. */
export function roadUserIds(flag: RoadFlag, activeRoadProfileIds: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const id of activeRoadProfileIds) {
    if (roadIsAvailable(flag, id)) out.add(id);
  }
  return out;
}

type PackFacts = { programTitle: string | null; programDay: number | null; lessonId: string | null };

/**
 * Road users get the existing plain copy (no pack, no day) and no lesson
 * deep link. Non-road facts are returned as the same object.
 */
export function reminderFactsFor<T extends PackFacts>(facts: T, isRoad: boolean): T {
  if (!isRoad) return facts;
  return { ...facts, programTitle: null, programDay: null, lessonId: null };
}

/**
 * Local dates that can be "today" for someone in any time zone (UTC-12 to
 * UTC+14), as YYYY-MM-DD bounds around the given instant.
 */
export function localDateWindow(now: Date): { from: string; to: string } {
  const day = 86_400_000;
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return { from: iso(now.getTime() - day), to: iso(now.getTime() + day) };
}

export type RoadCompletions = Map<string, Set<string>>;

export function addRoadCompletion(map: RoadCompletions, userId: string, localDate: string | null): void {
  if (!localDate) return;
  const dates = map.get(userId);
  if (dates) dates.add(localDate);
  else map.set(userId, new Set([localDate]));
}

/** A road-program lesson was completed on the user's local date. */
export function roadDoneToday(map: RoadCompletions, userId: string, localDate: string): boolean {
  return map.get(userId)?.has(localDate) === true;
}
