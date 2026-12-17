// Small helpers shared by every part. Scene coordinates are 393 x 574 (the .p-road SVG),
// tall enough that the course continues under the Today card down to the tab bar.
export const SW = 393, SH = 574, TOP = 188;
export const f1 = n => n.toFixed(1);
export const r1 = n => Math.round(n * 10) / 10;
export const poly = a => 'M' + a.map(([x, y]) => f1(x) + ' ' + f1(y)).join('L') + 'Z';
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Deterministic PRNG so every build is identical.
export function rng(seed) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

// Relentless palette (mobile/lib/theme.ts) + moody athletic tones derived from it.
// Purple stays reserved for the runner's progress/active pin; gold marks the unified
// race finish + meet pin; blue & cream lend atmosphere without childish saturation.
export const C = {
  bg: '#1A1A1B',
  deep: '#1E1E1F',
  surface: '#252526',
  surfaceLight: '#2E2E30',
  border: '#333335',
  line: '#3F4148',
  text: '#F2F2F7',
  muted: '#555555',
  accent: '#7059B8',
  accentLight: '#9B82D4',
  blue: '#60A5FA',     // mindfulness · twilight water, marathon tangent line
  cream: '#F0E8D0',    // acceptance · stadium lights, chalk, track lines
  gold: '#D4AF37',     // commitment · unified finish line & meet marker
  goldLight: '#ECCB5B',
};
