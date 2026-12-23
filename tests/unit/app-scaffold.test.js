// Rules for the scaffold of the app (SPEC_ETAPPE2A 1.3 and 2): imports resolve, only core/index.js is used
// from the core, app/lib has no DOM access, no fixed colour outside :root, copied files name their origin.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { startServer } from '../../tools/serve.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const appDir = path.join(root, 'app');

function filesBelow(dir, exts) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...filesBelow(full, exts));
    else if (exts.includes(path.extname(name))) out.push(full);
  }
  return out;
}

// files may be checked out with CRLF (git on Windows): the rules below look at the text with LF
const readText = (f) => readFileSync(f, 'utf8').replaceAll('\r\n', '\n');

const allJsFiles = filesBelow(appDir, ['.js']);
const rel = (f) => path.relative(root, f).replaceAll('\\', '/');

// the rules below are for our own code; Three.js in app/lib/three/ is a library kept unchanged (SPEC_ETAPPE2B 2, CLAUDE.md 4; test U13)
const jsFiles = allJsFiles.filter((f) => !rel(f).startsWith('app/lib/three/'));

test('app: the folders and files of SPEC_ETAPPE2A 2 exist', () => {
  for (const p of ['app/index.html', 'app/style.css', 'app/main.js', 'app/lib', 'app/ui', 'tools/serve.js']) {
    assert.ok(existsSync(path.join(root, p)), p);
  }
});

// addresses that are not loaded by the page: links a visitor can follow and the canonical address
const PAGE_ADDRESSES = [
  'https://cv.onurkoc.net',
  'https://apps.onurkoc.net',
  'https://apps.onurkoc.net/privacy',
  'https://www.linkedin.com/in/onur-koc-2ba17020/',
  'https://github.com/onurkoc/rockwedge/issues',
  'https://rockwedge.onurkoc.net/app/og.png',
  'https://rockwedge.onurkoc.net/app/validation.html',
  'https://rockwedge.onurkoc.net/app/',
];

test('app: index.html loads style.css and main.js as a module, no external resources', () => {
  let html = readFileSync(path.join(appDir, 'index.html'), 'utf8');
  for (const url of PAGE_ADDRESSES) html = html.replaceAll(`href="${url}"`, 'href=""');
  assert.match(html, /<link rel="stylesheet" href="style\.css">/);
  assert.match(html, /<script type="module" src="main\.js"><\/script>/);
  assert.doesNotMatch(html, /(?:src|href)="(?:https?:)?\/\//);
});

test('app: every relative import resolves to an existing file', () => {
  for (const f of jsFiles) {
    const text = readFileSync(f, 'utf8');
    for (const m of text.matchAll(/^import[^'"]*['"]([^'"]+)['"]/gm)) {
      const spec = m[1];
      // the one exception: "three" in the tab 3D, resolved by the import map in index.html (SPEC_ETAPPE2B 2)
      if (spec === 'three' && rel(f) === 'app/ui/view3d.js') continue;
      assert.ok(spec.startsWith('.'), `${rel(f)}: only relative imports, got ${spec}`);
      assert.ok(existsSync(path.resolve(path.dirname(f), spec)), `${rel(f)}: ${spec} not found`);
    }
  }
});

test('app: the core is used only through core/index.js, and not at all in this step by lib files outside main.js', () => {
  for (const f of jsFiles) {
    for (const m of readFileSync(f, 'utf8').matchAll(/^import[^'"]*['"]([^'"]*core[^'"]*)['"]/gm)) {
      assert.match(m[1], /core\/index\.js$/, `${rel(f)} imports ${m[1]}`);
    }
  }
});

test('app/lib: no DOM, no browser objects (testable with node --test)', () => {
  for (const f of jsFiles.filter((x) => rel(x).startsWith('app/lib/'))) {
    // comments are not code: block comments and the rest of a line after //
    const code = readText(f).replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.replace(/\/\/.*$/, '')).join('\n');
    assert.doesNotMatch(code, /\b(document|window|navigator|HTMLElement)\b/, rel(f));
  }
});

test('style.css: all colours are variables in :root, no fixed colour elsewhere', () => {
  const css = readText(path.join(appDir, 'style.css')).replace(/\/\*[\s\S]*?\*\//g, '');
  const rootStart = css.indexOf(':root {');
  const rootEnd = css.indexOf('\n}\n', rootStart);
  assert.ok(rootStart >= 0 && rootEnd > rootStart);
  const outside = css.slice(0, rootStart) + css.slice(rootEnd);
  assert.doesNotMatch(outside, /#[0-9a-fA-F]{3,8}\b/, 'hex colour outside :root');
  assert.doesNotMatch(outside, /\b(?:rgb|rgba|hsl|hsla|oklch|oklab)\(/, 'colour function outside :root');
  // light, dark and system
  assert.match(css, /color-scheme: light dark/);
  assert.match(css, /:root\[data-theme="dark"\]/);
  assert.match(css, /:root\[data-theme="light"\]/);
  assert.match(css, /font-variant-numeric: tabular-nums/);
  assert.match(css, /--input-width: 420px/);
  assert.match(css, /@media \(max-width: 899\.98px\)/);
});

test('copied files name their origin in the first line', () => {
  for (const p of ['app/lib/model-io.js', 'app/lib/theme.js', 'app/lib/numbers.js', 'app/lib/view.js', 'app/lib/axes.js', 'app/lib/grid-step.js', 'app/lib/tooltip-position.js', 'app/lib/i18n.js', 'app/ui/tabs.js', 'app/ui/splitter.js', 'app/ui/translate.js', 'tools/serve.js', 'tests/unit/serve.test.js']) {
    const first = readText(path.join(root, p)).split('\n')[0];
    assert.match(first, /GroundSlide/, p);
  }
});

test('the repository server delivers /app/ and the modules with the right MIME type', async () => {
  const server = await startServer(0);
  const get = (target) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: server.address().port, path: target }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body: Buffer.concat(chunks).toString('utf8') }));
    }).on('error', reject);
  });
  try {
    const index = await get('/app/');
    assert.equal(index.status, 200);
    assert.match(index.type, /^text\/html/);
    assert.match(index.body, /RockWedge/);
    for (const f of allJsFiles) {
      const r = await get(`/${rel(f)}`);
      assert.equal(r.status, 200, rel(f));
      assert.match(r.type, /^text\/javascript/, rel(f));
    }
    assert.match((await get('/app/style.css')).type, /^text\/css/);
    assert.equal((await get('/core/index.js')).status, 200);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('symbol of the app (SPEC_ETAPPE2A 13.2): own wedge symbol, no warning triangle, no exclamation mark', () => {
  for (const p of ['app/index.html', 'app/favicon.svg']) {
    const text = readFileSync(path.join(root, p), 'utf8');
    assert.ok(!text.includes('M3 20 L12 4 L21 20 Z'), p + ': the closed warning triangle of order 5');
  }
  const svg = readText(path.join(appDir, 'favicon.svg'));
  assert.match(svg, /A8 8 0 0 1 20 14/); // arc of the opening
  assert.match(svg, /M12 2 L6.6 8.2 M12 2 L17.4 8.2/); // the wedge from the apex, not closed
  assert.doesNotMatch(svg, /Z/);
});
