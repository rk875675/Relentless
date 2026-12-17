// Writes downward.html: the Road home drawn so the road runs DOWN the screen
// (past days at the top, today, then the days ahead to the next meet's flag at the bottom).
// Mockup for review only, not app code. Usage: node build-downward.mjs   (run from this folder)
// Phone chrome, header, week strip and Today card CSS are read (not modified) from index.html.
// Each course is one file in ./parts-down/ (geometry in geom.mjs, pins/labels in markers.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Zones } from './parts-down/geom.mjs';
import * as Mk from './parts-down/markers.mjs';
import * as Marathon from './parts-down/marathon.mjs';
import * as Track from './parts-down/track.mjs';
import * as Xc from './parts-down/xc.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(DIR, 'index.html'), 'utf8').replace(/\r\n/g, '\n');
const baseCss = src.slice(src.indexOf('<style>') + 7, src.indexOf('/* ---------- Perspective road'));
const symbols = [...src.matchAll(/<symbol id="(?:i|s)-[a-z-]+"[\s\S]*?<\/symbol>/g)].map(m => '    ' + m[0]).join('\n');

const COURSES = [
  { id: 'marathon', name: 'Marathon', note: 'Riverfront Marathon · Sun, Jan 31', mod: Marathon, weekDays: [4, 5, 6, 7, 8, 9, 10], days: 25, why: 'Qualifying for Boston',
    caption: 'A painted-line road winds past the park, over the stone bridge and into downtown, where it finishes.' },
  { id: 'track', name: 'Track', note: 'Northside Indoor Invite · 3200 m · Sat, Jan 30', mod: Track, weekDays: [4, 5, 6, 7, 8, 9, 10], days: 24, why: 'Running with my team',
    caption: 'Six lanes run down the screen, lane 3 is yours. Stands and banners on the outside, lap counter at the finish.' },
  { id: 'xc', name: 'Cross country', note: 'Lakeside Invitational · 5K · Sat, Oct 3', mod: Xc, weekDays: [7, 8, 9, 10, 11, 12, 13], days: 24, why: 'Scoring for my team',
    caption: 'A dirt trail climbs three ridges past course flags, team tents and gold hardwoods to the finish chute.' },
];

function compose(c, done) {
  const { mod } = c;
  const zones = new Zones(mod.curve);
  zones.band = mod.band;
  const stops = Mk.layout(mod.curve, mod.band, mod.labels);
  Mk.registerZones(zones, stops);
  const ctx = { zones, stops, done, skipped: [] };
  const svg = mod.draw(ctx);
  return { svg, stops, skipped: ctx.skipped };
}

const FLAG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 21V4" fill="none" stroke="#D4AF37" stroke-width="2" stroke-linecap="round"/><path d="M7 5h10l-2.5 3.5L17 12H7z" fill="#D4AF37"/></svg>';
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DONE_MARK = '<svg width="10" height="10" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.2 6.4 11.6 13 4.6" fill="none" stroke="#F2F2F7" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const week = (days, done) => days.map((d, i) => {
  let cls = 'day', mark = '';
  if (i < 2) mark = '<i class="dotmark"></i>';
  if (i === 2) { cls += done ? ' today-done' : ' today'; if (done) mark = DONE_MARK; }
  return `<div class="${cls}"><span class="dlab">${DOW[i]}</span><span class="dnum">${d}</span><span class="dmark">${mark}</span></div>`;
}).join('\n          ');

// R Score ring, small (RScoreRing.tsx: 32 box, stroke 3). 20 is the documented starting default.
const RING = (v = 20) => { const r = 14.5, c = 2 * Math.PI * r; return `<div class="rring" aria-label="R Score ${v}"><svg width="32" height="32" viewBox="0 0 32 32"><circle cx="16" cy="16" r="${r}" fill="none" stroke="#2C2C2E" stroke-width="3"/><circle cx="16" cy="16" r="${r}" fill="none" stroke="#9B82D4" stroke-width="3" stroke-linecap="round" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - v / 100)).toFixed(1)}" transform="rotate(-90 16 16)"/></svg><b>${v}</b></div>`; };

const card = (c, done) => done
  ? `      <article class="card is-done p-card">
        <div class="done-banner">
          <div class="done-badge">
            <span class="done-check" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M2.6 8.4 6.2 12 13.4 4.6" fill="none" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
            <span>You're good for today</span>
          </div>
          <span class="done-day">Day 3</span>
        </div>
        <div class="done-summary">
          <i class="done-bar" aria-hidden="true"></i>
          <div>
            <div class="done-ltitle">Lesson 3 · Remembering Your Why</div>
            <div class="done-quote">“${c.why}”</div>
          </div>
        </div>
        <div class="btn secondary"><svg width="10" height="10" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 1.5v9l8-4.5z" fill="currentColor"/></svg>Do a practice · Your why</div>
      </article>`
  : `      <article class="card p-card">
        <div class="krow"><span>TODAY · DAY 3</span><span class="meta-r">3 min</span></div>
        <h3>Remembering Your Why</h3>
        <div class="c-details">
          <span class="c-unlock"><i class="dot cream"></i>Unlocks Your why</span>
          <span class="c-prog">Unit 1 · 3/14</span>
        </div>
        <div class="btn"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 1.5v9l8-4.5z" fill="currentColor"/></svg>Start lesson</div>
      </article>`;

export function renderPhone(c, state) {
  const done = state === 'done';
  const { svg, stops, skipped } = compose(c, done);
  if (skipped.length && !done) console.warn(`  ${c.id}: skipped props (no room): ${skipped.join(', ')}`);
  // "UP NEXT" replaces TOMORROW once today is done, as in RoadPath.tsx.
  if (done) stops.tom.l = { ...stops.tom.l, tag: 'UP NEXT · 4 MIN' };
  return `  <figure class="shot" data-id="${c.id}-${state}">
    <figcaption class="cap"><span class="cap-name">${c.name}</span><span class="cap-note">${done ? 'Today done' : 'Lesson 3 not started'}</span><span class="cap-tag">Sample</span></figcaption>
    <div class="phone">
      <span class="st-time">9:41</span>
      <span class="st-sys"><svg width="18" height="12"><use href="#s-signal"/></svg><svg width="16" height="12"><use href="#s-wifi"/></svg><svg width="26" height="12"><use href="#s-battery"/></svg></span>

      <div class="h-scroll">
        <div class="h-head">
          <div class="wordmark">RELENTLESS</div>
          <div class="pills">
            ${RING(20)}
            <div class="pill count">${FLAG}<span>${c.days}d</span></div>
            <div class="pill streak${done ? ' lit' : ''}"><b>${done ? 3 : 2}</b><svg aria-hidden="true"><use href="#i-flame"/></svg></div>
          </div>
        </div>
        <div class="week">
          ${week(c.weekDays, done)}
        </div>
      </div>

      <div class="dr">
        <svg width="393" height="584" viewBox="0 0 393 584" aria-hidden="true">
    ${svg}
        </svg>
      ${Mk.overlay(stops, done)}
      </div>

${card(c, done)}

      <nav class="tabs">
        <span class="tab"><svg class="ic"><use href="#i-toolkit"/></svg>Toolkit</span>
        <span class="tab on"><svg class="ic"><use href="#i-road"/></svg>Road</span>
        <span class="tab"><svg class="ic"><use href="#i-profile"/></svg>Profile</span>
      </nav>
      <i class="home-ind"></i>
    </div>
  </figure>`;
}

const CSS = `${baseCss}
/* ---------- Downward road ---------- */
.wordmark { letter-spacing: 2.4px; }
.rring { position: relative; width: 32px; height: 32px; flex: none; }
.rring b { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 700; font-variant-numeric: tabular-nums; }
.pill.count svg { color: #D4AF37; }
.pills { gap: 8px; }
.p-card { position: absolute; z-index: 3; left: 18px; right: 18px; bottom: 104px; }
.p-card h3 { margin-top: 6px; }
.p-card .c-details { margin-top: 11px; }
.p-card .btn { margin-top: 12px; }
${Mk.MARKER_CSS}
.note { margin-top: 10px; font-size: 13px; line-height: 18px; font-weight: 600; color: var(--accent-light); }
.caps { margin-top: 28px; display: grid; grid-template-columns: repeat(3, 393px); gap: 40px; }
.caps p { font-size: 13px; line-height: 19px; font-weight: 500; color: var(--muted); }
.caps b { display: block; margin-bottom: 2px; font-size: 14px; font-weight: 700; color: var(--text); }
.sec { grid-column: 1 / -1; margin-top: 12px; padding-top: 14px; border-top: 1px solid var(--border); display: flex; gap: 10px; align-items: baseline; font-size: 15px; font-weight: 700; }
.sec-note { font-weight: 500; color: var(--muted); font-size: 13px; }
`;

export function page() {
  const shots = state => COURSES.map(c => renderPhone(c, state)).join('\n\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<title>Relentless · Zoe Road, downward</title>
<!-- Mockup for review only. Generated by build-downward.mjs; do not ship. -->
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap">
<style>
${CSS}</style>
</head>
<body>

<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false">
  <defs>
${symbols}
  </defs>
</svg>

<div class="sheet">

<header>
  <h1 class="deck-title">Relentless · Zoe Road, running downward</h1>
  <p class="note">Mockup for review, not app code. Past days at the top, today, then the road runs down to the meet flag (days between Friday and the meet are skipped here).</p>
  <div class="caps">
${COURSES.map(c => `    <p><b>${c.name}</b>${c.caption}</p>`).join('\n')}
  </div>
</header>

<main class="deck">
  <h2 class="sec"><span>Home</span><span class="sec-note">Lesson 3 not started</span></h2>

${shots('home')}

  <h2 class="sec"><span>Home · today done</span></h2>

${shots('done')}
</main>

</div>
</body>
</html>
`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fs.writeFileSync(path.join(DIR, 'downward.html'), page());
  console.log('downward.html written');
}
export { COURSES };
