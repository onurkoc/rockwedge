// U17 (SPEC_ETAPPE2B 8): stereonet. Poles and great circles for known positions (tests of Joints tests/stereonet.test.js and
// tests/netgrid.test.js, adapted), line of intersection on both great circles, axis 000/90 in the centre and 090/00 on the rim at E,
// values of V3 (computed independently by Claude, order 10), the labels (tests of Joints tests/labels.test.js, adapted), the drawing.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  jointNormal, jointPole, projectLine, projectVector, greatCircle, greatCircleVector, axisEnds, toRad, toDeg, normAzimuth,
} from '../../app/lib/stereonet.js';
import { netGrid } from '../../app/lib/netgrid.js';
import { buildNetData, formatTrendPlunge1, jointValid, axisValid } from '../../app/lib/net-data.js';
import { placeLabels, estimateWidth, textBox, LABEL_FONT } from '../../app/lib/net-labels.js';
import { netLayout, netBody, netSvg } from '../../app/lib/net-draw.js';
import { translate } from '../../app/lib/i18n.js';
import { loadBenchmark, BENCH_DIR } from './helpers.js';
import { readdirSync } from 'node:fs';

const TOL = 1e-9;
const R0 = Math.SQRT2 * Math.sin((22.5 * Math.PI) / 180); // 0.5412...

function close(actual, expected, tol = TOL, msg = '') {
  assert.ok(Math.abs(actual - expected) <= tol, `${msg} expected ${expected}, got ${actual} (tolerance ${tol})`);
}
const angleDiff = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180);

/** Deterministic random numbers in [0, 1) (mulberry32). */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const t = (key, params) => translate('de', key, params);

// ---------- projection, pole, great circle (Joints) ----------

test('U17 normal and pole: example 090/45', () => {
  const n = jointNormal(90, 45);
  close(n.x, Math.SQRT1_2); close(n.y, 0); close(n.z, Math.SQRT1_2);
  const p = jointPole(90, 45);
  close(p.trend, 270); close(p.plunge, 45);
});

test('U17 normal is a unit vector, points up, is perpendicular to the line of dip and the strike', () => {
  const rand = rng(1);
  for (let i = 0; i < 100; i++) {
    const dd = rand() * 360;
    const dip = rand() * 90;
    const n = jointNormal(dd, dip);
    close(Math.hypot(n.x, n.y, n.z), 1);
    assert.ok(n.z >= 0);
    const d = toRad(dd);
    const a = toRad(dip);
    close(n.x * Math.sin(d) * Math.cos(a) + n.y * Math.cos(d) * Math.cos(a) + n.z * -Math.sin(a), 0);
    close(n.x * -Math.cos(d) + n.y * Math.sin(d), 0);
  }
});

test('U17 pole: trend = dip direction + 180, plunge = 90 - dip', () => {
  const p = jointPole(200, 30);
  close(p.trend, 20); close(p.plunge, 60);
  close(jointPole(10, 80).trend, 190);
  assert.equal(normAzimuth(-10), 350);
  close(toDeg(Math.PI), 180);
});

test('U17 projection: centre, rim, cardinal points', () => {
  const c = projectLine(123, 90);
  close(c.x, 0); close(c.y, 0);
  const e = projectLine(90, 0, 5);
  close(e.x, 5); close(e.y, 0);
  const n = projectLine(0, 0, 5);
  close(n.x, 0); close(n.y, 5);
  const sw = projectLine(225, 0);
  close(sw.x, -Math.SQRT1_2); close(sw.y, -Math.SQRT1_2);
});

test('U17 projection of a line and of a vector give the same point (equal area)', () => {
  const rand = rng(7);
  for (let i = 0; i < 100; i++) {
    const tr = rand() * 360;
    const pl = rand() * 90;
    const a = toRad(tr);
    const b = toRad(pl);
    const v = { x: Math.sin(a) * Math.cos(b), y: Math.cos(a) * Math.cos(b), z: -Math.sin(b) };
    const p1 = projectLine(tr, pl, 3);
    const p2 = projectVector(v, 3);
    close(p1.x, p2.x); close(p1.y, p2.y);
    const p3 = projectVector({ x: -v.x, y: -v.y, z: -v.z }, 3); // a line in the upper half is mirrored
    close(p1.x, p3.x); close(p1.y, p3.y);
  }
});

test('U17 horizontal joint (dip 0): pole in the centre; joint 090/45: pole in the west at r = 0.5412 R', () => {
  const pole = jointPole(137, 0);
  const pt = projectLine(pole.trend, pole.plunge, 100);
  close(pt.x, 0); close(pt.y, 0);
  for (const R of [1, 100]) {
    const q = jointPole(90, 45);
    const p = projectLine(q.trend, q.plunge, R);
    close(p.x, -R0 * R); close(p.y, 0);
    assert.ok(Math.abs(Math.hypot(p.x, p.y) - 0.5412 * R) < 5e-5 * R);
  }
});

test('U17 joint 090/45: apex of the great circle in the east at r = 0.5412 R', () => {
  const R = 100;
  const gc = greatCircle(90, 45, R);
  close(gc[45].x, R0 * R); close(gc[45].y, 0);
  close(Math.min(...gc.map((q) => Math.hypot(q.x, q.y))), R0 * R, 1e-7);
});

test('U17 great circle: ends on the rim, in the strike direction and its opposite; all points inside', () => {
  const R = 50;
  const rand = rng(11);
  for (let i = 0; i < 50; i++) {
    const dd = rand() * 360;
    const dip = rand() * 90;
    const gc = greatCircle(dd, dip, R, 60);
    assert.equal(gc.length, 61);
    close(Math.hypot(gc[0].x, gc[0].y), R); close(Math.hypot(gc[60].x, gc[60].y), R);
    assert.ok(angleDiff((Math.atan2(gc[0].x, gc[0].y) * 180) / Math.PI, dd - 90) < 1e-7);
    close(gc[0].x, -gc[60].x); close(gc[0].y, -gc[60].y);
    for (const q of gc) assert.ok(Math.hypot(q.x, q.y) <= R + 1e-9);
  }
});

test('U17 great circle: every point lies in the joint plane (dot product with the normal = 0)', () => {
  const rand = rng(13);
  for (let i = 0; i < 30; i++) {
    const dd = rand() * 360;
    const dip = rand() * 90;
    const n = jointNormal(dd, dip);
    for (const q of greatCircle(dd, dip, 1, 36)) {
      const rho2 = q.x * q.x + q.y * q.y; // back projection: vz = -(1 - rho^2), k = sqrt(1 - vz)
      const vz = -(1 - rho2);
      const k = Math.sqrt(1 - vz);
      close(q.x * k * n.x + q.y * k * n.y + vz * n.z, 0, 1e-9);
    }
  }
});

test('U17 vertical joint (dip 90): the great circle is a diameter in the strike direction', () => {
  const R = 10;
  for (const dd of [0, 30, 90, 217]) {
    const gc = greatCircle(dd, 90, R);
    const sd = toRad(dd - 90);
    for (const q of gc) close(q.x * Math.cos(sd) - q.y * Math.sin(sd), 0, 1e-9);
    close(gc[0].x, R * Math.sin(sd)); close(gc[0].y, R * Math.cos(sd));
    close(Math.hypot(gc[45].x, gc[45].y), 0, 1e-9);
  }
});

test('U17 axis ends: two opposite rim points', () => {
  const R = 20;
  const [p, q] = axisEnds(30, R);
  close(p.x, R * Math.sin(Math.PI / 6)); close(p.y, R * Math.cos(Math.PI / 6));
  close(q.x, -p.x); close(q.y, -p.y);
  close(Math.hypot(p.x, p.y), R);
  const [a, b] = axisEnds(360, 1);
  close(a.x, 0); close(a.y, 1); close(b.y, -1);
});

// ---------- grid (Joints) ----------

test('U17 grid: 17 meridians and 17 small circles in steps of 10 degrees', () => {
  const g = netGrid(1);
  assert.equal(g.meridians.length, 17);
  assert.equal(g.smallCircles.length, 17);
  assert.deepEqual(g.meridians.map((c) => c.angle), Array.from({ length: 17 }, (_, i) => 10 * (i + 1)));
  assert.equal(netGrid(1, 30).meridians.length, 5);
});

test('U17 grid: all points inside the rim, ends on the rim', () => {
  const R = 37;
  for (const c of [...netGrid(R).meridians, ...netGrid(R).smallCircles]) {
    assert.equal(c.points.length, 91);
    for (const p of c.points) assert.ok(Math.hypot(p.x, p.y) <= R + 1e-9);
    close(Math.hypot(c.points[0].x, c.points[0].y), R);
    close(Math.hypot(c.points[90].x, c.points[90].y), R);
  }
});

test('U17 grid: small circle 90 is the east-west diameter, meridian 90 the north-south diameter', () => {
  const R = 10;
  const sc = netGrid(R).smallCircles.find((q) => q.angle === 90);
  for (const p of sc.points) close(p.y, 0, 1e-9);
  close(sc.points[0].x, R); close(sc.points[90].x, -R);
  const me = netGrid(R).meridians.find((q) => q.angle === 90);
  for (const p of me.points) close(p.x, 0, 1e-9);
  close(me.points[0].y, R); close(me.points[90].y, -R);
});

test('U17 grid: meridian psi < 90 equals the great circle of the joint "dip direction 90, dip psi"; the families are symmetric', () => {
  const g = netGrid(5);
  for (const psi of [10, 30, 40, 80]) {
    const m = g.meridians.find((q) => q.angle === psi);
    const gc = greatCircle(90, psi, 5, 90);
    m.points.forEach((p, i) => { close(p.x, gc[i].x, 1e-9); close(p.y, gc[i].y, 1e-9); });
  }
  const u = netGrid(1);
  for (let i = 0; i < 17; i++) {
    u.meridians[i].points.forEach((p, k) => { close(p.x, -u.meridians[16 - i].points[k].x, 1e-9); close(p.y, u.meridians[16 - i].points[k].y, 1e-9); });
    u.smallCircles[i].points.forEach((p, k) => { close(p.x, u.smallCircles[16 - i].points[k].x, 1e-9); close(p.y, -u.smallCircles[16 - i].points[k].y, 1e-9); });
  }
});

// ---------- data of the net ----------

test('U17 formatTrendPlunge1: three digits, one decimal; 359.96 becomes 000.0', () => {
  assert.equal(formatTrendPlunge1(85.9, 50.2), '085.9/50.2');
  assert.equal(formatTrendPlunge1(0, 90), '000.0/90.0');
  assert.equal(formatTrendPlunge1(359.96, 5), '000.0/05.0');
  assert.equal(formatTrendPlunge1(210, 25), '210.0/25.0');
  assert.equal(formatTrendPlunge1(NaN, 1), '');
});

test('U17 V3: poles and lines of intersection against the values of the independent calculation (0.05 degrees)', () => {
  const data = buildNetData(loadBenchmark('V3'));
  const poles = { J1: [210.0, 25.0], J2: [330.0, 20.0], J3: [90.0, 50.0] };
  assert.equal(data.joints.length, 3);
  for (const j of data.joints) {
    const [tr, pl] = poles[j.id];
    assert.ok(angleDiff(j.pole.trend, tr) <= 0.05, `${j.id} trend ${j.pole.trend}`);
    close(j.pole.plunge, pl, 0.05, j.id);
  }
  const inter = { I12: [85.9, 50.2], I13: [315.8, 30.3], I23: [227.1, 31.6] };
  assert.deepEqual(data.intersections.map((x) => x.name), ['I12', 'I13', 'I23']);
  for (const x of data.intersections) {
    const [tr, pl] = inter[x.name];
    assert.ok(angleDiff(x.trend, tr) <= 0.05, `${x.name} trend ${x.trend}`);
    close(x.plunge, pl, 0.05, x.name);
  }
});

/** The distance in the net of a line of intersection to the great circle of a joint: the point of the circle with the parameter of the line. */
function distanceToGreatCircle(x, joint, R) {
  const tr = toRad(x.trend);
  const pl = toRad(x.plunge);
  const v = { x: Math.sin(tr) * Math.cos(pl), y: Math.cos(tr) * Math.cos(pl), z: -Math.sin(pl) };
  const s = greatCircleVector(joint.dipDirection, joint.dip, 0);
  const d = greatCircleVector(joint.dipDirection, joint.dip, Math.PI / 2);
  const phi = Math.atan2(v.x * d.x + v.y * d.y + v.z * d.z, v.x * s.x + v.y * s.y + v.z * s.z);
  const onCircle = projectVector(greatCircleVector(joint.dipDirection, joint.dip, phi), R);
  return Math.hypot(onCircle.x - x.point.x * R, onCircle.y - x.point.y * R);
}

test('U17 line of intersection lies on both great circles (distance in the net <= 1e-9 R), all benchmarks with three valid joints', () => {
  const R = 250;
  let checked = 0;
  for (const f of readdirSync(BENCH_DIR).filter((n) => n.endsWith('.json'))) {
    const m = loadBenchmark(f.slice(0, f.indexOf('_')));
    const data = buildNetData(m);
    for (const x of data.intersections) {
      for (const idx of [x.i, x.j]) {
        const joint = data.joints.find((j) => j.index === idx);
        assert.ok(distanceToGreatCircle(x, joint, R) <= 1e-9 * R, `${f} ${x.name} on J${idx + 1}`);
        // and by the plane: the direction is perpendicular to the normal
        const n = jointNormal(joint.dipDirection, joint.dip);
        const a = toRad(x.trend);
        const b = toRad(x.plunge);
        close(n.x * Math.sin(a) * Math.cos(b) + n.y * Math.cos(a) * Math.cos(b) - n.z * Math.sin(b), 0, 1e-12, `${f} ${x.name}`);
      }
      checked++;
    }
  }
  assert.ok(checked >= 19 * 3 - 3, `checked ${checked}`);
});

test('U17 axis 000/90 in the centre (no line), axis 090/00 on the rim at E, 120/10 with tunnel line (SPEC_ETAPPE2B 13.3)', () => {
  const a = buildNetData({ axis: { trend: 0, plunge: 90 } }).axis;
  close(a.point.x, 0); close(a.point.y, 0);
  assert.equal(a.ends, null);
  const b = buildNetData({ axis: { trend: 90, plunge: 0 } }).axis;
  close(b.point.x, 1); close(b.point.y, 0);
  assert.equal(b.ends.length, 2);
  close(b.ends[0].x, 1); close(b.ends[0].y, 0); close(b.ends[1].x, -1); close(b.ends[1].y, 0);
  const c = buildNetData({ axis: { trend: 120, plunge: 10 } }).axis;
  assert.equal(c.ends.length, 2); // the tunnel line is drawn for every axis that is not a shaft
  close(c.ends[0].x, Math.sin(toRad(120))); close(c.ends[0].y, Math.cos(toRad(120)));
  close(c.ends[1].x, Math.sin(toRad(300))); close(c.ends[1].y, Math.cos(toRad(300)));
  close(Math.hypot(c.point.x, c.point.y), Math.SQRT2 * Math.sin(toRad(40)));
});

test('U17 V5 (shaft): the axis is in the centre', () => {
  const data = buildNetData(loadBenchmark('V5'));
  close(data.axis.point.x, 0); close(data.axis.point.y, 0);
  assert.equal(data.axis.plunge, 90);
});

test('U17 V6: J3 parallel to the axis: pole of J3 on the great circle perpendicular to the axis, the axis on the great circle of J3', () => {
  const data = buildNetData(loadBenchmark('V6'));
  const j3 = data.joints[2];
  // the pole of J3 (090/50) lies on the east-west diameter, the great circle perpendicular to the axis 000/00
  close(j3.pole.point.y, 0, 1e-12);
  assert.ok(j3.pole.point.x > 0);
  const ew = netGrid(1).smallCircles.find((c) => c.angle === 90); // the great circle with the normal along the axis
  for (const p of ew.points) close(p.y, 0, 1e-9);
  // the axis ends (N and S on the rim) are the ends of the great circle of J3 (strike 000/180)
  const ends = data.axis.ends;
  const gc = j3.circle;
  const sameAsAny = (p) => [gc[0], gc[gc.length - 1]].some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 1e-9);
  assert.ok(sameAsAny(ends[0]) && sameAsAny(ends[1]));
  // J3 is parallel to the axis: the normal of J3 is perpendicular to the axis direction
  const n = jointNormal(270, 40);
  close(n.y, 0, 1e-12);
  // line of intersection of J3 with J1 / J2 are lines in J3 (on its great circle); there is no parallel pair
  assert.equal(data.intersections.length, 3);
});

test('U17 only valid elements are drawn: a missing or invalid value leaves the element out, the others stay', () => {
  const m = loadBenchmark('V3');
  const bad = JSON.parse(JSON.stringify(m));
  bad.joints[0].dip = 95; // outside [0, 90]
  bad.axis.plunge = null;
  const data = buildNetData(bad);
  assert.equal(data.axis, null);
  assert.deepEqual(data.joints.map((j) => j.id), ['J2', 'J3']);
  assert.deepEqual(data.intersections.map((x) => x.name), ['I23']);
  assert.deepEqual(buildNetData(null), { axis: null, joints: [], intersections: [] });
  assert.deepEqual(buildNetData({ joints: 'x', axis: 3 }), { axis: null, joints: [], intersections: [] });
  assert.ok(!jointValid({ dip: 30, dipDirection: 360 }) && jointValid({ dip: 90, dipDirection: 0 }) && !jointValid({ dip: '30', dipDirection: 0 }));
  assert.ok(axisValid({ trend: 0, plunge: 90 }) && !axisValid({ trend: 360, plunge: 0 }) && !axisValid({ trend: 0 }));
  // the joint keeps its position in the name of the line of intersection
  const noJ2 = JSON.parse(JSON.stringify(m));
  noJ2.joints[1].dipDirection = undefined;
  assert.deepEqual(buildNetData(noJ2).intersections.map((x) => x.name), ['I13']);
});

test('U17 parallel joints give no line of intersection', () => {
  const m = { axis: { trend: 0, plunge: 0 }, joints: [{ dip: 40, dipDirection: 100 }, { dip: 40, dipDirection: 100 }, { dip: 70, dipDirection: 10 }] };
  assert.deepEqual(buildNetData(m).intersections.map((x) => x.name), ['I13', 'I23']);
});

test('U17 joint without id gets J1 to J3 by its position', () => {
  const data = buildNetData({ joints: [{ dip: 40, dipDirection: 100 }, { id: ' ', dip: 40, dipDirection: 10 }, { id: 'K', dip: 40, dipDirection: 200 }] });
  assert.deepEqual(data.joints.map((j) => j.id), ['J1', 'J2', 'K']);
});

// ---------- labels (Joints) ----------

function overlap(a, b) {
  return Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1) > 1e-9 && Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1) > 1e-9;
}

/** Checks independently of placeLabels: boxes recomputed from place and text. */
function assertClean(reqs, placed, ctx) {
  assert.equal(placed.length, reqs.length);
  const boxes = placed.map((p, i) => textBox(p.x, p.y, estimateWidth(reqs[i].text), p.anchor));
  boxes.forEach((b, i) => {
    assert.ok(placed[i].ok, `label ${i}: no free place`);
    for (const [x, y] of [[b.x1, b.y1], [b.x2, b.y1], [b.x2, b.y2], [b.x1, b.y2]]) {
      assert.ok(Math.hypot(x - ctx.cx, y - ctx.cy) <= ctx.R, `label ${i}: box leaves the net`);
    }
    boxes.forEach((o, k) => { if (k !== i) assert.ok(!overlap(b, o), `labels ${i} and ${k} overlap`); });
    for (const o of ctx.obstacles ?? []) assert.ok(!overlap(b, o), `label ${i}: covers an obstacle`);
    reqs.forEach((r, k) => {
      const marker = { x1: r.x - 5, y1: r.y - 5, x2: r.x + 5, y2: r.y + 5 };
      assert.ok(!overlap(b, marker), `label ${i} covers point ${k}`);
    });
  });
}

test('U17 text width from the number of characters, box by anchor', () => {
  assert.equal(estimateWidth(''), 0);
  assert.ok(estimateWidth('J1 030/65') > estimateWidth('J1'));
  assert.equal(estimateWidth('abcd', 10), 4 * 10 * 0.62);
  const s = textBox(100, 50, 60, 'start');
  const e = textBox(100, 50, 60, 'end');
  const m = textBox(100, 50, 60, 'middle');
  assert.ok(s.x1 < 100 && s.x2 > 160 && e.x2 > 100 && e.x1 < 40 && m.x1 < 70 && m.x2 > 130);
  assert.ok(s.y1 < 50 - 0.85 * LABEL_FONT && s.y2 > 50);
});

test('U17 V3: all labels free, without overlap and inside the net, at every size of the drawing area', () => {
  const data = buildNetData(loadBenchmark('V3'));
  for (const [w, h] of [[1424, 888], [900, 500], [600, 600], [300, 700], [1000, 300], [700, 330], [600, 260]]) {
    const L = netLayout(data, w, h, t);
    assert.equal(L.placed.length, 7); // 3 poles + axis + 3 lines of intersection
    assert.ok(L.R >= 100, `${w}x${h}: R ${L.R}`);
    assertClean(L.requests, L.placed, { cx: L.cx, cy: L.cy, R: L.R, obstacles: L.obstacles });
  }
  // a very small area (radius about 50 px) cannot hold seven labels: the best places are still finite and the drawing is built
  const tiny = netLayout(data, 404, 159, t);
  assert.ok(tiny.R < 100 && tiny.placed.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
});

test('U17 five points at the same place: five different free places; order left, right, top, bottom', () => {
  const ctx = { cx: 250, cy: 250, R: 220 };
  const reqs = Array.from({ length: 5 }, (_, i) => ({ id: i, x: 280, y: 230, text: `J${i + 1} 295/85` }));
  const placed = placeLabels(reqs, ctx);
  assertClean(reqs, placed, ctx);
  assert.deepEqual(placed.slice(0, 2).map((p) => p.side), ['left', 'right']);
  assert.equal(new Set(placed.map((p) => `${p.x},${p.y}`)).size, 5);
  const big = { cx: 400, cy: 400, R: 380 };
  const one = placeLabels([{ id: 0, x: 400, y: 400, text: 'A' }], big)[0];
  assert.equal(one.side, 'left');
  const hinder = [textBox(400 - 9, 404, estimateWidth('A'), 'end')];
  assert.equal(placeLabels([{ id: 0, x: 400, y: 400, text: 'A' }], { ...big, obstacles: hinder })[0].side, 'right');
  hinder.push(textBox(400 + 9, 404, estimateWidth('A'), 'start'));
  assert.equal(placeLabels([{ id: 0, x: 400, y: 400, text: 'A' }], { ...big, obstacles: hinder })[0].side, 'top');
});

test('U17 point on the rim: the label stays inside the net', () => {
  const R = 250;
  const cx = 300;
  const cy = 300;
  const ctx = { cx, cy, R };
  const reqs = [];
  for (let a = 0; a < 360; a += 30) {
    const tt = toRad(a);
    reqs.push({ id: a, x: cx + R * Math.sin(tt), y: cy - R * Math.cos(tt), text: `P${a} 295/85` });
  }
  reqs.push({ id: 999, x: cx, y: cy, text: 'Centre 000/00' });
  assertClean(reqs, placeLabels(reqs, ctx), ctx);
});

test('U17 no solution: best place with ok = false, no crash; deterministic', () => {
  const placed = placeLabels([{ id: 0, x: 50, y: 50, text: 'A very long name 295/85' }], { cx: 50, cy: 50, R: 20 });
  assert.equal(placed.length, 1);
  assert.equal(placed[0].ok, false);
  assert.ok(Number.isFinite(placed[0].x) && Number.isFinite(placed[0].y));
  assert.deepEqual(placeLabels([], { cx: 0, cy: 0, R: 10 }), []);
  const data = buildNetData(loadBenchmark('V3'));
  assert.deepEqual(netLayout(data, 800, 600, t).placed, netLayout(data, 800, 600, t).placed);
});

// ---------- drawing ----------

test('U17 layout: the circle fills the smaller side minus the margin; the poles stay in place', () => {
  const data = buildNetData(loadBenchmark('V3'));
  const wide = netLayout(data, 1000, 400, t);
  const tall = netLayout(data, 400, 1000, t);
  assert.ok(Math.abs(wide.R - tall.R) < 1e-9);
  assert.ok(wide.R * 2 < 400 && wide.R * 2 > 400 - 2 * 40);
  close(wide.cx, 500); close(wide.cy, 200);
  wide.joints.forEach((q) => {
    close(q.pole.x, wide.cx + q.j.pole.point.x * wide.R);
    close(q.pole.y, wide.cy - q.j.pole.point.y * wide.R);
  });
  assert.ok(netLayout(data, 10, 10, t).R >= 30); // a tiny area does not give a negative radius
});

test('U17 SVG V3: grid switch, rim, cardinal points, 3 joints, 3 lines of intersection, axis; labels after all lines; tooltips with values', () => {
  const data = buildNetData(loadBenchmark('V3'));
  const L = netLayout(data, 900, 600, t);
  const withGrid = netBody(L, { grid: true });
  const noGrid = netBody(L, { grid: false });
  assert.ok(withGrid.includes('class="net-grid"') && !noGrid.includes('class="net-grid"'));
  assert.ok(withGrid.includes('class="net-rim"'));
  for (const c of ['>N<', '>S<', '>E<', '>W<']) assert.ok(withGrid.includes(c), c);
  assert.equal((withGrid.match(/class="net-pole"/g) ?? []).length, 3);
  assert.equal((withGrid.match(/class="net-int-mark"/g) ?? []).length, 3);
  assert.equal((withGrid.match(/class="net-axis-mark"/g) ?? []).length, 1);
  // plunge 10: the point of the axis and the tunnel line with the arrow head (SPEC_ETAPPE2B 13.3)
  assert.equal((withGrid.match(/class="net-axis-line"/g) ?? []).length, 1);
  assert.equal((withGrid.match(/class="net-axis-head"/g) ?? []).length, 1);
  assert.ok(withGrid.indexOf('<g class="net-labels">') > withGrid.lastIndexOf('class="net-gc"'));
  assert.ok(withGrid.indexOf('<g class="net-labels">') > withGrid.lastIndexOf('class="net-axis-mark"'));
  // labels: "ID ttt/pp" (dip direction/dip), "Achse ttt/pp", "I12 ttt/pp"
  for (const l of ['>J1 030/65<', '>J2 150/70<', '>J3 270/40<', '>Achse 120/10<', '>I12 086/50<', '>I13 316/30<', '>I23 227/32<']) assert.ok(withGrid.includes(l), l);
  // tooltips
  assert.ok(withGrid.includes('Fallrichtung/Fallen: 030.0/65.0&#10;Pol, Trend/Plunge: 210.0/25.0'));
  assert.ok(withGrid.includes('Trend/Plunge: 120.0/10.0'));
  assert.ok(withGrid.includes('I12 (J1 × J2)'));
  const svg = netSvg(L, { grid: true }, 'x"y');
  assert.ok(svg.startsWith('<svg') && svg.includes('width="900"') && svg.includes('height="600"') && svg.includes('aria-label="x&quot;y"'));
});

test('U17 SVG: axis with plunge 0 has the tunnel line with the arrow head at Trend and no point (SPEC_ETAPPE2B 13.3)', () => {
  const data = buildNetData({ axis: { trend: 30, plunge: 0 }, joints: [] });
  const L = netLayout(data, 500, 500, t);
  const body = netBody(L, { grid: true });
  assert.equal((body.match(/class="net-axis-mark"/g) ?? []).length, 0);
  assert.equal((body.match(/class="net-axis-line"/g) ?? []).length, 1);
  assert.equal((body.match(/class="net-axis-head"/g) ?? []).length, 1);
  // the arrow head is at the rim point Trend = 30 (right of and above the centre), the line starts at Trend + 180
  const head = body.match(/class="net-axis-head" d="M([\d.-]+) ([\d.-]+)L/);
  assert.ok(Math.abs(Number(head[1]) - (L.cx + L.R * Math.sin(toRad(30)))) < 0.02);
  assert.ok(Math.abs(Number(head[2]) - (L.cy - L.R * Math.cos(toRad(30)))) < 0.02);
  const line = body.match(/class="net-axis-line" x1="([\d.-]+)" y1="([\d.-]+)"/);
  assert.ok(Math.abs(Number(line[1]) - (L.cx - L.R * Math.sin(toRad(30)))) < 0.02);
  assert.ok(Math.abs(Number(line[2]) - (L.cy + L.R * Math.cos(toRad(30)))) < 0.02);
  assert.equal((body.match(/>Achse 030\/00</g) ?? []).length, 1); // one label
  assertClean(L.requests, L.placed, { cx: L.cx, cy: L.cy, R: L.R, obstacles: L.obstacles });
});

test('U17 SVG: a shaft (plunge 90) shows only the point in the centre, no line, no arrow (SPEC_ETAPPE2B 13.3)', () => {
  const data = buildNetData({ axis: { trend: 0, plunge: 90 }, joints: [] });
  const L = netLayout(data, 500, 500, t);
  const body = netBody(L, { grid: true });
  assert.equal((body.match(/class="net-axis-mark"/g) ?? []).length, 1);
  assert.ok(!body.includes('net-axis-line') && !body.includes('net-axis-head'));
  assert.ok(body.includes(`d="M${L.cx} ${L.cy - 6}L`));
  assertClean(L.requests, L.placed, { cx: L.cx, cy: L.cy, R: L.R, obstacles: L.obstacles });
});

test('U17 SVG: texts are escaped (joint id with markup)', () => {
  const data = buildNetData({ joints: [{ id: '<b>&"', dip: 40, dipDirection: 100 }] });
  const body = netBody(netLayout(data, 500, 500, t), { grid: false });
  assert.ok(!body.includes('<b>'));
  assert.ok(body.includes('&lt;b&gt;&amp;&quot; 100/40'));
});

test('U17 the net has texts in German and English', () => {
  const data = buildNetData(loadBenchmark('V3'));
  const en = netBody(netLayout(data, 500, 500, (k, p) => translate('en', k, p)), { grid: true });
  assert.ok(en.includes('>Axis 120/10<') && en.includes('Dip direction/dip: 030.0/65.0') && en.includes('Pole, trend/plunge: 210.0/25.0'));
  for (const key of ['ui.tab.stereonet', 'ui.sn.tools', 'ui.sn.grid', 'ui.sn.graphic', 'ui.sn.axis', 'ui.sn.tipDip', 'ui.sn.tipPole', 'ui.sn.tipAxis']) {
    for (const lang of ['de', 'en']) assert.ok(translate(lang, key) && translate(lang, key) !== key, `${lang} ${key}`);
  }
});
