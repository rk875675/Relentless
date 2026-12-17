// Regenerates the Road home screens in index.html (between the gen:* markers).
// Usage: node build-road.mjs   (run from this folder)
//
// Marathon is Concept B's perspective road (exact geometry below) with race-day details added.
// Track and Cross country reuse B's pins, labels, header and card on their own 3D-projected courses.
// Scene details live in ./parts/*.mjs (one file per part); this file owns geometry, cameras,
// pin positions and page assembly. Preview a single phone with: node preview.mjs <sport> <state>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as u from './parts/util.mjs';
import * as M from './parts/shared-markers.mjs';
import * as MarathonEnv from './parts/marathon-environment.mjs';
import * as MarathonRoad from './parts/marathon-road.mjs';
import * as MarathonProps from './parts/marathon-props.mjs';
import * as TrackSurface from './parts/track-surface.mjs';
import * as TrackArena from './parts/track-arena.mjs';
import * as XcTerrain from './parts/xc-terrain.mjs';
import * as XcTrail from './parts/xc-trail.mjs';
import * as XcTrees from './parts/xc-trees.mjs';
import * as XcCourse from './parts/xc-course.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const FILE = path.join(DIR, 'index.html');
const { SW, TOP, f1, r1, poly, clamp } = u;

/* ======================================================================
   Concept B road model (unchanged from the approved B mockup)
   ====================================================================== */

const B = (() => {
  const H = 574, YH = -90, W = 112, F = 0.5;
  const scale = y => (y - YH) / (H - YH);
  const knots = [[700, 272, 0], [318, 200, 0.42], [204, 134, 0], [112, 262, 0], [38, 158, 0], [-40, 250, 0]];
  const Y_END = 24, Y_TODAY = 318, Y_START = 560;
  function xAt(y) {
    for (let i = 0; i < knots.length - 1; i++) {
      const [y0, x0, m0] = knots[i], [y1, x1, m1] = knots[i + 1];
      if (y <= y0 && y >= y1) {
        const u = (y0 - y) / (y0 - y1), dy = y1 - y0, u2 = u * u, u3 = u2 * u;
        return (2 * u3 - 3 * u2 + 1) * x0 + (u3 - 2 * u2 + u) * dy * m0 + (-2 * u3 + 3 * u2) * x1 + (u3 - u2) * dy * m1;
      }
    }
    throw new Error('y out of range ' + y);
  }
  const slope = y => (xAt(y + 0.01) - xAt(y - 0.01)) / 0.02;
  function offset(y, k) {
    const m = slope(y);
    let nx = 1 / F, ny = -m;
    const len = Math.hypot(nx, ny); nx /= len; ny /= len;
    const s = W * scale(y) * k;
    return [xAt(y) + nx * s, y + ny * s * F];
  }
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
  function roadOutline(lip) {
    const L = ys.map(y => offset(y, -1));
    const R = ys.map(y => offset(y, 1)).reverse();
    const y = Y_END, m = slope(y);
    let tx = m, ty = 1 / F; { const l = Math.hypot(tx, ty); tx /= l; ty /= l; }
    let nx = 1 / F, ny = -m; { const l = Math.hypot(nx, ny); nx /= l; ny /= l; }
    const s = W * scale(y), cx = xAt(y), cap = [];
    for (let i = 1; i < 24; i++) {
      const a = Math.PI * i / 24;
      cap.push([cx + (-nx * Math.cos(a) - tx * Math.sin(a)) * s, y + (-ny * Math.cos(a) - ty * Math.sin(a)) * s * F]);
    }
    const all = L.concat(cap, R).map(([x, yy]) => [x, yy + (lip ? 10 * scale(yy) : 0)]);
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
  const symbol = `    <symbol id="p-road-geo" viewBox="0 0 393 574">
      <path fill="#0E1118" d="${roadOutline(true)}"/>
      <path fill="#2C313C" d="${roadOutline(false)}"/>
      <path fill="#5C667A" d="${band(-0.86, -0.80, Y_START, Y_END + 4)}${band(0.80, 0.86, Y_START, Y_END + 4)}"/>
      <path fill="#6C768C" d="${dashes(26, 22, 0.035, Y_TODAY - 4, 48)}"/>
      <path fill="#7059B8" d="${dashes(26, 22, 0.035, Y_START, Y_TODAY)}"/>
    </symbol>`;
  return { scale, xAt, offset, band, symbol, Y_END, Y_START };
})();

/* ======================================================================
   Shared pieces (B's pins, labels, header, card)
   ====================================================================== */

const CHECK_SVG = '<svg class="ic" viewBox="0 0 16 16"><use href="#i-check"/></svg>';
const FLAG_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 21V4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M7 5h10l-2.5 3.5L17 12H7z" fill="currentColor"/></svg>';

// Pin symbols are 40x50 with the tip at (20,49).
const pin = (kind, tx, ty, w) =>
  `<svg class="p-pin${kind === 'pin-today' ? ' is-today' : kind === 'pin-meet' ? ' is-meet' : ''}" style="left:${r1(tx - w / 2)}px;top:${r1(ty + TOP - w * 1.225)}px" width="${r1(w)}" height="${r1(w * 1.25)}" aria-hidden="true"><use href="#${kind}"/></svg>`;
const pinBacking = (tx, ty, w) =>
  `<svg class="p-pin" style="left:${r1(tx - w / 2)}px;top:${r1(ty + TOP - w * 1.225)}px" width="${r1(w)}" height="${r1(w * 1.25)}" viewBox="0 0 40 50" aria-hidden="true"><use href="#pin-shape" y="2.5" fill="#252528"/><use href="#pin-shape" fill="#252528"/></svg>`;
const { shadow, meetHalo, todayHalo, nextRing } = M;

const pc = (style, tag, title, cls = '') => `<div class="pc${cls}" style="${style}">
        <span class="pc-tag">${tag}</span>
        <span class="pc-t${cls.includes('meet') ? ' strong' : ''}">${title}</span>
      </div>`;

// Lessons are the same for every sport; only the race changes.
function overlay(sp, state, P) {
  const done = state === 'done';
  const o = [];
  o.push(pinBacking(P.past.x, P.past.y, P.past.w));
  o.push(`<div class="p-past">
        ${pin('pin-done', P.past.x, P.past.y, P.past.w)}
        <div class="pc" style="${P.past.label}">
          <span class="pc-tag"><i class="dot blue"></i>Reframe · 3 min</span>
          <span class="pc-t">From Fear to Fuel${CHECK_SVG}</span>
        </div>
      </div>`);
  o.push(pin('pin-meet', P.meet.x, P.meet.y, P.meet.w * 1.15));
  o.push(`<div class="pc" style="${P.meet.label}">
        <span class="pc-tag"><span class="meet">${sp.raceTag}</span><span class="hi">${sp.days}d</span></span>
        <span class="pc-t strong">${sp.race}</span>
      </div>`);
  if (P.tick) {
    const [x1, y1, x2] = P.tick;
    o.push(`<svg class="p-tick" viewBox="0 0 393 852" aria-hidden="true">
        <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y1}" stroke="${done ? '#7059B8' : '#45454E'}" stroke-width="${done ? 1.2 : 1}"${done ? ' stroke-opacity="0.7"' : ''}/>
        <circle cx="${x2}" cy="${y1}" r="${done ? 2.2 : 2}" fill="#9B82D4"/>
      </svg>`);
  }
  o.push(pin('pin-lock', P.fri.x, P.fri.y, P.fri.w * 1.15));
  o.push(`<div class="pc fri" style="${P.fri.label}">
        <span class="pc-tag">FRI · 2 MIN</span>
        <span class="pc-t">Making Your<br>Routine Stick</span>
      </div>`);
  o.push(pin(done ? 'pin-next' : 'pin-lock', P.tom.x, P.tom.y, P.tom.w * 1.15));
  o.push(`<div class="pc" style="${P.tom.label}">
        <span class="pc-tag"><span class="hi">${done ? 'UP NEXT' : 'TOMORROW'} · 4 MIN</span></span>
        <span class="pc-t">Building Your<br>Pre-Race Routine</span>
      </div>`);
  o.push(done ? pin('pin-done-today', P.today.x, P.today.y, P.today.w * 0.92) : pin('pin-today', P.today.x, P.today.y, P.today.w));
  return o.join('\n\n      ');
}

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DONE_MARK = '<svg width="10" height="10" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.2 6.4 11.6 13 4.6" fill="none" stroke="#F2F2F7" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const week = (days, done) => days.map((d, i) => {
  let cls = 'day', mark = '';
  if (i < 2) mark = '<i class="dotmark"></i>';
  if (i === 2) { cls += done ? ' today-done' : ' today'; if (done) mark = DONE_MARK; }
  return `<div class="${cls}"><span class="dlab">${DOW[i]}</span><span class="dnum">${d}</span><span class="dmark">${mark}</span></div>`;
}).join('\n          ');

const card = (sp, done) => done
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
            <div class="done-quote">“${sp.why}”</div>
          </div>
        </div>
        <div class="btn secondary"><svg width="10" height="10" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 1.5v9l8-4.5z" fill="currentColor"/></svg>Do a practice · Your why</div>
      </article>`
  : `      <article class="card p-card">
        <div class="krow"><span>TODAY · LESSON 3</span><span class="meta-r">3 min</span></div>
        <h3>Remembering Your Why</h3>
        <div class="c-details">
          <span class="c-unlock"><i class="dot cream"></i>Unlocks Your why</span>
          <span class="c-prog">Unit 1 · 3/14</span>
        </div>
        <div class="btn"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 1.5v9l8-4.5z" fill="currentColor"/></svg>Start lesson</div>
      </article>`;

const phone = (sp, state) => {
  const done = state === 'done';
  const sc = sp.scene(done);
  return `  <figure class="shot">
    <figcaption class="cap"><span class="cap-name">${sp.name}</span><span class="cap-note">${sp.note}</span><span class="cap-tag">Sample</span></figcaption>
    <div class="phone">
      <span class="st-time">9:41</span>
      <span class="st-sys"><svg width="18" height="12"><use href="#s-signal"/></svg><svg width="16" height="12"><use href="#s-wifi"/></svg><svg width="26" height="12"><use href="#s-battery"/></svg></span>

      <div class="h-scroll">
        <div class="h-head">
          <div class="wordmark">RELENTLESS</div>
          <div class="pills">
            <div class="pill count">${FLAG_SVG}<span>${sp.days}d</span></div>
            <div class="pill streak${done ? ' lit' : ''}"><b>${done ? 3 : 2}</b><svg aria-hidden="true"><use href="#i-flame"/></svg></div>
          </div>
        </div>
        <div class="week">
          ${week(sp.weekDays, done)}
        </div>
        <div class="wchev" aria-hidden="true"><svg class="ic"><use href="#i-down"/></svg></div>
      </div>

      <svg class="p-road" viewBox="0 0 393 574" aria-hidden="true">
        ${sc.svg}
        <defs><linearGradient id="fog-${sp.name.length}-${state}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1A1A1B"/><stop offset="1" stop-color="#1A1A1B" stop-opacity="0"/></linearGradient></defs>
        <rect width="393" height="${sp.fog ?? 24}" fill="url(#fog-${sp.name.length}-${state})"/>
      </svg>

      ${overlay(sp, state, sc.P)}

${card(sp, done)}

      <nav class="tabs">
        <span class="tab"><svg class="ic"><use href="#i-toolkit"/></svg>Toolkit</span>
        <span class="tab on"><svg class="ic"><use href="#i-road"/></svg>Road</span>
        <span class="tab"><svg class="ic"><use href="#i-profile"/></svg>Profile</span>
      </nav>
      <i class="home-ind"></i>
    </div>
  </figure>`;
};

/* ======================================================================
   Marathon: Concept B + race-day details
   ====================================================================== */

function marathonScene(done) {
  const ctx = { B, done, u };
  const o = [
    MarathonEnv.background(ctx),
    '<use href="#p-road-geo" width="393" height="574"/>',
    MarathonRoad.roadDetails(ctx),
    MarathonProps.props(ctx),
    MarathonEnv.foreground(ctx),
    shadow(158, 38, 9),
    shadow(262, 112, 12),
    done ? shadow(134, 204, 17, nextRing) : shadow(134, 204, 16),
    todayHalo(200, 318, 50, done),
  ];
  return {
    svg: o.filter(Boolean).join('\n        '),
    P: {
      past: { x: 225, y: 384, w: 32, label: 'left:18px;top:520px' },
      meet: { x: 158, y: 38, w: 26, label: 'left:204px;top:198px' },
      fri: { x: 262, y: 112, w: 28, label: 'right:210px;top:268px;text-align:right;align-items:flex-end' },
      tom: { x: 134, y: 204, w: 34, label: 'left:214px;top:362px' },
      today: { x: 200, y: 318, w: 50 },
      tick: [154, 376, 206],
    },
  };
}

/* ======================================================================
   Track: semi first person, coming off the bend into the straight
   ====================================================================== */

function trackScene(done) {
  const lw = 1.22, N = 6, R0 = 17.5, A = 0.75, S = 80;
  const SA = A * R0;
  // Point on the track: s = distance along the inner edge, e = meters out from the inner edge.
  function P(s, e) {
    if (s <= SA) { const th = s / R0, r = R0 + e; return [-R0 + r * Math.cos(th), r * Math.sin(th)]; }
    const r = R0 + e, bx = -R0 + r * Math.cos(A), bz = r * Math.sin(A), t = s - SA;
    return [bx - Math.sin(A) * t, bz + Math.cos(A) * t];
  }
  const camS = -3, camE = 3.4 * lw, camH = 10.3, yaw = 0.45;
  const [cx0, cz0] = P(camS, camE);
  const th0 = camS / R0 + yaw;
  const fx = -Math.sin(th0), fz = Math.cos(th0);
  const F = 330, HY = -22;
  const proj = (x, z, h = 0) => {
    const dx = x - cx0, dz = z - cz0, d = dx * fx + dz * fz, lat = dx * fz - dz * fx;
    return [196 + F * lat / d, HY + F * (camH - h) / d, d];
  };
  const at = (s, e, h = 0) => proj(...P(s, e), h);
  const S0 = camS + 3, S1 = SA + S;
  const samples = []; for (let s = S0; s <= S1; s += (s < 30 ? 0.5 : 1.2)) samples.push(s);
  // Only keep samples where both edges are in front of the camera.
  const visible = (s, e0, e1, h0 = 0, h1 = 0) => at(s, e0, h0)[2] > 2 && at(s, e1, h1)[2] > 2;
  const strip = (e0, e1, s0 = S0, s1 = S1) => {
    const ss = samples.filter(s => s >= s0 && s <= s1 && visible(s, e0, e1));
    return poly(ss.map(s => at(s, e0)).concat(ss.map(s => at(s, e1)).reverse()));
  };

  const stripH = (e0, h0, e1, h1, s0 = S0, s1 = S1) => {
    const ss = samples.filter(s => s >= s0 && s <= s1 && visible(s, e0, e1, h0, h1));
    return poly(ss.map(s => at(s, e0, h0)).concat(ss.map(s => at(s, e1, h1)).reverse()));
  };

  const sFin = camS + 58;
  // Point on the line of the straight (extended back past the bend): t = m along it from the
  // bend exit, e = m out from the inner edge (negative = infield).
  const atLine = (t, e, h = 0) => {
    const r = R0 + e;
    return proj(-R0 + r * Math.cos(A) - Math.sin(A) * t, r * Math.sin(A) + Math.cos(A) * t, h);
  };
  const ctx = { at, atLine, SA, strip, stripH, lw, N, camS, sFin, S0, S1, F, done, u };
  const o = [TrackArena.under(ctx), TrackSurface.surface(ctx), TrackArena.over(ctx)].filter(Boolean);

  // Lesson stops in lane 3.
  const eL = 2.5 * lw;
  const pos = s => { const [x, y] = at(s, eL); return { x, y }; };
  const today = pos(camS + 8.4), tom = pos(camS + 14.6), fri = pos(camS + 24), meet = pos(sFin), past = pos(camS + 6.9);
  o.push(meetHalo(meet.x, meet.y, 11));
  o.push(shadow(fri.x, fri.y, 12));
  o.push(done ? shadow(tom.x, tom.y, 17, nextRing) : shadow(tom.x, tom.y, 16));
  o.push(todayHalo(today.x, today.y, 50, done));

  return {
    svg: o.join('\n        '),
    P: {
      past: { ...past, w: 32, label: 'left:18px;top:520px' },
      meet: { ...meet, w: 26, label: `left:${r1(meet.x + 24)}px;top:${r1(meet.y + TOP - 30)}px` },
      fri: { ...fri, w: 28, label: `left:${r1(fri.x + 20)}px;top:${r1(fri.y + TOP - 34)}px` },
      tom: { ...tom, w: 34, label: `left:${r1(tom.x + 26)}px;top:${r1(tom.y + TOP - 40)}px` },
      today: { ...today, w: 50 },
    },
  };
}

/* ======================================================================
   Cross country: trail over rolling hills (painter's-order heightfield)
   ====================================================================== */

function xcScene(done) {
  const { ground } = XcTerrain, { trailX, TW } = XcTrail;
  const camZ = 0, camH = 5.6, camY = ground(0, camZ) + camH;
  const F = 560, HY = 10;
  const proj = (x, z, h) => { const d = z - camZ; return [196 + F * x / d, HY + F * (camY - h) / d, d]; };
  const pt = (x, z, lift = 0) => proj(x, z, ground(x, z) + lift);
  const zFin = 54;
  const ctx = { pt, proj, ground, trailX, TW, F, camZ, zFin, done, u };

  const rows = [];
  for (let z = 140; z > 4.2; z -= Math.max(0.35, 0.05 * z)) rows.push(z);
  rows.push(4.2);
  const objs = [...XcTrees.objects(ctx), ...XcCourse.objects(ctx)].sort((a, b) => b.z - a.z);

  const o = [];
  let oi = 0;
  for (let i = 0; i < rows.length; i++) {
    const z = rows[i], zn = rows[i + 1] ?? z;
    o.push(XcTerrain.slab(ctx, z, zn));
    if (zn < z) o.push(XcTrail.segment(ctx, z, zn));
    while (oi < objs.length && objs[oi].z >= zn) { o.push(objs[oi].draw()); oi++; }
  }

  const pos = z => { const [x, y] = pt(trailX(z), z); return { x, y }; };
  const today = pos(9.7), tom = pos(16.0), fri = pos(32.5), meet = pos(zFin), past = pos(7.9);
  const s = [shadow(meet.x, meet.y, 9), shadow(fri.x, fri.y, 12),
    done ? shadow(tom.x, tom.y, 17, nextRing) : shadow(tom.x, tom.y, 16),
    todayHalo(today.x, today.y, 50, done)];
  return {
    svg: o.join('\n        ') + '\n        ' + s.join('\n        '),
    P: {
      past: { ...past, w: 32, label: 'left:18px;top:520px' },
      meet: { ...meet, w: 26, label: `left:${r1(meet.x + 24)}px;top:${r1(meet.y + TOP - 30)}px` },
      fri: { ...fri, w: 28, label: `left:${r1(fri.x + 22)}px;top:${r1(fri.y + TOP - 42)}px` },
      tom: { ...tom, w: 34, label: `left:${r1(tom.x + 26)}px;top:${r1(tom.y + TOP - 32)}px` },
      today: { ...today, w: 50 },
    },
  };
}

/* ======================================================================
   Page assembly
   ====================================================================== */

const SPORTS = [
  { name: 'Marathon', note: 'Riverfront Marathon · Sun, Jan 31', weekDays: [4, 5, 6, 7, 8, 9, 10], days: 25,
    raceTag: 'RACE · JAN 31', race: 'Riverfront Marathon', why: 'Qualifying for Boston', scene: marathonScene },
  { name: 'Track', note: 'Northside Indoor Invite · 3200 m', weekDays: [4, 5, 6, 7, 8, 9, 10], days: 24,
    raceTag: 'MEET · JAN 30', race: 'Northside Indoor Invite', why: 'Running with my team', scene: trackScene },
  { name: 'Cross country', note: 'Lakeside Invitational · 5K', weekDays: [7, 8, 9, 10, 11, 12, 13], days: 24,
    raceTag: 'MEET · OCT 3', race: 'Lakeside Invitational', why: 'Scoring for my team', scene: xcScene, fog: 24 },
];

const DECK = `  <!-- gen:deck -->
  <h2 class="sec"><span class="sec-name">Home</span><span class="sec-note">Lesson 3 not started</span></h2>

${SPORTS.map(s => phone(s, 'home')).join('\n\n')}

  <h2 class="sec"><span class="sec-name">Home · today done</span></h2>

${SPORTS.map(s => phone(s, 'done')).join('\n\n')}
  <!-- /gen:deck -->`;

const DEFS = `    <!-- gen:defs -->
${M.PIN_DEFS}
${B.symbol}
    <!-- /gen:defs -->
`;

const CSS = `/* gen:home-css */
/* ---------- Home ---------- */

.h-scroll {
  position: absolute; z-index: 1; top: 54px; left: 0; right: 0; bottom: 90px;
  padding: 8px 18px 0;
  display: flex; flex-direction: column;
  overflow: hidden;
}
.h-head { height: 36px; flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.wordmark { flex: none; font-size: 24px; line-height: 32px; font-weight: 800; letter-spacing: 3px; }
.pills { flex: none; display: flex; align-items: center; gap: 8px; }
.pill {
  height: 32px; display: flex; align-items: center;
  border: 1px solid var(--border); border-radius: 20px; background: var(--surface);
}
.pill.count { gap: 5px; padding: 0 12px 0 10px; color: var(--accent-light); font-size: 13px; font-weight: 700; letter-spacing: 0.4px; }
.pill.count svg { width: 14px; height: 14px; }
.pill.streak { gap: 4px; padding: 0 10px 0 12px; }
.pill.streak b { font-size: 18px; line-height: 1; font-weight: 700; font-variant-numeric: tabular-nums; }
.pill.streak svg { width: 16px; height: 16px; color: var(--flame); }
.pill.streak.lit { border-color: rgba(245, 158, 11, 0.45); background: rgba(245, 158, 11, 0.10); }

.week { margin-top: 12px; height: 62px; flex: none; display: grid; grid-template-columns: repeat(7, 1fr); gap: 3px; }
.day { display: flex; flex-direction: column; align-items: center; padding-top: 7px; border-radius: 14px; }
.dlab { font-size: 11px; line-height: 14px; font-weight: 500; color: var(--muted); }
.dnum { margin-top: 2px; font-size: 16px; line-height: 20px; font-weight: 700; font-variant-numeric: tabular-nums; }
.dmark { height: 10px; margin-top: 2px; display: flex; align-items: center; justify-content: center; }
.dotmark { width: 5px; height: 5px; border-radius: 50%; background: var(--accent-light); }
.day.today { background: var(--accent); }
.day.today .dlab, .day.today .dnum { color: var(--white); }
.day.today-done { background: var(--surface); border: 1px solid rgba(242, 242, 247, 0.7); padding-top: 6px; }
.day.today-done .dlab, .day.today-done .dnum { color: var(--text); }

.wchev { height: 16px; flex: none; display: flex; align-items: center; justify-content: center; color: var(--faint); }
.wchev svg { width: 16px; height: 16px; }

/* Today card */
.card {
  background: var(--surface);
  border: 1.5px solid var(--hero-border);
  border-radius: 18px;
  padding: 14px 14px 12px;
  display: flex; flex-direction: column;
}
.krow { display: flex; align-items: center; justify-content: space-between; min-height: 16px; font-size: 11px; line-height: 14px; font-weight: 700; letter-spacing: 0.4px; color: var(--accent-light); }
.krow .meta-r { color: var(--muted); font-weight: 600; letter-spacing: 0; }
.card h3 { margin-top: 5px; font-size: 19px; line-height: 23px; font-weight: 800; letter-spacing: -0.35px; color: var(--text); }
.c-details {
  margin-top: 10px;
  padding-top: 9px;
  border-top: 1px solid var(--border);
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  font-size: 12px; line-height: 16px; font-weight: 600; color: var(--text);
}
.c-unlock { display: flex; align-items: center; gap: 6px; }
.c-unlock .dot { width: 7px; height: 7px; }
.c-prog { color: var(--muted); font-weight: 500; }

.card.is-done { border: 1px solid #3D3D45; padding: 15px 14px 13px; }
.done-banner { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.done-badge { display: flex; align-items: center; gap: 9px; font-size: 16.5px; line-height: 20px; font-weight: 800; letter-spacing: -0.35px; color: var(--text); }
.done-check { width: 28px; height: 28px; flex: none; border-radius: 50%; background: var(--accent); border-bottom: 2px solid #4A3782; display: flex; align-items: center; justify-content: center; }
.done-check svg { width: 14px; height: 14px; }
.done-day { font-size: 11px; line-height: 14px; font-weight: 600; color: var(--muted); white-space: nowrap; }
.done-summary {
  margin-top: 11px;
  padding-top: 10px;
  border-top: 1px solid var(--border);
  display: flex; align-items: center; gap: 9px;
}
.done-bar { width: 3px; height: 32px; flex: none; border-radius: 2px; background: var(--cream); }
.done-ltitle { font-size: 11px; line-height: 14px; font-weight: 600; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.done-quote { margin-top: 2px; font-size: 15px; line-height: 19px; font-weight: 700; color: var(--text); }

.btn {
  height: 44px; display: flex; align-items: center; justify-content: center; gap: 7px;
  border-radius: 12px; background: var(--accent); color: var(--white);
  font-size: 15px; line-height: 18px; font-weight: 700;
}
.btn.secondary {
  height: 40px;
  background: #2C2C31;
  border: 1px solid #43434B;
  color: var(--text);
  font-size: 13.5px;
}
.btn.secondary svg { color: var(--accent-light); }

.dot { display: block; flex: none; border-radius: 50%; }
.blue { background: var(--blue); }
.coral { background: var(--coral); }
.gold { background: var(--gold); }
.cream { background: var(--cream); }

/* ---------- Perspective road (all sports) ---------- */

.p-road { position: absolute; z-index: 2; left: 0; top: 188px; width: 393px; height: 574px; overflow: hidden; }
${M.MARKER_CSS}
.p-card { position: absolute; z-index: 3; left: 18px; right: 18px; bottom: 104px; }
.p-card h3 { margin-top: 6px; }
.p-card .c-details { margin-top: 11px; }
.p-card .btn { margin-top: 12px; }
/* /gen:home-css */`;

export function renderPhone(sportIndex, state) { return phone(SPORTS[sportIndex], state); }
export { CSS, DEFS, SPORTS };

function swap(src, start, end, replacement) {
  const a = src.indexOf(start), b = src.indexOf(end, a);
  if (a < 0 || b < 0) throw new Error('marker not found: ' + start);
  return src.slice(0, a) + replacement + src.slice(b + end.length);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const raw = fs.readFileSync(FILE, 'utf8');
  const CRLF = raw.includes('\r\n');
  let html = raw.replace(/\r\n/g, '\n');
  if (!html.includes('<!-- gen:defs -->')) html = html.replace('  </defs>', '    <!-- gen:defs -->\n    <!-- /gen:defs -->\n  </defs>');
  html = swap(html, '    <!-- gen:defs -->', '<!-- /gen:defs -->\n', DEFS);
  html = swap(html, '/* gen:home-css */', '/* /gen:home-css */', CSS);
  html = swap(html, '  <!-- gen:deck -->', '<!-- /gen:deck -->', DECK);
  fs.writeFileSync(FILE, CRLF ? html.replace(/\n/g, '\r\n') : html);
  console.log('index.html updated');
}
