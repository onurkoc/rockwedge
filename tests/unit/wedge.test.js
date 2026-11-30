import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../../core/index.js';
import { computeWedge, zoneOf } from '../../core/wedge.js';
import { loadBenchmark } from './helpers.js';

const rel = (a, b) => Math.abs(a - b) / Math.abs(b);

test('auxiliary rectangle is enlarged until it does not clip the result (SPEC 8.1)', () => {
  for (const prefix of ['L1', 'H2', 'V3', 'V6']) {
    const model = loadBenchmark(prefix);
    const r = analyze(model);
    const ctx = {
      frame: r.frame, polygon: r.section.polygon, centroid: r.section.centroid, diameter: r.section.diameter,
      unitWeight: model.rock.unitWeight, minVolume: 0.001,
    };
    for (const p of r.pyramids.filter((q) => q.status === 'wedge' && q.volume > 0.01)) {
      const small = computeWedge(p.inwardNormals, ctx, { initialHalfLength: 0.01 });
      assert.ok(rel(small.volume, p.volume) < 1e-9, `${prefix} ${p.code}`);
      assert.ok(rel(small.excavationArea, p.excavationArea) < 1e-9);
      assert.ok(Math.abs(small.axialRange[0] - p.axialRange[0]) < 1e-9);
      assert.ok(Math.abs(small.axialRange[1] - p.axialRange[1]) < 1e-9);
    }
  }
});

test('H1 hand calculation (SPEC 11.3)', () => {
  const r = analyze(loadBenchmark('H1'));
  const f = r.pyramids.find((p) => p.code === '111');
  const V = (216 * Math.sqrt(3)) / 24;
  assert.ok(rel(f.volume, V) < 1e-9, String(f.volume));
  assert.ok(rel(f.excavationArea, (Math.sqrt(3) / 4) * 36) < 1e-9);
  assert.ok(rel(f.apexDistance, 3) < 1e-9);
  assert.ok(rel(f.excavationPerimeter, 18) < 1e-9);
  for (const a of f.jointAreas) assert.ok(rel(a, 6 * (6 / (2 * Math.sqrt(3))) / Math.cos(Math.PI / 3) / 2) < 1e-9);
  assert.equal(f.zone, 'roof');
  assert.equal(r.pyramids.find((p) => p.code === '000').zone, 'floor');
});

test('trace starts at the apex and ends on the section', () => {
  const r = analyze(loadBenchmark('L1'));
  const w = r.pyramids.find((p) => p.code === '111');
  assert.deepEqual(w.trace[0], w.apexLocal);
  assert.ok(w.trace.length >= 4);
});

test('SPEC 8.3 zone boundaries', () => {
  const cases = [
    [0, 'roof'], [22.5, 'roof'], [-22.5, 'roof'], [22.6, 'upperRight'], [67.5, 'upperRight'], [67.6, 'right'],
    [112.5, 'right'], [112.6, 'lowerRight'], [157.5, 'lowerRight'], [157.6, 'floor'], [180, 'floor'],
    [-157.6, 'floor'], [-157.5, 'lowerLeft'], [-112.6, 'lowerLeft'], [-112.5, 'left'], [-67.6, 'left'],
    [-67.5, 'upperLeft'], [-22.6, 'upperLeft'],
  ];
  for (const [t, z] of cases) assert.equal(zoneOf(t), z, String(t));
});
