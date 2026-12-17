// Variant A for all three courses: "same scene, you travel down toward the meet".
// The art of each course is the approved Road scene, unchanged except what the reversed travel requires:
//   - the five stops are ordered past (far, top) -> today -> tomorrow -> Friday -> meet (nearest, just above the Today card)
//   - the finish band moves under the meet pin (returned separately as `finish`)
//   - the "already travelled" purple highlight runs from Today away from the viewer (it is behind you now)
//   - marathon: the road is drawn with plain <path>s (no <symbol>/<use>) so it also works in react-native-svg
// buildA(course, done) -> { art, finish, marks, P, ticks, stops, wraps }
//   art     background SVG fragments (scene coords 393 x 574), identical for home/done except gradient ids
//   finish  the gold finish band / posts, or '' (own layer)
//   marks   state dependent ground marks under the pins (contact shadows, Today halo, "next" ring)
//   P       pin + label positions for build-road.mjs's overlay()
import * as u from '../parts/util.mjs';
import * as M from '../parts/shared-markers.mjs';
import * as MarathonEnv from '../parts/marathon-environment.mjs';
import * as MarathonRoad from '../parts/marathon-road.mjs';
import * as TrackArena from '../parts/track-arena.mjs';
import * as XcTerrain from '../parts/xc-terrain.mjs';
import * as XcTrees from '../parts/xc-trees.mjs';
import * as FlipProps from './marathon-props-flip.mjs';
import * as FlipTrackSurface from './track-surface-flip.mjs';
import * as FlipTrackArena from './track-arena-flip.mjs';
import * as FlipXcTrail from './xc-trail-flip.mjs';
import * as FlipXcCourse from './xc-course-flip.mjs';
import { makeRoad, placeLabels } from './road-model.mjs';

const { TOP, r1, poly } = u;
const { shadow, todayHalo, nextRing } = M;

// Pin tips (scene px) top to bottom: [past, today, next1, next2, meet].
export const STOP_Y = [86, 162, 238, 308, 372];
export const KEYS = ['past', 'today', 'tom', 'fri', 'meet'];
// Pin widths as passed to overlay() (it draws tom/fri/meet at 1.15x).
export const PIN_W = { past: 26, today: 40, tom: 36, fri: 38, meet: 40 };
export const PIN_SCALE = { past: 26 / 40, today: 1, tom: 36 * 1.15 / 40, fri: 38 * 1.15 / 40, meet: 40 * 1.15 / 40 };
const LAB = {
  marathon: { past: [132, 33], tom: [114, 50], fri: [92, 46], meet: [108, 50] }, // meet title wraps (no room beside the wide near road)
};

const shadows = (P, done) => [
  shadow(P.meet.x, P.meet.y, 12),
  shadow(P.fri.x, P.fri.y, 13),
  done ? shadow(P.tom.x, P.tom.y, 17, nextRing) : shadow(P.tom.x, P.tom.y, 15),
  todayHalo(P.today.x, P.today.y, 50, done),
].join('\n        ');

function basePins(posAtY, stopY = STOP_Y) {
  const P = {};
  KEYS.forEach((k, i) => { const q = posAtY(stopY[i]); P[k] = { ...q, w: PIN_W[k] }; });
  return P;
}

/* ---------------------------------- marathon ---------------------------------- */
function marathon(done) {
  const R = makeRoad({ id: 'p-road-geo-a', todayY: STOP_Y[1], travelled: 'far' });
  const P = basePins(y => ({ x: R.xAt(y), y }));
  const ticks = placeLabels(R, P, {
    LAB: LAB.marathon,
    PREF_SIDE: { past: 'L', tom: 'R', fri: 'R', meet: 'L' },
    PREF_DY: { past: -30, tom: -30, fri: -32, meet: -28 },
  });
  const ctx = { B: R, done, u };
  const art = [
    MarathonEnv.background(ctx),
    R.paths,
    MarathonRoad.roadDetails(ctx),
    FlipProps.props(ctx, { part: 'rest' }),
  ].filter(Boolean).join('\n        ');
  const finish = FlipProps.props(ctx, { part: 'finish', finishY: P.meet.y + 17, finishDepth: 15 });
  return {
    art, finish, P, ticks,
    marks: shadows(P, done),
    wraps: [['<span class="pc-t strong">Riverfront Marathon</span>', '<span class="pc-t strong">Riverfront<br>Marathon</span>']],
  };
}

/* ---------------------------------- track ---------------------------------- */
// Camera/oval copied from build-road.mjs trackScene.
function trackGeo() {
  const lw = 1.22, N = 6, R0 = 17.5, A = 0.75, S = 80;
  const SA = A * R0;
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
  return { lw, N, SA, S, camS, F, at, proj, P };
}

function track(done) {
  const { lw, N, SA, S, camS, F, at, proj, P: Pm } = trackGeo();
  const S0 = camS + 3, S1 = SA + S, sEnd = camS + 58;   // sEnd = where the finish used to be (far end)
  const samples = []; for (let s = S0; s <= S1; s += (s < 30 ? 0.5 : 1.2)) samples.push(s);
  const visible = (s, e0, e1, h0 = 0, h1 = 0) => at(s, e0, h0)[2] > 2 && at(s, e1, h1)[2] > 2;
  const strip = (e0, e1, s0 = S0, s1 = S1) => {
    const ss = samples.filter(s => s >= s0 && s <= s1 && visible(s, e0, e1));
    return poly(ss.map(s => at(s, e0)).concat(ss.map(s => at(s, e1)).reverse()));
  };
  const stripH = (e0, h0, e1, h1, s0 = S0, s1 = S1) => {
    const ss = samples.filter(s => s >= s0 && s <= s1 && visible(s, e0, e1, h0, h1));
    return poly(ss.map(s => at(s, e0, h0)).concat(ss.map(s => at(s, e1, h1)).reverse()));
  };
  const eL = 2.5 * lw;
  // s for a wanted scene y along lane 3 (y falls as s grows): bisection.
  const sAtY = y => { let a = S0 - 2, b = S1; for (let i = 0; i < 60; i++) { const m = (a + b) / 2; if (at(m, eL)[1] > y) a = m; else b = m; } return (a + b) / 2; };
  const posAtY = y => { const s = sAtY(y); const [x, yy] = at(s, eL); return { x, y: yy, s }; };
  const stopY = [86, 160, 262, 320, 372];
  const P = basePins(posAtY, stopY);
  const sToday = sAtY(stopY[1]);
  const sFin = sAtY(P.meet.y + 12) - 0.4;   // band centre ~12 px under the meet pin tip
  const ctx = { at, atLine: null, SA, strip, stripH, lw, N, camS, sFin, sEnd, sToday, S0, S1, F, done, u, finishThick: 0.3 };
  const art = [TrackArena.under(ctx), FlipTrackSurface.surface(ctx), FlipTrackArena.over(ctx)].filter(Boolean).join('\n        ');
  const finish = FlipTrackSurface.finish(ctx);
  return { art, finish, P, ticks: [], marks: shadows(P, done), wraps: [], lay: { sides: { past: 'R', tom: 'R', fri: 'R', meet: 'L' }, dy: { past: -30, tom: -26, fri: -24, meet: -28 }, gap: 14 } };
}

/* ---------------------------------- cross country ---------------------------------- */
function xc(done) {
  const { ground } = XcTerrain, { trailX, TW } = FlipXcTrail;
  const camZ = 0, camH = 5.6, camY = ground(0, camZ) + camH;
  const F = 560, HY = 10;
  const proj = (x, z, h) => { const d = z - camZ; return [196 + F * x / d, HY + F * (camY - h) / d, d]; };
  const pt = (x, z, lift = 0) => proj(x, z, ground(x, z) + lift);
  const zEnd = 54;   // the trail still ends where the original ends
  // z for a wanted scene y on the trail (visible part only: scan from the camera outward, take the first crossing)
  const zAtY = y => {
    let prev = null;
    for (let z = 4.4; z < 56; z += 0.02) {
      const yy = pt(trailX(z), z)[1];
      if (yy <= y) return z;
      prev = yy;
    }
    return null;
  };
  const posAtY = y => { const z = zAtY(y); const [x, yy] = pt(trailX(z), z); return { x, y: yy, z }; };
  const P = basePins(posAtY);
  const zToday = P.today.z, zMeet = P.meet.z;
  const ctx = { pt, proj, ground, trailX, TW, F, camZ, zFin: zMeet, zEnd, zToday, done, u, zBand0: zAtY(P.meet.y + 16), zBand1: zAtY(P.meet.y + 5) };

  const rows = [];
  for (let z = 140; z > 4.2; z -= Math.max(0.35, 0.05 * z)) rows.push(z);
  rows.push(4.2);
  const objs = [...XcTrees.objects(ctx), ...FlipXcCourse.objects(ctx)].sort((a, b) => b.z - a.z);
  const o = [];
  let oi = 0;
  for (let i = 0; i < rows.length; i++) {
    const z = rows[i], zn = rows[i + 1] ?? z;
    o.push(XcTerrain.slab(ctx, z, zn));
    if (zn < z) o.push(FlipXcTrail.segment(ctx, z, zn));
    while (oi < objs.length && objs[oi].z >= zn) { o.push(objs[oi].draw()); oi++; }
  }
  return {
    art: o.join('\n        '), finish: FlipXcCourse.finishBand(ctx), P, ticks: [], marks: shadows(P, done), wraps: [],
    lay: { sides: { past: 'R', tom: 'R', fri: 'R', meet: 'L' }, dy: { past: -30, tom: -36, fri: -30, meet: -36 }, gap: 10 },
  };
}

const BUILDERS = { marathon, track, xc };
export const COURSES = ['marathon', 'track', 'xc'];

// Simple label placement beside the pin for the courses whose ground is not a narrow road.
function simpleLabels(P, { sides, dy, gap }) {
  for (const k of ['past', 'tom', 'fri', 'meet']) {
    const p = P[k];
    const pinW = k === 'past' ? p.w : p.w * 1.15;
    const top = p.y + dy[k];
    if (sides[k] === 'R') { p.labelEdge = p.x + pinW / 2 + gap; p.label = `left:${r1(p.labelEdge)}px;top:${r1(top + TOP)}px`; }
    else { p.labelEdge = p.x - pinW / 2 - gap; p.label = `right:${r1(393 - p.labelEdge)}px;top:${r1(top + TOP)}px;text-align:right;align-items:flex-end`; }
    p.side = sides[k]; p.top = top;
  }
}

export function buildA(course, done, overrides = {}) {
  const r = BUILDERS[course](done);
  if (r.lay) simpleLabels(r.P, r.lay);
  r.stops = KEYS.map(k => ({ key: k, x: r1(r.P[k].x), y: r1(r.P[k].y), scale: r1(PIN_SCALE[k] * 100) / 100, label: r.P[k].side === 'R' ? 'right' : 'left' }));
  return r;
}
