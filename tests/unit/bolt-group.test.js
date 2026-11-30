// Bolts of one wedge in one cross-section (SPEC_ETAPPE1B 16 (1.3)): common section s_w, choice by m*, effect per bolt.

import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../../core/index.js';
import { commonSection } from '../../core/statics.js';
import { loadBenchmark } from './helpers.js';

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b} (tol ${tol})`);
const find = (r, code) => r.pyramids.find((p) => p.code === code);

/** A bolt hit as locateBolt returns it: range [s1, s2] and t(s) = min of lines alpha + beta*s. */
function hit(s1, s2, lines) {
  return { s1, s2, lines, t: (s) => Math.max(0, Math.min(...lines.map((l) => l.alpha + l.beta * s))) };
}
const flat = (t) => [{ alpha: t, beta: 0 }]; // constant thickness t
const roof = (peak, height) => [{ alpha: height - peak, beta: 1 }, { alpha: height + peak, beta: -1 }]; // maximum `height` at s = peak
const TOL = 1e-9;

test('commonSection: no bolt gives null', () => {
  assert.equal(commonSection([], TOL), null);
});

test('commonSection: one bolt is the thickest point along the bolt (15)', () => {
  const r = commonSection([hit(-10, 10, roof(2, 4))], TOL);
  close(r.sw, 2);
  assert.deepEqual(r.members, [0]);
});

test('commonSection: two bolts with a common range, s_w at the maximum of the smaller length', () => {
  // t_A has its maximum 4 at s = 2, t_B its maximum 3 at s = 1: m = min(t_A, t_B) is largest where they cross
  const a = hit(-10, 10, roof(2, 4));
  const b = hit(-10, 10, roof(1, 3));
  const r = commonSection([a, b], TOL);
  assert.deepEqual(r.members, [0, 1]);
  // t_A = min(2 + s, 6 - s), t_B = min(2 + s, 4 - s): m = min(2 + s, 4 - s) peaks at s = 1 (m = 3), not at the maximum of t_A (s = 2)
  close(r.sw, 1, 1e-9);
  close(Math.min(a.t(r.sw), b.t(r.sw)), 3, 1e-9);
});

test('commonSection: plateau of m takes its middle', () => {
  const r = commonSection([hit(0, 10, [{ alpha: 0, beta: 1 }, { alpha: 6, beta: 0 }, { alpha: 20, beta: -1 }]), hit(2, 8, flat(9))], TOL);
  // m = min(t_A, 9) on R = [2, 8]: t_A = 6 on s >= 6 and s <= 14, rising before: plateau 6..8
  close(r.sw, 7);
});

test('commonSection: separate hit ranges, the bolt with the larger m* is chosen', () => {
  const r = commonSection([hit(0, 1, flat(1)), hit(3, 4, flat(5))], TOL);
  assert.deepEqual(r.members, [1]);
  close(r.sw, 3.5);
});

test('commonSection: more bolts in a common range win over a thicker single bolt (k*)', () => {
  const r = commonSection([hit(0, 5, flat(1)), hit(0, 5, flat(1)), hit(8, 9, flat(50))], TOL);
  assert.deepEqual(r.members, [0, 1]);
  close(r.sw, 2.5);
});

test('commonSection: equal m* takes the set with the smaller start of R', () => {
  const r = commonSection([hit(5, 6, flat(2)), hit(0, 1, flat(2))], TOL);
  assert.deepEqual(r.members, [1]);
  close(r.sw, 0.5);
});

test('commonSection: bolts with touching ranges share their end point', () => {
  const r = commonSection([hit(0, 2, roof(1, 3)), hit(2, 4, roof(3, 3))], TOL);
  assert.equal(r.members.length, 2);
  close(r.sw, 2);
});

test('A2: three bolts in one cross-section s_w = 0.198 m, all effective at wedge 011, FS 0.822 (SPEC_ETAPPE1B 16)', () => {
  const r = analyze(loadBenchmark('A2'));
  const w = find(r, '011');
  const [b1, b2, b3] = w.statics.bolts;
  for (const b of [b1, b2, b3]) {
    assert.equal(b.effective, true, b.id);
    close(b.axialPosition, 0.198, 0.001);
  }
  close(b1.axialPosition, b2.axialPosition);
  close(b1.axialPosition, b3.axialPosition);
  close(b1.lengthInWedge, 0.782, 0.002);
  close(b2.lengthInWedge, 1.602, 0.002);
  close(b3.lengthInWedge, 0.782, 0.002);
  close(b1.force, 74.35, 0.05);
  close(b2.force, 54.70, 0.05);
  close(b3.force, 52.21, 0.05);
  close(w.statics.FS, 0.822, 0.0005);
  // B3 is 0.95 m long: longer than 0.782 m in the common section; at its own thickest point (1.042 m) it would not reach
  assert.ok(0.95 > b3.lengthInWedge && 0.95 < 1.042);
});

test('A2: the bolts of every other wedge, if they start in it, share one position', () => {
  const r = analyze(loadBenchmark('A2'));
  for (const p of r.pyramids) {
    if (!p.statics) continue;
    const pos = p.statics.bolts.map((b) => b.axialPosition).filter((x) => x !== null);
    for (const x of pos) close(x, pos[0], 1e-12);
  }
});

test('A1 and H7 are unchanged by the common section (one bolt; both bolts at one collar)', () => {
  const a1 = find(analyze(loadBenchmark('A1')), '011').statics.bolts[0];
  close(a1.axialPosition, 0.293, 0.001);
  close(a1.lengthInWedge, 0.898, 0.001);
  const h7 = find(analyze(loadBenchmark('H7')), '111').statics.bolts;
  assert.equal(h7[1].effective, false);
  close(h7[1].lengthInWedge, 3.0, 0.01);
});
