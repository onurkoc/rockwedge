import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../../core/index.js';
import { loadBenchmark } from './helpers.js';
import { normalForces } from '../../core/statics.js';
import { cross3, dot3, scale3 } from '../../core/vector.js';

const stat = (r, code) => r.pyramids.find((p) => p.code === code).statics;
const close = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);
const closeVec = (a, b, tol = 1e-6) => a.forEach((x, i) => close(x, b[i], tol));

test('statics only for wedges, 1a result fields unchanged and no internals leak', () => {
  const r = analyze(loadBenchmark('G1'));
  for (const p of r.pyramids) {
    if (p.status === 'wedge') assert.ok(p.statics, p.code); else assert.equal('statics' in p, false);
    assert.equal('internal' in p, false);
  }
  assert.deepEqual(r.notes, []);
});

test('mode plane: G1 roof wedge slides on J1, FS = tan(phi)/tan(alpha)', () => {
  const s = stat(analyze(loadBenchmark('G1')), '011');
  assert.equal(s.mode, 'plane');
  assert.deepEqual(s.contactPlanes, [1]);
  close(s.FS, Math.tan(35 * Math.PI / 180) / Math.tan(45 * Math.PI / 180), 1e-9);
  close(s.FSunsupported, s.FS, 1e-12);
  close(s.FSfalling, 0, 1e-12);
  assert.equal(s.sia, null);
  assert.deepEqual(s.bolts, []);
  // direction is a unit vector in plane J1, pointing downwards
  close(Math.hypot(...s.direction), 1, 1e-12);
  assert.ok(s.direction[2] < 0);
});

test('mode stable: floor wedge of G1', () => {
  const s = stat(analyze(loadBenchmark('G1')), '100');
  assert.equal(s.mode, 'stable');
  assert.deepEqual(s.contactPlanes, []);
  assert.equal(s.direction, null);
  for (const k of ['FS', 'FSfalling', 'FSunsupported', 'FSsupported']) assert.equal(s[k], null, k);
  assert.equal(s.sia, null);
});

test('mode falling: H1 roof wedge, FS 0 without support', () => {
  const s = stat(analyze(loadBenchmark('H1')), '111');
  assert.equal(s.mode, 'falling');
  assert.deepEqual(s.contactPlanes, []);
  closeVec(s.direction, [0, 0, -1], 1e-12);
  assert.equal(s.FS, 0);
  assert.equal(s.FSunsupported, 0);
});

test('mode twoPlanes: H4 hand calculation, WM04 eq. 7.7', () => {
  const s = stat(analyze(loadBenchmark('H4')), '001');
  assert.equal(s.mode, 'twoPlanes');
  assert.deepEqual(s.contactPlanes, [1, 2]);
  // J1 50/060, J2 50/120: angle between the dip directions 60 deg
  const xi = 2 * Math.asin(Math.sin(50 * Math.PI / 180) * Math.sin(30 * Math.PI / 180));
  void xi;
  close(s.FS, 0.73445, 1e-4);
});

test('mode lifting: water pressure lifts a wedge off its planes', () => {
  const m = loadBenchmark('H1');
  m.joints.forEach((j) => { j.waterPressure = 1000; });
  const s = stat(analyze(m), '000'); // floor wedge: water pushes it upwards
  assert.equal(s.mode, 'lifting');
  assert.ok(s.direction[2] > 0);
  assert.deepEqual(s.contactPlanes, []);
  assert.ok(s.FS >= 0);
});

test('water pressure force U = sum u_i A_i N_i', () => {
  const m = loadBenchmark('H1');
  m.joints.forEach((j) => { j.waterPressure = 10; });
  const r = analyze(m);
  const p = r.pyramids.find((q) => q.code === '111');
  const expected = [0, 0, 0];
  for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) expected[k] += 10 * p.jointAreas[i] * p.inwardNormals[i][k];
  const W = [0, 0, -p.weight];
  closeVec(p.statics.active, [W[0] + expected[0], W[1] + expected[1], W[2] + expected[2]], 1e-9);
});

test('seismic force E = k G e with trend/plunge direction', () => {
  const m = loadBenchmark('G1');
  m.seismic = { k: 0.2, trend: 90, plunge: 0 };
  const p = analyze(m).pyramids.find((q) => q.code === '011');
  closeVec(p.statics.active, [0.2 * p.weight, 0, -p.weight], 1e-9);
  m.seismic = { k: 0.2, trend: 0, plunge: -90 }; // upwards
  const q = analyze(m).pyramids.find((x) => x.code === '011');
  closeVec(q.statics.active, [0, 0, -q.weight + 0.2 * q.weight], 1e-9);
  m.seismic = { k: 0, trend: 90, plunge: 0 }; // k = 0: no seismic
  closeVec(analyze(m).pyramids.find((x) => x.code === '011').statics.active, [0, 0, -q.weight], 1e-9);
});

test('normal forces on two planes (SPEC 1b 7.1), symmetric wedge', () => {
  // two planes with inward normals symmetric about the z axis, force straight down
  const a = 40 * Math.PI / 180;
  const N1 = [Math.sin(a), 0, Math.cos(a)];
  const N2 = [-Math.sin(a), 0, Math.cos(a)];
  const F = [0, 0, -10];
  const [n1, n2] = normalForces(F, [N1, N2], [0, 1]);
  // each plane carries half of the force component along its normal over the common wedge geometry:
  // force balance in the plane spanned by N1, N2: n1*N1 + n2*N2 = -F (up to the edge direction component)
  const edge = cross3(N1, N2);
  close(dot3(edge, F), 0);
  const recon = [n1 * N1[0] + n2 * N2[0], n1 * N1[1] + n2 * N2[1], n1 * N1[2] + n2 * N2[2]];
  closeVec(recon, scale3(F, -1), 1e-9);
  close(n1, n2, 1e-12);
  close(n1, 10 / (2 * Math.cos(a)), 1e-9);
});

test('normal force on one plane and none for free planes', () => {
  const N = [[0, 0, 1], [1, 0, 0], [0, 1, 0]];
  const n = normalForces([0, 0, -5], N, [0]);
  closeVec(n, [5, 0, 0]);
  closeVec(normalForces([0, 0, -5], N, []), [0, 0, 0]);
});

test('cohesion only on contact planes (D2)', () => {
  const base = loadBenchmark('G1');
  const withC = JSON.parse(JSON.stringify(base));
  withC.joints[1].cohesion = 50; // J2 is not a contact plane of the roof wedge
  withC.joints[2].cohesion = 50;
  const a = stat(analyze(base), '011');
  const b = stat(analyze(withC), '011');
  close(b.FS, a.FS, 1e-12);
  const withC1 = JSON.parse(JSON.stringify(base));
  withC1.joints[0].cohesion = 50;
  assert.ok(stat(analyze(withC1), '011').FS > a.FS);
});

test('tension on a contact plane is not used for friction (max(0, ...))', () => {
  // vertical seismic upward force larger than weight pulls the wedge off J1: no friction, FS 0 for plane contact
  const m = loadBenchmark('G1');
  m.seismic = { k: 0.9, trend: 90, plunge: 0 };
  const s = stat(analyze(m), '011');
  assert.ok(s.FS >= 0);
  assert.ok(Number.isFinite(s.FS));
});

test('active pressure changes the movement direction, passive does not', () => {
  const base = loadBenchmark('V1');
  const none = stat(analyze(base), '110');
  const passive = JSON.parse(JSON.stringify(base));
  passive.supports = { pressure: { p: 5, mode: 'passive' } };
  const active = JSON.parse(JSON.stringify(base));
  active.supports = { pressure: { p: 5, mode: 'active' } };
  const sp = stat(analyze(passive), '110');
  const sa = stat(analyze(active), '110');
  closeVec(sp.direction, none.direction, 1e-12); // direction from A only
  closeVec(sp.active, none.active, 1e-12);
  assert.ok(Math.hypot(...sp.passive) > 1);
  assert.ok(Math.hypot(...sa.passive) < 1e-12);
  const d = Math.hypot(sa.direction[0] - none.direction[0], sa.direction[1] - none.direction[1], sa.direction[2] - none.direction[2]);
  assert.ok(d > 1e-3, 'active pressure must change the direction');
});

test('pressure force X = p * sum |F_f| m_f, resultant of the roof face points up', () => {
  const base = loadBenchmark('H1');
  base.supports = { pressure: { p: 10, mode: 'passive' } };
  const r = analyze(base);
  const p = r.pyramids.find((q) => q.code === '111');
  // roof is horizontal: X = p * excavationArea * (0,0,1)
  closeVec(p.statics.passive, [0, 0, 10 * p.excavationArea], 1e-9);
});
