// Direction experiment for the Road home: the MARATHON phone ("Lesson 3 not started") three ways.
//   original  the approved mockup (road climbs up toward the horizon)
//   A         same scene drawing, stops ordered the other way: past (check) near the horizon at the top,
//             then today, tomorrow, Friday, and the gold meet flag lowest/nearest, just above the Today card
//   B         scene mirrored vertically: horizon/skyline and the far end of the road at the BOTTOM, the wide
//             near end of the road at the TOP; every object is re-placed at its mirrored position but drawn
//             upright (see parts-flip/marathon-environment-flip.mjs)
// Writes flip-compare.html and png-flip/{original,a,b}.png (+ compare.png). Does not touch any existing file.
// Usage: node build-flip.mjs [--scale 2] [--no-png]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { renderPhone, CSS, DEFS, SPORTS } from './build-road.mjs';
import * as u from './parts/util.mjs';
import * as M from './parts/shared-markers.mjs';
import * as MarathonEnv from './parts/marathon-environment.mjs';
import * as MarathonRoad from './parts/marathon-road.mjs';
import * as FlipEnv from './parts-flip/marathon-environment-flip.mjs';
import * as FlipProps from './parts-flip/marathon-props-flip.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const SCALE = Number(opt('--scale') ?? 2);
const { TOP, f1, r1, poly } = u;
const { shadow, todayHalo } = M;

/* ======================================================================
   Road model: a copy of build-road.mjs `B` (identical geometry) with two options:
   Hm      mirror every output point vertically (y -> Hm - y)   [variant B]
   todayY  where the purple "travelled" dashes meet the grey "ahead" dashes
   travelled: 'near' (purple below today, as in the original) | 'far' (purple above today, variant A)
   ====================================================================== */
function makeRoad({ id, Hm = null, todayY = 318, travelled = 'near' }) {
  const H = 574, YH = -90, W = 112, F = 0.5;
  const scale = y => (y - YH) / (H - YH);
  const knots = [[700, 272, 0], [318, 200, 0.42], [204, 134, 0], [112, 262, 0], [38, 158, 0], [-40, 250, 0]];
  const Y_END = 24, Y_START = 560;
  function xAt(y) {
    for (let i = 0; i < knots.length - 1; i++) {
      const [y0, x0, m0] = knots[i], [y1, x1, m1] = knots[i + 1];
      if (y <= y0 && y >= y1) {
        const t = (y0 - y) / (y0 - y1), dy = y1 - y0, t2 = t * t, t3 = t2 * t;
        return (2 * t3 - 3 * t2 + 1) * x0 + (t3 - 2 * t2 + t) * dy * m0 + (-2 * t3 + 3 * t2) * x1 + (t3 - t2) * dy * m1;
      }
    }
    throw new Error('y out of range ' + y);
  }
  const slope = y => (xAt(y + 0.01) - xAt(y - 0.01)) / 0.02;
  const mir = ([x, y]) => (Hm === null ? [x, y] : [x, Hm - y]);
  const srcY = yy => (Hm === null ? yy : Hm - yy);
  function rawOffset(y, k) {
    const m = slope(y);
    let nx = 1 / F, ny = -m;
    const len = Math.hypot(nx, ny); nx /= len; ny /= len;
    const s = W * scale(y) * k;
    return [xAt(y) + nx * s, y + ny * s * F];
  }
  const offset = (y, k) => mir(rawOffset(y, k));
  const ys = [Y_START];
  {
    let last = [xAt(Y_START), Y_START];
    for (let y = Y_START; y > Y_END; y -= 0.05) {
      const p = [xAt(y), y];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= 2.6 * Math.max(0.55, scale(y))) { ys.push(y); last = p; }
    }
    ys.push(Y_END);
  }
  function band(k0, k1, yFrom, yTo) {
    const pts = ys.filter(y => y <= yFrom && y >= yTo);
    const a = pts.map(y => offset(y, k0)), b = pts.map(y => offset(y, k1)).reverse();
    return 'M' + a.concat(b).map(([x, y]) => f1(x) + ' ' + f1(y)).join('L') + 'Z';
  }
  function roadPoints() {
    const L = ys.map(y => offset(y, -1));
    const R = ys.map(y => offset(y, 1)).reverse();
    const y = Y_END, m = slope(y);
    let tx = m, ty = 1 / F; { const l = Math.hypot(tx, ty); tx /= l; ty /= l; }
    let nx = 1 / F, ny = -m; { const l = Math.hypot(nx, ny); nx /= l; ny /= l; }
    const s = W * scale(y), cx = xAt(y), cap = [];
    for (let i = 1; i < 24; i++) {
      const a = Math.PI * i / 24;
      cap.push(mir([cx + (-nx * Math.cos(a) - tx * Math.sin(a)) * s, y + (-ny * Math.cos(a) - ty * Math.sin(a)) * s * F]));
    }
    return L.concat(cap, R);
  }
  function roadOutline(lip) {
    // the curb lip stays BELOW the road edge (+y) so it reads the same way up in both scenes
    const all = roadPoints().map(([x, yy]) => [x, yy + (lip ? 10 * scale(srcY(yy)) : 0)]);
    return 'M' + all.map(([x, yy]) => f1(x) + ' ' + f1(yy)).join('L') + 'Z';
  }
  function dashes(dash, gap, half, yFrom, yTo) {
    let out = '', on = true, acc = 0, cur = [];
    const pts = ys.filter(y => y <= yFrom && y >= yTo);
    for (let i = 0; i < pts.length; i++) {
      const y = pts[i];
      if (i > 0) acc += (pts[i - 1] - y) / scale(y) * Math.hypot(slope(y), 1 / F) * F;
      if (on) cur.push(y);
      if (acc >= (on ? dash : gap)) {
        if (on && cur.length > 1) {
          const a = cur.map(yy => offset(yy, -half)), b = cur.map(yy => offset(yy, half)).reverse();
          out += 'M' + a.concat(b).map(([x, yy]) => f1(x) + ' ' + f1(yy)).join('L') + 'Z';
        }
        cur = []; acc = 0; on = !on;
      }
    }
    return out;
  }
  const near = travelled === 'near';
  const greyD = near ? dashes(26, 22, 0.035, todayY - 4, 48) : dashes(26, 22, 0.035, Y_START, todayY + 4);
  const purpD = near ? dashes(26, 22, 0.035, Y_START, todayY) : dashes(26, 22, 0.035, todayY, 48);
  const symbol = `    <symbol id="${id}" viewBox="0 0 393 574">
      <path fill="#0E1118" d="${roadOutline(true)}"/>
      <path fill="#2C313C" d="${roadOutline(false)}"/>
      <path fill="#5C667A" d="${band(-0.86, -0.80, Y_START, Y_END + 4)}${band(0.80, 0.86, Y_START, Y_END + 4)}"/>
      <path fill="#6C768C" d="${greyD}"/>
      <path fill="#7059B8" d="${purpD}"/>
    </symbol>`;
  return { scale, xAt, offset, band, symbol, id, Y_END, Y_START, Hm, ys, roadPoints, srcY };
}

/* ======================================================================
   Stops. Pin x always sits on the road centre line at the pin's source y.
   Variant A: source y == scene y.  Variant B: scene y = Hm - source y.
   ====================================================================== */
const HM = 404; // B: horizon (source y 37) lands at 367, just above the Today card (card top is at scene y ~393)

const STOPS = {
  a: { past: [86, 26], today: [162, 40], tom: [238, 36], fri: [308, 38], meet: [372, 40] },
  b: { past: [52, 34], today: [128, 50], tom: [204, 34], fri: [288, 28], meet: [366, 26] },
};
const SIZE_NOTE = { past: 'past', today: 'today', tom: 'tomorrow', fri: 'friday', meet: 'meet' };

// Label boxes (px, measured in Chrome from the original) used to decide placement; the final boxes are re-measured.
const LAB = {
  a: { past: [132, 33], tom: [114, 50], fri: [92, 46], meet: [108, 50] },   // A: meet title wraps (no room beside the wide near road)
  b: { past: [108, 50], tom: [114, 50], fri: [92, 46], meet: [140, 33] },   // B: past title wraps
};
const PREF_SIDE = { a: { past: 'L', tom: 'R', fri: 'R', meet: 'L' }, b: { past: 'L', tom: 'R', fri: 'L', meet: 'R' } };
const PREF_DY = { past: -30, tom: -30, fri: -32, meet: -28 }; // label top relative to the pin tip (original: tom -30, fri -32, meet -28)

// Horizontal extent (scene px) the road surface (k) occupies for scene rows [t, b].
function roadSpan(R, t, b, k) {
  let lo = Infinity, hi = -Infinity;
  for (const y of R.ys) {
    for (const s of [-1, 1]) {
      const [x, yy] = R.offset(y, s * k);
      if (yy >= t - 3 && yy <= b + 3) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
    }
  }
  return [lo, hi];
}

// Place each label beside the road (never on the road surface), as close to the original offset as the room allows.
function layout(variant, R) {
  const spec = STOPS[variant];
  const P = {};
  const ticks = [];
  for (const key of ['past', 'today', 'tom', 'fri', 'meet']) {
    const [sy, w] = spec[key];
    const srcy = variant === 'b' ? HM - sy : sy;
    P[key] = { x: R.xAt(srcy), y: sy, w, srcY: srcy };
  }
  for (const key of ['past', 'tom', 'fri', 'meet']) {
    const p = P[key];
    const [lw, lh] = LAB[variant][key];
    const pinW = key === 'past' ? p.w : p.w * 1.15;
    const pinH = pinW * 1.225;
    const pref = PREF_SIDE[variant][key];
    let best = null;
    for (const side of [pref, pref === 'L' ? 'R' : 'L']) {
      for (let dy = -Math.round(pinH + 12); dy <= -18; dy += 2) {   // tick row (top+14) must stay within the pin's height
        const top = p.y + dy;
        const [lo, hi] = roadSpan(R, top, top + lh, 1.04);
        const slack = side === 'L' ? (lo - 4) - lw - 6 : 387 - (hi + 4 + lw);   // px to spare
        const outOfBounds = top < 6 || top + lh > 385;                    // keep clear of the week strip and the Today card (top ~393)
        const cost = Math.abs(dy - PREF_DY[key]) + (side === pref ? 0 : 6) + (slack < 0 ? 1000 - slack : 0) + (outOfBounds ? 2000 : 0);
        if (!best || cost < best.cost) best = { cost, side, dy, top, lo, hi, slack };
      }
    }
    Object.assign(p, best, { label: '' });
    if (best.side === 'R') {
      p.labelEdge = best.hi + 4;
      p.label = `left:${r1(p.labelEdge)}px;top:${r1(best.top + TOP)}px`;
    } else {
      p.labelEdge = best.lo - 4;
      p.label = `right:${r1(393 - p.labelEdge)}px;top:${r1(best.top + TOP)}px;text-align:right;align-items:flex-end`;
    }
    const gap = Math.abs(p.labelEdge - p.x) - pinW / 2;
    if (gap > 28) { // connect far labels to their pin with the same hairline tick the original uses for "tomorrow"
      const y1 = best.top + TOP + 14;
      const x1 = best.side === 'R' ? p.x + pinW / 2 + 0.5 : p.x - pinW / 2 - 0.5;
      const x2 = best.side === 'R' ? p.labelEdge - 8 : p.labelEdge + 8;
      ticks.push([x1, y1, x2]);
    }
    console.log(`  ${variant}:${key.padEnd(5)} pin(${r1(p.x)},${p.y}) side ${best.side} dy ${best.dy} slack ${r1(best.slack)}`);
  }
  return { P, ticks };
}
const tickSvg = ([x1, y1, x2]) => `      <svg class="p-tick" viewBox="0 0 393 852" aria-hidden="true">
        <line x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y1)}" stroke="#45454E" stroke-width="1"/>
        <circle cx="${r1(x2)}" cy="${r1(y1)}" r="2" fill="#9B82D4"/>
      </svg>`;

/* ======================================================================
   Scenes
   ====================================================================== */
const ROADS = {};
const LAYOUT = {};
const EXTRA_DEFS = [];

function sceneA(done) {
  const todayY = STOPS.a.today[0];
  const R = makeRoad({ id: 'p-road-geo-a', todayY, travelled: 'far' });
  ROADS.a = R; EXTRA_DEFS.push(R.symbol);
  const L = layout('a', R); LAYOUT.a = L;
  const ctx = { B: R, done, u };
  const { P } = L;
  const meetY = P.meet.y;
  // The finish band moves with the meet flag (the original draws it at the horizon, under the flag).
  const props = FlipProps.props(ctx, { finishY: meetY + 17, finishDepth: 15 });
  const bg = MarathonEnv.background({ B: R, done, u }).replaceAll('menv-h', 'menv-a').replaceAll('menv-d', 'menv-ad');
  const o = [
    bg,
    `<use href="#${R.id}" width="393" height="574"/>`,
    MarathonRoad.roadDetails(ctx),
    props,
    shadow(P.meet.x, P.meet.y, 12),
    shadow(P.fri.x, P.fri.y, 13),
    done ? '' : shadow(P.tom.x, P.tom.y, 15),
    todayHalo(P.today.x, P.today.y, 50, done),
  ];
  return { svg: o.filter(Boolean).join('\n        '), P: { ...P, tick: undefined } };
}

function sceneB(done) {
  const todayY = HM - STOPS.b.today[0]; // source y of today
  const R = makeRoad({ id: 'p-road-geo-b', Hm: HM, todayY, travelled: 'near' });
  ROADS.b = R; EXTRA_DEFS.push(R.symbol);
  const L = layout('b', R); LAYOUT.b = L;
  const ctx = { B: R, done, u };
  const { P } = L;
  const o = [
    FlipEnv.background(ctx),
    `<use href="#${R.id}" width="393" height="574"/>`,
    MarathonRoad.roadDetails(ctx),
    FlipProps.props(ctx, { finishY: 46 }),
    shadow(P.meet.x, P.meet.y, 9),
    shadow(P.fri.x, P.fri.y, 12),
    done ? '' : shadow(P.tom.x, P.tom.y, 16),
    todayHalo(P.today.x, P.today.y, 50, done),
  ];
  return { svg: o.filter(Boolean).join('\n        '), P: { ...P, tick: undefined } };
}

/* ======================================================================
   Phones (reuse build-road.mjs's phone() through SPORTS, then swap the caption)
   ====================================================================== */
const base = SPORTS[0];
SPORTS.push({ ...base, name: 'Marathon A', scene: sceneA });
SPORTS.push({ ...base, name: 'Marathon flip B', scene: sceneB });

const CAPTIONS = {
  original: 'Original (road climbs up)',
  a: 'A: same scene, you travel down toward the meet',
  b: 'B: scene flipped, horizon at the bottom',
};
function figure(key, html, ticks = []) {
  let out = html.replace(/<figcaption[\s\S]*?<\/figcaption>/, `<figcaption class="cap"><span class="cap-name">${CAPTIONS[key]}</span></figcaption>`);
  if (ticks.length) out = out.replace('      <article class="card p-card">', ticks.map(tickSvg).join('\n') + '\n\n      <article class="card p-card">');
  return out;
}
const FIGS = {};
FIGS.original = figure('original', renderPhone(0, 'home'));
const htmlA = renderPhone(SPORTS.length - 2, 'home');
const htmlB = renderPhone(SPORTS.length - 1, 'home');
FIGS.a = figure('a', htmlA.replace('<span class="pc-t strong">Riverfront Marathon</span>', '<span class="pc-t strong">Riverfront<br>Marathon</span>'), LAYOUT.a.ticks);
FIGS.b = figure('b', htmlB.replace('<span class="pc-t">From Fear to Fuel', '<span class="pc-t">From Fear<br>to Fuel'), LAYOUT.b.ticks);

/* ======================================================================
   Page assembly: use index.html only as a read-only template (head, icon defs, shared CSS)
   ====================================================================== */
let tpl = fs.readFileSync(path.join(DIR, 'index.html'), 'utf8').replace(/\r\n/g, '\n');
const swap = (src, a, b, repl) => {
  const i = src.indexOf(a), j = src.indexOf(b, i);
  if (i < 0 || j < 0) throw new Error('marker not found: ' + a);
  return src.slice(0, i) + repl + src.slice(j + b.length);
};
tpl = swap(tpl, '    <!-- gen:defs -->', '<!-- /gen:defs -->\n', DEFS.replace('    <!-- /gen:defs -->\n', '') + '\n' + EXTRA_DEFS.join('\n') + '\n    <!-- /gen:defs -->\n');
tpl = swap(tpl, '/* gen:home-css */', '/* /gen:home-css */', CSS);
const FLIP_CSS = `<style>
.deck { grid-template-columns: repeat(3, 393px); }
.cap { height: auto; min-height: 18px; margin-bottom: 12px; }
.cap-name { font-weight: 600; }
</style>`;
const head = tpl.slice(0, tpl.indexOf('<div class="sheet">'));
const page = (figs, { title = true, extra = '' } = {}) => head.replace('</head>', FLIP_CSS + extra + '\n</head>') +
  `<div class="sheet">\n${title ? `<header>
  <h1 class="deck-title">Relentless · Zoe Road · direction experiment</h1>
  <p class="deck-line">Marathon, lesson 3 not started. Same data, same header, week strip, Today card and tab bar on every phone.</p>
</header>\n` : ''}
<main class="deck">
${figs.join('\n\n')}
</main>
</div>

</body>
</html>
`;

fs.writeFileSync(path.join(DIR, 'flip-compare.html'), page([FIGS.original, FIGS.a, FIGS.b]));
console.log('wrote flip-compare.html');

/* ======================================================================
   Render PNGs with headless Chrome/Edge (same approach as preview.mjs) + measure labels
   ====================================================================== */
const chrome = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe']
  .find(p => fs.existsSync(p));
if (!chrome) throw new Error('Chrome/Edge not found');
const tmp = path.join(os.tmpdir(), 'zoe-flip');
fs.mkdirSync(tmp, { recursive: true });

function run(htmlText, tag, w, h, extraArgs) {
  const htmlFile = path.join(DIR, `.flip-${tag}-${process.pid}.html`);
  fs.writeFileSync(htmlFile, htmlText);
  const prof = path.join(tmp, `profile-${tag}-${process.pid}`);
  try {
    return execFileSync(chrome, [
      '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
      `--user-data-dir=${prof}`, `--force-device-scale-factor=${SCALE}`, `--window-size=${w},${h}`,
      '--virtual-time-budget=4000', ...extraArgs(htmlFile), pathToFileURL(htmlFile).href,
    ], { stdio: ['ignore', 'pipe', 'ignore'], timeout: 90000, maxBuffer: 64 * 1024 * 1024 }).toString();
  } finally {
    fs.rmSync(htmlFile, { force: true });
    fs.rmSync(prof, { recursive: true, force: true });
  }
}

const soloCss = `<style>
html, body { margin: 0 !important; padding: 0 !important; width: 393px; height: 852px; overflow: hidden; background: #111112; }
.sheet > header, .cap { display: none !important; }
.sheet, .deck { margin: 0 !important; padding: 0 !important; display: block !important; max-width: none !important; }
.shot { position: absolute; left: 0; top: 0; margin: 0; }
</style>`;

if (!args.includes('--no-png')) {
  const outDir = path.join(DIR, 'png-flip');
  fs.mkdirSync(outDir, { recursive: true });
  for (const key of ['original', 'a', 'b']) {
    const out = path.join(outDir, `${key}.png`);
    run(page([FIGS[key]], { title: false, extra: soloCss }), key, 393, 852, () => [`--screenshot=${out}`]);
    console.log(out);
  }
  const cmp = path.join(outDir, 'compare.png');
  run(page([FIGS.original, FIGS.a, FIGS.b]), 'cmp', 1307, 1060, () => [`--screenshot=${cmp}`]);
  console.log(cmp);
}

/* ======================================================================
   Layout check: measure every label in Chrome, then test it against the road, the other labels,
   the pins, the Today card and the week strip.
   ====================================================================== */
const measureJs = `<script>
window.addEventListener('load', () => setTimeout(() => {
  const out = [];
  document.querySelectorAll('.shot').forEach((shot, si) => {
    const ph = shot.querySelector('.phone').getBoundingClientRect();
    const rel = el => { const r = el.getBoundingClientRect(); return [r.left - ph.left, r.top - ph.top, r.width, r.height].map(v => Math.round(v * 10) / 10); };
    const labels = [...shot.querySelectorAll('.pc')].map(el => ({ text: el.innerText.replace(/\\s+/g, ' ').trim(), r: rel(el) }));
    const pins = [...shot.querySelectorAll('.p-pin')].map(el => ({ r: rel(el) }));
    out.push({ si, labels, pins, card: rel(shot.querySelector('.p-card')), week: rel(shot.querySelector('.wchev')) });
  });
  const pre = document.createElement('pre'); pre.id = 'mresult'; pre.textContent = JSON.stringify(out); document.body.appendChild(pre);
}, 800));
</script>`;
if (!args.includes('--no-check')) {
  const dom = run(page([FIGS.original, FIGS.a, FIGS.b], { extra: measureJs }), 'm', 1307, 1000, () => ['--dump-dom']);
  const m = JSON.parse(dom.match(/<pre id="mresult">([\s\S]*?)<\/pre>/)[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
  const inPoly = (pt, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) c = !c; } return c; };
  const overlap = (a, b, pad = 0) => a[0] < b[0] + b[2] + pad && b[0] < a[0] + a[2] + pad && a[1] < b[1] + b[3] + pad && b[1] < a[1] + a[3] + pad;
  const names = ['original', 'a', 'b'];
  for (const s of m) {
    const name = names[s.si], R = ROADS[name];
    console.log(`\n[${name}] card top y=${s.card[1]}; chevron bottom y=${r1(s.week[1] + s.week[3])}`);
    const roadPoly = R ? R.roadPoints().map(([x, y]) => [x, y + TOP]) : null;
    const walkPoly = R ? (() => { const L = R.ys.map(y => R.offset(y, -1.26)), Rr = R.ys.map(y => R.offset(y, 1.26)).reverse(); return L.concat(Rr).map(([x, y]) => [x, y + TOP]); })() : null;
    for (const l of s.labels) {
      const [x, y, w, h] = l.r;
      const issues = [];
      if (x < 8 || x + w > 385) issues.push('screen-edge');
      if (y + h > s.card[1] - 4) issues.push('card');
      if (y < s.week[1] + s.week[3]) issues.push('header');
      if (roadPoly) {
        let road = 0, walk = 0, n = 0;
        for (let px = x; px <= x + w; px += 3) for (let py = y; py <= y + h; py += 3) { n++; if (inPoly([px, py], roadPoly)) road++; else if (inPoly([px, py], walkPoly)) walk++; }
        if (road) issues.push(`ROAD ${Math.round(100 * road / n)}%`);
        if (walk) issues.push(`sidewalk ${Math.round(100 * walk / n)}%`);
      }
      for (const o of s.labels) if (o !== l && overlap(l.r, o.r, 2) && s.labels.indexOf(o) > s.labels.indexOf(l)) issues.push(`label~"${o.text.slice(0, 14)}"`);
      for (const p of s.pins) { const pr = [p.r[0] + p.r[2] * 0.15, p.r[1] + p.r[3] * 0.05, p.r[2] * 0.7, p.r[3] * 0.9]; if (overlap(l.r, pr, 0)) issues.push('pin'); }
      console.log(`  ${l.text.slice(0, 44).padEnd(44)} x${x} y${y} w${w} h${h}  ${issues.length ? '!! ' + issues.join(', ') : 'ok'}`);
    }
  }
}
