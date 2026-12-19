// Track travel model. Same camera and art as Variant A (parts-flip/scenes-a.mjs `track`), split into
//   static art:  infield, apron, stands (with their stair aisles), roof banners, the track surface with its lane lines and curb rail
//   moving art:  cross-track marks (exchange ticks, breakline), painted lane numbers, curb posts, stand-rail lamps, the lap counter,
//                the purple "travelled" highlight of lane 3, and the finish line (own layer, only with a meet).
// The camera is fixed; the travel animation slides the moving art along lane 3 using the same day -> row mapping as the marathon.
import * as u from '../parts/util.mjs';
import * as Env from './track-env.mjs';
import { banner } from './banner.mjs';
import { ROWS, rowY, MAP, makeRail, retime, STRETCH, r1 as rr } from './common.mjs';
import { minify, svgDoc, lint, sprite } from './svg-min.mjs';

const { TOP, r1, poly, clamp, C } = u;
void TOP;

function trackGeo() {
  const lw = 1.22, N = 6, R0 = 17.5, A = 0.75, S = 80;
  const SA = A * R0;
  function P(s, e) {
    if (s <= SA) { const th = s / R0, r = R0 + e; return [-R0 + r * Math.cos(th), r * Math.sin(th)]; }
    const r = R0 + e, bx = -R0 + r * Math.cos(A), bz = r * Math.sin(A), t = s - SA;
    return [bx - Math.sin(A) * t, bz + Math.cos(A) * t];
  }
  const camS = -3, camE = 3.4 * lw, camH = 10.3, yaw = 0.45;
  const [cx0, cz0] = P(camS, camE);
  const th0 = camS / R0 + yaw;
  const fx = -Math.sin(th0), fz = Math.cos(th0);
  const F = 330, HY = -22;
  const proj = (x, z, h = 0) => {
    const dx = x - cx0, dz = z - cz0, d = dx * fx + dz * fz, lat = dx * fz - dz * fx;
    return [196 + F * lat / d, HY + F * (camH - h) / d, d];
  };
  const at = (s, e, h = 0) => proj(...P(s, e), h);
  return { lw, N, SA, S, camS, F, at };
}

export function build() {
  const { lw, N, SA, S, camS, F, at } = trackGeo();
  const S0 = camS + 3, S1 = SA + S, sEnd = camS + 58;
  const samples = []; for (let s = S0; s <= S1; s += (s < 30 ? 0.5 : 1.2)) samples.push(s);
  const visible = (s, e0, e1, h0 = 0, h1 = 0) => at(s, e0, h0)[2] > 2 && at(s, e1, h1)[2] > 2;
  const strip = (e0, e1, s0 = S0, s1 = S1) => {
    const ss = samples.filter(s => s >= s0 && s <= s1 && visible(s, e0, e1));
    return poly(ss.map(s => at(s, e0)).concat(ss.map(s => at(s, e1)).reverse()));
  };
  const stripH = (e0, h0, e1, h1, s0 = S0, s1 = S1) => {
    const ss = samples.filter(s => s >= s0 && s <= s1 && visible(s, e0, e1, h0, h1));
    return poly(ss.map(s => at(s, e0, h0)).concat(ss.map(s => at(s, e1, h1)).reverse()));
  };
  const eL = 2.5 * lw;                                   // lane 3 centre
  const sAtY = y => { let a = S0 - 2, b = S1; for (let i = 0; i < 60; i++) { const m = (a + b) / 2; if (at(m, eL)[1] > y) a = m; else b = m; } return (a + b) / 2; };
  const ctx = { at, SA, strip, stripH, lw, N, camS, sFin: 0, sEnd, S0, S1, F, done: false, u };

  /* ---------------- static art ---------------- */
  const id = 'tsurf-h';
  const surface = [];
  surface.push(`<defs><linearGradient id="${id}-red" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#442124"/><stop offset="0.45" stop-color="#5C2E30"/><stop offset="1" stop-color="#4E2628"/></linearGradient></defs>`);
  surface.push(`<path d="${strip(0, N * lw)}" fill="url(#${id}-red)"/>`);
  surface.push(`<path d="${strip(2 * lw, 3 * lw)}" fill="${C.accent}" fill-opacity="0.13"/>`);      // her lane, quiet tint (the strong highlight travels)
  let lines = '';
  for (let k = 1; k < N; k++) lines += strip(k * lw - 0.028, k * lw + 0.028);
  surface.push(`<path d="${lines}" fill="${C.cream}" fill-opacity="0.56"/>`);
  surface.push(`<path d="${strip(N * lw - 0.045, N * lw + 0.045)}" fill="${C.cream}" fill-opacity="0.68"/>`);
  surface.push(`<path d="${stripH(-0.12, 0.0, -0.12, 0.13)}" fill="#31353E"/>`);
  surface.push(`<path d="${stripH(-0.12, 0.13, 0.03, 0.13)}" fill="#9BA2B2"/>`);
  surface.push(`<path d="${strip(0.0, 0.05)}" fill="#181214" fill-opacity="0.45"/>`);
  // (the roof banners are moving props now, see below)
  const bgSvg = svgDoc(minify([Env.under(ctx), surface.join('\n')].join('\n')));
  lint('track bg', bgSvg);

  /* ---------------- geometry ---------------- */
  const rowS = Array.from({ length: ROWS.n }, (_, i) => sAtY(rowY(i)));
  // The seating plane (through the middle of every tread) is sampled by the rails k = 8 (first tier), 44 (middle tier) and 80
  // (the concourse); k = 100 is the top rail of the stands (balustrade). Anything at 8 <= k <= 80 sits on the seats, k = 100 on the rail.
  const SR = Env.standRails(N * lw + 2.2);
  const kLap = -3.4, kCurb = -0.06 / lw, kStands = 100;
  const KS = [kLap, kCurb, 0, 1, 2, 3, 4, 5, 6, 8, 44, 80, kStands].map(k => rr(k * 1000) / 1000);
  const eOf = k => (SR[k] ? SR[k][0] : k * lw);
  const hOf = k => (SR[k] ? SR[k][1] : 0);
  const rails = KS.map(k => makeRail(k, y => { const s = rowS[Math.round((y - ROWS.y0) / ROWS.step)]; return at(s, eOf(k), hOf(k)); }));
  const centerK = 2.5;
  rails.push(makeRail(centerK, y => { const s = rowS[Math.round((y - ROWS.y0) / ROWS.step)]; return at(s, eL); }));
  rails.sort((a, b) => a.k - b.k);
  const scale = rowS.map(s => rr(F / at(s, eL)[2] * 1000) / 1000);
  const rowOfS = s => at(s, eL)[1];
  const scaleAtRow = y => scale[clamp(Math.round((y - ROWS.y0) / ROWS.step), 0, ROWS.n - 1)];

  /* ---------------- sprites + props ---------------- */
  const sprites = [];
  const addSprite = (inner, bbox, pad, core) => { sprites.push(sprite(inner, bbox, pad, core)); return sprites.length - 1; };
  const props = [];

  // painted lane numbers, one row of six, foreshortened like the original (period 7 days)
  {
    const sN = camS + 12.2, rowN = rowOfS(sN);
    for (let k = 0; k < N; k++) {
      const [, , d] = at(sN, k * lw + lw / 2);
      const fs = clamp(F * 0.85 / d, 6, 20), her = k === 2;
      props.push({
        row: rr(rowN), k: k + 0.5, ref: scaleAtRow(rowN), period: 7, shift: 0, endsAtMeet: true,
        texts: [{ s: String(k + 1), x: 0, y: 0, size: r1(fs), weight: 800, color: her ? '#C4B1F0' : C.cream, alpha: her ? 0.85 : 0.62, flat: 0.58 }],
      });
    }
  }
  // inner curb posts (short rail posts), period 1 day
  {
    const sP = camS + 26, rowP = rowOfS(sP);
    const [x0, y0] = at(sP, -0.06, 0), [x1, y1] = at(sP, -0.06, 0.22);
    const hh = y0 - y1, dx = x1 - x0;
    const spr = addSprite(`<ellipse cx="0.4" cy="0.2" rx="1.8" ry="0.55" fill="#07090C" fill-opacity="0.32"/><path d="M0 0L${r1(dx)} ${r1(-hh)}" stroke="#B6BECE" stroke-opacity="0.62" stroke-width="1.1" stroke-linecap="round" fill="none"/><circle cx="${r1(dx)}" cy="${r1(-hh)}" r="0.75" fill="#E4E9F2" fill-opacity="0.5"/>`, [Math.min(-1.8, dx), -hh - 1, Math.max(2.2, dx), 0.8], 1, [Math.min(0, dx) - 0.6, -hh - 1, Math.max(0, dx) + 0.6, 0]);
    props.push({ sprite: spr, row: rr(rowP), k: rr(kCurb * 1000) / 1000, ref: scaleAtRow(rowP), period: 1, endsAtMeet: true });
  }
  // lap counter on the infield with its bell (period 16 days)
  {
    const sL = sEnd - 6.5, eLp = -1.7;
    const [, , d] = at(sL, eLp, 0), k = F / d, rowL = rowOfS(sL);
    const top = -2.6 * k, bot = -1.15 * k, w = 2.3 * k;
    const bx = 2.2, by = bot + (0 - bot) * 0.35;
    const inner = [
      `<ellipse cx="0" cy="0" rx="1.8" ry="0.54" fill="#0F1A15" fill-opacity="0.3"/>`,
      `<rect x="-0.6" y="${r1(bot)}" width="1.2" height="${r1(-bot)}" fill="#6A7080"/>`,
      `<rect x="${r1(-w / 2)}" y="${r1(top)}" width="${r1(w)}" height="${r1(bot - top)}" rx="1.2" fill="#121316" stroke="#4A4F5A" stroke-width="0.8"/>`,
      `<rect x="-0.4" y="${r1(top + 1)}" width="0.8" height="${r1(bot - top - 2)}" fill="#2A2C32"/>`,
      `<path d="M${r1(bx - 0.4)} ${r1(by - 1)}h0.8v1h-0.8Z" fill="#6A7080"/><path d="M${r1(bx - 2.2)} ${r1(by + 3.2)}C${r1(bx - 2)} ${r1(by)} ${r1(bx - 1.4)} ${r1(by - 0.2)} ${r1(bx)} ${r1(by - 0.2)}S${r1(bx + 2)} ${r1(by)} ${r1(bx + 2.2)} ${r1(by + 3.2)}Z" fill="${C.goldLight}"/>`,
    ].join('');
    const spr = addSprite(inner, [-w / 2, top, bx + 2.2, by + 3.2], 1.5);
    props.push({
      sprite: spr, row: rr(rowL), k: rr(kLap * 1000) / 1000, ref: scaleAtRow(rowL), period: 16,
      texts: [{ s: '16', x: 0, y: r1((top + bot) / 2 + 0.4), size: r1((bot - top) * 0.78), weight: 800, spacing: 1.2, color: C.cream }],
    });
  }

  /* ---------------- the stands: aisles (marks), seated groups and the rail lamps (props) ----------------
     Everything on the stands is authored in q (the stretched day axis) and handed over in prototype days (x STRETCH; `retime`
     divides them again). Props keep their phase relative to today (today is a whole day), marks are absolute; to keep a group
     from ever sitting on an aisle every stand prop uses a whole-day period and the aisles repeat every 2 days. Props anchor
     at the centre-line row of q = 0 (row 162, a knot of the day map) so their phase is exactly today + shift. */
  const pd = q => q * STRETCH;
  const ROW_Q0 = MAP.y[6];
  const STAND_REF = 11.6;                          // dm sprites on the seats are ~14% smaller than on lane 3 (the stands are farther from the camera)
  const tierK = t => Env.kOfTier(t);
  const SKIN = ['#B58C72', '#8C6851', '#CDA88D', '#6F5240'], HAIR = ['#1B1714', '#3B2A20', '#5B4A38', '#8C8470'];
  const BODY = ['#2C3345', '#394159', '#454B57', '#564E42', '#2F3E50', '#4A404A'];
  const JACKET = { blue: '#3F73B0', gold: '#A98B2E', cream: '#B8B199' };
  // one seated spectator: head and shoulders over the seat-back, base at (x, y) in dm
  const person = (x, y, body, skin, hair) => {
    const w = 2.15;
    return `<path d="M${r1(x - w)} ${r1(y)}C${r1(x - w)} ${r1(y - 4.4)} ${r1(x - 1.3)} ${r1(y - 6.3)} ${r1(x)} ${r1(y - 6.3)}S${r1(x + w)} ${r1(y - 4.4)} ${r1(x + w)} ${r1(y)}Z" fill="${body}"/>`
      + `<rect x="${r1(x - 0.5)}" y="${r1(y - 7.3)}" width="1" height="1.4" fill="${skin}"/>`
      + `<circle cx="${r1(x)}" cy="${r1(y - 8.4)}" r="1.2" fill="${skin}"/>`
      + `<path d="M${r1(x - 1.25)} ${r1(y - 8.5)}A1.25 1.25 0 0 1 ${r1(x + 1.25)} ${r1(y - 8.5)}Z" fill="${hair}"/>`
      + `<path d="M${r1(x - w)} ${r1(y - 0.9)}H${r1(x + w)}V${r1(y)}H${r1(x - w)}Z" fill="#090B0F" fill-opacity="0.38"/>`;
  };
  // a small group: [dx, dy, body, skin, hair]; the base of the seat row is the sprite's origin
  const group = people => {
    let inner = '', x0 = 1e9, x1 = -1e9;
    for (const [dx, dy, body, si, hi] of people) { inner += person(dx, dy, body, SKIN[si], HAIR[hi]); x0 = Math.min(x0, dx - 2.2); x1 = Math.max(x1, dx + 2.2); }
    return addSprite(inner, [x0, -10, x1, 0.5], 1, [x0, -9.7, x1, 0]);
  };
  const g = {
    a1: group([[-5.4, 0, BODY[0], 0, 0], [0, 0.3, JACKET.blue, 2, 1], [5.2, 0, BODY[2], 1, 0]]),
    a2: group([[-2.7, 0, JACKET.cream, 3, 2], [2.8, 0.3, BODY[1], 0, 1]]),
    b1: group([[-5, 0.2, BODY[3], 2, 1], [0.2, 0, BODY[4], 1, 0], [5.3, 0.3, JACKET.gold, 0, 3]]),
    b2: group([[-2.6, 0, BODY[5], 0, 1], [2.7, 0.2, BODY[0], 3, 0]]),
    c1: group([[-2.8, 0, JACKET.gold, 1, 0], [2.7, 0.2, BODY[2], 2, 2]]),
    c2: group([[-5.3, 0.2, BODY[1], 3, 0], [0, 0, JACKET.blue, 0, 1], [5.4, 0.1, BODY[4], 2, 3]]),
    d1: group([[0, 0, JACKET.cream, 2, 3]]),
    d2: group([[-2.6, 0.2, BODY[2], 1, 1], [2.7, 0, BODY[3], 0, 2]]),
    d3: group([[0, 0.1, JACKET.blue, 3, 0]]),
    d4: group([[-5, 0, BODY[0], 2, 1], [0.1, 0.2, JACKET.gold, 1, 0], [5.2, 0, BODY[5], 3, 3]]),
  };
  // the rail light: a small warm fixture sitting on the guard rail along the dasher wall (no post), its glow on the rail
  const lamp = addSprite(
    `<circle cx="0" cy="-2.4" r="9" fill="${C.goldLight}" fill-opacity="0.045"/><circle cx="0" cy="-2.4" r="5.2" fill="${C.goldLight}" fill-opacity="0.09"/><circle cx="0" cy="-2.4" r="2.8" fill="${C.goldLight}" fill-opacity="0.16"/>`
    + `<rect x="-1.1" y="-1.2" width="2.2" height="1.2" rx="0.3" fill="#4A5366"/><rect x="-1.5" y="-3.6" width="3" height="2.4" rx="1" fill="${C.goldLight}" fill-opacity="0.95"/><rect x="-0.8" y="-3.2" width="1.6" height="1.2" rx="0.5" fill="#FFF3C4"/>`,
    [-9, -11.4, 9, 6.6], 1, [-1.6, -3.7, 1.6, 0]);
  const STAND = (sprite, line, ph, T, extra = {}) => props.push({ sprite, row: ROW_Q0, k: line, ref: STAND_REF, period: pd(T), shift: pd(ph), endsAtMeet: true, ...extra });
  // seated groups: three lines (rows of seats), alternating two groups each (period 2 days, the twin one day later)
  const LINE = { A: tierK(0.7), B: tierK(2.9), C: tierK(5.1) };
  STAND(g.a1, LINE.A, 0.25, 2); STAND(g.a2, LINE.A, 1.25, 2);
  STAND(g.b1, LINE.B, 0.75, 2); STAND(g.b2, LINE.B, 1.75, 2);
  STAND(g.c1, LINE.C, 0.25, 2); STAND(g.c2, LINE.C, 1.25, 2);
  STAND(g.d1, LINE.A, 0.75, 2); STAND(g.d2, LINE.A, 1.75, 2);        // the odd single / pair between the groups
  STAND(g.d3, LINE.B, 0.25, 2); STAND(g.d4, LINE.B, 1.25, 2);
  // the receding row of lamps along the stands' guard rail (k = 100), every half day, the track's version of the marathon's promenade lamps
  STAND(lamp, 100, 0, 0.5);

  /* ---------------- marks ---------------- */
  const marks = [];
  {
    // stair aisles across the seats every 2 days: a concrete stair (lighter than the seats), two edge lines and step lights at every tier
    const AL = 0.12, AP = 2;
    const aisle = (len, off, segs, color, alpha) => marks.push({ period: pd(AP), len: pd(len), shift: pd(off), steps: 1, segs, color, alpha, minRow: 48 });
    aisle(AL, -AL / 2, [[8, 80]], '#474D5A', 0.96);
    aisle(0.012, -AL / 2, [[8, 80]], C.cream, 0.4);
    aisle(0.012, AL / 2 - 0.012, [[8, 80]], C.cream, 0.4);
    const lights = [];
    for (let i = 0; i < Env.TIERS; i++) { const kc = tierK(i + 0.5); lights.push([rr((kc - 0.9) * 100) / 100, rr((kc + 0.9) * 100) / 100]); }
    aisle(0.014, -AL / 2 + 0.014, lights, C.goldLight, 0.55);
    aisle(0.014, AL / 2 - 0.028, lights, C.goldLight, 0.55);
  }
  for (let j = 0; j < N; j++) {                    // staggered start ticks, one per lane
    marks.push({ period: 2.5, len: 0.05, shift: rr(j * 0.09 * 100) / 100, steps: 1, segs: [[rr((j + 0.15 / lw) * 1000) / 1000, rr((j + 1 - 0.15 / lw) * 1000) / 1000]], color: C.cream, alpha: 0.38, minRow: 48 });
  }
  marks.push({ period: 7, len: 0.03, shift: 3.5, steps: 1, segs: [[1, 6]], color: C.blue, alpha: 0.65, minRow: 48 });   // breakline, lanes 2-6

  /* ---------------- finish (own layer; with a meet only) ---------------- */
  const th = 0.3, meetRow = 372;
  const sFin = sAtY(meetRow + 12) - 0.4;
  const sNear = sFin - 0.15 * th, sFar = sFin + 0.95 * th;
  const yNear = rowOfS(sNear), yFar = rowOfS(sFar);
  void sFar; void sNear;
  /* The finish scene. Sprites below are authored in decimetres (10 units = 1 m, ref 10), so they scale with the lanes. */
  const D = (inner, bbox, pad) => addSprite(inner, bbox, pad);
  const tentDm = roof => D(`<ellipse cx="0" cy="2" rx="19" ry="3.4" fill="#0A130F" fill-opacity="0.6"/><path d="M-14 -20V0M14 -20V0" stroke="#5A667C" stroke-width="1.1"/><path d="M-15.5 -20L-4 -29H4L15.5 -20Z" fill="${roof}"/><path d="M0 -29L15.5 -20H5Z" fill="#000" fill-opacity="0.22"/><rect x="-15.5" y="-20" width="31" height="3.4" fill="${roof}"/><rect x="-15.5" y="-16.8" width="31" height="0.9" fill="#000" fill-opacity="0.35"/><rect x="-11" y="-10" width="22" height="10" rx="1" fill="#12171B"/>`, [-19, -30, 19, 5]);
  const tents = [tentDm('#2D4F7A'), tentDm('#80796A'), tentDm('#74642A')];
  const tableDm = D(`<ellipse cx="0" cy="1.5" rx="13" ry="2.6" fill="#0A130F" fill-opacity="0.55"/><rect x="-12" y="-8" width="24" height="8" rx="0.8" fill="#22385A"/><rect x="-12" y="-8" width="24" height="1.1" fill="${C.blue}" fill-opacity="0.55"/><path d="${Array.from({ length: 6 }, (_, i) => `M${r1(-9.5 + i * 3.8)} -8l-0.3 -3.2h2.6l-0.3 3.2Z`).join('')}" fill="${C.cream}" fill-opacity="0.82"/>`, [-13, -12, 13, 4]);
  const ground = [];
  const under = [];
  const over = [];
  const FY = (yOff, k, sprite, extra = {}) => ({ sprite, k, yOff, ref: 10, ...extra });
  // -- gold paint on the runner's lane (the lane edges turn gold over the last days) and gold pennants on the infield
  for (const k of [1.965, 2.965]) ground.push({ t: 'q', k0: k, k1: k + 0.07, y0: -190, y1: 22, c: C.goldLight, a: 0.85, g: true });
  // -- the stands: a crowd of heads and shoulders on the seat rows beside the home straight (a few pillar-hue jackets)
  ground.push({ t: 'd', ks: [30, 40, 50, 60, 70, 80], y0: -150, y1: 190, step: 9, r: 0.19, c: ['#232A38', '#2E3648', '#3A4358', '#34557E', '#8A836E', '#85702A'], cw: [0.3, 0.55, 0.78, 0.86, 0.94, 1], a: 0.95, seed: 3 });
  // -- the finish area beyond the line: the lanes end in a rubber-matted run-out between low barriers, with the finishers' village
  const Y0 = 50;
  ground.push({ t: 'q', k0: -0.1, k1: 6.1, y0: Y0, y1: 600, c: '#252932', a: 0.88 });
  for (const k of [1, 2, 3, 4, 5]) ground.push({ t: 'l', k, y0: Y0, y1: 600, c: '#5A6072', a: 0.35, w: 0.8 });
  for (const y of [Y0 + 22, Y0 + 52, Y0 + 92, Y0 + 142, Y0 + 204, Y0 + 280, Y0 + 372, Y0 + 480]) ground.push({ t: 'x', y, k0: -0.1, k1: 6.1, c: '#3E4456', a: 0.32, w: 0.8 });
  for (const k of [-0.12, 6.12]) ground.push({ t: 'w', k, y0: Y0 - 2, y1: 600, h: 0.85, c: '#202632', top: '#8B93A6', a: 0.95 });
  // finishers' recovery zone: a muted gold strip down lane 3 (the runner's lane) as the carpet of the finish area
  ground.push({ t: 'q', k0: 2.1, k1: 2.9, y0: Y0 + 6, y1: 600, c: '#54451C', a: 0.5 });
  ground.push({ t: 'l', k: 2.1, y0: Y0 + 6, y1: 600, c: C.gold, a: 0.4, w: 0.9 });
  ground.push({ t: 'l', k: 2.9, y0: Y0 + 6, y1: 600, c: C.gold, a: 0.4, w: 0.9 });
  // tents and a water table on the infield, feather banners along the infield edge (banner.mjs; the cloth flies over the infield)
  [[Y0 + 78, -1.1, 0], [Y0 + 200, -1.1, 2]].forEach(([y, k, t2]) => over.push(FY(y, k, tents[t2], { ref: 17 })));
  over.push(FY(Y0 + 128, -0.62, tableDm, { ref: 14 }));
  const flagSpr = {};
  const bannerSpr = hue => (flagSpr[hue] ??= (b => addSprite(b.inner, b.bbox, 1, b.core))(banner(hue, -1)));
  for (const [y, h] of [[Y0 + 40, 'blue'], [Y0 + 150, 'cream'], [Y0 + 300, 'blue']]) over.push(FY(y, -0.32, bannerSpr(h)));
  // gold banners on the approach, coming in over the last days
  for (const y of [-150, -90, -30]) over.push(FY(y, -0.32, bannerSpr('gold'), { g: true }));
  over.sort((a2, b2) => a2.yOff - b2.yOff);
  // the gantry stands on the line's own ends (the track edges, k 0 and 6) at the line's centre stripe; sizes are fractions of the track's width there
  const gantries = [{
    k0: 0, k1: 6, h: 0.92, beam: 0.15, pw: 0.02, body: '#5C6882', trim: '#C9C3B2', face: '#1A2232',
    text: 'FINISH', textColor: C.cream,
    clock: { text: '9:48.32', color: C.goldLight, fill: '#10141B', h: 0.085 },
    gold: true,
  }];
  const finish = {
    k0: 0, k1: 6, yBottom: rr(yNear - meetRow), depth: rr(yNear - yFar), tangent: false,
    creamFrom: rr((0.09 / 0.33) * 100) / 100, creamTo: rr((0.24 / 0.33) * 100) / 100,
    gold: C.gold, cream: C.cream,
    checker: { cols: 12, rows: 2, a: '#15171C', b: C.cream },
    notches: null,
    ground, under, over, gantries,
  };
  // the solid static details of the scene (screen boxes): none (the stands, the wall and the infield are flat parallel art that the
  // stand props are meant to sit on)
  const statics = [];
  return retime({
    course: 'track', width: 393, height: 574,
    bgSvg, roadSvg: '', endsAtFinish: false,
    rows: ROWS, scale, centerK, lateralUnit: lw, rails,
    map: MAP,
    label: { mode: 'pin', dy: 28, gap: 14, sides: 'right' },
    marks,
    progress: { k0: 2, k1: 3, color: C.accent, alpha: 0.24 },
    sprites, props, glints: null, finish,
    statics,
    meta: { endMarkPad: 0.35 },
  });
}
