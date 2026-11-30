// Tab "Result" (SPEC_ETAPPE2A 8): rows of the table, selection, detail of a wedge, messages.

import test from 'node:test';
import assert from 'node:assert/strict';
import { pyramidRows, wedgeDetail, reconcileSelection, overviewHead, messageLists, effectiveBoltIds, directionText, isDrawable } from '../../app/lib/result-view.js';
import { wedgeAtPoint, pointInPolygon, buildDrawing } from '../../app/lib/section-draw.js';
import { calculate } from '../../app/lib/calc.js';
import { analyze } from '../../core/index.js';
import { loadBenchmark } from './helpers.js';

const modelOf = (name) => {
  const m = loadBenchmark(name);
  delete m.expected;
  return m;
};
const calcOf = (name) => {
  const model = modelOf(name);
  return { model, calc: calculate(model) };
};
const near = (a, b, tol = 1e-12) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} vs ${b}`);

test('rows: eight rows in code order; none, unbounded, belowMinimum, stable, bolts (V4)', () => {
  const { model, calc } = calcOf('V4');
  const rows = pyramidRows(model, calc, { lang: 'de' });
  assert.deepEqual(rows.map((r) => r.code), ['000', '001', '010', '011', '100', '101', '110', '111']);
  const by = Object.fromEntries(rows.map((r) => [r.code, r]));
  assert.equal(by['011'].kind, 'unbounded');
  assert.equal(by['100'].kind, 'unbounded');
  assert.equal(by['010'].belowMinimum, true);
  assert.equal(by['010'].visible, false); // below the minimum: no box, not drawn
  assert.equal(by['010'].drawable, false);
  assert.equal(by['010'].selectable, true);
  assert.equal(by['000'].safety.stable, true); // stable: no FS
  assert.equal(by['000'].motion, 'stabil');
  assert.equal(by['111'].zone, 'Firste');
  assert.equal(by['111'].motion, 'fällt');
  assert.deepEqual(by['111'].bolts, ['B1']); // B1 acts only in the roof wedge
  assert.deepEqual(by['001'].bolts, []);
  near(by['111'].safety.value, 4.201334929994854, 1e-9);
  assert.equal(by['111'].colorVar, '--wedge-111');
  assert.match(by['001'].motion, /gleitet auf J1\/J2/);
});

test('rows: a model without a result has no rows; "none" status gives "no wedge"', () => {
  assert.deepEqual(pyramidRows({}, null), []);
  const { model, calc } = calcOf('H6');
  const rows = pyramidRows(model, calc, { lang: 'en' });
  assert.equal(rows.find((r) => r.code === '001').kind, 'none');
});

test('rows: visible follows the set of hidden codes; colour by FS or mu (mode sia)', () => {
  const { model, calc } = calcOf('H6');
  const rows = pyramidRows(model, calc, { hidden: new Set(['011']), colorMode: 'fs' });
  const w = rows.find((r) => r.code === '011');
  assert.equal(w.visible, false);
  assert.equal(w.drawable, true);
  assert.equal(w.safety.kind, 'sia');
  assert.equal(w.safety.ok, false);
  near(w.safety.value, 1.2001970507840494, 1e-9);
  assert.equal(w.colorVar, '--class-1'); // mu > 1
  const stable = rows.find((r) => r.code === '100');
  assert.equal(stable.colorVar, '--wedge-stable');
  assert.equal(pyramidRows(model, calc, { colorMode: 'code' }).find((r) => r.code === '011').colorVar, '--wedge-011');
});

test('selection stays while the pyramid has a wedge, otherwise nothing is selected', () => {
  const { calc } = calcOf('V4');
  assert.equal(reconcileSelection('111', calc), '111');
  assert.equal(reconcileSelection('010', calc), '010'); // below the minimum: still a wedge
  assert.equal(reconcileSelection('011', calc), null); // unbounded
  assert.equal(reconcileSelection('001', calc), '001');
  assert.equal(reconcileSelection(null, calc), null);
  assert.equal(reconcileSelection('111', null), null);
  const bad = calculate({});
  assert.equal(reconcileSelection('111', bad), null); // invalid model: no result
});

test('head: mode, axis as ttt/pp, counts', () => {
  const { model, calc } = calcOf('V5'); // shaft
  const head = overviewHead(model, calc);
  assert.equal(head.mode, 'characteristic');
  assert.match(head.axis, /^\d{3}\/\d{2}$/);
  assert.equal(head.summary.wedges + head.summary.none + head.summary.unbounded >= 8, true);
  assert.equal(overviewHead({ axis: { trend: 0, plunge: 90 }, analysis: { mode: 'sia' } }, null).axis, '000/90');
  assert.equal(overviewHead({ analysis: { mode: 'sia' } }, null).mode, 'sia');
});

test('detail V3 wedge 000: the values of the core (V, G, A1-A3, FS, normal forces) with joint ids', () => {
  const { model, calc } = calcOf('V3');
  const raw = analyze(model).pyramids.find((p) => p.code === '000');
  const d = wedgeDetail(model, calc, '000');
  assert.equal(d.code, '000');
  assert.equal(d.geometry.volume, raw.volume);
  assert.equal(d.geometry.weight, raw.weight);
  assert.deepEqual(d.geometry.jointAreas.map((a) => a.id), ['J1', 'J2', 'J3']);
  assert.deepEqual(d.geometry.jointAreas.map((a) => a.value), raw.jointAreas);
  assert.deepEqual(d.geometry.apex, raw.apexLocal);
  assert.equal(d.geometry.apexDistance, raw.apexDistance);
  assert.equal(d.geometry.excavationArea, raw.excavationArea);
  assert.deepEqual(d.geometry.axialRange, raw.axialRange);
  assert.equal(d.safety.kind, 'fs');
  assert.equal(d.safety.fs, raw.statics.FS);
  assert.equal(d.safety.falling, raw.statics.FSfalling);
  assert.deepEqual(d.forces.normalActive.map((n) => n.value), raw.statics.normalForcesActive);
  assert.deepEqual(d.forces.normalSupported.map((n) => n.value), raw.statics.normalForcesSupported);
  near(d.forces.active.magnitude, Math.hypot(...raw.statics.active));
  assert.match(d.forces.active.direction, /^\d{3}\/-?\d{2}$/);
  assert.equal(wedgeDetail(model, calc, '001'), null); // no wedge
  assert.equal(wedgeDetail(model, null, '000'), null);
});

test('detail S1 (UWTM): FS falling / unsupported / supported = 0.776 / 0.700 / 0.933, the supported case governs', () => {
  const { model, calc } = calcOf('S1');
  const d = wedgeDetail(model, calc, '011');
  assert.equal(d.safety.kind, 'fs');
  assert.equal(d.safety.falling.toFixed(3), '0.776');
  assert.equal(d.safety.unsupported.toFixed(3), '0.700');
  assert.equal(d.safety.supported.toFixed(3), '0.933');
  assert.equal(d.safety.fs, d.safety.supported);
  assert.equal(d.safety.governing, 'supported');
  assert.equal(d.bolts.length, 1);
  assert.equal(d.bolts[0].effective, true);
  assert.equal(d.forces.movement, directionText(analyze(model).pyramids.find((p) => p.code === '011').statics.direction));
});

test('detail H8 (mode sia with bolt): the three cases, governing marked, gamma_R, mu as in the core', () => {
  const { model, calc } = calcOf('H8');
  const raw = analyze(model).pyramids.find((p) => p.code === '011').statics.sia;
  const d = wedgeDetail(model, calc, '011');
  assert.equal(d.safety.kind, 'sia');
  assert.deepEqual(d.safety.cases.map((c) => c.name), ['falling', 'unsupported', 'supported']);
  assert.deepEqual(d.safety.cases.map((c) => c.governing), [false, false, true]);
  assert.equal(d.safety.governing, raw.governing);
  assert.equal(d.safety.cases[2].utilisation, raw.utilisation);
  assert.equal(d.safety.cases[0].gammaR, 1.1); // default of the core
  assert.equal(d.safety.ok, false);
  const m2 = structuredClone(model);
  m2.partialFactors = { R: 1.25 };
  assert.equal(wedgeDetail(m2, calculate(m2), '011').safety.cases[1].gammaR, 1.25);
});

test('detail: stable wedge has no check; bolts with their values', () => {
  const { model, calc } = calcOf('V4');
  const d = wedgeDetail(model, calc, '000');
  assert.equal(d.safety.kind, 'stable');
  assert.equal(d.forces.movement, '–');
  const roof = wedgeDetail(model, calc, '111');
  assert.equal(roof.bolts[0].id, 'B1');
  assert.equal(roof.bolts[0].effective, true);
  assert.equal(roof.bolts[0].force, 100);
  assert.equal(wedgeDetail(model, calc, '001').bolts[0].effective, false);
});

test('direction text: ttt/pp (8.5)', () => {
  assert.equal(directionText([0, 1, 0]), '000/00');
  assert.equal(directionText([1, 0, 0]), '090/00');
  assert.equal(directionText([0, 0, -1]), '000/90');
  assert.equal(directionText([0, 0, 0]), '–');
  assert.equal(directionText(null), '–');
});

test('effective bolts of a wedge, drawable wedges', () => {
  const { calc } = calcOf('V4');
  const roof = calc.result.pyramids.find((p) => p.code === '111');
  assert.deepEqual(effectiveBoltIds(roof.statics), ['B1']);
  assert.equal(isDrawable(roof), true);
  assert.equal(isDrawable(calc.result.pyramids.find((p) => p.code === '010')), false);
});

test('messages: errors with path, warnings with wedge or joint, app messages (slow, earthquake hint, last action)', () => {
  const bad = calculate({ axis: { trend: 0, plunge: 0 } });
  const lists = messageLists({}, bad, null);
  assert.ok(lists.errors.length > 0);
  assert.ok(lists.errors.every((e) => typeof e.code === 'string' && typeof e.path === 'string'));
  const { model, calc } = calcOf('V3'); // earthquake k = 0.10
  const l2 = messageLists(model, calc, null);
  assert.deepEqual(l2.app.map((m) => m.code), ['APP_HINT_SEISMIC']);
  const slow = { ...calc, slow: true, ms: 612.4 };
  assert.deepEqual(messageLists(model, slow, { kind: 'error', code: 'APP_JSON_INVALID' }).app.map((m) => m.code), ['APP_SLOW', 'APP_HINT_SEISMIC', 'APP_JSON_INVALID']);
  assert.equal(messageLists(model, slow, null).app[0].params.ms, 612);
  assert.deepEqual(messageLists(model, null, null), { errors: [], warnings: [], app: [{ kind: 'info', code: 'APP_HINT_SEISMIC' }] });
  const w = messageLists(model, { errors: [], warnings: [{ code: 'W_LONG_WEDGE', pyramid: '011' }, { code: 'W_JOINT_PARALLEL_AXIS', joint: 'J2' }], notes: [], slow: false }, null);
  assert.deepEqual(w.warnings, [{ code: 'W_LONG_WEDGE', where: { wedge: '011', joint: undefined } }, { code: 'W_JOINT_PARALLEL_AXIS', where: { wedge: undefined, joint: 'J2' } }]);
});

test('a click on a trace selects the wedge: point in polygon, the wedge drawn last wins (6.1)', () => {
  assert.equal(pointInPolygon([1, 1], [[0, 0], [2, 0], [2, 2], [0, 2]]), true);
  assert.equal(pointInPolygon([3, 1], [[0, 0], [2, 0], [2, 2], [0, 2]]), false);
  const { model, calc } = calcOf('V3');
  const drawing = buildDrawing(model, calc);
  for (const w of drawing.wedges) {
    // centroid of the area (polygon formula); the trace is a triangle-like region, the centroid lies inside
    let A = 0; let cx = 0; let cy = 0;
    w.trace.forEach((p, i) => { const q = w.trace[(i + 1) % w.trace.length]; const k = p[0] * q[1] - q[0] * p[1]; A += k; cx += (p[0] + q[0]) * k; cy += (p[1] + q[1]) * k; });
    const inner = [cx / (3 * A), cy / (3 * A)];
    const hit = wedgeAtPoint(drawing.wedges, inner);
    assert.ok(hit, w.code);
  }
  assert.equal(wedgeAtPoint(drawing.wedges, [1e6, 1e6]), null);
  const stacked = [{ code: 'a', trace: [[0, 0], [4, 0], [4, 4], [0, 4]] }, { code: 'b', trace: [[1, 1], [3, 1], [3, 3], [1, 3]] }];
  assert.equal(wedgeAtPoint(stacked, [2, 2]).code, 'b');
  assert.equal(wedgeAtPoint(stacked, [0.5, 0.5]).code, 'a');
});
