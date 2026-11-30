// Adapted from GroundSlide app/lib/grid-step.js (SPEC_ETAPPE2A 6.1, 6.2: X and Y; snapStepFor and snapValue added in order 7 from the same file).
// Grid width of the cross-section graphic: the choice "Auto" or a fixed width and the grid lines that are drawn. No DOM access.
//
// "Auto": the width is the division of the axes (axes.js tickStep) and follows the zoom. Fixed: 0.1 ... 10 m. For a fixed
// width the lines are drawn at that width; if they would lie closer than MIN_LINE_PX only every 2nd, 5th, 10th, ... line is
// drawn.

import { tickStep, ticksInRange } from './axes.js';

/** The choices of the tool bar: "auto" and the fixed widths in metres. */
export const GRID_CHOICES = ['auto', 0.1, 0.2, 0.5, 1, 2, 5, 10];

/** Fixed lines closer than this many pixels are thinned out. */
export const MIN_LINE_PX = 8;

/** Is `choice` one of GRID_CHOICES? */
export const isGridChoice = (choice) => GRID_CHOICES.includes(choice);

/** Width in metres for the lines: the fixed width, or for "auto" the step of the axes at this scale (pixels per metre). */
export function gridStep(choice, scale) {
  return typeof choice === 'number' && GRID_CHOICES.includes(choice) ? choice : tickStep(scale);
}

/**
 * Step for snapping while dragging or inserting (SPEC_ETAPPE2A 6.2, 6.4 "Fang"): the switch "Snap" decides, not the switch "Grid"
 * (which only shows the lines). On: the grid width (gridStep, for "auto" the division of the axes at the current zoom, the same as
 * with visible lines). Off: null, the point moves freely.
 */
export const snapStepFor = (snapOn, choice, scale) => (snapOn ? gridStep(choice, scale) : null);

/**
 * Nearest multiple of `step` to `value`, without the noise of floating point arithmetic: 0.1 * 3 is 0.30000000000000004
 * in a computer, the result here is 0.3 (the multiple is rounded to 12 significant digits, as the marks of the axes
 * are). A negative multiple that rounds to zero is 0, not -0. Not a finite number or a step <= 0: the value unchanged.
 */
export function snapValue(value, step) {
  if (!Number.isFinite(value) || !(step > 0) || !Number.isFinite(step)) return value;
  const multiple = Number((Math.round(value / step) * step).toPrecision(12));
  return multiple === 0 ? 0 : multiple;
}

/** The thinning factors 1, 2, 5, 10, 20, 50, ... */
function strides() {
  const out = [];
  for (let e = 0; e <= 12; e++) for (const base of [1, 2, 5]) out.push(base * 10 ** e);
  return out;
}

/** Draw every `stride`-th line of a fixed grid: the smallest of 1, 2, 5, 10, ... for which the lines are at least `minPx` apart. */
export function lineStride(step, scale, minPx = MIN_LINE_PX) {
  if (!(step > 0) || !(scale > 0)) return 1;
  for (const k of strides()) if (step * k * scale >= minPx) return k;
  return 1;
}

/**
 * Grid lines for the view { scale, x0, y0 } in an area { width, height } pixels: positions in pixels of the vertical lines
 * (x) and the horizontal lines (y), the step and the thinning factor.
 * "auto": lines at the step of the axes (stride 1). Fixed: lines at the chosen width, thinned out when closer than MIN_LINE_PX.
 */
export function gridLines(view, size, choice) {
  const step = gridStep(choice, view.scale);
  const stride = typeof choice === 'number' && GRID_CHOICES.includes(choice) ? lineStride(step, view.scale) : 1;
  const drawn = Number((step * stride).toPrecision(12));
  const xMax = view.x0 + size.width / view.scale;
  const yMin = view.y0 - size.height / view.scale;
  const x = ticksInRange(view.x0, xMax, drawn).map((t) => (t.value - view.x0) * view.scale);
  const y = ticksInRange(yMin, view.y0, drawn).map((t) => (view.y0 - t.value) * view.scale);
  return { step, stride, x, y };
}
