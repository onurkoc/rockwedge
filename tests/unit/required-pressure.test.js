// Required support pressure in mode sia (SPEC_ETAPPE2C 2): U19, closed formula for P1, the search over the linear pieces.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { analyze } from '../../core/index.js';
import { smallestPressure } from '../../core/statics.js';
import { loadBenchmark, BENCH_DIR } from './helpers.js';

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b} (tol ${tol})`);
const files = readdirSync(BENCH_DIR).filter((f) => f.endsWith('.json')).sort();
const modelOf = (file) => {
  const m = JSON.parse(readFileSync(path.join(BENCH_DIR, file), 'utf8'));
  delete m.expected;
  return m;
};
const withPressure = (m, p) => ({ ...m, supports: { ...(m.supports ?? {}), pressure: { p, mode: 'passive' } } });
const asSia = (m) => ({ ...m, analysis: { ...(m.analysis ?? {}), mode: 'sia' } });
const asCharacteristic = (m) => ({ ...m, analysis: { ...(m.analysis ?? {}), mode: 'characteristic' } });

test('smallestPressure: the first point of a rising line; p = 0 when g(0) >= 0; no root gives null', () => {
  close(smallestPressure([{ g: (p) => -10 + 2 * p, kinks: [] }]), 5);
  assert.equal(smallestPressure([{ g: (p) => 3 - p, kinks: [] }]), 0);
  assert.equal(smallestPressure([{ g: (p) => -1 - p, kinks: [] }]), null);
  assert.equal(smallestPressure([{ g: () => -1, kinks: [] }]), null);
});

test('smallestPressure: kinks; the smallest p over the cases; flat piece before the kink', () => {
  // g = -4 for p <= 2, then rising with slope 3: root at 2 + 4/3
  const kinked = { g: (p) => -4 + 3 * Math.max(0, p - 2), kinks: [2] };
  close(smallestPressure([kinked]), 2 + 4 / 3);
  // a second case that crosses zero earlier wins
  close(smallestPressure([kinked, { g: (p) => -1 + p, kinks: [] }]), 1);
  // a case that is already satisfied at a kink of another case: that kink
  close(smallestPressure([{ g: (p) => (p < 2 ? -1 : 1), kinks: [] }, { g: (p) => -5 + 2.5 * p, kinks: [2] }]), 2, 1e-6);
});

for (const file of files) {
  const model = modelOf(file);
  const sia = model.analysis && model.analysis.mode === 'sia';
  if (!sia) {
    test(`${file}: mode characteristic: no field requiredPressure (U19)`, () => {
      const r = analyze(model);
      assert.equal(r.valid, true);
      for (const p of r.pyramids) if (p.statics) assert.ok(!('requiredPressure' in p.statics), p.code);
      assert.ok(!('requiredPressure' in r.summary));
    });
  }
}

// U19: for every benchmark, in its own mode or (the characteristic ones) switched to sia
for (const file of files) {
  const base = modelOf(file);
  const model = asSia(base);
  test(`${file}: U19 mu(p_req) = 1, mu(p_req - 1e-6) > 1 (mode sia)`, () => {
    const r = analyze(model);
    assert.equal(r.valid, true, JSON.stringify(r.errors));
    for (const p of r.pyramids) {
      if (p.status !== 'wedge') continue;
      const rp = p.statics.requiredPressure;
      assert.ok(rp, `${p.code} has requiredPressure`);
      if (rp.reason === 'stable') {
        assert.equal(rp.p, null);
        assert.equal(p.statics.mode, 'stable');
        continue;
      }
      if (rp.reason === 'unreachable') {
        assert.equal(rp.p, null);
        continue;
      }
      assert.equal(rp.reason, null);
      assert.ok(rp.p >= 0 && Number.isFinite(rp.p), `${p.code} p ${rp.p}`);
      const at = analyze(withPressure(model, rp.p)).pyramids.find((q) => q.code === p.code).statics;
      if (rp.p > 0) {
        close(at.sia.utilisation, 1, 1e-9);
        // a little less pressure: the proof fails (mu > 1, or null = infinite)
        const below = analyze(withPressure(model, Math.max(0, rp.p - 1e-6))).pyramids.find((q) => q.code === p.code).statics;
        assert.ok(below.sia.utilisation === null || below.sia.utilisation > 1, `${p.code} mu below = ${below.sia.utilisation}`);
      } else {
        // p_req = 0: the proof holds without pressure (an input pressure is not needed)
        const none = analyze({ ...model, supports: { ...(model.supports ?? {}), pressure: undefined } }).pyramids.find((q) => q.code === p.code).statics;
        assert.ok(none.sia.utilisation !== null && none.sia.utilisation <= 1 + 1e-12, `${p.code} mu(0) = ${none.sia.utilisation}`);
      }
    }
  });
}

test('the benchmarks in mode sia have wedges that need a pressure (U19 is not empty)', () => {
  let positive = 0;
  for (const file of files) {
    const r = analyze(asSia(modelOf(file)));
    positive += r.pyramids.filter((p) => p.status === 'wedge' && p.statics.requiredPressure.p > 0).length;
  }
  assert.ok(positive >= 20, `only ${positive} wedges with p_req > 0`);
});

test('P1: p_req = |A_d| / (-X1 . s0) = 26 kPa (closed formula, falling wedge without bolts)', () => {
  const model = modelOf('P1_sia_falling.json');
  const r = analyze(model);
  const w = r.pyramids.find((p) => p.code === '111');
  assert.equal(w.statics.mode, 'falling');
  // |A_d|: the design weight (no water, no earthquake); X1: the force of 1 kPa on the excavation face
  const A = w.statics.active;
  const nA = Math.hypot(...A);
  const X1 = analyze(withPressure(model, 1)).pyramids.find((p) => p.code === '111').statics.passive;
  const s0 = w.statics.direction;
  const closed = nA / -(X1[0] * s0[0] + X1[1] * s0[1] + X1[2] * s0[2]);
  close(closed, 26, 1e-9);
  close(w.statics.requiredPressure.p, closed, 1e-9);
  close(r.summary.requiredPressure.p, closed, 1e-9);
  assert.equal(r.summary.requiredPressure.code, '111');
});

test('an input pressure is replaced: p_req does not depend on it; an active one is not part of A (P3)', () => {
  const model = modelOf('P3_sia_pressure_given.json');
  const base = analyze(model).pyramids.map((p) => (p.statics ? p.statics.requiredPressure.p : undefined));
  for (const pressure of [undefined, { p: 5, mode: 'passive' }, { p: 500, mode: 'passive' }, { p: 20, mode: 'active' }]) {
    const r = analyze({ ...model, supports: { ...model.supports, pressure } });
    const got = r.pyramids.map((p) => (p.statics ? p.statics.requiredPressure.p : undefined));
    got.forEach((x, i) => {
      if (x === null || base[i] === null) assert.equal(x, base[i]);
      else if (x !== undefined) close(x, base[i], 1e-9 * Math.max(1, base[i]));
    });
  }
});

test('summary.requiredPressure: the largest p over the wedges that are not below the minimum volume; H6/H8/P2', () => {
  for (const [file, code] of [['H6_sia.json', '011'], ['H8_sia_bolt.json', '011'], ['P2_sia_two_planes.json', '111'], ['P3_sia_pressure_given.json', '111']]) {
    const r = analyze(modelOf(file));
    const ps = r.pyramids.filter((p) => p.status === 'wedge' && !p.belowMinimum && p.statics.requiredPressure.p !== null).map((p) => p.statics.requiredPressure.p);
    assert.equal(r.summary.requiredPressure.p, Math.max(...ps), file);
    assert.equal(r.summary.requiredPressure.code, code, file);
  }
});

test('mode characteristic: the same models show no field, also when they are switched', () => {
  for (const file of files) {
    const r = analyze(asCharacteristic(modelOf(file)));
    assert.ok(!('requiredPressure' in r.summary), file);
    for (const p of r.pyramids) if (p.statics) assert.ok(!('requiredPressure' in p.statics), `${file} ${p.code}`);
  }
});

test('the bolts act in the required pressure: the bolt of H8 lowers it', () => {
  const m = modelOf('H8_sia_bolt.json');
  const withBolts = analyze(m).pyramids.find((p) => p.code === '011').statics.requiredPressure.p;
  const without = analyze({ ...m, supports: { ...m.supports, bolts: [] } }).pyramids.find((p) => p.code === '011').statics.requiredPressure.p;
  assert.ok(withBolts < without, `${withBolts} < ${without}`);
});

// SPEC_ETAPPE2C 12.1: summary.requiredPressure.code
import { summarizeRequiredPressure } from '../../core/index.js';

const wedge = (code, rp, extra = {}) => ({ code, status: 'wedge', belowMinimum: false, statics: { requiredPressure: rp }, ...extra });

test('summary code: the largest p_req; equal p_req (also all 0): the first in the order of the codes', () => {
  assert.deepEqual(summarizeRequiredPressure([wedge('000', { p: 1, reason: null }), wedge('011', { p: 7, reason: null }), wedge('100', { p: 3, reason: null })]), { p: 7, code: '011' });
  assert.deepEqual(summarizeRequiredPressure([wedge('001', { p: 4, reason: null }), wedge('110', { p: 4, reason: null })]), { p: 4, code: '001' });
  assert.deepEqual(summarizeRequiredPressure([wedge('010', { p: 0, reason: null }), wedge('011', { p: 0, reason: null })]), { p: 0, code: '010' });
});

test('summary code: stable wedges do not count; all stable gives p 0 and code null', () => {
  assert.deepEqual(summarizeRequiredPressure([wedge('000', { p: null, reason: 'stable' }), wedge('100', { p: 2, reason: null })]), { p: 2, code: '100' });
  assert.deepEqual(summarizeRequiredPressure([wedge('000', { p: null, reason: 'stable' }), wedge('100', { p: null, reason: 'stable' })]), { p: 0, code: null });
  assert.deepEqual(summarizeRequiredPressure([]), { p: 0, code: null });
});

test('summary code: a wedge below the minimum volume and other statuses do not count', () => {
  assert.deepEqual(summarizeRequiredPressure([wedge('000', { p: 99, reason: null }, { belowMinimum: true }), { code: '001', status: 'none' }, wedge('010', { p: 1, reason: null })]), { p: 1, code: '010' });
  assert.deepEqual(summarizeRequiredPressure([wedge('000', { p: null, reason: 'unreachable' }, { belowMinimum: true }), wedge('010', { p: 1, reason: null })]), { p: 1, code: '010' });
});

test('summary code: unreachable gives p null and the code of the first such wedge', () => {
  assert.deepEqual(summarizeRequiredPressure([wedge('000', { p: 5, reason: null }), wedge('011', { p: null, reason: 'unreachable' }), wedge('110', { p: null, reason: 'unreachable' })]), { p: null, code: '011' });
});

test('summary code in the core: moving wedge with p 0 is named; all stable gives code null; mode characteristic has no field', () => {
  const m = modelOf('H6_sia.json');
  m.seismic = { k: 1, trend: 0, plunge: -90 };
  m.partialFactors = { G: 1, phi: 1, c: 1, water: 1, bolt: 1, R: 1 };
  const moving = analyze(m);
  assert.equal(moving.summary.requiredPressure.p, 0);
  assert.ok(['000', '001', '010', '011', '100', '101', '110', '111'].includes(moving.summary.requiredPressure.code));
  assert.equal(moving.pyramids.find((p) => p.code === moving.summary.requiredPressure.code).statics.requiredPressure.reason, null);
  const stable = JSON.parse(JSON.stringify(m));
  stable.joints.forEach((j) => { j.waterPressure = 0; });
  assert.deepEqual(analyze(stable).summary.requiredPressure, { p: 0, code: null });
  assert.ok(!('requiredPressure' in analyze(asCharacteristic(stable)).summary));
});

test('summary code: the real benchmarks name the wedge with the largest p_req (H6, H8, P1, P2, P3)', () => {
  for (const [file, code] of [['H6_sia.json', '011'], ['H8_sia_bolt.json', '011'], ['P1_sia_falling.json', '111'], ['P2_sia_two_planes.json', '111'], ['P3_sia_pressure_given.json', '111']]) {
    assert.equal(analyze(modelOf(file)).summary.requiredPressure.code, code, file);
  }
});
