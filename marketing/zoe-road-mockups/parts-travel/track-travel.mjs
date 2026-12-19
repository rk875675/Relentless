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
  const glowId = 'tfin-glow';
  const glow = addSprite(`<defs><radialGradient id="${glowId}"><stop offset="0" stop-color="${C.gold}" stop-opacity="0.35"/><stop offset="0.6" stop-color="${C.gold}" stop-opacity="0.08"/><stop offset="1" stop-color="${C.gold}" stop-opacity="0"/></radialGradient></defs><ellipse cx="0" cy="0" rx="46" ry="12" fill="url(#${glowId})"/>`, [-46, -12, 46, 12], 0.5);
  const sGlow = sFin + 0.3 * th;
  const finSprites = { under: [{ sprite: glow, k: 3, yOff: rr(rowOfS(sGlow) - meetRow), ref: scaleAtRow(rowOfS(sGlow)) }], over: [] };
  for (const eP of [-0.45, N * lw + 0.45]) {
    const sP = sFin + 0.4 * th;
    const [bx, by, dd] = at(sP, eP, 0), [, ty] = at(sP, eP, 1.85);
    const pw = Math.max(1.8, 0.16 * F / dd), hh = by - ty;
    const inner = `<rect x="${r1(-pw / 2)}" y="${r1(-hh)}" width="${r1(pw)}" height="${r1(hh)}" rx="1" fill="#323642"/><rect x="${r1(-pw * 0.7)}" y="${r1(-hh)}" width="${r1(pw * 1.4)}" height="3.2" rx="1" fill="${C.goldLight}"/>`;
    const spr = addSprite(inner, [-pw * 0.7, -hh, pw * 0.7, 0], 1);
    void bx;
    finSprites.over.push({ sprite: spr, k: rr(eP / lw * 1000) / 1000, yOff: rr(rowOfS(sP) - meetRow), ref: scaleAtRow(rowOfS(sP)) });
  }
  const finish = {
    k0: 0, k1: 6, yBottom: rr(yNear - meetRow), depth: rr(yNear - yFar), tangent: false,
    creamFrom: rr((0.09 / 0.33) * 100) / 100, creamTo: rr((0.24 / 0.33) * 100) / 100,
    gold: C.gold, cream: C.cream,
    notches: { ks: [1, 2, 3, 4, 5], half: rr(0.06 / lw * 1000) / 1000, color: '#1E1A14' },
    under: finSprites.under, over: finSprites.over,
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
