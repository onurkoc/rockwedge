// Order 22 (SPEC_ETAPPE2B chapter 16): U32 the pivot keeps its place, U33 turntable, U34 choice of the pivot, wording of the hint.

import test from 'node:test';
import assert from 'node:assert/strict';
import { turnCamera, polarAngle, choosePivot, POLAR_MIN, POLAR_MAX } from '../../app/lib/orbit.js';
import { viewSetup } from '../../app/lib/scene-data.js';
import { translate } from '../../app/lib/i18n.js';
import { analyze } from '../../core/index.js';
import { loadBenchmark } from './helpers.js';

const DEG = Math.PI / 180;
const D = 10; // size of the opening in the examples
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => a.map((x) => x / Math.hypot(...a));
const near = (a, b, tol, text = '') => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) <= tol, `${text} ${a} vs ${b}`));

/** Coordinates of a point in the system of the camera: right, up, viewing direction. */
const inCamera = (cam, p) => {
  const d = sub(p, cam.position);
  return [dot(d, cross(cam.dir, cam.up)), dot(d, cam.up), dot(d, cam.dir)];
};
/** Camera from a viewing direction with +z up on the screen, 40 m in front of the origin. */
const lookAlong = (v) => {
  const dir = unit(v);
  const right = unit(cross(dir, [0, 0, 1]));
  return { position: dir.map((x) => -40 * x), dir, up: cross(right, dir) };
};
/** Camera of a fixed view: `up` of viewSetup only gives the side, the up of the camera is at right angles to the viewing direction (lookAt). */
const fromView = (vs) => {
  const right = unit(cross(vs.dir, vs.up));
  return { position: vs.dir.map((x) => -40 * x), dir: vs.dir, up: cross(right, vs.dir) };
};
const azimuthOf = (cam) => Math.atan2(cam.up[1], cam.up[0]);

const PIVOT = [3, -4, 6];
const STEPS = [[20, 10], [-75, 5], [130, -30], [15, -80], [40, -80], [-10, 200], [33, 50], [0.1, -0.1]];

test('U32 the pivot keeps its coordinates in the system of the camera, also at both limits', () => {
  let cam = lookAlong([1, 0.5, -0.7]);
  const before = inCamera(cam, PIVOT);
  for (const [az, pol] of STEPS) {
    cam = turnCamera(cam, PIVOT, az * DEG, pol * DEG);
    near(inCamera(cam, PIVOT), before, 1e-9 * D, `step ${az}/${pol}`);
    // the frame stays orthonormal
    assert.ok(Math.abs(dot(cam.dir, cam.up)) < 1e-12 && Math.abs(Math.hypot(...cam.dir) - 1) < 1e-12 && Math.abs(Math.hypot(...cam.up) - 1) < 1e-12);
  }
});

test('U32 many small steps do not let the pivot drift', () => {
  let cam = lookAlong([1, 0.5, -0.7]);
  const before = inCamera(cam, PIVOT);
  for (let i = 0; i < 5000; i++) cam = turnCamera(cam, PIVOT, 0.01, 0.02 * Math.sin(i / 50));
  near(inCamera(cam, PIVOT), before, 1e-9 * D);
});

test('U33 turntable: the polar angle stays between 0 and 90 degrees, the right axis stays horizontal', () => {
  let cam = lookAlong([1, 0.5, -0.7]);
  for (const [az, pol] of STEPS) {
    cam = turnCamera(cam, PIVOT, az * DEG, pol * DEG);
    const p = polarAngle(cam);
    assert.ok(p >= 0 && p <= Math.PI / 2 + 1e-12, `polar ${p / DEG}`);
    assert.ok(Math.abs(cross(cam.dir, cam.up)[2]) < 1e-12, 'no roll');
    assert.ok(cam.up[2] >= -1e-12, 'never upside down');
  }
  assert.ok(POLAR_MIN > 0 && POLAR_MIN < 1e-4 && POLAR_MAX === Math.PI / 2);
});

test('U33 at a limit only the tilt stops: left/right goes on', () => {
  for (const pol of [-500, 500]) {
    const atLimit = turnCamera(lookAlong([1, 0, -1]), PIVOT, 0, pol * DEG);
    assert.ok(Math.abs(polarAngle(atLimit) - (pol < 0 ? POLAR_MIN : POLAR_MAX)) < 1e-9);
    const next = turnCamera(atLimit, PIVOT, 30 * DEG, pol * DEG);
    const right = cross(atLimit.dir, atLimit.up);
    const right2 = cross(next.dir, next.up);
    assert.ok(Math.abs(Math.atan2(cross(right, right2)[2], dot(right, right2)) - 30 * DEG) < 1e-9);
  }
});

test('U33 start from the fixed views: no jump from plan, axis and side, axis and plan of the shaft', () => {
  for (const name of ['V3', 'V5']) {
    const { frame } = analyze(loadBenchmark(name));
    for (const view of ['axis', 'plan', 'side', 'iso']) {
      const cam = fromView(viewSetup(view, frame));
      const next = turnCamera(cam, PIVOT, 0, 0);
      near(inCamera(next, PIVOT), inCamera(cam, PIVOT), 1e-9 * D, `${name} ${view} pivot`);
      if (name === 'V5' && view === 'side') { // the shaft lies on its side there (up: v, horizontal): the turntable puts +z up
        near(next.dir, cam.dir, 1e-9);
        near(next.up, [0, 0, 1], 1e-9);
        continue;
      }
      near(next.dir, cam.dir, 2 * POLAR_MIN, `${name} ${view} direction`);
      near(next.up, cam.up, 2 * POLAR_MIN, `${name} ${view} up`);
    }
  }
});

test('U33 start below the horizontal: the camera goes to the limit, the pivot keeps its place', () => {
  const cam = lookAlong([1, 0.3, 0.6]);
  const next = turnCamera(cam, PIVOT, 0, 0);
  assert.ok(Math.abs(polarAngle(next) - Math.PI / 2) < 1e-12);
  near(inCamera(next, PIVOT), inCamera(cam, PIVOT), 1e-9 * D);
  assert.ok(Math.abs(Math.atan2(next.dir[1], next.dir[0]) - Math.atan2(cam.dir[1], cam.dir[0])) < 1e-12, 'the azimuth stays');
  // straight up: "up on the screen" gives the azimuth
  const up = turnCamera({ position: [0, 0, -40], dir: [0, 0, 1], up: [1, 0, 0] }, PIVOT, 0, 0);
  near(up.up, [0, 0, 1], 1e-12);
  near(up.dir, [-1, 0, 0], 1e-12);
});

test('U33 sense of rotation: a positive angle turns the camera counter-clockwise about +z', () => {
  const cam = turnCamera({ position: [0, -40, 0], dir: [0, 1, 0], up: [0, 0, 1] }, [0, 0, 0], 90 * DEG, 0);
  near(cam.position, [40, 0, 0], 1e-9);
  assert.ok(Number.isFinite(azimuthOf(cam)));
});

test('U34 choice of the pivot: wedge, tube, middle of the tube', () => {
  const wedge = [1, 1, 1];
  const tube = [2, 2, 2];
  const center = [0, 0, 0];
  assert.equal(choosePivot({ wedge, tube, tubeMode: 'transparent', center }), wedge); // also when the tube lies in front of it
  assert.equal(choosePivot({ wedge: null, tube, tubeMode: 'transparent', center }), tube);
  assert.equal(choosePivot({ wedge: null, tube, tubeMode: 'wire', center }), center);
  assert.equal(choosePivot({ wedge: null, tube, tubeMode: 'off', center }), center);
  assert.equal(choosePivot({ wedge, tube: null, tubeMode: 'off', center }), wedge);
  assert.equal(choosePivot({ wedge: null, tube: null, tubeMode: 'transparent', center }), center);
});

test('hint of the 3D view: wording of SPEC_ETAPPE2B 16 point 6', () => {
  assert.equal(translate('de', 'ui.v3.hint'), 'Rechte Taste oder Umschalt + links: drehen um den Punkt unter dem Mauszeiger (links/rechts um die Senkrechte, oben/unten zwischen Seitenansicht und Draufsicht). Linke Taste: verschieben. Rad: zoomen zum Mauszeiger. Klick auf einen Keil: wählen. Touchscreen: ein Finger dreht, zwei Finger verschieben und zoomen. «Einpassen» zeigt Röhre, Keile und Anker ganz. Die Ansichten Achse, Plan, Seite und Iso schauen auf die Mitte der Röhre.');
  assert.equal(translate('en', 'ui.v3.hint'), 'Right button or Shift + left: rotate about the point under the mouse pointer (left/right about the vertical, up/down between side view and plan). Left button: pan. Wheel: zoom to the mouse pointer. Click on a wedge: select. Touch screen: one finger rotates, two fingers pan and zoom. "Fit" shows tube, wedges and bolts completely. The views Axis, Plan, Side and Iso look at the middle of the tube.');
});
