// Marathon travel model: the approved travel prototype (build-travel.mjs + parts-travel/runtime.js) as data.
// Static art = parts-travel/env-static.mjs + the road (clipped at the finish by the app); the moving parts (dashes,
// roadside props, water glints, finish band) are described here and drawn per frame by the app.
import * as u from '../parts/util.mjs';
import * as MarathonRoad from '../parts/marathon-road.mjs';
import * as EnvStatic from './env-static.mjs';
import { makeRoad } from '../parts-flip/road-model.mjs';
import { ROWS, rowY, MAP, makeRail, retime, r1 as rr, pchip } from './common.mjs';
import { minify, svgDoc, lint, sprite } from './svg-min.mjs';

const { r1, rng, C } = u;

export function build() {
  const R = makeRoad({ id: 'travel', travelled: 'far', todayY: 162 });
  const ctx = { B: R, done: false, u };
  const env = EnvStatic.background(ctx);
  const bed = `<path d="${R.band(-1.15, 1.32, R.Y_START, R.Y_END + 4)}" fill="#222936"/>`;
  const sidewalks = `<path d="${R.band(1.0, 1.24, R.Y_START, R.Y_END + 4)}${R.band(-1.24, -1.0, R.Y_START, R.Y_END + 4)}" fill="#343B4A"/>
        <path d="${R.band(1.22, 1.26, R.Y_START, R.Y_END + 6)}${R.band(-1.26, -1.22, R.Y_START, R.Y_END + 6)}" fill="#1B202A"/>`;
  const roadDetails = MarathonRoad.roadDetails(ctx);
  const bgSvg = svgDoc(minify(env + bed));
  const roadSvg = svgDoc(minify(`${sidewalks}${R.base}${roadDetails}`));
  lint('marathon bg', bgSvg); lint('marathon road', roadSvg);

  /* ---- geometry: rails are linear in k for this road, so five of them describe every lateral position */
  const KS = [-6, -2, 0, 2, 6];
  const rails = KS.map(k => makeRail(k, y => R.offset(y, k)));
  const scale = Array.from({ length: ROWS.n }, (_, i) => rr(R.scale(rowY(i)) * 1000) / 1000);
  // road edge table for label placement: left-most / right-most x of the road + shoulder (k = +-1.04) for each scene row
  const RW = 640, LO = new Array(RW).fill(Infinity), HI = new Array(RW).fill(-Infinity);
  for (let y = 20; y < 620; y += 0.5) for (const s of [-1.04, 1.04]) {
    const [x, yy] = R.offset(y, s), r = Math.round(yy);
    if (r >= 0 && r < RW) { if (x < LO[r]) LO[r] = x; if (x > HI[r]) HI[r] = x; }
  }
  for (let pass = 0; pass < 2; pass++) for (let r = 1; r < RW - 1; r++) {
    if (!isFinite(LO[r])) { LO[r] = Math.min(LO[r - 1], LO[r + 1]); HI[r] = Math.max(HI[r - 1], HI[r + 1]); }
  }

  /* ---- sprites (canonical drawings, as in build-travel.mjs) */
  const sprites = [];
  const addSprite = (inner, bbox, pad, core) => { sprites.push(sprite(inner, bbox, pad, core)); return sprites.length - 1; };
  const lampGrad = `<defs><radialGradient id="lg"><stop offset="0" stop-color="${C.cream}" stop-opacity="0.18"/><stop offset="0.48" stop-color="${C.cream}" stop-opacity="0.05"/><stop offset="1" stop-color="${C.cream}" stop-opacity="0"/></radialGradient></defs>`;
  const lamp = 'url(#lg)';
  const t = rng(41);
  function treeInner(h) {                  // same generator and rng order as the original park trees; base at (0,0)
    let d = '';
    let x0b = 0, x1b = 0, y0b = 0;
    const grow = (x0, y0, ang, len, wdt, depth) => {
      const x1 = x0 + Math.sin(ang) * len, y1 = y0 - Math.cos(ang) * len;
      d += `<path d="M${r1(x0)} ${r1(y0)}L${r1(x1)} ${r1(y1)}" stroke="#34414A" stroke-width="${r1(wdt)}" stroke-linecap="round"/>`;
      x0b = Math.min(x0b, x1 - wdt); x1b = Math.max(x1b, x1 + wdt); y0b = Math.min(y0b, y1 - wdt);
      if (depth === 0) return;
      const n = depth > 2 ? 2 : 2 + (t() < 0.5 ? 1 : 0);
      for (let i = 0; i < n; i++) {
        const a = ang + (i - (n - 1) / 2) * (0.5 + t() * 0.25) + (t() - 0.5) * 0.2;
        grow(x1, y1, a, len * (0.62 + t() * 0.14), wdt * 0.62, depth - 1);
      }
    };
    grow(0, 0, (t() - 0.5) * 0.1, h * 0.34, Math.max(1, h * 0.045), 4);
    const inner = `<ellipse cx="0" cy="0" rx="${r1(h * 0.28)}" ry="${r1(h * 0.07)}" fill="#111816" fill-opacity="0.7"/>${d}`;
    return { inner, bbox: [Math.min(x0b, -h * 0.28), y0b, Math.max(x1b, h * 0.28), h * 0.07], core: [Math.min(x0b, -h * 0.28), y0b, Math.max(x1b, h * 0.28), 0] };
  }
  function tree(h) { const { inner, bbox, core } = treeInner(h); return addSprite(inner, bbox, 1.5, core); }
  // three bare trees (the same ones as before): [reference row, height at that row]
  const treeSpr = [[193, 40], [172, 26], [276, 50]].map(([row, h]) => ({ row, sprite: tree(h) }));
  // a grove: 2-3 trees in a row with a clear gap between the crowns, one sprite (drawn after the singles so their rng order is unchanged)
  const grove = hs => {
    const ts = [];
    let cursor = 0;
    hs.forEach(([h, oy], i) => {
      const g = treeInner(h);
      const ox = i === 0 ? 0 : cursor - g.bbox[0] + 14;
      ts.push({ inner: `<g transform="translate(${r1(ox)} ${oy})">${g.inner}</g>`, x0: ox + g.bbox[0], x1: ox + g.bbox[2], y0: oy + g.bbox[1], y1: oy + g.bbox[3] });
      cursor = ox + g.bbox[2];
    });
    const mid = (ts[0].x0 + ts[ts.length - 1].x1) / 2;
    const y0 = Math.min(...ts.map(x => x.y0)), y1 = Math.max(...ts.map(x => x.y1));
    return addSprite(`<g transform="translate(${r1(-mid)} 0)">${ts.map(x => x.inner).join('')}</g>`, [ts[0].x0 - mid, y0, ts[ts.length - 1].x1 - mid, y1], 1.5, [ts[0].x0 - mid, y0, ts[ts.length - 1].x1 - mid, 0]);
  };
  const groveA = grove([[58, 0], [66, 4], [56, -2]]);
  const groveB = grove([[62, 0], [54, 3]]);
  // a park bench: slatted seat, back rest, two legs
  const bench = addSprite(`<ellipse cx="0" cy="1" rx="19" ry="3.2" fill="#0E1118" fill-opacity="0.55"/><rect x="-16" y="-17" width="32" height="2.4" rx="1" fill="#47536A"/><rect x="-16" y="-12.4" width="32" height="3.6" rx="1.2" fill="#3A4558"/><rect x="-14.6" y="-9" width="2.2" height="9" fill="#2C3442"/><rect x="12.4" y="-9" width="2.2" height="9" fill="#2C3442"/><rect x="-15" y="-17" width="1.8" height="8" fill="#2C3442"/><rect x="13.2" y="-17" width="1.8" height="8" fill="#2C3442"/>`, [-19, -18, 19, 4.5], 1.5, [-16, -17.5, 16, 0]);
  const cups = (() => {
    const tw = 44, th = 12; let s = '';
    for (let row = 0; row < 2; row++) for (let i = 0; i < 6; i++) {
      const x = -tw / 2 + 2.6 + i * (tw - 5.2) / 5 + row * 1.6, yy = -th - row * 1.6;
      s += `M${r1(x - 1.5)} ${r1(yy)}l-0.4 -4h3.8l-0.4 4Z`;
    }
    return s;
  })();
  const sprLamp = addSprite(`${lampGrad}<ellipse cx="0" cy="0" rx="24" ry="9" fill="${lamp}"/><rect x="-0.8" y="-30" width="1.6" height="30" rx="0.8" fill="#3A4552"/><rect x="-2.6" y="-33" width="5.2" height="3.4" rx="1.2" fill="${C.cream}" fill-opacity="0.9"/><circle cx="0" cy="-31.4" r="7" fill="${C.cream}" fill-opacity="0.06"/>`, [-24, -38.4, 24, 9], 1.5, [-3, -34, 3, 0]);
  const sprBollard = addSprite(`${lampGrad}<ellipse cx="0" cy="0" rx="16" ry="7" fill="${lamp}"/><rect x="-1.8" y="-14" width="3.6" height="14" rx="1" fill="#323B4B"/><rect x="-1.8" y="-14" width="3.6" height="2.4" rx="0.8" fill="${C.cream}" fill-opacity="0.85"/>`, [-16, -14, 16, 7], 1.5, [-1.8, -14, 1.8, 0]);
  const sprSign = addSprite(`<ellipse cx="0" cy="0" rx="6" ry="2.5" fill="#0E1118" fill-opacity="0.7"/><rect x="-1" y="-45" width="2" height="45" rx="1" fill="#4A5366"/><rect x="-26" y="-62" width="52" height="34" rx="7.5" fill="#232936" stroke="#47536A" stroke-width="1"/>`, [-26.5, -62.5, 26.5, 2.5], 1.5, [-26.5, -62.5, 26.5, 0]);
  const sprStation = addSprite(`<ellipse cx="0" cy="0.5" rx="27" ry="3" fill="#0E1118" fill-opacity="0.6"/><rect x="-22" y="-12" width="44" height="12" rx="1" fill="#22385A"/><rect x="-22" y="-12" width="44" height="1.4" fill="${C.blue}" fill-opacity="0.55"/><path d="${cups}" fill="${C.cream}" fill-opacity="0.82"/>`, [-27, -17.6, 27, 3.5], 1.5, [-22, -17.6, 22, 0]);

  /* ---- props: (row, k) = where the reference copy stands when the focused day is today's reference row; `ref` = the
     perspective scale the sprite was drawn at. Each kind keeps to its own lane (k), the lanes are wider apart than the props
     are wide, so a prop can pass neither another prop nor the road's own furniture; they repeat every `period` days. */
  const props = [];
  // Park side, one lane per kind: benches near the road (k -1.7); the park proper (k -2.7), where the two tall trees, the water station
  // and the mile sign take turns in one cycle of 12 days, 3 days apart; the small tree (k -4.3); two groves set back (k -6.2).
  // The river side has one evenly spaced line of promenade lamps (k 1.12), the road's main depth cue.
  const CYCLE = 12;
  // (the park is only ~2.5 k wide at the near rows and ~4.5 k at the far ones, so the far lanes are only seen up the road)
  const SHORT = 6;
  const PS = [0, 1, 1.5, 4.5, 0];   // phase (days) of: bench 1, bench 2, grove A, grove B, small tree
  props.push({ sprite: bench, row: 300, k: -1.7, ref: 0.8, period: SHORT, shift: PS[0], endsAtMeet: true });
  props.push({ sprite: bench, row: 300, k: -1.7, ref: 0.8, period: SHORT, shift: PS[1], endsAtMeet: true });
  props.push({ sprite: groveA, row: 190, k: -3.9, ref: 0.8, period: SHORT, shift: PS[2] });
  props.push({ sprite: groveB, row: 190, k: -3.9, ref: 0.8, period: SHORT, shift: PS[3] });
  props.push({ sprite: treeSpr[0].sprite, row: treeSpr[0].row, k: -2.7, ref: rr(R.scale(treeSpr[0].row) * 1000) / 1000, period: CYCLE, shift: 0 });
  props.push({ sprite: treeSpr[2].sprite, row: treeSpr[2].row, k: -2.7, ref: rr(R.scale(treeSpr[2].row) * 1000) / 1000, period: CYCLE, shift: 6 });
  props.push({ sprite: treeSpr[1].sprite, row: treeSpr[1].row, k: -5.2, ref: rr(R.scale(treeSpr[1].row) * 1000) / 1000, period: SHORT, shift: PS[4] });
  props.push({ sprite: sprLamp, row: 314, k: 1.12, ref: 0.8, period: 1.4, endsAtMeet: true });
  props.push({
    sprite: sprSign, row: 206, k: -2.7, ref: 1, period: CYCLE, shift: 9, endsAtMeet: true, numbered: 26,
    texts: [
      { s: 'MILE', x: 0, y: -53.5, size: 8.2, weight: 700, spacing: 0.8, color: '#8F9AB0' },
      { s: '#', x: 0, y: -40.9, size: 15.6, weight: 800, color: C.text },
    ],
  });
  props.push({ sprite: sprStation, row: 272, k: -2.7, ref: 1, period: CYCLE, shift: 3, endsAtMeet: true });

  /* ---- the finish area's pillar hues (used by the finish flags) */
  const HUE = { blue: C.blue, cream: C.cream, gold: C.goldLight };

  /* ---- the finish (own layer, moves with the meet stop): crowd barriers along the last stretch, the finish arch with its
     FINISH banner and timing clock, then a finish plaza (paved, with a gold carpet, tents, flags and spectators) instead
     of bare road. y offsets are rows from the meet stop's row: negative = the approach, positive = beyond the line. */
  const crowdSprite = (seed, n) => {
    const rn = rng(seed), BODY = ['#2A3142', '#333B4E', '#262C3B', '#3A4358'], SPL = [C.blue, C.cream, C.goldLight];
    let s = '';
    for (let i = 0; i < n; i++) {
      const x = -24 + i * (48 / (n - 1)) + (rn() - 0.5) * 3, back = i % 2, y = -back * 6, hgt = 18 + rn() * 5;
      const col = rn() < 0.16 ? SPL[Math.floor(rn() * 3)] : BODY[Math.floor(rn() * 4)];
      const op = col === BODY[0] || BODY.includes(col) ? 1 : 0.62;
      s += `<ellipse cx="${r1(x)}" cy="${r1(y - hgt * 0.3)}" rx="4.4" ry="${r1(hgt * 0.34)}" fill="${col}" fill-opacity="${op}"/><circle cx="${r1(x)}" cy="${r1(y - hgt * 0.78)}" r="2.7" fill="#4A5469"/>`;
    }
    return addSprite(`<ellipse cx="0" cy="1" rx="27" ry="3" fill="#0E1118" fill-opacity="0.45"/>${s}`, [-30, -30, 30, 4]);
  };
  const crowd = [crowdSprite(5, 7), crowdSprite(11, 6), crowdSprite(23, 8)];
  const post = addSprite(`<rect x="-1" y="-15" width="2" height="15" rx="0.8" fill="#6B768C"/><circle cx="0" cy="-15" r="1.7" fill="#8F9AB0"/>`, [-2, -17, 2, 0], 1);
  const flagPost = hue => addSprite(`<rect x="-0.7" y="-40" width="1.4" height="40" rx="0.7" fill="#6B768C"/><path d="M0.7 -39h13l-3.6 4.4l3.6 4.4h-13Z" fill="${hue}" fill-opacity="0.95"/>`, [-1, -41, 15, 1], 1);
  const tent = roof => addSprite(`<ellipse cx="0" cy="1.5" rx="31" ry="4.5" fill="#0E1118" fill-opacity="0.6"/><path d="M-22 -26V0M22 -26V0" stroke="#5A667C" stroke-width="1.6"/><path d="M-24 -26L-6 -40H6L24 -26Z" fill="${roof}"/><path d="M0 -40L24 -26H8Z" fill="#000" fill-opacity="0.22"/><rect x="-24" y="-26" width="48" height="5" fill="${roof}"/><rect x="-24" y="-21.2" width="48" height="1.2" fill="#000" fill-opacity="0.35"/><rect x="-18" y="-13" width="36" height="13" rx="1.5" fill="#1A202B"/><rect x="-18" y="-13" width="36" height="1.4" fill="${C.cream}" fill-opacity="0.35"/>`, [-31, -41, 31, 6]);
  const tents = [tent('#2D4F7A'), tent('#80796A'), tent('#74642A')];
  const planter = addSprite(`<ellipse cx="0" cy="1" rx="13" ry="3" fill="#0E1118" fill-opacity="0.5"/><rect x="-11" y="-9" width="22" height="9" rx="2.5" fill="#2A3142" stroke="#3E4A5E" stroke-width="0.8"/><ellipse cx="0" cy="-9.5" rx="9" ry="4.2" fill="#1B2A27"/>`, [-13, -14, 13, 4]);
  const FY = (yOff, k, sprite, extra = {}) => ({ sprite, k, yOff, ref: 1, ...extra });
  const ground = [];
  const over = [];
  // -- finish plaza: slab (top edge on the cut line), kerbs, paver joints, the gold finishers' carpet
  ground.push({ t: 'q', k0: -1.2, k1: 1.35, y0: 17, y1: 560, c: '#2A3142', chord: true });
  ground.push({ t: 'q', k0: -1.2, k1: -1.04, y0: 17, y1: 560, c: '#343B4A', chord: true });
  ground.push({ t: 'q', k0: 1.2, k1: 1.35, y0: 17, y1: 560, c: '#343B4A', chord: true });
  ground.push({ t: 'l', k: -1.2, y0: 17, y1: 560, c: '#4A566C', a: 0.9, w: 1 });
  ground.push({ t: 'l', k: 1.35, y0: 17, y1: 560, c: '#1B2230', a: 0.9, w: 1.4 });
  for (const y of [14, 30, 52, 80, 114, 154, 200, 252, 310, 374, 444, 520]) ground.push({ t: 'x', y: 17 + y, k0: -1.04, k1: 1.2, c: '#38405A', a: 0.55, w: 0.8 });
  for (const k of [-0.7, 0.7]) ground.push({ t: 'l', k, y0: 20, y1: 560, c: '#38405A', a: 0.45, w: 0.8 });
  ground.push({ t: 'q', k0: -0.22, k1: 0.22, y0: 20, y1: 560, c: '#54451C', a: 0.55 });
  ground.push({ t: 'l', k: -0.22, y0: 20, y1: 560, c: C.gold, a: 0.45, w: 1 });
  ground.push({ t: 'l', k: 0.22, y0: 20, y1: 560, c: C.gold, a: 0.45, w: 1 });
  // -- the last stretch: crowd barriers both sides, and gold paint / banner flags that come in over the last days
  for (const s of [-1, 1]) ground.push({ t: 'w', k: s * 1.0, y0: -190, y1: 16, h: 7.5, c: '#232A39', top: '#7D889E', a: 0.96 });
  for (const s of [-1, 1]) ground.push({ t: 'l', k: s * 1.0, y0: -190, y1: 16, c: '#7D889E', a: 0.55, w: 1, lift: 3.4 });
  for (const s of [-1, 1]) ground.push({ t: 'q', k0: s * 0.86, k1: s * 0.92, y0: -230, y1: 4, c: C.goldLight, a: 0.6, g: true });
  const under = [];
  // spectators behind the barriers (on the sidewalks), and the barrier posts
  [-160, -124, -90, -58, -28, 2].forEach((y, i) => { under.push(FY(y, -1.15, crowd[i % 3])); under.push(FY(y - 12, 1.06, crowd[(i + 1) % 3])); });
  for (let y = -180; y <= 10; y += 40) for (const s of [-1, 1]) over.push(FY(y, s * 1.0, post));
  for (let y = -170; y <= -10; y += 40) for (const [s, h] of [[-1, C.goldLight], [1, C.goldLight]]) over.push(FY(y, s * 1.2, flagPost(h), { g: true }));
  // -- beyond the line: tents, flag poles with hue splashes, planters, spectators along the plaza edge
  [[54, -0.92, 0], [170, -0.94, 1], [300, -0.96, 2], [96, 0.96, 2], [232, 0.94, 0], [380, 0.96, 1]].forEach(([y, k, t2]) => over.push(FY(y, k, tents[t2])));
  [[26, -1.12, 'blue'], [26, 1.12, 'cream'], [92, -1.12, 'gold'], [92, 1.12, 'blue'], [160, -1.12, 'cream'], [160, 1.12, 'gold'], [240, -1.12, 'blue'], [240, 1.12, 'cream'], [340, -1.12, 'gold'], [340, 1.12, 'blue']]
    .forEach(([y, k, h]) => over.push(FY(y, k, flagPost(HUE[h]))));
  [[72, -0.5], [72, 0.5], [210, -0.5], [210, 0.5], [330, -0.5], [330, 0.5]].forEach(([y, k]) => over.push(FY(y, k, planter)));
  [[40, -1.28, 0], [120, -1.3, 2], [210, -1.3, 1], [300, -1.3, 0], [400, -1.3, 2]].forEach(([y, k, c2]) => under.push(FY(y, k, crowd[c2])));
  over.sort((a, b) => a.yOff - b.yOff);
  under.sort((a, b) => a.yOff - b.yOff);
  const gantries = [{
    k0: -1.0, k1: 1.0, y: 9, over: 12, pw: 6, body: '#4A566C', trim: C.cream,
    banner: { h: 34, fill: '#1B2230', text: 'FINISH', color: C.cream },
    clock: { k: -0.55, w: 78, h: 26, text: '3:58:41', color: C.goldLight, fill: '#10141B', onTop: true },
    gold: true,
  }];

  // the solid static details of the scene (screen boxes): the skyline and far woods, and the stone bridge on the river
  const [bx0] = R.offset(104, 1.42);
  const statics = [[0, 0, 393, 38], [rr(bx0) + 6, 88, 393, 112]];
  return retime({
    course: 'marathon', width: 393, height: 574,
    bgSvg, roadSvg, endsAtFinish: true,
    rows: ROWS, scale, centerK: 0, lateralUnit: rr(0.97 * 112 * 100) / 100, rails,
    map: MAP,
    label: { mode: 'road', lo: LO.map(v => rr(v)), hi: HI.map(v => rr(v)), dy: 30, gap: 4, sides: 'alt' },
    // centre dashes: grey ahead of today, purple behind it
    marks: [{ period: 0.4, len: 0.2, steps: 3, segs: [[-0.035, 0.035]], color: '#6C768C', behindColor: '#7059B8', minRow: 48 }],
    progress: null,
    sprites, props,
    glints: { count: 22, row: 200, period: 11, shiftStep: 0.5, color: '#2C4E6E', alpha: 0.7, k0: 1.75, kSpan: 2.6 },
    finish: { k0: -0.9, k1: 0.9, yBottom: 17, depth: 15, tangent: true, creamFrom: 0.28, creamTo: 0.72, clipK: 1.9, gold: C.gold, cream: C.cream, ground, under, over, gantries },
    // fixed distances in days (prototype): props/marks stop after the meet, the finish chip shows from this far
    statics,
    meta: { endMarkPad: 0.35 },
  });
}
