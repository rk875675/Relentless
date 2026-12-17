# Zoe's Road: scoping plan (draft for the 4pm with Trenton)

Status: DRAFT. Nothing here is decided. Every "proposal" is a starting point to argue with, not a spec.
Sources: `zoe-call-notes.md`, Zoe's loader JSON (`loader_review_zoe-frank_race-day-ready.json`), `docs/PRD_relentless.md`, the current schema and app code.

---

## 0. TL;DR

- **The product change:** a marketplace of short intro packs becomes one lane (distance and cross country), one coach (Zoe), and one road per athlete. Her 14 lessons become Unit 1. After that comes a daily lesson that is mostly *practice* of the tools she already taught, plus race weeks dropped onto each meet the athlete adds. The road ends at their last meet.
- **Content:** most of it is already reusable. Zoe teaches 12 distinct tools, and nearly all of them can come back as practice, race-week prep, or post-race work (see Appendix A).
- **Engineering:** the lesson player, lesson catalog, journal, streaks, and paywall all stay. What's new is the **scheduler**. Today "what's next" is a single day counter that walks a pack in order. The road needs a per-athlete, date-based schedule built from meets and tags. That plus the road UI is the real build. It's moderate, not a rewrite.
- **Blockers outside engineering:** the PRD (it still describes a fixed 30-day "Coach Grant" program and says "There is no AI journal"), Zoe's deliverable spec, her pay, and what happens to non-distance users and the other coaches.

### Decided with Rahul (Nov 15, pre-call)

| Topic | Decision | What it implies |
|---|---|---|
| Road look | A **dated path to their meets** with an adventure/journey layer on top. **Don't hardcode "areas"**: it could be islands or something else | The data model must not assume a specific metaphor. Store dates + lessons + tags; the visual layer maps onto them later |
| Daily unit | Each day is **either a lesson or a practice** (subject to change) | `Format` tag needs at least `learn` vs `practice`. The sequencer picks one per day |
| Meets | Asked **in onboarding before the paywall, skippable**, with a **default road** and an **off-season option** | We need a default road length, an off-season road, and a later "add meets" flow |
| Missed days | **The road slides** (a missed lesson is still next). Meets stay pinned to their dates | Needs a collision rule for when slid practice runs into a race week (round 2 question) |
| Turn-away scope | **Undecided**: take it to Trenton | — |
| Personalization v1 | **Rules first.** Structured answers drive lesson picks; journal text isn't analyzed yet | No LLM at launch. The PRD still needs amending for an adaptive road, but the "no AI journal" rule stays intact |
| Zoe's volume | **100 new lessons** on top of the existing 14 (114 total) | About 2.5+ hours of finished voiceover if every lesson is voiced like Unit 1 |
| Recall | **Yes**: the road plays an athlete's own earlier answers back (cue word, race-morning note) | Per-step answer storage + a new "recall" step type are in scope |
| Launch | **Live before January** | About 6 weeks. 100 lessons won't be ready, so launch with Unit 1 + Zoe's first batch, and the road fills in as batches land. Launch lands in the off-season / indoor track window |

### Round 2 decisions

| Topic | Decision | What it implies |
|---|---|---|
| Behind on the road, meet coming | Get Zoe's input. Idea: a **"rebuild my road to my meet"** button | See the feasible options below |
| Meet inside Unit 1 | **Build around the meet.** The meet matters more than finishing intros in order | Unit 1 lessons need **When** tags + **prerequisite** tags (e.g. lesson 10's mental reps uses the lesson 9 cue word) so the sequencer can reorder safely |
| No meets / default road | Ask Zoe | — |
| Off-season | Same idea as "no meets": a road **not built around meets** (like a bodybuilder's or powerlifter's off-season with no shows) | One "no-meet" road mode serves both the skip case and the off-season |
| Lane | **All distance**: track distance, cross country, and road meets all count | Race type is a useful optional tag |
| Athlete | Anyone who runs distance, but **built for high school / college / young** runners | Minors are the core. Consent, safety, and age handling must be decided (7.4) |
| Practice audio | Probably both voiced and text; Zoe + Trenton decide | Format tag should mark voiced vs. text |
| Personalization levers | **Needs** (onboarding), **training days**, **post-race** answers, **"did this tool help"** in-lesson feedback. **No periodic check-ins.** All other info comes from onboarding + a questionnaire (TBD) + in-lesson feedback, plus maybe an **optional "personalize" settings area** | The rules engine has 4 inputs. Questionnaire placement is TBD |
| Existing users | **The road replaces the app for everyone** | Non-distance subscribers and other coaches' packs are affected (counts in 7.2) |

### Round 3 decisions

| Topic | Decision | What it implies |
|---|---|---|
| Questionnaire placement | TBD (Trenton) | — |
| Current onboarding | A mix: rebuild around the lane / Zoe / meets / needs, keep the parts that convert, and check PostHog funnel data first | Pull the funnel by onboarding step before redesigning |
| MAC | Undecided | It touches the rings, scoring, decay, and the `lesson_categories` tags |
| Streak | **Keep** (with the weekly freeze) | The road's daily lesson-or-practice counts toward the streak |
| Library | **Toolkit**: tools they've already unlocked on the road | The sequencer's history doubles as the unlock list; it replaces today's library/MAC browse |
| Other coaches' commitments | Unknown (Trenton) | Must be checked before removing their packs |
| Existing non-distance subscribers | Decide at 4pm | Counts in 7.2: 199 entitled; 142 of them are on Grant's 30-Day Sprint |
| Zoe's 1:1 leads | **Dropped.** We pay her to make the content; no lead funnel | The "why she'd want it" pitch is now pay only. **Lesson 14's audio pitches her 1:1 coaching**, and her coach profile has an offer link. She needs to re-record or approve cutting that segment, since we don't edit her copy ourselves |

**Feasible options for "behind schedule, meet coming"** (all cheap if the sequencer is deterministic, meaning it rebuilds from today + meets + what's done):
1. **Rebuild button** (Rahul's idea). Shows when the athlete is behind and a meet is within N days: "Rebuild my road to [meet]." It re-runs the sequencer from today, drops lower-priority practice, and keeps the race week intact. The athlete is in control, nothing changes silently, and it's easy to explain.
2. **Auto-rebuild.** Same logic, no button. It quietly drops optional days when the athlete is behind and a meet is close. Less friction, but the road changes without them choosing it.
3. **Double-up.** Let them do 2 lessons in a day to catch up (the current app already has "Do another lesson"). Keeps all the content, but relies on effort.
4. **Priority tag (enables 1 and 2).** Zoe marks each lesson `core` or `optional`, so the rebuild knows what to drop. Without this, *we* would be choosing which of her lessons matter. It needs to come from her.

Recommendation to discuss: 1 + 4 at launch (button + Zoe's priority tags); 3 is free since it already exists.

### Decisions that should come out of 4pm

1. What the road looks like: a day count, or "areas" (the Clash Royale note).
2. The daily unit: one lesson, or Learn + Practice (the Healthy Minds model).
3. Onboarding vs. in-app: which questions are asked before the paywall.
4. The tag dimensions we send to Zoe, so her outline comes back taggable.
5. Whether we actually turn away non-distance athletes, and what happens to existing users and other coaches.
6. Whether personalization is rules first (structured answers) or "algo on journaling" (LLM) from day one.

---

## 1. Where we are today (facts, not proposals)

**The app today**
- It's a multi-coach pack marketplace: Zoe, Dr. Pip, Cody, Brock, and Grant's 30-day sprint. One active pack at a time. Home shows "Day N/M".
- "Next lesson" is `get_next_lesson_data`, which reads `profiles.current_program_day` and `lessons.sequence`. It advances when the lesson is completed. It is **not** calendar-based anymore (the pace gate was removed in `20261024190000`).
- The only lesson tag is MAC (`lesson_categories`: mindfulness / acceptance / commitment).
- Sport is free-text display (`profiles.sport`, a comma-joined multi-select). Nothing routes by sport.
- One competition date (`profiles.competition_date`). Richer goal-date details stay on the device.
- Onboarding answers (the intake questions and the "struggle" pick) **never leave the device**. The only onboarding text sent to the server is Grant's "current goal" journal.
- The journal saves typed answers concatenated into one `body` blob. There's no per-question answer storage, so we can't easily say "your cue word was X" later.
- No AI anywhere on journal text.

**Zoe's pack**
- 14 lessons, about 45 minutes of scheduled time, about 23 minutes of her voiceover across 26 clips.
- Every lesson follows the same pattern: voiceover → exercise → voiceover → journal.
- No coach bio or degree in the JSON. The intro screen needs that from her.
- Lesson 10 already says "mental reps… including the hard parts". Lesson 14's "what's next" is a note to read before the next race, one thing to keep practicing, and a **1:1 coaching pitch**. Nothing in the app picks up after that. That gap is our opening.

**The PRD**
- It still describes V1 as one 30-day program, Coach Grant, track/running, a 6-lesson library, MAC scoring with daily decay, and "There is no AI journal."
- The live app has already drifted from it (multi-coach packs). This pivot needs a **PRD amendment pass** before implementation (see section 6.4).

---

## 2. Lesson tags (Question 1)

Tags are what let one shared library of lessons become a different road for every athlete. Proposal: give each lesson tags on **five dimensions**. Zoe tags her own lessons. We only define the dimensions and the allowed values.

### 2.1 Proposed dimensions (draft, for Zoe to edit)

| Dimension | What it answers | Draft values (Zoe should rewrite these) |
|---|---|---|
| **When** (timing anchor) | Where on the calendar it lands | `any_day`, `pre_hard_workout`, `pre_long_run`, `race_week` (T-7 to T-2), `night_before` (T-1), `race_morning` (T-0), `post_race` (T+1), `post_race_tough`, `post_race_great`, `taper`, `championship_week`, `off_season`, `base_phase`, `injured_or_rest` |
| **Tool** (skill) | Which tool it builds | Her 12 existing tools: breathing, reframe/self-talk, why/anchor, pre-race routine, goal types, next-race roadmap, post-race reflection, cue word, mental reps/imagery, expectations/control, hard-moment plan, toolkit review. Plus any new tools she adds |
| **Format** (lesson role) | What kind of session it is | `learn` (new concept, voiceover-heavy), `practice` (a short rep of a known tool), `race` (anchored to a meet), `reflect` (journal-led), `check_in` (quick self-rating) |
| **Depth** | How advanced it is | `L1` (introduced in Unit 1), `L2` (applied to real training), `L3` (under pressure / race-specific / refined) |
| **Need** (personalization lever) | Which athlete problem it addresses | Draft list: pre-race anxiety, negative self-talk mid-race, giving up when it hurts, going out too fast/pacing panic, comparison to teammates, low confidence, perfectionism, outside pressure (parents/coach), bouncing back from a bad race, motivation/burnout, injury/return, team/coach relationship |

Added after round 2 (needed by the rebuild and build-around-the-meet decisions):

| Dimension | What it answers | Draft values |
|---|---|---|
| **Priority** | What a rebuild may drop | `core` (never dropped), `optional` |
| **Requires** | What must come first | A list of tools/lessons (e.g. mental reps requires cue word) |
| **Voice** | Voiced or text practice | `voiced`, `text` |

Optional extra dimensions (ask whether they're worth the complexity): **race type** (XC vs. track distance vs. road), **level** (high school / college / adult), **duration** (short vs. long).

### 2.2 Questions on tags

- For Rahul: is the "Need" dimension the one that drives personalization? Or do you picture tool mastery doing it (the "areas" idea)?
- For Rahul: do we keep MAC tags at all on this lane? Today MAC drives the rings and the decay math.
- For Trenton: are five dimensions too many for Zoe to tag by hand? Would three be enough (When + Tool + Format)?
- For Zoe: what's missing from the "When" list? (Time trials? Workouts she'd treat like a race? Travel meets? Doubling events?)
- For Zoe: what's missing from the "Need" list? Which three needs does she see most in distance runners?
- For Zoe: does "Depth L1/L2/L3" match how she progresses a skill, or does she think in different steps?

---

## 3. How the road works for each athlete (Question 2, the most important one)

### 3.1 What's already agreed (from your notes and the call notes)

- Pick sport → distance/XC lane → Zoe is introduced as **their** coach. The intro shows name, degree, and the result: "nerves turn into fuel, a routine that holds before and after the race, a clear mind on the start line." One button: **start this road**.
- One lesson a day. Tomorrow is one lesson. Further out they can see the meets they added and the end.
- Unit 1 = Race Day Ready, about two weeks.
- After that: weekly practice of her tools on real training. Before the hard workout: cue word and the hard-moment plan. One mental rep of the next race. Goals rewritten for each race.
- Adding a meet puts a race week on that date. Before it: routine, expectations, seeing the race. After it: her post-race reflection. Then weekly practice resumes.
- The end is their last meet. Something for the off-season.
- Personalized as much as possible. "Chase areas, not days." Practice + Learn (Healthy Minds).

### 3.2 The road's layers (proposal)

Think of the road as three layers stacked on the calendar:

1. **Base layer, the weekly rhythm.** After Unit 1, a repeating week of practice. Each day is a lesson picked by tags: tool + depth + the athlete's needs. If we know their hard workout days, the pre-workout lesson lands on those days.
2. **Meet layer, race weeks.** Each meet the athlete adds reserves a window (for example T-3 to T+1) and fills it with `race_week` / `night_before` / `race_morning` / `post_race` lessons. When it overrides the base layer, and how far out it starts, are Zoe's call.
3. **Personal layer, adjustments.** Signals (onboarding answers, structured check-ins, post-race results, journal answers) change *which* practice lessons get picked and *how deep* they go. They don't change the shape of the road.

```
Unit 1 (14 days) ─▶ practice weeks ─▶ [race week: Meet A] ─▶ practice ─▶ [race week: Meet B] ─▶ … ─▶ [last meet = the end] ─▶ off-season?
```

### 3.3 Big open design questions for the road

**Look and feel (the Clash Royale note)**
- For Rahul: by "chase areas, not days," do you mean the path is drawn as **areas** (like arenas: "Nerves → Fuel", "Your Routine", "When It Hurts", "Race Mind") that you level up in, rather than a day count? Or areas *as well as* a dated path?
- For Rahul: does the athlete ever see a number (days to the next meet, lessons done, a tool level)? The call notes say the end is "however far that meet is." Is the day count to the meet shown or hidden?
- For Trenton: is the road a Duolingo-style vertical path, a horizontal timeline with meet flags, or an area map? The mockups in this folder (`01-choose-coach.png`, `02-pick-the-event.png`, `03-tomorrow.png`) are the starting point. Which one did Zoe react to?

**The daily unit**
- For Rahul: is every day **one** lesson, or a **Learn + Practice** pair like Healthy Minds (a short lesson plus a rep of a tool)?
- For Zoe: how long should a practice day be? Race Day Ready lessons run about 2–4 minutes.
- For Rahul: when they finish today, can they do tomorrow early? (Today's app allows it. The road might not, since the dates are tied to meets.)

**Missed days and changes**
- For Rahul: if they miss a day, does the road slide (Duolingo) or stay pinned to the calendar, with the missed lesson dropped or queued?
- For Rahul: if they add a meet 2 days out, do we compress the race week or just run whatever fits?
- For Rahul: two meets 4 days apart: do the race weeks overlap or merge? (Zoe decides the content. We decide the rule.)
- For Rahul: when they delete or move a meet, does the road rebuild silently?

**The end and after**
- For Rahul: what's the end when they add **no** meets? A default length? A prompt to add one before they can start?
- For Zoe: what is the off-season road (recovery, base phase, a goal-setting block)? Or does the road "end" and start a new season?
- For Rahul: is a "season" XC only (Aug–Nov) or XC + indoor + outdoor track for distance runners? Today is Nov 15, so most XC seasons just ended.

**What personalization actually changes**
- For Rahul: what are we allowed to change per athlete? (a) which practice lesson shows up, (b) how often each tool repeats, (c) depth, (d) Zoe's copy itself (for example "your cue word was ___"). Option (d) needs new engineering (section 6.2).
- For Rahul: does personalization ever **skip** Unit 1 lessons, or does everyone do all 14?
- For Rahul: is there a visible "your road changed because…" moment (for example "Zoe added a hard-moment rep before Saturday because you said the last mile is where you fade")? That's the trust-building moment, but it's also a promise.

### 3.4 Example (ILLUSTRATIVE ONLY: every lesson choice and offset here is a placeholder for Zoe)

> Maya, high school junior, 3200m. Hard workouts Tue/Thu, long run Sun. Meets Mar 14, Apr 4, and a state qualifier May 16. Biggest struggle: "I fall apart in lap 6."
> - Days 1–14: Unit 1.
> - Practice weeks: Tue = cue word + hard-moment rep before the workout. Thu = mental rep of lap 6. Sun = breathing / why. Other days = practice picked by her need tag "giving up when it hurts."
> - Mar 11–15: race week for meet 1 (routine, expectations, mental rep, race morning note, post-race reflection).
> - After her post-race reflection says "I went out too fast," practice tilts toward pacing / hard-moment lessons.
> - May 16 is the end. It's flagged as her championship meet, so that race week uses championship-tagged lessons.

---

## 4. Getting the data (Question 3)

### 4.1 Principle (proposal)

Ask **only what's needed to build the first version of the road** before the paywall (it also raises investment and conversion). Get everything else from Zoe's own lessons, which already collect rich answers, and from light in-app check-ins. Don't make onboarding a survey.

### 4.2 Data points and when to ask (draft)

| Data point | Why the road needs it | Ask in onboarding? | Or in-app? |
|---|---|---|---|
| Lane / event group (XC, 1600, 3200, 5k/10k…) | Gate the lane; race-type tags | **Yes** (it's the gate) | Edit in profile |
| Level (HS / college / adult / club) | Tone and level tags | Probably yes (1 tap) | — |
| Meets for the season (date + name, mark the championship) | The meet layer and the end | **Big question**: yes is the most personal, but it's high friction | "Add a meet" anytime, plus a nudge on Home |
| Weekly training pattern (hard workout days, long run day) | Lands pre-workout practice on the right days | Maybe (one screen of day chips) | Or ask after Unit 1 |
| Biggest struggle / needs (pick 1–3) | Need tags | **Yes** (the current `mac-question` screen already asks a version of this) | Re-check monthly? |
| Strengths | Personalization, plus a confidence reinforcement angle | Optional | — |
| Recent race result / PR / goal time | Goal and roadmap lessons; the "result" story | Optional | Zoe's lesson 7 collects goals |
| When nerves hit | Timing of breathing / reframe practice | No | **Zoe lesson 1** already asks it |
| Their routine | Race-morning recall | No | **Zoe lesson 4** (5 time slots) |
| Their cue word | Recall in practice and race morning | No | **Zoe lesson 9** |
| Hard-moment plan | Pre-workout recall | No | **Zoe lesson 12** |
| Post-race: result + how it felt | Adapts the next block | No | **Zoe lesson 8** pattern, after each meet |
| Age (under 13 / 13–17 / 18+) | Legal and safety (see 7.4) | **Needs a decision** | — |

### 4.3 Questions on data

- For Rahul: how many onboarding screens can we add before conversion drops? Do we have PostHog funnel data on the current onboarding steps?
- For Rahul: should "add your meets" sit **before** the paywall (personal investment), **after** it, or be optional with a default road?
- For Trenton: does a high schooler actually know their meet schedule in onboarding? Do they have it on their phone (MileSplit / team app)? Could they paste or import it later? (Import is a new feature, not in scope unless decided.)
- For Rahul: do we replace the current intake + MAC question screens with lane-specific questions, or add to them?
- For Rahul: should the athlete be able to see and edit "what Zoe knows about you"?
- For Zoe: what are the 3–5 questions she asks every new 1:1 athlete in the first session? Those are the strongest onboarding candidates.

---

## 5. What we need from Zoe (Question 4)

Zoe already agreed and is sending an outline + price thoughts. The goal is to tell her the **shape** we need, so her outline arrives taggable and loadable. She owns the content decisions.

### 5.1 The ask (draft, keep flexible)

"About 100 unique lessons" that extend Race Day Ready across a season, built mostly on the tools she already taught.

Open question: 100 **new**, or 100 **total** including the existing 14?

Rough split to react to (ILLUSTRATIVE, she will know better):

| Bucket | Approx count | What it is |
|---|---|---|
| Unit 1: Race Day Ready | 14 (exists) | Unchanged intro |
| Tool practice reps | ~35 | Her ~12 tools × 2–3 depth levels. Short, mostly practice format, some reuse the athlete's own answers |
| Race week set | ~18 | Pre-race days, night before, race morning; variants for first race / regular / championship; post-race variants (great / tough / injured or DNF) |
| Season phase | ~12 | Off-season, base, taper, championship block, season transition |
| Need deep dives | ~20 | 2–3 lessons for each of the top ~8 athlete needs |
| **Total** | **~100** | |

Recording volume: Unit 1 has about 23 minutes of voiceover. At a similar ~1.5 minutes per lesson, 86 new lessons is roughly **2+ hours of finished voiceover**. That matters for pay. Practice lessons could be text-only (`tap_through_text`) to cut it down, but that's her call and ours.

### 5.2 Lesson format (what each lesson must include so we can load it)

The content pipeline (`content/CONTENT_DELIVERY_GUIDE.md`) already defines this. Per lesson:
- **Header:** title, its tags (section 2), suggested duration.
- **Voiceover:** mp3 per segment, no background music, ~1s silence at each end, plus the timed text.
- **At least one exercise**, using an existing type: breathing (`timed_exercise` / `physiological_sigh`), `prompt_cards`, `multi_field_entry`, `multi_select`, `examples_with_entry`, `flash_cards`, `tap_through_text`, `list_builder`, sorts.
- **Optional journal prompt**, always last.
- **Rules:** exercise copy is loaded word for word, and every step is tap-to-advance (breathing timers stay timed). If she writes "wait 30 seconds before typing," we won't build that, so tell her upfront.

### 5.3 Questions for Zoe

Shape
1. Does Unit 1 stay exactly as is, with the new work starting at "what's next"?
2. How does she actually structure a season with a 1:1 distance athlete, week to week? Can we copy that rhythm?
3. Does "a repeating practice week + a race week dropped on each meet" match how she coaches? What would she change?
4. How many days before a meet does race prep start? Is the day after always reflection? What about a meet on Saturday and another on Tuesday?
5. What's different about a championship / qualifier race week?
6. What's the off-season for a distance runner mentally? Rest, goal setting, identity?
7. What is the end of her road: the championship meet, the end of a season, or an ongoing road?

Content
8. Which of her 12 tools deserve the most reps? Which should come back weekly vs. only around races?
9. How does she progress a tool (cue word L1 → L2 → L3)? What does "getting better at" a tool look like?
10. What new topics are essential for distance runners that Race Day Ready doesn't cover (pain tolerance, pacing, comparison, burnout, injury, team dynamics, RED-S / body image)?
11. Should some practice days reference the athlete's own earlier answers ("read your race-morning note")? Is she comfortable with the app playing that back?
12. Should practice days have voiceover, or can some be text-only?
13. Does she want different paths for HS / college / adult?

Personalization
14. What do athletes' journal answers tell her that would change what she assigns next? (This is the "algo" input. Her rules of thumb become our rules.)
15. Which athlete answers are red flags she'd want escalated (disordered eating, self-harm, burnout)? What should the app do when it sees one?
16. Her 3–5 intake questions for a new athlete.

Rebuild and reordering (from Rahul's round 2 answers)
16a. If an athlete is behind and a meet is close, what should they never skip? Which lessons are `core` vs. `optional`?
16b. When a meet lands inside the first two weeks, which Unit 1 lessons should be pulled forward, and which ones depend on earlier lessons?
16c. What does a road with no meets look like (her version of an off-season block), and how long is it?

Business and logistics
17. Pay structure: flat for the batch, per lesson, recurring, or a mix (see 7.6)?
18. Timeline: how many lessons can she script and record per week? Can she deliver in batches (race week set first)?
19. Exclusivity: is she only Relentless's distance coach? Can she use this content elsewhere?
20. Bio for the intro screen: degree, credentials, photo/video (the PRD-era intro video fields already exist).
21. ~~1:1 leads~~ Dropped: we're paying for content only. Instead: lesson 14's audio ends with a 1:1 coaching pitch. Will she re-record that segment, or approve cutting it? Same question for the coach profile offer link.

---

## 6. What implementation looks like on our end (Question 5)

### 6.1 Honest size

You're right that the building blocks stay: lessons, content blocks, the player, audio, the journal, streaks, entitlements, Superwall, and the loader are all reused as-is.

The part that isn't small is that **"what's next" changes from a pointer into a schedule.** Today the Home screen asks one RPC "what's day N of this pack," and that RPC plus `complete_lesson` *is* the program engine. The road needs a per-athlete, date-based plan that holds repeats and meet inserts and rebuilds when meets change. That's new server logic and a new Home. The data and UI around lessons stay the same.

Rough read: medium-sized project. Most of the work is in **scheduling + road UI + onboarding/meets**, not lessons.

### 6.2 Reuse vs. new

| Area | Reuse | New |
|---|---|---|
| Lessons and player | `lessons.content_blocks`, `_shared/content_blocks.ts`, `mobile/app/lesson/[id].tsx` | Possibly a "recall" block that shows a past answer (only if we decide on per-athlete callbacks) |
| Tags | — | A tag table (lesson × dimension × value), loaded from Zoe's headers |
| Lane | `programs.sport` / `coaches.sport` are labels only | `lane` on the profile/enrollment; onboarding gate |
| Meets | `profiles.competition_date` (single date), `GoalDatePrompt.tsx` | `meets` table (many per user, championship flag); add/edit UI |
| Schedule | Completion uniqueness per local date already allows repeat lessons | `user_road_days` (date → lesson, source = unit1 / practice / race), rebuilt on changes |
| Sequencer | `get_next_lesson_data`, `complete_lesson` (linear) | Server function: lane + start + meets + tags + signals → road. Deterministic rules first |
| Answers | `journal_entries.body` (one blob) | Per-step answer storage, needed for callbacks and personalization |
| Onboarding | Screens + Superwall `onboarding_paywall` | Lane screen, Zoe intro, meets / needs questions, stored **server-side** |
| Home | Workout card, streak | Road view (path, meets, end, areas) |
| Notifications | `push-reminders` (daily + last chance) | Meet-aware copy ("race week starts tomorrow") |
| Personalization | — | v1 rules engine on structured answers. Later: journal text (needs a PRD change) |
| Content load | `scripts/03_loader.py` | Read tags from the pack format; batch loads |

### 6.3 Phases (each one stops with commands to run)

- **Phase 0, decisions (docs only).** Lock the open questions in this doc, amend the PRD, add the tag spec to the content guide for Zoe.
- **Phase 1, data foundation.** Migrations: lane, meets, lesson tags, onboarding answers server-side, per-step answers. `db push` + PostgREST check.
- **Phase 2, sequencer.** Road table + server function + a new "next" path for road users, behind a flag so existing pack users are untouched. Deploy edge functions.
- **Phase 3, app.** Lane gate + Zoe intro + meets entry in onboarding; road Home; meets management; lesson player callbacks if decided.
- **Phase 4, content.** Loader reads tags; load Zoe's batches; tag the existing 14.
- **Phase 5, engagement.** Meet-aware push, email sequence tweaks, Superwall placement decisions.
- **Phase 6, smarter personalization.** Journal-driven adjustments, only after the PRD allows it and the safety plan exists.

### 6.3a The pre-January cut (proposal)

Six weeks means the launch has to be a **road that grows**: the engine and UI ship complete, and the content arrives in batches.
- **Must ship:** lane gate + Zoe intro, onboarding meets (skippable) + default/off-season road, the sequencer with slide + pinned race weeks, road Home, per-step answers + recall, tags on the existing 14, Zoe batch 1.
- **Zoe batch 1 (needed by about mid-December to load and QA):** the race week set (pre-race, night before, race morning, post-race), plus enough practice reps that weeks 3–6 after Unit 1 aren't empty, plus the off-season lessons (that's where most users will be in January).
- **Can follow:** remaining practice depth levels, need deep dives, championship variants, meet-aware push, smarter rules.
- **Risk:** if batch 1 slips, the road after Unit 1 is empty. The fallback (repeating Unit 1 tools as practice) has to be agreed with Zoe, since it reuses her copy in a new order.

### 6.4 Planning format (per repo rules)

**Confirmed from the PRD**
- One coach, no marketplace mechanics (§3, §9). The pivot actually moves *back toward* this.
- iOS-first subscription via Apple IAP + Superwall. Server-authoritative entitlements, progress, and journal writes (§10, §12–16).
- Required journaling, text-only (§8).
- Architecture must allow future sports and coaches (§3), which fits a future short-distance lane.
- Streak: one freeze per Monday–Sunday week (§7).

**PRD statements this pivot contradicts (need amendment)**
- "V1 uses a fixed 30-day program." / "Each program day has one assigned Daily Workout." (§4)
- "V1 is for track / running athletes only." (§2). The lane is narrower: distance/XC only.
- The 6-lesson library with the catch-up / midnight-lock rules (§4). Does a library still exist on the road?
- MAC decay "−3.0 per missed scheduled workout" (§7). Is MAC kept on the road?
- "Competition date is optional" as a single date (§6–7) vs. a meet list that shapes the road.
- "There is no AI journal." / "Do not invent AI interpretation, coaching generation" (§8) vs. "build algo based on journaling."
- Schema caps: `current_program_day` 1–30, `program_schedule.day_number` 1–30.

**Human Input Needed** (the PRD is silent)
- The lane picker and the turn-away flow; Zoe as the named coach.
- Road rules: weekly rhythm, race-week window, overlaps, missed days, no-meet default, end, off-season.
- Onboarding questions and where each is stored.
- Personalization rules and whether an LLM is allowed.
- Whether the subscription changes for a season-based product (pricing / trial / paywall copy are **not** being chosen here).
- Zoe's pay terms.

**Proposed narrow file changes (after Phase 0 decisions, not now)**
- `docs/PRD_relentless.md`: amend §2, §4, §6, §7, §8 for the lane / road model.
- `content/CONTENT_DELIVERY_GUIDE.md`: add the tag header spec for road lessons.
- `supabase/migrations/<new>`: lane, meets, lesson tags, road days, step answers, onboarding answers.
- `supabase/functions/lessons/index.ts` (+ a new or extended RPC): road "next" path, behind a flag.
- `supabase/functions/_shared/content_blocks.ts`: only if a recall block is approved.
- `scripts/03_loader.py`: read tags.
- `mobile/app/(onboarding)/sport-selection.tsx`, `mac-question.tsx` (or new screens): lane gate, Zoe intro, meets, needs.
- `mobile/app/(tabs)/index.tsx` + new road components; `mobile/components/GoalDatePrompt.tsx` → meets.
- `supabase/functions/push-reminders/index.ts`: meet-aware copy.

---

## 7. Everything else (Question 6)

### 7.1 Season timing (urgent)
It's Nov 15. HS XC is over, NCAA XC nationals is this month, and indoor track runs Dec–Mar, then outdoor Mar–Jun, then summer base, then XC Aug–Nov.
- Is launch aimed at **outdoor track (March)** or **summer base / XC (June–Aug)**?
- If the lane is "distance and XC," do distance *track* meets (1600 / 3200 / 5k) count as meets on the road? Almost certainly yes. Confirm.
- What does an athlete who downloads in December (off-season / indoor) get?

### 7.2 "Only distance runners, turn away everyone else"
- In onboarding, does a sprinter / soccer player see "not for you yet, join the waitlist," or are they blocked entirely?
- Existing paying subscribers in other sports: grandfather them on the old packs, or move everyone? (Refunds and App Store reviews are the risk.)
- Other coaches (Dr. Pip, Cody, Brock, Grant): are their packs hidden, kept for existing users, or folded into the lane? What did we promise them?
- App Store listing, screenshots, and keywords move to distance running. The recent app-store-v2 work would need a redo.

**Production counts (Nov 15, 2026, dev accounts excluded).** `profiles.sport` is free text, so the buckets are approximate.

| Slice | Distance | Track (event not specified) | Other sport | No sport |
|---|---:|---:|---:|---:|
| Currently entitled (199) | 82 | 76 | 31 | 10 |
| Completed a lesson in the last 30 days (131) | 85 | 27 | 16 | 3 |

- **The lane is where the engagement is:** about 65% of athletes active in the last 30 days are distance runners.
- **"Track" is ambiguous:** 76 entitled users picked Track & Field without an event. Some are distance runners, some are sprinters or throwers. The new onboarding has to ask the event group, and existing track users need a one-time "what do you run?" prompt.
- **Clearly outside the lane:** about 41 entitled users (31 other sport + 10 no sport), plus the track sprinters among the 76.
- **The active pack among entitled users is mostly Grant's 30-Day Sprint (142)**, then Race Day Ready (33), Race Ready 7-day (14), and the rest single digits. Replacing the app removes the Sprint mid-way for many paying users. That is the biggest switch-day problem for Trenton, along with Grant himself.
- **39 promo users** have access with no expiry date (38 of them). Decide whether they keep it on the road.

### 7.3 "Build algo based on what they say in journaling"
- v1 option (rules): structured answers (multi-select check-ins, post-race "how did it go," need picks) → tag weights. No AI, smaller PRD change, explainable.
- v2 option (LLM): classify journal text into need tags. That reverses the PRD's "no AI journal" rule, sends athlete text to a model provider, and raises the privacy issues below.
- For Rahul: which is "the algo" in your head? Is the rules version enough for launch?

### 7.4 Minors and safety (must decide before launch)
- A large share of XC runners are 13–17. If we read their journals (especially with an LLM), we need a policy, consent language, and a decision on age gating.
- Distance running has known risk around disordered eating / RED-S, overtraining, and burnout. If the app interprets journals, it needs a defined response when it sees concerning text. Zoe should define this, maybe with a clinical reviewer.

### 7.5 Monetization (we don't pick any of this here, just questions)
- Does a season-long road change the subscription story (an annual pitched as "your whole season")? The pricing / trial / paywall copy decision stays with you and Superwall testing.
- Where does the paywall sit relative to the Zoe intro and the "start this road" button?
- Is any of the road free (for example the first days of Unit 1)? The PRD says premium-only after onboarding, so this would be a change.

### 7.6 Zoe's pay (still blank, intentionally)
- Shapes to discuss: flat fee for the batch, per lesson / per recorded minute, recurring (per active road athlete, per month), or a hybrid.
- Reference point: the creator one-pager explicitly avoids percentage-of-sub deals ("Do not do 20% of $8") for *creators*. Is Zoe treated differently because she's the content?
- ~~Qualified 1:1 leads~~ are dropped (round 3). Pay is the whole deal, so the offer has to stand on its own.

### 7.7 Success metrics (agree before building)
- D7 / D30 / D60 retention vs. today's pack users; lessons per week; % who add ≥1 meet; % who reach their first race week; % who finish to their last meet; 1:1 leads sent to Zoe.
- Do we have PostHog baselines for current pack completion and drop-off? (We can pull these.)

### 7.8 References in your notes to clarify
- "Healthy Minds, based in Madison": the Healthy Minds Program (UW–Madison) app, with daily Learn + Practice sessions? Is it a design reference or a partner idea?
- "Optimize mind performance": a tagline, a pillar, or a competitor?
- "Monkey mind / marketplace": a competitor? Or a note that the old marketplace is "monkey mind" (too many choices)?

---

## 8. Consolidated question lists

### For Rahul
Rounds 1–3 are answered (see section 0). Still open on your side: MAC (keep, hide, or drop).

### For Trenton (4pm): decided items to confirm, then the open ones
**Confirm (already decided by Rahul):** a dated road to meets with a journey layer; each day is a lesson or a practice; meets asked before the paywall but skippable; the road slides on missed days; rules-first personalization; 100 new lessons; recall of the athlete's own answers; all distance runners, built for HS/college; the road replaces the app for everyone; streak kept; toolkit tab; no 1:1 lead funnel; live before January.

**Decide:**
1. Existing non-distance subscribers on switch day (email + cancel, grace period, or nothing). Use the counts in 7.2.
2. Other coaches (Pip, Cody, Brock, Grant): what we owe them, and how and when we tell them.
3. The journey layer: islands, areas, or something else? Which mockup did Zoe like?
4. Where the questionnaire lives (onboarding, after the paywall, or inside early lessons), and the final onboarding question list.
5. How a kid enters 8 meets in onboarding without quitting (fast entry UI vs. "add your next meet only").
6. Voiced vs. text practice days (with Zoe).
7. MAC: keep, hide, or drop.
8. The January cut (6.3a) and the date we need Zoe's batch 1 by (proposal: mid-December).
9. What we send Zoe after her outline: tag dimensions (section 2, including priority and requires), the lesson format (5.2), and the question list (5.3).
10. Zoe pay shapes we'd offer (no number needed today). It's content-only now, with no leads.
11. Minors: consent, age handling, and who owns the response policy for concerning journal text, even though rules-first means we don't analyze journals.
12. Success metrics and kill/iterate criteria (7.7).
13. Who amends the PRD, and when (Phase 0).

### For Zoe
Section 5.3.

---

## Appendix A: Zoe's existing tools (from Race Day Ready)

| Tool (her words) | Lesson | Athlete output | Plausible reuse |
|---|---|---|---|
| Breathing / "two quick inhales" (physiological sigh) | 1 | Practiced sigh; when nerves hit | Weekly, before hard workouts, before races |
| Reframe / "choosing the story" | 2 | A nervous thought → new phrase | Weekly; race week |
| "Your anchor" / your why | 3 | Values, a why sentence | Reopen when it "feels heavy" |
| Pre-race routine ("it's a tool") | 4–5 | 5 slots: night before → on the line; non-negotiables | Race week, race morning |
| Outcome / performance / process goals | 6 | Which type they rely on | Each race plan |
| "Next Race Roadmap" | 7 | 3 goals for this race | Every race |
| Post-race reflection | 8 | Went well / hard / next focus | Day after every race |
| Cue word ("key word") | 9 | Word + when + action | Weekly practice; mid-race |
| Mental reps / imagery script | 10 | 4 scenes incl. a hard moment | Weekly; race week |
| Own expectations / control filter | 11 | Control taps, pressure dump | Race week |
| "When it gets hard" plan | 12 | Hard moment → physical + self-talk | Before hard workouts and races |
| Toolkit review + box-style breathing (4-4-4-4) | 13 | What's working, what to keep practicing | Periodic check-in |
| Note to read before the next race | 14 | Letter / note | Race morning |

Richest personalization answers already collected: lesson 1 (when nerves hit), 4 (routine), 7 (goals), 9 (cue word), 12 (hard-moment plan).
Small inconsistency to flag to Zoe: lesson 14's audio says a letter to your "past self," but the exercise header says "future self."
