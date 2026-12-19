// Shared helpers for export-travel.mjs: minify scene art for the app (geometry diet like export-scenes.mjs) and wrap
// sprites into standalone <svg> documents. Skia's SVG DOM draws these; <text>, <use>, <style>, filters etc. are not allowed.
export const W = 393, H = 574;
const CLIP = [-8, -8, W + 8, H + 8], TOL = 0.2;
export const r1s = n => { const v = Math.round(Number(n) * 10) / 10; return Object.is(v, -0) ? '0' : String(v); };

function clipPoly(pts) {
  const [x0, y0, x1, y1] = CLIP;
  const edges = [
    [p => p[0] >= x0, (a, b) => [x0, a[1] + (b[1] - a[1]) * (x0 - a[0]) / (b[0] - a[0])]],
    [p => p[0] <= x1, (a, b) => [x1, a[1] + (b[1] - a[1]) * (x1 - a[0]) / (b[0] - a[0])]],
    [p => p[1] >= y0, (a, b) => [a[0] + (b[0] - a[0]) * (y0 - a[1]) / (b[1] - a[1]), y0]],
    [p => p[1] <= y1, (a, b) => [a[0] + (b[0] - a[0]) * (y1 - a[1]) / (b[1] - a[1]), y1]],
  ];
  for (const [inside, cut] of edges) {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if (inside(b)) { if (!inside(a)) out.push(cut(a, b)); out.push(b); } else if (inside(a)) out.push(cut(a, b));
    }
    pts = out;
    if (!pts.length) break;
  }
  return pts;
}
function dp(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let dmax = 0, idx = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b], dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1e-9;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * (pts[i][0] - ax) - dx * (pts[i][1] - ay)) / len;
      if (d > dmax) { dmax = d; idx = i; }
    }
    if (dmax > tol) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function dietPath(d) {
  if (/[^MLZ0-9.,\s-]/.test(d)) return d;                 // curves / relative commands: leave as is
  const subs = d.split('M').filter(Boolean);
  let out = '';
  for (const sub of subs) {
    const closed = /Z\s*$/.test(sub);
    const nums = sub.replace(/[LZ]/g, ' ').trim().split(/[\s,]+/).map(Number);
    let pts = []; for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
    if (closed && pts.length > 3) { pts = clipPoly(pts); pts = dp(pts, TOL); if (pts.length < 3) continue; }
    out += 'M' + pts.map(p => r1s(p[0]) + ' ' + r1s(p[1])).join('L') + (closed ? 'Z' : '');
  }
  return out;
}

export function minify(s) {
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<path\b[^>]*\sd=""[^>]*\/>/g, '');
  s = s.replace(/<(?:rect|ellipse|circle)\b[^>]*\s(?:width|height|rx|ry|r)="0(?:\.0)?"[^>]*\/>/g, '');
  s = s.replace(/<path\b[^>]*\sfill-opacity="0"[^>]*\/>/g, '');
  s = s.replace(/\sd="([^"]*)"/g, (_, d) => ` d="${dietPath(d.replace(/-?\d+\.\d{2,}/g, r1s))}"`);
  s = s.replace(/<path\b[^>]*\sd=""[^>]*\/>/g, '');
  s = s.replace(/\s(x|y|cx|cy|r|rx|ry|width|height|x1|y1|x2|y2|font-size|stroke-width)="(-?\d+\.\d{2,})"/g, (_, k, v) => ` ${k}="${r1s(v)}"`);
  s = s.replace(/\s(transform)="([^"]*)"/g, (_, k, v) => ` ${k}="${v.replace(/-?\d+\.\d{2,}/g, r1s)}"`);
  s = s.replace(/>\s+</g, '><').replace(/\s*\n\s*/g, ' ').replace(/\s{2,}/g, ' ').replace(/ \/>/g, '/>').trim();
  return s;
}

export const svgDoc = inner => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${inner}</svg>`;

// features the app's Skia SVG renderer is not given
export function lint(name, s) {
  const bad = [/<style\b/, /\sclass=/, /var\(--/, /<filter\b/, /\sfilter=/, /<foreignObject/, /mix-blend-mode/, /<image\b/, /font-family/, /<use\b/, /<symbol\b/, /\sstyle=/, /<text\b/];
  for (const re of bad) if (re.test(s)) throw new Error(`${name}: unsupported svg feature ${re}`);
}

/** A sprite = art drawn around a local origin (its anchor point on the ground). bbox = [x0, y0, x1, y1] in local units. */
export function sprite(inner, bbox, pad = 1.5, core) {
  const x0 = Math.floor((bbox[0] - pad) * 10) / 10, y0 = Math.floor((bbox[1] - pad) * 10) / 10;
  const w = Math.ceil((bbox[2] + pad - x0) * 10) / 10, h = Math.ceil((bbox[3] + pad - y0) * 10) / 10;
  const body = minify(inner);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${r1s(x0)} ${r1s(y0)} ${r1s(w)} ${r1s(h)}" width="${r1s(w)}" height="${r1s(h)}">${body}</svg>`;
  lint('sprite', svg);
  const out = { svg, x: x0, y: y0, w, h };
  if (core) out.core = core.map(v => Math.round(v * 10) / 10);   // solid art only (no glow / shadow): the overlap checks use it
  return out;
}
