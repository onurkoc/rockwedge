// Position of a bolt along the axis (SPEC_ETAPPE1B 15 (1.2)): hit range, thickest point, length in the wedge.

import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../../core/index.js';
import { locateBolt } from '../../core/statics.js';
import { loadBenchmark } from './helpers.js';

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b} (tol ${tol})`);
const find = (r, code) => r.pyramids.find((p) => p.code === code);

test('locateBolt: maximum on a segment gives its middle (plateau)', () => {
  // t_a = 2 + s, t_b = 4, t_c = 8 - s; hit range [-2, 8]; plateau t = 4 on [2, 4]
  const hit = locateBolt([2, 4, 8], [1, 0, -1], [-1, -1, -1], 1e-9, [-100, 100]);
  close(hit.s1, -2, 1e-8);
  close(hit.s2, 8, 1e-8);
  close(hit.sb, 3, 1e-8);
  close(hit.tAus, 4, 1e-8);
});

test('locateBolt: maximum at a single break point', () => {
  // t_a = 2 + s, t_b = 10 - s: maximum 6 at s = 4
  const hit = locateBolt([2, 10, 1], [1, -1, 0], [-1, -1, 0], 1e-9, [-100, 100]);
  close(hit.sb, 4, 1e-9);
  close(hit.tAus, 6, 1e-9);
});

test('locateBolt: maximum at the end of the range', () => {
  // t_a = 2 + s rises to the end of the range at s = 3 (the third plane stops it)
  const hit = locateBolt([2, 3, 0], [1, 0, 1], [-1, 0, 0], 1e-9, [-100, 100]);
  // range: 2 + s >= 0 -> s >= -2 ; c3 + s >= 0 -> s >= 0 ; no upper bound -> cut at the bounds
  close(hit.s1, 0, 1e-8);
  close(hit.s2, 100, 1e-8);
  close(hit.sb, 100, 1e-8);
});

test('locateBolt: empty range gives null (no hit)', () => {
  assert.equal(locateBolt([-5, 1, 1], [0, 1, -1], [-1, -1, -1], 1e-9, [-1, 1]), null);
  // conditions c + s k >= 0 with s >= 3 and s <= 1
  assert.equal(locateBolt([-3, 1, 1], [1, 0, -1], [-1, 0, 0], 1e-9, [-1, 1]), null);
});

test('locateBolt: no plane in front of the bolt gives tAus null', () => {
  const hit = locateBolt([1, 1, 1], [1, -1, 0], [1, 0, 0.5], 1e-9, [-1, 1]);
  close(hit.s1, -1, 1e-8);
  close(hit.s2, 1, 1e-8);
  close(hit.sb, 0, 1e-8);
  assert.equal(hit.tAus, null);
});

test('A1: bolt at the edge of wedge 011: hit range about -0.44 to 1.05 m, t_aus about 0.90 m, effective', () => {
  const r = analyze(loadBenchmark('A1'));
  assert.equal(r.valid, true);
  const w = find(r, '011');
  const b = w.statics.bolts[0];
  assert.equal(b.effective, true);
  close(b.lengthInWedge, 0.9, 0.01);
  close(b.eta, 0.7435, 1e-3);
  close(b.force, 74.35, 0.05);
  assert.ok(b.axialPosition > -0.44 && b.axialPosition < 1.05);
  // hit range from the inward normals, as in SPEC_ETAPPE1B 15 (1.2)
  const { h, v, u } = r.frame;
  const D = r.section.diameter;
  let s1 = -Infinity;
  let s2 = Infinity;
  for (const n of w.inwardNormals) {
    const dot = (p) => n[0] * p[0] + n[1] * p[1] + n[2] * p[2];
    const x = [0, 1, 2].map((k) => b.collarSnapped[0] * h[k] + b.collarSnapped[1] * v[k] - w.apexGlobal[k]);
    const c = dot(x);
    const k = dot(u);
    if (k > 0) s1 = Math.max(s1, (-1e-9 * D - c) / k);
    else if (k < 0) s2 = Math.min(s2, (-1e-9 * D - c) / k);
  }
  close(s1, -0.44, 0.01);
  close(s2, 1.05, 0.01);
  // the other wedges: the bolt does not act on them
  for (const p of r.pyramids) {
    if (p.code === '011' || !p.statics) continue;
    assert.equal(p.statics.bolts[0].effective, false, p.code);
  }
});

test('H7: bolt B2 stays ineffective, t_aus = 3.0 m (SPEC_ETAPPE1B 15 (1.2))', () => {
  const r = analyze(loadBenchmark('H7'));
  const w = find(r, '111');
  const b2 = w.statics.bolts[1];
  assert.equal(b2.effective, false);
  close(b2.lengthInWedge, 3.0, 0.01);
  assert.ok(Number.isFinite(b2.axialPosition));
});

test('a bolt that does not start in the wedge has axialPosition null and length null', () => {
  const r = analyze(loadBenchmark('A1'));
  for (const p of r.pyramids) {
    if (!p.statics) continue;
    const b = p.statics.bolts[0];
    if (b.lengthInWedge === null) assert.equal(b.axialPosition, null, p.code);
    else assert.ok(Number.isFinite(b.axialPosition), p.code);
  }
});
