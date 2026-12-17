// Cross country · the running trail: a muted packed-dirt path with thin cream boundary
// lines, a purple progress strip behind Today, and a widened chute that ends at the finish.
// Every color is opaque so rows never stack into visible seams.

const knots = [[0, 1.0], [9.7, 0.0], [16.5, -1.9], [23.5, 0.4], [29.5, 2.4], [41.0, 0.8], [54.0, -0.5], [80, -0.5], [160, 0]];

// Trail centerline lateral offset (m) at depth z.
export function trailX(z) {
  for (let i = 0; i < knots.length - 1; i++) {
    const [z0, x0] = knots[i], [z1, x1] = knots[i + 1];
    if (z >= z0 && z <= z1) { const u = (z - z0) / (z1 - z0); return x0 + (x1 - x0) * (1 - Math.cos(Math.PI * u)) / 2; }
  }
  return 0;
}

export const TW = 1.85; // trail width, m

// FLIP A: the finish is the NEAR stop (zFin = meet z). The trail broadens into the chute over the last 8 m before it
// (the 8 m just beyond the meet, away from the viewer) and keeps going toward the viewer.
// The purple progress strip now runs from Today (ctx.zToday) away from the viewer.
function halfWidth(z, zFin) {
  if (z > zFin + 8) return TW / 2;
  const u = Math.min(1, Math.max(0, (zFin + 8 - z) / 8));
  return TW / 2 + 0.42 * u * u * (3 - 2 * u);
}

// Trail piece between depth z (far) and zn (near). Drawn right after that slab.
// ctx: { pt(x,z,lift?)->[sx,sy,depth], ground(x,z), F, camZ, zFin, done, u: util }
export function segment(ctx, z, zn) {
  const { pt, ground, zFin, zEnd, zToday, u } = ctx;
  const { poly, C } = u;
  if (zn >= zEnd + 1.2) return '';          // the trail still ends where the original ends (now the far START of the course)
  const zFar = Math.min(z, zEnd + 1.2);

  const a = trailX(zFar), b = trailX(zn);
  const ha = halfWidth(zFar, zFin), hb = halfWidth(zn, zFin);
  // One smooth near→far color fade (no per-row lit/shaded switching, so no banding).
  const t = Math.min(1, Math.max(0, (zFar - 6) / 46));
  const mix = (c0, c1) => '#' + [0, 2, 4].map(i => Math.round(parseInt(c0.substr(1 + i, 2), 16) * (1 - t) + parseInt(c1.substr(1 + i, 2), 16) * t).toString(16).padStart(2, '0')).join('');
  const dirt = mix('#4A443B', '#36332E'), chalk = mix('#8C8679', '#5F5C55');

  const q = (ea0, ea1, eb0, eb1) => poly([pt(a + ea0, zFar), pt(a + ea1, zFar), pt(b + eb1, zn), pt(b + eb0, zn)]);
  const cw = 0.06;
  let out = `<path d="${q(-ha, ha, -hb, hb)}" fill="${dirt}" stroke="${dirt}" stroke-width="1.6" stroke-linejoin="round"/>`;
  out += `<path d="${q(-ha - cw, -ha, -hb - cw, -hb)}${q(ha, ha + cw, hb, hb + cw)}" fill="${chalk}" stroke="${chalk}" stroke-width="0.9" stroke-linejoin="round"/>`;

  // Purple progress strip on the trail already run (from Today away from the viewer).
  if (zFar > zToday) {
    const zBot = Math.max(zn, zToday), at = trailX(zFar), bb = trailX(zBot);
    out += `<path d="${poly([pt(at - 0.09, zFar), pt(at + 0.09, zFar), pt(bb + 0.09, zBot), pt(bb - 0.09, zBot)])}" fill="${C.accent}" stroke="${C.accent}" stroke-width="0.3"/>`;
  }
  return out;
}
