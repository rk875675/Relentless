# Relentless pivot mockups: full brief

## 0. Your task

Make new mockups for the Relentless pivot (distance running, one coach: Zoe Frank), good enough to show Zoe. Think of them as a rough but clean sketch of the whole experience.

- **Start fresh.** I don't want to use the mockups from my previous session. Do not open, copy or restyle anything in `marketing/zoe-road-v2/`.
- **First go through the Relentless project** so you know what the current screens and style look like, what the pages are and where they live. Then show the transition from that to the pivot.
- **Mockups only.** Don't change app code, the database, migrations or edge functions.
- The repo rules still apply (`.cursor/rules/`, `docs/PRD_relentless.md`). The pivot conflicts with the PRD in places. Label anything the PRD and this brief don't define as `Human Input Needed` or as a visible placeholder. Don't invent pricing, paywall copy, formulas, or facts about Zoe.
- Before building, tell me your screen list and visual direction in a few lines, then make 3 or 4 key screens first so I can react before you do the rest.

Attach these three images with this prompt (all in `marketing/zoe-road-handoff/`):

1. `01-initial-rough-mockup.png`: the initial mockup I started from. Super rough guideline. These visuals are way before v1 and need to be much better.
2. `02-feedback-toolkit-colors-i-liked.png`: from a later attempt. Reference ONLY for the color logic I liked (color = lesson type).
3. `03-feedback-season-map-badly-color-coded.png`: from the same attempt. Reference ONLY for what I did NOT like.

Images 2 and 3 are evidence for my feedback, not designs to rebuild.

## 1. Design feedback (read this before designing)

These are my edits after seeing the first full attempt. I said it was "about 80-90% there as a rough sketch". All of these must be true in your version.

### Round 1 of edits (verbatim)

> this is about 80-90% there as a rough sketch nice. some changes: 1) the what do you run, it feels a bit too tailored to cross country, its meant for long distance runners. so not just cross, like is the 3 main long distance - cross, track, marathon, (some sort of competitive super long distance), then some sort of causual//fun (make it sound better han causual thats like insulting). then in those sub tracks for their exact event. 2) on the meet your coach part dont show the 3 bullet points of her program, make it details about her. 3) make her photo centered in that circle? also overall for all thigns reduce these gradient, accent text, bubbles//tags, anything that screams AI. 4) reduce these random yellow colors, and shit for now lean mroe into our color scheme, black and white (not hard black and whites but the slight off tints we use). use the colors like blue yello and shit sparingly and like most for diff types of lesson strucutre liek the 1st ss i linked. but the 2nd ss is terribly color coded. overall try to keep everyhing less bubbly and AI more clean

### Zoe's personal details

I was asked about the unknown facts on the coach screen. My answer: **"Keep blanks"**. Show her personal details as bracketed blanks.

### Round 2 of edits (verbatim)

> ok its a bit too grey // boring now. it was good before we specifically were just usingtoo many random colors. we went off to far in the opp direction. we want to add tiny splashed of color to this, in tiny places

### Distilled checklist

- Audience is **long distance runners**, not just cross country. The "what do you run" screen has: **cross country, track, marathon / competitive super long distance**, plus a **casual / fun** category with a name that isn't insulting. Each one opens into sub-tracks for the exact event.
  - Previous attempt's wording, if useful: "Cross country" (5K, 6K, 8K, 10K), "Track distance" (800, 1500, 1600, steeple, 3000, 3200, 5000, 10,000), "Marathon and beyond" (half, marathon, ultra, trail), "For the love of it" (run club, fitness, a first 5K, coming back).
- Meet-your-coach screen: **no 3 bullets about her program**. Make it details about **her**.
- Her photo must be **centered in the circle** (source is `marketing/app-store-v2/assets/coach-zoe.png`, 400x400, face center is left of middle, around x=168, so crop to the face).
- Much less: **gradients, accent-colored text, bubbles, tags/pills, anything that screams AI**. Less bubbly, cleaner.
- No random yellows. Lean into the app's **off-black / off-white** scheme (not hard black and white).
- Color (blue, yellow, etc.) is used **sparingly**, mostly to mean **lesson types**, like image 2.
- The season map (image 3) was **terribly color coded**: big tinted section boxes, trees, a thick 3D road. Don't do that.
- But **don't overcorrect**: the all-grey version was "too grey // boring". Add **tiny splashes of color in tiny places**. The problem was too many random colors, not color itself.

## 2. The initial mockup (image 1)

Two dark phone panels:

- "4 - Tomorrow, up close": header card "The start line / Zoe Frank · Cross country". A winding purple path with lesson nodes (checks for done, a star on the current one with a "START / Remembering Your Why" callout, grey locked nodes), lesson names beside nodes (Nerves Aren't the Enemy, From Fear to Fuel, Building Your Pre-Race Routine, Making Your Routine Stick), and the Relentless eye with tiny legs standing next to the current node. Caption: "Same road, closer. Tomorrow is one node. The eye barely has limbs."
- "5 - The whole course": header card "Cross country / Zoe Frank · Race Day Ready", then stacked sections "The start line (nerves, fuel, your why)", "The course (goals, the plan, cue words)", "Race week (then the meet)", each with its own path segment, a "JUMP HERE?" pill, and a flag node at the end. Caption: "The whole road, from far away. Sections, not day numbers."

Older mockup files also in the repo: `marketing/coach-journey-mockup/` (`01-choose-coach.png`, `02-pick-the-event.png`, `03-tomorrow.png`, `deck.png`, `index.html`). Same status: rough guideline only.

## 3. My original message and everything I pasted (verbatim)

```text
alright help me draw mockups for relentless pivot: this was a super rough guideline. im dumping a ton of random info into here help. most important thing, go through relentless proj so you know what current screen, style, etc looks like.. what the pages are where they are etc. then the transition to this pivot. i need mockups to show coach tomo much better than these ugly visuals they were way before v1. 

--- pasted material start ---
The problem. The app is full of other introductions and lacks depth. An athlete cannot get attached and familiar with a coach from an introduction nor will they get in depth learning enough to try 1n1 mental training. Every program is a short first pass at mental training and its impossible to substantially differentiate them from others. Nothing comes back as practice. It gets boring, it has no depth, and the athlete samples a pack and moves on. 
The solution. They pick a sport, long distance and cross country, and that lane gives them one coach: Zoe. Her road is the app. Her 14 lessons stay the introduction. Then the same tools come back every week, and again around each meet they add. A lesson a day. Tomorrow is the next lesson. The end they see is their last meet, with the other meets on the path. She goes deeper on the road she already recorded, and athletes stay with her long enough to actually know her. There's daily practice, and every day isnt just a new lesson but becoming better at the current lessons. 
Future Look (broad).

1. They choose the sport. Long distance and cross country is one lane. A short-distance lane can exist later, with its own coach.
2. That lane gives them Zoe. She is introduced as their coach.
3. They meet her. Intro, name, degree, then the result: nerves turn into fuel, a routine that holds before and after the race, a clear mind on the start line. One button: start this road.
4. They walk her road the way someone learns a language. A lesson a day. They get better at racing. They are not promised a new athlete in 30 days.
5. Up close, tomorrow is one lesson. Farther down they can see the end, and any meets they added, sitting on the path.

What actually is the the long-term track. Her 14 lessons stay like a Unit 1/intro, about two weeks.The new work is everything after “what’s next.”She is not being asked to build a second track. More expanding on the current program.
Each week they use the tools she already taught, on real training. Before the hard workout: the cue word and the plan for when it gets hard. One mental rep of the next race, including the hard part. Goals get rewritten for the next race, not set once.
When they add a meet, the path puts a race week on that date. The days before use her routine, her expectations, and seeing the race. The day after is her post-race reflection. Then the weekly practice starts again until the next meet.
The end they see is the last meet on their road. The number of days is however far that meet is. Meets in between are stops on the way. However, we can also have something for the off season. Obv you will know what the best long term roadmap will be mental training and what it'll look like not us.  
Why she would want it: 1) we will pay you ___ dollars. 2) everyone doing this long distance//cross country “track” / “program” would follow along with her programming for significantly longer, getting much more in depth with her coaching rather than just the intro. They’ll be much more qualified leads. 


Notes from meeting:
Shes down and agrees
Shell send outline + price thoughts after

Make it personalized as possible 
Get more info from users before adventure - like get all the races/meet they have for season, strengths, weaknesses, etc  
To build a truly personalized program - think clash royal w rather than making users chase skill or days - it makes you chase areas - something much more abstract. You wont feel discouraged is you see a plan for you r

Healthy minds - based in madison
 
Practice and learn sessions 

Optimize mind performance 
Monkey mind - market place

Lock in w distance runners. Only distance runners. No one else. We will turn away everyone else. 
Build algo based on what they say in journaling. 

Onboarding -> we are going to get them picking their sport and showing their personalized program. Get all the questions that dont make them leave the app + lead to that aha feeling understood movement. Have zoey make a introductory lesson like grants as well. Make sure it 

Sport options: running stuff will send to zoey, maybe consult//grant for general, maybe expand his program into 60 day? 

Lean heavily into thse questions are not random filler questions, they are personalizing your program. 

he scoping plan for your 4pm is done: `marketing/coach-journey-mockup/zoe-road-scoping-plan.md`. Everything you decided in the three rounds is at the top, the questions still open for Trenton are trimmed to 13, and 24 questions for Zoe are in section 5.3. The count of current subscribers by sport is still being pulled; I'll add it to the plan when it lands.
The road, as you decided it:

* It's a dated path to the athlete's meets, with a journey layer on top. The data won't assume islands, areas or any other metaphor.
* Each day is either a lesson or a practice.
* Meets are asked before the paywall but can be skipped. Skipping gives a road not built around meets, which doubles as the off-season road.
* Missed days slide the road back. Meets stay on their dates, and if one falls in the first two weeks, Unit 1 is rebuilt around it.
* Personalization at launch is rules only, from four inputs: needs picked in onboarding, training days, post-race answers, and "did this tool help."
* The road plays the athlete's own earlier answers back to them, like their cue word or race-morning note.
* It's for all distance runners, but built for high school and college runners.
* It replaces the app for everyone. The streak stays, and a toolkit tab holds tools they've already unlocked.
* Zoe makes 100 new lessons and is paid for content only, with no 1:1 lead funnel.
* The goal is live before January.

What those decisions cause:

* Live before January means a road that grows. The engine and screens can ship complete, but 100 lessons won't exist by then. Launch with Unit 1 plus Zoe's first batch, which we'd need by about mid-December: race-week lessons, a few weeks of practice, and the off-season lessons, since that's where most users will be in January. Section 6.3a has the cut.
* The rebuild button only works if Zoe tags lessons. She'd mark each one must-keep or optional, and say which lessons depend on earlier ones (mental reps needs the cue word). Otherwise rebuilds and Unit 1 reordering mean we're choosing which of her lessons matter. Both tags are now in section 2.
* Lesson 14 pitches her 1:1 coaching in the recorded audio. With the lead funnel dropped, she has to re-record that segment or approve cutting it. Same for the offer link on her coach profile.
* Replacing the app for everyone hits current non-distance subscribers and four other coaches' packs. You put both on Trenton. The subscriber counts will show how big that is.
* The plan needs PRD changes for the road, but not for AI. Rules-first means the PRD's "no AI journal" rule can stay. It still describes a fixed 30-day Coach Grant program, so it needs amending for the road before we build. Section 6.4 lists the exact conflicts and the files that would change.

On the engineering: you're right that the building blocks stay: lessons, player, journal, streaks and paywall. The real build is replacing today's single "day N" counter with a per-athlete schedule built from meets, plus the road Home screen, meets entry, and storing individual answers for the playback. That makes it medium-sized, not an architecture rewrite.
Still open on your side: whether MAC (the Mindfulness, Acceptance, Commitment rings and scoring) is kept, hidden or dropped.
Grok 4.7 did the grunt work (digesting Zoe's pack, mapping the codebase, pulling the PRD, counting subscribers); I wrote the plan and the questions. Nothing was changed in code or the database.
The subscriber counts are in, and they add a problem for the 4pm. Most of the 199 paying users (142) are partway through Grant's 30-Day Sprint, so replacing the app for everyone removes it while they're still in it. The counts also back the lane: distance runners are 85 of the 131 people who did a lesson in the last 30 days.
These are from production as of today, with dev accounts excluded. They're in section 7.2 of the plan.

* Paying users by sport (199 total): 82 distance, 76 picked "Track & Field" without an event, 31 another sport, 10 left it blank.
* "Track" is ambiguous. Those 76 are a mix of distance runners and sprinters or throwers. The new onboarding needs to ask for their event, and existing track users need a one-time "what do you run?" prompt.
* Clearly outside the lane: about 41 paying users, plus whichever sprinters are among the 76.
* Which pack paying users are on: 142 on the 30-Day Sprint, 33 on Race Day Ready, 14 on Race Ready 7-day, the rest in single digits.
* Promo users: 39 users have promo-code access, and 38 of those have no expiry date. Someone needs to decide whether they keep access on the road.

I've moved the Sprint users and Grant to the top of Trenton's switch-day questions. Subscriber counts ran read-only and pulled totals only, no personal data.

Agent
--- pasted material end ---
```

## 4. Decisions, collected

From the planning sessions (`marketing/coach-journey-mockup/zoe-road-scoping-plan.md` and `zoe-call-notes.md`; read both):

**Product**
- One lane (distance running), one coach (Zoe Frank). Everyone else is turned away (a waitlist is an idea, not decided).
- All distance runners (track distance, cross country, road), but built mainly for high school / college / young runners.
- Zoe's 14 lessons ("Race Day Ready") stay as Unit 1, about two weeks. The new work is everything after "what's next". It expands her current program; it isn't a second track.
- After Unit 1, her tools come back every week on real training. Before a hard workout: cue word and the plan for when it gets hard. One mental rep of the next race including the hard part. Goals rewritten for each race.
- Adding a meet puts a race week on that date: routine, expectations, seeing the race beforehand; post-race reflection the day after; then weekly practice again.
- The end of the road is the athlete's last meet. Meets in between are stops on the way. There is also an off-season road.
- Each day is either a lesson or a practice. "Every day isn't just a new lesson but becoming better at the current lessons."
- "Chase areas, not days" (Clash Royale note). The journey layer (areas, islands, something else) is not fixed. It's a dated path to meets with a journey layer on top.
- A language-app style walk down the road: tomorrow is one lesson; farther down you can see the end and your meets. No "new athlete in 30 days" promise.

**Onboarding**
- Heavily personalized. "Lean heavily into these questions are not random filler questions, they are personalizing your program."
- Collect races/meets for the season, strengths, weaknesses.
- Meets are asked before the paywall but are skippable. Skipping gives a road not built around meets (same as off-season).
- Only questions that don't make them leave the app, leading to an aha "feeling understood" moment, then showing their personalized program.
- Zoe records an introductory lesson like Grant's.
- Meet-your-coach beat: intro, name, degree, then the result of her work (nerves turn into fuel, a routine that holds before and after the race, a clear mind on the start line). One button: start this road. (Later feedback: the screen should be details about her, not 3 program bullets.)

**Road rules**
- Missed days slide the road back. Meets stay on their dates. A meet in the first two weeks rebuilds Unit 1 around it.
- Idea: a "rebuild my road to my meet" button when behind with a meet close. Needs Zoe to tag lessons core/optional and which depend on earlier ones (mental reps needs the cue word).
- Personalization at launch is rules only, from four inputs: needs picked in onboarding, training days, post-race answers, "did this tool help". No AI on journal text at launch.
- The road plays the athlete's own earlier answers back (cue word, race-morning note).
- Streak stays (with the weekly freeze). The Library becomes a Toolkit tab of tools they've unlocked.
- The road replaces the app for everyone.

**Business**
- Zoe makes 100 new lessons and is paid for content only. No 1:1 lead funnel (this overrides the "more qualified leads" line in the pasted text). Dollar amount is blank; don't fill it in.
- Lesson 14's recorded audio pitches her 1:1 coaching, so she has to re-record that part or approve cutting it.
- Goal: live before January.
- Shown to Zoe: don't put subscriber counts, pay, or internal switch-day problems on anything she sees.

**Still open:** MAC (keep, hide, drop), the journey metaphor, voiced vs text practice, existing non-distance subscribers and other coaches.

## 5. Current app (verify in the code)

Expo app in `mobile/`, Supabase backend in `supabase/`.

**Theme (`mobile/lib/theme.ts`)**: background `#1A1A1B`, surface `#252526`, surfaceLight `#2E2E30`, border `#333335`, textPrimary `#F2F2F7`, textSecondary `#9a9a9a`, textMuted `#555555`, accent `#7059B8`, accentLight `#9B82D4`, error `#ef4444`, success `#4ade80`, tabBarBg `#1E1E1F`. MAC ring colors: mindfulness `#60a5fa`, acceptance `#F0E8D0`, commitment `#D4AF37`.

**Brand**: the eye mark in `mobile/components/brand/RelentlessMark.tsx`.

**Tabs** (`mobile/app/(tabs)/`): Library, Home, Profile. Home has the "RELENTLESS" letterspaced header with goal and streak pills, MAC rings, and Workout of the Day.

**Live onboarding order** (`mobile/app/(onboarding)/`): welcome → onboarding-intake → unlocked-potential → mac-teaser → mac-question → we-can-train → lesson-structure → grant-intro → onboarding-trophy → tutorial → sport-selection → Superwall paywall → signup. The folder has more screen files than the live flow uses.

**Other routes**: `lesson/[id]`, `pack/[id]`, `programs`, `coach/[key]`, `category/[id]`, `program-wods/[programId]`, `journal/`, `referral/`, `(auth)/`.

**Lesson building blocks**: `mobile/components/lesson/` (voiceover player, physiological sigh, countdown, prompt cards, multi select, multi field entry, list builder, examples with entry, sorts).

**Screenshots of the current app**: `marketing/app-store-v2/assets/captures/` (home-wod-grant, library-packs, lesson-intro-grant, lesson-voiceover, journal, box-breathing, goal-date-prompt, streak-42, workout-complete-rings). Look at these.

## 6. Zoe's content

Source: `loader_review_zoe-frank_race-day-ready.json` in the repo root. 14 lessons, every one voiceover → exercise → voiceover → journal:

1. Nerves Aren't the Enemy (breathing, two quick inhales; asks when nerves hit)
2. From Fear to Fuel (reframe)
3. Remembering Your Why
4. Building Your Pre-Race Routine (5 time slots, night before to on the line)
5. Making Your Routine Stick
6. Know Your Goals (outcome / performance / process)
7. Build Your Roadmap (3 goals for this race)
8. Post-Race Reflection (went well / hard / next focus)
9. Cue Words That Work
10. See It Before You Run It (mental reps including the hard part)
11. Setting Your Own Expectations
12. When It Gets Hard
13. Your Personal Toolkit
14. Reflect & What's Next (note to read before next race; contains the 1:1 pitch)

- Exercise copy is verbatim. Don't paraphrase her lesson text.
- No bio facts about her are in the recordings. "M.A. Sport and Performance Psychology" appears only in the old mockup and is **unverified**. Her running background, where she's from, her quote and her off-track details are unknown: bracketed blanks.

---

## 7. Notes from the previous session (opinions, not requirements)

Everything above is from me or the repo. This section is the previous assistant's thinking. Overrule it freely.

**What went wrong**
- First attempt leaned on game-app habits: tinted section boxes, pill tags, gradients, glows, raised 3D buttons, scenery, too many yellows. It read as AI-made.
- The fix then stripped out so much color that it went flat. The middle is: neutral layout, one purple primary action per screen, color only on small marks that mean something.

**A color system that could work**: purple = brand and today; gold = races only; blue = calm / recovery; lavender = in-race practice; coral = hard moments; green = strengths / went well; orange = streak. Small dots, icons, node rims, thin ticks. Never section backgrounds. Image 2 grouped by lesson type, which was the part I liked.

**Design approach**
- Build from the real app: same theme tokens, type feel, card shapes and tab bar, so it reads as Relentless evolving. Radius around 8 to 14, hairline-divided lists in place of stacks of bubbles.
- The season map is the hardest screen and the one most worth several explorations. Let one thin path, spacing and typography carry it; meets are the only strong marks. Decide the journey metaphor ("areas") there.
- The initial mockup's best ideas: near view (tomorrow is one node, with lesson names) and far view (whole course in sections, meet at the end). Its weak points: cramped cards, floating labels, the eye's stick legs. If the eye marks the athlete's spot, drop the limbs.
- Use real lesson names and one consistent sample athlete, and mark sample data as sample.
- Check every screen for overlapping labels and clipped text; the map screens collided repeatedly.

**Suggested screens** (cut or merge as you like)
- Getting in: what you run (with sub-events) → meet Zoe → Zoe's short intro lesson (script would be a labeled draft) → where it slips → when nerves hit → strengths and what to work on → add meets (skippable) → training week (hard days, long run) → "here's what we heard", each answer tied to what it changes → season map reveal.
- Daily: home / road today → recall of their own cue word → mental rep including the hard part → lesson done + streak + tomorrow.
- Tools and meets: toolkit → race week → race morning note → post-race reflection → rebuild my road → off-season road.
- For Zoe: a one-page long-term track (phases, a typical training week, a race week, how 100 lessons might split, questions for her). A proposed split: 40 tool practice, 20 race weeks, 16 season phases, 24 runner needs. It's a proposal only.
- Internal only: current screens → pivot, marked keep / change / new / retire / decide.

**Questions worth putting to Zoe**: Does Unit 1 stay as is with new work starting at "what's next"? Does a repeating practice week plus a race week on each meet match how she coaches? How early does race prep start, and what about two meets close together? What does her off-season block look like? Which lessons are never skipped in a rebuild, and which depend on others? Her 3 to 5 intake questions? Is she OK with the app playing athletes' answers back? Her bio, degree and photo? The lesson 14 re-record?

**Risks to raise internally, not on Zoe's screens**
- 142 of 199 paying users (Nov 15 count) were on Grant's 30-Day Sprint, so "replace the app for everyone" removes it mid-program.
- Zoe's first batch was needed around mid-December for a pre-January launch. That is very close.
- Many of the athletes are minors, which matters for journals and any later AI.
- The PRD needs amending (fixed 30-day Grant program, single competition date, MAC decay, library rules) before any build.
- Reading Zoe's live coach profile from the database was blocked in the previous session, so it was never checked.
