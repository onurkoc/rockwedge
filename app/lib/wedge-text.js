// Texts of a wedge for the graphic and the result (SPEC_ETAPPE2A 6.1, 8.1). No DOM access.

import { translate } from './i18n.js';
import { formatFactor, formatVolume } from './numbers.js';

/** Id of joint number i (0-based): the id of the model, or J1, J2, J3. */
export function jointId(model, i) {
  const id = model && Array.isArray(model.joints) && model.joints[i] ? model.joints[i].id : undefined;
  return typeof id === 'string' && id !== '' ? id : `J${i + 1}`;
}

/** Name of the zone ("Firste", "Ulme rechts", ...). */
export const zoneText = (lang, zone) => translate(lang, `zone.${zone}`);

/** Movement mode: fällt, hebt ab, gleitet auf J1, gleitet auf J1/J2, stabil (with the ids of the joints). */
export function motionText(lang, model, statics) {
  const planes = (statics.contactPlanes ?? []).map((n) => jointId(model, n - 1)).join('/');
  return translate(lang, `motion.${statics.mode}`, { planes });
}

/** Safety factor ("FS 0.933"), utilisation with verdict ("μ 1.249 nicht erfüllt"), "" for a stable wedge. */
export function safetyText(lang, statics) {
  if (statics.mode === 'stable') return '';
  if (statics.sia) {
    const mu = statics.sia.utilisation === null ? '∞' : formatFactor(statics.sia.utilisation);
    return `μ ${mu} ${translate(lang, statics.sia.ok ? 'ui.fulfilled' : 'ui.notFulfilled')}`;
  }
  return `FS ${formatFactor(statics.FS)}`;
}

/** The three lines of the label of a wedge: "Code · Lage", "V = 3.375 m³", "Bewegungsart · FS bzw. μ". */
export function wedgeLabelLines(lang, model, wedge) {
  const safety = safetyText(lang, wedge.statics);
  const motion = motionText(lang, model, wedge.statics);
  return [
    `${wedge.code} · ${zoneText(lang, wedge.zone)}`,
    `V = ${formatVolume(wedge.volume)} m³`,
    safety ? `${motion} · ${safety}` : motion,
  ];
}
