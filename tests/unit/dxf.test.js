// U21: DXF reading (SPEC_ETAPPE2C 4): corners and bulge exact, error codes, unit, placement, mirrored extrusion.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDxf, placeSection, outlineArea, outlineBounds, decodeDxfBytes, previewPath } from '../../app/lib/dxf.js';
import { analyze } from '../../core/index.js';
import { loadBenchmark } from './helpers.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'dxf');
const read = (name) => readFileSync(path.join(dir, name)).toString('latin1');
const parse = (name) => parseDxf(read(name));
const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b} (tol ${tol})`);

test('U21 rectangle (CRLF): one line, layer, four corners, area', () => {
  const r = parse('rectangle.dxf');
  assert.equal(r.ok, true);
  assert.equal(r.lines.length, 1);
  assert.equal(r.lines[0].layer, 'TUNNEL');
  assert.deepEqual(r.lines[0].corners, [[0, 0], [10, 0], [10, 5], [0, 5]]);
  close(r.lines[0].area, 50);
});

test('U21 horseshoe (spaces around the values, LINE and CIRCLE skipped): corners and bulge exact; Sohle-Mitte gives the section of V3', () => {
  const r = parse('horseshoe.dxf');
  assert.equal(r.ok, true);
  assert.equal(r.lines.length, 1);
  assert.equal(r.lines[0].layer, 'PROFIL');
  assert.deepEqual(r.lines[0].corners, [[95, 200], [105, 200], [105, 204, 1], [95, 204]]);
  // as in the file
  assert.deepEqual(placeSection(r.lines[0].corners, { place: 'file' }), [[95, 200], [105, 200], [105, 204, 1], [95, 204]]);
  // middle of the extent in X on 0, lowest Y on 0: exactly the section of V3
  const v3 = loadBenchmark('V3').section;
  assert.deepEqual(placeSection(r.lines[0].corners, { unit: 'm', place: 'center' }), v3);
  // and the core calculates the same section
  const model = { ...loadBenchmark('V3'), section: placeSection(r.lines[0].corners) };
  delete model.expected;
  const a = analyze(model);
  const b = analyze((() => { const m = loadBenchmark('V3'); delete m.expected; return m; })());
  assert.equal(a.valid, true);
  assert.deepEqual(a.section, b.section);
  assert.deepEqual(a.pyramids.map((p) => p.statics && p.statics.FS), b.pyramids.map((p) => p.statics && p.statics.FS));
});

test('U21 circle from two arcs: two corners with bulge 1 each; area pi R^2; Sohle-Mitte uses the extent with the arcs', () => {
  const r = parse('circle_two_arcs.dxf');
  assert.equal(r.ok, true);
  assert.deepEqual(r.lines[0].corners, [[47, 50, 1], [53, 50, 1]]);
  close(r.lines[0].area, Math.PI * 9, 1e-9);
  // the lower arc reaches y = 47: the lowest point is on 0, the middle in X on 0
  const s = placeSection(r.lines[0].corners);
  close(s[0][0], -3); close(s[0][1], 3); close(s[1][0], 3); close(s[1][1], 3);
  assert.equal(s[0][2], 1); assert.equal(s[1][2], 1);
  const b = outlineBounds(s);
  close(b.ymin, 0); close(b.ymax, 6); close(b.xmin, -3); close(b.xmax, 3);
});

test('U21 mm: POLYLINE with VERTEX, unit mm divides by 1000', () => {
  const r = parse('rectangle_mm.dxf');
  assert.equal(r.ok, true);
  assert.equal(r.lines[0].layer, 'MM');
  assert.deepEqual(r.lines[0].corners, [[0, 0], [10000, 0], [10000, 5000], [0, 5000]]);
  assert.deepEqual(placeSection(r.lines[0].corners, { unit: 'mm', place: 'file' }), [[0, 0], [10, 0], [10, 5], [0, 5]]);
  assert.deepEqual(placeSection(r.lines[0].corners, { unit: 'mm', place: 'center' }), [[-5, 0], [5, 0], [5, 5], [-5, 5]]);
});

test('U21 mirrored extrusion (z = -1): X mirrored and the bulge times -1; gives the section of V3 as seen in the world', () => {
  const r = parse('mirrored.dxf');
  assert.equal(r.ok, true);
  assert.deepEqual(r.lines[0].corners, [[-5, 0], [5, 0], [5, 4, 1], [-5, 4]]);
  assert.deepEqual(placeSection(r.lines[0].corners, { place: 'file' }), loadBenchmark('V3').section);
  assert.ok(!Object.is(r.lines[0].corners[0][0], -0));
});

test('U21 open line with the same end and start point: closed, the last point dropped', () => {
  const r = parse('open_same_end.dxf');
  assert.equal(r.ok, true);
  assert.deepEqual(r.lines[0].corners, [[0, 0], [10, 0], [10, 5], [0, 5]]);
  assert.equal(r.lines[0].layer, 'OFFEN');
});

test('U21 two lines on two layers: both in the list, in the order of the file, with their areas', () => {
  const r = parse('two_layers.dxf');
  assert.equal(r.ok, true);
  assert.deepEqual(r.lines.map((l) => l.layer), ['AUSBRUCH', 'AUSBAU']);
  assert.deepEqual(r.lines.map((l) => l.index), [0, 1]);
  close(r.lines[0].area, 50);
  close(r.lines[1].area, 32);
  assert.deepEqual(r.lines[1].corners, [[1, 0.5], [9, 0.5], [9, 4.5], [1, 4.5]]);
});

test('U21 binary DXF: APP_DXF_INVALID', () => {
  assert.deepEqual(parse('binary.dxf'), { ok: false, code: 'APP_DXF_INVALID' });
});

test('U21 no suitable line (LINE, CIRCLE, an open polyline): APP_DXF_NONE', () => {
  assert.deepEqual(parse('none.dxf'), { ok: false, code: 'APP_DXF_NONE' });
});

test('U21 not a DXF: APP_DXF_INVALID', () => {
  for (const text of ['', 'hello world\nthis is not a dxf\n', 'abc\n0\n', null, undefined]) {
    assert.deepEqual(parseDxf(text), { ok: false, code: 'APP_DXF_INVALID' }, String(text));
  }
});

test('U21 area of a closed line with arcs: the sign of the winding does not matter; semicircle on a line', () => {
  close(Math.abs(outlineArea([[0, 0], [10, 0], [10, 5], [0, 5]])), 50);
  close(Math.abs(outlineArea([[0, 5], [10, 5], [10, 0], [0, 0]])), 50);
  // the horseshoe: 10 x 4 plus a half circle of radius 5
  close(Math.abs(outlineArea([[-5, 0], [5, 0], [5, 4, 1], [-5, 4]])), 40 + (Math.PI * 25) / 2, 1e-9);
  // the same with the opposite winding and the opposite sign of the bulge
  close(Math.abs(outlineArea([[-5, 4, -1], [5, 4], [5, 0], [-5, 0]])), 40 + (Math.PI * 25) / 2, 1e-9);
});

test('U21 a polyline with a closing point and a bulge on the last corner (closing segment)', () => {
  const text = [
    '0', 'SECTION', '2', 'ENTITIES',
    '0', 'LWPOLYLINE', '8', 'L', '90', '3', '70', '1', '10', '0', '20', '0', '10', '4', '20', '0', '10', '4', '20', '3', '42', '1',
    '0', 'ENDSEC', '0', 'EOF',
  ].join('\n');
  const r = parseDxf(text);
  assert.equal(r.ok, true);
  // the bulge belongs to the corner (4, 3): the arc runs from (4, 3) back to (0, 0)
  assert.deepEqual(r.lines[0].corners, [[0, 0], [4, 0], [4, 3, 1]]);
});

test('U21 elements outside the ENTITIES section (BLOCKS) are not read', () => {
  const text = [
    '0', 'SECTION', '2', 'BLOCKS',
    '0', 'LWPOLYLINE', '8', 'B', '90', '4', '70', '1', '10', '0', '20', '0', '10', '1', '20', '0', '10', '1', '20', '1', '10', '0', '20', '1',
    '0', 'ENDSEC', '0', 'EOF',
  ].join('\n');
  assert.deepEqual(parseDxf(text), { ok: false, code: 'APP_DXF_NONE' });
});

test('decodeDxfBytes: UTF-8, and windows-1252 for older files; a binary file stays recognisable', () => {
  assert.equal(decodeDxfBytes(new TextEncoder().encode('Stollen Ä ö 日本')), 'Stollen Ä ö 日本');
  assert.equal(decodeDxfBytes(new Uint8Array([0x53, 0xc4, 0xd6, 0xdf])), 'SÄÖß'); // not valid UTF-8
  const bin = readFileSync(path.join(dir, 'binary.dxf'));
  assert.deepEqual(parseDxf(decodeDxfBytes(bin)), { ok: false, code: 'APP_DXF_INVALID' });
  // a file with a layer name in the code page 1252 is read
  const text = read('rectangle.dxf').replace('TUNNEL', 'TÜNNEL');
  const bytes = Uint8Array.from(Buffer.from(text, 'latin1'));
  assert.equal(parseDxf(decodeDxfBytes(bytes)).lines[0].layer, 'TÜNNEL');
});

test('previewPath: closed path inside the box, Y up in the world is up on the screen; empty without extent', () => {
  const d = previewPath([[0, 0], [10, 0], [10, 5], [0, 5]], 72, 48, 3);
  assert.match(d, /^M[\d.]+ [\d.]+(L[\d.]+ [\d.]+)+Z$/);
  const nums = [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
  for (const [x, y] of nums) assert.ok(x >= 3 - 1e-9 && x <= 69 + 1e-9 && y >= 3 - 1e-9 && y <= 45 + 1e-9, `${x} ${y}`);
  // the width 10 fills the width of the box (72 - 6); the point (0, 0) of the world is at the bottom (large y on the screen)
  assert.ok(nums.some(([x, y]) => Math.abs(x - 3) < 0.01 && y > 20));
  // a horseshoe has many points on its arc
  assert.ok((previewPath(parse('horseshoe.dxf').lines[0].corners, 72, 48).match(/L/g) ?? []).length > 50);
  assert.equal(previewPath([[0, 0], [0, 0], [0, 0]], 72, 48), '');
});
