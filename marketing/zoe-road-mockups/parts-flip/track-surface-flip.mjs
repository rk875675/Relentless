// Track · Olympic terracotta running surface under stadium lights:
// rich muted brick-red surface, crisp warm-cream lane lines, raised metallic inner curb
// with posts, real track markings (breakline, exchange ticks, lane numbers), purple
// active lane highlight, and a unified Commitment Gold finish line at sFin.
// ctx: { at(s,e,h)->[x,y,depth], strip(e0,e1,s0?,s1?)->path d, stripH(e0,h0,e1,h1,s0?,s1?)->path d,
//        lw (lane width m), N (lanes), camS, sFin (finish s), S0, S1, F (focal px), done, u: util }
// FLIP A: the finish moves to ctx.sFin (the meet stop, near the viewer) and is returned by finish() so it can ship as its own layer;
// the purple progress highlight runs from Today (ctx.sToday) away from the viewer; curb posts still run to ctx.sEnd.
export function surface(ctx) {
  const { at, strip, stripH, lw, N, camS, sEnd, sToday, S0, S1, F, done, u } = ctx;
  const { r1, poly, clamp, C } = u;
  const id = `tsurf-${done ? 'd' : 'h'}`;
  const o = [];

  o.push(`<defs>
    <linearGradient id="${id}-red" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#442124"/>
      <stop offset="0.45" stop-color="#5C2E30"/>
      <stop offset="1" stop-color="#4E2628"/>
    </linearGradient>
  </defs>`);

  // Main brick-red track surface.
  o.push(`<path d="${strip(0, N * lw)}" fill="url(#${id}-red)"/>`);

  // Her lane (Lane 3): quiet purple tint ahead, stronger progress highlight from past through today.
  o.push(`<path d="${strip(2 * lw, 3 * lw)}" fill="${C.accent}" fill-opacity="0.13"/>`);
  o.push(`<path d="${strip(2 * lw, 3 * lw, sToday, S1)}" fill="${C.accent}" fill-opacity="0.24"/>`);

  // Crisp warm-cream lane lines + outer border line.
  let lines = '';
  for (let k = 1; k < N; k++) lines += strip(k * lw - 0.028, k * lw + 0.028);
  o.push(`<path d="${lines}" fill="${C.cream}" fill-opacity="0.56"/>`);
  o.push(`<path d="${strip(N * lw - 0.045, N * lw + 0.045)}" fill="${C.cream}" fill-opacity="0.68"/>`);

  // Clean real track markings:
  // 1) Breakline / curve-exit line in Mindfulness Blue across lanes 2–6.
  {
    const sB = camS + 16.5;
    const a = at(sB, lw), b = at(sB, N * lw), c = at(sB + 0.16, N * lw), d = at(sB + 0.16, lw);
    o.push(`<path d="${poly([a, b, c, d])}" fill="${C.blue}" fill-opacity="0.65"/>`);
  }
  // 2) Crisp staggered start ticks & relay exchange triangles along the straightaway.
  let ticks = '';
  for (let k = 0; k < N; k++) {
    const sT = camS + 19.5 + k * 0.65;
    const e0 = k * lw + 0.15, e1 = (k + 1) * lw - 0.15;
    ticks += poly([at(sT, e0), at(sT, e1), at(sT + 0.14, e1), at(sT + 0.14, e0)]);
  }
  o.push(`<path d="${ticks}" fill="${C.cream}" fill-opacity="0.38"/>`);

  // Raised metallic inner curb rail (top + shadow face + small regular rail posts).
  o.push(`<path d="${stripH(-0.12, 0.0, -0.12, 0.13)}" fill="#31353E"/>`);
  o.push(`<path d="${stripH(-0.12, 0.13, 0.03, 0.13)}" fill="#9BA2B2"/>`);
  o.push(`<path d="${strip(0.0, 0.05)}" fill="#181214" fill-opacity="0.45"/>`);
  let curbPosts = '';
  for (let s = camS + 6; s < sEnd; s += 5) {
    const [x0, y0, d0] = at(s, -0.06, 0);
    const [x1, y1] = at(s, -0.06, 0.22);
    if (d0 > 3) curbPosts += `M${r1(x0)} ${r1(y0)}L${r1(x1)} ${r1(y1)}`;
  }
  o.push(`<path d="${curbPosts}" stroke="#A8B0C0" stroke-opacity="0.55" stroke-width="1.1" stroke-linecap="round"/>`);

  // Painted foreshortened lane numbers 1–6.
  for (let k = 0; k < N; k++) {
    const [x, y, d] = at(camS + 12.2, k * lw + lw / 2);
    const fs = clamp(F * 0.85 / d, 6, 20);
    const isHer = k === 2;
    o.push(`<text x="${r1(x)}" y="${r1(y)}" text-anchor="middle" dominant-baseline="central" font-size="${r1(fs)}" font-weight="800" fill="${isHer ? '#C4B1F0' : C.cream}" fill-opacity="${isHer ? 0.85 : 0.62}" transform="translate(${r1(x)} ${r1(y)}) scale(1 0.58) translate(${r1(-x)} ${r1(-y)})">${k + 1}</text>`);
  }

  return o.join('\n        ');
}

export function finish(ctx) {
  const { at, lw, N, sFin, F, done, u } = ctx;
  const th = ctx.finishThick ?? 1;   // FLIP A: the band is thinner here, a metre of track is ~25 px tall this close to the camera
  const { r1, poly, C } = u;
  const id = `tfin-${done ? 'd' : 'h'}`;
  const o = [`<defs>
    <radialGradient id="${id}-fglow">
      <stop offset="0" stop-color="${C.gold}" stop-opacity="0.35"/>
      <stop offset="0.6" stop-color="${C.gold}" stop-opacity="0.08"/>
      <stop offset="1" stop-color="${C.gold}" stop-opacity="0"/>
    </radialGradient>
  </defs>`];
  // Unified Commitment Gold Finish Line right at sFin (under the gold Meet pin!).
  const [fcx, fcy] = at(sFin + 0.3 * th, N * lw * 0.5);
  o.push(`<ellipse cx="${r1(fcx)}" cy="${r1(fcy)}" rx="46" ry="12" fill="url(#${id}-fglow)"/>`);
  // Gold leading & trailing strips framing a bright cream timing band.
  o.push(`<path d="${poly([at(sFin - 0.15 * th, 0), at(sFin - 0.15 * th, N * lw), at(sFin + 0.95 * th, N * lw), at(sFin + 0.95 * th, 0)])}" fill="${C.gold}"/>`);
  o.push(`<path d="${poly([at(sFin + 0.15 * th, 0), at(sFin + 0.15 * th, N * lw), at(sFin + 0.65 * th, N * lw), at(sFin + 0.65 * th, 0)])}" fill="${C.cream}" fill-opacity="0.92"/>`);
  // Crisp dark lane-line finish notches (authentic track finish-line detail).
  let notches = '';
  for (let k = 1; k < N; k++) {
    notches += poly([at(sFin + 0.15 * th, k * lw - 0.06), at(sFin + 0.15 * th, k * lw + 0.06), at(sFin + 0.65 * th, k * lw + 0.06), at(sFin + 0.65 * th, k * lw - 0.06)]);
  }
  o.push(`<path d="${notches}" fill="#1E1A14"/>`);

  // Twin sleek gold-crowned finish timing posts on the inner & outer edges of sFin.
  for (const eP of [-0.45, N * lw + 0.45]) {
    const [bx, by, dd] = at(sFin + 0.4 * th, eP, 0);
    const [tx, ty] = at(sFin + 0.4 * th, eP, 1.85);
    const pw = Math.max(1.8, 0.16 * F / dd);
    o.push(`<rect x="${r1(bx - pw / 2)}" y="${r1(ty)}" width="${r1(pw)}" height="${r1(by - ty)}" rx="1" fill="#323642"/>`);
    o.push(`<rect x="${r1(bx - pw * 0.7)}" y="${r1(ty)}" width="${r1(pw * 1.4)}" height="3.2" rx="1" fill="${C.goldLight}"/>`);
  }

  return o.join('\n        ');
}
