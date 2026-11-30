// Cross-section: arc decomposition, orientation, convexity, properties (SPEC 5).
import { DEG, cross2, dot2, norm2 } from './vector.js';

const MAX_POINTS = 200000; // limit on points after decomposition, E_ANALYSIS_INVALID (SPEC 4.1)

const isNum = (x) => typeof x === 'number' && Number.isFinite(x);

function fail(code, message, path = 'section') {
  return { errors: [{ code, message, path }] };
}

/** Parse corners. Returns { corners } or { errors }. */
function parseCorners(input) {
  if (!Array.isArray(input)) return fail('E_SECTION_INVALID', 'section must be an array of corners');
  if (input.length < 2) return fail('E_SECTION_INVALID', 'section needs at least 2 corners');
  const corners = [];
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (!Array.isArray(c) || (c.length !== 2 && c.length !== 3)) {
      return fail('E_SECTION_INVALID', `corner ${i} must be [X, Y] or [X, Y, b]`, `section[${i}]`);
    }
    const bulge = c.length === 3 ? c[2] : 0;
    if (!isNum(c[0]) || !isNum(c[1]) || !isNum(bulge)) {
      return fail('E_SECTION_INVALID', `corner ${i} has a non-finite number`, `section[${i}]`);
    }
    corners.push({ x: c[0], y: c[1], b: bulge });
  }
  return { corners };
}

/** SPEC 5.1: decompose arcs into chords. */
function decompose(corners, arcMaxAngle) {
  const poly = [];
  const n = corners.length;
  for (let i = 0; i < n; i++) {
    const P = corners[i];
    const Q = corners[(i + 1) % n];
    poly.push([P.x, P.y]);
    if (P.b === 0) continue;
    const dx = Q.x - P.x;
    const dy = Q.y - P.y;
    const c = Math.hypot(dx, dy);
    if (!(c > 0)) continue; // coincident corners: reported later as E_SECTION_INVALID
    const theta = 4 * Math.atan(P.b);
    const thetaDeg = theta / DEG;
    const segs = Math.max(1, Math.ceil(Math.abs(thetaDeg) / arcMaxAngle - 1e-9));
    if (segs > MAX_POINTS) {
      return fail('E_ANALYSIS_INVALID', `arcMaxAngle too small: more than ${MAX_POINTS} chords per arc`, 'analysis.arcMaxAngle');
    }
    const mx = (P.x + Q.x) / 2;
    const my = (P.y + Q.y) / 2;
    const lx = -dy / c;
    const ly = dx / c;
    const k = (c / 2) / Math.tan(theta / 2);
    const cx = mx + lx * k;
    const cy = my + ly * k;
    const r = Math.hypot(P.x - cx, P.y - cy);
    const phi0 = Math.atan2(P.y - cy, P.x - cx);
    for (let j = 1; j < segs; j++) {
      const phi = phi0 + (j * theta) / segs;
      poly.push([cx + r * Math.cos(phi), cy + r * Math.sin(phi)]);
    }
    if (poly.length > MAX_POINTS) {
      return fail('E_ANALYSIS_INVALID', `arcMaxAngle too small: more than ${MAX_POINTS} points`, 'analysis.arcMaxAngle');
    }
  }
  return { polygon: poly };
}

function signedArea(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

function isConvex(poly) {
  const n = poly.length;
  let total = 0;
  for (let k = 0; k < n; k++) {
    const p0 = poly[(k + n - 1) % n];
    const p1 = poly[k];
    const p2 = poly[(k + 1) % n];
    const a = [p1[0] - p0[0], p1[1] - p0[1]];
    const b = [p2[0] - p1[0], p2[1] - p1[1]];
    const cr = cross2(a, b);
    if (cr < -1e-9 * norm2(a) * norm2(b)) return false;
    total += Math.atan2(cr, dot2(a, b)) / DEG;
  }
  return Math.abs(total - 360) <= 1e-6;
}

/**
 * Build the cross-section polygon and its properties.
 * Returns { errors } on failure, else { errors: [], polygon, area, centroid, diameter }.
 */
export function buildSection(input, arcMaxAngle = 1) {
  const parsed = parseCorners(input);
  if (parsed.errors) return parsed;
  const dec = decompose(parsed.corners, arcMaxAngle);
  if (dec.errors) return dec;
  let poly = dec.polygon;

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of poly) {
    if (!isNum(p[0]) || !isNum(p[1])) return fail('E_SECTION_INVALID', 'section contains non-finite points after arc decomposition');
    minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
    minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
  }
  const D = Math.hypot(maxX - minX, maxY - minY);
  if (!(D > 0) || !Number.isFinite(D)) return fail('E_SECTION_INVALID', 'section has no extent');

  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-9 * D) {
      return fail('E_SECTION_INVALID', `consecutive points ${i} and ${(i + 1) % poly.length} coincide`);
    }
  }

  let area = signedArea(poly);
  if (!(Math.abs(area) >= 1e-6 * D * D)) return fail('E_SECTION_INVALID', 'section area is (nearly) zero');
  if (area < 0) {
    poly = poly.slice().reverse();
    area = -area;
  }

  if (!isConvex(poly)) return fail('E_SECTION_NOT_CONVEX', 'section is not convex');

  // centroid (polygon formula)
  let cx = 0, cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const w = p[0] * q[1] - q[0] * p[1];
    cx += (p[0] + q[0]) * w;
    cy += (p[1] + q[1]) * w;
  }
  const centroid = [cx / (6 * area), cy / (6 * area)];

  return { errors: [], polygon: poly, area, centroid, diameter: D };
}
