// U13 (SPEC_ETAPPE2B 8): app/lib/three/ holds the files of chapter 2, VERSION.txt is complete and its SHA-256 sums are right, LICENSE is MIT,
// the import map is in index.html; core/ and app/lib/ (except three/) do not import Three.js; the other tabs do not load it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const three = path.join(root, 'app', 'lib', 'three');
const read = (...p) => readFileSync(path.join(root, ...p), 'utf8');

// version 0.187.0 contains no minified build: the unminified files are used (see VERSION.txt)
const FILES = ['three.module.js', 'three.core.js', 'OrbitControls.js', 'LICENSE', 'VERSION.txt'];

test('U13 the files of chapter 2 are there', () => {
  for (const f of FILES) assert.ok(existsSync(path.join(three, f)), f);
});

test('U13 VERSION.txt: version, source, SHA-512 of the package, check noted, date, SHA-256 of every file', () => {
  const text = read('app', 'lib', 'three', 'VERSION.txt');
  const version = /^version: (\d+\.\d+\.\d+)$/m.exec(text);
  assert.ok(version, 'version');
  assert.ok(text.includes(`https://registry.npmjs.org/three/-/three-${version[1]}.tgz`), 'source');
  assert.match(text, /^sha512: sha512-[A-Za-z0-9+/]{86}==$/m);
  assert.match(text, /^sha512-checked: yes/m);
  assert.match(text, /^date: \d{4}-\d{2}-\d{2}$/m);
  const sums = new Map([...text.matchAll(/^ {2}([0-9a-f]{64}) {2}(\S+)$/gm)].map((m) => [m[2], m[1]]));
  for (const f of FILES.filter((x) => x !== 'VERSION.txt')) {
    assert.ok(sums.has(f), `VERSION.txt names ${f}`);
    const actual = createHash('sha256').update(readFileSync(path.join(three, f))).digest('hex');
    assert.equal(actual, sums.get(f), `SHA-256 of ${f}`);
  }
});

test('U13 LICENSE is MIT; the library files are not edited (their imports are the original ones)', () => {
  assert.match(read('app', 'lib', 'three', 'LICENSE'), /^The MIT License/);
  assert.match(read('app', 'lib', 'three', 'three.module.js'), /from '\.\/three\.core\.js'/);
  assert.match(read('app', 'lib', 'three', 'OrbitControls.js'), /from 'three'/);
});

// addresses that are not loaded by the page: links a visitor can follow, canonical address and preview image (metadata)
const PAGE_ADDRESSES = [
  'https://cv.onurkoc.net',
  'https://apps.onurkoc.net',
  'https://apps.onurkoc.net/privacy',
  'https://www.linkedin.com/in/onur-koc-2ba17020/',
  'https://github.com/onurkoc/rockwedge/issues',
  'https://rockwedge.onurkoc.net/app/',
  'https://rockwedge.onurkoc.net/app/og.png',
];

test('U13 the import map in index.html leads "three" to lib/three/three.module.js; no CDN, no npm in the repository', () => {
  const html = read('app', 'index.html');
  const m = /<script type="importmap">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(m, 'import map');
  const map = JSON.parse(m[1]);
  assert.equal(map.imports.three, './lib/three/three.module.js');
  assert.ok(existsSync(path.join(root, 'app', map.imports.three)));
  assert.ok(html.indexOf('importmap') < html.indexOf('type="module"'), 'the map comes before the first module script');
  let page = html.replace(/<!--[\s\S]*?-->/g, '');
  for (const url of PAGE_ADDRESSES) page = page.replaceAll(`"${url}"`, '""');
  assert.ok(!/https?:\/\/(?!registry)/.test(page), 'no other external address in index.html');
  assert.ok(!existsSync(path.join(root, 'node_modules')));
  assert.deepEqual(JSON.parse(read('package.json')), { name: 'rockwedge', private: true, type: 'module' });
});

function filesBelow(dir, exts) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...filesBelow(full, exts));
    else if (exts.includes(path.extname(name))) out.push(full);
  }
  return out;
}

test('U13 core/ and app/lib/ (except three/) do not import Three.js', () => {
  const files = [...filesBelow(path.join(root, 'core'), ['.js']), ...filesBelow(path.join(root, 'app', 'lib'), ['.js']).filter((f) => !f.startsWith(three))];
  assert.ok(files.length > 20);
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    assert.ok(!/from\s+['"]three['"]|import\(\s*['"]three['"]|lib\/three\//.test(text), `${path.relative(root, f)} imports Three.js`);
  }
});

test('U13 only the tab 3D loads Three.js: main.js and the other parts of ui/ do not import it; view3d.js is loaded by a dynamic import', () => {
  const main = read('app', 'main.js');
  assert.ok(!/^import .*view3d/m.test(main), 'no static import of view3d.js');
  assert.match(main, /await import\('\.\/ui\/view3d\.js'\)/);
  for (const f of filesBelow(path.join(root, 'app', 'ui'), ['.js'])) {
    if (f.endsWith(`${path.sep}view3d.js`)) continue;
    assert.ok(!/from\s+['"]three['"]|lib\/three\//.test(readFileSync(f, 'utf8')), `${path.relative(root, f)} imports Three.js`);
  }
  assert.match(read('app', 'ui', 'view3d.js'), /from 'three'/);
  assert.ok(!/<script[^>]*three/i.test(read('app', 'index.html')), 'index.html loads no Three.js file');
});

test('U13 APP_WEBGL_UNAVAILABLE has a German and an English text', async () => {
  const { MESSAGES } = await import('../../app/lib/i18n.js');
  assert.ok(MESSAGES.de.APP_WEBGL_UNAVAILABLE.length > 10);
  assert.ok(MESSAGES.en.APP_WEBGL_UNAVAILABLE.length > 10);
});
