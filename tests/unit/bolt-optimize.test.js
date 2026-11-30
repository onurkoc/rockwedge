// U20: "Optimise bolt" (SPEC_ETAPPE2C 3, 12 points 5 to 10): positions along the outline, angle and zone bands, targets, best position, run, curves.

import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../../core/index.js';
import {
  POSITION_COUNT, angleAbout, zoneOfAngle, ZONE_BANDS, perimeterPositions, targetsOf, bestIndex, modelAt, startOptimization, buildPlot, TARGETS, defaultTarget, bestOf,
} from '../../app/lib/bolt-optimize.js';
import { nearestOnPolygon } from '../../app/lib/section-draw.js';
import { loadBenchmark } from './helpers.js';

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b} (tol ${tol})`);
const modelOf = (name, over = {}) => {
  const m = loadBenchmark(name);
  delete m.expected;
  return { ...m, ...over };
};
const runSync = (opts) => {
  let out = null;
  startOptimization({ ...opts, schedule: (fn) => fn(), onDone: (r) => { out = r; } });
  return out;
};

test('U20 positions: 360 points at equal distances of the arc length, the first at the first corner', () => {
  assert.equal(POSITION_COUNT, 360);
  for (const name of ['V2', 'V3', 'V1', 'A1']) {
    const r = analyze(modelOf(name));
    const poly = r.section.polygon;
    const pos = perimeterPositions(poly, r.section.centroid);
    assert.equal(pos.length, 360, name);
    close(pos[0].x, poly[0][0], 1e-12); close(pos[0].y, poly[0][1], 1e-12);
    // the length of the outline
    let total = 0;
    const cum = [0];
    poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length]; total += Math.hypot(q[0] - p[0], q[1] - p[1]); cum.push(total); });
    pos.forEach((p, k) => {
      close(p.s, (k * total) / 360, 1e-9);
      // the point lies on the outline and its arc length (from the nearest edge) is the same: independent of the walk in the function
      const n = nearestOnPolygon(poly, [p.x, p.y]);
      assert.ok(n.dist < 1e-9, `${name} ${k} dist ${n.dist}`);
      const s = cum[n.edge] + n.t * (cum[n.edge + 1] - cum[n.edge]);
      assert.ok(Math.abs(s - p.s) < 1e-7 || Math.abs(Math.abs(s - p.s) - total) < 1e-7, `${name} ${k}: ${s} vs ${p.s}`);
    });
    // equal distances: the arc length between neighbours is total / 360
    for (let k = 1; k < 360; k++) close(pos[k].s - pos[k - 1].s, total / 360, 1e-9);
  }
});

test('U20 positions: a rectangle 10 x 4, perimeter 28: the corners and the steps', () => {
  const poly = [[0, 0], [10, 0], [10, 4], [0, 4]];
  const pos = perimeterPositions(poly, [5, 2], 28);
  assert.equal(pos.length, 28);
  assert.deepEqual([pos[0].x, pos[0].y], [0, 0]);
  close(pos[10].x, 10); close(pos[10].y, 0);
  close(pos[12].x, 10); close(pos[12].y, 2);
  close(pos[14].x, 10); close(pos[14].y, 4);
  close(pos[24].x, 0); close(pos[24].y, 4);
  close(pos[27].x, 0); close(pos[27].y, 1);
});

test('U20 angle about the centroid: 0 up, 90 right, -90 left, +-180 down', () => {
  const c = [1, 2];
  close(angleAbout(c, [1, 5]), 0);
  close(angleAbout(c, [4, 2]), 90);
  close(angleAbout(c, [-2, 2]), -90);
  close(Math.abs(angleAbout(c, [1, -3])), 180);
  close(angleAbout(c, [2, 3]), 45);
  close(angleAbout(c, [0, 1]), -135);
});

test('U20 zone bands: they cover -180 to 180 without gap, and zoneOfAngle is the table of SPEC.md 8.3 (also the same zones as the core)', () => {
  let at = -180;
  for (const b of ZONE_BANDS) { close(b.from, at); assert.ok(b.to > b.from); at = b.to; }
  close(at, 180);
  const table = [[0, 'roof'], [22.5, 'roof'], [-22.5, 'roof'], [22.51, 'upperRight'], [67.5, 'upperRight'], [90, 'right'], [112.5, 'right'], [135, 'lowerRight'], [157.5, 'lowerRight'], [157.51, 'floor'], [180, 'floor'], [-180, 'floor'], [-157.5, 'lowerLeft'], [-135, 'lowerLeft'], [-112.51, 'lowerLeft'], [-112.5, 'left'], [-112.49, 'left'], [-90, 'left'], [-67.5, 'upperLeft'], [-67.49, 'upperLeft'], [-45, 'upperLeft'], [-22.51, 'upperLeft']];
  for (const [theta, zone] of table) assert.equal(zoneOfAngle(theta), zone, String(theta));
  // the bands are the zones of the angles inside them
  for (const b of ZONE_BANDS) assert.equal(zoneOfAngle((b.from + b.to) / 2), b.zone);
  // the same as the core gives for the wedges
  let checked = 0;
  for (const name of ['V3', 'V5', 'H1', 'A1', 'V1']) {
    for (const p of analyze(modelOf(name)).pyramids) {
      if (p.status !== 'wedge') continue;
      assert.equal(zoneOfAngle(p.theta), p.zone, `${name} ${p.code}`);
      checked++;
    }
  }
  assert.ok(checked >= 10);
});

const fake = (list) => ({ pyramids: list.map(([code, mode, FS, mu, below]) => ({ code, status: 'wedge', belowMinimum: !!below, statics: { mode, FS, sia: mu === undefined ? null : { utilisation: mu } } })) });

test('U20 targets (characteristic): the smallest FS of the moving wedges that are not below the minimum volume; the chosen wedge', () => {
  const r = fake([['000', 'stable', null], ['011', 'plane', 1.4], ['100', 'twoPlanes', 0.9], ['110', 'plane', 0.2, undefined, true], ['111', 'falling', 2.5]]);
  assert.deepEqual(targetsOf(r, 'characteristic', '011'), { all: 0.9, selected: 1.4 });
  assert.deepEqual(targetsOf(r, 'characteristic', null), { all: 0.9, selected: null });
  assert.deepEqual(targetsOf(r, 'characteristic', '000'), { all: 0.9, selected: null }); // a stable wedge has no value
  assert.deepEqual(targetsOf(r, 'characteristic', '110'), { all: 0.9, selected: null }); // below the minimum volume
});

test('U20 targets (sia): the largest mu; null (infinity) counts as infinity; no wedge moves: null', () => {
  const r = fake([['011', 'plane', null, 1.2], ['100', 'plane', null, 0.7], ['111', 'falling', null, null]]);
  assert.deepEqual(targetsOf(r, 'sia', '100'), { all: Infinity, selected: 0.7 });
  assert.deepEqual(targetsOf(r, 'sia', '111'), { all: Infinity, selected: Infinity });
  assert.deepEqual(targetsOf(fake([['011', 'plane', null, 1.2], ['100', 'plane', null, 0.7]]), 'sia'), { all: 1.2, selected: null });
  assert.deepEqual(targetsOf(fake([['000', 'stable', null], ['100', 'stable', null]]), 'characteristic', '100'), { all: null, selected: null });
  assert.deepEqual(targetsOf(fake([]), 'sia'), { all: null, selected: null });
});

test('U20 best position: characteristic the largest value, sia the smallest; the first one for equal values; null values are skipped', () => {
  assert.equal(bestIndex([0.5, 1.2, 0.9, 1.2], 'characteristic'), 1);
  assert.equal(bestIndex([0.5, 0.5, 0.5], 'characteristic'), 0);
  assert.equal(bestIndex([null, 0.5, null, 0.7], 'characteristic'), 3);
  assert.equal(bestIndex([1.5, 0.8, 0.8, Infinity], 'sia'), 1);
  assert.equal(bestIndex([Infinity, Infinity], 'sia'), 0);
  assert.equal(bestIndex([null, 2, null], 'sia'), 1);
  assert.equal(bestIndex([null, null], 'sia'), -1);
  assert.equal(bestIndex([], 'characteristic'), -1);
});

test('U20 modelAt: collar and direction "normal", length and capacity unchanged, the original stays', () => {
  const m = modelOf('A1');
  const before = JSON.stringify(m);
  const m2 = modelAt(m, 0, { x: 1, y: 2 });
  assert.deepEqual(m2.supports.bolts[0].collar, [1, 2]);
  assert.equal(m2.supports.bolts[0].direction, 'normal');
  assert.equal(m2.supports.bolts[0].length, m.supports.bolts[0].length);
  assert.equal(m2.supports.bolts[0].capacity, m.supports.bolts[0].capacity);
  assert.equal(JSON.stringify(m), before);
});

test('U20 A1, bolt B1, wedge 011: 360 positions, the best one is not worse than the one today; the bolt set there acts as reported', () => {
  const model = modelOf('A1');
  const res = runSync({ model, boltIndex: 0, selectedCode: '011' });
  assert.equal(res.cancelled, false);
  assert.equal(res.mode, 'characteristic');
  assert.equal(res.boltId, 'B1');
  assert.equal(res.positions.length, 360);
  assert.equal(res.all.length, 360);
  assert.equal(res.selected.length, 360);
  assert.ok(res.best, 'a best position');
  // the target "all": the smallest FS of all moving wedges: the best one is not worse than today
  assert.ok(res.best.all >= res.current.all - 1e-12, `${res.best.all} >= ${res.current.all}`);
  // the chosen wedge 011 at the best position of the chosen wedge's own curve: its largest value is not below today's
  const maxSel = Math.max(...res.selected.filter((v) => v !== null));
  assert.ok(maxSel >= res.current.selected - 1e-12, `${maxSel} >= ${res.current.selected}`);
  close(res.current.selected, 0.538179, 1e-5); // A1 as it is: FS of wedge 011 with the bolt
  assert.equal(res.best.index, res.all.indexOf(Math.max(...res.all))); // the first of the largest values
  // setting the bolt at the best position gives the reported values (a full calculation)
  const set = modelAt(model, 0, res.best);
  const r = analyze(set);
  const t = targetsOf(r, 'characteristic', '011');
  close(t.all, res.best.all, 1e-12);
  close(t.selected, res.best.selected, 1e-12);
  const snapped = r.pyramids.find((p) => p.status === 'wedge').statics.bolts[0].collarSnapped;
  close(snapped[0], res.best.x, 1e-9); close(snapped[1], res.best.y, 1e-9);
  close(angleAbout(r.section.centroid, snapped), res.best.angle, 1e-9);
});

test('U20 A1: the curve of the chosen wedge: its best position is better than today and the bolt acts there', () => {
  const model = modelOf('A1');
  const res = runSync({ model, boltIndex: 0, selectedCode: '011' });
  const iBest = bestIndex(res.selected, 'characteristic');
  assert.ok(iBest >= 0);
  assert.ok(res.selected[iBest] >= res.current.selected);
  const r = analyze(modelAt(model, 0, res.positions[iBest]));
  assert.ok(r.pyramids.find((p) => p.code === '011').statics.bolts[0].force > 0 || res.selected[iBest] === res.current.selected);
});

test('U20 no wedge moves at any position: noMotion, no best position, no curve', () => {
  // a model without a wedge in motion: a very strong friction does not make a wedge stable (a wedge always moves by its weight), so build it from
  // the model with the earthquake force that cancels the weight and no water
  const m = modelOf('V4');
  m.analysis = { ...(m.analysis ?? {}), mode: 'sia' };
  m.seismic = { k: 1, trend: 0, plunge: -90 };
  m.partialFactors = { G: 1, phi: 1, c: 1, water: 1, bolt: 1, R: 1 };
  m.joints.forEach((j) => { j.waterPressure = 0; });
  const res = runSync({ model: m, boltIndex: 0, selectedCode: null });
  assert.equal(res.noMotion, true);
  assert.equal(res.best, null);
  assert.ok(res.all.every((v) => v === null));
  const plot = buildPlot(res);
  assert.equal(plot.series.all.d, '');
});

test('U20 V4 in mode sia: mu per position, the best is the smallest largest mu', () => {
  const m = modelOf('V4');
  m.analysis = { ...(m.analysis ?? {}), mode: 'sia' };
  const res = runSync({ model: m, boltIndex: 0, selectedCode: null });
  assert.equal(res.mode, 'sia');
  assert.equal(res.positions.length, 360);
  assert.ok(res.best);
  assert.equal(res.best.all, Math.min(...res.all.filter((v) => v !== null)));
  assert.equal(res.best.index, res.all.indexOf(res.best.all));
  assert.ok(res.all.some((v) => v === Infinity) || res.all.every((v) => Number.isFinite(v)));
});

test('U20 the run in parts: progress, the model that changes stops it, cancel stops it', () => {
  const model = modelOf('A1');
  const steps = [];
  let done = null;
  const queue = [];
  startOptimization({ model, boltIndex: 0, selectedCode: '011', chunk: 90, schedule: (fn) => queue.push(fn), onProgress: (k, n) => steps.push([k, n]), onDone: (r) => { done = r; } });
  while (queue.length) queue.shift()();
  assert.deepEqual(steps, [[90, 360], [180, 360], [270, 360], [360, 360]]);
  assert.equal(done.cancelled, false);
  // the model changes after the second part
  let calls = 0;
  let res = null;
  const q2 = [];
  startOptimization({ model, boltIndex: 0, chunk: 90, schedule: (fn) => q2.push(fn), isStale: () => ++calls > 2, onDone: (r) => { res = r; } });
  while (q2.length) q2.shift()();
  assert.deepEqual(res, { cancelled: 'changed' });
  // cancel
  let res3 = 'none';
  const q3 = [];
  const run = startOptimization({ model, boltIndex: 0, chunk: 90, schedule: (fn) => q3.push(fn), onDone: (r) => { res3 = r; } });
  q3.shift()();
  run.cancel();
  while (q3.length) q3.shift()();
  assert.equal(res3, 'none');
  // an invalid model
  let res4 = null;
  startOptimization({ model: { ...model, section: [[0, 0]] }, boltIndex: 0, schedule: (fn) => fn(), onDone: (r) => { res4 = r; } });
  assert.deepEqual(res4, { cancelled: 'invalid' });
});

test('U20 curves: x from the angle, zone bands, the line FS = 1, large values at the top edge with an arrow, the marks of today and the best', () => {
  const model = modelOf('A1');
  const res = runSync({ model, boltIndex: 0, selectedCode: '011' });
  const plot = buildPlot(res, { width: 640, height: 260 });
  assert.equal(plot.unit, 'FS');
  assert.equal(plot.yMax, 3);
  close(plot.xOf(-180), plot.box.x0); close(plot.xOf(180), plot.box.x1); close(plot.xOf(0), (plot.box.x0 + plot.box.x1) / 2);
  close(plot.yOf(0), plot.box.y1); close(plot.yOf(3), plot.box.y0); close(plot.yOf(99), plot.box.y0); close(plot.yOf(1), plot.box.y1 - (plot.box.y1 - plot.box.y0) / 3);
  assert.equal(plot.bands.length, 9);
  assert.equal(plot.marks.map((m) => m.kind).join(), 'current,best');
  close(plot.marks[0].x, plot.xOf(res.current.angle));
  assert.match(plot.series.selected.d, /^M[\d.]+ [\d.]+(L[\d.]+ [\d.]+)+$/);
  // mu: axis 0 to 2
  const sia = buildPlot({ ...res, mode: 'sia', all: res.all.map(() => Infinity), selected: res.selected.map(() => 0.5) });
  assert.equal(sia.unit, 'μ');
  assert.equal(sia.yMax, 2);
  assert.equal(sia.series.all.arrows.length, 1); // one run at the top edge, one arrow
  assert.ok(sia.series.all.d.startsWith('M'));
  assert.equal(sia.series.selected.arrows.length, 0);
});

// SPEC_ETAPPE2C 13: target of the optimisation
test('U20 target "all wedges" as before: A1 position 233 of 360, (0.037, 9.000), angle 0.4, smallest FS 0.2863', () => {
  const res = runSync({ model: modelOf('A1'), boltIndex: 0, selectedCode: '011' });
  const best = bestOf(res, 'all');
  assert.equal(best.index, 233);
  close(best.x, 0.037, 5e-4); close(best.y, 9.000, 5e-4); close(best.angle, 0.4, 0.05);
  close(best.all, 0.2863, 5e-5);
});

test('U20 target "chosen wedge" 011: A1 position 194 of 360, (3.363, 7.700), angle 42.6, FS 011 = 0.5836 (today 0.538)', () => {
  const res = runSync({ model: modelOf('A1'), boltIndex: 0, selectedCode: '011' });
  assert.deepEqual(TARGETS, ['all', 'selected']);
  assert.equal(res.selectable, true);
  const best = bestOf(res, 'selected');
  assert.equal(best.index, 194);
  close(best.x, 3.363, 5e-4); close(best.y, 7.700, 5e-4); close(best.angle, 42.6, 0.05);
  close(best.selected, 0.5836, 5e-5);
  close(res.current.selected, 0.538, 5e-4);
  assert.ok(best.selected > res.current.selected);
  // the best of the chosen wedge is the first of its largest values
  assert.equal(best.index, res.selected.indexOf(Math.max(...res.selected.filter((v) => v !== null))));
  // set there, the full calculation gives the reported value
  const r = analyze(modelAt(modelOf('A1'), 0, best));
  close(targetsOf(r, 'characteristic', '011').selected, best.selected, 1e-12);
});

test('U20 target: the default is the chosen wedge when it can be chosen, else all wedges; a wedge that does not move is not selectable', () => {
  const m = modelOf('A1');
  const withWedge = runSync({ model: m, boltIndex: 0, selectedCode: '011' });
  assert.equal(defaultTarget(withWedge), 'selected');
  const none = runSync({ model: m, boltIndex: 0, selectedCode: null });
  assert.equal(none.selectable, false);
  assert.equal(none.bestSelected, null);
  assert.equal(defaultTarget(none), 'all');
  assert.equal(bestOf(none, 'selected'), null);
  const stable = runSync({ model: m, boltIndex: 0, selectedCode: '000' }); // wedge 000 is stable
  assert.equal(stable.selectable, false);
  assert.equal(defaultTarget(stable), 'all');
  assert.equal(defaultTarget(null), 'all');
});

test('U20 target: switching calculates nothing (the best positions of both targets come from the same values) and equal values give the first position', () => {
  const res = runSync({ model: modelOf('A1'), boltIndex: 0, selectedCode: '011' });
  assert.equal(bestOf(res, 'all'), res.best);
  assert.equal(bestOf(res, 'selected'), res.bestSelected);
  // ties: the first position of the equal values (characteristic: the largest; sia: the smallest)
  assert.equal(bestIndex([0.4, 0.9, 0.9, 0.2, 0.9], 'characteristic'), 1);
  assert.equal(bestIndex([0.9, 0.2, 0.2, 0.5], 'sia'), 1);
  // a synthetic result with equal values on the curve of the chosen wedge
  const pos = [0, 1, 2, 3].map((i) => ({ x: i, y: 0, s: i, angle: -90 + 60 * i }));
  const synthetic = { mode: 'characteristic', positions: pos, all: [1, 1, 1, 1], selected: [0.5, 0.8, 0.8, 0.8], current: { angle: 0, all: 1, selected: 0.5 }, best: { ...pos[0], index: 0, all: 1, selected: 0.5 }, bestSelected: { ...pos[1], index: 1, all: 1, selected: 0.8 } };
  assert.equal(bestOf(synthetic, 'selected').index, 1);
  assert.equal(bestOf(synthetic, 'all').index, 0);
});

test('U20 curves with a target: the curve of the target is strong, the other thin; the marks carry the values of the target; the switch does not change the paths', () => {
  const res = runSync({ model: modelOf('A1'), boltIndex: 0, selectedCode: '011' });
  const pAll = buildPlot(res, { target: 'all' });
  const pSel = buildPlot(res, { target: 'selected' });
  assert.equal(pAll.series.all.strong, true);
  assert.equal(pAll.series.selected.strong, false);
  assert.equal(pSel.series.all.strong, false);
  assert.equal(pSel.series.selected.strong, true);
  assert.equal(pAll.series.all.d, pSel.series.all.d);
  assert.equal(pAll.series.selected.d, pSel.series.selected.d);
  const bestAll = pAll.marks.find((m) => m.kind === 'best');
  const bestSel = pSel.marks.find((m) => m.kind === 'best');
  close(bestAll.value, 0.2863, 5e-5);
  close(bestSel.value, 0.5836, 5e-5);
  close(bestSel.x, pSel.xOf(42.6), 0.2);
  // today's mark: the value of the target
  close(pAll.marks.find((m) => m.kind === 'current').value, 0, 1e-12);
  close(pSel.marks.find((m) => m.kind === 'current').value, 0.538, 5e-4);
});
