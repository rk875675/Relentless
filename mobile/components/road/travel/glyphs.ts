// A tiny stroke font (digits, ':' '.' and the letters M, I, L, E, F, N, S, H) for the few words painted on the road: the
// mile sign, lane numbers, the lap counter, the "2 MI" marker, the FINISH banner and the timing clocks. Drawn as stroked paths so no font file or system font is needed.
// Each glyph: advance width and an SVG path in a cell 1 tall (y 0 = cap line, y 1 = baseline), stroked with round caps.

export interface Glyph {
  w: number;
  d: string;
}

export const CAP_HEIGHT = 0.72; // cap height as a fraction of the font size

/**
 * Block capitals for the FINISH lettering on the gantry (the stroke font below is too thin for it). Drawn as filled paths in a
 * cell 1 tall (cap height = 1, stem weight 0.2), `w` = ink width, `stroke` = drawn as a stroked centre line of weight 0.2 with flat
 * ends instead (the S). `kern[next]` = extra space after the letter before that one (optical kerning, in cap heights).
 */
export interface BlockGlyph {
  w: number;
  d: string;
  stroke?: boolean;
  kern?: Record<string, number>;
}
export const BLOCK_TRACKING = 0.15;
export const BLOCK_STEM = 0.2;
export const BLOCK_GLYPHS: Record<string, BlockGlyph> = {
  F: { w: 0.5, d: 'M0 0H.5V.19H.2V.4H.42V.59H.2V1H0Z', kern: { I: -0.03 } },
  I: { w: 0.2, d: 'M0 0H.2V1H0Z', kern: { S: -0.02 } },
  N: { w: 0.68, d: 'M0 0H.2L.48 .64V0H.68V1H.48L.2 .36V1H0Z' },
  S: {
    w: 0.5,
    stroke: true,
    d: 'M.4 .3C.4 .17 .33 .1 .25 .1C.15 .1 .1 .18 .1 .29C.1 .42 .2 .45 .25 .5C.32 .55 .4 .58 .4 .71C.4 .83 .33 .9 .25 .9C.15 .9 .1 .83 .1 .72',
    kern: { H: -0.02 },
  },
  H: { w: 0.62, d: 'M0 0H.2V.4H.42V0H.62V1H.42V.59H.2V1H0Z' },
};

export const GLYPHS: Record<string, Glyph> = {
  '0': { w: 0.56, d: 'M.28 0C.48 0 .56 .2 .56 .5C.56 .8 .48 1 .28 1C.08 1 0 .8 0 .5C0 .2 .08 0 .28 0Z' },
  '1': { w: 0.3, d: 'M0 .2L.2 0L.2 1' },
  '2': { w: 0.56, d: 'M0 .22C0 .08 .12 0 .28 0C.46 0 .56 .1 .56 .26C.56 .45 .3 .6 0 1L.56 1' },
  '3': { w: 0.56, d: 'M0 .08C.1 .02 .2 0 .28 0C.45 0 .54 .1 .54 .26C.54 .42 .42 .5 .26 .5C.44 .5 .56 .6 .56 .76C.56 .92 .44 1 .28 1C.14 1 .06 .96 0 .9' },
  '4': { w: 0.58, d: 'M.42 1L.42 0L0 .66L.58 .66' },
  '5': { w: 0.56, d: 'M.52 0L.06 0L.02 .46C.1 .4 .2 .38 .3 .38C.48 .38 .56 .5 .56 .68C.56 .88 .44 1 .28 1C.14 1 .06 .95 0 .88' },
  '6': { w: 0.56, d: 'M.5 .08C.42 .02 .35 0 .28 0C.1 0 0 .22 0 .55C0 .85 .1 1 .28 1C.46 1 .56 .86 .56 .68C.56 .5 .46 .4 .28 .4C.14 .4 .06 .46 0 .56' },
  '7': { w: 0.56, d: 'M0 0L.56 0L.2 1' },
  '8': { w: 0.56, d: 'M.28 .5C.12 .5 .04 .4 .04 .26C.04 .1 .14 0 .28 0C.42 0 .52 .1 .52 .26C.52 .4 .44 .5 .28 .5C.1 .5 0 .6 0 .76C0 .92 .12 1 .28 1C.44 1 .56 .92 .56 .76C.56 .6 .46 .5 .28 .5Z' },
  '9': { w: 0.56, d: 'M.06 .92C.14 .98 .21 1 .28 1C.46 1 .56 .78 .56 .45C.56 .15 .46 0 .28 0C.1 0 0 .14 0 .32C0 .5 .1 .6 .28 .6C.42 .6 .5 .54 .56 .44' },
  M: { w: 0.72, d: 'M0 1L0 0L.36 .62L.72 0L.72 1' },
  I: { w: 0.02, d: 'M0 0L0 1' },
  L: { w: 0.5, d: 'M0 0L0 1L.5 1' },
  E: { w: 0.5, d: 'M.5 0L0 0L0 1L.5 1M0 .5L.42 .5' },
  F: { w: 0.46, d: 'M.46 0L0 0L0 1M0 .46L.36 .46' },
  N: { w: 0.54, d: 'M0 1L0 0L.54 1L.54 0' },
  S: { w: 0.52, d: 'M.5 .1C.42 .03 .34 0 .26 0C.1 0 .02 .1 .02 .24C.02 .4 .14 .46 .27 .5C.42 .55 .52 .6 .52 .76C.52 .92 .4 1 .26 1C.14 1 .06 .96 0 .88' },
  H: { w: 0.52, d: 'M0 0L0 1M.52 0L.52 1M0 .5L.52 .5' },
  ':': { w: 0.04, d: 'M0 .3L0 .31M0 .7L0 .71' },
  '.': { w: 0.04, d: 'M0 .99L0 1' },
  ' ': { w: 0.3, d: '' },
};
