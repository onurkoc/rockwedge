// Data of the tab "Stereonet" (SPEC_ETAPPE2B 5): poles, great circles, axis and lines of intersection of the joints, from the
// input model alone (no result needed). No DOM access. Points are in net units (radius 1, x east, y north).
//
// The net follows the input: an element is drawn as soon as its own values are valid (ranges as in SPEC.md 4); invalid or
// missing elements are left out, the others stay (SPEC_ETAPPE2B 5, 6).

import { jointNormal, jointPole, projectLine, projectVector, greatCircle, axisEnds, normAzimuth } from './stereonet.js';
import { vectorToTrendPlunge } from './direction.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Valid values of a joint: dip in [0, 90], dip direction in [0, 360) (SPEC.md 4). */
export const jointValid = (j) => !!j && typeof j === 'object' && isNum(j.dip) && j.dip >= 0 && j.dip <= 90 && isNum(j.dipDirection) && j.dipDirection >= 0 && j.dipDirection < 360;

/** Valid values of the axis: trend in [0, 360), plunge in [0, 90] (SPEC.md 4). */
export const axisValid = (a) => !!a && typeof a === 'object' && isNum(a.trend) && a.trend >= 0 && a.trend < 360 && isNum(a.plunge) && a.plunge >= 0 && a.plunge <= 90;

/**
 * Trend/plunge with one decimal, trend with three digits before the point, plunge with two: "085.9/50.2".
 * Rounded to 0.1 degree; a trend that rounds to 360.0 is written 000.0.
 */
export function formatTrendPlunge1(trend, plunge) {
  if (!isNum(trend) || !isNum(plunge)) return '';
  let t = Math.round(normAzimuth(trend) * 10) / 10;
  if (t >= 360) t = 0;
  const p = Math.round(plunge * 10) / 10;
  const pad = (v, n) => v.toFixed(1).padStart(n + 2, '0');
  return `${pad(t, 3)}/${p < 0 ? '-' : ''}${pad(Math.abs(p), 2)}`;
}

/**
 * Everything the net shows, for the model as it is now.
 *   axis:          null | { trend, plunge, point, ends }  (ends: the rim points [trend, trend + 180] of the tunnel line, null for a shaft
 *                  (plunge 90); the point of the axis is drawn when plunge > 0; SPEC_ETAPPE2B 13.3)
 *   joints:        [{ index, id, dipDirection, dip, circle (points), pole: { trend, plunge, point } }]  only valid joints
 *   intersections: [{ i, j, name ("I12"), trend, plunge, point }]  for every pair of valid joints that are not parallel;
 *                  i, j = positions of the joints (0-based), the name uses the numbers 1 to 3 by the order of the joints
 * @param {object|null} model the input model (or null)
 */
export function buildNetData(model) {
  const data = { axis: null, joints: [], intersections: [] };
  if (!model || typeof model !== 'object') return data;
  const a = model.axis;
  if (axisValid(a)) {
    data.axis = {
      trend: a.trend,
      plunge: a.plunge,
      point: projectLine(a.trend, a.plunge),
      ends: a.plunge < 90 ? axisEnds(a.trend) : null,
    };
  }
  const joints = Array.isArray(model.joints) ? model.joints : [];
  const normals = [];
  joints.forEach((j, index) => {
    if (!jointValid(j)) return;
    const pole = jointPole(j.dipDirection, j.dip);
    const id = typeof j.id === 'string' && j.id.trim() !== '' ? j.id.trim() : `J${index + 1}`;
    data.joints.push({
      index,
      id,
      dipDirection: j.dipDirection,
      dip: j.dip,
      circle: greatCircle(j.dipDirection, j.dip),
      pole: { trend: pole.trend, plunge: pole.plunge, point: projectLine(pole.trend, pole.plunge) },
    });
    normals.push({ index, n: jointNormal(j.dipDirection, j.dip) });
  });
  for (let p = 0; p < normals.length; p++) {
    for (let q = p + 1; q < normals.length; q++) {
      const a1 = normals[p].n;
      const b1 = normals[q].n;
      // direction of the line of intersection = n_i x n_j, put on the lower hemisphere
      let v = { x: a1.y * b1.z - a1.z * b1.y, y: a1.z * b1.x - a1.x * b1.z, z: a1.x * b1.y - a1.y * b1.x };
      const len = Math.hypot(v.x, v.y, v.z);
      if (!(len > 1e-9)) continue; // parallel joints: no line of intersection
      v = { x: v.x / len, y: v.y / len, z: v.z / len };
      if (v.z > 0) v = { x: -v.x, y: -v.y, z: -v.z };
      const tp = vectorToTrendPlunge([v.x, v.y, v.z]);
      data.intersections.push({
        i: normals[p].index,
        j: normals[q].index,
        name: `I${normals[p].index + 1}${normals[q].index + 1}`,
        trend: tp.trend,
        plunge: tp.plunge,
        point: projectVector(v),
      });
    }
  }
  return data;
}
