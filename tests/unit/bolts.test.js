import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../../core/index.js';
import { loadBenchmark } from './helpers.js';

const find = (r, code) => r.pyramids.find((p) => p.code === code);
const close = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

function s1(over = {}) {
  const m = loadBenchmark('S1');
  Object.assign(m.supports, over);
  return m;
}

test('S1: bolt on the roof wedge, eta = cos 45 deg, UWTM chapter 7.3', () => {
  const r = analyze(s1());
  const w = find(r, '011');
  const b = w.statics.bolts[0];
  assert.equal(b.id, 'B1');
  assert.equal(b.effective, true);
  close(b.eta, Math.SQRT1_2, 1e-9);
  close(b.force, 98.1 * Math.SQRT1_2, 1e-9);
  assert.deepEqual(b.collarSnapped, [0, 3]);
  assert.ok(b.lengthInWedge > 0 && b.lengthInWedge < 5);
  // UWTM: 0.776 / 0.700 / 0.933
  close(w.statics.FSfalling, 0.776, 6e-4);
  close(w.statics.FSunsupported, 0.7, 6e-4);
  close(w.statics.FSsupported, 0.933, 6e-4);
  close(w.statics.FS, 0.933, 6e-4);
});

test('bolt outside the wedge: not effective, lengthInWedge null, force 0', () => {
  const r = analyze(s1());
  const b = find(r, '100').statics.bolts[0]; // floor wedge, collar in the roof
  assert.equal(b.effective, false);
  assert.equal(b.lengthInWedge, null);
  assert.equal(b.force, 0);
  assert.equal(b.eta, 0);
  assert.deepEqual(find(r, '100').statics.passive, [0, 0, 0]);
});

test('bolt too short: lengthInWedge reported, not effective', () => {
  const r = analyze(s1({ bolts: [{ id: 'B1', collar: [0, 3], direction: 'normal', length: 0.5, capacity: 98.1 }] }));
  const b = find(r, '011').statics.bolts[0];
  assert.equal(b.effective, false);
  assert.ok(b.lengthInWedge > 0.5);
  assert.equal(b.force, 0);
  close(find(r, '011').statics.FS, find(r, '011').statics.FSunsupported, 1e-12);
});

test('boltEfficiency none: eta = 1', () => {
  const r = analyze(s1({ boltEfficiency: 'none' }));
  const b = find(r, '011').statics.bolts[0];
  assert.equal(b.eta, 1);
  close(b.force, 98.1, 1e-9);
});

test('collar on a corner with direction "normal" uses the normalised sum of the edge normals', () => {
  const m = s1({ bolts: [{ id: 'B1', collar: [1.5, 3], direction: 'normal', length: 5, capacity: 100 }] });
  const r = analyze(m);
  assert.equal(r.valid, true);
  const b = find(r, '011').statics.bolts[0];
  assert.deepEqual(b.collarSnapped, [1.5, 3]);
  // direction (1,1)/sqrt2 in the section; verify through an explicit direction giving the same result
  const m2 = s1({ bolts: [{ id: 'B1', collar: [1.5, 3], direction: [1, 1], length: 5, capacity: 100 }] });
  const b2 = find(analyze(m2), '011').statics.bolts[0];
  assert.equal(b2.eta, b.eta);
  assert.equal(b2.effective, b.effective);
});

test('collar is snapped to the outline and reported', () => {
  const r = analyze(s1({ bolts: [{ id: 'B1', collar: [0, 3.02], direction: 'normal', length: 5, capacity: 100 }] }));
  assert.equal(r.valid, true);
  assert.deepEqual(find(r, '011').statics.bolts[0].collarSnapped, [0, 3]);
});

test('SPEC_ETAPPE1B 15 (1.2): axial position is the thickest point of the wedge along the bolt line', () => {
  const r = analyze(s1());
  const w = find(r, '011');
  const { h, v, u } = r.frame;
  const bolt = w.statics.bolts[0];
  const D = r.section.diameter;
  // brute force: scan the axis line, t(s) = length in the wedge of the bolt line (direction [0, 1], S1 roof)
  const bDir = [0, 1].map((x) => x);
  const b3 = [0, 1, 2].map((k) => bDir[0] * h[k] + bDir[1] * v[k]);
  const tOf = (s) => {
    const x0 = [0, 1, 2].map((k) => bolt.collarSnapped[0] * h[k] + bolt.collarSnapped[1] * v[k] + s * u[k]);
    const rel = x0.map((c, k) => c - w.apexGlobal[k]);
    let t = Infinity;
    for (let i = 0; i < 3; i++) {
      const n = w.inwardNormals[i];
      if (n[0] * rel[0] + n[1] * rel[1] + n[2] * rel[2] < -1e-7 * D) return null; // not inside the cone (a little slack for the point at the edge of the range)
      const nb = n[0] * b3[0] + n[1] * b3[1] + n[2] * b3[2];
      if (nb < 0) t = Math.min(t, -(n[0] * rel[0] + n[1] * rel[1] + n[2] * rel[2]) / nb);
    }
    return t;
  };
  let tBest = -1;
  const [lo, hi] = w.axialRange;
  for (let k = 0; k <= 20000; k++) {
    const t = tOf(lo - 1 + ((hi - lo + 2) * k) / 20000);
    if (t !== null && t > tBest) tBest = t;
  }
  assert.ok(tBest > 0);
  const t = tOf(bolt.axialPosition);
  assert.ok(t !== null, 'axialPosition lies in the hit range');
  assert.ok(t >= tBest - 1e-3, `t(s_b) = ${t} vs scan maximum ${tBest}`);
  close(bolt.lengthInWedge, t, 1e-9);
});

test('H7: falling roof wedge, 500 kN bolt, FS = T/G; short bolt B2 ends inside the wedge', () => {
  const r = analyze(loadBenchmark('H7'));
  const w = find(r, '111');
  assert.equal(w.statics.mode, 'falling');
  const [b1, b2] = w.statics.bolts;
  assert.equal(b1.effective, true);
  assert.equal(b2.effective, false);
  assert.ok(b2.lengthInWedge > 2.5);
  close(w.statics.FS, 500 / (26 * w.volume), 1e-9);
  close(b1.eta, 1, 1e-12);
});

test('stable wedge: eta 0 for all bolts', () => {
  const m = loadBenchmark('H7');
  const w = find(analyze(m), '000');
  assert.equal(w.statics.mode, 'stable');
  for (const b of w.statics.bolts) { assert.equal(b.eta, 0); assert.equal(b.force, 0); }
});

test('bolt force is passive and does not change the movement direction', () => {
  const none = loadBenchmark('S1');
  delete none.supports;
  const a = find(analyze(none), '011').statics;
  const b = find(analyze(s1()), '011').statics;
  for (let i = 0; i < 3; i++) close(a.direction[i], b.direction[i], 1e-12);
  for (let i = 0; i < 3; i++) close(a.active[i], b.active[i], 1e-12);
  assert.ok(Math.hypot(...b.passive) > 1);
});

test('SPEC 1b 8.2 (1.1): collar must lie on the excavation face of the wedge (V4 without pressure)', () => {
  const m = loadBenchmark('V4');
  delete m.supports.pressure;
  const r = analyze(m);
  assert.equal(r.valid, true);
  // roof wedge: crown is on its excavation face
  const roof = find(r, '111').statics.bolts[0];
  assert.equal(roof.effective, true);
  assert.ok(roof.lengthInWedge > 0);
  // side wedges: the crown lies inside their cone (condition 2) but not on their excavation face
  for (const code of ['001', '110']) {
    const w = find(r, code);
    const b = w.statics.bolts[0];
    // the cone of the wedge contains the crown at some axial position (hit range of SPEC_ETAPPE1B 15 (1.2) not empty) ...
    let s1 = -Infinity;
    let s2 = Infinity;
    for (let i = 0; i < 3; i++) {
      const n = w.inwardNormals[i];
      const ci = [0, 1, 2].reduce((a, k) => a + n[k] * (5 * r.frame.v[k] - w.apexGlobal[k]), 0);
      const ki = [0, 1, 2].reduce((a, k) => a + n[k] * r.frame.u[k], 0);
      if (Math.abs(ki) < 1e-12) assert.ok(ci >= -1e-9 * r.section.diameter, code);
      else if (ki > 0) s1 = Math.max(s1, (-1e-9 * r.section.diameter - ci) / ki);
      else s2 = Math.min(s2, (-1e-9 * r.section.diameter - ci) / ki);
    }
    assert.ok(s1 <= s2, `${code}: crown must lie in the cone (range ${s1} to ${s2})`);
    // ... but not on its excavation face: the bolt does not start in the wedge, no axial position
    assert.equal(b.axialPosition, null, code);
    assert.equal(b.effective, false, code);
    assert.equal(b.lengthInWedge, null, code);
    assert.equal(b.eta, 0, code);
    assert.equal(b.force, 0, code);
  }
});

test('SPEC 1b 8.2 (1.1): collar on a corner, only one adjacent edge visible from the apex: bolt acts', () => {
  // H2: J2 is parallel to the axis, so the corner lines of the section touch the cones of the wedges
  // at the end of their visible chain (for a generic axis the corner lies in the cone only at one point).
  const m = loadBenchmark('H2');
  m.supports = { bolts: [{ id: 'B1', collar: [3, 0], direction: 'normal', length: 30, capacity: 100 }] };
  const r = analyze(m);
  assert.equal(r.valid, true);
  const bolt = (code) => find(r, code).statics.bolts[0];
  // right wedge 010: trace apex, (3,0), (3,4): only the right wall is visible, the bottom edge is not
  assert.deepEqual(find(r, '010').trace.slice(1).map((p) => p.map((x) => Math.round(x * 100) / 100)), [[3, 0], [3, 4]]);
  assert.equal(bolt('010').effective, true);
  assert.ok(bolt('010').lengthInWedge !== null);
  // floor wedge 000: only the bottom edge is visible at this corner
  assert.equal(bolt('000').effective, true);
  // left wedge and roof wedge do not see the corner at all
  for (const code of ['101', '111']) {
    assert.equal(bolt(code).effective, false, code);
    assert.equal(bolt(code).lengthInWedge, null, code);
  }
});
