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
  const addSprite = (inner, bbox, pad) => { sprites.push(sprite(inner, bbox, pad)); return sprites.length - 1; };
  const lampGrad = `<defs><radialGradient id="lg"><stop offset="0" stop-color="${C.cream}" stop-opacity="0.18"/><stop offset="0.48" stop-color="${C.cream}" stop-opacity="0.05"/><stop offset="1" stop-color="${C.cream}" stop-opacity="0"/></radialGradient></defs>`;
  const lamp = 'url(#lg)';
  const t = rng(41);
  function tree(h) {                       // same generator and rng order as the original park trees; base at (0,0)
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
    return addSprite(inner, [Math.min(x0b, -h * 0.28), y0b, Math.max(x1b, h * 0.28), h * 0.07]);
  }
  const treeSpr = [[30, 168, 40], [58, 116, 26], [18, 306, 50]].map(([x, y, h]) => ({ abs: [x, y], sprite: tree(h) }));
  const cups = (() => {
    const tw = 44, th = 12; let s = '';
    for (let row = 0; row < 2; row++) for (let i = 0; i < 6; i++) {
      const x = -tw / 2 + 2.6 + i * (tw - 5.2) / 5 + row * 1.6, yy = -th - row * 1.6;
      s += `M${r1(x - 1.5)} ${r1(yy)}l-0.4 -4h3.8l-0.4 4Z`;
    }
    return s;
  })();
  const sprLamp = addSprite(`${lampGrad}<ellipse cx="0" cy="0" rx="24" ry="9" fill="${lamp}"/><rect x="-0.8" y="-30" width="1.6" height="30" rx="0.8" fill="#3A4552"/><rect x="-2.6" y="-33" width="5.2" height="3.4" rx="1.2" fill="${C.cream}" fill-opacity="0.9"/><circle cx="0" cy="-31.4" r="7" fill="${C.cream}" fill-opacity="0.06"/>`, [-24, -38.4, 24, 9]);
  const sprBollard = addSprite(`${lampGrad}<ellipse cx="0" cy="0" rx="16" ry="7" fill="${lamp}"/><rect x="-1.8" y="-14" width="3.6" height="14" rx="1" fill="#323B4B"/><rect x="-1.8" y="-14" width="3.6" height="2.4" rx="0.8" fill="${C.cream}" fill-opacity="0.85"/>`, [-16, -14, 16, 7]);
  const sprSign = addSprite(`<ellipse cx="0" cy="0" rx="6" ry="2.5" fill="#0E1118" fill-opacity="0.7"/><rect x="-1" y="-45" width="2" height="45" rx="1" fill="#4A5366"/><rect x="-26" y="-62" width="52" height="34" rx="7.5" fill="#232936" stroke="#47536A" stroke-width="1"/>`, [-26.5, -62.5, 26.5, 2.5]);
  const sprStation = addSprite(`<ellipse cx="0" cy="0.5" rx="27" ry="3" fill="#0E1118" fill-opacity="0.6"/><rect x="-22" y="-12" width="44" height="12" rx="1" fill="#22385A"/><rect x="-22" y="-12" width="44" height="1.4" fill="${C.blue}" fill-opacity="0.55"/><path d="${cups}" fill="${C.cream}" fill-opacity="0.82"/>`, [-27, -17.6, 27, 3.5]);

  /* ---- props: (row, k) = where the reference copy stands when the focused day is today's reference row */
  function solveRef(x, y, k0) {          // find (centre row, lateral k) whose projected point is (x, y)
    let ys = y, k = k0;
    for (let it = 0; it < 24; it++) { const [px, py] = R.offset(ys, k); k += (x - px) / (0.97 * 112 * R.scale(ys)); ys += (y - py) * 0.6; }
    return [ys, k];
  }
  const props = [];
  for (const tp of treeSpr) {
    const [ys, k] = solveRef(tp.abs[0], tp.abs[1], -3);
    props.push({ sprite: tp.sprite, row: rr(ys), k: rr(k * 1000) / 1000, ref: rr(R.scale(ys) * 1000) / 1000, period: 7.5 });
  }
  { const [ys, k] = solveRef(40, 262, -3); props.push({ sprite: sprLamp, row: rr(ys), k: rr(k * 1000) / 1000, ref: rr(R.scale(ys) * 1000) / 1000, period: 5 }); }
  props.push({ sprite: sprBollard, row: 314, k: 1.38, ref: 1, period: 0.9, endsAtMeet: true });
  props.push({
    sprite: sprSign, row: 206, k: -1.62, ref: 1, period: 12, endsAtMeet: true, numbered: 26,
    texts: [
      { s: 'MILE', x: 0, y: -53.5, size: 8.2, weight: 700, spacing: 0.8, color: '#8F9AB0' },
      { s: '#', x: 0, y: -40.9, size: 15.6, weight: 800, color: C.text },
    ],
  });
  props.push({ sprite: sprStation, row: 272, k: -1.5, ref: 1, period: 9, endsAtMeet: true });

  return retime({
    course: 'marathon', width: 393, height: 574,
    bgSvg, roadSvg, endsAtFinish: true,
    rows: ROWS, scale, centerK: 0, rails,
    map: MAP,
    label: { mode: 'road', lo: LO.map(v => rr(v)), hi: HI.map(v => rr(v)), dy: 30, gap: 4, sides: 'alt' },
    // centre dashes: grey ahead of today, purple behind it
    marks: [{ period: 0.4, len: 0.2, steps: 3, segs: [[-0.035, 0.035]], color: '#6C768C', behindColor: '#7059B8', minRow: 48 }],
    progress: null,
    sprites, props,
    glints: { count: 22, row: 200, period: 11, shiftStep: 0.5, color: '#2C4E6E', alpha: 0.7, k0: 1.75, kSpan: 2.6 },
    finish: { k0: -0.9, k1: 0.9, yBottom: 17, depth: 15, tangent: true, creamFrom: 0.28, creamTo: 0.72, clipK: 1.9, gold: C.gold, cream: C.cream },
    // fixed distances in days (prototype): props/marks stop after the meet, the finish chip shows from this far
    meta: { twin: 5.4, endMarkPad: 0.35, endPropPad: 0.25 },
  });
}
