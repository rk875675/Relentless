// The moving parts of the travel scene, drawn with Skia into one SkPicture per frame (scene units, 393 x 574):
// centre dashes / cross marks, the purple "travelled" strip, roadside props, water glints, the finish area and,
// on the marathon, the cut-off of the road at the finish line. The static art is recorded once into pictures.
// Skia is injected (never imported here) so this file also runs against a mock canvas in tests.
//
// Everything that moves stands on the ground: it has a fixed distance along the road (a day, `u`) and a fixed lateral
// position (`k`), and is projected through the road's own camera each frame: row = Y(u - focus), then x / scale from the
// road's rails at that row. So it speeds up as it comes nearer, shrinks smoothly toward the horizon, and its size always
// matches the road's width at its row. Sprites (props and the finish dressing) are drawn far to near in one pass.
// Per frame this does no allocation beyond the recorded picture: paths, paints and the item pool are reused.
import type { SkCanvas, SkPaint, SkPath, SkPicture } from '@shopify/react-native-skia';
import type { SkiaModule } from './skiaModule';
import { BLOCK_GLYPHS, BLOCK_STEM, BLOCK_TRACKING, CAP_HEIGHT, GLYPHS } from './glyphs';
import { createGeometry, type Geometry } from './geometry';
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

/** What the sprite pass draws for one frame (props and the finish dressing): screen position, scale, opacity and bounds. */
export interface WorldItem {
  /** stable per ground position: the same prop copy has the same id from frame to frame */
  id: number;
  kind: 'prop' | 'finish';
  /** distance ahead of the focused day (days) and lateral position on the road: the item's fixed ground position */
  q: number;
  k: number;
  /** ground point on screen */
  x: number;
  y: number;
  /** sprite scale (1 = authored size) */
  z: number;
  alpha: number;
  /** bounds of the solid art on screen (glow / shadow excluded) */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Where the finish gantry stands (screen px): feet A / B on the line's centre stripe, the line's own centre row, and the drawn sizes. */
export interface GantryGeom {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** mean row of the feet */
  y: number;
  /** horizontal distance between the feet */
  wx: number;
  /** slope of the line between the feet (the beam follows it) */
  slope: number;
  /** the road's width at the line, in px at the road's own scale there */
  span: number;
  /** height of the top of the beam above the feet / post width / beam face depth */
  h: number;
  pw: number;
  bd: number;
}

export interface World {
  /** The frame's moving art, recorded at `scale` screen points per scene unit (default 1). */
  draw: (f: number, tl: Timeline, scale?: number) => SkPicture;
  /** Test hook: the gantry's footprint for this frame, or null (no meet / no gantry). Never called by the app. */
  gantry: (f: number, tl: Timeline) => GantryGeom | null;
  /** Where the finish area stands this frame (null when there is no meet). */
  finish: (f: number, tl: Timeline) => FinishState | null;
  /** Test hook: every sprite the frame would draw. Allocates; never called by the app. */
  probe: (f: number, tl: Timeline) => WorldItem[];
}

const W = 393;
const H = 574;
/** The travelled strip runs between these centre-line rows (far end under the fog .. past the near edge), sampled every STRIP_STEP rows. */
const STRIP_TOP = 22;
const STRIP_BOTTOM = 620;
const STRIP_STEP = 4;
/** Things rise out of the horizon fog between these rows (opacity 0 -> 1); the road's fog column is already opaque above ~34. */
export const FOG_ENTER: [number, number] = [46, 72];
/**
 * ... and the top of a sprite must be below the static horizon art (skyline, far woods, ridge: all above row ~38) before it
 * shows: a tall prop rises out of the fog without ever standing over the distant scenery.
 */
export const HORIZON_TOP: [number, number] = [38, 46];
/**
 * Per course, for roadside props: on the cross-country course everything static up there (ridges, treelines) is farther away
 * than anything that moves, so a prop may stand in front of it and only has to stay below the app-background fade.
 */
const PROP_HORIZON_TOP: Record<string, [number, number]> = { xc: [14, 24] };
/** The sampled road ends here. */
const ROW_MIN = 22;
const ROW_MAX = 620;
const RIB_STEP = 6;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const jit = (n: number, a: number) => {
  const x = Math.sin(n * 12.9898 + a * 78.233) * 43758.5453;
  return x - Math.floor(x);
};
/**
 * The ground light under the focus stop: a soft pool on the road, a feathered radial gradient (faint cool-white / lavender,
 * no outline) squashed to the road's perspective. Radius in scene px, and the squash (height / width) per course.
 */
const POOL_RX = 50;
const POOL_FLAT: Record<string, number> = { marathon: 0.5, track: 0.46, xc: 0.44 };
const POOL_STOPS: [number, string][] = [
  [0, 'rgba(216,212,245,0.3)'],
  [0.4, 'rgba(216,212,245,0.15)'],
  [0.72, 'rgba(216,212,245,0.05)'],
  [1, 'rgba(216,212,245,0)'],
];
const NUM_STR: string[] = Array.from({ length: 100 }, (_, i) => String(i));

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
const FOG_COLOR: Record<string, string> = { marathon: '#1E2635', track: '#423E36', xc: '#2B3A36' };
/** Lateral extent of the road corridor (the course's own k unit) that the fog column covers. */
const FOG_K: Record<string, [number, number]> = { marathon: [-1.3, 1.3], track: [-0.4, 6.4], xc: [-2.8, 2.8] };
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
  /** sprite bounds (local units) used to cull a copy only when it is entirely off screen */
  bx0: number;
  by0: number;
  bx1: number;
  by1: number;
  /** last day offset at which a copy can still show: where its top edge leaves the bottom of the screen */
  qExit: number;
  /** solid-art bounds (local units) reported by `probe` */
  cx0: number;
  cy0: number;
  cx1: number;
  cy1: number;
}
/** A sprite the frame will draw. Pooled: the objects are reused every frame. */
interface Item extends WorldItem {
  sp: number;
  texts: TravelText[] | undefined;
  num: number;
  /** local bounds of the solid art, copied from its prop / finish sprite */
  cx0: number;
  cy0: number;
  cx1: number;
  cy1: number;
  /** local bounds of everything it draws (glow / shadow / text included): the extent of its fade layer */
  bx0: number;
  by0: number;
  bx1: number;
  by1: number;
}

export function createWorld(S: SkiaModule, geo: Geometry, assets: Assets): World {
  const { model, Y, Yinv, sc, pt, ptRaw } = geo;
  const { Skia } = S;
  const ck = model.centerK;
  const fin = model.finish;
  const bounds = Skia.XYWHRect(0, 0, W, H);
  // One recorder and two scratch rects serve every frame (a recorded draw keeps its own copy of a rect): nothing native is
  // allocated per frame but the picture itself, so memory stays flat however long the road is scrolled.
  const recorder = Skia.PictureRecorder();
  const rectS = Skia.XYWHRect(0, 0, 1, 1);
  const layerRect = Skia.XYWHRect(0, 0, 1, 1);
  const R = (x: number, y: number, w: number, h: number) => {
    rectS.setXYWH(x, y, w, h);
    return rectS;
  };
  const [PROP_END_A, PROP_END_B] = model.meta.propEnd;
  const propHz = PROP_HORIZON_TOP[model.course] ?? HORIZON_TOP;

  // Ground positions are visible between these day offsets: from where things melt into the fog to just below the screen
  // (a tall sprite whose base is below the screen can still show its top).
  const qEnter = Yinv(FOG_ENTER[0]);
  const qExit = Yinv(H + 120);
  // the finish dressing is tall and near: it is looked at while any of it is inside the modelled road
  const qCap = Yinv(geo.rowCap);
  // the farthest the finish dressing reaches back (days, <= 0) and forward (>= 0)
  let finBack = 0;
  let finFwd = 0;
  {
    const see = (d: number) => {
      finBack = Math.min(finBack, d);
      finFwd = Math.max(finFwd, d);
    };
    for (const s of fin.ground ?? []) {
      if (s.t === 'x') see(s.y);
      else if (s.t === 'q' || s.t === 'l' || s.t === 'w' || s.t === 'd') {
        see(s.y0);
        see(s.y1);
      }
    }
    for (const s of fin.under ?? []) see(s.yOff);
    for (const s of fin.over ?? []) see(s.yOff);
    see(fin.yBottom);
  }

  // ---- paints: one per colour, its opacity set at the call (a recorded draw keeps its own copy of the state)
  const paints = new Map<string, SkPaint>();
  const fill = (color: string, alpha = 1): SkPaint => {
    let p = paints.get(color);
    if (!p) {
      p = Skia.Paint();
      p.setAntiAlias(true);
      p.setColor(Skia.Color(color));
      paints.set(color, p);
    }
    p.setAlphaf(alpha);
    return p;
  };
  const strokePaint = Skia.Paint();
  strokePaint.setAntiAlias(true);
  strokePaint.setStyle(S.PaintStyle.Stroke);
  strokePaint.setStrokeCap(S.StrokeCap.Round);
  strokePaint.setStrokeJoin(S.StrokeJoin.Round);
  const strokeColors = new Map<string, ReturnType<typeof Skia.Color>>();
  const stroke = (color: string, alpha: number, width: number): SkPaint => {
    let col = strokeColors.get(color);
    if (!col) {
      col = Skia.Color(color);
      strokeColors.set(color, col);
    }
    strokePaint.setColor(col);
    strokePaint.setAlphaf(alpha);
    strokePaint.setStrokeWidth(width);
    return strokePaint;
  };
  const layerPaint = Skia.Paint();
  const poolPaint = Skia.Paint();
  poolPaint.setAntiAlias(true);
  poolPaint.setShader(
    Skia.Shader.MakeRadialGradient(
      { x: 0, y: 0 },
      1,
      POOL_STOPS.map(([, c]) => Skia.Color(c)),
      POOL_STOPS.map(([o]) => o),
      S.TileMode.Clamp,
    ),
  );
  const poolFlat = POOL_FLAT[model.course] ?? 0.5;
  const poolY = Y(0);
  const poolX = geo.cx(poolY);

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
    for (let i = 0; i < str.length; i++) {
      const g = GLYPHS[str[i]];
      if (!g) continue;
      total += g.w * GLYPH_SX * u;
      count++;
    }
    total += Math.max(0, count - 1) * gap;
    const paint = stroke(t.color, t.alpha ?? 1, sw / u);
    c.save();
    if (t.flat !== undefined && t.flat !== 1) {
      c.translate(t.x, t.y);
      c.scale(1, t.flat);
      c.translate(-t.x, -t.y);
    }
    let cur = t.x - total / 2;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      const g = GLYPHS[ch];
      if (!g) continue;
      const path = glyphPath(ch);
      if (path) {
        c.save();
        c.translate(cur, t.y - u / 2);
        c.scale(u, u);
        c.drawPath(path, paint);
        c.restore();
      }
      cur += g.w * GLYPH_SX * u + gap;
    }
    c.restore();
  }

  // ---- block lettering (the gantry's FINISH): filled capitals, one path per glyph, flat-ended strokes for the S
  const letterStroke = Skia.Paint();
  letterStroke.setAntiAlias(true);
  letterStroke.setStyle(S.PaintStyle.Stroke);
  letterStroke.setStrokeCap(S.StrokeCap.Butt);
  letterStroke.setStrokeJoin(S.StrokeJoin.Miter);
  letterStroke.setStrokeWidth(BLOCK_STEM);
  const blockPaths = new Map<string, SkPath>();
  const blockPath = (ch: string): SkPath | null => {
    let bp = blockPaths.get(ch);
    if (bp) return bp;
    const g = BLOCK_GLYPHS[ch];
    const path = g ? Skia.Path.MakeFromSVGString(g.d) : null;
    if (!path) return null;
    bp = path;
    blockPaths.set(ch, bp);
    return bp;
  };
  /** Width of `str` in block capitals, in cap heights (ink only, kerned). */
  const blockWidth = (str: string): number => {
    let w = 0;
    for (let i = 0; i < str.length; i++) {
      const g = BLOCK_GLYPHS[str[i]];
      if (!g) continue;
      w += g.w;
      if (i < str.length - 1) w += BLOCK_TRACKING + (g.kern?.[str[i + 1]] ?? 0);
    }
    return w;
  };
  /** `str` in block capitals, centred on (cx, cy), `cap` px tall. */
  function drawBlockText(c: SkCanvas, str: string, cx: number, cy: number, cap: number, color: string, alpha: number) {
    const fillP = fill(color, alpha);
    letterStroke.setColor(Skia.Color(color));
    letterStroke.setAlphaf(alpha);
    let x = cx - (blockWidth(str) * cap) / 2;
    for (let i = 0; i < str.length; i++) {
      const g = BLOCK_GLYPHS[str[i]];
      if (!g) continue;
      const path = blockPath(str[i]);
      if (path) {
        c.save();
        c.translate(x, cy - cap / 2);
        c.scale(cap, cap);
        c.drawPath(path, g.stroke ? letterStroke : fillP);
        c.restore();
      }
      x += (g.w + BLOCK_TRACKING + (g.kern?.[str[i + 1]] ?? 0)) * cap;
    }
  }
  /** Width of `str` in the thin stroke font at cap height `cap` (what drawText lays out). */
  const thinWidth = (str: string, cap: number): number => {
    const sw = cap * 0.2;
    const u = Math.max(0.4, cap - sw);
    const gap = sw * 1.1;
    let total = 0;
    let count = 0;
    for (let i = 0; i < str.length; i++) {
      const g = GLYPHS[str[i]];
      if (!g) continue;
      total += g.w * GLYPH_SX * u;
      count++;
    }
    return total + Math.max(0, count - 1) * gap;
  };

  // ---- props: reference position -> day offset, and the bounds used to cull / report each copy
  const spriteOf = (i: number | undefined) => (i != null ? model.sprites[i] : undefined);
  const textBox = (texts: TravelText[] | undefined): [number, number, number, number] => {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const t of texts ?? []) {
      const w = t.s.length * t.size * 0.62 * GLYPH_SX * 0.7;
      const h = t.size * CAP_HEIGHT * (t.flat ?? 1);
      x0 = Math.min(x0, t.x - w / 2);
      x1 = Math.max(x1, t.x + w / 2);
      y0 = Math.min(y0, t.y - h / 2);
      y1 = Math.max(y1, t.y + h / 2);
    }
    return Number.isFinite(x0) ? [x0, y0, x1, y1] : [0, 0, 0, 0];
  };
  const propRt: PropRt[] = model.props.map((p) => {
    const s = spriteOf(p.sprite);
    const tb = textBox(p.texts);
    const full: [number, number, number, number] = s ? [s.x, s.y, s.x + s.w, s.y + s.h] : tb;
    const core: [number, number, number, number] = s ? (s.core ?? full) : tb;
    // a tall sprite whose base is far below the screen can still show its top: find the base row where the top reaches the bottom edge
    let rowExit = H;
    for (let r = H; r <= H + 700; r += 4) {
      rowExit = r;
      if (r + full[1] * (sc(r) / p.ref) > H) break;
    }
    // (the centre row can differ from the sprite's own row by the lane's offset: leave some margin)
    return { p, q0: Yinv(p.row), qExit: Yinv(Math.min(rowExit + 60, geo.rowCap)), bx0: full[0], by0: full[1], bx1: full[2], by1: full[3], cx0: core[0], cy0: core[1], cx1: core[2], cy1: core[3] };
  });
  const glints = model.glints;
  const glintQ0 = glints ? Yinv(glints.row) : 0;
  const glintSlots = glints ? Math.ceil((qExit - qEnter) / glints.period) + 2 : 1;

  const tmpA = [0, 0];
  const tmpB = [0, 0];
  // ---- the item pool (props + finish sprites), drawn far to near
  const pool: Item[] = [];
  let poolN = 0;
  const nextItem = (): Item => {
    if (poolN === pool.length) {
      pool.push({
        id: 0, kind: 'prop', q: 0, k: 0, x: 0, y: 0, z: 1, alpha: 1, x0: 0, y0: 0, x1: 0, y1: 0,
        sp: -1, texts: undefined, num: 0, cx0: 0, cy0: 0, cx1: 0, cy1: 0, bx0: 0, by0: 0, bx1: 0, by1: 0,
      });
    }
    return pool[poolN++];
  };
  const sortPool = () => {
    for (let i = 1; i < poolN; i++) {
      const it = pool[i];
      let j = i - 1;
      while (j >= 0 && pool[j].y > it.y) {
        pool[j + 1] = pool[j];
        j--;
      }
      pool[j + 1] = it;
    }
  };

  /** Gold accent amount 0..1: eases in over the last ~3 days before the meet. */
  const goldAmount = (f: number, tl: Timeline): number => {
    if (tl.meet == null) return 0;
    const t = clamp((3.3 - (tl.meet - f)) / 2.5, 0, 1);
    return t * t * (3 - 2 * t);
  };

  /** The finish dressing's sprites join the pool: each stands at a fixed distance from the meet day. */
  function addFinishSprites(list: TravelFinishSprite[] | undefined, base: number, qm: number, gold: number) {
    if (!list) return;
    for (let i = 0; i < list.length; i++) {
      const fs = list[i];
      if (fs.g && gold < 0.02) continue;
      const ys = Y(qm + fs.yOff);
      if (ys > geo.rowCap) continue;
      const spr = model.sprites[fs.sprite];
      const pp = pt(ys, fs.k, tmpA);
      const z = sc(ys) / fs.ref;
      const core = spr.core ?? [spr.x, spr.y, spr.x + spr.w, spr.y + spr.h];
      const a = smooth(FOG_ENTER[0], FOG_ENTER[1], ys) * smooth(HORIZON_TOP[0], HORIZON_TOP[1], pp[1] + core[1] * z) * (fs.g ? gold : 1);
      if (a <= 0.004) continue;
      if (pp[0] + spr.x * z > W || pp[0] + (spr.x + spr.w) * z < 0 || pp[1] + spr.y * z > H || pp[1] + (spr.y + spr.h) * z < 0) continue;
      const it = nextItem();
      it.id = 100000 + base + i;
      it.kind = 'finish';
      it.q = qm + fs.yOff;
      it.k = fs.k;
      it.x = pp[0];
      it.y = pp[1];
      it.z = z;
      it.alpha = a;
      it.sp = fs.sprite;
      it.texts = undefined;
      it.num = 0;
      it.cx0 = core[0];
      it.cy0 = core[1];
      it.cx1 = core[2];
      it.cy1 = core[3];
      it.bx0 = spr.x;
      it.by0 = spr.y;
      it.bx1 = spr.x + spr.w;
      it.by1 = spr.y + spr.h;
    }
  }

  function collect(f: number, tl: Timeline) {
    poolN = 0;
    const meet = tl.meet;
    const today = tl.today;
    for (let pi = 0; pi < propRt.length; pi++) {
      const o = propRt[pi];
      const p = o.p;
      const T = p.period;
      const sh = p.shift ?? 0;
      const u0 = today + o.q0;
      const nlo = Math.ceil((f + qEnter - u0 - sh) / T);
      const nhi = Math.floor((f + o.qExit - u0 - sh) / T);
      // mile signs count down from the meet: the last one that is still drawn is the last mile
      const nLast = p.numbered != null && meet != null ? Math.floor((meet + PROP_END_B - u0 - sh) / T) : 0;
      for (let n = nlo; n <= nhi; n++) {
        const u = u0 + n * T + sh;
        const ys = Y(u - f);
        if (ys > geo.rowCap) continue;
        let a = smooth(FOG_ENTER[0], FOG_ENTER[1], ys);
        if (a <= 0) continue;
        let num = 0;
        if (p.numbered != null) {
          if (meet == null) continue;
          num = p.numbered - (nLast - n);
          if (num < 1) continue;
        }
        if (p.endsAtMeet && meet != null) {
          a *= 1 - smooth(PROP_END_A, PROP_END_B, u - meet);
          if (a <= 0.002) continue;
        }
        const pp = pt(ys, p.k, tmpA);
        const z = sc(ys) / p.ref;
        a *= smooth(propHz[0], propHz[1], pp[1] + o.cy0 * z);
        if (a <= 0.002) continue;
        // cull only copies that are entirely off screen, so nothing ever pops in view
        if (pp[0] + o.bx0 * z > W || pp[0] + o.bx1 * z < 0 || pp[1] + o.by0 * z > H || pp[1] + o.by1 * z < 0) continue;
        const it = nextItem();
        it.id = pi * 1000 + (n + 500);
        it.kind = 'prop';
        it.q = u - f;
        it.k = p.k;
        it.x = pp[0];
        it.y = pp[1];
        it.z = z;
        it.alpha = a;
        it.sp = p.sprite ?? -1;
        it.texts = p.texts;
        it.num = num;
        it.cx0 = o.cx0;
        it.cy0 = o.cy0;
        it.cx1 = o.cx1;
        it.cy1 = o.cy1;
        it.bx0 = o.bx0;
        it.by0 = o.by0;
        it.bx1 = o.bx1;
        it.by1 = o.by1;
      }
    }
    if (meet != null) {
      const qm = meet - f;
      if (qm + finBack < qCap) {
        const gold = goldAmount(f, tl);
        addFinishSprites(fin.under, 0, qm, gold);
        addFinishSprites(fin.over, 5000, qm, gold);
      }
    }
    sortPool();
  }

  // scratch objects reused by every frame (no per-frame allocation of paths / text records)
  const scratch = Skia.Path.Make();
  const scratchB = Skia.Path.Make();
  const clipScratch = Skia.Path.Make();
  const aboveScratch = Skia.Path.Make();
  const strip = Skia.Path.Make();
  const txt: TravelText = { s: '', x: 0, y: 0, size: 10, weight: 800, color: '#fff' };
  const markPaths = model.marks.map(() => ({ ahead: Skia.Path.Make(), behind: Skia.Path.Make() }));
  const GANTRY_EDGE = '#5E6B84';
  // the marathon's cut line (set in draw each frame: point on the line + slope)
  let chordX = 0;
  let chordY = 0;
  let chordM = 0;

  const qOfRow = (row: number) => Yinv(row);
  const Q_ROW_MIN = qOfRow(ROW_MIN);
  const Q_ROW_MAX = qOfRow(ROW_MAX);

  function draw(f: number, tl: Timeline, scale = 1): SkPicture {
    bounds.setXYWH(0, 0, W * scale, H * scale);
    const c = recorder.beginRecording(bounds);
    c.save();
    if (scale !== 1) c.scale(scale, scale);
    const meet = tl.meet;
    const today = tl.today;
    const qm = meet != null ? meet - f : 0;
    // the finish area exists while any of it can be on screen
    const finishOn = meet != null && qm + finBack < qCap;
    const yM = finishOn ? Y(qm) : null;

    // ---- marathon: the road ends at the finish line (cover = the environment drawn again below the line)
    let clipped = false;
    if (finishOn && model.endsAtFinish && fin.clipK != null) {
      const yC = Y(qm + fin.yBottom);
      const A = pt(yC, ck - fin.clipK, tmpA);
      const B = pt(yC, ck + fin.clipK, tmpB);
      const m = (B[1] - A[1]) / (B[0] - A[0]);
      chordX = A[0];
      chordY = A[1];
      chordM = m;
      const yl = A[1] + m * (-60 - A[0]);
      const yr = A[1] + m * (460 - A[0]);
      clipScratch.reset();
      clipScratch.moveTo(-60, yl);
      clipScratch.lineTo(460, yr);
      clipScratch.lineTo(460, 700);
      clipScratch.lineTo(-60, 700);
      clipScratch.close();
      c.save();
      c.clipPath(clipScratch, S.ClipOp.Intersect, true);
      c.drawPicture(assets.bg);
      c.restore();
      aboveScratch.reset();
      aboveScratch.moveTo(-60, -60);
      aboveScratch.lineTo(460, -60);
      aboveScratch.lineTo(460, yr);
      aboveScratch.lineTo(-60, yl);
      aboveScratch.close();
      clipped = true;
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
        strip.reset();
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
        c.drawPath(strip, fill(pr.color, pr.alpha));
      }
    }

    // ---- marks (dashes, ticks, breakline): grey ahead, purple behind today when the mark says so. A dash is clipped, never
    // dropped: its far end slides into the horizon fog row by row and the part beyond the finish ends at the finish line.
    if (clipped) {
      c.save();
      c.clipPath(aboveScratch, S.ClipOp.Intersect, true);
    }
    for (let mi = 0; mi < model.marks.length; mi++) {
      const mk = model.marks[mi];
      const P = mk.period;
      const sh = mk.shift ?? 0;
      const j0 = Math.floor((f + qEnter - sh - mk.len) / P) - 1;
      const j1 = Math.ceil((f + qExit - sh) / P);
      const { ahead, behind } = markPaths[mi];
      ahead.reset();
      behind.reset();
      let any = false;
      let anyBehind = false;
      const uEnd = meet != null ? meet + model.meta.endMarkPad : Infinity;
      for (let j = j0; j <= j1; j++) {
        const ua = j * P + sh;
        if (ua >= uEnd) continue;
        const uTo = Math.min(ua + mk.len, uEnd);
        const yFar = Y(ua - f);
        const yNearEnd = Y(uTo - f);
        if (yNearEnd < mk.minRow || yFar > ROW_MAX - 20) continue;
        const isBehind = mk.behindColor != null && ua + mk.len / 2 < today;
        const target = isBehind ? behind : ahead;
        for (let si = 0; si < mk.segs.length; si++) {
          const k0 = mk.segs[si][0];
          const k1 = mk.segs[si][1];
          for (let s = 0; s <= mk.steps; s++) {
            const row = clamp(Y(ua + ((uTo - ua) * s) / mk.steps - f), mk.minRow, ROW_MAX - 20);
            const p = pt(row, k0, tmpA);
            if (s === 0) target.moveTo(p[0], p[1]);
            else target.lineTo(p[0], p[1]);
          }
          for (let s = mk.steps; s >= 0; s--) {
            const row = clamp(Y(ua + ((uTo - ua) * s) / mk.steps - f), mk.minRow, ROW_MAX - 20);
            const p = pt(row, k1, tmpB);
            target.lineTo(p[0], p[1]);
          }
          target.close();
        }
        if (isBehind) anyBehind = true;
        else any = true;
      }
      if (any) c.drawPath(ahead, fill(mk.color, mk.alpha ?? 1));
      if (anyBehind) c.drawPath(behind, fill(mk.behindColor as string, mk.alpha ?? 1));
    }
    if (clipped) c.restore();

    // ---- water glints (marathon): one tiny bar per slot, re-randomised per copy; each stands at a fixed ground position
    if (glints) {
      const u0 = today + glintQ0;
      for (let i = 0; i < glints.count; i++) {
        const sh = i * glints.shiftStep;
        const nlo = Math.ceil((f + qEnter - u0 - sh) / glints.period) - 1;
        const nhi = Math.floor((f + qExit - u0 - sh) / glints.period) + 1;
        for (let n = nlo; n <= nhi; n++) {
          const j = ((n % glintSlots) + glintSlots) % glintSlots;
          const u = u0 + n * glints.period + sh + (jit(j, 1) - 0.5) * glints.period * 0.9;
          const ys = Y(u - f);
          const fade = smooth(FOG_ENTER[0], FOG_ENTER[1], ys);
          if (fade <= 0 || ys > H) continue;
          const k = glints.k0 + jit(j, 2) * glints.kSpan;
          const p = pt(ys, k, tmpA);
          const s = sc(ys);
          const w = (4 + jit(j, 3) * 10) * s * 1.6;
          if (p[0] + w < 0 || p[0] > W) continue;
          const h = Math.max(0.8, 1.1 * s);
          c.drawRect(R(p[0], p[1], w, h), fill(glints.color, glints.alpha * fade));
        }
      }
    }

    // ---- the finish: ground shapes and the band first (they lie on the road), then every sprite far to near
    collect(f, tl);
    const gold = finishOn ? goldAmount(f, tl) : 0;
    if (finishOn) {
      drawShapes(c, qm, gold);
      drawFinishBand(c, qm);
    }
    // the focus spot's light lies on the road, under everything that stands on it (the pins are drawn over the picture)
    c.save();
    c.translate(poolX, poolY);
    c.scale(POOL_RX, POOL_RX * poolFlat);
    c.drawCircle(0, 0, 1, poolPaint);
    c.restore();
    for (let i = 0; i < poolN; i++) drawItem(c, pool[i]);

    c.drawPicture(assets.fog);
    // the finish arch / timing gantry stands in front of the haze (it is the star of the road)
    if (finishOn && yM != null && fin.gantries) {
      for (let i = 0; i < fin.gantries.length; i++) drawGantry(c, qm, fin.gantries[i], gold);
    }
    c.restore();
    return recorder.finishRecordingAsPicture();
  }

  function drawItem(c: SkCanvas, it: Item) {
    const layer = it.alpha < 0.998;
    if (layer) {
      layerPaint.setAlphaf(it.alpha);
      // the fade layer covers just this sprite: an unbounded layer is a full-screen offscreen pass for every fading item
      const w = (it.bx1 - it.bx0) * it.z;
      const h = (it.by1 - it.by0) * it.z;
      const pad = 2 + 0.15 * Math.max(w, h);
      layerRect.setXYWH(it.x + it.bx0 * it.z - pad, it.y + it.by0 * it.z - pad, w + 2 * pad, h + 2 * pad);
      c.saveLayer(layerPaint, layerRect);
    } else c.save();
    c.translate(it.x, it.y);
    c.scale(it.z, it.z);
    if (it.sp >= 0) c.drawPicture(assets.sprites[it.sp]);
    if (it.texts) {
      for (let i = 0; i < it.texts.length; i++) {
        const t = it.texts[i];
        drawText(c, t.s === '#' ? NUM_STR[clamp(it.num, 0, 99)] : t.s, t);
      }
    }
    c.restore();
  }

  /**
   * Ribbon between rails k0..k1 over days [d0, d1] from the meet (sampled evenly in days, rows clamped to the sampled road)
   * into `path`. With `chord`, a ribbon that starts on screen has its top edge on the marathon's cut line.
   */
  function addRibbon(path: SkPath, k0: number, k1: number, qa: number, qb: number, chord: boolean): boolean {
    const lo = Math.max(qa, Q_ROW_MIN);
    const hi = Math.min(qb, Q_ROW_MAX);
    if (hi <= lo) return false;
    const rows = Y(hi) - Y(lo);
    if (rows < 0.5) return false;
    const n = Math.max(1, Math.ceil(rows / RIB_STEP));
    const cut = chord && qa >= Q_ROW_MIN;
    for (let i = 0; i <= n; i++) {
      const p = pt(Y(lo + ((hi - lo) * i) / n), k0, tmpA);
      const py = i === 0 && cut ? chordY + chordM * (p[0] - chordX) : p[1];
      if (i === 0) path.moveTo(p[0], py);
      else path.lineTo(p[0], py);
    }
    for (let i = n; i >= 0; i--) {
      const p = pt(Y(lo + ((hi - lo) * i) / n), k1, tmpB);
      path.lineTo(p[0], i === 0 && cut ? chordY + chordM * (p[0] - chordX) : p[1]);
    }
    path.close();
    return true;
  }

  /** Open polyline along days [qa, qb] from lateral k to k1 (k1 = k: a rail), into `path`; the lateral move is linear in days. */
  function addLine(path: SkPath, k: number, k1: number, qa: number, qb: number, lift: number): boolean {
    const lo = Math.max(qa, Q_ROW_MIN);
    const hi = Math.min(qb, Q_ROW_MAX);
    if (hi <= lo) return false;
    const rows = Y(hi) - Y(lo);
    if (rows < 0.5) return false;
    const n = Math.max(1, Math.ceil(rows / RIB_STEP));
    const span = qb - qa || 1;
    for (let i = 0; i <= n; i++) {
      const q = lo + ((hi - lo) * i) / n;
      const y = Y(q);
      const p = pt(y, k + (k1 - k) * ((q - qa) / span), tmpA);
      const py = lift ? p[1] - lift * sc(y) : p[1];
      if (i === 0) path.moveTo(p[0], py);
      else path.lineTo(p[0], py);
    }
    return true;
  }

  const crowdPaths: SkPath[] = [Skia.Path.Make(), Skia.Path.Make(), Skia.Path.Make(), Skia.Path.Make(), Skia.Path.Make(), Skia.Path.Make()];
  function drawCrowd(c: SkCanvas, qm: number, sh: Extract<TravelFinishShape, { t: 'd' }>, alpha: number) {
    const nc = Math.min(sh.c.length, crowdPaths.length);
    for (let i = 0; i < nc; i++) crowdPaths[i].reset();
    const cnt = Math.floor((sh.y1 - sh.y0) / sh.step);
    for (let i = 0; i < sh.ks.length; i++) {
      for (let j = 0; j <= cnt; j++) {
        const hsh = jit(i * 131 + j, sh.seed);
        if (hsh < 0.1) continue;
        const y = Y(qm + sh.y0 + j * sh.step + (jit(j, i + 7) - 0.5) * sh.step * 0.6);
        if (y < ROW_MIN + 6 || y > H + 30) continue;
        const p = pt(y, sh.ks[i], tmpA);
        if (p[0] < -10 || p[0] > 400) continue;
        const s = sc(y);
        const u = jit(i * 17 + j, sh.seed + 3);
        let ci = 0;
        while (ci < nc - 1 && u > sh.cw[ci]) ci++;
        const r = sh.r * s * (0.85 + hsh * 0.3);
        // a head fades up out of the fog like everything else: its radius carries the fade (heads never pop)
        const e = smooth(FOG_ENTER[0] - 14, FOG_ENTER[1] - 14, y);
        if (e <= 0.02) continue;
        crowdPaths[ci].addCircle(p[0], p[1] - r * 0.9 * e, r * 1.35 * e);
        crowdPaths[ci].addCircle(p[0], p[1] - r * 2.9 * e, r * e);
      }
    }
    for (let i = 0; i < nc; i++) c.drawPath(crowdPaths[i], fill(sh.c[i], alpha));
  }

  function drawShapes(c: SkCanvas, qm: number, gold: number) {
    const shapes = fin.ground;
    if (!shapes) return;
    for (let si = 0; si < shapes.length; si++) {
      const sh = shapes[si];
      let alpha = sh.a ?? 1;
      if (sh.g) {
        if (gold < 0.02) continue;
        alpha *= gold;
      }
      if (sh.t === 'd') {
        drawCrowd(c, qm, sh, alpha);
        continue;
      }
      scratch.reset();
      if (sh.t === 'w') {
        // low wall: the ground edge forward, the raised top edge back
        const lo = Math.max(qm + sh.y0, Q_ROW_MIN);
        const hi = Math.min(qm + sh.y1, Q_ROW_MAX);
        if (hi <= lo) continue;
        const rows = Y(hi) - Y(lo);
        if (rows < 0.5) continue;
        const n = Math.max(1, Math.ceil(rows / RIB_STEP));
        for (let i = 0; i <= n; i++) {
          const p = pt(Y(lo + ((hi - lo) * i) / n), sh.k, tmpA);
          if (i === 0) scratch.moveTo(p[0], p[1]);
          else scratch.lineTo(p[0], p[1]);
        }
        scratchB.reset();
        for (let i = n; i >= 0; i--) {
          const y = Y(lo + ((hi - lo) * i) / n);
          const p = pt(y, sh.k, tmpA);
          const ty = p[1] - sh.h * sc(y);
          scratch.lineTo(p[0], ty);
          if (i === n) scratchB.moveTo(p[0], ty);
          else scratchB.lineTo(p[0], ty);
        }
        scratch.close();
        c.drawPath(scratch, fill(sh.c, alpha));
        c.drawPath(scratchB, stroke(sh.top, alpha, 1));
        continue;
      }
      if (sh.t === 'q') {
        if (!addRibbon(scratch, sh.k0, sh.k1, qm + sh.y0, qm + sh.y1, !!sh.chord)) continue;
        c.drawPath(scratch, fill(sh.c, alpha));
      } else {
        if (sh.t === 'l') {
          if (!addLine(scratch, sh.k, sh.k1 ?? sh.k, qm + sh.y0, qm + sh.y1, sh.lift ?? 0)) continue;
        } else {
          const y = Y(qm + sh.y);
          if (y < ROW_MIN || y > ROW_MAX) continue;
          const a = pt(y, sh.k0, tmpA);
          scratch.moveTo(a[0], a[1]);
          const nx = Math.max(1, Math.ceil(Math.abs(sh.k1 - sh.k0) * 4));
          for (let i = 1; i <= nx; i++) {
            const p = pt(y, sh.k0 + ((sh.k1 - sh.k0) * i) / nx, tmpB);
            scratch.lineTo(p[0], p[1]);
          }
        }
        c.drawPath(scratch, stroke(sh.c, alpha, sh.w));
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

  /**
   * The finish line as one object. `bandPoint` is the point of the line at lateral k, s days from its near edge toward the far end
   * (marathon: the cross line at the near edge, slid along the road tangent; track / XC: a constant-day line across the rails).
   * It reads the road's sampled rails directly (`ptRaw`), so the line ends exactly on the road art's own edge even where the engine's
   * fold guard (`pt`) would nudge a lateral position on a tight bend. `setBand` fixes the line's frame for the frame. The line's own quads and the gantry both go through `bandPoint`, so the posts,
   * the beam and the line are one rigid object at any focus.
   */
  let bandQC = 0;
  let bandYC = 0;
  let bandTx = 0;
  let bandTy = 0;
  function setBand(qm: number) {
    bandQC = qm + fin.yBottom;
    bandYC = Y(bandQC);
    if (fin.tangent) {
      const c0 = pt(bandYC + 1, ck, tmpA);
      const x0 = c0[0];
      const y0 = c0[1];
      const c1 = pt(bandYC - 1, ck, tmpB);
      const tx = c1[0] - x0;
      const ty = c1[1] - y0;
      const tl = Math.hypot(tx, ty) || 1;
      bandTx = tx / tl;
      bandTy = ty / tl;
    }
  }
  function bandPoint(k: number, s: number, out: number[]): number[] {
    if (fin.tangent) {
      const r = bandYC - Y(bandQC - s);
      ptRaw(bandYC, k, out);
      out[0] += bandTx * r;
      out[1] += bandTy * r;
      return out;
    }
    return ptRaw(Y(bandQC - s), k, out);
  }

  /** Where the gantry stands this frame (reused object): feet on the line's centre stripe, the shear that keeps the beam parallel to it, sizes in px. */
  const gg: GantryGeom = { ax: 0, ay: 0, bx: 0, by: 0, y: 0, wx: 0, slope: 0, span: 0, h: 0, pw: 0, bd: 0 };
  /** Fills `gg` for gantry g with the meet `qm` days ahead of the focus; false when it has no usable footprint on screen. */
  function gantryGeom(qm: number, g: TravelGantry): boolean {
    setBand(qm);
    const sMid = (fin.depth * (fin.creamFrom + fin.creamTo)) / 2;
    const a = bandPoint(g.k0, sMid, tmpA);
    gg.ax = a[0];
    gg.ay = a[1];
    const b = bandPoint(g.k1, sMid, tmpB);
    gg.bx = b[0];
    gg.by = b[1];
    gg.y = (gg.ay + gg.by) / 2;
    gg.wx = gg.bx - gg.ax;
    if (gg.wx < 2) return false;
    gg.slope = clamp((gg.by - gg.ay) / gg.wx, -1.5, 1.5);
    // the road's width at the line, at the road's own scale there: the unit every dimension of the structure is a fraction of
    gg.span = (g.k1 - g.k0) * model.lateralUnit * sc(Y(bandQC - sMid));
    gg.h = g.h * gg.span;
    gg.pw = Math.max(1.3, g.pw * gg.span);
    gg.bd = Math.max(3, g.beam * gg.span);
    return true;
  }

  /** Dark ground contact under a post. */
  const FOOT_SHADOW = '#0A0D12';

  /** The finish gantry: fades in as the meet row rises out from behind the card, and up out of the fog at the far end. */
  function drawGantry(c: SkCanvas, qm: number, g: TravelGantry, gold: number) {
    if (!gantryGeom(qm, g)) return;
    const y = gg.y;
    if (y > 660 || y < 30) return;
    const yM = Y(qm);
    const fy = g.fadeY ?? [330, 420];
    const fa = (1 - smooth(fy[0], fy[1], yM)) * smooth(36, 78, y);
    if (fa < 0.02) return;
    if (fa < 0.98) {
      layerPaint.setAlphaf(fa);
      c.saveLayer(layerPaint);
    } else c.save();
    // local frame: origin on the left foot, x along the line, y up is negative; the shear makes x-parallel lines follow the line
    c.translate(gg.ax, gg.ay);
    c.skew(0, gg.slope);
    drawGantryBody(c, g, gold);
    c.restore();
  }

  function drawGantryBody(c: SkCanvas, g: TravelGantry, gold: number) {
    const { wx, h: H, pw, bd } = gg;
    const ov = pw * 0.7;
    const ft = Math.max(0.8, bd * 0.1);
    const fb = Math.max(0.7, bd * 0.08);
    const body = fill(g.body);
    // posts: a lit face and a shaded side, a small base plate and the contact shadow
    for (let i = 0; i < 2; i++) {
      const x = i === 0 ? 0 : wx;
      c.save();
      c.translate(x, 0);
      c.save();
      c.scale(1, 0.3);
      c.drawCircle(0, 0, pw * 2.2, fill(FOOT_SHADOW, 0.45));
      c.restore();
      c.drawRect(R(-pw / 2, -H, pw, H), body);
      c.drawRect(R(pw * 0.14, -H, pw * 0.36, H), fill('#000000', 0.3));
      c.drawRect(R(-pw * 0.95, -pw * 0.5, pw * 1.9, pw * 0.5), body);
      c.restore();
    }
    // beam: a single box beam, light top flange (gold on the approach), dark face, slim lower flange
    const bx0 = -ov;
    const bw = wx + 2 * ov;
    c.drawRect(R(bx0, -H, bw, bd), fill(g.face));
    c.drawRect(R(bx0, -H + bd - fb, bw, fb), body);
    c.drawRect(R(bx0, -H, bw, ft), fill(g.trim));
    if (g.gold && gold > 0.02) c.drawRect(R(bx0, -H, bw, ft), fill('#ECCB5B', gold));
    c.drawRect(R(bx0, -H, bw, bd), stroke(GANTRY_EDGE, 0.9, 0.8));
    // lettering, centred over the road
    const inner = bd - ft - fb;
    const cy = -H + ft + inner / 2;
    const cap = inner * 0.58;
    const ta = smooth(2.2, 4.6, cap);
    if (ta > 0.02) drawBlockText(c, g.text, wx / 2, cy, cap, g.textColor, ta);
    // timing clock
    const ck2 = g.clock;
    if (ck2) {
      let ph = ck2.h * gg.span;
      let cx = wx / 2;
      let top = -H - ph;
      let fit = true;
      if (!ck2.top) {
        ph = Math.min(ph, inner * 0.82);
        const ccap = ph * 0.58;
        const cw = thinWidth(ck2.text, ccap) + ph * 0.7;
        const x1 = wx - pw / 2 - ph * 0.35;
        cx = x1 - cw / 2;
        top = cy - ph / 2;
        fit = cx - cw / 2 > wx / 2 + (blockWidth(g.text) * cap) / 2 + ph * 0.35;
      }
      const ccap = ph * 0.58;
      if (fit && ccap >= 1.6) {
        const cw = thinWidth(ck2.text, ccap) + ph * 0.7;
        if (ck2.top) {
          const m = Math.max(0.8, ph * 0.08);
          c.drawRect(R(cx - cw / 2 - m, top - m, cw + 2 * m, ph + m), body);
        }
        c.drawRect(R(cx - cw / 2, top, cw, ph), fill(ck2.fill));
        drawFinishText(c, ck2.text, cx, top + ph / 2, ccap / CAP_HEIGHT, ck2.color);
      }
    }
  }

  /** The line itself: a gold band across the road (stripe / checker), two edges at fixed ground positions from the meet day. */
  function drawFinishBand(c: SkCanvas, qm: number) {
    const qC = qm + fin.yBottom;
    const yC = Y(qC);
    // entirely below the sampled road, or above its far end: nothing to draw (and never a clamped sliver)
    if (yC > ROW_MAX - 4 || Y(qC - fin.depth) < ROW_MIN) return;
    // s = distance from the near edge, in days toward the far end (the same line the gantry stands on: see bandPoint)
    setBand(qm);
    const quad = (k0: number, k1: number, s0: number, s1: number) => {
      scratch.reset();
      let p = bandPoint(k0, s0, tmpA);
      scratch.moveTo(p[0], p[1]);
      p = bandPoint(k1, s0, tmpB);
      scratch.lineTo(p[0], p[1]);
      p = bandPoint(k1, s1, tmpB);
      scratch.lineTo(p[0], p[1]);
      p = bandPoint(k0, s1, tmpA);
      scratch.lineTo(p[0], p[1]);
      scratch.close();
      return scratch;
    };
    const d = fin.depth;
    const cs = d * fin.creamFrom;
    const ce = d * fin.creamTo;
    const ch = fin.checker;
    if (ch) {
      // checkered line: gold edges, then dark / cream cells between them (non-tangent bands only)
      c.drawPath(quad(fin.k0, fin.k1, 0, d), fill(fin.gold));
      scratch.reset();
      scratchB.reset();
      const dk = (fin.k1 - fin.k0) / ch.cols;
      const ds = (ce - cs) / ch.rows;
      for (let i = 0; i < ch.cols; i++) {
        for (let j = 0; j < ch.rows; j++) {
          const tgt = (i + j) % 2 === 0 ? scratch : scratchB;
          const k0 = fin.k0 + i * dk;
          const s0 = cs + j * ds;
          const ya = Y(qC - s0);
          const yb = Y(qC - s0 - ds);
          const q0 = ptRaw(ya, k0, tmpA);
          tgt.moveTo(q0[0], q0[1]);
          const q1 = ptRaw(ya, k0 + dk, tmpA);
          tgt.lineTo(q1[0], q1[1]);
          const q2 = ptRaw(yb, k0 + dk, tmpA);
          tgt.lineTo(q2[0], q2[1]);
          const q3 = ptRaw(yb, k0, tmpA);
          tgt.lineTo(q3[0], q3[1]);
          tgt.close();
        }
      }
      c.drawPath(scratch, fill(ch.a));
      c.drawPath(scratchB, fill(ch.b));
    } else {
      c.drawPath(quad(fin.k0, fin.k1, 0, d), fill(fin.gold));
      c.drawPath(quad(fin.k0, fin.k1, cs, ce), fill(fin.cream, 0.92));
    }
    if (fin.notches) {
      const nt = fin.notches;
      const path = scratchB;
      path.reset();
      const ya = Y(qC - cs);
      const yb = Y(qC - ce);
      for (const k of nt.ks) {
        const a0 = pt(ya, k - nt.half, tmpA);
        path.moveTo(a0[0], a0[1]);
        const b0 = pt(ya, k + nt.half, tmpA);
        path.lineTo(b0[0], b0[1]);
        const b1 = pt(yb, k + nt.half, tmpA);
        path.lineTo(b1[0], b1[1]);
        const a1 = pt(yb, k - nt.half, tmpA);
        path.lineTo(a1[0], a1[1]);
        path.close();
      }
      c.drawPath(path, fill(nt.color));
    }
  }

  const probe = (f: number, tl: Timeline): WorldItem[] => {
    collect(f, tl);
    const out: WorldItem[] = [];
    for (let i = 0; i < poolN; i++) {
      const it = pool[i];
      out.push({
        id: it.id,
        kind: it.kind,
        q: it.q,
        k: it.k,
        x: it.x,
        y: it.y,
        z: it.z,
        alpha: it.alpha,
        x0: it.x + it.cx0 * it.z,
        y0: it.y + it.cy0 * it.z,
        x1: it.x + it.cx1 * it.z,
        y1: it.y + it.cy1 * it.z,
      });
    }
    return out;
  };

  const gantry = (f: number, tl: Timeline): GantryGeom | null => {
    const g = fin.gantries?.[0];
    if (tl.meet == null || !g || !gantryGeom(tl.meet - f, g)) return null;
    return { ...gg };
  };

  return {
    draw,
    gantry,
    finish: (f, tl) => (tl.meet == null ? null : { yM: Y(tl.meet - f) }),
    probe,
  };
}

