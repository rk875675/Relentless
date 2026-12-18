// Copy of parts/marathon-props.mjs for the flip variants.
// ctx.B.offset may return mirrored points (variant B); the MILE sign and water station are drawn upright
// from their (possibly mirrored) base point exactly as before.
// opts.finishY / opts.finishDepth: where the finish line sits (variant A moves it under the meet pin).
export function props(ctx, opts = {}) {
  const { B, u } = ctx;
  const { offset, scale } = B;
  const { r1, poly, rng, C } = u;
  const o = [];

  // Finish line just in front of the Meet pin: one gold band with a cream stripe.
  const yC = opts.finishY ?? 46;
  const c0 = offset(yC + 1, 0), c1 = offset(yC - 1, 0);
  let tx = c1[0] - c0[0], ty = c1[1] - c0[1];
  const tlen = Math.hypot(tx, ty) || 1;
  tx /= tlen; ty /= tlen;
  const depth = opts.finishDepth ?? 7, K = 0.9;
  const edge = k => offset(yC, k);
  const add = (p, s) => [p[0] + tx * s, p[1] + ty * s];
  const span = (s0, s1, k0, k1) => poly([add(edge(k0), s0), add(edge(k1), s0), add(edge(k1), s1), add(edge(k0), s1)]);
  // opts.part: 'finish' = only the finish band, 'rest' = everything else, default both.
  if (opts.part !== 'rest') {
    o.push(`<path d="${span(0, depth, -K, K)}" fill="${C.gold}"/>`);
    o.push(`<path d="${span(depth * 0.28, depth * 0.72, -K, K)}" fill="${C.cream}" fill-opacity="0.92"/>`);
  }
  if (opts.part === 'finish') return o.join('\n        ');

  // MILE 26 sign on the left shoulder: two lines, the .2 to go.
  {
    const y = 206, s = scale(y);
    const [sx, sy] = offset(y, -1.62);
    const h = 62 * s, bw = 52 * s, bh = 34 * s;
    o.push(`<ellipse cx="${r1(sx)}" cy="${r1(sy)}" rx="${r1(6 * s)}" ry="${r1(2.5 * s)}" fill="#0E1118" fill-opacity="0.7"/>`);
    o.push(`<rect x="${r1(sx - 1)}" y="${r1(sy - h + bh * 0.5)}" width="2" height="${r1(h - bh * 0.5)}" rx="1" fill="#4A5366"/>`);
    o.push(`<rect x="${r1(sx - bw / 2)}" y="${r1(sy - h)}" width="${r1(bw)}" height="${r1(bh)}" rx="${r1(bh * 0.22)}" fill="#232936" stroke="#47536A" stroke-width="1"/>`);
    o.push(`<text x="${r1(sx)}" y="${r1(sy - h + bh * 0.25)}" text-anchor="middle" dominant-baseline="central" font-size="${r1(bh * 0.24)}" font-weight="700" letter-spacing="0.8" fill="#8F9AB0">MILE</text>`);
    o.push(`<text x="${r1(sx)}" y="${r1(sy - h + bh * 0.62)}" text-anchor="middle" dominant-baseline="central" font-size="${r1(bh * 0.46)}" font-weight="800" fill="${C.text}">26</text>`);
  }

  // Water station on the left sidewalk: a table with a blue skirt and rows of cups.
  {
    const y = 272, s = scale(y);
    const [cx, cy] = offset(y, -1.5);
    const tw = 44 * s, th = 12 * s, top = cy - th;
    o.push(`<ellipse cx="${r1(cx)}" cy="${r1(cy + 0.5)}" rx="${r1(tw * 0.62)}" ry="${r1(3 * s)}" fill="#0E1118" fill-opacity="0.6"/>`);
    o.push(`<rect x="${r1(cx - tw / 2)}" y="${r1(top)}" width="${r1(tw)}" height="${r1(th)}" rx="1" fill="#22385A"/>`);
    o.push(`<rect x="${r1(cx - tw / 2)}" y="${r1(top)}" width="${r1(tw)}" height="${r1(Math.max(1, 1.4 * s))}" fill="${C.blue}" fill-opacity="0.55"/>`);
    let cups = '';
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < 6; i++) {
        const x = cx - tw / 2 + 2.6 * s + i * (tw - 5.2 * s) / 5 + row * 1.6 * s;
        const yy = top - row * 1.6 * s;
        cups += `M${r1(x - 1.5 * s)} ${r1(yy)}l${r1(-0.4 * s)} ${r1(-4 * s)}h${r1(3.8 * s)}l${r1(-0.4 * s)} ${r1(4 * s)}Z`;
      }
    }
    o.push(`<path d="${cups}" fill="${C.cream}" fill-opacity="0.82"/>`);
  }

  return o.join('\n        ');
}
