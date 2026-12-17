// Road scene assets (Variant A: "same scene, you travel down toward the meet").
// Generated course files live next to this one: marathon.ts, track.ts, xc.ts (see marketing/zoe-road-mockups/export-scenes.mjs).

export interface RoadSceneAsset {
  /** viewBox size of the scene (393 x 574: the part below the week strip, down to the tab bar; the Today card covers its bottom). */
  width: number;
  height: number;
  /**
   * Complete `<svg viewBox="0 0 W H">` markup for react-native-svg's SvgXml: background art only (environment, road/track/trail,
   * props, travelled highlight). NO pins, NO labels, NO header/week/card, NO finish band, NO pin ground shadows.
   * Inline presentation attributes only (no style/class/CSS vars, filters, foreignObject, blend modes, images or fonts).
   */
  svg: string;
  /** Optional. Complete `<svg>` (same viewBox, transparent) with the gold finish band under the meet pin. Draw it above `svg` only when the user has a meet. */
  finishBand?: string;
  /** Exactly 5 stops, top to bottom in the scene: [past, today, next1, next2, meet]; pin TIP positions in viewBox coordinates. */
  stops: { x: number; y: number; scale: number; label: 'left' | 'right' }[];
  /**
   * What to do when the user has no meet: draw the gold "+ Add a meet" marker at stops[4] and omit `finishBand`.
   * The art under the marker is plain road / trail / track surface, so it reads fine without the band.
   */
  noMeetStop: string;
}

/**
 * Notes for the renderer (values from the approved mockup, scene units on a 393-wide viewBox):
 * - `scale` is relative to today's pin; the mockup's today pin is 40 wide (95 % of that, with a check, once today is done).
 * - Pin tip sits on the stop point. Under every pin tip the mockup draws a contact shadow: ellipse rx ≈ 0.3 × pin width, ry = rx / 2,
 *   fill #111114 at 0.88 opacity; under today's pin a purple ring (rx 30, ry 15, fill #7059B8 at 0.16, stroke #9B82D4 at 0.7, 1.2 wide).
 * - `label` is the side of the pin the label sits on; labels never sit on the road, so keep them beside it (the marathon road is narrow enough
 *   that its meet title wraps to two lines: "Riverfront / Marathon").
 */
export {};
