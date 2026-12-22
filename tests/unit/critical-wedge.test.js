// Order 21 (SPEC_ETAPPE2A chapter 17): U28 summary of the joints, U29 / U30 critical wedge, U31 colour mark of FS and utilisation.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { formatJoints } from '../../app/lib/direction.js';
import { criticalWedge, criticalWedgeText, pyramidRows } from '../../app/lib/result-view.js';
import { calculate } from '../../app/lib/calc.js';
import { translate } from '../../app/lib/i18n.js';
import { BENCH_DIR, loadBenchmark } from './helpers.js';

// ---------- U28 ----------

const JOINTS = [{ dip: 65, dipDirection: 30 }, { dip: 70, dipDirection: 150 }, { dip: 40, dipDirection: 270 }];

test('U28 summary of the joints: dip direction / dip, "–" for a joint with a missing value', () => {
  assert.equal(formatJoints(JOINTS), '030/65 · 150/70 · 270/40');
  assert.equal(formatJoints([JOINTS[0], { dip: null, dipDirection: 150 }, JOINTS[2]]), '030/65 · – · 270/40');
  assert.equal(formatJoints([JOINTS[0], { dip: 70 }, JOINTS[2]]), '030/65 · – · 270/40');
  assert.equal(formatJoints([{ dip: 7, dipDirection: 5 }]), '005/07');
  assert.equal(formatJoints([null, { dip: '65', dipDirection: 30 }]), '– · –');
  assert.equal(formatJoints(undefined), '');
});

// ---------- U29 ----------

const fsWedge = (code, FS, over = {}) => ({ code, status: 'wedge', belowMinimum: false, zone: 'roof', volume: 1, weight: 26, statics: { mode: 'falling', contactPlanes: [], FS, sia: null, bolts: [] }, ...over });
const siaWedge = (code, utilisation, over = {}) => fsWedge(code, null, { statics: { mode: 'falling', contactPlanes: [], FS: null, sia: { utilisation, ok: utilisation !== null && utilisation <= 1 }, bolts: [] }, ...over });
const stable = (code) => fsWedge(code, null, { statics: { mode: 'stable', contactPlanes: [], FS: null, sia: null, bolts: [] } });
const calcWith = (...pyramids) => ({ result: { pyramids } });
const pick = (c) => c && { code: c.code, value: c.value, others: c.others };

test('U29 characteristic: the lowest FS of the wedges in motion', () => {
  assert.deepEqual(pick(criticalWedge(calcWith(fsWedge('001', 1.5), fsWedge('010', 0.4), fsWedge('111', 0.9)))), { code: '010', value: 0.4, others: 0 });
  // stable wedges, wedges below the minimum, unbounded pyramids and pyramids without a wedge do not count
  assert.deepEqual(pick(criticalWedge(calcWith(stable('000'), { code: '001', status: 'none' }, { code: '010', status: 'unbounded' }, fsWedge('011', 0.1, { belowMinimum: true }), fsWedge('100', 1.2)))), { code: '100', value: 1.2, others: 0 });
});

test('U29 equal values: the first in the order of the codes, the others are counted; the values are not rounded', () => {
  assert.deepEqual(pick(criticalWedge(calcWith(fsWedge('111', 0), fsWedge('100', 0.5), fsWedge('011', 0), fsWedge('101', 0)))), { code: '011', value: 0, others: 2 });
  assert.deepEqual(pick(criticalWedge(calcWith(fsWedge('011', 0.50004), fsWedge('100', 0.50001)))), { code: '100', value: 0.50001, others: 0 });
});

test('U29 sia: the largest utilisation, null (infinite) is the largest', () => {
  const c = criticalWedge(calcWith(siaWedge('001', 0.8), siaWedge('010', 1.3)));
  assert.deepEqual(pick(c), { code: '010', value: 1.3, others: 0 });
  assert.equal(c.kind, 'sia');
  assert.equal(c.ok, false);
  const inf = criticalWedge(calcWith(siaWedge('001', 50), siaWedge('010', null), siaWedge('111', null)));
  assert.deepEqual(pick(inf), { code: '010', value: null, others: 1 });
  assert.equal(inf.infinite, true);
  assert.equal(criticalWedge(calcWith(siaWedge('001', 0.8))).ok, true);
});

test('U29 no wedge in motion, no result', () => {
  assert.deepEqual(criticalWedge(calcWith(stable('000'))), { code: null });
  assert.equal(criticalWedge(null), null);
  assert.equal(criticalWedge({ result: null }), null);
});

test('U29 text of the line, German and English', () => {
  const model = { joints: [{ id: 'J1' }, { id: 'J2' }, { id: 'J3' }] };
  const text = (lang, ...p) => {
    const x = criticalWedgeText(model, criticalWedge(calcWith(...p)), lang);
    return `${x.label}: ${x.before}${x.wedge}${x.after}`;
  };
  const zone = (lang) => translate(lang, 'zone.roof');
  assert.equal(text('de', fsWedge('111', 0)), `Kleinster FS: 0.000 (Keil 111, ${zone('de')}, fällt)`);
  assert.equal(text('en', fsWedge('111', 0), fsWedge('011', 0)), `Lowest FS: 0.000 (wedge 011, ${zone('en')}, ${translate('en', 'motion.falling')}) and 1 more`);
  assert.equal(text('de', siaWedge('011', 1.2494)), `Grösste Ausnutzung μ: 1.249, nicht erfüllt (Keil 011, ${zone('de')}, fällt)`);
  assert.equal(text('de', siaWedge('011', null), siaWedge('111', null), siaWedge('110', 0.4)), `Grösste Ausnutzung μ: ∞, nicht erfüllt (Keil 011, ${zone('de')}, fällt) und 1 weitere`);
  const none = criticalWedgeText({ analysis: { mode: 'sia' } }, { code: null }, 'de');
  assert.deepEqual(none, { label: 'Grösste Ausnutzung μ', before: '– (kein Keil in Bewegung)', wedge: '', after: '' });
  assert.equal(criticalWedgeText({}, { code: null }, 'en').before, '– (no wedge in motion)');
});

// ---------- U30 ----------

test('U30 benchmarks: the critical wedge has the extreme value of the wedges in motion', () => {
  let checked = 0;
  for (const file of readdirSync(BENCH_DIR).filter((f) => f.endsWith('.json'))) {
    const calc = calculate(loadBenchmark(file.replace(/_.*$/, '')));
    const moving = calc.result.pyramids.filter((p) => p.status === 'wedge' && !p.belowMinimum && p.statics.mode !== 'stable');
    const c = criticalWedge(calc);
    if (moving.length === 0) {
      assert.equal(c.code, null, file);
      continue;
    }
    const values = moving.map((p) => (p.statics.sia ? p.statics.sia.utilisation ?? Infinity : p.statics.FS));
    const extreme = moving[0].statics.sia ? Math.max(...values) : Math.min(...values);
    assert.equal(c.infinite ? Infinity : c.value, extreme, file);
    assert.equal(c.code, moving[values.indexOf(extreme)].code, file);
    assert.equal(c.others, values.filter((v) => v === extreme).length - 1, file);
    checked++;
  }
  assert.ok(checked > 0);
});

test('U30 a hidden wedge still counts: the box "visible" is not a parameter of the calculation', () => {
  const model = loadBenchmark('V3');
  const calc = calculate(model);
  assert.equal(pyramidRows(model, calc, { hidden: new Set(['011']) }).find((r) => r.code === '011').visible, false);
  assert.deepEqual(pick(criticalWedge(calc)), { code: '011', value: 0, others: 1 });
});

// ---------- U31 ----------

test('U31 colour mark: class of 6.3 at the limits, the same for both settings of "Colour", none for a stable wedge', () => {
  const mark = (p, colorMode) => pyramidRows({}, calcWith(p), { colorMode }).find((r) => r.code === p.code).mark;
  for (const colorMode of ['code', 'fs']) {
    assert.deepEqual(mark(fsWedge('011', 0.9999), colorMode), { colorVar: '--class-1', text: 'FS < 1.0' });
    assert.deepEqual(mark(fsWedge('011', 1.0), colorMode), { colorVar: '--class-2', text: 'FS 1.0 – 1.1' });
    assert.deepEqual(mark(fsWedge('011', 2.0), colorMode), { colorVar: '--class-7', text: 'FS ≥ 2.0' });
    assert.deepEqual(mark(siaWedge('011', null), colorMode), { colorVar: '--class-1', text: 'μ > 1.0' });
    assert.deepEqual(mark(siaWedge('011', 1.0), colorMode), { colorVar: '--class-2', text: 'μ 0.9 – 1.0' });
    assert.deepEqual(mark(siaWedge('011', 0.5), colorMode), { colorVar: '--class-7', text: 'μ ≤ 0.5' });
    assert.equal(mark(stable('000'), colorMode), null);
    assert.deepEqual(mark(fsWedge('011', 0.8, { belowMinimum: true }), colorMode), { colorVar: '--class-1', text: 'FS < 1.0' });
  }
});
