// Adapted from GroundSlide app/lib/numbers.js (SPEC_ETAPPE2A 5.3: display rounding of the results as in 5.3).

// optional sign, digits with at most one decimal separator (point or comma), optional exponent
const NUMBER_RE = /^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:[eE][+-]?\d+)?$/;

/**
 * Text of an input field -> number.
 *   empty                -> { ok: true, value: null }
 *   "1.5", "1,5", "-2", "1e3", "1,5e-2" -> { ok: true, value }
 *   "1,2,3", "1.2.3", "1,5.0", "abc"    -> { ok: false }
 * The value is never rounded.
 */
export function parseNumber(text) {
  const s = String(text ?? '').trim();
  if (s === '') return { ok: true, value: null };
  if (!NUMBER_RE.test(s)) return { ok: false };
  const value = Number(s.replace(',', '.'));
  return Number.isFinite(value) ? { ok: true, value } : { ok: false };
}

/** Value of the model -> text of an input field: unrounded, with point; null / undefined / non-numbers -> "". */
export function formatNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
}

/** Coordinates in the display: 2 decimals, point (SPEC_ETAPPE2A 5.3). */
export function formatCoordinate(value) {
  return Number.isFinite(value) ? value.toFixed(2) : '';
}

// --- display of results (SPEC_ETAPPE2A 5.3): rounding only here, never in the result itself ---

const fixed = (value, digits) => (typeof value === 'number' && Number.isFinite(value) ? value.toFixed(digits) : '');

/** Lengths and coordinates in m: 2 decimals. (formatCoordinate above) */
export const formatLength = formatCoordinate;

/** Angle in degrees: 1 decimal. */
export const formatAngle = (value) => fixed(value, 1);

/** Volume in m3: 3 decimals. */
export const formatVolume = (value) => fixed(value, 3);

/** Area in m2: 2 decimals. */
export const formatArea = (value) => fixed(value, 2);

/** Weight and forces in kN: 1 decimal. */
export const formatForce = (value) => fixed(value, 1);

/** Safety factor and utilisation: 3 decimals. */
export const formatFactor = (value) => fixed(value, 3);

/** Efficiency of a bolt: 3 decimals. */
export const formatEta = (value) => fixed(value, 3);

/** Support pressure in kPa: 2 decimals. */
export const formatPressure = (value) => fixed(value, 2);

/** Earthquake coefficient k: 2 decimals. */
export const formatK = (value) => fixed(value, 2);
