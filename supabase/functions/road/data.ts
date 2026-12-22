// Database access for the `road` function (service client; the road tables have no client policies).
// Reads return the row shapes view.ts expects. Errors throw a RoadDbError that carries only the
// operation label and the Postgres code, never row values, so nothing user-authored reaches logs.

import type { createServiceClient } from "../_shared/supabase.ts";
import type { EngineCompletion, EngineDayKind, EngineDoneDay } from "../_shared/road/engine.ts";
import type { MeetKind, MeetResult, OldPack, RoadSource, Ymd } from "./types.ts";
import { MAC_TAGS, type MacTag, type RoadLessonRow, type RoadMeetRow, type RoadProfileRow } from "./view.ts";

export type Db = ReturnType<typeof createServiceClient>;

export const ROAD_PROGRAM_ID = "54a672c5-8b06-532a-bb6b-dd4c0efcf302";
const LESSON_CACHE_TTL_MS = 5 * 60 * 1000;
const PAGE = 1000;
const MAX_PAGES = 10;

export class RoadDbError extends Error {
  constructor(public readonly op: string, public readonly code: string | null) {
    super(`road db error: ${op}${code ? ` (${code})` : ""}`);
    this.name = "RoadDbError";
  }
}

function fail(op: string, error: { code?: string } | null): never {
  throw new RoadDbError(op, error?.code ?? null);
}

// ---------------------------------------------------------------------------
// Road lessons (cached per isolate)
// ---------------------------------------------------------------------------

let lessonCache: { at: number; rows: RoadLessonRow[] } | null = null;

export async function loadRoadLessons(db: Db): Promise<RoadLessonRow[]> {
  if (lessonCache && Date.now() - lessonCache.at < LESSON_CACHE_TTL_MS) return lessonCache.rows;
  const { data, error } = await db
    .from("lessons")
    .select("id, sequence, title, duration_seconds")
    .eq("program_id", ROAD_PROGRAM_ID)
    .order("sequence", { ascending: true });
  if (error) fail("lessons.select", error);

  // MAC tags per lesson (lesson_categories), cached with the lesson rows.
  const tagsById = new Map<string, MacTag[]>();
  const { data: cats, error: catError } = await db
    .from("lesson_categories")
    .select("lesson_id, category")
    .in("lesson_id", (data ?? []).map((r: { id: string }) => r.id));
  if (catError) fail("lesson_categories.select", catError);
  for (const c of (cats ?? []) as { lesson_id: string; category: string }[]) {
    if (!MAC_TAGS.includes(c.category as MacTag)) continue;
    const list = tagsById.get(c.lesson_id) ?? [];
    if (!list.includes(c.category as MacTag)) list.push(c.category as MacTag);
    tagsById.set(c.lesson_id, list);
  }

  const rows: RoadLessonRow[] = (data ?? [])
    .filter((r: { sequence: number | null }) => typeof r.sequence === "number")
    .map((r: { id: string; sequence: number; title: string | null; duration_seconds: number | null }) => ({
      id: r.id,
      sequence: r.sequence,
      title: r.title ?? null,
      duration_seconds: r.duration_seconds ?? null,
      tags: tagsById.get(r.id) ?? [],
    }));
  lessonCache = { at: Date.now(), rows };
  return rows;
}

// ---------------------------------------------------------------------------
// Feature flag
// ---------------------------------------------------------------------------

export interface RoadFlag {
  enabled: boolean;
  testerIds: string[];
}

export async function loadFlag(db: Db): Promise<RoadFlag> {
  const { data, error } = await db
    .from("feature_flags")
    .select("enabled, metadata")
    .eq("key", "zoe_road")
    .maybeSingle();
  if (error) fail("feature_flags.select", error);
  const meta = (data?.metadata ?? null) as { tester_ids?: unknown } | null;
  const ids = Array.isArray(meta?.tester_ids)
    ? (meta!.tester_ids as unknown[]).filter((x): x is string => typeof x === "string")
    : [];
  return { enabled: data?.enabled === true, testerIds: ids };
}

export function isAvailable(flag: RoadFlag, userId: string): boolean {
  return flag.enabled || flag.testerIds.includes(userId);
}

// ---------------------------------------------------------------------------
// road_profiles
// ---------------------------------------------------------------------------

export type RoadProfileDb =
  | { status: "declined" }
  | ({ status: "active" } & RoadProfileRow);

const PROFILE_COLUMNS =
  "status, source, started_local_date, event_group, event, level, health, transition, hard_days, struggle_area, struggles, weak_topics, big_meet_id, finish_setup_done";

export async function loadProfile(db: Db, userId: string): Promise<RoadProfileDb | null> {
  const { data, error } = await db.from("road_profiles").select(PROFILE_COLUMNS).eq("user_id", userId).maybeSingle();
  if (error) fail("road_profiles.select", error);
  if (!data) return null;
  if (data.status !== "active" || !data.source || !data.started_local_date) return { status: "declined" };
  return {
    status: "active",
    source: data.source as RoadSource,
    started_local_date: data.started_local_date as Ymd,
    event_group: data.event_group ?? null,
    event: data.event ?? null,
    level: data.level ?? null,
    health: data.health ?? null,
    transition: data.transition ?? null,
    hard_days: Array.isArray(data.hard_days) ? data.hard_days.map(Number) : null,
    struggle_area: data.struggle_area ?? null,
    struggles: data.struggles ?? [],
    weak_topics: data.weak_topics ?? [],
    big_meet_id: data.big_meet_id ?? null,
    finish_setup_done: data.finish_setup_done === true,
  };
}

/** What setup writes. Everything the finish-setup step owns starts empty. */
export type ActiveProfileInsert = Omit<RoadProfileRow, "transition" | "hard_days" | "big_meet_id" | "finish_setup_done">;

function activeRow(userId: string, p: ActiveProfileInsert) {
  return {
    user_id: userId,
    status: "active",
    source: p.source,
    started_local_date: p.started_local_date,
    event_group: p.event_group,
    event: p.event,
    level: p.level,
    health: p.health,
    transition: null,
    hard_days: null,
    struggle_area: p.struggle_area,
    struggles: p.struggles,
    weak_topics: p.weak_topics,
    big_meet_id: null,
    finish_setup_done: false,
  };
}

/**
 * Claim the road for the user. `none`: insert; a unique violation means another request won.
 * `declined`: flip the declined row to active only if it is still declined. Returns false when
 * another request already created or activated the road (the caller then treats setup as done).
 */
export async function claimActiveProfile(
  db: Db,
  userId: string,
  p: ActiveProfileInsert,
  existing: "none" | "declined",
): Promise<boolean> {
  const row = activeRow(userId, p);
  if (existing === "none") {
    const { error } = await db.from("road_profiles").insert(row);
    if (!error) return true;
    if (error.code === "23505") return false;
    fail("road_profiles.insert", error);
  }
  const { data, error } = await db
    .from("road_profiles")
    .update(row)
    .eq("user_id", userId)
    .eq("status", "declined")
    .select("user_id");
  if (error) fail("road_profiles.claim", error);
  return (data ?? []).length > 0;
}

/** Undo a claim after a later setup step failed, so the user can retry setup. */
export async function releaseActiveProfile(db: Db, userId: string, previously: "none" | "declined"): Promise<void> {
  if (previously === "none") {
    await db.from("road_profiles").delete().eq("user_id", userId).eq("status", "active");
  } else {
    await db
      .from("road_profiles")
      .update({ status: "declined", source: null, started_local_date: null })
      .eq("user_id", userId)
      .eq("status", "active");
  }
}

/** Record "not a distance runner". Never overwrites an existing row. */
export async function insertDeclinedIfMissing(db: Db, userId: string): Promise<void> {
  const { error } = await db
    .from("road_profiles")
    .insert({ user_id: userId, status: "declined", source: null });
  if (error && error.code !== "23505") fail("road_profiles.decline", error);
}

export async function updateFinishSetup(
  db: Db,
  userId: string,
  v: { hard_days: number[]; transition: boolean; big_meet_id: string | null },
): Promise<void> {
  const { error } = await db
    .from("road_profiles")
    .update({
      hard_days: v.hard_days,
      transition: v.transition,
      big_meet_id: v.big_meet_id,
      finish_setup_done: true,
    })
    .eq("user_id", userId)
    .eq("status", "active");
  if (error) fail("road_profiles.finish_setup", error);
}

// ---------------------------------------------------------------------------
// road_meets
// ---------------------------------------------------------------------------

const MEET_COLUMNS = "id, kind, name, meet_date, result, reflected_at, created_at";

function toMeetRow(r: Record<string, unknown>): RoadMeetRow {
  return {
    id: r.id as string,
    kind: r.kind as MeetKind,
    name: (r.name as string | null) ?? null,
    meet_date: r.meet_date as Ymd,
    result: (r.result as MeetResult | null) ?? null,
    reflected_at: (r.reflected_at as string | null) ?? null,
    created_at: (r.created_at as string | null) ?? null,
  };
}

export async function loadMeets(db: Db, userId: string): Promise<RoadMeetRow[]> {
  const { data, error } = await db
    .from("road_meets")
    .select(MEET_COLUMNS)
    .eq("user_id", userId)
    .order("meet_date", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) fail("road_meets.select", error);
  return (data ?? []).map(toMeetRow);
}

export async function loadMeet(db: Db, userId: string, meetId: string): Promise<RoadMeetRow | null> {
  const { data, error } = await db
    .from("road_meets")
    .select(MEET_COLUMNS)
    .eq("user_id", userId)
    .eq("id", meetId)
    .maybeSingle();
  if (error) fail("road_meets.select_one", error);
  return data ? toMeetRow(data) : null;
}

export async function countMeets(db: Db, userId: string): Promise<number> {
  const { count, error } = await db
    .from("road_meets")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId);
  if (error) fail("road_meets.count", error);
  return count ?? 0;
}

export async function insertMeets(
  db: Db,
  userId: string,
  meets: { kind: MeetKind; name: string | null; date: Ymd }[],
): Promise<RoadMeetRow[]> {
  if (meets.length === 0) return [];
  const { data, error } = await db
    .from("road_meets")
    .insert(meets.map((m) => ({ user_id: userId, kind: m.kind, name: m.name, meet_date: m.date })))
    .select(MEET_COLUMNS);
  if (error) fail("road_meets.insert", error);
  return (data ?? []).map(toMeetRow);
}

export async function updateMeet(
  db: Db,
  userId: string,
  meetId: string,
  patch: { kind?: MeetKind; name?: string | null; date?: Ymd },
): Promise<RoadMeetRow | null> {
  const set: Record<string, unknown> = {};
  if (patch.kind !== undefined) set.kind = patch.kind;
  if (patch.name !== undefined) set.name = patch.name;
  if (patch.date !== undefined) set.meet_date = patch.date;
  const { data, error } = await db
    .from("road_meets")
    .update(set)
    .eq("user_id", userId)
    .eq("id", meetId)
    .select(MEET_COLUMNS)
    .maybeSingle();
  if (error) fail("road_meets.update", error);
  return data ? toMeetRow(data) : null;
}

export async function deleteMeet(db: Db, userId: string, meetId: string): Promise<boolean> {
  const { data, error } = await db
    .from("road_meets")
    .delete()
    .eq("user_id", userId)
    .eq("id", meetId)
    .select("id");
  if (error) fail("road_meets.delete", error);
  return (data ?? []).length > 0;
}

export async function saveReflection(
  db: Db,
  userId: string,
  meetId: string,
  v: { result: MeetResult; went_well: string | null; was_hard: string | null },
): Promise<RoadMeetRow | null> {
  const { data, error } = await db
    .from("road_meets")
    .update({
      result: v.result,
      went_well: v.went_well,
      was_hard: v.was_hard,
      reflected_at: new Date().toISOString(),
    })
    .eq("user_id", userId)
    .eq("id", meetId)
    .select(MEET_COLUMNS)
    .maybeSingle();
  if (error) fail("road_meets.reflect", error);
  return data ? toMeetRow(data) : null;
}

// ---------------------------------------------------------------------------
// Completions, answers, scores, sport
// ---------------------------------------------------------------------------

/** Road-lesson completions on real local dates in [start, today], as engine input. */
export async function loadRoadCompletions(
  db: Db,
  userId: string,
  lessons: readonly RoadLessonRow[],
  start: Ymd,
  today: Ymd,
): Promise<EngineCompletion[]> {
  const numberById = new Map(lessons.map((l) => [l.id, l.sequence] as const));
  if (numberById.size === 0) return [];
  const out: EngineCompletion[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await db
      .from("user_lesson_completions")
      .select("lesson_id, completion_local_date")
      .eq("user_id", userId)
      .in("lesson_id", [...numberById.keys()])
      .gte("completion_local_date", start)
      .lte("completion_local_date", today)
      .order("completion_local_date", { ascending: true })
      .order("lesson_id", { ascending: true })
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (error) fail("user_lesson_completions.select", error);
    const rows = (data ?? []) as { lesson_id: string; completion_local_date: string | null }[];
    for (const r of rows) {
      const number = numberById.get(r.lesson_id);
      if (number !== undefined && r.completion_local_date) out.push({ date: r.completion_local_date, number });
    }
    if (rows.length < PAGE) break;
  }
  return out;
}

/** road_done_days rows in [start, today], as engine input. */
export async function loadDoneDays(db: Db, userId: string, start: Ymd, today: Ymd): Promise<EngineDoneDay[]> {
  const out: EngineDoneDay[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await db
      .from("road_done_days")
      .select("local_date, lesson_number, kind")
      .eq("user_id", userId)
      .gte("local_date", start)
      .lte("local_date", today)
      .order("local_date", { ascending: true })
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (error) fail("road_done_days.select", error);
    const rows = (data ?? []) as { local_date: string; lesson_number: number; kind: string }[];
    for (const r of rows) out.push({ date: r.local_date, number: Number(r.lesson_number), kind: r.kind as EngineDayKind });
    if (rows.length < PAGE) break;
  }
  return out;
}

/** Records done days; a date already recorded keeps its first row. */
export async function insertDoneDays(db: Db, userId: string, days: readonly EngineDoneDay[]): Promise<void> {
  if (days.length === 0) return;
  const { error } = await db.from("road_done_days").upsert(
    days.map((d) => ({ user_id: userId, local_date: d.date, lesson_number: d.number, kind: d.kind })),
    { onConflict: "user_id,local_date", ignoreDuplicates: true },
  );
  if (error) fail("road_done_days.insert", error);
}

export async function userHasAnyCompletion(db: Db, userId: string): Promise<boolean> {
  const { data, error } = await db
    .from("user_lesson_completions")
    .select("lesson_id")
    .eq("user_id", userId)
    .limit(1);
  if (error) fail("user_lesson_completions.any", error);
  return (data ?? []).length > 0;
}

/** The latest journal_prompt answer for a lesson on a local date (raw text), or null. */
export async function loadQuoteAnswer(db: Db, userId: string, lessonId: string, date: Ymd): Promise<string | null> {
  const { data, error } = await db
    .from("road_answers")
    .select("answer")
    .eq("user_id", userId)
    .eq("lesson_id", lessonId)
    .eq("completion_local_date", date)
    .eq("block_type", "journal_prompt")
    .order("created_at", { ascending: false })
    .order("block_index", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) fail("road_answers.quote", error);
  return typeof data?.answer === "string" ? data.answer : null;
}

export async function upsertAnswers(
  db: Db,
  userId: string,
  lessonId: string,
  date: Ymd,
  answers: { block_index: number; block_type: string; answer: string }[],
): Promise<void> {
  if (answers.length === 0) return;
  const { error } = await db.from("road_answers").upsert(
    answers.map((a) => ({
      user_id: userId,
      lesson_id: lessonId,
      block_index: a.block_index,
      block_type: a.block_type,
      answer: a.answer,
      completion_local_date: date,
    })),
    { onConflict: "user_id,lesson_id,block_index,completion_local_date" },
  );
  if (error) fail("road_answers.upsert", error);
}

export interface MacScores {
  mindfulness: number;
  acceptance: number;
  commitment: number;
}

export async function loadScores(db: Db, userId: string): Promise<MacScores | null> {
  const { data, error } = await db
    .from("user_progress")
    .select("mindfulness_score, acceptance_score, commitment_score")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) fail("user_progress.select", error);
  if (!data) return null;
  return {
    mindfulness: Number(data.mindfulness_score) || 0,
    acceptance: Number(data.acceptance_score) || 0,
    commitment: Number(data.commitment_score) || 0,
  };
}

/** Set the starting M/A/C for a brand-new account: update the row, or insert it if missing. */
export async function setStartingScores(db: Db, userId: string, s: MacScores, localToday: Ymd): Promise<void> {
  const scores = {
    mindfulness_score: s.mindfulness,
    acceptance_score: s.acceptance,
    commitment_score: s.commitment,
  };
  const update = async (): Promise<boolean> => {
    const { data, error } = await db
      .from("user_progress")
      .update({ ...scores, updated_at: new Date().toISOString() })
      .eq("user_id", userId)
      .select("user_id");
    if (error) fail("user_progress.update", error);
    return (data ?? []).length > 0;
  };
  if (await update()) return;
  // Same columns initialize_mac_scores writes (decay starts today).
  const { error } = await db
    .from("user_progress")
    .insert({ user_id: userId, ...scores, last_decay_applied_local_date: localToday });
  if (!error) return;
  if (error.code === "23505" && (await update())) return; // lost a race with initialize_mac_scores
  fail("user_progress.insert", error);
}

export async function loadSport(db: Db, userId: string): Promise<string | null> {
  const { data, error } = await db.from("profiles").select("sport").eq("id", userId).maybeSingle();
  if (error) fail("profiles.sport", error);
  return typeof data?.sport === "string" ? data.sport : null;
}

// ---------------------------------------------------------------------------
// Old pack ("Continue [pack]" row for migrated / switched users)
// ---------------------------------------------------------------------------

/**
 * The user's unfinished pre-road pack via the existing get_next_lesson_data RPC. Null when the
 * source is onboarding, the pack is finished, the active program is the road itself, or on any
 * error (the row is a convenience and must never fail the Road).
 */
export async function loadOldPack(
  db: Db,
  userId: string,
  source: RoadSource,
  localToday: Ymd,
): Promise<OldPack | null> {
  if (source === "onboarding") return null;
  try {
    const { data, error } = await db.rpc("get_next_lesson_data", { p_user_id: userId, p_local_ymd: localToday });
    if (error || !data) return null;
    const rpc = data as Record<string, unknown>;
    if (rpc.error || !rpc.lesson) return null;
    const lesson = rpc.lesson as Record<string, unknown>;
    const programId = typeof rpc.program_id === "string" ? rpc.program_id : null;
    if (!programId || programId === ROAD_PROGRAM_ID) return null;
    const day = Number(rpc.effective_day);
    const total = Number(rpc.total_days);
    if (!Number.isFinite(day) || !Number.isFinite(total)) return null;

    // Finished = on the last day and that final lesson has a completion (same rule /lessons/next uses).
    if (total > 0 && day >= total && typeof lesson.id === "string") {
      const { data: done, error: doneErr } = await db
        .from("user_lesson_completions")
        .select("lesson_id")
        .eq("user_id", userId)
        .eq("lesson_id", lesson.id)
        .limit(1);
      if (doneErr) return null;
      if ((done ?? []).length > 0) return null;
    }

    let title = typeof rpc.program_title === "string" ? rpc.program_title : null;
    if (!title) {
      const { data: prog } = await db.from("programs").select("title").eq("id", programId).maybeSingle();
      title = typeof prog?.title === "string" ? prog.title : null;
    }
    title = title ?? (typeof lesson.title === "string" ? lesson.title : null);
    if (!title) return null;
    return { program_id: programId, title, day, total };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// dev-reset
// ---------------------------------------------------------------------------

/** Delete the user's road rows. Never touches completions or scores. */
export async function resetRoad(db: Db, userId: string): Promise<void> {
  for (const table of ["road_answers", "road_profiles", "road_meets"] as const) {
    const { error } = await db.from(table).delete().eq("user_id", userId);
    if (error) fail(`${table}.delete`, error);
  }
}
