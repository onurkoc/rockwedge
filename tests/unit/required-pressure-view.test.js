// Required support pressure in the result view (SPEC_ETAPPE2C 2.5): data without DOM.

import test from 'node:test';
import assert from 'node:assert/strict';
import { pressureOf, pyramidRows, overviewHead, wedgeDetail, requiredPressureText } from '../../app/lib/result-view.js';
import { calculate } from '../../app/lib/calc.js';
import { translate } from '../../app/lib/i18n.js';
import { formatPressure } from '../../app/lib/numbers.js';
import { loadBenchmark } from './helpers.js';

const calcOf = (name, mode) => {
  const model = loadBenchmark(name);
  delete model.expected;
  if (mode) model.analysis = { ...(model.analysis ?? {}), mode };
  return { model, calc: calculate(model) };
};

test('pressureOf: value, stable, unreachable, missing', () => {
  assert.deepEqual(pressureOf({ p: 9.75, reason: null }), { state: 'value', p: 9.75 });
  assert.deepEqual(pressureOf({ p: 0, reason: null }), { state: 'value', p: 0 });
  assert.deepEqual(pressureOf({ p: null, reason: 'stable' }), { state: 'stable', p: null });
  assert.deepEqual(pressureOf({ p: null, reason: 'unreachable' }), { state: 'unreachable', p: null });
  assert.equal(pressureOf(undefined), null);
});

test('H8 (sia): column values, head and detail', () => {
  const { model, calc } = calcOf('H8');
  const rows = pyramidRows(model, calc);
  const w = rows.find((r) => r.code === '011');
  assert.equal(w.requiredPressure.state, 'value');
  assert.ok(Math.abs(w.requiredPressure.p - 9.753507) < 1e-5);
  assert.equal(rows.find((r) => r.code === '100').requiredPressure.state, 'stable');
  const head = overviewHead(model, calc);
  assert.equal(head.mode, 'sia');
  assert.deepEqual({ ...head.requiredPressure, p: +head.requiredPressure.p.toFixed(6) }, { state: 'value', p: 9.753507, code: '011' });
  const d = wedgeDetail(model, calc, '011');
  assert.equal(d.requiredPressure.state, 'value');
  assert.equal(formatPressure(d.requiredPressure.p), '9.75');
});

test('mode characteristic: no column, no head line, no detail field (V4)', () => {
  const { model, calc } = calcOf('V4', 'characteristic');
  assert.equal(overviewHead(model, calc).mode, 'characteristic');
  assert.equal(overviewHead(model, calc).requiredPressure, null);
  for (const r of pyramidRows(model, calc)) if (r.kind === 'wedge') assert.equal(r.requiredPressure, null, r.code);
  for (const r of pyramidRows(model, calc)) if (r.kind === 'wedge') assert.equal(wedgeDetail(model, calc, r.code).requiredPressure, null, r.code);
});

test('P3: a wedge that needs no pressure shows 0; the head names the wedge with the largest pressure', () => {
  const { model, calc } = calcOf('P3');
  const rows = pyramidRows(model, calc);
  assert.deepEqual(rows.find((r) => r.code === '010').requiredPressure, { state: 'value', p: 0 });
  assert.equal(overviewHead(model, calc).requiredPressure.code, '111');
});

test('no result: no head field', () => {
  assert.equal(overviewHead({ analysis: { mode: 'sia' } }, null).requiredPressure, null);
});

test('texts DE and EN', () => {
  for (const lang of ['de', 'en']) {
    for (const key of ['ui.res.col.preq', 'ui.res.preq', 'ui.res.preq.stable', 'ui.res.preq.unreachable', 'ui.res.head.preqWedge']) {
      assert.notEqual(translate(lang, key, { value: 'v', code: '011' }), key, `${lang} ${key}`);
    }
  }
  assert.equal(translate('de', 'ui.res.col.preq'), 'p_erf [kPa]');
  assert.equal(translate('de', 'ui.res.head.preqWedge', { value: '9.75 kPa', code: '011' }), '9.75 kPa (Keil 011)');
  assert.equal(translate('en', 'ui.res.head.preqWedge', { value: '9.75 kPa', code: '011' }), '9.75 kPa (wedge 011)');
});

test('head line (SPEC_ETAPPE2C 11.2): all wedges stable: "none (no wedge in motion)"; a moving wedge with p = 0: "0.00 kPa (wedge ...)"', () => {
  for (const lang of ['de', 'en']) {
    const tr = (key, params) => translate(lang, key, params);
    const none = requiredPressureText({ state: 'value', p: 0, code: null }, tr);
    assert.equal(none, lang === 'de' ? 'keiner (kein Keil in Bewegung)' : 'none (no wedge in motion)');
    assert.ok(!none.includes('kPa'));
    assert.equal(requiredPressureText({ state: 'value', p: 0, code: '010' }, tr), lang === 'de' ? '0.00 kPa (Keil 010)' : '0.00 kPa (wedge 010)');
    assert.equal(requiredPressureText({ state: 'value', p: 9.753507, code: '011' }, tr), lang === 'de' ? '9.75 kPa (Keil 011)' : '9.75 kPa (wedge 011)');
    assert.equal(requiredPressureText({ state: 'unreachable', p: null, code: '011' }, tr), lang === 'de' ? 'nicht erreichbar (Keil 011)' : 'unreachable (wedge 011)');
  }
});

test('a wedge in motion that needs no pressure: the core names it (SPEC_ETAPPE2C 12.1) and the head shows "0.00 kPa (wedge ...)"', () => {
  // H6 with the earthquake force cancelling the weight (water pressure stays): the wedges move on their planes without needing a pressure
  const model = loadBenchmark('H6');
  delete model.expected;
  model.seismic = { k: 1, trend: 0, plunge: -90 };
  model.partialFactors = { G: 1, phi: 1, c: 1, water: 1, bolt: 1, R: 1 };
  const calc = calculate(model);
  const moving = calc.result.pyramids.filter((p) => p.status === 'wedge' && !p.belowMinimum && p.statics.requiredPressure.reason !== 'stable');
  assert.ok(moving.length > 0);
  assert.deepEqual(calc.result.summary.requiredPressure, { p: 0, code: moving[0].code });
  const head = overviewHead(model, calc);
  assert.deepEqual(head.requiredPressure, { state: 'value', p: 0, code: moving[0].code });
  assert.equal(requiredPressureText(head.requiredPressure, (k, p) => translate('de', k, p)), `0.00 kPa (Keil ${moving[0].code})`);
});

test('no wedge in motion at all: the head says "none (no wedge in motion)"', () => {
  const calc = {
    result: {
      summary: { requiredPressure: { p: 0, code: null } },
      pyramids: [
        { code: '000', status: 'wedge', belowMinimum: false, statics: { requiredPressure: { p: null, reason: 'stable' } } },
        { code: '100', status: 'wedge', belowMinimum: false, statics: { requiredPressure: { p: null, reason: 'stable' } } },
        { code: '011', status: 'wedge', belowMinimum: true, statics: { requiredPressure: { p: 3, reason: null } } }, // below the minimum volume: does not count
      ],
    },
  };
  const head = overviewHead({ analysis: { mode: 'sia' } }, calc);
  assert.deepEqual(head.requiredPressure, { state: 'value', p: 0, code: null });
  assert.equal(requiredPressureText(head.requiredPressure, (k, p) => translate('de', k, p)), 'keiner (kein Keil in Bewegung)');
  assert.equal(requiredPressureText(head.requiredPressure, (k, p) => translate('en', k, p)), 'none (no wedge in motion)');
});
