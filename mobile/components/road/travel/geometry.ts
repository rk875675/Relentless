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
  /** x of the centre line at a row */
  cx: (y: number) => number;
  /** screen point of lateral coordinate k at centre-line row y; writes into `out` when given */
  pt: (y: number, k: number, out?: number[]) => number[];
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
  const Y = pchip(model.map.qs, model.map.y);
  const Wq = pchip(model.map.qs, model.map.w);
  const qLo = model.map.qs[0] - 1;
  const qHi = model.map.qs[model.map.qs.length - 1] + 1;
  const qk = model.map.qs[model.map.qs.length - 1] / 6;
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

  const pt = (y: number, k: number, out: number[] = [0, 0]) => {
    const rp = (clamp(y, rows.y0, yEnd) - rows.y0) / rows.step;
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

  const tmp = [0, 0];
  const centre = model.centerK;
  const cx = (y: number) => pt(y, centre, tmp)[0];

  const sc = (y: number) => {
    const rp = (clamp(y, rows.y0, yEnd) - rows.y0) / rows.step;
    const i = Math.min(rows.n - 2, Math.floor(rp));
    const rt = rp - i;
    return model.scale[i] + (model.scale[i + 1] - model.scale[i]) * rt;
  };

  const lo = model.label.lo;
  const hi = model.label.hi;
  const span = (top: number, bottom: number): [number, number] => {
    if (!lo || !hi) return [0, 0];
    let l = Infinity;
    let h = -Infinity;
    const last = lo.length - 1;
    for (let r = clamp(Math.round(top), 0, last), e = clamp(Math.round(bottom), 0, last); r <= e; r += 3) {
      if (lo[r] < l) l = lo[r];
      if (hi[r] > h) h = hi[r];
    }
    return [l, h];
  };

  return { model, Y, Wq, Yinv, sc, cx, pt, span, qk };
}
