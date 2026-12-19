// The moving parts of the travel scene, drawn with Skia into one SkPicture per frame (scene units, 393 x 574):
// centre dashes / cross marks, the purple "travelled" strip, roadside props, water glints, the finish band and,
// on the marathon, the cut-off of the road at the finish line. The static art is recorded once into pictures.
// Skia is injected (never imported here) so this file also runs against a mock canvas in tests.
import type { SkCanvas, SkPaint, SkPath, SkPicture } from '@shopify/react-native-skia';
import type { SkiaModule } from './skiaModule';
import { CAP_HEIGHT, GLYPHS } from './glyphs';
import { createGeometry, type Geometry } from './geometry';
import { MEET_PIN_SCALE } from './stops';
import type { TravelFinishShape, TravelFinishSprite, TravelGantry, TravelModel, TravelProp, TravelText } from './types';

export interface Timeline {
  /** index of today in the road's days */
  today: number;
  /** index of the meet day, or null without a meet */
  meet: number | null;
}

/** Static pictures recorded once per model (SVG parsed and replayed from display lists afterwards). */
export interface Assets {
  bg: SkPicture;
  road: SkPicture | null;
  sprites: SkPicture[];
  fog: SkPicture;
}

export interface FinishState {
  /** centre-line row of the meet stop */
  yM: number;
}

export interface World {
  draw: (f: number, tl: Timeline) => SkPicture;
  /** Where the finish band stands this frame (null when the meet is not near / there is none). */
  finish: (f: number, tl: Timeline) => FinishState | null;
}

const W = 393;
const H = 574;
/** The travelled strip runs between these centre-line rows (far end under the fog .. past the near edge), sampled every STRIP_STEP rows. */
const STRIP_TOP = 22;
const STRIP_BOTTOM = 620;
const STRIP_STEP = 4;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const jit = (n: number, a: number) => {
  const x = Math.sin(n * 12.9898 + a * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

/** Wider glyph cells (the stroke font is drawn narrow); x coordinates of the path are scaled, advance widths too. */
const GLYPH_SX = 1.3;
function widen(d: string, sx: number): string {
  return d.replace(/([MLC])([^MLCZ]*)/g, (_m, cmd: string, args: string) => {
    let i = 0;
    const out = args.replace(/-?\d*\.?\d+/g, (num) => {
      const v = Number(num) * (i++ % 2 === 0 ? sx : 1);
      return String(Math.round(v * 1000) / 1000);
    });
    return cmd + out;
  });
}

function record(S: SkiaModule, w: number, h: number, fn: (c: SkCanvas) => void, x = 0, y = 0): SkPicture {
  const rec = S.Skia.PictureRecorder();
  const c = rec.beginRecording(S.Skia.XYWHRect(x, y, w, h));
  fn(c);
  return rec.finishRecordingAsPicture();
}

function svgPicture(S: SkiaModule, svg: string, w: number, h: number, ox = 0, oy = 0): SkPicture {
  const dom = S.Skia.SVG.MakeFromString(svg);
  if (!dom) throw new Error('travel: SVG did not parse');
  return record(S, w, h, (c) => {
    c.translate(ox, oy);
    c.drawSvg(dom, w, h);
  }, ox, oy);
}

export function createAssets(S: SkiaModule, model: TravelModel): Assets {
  const bg = svgPicture(S, model.bgSvg, model.width, model.height);
  const road = model.roadSvg ? svgPicture(S, model.roadSvg, model.width, model.height) : null;
  const sprites = model.sprites.map((s) => svgPicture(S, s.svg, s.w, s.h, s.x, s.y));
  const fog = svgPicture(S, fogSvg(model), W, FOG_H);
  return { bg, road, sprites, fog };
}

/**
 * Horizon fog, drawn once per frame over everything that moves and over the static art. Three parts, all one SVG:
 *   - a light haze over the whole width (distant scenery greys toward the horizon colour),
 *   - a fog column along the road itself (road edges + a feathered margin): opaque at the road's far end, easing out to
 *     nothing, so the road, its paint, the travelled strip and the props dissolve into the distance instead of being cut off,
 *   - the app-background fade at the very top of the scene.
 */
const FOG_H = 134;
const FOG_COLOR: Record<string, string> = { marathon: '#1E2635', track: '#191C22', xc: '#1C2823' };
/** Lateral extent of the road corridor (the course's own k unit) that the fog column covers. */
const FOG_K: Record<string, [number, number]> = { marathon: [-1.3, 1.3], track: [-0.4, 6.4], xc: [-1.7, 1.7] };
/** [row, opacity] of the column: opaque through the road's far end, then a smooth ease-out. */
const COLUMN_STOPS: [number, number][] = [
  [0, 1],
  [34, 1],
  [48, 0.9],
  [62, 0.74],
  [76, 0.56],
  [90, 0.38],
  [104, 0.22],
  [118, 0.09],
  [FOG_H, 0],
];
const HAZE_STOPS: [number, number][] = [
  [0, 0.5],
  [30, 0.42],
  [60, 0.24],
  [90, 0.09],
  [FOG_H, 0],
];
/** Feather of the column's sides: (margin px beyond the road edge, group opacity); stacked, they compose to 25/50/75/100%. */
const FEATHER: [number, number][] = [
  [24, 0.25],
  [16, 1 / 3],
  [8, 0.5],
  [0, 1],
];
function fogSvg(model: TravelModel): string {
  const geo = createGeometry(model);
  const course = model.course;
  const c = FOG_COLOR[course] ?? FOG_COLOR.marathon;
  const [k0, k1] = FOG_K[course] ?? FOG_K.marathon;
  const grad = (id: string, stops: [number, number][]) =>
    `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${FOG_H}">${stops
      .map(([y, a]) => `<stop offset="${(y / FOG_H).toFixed(4)}" stop-color="${c}" stop-opacity="${a}"/>`)
      .join('')}</linearGradient>`;
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const column = (m: number) => {
    const left: number[][] = [];
    const right: number[][] = [];
    for (let y = model.rows.y0; y <= model.rows.y0 + 150; y += 3) {
      left.push(geo.pt(y, k0).slice());
      right.push(geo.pt(y, k1).slice());
    }
    // straight up from the first (farthest) row to the top of the scene
    const l0 = left[0];
    const r0 = right[0];
    const pts = [[l0[0] - m, -4], ...left.map((p) => [p[0] - m, p[1]]), ...right.reverse().map((p) => [p[0] + m, p[1]]), [r0[0] + m, -4]];
    return `M${pts.map((p) => `${r1(p[0])} ${r1(p[1])}`).join('L')}Z`;
  };
  const layers = FEATHER.map(([m, o]) => `<path d="${column(m)}" fill="url(#fc)" opacity="${r1(o * 100) / 100}"/>`).join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${FOG_H}" width="${W}" height="${FOG_H}"><defs>` +
    `${grad('fh', HAZE_STOPS)}${grad('fc', COLUMN_STOPS)}` +
    `<linearGradient id="ft" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1A1A1B"/><stop offset="1" stop-color="#1A1A1B" stop-opacity="0"/></linearGradient>` +
    `</defs><rect width="${W}" height="${FOG_H}" fill="url(#fh)"/>${layers}<rect width="${W}" height="24" fill="url(#ft)"/></svg>`
  );
}

interface PropRt {
  p: TravelProp;
  /** day offset of the reference copy from today */
  q0: number;
}
interface Item {
  y: number;
  x: number;
  z: number;
  fade: number;
  p: TravelProp;
  num: number;
}

export function createWorld(S: SkiaModule, geo: Geometry, assets: Assets): World {
  const { model, Y, Yinv, sc, pt } = geo;
  const { Skia } = S;
  const TW = model.meta.twin;
  const ck = model.centerK;
  const qk = geo.qk;
  const bounds = Skia.XYWHRect(0, 0, W, H);

  const paints = new Map<string, SkPaint>();
  const fillPaint = (color: string, alpha = 1): SkPaint => {
    const key = `${color}|${alpha}`;
    let p = paints.get(key);
    if (!p) {
      p = Skia.Paint();
      p.setAntiAlias(true);
      p.setColor(Skia.Color(color));
      p.setAlphaf(alpha);
      paints.set(key, p);
    }
    return p;
  };
  const strokePaint = Skia.Paint();
  strokePaint.setAntiAlias(true);
  strokePaint.setStyle(S.PaintStyle.Stroke);
  strokePaint.setStrokeCap(S.StrokeCap.Round);
  strokePaint.setStrokeJoin(S.StrokeJoin.Round);
  const layerPaint = Skia.Paint();

  const glyphPaths = new Map<string, SkPath>();
  const glyphPath = (ch: string): SkPath | null => {
    let gp = glyphPaths.get(ch);
    if (gp) return gp;
    const g = GLYPHS[ch];
    if (!g || !g.d) return null;
    const path = Skia.Path.MakeFromSVGString(widen(g.d, GLYPH_SX));
    if (!path) return null;
    gp = path;
    glyphPaths.set(ch, gp);
    return gp;
  };

  function drawText(c: SkCanvas, str: string, t: TravelText) {
    const capH = t.size * CAP_HEIGHT;
    const sw = capH * (t.weight >= 800 ? 0.2 : 0.16);
    const u = Math.max(0.4, capH - sw);
    const gap = sw * 1.1 + (t.spacing ?? 0);
    let total = 0;
    let count = 0;
    for (const ch of str) {
      const g = GLYPHS[ch];
      if (!g) continue;
      total += g.w * GLYPH_SX * u;
      count++;
    }
    total += Math.max(0, count - 1) * gap;
    strokePaint.setColor(Skia.Color(t.color));
    strokePaint.setAlphaf(t.alpha ?? 1);
    strokePaint.setStrokeWidth(sw / u);
    c.save();
    if (t.flat !== undefined && t.flat !== 1) {
      c.translate(t.x, t.y);
      c.scale(1, t.flat);
      c.translate(-t.x, -t.y);
    }
    let cur = t.x - total / 2;
    for (const ch of str) {
      const g = GLYPHS[ch];
      if (!g) continue;
      const path = glyphPath(ch);
      if (path) {
        c.save();
        c.translate(cur, t.y - u / 2);
        c.scale(u, u);
        c.drawPath(path, strokePaint);
        c.restore();
      }
      cur += g.w * GLYPH_SX * u + gap;
    }
    c.restore();
  }

  const propRt: PropRt[] = model.props.map((p) => ({ p, q0: Yinv(p.row) }));
  const glintQ0 = model.glints ? Yinv(model.glints.row) : 0;

  const tmpA = [0, 0];
  const tmpB = [0, 0];

  function polyPath(pts: number[][]): SkPath {
    const path = Skia.Path.Make();
    pts.forEach((p, i) => (i === 0 ? path.moveTo(p[0], p[1]) : path.lineTo(p[0], p[1])));
    path.close();
    return path;
  }

  const finishRow = (f: number, tl: Timeline): number | null => {
    if (tl.meet == null) return null;
    const qm = tl.meet - f;
    if (qm > 5.6 * qk) return null;
    return Y(qm);
  };

  function draw(f: number, tl: Timeline): SkPicture {
    const rec = Skia.PictureRecorder();
    const c = rec.beginRecording(bounds);
    const meet = tl.meet;
    const today = tl.today;
    const fin = model.finish;
    const yM = finishRow(f, tl);

    // ---- marathon: the road ends at the finish line (cover = the environment drawn again below the line)
    let above: SkPath | null = null;
    if (yM != null && model.endsAtFinish && fin.clipK != null) {
      const yC = yM + fin.yBottom;
      const A = pt(yC, ck - fin.clipK).slice();
      const B = pt(yC, ck + fin.clipK).slice();
      const m = (B[1] - A[1]) / (B[0] - A[0]);
      chordX = A[0];
      chordY = A[1];
      chordM = m;
      const yl = A[1] + m * (-60 - A[0]);
      const yr = A[1] + m * (460 - A[0]);
      c.save();
      c.clipPath(polyPath([[-60, yl], [460, yr], [460, 700], [-60, 700]]), S.ClipOp.Intersect, true);
      c.drawPicture(assets.bg);
      c.restore();
      above = polyPath([[-60, -60], [460, -60], [460, yr], [-60, yl]]);
    }

    // ---- the purple strip already travelled: today's pin back to the road's far end. Sampled every STRIP_STEP rows of the
    // road itself (the same rails the lane / paint use), never between pins, so it follows every bend with perspective width.
    // The far end is covered by the horizon fog (assets.fog), the near end stops at today's pin tip (under the pin's shadow).
    if (model.progress) {
      const pr = model.progress;
      const yT = Y(today - f);
      if (yT > STRIP_TOP + STRIP_STEP) {
        const yNear = Math.min(yT, STRIP_BOTTOM);
        const n = Math.max(2, Math.ceil((yNear - STRIP_TOP) / STRIP_STEP));
        const strip = Skia.Path.Make();
        for (let i = 0; i <= n; i++) {
          const p = pt(yNear - ((yNear - STRIP_TOP) * i) / n, pr.k0, tmpA);
          if (i === 0) strip.moveTo(p[0], p[1]);
          else strip.lineTo(p[0], p[1]);
        }
        for (let i = n; i >= 0; i--) {
          const p = pt(yNear - ((yNear - STRIP_TOP) * i) / n, pr.k1, tmpB);
          strip.lineTo(p[0], p[1]);
        }
        strip.close();
        c.drawPath(strip, fillPaint(pr.color, pr.alpha));
      }
    }

    // ---- marks (dashes, ticks, breakline): grey ahead, purple behind today when the mark says so
    if (above) {
      c.save();
      c.clipPath(above, S.ClipOp.Intersect, true);
    }
    for (const mk of model.marks) {
      const P = mk.period;
      const sh = mk.shift ?? 0;
      const j0 = Math.floor((f - 5.2 * qk - sh) / P);
      const j1 = Math.ceil((f + 5.4 * qk - sh) / P);
      const ahead = Skia.Path.Make();
      const behind = Skia.Path.Make();
      let any = false;
      let anyBehind = false;
      for (let j = j0; j <= j1; j++) {
        const ua = j * P + sh;
        const qa = ua - f;
        const ya = Y(qa);
        const yb = Y(qa + mk.len);
        if (ya < mk.minRow || yb > 600) continue;
        if (meet != null && ua > meet + model.meta.endMarkPad) continue;
        const isBehind = mk.behindColor != null && ua + mk.len / 2 < today;
        const target = isBehind ? behind : ahead;
        for (const [k0, k1] of mk.segs) {
          for (let s = 0; s <= mk.steps; s++) {
            const p = pt(Y(qa + (mk.len * s) / mk.steps), k0, tmpA);
            if (s === 0) target.moveTo(p[0], p[1]);
            else target.lineTo(p[0], p[1]);
          }
          for (let s = mk.steps; s >= 0; s--) {
            const p = pt(Y(qa + (mk.len * s) / mk.steps), k1, tmpB);
            target.lineTo(p[0], p[1]);
          }
          target.close();
        }
        if (isBehind) anyBehind = true;
        else any = true;
      }
      if (any) c.drawPath(ahead, fillPaint(mk.color, mk.alpha ?? 1));
      if (anyBehind) c.drawPath(behind, fillPaint(mk.behindColor as string, mk.alpha ?? 1));
    }
    if (above) c.restore();

    // ---- water glints (marathon): one tiny bar per slot, re-randomised per copy
    const g = model.glints;
    if (g) {
      const slots = Math.ceil((2 * TW) / g.period) + 1;
      const u0 = today + glintQ0;
      for (let i = 0; i < g.count; i++) {
        const sh = i * g.shiftStep;
        const nlo = Math.ceil((f - TW - u0 - sh) / g.period);
        const nhi = Math.floor((f + TW - u0 - sh) / g.period);
        for (let n = nlo; n <= nhi; n++) {
          const j = ((n % slots) + slots) % slots;
          const u = u0 + n * g.period + sh + (jit(j, 1) - 0.5) * g.period * 0.9;
          const q = u - f;
          if (!(q > -TW && q < TW)) continue;
          const ys = Y(q);
          const fade = clamp((ys - 46) / 26, 0, 1);
          const k = g.k0 + jit(j, 2) * g.kSpan;
          const p = pt(ys, k, tmpA);
          if (p[0] < -70 || p[0] > 465 || fade <= 0) continue;
          const s = sc(ys);
          const w = (4 + jit(j, 3) * 10) * s * 1.6;
          const h = Math.max(0.8, 1.1 * s);
          c.drawRect(Skia.XYWHRect(p[0], p[1], w, h), fillPaint(g.color, g.alpha * fade));
        }
      }
    }

    // ---- props, far to near
    const items: Item[] = [];
    for (const o of propRt) {
      const p = o.p;
      const T = p.period;
      const sh = p.shift ?? 0;
      const u0 = today + o.q0;
      const nlo = Math.ceil((f - TW - u0 - sh) / T);
      const nhi = Math.floor((f + TW - u0 - sh) / T);
      for (let n = nlo; n <= nhi; n++) {
        const u = u0 + n * T + sh;
        const q = u - f;
        if (!(q > -TW && q < TW)) continue;
        if (p.endsAtMeet && meet != null && u > meet + model.meta.endPropPad) continue;
        let num = 0;
        if (p.numbered != null) {
          if (meet == null) continue;
          const nLast = Math.floor((meet - u0 - sh) / T);
          num = p.numbered - (nLast - n);
          if (num < 1) continue;
        }
        const ys = Y(q);
        const fade = clamp((ys - 46) / 26, 0, 1);
        if (fade <= 0) continue;
        const pp = pt(ys, p.k, tmpA);
        if (pp[0] < -70 || pp[0] > 465) continue;
        if (p.box && (pp[0] < p.box[0] || pp[0] > p.box[2] || pp[1] < p.box[1] || pp[1] > p.box[3])) continue;
        items.push({ y: pp[1], x: pp[0], z: sc(ys) / p.ref, fade, p, num });
      }
    }
    items.sort((a, b) => a.y - b.y);
    for (const it of items) drawItem(c, it);

    // ---- finish band (own layer: only with a meet) and the sprites that belong to it
    if (yM != null) drawFinish(c, yM, goldAmount(f, tl));

    c.drawPicture(assets.fog);
    // the finish arch / timing gantry stands in front of the haze (it is the star of the road)
    if (yM != null && model.finish.gantries) {
      const gold = goldAmount(f, tl);
      const qm = (tl.meet ?? 0) - f;
      for (const g of model.finish.gantries) drawGantry(c, yM, g, gold, qm);
    }
    return rec.finishRecordingAsPicture();
  }

  function drawItem(c: SkCanvas, it: Item) {
    const layer = it.fade < 1;
    if (layer) {
      layerPaint.setAlphaf(it.fade);
      c.saveLayer(layerPaint);
    } else c.save();
    c.translate(it.x, it.y);
    c.scale(it.z, it.z);
    if (it.p.sprite != null) c.drawPicture(assets.sprites[it.p.sprite]);
    if (it.p.texts) for (const t of it.p.texts) drawText(c, t.s === '#' ? String(it.num) : t.s, t);
    c.restore();
  }

  /** Gold accent amount 0..1: eases in over the last ~3 days before the meet. */
  const goldAmount = (f: number, tl: Timeline): number => {
    if (tl.meet == null) return 0;
    const t = clamp((3.3 - (tl.meet - f)) / 2.5, 0, 1);
    return t * t * (3 - 2 * t);
  };

  // scratch objects reused by the finish drawing (no per-frame allocation of paths / text records)
  const scratch = Skia.Path.Make();
  const scratchB = Skia.Path.Make();
  const txt: TravelText = { s: '', x: 0, y: 0, size: 10, weight: 800, color: '#fff' };
  const GANTRY_EDGE = '#5E6B84';
  const ROW_MIN = 22;
  const ROW_MAX = 620;
  const RIB_STEP = 6;
  // the marathon's cut line (set in draw each frame: point on the line + slope)
  let chordX = 0;
  let chordY = 0;
  let chordM = 0;

  /** Ribbon between rails k0..k1 over rows [ya, yb] into `path` (rows clamped to the sampled road). */
  function addRibbon(path: SkPath, k0: number, k1: number, ya: number, yb: number, chord: boolean): boolean {
    const a = Math.max(ya, ROW_MIN);
    const b = Math.min(yb, ROW_MAX);
    if (b - a < 0.5) return false;
    const n = Math.max(1, Math.ceil((b - a) / RIB_STEP));
    for (let i = 0; i <= n; i++) {
      const p = pt(a + ((b - a) * i) / n, k0, tmpA);
      const py = i === 0 && chord && ya >= ROW_MIN ? chordY + chordM * (p[0] - chordX) : p[1];
      if (i === 0) path.moveTo(p[0], py);
      else path.lineTo(p[0], py);
    }
    for (let i = n; i >= 0; i--) {
      const p = pt(a + ((b - a) * i) / n, k1, tmpB);
      path.lineTo(p[0], i === 0 && chord && ya >= ROW_MIN ? chordY + chordM * (p[0] - chordX) : p[1]);
    }
    path.close();
    return true;
  }

  /** Open polyline along rows [ya, yb] from lateral k to k1 (k1 = k: a rail), into `path`. */
  function addLine(path: SkPath, k: number, k1: number, ya: number, yb: number, y0: number, y1: number, lift: number): boolean {
    const a = Math.max(ya, ROW_MIN);
    const b = Math.min(yb, ROW_MAX);
    if (b - a < 0.5) return false;
    const n = Math.max(1, Math.ceil((b - a) / RIB_STEP));
    const span = y1 - y0 || 1;
    for (let i = 0; i <= n; i++) {
      const y = a + ((b - a) * i) / n;
      const p = pt(y, k + (k1 - k) * ((y - ya) / span), tmpA);
      const py = lift ? p[1] - lift * sc(y) : p[1];
      if (i === 0) path.moveTo(p[0], py);
      else path.lineTo(p[0], py);
    }
    return true;
  }

  const crowdPaths: SkPath[] = [Skia.Path.Make(), Skia.Path.Make(), Skia.Path.Make(), Skia.Path.Make(), Skia.Path.Make()];
  function drawCrowd(c: SkCanvas, yM: number, sh: Extract<TravelFinishShape, { t: 'd' }>, alpha: number) {
    const nc = Math.min(sh.c.length, crowdPaths.length);
    for (let i = 0; i < nc; i++) crowdPaths[i].reset();
    const cnt = Math.floor((sh.y1 - sh.y0) / sh.step);
    for (let i = 0; i < sh.ks.length; i++) {
      for (let j = 0; j <= cnt; j++) {
        const hsh = jit(i * 131 + j, sh.seed);
        if (hsh < 0.1) continue;
        const y = yM + sh.y0 + j * sh.step + (jit(j, i + 7) - 0.5) * sh.step * 0.6;
        if (y < ROW_MIN + 6 || y > ROW_MAX) continue;
        const p = pt(y, sh.ks[i], tmpA);
        if (p[0] < -10 || p[0] > 400) continue;
        const s = sc(y);
        const u = jit(i * 17 + j, sh.seed + 3);
        let ci = 0;
        while (ci < nc - 1 && u > sh.cw[ci]) ci++;
        const r = sh.r * s * (0.85 + hsh * 0.3);
        crowdPaths[ci].addCircle(p[0], p[1] - r * 0.9, r * 1.35);
        crowdPaths[ci].addCircle(p[0], p[1] - r * 2.9, r);
      }
    }
    for (let i = 0; i < nc; i++) c.drawPath(crowdPaths[i], fillPaint(sh.c[i], alpha));
  }

  function drawShapes(c: SkCanvas, yM: number, gold: number) {
    const shapes = model.finish.ground;
    if (!shapes) return;
    for (const sh of shapes) {
      let alpha = sh.a ?? 1;
      if (sh.g) {
        if (gold < 0.02) continue;
        alpha *= gold;
      }
      if (sh.t === 'd') {
        drawCrowd(c, yM, sh, alpha);
        continue;
      }
      scratch.reset();
      if (sh.t === 'w') {
        // low wall: the ground edge forward, the raised top edge back
        const a = Math.max(yM + sh.y0, ROW_MIN);
        const b = Math.min(yM + sh.y1, ROW_MAX);
        if (b - a < 0.5) continue;
        const n = Math.max(1, Math.ceil((b - a) / RIB_STEP));
        for (let i = 0; i <= n; i++) {
          const y = a + ((b - a) * i) / n;
          const p = pt(y, sh.k, tmpA);
          if (i === 0) scratch.moveTo(p[0], p[1]);
          else scratch.lineTo(p[0], p[1]);
        }
        scratchB.reset();
        for (let i = n; i >= 0; i--) {
          const y = a + ((b - a) * i) / n;
          const p = pt(y, sh.k, tmpA);
          const ty = p[1] - sh.h * sc(y);
          scratch.lineTo(p[0], ty);
          if (i === n) scratchB.moveTo(p[0], ty);
          else scratchB.lineTo(p[0], ty);
        }
        scratch.close();
        c.drawPath(scratch, fillPaint(sh.c, alpha));
        strokePaint.setColor(Skia.Color(sh.top));
        strokePaint.setAlphaf(alpha);
        strokePaint.setStrokeWidth(1);
        c.drawPath(scratchB, strokePaint);
        continue;
      }
      if (sh.t === 'q') {
        if (!addRibbon(scratch, sh.k0, sh.k1, yM + sh.y0, yM + sh.y1, !!sh.chord)) continue;
        c.drawPath(scratch, fillPaint(sh.c, alpha));
      } else {
        if (sh.t === 'l') {
          if (!addLine(scratch, sh.k, sh.k1 ?? sh.k, yM + sh.y0, yM + sh.y1, yM + sh.y0, yM + sh.y1, sh.lift ?? 0)) continue;
        } else {
          const y = yM + sh.y;
          if (y < ROW_MIN || y > ROW_MAX) continue;
          const a = pt(y, sh.k0, tmpA);
          scratch.moveTo(a[0], a[1]);
          const nx = Math.max(1, Math.ceil(Math.abs(sh.k1 - sh.k0) * 4));
          for (let i = 1; i <= nx; i++) {
            const p = pt(y, sh.k0 + ((sh.k1 - sh.k0) * i) / nx, tmpB);
            scratch.lineTo(p[0], p[1]);
          }
        }
        strokePaint.setColor(Skia.Color(sh.c));
        strokePaint.setAlphaf(alpha);
        strokePaint.setStrokeWidth(sh.w);
        c.drawPath(scratch, strokePaint);
      }
    }
  }

  function drawFinishText(c: SkCanvas, str: string, x: number, y: number, size: number, color: string) {
    txt.x = x;
    txt.y = y;
    txt.size = size;
    txt.color = color;
    drawText(c, str, txt);
  }

  /** The arch stands a little taller than the meet's pin (whose size follows the focus), fades in as it rises from behind the card. */
  function drawGantry(c: SkCanvas, yM: number, g: TravelGantry, gold: number, qm: number) {
    const y = yM + g.y;
    if (y > 660 || y < 40) return;
    const fy = g.fadeY ?? [240, 340];
    const fa = clamp((fy[1] - yM) / (fy[1] - fy[0]), 0, 1);
    if (fa < 0.02) return;
    const s = sc(y);
    const pinPx = 65 * ((40 * geo.Wq(qm)) / 52) * MEET_PIN_SCALE;
    const hh = g.y + pinPx + g.over + (g.banner ? g.banner.h * s : 0) + Math.max(1.2, g.pw * s) * 1.5;
    if (fa < 0.98) {
      layerPaint.setAlphaf(fa);
      c.saveLayer(layerPaint);
    } else c.save();
    drawGantryBody(c, y, s, hh, g, gold);
    c.restore();
  }

  function drawGantryBody(c: SkCanvas, y: number, s: number, hh: number, g: TravelGantry, gold: number) {
    const a = pt(y, g.k0, tmpA);
    const ax = a[0];
    const ay = a[1];
    const b = pt(y, g.k1, tmpB);
    const bx = b[0];
    const by = b[1];
    const pw = Math.max(1.2, g.pw * s);
    const bt = pw * 1.5;
    const body = fillPaint(g.body);
    c.drawRect(Skia.XYWHRect(ax - pw / 2, ay - hh, pw, hh), body);
    c.drawRect(Skia.XYWHRect(bx - pw / 2, by - hh, pw, hh), body);
    // beam
    scratch.reset();
    scratch.moveTo(ax - pw / 2, ay - hh - bt * 0.4);
    scratch.lineTo(bx + pw / 2, by - hh - bt * 0.4);
    scratch.lineTo(bx + pw / 2, by - hh + bt * 0.6);
    scratch.lineTo(ax - pw / 2, ay - hh + bt * 0.6);
    scratch.close();
    c.drawPath(scratch, body);
    const tr = Math.max(0.8, pw * 0.18);
    scratch.reset();
    scratch.moveTo(ax - pw / 2, ay - hh - bt * 0.4);
    scratch.lineTo(bx + pw / 2, by - hh - bt * 0.4);
    scratch.lineTo(bx + pw / 2, by - hh - bt * 0.4 + tr);
    scratch.lineTo(ax - pw / 2, ay - hh - bt * 0.4 + tr);
    scratch.close();
    c.drawPath(scratch, fillPaint(g.trim));
    if (g.gold && gold > 0.02) c.drawPath(scratch, fillPaint('#ECCB5B', gold));
    if (g.banner) {
      const bn = g.banner;
      const bh = bn.h * s;
      scratchB.reset();
      scratchB.moveTo(ax + pw / 2, ay - hh + bt * 0.6);
      scratchB.lineTo(bx - pw / 2, by - hh + bt * 0.6);
      scratchB.lineTo(bx - pw / 2, by - hh + bt * 0.6 + bh);
      scratchB.lineTo(ax + pw / 2, ay - hh + bt * 0.6 + bh);
      scratchB.close();
      c.drawPath(scratchB, fillPaint(bn.fill));
      strokePaint.setColor(Skia.Color(GANTRY_EDGE));
      strokePaint.setAlphaf(0.9);
      strokePaint.setStrokeWidth(0.9);
      c.drawPath(scratchB, strokePaint);
      if (bn.text) {
        const mx = (ax + bx) / 2;
        const my = (ay + by) / 2 - hh + bt * 0.6 + bh / 2;
        drawFinishText(c, bn.text, mx, my, bh * 0.62 / CAP_HEIGHT, bn.color);
      }
    }
    if (g.clock) {
      const ck2 = g.clock;
      const p = pt(y, ck2.k, tmpA);
      const u = (p[0] - ax) / (bx - ax || 1);
      const w = ck2.w * s;
      const h = ck2.h * s;
      if (ck2.onTop) {
        // standing on the beam: two short feet, the display above them
        const base = ay + (by - ay) * u - hh - bt * 0.4;
        const feet = pw / 3;
        c.drawRect(Skia.XYWHRect(p[0] - w * 0.38, base - feet, pw * 0.23, feet), body);
        c.drawRect(Skia.XYWHRect(p[0] + w * 0.38 - pw * 0.23, base - feet, pw * 0.23, feet), body);
        c.drawRect(Skia.XYWHRect(p[0] - w / 2 - pw * 0.13, base - feet - h - pw * 0.13, w + pw * 0.27, h + pw * 0.27), body);
        c.drawRect(Skia.XYWHRect(p[0] - w / 2, base - feet - h, w, h), fillPaint(ck2.fill));
        drawFinishText(c, ck2.text, p[0], base - feet - h / 2, (h * 0.56) / CAP_HEIGHT, ck2.color);
      } else {
        const top = ay + (by - ay) * u - hh + bt * 0.6 + (g.banner ? g.banner.h * s : 0);
        c.drawRect(Skia.XYWHRect(p[0] - w / 2, top + pw * 0.25, w, h), fillPaint(ck2.fill));
        drawFinishText(c, ck2.text, p[0], top + pw * 0.25 + h / 2, (h * 0.5) / CAP_HEIGHT, ck2.color);
        c.drawRect(Skia.XYWHRect(p[0] - pw * 0.07, top, pw * 0.14, pw * 0.25), body);
      }
    }
  }

  function drawFinish(c: SkCanvas, yM: number, gold: number) {
    const fin = model.finish;
    const place = (list: typeof fin.under) => {
      for (const fs of list ?? []) placeOne(c, yM, fs, gold);
    };
    drawShapes(c, yM, gold);
    place(fin.under);

    const yC = yM + fin.yBottom;
    const quad = (k0: number, k1: number, s0: number, s1: number): SkPath => {
      // s0/s1 = distance from the near edge, in rows (tangent mode: along the road tangent)
      if (fin.tangent) {
        const c0 = pt(yC + 1, ck);
        const x0 = c0[0];
        const y0 = c0[1];
        const c1 = pt(yC - 1, ck);
        let tx = c1[0] - x0;
        let ty = c1[1] - y0;
        const tl = Math.hypot(tx, ty) || 1;
        tx /= tl;
        ty /= tl;
        const a = pt(yC, k0).slice();
        const b = pt(yC, k1).slice();
        return polyPath([
          [a[0] + tx * s0, a[1] + ty * s0],
          [b[0] + tx * s0, b[1] + ty * s0],
          [b[0] + tx * s1, b[1] + ty * s1],
          [a[0] + tx * s1, a[1] + ty * s1],
        ]);
      }
      const a0 = pt(yC - s0, k0).slice();
      const b0 = pt(yC - s0, k1).slice();
      const b1 = pt(yC - s1, k1).slice();
      const a1 = pt(yC - s1, k0).slice();
      return polyPath([a0, b0, b1, a1]);
    };
    const d = fin.depth;
    const cs = d * fin.creamFrom;
    const ce = d * fin.creamTo;
    const ch = fin.checker;
    if (ch) {
      // checkered line: gold edges, then dark / cream cells between them (non-tangent bands only)
      c.drawPath(quad(fin.k0, fin.k1, 0, d), fillPaint(fin.gold));
      scratch.reset();
      scratchB.reset();
      const dk = (fin.k1 - fin.k0) / ch.cols;
      const ds = (ce - cs) / ch.rows;
      for (let i = 0; i < ch.cols; i++) {
        for (let j = 0; j < ch.rows; j++) {
          const tgt = (i + j) % 2 === 0 ? scratch : scratchB;
          const k0 = fin.k0 + i * dk;
          const s0 = cs + j * ds;
          const q0 = pt(yC - s0, k0, tmpA);
          tgt.moveTo(q0[0], q0[1]);
          const q1 = pt(yC - s0, k0 + dk, tmpA);
          tgt.lineTo(q1[0], q1[1]);
          const q2 = pt(yC - s0 - ds, k0 + dk, tmpA);
          tgt.lineTo(q2[0], q2[1]);
          const q3 = pt(yC - s0 - ds, k0, tmpA);
          tgt.lineTo(q3[0], q3[1]);
          tgt.close();
        }
      }
      c.drawPath(scratch, fillPaint(ch.a));
      c.drawPath(scratchB, fillPaint(ch.b));
    } else {
      c.drawPath(quad(fin.k0, fin.k1, 0, d), fillPaint(fin.gold));
      c.drawPath(quad(fin.k0, fin.k1, cs, ce), fillPaint(fin.cream, 0.92));
    }
    if (fin.notches) {
      const nt = fin.notches;
      const path = Skia.Path.Make();
      for (const k of nt.ks) {
        const a0 = pt(yC - cs, k - nt.half).slice();
        const b0 = pt(yC - cs, k + nt.half).slice();
        const b1 = pt(yC - ce, k + nt.half).slice();
        const a1 = pt(yC - ce, k - nt.half).slice();
        path.moveTo(a0[0], a0[1]);
        path.lineTo(b0[0], b0[1]);
        path.lineTo(b1[0], b1[1]);
        path.lineTo(a1[0], a1[1]);
        path.close();
      }
      c.drawPath(path, fillPaint(nt.color));
    }
    place(fin.over);
  }

  const placeOne = (c: SkCanvas, yM: number, fs: TravelFinishSprite, gold: number) => {
    const y = yM + fs.yOff;
    if (y > 690 || y < 12) return;
    if (fs.g && gold < 0.02) return;
    const p = pt(y, fs.k, tmpA);
    if (p[0] < -80 || p[0] > 470) return;
    const z = sc(y) / fs.ref;
    if (fs.g && gold < 0.98) {
      layerPaint.setAlphaf(gold);
      c.saveLayer(layerPaint);
    } else c.save();
    c.translate(p[0], p[1]);
    c.scale(z, z);
    c.drawPicture(assets.sprites[fs.sprite]);
    c.restore();
  };

  return { draw, finish: (f, tl) => { const y = finishRow(f, tl); return y == null ? null : { yM: y }; } };
}
