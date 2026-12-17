// Interactive "travel" prototype of Variant A (marathon): scrolling moves the camera down the road, day by day.
// Writes travel-prototype.html (self-contained; only the Inter webfont is fetched, Segoe UI is the fallback)
// and renders png-flip/travel-{0,3,12,25}.png (scroll = days after today; 25 = the meet day).
// Usage: node build-travel.mjs [--no-png] [--scale 2]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CSS, DEFS } from './build-road.mjs';
import * as u from './parts/util.mjs';
import * as MarathonRoad from './parts/marathon-road.mjs';
import * as EnvStatic from './parts-travel/env-static.mjs';
import { makeRoad } from './parts-flip/road-model.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const SCALE = Number(opt('--scale') ?? 2);
const { r1, rng, C } = u;
const require = createRequire(import.meta.url);

/* ------------------------------------------------------------------ lesson plan (v1 engine) */
const Z = require('../coach-journey-mockup/algorithm-v1-engine.js');
const plan = Z.build({ meets: [28], event: '3200m', level: 'highschool', struggles: ['Nerves'], hardDays: [1] });
const MON = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAYS = plan.days.filter(d => d.d <= 28).map(d => {
  const L = Z.LESSON[d.n];
  return { i: d.d - 1, dow: MON[(d.d - 1) % 7], date: 'Jan ' + (3 + d.d), md: 3 + d.d, n: d.n, title: L.t, subject: L.s, min: [3, 4, 2][d.n % 3] };
});
if (DAYS.length !== 28 || DAYS.some((d, i) => d.i !== i)) throw new Error('expected one lesson per day, Jan 4..31');
const TODAY = 2, MEET = 27;
console.log(DAYS.map(d => `${d.date} ${d.title}`).join('\n'));

/* ------------------------------------------------------------------ static art (Variant A marathon, unchanged look) */
const R = makeRoad({ id: 'travel', travelled: 'far', todayY: 162 });
const ctx = { B: R, done: false, u };
const env = EnvStatic.background(ctx);
const sidewalks = `<path d="${R.band(1.0, 1.24, R.Y_START, R.Y_END + 4)}${R.band(-1.24, -1.0, R.Y_START, R.Y_END + 4)}" fill="#343B4A"/>
        <path d="${R.band(1.22, 1.26, R.Y_START, R.Y_END + 6)}${R.band(-1.26, -1.22, R.Y_START, R.Y_END + 6)}" fill="#1B202A"/>`;
const roadDetails = MarathonRoad.roadDetails(ctx);

/* ------------------------------------------------------------------ moving props (canonical drawings, scale 1) */
const lamp = 'url(#menvt-h-lamp)';
const t = rng(41);
function tree(h) {                       // same generator and rng order as the original park trees; base at (0,0)
  let d = '';
  const grow = (x0, y0, ang, len, wdt, depth) => {
    const x1 = x0 + Math.sin(ang) * len, y1 = y0 - Math.cos(ang) * len;
    d += `<path d="M${r1(x0)} ${r1(y0)}L${r1(x1)} ${r1(y1)}" stroke="#34414A" stroke-width="${r1(wdt)}" stroke-linecap="round"/>`;
    if (depth === 0) return;
    const n = depth > 2 ? 2 : 2 + (t() < 0.5 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const a = ang + (i - (n - 1) / 2) * (0.5 + t() * 0.25) + (t() - 0.5) * 0.2;
      grow(x1, y1, a, len * (0.62 + t() * 0.14), wdt * 0.62, depth - 1);
    }
  };
  grow(0, 0, (t() - 0.5) * 0.1, h * 0.34, Math.max(1, h * 0.045), 4);
  return `<ellipse cx="0" cy="0" rx="${r1(h * 0.28)}" ry="${r1(h * 0.07)}" fill="#111816" fill-opacity="0.7"/>${d}`;
}
const trees = [[30, 168, 40], [58, 116, 26], [18, 306, 50]].map(([x, y, h]) => ({ abs: [x, y], svg: tree(h) }));
const cups = (() => {
  const tw = 44, th = 12; let s = '';
  for (let row = 0; row < 2; row++) for (let i = 0; i < 6; i++) {
    const x = -tw / 2 + 2.6 + i * (tw - 5.2) / 5 + row * 1.6, yy = -th - row * 1.6;
    s += `M${r1(x - 1.5)} ${r1(yy)}l-0.4 -4h3.8l-0.4 4Z`;
  }
  return s;
})();
const PROPS = [
  ...trees.map((p, i) => ({ ...p, period: 7.5, k0: -3 })),
  { abs: [40, 262], k0: -3, period: 5, svg:
    `<ellipse cx="0" cy="0" rx="24" ry="9" fill="${lamp}"/><rect x="-0.8" y="-30" width="1.6" height="30" rx="0.8" fill="#3A4552"/><rect x="-2.6" y="-33" width="5.2" height="3.4" rx="1.2" fill="${C.cream}" fill-opacity="0.9"/><circle cx="0" cy="-31.4" r="7" fill="${C.cream}" fill-opacity="0.06"/>` },
  { y: 314, k: 1.38, period: 0.9, road: true, svg:
    `<ellipse cx="0" cy="0" rx="16" ry="7" fill="${lamp}"/><rect x="-1.8" y="-14" width="3.6" height="14" rx="1" fill="#323B4B"/><rect x="-1.8" y="-14" width="3.6" height="2.4" rx="0.8" fill="${C.cream}" fill-opacity="0.85"/>` },
  { y: 206, k: -1.62, period: 12, road: true, sign: true, svg:
    `<ellipse cx="0" cy="0" rx="6" ry="2.5" fill="#0E1118" fill-opacity="0.7"/><rect x="-1" y="-45" width="2" height="45" rx="1" fill="#4A5366"/><rect x="-26" y="-62" width="52" height="34" rx="7.5" fill="#232936" stroke="#47536A" stroke-width="1"/><text x="0" y="-53.5" text-anchor="middle" dominant-baseline="central" font-size="8.2" font-weight="700" letter-spacing="0.8" fill="#8F9AB0">MILE</text><text class="num" x="0" y="-40.9" text-anchor="middle" dominant-baseline="central" font-size="15.6" font-weight="800" fill="${C.text}">26</text>` },
  { y: 272, k: -1.5, period: 9, road: true, svg:
    `<ellipse cx="0" cy="0.5" rx="27" ry="3" fill="#0E1118" fill-opacity="0.6"/><rect x="-22" y="-12" width="44" height="12" rx="1" fill="#22385A"/><rect x="-22" y="-12" width="44" height="1.4" fill="${C.blue}" fill-opacity="0.55"/><path d="${cups}" fill="${C.cream}" fill-opacity="0.82"/>` },
];
// water glints: 22 slots, each one instance per 11 days
for (let i = 0; i < 22; i++) PROPS.push({ glint: true, y: 200, k: 3, period: 11, shift: i * 0.5, svg: '<rect x="0" y="0" width="1" height="1" fill="#2C4E6E" fill-opacity="0.7"/>' });

/* ------------------------------------------------------------------ page */
const pageHead = (() => {
  let tpl = fs.readFileSync(path.join(DIR, 'index.html'), 'utf8').replace(/\r\n/g, '\n');
  const swap = (src, a, b, repl) => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw new Error('marker ' + a); return src.slice(0, i) + repl + src.slice(j + b.length); };
  const extraDefs = `    <symbol id="pin-done-bk" viewBox="0 0 40 50">
      <use href="#pin-shape" y="2.5" fill="#252528"/><use href="#pin-shape" fill="#252528"/>
      <g opacity="0.68"><use href="#pin-shape" y="2.5" fill="#1F1933"/><use href="#pin-shape" fill="#322854" stroke="#7059B8" stroke-width="1.6"/>
      <path d="M13.4 18.4 18 22.8 26.6 14" fill="none" stroke="#F2F2F7" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></g>
    </symbol>`;
  tpl = swap(tpl, '    <!-- gen:defs -->', '<!-- /gen:defs -->\n', DEFS.replace('    <!-- /gen:defs -->\n', '') + '\n' + extraDefs + '\n    <!-- /gen:defs -->\n');
  tpl = swap(tpl, '/* gen:home-css */', '/* /gen:home-css */', CSS);
  return tpl.slice(0, tpl.indexOf('<div class="sheet">')).replace(/<title>[^<]*<\/title>/, '<title>Relentless · Zoe Road · travel prototype</title>');
})();

const TRAVEL_CSS = `<style>
body { padding: 20px 16px 28px; }
.tv-wrap { position: fixed; left: 0; right: 0; top: 20px; display: flex; flex-direction: column; align-items: center; gap: 10px; }
.tv-title { font-size: 15px; line-height: 20px; font-weight: 700; text-align: center; }
.tv-hint { font-size: 12.5px; line-height: 18px; font-weight: 500; color: var(--muted); text-align: center; }
.tv-box { width: 393px; height: calc(852px * var(--fit, 1)); }
.tv-fit { width: 393px; transform: scale(var(--fit, 1)); transform-origin: top left; }
body.solo { padding: 0; }
body.solo .tv-title, body.solo .tv-hint { display: none; }
body.solo .tv-box { height: 852px; }
body.solo .tv-fit { transform: none; }
body.solo .tv-wrap { position: absolute; left: 0; top: 0; display: block; }
.phone { touch-action: pan-y; user-select: none; -webkit-user-select: none; cursor: grab; }
body.solo .phone { touch-action: none; }
.phone.drag { cursor: grabbing; }
.tv-stops { position: absolute; z-index: 3; left: 0; top: 188px; width: 393px; height: 574px; overflow: hidden; pointer-events: none; }
.tv-stops > * { position: absolute; left: 0; top: 0; }
#ring { width: 60px; height: 30px; border-radius: 50%; background: rgba(112, 89, 184, 0.16); border: 1.2px solid rgba(155, 130, 212, 0.7); box-sizing: border-box; }
.stop { display: none; width: 52px; height: 65px; transform-origin: 26px 63.7px; pointer-events: auto; cursor: pointer; will-change: transform, opacity; }
.stop .p-pin { position: absolute; left: 0; top: 0; z-index: 1; }
.stop .gs { position: absolute; left: 10.4px; top: 55.9px; width: 31.2px; height: 15.6px; border-radius: 50%; background: #111114; opacity: 0.88; }
.lab { display: none; white-space: nowrap; cursor: pointer; will-change: transform, opacity; }
.lab .pc { position: static; }
.lab.past .pc { opacity: 0.68; }
.lab.L .pc { text-align: right; align-items: flex-end; }
.lab .tk { position: absolute; top: 14px; right: calc(100% + 8px); width: 100px; height: 1px; background: #45454E; transform-origin: 100% 50%; transform: scaleX(0); }
.lab .tk::after { content: ""; position: absolute; right: -2px; top: -1.5px; width: 4px; height: 4px; border-radius: 50%; background: #9B82D4; }
.lab.L .tk { right: auto; left: calc(100% + 8px); transform-origin: 0 50%; }
.lab.L .tk::after { right: auto; left: -2px; }
.tv-chip { position: absolute; z-index: 5; left: 196.5px; top: 581px; display: flex; align-items: center; gap: 5px; padding: 5px 10px 5px 7px; border-radius: 14px; font-size: 10.5px; line-height: 14px; font-weight: 700; letter-spacing: 0.5px; white-space: nowrap; pointer-events: none; cursor: pointer; opacity: 0; will-change: transform, opacity; }
.tv-chip.gold { color: #ECCB5B; background: rgba(34, 28, 12, 0.92); border: 1px solid rgba(236, 203, 91, 0.5); box-shadow: 0 2px 10px rgba(0, 0, 0, 0.55); }
.tv-chip svg { width: 13px; height: 13px; }
.tv-chip .hi { color: #F5DE8C; }
.tv-back { position: absolute; z-index: 6; right: 18px; top: 198px; display: flex; align-items: center; gap: 5px; height: 28px; padding: 0 12px 0 10px; border-radius: 14px; font: inherit; font-size: 12px; font-weight: 700; color: var(--text); background: rgba(37, 37, 38, 0.94); border: 1px solid rgba(155, 130, 212, 0.55); box-shadow: 0 3px 12px rgba(0, 0, 0, 0.5); opacity: 0; transform: translateY(-6px); pointer-events: none; transition: opacity 0.18s, transform 0.18s; cursor: pointer; }
.tv-back.on { opacity: 1; transform: none; pointer-events: auto; }
.tv-back b { color: var(--accent-light); font-size: 14px; line-height: 1; }
.day { cursor: pointer; }
.day.now { box-shadow: inset 0 0 0 1px rgba(155, 130, 212, 0.7); }
.card.swap { animation: tvswap 0.2s ease-out; }
@keyframes tvswap { from { opacity: 0.35; } to { opacity: 1; } }
.card .lk { color: var(--text); }
.card.is-locked .c-unlock { gap: 6px; }
.btn.locked { background: #2C2C31; border: 1px solid #3A3A40; color: #77777F; }
</style>`;

const FLAG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 21V4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M7 5h10l-2.5 3.5L17 12H7z" fill="currentColor"/></svg>';
const FIN_CLIP_FULL = '-60,-60 460,-60 460,700 -60,700';

const body = `<div class="tv-wrap">
  <div class="tv-title">Relentless · Zoe Road · travel prototype <span style="color:var(--muted);font-weight:500">(marathon, Variant A)</span></div>
  <div class="tv-box"><div class="tv-fit">
  <figure class="shot">
    <div class="phone" id="phone">
      <span class="st-time">9:41</span>
      <span class="st-sys"><svg width="18" height="12"><use href="#s-signal"/></svg><svg width="16" height="12"><use href="#s-wifi"/></svg><svg width="26" height="12"><use href="#s-battery"/></svg></span>

      <div class="h-scroll">
        <div class="h-head">
          <div class="wordmark">RELENTLESS</div>
          <div class="pills">
            <div class="pill count">${FLAG}<span>25d</span></div>
            <div class="pill streak"><b>2</b><svg aria-hidden="true"><use href="#i-flame"/></svg></div>
          </div>
        </div>
        <div class="week" id="week"></div>
        <div class="wchev" aria-hidden="true"><svg class="ic"><use href="#i-down"/></svg></div>
      </div>

      <svg class="p-road" id="bg" viewBox="0 0 393 574" aria-hidden="true">
        ${env}
        <defs><clipPath id="finClipP"><polygon id="finClip" points="${FIN_CLIP_FULL}"/></clipPath></defs>
        <path d="${R.band(-1.15, 1.32, R.Y_START, R.Y_END + 4)}" fill="#222936"/>
        <g clip-path="url(#finClipP)">
        ${sidewalks}
        ${R.base}
        ${roadDetails}
        </g>
      </svg>
      <svg class="p-road" id="world" viewBox="0 0 393 574" aria-hidden="true">
        <g clip-path="url(#finClipP)"><path id="dashG" fill="#6C768C"/><path id="dashP" fill="#7059B8"/></g>
        <g id="propsG"></g>
        <g id="finG" visibility="hidden"><path id="finC" fill="${C.gold}"/><path id="finCream" fill="${C.cream}" fill-opacity="0.92"/></g>
        <defs><linearGradient id="tvfog" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1A1A1B"/><stop offset="1" stop-color="#1A1A1B" stop-opacity="0"/></linearGradient></defs>
        <rect width="393" height="24" fill="url(#tvfog)"/>
      </svg>

      <div class="tv-stops" id="stops">
        <i id="ring"></i>
      </div>

      <div class="tv-chip gold" id="chipMeet">${FLAG}<span>RACE · JAN 31 · 25d</span></div>

      <button class="tv-back" id="chipBack" type="button"><b>↑</b>Back to today</button>

      <div id="cardHost" style="display:contents"><article class="card p-card"></article></div>

      <nav class="tabs">
        <span class="tab"><svg class="ic"><use href="#i-toolkit"/></svg>Toolkit</span>
        <span class="tab on"><svg class="ic"><use href="#i-road"/></svg>Road</span>
        <span class="tab"><svg class="ic"><use href="#i-profile"/></svg>Profile</span>
      </nav>
      <i class="home-ind"></i>
    </div>
  </figure>
  </div></div>
  <div class="tv-hint">Scroll, drag or use ↑ ↓ (Home = today, End = meet) · tap a stop to travel to it</div>
</div>`;

const data = { DAYS, TODAY, MEET, MEET_DAYS: 25, PROPS };
const runtime = fs.readFileSync(path.join(DIR, 'parts-travel', 'runtime.js'), 'utf8');
const html = pageHead.replace('</head>', TRAVEL_CSS + '\n</head>') + body + `\n<script>window.TV = ${JSON.stringify(data)};</script>\n<script>\n${runtime}\n</script>\n</body>\n</html>\n`;
const OUT = path.join(DIR, 'travel-prototype.html');
fs.writeFileSync(OUT, html);
console.log(`wrote travel-prototype.html (${Math.round(html.length / 1024)} KB)`);

/* ------------------------------------------------------------------ screenshots */
if (!args.includes('--no-png')) {
  const chrome = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find(p => fs.existsSync(p));
  if (!chrome) throw new Error('Chrome/Edge not found');
  const tmp = path.join(os.tmpdir(), 'zoe-travel');
  fs.mkdirSync(tmp, { recursive: true });
  const outDir = path.join(DIR, 'png-flip');
  fs.mkdirSync(outDir, { recursive: true });
  const only = opt('--only');
  for (const d of [0, 3, 12, 25]) {
    if (only && Number(only) !== d) continue;
    const out = path.join(outDir, `travel-${d}.png`);
    const prof = path.join(tmp, `profile-${process.pid}`);
    try {
      execFileSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', `--user-data-dir=${prof}`,
        `--force-device-scale-factor=${SCALE}`, '--window-size=393,852', '--virtual-time-budget=4000', `--screenshot=${out}`,
        pathToFileURL(OUT).href + `?solo=1&d=${d}`], { stdio: 'ignore', timeout: 90000 });
    } finally { fs.rmSync(prof, { recursive: true, force: true }); }
    console.log(out);
  }
}
