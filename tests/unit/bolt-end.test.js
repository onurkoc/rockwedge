// Dragging the end of a bolt in 2D (SPEC_ETAPPE2B 12.5): handles, direction as a vector, length, snap, plane of the section.

import test from 'node:test';
import assert from 'node:assert/strict';
import { allHandles, boltEndHandles, boltEndValues, dragValues, setHandleValues, pickHandle } from '../../app/lib/section-edit.js';
import { buildDrawing } from '../../app/lib/section-draw.js';
import { createEditSession } from '../../app/lib/edit-session.js';
import { analyze } from '../../core/index.js';
import { loadBenchmark } from './helpers.js';

const close = (a, b, tol = 1e-12) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b} (tol ${tol})`);

function modelWithBolt() {
  const m = loadBenchmark('S1');
  delete m.expected;
  return m;
}

test('the end of every drawn bolt is a handle after the corners and the collars', () => {
  const m = modelWithBolt();
  const drawing = buildDrawing(m, { result: analyze(m) });
  const handles = allHandles(m.section, drawing.bolts);
  const ends = handles.filter((h) => h.type === 'boltEnd');
  assert.equal(ends.length, 1);
  assert.equal(handles[handles.length - 1].type, 'boltEnd');
  const [b] = drawing.bolts;
  assert.deepEqual([ends[0].x, ends[0].y], b.to);
  assert.deepEqual(ends[0].from, b.from);
  assert.equal(ends[0].index, 0);
  // collar 0,3 normal 5 m: the end is at (0, 8)
  close(ends[0].x, 0);
  close(ends[0].y, 8);
});

test('pickHandle finds the end of a bolt within the catch radius', () => {
  const m = modelWithBolt();
  const drawing = buildDrawing(m, { result: analyze(m) });
  const handles = allHandles(m.section, drawing.bolts);
  const toScreen = (p) => [p[0] * 50, -p[1] * 50];
  assert.equal(pickHandle(handles, 0 + 3, -8 * 50 + 2, toScreen)?.id, 'boltEnd:0');
  assert.equal(pickHandle(handles, 60, 60, toScreen), null);
});

test('boltEndValues: direction is the unit vector from the collar to the end, length the distance', () => {
  const v = boltEndValues([1, 2], [4, 6]);
  assert.deepEqual(v.direction, [0.6, 0.8]);
  close(v.length, 5);
  assert.deepEqual([v.x, v.y], [4, 6]);
  assert.equal(boltEndValues([1, 2], [1, 2]), null);
  assert.equal(boltEndValues([1, 2], [1 + 1e-12, 2]), null);
});

test('dragValues for a bolt end: end snapped to the grid like corners, collar stays', () => {
  const m = modelWithBolt();
  const drawing = buildDrawing(m, { result: analyze(m) });
  const handle = allHandles(m.section, drawing.bolts).find((h) => h.type === 'boltEnd');
  const v = dragValues(handle, [1.13, 7.46], 0.5, drawing.polygon);
  assert.deepEqual([v.x, v.y], [1, 7.5]);
  close(v.length, Math.hypot(1, 4.5));
  close(v.direction[0], 1 / Math.hypot(1, 4.5));
  close(v.direction[1], 4.5 / Math.hypot(1, 4.5));
  // without snap
  const w = dragValues(handle, [1.13, 7.46], null, drawing.polygon);
  assert.deepEqual([w.x, w.y], [1.13, 7.46]);
  // on the collar: no value
  assert.equal(dragValues(handle, [0, 3], null, drawing.polygon), null);
});

test('setHandleValues for a bolt end: direction "normal" becomes the vector, length changes, collar and the rest stay', () => {
  const m = modelWithBolt();
  const drawing = buildDrawing(m, { result: analyze(m) });
  const handle = allHandles(m.section, drawing.bolts).find((h) => h.type === 'boltEnd');
  const before = JSON.parse(JSON.stringify(m.supports.bolts[0]));
  assert.equal(before.direction, 'normal');
  const values = dragValues(handle, [1, 6], 0.5, drawing.polygon);
  assert.equal(setHandleValues(m, handle, values), true);
  const b = m.supports.bolts[0];
  assert.ok(Array.isArray(b.direction) && b.direction.length === 2);
  close(b.length, Math.hypot(1, 3));
  close(b.direction[0], 1 / Math.hypot(1, 3));
  close(b.direction[1], 3 / Math.hypot(1, 3));
  assert.deepEqual(b.collar, before.collar);
  assert.equal(b.capacity, before.capacity);
  assert.equal(b.id, before.id);
  // the bolt stays in the plane of the section: two components only
  assert.equal(b.direction.length, 2);
  // place missing: false
  assert.equal(setHandleValues({ supports: {} }, handle, values), false);
});

test('the dragged bolt is analysed: direction pointing out of the rock gives E_BOLT_INVALID, into the rock gives a result', () => {
  const m = modelWithBolt();
  const drawing = buildDrawing(m, { result: analyze(m) });
  const handle = allHandles(m.section, drawing.bolts).find((h) => h.type === 'boltEnd');
  setHandleValues(m, handle, dragValues(handle, [2, 6], null, drawing.polygon));
  const r = analyze(m);
  assert.equal(r.valid, true); // from the roof (y = 3) up and to the right: into the rock
  setHandleValues(m, handle, dragValues(handle, [2, 1], null, drawing.polygon)); // down into the opening
  const bad = analyze(m);
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.some((e) => e.code === 'E_BOLT_INVALID'), JSON.stringify(bad.errors));
});

test('a drag is one step of the history (begin, many moves, end)', () => {
  const m = modelWithBolt();
  const drawing = buildDrawing(m, { result: analyze(m) });
  const handle = allHandles(m.section, drawing.bolts).find((h) => h.type === 'boltEnd');
  const session = createEditSession();
  session.begin(m);
  for (const p of [[0.5, 7], [1, 7], [1.5, 6.5], [2, 6]]) setHandleValues(m, handle, dragValues(handle, p, 0.5, drawing.polygon));
  assert.equal(session.end(m), true);
  assert.equal(session.undoSteps, 1);
  const back = session.step('undo', m);
  assert.equal(back.supports.bolts[0].direction, 'normal');
  close(back.supports.bolts[0].length, 5);
});

test('boltEndHandles: no bolts, no handles', () => {
  assert.deepEqual(boltEndHandles([]), []);
  assert.deepEqual(boltEndHandles(undefined), []);
});
