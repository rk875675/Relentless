// Indoor track from above: six lanes run down the screen (lane 1 on the infield side, on the right),
// lane 3 is the runner's lane. One bend at the top, then the straight to the finish.
// Stands and banners fill the outer (left) side; the infield stays clear for the labels.
import { Curve, bendThenStraight, f } from './geom.mjs';
import { STOP_Y } from './markers.mjs';

export const LW = 15;                           // lane width (px)
const OUT = -(2.5 * LW + LW / 2);               // outer edge of lane 6
const IN = 2 * LW + LW / 2;                     // inner edge of lane 1
export const band = { left: -OUT + 52, right: IN + 6 };
export const curve = new Curve(bendThenStraight({ r: 150, startDeg: 62, y0: -40, xStraight: 142 }));

export const labels = {
  past: { side: 'R', tag: 'TUE · DAY 2', dot: '#60A5FA', title: ['From Fear to Fuel'], cls: 'past' },
  today: { side: 'R', tag: 'TODAY · DAY 3', tagCls: 'now', dot: '#F0E8D0', title: ['Remembering Your Why'], strong: true },
  tom: { side: 'R', tag: 'TOMORROW · 4 MIN', title: ['Building Your', 'Pre-Race Routine'] },
  fri: { side: 'R', tag: 'FRI · 2 MIN', title: ['Making Your', 'Routine Stick'] },
  meet: { side: 'R', tag: 'MEET · JAN 30', tagCls: 'gd', days: '24d', title: ['Northside', 'Indoor Invite'], strong: true },
};

const laneEdges = [0, 1, 2, 3, 4, 5, 6].map(i => IN - i * LW); // lane boundaries, inner to outer

export function draw(ctx) {
  const { zones } = ctx;
  const o = [];
  const Y0 = -70, Y1 = 650, ym = STOP_Y.meet, yt = STOP_Y.today;
  const B = (a, b, step = 3) => curve.band(Y0, Y1, a, b, step);

  // stands: eight rows of seating behind the boards, with aisles
  const ROW = 9, S0 = OUT - 17;
  o.push(`<path d="${B(S0 - 8 * ROW, S0)}" fill="#1D1E20" stroke="#303236"/>`);
  for (let i = 0; i < 8; i++) {
    const a = S0 - (i + 1) * ROW, b = S0 - i * ROW;
    o.push(`<path d="${B(a + 1, b - 1)}" fill="${i % 2 ? '#25262A' : '#2A2B30'}"/>`);
  }
  let aisles = '';
  for (let y = -50; y < 640; y += 46) { const [x1, y1] = curve.off(y, S0), [x2, y2] = curve.off(y, S0 - 8 * ROW); aisles += `M${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}`; }
  o.push(`<path d="${aisles}" stroke="#17181A" stroke-width="3"/>`);
  // railing + advertising boards, banners above them
  o.push(`<path d="${B(OUT - 5.5, OUT - 2)}" fill="#3A3B41"/>`);
  const tones = ['#33405C', '#5A5543', '#2B2C30', '#33405C', '#2B2C30', '#5A5543'];
  let k = 0;
  for (let y = Y0; y < Y1; y += 17) {
    o.push(`<path d="${curve.band(y, y + 13, OUT - 15, OUT - 7.5, 2)}" fill="${tones[k++ % tones.length]}" stroke="#44464D" stroke-width="0.8"/>`);
  }

  // track surface
  o.push(`<path d="${B(OUT - 2, IN + 3)}" fill="#0F1012"/>`);
  o.push(`<path data-road fill-road d="${B(OUT, IN)}" fill="#34343A"/>`);
  // lane 3 = the runner's lane
  o.push(`<path d="${B(-LW / 2, LW / 2)}" fill="#7059B8" fill-opacity="0.24"/>`);
  for (let i = 1; i < 6; i++) o.push(`<path d="${curve.path(Y0, Y1, laneEdges[i], 3)}" fill="none" stroke="#F0E8D0" stroke-opacity="0.4" stroke-width="1"/>`);
  o.push(`<path d="${curve.path(Y0, Y1, OUT + 0.6, 3)}" fill="none" stroke="#F0E8D0" stroke-opacity="0.6" stroke-width="1.2"/>`);
  o.push(`<path d="${curve.path(Y0, Y1, IN - 0.6, 3)}" fill="none" stroke="#F0E8D0" stroke-opacity="0.6" stroke-width="1.2"/>`);

  // inner rail: curb, rail line and posts
  o.push(`<path d="${B(IN, IN + 4)}" fill="#4A4A53"/>`);
  o.push(`<path d="${curve.path(Y0, Y1, IN + 4.6, 3)}" fill="none" stroke="#8A8A94" stroke-opacity="0.7" stroke-width="1"/>`);
  let posts = '';
  for (let y = Y0; y < Y1; y += 24) { const [x, yy] = curve.off(y, IN + 4.6); posts += `<circle cx="${f(x)}" cy="${f(yy)}" r="1.8" fill="#A9A9B4"/>`; }
  o.push(posts);

  // runner path in lane 3: bright behind today, dimmer ahead
  o.push(`<path d="${curve.path(Y0, yt, 0, 3)}" fill="none" stroke="#9B82D4" stroke-width="2" stroke-dasharray="9 6"/>`);
  o.push(`<path d="${curve.path(yt, ym, 0, 3)}" fill="none" stroke="#7059B8" stroke-opacity="0.6" stroke-width="2" stroke-dasharray="9 6"/>`);

  // lane numbers painted on the track between tomorrow and Friday
  for (let i = 1; i <= 6; i++) {
    const [x, y] = curve.off(240, (3 - i) * LW);
    o.push(`<text x="${f(x)}" y="${f(y + 3.8)}" text-anchor="middle" font-size="11" font-weight="700" fill="#F0E8D0" fill-opacity="${i === 3 ? 0.95 : 0.55}">${i}</text>`);
  }

  // finish line across all lanes (gold = the meet)
  o.push(`<path d="${curve.band(ym - 2, ym + 2, OUT, IN, 2)}" fill="#D4AF37"/>`);

  // lap counter on the stands side, just before the finish
  const [bx, by] = curve.off(ym - 30, OUT - 26);
  o.push(`<g class="sc" data-n="lap"><rect x="${f(bx - 22)}" y="${f(by - 16)}" width="44" height="32" rx="5" fill="#17181A" stroke="#6A6A74"/>
    <text x="${f(bx)}" y="${f(by - 5.5)}" text-anchor="middle" font-size="7.5" font-weight="700" letter-spacing="0.9" fill="#9a9a9a">LAPS</text>
    <text x="${f(bx)}" y="${f(by + 10.5)}" text-anchor="middle" font-size="16" font-weight="800" fill="#F0E8D0">16</text></g>`);
  zones.add(bx - 22, by - 16, bx + 22, by + 16, 0, 'lap');

  return o.join('\n    ');
}
