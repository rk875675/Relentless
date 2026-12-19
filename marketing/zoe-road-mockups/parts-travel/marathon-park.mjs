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
