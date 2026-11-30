import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateModel, analyze } from '../../core/index.js';
import { validModel, codes, loadBenchmark } from './helpers.js';

test('valid model passes', () => {
  assert.deepEqual(validateModel(validModel()), { valid: true, errors: [] });
});

test('E_MODEL_INVALID', () => {
  for (const m of [null, undefined, 42, 'abc', true, [], () => 1]) {
    const r = validateModel(m);
    assert.equal(r.valid, false);
    assert.deepEqual(codes(r), ['E_MODEL_INVALID']);
    assert.equal(analyze(m).valid, false);
  }
});

test('E_AXIS_INVALID', () => {
  const bad = [
    undefined, null, 5, {}, { trend: 0 }, { plunge: 0 },
    { trend: '0', plunge: 0 }, { trend: 360, plunge: 0 }, { trend: -1, plunge: 0 },
    { trend: 0, plunge: 91 }, { trend: 0, plunge: -1 }, { trend: NaN, plunge: 0 },
  ];
  for (const axis of bad) {
    const m = validModel();
    if (axis === undefined) delete m.axis; else m.axis = axis;
    assert.ok(codes(validateModel(m)).includes('E_AXIS_INVALID'), JSON.stringify(axis));
  }
  assert.equal(validateModel(validModel({ axis: { trend: 359.9, plunge: 90 } })).valid, true);
});

test('E_JOINTS_COUNT', () => {
  for (const joints of [undefined, null, 'abc', {}, [], validModel().joints.slice(0, 2),
    [...validModel().joints, validModel().joints[0]]]) {
    const m = validModel({ joints });
    if (joints === undefined) delete m.joints;
    assert.deepEqual(codes(validateModel(m)), ['E_JOINTS_COUNT']);
  }
});

test('E_JOINT_INVALID', () => {
  const j = (patch) => {
    const m = validModel();
    m.joints[1] = patch === null ? null : { ...m.joints[1], ...patch };
    return m;
  };
  for (const patch of [
    null, { dip: 91 }, { dip: -1 }, { dip: '45' }, { dip: undefined },
    { dipDirection: 360 }, { dipDirection: -0.1 }, { dipDirection: NaN }, { dipDirection: undefined },
    { id: 5 }, { id: null },
  ]) {
    assert.deepEqual(codes(validateModel(j(patch))), ['E_JOINT_INVALID'], JSON.stringify(patch));
  }
  const m = validModel();
  delete m.joints[2].id;
  assert.equal(validateModel(m).valid, true);
  const sparse = validModel();
  delete sparse.joints[0]; // hole in array, length stays 3
  assert.deepEqual(codes(validateModel(sparse)), ['E_JOINT_INVALID']);
});

test('E_JOINTS_DEGENERATE', () => {
  const parallel = validModel();
  parallel.joints[1] = { dip: 45, dipDirection: 0, friction: 35 };
  assert.deepEqual(codes(validateModel(parallel)), ['E_JOINTS_DEGENERATE']);
  // common line of intersection: three vertical planes
  const common = validModel();
  common.joints = [
    { dip: 90, dipDirection: 0, friction: 35 }, { dip: 90, dipDirection: 60, friction: 35 }, { dip: 90, dipDirection: 120, friction: 35 },
  ];
  assert.deepEqual(codes(validateModel(common)), ['E_JOINTS_DEGENERATE']);
});

test('E_SECTION_INVALID and E_SECTION_NOT_CONVEX are reported', () => {
  assert.deepEqual(codes(validateModel(validModel({ section: [[0, 0]] }))), ['E_SECTION_INVALID']);
  assert.deepEqual(
    codes(validateModel(validModel({ section: [[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]] }))),
    ['E_SECTION_NOT_CONVEX']);
});

test('E_ROCK_INVALID', () => {
  for (const rock of [undefined, null, {}, { unitWeight: 0 }, { unitWeight: -1 }, { unitWeight: '26' }, { unitWeight: NaN }]) {
    const m = validModel({ rock });
    if (rock === undefined) delete m.rock;
    assert.deepEqual(codes(validateModel(m)), ['E_ROCK_INVALID'], JSON.stringify(rock));
  }
});

test('E_ANALYSIS_INVALID and defaults', () => {
  for (const analysis of [null, 5, { arcMaxAngle: 0 }, { arcMaxAngle: 10.1 }, { arcMaxAngle: -1 },
    { arcMaxAngle: '1' }, { minVolume: -0.1 }, { minVolume: 'a' }, { minVolume: NaN }]) {
    assert.deepEqual(codes(validateModel(validModel({ analysis }))), ['E_ANALYSIS_INVALID'], JSON.stringify(analysis));
  }
  for (const analysis of [undefined, {}, { arcMaxAngle: 10 }, { minVolume: 0 }]) {
    const m = validModel();
    if (analysis !== undefined) m.analysis = analysis;
    assert.equal(validateModel(m).valid, true);
  }
});

test('errors carry code, message and path; extra fields are ignored', () => {
  const r = validateModel(validModel({ axis: { trend: 400, plunge: 0 }, meta: 5, expected: { x: 1 } }));
  assert.equal(r.errors[0].code, 'E_AXIS_INVALID');
  assert.equal(typeof r.errors[0].message, 'string');
  assert.equal(r.errors[0].path, 'axis.trend');
  assert.equal(validateModel(validModel({ meta: 5, expected: 'x', foo: [] })).valid, true);
});

test('invalid model result has SPEC 9.2 shape', () => {
  const r = analyze(null);
  assert.equal(r.valid, false);
  assert.ok(Array.isArray(r.errors) && r.errors.length > 0);
  assert.deepEqual(r.warnings, []);
});

// Replace every value at every path of a benchmark model with null; must never throw.
function* paths(obj, prefix = []) {
  if (obj !== null && typeof obj === 'object') {
    for (const k of Object.keys(obj)) {
      yield [...prefix, k];
      yield* paths(obj[k], [...prefix, k]);
    }
  }
}
function setAt(obj, path, value) {
  const copy = JSON.parse(JSON.stringify(obj));
  let o = copy;
  for (let i = 0; i < path.length - 1; i++) o = o[path[i]];
  o[path[path.length - 1]] = value;
  return copy;
}

test('null / wrong type at every place of every benchmark model never throws', () => {
  for (const prefix of ['G1', 'H2', 'L1', 'V1', 'V3', 'V5', 'S1', 'H5', 'H8', 'V4']) {
    const model = loadBenchmark(prefix);
    delete model.expected;
    for (const p of paths(model)) {
      for (const val of [null, undefined, 'x', 1e308, -1, NaN, {}, []]) {
        const m = setAt(model, p, val);
        assert.doesNotThrow(() => validateModel(m), `${prefix} ${p.join('.')} ${String(val)}`);
        assert.doesNotThrow(() => analyze(m), `${prefix} ${p.join('.')} ${String(val)}`);
      }
      // also delete the key
      const m2 = JSON.parse(JSON.stringify(model));
      let o = m2;
      for (let i = 0; i < p.length - 1; i++) o = o[p[i]];
      if (Array.isArray(o)) delete o[p[p.length - 1]]; else delete o[p[p.length - 1]];
      assert.doesNotThrow(() => validateModel(m2));
      assert.doesNotThrow(() => analyze(m2));
    }
  }
});

test('E_INTERNAL: unexpected internal error is reported, not thrown (SPEC 4.1)', () => {
  const m = validModel();
  Object.defineProperty(m, 'axis', { enumerable: true, get() { throw new Error('boom'); } });
  let v, a;
  assert.doesNotThrow(() => { v = validateModel(m); });
  assert.doesNotThrow(() => { a = analyze(m); });
  assert.equal(v.valid, false);
  assert.deepEqual(codes(v), ['E_INTERNAL']);
  assert.ok(v.errors[0].message.includes('boom'));
  assert.equal(a.valid, false);
  assert.deepEqual(codes(a), ['E_INTERNAL']);
  assert.ok(a.errors[0].message.includes('boom'));
  assert.deepEqual(a.warnings, []);
  // a thrown non-Error value is handled too
  const m2 = validModel();
  Object.defineProperty(m2, 'joints', { enumerable: true, get() { throw 'plain string'; } });
  assert.deepEqual(codes(validateModel(m2)), ['E_INTERNAL']);
  assert.deepEqual(codes(analyze(m2)), ['E_INTERNAL']);
});
