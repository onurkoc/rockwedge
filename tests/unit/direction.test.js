// U10 (SPEC_ETAPPE2A chapter 10): vector -> trend/plunge (8.5).

import test from 'node:test';
import assert from 'node:assert/strict';
import { vectorToTrendPlunge, formatTrendPlunge, formatDirection, formatAxis } from '../../app/lib/direction.js';
import { analyze } from '../../core/index.js';
import { loadBenchmark } from './helpers.js';

const near = (a, b) => Math.abs(a - b) < 1e-9;

test('U10 (0,1,0) -> 0/0, (1,0,0) -> 90/0, (0,0,-1) -> 0/90, (1,1,-sqrt2) -> 45/45', () => {
  const cases = [[[0, 1, 0], 0, 0], [[1, 0, 0], 90, 0], [[0, 0, -1], 0, 90], [[1, 1, -Math.SQRT2], 45, 45]];
  for (const [w, trend, plunge] of cases) {
    const d = vectorToTrendPlunge(w);
    assert.ok(near(d.trend, trend) && near(d.plunge, plunge), `${w}: ${JSON.stringify(d)}`);
  }
});

test('U10 more directions: all quadrants, upwards, pole, zero vector', () => {
  const t = (w) => vectorToTrendPlunge(w);
  assert.ok(near(t([0, -1, 0]).trend, 180));
  assert.ok(near(t([-1, 0, 0]).trend, 270));
  assert.ok(near(t([-1, -1, 0]).trend, 225));
  assert.ok(near(t([0, 0, 1]).plunge, -90));
  assert.equal(t([0, 0, 1]).trend, 0);
  assert.equal(t([0, 0, -5]).trend, 0);
  assert.ok(near(t([0, 5, 5]).plunge, -45));
  assert.ok(near(t([10, 0, -10]).plunge, 45));
  assert.equal(t([0, 0, 0]), null);
  assert.equal(t(null), null);
  assert.equal(t([1, 'a', 2]), null);
  assert.equal(t([NaN, 0, 0]), null);
  // no minus zero
  assert.ok(Object.is(t([1, 0, 0]).plunge, 0));
  assert.ok(Object.is(t([0, 1, 0]).trend, 0));
  // scale does not matter
  const a = t([1e-9, 2e-9, -3e-9]);
  const b = t([1, 2, -3]);
  assert.ok(near(a.trend, b.trend) && near(a.plunge, b.plunge));
  // trend in [0, 360)
  for (let k = 0; k < 360; k += 7) {
    const r = k * Math.PI / 180;
    const d = t([Math.sin(r), Math.cos(r), -0.3]);
    assert.ok(d.trend >= 0 && d.trend < 360 && near(d.trend, k), `${k}: ${d.trend}`);
  }
});

test('U10 the axis vector of the core gives back trend and plunge of the axis', () => {
  const r = analyze(loadBenchmark('L1')); // axis 180/15
  const d = vectorToTrendPlunge(r.frame.u);
  assert.ok(near(d.trend, 180) && near(d.plunge, 15));
  const shaft = analyze(loadBenchmark('V5')); // plunge 90
  assert.ok(near(vectorToTrendPlunge(shaft.frame.u).plunge, 90));
});

test('format "ttt/pp"', () => {
  assert.equal(formatTrendPlunge(120, 10), '120/10');
  assert.equal(formatTrendPlunge(0, 0), '000/00');
  assert.equal(formatTrendPlunge(5.4, 90), '005/90');
  assert.equal(formatTrendPlunge(359.6, 0), '000/00');
  assert.equal(formatTrendPlunge(10, -30), '010/-30');
  assert.equal(formatTrendPlunge(NaN, 0), '');
  assert.equal(formatDirection([0, 0, 0]), '–');
  assert.equal(formatDirection([1, 1, -Math.SQRT2]), '045/45');
});

test('directions are three-digit / two-digit everywhere (SPEC_ETAPPE2A 14.8): summary of the axis', () => {
  assert.equal(formatAxis({ trend: 0, plunge: 90 }), '000/90');
  assert.equal(formatAxis({ trend: 120, plunge: 10 }), '120/10');
  assert.equal(formatAxis({ trend: 5, plunge: 0 }), '005/00');
  assert.equal(formatAxis({ trend: null, plunge: 10 }), '');
  assert.equal(formatAxis(undefined), '');
});
