// Editing the cross-section graphic with the mouse (SPEC_ETAPPE2A 6.4): handles, what a move writes into the model, inserting a
// corner into a line or an arc, deleting a corner, bolts on the outline. No DOM access.
// Pattern from GroundSlide app/lib/handles.js (handles, catch radius, snapping, insertion point).
//
// Handles: the corners of the section (X, Y; the bulge stays) and the collar of the bolts (the point on the outline).
// Coordinates are X (right) and Y (up) of the cross-section system.

import { outlineSegments, nearestOnPolygon } from './section-draw.js';
import { snapValue } from './grid-step.js';
import { addBolt, deleteBolt } from './model-edit.js';

/** Radius of the area in which a handle is caught, in pixels ("about 8 px"). */
export const CATCH_PX = 8;
/** A movement below this many pixels is not a drag. */
export const DRAG_MIN_PX = 3;
/** An edge is caught within this many pixels (double click inserts a corner). */
export const EDGE_CATCH_PX = 6;
/** The tool "set bolt" catches the outline within this many pixels (SPEC_ETAPPE2A 6.4: "about 8 px"). */
export const OUTLINE_CATCH_PX = 8;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** Two points closer than this (relative to the chord) count as the same point. */
const EPS = 1e-9;
const DEG = Math.PI / 180;
/** arcMaxAngle of the core when the model has none (SPEC.md 4), in degrees. */
export const DEFAULT_ARC_MAX_ANGLE = 1;

// ---------- handles ----------

/** Handles of the corners: { id, type: 'corner', index, x, y }; only corners with finite X and Y have one. */
export function cornerHandles(section) {
  const out = [];
  if (!Array.isArray(section)) return out;
  section.forEach((row, index) => {
    if (Array.isArray(row) && isNum(row[0]) && isNum(row[1])) out.push({ id: `corner:${index}`, type: 'corner', index, x: row[0], y: row[1] });
  });
  return out;
}

/** Handles of the collars from the bolts of the drawing ([{ id, index, from }] of section-draw.js boltSegments): the drawn collar. */
export function boltHandles(drawnBolts) {
  return (Array.isArray(drawnBolts) ? drawnBolts : []).map((b) => ({ id: `bolt:${b.index}`, type: 'bolt', index: b.index, boltId: b.id, x: b.from[0], y: b.from[1] }));
}

/**
 * Handles of the ends of the bolts (SPEC_ETAPPE2B 12.5): { id, type: 'boltEnd', index, boltId, x, y, from } at the drawn end of the bolt;
 * `from` is the collar on the outline (it stays while the end is dragged).
 */
export function boltEndHandles(drawnBolts) {
  return (Array.isArray(drawnBolts) ? drawnBolts : []).map((b) => ({ id: `boltEnd:${b.index}`, type: 'boltEnd', index: b.index, boltId: b.id, x: b.to[0], y: b.to[1], from: b.from }));
}

/** All handles; the bolts come last and win a tie (they lie on the outline, drawn on top of the corners); the ends of the bolts at the end. */
export const allHandles = (section, drawnBolts) => [...cornerHandles(section), ...boltHandles(drawnBolts), ...boltEndHandles(drawnBolts)];

/**
 * The handle that is caught at the pixel (sx, sy): the nearest one within `catchPx`; with the same distance a bolt wins, else the
 * earlier one. `toScreen([x, y])` gives [sx, sy] of a world point. `accept(handle)` can exclude handles (bolts without a result).
 */
export function pickHandle(handles, sx, sy, toScreen, catchPx = CATCH_PX, accept = () => true) {
  let best = null;
  let bestDistance = Infinity;
  for (const handle of handles) {
    if (!accept(handle)) continue;
    const [hx, hy] = toScreen([handle.x, handle.y]);
    const distance = Math.hypot(hx - sx, hy - sy);
    if (distance <= catchPx && (distance < bestDistance || (distance === bestDistance && handle.type === 'bolt' && best && best.type !== 'bolt'))) {
      best = handle;
      bestDistance = distance;
    }
  }
  return best;
}

// ---------- moving ----------

/** Nearest point of the closed outline polygon to a world point, with its distance in metres. null for a polygon of fewer than 2 points. */
export function pointOnOutline(polygon, point) {
  const near = nearestOnPolygon(polygon, point);
  return near ? { point: near.point, edge: near.edge, t: near.t, dist: near.dist } : null;
}

/**
 * Values that a move to the world point `pointer` [X, Y] gives.
 * Corner: X and Y snapped to the grid width `step` (when given). Bolt: the nearest point of the outline `polygon`, no snapping
 * (null when there is no outline).
 */
export function dragValues(handle, pointer, step, polygon) {
  if (handle.type === 'boltEnd') {
    const snap = (v) => (step ? snapValue(v, step) : v);
    return boltEndValues(handle.from, [snap(pointer[0]), snap(pointer[1])]);
  }
  if (handle.type === 'bolt') {
    const near = pointOnOutline(polygon, pointer);
    return near ? { x: near.point[0], y: near.point[1] } : null;
  }
  const snap = (v) => (step ? snapValue(v, step) : v);
  return { x: snap(pointer[0]), y: snap(pointer[1]) };
}

/**
 * Direction and length of a bolt when its end is dragged to `end` (SPEC_ETAPPE2B 12.5): the direction is the vector from the collar
 * `from` to the end (unit vector [dX, dY]), the length the distance. The bolt stays in the plane of the section. null when the end
 * lies on the collar (no direction). x, y = the end (for the read-out).
 */
export function boltEndValues(from, end) {
  const dx = end[0] - from[0];
  const dy = end[1] - from[1];
  const length = Math.hypot(dx, dy);
  if (!(length > 1e-9)) return null;
  return { direction: [dx / length, dy / length], length, x: end[0], y: end[1] };
}

/** Write values { x, y, b? } of a handle into the model. true when written, false when the place does not exist (anymore). */
export function setHandleValues(model, handle, values) {
  if (handle.type === 'corner') {
    const row = Array.isArray(model.section) ? model.section[handle.index] : null;
    if (!Array.isArray(row)) return false;
    if (Object.hasOwn(values, 'x')) row[0] = values.x;
    if (Object.hasOwn(values, 'y')) row[1] = values.y;
    if (Object.hasOwn(values, 'b')) {
      if (values.b === null) row.length = 2;
      else row[2] = values.b;
    }
    return true;
  }
  if (handle.type === 'bolt') {
    const bolt = isObject(model.supports) && Array.isArray(model.supports.bolts) ? model.supports.bolts[handle.index] : null;
    if (!isObject(bolt)) return false;
    bolt.collar = [values.x, values.y];
    return true;
  }
  if (handle.type === 'boltEnd') {
    // the direction becomes the vector [dX, dY] (also when it was "normal"), the length the distance; the collar stays
    const bolt = isObject(model.supports) && Array.isArray(model.supports.bolts) ? model.supports.bolts[handle.index] : null;
    if (!isObject(bolt) || !Array.isArray(values.direction)) return false;
    bolt.direction = [values.direction[0], values.direction[1]];
    bolt.length = values.length;
    return true;
  }
  return false;
}

/**
 * The fields of the small input field of a handle: [{ key, value, optional }] (value unrounded, null = empty).
 * Corner: X, Y and the bulge (empty = no bulge, a straight edge); bolt: X, Y of the collar as entered.
 */
export function editFields(model, handle) {
  if (handle.type === 'corner') {
    const row = model.section[handle.index];
    return [{ key: 'x', value: row[0] }, { key: 'y', value: row[1] }, { key: 'b', value: isNum(row[2]) ? row[2] : null, optional: true }];
  }
  const collar = model.supports.bolts[handle.index].collar;
  return [{ key: 'x', value: isNum(collar?.[0]) ? collar[0] : handle.x }, { key: 'y', value: isNum(collar?.[1]) ? collar[1] : handle.y }];
}

// ---------- delete ----------

/** May the corner be deleted? As long as at least two corners remain. */
export const canDeleteCorner = (model) => Array.isArray(model.section) && model.section.length > 2;

/** Delete corner i; the bulge of the previous corner stays and then applies to the edge to the new neighbour. true when deleted. */
export function deleteCorner(model, i) {
  if (!canDeleteCorner(model) || i < 0 || i >= model.section.length) return false;
  model.section.splice(i, 1);
  return true;
}

// ---------- edges: insert a corner ----------

/**
 * The edges of the outline from the input: { index, from, to, bulge, arc } where `index` is the row of the corner at the start; the
 * last corner is connected to the first. `arc` is null for a straight edge, else { center, radius, theta } (theta in radians,
 * positive counter-clockwise). Edges with a corner that has no finite X, Y are left out.
 */
export function sectionEdges(section) {
  const out = [];
  if (!Array.isArray(section) || section.length < 2) return out;
  const n = section.length;
  const ok = (row) => Array.isArray(row) && isNum(row[0]) && isNum(row[1]);
  for (let i = 0; i < n; i++) {
    const p = section[i];
    const q = section[(i + 1) % n];
    if (!ok(p) || !ok(q)) continue;
    const bulge = isNum(p[2]) ? p[2] : 0;
    const from = [p[0], p[1]];
    const to = [q[0], q[1]];
    let arc = null;
    if (bulge !== 0 && Math.hypot(to[0] - from[0], to[1] - from[1]) > 0) {
      const seg = outlineSegments([[from[0], from[1], bulge], [to[0], to[1]]])[0];
      if (seg && seg.kind === 'arc') arc = { center: seg.center, radius: seg.radius, theta: seg.theta };
    }
    out.push({ index: i, from, to, bulge, arc });
  }
  return out;
}

/** Foot of the point on the segment a-b with the parameter t in [0, 1] (clamped) and the distance. */
export function footOnSegment(a, b, point) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / l2)) : 0;
  // an end of the segment is the corner itself; on an axis-parallel segment the foot keeps the coordinate of the click (no rounding noise)
  const foot = t === 0 ? [a[0], a[1]] : t === 1 ? [b[0], b[1]] : dy === 0 ? [point[0], a[1]] : dx === 0 ? [a[0], point[1]] : [a[0] + t * dx, a[1] + t * dy];
  return { foot, t, dist: Math.hypot(point[0] - foot[0], point[1] - foot[1]) };
}

const TWO_PI = 2 * Math.PI;
const mod = (a, m) => ((a % m) + m) % m;

/**
 * Angle theta1 (radians, same sign as the arc) from the start of the arc to the direction of `point` seen from the centre, and
 * the distance of the point from the arc. Outside of the span of the arc the nearest end counts (theta1 = 0 or theta).
 */
export function arcPosition(edge, point) {
  const { center, radius, theta } = edge.arc;
  const phi0 = Math.atan2(edge.from[1] - center[1], edge.from[0] - center[0]);
  const phi = Math.atan2(point[1] - center[1], point[0] - center[0]);
  const sign = theta > 0 ? 1 : -1;
  const along = mod(sign * (phi - phi0), TWO_PI); // 0 ... 2 pi in the direction of the arc
  const span = Math.abs(theta);
  if (along <= span) return { theta1: sign * along, dist: Math.abs(Math.hypot(point[0] - center[0], point[1] - center[1]) - radius), inside: true };
  const dStart = Math.hypot(point[0] - edge.from[0], point[1] - edge.from[1]);
  const dEnd = Math.hypot(point[0] - edge.to[0], point[1] - edge.to[1]);
  return dStart <= dEnd ? { theta1: 0, dist: dStart, inside: false } : { theta1: theta, dist: dEnd, inside: false };
}

/**
 * The edge at the world point `click` within `tolPx` pixels (scale = pixels per metre): { edge, dist } (dist in pixels) of the
 * nearest one, or null. With the same distance the earlier edge.
 */
export function hitEdge(edges, click, scale, tolPx = EDGE_CATCH_PX) {
  let best = null;
  for (const edge of edges) {
    const d = (edge.arc ? arcPosition(edge, click).dist : footOnSegment(edge.from, edge.to, click).dist) * scale;
    if (d <= tolPx && (best === null || d < best.dist)) best = { edge, dist: d };
  }
  return best;
}

/** Is the point on the segment a-b (not at an end), up to rounding? */
function strictlyOnSegment(a, b, point) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const { dist, t } = footOnSegment(a, b, point);
  return length > 0 && dist <= EPS * Math.max(1, length) && t * length > EPS * Math.max(1, length) && (1 - t) * length > EPS * Math.max(1, length);
}

/**
 * The corner that a double click at the world point `click` adds to the edge (SPEC_ETAPPE2A 6.4); the shape does not change.
 *   Straight edge: the foot of the click on the segment, snapped to the grid width `step` (when given) as long as the snapped
 *   point stays on the segment (else not snapped); bulge 0.
 *   Arc P to Q with opening angle theta (SPEC_ETAPPE2A 15.1): the new corner lies on the nearest corner of the arc cut into chords
 *   (SPEC.md 5.1), so that the result stays the same. n = ceil(|theta| / arcMaxAngle - 1e-9) chords (the formula of the core), chord
 *   angle c = theta / n. The angle of the click from P (same sign as theta) is rounded to the nearest multiple k * c, 1 <= k <= n - 1;
 *   for n = 1 no corner is inserted. Bulge of P = tan(k c / 4), bulge of the new corner = tan((theta - k c) / 4). The switch "Snap"
 *   has no effect here.
 * Returns { point: [X, Y], bulgeP, bulgeNew } or null when no corner can be inserted (end of the edge, n = 1).
 * arcMaxAngle in degrees (the model's analysis.arcMaxAngle; default 1).
 */
export function insertionCorner(edge, click, step = null, arcMaxAngle = DEFAULT_ARC_MAX_ANGLE) {
  if (!edge.arc) {
    const { foot, t } = footOnSegment(edge.from, edge.to, click);
    const length = Math.hypot(edge.to[0] - edge.from[0], edge.to[1] - edge.from[1]);
    if (!(length > 0) || t * length <= EPS * Math.max(1, length) || (1 - t) * length <= EPS * Math.max(1, length)) return null;
    let point = foot;
    if (step) {
      const snapped = [snapValue(foot[0], step), snapValue(foot[1], step)];
      if (strictlyOnSegment(edge.from, edge.to, snapped)) point = snapped;
    }
    return { point, bulgeP: 0, bulgeNew: 0 };
  }
  const { center, radius, theta } = edge.arc;
  const alpha = Number.isFinite(arcMaxAngle) && arcMaxAngle > 0 ? arcMaxAngle : DEFAULT_ARC_MAX_ANGLE;
  const n = Math.max(1, Math.ceil(Math.abs(theta) / DEG / alpha - 1e-9));
  if (n < 2) return null;
  const chord = theta / n; // chord angle c, same sign as theta
  const { theta1 } = arcPosition(edge, click);
  const k = Math.min(n - 1, Math.max(1, Math.round(theta1 / chord)));
  const kc = k * chord;
  const phi = Math.atan2(edge.from[1] - center[1], edge.from[0] - center[0]) + kc;
  return {
    point: [center[0] + radius * Math.cos(phi), center[1] + radius * Math.sin(phi)],
    bulgeP: Math.tan(kc / 4),
    bulgeNew: Math.tan((theta - kc) / 4),
  };
}

/**
 * Insert the corner of a double click on the edge that starts at row `edgeIndex` into the model. The new corner is row
 * edgeIndex + 1. Returns { index, point } or null (no such edge, or the point would coincide with an end).
 */
export function insertCornerOnEdge(model, edgeIndex, click, step = null) {
  const edge = sectionEdges(model.section).find((e) => e.index === edgeIndex);
  if (!edge) return null;
  const alpha = isObject(model.analysis) && isNum(model.analysis.arcMaxAngle) && model.analysis.arcMaxAngle > 0 ? model.analysis.arcMaxAngle : DEFAULT_ARC_MAX_ANGLE;
  const c = insertionCorner(edge, click, step, alpha);
  if (!c) return null;
  const row = model.section[edgeIndex];
  if (edge.arc) row[2] = c.bulgeP;
  const fresh = [c.point[0], c.point[1]];
  if (edge.arc) fresh.push(c.bulgeNew);
  model.section.splice(edgeIndex + 1, 0, fresh);
  return { index: edgeIndex + 1, point: c.point };
}

// ---------- bolts on the outline ----------

/** The point of the outline within `tolPx` pixels of the world point (the tool "set bolt"): { point, dist } or null. */
export function outlineCatch(polygon, click, scale, tolPx = OUTLINE_CATCH_PX) {
  const near = pointOnOutline(polygon, click);
  return near && near.dist * scale <= tolPx ? near : null;
}

/**
 * New bolt at the point of the outline (SPEC_ETAPPE2A 6.4): the smallest free id "B<n>", collar on the outline, direction "normal",
 * length and capacity like the last bolt, else 4 m and 100 kN (addBolt). Returns the index of the bolt.
 */
export function addBoltAt(model, point) {
  const index = addBolt(model);
  model.supports.bolts[index].collar = [point[0], point[1]];
  return index;
}

/** Delete bolt i (the same as the table). */
export const deleteBoltAt = (model, i) => deleteBolt(model, i);
