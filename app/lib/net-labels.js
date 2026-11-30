// Adapted from Joints app/plots/labels.js (SPEC_ETAPPE2B 5). Changes: comments in English, type annotations removed, the box of the
// rotated tunnel label dropped (RockWedge has no tunnel label along a line); the algorithm and its numbers are those of Joints.
// Placement of the labels of the points in the net: a pure function without DOM.
// The point stays where it is, only the text is moved. Order of trials for each label: left of the point, right, top, bottom;
// then (if needed) corners and shifted positions. A place is accepted when the text box
// - lies completely inside the net circle,
// - touches no box that is placed already, no point (also none of the later ones) and no fixed obstacle.
// The width of the text is estimated from the number of characters (a little too large, so that the box surely suffices).

/** Box { x1, y1, x2, y2 } in px. */

/** Font size of the labels in px. */
export const LABEL_FONT = 12;
/** Mean width of a character as a share of the font size (bold, deliberately generous). */
const CHAR_EM = 0.62;
/** Distance of the text from the point in px. */
const GAP = 9;
/** Margin around the text (halo) in px. */
const HALO = 2;
/** Half the edge length of the point symbol with margin (radius 5 + halo). */
const POLE_HALF = 7;
/** Distance from the rim within which the box must stay. */
const RIM_INSET = 1;

/** Estimated width of a text in px. */
export function estimateWidth(text, fontSize = LABEL_FONT) {
  return [...text].length * fontSize * CHAR_EM;
}

/**
 * Box of a text with baseline `by` and anchor at `ax`, with halo. Ascender 0.85 em, descender 0.25 em.
 * anchor: 'start' | 'middle' | 'end'
 */
export function textBox(ax, by, w, anchor, fontSize = LABEL_FONT) {
  const x1 = anchor === 'start' ? ax : anchor === 'end' ? ax - w : ax - w / 2;
  return { x1: x1 - HALO, y1: by - 0.85 * fontSize - HALO, x2: x1 + w + HALO, y2: by + 0.25 * fontSize + HALO };
}

/** Area of overlap of two boxes (0 = free). */
function overlapArea(a, b) {
  const w = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1);
  const h = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
  return w > 0 && h > 0 ? w * h : 0;
}

/** How far the box reaches over the net circle (px, 0 = completely inside). */
function outside(b, cx, cy, R) {
  let worst = 0;
  for (const [x, y] of [[b.x1, b.y1], [b.x2, b.y1], [b.x2, b.y2], [b.x1, b.y2]]) {
    worst = Math.max(worst, Math.hypot(x - cx, y - cy) - (R - RIM_INSET));
  }
  return worst;
}

/** Places for one point in the order of trials: { ax, by, anchor, side }. */
function candidates(x, y, w) {
  const h = LABEL_FONT + 2 * HALO + 3; // line distance for shifted positions
  const out = [];
  const left = (dy = 0) => ({ ax: x - GAP, by: y + 4 + dy, anchor: 'end', side: dy ? 'other' : 'left' });
  const right = (dy = 0) => ({ ax: x + GAP, by: y + 4 + dy, anchor: 'start', side: dy ? 'other' : 'right' });
  const up = POLE_HALF + HALO + 0.25 * LABEL_FONT; // bottom edge of the box just above the point symbol
  const down = POLE_HALF + HALO + 0.85 * LABEL_FONT; // top edge just below the point symbol
  const top = (dx = 0, dy = 0) => ({ ax: x + dx, by: y - up + dy, anchor: 'middle', side: dx || dy ? 'other' : 'top' });
  const bottom = (dx = 0, dy = 0) => ({ ax: x + dx, by: y + down + dy, anchor: 'middle', side: dx || dy ? 'other' : 'bottom' });
  out.push(left(), right(), top(), bottom());
  // corners: text next to the point, shifted up or down
  for (let k = 1; k <= 6; k++) {
    for (const s of [-1, 1]) {
      out.push(left(s * k * h), right(s * k * h));
    }
    out.push(top(0, -k * h), bottom(0, k * h));
    for (const s of [-1, 1]) {
      out.push(top(s * (w / 2 + GAP), 0), bottom(s * (w / 2 + GAP), 0));
    }
  }
  return out;
}

/**
 * Places for all labels.
 * @param {{id: number, x: number, y: number, text: string}[]} poles points in the order of priority (x, y in px)
 * @param {{cx: number, cy: number, R: number, obstacles?: object[], fontSize?: number}} ctx centre and radius of the net in px;
 *   fixed obstacles (boxes), e.g. the second end of the axis
 * @returns {{id: number, x: number, y: number, anchor: string, side: string, box: object, ok: boolean}[]} one place per point, same
 *   order; x = anchor of the text, y = baseline, box = box with margin, ok = false when no free place was found (then the best place)
 */
export function placeLabels(poles, ctx) {
  const { cx, cy, R } = ctx;
  const fontSize = ctx.fontSize ?? LABEL_FONT;
  const fixed = ctx.obstacles ?? [];
  const markers = poles.map((p) => ({ x1: p.x - POLE_HALF, y1: p.y - POLE_HALF, x2: p.x + POLE_HALF, y2: p.y + POLE_HALF }));
  const placed = [];
  const out = [];
  for (const p of poles) {
    const w = estimateWidth(p.text, fontSize);
    let best = null;
    let bestScore = Infinity;
    for (const c of candidates(p.x, p.y, w)) {
      const box = textBox(c.ax, c.by, w, c.anchor, fontSize);
      let score = outside(box, cx, cy, R) * 1000;
      for (const o of [...placed, ...fixed, ...markers]) score += overlapArea(box, o);
      if (score < bestScore) {
        bestScore = score;
        best = { c, box };
        if (score === 0) break;
      }
    }
    if (!best) throw new Error('no label candidate');
    placed.push(best.box);
    out.push({ id: p.id, x: best.c.ax, y: best.c.by, anchor: best.c.anchor, side: best.c.side, box: best.box, ok: bestScore === 0 });
  }
  return out;
}
