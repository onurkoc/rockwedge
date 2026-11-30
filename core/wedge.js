// Largest wedge of a pyramid: sector, apex, body and characteristics (SPEC 7, 8).
import { DEG, add3, cross3, dot3, norm2, norm3, scale3, sub3 } from './vector.js';

/** SPEC 8.3 */
export function zoneOf(theta) {
  const a = Math.abs(theta);
  if (a <= 22.5) return 'roof';
  if (a > 157.5) return 'floor';
  if (theta > 0) {
    if (theta <= 67.5) return 'upperRight';
    if (theta <= 112.5) return 'right';
    return 'lowerRight';
  }
  if (theta >= -67.5) return 'upperLeft';
  if (theta >= -112.5) return 'left';
  return 'lowerLeft';
}

function distPointSegment(c, p, q) {
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((c[0] - p[0]) * dx + (c[1] - p[1]) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(c[0] - (p[0] + t * dx), c[1] - (p[1] + t * dy));
}

/** SPEC 7.1 / 7.2: apex of the pyramid in the cross-section. Returns null if degenerate. */
function findApex(N, frame, poly) {
  const { h, v } = frame;
  const proj = [];
  for (const [i, j, l] of [[0, 1, 2], [0, 2, 1], [1, 2, 0]]) {
    let e = cross3(N[i], N[j]);
    if (dot3(N[l], e) < 0) e = scale3(e, -1);
    const p = [dot3(e, h), dot3(e, v)];
    const len = norm2(p);
    if (!(len > 0)) return null;
    proj.push([p[0] / len, p[1] / len]);
  }
  let best = -1;
  let pair = null;
  for (const [a, b] of [[0, 1], [0, 2], [1, 2]]) {
    const ang = Math.atan2(Math.abs(proj[a][0] * proj[b][1] - proj[a][1] * proj[b][0]), proj[a][0] * proj[b][0] + proj[a][1] * proj[b][1]);
    if (ang > best) { best = ang; pair = [a, b]; }
  }
  let e1 = proj[pair[0]];
  let e2 = proj[pair[1]];
  if (e1[0] * e2[1] - e1[1] * e2[0] < 0) [e1, e2] = [e2, e1];
  if (!(e1[0] * e2[1] - e1[1] * e2[0] > 1e-12)) return null;

  const n1 = [-e1[1], e1[0]];
  const n2 = [e2[1], -e2[0]];
  let h1 = Infinity;
  let h2 = Infinity;
  for (const p of poly) {
    h1 = Math.min(h1, n1[0] * p[0] + n1[1] * p[1]);
    h2 = Math.min(h2, n2[0] * p[0] + n2[1] * p[1]);
  }
  const det = n1[0] * n2[1] - n1[1] * n2[0];
  return [(h1 * n2[1] - n1[1] * h2) / det, (n1[0] * h2 - n2[0] * h1) / det];
}

/** s coordinate of the area centroid of a (t, s) polygon. */
function centroidS(pts) {
  let a = 0;
  let cs = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    const w = p[0] * q[1] - q[0] * p[1];
    a += w;
    cs += (p[1] + q[1]) * w;
  }
  return a !== 0 ? cs / (3 * a) : pts[0][1];
}

/** Sutherland-Hodgman clip of a (t,s) polygon with  f = a + b*t + g*s >= 0. */
function clip(pts, a, b, g) {
  const out = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % n];
    const fp = a + b * p[0] + g * p[1];
    const fq = a + b * q[0] + g * q[1];
    if (fp >= 0) out.push(p);
    if ((fp > 0 && fq < 0) || (fp < 0 && fq > 0)) {
      const k = fp / (fp - fq);
      out.push([p[0] + k * (q[0] - p[0]), p[1] + k * (q[1] - p[1])]);
    }
  }
  return out;
}

function dedupe(pts, tolT, tolS) {
  const out = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (last && Math.abs(p[0] - last[0]) <= tolT && Math.abs(p[1] - last[1]) <= tolS) continue;
    out.push(p);
  }
  while (out.length > 1) {
    const f = out[0];
    const l = out[out.length - 1];
    if (Math.abs(f[0] - l[0]) <= tolT && Math.abs(f[1] - l[1]) <= tolS) out.pop(); else break;
  }
  return out;
}

function polyArea2(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

/**
 * Faces F_f of all visible edges for a given half length M (SPEC 8.1).
 * Returns { faces, touches } where touches tells whether a vertex reaches |s| = M.
 */
function buildFaces(visible, N, a, frame, M) {
  const { u } = frame;
  const faces = [];
  let touches = false;
  for (const e of visible) {
    let pts = [[0, -M], [1, -M], [1, M], [0, M]];
    for (let i = 0; i < 3; i++) {
      const alpha = dot3(N[i], sub3(e.A, a));
      const beta = dot3(N[i], sub3(e.B, e.A));
      const gamma = dot3(N[i], u);
      pts = clip(pts, alpha, beta, gamma);
      if (pts.length < 3) break;
    }
    if (pts.length < 3) continue;
    pts = dedupe(pts, 1e-13, 1e-13 * Math.max(1, M));
    if (pts.length < 3) continue;
    const area2 = polyArea2(pts);
    if (!(area2 > 0)) continue;
    for (const p of pts) if (Math.abs(p[1]) >= M * (1 - 1e-9)) touches = true;
    faces.push({ edge: e, pts, area: area2 * e.len });
  }
  return { faces, touches };
}

/**
 * Analyse one candidate pyramid. ctx = { frame, polygon, centroid, diameter, unitWeight, minVolume }.
 * opts.initialHalfLength (testing only) sets the start value of M.
 * Returns { status: 'none' } or { status: 'wedge', ...fields } (without code).
 */
export function computeWedge(N, ctx, opts = {}) {
  const { frame, polygon: poly, centroid, diameter: D, unitWeight, minVolume } = ctx;
  const { u, v, h } = frame;

  const c = findApex(N, frame, poly);
  if (!c) return { status: 'unbounded' };

  const n = poly.length;
  let dA = Infinity;
  for (let k = 0; k < n; k++) dA = Math.min(dA, distPointSegment(c, poly[k], poly[(k + 1) % n]));
  if (dA <= 1e-9 * D) return { status: 'none' };

  const pt3 = (X, Y, s) => add3(add3(scale3(h, X), scale3(v, Y)), scale3(u, s));
  const a = pt3(c[0], c[1], 0);

  // visible edges (SPEC 8.1)
  const vis = new Array(n).fill(false);
  const info = new Array(n);
  for (let k = 0; k < n; k++) {
    const P = poly[k];
    const Q = poly[(k + 1) % n];
    const len = Math.hypot(Q[0] - P[0], Q[1] - P[1]);
    const mf = [(Q[1] - P[1]) / len, -(Q[0] - P[0]) / len];
    const delta = mf[0] * (c[0] - P[0]) + mf[1] * (c[1] - P[1]); // distance of apex from edge plane, positive for visible edges (SPEC 8.1, version 1.1)
    vis[k] = delta > 1e-12 * D;
    info[k] = { k, P, Q, len, delta, mf, A: pt3(P[0], P[1], 0), B: pt3(Q[0], Q[1], 0) };
  }
  const visible = info.filter((e) => vis[e.k]);

  // trace (SPEC 8.4): contiguous chain of visible edges
  let trace = [];
  if (visible.length > 0 && visible.length < n) {
    let start = visible[0].k;
    for (const e of visible) if (!vis[(e.k + n - 1) % n]) { start = e.k; break; }
    trace = [[c[0], c[1]], [info[start].P[0], info[start].P[1]]];
    for (let k = start; vis[k] && trace.length < n + 3; k = (k + 1) % n) trace.push([info[k].Q[0], info[k].Q[1]]);
  }

  // faces with auxiliary half length M, doubled while the result touches the limit
  let M = opts.initialHalfLength ?? Math.max(10 * D, 1);
  let built = buildFaces(visible, N, a, frame, M);
  for (let it = 0; built.touches && it < 200; it++) {
    M *= 2;
    built = buildFaces(visible, N, a, frame, M);
  }
  const { faces } = built;

  // characteristics (SPEC 8.2)
  const tolPlane = 1e-9 * D;
  let volume = 0;
  let excavationArea = 0;
  let excavationPerimeter = 0;
  const jointAreas = [0, 0, 0];
  const faceExcavation = [];
  const faceJoints = [[], [], []];
  const parts = []; // internal data per partial face F_f for the statics (not part of the result)
  let sMin = 0;
  let sMax = 0;

  for (const f of faces) {
    volume += (f.area * f.edge.delta) / 3;
    excavationArea += f.area;
    const p3 = f.pts.map(([t, s]) => add3(add3(f.edge.A, scale3(sub3(f.edge.B, f.edge.A), t)), scale3(u, s)));
    faceExcavation.push(p3);
    parts.push({ area: f.area, mf: f.edge.mf, sCentroid: centroidS(f.pts) });
    for (const p of f.pts) { sMin = Math.min(sMin, p[1]); sMax = Math.max(sMax, p[1]); }
    const m = f.pts.length;
    for (let q = 0; q < m; q++) {
      const p0 = p3[q];
      const p1 = p3[(q + 1) % m];
      const t0 = f.pts[q][0];
      const t1 = f.pts[(q + 1) % m][0];
      let inAny = false;
      for (let i = 0; i < 3; i++) {
        if (Math.abs(dot3(N[i], sub3(p0, a))) <= tolPlane && Math.abs(dot3(N[i], sub3(p1, a))) <= tolPlane) {
          inAny = true;
          const tri = 0.5 * norm3(cross3(sub3(p0, a), sub3(p1, a)));
          if (tri > 1e-12 * D * D) {
            jointAreas[i] += tri;
            faceJoints[i].push([a, p0, p1]);
          }
        }
      }
      // Seam rule (SPEC 8.2, version 1.1): seams between two adjacent visible partial faces
      // (t = 0 / t = 1) are not part of the perimeter.
      // An edge on t = 0 / t = 1 at the end of the visible chain (joint parallel to the axis) is.
      const seam = (Math.abs(t0) <= 1e-9 && Math.abs(t1) <= 1e-9 && vis[(f.edge.k + n - 1) % n])
        || (Math.abs(t0 - 1) <= 1e-9 && Math.abs(t1 - 1) <= 1e-9 && vis[(f.edge.k + 1) % n]);
      if (inAny && !seam) excavationPerimeter += norm3(sub3(p1, p0));
    }
  }

  const theta = Math.atan2(c[0] - centroid[0], c[1] - centroid[1]) / DEG;
  const axialLength = sMax - sMin;
  const warnings = [];
  if (axialLength > 10 * D) {
    warnings.push({ code: 'W_LONG_WEDGE', message: 'wedge is longer than 10*D in axis direction (axis nearly parallel to a joint or an intersection line)' });
  }

  return {
    status: 'wedge',
    zone: zoneOf(theta),
    theta,
    apexLocal: c,
    apexGlobal: a,
    apexDistance: dA,
    volume,
    weight: unitWeight * volume,
    jointAreas,
    excavationArea,
    excavationPerimeter,
    axialRange: [sMin, sMax],
    axialLength,
    belowMinimum: volume < minVolume,
    inwardNormals: N,
    trace,
    faces: { excavation: faceExcavation, joints: faceJoints },
    warnings,
    internal: { parts, vis },
  };
}
