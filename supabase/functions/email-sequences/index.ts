/**
 * email-sequences
 *
 * Sends the triggered email sequences: signed up without subscribing, canceled
 * during the free trial, canceled a paid plan, and access ended. The database
 * decides who gets which email when (see the email_sequences_* migrations);
 * this function renders each email, sends it through Resend, and handles the
 * links inside it.
 *
 * Routes:
 *   POST /email-sequences                      x-cron-secret required. Body modes:
 *     { "mode": "run" }                        end finished enrollments, enroll new
 *                                              people, send what's due (the cron job)
 *     { "mode": "run", "only_test": true }     the same for test enrollments only;
 *                                              works while sending is switched off
 *     { "mode": "preview", "since_days": 7 }   who would have entered, and what's due
 *                                              now. Changes nothing, sends nothing.
 *     { "mode": "test", "sequence": "trial_canceled", "position": 1,
 *       "sample": "runner" | "other", "user_id": "...", "to": "..." }
 *                                              render an email (every email in the
 *                                              sequence when position is left out)
 *                                              and send it to a test recipient. Links
 *                                              in test emails change nothing.
 *     { "mode": "status" }                     switches, secrets and counts
 *   GET|POST /email-sequences/unsubscribe?t=   one-click unsubscribe, also the
 *                                              List-Unsubscribe target
 *   GET|POST /email-sequences/feedback?t=&o=   a one-tap "why did you cancel" answer
 *   POST /email-sequences/webhooks/resend      Resend delivery events, Svix-signed
 *
 * Deploy with verify_jwt = false: email links and Resend's webhook carry no
 * JWT, so every route checks its own secret or signed token instead.
 *
 * Supabase rewrites text/html GET responses on *.supabase.co to text/plain,
 * so the pages people land on from email links are plain text.
 */
import { z } from "https://esm.sh/zod@3";
import { createServiceClient } from "../_shared/supabase.ts";
import { corsHeaders, errorResponse, generateRequestId, successResponse } from "../_shared/response.ts";
import { buildTemplateContext, type RawContext } from "./personalize.ts";
import { escapeHtml, missingFields, renderEmail, type FeedbackOption, type StepCopy } from "./render.ts";
import { signToken, timingSafeEqual, verifySvix, verifyToken } from "./signing.ts";
import type { TemplateContext } from "./template.ts";

const FUNCTION_NAME = "email-sequences";
// Resend's default rate limit is 2 requests per second.
const RESEND_GAP_MS = 550;
const RETRY_BATCH = 25;
const DAY_MS = 86_400_000;
const CONTACT = "admin@relentlesstough.com";

type Service = ReturnType<typeof createServiceClient>;

type Settings = {
  sending_enabled: boolean;
  from_name: string;
  from_email: string;
  send_time_zone: string;
  max_sends_per_run: number;
  postal_address: string;
  signoff: string | null;
  logo_url: string;
  app_store_id: string;
  offer_code_monthly: string | null;
  offer_code_annual: string | null;
  offer_discount_label: string;
  public_base_url: string | null;
  alert_email: string | null;
  test_recipients: string[];
};

type StepRow = StepCopy & {
  id: string;
  sequence_key: string;
  position: number;
  version: number;
  label: string;
  button_target: "app" | "manage_subscription" | "redeem_offer" | null;
  requires_offer_code: boolean;
};

type SequenceRow = { key: string; entry_rule: string; reply_to: string | null };

type PlanRow = {
  action: string;
  reason: string | null;
  enrollment_id: string;
  step_id: string;
  sequence_key: string;
  step_position: number;
  step_version: number;
  user_id: string;
  due_at: string;
  is_test: boolean;
};

type SendRow = {
  id: string;
  enrollment_id: string;
  step_position: number;
  user_id: string;
  to_email: string;
  from_header: string;
  reply_to: string | null;
  subject: string;
  html_body: string;
  text_body: string;
  attempts: number;
};

type ResendPayload = {
  from: string;
  to: string[];
  subject: string;
  html?: string;
  text: string;
  reply_to?: string;
  headers?: Record<string, string>;
  tags?: { name: string; value: string }[];
};

type ResendResult = { ok: true; id: string | null } | { ok: false; status: number; message: string };

const AdminBody = z.object({
  mode: z.enum(["run", "preview", "test", "status"]).default("run"),
  only_test: z.boolean().optional(),
  since_days: z.number().int().min(1).max(90).optional(),
  sequence: z.string().regex(/^[a-z][a-z0-9_]{2,47}$/).optional(),
  position: z.number().int().min(1).max(50).optional(),
  sample: z.enum(["runner", "other"]).optional(),
  user_id: z.string().uuid().optional(),
  to: z.string().email().max(320).optional(),
}).strict();

// ---------------------------------------------------------------------------
// Entry
// ---------------------------------------------------------------------------

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "");
  const requestId = generateRequestId();

  try {
    if (path.endsWith("/unsubscribe")) return await handleUnsubscribe(req, url);
    if (path.endsWith("/feedback")) return await handleFeedback(req, url);
    if (path.endsWith("/webhooks/resend")) return await handleResendWebhook(req, requestId);
    return await handleAdmin(req, requestId);
  } catch (err) {
    console.error(`[${FUNCTION_NAME}] unhandled error`, { requestId, message: errorMessage(err) });
    return errorResponse(500, "INTERNAL_ERROR", "Something went wrong", requestId);
  }
});

// ---------------------------------------------------------------------------
// Admin and cron
// ---------------------------------------------------------------------------

async function handleAdmin(req: Request, requestId: string): Promise<Response> {
  if (req.method !== "POST") return errorResponse(405, "VALIDATION_ERROR", "Method not allowed", requestId);

  const supabase = createServiceClient();
  const secrets = secretReader(supabase);
  const expected = await secrets("email_sequences_cron_secret");
  const provided = req.headers.get("x-cron-secret") ?? "";
  if (!expected || !timingSafeEqual(provided, expected)) {
    return errorResponse(401, "UNAUTHENTICATED", "Invalid cron secret", requestId);
  }

  let raw: unknown = {};
  try {
    const text = await req.text();
    raw = text ? JSON.parse(text) : {};
  } catch {
    return errorResponse(400, "VALIDATION_ERROR", "Invalid JSON body", requestId);
  }
  const parsed = AdminBody.safeParse(raw);
  if (!parsed.success) {
    return errorResponse(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid body", requestId);
  }
  const body = parsed.data;

  const settings = await loadSettings(supabase);
  if (!settings) return errorResponse(500, "INTERNAL_ERROR", "email_sequence_settings row missing", requestId);

  switch (body.mode) {
    case "status":
      return successResponse(await statusMode(supabase), requestId);
    case "preview":
      return successResponse(await previewMode(supabase, settings, body.since_days ?? 7), requestId);
    case "test":
      return await testMode(supabase, settings, secrets, body, requestId);
    case "run":
    default:
      return successResponse(await runMode(supabase, settings, secrets, requestId, body.only_test === true), requestId);
  }
}

// ---------------------------------------------------------------------------
// Run: enroll, end, send what's due, retry what failed
// ---------------------------------------------------------------------------

async function runMode(
  supabase: Service,
  settings: Settings,
  secrets: SecretReader,
  requestId: string,
  onlyTest: boolean,
): Promise<Record<string, unknown>> {
  const startedAt = new Date();
  if (!settings.sending_enabled && !onlyTest) {
    // The cron job calls every 15 minutes; nothing is logged while switched off.
    return { mode: "run", skipped: "sending_disabled" };
  }

  const summary = {
    mode: "run",
    only_test: onlyTest,
    maintenance: null as unknown,
    planned: 0,
    sent: 0,
    failed: 0,
    skipped: 0,
    retried: 0,
    problems: [] as string[],
  };

  const apiKey = Deno.env.get("RESEND_API_KEY") ?? "";
  const linkSecret = await secrets("email_sequences_link_secret");
  if (!apiKey || !linkSecret) {
    const problem = !apiKey ? "RESEND_API_KEY is not set" : "email_sequences_link_secret is missing from Vault";
    await logRun(supabase, requestId, startedAt, false, summary, problem);
    await alertOnce(supabase, settings, apiKey, "config", problem);
    return { ...summary, problems: [problem] };
  }

  const nowIso = startedAt.toISOString();
  if (!onlyTest) {
    const { data, error } = await supabase.rpc("email_seq_maintain", { p_now: nowIso });
    if (error) {
      const problem = `email_seq_maintain failed: ${error.message}`;
      await logRun(supabase, requestId, startedAt, false, summary, problem);
      await alertOnce(supabase, settings, apiKey, "maintain", problem);
      return { ...summary, problems: [problem] };
    }
    summary.maintenance = data;
  }

  const { data: planData, error: planError } = await supabase.rpc("email_seq_plan_sends", {
    p_now: nowIso,
    p_limit: settings.max_sends_per_run,
    p_only_test: onlyTest,
    p_dry_run: false,
  });
  if (planError) {
    const problem = `email_seq_plan_sends failed: ${planError.message}`;
    await logRun(supabase, requestId, startedAt, false, summary, problem);
    await alertOnce(supabase, settings, apiKey, "plan", problem);
    return { ...summary, problems: [problem] };
  }

  const plan = ((planData ?? []) as PlanRow[]).filter((row) => row.action === "send");
  summary.planned = plan.length;

  if (plan.length > 0) {
    const [steps, sequences, enrollments, contexts] = await Promise.all([
      loadSteps(supabase, plan.map((r) => r.step_id)),
      loadSequences(supabase),
      loadEnrollmentEnds(supabase, plan.map((r) => r.enrollment_id)),
      loadContexts(supabase, plan.map((r) => r.user_id)),
    ]);

    for (const row of plan) {
      const outcome = await sendPlanned(supabase, settings, apiKey, linkSecret, row, {
        step: steps.get(row.step_id),
        sequence: sequences.get(row.sequence_key),
        accessEndsAt: enrollments.get(row.enrollment_id) ?? null,
        raw: contexts.get(row.user_id),
        now: startedAt,
      });
      if (outcome.status === "sent") summary.sent++;
      else if (outcome.status === "failed") summary.failed++;
      else if (outcome.status === "skipped") summary.skipped++;
      if (outcome.problem) summary.problems.push(outcome.problem);
      if (outcome.status === "sent" || outcome.status === "failed") await sleep(RESEND_GAP_MS);
    }
  }

  summary.retried = await retryFailed(supabase, apiKey, linkSecret, settings, summary.problems);

  const maintenance = summary.maintenance as Record<string, number> | null;
  const changed = summary.planned + summary.retried + summary.problems.length > 0 ||
    (maintenance !== null && (maintenance.enrolled ?? 0) + (maintenance.exits ?? 0) + (maintenance.ended_disabled ?? 0) > 0);
  const ok = summary.failed === 0 && summary.problems.length === 0;
  if (changed) {
    await logRun(supabase, requestId, startedAt, ok, summary, ok ? undefined : summary.problems.slice(0, 5).join("; "));
  }
  if (summary.failed > 0) {
    await alertOnce(supabase, settings, apiKey, "send_failed", `${summary.failed} email(s) were refused by Resend. ${summary.problems.slice(0, 3).join("; ")}`);
  } else if (summary.problems.length > 0) {
    await alertOnce(supabase, settings, apiKey, "skipped", summary.problems.slice(0, 5).join("; "));
  }
  return summary;
}

async function sendPlanned(
  supabase: Service,
  settings: Settings,
  apiKey: string,
  linkSecret: string,
  row: PlanRow,
  input: {
    step: StepRow | undefined;
    sequence: SequenceRow | undefined;
    accessEndsAt: string | null;
    raw: RawContext | undefined;
    now: Date;
  },
): Promise<{ status: "sent" | "failed" | "skipped" | "already_claimed"; problem?: string }> {
  const { step, sequence } = input;
  if (!step || !sequence) {
    return { status: "skipped", problem: `step ${row.step_id} or sequence ${row.sequence_key} not found` };
  }

  const ctx = buildTemplateContext(input.raw ?? {}, {
    now: input.now,
    timeZone: settings.send_time_zone,
    offer: settings,
    accessEndsAt: input.accessEndsAt,
  });

  const missing = missingFields(step, ctx);
  if (missing.length > 0) {
    await recordSkip(supabase, row, `missing:${missing.join(",")}`);
    return { status: "skipped", problem: `${row.sequence_key} #${row.step_position} skipped, missing ${missing.join(", ")}` };
  }

  const to = row.is_test ? settings.test_recipients[0] : input.raw?.email;
  if (!to) {
    await recordSkip(supabase, row, "no_email");
    return { status: "skipped" };
  }

  const sendId = crypto.randomUUID();
  const links = await buildLinks(settings, linkSecret, sendId, step, ctx, false);
  if (step.button_target && !links.button) {
    await recordSkip(supabase, row, "no_button_link");
    return { status: "skipped", problem: `${row.sequence_key} #${row.step_position} skipped, no link for ${step.button_target}` };
  }

  const rendered = renderEmail(step, ctx, links, brandFor(settings, sequence));
  const subject = row.is_test ? `[Test] ${rendered.subject}` : rendered.subject;
  const fromHeader = `${settings.from_name} <${settings.from_email}>`;

  const { error: claimError } = await supabase.from("email_sequence_sends").insert({
    id: sendId,
    enrollment_id: row.enrollment_id,
    step_id: row.step_id,
    step_position: row.step_position,
    step_version: row.step_version,
    user_id: row.user_id,
    status: "claimed",
    due_at: row.due_at,
    to_email: to,
    from_header: fromHeader,
    reply_to: sequence.reply_to,
    subject,
    html_body: rendered.html,
    text_body: rendered.text,
    attempts: 1,
  });
  if (claimError) {
    if (claimError.code === "23505") return { status: "already_claimed" };
    return { status: "skipped", problem: `claim failed: ${claimError.message}` };
  }

  const result = await resendSend(apiKey, {
    from: fromHeader,
    to: [to],
    subject,
    html: rendered.html,
    text: rendered.text,
    ...(sequence.reply_to ? { reply_to: sequence.reply_to } : {}),
    headers: unsubscribeHeaders(links.unsubscribe, sendId),
    tags: [
      { name: "sequence", value: row.sequence_key },
      { name: "step", value: String(row.step_position) },
    ],
  }, sendId);

  await markSend(supabase, sendId, result, 1);
  return result.ok
    ? { status: "sent" }
    : { status: "failed", problem: `Resend refused ${row.sequence_key} #${row.step_position}: ${result.message}` };
}

async function retryFailed(
  supabase: Service,
  apiKey: string,
  linkSecret: string,
  settings: Settings,
  problems: string[],
): Promise<number> {
  const { data, error } = await supabase.rpc("email_seq_retry_candidates", {
    p_now: new Date().toISOString(),
    p_limit: RETRY_BATCH,
  });
  if (error) {
    problems.push(`email_seq_retry_candidates failed: ${error.message}`);
    return 0;
  }
  const rows = (data ?? []) as SendRow[];
  for (const row of rows) {
    // Same id, same links, same content: Resend treats it as the same request.
    const unsubscribe = linkFor(settings, "unsubscribe", await signToken(linkSecret, { k: "u", s: row.id }));
    const result = await resendSend(apiKey, {
      from: row.from_header,
      to: [row.to_email],
      subject: row.subject,
      html: row.html_body,
      text: row.text_body,
      ...(row.reply_to ? { reply_to: row.reply_to } : {}),
      headers: unsubscribeHeaders(unsubscribe, row.id),
    }, row.id);
    await markSend(supabase, row.id, result, row.attempts + 1);
    if (!result.ok) problems.push(`retry refused: ${result.message}`);
    await sleep(RESEND_GAP_MS);
  }
  return rows.length;
}

// ---------------------------------------------------------------------------
// Preview, test and status
// ---------------------------------------------------------------------------

async function previewMode(supabase: Service, settings: Settings, sinceDays: number): Promise<Record<string, unknown>> {
  const now = new Date();
  const since = new Date(now.getTime() - sinceDays * DAY_MS);
  const [candidates, plan] = await Promise.all([
    supabase.rpc("email_seq_preview", { p_since: since.toISOString(), p_now: now.toISOString() }),
    supabase.rpc("email_seq_plan_sends", {
      p_now: now.toISOString(),
      p_limit: settings.max_sends_per_run,
      p_only_test: false,
      p_dry_run: true,
    }),
  ]);
  const dueNow: Record<string, number> = {};
  for (const row of (plan.data ?? []) as PlanRow[]) {
    const key = `${row.sequence_key} #${row.step_position} ${row.action}${row.reason ? ` (${row.reason})` : ""}`;
    dueNow[key] = (dueNow[key] ?? 0) + 1;
  }
  return {
    mode: "preview",
    since: since.toISOString(),
    would_have_entered: candidates.data ?? null,
    due_now: dueNow,
    errors: [candidates.error?.message, plan.error?.message].filter(Boolean),
  };
}

async function testMode(
  supabase: Service,
  settings: Settings,
  secrets: SecretReader,
  body: z.infer<typeof AdminBody>,
  requestId: string,
): Promise<Response> {
  if (!body.sequence) return errorResponse(400, "VALIDATION_ERROR", "test mode needs a sequence", requestId);

  const to = (body.to ?? settings.test_recipients[0] ?? "").toLowerCase();
  if (!settings.test_recipients.map((r) => r.toLowerCase()).includes(to)) {
    return errorResponse(400, "VALIDATION_ERROR", "to must be one of email_sequence_settings.test_recipients", requestId);
  }

  const apiKey = Deno.env.get("RESEND_API_KEY") ?? "";
  const linkSecret = await secrets("email_sequences_link_secret");
  if (!apiKey || !linkSecret) return errorResponse(500, "INTERNAL_ERROR", "Resend key or link secret missing", requestId);

  const sequences = await loadSequences(supabase);
  const sequence = sequences.get(body.sequence);
  if (!sequence) return errorResponse(404, "NOT_FOUND", `No sequence ${body.sequence}`, requestId);

  let query = supabase.from("email_sequence_steps").select("*").eq("sequence_key", body.sequence).eq("active", true);
  if (body.position) query = query.eq("position", body.position);
  const { data: stepData, error: stepError } = await query.order("position");
  if (stepError) return errorResponse(500, "INTERNAL_ERROR", stepError.message, requestId);
  const steps = (stepData ?? []) as StepRow[];
  if (steps.length === 0) return errorResponse(404, "NOT_FOUND", "No active steps match", requestId);

  const now = new Date();
  let raw: RawContext;
  let accessEndsAt: string | null;
  if (body.user_id) {
    raw = (await loadContexts(supabase, [body.user_id])).get(body.user_id) ?? {};
    accessEndsAt = raw.access_ends_at ?? null;
  } else {
    raw = await sampleContext(supabase, body.sample ?? "runner", now, sequence.entry_rule);
    accessEndsAt = sampleAccessEnd(sequence.entry_rule, now);
  }

  // Offer emails can be previewed before the real code exists.
  const hasCode = !!(settings.offer_code_monthly || settings.offer_code_annual);
  const offer = hasCode ? settings : { ...settings, offer_code_monthly: "RETURN" };

  const results: Record<string, unknown>[] = [];
  for (const step of steps) {
    const ctx = buildTemplateContext(raw, { now, timeZone: settings.send_time_zone, offer, accessEndsAt });
    const missing = missingFields(step, ctx);
    if (missing.length > 0) {
      results.push({ position: step.position, label: step.label, sent: false, missing });
      continue;
    }
    const links = await buildLinks(settings, linkSecret, "test", step, ctx, true, offer);
    const rendered = renderEmail(step, ctx, links, brandFor(settings, sequence));
    const subject = `[Test${hasCode || !step.requires_offer_code ? "" : ", placeholder code"}] ${rendered.subject}`;
    const result = await resendSend(apiKey, {
      from: `${settings.from_name} <${settings.from_email}>`,
      to: [to],
      subject,
      html: rendered.html,
      text: rendered.text,
      ...(sequence.reply_to ? { reply_to: sequence.reply_to } : {}),
      headers: unsubscribeHeaders(links.unsubscribe, `test-${requestId}-${step.position}`),
    }, `test:${requestId}:${step.position}`);
    results.push({
      position: step.position,
      label: step.label,
      subject,
      sent: result.ok,
      ...(result.ok ? { message_id: result.id } : { error: result.message }),
    });
    await sleep(RESEND_GAP_MS);
  }

  return successResponse({ mode: "test", sequence: body.sequence, to, results }, requestId);
}

async function statusMode(supabase: Service): Promise<Record<string, unknown>> {
  const [status, lastRun] = await Promise.all([
    supabase.rpc("email_seq_status"),
    supabase.from("cron_run_log")
      .select("started_at, ok, summary, error")
      .eq("function_name", FUNCTION_NAME)
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  return { mode: "status", status: status.data ?? null, last_logged_run: lastRun.data ?? null };
}

function sampleAccessEnd(entryRule: string, now: Date): string | null {
  if (entryRule === "trial_canceled") return new Date(now.getTime() + 2 * DAY_MS).toISOString();
  if (entryRule === "paid_canceled") return new Date(now.getTime() + 3 * DAY_MS).toISOString();
  if (entryRule === "access_ended") return new Date(now.getTime() - 1 * DAY_MS).toISOString();
  return null;
}

// The pack each sample person is on: a running pack for the runner, and the
// pack most people are on for everyone else.
const SAMPLE_PACKS = { runner: "race-day-ready", other: "30-day-sprint" } as const;

async function sampleContext(supabase: Service, sample: "runner" | "other", now: Date, entryRule: string): Promise<RawContext> {
  const { data } = await supabase.from("programs")
    .select("id, program_key, title, coach_id")
    .eq("published", true)
    .eq("production_ready", true);
  const programs = (data ?? []) as SampleProgram[];
  const counts = { program_count: programs.length, coach_count: new Set(programs.map((p) => p.coach_id)).size };
  // People who never subscribed can't have done a lesson, so their sample hasn't either.
  const lessonsDone = sample === "runner" && entryRule !== "signed_up_no_subscription" ? 4 : 0;
  const pack = await samplePack(supabase, programs.find((p) => p.program_key === SAMPLE_PACKS[sample]), lessonsDone);
  if (sample === "other") {
    return { ...counts, ...pack, display_name: null, sport: "Soccer", lessons_done: 0, product_id: "com.relentless.annual", paid_ever: true, started_with_free_trial: true };
  }
  const race = new Date(now.getTime() + 12 * DAY_MS).toISOString().slice(0, 10);
  return {
    ...counts,
    ...pack,
    display_name: "Jordan",
    sport: "Track & Field",
    competition_date: race,
    product_id: "com.relentless.monthly",
    lessons_done: lessonsDone,
    current_streak: lessonsDone ? 3 : 0,
    paid_ever: false,
    started_with_free_trial: true,
    signed_up_at: new Date(now.getTime() - 3 * DAY_MS).toISOString(),
  };
}

type SampleProgram = { id: string; program_key: string; title: string; coach_id: string | null };

/** The sample pack with the sample's progress in it, as email_seq_contexts would report it. */
async function samplePack(supabase: Service, program: SampleProgram | undefined, lessonsDone: number): Promise<RawContext> {
  if (!program) return {};
  const { data } = await supabase.from("lessons")
    .select("title, duration_seconds")
    .eq("program_id", program.id)
    .eq("published", true)
    .eq("production_ready", true)
    .order("sequence", { ascending: true, nullsFirst: false })
    .order("sort_order", { ascending: true });
  const lessons = (data ?? []) as { title: string; duration_seconds: number | null }[];
  const next = lessons[lessonsDone];
  const pack: RawContext = {
    program_name: program.title.trim(),
    pack_lessons_total: lessons.length,
    pack_lessons_done: Math.min(lessonsDone, lessons.length),
    next_lesson_title: next?.title ?? null,
    next_lesson_seconds: next?.duration_seconds ?? null,
  };
  if (!program.coach_id) return pack;
  const [coach, photo] = await Promise.all([
    supabase.from("coaches").select("name").eq("id", program.coach_id).maybeSingle(),
    supabase.from("email_sequence_coach_photos").select("photo_url").eq("coach_id", program.coach_id).maybeSingle(),
  ]);
  return {
    ...pack,
    coach_name: (coach.data as { name: string | null } | null)?.name?.trim() ?? null,
    pack_photo_url: (photo.data as { photo_url: string } | null)?.photo_url ?? null,
  };
}

// ---------------------------------------------------------------------------
// Links in emails
// ---------------------------------------------------------------------------

async function handleUnsubscribe(req: Request, url: URL): Promise<Response> {
  if (req.method !== "GET" && req.method !== "POST") return plain(405, "Method not allowed.");
  const supabase = createServiceClient();
  const linkSecret = await secretReader(supabase)("email_sequences_link_secret");
  const token = await verifyToken(linkSecret ?? "", url.searchParams.get("t") ?? "");
  if (!token || token.k !== "u") {
    return plain(400, `This unsubscribe link isn't valid. Email ${CONTACT} and we'll remove you.`);
  }
  if (token.t === 1 || token.s === "test") return plain(200, "This was a test email, so nothing was changed.");

  const { data, error } = await supabase.rpc("email_seq_unsubscribe", { p_send_id: token.s });
  if (error) {
    console.error(`[${FUNCTION_NAME}] unsubscribe failed`, { message: error.message });
    return plain(500, `Something went wrong. Email ${CONTACT} and we'll remove you.`);
  }
  if (data === "test") return plain(200, "This was a test email, so nothing was changed.");
  if (data === "unknown") return plain(200, `We couldn't find this email. Write to ${CONTACT} and we'll remove you by hand.`);
  return plain(200, "You're unsubscribed from Relentless emails. You'll still get emails about your account, like sign-in links and trial reminders.");
}

async function handleFeedback(req: Request, url: URL): Promise<Response> {
  if (req.method !== "GET" && req.method !== "POST") return plain(405, "Method not allowed.");
  const supabase = createServiceClient();
  const linkSecret = await secretReader(supabase)("email_sequences_link_secret");
  const token = await verifyToken(linkSecret ?? "", url.searchParams.get("t") ?? "");
  const option = url.searchParams.get("o") ?? "";
  if (!token || token.k !== "f" || !/^[a-z][a-z0-9_]{1,31}$/.test(option)) return plain(400, "This link isn't valid.");
  if (token.t === 1 || token.s === "test") return plain(200, "Test answer received. Nothing was saved.");

  const { data, error } = await supabase.rpc("email_seq_record_feedback", {
    p_send_id: token.s,
    p_reason_key: option,
    p_user_agent: req.headers.get("user-agent"),
  });
  if (error) {
    console.error(`[${FUNCTION_NAME}] feedback failed`, { message: error.message });
    return plain(500, "Something went wrong saving your answer.");
  }
  if (data !== "saved") return plain(400, "This link isn't valid.");
  return plain(200, "Thanks, we got your answer. If you want to tell us more, reply to the email and it will come straight to us.");
}

async function buildLinks(
  settings: Settings,
  linkSecret: string,
  sendId: string,
  step: StepRow,
  ctx: TemplateContext,
  isTest: boolean,
  offerSettings: Settings = settings,
) {
  const marker = isTest ? { t: 1 as const } : {};
  const unsubscribeToken = await signToken(linkSecret, { k: "u", s: sendId, ...marker });
  const feedbackToken = await signToken(linkSecret, { k: "f", s: sendId, ...marker });
  return {
    button: buttonUrl(step.button_target, offerSettings, ctx),
    feedback: (key: string) => `${linkFor(settings, "feedback", feedbackToken)}&o=${encodeURIComponent(key)}`,
    unsubscribe: linkFor(settings, "unsubscribe", unsubscribeToken),
  };
}

function linkFor(settings: Settings, route: "unsubscribe" | "feedback", token: string): string {
  const base = settings.public_base_url ??
    `${(Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "")}/functions/v1/${FUNCTION_NAME}`;
  return `${base}/${route}?t=${token}`;
}

function buttonUrl(target: StepRow["button_target"], settings: Settings, ctx: TemplateContext): string | null {
  switch (target) {
    case "app":
      return `https://apps.apple.com/app/id${settings.app_store_id}`;
    case "manage_subscription":
      return "https://apps.apple.com/account/subscriptions";
    case "redeem_offer":
      return ctx.offer_code
        ? `https://apps.apple.com/redeem?ctx=offercodes&id=${settings.app_store_id}&code=${encodeURIComponent(String(ctx.offer_code))}`
        : null;
    default:
      return null;
  }
}

function unsubscribeHeaders(unsubscribeUrl: string, entityId: string): Record<string, string> {
  return {
    "List-Unsubscribe": `<${unsubscribeUrl}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    // Stops Gmail from threading separate emails with the same subject.
    "X-Entity-Ref-ID": entityId,
  };
}

function brandFor(settings: Settings, sequence: SequenceRow) {
  return {
    signoff: settings.signoff,
    postalAddress: settings.postal_address,
    logoUrl: settings.logo_url,
    acceptsReplies: !!sequence.reply_to,
  };
}

// ---------------------------------------------------------------------------
// Resend webhook
// ---------------------------------------------------------------------------

async function handleResendWebhook(req: Request, requestId: string): Promise<Response> {
  if (req.method !== "POST") return errorResponse(405, "VALIDATION_ERROR", "Method not allowed", requestId);
  const body = await req.text();
  const supabase = createServiceClient();
  const webhookSecret = await secretReader(supabase)("resend_webhook_secret");
  if (!webhookSecret) return errorResponse(503, "INTERNAL_ERROR", "Webhook secret not set", requestId);

  const headers = {
    id: req.headers.get("svix-id") ?? req.headers.get("webhook-id"),
    timestamp: req.headers.get("svix-timestamp") ?? req.headers.get("webhook-timestamp"),
    signature: req.headers.get("svix-signature") ?? req.headers.get("webhook-signature"),
  };
  if (!(await verifySvix(webhookSecret, headers, body, Math.floor(Date.now() / 1000)))) {
    return errorResponse(401, "UNAUTHENTICATED", "Invalid signature", requestId);
  }

  let event: { type?: unknown; created_at?: unknown; data?: Record<string, unknown> };
  try {
    event = JSON.parse(body);
  } catch {
    return errorResponse(400, "VALIDATION_ERROR", "Invalid JSON", requestId);
  }
  const data = (event.data ?? {}) as Record<string, unknown>;
  const to = data.to;
  const recipients = Array.isArray(to) ? to.map(String) : typeof to === "string" ? [to] : [];
  const bounce = (data.bounce ?? null) as Record<string, unknown> | null;

  const { data: result, error } = await supabase.rpc("email_seq_record_event", {
    p_svix_id: headers.id,
    p_type: String(event.type ?? ""),
    p_message_id: typeof data.email_id === "string" ? data.email_id : null,
    p_recipients: recipients,
    p_bounce_type: typeof bounce?.type === "string" ? bounce.type : null,
    p_detail: { created_at: event.created_at ?? null, bounce, subject: data.subject ?? null },
  });
  if (error) {
    // A non-2xx makes Resend retry later, which is what we want.
    console.error(`[${FUNCTION_NAME}] webhook record failed`, { requestId, message: error.message });
    return errorResponse(500, "INTERNAL_ERROR", "Could not record event", requestId);
  }
  return successResponse({ result }, requestId);
}

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

type SecretReader = (name: string) => Promise<string | null>;

function secretReader(supabase: Service): SecretReader {
  const cache = new Map<string, string | null>();
  return async (name) => {
    if (cache.has(name)) return cache.get(name) ?? null;
    const { data, error } = await supabase.rpc("email_sequences_secret", { p_name: name });
    const value = error || typeof data !== "string" || data === "" ? null : data;
    if (error) console.error(`[${FUNCTION_NAME}] secret read failed`, { name, message: error.message });
    cache.set(name, value);
    return value;
  };
}

async function loadSettings(supabase: Service): Promise<Settings | null> {
  const { data, error } = await supabase.from("email_sequence_settings").select("*").eq("id", true).maybeSingle();
  if (error || !data) return null;
  return data as Settings;
}

async function loadSteps(supabase: Service, ids: string[]): Promise<Map<string, StepRow>> {
  const { data } = await supabase.from("email_sequence_steps").select("*").in("id", [...new Set(ids)]);
  return new Map(((data ?? []) as StepRow[]).map((s) => [s.id, normalizeStep(s)]));
}

function normalizeStep(step: StepRow): StepRow {
  const options = Array.isArray(step.feedback_options)
    ? (step.feedback_options as FeedbackOption[]).filter((o) =>
      typeof o?.key === "string" && /^[a-z][a-z0-9_]{1,31}$/.test(o.key) && typeof o?.label === "string" && o.label.trim() !== ""
    )
    : null;
  return { ...step, feedback_options: options && options.length > 0 ? options : null };
}

async function loadSequences(supabase: Service): Promise<Map<string, SequenceRow>> {
  const { data } = await supabase.from("email_sequences").select("key, entry_rule, reply_to");
  return new Map(((data ?? []) as SequenceRow[]).map((s) => [s.key, s]));
}

async function loadEnrollmentEnds(supabase: Service, ids: string[]): Promise<Map<string, string | null>> {
  const { data } = await supabase.from("email_sequence_enrollments").select("id, access_ends_at").in("id", [...new Set(ids)]);
  return new Map(((data ?? []) as { id: string; access_ends_at: string | null }[]).map((e) => [e.id, e.access_ends_at]));
}

async function loadContexts(supabase: Service, userIds: string[]): Promise<Map<string, RawContext>> {
  const { data, error } = await supabase.rpc("email_seq_contexts", { p_user_ids: [...new Set(userIds)] });
  if (error) console.error(`[${FUNCTION_NAME}] contexts failed`, { message: error.message });
  return new Map(((data ?? []) as { user_id: string; ctx: RawContext }[]).map((r) => [r.user_id, r.ctx]));
}

async function recordSkip(supabase: Service, row: PlanRow, reason: string): Promise<void> {
  const { error } = await supabase.from("email_sequence_sends").insert({
    enrollment_id: row.enrollment_id,
    step_id: row.step_id,
    step_position: row.step_position,
    step_version: row.step_version,
    user_id: row.user_id,
    status: "skipped",
    skip_reason: reason.slice(0, 200),
    due_at: row.due_at,
  });
  if (error && error.code !== "23505") {
    console.error(`[${FUNCTION_NAME}] skip record failed`, { message: error.message });
  }
}

async function markSend(supabase: Service, id: string, result: ResendResult, attempts: number): Promise<void> {
  const patch = result.ok
    ? { status: "sent", provider_message_id: result.id, sent_at: new Date().toISOString(), error: null, attempts }
    : { status: "failed", error: `${result.status}: ${result.message}`.slice(0, 500), attempts };
  const { error } = await supabase.from("email_sequence_sends").update(patch).eq("id", id);
  if (error) console.error(`[${FUNCTION_NAME}] failed to record send result`, { id, message: error.message });
}

// ---------------------------------------------------------------------------
// Resend, logging, alerts
// ---------------------------------------------------------------------------

async function resendSend(apiKey: string, payload: ResendPayload, idempotencyKey: string): Promise<ResendResult> {
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey.slice(0, 256),
      },
      body: JSON.stringify(payload),
    });
    const json = await response.json().catch(() => ({})) as { id?: string; message?: string };
    if (!response.ok) return { ok: false, status: response.status, message: json.message ?? `Resend returned ${response.status}` };
    return { ok: true, id: json.id ?? null };
  } catch (err) {
    return { ok: false, status: 0, message: errorMessage(err) };
  }
}

async function logRun(
  supabase: Service,
  requestId: string,
  startedAt: Date,
  ok: boolean,
  summary: Record<string, unknown>,
  error?: string,
): Promise<void> {
  const { error: insertError } = await supabase.from("cron_run_log").insert({
    function_name: FUNCTION_NAME,
    request_id: requestId,
    started_at: startedAt.toISOString(),
    finished_at: new Date().toISOString(),
    ok,
    summary,
    error: error ?? null,
  });
  if (insertError) console.error(`[${FUNCTION_NAME}] cron_run_log insert failed`, { requestId, message: insertError.message });
}

/** At most one alert email per kind of problem per day. */
async function alertOnce(supabase: Service, settings: Settings, apiKey: string, kind: string, message: string): Promise<void> {
  if (!settings.alert_email || !apiKey) return;
  const key = `${new Date().toISOString().slice(0, 10)}:${kind}`;
  const { error } = await supabase.from("email_sequence_alerts").insert({ alert_key: key });
  if (error) return;
  const text = `${message}\n\nDetails are in cron_run_log where function_name = '${FUNCTION_NAME}'.`;
  await resendSend(apiKey, {
    from: `${settings.from_name} <${settings.from_email}>`,
    to: [settings.alert_email],
    subject: `[Relentless emails] Problem: ${kind}`,
    text,
    html: `<p>${escapeHtml(message)}</p><p>Details are in cron_run_log where function_name = '${FUNCTION_NAME}'.</p>`,
  }, `alert:${key}`);
}

function plain(status: number, body: string): Response {
  return new Response(body, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
