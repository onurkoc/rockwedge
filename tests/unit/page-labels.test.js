// U26: the labels of the 2D picture of the result document (SPEC_ETAPPE2C 15 point 1): for V1 to V6 and H8 the frame of every label (as lib/label-layout.js
// places it) lies inside the picture, for the page section after the cut at the top and bottom and with the text of 8 pt. The views: the fitted view in
// several window sizes (tall windows are cut) and zoomed views (the apex of a wedge lies outside the section).

import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../../app/lib/calc.js';
import { buildDrawing } from '../../app/lib/section-draw.js';
import { fitView, zoomAt, worldToScreen } from '../../app/lib/view.js';
import { viewTicks } from '../../app/lib/axes.js';
import { pageGraphic, FONT_PX, mmToPx, MAX_HEIGHT_MM } from '../../app/lib/page-graphic.js';
import { layoutLabels, estimateTextWidth } from '../../app/lib/label-layout.js';
import { labelItems, arrowsBox, axisTexts, boltNamePosition, textRect } from '../../app/lib/label-items.js';
import { translate } from '../../app/lib/i18n.js';
import { formatTrendPlunge } from '../../app/lib/direction.js';
import { loadBenchmark } from './helpers.js';

const FIT_MARGIN = 56; // as in ui/sketch.js
const LEGEND_PX = 60; // the legend takes this off the height of the picture (about)
const LINE_HEIGHT = (FONT_PX * 15) / 12; // as in ui/sketch.js pageSvg
const SIZES = [{ width: 900, height: 600 }, { width: 1400, height: 900 }, { width: 1000, height: 1000 }, { width: 700, height: 1100 }, { width: 1600, height: 500 }];
const NAMES = ['V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'H8'];

function labelsOnPage(model, drawing, view, size, lang, clamp) {
  const pg = pageGraphic({ view, size, maxHeightPx: mmToPx(MAX_HEIGHT_MM) - LEGEND_PX });
  const measure = (str) => estimateTextWidth(str, FONT_PX);
  const items = labelItems({ wedges: drawing.wedges, model, lang, view: pg.view, measure, lineHeight: LINE_HEIGHT });
  const look = translate(lang, 'ui.sk.lookDirection', { direction: formatTrendPlunge(model.axis.trend, model.axis.plunge) });
  const arrows = arrowsBox({ right: translate(lang, model.axis.plunge === 90 ? 'ui.sk.east' : 'ui.sk.right'), look, measure });
  const placed = layoutLabels(items, { width: pg.width, height: pg.height }, [arrows], { clamp });
  // distance of the frame of a label to the edges of the picture (negative: it sticks out)
  const distances = placed.map((p) => Math.min(p.x, p.y, pg.width - p.x - p.w, pg.height - p.y - p.h));
  return { pg, placed, distances };
}

function scenes(drawing) {
  const out = SIZES.map((size) => ({ name: `fit ${size.width}x${size.height}`, size, view: fitView(drawing.bounds, size, FIT_MARGIN) }));
  const size = { width: 1000, height: 700 };
  const fitted = fitView(drawing.bounds, size, FIT_MARGIN);
  for (const [fx, fy, factor] of [[0.5, 0.2, 2.5], [0.5, 0.8, 2.5], [0.2, 0.5, 3], [0.9, 0.9, 4]]) out.push({ name: `zoom ${factor} at ${fx}/${fy}`, size, view: zoomAt(fitted, fx * size.width, fy * size.height, factor) });
  return out;
}

for (const lang of ['de', 'en']) {
  test(`U26 ${lang}: the label frames lie inside the 2D picture of the document (V1 to V6, H8)`, (t) => {
    const rows = [];
    for (const name of NAMES) {
      const model = loadBenchmark(name);
      delete model.expected;
      const drawing = buildDrawing(model, calculate(model), new Set());
      assert.ok(drawing.bounds && drawing.wedges.length > 0, `${name}: wedges to label`);
      let smallest = Infinity;
      let count = 0;
      for (const scene of scenes(drawing)) {
        const { placed, distances } = labelsOnPage(model, drawing, scene.view, scene.size, lang, true);
        assert.equal(placed.length, drawing.wedges.length);
        distances.forEach((d, i) => assert.ok(d >= 0, `${name} ${scene.name} ${placed[i].id}: the frame sticks out by ${(-d).toFixed(1)} px`));
        smallest = Math.min(smallest, ...distances);
        if (scene.name === 'fit 1400x900') count = placed.length;
      }
      rows.push(`${name}: ${count} labels, smallest distance to the frame ${smallest.toFixed(1)} px`);
    }
    t.diagnostic(rows.join(' | '));
  });
}

test('U26: the cause: without the clamp a zoomed view of V3 leaves a label across the frame', () => {
  const model = loadBenchmark('V3');
  delete model.expected;
  const drawing = buildDrawing(model, calculate(model), new Set());
  const out = scenes(drawing).filter((s) => s.name.startsWith('zoom')).map((s) => labelsOnPage(model, drawing, s.view, s.size, 'de', false));
  assert.ok(out.some((r) => r.distances.some((d) => d < 0)), 'a label of a wedge whose apex lies outside is not inside');
});

test('U26: layoutLabels with clamp keeps every label with its free space inside, also for anchors outside; without the option nothing changes', () => {
  const area = { width: 300, height: 200 };
  const items = [{ id: 'a', ax: 150, ay: 400, w: 100, h: 40 }, { id: 'b', ax: -50, ay: 10, w: 100, h: 40 }, { id: 'c', ax: 500, ay: 90, w: 100, h: 40 }];
  for (const p of layoutLabels(items, area, [], { clamp: true })) {
    assert.ok(p.x >= 2 && p.y >= 2 && p.x + p.w <= area.width - 2 && p.y + p.h <= area.height - 2, `${p.id} inside`);
    assert.ok(p.leader, `${p.id} has a leader to its anchor outside`);
  }
  const inside = [{ id: 'a', ax: 140, ay: 70, w: 100, h: 40 }];
  assert.deepEqual(layoutLabels(inside, area, [], { clamp: true }), layoutLabels(inside, area, []));
  assert.ok(layoutLabels(items, area).some((p) => p.y + p.h > area.height), 'default: as before, may stick out');
});

// ---- 16 point 2: the names of the bolts and the texts of the axes ----

const NAMES_BOLTS = [...NAMES, 'A1', 'A2'];

/** Frames of the bolt names and of the axis texts (marks and titles) of the page graphic; the distance to the edges of the picture of each. */
function textsOnPage(model, drawing, view, size, lang) {
  const pg = pageGraphic({ view, size, maxHeightPx: mmToPx(MAX_HEIGHT_MM) - LEGEND_PX });
  const area = { width: pg.width, height: pg.height };
  const measure = (str) => estimateTextWidth(str, FONT_PX);
  const bolts = drawing.bolts.map((b) => {
    const p = boltNamePosition({ end: worldToScreen(pg.view, b.to[0], b.to[1]), text: b.id, measure, size: area, fontPx: FONT_PX, pageMode: true });
    return { text: b.id, rect: textRect({ x: p.x, y: p.y, w: p.w, fontPx: FONT_PX }) };
  });
  const axes = axisTexts({ ticks: viewTicks(pg.view, area), size: area, titles: { x: translate(lang, 'ui.sk.axisX'), y: translate(lang, 'ui.sk.axisY') }, measure, fontPx: FONT_PX, pageMode: true })
    .map((a) => ({ text: a.text, kind: a.kind, rect: textRect({ x: a.x, y: a.y, w: a.w, fontPx: FONT_PX, anchor: a.anchor }) }));
  const dist = (r) => Math.min(r.x, r.y, area.width - r.x - r.w, area.height - r.y - r.h);
  return { bolts: bolts.map((b) => ({ ...b, d: dist(b.rect) })), axes: axes.map((a) => ({ ...a, d: dist(a.rect) })) };
}

for (const lang of ['de', 'en']) {
  test(`U26 ${lang}: the names of the bolts and the texts of the axes lie inside the 2D picture of the document (V1 to V6, H8, A1, A2)`, (t) => {
    const rows = [];
    for (const name of NAMES_BOLTS) {
      const model = loadBenchmark(name);
      delete model.expected;
      const drawing = buildDrawing(model, calculate(model), new Set());
      assert.ok(drawing.bounds, `${name}: a drawing`);
      if (name.startsWith('A')) assert.ok(drawing.bolts.length > 0, `${name}: bolts to name`);
      let smallest = Infinity;
      let counts = null;
      for (const scene of scenes(drawing)) {
        const { bolts, axes } = textsOnPage(model, drawing, scene.view, scene.size, lang);
        for (const item of [...bolts.map((b) => ({ ...b, what: 'bolt' })), ...axes.map((a) => ({ ...a, what: a.kind }))]) {
          assert.ok(item.d >= 0, `${name} ${scene.name} ${item.what} "${item.text}": the frame sticks out by ${(-item.d).toFixed(1)} px`);
          smallest = Math.min(smallest, item.d);
        }
        if (scene.name === 'fit 1400x900') counts = { bolts: bolts.length, marks: axes.filter((a) => a.kind === 'mark').length, titles: axes.filter((a) => a.kind === 'title').length };
      }
      assert.equal(counts.titles, 2);
      assert.ok(counts.marks > 0, `${name}: marks on the axes`);
      rows.push(`${name}: ${drawing.wedges.length} wedge labels, ${counts.bolts} bolt names, ${counts.marks} axis marks + ${counts.titles} titles, smallest distance ${smallest.toFixed(1)} px`);
    }
    t.diagnostic(rows.join(' | '));
  });
}

test('U26: the position of the texts is the rule of the screen when the page mode is off (bolt name 10 px right, 4 px down; marks from 20 and 24 px)', () => {
  const measure = (str) => str.length * 6;
  const size = { width: 400, height: 300 };
  assert.deepEqual(boltNamePosition({ end: [390, 5], text: 'B1', measure, size, fontPx: 10 }), { x: 400, y: 9, w: 12 }); // outside: as before on the screen
  assert.deepEqual(boltNamePosition({ end: [390, 5], text: 'B1', measure, size, fontPx: 10, pageMode: true }), { x: 386, y: 10, w: 12 });
  const ticks = { x: [{ label: '-5', px: 10 }, { label: '0', px: 200 }, { label: '5', px: 395 }], y: [{ label: '1', px: 10 }, { label: '2', px: 100 }, { label: '3', px: 290 }] };
  const texts = (pageMode) => axisTexts({ ticks, size, titles: { x: 'X', y: 'Y' }, measure, fontPx: 10, pageMode }).filter((a) => a.kind === 'mark').map((a) => a.text);
  assert.deepEqual(texts(false), ['0', '5', '2']); // X from 20 px, Y from 24 px to 18 px above the bottom
  assert.deepEqual(texts(true), ['0', '2']); // the page: 20 px from the right edge too
});
