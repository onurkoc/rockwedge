// Scene data of the tab "3D" (SPEC_ETAPPE2B 3, 8): U14 (coordinates), U15 (closed wedge bodies), U16 (tube, explosion, bolts), views.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  toGlobal, toLocal, tubeRange, buildTube, wedgeSolid, edgeMap, meshVolume, explosionDirection, explosionOffset, explosionDistance, excavationOutline, dashChains, boltLines, boltsNoneHint, viewSetup, isShaft,
  buildScene, drawnPyramids, distanceToApexLine, distanceToOutline,
} from '../../app/lib/scene-data.js';
import { analyze } from '../../core/index.js';
import { loadBenchmark, BENCH_DIR } from './helpers.js';

const ALL = readdirSync(BENCH_DIR).filter((f) => /^[A-Z]\d.*\.json$/.test(f)).sort();
const modelOf = (file) => {
  const m = JSON.parse(readFileSync(path.join(BENCH_DIR, file), 'utf8'));
  delete m.expected;
  return m;
};
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b} (tol ${tol})`);

test('there are 24 benchmark files', () => {
  assert.equal(ALL.length, 24);
});

test('U14 coordinates: apexLocal and frame give a point on the apex line; every corner of faces.excavation lies on the tube (V1-V5)', () => {
  for (const name of ['V1', 'V2', 'V3', 'V4', 'V5']) {
    const file = ALL.find((f) => f.startsWith(name));
    const r = analyze(modelOf(file));
    assert.equal(r.valid, true, file);
    const D = r.section.diameter;
    let wedges = 0;
    for (const p of r.pyramids.filter((q) => q.status === 'wedge')) {
      wedges += 1;
      assert.ok(distanceToApexLine(r.frame, p.apexLocal, p.apexGlobal) <= 1e-9 * D, `${file} ${p.code}: apex line`);
      for (const poly of p.faces.excavation) {
        for (const corner of poly) assert.ok(distanceToOutline(r.frame, r.section.polygon, corner) <= 1e-9 * D, `${file} ${p.code}: corner on the tube`);
      }
    }
    assert.ok(wedges > 0, file);
  }
});

test('coordinates: X h + Y v + s u and back; the frame is orthonormal', () => {
  const r = analyze(modelOf(ALL.find((f) => f.startsWith('V3'))));
  const p = toGlobal(r.frame, 1.5, -2, 3);
  const l = toLocal(r.frame, p);
  close(l.X, 1.5, 1e-12);
  close(l.Y, -2, 1e-12);
  close(l.s, 3, 1e-12);
  close(dot(r.frame.u, r.frame.h), 0, 1e-12);
  close(dot(r.frame.u, r.frame.v), 0, 1e-12);
});

let worstVolume = 0;
let bodies = 0;
for (const file of ALL) {
  test(`U15 wedge bodies of ${file}: closed (every edge in two triangles), volume = volume, normals outwards`, () => {
    const r = analyze(modelOf(file));
    assert.equal(r.valid, true, file);
    const D = r.section.diameter;
    for (const p of r.pyramids.filter((q) => q.status === 'wedge')) {
      const solid = wedgeSolid(p, D);
      assert.ok(solid.triangles.length >= 4, `${file} ${p.code}: triangles`);
      const open = [...edgeMap(solid.triangles, D).values()].filter((e) => e.tris.length !== 2);
      assert.equal(open.length, 0, `${file} ${p.code}: ${open.length} edges that do not belong to exactly two triangles`);
      const v = meshVolume(solid.triangles);
      assert.ok(v > 0, `${file} ${p.code}: volume ${v} not positive (normals inwards)`);
      const rel = Math.abs(v - p.volume) / p.volume;
      worstVolume = Math.max(worstVolume, rel);
      bodies += 1;
      assert.ok(rel <= 1e-9, `${file} ${p.code}: volume ${v} vs ${p.volume} (relative ${rel})`);
      // every normal is the unit normal of its triangle and points away from the inside (away from the apex side of the face)
      solid.triangles.forEach((t, k) => {
        close(norm(solid.normals[k]), 1, 1e-12);
        const n = solid.normals[k];
        const cr = [(t[1][1] - t[0][1]) * (t[2][2] - t[0][2]) - (t[1][2] - t[0][2]) * (t[2][1] - t[0][1]), (t[1][2] - t[0][2]) * (t[2][0] - t[0][0]) - (t[1][0] - t[0][0]) * (t[2][2] - t[0][2]), (t[1][0] - t[0][0]) * (t[2][1] - t[0][1]) - (t[1][1] - t[0][1]) * (t[2][0] - t[0][0])];
        assert.ok(dot(cr, n) > 0, `${file} ${p.code}: winding agrees with the normal`);
      });
      // joint faces: normal = -N_i
      solid.triangles.forEach((_, k) => {
        const f = solid.faces[k];
        if (f[0] === 'j') assert.ok(dot(solid.normals[k], p.inwardNormals[Number(f[1])]) < -1 + 1e-9, `${file} ${p.code}: joint normal outwards`);
      });
    }
  });
}

test('U15 summary: bodies checked and the largest relative deviation of the volume over all wedges', () => {
  assert.ok(bodies >= 60, `bodies: ${bodies}`);
  console.log(`U15: ${bodies} wedge bodies, largest relative deviation of the volume ${worstVolume.toExponential(2)}`);
});

test('edges of a body: no diagonals of plane faces (fans, edges inside a joint face); every other edge is drawn once', () => {
  let diagonals = 0;
  for (const file of ALL) {
    const r = analyze(modelOf(file));
    const D = r.section.diameter;
    for (const p of r.pyramids.filter((q) => q.status === 'wedge')) {
      const solid = wedgeSolid(p, D);
      let inside = 0;
      for (const e of edgeMap(solid.triangles, D).values()) {
        if (e.tris.length === 2 && solid.faces[e.tris[0]] === solid.faces[e.tris[1]]) inside += 1;
      }
      diagonals += inside;
      // not drawn: the diagonals inside a face and the edges between chord facets that are nearly in one plane (< 3 degrees)
      assert.ok(solid.edges.length <= edgeMap(solid.triangles, D).size - inside, `${file} ${p.code}`);
      assert.ok(solid.edges.length >= 6, `${file} ${p.code}: a body has at least the edges of a tetrahedron`);
      // an edge between two different faces is a drawn edge: the number of triangles in a fan is n - 2, its diagonals n - 3
      let fanDiagonals = 0;
      for (const poly of p.faces.excavation) fanDiagonals += Math.max(0, poly.length - 3);
      assert.ok(inside >= fanDiagonals - 0, `${file} ${p.code}: diagonals of the excavation fans are not drawn`);
    }
  }
  assert.ok(diagonals > 0, 'some body has diagonals');
});

test('U16 tube: range from s_min - 0.5 D to s_max + 0.5 D, -D to +D without a drawn wedge; mantle to the inside; lines at the input corners', () => {
  const m = modelOf(ALL.find((f) => f.startsWith('V3')));
  const r = analyze(m);
  const D = r.section.diameter;
  const drawn = drawnPyramids(r);
  const sMin = Math.min(...drawn.map((p) => p.axialRange[0]));
  const sMax = Math.max(...drawn.map((p) => p.axialRange[1]));
  const range = tubeRange(r, drawn);
  close(range[0], sMin - 0.5 * D, 1e-12);
  close(range[1], sMax + 0.5 * D, 1e-12);
  assert.deepEqual(tubeRange(r, []), [-D, D]);
  const hiddenAll = new Set(r.pyramids.map((p) => p.code));
  assert.deepEqual(tubeRange(r, drawnPyramids(r, hiddenAll)), [-D, D]);
  const tube = buildTube(r, m.section, range);
  // two triangles per edge of the polygon, no caps
  assert.equal(tube.triangles.length, 2 * r.section.polygon.length);
  // normals point to the inside: from every mantle point towards the axis (centroid line)
  const c = r.section.centroid;
  tube.triangles.forEach((t, k) => {
    const mid = [(t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][1] + t[1][1] + t[2][1]) / 3, (t[0][2] + t[1][2] + t[2][2]) / 3];
    const l = toLocal(r.frame, mid);
    const toCentroid = sub(toGlobal(r.frame, c[0], c[1], l.s), mid);
    assert.ok(dot(tube.normals[k], toCentroid) > 0, 'normal to the inside');
  });
  // lines: both end sections closed, longitudinal lines only at the four corners of the input
  assert.equal(tube.rings.length, 2);
  assert.equal(tube.rings[0].length, r.section.polygon.length);
  assert.equal(tube.longitudinal.length, m.section.length);
  assert.ok(r.section.polygon.length > 100); // many chords, but only four longitudinal lines
  for (const [a, b] of tube.longitudinal) {
    close(toLocal(r.frame, a).s, range[0], 1e-9);
    close(toLocal(r.frame, b).s, range[1], 1e-9);
  }
});

test('U16 explosion: t = 0 no shift; t = 1 length 0.3 D in the direction from the centroid to the apex (SPEC_ETAPPE2B 13.2)', () => {
  for (const name of ['V3', 'V5', 'H1']) {
    const r = analyze(modelOf(ALL.find((f) => f.startsWith(name))));
    const D = r.section.diameter;
    for (const p of drawnPyramids(r)) {
      assert.deepEqual(explosionOffset(r, p, 0).map((x) => Math.abs(x)), [0, 0, 0]);
      const o = explosionOffset(r, p, 1);
      close(norm(o), 0.3 * D, 1e-12 * D);
      close(explosionDistance(r, 1), 0.3 * D, 1e-12 * D);
      const c = r.section.centroid;
      const want = toGlobal(r.frame, p.apexLocal[0] - c[0], p.apexLocal[1] - c[1], 0);
      const wl = norm(want);
      if (wl > 0) for (let i = 0; i < 3; i++) close(o[i] / (0.3 * D), want[i] / wl, 1e-12);
      close(norm(explosionOffset(r, p, 0.5)), 0.15 * D, 1e-12 * D);
      // the shift lies in the plane of the cross-section: no component along the axis
      close(dot(o, r.frame.u), 0, 1e-9 * D);
      close(norm(explosionDirection(r, p)), 1, 1e-12);
    }
  }
});

test('U16 bolts V4: one solid line in the roof wedge only, at its axial position, length of the bolt, direction normal to the outline', () => {
  const m = modelOf(ALL.find((f) => f.startsWith('V4')));
  const r = analyze(m);
  const drawn = drawnPyramids(r);
  const lines = boltLines(m, r, drawn);
  assert.equal(lines.length, 1);
  const l = lines[0];
  assert.equal(l.id, 'B1');
  assert.equal(l.wedge, '111');
  assert.equal(l.dashed, false);
  const roof = r.pyramids.find((p) => p.code === '111');
  const b = roof.statics.bolts[0];
  close(toLocal(r.frame, l.a).s, b.axialPosition, 1e-9);
  close(toLocal(r.frame, l.b).s, b.axialPosition, 1e-9);
  close(norm(sub(l.b, l.a)), m.supports.bolts[0].length, 1e-9);
  const a = toLocal(r.frame, l.a);
  close(a.X, b.collarSnapped[0], 1e-9);
  close(a.Y, b.collarSnapped[1], 1e-9);
  // SPEC_ETAPPE2B 14: hiding the only wedge where B1 acts removes its line completely
  const hidden = lines2(m, r, new Set(['111']));
  assert.equal(hidden.length, 0);
});

function lines2(m, r, hidden) {
  return boltLines(m, r, drawnPyramids(r, hidden));
}

test('U16 bolts H7 (SPEC_ETAPPE2B 14): lines per wedge where the bolt is effective; B2 (effective nowhere) gets no line and no label', () => {
  const m = modelOf(ALL.find((f) => f.startsWith('H7')));
  const r = analyze(m);
  const drawn = drawnPyramids(r);
  const lines = boltLines(m, r, drawn);
  assert.ok(lines.length > 0, 'H7 has an effective bolt');
  for (const l of lines) {
    assert.equal(l.dashed, false);
    assert.notEqual(l.wedge, null);
    const p = drawn.find((q) => q.code === l.wedge);
    assert.ok(p, `wedge ${l.wedge} is drawn`);
    const b = p.statics.bolts[l.index];
    assert.ok(b.effective || b.force > 0);
    close(toLocal(r.frame, l.a).s, b.axialPosition, 1e-9);
  }
  // B1 is drawn where it acts; B2 is effective in no wedge and produces neither a line nor a label entry
  assert.ok(lines.some((l) => l.id === 'B1'), 'B1 is drawn');
  assert.equal(lines.some((l) => l.id === 'B2'), false, 'B2 produces no line and no label');
  const scene = buildScene(m, r);
  assert.equal(scene.bolts.some((l) => l.id === 'B2'), false);
});

test('U16b V4 with hidden roof (SPEC_ETAPPE2B 14): no bolt line and hint "B1: ..." (DE/EN); roof visible again: one line, no hint', () => {
  const m = modelOf(ALL.find((f) => f.startsWith('V4')));
  const r = analyze(m);
  // Roof wedge 111 hidden: no bolt drawn, hint appears in DE and EN
  const sceneHidden = buildScene(m, r, new Set(['111']));
  assert.equal(sceneHidden.bolts.length, 0);
  assert.equal(boltsNoneHint(m, sceneHidden.bolts, 'de'), 'B1: in keinem sichtbaren Keil wirksam');
  assert.equal(boltsNoneHint(m, sceneHidden.bolts, 'en'), 'B1: not effective in any visible wedge');
  // Roof wedge 111 visible again: one solid line, no hint
  const sceneVisible = buildScene(m, r, new Set());
  assert.equal(sceneVisible.bolts.length, 1);
  assert.equal(sceneVisible.bolts[0].id, 'B1');
  assert.equal(sceneVisible.bolts[0].wedge, '111');
  assert.equal(boltsNoneHint(m, sceneVisible.bolts, 'de'), null);
  assert.equal(boltsNoneHint(m, sceneVisible.bolts, 'en'), null);
  // Multiple bolts entered and none drawn (H7 with all wedges hidden): IDs separated by ", "
  const mH7 = modelOf(ALL.find((f) => f.startsWith('H7')));
  const rH7 = analyze(mH7);
  const allHidden = new Set(rH7.pyramids.map((p) => p.code));
  const sceneH7Hidden = buildScene(mH7, rH7, allHidden);
  assert.equal(sceneH7Hidden.bolts.length, 0);
  assert.equal(boltsNoneHint(mH7, sceneH7Hidden.bolts, 'de'), 'B1, B2: in keinem sichtbaren Keil wirksam');
  assert.equal(boltsNoneHint(mH7, sceneH7Hidden.bolts, 'en'), 'B1, B2: not effective in any visible wedge');
});

test('U16c hint suppression (SPEC_ETAPPE2B 14): H7 has no hint (B1 is drawn); model without bolts has no hint', () => {
  const mH7 = modelOf(ALL.find((f) => f.startsWith('H7')));
  const rH7 = analyze(mH7);
  const sceneH7 = buildScene(mH7, rH7);
  assert.ok(sceneH7.bolts.length > 0);
  assert.equal(boltsNoneHint(mH7, sceneH7.bolts, 'de'), null);
  assert.equal(boltsNoneHint(mH7, sceneH7.bolts, 'en'), null);
  // Model without bolts: no hint even when all wedges are hidden
  const mV1 = modelOf(ALL.find((f) => f.startsWith('V1')));
  const rV1 = analyze(mV1);
  const sceneV1 = buildScene(mV1, rV1);
  assert.equal(sceneV1.bolts.length, 0);
  assert.equal(boltsNoneHint(mV1, sceneV1.bolts, 'de'), null);
  assert.equal(boltsNoneHint(mV1, sceneV1.bolts, 'en'), null);
  const sceneV1Hidden = buildScene(mV1, rV1, new Set(rV1.pyramids.map((p) => p.code)));
  assert.equal(boltsNoneHint(mV1, sceneV1Hidden.bolts, 'de'), null);
  assert.equal(boltsNoneHint(mV1, sceneV1Hidden.bolts, 'en'), null);
});

test('views (SPEC_ETAPPE2B 4): directions and up on the screen; iso; shaft rules', () => {
  const r = analyze(modelOf(ALL.find((f) => f.startsWith('V4')))); // axis 010/00, horizontal
  const { u, v, h } = r.frame;
  const axis = viewSetup('axis', r.frame);
  assert.deepEqual(axis.dir.map((x) => +x.toFixed(12)), u.map((x) => +x.toFixed(12)));
  assert.deepEqual(axis.up.map((x) => +x.toFixed(12)), v.map((x) => +x.toFixed(12)));
  assert.deepEqual(viewSetup('plan', r.frame), { dir: [0, 0, -1], up: [0, 1, 0] });
  const side = viewSetup('side', r.frame);
  for (let i = 0; i < 3; i++) close(side.dir[i], -h[i], 1e-12);
  assert.deepEqual(side.up, [0, 0, 1]);
  const iso = viewSetup('iso', r.frame);
  const want = [u[0] + 0.7 * h[0], u[1] + 0.7 * h[1], u[2] + 0.7 * h[2] - 0.7];
  const wl = norm(want);
  for (let i = 0; i < 3; i++) close(iso.dir[i], want[i] / wl, 1e-12);
  assert.deepEqual(iso.up, [0, 0, 1]);
  // shaft V5: plan and axis look along the axis with v up, iso from 0.7 h + 0.7 v - z
  const sh = analyze(modelOf(ALL.find((f) => f.startsWith('V5'))));
  assert.equal(isShaft(sh.frame), true);
  assert.equal(isShaft(r.frame), false);
  const plan = viewSetup('plan', sh.frame);
  assert.deepEqual(plan.dir, [0, 0, -1]);
  assert.deepEqual(plan.up.map((x) => +x.toFixed(12)), sh.frame.v.map((x) => +x.toFixed(12)));
  const sideS = viewSetup('side', sh.frame);
  assert.deepEqual(sideS.up.map((x) => +x.toFixed(12)), sh.frame.v.map((x) => +x.toFixed(12)));
  const isoS = viewSetup('iso', sh.frame);
  const wantS = [0.7 * sh.frame.h[0] + 0.7 * sh.frame.v[0], 0.7 * sh.frame.h[1] + 0.7 * sh.frame.v[1], 0.7 * sh.frame.h[2] + 0.7 * sh.frame.v[2] - 1];
  const wsl = norm(wantS);
  for (let i = 0; i < 3; i++) close(isoS.dir[i], wantS[i] / wsl, 1e-12);
  // no view direction is parallel to its up direction
  for (const res of [r, sh]) for (const name of ['axis', 'plan', 'side', 'iso']) {
    const s = viewSetup(name, res.frame);
    assert.ok(Math.abs(dot(s.dir, s.up)) < 1 - 1e-6, `${name}: camera not in the axis of up`);
  }
});

test('buildScene: everything for V3 — centre of the tube, wedges, fit points; hidden wedges are left out', () => {
  const m = modelOf(ALL.find((f) => f.startsWith('V3')));
  const r = analyze(m);
  const scene = buildScene(m, r);
  assert.equal(scene.wedges.length, drawnPyramids(r).length);
  assert.ok(scene.wedges.every((w) => w.triangles.length === w.normals.length && w.faces.length === w.triangles.length));
  const centre = toLocal(r.frame, scene.center);
  close(centre.s, (scene.range[0] + scene.range[1]) / 2, 1e-9);
  close(centre.X, r.section.centroid[0], 1e-9);
  close(centre.Y, r.section.centroid[1], 1e-9);
  assert.ok(scene.fitPoints.length > 2 * r.section.polygon.length);
  const hidden = buildScene(m, r, new Set([scene.wedges[0].code]));
  assert.equal(hidden.wedges.length, scene.wedges.length - 1);
  assert.ok(!hidden.wedges.some((w) => w.code === scene.wedges[0].code));
  // below the minimum volume: never in the scene
  const v4 = modelOf(ALL.find((f) => f.startsWith('V4')));
  const r4 = analyze(v4);
  const small = r4.pyramids.filter((p) => p.belowMinimum).map((p) => p.code);
  assert.ok(small.length > 0);
  for (const w of buildScene(v4, r4).wedges) assert.ok(!small.includes(w.code));
});

test('thick lines: prisms along a segment, dashes of a dashed line', async () => {
  const { edgePrisms, dashSegments } = await import('../../app/lib/scene-data.js');
  const tris = edgePrisms([[[0, 0, 0], [0, 0, 10]], [[1, 1, 1], [1, 1, 1]]], 0.5);
  assert.equal(tris.length, 8); // four sides, two triangles each; the segment of length 0 is left out
  for (const t of tris) for (const p of t) assert.ok(Math.hypot(p[0], p[1]) <= 0.5 + 1e-12);
  const dashes = dashSegments([0, 0, 0], [10, 0, 0], 2, 1);
  assert.deepEqual(dashes, [[[0, 0, 0], [2, 0, 0]], [[3, 0, 0], [5, 0, 0]], [[6, 0, 0], [8, 0, 0]], [[9, 0, 0], [10, 0, 0]]]);
  assert.deepEqual(dashSegments([0, 0, 0], [0, 0, 0], 2, 1), []);
});

test('edges of a wedge on an arc: no line between two chord facets (1 degree); the outline of the excavation surface and the joint faces stay', () => {
  const r = analyze(modelOf(ALL.find((f) => f.startsWith('V1')))); // circle: all wedges on the arc
  const D = r.section.diameter;
  const same = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) <= 1e-9 * D;
  for (const p of r.pyramids.filter((q) => q.status === 'wedge' && !q.belowMinimum)) {
    const solid = wedgeSolid(p, D);
    assert.ok(p.faces.excavation.length > 20, 'many chord facets');
    let chordEdges = 0;
    for (const e of edgeMap(solid.triangles, D).values()) {
      if (e.tris.length !== 2) continue;
      const [f1, f2] = e.tris.map((k) => solid.faces[k]);
      if (f1[0] !== 'e' || f2[0] !== 'e' || f1 === f2) continue;
      chordEdges += 1;
      assert.ok(!solid.edges.some(([a, b]) => (same(a, e.a) && same(b, e.b)) || (same(a, e.b) && same(b, e.a))), `V1 ${p.code}: chord edge drawn`);
    }
    assert.ok(chordEdges > 20, 'there are chord edges that are left out');
    assert.ok(solid.edges.length >= 9);
  }
});

test('excavation outline (SPEC_ETAPPE2B 13.2): closed loop of outer edges, lies on the excavation surface, one polygon gives all its edges', () => {
  for (const name of ['V3', 'V5', 'H1']) {
    const r = analyze(modelOf(ALL.find((f) => f.startsWith(name))));
    const D = r.section.diameter;
    for (const p of drawnPyramids(r)) {
      const outline = excavationOutline(p, D);
      assert.ok(outline.length >= 3, `${name} ${p.code}`);
      // every vertex of the outline is used by exactly two edges: the outline is closed (no free ends)
      const key = (q) => q.map((x) => Math.round(x / (1e-8 * D))).join(',');
      const count = new Map();
      for (const [a, b] of outline) for (const q of [a, b]) count.set(key(q), (count.get(key(q)) ?? 0) + 1);
      for (const [k, c] of count) assert.equal(c % 2, 0, `${name} ${p.code} free end at ${k}`);
      // every edge belongs to a polygon of the excavation face
      for (const [a, b] of outline) {
        const owns = p.faces.excavation.some((poly) => poly.some((q) => key(q) === key(a)) && poly.some((q) => key(q) === key(b)));
        assert.ok(owns, `${name} ${p.code}`);
      }
    }
  }
  // a single polygon: all edges
  const sq = { faces: { excavation: [[[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]]] } };
  assert.equal(excavationOutline(sq, 1).length, 4);
  // two polygons sharing an edge: the shared edge is not part of the outline
  const two = { faces: { excavation: [[[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], [[1, 0, 0], [2, 0, 0], [2, 1, 0], [1, 1, 0]]] } };
  assert.equal(excavationOutline(two, 1).length, 6);
});

test('dashChains: one pattern along a chain of short edges; dash length and gap as given (SPEC_ETAPPE2B 13.2)', () => {
  // a square of side 1 cut into 100 short edges per side: total length 4
  const edges = [];
  const corners = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]];
  for (let c = 0; c < 4; c++) {
    const a = corners[c];
    const b = corners[(c + 1) % 4];
    for (let i = 0; i < 100; i++) {
      const p = (s) => a.map((x, k) => x + (b[k] - x) * s);
      edges.push([p(i / 100), p((i + 1) / 100)]);
    }
  }
  const dash = 0.05;
  const gap = 0.05;
  const dashes = dashChains(edges, 1, dash, gap);
  const length = dashes.reduce((s, [a, b]) => s + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), 0);
  // dash = gap: half of the length of 4 is drawn (the pattern does not restart at every short edge, which would draw all of it)
  close(length, 2, 0.06);
  for (const [a, b] of dashes) assert.ok(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) <= dash + 1e-9);
  // all edges used: a single closed loop
  assert.deepEqual(dashChains([], 1, dash, gap), []);
});
