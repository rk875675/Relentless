# Scratch extract: personalization inputs (Zoe's Road)

Extract only. No algorithm. No new product decisions.

**Which chat:** the mockup feedback chat is [Zoe road mockups](96bd3fbd-f6b3-4575-83ac-2fe4f888f61d) (Dec 5, 2026, ~8:10pm). The user said that chat is mockup visuals only and that the algo is a different chat. The user did not paste the product brief inline. They pointed at `marketing/zoe-road-handoff/CURSOR_PROMPT.md` as the full brief (original notes, later edits, and "decisions so far").

**Not the mockup chat:** [ICM worth-it plan](be059ea0-60b4-42ff-80e9-b5dfc3ad15a9) (Dec 5, ~7:03pm) is about agent-context layout and MCP config. No onboarding, meets, or road rules.

**Status caveat (do not upgrade this):** `zoe-road-scoping-plan.md` opens with "Status: DRAFT. Nothing here is decided." Section 8 says the round 1–3 items are Rahul decisions for Trenton to confirm. `CURSOR_PROMPT.md` §4 collects those same items as "Decisions, collected." `zoe-call-notes.md` is the vision for the deck ("The words below are the plan"), not a spec. `index.html` is an older rough mockup. `CURSOR_PROMPT.md` §7 is labeled "opinions, not requirements."

Sources used:
- Parent chat `96bd3fbd-f6b3-4575-83ac-2fe4f888f61d`
- `marketing/zoe-road-handoff/CURSOR_PROMPT.md` (the brief that chat says to use)
- `marketing/coach-journey-mockup/zoe-road-scoping-plan.md`
- `marketing/coach-journey-mockup/zoe-call-notes.md`
- `marketing/coach-journey-mockup/index.html`

---

## 1. Confirmed personalization inputs / questions

Recorded as decided (scoping-plan rounds + `CURSOR_PROMPT.md` §4). Still flagged in the plan for Trenton to confirm.

**The four rules-engine inputs** (scoping plan, round 2; repeated in the handoff brief):

- **Needs**, picked in onboarding.
- **Training days.**
- **Post-race answers.**
- **"Did this tool help"** in-lesson feedback.
- **No periodic check-ins.**
- **No journal-text analysis at launch.** Rules on structured answers only. The PRD line "There is no AI journal" stays. (An earlier meeting note said "Build algo based on what they say in journaling." The later recorded decision narrows launch to rules-only.)
- All other info: onboarding + a questionnaire (**placement TBD**) + in-lesson feedback, plus **maybe** an optional "personalize" settings area (the "maybe" is not locked).

**Also recorded as collected before / during the road:**

- **Sport / lane.** One lane: long distance and cross country. Round 2: **all distance** counts (track distance, cross country, and road meets). Race type is a useful optional tag. Built for high school / college / young runners; anyone who runs distance can be on it.
- **What you run, with event subtracks** (user edit in `CURSOR_PROMPT.md` §1, verbatim): not cross-country only. Three main long-distance groups — cross, track, marathon / competitive super-long — plus a casual/fun group whose name should not sound insulting. Each opens into subtracks for the exact event. Wording from a previous attempt is marked "if useful," not locked: Cross country (5K, 6K, 8K, 10K); Track distance (800, 1500, 1600, steeple, 3000, 3200, 5000, 10,000); Marathon and beyond (half, marathon, ultra, trail); "For the love of it" (run club, fitness, a first 5K, coming back).
- **Existing "Track & Field" users** (no event): one-time "what do you run?" prompt. Stated as a consequence in the pasted plan summary inside `CURSOR_PROMPT.md` §3.
- **Meets for the season**, asked **in onboarding before the paywall**, **skippable**. Meeting notes also say get races/meets before the adventure, plus **strengths and weaknesses**.
- **Recall of the athlete's own earlier answers** (decided yes): cue word, race-morning note. Needs per-step answer storage.
- **Zoe introductory lesson** like Grant's (meeting notes).
- Onboarding intent (meeting notes, not a question list): only questions that do not make them leave; they should feel like they personalize the program; then show the personalized program ("aha / feeling understood").

**Answers the existing 14 lessons already collect** (scoping plan Appendix A; "richest" called out as 1, 4, 7, 9, 12). These are content facts, not a decision that onboarding re-asks them. Draft table 4.2 says several should be asked in-lesson, not in onboarding:

| Lesson | What it collects |
|---|---|
| 1 Nerves Aren't the Enemy | When nerves hit; physiological sigh |
| 2 From Fear to Fuel | Nervous thought → new phrase |
| 3 Remembering Your Why | Values, a why sentence |
| 4–5 Pre-race routine | 5 slots, night before → on the line; non-negotiables |
| 6 Know Your Goals | Outcome / performance / process |
| 7 Build Your Roadmap | 3 goals for this race |
| 8 Post-Race Reflection | Went well / hard / next focus |
| 9 Cue Words That Work | Word + when + action |
| 10 See It Before You Run It | 4 scenes including a hard moment (uses the lesson 9 cue word) |
| 11 Setting Your Own Expectations | Control taps, pressure dump |
| 12 When It Gets Hard | Hard moment → physical + self-talk |
| 13 Your Personal Toolkit | What's working, what to keep practicing |
| 14 Reflect & What's Next | Note to read before the next race. Audio pitches 1:1 coaching |

**Draft data table (scoping plan §4.2). Marked draft, not a locked question list:**

| Data point | Onboarding? | In-app? |
|---|---|---|
| Lane / event group (XC, 1600, 3200, 5k/10k…) | Yes (the gate) | Edit in profile |
| Level (HS / college / adult / club) | "Probably yes" (1 tap) | — |
| Meets (date + name, mark the championship) | Called "the big question" | "Add a meet" anytime, plus a nudge on Home |
| Weekly training pattern (hard workout days, long run day) | "Maybe" (day chips) | Or after Unit 1 |
| Biggest struggle / needs (pick 1–3) | Yes (current `mac-question` already asks a version) | "Re-check monthly?" is posed, but round 2 says no periodic check-ins |
| Strengths | Optional | — |
| Recent race result / PR / goal time | Optional | Lesson 7 collects goals |
| When nerves hit | No | Lesson 1 |
| Their routine | No | Lesson 4 |
| Cue word | No | Lesson 9 |
| Hard-moment plan | No | Lesson 12 |
| Post-race result + how it felt | No | Lesson 8 pattern, after each meet |
| Age (under 13 / 13–17 / 18+) | "Needs a decision" | — |

**Draft "Need" values** (scoping plan §2.1, "Zoe should rewrite these"): pre-race anxiety, negative self-talk mid-race, giving up when it hurts, going out too fast/pacing panic, comparison to teammates, low confidence, perfectionism, outside pressure (parents/coach), bouncing back from a bad race, motivation/burnout, injury/return, team/coach relationship.

**Live app onboarding order today** (`CURSOR_PROMPT.md` §5, for contrast, not the pivot): welcome → onboarding-intake → unlocked-potential → mac-teaser → mac-question → we-can-train → lesson-structure → grant-intro → onboarding-trophy → tutorial → sport-selection → Superwall paywall → signup. Sport is free-text display. One `competition_date`. Intake answers stay on device. Journal is one `body` blob (no per-question storage).

---

## 2. Confirmed program-change effects

From call notes, scoping plan §0 and §3.1 ("already agreed"), and `CURSOR_PROMPT.md` §4.

**Shape**

- One coach (Zoe) on the distance lane. Her road is the app. The road **replaces the app for everyone** (what happens to non-distance subscribers and other coaches is still open).
- Unit 1 = existing **14** Race Day Ready lessons, about **two weeks**. New work starts after "what's next." It expands this program. It is not a second track.
- **100 new lessons** on top of the 14 (**114 total**) is the round-1 decision. Section 5.1 of the scoping plan still writes "Open question: 100 new, or 100 total?" The handoff brief's collected decisions say 100 new.
- After Unit 1: the same tools come back as **practice** on real training.
- **Each day is either a lesson or a practice.** The decision cell says "subject to change." Meeting notes also say "Practice and learn sessions" (Healthy Minds) and "every day isn't just a new lesson but becoming better at the current lessons."
- A lesson a day. Up close, tomorrow is one lesson. Farther out: the end and the meets they added.
- **End = their last meet.** Day count is however far that meet is. Meets in between are stops, not a separate program.
- **No meets / skip:** a road **not built around meets**, which is also the **off-season** road. What that road contains, and how long, is ask-Zoe (below).
- Dated path to meets, with a journey layer on top. **Do not hardcode "areas"** (islands or something else). Store dates + lessons + tags. "Chase areas, not days" is the meeting note; the metaphor is not fixed.
- Not a "new athlete in 30 days" promise.
- **Streak stays**, including the weekly freeze. The day's lesson or practice counts toward it.
- **Library becomes a Toolkit** of tools already unlocked on the road. Sequencer history is the unlock list.
- **Recall** inserts the athlete's own earlier words (cue word, race-morning note) into later steps. That is a content callback, not a schedule-shape change.
- Launch target: **before January**, with Unit 1 plus Zoe's first batch, because 100 lessons will not exist yet. Batch described as race-week lessons, a few weeks of practice, and off-season lessons (most users in January are in that window). Stated need-by: about mid-December. Fallback of repeating Unit 1 tools as practice "has to be agreed with Zoe."

**What a week and a meet do** (agreed description; exact offsets are not locked):

- Weekly practice on real training.
- **Before the hard workout:** cue word, and the plan for when it gets hard.
- **One mental rep** of the next race, including the hard part.
- **Goals rewritten for each race**, not set once.
- **Adding a meet** puts a **race week on that date**. Days before: her routine, her expectations, seeing the race. **Day after: post-race reflection.** Then weekly practice until the next meet.
- Scoping plan §3.2 (labeled proposal) adds: if hard-workout days are known, the pre-workout lesson lands on those days. Meet layer reserves a window (example given: T-3 to T+1) filled with `race_week` / `night_before` / `race_morning` / `post_race`. "When it overrides the base layer, and how far out it starts, are Zoe's call." Personal-layer signals "change which practice lessons get picked and how deep they go. They don't change the shape of the road."
- The four inputs "drive lesson picks" (plan's implication: "the rules engine has 4 inputs"). **No mapping** from a specific answer to a specific lesson is decided. The Maya example in §3.4 is labeled **ILLUSTRATIVE ONLY**.

**Lane / turn-away (partially decided)**

- Lock in with distance runners. Meeting notes: turn away everyone else.
- Handoff brief: everyone else is turned away; **a waitlist is an idea, not decided.**
- Scoping plan round 1: turn-away scope **undecided**, take it to Trenton.
- Pasted note, not decided: "running stuff will send to Zoey, maybe consult/Grant for general, maybe expand his program into 60 day."

---

## 3. Missed-day / update / required-lesson rules

**Missed days (decided)**

- The road **slides**. A missed lesson is still next.
- **Meets stay pinned** to their dates.
- **Collision is not decided:** when slid practice runs into a race week. Called a "round 2 question." Round 2 did not state the rule. It said get Zoe's input.

**Meet inside Unit 1 (decided)**

- **Build around the meet.** The meet matters more than finishing the intros in order.
- Handoff brief wording: a meet in the first two weeks rebuilds Unit 1 around it.
- Unit 1 lessons need **When** tags and **prerequisite / Requires** tags so reorder is safe.
- Only example given: **lesson 10 mental reps uses the lesson 9 cue word** (mental reps requires the cue word). No other prerequisite pairs are listed.
- "Does personalization ever skip Unit 1, or does everyone do all 14?" is asked in §3.3 and **not answered.**

**Behind, with a meet coming (not locked)**

- Get Zoe's input. Idea: a **"rebuild my road to my meet"** button.
- Feasible options written down, then "Recommendation to discuss: 1 + 4 at launch; 3 is free since it already exists." Not recorded as chosen.
  1. **Rebuild button** when behind and a meet is within **N days** (N not set). Re-run from today, drop lower-priority practice, keep the race week. Athlete chooses. Nothing changes silently.
  2. **Auto-rebuild.** Same logic, no button.
  3. **Double-up.** Two lessons in a day. The current app already has "Do another lesson."
  4. **Priority tag** from Zoe: `core` (never dropped) vs `optional`. Without her tags, the app would be choosing what matters.
- Stated condition: rebuild and Unit 1 reordering only work if she tags must-keep vs optional **and** which lessons depend on earlier ones.
- Sequencer is described as deterministic: rebuild from today + meets + what's done. That sentence is in the options section, not a separate signed spec.

**Other update cases still asked, not answered (§3.3)**

- Add a meet 2 days out: compress the race week, or run whatever fits?
- Two meets 4 days apart: race weeks overlap or merge? (Zoe decides content. "We decide the rule." Rule not stated.)
- Delete or move a meet: does the road rebuild silently?

**Tag dimensions proposed for her, not filled in (§2.1, "draft, for Zoe to edit")**

- When, Tool (her 12 tools), Format (`learn` / `practice` / `race` / `reflect` / `check_in`), Depth (`L1`/`L2`/`L3`), Need.
- Added after round 2: **Priority** (`core` / `optional`), **Requires** (list of tools/lessons), **Voice** (`voiced` / `text`).
- Optional extras asked about, not adopted: race type, level (HS/college/adult), duration.
- Round 1 format note: Format needs at least `learn` vs `practice`.

---

## 4. Explicit open questions (undecided)

Algo / personalization / program structure only. Business, pay, and Zoe's contract questions are in the plan and are omitted here.

**Still marked open in the latest "still open" / Trenton lists**

- **MAC:** keep, hide, or drop. It touches rings, scoring, decay, and `lesson_categories`. "Still open on your side."
- **Journey metaphor:** areas, islands, or something else. Data model must not assume one.
- **Questionnaire placement** (onboarding, after the paywall, or inside early lessons) **and the final onboarding question list.**
- **Voiced vs text** practice. "Probably both"; Zoe + Trenton decide.
- **Turn-away** of non-distance athletes, including whether a waitlist exists.
- **No-meet / off-season road:** what it is and how long. Ask Zoe. Default road length is not set.
- **How a kid enters many meets** (example in the plan: 8) without quitting. Fast entry vs "next meet only." Import from MileSplit / a team app is "not in scope unless decided."

**Asked and not answered**

- Collision rule when a slid day hits a race week.
- Which rebuild behavior ships (button, auto, double-up). N days is unset. Core vs optional tags do not exist yet.
- Full prerequisite list. Only the cue-word → mental-reps example exists. Which Unit 1 lessons move forward for an early meet is question 16b to Zoe.
- Does everyone do all 14 Unit 1 lessons, or can personalization skip some?
- What each of the four inputs is allowed to change: which practice lesson, how often a tool repeats, depth, and/or her copy. Recall of cue word and race-morning note is the one copy effect that is decided.
- Is there a visible "your road changed because…" moment?
- Race-prep start (how many days before). Day-after always reflection? Saturday meet then Tuesday meet?
- What is different about a championship / qualifier week?
- Add-meet-soon, overlapping meets, and delete/move-meet rebuild: see §3.
- Can they do tomorrow's lesson early?
- How long is a practice day? (Unit 1 lessons are about 2–4 minutes.)
- Is a day count shown (days to the next meet, lessons done, a tool level) or hidden?
- Is "season" XC only, or XC + indoor + outdoor?
- Is the Need dimension what drives personalization, or tool mastery / "areas"?
- Are five tag dimensions too many? Would When + Tool + Format be enough?
- What's missing from When and Need? Which three needs does she see most? Does L1/L2/L3 match how she progresses a skill?
- Her 3–5 real intake questions for a new athlete.
- Which tools get weekly reps vs race-only reps, and what "getting better" at a tool looks like.
- Is she OK with the app playing answers back? (Product side already said yes to recall.)
- What journal answers would change the next assignment (her rules of thumb). Red-flag answers (disordered eating, self-harm, burnout) and what the app should do. Age / consent for minors is undecided even for rules-first.
- Should the athlete see and edit "what Zoe knows about you"?
- Training-days question timing: onboarding vs after Unit 1 (table 4.2 says "maybe" / "or after Unit 1" even though training days are one of the four inputs).
- Strengths: meeting notes say collect them; table 4.2 says optional.
- Level (HS / college / adult): "probably" one tap, not locked.
- Age bands: needs a decision.
- Whether "re-check needs monthly" survives the "no periodic check-ins" decision. The check-in ban is the later explicit decision.
- Daily unit is recorded as lesson **or** practice and also "subject to change," while meeting notes say practice-and-learn. The 4pm list still asked which one.
- 100 new vs 100 total: decision table says 100 new (114 total); §5.1 still labels it an open question.
- Current onboarding: "a mix" (rebuild around lane / Zoe / meets / needs, keep what converts, check PostHog first). Which current screens stay is not listed.
- Optional "personalize" settings area: "maybe."
- Lesson 14's 1:1 pitch: she re-records or approves a cut. Not an algo rule, but it is in the last lesson's audio.
- Illustrative lesson-count splits (scoping §5.1 ~35/18/12/20, and handoff §7 40/20/16/24) are labeled illustrative or "proposal only."

---

## 5. What `index.html` actually shows

Older rough mockup. Later user edits in the handoff brief override parts of it (too cross-country, no three program bullets, keep her bio as blanks, less gradient). It does **not** show needs, training days, meet entry, missed-day, or rebuild UI.

1. **Choose your sport.** Subtitle: "One lane. The coach is already on it." Featured card: Cross country, Zoe Frank, Race Day Ready. Grid: Track & Field, Baseball, Football, Soccer, Wrestling, Golf. Continue. Caption: cross country is the lane, Zoe is the coach.
2. **Meet the coach.** Intro poster. "M.A. Sport and Performance Psychology" (handoff brief: unverified, not in her JSON). "2 weeks · 14 lessons · Cross country." Three result lines (nerves → fuel; routine before and after; clear mind on the start line). Button: Start this road.
3. **The whole course.** Sections, not day numbers: "The start line" (Nerves, fuel, your why); "The course" (Goals, the plan, cue words); "Race week" (Then the meet) ending in a flag. A "JUMP HERE?" pill.
4. **Tomorrow, up close.** One current node. Titles: Nerves Aren't the Enemy, From Fear to Fuel, Remembering Your Why (current), Building Your Pre-Race Routine, Making Your Routine Stick.

---

## 6. This chat's own messages (not extra decisions)

User, Dec 5 8:10pm: visuals only; algo is another chat; use `CURSOR_PROMPT.md`; keep decent screen ideas; Duolingo-like path in the current Relentless style; no gray explainer text; no ugly gradients; avoid a generic AI look.

Assistant plan in that chat (user's next message did **not** approve it): proposed first screens "What you run" (four lanes, Track expanded, 3200 selected), "Meet Zoe" (blanks, no program bullets), "Road near," "Road overview"; sample athlete "Maya · Track · 3200"; tabs Toolkit | Road | Profile; MAC omitted on those four. User reply (8:16pm): confused what "first four" means; "make this"; the steps should already be the ones from the Claude chat.

`CURSOR_PROMPT.md` §7 suggested a longer onboarding sequence (where it slips, when nerves hit, strengths, training week, "here's what we heard," season map reveal). The file says that section is the previous assistant's thinking and **not requirements**.
