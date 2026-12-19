// Road geometry + the day -> row mapping of the travel prototype (plain JS, no Skia). Everything per frame goes through here.
import type { TravelModel } from './types';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Monotone cubic (PCHIP) through (xs, ys). */
function pchip(xs: number[], ys: number[]): (q: number) => number {
  const n = xs.length;
  const h: number[] = [];
  const d: number[] = [];
  const m: number[] = new Array(n);
  for (let i = 0; i < n - 1; i++) {
    h[i] = xs[i + 1] - xs[i];
    d[i] = (ys[i + 1] - ys[i]) / h[i];
  }
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) m[i] = 0;
    else {
      const w1 = 2 * h[i] + h[i - 1];
      const w2 = h[i] + 2 * h[i - 1];
      m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
    }
  }
  return (q: number) => {
    if (q <= xs[0]) return ys[0] + m[0] * (q - xs[0]);
    if (q >= xs[n - 1]) return ys[n - 1] + m[n - 1] * (q - xs[n - 1]);
    let i = 0;
    while (q > xs[i + 1]) i++;
    const t = (q - xs[i]) / h[i];
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * ys[i] +
      (t3 - 2 * t2 + t) * h[i] * m[i] +
      (-2 * t3 + 3 * t2) * ys[i + 1] +
      (t3 - t2) * h[i] * m[i + 1]
    );
  };
}

export interface Geometry {
  model: TravelModel;
  /** day offset (days ahead of the focused day) -> centre-line row */
  Y: (q: number) => number;
  /** day offset -> pin width factor (1 = today's pin) */
  Wq: (q: number) => number;
  /** centre-line row -> day offset */
  Yinv: (y: number) => number;
  /** perspective scale at a centre-line row */
  sc: (y: number) => number;
  /** Rows beyond this are not modelled (the rails are extended 700 rows past the sampled road): nothing is drawn there. */
  rowCap: number;
  /** x of the centre line at a row */
  cx: (y: number) => number;
  /** screen point of lateral coordinate k at centre-line row y; writes into `out` when given */
  pt: (y: number, k: number, out?: number[]) => number[];
  /** Like `pt` but exactly on the road's sampled rails (no fold guard): where the road art itself draws lateral coordinate k. For things that must meet the road's edge. */
  ptRaw: (y: number, k: number, out?: number[]) => number[];
  /** left-most / right-most x that labels must stay clear of, over scene rows [top, bottom] (road mode) */
  span: (top: number, bottom: number) => [number, number];
  /**
   * Day-axis scale of this model's time map relative to the prototype's +-6 days (0.8 when days are spaced 25% wider).
   * Prototype day thresholds ("hide labels beyond 2.2 days", "the road ends 5.6 days back") are row-based, so they are
   * multiplied by this to stay on the same rows.
   */
  qk: number;
}

export function createGeometry(model: TravelModel): Geometry {
  const { rows, rails } = model;
  const Wq = pchip(model.map.qs, model.map.w);
  const qLo = model.map.qs[0] - 1;
  const qHi = model.map.qs[model.map.qs.length - 1] + 10;
  const qk = model.map.qs[model.map.qs.length - 1] / 6;
  // (Y is built below, from the road's own centre line; Yinv only calls it)
  let Y: (q: number) => number = () => 0;
  const Yinv = (y: number) => {
    let a = qLo;
    let b = qHi;
    for (let i = 0; i < 40; i++) {
      const m = (a + b) / 2;
      if (Y(m) < y) a = m;
      else b = m;
    }
    return (a + b) / 2;
  };
  const yEnd = rows.y0 + rows.step * (rows.n - 1);
  const OVERSHOOT = 700;

  // rails sorted by k (the exporter sorts them; keep it robust)
  const ks = rails.map((r) => r.k);
  const bracketCache = new Map<number, [number, number, number]>();
  const bracket = (k: number): [number, number, number] => {
    let hit = bracketCache.get(k);
    if (hit) return hit;
    let i = 0;
    while (i < ks.length - 2 && k > ks[i + 1]) i++;
    const t = (k - ks[i]) / (ks[i + 1] - ks[i]);
    hit = [i, i + 1, t];
    bracketCache.set(k, hit);
    return hit;
  };

  const rawPt = (y: number, k: number, out: number[]) => {
    // below the sampled rows (under the docked card) the last segment is extended, so a tall prop whose base is off screen
    // still has the right shape and position for the part of it that shows
    const rp = (clamp(y, rows.y0, yEnd + OVERSHOOT) - rows.y0) / rows.step;
    const i = Math.min(rows.n - 2, Math.floor(rp));
    const rt = rp - i;
    const [a, b, t] = bracket(k);
    const ra = rails[a];
    const rb = rails[b];
    const xa = ra.x[i] + (ra.x[i + 1] - ra.x[i]) * rt;
    const xb = rb.x[i] + (rb.x[i + 1] - rb.x[i]) * rt;
    const ya = ra.y[i] + (ra.y[i + 1] - ra.y[i]) * rt;
    const yb = rb.y[i] + (rb.y[i + 1] - rb.y[i]) * rt;
    out[0] = xa + (xb - xa) * t;
    out[1] = ya + (yb - ya) * t;
    return out;
  };

  // A point at a fixed lateral offset from the road must move down the screen as its row advances. The rails are offsets
  // along the road's normal, so far to the side of a tight bend they fold (screen y goes backwards while the road moves
  // forward) and anything standing there would lurch. Find how far to each side the rails stay monotone; beyond that the
  // point stays on the last good rail's row and moves out horizontally, by the road's own lateral scale at that row.
  const monotoneTo = (dir: number): number => {
    let last = 0;
    for (let a = 0.1; a <= 40; a += 0.1) {
      let prev = rawPt(46, dir * a, [0, 0])[1];
      let ok = true;
      for (let y = 48; y <= 600; y += 2) {
        const cur = rawPt(y, dir * a, [0, 0])[1];
        if (cur - prev < 0.3) {
          ok = false;
          break;
        }
        prev = cur;
      }
      if (!ok) return last * dir;
      last = a;
    }
    return Infinity * dir;
  };
  const kLo = monotoneTo(-1);
  const kHi = monotoneTo(1);
  const unit = model.lateralUnit;
  const pt = (y: number, k: number, out: number[] = [0, 0]) => {
    if (k < kLo) {
      rawPt(y, kLo, out);
      out[0] += (k - kLo) * unit * sc(y);
      return out;
    }
    if (k > kHi) {
      rawPt(y, kHi, out);
      out[0] += (k - kHi) * unit * sc(y);
      return out;
    }
    return rawPt(y, k, out);
  };

  /*
   * The day -> row map. The approved map fixes where each whole day stands (its knots) but between them a day moves by
   * rows, and on a winding road equal steps in rows are very unequal steps along the road: down a sharp bend the centre
   * line runs sideways 10-20 px per row, so everything riding it would whip across the screen and then crawl. So the map is
   * built on the distance travelled ALONG the centre line on screen: the knots keep their rows exactly (every whole day is
   * where it was), and between them the distance is interpolated smoothly (monotone cubic in q), so the screen speed of
   * anything on the road is a smooth function of the focus, whatever the road does.
   */
  const centreRail = rails.find((r) => r.k === model.centerK) ?? rails[0];
  const arc = new Float64Array(rows.n);
  for (let i = 1; i < rows.n; i++) arc[i] = arc[i - 1] + Math.hypot(centreRail.x[i] - centreRail.x[i - 1], centreRail.y[i] - centreRail.y[i - 1]);
  const arcPerRowEnd = (arc[rows.n - 1] - arc[rows.n - 11]) / (10 * rows.step);
  const arcAtRow = (row: number) => {
    if (row <= rows.y0) return row - rows.y0;
    const p = (row - rows.y0) / rows.step;
    if (p >= rows.n - 1) return arc[rows.n - 1] + (row - yEnd) * arcPerRowEnd;
    const i = Math.floor(p);
    return arc[i] + (arc[i + 1] - arc[i]) * (p - i);
  };
  const rowAtArc = (a: number) => {
    if (a <= 0) return rows.y0 + a;
    if (a >= arc[rows.n - 1]) return yEnd + (a - arc[rows.n - 1]) / arcPerRowEnd;
    let lo = 0;
    let hi = rows.n - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (arc[m] <= a) lo = m;
      else hi = m;
    }
    return rows.y0 + rows.step * (lo + (a - arc[lo]) / (arc[hi] - arc[lo] || 1));
  };
  const arcOfQ = pchip(model.map.qs, model.map.y.map(arcAtRow));
  Y = (q: number) => rowAtArc(arcOfQ(q));

  const tmp = [0, 0];
  const centre = model.centerK;
  const cx = (y: number) => pt(y, centre, tmp)[0];

  function sc(y: number): number {
    const rp = (clamp(y, rows.y0, yEnd + OVERSHOOT) - rows.y0) / rows.step;
    const i = Math.min(rows.n - 2, Math.floor(rp));
    const rt = rp - i;
    return model.scale[i] + (model.scale[i + 1] - model.scale[i]) * rt;
  }

  const lo = model.label.lo;
  const hi = model.label.hi;
  // The road's left-most / right-most x over rows [top, bottom] (the table is sampled at whole rows). A hard min / max has
  // corners wherever the extreme row switches, and a label next to the road would turn those into elbows; a soft min / max
  // (log-sum-exp, temperature SOFT px) is smooth in (top, bottom). It errs outward by at most a couple of px: away from the road.
  const SOFT = 2.2;
  const spanOut: [number, number] = [0, 0];
  const rowAt = (tab: number[], r: number) => {
    const last = tab.length - 1;
    const c = clamp(r, 0, last);
    const i = Math.floor(c);
    return tab[i] + (tab[Math.min(last, i + 1)] - tab[i]) * (c - i);
  };
  const span = (top: number, bottom: number): [number, number] => {
    if (!lo || !hi) {
      spanOut[0] = 0;
      spanOut[1] = 0;
      return spanOut;
    }
    const n = Math.max(2, Math.ceil((bottom - top) / 2));
    let mn = Infinity;
    let mx = -Infinity;
    for (let i = 0; i <= n; i++) {
      const r = top + ((bottom - top) * i) / n;
      mn = Math.min(mn, rowAt(lo, r));
      mx = Math.max(mx, rowAt(hi, r));
    }
    let sl = 0;
    let sh = 0;
    for (let i = 0; i <= n; i++) {
      const r = top + ((bottom - top) * i) / n;
      sl += Math.exp((mn - rowAt(lo, r)) / SOFT);
      sh += Math.exp((rowAt(hi, r) - mx) / SOFT);
    }
    spanOut[0] = mn - SOFT * Math.log(sl);
    spanOut[1] = mx + SOFT * Math.log(sh);
    return spanOut;
  };

  const ptRaw = (y: number, k: number, out: number[] = [0, 0]) => rawPt(y, k, out);

  return { model, rowCap: yEnd + OVERSHOOT - 4, Y, Wq, Yinv, sc, cx, pt, ptRaw, span, qk };
}
