// Adapted from GroundSlide app/ui/sketch-export.js (SPEC_ETAPPE2C 6; GroundSlide SPEC_ETAPPE2 8.4). Changes: the legend of RockWedge (wedge
// colours), a second builder for the markup of the stereonet.
//
// Graphic export: a drawing as one standalone SVG, always in the light colour scheme. The drawing is made by the same code as on the screen,
// into an SVG that lives for a moment in a hidden box with color-scheme: light. The colours and strokes come from style.css as computed values;
// they are copied into the elements as fixed attributes and the class names are dropped, so the file needs neither style.css nor CSS variables.
// The page itself is not touched (the box is outside the window and removed again).

import { EXPORT_FONT, parseCssColor, pxNumber, dashArray, flowLayout, standaloneProblems } from '../lib/svg-export.js';

const NS = 'http://www.w3.org/2000/svg';
const GAP_X = 18; // between legend items
const ROW_H = 20;
const SWATCH = 14;
const TEXT_GAP = 6;
const LEGEND_TOP = 12; // between drawing and legend
const LEGEND_BOTTOM = 8;
const LEGEND_PAD = 8; // left and right of the legend

function node(tag, attrs = {}, children = []) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) el.setAttribute(k, String(v));
  for (const c of children) el.append(c);
  return el;
}

const textNode = (cls, content, attrs = {}, fontPx = null) => node('text', { class: cls, ...(fontPx ? { style: `font-size:${fontPx}px` } : {}), ...attrs }, [document.createTextNode(content)]);

/**
 * Legend as SVG elements in `group` below the drawing, returns its height. `group` must be attached (text is measured).
 * legend: { title: string | null, items: [{ colorVar, text }] }
 */
function buildLegend(group, legend, width, fontPx = null) {
  let y = 0;
  if (legend.title) {
    group.append(textNode('ex-text ex-bold', legend.title, { x: 0, y: y + ROW_H / 2 + 4 }, fontPx));
    y += ROW_H;
  }
  if (legend.items.length === 0) return y;
  const labels = legend.items.map((it) => textNode('ex-text', it.text, { y: 0 }, fontPx));
  group.append(...labels);
  const widths = labels.map((label) => SWATCH + TEXT_GAP + label.getComputedTextLength());
  const { positions, rows } = flowLayout(widths, width, GAP_X);
  legend.items.forEach((it, i) => {
    const { x, row } = positions[i];
    const top = y + row * ROW_H;
    group.append(node('rect', { class: 'ex-swatch', style: `fill: var(${it.colorVar})`, x: x + 0.5, y: top + (ROW_H - SWATCH) / 2 + 0.5, width: SWATCH - 1, height: SWATCH - 1 }));
    labels[i].setAttribute('x', String(x + SWATCH + TEXT_GAP));
    labels[i].setAttribute('y', String(top + ROW_H / 2 + 4));
  });
  return y + rows * ROW_H;
}

const SHAPE_RENDERING = { crispedges: 'crispEdges', optimizespeed: 'optimizeSpeed', geometricprecision: 'geometricPrecision' };
const SHAPES = new Set(['line', 'polyline', 'polygon', 'path', 'rect', 'circle', 'ellipse', 'text']);

/** Set a colour as attribute and, when it is not opaque, the opacity attribute. Returns false when it is not understood. */
function setPaint(el, name, value, factor = 1) {
  const c = parseCssColor(value);
  if (!c) return false;
  el.setAttribute(name, c.color);
  const opacity = c.opacity * factor;
  if (c.color !== 'none' && opacity < 1) el.setAttribute(`${name}-opacity`, String(Number(opacity.toFixed(4))));
  return true;
}

/**
 * The outline of a text (halo, CSS paint-order: stroke) of an element whose look is already in its attributes.
 *   haloCopy  true (the exported file): a copy below carries the outline, the text itself only the fill; viewers that ignore paint-order would
 *             otherwise cover the letters with the outline
 *             false (the result document, SPEC_ETAPPE2C 15 point 3): one text element that keeps stroke and fill and says paint-order: stroke;
 *             the print view of the browser draws that
 */
export function applyTextHalo(el, strokeWidthPx, { haloCopy = true } = {}) {
  if (el.getAttribute('stroke') === 'none' || !(Number(strokeWidthPx) > 0)) return;
  if (!haloCopy) {
    el.setAttribute('paint-order', 'stroke');
    el.setAttribute('stroke-linejoin', 'round');
    return;
  }
  const halo = el.cloneNode(true);
  halo.setAttribute('fill', el.getAttribute('stroke'));
  if (el.hasAttribute('stroke-opacity')) halo.setAttribute('fill-opacity', el.getAttribute('stroke-opacity'));
  halo.setAttribute('stroke-linejoin', 'round');
  el.parentNode.insertBefore(halo, el);
  el.setAttribute('stroke', 'none');
  el.removeAttribute('stroke-width');
  el.removeAttribute('stroke-opacity');
  el.removeAttribute('stroke-linejoin');
}

/**
 * Copy the computed look of every element into attributes and drop the class names and style attributes. The class names are dropped only
 * at the end: rules such as ".sk-centres circle" need the class of the parent while the children are read.
 */
function inlineStyles(root, { haloCopy = true } = {}) {
  for (const el of [...root.querySelectorAll('*')]) {
    const tag = el.localName;
    if (el.closest('clipPath') || tag === 'clipPath' || tag === 'defs') continue;
    const cs = getComputedStyle(el);
    if (cs.opacity !== '1') el.setAttribute('opacity', String(Number(Number(cs.opacity).toFixed(4))));
    if (SHAPES.has(tag)) {
      const fillOk = tag === 'line' || setPaint(el, 'fill', cs.fill, Number(cs.fillOpacity)); // a line has no inside
      const strokeOk = setPaint(el, 'stroke', cs.stroke, Number(cs.strokeOpacity));
      if (!fillOk || !strokeOk) throw new Error(`export: colour not understood (${cs.fill} / ${cs.stroke})`);
      if (el.getAttribute('stroke') !== 'none') {
        el.setAttribute('stroke-width', pxNumber(cs.strokeWidth) ?? '1');
        const dash = dashArray(cs.strokeDasharray);
        if (dash) el.setAttribute('stroke-dasharray', dash);
        if (cs.strokeLinecap !== 'butt') el.setAttribute('stroke-linecap', cs.strokeLinecap);
        if (cs.strokeLinejoin !== 'miter') el.setAttribute('stroke-linejoin', cs.strokeLinejoin);
      }
      if (cs.shapeRendering !== 'auto') el.setAttribute('shape-rendering', SHAPE_RENDERING[cs.shapeRendering] || 'auto');
    }
    if (tag === 'text') {
      el.setAttribute('font-size', pxNumber(cs.fontSize) ?? '12');
      if (Number(cs.fontWeight) >= 600) el.setAttribute('font-weight', 'bold');
      if (cs.fontVariantNumeric.includes('tabular')) el.setAttribute('font-variant-numeric', 'tabular-nums');
      applyTextHalo(el, pxNumber(cs.strokeWidth), { haloCopy }); // text with an outline (halo, paint-order: stroke)
    }
  }
  for (const el of [root, ...root.querySelectorAll('[class], [style]')]) {
    el.removeAttribute('class');
    el.removeAttribute('style');
  }
}

/** The hidden box with the light colour scheme, outside the window. */
function lightHost() {
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = `position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none;color-scheme:light;font-family:${EXPORT_FONT}`;
  document.body.append(host);
  return host;
}

/** The ground (white, whole picture), the font and the serialised, checked text. */
function finish(root, width, height, { haloCopy = true } = {}) {
  root.setAttribute('width', String(width));
  root.setAttribute('height', String(height));
  root.setAttribute('viewBox', `0 0 ${width} ${height}`);
  root.setAttribute('xmlns', NS);
  root.setAttribute('font-family', EXPORT_FONT);
  inlineStyles(root, { haloCopy });
  const text = `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(root)}\n`;
  const problems = standaloneProblems(text);
  if (problems.length) throw new Error(`export: SVG not standalone: ${problems.join(', ')}`);
  return { text, width, height };
}

/**
 * Standalone SVG of the cross-section graphic.
 *   paint(target)   draws the graphic into `target` (an SVG element of `size` pixels), as on the screen, without the handles
 *   size            { width, height } of the drawing area in pixels
 *   legend          { title: string | null, items: [{ colorVar, text }] }
 *   fontPx          text size of the whole graphic in pixels (the result document: 8 pt); without it the sizes of style.css
 *   haloCopy        false: an outlined text stays one element with paint-order: stroke (the result document, SPEC_ETAPPE2C 15 point 3)
 * Returns { text, width, height }: the SVG text and its size in pixels (drawing area plus legend).
 */
export function buildSketchExport({ paint, size, legend, fontPx = null, haloCopy = true }) {
  const host = lightHost();
  try {
    const { width, height } = size;
    const w = Math.round(width);
    const clipId = 'ex-area';
    const root = node('svg', { class: 'sketch-svg' }); // the sizes of the texts come from this class
    host.append(root);
    const drawing = node('g', { 'clip-path': `url(#${clipId})` });
    root.append(
      node('defs', {}, [node('clipPath', { id: clipId }, [node('rect', { x: 0, y: 0, width, height })])]),
      node('rect', { class: 'ex-ground', x: 0, y: 0, width: w, height }),
      drawing,
      node('rect', { class: 'ex-frame', x: 0.5, y: 0.5, width: width - 1, height: height - 1 }),
    );
    paint(drawing);
    if (fontPx) for (const label of drawing.querySelectorAll('text')) label.style.fontSize = `${fontPx}px`; // labels and axes of the drawing
    const group = node('g', { transform: `translate(${LEGEND_PAD} ${height + LEGEND_TOP})` });
    root.append(group);
    const legendHeight = buildLegend(group, legend, width - 2 * LEGEND_PAD, fontPx);
    const total = Math.ceil(height + (legendHeight > 0 ? LEGEND_TOP + legendHeight + LEGEND_BOTTOM : 0));
    root.querySelector('.ex-ground').setAttribute('height', String(total)); // the white ground covers drawing area and legend
    return finish(root, w, total, { haloCopy });
  } finally {
    host.remove();
  }
}

/**
 * Standalone SVG of a graphic that is given as SVG markup (the stereonet): put into the hidden box, white ground below, the hit areas
 * for the tooltips and the tooltip texts left out.
 *   markup    the text of one <svg> element with width and height
 *   haloCopy  as in buildSketchExport
 */
export function buildMarkupExport({ markup, width, height, haloCopy = true }) {
  const host = lightHost();
  try {
    host.innerHTML = markup;
    const root = host.querySelector('svg');
    if (!root) throw new Error('export: no graphic');
    for (const el of root.querySelectorAll('.net-hit, .net-hit-pole')) el.remove(); // invisible areas for the mouse
    for (const el of root.querySelectorAll('[data-tip]')) el.removeAttribute('data-tip');
    for (const el of root.querySelectorAll('[role], [aria-label]')) { el.removeAttribute('role'); el.removeAttribute('aria-label'); }
    root.insertBefore(node('rect', { class: 'ex-ground', x: 0, y: 0, width, height }), root.firstChild);
    return finish(root, width, height, { haloCopy });
  } finally {
    host.remove();
  }
}
