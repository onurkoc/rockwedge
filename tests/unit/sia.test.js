import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../../core/index.js';
import { loadBenchmark } from './helpers.js';

const find = (r, code) => r.pyramids.find((p) => p.code === code);
const close = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);
const rad = Math.PI / 180;

test('H6 hand calculation: E_d = G sin a, R_d = (G cos a - u A) tan(phi)/1.2 + c A/1.5, mu = E_d/(R_d/1.1)', () => {
  const r = analyze(loadBenchmark('H6'));
  const w = find(r, '011');
  const s = w.statics.sia;
  assert.equal(s.governing, 'unsupported');
  const Gw = w.weight;
  const A = w.jointAreas[0];
  const Ed = Gw * Math.sin(45 * rad);
  const Rd = (Gw * Math.cos(45 * rad) - 5 * A) * Math.tan(35 * rad) / 1.2 + (10 * A) / 1.5;
  close(s.Ed, Ed, 1e-9);
  close(s.Rd, Rd, 1e-9);
  close(s.dRd, 0, 1e-12);
  close(s.utilisation, Ed / (Rd / 1.1), 1e-9);
  assert.equal(s.ok, false);
  assert.equal(w.statics.FS, null);
  assert.equal(w.statics.FSunsupported, null);
  assert.equal(w.statics.FSsupported, null);
  assert.equal(w.statics.FSfalling, null);
});

test('stable wedge: no check in mode sia', () => {
  const w = find(analyze(loadBenchmark('H6')), '100');
  assert.equal(w.statics.mode, 'stable');
  assert.equal(w.statics.sia, null);
});

test('falling wedge without support: utilisation null (infinite), not ok', () => {
  const m = loadBenchmark('H1');
  m.analysis.mode = 'sia';
  const s = find(analyze(m), '111').statics.sia;
  assert.equal(s.governing, 'falling');
  assert.equal(s.utilisation, null);
  assert.equal(s.ok, false);
  assert.equal(s.Rd, 0);
});

test('H8: bolt force uses T/gamma_M, bolt effect outside gamma_R, case "supported" governs', () => {
  const r = analyze(loadBenchmark('H8'));
  const w = find(r, '011');
  const s = w.statics.sia;
  assert.equal(s.governing, 'supported');
  close(w.statics.bolts[0].force, (98.1 / 1.35) * Math.SQRT1_2, 1e-9);
  close(s.utilisation, 1.2495, 1e-4);
  assert.equal(s.ok, false);
  // dRd = -P_d . s = T_d * eta (bolt along -s component)
  assert.ok(s.dRd > 0);
});

test('design value check can be satisfied (ok true) with a strong bolt', () => {
  const m = loadBenchmark('H8');
  m.supports.bolts[0].capacity = 1000;
  const s = find(analyze(m), '011').statics.sia;
  assert.equal(s.ok, true);
  assert.ok(s.utilisation < 1);
});

test('partial factors: defaults and custom values', () => {
  const base = loadBenchmark('H6');
  const def = find(analyze(base), '011').statics.sia.utilisation;
  const explicit = JSON.parse(JSON.stringify(base));
  explicit.partialFactors = { phi: 1.2, c: 1.5, G: 1.0, water: 1.0, R: 1.1, bolt: 1.35 };
  close(find(analyze(explicit), '011').statics.sia.utilisation, def, 1e-12);
  const strict = JSON.parse(JSON.stringify(base));
  strict.partialFactors = { R: 1.3 };
  assert.ok(find(analyze(strict), '011').statics.sia.utilisation > def);
  const gw = JSON.parse(JSON.stringify(base));
  gw.partialFactors = { G: 1.35 };
  assert.ok(find(analyze(gw), '011').statics.sia.utilisation !== def);
});

test('active pressure in mode sia is used as given (design value, SPEC 1b D7)', () => {
  const m = loadBenchmark('V1');
  m.analysis.mode = 'sia';
  m.supports = { pressure: { p: 5, mode: 'passive' } };
  const r = analyze(m);
  const w = find(r, '110');
  const base = JSON.parse(JSON.stringify(m));
  base.partialFactors = { phi: 1.2, c: 1.5, G: 1, water: 1, R: 1.1, bolt: 5 }; // bolt factor irrelevant without bolts
  const w2 = find(analyze(base), '110');
  close(w.statics.passive[0], w2.statics.passive[0], 1e-12);
  // X is p * sum(F_f m_f), independent of all partial factors
  const m3 = JSON.parse(JSON.stringify(m));
  m3.partialFactors = { phi: 2, c: 2, G: 2, water: 2, R: 2, bolt: 2 };
  const w3 = find(analyze(m3), '110');
  for (let i = 0; i < 3; i++) close(w3.statics.passive[i], w.statics.passive[i], 1e-12);
});

test('notes: only in mode sia, once each', () => {
  const h8 = analyze(loadBenchmark('H8'));
  assert.deepEqual(h8.notes, ['N_SIA_BOLT_GZ2']);
  const m = loadBenchmark('V4');
  m.analysis.mode = 'sia';
  assert.deepEqual(analyze(m).notes, ['N_SIA_PRESSURE_DESIGN', 'N_SIA_BOLT_GZ2']);
  m.supports.pressure.p = 0;
  assert.deepEqual(analyze(m).notes, ['N_SIA_BOLT_GZ2']);
  m.analysis.mode = 'characteristic';
  m.supports.pressure.p = 50;
  assert.deepEqual(analyze(m).notes, []);
  const h6 = analyze(loadBenchmark('H6'));
  assert.deepEqual(h6.notes, []);
});
