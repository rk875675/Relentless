// Marathon, seen from above: a two-lane road with the painted blue line winds down past a park,
// over a stone bridge, and ends in downtown where the race finishes.
// Flat shapes only; colour limited to the road's blue line, water cups, the gold finish, and the purple runner path.
import { Curve, cosKnots, f, rng, clamp } from './geom.mjs';
import { STOP_Y } from './markers.mjs';

export const ROAD_HALF = 20;
export const band = { left: ROAD_HALF + 3, right: ROAD_HALF + 3 };
export const curve = new Curve(cosKnots([
  [-60, 230], [30, 178], [106, 230], [182, 178], [294, 230], [362, 204], [700, 204],
]));

export const labels = {
  past: { side: 'R', tag: 'TUE · DAY 2', dot: '#60A5FA', title: ['From Fear to Fuel'], cls: 'past' },
  today: { side: 'L', tag: 'TODAY · DAY 3', tagCls: 'now', dot: '#F0E8D0', title: ['Remembering Your Why'], strong: true },
  tom: { side: 'R', tag: 'TOMORROW · 4 MIN', title: ['Building Your', 'Pre-Race Routine'] },
  fri: { side: 'L', tag: 'FRI · 2 MIN', title: ['Making Your', 'Routine Stick'] },
  meet: { side: 'L', tag: 'RACE · JAN 31', tagCls: 'gd', days: '25d', title: ['Riverfront Marathon'], strong: true },
};

const RIVER = [216, 254];
const BRIDGE = [211, 259];

// Bare winter tree from above: uneven limbs with forks, a faint canopy shadow.
function bareTree(cx, cy, r, rnd) {
  let d = '';
  const n = 4 + Math.floor(rnd() * 2);
  let a = rnd() * 6.28;
  for (let i = 0; i < n; i++) {
    a += (6.28 / n) * (0.6 + rnd() * 0.8);
    const len = r * (0.45 + rnd() * 0.6), bx = cx + Math.cos(a) * len, by = cy + Math.sin(a) * len;
    d += `M${f(cx)} ${f(cy)}L${f(bx)} ${f(by)}`;
    for (const t of [0.5, 0.8]) {
      if (t > 0.6 && rnd() < 0.4) continue;
      const px = cx + Math.cos(a) * len * t, py = cy + Math.sin(a) * len * t, s = rnd() < 0.5 ? -1 : 1, a2 = a + s * (0.45 + rnd() * 0.5), l2 = len * (0.3 + rnd() * 0.25);
      d += `M${f(px)} ${f(py)}L${f(px + Math.cos(a2) * l2)} ${f(py + Math.sin(a2) * l2)}`;
    }
  }
  return `<ellipse cx="${f(cx + 3)}" cy="${f(cy + 4)}" rx="${f(r * 0.95)}" ry="${f(r * 0.8)}" fill="#121314"/><path d="${d}" fill="none" stroke="#6F717C" stroke-width="1.3" stroke-linecap="round"/><circle cx="${f(cx)}" cy="${f(cy)}" r="2" fill="#4A4C55"/>`;
}

// Park lamp on a short arm off the kerb (dir: +1 = right of the road, -1 = left).
const lamp = (x, y, dir) => `<path d="M${f(x - dir * 11)} ${f(y)}H${f(x)}" stroke="#6A6C77" stroke-width="1.2"/><circle cx="${f(x)}" cy="${f(y)}" r="7" fill="none" stroke="#F0E8D0" stroke-opacity="0.3"/><circle cx="${f(x)}" cy="${f(y)}" r="2.8" fill="#F0E8D0"/>`;

function milePlaque(x, y, stemTo) {
  return `<rect x="${f(x)}" y="${f(y)}" width="44" height="26" rx="6" fill="#1F2124" stroke="#4A4D56"/>
    <text x="${f(x + 22)}" y="${f(y + 10.5)}" text-anchor="middle" font-size="7.5" font-weight="700" letter-spacing="0.8" fill="#9a9a9a">MILE</text>
    <text x="${f(x + 22)}" y="${f(y + 22)}" text-anchor="middle" font-size="12.5" font-weight="800" fill="#F2F2F7">26</text>`;
}

function waterStation(x, y) {
  let s = `<rect x="${x}" y="${y}" width="42" height="52" rx="4" fill="#202226" stroke="#464955" stroke-dasharray="3 3"/>`;
  for (const tx of [x + 9, x + 26]) {
    s += `<rect x="${tx}" y="${y + 7}" width="8" height="38" rx="2" fill="#343740" stroke="#4A4D58" stroke-width="0.8"/>`;
    for (let i = 0; i < 6; i++) s += `<rect x="${tx + 2.6}" y="${y + 10 + i * 5.8}" width="2.8" height="2.8" rx="0.8" fill="#60A5FA"/>`;
  }
  s += `<rect x="${x + 48}" y="${y + 18}" width="18" height="18" rx="5" fill="#1F2124" stroke="#4A4D56"/>
    <path d="M${x + 57} ${y + 22.5}c2.7 3.4 3.8 4.9 3.8 6.5a3.8 3.8 0 0 1-7.6 0c0-1.6 1.1-3.1 3.8-6.5z" fill="#60A5FA"/>`;
  return s;
}

function building(x, y, w, h, rnd) {
  let s = `<rect x="${f(x)}" y="${f(y)}" width="${w}" height="${h}" rx="3" fill="#25272C" stroke="#343841"/>
    <rect x="${f(x + 4)}" y="${f(y + 4)}" width="${w - 8}" height="${h - 8}" rx="2" fill="#2B2E34"/>`;
  const n = 1 + Math.floor(rnd() * 2);
  for (let i = 0; i < n; i++) {
    const bw = 6 + rnd() * 7, bh = 5 + rnd() * 6;
    s += `<rect x="${f(x + 8 + rnd() * (w - 26))}" y="${f(y + 8 + rnd() * (h - 24))}" width="${f(bw)}" height="${f(bh)}" rx="1.2" fill="#363A42"/>`;
  }
  return s;
}

export function draw(ctx) {
  const { zones } = ctx, rnd = rng(11);
  const o = [];
  const grp = (name, bbox, body, margin = 3, road = true) => {
    const why = zones.why(bbox, { margin, road });
    if (why) { ctx.skipped.push(`${name}(${why})`); return; }
    zones.add(...bbox, 0, name);
    o.push(`<g class="sc" data-n="${name}">${body}</g>`);
  };

  // park lawns on the left
  o.push(`<ellipse cx="36" cy="18" rx="128" ry="54" fill="#1E2220"/>`);
  o.push(`<ellipse cx="30" cy="180" rx="118" ry="34" fill="#1E2220"/>`);
  // river + embankments
  const wave = (x, a, p) => a * Math.sin(x / 31 + p);
  let top = '', bot = '';
  for (let x = -10; x <= 403; x += 8) top += `${top ? 'L' : 'M'}${f(x)} ${f(RIVER[0] + wave(x, 2.4, 0))}`;
  for (let x = 403; x >= -10; x -= 8) bot += `${bot ? 'L' : 'M'}${f(x)} ${f(RIVER[1] + wave(x, 2.4, 2))}`;
  o.push(`<path d="${top}L${bot.slice(1)}Z" fill="#141B28"/>`);
  o.push(`<path d="${top}" fill="none" stroke="#3D4658" stroke-width="2.4"/><path d="${bot}" fill="none" stroke="#3D4658" stroke-width="2.4"/>`);
  let waves = '';
  [[18, 228], [70, 242], [128, 230], [262, 241], [330, 229], [358, 243], [34, 244], [300, 232]].forEach(([x, y]) => { waves += `M${x} ${y}q5-2 10 0t10 0`; });
  o.push(`<path d="${waves}" fill="none" stroke="#60A5FA" stroke-opacity="0.3" stroke-width="1" stroke-linecap="round"/>`);

  // road
  o.push(`<path data-road d="${curve.path(-60, 640, 0, 4)}" fill="none" stroke="#0E1118" stroke-width="${ROAD_HALF * 2 + 4}" stroke-linejoin="round"/>`);
  o.push(`<path d="${curve.path(-60, 640, 0, 4)}" fill="none" stroke="#2C313C" stroke-width="${ROAD_HALF * 2}" stroke-linejoin="round"/>`);
  for (const d of [-ROAD_HALF + 3, ROAD_HALF - 3]) o.push(`<path d="${curve.path(-60, 640, d, 4)}" fill="none" stroke="#5C667A" stroke-opacity="0.7" stroke-width="1"/>`);

  // stone bridge: deck, parapets, end blocks, shadow on the water
  o.push(`<path d="${curve.band(BRIDGE[0] + 3, BRIDGE[1] + 4, -21, 25, 2)}" fill="#0B1019" fill-opacity="0.8"/>`);
  o.push(`<path d="${curve.band(BRIDGE[0], BRIDGE[1], -24, 24, 2)}" fill="#323845"/>`);
  o.push(`<path d="${curve.band(BRIDGE[0], BRIDGE[1], -24, -20, 2)}${curve.band(BRIDGE[0], BRIDGE[1], 20, 24, 2)}" fill="#6B7587"/>`);
  o.push(`<path d="${curve.band(BRIDGE[0] - 3, BRIDGE[0] + 2, -26, -17, 2)}${curve.band(BRIDGE[0] - 3, BRIDGE[0] + 2, 17, 26, 2)}${curve.band(BRIDGE[1] - 2, BRIDGE[1] + 3, -26, -17, 2)}${curve.band(BRIDGE[1] - 2, BRIDGE[1] + 3, 17, 26, 2)}" fill="#7D8798"/>`);
  let ticks = '';
  for (let y = BRIDGE[0] + 5; y < BRIDGE[1] - 2; y += 6) for (const d of [-22, 22]) { const [x1, y1] = curve.off(y, d - 2), [x2, y2] = curve.off(y, d + 2); ticks += `M${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}`; }
  o.push(`<path d="${ticks}" stroke="#4B5465" stroke-width="0.8"/>`);

  // finish chute fences
  const ym = STOP_Y.meet;
  for (const d of [-27, 27]) o.push(`<path d="${curve.path(ym - 38, ym, d, 3)}" fill="none" stroke="#F0E8D0" stroke-opacity="0.5" stroke-width="1" stroke-dasharray="2 3"/>`);

  // markings: the blue line cuts the inside of each bend; centre dashes carry the runner path
  let blue = '';
  for (let y = -60; y <= 640; y += 3) { const d = clamp(curve.k(y) * 230, -9, 9), [x, yy] = curve.off(y, d); blue += `${blue ? 'L' : 'M'}${f(x)} ${f(yy)}`; }
  o.push(`<path d="${blue}" fill="none" stroke="#60A5FA" stroke-opacity="0.85" stroke-width="2" stroke-linejoin="round"/>`);
  o.push(`<path d="${curve.path(-60, STOP_Y.today, 0, 3)}" fill="none" stroke="#7059B8" stroke-width="2" stroke-dasharray="9 7"/>`);
  o.push(`<path d="${curve.path(STOP_Y.today, ym, 0, 3)}" fill="none" stroke="#6C768C" stroke-opacity="0.8" stroke-width="2" stroke-dasharray="9 7"/>`);
  o.push(`<path d="${curve.band(ym - 2.5, ym + 2.5, -21, 21, 2)}" fill="#D4AF37"/>`);
  for (const d of [-27, 27]) { const [x, y] = curve.off(ym - 2, d); o.push(`<circle cx="${f(x)}" cy="${f(y)}" r="3.4" fill="#2A2D34" stroke="#F0E8D0" stroke-opacity="0.7"/>`); }

  // lamps stand just outside the kerb
  const lampAt = (name, y, dir) => { const [x, yy] = curve.off(y, dir * (ROAD_HALF + 9)); grp(name, [x - 8, yy - 8, x + 8, yy + 8], lamp(x, yy, dir), 1, false); };
  // park (left)
  grp('tree-a', [8, 6, 46, 44], bareTree(27, 25, 18, rnd));
  grp('tree-b', [70, 34, 106, 70], bareTree(88, 52, 17, rnd));
  grp('tree-c', [8, 150, 46, 190], bareTree(27, 170, 18, rnd));
  grp('tree-d', [64, 168, 100, 204], bareTree(82, 186, 16, rnd));
  grp('tree-g', [96, 100, 128, 132], bareTree(112, 116, 14, rnd));
  lampAt('lamp-a', 52, -1);
  lampAt('lamp-b', 140, -1);
  lampAt('lamp-c', 196, -1);
  // right side
  grp('mile', [272, 60, 316, 86], milePlaque(272, 60));
  o.push(`<path d="M272 73H${f(curve.x(73) + ROAD_HALF * Math.hypot(1, curve.m(73)) + 3)}" stroke="#4A4D56" stroke-width="1"/>`);
  grp('tree-e', [330, 98, 368, 136], bareTree(349, 117, 17, rnd));
  grp('tree-f', [354, 20, 384, 52], bareTree(369, 36, 13, rnd));
  grp('tree-h', [358, 160, 386, 192], bareTree(373, 176, 12, rnd));
  grp('tree-i', [350, 270, 384, 306], bareTree(367, 288, 14, rnd));
  grp('tree-j', [10, 246, 50, 286], bareTree(30, 266, 17, rnd));
  grp('tree-k', [52, 296, 86, 330], bareTree(69, 313, 15, rnd));
  lampAt('lamp-d', 140, 1);
  lampAt('lamp-e', 54, 1);
  grp('water', [268, 266, 336, 322], waterStation(268, 268));
  // downtown: right of the finish, then continuing under the card
  const blocks = [[262, 330, 46, 34], [314, 330, 36, 28], [356, 330, 30, 34], [254, 370, 42, 30], [302, 366, 46, 34], [354, 370, 34, 30]];
  blocks.forEach(([x, y, w, h], i) => grp('block-' + i, [x, y, x + w, y + h], building(x, y, w, h, rnd), 1));

  return o.join('\n    ');
}
