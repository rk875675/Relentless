// TRAVEL copy of parts/xc-trees.mjs: only the distant scenery stays static (far ridge treeline, far conifers, the
// far hardwood, the woods canopy). The trees and shrubs near the trail are roadside props that move with the travel
// (see xc-travel.mjs). Same drawing code and rng order as the original.
export function objects(ctx) {
  const { pt, ground, F, u } = ctx;
  const { r1, rng } = u;
  const rnd = rng(31);
  const objs = [];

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

  const conifer = (x, z, tall, far) => objs.push({ z, draw: () => {
    const [px, py, dep] = pt(x, z);
    const h = tall * F / dep, w = h * 0.22, base = py - h * 0.1, top = py - h;
    const [lit, shd] = far ? ['#2C4036', '#1A2822'] : ['#345246', '#1C2C24'];
    const half = dir => `M${r1(px)} ${r1(top)}C${r1(px + dir * w * 0.3)} ${r1(top + h * 0.35)} ${r1(px + dir * w)} ${r1(base - h * 0.18)} ${r1(px + dir * w)} ${r1(base)}L${r1(px)} ${r1(base + h * 0.02)}Z`;
    return `<ellipse cx="${r1(px)}" cy="${r1(py)}" rx="${r1(w * 0.9)}" ry="${r1(w * 0.22)}" fill="#0E1511" fill-opacity="0.6"/>` +
      `<rect x="${r1(px - Math.max(0.6, w * 0.06))}" y="${r1(base)}" width="${r1(Math.max(1.2, w * 0.12))}" height="${r1(py - base)}" fill="#2E2822"/>` +
      `<path d="${half(-1)}" fill="${lit}"/><path d="${half(1)}" fill="${shd}"/>`;
  } });

  const canopy = (z, x0, x1, step, fill) => objs.push({ z, draw: () => {
    let d = '';
    for (let x = x0; x <= x1; x += step) {
      const [px, py, dep] = pt(x, z);
      const rad = (1.7 + rnd() * 1.0) * F / dep;
      d += `M${r1(px - rad)} ${r1(py + 1)}a${r1(rad)} ${r1(rad * 0.8)} 0 0 1 ${r1(2 * rad)} 0Z`;
    }
    return `<path d="${d}" fill="${fill}"/>`;
  } });
  // (was -15..-2.2: the canopy's right half hung over the far end of the trail and cut it off with a flat green edge;
  // it now stays well left of the trail, which fades out into the horizon fog instead)
  canopy(48, -15, -5.4, 1.6, '#163028');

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

  // distant only (the near ones move)
  for (const [x, z, t] of [[-10, 46, 3.2], [-7.2, 52, 2.6], [-13.5, 40, 3.4]]) conifer(x, z, t, true);
  hardwood(-4.6, 47, 2.6, true, true);
  return objs;
}
