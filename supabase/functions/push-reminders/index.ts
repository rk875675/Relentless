import { z } from "https://esm.sh/zod@3";
import { createServiceClient } from "../_shared/supabase.ts";
import {
  corsHeaders,
  generateRequestId,
  errorResponse,
  successResponse,
} from "../_shared/response.ts";
import { capturePostHogBatch } from "../_shared/posthog.ts";
import {
  resolveMainHour,
  resolveReminderCopy,
  slotForHour,
  type ReminderSlot,
} from "./copy.ts";
import {
  addRoadCompletion,
  localDateWindow,
  parseRoadFlag,
  reminderFactsFor,
  ROAD_PROGRAM_ID,
  roadCandidateIds,
  roadDoneToday,
  type RoadCompletions,
  roadUserIds,
} from "./road.ts";

const RunBodySchema = z.object({
  dryRun: z.boolean().optional().default(false),
  /**
   * Max notifications actually SENT per run. The default matches the hard max
   * so an 8am cohort is not cut off at 100. Candidate scanning stays exhaustive.
   */
  limit: z.number().int().min(1).max(500).optional().default(500),
  includeDevUsers: z.boolean().optional().default(false),
}).strict();

const SCAN_PAGE_SIZE = 1000;
const IN_CHUNK_SIZE = 500;

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

async function logRun(
  supabase: ReturnType<typeof createServiceClient>,
  requestId: string,
  startedAt: string,
  ok: boolean,
  summary: Record<string, unknown>,
  error?: string,
): Promise<void> {
  try {
    const { error: insErr } = await supabase.from("cron_run_log").insert({
      function_name: "push-reminders",
      request_id: requestId,
      started_at: startedAt,
      ok,
      summary,
      error: error ?? null,
    });
    if (insErr) console.error("[push-reminders] cron_run_log insert failed", { requestId, message: insErr.message });
  } catch (e) {
    console.error("[push-reminders] cron_run_log insert threw", { requestId, message: e instanceof Error ? e.message : String(e) });
  }
}

type RawCandidate = {
  user_id: string;
  expo_push_token: string;
  timezone: string;
  is_dev: boolean;
  entitlement_status: string;
  entitlement_expires_at: string | null;
};

type ReminderContext = {
  programTitle: string | null;
  programDay: number | null;
  lessonId: string | null;
  currentStreak: number;
  lastActivityDate: string | null;
  freezeUsedOn: string | null;
  lastCompletedAt: string | null;
  lessonCount: number;
  wodCompletedOn: string | null;
  reminderHour: number | null;
  lastMainKey: string | null;
  lastLastChanceKey: string | null;
};

const Ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const ContextRowSchema = z.object({
  user_id: z.string().uuid(),
  program_title: z.string().nullable(),
  program_day: z.number().int().nullable(),
  lesson_id: z.string().uuid().nullable(),
  current_streak: z.number().int(),
  last_activity_date: Ymd.nullable(),
  freeze_used_on: Ymd.nullable(),
  last_completed_at: z.string().nullable(),
  lesson_count: z.number().int().nonnegative(),
  wod_completed_on: Ymd.nullable(),
  reminder_hour: z.number().int().nullable(),
  reminder_minute: z.number().int().nullable(),
  last_main_key: z.string().nullable(),
  last_last_chance_key: z.string().nullable(),
}).strict();

function getUserLocalDateTime(timezone: string): { localDate: string; localHour: number } {
  const now = new Date();
  try {
    const localDateStr = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
    const localHourStr = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hour: "numeric",
      hour12: false,
    }).format(now);
    const parsed = parseInt(localHourStr, 10);
    const localHour = Number.isNaN(parsed) ? now.getUTCHours() : (parsed === 24 ? 0 : parsed);
    return { localDate: localDateStr, localHour };
  } catch {
    const y = now.getUTCFullYear();
    const m = String(now.getUTCMonth() + 1).padStart(2, "0");
    const d = String(now.getUTCDate()).padStart(2, "0");
    return { localDate: `${y}-${m}-${d}`, localHour: now.getUTCHours() };
  }
}

function isEntitlementValid(status: string, expiresAt: string | null): boolean {
  if (status !== "trial" && status !== "active") return false;
  if (expiresAt && new Date(expiresAt) < new Date()) return false;
  return true;
}

async function loadContext(
  supabase: ReturnType<typeof createServiceClient>,
  userIds: string[],
  requestId: string,
): Promise<Map<string, ReminderContext> | null> {
  const map = new Map<string, ReminderContext>();
  if (userIds.length === 0) return map;
  for (const ids of chunk(userIds, IN_CHUNK_SIZE)) {
    const { data, error } = await supabase.rpc("push_reminder_context", { p_user_ids: ids });
    if (error || data == null) {
      console.error("[push-reminders] context query failed", {
        requestId,
        message: error?.message ?? "empty response",
      });
      return null;
    }
    const parsed = z.array(ContextRowSchema).safeParse(data);
    if (!parsed.success) {
      console.error("[push-reminders] context response invalid", {
        requestId,
        message: parsed.error.issues[0]?.message ?? "invalid",
      });
      return null;
    }
    for (const row of parsed.data) {
      map.set(row.user_id, {
        programTitle: row.program_title,
        programDay: row.program_day,
        lessonId: row.lesson_id,
        currentStreak: row.current_streak,
        lastActivityDate: row.last_activity_date,
        freezeUsedOn: row.freeze_used_on,
        lastCompletedAt: row.last_completed_at,
        lessonCount: row.lesson_count,
        wodCompletedOn: row.wod_completed_on,
        reminderHour: row.reminder_hour,
        lastMainKey: row.last_main_key,
        lastLastChanceKey: row.last_last_chance_key,
      });
    }
  }
  return map;
}

/**
 * Zoe Road users among these candidates, and the days they finished a road
 * lesson. One flag read, then bulk queries. If a read fails, log and treat
 * everyone as non-road so the existing reminders still go out.
 */
async function loadRoadState(
  supabase: ReturnType<typeof createServiceClient>,
  userIds: string[],
  requestId: string,
): Promise<{ users: Set<string>; done: RoadCompletions }> {
  const none = { users: new Set<string>(), done: new Map() as RoadCompletions };
  try {
    const { data: flagRow, error: flagError } = await supabase
      .from("feature_flags")
      .select("enabled, metadata")
      .eq("key", "zoe_road")
      .maybeSingle();
    if (flagError) throw new Error(`feature_flags: ${flagError.message}`);
    const flag = parseRoadFlag(flagRow);

    const active: string[] = [];
    for (const ids of chunk(roadCandidateIds(flag, userIds), IN_CHUNK_SIZE)) {
      const { data, error } = await supabase
        .from("road_profiles")
        .select("user_id")
        .in("user_id", ids)
        .eq("status", "active");
      if (error) throw new Error(`road_profiles: ${error.message}`);
      for (const row of data ?? []) active.push(row.user_id as string);
    }
    const users = roadUserIds(flag, active);
    const done: RoadCompletions = new Map();
    if (users.size === 0) return { users, done };

    const { from, to } = localDateWindow(new Date());
    for (const ids of chunk([...users], IN_CHUNK_SIZE)) {
      for (let offset = 0; ; offset += SCAN_PAGE_SIZE) {
        const { data, error } = await supabase
          .from("user_lesson_completions")
          .select("id, user_id, completion_local_date, lessons!inner(program_id)")
          .in("user_id", ids)
          .eq("lessons.program_id", ROAD_PROGRAM_ID)
          .gte("completion_local_date", from)
          .lte("completion_local_date", to)
          .order("id", { ascending: true })
          .range(offset, offset + SCAN_PAGE_SIZE - 1);
        if (error) throw new Error(`user_lesson_completions: ${error.message}`);
        for (const row of data ?? []) {
          addRoadCompletion(done, row.user_id as string, row.completion_local_date as string | null);
        }
        if (!data || data.length < SCAN_PAGE_SIZE) break;
      }
    }
    return { users, done };
  } catch (e) {
    console.error("[push-reminders] road state query failed; treating all as non-road", {
      requestId,
      message: e instanceof Error ? e.message : String(e),
    });
    return none;
  }
}

type ExpoPushResult =
  | { ok: true }
  | { ok: false; deviceNotRegistered: boolean; message: string };

async function sendExpoPush(
  accessToken: string,
  to: string,
  body: string,
  data: Record<string, string>,
  requestId: string,
): Promise<ExpoPushResult> {
  try {
    const res = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        to,
        title: "Relentless",
        body,
        sound: "default",
        data,
      }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      data?: { status?: string; details?: { error?: string }; message?: string };
    };
    if (!res.ok) {
      return { ok: false, deviceNotRegistered: false, message: `Expo API returned ${res.status}` };
    }
    const payload = json.data;
    if (payload?.status === "error") {
      const isUnregistered = payload.details?.error === "DeviceNotRegistered";
      return {
        ok: false,
        deviceNotRegistered: isUnregistered,
        message: payload.details?.error ?? payload.message ?? "Expo push error",
      };
    }
    return { ok: true };
  } catch (err) {
    console.error("[push-reminders] Expo push network error", {
      requestId,
      message: err instanceof Error ? err.message : String(err),
    });
    return {
      ok: false,
      deviceNotRegistered: false,
      message: err instanceof Error ? err.message : "Network error",
    };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const requestId = generateRequestId();

  if (req.method !== "POST") {
    return errorResponse(405, "VALIDATION_ERROR", "Method not allowed", requestId);
  }

  const remindersEnabled = Deno.env.get("PUSH_REMINDERS_ENABLED");
  if (remindersEnabled !== "true") {
    console.log("[push-reminders] PUSH_REMINDERS_ENABLED is not 'true' — no-op", { requestId });
    return successResponse({ enabled: false, sent: 0 }, requestId);
  }

  const cronSecret = Deno.env.get("PUSH_REMINDER_CRON_SECRET") ?? "";
  const providedSecret = req.headers.get("x-cron-secret") ?? "";
  if (!cronSecret || providedSecret !== cronSecret) {
    return errorResponse(401, "UNAUTHENTICATED", "Invalid cron secret", requestId);
  }

  const expoAccessToken = Deno.env.get("EXPO_ACCESS_TOKEN") ?? "";

  let body: unknown = {};
  try {
    const text = await req.text();
    body = text ? JSON.parse(text) : {};
  } catch {
    return errorResponse(400, "VALIDATION_ERROR", "Invalid JSON body", requestId);
  }

  const parsed = RunBodySchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid request body",
      requestId,
    );
  }

  const { dryRun, limit, includeDevUsers } = parsed.data;

  if (!dryRun && !expoAccessToken) {
    console.error("[push-reminders] EXPO_ACCESS_TOKEN not configured", { requestId });
    return errorResponse(500, "INTERNAL_ERROR", "Expo access token not configured", requestId);
  }

  const supabase = createServiceClient();
  const startedAt = new Date().toISOString();

  const validEntMap = new Map<string, { status: string; expires_at: string | null }>();
  let lastUserId: string | null = null;
  for (;;) {
    let entQuery = supabase
      .from("entitlements")
      .select("user_id, status, expires_at")
      .in("status", ["trial", "active"])
      .order("user_id", { ascending: true })
      .limit(SCAN_PAGE_SIZE);
    if (lastUserId) entQuery = entQuery.gt("user_id", lastUserId);

    const { data: entRows, error: entError } = await entQuery;
    if (entError) {
      console.error("[push-reminders] Failed to query entitlements", { requestId, message: entError.message });
      await logRun(supabase, requestId, startedAt, false, {}, `entitlements query: ${entError.message}`);
      return errorResponse(500, "INTERNAL_ERROR", "Failed to load candidates", requestId);
    }
    for (const e of (entRows ?? [])) {
      if (isEntitlementValid(e.status, e.expires_at)) {
        validEntMap.set(e.user_id, { status: e.status, expires_at: e.expires_at });
      }
    }
    if (!entRows || entRows.length < SCAN_PAGE_SIZE) break;
    lastUserId = entRows[entRows.length - 1].user_id as string;
  }

  if (validEntMap.size === 0) {
    const empty = { dry_run: dryRun, checked: 0, eligible: 0, sent: 0 };
    await logRun(supabase, requestId, startedAt, true, empty);
    return successResponse(empty, requestId);
  }

  const profileMap = new Map<string, { is_dev: boolean }>();
  for (const ids of chunk([...validEntMap.keys()], IN_CHUNK_SIZE)) {
    const { data: profileRows, error: profileError } = await supabase
      .from("profiles")
      .select("id, is_dev")
      .in("id", ids)
      .eq("push_reminders_enabled", true)
      .eq("onboarding_completed", true);
    if (profileError) {
      console.error("[push-reminders] Failed to query profiles", { requestId, message: profileError.message });
      await logRun(supabase, requestId, startedAt, false, {}, `profiles query: ${profileError.message}`);
      return errorResponse(500, "INTERNAL_ERROR", "Failed to load candidates", requestId);
    }
    for (const p of (profileRows ?? [])) {
      profileMap.set(p.id, { is_dev: p.is_dev });
    }
  }

  if (profileMap.size === 0) {
    const empty = { dry_run: dryRun, checked: 0, eligible: 0, sent: 0 };
    await logRun(supabase, requestId, startedAt, true, empty);
    return successResponse(empty, requestId);
  }

  const tokenRows: Array<{ user_id: string; expo_push_token: string; timezone: string }> = [];
  for (const ids of chunk([...profileMap.keys()], IN_CHUNK_SIZE)) {
    const { data: tokenPage, error: tokenError } = await supabase
      .from("push_tokens")
      .select("user_id, expo_push_token, timezone")
      .in("user_id", ids)
      .is("disabled_at", null);
    if (tokenError) {
      console.error("[push-reminders] Failed to query push_tokens", { requestId, message: tokenError.message });
      await logRun(supabase, requestId, startedAt, false, {}, `push_tokens query: ${tokenError.message}`);
      return errorResponse(500, "INTERNAL_ERROR", "Failed to load candidates", requestId);
    }
    tokenRows.push(...(tokenPage ?? []));
  }

  const candidates: RawCandidate[] = tokenRows.map((t) => {
    const profile = profileMap.get(t.user_id)!;
    const ent = validEntMap.get(t.user_id)!;
    return {
      user_id: t.user_id,
      expo_push_token: t.expo_push_token,
      timezone: t.timezone,
      is_dev: profile.is_dev,
      entitlement_status: ent.status,
      entitlement_expires_at: ent.expires_at,
    };
  });

  const context = await loadContext(supabase, [...new Set(candidates.map((c) => c.user_id))], requestId);
  if (!context) {
    await logRun(supabase, requestId, startedAt, false, { checked: candidates.length }, "context query failed");
    return errorResponse(500, "INTERNAL_ERROR", "Failed to load reminder context", requestId);
  }

  const road = await loadRoadState(supabase, [...new Set(candidates.map((c) => c.user_id))], requestId);

  // Trial signups first, and within trial the people who have not started yet.
  candidates.sort((a, b) => {
    const aTrial = a.entitlement_status === "trial" ? 0 : 1;
    const bTrial = b.entitlement_status === "trial" ? 0 : 1;
    if (aTrial !== bTrial) return aTrial - bTrial;
    const aLessons = context.get(a.user_id)?.lessonCount ?? 9999;
    const bLessons = context.get(b.user_id)?.lessonCount ?? 9999;
    if (aLessons !== bLessons) return aLessons - bLessons;
    return a.user_id < b.user_id ? -1 : a.user_id > b.user_id ? 1 : 0;
  });

  const result = {
    dry_run: dryRun,
    checked: candidates.length,
    eligible: 0,
    sent: 0,
    sent_trial: 0,
    skipped_duplicate: 0,
    skipped_out_of_window: 0,
    skipped_wod_complete: 0,
    skipped_entitlement_expired: 0,
    skipped_dev: 0,
    skipped_context: 0,
    failed: 0,
    capped: false,
    dry_run_would_send: [] as Array<{
      user_id: string;
      reminder_type: ReminderSlot;
      local_date: string;
      template_key: string;
      body: string;
    }>,
  };

  const analytics: Array<{
    distinctId: string;
    event: string;
    properties: Record<string, unknown>;
    insertId: string;
  }> = [];

  for (const candidate of candidates) {
    if (!dryRun && result.sent >= limit) {
      result.capped = true;
      break;
    }
    if (candidate.is_dev && !includeDevUsers) {
      result.skipped_dev += 1;
      continue;
    }
    if (!isEntitlementValid(candidate.entitlement_status, candidate.entitlement_expires_at)) {
      result.skipped_entitlement_expired += 1;
      continue;
    }

    const rawFacts = context.get(candidate.user_id);
    if (!rawFacts) {
      result.skipped_context += 1;
      continue;
    }
    const isRoad = road.users.has(candidate.user_id);
    const facts = reminderFactsFor(rawFacts, isRoad);

    const { localDate, localHour } = getUserLocalDateTime(candidate.timezone);
    const completedToday = facts.wodCompletedOn === localDate ||
      (isRoad && roadDoneToday(road.done, candidate.user_id, localDate));
    const mainHour = resolveMainHour(
      facts.reminderHour,
      facts.lastCompletedAt ? new Date(facts.lastCompletedAt) : null,
      candidate.timezone,
    );
    const slot = slotForHour(localHour, mainHour, false);
    if (!slot) {
      result.skipped_out_of_window += 1;
      continue;
    }
    if (completedToday) {
      result.skipped_wod_complete += 1;
      continue;
    }

    const trial = candidate.entitlement_status === "trial";
    const copy = resolveReminderCopy({
      slot,
      trial,
      lessonCount: facts.lessonCount,
      programDay: facts.programDay,
      packTitle: facts.programTitle,
      streak: facts.currentStreak,
      lastActivityDate: facts.lastActivityDate,
      localDate,
      freezeUsedOn: facts.freezeUsedOn,
      lastTemplateKey: slot === "main" ? facts.lastMainKey : facts.lastLastChanceKey,
    });

    result.eligible += 1;

    if (dryRun) {
      result.dry_run_would_send.push({
        user_id: candidate.user_id,
        reminder_type: slot,
        local_date: localDate,
        template_key: copy.templateKey,
        body: copy.body,
      });
      continue;
    }

    const metadata = {
      request_id: requestId,
      template_key: copy.templateKey,
      lesson_count: facts.lessonCount,
      program_day: facts.programDay,
      entitlement_status: candidate.entitlement_status,
    };

    const { data: claimData, error: claimError } = await supabase
      .from("push_notification_sends")
      .insert({
        user_id: candidate.user_id,
        local_date: localDate,
        reminder_type: slot,
        expo_push_token: candidate.expo_push_token,
        dry_run: false,
        metadata,
      })
      .select("id")
      .single();

    if (claimError) {
      if (claimError.code === "23505") {
        result.skipped_duplicate += 1;
        continue;
      }
      console.error("[push-reminders] Failed to claim send slot", {
        requestId,
        userId: candidate.user_id,
        message: claimError.message,
      });
      result.failed += 1;
      continue;
    }

    const data: Record<string, string> = {
      kind: "workout_reminder",
      templateKey: copy.templateKey,
      slot,
    };
    if (facts.lessonId) data.lessonId = facts.lessonId;

    const pushResult = await sendExpoPush(
      expoAccessToken,
      candidate.expo_push_token,
      copy.body,
      data,
      requestId,
    );

    if (pushResult.ok) {
      await supabase
        .from("push_notification_sends")
        .update({ sent_at: new Date().toISOString() })
        .eq("id", claimData.id);
      result.sent += 1;
      if (trial) result.sent_trial += 1;
      analytics.push({
        distinctId: candidate.user_id,
        event: "push_sent",
        insertId: claimData.id as string,
        properties: {
          template_key: copy.templateKey,
          slot,
          entitlement_status: candidate.entitlement_status,
          program_day: facts.programDay,
          lesson_count: facts.lessonCount,
          trial,
        },
      });
      continue;
    }

    if (pushResult.deviceNotRegistered) {
      await supabase
        .from("push_tokens")
        .update({ disabled_at: new Date().toISOString() })
        .eq("expo_push_token", candidate.expo_push_token);
    }

    console.error("[push-reminders] Push send failed", {
      requestId,
      userId: candidate.user_id,
      reminderType: slot,
      deviceNotRegistered: pushResult.deviceNotRegistered,
      message: pushResult.message,
    });

    await supabase
      .from("push_notification_sends")
      .update({
        metadata: {
          ...metadata,
          error: pushResult.message,
          device_not_registered: pushResult.deviceNotRegistered,
        },
      })
      .eq("id", claimData.id);

    result.failed += 1;
  }

  if (!dryRun && analytics.length > 0) {
    await capturePostHogBatch(analytics);
  }

  if (result.capped) {
    console.error("[push-reminders] Send cap reached — remaining eligible users not sent this run", {
      requestId,
      limit,
      eligible: result.eligible,
      sent: result.sent,
    });
  }

  const { dry_run_would_send: _wouldSend, ...logSummary } = result;
  await logRun(supabase, requestId, startedAt, true, logSummary);
  return successResponse(result, requestId);
});
