import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateModel } from '../../core/index.js';
import { buildSection } from '../../core/section.js';
import { validModel, codes } from './helpers.js';

test('SPEC 11.1.4 full circle gives 360 corners and polygon area', () => {
  const r = 5;
  const s = buildSection([[r, 0, 1], [-r, 0, 1]], 1);
  assert.deepEqual(s.errors, []);
  assert.equal(s.polygon.length, 360);
  const n = 360;
  const expected = (n / 2) * r * r * Math.sin((2 * Math.PI) / n);
  assert.ok(Math.abs(s.area - expected) / expected < 1e-9, `${s.area} vs ${expected}`);
  assert.ok(Math.abs(s.diameter - Math.hypot(2 * r, 2 * r)) < 1e-9);
  assert.ok(Math.hypot(...s.centroid) < 1e-9);
});

test('arc point count follows n = max(1, ceil(|theta|/arcMax - 1e-9))', () => {
  // half circle, 180 deg, arcMax 1 -> 180 segments
  const s = buildSection([[-3, 0], [3, 0], [3, 3, 1], [-3, 3]], 1);
  // 3 straight corners + 1 arc corner expanded to 180 points + 1
  assert.equal(s.polygon.length, 4 + 179);
  const s2 = buildSection([[-3, 0], [3, 0], [3, 3, 1], [-3, 3]], 7.5);
  assert.equal(s2.polygon.length, 4 + 23); // ceil(180/7.5)=24 segments
});

test('SPEC 11.1.4 negative bulge in CCW outline is not convex', () => {
  const m = validModel({ section: [[-3, 0], [3, 0], [3, 4], [-3, 4, -1]] });
  // closing segment (-3,4)->(-3,0) bulging... make top edge negative instead
  const m2 = validModel({ section: [[-3, 0], [3, 0], [3, 4, -0.5], [-3, 4]] });
  assert.deepEqual(codes(validateModel(m2)), ['E_SECTION_NOT_CONVEX']);
  assert.deepEqual(codes(validateModel(m)), ['E_SECTION_NOT_CONVEX']);
});

test('SPEC 11.1.4 clockwise outline is reversed to CCW', () => {
  const cw = buildSection([[-1.5, 0], [-1.5, 3], [1.5, 3], [1.5, 0]], 1);
  assert.deepEqual(cw.errors, []);
  assert.ok(cw.area > 0);
  assert.ok(Math.abs(cw.area - 9) < 1e-12);
  // CCW order after reversal: signed area positive
  let a = 0;
  for (let i = 0; i < cw.polygon.length; i++) {
    const p = cw.polygon[i], q = cw.polygon[(i + 1) % cw.polygon.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  assert.ok(a > 0);
});

test('SPEC 11.1.5 convexity', () => {
  const L = validModel({ section: [[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]] });
  assert.deepEqual(codes(validateModel(L)), ['E_SECTION_NOT_CONVEX']);
  const bow = validModel({ section: [[0, 0], [4, 4], [4, 0], [0, 3]] });
  assert.deepEqual(codes(validateModel(bow)), ['E_SECTION_NOT_CONVEX']);
  const straight = validModel({ section: [[-1, 0], [0, 0], [1, 0], [1, 2], [-1, 2]] });
  assert.equal(validateModel(straight).valid, true);
  const dup = validModel({ section: [[-1, 0], [1, 0], [1, 0], [1, 2], [-1, 2]] });
  assert.deepEqual(codes(validateModel(dup)), ['E_SECTION_INVALID']);
});

test('section invalid cases', () => {
  for (const sec of [
    [[0, 0]],
    [],
    'x',
    undefined,
    [[0, 0], [1, 0], [1, 1, 'a']],
    [[0, 0], [1, 0], [NaN, 1]],
    [[0, 0], [1, 0], [Infinity, 1]],
    [[0, 0], [1, 0], null],
    [[0, 0], [1, 0], [1]],
    [[0, 0], [1, 0], [1, 1, 0, 5]],
    [[0, 0], [1, 0], [2, 0]], // zero area
    [[0, 0], [0, 0]], // coincident
    [[0, 0, 1], [0, 0, 1]], // coincident with bulge
  ]) {
    const r = validateModel(validModel({ section: sec }));
    assert.deepEqual(codes(r), ['E_SECTION_INVALID'], JSON.stringify(sec));
  }
});

test('closing corner equal to first corner is a duplicate', () => {
  const r = validateModel(validModel({ section: [[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]] }));
  assert.deepEqual(codes(r), ['E_SECTION_INVALID']);
});

test('section start corner does not matter for validity and area', () => {
  const a = buildSection([[-1.5, 0], [1.5, 0], [1.5, 3], [-1.5, 3]], 1);
  const b = buildSection([[1.5, 3], [-1.5, 3], [-1.5, 0], [1.5, 0]], 1);
  assert.ok(Math.abs(a.area - b.area) < 1e-12);
  assert.ok(Math.abs(a.centroid[0] - b.centroid[0]) < 1e-12);
  assert.ok(Math.abs(a.centroid[1] - b.centroid[1]) < 1e-12);
});
