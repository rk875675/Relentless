/**
 * retention-emails
 *
 * Weekly retention emails through Resend:
 *   sunday    — Sunday 7pm America/Chicago
 *   wednesday — Wednesday 7pm America/Chicago
 *   return    — Thursday 7pm America/Chicago (expired Apple subscriptions,
 *               with the App Store win-back offer code)
 *
 * Routes:
 *   POST /retention-emails               cron (x-cron-secret). Body modes:
 *     { mode: "scheduled" }              send whichever slot is due now
 *     { mode: "counts" }                 audience sizes only, sends nothing
 *     { mode: "test", campaign, testTo } this week's letter to one address
 *   GET|POST /retention-emails/unsubscribe?e=&t=   signed one-click unsubscribe
 *   GET /retention-emails/open                     302 into the app
 *
 * Called hourly; a slot is processed from 19:00 through 22:59 Chicago time on
 * its day, so later runs that evening retry only rows Resend rejected. Rows
 * left 'claimed' (send outcome unknown) are never retried — a missed email is
 * preferred over a duplicate.
 *
 * Nothing sends unless retention_email_settings.sending_enabled and the
 * campaign's own flag are both true. Must be deployed with verify_jwt = false
 * (see supabase/config.toml): unsubscribe and open links carry no JWT.
 *
 * Supabase rewrites text/html GET responses on *.supabase.co to text/plain,
 * so the unsubscribe confirmation is plain text and /open is a 302.
 */
import { z } from "https://esm.sh/zod@3";
import { createServiceClient } from "../_shared/supabase.ts";
import {
  corsHeaders,
  generateRequestId,
  errorResponse,
  successResponse,
} from "../_shared/response.ts";

const FUNCTION_NAME = "retention-emails";
const TIME_ZONE = "America/Chicago";
const SEND_HOUR_START = 19;
const SEND_HOUR_END = 22;
const MAX_ATTEMPTS = 3;
const RESEND_BATCH_SIZE = 100;
// Resend's default limit is 2 requests per second.
const RESEND_BATCH_GAP_MS = 600;
const APP_SCHEME = Deno.env.get("APP_URL_SCHEME") ?? "relentless";
const POSTAL_ADDRESS = "Relentless App LLC, 16100 Foster Street, Overland Park, KS 66085";

const CAMPAIGNS = ["sunday", "wednesday", "return"] as const;
type Campaign = typeof CAMPAIGNS[number];

/** Chicago weekday (0 = Sunday) each campaign sends on. */
const CAMPAIGN_WEEKDAY: Record<Campaign, number> = {
  sunday: 0,
  wednesday: 3,
  return: 4,
};

const BodySchema = z.object({
  mode: z.enum(["scheduled", "counts", "test"]).optional().default("scheduled"),
  campaign: z.enum(CAMPAIGNS).optional(),
  testTo: z.string().email().max(320).optional(),
}).strict().refine(
  (b) => b.mode !== "test" || (b.campaign !== undefined && b.testTo !== undefined),
  { message: "test mode requires campaign and testTo" },
);

const text = (max: number) => z.string().trim().min(1).max(max);

const SundayBlocks = z.object({
  fact: text(600),
  fact_source: text(300),
  achievement: text(800),
  reply_line: text(200),
}).strict();

const WednesdayBlocks = z.object({
  funny: text(600),
  action: text(800),
  cta_label: text(40),
}).strict();

const ReturnBlocks = z.object({
  body: text(1200),
  code_line: text(200).refine((s) => s.includes("{code}"), {
    message: "code_line must contain {code}",
  }),
  cta_label: text(40),
}).strict();

const BLOCK_SCHEMAS = {
  sunday: SundayBlocks,
  wednesday: WednesdayBlocks,
  return: ReturnBlocks,
} as const;

type Settings = {
  sending_enabled: boolean;
  sunday_enabled: boolean;
  wednesday_enabled: boolean;
  return_enabled: boolean;
  return_code: string | null;
  alert_email: string | null;
  max_sends_per_run: number;
};

type CopyRow = {
  id: string;
  subject: string;
  blocks: unknown;
};

type RenderedEmail = { subject: string; text: string; html: string };

type Renderer = (unsubUrl: string) => RenderedEmail;

type Recipient = { userId: string; email: string };

type Service = ReturnType<typeof createServiceClient>;

type ChicagoNow = { date: string; weekday: number; hour: number; weekIndex: number };

// ---------------------------------------------------------------------------
// Entry
// ---------------------------------------------------------------------------

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "");

  if (path.endsWith("/unsubscribe")) return handleUnsubscribe(req, url);
  if (path.endsWith("/open")) {
    return new Response(null, {
      status: 302,
      headers: { location: `${APP_SCHEME}://`, "cache-control": "no-store" },
    });
  }

  return handleCron(req);
});

// ---------------------------------------------------------------------------
// Cron / admin
// ---------------------------------------------------------------------------

async function handleCron(req: Request): Promise<Response> {
  const requestId = generateRequestId();

  if (req.method !== "POST") {
    return errorResponse(405, "VALIDATION_ERROR", "Method not allowed", requestId);
  }

  const cronSecret = Deno.env.get("TRIAL_REMINDER_CRON_SECRET") ?? "";
  const providedSecret = req.headers.get("x-cron-secret") ?? "";
  if (!cronSecret || providedSecret !== cronSecret) {
    return errorResponse(401, "UNAUTHENTICATED", "Invalid cron secret", requestId);
  }

  let raw: unknown = {};
  try {
    const bodyText = await req.text();
    raw = bodyText ? JSON.parse(bodyText) : {};
  } catch {
    return errorResponse(400, "VALIDATION_ERROR", "Invalid JSON body", requestId);
  }

  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) {
    return errorResponse(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid request body",
      requestId,
    );
  }

  const supabase = createServiceClient();
  const startedAt = new Date().toISOString();
  const now = chicagoNow(new Date());

  const settings = await loadSettings(supabase);
  if (!settings) {
    await logRun(supabase, requestId, startedAt, false, { mode: parsed.data.mode }, "settings row missing");
    return errorResponse(500, "INTERNAL_ERROR", "Retention email settings missing", requestId);
  }

  if (parsed.data.mode === "counts") {
    const counts: Record<string, number> = {};
    for (const campaign of CAMPAIGNS) {
      const audience = await loadAudience(supabase, campaign);
      if (!audience.ok) {
        return errorResponse(500, "INTERNAL_ERROR", "Failed to load audience", requestId);
      }
      counts[campaign] = audience.recipients.length;
    }
    return successResponse({ mode: "counts", counts, chicago: now }, requestId);
  }

  const resend = resendConfig();
  if (!resend) {
    await logRun(supabase, requestId, startedAt, false, { mode: parsed.data.mode }, "Resend not configured");
    return errorResponse(500, "INTERNAL_ERROR", "Retention email is not configured", requestId);
  }

  if (parsed.data.mode === "test") {
    const campaign = parsed.data.campaign!;
    const built = await buildCampaignEmail(supabase, campaign, now, settings);
    if (!built.ok) {
      return errorResponse(422, "VALIDATION_ERROR", built.reason, requestId);
    }
    const to = parsed.data.testTo!.toLowerCase();
    const result = await sendBatch(resend, built.render, [{ userId: "test", email: to }], `test:${requestId}`);
    if (!result.ok) {
      return errorResponse(502, "INTERNAL_ERROR", result.message, requestId);
    }
    return successResponse({ mode: "test", campaign, copy_id: built.copyId, sent_to: to }, requestId);
  }

  // Scheduled.
  const due = CAMPAIGNS.find((c) =>
    CAMPAIGN_WEEKDAY[c] === now.weekday && now.hour >= SEND_HOUR_START && now.hour <= SEND_HOUR_END
  );
  if (!due) {
    return successResponse({ mode: "scheduled", due: null, chicago: now }, requestId);
  }

  const gate = campaignGate(settings, due);
  if (gate) {
    const summary = { mode: "scheduled", campaign: due, skipped: gate, send_date: now.date };
    await logRun(supabase, requestId, startedAt, true, summary);
    return successResponse(summary, requestId);
  }

  const summary = await runCampaign(supabase, resend, settings, due, now, requestId);
  await logRun(supabase, requestId, startedAt, summary.ok, summary.result, summary.error);
  if (!summary.ok && summary.error) {
    await alertOnce(supabase, resend, settings, `${due}:${now.date}:${summary.alertReason}`, summary.error);
  }
  return successResponse(summary.result, requestId);
}

function campaignGate(settings: Settings, campaign: Campaign): string | null {
  if (!settings.sending_enabled) return "sending_disabled";
  if (campaign === "sunday" && !settings.sunday_enabled) return "campaign_disabled";
  if (campaign === "wednesday" && !settings.wednesday_enabled) return "campaign_disabled";
  if (campaign === "return") {
    if (!settings.return_enabled) return "campaign_disabled";
    if (!settings.return_code) return "return_code_missing";
  }
  return null;
}

async function runCampaign(
  supabase: Service,
  resend: ResendConfig,
  settings: Settings,
  campaign: Campaign,
  now: ChicagoNow,
  requestId: string,
): Promise<{
  ok: boolean;
  result: Record<string, unknown>;
  error?: string;
  alertReason?: string;
}> {
  const result: Record<string, unknown> = {
    mode: "scheduled",
    campaign,
    send_date: now.date,
    audience: 0,
    claimed: 0,
    sent: 0,
    failed: 0,
    remaining: 0,
  };

  const built = await buildCampaignEmail(supabase, campaign, now, settings);
  if (!built.ok) {
    return { ok: false, result: { ...result, skipped: built.reason }, error: built.reason, alertReason: built.alertReason };
  }
  result.copy_id = built.copyId;

  const audience = await loadAudience(supabase, campaign);
  if (!audience.ok) {
    return { ok: false, result, error: "audience query failed", alertReason: "audience" };
  }
  result.audience = audience.recipients.length;

  const claimed = await claimRecipients(supabase, campaign, now.date, built.copyId, audience.recipients, settings.max_sends_per_run);
  if (!claimed.ok) {
    return { ok: false, result, error: "claim failed", alertReason: "claim" };
  }
  result.claimed = claimed.rows.length;
  result.remaining = claimed.remaining;

  for (let i = 0; i < claimed.rows.length; i += RESEND_BATCH_SIZE) {
    if (i > 0) await sleep(RESEND_BATCH_GAP_MS);
    const chunk = claimed.rows.slice(i, i + RESEND_BATCH_SIZE);
    const sent = await sendBatch(
      resend,
      built.render,
      chunk.map((r) => ({ userId: r.userId, email: r.email })),
      `${campaign}:${now.date}:${chunk[0].id}:${chunk[0].attempts}`,
    );

    if (sent.ok) {
      await markRows(supabase, chunk.map((r, idx) => ({
        id: r.id,
        patch: {
          status: "sent",
          provider_message_id: sent.ids[idx] ?? null,
          sent_at: new Date().toISOString(),
          error: null,
        },
      })), requestId);
      result.sent = (result.sent as number) + chunk.length;
    } else {
      await markRows(supabase, chunk.map((r) => ({
        id: r.id,
        patch: { status: "failed", error: sent.message.slice(0, 500) },
      })), requestId);
      result.failed = (result.failed as number) + chunk.length;
    }
  }

  const failed = result.failed as number;
  if (failed > 0) {
    return { ok: false, result, error: `${failed} email(s) rejected by Resend`, alertReason: "send_failed" };
  }
  return { ok: true, result };
}

// ---------------------------------------------------------------------------
// Copy
// ---------------------------------------------------------------------------

async function buildCampaignEmail(
  supabase: Service,
  campaign: Campaign,
  now: ChicagoNow,
  settings: Settings,
): Promise<
  | { ok: true; copyId: string; render: Renderer }
  | { ok: false; reason: string; alertReason: string }
> {
  const { data, error } = await supabase
    .from("retention_email_copy")
    .select("id, subject, blocks")
    .eq("campaign", campaign)
    .eq("active", true)
    .order("position", { ascending: true });

  if (error) return { ok: false, reason: "copy query failed", alertReason: "copy_query" };
  const rows = (data ?? []) as CopyRow[];
  if (rows.length === 0) return { ok: false, reason: `no active ${campaign} copy`, alertReason: "empty_bank" };

  const row = rows[now.weekIndex % rows.length];
  const parsed = BLOCK_SCHEMAS[campaign].safeParse(row.blocks);
  if (!parsed.success) {
    return {
      ok: false,
      reason: `invalid ${campaign} copy ${row.id}: ${parsed.error.issues[0]?.message ?? "invalid"}`,
      alertReason: "invalid_copy",
    };
  }

  if (campaign === "return" && !settings.return_code) {
    return { ok: false, reason: "return_code missing", alertReason: "return_code" };
  }

  const subject = row.subject.trim();
  const blocks = parsed.data as Record<string, string>;
  return {
    ok: true,
    copyId: row.id,
    render: (unsubUrl) => renderEmail(campaign, subject, blocks, settings.return_code, unsubUrl),
  };
}

function renderEmail(
  campaign: Campaign,
  subject: string,
  blocks: Record<string, string>,
  returnCode: string | null,
  unsubUrl: string,
): RenderedEmail {
  const openUrl = `${functionBaseUrl()}/open`;

  let paragraphs: string[] = [];
  let source: string | null = null;
  let cta: string | null = null;

  if (campaign === "sunday") {
    paragraphs = [blocks.fact, blocks.achievement, blocks.reply_line];
    source = blocks.fact_source;
  } else if (campaign === "wednesday") {
    paragraphs = [blocks.funny, blocks.action];
    cta = blocks.cta_label;
  } else {
    paragraphs = [blocks.body, blocks.code_line.replaceAll("{code}", returnCode ?? "")];
    cta = blocks.cta_label;
  }

  const textParts = paragraphs.flatMap((p) => [p, ""]);
  if (source) textParts.push(`Source: ${source}`, "");
  if (cta) textParts.push(`${cta}: ${openUrl}`, "");
  textParts.push("---", POSTAL_ADDRESS, `Unsubscribe: ${unsubUrl}`);

  const htmlParagraphs = paragraphs
    .flatMap((p) => p.split(/\n{2,}/))
    .map((p) =>
      `<p style="margin:0 0 18px;font-size:16px;line-height:1.5;">${escapeHtml(p).replace(/\n/g, "<br/>")}</p>`
    )
    .join("\n        ");

  const sourceHtml = source
    ? `<p style="margin:0 0 18px;font-size:12px;line-height:1.4;color:#9a9080;">Source: ${escapeHtml(source)}</p>`
    : "";
  const ctaHtml = cta
    ? `<p style="margin:8px 0 0;"><a href="${escapeHtml(openUrl)}" style="display:inline-block;background:#191714;color:#fffaf2;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:10px;font-size:15px;">${escapeHtml(cta)}</a></p>`
    : "";

  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#f7f4ef;color:#191714;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
    <div style="max-width:560px;margin:0 auto;padding:32px 20px;">
      <div style="background:#fffaf2;border-radius:18px;padding:28px;border:1px solid #eee2d1;">
        ${htmlParagraphs}
        ${sourceHtml}
        ${ctaHtml}
      </div>
      <p style="margin:24px 0 0;font-size:11px;line-height:1.4;color:#9a9080;text-align:center;">
        ${escapeHtml(POSTAL_ADDRESS)}<br/>
        <a href="${escapeHtml(unsubUrl)}" style="color:#9a9080;">Unsubscribe</a>
      </p>
    </div>
  </body>
</html>`;

  return { subject, text: textParts.join("\n"), html };
}

// ---------------------------------------------------------------------------
// Audience + claims
// ---------------------------------------------------------------------------

async function loadAudience(
  supabase: Service,
  campaign: Campaign,
): Promise<{ ok: true; recipients: Recipient[] } | { ok: false }> {
  const { data, error } = await supabase.rpc("retention_email_audience", { p_campaign: campaign });
  if (error) {
    console.error(`[${FUNCTION_NAME}] audience query failed`, { campaign, message: error.message });
    return { ok: false };
  }
  const recipients = ((data ?? []) as { user_id: string; email: string }[])
    .filter((r) => r.user_id && r.email)
    .map((r) => ({ userId: r.user_id, email: r.email }));
  return { ok: true, recipients };
}

type ClaimedRow = { id: string; userId: string; email: string; attempts: number };

async function claimRecipients(
  supabase: Service,
  campaign: Campaign,
  sendDate: string,
  copyId: string,
  recipients: Recipient[],
  maxPerRun: number,
): Promise<{ ok: true; rows: ClaimedRow[]; remaining: number } | { ok: false }> {
  const { data: existing, error } = await supabase
    .from("retention_email_sends")
    .select("id, user_id, status, attempts")
    .eq("campaign", campaign)
    .eq("send_date", sendDate);
  if (error) return { ok: false };

  const byUser = new Map(
    ((existing ?? []) as { id: string; user_id: string; status: string; attempts: number }[])
      .map((r) => [r.user_id, r]),
  );

  const fresh: Recipient[] = [];
  const retry: { id: string; recipient: Recipient; attempts: number }[] = [];
  for (const r of recipients) {
    const prior = byUser.get(r.userId);
    if (!prior) fresh.push(r);
    else if (prior.status === "failed" && prior.attempts < MAX_ATTEMPTS) {
      retry.push({ id: prior.id, recipient: r, attempts: prior.attempts });
    }
  }

  const pending = fresh.length + retry.length;
  const retryNow = retry.slice(0, maxPerRun);
  const freshNow = fresh.slice(0, Math.max(0, maxPerRun - retryNow.length));
  const emailByUser = new Map(recipients.map((r) => [r.userId, r.email]));
  const rows: ClaimedRow[] = [];

  if (freshNow.length > 0) {
    const { data: inserted, error: insErr } = await supabase
      .from("retention_email_sends")
      .upsert(
        freshNow.map((r) => ({
          user_id: r.userId,
          campaign,
          send_date: sendDate,
          copy_id: copyId,
          status: "claimed",
        })),
        { onConflict: "user_id,campaign,send_date", ignoreDuplicates: true },
      )
      .select("id, user_id, attempts");
    if (insErr) return { ok: false };
    for (const row of (inserted ?? []) as { id: string; user_id: string; attempts: number }[]) {
      const email = emailByUser.get(row.user_id);
      if (email) rows.push({ id: row.id, userId: row.user_id, email, attempts: row.attempts });
    }
  }

  for (const r of retryNow) {
    const { data: updated, error: updErr } = await supabase
      .from("retention_email_sends")
      .update({ status: "claimed", attempts: r.attempts + 1, copy_id: copyId, error: null })
      .eq("id", r.id)
      .eq("status", "failed")
      .select("id, attempts")
      .maybeSingle();
    if (updErr || !updated) continue;
    rows.push({ id: updated.id, userId: r.recipient.userId, email: r.recipient.email, attempts: updated.attempts });
  }

  return { ok: true, rows, remaining: Math.max(0, pending - rows.length) };
}

async function markRows(
  supabase: Service,
  updates: { id: string; patch: Record<string, unknown> }[],
  requestId: string,
): Promise<void> {
  for (let i = 0; i < updates.length; i += 10) {
    await Promise.all(updates.slice(i, i + 10).map(async (u) => {
      const { error } = await supabase.from("retention_email_sends").update(u.patch).eq("id", u.id);
      if (error) {
        console.error(`[${FUNCTION_NAME}] failed to mark send row`, { requestId, id: u.id, message: error.message });
      }
    }));
  }
}

// ---------------------------------------------------------------------------
// Resend
// ---------------------------------------------------------------------------

type ResendConfig = { apiKey: string; from: string; replyTo?: string };

function resendConfig(): ResendConfig | null {
  const apiKey = Deno.env.get("RESEND_API_KEY") ?? "";
  const from = Deno.env.get("RETENTION_EMAIL_FROM") ?? Deno.env.get("TRIAL_REMINDER_FROM") ?? "";
  const replyTo = Deno.env.get("RETENTION_EMAIL_REPLY_TO") ?? Deno.env.get("TRIAL_REMINDER_REPLY_TO") ?? undefined;
  if (!apiKey || !from || !unsubscribeSecret()) return null;
  return { apiKey, from, replyTo };
}

async function sendBatch(
  resend: ResendConfig,
  render: Renderer,
  recipients: Recipient[],
  idempotencyKey: string,
): Promise<{ ok: true; ids: (string | null)[] } | { ok: false; message: string }> {
  const payload = await Promise.all(recipients.map(async (r) => {
    const unsub = await unsubscribeUrl(r.email);
    const email = render(unsub);
    const body: Record<string, unknown> = {
      from: resend.from,
      to: [r.email],
      subject: email.subject,
      text: email.text,
      html: email.html,
      headers: {
        "List-Unsubscribe": `<${unsub}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
    };
    if (resend.replyTo) body.reply_to = resend.replyTo;
    return body;
  }));

  try {
    const response = await fetch("https://api.resend.com/emails/batch", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resend.apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey.slice(0, 256),
      },
      body: JSON.stringify(payload),
    });
    const json = await response.json().catch(() => ({})) as {
      data?: { id?: string }[];
      message?: string;
    };
    if (!response.ok) {
      return { ok: false, message: json.message ?? `Resend returned ${response.status}` };
    }
    return { ok: true, ids: (json.data ?? []).map((d) => d.id ?? null) };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Failed to send email" };
  }
}

async function alertOnce(
  supabase: Service,
  resend: ResendConfig,
  settings: Settings,
  alertKey: string,
  message: string,
): Promise<void> {
  if (!settings.alert_email) return;
  const { error } = await supabase.from("retention_email_alerts").insert({ alert_key: alertKey });
  if (error) return; // already alerted for this key, or insert failed

  try {
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resend.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: resend.from,
        to: [settings.alert_email],
        subject: `[Relentless] retention email problem: ${alertKey}`,
        text: `${message}\n\nCheck cron_run_log where function_name = '${FUNCTION_NAME}'.`,
      }),
    });
  } catch (err) {
    console.error(`[${FUNCTION_NAME}] alert email failed`, { alertKey, message: err instanceof Error ? err.message : String(err) });
  }
}

// ---------------------------------------------------------------------------
// Unsubscribe
// ---------------------------------------------------------------------------

function unsubscribeSecret(): string {
  return Deno.env.get("RETENTION_EMAIL_UNSUB_SECRET") ?? "";
}

async function unsubscribeUrl(email: string): Promise<string> {
  const e = base64Url(new TextEncoder().encode(email));
  const t = await signEmail(email);
  return `${functionBaseUrl()}/unsubscribe?e=${e}&t=${t}`;
}

async function signEmail(email: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(unsubscribeSecret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`unsub:${email}`));
  return base64Url(new Uint8Array(sig));
}

async function handleUnsubscribe(req: Request, url: URL): Promise<Response> {
  const plain = (status: number, body: string) =>
    new Response(body, {
      status,
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    });

  if (req.method !== "GET" && req.method !== "POST") return plain(405, "Method not allowed.");
  if (!unsubscribeSecret()) return plain(503, "Unsubscribe is temporarily unavailable. Reply to the email and we will remove you.");

  const e = url.searchParams.get("e") ?? "";
  const t = url.searchParams.get("t") ?? "";
  let email = "";
  try {
    email = new TextDecoder().decode(fromBase64Url(e)).trim().toLowerCase();
  } catch {
    return plain(400, "This unsubscribe link is invalid.");
  }
  if (!email || !t || !timingSafeEqual(t, await signEmail(email))) {
    return plain(400, "This unsubscribe link is invalid.");
  }

  const supabase = createServiceClient();
  const { error } = await supabase
    .from("retention_email_suppressions")
    .upsert({ email, reason: "unsubscribe" }, { onConflict: "email", ignoreDuplicates: true });
  if (error) {
    console.error(`[${FUNCTION_NAME}] unsubscribe insert failed`, { message: error.message });
    return plain(500, "Something went wrong. Reply to the email and we will remove you.");
  }

  return plain(200, "You're unsubscribed from Relentless weekly emails.");
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function loadSettings(supabase: Service): Promise<Settings | null> {
  const { data, error } = await supabase
    .from("retention_email_settings")
    .select("sending_enabled, sunday_enabled, wednesday_enabled, return_enabled, return_code, alert_email, max_sends_per_run")
    .eq("id", true)
    .maybeSingle();
  if (error || !data) return null;
  return data as Settings;
}

function chicagoNow(date: Date): ChicagoNow {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
      weekday: "short",
    }).formatToParts(date).map((p) => [p.type, p.value]),
  );
  const ymd = `${parts.year}-${parts.month}-${parts.day}`;
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday);
  // Weeks counted from a Sunday so every slot in one Sun–Sat week shares an index.
  const days = Math.floor(Date.parse(`${ymd}T00:00:00Z`) / 86_400_000);
  const weekIndex = Math.floor((days + 4) / 7); // 1970-01-01 was a Thursday
  return { date: ymd, weekday, hour: Number(parts.hour), weekIndex };
}

function functionBaseUrl(): string {
  return `${(Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "")}/functions/v1/${FUNCTION_NAME}`;
}

async function logRun(
  supabase: Service,
  requestId: string,
  startedAt: string,
  ok: boolean,
  summary: Record<string, unknown>,
  error?: string,
): Promise<void> {
  try {
    const { error: insErr } = await supabase.from("cron_run_log").insert({
      function_name: FUNCTION_NAME,
      request_id: requestId,
      started_at: startedAt,
      ok,
      summary,
      error: error ?? null,
    });
    if (insErr) console.error(`[${FUNCTION_NAME}] cron_run_log insert failed`, { requestId, message: insErr.message });
  } catch (e) {
    console.error(`[${FUNCTION_NAME}] cron_run_log insert threw`, { requestId, message: e instanceof Error ? e.message : String(e) });
  }
}

function base64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(s: string): Uint8Array {
  const padded = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(padded);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
