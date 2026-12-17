// Cross country · trees on both sides of the field. The left is a receding woods;
// the right is a nearer stand in the open grass. Not a mirror. Clear of the labels.
// Returns objects the core draws in depth order: each { z, draw: () => svg }.
// ctx: { pt(x,z,lift?)->[sx,sy,depth], ground(x,z), trailX(z), TW, F, camZ, done, u: util }
export function objects(ctx) {
  const { pt, ground, F, u } = ctx;
  const { r1, rng } = u;
  const rnd = rng(31);
  const objs = [];

  // Far ridge treeline: one soft scalloped mass a step darker than the ridge.
  let zc = 108, best = -1;
  for (let z = 92; z <= 124; z += 0.5) { const h = ground(0, z); if (h > best) { best = h; zc = z; } }
  objs.push({ z: zc, draw: () => {
    let d = '';
    for (let x = -76; x <= 76; x += 2.8) {
      const [px, py, dep] = pt(x, zc);
      const r = (2.4 + rnd() * 1.8) * F / dep;
      d += `M${r1(px - r)} ${r1(py + 2)}a${r1(r)} ${r1(r)} 0 0 1 ${r1(2 * r)} 0Z`;
    }
    return `<path d="${d}" fill="#1C2623"/>`;
  } });

  // Smooth conifer: a curved spire on a short trunk, lit left half + shaded right half.
  const conifer = (x, z, tall, far) => objs.push({ z, draw: () => {
    const [px, py, dep] = pt(x, z);
    const h = tall * F / dep, w = h * 0.22, base = py - h * 0.1, top = py - h;
    const [lit, shd] = far ? ['#2C4036', '#1A2822'] : ['#345246', '#1C2C24'];
    const half = dir => `M${r1(px)} ${r1(top)}C${r1(px + dir * w * 0.3)} ${r1(top + h * 0.35)} ${r1(px + dir * w)} ${r1(base - h * 0.18)} ${r1(px + dir * w)} ${r1(base)}L${r1(px)} ${r1(base + h * 0.02)}Z`;
    return `<ellipse cx="${r1(px)}" cy="${r1(py)}" rx="${r1(w * 0.9)}" ry="${r1(w * 0.22)}" fill="#0E1511" fill-opacity="0.6"/>` +
      `<rect x="${r1(px - Math.max(0.6, w * 0.06))}" y="${r1(base)}" width="${r1(Math.max(1.2, w * 0.12))}" height="${r1(py - base)}" fill="#2E2822"/>` +
      `<path d="${half(-1)}" fill="${lit}"/><path d="${half(1)}" fill="${shd}"/>`;
  } });

  // Far canopy masses: a longer woods on the left ridge, a shorter one on the right.
  const canopy = (z, x0, x1, step, fill) => objs.push({ z, draw: () => {
    let d = '';
    for (let x = x0; x <= x1; x += step) {
      const [px, py, dep] = pt(x, z);
      const rad = (1.7 + rnd() * 1.0) * F / dep;
      d += `M${r1(px - rad)} ${r1(py + 1)}a${r1(rad)} ${r1(rad * 0.8)} 0 0 1 ${r1(2 * rad)} 0Z`;
    }
    return `<path d="${d}" fill="${fill}"/>`;
  } });
  canopy(48, -15, -2.2, 1.6, '#163028');

  // Hardwoods turning for October: muted gold, the rest of the field still green.
  const hardwood = (x, z, tall, far, autumn) => objs.push({ z, draw: () => {
    const [px, py, dep] = pt(x, z);
    const h = tall * F / dep, w = h * 0.46;
    const cy = py - h * 0.58;
    const [lit, shd] = autumn ? ['#6B5B2E', '#4A3F24'] : far ? ['#24382E', '#1A2A22'] : ['#2C4638', '#1E3028'];
    return `<ellipse cx="${r1(px)}" cy="${r1(py)}" rx="${r1(w * 0.7)}" ry="${r1(w * 0.16)}" fill="#0E1511" fill-opacity="0.55"/>` +
      `<rect x="${r1(px - Math.max(0.6, w * 0.05))}" y="${r1(cy + h * 0.2)}" width="${r1(Math.max(1.2, w * 0.1))}" height="${r1(py - cy - h * 0.2)}" fill="#2E2822"/>` +
      `<ellipse cx="${r1(px + w * 0.08)}" cy="${r1(cy + h * 0.06)}" rx="${r1(w * 0.82)}" ry="${r1(h * 0.32)}" fill="${shd}"/>` +
      `<ellipse cx="${r1(px - w * 0.16)}" cy="${r1(cy - h * 0.06)}" rx="${r1(w * 0.62)}" ry="${r1(h * 0.26)}" fill="${lit}"/>`;
  } });

  // Left: a receding line, far trees smaller. Right: a nearer stand in the open grass.
  for (const [x, z, t] of [[-6.2, 23, 3.4]]) conifer(x, z, t, false);
  for (const [x, z, t] of [[-10, 46, 3.2], [-7.2, 52, 2.6], [-13.5, 40, 3.4]]) conifer(x, z, t, true);
  hardwood(-9.2, 29, 3.2, false, true);
  hardwood(-4.6, 47, 2.6, true, true);
  hardwood(5.4, 14.5, 2.6, false, true);
  for (const [x, z, t] of [[2.5, 8.6, 1.5], [3.0, 10.0, 1.75], [2.2, 11.6, 1.25]]) conifer(x, z, t, false);

  const shrub = (x, z, w) => objs.push({ z, draw: () => {
    const [px, py, dep] = pt(x, z);
    const s = w * F / dep;
    return `<ellipse cx="${r1(px)}" cy="${r1(py)}" rx="${r1(s)}" ry="${r1(s * 0.3)}" fill="#101814" fill-opacity="0.5"/>` +
      `<ellipse cx="${r1(px)}" cy="${r1(py - s * 0.26)}" rx="${r1(s * 0.82)}" ry="${r1(s * 0.4)}" fill="#1E3428"/>` +
      `<ellipse cx="${r1(px - s * 0.2)}" cy="${r1(py - s * 0.4)}" rx="${r1(s * 0.46)}" ry="${r1(s * 0.26)}" fill="#2A4636"/>`;
  } });
  for (const [x, z, w] of [[-2.4, 20, 0.6], [-2.2, 36, 0.65], [1.8, 12.4, 0.5], [2.6, 8.2, 0.45]]) shrub(x, z, w);
  return objs;
}
