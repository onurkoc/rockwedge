// Editing the cross-section with the mouse (SPEC_ETAPPE2A 6.4): U7 (insert a corner into an arc), U8 (insert into a line, delete,
// limit of two corners), U9 (point on the outline), handles, snapping, bolts on the outline.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cornerHandles, boltHandles, pickHandle, dragValues, setHandleValues, editFields, deleteCorner, canDeleteCorner, sectionEdges,
  hitEdge, insertionCorner, insertCornerOnEdge, pointOnOutline, outlineCatch, addBoltAt, deleteBoltAt, footOnSegment, CATCH_PX,
} from '../../app/lib/section-edit.js';
import { snapValue, snapStepFor, gridStep } from '../../app/lib/grid-step.js';
import { boltSegments, buildDrawing } from '../../app/lib/section-draw.js';
import { calculate } from '../../app/lib/calc.js';
import { createNewModel } from '../../app/lib/model-io.js';
import { analyze } from '../../core/index.js';
import { validModel } from './helpers.js';

const DEG = Math.PI / 180;
const clone = (v) => JSON.parse(JSON.stringify(v));
const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b} (tol ${tol})`);
const relClose = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol * Math.abs(b), `${a} vs ${b} (relative ${Math.abs(a - b) / Math.abs(b)})`);
const withSection = (section) => validModel({ section });
const areaOf = (section) => {
  const r = analyze(withSection(section));
  assert.equal(r.valid, true, JSON.stringify(r.errors));
  return r.section.area;
};

// quarter, half and three-quarter arcs, counter-clockwise (positive bulge) and clockwise (negative bulge); the arc is on the corner `arcRow`
const b90 = Math.tan(90 * DEG / 4);
const b180 = 1;
const b270 = Math.tan(270 * DEG / 4);
const ARCS = [
  { name: 'quarter ccw', section: [[-5, 0], [5, 0, b90], [0, 5]], row: 1, theta: 90, centre: [0, 0], r: 5 },
  { name: 'quarter cw', section: [[-5, 0], [0, 5, -b90], [5, 0]], row: 1, theta: -90, centre: [0, 0], r: 5 },
  { name: 'half ccw', section: [[-5, 0], [5, 0], [5, 4, b180], [-5, 4]], row: 2, theta: 180, centre: [0, 4], r: 5 },
  { name: 'half cw', section: [[-5, 0], [-5, 4, -b180], [5, 4], [5, 0]], row: 1, theta: -180, centre: [0, 4], r: 5 },
  { name: 'three-quarter ccw', section: [[5, 0, b270], [0, 5]], row: 0, theta: 270, centre: [5, 5], r: 5 },
  { name: 'three-quarter cw', section: [[0, 5, -b270], [5, 0]], row: 0, theta: -270, centre: [5, 5], r: 5 },
];

test('U7 insert a corner into an arc (SPEC_ETAPPE2A 15): polygon of the core corner by corner, volume per wedge, new corner on the circle, k * c', () => {
  let wedgesCompared = 0;
  for (const arc of ARCS) {
    for (const arcMaxAngle of [1, 7]) {
      const base = clone(withSection(arc.section));
      base.analysis = { mode: 'characteristic', arcMaxAngle };
      const before = analyze(base);
      assert.equal(before.valid, true, arc.name);
      const D = before.section.diameter;
      const edge0 = sectionEdges(base.section).find((e) => e.index === arc.row);
      const thetaAbs = Math.abs(edge0.arc.theta);
      const n = Math.ceil(thetaAbs / DEG / arcMaxAngle - 1e-9);
      const c = edge0.arc.theta / n;
      // clicks at arbitrary angles of the arc (not on chord corners), also beside the arc
      for (const fraction of [0.04, 0.21, 0.5, 0.83, 0.97]) {
        const model = clone(base);
        const phi = Math.atan2(edge0.from[1] - arc.centre[1], edge0.from[0] - arc.centre[0]) + fraction * edge0.arc.theta;
        const click = [arc.centre[0] + (arc.r + 0.1) * Math.cos(phi), arc.centre[1] + (arc.r + 0.1) * Math.sin(phi)];
        const done = insertCornerOnEdge(model, arc.row, click, null);
        const label = `${arc.name} arcMaxAngle ${arcMaxAngle} fraction ${fraction}`;
        assert.ok(done, label);
        assert.equal(model.section.length, base.section.length + 1);
        // on the circle to 1e-9 r
        const r = Math.hypot(done.point[0] - arc.centre[0], done.point[1] - arc.centre[1]);
        assert.ok(Math.abs(r - arc.r) <= 1e-9 * arc.r, `${label}: r = ${r}`);
        // the angle from P is a multiple k c, 1 <= k <= n - 1; the bulges by the rule
        const theta1 = 4 * Math.atan(model.section[arc.row][2]);
        const k = Math.round(theta1 / c);
        assert.ok(k >= 1 && k <= n - 1, `${label}: k = ${k} of ${n}`);
        close(theta1, k * c, 1e-12);
        close(4 * Math.atan(model.section[arc.row + 1][2]), edge0.arc.theta - k * c, 1e-12);
        // the core: the same polygon corner by corner (1e-9 D), the same volume of every wedge (1e-9 relative)
        const after = analyze(model);
        assert.equal(after.valid, true, label);
        assert.equal(after.section.polygon.length, before.section.polygon.length, label);
        before.section.polygon.forEach((p, i) => {
          assert.ok(Math.hypot(p[0] - after.section.polygon[i][0], p[1] - after.section.polygon[i][1]) <= 1e-9 * D, `${label}: corner ${i}`);
        });
        relClose(after.section.area, before.section.area);
        before.pyramids.forEach((p, i) => {
          assert.equal(after.pyramids[i].status, p.status, label);
          if (p.status !== 'wedge') return;
          relClose(after.pyramids[i].volume, p.volume);
          wedgesCompared += 1;
        });
      }
    }
  }
  assert.ok(wedgesCompared > 0, 'wedges were compared');
});

test('U7 insertion rules: k is rounded to the nearest multiple of c and kept in 1 .. n - 1; one chord (n = 1): no corner; arcMaxAngle missing: 1', () => {
  const half = { arc: { center: [0, 0], radius: 5, theta: Math.PI }, from: [5, 0], to: [-5, 0] };
  // arcMaxAngle 60: n = 3, c = 60 degrees; a click at 100 degrees (theta1) rounds to k = 2 (120), at 20 degrees to k = 1 (60)
  const at = (deg) => [10 * Math.cos(deg * DEG), 10 * Math.sin(deg * DEG)];
  close(4 * Math.atan(insertionCorner(half, at(100), null, 60).bulgeP), 120 * DEG, 1e-12);
  close(4 * Math.atan(insertionCorner(half, at(20), null, 60).bulgeP), 60 * DEG, 1e-12);
  // at the ends and beyond the span: k = 1 and k = n - 1
  close(4 * Math.atan(insertionCorner(half, at(0), null, 60).bulgeP), 60 * DEG, 1e-12);
  close(4 * Math.atan(insertionCorner(half, at(180), null, 60).bulgeP), 120 * DEG, 1e-12);
  // arcMaxAngle 180: n = 1, an arc of one chord: no corner
  assert.equal(insertionCorner(half, at(90), null, 180), null);
  assert.equal(insertionCorner(half, at(90), null, 400), null);
  // missing or unusable arcMaxAngle: 1 degree (n = 180)
  for (const bad of [undefined, null, 0, -3, NaN]) close(4 * Math.atan(insertionCorner(half, at(90.2), null, bad).bulgeP), 90 * DEG, 1e-12);
  // the model decides: arcMaxAngle 180 in the model, no insertion
  const model = clone(withSection(ARCS[2].section));
  model.analysis = { mode: 'characteristic', arcMaxAngle: 180 };
  assert.equal(insertCornerOnEdge(model, 2, [0, 20], null), null);
  assert.equal(model.section.length, 4);
  // no analysis in the model: default 1
  delete model.analysis;
  const done = insertCornerOnEdge(model, 2, [0, 20], null);
  close(done.point[0], 0, 1e-9);
  close(done.point[1], 9, 1e-9);
});

test('U7 insertion in an arc is not snapped to the grid', () => {
  const model = clone(withSection(ARCS[2].section));
  const edge = sectionEdges(model.section).find((e) => e.index === 2);
  const c = insertionCorner(edge, [3, 8], 0.5);
  const r = Math.hypot(c.point[0], c.point[1] - 4);
  close(r, 5, 1e-9);
});

test('U8 insert a corner into a line: same area, the corner is the foot of the click', () => {
  const section = [[-5, 0], [5, 0], [5, 4, 1], [-5, 4]];
  const before = areaOf(section);
  const model = clone(withSection(section));
  const done = insertCornerOnEdge(model, 3, [-5.3, 1.7], null); // left wall, last edge (row 3 to row 0)
  assert.equal(done.index, 4);
  assert.deepEqual(model.section[4], [-5, 1.7]);
  assert.equal(model.section.length, 5);
  assert.equal(model.section[3].length, 3 - 1); // the bulge of the previous corner (none) is untouched
  relClose(areaOf(model.section), before);
  // the inserted corner has no bulge: a straight edge
  assert.equal(model.section[4].length, 2);
});

test('U8 insert into a line with snapping: only when the snapped point stays on the segment', () => {
  const section = [[-5, 0], [5, 0], [5, 4, 1], [-5, 4]];
  // horizontal floor y = 0: the snapped point (1.5, 0) is on the segment
  let model = clone(withSection(section));
  insertCornerOnEdge(model, 0, [1.3, 0.2], 0.5);
  assert.deepEqual(model.section[1], [1.5, 0]);
  // a snapped point beside the segment is not used: the foot stays
  const diagonal = [[0, 0], [3, 1], [0, 4]];
  model = clone(withSection(diagonal));
  const done = insertCornerOnEdge(model, 0, [1.0, 0.4], 0.5); // foot about (1.08, 0.36), snapped (1, 0.5) is beside the segment
  const foot = footOnSegment([0, 0], [3, 1], [1.0, 0.4]).foot;
  assert.deepEqual(done.point, foot);
  // a snapped point that lands on the segment is used: (1.5, 0.5) lies on the line (0,0)-(3,1)
  assert.deepEqual(insertCornerOnEdge(clone(withSection(diagonal)), 0, [1.4, 0.5], 0.5).point, [1.5, 0.5]);
  const edge = { from: [0, 0], to: [4, 2], arc: null };
  assert.deepEqual(insertionCorner(edge, [1.9, 1.1], 0.5).point, [2, 1]);
});

test('U8 no corner at an end of the edge', () => {
  const edge = { from: [0, 0], to: [4, 0], arc: null };
  assert.equal(insertionCorner(edge, [-1, 0], null), null);
  assert.equal(insertionCorner(edge, [4.5, 0], null), null);
  assert.ok(insertionCorner(edge, [2, 0], null));
});

test('U8 delete a corner: the bulge of the previous corner stays; not below two corners', () => {
  const model = clone(withSection([[-5, 0], [5, 0], [5, 4, 1], [-5, 4]]));
  assert.equal(canDeleteCorner(model), true);
  assert.equal(deleteCorner(model, 3), true); // [-5,4] is gone, the bulge of [5,4] stays and now runs to [-5,0]
  assert.deepEqual(model.section, [[-5, 0], [5, 0], [5, 4, 1]]);
  assert.equal(deleteCorner(model, 1), true);
  assert.deepEqual(model.section, [[-5, 0], [5, 4, 1]]);
  assert.equal(canDeleteCorner(model), false);
  assert.equal(deleteCorner(model, 0), false); // two corners remain
  assert.deepEqual(model.section, [[-5, 0], [5, 4, 1]]);
  assert.equal(deleteCorner(model, 7), false);
});

test('U8 delete a corner of the template: three corners left, the model is still checked by the core', () => {
  const model = createNewModel('de');
  deleteCorner(model, 0);
  assert.equal(model.section.length, 3);
  assert.equal(calculate(model).kind === 'computed' || calculate(model).kind === 'invalid', true);
});

test('U9 point on the outline: the foot on the nearest edge, corners exactly', () => {
  const result = analyze(validModel({ section: [[-5, 0], [5, 0], [5, 4, 1], [-5, 4]] }));
  const polygon = result.section.polygon;
  // below the floor: foot at the same X on the floor
  let near = pointOnOutline(polygon, [1.3, -2]);
  assert.deepEqual(near.point, [1.3, 0]);
  close(near.dist, 2);
  // far to the right beyond the corner (5, 0): exactly the corner
  near = pointOnOutline(polygon, [8, -3]);
  assert.deepEqual(near.point, [5, 0]);
  // exactly the corner at the end of the right wall (= start of the arc) and at the lower left
  near = pointOnOutline(polygon, [7, 4]);
  assert.deepEqual(near.point, [5, 4]);
  near = pointOnOutline(polygon, [-9, -3]);
  assert.deepEqual(near.point, [-5, 0]);
  // inside the opening: the nearest of all edges (the right wall)
  near = pointOnOutline(polygon, [4.2, 2]);
  assert.deepEqual(near.point, [5, 2]);
  // on the arc: the point lies on the chord, nearer than any other point of the polygon (brute force along the edges)
  const p = [2.5, 8.9];
  near = pointOnOutline(polygon, p);
  let min = Infinity;
  for (let k = 0; k < polygon.length; k++) {
    const a = polygon[k];
    const b = polygon[(k + 1) % polygon.length];
    for (let i = 0; i <= 2000; i++) {
      const t = i / 2000;
      min = Math.min(min, Math.hypot(p[0] - (a[0] + t * (b[0] - a[0])), p[1] - (a[1] + t * (b[1] - a[1]))));
    }
  }
  assert.ok(near.dist <= min + 1e-12, `${near.dist} vs ${min}`);
  assert.ok(near.dist >= min - 1e-3);
  // the point is on the polygon edge `edge`
  const a = polygon[near.edge];
  const b = polygon[(near.edge + 1) % polygon.length];
  const f = footOnSegment(a, b, near.point);
  close(f.dist, 0, 1e-12);
  assert.equal(pointOnOutline([[0, 0]], [1, 1]), null);
});

test('U9 outline catch: within 8 px of the outline (scale = pixels per metre)', () => {
  const polygon = analyze(validModel({ section: [[-5, 0], [5, 0], [5, 4], [-5, 4]] })).section.polygon;
  assert.ok(outlineCatch(polygon, [1, -0.07], 100)); // 7 px
  assert.equal(outlineCatch(polygon, [1, -0.09], 100), null); // 9 px
  assert.ok(outlineCatch(polygon, [1, -0.3], 20)); // 6 px at a smaller scale
  assert.equal(outlineCatch(polygon, [1, -0.5], 20), null); // 10 px
});

test('snapping: the step of the grid, noise of floating point removed', () => {
  assert.equal(snapValue(0.1 * 3 + 0.0004, 0.1), 0.3);
  assert.equal(snapValue(-0.02, 0.1), 0);
  assert.ok(Object.is(snapValue(-0.02, 0.1), 0));
  assert.equal(snapValue(1.26, 0.5), 1.5);
  assert.equal(snapValue(7, NaN), 7);
  assert.equal(snapValue(7, 0), 7);
  assert.equal(snapStepFor(false, 'auto', 40), null);
  assert.equal(snapStepFor(true, 0.5, 40), 0.5);
  assert.equal(snapStepFor(true, 'auto', 40), gridStep('auto', 40)); // also with a hidden grid: the switch "Snap" decides
});

test('corner handles and a drag: X and Y snapped, the bulge stays; unreadable corners have no handle', () => {
  const model = clone(withSection([[-5, 0], [5, 0], [5, 4, 1], [-5, 4]]));
  model.section.push([null, 3]);
  const handles = cornerHandles(model.section);
  assert.deepEqual(handles.map((h) => h.id), ['corner:0', 'corner:1', 'corner:2', 'corner:3']);
  const handle = handles[2];
  assert.deepEqual(dragValues(handle, [6.26, 4.12], 0.5, null), { x: 6.5, y: 4 });
  assert.deepEqual(dragValues(handle, [6.26, 4.12], null, null), { x: 6.26, y: 4.12 });
  assert.equal(setHandleValues(model, handle, { x: 6, y: 4 }), true);
  assert.deepEqual(model.section[2], [6, 4, 1]);
  assert.equal(setHandleValues(model, { type: 'corner', index: 99 }, { x: 1, y: 1 }), false);
  // fields of the input field: X, Y, bulge (empty bulge: no third value)
  assert.deepEqual(editFields(model, handle), [{ key: 'x', value: 6 }, { key: 'y', value: 4 }, { key: 'b', value: 1, optional: true }]);
  assert.equal(editFields(model, handles[0])[2].value, null);
  setHandleValues(model, handle, { x: 6, y: 4, b: null });
  assert.deepEqual(model.section[2], [6, 4]);
  setHandleValues(model, handle, { b: 0.5 });
  assert.deepEqual(model.section[2], [6, 4, 0.5]);
});

test('catching a handle: within 8 px, the nearest; a bolt wins a tie; bolts can be excluded', () => {
  const toScreen = ([x, y]) => [x * 10, -y * 10];
  const corners = cornerHandles([[0, 0], [10, 0], [10, 10]]);
  assert.equal(pickHandle(corners, 7, 0, toScreen)?.id, 'corner:0');
  assert.equal(pickHandle(corners, 9, 0, toScreen), null);
  assert.equal(pickHandle(corners, 103, -4, toScreen)?.id, 'corner:1');
  assert.equal(CATCH_PX, 8);
  const bolts = boltHandles([{ id: 'B1', index: 0, from: [0, 0] }]);
  const all = [...corners, ...bolts];
  assert.equal(pickHandle(all, 0, 0, toScreen)?.id, 'bolt:0'); // the bolt is on top of the corner
  assert.equal(pickHandle(all, 0, 0, toScreen, CATCH_PX, (h) => h.type !== 'bolt')?.id, 'corner:0');
});

test('catching an edge: straight and arc, within 6 px; the earlier of equal distances', () => {
  const edges = sectionEdges([[-5, 0], [5, 0], [5, 4, 1], [-5, 4]]);
  assert.equal(edges.length, 4);
  assert.ok(edges[2].arc && !edges[0].arc);
  close(edges[2].arc.radius, 5);
  assert.equal(hitEdge(edges, [0, 0.05], 100)?.edge.index, 0); // 5 px from the floor
  assert.equal(hitEdge(edges, [0, 0.07], 100), null); // 7 px
  assert.equal(hitEdge(edges, [0, 9.04], 100)?.edge.index, 2); // arc crown (0, 9)
  assert.equal(hitEdge(edges, [0, 8.9], 100), null);
  // a point in the circle of the arc but beyond its span is near an end only
  assert.equal(hitEdge(edges, [0, -1], 100), null);
});

test('bolts on the outline: collar follows the pointer, direction stays; new bolt with the smallest free id', () => {
  const model = clone(createNewModel('de'));
  const polygon = analyze(model).section.polygon;
  assert.equal(addBoltAt(model, [1.3, 0]), 0);
  assert.deepEqual(model.supports.bolts[0], { id: 'B1', collar: [1.3, 0], direction: 'normal', length: 4, capacity: 100 });
  model.supports.bolts[0].length = 6;
  model.supports.bolts[0].capacity = 250;
  assert.equal(addBoltAt(model, [-1, 0]), 1);
  assert.deepEqual(model.supports.bolts[1], { id: 'B2', collar: [-1, 0], direction: 'normal', length: 6, capacity: 250 });
  deleteBoltAt(model, 0);
  assert.equal(addBoltAt(model, [0, 0]), 1);
  assert.equal(model.supports.bolts[1].id, 'B1'); // smallest free id again
  // drag of the first bolt: the nearest point of the outline, direction stays
  model.supports.bolts[0].direction = [1, 0];
  const handle = { type: 'bolt', index: 0 };
  const v = dragValues(handle, [2.2, -1], 0.5, polygon); // no snapping for bolts
  assert.deepEqual(v, { x: 2.2, y: 0 });
  assert.equal(setHandleValues(model, handle, v), true);
  assert.deepEqual(model.supports.bolts[0].collar, [2.2, 0]);
  assert.deepEqual(model.supports.bolts[0].direction, [1, 0]);
  assert.equal(dragValues(handle, [0, 0], null, null), null);
  assert.equal(setHandleValues(model, { type: 'bolt', index: 9 }, { x: 0, y: 0 }), false);
});

test('bolt handle sits at the drawn collar (on the outline); a bolt that cannot be drawn has no handle', () => {
  const model = clone(createNewModel('de'));
  addBoltAt(model, [1.3, -0.05]); // slightly beside the outline (the core accepts 0.01 D): drawn at the foot on the outline
  const result = analyze(model);
  const drawing = buildDrawing(model, calculate(model));
  const handles = boltHandles(drawing.bolts);
  assert.equal(handles.length, 1);
  assert.deepEqual([handles[0].x, handles[0].y], [1.3, 0]);
  assert.equal(drawing.hasResult, true);
  assert.equal(result.valid, true);
  model.supports.bolts[0].length = null;
  assert.deepEqual(boltHandles(buildDrawing(model, null).bolts), []);
  assert.deepEqual(boltSegments(model.supports.bolts, [], []), []);
});
