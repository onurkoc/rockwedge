// Placement of the wedge labels without overlap (SPEC_ETAPPE2A 6.1). No DOM access.
//
// Every label has an anchor (the apex on the screen) and a size. Candidate places lie around the anchor at growing
// distance; the first place without overlap that lies inside the area is taken. If none exists, the place with the least
// overlap is taken. A label that is not next to its anchor gets a leader line.
//
// Option clamp (the page graphic of the result document, SPEC_ETAPPE2C 15 point 1): the label lies completely inside the area, also when
// its anchor does not (the section is cut at the top and bottom, or the view is zoomed): the anchor is taken to the nearest point of the
// area and every place is moved into the area before it is rated. The leader line then points to the real anchor.

const GAP = 8; // px between anchor and label
const PAD = 2; // px free space around a label

/** Rough width of a text in px (system font): used where measuring in the browser is not possible. */
export const estimateTextWidth = (text, fontPx) => Math.ceil(String(text).length * fontPx * 0.58);

function overlapArea(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** Part of the rectangle outside the area (px squared). */
function outside(r, area) {
  const inW = Math.max(0, Math.min(r.x + r.w, area.width) - Math.max(r.x, 0));
  const inH = Math.max(0, Math.min(r.y + r.h, area.height) - Math.max(r.y, 0));
  return r.w * r.h - inW * inH;
}

/** Candidate places (top left corner) around the anchor for a label of size w x h, nearest first. */
function candidates(ax, ay, w, h) {
  const out = [];
  for (let ring = 0; ring < 6; ring++) {
    const d = GAP + ring * (h + GAP);
    out.push(
      { x: ax + d, y: ay - h - d / 2, ring }, // right, above
      { x: ax + d, y: ay + d / 2, ring }, // right, below
      { x: ax - d - w, y: ay - h - d / 2, ring }, // left, above
      { x: ax - d - w, y: ay + d / 2, ring }, // left, below
      { x: ax - w / 2, y: ay - h - d, ring }, // above
      { x: ax - w / 2, y: ay + d, ring }, // below
    );
  }
  return out;
}

const clampTo = (v, lo, hi) => Math.max(lo, Math.min(v, Math.max(lo, hi)));

/**
 * items: [{ id, ax, ay, w, h }] in the order of placement (the first gets the best place);
 * area: { width, height } of the drawing area; obstacles: [{ x, y, w, h }] that must stay free (arrows, scale);
 * options.clamp: every label (with its free space PAD) lies inside the area (see above).
 * Returns [{ id, x, y, w, h, leader }] with the top left corner; leader is null or { x1, y1, x2, y2 } from the anchor to the label.
 */
export function layoutLabels(items, area, obstacles = [], { clamp = false } = {}) {
  const placed = [];
  const out = [];
  for (const item of items) {
    const { ax, ay, w, h } = item;
    const cx = clamp ? clampTo(ax, 0, area.width) : ax;
    const cy = clamp ? clampTo(ay, 0, area.height) : ay;
    const anchorOutside = clamp && (cx !== ax || cy !== ay);
    let best = null;
    for (const c of candidates(cx, cy, w, h)) {
      const moved = clamp && (clampTo(c.x, PAD, area.width - w - PAD) !== c.x || clampTo(c.y, PAD, area.height - h - PAD) !== c.y);
      if (clamp) {
        c.x = clampTo(c.x, PAD, area.width - w - PAD);
        c.y = clampTo(c.y, PAD, area.height - h - PAD);
      }
      const rect = { x: c.x - PAD, y: c.y - PAD, w: w + 2 * PAD, h: h + 2 * PAD };
      const cost = outside(rect, area) * 4 + [...placed, ...obstacles].reduce((s, o) => s + overlapArea(rect, o), 0) + c.ring * 0.001;
      if (best === null || cost < best.cost) best = { cost, x: c.x, y: c.y, ring: c.ring, moved };
      if (cost < 0.5) break; // free place found
    }
    placed.push({ x: best.x - PAD, y: best.y - PAD, w: w + 2 * PAD, h: h + 2 * PAD });
    // leader line when the label is not directly at its anchor
    let leader = null;
    if (best.ring > 0 || best.moved || anchorOutside) {
      const lx = Math.max(best.x, Math.min(ax, best.x + w));
      const ly = Math.max(best.y, Math.min(ay, best.y + h));
      leader = { x1: ax, y1: ay, x2: lx, y2: ly };
    }
    out.push({ id: item.id, x: best.x, y: best.y, w, h, leader });
  }
  return out;
}

/** Do two placed labels overlap? (for tests) */
export function labelsOverlap(a, b) {
  return overlapArea(a, b) > 0;
}
