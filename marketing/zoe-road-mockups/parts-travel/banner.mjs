// The feather banner shared by the courses: a slim pole with a curved cloth in a team colour (a darker fold by the pole and a
// lighter leading edge), and a small contact shadow. Drawn in decimetres around its foot; the cloth flies to side s (+1 = +x).
// `B` scales the whole banner (1 = a 2.86 m pole). Returns what svg-min's sprite() takes.
const f1 = v => (Math.round(v * 10) / 10).toString();
export const BANNER_HUES = { blue: ['#4A7DB8', '#2D5384', '#80AFE2'], gold: ['#C6A345', '#8C7129', '#E8CA6A'], cream: ['#D3C9AC', '#9C937A', '#F0E9D1'] };

export function banner(hue, s, B = 0.8) {
  const [base, dark, light] = BANNER_HUES[hue];
  const X = v => f1(s * v * B), Y = v => f1(v * B);
  const cloth = `M${X(0.2)} ${Y(-27.6)}C${X(3.9)} ${Y(-28.5)} ${X(6.5)} ${Y(-25.6)} ${X(6.4)} ${Y(-20.6)}C${X(6.3)} ${Y(-15.4)} ${X(3.5)} ${Y(-10.6)} ${X(0.2)} ${Y(-8.6)}Z`;
  const fold = `M${X(0.2)} ${Y(-27.4)}C${X(1.7)} ${Y(-27.7)} ${X(2.4)} ${Y(-24)} ${X(2.2)} ${Y(-19)}C${X(2)} ${Y(-14)} ${X(1.3)} ${Y(-10.8)} ${X(0.2)} ${Y(-9.1)}Z`;
  const edge = `M${X(4.1)} ${Y(-27.4)}C${X(5.9)} ${Y(-26.5)} ${X(6.5)} ${Y(-24.2)} ${X(6.4)} ${Y(-20.6)}L${X(5.6)} ${Y(-20.6)}C${X(5.6)} ${Y(-23.5)} ${X(5.1)} ${Y(-25.8)} ${X(4.1)} ${Y(-27.4)}Z`;
  const top = -28.6 * B, w = 6.6 * B;
  const inner = `<ellipse cx="0.3" cy="0.1" rx="1.2" ry="0.36" fill="#0B140E" fill-opacity="0.3"/>` +
    `<rect x="-0.16" y="${f1(top)}" width="0.32" height="${f1(-top)}" fill="#9CA2AA"/><rect x="0" y="${f1(top)}" width="0.16" height="${f1(-top)}" fill="#6C7279"/><circle cx="0" cy="${f1(top - 0.2)}" r="0.38" fill="#C3C8CE"/>` +
    `<path d="${cloth}" fill="${base}"/><path d="${fold}" fill="${dark}" fill-opacity="0.55"/><path d="${edge}" fill="${light}" fill-opacity="0.55"/>`;
  return {
    inner,
    bbox: [Math.min(-1.4, -s * 1.4, s * w), top - 0.7, Math.max(1.5, s * w), 0.5],
    core: [Math.min(-0.2, s * w), top - 0.6, Math.max(0.2, s * w), 0],
  };
}
