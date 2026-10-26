import { z } from "https://esm.sh/zod@3";
import { createServiceClient } from "../_shared/supabase.ts";
import {
  corsHeaders,
  generateRequestId,
  errorResponse,
  successResponse,
} from "../_shared/response.ts";
import {
  calendarDaysBetween,
  legacyReminderBody,
  resolveTrialReminder,
  trialCompletedToday,
  type ReminderType,
  type TrialLessonProgress,
} from "./copy.ts";

// ── Body schema ──────────────────────────────────────────────────────────────

const RunBodySchema = z.object({
  dryRun: z.boolean().optional().default(false),
  /**
   * Max notifications actually SENT per run (safety cap against a runaway
   * batch / function timeout). Candidate scanning is always exhaustive — every
   * trial/active entitlement row is considered, in stable user_id order — so
   * unlike the previous `limit * 3` row scan, growth can no longer silently
   * push opted-in users out of the candidate set. When the cap is hit the run
   * reports `capped: true` (response + cron_run_log).
   */
  limit: z.number().int().min(1).max(500).optional().default(100),
  /** When true, is_dev accounts are included (useful for manual QA sends). */
  includeDevUsers: z.boolean().optional().default(false),
}).strict();

// Page size for the entitlements keyset scan and for chunked .in() lookups.
const SCAN_PAGE_SIZE = 1000;
const IN_CHUNK_SIZE = 500;

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/** Best-effort run log (cron_run_log). Never throws — observability must not break the run. */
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

// ── Types ────────────────────────────────────────────────────────────────────

type RawCandidate = {
  user_id: string;
  expo_push_token: string;
  timezone: string;
  push_reminders_enabled: boolean;
  onboarding_completed: boolean;
  is_dev: boolean;
  last_wod_completion_local_date: string | null;
  entitlement_status: string;
  entitlement_expires_at: string | null;
  last_activity_date: string | null;
};

type ResolvedCandidate = {
  userId: string;
  expoPushToken: string;
  reminderType: ReminderType;
  localDate: string;
  days: number; // 0 for evening_nudge, >=2 for multi_day_miss
};

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Returns the user's local calendar date (YYYY-MM-DD) and local hour (0-23)
 * using the stored IANA timezone. Falls back to UTC on invalid timezone.
 */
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

    const localHour = parseInt(localHourStr, 10);
    return { localDate: localDateStr, localHour: isNaN(localHour) ? now.getUTCHours() : localHour };
  } catch {
    const y = now.getUTCFullYear();
    const m = String(now.getUTCMonth() + 1).padStart(2, "0");
    const d = String(now.getUTCDate()).padStart(2, "0");
    return { localDate: `${y}-${m}-${d}`, localHour: now.getUTCHours() };
  }
}

/**
 * Mirrors requireEntitlement() in _shared/entitlement.ts.
 * Returns true only for trial/active that haven't expired.
 */
function isEntitlementValid(status: string, expiresAt: string | null): boolean {
  if (status !== "trial" && status !== "active") return false;
  if (expiresAt && new Date(expiresAt) < new Date()) return false;
  return true;
}

/**
 * Paid subscribers, and trial users with 3+ lessons who have not completed
 * one today. Also the fallback when trial progress cannot be loaded.
 * Priority: multi_day_miss > evening_nudge.
 * Returns null if neither applies (outside 7pm, or already completed today).
 */
function resolveReminderType(
  candidate: RawCandidate,
  localDate: string,
  localHour: number,
): { type: "evening_nudge" | "multi_day_miss"; days: number } | null {
  // Must be in the 19:00–19:59 evening window
  if (localHour !== 19) return null;

  // multi_day_miss: last_activity_date is non-null and ≥2 calendar days ago
  if (candidate.last_activity_date) {
    const days = calendarDaysBetween(candidate.last_activity_date, localDate);
    if (days >= 2) {
      return { type: "multi_day_miss", days };
    }
  }

  // evening_nudge: no lesson of any type completed today.
  // last_activity_date is set by complete_lesson for every new completion
  // (active-pack day, other packs, library). last_wod is the narrower
  // current-day-pack flag and is kept as a fallback.
  const completedAnyLessonToday =
    candidate.last_activity_date === localDate ||
    candidate.last_wod_completion_local_date === localDate;
  if (!completedAnyLessonToday) {
    return { type: "evening_nudge", days: 0 };
  }

  return null;
}

const TrialProgressRowSchema = z.object({
  user_id: z.string().uuid(),
  lesson_count: z.number().int().nonnegative(),
  last_local_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  nudged_before: z.boolean(),
}).strict();

/** Trial users in the 7pm window. Progress is loaded only for this set. */
function trialUsersInEveningWindow(
  candidates: RawCandidate[],
  includeDevUsers: boolean,
): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (candidate.entitlement_status !== "trial") continue;
    if (candidate.is_dev && !includeDevUsers) continue;
    if (!isEntitlementValid(candidate.entitlement_status, candidate.entitlement_expires_at)) continue;
    if (getUserLocalDateTime(candidate.timezone).localHour !== 19) continue;
    if (seen.has(candidate.user_id)) continue;
    seen.add(candidate.user_id);
    ids.push(candidate.user_id);
  }
  return ids;
}

/**
 * Aggregated lesson counts for the trial copy. Returns null when the count
 * cannot be trusted — callers then keep the legacy reminder instead of
 * guessing "first workout".
 */
async function loadTrialProgress(
  supabase: ReturnType<typeof createServiceClient>,
  userIds: string[],
  requestId: string,
): Promise<Map<string, TrialLessonProgress> | null> {
  const map = new Map<string, TrialLessonProgress>();
  if (userIds.length === 0) return map;

  for (const ids of chunk(userIds, IN_CHUNK_SIZE)) {
    const { data, error } = await supabase.rpc("push_reminder_trial_progress", {
      p_user_ids: ids,
    });
    if (error || data == null) {
      console.error("[push-reminders] trial progress query failed", {
        requestId,
        message: error?.message ?? "empty response",
      });
      return null;
    }

    const parsed = z.array(TrialProgressRowSchema).safeParse(data);
    if (!parsed.success) {
      console.error("[push-reminders] trial progress response invalid", {
        requestId,
        message: parsed.error.issues[0]?.message ?? "invalid",
      });
      return null;
    }

    for (const row of parsed.data) {
      map.set(row.user_id, {
        count: row.lesson_count,
        lastLocalDate: row.last_local_date,
        nudgedBefore: row.nudged_before,
      });
    }
    for (const id of ids) {
      if (!map.has(id)) {
        console.error("[push-reminders] trial progress missing user", { requestId, userId: id });
        return null;
      }
    }
  }

  return map;
}

// ── Expo Push API ─────────────────────────────────────────────────────────────

type ExpoPushResult =
  | { ok: true }
  | { ok: false; deviceNotRegistered: boolean; message: string };

async function sendExpoPush(
  accessToken: string,
  to: string,
  title: string,
  body: string,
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
      body: JSON.stringify({ to, title, body, sound: "default" }),
    });

    const json = (await res.json().catch(() => ({}))) as {
      data?: { status?: string; details?: { error?: string }; message?: string };
    };

    if (!res.ok) {
      return {
        ok: false,
        deviceNotRegistered: false,
        message: `Expo API returned ${res.status}`,
      };
    }

    const data = json.data;
    if (data?.status === "error") {
      const isUnregistered = data.details?.error === "DeviceNotRegistered";
      return {
        ok: false,
        deviceNotRegistered: isUnregistered,
        message: data.details?.error ?? data.message ?? "Expo push error",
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

// ── Main handler ─────────────────────────────────────────────────────────────

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const requestId = generateRequestId();

  if (req.method !== "POST") {
    return errorResponse(405, "VALIDATION_ERROR", "Method not allowed", requestId);
  }

  // Gate: feature flag must be explicitly enabled
  const remindersEnabled = Deno.env.get("PUSH_REMINDERS_ENABLED");
  if (remindersEnabled !== "true") {
    console.log("[push-reminders] PUSH_REMINDERS_ENABLED is not 'true' — no-op", { requestId });
    return successResponse({ enabled: false, sent: 0 }, requestId);
  }

  // Auth: x-cron-secret
  const cronSecret = Deno.env.get("PUSH_REMINDER_CRON_SECRET") ?? "";
  const providedSecret = req.headers.get("x-cron-secret") ?? "";
  if (!cronSecret || providedSecret !== cronSecret) {
    return errorResponse(401, "UNAUTHENTICATED", "Invalid cron secret", requestId);
  }

  // Expo access token (required unless dryRun)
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

  // ── Query candidates ───────────────────────────────────────────────────────
  // Flat queries instead of one complex multi-table join, since there is no
  // direct FK from push_tokens to entitlements.

  // 1. Active/trial entitlements (rough filter — expiry checked client-side).
  // Exhaustive keyset scan in user_id order: EVERY trial/active row is
  // considered. The previous `.limit(limit * 3)` with no ORDER BY read an
  // arbitrary 300-row subset, which would silently drop opted-in users once
  // the subscriber count passed it.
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
      console.error("[push-reminders] Failed to query entitlements", {
        requestId,
        message: entError.message,
      });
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

  const eligibleUserIds = [...validEntMap.keys()];

  // 2. Profiles: onboarded + reminders enabled (chunked .in() so the query
  // stays well-formed at any subscriber count).
  const profileMap = new Map<string, {
    is_dev: boolean;
    last_wod_completion_local_date: string | null;
  }>();
  for (const ids of chunk(eligibleUserIds, IN_CHUNK_SIZE)) {
    const { data: profileRows, error: profileError } = await supabase
      .from("profiles")
      .select("id, push_reminders_enabled, onboarding_completed, is_dev, last_wod_completion_local_date")
      .in("id", ids)
      .eq("push_reminders_enabled", true)
      .eq("onboarding_completed", true);

    if (profileError) {
      console.error("[push-reminders] Failed to query profiles", {
        requestId,
        message: profileError.message,
      });
      await logRun(supabase, requestId, startedAt, false, {}, `profiles query: ${profileError.message}`);
      return errorResponse(500, "INTERNAL_ERROR", "Failed to load candidates", requestId);
    }

    for (const p of (profileRows ?? [])) {
      profileMap.set(p.id, {
        is_dev: p.is_dev,
        last_wod_completion_local_date: p.last_wod_completion_local_date,
      });
    }
  }

  if (profileMap.size === 0) {
    const empty = { dry_run: dryRun, checked: 0, eligible: 0, sent: 0 };
    await logRun(supabase, requestId, startedAt, true, empty);
    return successResponse(empty, requestId);
  }

  const onboardedUserIds = [...profileMap.keys()];

  // 3. Push tokens (active only) + 4. user streaks — chunked like profiles.
  const tokenRows: Array<{ user_id: string; expo_push_token: string; timezone: string }> = [];
  const streakMap = new Map<string, string | null>();
  for (const ids of chunk(onboardedUserIds, IN_CHUNK_SIZE)) {
    const { data: tokenPage, error: tokenError } = await supabase
      .from("push_tokens")
      .select("user_id, expo_push_token, timezone")
      .in("user_id", ids)
      .is("disabled_at", null);

    if (tokenError) {
      console.error("[push-reminders] Failed to query push_tokens", {
        requestId,
        message: tokenError.message,
      });
      await logRun(supabase, requestId, startedAt, false, {}, `push_tokens query: ${tokenError.message}`);
      return errorResponse(500, "INTERNAL_ERROR", "Failed to load candidates", requestId);
    }
    tokenRows.push(...(tokenPage ?? []));

    const { data: streakRows } = await supabase
      .from("user_streaks")
      .select("user_id, last_activity_date")
      .in("user_id", ids);
    for (const s of (streakRows ?? [])) {
      streakMap.set(s.user_id, s.last_activity_date);
    }
  }

  // Build flat candidate list (one row per token)
  const candidates: RawCandidate[] = tokenRows.map((t) => {
    const profile = profileMap.get(t.user_id)!;
    const ent = validEntMap.get(t.user_id)!;
    return {
      user_id: t.user_id,
      expo_push_token: t.expo_push_token,
      timezone: t.timezone,
      push_reminders_enabled: true,
      onboarding_completed: true,
      is_dev: profile.is_dev,
      last_wod_completion_local_date: profile.last_wod_completion_local_date,
      entitlement_status: ent.status,
      entitlement_expires_at: ent.expires_at,
      last_activity_date: streakMap.get(t.user_id) ?? null,
    };
  });

  const result = {
    dry_run: dryRun,
    checked: candidates.length,
    eligible: 0,
    sent: 0,
    skipped_duplicate: 0,
    skipped_out_of_window: 0,
    skipped_wod_complete: 0,
    skipped_entitlement_expired: 0,
    skipped_dev: 0,
    failed: 0,
    // True when the per-run send cap (`limit`) stopped the loop early. The
    // remaining eligible users were NOT sent to this run — visible here and in
    // cron_run_log instead of a silent mid-batch function timeout.
    capped: false,
    /** True when trial lesson counts could not be loaded. Those users got the legacy copy. */
    trial_progress_failed: false,
    dry_run_would_send: [] as Array<{
      user_id: string;
      reminder_type: string;
      local_date: string;
      days: number;
      body: string;
    }>,
  };

  const trialWindowIds = trialUsersInEveningWindow(candidates, includeDevUsers);
  const trialProgress = await loadTrialProgress(supabase, trialWindowIds, requestId);
  if (trialWindowIds.length > 0 && !trialProgress) {
    result.trial_progress_failed = true;
  }

  for (const candidate of candidates) {
    if (!dryRun && result.sent >= limit) {
      result.capped = true;
      break;
    }
    // Skip is_dev accounts unless explicitly requested
    if (candidate.is_dev && !includeDevUsers) {
      result.skipped_dev += 1;
      continue;
    }

    // Entitlement expiry check (mirrors requireEntitlement)
    if (!isEntitlementValid(candidate.entitlement_status, candidate.entitlement_expires_at)) {
      result.skipped_entitlement_expired += 1;
      continue;
    }

    // Compute user local time
    const { localDate, localHour } = getUserLocalDateTime(candidate.timezone);

    // Trial users with notifications on get progress-specific copy, including
    // a come-back line when today's lesson is already done. Paid subscribers
    // stay on the legacy reminder and still get nothing after completing today.
    let resolved: { type: ReminderType; days: number } | null = null;
    let body = "";
    let trialMeta: { lessonCount: number; body: string } | null = null;
    if (candidate.entitlement_status === "trial" && localHour === 19 && trialProgress) {
      const progress = trialProgress.get(candidate.user_id);
      if (progress) {
        const completedToday = trialCompletedToday(
          progress.lastLocalDate,
          candidate.last_activity_date,
          candidate.last_wod_completion_local_date,
          localDate,
        );
        const trialResolved = resolveTrialReminder(progress, localDate, completedToday);
        if (trialResolved) {
          resolved = trialResolved;
          body = trialResolved.body;
          trialMeta = { lessonCount: progress.count, body: trialResolved.body };
        }
      }
    }

    if (!resolved) {
      const legacy = resolveReminderType(candidate, localDate, localHour);
      if (!legacy) {
        if (localHour !== 19) {
          result.skipped_out_of_window += 1;
        } else {
          result.skipped_wod_complete += 1;
        }
        continue;
      }
      resolved = legacy;
      body = legacyReminderBody(legacy.type, legacy.days);
    }

    result.eligible += 1;

    const title = "Relentless";

    if (dryRun) {
      result.dry_run_would_send.push({
        user_id: candidate.user_id,
        reminder_type: resolved.type,
        local_date: localDate,
        days: resolved.days,
        body,
      });
      continue;
    }

    // Trial copy uses reminder_type trial_progress, while a 3+ lesson miss
    // still uses the legacy type. Either can follow the other if a lesson is
    // completed during the 7pm hour. One push per local day.
    if (candidate.entitlement_status === "trial") {
      const { data: alreadySent, error: alreadyErr } = await supabase
        .from("push_notification_sends")
        .select("id")
        .eq("user_id", candidate.user_id)
        .eq("local_date", localDate)
        .limit(1);
      if (alreadyErr) {
        console.error("[push-reminders] Failed to check same-day send", {
          requestId,
          userId: candidate.user_id,
          message: alreadyErr.message,
        });
        result.failed += 1;
        continue;
      }
      if (alreadySent && alreadySent.length > 0) {
        result.skipped_duplicate += 1;
        continue;
      }
    }

    // Claim the send slot (dedupe: unique on user_id, local_date, reminder_type)
    const { data: claimData, error: claimError } = await supabase
      .from("push_notification_sends")
      .insert({
        user_id: candidate.user_id,
        local_date: localDate,
        reminder_type: resolved.type,
        expo_push_token: candidate.expo_push_token,
        dry_run: false,
        metadata: {
          request_id: requestId,
          days: resolved.days,
          ...(trialMeta ? { lesson_count: trialMeta.lessonCount, body: trialMeta.body } : {}),
        },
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

    // Send the notification
    const pushResult = await sendExpoPush(
      expoAccessToken,
      candidate.expo_push_token,
      title,
      body,
      requestId,
    );

    if (pushResult.ok) {
      await supabase
        .from("push_notification_sends")
        .update({ sent_at: new Date().toISOString() })
        .eq("id", claimData.id);
      result.sent += 1;
      continue;
    }

    // Handle DeviceNotRegistered: disable the token so it is excluded from future runs
    if (pushResult.deviceNotRegistered) {
      await supabase
        .from("push_tokens")
        .update({ disabled_at: new Date().toISOString() })
        .eq("expo_push_token", candidate.expo_push_token);
    }

    console.error("[push-reminders] Push send failed", {
      requestId,
      userId: candidate.user_id,
      reminderType: resolved.type,
      deviceNotRegistered: pushResult.deviceNotRegistered,
      message: pushResult.message,
    });

    await supabase
      .from("push_notification_sends")
      .update({
        metadata: {
          request_id: requestId,
          days: resolved.days,
          ...(trialMeta ? { lesson_count: trialMeta.lessonCount, body: trialMeta.body } : {}),
          error: pushResult.message,
          device_not_registered: pushResult.deviceNotRegistered,
        },
      })
      .eq("id", claimData.id);

    result.failed += 1;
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
