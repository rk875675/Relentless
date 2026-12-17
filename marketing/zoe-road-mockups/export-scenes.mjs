// Exports the Variant A road scenes as app assets for react-native-svg (SvgXml):
//   mobile/components/road/scenes/{types,marathon,track,xc}.ts      (types.ts is hand written; the course files are generated)
//   png-flip/scene-{course}.png            the exported svg rendered alone in headless Chrome (what the app draws, no finish band)
//   png-flip/scene-{course}-with-band.png  same plus the optional finishBand layer
// Re-run after changing the scenes:  node export-scenes.mjs   (from marketing/zoe-road-mockups)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildA, COURSES } from './parts-flip/scenes-a.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(DIR, '../../mobile/components/road/scenes');
const PNG = path.join(DIR, 'png-flip');
const W = 393, H = 574;
const NO_MEET = 'No meet: the app draws its gold "+ Add a meet" marker at stops[4]. The art there is just road/trail/track surface (the finish ' +
  'band is NOT part of `svg`; it lives in `finishBand` and is drawn only when the user has a meet).';

// --- geometry diet: clip closed polygons to the viewBox (plus a margin) and drop points that move the outline < TOL px ---
const CLIP = [-8, -8, W + 8, H + 8], TOL = 0.2;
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
  if (/[^MLZ0-9.,\s-]/.test(d)) return d;                 // curves / relative commands (bridge arches, banners): leave as is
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

// --- minify for react-native-svg: no whitespace between tags, 1-decimal coordinates, no invisible elements -----------------
const r1s = n => { const v = Math.round(Number(n) * 10) / 10; return Object.is(v, -0) ? '0' : String(v); };
function minify(s) {
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  // drop empty paths / zero-size shapes
  s = s.replace(/<path\b[^>]*\sd=""[^>]*\/>/g, '');
  s = s.replace(/<(?:rect|ellipse|circle)\b[^>]*\s(?:width|height|rx|ry|r)="0(?:\.0)?"[^>]*\/>/g, '');
  s = s.replace(/<path\b[^>]*\sfill-opacity="0"[^>]*\/>/g, '');
  // round coordinates in path data and coordinate attributes
  s = s.replace(/\sd="([^"]*)"/g, (_, d) => ` d="${dietPath(d.replace(/-?\d+\.\d{2,}/g, r1s))}"`);
  s = s.replace(/<path\b[^>]*\sd=""[^>]*\/>/g, '');
  s = s.replace(/\s(x|y|cx|cy|r|rx|ry|width|height|x1|y1|x2|y2|font-size|stroke-width)="(-?\d+\.\d{2,})"/g, (_, k, v) => ` ${k}="${r1s(v)}"`);
  s = s.replace(/\s(transform)="([^"]*)"/g, (_, k, v) => ` ${k}="${v.replace(/-?\d+\.\d{2,}/g, r1s)}"`);
  // react-native-svg: no dominant-baseline support to rely on, centre text with dy instead (same result in Chrome)
  s = s.replace(/ dominant-baseline="central"/g, ' dy="0.35em"');
  // whitespace
  s = s.replace(/>\s+</g, '><').replace(/\s*\n\s*/g, ' ').replace(/\s{2,}/g, ' ').replace(/ \/>/g, '/>').trim();
  return s;
}
const svgDoc = inner => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${inner}</svg>`;

// react-native-svg features we must not ship
function lint(name, s) {
  const bad = [/<style\b/, /\sclass=/, /var\(--/, /<filter\b/, /\sfilter=/, /<foreignObject/, /mix-blend-mode/, /<image\b/, /font-family/, /<use\b/, /<symbol\b/, /\sstyle=/];
  for (const re of bad) if (re.test(s)) throw new Error(`${name}: unsupported svg feature ${re}`);
}

fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(PNG, { recursive: true });
const chrome = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find(p => fs.existsSync(p));
if (!chrome) throw new Error('Chrome/Edge not found');
const tmp = path.join(os.tmpdir(), 'zoe-scene');
fs.mkdirSync(tmp, { recursive: true });
function shot(inner, out) {
  const html = path.join(DIR, `.scene-${process.pid}.html`);
  fs.writeFileSync(html, `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#1A1A1B;font-family:Inter,'Segoe UI',system-ui,sans-serif}svg{display:block}</style>${svgDoc(inner)}`);
  const prof = path.join(tmp, `profile-${process.pid}`);
  try {
    execFileSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', `--user-data-dir=${prof}`,
      '--force-device-scale-factor=2', `--window-size=${W},${H}`, '--virtual-time-budget=3000', `--screenshot=${out}`, pathToFileURL(html).href],
    { stdio: 'ignore', timeout: 60000 });
  } finally { fs.rmSync(html, { force: true }); fs.rmSync(prof, { recursive: true, force: true }); }
}

const report = [];
for (const course of COURSES) {
  const r = buildA(course, false);
  const art = minify(r.art);
  const band = minify(r.finish || '');
  const svg = svgDoc(art);
  const finishBand = band ? svgDoc(band) : '';
  lint(course, svg); if (finishBand) lint(course + ' finishBand', finishBand);
  const stops = r.stops.map(({ x, y, scale, label }) => ({ x, y, scale, label }));
  if (stops.length !== 5) throw new Error('need 5 stops');
  const ts = `// GENERATED by marketing/zoe-road-mockups/export-scenes.mjs (Variant A, ${course}). Do not edit by hand; re-run the script.
// Background art only: no pins, labels, header, week strip or card. Stops are pin TIP positions in viewBox coordinates.
/* eslint-disable */
// prettier-ignore
import type { RoadSceneAsset } from './types';

export const scene: RoadSceneAsset = {
  width: ${W},
  height: ${H},
  svg: ${JSON.stringify(svg)},
  finishBand: ${JSON.stringify(finishBand)},
  noMeetStop: ${JSON.stringify(NO_MEET)},
  stops: [
${stops.map(s => `    { x: ${s.x}, y: ${s.y}, scale: ${s.scale}, label: '${s.label}' },`).join('\n')}
  ],
};

export default scene;
`;
  fs.writeFileSync(path.join(OUT, `${course}.ts`), ts);
  shot(art, path.join(PNG, `scene-${course}.png`));
  shot(art + band, path.join(PNG, `scene-${course}-with-band.png`));
  report.push({ course, svgKB: (svg.length / 1024).toFixed(1), bandKB: (finishBand.length / 1024).toFixed(1), fileKB: (ts.length / 1024).toFixed(1), stops });
}
for (const r of report) console.log(`${r.course}: svg ${r.svgKB} KB, finishBand ${r.bandKB} KB, file ${r.fileKB} KB\n  ` + r.stops.map(s => `(${s.x},${s.y}) x${s.scale} ${s.label}`).join('  '));
