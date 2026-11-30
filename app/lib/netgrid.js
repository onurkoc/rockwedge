// Adapted from Joints app/core/netgrid.js (SPEC_ETAPPE2B 5). Changes: comments in English, type annotations removed, import path.
// Grid of a Schmidt net with a horizontal north-south axis (lower hemisphere, north at the top). No DOM access.
//
// Meridians (great circles): planes that contain the north-south axis. Angle psi = inclination of the plane against the
// horizontal; psi < 90 dips to the east, psi > 90 to the west; psi = 90 is the vertical plane, in the net the north-south diameter.
// Small circles: cones around the north-south axis. Angle gamma = opening angle to the north end of the axis (gamma > 90
// belongs to the south end); gamma = 90 is the vertical east-west plane, in the net the east-west diameter.
// Both families run in steps of `step` from `step` to 180 - `step`.

import { toRad, projectVector } from './stereonet.js';

/**
 * @param {number} [R] radius of the net
 * @param {number} [step] grid step in degrees (a divisor of 180)
 * @param {number} [steps] segments per curve
 * @returns {{meridians: {angle: number, points: {x: number, y: number}[]}[], smallCircles: {angle: number, points: {x: number, y: number}[]}[]}}
 */
export function netGrid(R = 1, step = 10, steps = 90) {
  const n = Math.round(180 / step);
  const meridians = [];
  const smallCircles = [];
  for (let k = 1; k < n; k++) {
    const a = k * step;
    const r = toRad(a);
    const m = [];
    const s = [];
    for (let i = 0; i <= steps; i++) {
      let c = Math.cos((Math.PI * i) / steps);
      let sn = Math.sin((Math.PI * i) / steps);
      if (i === 0) { c = 1; sn = 0; }
      if (i === steps) { c = -1; sn = 0; }
      // meridian: v = cos(theta) N + sin(theta) u, u = (cos psi, 0, -sin psi)
      m.push(projectVector({ x: sn * Math.cos(r), y: c, z: -sn * Math.sin(r) }, R));
      // small circle: v = cos(gamma) N + sin(gamma) (cos(lambda) E - sin(lambda) z)
      s.push(projectVector({ x: Math.sin(r) * c, y: Math.cos(r), z: -Math.sin(r) * sn }, R));
    }
    meridians.push({ angle: a, points: m });
    smallCircles.push({ angle: a, points: s });
  }
  return { meridians, smallCircles };
}
