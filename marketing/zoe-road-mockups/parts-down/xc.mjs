// Cross country from above: a dirt trail winds over three ridges (contour hairlines and
// flat light/shadow faces), with course flags on stakes, team tents, hardwoods turning gold,
// a 2 MI marker and the finish chute near the bottom.
import { Curve, cosKnots, f, rng } from './geom.mjs';
import { STOP_Y } from './markers.mjs';

export const HALF = 11;
export const band = { left: HALF + 4, right: HALF + 4 };
export const curve = new Curve(cosKnots([
  [-60, 228], [30, 164], [106, 228], [182, 164], [294, 228], [362, 196], [700, 196],
]));

export const labels = {
  past: { side: 'R', tag: 'TUE · DAY 2', dot: '#60A5FA', title: ['From Fear to Fuel'], cls: 'past' },
  today: { side: 'L', tag: 'TODAY · DAY 3', tagCls: 'now', dot: '#F0E8D0', title: ['Remembering Your Why'], strong: true },
  tom: { side: 'R', tag: 'TOMORROW · 4 MIN', title: ['Building Your', 'Pre-Race Routine'] },
  fri: { side: 'L', tag: 'FRI · 2 MIN', title: ['Making Your', 'Routine Stick'] },
  meet: { side: 'R', tag: 'MEET · OCT 3', tagCls: 'gd', days: '24d', title: ['Lakeside Invitational'], strong: true },
};

// Hardwood from above: lumpy canopy, a darker edge on the shadow side.
const canopy = (cx, cy, r, gold, rnd) => {
  const base = gold ? '#7A6932' : '#222C26', hi = gold ? '#8E7B3B' : '#2B3830', sh = gold ? '#4A4020' : '#141916';
  let s = `<circle cx="${f(cx + 3)}" cy="${f(cy + 3.5)}" r="${f(r)}" fill="${sh}"/>`;
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + rnd() * 0.6; s += `<circle cx="${f(cx + Math.cos(a) * r * 0.5)}" cy="${f(cy + Math.sin(a) * r * 0.5)}" r="${f(r * 0.58)}" fill="${base}"/>`; }
  s += `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r * 0.62)}" fill="${base}"/><circle cx="${f(cx - r * 0.22)}" cy="${f(cy - r * 0.24)}" r="${f(r * 0.32)}" fill="${hi}"/>`;
  return s;
};

// Evergreen from above: a ragged star.
const pine = (cx, cy, r, rnd) => {
  let d = '';
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2, a2 = a + Math.PI / n;
    d += `${i ? 'L' : 'M'}${f(cx + Math.cos(a) * r * (0.9 + rnd() * 0.15))} ${f(cy + Math.sin(a) * r * (0.9 + rnd() * 0.15))}L${f(cx + Math.cos(a2) * r * 0.58)} ${f(cy + Math.sin(a2) * r * 0.58)}`;
  }
  return `<circle cx="${f(cx + 3)}" cy="${f(cy + 3.5)}" r="${f(r * 0.95)}" fill="#12171A"/><path d="${d}Z" fill="#1F2B27"/><circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r * 0.3)}" fill="#2B3C35"/>`;
};

// Team tent from above: ridge along the long axis, shadow on the ground.
const tent = (x, y, w, h, c) => `<rect x="${f(x + 2)}" y="${f(y + 3)}" width="${w}" height="${h}" rx="3" fill="#0F1210"/><rect x="${f(x)}" y="${f(y)}" width="${w}" height="${h}" rx="3" fill="${c}"/><path d="M${f(x + 3)} ${f(y + h / 2)}H${f(x + w - 3)}" stroke="#0F1210" stroke-opacity="0.45" stroke-width="1.2" stroke-linecap="round"/><path d="M${f(x + 1)} ${f(y + 1)}H${f(x + w - 1)}" stroke="#fff" stroke-opacity="0.12"/>`;

// Course flag on a stake, from above: a pennant streaming off the stake.
const flag = (x, y, c, dir) => `<path d="M${f(x)} ${f(y)}h${dir * 3}" stroke="#D8D2BE" stroke-width="1.4"/><path d="M${f(x)} ${f(y - 2.6)}l${dir * 11} 2.6l${-dir * 11} 2.6z" fill="${c}"/><circle cx="${f(x)}" cy="${f(y)}" r="1.8" fill="#D8D2BE"/>`;

function ridge(o, yc, ph, th) {
  const ys = x => yc + 4 * Math.sin(x / 41 + ph) + 2 * Math.sin(x / 17 + ph * 2);
  const line = k => { let c = ''; for (let x = -10; x <= 403; x += 6) c += `${c ? 'L' : 'M'}${f(x)} ${f(ys(x) + k)}`; return c; };
  const face = (dir, fill) => {
    let b = '';
    for (let x = 403; x >= -10; x -= 6) b += `L${f(x)} ${f(ys(x) + dir * th * (0.8 + 0.2 * Math.sin(x / 23 + ph)))}`;
    return `<path d="${line(0)}${b}Z" fill="${fill}"/>`;
  };
  o.push(face(-1, '#222923'));
  o.push(face(1, '#151915'));
  o.push(`<path d="${line(0)}" fill="none" stroke="#344036" stroke-width="1"/>`);
  for (const k of [-1.0, -0.5]) o.push(`<path d="${line(k * th)}" fill="none" stroke="#2A332C" stroke-width="0.8"/>`);
}

export function draw(ctx) {
  const { zones } = ctx, rnd = rng(23);
  const o = [];
  const grp = (name, bbox, body, { margin = 3, road = true } = {}) => {
    const why = zones.why(bbox, { margin, road });
    if (why) { ctx.skipped.push(`${name}(${why})`); return; }
    zones.add(...bbox, 0, name);
    o.push(`<g class="sc" data-n="${name}">${body}</g>`);
  };
  const ym = STOP_Y.meet, yt = STOP_Y.today;

  // ridges sit in the gaps between label rows
  ridge(o, 66, 0.4, 9);
  ridge(o, 141, 2.1, 8);
  ridge(o, 236, 4.0, 24);
  ridge(o, 329, 1.2, 9);

  // trail
  o.push(`<path data-road d="${curve.path(-60, 640, 0, 4)}" fill="none" stroke="#0F120F" stroke-width="${HALF * 2 + 4}" stroke-linejoin="round" stroke-linecap="round"/>`);
  o.push(`<path d="${curve.path(-60, 640, 0, 4)}" fill="none" stroke="#51493D" stroke-width="${HALF * 2}" stroke-linejoin="round" stroke-linecap="round"/>`);
  o.push(`<path d="${curve.path(-60, yt, 0, 3)}" fill="none" stroke="#9B82D4" stroke-width="2" stroke-dasharray="8 6"/>`);
  o.push(`<path d="${curve.path(yt, ym, 0, 3)}" fill="none" stroke="#7059B8" stroke-opacity="0.55" stroke-width="2" stroke-dasharray="8 6"/>`);

  // finish chute: ropes close in on the line, gold stripe across the trail
  const rope = (d0, d1) => { const [a, b] = curve.off(ym - 46, d0), [c, e] = curve.off(ym, d1); return `M${f(a)} ${f(b)}L${f(c)} ${f(e)}`; };
  o.push(`<path d="${rope(-30, -17)}${rope(30, 17)}" stroke="#F0E8D0" stroke-opacity="0.55" stroke-width="1" stroke-dasharray="2 3" fill="none"/>`);
  o.push(`<path d="${curve.band(ym - 2.5, ym + 2.5, -17, 17, 2)}" fill="#D4AF37"/>`);
  for (const d of [-19, 19]) { const [x, y] = curve.off(ym, d); o.push(`<circle cx="${f(x)}" cy="${f(y)}" r="2.6" fill="#2A2E2B" stroke="#F0E8D0" stroke-opacity="0.7"/>`); }

  // 2 MI marker (placed first so flags step around it)
  grp('2mi', [100, 214, 138, 238], `<rect x="100" y="214" width="38" height="24" rx="6" fill="#1F2321" stroke="#4A4F4A"/><text x="119" y="230.5" text-anchor="middle" font-size="11.5" font-weight="800" fill="#F2F2F7">2 MI</text>`);

  // course flags on stakes: on the side away from the labels near a stop, alternating in between
  const stopList = Object.entries(STOP_Y).map(([k, y]) => [y, labels[k].side === 'R' ? -1 : 1]);
  let side = 1, ci = 0;
  for (let y = 8; y < 345; y += 23) {
    const near = stopList.find(([sy]) => Math.abs(sy - y) < 42);
    side = near ? near[1] : -side;
    const [x, yy] = curve.off(y, side * (HALF + 8));
    const col = ci++ % 3 === 2 ? '#60A5FA' : '#F0E8D0';
    grp('flag-' + y, [Math.min(x, x + side * 12) - 2, yy - 5, Math.max(x, x + side * 12) + 2, yy + 5], flag(x, yy, col, side), { margin: 1, road: false });
  }

  // hardwoods turning gold + dark evergreens, outer sides only
  const trees = [
    [38, 24, 17, 1], [100, 44, 13, 0], [22, 108, 15, 0], [70, 152, 17, 1], [118, 112, 12, 0], [24, 200, 15, 1],
    [330, 26, 14, 0], [362, 70, 17, 1], [320, 120, 14, 0], [366, 152, 16, 0], [350, 206, 17, 1], [300, 214, 13, 0],
    [96, 232, 14, 1], [44, 262, 16, 0], [372, 250, 12, 1], [26, 316, 14, 1],
  ];
  trees.forEach(([x, y, r, gold], i) => grp('tree-' + i, [x - r - 2, y - r - 2, x + r + 5, y + r + 5], gold ? canopy(x, y, r, true, rnd) : (i % 2 ? pine(x, y, r, rnd) : canopy(x, y, r, false, rnd))));

  // team tents: right of the trail by Friday, left of the finish
  grp('tent-r1', [262, 270, 300, 298], tent(262, 270, 38, 28, '#3E4C66'));
  grp('tent-r2', [306, 276, 344, 304], tent(306, 276, 38, 28, '#716C5B'));
  grp('tent-r3', [276, 308, 314, 336], tent(276, 308, 38, 28, '#474B55'));
  grp('tent-l1', [20, 352, 58, 380], tent(20, 352, 38, 28, '#3E4C66'));
  grp('tent-l2', [66, 344, 104, 372], tent(66, 344, 38, 28, '#716C5B'));
  grp('tent-l3', [112, 360, 150, 388], tent(112, 360, 38, 28, '#474B55'));
  // woods behind the tents
  [[366, 292, 15], [372, 332, 14], [358, 368, 16], [14, 330, 14], [12, 372, 15], [150, 336, 12], [160, 378, 13]].forEach(([x, y, r], i) => grp('wood-' + i, [x - r - 2, y - r - 2, x + r + 5, y + r + 5], i % 3 === 1 ? canopy(x, y, r, true, rnd) : pine(x, y, r, rnd)));

  return `<rect x="-5" y="-5" width="403" height="600" fill="#1B201D"/>\n    ` + o.join('\n    ');
}
