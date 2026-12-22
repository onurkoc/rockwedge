// Directions as trend/plunge (SPEC_ETAPPE2A 8.5, test U10). No DOM access.

const DEG = 180 / Math.PI;
const AT_POLE = 1e-9; // plunge this close to +-90 degrees: the trend is 0

/** Zero instead of minus zero. */
const clean = (x) => (x === 0 ? 0 : x);

/**
 * Global vector w (x east, y north, z up) -> { trend, plunge } in degrees, or null for |w| = 0.
 * trend = atan2(w_x, w_y) in [0, 360); plunge = asin(-w_z / |w|), positive downwards (SPEC.md 3.4).
 * At plunge +-90 degrees the trend is 0.
 */
export function vectorToTrendPlunge(w) {
  if (!Array.isArray(w) || w.length < 3 || !w.every(Number.isFinite)) return null;
  const length = Math.hypot(w[0], w[1], w[2]);
  if (!(length > 0)) return null;
  const plunge = Math.asin(Math.max(-1, Math.min(1, -w[2] / length))) * DEG;
  if (Math.abs(Math.abs(plunge) - 90) <= AT_POLE * DEG || Math.hypot(w[0], w[1]) <= length * AT_POLE) {
    return { trend: 0, plunge: clean(plunge) };
  }
  let trend = Math.atan2(w[0], w[1]) * DEG;
  if (trend < 0) trend += 360;
  if (trend >= 360) trend -= 360;
  return { trend: clean(trend), plunge: clean(plunge) };
}

/** "ttt/pp" as in the geology notation: trend with three digits, plunge with two (rounded to whole degrees). */
export function formatTrendPlunge(trend, plunge) {
  if (!Number.isFinite(trend) || !Number.isFinite(plunge)) return '';
  const t = Math.round(trend) % 360;
  const p = Math.round(plunge);
  const sign = p < 0 ? '-' : '';
  return `${String(t).padStart(3, '0')}/${sign}${String(Math.abs(p)).padStart(2, '0')}`;
}

/** Text of a force direction for the result: "ttt/pp", or "–" for a zero vector. */
export function formatDirection(w) {
  const d = vectorToTrendPlunge(w);
  return d ? formatTrendPlunge(d.trend, d.plunge) : '–';
}

/** Summary of the axis of a model ("000/90"): "" when trend or plunge is not a number (SPEC_ETAPPE2A 14.8). */
export function formatAxis(axis) {
  return axis && typeof axis === 'object' && typeof axis.trend === 'number' && typeof axis.plunge === 'number' ? formatTrendPlunge(axis.trend, axis.plunge) : '';
}

/** Summary of the joints of a model as dip direction / dip ("030/65 · 150/70 · 270/40"); "–" for a joint with a value that is not a number (SPEC_ETAPPE2A 17 point 2). */
export function formatJoints(joints) {
  if (!Array.isArray(joints)) return '';
  return joints.map((j) => (j && typeof j === 'object' && formatTrendPlunge(j.dipDirection, j.dip)) || '–').join(' · ');
}
