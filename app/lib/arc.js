// Arc angle of a section edge (SPEC_ETAPPE2B 12.4). The file and the core keep the bulge b (SPEC.md 4, DXF); the table of the section
// and the input field at a corner show and take the arc angle theta in degrees: theta = 4 * atan(b), b = tan(theta / 4).
// 0 = straight edge, +180 = half circle counter-clockwise (to the left), -90 = quarter circle clockwise. No DOM access.

import { parseNumber } from './numbers.js';

const DEG = Math.PI / 180;

/** Arc angle theta [deg] of a bulge b (any real number gives -360 < theta < 360). */
export const bulgeToTheta = (b) => (4 * Math.atan(b)) / DEG;

/** Bulge b of an arc angle theta [deg]. Valid for -360 < theta < 360 only (else the result is not a finite arc). */
export const thetaToBulge = (theta) => Math.tan((theta * DEG) / 4);

/** Allowed arc angle: -360 < theta < 360. */
export const arcAngleValid = (theta) => typeof theta === 'number' && Number.isFinite(theta) && theta > -360 && theta < 360;

/**
 * Text of an input field with the arc angle -> { ok: true, value } with value = the bulge b (null for an empty field = straight),
 * or { ok: false, code } with code APP_NUMBER_INVALID (no number) or APP_ARC_INVALID (outside -360 < theta < 360).
 */
export function parseArc(text) {
  const p = parseNumber(text);
  if (!p.ok) return { ok: false, code: 'APP_NUMBER_INVALID' };
  if (p.value === null) return { ok: true, value: null };
  if (!arcAngleValid(p.value)) return { ok: false, code: 'APP_ARC_INVALID' };
  return { ok: true, value: thetaToBulge(p.value) };
}

/** Bulge b of the model -> text of the field: arc angle with 1 decimal ("180.0"); no number -> "". */
export function formatArc(b) {
  if (typeof b !== 'number' || !Number.isFinite(b)) return '';
  const text = bulgeToTheta(b).toFixed(1);
  return text === '-0.0' ? '0.0' : text;
}
