// Cross-country static art for the travel road: a dusk sky, rolling meadow hills shaded by distance and slope with mist in
// the valley behind each crest, distant treelines whose bases sink behind the ridges, and the course itself drawn on the
// app's own rails (rail-geo.mjs) so the trail, its verge and the rope line sit exactly where the pins, props and the purple
// travelled strip move. Everything here is parallel to the direction of travel or far away, so it can stay still.
import * as XcTerrain from '../parts/xc-terrain.mjs';

const { ground } = XcTerrain;
const hex = c => [1, 3, 5].map(i => parseInt(c.substr(i, 2), 16));
export const mix = (a, b, t) => '#' + hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * t).toString(16).padStart(2, '0')).join('');
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const slope = z => (ground(0, z + 0.6) - ground(0, z - 0.6)) / 1.2;

export const NEAR = '#18291F';
export const FAR = '#2B3B37';
export const MIST = '#394844';
/** 0 near .. 1 at the far ridge: how far toward the horizon haze a colour has gone at depth z (m). */
export const haze = z => smooth(6, 135, z) ** 0.8;
/** Ground colour at depth z: farther = lighter and greyer; faces rising toward the camera are backlit by the dusk sky and darker. */
function tone(z) {
  const t = haze(z);
  const c = mix(NEAR, FAR, t);
  const s = slope(z);
  return s > 0 ? mix(c, '#0F1C15', Math.min(0.32, s * 1.5) * (1 - 0.5 * t)) : c;
}

const f1 = n => (Math.round(n * 10) / 10).toString();
const line = pts => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${f1(x)} ${f1(y)}`).join('');

/**
 * Far scenery (static, drawn in painter's order with the ground so the crests hide what is behind them). Anything placed as
 * near as the trail's far end (z < 56) puts its screen box into `boxes`: no moving prop may cross it.
 */
function farObjects(ctx, boxes) {
  const { pt, F, u } = ctx;
  const rnd = u.rng(31);
  const objs = [];
  const tint = (c, z) => mix(c, FAR, haze(z) * 0.9);
  // treeline along the top of a ridge (or just behind it, so the trunks sink behind the crest)
  const treeline = (z, x0, x1, step, rMin, rMax, col) => objs.push({ z, draw: () => {
    let d = '';
    for (let x = x0; x <= x1; x += step * (0.8 + rnd() * 0.4)) {
      const [px, py, dep] = pt(x, z);
      const r = (rMin + rnd() * (rMax - rMin)) * F / dep;
      d += `M${f1(px - r)} ${f1(py + 1)}a${f1(r)} ${f1(r * 0.92)} 0 0 1 ${f1(2 * r)} 0Z`;
      if (rnd() < 0.35) {               // a conifer spire breaking the canopy line
        const h = r * (2.1 + rnd() * 0.8), w = r * 0.55, sx = px + (rnd() - 0.5) * r;
        d += `M${f1(sx - w)} ${f1(py + 1)}L${f1(sx)} ${f1(py + 1 - h)}L${f1(sx + w)} ${f1(py + 1)}Z`;
      }
    }
    return `<path d="${d}" fill="${tint(col, z)}"/>`;
  } });
  const conifer = (x, z, tall) => objs.push({ z, draw: () => {
    const [px, py, dep] = pt(x, z);
    const h = tall * F / dep, w = h * 0.2;
    if (z < 56) boxes.push([px - w, py - h, px + w, py].map(v => Math.round(v)));
    const lit = tint('#2F4A3C', z), shd = tint('#1B2C23', z);
    let d = '', dl = '';
    for (let i = 0; i < 3; i++) {
      const yT = py - h + i * h * 0.27, yB = yT + h * 0.42, hw = w * (0.55 + 0.45 * (i + 1) / 3);
      d += `M${f1(px)} ${f1(yT)}L${f1(px + hw)} ${f1(yB)}L${f1(px - hw)} ${f1(yB)}Z`;
      dl += `M${f1(px)} ${f1(yT)}L${f1(px)} ${f1(yB)}L${f1(px - hw)} ${f1(yB)}Z`;
    }
    return `<path d="${d}" fill="${shd}"/><path d="${dl}" fill="${lit}"/>`;
  } });
  const hardwood = (x, z, tall, pal) => objs.push({ z, draw: () => {
    const [px, py, dep] = pt(x, z);
    const h = tall * F / dep, r = h * 0.26, cy = py - h * 0.62;
    if (z < 56) boxes.push([px - r * 1.3, cy - r * 1.25, px + r * 1.35, py].map(v => Math.round(v)));
    const [sh, md, lt] = pal.map(c => tint(c, z));
    return `<rect x="${f1(px - Math.max(0.5, h * 0.02))}" y="${f1(cy)}" width="${f1(Math.max(1, h * 0.04))}" height="${f1(py - cy)}" fill="${tint('#2B241E', z)}"/>` +
      `<circle cx="${f1(px + r * 0.35)}" cy="${f1(cy + r * 0.15)}" r="${f1(r)}" fill="${sh}"/><circle cx="${f1(px - r * 0.45)}" cy="${f1(cy + r * 0.2)}" r="${f1(r * 0.85)}" fill="${sh}"/>` +
      `<circle cx="${f1(px - r * 0.1)}" cy="${f1(cy - r * 0.45)}" r="${f1(r * 0.8)}" fill="${md}"/><circle cx="${f1(px - r * 0.45)}" cy="${f1(cy - r * 0.2)}" r="${f1(r * 0.5)}" fill="${lt}"/>`;
  } });
  // the mid ridge (crest z ~54): canopy just behind it either side of where the trail goes over
  treeline(59, -42, -4.5, 2.4, 1.5, 2.5, '#1C2B24');
  treeline(59, 4.5, 42, 2.4, 1.5, 2.5, '#1C2B24');
  treeline(66, -60, 60, 3.2, 1.8, 3.0, '#1E2D27');
  // the far ridge (crest z ~108)
  treeline(112, -90, 90, 3.6, 2.2, 3.6, '#22302B');
  // single trees just behind the mid ridge, their crowns over it (the near meadow's own trees move: they are props)
  for (const [x, z, t] of [[-11, 61, 3.4], [-7.6, 64, 3.0], [-15.5, 62, 3.6], [10.4, 61, 3.2], [14.6, 66, 3.8]]) conifer(x, z, t);
  hardwood(-4.8, 62, 2.8, ['#4A3A1E', '#6A5326', '#86672F']);
  hardwood(7.6, 63, 2.6, ['#47291C', '#653A24', '#80502E']);
  return objs.sort((a, b) => b.z - a.z);
}

/** Sky, ground slabs far -> near with mist behind each crest, and the far scenery. Returns the SVG and the far trees' boxes. */
export function landscape(ctx) {
  const { pt, F, camZ, u } = ctx;
  const { poly, SW, SH } = u;
  const o = [];
  const boxes = [];
  o.push(`<defs><linearGradient id="xs" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1A1A1B"/><stop offset="0.5" stop-color="#1F282B"/><stop offset="1" stop-color="#2C3936"/></linearGradient>` +
    `<radialGradient id="xg" cx="0.24" cy="0.9" r="0.7"><stop offset="0" stop-color="#E8B860" stop-opacity="0.1"/><stop offset="1" stop-color="#E8B860" stop-opacity="0"/></radialGradient></defs>`);
  o.push(`<rect width="393" height="60" fill="url(#xs)"/><rect width="393" height="60" fill="url(#xg)"/>`);
  const objs = farObjects(ctx, boxes);
  const zs = [];
  for (let z = 150; z > 4.2; z -= Math.max(0.3, 0.045 * z)) zs.push(z);
  zs.push(4.2);
  const rowAt = z => {
    const d = z - camZ, span = 245 * d / F + 8, row = [];
    for (let k = 0; k <= 28; k++) row.push(pt(-span + 2 * span * k / 28, z));
    return row;
  };
  let oi = 0, mistN = 0;
  for (let i = 0; i < zs.length; i++) {
    const z = zs[i], zn = zs[i + 1] ?? z;
    const row = rowAt(z);
    const crest = slope(z) <= 0 && slope(zn) > 0;
    if (crest) {
      // mist lying in the valley behind this crest: a soft band rising from the crest line over the farther ground
      const H = 1.5 * F / (z - camZ) + 6, ys = row.map(p => p[1]);
      const yTop = Math.min(...ys) - H, yBot = Math.max(...ys);
      const id = `xm${mistN++}`, a = 0.55 * (1 - 0.45 * haze(z));
      o.push(`<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${f1(yTop)}" x2="0" y2="${f1(yBot)}"><stop offset="0" stop-color="${MIST}" stop-opacity="0"/><stop offset="0.75" stop-color="${MIST}" stop-opacity="${(a * 0.7).toFixed(3)}"/><stop offset="1" stop-color="${MIST}" stop-opacity="${a.toFixed(3)}"/></linearGradient></defs>`);
      o.push(`<path d="${poly(row.map(([x, y]) => [x, y - H]).concat(row.slice().reverse().map(([x, y]) => [x, y + 1])))}" fill="url(#${id})"/>`);
    }
    o.push(`<path d="${poly(row.concat([[SW + 20, SH + 20], [-20, SH + 20]]))}" fill="${tone(z)}"/>`);
    if (crest) o.push(`<path d="${line(row)}" fill="none" stroke="${mix('#3E5146', MIST, haze(z))}" stroke-opacity="0.7" stroke-width="1"/>`);
    while (oi < objs.length && objs[oi].z >= zn) { o.push(objs[oi].draw()); oi++; }
  }
  // a soft darkening toward the bottom corners: the near ground frames the view
  o.push(`<defs><radialGradient id="xv" cx="0.5" cy="0.3" r="0.85"><stop offset="0.55" stop-color="#0C150F" stop-opacity="0"/><stop offset="1" stop-color="#0C150F" stop-opacity="0.38"/></radialGradient></defs><rect width="393" height="574" fill="url(#xv)"/>`);
  return { svg: o.join(''), boxes };
}

/**
 * The course on the app's rails (geo = railGeo(model)): the mown verge, the worn edge, the packed-dirt trail with a darker
 * worn centre and dusty edges, and the rope line both sides on its stakes (the stakes are props; the rope is parallel to the
 * travel so it is drawn here). Lateral k in metres from the trail centre.
 */
export function course(geo, { TW, rope, ropeH, yFrom = 26, yTo = 640 }) {
  const { pt, ptH, sc } = geo;
  const ys = [];
  for (let y = yFrom; y <= yTo; y += 2) ys.push(y);
  const band = (k0, k1) => line(ys.map(y => pt(y, k0)).concat(ys.slice().reverse().map(y => pt(y, k1)))) + 'Z';
  // a ribbon w (m) wide across the road centred on k, raised `lift` m, never thinner than `min` px
  const strokeBand = (k, w, lift = 0, min = 0.6) => {
    const a = [], b = [];
    for (const y of ys) {
      const half = Math.max(w, min / sc(y)) / 2;
      a.push(ptH(y, k - half, lift));
      b.push(ptH(y, k + half, lift));
    }
    return line(a.concat(b.reverse())) + 'Z';
  };
  const hw = TW / 2;
  const o = [];
  o.push(`<defs><linearGradient id="xd" gradientUnits="userSpaceOnUse" x1="0" y1="30" x2="0" y2="574"><stop offset="0" stop-color="#3A3833"/><stop offset="0.35" stop-color="#433D35"/><stop offset="1" stop-color="#504739"/></linearGradient></defs>`);
  // mown verge between the ropes (soft-edged: two passes)
  o.push(`<path d="${band(-(rope + 0.35), rope + 0.35)}" fill="#243D2E" fill-opacity="0.22"/>`);
  o.push(`<path d="${band(-(rope + 0.05), rope + 0.05)}" fill="#253F2F" fill-opacity="0.3"/>`);
  // mowing stripes along the verge (two passes of the mower each side, the outer one darker)
  o.push(`<path d="${band(-(hw + 0.95), -(hw + 0.2))}${band(hw + 0.2, hw + 0.95)}" fill="#2E4A37" fill-opacity="0.22"/>`);
  o.push(`<path d="${band(-rope, -(hw + 0.95))}${band(hw + 0.95, rope)}" fill="#0F1C14" fill-opacity="0.16"/>`);
  // the worn edge where grass gives way to dirt, then the trail
  o.push(`<path d="${band(-(hw + 0.2), hw + 0.2)}" fill="#33382B" fill-opacity="0.8"/>`);
  o.push(`<path d="${band(-hw, hw)}" fill="url(#xd)"/>`);
  o.push(`<path d="${band(-0.32, 0.32)}" fill="#2E2922" fill-opacity="0.28"/>`);
  // dusty inside edges of the trail, and the chalk line along its edges (the finish line ends on its outer edge)
  o.push(`<path d="${band(-hw + 0.06, -hw + 0.16)}${band(hw - 0.16, hw - 0.06)}" fill="#5E5647" fill-opacity="0.45"/>`);
  o.push(`<path d="${band(-hw - 0.06, -hw)}${band(hw, hw + 0.06)}" fill="#A39B86" fill-opacity="0.55"/>`);
  // rope line, its faint shadow on the grass first
  for (const s of [-1, 1]) o.push(`<path d="${strokeBand(s * rope, 0.05, 0, 0.5)}" fill="#0C150F" fill-opacity="0.28"/>`);
  for (const s of [-1, 1]) o.push(`<path d="${strokeBand(s * rope, 0.03, ropeH, 0.55)}" fill="#D9D0BA" fill-opacity="0.7"/>`);
  return o.join('');
}
