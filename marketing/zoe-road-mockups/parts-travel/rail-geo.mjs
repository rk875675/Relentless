// The app's rail projection (mobile/components/road/travel/geometry.ts: rawPt, the perspective scale and the monotone clamp
// beyond a tight bend) in plain JS, so static art can be drawn on exactly the rails the moving parts (pins, props, the
// travelled strip, the finish) follow. Keep in step with geometry.ts.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function railGeo({ rows, rails, scale, lateralUnit }) {
  const ks = rails.map(r => r.k);
  const yEnd = rows.y0 + rows.step * (rows.n - 1);
  const OVERSHOOT = 700;
  const bracket = k => {
    let i = 0;
    while (i < ks.length - 2 && k > ks[i + 1]) i++;
    return [i, i + 1, (k - ks[i]) / (ks[i + 1] - ks[i])];
  };
  const seg = y => {
    const rp = (clamp(y, rows.y0, yEnd + OVERSHOOT) - rows.y0) / rows.step;
    const i = Math.min(rows.n - 2, Math.floor(rp));
    return [i, rp - i];
  };
  const rawPt = (y, k) => {
    const [i, rt] = seg(y);
    const [a, b, t] = bracket(k);
    const ra = rails[a], rb = rails[b];
    const xa = ra.x[i] + (ra.x[i + 1] - ra.x[i]) * rt, xb = rb.x[i] + (rb.x[i + 1] - rb.x[i]) * rt;
    const ya = ra.y[i] + (ra.y[i + 1] - ra.y[i]) * rt, yb = rb.y[i] + (rb.y[i + 1] - rb.y[i]) * rt;
    return [xa + (xb - xa) * t, ya + (yb - ya) * t];
  };
  const sc = y => {
    const [i, rt] = seg(y);
    return scale[i] + (scale[i + 1] - scale[i]) * rt;
  };
  const monotoneTo = dir => {
    let last = 0;
    for (let a = 0.1; a <= 40; a += 0.1) {
      let prev = rawPt(46, dir * a)[1];
      let ok = true;
      for (let y = 48; y <= 600; y += 2) {
        const cur = rawPt(y, dir * a)[1];
        if (cur - prev < 0.3) { ok = false; break; }
        prev = cur;
      }
      if (!ok) return last * dir;
      last = a;
    }
    return Infinity * dir;
  };
  const kLo = monotoneTo(-1), kHi = monotoneTo(1);
  const pt = (y, k) => {
    if (k < kLo) { const p = rawPt(y, kLo); p[0] += (k - kLo) * lateralUnit * sc(y); return p; }
    if (k > kHi) { const p = rawPt(y, kHi); p[0] += (k - kHi) * lateralUnit * sc(y); return p; }
    return rawPt(y, k);
  };
  /** Screen point of lateral k at centre-line row y, raised `lift` units (metres for the trail) off the ground. */
  const ptH = (y, k, lift = 0) => { const p = pt(y, k); if (lift) p[1] -= lift * sc(y); return p; };
  return { pt, ptH, sc, kLo, kHi };
}
