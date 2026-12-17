"""Generate the Zoe Road mock-lesson migration.

Reads marketing/coach-journey-mockup/algorithm-v1-engine.js (the ROWS sheet,
via its module.exports) and writes
supabase/migrations/20261217090100_zoe_road_mock_lessons.sql.

Re-runnable. Same sheet + same audio path always produce the same SQL.
Does not talk to Supabase and does not read secrets.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import uuid

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENGINE = os.path.join(REPO, "marketing", "coach-journey-mockup", "algorithm-v1-engine.js")
OUT = os.path.join(
    REPO, "supabase", "migrations", "20261217090100_zoe_road_mock_lessons.sql"
)
AUDIO_OBJECT = "mock/zoe-road/mock_voiceover_3s.mp3"
AUDIO_LOCAL = os.path.join(REPO, "scripts", "zoe_road_mock", "mock_voiceover_3s.mp3")
TOTAL_AUDIO_SECONDS = 3.0
BLOCK_TAG = "zoe_mock_blocks"

# Loader lesson ids: uuid5(uuid5(NAMESPACE_URL, "relentless.app/lessons"),
# "{coach_key}:{program_key}:{sequence}"). Program ids are NOT derived by the
# loader (it upserts on coach_id + program_key). This file uses the fallback
# uuid5(NAMESPACE_URL, "relentless.app/programs/zoe-frank:zoe-road").
LESSON_NS = uuid.uuid5(uuid.NAMESPACE_URL, "relentless.app/lessons")
PROGRAM_ID = str(
    uuid.uuid5(uuid.NAMESPACE_URL, "relentless.app/programs/zoe-frank:zoe-road")
)
# Lesson 1 of the loaded Race Day Ready pack. Guards the uuid5 scheme above.
KNOWN_LESSON_ID = "a08988b8-b34f-5931-a52c-f45d41631f3c"

CATEGORIES = ("mindfulness", "acceptance", "commitment")

NODE_EXTRACT = r"""
const api = require(process.argv[1]);
if (!api || !api.LESSON) {
  console.error("engine did not export LESSON");
  process.exit(1);
}
const rows = Object.values(api.LESSON).map((l) => ({
  n: l.n,
  title: l.t,
  subject: l.s,
}));
rows.sort((a, b) => a.n - b.n);
process.stdout.write(JSON.stringify(rows));
"""


def sql_str(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def lesson_id(n: int) -> str:
    return str(uuid.uuid5(LESSON_NS, f"zoe-frank:zoe-road:{n}"))


def load_rows() -> list[dict]:
    if not os.path.isfile(ENGINE):
        sys.exit(f"missing lesson sheet: {ENGINE}")
    result = subprocess.run(
        ["node", "-e", NODE_EXTRACT, ENGINE],
        capture_output=True,
        text=True,
        encoding="utf-8",
    )
    if result.returncode != 0:
        sys.exit("failed to read the lesson sheet via node:\n" + (result.stderr or "").strip())
    try:
        rows = json.loads(result.stdout)
    except json.JSONDecodeError as exc:
        sys.exit(f"lesson sheet JSON was not parseable: {exc}")
    if not isinstance(rows, list) or len(rows) != 100:
        sys.exit(f"expected 100 lessons, got {len(rows) if isinstance(rows, list) else type(rows).__name__}")
    numbers = [r.get("n") for r in rows]
    if numbers != list(range(1, 101)):
        sys.exit(f"lesson numbers are not 1..100: {numbers}")
    for row in rows:
        title = row.get("title")
        subject = row.get("subject")
        if not isinstance(title, str) or title == "":
            sys.exit(f"lesson {row.get('n')} has an empty title")
        if not isinstance(subject, str) or subject == "":
            sys.exit(f"lesson {row.get('n')} has an empty subject")
        if BLOCK_TAG in title or BLOCK_TAG in subject or "$" in title or "$" in subject:
            sys.exit(f"lesson {row['n']} title/subject cannot be dollar-quoted safely")
    return rows


def assert_loader_uuid_scheme() -> None:
    got = str(uuid.uuid5(LESSON_NS, "zoe-frank:race-day-ready:1"))
    if got != KNOWN_LESSON_ID:
        sys.exit(
            "lesson uuid5 does not match loader_review_zoe-frank_race-day-ready.json "
            f"(got {got})"
        )


def assert_audio_duration() -> None:
    """Keep total_audio_seconds pinned at 3.0. Fail if the local file drifted."""
    if not os.path.isfile(AUDIO_LOCAL):
        print("warning: mock audio file is not present; SQL still uses 3.0s", file=sys.stderr)
        return
    probe = subprocess.run(
        [
            "ffprobe", "-v", "error",
            "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1",
            AUDIO_LOCAL,
        ],
        capture_output=True,
        text=True,
    )
    if probe.returncode != 0:
        sys.exit("ffprobe could not read the mock audio duration")
    try:
        duration = float(probe.stdout.strip())
    except ValueError:
        sys.exit("ffprobe returned a non-numeric duration")
    if abs(duration - TOTAL_AUDIO_SECONDS) > 0.05:
        sys.exit(
            f"mock audio duration is {duration:.3f}s; expected {TOTAL_AUDIO_SECONDS:.1f}s. "
            "Regenerate the file before writing SQL."
        )


def content_blocks(n: int, title: str) -> dict:
    opening = f"[Mock] Voiceover for lesson {n}: {title}"
    return {
        "blocks": [
            {
                "type": "voiceover",
                "audio_files": [AUDIO_OBJECT],
                "total_audio_seconds": TOTAL_AUDIO_SECONDS,
                "timed_text": [{"start_s": 0.0, "text": opening}],
            },
            {
                "type": "tap_through_text",
                "paragraphs": [
                    f"[Mock] The exercise for {title} goes here.",
                    "[Mock] Tap to continue.",
                ],
            },
            {
                "type": "voiceover",
                "audio_files": [AUDIO_OBJECT],
                "total_audio_seconds": TOTAL_AUDIO_SECONDS,
                "timed_text": [{"start_s": 0.0, "text": "[Mock] Closing voiceover."}],
            },
            {
                "type": "journal_prompt",
                "prompt": (
                    "[Mock] Type anything to test answer saving. "
                    "It shows on the Road after you finish."
                ),
            },
        ]
    }


def jsonb_literal(payload: dict) -> str:
    body = json.dumps(payload, ensure_ascii=False, indent=2)
    if f"${BLOCK_TAG}$" in body:
        sys.exit("content_blocks JSON collided with the SQL dollar-quote tag")
    return f"${BLOCK_TAG}$\n{body}\n${BLOCK_TAG}$::jsonb"


def render(rows: list[dict]) -> str:
    coach = "(select id from public.coaches where coach_key = 'zoe-frank')"
    preview = (
        "(select u.id from auth.users u "
        "where lower(u.email) = 'rkumar875675@gmail.com')"
    )
    lesson_values = []
    category_values = []
    for row in rows:
        n = row["n"]
        lid = lesson_id(n)
        blocks = jsonb_literal(content_blocks(n, row["title"]))
        lesson_values.append(
            "  (\n"
            f"    {sql_str(lid)},\n"
            f"    {coach},\n"
            f"    {sql_str(PROGRAM_ID)},\n"
            f"    {n},\n"
            f"    {n},\n"
            f"    {sql_str(row['title'])},\n"
            f"    '[Mock] ' || {sql_str(row['subject'])},\n"
            "    180,\n"
            "    'standard',\n"
            "    true,\n"
            "    false,\n"
            f"    {blocks}\n"
            "  )"
        )
        for category in CATEGORIES:
            category_values.append(f"  ({sql_str(lid)}, {sql_str(category)})")

    lessons_sql = ",\n".join(lesson_values)
    categories_sql = ",\n".join(category_values)
    return f"""-- Mock Zoe Road lessons for internal testing.
-- Visible only to the tester in programs.preview_user_id. The program is
-- unpublished and not production_ready, so it does not appear in any Library.
-- Lesson ids are the loader's uuid5 for zoe-frank:zoe-road:{{n}}. Loading the
-- real lessons later overwrites these rows in place (same id).
-- Generated by scripts/zoe_road_mock_lessons.py. Do not edit by hand.
--
-- Program id: the loader does not derive program ids (it upserts on
-- coach_id + program_key and keeps the database id). This migration uses
-- uuid5(uuid.NAMESPACE_URL, 'relentless.app/programs/zoe-frank:zoe-road')
-- = {PROGRAM_ID}.
-- Lesson ids: uuid5(uuid5(uuid.NAMESPACE_URL, 'relentless.app/lessons'),
-- 'zoe-frank:zoe-road:{{n}}'), the same scheme as scripts/03_loader.py.
-- Voiceover audio is the storage path {AUDIO_OBJECT} in bucket lesson-audio
-- (not a URL). total_audio_seconds is 3.0.

begin;

insert into public.programs (
  id, coach_id, program_key, title, description,
  published, production_ready, preview_user_id
)
values (
  {sql_str(PROGRAM_ID)},
  {coach},
  'zoe-road',
  'Zoe Road (mock)',
  '[Mock] Zoe Road lessons for internal testing',
  false,
  false,
  {preview}
)
on conflict (id) do update set
  coach_id = excluded.coach_id,
  program_key = excluded.program_key,
  title = excluded.title,
  description = excluded.description,
  published = excluded.published,
  production_ready = excluded.production_ready,
  preview_user_id = excluded.preview_user_id;

insert into public.lessons (
  id, coach_id, program_id, sequence, sort_order, title, description,
  duration_seconds, lesson_type, published, production_ready, content_blocks
)
values
{lessons_sql}
on conflict (id) do update set
  coach_id = excluded.coach_id,
  program_id = excluded.program_id,
  sequence = excluded.sequence,
  sort_order = excluded.sort_order,
  title = excluded.title,
  description = excluded.description,
  duration_seconds = excluded.duration_seconds,
  lesson_type = excluded.lesson_type,
  published = excluded.published,
  production_ready = excluded.production_ready,
  content_blocks = excluded.content_blocks;

insert into public.lesson_categories (lesson_id, category)
values
{categories_sql}
on conflict (lesson_id, category) do nothing;

commit;
"""


def main() -> None:
    assert_loader_uuid_scheme()
    assert_audio_duration()
    rows = load_rows()
    sql = render(rows)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(sql)
    print(f"lessons={len(rows)}")
    print(f"program_id={PROGRAM_ID}")
    print(f"audio={AUDIO_OBJECT}")
    print(f"audio_seconds={TOTAL_AUDIO_SECONDS}")
    print(f"wrote={OUT}")


if __name__ == "__main__":
    main()
