// Scene data for the tab "3D" (SPEC_ETAPPE2B 3, 4): the result of the core turned into triangles and lines, without DOM and without
// Three.js (testable with node --test). app/ui/view3d.js translates it into Three.js objects.
//
// Coordinates (3.1): global x = east, y = north, z = up; a point (X, Y) of the cross-section at the position s along the axis is
// X*h + Y*v + s*u with the `frame` of the result (SPEC.md 3.5). Lengths in m. A triangle is [a, b, c] (three points [x, y, z]); its
// winding is counter-clockwise seen from the side the normal points to.

import { nearestOnPolygon, boltSegments } from './section-draw.js';
import { translate } from './i18n.js';

const isNum = (x) => typeof x === 'number' && Number.isFinite(x);

// ---------- vectors ----------

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => {
  const l = len(a);
  return l > 0 ? mul(a, 1 / l) : [0, 0, 0];
};

/** Point of the cross-section (X, Y) at the position s along the axis (3.1). */
export const toGlobal = (frame, X, Y, s = 0) => add(add(mul(frame.h, X), mul(frame.v, Y)), mul(frame.u, s));

/** Position along the axis and section coordinates of a global point: { X, Y, s }. */
export const toLocal = (frame, p) => ({ X: dot(p, frame.h), Y: dot(p, frame.v), s: dot(p, frame.u) });

// ---------- triangles ----------

/** Orient the triangle so that its normal points to the side of `outward`; returns { tri, normal } (unit normal) or null when degenerate. */
function orientTriangle(a, b, c, outward, minArea) {
  const n = cross(sub(b, a), sub(c, a));
  const l = len(n);
  if (!(l / 2 > minArea)) return null;
  return dot(n, outward) >= 0 ? { tri: [a, b, c], normal: mul(n, 1 / l) } : { tri: [a, c, b], normal: mul(n, -1 / l) };
}

/** Triangles of a convex polygon as a fan from its first point, all oriented to `outward`. Degenerate triangles are left out. */
function fan(points, outward, minArea) {
  const out = [];
  for (let i = 1; i + 1 < points.length; i++) {
    const t = orientTriangle(points[0], points[i], points[i + 1], outward, minArea);
    if (t) out.push(t);
  }
  return out;
}

/** Normal of a polygon by Newell's method (not normalised: its length is twice the area). */
function polygonNormal(points) {
  let n = [0, 0, 0];
  for (let i = 0; i < points.length; i++) n = add(n, cross(points[i], points[(i + 1) % points.length]));
  return n;
}

// ---------- tube (3.2) ----------

/** Pyramids that are drawn: status wedge, not below the minimum volume, not switched off (SPEC_ETAPPE2A 8.1). */
export const drawnPyramids = (result, hidden = new Set()) => result.pyramids.filter((p) => p.status === 'wedge' && !p.belowMinimum && !hidden.has(p.code));

/**
 * Range [s0, s1] of the tube (H1): from s_min - 0.5 D to s_max + 0.5 D, [s_min, s_max] the union of the `axialRange` of the drawn
 * wedges; without a drawn wedge from -D to +D.
 */
export function tubeRange(result, drawn) {
  const D = result.section.diameter;
  const ranges = drawn.map((p) => p.axialRange).filter((r) => Array.isArray(r) && isNum(r[0]) && isNum(r[1]));
  if (ranges.length === 0) return [-D, D];
  return [Math.min(...ranges.map((r) => r[0])) - 0.5 * D, Math.max(...ranges.map((r) => r[1])) + 0.5 * D];
}

/**
 * The tube: mantle as triangles with normals to the inside (into the excavation), no caps; lines: both end sections as closed outlines
 * and longitudinal lines only at the corners of the input (not at every chord).
 *   { triangles: [[a, b, c]], normals: [n], rings: [[p, ...], [p, ...]], longitudinal: [[a, b]] }
 */
export function buildTube(result, inputSection, range) {
  const { frame } = result;
  const poly = result.section.polygon;
  const D = result.section.diameter;
  const [s0, s1] = range;
  const triangles = [];
  const normals = [];
  for (let i = 0; i < poly.length; i++) {
    const P = poly[i];
    const Q = poly[(i + 1) % poly.length];
    const l = Math.hypot(Q[0] - P[0], Q[1] - P[1]);
    if (!(l > 0)) continue;
    // m_f points into the rock (SPEC.md 8.1); the normal of the mantle points to the excavation: -m_f
    const inward = add(mul(frame.h, -(Q[1] - P[1]) / l), mul(frame.v, (Q[0] - P[0]) / l));
    const A = toGlobal(frame, P[0], P[1], s0);
    const B = toGlobal(frame, Q[0], Q[1], s0);
    const C = toGlobal(frame, Q[0], Q[1], s1);
    const Dp = toGlobal(frame, P[0], P[1], s1);
    for (const [a, b, c] of [[A, B, C], [A, C, Dp]]) {
      const t = orientTriangle(a, b, c, inward, 1e-12 * D * D);
      if (t) {
        triangles.push(t.tri);
        normals.push(t.normal);
      }
    }
  }
  const ring = (s) => poly.map((p) => toGlobal(frame, p[0], p[1], s));
  const longitudinal = [];
  for (const row of Array.isArray(inputSection) ? inputSection : []) {
    if (Array.isArray(row) && isNum(row[0]) && isNum(row[1])) longitudinal.push([toGlobal(frame, row[0], row[1], s0), toGlobal(frame, row[0], row[1], s1)]);
  }
  return { triangles, normals, rings: [ring(s0), ring(s1)], longitudinal };
}

// ---------- wedges (3.3) ----------

/**
 * The closed body of a wedge: the polygons `faces.excavation` as fans and the triangles `faces.joints[0..2]`.
 * Normals point outwards: at the joints -N_i (`inwardNormals`), at the excavation surface to the excavation (away from the apex).
 * Returns { triangles, normals, faces, edges }: faces[k] names the plane of triangle k ('e<k>' for excavation polygon k, 'j<i>' for
 * joint i); edges: [[a, b]] of the body without the diagonals of plane faces (edges between two triangles of the same face).
 */
export function wedgeSolid(pyramid, D) {
  const minArea = 1e-12 * D * D;
  const triangles = [];
  const normals = [];
  const faces = [];
  const push = (list, face) => {
    for (const t of list) {
      triangles.push(t.tri);
      normals.push(t.normal);
      faces.push(face);
    }
  };
  const apex = pyramid.apexGlobal;
  pyramid.faces.excavation.forEach((poly, k) => {
    if (poly.length < 3) return;
    let n = polygonNormal(poly);
    // outwards: away from the apex (the apex lies on the inner side of every excavation polygon)
    const centre = mul(poly.reduce((a, p) => add(a, p), [0, 0, 0]), 1 / poly.length);
    if (dot(n, sub(apex, centre)) > 0) n = mul(n, -1);
    push(fan(poly, n, minArea), `e${k}`);
  });
  pyramid.faces.joints.forEach((list, i) => {
    const outward = mul(pyramid.inwardNormals[i], -1);
    for (const [a, p, q] of list) {
      const t = orientTriangle(a, p, q, outward, minArea);
      if (t) push([t], `j${i}`);
    }
  });
  return { triangles, normals, faces, edges: bodyEdges(triangles, normals, faces, D) };
}

/** Key of a point with a tolerance of about 1e-8 D (points that are equal up to rounding give the same key). */
const pointKey = (p, q) => `${Math.round(p[0] / q)},${Math.round(p[1] / q)},${Math.round(p[2] / q)}`;

/** For every edge of a triangle mesh the triangles that use it: Map key -> { a, b, tris: [index] } (vertices merged within 1e-8 D). */
export function edgeMap(triangles, D) {
  const q = 1e-8 * D;
  const map = new Map();
  triangles.forEach((t, k) => {
    for (let i = 0; i < 3; i++) {
      const a = t[i];
      const b = t[(i + 1) % 3];
      const ka = pointKey(a, q);
      const kb = pointKey(b, q);
      if (ka === kb) continue;
      const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      if (!map.has(key)) map.set(key, { a, b, tris: [] });
      map.get(key).tris.push(k);
    }
  });
  return map;
}

/** Chord facets of an arc whose normals differ by less than this angle look like one curved face: their edges are not drawn (interpretation of 3.3). */
export const SMOOTH_EDGE_DEG = 3;

/**
 * Edges that are drawn: not those between two triangles of the same plane face (diagonals of a fan, edges inside a joint face), and not
 * those between two facets of the excavation surface that make an angle below SMOOTH_EDGE_DEG (the chords of an arc).
 */
function bodyEdges(triangles, normals, faces, D) {
  const out = [];
  const cosSmooth = Math.cos((SMOOTH_EDGE_DEG * Math.PI) / 180);
  for (const { a, b, tris } of edgeMap(triangles, D).values()) {
    if (tris.length === 2) {
      const [k1, k2] = tris;
      if (faces[k1] === faces[k2]) continue;
      if (faces[k1][0] === 'e' && faces[k2][0] === 'e' && dot(normals[k1], normals[k2]) > cosSmooth) continue;
    }
    out.push([a, b]);
  }
  return out;
}

/** Volume of a closed triangle mesh by the divergence theorem (positive when the normals point outwards). */
export function meshVolume(triangles) {
  let v = 0;
  for (const [a, b, c] of triangles) v += dot(a, cross(b, c)) / 6;
  return v;
}

// ---------- explosion (3.4) ----------

/**
 * Direction of the shift of a wedge: the unit vector e from the centroid of the cross-section to the apex, in space e_X*h + e_Y*v
 * (zero vector when the apex is at the centroid).
 */
export function explosionDirection(result, pyramid) {
  const c = result.section.centroid;
  const e = [pyramid.apexLocal[0] - c[0], pyramid.apexLocal[1] - c[1]];
  const l = Math.hypot(e[0], e[1]);
  if (!(l > 0)) return [0, 0, 0];
  return add(mul(result.frame.h, e[0] / l), mul(result.frame.v, e[1] / l));
}

/** Largest shift as a fraction of the diameter D (SPEC_ETAPPE2B 13.2: t * 0.3 * D). */
export const EXPLOSION_FACTOR = 0.3;

/** Length of the shift in m for the slider value t in [0, 1]: t * 0.3 * D. */
export const explosionDistance = (result, t) => t * EXPLOSION_FACTOR * result.section.diameter;

/** Shift t * 0.3 * D * e of a wedge for the slider value t in [0, 1]. */
export const explosionOffset = (result, pyramid, t) => mul(explosionDirection(result, pyramid), explosionDistance(result, t));

/**
 * Outline of the excavation face of a wedge (SPEC_ETAPPE2B 13.2): the outer edges of `faces.excavation`, i.e. the edges that belong to one
 * polygon only (vertices merged within 1e-8 D). Returns [[a, b]] at the original position of the wedge.
 */
export function excavationOutline(pyramid, D) {
  const q = 1e-8 * D;
  const map = new Map();
  for (const poly of pyramid.faces.excavation) {
    if (poly.length < 3) continue;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const ka = pointKey(a, q);
      const kb = pointKey(b, q);
      if (ka === kb) continue;
      const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      if (!map.has(key)) map.set(key, { a, b, n: 0 });
      map.get(key).n += 1;
    }
  }
  return [...map.values()].filter((e) => e.n === 1).map((e) => [e.a, e.b]);
}

// ---------- bolts (3.5, 14) ----------

/**
 * Bolt lines (SPEC_ETAPPE2B 3.5, 14): for every bolt and every drawn wedge in which it is effective (`effective` or force > 0) a solid
 * line from the collar (`collarSnapped`) at the position `axialPosition` of the wedge, in the direction of the bolt with the length of
 * the bolt. A bolt that is effective in no drawn wedge is not drawn in 3D.
 *   [{ id, index, wedge: code, dashed: false, a, b }]
 */
export function boltLines(model, result, drawn) {
  const bolts = model && model.supports && Array.isArray(model.supports.bolts) ? model.supports.bolts : [];
  const out = [];
  for (const seg of boltSegments(bolts, result.section.polygon, [])) {
    const acting = drawn.filter((p) => {
      const b = p.statics && p.statics.bolts ? p.statics.bolts[seg.index] : null;
      return b && (b.effective || b.force > 0);
    });
    for (const p of acting) {
      const s = p.statics.bolts[seg.index].axialPosition;
      out.push({
        id: seg.id,
        index: seg.index,
        wedge: p.code,
        dashed: false,
        a: toGlobal(result.frame, seg.from[0], seg.from[1], s),
        b: toGlobal(result.frame, seg.to[0], seg.to[1], s),
      });
    }
  }
  return out;
}

/**
 * Hint line in 3D when at least one bolt is entered and none is drawn (SPEC_ETAPPE2B 14 point 4).
 * Returns the localised text (IDs of all entered bolts separated by ", ") or null when no hint should appear.
 */
export function boltsNoneHint(model, drawnBolts, lang) {
  const bolts = model && model.supports && Array.isArray(model.supports.bolts) ? model.supports.bolts : [];
  if (bolts.length === 0 || (Array.isArray(drawnBolts) && drawnBolts.length > 0)) return null;
  const ids = bolts.map((b, i) => (b && typeof b.id === 'string' && b.id.trim() ? b.id.trim() : `B${i + 1}`)).join(', ');
  return translate(lang, 'ui.v3.boltsNoneVisible', { ids });
}

// ---------- thick lines ----------

/**
 * Thin four-sided prisms along the segments [a, b] (no caps), as triangles [a, b, c]: lines that are thicker than the one pixel that
 * WebGL draws (the outline of the selected wedge, bolts). `radius` in m. Segments of length 0 are left out.
 */
export function edgePrisms(segments, radius) {
  const out = [];
  for (const [a, b] of segments) {
    const d = sub(b, a);
    const l = len(d);
    if (!(l > 0)) continue;
    const e = mul(d, 1 / l);
    const helper = Math.abs(e[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const p1 = mul(unit(cross(e, helper)), radius);
    const p2 = mul(unit(cross(e, p1)), radius);
    const ring = (p) => [add(p, p1), add(p, p2), sub(p, p1), sub(p, p2)];
    const ra = ring(a);
    const rb = ring(b);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      out.push([ra[i], ra[j], rb[j]], [ra[i], rb[j], rb[i]]);
    }
  }
  return out;
}

/** The dashes of a dashed line from a to b: segments of the length `dash`, separated by gaps of the length `gap` (the last one may be shorter). */
export function dashSegments(a, b, dash, gap) {
  const d = sub(b, a);
  const l = len(d);
  const out = [];
  if (!(l > 0) || !(dash > 0)) return out;
  const e = mul(d, 1 / l);
  for (let s = 0; s < l; s += dash + gap) out.push([add(a, mul(e, s)), add(a, mul(e, Math.min(l, s + dash)))]);
  return out;
}

/**
 * Dashes along a chain of edges with one continuous pattern (the short chords of an arc do not each start a new dash).
 * edges: [[a, b]] (unordered, vertices merged within 1e-8 D). The edges are chained to polylines (a loop or an open chain), and a pattern
 * of `dash` and `gap` runs along each polyline.
 * Returns [[a, b]]: the dashes.
 */
export function dashChains(edges, D, dash, gap) {
  const q = 1e-8 * D;
  const adj = new Map(); // key -> [{ edge index, other end key }]
  const pts = new Map();
  edges.forEach(([a, b], i) => {
    const ka = pointKey(a, q);
    const kb = pointKey(b, q);
    pts.set(ka, a);
    pts.set(kb, b);
    for (const [k, o] of [[ka, kb], [kb, ka]]) {
      if (!adj.has(k)) adj.set(k, []);
      adj.get(k).push({ i, o });
    }
  });
  const used = new Set();
  const out = [];
  const walk = (start) => {
    const line = [pts.get(start)];
    let at = start;
    for (;;) {
      const next = (adj.get(at) ?? []).find((e) => !used.has(e.i));
      if (!next) break;
      used.add(next.i);
      at = next.o;
      line.push(pts.get(at));
    }
    return line;
  };
  // open chains start at a vertex with one edge, loops anywhere
  const starts = [...adj.keys()].sort((x, y) => adj.get(x).length - adj.get(y).length);
  for (const k of starts) {
    while ((adj.get(k) ?? []).some((e) => !used.has(e.i))) {
      const line = walk(k);
      // one pattern along the polyline
      let pos = 0; // distance along the polyline
      const period = dash + gap;
      for (let s = 0; s + 1 < line.length; s++) {
        const a = line[s];
        const b = line[s + 1];
        const l = len(sub(b, a));
        if (!(l > 0)) continue;
        const e = mul(sub(b, a), 1 / l);
        // the dash intervals [m*period, m*period + dash] that overlap [pos, pos + l]
        for (let m = Math.floor(pos / period); m * period < pos + l; m++) {
          const from = Math.max(pos, m * period);
          const to = Math.min(pos + l, m * period + dash);
          if (to > from) out.push([add(a, mul(e, from - pos)), add(a, mul(e, to - pos))]);
        }
        pos += l;
      }
    }
  }
  return out;
}

// ---------- views (4) ----------

/** The names of the fixed views. */
export const VIEWS = ['axis', 'plan', 'side', 'iso'];

/** Is the axis (nearly) vertical (shaft)? */
export const isShaft = (frame) => Math.abs(frame.u[2]) > 1 - 1e-9;

/**
 * Viewing direction (unit) and the direction that points up on the screen (SPEC_ETAPPE2B 4):
 *   axis  +u, up v;   plan  -z, up north (+y), for an axis +-z: v;   side  -h, up +z, for a shaft: v;
 *   iso   u + 0.7 h - 0.7 z (shaft: 0.7 h + 0.7 v - z), up +z.
 */
export function viewSetup(name, frame) {
  const shaft = isShaft(frame);
  const z = [0, 0, 1];
  switch (name) {
    case 'axis': return { dir: unit(frame.u), up: unit(frame.v) };
    case 'plan': return { dir: [0, 0, -1], up: shaft ? unit(frame.v) : [0, 1, 0] };
    case 'side': return { dir: unit(mul(frame.h, -1)), up: shaft ? unit(frame.v) : z };
    default: return {
      dir: unit(shaft ? sub(add(mul(frame.h, 0.7), mul(frame.v, 0.7)), z) : sub(add(frame.u, mul(frame.h, 0.7)), mul(z, 0.7))),
      up: z,
    };
  }
}

// ---------- the whole scene ----------

/**
 * Everything the tab "3D" draws, for a valid result.
 *   model: the model of the input (bolts, corners of the section); result: result of analyze; hidden: codes switched off.
 * Returns { frame, D, range: [s0, s1], center, tube, wedges, bolts, fitPoints }.
 *   center: the middle of the tube (centroid of the section at the middle of the range): pivot and target of the camera
 *   wedges: [{ code, apexGlobal, apexLocal, volume, triangles, normals, faces, edges, explosionDir, outline }]
 *   fitPoints: points that must all be visible after "fit" (end sections of the tube, wedge bodies, bolt lines)
 */
export function buildScene(model, result, hidden = new Set()) {
  const D = result.section.diameter;
  const drawn = drawnPyramids(result, hidden);
  const range = tubeRange(result, drawn);
  const sMid = (range[0] + range[1]) / 2;
  const c = result.section.centroid;
  const tube = buildTube(result, model && model.section, range);
  const wedges = drawn.map((p) => ({
    code: p.code,
    apexGlobal: p.apexGlobal,
    apexLocal: p.apexLocal,
    volume: p.volume,
    ...wedgeSolid(p, D),
    explosionDir: explosionDirection(result, p),
    outline: excavationOutline(p, D),
  }));
  const bolts = boltLines(model, result, drawn);
  const fitPoints = [...tube.rings[0], ...tube.rings[1]];
  for (const w of wedges) for (const t of w.triangles) fitPoints.push(...t);
  for (const b of bolts) fitPoints.push(b.a, b.b);
  return { frame: result.frame, D, range, center: toGlobal(result.frame, c[0], c[1], sMid), tube, wedges, bolts, fitPoints };
}

/** Where an apex is found again in the tube: the distance of the point from the axis line through (X, Y) (test helper, U14). */
export function distanceToApexLine(frame, apexLocal, apexGlobal) {
  const base = toGlobal(frame, apexLocal[0], apexLocal[1], 0);
  return len(cross(sub(apexGlobal, base), frame.u));
}

/** Distance of a global point from the outline of the section (as seen along the axis). */
export function distanceToOutline(frame, polygon, p) {
  const { X, Y } = toLocal(frame, p);
  const near = nearestOnPolygon(polygon, [X, Y]);
  return near ? near.dist : Infinity;
}
