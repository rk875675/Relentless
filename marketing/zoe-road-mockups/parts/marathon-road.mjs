// Marathon · paint on Concept B's road (#p-road-geo): the painted blue line that marks the
// measured shortest route.
// ctx: { B: { offset(y,k), scale(y), band(k0,k1,yFrom,yTo), xAt(y), Y_START, Y_END }, done, u: util }
export function roadDetails(ctx) {
  const { B, u } = ctx;
  const { offset, scale, band } = B;
  const { poly, r1, C } = u;
  const o = [];

  // The blue line.
  o.push(`<path fill="${C.blue}" fill-opacity="0.18" d="${band(-0.50, -0.37, B.Y_START, 49)}"/>`);
  o.push(`<path fill="${C.blue}" fill-opacity="0.78" d="${band(-0.455, -0.415, B.Y_START, 49)}"/>`);

  return o.join('\n        ');
}
