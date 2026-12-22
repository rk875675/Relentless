# Zoe Road MVP — PRD addendum

Status: build spec, Dec 17, 2026. Decisions come from Rahul's answers (quiz rounds 1–4, Dec 16–17) and the Zoe scoping call notes. Items marked **Default (review)** were chosen overnight without Rahul and must be confirmed.

Scope: this addendum is the source of truth for **road users**. `docs/PRD_relentless.md` stays the source of truth for everyone on today's app. Where they conflict, this file wins for road users only.

References: `marketing/zoe-road-mockups/index.html` (final mockups), `marketing/coach-journey-mockup/algorithm-v1.html` + `algorithm-v1-engine.js` (algorithm v1), `marketing/coach-journey-mockup/zoe-road-scoping-plan.md` (scoping).

---

## 1. Who gets the road

| User | Gets |
|---|---|
| Existing user whose sport is distance running | Migrated to the road on first open of the new version |
| Existing user whose sport is only "Track & Field" | Asked once "What do you run?": a distance event → road; sprints/jumps/throws → stays on today's app |
| Existing user with any other sport, or no sport | Today's app, unchanged. Can switch to the road from Profile (one way) |
| New user who picks distance running in onboarding | The road |
| New user who picks something else | Today's onboarding and today's app, unchanged |

- Switching is one way: old → road. There is no road → old path for users.
- **Distance runner (existing users)**: `profiles.sport` (comma-joined presets + free text) contains "Cross Country" or a running keyword (distance, cross country, xc, marathon, half marathon, ultra, trail, 5k, 10k, mile, steeple, 800, 1500, 1600, 3000, 3200, 5000, 10000, runner, running, road race). Case-insensitive, whole-word.
- **Rollout switch**: `feature_flags` key `zoe_road`, default off. Off = everyone sees today's app and road data is kept. While off, only the tester account (rkumar875675@gmail.com, stored as a user id in the flag's `metadata.tester_ids`) sees the road and the mock lessons.
- Old app versions in the field never call the road and are unaffected.
- **Default (review)**: in dev-client builds (`__DEV__`), the onboarding branch screen always shows, so new-user onboarding can be tested pre-auth. Production builds show it only when the switch is on.

## 2. New-user onboarding

Unchanged for everyone: Welcome → 3 intake questions → "You have untapped potential".

Then a new branch screen, **What's your sport?**:
- "Distance running" → the road onboarding below.
- "Other" → today's flow continues unchanged (MAC teaser, Grant, sport selection, paywall).

Every road question page matches today's intake: vertically centered, fixed in place (no scrolling or bounce on a normal phone), a Continue button, the same transitions. Answers stay selected when swiping back or forward, and leaving onboarding returns to the last page with those answers. Swipe right goes back; swipe left goes forward once the page's Continue is available.

Road onboarding (Zoe first):
1. **Meet Zoe** (mockup): photo, "Zoe Frank", rows Degree "Degree", Running "Running background", From "Personal detail". Button "Start this road". The row values stay placeholders until Zoe supplies them.
2. **What do you run?**: four groups, then that group's events on the same page. Picking a group replaces the group tiles with its events (short slide). Back returns to the groups. On the groups beat, tapping the selected group unselects it. One selection.
   - Cross country: 5K, 6K, 8K, 10K
   - Track distance: 800 m, 1500 m, 1600 m, Steeplechase, 3000 m, 3200+
   - Marathon and beyond: Half marathon, Marathon, Ultra, Trail
   - For the love of it: Run club, Fitness, A first 5K, Coming back
   - **Default (review)**: sub-events for the three groups other than Track distance come from the handoff brief, not the final mockup.
   - `3200+` is the track catch-all for 3200 m and longer track races. The engine treats it as `3200m`. Older stored answers `3200 m`, `5000 m`, and `10,000 m` still map as before.
   - Onboarding then shows **Meet your R Score**: a large ring fills, drains and swings while its number follows, then the number fades to "?" while the ring keeps moving and eases to a stop at halfway (one short line: how ready your head is to race, and that they'll see theirs with the plan). From the next screen until the plan, a larger "?" R Score ring sits top right under the progress bar; it stays partly filled and changes to a different partial amount after each R Score question (never the score), and the "?" circles every few seconds. The first meet shows the same "?" in Road Home's badge spot. The plan reveals the number.
3. **Quick intake**, one question per page: "What level?" (High school / College / Adult); "Are you healthy right now?" (Healthy / Injured / coming back). Onboarding then asks two R Score questions (`refocus_mid_run`, `do_the_work`) as normal question pages in the same layout, with text and options from the server catalog; the other two R Score questions are pop-ups (step 6). Between the two pages, **Sound familiar?** shows Zoe's phrases as an iMessage-style thread (gray and blue bubbles, one per race moment, the moment on the same side as its bubble; phrases looked up in the catalog by topic; each bubble lands with a light haptic); after them, **the endurance study**: header "Your head quits before your legs do", two bars (fresh mind 12:34, mentally drained 10:40, the bars start at 8:00 with an axis break, the gap marked "15% sooner"), one caption line and the source (Marcora, Staiano & Manning 2009, Journal of Applied Physiology: the same 16 cyclists, the same test twice).
4. **Performance profile**: "Where is it hardest for you?" (one of the 4 areas, shown as four tiles — Before races, During races, Confidence, Training — each with one of Zoe's phrases) → "Which sounds most like you?" (pick 1–2 of Zoe's phrases for that area; adults never see the balance line) → onboarding: **Here's what changes** (each picked phrase as their own gray message that gets struck out, then what changes and two lessons from its topic on Zoe's v1 sheet) → "Which are you weakest at?" (pick exactly 2 areas) → "Which of these are you weakest at?" (up to 3 topics from those two areas, can be left empty; each weak topic moves ahead in Zoe's order).
5. **Meets & races** (mockup): list, "Add a meet or race", Continue, "Skip for now". Add form: kind (Meet/race or Time trial), date (required), name (optional). Once a meet is added, a road card sits above the list: the same road image as the plan (their course, Day 1, the next lessons and the meet), the days to the first meet, and a strip from today with a flag per meet.
6. **Personalizing your road**: progress rows modeled on the Bytepal reference; two R Score questions (`hard_feelings_stay` on row 2, `after_bad_race` on row 4; Section 6) appear as pop-up interrupts, with a calm row between them. The trust line sits about 36 pt under the last row and the Relentless mark anchors the bottom. Migrated and switched modes ask none of the four R Score questions.
7. **First meet** (only if a meet or time trial was added): laid out like Road Home on the athlete's own course (scene full width, the meet card docked over its bottom edge, the R Score badge top right; in onboarding the badge shows "?"). The card shows the meet ("This is your first meet" placeholder), the road travels from the meet back to Day 1, then Continue turns on. Without Skia the static scene shows the landed state. Skipped when there are no meets.
8. **Your road is ready** (the plan), result first: a large "Your road is ready" title; under it the R Score reveal as the subheader: the ring holds "?" for a beat, then sweeps to today's score with the number counting up and a fainter arc to the projected score, next to "R Score X → Y" and "by <first meet date> · <meet>". Then: the projected-progress chart (the app's real lesson scoring, assuming a lesson every day; the line runs through 7 evenly spaced days of the projection) with the gain as a pill; the athlete's own road as Road Home will show it (Day 1, the next lessons and the meet on their course) with "<n> days to <meet>" and Day 1 / minutes a day / race week facts; **Built for you** with the event as the large line, Level and Hardest area side by side, and each focus topic as its own bar, each a different color, Now from that topic's related R Score answer or part, Prediction high and between 80 and 99; **Race week, covered** as a timeline ending on the meet; **Every week** as four days of the Road Home week strip starting today, with "A new lesson every day" under it; **Coming up** with the first three lessons on the road; and (onboarding) **From runners who race like you**: three of the onboarding testimonials, led by the runner closest to their event (the 400 m runner is left out). Copy is placeholder. Continue → today's paywall.
9. Paywall and signup are today's screens, untouched. After signup the road answers are sent to the server (same pattern as Grant's journal answer today) and the athlete lands on the Road.

Stored on the server after signup: everything above. `profiles.sport` is set to "Distance running · <event>" (**Default (review)**).

After Day 1's lesson: a short **Finish your road** step asks hard-workout days, "Are you in a transition?" (transferring, new team, last season), and "Which meet matters most to you?" (only if 2+ meets). Until answered the engine uses its defaults (hard day Tuesday, no transition, no biggest meet).

## 3. Existing users

- **Distance runner, first open of the new version**: one intro screen (copy placeholder) → the same road setup questions as onboarding (minus paywall/signup, minus the R Score questions) → Here's your plan → Road.
- **Track & Field only**: one "What do you run?" screen with an extra "Sprints, jumps, or throws" row. Distance → setup as above. Sprints/jumps/throws → stays on today's app (remembered, not asked again).
- **Switch from Profile** (anyone not on the road): Profile row "Switch to Zoe's road" → "you can't go back" confirmation (copy placeholder) → setup → Road.
- Their current pack is not deleted. The Toolkit shows a "Continue [pack]" row that opens today's pack screen, until that pack is finished.
- Their earned MAC scores are kept. The R Score questions only set the starting score for brand-new accounts.

## 4. Road rules (algorithm v1)

- The server runs `algorithm-v1-engine.js` exactly, including its Proposed rules, with day numbers replaced by real calendar dates. **The engine will change**: it lives in one isolated, versioned module (`supabase/functions/_shared/road/`) with tests, and every response carries `engine_version`.
- Day 1 = the day the road starts (setup day). Weeks are calendar weeks, Monday–Sunday.
- The road is rebuilt on every read from: setup answers, meets/time trials, post-race answers, and which road lessons were completed on which local date. Nothing is stored as a precomputed schedule.
- Today's lesson is decided from history before today, so finishing it (or redoing a Toolkit lesson) never changes what today was. A day is done only if that day's lesson was completed that day.
- A day shown as done stays done with that lesson. When a later change re-plans the road (Finish your road, a meet change, a post-race answer, a new engine version), only today (if not done yet) and the days ahead change. Done days are kept in `road_done_days`.
- Past days with no completion of that day's lesson are missed. Missed topic lessons stay next (engine slide rule). Weekly lessons slide within the week, then drop. Race lessons stay on their dates.
- Time trials count as races in the engine.
- **Visible days**: every day through the next meet or time trial, scrolling. With none: the next 7 days. Past days at the top: the last 7 days (**Default (review)**).
- Future days are locked. Extra practice = redo today's lesson, or the Toolkit.
- **After the last meet**: Post Race Reflection, End of Season Review, then a "Season complete" state and the off-season, which is the no-meet road (remaining topic lessons continue until they add a meet or time trial). Engine v1 schedules End of Season Review once per road (known limitation).
- **Post-race reflection**: the day after each meet, a native screen asks "How did it go?" (Great / Not my best / Bad race), "What went well?", "What was hard?". Only the first answer changes the road (engine v1 `badRaces`). The other two are stored.
- **Recalibration**: after a post-race reflection, a meet change, or Finish your road, show the upcoming days before vs after with changed days outlined.

## 5. Road Home, tabs, Toolkit

- Tabs for road users: **Toolkit, Road, Profile**. Everyone else keeps Library, Home, Profile.
- **Header**: RELENTLESS wordmark; R Score ring; countdown flag to the next meet (tap → Meets & races); streak (existing streak and weekly freeze, unchanged).
- **Week strip**: Mon–Sun, done days dotted, today filled purple, a check when done.
- **Road**: runs **downward**: past days at the top, then today, then future days down to the next meet's flag at the bottom; scroll down for the future. Plain road first (path, pins, labels, colors); the course drawings (marathon road, track, XC trail) come in a later phase. "For the love of it" uses the marathon road.
- **Today card**: "TODAY · DAY N", minutes, title, topic dot + "Topic · x of y" (Core lessons show "Core" and no count), "Start lesson".
- **Done card**: "You're good for today", "Day N", the lesson line, a quote of their answer to today's journal prompt, "Practice again" (replays today's lesson).
- **Colors** (small dots only): Before races = blue `#60A5FA`, During races = coral `#E8836B`, Training and everyday life = cream `#F0E8D0`, Believing in myself = green `#4ADE80`, race-day Core lessons (5–8) = gold `#D4AF37`, other Core lessons = neutral grey, purple stays today/lane.
- **Toolkit**: every finished road lesson grouped by topic (dot + title), tap to redo it. Migrated/switched users also get the "Continue [pack]" row.
- From today's Home only the push-permission prompt carries over to Road Home. The referral popup and goal-date prompt do not.

## 6. R Score

- One ring replaces the three MAC rings for road users. R Score = (Mindfulness + Acceptance + Commitment) / 3, shown 0–100 (each part is worth up to ~33). MAC scoring itself is unchanged on the server.
- Shown on: Here's your plan, the first-meet screen (Road Home's badge), the Road header, Profile, and the lesson-complete celebration.
- Onboarding R Score questions and their scoring are an AI draft for Rahul to evaluate: `docs/zoe_road_r_score_draft.md`. Original questions modeled on published Mindfulness/Acceptance/Commitment scales, not copied from them. For brand-new accounts the server sets the starting M/A/C from those answers; everyone else keeps their earned scores.
- Mock lessons carry all three MAC tags so the R Score moves while testing.

## 7. Lessons

- The road runs on Zoe's 100-lesson v1 sheet. Race Day Ready is not used.
- Until Zoe's lessons exist, every lesson is a **mock**: the sheet title, voiceover (3 s mock audio) → mock exercise card → voiceover → mock journal prompt. Mock copy is labeled "[Mock]".
- Mock lessons live in one road program (unpublished, so it never appears in any Library) and are visible only to the tester (`programs.preview_user_id`). Lesson ids use the loader's uuid5 scheme (`zoe-frank:zoe-road:<n>`), so Zoe's real lessons can later replace them in place.
- Road lessons play in today's lesson player and complete through today's completion call, so streaks work unchanged. In road mode the player also saves each typed answer separately (for the quote) and shows the R Score ring instead of the MAC rings.

## 8. Push reminders and widget

- Road users get today's plain reminder copy that names no pack ("A session is ready."). The day counts as done once a road lesson is completed. Tapping opens the Road.
- iOS widget for road users: today's road lesson, streak, R Score, days to the next meet. Later phase (native code, needs a build).

## 9. Architecture

**Server (additive only).** No changes to `lessons`, `programs`, `progress`, `streak`, auth, or paywall code.

New tables (RLS on, no client policies; only the `road` function reads/writes them with the service role):
- `road_profiles`: one row per user. Status (`active` | `declined`), source (`onboarding` | `migrated` | `switched`), start date, event group/event, level, health, transition, hard days, struggle area, struggles, weak topics, biggest meet, finish-setup flag.
- `road_meets`: meets and time trials per user (kind, optional name, date, post-race answers).
- `road_answers`: per-question answers from road lessons (lesson, block index, block type, answer, local date).
- `road_done_days`: one row per day the athlete did that day's lesson (local date, lesson, kind), written by the `road` function the first time it shows the day as done.

Plus: `feature_flags` row `zoe_road`; the road program; 100 mock lessons with MAC tags; one mock audio file in Storage.

New edge function `road`:

| Route | Auth | Purpose |
|---|---|---|
| `GET /road/status` | public (anon key) | `{ enabled }`, the global switch only |
| `POST /road/preview` | public (anon key), rate limited | Pre-signup: R Score + the road to the first meet from onboarding answers. No writes |
| `GET /road` | JWT + entitlement | State + everything the Road, Toolkit and header need |
| `POST /road/setup` | JWT | Create the road (onboarding / migrated / switched). Idempotent |
| `POST /road/event` | JWT | Track & Field-only answer; non-distance → `declined` |
| `POST /road/finish-setup` | JWT + entitlement | Hard days, transition, biggest meet → recalibration |
| `POST /road/meets`, `PATCH /road/meets/:id`, `DELETE /road/meets/:id` | JWT + entitlement | Meets and time trials → recalibration |
| `POST /road/meets/:id/reflection` | JWT + entitlement | Post-race answers → recalibration |
| `POST /road/answers` | JWT + entitlement | Per-question answers from a road lesson |
| `POST /road/dev-reset` | tester only | Delete the tester's road so setup can be rerun |

All request bodies are validated with strict Zod schemas. Errors use the existing envelope `{ error: { code, message, request_id } }`. `GET /road` states: `off`, `not_eligible`, `declined`, `needs_event`, `needs_setup`, `active`.

**Mobile (minimal touch).** New code lives in `mobile/lib/road/`, `mobile/components/road/`, and new routes (`(onboarding)/road-sport`, `(onboarding)/road`, `road-setup`, `road-meets`, `road-reflection`, `road-finish`). Existing files touched, each with a small, guarded change: `(tabs)/_layout.tsx` (tab labels), `(tabs)/index.tsx` and `(tabs)/library.tsx` (render Road / Toolkit for road users), `(tabs)/profile.tsx` (R Score, switch row), `(onboarding)/unlocked-potential.tsx` (next screen = branch), `lib/onboarding-completion-extras.ts` (send road answers after signup), `lesson/[id].tsx` (road mode). Not touched: `lib/auth-context.tsx`, `app/_layout.tsx` route guard, Superwall/paywall/signup files.

**No-break checklist** (run before any release):
1. Old app version against the new backend: no existing endpoint changed.
2. New app, non-distance account: Home, Library, Profile, onboarding identical to today.
3. Switch off: every account sees today's app, including distance runners.
4. Tester: full road flow; signing out and back in keeps the road.
5. Library list, program list, push reminders and emails unchanged for non-road users.

## 10. Phases

Each phase ends with a commit and a push.

1. Backend foundation: tables, switch, road program + 100 mock lessons + mock audio, R Score draft. `db push` + API checks.
2. Engine + `road` function: engine port with tests, all routes, deploy, smoke tests.
3. Mobile Road: data layer, Road Home (plain), Toolkit, tabs, header, Profile R Score.
4. Mobile onboarding and setup: branch, road onboarding, plan screen, post-signup save, existing-user setup, Track & Field prompt, Profile switch.
5. Mobile road actions: meets, post-race reflection, recalibration view, Finish your road, lesson player road mode, done-card quote.
6. Push reminders for road users.
7. Course drawings (downward).
8. iOS widget road data (needs a native build).
9. PostHog pass, once everything is final (Rahul: don't add events before then).
10. Launch prep: Zoe's real lessons, keep the road program out of the lesson library list once its lessons are production-ready, copy, switch on, version bump, build.

## 11. Human Input Needed

- Zoe's bio (degree, running background, personal detail) and photo approval.
- All placeholder copy: branch screen, migrated-user intro, switch confirmation, first-meet zoom, Here's your plan, post-race screen, Finish your road.
- R Score questions and scoring (draft in `docs/zoe_road_r_score_draft.md`).
- Engine v1 open items for Zoe (algorithm-v1.html, "What we need from Zoe").
- Zoe's real lessons, timing tags, and the lesson 14 / 1:1 pitch question.
- Every item marked **Default (review)** above.

## Copy still to approve

Every string below is placeholder copy that still needs approval. None of it is marked on screen (brackets were removed), including the Meet Zoe bio rows (Degree, Running background, Personal detail) and the draft R Score questions while `eval_version` is `draft-*`. `{x}` is a filled-in value.

`mobile/components/road/setup/PersonalizingStep.tsx`
- Personalizing your road
- Reading your answers
- Mapping your meets
- Choosing Zoe's lessons
- Building your road
- No meets yet
- Time trial
- Meet
- Your topics
- Your first week
- {n} day(s) to your first meet
- Your answers

`mobile/components/road/setup/PlanStep.tsx` (and `plan/ScoreReveal.tsx`)
- Start my road
- Start this road
- Your road is ready (loaded and error states)
- R Score {x} → {y}
- by {date} · {meet}
- Projected R Score
- With one lesson every day
- {n} day(s) to {meet}
- Your road starts today
- Day 1 is today
- About {n} min a day
- Race week starts {date}
- Built for you
- {Level} runner
- Level
- Hardest area
- Now
- Prediction
- Race week, covered
- Written for the days around {meet}
- Every week
- A new lesson every day
- Coming up

`mobile/components/road/setup/ScoreIntroStep.tsx`
- Meet your R Score
- R SCORE
- How ready your head is to race. You'll see yours with your plan.

`mobile/components/road/setup/ZoomStep.tsx`
- today
- tomorrow
- {n} days away
- Your first meet
- This is your first meet
- Calibrating your road…
- Your road to {meet} is set

`mobile/components/road/setup/PainStep.tsx`
- Sound familiar?
- The night before / On the line / Mid-race / The last stretch / After
- More miles won't fix these. Every one of them can be trained.

`mobile/components/road/setup/StudyStep.tsx`
- Your head quits before your legs do
- Fresh mind / Mentally drained
- 15% sooner
- Time until exhaustion, same test
- Same 16 cyclists. Same test. Only their mind changed.
- Marcora et al., Journal of Applied Physiology, 2009

`mobile/components/road/setup/GainStep.tsx`
- Here's what changes
- One outcome line per topic (14)

`mobile/components/road/setup/MeetsStep.tsx` (road card)
- Your road is built around them
- Your road
- {n} day(s) to {meet} / {meet} is today

`mobile/components/road/setup/PlanStep.tsx` (onboarding)
- From runners who race like you

`mobile/components/road/setup/IntroStep.tsx`
- Relentless is now Zoe's road for distance runners. Answer a few questions to build yours.

`mobile/components/road/setup/MeetsStep.tsx`
- Time trial
- Meet

`mobile/components/road/setup/PhrasesStep.tsx`
- Pick 1 or 2

`mobile/components/road/setup/WeakAreasStep.tsx`
- Pick 2

`mobile/components/road/setup/WeakestStep.tsx`
- Which of these are you weakest at?
- Pick up to 3

`mobile/components/road/setup/RoadSetupFlow.tsx`
- Could not load your road setup

`mobile/components/road/FocusDayCard.tsx`
- Meet
- Free day
- Missed · {date}
- Unlocks on {date}
- Locked

`mobile/components/road/RecalibrationView.tsx`
- Free day
- Your road changed
- Your road didn't change

`mobile/components/road/RoadHome.tsx`
- Deletes your road so setup can run again.
- How did {meet} go?
- Finish your road
- Season complete

`mobile/components/road/RoadPath.tsx`
- Meet
- Free day

`mobile/components/road/RoadScene.tsx`
- Meet

`mobile/components/road/TodayCard.tsx`
- Free day

`mobile/components/road/Toolkit.tsx`
- Finished lessons show up here.

`mobile/components/road/RoadPlaceholderScreen.tsx`
- Coming in the next phase

`mobile/components/road/RoadSetupRedirect.tsx`
- Finish setting up your road

`mobile/app/road-finish.tsx`
- Time trial
- Meet
- Finish your road

`mobile/app/road-meets.tsx`
- Time trial
- Meet
- Delete this meet?
- No meets yet. Add your next meet or a time trial.

`mobile/app/road-reflection.tsx`
- How did {meet} go?
- This meet is no longer on your road

`mobile/app/road-setup.tsx`
- Could not set up your road
- Answer the questions again
- Setting up your road…

`mobile/app/(tabs)/profile.tsx`
- Switch to Zoe's road?
- You can't go back to the old app.

`mobile/components/road/travel/TravelShot.tsx` and `dayVisuals.ts`
- This is your first meet
- Calibrating your road…
- Day 1 starts today
- Your road to {meet} is set
- Free day
- Meet / Time trial (unnamed meets)

Meet Zoe bio placeholders (in `MeetZoeStep.tsx` until Zoe supplies them): Degree, Running background, Personal detail.
