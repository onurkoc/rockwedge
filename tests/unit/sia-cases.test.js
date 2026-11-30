// U11 (SPEC_ETAPPE2A 10, 8.3): statics.sia.cases lists all checked cases; the other fields keep their values.

import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../../core/index.js';
import { loadBenchmark } from './helpers.js';

const wedge011 = (name) => analyze(loadBenchmark(name)).pyramids.find((p) => p.code === '011');

// values of governing, Ed, Rd, dRd, utilisation as they were before the change (core/statics.js without `cases`)
const BEFORE = {
  H6: { governing: 'unsupported', Ed: 62.048620049119556, Rd: 56.86856338252436, dRd: 0, utilisation: 1.2001970507840494, ok: false },
  H8: { governing: 'supported', Ed: 63.21083843234728, Rd: 15.683193065499573, dRd: 36.33333333333332, utilisation: 1.249453684344002, ok: false },
};

for (const name of ['H6', 'H8']) {
  test(`U11 ${name}: governing, Ed, Rd, dRd, utilisation, ok unchanged`, () => {
    const { cases, ...rest } = wedge011(name).statics.sia;
    assert.deepEqual(rest, BEFORE[name]);
    assert.ok(Array.isArray(cases));
  });
}

test('U11 H8: three cases in the order falling, unsupported, supported; the minimum of the utilisations is `utilisation`', () => {
  const sia = wedge011('H8').statics.sia;
  assert.deepEqual(sia.cases.map((c) => c.name), ['falling', 'unsupported', 'supported']);
  for (const c of sia.cases) assert.deepEqual(Object.keys(c), ['name', 'Ed', 'Rd', 'dRd', 'utilisation']);
  const min = Math.min(...sia.cases.map((c) => (c.utilisation === null ? Infinity : c.utilisation)));
  assert.equal(min, sia.utilisation);
  const governing = sia.cases.find((c) => c.name === sia.governing);
  assert.deepEqual([governing.Ed, governing.Rd, governing.dRd, governing.utilisation], [sia.Ed, sia.Rd, sia.dRd, sia.utilisation]);
});

test('U11 H6: sliding wedge, three cases (falling has mu = infinity: null); tie of unsupported and supported: the earlier one governs', () => {
  const sia = wedge011('H6').statics.sia;
  assert.deepEqual(sia.cases.map((c) => c.name), ['falling', 'unsupported', 'supported']);
  assert.equal(sia.cases[0].utilisation, null); // denominator 0 - 0 <= 0
  assert.equal(sia.cases[1].utilisation, sia.utilisation);
  assert.equal(sia.cases[2].utilisation, sia.utilisation);
  assert.equal(sia.governing, 'unsupported');
});

test('U11 falling wedge: one case; characteristic mode and stable wedge: no sia', () => {
  const m = loadBenchmark('H7');
  m.analysis = { ...(m.analysis ?? {}), mode: 'sia' };
  const falling = analyze(m).pyramids.find((p) => p.statics && (p.statics.mode === 'falling' || p.statics.mode === 'lifting'));
  assert.ok(falling, 'H7 has a falling wedge');
  assert.equal(falling.statics.sia.cases.length, 1);
  assert.equal(falling.statics.sia.cases[0].name, 'falling');
  assert.equal(falling.statics.sia.governing, 'falling');
  for (const p of analyze(loadBenchmark('H1')).pyramids) if (p.statics) assert.equal(p.statics.sia, null);
});
