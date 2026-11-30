// U12 (SPEC_ETAPPE2A chapter 10): colour classes of 6.3 at the limits.

import test from 'node:test';
import assert from 'node:assert/strict';
import { fsClass, muClass, wedgeColorVar, CODES, CLASS_COUNT, FS_CLASS_TEXTS, MU_CLASS_TEXTS } from '../../app/lib/colors.js';
import { analyze } from '../../core/index.js';
import { loadBenchmark } from './helpers.js';

test('U12 FS classes: the lower limit belongs to the class (limits 1.0, 1.1, 1.2, 1.3, 1.5, 2.0)', () => {
  const cases = [[0, 1], [0.9999, 1], [1.0, 2], [1.0999, 2], [1.1, 3], [1.2, 4], [1.2999, 4], [1.3, 5], [1.4999, 5], [1.5, 6], [1.9999, 6], [2.0, 7], [50, 7]];
  for (const [fs, cls] of cases) assert.equal(fsClass(fs), cls, `FS ${fs}`);
  assert.equal(fsClass(-0.5), 1); // F_Fallen may be negative; FS itself is never
  assert.equal(fsClass(NaN), 1);
});

test('U12 utilisation classes: the upper limit belongs to the class; mu > 1.0 and null are red', () => {
  const cases = [[null, 1], [undefined, 1], [Infinity, 1], [5, 1], [1.0001, 1], [1.0, 2], [0.9001, 2], [0.9, 3], [0.8001, 3], [0.8, 4], [0.7, 5], [0.6, 6], [0.5001, 6], [0.5, 7], [0.1, 7], [0, 7]];
  for (const [mu, cls] of cases) assert.equal(muClass(mu), cls, `mu ${mu}`);
});

test('U12 seven classes with texts', () => {
  assert.equal(CLASS_COUNT, 7);
  assert.equal(FS_CLASS_TEXTS.length, 7);
  assert.equal(MU_CLASS_TEXTS.length, 7);
});

test('U12 colour variable: by code, by FS, by utilisation, stable is grey', () => {
  for (const code of CODES) assert.equal(wedgeColorVar(code, null, 'code'), `--wedge-${code}`);
  assert.equal(wedgeColorVar('011', { mode: 'plane', FS: 0.93, sia: null }, 'fs'), '--class-1');
  assert.equal(wedgeColorVar('011', { mode: 'plane', FS: 1.0, sia: null }, 'fs'), '--class-2');
  assert.equal(wedgeColorVar('011', { mode: 'plane', FS: 2.0, sia: null }, 'fs'), '--class-7');
  assert.equal(wedgeColorVar('011', { mode: 'falling', FS: 0, sia: null }, 'fs'), '--class-1');
  assert.equal(wedgeColorVar('011', { mode: 'plane', FS: null, sia: { utilisation: 1.2 } }, 'fs'), '--class-1');
  assert.equal(wedgeColorVar('011', { mode: 'plane', FS: null, sia: { utilisation: null } }, 'fs'), '--class-1');
  assert.equal(wedgeColorVar('011', { mode: 'plane', FS: null, sia: { utilisation: 1.0 } }, 'fs'), '--class-2');
  assert.equal(wedgeColorVar('011', { mode: 'plane', FS: null, sia: { utilisation: 0.5 } }, 'fs'), '--class-7');
  assert.equal(wedgeColorVar('100', { mode: 'stable', FS: null, sia: null }, 'fs'), '--wedge-stable');
  assert.equal(wedgeColorVar('100', null, 'fs'), '--wedge-stable');
  assert.equal(wedgeColorVar('100', { mode: 'stable' }, 'code'), '--wedge-100'); // by code the stable wedge keeps its colour
});

test('U12 on real results: H6 (sia, mu 1.20) is class 1, G1 (FS 0.70) class 1, S1 (FS 0.93) class 1, V4 roof (FS 4.2) class 7', () => {
  const cls = (name, code) => wedgeColorVar(code, analyze(loadBenchmark(name)).pyramids.find((p) => p.code === code).statics, 'fs');
  assert.equal(cls('H6', '011'), '--class-1');
  assert.equal(cls('G1', '011'), '--class-1');
  assert.equal(cls('S1', '011'), '--class-1');
  assert.equal(cls('V4', '111'), '--class-7');
  assert.equal(cls('V3', '000'), '--class-7'); // FS 28.5
  assert.equal(cls('H3', '011'), '--class-4'); // FS 1.277
});
