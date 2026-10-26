import { createServiceClient } from "../_shared/supabase.ts";
import {
  corsHeaders,
  generateRequestId,
  errorResponse,
  successResponse,
} from "../_shared/response.ts";
import { getUser } from "../_shared/auth.ts";
import { guardRequest } from "../_shared/request_guard.ts";
import { parseProgramAnchor, resolveLocalTodayYmd } from "../_shared/client_day.ts";
import { ensureProgramStartIfHome } from "../_shared/program_start.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const requestId = generateRequestId();

  if (req.method !== "GET") {
    return errorResponse(405, "VALIDATION_ERROR", "Method not allowed", requestId);
  }

  const supabase = createServiceClient();
  const auth = await getUser(req, supabase, requestId);
  if (!auth.ok) return auth.response;

  const guard = await guardRequest(supabase, auth.userId, requestId, "authenticated-read");
  if (!guard.ok) return guard.response;

  const localYmd = resolveLocalTodayYmd(req);
  const anchor = parseProgramAnchor(req);

  // Distinct days with any completion in the last 7 local days (inclusive of
  // today). Additive field for the weekly consistency view; bounded to 7 days.
  const weekStartYmd = addDaysYmd(localYmd, -6);
  const [streakRes, profileRes, recentRes] = await Promise.all([
    supabase
      .from("user_streaks")
      .select("current_streak, longest_streak, last_activity_date, updated_at")
      .eq("user_id", auth.userId)
      .single(),
    supabase
      .from("profiles")
      .select("streak_freeze_used_local_date")
      .eq("id", auth.userId)
      .single(),
    supabase
      .from("user_lesson_completions")
      .select("completion_local_date")
      .eq("user_id", auth.userId)
      .gte("completion_local_date", weekStartYmd)
      .lte("completion_local_date", localYmd)
      .limit(200),
    // Independent of the reads above (it only sets program_start_date).
    ensureProgramStartIfHome(supabase, auth.userId, localYmd, anchor),
  ]);

  const freezeUsedOn = (profileRes.data?.streak_freeze_used_local_date as string | null) ?? null;
  const streak_freeze_available = localYmd
    ? streakFreezeAvailable(freezeUsedOn, localYmd)
    : freezeUsedOn == null;
  // Kept so already-shipped app builds still treat "used" as the freeze being spent.
  const freebie_used = !streak_freeze_available;
  const streak_freeze_resets_on = streak_freeze_available || !localYmd
    ? null
    : nextMondayYmd(localYmd);
  const recent_active_dates = [
    ...new Set(
      ((recentRes.data ?? []) as Array<{ completion_local_date: string }>)
        .map((r) => r.completion_local_date),
    ),
  ].sort();

  if (streakRes.error || !streakRes.data) {
    return successResponse(
      {
        current_streak: 0,
        longest_streak: 0,
        last_activity_date: null,
        updated_at: null,
        freebie_used,
        streak_freeze_available,
        streak_freeze_resets_on,
        recent_active_dates,
      },
      requestId,
    );
  }

  const streak = streakRes.data;
  const lastDate = streak.last_activity_date;

  if (lastDate && localYmd) {
    const last = new Date(lastDate + "T00:00:00");
    const today = new Date(localYmd + "T00:00:00");
    const diffDays = Math.floor((today.getTime() - last.getTime()) / 86_400_000);
    const maxGap = streak_freeze_available ? 2 : 1;
    if (diffDays > maxGap) {
      return successResponse({
        ...streak,
        current_streak: 0,
        freebie_used,
        streak_freeze_available,
        streak_freeze_resets_on,
        recent_active_dates,
      }, requestId);
    }
  }

  return successResponse({
    ...streak,
    freebie_used,
    streak_freeze_available,
    streak_freeze_resets_on,
    recent_active_dates,
  }, requestId);
});

/** Monday (YYYY-MM-DD) of the week containing ymd. Weeks start Monday. */
function mondayOfYmd(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay();
  const delta = dow === 0 ? -6 : 1 - dow;
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

/** The Monday after ymd. A Sunday returns the next day. */
function nextMondayYmd(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay();
  const add = dow === 0 ? 1 : 8 - dow;
  dt.setUTCDate(dt.getUTCDate() + add);
  return dt.toISOString().slice(0, 10);
}

function streakFreezeAvailable(usedOn: string | null, today: string): boolean {
  if (!usedOn) return true;
  return mondayOfYmd(usedOn) < mondayOfYmd(today);
}

function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}
