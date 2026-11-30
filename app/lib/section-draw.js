// What the cross-section graphic shows (SPEC_ETAPPE2A 6.1), without DOM and independent of the zoom. No DOM access.
//
// The outline is drawn from the input, not from the result, so it is visible for an invalid model too (as far as the
// numbers are finite). Arcs come from the bulge (theta = 4 * atan(b), r = s / (2 * sin(theta / 2)), s = chord length).
// The view (view.js) converts the world coordinates X (right) and Y (up) to the screen.

import { boundsOf } from './view.js';

const DEG = Math.PI / 180;
const isNum = (x) => typeof x === 'number' && Number.isFinite(x);

/** Corners of the input with finite X and Y: [{ x, y, b }] (b: bulge, 0 when missing or not a number). Others are skipped. */
export function inputCorners(section) {
  if (!Array.isArray(section)) return [];
  const out = [];
  for (const row of section) {
    if (!Array.isArray(row) || !isNum(row[0]) || !isNum(row[1])) continue;
    out.push({ x: row[0], y: row[1], b: isNum(row[2]) ? row[2] : 0 });
  }
  return out;
}

/**
 * Segments of the closed outline from the input: lines and arcs.
 *   { kind: 'line', from, to }
 *   { kind: 'arc', from, to, radius, large, ccw, theta, center }   large: |theta| > 180 degrees, ccw: counter-clockwise in the world
 * The bulge of a corner applies to the segment to the next corner; the last corner is connected to the first.
 */
export function outlineSegments(section) {
  const c = inputCorners(section);
  if (c.length < 2) return [];
  const segments = [];
  for (let i = 0; i < c.length; i++) {
    const p = c[i];
    const q = c[(i + 1) % c.length];
    const from = [p.x, p.y];
    const to = [q.x, q.y];
    const chord = Math.hypot(q.x - p.x, q.y - p.y);
    if (p.b === 0 || !(chord > 0)) {
      segments.push({ kind: 'line', from, to });
      continue;
    }
    const theta = 4 * Math.atan(p.b);
    const s = Math.sin(Math.abs(theta) / 2);
    const radius = chord / (2 * s);
    // centre: left of the chord for a counter-clockwise arc with theta < 180 degrees (SPEC.md 5.1)
    const mx = (p.x + q.x) / 2;
    const my = (p.y + q.y) / 2;
    const lx = -(q.y - p.y) / chord;
    const ly = (q.x - p.x) / chord;
    const k = chord / 2 / Math.tan(theta / 2);
    segments.push({
      kind: 'arc', from, to, radius, large: Math.abs(theta) > Math.PI, ccw: theta > 0, theta,
      center: [mx + lx * k, my + ly * k],
    });
  }
  return segments;
}

/**
 * Flags of the SVG arc command (A rx ry 0 large sweep x y) for an arc segment. The picture on the screen is the picture of the
 * world turned over only in the coordinates (Y up in the world, down on the screen): the drawing itself looks the same, so a
 * counter-clockwise arc of the world is a counter-clockwise arc on the screen, which is sweep-flag 0 in SVG (1 = clockwise).
 */
export function svgArcFlags(seg) {
  return { large: seg.large ? 1 : 0, sweep: seg.ccw ? 0 : 1 };
}

/** Polygon of the outline from the input (arcs divided into chords of at most `arcMaxDeg` degrees), counter-clockwise. */
export function outlinePolygon(section, arcMaxDeg = 1) {
  const poly = [];
  for (const seg of outlineSegments(section)) {
    poly.push(seg.from);
    if (seg.kind !== 'arc') continue;
    const n = Math.max(1, Math.ceil(Math.abs(seg.theta) / DEG / arcMaxDeg - 1e-9));
    const phi0 = Math.atan2(seg.from[1] - seg.center[1], seg.from[0] - seg.center[0]);
    for (let k = 1; k < n; k++) {
      const phi = phi0 + (k * seg.theta) / n;
      poly.push([seg.center[0] + seg.radius * Math.cos(phi), seg.center[1] + seg.radius * Math.sin(phi)]);
    }
  }
  return orientCcw(poly);
}

function orientCcw(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a < 0 ? poly.slice().reverse() : poly;
}

/** Nearest point of the closed polygon: { point, edge, t } (edge k runs from poly[k] to poly[k + 1]). null for fewer than 2 points. */
export function nearestOnPolygon(poly, pt) {
  if (!Array.isArray(poly) || poly.length < 2) return null;
  let best = null;
  const n = poly.length;
  for (let k = 0; k < n; k++) {
    const p = poly[k];
    const q = poly[(k + 1) % n];
    const dx = q[0] - p[0];
    const dy = q[1] - p[1];
    const l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((pt[0] - p[0]) * dx + (pt[1] - p[1]) * dy) / l2)) : 0;
    // at an end of the edge the corner itself (no rounding of p + t * (q - p)): "corners exact" (SPEC_ETAPPE2A 10, U9); on an axis-parallel
    // edge the foot keeps the coordinate of the point (no rounding noise)
    const [x, y] = t === 0 ? [p[0], p[1]] : t === 1 ? [q[0], q[1]] : dy === 0 ? [pt[0], p[1]] : dx === 0 ? [p[0], pt[1]] : [p[0] + t * dx, p[1] + t * dy];
    const d = Math.hypot(pt[0] - x, pt[1] - y);
    if (best === null || d < best.dist) best = { point: [x, y], edge: k, t, dist: d };
  }
  return best;
}

/** Is the point inside the polygon (ray casting; a point on the border may count either way)? */
export function pointInPolygon(pt, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The wedge of the drawing whose trace contains the world point (SPEC_ETAPPE2A 6.1: a click on a trace selects the wedge); the one drawn last (on top) wins. */
export function wedgeAtPoint(wedges, pt) {
  for (let i = wedges.length - 1; i >= 0; i--) if (pointInPolygon(pt, wedges[i].trace)) return wedges[i];
  return null;
}

/** Normal of the edge into the rock (outwards) for a counter-clockwise polygon. */
function edgeNormal(poly, k) {
  const p = poly[k];
  const q = poly[(k + 1) % poly.length];
  const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
  return len > 0 ? [(q[1] - p[1]) / len, -(q[0] - p[0]) / len] : [0, 0];
}

/**
 * Bolts as line segments in the section: from the collar (pulled onto the outline) in the direction of the bolt with its length.
 * poly: the decomposed outline of the result, or of the input when there is no result.
 * effective[i]: the bolt acts in at least one drawn wedge (solid line), otherwise dashed.
 * Returns [{ id, index, from, to, effective }]. A bolt that cannot be drawn (no usable collar, length or direction) is left out.
 */
export function boltSegments(bolts, poly, effective = []) {
  if (!Array.isArray(bolts)) return [];
  const out = [];
  bolts.forEach((b, index) => {
    if (b === null || typeof b !== 'object' || !Array.isArray(b.collar) || !isNum(b.collar[0]) || !isNum(b.collar[1]) || !isNum(b.length) || !(b.length > 0)) return;
    const near = nearestOnPolygon(poly, b.collar);
    const from = near ? near.point : [b.collar[0], b.collar[1]];
    let d = null;
    if (Array.isArray(b.direction)) {
      if (isNum(b.direction[0]) && isNum(b.direction[1]) && Math.hypot(b.direction[0], b.direction[1]) > 0) {
        const l = Math.hypot(b.direction[0], b.direction[1]);
        d = [b.direction[0] / l, b.direction[1] / l];
      }
    } else if (b.direction === 'normal' && near) {
      const n = poly.length;
      const edges = near.t <= 1e-9 ? [(near.edge + n - 1) % n, near.edge] : near.t >= 1 - 1e-9 ? [near.edge, (near.edge + 1) % n] : [near.edge];
      const sum = edges.map((k) => edgeNormal(poly, k)).reduce((a, m) => [a[0] + m[0], a[1] + m[1]], [0, 0]);
      const l = Math.hypot(sum[0], sum[1]);
      if (l > 0) d = [sum[0] / l, sum[1] / l];
    }
    if (!d) return;
    out.push({ id: typeof b.id === 'string' ? b.id : `#${index + 1}`, index, from, to: [from[0] + d[0] * b.length, from[1] + d[1] * b.length], effective: !!effective[index] });
  });
  return out;
}

/**
 * Everything the graphic shows for the model and the state of the calculation.
 *   model: the model of the input; calc: result of lib/calc.js or null; hidden: Set of codes that are switched off (default none)
 * Returns { segments, corners, wedges, bolts, polygon, bounds, hasResult }.
 *   wedges: [{ code, zone, volume, apex, trace, statics }] of the wedges with a result, not belowMinimum and not hidden
 *   bolts: boltSegments; effective in at least one drawn wedge
 */
export function buildDrawing(model, calc, hidden = new Set()) {
  const section = model && typeof model === 'object' ? model.section : undefined;
  const result = calc && calc.result ? calc.result : null;
  const segments = outlineSegments(section);
  const corners = inputCorners(section).map((c) => [c.x, c.y]);
  const poly = result ? result.section.polygon : outlinePolygon(section);
  const wedges = [];
  if (result) {
    for (const p of result.pyramids) {
      if (p.status !== 'wedge' || p.belowMinimum || hidden.has(p.code)) continue;
      wedges.push({ code: p.code, zone: p.zone, volume: p.volume, apex: p.apexLocal, trace: p.trace, statics: p.statics });
    }
  }
  const boltList = model && typeof model === 'object' && model.supports && typeof model.supports === 'object' ? model.supports.bolts : [];
  const effective = (Array.isArray(boltList) ? boltList : []).map((_, i) => wedges.some((w) => w.statics.bolts[i] && w.statics.bolts[i].effective));
  const bolts = boltSegments(boltList, poly, effective);
  const points = [...poly, ...corners];
  for (const w of wedges) points.push(...w.trace, w.apex);
  for (const b of bolts) points.push(b.from, b.to);
  return { segments, corners, wedges, bolts, polygon: poly, bounds: boundsOf(points), hasResult: result !== null };
}
