// U23: graphic export (SPEC_ETAPPE2C 6): the SVG is complete by itself, the file names, the colours (light), the helpers of the export without DOM.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exportFileName, EXPORT_FORMATS, PNG_SCALE, parseCssColor, pxNumber, dashArray, flowLayout, standaloneProblems, EXPORT_FONT } from '../../app/lib/svg-export.js';
import { netLayout, netSvg } from '../../app/lib/net-draw.js';
import { buildNetData } from '../../app/lib/net-data.js';
import { translate } from '../../app/lib/i18n.js';
import { loadBenchmark } from './helpers.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const GOOD = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50" viewBox="0 0 100 50"><rect x="0" y="0" width="100" height="50" fill="#ffffff"/><text x="5" y="20" font-size="12" fill="#1a1d24">J1</text></svg>';

test('U23 file names: <Name>_2d.svg|png, <Name>_stereonet.svg|png, <Name>_3d.png; the name as when the model is saved', () => {
  const m = { meta: { name: 'Vergleichsfall V4' } };
  assert.equal(exportFileName(m, '2d', 'svg'), 'Vergleichsfall V4_2d.svg');
  assert.equal(exportFileName(m, '2d', 'png'), 'Vergleichsfall V4_2d.png');
  assert.equal(exportFileName(m, 'stereonet', 'svg'), 'Vergleichsfall V4_stereonet.svg');
  assert.equal(exportFileName(m, 'stereonet', 'png'), 'Vergleichsfall V4_stereonet.png');
  assert.equal(exportFileName(m, '3d', 'png'), 'Vergleichsfall V4_3d.png');
  // characters that a file name cannot have, and no name
  assert.equal(exportFileName({ meta: { name: 'a/b:c*d?' } }, '2d', 'svg'), 'a_b_c_d__2d.svg');
  assert.equal(exportFileName({}, '3d', 'png'), 'rockwedge_3d.png');
  assert.equal(exportFileName(null, 'stereonet', 'svg'), 'rockwedge_stereonet.svg');
  // 3D only as PNG; unknown view or format
  assert.deepEqual(EXPORT_FORMATS, { '2d': ['svg', 'png'], stereonet: ['svg', 'png'], '3d': ['png'] });
  assert.throws(() => exportFileName(m, '3d', 'svg'));
  assert.throws(() => exportFileName(m, 'result', 'png'));
  assert.throws(() => exportFileName(m, '2d', 'pdf'));
  // the same base name as the saved file
  assert.equal(exportFileName(m, '2d', 'svg').replace('_2d.svg', ''), 'Vergleichsfall V4');
});

test('U23 PNG scale 2', () => {
  assert.equal(PNG_SCALE, 2);
});

test('U23 an SVG that is complete by itself passes the check', () => {
  assert.deepEqual(standaloneProblems(GOOD), []);
  assert.deepEqual(standaloneProblems(`<?xml version="1.0" encoding="UTF-8"?>\n${GOOD}\n`), []);
  // a link inside the file is fine
  assert.deepEqual(standaloneProblems(GOOD.replace('<rect', '<defs><clipPath id="a"><rect width="1" height="1"/></clipPath></defs><g clip-path="url(#a)"><rect') .replace('/><text', '/></g><text')), []);
});

test('U23 the check finds everything that ties an SVG to style.css or to the page', () => {
  const bad = [
    ['var(--', GOOD.replace('fill="#ffffff"', 'style="fill: var(--sketch-bg)"')],
    ['var(--', GOOD.replace('fill="#ffffff"', 'fill="var(--color-text)"')],
    ['class attribute', GOOD.replace('<rect ', '<rect class="sk-outline" ')],
    ['style attribute', GOOD.replace('<rect ', '<rect style="fill: red" ')],
    ['light-dark()', GOOD.replace('#ffffff', 'light-dark(#fff, #000)')],
    ['color-mix()', GOOD.replace('#ffffff', 'color-mix(in srgb, red, blue)')],
    ['color(srgb …)', GOOD.replace('#ffffff', 'color(srgb 1 1 1)')],
    ['<style> element', GOOD.replace('<rect', '<style>.a{fill:red}</style><rect')],
    ['link or @import', GOOD.replace('<rect', '<link href="style.css"/><rect')],
    ['image, foreignObject or script', GOOD.replace('<rect', '<image href="x.png"/><rect')],
    ['reference to something outside the file', GOOD.replace('<rect', '<use href="other.svg#a"/><rect')],
    ['url() that does not point inside the file', GOOD.replace('fill="#ffffff"', 'fill="url(style.css#a)"')],
    ['xmlns missing', GOOD.replace(' xmlns="http://www.w3.org/2000/svg"', '')],
    ['width missing', GOOD.replace(' width="100"', '')],
    ['viewBox missing', GOOD.replace(' viewBox="0 0 100 50"', '')],
  ];
  for (const [what, svg] of bad) assert.ok(standaloneProblems(svg).some((p) => p.includes(what)), `${what}: ${standaloneProblems(svg)}`);
  assert.deepEqual(standaloneProblems('no svg here'), ['no <svg> element']);
});

test('U23 colours of the computed styles: light values as fixed #rrggbb with opacity (the browser reports rgb() of the light scheme)', () => {
  assert.deepEqual(parseCssColor('rgb(26, 29, 36)'), { color: '#1a1d24', opacity: 1 });
  assert.deepEqual(parseCssColor('rgb(255 255 255 / 0.88)'), { color: '#ffffff', opacity: 0.88 });
  assert.deepEqual(parseCssColor('rgba(0, 0, 0, 0.5)'), { color: '#000000', opacity: 0.5 });
  assert.deepEqual(parseCssColor('color(srgb 1 0.5 0)'), { color: '#ff8000', opacity: 1 });
  assert.deepEqual(parseCssColor('none'), { color: 'none', opacity: 1 });
  assert.deepEqual(parseCssColor('transparent'), { color: 'none', opacity: 1 });
  assert.equal(parseCssColor('light-dark(red, blue)'), null);
  assert.equal(parseCssColor('var(--x)'), null);
  assert.equal(parseCssColor('oklch(0.5 0.1 200)'), null);
  assert.equal(pxNumber('1.75px'), '1.75');
  assert.equal(pxNumber('2'), '2');
  assert.equal(pxNumber('auto'), null);
  assert.equal(dashArray('8px, 3px'), '8 3');
  assert.equal(dashArray('none'), null);
  assert.ok(EXPORT_FONT.includes('Arial'));
});

test('U23 style.css: the ground of the export is white, the export classes use variables (light-dark() resolves in the hidden box with color-scheme: light)', () => {
  const css = readFileSync(path.join(root, 'app', 'style.css'), 'utf8').replaceAll('\r\n', '\n');
  assert.match(css, /--export-ground: #ffffff;/);
  for (const cls of ['ex-ground', 'ex-frame', 'ex-text', 'ex-swatch']) assert.match(css, new RegExp(`\\.${cls}\\b`), cls);
  assert.match(css, /\.ex-ground \{ fill: var\(--export-ground\)/);
  // the colours of the drawing are pairs light-dark(light, dark): the first value is the light one, brighter than the second for the grounds
  const bg = css.match(/--sketch-bg: light-dark\(#([0-9a-f]{6}), #([0-9a-f]{6})\)/);
  assert.ok(bg && parseInt(bg[1], 16) > parseInt(bg[2], 16), 'ground: light value first');
  const surface = css.match(/--color-surface: light-dark\(#([0-9a-f]{6}), #([0-9a-f]{6})\)/);
  assert.ok(surface && parseInt(surface[1], 16) > parseInt(surface[2], 16));
});

test('U23 the code of the export does not use fixed colours or the dark scheme: the hidden box is light, the page is not touched', () => {
  const ui = readFileSync(path.join(root, 'app', 'ui', 'svg-export.js'), 'utf8');
  assert.match(ui, /color-scheme:light/);
  assert.match(ui, /host\.remove\(\)/); // the box is removed again
  assert.ok(!/classList\.(add|remove|toggle)\(['"]dark/.test(ui));
  const view3d = readFileSync(path.join(root, 'app', 'ui', 'view3d.js'), 'utf8');
  assert.match(view3d, /probe\.style\.colorScheme = 'light'/);
  assert.match(view3d, /probe\.style\.colorScheme = ''/); // and back in the finally block
  assert.match(view3d, /setClearColor\(0x000000, 0\)/); // the transparent ground of the screen is restored
});

test('U23 flow layout of the legend: a new row when the next item would not fit', () => {
  assert.deepEqual(flowLayout([40, 40, 40], 200, 10), { positions: [{ x: 0, row: 0 }, { x: 50, row: 0 }, { x: 100, row: 0 }], rows: 1 });
  assert.deepEqual(flowLayout([100, 100, 100], 230, 10), { positions: [{ x: 0, row: 0 }, { x: 110, row: 0 }, { x: 0, row: 1 }], rows: 2 });
  assert.deepEqual(flowLayout([300], 100, 10), { positions: [{ x: 0, row: 0 }], rows: 1 });
  assert.deepEqual(flowLayout([], 100, 10), { positions: [], rows: 0 });
});

test('U23 the markup of the stereonet that is exported: an <svg> with size and, before the inlining, only classes (the browser makes them fixed values)', () => {
  const t = (k, p) => translate('de', k, p);
  const model = loadBenchmark('V3');
  const layout = netLayout(buildNetData(model), 800, 600, t);
  const markup = netSvg(layout, { grid: true }, t('ui.sn.graphic'));
  assert.match(markup, /^<svg class="net" xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 800 600" width="800" height="600"/);
  // the elements that the export leaves out (invisible areas of the mouse, tooltips) exist in it
  assert.ok(markup.includes('net-hit') && markup.includes('data-tip='));
  // and the check says what the inlining has to do
  const problems = standaloneProblems(markup);
  assert.ok(problems.includes('class attribute') && problems.some((p) => p.includes('var(--')) === false);
});

test('SPEC_ETAPPE2C 14: no highlight of a chosen wedge or bolt in an export; the success message is a toast, not the notice line', () => {
  const sketch = readFileSync(path.join(root, 'app', 'ui', 'sketch.js'), 'utf8');
  assert.match(sketch, /if \(forExport\) \{\s*selected = null;\s*selectedBoltId = null;/);
  assert.match(sketch, /finally \{\s*selected = keep\.selected;\s*selectedBoltId = keep\.selectedBoltId;/); // the screen gets its choice back
  const view3d = readFileSync(path.join(root, 'app', 'ui', 'view3d.js'), 'utf8');
  assert.match(view3d, /const keepSelected = selected;[^\n]*\r?\n\s*selected = null;/);
  assert.match(view3d, /selected = keepSelected;/);
  const main = readFileSync(path.join(root, 'app', 'main.js'), 'utf8');
  assert.match(main, /showToast\(translate\(state\.lang, 'APP_EXPORTED'/);
  assert.ok(!/code: 'APP_EXPORTED'/.test(main)); // not a message of the notice line (it would shift the drawing)
  assert.match(main, /code: 'APP_EXPORT_FAILED'/); // a failure stays a message
});

// ---- the halo of a text (SPEC_ETAPPE2C 15 point 3): a copy in the file, one element in the result document ----

/** A small stand-in for an SVG element: attributes, clone, parent with insertBefore. */
function fakeText(attrs) {
  const el = {
    attrs: new Map(Object.entries(attrs)),
    parent: null,
    getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; },
    setAttribute(k, v) { this.attrs.set(k, String(v)); },
    hasAttribute(k) { return this.attrs.has(k); },
    removeAttribute(k) { this.attrs.delete(k); },
    cloneNode() { const c = fakeText(Object.fromEntries(this.attrs)); c.parentNode = this.parentNode; return c; },
  };
  return el;
}
function inParent(el) {
  const list = [el];
  const parentNode = { insertBefore(node, ref) { list.splice(list.indexOf(ref), 0, node); } };
  el.parentNode = parentNode;
  return list;
}
const outlined = () => fakeText({ fill: '#2f9e44', stroke: '#fbfbfd', 'stroke-width': '4', 'stroke-linejoin': 'round', 'stroke-opacity': '0.9' });

test('halo (SPEC_ETAPPE2C 15 point 3): in the exported file an outlined text gets a copy below that carries the outline (as before)', async () => {
  const { applyTextHalo } = await import('../../app/ui/svg-export.js');
  const el = outlined();
  const list = inParent(el);
  applyTextHalo(el, 4);
  assert.equal(list.length, 2, 'copy and text');
  const [halo, text] = list;
  assert.equal(halo.getAttribute('fill'), '#fbfbfd');
  assert.equal(halo.getAttribute('fill-opacity'), '0.9');
  assert.equal(text.getAttribute('stroke'), 'none');
  assert.ok(!text.hasAttribute('stroke-width'));
});

test('halo (SPEC_ETAPPE2C 15 point 3): in the result document an outlined text stays one element with paint-order: stroke, no copy', async () => {
  const { applyTextHalo } = await import('../../app/ui/svg-export.js');
  const el = outlined();
  const list = inParent(el);
  applyTextHalo(el, 4, { haloCopy: false });
  assert.equal(list.length, 1, 'no copy');
  assert.equal(el.getAttribute('paint-order'), 'stroke');
  assert.equal(el.getAttribute('stroke'), '#fbfbfd');
  assert.equal(el.getAttribute('fill'), '#2f9e44');
  assert.equal(el.getAttribute('stroke-width'), '4');
  assert.equal(el.getAttribute('stroke-linejoin'), 'round');
  // a text without an outline is left alone in both ways
  for (const haloCopy of [true, false]) {
    const plain = fakeText({ fill: '#000', stroke: 'none' });
    const l = inParent(plain);
    applyTextHalo(plain, 0, { haloCopy });
    assert.equal(l.length, 1);
    assert.ok(!plain.hasAttribute('paint-order'));
  }
});
