// Cross-section from a DXF file (SPEC_ETAPPE2C 4), without DOM.
//
// Text DXF only (pairs of group code and value). Found are closed LWPOLYLINE and POLYLINE with VERTEX (group 70 bit 1), also open ones
// whose last point equals the first one (distance <= 1e-9 * extent). Arcs come from the bulge (group 42). With an extrusion direction
// z < 0 (groups 210/220/230) X is mirrored and the bulge multiplied by -1 (object coordinates). Everything else is skipped.
// The corners are returned as RockWedge reads them: [x, y] or [x, y, bulge] (no bulge when it is 0), in the order of the file.

import { outlineSegments, outlinePolygon } from './section-draw.js';

const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const TWO_PI = 2 * Math.PI;

/** Pairs [code, value] of a DXF text (CRLF, spaces around the values). null when the text is not a DXF in text form. */
function readPairs(text) {
  const lines = String(text).replace(/^﻿/, '').split(/\r?\n/);
  const pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = lines[i].trim();
    if (!/^\d{1,4}$/.test(code)) return null;
    pairs.push([Number(code), lines[i + 1].trim()]);
  }
  return pairs.length > 0 ? pairs : null;
}

/** Signed area of a closed outline with arcs (counter-clockwise positive): shoelace plus the circular segments. */
export function outlineArea(corners) {
  let a = 0;
  const n = corners.length;
  for (let i = 0; i < n; i++) {
    const p = corners[i];
    const q = corners[(i + 1) % n];
    a += (p[0] * q[1] - q[0] * p[1]) / 2;
    const b = isNum(p[2]) ? p[2] : 0;
    if (b !== 0) {
      const theta = 4 * Math.atan(b);
      const chord = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const r = chord / (2 * Math.sin(Math.abs(theta) / 2));
      a += ((r * r) / 2) * (theta - Math.sin(theta));
    }
  }
  return a;
}

/** Bounding box of a closed outline with arcs (the extreme points of the arcs included): { xmin, xmax, ymin, ymax }. */
export function outlineBounds(corners) {
  const pts = corners.map((c) => [c[0], c[1]]);
  for (const seg of outlineSegments(corners)) {
    if (seg.kind !== 'arc') continue;
    const [cx, cy] = seg.center;
    const phi0 = Math.atan2(seg.from[1] - cy, seg.from[0] - cx);
    const dir = seg.theta > 0 ? 1 : -1;
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      const d = (((a - phi0) * dir) % TWO_PI + TWO_PI) % TWO_PI;
      if (d <= Math.abs(seg.theta)) pts.push([cx + seg.radius * Math.cos(a), cy + seg.radius * Math.sin(a)]);
    }
  }
  return {
    xmin: Math.min(...pts.map((p) => p[0])), xmax: Math.max(...pts.map((p) => p[0])),
    ymin: Math.min(...pts.map((p) => p[1])), ymax: Math.max(...pts.map((p) => p[1])),
  };
}

/** One candidate from the raw vertices of an entity, or null (too few corners, open, not a number). */
function toCandidate(raw, index) {
  let vs = raw.vertices.filter((v) => !v.skip && isNum(v.x) && isNum(v.y));
  if (vs.length < 2) return null;
  const xs = vs.map((v) => v.x);
  const ys = vs.map((v) => v.y);
  const extent = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  if (!(extent > 0)) return null;
  const first = vs[0];
  const last = vs[vs.length - 1];
  const sameEnd = Math.hypot(last.x - first.x, last.y - first.y) <= 1e-9 * extent;
  if (!raw.closed && !sameEnd) return null;
  if (sameEnd) vs = vs.slice(0, -1); // the closing point is the first one again
  const mirror = raw.extrusionZ < 0;
  const corners = vs.map((v) => {
    let x = mirror ? -v.x : v.x;
    if (x === 0) x = 0; // no negative zero
    let b = isNum(v.b) ? v.b : 0;
    if (mirror) b = -b;
    if (b === 0) b = 0;
    return b === 0 ? [x, v.y] : [x, v.y, b];
  });
  // two corners make a closed line only with arcs (a circle from two arcs, a lens)
  const area = Math.abs(outlineArea(corners));
  if (corners.length < 3 && !(corners.length === 2 && corners.some((c) => c.length > 2) && area > 0)) return null;
  return { index, layer: raw.layer, corners, area };
}

/**
 * Read the closed lines of a DXF text.
 * Returns { ok: true, lines: [{ index, layer, corners, area }] } (units of the file; area positive, in units of the file squared),
 * or { ok: false, code: 'APP_DXF_INVALID' } (binary DXF or not a DXF) or { ok: false, code: 'APP_DXF_NONE' } (no suitable line).
 */
export function parseDxf(text) {
  if (typeof text !== 'string' || /^\s*AutoCAD Binary DXF/.test(text) || text.includes('\u0000')) return { ok: false, code: 'APP_DXF_INVALID' };
  const pairs = readPairs(text);
  if (!pairs) return { ok: false, code: 'APP_DXF_INVALID' };

  const found = [];
  let section = null;
  let current = null; // { type, layer, closed, vertices, extrusionZ, flagsOk }
  let vertex = null;
  const finish = () => {
    if (current && current.keep) {
      const c = toCandidate(current, found.length);
      if (c) found.push(c);
    }
    current = null;
    vertex = null;
  };

  for (let i = 0; i < pairs.length; i++) {
    const [code, value] = pairs[i];
    if (code === 0) {
      if (value === 'SECTION') { finish(); section = null; continue; }
      if (value === 'ENDSEC') { finish(); section = null; continue; }
      if (section !== 'ENTITIES') continue;
      if (value === 'VERTEX' && current && current.type === 'POLYLINE') {
        vertex = { x: NaN, y: NaN, b: 0, skip: false };
        current.vertices.push(vertex);
        continue;
      }
      if (value === 'SEQEND') { finish(); continue; }
      finish();
      if (value === 'LWPOLYLINE' || value === 'POLYLINE') {
        current = { type: value, layer: '0', closed: false, vertices: [], extrusionZ: 1, keep: true };
      }
      continue;
    }
    if (code === 2 && section === null && i > 0 && pairs[i - 1][0] === 0 && pairs[i - 1][1] === 'SECTION') {
      section = value;
      continue;
    }
    if (!current) continue;
    if (current.type === 'LWPOLYLINE') {
      if (code === 8) current.layer = value;
      else if (code === 70) current.closed = (Number(value) & 1) === 1;
      else if (code === 210 || code === 220) { /* x and y of the extrusion direction are not used */ }
      else if (code === 230) current.extrusionZ = Number(value);
      else if (code === 10) { vertex = { x: Number(value), y: NaN, b: 0 }; current.vertices.push(vertex); }
      else if (code === 20 && vertex) vertex.y = Number(value);
      else if (code === 42 && vertex) vertex.b = Number(value);
    } else if (vertex) {
      // VERTEX of a POLYLINE
      if (code === 10) vertex.x = Number(value);
      else if (code === 20) vertex.y = Number(value);
      else if (code === 42) vertex.b = Number(value);
      else if (code === 70 && (Number(value) & 16) === 16) vertex.skip = true; // control point of a spline frame
    } else {
      // header of a POLYLINE (before the first VERTEX)
      if (code === 8) current.layer = value;
      else if (code === 70) {
        const flags = Number(value);
        current.closed = (flags & 1) === 1;
        if (flags & (8 | 16 | 64)) current.keep = false; // 3D polyline, mesh, polyface: another object
      } else if (code === 230) current.extrusionZ = Number(value);
    }
  }
  finish();

  if (found.length === 0) return { ok: false, code: 'APP_DXF_NONE' };
  return { ok: true, lines: found };
}

/** Factor from the unit of the file to m. */
export const UNIT_FACTOR = { m: 1, mm: 1 / 1000 };

/**
 * The section of the model from the corners of a line.
 *   unit   'm' (default) or 'mm' (coordinates divided by 1000)
 *   place  'center' (default): middle of the extent in X on 0, smallest Y on 0 (the arcs included); 'file': as in the file
 * Returns [[x, y] | [x, y, b]].
 */
export function placeSection(corners, { unit = 'm', place = 'center' } = {}) {
  const scaled = corners.map((c) => (unit === 'mm' ? [c[0] / 1000, c[1] / 1000, ...(c.length > 2 ? [c[2]] : [])] : c.slice()));
  if (place !== 'center') return scaled;
  const b = outlineBounds(scaled);
  const dx = -(b.xmin + b.xmax) / 2;
  const dy = -b.ymin;
  return scaled.map((c) => {
    let x = c[0] + dx;
    let y = c[1] + dy;
    if (x === 0) x = 0;
    if (y === 0) y = 0;
    return c.length > 2 ? [x, y, c[2]] : [x, y];
  });
}

/**
 * Text of the bytes of a DXF file: UTF-8, and when the bytes are no UTF-8 (older files in the code page ANSI 1252) windows-1252.
 * @param {Uint8Array | ArrayBuffer} bytes
 */
export function decodeDxfBytes(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/**
 * SVG path of the outline for a small preview in a box of width x height (the arcs divided into chords of 2 degrees, Y up in the world, down on
 * the screen), the picture fills the box inside the margin `pad`. Empty for an outline without extent.
 */
export function previewPath(corners, width, height, pad = 3) {
  const poly = outlinePolygon(corners, 2);
  if (poly.length < 3) return '';
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const dx = Math.max(...xs) - x0;
  const dy = Math.max(...ys) - y0;
  if (!(dx > 0) && !(dy > 0)) return '';
  const k = Math.min(dx > 0 ? (width - 2 * pad) / dx : Infinity, dy > 0 ? (height - 2 * pad) / dy : Infinity);
  const ox = (width - dx * k) / 2;
  const oy = (height - dy * k) / 2;
  const f = (v) => (Math.round(v * 100) / 100).toString();
  return `${poly.map((p, i) => `${i === 0 ? 'M' : 'L'}${f(ox + (p[0] - x0) * k)} ${f(height - oy - (p[1] - y0) * k)}`).join('')}Z`;
}
