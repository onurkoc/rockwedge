// Colours of the wedges (SPEC_ETAPPE2A 6.3, test U12): the class by code or by safety factor / utilisation.
// No DOM access. The colour values are CSS variables in style.css (--wedge-000 ... --wedge-111, --class-1 ... --class-7,
// --wedge-stable); this module only chooses the variable.

export const CODES = ['000', '001', '010', '011', '100', '101', '110', '111'];

/** Number of classes of the scale by FS or utilisation. */
export const CLASS_COUNT = 7;

/** Class 1 ... 7 for a safety factor (mode characteristic): lower limits 1.0, 1.1, 1.2, 1.3, 1.5, 2.0; the lower limit belongs to the class. */
export function fsClass(fs) {
  if (!Number.isFinite(fs) || fs < 1.0) return 1;
  if (fs < 1.1) return 2;
  if (fs < 1.2) return 3;
  if (fs < 1.3) return 4;
  if (fs < 1.5) return 5;
  if (fs < 2.0) return 6;
  return 7;
}

/**
 * Class 1 ... 7 for a utilisation (mode sia): the upper limit belongs to the class.
 * mu > 1.0 or null (infinite): 1; 0.9 to 1.0: 2; 0.8 to 0.9: 3; 0.7 to 0.8: 4; 0.6 to 0.7: 5; 0.5 to 0.6: 6; up to 0.5: 7.
 */
export function muClass(mu) {
  if (mu === null || mu === undefined || !Number.isFinite(mu) || mu > 1.0) return 1;
  if (mu > 0.9) return 2;
  if (mu > 0.8) return 3;
  if (mu > 0.7) return 4;
  if (mu > 0.6) return 5;
  if (mu > 0.5) return 6;
  return 7;
}

/** Texts of the classes for the legend: FS and utilisation. */
export const FS_CLASS_TEXTS = ['< 1.0', '1.0 – 1.1', '1.1 – 1.2', '1.2 – 1.3', '1.3 – 1.5', '1.5 – 2.0', '≥ 2.0'];
export const MU_CLASS_TEXTS = ['> 1.0', '0.9 – 1.0', '0.8 – 0.9', '0.7 – 0.8', '0.6 – 0.7', '0.5 – 0.6', '≤ 0.5'];

/**
 * Colour of a wedge as a CSS variable name.
 *   colorMode 'code': the fixed colour of the code.
 *   colorMode 'fs': class by FS (mode characteristic) or by utilisation (mode sia); a stable wedge is grey.
 * statics: the `statics` of the wedge from the result.
 */
export function wedgeColorVar(code, statics, colorMode) {
  if (colorMode !== 'fs') return `--wedge-${code}`;
  if (!statics || statics.mode === 'stable') return '--wedge-stable';
  if (statics.sia) return `--class-${muClass(statics.sia.utilisation)}`;
  return `--class-${fsClass(statics.FS)}`;
}
