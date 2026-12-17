// Track · indoor arena: turf infield, tiered stands with
// warm lamps along the top rail, banners hanging from the roof, and the lap counter
// with its bell beside the finish (16 laps: 3200 m on a 200 m oval).
// under(): drawn BEFORE the track surface. over(): after it, before pin shadows.
// ctx: { at(s,e,h)->[x,y,depth], strip(e0,e1,s0?,s1?)->path d, stripH(e0,h0,e1,h1,s0?,s1?)->path d,
//        lw (lane width m), N (lanes), camS, sFin (finish s), S0, S1, F (focal px), done, u: util }

export function under(ctx) {
  const { at, strip, stripH, lw, N, camS, sFin, u } = ctx;
  const { poly, C } = u;
  const o = [];

  // Infield grass. Stripes run the length of the field, two greens close enough
  // that it reads as a mow, not a pattern.
  o.push(`<path d="${strip(-40, 0)}" fill="#1A3028"/>`);
  let mow = '';
  for (let e = -22; e < -0.3; e += 3.4) mow += strip(e, e + 1.6);
  o.push(`<path d="${mow}" fill="#214036"/>`);
  o.push(`<path d="${strip(-1.85, -1.79)}" fill="${C.cream}" fill-opacity="0.18"/>`);

  // Apron + dasher wall.
  o.push(`<path d="${strip(N * lw, N * lw + 2.2)}" fill="#1F2229"/>`);
  const E0 = N * lw + 2.2;
  o.push(`<path d="${stripH(E0, 0, E0, 0.85)}" fill="#2A2E38"/>`);
  o.push(`<path d="${stripH(E0, 0.85, E0 + 0.14, 0.85)}" fill="#4C5466"/>`);

  // Tiered stands: dark treads, lit risers, crisp nosing.
  const rowD = 1.05, rowH = 0.56, ROWS = 8, sBase = 0.85;
  for (let i = ROWS - 1; i >= 0; i--) {
    const e = E0 + 0.14 + i * rowD;
    const hLow = sBase + i * rowH, hTop = sBase + (i + 1) * rowH;
    o.push(`<path d="${stripH(e, hTop, e + rowD, hTop)}" fill="#191C22"/>`);
    o.push(`<path d="${stripH(e, hLow, e, hTop)}" fill="#2B303B"/>`);
    o.push(`<path d="${stripH(e, hTop, e + 0.08, hTop)}" fill="#444C5E"/>`);
  }
  // Two stair aisles cutting up the stands.
  for (const sAisle of [camS + 14.5, camS + 31.5]) {
    let aisle = '';
    for (let i = 0; i < ROWS; i++) {
      const e0 = E0 + 0.14 + i * rowD, e1 = e0 + rowD, hT = sBase + (i + 1) * rowH;
      const q = [at(sAisle - 0.55, e0, hT), at(sAisle + 0.55, e0, hT), at(sAisle + 0.55, e1, hT), at(sAisle - 0.55, e1, hT)];
      if (q.every(p => p[2] > 2.5)) aisle += poly(q);
    }
    o.push(`<path d="${aisle}" fill="#14171D"/>`);
  }
  // Back wall with a thin warm soffit strip.
  const eTop = E0 + 0.14 + ROWS * rowD, hTop = sBase + ROWS * rowH;
  o.push(`<path d="${stripH(eTop, hTop, eTop, hTop + 2.6)}" fill="#1B1F27"/>`);
  o.push(`<path d="${stripH(eTop, hTop + 2.4, eTop, hTop + 2.6)}" fill="${C.cream}" fill-opacity="0.16"/>`);
  return o.join('\n        ');
}

// FLIP A: lamps still run to the original far finish (ctx.sEnd); the lap counter stays where it was
// (ctx.sEnd - 6.5).
export function over(ctx) {
  const { at, lw, N, camS, sFin, sEnd, F, u } = ctx;
  const { r1, C } = u;
  const o = [];
  // Small warm lamps on the top rail. One dot each, no halo.
  const E0 = N * lw + 2.2, rowD = 1.05, rowH = 0.56, ROWS = 8, sBase = 0.85;
  const eRail = E0 + 0.14 + (ROWS - 1) * rowD;
  const hRail = sBase + ROWS * rowH + 0.05;
  for (let s = camS + 10; s < sEnd + 4; s += 3.6) {
    const [x, y, d] = at(s, eRail, hRail);
    if (d < 3 || x < 330 || x > 380 || y < 8 || y > 140) continue;
    const r = Math.max(0.9, F * 0.032 / d);
    o.push(`<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(r)}" fill="${C.goldLight}" fill-opacity="0.8"/>`);
  }

  // Banners hanging from the roof over the far stands.
  {
    const B = [[292, 30, '#2A303C', C.cream], [308, 34, '#2A303C', C.gold], [324, 28, '#253246', C.blue], [340, 32, '#2A303C', C.cream], [356, 27, '#2A303C', C.gold]];
    let d = '';
    for (const [x, h, fill, stripe] of B) {
      d += `<path d="M${x} -4h11v${h}l-5.5 -3.5l-5.5 3.5Z" fill="${fill}"/>`;
      d += `<rect x="${x}" y="${h - 12}" width="11" height="1.6" fill="${stripe}" fill-opacity="0.75"/>`;
      d += `<rect x="${x + 4}" y="${h - 9}" width="3" height="3" rx="0.6" fill="${stripe}" fill-opacity="0.55"/>`;
    }
    o.push(d);
  }

  // Lap counter on the infield just before the finish, with the bell hung on its post.
  {
    const sL = sEnd - 6.5, eL = -1.7;
    const [x, y, d] = at(sL, eL, 0);
    const k = F / d;
    const top = y - 2.6 * k, bot = y - 1.15 * k, w = 2.3 * k;
    o.push(`<ellipse cx="${r1(x)}" cy="${r1(y)}" rx="${r1(0.9 * k)}" ry="${r1(0.3 * k)}" fill="#0F1A15" fill-opacity="0.6"/>`);
    o.push(`<rect x="${r1(x - 0.6)}" y="${r1(bot)}" width="1.2" height="${r1(y - bot)}" fill="#6A7080"/>`);
    o.push(`<rect x="${r1(x - w / 2)}" y="${r1(top)}" width="${r1(w)}" height="${r1(bot - top)}" rx="1.2" fill="#121316" stroke="#4A4F5A" stroke-width="0.8"/>`);
    o.push(`<rect x="${r1(x - 0.4)}" y="${r1(top + 1)}" width="0.8" height="${r1(bot - top - 2)}" fill="#2A2C32"/>`);
    o.push(`<text x="${r1(x)}" y="${r1((top + bot) / 2 + 0.4)}" text-anchor="middle" dominant-baseline="central" font-size="${r1((bot - top) * 0.78)}" font-weight="800" letter-spacing="1.2" fill="${C.cream}">16</text>`);
    const bx = x + 2.2, by = bot + (y - bot) * 0.35;
    o.push(`<path d="M${r1(bx - 0.4)} ${r1(by - 1)}h0.8v1h-0.8Z" fill="#6A7080"/><path d="M${r1(bx - 2.2)} ${r1(by + 3.2)}C${r1(bx - 2)} ${r1(by)} ${r1(bx - 1.4)} ${r1(by - 0.2)} ${r1(bx)} ${r1(by - 0.2)}S${r1(bx + 2)} ${r1(by)} ${r1(bx + 2.2)} ${r1(by + 3.2)}Z" fill="${C.goldLight}"/>`);
  }
  return o.join('\n        ');
}
