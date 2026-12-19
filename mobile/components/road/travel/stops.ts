// Placement of the day pins and their labels along the road for a given (fractional) focus day. Plain JS, no Skia and
// no React: TravelRoad calls `update(f)` once per frame and renders the result with lightweight views.
// Port of updateStops() from the approved travel prototype (parts-travel/runtime.js).
import type { Geometry } from './geometry';

export const LABEL_BOX_W = 150;
/** The meet's label is bigger, so its box is wider. */
export const MEET_BOX_W = 190;
/** The meet stop is the star of the road: its pin is drawn this much larger than the others. */
export const MEET_PIN_SCALE = 1.3;
/** The stop arriving at the focus grows by this much (1 + BUMP at the focus) over BUMP_RANGE days either side, and lifts by LIFT scene units. */
export const BUMP = 0.18;
export const BUMP_RANGE = 0.6;
export const LIFT = 3.6;
/** How far the pin's ground shadow grows at the focus (it stays on the road and gets softer). */
export const SHADOW_GROW = 0.14;
/** 0..1: how much a stop `q` days from the focus is "arriving" (smooth, flat at the focus and at the edge of its range). */
export function focusAmount(q: number): number {
  const t = Math.max(0, 1 - Math.abs(q) / BUMP_RANGE);
  return t * t * (3 - 2 * t);
}
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export interface StopSpec {
  i: number;
  /** preferred side of the road / pin */
  pref: 'L' | 'R';
  /** estimated label box (unscaled units) */
  w: number;
  h: number;
  /** the meet stop: larger pin (MEET_PIN_SCALE) */
  meet?: boolean;
  /** label box width (default LABEL_BOX_W) */
  boxW?: number;
}

export interface LabelFrame {
  side: 'L' | 'R';
  /** top-left of the unscaled label box (the box is oxW wide; text aligns to the pin side) */
  left: number;
  top: number;
  /** width of the unscaled label box */
  boxW: number;
  scale: number;
  opacity: number;
  /** hairline from the label toward the pin, in label units (at most TICK_MAX) */
  tick: number;
  /** its opacity 0..1 (it fades in as the road leaves room for it; never a pop) */
  tickAlpha: number;
}

export interface StopFrame {
  i: number;
  q: number;
  /** pin tip (scene units) */
  x: number;
  y: number;
  /** pin scale incl. the arrival bump (the pin box is 52 x 65 with its tip at 26, 63.7) */
  s: number;
  /** 0..1 focus amount (see focusAmount) */
  h: number;
  /** the pin is lifted off its ground point by this much (scene units) */
  lift: number;
  /** scale of the ground shadow, which stays on the road */
  sg: number;
  /** pin opacity */
  pe: number;
  label: LabelFrame | null;
}

interface StopState {
  side: 'L' | 'R';
  flip: 'L' | 'R' | null;
  alpha: number;
  target: number;
  /** the label's anchor edge (scene x), eased; NaN = take the target at once */
  edge: number;
  /** reused every update: the frame handed to the renderer, and its label */
  frame: StopFrame;
}

/** Time constant (ms) of the label fades: about the old 0.3 per 60 Hz frame, but the same on every refresh rate. */
const LABEL_TAU_MS = 46;
/** ... and of the label following the road's outline. */
const EDGE_TAU_MS = 40;
/** A label keeps this far (scene units) from every pin that is not its own. */
const PIN_CLEAR = 14;
/** min(a, b) without the corner (smooth within about 2 px of a tie). */
const softMin = (a: number, b: number) => Math.min(a, b) - 2.2 * Math.log(1 + Math.exp(-Math.abs(a - b) / 2.2));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export class StopsLayout {
  private readonly state = new Map<number, StopState>();
  private readonly out: StopFrame[] = [];
  readonly specs = new Map<number, StopSpec>();
  /** true while a label is still fading (the caller should keep calling update on animation frames) */
  busy = false;

  constructor(
    private readonly geo: Geometry,
    specs: StopSpec[],
    private readonly count: number,
    private readonly hasMeet: boolean,
    /**
     * Shot mode (no docked card): each label flashes in and out as its stop passes the focus spot, with no easing state,
     * so a frame is a pure function of the focus day.
     */
    private readonly flash = false,
  ) {
    for (const s of specs) this.specs.set(s.i, s);
  }

  /** Jump label fades to their targets (first paint). */
  settle(f: number) {
    for (let k = 0; k < 6; k++) this.update(f);
    for (const st of this.state.values()) st.alpha = st.target;
  }

  /**
   * `labelCeiling` (scene units, optional): labels fade out as their bottom edge nears this row, so they never run
   * into the docked card (or the meet chip standing just above it). Unset = no limit (shot mode has no card).
   * `dtMs`: time since the previous update, for the label fades.
   * The returned array and the frames in it are reused by the next call: read them before updating again.
   */
  update(f: number, labelCeiling = Infinity, dtMs = 16.7): StopFrame[] {
    const { geo } = this;
    const { model } = geo;
    const pinMode = model.label.mode === 'pin';
    const out = this.out;
    out.length = 0;
    this.busy = false;
    const dt = clamp(dtMs, 1, 100);
    const ease = 1 - Math.exp(-dt / LABEL_TAU_MS);
    const easeEdge = 1 - Math.exp(-dt / EDGE_TAU_MS);
    const qk = geo.qk; // prototype day thresholds (row based) scaled to this road's day spacing
    const i0 = Math.max(0, Math.ceil(f - 5.6 * qk));
    const i1 = Math.min(this.count - 1, Math.floor(f + 5.5 * qk));
    // pass 1: every pin (labels keep clear of all of them)
    for (let i = i0; i <= i1; i++) {
      const spec = this.specs.get(i);
      if (!spec) continue;
      const q = i - f;
      if (q < -5.6 * qk || q > 5.5 * qk) continue;
      const y = geo.Y(q);
      const x = geo.cx(y);
      const s0 = (40 * geo.Wq(q)) / 52;
      let pe = q >= -qk ? 1 : Math.max(0, 1 - (-qk - q) / (3.4 * qk));
      // without a meet the "+ Add a meet" marker owns the near end of the road: pins hand over to it
      if (!this.hasMeet && q > 2.4 * qk) pe *= clamp((3.0 * qk - q) / (0.6 * qk), 0, 1);
      let st = this.state.get(i);
      if (!st) {
        const label: LabelFrame = { side: spec.pref, left: 0, top: 0, boxW: spec.boxW ?? LABEL_BOX_W, scale: 1, opacity: 0, tick: 0, tickAlpha: 0 };
        st = { side: spec.pref, flip: null, alpha: 0, target: 0, edge: NaN, frame: { i, q: 0, x: 0, y: 0, s: 0, h: 0, lift: 0, sg: 0, pe: 0, label } };
        this.state.set(i, st);
      }
      const fr = st.frame;
      fr.q = q;
      fr.x = x;
      fr.y = y;
      const h = focusAmount(q);
      const base = spec.meet ? s0 * MEET_PIN_SCALE : s0;
      fr.s = base * (1 + BUMP * h);
      fr.h = h;
      fr.lift = LIFT * h;
      fr.sg = base * (1 + SHADOW_GROW * h);
      fr.pe = pe;
      out.push(fr);
    }
    // pass 2: each label, beside the road (or the pin); it flips sides (with a quick fade) when the road swings under it
    for (let n = 0; n < out.length; n++) {
      const fr = out[n];
      const i = fr.i;
      const spec = this.specs.get(i) as StopSpec;
      const st = this.state.get(i) as StopState;
      const { q, x, y, s, pe } = fr;
      const ls = ((40 * geo.Wq(q)) / 52) * 0.98 + 0.02;
      const wpx = spec.w * ls;
      const hpx = spec.h * ls;
      const top = y - model.label.dy * ls;
      const pinHalf = 26 * s;
      let fitL: boolean;
      let fitR: boolean;
      let lo = 0;
      let hi = 0;
      let edgeL: number;
      let edgeR: number;
      if (pinMode) {
        const g = model.label.gap;
        edgeL = x - pinHalf - g;
        edgeR = x + pinHalf + g;
        fitL = edgeL - wpx >= 6;
        fitR = edgeR + wpx <= 387;
      } else {
        [lo, hi] = geo.span(top, top + hpx);
        // never across the stop's own pin, which is wider than a far-away road
        edgeL = softMin(lo - 4, x - pinHalf - 4);
        edgeR = -softMin(-(hi + 4), -(x + pinHalf + 4));
        fitL = edgeL - 6 >= wpx;
        fitR = 387 - edgeR >= wpx;
      }
      // how much room each side has between the road and the screen edge
      const roomL = edgeL - 6;
      const roomR = 387 - edgeR;
      // ... nor across another stop's pin
      let blockedL = false;
      let blockedR = false;
      for (let m = 0; m < out.length; m++) {
        const o = out[m];
        if (o === fr || o.pe < 0.2) continue;
        // (the margin lets a label start fading before the pin reaches it: its opacity takes a few frames to fall)
        const half = 26 * o.s + PIN_CLEAR;
        if (top < o.y + 4 * o.s + PIN_CLEAR && top + hpx > o.y - 65 * o.s - PIN_CLEAR) {
          if (edgeL - wpx < o.x + half && edgeL > o.x - half) blockedL = true;
          if (edgeR < o.x + half && edgeR + wpx > o.x - half) blockedR = true;
        }
      }
      if (blockedL) fitL = false;
      if (blockedR) fitR = false;
      let want: 'L' | 'R' = (st.side === 'L' ? fitL : fitR)
        ? st.side
        : st.side === 'L'
          ? fitR
            ? 'R'
            : st.side
          : fitL
            ? 'L'
            : st.side;
      if (!fitL && !fitR && !blockedL && !blockedR) {
        // neither side has the label's full width (the big meet label next to a narrow screen): the side with more room, with some hysteresis
        want = st.side === 'L' ? (roomR > roomL + 24 ? 'R' : 'L') : roomL > roomR + 24 ? 'L' : 'R';
      }
      if (this.flash) {
        const a = clamp(1 - Math.abs(q) / 1.0, 0, 1);
        st.side = want;
        st.flip = null;
        st.target = st.alpha = a * a * (3 - 2 * a);
      } else {
        // the docked card carries the focused day: its label eases out as the pin nears the focus (no threshold)
        let target = smooth(0.3, 0.65, Math.abs(q)) * (q < -1.4 * qk ? clamp((q + 2.6 * qk) / (1.2 * qk), 0, 1) : 1);
        if (q > 2.2 * qk) target = clamp((2.9 * qk - q) / (0.7 * qk), 0, 1); // labels would run under the card
        if (want !== st.side) {
          st.flip = want;
          target = 0;
        } else if (st.side === 'L' ? blockedL : blockedR) {
          target = 0; // no side is clear of the neighbouring pin: the label waits until there is room
        }
        st.alpha += (target - st.alpha) * ease;
        if (Math.abs(target - st.alpha) < 0.01) st.alpha = target;
        if (st.flip && st.alpha < 0.03) {
          st.side = st.flip;
          st.flip = null;
          st.edge = NaN; // the label is invisible: it may jump to the other side
        }
        st.target = target;
        if (st.alpha !== target) this.busy = true;
      }

      const left = st.side === 'L';
      const edgeT = left ? edgeL : edgeR;
      // the edge follows the road's outline, which has corners; a short ease takes the corners out of the label's path
      if (this.flash || Number.isNaN(st.edge)) st.edge = edgeT;
      else {
        st.edge += (edgeT - st.edge) * easeEdge;
        if (Math.abs(edgeT - st.edge) > 0.01) this.busy = true;
      }
      const edge = st.edge;
      // a label that cannot get its full width is shrunk to the room there is (never off the screen), and fades out below ~55%
      const fitW = clamp((left ? edge - 6 : 387 - edge) / wpx, 0, 1);
      const lsE = ls * fitW;
      let tick = 0;
      let tickAlpha = 0;
      if (!pinMode) {
        const gap = Math.abs(edge - x) - pinHalf;
        const tlen = Math.max(0, (gap - 8) / lsE);
        tick = Math.min(TICK_MAX, tlen);
        tickAlpha = smooth(10, 24, tlen);
      }
      const clear = labelCeiling === Infinity ? 1 : clamp((labelCeiling - (top + hpx)) / 12, 0, 1);
      const lab = fr.label as LabelFrame;
      const boxW = spec.boxW ?? LABEL_BOX_W;
      lab.side = st.side;
      lab.left = left ? edge - boxW : edge;
      lab.top = top;
      lab.boxW = boxW;
      lab.scale = lsE;
      lab.opacity = st.alpha * pe * clear * smooth(0.5, 0.64, fitW);
      lab.tick = tick;
      lab.tickAlpha = tickAlpha;
    }
    return out;
  }
}

/* ---------------------------------------------------------------------------------------------------------------------
 * Pins and labels are RN views. iOS rasterizes a view once at its laid-out size; a `transform: scale` then only stretches
 * or shrinks that bitmap. So every item is laid out ONCE at the largest scale it ever reaches (a constant: its content
 * never re-lays out or re-wraps while the road moves) and shown with a continuous transform scale <= 1, which stays crisp
 * because it only shrinks. Positions are the only per-frame input and are rounded to the device pixel (1 / PixelRatio).
 * These helpers are pure so the verification harness can run the same math as the app.
 * ------------------------------------------------------------------------------------------------------------------ */

/** The longest hairline a label draws (label units): its view is laid out this wide and scaled along x. */
export const TICK_MAX = 260;
export const PIN_BOX_W = 52;
export const PIN_BOX_H = 69;
export const PIN_TIP_X = 26;
export const PIN_TIP_Y = 65;

/** Round a length in points to the device pixel grid. */
export const snapPx = (v: number, pr: number) => Math.round(v * pr) / pr;

/** The scale a pin's layout is drawn at: the largest `StopFrame.s` of its kind (the meet's pin is bigger; every pin can arrive at the focus: + BUMP). */
export function pinLayoutScale(geo: Geometry, meet: boolean): number {
  const wMax = Math.max(...geo.model.map.w);
  return ((40 * wMax) / 52) * (meet ? MEET_PIN_SCALE : 1) * (1 + BUMP);
}

/** The scale a label's layout is drawn at: the largest `LabelFrame.scale`. */
export function labelLayoutScale(geo: Geometry): number {
  const wMax = Math.max(...geo.model.map.w);
  return ((40 * wMax) / 52) * 0.98 + 0.02;
}

export interface Placement {
  /** translation (points) applied to a view laid out at left 0 / top 0, together with `scale` about `transformOrigin` */
  tx: number;
  ty: number;
  /** continuous, <= 1 */
  scale: number;
  /** transform origin inside the view (points, view-local) */
  ox: number;
  oy: number;
}

/**
 * Pin: a view of PIN_BOX_W x PIN_BOX_H scene units at layout scale `L`, scaled about its tip (the tip is the point that
 * stands on the road). The shrunken box's top-left lands on a device pixel.
 */
export function placePin(x: number, y: number, s: number, L: number, k: number, pr: number, out: Placement): Placement {
  const r = Math.min(1, s / L);
  const ox = PIN_TIP_X * L * k;
  const oy = PIN_TIP_Y * L * k;
  // top-left of the shrunken box, then the translation that puts it there: left = tx + ox * (1 - r)
  const left = snapPx(x * k - ox * r, pr);
  const top = snapPx(y * k - oy * r, pr);
  out.scale = r;
  out.ox = ox;
  out.oy = oy;
  out.tx = left - ox * (1 - r);
  out.ty = top - oy * (1 - r);
  return out;
}

/**
 * Label: a box `boxW` wide at layout scale `L`, scaled about the edge that faces the pin (left edge for a label on the
 * right of the pin, right edge for one on the left) so the text keeps its distance from the road as it shrinks.
 */
export function placeLabel(lab: LabelFrame, L: number, k: number, pr: number, out: Placement): Placement {
  const r = Math.min(1, lab.scale / L);
  const right = lab.side === 'L';
  const bw = lab.boxW * L * k;
  const ox = right ? bw : 0;
  // the anchor edge stays put: left edge (R side) at lab.left, right edge (L side) at lab.left + boxW
  const anchorX = right ? (lab.left + lab.boxW) * k : lab.left * k;
  const left = snapPx(anchorX - ox * r, pr);
  const top = snapPx(lab.top * k, pr);
  out.scale = r;
  out.ox = ox;
  out.oy = 0;
  out.tx = left - ox * (1 - r);
  out.ty = top;
  return out;
}

/** Which stop (index) a tap at scene point (px, py) lands on: its pin or its label. Null when none. */
export function hitStop(frames: StopFrame[], specs: Map<number, StopSpec>, px: number, py: number): number | null {
  let best: number | null = null;
  let bestD = Infinity;
  for (const fr of frames) {
    if (fr.pe < 0.3 || fr.y > 466) continue; // no taps on the pins down under the docked card
    const pw = 52 * fr.s;
    const ph = 65 * fr.s;
    const pad = 8;
    let hit = false;
    let cx = fr.x;
    let cy = fr.y - ph / 2;
    if (px >= fr.x - pw / 2 - pad && px <= fr.x + pw / 2 + pad && py >= fr.y - ph - pad && py <= fr.y + pad) hit = true;
    const lab = fr.label;
    const spec = specs.get(fr.i);
    if (!hit && lab && spec && lab.opacity > 0.4) {
      const w = spec.w * lab.scale;
      const h = spec.h * lab.scale;
      const x0 = lab.side === 'L' ? lab.left + lab.boxW - w : lab.left;
      if (px >= x0 - 4 && px <= x0 + w + 4 && py >= lab.top - 4 && py <= lab.top + h + 4) {
        hit = true;
        cx = x0 + w / 2;
        cy = lab.top + h / 2;
      }
    }
    if (!hit) continue;
    const d = Math.hypot(px - cx, py - cy);
    if (d < bestD) {
      bestD = d;
      best = fr.i;
    }
  }
  return best;
}
