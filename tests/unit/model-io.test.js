// U2 and U3 (SPEC_ETAPPE2A chapter 10): reading and writing the model file.
// Adapted from GroundSlide tests/unit/model-io.test.js.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readModel, writeModel, createNewModel, fileNameFor, baseNameFor, FORMAT_VERSION } from '../../app/lib/model-io.js';
import { validateModel, analyze } from '../../core/index.js';

const benchDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'benchmarks');
const benchFiles = readdirSync(benchDir).filter((f) => f.endsWith('.json'));

test('U2 sanity: benchmark files found', () => {
  assert.ok(benchFiles.length >= 19, `files: ${benchFiles.length}`);
});

for (const file of benchFiles) {
  test(`U2 read and write ${file}: content equal except the added formatVersion, order kept`, () => {
    const text = readFileSync(path.join(benchDir, file), 'utf8');
    const original = JSON.parse(text);

    const r = readModel(text);
    assert.equal(r.ok, true);
    const written = writeModel(r.model);
    assert.deepEqual(JSON.parse(written), { formatVersion: 1, ...original });
    // order of the fields: formatVersion first, then the original order (also inside expected)
    assert.deepEqual(Object.keys(JSON.parse(written)), ['formatVersion', ...Object.keys(original)]);
    assert.equal(JSON.stringify(JSON.parse(written).expected), JSON.stringify(original.expected));
    assert.equal(JSON.stringify(JSON.parse(written)).replace('{"formatVersion":1,', '{'), JSON.stringify(original));

    // a second round gives the same text
    const again = readModel(written);
    assert.equal(again.ok, true);
    assert.deepEqual(again.model, r.model);
    assert.equal(writeModel(again.model), written);
    // the core ignores formatVersion: same result
    assert.deepEqual(analyze(JSON.parse(written)).pyramids.map((p) => p.status), analyze(original).pyramids.map((p) => p.status));
  });
}

test('U2 output has 2 spaces indent and formatVersion first', () => {
  const written = writeModel({ meta: { name: 'x' }, extra: { deep: [1, 2] } });
  assert.ok(written.startsWith('{\n  "formatVersion": 1,\n  "meta": {\n    "name": "x"\n  },'));
  assert.equal(JSON.parse(written).formatVersion, FORMAT_VERSION);
});

test('U2 unknown fields of any kind are kept, a stale formatVersion in the model is replaced', () => {
  const model = { zeta: 1, custom: { a: [1, { b: null }] }, expected: { x: null }, formatVersion: 1 };
  const out = JSON.parse(writeModel(model));
  assert.deepEqual(out, { formatVersion: 1, zeta: 1, custom: { a: [1, { b: null }] }, expected: { x: null } });
  assert.deepEqual(Object.keys(out), ['formatVersion', 'zeta', 'custom', 'expected']);
  assert.throws(() => writeModel(null), TypeError);
  assert.throws(() => writeModel([]), TypeError);
});

// --- U3 ---

const base = () => JSON.parse(readFileSync(path.join(benchDir, 'V3_horseshoe.json'), 'utf8'));
const withVersion = (v) => JSON.stringify({ ...base(), ...(v === undefined ? {} : { formatVersion: v }) });

test('U3 formatVersion missing -> 1', () => {
  const r = readModel(withVersion(undefined));
  assert.equal(r.ok, true);
  assert.equal(r.formatVersion, 1);
});

test('U3 formatVersion 1 -> 1, not part of the model', () => {
  const r = readModel(withVersion(1));
  assert.equal(r.ok, true);
  assert.equal(r.formatVersion, 1);
  assert.ok(!('formatVersion' in r.model));
});

test('U3 formatVersion 2 -> APP_FORMAT_VERSION, not loaded, text in both languages', () => {
  for (const lang of ['de', 'en']) {
    const r = readModel(withVersion(2), lang);
    assert.equal(r.ok, false);
    assert.equal(r.error.code, 'APP_FORMAT_VERSION');
    assert.equal(r.model, undefined);
    assert.ok(r.error.message.includes('2'), r.error.message);
    assert.ok(!r.error.message.includes('{'), 'placeholders filled');
    assert.notEqual(r.error.message, 'APP_FORMAT_VERSION');
  }
  assert.notEqual(readModel(withVersion(2), 'de').error.message, readModel(withVersion(2), 'en').error.message);
});

test('U3 formatVersion 1.5, "1", 0, -1, null, true -> APP_FORMAT_VERSION', () => {
  for (const v of [1.5, '1', 0, -1, null, true, [1], {}]) {
    const r = readModel(withVersion(v));
    assert.equal(r.ok, false, JSON.stringify(v));
    assert.equal(r.error.code, 'APP_FORMAT_VERSION', JSON.stringify(v));
  }
});

test('U3 file [] and other non-objects, invalid JSON -> APP_JSON_INVALID', () => {
  for (const text of ['[]', '[1,2]', '42', '"x"', 'null', 'true', '', '{', 'not json', "{'a':1}"]) {
    const r = readModel(text);
    assert.equal(r.ok, false, text);
    assert.equal(r.error.code, 'APP_JSON_INVALID', text);
    assert.equal(r.model, undefined);
  }
  assert.equal(readModel(undefined).error.code, 'APP_JSON_INVALID');
});

test('reading ignores a byte order mark', () => {
  const r = readModel(`﻿${withVersion(1)}`);
  assert.equal(r.ok, true);
});

// --- "New" template and file name ---

const TEMPLATE = {
  formatVersion: 1,
  meta: { name: 'Neues Modell', units: 'SI' },
  axis: { trend: 120, plunge: 10 },
  section: [[-5, 0], [5, 0], [5, 4, 1], [-5, 4]],
  joints: [
    { id: 'J1', dip: 65, dipDirection: 30, friction: 35, cohesion: 0, waterPressure: 0 },
    { id: 'J2', dip: 70, dipDirection: 150, friction: 35, cohesion: 0, waterPressure: 0 },
    { id: 'J3', dip: 40, dipDirection: 270, friction: 35, cohesion: 0, waterPressure: 0 },
  ],
  rock: { unitWeight: 26 },
  analysis: { mode: 'characteristic', arcMaxAngle: 1, minVolume: 0.001 },
};

test('"New" is the template of SPEC_ETAPPE2A 4, word for word (the name follows the language)', () => {
  assert.equal(writeModel(createNewModel('de')), JSON.stringify(TEMPLATE, null, 2));
  const en = JSON.parse(writeModel(createNewModel('en')));
  assert.equal(en.meta.name, 'New model');
  assert.deepEqual({ ...en, meta: TEMPLATE.meta }, TEMPLATE);
});

test('"New" is valid for the core and gives the horseshoe of V3 (same section, axis 120/10)', () => {
  const m = createNewModel('de');
  assert.equal(validateModel(m).valid, true);
  const v3 = JSON.parse(readFileSync(path.join(benchDir, 'V3_horseshoe.json'), 'utf8'));
  assert.deepEqual(m.section, v3.section);
  assert.deepEqual(m.axis, v3.axis);
  assert.deepEqual(m.joints.map((j) => [j.dip, j.dipDirection]), v3.joints.map((j) => [j.dip, j.dipDirection]));
  const r = analyze(m);
  assert.equal(r.valid, true);
  assert.equal(r.summary.wedges, 5); // as V3 (4 wedges and one below the minimum volume)
});

test('createNewModel returns a new object each time', () => {
  const a = createNewModel('de');
  a.axis.trend = 1;
  assert.equal(createNewModel('de').axis.trend, 120);
});

test('file name: <meta.name>.json, forbidden characters replaced by _, empty -> rockwedge.json', () => {
  assert.equal(fileNameFor({ meta: { name: 'Tunnel A' } }), 'Tunnel A.json');
  assert.equal(fileNameFor({ meta: { name: 'a/b\\c:d*e?f"g<h>i|j' } }), 'a_b_c_d_e_f_g_h_i_j.json');
  assert.equal(fileNameFor({ meta: { name: '' } }), 'rockwedge.json');
  assert.equal(fileNameFor({ meta: { name: '   ' } }), 'rockwedge.json');
  assert.equal(fileNameFor({ meta: {} }), 'rockwedge.json');
  assert.equal(fileNameFor({}), 'rockwedge.json');
  assert.equal(fileNameFor(null), 'rockwedge.json');
  assert.equal(fileNameFor({ meta: { name: 'x.' } }), 'x.json');
  assert.equal(baseNameFor({ meta: { name: 'Neues Modell' } }), 'Neues Modell');
});
