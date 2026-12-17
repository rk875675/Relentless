// Direction experiment for the Road home. Variant A ("same scene, you travel down toward the meet") was picked.
// Outputs (new files only, nothing existing is touched):
//   flip-a.html          Variant A, all three courses x {lesson 3 not started, today done}   [the deliverable]
//   png-flip/a-{marathon,track,xc}-{home,done}.png   one PNG per phone, scale 2
//   flip-compare.html    the earlier marathon comparison: original, A, B     (png-flip/{original,a,b,compare}.png)
// The scenes live in parts-flip/scenes-a.mjs (also used by export-scenes.mjs for the app assets).
// Usage: node build-flip.mjs [--scale 2] [--no-png] [--no-check] [--no-compare]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { renderPhone, CSS, DEFS, SPORTS } from './build-road.mjs';
import * as u from './parts/util.mjs';
import * as M from './parts/shared-markers.mjs';
import * as MarathonRoad from './parts/marathon-road.mjs';
import * as FlipEnv from './parts-flip/marathon-environment-flip.mjs';
import * as FlipProps from './parts-flip/marathon-props-flip.mjs';
import { makeRoad, placeLabels } from './parts-flip/road-model.mjs';
import { buildA, COURSES } from './parts-flip/scenes-a.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const SCALE = Number(opt('--scale') ?? 2);
const { TOP, r1 } = u;
const { shadow, todayHalo } = M;

/* ======================================================================
   Variant B (marathon only; kept for the comparison page)
   ====================================================================== */
const HM = 404; // B: horizon (source y 37) lands at 367, just above the Today card (card top is at scene y ~393)
const STOPS_B = { past: [52, 34], today: [128, 50], tom: [204, 34], fri: [288, 28], meet: [366, 26] };
const EXTRA_DEFS = [];
const ROADS = {};
let layoutB = null;

function sceneB(done) {
  const todayY = HM - STOPS_B.today[0];
  const R = makeRoad({ id: 'p-road-geo-b', Hm: HM, todayY, travelled: 'near' });
  ROADS.b = R; if (!EXTRA_DEFS.length) EXTRA_DEFS.push(R.symbol);
  const P = {};
  for (const [k, [sy, w]] of Object.entries(STOPS_B)) P[k] = { x: R.xAt(HM - sy), y: sy, w };
  const ticks = placeLabels(R, P, {
    LAB: { past: [108, 50], tom: [114, 50], fri: [92, 46], meet: [140, 33] },
    PREF_SIDE: { past: 'L', tom: 'R', fri: 'L', meet: 'R' },
    PREF_DY: { past: -30, tom: -30, fri: -32, meet: -28 },
  });
  layoutB = { ticks };
  const ctx = { B: R, done, u };
  const o = [
    FlipEnv.background(ctx),
    `<use href="#${R.id}" width="393" height="574"/>`,
    MarathonRoad.roadDetails(ctx),
    FlipProps.props(ctx, { finishY: 46 }),
    shadow(P.meet.x, P.meet.y, 9),
    shadow(P.fri.x, P.fri.y, 12),
    done ? shadow(P.tom.x, P.tom.y, 17, M.nextRing) : shadow(P.tom.x, P.tom.y, 16),
    todayHalo(P.today.x, P.today.y, 50, done),
  ];
  return { svg: o.filter(Boolean).join('\n        '), P: { ...P, tick: undefined } };
}

/* ======================================================================
   Phones: reuse build-road.mjs's phone() through SPORTS, then post-process
   ====================================================================== */
const baseIdx = { marathon: 0, track: 1, xc: 2 };
const cache = new Map();
const built = (course, done) => {
  const k = course + (done ? ':d' : ':h');
  if (!cache.has(k)) cache.set(k, buildA(course, done));
  return cache.get(k);
};
const A_IDX = {};
for (const c of COURSES) {
  const base = SPORTS[baseIdx[c]];
  SPORTS.push({
    ...base, name: base.name + ' A',
    scene: done => {
      const r = built(c, done);
      return { svg: [r.art, r.finish, r.marks].filter(Boolean).join('\n        '), P: { ...r.P, tick: undefined } };
    },
  });
  A_IDX[c] = SPORTS.length - 1;
}
SPORTS.push({ ...SPORTS[0], name: 'Marathon flip B', scene: sceneB });
const B_IDX = SPORTS.length - 1;

const tickSvg = (t, done, isNext) => `      <svg class="p-tick" viewBox="0 0 393 852" aria-hidden="true">
        <line x1="${r1(t.x1)}" y1="${r1(t.y1)}" x2="${r1(t.x2)}" y2="${r1(t.y1)}" stroke="${isNext ? '#7059B8' : '#45454E'}" stroke-width="${isNext ? 1.2 : 1}"${isNext ? ' stroke-opacity="0.7"' : ''}/>
        <circle cx="${r1(t.x2)}" cy="${r1(t.y1)}" r="${isNext ? 2.2 : 2}" fill="#9B82D4"/>
      </svg>`;

function figure(caption, html, { ticks = [], wraps = [], done = false, rename = null } = {}) {
  let out = html.replace(/<figcaption[\s\S]*?<\/figcaption>/, `<figcaption class="cap"><span class="cap-name">${caption}</span></figcaption>`);
  for (const [a, b] of wraps) { if (!out.includes(a)) throw new Error('wrap target missing: ' + a); out = out.replace(a, b); }
  if (ticks.length) {
    const marker = done ? '      <article class="card is-done p-card">' : '      <article class="card p-card">';
    if (!out.includes(marker)) throw new Error('card marker missing');
    out = out.replace(marker, ticks.map(t => tickSvg(t, done, done && t.key === 'tom')).join('\n') + '\n\n' + marker);
  }
  if (rename) for (const [a, b] of rename) out = out.replaceAll(a, b);
  return out;
}

const CAP_A = {
  marathon: 'Marathon · A', track: 'Track · A', xc: 'Cross country · A',
};
const FIGS_A = {};
for (const c of COURSES) for (const done of [false, true]) {
  const html = renderPhone(A_IDX[c], done ? 'done' : 'home');
  const r = built(c, done);
  FIGS_A[c + (done ? '-done' : '-home')] = figure(CAP_A[c], html, { ticks: r.ticks, wraps: r.wraps, done });
}

/* ======================================================================
   Page assembly: use index.html only as a read-only template (head, icon defs, shared CSS)
   ====================================================================== */
let tpl = fs.readFileSync(path.join(DIR, 'index.html'), 'utf8').replace(/\r\n/g, '\n');
const swap = (src, a, b, repl) => {
  const i = src.indexOf(a), j = src.indexOf(b, i);
  if (i < 0 || j < 0) throw new Error('marker not found: ' + a);
  return src.slice(0, i) + repl + src.slice(j + b.length);
};

// B needs its own road symbol; build it once so the defs exist.
sceneB(false);
tpl = swap(tpl, '    <!-- gen:defs -->', '<!-- /gen:defs -->\n', DEFS.replace('    <!-- /gen:defs -->\n', '') + '\n' + EXTRA_DEFS.join('\n') + '\n    <!-- /gen:defs -->\n');
tpl = swap(tpl, '/* gen:home-css */', '/* /gen:home-css */', CSS);
const FLIP_CSS = `<style>
.deck { grid-template-columns: repeat(3, 393px); }
.cap { height: auto; min-height: 18px; margin-bottom: 12px; }
.cap-name { font-weight: 600; }
</style>`;
const head = tpl.slice(0, tpl.indexOf('<div class="sheet">'));
const page = (body, { title, extra = '' } = {}) => head.replace('</head>', FLIP_CSS + extra + '\n</head>') +
  `<div class="sheet">\n${title ? `<header>
  <h1 class="deck-title">${title[0]}</h1>
  <p class="deck-line">${title[1]}</p>
</header>\n` : ''}
<main class="deck">
${body}
</main>
</div>

</body>
</html>
`;
const sec = (name, note) => `  <h2 class="sec"><span class="sec-name">${name}</span>${note ? `<span class="sec-note">${note}</span>` : ''}</h2>`;
const pageA = (extra = '') => page(
  [sec('Home · A', 'Lesson 3 not started'), ...COURSES.map(c => FIGS_A[c + '-home']),
    sec('Home · A · today done'), ...COURSES.map(c => FIGS_A[c + '-done'])].join('\n\n'),
  { title: ['Relentless · Zoe Road · Variant A', 'Same scene, you travel down toward the meet: past, today, next, next, meet (nearest).'], extra });

fs.writeFileSync(path.join(DIR, 'flip-a.html'), pageA());
console.log('wrote flip-a.html');

// Comparison page (marathon): original, A, B
const CAPTIONS = { original: 'Original (road climbs up)', a: 'A: same scene, you travel down toward the meet', b: 'B: scene flipped, horizon at the bottom' };
const FIGS_C = {
  original: figure(CAPTIONS.original, renderPhone(0, 'home')),
  a: figure(CAPTIONS.a, renderPhone(A_IDX.marathon, 'home'), { ticks: built('marathon', false).ticks, wraps: built('marathon', false).wraps }),
  b: figure(CAPTIONS.b, renderPhone(B_IDX, 'home'), {
    ticks: layoutB.ticks,
    wraps: [['<span class="pc-t">From Fear to Fuel', '<span class="pc-t">From Fear<br>to Fuel']],
  }),
};
FIGS_C.a = FIGS_C.a.replaceAll('menv-h', 'menv-a').replaceAll('p-road-geo-a', 'p-road-geo-a');
if (!args.includes('--no-compare')) {
  fs.writeFileSync(path.join(DIR, 'flip-compare.html'), page([FIGS_C.original, FIGS_C.a, FIGS_C.b].join('\n\n'),
    { title: ['Relentless · Zoe Road · direction experiment', 'Marathon, lesson 3 not started. Same data, same header, week strip, Today card and tab bar on every phone.'] }));
  console.log('wrote flip-compare.html');
}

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
.sheet > header, .cap, .sec { display: none !important; }
.sheet, .deck { margin: 0 !important; padding: 0 !important; display: block !important; max-width: none !important; }
.shot { position: absolute; left: 0; top: 0; margin: 0; }
</style>`;
const solo = fig => page(fig, { extra: soloCss });

if (!args.includes('--no-png')) {
  const outDir = path.join(DIR, 'png-flip');
  fs.mkdirSync(outDir, { recursive: true });
  const shots = Object.entries(FIGS_A).map(([k, f]) => [`a-${k}`, f]);
  if (!args.includes('--no-compare')) shots.push(['original', FIGS_C.original], ['a', FIGS_C.a], ['b', FIGS_C.b]);
  for (const [name, fig] of shots) {
    const out = path.join(outDir, `${name}.png`);
    run(solo(fig), name, 393, 852, () => [`--screenshot=${out}`]);
    console.log(out);
  }
  if (!args.includes('--no-compare')) {
    const cmp = path.join(outDir, 'compare.png');
    run(fs.readFileSync(path.join(DIR, 'flip-compare.html'), 'utf8'), 'cmp', 1307, 1060, () => [`--screenshot=${cmp}`]);
    console.log(cmp);
  }
  const all = path.join(outDir, 'a-all.png');
  run(pageA(), 'all', 1307, 2050, () => [`--screenshot=${all}`]);
  console.log(all);
}

/* ======================================================================
   Layout check: measure every label in Chrome, then test it against the other labels, the pins,
   the Today card, the week strip and (marathon) the road surface.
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
  const dom = run(pageA(measureJs), 'm', 1307, 2050, () => ['--dump-dom']);
  const m = JSON.parse(dom.match(/<pre id="mresult">([\s\S]*?)<\/pre>/)[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
  const inPoly = (pt, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) c = !c; } return c; };
  const overlap = (a, b, pad = 0) => a[0] < b[0] + b[2] + pad && b[0] < a[0] + a[2] + pad && a[1] < b[1] + b[3] + pad && b[1] < a[1] + a[3] + pad;
  const order = [];
  for (const state of ['home', 'done']) for (const c of COURSES) order.push([c, state]);
  const mroad = makeRoad({ id: 'chk', todayY: 162, travelled: 'far' });
  let bad = 0;
  for (const s of m) {
    const [course, state] = order[s.si];
    console.log(`\n[${course} ${state}] card top y=${s.card[1]}`);
    const roadPoly = course === 'marathon' ? mroad.roadPoints().map(([x, y]) => [x, y + TOP]) : null;
    for (const l of s.labels) {
      const [x, y, w, h] = l.r;
      const issues = [];
      if (x < 6 || x + w > 387) issues.push('screen-edge');
      if (y + h > s.card[1] - 4) issues.push('card');
      if (y < s.week[1] + s.week[3]) issues.push('header');
      if (roadPoly) {
        let road = 0, n = 0;
        for (let px = x; px <= x + w; px += 3) for (let py = y; py <= y + h; py += 3) { n++; if (inPoly([px, py], roadPoly)) road++; }
        if (road) issues.push(`ROAD ${Math.round(100 * road / n)}%`);
      }
      for (const o of s.labels) if (s.labels.indexOf(o) > s.labels.indexOf(l) && overlap(l.r, o.r, 2)) issues.push(`label~"${o.text.slice(0, 14)}"`);
      for (const p of s.pins) { const pr = [p.r[0] + p.r[2] * 0.15, p.r[1] + p.r[3] * 0.05, p.r[2] * 0.7, p.r[3] * 0.9]; if (overlap(l.r, pr, 0)) issues.push('pin'); }
      if (issues.length) bad++;
      console.log(`  ${l.text.slice(0, 44).padEnd(44)} x${x} y${y} w${w} h${h}  ${issues.length ? '!! ' + issues.join(', ') : 'ok'}`);
    }
  }
  console.log(`\n${bad} label(s) flagged`);
}
