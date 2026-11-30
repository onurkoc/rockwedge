// Adapted from Joints app/core/stereonet.js, app/core/joint.js and app/core/angles.js (SPEC_ETAPPE2B 5), merged into one file.
// Changes: comments in English, type annotations removed, greatCircleVector added (point of a great circle for any parameter,
// used by the test U17), tunnelLine renamed axisEnds (the tunnel axis of RockWedge is "axis"). The formulas are the ones of Joints.
// Schmidt net (equal area, lower hemisphere, north at the top). No DOM access.

export const DEG = Math.PI / 180;

/** Degrees -> radians. */
export const toRad = (deg) => deg * DEG;

/** Radians -> degrees. */
export const toDeg = (rad) => rad / DEG;

/** Azimuth into [0, 360). */
export const normAzimuth = (deg) => (((deg % 360) + 360) % 360) + 0;

/**
 * Unit normal of a joint plane, pointing up (z >= 0); it tilts away from the vertical towards the dip direction.
 * Components: x east, y north, z up.
 */
export function jointNormal(dipDirection, dip) {
  const d = toRad(dipDirection);
  const a = toRad(dip);
  return { x: Math.sin(d) * Math.sin(a), y: Math.cos(d) * Math.sin(a), z: Math.cos(a) };
}

/**
 * Pole of a joint (where the normal pierces the lower hemisphere):
 * trend = dip direction + 180 degrees, plunge = 90 degrees - dip.
 */
export function jointPole(dipDirection, dip) {
  return { trend: normAzimuth(dipDirection + 180), plunge: 90 - dip };
}

/**
 * Line (trend t, plunge p) -> point in the net: r = R*sqrt(2)*sin((90 - p)/2), x = r*sin t, y = r*cos t.
 * Returns { x, y } with x east and y north (the net centre is 0, 0).
 */
export function projectLine(trend, plunge, R = 1) {
  const r = R * Math.SQRT2 * Math.sin(toRad(90 - plunge) / 2);
  const t = toRad(trend);
  return { x: r * Math.sin(t), y: r * Math.cos(t) };
}

/**
 * Unit vector -> point in the net. The same mapping as projectLine without the detour over angles: x = R*vx/sqrt(1 - vz).
 * Vectors with z > 0 are mirrored through the origin onto the lower hemisphere (lines have no direction).
 */
export function projectVector(v, R = 1) {
  const s = v.z > 0 ? -1 : 1;
  const k = R / Math.sqrt(1 - s * v.z);
  return { x: s * v.x * k, y: s * v.y * k };
}

/**
 * Point of the great circle of a joint as a unit vector. Parameter phi = 0 is the strike direction, phi = 180 degrees its
 * opposite, phi = 90 degrees the line of dip (steepest line in the plane, pointing down).
 */
export function greatCircleVector(dipDirection, dip, phi) {
  const d = toRad(dipDirection);
  const a = toRad(dip);
  const sx = -Math.cos(d);
  const sy = Math.sin(d);
  const dx = Math.sin(d) * Math.cos(a);
  const dy = Math.cos(d) * Math.cos(a);
  const dz = -Math.sin(a);
  const c = Math.cos(phi);
  const sn = Math.sin(phi);
  return { x: c * sx + sn * dx, y: c * sy + sn * dy, z: sn * dz };
}

/**
 * Great circle of a joint as a series of points in the net. Starts and ends exactly on the rim (strike direction and its
 * opposite). Point i belongs to phi = 180 degrees * i / steps.
 * @param {number} [steps] number of segments (even, so that the line of dip is a node)
 * @returns {{x: number, y: number}[]} steps + 1 points
 */
export function greatCircle(dipDirection, dip, R = 1, steps = 90) {
  const strike = greatCircleVector(dipDirection, dip, 0); // exactly horizontal
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    let v;
    if (i === 0) v = strike;
    else if (i === steps) v = { x: -strike.x, y: -strike.y, z: 0 }; // the end lies exactly on the rim
    else v = greatCircleVector(dipDirection, dip, (Math.PI * i) / steps);
    pts.push(projectVector(v, R));
  }
  return pts;
}

/**
 * The axis as a horizontal line: the two rim points (direction A and direction A + 180 degrees).
 * Used when the plunge of the axis is 0.
 */
export function axisEnds(trend, R = 1) {
  return [projectLine(trend, 0, R), projectLine(trend + 180, 0, R)];
}
