// Headless check of the app's travel engine (mobile/components/road/travel/{geometry,world,stops}.ts) without a device:
// transpiles the TS with sucrase, runs it against a mock Skia that writes SVG, composes full frames (static art + the
// moving parts + simple pin markers) and renders them with headless Chrome into png-travel/frame-{course}-{day}.png.
// Usage: node verify-travel.mjs [course] [--days 0,3,12,25] [--meet 27] [--no-meet]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const MOBILE = path.resolve(DIR, '../../mobile');
const TRAVEL = path.join(MOBILE, 'components/road/travel');
const req = createRequire(path.join(MOBILE, 'package.json'));
const sucrase = req('sucrase');
const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const courses = args.filter(a => ['marathon', 'track', 'xc'].includes(a));
const DAYS = (opt('--days') ?? '0,3,12,25').split(',').map(Number);
const NO_MEET = args.includes('--no-meet');

/* ---- transpile the pure-JS engine files + models into a temp dir */
const tmp = path.join(os.tmpdir(), 'zoe-travel-engine');
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(path.join(tmp, 'models'), { recursive: true });
for (const f of ['geometry', 'glyphs', 'world', 'stops', 'types', 'models/marathon', 'models/track', 'models/xc']) {
  const src = fs.readFileSync(path.join(TRAVEL, f + '.ts'), 'utf8');
  const out = sucrase.transform(src, { transforms: ['typescript', 'imports'] }).code;
  fs.writeFileSync(path.join(tmp, f + '.js'), out);
}
fs.writeFileSync(path.join(tmp, 'package.json'), '{"type":"commonjs"}');
const R = createRequire(path.join(tmp, 'x.js'));
const { createGeometry } = R('./geometry');
const { createAssets, createWorld } = R('./world');
const { StopsLayout, hitStop } = R('./stops');

/* ---- mock Skia: records SVG fragments */
let clipId = 0;
const esc = s => String(s);
class Path {
  constructor(d = '') { this.d = d; }
  moveTo(x, y) { this.d += `M${x.toFixed(2)} ${y.toFixed(2)}`; return this; }
  lineTo(x, y) { this.d += `L${x.toFixed(2)} ${y.toFixed(2)}`; return this; }
  close() { this.d += 'Z'; return this; }
  reset() { this.d = ''; return this; }
  addCircle(x, y, r) { this.d += `M${(x - r).toFixed(2)} ${y.toFixed(2)}a${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(2 * r).toFixed(2)} 0a${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(-2 * r).toFixed(2)} 0Z`; return this; }
}
class Paint {
  constructor() { this.color = '#000'; this.alpha = 1; this.style = 0; this.sw = 1; }
  setAntiAlias() {} setColor(c) { this.color = c; } setAlphaf(a) { this.alpha = a; } setStyle(s) { this.style = s; }
  setStrokeCap() {} setStrokeJoin() {} setStrokeWidth(w) { this.sw = w; }
  attrs() { return this.style === 1 ? `fill="none" stroke="${this.color}" stroke-opacity="${this.alpha}" stroke-width="${this.sw.toFixed(3)}" stroke-linecap="round" stroke-linejoin="round"` : `fill="${this.color}" fill-opacity="${this.alpha}"`; }
}
class Canvas {
  constructor() { this.frag = ''; this.stack = []; this.open = 0; }
  _g(attrs) { this.frag += `<g ${attrs}>`; if (this.stack.length) this.stack[this.stack.length - 1]++; else this.open++; }
  save() { this.stack.push(0); return this.stack.length; }
  restore() { const n = this.stack.pop(); this.frag += '</g>'.repeat(n); }
  saveLayer(paint) { this.stack.push(0); this._g(`opacity="${paint.alpha}"`); }
  translate(x, y) { this._g(`transform="translate(${x} ${y})"`); }
  scale(x, y) { this._g(`transform="scale(${x} ${y})"`); }
  clipPath(p) { const id = 'c' + ++clipId; this.frag += `<clipPath id="${id}"><path d="${p.d}"/></clipPath>`; this._g(`clip-path="url(#${id})"`); }
  drawPath(p, paint) { this.frag += `<path d="${p.d}" ${paint.attrs()}/>`; }
  drawRect(r, paint) { this.frag += `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" ${paint.attrs()}/>`; }
  drawSvg(dom) { this.frag += dom.svg.replace(/^<svg /, '<svg x="0" y="0" '); }   // sizes passed by the app always equal the svg's own width/height
  drawPicture(pic) { this.frag += pic.frag; }
  finish() { return { frag: this.frag + '</g>'.repeat(this.open) }; }
}
const Skia = {
  PictureRecorder: () => { const c = new Canvas(); return { beginRecording: () => c, finishRecordingAsPicture: () => c.finish() }; },
  Paint: () => new Paint(),
  Path: { Make: () => new Path(), MakeFromSVGString: d => new Path(d) },
  SVG: { MakeFromString: svg => ({ svg }) },
  XYWHRect: (x, y, w, h) => ({ x, y, w, h }),
  Color: c => c,
};
const S = { Skia, PaintStyle: { Fill: 0, Stroke: 1 }, StrokeCap: { Round: 1 }, StrokeJoin: { Round: 1 }, ClipOp: { Intersect: 1 } };

/* ---- frames */
const chrome = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find(p => fs.existsSync(p));
const outDir = path.join(DIR, 'png-travel');
fs.mkdirSync(outDir, { recursive: true });
const TODAY = 2, MEET = NO_MEET ? null : Number(opt('--meet') ?? 27), COUNT = (MEET ?? 9) + 1;
const nested = svg => svg.replace(/^<svg /, '<svg x="0" y="0" ');

// sweep: every fractional focus position, with and without a meet, must draw without throwing or producing NaN
if (args.includes('--sweep')) {
  for (const course of ['marathon', 'track', 'xc']) {
    const model = R(`./models/${course}`).default;
    const geo = createGeometry(model);
    const world = createWorld(S, geo, createAssets(S, model));
    for (const meet of [27, null, 2]) {
      const count = (meet ?? 9) + 1;
      const specs = Array.from({ length: count }, (_, i) => ({ i, pref: i % 2 ? 'L' : 'R', w: 100, h: 40 }));
      const layout = new StopsLayout(geo, specs, count, meet != null);
      let bad = 0, n = 0, worst = 0;
      for (let f = 0; f <= count - 1; f += 0.05) {
        const t0 = performance.now();
        const pic = world.draw(f, { today: 2, meet });
        const fr = layout.update(f);
        worst = Math.max(worst, performance.now() - t0);
        n++;
        if (/NaN|Infinity|undefined/.test(pic.frag) || fr.some(x => !Number.isFinite(x.x + x.y + x.s) || (x.label && !Number.isFinite(x.label.left + x.label.top)))) bad++;
      }
      console.log(`sweep ${course} meet=${meet}: ${n} frames, ${bad} bad, worst ${worst.toFixed(2)} ms`);
    }
  }
  process.exit(0);
}

// --shot: frames of the onboarding shot (TravelShot timeline) with the camera push, flash labels and a stand-in panel
if (args.includes('--shot')) {
  fs.copyFileSync(path.join(TRAVEL, 'shotTiming.ts'), path.join(tmp, 'shotTiming.ts'));
  fs.writeFileSync(path.join(tmp, 'shotTiming.js'), sucrase.transform(fs.readFileSync(path.join(TRAVEL, 'shotTiming.ts'), 'utf8'), { transforms: ['typescript', 'imports'] }).code);
  const { shotFocus, shotCamera, shotDurationMs, SHOT_HOLD_MS } = R('./shotTiming');
  const N = Number(opt('--meet') ?? 14);
  const TITLES = ['Remembering Your Why', 'Building Your Pre-Race Routine', 'Cue Words', 'Set Your Week', 'Key Workout Plan', 'Reframe Practice', 'End of Week Reflection', 'Night Before Race Check-in'];
  for (const course of (courses.length ? courses : ['marathon'])) {
    const model = R(`./models/${course}`).default;
    const geo = createGeometry(model);
    const world = createWorld(S, geo, createAssets(S, model));
    const specs = Array.from({ length: N + 1 }, (_, i) => ({ i, pref: i % 2 ? 'L' : 'R', w: 110, h: 40 }));
    const layout = new StopsLayout(geo, specs, N + 1, true, true);
    const T = shotDurationMs(N);
    const marks = [['hold', 400], ['25', SHOT_HOLD_MS + 0.25 * T], ['50', SHOT_HOLD_MS + 0.5 * T], ['75', SHOT_HOLD_MS + 0.75 * T], ['landing', SHOT_HOLD_MS + 0.97 * T], ['final', SHOT_HOLD_MS + T]];
    for (const [name, t] of marks) {
      const f = shotFocus(N, t), cam = shotCamera(N, t);
      const pic = world.draw(f, { today: 0, meet: N });
      const frames = layout.update(f);
      const pins = frames.map(fr => {
        const cx = fr.x, cy = fr.y - 24 * fr.s * 1.3, col = fr.i === N ? '#ECCB5B' : fr.i === 0 ? '#7059B8' : '#3A3A40';
        let s = `<g opacity="${fr.pe}"><ellipse cx="${fr.x}" cy="${fr.y}" rx="${14 * fr.s * 1.3}" ry="${7 * fr.s * 1.3}" fill="#111114"/><path d="M${cx} ${fr.y}L${cx - 20 * fr.s * 1.3} ${cy}A${20 * fr.s * 1.3} ${20 * fr.s * 1.3} 0 1 1 ${cx + 20 * fr.s * 1.3} ${cy}Z" fill="${col}" stroke="#8C8C94" stroke-width="1"/></g>`;
        const l = fr.label;
        if (l && l.opacity > 0.02) {
          const right = l.side === 'L', x = right ? l.left + 150 : l.left;
          s += `<g opacity="${l.opacity}" transform="translate(${x} ${l.top}) scale(${l.scale})"><text x="0" y="12" font-family="Segoe UI,sans-serif" font-size="10.5" font-weight="700" fill="${fr.i === N ? '#ECCB5B' : '#9B82D4'}" text-anchor="${right ? 'end' : 'start'}">${fr.i === N ? 'RACE · JAN 31' : fr.i === 0 ? 'TODAY · 3 MIN' : 'LESSON · 3 MIN'}</text><text x="0" y="29" font-family="Segoe UI,sans-serif" font-size="14" font-weight="700" fill="#fff" text-anchor="${right ? 'end' : 'start'}">${fr.i === N ? 'Riverfront Marathon' : TITLES[fr.i % TITLES.length]}</text></g>`;
        }
        return s;
      }).join('');
      const day = Math.round(f) + 1;
      const panel = t < SHOT_HOLD_MS ? ['[This is your first meet]', 'Riverfront Marathon', 'JAN 31  ·  [14 days away]'] : name === 'final' ? ['[Day 1 starts today]', '[Your road to Riverfront Marathon is set]', ''] : ['[Calibrating your road…]', `Day ${day}`, ''];
      const scene = `<svg x="0" y="0" width="393" height="574" viewBox="0 0 393 574"><rect width="393" height="574" fill="#1A1A1B"/>${nested(model.bgSvg)}${model.roadSvg ? nested(model.roadSvg) : ''}${pic.frag}<ellipse cx="${geo.cx(geo.Y(0))}" cy="${geo.Y(0)}" rx="30" ry="15" fill="#7059B833" stroke="#9B82D4" stroke-opacity=".7"/>${pins}</svg>`;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="393" height="620" viewBox="0 0 393 620"><rect width="393" height="620" fill="#1A1A1B"/><g transform="translate(0 94)"><g transform="translate(196.5 ${162 + 0}) translate(0 ${cam.drift}) scale(${cam.scale}) translate(-196.5 -162)">${scene}</g></g><rect x="14" y="12" width="365" height="80" rx="16" fill="#161618" fill-opacity=".9" stroke="#fff2"/><g font-family="Segoe UI,sans-serif" text-anchor="middle"><text x="196.5" y="38" font-size="12.5" font-weight="700" fill="${t < SHOT_HOLD_MS ? '#ECCB5B' : '#9B82D4'}">${panel[0]}</text><text x="196.5" y="66" font-size="${panel[1].startsWith('Day') ? 26 : 19}" font-weight="800" fill="#fff">${panel[1]}</text><text x="196.5" y="84" font-size="13" fill="#8C8C94">${panel[2]}</text></g></svg>`;
      const html = path.join(DIR, `.shot-${process.pid}.html`);
      fs.writeFileSync(html, `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#1A1A1B}svg{display:block}</style>${svg}`);
      const prof = path.join(tmp, `profile-${process.pid}`);
      const out = path.join(outDir, `shot-${course === 'marathon' ? '' : course + '-'}${name}.png`);
      try {
        execFileSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', `--user-data-dir=${prof}`, '--force-device-scale-factor=2', '--window-size=393,620', '--virtual-time-budget=3000', `--screenshot=${out}`, pathToFileURL(html).href], { stdio: 'ignore', timeout: 60000 });
      } finally { fs.rmSync(html, { force: true }); fs.rmSync(prof, { recursive: true, force: true }); }
      console.log(`${course} shot ${name} (t=${Math.round(t)}ms, focus ${f.toFixed(2)}, scale ${cam.scale.toFixed(3)}) -> ${out}`);
    }
  }
  process.exit(0);
}

// --fix: the review set (focus = today, +3, +8, the meet day, and a road without a meet) -> png-travel/fix-{course}-{n}.png,
// with realistic label sizes (the same box formula as dayVisuals.ts) and a label/pin collision report.
if (args.includes('--fix')) {
  const FT = Number(opt('--today') ?? 10), FM = Number(opt('--meet') ?? 32);
  const TITLES = ['Remembering Your Why', 'Building Your Pre-Race Routine', 'Cue Words', 'Set Your Week', 'Key Workout Plan', 'Reframe Practice', 'End of Week Reflection', 'Night Before Race Check-in', 'Breathing Reset', 'Free day'];
  const wrap = t => { if (t.length <= 15) return [t]; const sp = []; for (let i = 0; i < t.length; i++) if (t[i] === ' ') sp.push(i); let b = sp[0]; for (const i of sp) if (Math.abs(i - t.length / 2) < Math.abs(b - t.length / 2)) b = i; return [t.slice(0, b), t.slice(b + 1)]; };
  const mkSpecs = (count, meet, sides) => Array.from({ length: count }, (_, i) => {
    const isMeet = i === meet, title = isMeet ? 'Riverfront Marathon' : TITLES[i % TITLES.length];
    const lines = wrap(title), eb = isMeet ? 'RACE · JAN 31 14d' : i === FT ? 'TODAY · 3 MIN' : i < FT ? 'Mindset · 3 min' : 'WEDNESDAY · 3 MIN';
    const w = Math.min(150, Math.max((eb.length + 1) * 6.9, ...lines.map(l => l.length * 7.4)) + (i < FT ? 14 : 0));
    return { i, pref: sides === 'alt' ? (i % 2 ? 'L' : 'R') : isMeet ? 'L' : 'R', w, h: 16 + lines.length * 17, lines, eb, title };
  });
  const rectsOf = (frames, specs) => {
    const L = [], P = [];
    for (const fr of frames) {
      if (fr.pe > 0.3) { const pw = 40 * fr.s, ph = 52 * fr.s; P.push({ i: fr.i, x0: fr.x - pw / 2, x1: fr.x + pw / 2, y0: fr.y - ph, y1: fr.y }); }
      const l = fr.label, sp = specs.get(fr.i);
      if (l && sp && l.opacity > 0.3) { const w = sp.w * l.scale, h = sp.h * l.scale, x0 = l.side === 'L' ? l.left + 150 - w : l.left; L.push({ i: fr.i, x0, x1: x0 + w, y0: l.top, y1: l.top + h }); }
    }
    return { L, P };
  };
  const hit = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
  for (const course of (courses.length ? courses : ['marathon', 'track', 'xc'])) {
    const model = R(`./models/${course}`).default;
    const geo = createGeometry(model);
    const world = createWorld(S, geo, createAssets(S, model));
    // every focus position (quarter days), with and without a meet: labels never overlap each other or any pin
    for (const meet of [FM, null]) {
      const count = (meet ?? 39) + 1, specArr = mkSpecs(count, meet, model.label.sides);
      let n = 0, bad = 0;
      for (let f = 0; f <= count - 1; f += 0.25) {
        const layout = new StopsLayout(geo, specArr, count, meet != null);
        layout.settle(f);
        const { L, P } = rectsOf(layout.update(f), layout.specs);
        n++;
        let b = 0;
        for (let a = 0; a < L.length; a++) {
          for (let c2 = a + 1; c2 < L.length; c2++) if (hit(L[a], L[c2])) b++;
          for (const p of P) if (hit(L[a], p)) b++;
        }
        if (b) { bad++; console.log(`  ! ${course} meet=${meet} focus ${f}: ${b} collision(s)`); }
      }
      console.log(`sweep ${course} meet=${meet}: ${n} focus positions, ${bad} with collisions`);
    }
    const scenarios = [['0', FT, FM], ['3', FT + 3, FM], ['8', FT + 8, FM], ['meet', FM, FM], ['nomeet', FT + 3, null], ['past', FT - 4, FM]];
    for (const [name, f, meet] of scenarios) {
      const count = (meet ?? 39) + 1;
      const specArr = mkSpecs(count, meet, model.label.sides);
      const layout = new StopsLayout(geo, specArr, count, meet != null);
      layout.settle(f);
      const pic = world.draw(f, { today: FT, meet });
      const frames = layout.update(f);
      const { L, P } = rectsOf(frames, layout.specs);
      let bad = 0;
      for (let a = 0; a < L.length; a++) {
        for (let b = a + 1; b < L.length; b++) if (hit(L[a], L[b])) { bad++; console.log(`  ! labels ${L[a].i}/${L[b].i} overlap`); }
        for (const p of P) if (hit(L[a], p)) { bad++; console.log(`  ! label ${L[a].i} over pin ${p.i}`); }
      }
      const pins = frames.map(fr => {
        const cx = fr.x, cy = fr.y - 24 * fr.s * 1.3;
        const col = fr.i === meet ? '#ECCB5B' : fr.i <= FT ? '#7059B8' : '#6B6B73';
        let s = `<g opacity="${fr.pe}"><ellipse cx="${fr.x}" cy="${fr.y}" rx="${14 * fr.s * 1.3}" ry="${7 * fr.s * 1.3}" fill="#111114"/><path d="M${cx} ${fr.y}L${cx - 20 * fr.s * 1.3} ${cy}A${20 * fr.s * 1.3} ${20 * fr.s * 1.3} 0 1 1 ${cx + 20 * fr.s * 1.3} ${cy}Z" fill="${col}" stroke="#222" stroke-width="1"/><text x="${cx}" y="${cy + 4}" font-size="${12 * fr.s * 1.3}" fill="#fff" text-anchor="middle" font-family="sans-serif">${fr.i - FT}</text></g>`;
        const l = fr.label, sp = layout.specs.get(fr.i);
        if (l && sp && l.opacity > 0.02) {
          const right = l.side === 'L', x = right ? l.left + 150 : l.left, anc = right ? 'end' : 'start';
          s += `<g opacity="${l.opacity}" transform="translate(${x} ${l.top}) scale(${l.scale})"><rect x="${right ? -sp.w : 0}" y="0" width="${sp.w}" height="${sp.h}" fill="none" stroke="#ffffff30"/><text x="0" y="11" font-family="Segoe UI,sans-serif" font-size="10.5" font-weight="700" fill="#9B82D4" text-anchor="${anc}">${sp.eb}</text>${sp.lines.map((t, n) => `<text x="0" y="${27 + n * 17}" font-family="Segoe UI,sans-serif" font-size="14" font-weight="600" fill="#ECECF2" text-anchor="${anc}">${t}</text>`).join('')}</g>`;
          if (l.tick) s += `<line x1="${right ? l.left + 158 : l.left - 8}" y1="${l.top + 14 * l.scale}" x2="${right ? l.left + 158 + l.tick * l.scale : l.left - 8 - l.tick * l.scale}" y2="${l.top + 14 * l.scale}" stroke="#9B82D4" stroke-opacity=".6"/>`;
        }
        return s;
      }).join('');
      const ring = `<ellipse cx="${geo.cx(geo.Y(0))}" cy="${geo.Y(0)}" rx="30" ry="15" fill="#7059B833" stroke="#9B82D4" stroke-opacity=".7"/>`;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="393" height="574" viewBox="0 0 393 574"><rect width="393" height="574" fill="#1A1A1B"/>${nested(model.bgSvg)}${model.roadSvg ? nested(model.roadSvg) : ''}${pic.frag}${ring}${pins}<rect y="393" width="393" height="181" fill="#252526" fill-opacity=".92"/></svg>`;
      const html = path.join(DIR, `.fix-${process.pid}.html`);
      fs.writeFileSync(html, `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#1A1A1B}svg{display:block}</style>${svg}`);
      const prof = path.join(tmp, `profile-${process.pid}`);
      const out = path.join(outDir, `fix-${course}-${name}.png`);
      try {
        execFileSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', `--user-data-dir=${prof}`, '--force-device-scale-factor=2', '--window-size=393,574', '--virtual-time-budget=3000', `--screenshot=${out}`, pathToFileURL(html).href], { stdio: 'ignore', timeout: 60000 });
      } finally { fs.rmSync(html, { force: true }); fs.rmSync(prof, { recursive: true, force: true }); }
      console.log(`${course} ${name} (focus ${f}, meet ${meet}): ${L.length} labels, ${bad} collisions -> ${out}`);
    }
  }
  process.exit(0);
}

// --v3: first / mid / meet-3 / meet / end frames per course -> png-travel/v3-{course}-{name}.png, rendered like the app:
// static art + moving art + the purple today ring, the meet's gold glow, pins and labels (meet label larger, gold),
// a docked card from y = 393. Reports label/label and label/pin collisions.
//   node verify-travel.mjs --v3 [course] [--only meet]   (today = 7, meet = 31)
if (args.includes('--v3')) {
  const FT = 7, FM = 31, CARD = 393;
  const TITLES = ['Remembering Your Why', 'Building Your Pre-Race Routine', 'Cue Words', 'Set Your Week', 'Key Workout Plan', 'Reframe Practice', 'End of Week Reflection', 'Night Before Race Check-in', 'Breathing Reset', 'Free day'];
  const MEETS = { marathon: ['RACE DAY · JAN 31', 'Riverfront Marathon'], track: ['MEET · JAN 30', 'Northside Indoor Invite'], xc: ['MEET · OCT 3', 'Lakeside Invitational'] };
  const wrap = t => { if (t.length <= 15) return [t]; const sp = []; for (let i = 0; i < t.length; i++) if (t[i] === ' ') sp.push(i); let b = sp[0]; for (const i of sp) if (Math.abs(i - t.length / 2) < Math.abs(b - t.length / 2)) b = i; return [t.slice(0, b), t.slice(b + 1)]; };
  const BOX = 150, MBOX = 190;
  const only = opt('--only');
  const sceneList = opt('--f') ? opt('--f').split(',').map(v => ['f' + v, Number(v)]) : [['first', 0], ['mid', Math.round((FT + FM) / 2)], ['meet-3', FM - 3], ['meet', FM], ['end', FM + 1.0]];
  for (const course of (courses.length ? courses : ['marathon', 'track', 'xc'])) {
    const model = R(`./models/${course}`).default;
    const geo = createGeometry(model);
    const world = createWorld(S, geo, createAssets(S, model));
    const [mTag, mName] = MEETS[course];
    const specs = Array.from({ length: FM + 1 }, (_, i) => {
      const isMeet = i === FM;
      const lines = wrap(isMeet ? mName : TITLES[i % TITLES.length]);
      const eb = isMeet ? mTag + ' 24d' : i === FT ? 'TODAY · 3 MIN' : i < FT ? 'Mindset · 3 min' : 'WEDNESDAY · 3 MIN';
      const w = isMeet ? Math.min(MBOX, Math.max((eb.length + 1) * 8.1, ...lines.map(l => l.length * 9.6))) : Math.min(BOX, Math.max((eb.length + 1) * 6.9, ...lines.map(l => l.length * 7.4)) + (i < FT ? 14 : 0));
      const h = isMeet ? 14 + 3 + lines.length * 21 : 13 + 3 + lines.length * 17;
      return { i, pref: model.label.sides === 'alt' ? (i % 2 ? 'L' : 'R') : isMeet ? 'L' : 'R', w, h, boxW: isMeet ? MBOX : BOX, meet: isMeet, lines, eb, isMeet };
    });
    for (const [name, f] of sceneList) {
      if (only && only !== name) continue;
      const layout = new StopsLayout(geo, specs, FM + 1, true);
      layout.settle(f);
      const pic = world.draw(f, { today: FT, meet: FM });
      const frames = layout.update(f, CARD - 4);
      const L = [], P = [];
      for (const fr of frames) {
        if (fr.pe > 0.3) { const pw = 40 * fr.s, ph = 52 * fr.s; P.push({ i: fr.i, x0: fr.x - pw / 2, x1: fr.x + pw / 2, y0: fr.y - ph, y1: fr.y }); }
        const l = fr.label, sp = layout.specs.get(fr.i);
        if (l && sp && l.opacity > 0.3) { const w = sp.w * l.scale, h = sp.h * l.scale, x0 = l.side === 'L' ? l.left + l.boxW - w : l.left; L.push({ i: fr.i, x0, x1: x0 + w, y0: l.top, y1: l.top + h }); }
      }
      const hit = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
      let bad = 0;
      for (let a = 0; a < L.length; a++) {
        for (let b = a + 1; b < L.length; b++) if (hit(L[a], L[b])) { bad++; console.log(`  ! labels ${L[a].i}/${L[b].i} overlap`); }
        for (const p of P) if (hit(L[a], p)) { bad++; console.log(`  ! label ${L[a].i} over pin ${p.i}`); }
      }
      let glow = '';
      const mf = frames.find(x => x.i === FM);
      if (mf && mf.pe > 0.02) {
        const ew = 52 * mf.s * 1.5, eh = ew / 2, disc = (sc2, a) => `<ellipse cx="${mf.x}" cy="${mf.y}" rx="${ew * sc2 / 2}" ry="${eh * sc2 / 2}" fill="rgba(236,203,91,${a})"/>`;
        glow = `<g opacity="${mf.pe}">${disc(2.1, 0.05)}${disc(1.55, 0.08)}${disc(1, 0.14)}<ellipse cx="${mf.x}" cy="${mf.y}" rx="${ew * 1.07 / 2}" ry="${eh * 1.07 / 2}" fill="none" stroke="rgba(236,203,91,0.6)" stroke-width="1.2"/></g>`;
      }
      const pins = frames.map(fr => {
        const sp = layout.specs.get(fr.i), isM = fr.i === FM;
        const R2 = 20 * fr.s * 1.3, cx = fr.x, cy = fr.y - 24 * fr.s * 1.3;
        const col = isM ? '#ECCB5B' : fr.i === FT ? '#7059B8' : fr.i < FT ? '#4A4A52' : '#6B6B73';
        let s = `<g opacity="${fr.pe}"><ellipse cx="${fr.x}" cy="${fr.y}" rx="${(isM ? 12 : 14) * fr.s * 1.3}" ry="${7 * fr.s * 1.3}" fill="#111114"/><path d="M${cx} ${fr.y}L${cx - R2} ${cy}A${R2} ${R2} 0 1 1 ${cx + R2} ${cy}Z" fill="${col}" stroke="#222" stroke-width="1"/>`;
        s += isM ? `<path d="M${cx - R2 * 0.22} ${cy + R2 * 0.45}V${cy - R2 * 0.5}M${cx - R2 * 0.22} ${cy - R2 * 0.45}h${R2 * 0.6}l${-R2 * 0.18} ${R2 * 0.22}l${R2 * 0.18} ${R2 * 0.22}h${-R2 * 0.6}" fill="#3B2F0A" stroke="#3B2F0A" stroke-width="${R2 * 0.1}"/>` : `<text x="${cx}" y="${cy + 4}" font-size="${12 * fr.s * 1.3}" fill="#fff" text-anchor="middle" font-family="sans-serif">${fr.i - FT}</text>`;
        s += '</g>';
        const l = fr.label;
        if (l && sp && l.opacity > 0.02) {
          const right = l.side === 'L', x = right ? l.left + l.boxW : l.left, anc = right ? 'end' : 'start';
          const dim = fr.i < FT ? 0.68 : fr.i > FT + 1 ? 0.84 : 1;
          const fe = isM ? 11.5 : 10.5, ft = isM ? 17 : 14, lh = isM ? 21 : 17, y0 = isM ? 12 : 11, yt = isM ? 32 : 27;
          s += `<g opacity="${l.opacity * dim}" transform="translate(${x} ${l.top}) scale(${l.scale})"><rect x="${right ? -sp.w : 0}" y="0" width="${sp.w}" height="${sp.h}" fill="none" stroke="#ffffff1a"/><text x="0" y="${y0}" font-family="Segoe UI,sans-serif" font-size="${fe}" font-weight="${isM ? 800 : 700}" letter-spacing="${isM ? 0.8 : 0.5}" fill="${isM ? '#ECCB5B' : '#9B82D4'}" text-anchor="${anc}">${sp.eb}</text>${sp.lines.map((t, n) => `<text x="0" y="${yt + n * lh}" font-family="Segoe UI,sans-serif" font-size="${ft}" font-weight="${isM ? 800 : 600}" fill="#ECECF2" text-anchor="${anc}">${t}</text>`).join('')}</g>`;
          if (l.tick) s += `<line x1="${right ? l.left + l.boxW + 8 * l.scale : l.left - 8 * l.scale}" y1="${l.top + 14 * l.scale}" x2="${right ? l.left + l.boxW + 8 * l.scale + l.tick * l.scale : l.left - 8 * l.scale - l.tick * l.scale}" y2="${l.top + 14 * l.scale}" stroke="#9B82D4" stroke-opacity=".6"/>`;
        }
        return s;
      }).join('');
      const ring = `<ellipse cx="${geo.cx(geo.Y(0))}" cy="${geo.Y(0)}" rx="30" ry="15" fill="#7059B833" stroke="#9B82D4" stroke-opacity=".7"/>`;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="393" height="574" viewBox="0 0 393 574"><rect width="393" height="574" fill="#1A1A1B"/>${nested(model.bgSvg)}${model.roadSvg ? nested(model.roadSvg) : ''}${pic.frag}${ring}${glow}${pins}<rect y="${CARD}" width="393" height="${574 - CARD}" fill="#252526" fill-opacity="0.9"/><path d="M0 ${CARD}H393" stroke="#fff" stroke-opacity=".25" stroke-dasharray="3 3"/></svg>`;
      const html = path.join(DIR, `.v3-${process.pid}.html`);
      fs.writeFileSync(html, `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#1A1A1B}svg{display:block}</style>${svg}`);
      const prof = path.join(tmp, `profile-${process.pid}`);
      const out = path.join(outDir, `${opt('--tag') ?? 'v3'}-${course}-${name}.png`);
      try {
        execFileSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', `--user-data-dir=${prof}`, '--force-device-scale-factor=2', '--window-size=393,574', '--virtual-time-budget=3000', `--screenshot=${out}`, pathToFileURL(html).href], { stdio: 'ignore', timeout: 60000 });
      } finally { fs.rmSync(html, { force: true }); fs.rmSync(prof, { recursive: true, force: true }); }
      console.log(`${course} ${name} (focus ${f}): ${L.length} labels, ${bad} collisions -> ${out}`);
    }
    // label/pin collisions at every quarter day, with the meet, to the rubber-band end
    let n = 0, badN = 0;
    for (let f = 0; f <= FM + 1.1; f += 0.25) {
      const layout = new StopsLayout(geo, specs, FM + 1, true);
      layout.settle(f);
      const frames = layout.update(f, CARD - 4);
      const L = [], P = [];
      for (const fr of frames) {
        if (fr.pe > 0.3) { const pw = 40 * fr.s, ph = 52 * fr.s; P.push({ i: fr.i, x0: fr.x - pw / 2, x1: fr.x + pw / 2, y0: fr.y - ph, y1: fr.y }); }
        const l = fr.label, sp = layout.specs.get(fr.i);
        if (l && sp && l.opacity > 0.3) { const w = sp.w * l.scale, h = sp.h * l.scale, x0 = l.side === 'L' ? l.left + l.boxW - w : l.left; L.push({ i: fr.i, x0, x1: x0 + w, y0: l.top, y1: l.top + h }); }
      }
      n++;
      let b = 0;
      for (let a = 0; a < L.length; a++) { for (let c2 = a + 1; c2 < L.length; c2++) if (hit0(L[a], L[c2])) b++; for (const p of P) if (hit0(L[a], p)) b++; }
      if (b) { badN++; console.log(`  ! ${course} focus ${f}: ${b} collision(s)`); }
    }
    console.log(`sweep ${course}: ${n} focus positions, ${badN} with collisions`);
  }
  process.exit(0);
}
function hit0(a, b) { return a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0; }

for (const course of (courses.length ? courses : ['marathon', 'track', 'xc'])) {
  const model = R(`./models/${course}`).default;
  const geo = createGeometry(model);
  const assets = createAssets(S, model);
  const world = createWorld(S, geo, assets);
  const specs = Array.from({ length: COUNT }, (_, i) => ({ i, pref: i % 2 ? 'L' : 'R', w: 100, h: 40 }));
  for (const d of DAYS) {
    const f = Math.min(COUNT - 1, TODAY + d);
    const layout = new StopsLayout(geo, specs, COUNT, MEET != null);
    layout.settle(f);
    const t0 = performance.now();
    let pic;
    for (let k = 0; k < 20; k++) pic = world.draw(f, { today: TODAY, meet: MEET });
    const ms = ((performance.now() - t0) / 20).toFixed(2);
    const frames = layout.update(f);
    const pins = frames.map(fr => {
      const cx = fr.x, cy = fr.y - 24 * fr.s * 1.3;
      const col = fr.i === MEET ? '#ECCB5B' : fr.i < TODAY ? '#7059B8' : fr.i === TODAY ? '#7059B8' : '#6B6B73';
      let s = `<g opacity="${fr.pe}"><ellipse cx="${fr.x}" cy="${fr.y}" rx="${14 * fr.s * 1.3}" ry="${7 * fr.s * 1.3}" fill="#111114"/><path d="M${cx} ${fr.y}L${cx - 20 * fr.s * 1.3} ${cy}A${20 * fr.s * 1.3} ${20 * fr.s * 1.3} 0 1 1 ${cx + 20 * fr.s * 1.3} ${cy}Z" fill="${col}" stroke="#222" stroke-width="1"/><text x="${cx}" y="${cy + 4}" font-size="${12 * fr.s * 1.3}" fill="#fff" text-anchor="middle" font-family="sans-serif">${fr.i - TODAY}</text></g>`;
      if (fr.label && fr.label.opacity > 0.02) {
        const l = fr.label, side = l.side;
        s += `<g opacity="${l.opacity}"><rect x="${l.left + (side === 'L' ? 150 - 100 * l.scale : 0)}" y="${l.top}" width="${100 * l.scale}" height="${40 * l.scale}" fill="#ffffff22" stroke="#fff4"/></g>`;
        if (l.tick) s += `<line x1="${side === 'R' ? l.left - 8 : l.left + 158}" y1="${l.top + 14 * l.scale}" x2="${side === 'R' ? l.left - 8 - l.tick * l.scale : l.left + 158 + l.tick * l.scale}" y2="${l.top + 14 * l.scale}" stroke="#9B82D4"/>`;
      }
      return s;
    }).join('');
    const ring = `<ellipse cx="${geo.cx(geo.Y(0))}" cy="${geo.Y(0)}" rx="30" ry="15" fill="#7059B833" stroke="#9B82D4" stroke-opacity=".7"/>`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="393" height="574" viewBox="0 0 393 574"><rect width="393" height="574" fill="#1A1A1B"/>${nested(model.bgSvg)}${model.roadSvg ? nested(model.roadSvg) : ''}${pic.frag}${ring}${pins}<rect y="393" width="393" height="181" fill="#252526" fill-opacity=".92"/></svg>`;
    const html = path.join(DIR, `.frame-${process.pid}.html`);
    fs.writeFileSync(html, `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#1A1A1B}svg{display:block}</style>${svg}`);
    const prof = path.join(tmp, `profile-${process.pid}`);
    const out = path.join(outDir, `frame-${course}-${NO_MEET ? 'nomeet-' : ''}${d}.png`);
    try {
      execFileSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', `--user-data-dir=${prof}`,
        '--force-device-scale-factor=2', '--window-size=393,574', '--virtual-time-budget=3000', `--screenshot=${out}`, pathToFileURL(html).href], { stdio: 'ignore', timeout: 60000 });
    } finally { fs.rmSync(html, { force: true }); fs.rmSync(prof, { recursive: true, force: true }); }
    console.log(`${course} day+${d}: ${ms} ms/frame (JS, mock canvas) -> ${out}`);
  }
  // tap hit-test smoke check
  const layout = new StopsLayout(geo, specs, COUNT, MEET != null); layout.settle(TODAY);
  const fr = layout.update(TODAY), tomorrow = fr.find(x => x.i === TODAY + 1);
  console.log(`  ${course}: tap on tomorrow's pin -> day ${hitStop(fr, layout.specs, tomorrow.x, tomorrow.y - 20)}`);
}
