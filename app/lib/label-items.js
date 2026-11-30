// The labels of the wedges in the cross-section graphic as data for lib/label-layout.js (SPEC_ETAPPE2A 6.1; SPEC_ETAPPE2C 15 point 1). No DOM access:
// the width of a text is given by the caller (the browser measures it, a test estimates it), so the screen, the export and the page of the result
// document place their labels by the same code.

import { wedgeLabelLines } from './wedge-text.js';
import { worldToScreen } from './view.js';

/**
 * The items for layoutLabels(): one label per wedge, its anchor the apex on the screen.
 *   wedges      drawing.wedges of lib/section-draw.js
 *   model       the model (texts of the movement)
 *   lang        'de' | 'en'
 *   view        { scale, x0, y0 }
 *   measure     (text, bold) => width in px
 *   lineHeight  height of one line in px
 * Returns [{ id, ax, ay, w, h, lines, wedge }].
 */
export function labelItems({ wedges, model, lang, view, measure, lineHeight }) {
  return wedges.map((w) => {
    const lines = wedgeLabelLines(lang, model, w);
    const [ax, ay] = worldToScreen(view, w.apex[0], w.apex[1]);
    const width = Math.max(...lines.map((l, i) => measure(l, i === 0))) + 10;
    return { id: w.code, ax, ay, w: width, h: lines.length * lineHeight + 6, lines, wedge: w };
  });
}

/**
 * The rectangle of the arrows of the cross-section system (top left) and their texts: labels keep away from it.
 *   right, look   the texts next to the arrow and under it ('' without)
 *   measure       (text) => width in px
 */
export function arrowsBox({ right, look, measure }) {
  const x0 = 72; // the position of the arrows (sketch.js drawArrows)
  const y0 = 72;
  const len = 34;
  const width = Math.max(measure(right) + x0 + len + 20, measure(look) + 24, 120);
  return { x: 0, y: 14, w: width, h: y0 + 30 - 14 };
}

// ---------- texts of the axes and names of the bolts (SPEC_ETAPPE2C 15 point 1, 16 point 2) ----------

/**
 * The rectangle of a single-line text: width given, ascent 0.85 and descent 0.25 of the font size (as lib/net-labels.js).
 *   x, y     anchor and baseline
 *   anchor   'start' | 'middle' | 'end' (text-anchor)
 * Returns { x, y, w, h }.
 */
export function textRect({ x, y, w, fontPx, anchor = 'start' }) {
  const left = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
  return { x: left, y: y - 0.85 * fontPx, w, h: 1.1 * fontPx };
}

/**
 * The texts of the two axes of the cross-section graphic: the texts at the marks and the two titles.
 *   ticks      { x, y } of lib/axes.js viewTicks(): [{ label, px }]
 *   size       { width, height } of the drawing area
 *   titles     { x, y } the texts of the titles
 *   measure    (text, bold) => width in px
 *   fontPx     text size
 *   pageMode   the page graphic of the result document: a mark text lies completely inside the area and 20 px from the right edge
 * Returns [{ kind: 'mark' | 'title', axis: 'x' | 'y', text, x, y, anchor, w }] (the rule of the screen: X marks from 20 px, Y marks from 24 px up
 * to 18 px above the bottom).
 */
export function axisTexts({ ticks, size, titles, measure, fontPx, pageMode = false }) {
  const out = [];
  const inside = (item) => {
    const r = textRect({ ...item, fontPx });
    return r.x >= 0 && r.x + r.w <= size.width && r.y >= 0 && r.y + r.h <= size.height;
  };
  for (const m of ticks.x) {
    const item = { kind: 'mark', axis: 'x', text: m.label, x: m.px, y: size.height - 9, anchor: 'middle', w: measure(m.label, false) };
    if (m.px >= 20 && (!pageMode || (m.px <= size.width - 20 && inside(item)))) out.push(item);
  }
  for (const m of ticks.y) {
    const item = { kind: 'mark', axis: 'y', text: m.label, x: 9, y: m.px + 4, anchor: 'start', w: measure(m.label, false) };
    if (m.px >= 24 && m.px <= size.height - 18 && (!pageMode || inside(item))) out.push(item);
  }
  out.push({ kind: 'title', axis: 'x', text: titles.x, x: size.width - 6, y: size.height - 22, anchor: 'end', w: measure(titles.x, true) });
  out.push({ kind: 'title', axis: 'y', text: titles.y, x: 9, y: 14, anchor: 'start', w: measure(titles.y, true) });
  return out;
}

/**
 * Where the name of a bolt is written: right of the end of the bolt (10 px right, 4 px down); in the page graphic moved so that it lies inside the area.
 *   end       [x, y] of the end of the bolt on the screen
 *   text      the name
 *   measure   (text, bold) => width in px
 * Returns { x, y, w } (anchor 'start', baseline y).
 */
export function boltNamePosition({ end, text, measure, size, fontPx, pageMode = false }) {
  const w = measure(text, false);
  let x = end[0] + 10;
  let y = end[1] + 4;
  if (pageMode) {
    x = Math.max(2, Math.min(x, size.width - 2 - w));
    y = Math.max(fontPx, Math.min(y, size.height - 4));
  }
  return { x, y, w };
}
