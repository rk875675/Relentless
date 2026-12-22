// Zoe Road edge function (docs/PRD_zoe_road.md section 9). The road is rebuilt on every read from
// setup answers, meets, and real completions; nothing is stored as a schedule. Days already done
// are recorded (road_done_days) so a later change never re-plans them.
// JWTs are checked here (config.toml sets verify_jwt = false, like the other functions).
// Logs carry the request id, route and error class only: never answers, names, or dates of birth.

import { createServiceClient } from "../_shared/supabase.ts";
import { corsHeaders, errorResponse, generateRequestId, successResponse } from "../_shared/response.ts";
import { getUser } from "../_shared/auth.ts";
import { checkRateLimit } from "../_shared/ratelimit.ts";
import { guardRequest } from "../_shared/request_guard.ts";
import { resolveLocalTodayYmd } from "../_shared/client_day.ts";
import { addDays, isYmd } from "../_shared/road/dates.ts";
import { ENGINE_VERSION, type EngineCompletion } from "../_shared/road/engine.ts";
import { buildCatalog } from "./catalog_view.ts";
import {
  type Db,
  claimActiveProfile,
  countMeets,
  deleteMeet,
  insertDeclinedIfMissing,
  insertDoneDays,
  insertMeets,
  isAvailable,
  loadDoneDays,
  loadFlag,
  loadMeet,
  loadMeets,
  loadOldPack,
  loadProfile,
  loadQuoteAnswer,
  loadRoadCompletions,
  loadRoadLessons,
  loadScores,
  loadSport,
  type RoadProfileDb,
  releaseActiveProfile,
  resetRoad,
  saveReflection,
  setStartingScores,
  updateFinishSetup,
  updateMeet,
  upsertAnswers,
  userHasAnyCompletion,
} from "./data.ts";
import { eligibilityFromSport } from "./eligibility.ts";
import { matchRoute, type RouteName } from "./routes.ts";
import { scoreRScore } from "./rscore.ts";
import {
  AnswersRequestSchema,
  EventRequestSchema,
  FinishSetupRequestSchema,
  MeetIdSchema,
  MeetInputSchema,
  MeetPatchSchema,
  PreviewRequestSchema,
  ReflectionInputSchema,
  SetupRequestSchema,
} from "./schemas.ts";
import type {
  ActiveRoad,
  MutationResponse,
  Recalibration,
  RoadResponse,
  RoadState,
  RoadStatusResponse,
  Ymd,
} from "./types.ts";
import {
  buildActiveRoad,
  buildPreview,
  buildRecalibration,
  dropAdultTopics,
  effectiveToday,
  makeQuote,
  type RoadProfileRow,
  type RoadSnapshot,
  toMeet,
  unrecordedDoneDays,
} from "./view.ts";

const MAX_MEETS = 50;
const MAX_BODY_CHARS = 100_000;
const PAST_MEET_GRACE_DAYS = 7;

const OPTIONS_HEADERS = {
  ...corsHeaders,
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
};

// ---------------------------------------------------------------------------
// Errors, request helpers
// ---------------------------------------------------------------------------

class HttpError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) {
    super(message);
    this.name = "HttpError";
  }
}

const validation = (message = "Invalid request body") => new HttpError(400, "VALIDATION_ERROR", message);

interface Parser<T> {
  safeParse(v: unknown):
    | { success: true; data: T }
    | { success: false; error: { issues: readonly { path: readonly (string | number)[] }[] } };
}

/** Parse + validate a JSON body. The error names the failing field path, never the input. */
async function readBody<T>(req: Request, schema: Parser<T>): Promise<T> {
  let raw: unknown;
  try {
    const text = await req.text();
    if (text.length > MAX_BODY_CHARS) throw validation("Request body too large");
    raw = JSON.parse(text);
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw validation("Body must be valid JSON");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const path = parsed.error.issues[0]?.path.join(".") ?? "";
    throw validation(path ? `Invalid request body (${path})` : "Invalid request body");
  }
  return parsed.data;
}

function localToday(req: Request): Ymd {
  const t = resolveLocalTodayYmd(req);
  if (isYmd(t)) return t;
  return new Date().toISOString().slice(0, 10);
}

function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || req.headers.get("cf-connecting-ip") || "unknown";
}

function dedupe(xs: readonly string[]): string[] {
  return [...new Set(xs)];
}

// ---------------------------------------------------------------------------
// Context + state
// ---------------------------------------------------------------------------

interface Ctx {
  db: Db;
  req: Request;
  requestId: string;
  userId: string;
  today: Ymd; // the athlete's local date from X-Local-Date
}

type ActiveProfile = Extract<RoadProfileDb, { status: "active" }>;

interface State {
  isTester: boolean;
  available: boolean;
  profile: RoadProfileDb | null;
}

async function loadState(ctx: Ctx): Promise<State> {
  const [flag, profile] = await Promise.all([loadFlag(ctx.db), loadProfile(ctx.db, ctx.userId)]);
  return {
    isTester: flag.testerIds.includes(ctx.userId),
    available: isAvailable(flag, ctx.userId),
    profile,
  };
}

function requireAvailable(state: State): void {
  if (!state.available) throw new HttpError(403, "ROAD_UNAVAILABLE", "Zoe's road is not available");
}

function requireActive(state: State): ActiveProfile {
  requireAvailable(state);
  if (state.profile?.status !== "active") throw new HttpError(409, "ROAD_NOT_ACTIVE", "The road is not active");
  return state.profile;
}

async function loadSnapshot(
  ctx: Ctx,
  profile: ActiveProfile,
  completions?: readonly EngineCompletion[],
): Promise<RoadSnapshot> {
  const today = effectiveToday(profile.started_local_date, ctx.today);
  const [lessons, meets, done, doneDays] = await Promise.all([
    loadRoadLessons(ctx.db),
    loadMeets(ctx.db, ctx.userId),
    completions
      ? Promise.resolve(completions)
      : loadRoadCompletions(ctx.db, ctx.userId, await loadRoadLessons(ctx.db), profile.started_local_date, today),
    loadDoneDays(ctx.db, ctx.userId, profile.started_local_date, today),
  ]);
  const { status: _status, ...row } = profile;
  return { profile: row satisfies RoadProfileRow, meets, completions: done, lessons, doneDays };
}

/** Records the days this snapshot shows as done (road_done_days), so no later change can re-plan them. */
async function recordDoneDays(ctx: Ctx, s: RoadSnapshot): Promise<RoadSnapshot> {
  const fresh = unrecordedDoneDays(s, ctx.today);
  if (fresh.length === 0) return s;
  await insertDoneDays(ctx.db, ctx.userId, fresh);
  return { ...s, doneDays: [...(s.doneDays ?? []), ...fresh] };
}

/** The snapshot before a change, its done days recorded first: the change only re-plans what is still ahead. */
async function snapshotBeforeChange(ctx: Ctx, profile: ActiveProfile): Promise<RoadSnapshot> {
  return await recordDoneDays(ctx, await loadSnapshot(ctx, profile));
}

async function activeRoadFor(ctx: Ctx, s: RoadSnapshot): Promise<ActiveRoad> {
  const [scores, oldPack] = await Promise.all([
    loadScores(ctx.db, ctx.userId),
    loadOldPack(ctx.db, ctx.userId, s.profile.source, ctx.today),
  ]);
  const road = buildActiveRoad({ snapshot: s, today: ctx.today, scores, quoteAnswer: null, oldPack });
  if (road.today.status === "today_done" && road.today.lesson?.id) {
    // The latest journal-prompt answer for today's lesson on today's date (view.ts only trims/caps).
    const raw = await loadQuoteAnswer(ctx.db, ctx.userId, road.today.lesson.id, road.today.date);
    road.quote = makeQuote(raw);
  }
  return road;
}

function response(
  ctx: Ctx,
  state: RoadState,
  s: { isTester: boolean; canSwitch: boolean; road?: ActiveRoad | null },
): RoadResponse {
  return {
    state,
    can_switch: s.canSwitch,
    is_tester: s.isTester,
    engine_version: ENGINE_VERSION,
    today: s.road ? s.road.today.date : ctx.today,
    road: s.road ?? null,
  };
}

async function inactiveState(ctx: Ctx, state: State): Promise<RoadResponse> {
  if (!state.available) return response(ctx, "off", { isTester: state.isTester, canSwitch: false });
  if (state.profile?.status === "declined") {
    return response(ctx, "declined", { isTester: state.isTester, canSwitch: true });
  }
  const eligibility = eligibilityFromSport(await loadSport(ctx.db, ctx.userId));
  if (eligibility === "distance") return response(ctx, "needs_setup", { isTester: state.isTester, canSwitch: false });
  if (eligibility === "track_only") return response(ctx, "needs_event", { isTester: state.isTester, canSwitch: false });
  return response(ctx, "not_eligible", { isTester: state.isTester, canSwitch: true });
}

async function roadResponse(ctx: Ctx, state: State, snapshot?: RoadSnapshot): Promise<RoadResponse> {
  if (state.available && state.profile?.status === "active") {
    const s = await recordDoneDays(ctx, snapshot ?? await loadSnapshot(ctx, state.profile));
    return response(ctx, "active", { isTester: state.isTester, canSwitch: false, road: await activeRoadFor(ctx, s) });
  }
  return inactiveState(ctx, state);
}

const ok = (data: unknown, requestId: string) => successResponse(data, requestId);

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

async function handleStatus(db: Db, requestId: string): Promise<Response> {
  const flag = await loadFlag(db);
  const body: RoadStatusResponse = { enabled: flag.enabled, engine_version: ENGINE_VERSION, catalog: buildCatalog() };
  return ok(body, requestId);
}

async function handlePreview(db: Db, req: Request, requestId: string): Promise<Response> {
  const rl = await checkRateLimit(`road-preview:${clientIp(req)}`, requestId, "authenticated-read");
  if (!rl.ok) return rl.response;
  const body = await readBody(req, PreviewRequestSchema);
  let lessons: Awaited<ReturnType<typeof loadRoadLessons>> = [];
  try {
    lessons = await loadRoadLessons(db);
  } catch {
    // Titles fall back to the catalog; the preview does not need the database.
  }
  return ok(buildPreview(body.answers, localToday(req), lessons, body.start ?? null), requestId);
}

async function handleGet(ctx: Ctx): Promise<Response> {
  const state = await loadState(ctx);
  return ok(await roadResponse(ctx, state), ctx.requestId);
}

async function handleSetup(ctx: Ctx): Promise<Response> {
  const body = await readBody(ctx.req, SetupRequestSchema);
  const state = await loadState(ctx);
  requireAvailable(state);

  if (state.profile?.status === "active") {
    // Idempotent: the road already exists. Return it as is; do not touch meets.
    const mutation: MutationResponse = { road: await roadResponse(ctx, state), recalibration: null };
    return ok(mutation, ctx.requestId);
  }

  const a = body.answers;
  if (a.meets.some((m) => m.date < ctx.today)) throw validation("Meet dates must be today or later");

  // Brand-new accounts only: the R Score answers set the starting M/A/C. Earned scores are never changed.
  if (body.mode === "onboarding" && a.eval !== null && Object.keys(a.eval).length > 0) {
    if (!(await userHasAnyCompletion(ctx.db, ctx.userId))) {
      const r = scoreRScore(a.eval);
      await setStartingScores(
        ctx.db,
        ctx.userId,
        { mindfulness: r.mindfulness, acceptance: r.acceptance, commitment: r.commitment },
        ctx.today,
      );
    }
  }

  const previously = state.profile ? "declined" : "none";
  const claimed = await claimActiveProfile(ctx.db, ctx.userId, {
    source: body.mode,
    started_local_date: ctx.today,
    event_group: a.event_group,
    event: a.event,
    level: a.level,
    health: a.health,
    struggle_area: a.struggle_area,
    struggles: dedupe(dropAdultTopics(a.level, a.struggles)),
    weak_topics: dedupe(dropAdultTopics(a.level, a.weak_topics)),
  }, previously);

  if (claimed) {
    try {
      await insertMeets(ctx.db, ctx.userId, a.meets);
    } catch (e) {
      await releaseActiveProfile(ctx.db, ctx.userId, previously).catch(() => {});
      throw e;
    }
  }
  // Lost a race with another setup request: it owns the meets, so just return the current road.

  const fresh = await loadState(ctx);
  const mutation: MutationResponse = { road: await roadResponse(ctx, fresh), recalibration: null };
  return ok(mutation, ctx.requestId);
}

async function handleEvent(ctx: Ctx): Promise<Response> {
  const body = await readBody(ctx.req, EventRequestSchema);
  const state = await loadState(ctx);
  requireAvailable(state);

  if (state.profile?.status === "active") {
    // Never undo an active road from this screen.
    return ok({ road: await roadResponse(ctx, state), recalibration: null } satisfies MutationResponse, ctx.requestId);
  }
  if (body.runs_distance) {
    // No write: the app moves on to setup. Report that step explicitly (GET would say needs_event for track-only).
    const road = response(ctx, "needs_setup", { isTester: state.isTester, canSwitch: false });
    return ok({ road, recalibration: null } satisfies MutationResponse, ctx.requestId);
  }
  if (!state.profile) await insertDeclinedIfMissing(ctx.db, ctx.userId);
  const road = response(ctx, "declined", { isTester: state.isTester, canSwitch: true });
  return ok({ road, recalibration: null } satisfies MutationResponse, ctx.requestId);
}

async function handleFinishSetup(ctx: Ctx): Promise<Response> {
  const body = await readBody(ctx.req, FinishSetupRequestSchema);
  const state = await loadState(ctx);
  const profile = requireActive(state);

  const before = await snapshotBeforeChange(ctx, profile);
  if (body.big_meet_id !== null && !before.meets.some((m) => m.id === body.big_meet_id)) {
    throw validation("Unknown meet");
  }
  await updateFinishSetup(ctx.db, ctx.userId, body);

  const updated: ActiveProfile = {
    ...profile,
    hard_days: [...body.hard_days],
    transition: body.transition,
    big_meet_id: body.big_meet_id,
    finish_setup_done: true,
  };
  const after = await loadSnapshot(ctx, updated, before.completions);
  return ok(await mutationResponse(ctx, { ...state, profile: updated }, before, after), ctx.requestId);
}

async function mutationResponse(
  ctx: Ctx,
  state: State,
  before: RoadSnapshot,
  after: RoadSnapshot,
  meet?: ReturnType<typeof toMeet>,
): Promise<MutationResponse> {
  const recalibration: Recalibration = buildRecalibration(before, after, ctx.today);
  const out: MutationResponse = { road: await roadResponse(ctx, state, after), recalibration };
  if (meet) out.meet = meet;
  return out;
}

async function meetOr404(ctx: Ctx, meetIdRaw: string | null) {
  const id = MeetIdSchema.safeParse(meetIdRaw);
  if (!id.success) throw new HttpError(404, "NOT_FOUND", "Meet not found");
  const meet = await loadMeet(ctx.db, ctx.userId, id.data);
  if (!meet) throw new HttpError(404, "NOT_FOUND", "Meet not found");
  return meet;
}

async function handleMeetCreate(ctx: Ctx): Promise<Response> {
  const body = await readBody(ctx.req, MeetInputSchema);
  const state = await loadState(ctx);
  const profile = requireActive(state);
  if (body.date < addDays(ctx.today, -PAST_MEET_GRACE_DAYS)) throw validation("Date is too far in the past");
  if ((await countMeets(ctx.db, ctx.userId)) >= MAX_MEETS) throw validation("Too many meets");

  const before = await snapshotBeforeChange(ctx, profile);
  const [row] = await insertMeets(ctx.db, ctx.userId, [body]);
  const after: RoadSnapshot = { ...before, meets: await loadMeets(ctx.db, ctx.userId) };
  const today = effectiveToday(profile.started_local_date, ctx.today);
  return ok(await mutationResponse(ctx, state, before, after, toMeet(row, today)), ctx.requestId);
}

async function handleMeetUpdate(ctx: Ctx, meetId: string | null): Promise<Response> {
  const body = await readBody(ctx.req, MeetPatchSchema);
  const state = await loadState(ctx);
  const profile = requireActive(state);
  const existing = await meetOr404(ctx, meetId);
  if (
    body.date !== undefined && body.date !== existing.meet_date &&
    body.date < addDays(ctx.today, -PAST_MEET_GRACE_DAYS)
  ) {
    throw validation("Date is too far in the past");
  }

  const before = await snapshotBeforeChange(ctx, profile);
  const row = await updateMeet(ctx.db, ctx.userId, existing.id, body);
  if (!row) throw new HttpError(404, "NOT_FOUND", "Meet not found");
  const after: RoadSnapshot = { ...before, meets: await loadMeets(ctx.db, ctx.userId) };
  const today = effectiveToday(profile.started_local_date, ctx.today);
  return ok(await mutationResponse(ctx, state, before, after, toMeet(row, today)), ctx.requestId);
}

async function handleMeetDelete(ctx: Ctx, meetId: string | null): Promise<Response> {
  const state = await loadState(ctx);
  const profile = requireActive(state);
  const existing = await meetOr404(ctx, meetId);

  const before = await snapshotBeforeChange(ctx, profile);
  if (!(await deleteMeet(ctx.db, ctx.userId, existing.id))) throw new HttpError(404, "NOT_FOUND", "Meet not found");
  // road_profiles.big_meet_id is set null by the foreign key; mirror it for the response.
  const updated: ActiveProfile = profile.big_meet_id === existing.id ? { ...profile, big_meet_id: null } : profile;
  const after: RoadSnapshot = {
    ...before,
    profile: { ...before.profile, big_meet_id: updated.big_meet_id },
    meets: before.meets.filter((m) => m.id !== existing.id),
  };
  return ok(await mutationResponse(ctx, { ...state, profile: updated }, before, after), ctx.requestId);
}

async function handleReflection(ctx: Ctx, meetId: string | null): Promise<Response> {
  const body = await readBody(ctx.req, ReflectionInputSchema);
  const state = await loadState(ctx);
  const profile = requireActive(state);
  const existing = await meetOr404(ctx, meetId);
  if (existing.meet_date > ctx.today) throw validation("That meet has not happened yet");

  const before = await snapshotBeforeChange(ctx, profile);
  const row = await saveReflection(ctx.db, ctx.userId, existing.id, body);
  if (!row) throw new HttpError(404, "NOT_FOUND", "Meet not found");
  const after: RoadSnapshot = { ...before, meets: before.meets.map((m) => (m.id === row.id ? row : m)) };
  const today = effectiveToday(profile.started_local_date, ctx.today);
  return ok(await mutationResponse(ctx, state, before, after, toMeet(row, today)), ctx.requestId);
}

async function handleAnswers(ctx: Ctx): Promise<Response> {
  const body = await readBody(ctx.req, AnswersRequestSchema);
  const state = await loadState(ctx);
  requireAvailable(state);
  const lessons = await loadRoadLessons(ctx.db);
  if (!lessons.some((l) => l.id === body.lesson_id)) throw new HttpError(404, "NOT_FOUND", "Lesson not found");

  // Skip blank answers; one row per block (the last one wins) so the upsert never hits a row twice.
  const byBlock = new Map<number, { block_index: number; block_type: string; answer: string }>();
  for (const a of body.answers) {
    const text = a.answer.trim();
    if (text.length > 0) byBlock.set(a.block_index, { ...a, answer: text });
  }
  await upsertAnswers(ctx.db, ctx.userId, body.lesson_id, ctx.today, [...byBlock.values()]);
  return ok({ ok: true }, ctx.requestId);
}

async function handleDevReset(ctx: Ctx): Promise<Response> {
  const flag = await loadFlag(ctx.db);
  if (!flag.testerIds.includes(ctx.userId)) throw new HttpError(403, "FORBIDDEN", "Not allowed");
  await resetRoad(ctx.db, ctx.userId);
  return ok({ ok: true }, ctx.requestId);
}

// ---------------------------------------------------------------------------
// Entry
// ---------------------------------------------------------------------------

const AUTH: Record<RouteName, "none" | "jwt" | "jwt_entitled"> = {
  status: "none",
  preview: "none",
  road: "jwt_entitled",
  setup: "jwt",
  event: "jwt",
  finish_setup: "jwt_entitled",
  meet_create: "jwt_entitled",
  meet_update: "jwt_entitled",
  meet_delete: "jwt_entitled",
  reflection: "jwt_entitled",
  answers: "jwt_entitled",
  dev_reset: "jwt",
};

async function handle(req: Request, requestId: string): Promise<Response> {
  const match = matchRoute(req.method, new URL(req.url).pathname);
  if (!match.ok) {
    return match.status === 405
      ? errorResponse(405, "VALIDATION_ERROR", "Method not allowed", requestId)
      : errorResponse(404, "NOT_FOUND", "Not found", requestId);
  }

  const db = createServiceClient();
  if (match.route === "status") return await handleStatus(db, requestId);
  if (match.route === "preview") return await handlePreview(db, req, requestId);

  const auth = await getUser(req, db, requestId);
  if (!auth.ok) return auth.response;
  if (AUTH[match.route] === "jwt_entitled") {
    const guard = await guardRequest(
      db,
      auth.userId,
      requestId,
      req.method === "GET" ? "authenticated-read" : "authenticated-write",
    );
    if (!guard.ok) return guard.response;
  } else {
    const rl = await checkRateLimit(auth.userId, requestId, "authenticated-write");
    if (!rl.ok) return rl.response;
  }

  const ctx: Ctx = { db, req, requestId, userId: auth.userId, today: localToday(req) };
  switch (match.route) {
    case "road":
      return await handleGet(ctx);
    case "setup":
      return await handleSetup(ctx);
    case "event":
      return await handleEvent(ctx);
    case "finish_setup":
      return await handleFinishSetup(ctx);
    case "meet_create":
      return await handleMeetCreate(ctx);
    case "meet_update":
      return await handleMeetUpdate(ctx, match.meetId);
    case "meet_delete":
      return await handleMeetDelete(ctx, match.meetId);
    case "reflection":
      return await handleReflection(ctx, match.meetId);
    case "answers":
      return await handleAnswers(ctx);
    case "dev_reset":
      return await handleDevReset(ctx);
    default:
      return errorResponse(404, "NOT_FOUND", "Not found", requestId);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: OPTIONS_HEADERS });
  const requestId = generateRequestId();
  try {
    return await handle(req, requestId);
  } catch (e) {
    if (e instanceof HttpError) return errorResponse(e.status, e.code, e.message, requestId);
    // Class and Postgres code only: error text can carry row values.
    console.error("[road] unhandled", {
      requestId,
      error: e instanceof Error ? e.name : "unknown",
      op: e instanceof Error && "op" in e ? (e as { op: unknown }).op : undefined,
      code: e instanceof Error && "code" in e ? (e as { code: unknown }).code : undefined,
    });
    return errorResponse(500, "INTERNAL_ERROR", "Something went wrong", requestId);
  }
});
