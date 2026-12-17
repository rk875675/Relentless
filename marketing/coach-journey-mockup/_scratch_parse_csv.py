import csv
import io
from collections import Counter
from pathlib import Path

raw = Path(
    r"C:\Users\rkuma\.cursor\projects\c-Users-rkuma-Relentless\agent-tools\6f5b9d07-8822-421c-89c1-8c1a28140858.txt"
).read_text(encoding="utf-8")
lines = raw.splitlines()

start = None
for i, line in enumerate(lines):
    if line.startswith("1,Performance Profile"):
        start = i
        break

print("start", start)
out = [
    "# Coach sheet extract (Sheet1 only)\n\n",
    'Source: "Lesson Structure for Zoe" spreadsheet (public CSV export)\n\n',
    "## Terms KEY\n\n",
    "- Subject: topic tag — helps determine WHO to give the lesson to\n",
    "- Timing: pre-race = within a week of the race; post-race = within 3 days after; N/A = anytime\n",
    "- Format: education = long VO + short exercise; practice = short skippable VO + long exercise\n",
    "- Required Lesson: another lesson required before this one?\n",
    "- Sheet note: none of this has to be exact or finalized\n",
    "- File contains only one worksheet (Sheet1). Top rows are glossary + examples; lessons 1–100 follow.\n\n",
    "| # | Title | Subject | Timing | Format | Required |\n",
    "|---|---|---|---|---|---|\n",
]

reader = csv.reader(io.StringIO("\n".join(lines[start:])))
count = 0
subs = Counter()
reqs = []
for row in reader:
    if not row or not row[0].isdigit():
        continue
    padded = row + [""] * 7
    num, title, desc, subj, timing, fmt, req = padded[:7]
    safe = title.replace("|", "/")
    out.append(
        f"| {num} | {safe} | {subj} | {timing or '—'} | {fmt or '—'} | {req or '—'} |\n"
    )
    subs[subj] += 1
    count += 1
    if req and req not in ("None", "NA", "—", ""):
        reqs.append((num, title, req))

print("lessons", count)
print(dict(subs))
print("reqs", reqs)

path = Path(
    r"c:\Users\rkuma\Relentless\marketing\coach-journey-mockup\_scratch_coach_sheet_extract.md"
)
path.write_text("".join(out), encoding="utf-8")
print("wrote", path.stat().st_size)
