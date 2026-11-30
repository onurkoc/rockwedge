// U6 (SPEC_ETAPPE2A chapter 10): templates with the default dimensions give exactly the cross-sections of V1, V2, V3.

import test from 'node:test';
import assert from 'node:assert/strict';
import { TEMPLATE_KINDS, templateDefaults, templateSection, checkTemplateDims } from '../../app/lib/templates.js';
import { validateModel } from '../../core/index.js';
import { loadBenchmark, validModel } from './helpers.js';

test('U6 default dimensions give exactly the section of V1 (circle), V3 (horseshoe), V2 (rectangle)', () => {
  assert.deepEqual(templateSection('circle', templateDefaults('circle')), loadBenchmark('V1').section);
  assert.deepEqual(templateSection('horseshoe', templateDefaults('horseshoe')), loadBenchmark('V3').section);
  assert.deepEqual(templateSection('rectangle', templateDefaults('rectangle')), loadBenchmark('V2').section);
  assert.deepEqual(templateDefaults('circle'), { r: 5, xm: 0, ym: 0 });
  assert.deepEqual(templateDefaults('horseshoe'), { b: 10, h: 4 });
  assert.deepEqual(templateDefaults('rectangle'), { b: 8, h: 6 });
});

test('templates: formulas of SPEC_ETAPPE2A 5.2', () => {
  assert.deepEqual(templateSection('circle', { r: 3, xm: 2, ym: -1 }), [[5, -1, 1], [-1, -1, 1]]);
  assert.deepEqual(templateSection('horseshoe', { b: 7, h: 3.2 }), [[-3.5, 0], [3.5, 0], [3.5, 3.2, 1], [-3.5, 3.2]]); // L1
  assert.deepEqual(templateSection('rectangle', { b: 6, h: 4 }), [[-3, 0], [3, 0], [3, 4], [-3, 4]]);
  assert.deepEqual(templateSection('horseshoe', { b: 10, h: 0 }), [[-5, 0], [5, 0], [5, 0, 1], [-5, 0]]); // h >= 0 is allowed
});

test('templates: dimensions > 0 (h >= 0), otherwise no section and the invalid dimensions are named', () => {
  assert.equal(templateSection('circle', { r: 0, xm: 0, ym: 0 }), null);
  assert.equal(templateSection('circle', { r: -1, xm: 0, ym: 0 }), null);
  assert.equal(templateSection('rectangle', { b: 8, h: 0 }), null);
  assert.equal(templateSection('horseshoe', { b: 0, h: 4 }), null);
  assert.equal(templateSection('horseshoe', { b: 10, h: -1 }), null);
  assert.equal(templateSection('circle', { r: NaN, xm: 0, ym: 0 }), null);
  assert.equal(templateSection('circle', { r: 5, xm: null, ym: 0 }), null);
  assert.equal(templateSection('nope', {}), null);
  assert.deepEqual(checkTemplateDims('rectangle', { b: -1, h: 6 }), { ok: false, invalid: ['b'] });
  assert.deepEqual(checkTemplateDims('circle', { r: 5, xm: 'a', ym: undefined }), { ok: false, invalid: ['xm', 'ym'] });
  assert.deepEqual(checkTemplateDims('horseshoe', { b: 10, h: 0 }), { ok: true, invalid: [] });
});

test('templates: every kind yields a section the core accepts, no minus zero', () => {
  for (const kind of TEMPLATE_KINDS) {
    const section = templateSection(kind, templateDefaults(kind));
    assert.equal(validateModel(validModel({ section })).valid, true, kind);
    assert.ok(!JSON.stringify(section).includes('-0'), kind);
  }
  assert.ok(Object.is(templateSection('circle', { r: 5, xm: 5, ym: 0 })[1][0], 0));
});
