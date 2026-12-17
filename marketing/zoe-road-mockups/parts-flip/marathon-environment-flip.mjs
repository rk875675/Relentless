// Variant B (flipped scene): a copy of parts/marathon-environment.mjs where every PLACEMENT is
// mirrored vertically (ctx.B.offset already returns mirrored points; hard-coded y's go through my()),
// but every object is still DRAWN upright from its mirrored base point: buildings, trees, lamp,
// bollards and the bridge keep their original drawing code, they are just re-placed.
// The far end of the road / horizon is at the bottom (y = Hm - 37), the near end at the top.
// Differences from the original are marked with "FLIP:".
export function background(ctx) {
  const { B, done, u } = ctx;
  const { offset, scale, band, Hm } = B;
  const my = y => Hm - y;                       // FLIP: mirrored y for hard-coded positions
  const { poly, r1, rng, C } = u;
  const id = `menvb-${done ? 'd' : 'h'}`;
  const o = [];
  const HZ = my(37);                            // FLIP: horizon line (original 37)

  o.push(`<defs>
    <linearGradient id="${id}-bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#1A1A1B"/>
      <stop offset="0.14" stop-color="#1A212E"/>
      <stop offset="0.55" stop-color="#1E2635"/>
      <stop offset="1" stop-color="#222A3A"/>
    </linearGradient>
    <linearGradient id="${id}-sky" gradientUnits="userSpaceOnUse" x1="0" y1="${r1(HZ + 37)}" x2="0" y2="${r1(HZ)}">
      <stop offset="0" stop-color="#1A1A1B"/>
      <stop offset="0.7" stop-color="#1C2230"/>
      <stop offset="1" stop-color="#23304A"/>
    </linearGradient>
    <linearGradient id="${id}-water" x1="0" y1="1" x2="0" y2="0">
      <stop offset="0" stop-color="#1A3350"/>
      <stop offset="0.35" stop-color="#162C42"/>
      <stop offset="1" stop-color="#14283C"/>
    </linearGradient>
    <radialGradient id="${id}-lamp">
      <stop offset="0" stop-color="${C.cream}" stop-opacity="0.18"/>
      <stop offset="0.48" stop-color="${C.cream}" stop-opacity="0.05"/>
      <stop offset="1" stop-color="${C.cream}" stop-opacity="0"/>
    </radialGradient>
  </defs>`);

  o.push(`<rect width="393" height="574" fill="url(#${id}-bg)"/>`);

  // Park fills everything left of the road; the river everything right of it.
  const parkEdge = [];
  for (let y = 28; y <= 560; y += 6) parkEdge.push(offset(y, -1.15));
  o.push(`<path d="${poly(parkEdge.concat([[-40, my(480)], [-40, my(-30)], [parkEdge[0][0], my(-30)]]))}" fill="#1B2A28"/>`);
  const riverEdge = [];
  for (let y = 28; y <= 560; y += 6) riverEdge.push(offset(y, 1.32));
  o.push(`<path d="${poly(riverEdge.concat([[440, my(480)], [440, my(-30)], [riverEdge[0][0], my(-30)]]))}" fill="url(#${id}-water)"/>`);

  // ---- Horizon: sky strip below the line; the skyline stands UPRIGHT on the line ----
  o.push(`<rect y="${r1(HZ)}" width="393" height="${r1(574 - HZ + 2)}" fill="url(#${id}-sky)"/>`);
  const rnd = rng(7);
  let towersFar = '', towers = '', windows = '', glow = '';
  for (let x = 176; x < 400;) {
    const w = 6 + rnd() * 9, h = 4 + rnd() * 9;
    towersFar += `M${r1(x)} ${r1(HZ)}V${r1(HZ - h)}h${r1(w)}V${r1(HZ)}Z`;
    for (let wx = x + 2; wx < x + w - 2; wx += 3) if (rnd() < 0.22) { windows += `M${r1(wx)} ${r1(HZ - h + 2.5 + rnd() * (h - 4))}h1.2v1.4h-1.2Z`; }
    x += w - 1;
  }
  const DT = [[6, 13, 14], [18, 10, 20], [27, 15, 30], [41, 9, 17], [49, 12, 25], [60, 16, 19], [75, 8, 28], [82, 13, 15], [94, 11, 22], [104, 14, 13], [117, 10, 18]];
  for (const [x, w, h] of DT) {
    towers += `M${x} ${r1(HZ)}V${r1(HZ - h)}h${w}V${r1(HZ)}Z`;
    for (let wy = HZ - h + 3; wy < HZ - 3; wy += 3.4)
      for (let wx = x + 2; wx < x + w - 2; wx += 3)
        if (rnd() < 0.2) windows += `M${r1(wx)} ${r1(wy)}h1.3v1.5h-1.3Z`;
  }
  towers += `M${27 + 7} ${r1(HZ - 30)}v-8h1v8Z`;
  glow += `<circle cx="34.5" cy="${r1(HZ - 38.6)}" r="1.4" fill="${C.goldLight}"/><circle cx="34.5" cy="${r1(HZ - 38.6)}" r="4.5" fill="${C.goldLight}" fill-opacity="0.12"/>`;
  let woods = '';
  for (let x = -6; x < 132; x += 5 + rnd() * 4) {
    const r = 3.5 + rnd() * 3.5;
    woods += `M${r1(x - r)} ${r1(HZ + 1)}a${r1(r)} ${r1(r * 0.9)} 0 0 1 ${r1(2 * r)} 0Z`;
  }
  o.push(`<path d="${towersFar}" fill="#222B3D"/>`);
  o.push(`<path d="${towers}" fill="#232B3B"/>`);
  o.push(`<path d="${windows}" fill="${C.cream}" fill-opacity="0.55"/>`);
  o.push(glow);
  o.push(`<path d="${woods}" fill="#16211F"/>`);
  o.push(`<rect x="176" y="${r1(HZ - 0.5)}" width="230" height="2" fill="#111722"/>`);
  // FLIP: the lights-in-the-water reflections hung below the horizon line (into the river); here that
  // spot is the sky strip, so they are omitted.

  // ---- Water: a few quiet glints instead of stripes ----
  {
    const g = rng(23);
    let d = '';
    for (let y = 60; y < 520; y += 9 + g() * 10) {
      const s = scale(y), k = 1.75 + g() * 2.6;
      const [x, yy] = offset(y, k);
      if (x > 400) continue;
      const w = (5 + g() * 10) * s * 1.6;
      d += `M${r1(x)} ${r1(yy)}h${r1(w)}v${r1(Math.max(0.8, 1.1 * s))}h${r1(-w)}Z`;
    }
    o.push(`<path d="${d}" fill="#2C4E6E" fill-opacity="0.7"/>`);
  }
  o.push(`<path d="${band(1.28, 1.46, B.Y_START, 28)}" fill="#111722"/>`);
  const shore = [];
  for (let y = 28; y <= 560; y += 8) shore.push(offset(y, 1.46));
  o.push(`<path d="M${shore.map(([x, y]) => r1(x) + ' ' + r1(y)).join('L')}" fill="none" stroke="#3A5168" stroke-width="1"/>`);

  // ---- Stone arch bridge across the river (drawn upright, placed where the original's mirror lands) ----
  {
    const [x0] = offset(104, 1.42);
    const deck = my(109), water = my(96), span = 25;   // FLIP: same 13px deck-to-water drawing, re-placed
    let solid = `M${r1(x0)} ${r1(deck)}H400V${r1(water)}H${r1(x0)}Z`, refl2 = '', lamps = '', lampRefl = '';
    for (let xa = x0 + 6; xa < 400; xa += span + 3) {
      const xb = xa + span, xm = (xa + xb) / 2;
      solid += `M${r1(xa)} ${r1(water)}Q${r1(xm)} ${r1(deck - 3)} ${r1(xb)} ${r1(water)}Z`;
      refl2 += `M${r1(xa)} ${r1(water)}Q${r1(xm)} ${r1(water + 14)} ${r1(xb)} ${r1(water)}`;
    }
    for (let lx = x0 + 4; lx < 400; lx += 14) {
      lamps += `<rect x="${r1(lx)}" y="${r1(deck - 6)}" width="0.9" height="6" fill="#3A4558"/><circle cx="${r1(lx + 0.45)}" cy="${r1(deck - 6.4)}" r="1.1" fill="${C.cream}" fill-opacity="0.85"/>`;
      lampRefl += `M${r1(lx)} ${r1(water + 2)}h1v${r1(5 + (lx % 4))}h-1Z`;
    }
    o.push(`<path d="${refl2}" fill="none" stroke="#24405C" stroke-width="1.2"/>`);
    o.push(`<path d="${lampRefl}" fill="${C.cream}" fill-opacity="0.13"/>`);
    o.push(`<path d="${solid}" fill="#1A2130" fill-rule="evenodd"/>`);
    o.push(`<rect x="${r1(x0)}" y="${r1(deck - 1.6)}" width="${r1(400 - x0)}" height="2.2" fill="#3A4558"/>`);
    o.push(`<rect x="${r1(x0)}" y="${r1(deck - 1.6)}" width="${r1(400 - x0)}" height="0.7" fill="#5A6880"/>`);
    o.push(lamps);
  }

  // Promenade bollards (base point mirrored, drawn upright).
  for (const y of [266, 314, 368]) {
    const s = scale(y);
    const [bx, by] = offset(y, 1.38);
    const bh = 14 * s, bw = Math.max(2, 3.6 * s);
    o.push(`<ellipse cx="${r1(bx)}" cy="${r1(by)}" rx="${r1(16 * s)}" ry="${r1(7 * s)}" fill="url(#${id}-lamp)"/>`);
    o.push(`<rect x="${r1(bx - bw / 2)}" y="${r1(by - bh)}" width="${r1(bw)}" height="${r1(bh)}" rx="1" fill="#323B4B"/>`);
    o.push(`<rect x="${r1(bx - bw / 2)}" y="${r1(by - bh)}" width="${r1(bw)}" height="${r1(Math.max(1.5, 2.4 * s))}" rx="0.8" fill="${C.cream}" fill-opacity="0.85"/>`);
  }

  // ---- Park: bare January trees and one lamp (base points mirrored, grown upward as before) ----
  {
    const t = rng(41);
    const tree = (x, y, h) => {
      let d = '';
      const grow = (x0, y0, ang, len, wdt, depth) => {
        const x1 = x0 + Math.sin(ang) * len, y1 = y0 - Math.cos(ang) * len;
        d += `<path d="M${r1(x0)} ${r1(y0)}L${r1(x1)} ${r1(y1)}" stroke="#34414A" stroke-width="${r1(wdt)}" stroke-linecap="round"/>`;
        if (depth === 0) return;
        const n = depth > 2 ? 2 : 2 + (t() < 0.5 ? 1 : 0);
        for (let i = 0; i < n; i++) {
          const a = ang + (i - (n - 1) / 2) * (0.5 + t() * 0.25) + (t() - 0.5) * 0.2;
          grow(x1, y1, a, len * (0.62 + t() * 0.14), wdt * 0.62, depth - 1);
        }
      };
      grow(x, y, (t() - 0.5) * 0.1, h * 0.34, Math.max(1, h * 0.045), 4);
      return `<ellipse cx="${r1(x)}" cy="${r1(y)}" rx="${r1(h * 0.28)}" ry="${r1(h * 0.07)}" fill="#111816" fill-opacity="0.7"/>${d}`;
    };
    o.push(tree(30, my(168), 40));
    o.push(tree(58, my(116), 26));
    o.push(tree(18, my(306), 50));
    const lx = 40, ly = my(262), lh = 30;
    o.push(`<ellipse cx="${lx}" cy="${r1(ly)}" rx="24" ry="9" fill="url(#${id}-lamp)"/>`);
    o.push(`<rect x="${lx - 0.8}" y="${r1(ly - lh)}" width="1.6" height="${lh}" rx="0.8" fill="#3A4552"/>`);
    o.push(`<rect x="${lx - 2.6}" y="${r1(ly - lh - 3)}" width="5.2" height="3.4" rx="1.2" fill="${C.cream}" fill-opacity="0.9"/>`);
    o.push(`<circle cx="${lx}" cy="${r1(ly - lh - 1.4)}" r="7" fill="${C.cream}" fill-opacity="0.06"/>`);
  }

  // Raised concrete sidewalks hugging both sides of the road.
  o.push(`<path d="${band(1.0, 1.24, B.Y_START, B.Y_END + 4)}${band(-1.24, -1.0, B.Y_START, B.Y_END + 4)}" fill="#343B4A"/>`);
  o.push(`<path d="${band(1.22, 1.26, B.Y_START, B.Y_END + 6)}${band(-1.26, -1.22, B.Y_START, B.Y_END + 6)}" fill="#1B202A"/>`);

  return o.join('\n        ');
}

export function foreground() { return ''; }
