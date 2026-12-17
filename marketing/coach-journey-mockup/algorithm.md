# Zoe Road — personalization algorithm (v0 plan)

**Status:** PLAN ONLY. No app/DB code.  
**v1 (Dec 10, use this):** [`algorithm-v1.html`](./algorithm-v1.html) + `algorithm-v1-engine.js` — questions, rules, worked examples, try-it simulator, open items for Zoe. Supersedes the draft below.  
**Visual (use this):** [`algorithm-workflow.html`](./algorithm-workflow.html) — tabs for How it works / Questions / What we need from Zoe.  
**Planners:** [Astra Max](1cca0c9d-7e97-4cb1-8fb4-be3ceeb00db9) · [Fable Max](11b8092d-4d79-471d-aeec-63ea81a682e5) · [Opus collision](c6305249-be15-46b1-a846-f23cb109f60a) · [Fable plain-language](e9f5d8d0-93d7-429a-a61b-3cfe18bc5b6b)

---

## 1. Confirmed

### Product shape
- One lane (distance), one coach (Zoe). Dated path to meets.
- One assignment per day.
- Meets before paywall, **skippable** → no-meet / off-season road.
- **Miss → road slides.** **Meets stay pinned.**
- Personalization at launch = rules only: **needs**, **training days**, **post-race answers**, **“did this tool help.”** No AI on journal text.
- Recall = play back their words (cue word, race-morning note); does not by itself change the schedule.

### Intro curriculum (Rahul, Dec 5)
- We are **not** reusing Race Day Ready’s **14** lessons as Unit 1. Those scripts call back to “yesterday’s / last day’s lesson,” which breaks when every athlete’s previous day is different.
- Day 1 = **Performance Profile** (#1 on the new coach sheet). The road runs on that sheet.

### Coach sheet (draft inventory)
- ~100 lessons. Columns: Subject, Timing, Format, Required Lesson.
- Known Required: Night Before ← Pre-Race Plan; Race Morning ← Pre-Race Plan; Topic Rating ← “Complete Subject Lessons”; End of Season ← “End of Season/Post Completion.”
- Most Timing/Required cells still blank. Sheet says not finalized.

---

## 2. Proposed algorithm — Slots, Queue, Gates

1. **Calendar** from today through day after last meet (no-meet length still open).
2. **Slots** stamp race days, weekly days, then open days.
3. **Queue** = Subject lessons. Struggles the athlete picked push matching Subjects to the front (needs Zoe’s map).
4. **Fill** open days from the queue when **Gates** (Required) are open.
5. **Miss** → queue slides; race pins stay.
6. **Feedback** (proposal): post-race moves one Subject forward; “helped” allows a Practice repeat. Neither moves a meet or waives Required.

Details and Maya example: see the HTML **How it works** tab.

---

## 3. Human Input Needed (explained)

Full two-sentence asks live in the HTML **Questions to answer** tab. Short index:

| # | Topic | What it actually means |
|---|---|---|
| 1 | **Need → Subject map** | Athlete picks struggles in runner words. Sheet groups lessons by Subject. Zoe must say which Subject each struggle opens. Without this, struggle picks change nothing. |
| 2 | **Missed Required vs pin** | Options **A** promote+double-up · **B** keep race cards locked · **C** Required replaces that day’s pin. See HTML for the Wed/Fri/Sat example. |
| 3 | **Slide into race week** | Miss backlog wants the same days as pinned race lessons. Park after / drop optional / double-up / rebuild button? |
| 4 | **No-meet road length** | Skip meets → no end date. How many weeks, what lessons, what ends it (also off-season after last meet). |
| 5 | Weekly Core weekdays | Which days get Set Your Week / Key Workout / End of Week; race weeks too? |
| 6 | Topic Rating cadence | After each Subject or once; what “Complete Subject Lessons” means. |
| 7 | Championship mark | Label only vs different lessons. |
| 8 | Post-race / “helped” limits | Exactly what those answers may change. |
| 9 | Blank Timing | Anytime vs not filled; race-tied titles that are blank. |
| 10 | Close / overlapping meets | Which lesson wins a shared day; one Plan or two. |

Exact Zoe checklist: HTML **What we need from Zoe** tab.

---

## 4. Files

| File | Role |
|---|---|
| `algorithm-workflow.html` | Primary visual — use the tabs |
| `algorithm.md` | This short index |
| `_scratch_*` | Sheet / chat / planner extracts |
