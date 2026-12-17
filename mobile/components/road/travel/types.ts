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
  /** Paint / roadside furniture of the road itself: not drawn beyond the meet day. */
  endsAtMeet?: boolean;
  /** Mile sign: shows `numbered - (copies still to come before the meet)`; only with a meet. */
  numbered?: number;
  /** Only draw while the projected point is inside [x0, y0, x1, y1]. */
  box?: [number, number, number, number];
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
  /** Row offset from the meet stop's row (positive = nearer the viewer). */
  yOff: number;
  ref: number;
}

export interface TravelFinish {
  k0: number;
  k1: number;
  /** Near edge of the band, this many rows below the meet stop's row. */
  yBottom: number;
  /** Band thickness in rows. */
  depth: number;
  /** Marathon: edges follow the road tangent; others: edges are constant-row lines across the rails. */
  tangent: boolean;
  creamFrom: number;
  creamTo: number;
  gold: string;
  cream: string;
  /** Marathon: the road is cut off by a line this far (k) either side of the band. */
  clipK?: number;
  notches?: { ks: number[]; half: number; color: string } | null;
  under?: TravelFinishSprite[];
  over?: TravelFinishSprite[];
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
  meta: { twin: number; endMarkPad: number; endPropPad: number };
}
