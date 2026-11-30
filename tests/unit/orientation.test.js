import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jointNormal, axisVector, crossSectionFrame } from '../../core/orientation.js';

const TOL = 1e-5;
function close(actual, expected, msg) {
  assert.equal(actual.length, expected.length, msg);
  for (let i = 0; i < expected.length; i++) {
    assert.ok(Math.abs(actual[i] - expected[i]) <= TOL, `${msg ?? ''} [${i}] ${actual[i]} vs ${expected[i]}`);
  }
}

test('SPEC 11.1.1 joint normals', () => {
  close(jointNormal(45, 0), [0, 0.70711, 0.70711]);
  close(jointNormal(0, 0), [0, 0, 1]);
  close(jointNormal(0, 123), [0, 0, 1]);
  close(jointNormal(0, 300), [0, 0, 1]);
  close(jointNormal(90, 90), [1, 0, 0]);
});

test('SPEC 11.1.2 axis vectors', () => {
  close(axisVector(0, 0), [0, 1, 0]);
  close(axisVector(90, 0), [1, 0, 0]);
  close(axisVector(180, 15), [0, -0.96593, -0.25882]);
});

test('SPEC 11.1.3 cross-section frame', () => {
  let f = crossSectionFrame(0, 0);
  close(f.v, [0, 0, 1]);
  close(f.h, [1, 0, 0]);
  f = crossSectionFrame(180, 15);
  close(f.v, [0, -0.25882, 0.96593]);
  close(f.h, [-1, 0, 0]);
  for (const trend of [0, 45]) {
    f = crossSectionFrame(trend, 90);
    close(f.v, [0, 1, 0]);
    close(f.h, [1, 0, 0]);
  }
});

test('frame is orthonormal', () => {
  for (const [t, p] of [[10, 0], [120, 10], [75, 33], [300, 89.9]]) {
    const { u, v, h } = crossSectionFrame(t, p);
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    assert.ok(Math.abs(dot(u, v)) < 1e-12);
    assert.ok(Math.abs(dot(u, h)) < 1e-12);
    assert.ok(Math.abs(dot(v, h)) < 1e-12);
    assert.ok(Math.abs(dot(h, h) - 1) < 1e-12);
  }
});
