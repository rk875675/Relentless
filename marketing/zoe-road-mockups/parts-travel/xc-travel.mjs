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
  // Behind the first crest the trail turns a hard corner and the row -> depth map jumps (z 25.8 -> 20.4 over two rows: the
  // trail's width, and anything riding it, would jump 26% and swing 37 px sideways between two frames). The static art keeps
  // its corner; what moves along it (pins, props, the finish) follows the same path with the corner rounded off over ~60 rows.
  {
    const rowOf = i => rowY(i);
    const sigma = i => 11 * Math.exp(-(((rowOf(i) - 121) / 32) ** 2));       // samples (2 rows each); ~0 away from the corner
    const smoothArr = a => a.map((v, i) => {
      const sg = sigma(i);
      if (sg < 0.35) return v;
      let sum = 0, wsum = 0;
      for (let j = Math.max(0, Math.floor(i - 3 * sg)); j <= Math.min(a.length - 1, Math.ceil(i + 3 * sg)); j++) {
        const w = Math.exp(-(((j - i) / sg) ** 2) / 2);
        sum += w * a[j]; wsum += w;
      }
      return sum / wsum;
    });
    for (const r of rails) { if (r.k !== 0) r.y = smoothArr(r.y).map(rr); r.x = smoothArr(r.x).map(rr); }
    const sm = smoothArr(scale);
    for (let i = 0; i < scale.length; i++) scale[i] = rr(sm[i] * 1000) / 1000;
  }
  const scaleAtRow = y => scale[Math.max(0, Math.min(ROWS.n - 1, Math.round((y - ROWS.y0) / ROWS.step)))];

  /* ---------------- sprites + props ---------------- */
  const sprites = [];
  const addSprite = (inner, bbox, pad, core) => { sprites.push(sprite(inner, bbox, pad, core)); return sprites.length - 1; };
  const props = [];
  // reference placement at depth z, lateral offset dx (m) from the trail centre
  const ref = (z, dx) => { const [, , d] = pt(trailX(z) + dx, z); return { kk: F / d, row: rr(trailY(z)), ref: scaleAtRow(trailY(z)) }; };

  const conifer = (z, xAbs, tall, period, shift = 0) => {
    const dx = xAbs - trailX(z), { kk, row, ref: rf } = ref(z, dx);
    const h = tall * kk, w = h * 0.22, base = -h * 0.1, top = -h;
    const [lit, shd] = ['#345246', '#1C2C24'];
    const half = dir => `M0 ${r1(top)}C${r1(dir * w * 0.3)} ${r1(top + h * 0.35)} ${r1(dir * w)} ${r1(base - h * 0.18)} ${r1(dir * w)} ${r1(base)}L0 ${r1(base + h * 0.02)}Z`;
    const inner = `<ellipse cx="0" cy="0" rx="${r1(w * 0.9)}" ry="${r1(w * 0.22)}" fill="#0E1511" fill-opacity="0.6"/>` +
      `<rect x="${r1(-Math.max(0.6, w * 0.06))}" y="${r1(base)}" width="${r1(Math.max(1.2, w * 0.12))}" height="${r1(-base)}" fill="#2E2822"/>` +
      `<path d="${half(-1)}" fill="${lit}"/><path d="${half(1)}" fill="${shd}"/>`;
    props.push({ sprite: addSprite(inner, [-w, top, w, w * 0.22], 1.5, [-w, top, w, 0]), row, k: rr(dx * 100) / 100, ref: rf, period, shift, endsAtMeet: true });
  };
  const hardwood = (z, xAbs, tall, period, shift = 0) => {
    const dx = xAbs - trailX(z), { kk, row, ref: rf } = ref(z, dx);
    const h = tall * kk, w = h * 0.46, cy = -h * 0.58;
    const [lit, shd] = ['#6B5B2E', '#4A3F24'];
    const inner = `<ellipse cx="0" cy="0" rx="${r1(w * 0.7)}" ry="${r1(w * 0.16)}" fill="#0E1511" fill-opacity="0.55"/>` +
      `<rect x="${r1(-Math.max(0.6, w * 0.05))}" y="${r1(cy + h * 0.2)}" width="${r1(Math.max(1.2, w * 0.1))}" height="${r1(-cy - h * 0.2)}" fill="#2E2822"/>` +
      `<ellipse cx="${r1(w * 0.08)}" cy="${r1(cy + h * 0.06)}" rx="${r1(w * 0.82)}" ry="${r1(h * 0.32)}" fill="${shd}"/>` +
      `<ellipse cx="${r1(-w * 0.16)}" cy="${r1(cy - h * 0.06)}" rx="${r1(w * 0.62)}" ry="${r1(h * 0.26)}" fill="${lit}"/>`;
    props.push({ sprite: addSprite(inner, [-w * 0.82, cy - h * 0.32, w * 0.9, w * 0.16], 1.5, [-w * 0.82, cy - h * 0.32, w * 0.9, 0]), row, k: rr(dx * 100) / 100, ref: rf, period, shift, endsAtMeet: true });
  };
  const shrub = (z, xAbs, wd, period, shift = 0) => {
    const dx = xAbs - trailX(z), { kk, row, ref: rf } = ref(z, dx);
    const s = wd * kk;
    const inner = `<ellipse cx="0" cy="0" rx="${r1(s)}" ry="${r1(s * 0.3)}" fill="#101814" fill-opacity="0.5"/>` +
      `<ellipse cx="0" cy="${r1(-s * 0.26)}" rx="${r1(s * 0.82)}" ry="${r1(s * 0.4)}" fill="#1E3428"/>` +
      `<ellipse cx="${r1(-s * 0.2)}" cy="${r1(-s * 0.4)}" rx="${r1(s * 0.46)}" ry="${r1(s * 0.26)}" fill="#2A4636"/>`;
    props.push({ sprite: addSprite(inner, [-s, -s * 0.66, s, s * 0.3], 1.5, [-s * 0.82, -s * 0.66, s * 0.82, 0]), row, k: rr(dx * 100) / 100, ref: rf, period, shift, endsAtMeet: true });
  };
  const flag = (z, side, col, period, shift) => {
    const dx = side * (TW / 2 + 0.4), { kk, row, ref: rf } = ref(z, dx);
    const h = 0.85 * kk, fw = 0.34 * kk, fh = 0.23 * kk;
    const inner = `<path d="M0 0L0 ${r1(-h)}" stroke="#8A8F96" stroke-width="${r1(Math.max(0.7, 0.03 * kk))}"/>` +
      `<path d="M0 ${r1(-h)}l${r1(-side * fw)} ${r1(fh * 0.45)}l${r1(side * fw)} ${r1(fh * 0.55)}Z" fill="${col}" fill-opacity="0.9"/>`;
    props.push({ sprite: addSprite(inner, [Math.min(0, -side * fw), -h, Math.max(0, -side * fw), 0], 1), row, k: rr(dx * 100) / 100, ref: rf, period, shift, endsAtMeet: true });
  };
  const tent = (z, dx0, roof, period, shift = 0) => {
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
    props.push({ sprite: addSprite(inner, [-w / 2, peak, w / 2, w * 0.09], 1.5, [-w / 2, peak, w / 2, 0]), row, k: rr(dx * 100) / 100, ref: rf, period, shift, endsAtMeet: true });
  };

  // The trailside, kept simple: every kind keeps to its own lane (lateral offset from the trail's centre, m), the lanes are
  // wider apart than the things in them, so nothing passes through anything else. [depth z that sets the reference row, lateral dx, size, period]
  conifer(23, -5.2 + trailX(23), 3.4, 7, 0);                       // left woods edge
  hardwood(29, -8.5 + trailX(29), 3.2, 8, 4);
  hardwood(14.5, 6.5 + trailX(14.5), 2.6, 6, 0);                   // right
  conifer(10, 4.2 + trailX(10), 2.0, 6, 3);
  shrub(20, -3.8 + trailX(20), 0.6, 5, 2.91);
  shrub(12.4, 2.5 + trailX(12.4), 0.5, 5, 2.91);
  // course flags on stakes, just outside the chalk, one each side
  flag(12.6, 1, C.gold, 5.5, 0);
  flag(9.2, -1, C.blue, 6.3, 0);
  // "2 MI" marker on a stake, left of the trail
  {
    const z = 11.8, dx = -(TW / 2 + 1.55), { kk, row, ref: rf } = ref(z, dx);
    const h = 1.08 * kk, bw = 0.82 * kk, bh = 0.42 * kk;
    const inner = `<ellipse cx="0" cy="0" rx="${r1(0.14 * kk)}" ry="${r1(0.06 * kk)}" fill="#0D1611" fill-opacity="0.7"/>` +
      `<rect x="-1" y="${r1(-h + bh * 0.5)}" width="2" height="${r1(h - bh * 0.5)}" rx="1" fill="#4A505A"/>` +
      `<rect x="${r1(-bw / 2)}" y="${r1(-h)}" width="${r1(bw)}" height="${r1(bh)}" rx="${r1(bh * 0.36)}" fill="#22282B" stroke="#41494F" stroke-width="1"/>`;
    props.push({
      sprite: addSprite(inner, [-bw / 2, -h, bw / 2, 0.06 * kk], 1.5, [-bw / 2, -h, bw / 2, 0]), row, k: rr(dx * 100) / 100, ref: rf, period: 13, endsAtMeet: true,
      texts: [{ s: '2 MI', x: 0, y: r1(-h + bh * 0.54), size: r1(bh * 0.48), weight: 800, spacing: 0.5, color: C.text }],
    });
  }

  /* ---------------- finish (own layer; with a meet only) ---------------- */
  // Sprites below are authored in decimetres (10 units = 1 m); `ref` scales them to the trail (px per metre at the row).
  const hw = TW / 2 + 0.5;
  const HUE = { blue: C.blue, cream: C.cream, gold: C.goldLight };
  const D = (inner, bbox, pad) => addSprite(inner, bbox, pad);
  const stakeFlag = hue => D(`<ellipse cx="0" cy="0.6" rx="2.6" ry="0.9" fill="#0D1611" fill-opacity="0.6"/><rect x="-0.45" y="-13" width="0.9" height="13" rx="0.4" fill="#8A8F96"/><path d="M0.45 -12.6h7.2l-2 2.5l2 2.5h-7.2Z" fill="${hue}" fill-opacity="0.95"/>`, [-1, -14, 8, 2], 0.5);
  const flags = { blue: stakeFlag(C.blue), cream: stakeFlag(C.cream), gold: stakeFlag(C.goldLight) };
  const tentDm = roof => D(`<ellipse cx="0" cy="2" rx="19" ry="3.4" fill="#0A130F" fill-opacity="0.6"/><path d="M-14 -20V0M14 -20V0" stroke="#5A5F66" stroke-width="1.1"/><path d="M-15.5 -20L-4 -29H4L15.5 -20Z" fill="${roof}"/><path d="M0 -29L15.5 -20H5Z" fill="#000" fill-opacity="0.2"/><rect x="-15.5" y="-20" width="31" height="3.4" fill="${roof}"/><rect x="-15.5" y="-16.8" width="31" height="0.9" fill="#000" fill-opacity="0.35"/><rect x="-11" y="-10" width="22" height="10" rx="1" fill="#0F1612" fill-opacity="0.85"/>`, [-19, -30, 19, 5]);
  const tents = [tentDm('#2F5480'), tentDm('#8E8676'), tentDm('#7E6A2E')];
  const tableDm = D(`<ellipse cx="0" cy="1.5" rx="13" ry="2.6" fill="#0A130F" fill-opacity="0.55"/><rect x="-12" y="-8" width="24" height="8" rx="0.8" fill="#22385A"/><rect x="-12" y="-8" width="24" height="1.1" fill="${C.blue}" fill-opacity="0.55"/><path d="${Array.from({ length: 6 }, (_, i) => `M${r1(-9.5 + i * 3.8)} -8l-0.3 -3.2h2.6l-0.3 3.2Z`).join('')}" fill="${C.cream}" fill-opacity="0.82"/>`, [-13, -12, 13, 4]);
  const coneDm = hue => D(`<ellipse cx="0" cy="0.5" rx="3.4" ry="1.2" fill="#0A130F" fill-opacity="0.5"/><path d="M-2.2 0L0 -7.4L2.2 0Z" fill="${hue}" fill-opacity="0.9"/><rect x="-1.2" y="-4" width="2.4" height="1" fill="#F0E8D0" fill-opacity="0.8"/>`, [-3.5, -8, 3.5, 2], 0.5);
  const cones = [coneDm(C.blue), coneDm(C.cream), coneDm(C.goldLight)];
  const fground = [];
  const under = [];
  const over = [];
  const FY = (yOff, k, sprite, extra = {}) => ({ sprite, k, yOff, ref: 12, ...extra });
  const kr = hw + 1.0;                                  // chute half-width (rope line)
  const ropeCol = '#C9C3B2';
  const CH = 240;                                       // chute length beyond the line (rows)
  // -- approach: a rope funnel narrowing into the line, flagged stakes along it (gold ones come in over the last days);
  //    after the line the chute carries on between its ropes
  for (const s of [-1, 1]) {
    fground.push({ t: 'l', k: s * 6.2, k1: s * kr, y0: -170, y1: 4, c: '#0A130F', a: 0.5, w: 1.6 });
    fground.push({ t: 'l', k: s * 6.2, k1: s * kr, y0: -170, y1: 4, c: ropeCol, a: 0.75, w: 1, lift: 0.9 });
    fground.push({ t: 'l', k: s * kr, y0: 4, y1: CH, c: '#0A130F', a: 0.5, w: 1.6 });
    fground.push({ t: 'l', k: s * kr, y0: 4, y1: CH, c: ropeCol, a: 0.75, w: 1, lift: 0.9 });
    fground.push({ t: 'q', k0: s * (hw - 0.12), k1: s * (hw + 0.04), y0: -150, y1: 6, c: C.goldLight, a: 0.8, g: true });
  }
  const hueSeq = ['blue', 'cream', 'blue', 'cream', 'blue', 'cream'];
  let n = 0;
  for (let y = -160; y <= 0; y += 26, n++) for (const s of [-1, 1]) {
    const k = s * (6.2 + (kr - 6.2) * ((y + 170) / 174));
    over.push(FY(y, k, flags[hueSeq[(n + (s > 0 ? 1 : 0)) % 6]], { ref: 18 }));
    if (n % 2 === 0) over.push(FY(y + 13, s * (6.2 + (kr - 6.2) * ((y + 183) / 174)), flags.gold, { g: true, ref: 18 }));
  }
  for (let y = 24; y <= CH; y += 44) for (const s of [-1, 1]) over.push(FY(y, s * kr, flags[hueSeq[((y - 24) / 44 | 0) % 6]], { ref: 18 }));
  // spectators along the approach, outside the funnel
  fground.push({ t: 'd', ks: [-8.2, -7.4, 7.4, 8.2], y0: -150, y1: -6, step: 9, r: 0.19, c: ['#1B2630', '#25303C', '#2F3A48', '#34557E', '#8A836E', '#85702A'], cw: [0.3, 0.55, 0.8, 0.88, 0.95, 1], a: 0.95, seed: 9 });
  // -- the finish field where the chute ends: mown lawn (the trail stops here), with the team tents either side of the
  //    chute, a water table and cones at its mouth
  const Y0 = CH - 4;
  fground.push({ t: 'q', k0: -11, k1: 11, y0: Y0, y1: 620, c: '#1F3328', a: 0.98 });
  fground.push({ t: 'x', y: CH, k0: -kr, k1: kr, c: '#0A130F', a: 0.5, w: 2 });
  fground.push({ t: 'x', y: CH - 1, k0: -kr, k1: kr, c: ropeCol, a: 0.8, w: 1.2 });
  [[Y0 - 190, -3.5, 0], [Y0 - 120, 3.5, 2], [Y0 - 60, -3.7, 1], [Y0 - 10, 3.6, 0], [Y0 + 50, -3.6, 2]].forEach(([y, k, t2]) => over.push(FY(y, k, tents[t2], { ref: 22 })));
  over.push(FY(Y0 - 160, 3.1, tableDm, { ref: 18 }));
  [[8, -1.9, 0], [8, 1.9, 2], [14, -1.9, 1], [14, 1.9, 0]].forEach(([y, k, c2]) => over.push(FY(y, k, cones[c2], { ref: 16 })));
  over.sort((p2, q2) => p2.yOff - q2.yOff);  const gantries = [{
    k0: -(hw + 0.45), k1: hw + 0.45, y: 8, over: 12, pw: 0.1, body: '#6B7280', trim: C.cream,
    banner: { h: 0.55, fill: '#161D1A', text: 'FINISH', color: C.cream },
    clock: { k: 0, w: 1.5, h: 0.5, text: '19:48', color: C.goldLight, fill: '#0F1512', onTop: true },
    gold: true,
  }];
  const finish = {
    k0: -hw, k1: hw, yBottom: 16, depth: 11, tangent: false, creamFrom: 0.28, creamTo: 0.72,
    gold: C.gold, cream: C.cream, notches: null, checker: { cols: 8, rows: 2, a: '#1A1D1C', b: C.cream },
    ground: fground, under, over, gantries,
  };
  void zMeet; void zBand0; void zBand1;
  // the solid static details of the scene (screen boxes): the far ridge treeline, far conifers, the autumn hardwood and the
  // canopy, all above row ~44 (the horizon fog); moving props only show from row 38 down (see world.ts HORIZON_TOP)
  const statics = [[0, 0, 393, 40]];
  return retime({
    course: 'xc', width: 393, height: 574,
    bgSvg, roadSvg: '', endsAtFinish: false,
    rows: ROWS, scale, centerK: 0, lateralUnit: 1, rails,
    map: MAP,
    label: { mode: 'pin', dy: 32, gap: 10, sides: 'right' },
    marks: [],
    progress: { k0: -0.09, k1: 0.09, color: C.accent, alpha: 1 },
    sprites, props, glints: null, finish,
    statics,
    meta: { endMarkPad: 0.35 },
  });
}
