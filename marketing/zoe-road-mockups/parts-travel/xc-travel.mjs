// Cross-country travel model. Same camera and art as Variant A (parts-flip/scenes-a.mjs `xc`), split into
//   static art:  sky, rolling hills, the trail (without its purple travelled strip), the far woods and ridge treeline
//   moving art:  the purple travelled strip, course flags, near conifers / hardwoods / shrubs, the team tents, the "2 MI"
//                marker, and the finish band (own layer, only with a meet).
// Roadside props are described once (sprite at its original size/row) and repeat every `period` days.
import * as u from '../parts/util.mjs';
import * as XcTerrain from '../parts/xc-terrain.mjs';
import * as FlipXcTrail from '../parts-flip/xc-trail-flip.mjs';
import * as XcTreesStatic from './xc-trees-static.mjs';
import { ROWS, rowY, MAP, makeRail, retime, r1 as rr } from './common.mjs';
import { minify, svgDoc, lint, sprite } from './svg-min.mjs';

const { r1, C } = u;

export function build() {
  const { ground } = XcTerrain, { trailX, TW } = FlipXcTrail;
  const camZ = 0, camH = 5.6, camY = ground(0, camZ) + camH;
  const F = 560, HY = 10;
  const proj = (x, z, h) => { const d = z - camZ; return [196 + F * x / d, HY + F * (camY - h) / d, d]; };
  const pt = (x, z, lift = 0) => proj(x, z, ground(x, z) + lift);
  const zEnd = 54;
  const trailY = z => pt(trailX(z), z)[1];

  // z for a wanted scene row on the trail: nearest crossing (the trail drops out of sight behind crests), refined by bisection
  const zAtY = y => {
    let prev = 4.0, best = null, bestY = Infinity, bestZ = 4.0;
    for (let z = 4.0; z < 140; z += 0.05) {
      const yy = trailY(z);
      if (yy < bestY) { bestY = yy; bestZ = z; }
      if (yy <= y) { best = z; break; }
      prev = z;
    }
    if (best === null) return bestZ;
    let a = prev, b = best;
    for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (trailY(m) > y) a = m; else b = m; }
    return (a + b) / 2;
  };

  /* ---------------- static art ---------------- */
  const meetRow = 372;
  const zMeet = zAtY(meetRow), zBand0 = zAtY(meetRow + 16), zBand1 = zAtY(meetRow + 5);
  const ctx = { pt, proj, ground, trailX, TW, F, camZ, zFin: -1000, zEnd, zToday: Infinity, done: false, u };
  const rows = [];
  for (let z = 140; z > 4.2; z -= Math.max(0.35, 0.05 * z)) rows.push(z);
  rows.push(4.2);
  const objs = XcTreesStatic.objects(ctx).sort((a, b) => b.z - a.z);
  const o = [];
  let oi = 0;
  for (let i = 0; i < rows.length; i++) {
    const z = rows[i], zn = rows[i + 1] ?? z;
    o.push(XcTerrain.slab(ctx, z, zn));
    if (zn < z) o.push(FlipXcTrail.segment(ctx, z, zn));
    while (oi < objs.length && objs[oi].z >= zn) { o.push(objs[oi].draw()); oi++; }
  }
  const bgSvg = svgDoc(minify(o.join('\n')));
  lint('xc bg', bgSvg);

  /* ---------------- geometry ---------------- */
  const rowZ = Array.from({ length: ROWS.n }, (_, i) => zAtY(rowY(i)));
  const KS = [-14, -10, -6, -4, -2.5, -1.4, 0, 1.4, 3, 6, 10];
  const rails = KS.map(k => makeRail(k, y => { const z = rowZ[Math.round((y - ROWS.y0) / ROWS.step)]; return pt(trailX(z) + k, z); }));
  const scale = rowZ.map(z => rr(F / z * 1000) / 1000);
  const scaleAtRow = y => scale[Math.max(0, Math.min(ROWS.n - 1, Math.round((y - ROWS.y0) / ROWS.step)))];

  /* ---------------- sprites + props ---------------- */
  const sprites = [];
  const addSprite = (inner, bbox, pad) => { sprites.push(sprite(inner, bbox, pad)); return sprites.length - 1; };
  const props = [];
  // reference placement at depth z, lateral offset dx (m) from the trail centre
  const ref = (z, dx) => { const [, , d] = pt(trailX(z) + dx, z); return { kk: F / d, row: rr(trailY(z)), ref: scaleAtRow(trailY(z)) }; };

  const conifer = (z, xAbs, tall, period) => {
    const dx = xAbs - trailX(z), { kk, row, ref: rf } = ref(z, dx);
    const h = tall * kk, w = h * 0.22, base = -h * 0.1, top = -h;
    const [lit, shd] = ['#345246', '#1C2C24'];
    const half = dir => `M0 ${r1(top)}C${r1(dir * w * 0.3)} ${r1(top + h * 0.35)} ${r1(dir * w)} ${r1(base - h * 0.18)} ${r1(dir * w)} ${r1(base)}L0 ${r1(base + h * 0.02)}Z`;
    const inner = `<ellipse cx="0" cy="0" rx="${r1(w * 0.9)}" ry="${r1(w * 0.22)}" fill="#0E1511" fill-opacity="0.6"/>` +
      `<rect x="${r1(-Math.max(0.6, w * 0.06))}" y="${r1(base)}" width="${r1(Math.max(1.2, w * 0.12))}" height="${r1(-base)}" fill="#2E2822"/>` +
      `<path d="${half(-1)}" fill="${lit}"/><path d="${half(1)}" fill="${shd}"/>`;
    props.push({ sprite: addSprite(inner, [-w, top, w, w * 0.22]), row, k: rr(dx * 100) / 100, ref: rf, period });
  };
  const hardwood = (z, xAbs, tall, period) => {
    const dx = xAbs - trailX(z), { kk, row, ref: rf } = ref(z, dx);
    const h = tall * kk, w = h * 0.46, cy = -h * 0.58;
    const [lit, shd] = ['#6B5B2E', '#4A3F24'];
    const inner = `<ellipse cx="0" cy="0" rx="${r1(w * 0.7)}" ry="${r1(w * 0.16)}" fill="#0E1511" fill-opacity="0.55"/>` +
      `<rect x="${r1(-Math.max(0.6, w * 0.05))}" y="${r1(cy + h * 0.2)}" width="${r1(Math.max(1.2, w * 0.1))}" height="${r1(-cy - h * 0.2)}" fill="#2E2822"/>` +
      `<ellipse cx="${r1(w * 0.08)}" cy="${r1(cy + h * 0.06)}" rx="${r1(w * 0.82)}" ry="${r1(h * 0.32)}" fill="${shd}"/>` +
      `<ellipse cx="${r1(-w * 0.16)}" cy="${r1(cy - h * 0.06)}" rx="${r1(w * 0.62)}" ry="${r1(h * 0.26)}" fill="${lit}"/>`;
    props.push({ sprite: addSprite(inner, [-w * 0.82, cy - h * 0.32, w * 0.9, w * 0.16]), row, k: rr(dx * 100) / 100, ref: rf, period });
  };
  const shrub = (z, xAbs, wd, period) => {
    const dx = xAbs - trailX(z), { kk, row, ref: rf } = ref(z, dx);
    const s = wd * kk;
    const inner = `<ellipse cx="0" cy="0" rx="${r1(s)}" ry="${r1(s * 0.3)}" fill="#101814" fill-opacity="0.5"/>` +
      `<ellipse cx="0" cy="${r1(-s * 0.26)}" rx="${r1(s * 0.82)}" ry="${r1(s * 0.4)}" fill="#1E3428"/>` +
      `<ellipse cx="${r1(-s * 0.2)}" cy="${r1(-s * 0.4)}" rx="${r1(s * 0.46)}" ry="${r1(s * 0.26)}" fill="#2A4636"/>`;
    props.push({ sprite: addSprite(inner, [-s, -s * 0.66, s, s * 0.3]), row, k: rr(dx * 100) / 100, ref: rf, period });
  };
  const flag = (z, side, col, period, shift) => {
    const dx = side * (TW / 2 + 0.4), { kk, row, ref: rf } = ref(z, dx);
    const h = 0.85 * kk, fw = 0.34 * kk, fh = 0.23 * kk;
    const inner = `<path d="M0 0L0 ${r1(-h)}" stroke="#8A8F96" stroke-width="${r1(Math.max(0.7, 0.03 * kk))}"/>` +
      `<path d="M0 ${r1(-h)}l${r1(-side * fw)} ${r1(fh * 0.45)}l${r1(side * fw)} ${r1(fh * 0.55)}Z" fill="${col}" fill-opacity="0.9"/>`;
    props.push({ sprite: addSprite(inner, [Math.min(0, -side * fw), -h, Math.max(0, -side * fw), 0], 1), row, k: rr(dx * 100) / 100, ref: rf, period, shift });
  };
  const tent = (z, dx0, roof, period) => {
    const dx = dx0, { kk, row, ref: rf } = ref(z, dx);
    const w = 2.5 * kk, legH = 1.85 * kk, rh = 0.55 * kk, val = 0.22 * kk;
    const eave = -legH, peak = eave - rh;
    const inner = `<ellipse cx="0" cy="0" rx="${r1(w * 0.55)}" ry="${r1(w * 0.09)}" fill="#0E1511" fill-opacity="0.55"/>` +
      `<path d="M${r1(-w / 2)} ${r1(eave)}H${r1(w / 2)}L${r1(w * 0.42)} ${r1(eave + legH * 0.45)}H${r1(-w * 0.42)}Z" fill="#0F1612" fill-opacity="0.35"/>` +
      `<path d="M${r1(-w / 2 + 0.6)} ${r1(eave)}V0M${r1(w / 2 - 0.6)} ${r1(eave)}V0" stroke="#5A5F66" stroke-width="1.1"/>` +
      `<path d="M${r1(-w / 2)} ${r1(eave)}L${r1(-w * 0.08)} ${r1(peak)}H${r1(w * 0.08)}L${r1(w / 2)} ${r1(eave)}Z" fill="${roof}"/>` +
      `<path d="M0 ${r1(peak)}L${r1(w / 2)} ${r1(eave)}H${r1(w * 0.08)}Z" fill="#000" fill-opacity="0.18"/>` +
      `<rect x="${r1(-w / 2)}" y="${r1(eave)}" width="${r1(w)}" height="${r1(val)}" fill="${roof}"/>` +
      `<rect x="${r1(-w / 2)}" y="${r1(eave + val)}" width="${r1(w)}" height="0.8" fill="#000" fill-opacity="0.35"/>`;
    props.push({ sprite: addSprite(inner, [-w / 2, peak, w / 2, w * 0.09]), row, k: rr(dx * 100) / 100, ref: rf, period });
  };

  // trees and shrubs near the trail
  conifer(23, -6.2, 3.4, 9);
  hardwood(29, -9.2, 3.2, 11);
  hardwood(14.5, 5.4, 2.6, 8);
  for (const [x, z, t] of [[2.5, 8.6, 1.5], [3.0, 10.0, 1.75], [2.2, 11.6, 1.25]]) conifer(z, x, t, 8);
  for (const [x, z, w] of [[-2.4, 20, 0.6], [-2.2, 36, 0.65], [1.8, 12.4, 0.5], [2.6, 8.2, 0.45]]) shrub(z, x, w, 7);
  // course flags on stakes, just outside the chalk. Beyond z ~ 20 the trail is squeezed into a few rows behind the first
  // crest, so the original far flags would pile up: four flags on the visible stretch, each with its own period so they
  // drift against each other like the irregular spacing of the original.
  for (const [z, side, col, period] of [[12.6, 1, C.gold, 5.5], [9.2, -1, C.blue, 6.3], [16, -1, C.gold, 7.1], [19.5, 1, C.blue, 7.9]]) flag(z, side, col, period, 0);
  // team tents pitched in front of the woods
  for (const [dx, z, roof] of [[-9.6, 39, '#2F5480'], [-6.7, 38.4, '#8E8676'], [-3.9, 38, '#7E6A2E']]) tent(z, dx, roof, 14);
  // "2 MI" marker on a stake, left of the trail
  {
    const z = 11.8, dx = -(TW / 2 + 1.55), { kk, row, ref: rf } = ref(z, dx);
    const h = 1.08 * kk, bw = 0.82 * kk, bh = 0.42 * kk;
    const inner = `<ellipse cx="0" cy="0" rx="${r1(0.14 * kk)}" ry="${r1(0.06 * kk)}" fill="#0D1611" fill-opacity="0.7"/>` +
      `<rect x="-1" y="${r1(-h + bh * 0.5)}" width="2" height="${r1(h - bh * 0.5)}" rx="1" fill="#4A505A"/>` +
      `<rect x="${r1(-bw / 2)}" y="${r1(-h)}" width="${r1(bw)}" height="${r1(bh)}" rx="${r1(bh * 0.36)}" fill="#22282B" stroke="#41494F" stroke-width="1"/>`;
    props.push({
      sprite: addSprite(inner, [-bw / 2, -h, bw / 2, 0.06 * kk]), row, k: rr(dx * 100) / 100, ref: rf, period: 13, endsAtMeet: false,
      texts: [{ s: '2 MI', x: 0, y: r1(-h + bh * 0.54), size: r1(bh * 0.48), weight: 800, spacing: 0.5, color: C.text }],
    });
  }

  /* ---------------- finish (own layer; with a meet only) ---------------- */
  const hw = TW / 2 + 0.5;
  const finish = {
    k0: -hw, k1: hw, yBottom: 16, depth: 11, tangent: false, creamFrom: 0.28, creamTo: 0.72,
    gold: C.gold, cream: C.cream, notches: null, under: [], over: [],
  };
  void zMeet; void zBand0; void zBand1;

  return retime({
    course: 'xc', width: 393, height: 574,
    bgSvg, roadSvg: '', endsAtFinish: false,
    rows: ROWS, scale, centerK: 0, rails,
    map: MAP,
    label: { mode: 'pin', dy: 32, gap: 10, sides: 'right' },
    marks: [],
    progress: { k0: -0.09, k1: 0.09, color: C.accent, alpha: 1 },
    sprites, props, glints: null, finish,
    meta: { twin: 5.4, endMarkPad: 0.35, endPropPad: 0.25 },
  });
}
