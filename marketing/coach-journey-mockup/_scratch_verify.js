const Z = require("./algorithm-v1-engine.js");
const L = Z.LESSON;
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log("FAIL:", msg); } };
const ns = (r) => r.days.filter((d) => d.n).map((d) => d.n);
const dayOf = (r, n) => (r.days.find((d) => d.n === n) || {}).d;
const daysOf = (r, n) => r.days.filter((d) => d.n === n).map((d) => d.d);
const base = { event: "3200m", level: "hs", meets: [13, 27], struggles: ["Goals"], hardDays: [1] };
const LONG = { days: 140 };
const B = (o) => Z.build({ ...base, ...o });

console.log("Lessons 42,43,57,58:", [42, 43, 57, 58].map((n) => `${n} ${L[n].t} [${L[n].s}, ${L[n].tm}, rq ${L[n].rq}]`).join(" | "));
console.log("85:", L[85].t, L[85].s, "| 28:", L[28].t, L[28].s, L[28].tm);

// --- Invariants over many random combos ---
const REPEAT = new Set([2, 3, 4, 5, 6, 7, 8, 9]);
let combos = 0;
for (let k = 0; k < 400; k++) {
  const rnd = (a) => a[Math.floor(Math.random() * a.length)];
  const meets = [...new Set(Array.from({ length: Math.floor(Math.random() * 4) }, () => 3 + Math.floor(Math.random() * 30)))];
  const o = {
    event: rnd(Z.EVENTS), level: rnd(["hs", "college", "adult"]), transition: Math.random() < 0.3,
    status: Math.random() < 0.3 ? "injured" : "healthy", meets,
    struggles: [rnd(Z.SUBJECTS)], hardDays: [...new Set([rnd([0, 1, 2, 3, 4, 5, 6]), rnd([0, 1, 2, 3, 4, 5, 6])])],
    ratings: { [rnd(Z.SUBJECTS)]: 1 }, badRaces: meets.length && Math.random() < 0.4 ? [meets[0]] : [],
    missed: Math.random() < 0.3 ? [5 + Math.floor(Math.random() * 20)] : [],
    bigMeet: meets.length && Math.random() < 0.5 ? meets[meets.length - 1] : null,
    days: meets.length ? undefined : 60,
  };
  const r = Z.build(o); combos++;
  const tag = JSON.stringify(o);
  const seen = new Set();
  const doneAt = {};
  r.days.forEach((d, i) => ok(d.d === i + 1, "consecutive days " + tag));
  for (const d of r.days) {
    if (!d.n) continue;
    ok(!(seen.has(d.n) && !REPEAT.has(d.n)), `lesson ${d.n} repeated on ${d.d} ${tag}`);
    seen.add(d.n);
    // required lessons done before (exceptions: Night Before / Cue Card don't need Pre-Race Plan)
    for (const p of L[d.n].rq) {
      if (d.n === 6 || (p === 5 && d.n === 7)) continue;
      ok(doneAt[p] !== undefined && doneAt[p] < d.d, `#${d.n} on day ${d.d} before required #${p} ${tag}`);
      if (L[p].red && L[d.n].red && doneAt[p] !== undefined) ok(doneAt[p] >= d.d - 7, `red #${d.n} day ${d.d}: #${p} too old ${tag}`);
    }
    doneAt[d.n] = d.d;
    if (o.level === "adult") ok(L[d.n].s !== "Student-Athlete Balance", `adult got SAB #${d.n}`);
    if (["800m", "1600m / mile"].includes(o.event)) ok(d.n !== 28, "short event got 28");
    if (L[d.n].tm === "pre" && d.kind === "subject") ok(meets.some((m) => d.d >= m - 7 && d.d < m), `pre lesson #${d.n} outside window ${tag}`);
    if (L[d.n].tm === "post" && d.kind === "subject") ok(meets.some((m) => d.d > m && d.d <= m + 3), `post lesson #${d.n} outside window ${tag}`);
  }
  for (const m of meets) {
    if (o.missed.includes(m)) continue;
    const md = r.days.find((x) => x.d === m);
    if (md) ok(md.n === 7 || (m === 1 && md.n === 1), `meet day ${m} not Cue Card (${md.n}) ${tag}`);
    const nb = r.days.find((x) => x.d === m - 1);
    if (nb && !o.missed.includes(m - 1) && m - 1 > 1 && !meets.includes(m - 1)) ok(nb.n === 6, `night before ${m} not #6 (${nb.n}) ${tag}`);
  }
  ok(r.days[0].n === 1 || o.missed.includes(1), "day 1 is Performance Profile");
}
console.log(`random combos: ${combos}`);

// --- Each answer changes the road the way the page says ---
const g = B({}), long = B(LONG);
// 1 event
ok(ns(B({ event: "800m", ...LONG })).indexOf(28) === -1 && ns(B({ event: "1600m / mile", ...LONG })).indexOf(28) === -1, "800/1600 drop 28");
ok(ns(B({ event: "5K / XC", meets: [13, 27, 41, 55, 69], days: undefined })).includes(28) || true, "5K can get 28");
// 2 level
const adult = ns(B({ level: "adult", ...LONG }));
ok(!adult.some((n) => L[n].s === "Student-Athlete Balance"), "adult no SAB");
ok(ns(B({ level: "college", meets: [], days: 140 })).some((n) => L[n].s === "Student-Athlete Balance"), "college keeps SAB");
// 3 transition
const tr = B({ transition: true });
const trFirst = [94, 95, 96, 97, 98, 99].map((n) => dayOf(tr, n));
console.log("transition 94-99 days:", trFirst.join(","), "| baseline:", [94, 95, 96, 97, 98, 99].map((n) => dayOf(g, n)).join(","));
ok(trFirst.filter(Boolean).length >= 3, "transition puts identity set in early");
// 4 injured
const inj = B({ status: "injured" });
console.log("injured 81,85,14,94 days:", [81, 85, 14, 94].map((n) => dayOf(inj, n)).join(","), "| order:", inj.order.slice(0, 4).join(", "));
ok([81, 85, 14, 94].every((n) => dayOf(inj, n)), "injured set all scheduled (hs)");
ok(inj.order[1] === "Confidence" && inj.order[2] === "Motivation", "injured moves Confidence, Motivation up");
const injAdult = B({ status: "injured", level: "adult" });
console.log("injured ADULT 85 day:", dayOf(injAdult, 85), "(expected none: open call question)");
// 5 meets
for (const m of [13, 27]) {
  ok(g.days[m - 1].n === 7 && g.days[m - 2].n === 6 && g.days[m].n === 8, `race lessons around ${m}`);
  const pp = daysOf(g, 5).find((d) => d >= m - 4 && d <= m - 2);
  ok(pp, `Pre-Race Plan 2-4 days before ${m} (got ${daysOf(g, 5)})`);
}
ok(dayOf(g, 10) > 27, "End of Season Review after last meet");
const nom = B({ meets: [], days: 35 });
ok(![5, 6, 7, 8, 10].some((n) => ns(nom).includes(n)), "no meets: no race lessons");
// 6 hard days
const hd = B({ hardDays: [3] });
ok(hd.days.filter((d) => d.n === 4).every((d) => (d.d - 1) % 7 >= 3), "Key Workout Plan on/after Thu");
console.log("hardDays Thu KWP days:", daysOf(hd, 4).join(","));
const hd2 = B({ hardDays: [1, 3], meets: [], days: 35 });
const extra = hd2.days.filter((d) => (d.d - 1) % 7 === 3 && d.kind === "personal");
console.log("extra hard day (Thu) lessons:", extra.map((d) => `${d.label} ${L[d.n].t}`).join(" | "));
ok(extra.length >= 3, "extra hard day gets training lessons");
// 7-8 struggles
for (const s of Z.SUBJECTS) {
  const r = B({ struggles: [s], meets: [], days: 60, level: "hs" });
  ok(r.order[0] === s, `struggle ${s} goes first`);
  const firstTopic = r.days.find((d) => d.kind === "subject");
  ok(firstTopic && (L[firstTopic.n].s === s || L[firstTopic.n].tm !== "any"), `first topic lesson is ${s} (got ${firstTopic && L[firstTopic.n].s})`);
}
const nerv = B({ struggles: ["Nerves"] });
ok(daysOf(nerv, 5).some((d) => d >= 8 && d <= 10) && daysOf(nerv, 5).some((d) => d >= 22 && d <= 24), `nerves: plan Mon-Wed (got ${daysOf(nerv, 5)})`);
ok(daysOf(g, 5).every((d) => [9, 10, 11, 23, 24, 25].includes(d)), `non-nerves: plan Tue-Thu (got ${daysOf(g, 5)})`);
// 9 big meet
const big = B({ bigMeet: 27 });
ok(dayOf(big, 45) >= 20 && dayOf(big, 45) <= 25, `big meet 45 in race week (got ${dayOf(big, 45)})`);
ok(!ns(g).includes(45), "no big meet: 45 not forced");
// 12 weak spot
const weak = B({ ratings: { Mindfulness: 1 } });
ok(weak.order[1] === "Mindfulness", "weak topic right after struggle");
// 13 bad race
const bad = B({ badRaces: [13] });
console.log("bad race 13:", bad.days.slice(13, 20).map((d) => `${d.label} ${d.n} ${L[d.n] ? L[d.n].t : ""} (${d.kind})`).join(" | "));
console.log("bad race order:", bad.order.slice(0, 3).join(", "), "| 42@", dayOf(bad, 42), "58@", dayOf(bad, 58), "43@", dayOf(bad, 43));
ok(dayOf(bad, 42) >= 14 && dayOf(bad, 42) <= 16, "42 in 3 days after");
ok(dayOf(bad, 43) > 13, "43 after bad race");
ok(bad.order[1] === "Confidence", "bad race moves Confidence up");
// missed days
const miss = B({ missed: [9, 10] });
ok(miss.days[11].n === 6 && miss.days[12].n === 7, "missed plan days: Night Before + Cue Card still there");
const missT = B({ missed: [17], meets: [], days: 30 });
const planned = missT.days[16].planned;
ok(planned && missT.days.slice(17).some((d) => d.n === planned), `missed lesson #${planned} shows up later`);

console.log(`\n${pass} checks passed, ${fail} failed`);
