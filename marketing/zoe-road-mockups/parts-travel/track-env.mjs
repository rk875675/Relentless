// Track travel · the arena's STATIC art: infield turf, apron, dasher wall with its LED ribbon board, the tiered seating bowl
// (tread / lit riser / seat-back per tier), the concourse with its balustrade, and the back wall.
// Everything here runs PARALLEL to the direction of travel (lane lines, tier edges, ribbon boards), so it can be static; anything
// that crosses it (aisles, spectators, lamps, banners) is a moving mark / prop defined in track-travel.mjs.
//
// ctx: { at(s,e,h)->[x,y,depth], strip(e0,e1), stripH(e0,h0,e1,h1), lw (lane width m), N (lanes), u: util }
//
// Stands geometry (shared with track-travel.mjs, which builds the rails from it). e = metres from the inner kerb, h = metres up.
//   apron   e N*lw .. E0           flat
//   dasher  at E0, 0 .. DASH_H     with the LED ribbon on its face
//   tiers   i = 0 .. TIERS-1       nose at eN(i); riser hT(i)-ROW_H .. hT(i); tread eN(i) .. eN(i)+ROW_D at hT(i); seat-back near the tread's rear
//   concourse (tier TIERS)         flat walkway behind the last tier, balustrade at its front, back wall behind it
// The seating "plane" the props stand on runs through the middle of every tread, (eN(i) + ROW_D/2, hT(i)).

export const ROW_D = 1.2, ROW_H = 0.5, TIERS = 6, DASH_H = 0.85, LIP = 0.14, CONC_D = 1.7, BAL_H = 1.05;
export const eN = (E0, i) => E0 + LIP + i * ROW_D;
export const hT = i => DASH_H + (i + 1) * ROW_H;
/** Rail points (k -> [e, h]): the seating plane is sampled at its first tier, the middle one and the concourse; k = 100 = the guard rail. */
export function standRails(E0) {
  const mid = i => [eN(E0, i) + ROW_D / 2, hT(i)];
  // k = 100: the stands' guard rail, on top of the dasher wall along the whole front of the seats. (The balustrade at the back of the
  // bowl is static art: the far ends of the moving props fade out well below it, see world.ts HORIZON_TOP, so a lamp row up there would never show.)
  return { 8: mid(0), 44: mid(TIERS / 2), 80: mid(TIERS), 100: [E0 + LIP / 2, DASH_H] };
}
/** Prop lateral coordinate of seating tier t (0 .. TIERS; may be fractional). */
export const kOfTier = t => Math.round((8 + 72 * t / TIERS) * 100) / 100;

export function under(ctx) {
  const { at, strip, stripH, lw, N, u } = ctx;
  const { C, poly } = u;
  const o = [];
  const E0 = N * lw + 2.2;
  const grad = (id, y0, y1, stops) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${y0}" x2="0" y2="${y1}">${stops.map(([off, c, a = 1]) => `<stop offset="${off}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</linearGradient>`;
  o.push(`<defs>${grad('trk-turf', 0, 420, [[0, '#2A4034'], [0.5, '#1F3329'], [1, '#162620']])}${grad('trk-wall', 0, 200, [[0, '#2C2D33'], [1, '#14171D']])}${grad('trk-conc', 0, 200, [[0, '#2E3139'], [1, '#1A1D24']])}</defs>`);

  // ---- infield: one calm turf, a hairline white line, nothing else (the kerb itself is drawn with the track)
  {
    // (the turf is everything left of the kerb: the kerb's own edge closed off at the scene's left edge, not an offset strip: an
    // offset deeper than the bend's radius would fold the shape)
    const ss = []; for (let s = ctx.S0; s <= ctx.S1; s += (s < 30 ? 0.5 : 1.2)) if (at(s, 0)[2] > 2) ss.push(s);
    const edge = ss.map(s => at(s, 0));
    const far = edge[edge.length - 1], near = edge[0];
    o.push(`<path d="${poly(edge.concat([[far[0], -10], [-20, -10], [-20, near[1] + 40]]))}" fill="url(#trk-turf)"/>`);
  }
  o.push(`<path d="${strip(-1.86, -1.8)}" fill="${C.cream}" fill-opacity="0.34"/>`);

  // ---- apron (polished floor between the lanes and the dasher wall) + a faint reflection of the lit ribbon
  o.push(`<path d="${strip(N * lw, E0)}" fill="#272B34"/>`);
  o.push(`<path d="${strip(N * lw + 0.1, N * lw + 0.2)}" fill="#0F1115" fill-opacity="0.35"/>`);
  o.push(`<path d="${strip(N * lw + 1.0, N * lw + 1.05)}" fill="${C.cream}" fill-opacity="0.16"/>`);       // a painted apron line

  // ---- back wall + roof edge (drawn first, the stands cover its foot)
  const eBack = eN(E0, TIERS) + CONC_D, hBase = hT(TIERS);
  o.push(`<path d="${stripH(eBack, hBase, eBack, hBase + 12)}" fill="url(#trk-wall)"/>`);
  o.push(`<path d="${stripH(eBack, hBase + 1.0, eBack, hBase + 1.22)}" fill="${C.goldLight}" fill-opacity="0.22"/>`);     // sponsor ribbon on the wall
  o.push(`<path d="${stripH(eBack, hBase + 4.6, eBack, hBase + 4.75)}" fill="${C.cream}" fill-opacity="0.34"/>`);     // soffit light

  // ---- concourse: floor, then the balustrade (glass band + top rail) at its front
  o.push(`<path d="${stripH(eN(E0, TIERS), hBase, eBack, hBase)}" fill="url(#trk-conc)"/>`);
  o.push(`<path d="${stripH(eN(E0, TIERS), hBase - ROW_H, eN(E0, TIERS), hBase)}" fill="#3A4254"/>`);
  const eB = eN(E0, TIERS) + 0.14;
  o.push(`<path d="${stripH(eB, hBase, eB, hBase + BAL_H)}" fill="#8FA0C0" fill-opacity="0.16"/>`);
  o.push(`<path d="${stripH(eB, hBase + BAL_H - 0.07, eB, hBase + BAL_H)}" fill="${C.cream}" fill-opacity="0.8"/>`);
  o.push(`<path d="${stripH(eB, hBase, eB, hBase + 0.06)}" fill="#0C0E12" fill-opacity="0.6"/>`);

  // ---- the seating bowl, far to near: per tier a dark tread, a lit riser with its nosing, and the seat-back strip
  const SEAT = ['#2D4066', '#263858'];
  for (let i = TIERS - 1; i >= 0; i--) {
    const e = eN(E0, i), hL = hT(i) - ROW_H, h = hT(i);
    o.push(`<path d="${stripH(e, h, e + ROW_D, h)}" fill="#161A21"/>`);
    o.push(`<path d="${stripH(e, hL, e, h)}" fill="#3A4357"/>`);
    o.push(`<path d="${stripH(e, h - 0.05, e, h)}" fill="#6B7894" fill-opacity="0.85"/>`);                // nosing highlight
    const eb = e + ROW_D - 0.2;
    o.push(`<path d="${stripH(eb, h, eb, h + 0.42)}" fill="${SEAT[i % 2]}"/>`);
    o.push(`<path d="${stripH(eb, h + 0.36, eb, h + 0.42)}" fill="#6F86B4" fill-opacity="0.7"/>`);
    o.push(`<path d="${stripH(eb, h, eb, h + 0.08)}" fill="#0B0D11" fill-opacity="0.55"/>`);              // shadow under the seat-back
  }

  // ---- dasher wall (the low wall in front of the first tier) with its LED ribbon board: two thin lines, blue and gold
  o.push(`<path d="${stripH(E0, 0, E0, DASH_H)}" fill="#1E2330"/>`);
  o.push(`<path d="${stripH(E0, 0.12, E0, 0.78)}" fill="${C.blue}" fill-opacity="0.1"/>`);
  o.push(`<path d="${stripH(E0, 0.26, E0, 0.46)}" fill="${C.blue}" fill-opacity="0.95"/>`);
  o.push(`<path d="${stripH(E0, 0.55, E0, 0.64)}" fill="${C.goldLight}" fill-opacity="0.92"/>`);
  o.push(`<path d="${strip(E0 - 0.3, E0)}" fill="${C.blue}" fill-opacity="0.08"/>`);                     // its light on the floor
  o.push(`<path d="${strip(E0 - 0.75, E0 - 0.3)}" fill="${C.blue}" fill-opacity="0.04"/>`);
  o.push(`<path d="${stripH(E0, DASH_H, E0 + LIP, DASH_H)}" fill="#5C667C"/>`);
  o.push(`<path d="${strip(E0 - 0.05, E0)}" fill="#0C0E12" fill-opacity="0.4"/>`);                         // contact line at the wall's foot
  return o.join('\n        ');
}
