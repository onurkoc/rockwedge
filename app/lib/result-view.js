// What the tab "Result" shows (SPEC_ETAPPE2A 8): table of the pyramids (8.1), detail of a wedge (8.2), messages (8.4). No DOM access.
// The functions give data and texts; app/ui/result.js turns them into elements. Numbers stay unrounded here (rounding: numbers.js).

import { translate } from './i18n.js';
import { wedgeColorVar, CODES, fsClass, muClass, FS_CLASS_TEXTS, MU_CLASS_TEXTS } from './colors.js';
import { jointId, zoneText, motionText } from './wedge-text.js';
import { formatDirection, formatTrendPlunge } from './direction.js';
import { formatPressure, formatFactor } from './numbers.js';
import { DEFAULTS } from './model-edit.js';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const norm = (v) => Math.hypot(v[0], v[1], v[2]);

/** The result of a calculation, or null (no calculation yet, model invalid). */
export const resultOf = (calc) => (calc && calc.result ? calc.result : null);

/**
 * Largest distance of the apex of a wedge from the outline (SPEC_ETAPPE2B 13.5): the largest `apexDistance` of the pyramids with a wedge
 * that are not below the minimum volume; null without a result or without such a wedge.
 */
export function maxApexDistance(calc) {
  const result = resultOf(calc);
  if (!result) return null;
  const values = result.pyramids.filter((p) => p.status === 'wedge' && !p.belowMinimum && Number.isFinite(p.apexDistance)).map((p) => p.apexDistance);
  return values.length === 0 ? null : Math.max(...values);
}

/** Is the pyramid a wedge that can be drawn: status wedge and not below the minimum volume (8.1: the box "visible" exists only then). */
export const isDrawable = (p) => p.status === 'wedge' && !p.belowMinimum;

/**
 * The selected wedge stays through every calculation as long as the pyramid has a wedge, otherwise nothing is selected (8.1).
 * A model without a result has no wedge.
 */
export function reconcileSelection(selected, calc) {
  const result = resultOf(calc);
  if (!selected || !result) return null;
  const p = result.pyramids.find((q) => q.code === selected);
  return p && p.status === 'wedge' ? selected : null;
}

// ---------- 8.1 overview ----------

/**
 * The required support pressure of a wedge for the display (SPEC_ETAPPE2C 2.5): { state: 'value' | 'stable' | 'unreachable', p } from
 * `statics.requiredPressure` ({ p, reason }); null when the field is missing (mode characteristic).
 */
export function pressureOf(rp) {
  if (!isObject(rp)) return null;
  if (rp.reason === 'stable') return { state: 'stable', p: null };
  if (rp.reason === 'unreachable') return { state: 'unreachable', p: null };
  return { state: 'value', p: rp.p };
}

/**
 * Text of the head line for the required pressure (SPEC_ETAPPE2C 2.5, 11 point 2): "p kPa (wedge 011)", "unreachable (wedge 011)", "0.00 kPa
 * (wedge 011)" for a wedge that needs none, and "none (no wedge in motion)" when no wedge moves (code null). `rp` is the field `requiredPressure`
 * of overviewHead, `t` the translation function (key, params).
 */
export function requiredPressureText(rp, t) {
  if (rp.code === null && rp.state === 'value') return t('ui.res.head.preqNone');
  const value = rp.state === 'value' ? `${formatPressure(rp.p)} kPa` : t('ui.res.preq.unreachable');
  return rp.code ? t('ui.res.head.preqWedge', { value, code: rp.code }) : value;
}

/**
 * Head of the overview: { mode: 'characteristic' | 'sia', axis: 'ttt/pp' (empty when unusable), summary, requiredPressure } with the counts of
 * `summary` of the result (wedges, belowMinimum, none, unbounded). requiredPressure (mode sia only, else null): { state: 'value' | 'unreachable',
 * p, code } of `summary.requiredPressure` (code null: no wedge needs a pressure), null without a result.
 */
export function overviewHead(model, calc) {
  const result = resultOf(calc);
  return {
    mode: isObject(model) && isObject(model.analysis) && model.analysis.mode === 'sia' ? 'sia' : 'characteristic',
    axis: isObject(model) && isObject(model.axis) && Number.isFinite(model.axis.trend) && Number.isFinite(model.axis.plunge) ? formatTrendPlunge(model.axis.trend, model.axis.plunge) : '',
    summary: result ? result.summary : null,
    requiredPressure: result && result.summary.requiredPressure
      ? { state: result.summary.requiredPressure.p === null ? 'unreachable' : 'value', p: result.summary.requiredPressure.p, code: result.summary.requiredPressure.code }
      : null,
  };
}

/**
 * The critical wedge (SPEC_ETAPPE2A 17 point 4): the lowest FS (mode characteristic) or the largest utilisation (mode sia, null = infinite is
 * the largest) of the wedges in motion that are not below the minimum volume. The box "visible" has no influence.
 *   { code, kind: 'fs' | 'sia', value, infinite, ok, zone, statics, others }  others: number of further wedges with the same (unrounded) value;
 *   the first in the order of the codes is taken. { code: null } when no wedge moves, null without a result.
 */
export function criticalWedge(calc) {
  const result = resultOf(calc);
  if (!result) return null;
  // the larger, the more critical
  const rank = ({ statics: st }) => (st.sia ? st.sia.utilisation ?? Infinity : -st.FS);
  const moving = CODES.map((code) => result.pyramids.find((p) => p.code === code)).filter((p) => p && isDrawable(p) && p.statics.mode !== 'stable');
  if (moving.length === 0) return { code: null };
  const top = Math.max(...moving.map(rank));
  const same = moving.filter((p) => rank(p) === top);
  const { code, zone, statics } = same[0];
  const sia = statics.sia;
  return { code, kind: sia ? 'sia' : 'fs', value: sia ? sia.utilisation : statics.FS, infinite: !!sia && sia.utilisation === null, ok: sia ? sia.ok : null, zone, statics, others: same.length - 1 };
}

/** Texts of the line for criticalWedge: { label, before, wedge, after }; `wedge` is the part that selects the wedge ("" when no wedge moves). */
export function criticalWedgeText(model, critical, lang) {
  const t = (key, params) => translate(lang, key, params);
  const sia = critical.code === null ? overviewHead(model, null).mode === 'sia' : critical.kind === 'sia';
  const label = t(sia ? 'ui.res.head.maxMu' : 'ui.res.head.minFs');
  if (critical.code === null) return { label, before: t('ui.res.head.noMotion'), wedge: '', after: '' };
  const value = critical.infinite ? '∞' : formatFactor(critical.value);
  return {
    label,
    before: `${value}${sia ? `, ${t(critical.ok ? 'ui.fulfilled' : 'ui.notFulfilled')}` : ''} `,
    wedge: `(${t('ui.res.head.criticalWedge', { code: critical.code, zone: zoneText(lang, critical.zone), motion: motionText(lang, model, critical.statics) })})`, // with the brackets: no line break before the last one
    after: critical.others > 0 ? ` ${t('ui.res.head.others', { n: critical.others })}` : '',
  };
}

/** Colour mark of FS or utilisation (SPEC_ETAPPE2A 17 point 5): { colorVar, text } of the class of 6.3, null for a stable wedge. */
function safetyMark(st) {
  if (st.mode === 'stable') return null;
  const text = st.sia ? `μ ${MU_CLASS_TEXTS[muClass(st.sia.utilisation) - 1]}` : `FS ${FS_CLASS_TEXTS[fsClass(st.FS) - 1]}`;
  return { colorVar: wedgeColorVar('', st, 'fs'), text };
}

/** IDs of the bolts that act with a force > 0 in the wedge. */
export const effectiveBoltIds = (statics) => (statics && Array.isArray(statics.bolts) ? statics.bolts.filter((b) => b.effective && b.force > 0).map((b) => b.id) : []);

/**
 * The eight rows of the table, in the order of the codes.
 *   { code, kind: 'wedge' | 'unbounded' | 'none', belowMinimum, selectable, drawable, visible, colorVar,
 *     zone, volume, weight, motion, mode, safety: { value: number | null | undefined, infinite, ok, stable }, mark: see safetyMark, bolts: [ids],
 *     requiredPressure: { state, p } | null (null in mode characteristic: no column) }
 * `hidden`: Set of codes switched off; colorMode 'code' | 'fs'. Without a result: [].
 */
export function pyramidRows(model, calc, { hidden = new Set(), colorMode = 'code', lang = 'en' } = {}) {
  const result = resultOf(calc);
  if (!result) return [];
  const byCode = new Map(result.pyramids.map((p) => [p.code, p]));
  return CODES.map((code) => {
    const p = byCode.get(code);
    if (!p || p.status !== 'wedge') {
      return { code, kind: p && p.status === 'unbounded' ? 'unbounded' : 'none', belowMinimum: false, selectable: false, drawable: false, visible: false, colorVar: wedgeColorVar(code, null, 'code') };
    }
    const st = p.statics;
    const sia = st.sia;
    return {
      code,
      kind: 'wedge',
      belowMinimum: !!p.belowMinimum,
      selectable: true,
      drawable: isDrawable(p),
      visible: isDrawable(p) && !hidden.has(code),
      colorVar: wedgeColorVar(code, st, colorMode),
      zone: p.zone ? zoneText(lang, p.zone) : '',
      volume: p.volume,
      weight: p.weight,
      motion: motionText(lang, model, st),
      mode: st.mode,
      safety: sia
        ? { kind: 'sia', value: sia.utilisation, infinite: sia.utilisation === null, ok: sia.ok, stable: false }
        : { kind: 'fs', value: st.FS, infinite: false, ok: null, stable: st.mode === 'stable' || st.FS === null },
      mark: safetyMark(st),
      bolts: effectiveBoltIds(st),
      requiredPressure: pressureOf(st.requiredPressure),
    };
  });
}

/**
 * Table "Bolts" of the overview (SPEC_ETAPPE2B 12.6): one row per bolt of the model.
 *   { id, length, capacity, wedges: [{ code, force }] }  wedges: the wedges in which the bolt acts (effective, force > 0), in the order of the codes;
 *   empty = "not effective in any wedge". Without a result: [].
 */
export function boltRows(model, calc) {
  const result = resultOf(calc);
  const bolts = isObject(model) && isObject(model.supports) && Array.isArray(model.supports.bolts) ? model.supports.bolts : [];
  if (!result) return [];
  return bolts.map((b, i) => ({
    id: isObject(b) && typeof b.id === 'string' ? b.id : `#${i + 1}`,
    length: isObject(b) ? b.length : undefined,
    capacity: isObject(b) ? b.capacity : undefined,
    wedges: CODES.map((code) => result.pyramids.find((p) => p.code === code))
      .filter((p) => p && p.status === 'wedge' && p.statics.bolts[i] && p.statics.bolts[i].effective && p.statics.bolts[i].force > 0)
      .map((p) => ({ code: p.code, force: p.statics.bolts[i].force })),
  }));
}

/**
 * Why a bolt does not act in a wedge (SPEC_ETAPPE2B 12.6): 'notInWedge' (it does not start in the wedge: lengthInWedge null),
 * 'tooShort' (shorter than the length in the wedge), 'noMotion' (effective, but no force: the wedge does not move), or null (it acts).
 */
export function boltReason(b) {
  if (b.lengthInWedge === null || b.lengthInWedge === undefined) return 'notInWedge';
  if (!b.effective) return 'tooShort';
  if (!(b.force > 0)) return 'noMotion';
  return null;
}

// ---------- 8.2 detail ----------

/** Direction of a force or movement as "ttt/pp" (8.5), "–" for a zero vector or none. */
export const directionText = (w) => (Array.isArray(w) ? formatDirection(w) : '–');

/** Name of the case with the largest FS (the governing one, the first of equal ones: falling, unsupported, supported). */
function governingFsCase(st) {
  const list = [['falling', st.FSfalling], ['unsupported', st.FSunsupported], ['supported', st.FSsupported]];
  return list.find(([, v]) => v === st.FS)?.[0] ?? null;
}

/**
 * Detail of the wedge `code` in four groups, or null when the pyramid has no wedge.
 *   geometry: apex [X, Y], apexDistance, volume, weight, jointAreas [{ id, value }], excavationArea, excavationPerimeter,
 *             axialRange [a, b], axialLength, warnings [codes of the wedge]
 *   forces:   active / passive { magnitude, direction }, movement (text, "–" for stable), normalActive / normalSupported [{ id, value }]
 *   safety:   { kind: 'fs', falling, unsupported, supported, fs, governing } | { kind: 'sia', cases: [{ name, Ed, Rd, dRd, gammaR, utilisation,
 *             governing }], ok, governing } | { kind: 'stable' }
 *   bolts:    [{ id, effective, lengthInWedge, axialPosition, eta, force, reason }]  reason: see boltReason
 *   requiredPressure: { state, p } (see pressureOf), null in mode characteristic
 */
export function wedgeDetail(model, calc, code) {
  const result = resultOf(calc);
  const p = result ? result.pyramids.find((q) => q.code === code) : null;
  if (!p || p.status !== 'wedge') return null;
  const st = p.statics;
  const ids = [0, 1, 2].map((i) => jointId(model, i));
  const per = (list) => (Array.isArray(list) ? list.map((value, i) => ({ id: ids[i], value })) : []);
  const warnings = (calc.warnings ?? []).filter((w) => w.pyramid === code).map((w) => w.code);
  let safety;
  if (st.mode === 'stable') safety = { kind: 'stable' };
  else if (st.sia) {
    const gammaR = isObject(model.partialFactors) && Number.isFinite(model.partialFactors.R) ? model.partialFactors.R : DEFAULTS.partialFactors.R;
    safety = {
      kind: 'sia',
      governing: st.sia.governing,
      ok: st.sia.ok,
      cases: (st.sia.cases ?? []).map((c) => ({ name: c.name, Ed: c.Ed, Rd: c.Rd, dRd: c.dRd, gammaR, utilisation: c.utilisation, governing: c.name === st.sia.governing })),
    };
  } else safety = { kind: 'fs', falling: st.FSfalling, unsupported: st.FSunsupported, supported: st.FSsupported, fs: st.FS, governing: governingFsCase(st) };
  return {
    code,
    zone: p.zone ?? '',
    belowMinimum: !!p.belowMinimum,
    geometry: {
      apex: p.apexLocal,
      apexDistance: p.apexDistance,
      volume: p.volume,
      weight: p.weight,
      jointAreas: per(p.jointAreas),
      excavationArea: p.excavationArea,
      excavationPerimeter: p.excavationPerimeter,
      axialRange: p.axialRange,
      axialLength: p.axialLength,
      warnings,
    },
    forces: {
      active: { magnitude: norm(st.active), direction: directionText(st.active) },
      passive: { magnitude: norm(st.passive), direction: directionText(st.passive) },
      movement: st.mode === 'stable' || !st.direction ? '–' : directionText(st.direction),
      normalActive: per(st.normalForcesActive),
      normalSupported: per(st.normalForcesSupported),
    },
    safety,
    requiredPressure: pressureOf(st.requiredPressure),
    bolts: (st.bolts ?? []).map((b) => ({
      id: b.id, effective: b.effective, lengthInWedge: b.lengthInWedge, axialPosition: b.axialPosition ?? null, eta: b.eta, force: b.force, reason: boltReason(b),
    })),
  };
}

// ---------- 8.4 messages ----------

/**
 * The messages: { errors: [{ code, path }], warnings: [{ code, where: { wedge?, joint? } }], app: [{ kind, code, params }] }.
 * app: messages of the app that are in force: the hint on a slow calculation, the earthquake hint for k > 0, and the message of the
 * last action when it carries an APP_ code (`notice` of the page).
 */
export function messageLists(model, calc, notice) {
  const app = [];
  if (calc && calc.slow) app.push({ kind: 'warn', code: 'APP_SLOW', params: { ms: Math.round(calc.ms) } });
  if (isObject(model) && isObject(model.seismic) && typeof model.seismic.k === 'number' && model.seismic.k > 0) app.push({ kind: 'info', code: 'APP_HINT_SEISMIC' });
  if (notice && notice.code && !app.some((m) => m.code === notice.code)) app.push({ kind: notice.kind ?? 'info', code: notice.code, params: notice.params });
  return {
    errors: calc ? calc.errors.map((e) => ({ code: e.code, path: e.path ?? '' })) : [],
    warnings: calc ? calc.warnings.map((w) => ({ code: w.code, where: { wedge: w.pyramid, joint: w.joint } })) : [],
    app,
  };
}

/** Text of a message in a language; an unknown code is shown as the code (translate). */
export const messageText = (lang, code, params) => translate(lang, code, params);
