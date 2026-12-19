// Travel models: Variant A art + the approved travel prototype's motion model, one per course.
// Generated into ./models/{marathon,track,xc}.ts by marketing/zoe-road-mockups/export-travel.mjs; this file is hand written.
//
// Geometry: the scene is 393 x 574. The road is sampled on `rows` (centre-line scene rows, y0 + i * step). A *rail* is a
// lateral line across the road (lateral coordinate `k`, in the course's own unit: road half-widths for the marathon, lane
// widths for the track, metres for the cross-country trail) sampled at every row: `x[i]`, `y[i]` is where that line is on
// screen when the centre line is at row i. Any (row, k) is a linear blend of the two nearest rails.
// Time: day offset q (days ahead of the focused day) -> centre-line row via `map` (monotone cubic), so a day is a place on
// the road and scrolling slides everything along it.

import type { Course } from '@/lib/road/types';

export interface TravelSprite {
  /** Complete `<svg>` (viewBox = bounds around the sprite's anchor, which is the local origin). No text. */
  svg: string;
  /** Top-left of the bounds in local units, and its size. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Bounds [x0, y0, x1, y1] of the solid art in local units (glow / shadow excluded). Used by the overlap checks only. */
  core?: [number, number, number, number];
}

export interface TravelText {
  /** The text; '#' stands for the prop's running number (see `numbered`). Characters: 0-9, M, I, L, E, space. */
  s: string;
  /** Centre of the text, local units (sprite space). */
  x: number;
  y: number;
  /** Font size at the prop's reference scale. */
  size: number;
  weight: number;
  spacing?: number;
  color: string;
  alpha?: number;
  /** Vertical squash for text painted on the ground. */
  flat?: number;
}

export interface TravelProp {
  sprite?: number;
  texts?: TravelText[];
  /** Centre-line row where the reference copy stands (its day-space position is anchored to it). */
  row: number;
  /** Lateral coordinate on the road. */
  k: number;
  /** Perspective scale (`scale` table value) the sprite was drawn at. */
  ref: number;
  /** Repeats every `period` days. */
  period: number;
  shift?: number;
  /** Roadside furniture / paint of the road itself: fades out on the approach to the meet (see `meta.propEnd`), where the finish dressing takes over. */
  endsAtMeet?: boolean;
  /** Mile sign: shows `numbered - (copies still to come before the meet)`; only with a meet. */
  numbered?: number;
}

export interface TravelMark {
  period: number;
  /** Length along the road, in days. */
  len: number;
  shift?: number;
  /** Subdivisions along the mark (curved roads). */
  steps: number;
  /** Lateral extents [k0, k1] of each piece drawn at the same place. */
  segs: [number, number][];
  color: string;
  /** Colour of the copies already travelled (behind today). Default: same colour. */
  behindColor?: string;
  alpha?: number;
  /** Not drawn above this row (the horizon). */
  minRow: number;
}

export interface TravelFinishSprite {
  sprite: number;
  k: number;
  /** Distance along the road from the meet day, in days (positive = beyond the line, nearer the viewer). */
  yOff: number;
  ref: number;
  /** Gold accent: fades in over the last ~3 days before the meet. */
  g?: boolean;
}

/**
 * Ground shapes of the finish area. Every position along the road (y, y0, y1, step) is a distance from the meet day in
 * DAYS (positive = beyond the line, nearer the viewer), so the finish stands on the ground like everything else and is
 * projected through the road's day -> row map each frame; the lateral position is a coordinate k of the road's own rails.
 * `a` = opacity, `g` = gold accent (fades in on the approach).
 *  - q: ribbon between two rails (k0..k1) from day y0 to y1; `chord` (marathon) = the top edge follows the road's cut line
 *  - l: hairline from (k, y0) to (k1 ?? k, y1); lift raises it off the ground by that many px (at scale 1)
 *  - w: low wall / barrier standing on rail k from day y0 to y1, h px tall (at scale 1), with a lighter top edge
 *  - x: hairline across the road at day y, from k0 to k1
 *  - d: a crowd: heads and shoulders (radius r, in the course's size unit) on the rails ks, one per step days from y0 to y1,
 *       colours picked by the cumulative weights cw, stable per seed; one path per colour
 */
export type TravelFinishShape =
  | { t: 'q'; k0: number; k1: number; y0: number; y1: number; c: string; a?: number; g?: boolean; chord?: boolean }
  | { t: 'l'; k: number; k1?: number; y0: number; y1: number; c: string; a?: number; w: number; g?: boolean; lift?: number }
  | { t: 'w'; k: number; y0: number; y1: number; h: number; c: string; top: string; a?: number; g?: boolean }
  | { t: 'd'; ks: number[]; y0: number; y1: number; step: number; r: number; c: string[]; cw: number[]; a?: number; g?: boolean; seed: number }
  | { t: 'x'; y: number; k0: number; k1: number; c: string; a?: number; w: number; g?: boolean };

/**
 * The finish gantry / banner: one rigid object standing on the finish line. Its posts stand on the line's own ends (k0 / k1:
 * the road / track / trail edges, the same rails the line is drawn between) at the depth of the line's centre stripe, so it
 * moves with the line at every focus. All sizes are fractions of the road's width at the line (the k0..k1 span at the road's own
 * scale there), so the structure keeps the road's proportions and perspective at any distance.
 */
export interface TravelGantry {
  k0: number;
  k1: number;
  /** Height of the top of the beam above the line, in road widths. */
  h: number;
  /** Depth of the beam face (the strip the lettering sits on), in road widths. */
  beam: number;
  /** Post width, in road widths. */
  pw: number;
  /** The gantry fades in as the meet row (yM) rises from fadeY[1] to fadeY[0] (default [330, 420]): it comes up from behind the docked card. */
  fadeY?: [number, number];
  /** Posts and flanges colour, the thin trim along the top of the beam, and the beam face fill. */
  body: string;
  trim: string;
  face: string;
  /** Lettering on the beam face (centred over the road). */
  text: string;
  textColor: string;
  /** Timing clock: a plate on top of the beam (`top`, centred) or inset in the beam face at its right end. `h` = plate height in road widths. */
  clock?: { text: string; color: string; fill: string; h: number; top?: boolean };
  /** Gold trim fading in on the approach. */
  gold?: boolean;
}

export interface TravelFinishChecker {
  /** Number of cells across (k0..k1) and along the band. */
  cols: number;
  rows: number;
  a: string;
  b: string;
}

export interface TravelFinish {
  k0: number;
  k1: number;
  /** Near edge of the band, this many days beyond the meet day. */
  yBottom: number;
  /** Band thickness in days. */
  depth: number;
  /** Marathon: edges follow the road tangent; others: edges are constant-day lines across the rails. */
  tangent: boolean;
  creamFrom: number;
  creamTo: number;
  gold: string;
  cream: string;
  /** Marathon: the road is cut off by a line this far (k) either side of the band. */
  clipK?: number;
  notches?: { ks: number[]; half: number; color: string } | null;
  /** Checkered cells over the band (instead of the gold / cream stripe). */
  checker?: TravelFinishChecker | null;
  /** Ground shapes drawn first (finish area, plaza, ropes, paint), in order. */
  ground?: TravelFinishShape[];
  under?: TravelFinishSprite[];
  over?: TravelFinishSprite[];
  gantries?: TravelGantry[];
}

export interface TravelGlints {
  count: number;
  row: number;
  period: number;
  shiftStep: number;
  color: string;
  alpha: number;
  k0: number;
  kSpan: number;
}

export interface TravelModel {
  course: Course;
  width: number;
  height: number;
  /** Static art drawn once (sky, ground, environment). */
  bgSvg: string;
  /** Static road layer drawn once above `bgSvg`; when `endsAtFinish`, `bgSvg` is drawn again below the finish line to cut it off. */
  roadSvg: string;
  endsAtFinish: boolean;
  rows: { y0: number; step: number; n: number };
  /** Perspective scale per row (sprite size = scale / prop.ref). */
  scale: number[];
  /** Lateral coordinate of the centre line (where the pins stand). */
  centerK: number;
  rails: { k: number; x: number[]; y: number[] }[];
  /** Screen px per unit of k at perspective scale 1 (so k * lateralUnit * scale[row] px sideways at a row). */
  lateralUnit: number;
  map: { qs: number[]; y: number[]; w: number[] };
  label: {
    mode: 'road' | 'pin';
    /** Label top = pin row - dy (scene units). */
    dy: number;
    gap: number;
    sides: 'alt' | 'right';
    /** road mode: left-most / right-most x of road + shoulder for each scene row 0..639. */
    lo?: number[];
    hi?: number[];
  };
  marks: TravelMark[];
  /** The purple "travelled" strip from today away from the viewer. */
  progress: { k0: number; k1: number; color: string; alpha: number } | null;
  sprites: TravelSprite[];
  props: TravelProp[];
  glints: TravelGlints | null;
  finish: TravelFinish;
  /** Solid static details (screen boxes [x0, y0, x1, y1]: skyline, bridge, far trees, stands, ...) that moving props must never cross. Checks only. */
  statics: [number, number, number, number][];
  meta: {
    /** Dashes / ticks end this many days beyond the meet day (they are cut off smoothly at that ground position). */
    endMarkPad: number;
    /** Roadside furniture (props with `endsAtMeet`) fades out between these two distances from the meet day, in days (negative = before it). */
    propEnd: [number, number];
  };
}
