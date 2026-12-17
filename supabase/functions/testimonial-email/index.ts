/**
 * testimonial-email
 *
 * One-time athlete testimonial email. Copy and audience are described in
 * marketing/testimonial-email/README.md.
 *
 *   POST /testimonial-email   (x-cron-secret)
 *     { "mode": "test", "testTo": "...", "firstName": "..." }   test addresses only
 *     { "mode": "preview" }                      counts only, sends nothing
 *     { "mode": "send", "expectedPending": 129, "limit": 60 }
 *       emails up to `limit` people who haven't had it. Refuses unless
 *       expectedPending matches the current number waiting.
 *
 * testimonial_email_sends holds one row per person, so reruns can't send twice.
 *
 * Deploy with verify_jwt = false; the route checks its own secret.
 */

import { createServiceClient } from "../_shared/supabase.ts";
import { firstName } from "../email-sequences/personalize.ts";

// Resend has only the contact. subdomain verified. Replies still go to REPLY_TO.
const FROM = "Relentless <admin@contact.relentlesstough.com>";
const REPLY_TO = "admin@relentlesstough.com";
const SUBJECT = "Want to be on the Relentless Instagram & TikTok?";
const POSTAL_ADDRESS = "Relentless App LLC, 16100 Foster Street, Overland Park, KS 66085";
const TEST_RECIPIENTS = ["admin@relentlesstough.com", "rkumar875675@gmail.com"];
// Resend's default rate limit is 2 requests per second.
const SEND_GAP_MS = 600;
const MAX_PER_CALL = 70;
const STOP_AFTER_FAILURES = 5;

// Colors match the sequence emails (email-sequences/render.ts).
const PAGE = "#f8f7f4";
const LINE = "#ebe8e2";
const INK = "#141316";
const MUTED = "#85828c";
const PURPLE = "#7638E2";
const DEEP = "#3C187A";
const LAVENDER = "#f3eefd";
const LAVENDER_LINE = "#e7defb";
const DARK = "#2d2a2e";
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const LOGO_URL = "https://relentlesstough.com/assets/logo.png";

const INTRO = "We want to post how Relentless has helped you on our Instagram & TikTok. If you're in, reply with:";
const PHOTO =
  "A photo of you in your sport. A photo in your uniform works too. You should be the one in the frame, and it should be a photo you're comfortable with us posting.";
const HELPED =
  "What has Relentless helped you with? A race, a workout, nerves before you compete, or getting the daily workout done. A real life example, like a specific moment in competition where you realized Relentless helped you, would be great!";
const VIDEO = "Optional: send us a video of you telling it.";
const FAVORITE = "What's your favorite part of Relentless?";
const DETAILS = [
  "Your first name",
  "Your Instagram & TikTok handle, so we can tag you",
  "That you are 18 or older. If you're under 18, have a parent or guardian reply from their email with their name and confirmation.",
  "A clear yes: we can use this photo, any video, and these answers on the Relentless Instagram & TikTok, and tag you",
];
const BETTER = "Anything you wish Relentless did better? This is optional, and just for us. We will not post it.";

function render(greeting: string, unsubscribeUrl: string): { text: string; html: string } {
  const text = [
    greeting,
    INTRO,
    `1. ${PHOTO}`,
    `2. ${HELPED}`,
    VIDEO,
    `3. ${FAVORITE}`,
    `Also give us:\n${DETAILS.map((d) => `- ${d}`).join("\n")}`,
    `4. ${BETTER}`,
    "Thanks,\nRelentless",
    `--\n${POSTAL_ADDRESS}\nDon't want emails like this? Unsubscribe: ${unsubscribeUrl}`,
  ].join("\n\n");

  const p = `margin:0 0 20px;font-family:${FONT};font-size:16px;line-height:1.6;color:${INK};`;

  const question = (n: number, body: string, extra = "") =>
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px;"><tr>
<td width="42" style="width:42px;vertical-align:top;"><div style="width:30px;height:30px;border-radius:15px;background:${PURPLE};font-family:${FONT};font-size:15px;font-weight:700;line-height:30px;color:#ffffff;text-align:center;">${n}</div></td>
<td style="vertical-align:top;padding-top:3px;font-family:${FONT};font-size:16px;line-height:1.6;color:${INK};">${escapeHtml(body)}${extra}</td>
</tr></table>`;

  const video = `<div style="margin:12px 0 0;padding:10px 14px;background:${LAVENDER};border-radius:10px;font-size:15px;font-weight:600;color:${DEEP};">${escapeHtml(VIDEO)}</div>`;

  const details = DETAILS.map((d) =>
    `<tr><td width="20" style="width:20px;vertical-align:top;font-family:${FONT};font-size:16px;line-height:1.5;color:${PURPLE};">&#9679;</td><td style="padding:0 0 10px;font-family:${FONT};font-size:15px;line-height:1.55;color:${INK};">${escapeHtml(d)}</td></tr>`
  ).join("");

  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"></head>
<body style="margin:0;padding:0;background:${PAGE};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${PAGE};"><tr><td align="center" style="padding:24px 12px 32px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
<tr><td align="center" style="background:${DARK};border-radius:18px 18px 0 0;padding:26px 24px 22px;">
<img src="${LOGO_URL}" width="64" height="64" alt="Relentless" style="display:block;border:0;outline:none;">
<div style="margin:10px 0 0;font-family:${FONT};font-size:22px;font-weight:800;letter-spacing:0.5px;color:#ffffff;">Relentless</div>
</td></tr>
<tr><td style="background:#ffffff;border:1px solid ${LINE};border-top:4px solid ${PURPLE};border-radius:0 0 18px 18px;padding:28px 24px 12px;">
<p style="${p}font-weight:700;font-size:20px;">${escapeHtml(greeting)}</p>
<p style="${p}">${escapeHtml(INTRO)}</p>
${question(1, PHOTO)}
${question(2, HELPED, video)}
${question(3, FAVORITE)}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 22px;"><tr><td style="background:${LAVENDER};border:1px solid ${LAVENDER_LINE};border-radius:14px;padding:18px 18px 8px;">
<div style="margin:0 0 12px;font-family:${FONT};font-size:17px;font-weight:700;color:${DEEP};">Also give us:</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${details}</table>
</td></tr></table>
${question(4, BETTER)}
<p style="${p}">Thanks,<br><strong>Relentless</strong></p>
</td></tr>
<tr><td align="center" style="padding:18px 12px 0;font-family:${FONT};font-size:12px;line-height:1.6;color:${MUTED};">${escapeHtml(POSTAL_ADDRESS)}<br>Don't want emails like this? <a href="${escapeHtml(unsubscribeUrl)}" style="color:${MUTED};text-decoration:underline;">Unsubscribe</a></td></tr>
</table></td></tr></table>
</body></html>`;

  return { text, html };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  // Same Vault secret the email-sequences cron job sends.
  const { data } = await createServiceClient().rpc("email_sequences_secret", { p_name: "email_sequences_cron_secret" });
  const secret = typeof data === "string" ? data : "";
  if (!secret || req.headers.get("x-cron-secret") !== secret) return json(401, { error: "Invalid cron secret" });

  const body = (await req.json().catch(() => null) ?? {}) as Record<string, unknown>;

  const apiKey = Deno.env.get("RESEND_API_KEY") ?? "";
  const unsubSecret = Deno.env.get("RETENTION_EMAIL_UNSUB_SECRET") ?? "";
  if (!apiKey || !unsubSecret) return json(500, { error: "Email is not configured" });

  if (body.mode === "test") {
    const to = typeof body.testTo === "string" ? body.testTo.trim().toLowerCase() : "";
    if (!TEST_RECIPIENTS.includes(to)) return json(400, { error: "testTo is not an allowed test address" });
    const name = typeof body.firstName === "string" ? body.firstName : "";
    const result = await send(apiKey, unsubSecret, to, name, `testimonial-test:${crypto.randomUUID()}`);
    if (!result.ok) return json(502, { sent: false, status: result.status, error: result.error });
    return json(200, { sent: true, id: result.id, from: FROM });
  }

  if (body.mode !== "preview" && body.mode !== "send") return json(400, { error: "mode must be test, preview or send" });

  const supabase = createServiceClient();
  const { data: audience, error } = await supabase.rpc("testimonial_email_audience");
  if (error) return json(500, { error: `audience failed: ${error.message}` });
  const pending = (audience ?? []) as Recipient[];

  if (body.mode === "preview") {
    return json(200, {
      pending: pending.length,
      apple_private_relay: pending.filter((r) => r.email.endsWith("@privaterelay.appleid.com")).length,
      greeted_by_name: pending.filter((r) => firstName(r.display_name) !== "").length,
      from: FROM,
      reply_to: REPLY_TO,
      subject: SUBJECT,
    });
  }

  if (body.expectedPending !== pending.length) {
    return json(409, { error: "expectedPending does not match, nothing sent", pending: pending.length });
  }
  const limit = typeof body.limit === "number" && Number.isInteger(body.limit)
    ? Math.min(Math.max(body.limit, 1), MAX_PER_CALL)
    : MAX_PER_CALL;

  const summary = { sent: 0, failed: 0, unknown: 0, skipped: 0, remaining: 0, errors: [] as string[] };
  let failuresInARow = 0;
  for (const person of pending.slice(0, limit)) {
    // Claim first: a person with a claimed or sent row is never emailed again.
    const row = { user_id: person.user_id, email: person.email, status: "claimed", error: null };
    let claim = await supabase.from("testimonial_email_sends").insert(row).select("user_id");
    if (claim.error?.code === "23505") {
      claim = await supabase.from("testimonial_email_sends").update(row)
        .eq("user_id", person.user_id).eq("status", "failed").select("user_id");
    }
    if (claim.error || !claim.data?.length) {
      summary.skipped++;
      if (claim.error) summary.errors.push(`claim: ${claim.error.message}`);
      continue;
    }

    const result = await send(apiKey, unsubSecret, person.email, person.display_name ?? "", `testimonial:${person.user_id}`);
    // status 0 or 5xx: it may have gone out, so the row stays claimed.
    const patch = result.ok
      ? { status: "sent", provider_message_id: result.id, sent_at: new Date().toISOString() }
      : result.status >= 400 && result.status < 500
      ? { status: "failed", error: `${result.status}: ${result.error}`.slice(0, 500) }
      : { error: `${result.status}: ${result.error}`.slice(0, 500) };
    const marked = await supabase.from("testimonial_email_sends").update(patch).eq("user_id", person.user_id);
    if (marked.error) summary.errors.push(`record: ${marked.error.message}`);

    if (result.ok) {
      summary.sent++;
      failuresInARow = 0;
    } else {
      if (patch.status === "failed") summary.failed++;
      else summary.unknown++;
      summary.errors.push(`${result.status}: ${result.error}`);
      if (++failuresInARow >= STOP_AFTER_FAILURES) break;
    }
    await new Promise((resolve) => setTimeout(resolve, SEND_GAP_MS));
  }
  summary.remaining = pending.length - summary.sent - summary.unknown - summary.skipped;
  summary.errors = summary.errors.slice(0, 5);
  return json(200, summary);
});

type Recipient = { user_id: string; email: string; display_name: string | null };

type SendResult = { ok: true; id: string | null } | { ok: false; status: number; error: string };

async function send(apiKey: string, unsubSecret: string, to: string, displayName: string, idempotencyKey: string): Promise<SendResult> {
  const unsubscribeUrl = await unsubscribeLink(unsubSecret, to);
  const name = firstName(displayName);
  const email = render(name ? `Hi ${name},` : "Hi,", unsubscribeUrl);
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({
        from: FROM,
        to: [to],
        reply_to: REPLY_TO,
        subject: SUBJECT,
        text: email.text,
        html: email.html,
        headers: {
          "List-Unsubscribe": `<${unsubscribeUrl}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      }),
    });
    const result = await response.json().catch(() => ({})) as { id?: string; message?: string };
    if (!response.ok) return { ok: false, status: response.status, error: result.message ?? "Resend refused" };
    return { ok: true, id: result.id ?? null };
  } catch (err) {
    return { ok: false, status: 0, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Same signed link as retention-emails, so it writes to the shared unsubscribe list. */
async function unsubscribeLink(secret: string, email: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`unsub:${email}`)));
  const base = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
  return `${base}/functions/v1/retention-emails/unsubscribe?e=${base64Url(encoder.encode(email))}&t=${base64Url(signature)}`;
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
