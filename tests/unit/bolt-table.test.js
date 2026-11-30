// Table "Bolts" in the overview and the reasons in the detail (SPEC_ETAPPE2B 12.6): data without DOM.

import test from 'node:test';
import assert from 'node:assert/strict';
import { boltRows, boltReason, wedgeDetail } from '../../app/lib/result-view.js';
import { translate } from '../../app/lib/i18n.js';
import { calculate } from '../../app/lib/calc.js';
import { loadBenchmark } from './helpers.js';

const calcOf = (name) => {
  const model = loadBenchmark(name);
  delete model.expected;
  return { model, calc: calculate(model) };
};

test('A1: B1 acts in wedge 011 with 74.3 kN, no other wedge', () => {
  const { model, calc } = calcOf('A1');
  const rows = boltRows(model, calc);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, 'B1');
  assert.equal(rows[0].length, 4);
  assert.equal(rows[0].capacity, 100);
  assert.deepEqual(rows[0].wedges.map((w) => w.code), ['011']);
  assert.ok(Math.abs(rows[0].wedges[0].force - 74.35) < 0.05);
});

test('H7: B1 acts in the falling wedge, B2 (too short) in none', () => {
  const { model, calc } = calcOf('H7');
  const rows = boltRows(model, calc);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0].wedges.map((w) => w.code), ['111']);
  assert.deepEqual(rows[1].wedges, []);
});

test('no bolts or no result: no rows', () => {
  const { model, calc } = calcOf('G1');
  assert.deepEqual(boltRows(model, calc), []);
  const bad = loadBenchmark('A1');
  bad.axis.plunge = 120;
  assert.deepEqual(boltRows(bad, calculate(bad)), []);
});

test('reasons: does not start in the wedge, too short with the length in the wedge, no movement', () => {
  const h7 = calcOf('H7');
  const roof = wedgeDetail(h7.model, h7.calc, '111');
  assert.equal(roof.bolts[0].reason, null);
  assert.equal(roof.bolts[1].reason, 'tooShort');
  assert.ok(roof.bolts[1].lengthInWedge > 2.5);
  const stable = wedgeDetail(h7.model, h7.calc, '000');
  for (const b of stable.bolts) {
    if (b.effective) assert.equal(b.reason, 'noMotion');
    else assert.ok(['notInWedge', 'tooShort'].includes(b.reason));
  }
  const a1 = calcOf('A1');
  const acting = wedgeDetail(a1.model, a1.calc, '011');
  assert.equal(acting.bolts[0].reason, null);
  assert.ok(Number.isFinite(acting.bolts[0].axialPosition));
  // the other wedges of A1 that exist: the bolt does not start in them
  for (const code of ['000', '001', '010', '100', '101', '110', '111']) {
    const d = wedgeDetail(a1.model, a1.calc, code);
    if (!d) continue;
    assert.equal(d.bolts[0].reason, boltReason(d.bolts[0]));
    assert.notEqual(d.bolts[0].reason, null, code);
    if (d.bolts[0].reason === 'notInWedge') assert.equal(d.bolts[0].axialPosition, null, code);
  }
});

test('boltReason covers the four cases', () => {
  assert.equal(boltReason({ lengthInWedge: null, effective: false, force: 0 }), 'notInWedge');
  assert.equal(boltReason({ lengthInWedge: 3, effective: false, force: 0 }), 'tooShort');
  assert.equal(boltReason({ lengthInWedge: 3, effective: true, force: 0 }), 'noMotion');
  assert.equal(boltReason({ lengthInWedge: 3, effective: true, force: 10 }), null);
});

test('texts of the reasons and the table exist in DE and EN', () => {
  for (const lang of ['de', 'en']) {
    for (const key of ['ui.res.why.notInWedge', 'ui.res.why.noMotion', 'ui.res.bt.none', 'ui.res.bt.wedges', 'ui.res.boltAxial']) assert.notEqual(translate(lang, key), key, `${lang} ${key}`);
    assert.match(translate(lang, 'ui.res.why.tooShort', { t: '1.23' }), /1\.23/);
  }
  assert.equal(translate('de', 'ui.res.bt.none'), 'in keinem Keil wirksam');
  assert.equal(translate('de', 'ui.res.why.notInWedge'), 'setzt nicht im Keil an');
});
