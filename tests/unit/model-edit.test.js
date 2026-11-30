// Rules of SPEC_ETAPPE2A 5.1 for changes of the model by the input, paths of errors (5.4) and the calculation (7).

import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../../app/lib/model-edit.js';
import { parseNumber } from '../../app/lib/numbers.js';
import { SECTIONS, sectionForPath, pathCandidates, countBySection } from '../../app/lib/paths.js';
import { calculate, messageCount, SLOW_MS } from '../../app/lib/calc.js';
import { createNewModel } from '../../app/lib/model-io.js';
import { validateModel } from '../../core/index.js';
import { loadBenchmark } from './helpers.js';

const num = (text) => parseNumber(text);
const fresh = () => createNewModel('de');

test('empty required field: null in the model, the core reports it; unreadable text: null', () => {
  const m = fresh();
  E.setNumber(m, ['axis', 'trend'], num(''));
  assert.equal(m.axis.trend, null);
  assert.deepEqual(validateModel(m).errors.map((e) => [e.code, e.path]), [['E_AXIS_INVALID', 'axis.trend']]);
  E.setNumber(m, ['axis', 'trend'], num('12,5'));
  assert.equal(m.axis.trend, 12.5);
  E.setNumber(m, ['axis', 'trend'], num('abc'));
  assert.equal(m.axis.trend, null);
  E.setNumber(m, ['rock', 'unitWeight'], num(''));
  assert.equal(m.rock.unitWeight, null);
});

test('empty field with a default of the core: removed from the model', () => {
  const m = fresh();
  E.setJointNumber(m, 0, 'cohesion', num('15'), true);
  assert.equal(m.joints[0].cohesion, 15);
  E.setJointNumber(m, 0, 'cohesion', num(''), true);
  assert.ok(!('cohesion' in m.joints[0]));
  E.setJointNumber(m, 1, 'waterPressure', num(''), true);
  assert.ok(!('waterPressure' in m.joints[1]));
  E.setNumber(m, ['analysis', 'arcMaxAngle'], num(''), { optional: true });
  E.setNumber(m, ['analysis', 'minVolume'], num(''), { optional: true });
  assert.deepEqual(m.analysis, { mode: 'characteristic' });
  assert.equal(validateModel(m).valid, true); // the core uses its defaults
  // unreadable text is null, not removed (an error is shown)
  E.setJointNumber(m, 0, 'cohesion', num('x'), true);
  assert.equal(m.joints[0].cohesion, null);
  assert.equal(validateModel(m).errors[0].code, 'E_JOINT_STRENGTH');
  assert.deepEqual(E.DEFAULTS.partialFactors, { phi: 1.2, c: 1.5, G: 1.0, water: 1.0, R: 1.1, bolt: 1.35 });
});

test('joint id: empty removes the field (the core uses J1, J2, J3)', () => {
  const m = fresh();
  E.setJointId(m, 0, 'Hauptkluft');
  assert.equal(m.joints[0].id, 'Hauptkluft');
  E.setJointId(m, 0, '');
  assert.ok(!('id' in m.joints[0]));
});

test('name and description: description removed when empty', () => {
  const m = fresh();
  E.setText(m, ['meta', 'description'], 'Test');
  assert.equal(m.meta.description, 'Test');
  E.setText(m, ['meta', 'description'], '', { removeWhenEmpty: true });
  assert.ok(!('description' in m.meta));
  E.setText(m, ['meta', 'name'], '');
  assert.equal(m.meta.name, '');
});

test('section table: cells, empty bulge, insert, delete, minimum of two corners', () => {
  const m = fresh(); // [[-5,0],[5,0],[5,4,1],[-5,4]]
  E.setSectionCell(m, 0, 0, num('-6'));
  assert.deepEqual(m.section[0], [-6, 0]);
  E.setSectionCell(m, 0, 2, num('0,5'));
  assert.deepEqual(m.section[0], [-6, 0, 0.5]);
  E.setSectionCell(m, 0, 2, num(''));
  assert.deepEqual(m.section[0], [-6, 0]); // empty bulge: no third value
  E.setSectionCell(m, 2, 2, num(''));
  assert.deepEqual(m.section[2], [5, 4]);
  E.setSectionCell(m, 1, 1, num(''));
  assert.deepEqual(m.section[1], [5, null]);
  E.setSectionCell(m, 1, 1, num('0'));
  E.insertSectionRow(m, 1);
  assert.equal(m.section.length, 5);
  assert.deepEqual(m.section[2], [null, null]);
  assert.equal(validateModel(m).errors[0].path, 'section[2]');
  assert.equal(E.deleteSectionRow(m, 2), true);
  assert.equal(E.deleteSectionRow(m, 0), true);
  assert.equal(E.deleteSectionRow(m, 0), true);
  assert.equal(m.section.length, 2);
  assert.equal(E.deleteSectionRow(m, 0), false);
  assert.equal(m.section.length, 2);
  E.replaceSection(m, [[1, 2, 1], [3, 4, 1]]);
  assert.deepEqual(m.section, [[1, 2, 1], [3, 4, 1]]);
});

test('seismic switch: the object leaves the model, the values stay in the session and return', () => {
  const m = fresh();
  const stash = E.createStash();
  E.setSeismicOn(m, true, stash);
  // first time in the session: empty (null), the core reports the error until the values are entered (SPEC_ETAPPE2A 14.7)
  assert.deepEqual(m.seismic, { k: null, trend: null, plunge: null });
  assert.deepEqual(validateModel(m).errors.map((e) => [e.code, e.path]), [
    ['E_SEISMIC_INVALID', 'seismic.k'], ['E_SEISMIC_INVALID', 'seismic.trend'], ['E_SEISMIC_INVALID', 'seismic.plunge'],
  ]);
  E.setNumber(m, ['seismic', 'k'], num('0.1'));
  E.setNumber(m, ['seismic', 'trend'], num('120'));
  E.setNumber(m, ['seismic', 'plunge'], num('0'));
  E.setSeismicOn(m, false, stash);
  assert.ok(!('seismic' in m));
  E.setSeismicOn(m, true, stash);
  assert.deepEqual(m.seismic, { k: 0.1, trend: 120, plunge: 0 });
  // a new session starts without the values
  const m2 = fresh();
  E.setSeismicOn(m2, true, E.createStash());
  assert.deepEqual(m2.seismic, { k: null, trend: null, plunge: null });
  assert.equal(validateModel(m).valid, true);
});

test('pressure switch and mode; supports removed when neither pressure nor bolt', () => {
  const m = fresh();
  const stash = E.createStash();
  E.setPressureOn(m, true, stash);
  assert.deepEqual(m.supports, { pressure: { p: null, mode: 'passive' } }); // p empty, mode "passive" (SPEC_ETAPPE2A 14.7)
  assert.deepEqual(validateModel(m).errors.map((e) => [e.code, e.path]), [['E_PRESSURE_INVALID', 'supports.pressure.p']]);
  E.setNumber(m, ['supports', 'pressure', 'p'], num('50'));
  E.setPressureMode(m, 'active');
  E.setPressureOn(m, false, stash);
  assert.ok(!('supports' in m));
  E.setPressureOn(m, true, stash);
  assert.deepEqual(m.supports.pressure, { p: 50, mode: 'active' });
  E.addBolt(m);
  E.setPressureOn(m, false, stash);
  assert.ok('supports' in m && !('pressure' in m.supports)); // the bolt keeps supports
  E.deleteBolt(m, 0);
  assert.ok(!('supports' in m));
});

test('bolts: smallest free id, defaults 4 m and 100 kN, like the last bolt, delete', () => {
  const m = fresh();
  assert.equal(E.addBolt(m), 0);
  assert.deepEqual(m.supports.bolts[0], { id: 'B1', collar: [null, null], direction: 'normal', length: 4, capacity: 100 });
  E.setBoltNumber(m, 0, 'length', num('6'));
  E.setBoltNumber(m, 0, 'capacity', num('250'));
  E.addBolt(m);
  assert.equal(m.supports.bolts[1].id, 'B2');
  assert.equal(m.supports.bolts[1].length, 6);
  assert.equal(m.supports.bolts[1].capacity, 250);
  E.deleteBolt(m, 0); // B1 is free again
  assert.equal(E.nextBoltId(m.supports.bolts), 'B1');
  E.addBolt(m);
  assert.deepEqual(m.supports.bolts.map((b) => b.id), ['B2', 'B1']);
  assert.equal(E.nextBoltId([{ id: 'B1' }, { id: 'B3' }]), 'B2');
  assert.equal(E.nextBoltId(undefined), 'B1');
});

test('bolt id: empty or used twice is not accepted (APP_BOLT_ID_INVALID), the model stays', () => {
  const m = fresh();
  E.addBolt(m);
  E.addBolt(m);
  assert.deepEqual(E.setBoltId(m, 1, ''), { ok: false, code: 'APP_BOLT_ID_INVALID' });
  assert.deepEqual(E.setBoltId(m, 1, '   '), { ok: false, code: 'APP_BOLT_ID_INVALID' });
  assert.deepEqual(E.setBoltId(m, 1, 'B1'), { ok: false, code: 'APP_BOLT_ID_INVALID' });
  assert.equal(m.supports.bolts[1].id, 'B2');
  assert.deepEqual(E.setBoltId(m, 1, 'Anker Nord'), { ok: true, oldId: 'B2' });
  assert.equal(m.supports.bolts[1].id, 'Anker Nord');
  assert.deepEqual(E.setBoltId(m, 1, 'Anker Nord'), { ok: true, oldId: 'Anker Nord' }); // its own id is fine
});

test('bolt direction: dX, dY stay in the session when switching to "normal"', () => {
  const m = fresh();
  const stash = E.createStash();
  E.addBolt(m);
  E.setBoltDirectionKind(m, 0, 'vector', stash);
  assert.deepEqual(m.supports.bolts[0].direction, [null, null]);
  E.setBoltVector(m, 0, 0, num('0.3'));
  E.setBoltVector(m, 0, 1, num('1'));
  E.setBoltDirectionKind(m, 0, 'normal', stash);
  assert.equal(m.supports.bolts[0].direction, 'normal');
  E.setBoltDirectionKind(m, 0, 'vector', stash);
  assert.deepEqual(m.supports.bolts[0].direction, [0.3, 1]);
  E.setBoltCollar(m, 0, 0, num('0'));
  E.setBoltCollar(m, 0, 1, num('4'));
  assert.deepEqual(m.supports.bolts[0].collar, [0, 4]);
  E.setBoltEfficiency(m, 'none');
  assert.equal(m.supports.boltEfficiency, 'none');
});

test('mode: partial factors leave the model in characteristic and return in sia', () => {
  const m = fresh();
  const stash = E.createStash();
  E.setMode(m, 'sia', stash);
  assert.equal(m.analysis.mode, 'sia');
  assert.ok(!('partialFactors' in m)); // nothing entered: nothing added
  E.setFactor(m, 'phi', num('1.3'));
  E.setFactor(m, 'R', num('1,2'));
  assert.deepEqual(m.partialFactors, { phi: 1.3, R: 1.2 });
  E.setMode(m, 'characteristic', stash);
  assert.ok(!('partialFactors' in m));
  E.setMode(m, 'sia', stash);
  assert.deepEqual(m.partialFactors, { phi: 1.3, R: 1.2 });
  E.setFactor(m, 'phi', num(''));
  E.setFactor(m, 'R', num(''));
  assert.ok(!('partialFactors' in m)); // all defaults: object removed
  E.setFactor(m, 'c', num('x'));
  assert.deepEqual(m.partialFactors, { c: null });
  assert.equal(validateModel(m).errors[0].code, 'E_FACTORS_INVALID');
});

test('every edit of a benchmark model keeps it a valid object for the core (no throw)', () => {
  for (const name of ['V4', 'H8', 'L1']) {
    const m = loadBenchmark(name);
    delete m.expected;
    const stash = E.createStash();
    E.setSeismicOn(m, true, stash);
    E.setPressureOn(m, true, stash);
    E.addBolt(m);
    E.insertSectionRow(m, 0);
    E.setMode(m, 'sia', stash);
    assert.doesNotThrow(() => calculate(m));
  }
});

// ---------- paths ----------

test('paths: area of an error path', () => {
  const cases = {
    'meta.name': 'project', 'axis.trend': 'axis', 'axis.plunge': 'axis', section: 'section', 'section[2]': 'section',
    joints: 'joints', 'joints[1].friction': 'joints', 'joints[0].id': 'joints', 'rock.unitWeight': 'rock', 'seismic.k': 'seismic',
    'supports.pressure.p': 'pressure', 'supports.pressure': 'pressure', 'supports.bolts[0].id': 'bolts', 'supports.bolts[2]': 'bolts',
    'supports.bolts': 'bolts', 'supports.boltEfficiency': 'bolts', supports: 'bolts', 'analysis.mode': 'analysis',
    'analysis.arcMaxAngle': 'analysis', 'partialFactors.phi': 'partialFactors',
  };
  for (const [path, id] of Object.entries(cases)) assert.equal(sectionForPath(path), id, path);
  assert.equal(sectionForPath(''), null);
  assert.equal(sectionForPath(undefined), null);
  assert.equal(sectionForPath('unknown.field'), null);
  assert.ok(SECTIONS.includes('pressure') && SECTIONS.length === 10);
});

test('paths: candidates from the exact path to the enclosing ones', () => {
  assert.deepEqual(pathCandidates('supports.bolts[0].id'), ['supports.bolts[0].id', 'supports.bolts[0]', 'supports.bolts', 'supports']);
  assert.deepEqual(pathCandidates('section[2]'), ['section[2]', 'section']);
  assert.deepEqual(pathCandidates('axis.trend'), ['axis.trend', 'axis']);
  assert.deepEqual(pathCandidates('joints'), ['joints']);
  assert.deepEqual(pathCandidates(''), []);
});

test('paths: errors per area', () => {
  const c = countBySection([{ path: 'axis.trend' }, { path: 'axis.plunge' }, { path: 'section[1]' }, { path: '' }, { path: 'supports.bolts[0].id' }]);
  assert.equal(c.axis, 2);
  assert.equal(c.section, 1);
  assert.equal(c.bolts, 1);
  assert.equal(c.joints, 0);
});

// ---------- calculation ----------

test('calculate: valid model gives a result and the time, invalid gives errors and no result', () => {
  const ok = calculate(loadBenchmark('V3'));
  assert.equal(ok.kind, 'computed');
  assert.ok(ok.ms >= 0 && ok.ms < 5000);
  assert.equal(ok.result.pyramids.length, 8);
  assert.equal(ok.slow, ok.ms > SLOW_MS);
  assert.deepEqual(ok.errors, []);
  const m = loadBenchmark('V3');
  m.joints[0].dip = 95;
  const bad = calculate(m);
  assert.equal(bad.kind, 'invalid');
  assert.equal(bad.result, null);
  assert.deepEqual(bad.errors.map((e) => [e.code, e.path]), [['E_JOINT_INVALID', 'joints[0].dip']]);
  assert.equal(messageCount(bad), 1);
  assert.equal(calculate(null).kind, 'invalid');
});

test('calculate: warnings and notes of the core come through, E_INTERNAL is "internal"', () => {
  const w = calculate(loadBenchmark('V6')); // joint parallel to the axis
  assert.deepEqual(w.warnings.map((x) => x.code), ['W_JOINT_PARALLEL_AXIS']);
  assert.equal(messageCount(w), 1);
  const n = calculate(loadBenchmark('H8'));
  assert.deepEqual(n.notes, ['N_SIA_BOLT_GZ2']);
  const m = loadBenchmark('G1');
  Object.defineProperty(m, 'axis', { enumerable: true, get() { throw new Error('boom'); } });
  const i = calculate(m);
  assert.equal(i.kind, 'internal');
  assert.equal(i.errors[0].code, 'E_INTERNAL');
  assert.equal(i.result, null);
});

test('calculate: the result belongs to the model: a changed model gives a different result', () => {
  const m = loadBenchmark('G1');
  const a = calculate(m).result.pyramids.find((p) => p.code === '011').volume;
  m.axis = { trend: 10, plunge: 0 };
  const b = calculate(m).result.pyramids.find((p) => p.code === '011').volume;
  assert.notEqual(a, b);
});

test('placeBolt: collar and direction "normal" (best position of "Optimise bolt"), the rest of the bolt stays', async () => {
  const { placeBolt } = await import('../../app/lib/model-edit.js');
  const m = { supports: { bolts: [{ id: 'B1', collar: [1, 2], direction: [3, 4], length: 4, capacity: 100 }, { id: 'B2', collar: [0, 0], direction: 'normal', length: 2, capacity: 50 }] } };
  placeBolt(m, 0, 5.5, 6.5);
  assert.deepEqual(m.supports.bolts[0], { id: 'B1', collar: [5.5, 6.5], direction: 'normal', length: 4, capacity: 100 });
  assert.deepEqual(m.supports.bolts[1], { id: 'B2', collar: [0, 0], direction: 'normal', length: 2, capacity: 50 });
});
