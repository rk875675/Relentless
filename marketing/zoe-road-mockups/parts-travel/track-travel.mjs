// Track travel model. Same camera and art as Variant A (parts-flip/scenes-a.mjs `track`), split into
//   static art:  infield, apron, stands (with their stair aisles), roof banners, the track surface with its lane lines and curb rail
//   moving art:  cross-track marks (exchange ticks, breakline), painted lane numbers, curb posts, stand-rail lamps, the lap counter,
//                the purple "travelled" highlight of lane 3, and the finish line (own layer, only with a meet).
// The camera is fixed; the travel animation slides the moving art along lane 3 using the same day -> row mapping as the marathon.
import * as u from '../parts/util.mjs';
import * as FlipTrackArena from '../parts-flip/track-arena-flip.mjs';
import { ROWS, rowY, MAP, makeRail, retime, r1 as rr } from './common.mjs';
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
  // roof banners (static, hang from the roof over the far stands)
  const banners = (() => {
    const B = [[292, 30, '#2A303C', C.cream], [308, 34, '#2A303C', C.gold], [324, 28, '#253246', C.blue], [340, 32, '#2A303C', C.cream], [356, 27, '#2A303C', C.gold]];
    let d = '';
    for (const [x, h, fill, stripe] of B) {
      d += `<path d="M${x} -4h11v${h}l-5.5 -3.5l-5.5 3.5Z" fill="${fill}"/>`;
      d += `<rect x="${x}" y="${h - 12}" width="11" height="1.6" fill="${stripe}" fill-opacity="0.75"/>`;
      d += `<rect x="${x + 4}" y="${h - 9}" width="3" height="3" rx="0.6" fill="${stripe}" fill-opacity="0.55"/>`;
    }
    return d;
  })();
  const bgSvg = svgDoc(minify([FlipTrackArena.under(ctx), surface.join('\n'), banners].join('\n')));
  lint('track bg', bgSvg);

  /* ---------------- geometry ---------------- */
  const rowS = Array.from({ length: ROWS.n }, (_, i) => sAtY(rowY(i)));
  const eRail = N * lw + 2.2 + 0.14 + 7 * 1.05, hRail = 0.85 + 8 * 0.56 + 0.05;    // top rail of the stands (lamps)
  const kLap = -1.7 / lw, kCurb = -0.06 / lw, kLamp = 100;
  const KS = [kLap, kCurb, 0, 1, 2, 3, 4, 5, 6, kLamp].map(k => rr(k * 1000) / 1000);
  const eOf = k => (k === 100 ? eRail : k * lw);
  const hOf = k => (k === 100 ? hRail : 0);
  const rails = KS.map(k => makeRail(k, y => { const s = rowS[Math.round((y - ROWS.y0) / ROWS.step)]; return at(s, eOf(k), hOf(k)); }));
  const centerK = 2.5;
  rails.push(makeRail(centerK, y => { const s = rowS[Math.round((y - ROWS.y0) / ROWS.step)]; return at(s, eL); }));
  rails.sort((a, b) => a.k - b.k);
  const scale = rowS.map(s => rr(F / at(s, eL)[2] * 1000) / 1000);
  const rowOfS = s => at(s, eL)[1];
  const scaleAtRow = y => scale[clamp(Math.round((y - ROWS.y0) / ROWS.step), 0, ROWS.n - 1)];

  /* ---------------- sprites + props ---------------- */
  const sprites = [];
  const addSprite = (inner, bbox, pad) => { sprites.push(sprite(inner, bbox, pad)); return sprites.length - 1; };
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
    const spr = addSprite(`<path d="M0 0L${r1(dx)} ${r1(-hh)}" stroke="#A8B0C0" stroke-opacity="0.55" stroke-width="1.1" stroke-linecap="round" fill="none"/>`, [Math.min(0, dx), -hh, Math.max(0, dx), 0], 1);
    props.push({ sprite: spr, row: rr(rowP), k: rr(kCurb * 1000) / 1000, ref: scaleAtRow(rowP), period: 1, endsAtMeet: false });
  }
  // warm lamps along the top rail of the stands (one dot each), only where the original drew them (top right)
  {
    const sP = camS + 30, rowP = rowOfS(sP), [, , d] = at(sP, eRail, hRail);
    const r = Math.max(0.9, F * 0.032 / d);
    const spr = addSprite(`<circle cx="0" cy="0" r="${r1(r)}" fill="${C.goldLight}" fill-opacity="0.8"/>`, [-r, -r, r, r], 0.5);
    props.push({ sprite: spr, row: rr(rowP), k: kLamp, ref: scaleAtRow(rowP), period: 0.45, box: [330, 8, 380, 140] });
  }
  // lap counter on the infield with its bell (period 16 days)
  {
    const sL = sEnd - 6.5, eLp = -1.7;
    const [, , d] = at(sL, eLp, 0), k = F / d, rowL = rowOfS(sL);
    const top = -2.6 * k, bot = -1.15 * k, w = 2.3 * k;
    const bx = 2.2, by = bot + (0 - bot) * 0.35;
    const inner = [
      `<ellipse cx="0" cy="0" rx="${r1(0.9 * k)}" ry="${r1(0.3 * k)}" fill="#0F1A15" fill-opacity="0.6"/>`,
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

  /* ---------------- marks ---------------- */
  const marks = [];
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
  const HUE = { blue: C.blue, cream: C.cream, gold: C.goldLight };
  const tentDm = roof => D(`<ellipse cx="0" cy="2" rx="19" ry="3.4" fill="#0A130F" fill-opacity="0.6"/><path d="M-14 -20V0M14 -20V0" stroke="#5A667C" stroke-width="1.1"/><path d="M-15.5 -20L-4 -29H4L15.5 -20Z" fill="${roof}"/><path d="M0 -29L15.5 -20H5Z" fill="#000" fill-opacity="0.22"/><rect x="-15.5" y="-20" width="31" height="3.4" fill="${roof}"/><rect x="-15.5" y="-16.8" width="31" height="0.9" fill="#000" fill-opacity="0.35"/><rect x="-11" y="-10" width="22" height="10" rx="1" fill="#12171B"/>`, [-19, -30, 19, 5]);
  const tents = [tentDm('#2D4F7A'), tentDm('#80796A'), tentDm('#74642A')];
  const coneDm = hue => D(`<ellipse cx="0" cy="0.5" rx="3.4" ry="1.2" fill="#0A130F" fill-opacity="0.5"/><path d="M-2.2 0L0 -7.4L2.2 0Z" fill="${hue}" fill-opacity="0.9"/><rect x="-1.2" y="-4" width="2.4" height="1" fill="#F0E8D0" fill-opacity="0.8"/>`, [-3.5, -8, 3.5, 2], 0.5);
  const cones = [coneDm(C.blue), coneDm(C.cream), coneDm(C.goldLight)];
  const poleDm = hue => D(`<rect x="-0.5" y="-44" width="1" height="44" rx="0.5" fill="#7C879C"/><path d="M0.5 -43h11l-3 3.6l3 3.6h-11Z" fill="${hue}" fill-opacity="0.95"/>`, [-1, -45, 12, 1], 0.5);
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
  // cones at the start of the run-out, tents and a water table on the infield, flag poles along the infield barrier
  [[Y0 + 4, -0.3, 0], [Y0 + 4, 6.3, 2], [Y0 + 4, -0.3, 1], [Y0 + 4, 6.3, 0]].forEach(([y, k, c2], i) => over.push(FY(y + (i > 1 ? 6 : 0), k, cones[c2], { ref: 14 })));
  [[Y0 + 78, -1.1, 0], [Y0 + 200, -1.1, 2]].forEach(([y, k, t2]) => over.push(FY(y, k, tents[t2], { ref: 17 })));
  over.push(FY(Y0 + 128, -0.62, tableDm, { ref: 14 }));
  for (const [y, h] of [[Y0 + 36, 'gold'], [Y0 + 110, 'blue'], [Y0 + 190, 'cream'], [Y0 + 290, 'gold'], [Y0 + 410, 'blue']]) over.push(FY(y, -0.32, poleDm(HUE[h]), { ref: 22 }));
  // pennants on the approach (gold ones only appear in the last days)
  for (let y = -170; y <= 10; y += 36) over.push(FY(y, -0.32, poleDm(C.goldLight), { g: true, ref: 22 }));
  over.sort((a2, b2) => a2.yOff - b2.yOff);
  const gantries = [{
    k0: -0.3, k1: 6.3, y: 34, over: 12, pw: 0.28, body: '#4A566C', trim: C.cream,
    banner: { h: 0.9, fill: '#1B2230', text: 'FINISH', color: C.cream },
    clock: { k: 5.35, w: 1.9, h: 0.7, text: '9:48.32', color: C.goldLight, fill: '#10141B' },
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
  return retime({
    course: 'track', width: 393, height: 574,
    bgSvg, roadSvg: '', endsAtFinish: false,
    rows: ROWS, scale, centerK, rails,
    map: MAP,
    label: { mode: 'pin', dy: 28, gap: 14, sides: 'right' },
    marks,
    progress: { k0: 2, k1: 3, color: C.accent, alpha: 0.24 },
    sprites, props, glints: null, finish,
    meta: { twin: 5.4, endMarkPad: 0.35, endPropPad: 0.25 },
  });
}
