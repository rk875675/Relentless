// Headless check of the app's travel engine (mobile/components/road/travel/{geometry,world,stops}.ts) without a device:
// transpiles the TS with sucrase, runs it against a mock Skia that writes SVG, composes full frames (static art + the
// moving parts + simple pin markers) and renders them with headless Chrome into png-travel/frame-{course}-{day}.png.
// Usage: node verify-travel.mjs [course] [--days 0,3,12,25] [--meet 27] [--no-meet]
//        node verify-travel.mjs [course] --motion    motion-continuity check of every prop, pin and label (pass/fail table)
//        node verify-travel.mjs [course] --finish    the finish structures: stills finish-{course}-{approach,at}.png, video/finish-marathon.mp4 and the
//                                                    post / line alignment check (pass/fail; --video-all: a video per course)
//        node verify-travel.mjs [course] --video     30 fps scroll videos (video/travel-*.mp4) + stills (png-travel/v6-*.png)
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
let shaderId = 0;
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
  constructor() { this.color = '#000'; this.alpha = 1; this.style = 0; this.sw = 1; this.cap = 0; this.join = 0; }
  setAntiAlias() {} setColor(c) { this.color = c; } setAlphaf(a) { this.alpha = a; } setStyle(s) { this.style = s; }
  setStrokeCap(c) { this.cap = c; } setStrokeJoin(j) { this.join = j; } setStrokeWidth(w) { this.sw = w; }
  setShader(sh) { this.shader = sh; }
  attrs() {
    if (this.shader) return `fill="url(#${this.shader.id})"`; return this.style === 1 ? `fill="none" stroke="${this.color}" stroke-opacity="${this.alpha}" stroke-width="${this.sw.toFixed(3)}" stroke-linecap="${['butt', 'round', 'square'][this.cap]}" stroke-linejoin="${['miter', 'round', 'bevel'][this.join]}"` : `fill="${this.color}" fill-opacity="${this.alpha}"`; }
}
class Canvas {
  constructor() { this.frag = ''; this.stack = []; this.open = 0; }
  _g(attrs) { this.frag += `<g ${attrs}>`; if (this.stack.length) this.stack[this.stack.length - 1]++; else this.open++; }
  save() { this.stack.push(0); return this.stack.length; }
  restore() { const n = this.stack.pop(); this.frag += '</g>'.repeat(n); }
  saveLayer(paint) { this.stack.push(0); this._g(`opacity="${paint.alpha}"`); }
  translate(x, y) { this._g(`transform="translate(${x} ${y})"`); }
  scale(x, y) { this._g(`transform="scale(${x} ${y})"`); }
  skew(sx, sy) { this._g(`transform="matrix(1 ${sy} ${sx} 1 0 0)"`); }
  clipPath(p) { const id = 'c' + ++clipId; this.frag += `<clipPath id="${id}"><path d="${p.d}"/></clipPath>`; this._g(`clip-path="url(#${id})"`); }
  drawPath(p, paint) { this.frag += `<path d="${p.d}" ${paint.attrs()}/>`; }
  drawCircle(x, y, r, paint) {
    const sh = paint.shader;
    const stop = ([o, c]) => { const m = c.match(/rgba\((\d+),(\d+),(\d+),([\d.]+)\)/); return `<stop offset="${o}" stop-color="rgb(${m[1]},${m[2]},${m[3]})" stop-opacity="${m[4]}"/>`; };
    this.frag += (sh ? `<defs><radialGradient id="${sh.id}">${sh.stops.map(stop).join('')}</radialGradient></defs>` : '') + `<circle cx="${x}" cy="${y}" r="${r}" ${paint.attrs()}/>`;
  }
  drawRect(r, paint) { this.frag += `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" ${paint.attrs()}/>`; }
  drawSvg(dom) { this.frag += dom.svg.replace(/^<svg /, '<svg x="0" y="0" '); }   // sizes passed by the app always equal the svg's own width/height
  drawPicture(pic) { this.frag += pic.frag; }
  finish() { return { frag: this.frag + '</g>'.repeat(this.open) }; }
}
const Skia = {
  PictureRecorder: () => { let c = null; return { beginRecording: () => (c = new Canvas()), finishRecordingAsPicture: () => c.finish() }; },
  Paint: () => new Paint(),
  Path: { Make: () => new Path(), MakeFromSVGString: d => new Path(d) },
  SVG: { MakeFromString: svg => ({ svg }) },
  XYWHRect: (x, y, w, h) => ({ x, y, w, h, setXYWH(a, b, c, d) { this.x = a; this.y = b; this.w = c; this.h = d; } }),
  Color: c => c,
  Shader: { MakeRadialGradient: (_c, _r, colors, pos) => ({ id: 'rg' + ++shaderId, stops: colors.map((c, i) => [pos[i], c]) }) },
};
const S = { Skia, TileMode: { Clamp: 0 }, PaintStyle: { Fill: 0, Stroke: 1 }, StrokeCap: { Butt: 0, Round: 1 }, StrokeJoin: { Miter: 0, Round: 1 }, ClipOp: { Intersect: 1 } };

/* ---- frames */
const chrome = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find(p => fs.existsSync(p));
const outDir = path.join(DIR, 'png-travel');
fs.mkdirSync(outDir, { recursive: true });
const TODAY = 2, MEET = NO_MEET ? null : Number(opt('--meet') ?? 27), COUNT = (MEET ?? 9) + 1;
const nested = svg => svg.replace(/^<svg /, '<svg x="0" y="0" ');

/* ======================================================================================================================
 * --motion  : motion-continuity check of every prop, pin and label (the pure engine, no Chrome)
 * --video   : 30 fps video of a smooth scroll today -> meet -> today per course (video/travel-{course}.mp4) and the
 *             stills png-travel/v6-{course}-{first,mid,meet}.png, rendered frame by frame through headless Chrome (CDP)
 * Scenario for both: today = day 7, meet = day 31; the road is dragged at 1/60 day per frame (a slow thumb: 1 day/s).
 * ==================================================================================================================== */
const MFT = 7, MFM = 31, MCARD = 393, MCARD_INSET = 18, SW = 393, SH = 574;
const MTITLES = ['Remembering Your Why', 'Building Your Pre-Race Routine', 'Cue Words', 'Set Your Week', 'Key Workout Plan', 'Reframe Practice', 'End of Week Reflection', 'Night Before Race Check-in', 'Breathing Reset', 'Free day'];
const MMEETS = { marathon: ['RACE DAY · JAN 31', 'Riverfront Marathon'], track: ['MEET · JAN 30', 'Northside Indoor Invite'], xc: ['MEET · OCT 3', 'Lakeside Invitational'] };
const mWrap = t => { if (t.length <= 15) return [t]; const sp = []; for (let i = 0; i < t.length; i++) if (t[i] === ' ') sp.push(i); let b = sp[0]; for (const i of sp) if (Math.abs(i - t.length / 2) < Math.abs(b - t.length / 2)) b = i; return [t.slice(0, b), t.slice(b + 1)]; };
const { placePin, placeLabel, pinLayoutScale, labelLayoutScale, snapPx, focusAmount, BUMP } = R('./stops');

function loadCourse(course) {
  const model = R(`./models/${course}`).default;
  const geo = createGeometry(model);
  const world = createWorld(S, geo, createAssets(S, model));
  return { course, model, geo, world };
}

/** The same label boxes dayVisuals.ts builds for a road with today = MFT and a meet at MFM. */
function makeSpecs(model, course) {
  return Array.from({ length: MFM + 1 }, (_, i) => {
    const isMeet = i === MFM;
    const [mTag, mName] = MMEETS[course];
    const lines = mWrap(isMeet ? mName : MTITLES[i % MTITLES.length]);
    const eb = isMeet ? mTag + ' 24d' : i === MFT ? 'TODAY · 3 MIN' : i < MFT ? 'Mindset · 3 min' : 'WEDNESDAY · 3 MIN';
    const w = isMeet ? Math.min(190, Math.max((eb.length + 1) * 8.1, ...lines.map(l => l.length * 9.6))) : Math.min(150, Math.max((eb.length + 1) * 6.9, ...lines.map(l => l.length * 7.4)) + (i < MFT ? 14 : 0));
    const h = isMeet ? 14 + 3 + lines.length * 21 : 13 + 3 + lines.length * 17;
    return { i, pref: model.label.sides === 'alt' ? (i % 2 ? 'L' : 'R') : isMeet ? 'L' : 'R', w, h, boxW: isMeet ? 190 : 150, meet: isMeet, lines, eb, isMeet };
  });
}

/** One whole frame of the app, as SVG: static art, moving art, today ring, meet glow, pins, labels, docked card. */
function composeSvg(C, specs, f, frames, pic, { card = true } = {}) {
  const { model, geo } = C;
  const meetFr = frames.find(x => x.i === MFM);
  let glow = '';
  if (meetFr && meetFr.pe > 0.02) {
    const ew = 52 * meetFr.s * 1.5, eh = ew / 2, disc = (sc2, a) => `<ellipse cx="${meetFr.x}" cy="${meetFr.y}" rx="${ew * sc2 / 2}" ry="${eh * sc2 / 2}" fill="rgba(236,203,91,${a})"/>`;
    glow = `<g opacity="${meetFr.pe}">${disc(2.1, 0.05)}${disc(1.55, 0.08)}${disc(1, 0.14)}<ellipse cx="${meetFr.x}" cy="${meetFr.y}" rx="${ew * 1.07 / 2}" ry="${eh * 1.07 / 2}" fill="none" stroke="rgba(236,203,91,0.6)" stroke-width="1.2"/></g>`;
  }
  const pins = frames.map(fr => {
    const sp = specs[fr.i], isM = fr.i === MFM;
    const col = isM ? '#ECCB5B' : fr.i === MFT ? '#7059B8' : fr.i < MFT ? '#322854' : '#2E2E33';
    const stk = isM ? '#B8982F' : fr.i < MFT ? '#7059B8' : '#55555E';
    let s = `<g opacity="${fr.pe.toFixed(3)}"><ellipse cx="${fr.x}" cy="${fr.y}" rx="${15.6 * fr.sg}" ry="${7.8 * fr.sg}" fill="#111114" fill-opacity="${(0.88 * (1 - 0.22 * fr.h)).toFixed(3)}"/><g transform="translate(${fr.x} ${fr.y - fr.lift}) scale(${fr.s})"><path d="M0 0L-19.4 -21.7A26 26 0 1 1 19.4 -21.7Z" fill="${col}" stroke="${stk}" stroke-width="1.6"/>`;
    s += isM
      ? `<path d="M-9 -26V-52M-9 -52h19l-5 7l5 7h-19" fill="#3B2F0A" stroke="#3B2F0A" stroke-width="3" stroke-linejoin="round"/>`
      : fr.i === MFT ? `<path d="M-6 -50v22l17 -11z" fill="#fff"/>` : `<text x="0" y="-33" font-size="18" fill="#fff" fill-opacity=".85" text-anchor="middle" font-family="Segoe UI,sans-serif" font-weight="600">${fr.i - MFT}</text>`;
    s += '</g></g>';
    const l = fr.label;
    if (l && l.opacity > 0.015) {
      const right = l.side === 'L', ax = right ? l.left + l.boxW : l.left, anc = right ? 'end' : 'start';
      const dim = fr.i < MFT ? 0.68 : fr.i > MFT + 1 ? 0.84 : 1;
      const fe = isM ? 11.5 : 10.5, ft = isM ? 17 : 14, lh = isM ? 21 : 17, y0 = isM ? 12 : 11, yt = isM ? 32 : 27;
      s += `<g opacity="${(l.opacity * dim).toFixed(3)}" transform="translate(${ax} ${l.top}) scale(${l.scale})"><text x="0" y="${y0}" font-family="Segoe UI,sans-serif" font-size="${fe}" font-weight="${isM ? 800 : 700}" letter-spacing="${isM ? 0.8 : 0.5}" fill="${isM ? '#ECCB5B' : '#9B82D4'}" text-anchor="${anc}" style="paint-order:stroke" stroke="#000" stroke-opacity=".5" stroke-width="2">${sp.eb}</text>${sp.lines.map((t, n) => `<text x="0" y="${yt + n * lh}" font-family="Segoe UI,sans-serif" font-size="${ft}" font-weight="${isM ? 800 : 600}" fill="#ECECF2" text-anchor="${anc}" style="paint-order:stroke" stroke="#000" stroke-opacity=".5" stroke-width="2.4">${t}</text>`).join('')}</g>`;
      if (l.tickAlpha > 0.01) s += `<line x1="${right ? l.left + l.boxW + 8 * l.scale : l.left - 8 * l.scale}" y1="${l.top + 14 * l.scale}" x2="${right ? l.left + l.boxW + 8 * l.scale + l.tick * l.scale : l.left - 8 * l.scale - l.tick * l.scale}" y2="${l.top + 14 * l.scale}" stroke="#9B82D4" stroke-opacity="${(0.6 * l.opacity * l.tickAlpha).toFixed(3)}"/>`;
    }
    return s;
  }).join('');
  const ring = '';
  const cardSvg = card ? `<rect x="${MCARD_INSET}" y="${MCARD}" width="${SW - 2 * MCARD_INSET}" height="${SH - MCARD + 30}" rx="18" fill="#222225" stroke="#ffffff22"/><text x="${SW / 2}" y="${MCARD + 34}" font-family="Segoe UI,sans-serif" font-size="12" font-weight="700" fill="#9B82D4" text-anchor="middle" letter-spacing=".5">${f >= MFM - 0.5 ? 'RACE DAY' : 'DAY ' + (Math.round(f) - MFT + 1)}</text><text x="${SW / 2}" y="${MCARD + 60}" font-family="Segoe UI,sans-serif" font-size="19" font-weight="700" fill="#ECECF2" text-anchor="middle">${mWrap(Math.round(f) >= MFM ? MMEETS[C.course][1] : MTITLES[Math.round(f) % MTITLES.length])[0]}</text>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SW}" height="${SH}" viewBox="0 0 ${SW} ${SH}"><rect width="${SW}" height="${SH}" fill="#1A1A1B"/>${nested(model.bgSvg)}${model.roadSvg ? nested(model.roadSvg) : ''}${pic.frag}${ring}${glow}${pins}${cardSvg}</svg>`;
}

// two boxes overlap when the part they share is on screen and not behind the docked card (a few px, so a graze does not count)
const aabb = (a, b, m = 0.5) => {
  const x0 = Math.max(a.x0, b.x0) + m, x1 = Math.min(a.x1, b.x1) - m, y0 = Math.max(a.y0, b.y0) + m, y1 = Math.min(a.y1, b.y1) - m;
  return x0 < x1 && y0 < y1 && !hiddenBox({ x0: Math.max(0, x0), x1: Math.min(SW, x1), y0: Math.max(0, y0), y1: Math.min(SH, y1) }, 1);
};
/** Entirely off screen, or entirely behind the docked card (which leaves an 18 px strip at each side). */
// (a sliver of a few px counts as hidden: a sprite slides in over the edge of the screen, it does not pop; on a bend the road
// sweeps sideways by 6 px a frame at 1 day/s, so that is the width of a sliver one frame can reveal)
const EDGE = 8;
const hiddenBox = (b, tol = EDGE) => b.x1 < tol || b.x0 > SW - tol || b.y0 > SH - tol || b.y1 < tol || (b.y0 >= MCARD - tol && b.x0 >= MCARD_INSET - tol && b.x1 <= SW - MCARD_INSET + tol);

function runMotion(course) {
  const C = loadCourse(course);
  const { model, geo, world } = C;
  const specs = makeSpecs(model, course);
  const dF = 1 / 60, DT = 1000 / 60;
  const L_PIN = pinLayoutScale(geo, false), L_PIN_M = pinLayoutScale(geo, true), L_LAB = labelLayoutScale(geo);
  const CFG = [{ k: 1, pr: 3 }, { k: 1.094, pr: 2 }];
  // speed limits taken from the model itself: the largest day -> row speed, and how far x can move per row
  let vmax = 0;
  for (let q = -6; q <= 6; q += 0.01) vmax = Math.max(vmax, Math.abs(geo.Y(q + 0.005) - geo.Y(q - 0.005)) / 0.01);
  let xSlope = 0;
  for (const r of model.rails) for (let i = 1; i < r.x.length; i++) xSlope = Math.max(xSlope, Math.abs(r.x[i] - r.x[i - 1]) / Math.max(0.2, Math.abs(r.y[i] - r.y[i - 1])));
  const res = {
    frames: 0, ids: new Set(), speed: 0, pathErr: 0, speedRatio: 0, accel: 0, scaleErr: 0, alphaStep: 0,
    pop: [], overlapPP: [], overlapPF: [], overlapFF: [], overlapStatic: [], labelProp: [],
    pinAccel: 0, pinScaleStep: 0, pinPlaceErr: 0, pinAlphaStep: 0, labAccel: 0, labScaleStep: 0, labSqueezeStep: 0, labPlaceErr: 0, labAlphaStep: 0, labFlipBad: [], labelOverlap: [], pinOverlap: [],
    meetFrames: 0,
  };
  // every category keeps its first few examples, the number of frames affected and the number of distinct pairs
  const note = (arr, msg, key = msg) => { if (arr.length < 6) arr.push(msg); arr.total = (arr.total ?? 0) + 1; (arr.pairs ??= new Set()).add(key); };
  const pl = { tx: 0, ty: 0, scale: 0, ox: 0, oy: 0 };
  for (const dir of [1, -1]) {
    const layout = new StopsLayout(geo, specs, MFM + 1, true);
    const f0 = dir > 0 ? -0.5 : MFM + 0.5;
    layout.settle(f0);
    let prev = new Map(), prev2 = new Map();
    const pinPrev = new Map(), pinPrev2 = new Map(), labPrev = new Map(), labPrev2 = new Map();
    for (let n = 0; ; n++) {
      const f = f0 + dir * n * dF;
      if (dir > 0 ? f > MFM + 0.5 : f < -0.5) break;
      res.frames++;
      const tl = { today: MFT, meet: MFM };
      const items = world.probe(f, tl);
      const cur = new Map();
      for (const it of items) { cur.set(it.id, it); res.ids.add(it.id); }
      // ---- every prop: stays on its ground path, smooth speed, smooth scale, smooth alpha, never pops
      for (const it of items) {
        const p0 = prev.get(it.id);
        if (!p0) {
          if (n > 0 && it.alpha > 0.06 && !hiddenBox(it)) note(res.pop, `f=${f.toFixed(3)} id ${it.id} appears at alpha ${it.alpha.toFixed(2)} (${it.x.toFixed(0)},${it.y.toFixed(0)})`);
          continue;
        }
        const a = geo.pt(geo.Y(p0.q), p0.k, [0, 0]), b = geo.pt(geo.Y(it.q), it.k, [0, 0]);
        const pdx = b[0] - a[0], pdy = b[1] - a[1], adx = it.x - p0.x, ady = it.y - p0.y;
        res.pathErr = Math.max(res.pathErr, Math.hypot(adx - pdx, ady - pdy));
        const mv = Math.hypot(adx, ady), pm = Math.hypot(pdx, pdy);
        if (mv > 0.3) res.speedRatio = Math.max(res.speedRatio, mv / Math.max(pm, 1e-6));
        res.speedRatio = Math.max(res.speedRatio, mv <= 0.3 ? 0 : 0);
        const q2 = prev2.get(it.id);
        if (q2) {
          // a path may turn (the road bends) but its speed must not spike: the change of velocity in one frame is bounded by
          // half the speed plus 2 px; anything beyond that is a jerk (a reversal, a jump, a fold in the lane)
          const ac = Math.hypot(it.x - 2 * p0.x + q2.x, it.y - 2 * p0.y + q2.y) - (0.5 * Math.hypot(it.x - p0.x, it.y - p0.y) + 2);
          if (ac > res.accel) { res.accel = ac; res.accelAt = `f=${f.toFixed(3)} #${it.id} at (${it.x.toFixed(1)},${it.y.toFixed(1)})`; }
          res.speed = Math.max(res.speed, Math.hypot(it.x - p0.x, it.y - p0.y));
        }
        const zp = geo.sc(geo.Y(it.q)) / geo.sc(geo.Y(p0.q));
        res.scaleErr = Math.max(res.scaleErr, Math.abs(it.z / p0.z - zp));
        res.alphaStep = Math.max(res.alphaStep, Math.abs(it.alpha - p0.alpha));
        void vmax; void xSlope;
      }
      for (const [id, p0] of prev) {
        if (!cur.has(id) && p0.alpha > 0.06 && !hiddenBox(p0)) note(res.pop, `f=${f.toFixed(3)} id ${id} vanishes at alpha ${p0.alpha.toFixed(2)} (${p0.x.toFixed(0)},${p0.y.toFixed(0)})`);
      }
      prev2 = prev; prev = cur;
      // ---- overlaps: prop-prop, prop-finish, finish-finish, prop-static detail
      const vis = items.filter(it => it.alpha >= 0.15 && !hiddenBox(it));
      for (let i = 0; i < vis.length; i++) {
        for (let j = i + 1; j < vis.length; j++) {
          const A = vis[i], B = vis[j];
          if (!aabb(A, B)) continue;
          const msg = `f=${f.toFixed(2)} ${A.kind}#${A.id} x ${B.kind}#${B.id} at (${A.x.toFixed(0)},${A.y.toFixed(0)})`;
          const key = `${A.id}x${B.id}`;
          if (A.kind === 'prop' && B.kind === 'prop') note(res.overlapPP, msg, key);
          else if (A.kind === 'finish' && B.kind === 'finish') note(res.overlapFF, msg, key);
          else note(res.overlapPF, msg, key);
        }
        for (const st of model.statics) if (aabb(vis[i], { x0: st[0], y0: st[1], x1: st[2], y1: st[3] })) note(res.overlapStatic, `f=${f.toFixed(2)} ${vis[i].kind}#${vis[i].id} over static [${st.map(Math.round)}]`);
      }
      // ---- pins and labels
      const frames = layout.update(f, MCARD - 4, DT);
      const P = [], Lb = [];
      for (const fr of frames) {
        const isM = fr.i === MFM, Lp = isM ? L_PIN_M : L_PIN;
        const pin = { i: fr.i, x0: fr.x - 26 * fr.s, x1: fr.x + 26 * fr.s, y0: fr.y - 65 * fr.s, y1: fr.y + 4 * fr.s };
        if (fr.pe > 0.3 && !hiddenBox(pin)) P.push(pin);
        const lab = fr.label, sp = specs[fr.i];
        if (lab && lab.opacity > 0.3) { const w = sp.w * lab.scale, h = sp.h * lab.scale, x0 = lab.side === 'L' ? lab.left + lab.boxW - w : lab.left; Lb.push({ i: fr.i, x0, x1: x0 + w, y0: lab.top, y1: lab.top + h }); }
        // pin: continuity of the exact frame and of the RN placement (layout once, transform scale <= 1, device-pixel positions)
        const pp = pinPrev.get(fr.i), pp2 = pinPrev2.get(fr.i);
        if (pp) {
          if (pp2) res.pinAccel = Math.max(res.pinAccel, Math.hypot(fr.x - 2 * pp.x + pp2.x, fr.y - 2 * pp.y + pp2.y) - (0.5 * Math.hypot(fr.x - pp.x, fr.y - pp.y) + 2));
          const r1 = Math.min(1, fr.s / Lp), r0 = Math.min(1, pp.s / Lp);
          const sOf = q => (40 * geo.Wq(q) / 52) * (isM ? 1.3 : 1) * (1 + BUMP * focusAmount(q));
          const predR = Math.abs(sOf(fr.q) - sOf(pp.q)) / Lp;
          res.pinScaleStep = Math.max(res.pinScaleStep, Math.abs(Math.abs(r1 - r0) - predR) + (r1 > 1 ? 1 : 0));
          res.pinAlphaStep = Math.max(res.pinAlphaStep, Math.abs(fr.pe - pp.pe));
          for (const { k, pr } of CFG) {
            placePin(fr.x, fr.y - fr.lift, fr.s, Lp, k, pr, pl);
            const left = pl.tx + pl.ox * (1 - pl.scale);
            res.pinPlaceErr = Math.max(res.pinPlaceErr, Math.abs(left * pr - Math.round(left * pr)), pl.scale > 1 ? 1 : 0);
            const pa = placePin(pp.x, pp.y - pp.lift, pp.s, Lp, k, pr, { tx: 0, ty: 0, scale: 0, ox: 0, oy: 0 });
            const dl = (pl.tx + pl.ox * (1 - pl.scale)) - (pa.tx + pa.ox * (1 - pa.scale));
            const expect = (fr.x - pp.x) * k - pl.ox * (pl.scale - pa.scale);
            res.pinPlaceErr = Math.max(res.pinPlaceErr, Math.abs(dl - expect) - 1 / pr);
          }
        }
        pinPrev2.set(fr.i, pp); pinPrev.set(fr.i, { x: fr.x, y: fr.y, s: fr.s, q: fr.q, pe: fr.pe, lift: fr.lift });
        // label
        const lp = labPrev.get(fr.i), lp2 = labPrev2.get(fr.i);
        if (lp) {
          if (lab.side !== lp.side && lab.opacity > 0.08 && lp.opacity > 0.08) note(res.labFlipBad, `f=${f.toFixed(3)} stop ${fr.i} flips ${lp.side}->${lab.side} at opacity ${lp.opacity.toFixed(2)}`);
          if (lab.side === lp.side) {
            if (lp2 && lp2.side === lp.side && lab.opacity > 0.05) {
              const ac = Math.hypot(lab.left - 2 * lp.left + lp2.left, lab.top - 2 * lp.top + lp2.top) - (0.5 * Math.hypot(lab.left - lp.left, lab.top - lp.top) + 2);
              if (ac > res.labAccel) { res.labAccel = ac; res.labAccelAt = `f=${f.toFixed(3)} stop ${fr.i} side ${lab.side} left ${lab.left.toFixed(1)} top ${lab.top.toFixed(1)}`; }
            }
            const r1 = Math.min(1, lab.scale / L_LAB), r0 = Math.min(1, lp.scale / L_LAB);
            const predR = Math.abs((40 * geo.Wq(fr.q) / 52) * 0.98 + 0.02 - ((40 * geo.Wq(lp.q) / 52) * 0.98 + 0.02)) / L_LAB;
            // the label's scale is the depth scale or, squeezed between the road and the screen edge, a shrink that follows the
            // road's edge: the first must match the depth prediction, the second must still change smoothly (no steps)
            const squeezed = lab.scale < (40 * geo.Wq(fr.q) / 52) * 0.98 + 0.02 - 1e-6 || lp.scale < (40 * geo.Wq(lp.q) / 52) * 0.98 + 0.02 - 1e-6;
            if (!squeezed) res.labScaleStep = Math.max(res.labScaleStep, Math.abs(Math.abs(r1 - r0) - predR) + (r1 > 1 ? 1 : 0));
            else if (lab.opacity > 0.3 && lp.opacity > 0.3) res.labSqueezeStep = Math.max(res.labSqueezeStep, Math.abs(r1 - r0));
            for (const { k, pr } of CFG) {
              placeLabel(lab, L_LAB, k, pr, pl);
              const left = pl.tx + pl.ox * (1 - pl.scale);
              res.labPlaceErr = Math.max(res.labPlaceErr, Math.abs(left * pr - Math.round(left * pr)), Math.abs(pl.ty * pr - Math.round(pl.ty * pr)), pl.scale > 1 ? 1 : 0);
            }
          }
          res.labAlphaStep = Math.max(res.labAlphaStep, Math.abs(lab.opacity - lp.opacity));
        }
        labPrev2.set(fr.i, lp); labPrev.set(fr.i, { side: lab.side, left: lab.left, top: lab.top, scale: lab.scale, q: fr.q, opacity: lab.opacity });
      }
      for (let a = 0; a < Lb.length; a++) {
        for (let b = a + 1; b < Lb.length; b++) if (aabb(Lb[a], Lb[b], 0)) note(res.labelOverlap, `f=${f.toFixed(2)} labels ${Lb[a].i}/${Lb[b].i}`);
        for (const p of P) if (aabb(Lb[a], p, 0)) note(res.pinOverlap, `f=${f.toFixed(2)} label ${Lb[a].i} over pin ${p.i}`);
        for (const it of vis) if (aabb(Lb[a], it, 1)) note(res.labelProp, `f=${f.toFixed(2)} label ${Lb[a].i} over ${it.kind}#${it.id}`);
      }
    }
  }
  return res;
}

function motionReport(course, r) {
  const ok = (cond) => (cond ? 'PASS' : 'FAIL');
  const cnt = a => a.total ?? 0;
  const rows = [
    ['props: stay on their ground path (max px error)', r.pathErr.toFixed(3), r.pathErr < 0.05],
    ['props: jerk beyond the path\'s own turning (max px/frame²)', Math.max(0, r.accel).toFixed(3), r.accel <= 0],
    ['props: fastest screen speed at 1 day/s (max px/frame)', r.speed.toFixed(2), r.speed < 16],
    ['props: scale follows the road width (max error)', r.scaleErr.toFixed(4), r.scaleErr < 0.003],
    ['props: opacity step per frame (max; the fog ramp at full speed)', r.alphaStep.toFixed(3), r.alphaStep < 0.2],
    ['props: pop-ins / pop-outs while visible', String(cnt(r.pop)), cnt(r.pop) === 0],
    ['overlap prop x prop', String(cnt(r.overlapPP)), cnt(r.overlapPP) === 0],
    ['overlap prop x finish dressing', String(cnt(r.overlapPF)), cnt(r.overlapPF) === 0],
    ['info: finish dressing x finish dressing (layered by design)', String(cnt(r.overlapFF)), true],
    ['overlap prop x static detail', String(cnt(r.overlapStatic)), cnt(r.overlapStatic) === 0],
    ['pins: jerk beyond the road\'s own turning (max px/frame²)', Math.max(0, r.pinAccel).toFixed(3), r.pinAccel <= 0],
    ['pins: scale step vs prediction (max, no 0.03 steps)', r.pinScaleStep.toFixed(5), r.pinScaleStep < 0.0015],
    ['pins: device-pixel placement error (max px frac)', r.pinPlaceErr.toFixed(3), r.pinPlaceErr < 0.01],
    ['pins: opacity step per frame (max)', r.pinAlphaStep.toFixed(3), r.pinAlphaStep < 0.05],
    ['labels: jerk beyond the road\'s own turning (max px/frame²)', Math.max(0, r.labAccel).toFixed(3), r.labAccel <= 0],
    ['labels: scale step vs prediction (max)', r.labScaleStep.toFixed(5), r.labScaleStep < 0.0015],
    ['labels: squeezed-to-fit scale, step per frame (max; old stepping: 0.03)', r.labSqueezeStep.toFixed(4), r.labSqueezeStep < 0.02],
    ['labels: device-pixel placement error (max px frac)', r.labPlaceErr.toFixed(3), r.labPlaceErr < 0.01],
    ['labels: opacity step per frame (max)', r.labAlphaStep.toFixed(3), r.labAlphaStep < 0.4],
    ['labels: side flips only while invisible', String(cnt(r.labFlipBad)), cnt(r.labFlipBad) === 0],
    ['overlap label x label', String(cnt(r.labelOverlap)), cnt(r.labelOverlap) === 0],
    ['overlap label x pin', String(cnt(r.pinOverlap)), cnt(r.pinOverlap) === 0],
    ['info: label x prop (labels draw on top of the scenery)', String(cnt(r.labelProp)), true],
  ];
  console.log(`\n== ${course}: ${r.frames} frames (both directions, 1/60 day steps over days -0.5..${MFM + 0.5}), ${r.ids.size} prop / finish instances`);
  for (const [name, val, pass] of rows) console.log(`  ${name.startsWith('info') ? 'INFO' : ok(pass)}  ${name.padEnd(58)} ${val}`);
  if (r.accel > 0) console.log(`     worst prop jerk: ${r.accelAt}`);
  if (r.labAccel > 0) console.log(`     worst label jerk: ${r.labAccelAt}`);
  for (const [name, arr] of [['pop', r.pop], ['prop x prop', r.overlapPP], ['prop x finish', r.overlapPF], ['finish x finish', r.overlapFF], ['prop x static', r.overlapStatic], ['label x prop', r.labelProp], ['label x label', r.labelOverlap], ['label x pin', r.pinOverlap], ['label flip', r.labFlipBad]]) {
    if (arr.length) console.log(`     ${name}: ${arr.slice(0, 3).join(' | ')} ... (${arr.total} frames, ${arr.pairs.size} distinct)`);
  }
  return rows.every(x => x[2]);
}

if (args.includes('--motion')) {
  let all = true;
  const summary = [];
  for (const course of (courses.length ? courses : ['marathon', 'track', 'xc'])) {
    const r = runMotion(course);
    const ok = motionReport(course, r);
    summary.push([course, ok]);
    all = all && ok;
  }
  console.log(`\nmotion continuity: ${summary.map(([c, ok]) => `${c} ${ok ? 'PASS' : 'FAIL'}`).join(' · ')}`);
  process.exit(all ? 0 : 1);
}

/* ---- headless Chrome over CDP (Node's built-in WebSocket; no dependencies): one page, one screenshot per frame ---- */
async function startChrome(dpr = 2) {
  const { spawn } = await import('node:child_process');
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'zoe-cdp-'));
  const proc = spawn(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', `--user-data-dir=${prof}`, '--remote-debugging-port=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const wsUrl = await new Promise((res, rej) => {
    let buf = '';
    const t = setTimeout(() => rej(new Error('chrome did not start')), 20000);
    proc.stderr.on('data', d => { buf += d; const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) { clearTimeout(t); res(m[1]); } });
    proc.on('exit', () => rej(new Error('chrome exited')));
  });
  const port = new URL(wsUrl).port;
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(x => x.type === 'page');
    if (!target) await new Promise(r => setTimeout(r, 100));
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { const { res, rej } = pending.get(d.id); pending.delete(d.id); d.error ? rej(new Error(JSON.stringify(d.error))) : res(d.result); } };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: SW, height: SH, deviceScaleFactor: dpr, mobile: false });
  await send('Page.navigate', { url: 'about:blank' });
  await send('Runtime.evaluate', { expression: `document.documentElement.style.cssText='margin:0;background:#1A1A1B';document.body.style.cssText='margin:0;background:#1A1A1B;overflow:hidden'` });
  return {
    async shot(svg) {
      await send('Runtime.evaluate', { expression: `document.body.innerHTML=${JSON.stringify(svg)};void document.body.offsetHeight;0` });
      const r = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: SW, height: SH, scale: 1 } });
      return Buffer.from(r.data, 'base64');
    },
    async close() { try { ws.close(); } catch { /* already closed */ } proc.kill(); await new Promise(r => setTimeout(r, 300)); fs.rmSync(prof, { recursive: true, force: true }); },
  };
}

/** The scroll of the video: hold, today -> meet, hold, meet -> today, hold; every leg an ease-in-out (a thumb drag and a settle). */
function scrollPath(fps = 30) {
  const ease = t => t * t * (3 - 2 * t);
  const hold = Math.round(0.5 * fps), leg = Math.round(4.8 * fps);
  const fs2 = [];
  for (let i = 0; i < hold; i++) fs2.push(MFT);
  for (let i = 0; i < leg; i++) fs2.push(MFT + (MFM - MFT) * ease(i / (leg - 1)));
  for (let i = 0; i < Math.round(0.9 * fps); i++) fs2.push(MFM);
  for (let i = 0; i < leg; i++) fs2.push(MFM - (MFM - MFT) * ease(i / (leg - 1)));
  for (let i = 0; i < hold; i++) fs2.push(MFT);
  return fs2;
}

if (args.includes('--video') || args.includes('--stills')) {
  const onlyStills = !args.includes('--video');
  const { spawn } = await import('node:child_process');
  const vdir = path.join(DIR, 'video');
  fs.mkdirSync(vdir, { recursive: true });
  const FPS = 30;
  const browser = await startChrome(2);
  try {
    for (const course of (courses.length ? courses : ['marathon', 'track', 'xc'])) {
      const C = loadCourse(course);
      const specs = makeSpecs(C.model, course);
      const layout = new StopsLayout(C.geo, specs, MFM + 1, true);
      layout.settle(MFT);
      const tl = { today: MFT, meet: MFM };
      const frame = f => { const pic = C.world.draw(f, tl); const fr = layout.update(f, MCARD - 4, 1000 / FPS); return composeSvg(C, specs, f, fr, pic); };
      // stills
      const stills = opt('--f') ? opt('--f').split(',').map(v => ['f' + v, Number(v)]) : [['first', MFT], ['mid', Math.round((MFT + MFM) / 2)], ['meet', MFM]];
      for (const [name, f] of stills) {
        layout.settle(f);
        const png = await browser.shot(frame(f));
        const out = path.join(outDir, `${opt('--tag') ?? 'v6'}-${course}-${name}.png`);
        fs.writeFileSync(out, png);
        console.log(`${course} still ${name} (day ${f}) -> ${out}`);
      }
      if (onlyStills) continue;
      // video
      layout.settle(MFT);
      const mp4 = path.join(vdir, `travel-${course}.mp4`);
      const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '17', '-preset', 'medium', '-movflags', '+faststart', mp4], { stdio: ['pipe', 'inherit', 'inherit'] });
      const done = new Promise((res, rej) => { ff.on('exit', c => (c === 0 ? res() : rej(new Error('ffmpeg exit ' + c)))); ff.on('error', rej); });
      const path30 = scrollPath(FPS);
      const sheetDir = path.join(os.tmpdir(), `zoe-sheet-${course}`);
      fs.rmSync(sheetDir, { recursive: true, force: true });
      fs.mkdirSync(sheetDir, { recursive: true });
      for (let n = 0; n < path30.length; n++) {
        const png = await browser.shot(frame(path30[n]));
        if (n % 30 === 0) fs.writeFileSync(path.join(sheetDir, `f${String(n).padStart(4, '0')}.png`), png);
        if (!ff.stdin.write(png)) await new Promise(r => ff.stdin.once('drain', r));
      }
      ff.stdin.end();
      await done;
      console.log(`${course}: ${path30.length} frames @ ${FPS} fps (${(path30.length / FPS).toFixed(1)} s) -> ${mp4}; every 30th frame in ${sheetDir}`);
    }
  } finally { await browser.close(); }
  process.exit(0);
}

/* ======================================================================================================================
 * --finish  : the finish structure of each course. Stills png-travel/finish-{course}-{approach,at}.png (approach = 2 days before
 *             the meet, at = focused on the meet), the approach video video/finish-marathon.mp4 (--video-all: every course), and the
 *             alignment check: over the whole last stretch of the scroll, both posts must stand within 2 px of the road / track / trail
 *             edge (measured against the edge curve itself, at the post's own screen row), the beam must be parallel to the line
 *             through the feet, and the structure must stay one rigid object (feet / beam / lettering all derive from the line).
 * ==================================================================================================================== */
if (args.includes('--finish')) {
  const { spawn } = await import('node:child_process');
  const vdir = path.join(DIR, 'video');
  fs.mkdirSync(vdir, { recursive: true });
  const FPS = 30;
  const TOL = 2;
  let allOk = true;
  const browser = await startChrome(2);
  try {
    for (const course of (courses.length ? courses : ['marathon', 'track', 'xc'])) {
      const C = loadCourse(course);
      const { model, geo, world } = C;
      const specs = makeSpecs(model, course);
      const layout = new StopsLayout(geo, specs, MFM + 1, true);
      const tl = { today: MFT, meet: MFM };
      const frame = f => { const pic = world.draw(f, tl); const fr = layout.update(f, MCARD - 4, 1000 / FPS); return composeSvg(C, specs, f, fr, pic); };
      layout.settle(MFT);
      for (const [name, f] of [['approach', MFM - 2], ['at', MFM]]) {
        layout.settle(f);
        const out = path.join(outDir, `finish-${course}-${name}.png`);
        fs.writeFileSync(out, await browser.shot(frame(f)));
        console.log(`${course} ${name} (day ${f}) -> ${out}`);
      }
      // ---- alignment: the edge curve of the road (lateral k of the line's ends) as a polyline, x at a given screen y
      const g0 = model.finish.gantries[0];
      // (read straight from the model's sampled rails: the road art's own edge, not through the engine's point function)
      const rl = [...model.rails].sort((a, b) => a.k - b.k);
      const edge = k => {
        let i = 0; while (i < rl.length - 2 && k > rl[i + 1].k) i++;
        const t = (k - rl[i].k) / (rl[i + 1].k - rl[i].k), pts = [];
        for (let j = 0; j < model.rows.n; j++) pts.push([rl[i].x[j] + (rl[i + 1].x[j] - rl[i].x[j]) * t, rl[i].y[j] + (rl[i + 1].y[j] - rl[i].y[j]) * t]);
        return pts;
      };
      // the marathon's road art is drawn from the road model's own offset function: measure against that, the truth of the drawn edge
      const roadModel = course === 'marathon' ? (await import(pathToFileURL(path.join(DIR, 'parts-flip/road-model.mjs')).href)).makeRoad({ id: 'travel', travelled: 'far', todayY: 162 }) : null;
      const edgeArt = k => { const pts = []; for (let r = 22; r <= 640; r += 0.25) pts.push(roadModel.offset(r, k)); return pts; };
      const edges = roadModel ? [edgeArt(g0.k0), edgeArt(g0.k1)] : [edge(g0.k0), edge(g0.k1)];
      const xAtY = (pts, y) => { for (let i = 1; i < pts.length; i++) if ((pts[i - 1][1] - y) * (pts[i][1] - y) <= 0 && pts[i][1] !== pts[i - 1][1]) return pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * ((y - pts[i - 1][1]) / (pts[i][1] - pts[i - 1][1])); return NaN; };
      let worst = 0, worstF = 0, n = 0, bad = 0, worstSlope = 0, minRatio = Infinity, maxRatio = 0;
      for (let f = MFM - 3.6; f <= MFM + 1e-9; f += 0.05) {
        const gg = world.gantry(f, tl);
        if (!gg || gg.ay < 30 || gg.by < 30 || gg.ay > 560 || gg.by > 560) continue;
        const da = Math.abs(gg.ax - xAtY(edges[0], gg.ay)), db = Math.abs(gg.bx - xAtY(edges[1], gg.by));
        const d = Math.max(da, db);
        n++;
        if (!(d <= TOL)) bad++;
        if (d > worst || Number.isNaN(d)) { worst = d; worstF = f; }
        // the beam / lettering follow the line through the feet exactly (shear = slope of the line between the feet)
        worstSlope = Math.max(worstSlope, Math.abs(gg.slope - (gg.by - gg.ay) / (gg.bx - gg.ax)));
        const ratio = gg.h / gg.span; minRatio = Math.min(minRatio, ratio); maxRatio = Math.max(maxRatio, ratio);
      }
      const ok = n > 0 && bad === 0 && worstSlope < 1e-6;
      allOk = allOk && ok;
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${course} alignment: ${n} focuses, worst post-to-edge offset ${worst.toFixed(2)} px (at f=${worstF.toFixed(2)}, tolerance ${TOL}), ${bad} over; height / road width ${minRatio.toFixed(2)}..${maxRatio.toFixed(2)}`);
      // clearance of the lettering over the focused meet pin
      {
        layout.settle(MFM);
        const fr = layout.update(MFM, MCARD - 4, 1000 / FPS).find(x => x.i === MFM);
        const gg = world.gantry(MFM, tl);
        const beamBottom = gg.ay - gg.h + gg.bd + gg.slope * gg.wx / 2;
        console.log(`       at the meet: line row ${gg.y.toFixed(1)}, road width ${gg.span.toFixed(1)} px, beam ${(gg.ay - gg.h).toFixed(1)}..${beamBottom.toFixed(1)}, meet pin tip ${fr.y.toFixed(1)} (scale ${fr.s.toFixed(2)})`);
      }
      // ---- the approach video
      if (course === 'marathon' || args.includes('--video-all')) {
        const mp4 = path.join(vdir, `finish-${course}.mp4`);
        const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '17', '-preset', 'medium', '-movflags', '+faststart', mp4], { stdio: ['pipe', 'inherit', 'inherit'] });
        const done = new Promise((res, rej) => { ff.on('exit', c => (c === 0 ? res() : rej(new Error('ffmpeg exit ' + c)))); ff.on('error', rej); });
        const ease = t => t * t * (3 - 2 * t);
        const f0 = MFM - 3.2, leg = Math.round(3.6 * FPS), hold = Math.round(1.2 * FPS);
        const path2 = [];
        for (let i = 0; i < Math.round(0.4 * FPS); i++) path2.push(f0);
        for (let i = 0; i < leg; i++) path2.push(f0 + (MFM - f0) * ease(i / (leg - 1)));
        for (let i = 0; i < hold; i++) path2.push(MFM);
        layout.settle(f0);
        for (const f of path2) { const png = await browser.shot(frame(f)); if (!ff.stdin.write(png)) await new Promise(r => ff.stdin.once('drain', r)); }
        ff.stdin.end();
        await done;
        console.log(`${course}: ${path2.length} frames @ ${FPS} fps -> ${mp4}`);
      }
    }
  } finally { await browser.close(); }
  console.log(`\nfinish alignment: ${allOk ? 'PASS' : 'FAIL'}`);
  process.exit(allOk ? 0 : 1);
}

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
