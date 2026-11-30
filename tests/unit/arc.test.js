// Arc angle instead of bulge (SPEC_ETAPPE2B 12.4): conversion, parsing and display without DOM.

import test from 'node:test';
import assert from 'node:assert/strict';
import { bulgeToTheta, thetaToBulge, arcAngleValid, parseArc, formatArc } from '../../app/lib/arc.js';

const close = (a, b, tol = 1e-12) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b} (tol ${tol})`);

test('arc: theta 0, 90, 180, -90, 359 give the bulge tan(theta / 4)', () => {
  close(thetaToBulge(0), 0);
  close(thetaToBulge(90), Math.tan(Math.PI / 8));
  close(thetaToBulge(180), 1);
  close(thetaToBulge(-90), -Math.tan(Math.PI / 8));
  close(thetaToBulge(-180), -1);
  close(thetaToBulge(359), Math.tan((359 * Math.PI) / 720), 1e-9);
});

test('arc: bulge to theta: 1 is the half circle to the left, -1 the half circle to the right', () => {
  close(bulgeToTheta(0), 0);
  close(bulgeToTheta(1), 180);
  close(bulgeToTheta(-1), -180);
  close(bulgeToTheta(Math.SQRT2 - 1), 90);
});

test('arc: b to theta and back, theta to b and back, within 1e-12', () => {
  for (const b of [0, 0.01, -0.01, 0.2, -0.2, 0.4142135623730951, 1, -1, 2.5, -7, 50, -113]) close(thetaToBulge(bulgeToTheta(b)), b, 1e-12 * Math.max(1, Math.abs(b)));
  for (const th of [0, 1, -1, 30, 90, -90, 180, -180, 270, 359, -359, 359.9]) close(bulgeToTheta(thetaToBulge(th)), th, 1e-10);
});

test('arc: valid range is -360 < theta < 360', () => {
  for (const th of [0, 180, -180, 359.999, -359.999]) assert.equal(arcAngleValid(th), true, String(th));
  for (const th of [360, -360, 400, -400, NaN, Infinity, null, '90']) assert.equal(arcAngleValid(th), false, String(th));
});

test('parseArc: number, comma, empty, out of range, no number', () => {
  const p = parseArc('180');
  assert.equal(p.ok, true);
  close(p.value, 1);
  close(parseArc('-90').value, -Math.tan(Math.PI / 8));
  close(parseArc('90,5').value, Math.tan((90.5 * Math.PI) / 720));
  assert.deepEqual(parseArc(''), { ok: true, value: null });
  assert.deepEqual(parseArc('  '), { ok: true, value: null });
  assert.deepEqual(parseArc('400'), { ok: false, code: 'APP_ARC_INVALID' });
  assert.deepEqual(parseArc('360'), { ok: false, code: 'APP_ARC_INVALID' });
  assert.deepEqual(parseArc('-360'), { ok: false, code: 'APP_ARC_INVALID' });
  assert.deepEqual(parseArc('abc'), { ok: false, code: 'APP_NUMBER_INVALID' });
  assert.equal(parseArc('0').value, 0);
});

test('formatArc: one decimal, no negative zero, empty without a number', () => {
  assert.equal(formatArc(1), '180.0');
  assert.equal(formatArc(-1), '-180.0');
  assert.equal(formatArc(0), '0.0');
  assert.equal(formatArc(-1e-9), '0.0');
  assert.equal(formatArc(Math.SQRT2 - 1), '90.0');
  assert.equal(formatArc(null), '');
  assert.equal(formatArc(undefined), '');
  assert.equal(formatArc(NaN), '');
});
