// U5 (SPEC_ETAPPE2A chapter 10): scale and conversion of the cross-section graphic: X and Y with the same scale,
// conversion there and back exact. Plus axes and grid (adapted from GroundSlide).

import test from 'node:test';
import assert from 'node:assert/strict';
import { worldToScreen, screenToWorld, boundsOf, fitView, zoomAt, panBy, resizeView } from '../../app/lib/view.js';
import { tickStep, ticksInRange, viewTicks, decimalsFor } from '../../app/lib/axes.js';
import { GRID_CHOICES, gridStep, gridLines, lineStride } from '../../app/lib/grid-step.js';

test('U5 X and Y have the same scale: one metre is the same number of pixels in both directions', () => {
  const view = { scale: 37.5, x0: -12, y0: 8 };
  const [ax, ay] = worldToScreen(view, 1, 1);
  const [bx, by] = worldToScreen(view, 2, 2);
  assert.equal(bx - ax, 37.5);
  assert.equal(ay - by, 37.5); // Y grows upwards, screen y downwards
  const [px, py] = worldToScreen(view, view.x0, view.y0);
  assert.deepEqual([px, py], [0, 0]); // (x0, y0) is the top left pixel
});

test('U5 conversion there and back is exact', () => {
  const views = [{ scale: 1, x0: 0, y0: 0 }, { scale: 37.5, x0: -12, y0: 8 }, { scale: 0.125, x0: 1000, y0: -250 }, { scale: 64, x0: 0.5, y0: 0.25 }];
  for (const view of views) {
    for (const [x, y] of [[0, 0], [3, 4], [-7.5, 2.25], [1000, -250], [0.5, 0.25]]) {
      const [sx, sy] = worldToScreen(view, x, y);
      const [bx, by] = screenToWorld(view, sx, sy);
      assert.ok(Math.abs(bx - x) <= 1e-12 * Math.max(1, Math.abs(x)), `${view.scale}: ${bx} vs ${x}`);
      assert.ok(Math.abs(by - y) <= 1e-12 * Math.max(1, Math.abs(y)), `${view.scale}: ${by} vs ${y}`);
    }
    for (const [sx, sy] of [[0, 0], [100, 50], [321.5, 77.25]]) {
      const [x, y] = screenToWorld(view, sx, sy);
      const [bx, by] = worldToScreen(view, x, y);
      assert.ok(Math.abs(bx - sx) <= 1e-9 && Math.abs(by - sy) <= 1e-9);
    }
  }
});

test('U5 fit: one scale for X and Y, the box is complete and centred', () => {
  const bounds = { xMin: -5, xMax: 5, yMin: 0, yMax: 9 };
  const size = { width: 800, height: 600 };
  const view = fitView(bounds, size, 24);
  // Y limits the scale: (600 - 48) / 9
  assert.ok(Math.abs(view.scale - 552 / 9) < 1e-12);
  const [sx0, sy0] = worldToScreen(view, bounds.xMin, bounds.yMax);
  const [sx1, sy1] = worldToScreen(view, bounds.xMax, bounds.yMin);
  assert.ok(sx0 >= 24 && sx1 <= 800 - 24 && sy0 >= 24 - 1e-9 && sy1 <= 600 - 24 + 1e-9);
  assert.ok(Math.abs((sx0 + sx1) / 2 - 400) < 1e-9 && Math.abs((sy0 + sy1) / 2 - 300) < 1e-9);
  // a point and a line are fitted by their other extent
  assert.ok(fitView({ xMin: 1, xMax: 1, yMin: 2, yMax: 2 }, size).scale > 0);
  assert.ok(Math.abs(fitView({ xMin: 0, xMax: 10, yMin: 3, yMax: 3 }, size, 0).scale - 80) < 1e-12);
});

test('U5 bounds ignore points that are not finite', () => {
  assert.deepEqual(boundsOf([[1, 2], [3, NaN], [-1, 5], [null, 1], 'x', [Infinity, 0]]), { xMin: -1, xMax: 1, yMin: 2, yMax: 5 });
  assert.equal(boundsOf([]), null);
  assert.equal(boundsOf([[NaN, NaN]]), null);
});

test('U5 zoom keeps the point under the mouse, pan moves the drawing with the mouse', () => {
  const view = { scale: 20, x0: -10, y0: 10 };
  const z = zoomAt(view, 130, 70, 1.4);
  const before = screenToWorld(view, 130, 70);
  const after = screenToWorld(z, 130, 70);
  assert.ok(Math.abs(before[0] - after[0]) < 1e-12 && Math.abs(before[1] - after[1]) < 1e-12);
  assert.ok(Math.abs(z.scale - 28) < 1e-12);
  const p = panBy(view, 15, -5);
  // a world point moves by (15, -5) pixels on the screen
  const [sx0, sy0] = worldToScreen(view, 2, 3);
  const [sx1, sy1] = worldToScreen(p, 2, 3);
  assert.ok(Math.abs(sx1 - sx0 - 15) < 1e-12 && Math.abs(sy1 - sy0 + 5) < 1e-12);
});

test('U5 resize keeps scale and centre; a hidden area changes nothing', () => {
  const view = { scale: 12, x0: -3, y0: 7 };
  const oldSize = { width: 600, height: 400 };
  const newSize = { width: 900, height: 500 };
  const r = resizeView(view, oldSize, newSize);
  assert.equal(r.scale, 12);
  const c0 = screenToWorld(view, 300, 200);
  const c1 = screenToWorld(r, 450, 250);
  assert.ok(Math.abs(c0[0] - c1[0]) < 1e-12 && Math.abs(c0[1] - c1[1]) < 1e-12);
  assert.equal(resizeView(view, oldSize, { width: 0, height: 0 }), view);
  assert.equal(resizeView(view, { width: 0, height: 0 }, newSize), view);
  assert.equal(resizeView(view, oldSize, { ...oldSize }), view);
});

test('axes: step 1, 2 or 5 times a power of ten, 60 to 150 px apart', () => {
  for (const scale of [0.01, 0.37, 1, 4.2, 20, 55, 130, 999, 12345]) {
    const step = tickStep(scale);
    const mantissa = step / 10 ** Math.floor(Math.log10(step) + 1e-9);
    assert.ok([1, 2, 5].some((m) => Math.abs(mantissa - m) < 1e-9), `${scale}: step ${step}`);
    assert.ok(step * scale >= 60 - 1e-9 && step * scale <= 150 + 1e-9, `${scale}: ${step * scale} px`);
  }
  assert.equal(tickStep(NaN), 1);
  assert.equal(decimalsFor(0.5), 1);
  assert.equal(decimalsFor(5), 0);
});

test('axes: marks at exact multiples, no minus zero, labels with the needed decimals', () => {
  const t = ticksInRange(-0.3, 0.3, 0.1);
  assert.deepEqual(t.map((x) => x.value), [-0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3]);
  assert.deepEqual(t.map((x) => x.label), ['-0.3', '-0.2', '-0.1', '0.0', '0.1', '0.2', '0.3']);
  assert.deepEqual(ticksInRange(5, 1, 1), []);
  const v = viewTicks({ scale: 20, x0: -10, y0: 10 }, { width: 400, height: 300 });
  assert.equal(v.step, 5);
  assert.ok(v.x.length > 0 && v.y.length > 0);
  for (const m of v.x) assert.ok(m.px >= 0 && m.px <= 400);
  for (const m of v.y) assert.ok(m.px >= 0 && m.px <= 300);
});

test('grid: choices, step and thinning', () => {
  assert.deepEqual(GRID_CHOICES, ['auto', 0.1, 0.2, 0.5, 1, 2, 5, 10]);
  assert.equal(gridStep(0.5, 100), 0.5);
  assert.equal(gridStep('auto', 20), tickStep(20));
  assert.equal(gridStep('x', 20), tickStep(20));
  assert.equal(lineStride(0.1, 10), 10); // 1 px per line: every 10th (8 px)
  assert.equal(lineStride(1, 100), 1);
  const g = gridLines({ scale: 20, x0: -10, y0: 10 }, { width: 400, height: 300 }, 1);
  assert.equal(g.step, 1);
  assert.ok(g.x.length >= 19 && g.y.length >= 14);
});
