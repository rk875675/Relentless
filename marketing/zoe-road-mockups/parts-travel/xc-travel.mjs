// Cross-country travel model. Same camera and art as Variant A (parts-flip/scenes-a.mjs `xc`), split into
//   static art:  sky, rolling hills, the trail (without its purple travelled strip), the far woods and ridge treeline
//   moving art:  the purple travelled strip, course flags, near conifers / hardwoods / shrubs, the team tents, the "2 MI"
//                marker, and the finish band (own layer, only with a meet).
// Roadside props are described once (sprite at its original size/row) and repeat every `period` days.
import * as u from '../parts/util.mjs';
import * as XcTerrain from '../parts/xc-terrain.mjs';
import * as FlipXcTrail from '../parts-flip/xc-trail-flip.mjs';
import * as XcEnv from './xc-env.mjs';
import { railGeo } from './rail-geo.mjs';
import { banner } from './banner.mjs';
import { ROWS, rowY, MAP, makeRail, retime, r1 as rr, STRETCH, ROWS_PER_DAY } from './common.mjs';
import { minify, svgDoc, lint, sprite } from './svg-min.mjs';

const { r1, C } = u;

export function build() {
  const { ground } = XcTerrain, { trailX, TW } = FlipXcTrail;
  const camZ = 0, camH = 5.6, camY = ground(0, camZ) + camH;
  const F = 560, HY = 10;
  const proj = (x, z, h) => { const d = z - camZ; return [196 + F * x / d, HY + F * (camY - h) / d, d]; };
  const pt = (x, z, lift = 0) => proj(x, z, ground(x, z) + lift);
  const zEnd = 54;
  const trailY = z => pt(trailX(z), z)[1];

  // z for a wanted scene row on the trail: nearest crossing (the trail drops out of sight behind crests), refined by bisection
  const zAtY = y => {
    let prev = 4.0, best = null, bestY = Infinity, bestZ = 4.0;
    for (let z = 4.0; z < 140; z += 0.05) {
      const yy = trailY(z);
      if (yy < bestY) { bestY = yy; bestZ = z; }
      if (yy <= y) { best = z; break; }
      prev = z;
    }
    if (best === null) return bestZ;
    let a = prev, b = best;
    for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (trailY(m) > y) a = m; else b = m; }
    return (a + b) / 2;
  };

  const meetRow = 372;
  const zMeet = zAtY(meetRow), zBand0 = zAtY(meetRow + 16), zBand1 = zAtY(meetRow + 5);

  /* ---------------- geometry ---------------- */
  const rowZ = Array.from({ length: ROWS.n }, (_, i) => zAtY(rowY(i)));
  const KS = [-14, -10, -6, -4, -2.5, -1.4, 0, 1.4, 3, 6, 10];
  const rails = KS.map(k => makeRail(k, y => { const z = rowZ[Math.round((y - ROWS.y0) / ROWS.step)]; return pt(trailX(z) + k, z); }));
  const scale = rowZ.map(z => rr(F / z * 1000) / 1000);
  // Behind the first crest the trail turns a hard corner and the row -> depth map jumps (z 25.8 -> 20.4 over two rows: the
  // trail's width, and anything riding it, would jump 26% and swing 37 px sideways between two frames). The corner is rounded
  // off over ~60 rows here, and the trail itself is drawn on these rails (below), so the art and everything that moves agree.
  {
    const rowOf = i => rowY(i);
    const sigma = i => 11 * Math.exp(-(((rowOf(i) - 121) / 32) ** 2));       // samples (2 rows each); ~0 away from the corner
    const smoothArr = a => a.map((v, i) => {
      const sg = sigma(i);
      if (sg < 0.35) return v;
      let sum = 0, wsum = 0;
      for (let j = Math.max(0, Math.floor(i - 3 * sg)); j <= Math.min(a.length - 1, Math.ceil(i + 3 * sg)); j++) {
        const w = Math.exp(-(((j - i) / sg) ** 2) / 2);
        sum += w * a[j]; wsum += w;
      }
      return sum / wsum;
    });
    for (const r of rails) { if (r.k !== 0) r.y = smoothArr(r.y).map(rr); r.x = smoothArr(r.x).map(rr); }
    const sm = smoothArr(scale);
    for (let i = 0; i < scale.length; i++) scale[i] = rr(sm[i] * 1000) / 1000;
  }
  const scaleAtRow = y => scale[Math.max(0, Math.min(ROWS.n - 1, Math.round((y - ROWS.y0) / ROWS.step)))];

  /* ---------------- static art ---------------- */
  // the landscape in 3D (hills, mist, far woods), then the course on the rails: the trail, its verge and the rope line
  const ROPE = TW / 2 + 1.5, ROPE_H = 0.75;             // rope line both sides (the finish chute's ropes continue it)
  const geo = railGeo({ rows: ROWS, rails, scale, lateralUnit: 1 });
  const land = XcEnv.landscape({ pt, F, camZ, u });
  const bgSvg = svgDoc(minify(land.svg + XcEnv.course(geo, { TW, rope: ROPE, ropeH: ROPE_H })));
  lint('xc bg', bgSvg);

  /* ---------------- sprites + props ---------------- */
  const sprites = [];
  const addSprite = (inner, bbox, pad, core) => { sprites.push(sprite(inner, bbox, pad, core)); return sprites.length - 1; };
  const props = [];
  // Every roadside sprite is drawn at true size in decimetres (10 units = 1 m) around its ground point and placed with ref 10,
  // so on screen it is exactly as big as the trail is wide at its row. Light comes low from the left (the dusk sky over the
  // far ridge): lit faces left, shadow faces right, contact shadows fall slightly right.
  const DM = 10;
  const f1 = v => r1(v);
  const place = (sprite, k, period, shift, extra = {}) => props.push({ sprite, row: 162, k: rr(k * 1000) / 1000, ref: DM, period, shift: rr(shift * 1000) / 1000, endsAtMeet: true, ...extra });
  const contact = (rx, ry, dx = 0, a = 0.34) => `<ellipse cx="${f1(dx)}" cy="0.1" rx="${f1(rx)}" ry="${f1(ry)}" fill="#0B140E" fill-opacity="${a}"/>`;
  // a course stake: the rope line (drawn with the trail) runs through its top
  const stakeSpr = (() => {
    const h = ROPE_H * DM + 0.5;
    return addSprite(contact(0.8, 0.26, 0.2, 0.3) +
      `<rect x="-0.22" y="${f1(-h)}" width="0.45" height="${f1(h)}" fill="#6E6456"/><rect x="0.02" y="${f1(-h)}" width="0.21" height="${f1(h)}" fill="#4C443A"/>` +
      `<rect x="-0.28" y="${f1(-h - 0.2)}" width="0.56" height="0.4" rx="0.12" fill="#8A806E"/>`, [-0.9, -h - 0.3, 1.1, 0.4], 1, [-0.28, -h - 0.2, 0.28, 0]);
  })();
  // a feather banner on its 2.3 m pole (banner.mjs); the cloth flies away from the trail (s = +1 right of it, -1 left)
  const bannerSpr = (hue, s) => { const b = banner(hue, s); return addSprite(b.inner, b.bbox, 1, b.core); };
  // the mile marker: a board on a post
  const mileSpr = addSprite(contact(1.7, 0.45, 0.35, 0.32) +
    `<rect x="-0.35" y="-9.6" width="0.7" height="9.6" fill="#596069"/><rect x="0" y="-9.6" width="0.35" height="9.6" fill="#3F454C"/>` +
    `<rect x="-4.2" y="-12.4" width="8.4" height="4.4" rx="0.8" fill="#1E2428" stroke="#5B656D" stroke-width="0.35"/>` +
    `<rect x="-3.6" y="-12.4" width="7.2" height="0.45" fill="${C.goldLight}" fill-opacity="0.75"/>`, [-4.4, -12.7, 4.4, 0.6], 1, [-4.4, -12.6, 4.4, 0]);
  // a low shrub (three lumps, lit from the left)
  const shrubSpr = addSprite(contact(6, 1.4, 1, 0.36) +
    `<circle cx="-2.6" cy="-2.8" r="2.8" fill="#15241A"/><circle cx="2.4" cy="-2.6" r="3" fill="#15241A"/><circle cx="0" cy="-4.2" r="3.6" fill="#1A2C20"/>` +
    `<circle cx="-0.9" cy="-5" r="2.5" fill="#22392A"/><circle cx="-3" cy="-3.6" r="1.6" fill="#2A4434"/>`, [-6, -7.9, 7, 1.5], 1, [-5.4, -7.8, 5.4, 0]);
  // a spruce in four overlapping tiers, lit side left; H = height in dm
  const conSpr = H => {
    const W = H * 0.36;
    let shd = '', lit = '';
    for (let i = 0; i < 4; i++) {
      const yT = -H + i * H * 0.2, yB = yT + H * 0.3, hw = (W / 2) * (0.42 + 0.58 * (i + 1) / 4), mid = yT + (yB - yT) * 0.55, hem = yB - H * 0.035, tip = yB + H * 0.012;
      shd += `M0 ${f1(yT)}Q${f1(hw * 0.42)} ${f1(mid)} ${f1(hw)} ${f1(yB)}Q${f1(hw * 0.45)} ${f1(hem)} 0 ${f1(tip)}Q${f1(-hw * 0.45)} ${f1(hem)} ${f1(-hw)} ${f1(yB)}Q${f1(-hw * 0.42)} ${f1(mid)} 0 ${f1(yT)}Z`;
      lit += `M0 ${f1(yT)}L0 ${f1(tip)}Q${f1(-hw * 0.45)} ${f1(hem)} ${f1(-hw)} ${f1(yB)}Q${f1(-hw * 0.42)} ${f1(mid)} 0 ${f1(yT)}Z`;
    }
    return addSprite(contact(W * 0.62, W * 0.14, W * 0.28, 0.4) +
      `<rect x="${f1(-H * 0.022)}" y="${f1(-H * 0.11)}" width="${f1(H * 0.044)}" height="${f1(H * 0.11)}" fill="#2A221C"/>` +
      `<path d="${shd}" fill="#1C2F25"/><path d="${lit}" fill="#2E4A3A"/>`, [-W / 2 - 0.5, -H - 0.5, W * 0.9 + 0.5, W * 0.14 + 0.5], 1, [-W / 2, -H, W / 2, 0]);
  };
  // an autumn hardwood: a clustered crown in three tones over a short trunk; H = height in dm, pal = [shadow, mid, lit]
  const PAL = { gold: ['#4C3A1D', '#6B5226', '#8A6A30'], rust: ['#48291B', '#683A24', '#86502E'], olive: ['#30361E', '#465027', '#5D6A32'] };
  const hwSpr = (H, pal) => {
    const [sh, md, lt] = PAL[pal], R = H * 0.25, cy = -H * 0.62;
    const C3 = (list, col, dx = 0, dy = 0, k = 1) => list.map(([x, y, r]) => `<circle cx="${f1(x * R + dx * R)}" cy="${f1(cy + y * R + dy * R)}" r="${f1(r * R * k)}" fill="${col}"/>`).join('');
    const crown = [[-0.55, 0.25, 0.62], [0.5, 0.28, 0.6], [0, 0.38, 0.62], [0.05, -0.2, 0.78], [-0.45, -0.45, 0.55], [0.45, -0.42, 0.55]];
    return addSprite(contact(R * 1.05, R * 0.24, R * 0.3, 0.4) +
      `<path d="M${f1(-H * 0.034)} 0L${f1(-H * 0.017)} ${f1(cy + R * 0.3)}H${f1(H * 0.017)}L${f1(H * 0.034)} 0Z" fill="#2B231D"/>` +
      C3(crown, sh) + C3(crown, md, -0.1, -0.12, 0.8) + C3([[-0.38, -0.55, 0.42], [-0.62, -0.08, 0.32], [0.02, -0.72, 0.34]], lt),
      [-1.25 * R, cy - 1.05 * R, 1.45 * R, 0.3 * R], 1, [-1.2 * R, cy - 1.02 * R, 1.12 * R, 0]);
  };

  // The trailside, kept simple: every kind keeps to its own lane (lateral k, m from the trail's centre), the lanes are wider
  // apart than the things in them, and kinds sharing a lane never meet (their periods / phases keep them apart), so nothing
  // passes through anything else. Periods and phases in prototype days (retime() stretches them).
  // One 14-day cycle for everything, the left side half a week behind the right. The rope's stakes (the main depth cue) divide
  // it into 16, far enough apart that a near stake's top never reaches the next one's foot; every other kind stands midway
  // between two stakes and a quarter-week from its neighbours in the cycle: banners (k 4), shrubs / the mile marker (k 5),
  // young trees at the meadow's edge (k 6.4, 8.8, 12; a prop shows only once its top is below the horizon band, so with this
  // low camera they stay under ~2.5 m).
  const CY = 14, STAKE = CY / 16;
  for (const s of [-1, 1]) place(stakeSpr, s * ROPE, STAKE, 0);
  const slot = (s, m) => (STAKE / 2 + STAKE * m + (s < 0 ? 4 * STAKE : 0)) % CY;
  for (const s of [1, -1]) {
    place(bannerSpr(s > 0 ? 'blue' : 'gold', s), s * 4, CY, slot(s, 0));
    place(shrubSpr, s * 5, CY, slot(s, 4));
    place(bannerSpr(s > 0 ? 'cream' : 'blue', s), s * 4, CY, slot(s, 10));     // (after an empty tree slot, as slot 0 is)
  }
  place(shrubSpr, 5, CY, slot(1, 12));
  place(mileSpr, -5, CY, slot(-1, 12), { texts: [{ s: '2 MI', x: 0, y: -10.15, size: 2.8, weight: 800, spacing: 0.4, color: C.text }] });
  // the woods' edge: young trees at the stake midpoints, out where the meadow ends (k 6.6 .. 12). From one slot to the next
  // nearer one the lane steps outward (a nearer tree never stands just inside a farther one, where its crown would rise into
  // it); after the outermost lane a slot stays empty before the edge starts again inside, so that jump back is two slots
  // long. The kinds cycle at a different rate so the edge never repeats in step.
  const TREE_SPR = [conSpr(24), hwSpr(26, 'gold'), conSpr(22), hwSpr(27, 'rust'), hwSpr(25, 'olive'), conSpr(25)];
  const TREE_K = [6.6, 8.4, 10.2, 12, 0, 6.6, 8.4, 10.2, 12, 0, 6.6, 8.4, 10.2, 12, 0, 0];
  for (const s of [1, -1]) {
    let n = s < 0 ? 3 : 0;
    for (let m = 0; m < 16; m++) if (TREE_K[m]) place(TREE_SPR[n++ % TREE_SPR.length], s * TREE_K[m], CY, slot(s, m));
  }
  // fallen leaves on the trail and its edges: tiny flecks lying on the ground that travel with it (the trail's own motion cue,
  // as the marathon's dashes are); incommensurate periods so they never line up. [period, phase, k, colour]
  const LEAF = ['#8A6A30', '#86502E', '#5D6A32'];
  const LEAVES = [[0.37, 0, -0.56, 0], [0.53, 0.21, 0.2, 1], [0.61, 0.4, 0.62, 2], [0.47, 0.11, -0.2, 0], [0.71, 0.33, 1.3, 1], [0.83, 0.6, -1.42, 0], [0.59, 0.27, -0.8, 2], [0.67, 0.5, 0.95, 0]]
    .map(([period, shift, k, c]) => ({ period, len: 0.03, shift, steps: 1, segs: [[rr((k - 0.05) * 100) / 100, rr((k + 0.05) * 100) / 100]], color: LEAF[c], alpha: 0.55, minRow: 56 }));
  // ... and fewer, fainter ones blown out across the verge and the meadow
  for (const [period, shift, k, c] of [[0.79, 0.12, 1.85, 0], [0.97, 0.55, -1.95, 1], [0.89, 0.31, 3.1, 2], [1.07, 0.7, -3.2, 0], [0.93, 0.44, 3.95, 1], [1.13, 0.05, -4.1, 2], [1.01, 0.83, 4.9, 0], [1.21, 0.38, -5.2, 1]]) {
    LEAVES.push({ period, len: 0.034, shift, steps: 1, segs: [[rr((k - 0.06) * 100) / 100, rr((k + 0.06) * 100) / 100]], color: LEAF[c], alpha: 0.38, minRow: 56 });
  }

  /* ---------------- finish (own layer; with a meet only) ---------------- */
  // Sprites below are authored in decimetres (10 units = 1 m); `ref` scales them to the trail (px per metre at the row).
  const edge = TW / 2 + 0.06;                           // the trail's edge: the outer edge of its chalk line, where the finish line ends
  const D = (inner, bbox, pad) => addSprite(inner, bbox, pad);
  const tentDm = roof => D(`<ellipse cx="0" cy="2" rx="19" ry="3.4" fill="#0A130F" fill-opacity="0.6"/><path d="M-14 -20V0M14 -20V0" stroke="#5A5F66" stroke-width="1.1"/><path d="M-15.5 -20L-4 -29H4L15.5 -20Z" fill="${roof}"/><path d="M0 -29L15.5 -20H5Z" fill="#000" fill-opacity="0.2"/><rect x="-15.5" y="-20" width="31" height="3.4" fill="${roof}"/><rect x="-15.5" y="-16.8" width="31" height="0.9" fill="#000" fill-opacity="0.35"/><rect x="-11" y="-10" width="22" height="10" rx="1" fill="#0F1612" fill-opacity="0.85"/>`, [-19, -30, 19, 5]);
  const tents = [tentDm('#2F5480'), tentDm('#8E8676'), tentDm('#7E6A2E')];
  const tableDm = D(`<ellipse cx="0" cy="1.5" rx="13" ry="2.6" fill="#0A130F" fill-opacity="0.55"/><rect x="-12" y="-8" width="24" height="8" rx="0.8" fill="#22385A"/><rect x="-12" y="-8" width="24" height="1.1" fill="${C.blue}" fill-opacity="0.55"/><path d="${Array.from({ length: 6 }, (_, i) => `M${r1(-9.5 + i * 3.8)} -8l-0.3 -3.2h2.6l-0.3 3.2Z`).join('')}" fill="${C.cream}" fill-opacity="0.82"/>`, [-13, -12, 13, 4]);
  const fground = [];
  const under = [];
  const over = [];
  const FY = (yOff, k, sprite, extra = {}) => ({ sprite, k, yOff, ref: 12, ...extra });
  const CH = 240;                                       // chute length beyond the line (rows)
  // -- the last stretch and the chute: the course's own rope (static art) runs on into the chute; its stakes stand here at
  //    fixed distances from the line, at the roadside spacing. The roadside props fade out just before the farthest piece of
  //    the finish dressing (the spectators and the gold, from -180), so the first stake here comes a stake's spacing later.
  const STAKE_ROWS = STAKE / STRETCH * ROWS_PER_DAY;
  for (let y = -150; y < CH - 12; y += STAKE_ROWS) for (const s of [-1, 1]) over.push(FY(rr(y), s * ROPE, stakeSpr, { ref: DM }));
  // gold along the trail's edges and a pair of gold banners at the line build over the last days; team banners on the
  // approach and in the finish field
  for (const s of [-1, 1]) fground.push({ t: 'q', k0: s * (edge - 0.12), k1: s * (edge + 0.04), y0: -180, y1: 6, c: C.goldLight, a: 0.8, g: true });
  for (const s of [-1, 1]) over.push(FY(-34, s * 3.35, bannerSpr('gold', s), { ref: DM, g: true }));
  [[-96, 3.35, 'blue'], [-70, -3.35, 'cream'], [96, -3.35, 'blue'], [168, 3.35, 'cream']].forEach(([y, k, h]) => over.push(FY(y, k, bannerSpr(h, Math.sign(k)), { ref: DM })));
  // spectators along the rope on the last stretch: small standing groups (muted jackets, a few in team colours), lit from the left
  const person = (x, H, jacket) => {
    const w = H * 0.24, lw = H * 0.075;
    return `<rect x="${f1(x - w * 0.36)}" y="${f1(-H * 0.48)}" width="${f1(lw)}" height="${f1(H * 0.48)}" rx="${f1(lw * 0.4)}" fill="#22262F"/>` +
      `<rect x="${f1(x + w * 0.36 - lw)}" y="${f1(-H * 0.48)}" width="${f1(lw)}" height="${f1(H * 0.48)}" rx="${f1(lw * 0.4)}" fill="#1B1F27"/>` +
      `<rect x="${f1(x - w / 2)}" y="${f1(-H * 0.84)}" width="${f1(w)}" height="${f1(H * 0.42)}" rx="${f1(w * 0.36)}" fill="${jacket}"/>` +
      `<rect x="${f1(x - w / 2)}" y="${f1(-H * 0.84)}" width="${f1(w * 0.36)}" height="${f1(H * 0.42)}" rx="${f1(w * 0.18)}" fill="#FFFFFF" fill-opacity="0.07"/>` +
      `<circle cx="${f1(x)}" cy="${f1(-H * 0.925)}" r="${f1(H * 0.075)}" fill="#4F566A"/>`;
  };
  const group = figs => {
    const x0 = Math.min(...figs.map(([x, H]) => x - H * 0.12)), x1 = Math.max(...figs.map(([x, H]) => x + H * 0.12)), top = -Math.max(...figs.map(([, H]) => H));
    return addSprite(contact((x1 - x0) / 2 + 1.2, 0.9, (x0 + x1) / 2 + 0.6, 0.34) + figs.map(([x, H, j]) => person(x, H, j)).join(''), [x0 - 1.5, top - 0.5, x1 + 2, 1.2], 1, [x0, top, x1, 0]);
  };
  const groups = [
    group([[-2.3, 17.2, '#34557E'], [2.1, 16.2, '#2E3648']]),
    group([[-3.4, 17.8, '#2A3142'], [0, 16.4, '#8E7B3C'], [3.3, 17, '#7F786A']]),
    group([[-1.9, 16.6, '#3A4358'], [2.2, 17.6, '#2F4E78']]),
  ];
  [[-112, 3.4, 0], [-104, -3.4, 1], [-58, 3.5, 2], [-48, -3.3, 0], [-14, 3.4, 1], [-10, -3.5, 2]].forEach(([y, k, g]) => over.push(FY(y, k, groups[g], { ref: DM })));
  // -- the finish field where the chute ends: mown lawn (the trail and its rope stop here), the team tents either side of
  //    the chute and a water table
  const Y0 = CH - 4;
  fground.push({ t: 'q', k0: -11, k1: 11, y0: Y0, y1: 620, c: '#1F3328', a: 0.98 });
  [[Y0 - 190, -3.5, 0], [Y0 - 120, 3.5, 2], [Y0 - 60, -3.7, 1], [Y0 - 10, 3.6, 0], [Y0 + 50, -3.6, 2]].forEach(([y, k, t2]) => over.push(FY(y, k, tents[t2], { ref: 22 })));
  over.push(FY(Y0 - 160, 3.1, tableDm, { ref: 18 }));
  over.sort((p2, q2) => p2.yOff - q2.yOff);
  // the banner poles stand on the line's own ends (the trail edges, +-edge) at the line's centre stripe; sizes are fractions of the trail's width there
  const gantries = [{
    k0: -edge, k1: edge, h: 1.5, beam: 0.2, pw: 0.024, body: '#8A8F96', trim: '#C9C3B2', face: '#161D1A',
    text: 'FINISH', textColor: C.cream,
    clock: { text: '19:48', color: C.goldLight, fill: '#0F1512', h: 0.14, top: true },
    gold: true,
  }];
  const finish = {
    k0: -edge, k1: edge, yBottom: 16, depth: 11, tangent: false, creamFrom: 0.28, creamTo: 0.72,
    gold: C.gold, cream: C.cream, notches: null, checker: { cols: 8, rows: 2, a: '#1A1D1C', b: C.cream },
    ground: fground, under, over, gantries,
  };
  void zMeet; void zBand0; void zBand1;
  // the solid static details moving props must never cross (screen boxes): the app-background fade at the top, and the single
  // far trees, which stand about as far as the trail's far end (the ridges and treelines behind them are farther than anything
  // that moves, so props may stand in front of those; see world.ts PROP_HORIZON_TOP)
  const statics = [[0, 0, 393, 14], ...land.boxes];
  return retime({
    course: 'xc', width: 393, height: 574,
    bgSvg, roadSvg: '', endsAtFinish: false,
    rows: ROWS, scale, centerK: 0, lateralUnit: 1, rails,
    map: MAP,
    label: { mode: 'pin', dy: 32, gap: 10, sides: 'right' },
    marks: LEAVES,
    progress: { k0: -0.09, k1: 0.09, color: C.accent, alpha: 1 },
    sprites, props, glints: null, finish,
    statics,
    meta: { endMarkPad: 0.35 },
  });
}
