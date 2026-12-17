// Who gets the road (docs/PRD_zoe_road.md section 1), decided from `profiles.sport`:
// comma-joined onboarding presets plus free text, e.g. "Track & Field, Cross Country".
// Pure: no I/O.

export type Eligibility = "distance" | "track_only" | "other";

// Whole-word running keywords (PRD section 1). Matched case-insensitively against each
// comma-separated token. Plain multi-word phrases may have any run of spaces between words.
const WORD_KEYWORDS = [
  "distance",
  "xc",
  "marathon",
  "half marathon",
  "ultra",
  "trail",
  "5k",
  "10k",
  "mile",
  "steeple",
  "steeplechase",
  "runner",
  "running",
  "road race",
];

// Race distances in metres. Free text often says "800m" or "1600 meters", so an optional
// metre suffix is allowed. "10,000" (with a comma) is split by the token splitter, so the
// comma form is matched on the raw string before splitting (see normalize()).
const METRE_KEYWORDS = ["800", "1500", "1600", "3000", "3200", "5000", "10000"];

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const KEYWORD_RE = new RegExp(
  "(?<![a-z0-9])(?:" +
    [
      ...WORD_KEYWORDS.map((k) => escapeRe(k).replace(/ /g, "\\s+")),
      ...METRE_KEYWORDS.map((k) => `${k}(?:\\s?(?:m|meters?|metres?))?`),
    ].join("|") +
    ")(?![a-z0-9])",
);

const CROSS_COUNTRY_RE = /cross[\s-]*country/;
const TRACK_RE = /(?<![a-z0-9])track(?![a-z0-9])/;
const DISTANCE_RUNNING_PREFIX_RE = /^distance\s+running/;

// "Running back" is a football position, not a runner. It is blanked out before keyword
// matching so "Football, Running back" is `other`. A person who writes both ("Running back,
// Running") still matches on the second token.
const RUNNING_BACK_RE = /(?<![a-z0-9])running\s+backs?(?![a-z0-9])/g;

/** Lowercase, collapse the "10,000" comma form to "10000", unify "&" / "and". */
function normalize(raw: string): string {
  return raw.toLowerCase().replace(/(\d),(\d{3})(?!\d)/g, "$1$2");
}

function tokens(sport: string): string[] {
  return normalize(sport)
    .split(/[,\n;]+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
}

function isDistanceToken(token: string): boolean {
  if (DISTANCE_RUNNING_PREFIX_RE.test(token)) return true;
  if (CROSS_COUNTRY_RE.test(token)) return true;
  const cleaned = token.replace(RUNNING_BACK_RE, " ");
  return KEYWORD_RE.test(cleaned);
}

function isTrackToken(token: string): boolean {
  return /track\s*(?:&|and)\s*field/.test(token) || TRACK_RE.test(token);
}

export function eligibilityFromSport(sport: string | null | undefined): Eligibility {
  if (typeof sport !== "string") return "other";
  const parts = tokens(sport);
  if (parts.length === 0) return "other";
  if (parts.some(isDistanceToken)) return "distance";
  if (parts.some(isTrackToken)) return "track_only";
  return "other";
}
