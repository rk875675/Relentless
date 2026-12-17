// Cross country · rolling dusk-park hills:
// rich deep pine-emerald depth bands, subtle perspective-converging turf mow stripes,
// and crisp sunlit rim hairlines along each crest. Painter's order, far to near.

const g = (z, c, s) => Math.exp(-(((z - c) / s) ** 2));

const laneKnots = [[0, 1.0], [9.7, 0.0], [16.5, -1.9], [23.5, 0.4], [29.5, 2.4], [41.0, 0.8], [54.0, -0.5], [80, -0.5], [160, 0]];
function laneX(z) {
  for (let i = 0; i < laneKnots.length - 1; i++) {
    const [z0, x0] = laneKnots[i], [z1, x1] = laneKnots[i + 1];
    if (z >= z0 && z <= z1) { const u = (z - z0) / (z1 - z0); return x0 + (x1 - x0) * (1 - Math.cos(Math.PI * u)) / 2; }
  }
  return 0;
}

// Lateral roll of the ridgelines: zero along the trail so the pins stay put.
function crestRoll(x, z) {
  const dx = x - laneX(z);
  let u = Math.abs(dx) / 12;
  if (u > 1) u = 1;
  const fade = u * u * (3 - 2 * u);
  const wave = 0.28 * Math.sin(x * 0.173 + 0.7) + 0.18 * Math.sin(x * 0.091 + 1.9) + 0.16 * Math.sin(x * 0.277 - 0.4);
  const sag = 1.1 * (1 - Math.exp(-(dx * dx) / 95));
  const env = g(z, 20, 8.5) + g(z, 54, 14) + 0.85 * g(z, 108, 22);
  return (sag + fade * wave) * env;
}

// Ground height in meters at lateral x (m, + right) and depth z (m ahead of the camera).
export function ground(x, z) {
  return 1.35 * g(z, 19, 5.5) + 2.85 * g(z, 54, 11.5) + 5.9 * g(z, 108, 20) + 0.26 * Math.sin(x / 9 + z / 13) + 0.008 * x * (z / 20) + crestRoll(x, z);
}

// Dusk field: smooth hill tones, no mow grid. Mist only on the far ridge.
const BANDS = [
  [24, ['#17281F', '#1C3026', '#1C3026']],
  [65, ['#1A2C24', '#203228', '#203228']],
  [Infinity, ['#1C2A26', '#22302A', '#22302A']],
];
const slope = z => (ground(0, z + 0.6) - ground(0, z - 0.6)) / 1.2;

export function toneAt(z, stripe = 0) {
  const [, t] = BANDS.find(([lim]) => z < lim);
  const lit = slope(z) > 0.04 ? 1 : 0;
  return t[lit + (stripe ? 1 : 0)];
}

// One slab at depth z (next nearer row is zn). Returns SVG.
// ctx: { pt(x,z,lift?)->[sx,sy,depth], F, camZ, done, u: util }
export function slab(ctx, z, zn) {
  const { pt, F, camZ, done, u } = ctx;
  const { poly, SW, SH, r1 } = u;
  const d = z - camZ, span = 245 * d / F + 6;
  const row = [];
  for (let k = 0; k <= 24; k++) { const x = -span + 2 * span * k / 24; row.push(pt(x, z)); }
  const col = toneAt(z, 0);
  let out = '';

  // Emit subtle golden-hour dusk sky backdrop once at the very back row (z === 140).
  if (z >= 139.5) {
    const id = `xcsky-${done ? 'd' : 'h'}`;
    out += `<defs>
      <linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1A1A1B"/><stop offset="0.55" stop-color="#1D272D"/><stop offset="1" stop-color="#253538"/></linearGradient>
      <radialGradient id="${id}-glow" cx="0.22" cy="0.35" r="0.55"><stop offset="0" stop-color="#D4AF37" stop-opacity="0.06"/><stop offset="1" stop-color="#D4AF37" stop-opacity="0"/></radialGradient>
    </defs>`;
    out += `<rect width="393" height="150" fill="url(#${id})"/><rect width="393" height="150" fill="url(#${id}-glow)"/>`;
  }

  out += `<path d="${poly(row.concat([[SW + 20, SH + 20], [-20, SH + 20]]))}" fill="${col}"/>`;

  // Soft sunlit rim line along each hill crest for clean 3D separation.
  if (slope(z) <= 0 && slope(zn) > 0) {
    const rim = z > 70 ? '#33423F' : '#33483C';
    out += `<path d="M${row.map(([x, y]) => r1(x) + ' ' + r1(y)).join('L')}" fill="none" stroke="${rim}" stroke-width="1"/>`;
  }
  return out;
}
