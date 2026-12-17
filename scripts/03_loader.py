#!/usr/bin/env python3
"""
03_loader.py — Relentless generalized Lesson Pack Loader.

Reads a Lesson Pack (the .zip the Coach Form produces, or an unzipped folder),
and loads it into the app:

  - upserts the COACH (by coach_key) and PROGRAM (by coach_id + program_key)
  - uploads audio + images to Supabase Storage at the manifest's exact paths
  - for each lesson: builds content_blocks that match the strict Zod schema,
    generating timed_text from the coach script (Whisper only supplies timing,
    including a start time on every word)
    and total_audio_seconds (mp3),
    computing the lesson duration, and upserting the lesson + its MAC tags
  - writes new lessons as production_ready = false (preview gate)
  - ensures a Relentless V1 PostHog tile:
      "Unique users — {Full Coach Name} referral CTA"
    (idempotent; skipped if POSTHOG_PERSONAL_API_KEY is unset)

Deterministic + idempotent: re-running the same pack updates the same rows.

NO SECRETS IN THIS FILE. Reads from environment:
  SUPABASE_URL                 e.g. https://<ref>.supabase.co
  SUPABASE_SERVICE_ROLE_KEY    the rotated service-role key (never commit it)

Optional — Coach Form (portal) project, the source of truth for coach profiles
(coaches edit their profile there after exporting packs; one profile covers all
of a coach's packs). When set, the loader merges the live profile over the
pack manifest's coach snapshot:
  COACHFORM_SUPABASE_URL       e.g. https://<portal-ref>.supabase.co
  COACHFORM_SERVICE_ROLE_KEY   that project's service-role key
  COACHFORM_ASSETS_BUCKET      portal photo bucket (default: coach-assets)

Optional — PostHog (Relentless App LLC project) personal API key so each loaded
coach automatically gets a named CTA tile on the Relentless V1 dashboard:
  POSTHOG_PERSONAL_API_KEY     personal API key with insight:write (never commit)
  POSTHOG_HOST                 default https://us.posthog.com
  POSTHOG_PROJECT_ID           default 400227
  POSTHOG_DASHBOARD_ID         default 1517002 (Relentless V1)

Point these at STAGING first. Review on a dev account. Then run against prod.

Usage:
  python 03_loader.py path/to/coach_program_lesson_pack.zip
  python 03_loader.py path/to/pack.zip --dry-run     # build + review, no writes
  python 03_loader.py path/to/pack.zip --publish     # also set production_ready=true

Deps:  pip install faster-whisper mutagen     (ffmpeg must be installed for Whisper)
"""

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
import uuid
import zipfile
from urllib.parse import quote
from urllib.request import Request, urlopen
from urllib.error import HTTPError

# Same as 04_sync_coach_profiles.py: the Coach Form URL and key live in the
# gitignored repo .env. The loader only reads the process environment, so
# without this it silently skips the portal and keeps the pack's snapshot.
_env_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".env")
if os.path.isfile(_env_path):
    with open(_env_path, encoding="utf-8") as _ef:
        for _line in _ef:
            _line = _line.strip()
            if _line and not _line.startswith("#") and "=" in _line:
                _k, _, _v = _line.partition("=")
                _k = _k.strip()
                _v = _v.strip().strip('"').strip("'")
                if _k and not os.environ.get(_k):
                    os.environ[_k] = _v

# ---------------------------------------------------------------------------
# Config
# ---------------------------------------------------------------------------
URL = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
PROJECT_REF = os.environ.get("SUPABASE_PROJECT_REF", "tnetahaviblrrjixzvbd")
AUDIO_BUCKET = os.environ.get("RELENTLESS_AUDIO_BUCKET", "lesson-audio")
# No separate images bucket exists today; the lessons Edge Function only signs
# audio paths in lesson-audio. Coach photos / program covers are not surfaced
# until the browse UI is built, so they harmlessly live in lesson-audio for now.
# Override RELENTLESS_IMAGE_BUCKET once a dedicated images bucket exists.
IMAGE_BUCKET = os.environ.get("RELENTLESS_IMAGE_BUCKET", "lesson-audio")

# Coach Form (portal) project — optional, see module docstring.
COACHFORM_URL = os.environ.get("COACHFORM_SUPABASE_URL", "").strip().rstrip("/")
COACHFORM_KEY = os.environ.get("COACHFORM_SERVICE_ROLE_KEY", "").strip()
COACHFORM_ASSETS_BUCKET = os.environ.get("COACHFORM_ASSETS_BUCKET", "coach-assets")

# PostHog (Relentless) — optional; creates per-coach CTA tiles on Relentless V1.
POSTHOG_PERSONAL_API_KEY = os.environ.get("POSTHOG_PERSONAL_API_KEY", "").strip()
POSTHOG_HOST = os.environ.get("POSTHOG_HOST", "https://us.posthog.com").strip().rstrip("/")
POSTHOG_PROJECT_ID = os.environ.get("POSTHOG_PROJECT_ID", "400227").strip()
POSTHOG_DASHBOARD_ID = int(os.environ.get("POSTHOG_DASHBOARD_ID", "1517002"))
# Lesson Pack Info dashboard — receives one completion-by-day tile per loaded pack.
POSTHOG_PACK_DASHBOARD_ID = int(os.environ.get("POSTHOG_PACK_DASHBOARD_ID", "2104819"))
POSTHOG_CTA_DATE_FROM = "2026-05-16T00:00:00"

# One line of the 22px semibold voiceover card, kept short enough that a
# phone wrap stays inside three lines. Cards are 1–3 lines. Each word has
# its own start time so the player can light it as it is spoken.
CAPTION_LINE = 24
UUID_NS = uuid.uuid5(uuid.NAMESPACE_URL, "relentless.app/lessons")

# blocks that pass straight through (they already match the strict Zod schema)
PASSTHROUGH_TYPES = {
    "timed_exercise", "flash_cards", "journal_prompt", "prompt_cards",
    "examples_with_entry", "anchor_entry", "multi_select", "multi_field_entry",
    "physiological_sigh", "tap_through_text", "bubble_sort", "two_column_sort",
    "list_builder", "countdown_timer",
}


# ---------------------------------------------------------------------------
# REST helpers (PostgREST + Storage). Service role bypasses RLS.
# Projects with legacy keys disabled use CLI for DB and a resolved JWT for
# Storage. The fallback is transparent: if PostgREST rejects the key, we
# switch to CLI mode for all subsequent DB calls.
# ---------------------------------------------------------------------------
_USE_CLI_DB = False
_STORAGE_JWT = None


def _fetch_legacy_service_jwt():
    """Legacy service-role JWT via the logged-in Supabase CLI.

    Never prints the key. Used when SUPABASE_SERVICE_ROLE_KEY is unset, and
    when Storage rejects a non-JWT secret (Invalid Compact JWS)."""
    try:
        cmd = ["supabase", "projects", "api-keys", "--project-ref", PROJECT_REF]
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
        if result.returncode != 0:
            result = subprocess.run(
                ["npx", "supabase", "projects", "api-keys", "--project-ref", PROJECT_REF],
                capture_output=True, text=True, timeout=60, shell=True
            )
        if result.returncode != 0:
            return None
        keys = json.loads(result.stdout).get("keys", [])
        for k in keys:
            if k.get("id") == "service_role" and k.get("type") == "legacy" and k.get("api_key"):
                return k["api_key"]
    except Exception:
        return None
    return None


def _resolve_storage_jwt():
    """Get a token that Storage accepts.

    Prefer the already-configured KEY (legacy JWT or sb_secret). Fall back to
    a CLI-fetched legacy JWT if KEY is unset. `npx supabase` has no win32-x64
    binary in some environments; try `supabase` on PATH first."""
    global _STORAGE_JWT
    if _STORAGE_JWT:
        return _STORAGE_JWT
    if KEY:
        _STORAGE_JWT = KEY
        return _STORAGE_JWT
    legacy = _fetch_legacy_service_jwt()
    if legacy:
        _STORAGE_JWT = legacy
        return _STORAGE_JWT
    sys.exit("ERROR: cannot resolve a token for Storage uploads. Set SUPABASE_SERVICE_ROLE_KEY "
             "to the project service-role key, or ensure the Supabase CLI is logged in.")


def _cli_query(sql):
    """Execute SQL via the Supabase CLI (bypasses PostgREST, uses management API)."""
    result = subprocess.run(
        ["npx", "supabase", "db", "query", "--linked", "--project-ref", PROJECT_REF, sql],
        capture_output=True, text=True, timeout=60, shell=True
    )
    if result.returncode != 0:
        raise RuntimeError(f"CLI db query failed:\n{result.stderr}\n{result.stdout}")
    payload = json.loads(result.stdout)
    return payload.get("rows", [])


def _open(req, timeout):
    """urlopen that surfaces the server's response body on HTTP errors."""
    try:
        return urlopen(req, timeout=timeout)
    except HTTPError as e:
        detail = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(
            f"HTTP {e.code} {e.reason} :: {req.get_method()} {req.full_url}\n{detail[:800]}"
        ) from None


def _auth_headers(json_body=True):
    h = {"apikey": KEY, "Authorization": f"Bearer {KEY}"}
    if json_body:
        h["Content-Type"] = "application/json"
    return h


def _sql_val(v):
    """Escape a Python value for SQL (safe for command-line transport)."""
    if v is None:
        return "NULL"
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    if isinstance(v, (int, float)):
        return str(v)
    if isinstance(v, dict) or isinstance(v, list):
        s = json.dumps(v, ensure_ascii=False, separators=(",", ":"))
        s = s.replace("\\", "\\\\").replace("'", "''").replace("\n", "\\n").replace("\r", "")
        return "E'" + s + "'::jsonb"
    s = str(v).replace("\\", "\\\\").replace("'", "''").replace("\n", "\\n").replace("\r", "")
    return "E'" + s + "'"


def rest_get(path_query):
    global _USE_CLI_DB
    if not _USE_CLI_DB:
        try:
            req = Request(f"{URL}/rest/v1/{path_query}", headers=_auth_headers(json_body=False))
            return json.loads(_open(req, timeout=60).read().decode("utf-8"))
        except RuntimeError as e:
            if "Legacy API keys are disabled" in str(e) or "401" in str(e):
                _USE_CLI_DB = True
                print("  (PostgREST unavailable — switching to CLI for DB ops)")
            else:
                raise
    table = path_query.split("?")[0]
    params = path_query.split("?")[1] if "?" in path_query else ""
    select = "*"
    where_parts = []
    for param in params.split("&"):
        if param.startswith("select="):
            select = param[7:]
        elif "=eq." in param:
            col, val = param.split("=eq.")
            where_parts.append(f"{col} = {_sql_val(val)}")
    where = " AND ".join(where_parts) if where_parts else "TRUE"
    return _cli_query(f"SELECT {select} FROM public.{table} WHERE {where}")


def rest_upsert(table, rows, on_conflict, returning=True):
    global _USE_CLI_DB
    if not _USE_CLI_DB:
        try:
            prefer = "resolution=merge-duplicates" + (",return=representation" if returning else "")
            url = f"{URL}/rest/v1/{table}?on_conflict={on_conflict}"
            req = Request(url, data=json.dumps(rows).encode("utf-8"), method="POST",
                          headers={**_auth_headers(), "Prefer": prefer})
            with _open(req, timeout=60) as r:
                body = r.read().decode("utf-8")
            return json.loads(body) if (returning and body) else None
        except RuntimeError as e:
            if "Legacy API keys are disabled" in str(e) or "401" in str(e):
                _USE_CLI_DB = True
                print("  (PostgREST unavailable — switching to CLI for DB ops)")
            else:
                raise
    conflict_cols = [c.strip() for c in on_conflict.split(",")]
    results = []
    for row in rows:
        cols = list(row.keys())
        vals = [_sql_val(row[c]) for c in cols]
        update_cols = [c for c in cols if c not in conflict_cols]
        if update_cols:
            update_set = ", ".join(f"{c} = EXCLUDED.{c}" for c in update_cols)
            conflict_clause = f"DO UPDATE SET {update_set}"
        else:
            conflict_clause = "DO NOTHING"
        sql = (f"INSERT INTO public.{table} ({', '.join(cols)}) "
               f"VALUES ({', '.join(vals)}) "
               f"ON CONFLICT ({on_conflict}) {conflict_clause}")
        if returning:
            sql += " RETURNING *"
        result = _cli_query(sql)
        if returning and result:
            results.append(result[0])
    return results if returning else None


def rest_delete(table, fil_query):
    global _USE_CLI_DB
    if not _USE_CLI_DB:
        try:
            url = f"{URL}/rest/v1/{table}?{fil_query}"
            req = Request(url, method="DELETE", headers=_auth_headers())
            _open(req, timeout=60).read()
            return
        except RuntimeError as e:
            if "Legacy API keys are disabled" in str(e) or "401" in str(e):
                _USE_CLI_DB = True
                print("  (PostgREST unavailable — switching to CLI for DB ops)")
            else:
                raise
    where_parts = []
    for param in fil_query.split("&"):
        if "=eq." in param:
            col, val = param.split("=eq.")
            where_parts.append(f"{col} = {_sql_val(val)}")
    where = " AND ".join(where_parts) if where_parts else "FALSE"
    _cli_query(f"DELETE FROM public.{table} WHERE {where}")


def storage_upload(bucket, path, data, content_type):
    """Upload to Storage using a resolved JWT (legacy key still works for Storage
    even when PostgREST legacy keys are disabled)."""
    global _STORAGE_JWT
    jwt = _resolve_storage_jwt()
    url = f"{URL}/storage/v1/object/{bucket}/{path}"

    def _post(token):
        headers = {
            "apikey": token, "Authorization": f"Bearer {token}",
            "Content-Type": content_type, "x-upsert": "true",
            # sb_secret keys are rejected when the client looks like a browser.
            "User-Agent": "relentless-loader/1.0",
        }
        req = Request(url, data=data, method="POST", headers=headers)
        _open(req, timeout=600).read()

    try:
        _post(jwt)
    except RuntimeError as e:
        if "Invalid Compact JWS" not in str(e):
            raise
        legacy = _fetch_legacy_service_jwt()
        if not legacy:
            raise
        _STORAGE_JWT = legacy
        print("  (storage rejected the configured key — retrying with the CLI legacy token)")
        _post(legacy)


def content_type_for(path):
    p = path.lower()
    if p.endswith(".mp3"):
        return "audio/mpeg"
    if p.endswith(".png"):
        return "image/png"
    if p.endswith(".jpg") or p.endswith(".jpeg"):
        return "image/jpeg"
    if p.endswith(".heic"):
        return "image/heic"
    if p.endswith(".heif"):
        return "image/heif"
    if p.endswith(".webp"):
        return "image/webp"
    return "application/octet-stream"


# ---------------------------------------------------------------------------
# Coach Form (portal) profile merge. The portal's coaches table has no
# coach_key; the Coach Form derives a pack's coach_key from the display name,
# so we match by slug(display_name). Service-role key required (RLS bypass).
# NOTE: a non-browser User-Agent is required — Supabase rejects sb_secret keys
# sent from browser-looking clients.
# ---------------------------------------------------------------------------
def _coachform_headers():
    return {"apikey": COACHFORM_KEY, "Authorization": f"Bearer {COACHFORM_KEY}",
            "User-Agent": "relentless-loader/1.0"}


# Coach-card CTAs sit beside "About Me" — keep labels short so new packs
# don't overflow the two-button row (Brock's original 42-char label did).
_OFFER_LABEL_MAX = 22


def _short_offer_label(label, warnings=None, coach_key=None):
    if not label:
        return label
    if len(label) <= _OFFER_LABEL_MAX:
        return label
    note = (
        f"offer_label {label!r} is {len(label)} chars (max {_OFFER_LABEL_MAX}); "
        f"using 'Book a call'"
    )
    if coach_key:
        note = f"{coach_key}: {note}"
    if warnings is not None:
        warnings.append(note)
    else:
        print(f"  !! {note}")
    return "Book a call"


def _slugify(name):
    out = "".join(c if c.isalnum() else "-" for c in (name or "").strip().lower())
    while "--" in out:
        out = out.replace("--", "-")
    return out.strip("-")


def coachform_profile(coach_key, warnings):
    """Fetch the canonical coach profile from the Coach Form project, matched by
    slug(display_name) == coach_key. Returns None (with a warning) when the
    portal is not configured or there is not exactly one match — never guesses."""
    if not (COACHFORM_URL and COACHFORM_KEY):
        return None
    req = Request(f"{COACHFORM_URL}/rest/v1/coaches?select=*", headers=_coachform_headers())
    rows = json.loads(_open(req, timeout=30).read().decode("utf-8"))
    matches = [r for r in rows if _slugify(r.get("display_name")) == coach_key]
    if len(matches) != 1:
        warnings.append(
            f"coach form: {len(matches)} profiles match coach_key {coach_key!r} "
            "— using the pack manifest's coach snapshot instead"
        )
        return None
    return matches[0]


def coachform_photo_bytes(photo_path):
    if not photo_path:
        return None
    req = Request(
        f"{COACHFORM_URL}/storage/v1/object/{COACHFORM_ASSETS_BUCKET}/{photo_path}",
        headers=_coachform_headers(),
    )
    return _open(req, timeout=120).read()


# These lessons have NO ambient audio. The loader strips any ambient_audio key
# the manifest might still carry (the Coach Form is being updated to stop
# emitting it), so it never reaches content_blocks or storage.
def strip_ambient(block):
    return {k: v for k, v in block.items() if k != "ambient_audio"}


# The Coach Portal sometimes emits an unused *optional* string field as ""
# instead of omitting the key (seen on multi_field_entry.summary_header, and
# the same schema shape exists nested one level down on e.g.
# multi_field_entry.fields[].placeholder and timed_exercise.pattern[].label).
# The shared Zod schema uses z.string().min(1).optional() for these, so a
# present-but-empty "" fails validation -> the server nulls out the WHOLE
# lesson's content_blocks (silent fallback) -> the lesson renders with no
# content ("just a timer"), even though every other block was fine.
# Dropping an empty string is always safe, at any nesting depth: every schema
# already treats an omitted optional key identically to (or more leniently
# than) "" — either a default fills in "" anyway, or the field was going to
# fail validation either way. Recurses through nested dicts/lists (fields[],
# pattern[], steps[], ...) so the fix isn't limited to whichever field bit us first.
# EXCEPTION: REQUIRED_EMPTY_OK lists required plain z.string() fields where ""
# is valid and omitting the key FAILS validation (prompt_cards.summary.header).
# Keep it in sync with content_blocks.ts; validate_blocks_with_schema() below
# is the backstop if a new one is added.
REQUIRED_EMPTY_OK = {("summary", "header")}


def drop_empty_optional_strings(value, parent_key=None):
    if isinstance(value, dict):
        return {
            k: drop_empty_optional_strings(v, k)
            for k, v in value.items()
            if v != "" or (parent_key, k) in REQUIRED_EMPTY_OK
        }
    if isinstance(value, list):
        return [drop_empty_optional_strings(v, parent_key) for v in value]
    return value


# The server validates content_blocks with the shared Zod schema and, on ANY
# failure, nulls the lesson's blocks -> the app renders a bare timer. Run that
# exact schema here before writing anything so a bad pack fails loudly instead.
_VALIDATOR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "validate_content_blocks.ts")


def validate_blocks_with_schema(lessons):
    """lessons: [{"sequence": int, "content_blocks": {...}}]. Exits on failure."""
    payload = json.dumps(lessons, ensure_ascii=False)
    try:
        result = subprocess.run(
            ["deno", "run", "--quiet", "--allow-import", _VALIDATOR],
            input=payload, capture_output=True, text=True, encoding="utf-8", timeout=180,
        )
    except FileNotFoundError:
        sys.exit("ERROR: deno is required to validate content_blocks against the app schema.")
    print(result.stdout.rstrip())
    if result.returncode != 0:
        sys.exit("ERROR: content_blocks failed the app schema (above). Nothing was written "
                 "to the database. Fix the loader/pack and re-run.\n" + result.stderr[-2000:])


# Coach Portal 2026-07-01 breathing changes (manifest schema still "2.0"):
#   - visual_cues was removed from breathing blocks (drop it if an older pack
#     still carries it — the app no longer needs it for flexible breathing).
#   - the single optional mid_overlay object became a mid_overlays ARRAY that is
#     always present (empty [] when none). Drop the key when empty so
#     content_blocks stays lean; keep the array when it has overlays.
# Older packs with a legacy single mid_overlay object pass through unchanged.
def normalize_breathing(block):
    if not (block.get("type") == "timed_exercise" and block.get("interactive_model") == "breathing"):
        return block
    out = {k: v for k, v in block.items() if k != "visual_cues"}
    if "mid_overlays" in out and not out["mid_overlays"]:
        del out["mid_overlays"]
    return out


# ---------------------------------------------------------------------------
# Voiceover captions. The coach script is what the athlete reads. Whisper
# word timestamps decide when each word lights up. Cards are at most three lines.
# ---------------------------------------------------------------------------
_WHISPER = None


def _whisper():
    global _WHISPER
    if _WHISPER is None:
        from faster_whisper import WhisperModel
        print("Loading faster-whisper base.en ...", flush=True)
        _WHISPER = WhisperModel("base.en", device="cpu", compute_type="int8")
    return _WHISPER


# Known Whisper slips, used only when a voiceover has no coach script.
# Script captions are not rewritten.
_CAPTION_TEXT_FIXES = (
    ("welcome today too", "welcome to day two"),
    ("Welcome today too", "Welcome to day two"),
    ("What does it taught you?", "What has it taught you?"),
    ("challenges is simple", "challenge is simple"),
)


def _apply_caption_fixes(cues):
    for c in cues:
        t = c.get("text", "")
        for wrong, right in _CAPTION_TEXT_FIXES:
            if wrong in t:
                t = t.replace(wrong, right)
        c["text"] = t
    return cues


# Whisper tokens like "one", "-on", "-one" detokenize to "one-on-one".
_ATTACH_LEFT_PREFIXES = (",", ".", ";", ":", "!", "?", ")", "]", "}", "'", "\u2019", "-", "\u2014", "\u2013", "%")


def _detok(tokens):
    """Join Whisper word tokens into natural text without spurious spaces before
    punctuation or hyphenated continuations (e.g. 'one-on-one', 'sport,')."""
    out = ""
    for tok in tokens:
        t = tok.strip()
        if not t:
            continue
        if not out:
            out = t
        elif t[0] in _ATTACH_LEFT_PREFIXES:
            out += t
        else:
            out += " " + t
    return out


_ABBREV = {
    "dr", "mr", "mrs", "ms", "st", "vs", "etc", "e.g", "i.e", "jr", "sr",
}
# A new card can start on these without sounding cut off mid-phrase.
_CAPTION_CLAUSE = {"and", "or", "but", "so", "because"}
_CAPTION_SOFT_START = {"the", "a", "an", "that", "who", "when", "to"}


def _lead_cap(text):
    text = text.strip()
    if text and text[0].islower():
        return text[0].upper() + text[1:]
    return text


def _caption_lines(text):
    """How many lines this card wraps to on the voiceover screen."""
    words = text.split()
    if not words:
        return 1
    lines = 1
    col = 0
    for w in words:
        if col == 0:
            col = len(w)
        elif col + 1 + len(w) <= CAPTION_LINE:
            col += 1 + len(w)
        else:
            lines += 1
            col = len(w)
    return lines


def _caption_display_words(script):
    text = " ".join(script.replace("\r\n", "\n").split())
    return [w for w in text.split(" ") if w]


def _caption_sentence_end(word, next_word):
    """True when this token ends a sentence. Abbreviations and '1.' do not."""
    if not word or word[-1] not in ".!?":
        return False
    core = word.rstrip(".!?").lower().strip("\"'")
    if core in _ABBREV or (len(core) == 1 and core.isalpha()) or core.isdigit():
        return False
    if next_word is None:
        return True
    return bool(re.match(r"[A-Z\"“]", next_word))


def _caption_sentences(words):
    sent = []
    out = []
    for i, w in enumerate(words):
        sent.append(w)
        nxt = words[i + 1]["text"] if i + 1 < len(words) else None
        if _caption_sentence_end(w["text"], nxt):
            out.append(sent)
            sent = []
    if sent:
        out.append(sent)
    return out


def _caption_join(words):
    return " ".join(w["text"] for w in words)


def _caption_split_at(words):
    """Index the next card starts at. Both sides stay within three lines."""
    cands = []
    for i in range(3, len(words) - 2):
        left, right = words[:i], words[i:]
        if _caption_lines(_caption_join(left)) > 3 or _caption_lines(_caption_join(right)) > 3:
            continue
        punct = left[-1]["text"].endswith((",", ";", ":"))
        head = right[0]["text"].lower().strip(".,;:!?\"'")
        soft = head in _CAPTION_CLAUSE or head in _CAPTION_SOFT_START
        kind = 0 if punct else (1 if soft else 2)
        balance = abs(_caption_lines(_caption_join(left)) - _caption_lines(_caption_join(right)))
        char_bal = abs(len(_caption_join(left)) - len(_caption_join(right)))
        cands.append((kind, balance, char_bal, i))
    if cands:
        cands.sort()
        return cands[0][3]
    best = None
    for i in range(3, len(words) - 2):
        if _caption_lines(_caption_join(words[:i])) <= 3:
            best = i
        else:
            break
    return best or max(3, len(words) // 2)


def _caption_fit(words):
    if not words:
        return []
    if _caption_lines(_caption_join(words)) <= 3:
        return [words]
    i = _caption_split_at(words)
    return _caption_fit(words[:i]) + _caption_fit(words[i:])


def _caption_cards(words):
    cues = []
    for sent in _caption_sentences(words):
        for phrase in _caption_fit(sent):
            cues.append({
                "start_s": phrase[0]["start_s"],
                "text": _caption_join(phrase),
                "words": [{"text": w["text"], "start_s": w["start_s"]} for w in phrase],
            })
    return cues


def _import_align():
    align_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "voiceover_align")
    if align_dir not in sys.path:
        sys.path.insert(0, align_dir)
    import align_voiceover
    return align_voiceover


def _whisper_word_spans(path, offset):
    align = _import_align()
    segs, _ = _whisper().transcribe(
        path,
        word_timestamps=True,
        language="en",
        beam_size=5,
        vad_filter=False,
        # Previous-text prompting makes Whisper repeat a line and skip the middle.
        condition_on_previous_text=False,
    )
    spans = []
    for seg in segs:
        for w in (getattr(seg, "words", None) or []):
            raw = (w.word or "").strip()
            if not raw:
                continue
            norm = align.normalize_text(raw)
            if not norm:
                continue
            spans.append(align.WordSpan(
                start_s=float(w.start) + offset,
                end_s=float(w.end) + offset,
                norm=norm,
                raw=raw,
            ))
    return spans


def _caption_word_times(display, spans, warnings):
    """One start time per script word, in order. Whisper never rewrites the words."""
    from difflib import SequenceMatcher

    if not display:
        return []
    if not spans:
        warnings.append("caption timing: Whisper returned no words")
        return [{"text": w, "start_s": 0.0} for w in display]

    align = _import_align()
    norms = [align.normalize_text(w) or "" for w in display]
    whisper = [s.norm for s in spans]
    matcher = SequenceMatcher(a=norms, b=whisper, autojunk=False)
    mapped = [None] * len(norms)
    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag == "equal":
            for k in range(i2 - i1):
                mapped[i1 + k] = j1 + k
        elif tag == "replace" and j2 > j1 and i2 > i1:
            width = j2 - j1
            count = i2 - i1
            for k in range(count):
                mapped[i1 + k] = j1 + min(width - 1, k * width // count)
    last = None
    for i, idx in enumerate(mapped):
        if idx is not None:
            last = idx
        elif last is not None:
            mapped[i] = last
    nxt = None
    for i in range(len(mapped) - 1, -1, -1):
        if mapped[i] is not None:
            nxt = mapped[i]
        elif nxt is not None:
            mapped[i] = nxt

    prev = 0.0
    out = []
    for i, w in enumerate(display):
        idx = mapped[i]
        t = float(spans[idx].start_s) if idx is not None else prev
        if t < prev:
            t = prev
        t = round(t, 2)
        if t < prev:
            t = prev
        prev = t
        out.append({"text": w, "start_s": t})
    return out


def _script_source(block):
    script = block.get("script")
    if isinstance(script, list):
        return "\n".join(str(x).strip() for x in script if str(x).strip())
    if isinstance(script, str):
        return script.strip()
    return ""


# ---------------------------------------------------------------------------
# Block + lesson building
# ---------------------------------------------------------------------------
def mp3_seconds(path):
    from mutagen.mp3 import MP3
    return round(MP3(path).info.length, 2)


def build_voiceover(block, pack_dir, dry_run, warnings):
    """Upload each segment. Caption words come from the coach script; Whisper
    only places start_s. No 'script' key — it is not in the content_blocks schema."""
    script = _script_source(block)
    audio_paths, spans, total, offset = [], [], 0.0, 0.0
    for rel in block["audio_files"]:
        local = os.path.join(pack_dir, *rel.split("/"))
        if not os.path.exists(local):
            raise FileNotFoundError(f"Missing bundled audio: {local}")
        dur = mp3_seconds(local)
        if not dry_run:
            with open(local, "rb") as f:
                storage_upload(AUDIO_BUCKET, rel, f.read(), "audio/mpeg")
        spans.extend(_whisper_word_spans(local, offset))
        audio_paths.append(rel)
        offset += dur
        total += dur

    if script:
        display = _caption_display_words(script)
    else:
        warnings.append(
            "voiceover has no script; captions follow Whisper and can mishear words"
        )
        heard = _detok([s.raw for s in spans])
        heard = _apply_caption_fixes([{"text": heard}])[0]["text"]
        display = _caption_display_words(_lead_cap(heard))

    if not display:
        raise ValueError("voiceover produced no captions")

    timed = _caption_word_times(display, spans, warnings)
    aligned = _caption_cards(timed)
    for c in aligned:
        n = _caption_lines(c["text"])
        if n > 3:
            warnings.append(
                f"caption is {n} lines: {c['text'][:90]!r}"
            )
    return {"type": "voiceover", "audio_files": audio_paths,
            "total_audio_seconds": round(total, 2), "timed_text": aligned}


def estimate_duration(blocks):
    total = 0.0
    for b in blocks:
        t = b["type"]
        if t == "voiceover":
            total += b.get("total_audio_seconds", 0) or 0
        elif t == "timed_exercise":
            total += b.get("duration_seconds", 30)
        elif t == "physiological_sigh":
            total += b.get("estimated_duration_seconds", 60)
        elif t == "countdown_timer":
            total += b.get("duration_seconds", 60)
        elif t == "flash_cards":
            total += len(b.get("cards", [])) * 10
        elif t == "journal_prompt":
            total += 60
        else:
            total += 30
    return int(round(total))


def validate_lesson(seq, blocks, warnings):
    types = [b["type"] for b in blocks]
    if "voiceover" not in types:
        warnings.append(f"lesson {seq}: no voiceover block")
    if not any(t in types for t in
               ("timed_exercise", "physiological_sigh", "flash_cards", "prompt_cards",
                "examples_with_entry", "anchor_entry", "multi_select", "multi_field_entry")):
        warnings.append(f"lesson {seq}: no exercise block")
    jp = [i for i, t in enumerate(types) if t == "journal_prompt"]
    if len(jp) > 1:
        warnings.append(f"lesson {seq}: more than one journal_prompt")
    if jp and jp[0] != len(types) - 1:
        warnings.append(f"lesson {seq}: journal_prompt is not the last block")

    # Flexible breathing: duration_seconds must equal one full pattern cycle times
    # rep_count, so the player ends on a clean phase boundary (never mid-breath).
    for b in blocks:
        if b.get("type") == "timed_exercise" and b.get("interactive_model") == "breathing":
            pat = b.get("pattern") or []
            cycle = sum(p.get("duration_seconds", 0) for p in pat)
            reps = b.get("rep_count", 1) or 1
            expected = cycle * reps
            if pat and b.get("duration_seconds") != expected:
                warnings.append(
                    f"lesson {seq}: breathing duration_seconds={b.get('duration_seconds')} "
                    f"!= sum(pattern)*rep_count={expected}"
                )
            # mid_overlays: each overlay starts when rep after_rep completes, so
            # after_rep must leave at least one rep to show over.
            for ov in (b.get("mid_overlays") or []):
                if ov.get("after_rep", 0) >= reps:
                    warnings.append(
                        f"lesson {seq}: breathing mid_overlay after_rep={ov.get('after_rep')} "
                        f">= rep_count={reps} (overlay would start after the exercise ends)"
                    )


# ---------------------------------------------------------------------------
# PostHog — per-coach CTA tile on Relentless V1 (idempotent)
# ---------------------------------------------------------------------------
def _posthog_headers():
    return {
        "Authorization": f"Bearer {POSTHOG_PERSONAL_API_KEY}",
        "Content-Type": "application/json",
        "User-Agent": "relentless-loader/1.0",
    }


def _posthog_open(req, timeout=60):
    try:
        return urlopen(req, timeout=timeout)
    except HTTPError as e:
        detail = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(
            f"HTTP {e.code} {e.reason} :: {req.get_method()} {req.full_url}\n{detail[:800]}"
        ) from None


def coach_cta_tile_name(full_name):
    """Dashboard-visible title — always the coach's full display name."""
    return f"Unique users — {full_name} referral CTA"


def _coach_cta_insight_query(coach_key):
    # Grant historically used both underscore and hyphen keys.
    keys = [coach_key]
    if coach_key == "grant-chiasson":
        keys = ["grant_chiasson", "grant-chiasson"]
    return {
        "kind": "InsightVizNode",
        "source": {
            "kind": "TrendsQuery",
            "version": 3,
            "interval": "day",
            "dateRange": {
                "date_from": POSTHOG_CTA_DATE_FROM,
                "date_to": None,
                "explicitDate": False,
            },
            "filterTestAccounts": True,
            "properties": [],
            "series": [{
                "kind": "EventsNode",
                "event": "partner_referral_cta_clicked",
                "name": "partner_referral_cta_clicked",
                "math": "dau",
                "properties": [{
                    "key": "referral_partner_key",
                    "type": "event",
                    "operator": "exact",
                    "value": keys,
                }],
            }],
            "trendsFilter": {
                "display": "ActionsLineGraphCumulative",
                "aggregationAxisFormat": "numeric",
                "legendPosition": "bottom",
                "showLegend": False,
                "showValuesOnSeries": False,
                "smoothingIntervals": 1,
                "yAxisScaleType": "linear",
                "metricShowChange": True,
                "metricSummary": "total",
                "excludeBoxPlotOutliers": True,
                "showAnnotations": True,
                "showAlertThresholdLines": False,
                "showMultipleYAxes": False,
                "showPercentStackView": False,
                "stackBreakdownValues": False,
                "hideWeekends": False,
            },
        },
    }


def ensure_posthog_coach_cta_tile(coach_key, full_name, warnings):
    """Create (or no-op if present) the Relentless V1 unique-users CTA tile for
    this coach. Uses the coach's FULL display name in the tile title so the
    dashboard is obvious without decoding slugs. Requires POSTHOG_PERSONAL_API_KEY
    with insight:write — never hardcode it."""
    if not POSTHOG_PERSONAL_API_KEY:
        warnings.append(
            "PostHog CTA tile skipped: set POSTHOG_PERSONAL_API_KEY "
            "(personal key with insight:write) to auto-create "
            f"{coach_cta_tile_name(full_name)!r} on Relentless V1"
        )
        return None

    tile_name = coach_cta_tile_name(full_name)
    description = (
        f"Cumulative unique users clicking {full_name} partner referral CTA "
        f"(coach_key {coach_key})."
    )
    base = f"{POSTHOG_HOST}/api/projects/{POSTHOG_PROJECT_ID}/insights/"

    # Idempotent lookup by exact title (search is fuzzy; we exact-match locally).
    search_url = f"{base}?limit=50&search={quote(full_name)}"
    req = Request(search_url, headers=_posthog_headers())
    payload = json.loads(_posthog_open(req).read().decode("utf-8"))
    results = payload.get("results") if isinstance(payload, dict) else payload
    existing = next((r for r in (results or []) if r.get("name") == tile_name), None)

    if existing:
        dashboards = list(existing.get("dashboards") or [])
        insight_id = existing["id"]
        if POSTHOG_DASHBOARD_ID not in dashboards:
            dashboards.append(POSTHOG_DASHBOARD_ID)
            patch = Request(
                f"{base}{insight_id}/",
                data=json.dumps({"dashboards": dashboards}).encode("utf-8"),
                method="PATCH",
                headers=_posthog_headers(),
            )
            _posthog_open(patch).read()
            print(f"posthog: attached existing tile to Relentless V1 — {tile_name}")
        else:
            print(f"posthog: CTA tile already present — {tile_name}")
        return insight_id

    body = {
        "name": tile_name,
        "description": description,
        "saved": True,
        "favorited": False,
        "dashboards": [POSTHOG_DASHBOARD_ID],
        "query": _coach_cta_insight_query(coach_key),
    }
    create = Request(
        base,
        data=json.dumps(body).encode("utf-8"),
        method="POST",
        headers=_posthog_headers(),
    )
    created = json.loads(_posthog_open(create).read().decode("utf-8"))
    print(f"posthog: created CTA tile — {tile_name} (id={created.get('id')})")
    return created.get("id")


# ---------------------------------------------------------------------------
# PostHog — per-pack completion tile on Lesson Pack Info dashboard (idempotent)
# ---------------------------------------------------------------------------
def pack_tile_name(program_title, coach_full_name):
    """Dashboard-visible title for the per-pack completion tile."""
    return f"Pack: {program_title} ({coach_full_name}) \u2014 Completions by Day"


def _pack_completion_insight_query(program_key):
    return {
        "kind": "InsightVizNode",
        "source": {
            "kind": "TrendsQuery",
            "version": 3,
            "interval": "week",
            "dateRange": {"date_from": "-180d", "date_to": None, "explicitDate": False},
            "filterTestAccounts": True,
            "properties": [],
            "series": [{
                "kind": "EventsNode",
                "event": "lesson_completed",
                "name": "Completions",
                "math": "total",
                "properties": [{
                    "key": "program_key",
                    "type": "event",
                    "operator": "exact",
                    "value": [program_key],
                }],
            }],
            "breakdownFilter": {"breakdown": "program_day", "breakdown_type": "event"},
            "trendsFilter": {
                "display": "ActionsBar",
                "showLegend": True,
                "aggregationAxisFormat": "numeric",
                "legendPosition": "bottom",
                "smoothingIntervals": 1,
                "yAxisScaleType": "linear",
                "metricShowChange": True,
                "metricSummary": "total",
                "excludeBoxPlotOutliers": True,
                "showAnnotations": True,
                "showAlertThresholdLines": False,
                "showMultipleYAxes": False,
                "showPercentStackView": False,
                "stackBreakdownValues": False,
                "hideWeekends": False,
            },
        },
    }


def ensure_posthog_pack_tile(coach_key, program_key, program_title, coach_full_name, warnings):
    """Create (or no-op if present) a per-pack completion tile on the Lesson Pack Info
    dashboard. Shows weekly lesson_completed counts broken down by program_day for this
    specific pack, making it easy to see where users drop off within the program sequence.
    Requires POSTHOG_PERSONAL_API_KEY with insight:write — never hardcode it."""
    if not POSTHOG_PERSONAL_API_KEY:
        warnings.append(
            "PostHog pack tile skipped: set POSTHOG_PERSONAL_API_KEY "
            f"to auto-create pack tile for {program_key!r} on Lesson Pack Info"
        )
        return None

    tile_name = pack_tile_name(program_title, coach_full_name)
    description = (
        f"Weekly lesson completions by program_day for pack '{program_title}' "
        f"(program_key={program_key}, coach={coach_key})."
    )
    base = f"{POSTHOG_HOST}/api/projects/{POSTHOG_PROJECT_ID}/insights/"

    # Idempotent lookup by exact title (search is fuzzy; we exact-match locally).
    search_url = f"{base}?limit=50&search={quote(program_title)}"
    req = Request(search_url, headers=_posthog_headers())
    payload = json.loads(_posthog_open(req).read().decode("utf-8"))
    results = payload.get("results") if isinstance(payload, dict) else payload
    existing = next((r for r in (results or []) if r.get("name") == tile_name), None)

    if existing:
        dashboards = list(existing.get("dashboards") or [])
        insight_id = existing["id"]
        if POSTHOG_PACK_DASHBOARD_ID not in dashboards:
            dashboards.append(POSTHOG_PACK_DASHBOARD_ID)
            patch = Request(
                f"{base}{insight_id}/",
                data=json.dumps({"dashboards": dashboards}).encode("utf-8"),
                method="PATCH",
                headers=_posthog_headers(),
            )
            _posthog_open(patch).read()
            print(f"posthog: attached pack tile to Lesson Pack Info — {tile_name}")
        else:
            print(f"posthog: pack tile already present — {tile_name}")
        return insight_id

    body = {
        "name": tile_name,
        "description": description,
        "saved": True,
        "favorited": False,
        "dashboards": [POSTHOG_PACK_DASHBOARD_ID],
        "query": _pack_completion_insight_query(program_key),
    }
    create = Request(
        base,
        data=json.dumps(body).encode("utf-8"),
        method="POST",
        headers=_posthog_headers(),
    )
    created = json.loads(_posthog_open(create).read().decode("utf-8"))
    print(f"posthog: created pack tile — {tile_name} (id={created.get('id')})")
    return created.get("id")


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("pack", help="Lesson Pack .zip or unzipped folder")
    ap.add_argument("--dry-run", action="store_true", help="build + review only, no DB/storage writes")
    ap.add_argument("--publish", action="store_true", help="set production_ready = true (default false)")
    args = ap.parse_args()

    if not args.dry_run and (not URL or not KEY):
        sys.exit("ERROR: set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY env vars (or use --dry-run).")

    # Resolve pack dir (extract zip if needed)
    tmp = None
    if os.path.isdir(args.pack):
        pack_dir = args.pack
    else:
        tmp = tempfile.mkdtemp(prefix="relentless_pack_")
        with zipfile.ZipFile(args.pack) as z:
            z.extractall(tmp)
        pack_dir = tmp

    with open(os.path.join(pack_dir, "manifest.json"), encoding="utf-8") as f:
        m = json.load(f)
    if m.get("schema_version") != "2.0":
        sys.exit(f"ERROR: expected schema_version 2.0, got {m.get('schema_version')!r}")

    coach, program = m["coach"], m["program"]
    ck, pk = coach["coach_key"], program["program_key"]
    warnings = []

    print(f"\nPack: coach={ck}  program={pk}  lessons={len(program['lessons'])}"
          f"  {'(DRY RUN)' if args.dry_run else ''}\n")

    # --- Build + schema-validate every lesson BEFORE any DB write ---
    built_blocks = {}
    for lesson in program["lessons"]:
        seq = lesson["sequence"]
        print(f"  building lesson {seq}...", flush=True)
        out_blocks = []
        for b in lesson["blocks"]:
            if b["type"] == "voiceover":
                out_blocks.append(build_voiceover(b, pack_dir, args.dry_run, warnings))
            elif b["type"] in PASSTHROUGH_TYPES:
                # Already schema-shaped; strip ambient_audio (no ambient in these
                # lessons), drop any "" the portal left on an optional field
                # (see drop_empty_optional_strings), and normalize breathing
                # (visual_cues / mid_overlays).
                out_blocks.append(
                    normalize_breathing(drop_empty_optional_strings(strip_ambient(b)))
                )
            else:
                raise ValueError(f"lesson {seq}: unknown block type {b['type']!r}")
        validate_lesson(seq, out_blocks, warnings)
        built_blocks[seq] = out_blocks
    validate_blocks_with_schema(
        [{"sequence": s, "content_blocks": {"blocks": bl}} for s, bl in built_blocks.items()]
    )

    # --- Coach profile: live portal profile wins over the pack's snapshot ---
    cf = coachform_profile(ck, warnings)
    print("coach profile: merged from Coach Form portal" if cf
          else "coach profile: pack manifest snapshot (portal not configured / no match)")

    # --- Upload coach photo + program cover ---
    def upload_image(rel):
        if not rel:
            return
        local = os.path.join(pack_dir, *rel.split("/"))
        if os.path.exists(local) and not args.dry_run:
            with open(local, "rb") as fh:
                storage_upload(IMAGE_BUCKET, rel, fh.read(), content_type_for(rel))

    photo_rel = coach.get("photo") or (f"coach/{ck}.png" if cf and cf.get("photo_path") else None)
    portal_photo = None
    if cf and cf.get("photo_path") and not args.dry_run:
        portal_photo = coachform_photo_bytes(cf["photo_path"])
    if portal_photo and photo_rel:
        storage_upload(IMAGE_BUCKET, photo_rel, portal_photo, content_type_for(photo_rel))
    else:
        upload_image(coach.get("photo"))

    # --- Portal intro video: copy to app storage if present ---
    # The video is stored as-is in the app bucket under coach/<coach_key>_intro.<ext>.
    # intro_video_approved stays false (default) — admin must set it manually.
    # Note: the portal column is named "video_path" (not "intro_video_path").
    portal_video_rel = None
    if cf and cf.get("video_path") and not args.dry_run:
        portal_video_path = cf["video_path"]
        # Derive extension from the portal path (e.g. .mp4); default to .mp4.
        ext = portal_video_path.rsplit(".", 1)[-1] if "." in portal_video_path else "mp4"
        portal_video_rel = f"coach/{ck}_intro.{ext}"
        try:
            req = Request(
                f"{COACHFORM_URL}/storage/v1/object/{COACHFORM_ASSETS_BUCKET}/{portal_video_path}",
                headers=_coachform_headers(),
            )
            video_bytes = _open(req, timeout=300).read()
            storage_upload(IMAGE_BUCKET, portal_video_rel, video_bytes, f"video/{ext}")
            print(f"  intro video uploaded -> {portal_video_rel}")
        except Exception as e:
            warnings.append(f"intro video upload failed for {ck!r}: {e}")
            portal_video_rel = None
    # Coach Portal 2026-07-01: program.cover_image was removed from the manifest
    # (the coach photo represents the program). Nothing to upload here anymore.

    # --- Upsert coach (by coach_key) -> coach_id ---
    def _trimmed(v):
        return v.strip() if isinstance(v, str) and v.strip() else None

    def pick(portal_field, manifest_value):
        return (_trimmed(cf.get(portal_field)) if cf else None) or manifest_value

    coach_row = {
        "coach_key": ck,
        "name": pick("display_name", coach["display_name"]),
        "credentials": pick("credentials", coach.get("credentials")),
        # NOTE: "bio" (curated 1-2 line short intro) is intentionally NOT auto-set here.
        # The portal "bio" column holds the coach's own long description, which goes to
        # long_bio (About Me section). After loading, manually write a curated short bio
        # into the `bio` column via SQL. Omitting it from coach_row means re-loading a
        # pack never overwrites an already-curated bio.
        "offer_label": _short_offer_label(
            pick("offer_label", coach.get("offer", {}).get("label")),
            warnings,
            ck,
        ),
        "external_url": pick("offer_url", coach.get("offer", {}).get("url")),
        "avatar_url": photo_rel,
    }
    if portal_video_rel:
        # Only write the path; approval stays false until admin review.
        coach_row["intro_video_path"] = portal_video_rel
    # Portal "bio" IS the coach's long description → long_bio (the "About Me" collapsible).
    # Use pack manifest as fallback so offline/dry-run loads still populate it.
    long_bio_val = pick("bio", coach.get("bio"))
    if long_bio_val:
        coach_row["long_bio"] = long_bio_val
    # Portal packs still say "General" for a sport-agnostic program. The app shows "All Sports".
    def sport_label(value):
        if isinstance(value, str) and value.strip().lower() == "general":
            return "All Sports"
        return value

    coach_sport = sport_label(pick("sport", program.get("sport")))
    if coach_sport:
        coach_row["sport"] = coach_sport
    if cf:
        coach_row["coachform_id"] = cf["id"]
    if args.dry_run:
        coach_id = "<dry-run-coach-id>"
    else:
        # Rename-safe convergence: coach_key derives from the display name, so a
        # portal rename changes it. If a coach row already carries this portal
        # id, update THAT row (its coach_key moves to the new slug) instead of
        # forking a second coach.
        existing = rest_get(f"coaches?coachform_id=eq.{cf['id']}&select=id") if cf else []
        if existing:
            coach_row["id"] = existing[0]["id"]
            coach_id = rest_upsert("coaches", [coach_row], on_conflict="id")[0]["id"]
        else:
            coach_id = rest_upsert("coaches", [coach_row], on_conflict="coach_key")[0]["id"]
    print(f"coach_id = {coach_id}")

    # --- PostHog: ensure per-coach CTA tile on Relentless V1 (full name) ---
    coach_full_name = (coach_row.get("name") or "").strip() or ck
    if args.dry_run:
        print(f"posthog: would ensure CTA tile — {coach_cta_tile_name(coach_full_name)}")
    else:
        try:
            ensure_posthog_coach_cta_tile(ck, coach_full_name, warnings)
        except Exception as e:
            warnings.append(f"PostHog CTA tile failed for {coach_full_name!r}: {e}")

    # --- PostHog: ensure per-pack completion tile on Lesson Pack Info dashboard ---
    pack_title = (program.get("title") or pk).strip() or pk
    if args.dry_run:
        print(f"posthog: would ensure pack tile — {pack_tile_name(pack_title, coach_full_name)}")
    else:
        try:
            ensure_posthog_pack_tile(ck, pk, pack_title, coach_full_name, warnings)
        except Exception as e:
            warnings.append(f"PostHog pack tile failed for {pack_title!r}: {e}")

    # --- Upsert program (by coach_id + program_key) -> program_id ---
    # cover_image is intentionally NOT written: the Coach Portal no longer emits
    # it, and omitting the key leaves any existing DB value untouched on re-load.
    # The app uses coach.avatar_url wherever a program image is shown.
    program_row = {
        "coach_id": coach_id,
        "program_key": pk,
        "title": program["title"],
        "description": program.get("description"),
        "sport": sport_label(program.get("sport")),
        "level": program.get("level"),
        "published": True,
        "production_ready": bool(args.publish),
    }
    if args.dry_run:
        program_id = "<dry-run-program-id>"
    else:
        program_id = rest_upsert("programs", [program_row], on_conflict="coach_id,program_key")[0]["id"]
    print(f"program_id = {program_id}\n")

    review = {"coach_id": coach_id, "program_id": program_id, "lessons": []}

    # --- Lessons ---
    for lesson in program["lessons"]:
        seq = lesson["sequence"]
        out_blocks = built_blocks[seq]
        duration = estimate_duration(out_blocks)
        content_blocks = {"blocks": out_blocks}
        lesson_id = str(uuid.uuid5(UUID_NS, f"{ck}:{pk}:{seq}"))

        lesson_row = {
            "id": lesson_id,
            "coach_id": coach_id,
            "program_id": program_id,
            "title": lesson["title"],
            # Optional pre-lesson blurb (lessons.description). NULL = the app
            # hides the description block, so older packs load unchanged.
            "description": lesson.get("description"),
            "duration_seconds": duration,
            "lesson_type": "standard",
            "sequence": seq,
            "sort_order": seq,
            "published": True,
            "production_ready": bool(args.publish),
            "content_blocks": content_blocks,
        }

        if not args.dry_run:
            rest_upsert("lessons", [lesson_row], on_conflict="id", returning=False)
            rest_delete("lesson_categories", f"lesson_id=eq.{lesson_id}")
            cats = [{"lesson_id": lesson_id, "category": c} for c in lesson["mac_categories"]]
            if cats:
                rest_upsert("lesson_categories", cats, on_conflict="lesson_id,category", returning=False)

        print(f"  lesson {seq:>2}  {lesson['title'][:48]:<48}  {duration}s  "
              f"[{','.join(lesson['mac_categories'])}]")
        review["lessons"].append({"sequence": seq, "lesson_id": lesson_id,
                                  "title": lesson["title"], "duration_seconds": duration,
                                  "content_blocks": content_blocks})

    # --- Suggestions + review artifact ---
    if m.get("exercise_suggestions"):
        review["exercise_suggestions"] = m["exercise_suggestions"]
        print("\nEXERCISE SUGGESTIONS (review, not loaded):")
        for s in m["exercise_suggestions"]:
            print("  - " + s)

    out_path = os.path.join(os.getcwd(), f"loader_review_{ck}_{pk}.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(review, f, ensure_ascii=False, indent=2)
    print(f"\nReview written: {out_path}")

    if warnings:
        print(f"\n  {len(warnings)} WARNING(S):")
        for w in warnings:
            print("   - " + w)

    print("\nDONE." + ("" if args.publish else
          "  Lessons loaded as production_ready=false — review on a dev account, "
          "then flip production_ready to true to launch."))
    if tmp:
        import shutil
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
