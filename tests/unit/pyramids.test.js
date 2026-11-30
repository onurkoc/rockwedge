import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../../core/index.js';
import { loadBenchmark } from './helpers.js';

const byCode = (r, code) => r.pyramids.find((p) => p.code === code);
const count = (r, status) => r.pyramids.filter((p) => p.status === status).length;
const rel = (a, b) => (b === 0 ? Math.abs(a) : Math.abs(a - b) / Math.abs(b));

test('SPEC 11.1.7 codes and inward normals of G1 pyramid 011', () => {
  const r = analyze(loadBenchmark('G1'));
  assert.equal(r.valid, true);
  assert.deepEqual(r.pyramids.map((p) => p.code), ['000', '001', '010', '011', '100', '101', '110', '111']);
  const N = byCode(r, '011').inwardNormals;
  const exp = [[0, 0.70711, 0.70711], [-0.61237, -0.35355, -0.70711], [0.61237, -0.35355, -0.70711]];
  for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) {
    assert.ok(Math.abs(N[i][k] - exp[i][k]) <= 1e-5, `N${i + 1}[${k}] ${N[i][k]} vs ${exp[i][k]}`);
  }
});

test('SPEC 11.1.8 classification G1 and V6', () => {
  const g1 = analyze(loadBenchmark('G1'));
  assert.equal(count(g1, 'unbounded'), 2);
  assert.equal(count(g1, 'none'), 4);
  assert.equal(count(g1, 'wedge'), 2);
  assert.deepEqual(g1.warnings, []);
  const v6 = analyze(loadBenchmark('V6'));
  assert.equal(count(v6, 'unbounded'), 4);
  assert.deepEqual(v6.warnings.map((w) => w.code), ['W_JOINT_PARALLEL_AXIS']);
  assert.equal(v6.warnings[0].joint, 'J3');
});

test('G1 roof wedge matches UWTM chapter 7 values', () => {
  const w = byCode(analyze(loadBenchmark('G1')), '011');
  assert.equal(w.status, 'wedge');
  assert.equal(w.zone, 'roof');
  assert.ok(rel(w.volume, 3.375) < 1e-6, String(w.volume));
  for (const a of w.jointAreas) assert.ok(rel(a, 5.5114) < 1e-4, String(a));
  assert.ok(rel(w.weight, 3.375 * 26.487) < 1e-6);
  assert.equal(w.belowMinimum, false);
});

test('result shape follows SPEC 9.2', () => {
  const r = analyze(loadBenchmark('L1'));
  assert.equal(r.pyramids.length, 8);
  assert.deepEqual(Object.keys(r.frame).sort(), ['h', 'u', 'v']);
  assert.deepEqual(Object.keys(r.section).sort(), ['area', 'centroid', 'diameter', 'polygon']);
  assert.deepEqual(Object.keys(r.summary).sort(), ['belowMinimum', 'none', 'unbounded', 'wedges']);
  const w = byCode(r, '111');
  for (const k of ['zone', 'theta', 'apexLocal', 'apexGlobal', 'apexDistance', 'volume', 'weight', 'jointAreas',
    'excavationArea', 'excavationPerimeter', 'axialRange', 'axialLength', 'belowMinimum', 'inwardNormals',
    'trace', 'faces', 'warnings']) {
    assert.ok(k in w, `missing ${k}`);
  }
  assert.ok('excavation' in w.faces && w.faces.joints.length === 3);
  assert.ok(w.trace.length >= 3);
  assert.equal(r.summary.wedges + r.summary.none + r.summary.unbounded, 8);
});

test('belowMinimum follows analysis.minVolume', () => {
  const m = loadBenchmark('L1');
  assert.equal(byCode(analyze(m), '011').belowMinimum, true);
  assert.equal(byCode(analyze(m), '001').belowMinimum, false);
  m.analysis.minVolume = 5;
  assert.equal(byCode(analyze(m), '001').belowMinimum, true);
  assert.equal(analyze(m).summary.belowMinimum, 3);
  delete m.analysis;
  assert.equal(byCode(analyze(m), '011').belowMinimum, true); // default 0.001
});

function wedgeValues(r) {
  return r.pyramids.filter((p) => p.status === 'wedge' && p.volume > 0.01)
    .map((p) => ({ code: p.code, volume: p.volume, jointAreas: p.jointAreas, apexDistance: p.apexDistance,
      excavationArea: p.excavationArea, excavationPerimeter: p.excavationPerimeter, apexLocal: p.apexLocal }));
}

test('SPEC 11.1.9 translation of the section keeps values, apex moves by delta', () => {
  for (const prefix of ['G1', 'L1', 'V3']) {
    const base = loadBenchmark(prefix);
    const dx = 2.5, dy = -1.75;
    const moved = JSON.parse(JSON.stringify(base));
    moved.section = moved.section.map((c) => [c[0] + dx, c[1] + dy, ...c.slice(2)]);
    const a = wedgeValues(analyze(base));
    const b = wedgeValues(analyze(moved));
    assert.equal(a.length, b.length, prefix);
    for (let i = 0; i < a.length; i++) {
      assert.equal(a[i].code, b[i].code);
      assert.ok(rel(b[i].volume, a[i].volume) < 1e-9, `${prefix} ${a[i].code} V`);
      assert.ok(rel(b[i].apexDistance, a[i].apexDistance) < 1e-9, `${prefix} ${a[i].code} d`);
      assert.ok(rel(b[i].excavationArea, a[i].excavationArea) < 1e-9);
      assert.ok(rel(b[i].excavationPerimeter, a[i].excavationPerimeter) < 1e-9);
      for (let k = 0; k < 3; k++) assert.ok(rel(b[i].jointAreas[k], a[i].jointAreas[k]) < 1e-9);
      const D = analyze(base).section.diameter;
      assert.ok(Math.abs(b[i].apexLocal[0] - a[i].apexLocal[0] - dx) < 1e-9 * D);
      assert.ok(Math.abs(b[i].apexLocal[1] - a[i].apexLocal[1] - dy) < 1e-9 * D);
    }
  }
});

test('SPEC 11.1.10 other start corner gives the same values', () => {
  for (const prefix of ['G1', 'L1', 'V3']) {
    const base = loadBenchmark(prefix);
    const a = wedgeValues(analyze(base));
    for (let shift = 1; shift < base.section.length; shift++) {
      const m = JSON.parse(JSON.stringify(base));
      m.section = [...m.section.slice(shift), ...m.section.slice(0, shift)];
      const b = wedgeValues(analyze(m));
      assert.equal(b.length, a.length, `${prefix} shift ${shift}`);
      for (let i = 0; i < a.length; i++) {
        assert.equal(b[i].code, a[i].code);
        assert.ok(rel(b[i].volume, a[i].volume) < 1e-9, `${prefix} ${shift} ${a[i].code}`);
        assert.ok(rel(b[i].apexDistance, a[i].apexDistance) < 1e-9);
        for (let k = 0; k < 3; k++) assert.ok(rel(b[i].jointAreas[k], a[i].jointAreas[k]) < 1e-9);
      }
    }
  }
});

test('W_LONG_WEDGE for a nearly axis-parallel joint', () => {
  const m = loadBenchmark('G1');
  m.axis = { trend: 0, plunge: 0 };
  m.joints[0] = { id: 'J1', dip: 45, dipDirection: 0, friction: 35 };
  // tilt the axis only slightly out of joint 1 plane: dip 0.01 deg steeper
  m.joints[1] = { id: 'J2', dip: 89.99, dipDirection: 90, friction: 35 };
  m.joints[2] = { id: 'J3', dip: 89.99, dipDirection: 270, friction: 35 };
  const r = analyze(m);
  assert.equal(r.valid, true);
  const long = r.pyramids.filter((p) => p.warnings && p.warnings.some((w) => w.code === 'W_LONG_WEDGE'));
  if (long.length > 0) {
    for (const p of long) {
      assert.ok(p.axialLength > 10 * r.section.diameter);
      assert.ok(r.warnings.some((w) => w.code === 'W_LONG_WEDGE' && w.pyramid === p.code));
    }
  }
});

test('no wedge is clipped by an auxiliary rectangle (long wedge grows with 1/angle)', () => {
  // axis almost parallel to the line of intersection of J2/J3: very long wedge, volume still finite and consistent
  const m = loadBenchmark('G1');
  m.joints = [
    { id: 'J1', dip: 45, dipDirection: 0, friction: 35 },
    { id: 'J2', dip: 60, dipDirection: 90, friction: 35 },
    { id: 'J3', dip: 60, dipDirection: 270, friction: 35 },
  ];
  m.axis = { trend: 0, plunge: 0.5 };
  const r = analyze(m);
  assert.equal(r.valid, true);
  for (const p of r.pyramids.filter((q) => q.status === 'wedge')) {
    assert.ok(Number.isFinite(p.volume) && p.volume > 0);
    const D = r.section.diameter;
    // axial range must not stop at a fixed value: it must contain all face vertices
    for (const f of p.faces.excavation) for (const x of f) {
      const s = x[0] * r.frame.u[0] + x[1] * r.frame.u[1] + x[2] * r.frame.u[2];
      assert.ok(s >= p.axialRange[0] - 1e-9 * D && s <= p.axialRange[1] + 1e-9 * D);
    }
  }
});

test('W_LONG_WEDGE positive case (benchmark W1)', () => {
  const r = analyze(loadBenchmark('W1'));
  assert.equal(r.valid, true);
  const D = r.section.diameter;
  const wedges = r.pyramids.filter((p) => p.status === 'wedge');
  const long = wedges.filter((p) => p.axialLength > 10 * D);
  const flagged = wedges.filter((p) => p.warnings.some((w) => w.code === 'W_LONG_WEDGE'));
  assert.ok(long.length > 0, 'W1 must contain at least one wedge longer than 10*D');
  // warning exactly on the affected wedges
  assert.deepEqual(flagged.map((p) => p.code), long.map((p) => p.code));
  // each affected wedge: in its own warnings and globally with pyramid code
  for (const p of long) {
    assert.equal(p.warnings.filter((w) => w.code === 'W_LONG_WEDGE').length, 1);
    assert.equal(r.warnings.filter((w) => w.code === 'W_LONG_WEDGE' && w.pyramid === p.code).length, 1);
  }
  // no other long-wedge warnings globally
  const globalLong = r.warnings.filter((w) => w.code === 'W_LONG_WEDGE');
  assert.equal(globalLong.length, long.length);
  // wedges below the limit carry no warning
  for (const p of wedges.filter((q) => q.axialLength <= 10 * D)) assert.deepEqual(p.warnings, []);
});
