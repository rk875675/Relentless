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
import {
  type MacScores,
  applyDecay,
  decayGapDays,
} from "../_shared/scoring.ts";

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

  // Current progress + total completions in parallel (read-only — no writes).
  // Decay is computed for display but NOT persisted here; the complete_lesson
  // RPC applies decay atomically before scoring, so the persisted row stays
  // correct without a write-on-read race. The program-start anchor write is
  // independent of these reads, so it runs alongside them.
  const [{ data: progressRow }, { count: totalCompletions }, , completionPreview] = await Promise.all([
    supabase
      .from("user_progress")
      .select("mindfulness_score, acceptance_score, commitment_score, last_decay_applied_local_date, updated_at")
      .eq("user_id", auth.userId)
      .maybeSingle(),
    supabase
      .from("user_lesson_completions")
      .select("id", { count: "exact", head: true })
      .eq("user_id", auth.userId),
    ensureProgramStartIfHome(supabase, auth.userId, localYmd, anchor),
    // Read-only counts so the lesson screen can paint the gain rings before
    // POST /complete. complete_lesson remains the source of truth.
    loadCompletionPreview(supabase, auth.userId, localYmd),
  ]);

  let scores: MacScores = {
    mindfulness_score: progressRow?.mindfulness_score ?? 0,
    acceptance_score: progressRow?.acceptance_score ?? 0,
    commitment_score: progressRow?.commitment_score ?? 0,
  };

  const lastDecay = (progressRow?.last_decay_applied_local_date as string | null) ?? null;

  // Compute pending decay for display only (not persisted — complete_lesson handles that)
  const gap = decayGapDays(lastDecay, localYmd);
  let deltas = null;
  if (gap > 0) {
    const result = applyDecay(scores, gap);
    scores = result.scores;
    deltas = Object.keys(result.deltas).length > 0 ? result.deltas : null;
  }

  return successResponse(
    {
      ...scores,
      updated_at: progressRow?.updated_at ?? null,
      total_completions: totalCompletions ?? 0,
      deltas,
      ...(completionPreview ?? {}),
    },
    requestId,
  );
});

/**
 * Today's per-tag completion counts and lesson ids, before the lesson the
 * user is currently in. Null when the read fails — callers omit the fields
 * and the client waits for /complete instead of guessing.
 */
async function loadCompletionPreview(
  supabase: ReturnType<typeof createServiceClient>,
  userId: string,
  localYmd: string,
): Promise<{
  tag_daily_counts: { mindfulness: number; acceptance: number; commitment: number };
  completed_today_lesson_ids: string[];
} | null> {
  const counts = { mindfulness: 0, acceptance: 0, commitment: 0 };
  const { data: todayRows, error: todayErr } = await supabase
    .from("user_lesson_completions")
    .select("lesson_id")
    .eq("user_id", userId)
    .eq("completion_local_date", localYmd);
  if (todayErr || !todayRows) return null;

  const ids = (todayRows as Array<{ lesson_id: string }>)
    .map((row) => row.lesson_id)
    .filter((id): id is string => typeof id === "string" && id.length > 0);
  if (ids.length === 0) {
    return { tag_daily_counts: counts, completed_today_lesson_ids: [] };
  }

  const { data: cats, error: catErr } = await supabase
    .from("lesson_categories")
    .select("category")
    .in("lesson_id", ids);
  if (catErr || !cats) return null;

  for (const row of cats as Array<{ category: string }>) {
    if (
      row.category === "mindfulness" ||
      row.category === "acceptance" ||
      row.category === "commitment"
    ) {
      counts[row.category] += 1;
    }
  }
  return { tag_daily_counts: counts, completed_today_lesson_ids: ids };
}
