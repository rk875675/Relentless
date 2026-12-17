// Geometry helpers for the downward road mockups (scene = 393 x 584, y grows downward).
// A course is one Curve: x as a function of y, so the road always runs down the screen.
export const W = 393, H = 584;
export const r1 = n => Math.round(n * 10) / 10;
export const f = n => String(r1(n));
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;

export function rng(seed) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

export class Curve {
  // fx: y -> x. Sampled every 0.5 px so offsets and slopes are cheap.
  constructor(fx, y0 = -60, y1 = H + 60) {
    this.y0 = y0; this.y1 = y1;
    this.xs = [];
    for (let y = y0; y <= y1; y += 0.5) this.xs.push(fx(y));
  }
  x(y) {
    const i = clamp((y - this.y0) * 2, 0, this.xs.length - 1.001);
    const a = Math.floor(i), t = i - a;
    return lerp(this.xs[a], this.xs[a + 1], t);
  }
  m(y) { return (this.x(y + 1) - this.x(y - 1)) / 2; }
  // signed curvature-ish measure (positive: centre of curvature on the +x side)
  k(y) { return (this.x(y + 4) - 2 * this.x(y) + this.x(y - 4)) / 16 / Math.pow(1 + this.m(y) ** 2, 1.5); }
  // point offset d px along the normal (+x side positive)
  off(y, d) {
    const m = this.m(y), l = Math.hypot(1, m);
    return [this.x(y) + d / l, y - d * m / l];
  }
  // horizontal extent of a band whose edge is d px from the centreline, measured on the row
  hx(y, d) { return Math.abs(d) * Math.hypot(1, this.m(y)); }
  pts(ya, yb, d = 0, step = 3) {
    const out = [];
    for (let y = ya; y < yb; y += step) out.push(this.off(y, d));
    out.push(this.off(yb, d));
    return out;
  }
  path(ya, yb, d = 0, step = 3) {
    return 'M' + this.pts(ya, yb, d, step).map(([x, y]) => f(x) + ' ' + f(y)).join('L');
  }
  // closed polygon between two offsets
  band(ya, yb, d0, d1, step = 3) {
    const a = this.pts(ya, yb, d0, step), b = this.pts(ya, yb, d1, step).reverse();
    return 'M' + a.concat(b).map(([x, y]) => f(x) + ' ' + f(y)).join('L') + 'Z';
  }
  // shortest-way tangent unit vector (pointing down the screen)
  t(y) { const m = this.m(y), l = Math.hypot(1, m); return [m / l, 1 / l]; }
}

// Cosine-eased S curve through extreme knots [[y, x], ...]: flat tangent at every knot.
export function cosKnots(knots) {
  return y => {
    if (y <= knots[0][0]) return knots[0][1];
    for (let i = 0; i < knots.length - 1; i++) {
      const [y0, x0] = knots[i], [y1, x1] = knots[i + 1];
      if (y <= y1) return x0 + (x1 - x0) * (1 - Math.cos(Math.PI * (y - y0) / (y1 - y0))) / 2;
    }
    return knots[knots.length - 1][1];
  };
}

// Constant-radius bend followed by a straight. The runner starts heading down-left
// (startDeg from straight down) at y0 and turns left until the heading is straight down.
// Returns y -> x with the straight at xStraight.
export function bendThenStraight({ r, startDeg, y0, xStraight }) {
  const phi0 = startDeg * Math.PI / 180, arc = r * phi0, ds = 0.25;
  const pts = [];
  let x = 0, y = y0, s = 0;
  while (y < H + 80) {
    const phi = s < arc ? -phi0 + s / r : 0;
    pts.push([y, x]);
    x += Math.sin(phi) * ds; y += Math.cos(phi) * ds; s += ds;
  }
  const shift = xStraight - pts[pts.length - 1][1];
  return yy => {
    if (yy <= pts[0][0]) return pts[0][1] + shift - (pts[0][0] - yy) * Math.tan(phi0);
    let lo = 0, hi = pts.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (pts[mid][0] <= yy) lo = mid; else hi = mid; }
    const t = (yy - pts[lo][0]) / (pts[hi][0] - pts[lo][0] || 1);
    return lerp(pts[lo][1], pts[hi][1], t) + shift;
  };
}
// Keep-out registry: labels, pins and placed props. Rects are [x0, y0, x1, y1].
export class Zones {
  constructor(curve) { this.curve = curve; this.rects = []; this.band = null; this.log = []; }
  add(x0, y0, x1, y1, margin = 0, name = '') { this.rects.push({ r: [x0 - margin, y0 - margin, x1 + margin, y1 + margin], name }); }
  addCircle(cx, cy, rad, margin = 0, name = '') { this.add(cx - rad, cy - rad, cx + rad, cy + rad, margin, name); }
  hitsRect([x0, y0, x1, y1]) {
    return this.rects.find(({ r }) => x0 < r[2] && x1 > r[0] && y0 < r[3] && y1 > r[1]);
  }
  // band: { left, right } px from the centreline that the course occupies
  hitsRoad([x0, y0, x1, y1], margin = 4) {
    if (!this.band) return false;
    const { left, right } = this.band;
    for (let y = Math.max(y0, this.curve.y0); y <= Math.min(y1, this.curve.y1); y += 3) {
      const c = this.curve.x(y), l = Math.hypot(1, this.curve.m(y));
      if (x1 > c - (left + margin) * l && x0 < c + (right + margin) * l) return true;
    }
    return false;
  }
  why(bbox, { road = true, margin = 0 } = {}) {
    const b = [bbox[0] - margin, bbox[1] - margin, bbox[2] + margin, bbox[3] + margin];
    const h = this.hitsRect(b);
    if (h) return h.name;
    return road && this.hitsRoad(b) ? 'road' : '';
  }
  free(bbox, { road = true, margin = 0 } = {}) {
    const b = [bbox[0] - margin, bbox[1] - margin, bbox[2] + margin, bbox[3] + margin];
    if (this.hitsRect(b)) return false;
    if (road && this.hitsRoad(b)) return false;
    return true;
  }
  // Vertical room around (x, yc) that stays clear of every keep-out rect.
  clipY(x, yc, up, down, pad = 6) {
    let a = yc - up, b = yc + down;
    for (const { r } of this.rects) {
      if (x > r[0] - pad && x < r[2] + pad) {
        if (r[3] <= yc) a = Math.max(a, r[3] + pad);
        else if (r[1] >= yc) b = Math.min(b, r[1] - pad);
        else { a = yc; b = yc; }
      }
    }
    return [a, b];
  }
}
