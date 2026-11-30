// Bolt geometry in the cross-section: collar snapping and direction (SPEC 1b 8.1).

const VERTEX_TOL = 1e-9;

function edgeNormal(poly, k) {
  const n = poly.length;
  const P = poly[k];
  const Q = poly[(k + 1) % n];
  const len = Math.hypot(Q[0] - P[0], Q[1] - P[1]);
  return [(Q[1] - P[1]) / len, -(Q[0] - P[0]) / len];
}

/** Nearest point of the closed polygon to `pt`: { point, k, t, dist } (edge k from poly[k] to poly[k+1]). */
export function snapToPolygon(poly, pt) {
  const n = poly.length;
  let best = null;
  for (let k = 0; k < n; k++) {
    const P = poly[k];
    const Q = poly[(k + 1) % n];
    const dx = Q[0] - P[0];
    const dy = Q[1] - P[1];
    const l2 = dx * dx + dy * dy;
    let t = l2 > 0 ? ((pt[0] - P[0]) * dx + (pt[1] - P[1]) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    const x = P[0] + t * dx;
    const y = P[1] + t * dy;
    const dist = Math.hypot(pt[0] - x, pt[1] - y);
    if (best === null || dist < best.dist) best = { point: [x, y], k, t, dist };
  }
  return best;
}

/**
 * Resolve a validated bolt against the section polygon.
 * Returns { error } or { snapped, d, edges } where d is the unit direction in the cross-section
 * and edges are the edge indices at the collar (one, or two at a vertex).
 */
export function resolveBoltGeometry(bolt, poly, D) {
  const n = poly.length;
  const s = snapToPolygon(poly, bolt.collar);
  if (s.dist > 0.01 * D) return { error: 'collar is farther than 0.01*D from the section outline' };
  let edges = [s.k];
  if (s.t <= VERTEX_TOL) edges = [(s.k + n - 1) % n, s.k];
  else if (s.t >= 1 - VERTEX_TOL) edges = [s.k, (s.k + 1) % n];
  const normals = edges.map((k) => edgeNormal(poly, k));

  let d;
  if (bolt.direction === 'normal') {
    const sum = normals.reduce((a, m) => [a[0] + m[0], a[1] + m[1]], [0, 0]);
    const len = Math.hypot(sum[0], sum[1]);
    if (!(len > 0)) return { error: 'direction "normal" is undefined at this point' };
    d = [sum[0] / len, sum[1] / len];
  } else {
    const len = Math.hypot(bolt.direction[0], bolt.direction[1]);
    d = [bolt.direction[0] / len, bolt.direction[1] / len];
    // into the rock: leaves the section through at least one adjacent edge
    const into = normals.some((m) => m[0] * d[0] + m[1] * d[1] > 0);
    if (!into) return { error: 'direction does not point into the rock' };
  }
  return { snapped: s.point, d, edges };
}
