// Concept B road model (copy of build-road.mjs `B`, identical geometry) plus the label placement helpers
// shared by the flip variants. Nothing here touches the original files.
import * as u from '../parts/util.mjs';

const { f1, r1, TOP } = u;

/* makeRoad options:
   Hm      mirror every output point vertically (y -> Hm - y)   [variant B only]
   todayY  where the purple "travelled" dashes meet the grey "ahead" dashes
   travelled: 'near' (purple below today, as in the original) | 'far' (purple above today, variant A) */
export function makeRoad({ id, Hm = null, todayY = 318, travelled = 'near' }) {
  const H = 574, YH = -90, W = 112, F = 0.5;
  const scale = y => (y - YH) / (H - YH);
  const knots = [[700, 272, 0], [318, 200, 0.42], [204, 134, 0], [112, 262, 0], [38, 158, 0], [-40, 250, 0]];
  const Y_END = 24, Y_START = 560;
  function xAt(y) {
    for (let i = 0; i < knots.length - 1; i++) {
      const [y0, x0, m0] = knots[i], [y1, x1, m1] = knots[i + 1];
      if (y <= y0 && y >= y1) {
        const t = (y0 - y) / (y0 - y1), dy = y1 - y0, t2 = t * t, t3 = t2 * t;
        return (2 * t3 - 3 * t2 + 1) * x0 + (t3 - 2 * t2 + t) * dy * m0 + (-2 * t3 + 3 * t2) * x1 + (t3 - t2) * dy * m1;
      }
    }
    throw new Error('y out of range ' + y);
  }
  const slope = y => (xAt(y + 0.01) - xAt(y - 0.01)) / 0.02;
  const mir = ([x, y]) => (Hm === null ? [x, y] : [x, Hm - y]);
  const srcY = yy => (Hm === null ? yy : Hm - yy);
  function rawOffset(y, k) {
    const m = slope(y);
    let nx = 1 / F, ny = -m;
    const len = Math.hypot(nx, ny); nx /= len; ny /= len;
    const s = W * scale(y) * k;
    return [xAt(y) + nx * s, y + ny * s * F];
  }
  const offset = (y, k) => mir(rawOffset(y, k));
  const ys = [Y_START];
  {
    let last = [xAt(Y_START), Y_START];
    for (let y = Y_START; y > Y_END; y -= 0.05) {
      const p = [xAt(y), y];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= 2.6 * Math.max(0.55, scale(y))) { ys.push(y); last = p; }
    }
    ys.push(Y_END);
  }
  function band(k0, k1, yFrom, yTo) {
    const pts = ys.filter(y => y <= yFrom && y >= yTo);
    const a = pts.map(y => offset(y, k0)), b = pts.map(y => offset(y, k1)).reverse();
    return 'M' + a.concat(b).map(([x, y]) => f1(x) + ' ' + f1(y)).join('L') + 'Z';
  }
  function roadPoints() {
    const L = ys.map(y => offset(y, -1));
    const R = ys.map(y => offset(y, 1)).reverse();
    const y = Y_END, m = slope(y);
    let tx = m, ty = 1 / F; { const l = Math.hypot(tx, ty); tx /= l; ty /= l; }
    let nx = 1 / F, ny = -m; { const l = Math.hypot(nx, ny); nx /= l; ny /= l; }
    const s = W * scale(y), cx = xAt(y), cap = [];
    for (let i = 1; i < 24; i++) {
      const a = Math.PI * i / 24;
      cap.push(mir([cx + (-nx * Math.cos(a) - tx * Math.sin(a)) * s, y + (-ny * Math.cos(a) - ty * Math.sin(a)) * s * F]));
    }
    return L.concat(cap, R);
  }
  function roadOutline(lip) {
    // the curb lip stays BELOW the road edge (+y) so it reads the same way up in both scenes
    const all = roadPoints().map(([x, yy]) => [x, yy + (lip ? 10 * scale(srcY(yy)) : 0)]);
    return 'M' + all.map(([x, yy]) => f1(x) + ' ' + f1(yy)).join('L') + 'Z';
  }
  function dashes(dash, gap, half, yFrom, yTo) {
    let out = '', on = true, acc = 0, cur = [];
    const pts = ys.filter(y => y <= yFrom && y >= yTo);
    for (let i = 0; i < pts.length; i++) {
      const y = pts[i];
      if (i > 0) acc += (pts[i - 1] - y) / scale(y) * Math.hypot(slope(y), 1 / F) * F;
      if (on) cur.push(y);
      if (acc >= (on ? dash : gap)) {
        if (on && cur.length > 1) {
          const a = cur.map(yy => offset(yy, -half)), b = cur.map(yy => offset(yy, half)).reverse();
          out += 'M' + a.concat(b).map(([x, yy]) => f1(x) + ' ' + f1(yy)).join('L') + 'Z';
        }
        cur = []; acc = 0; on = !on;
      }
    }
    return out;
  }
  const near = travelled === 'near';
  const greyD = near ? dashes(26, 22, 0.035, todayY - 4, 48) : dashes(26, 22, 0.035, Y_START, todayY + 4);
  const purpD = near ? dashes(26, 22, 0.035, Y_START, todayY) : dashes(26, 22, 0.035, todayY, 48);
  // The road as plain paths (no <symbol>/<use>) so it also works in react-native-svg.
  const paths = `<path fill="#0E1118" d="${roadOutline(true)}"/>
        <path fill="#2C313C" d="${roadOutline(false)}"/>
        <path fill="#5C667A" d="${band(-0.86, -0.80, Y_START, Y_END + 4)}${band(0.80, 0.86, Y_START, Y_END + 4)}"/>
        <path fill="#6C768C" d="${greyD}"/>
        <path fill="#7059B8" d="${purpD}"/>`;
  const symbol = `    <symbol id="${id}" viewBox="0 0 393 574">
      ${paths}
    </symbol>`;
  // road surface + edge lines only (no dashes): the travel prototype draws the dashes itself
  const base = `<path fill="#0E1118" d="${roadOutline(true)}"/>
        <path fill="#2C313C" d="${roadOutline(false)}"/>
        <path fill="#5C667A" d="${band(-0.86, -0.80, Y_START, Y_END + 4)}${band(0.80, 0.86, Y_START, Y_END + 4)}"/>`;
  return { scale, xAt, offset, band, symbol, paths, base, id, Y_END, Y_START, Hm, ys, roadPoints, srcY };
}

// Horizontal extent (scene px) the road surface (k) occupies for scene rows [t, b].
export function roadSpan(R, t, b, k) {
  let lo = Infinity, hi = -Infinity;
  for (const y of R.ys) {
    for (const s of [-1, 1]) {
      const [x, yy] = R.offset(y, s * k);
      if (yy >= t - 3 && yy <= b + 3) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
    }
  }
  return [lo, hi];
}

// Place each label beside the road (never on the road surface), as close to the original offset as the room allows.
// P[key] = { x, y (pin tip, scene px), w }  ->  adds label css, side, labelEdge. Returns hairline ticks (phone px).
export function placeLabels(R, P, { LAB, PREF_SIDE, PREF_DY, tag = '' }) {
  const ticks = [];
  for (const key of ['past', 'tom', 'fri', 'meet']) {
    const p = P[key];
    const [lw, lh] = LAB[key];
    const pinW = key === 'past' ? p.w : p.w * 1.15;
    const pinH = pinW * 1.225;
    const pref = PREF_SIDE[key];
    let best = null;
    for (const side of [pref, pref === 'L' ? 'R' : 'L']) {
      for (let dy = -Math.round(pinH + 12); dy <= -18; dy += 2) {   // tick row (top+14) must stay within the pin's height
        const top = p.y + dy;
        const [lo, hi] = roadSpan(R, top, top + lh, 1.04);
        const slack = side === 'L' ? (lo - 4) - lw - 6 : 387 - (hi + 4 + lw);   // px to spare
        const outOfBounds = top < 6 || top + lh > 385;                    // keep clear of the week strip and the Today card (top ~393)
        const cost = Math.abs(dy - PREF_DY[key]) + (side === pref ? 0 : 6) + (slack < 0 ? 1000 - slack : 0) + (outOfBounds ? 2000 : 0);
        if (!best || cost < best.cost) best = { cost, side, dy, top, lo, hi, slack };
      }
    }
    Object.assign(p, best, { label: '' });
    if (best.side === 'R') {
      p.labelEdge = best.hi + 4;
      p.label = `left:${r1(p.labelEdge)}px;top:${r1(best.top + TOP)}px`;
    } else {
      p.labelEdge = best.lo - 4;
      p.label = `right:${r1(393 - p.labelEdge)}px;top:${r1(best.top + TOP)}px;text-align:right;align-items:flex-end`;
    }
    p.tickY = best.top + TOP + 14;
    const gap = Math.abs(p.labelEdge - p.x) - pinW / 2;
    if (gap > 28) { // connect far labels to their pin with the same hairline tick the original uses for "tomorrow"
      const x1 = best.side === 'R' ? p.x + pinW / 2 + 0.5 : p.x - pinW / 2 - 0.5;
      const x2 = best.side === 'R' ? p.labelEdge - 8 : p.labelEdge + 8;
      ticks.push({ key, x1, y1: p.tickY, x2 });
    }
    if (tag) console.log(`  ${tag}:${key.padEnd(5)} pin(${r1(p.x)},${p.y}) side ${best.side} dy ${best.dy} slack ${r1(best.slack)}`);
  }
  return ticks;
}
