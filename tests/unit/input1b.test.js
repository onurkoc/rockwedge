import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateModel, analyze } from '../../core/index.js';
import { validModel, codes } from './helpers.js';

const bolt = (over = {}) => ({ id: 'B1', collar: [0, 3], direction: 'normal', length: 4, capacity: 100, ...over });
const withBolts = (bolts, extra = {}) => validModel({ supports: { bolts, ...extra } });

test('E_JOINT_STRENGTH', () => {
  const j = (patch, drop) => {
    const m = validModel();
    m.joints[0] = { ...m.joints[0], ...patch };
    if (drop) delete m.joints[0][drop];
    return m;
  };
  assert.deepEqual(codes(validateModel(j({}, 'friction'))), ['E_JOINT_STRENGTH']);
  for (const patch of [{ friction: 90 }, { friction: -1 }, { friction: '35' }, { friction: NaN }, { friction: null },
    { cohesion: -1 }, { cohesion: 'a' }, { cohesion: null }, { waterPressure: -0.1 }, { waterPressure: NaN }]) {
    assert.deepEqual(codes(validateModel(j(patch))), ['E_JOINT_STRENGTH'], JSON.stringify(patch));
  }
  assert.equal(validateModel(j({ friction: 0, cohesion: 0, waterPressure: 0 })).valid, true);
  assert.equal(validateModel(j({ friction: 89.9, cohesion: 100, waterPressure: 50 })).valid, true);
});

test('E_JOINT_STRENGTH does not hide E_JOINTS_DEGENERATE', () => {
  const m = validModel();
  m.joints[1] = { dip: 45, dipDirection: 0 }; // parallel to J1, friction missing
  assert.deepEqual(codes(validateModel(m)).sort(), ['E_JOINTS_DEGENERATE', 'E_JOINT_STRENGTH']);
});

test('E_SEISMIC_INVALID', () => {
  for (const seismic of [null, 5, 'x', {}, { k: 0.1 }, { k: 0.1, trend: 0 }, { k: -0.1, trend: 0, plunge: 0 },
    { k: '0.1', trend: 0, plunge: 0 }, { k: 0.1, trend: 360, plunge: 0 }, { k: 0.1, trend: -1, plunge: 0 },
    { k: 0.1, trend: 0, plunge: 91 }, { k: 0.1, trend: 0, plunge: -91 }, { k: NaN, trend: 0, plunge: 0 }]) {
    assert.ok(codes(validateModel(validModel({ seismic }))).includes('E_SEISMIC_INVALID'), JSON.stringify(seismic));
  }
  for (const seismic of [{ k: 0, trend: 0, plunge: 0 }, { k: 0.1, trend: 359.9, plunge: -90 }, { k: 0.3, trend: 10, plunge: 90 }]) {
    assert.equal(validateModel(validModel({ seismic })).valid, true);
  }
});

test('E_PRESSURE_INVALID', () => {
  for (const pressure of [null, 5, {}, { p: -1 }, { p: 'a' }, { p: NaN }, { p: 10, mode: 'x' }, { p: 10, mode: null }]) {
    assert.deepEqual(codes(validateModel(validModel({ supports: { pressure } }))), ['E_PRESSURE_INVALID'], JSON.stringify(pressure));
  }
  for (const pressure of [{ p: 0 }, { p: 50, mode: 'active' }, { p: 50, mode: 'passive' }]) {
    assert.equal(validateModel(validModel({ supports: { pressure } })).valid, true);
  }
});

test('E_SUPPORTS_INVALID', () => {
  for (const supports of [null, 5, 'x', [], { bolts: 'x' }, { bolts: {} }, { boltEfficiency: 'x' }, { boltEfficiency: null }]) {
    assert.deepEqual(codes(validateModel(validModel({ supports }))), ['E_SUPPORTS_INVALID'], JSON.stringify(supports));
  }
  assert.equal(validateModel(validModel({ supports: {} })).valid, true);
  assert.equal(validateModel(validModel({ supports: { boltEfficiency: 'none', bolts: [] } })).valid, true);
});

test('E_MODE_INVALID and E_FACTORS_INVALID', () => {
  for (const mode of ['x', null, 5, 'SIA']) {
    assert.deepEqual(codes(validateModel(validModel({ analysis: { mode } }))), ['E_MODE_INVALID'], String(mode));
  }
  for (const mode of ['sia', 'characteristic']) assert.equal(validateModel(validModel({ analysis: { mode } })).valid, true);
  for (const partialFactors of [null, 5, { phi: 0 }, { phi: -1 }, { c: 'a' }, { G: NaN }, { water: null }, { R: 0 }, { bolt: -2 }]) {
    assert.deepEqual(codes(validateModel(validModel({ partialFactors }))), ['E_FACTORS_INVALID'], JSON.stringify(partialFactors));
  }
  assert.equal(validateModel(validModel({ partialFactors: { phi: 1.3, R: 1.2 } })).valid, true);
});

test('E_BOLT_INVALID: fields', () => {
  for (const b of [
    null, 5, bolt({ id: 5 }), bolt({ id: undefined }), bolt({ collar: [0] }), bolt({ collar: 'x' }), bolt({ collar: [0, NaN] }),
    bolt({ direction: 'up' }), bolt({ direction: [0] }), bolt({ direction: [0, 0] }), bolt({ direction: [NaN, 1] }),
    bolt({ length: 0 }), bolt({ length: -1 }), bolt({ length: '4' }), bolt({ capacity: 0 }), bolt({ capacity: undefined }),
  ]) {
    const r = validateModel(withBolts([b]));
    assert.deepEqual(codes(r), ['E_BOLT_INVALID'], JSON.stringify(b));
    assert.ok(r.errors[0].path.startsWith('supports.bolts[0]'));
  }
  const dup = validateModel(withBolts([bolt(), bolt({ collar: [1, 3] })]));
  assert.deepEqual(codes(dup), ['E_BOLT_INVALID']);
  assert.equal(dup.errors[0].path, 'supports.bolts[1].id');
});

test('E_BOLT_INVALID: collar too far from the outline (0.01*D)', () => {
  // D = hypot(3, 3) = 4.243, limit 0.04243
  assert.equal(validateModel(withBolts([bolt({ collar: [0, 3.04] })])).valid, true);
  const far = validateModel(withBolts([bolt({ collar: [0, 3.05] })]));
  assert.deepEqual(codes(far), ['E_BOLT_INVALID']);
  assert.equal(far.errors[0].path, 'supports.bolts[0]');
  assert.deepEqual(codes(validateModel(withBolts([bolt({ collar: [0, 1.5] })]))), ['E_BOLT_INVALID']); // far inside
});

test('E_BOLT_INVALID: direction must point into the rock', () => {
  const r = validateModel(withBolts([bolt({ direction: [0, -1] })])); // into the opening from the roof
  assert.deepEqual(codes(r), ['E_BOLT_INVALID']);
  assert.equal(validateModel(withBolts([bolt({ direction: [0, 1] })])).valid, true);
  assert.equal(validateModel(withBolts([bolt({ direction: [0.3, 1] })])).valid, true);
  assert.deepEqual(codes(validateModel(withBolts([bolt({ direction: [1, 0] })]))), ['E_BOLT_INVALID']); // tangential
  // at a corner: leaving through one of the two edges is enough
  assert.equal(validateModel(withBolts([bolt({ collar: [1.5, 3], direction: [1, 1] })])).valid, true);
  assert.equal(validateModel(withBolts([bolt({ collar: [1.5, 3], direction: [0, 1] })])).valid, true);
  assert.deepEqual(codes(validateModel(withBolts([bolt({ collar: [1.5, 3], direction: [-1, -1] })]))), ['E_BOLT_INVALID']);
});

test('new fields: null or wrong type at every place never throws', () => {
  const full = validModel({
    seismic: { k: 0.1, trend: 120, plunge: 0 },
    supports: { pressure: { p: 50, mode: 'passive' }, bolts: [bolt(), bolt({ id: 'B2', direction: [0, 1] })], boltEfficiency: 'cosine' },
    analysis: { mode: 'sia', arcMaxAngle: 1, minVolume: 0.001 },
    partialFactors: { phi: 1.2, c: 1.5, G: 1, water: 1, R: 1.1, bolt: 1.35 },
  });
  full.joints.forEach((j) => { j.cohesion = 0; j.waterPressure = 0; });
  assert.equal(validateModel(full).valid, true);
  const paths = [];
  (function walk(o, p) {
    if (o !== null && typeof o === 'object') for (const k of Object.keys(o)) { paths.push([...p, k]); walk(o[k], [...p, k]); }
  })(full, []);
  for (const p of paths) {
    for (const val of [null, undefined, 'x', -1, 0, NaN, 1e308, {}, [], [0], true]) {
      const m = JSON.parse(JSON.stringify(full));
      let o = m;
      for (let i = 0; i < p.length - 1; i++) o = o[p[i]];
      o[p[p.length - 1]] = val;
      assert.doesNotThrow(() => validateModel(m), `${p.join('.')} = ${String(val)}`);
      assert.doesNotThrow(() => analyze(m), `${p.join('.')} = ${String(val)}`);
    }
    const m2 = JSON.parse(JSON.stringify(full));
    let o2 = m2;
    for (let i = 0; i < p.length - 1; i++) o2 = o2[p[i]];
    delete o2[p[p.length - 1]];
    assert.doesNotThrow(() => validateModel(m2));
    assert.doesNotThrow(() => analyze(m2));
  }
});
