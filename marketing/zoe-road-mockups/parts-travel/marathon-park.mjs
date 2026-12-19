// Marathon · the far park, the bridge and the downtown skyline (static art, drawn once with the environment).
// Same style as the rest of the marathon art: flat charcoal masses, 1px hairlines, rounded shapes, no texture; colour only
// as tiny cream window lights and a gold beacon. Everything here is fixed to the screen like the rest of the far scenery;
// the roadside props that move with the travel live in marathon-travel.mjs.

/** Left edge of the road (k = -1.15) as a function of screen y: x where the park stops. */
export function parkEdge(offset) {
  const pts = [];
  for (let y = 24; y <= 560; y += 2) { const [x, yy] = offset(y, -1.15); pts.push([yy, x]); }
  pts.sort((a, b) => a[0] - b[0]);
  return y => {
    if (y <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) {
      if (y <= pts[i][0]) { const t = (y - pts[i - 1][0]) / ((pts[i][0] - pts[i - 1][0]) || 1); return pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t; }
    }
    return pts[pts.length - 1][1];
  };
}

/** Far park: tree groves, a winding footpath with lamps, a bandstand. Drawn on top of the plain green fill. */
export function farPark(ctx, HZ) {
  const { B, u } = ctx;
  const { r1, rng, C } = u;
  const edge = parkEdge(B.offset);
  const rnd = rng(113);
  const o = [];
  o.push(`<defs><radialGradient id="pk-lamp"><stop offset="0" stop-color="${C.cream}" stop-opacity="0.2"/><stop offset="0.5" stop-color="${C.cream}" stop-opacity="0.05"/><stop offset="1" stop-color="${C.cream}" stop-opacity="0"/></radialGradient></defs>`);

  // ---- mown lawn bands: very quiet lighter patches so the green reads as a place, not a fill
  let lawn = '';
  for (const [y0, y1, xa, xb] of [[HZ + 6, HZ + 34, -10, 150], [HZ + 52, HZ + 96, -10, 96], [HZ + 118, HZ + 170, -10, 70]]) {
    const xr = Math.min(xb, edge(y1) - 18);
    lawn += `M${xa} ${y0}H${r1(xr)}Q${r1(xr + 6)} ${r1((y0 + y1) / 2)} ${r1(xr - 4)} ${y1}H${xa}Z`;
  }
  o.push(`<path d="${lawn}" fill="#1E2F2C"/>`);

  // ---- the footpath: an S through the park, from the near left edge up past the bandstand and on toward the far bend
  const P = [[-14, 176], [14, 168], [44, 158], [68, 144], [84, 126], [82, 108], [70, 94], [78, 82], [104, 72], [136, 62], [168, 54], [196, 47]];
  const cat = (a, b, c, d, t) => [0.5 * ((2 * b[0]) + (-a[0] + c[0]) * t + (2 * a[0] - 5 * b[0] + 4 * c[0] - d[0]) * t * t + (-a[0] + 3 * b[0] - 3 * c[0] + d[0]) * t * t * t),
    0.5 * ((2 * b[1]) + (-a[1] + c[1]) * t + (2 * a[1] - 5 * b[1] + 4 * c[1] - d[1]) * t * t + (-a[1] + 3 * b[1] - 3 * c[1] + d[1]) * t * t * t)];
  const path = [];
  for (let i = 0; i < P.length - 1; i++) {
    const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(P.length - 1, i + 2)];
    for (let t = 0; t < 1; t += 0.12) path.push(cat(a, b, c, d, t));
  }
  path.push(P[P.length - 1]);
  const wAt = y => 0.9 + Math.max(0, y - HZ) * 0.034;           // half-width: narrower far away
  const L = [], R = [];
  for (let i = 0; i < path.length; i++) {
    const p = path[i], q = path[Math.min(path.length - 1, i + 1)], r = path[Math.max(0, i - 1)];
    let dx = q[0] - r[0], dy = q[1] - r[1]; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    const w = wAt(p[1]);
    L.push([p[0] - dy * w * 1.5, p[1] + dx * w * 0.6]); R.push([p[0] + dy * w * 1.5, p[1] - dx * w * 0.6]);
  }
  const poly = pts => 'M' + pts.map(([x, y]) => `${r1(x)} ${r1(y)}`).join('L') + 'Z';
  o.push(`<path d="${poly(L.concat(R.reverse()))}" fill="#2B3836"/>`);
  o.push(`<path d="M${L.map(([x, y]) => `${r1(x)} ${r1(y)}`).join('L')}" fill="none" stroke="#3A4A47" stroke-width="0.6" stroke-opacity="0.8"/>`);

  // ---- bandstand: an octagonal pavilion on a low plinth, a warm light inside
  {
    const bx = 76, by = 100, w = 30;
    let d = '';
    d += `<ellipse cx="${bx}" cy="${by + 1}" rx="${w * 0.62}" ry="3.4" fill="#0F1614" fill-opacity="0.7"/>`;
    d += `<rect x="${bx - w * 0.5}" y="${by - 3}" width="${w}" height="4" rx="1" fill="#2A3342"/>`;
    d += `<rect x="${bx - w * 0.5}" y="${by - 3}" width="${w}" height="0.8" fill="#47536A" fill-opacity="0.8"/>`;
    d += `<rect x="${bx - w * 0.42}" y="${by - 15}" width="${w * 0.84}" height="12" fill="#161B24"/>`;
    for (const cx of [-0.42, -0.2, 0, 0.2, 0.42]) d += `<rect x="${r1(bx + cx * w - 0.7)}" y="${by - 15}" width="1.4" height="12.2" rx="0.5" fill="#3A4558"/>`;
    d += `<rect x="${bx - 4}" y="${by - 12}" width="8" height="9" rx="1" fill="${C.cream}" fill-opacity="0.13"/>`;
    d += `<circle cx="${bx}" cy="${by - 10}" r="1.3" fill="${C.cream}" fill-opacity="0.8"/>`;
    d += `<path d="M${bx - w * 0.54} ${by - 15}L${bx} ${by - 24}L${bx + w * 0.54} ${by - 15}Z" fill="#2A3342"/>`;
    d += `<path d="M${bx - w * 0.54} ${by - 15}L${bx} ${by - 24}L${bx + w * 0.54} ${by - 15}" fill="none" stroke="#4B586E" stroke-width="0.8" stroke-linejoin="round"/>`;
    d += `<rect x="${bx - 0.5}" y="${by - 28}" width="1" height="4.4" fill="#4B586E"/><circle cx="${bx}" cy="${by - 28.4}" r="1.1" fill="${C.goldLight}" fill-opacity="0.9"/>`;
    o.push(d);
  }

  // ---- park lamps along the path (little pools of warm light)
  let lamps = '';
  for (const [i, s] of [[2, 0.9], [4, 1.0], [7, 0.85], [10, 0.72]]) {
    const p = path[Math.min(path.length - 1, i * 4)];
    const x = p[0] + 6 * s, y = p[1] + 1;
    lamps += `<ellipse cx="${r1(x)}" cy="${r1(y)}" rx="${r1(15 * s)}" ry="${r1(5.5 * s)}" fill="url(#pk-lamp)"/>`;
    lamps += `<rect x="${r1(x - 0.5)}" y="${r1(y - 16 * s)}" width="1" height="${r1(16 * s)}" rx="0.5" fill="#3A4552"/><rect x="${r1(x - 1.7 * s)}" y="${r1(y - 18.4 * s)}" width="${r1(3.4 * s)}" height="${r1(2.6 * s)}" rx="1" fill="${C.cream}" fill-opacity="0.88"/>`;
  }
  o.push(lamps);

  // ---- bare January trees in groves (distance-sized: a tree 40 rows below the horizon is ~13px, 130 rows is ~30px)
  const buckets = new Map();               // one <path> per (colour, width): keeps the SVG small
  const grow = (x, y, h) => {
    const near = Math.min(1, Math.max(0, (h - 9) / 24));
    const col = near < 0.34 ? '#2A363C' : near < 0.7 ? '#313F47' : '#37454F';
    const seg = (x0, y0, ang, len, wd, depth) => {
      const x1 = x0 + Math.sin(ang) * len, y1 = y0 - Math.cos(ang) * len;
      const key = `${col}|${r1(Math.max(0.55, wd))}`;
      buckets.set(key, (buckets.get(key) ?? '') + `M${r1(x0)} ${r1(y0)}L${r1(x1)} ${r1(y1)}`);
      if (depth === 0) return;
      const n = depth > 2 ? 2 : 2 + (rnd() < 0.5 ? 1 : 0);
      for (let i = 0; i < n; i++) seg(x1, y1, ang + (i - (n - 1) / 2) * (0.5 + rnd() * 0.25) + (rnd() - 0.5) * 0.2, len * (0.62 + rnd() * 0.14), wd * 0.62, depth - 1);
    };
    seg(x, y, (rnd() - 0.5) * 0.1, h * 0.34, Math.max(0.7, h * 0.045), h > 14 ? 4 : 3);
    return `M${r1(x - h * 0.28)} ${r1(y)}a${r1(h * 0.28)} ${r1(h * 0.07)} 0 1 0 ${r1(h * 0.56)} 0a${r1(h * 0.28)} ${r1(h * 0.07)} 0 1 0 ${r1(-h * 0.56)} 0Z`;
  };
  const trees = [];
  // groves: centre + a few members around it
  const groves = [[22, 58], [58, 54], [118, 52], [152, 50], [10, 86], [36, 112], [112, 118], [24, 140], [50, 172], [108, 138], [132, 100], [140, 80], [-2, 120]];
  for (const [gx, gy] of groves) {
    const n = 2 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) {
      const x = gx + (rnd() - 0.5) * 26, y = gy + (rnd() - 0.5) * 12;
      if (x < edge(y) - 14 && y > HZ + 6 && Math.hypot(x - 76, y - 100) > 20) trees.push([x, y, 9 + (y - HZ) * 0.2 + rnd() * 5]);
    }
  }
  trees.sort((a, b) => a[1] - b[1]);
  const shadows = trees.map(([x, y, h]) => grow(x, y, h)).join('');
  o.push(`<path d="${shadows}" fill="#111816" fill-opacity="0.6"/>`);
  for (const [key, d] of buckets) { const [col, wd] = key.split('|'); o.push(`<path d="${d}" stroke="${col}" stroke-width="${wd}" stroke-linecap="round" fill="none"/>`); }
  return o.join('');
}

/** Stone bridge extras: piers with cutwaters, a railing with posts, arch rims and a firmer shadow under the deck. */
export function bridgeDetail(ctx, x0, deck, water, span) {
  const { u } = ctx;
  const { r1, C } = u;
  let d = '';
  let rim = '';
  let piers = '';
  let rail = '';
  for (let xa = x0 + 6; xa < 400; xa += span + 3) {
    const xb = xa + span, xm = (xa + xb) / 2;
    rim += `M${r1(xa)} ${water}Q${r1(xm)} ${deck - 3} ${r1(xb)} ${water}`;
    piers += `<path d="M${r1(xb - 0.4)} ${water + 2.4}L${r1(xb + 0.4)} ${water + 2.4}L${r1(xb + 3.4)} ${water}L${r1(xb - 3.4)} ${water}Z" fill="#232C3C"/>`;
  }
  for (let lx = x0 + 2; lx < 400; lx += 3.2) rail += `M${r1(lx)} ${deck - 4.2}v2.6`;
  d += `<path d="${rim}" fill="none" stroke="#3E4C64" stroke-width="0.8"/>`;
  d += piers;
  d += `<path d="${rail}" stroke="#2C3648" stroke-width="0.5"/>`;
  d += `<rect x="${r1(x0)}" y="${deck - 4.4}" width="${r1(400 - x0)}" height="0.7" fill="#3E4C64"/>`;
  d += `<rect x="${r1(x0)}" y="${water - 0.6}" width="${r1(400 - x0)}" height="1.4" fill="#0E1420" fill-opacity="0.7"/>`;
  void C;
  return d;
}

/** A second, taller layer of downtown behind the existing towers: setbacks, antennas, lit window grids. */
export function skylineBack(ctx, HZ) {
  const { u } = ctx;
  const { r1, rng, C } = u;
  const rnd = rng(77);
  let masses = '', windows = '', tops = '';
  const T = [[-4, 12, 22], [10, 9, 29], [24, 13, 24], [38, 10, 33], [52, 14, 27], [68, 9, 35], [80, 12, 25], [94, 10, 31], [106, 13, 21], [120, 10, 28], [131, 9, 18]];
  for (const [x, w, h] of T) {
    masses += `M${x} ${HZ}V${HZ - h}h${w}V${HZ}Z`;
    if (h > 26) { masses += `M${x + 2} ${HZ - h}V${HZ - h - 3}h${w - 4}V${HZ - h}Z`; }
    for (let wy = HZ - h + 3; wy < HZ - 3; wy += 3.6)
      for (let wx = x + 1.8; wx < x + w - 1.8; wx += 2.8) if (rnd() < 0.18) windows += `M${r1(wx)} ${r1(wy)}h1.1v1.3h-1.1Z`;
    if (rnd() < 0.5) tops += `M${r1(x + w / 2 - 0.4)} ${HZ - h - (h > 26 ? 3 : 0)}v-${r1(4 + rnd() * 4)}h0.8Z`;
  }
  return `<path d="${masses}" fill="#1D2534"/><path d="${tops}" fill="#2B3547"/><path d="${windows}" fill="${C.cream}" fill-opacity="0.4"/>`;
}

/** Water-edge definition: a lit promenade rail and a soft highlight along the river edge. */
export function riverEdge(ctx, offset) {
  const { u } = ctx;
  const { r1 } = u;
  const edge = [], rail = [];
  for (let y = 28; y <= 560; y += 8) { edge.push(offset(y, 1.32)); rail.push(offset(y, 1.30)); }
  const line = pts => 'M' + pts.map(([x, y]) => `${r1(x)} ${r1(y)}`).join('L');
  return `<path d="${line(edge)}" fill="none" stroke="#2C4A66" stroke-width="1.4" stroke-opacity="0.8"/><path d="${line(rail)}" fill="none" stroke="#4A5C78" stroke-width="0.6" stroke-opacity="0.9"/>`;
}
