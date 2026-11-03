/**
 * Builds the subject, HTML and plain-text versions of one email from a step's
 * copy and a person's template fields. Plain TypeScript so the tests run under Node.
 *
 * Body copy: blocks are separated by a blank line.
 *   # Text      the headline at the top of the email
 *   ## Text     a section heading
 *   - item      a bullet list, and "1. item" a numbered list. An item that starts
 *               with **Title** shows the title in bold on its own line, then the rest.
 *   **bold**    bold text anywhere
 *   [pack]      the person's pack card (coach photo, coach name, pack title and
 *               progress), left out when they have no pack
 *   [answers]   where the cancel answers go (otherwise after the copy)
 *   [button]    where the main button goes (otherwise at the end)
 * Everything else is escaped, so copy can never inject HTML.
 */

import { renderTemplate, requiredFields, hasValue, type TemplateContext } from "./template.ts";

export type FeedbackOption = { key: string; label: string };

export type StepCopy = {
  subject: string;
  preheader: string | null;
  body: string;
  button_label: string | null;
  feedback_options: FeedbackOption[] | null;
};

export type EmailLinks = {
  button: string | null;
  feedback: (key: string) => string;
  unsubscribe: string;
};

export type Brand = {
  /** Shown under the copy. Null or empty means no sign-off. */
  signoff: string | null;
  postalAddress: string;
  logoUrl: string;
  acceptsReplies: boolean;
};

export type RenderedEmail = { subject: string; html: string; text: string };

const COLORS = {
  page: "#f8f7f4",
  card: "#ffffff",
  line: "#ebe8e2",
  ink: "#141316",
  muted: "#85828c",
  subtle: "#5b5763",
  purple: "#7638E2",
  deep: "#3C187A",
  lav: "#f3eefd",
  lav2: "#e7defb",
};
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/** Template fields this step can't do without (see template.requiredFields). */
export function missingFields(step: StepCopy, ctx: TemplateContext): string[] {
  const sources = [step.subject, step.preheader ?? "", step.body, step.button_label ?? ""];
  const required = new Set(sources.flatMap(requiredFields));
  return [...required].filter((name) => !hasValue(ctx[name]));
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/**
 * Collapses the double spaces and stray spaces an empty field can leave behind,
 * and the extra period after a title that ends in ? or ! ("What's Next?.").
 */
function tidy(text: string): string {
  return text
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ +([,.!?;:])/g, "$1")
    .replace(/([?!])(\*\*)?\.(?=\s|$)/g, "$1$2")
    .trim();
}

type Block =
  | { kind: "h1" | "h2"; text: string }
  | { kind: "p"; lines: string[] }
  | { kind: "ul" | "ol"; items: string[] }
  | { kind: "pack" | "answers" | "button" };

/** The person's current pack, as the app shows it: coach photo, coach name, title. */
type Pack = { title: string; coach: string; photoUrl: string; progress: string };

const TAGS: Record<string, "pack" | "answers" | "button"> = {
  "[pack]": "pack",
  "[answers]": "answers",
  "[button]": "button",
};

function packOf(ctx: TemplateContext): Pack | null {
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const title = text(ctx.program_name);
  if (!title) return null;
  const photoUrl = text(ctx.pack_photo_url);
  const total = Number(ctx.pack_lessons_total ?? 0) || 0;
  const done = Math.min(Number(ctx.pack_lessons_done ?? 0) || 0, total);
  const lessons = (n: number) => (n === 1 ? "1 lesson" : `${n} lessons`);
  const progress = total === 0
    ? ""
    : done === 0
    ? lessons(total)
    : done >= total
    ? `All ${lessons(total)} done`
    : `${done} of ${lessons(total)} done`;
  return {
    title,
    coach: text(ctx.coach_name),
    photoUrl: /^https:\/\//.test(photoUrl) ? photoUrl : "",
    progress,
  };
}

function linesBlock(lines: string[]): Block {
  if (lines.every((l) => /^[-•]\s+/.test(l))) {
    return { kind: "ul", items: lines.map((l) => l.replace(/^[-•]\s+/, "")) };
  }
  if (lines.every((l) => /^\d+[.)]\s+/.test(l))) {
    return { kind: "ol", items: lines.map((l) => l.replace(/^\d+[.)]\s+/, "")) };
  }
  return { kind: "p", lines };
}

function toBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  for (const chunk of text.replace(/\r\n/g, "\n").split(/\n[ \t]*\n/)) {
    let lines: string[] = [];
    const flush = () => {
      if (lines.length > 0) blocks.push(linesBlock(lines));
      lines = [];
    };
    for (const line of chunk.split("\n").map(tidy).filter(Boolean)) {
      const tag = TAGS[line.toLowerCase()];
      const heading = line.match(/^(#{1,2})\s+(.+)$/);
      if (tag) {
        flush();
        blocks.push({ kind: tag });
      } else if (heading) {
        flush();
        blocks.push({ kind: heading[1] === "#" ? "h1" : "h2", text: heading[2] });
      } else {
        lines.push(line);
      }
    }
    flush();
  }
  return blocks;
}

/** An item that starts with **Title** has a title. The rest is its description. */
function splitItem(item: string): { title: string; rest: string } | null {
  const match = item.match(/^\*\*(.+?)\*\*\s+(.+)$/);
  return match ? { title: match[1], rest: match[2] } : null;
}

function inlineHtml(text: string): string {
  return escapeHtml(text).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
}

function inlineText(text: string): string {
  return text.replace(/\*\*(.+?)\*\*/g, "$1");
}

function packHtml(pack: Pack): string {
  const photo = !pack.photoUrl ? "" : `<td width="96" style="width:96px;padding:12px 0 12px 12px;vertical-align:middle;"><img src="${escapeHtml(pack.photoUrl)}" width="96" height="96" alt="${escapeHtml(pack.coach || pack.title)}" style="display:block;width:96px;height:96px;border:0;outline:none;border-radius:10px;"></td>`;
  const coach = !pack.coach ? "" : `<div style="margin:0 0 4px;font-family:${FONT};font-size:13px;font-weight:600;line-height:1.3;color:${COLORS.subtle};">${escapeHtml(pack.coach)}</div>`;
  const progress = !pack.progress ? "" : `<div style="margin:6px 0 0;font-family:${FONT};font-size:13px;line-height:1.3;color:${COLORS.subtle};">${escapeHtml(pack.progress)}</div>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px;border:1px solid ${COLORS.lav2};background:${COLORS.lav};border-radius:12px;">
            <tr>${photo}<td style="padding:14px 16px;vertical-align:middle;">${coach}<div style="font-family:${FONT};font-size:17px;font-weight:700;line-height:1.3;color:${COLORS.deep};">${escapeHtml(pack.title)}</div>${progress}</td></tr>
          </table>`;
}

function packText(pack: Pack): string {
  return [`${pack.title}${pack.coach ? ` with ${pack.coach}` : ""}`, pack.progress].filter(Boolean).join("\n");
}

function blocksHtml(blocks: Block[], parts: { pack: Pack | null; answers: string; button: string }): string {
  const p = `margin:0 0 16px;font-family:${FONT};font-size:16px;line-height:1.55;color:${COLORS.ink};`;
  return blocks.map((block, i) => {
    switch (block.kind) {
      case "pack":
        return parts.pack ? packHtml(parts.pack) : "";
      case "answers":
        return parts.answers;
      case "button":
        return parts.button;
      case "h1":
        return `<h1 style="margin:0 0 14px;font-family:${FONT};font-size:24px;font-weight:700;line-height:1.25;color:${COLORS.ink};">${inlineHtml(block.text)}</h1>`;
      case "h2":
        return `<h2 style="margin:${i === 0 ? 0 : 28}px 0 12px;font-family:${FONT};font-size:19px;font-weight:700;line-height:1.3;color:${COLORS.ink};">${inlineHtml(block.text)}</h2>`;
      case "p":
        return `<p style="${p}">${block.lines.map(inlineHtml).join("<br>")}</p>`;
      default: {
        const items = block.items.map((item) => {
          const titled = splitItem(item);
          const inner = titled ? `<strong>${inlineHtml(titled.title)}</strong><br>${inlineHtml(titled.rest)}` : inlineHtml(item);
          return `<li style="margin:0 0 12px;padding-left:4px;">${inner}</li>`;
        }).join("");
        return `<${block.kind} style="${p}padding-left:22px;">${items}</${block.kind}>`;
      }
    }
  }).filter(Boolean).join("\n");
}

function blocksText(blocks: Block[], parts: { pack: Pack | null; answers: string; button: string }): string {
  return blocks.map((block) => {
    switch (block.kind) {
      case "pack":
        return parts.pack ? packText(parts.pack) : "";
      case "answers":
        return parts.answers;
      case "button":
        return parts.button;
      case "h1":
      case "h2":
        return inlineText(block.text);
      case "p":
        return block.lines.map(inlineText).join("\n");
      default:
        return block.items.map((item, i) => {
          const titled = splitItem(item);
          const line = titled ? `${inlineText(titled.title)}: ${inlineText(titled.rest)}` : inlineText(item);
          return block.kind === "ul" ? `- ${line}` : `${i + 1}. ${line}`;
        }).join("\n");
    }
  }).filter(Boolean).join("\n\n");
}

/** Puts [answers] and [button] after the copy unless the copy places them, once each. */
function placeParts(blocks: Block[]): Block[] {
  const out = blocks.filter((block, i) =>
    (block.kind !== "answers" && block.kind !== "button") ||
    blocks.findIndex((b) => b.kind === block.kind) === i
  );
  if (!out.some((b) => b.kind === "answers")) out.push({ kind: "answers" });
  if (!out.some((b) => b.kind === "button")) out.push({ kind: "button" });
  return out;
}

export function renderEmail(step: StepCopy, ctx: TemplateContext, links: EmailLinks, brand: Brand): RenderedEmail {
  const subject = tidy(renderTemplate(step.subject, ctx).replace(/\s+/g, " "));
  const preheader = step.preheader ? tidy(renderTemplate(step.preheader, ctx).replace(/\s+/g, " ")) : "";
  const pack = packOf(ctx);
  const blocks = placeParts(toBlocks(renderTemplate(step.body, ctx)).filter((b) => b.kind !== "pack" || pack));
  const buttonLabel = step.button_label ? tidy(renderTemplate(step.button_label, ctx)) : "";
  const options = step.feedback_options ?? [];
  const hasButton = !!links.button && !!buttonLabel;
  const signoff = (brand.signoff ?? "").trim();

  const answersHtml = options.length === 0 ? "" : `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px;">
            ${options.map((o) => `<tr><td style="padding:0 0 8px;"><a href="${escapeHtml(links.feedback(o.key))}" style="display:block;padding:12px 16px;border:1px solid ${COLORS.lav2};background:${COLORS.lav};border-radius:10px;font-family:${FONT};font-size:15px;line-height:1.3;color:${COLORS.deep};text-decoration:none;">${escapeHtml(o.label)}</a></td></tr>`).join("\n            ")}
          </table>`;

  const buttonHtml = !hasButton ? "" : `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 22px;">
            <tr><td style="border-radius:999px;background:${COLORS.purple};">
              <a href="${escapeHtml(links.button!)}" style="display:inline-block;padding:13px 26px;font-family:${FONT};font-size:16px;font-weight:600;line-height:1.2;color:#ffffff;text-decoration:none;border-radius:999px;">${escapeHtml(buttonLabel)}</a>
            </td></tr>
          </table>`;

  const answersText = options.map((o) => `- ${o.label}: ${links.feedback(o.key)}`).join("\n");
  const buttonText = hasButton ? `${buttonLabel}: ${links.button}` : "";

  const noReplyLine = brand.acceptsReplies ? "" : "Replies to this address aren't read.<br>";
  const preheaderPad = "&#847;&zwnj;&nbsp;".repeat(30);
  const signoffHtml = !signoff ? "" : `
          <p style="margin:0 0 16px;font-family:${FONT};font-size:16px;line-height:1.55;color:${COLORS.ink};">${escapeHtml(signoff)}</p>`;

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:${COLORS.page};">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;">${escapeHtml(preheader)}${preheaderPad}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${COLORS.page};">
  <tr>
    <td align="center" style="padding:24px 12px 32px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
        <tr>
          <td style="background:${COLORS.card};border:1px solid ${COLORS.line};border-radius:16px;padding:24px 28px 8px;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px;">
            <tr>
              <td style="vertical-align:middle;"><img src="${escapeHtml(brand.logoUrl)}" width="30" height="30" alt="" style="display:block;border:0;outline:none;"></td>
              <td style="vertical-align:middle;padding-left:8px;font-family:${FONT};font-size:18px;font-weight:700;line-height:1;color:${COLORS.ink};">Relentless</td>
            </tr>
          </table>
          ${blocksHtml(blocks, { pack, answers: answersHtml, button: buttonHtml })}${signoffHtml}
          </td>
        </tr>
        <tr>
          <td style="padding:20px 12px 0;font-family:${FONT};font-size:12px;line-height:1.6;color:${COLORS.muted};text-align:center;">
            You're getting this because you have a Relentless account.<br>
            ${noReplyLine}${escapeHtml(brand.postalAddress)}<br>
            <a href="${escapeHtml(links.unsubscribe)}" style="color:${COLORS.muted};text-decoration:underline;">Unsubscribe</a>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;

  const textParts = [blocksText(blocks, { pack, answers: answersText, button: buttonText })];
  if (signoff) textParts.push(signoff);
  textParts.push([
    "--",
    "You're getting this because you have a Relentless account.",
    ...(brand.acceptsReplies ? [] : ["Replies to this address aren't read."]),
    brand.postalAddress,
    `Unsubscribe: ${links.unsubscribe}`,
  ].join("\n"));

  return { subject, html, text: textParts.join("\n\n") };
}
