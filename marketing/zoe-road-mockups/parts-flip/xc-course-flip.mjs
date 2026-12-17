// Cross country · course furniture: a "2 MI" marker, course flags on stakes along the
// trail, team tents pitched in front of the woods, and the finish line
// under the gold Meet pin.
// Returns objects the core draws in depth order: each { z, draw: () => svg }.
// ctx: { pt(x,z,lift?)->[sx,sy,depth], ground(x,z), trailX(z), TW, F, camZ, zFin, done, u: util }
export function objects(ctx) {
  const { pt, trailX, TW, F, zFin, u } = ctx;
  const { r1, poly, C } = u;
  const objs = [];

  // "2 MI" marker on a stake, left of the trail.
  objs.push({ z: 11.8, draw: () => {
    const [px, py, d] = pt(trailX(11.8) - TW / 2 - 1.55, 11.8);
    const k = F / d, h = 1.08 * k, bw = 0.82 * k, bh = 0.42 * k;
    return [
      `<ellipse cx="${r1(px)}" cy="${r1(py)}" rx="${r1(0.14 * k)}" ry="${r1(0.06 * k)}" fill="#0D1611" fill-opacity="0.7"/>`,
      `<rect x="${r1(px - 1)}" y="${r1(py - h + bh * 0.5)}" width="2" height="${r1(h - bh * 0.5)}" rx="1" fill="#4A505A"/>`,
      `<rect x="${r1(px - bw / 2)}" y="${r1(py - h)}" width="${r1(bw)}" height="${r1(bh)}" rx="${r1(bh * 0.36)}" fill="#22282B" stroke="#41494F" stroke-width="1"/>`,
      `<text x="${r1(px)}" y="${r1(py - h + bh * 0.54)}" text-anchor="middle" dominant-baseline="central" font-size="${r1(bh * 0.48)}" font-weight="800" letter-spacing="0.5" fill="${C.text}">2 MI</text>`,
    ].join('');
  } });

  // Course flags on thin stakes, just outside the chalk.
  for (const [z, side, col] of [[12.6, 1, C.gold], [19.5, -1, C.blue], [24.5, -1, C.gold], [30.5, -1, C.blue], [43, -1, C.gold], [46.5, 1, C.blue]]) {
    objs.push({ z, draw: () => {
      const [px, py, d] = pt(trailX(z) + side * (TW / 2 + 0.4), z);
      const k = F / d, h = 0.85 * k, fw = 0.34 * k, fh = 0.23 * k;
      const top = py - h;
      return `<path d="M${r1(px)} ${r1(py)}L${r1(px)} ${r1(top)}" stroke="#8A8F96" stroke-width="${r1(Math.max(0.7, 0.03 * k))}"/>` +
        `<path d="M${r1(px)} ${r1(top)}l${r1(-side * fw)} ${r1(fh * 0.45)}l${r1(side * fw)} ${r1(fh * 0.55)}Z" fill="${col}" fill-opacity="0.9"/>`;
    } });
  }

  // Team tents pitched in front of the woods on the left, each team its own color.
  for (const [dx, z, roof] of [[-9.6, 39, '#2F5480'], [-6.7, 38.4, '#8E8676'], [-3.9, 38, '#7E6A2E']]) {
    objs.push({ z, draw: () => {
      const [px, py, d] = pt(trailX(z) + dx, z);
      const k = F / d, w = 2.5 * k, legH = 1.85 * k, rh = 0.55 * k, val = 0.22 * k;
      const eave = py - legH, peak = eave - rh;
      return `<ellipse cx="${r1(px)}" cy="${r1(py)}" rx="${r1(w * 0.55)}" ry="${r1(w * 0.09)}" fill="#0E1511" fill-opacity="0.55"/>` +
        `<path d="M${r1(px - w / 2)} ${r1(eave)}H${r1(px + w / 2)}L${r1(px + w * 0.42)} ${r1(eave + legH * 0.45)}H${r1(px - w * 0.42)}Z" fill="#0F1612" fill-opacity="0.35"/>` +
        `<path d="M${r1(px - w / 2 + 0.6)} ${r1(eave)}V${r1(py)}M${r1(px + w / 2 - 0.6)} ${r1(eave)}V${r1(py)}" stroke="#5A5F66" stroke-width="1.1"/>` +
        `<path d="M${r1(px - w / 2)} ${r1(eave)}L${r1(px - w * 0.08)} ${r1(peak)}H${r1(px + w * 0.08)}L${r1(px + w / 2)} ${r1(eave)}Z" fill="${roof}"/>` +
        `<path d="M${r1(px)} ${r1(peak)}L${r1(px + w / 2)} ${r1(eave)}H${r1(px + w * 0.08)}Z" fill="#000" fill-opacity="0.18"/>` +
        `<rect x="${r1(px - w / 2)}" y="${r1(eave)}" width="${r1(w)}" height="${r1(val)}" fill="${roof}"/>` +
        `<rect x="${r1(px - w / 2)}" y="${r1(eave + val)}" width="${r1(w)}" height="0.8" fill="#000" fill-opacity="0.35"/>`;
    } });
  }

  return objs;
}

// FLIP A: the finish band belongs to the meet stop, which is now the NEAR stop (ctx.zFin = meet z). Returned
// separately (drawn on top of the scene) so the app can omit it when there is no meet. Thin in z because a metre
// of depth is ~50 px tall this close to the camera.
export function finishBand(ctx) {
  const { pt, trailX, TW, zFin, u } = ctx;
  const { poly, C } = u;
  const hw = TW / 2 + 0.5;
  const z0 = ctx.zBand0, z1 = ctx.zBand1;   // z of the rows 16 px and 5 px under the meet pin tip
  const cx = trailX((z0 + z1) / 2);
  const band = (a, b, h) => poly([pt(cx - h, a), pt(cx + h, a), pt(cx + h, b), pt(cx - h, b)]);
  const cream0 = z0 + (z1 - z0) * 0.28, cream1 = z0 + (z1 - z0) * 0.72;
  return `<path d="${band(z0, z1, hw)}" fill="${C.gold}"/><path d="${band(cream0, cream1, hw)}" fill="${C.cream}" fill-opacity="0.92"/>`;
}