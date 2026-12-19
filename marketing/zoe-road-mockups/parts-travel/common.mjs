// Shared pieces of the travel models (all three courses): the row table the road geometry is sampled on, the rails
// (lateral lines across the road, sampled at every row), and the day -> screen mapping of the approved travel prototype.
export const ROWS = { y0: 20, step: 2, n: 301 };          // centre-line scene rows 20..620
export const rowY = i => ROWS.y0 + i * ROWS.step;
export const r1 = v => Math.round(v * 10) / 10;

/**
 * How much farther apart consecutive days sit on the road than in the approved prototype (owner: "a bit more space").
 * Day q lands where the prototype's day q * STRETCH was, so every row/pin-size relationship of the approved art is kept and
 * the road simply carries 1 / STRETCH as many days per screen. Anything measured in days (paint periods, prop periods, the
 * time windows) is divided by STRETCH by `retime` below so the road paint and props keep their original look.
 */
export const STRETCH = 1.25;

/** Day offset (days ahead of the focused day) -> centre-line row, and pin width factor. Prototype numbers (parts-travel/runtime.js), time axis stretched. */
export const MAP = {
  qs: [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6].map(q => Math.round(q / STRETCH * 1e4) / 1e4),
  y: [29, 30, 33, 38, 52, 86, 162, 238, 308, 378, 448, 518, 588],
  w: [0.1, 0.14, 0.2, 0.3, 0.45, 0.65, 1, 1.035, 1.09, 1.15, 1.2, 1.25, 1.3],
};

const t4 = v => Math.round(v * 1e4) / 1e4;
/** Convert a model's prototype-time numbers (days) to the stretched time axis. Call on the model object a build() returns. */
export function retime(m) {
  const k = 1 / STRETCH;
  for (const mk of m.marks) { mk.period = t4(mk.period * k); mk.len = t4(mk.len * k); if (mk.shift != null) mk.shift = t4(mk.shift * k); }
  for (const p of m.props) { p.period = t4(p.period * k); if (p.shift != null) p.shift = t4(p.shift * k); }
  if (m.glints) { m.glints.period = t4(m.glints.period * k); m.glints.shiftStep = t4(m.glints.shiftStep * k); }
  m.meta = { twin: t4(m.meta.twin * k), endMarkPad: t4(m.meta.endMarkPad * k), endPropPad: t4(m.meta.endPropPad * k) };
  return m;
}

/** Sample one rail: fn(row) -> [x, y]. k = the rail's lateral coordinate (units are per course). */
export function makeRail(k, fn) {
  const x = [], y = [];
  for (let i = 0; i < ROWS.n; i++) {
    const p = fn(rowY(i));
    x.push(r1(p[0])); y.push(r1(p[1]));
  }
  return { k, x, y };
}

// Same PCHIP as the prototype, used by the exporter to solve props' day-space positions.
export function pchip(xs, ys) {
  const n = xs.length, h = [], d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) { h[i] = xs[i + 1] - xs[i]; d[i] = (ys[i + 1] - ys[i]) / h[i]; }
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) m[i] = 0;
    else { const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1]; m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]); }
  }
  return q => {
    if (q <= xs[0]) return ys[0] + m[0] * (q - xs[0]);
    if (q >= xs[n - 1]) return ys[n - 1] + m[n - 1] * (q - xs[n - 1]);
    let i = 0; while (q > xs[i + 1]) i++;
    const t = (q - xs[i]) / h[i], t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h[i] * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h[i] * m[i + 1];
  };
}
