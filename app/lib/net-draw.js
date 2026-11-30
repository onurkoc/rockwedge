// Adapted from Joints app/plots/stereonet.js and app/plots/svg.js (SPEC_ETAPPE2B 5). Changes: comments in English, type annotations
// removed; RockWedge needs no export mode, so only the screen mode (classes, colours from CSS variables in style.css) is kept;
// the tunnel line is the axis (point, or two rim points with a thin line for plunge 0); lines of intersection added; the size
// follows the drawing area (width and height), the labels use net-labels.js. The order of the layers is the one of Joints.
// Layout and SVG text of the Schmidt net without DOM access (testable with node --test).
//
// Order of the layers: grid, rim and cardinal points, axis line, great circles and points, last all labels (with halo),
// so that no line strikes through a text.

import { netGrid } from './netgrid.js';
import { placeLabels } from './net-labels.js';
import { formatTrendPlunge } from './direction.js';
import { formatTrendPlunge1 } from './net-data.js';

/** Space around the circle for the cardinal points N, E, S, W (px). */
const MARGIN = 26;
/** The smallest radius of the net (px), also in a very small drawing area. */
const MIN_R = 30;
/** Half-size of the symbols of the axis and of the lines of intersection (px). */
const SYMBOL = 5;
/** Tunnel line (SPEC_ETAPPE2B 13.3, code of Joints plots/stereonet.js): length and half width of the arrow head (px). */
const ARROW_LEN = 14;
const ARROW_HALF = 5;

/** Radius of the pole symbol (px). */
const POLE_R = 5;

const GRID = netGrid(1, 10); // the grid of 10 degrees, unit net

/** Number for SVG, 2 decimals. */
export const n = (v) => (Math.round(v * 100) / 100).toString();

/** Text for SVG and attributes. */
export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

/** Path data of a series of points in picture coordinates. */
function pathData(pts) {
  return pts.length === 0 ? '' : pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${n(p.x)} ${n(p.y)}`).join('');
}

/** data-tip attribute (lines separated by a line break). */
function tipAttr(lines) {
  return `data-tip="${esc(lines.join('\n')).replace(/\n/g, '&#10;')}"`;
}

/**
 * Geometry of the net and the places of all labels (computed only, no SVG text).
 * The circle fills the smaller side of the drawing area minus the margin for the cardinal points.
 * @param {object} data result of buildNetData
 * @param {number} width width of the drawing area in px
 * @param {number} height height of the drawing area in px
 * @param {(key: string, params?: object) => string} t text of the current language
 */
export function netLayout(data, width, height, t) {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  const R = Math.max(MIN_R, (Math.min(w, h) - 2 * MARGIN) / 2);
  const cx = w / 2;
  const cy = h / 2;
  const px = (p) => ({ x: cx + p.x * R, y: cy - p.y * R });

  const joints = data.joints.map((j) => {
    const pole = px(j.pole.point);
    return {
      j,
      colorClass: `net-j${(j.index % 3) + 1}`,
      circle: j.circle.map(px),
      pole,
      text: `${j.id} ${formatTrendPlunge(j.dipDirection, j.dip)}`,
      tip: [j.id, `${t('ui.sn.tipDip')}: ${formatTrendPlunge1(j.dipDirection, j.dip)}`, `${t('ui.sn.tipPole')}: ${formatTrendPlunge1(j.pole.trend, j.pole.plunge)}`],
    };
  });

  let axis = null;
  const obstacles = [];
  if (data.axis) {
    const a = data.axis;
    const point = px(a.point);
    const ends = a.ends ? a.ends.map(px) : null;
    // tunnel line from Trend + 180 to Trend with the arrow head at the end Trend (as in Joints)
    let arrow = null;
    if (ends) {
      const [P, T] = ends;
      const d = { x: (P.x - cx) / R, y: (P.y - cy) / R }; // unit direction in the picture
      const perp = { x: -d.y, y: d.x };
      const base = { x: P.x - d.x * ARROW_LEN, y: P.y - d.y * ARROW_LEN };
      arrow = { P, T, base, l: { x: base.x + perp.x * ARROW_HALF, y: base.y + perp.y * ARROW_HALF }, r: { x: base.x - perp.x * ARROW_HALF, y: base.y - perp.y * ARROW_HALF } };
    }
    axis = {
      a,
      point,
      ends,
      arrow,
      showPoint: a.plunge > 0,
      text: `${t('ui.sn.axis')} ${formatTrendPlunge(a.trend, a.plunge)}`,
      tip: [t('ui.sn.axis'), `${t('ui.sn.tipAxis')}: ${formatTrendPlunge1(a.trend, a.plunge)}`],
    };
    // the labels keep away from the arrow head; the label of the axis sits at the point (plunge > 0) or at the head (plunge 0)
    if (ends && a.plunge > 0) obstacles.push({ x1: ends[0].x - 9, y1: ends[0].y - 9, x2: ends[0].x + 9, y2: ends[0].y + 9 });
  }

  const intersections = data.intersections.map((x) => ({
    x,
    point: px(x.point),
    text: `${x.name} ${formatTrendPlunge(x.trend, x.plunge)}`,
    tip: [`${x.name} (${data.joints.find((j) => j.index === x.i).id} × ${data.joints.find((j) => j.index === x.j).id})`, `${t('ui.sn.tipAxis')}: ${formatTrendPlunge1(x.trend, x.plunge)}`],
  }));

  // priority: joints, axis, lines of intersection
  const requests = [
    ...joints.map((q, i) => ({ id: i, x: q.pole.x, y: q.pole.y, text: q.text })),
    ...(axis ? [{ id: joints.length, x: axis.showPoint ? axis.point.x : axis.ends[0].x, y: axis.showPoint ? axis.point.y : axis.ends[0].y, text: axis.text }] : []),
    ...intersections.map((q, i) => ({ id: joints.length + (axis ? 1 : 0) + i, x: q.point.x, y: q.point.y, text: q.text })),
  ];
  const placed = placeLabels(requests, { cx, cy, R, obstacles });
  let k = 0;
  joints.forEach((q) => { q.label = placed[k++]; });
  if (axis) axis.label = placed[k++];
  intersections.forEach((q) => { q.label = placed[k++]; });
  return { w, h, R, cx, cy, px, joints, axis, intersections, placed, requests, obstacles };
}

/**
 * Content of the net (without the <svg> element).
 * @param {object} layout result of netLayout
 * @param {{grid: boolean}} options
 * @returns {string}
 */
export function netBody(layout, { grid }) {
  const { R, cx, cy, px } = layout;
  const out = [];
  const labels = [];
  const label = (cls, q, extra = '') => labels.push(`<text class="net-label ${cls}" x="${n(q.label.x)}" y="${n(q.label.y)}" text-anchor="${q.label.anchor}"${extra}>${esc(q.text)}</text>`);

  if (grid) {
    const d = [...GRID.meridians, ...GRID.smallCircles].map((c) => pathData(c.points.map(px))).join('');
    out.push(`<path class="net-grid" d="${d}"/>`);
  }
  out.push(`<circle class="net-rim" cx="${n(cx)}" cy="${n(cy)}" r="${n(R)}"/>`);

  // cardinal points
  out.push(`<text class="net-cardinal" x="${n(cx)}" y="${n(cy - R - 12)}" dy="0.35em" text-anchor="middle">N</text>`);
  out.push(`<text class="net-cardinal" x="${n(cx)}" y="${n(cy + R + 12)}" dy="0.35em" text-anchor="middle">S</text>`);
  out.push(`<text class="net-cardinal" x="${n(cx + R + 10)}" y="${n(cy)}" dy="0.35em" text-anchor="start">E</text>`);
  out.push(`<text class="net-cardinal" x="${n(cx - R - 10)}" y="${n(cy)}" dy="0.35em" text-anchor="end">W</text>`);

  // tunnel line: from Trend + 180 through the centre to the arrow head at Trend (not for a shaft)
  const ax = layout.axis;
  if (ax && ax.arrow) {
    const ar = ax.arrow;
    out.push(`<g class="net-tunnel" ${tipAttr(ax.tip)}>`);
    out.push(`<line class="net-axis-line" x1="${n(ar.T.x)}" y1="${n(ar.T.y)}" x2="${n(ar.base.x)}" y2="${n(ar.base.y)}"/>`);
    out.push(`<path class="net-axis-head" d="M${n(ar.P.x)} ${n(ar.P.y)}L${n(ar.l.x)} ${n(ar.l.y)}L${n(ar.r.x)} ${n(ar.r.y)}Z"/>`);
    out.push('</g>');
  }

  // joints: great circle and pole
  for (const q of layout.joints) {
    const circle = pathData(q.circle);
    out.push(`<g class="net-joint ${q.colorClass}" ${tipAttr(q.tip)}>`);
    out.push(`<path class="net-gc" d="${circle}"/>`);
    out.push(`<path class="net-hit" d="${circle}"/>`);
    out.push(`<circle class="net-pole" cx="${n(q.pole.x)}" cy="${n(q.pole.y)}" r="${POLE_R}"/>`);
    out.push(`<circle class="net-hit-pole" cx="${n(q.pole.x)}" cy="${n(q.pole.y)}" r="11"/>`);
    out.push('</g>');
    label(q.colorClass, q);
  }

  // lines of intersection: a small square
  for (const q of layout.intersections) {
    out.push(`<g class="net-int" ${tipAttr(q.tip)}>`);
    out.push(`<rect class="net-int-mark" x="${n(q.point.x - SYMBOL + 1)}" y="${n(q.point.y - SYMBOL + 1)}" width="${2 * SYMBOL - 2}" height="${2 * SYMBOL - 2}"/>`);
    out.push(`<circle class="net-hit-pole" cx="${n(q.point.x)}" cy="${n(q.point.y)}" r="11"/>`);
    out.push('</g>');
    label('net-int-label', q);
  }

  // axis: a diamond at the point of the axis (plunge > 0; the centre for a shaft); the label of a horizontal axis sits at the arrow head
  if (ax) {
    out.push(`<g class="net-axis" ${tipAttr(ax.tip)}>`);
    if (ax.showPoint) {
      const p = ax.point;
      out.push(`<path class="net-axis-mark" d="M${n(p.x)} ${n(p.y - SYMBOL - 1)}L${n(p.x + SYMBOL + 1)} ${n(p.y)}L${n(p.x)} ${n(p.y + SYMBOL + 1)}L${n(p.x - SYMBOL - 1)} ${n(p.y)}Z"/>`);
      out.push(`<circle class="net-hit-pole" cx="${n(p.x)}" cy="${n(p.y)}" r="11"/>`);
    }
    out.push('</g>');
    label('net-axis-label', ax);
  }

  out.push(`<g class="net-labels">${labels.join('')}</g>`);
  return out.join('');
}

/** The SVG element for a drawing area of the given size. */
export function netSvg(layout, options, ariaLabel) {
  return `<svg class="net" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${layout.w} ${layout.h}" width="${layout.w}" height="${layout.h}" role="img" aria-label="${esc(ariaLabel)}">${netBody(layout, options)}</svg>`;
}
