/**
 * Templates for email copy.
 *
 *   {{field}}                 the field's value, or nothing when it's empty
 *   {{field|fallback}}        the fallback text when the field is empty
 *   {{#field}}...{{/field}}   shown only when the field has a value
 *   {{^field}}...{{/field}}   shown only when the field is empty
 *
 * Sections can hold other sections, as long as the names differ. Output is
 * plain text; render.ts escapes it for HTML. No Deno or Node APIs, so the
 * tests run under plain Node.
 */

export type TemplateValue = string | number | boolean | null | undefined;
export type TemplateContext = Record<string, TemplateValue>;

const SECTIONS = /\{\{([#^])([a-z][a-z0-9_]*)\}\}([\s\S]*?)\{\{\/\2\}\}/g;
const FIELDS = /\{\{([a-z][a-z0-9_]*)(?:\|([^{}]*))?\}\}/g;
const MAX_DEPTH = 20;

/** Empty strings, zero, false, null and undefined count as no value. */
export function hasValue(value: TemplateValue): boolean {
  if (value === null || value === undefined || value === false) return false;
  if (typeof value === "number") return value !== 0 && !Number.isNaN(value);
  if (typeof value === "string") return value.trim().length > 0;
  return true;
}

function resolveSections(src: string, keep: (kind: string, name: string) => boolean): string {
  let out = src;
  for (let i = 0; i < MAX_DEPTH; i++) {
    const next = out.replace(SECTIONS, (_m, kind: string, name: string, inner: string) =>
      keep(kind, name) ? inner : ""
    );
    if (next === out) break;
    out = next;
  }
  return out;
}

export function renderTemplate(src: string, ctx: TemplateContext): string {
  const withSections = resolveSections(src, (kind, name) => (kind === "#") === hasValue(ctx[name]));
  return withSections.replace(FIELDS, (_m, name: string, fallback: string | undefined) => {
    const value = ctx[name];
    return hasValue(value) ? String(value) : (fallback ?? "");
  });
}

/** Problems that would make a template render wrongly. Empty when it's fine. */
export function templateErrors(src: string): string[] {
  const errors: string[] = [];
  const opened = resolveSections(src, () => true);
  const STRAY = /\{\{[#^/][^}]*\}\}/g;
  const stray = opened.match(STRAY);
  if (stray) errors.push(`Unmatched section tag: ${stray.join(", ")}`);
  if (/\{\{|\}\}/.test(opened.replace(FIELDS, "").replace(STRAY, ""))) errors.push("Malformed {{ }} tag");
  return errors;
}

/**
 * Fields used outside every section without a fallback. If one of these is
 * empty for a person, the email is skipped instead of sent with a hole in it.
 * Use {{field|}} to make a field optional without a fallback.
 */
export function requiredFields(src: string): string[] {
  const topLevel = resolveSections(src, () => false);
  const names = new Set<string>();
  for (const match of topLevel.matchAll(FIELDS)) {
    if (match[2] === undefined) names.add(match[1]);
  }
  return [...names];
}
