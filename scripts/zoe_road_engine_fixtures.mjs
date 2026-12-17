// Generates supabase/functions/_shared/road/fixtures/prototype_cases.json by running the
// browser prototype (marketing/coach-journey-mockup/algorithm-v1-engine.js) over many scenarios.
// Usage (repo root): node scripts/zoe_road_engine_fixtures.mjs
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const protoPath = path.join(root, "marketing", "coach-journey-mockup", "algorithm-v1-engine.js");
const outPath = path.join(root, "supabase", "functions", "_shared", "road", "fixtures", "prototype_cases.json");

const require = createRequire(import.meta.url);
const Z = require(protoPath);

// The prototype only exports some data. Load a second copy that also exposes the private constants,
// so the Deno tests can prove catalog.ts matches the prototype constant-for-constant.
const src = fs.readFileSync(protoPath, "utf8");
const patched = src.replace(
  "const api = {",
  "const api = { SHORT_EVENTS, WORKOUT, INJURY, TRANSITION, BAD_RACE_POST, BAD_RACE_NEXT, SAME_WINDOW, POST_DAYS,",
);
if (patched === src) throw new Error("could not patch prototype api export");
const mod = { exports: {} };
new Function("module", patched).call({}, mod);
const P = mod.exports;

const catalog = {
  SUBJECTS: Z.SUBJECTS,
  STRUGGLES: Z.STRUGGLES,
  AREAS: Z.AREAS,
  EVENTS: Z.EVENTS,
  SHORT_EVENTS: P.SHORT_EVENTS,
  WORKOUT: P.WORKOUT,
  INJURY: P.INJURY,
  TRANSITION: P.TRANSITION,
  BAD_RACE_POST: P.BAD_RACE_POST,
  BAD_RACE_NEXT: P.BAD_RACE_NEXT,
  SAME_WINDOW: P.SAME_WINDOW,
  POST_DAYS: P.POST_DAYS,
  LESSON: Z.LESSON,
};

// The page's demo defaults (algorithm-v1.html).
const demo = {
  event: "3200m",
  level: "hs",
  status: "healthy",
  transition: false,
  meets: [13, 27],
  hardDays: [1],
  struggles: ["Nerves"],
};

const named = [
  ["demo defaults", demo],
  ["no meets (60 days)", { ...demo, meets: [], days: 60 }],
  ["no meets, long (140 days)", { ...demo, meets: [], days: 140, struggles: [] }],
  ["injured", { ...demo, status: "injured" }],
  ["injured adult (85 excluded)", { ...demo, status: "injured", level: "adult" }],
  ["transition", { ...demo, transition: true }],
  ["transition + injured", { ...demo, transition: true, status: "injured" }],
  ["adult + 800m", { ...demo, level: "adult", event: "800m" }],
  ["college 1600m", { ...demo, level: "college", event: "1600m / mile", meets: [], days: 100 }],
  ["several hard days Mon/Wed/Fri", { ...demo, hardDays: [0, 2, 4] }],
  ["hard day Thu", { ...demo, hardDays: [3] }],
  ["hard days Tue+Thu, no meets", { ...demo, hardDays: [1, 3], meets: [], days: 35 }],
  ["big meet", { ...demo, bigMeet: 27 }],
  ["big meet is first meet", { ...demo, bigMeet: 13 }],
  ["a bad race", { ...demo, badRaces: [13] }],
  ["bad race on last meet", { ...demo, badRaces: [27] }],
  ["two meets within 7 days", { ...demo, meets: [13, 18] }],
  ["back-to-back meets", { ...demo, meets: [13, 14] }],
  ["meets in week 1", { ...demo, meets: [3, 6] }],
  ["meet on day 1", { ...demo, meets: [1, 15] }],
  ["meet on day 2", { ...demo, meets: [2, 16] }],
  ["ratings (weak topics)", { ...demo, ratings: { Mindfulness: 1, Goals: 2, Nerves: 5, Identity: 1 } }],
  ["multiple struggles", { ...demo, struggles: ["Goals", "Nerves", "Identity", "Mindfulness"] }],
  ["no struggles", { ...demo, struggles: [] }],
  ["5K + nerves + big + bad", { ...demo, event: "5K / XC", meets: [10, 24, 38], bigMeet: 38, badRaces: [24] }],
  ["missed days before a meet", { ...demo, missed: [9, 10] }],
  ["missed meet-day cards", { ...demo, missed: [12, 13] }],
  ["missed mid-road, no meets", { ...demo, meets: [], days: 30, missed: [17] }],
  ["missed Day 1", { ...demo, missed: [1] }],
  ["missed several, bad race", { ...demo, badRaces: [13], missed: [14, 15, 20] }],
  ["missed Post Race day", { ...demo, missed: [14] }],
];

// Seeded PRNG so the generated file is reproducible.
function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261210);
const pick = (a) => a[Math.floor(rand() * a.length)];

const randomScenarios = [];
for (let k = 0; k < 40; k++) {
  const nMeets = Math.floor(rand() * 4);
  const meets = [...new Set(Array.from({ length: nMeets }, () => 3 + Math.floor(rand() * 30)))].sort((a, b) => a - b);
  const o = {
    event: pick(Z.EVENTS),
    level: pick(["hs", "college", "adult"]),
    transition: rand() < 0.3,
    status: rand() < 0.3 ? "injured" : "healthy",
    meets,
    struggles: [...new Set([pick(Z.SUBJECTS), pick(Z.SUBJECTS)].slice(0, 1 + Math.floor(rand() * 2)))],
    hardDays: [...new Set([pick([0, 1, 2, 3, 4, 5, 6]), pick([0, 1, 2, 3, 4, 5, 6])])],
    ratings: { [pick(Z.SUBJECTS)]: 1 + Math.floor(rand() * 5) },
    badRaces: meets.length && rand() < 0.4 ? [meets[0]] : [],
    bigMeet: meets.length && rand() < 0.5 ? meets[meets.length - 1] : null,
    missed: rand() < 0.35 ? [5 + Math.floor(rand() * 20), 5 + Math.floor(rand() * 25)] : [],
  };
  if (!meets.length) o.days = 60;
  randomScenarios.push([`random #${k + 1}`, o]);
}

const cases = [...named, ...randomScenarios].map(([name, opts]) => {
  const r = Z.build(opts);
  return {
    name,
    opts,
    order: r.order,
    meets: r.meets,
    bigMeet: r.bigMeet,
    days: r.days.map((x) => {
      if (x.kind === "missed") return { d: x.d, n: null, kind: "missed", planned: x.planned };
      if (!x.n) return { d: x.d, n: null, kind: "free" };
      return { d: x.d, n: x.n, kind: x.kind || "subject", why: x.why, ...(x.instead ? { instead: x.instead } : {}) };
    }),
  };
});

fs.mkdirSync(path.dirname(outPath), { recursive: true });
const body = `{"catalog":${JSON.stringify(catalog)},\n"cases":[\n${cases.map((c) => JSON.stringify(c)).join(",\n")}\n]}\n`;
fs.writeFileSync(outPath, body);
console.log(`wrote ${cases.length} scenarios (${named.length} named, ${randomScenarios.length} random) -> ${path.relative(root, outPath)}`);
