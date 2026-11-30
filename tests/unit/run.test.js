import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { analyze } from '../../core/index.js';
import { renderSvg, formatTable, formatErrors } from '../../tools/run.js';
import { loadBenchmark, validModel } from './helpers.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const RUN = path.join(here, '..', '..', 'tools', 'run.js');

test('table lists all pyramids and warnings', () => {
  const m = loadBenchmark('H2');
  const t = formatTable(m, analyze(m));
  for (const c of ['000', '001', '010', '011', '100', '101', '110', '111']) assert.ok(t.includes(c));
  assert.ok(t.includes('W_JOINT_PARALLEL_AXIS'));
});

test('SVG: structure, escaping, no belowMinimum wedge drawn', () => {
  const m = loadBenchmark('L1');
  m.meta.name = 'A & B <c> "d"';
  const svg = renderSvg(m, analyze(m));
  assert.ok(svg.startsWith('<?xml'));
  assert.ok(svg.includes('version="1.1"'));
  assert.ok(svg.includes('A &amp; B &lt;c&gt; &quot;d&quot;'));
  assert.ok(!/A & B/.test(svg));
  assert.ok(svg.includes('vector-effect="non-scaling-stroke"'));
  assert.ok(svg.includes('111 · Firste · V=16.404 m³'));
  assert.ok(!svg.includes('011 · '), 'belowMinimum wedge must not be labelled in the drawing');
  assert.ok(svg.includes('unter Mindestgrösse: 011'));
  assert.equal((svg.match(/<svg /g) || []).length, 1);
  assert.equal((svg.match(/<\/svg>/g) || []).length, 1);
});

test('CLI: table, --json, --svg and invalid model with exit code 1', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'rw-'));
  try {
    const good = path.join(dir, 'm.json');
    writeFileSync(good, JSON.stringify(validModel()));
    let r = spawnSync(process.execPath, [RUN, good, '--svg', path.join(dir, 'o.svg')], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(readFileSync(path.join(dir, 'o.svg'), 'utf8').includes('</svg>'));
    r = spawnSync(process.execPath, [RUN, good, '--json'], { encoding: 'utf8' });
    assert.equal(r.status, 0);
    assert.equal(JSON.parse(r.stdout).pyramids.length, 8);

    const bad = path.join(dir, 'b.json');
    writeFileSync(bad, JSON.stringify(validModel({ rock: { unitWeight: 0 } })));
    r = spawnSync(process.execPath, [RUN, bad], { encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.ok(r.stderr.includes('E_ROCK_INVALID'));
    r = spawnSync(process.execPath, [RUN, path.join(dir, 'missing.json')], { encoding: 'utf8' });
    assert.equal(r.status, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('formatErrors prints E_INTERNAL like other errors', () => {
  const text = formatErrors({ errors: [{ code: 'E_INTERNAL', message: 'unexpected internal error: boom', path: '' }] });
  assert.ok(text.includes('E_INTERNAL'));
  assert.ok(text.includes('boom'));
});

test('table (1b): movement mode in German, FS, effective bolts, mode in header', () => {
  const m = loadBenchmark('V4');
  const t = formatTable(m, analyze(m));
  assert.ok(t.includes('Rechenmodus: characteristic'));
  assert.ok(t.includes('gleitet auf J1/J2'));
  assert.ok(t.includes('gleitet auf J3'));
  assert.ok(t.includes('fällt'));
  assert.ok(t.includes('stabil'));
  assert.ok(t.includes('FS 4.201'));
  assert.ok(t.includes('Wirksame Anker'));
  assert.ok(t.includes('Anker B1 wirksam'));
  const h = loadBenchmark('H4');
  assert.ok(formatTable(h, analyze(h)).includes('gleitet auf J3'));
});

test('table (1b): mode sia shows utilisation and verdict and notes', () => {
  const m = loadBenchmark('H8');
  const t = formatTable(m, analyze(m));
  assert.ok(t.includes('Rechenmodus: sia'));
  assert.ok(t.includes('μ 1.249 nicht erfüllt'));
  assert.ok(t.includes('N_SIA_BOLT_GZ2'));
  const h1 = loadBenchmark('H1');
  h1.analysis.mode = 'sia';
  assert.ok(formatTable(h1, analyze(h1)).includes('μ ∞ nicht erfüllt'));
});

test('SVG (1b): bolts solid if effective, dashed otherwise, mode in header, mode and FS in labels', () => {
  const m = loadBenchmark('H7'); // B1 effective on the roof wedge, B2 not
  const svg = renderSvg(m, analyze(m));
  assert.ok(svg.includes('Rechenmodus: characteristic'));
  assert.equal((svg.match(/stroke-dasharray="6 4"/g) || []).length, 1);
  assert.ok(svg.includes('B2 (unwirksam)'));
  assert.ok(svg.includes('fällt · FS 1.234'));
  const v = loadBenchmark('V3');
  const svg2 = renderSvg(v, analyze(v));
  assert.ok(svg2.includes('gleitet auf J3 · FS 0.011'));
  assert.ok(!svg2.includes('stroke-dasharray'));
  const h8 = loadBenchmark('H8');
  assert.ok(renderSvg(h8, analyze(h8)).includes('μ 1.249 nicht erfüllt'));
});
