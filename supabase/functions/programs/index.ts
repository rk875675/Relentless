import { z } from "https://esm.sh/zod@3";
import { createServiceClient } from "../_shared/supabase.ts";
import {
  corsHeaders,
  generateRequestId,
  errorResponse,
  successResponse,
} from "../_shared/response.ts";
import { getUser } from "../_shared/auth.ts";
import { guardRequest } from "../_shared/request_guard.ts";
import { resolveLocalTodayYmd } from "../_shared/client_day.ts";
import { emitPackActivated } from "../_shared/pack_analytics.ts";
import { canSeeUnreleased, previewLockedOut } from "../_shared/preview_access.ts";
import { getStableSignedUrls } from "../_shared/stable_signed_urls.ts";

// The original live program. Used only as the default active program when a
// profile has no active_program_id set (legacy rows backfilled by migration).
const SPRINT_PROGRAM_ID = "b0000000-0000-0000-0000-000000000001";
// Matches lessons/index.ts PROGRAM_VERSION — the schedule this program_id uses.
const PROGRAM_VERSION = "v1";

// Coach photos are uploaded by the loader into the lesson-audio bucket
// (no dedicated image bucket yet — see scripts/03_loader.py IMAGE_BUCKET).
const IMAGE_BUCKET = "lesson-audio";
// Reused image URLs keep at least this long so clients can cache list
// responses for a while without holding expired image links.
const IMAGE_URL_MIN_REMAINING_SEC = 30 * 60;

function isAbsoluteUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

const COACH_PROFILE_COLUMNS =
  "id, coach_key, name, sport, credentials, bio, long_bio, avatar_url, offer_label, external_url, intro_video_path, intro_video_approved";

type CoachRow = {
  id: string;
  coach_key?: string | null;
  name?: string | null;
  sport?: string | null;
  credentials?: string | null;
  bio?: string | null;
  long_bio?: string | null;
  avatar_url?: string | null;
  offer_label?: string | null;
  external_url?: string | null;
  intro_video_path?: string | null;
  intro_video_approved?: boolean | null;
};

/** Storage paths that need signing for a coach profile (avatar + approved intro). */
function coachMediaPaths(coach: CoachRow): string[] {
  const paths: string[] = [];
  if (coach.avatar_url && !isAbsoluteUrl(coach.avatar_url)) paths.push(coach.avatar_url);
  const video = coach.intro_video_path ?? null;
  if (video && coach.intro_video_approved === true && !isAbsoluteUrl(video)) paths.push(video);
  return paths;
}

/**
 * Same coach shape the lesson start screen passes into /coach/[key].
 * Null when the pack has no coach row. Older clients ignore the field.
 */
function coachProfilePayload(
  coach: CoachRow | undefined,
  resolveImage: (path: string | null | undefined) => string | null,
): Record<string, unknown> | null {
  if (!coach?.name) return null;
  const videoPath = coach.intro_video_path ?? null;
  const introVideoUrl = videoPath && coach.intro_video_approved === true
    ? resolveImage(videoPath)
    : null;
  return {
    coach_key: coach.coach_key ?? null,
    name: coach.name,
    credentials: coach.credentials ?? null,
    bio: coach.bio ?? null,
    long_bio: coach.long_bio ?? null,
    avatar_url: resolveImage(coach.avatar_url),
    offer_label: coach.offer_label ?? null,
    external_url: coach.external_url ?? null,
    intro_video_url: introVideoUrl,
  };
}

const SelectBodySchema = z.object({
  program_id: z.string().uuid(),
  mode: z.enum(["continue", "restart"]),
}).strict();

// GET /programs        — programs (excluding the user's ACTIVE one) for the Home
//                        "More programs you might like" rail. Non-dev users only
//                        ever see production_ready programs, plus a pack whose
//                        preview_user_id is their account. is_dev accounts also
//                        see unpublished packs, except one whose preview_user_id
//                        names a different account.
//                        Each row carries the user's per-pack
//                        progress (started / current_day) so the client can offer
//                        Continue vs Restart.
// POST /programs/select — switch the active pack { program_id, mode }.
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const requestId = generateRequestId();

  if (req.method !== "GET" && req.method !== "POST") {
    return errorResponse(405, "VALIDATION_ERROR", "Method not allowed", requestId);
  }

  const supabase = createServiceClient();
  const auth = await getUser(req, supabase, requestId);
  if (!auth.ok) return auth.response;

  // Profile is a plain read, so it loads alongside the guard checks.
  const [guard, { data: profile }] = await Promise.all([
    guardRequest(
      supabase,
      auth.userId,
      requestId,
      req.method === "GET" ? "authenticated-read" : "authenticated-write",
    ),
    supabase
      .from("profiles")
      .select("is_dev, active_program_id, current_program_day")
      .eq("id", auth.userId)
      .maybeSingle(),
  ]);
  if (!guard.ok) return guard.response;
  const isDev = profile?.is_dev === true;
  const activeProgramId = (profile?.active_program_id as string | null) ?? SPRINT_PROGRAM_ID;
  const activeProgramDay = typeof profile?.current_program_day === "number"
    ? profile.current_program_day
    : 1;

  const url = new URL(req.url);

  if (req.method === "POST") {
    if (!/\/programs\/select\/?$/.test(url.pathname)) {
      return errorResponse(405, "VALIDATION_ERROR", "Method not allowed for this path", requestId);
    }
    return handleSelect(req, supabase, auth.userId, isDev, requestId);
  }

  // Additive route: GET /programs/:uuid — full lesson list + per-lesson
  // completion for the Library pack detail screen. Existing GET /programs
  // clients never hit this path.
  const detailMatch = url.pathname.match(/\/programs\/([0-9a-f-]{36})\/?$/i);
  if (detailMatch) {
    return handleDetail(
      supabase,
      auth.userId,
      isDev,
      activeProgramId,
      activeProgramDay,
      detailMatch[1],
      requestId,
    );
  }

  // Additive: shipped app builds never send this param, so their response
  // stays byte-for-byte identical (active pack excluded, no is_active/total_days).
  const includeActive = url.searchParams.get("include_active") === "1";

  return handleList(
    supabase,
    auth.userId,
    isDev,
    activeProgramId,
    requestId,
    includeActive,
    activeProgramDay,
  );
});

// ---------------------------------------------------------------------------
// GET /programs
// ---------------------------------------------------------------------------
async function handleList(
  supabase: ReturnType<typeof createServiceClient>,
  userId: string,
  isDev: boolean,
  activeProgramId: string,
  requestId: string,
  includeActive = false,
  activeProgramDay = 1,
): Promise<Response> {
  let query = supabase
    .from("programs")
    .select("id, title, sport, coach_id, cover_image, preview_user_id, preview_user_ids, production_ready")
    .eq("published", true);
  if (!includeActive) query = query.neq("id", activeProgramId);
  if (!isDev) {
    query = query.or(
      `production_ready.eq.true,preview_user_id.eq.${userId},preview_user_ids.cs.{${userId}}`,
    );
  }

  const { data: programRows, error } = await query.order("created_at", {
    ascending: true,
  });
  if (error) {
    return errorResponse(500, "INTERNAL_ERROR", "Failed to fetch programs", requestId);
  }
  // A preview_user_id on a live pack still hides it from other non-dev
  // accounts. Dev accounts keep seeing a live locked pack. An unpublished
  // pack named to one account is hidden from every other account.
  const programs = (programRows ?? []).filter(
    (p: {
      preview_user_id?: string | null;
      preview_user_ids?: string[] | null;
      production_ready?: boolean;
    }) => {
      if (previewLockedOut(p.preview_user_id, userId, isDev, p.preview_user_ids)) {
        return false;
      }
      if (
        p.production_ready === false &&
        !canSeeUnreleased(p.preview_user_id, userId, isDev, p.preview_user_ids)
      ) {
        return false;
      }
      return true;
    },
  );

  const programIds = (programs ?? []).map((p: { id: string }) => p.id);
  const hasSprint = programIds.includes(SPRINT_PROGRAM_ID);
  const coachIds = [
    ...new Set((programs ?? []).map((p: { coach_id: string }) => p.coach_id)),
  ];

  // Independent reads run in parallel; only the final-lesson completion
  // lookup below depends on their results.
  const [
    { data: day1Lessons },
    { data: states },
    { data: lessonRows },
    { count: scheduleCount },
    { data: finalSchedRow },
    { data: coaches },
  ] = await Promise.all([
    // Day-1 lesson per program, so the client can open a program's first
    // workout directly. Lesson detail still 404s for anyone who cannot see
    // that pack. Programs without lessons (e.g. demo rows) simply get null.
    programIds.length > 0
      ? supabase
          .from("lessons")
          .select("id, program_id")
          .in("program_id", programIds)
          .eq("sequence", 1)
          .eq("published", true)
      : Promise.resolve({ data: [] }),
    // Per-pack progress so the client can offer Continue vs Restart.
    programIds.length > 0
      ? supabase
          .from("user_program_state")
          .select("program_id, current_day, started")
          .eq("user_id", userId)
          .in("program_id", programIds)
      : Promise.resolve({ data: [] }),
    programIds.length > 0
      ? supabase
          .from("lessons")
          .select("program_id, id, sequence")
          .in("program_id", programIds)
          .eq("published", true)
      : Promise.resolve({ data: [] }),
    hasSprint && includeActive
      ? supabase
          .from("program_schedule")
          .select("day_number", { count: "exact", head: true })
          .eq("program_version", PROGRAM_VERSION)
      : Promise.resolve({ count: null }),
    hasSprint
      ? supabase
          .from("program_schedule")
          .select("lesson_id")
          .eq("program_version", PROGRAM_VERSION)
          .order("day_number", { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    coachIds.length > 0
      ? supabase
          .from("coaches")
          .select(COACH_PROFILE_COLUMNS)
          .in("id", coachIds)
      : Promise.resolve({ data: [] }),
  ]);

  const day1ByProgram = new Map(
    (day1Lessons ?? []).map((l: { id: string; program_id: string }) => [
      l.program_id,
      l.id,
    ]),
  );

  const stateByProgram = new Map(
    (states ?? []).map((s: { program_id: string; current_day: number; started: boolean }) => [
      s.program_id,
      s,
    ]),
  );

  // Pack length for progress display — only fetched when include_active=1
  // (additive; unused by the default response). Mirrors the approach in
  // lessons/index.ts loadCoachAndProgram: count of published lessons in the
  // pack, with the Sprint using its program_schedule length instead (same
  // source resolveProgramDayLessonId uses for the live daily-WOD path).
  //
  // The same pass also tracks each pack's final lesson (max sequence) so we
  // can tell whether the user has completed the pack — a program with no
  // lessons has no final lesson id and is therefore never "completed".
  const totalDaysByProgram = new Map<string, number>();
  const finalLessonByProgram = new Map<string, string>();
  if (programIds.length > 0) {
    const maxSeqByProgram = new Map<string, number>();
    for (const row of lessonRows ?? []) {
      const pid = row.program_id as string;
      totalDaysByProgram.set(pid, (totalDaysByProgram.get(pid) ?? 0) + 1);
      const seq = row.sequence as number;
      if (seq > (maxSeqByProgram.get(pid) ?? -Infinity)) {
        maxSeqByProgram.set(pid, seq);
        finalLessonByProgram.set(pid, row.id as string);
      }
    }
    if (hasSprint) {
      if (includeActive && typeof scheduleCount === "number" && scheduleCount > 0) {
        totalDaysByProgram.set(SPRINT_PROGRAM_ID, scheduleCount);
      }
      // The Sprint's final lesson is defined by its schedule (max day_number),
      // not lessons.sequence — override whatever the pass above found.
      if (finalSchedRow?.lesson_id) {
        finalLessonByProgram.set(SPRINT_PROGRAM_ID, finalSchedRow.lesson_id as string);
      }
    }
  }

  // Completed = the user has a completion row for the pack's final lesson.
  const completedByProgram = new Map<string, boolean>();
  const completedAtByProgram = new Map<string, string>();
  if (finalLessonByProgram.size > 0) {
    const finalLessonIds = [...new Set(finalLessonByProgram.values())];
    const { data: finalCompletions } = await supabase
      .from("user_lesson_completions")
      .select("lesson_id, completed_at")
      .eq("user_id", userId)
      .in("lesson_id", finalLessonIds);
    const latestAtByLesson = new Map<string, string>();
    for (const row of finalCompletions ?? []) {
      const lessonId = row.lesson_id as string;
      const at = row.completed_at as string | null;
      if (!at) continue;
      const prev = latestAtByLesson.get(lessonId);
      if (!prev || at > prev) latestAtByLesson.set(lessonId, at);
    }
    for (const [pid, lessonId] of finalLessonByProgram) {
      const at = latestAtByLesson.get(lessonId);
      completedByProgram.set(pid, at != null);
      if (at) completedAtByProgram.set(pid, at);
    }
  }

  const coachById = new Map(
    (coaches ?? []).map((c: { id: string }) => [c.id, c]),
  );

  // One batched, cache-backed signing pass for every avatar, approved intro, and cover path.
  const storagePaths: string[] = [];
  for (const c of (coaches ?? []) as CoachRow[]) {
    storagePaths.push(...coachMediaPaths(c));
  }
  for (const p of (programs ?? []) as Array<{ cover_image?: string | null }>) {
    if (p.cover_image && !isAbsoluteUrl(p.cover_image)) storagePaths.push(p.cover_image);
  }
  const signedByPath = await getStableSignedUrls(
    supabase,
    IMAGE_BUCKET,
    storagePaths,
    IMAGE_URL_MIN_REMAINING_SEC,
  );
  const resolveImage = (path: string | null | undefined): string | null => {
    if (!path) return null;
    return isAbsoluteUrl(path) ? path : signedByPath.get(path) ?? null;
  };

  const items = await Promise.all(
    (programs ?? []).map(async (p: Record<string, unknown>) => {
      const coach = coachById.get(p.coach_id as string) as CoachRow | undefined;

      const avatarUrl = resolveImage(coach?.avatar_url);
      const coverUrl = resolveImage(p.cover_image as string | null);

      const state = stateByProgram.get(p.id as string);
      const isActiveProgram = includeActive && p.id === activeProgramId;

      // For the ACTIVE pack the profile pointer (current_program_day) is the
      // live source of truth — it drives /lessons/next. The per-pack state row
      // can lag it (it was only mirrored on select/completion after the
      // program-switching migrations), so profile wins for the active pack;
      // state is used for every other pack.
      const currentDay = isActiveProgram
        ? activeProgramDay
        : (state?.current_day as number | null) ?? null;
      const started = state?.started === true || isActiveProgram;

      // Completed = the user finished the pack's final lesson at least once.
      // Deliberately sticky across restarts (completions are never deleted;
      // a finished pack stays "Completed" in the Library) — the client shows
      // day progress instead of the badge while the pack is actively being
      // redone (is_active && current_day < total_days).
      const packTotal = totalDaysByProgram.get(p.id as string) ?? null;
      const completed = completedByProgram.get(p.id as string) ?? false;
      const completedAt = completedAtByProgram.get(p.id as string) ?? null;

      return {
        id: p.id,
        title: p.title,
        coach_name: coach?.name ?? "",
        coach_sport: coach?.sport ?? (p.sport as string | null) ?? null,
        coach_avatar_url: avatarUrl,
        coach: coachProfilePayload(coach, resolveImage),
        day1_lesson_id: day1ByProgram.get(p.id as string) ?? null,
        started,
        current_day: currentDay,
        completed,
        completed_at: completedAt,
        cover_image: coverUrl,
        ...(includeActive
          ? {
            is_active: isActiveProgram,
            total_days: packTotal,
          }
          : {}),
        review_only: Array.isArray(p.preview_user_ids) &&
          (p.preview_user_ids as string[]).length > 0,
      };
    }),
  );

  return successResponse({ items }, requestId);
}

// ---------------------------------------------------------------------------
// GET /programs/:uuid — pack detail with ordered lessons + completion flags.
// ---------------------------------------------------------------------------
async function handleDetail(
  supabase: ReturnType<typeof createServiceClient>,
  userId: string,
  isDev: boolean,
  activeProgramId: string,
  activeProgramDay: number,
  programId: string,
  requestId: string,
): Promise<Response> {
  const parsed = z.string().uuid().safeParse(programId);
  if (!parsed.success) {
    return errorResponse(400, "VALIDATION_ERROR", "Invalid program ID", requestId);
  }

  const { data: program, error: progErr } = await supabase
    .from("programs")
    .select("id, title, sport, coach_id, cover_image, published, production_ready, preview_user_id, preview_user_ids")
    .eq("id", parsed.data)
    .maybeSingle();

  if (progErr || !program || program.published !== true) {
    return errorResponse(404, "NOT_FOUND", "Program not found", requestId);
  }
  const detailPreviewUserId = program.preview_user_id as string | null;
  const detailPreviewUserIds = (program.preview_user_ids as string[] | null) ?? null;
  if (previewLockedOut(detailPreviewUserId, userId, isDev, detailPreviewUserIds)) {
    return errorResponse(404, "NOT_FOUND", "Program not found", requestId);
  }
  if (
    !canSeeUnreleased(detailPreviewUserId, userId, isDev, detailPreviewUserIds) &&
    program.production_ready !== true
  ) {
    return errorResponse(404, "NOT_FOUND", "Program not found", requestId);
  }

  const [{ data: coachRow }, { data: state }] = await Promise.all([
    supabase
      .from("coaches")
      .select(COACH_PROFILE_COLUMNS)
      .eq("id", program.coach_id as string)
      .maybeSingle(),
    supabase
      .from("user_program_state")
      .select("current_day, started")
      .eq("user_id", userId)
      .eq("program_id", parsed.data)
      .maybeSingle(),
  ]);

  const detailCoach = (coachRow ?? undefined) as CoachRow | undefined;
  const detailMedia = detailCoach ? coachMediaPaths(detailCoach) : [];
  const detailSigned = detailMedia.length > 0
    ? await getStableSignedUrls(
      supabase,
      IMAGE_BUCKET,
      detailMedia,
      IMAGE_URL_MIN_REMAINING_SEC,
    )
    : new Map<string, string>();
  const resolveDetailImage = (path: string | null | undefined): string | null => {
    if (!path) return null;
    return isAbsoluteUrl(path) ? path : detailSigned.get(path) ?? null;
  };
  const avatarUrl = resolveDetailImage(detailCoach?.avatar_url);

  const isActiveProgram = parsed.data === activeProgramId;
  // Active pack: the profile pointer is the live truth (drives /lessons/next);
  // the state row can lag it. Mirrors handleList.
  const currentDay = isActiveProgram
    ? activeProgramDay
    : typeof state?.current_day === "number"
      ? state.current_day
      : null;
  const started = state?.started === true || isActiveProgram;

  type LessonRow = {
    id: string;
    title: string;
    duration_seconds: number;
    day: number;
  };

  let lessonRows: LessonRow[] = [];
  let finalLessonId: string | null = null;

  if (parsed.data === SPRINT_PROGRAM_ID) {
    const { data: schedRows } = await supabase
      .from("program_schedule")
      .select("day_number, lesson_id")
      .eq("program_version", PROGRAM_VERSION)
      .order("day_number", { ascending: true });

    const schedLessonIds = (schedRows ?? []).map((r: { lesson_id: string }) => r.lesson_id);
    let lessonsQuery = supabase
      .from("lessons")
      .select("id, title, duration_seconds")
      .in("id", schedLessonIds.length > 0 ? schedLessonIds : ["00000000-0000-0000-0000-000000000000"])
      .eq("published", true);
    if (!canSeeUnreleased(detailPreviewUserId, userId, isDev, detailPreviewUserIds)) {
      lessonsQuery = lessonsQuery.eq("production_ready", true);
    }
    const { data: metaRows } = await lessonsQuery;
    const metaById = new Map(
      (metaRows ?? []).map((l: { id: string; title: string; duration_seconds: number }) => [l.id, l]),
    );

    for (const row of schedRows ?? []) {
      const lid = row.lesson_id as string;
      const meta = metaById.get(lid);
      if (!meta) continue;
      lessonRows.push({
        id: lid,
        title: meta.title,
        duration_seconds: meta.duration_seconds,
        day: row.day_number as number,
      });
    }
    if (lessonRows.length > 0) {
      finalLessonId = lessonRows[lessonRows.length - 1].id;
    }
  } else {
    let lessonsQuery = supabase
      .from("lessons")
      .select("id, title, duration_seconds, sequence")
      .eq("program_id", parsed.data)
      .eq("published", true)
      .order("sequence", { ascending: true });
    if (!canSeeUnreleased(detailPreviewUserId, userId, isDev, detailPreviewUserIds)) {
      lessonsQuery = lessonsQuery.eq("production_ready", true);
    }
    const { data: rows } = await lessonsQuery;

    lessonRows = (rows ?? []).map((l: {
      id: string;
      title: string;
      duration_seconds: number;
      sequence: number;
    }) => ({
      id: l.id,
      title: l.title,
      duration_seconds: l.duration_seconds,
      day: l.sequence,
    }));
    if (lessonRows.length > 0) {
      finalLessonId = lessonRows[lessonRows.length - 1].id;
    }
  }

  const lessonIds = lessonRows.map((l) => l.id);
  const { data: completions } = lessonIds.length > 0
    ? await supabase
        .from("user_lesson_completions")
        .select("lesson_id")
        .eq("user_id", userId)
        .in("lesson_id", lessonIds)
    : { data: [] };
  const completedSet = new Set(
    (completions ?? []).map((c: { lesson_id: string }) => c.lesson_id),
  );

  const completedCount = lessonRows.filter((l) => completedSet.has(l.id)).length;
  const totalDays = lessonRows.length > 0 ? lessonRows.length : null;
  // Sticky across restarts, same as handleList: once the final lesson has a
  // completion row the pack counts as completed. The client de-emphasizes the
  // badge while the pack is actively being redone.
  const packCompleted = finalLessonId != null && completedSet.has(finalLessonId);
  // Review-only packs are for internal walkthroughs: every lesson stays
  // tappable so reviewers can open any day. completed_count stays real.
  const reviewOnly = Array.isArray(detailPreviewUserIds) &&
    detailPreviewUserIds.length > 0;

  const lessons = lessonRows.map((l) => ({
    id: l.id,
    title: l.title,
    duration_seconds: l.duration_seconds,
    day: l.day,
    completed: reviewOnly || completedSet.has(l.id),
    is_current: isActiveProgram && typeof currentDay === "number" && l.day === currentDay,
  }));

  return successResponse(
    {
      id: program.id,
      title: program.title,
      coach_name: coachRow?.name ?? "",
      coach_sport: coachRow?.sport ?? (program.sport as string | null) ?? null,
      coach_avatar_url: avatarUrl,
      coach: coachProfilePayload(detailCoach, resolveDetailImage),
      cover_image: (program.cover_image as string | null) ?? null,
      started,
      current_day: currentDay,
      is_active: isActiveProgram,
      total_days: totalDays,
      completed: packCompleted,
      completed_count: completedCount,
      review_only: reviewOnly,
      lessons,
    },
    requestId,
  );
}

// ---------------------------------------------------------------------------
// POST /programs/select — make { program_id } the active pack.
//   mode = "continue" -> resume the stored day (back-dating program_start_date
//                        so today's lesson is immediately available).
//   mode = "restart"  -> back to day 1, anchored at today. Completions are NOT
//                        deleted; they remain in the Library.
// ---------------------------------------------------------------------------
async function handleSelect(
  req: Request,
  supabase: ReturnType<typeof createServiceClient>,
  userId: string,
  isDev: boolean,
  requestId: string,
): Promise<Response> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return errorResponse(400, "VALIDATION_ERROR", "Invalid JSON body", requestId);
  }

  const parsed = SelectBodySchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(400, "VALIDATION_ERROR", "program_id (uuid) and mode (continue|restart) are required", requestId);
  }
  const { program_id, mode } = parsed.data;

  // Validate the target program is servable to this user.
  const { data: program } = await supabase
    .from("programs")
    .select("id, published, production_ready, title, program_key, coach_id, preview_user_id, preview_user_ids")
    .eq("id", program_id)
    .maybeSingle();

  if (!program || program.published !== true) {
    return errorResponse(404, "NOT_FOUND", "Program not found", requestId);
  }
  const selectPreviewUserId = program.preview_user_id as string | null;
  const selectPreviewUserIds = (program.preview_user_ids as string[] | null) ?? null;
  if (previewLockedOut(selectPreviewUserId, userId, isDev, selectPreviewUserIds)) {
    return errorResponse(404, "NOT_FOUND", "Program not found", requestId);
  }
  if (
    !canSeeUnreleased(selectPreviewUserId, userId, isDev, selectPreviewUserIds) &&
    program.production_ready !== true
  ) {
    return errorResponse(404, "NOT_FOUND", "Program not found", requestId);
  }

  const localToday = resolveLocalTodayYmd(req);

  // Resolve the day to resume at. Also used to detect first activation
  // (no prior started=true row) so pack_activated fires once per user/pack.
  const { data: priorState } = await supabase
    .from("user_program_state")
    .select("current_day, started")
    .eq("user_id", userId)
    .eq("program_id", program_id)
    .maybeSingle();
  const isFirstActivation = priorState?.started !== true;

  let resumeDay = 1;
  if (mode === "continue") {
    resumeDay = Math.max((priorState?.current_day as number | null) ?? 1, 1);
  }

  // Guard: don't switch into a pack with no startable lesson at the resume day
  // (would leave the user on an empty Workout-of-the-Day). The sprint resolves
  // via program_schedule and is always valid.
  if (program_id !== SPRINT_PROGRAM_ID) {
    const { data: startLesson } = await supabase
      .from("lessons")
      .select("id")
      .eq("program_id", program_id)
      .eq("sequence", resumeDay)
      .eq("published", true)
      .maybeSingle();
    if (!startLesson) {
      return errorResponse(409, "PROGRAM_NOT_READY", "This program has no lessons yet", requestId);
    }
  }

  // Back-date program_start_date so the catch-up gate (day > elapsed) does not
  // hide today's lesson: elapsed must be >= resumeDay, so start = today-(day-1).
  const startDate = subtractDaysYmd(localToday, resumeDay - 1);

  const { error: profileErr } = await supabase
    .from("profiles")
    .update({
      active_program_id: program_id,
      current_program_day: resumeDay,
      program_start_date: startDate,
      last_wod_completion_local_date: null,
    })
    .eq("id", userId);

  if (profileErr) {
    return errorResponse(500, "INTERNAL_ERROR", "Failed to switch program", requestId);
  }

  // Mirror into per-pack state. Preserve the earliest started_local_date on
  // continue; reset to today on restart's first row.
  const { error: stateErr } = await supabase
    .from("user_program_state")
    .upsert(
      {
        user_id: userId,
        program_id,
        current_day: resumeDay,
        started: true,
        started_local_date: startDate,
      },
      { onConflict: "user_id,program_id" },
    );

  if (stateErr) {
    return errorResponse(500, "INTERNAL_ERROR", "Failed to record program state", requestId);
  }

  if (isFirstActivation) {
    let coachKey: string | null = null;
    let coachName: string | null = null;
    const coachId = (program.coach_id as string | null) ?? null;
    if (coachId) {
      const { data: coach } = await supabase
        .from("coaches")
        .select("coach_key, name")
        .eq("id", coachId)
        .maybeSingle();
      coachKey = (coach?.coach_key as string | null) ?? null;
      coachName = (coach?.name as string | null) ?? null;
    }
    emitPackActivated(userId, {
      program_id,
      program_key: (program.program_key as string | null) ?? null,
      program_title: (program.title as string | null) ?? null,
      coach_key: coachKey,
      coach_name: coachName,
      source: "program_select",
    });
  }

  return successResponse(
    { active_program_id: program_id, current_day: resumeDay, mode },
    requestId,
  );
}

// Subtract whole days from a YYYY-MM-DD string in UTC (calendar-stable).
function subtractDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map((n) => parseInt(n, 10));
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - Math.max(days, 0));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}
