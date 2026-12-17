// Zoe Road v1 scheduler (plan prototype, not app code).
(function (root) {
  // Zoe's order of importance (Dec 9 email).
  const SUBJECTS = [
    "Goals", "Controllables", "Present Moment + Focus", "Self-Talk", "Nerves",
    "Pressure + Expectations", "Confidence", "Routines", "Resilience", "Motivation",
    "Identity", "Student-Athlete Balance", "Visualization", "Mindfulness",
  ];

  // [number, title, subject, timing, required lessons, red "same time window"]
  // timing: any | pre (7 days before a meet) | post (3 days after) | sow (Mon-Wed) | core
  const ROWS = [
    [1, "Performance Profile", "Core", "core", []],
    [2, "Set Your Week", "Core", "core", [11, 15]],
    [3, "End of Week Reflection", "Core", "core", [2]],
    [4, "Key Workout Plan", "Core", "core", [62]],
    [5, "Pre-Race Plan", "Core", "core", [53], 1],
    [6, "Night Before Race Check-in", "Core", "core", [5, 11], 1],
    [7, "Race Morning Cue Card", "Core", "core", [5], 1],
    [8, "Post Race Reflection", "Core", "core", []],
    [9, "Topic Rating + Reflection", "Core", "core", []],
    [10, "End of Season Review", "Core", "core", [3, 16]],
    [11, "Intro to Goals", "Goals", "any", []],
    [12, "Goal Roadmap", "Goals", "any", [11]],
    [13, "If-then Plans", "Goals", "any", [11]],
    [14, "The Power of Adjusting", "Goals", "any", [11]],
    [15, "Process Goals for Training", "Goals", "any", [11]],
    [16, "Reflect on Goals", "Goals", "any", [3, 11]],
    [17, "What's in your Control?", "Controllables", "any", []],
    [18, "Letting go of Uncontrollables", "Controllables", "any", [17]],
    [19, "Race Day Controllables", "Controllables", "pre", [17, 18]],
    [20, "Training Controllables", "Controllables", "any", [17]],
    [21, "When things go wrong", "Controllables", "any", [17]],
    [22, "Be where your feet are", "Present Moment + Focus", "any", []],
    [23, "The Power of Noticing", "Present Moment + Focus", "any", [22]],
    [24, "Internal vs. External Focus", "Present Moment + Focus", "any", [22]],
    [25, "Set a Focus for Training", "Present Moment + Focus", "any", [22]],
    [26, "Staying Present During a Race", "Present Moment + Focus", "any", [22, 24]],
    [27, "Refocus after Distraction", "Present Moment + Focus", "any", [22, 23]],
    [28, "Mile Check-in", "Present Moment + Focus", "any", [22]],
    [29, "Focus Plan for Workouts", "Present Moment + Focus", "sow", [22]],
    [30, "Next Step", "Present Moment + Focus", "any", [27]],
    [31, "Nerves aren't the enemy", "Nerves", "any", []],
    [32, "Fear to Fuel", "Nerves", "any", [31]],
    [33, "Managing Week of Race Nerves", "Nerves", "pre", [31], 1],
    [34, "Nerves on the Line", "Nerves", "pre", [31], 1],
    [35, "What's your Level?", "Nerves", "any", [31]],
    [36, "Reset Breath", "Nerves", "any", []],
    [37, "Reframe Practice", "Nerves", "any", [32]],
    [38, "Adding Pressure to Practice", "Nerves", "any", [36, 37]],
    [39, "Putting it Together", "Nerves", "any", [36, 37]],
    [40, "What is Pressure?", "Pressure + Expectations", "any", []],
    [41, "Expectations", "Pressure + Expectations", "any", [40]],
    [42, "Bad Race? Now What?", "Pressure + Expectations", "post", []],
    [43, "Comparison is the Thief of Joy", "Pressure + Expectations", "any", []],
    [44, "Make your training count", "Pressure + Expectations", "any", [40]],
    [45, "Create your Pressure Plan", "Pressure + Expectations", "pre", [40, 41]],
    [46, "Do you know where confidence comes from?", "Confidence", "any", []],
    [47, "Evidence Bank", "Confidence", "any", [46]],
    [48, "Trust your Training", "Confidence", "any", [46]],
    [49, "Can you be confident without the perfect race?", "Confidence", "any", [46], 1],
    [50, "Bouncing Back", "Confidence", "post", [49], 1],
    [51, "Practice finding proof", "Confidence", "any", [47]],
    [52, "You vs. You", "Confidence", "any", [46]],
    [53, "Intro Routine", "Routines", "any", []],
    [54, "Making Routine Stick", "Routines", "any", [53]],
    [55, "Mental Reps Matter", "Routines", "any", [54]],
    [56, "Routines In Training", "Routines", "any", [53]],
    [57, "Routines after Races", "Routines", "post", [53], 1],
    [58, "Mentally Detaching from races", "Routines", "post", [57], 1],
    [59, "Your Inner Dialogue", "Self-Talk", "any", []],
    [60, "Are you aware of your self-talk?", "Self-Talk", "any", [59]],
    [61, "Types of Self-Talk", "Self-Talk", "any", [59]],
    [62, "Cue Words", "Self-Talk", "any", []],
    [63, "Cue Word Rep", "Self-Talk", "any", [62]],
    [64, "Thought Swap", "Self-Talk", "any", [60]],
    [65, "Self-Talk in Training", "Self-Talk", "any", [62]],
    [66, "What are Mental Reps?", "Visualization", "any", []],
    [67, "Imagery Increases Confidence", "Visualization", "any", [66]],
    [68, "Imagery for race day", "Visualization", "pre", [66]],
    [69, "Imagery with Box Breathing", "Visualization", "any", [66, 92]],
    [70, "Imagery with Deep Belly Breathing", "Visualization", "any", [66, 93]],
    [71, "How would visualization help with training?", "Visualization", "any", [66]],
    [72, "What is your \"Why\"?", "Motivation", "any", []],
    [73, "Motivation vs. Discipline", "Motivation", "any", []],
    [74, "Quality Rep vs. Going through the motions", "Motivation", "any", []],
    [75, "Low Energy Days", "Motivation", "any", [73]],
    [76, "Show up with a plan", "Motivation", "sow", []],
    [77, "\"Why\" rep", "Motivation", "any", [72]],
    [78, "Purpose in Easy Days", "Motivation", "any", [76]],
    [79, "Comfort Zone", "Resilience", "any", []],
    [80, "Segmenting", "Resilience", "any", []],
    [81, "Setbacks: Injury, Illness, Time Off", "Resilience", "any", []],
    [82, "Plateaus", "Resilience", "any", []],
    [83, "Practicing for Tough Moments", "Resilience", "any", [79, 80]],
    [84, "Balance is Key", "Student-Athlete Balance", "sow", []],
    [85, "Leaning on your Support", "Student-Athlete Balance", "any", []],
    [86, "Plan out your week", "Student-Athlete Balance", "sow", [84]],
    [87, "Wind down routine", "Student-Athlete Balance", "any", []],
    [88, "Your go to Calm", "Mindfulness", "any", []],
    [89, "Meditation", "Mindfulness", "any", []],
    [90, "Body Scan and Progressive Muscle Relaxation", "Mindfulness", "any", []],
    [91, "Mindful Walk + Yoga", "Mindfulness", "any", []],
    [92, "Box Breathing Rep", "Mindfulness", "any", []],
    [93, "Deep Belly Breathing Rep", "Mindfulness", "any", []],
    [94, "Who are you outside of running?", "Identity", "any", []],
    [95, "Values", "Identity", "any", []],
    [96, "Separating Self-Worth + Results", "Identity", "any", [94]],
    [97, "Burnout", "Identity", "any", []],
    [98, "Transitions/End of Sport", "Identity", "any", [94]],
    [99, "Team Dynamics/Communication", "Identity", "any", []],
    [100, "Identity Letter", "Identity", "any", [94, 95]],
  ];

  // Onboarding struggle options -> topic. Phrases are Zoe's own examples (Dec 9 email), one per topic.
  const STRUGGLES = [
    ["I don't know what I am working toward", "Goals"],
    ["I kept thinking what if...", "Controllables"],
    ["One mistake and I give up", "Present Moment + Focus"],
    ["I'm hard on myself", "Self-Talk"],
    ["I can't sleep the night before", "Nerves"],
    ["I don't want to let coaches/parents/team down", "Pressure + Expectations"],
    ["I don't belong here", "Confidence"],
    ["It changes every race", "Routines"],
    ["I fall apart late", "Resilience"],
    ["I'm just going through the motions", "Motivation"],
    ["Running is everything", "Identity"],
    ["I am so overwhelmed", "Student-Athlete Balance"],
    ["I replay bad races", "Visualization"],
    ["I can't calm down", "Mindfulness"],
  ];
  // Proposed: broad first step of the struggle question. Every topic is in exactly one area.
  const AREAS = [
    ["Before races", ["Nerves", "Pressure + Expectations", "Routines", "Controllables"]],
    ["During races", ["Present Moment + Focus", "Self-Talk", "Resilience"]],
    ["Believing in myself", ["Confidence", "Visualization", "Identity"]],
    ["Training and everyday life", ["Goals", "Motivation", "Student-Athlete Balance", "Mindfulness"]],
  ];
  const EVENTS = ["800m", "1600m / mile", "3200m", "5K / XC", "10K+"];
  const SHORT_EVENTS = ["800m", "1600m / mile"];
  // Lessons built around a training session (by sheet description).
  const WORKOUT = [15, 20, 25, 29, 44, 52, 56, 65, 71, 74, 83];
  // Zoe's Dec 9 email: lesson sets to prioritize.
  const INJURY = [81, 85, 14, 94];          // + Confidence and Motivation topics move up
  const TRANSITION = [94, 95, 96, 97, 98, 99];
  const BAD_RACE_POST = [42, 58];           // inside the 3 post-race days
  const BAD_RACE_NEXT = [43];               // + Confidence topic moves up

  const LESSON = {};
  ROWS.forEach(([n, t, s, tm, rq, red]) => (LESSON[n] = { n, t, s, tm, rq, red: !!red }));
  const BY_SUBJECT = {};
  SUBJECTS.forEach((s) => (BY_SUBJECT[s] = ROWS.filter((r) => r[2] === s).map((r) => r[0])));

  const SAME_WINDOW = 7; // red lessons: required lesson must be done within the last 7 days
  const POST_DAYS = 3;   // post-race = within 3 days after the meet
  const DAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

  function build(opts) {
    const meets = [...new Set(opts.meets || [])].sort((a, b) => a - b);
    const missed = new Set(opts.missed || []);
    const struggles = opts.struggles || [];
    const hardDays = (opts.hardDays && opts.hardDays.length ? opts.hardDays : [1]).slice().sort((a, b) => a - b);
    const hard = hardDays[0];
    const ratings = opts.ratings || {};
    const badRaces = opts.badRaces || [];
    const injured = opts.status === "injured";
    const transition = !!opts.transition;
    // "zoe": Night Before is never dropped and race cards don't need a fresh plan.
    // "swap": a missing Pre-Race Plan takes the Night Before day (Rahul, Dec 10 a.m.).
    const nbRule = opts.nightBefore || "zoe";
    const nervesEarly = struggles.includes("Nerves");
    const boost = [];
    if (injured) boost.push(...INJURY);
    if (transition) boost.push(...TRANSITION);
    const moveUp = [];
    if (injured) moveUp.push("Confidence", "Motivation");
    if (badRaces.length) moveUp.push("Confidence");

    const excluded = new Set();
    if (SHORT_EVENTS.includes(opts.event)) excluded.add(28);
    if (opts.level === "adult") BY_SUBJECT["Student-Athlete Balance"].forEach((n) => excluded.add(n));
    const lessonsOf = (s) => BY_SUBJECT[s].filter((n) => !excluded.has(n));

    const rest = SUBJECTS.filter((s) => !struggles.includes(s))
      .map((s, i) => [s, i])
      .sort((a, b) => (ratings[a[0]] || 3) - (ratings[b[0]] || 3) || a[1] - b[1])
      .map((x) => x[0]);
    const first = SUBJECTS.filter((s) => struggles.includes(s));
    const order = [...first, ...moveUp.filter((s) => !first.includes(s)), ...rest.filter((s) => !moveUp.includes(s))]
      .filter((s, i, a) => a.indexOf(s) === i && lessonsOf(s).length);
    const last = meets.length ? meets[meets.length - 1] : null;
    const horizon = opts.days || (last ? last + 10 : 28);

    const lastDone = {};
    const weekDone = {};
    const rated = {};
    const ratingQ = [];
    let eosDone = false;
    let ptr = 0;
    const days = [];

    const wk = (d) => Math.floor((d - 1) / 7);
    const wd = (d) => (d - 1) % 7;
    const inPre = (d) => meets.some((m) => d >= m - SAME_WINDOW && d <= m - 1);
    const inPost = (d) => meets.some((m) => d >= m + 1 && d <= m + POST_DAYS);
    const done = (n) => lastDone[n] !== undefined;

    function inWindow(n, d) {
      const tm = LESSON[n].tm;
      if (tm === "pre") return inPre(d);
      if (tm === "post") return inPost(d);
      if (tm === "sow") return wd(d) <= 2;
      return true;
    }
    function satisfied(p, forN, d) {
      // Zoe: Night Before is never dropped; the Cue Card shows even with no Pre-Race Plan.
      if (nbRule === "zoe" && (forN === 6 || (forN === 7 && p === 5))) return true;
      if (!done(p)) return false;
      if (LESSON[p].red && LESSON[forN].red) return lastDone[p] >= d - SAME_WINDOW;
      return true;
    }
    // A blocked lesson is replaced by its first missing required lesson.
    function resolve(n, d) {
      for (const p of LESSON[n].rq) if (!satisfied(p, n, d)) return resolve(p, d);
      return n;
    }

    function queuePick(d) {
      if (boost.length) {
        const n = boost.find((x) => !done(x) && !excluded.has(x));
        if (n) return { n, why: INJURY.includes(n) && injured ? "Injured / coming back: Zoe's setback set" : "In a transition: Zoe's identity set", kind: "personal" };
      }
      for (const m of badRaces) {
        if (d > m) {
          const n = BAD_RACE_NEXT.find((x) => !done(x));
          if (n) return { n, why: "Bad race: Zoe's follow-up", kind: "personal" };
        }
      }
      if (hardDays.includes(wd(d))) {
        const cands = order.flatMap((s) => lessonsOf(s).filter((x) => WORKOUT.includes(x) && !done(x) && inWindow(x, d)));
        const n = cands.find((x) => resolve(x, d) === x) || cands[0];
        if (n) return { n, why: "Hard workout day: a lesson built around training", kind: "personal" };
      }
      for (let i = 0; i <= Math.min(ptr, order.length - 1); i++) {
        const s = order[i];
        for (const n of lessonsOf(s)) {
          if (!done(n) && LESSON[n].tm !== "any" && LESSON[n].tm !== "sow" && inWindow(n, d)) {
            return { n, why: LESSON[n].tm === "pre" ? "Race-week lesson: only shows in the 7 days before a meet" : "Post-race lesson: only shows in the 3 days after a meet" };
          }
        }
      }
      while (ptr < order.length) {
        const s = order[ptr];
        const rem = lessonsOf(s).filter((n) => !done(n));
        const now = rem.find((n) => inWindow(n, d));
        if (now) {
          let why = `${s}: next in Zoe's order`;
          if (struggles.includes(s)) why = `${s}: they picked this struggle`;
          else if (moveUp.includes(s)) why = `${s}: moved up (${injured ? "injury" : "bad race"})`;
          else if (ratings[s] && ratings[s] < 3) why = `${s}: a weak spot on their Day 1 Performance Profile`;
          return { n: now, why };
        }
        ptr++;
      }
      return null;
    }

    function plan(d) {
      const w = wk(d);
      const c = [];
      if (d === 1) c.push({ n: 1, why: "Day 1 is always Performance Profile", kind: "first" });
      for (const m of meets) {
        if (d === m) c.push({ n: 7, why: done(5) ? "Meet day" : "Meet day: no card yet, so they write it this morning", kind: "race" });
        if (d === m - 1) c.push({ n: 6, why: "Night before the meet", kind: "race" });
      }
      for (const m of meets) {
        if (d >= m + 1 && d <= m + POST_DAYS && !(lastDone[8] >= m + 1)) {
          c.push({ n: 8, why: d === m + 1 ? "Day after the meet" : "Post Race slid (allowed up to 3 days after)", kind: "race" });
        }
      }
      for (const m of badRaces) {
        if (d >= m + 1 && d <= m + POST_DAYS && lastDone[8] >= m + 1) {
          const n = BAD_RACE_POST.find((x) => !(lastDone[x] >= m + 1));
          if (n) c.push({ n, why: "Post Race said it went badly", kind: "personal" });
        }
      }
      if (last && d > last && !eosDone && (lastDone[8] >= last + 1 || d > last + POST_DAYS)) {
        c.push({ n: 10, why: "Last meet is done: season review", kind: "race" });
      }
      for (const m of meets) {
        const [lo, hi] = nervesEarly ? [5, 3] : [4, 2];
        if (d >= m - lo && d <= m - hi && !(lastDone[5] >= m - SAME_WINDOW)) {
          c.push({ n: 5, why: nervesEarly ? "Earlier for Nerves athletes (Mon-Wed for a Saturday meet)" : "2-4 days before the meet (Tue-Thu for a Saturday meet)", kind: "race" });
        }
        if (m === opts.bigMeet && d >= m - SAME_WINDOW && d <= m - 2 && !(lastDone[45] >= m - 2 * SAME_WINDOW)) {
          c.push({ n: 45, why: "Their biggest meet: Create your Pressure Plan", kind: "personal" });
        }
      }
      if (ratingQ.length) c.push({ n: 9, why: `Finished every ${ratingQ[0]} lesson`, kind: "rating", subj: ratingQ[0] });
      if (!weekDone[`${w}:2`]) c.push({ n: 2, why: wd(d) === 0 ? "Start of the week" : "Set Your Week slid from Monday", kind: "weekly" });
      if (wd(d) >= hard && !weekDone[`${w}:4`]) c.push({ n: 4, why: wd(d) === hard ? "Their hard workout day" : "Key Workout Plan slid from the hard workout day", kind: "weekly" });
      if (wd(d) === 6 && !weekDone[`${w}:3`]) c.push({ n: 3, why: "End of the week", kind: "weekly" });

      if (c.length) {
        const top = c[0];
        const r = resolve(top.n, d);
        if (r !== top.n) {
          return { n: r, kind: "swap", why: `Moved in: ${LESSON[top.n].t} requires it`, instead: top.n };
        }
        return top;
      }
      const q = queuePick(d);
      if (!q) return null;
      const r = resolve(q.n, d);
      if (r !== q.n) return { n: r, kind: "swap", why: `Moved in: ${LESSON[q.n].t} requires it`, instead: q.n };
      return { kind: "subject", ...q };
    }

    for (let d = 1; d <= horizon; d++) {
      const p = plan(d);
      const label = `${DAY[wd(d)]} ${d}`;
      if (missed.has(d)) {
        days.push({ d, label, kind: "missed", planned: p ? p.n : null });
        continue;
      }
      if (!p) {
        days.push({ d, label, kind: "free" });
        continue;
      }
      const n = p.n;
      lastDone[n] = d;
      if (n === 2 || n === 3 || n === 4) weekDone[`${wk(d)}:${n}`] = true;
      if (n === 9) rated[ratingQ.shift()] = true;
      if (n === 10) eosDone = true;
      days.push({ d, label, ...p, meet: meets.includes(d) });
      for (const s of SUBJECTS) {
        if (!rated[s] && !ratingQ.includes(s) && lessonsOf(s).length && lessonsOf(s).every(done)) ratingQ.push(s);
      }
      if (eosDone) break;
    }
    return { days, order, meets, bigMeet: meets.includes(opts.bigMeet) ? opts.bigMeet : null };
  }

  const api = { build, LESSON, SUBJECTS, DAY, STRUGGLES, AREAS, EVENTS };
  if (typeof module !== "undefined") module.exports = api;
  else root.ZoeRoad = api;
})(this);
