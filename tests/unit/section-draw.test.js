// What the cross-section graphic shows (SPEC_ETAPPE2A 6.1): outline with arcs, bolts, wedges, labels, legend.

import test from 'node:test';
import assert from 'node:assert/strict';
import { outlineSegments, outlinePolygon, inputCorners, nearestOnPolygon, boltSegments, buildDrawing, svgArcFlags } from '../../app/lib/section-draw.js';
import { layoutLabels, labelsOverlap, estimateTextWidth } from '../../app/lib/label-layout.js';
import { jointId, motionText, safetyText, zoneText, wedgeLabelLines } from '../../app/lib/wedge-text.js';
import { legendItems } from '../../app/lib/legend.js';
import { calculate } from '../../app/lib/calc.js';
import { analyze } from '../../core/index.js';
import { loadBenchmark } from './helpers.js';

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);
const area = (poly) => poly.reduce((s, p, i) => s + (p[0] * poly[(i + 1) % poly.length][1] - poly[(i + 1) % poly.length][0] * p[1]), 0) / 2;

test('outline: lines and the arc of a horseshoe (bulge 1 = half circle, radius = chord / 2)', () => {
  const seg = outlineSegments(loadBenchmark('L1').section); // [[-3.5,0],[3.5,0],[3.5,3.2,1],[-3.5,3.2]]
  assert.deepEqual(seg.map((s) => s.kind), ['line', 'line', 'arc', 'line']);
  const arc = seg[2];
  close(arc.radius, 3.5);
  close(arc.center[0], 0);
  close(arc.center[1], 3.2);
  assert.equal(arc.ccw, true);
  assert.equal(arc.large, false);
  assert.deepEqual(arc.from, [3.5, 3.2]);
  assert.deepEqual(arc.to, [-3.5, 3.2]);
});

test('outline: radius r = s / (2 sin(theta / 2)), large arc, negative bulge, full circle from two corners', () => {
  const quarter = outlineSegments([[0, 0], [1, 0, Math.tan(Math.PI / 8)], [1, 1]])[1]; // theta = 4 atan(tan(22.5 deg)) = 90 deg
  close(quarter.theta, Math.PI / 2);
  close(quarter.radius, 1 / (2 * Math.sin(Math.PI / 4))); // chord 1, theta 90 degrees
  const three = outlineSegments([[0, 0], [2, 0, Math.tan(Math.PI * 3 / 8)], [2, 2]])[1]; // theta = 270 deg
  assert.equal(three.large, true);
  close(three.radius, Math.hypot(0, 2) / (2 * Math.sin((Math.PI * 3) / 4)));
  const neg = outlineSegments([[0, 0], [2, 0, -0.5], [2, 2]])[1];
  assert.equal(neg.ccw, false);
  assert.ok(neg.theta < 0);
  const circle = outlineSegments([[5, 0, 1], [-5, 0, 1]]);
  assert.deepEqual(circle.map((s) => s.kind), ['arc', 'arc']);
  close(circle[0].radius, 5);
  close(circle[1].radius, 5);
  close(circle[0].center[1], 0, 1e-9);
});

test('outline: every point of an arc lies on the circle (bulge formula of SPEC.md 5.1)', () => {
  for (const b of [0.2, 0.5, 1, 2, -0.7]) {
    const seg = outlineSegments([[0, 0], [3, 1, b], [0, 5]])[1];
    close(Math.hypot(seg.from[0] - seg.center[0], seg.from[1] - seg.center[1]), seg.radius, 1e-9);
    close(Math.hypot(seg.to[0] - seg.center[0], seg.to[1] - seg.center[1]), seg.radius, 1e-9);
  }
});

test('outline: shown for an invalid model, rows without finite numbers are skipped, fewer than two corners: nothing', () => {
  assert.equal(outlineSegments([[0, 0], [1, 1]]).length, 2);
  assert.equal(outlineSegments([[0, 0], [null, 1], [2, 2], [NaN, 0], 'x', [3, Infinity]]).length, 2);
  assert.deepEqual(outlineSegments([[0, 0]]), []);
  assert.deepEqual(outlineSegments(undefined), []);
  assert.deepEqual(outlineSegments('abc'), []);
  assert.deepEqual(inputCorners([[1, 2], [1, 2, 'a'], [1, 2, 0.5]]).map((c) => c.b), [0, 0, 0.5]);
  assert.equal(outlineSegments([[0, 0, 1], [0, 0, 1]])[0].kind, 'line'); // coincident corners: no arc
});

test('outline polygon from the input has the area of the polygon of the core (same arc division)', () => {
  for (const name of ['V1', 'V3', 'L1', 'V5']) {
    const m = loadBenchmark(name);
    const core = analyze(m).section;
    const poly = outlinePolygon(m.section, 1);
    assert.ok(Math.abs(area(poly) - core.area) / core.area < 1e-9, name);
    assert.equal(poly.length, core.polygon.length, name);
  }
  // a clockwise input is turned to counter-clockwise
  assert.ok(area(outlinePolygon([[0, 0], [0, 3], [3, 3], [3, 0]])) > 0);
});

test('nearest point on the outline: edge, vertex, parameter', () => {
  const poly = [[0, 0], [4, 0], [4, 3], [0, 3]];
  const a = nearestOnPolygon(poly, [2, -1]);
  assert.deepEqual(a.point, [2, 0]);
  assert.equal(a.edge, 0);
  close(a.t, 0.5);
  const b = nearestOnPolygon(poly, [5, 4]);
  assert.deepEqual(b.point, [4, 3]);
  assert.equal(nearestOnPolygon([[0, 0]], [1, 1]), null);
});

test('bolts: collar pulled onto the outline, "normal" into the rock, vector, unusable bolts left out, dashed or solid', () => {
  const poly = [[0, 0], [4, 0], [4, 3], [0, 3]];
  const bolts = [
    { id: 'B1', collar: [2, 3.02], direction: 'normal', length: 2 },
    { id: 'B2', collar: [4, 3], direction: 'normal', length: 1 }, // corner: normalised sum of the normals
    { id: 'B3', collar: [0, 1], direction: [-1, 0], length: 3 },
    { id: 'B4', collar: [null, 1], direction: 'normal', length: 3 },
    { id: 'B5', collar: [0, 1], direction: [0, 0], length: 3 },
    { id: 'B6', collar: [0, 1], direction: 'normal', length: 0 },
    { id: 'B7', collar: [2, 0], direction: [null, 1], length: 3 },
  ];
  const s = boltSegments(bolts, poly, [true, false, true]);
  assert.deepEqual(s.map((x) => x.id), ['B1', 'B2', 'B3']);
  assert.deepEqual(s[0].from, [2, 3]);
  close(s[0].to[1], 5);
  close(s[0].to[0], 2);
  close(s[1].to[0], 4 + Math.SQRT1_2);
  close(s[1].to[1], 3 + Math.SQRT1_2);
  assert.deepEqual(s[2].to, [-3, 1]);
  assert.deepEqual(s.map((x) => x.effective), [true, false, true]);
  assert.deepEqual(boltSegments(undefined, poly), []);
});

test('drawing V4: four wedges drawn (two below the minimum are not), bolt solid; bounds hold outline, traces and bolt', () => {
  const m = loadBenchmark('V4');
  const calc = calculate(m);
  const d = buildDrawing(m, calc);
  assert.equal(d.hasResult, true);
  assert.deepEqual(d.wedges.map((w) => w.code), ['000', '001', '110', '111']);
  assert.equal(d.bolts.length, 1);
  assert.equal(d.bolts[0].effective, true); // acts in the roof wedge
  close(d.bolts[0].to[1], 9); // collar (0, 5), 4 m upwards
  assert.ok(d.bounds.yMax >= 9 && d.bounds.xMin <= -5 && d.bounds.xMax >= 5);
  for (const w of d.wedges) {
    assert.ok(w.trace.length >= 3);
    assert.ok(d.bounds.xMin <= Math.min(...w.trace.map((p) => p[0])) + 1e-9);
  }
  const hidden = buildDrawing(m, calc, new Set(['111', '000']));
  assert.deepEqual(hidden.wedges.map((w) => w.code), ['001', '110']);
  assert.equal(hidden.bolts[0].effective, false); // no drawn wedge uses it any more
});

test('drawing without a result (invalid model): outline and bolts from the input, no wedges, bolt dashed', () => {
  const m = loadBenchmark('V4');
  m.joints[0].dip = 95;
  const calc = calculate(m);
  assert.equal(calc.result, null);
  const d = buildDrawing(m, calc);
  assert.equal(d.hasResult, false);
  assert.deepEqual(d.wedges, []);
  assert.equal(d.segments.length, 2);
  assert.equal(d.bolts.length, 1);
  assert.equal(d.bolts[0].effective, false);
  close(d.bolts[0].from[1], 5, 1e-6);
  assert.ok(d.bounds !== null);
  const none = buildDrawing({}, null);
  assert.deepEqual(none.segments, []);
  assert.equal(none.bounds, null);
});

test('labels: no overlap, inside the area, leader line when not at the anchor', () => {
  const area = { width: 800, height: 500 };
  const anchors = [[400, 100], [420, 110], [390, 120], [405, 105], [380, 95], [430, 90]];
  const items = anchors.map(([ax, ay], i) => ({ id: String(i), ax, ay, w: estimateTextWidth('001 · Ulme links', 12), h: 44 }));
  const placed = layoutLabels(items, area);
  assert.equal(placed.length, 6);
  for (let i = 0; i < placed.length; i++) {
    const p = placed[i];
    assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.w <= area.width && p.y + p.h <= area.height, `inside ${i}`);
    for (let j = i + 1; j < placed.length; j++) assert.ok(!labelsOverlap(p, placed[j]), `${i} overlaps ${j}`);
  }
  assert.equal(placed[0].leader, null); // the first label sits next to its anchor
  assert.ok(placed.some((p) => p.leader !== null));
  for (const p of placed.filter((x) => x.leader)) assert.ok(Number.isFinite(p.leader.x1 + p.leader.y2));
});

test('labels: obstacles stay free and an anchor at the edge keeps the label inside', () => {
  const area = { width: 300, height: 200 };
  const obstacle = { x: 150, y: 40, w: 120, h: 60 };
  const placed = layoutLabels([{ id: 'a', ax: 140, ay: 70, w: 100, h: 40 }, { id: 'b', ax: 295, ay: 195, w: 100, h: 40 }], area, [obstacle]);
  assert.ok(!labelsOverlap(placed[0], obstacle));
  assert.ok(placed[1].x + placed[1].w <= 300 && placed[1].y + placed[1].h <= 200);
});

test('wedge texts: zone, movement mode with the joint ids, FS, utilisation, stable', () => {
  const m = loadBenchmark('V4');
  const r = analyze(m);
  const w = (code) => r.pyramids.find((p) => p.code === code);
  assert.equal(zoneText('de', 'roof'), 'Firste');
  assert.equal(motionText('de', m, w('001').statics), 'gleitet auf J1/J2');
  assert.equal(motionText('de', m, w('110').statics), 'gleitet auf J3');
  assert.equal(motionText('de', m, w('111').statics), 'fällt');
  assert.equal(motionText('de', m, w('000').statics), 'stabil');
  assert.equal(motionText('en', m, w('110').statics), 'slides on J3');
  assert.equal(safetyText('de', w('111').statics), 'FS 4.201');
  assert.equal(safetyText('de', w('000').statics), '');
  assert.deepEqual(wedgeLabelLines('de', m, { code: '001', zone: w('001').zone, volume: w('001').volume, statics: w('001').statics }),
    ['001 · Ulme links', 'V = 4.541 m³', 'gleitet auf J1/J2 · FS 8.566']);
  const h8 = loadBenchmark('H8');
  const rh = analyze(h8);
  assert.equal(safetyText('de', rh.pyramids.find((p) => p.code === '011').statics), 'μ 1.249 nicht erfüllt');
  assert.equal(safetyText('en', rh.pyramids.find((p) => p.code === '011').statics), 'μ 1.249 not fulfilled');
  // joint ids: own ids, default J1..J3
  assert.equal(jointId({ joints: [{ id: 'Kluft A' }, {}, { id: '' }] }, 0), 'Kluft A');
  assert.equal(jointId({ joints: [{ id: 'Kluft A' }, {}, { id: '' }] }, 1), 'J2');
  assert.equal(jointId({ joints: [{ id: 'Kluft A' }, {}, { id: '' }] }, 2), 'J3');
  assert.equal(jointId(null, 0), 'J1');
});

test('legend: by code the drawn wedges, by FS/mu the seven classes and stable', () => {
  const calc = calculate(loadBenchmark('V4'));
  const d = buildDrawing(loadBenchmark('V4'), calc);
  const byCode = legendItems(d.wedges, 'code', false);
  assert.deepEqual(byCode.map((i) => i.code), ['000', '001', '110', '111']);
  assert.equal(byCode[0].colorVar, '--wedge-000');
  const byFs = legendItems(d.wedges, 'fs', false);
  assert.equal(byFs.filter((i) => i.kind === 'class').length, 7);
  assert.equal(byFs.at(-1).kind, 'stable'); // V4 has a stable wedge (floor)
  assert.equal(byFs[0].text, '< 1.0');
  const sia = legendItems(d.wedges, 'fs', true);
  assert.equal(sia[0].text, '> 1.0');
  assert.equal(sia[6].text, '≤ 0.5');
  assert.equal(legendItems([], 'fs', false).at(-1).kind, 'class'); // no stable wedge: no grey entry
});

// Centre of an SVG arc from its end points (SVG 1.1, implementation notes F.6.5), in screen coordinates (x right, y down).
function svgArcCentre(p0, p1, r, large, sweep) {
  const dx2 = (p0[0] - p1[0]) / 2;
  const dy2 = (p0[1] - p1[1]) / 2;
  const sq = Math.max(0, (r * r * r * r - r * r * dy2 * dy2 - r * r * dx2 * dx2) / (r * r * dy2 * dy2 + r * r * dx2 * dx2));
  const sign = large === sweep ? -1 : 1;
  const coef = sign * Math.sqrt(sq);
  const cxp = coef * ((r * dy2) / r);
  const cyp = coef * (-(r * dx2) / r);
  return [cxp + (p0[0] + p1[0]) / 2, cyp + (p0[1] + p1[1]) / 2];
}

test('SVG arc flags: the arc drawn on the screen is the arc of the input (same centre, passes the correct side)', () => {
  const cases = [
    [[3.5, 3.2, 1], [-3.5, 3.2]], // horseshoe: half circle over the top
    [[0, 0, Math.tan(Math.PI / 8)], [1, 0]], // quarter, counter-clockwise
    [[0, 0, -0.5], [2, 0]], // clockwise
    [[0, 0, Math.tan((Math.PI * 3) / 8)], [2, 0]], // 270 degrees, large arc
  ];
  for (const [a, b] of cases) {
    const seg = outlineSegments([a, b, [b[0] + 1, b[1] + 5]])[0];
    assert.equal(seg.kind, 'arc');
    const flags = svgArcFlags(seg);
    // screen: y turned over
    const p0 = [seg.from[0], -seg.from[1]];
    const p1 = [seg.to[0], -seg.to[1]];
    const centre = svgArcCentre(p0, p1, seg.radius, flags.large, flags.sweep);
    close(centre[0], seg.center[0], 1e-9);
    close(centre[1], -seg.center[1], 1e-9);
  }
  // the horseshoe passes over the top: a point of the half circle above the chord is on the arc side
  const arc = outlineSegments(loadBenchmark('V3').section)[2];
  assert.equal(svgArcFlags(arc).sweep, 0);
  assert.equal(svgArcFlags({ large: true, ccw: false }).large, 1);
});
