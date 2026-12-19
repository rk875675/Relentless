// Placement of the day pins and their labels along the road for a given (fractional) focus day. Plain JS, no Skia and
// no React: TravelRoad calls `update(f)` once per frame and renders the result with lightweight views.
// Port of updateStops() from the approved travel prototype (parts-travel/runtime.js).
import type { Geometry } from './geometry';

export const LABEL_BOX_W = 150;
/** The meet's label is bigger, so its box is wider. */
export const MEET_BOX_W = 190;
/** The meet stop is the star of the road: its pin is drawn this much larger than the others. */
export const MEET_PIN_SCALE = 1.3;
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
  /** hairline from the label toward the pin, in label units (0 = none) */
  tick: number;
}

export interface StopFrame {
  i: number;
  q: number;
  /** pin tip (scene units) */
  x: number;
  y: number;
  /** pin scale (the pin box is 52 x 65 with its tip at 26, 63.7) */
  s: number;
  /** pin opacity */
  pe: number;
  label: LabelFrame | null;
}

interface StopState {
  side: 'L' | 'R';
  flip: 'L' | 'R' | null;
  alpha: number;
  target: number;
}

export class StopsLayout {
  private readonly state = new Map<number, StopState>();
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
   */
  update(f: number, labelCeiling = Infinity): StopFrame[] {
    const { geo } = this;
    const { model } = geo;
    const pinMode = model.label.mode === 'pin';
    const out: StopFrame[] = [];
    this.busy = false;
    const qk = geo.qk; // prototype day thresholds (row based) scaled to this road's day spacing
    const i0 = Math.max(0, Math.ceil(f - 5.6 * qk));
    const i1 = Math.min(this.count - 1, Math.floor(f + 5.5 * qk));
    for (let i = i0; i <= i1; i++) {
      const spec = this.specs.get(i);
      if (!spec) continue;
      const q = i - f;
      if (q < -5.6 * qk || q > 5.5 * qk) continue;
      const y = geo.Y(q);
      const x = geo.cx(y);
      const wq = geo.Wq(q);
      const s0 = (40 * wq) / 52;
      const s = spec.meet ? s0 * MEET_PIN_SCALE : s0;
      let pe = q >= -qk ? 1 : Math.max(0, 1 - (-qk - q) / (3.4 * qk));
      // without a meet the "+ Add a meet" marker owns the near end of the road: pins hand over to it
      if (!this.hasMeet && q > 2.4 * qk) pe *= clamp((3.0 * qk - q) / (0.6 * qk), 0, 1);

      let st = this.state.get(i);
      if (!st) {
        st = { side: spec.pref, flip: null, alpha: 0, target: 0 };
        this.state.set(i, st);
      }

      // label: beside the road (or the pin), flips sides (with a quick fade) when the road swings under it
      const ls = s0 * 0.98 + 0.02;
      const wpx = spec.w * ls;
      const hpx = spec.h * ls;
      const top = y - model.label.dy * ls;
      const pinHalf = 26 * s;
      let fitL: boolean;
      let fitR: boolean;
      let lo = 0;
      let hi = 0;
      if (pinMode) {
        const g = model.label.gap;
        fitL = x - pinHalf - g - wpx >= 6;
        fitR = x + pinHalf + g + wpx <= 387;
      } else {
        [lo, hi] = geo.span(top, top + hpx);
        fitL = lo - 10 >= wpx;
        fitR = 387 - (hi + 4) >= wpx;
      }
      const want: 'L' | 'R' = (st.side === 'L' ? fitL : fitR)
        ? st.side
        : st.side === 'L'
          ? fitR
            ? 'R'
            : st.side
          : fitL
            ? 'L'
            : st.side;
      if (this.flash) {
        const a = clamp(1 - Math.abs(q) / 1.0, 0, 1);
        st.side = want;
        st.flip = null;
        st.target = st.alpha = a * a * (3 - 2 * a);
      } else {
        const near = Math.abs(q) < 0.5; // the docked card carries the focused day
        let target = near ? 0 : q < -1.4 * qk ? clamp((q + 2.6 * qk) / (1.2 * qk), 0, 1) : 1;
        if (q > 2.2 * qk) target = clamp((2.9 * qk - q) / (0.7 * qk), 0, 1); // labels would run under the card
        if (want !== st.side) {
          st.flip = want;
          target = 0;
        }
        st.alpha += (target - st.alpha) * 0.3;
        if (Math.abs(target - st.alpha) < 0.01) st.alpha = target;
        if (st.flip && st.alpha < 0.03) {
          st.side = st.flip;
          st.flip = null;
        }
        st.target = target;
        if (st.alpha !== target) this.busy = true;
      }

      const left = st.side === 'L';
      let edge: number;
      let tick = 0;
      if (pinMode) {
        edge = left ? x - pinHalf - model.label.gap : x + pinHalf + model.label.gap;
      } else {
        edge = left ? lo - 4 : hi + 4;
        const gap = Math.abs(edge - x) - pinHalf;
        const tlen = Math.max(0, (gap - 8) / ls);
        tick = tlen > 14 ? tlen : 0;
      }
      const clear = labelCeiling === Infinity ? 1 : clamp((labelCeiling - (top + hpx)) / 12, 0, 1);
      out.push({
        i,
        q,
        x,
        y,
        s,
        pe,
        label: {
          side: st.side,
          left: left ? edge - (spec.boxW ?? LABEL_BOX_W) : edge,
          top,
          boxW: spec.boxW ?? LABEL_BOX_W,
          scale: ls,
          opacity: st.alpha * pe * clear,
          tick,
        },
      });
    }
    return out;
  }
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
