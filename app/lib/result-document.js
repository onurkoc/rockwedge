// Content of the result document (SPEC_ETAPPE2C 7 and 14 points 4 to 10) as data, without DOM: head, model assumptions, inputs, tables, one section
// per wedge in motion with the formulas as small trees of nodes (MathML elements are made from them by ui/print-doc.js; pattern: GroundSlide
// app/lib/sia-verification.js). Values and rounding as in the view (numbers.js). The images are made by the page.
//
// Every formula line holds its numbers: `raw` are the unrounded operands, `recompute()` gives the result from them, `shown` is the text of the
// result as printed. Test U24 checks that the lines give the values of the result of the core.

import { DEFAULTS } from './model-edit.js';
import { jointId, motionText, zoneText } from './wedge-text.js';
import { pyramidRows, boltRows, wedgeDetail, overviewHead, requiredPressureText, pressureOf, resultOf } from './result-view.js';
import { formatAxis } from './direction.js';
import { formatNumber, formatCoordinate, formatVolume, formatArea, formatForce, formatFactor, formatEta, formatPressure, formatK } from './numbers.js';
import { formatArc } from './arc.js';
import { translate } from './i18n.js';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (v) => Math.hypot(v[0], v[1], v[2]);
const DEG = Math.PI / 180;

// ---------- the nodes of a formula (MathML elements, built by the page) ----------

/** A formula node: { tag, text } for a token (mi, mn, mo, mtext) or { tag, children } (mrow, msub, mfrac). */
const tok = (tag) => (text) => ({ tag, text });
export const mi = tok('mi');
export const mn = tok('mn');
export const mo = tok('mo');
export const mtext = tok('mtext');
export const mrow = (...children) => ({ tag: 'mrow', children });
export const msub = (base, sub) => ({ tag: 'msub', children: [base, sub] });
export const mfrac = (num, den) => ({ tag: 'mfrac', children: [num, den] });
const sym = (base, sub) => msub(mi(base), mi(sub));
const eq = mo('=');
const dotOp = mo('·');
const paren = (...children) => mrow(mo('('), ...children, mo(')'));
const unit = (text) => mrow(mtext(' '), mi(text));

// ---------- symbols with an index (SPEC_ETAPPE2C 15 point 4) ----------

const INDEX = /_([\p{L}\p{N}]+(?:,[\p{L}\p{N}]+)*)/gu;

/**
 * A text of the view with its indices as runs for the page, which sets them as subscripts: "p_erf [kPa]" gives ['p', { sub: 'erf' }, ' [kPa]'],
 * "R_mit,d" gives ['R', { sub: 'mit,d' }]. A text without an index stays a string. Only used for texts that are symbols (heads of tables, notes), never
 * for codes (N_SIA_..., W_..., E_..., APP_...) or for names that the user typed.
 */
export function withIndices(text) {
  const str = String(text);
  const runs = [];
  let last = 0;
  for (const m of str.matchAll(INDEX)) {
    if (m.index > last) runs.push(str.slice(last, m.index));
    runs.push({ sub: m[1] });
    last = m.index + m[0].length;
  }
  if (runs.length === 0) return str;
  if (last < str.length) runs.push(str.slice(last));
  return runs;
}

/** Date and time of the document in the local time of the computer: "2026-11-20 14:32". */
export function formatDateTime(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// ---------- one formula line ----------

/**
 * A line "symbol = expression with symbols = expression with the numbers = result unit".
 *   symbol, symbolic, numbers   nodes (symbolic and numbers may be null)
 *   result   the result as the line gives it; digits: how it is rounded (the shown text)
 *   recompute  () => number: the result from the unrounded operands (test U24)
 *   infinite   the result is ∞ (the shown text is "∞", no number)
 */
function line({ symbol, symbolic = null, numbers = null, result, digits, unitName = null, recompute, label = null }) {
  const shown = result === Infinity ? '∞' : result.toFixed(digits);
  const parts = [symbol, eq];
  if (symbolic) parts.push(symbolic, eq);
  if (numbers) parts.push(numbers, eq);
  parts.push(mn(shown));
  if (unitName) parts.push(unit(unitName));
  return { label, math: mrow(...parts), result, shown, digits, recompute: recompute ?? (() => result) };
}

/** A number as a node, rounded like the view. */
const num = (value, digits) => mn(value === Infinity ? '∞' : value.toFixed(digits));

// ---------- the head, the assumptions ----------

const ASSUMPTIONS = 6;

function documentHead({ model, calc, now, t }) {
  const name = model && model.meta && typeof model.meta.name === 'string' ? model.meta.name.trim() : '';
  const description = model && model.meta && typeof model.meta.description === 'string' ? model.meta.description.trim() : '';
  const sia = isObject(model.analysis) && model.analysis.mode === 'sia';
  const head = overviewHead(model, calc);
  const entries = [
    { label: t('ui.doc.dateTime'), value: formatDateTime(now) },
    { label: t('ui.res.head.mode'), value: t(sia ? 'ui.f.sia' : 'ui.f.characteristic') },
    { label: t('ui.res.head.axis'), value: head.axis || '–' },
  ];
  if (head.summary) entries.push({ label: t('ui.res.head.wedges'), value: t('ui.res.head.counts', { wedges: head.summary.wedges, small: head.summary.belowMinimum, unbounded: head.summary.unbounded, none: head.summary.none }) });
  if (head.requiredPressure) entries.push({ label: t('ui.res.preq'), value: requiredPressureText(head.requiredPressure, t) });
  return { title: name === '' ? t('ui.doc.unnamed') : name, description, entries, note: t('APP_PREDESIGN') };
}

function documentAssumptions(t) {
  return { title: t('ui.doc.assumptions'), items: Array.from({ length: ASSUMPTIONS }, (_, i) => t(`ui.doc.assume.${i + 1}`)) };
}

// ---------- the inputs (7 point 2) ----------

const table = (title, head, numeric, rows, extra = {}) => ({ kind: 'table', title, head: head.map(withIndices), numeric, rows, ...extra });
const keyValues = (title, rows) => ({ kind: 'kv', title, rows });

/** The partial factors of the model with the defaults, in the order of the input area, with their symbols. */
export const FACTOR_SYMBOLS = [['phi', 'γ_φ'], ['c', 'γ_c'], ['G', 'γ_G'], ['water', 'γ_W'], ['R', 'γ_R'], ['bolt', 'γ_M']];

/** The factors as the calculation takes them (the model's value, else the default). */
export function factorValues(model) {
  const given = isObject(model.partialFactors) ? model.partialFactors : {};
  return Object.fromEntries(FACTOR_SYMBOLS.map(([key]) => [key, isNum(given[key]) ? given[key] : DEFAULTS.partialFactors[key]]));
}

function documentInputs({ model, calc, t }) {
  const result = resultOf(calc);
  const blocks = [];
  const axis = isObject(model.axis) ? model.axis : {};
  blocks.push(keyValues(t('ui.section.axis'), [[t('ui.f.trend'), `${formatNumber(axis.trend)} °`], [t('ui.f.plunge'), `${formatNumber(axis.plunge)} °`], [t('ui.res.head.axis'), formatAxis(axis)]]));

  const corners = Array.isArray(model.section) ? model.section : [];
  const sectionRows = corners.map((c, i) => [String(i + 1), formatNumber(c[0]), formatNumber(c[1]), c[2] === undefined || c[2] === null ? '0.0' : formatArc(c[2])]);
  blocks.push(table(t('ui.section.section'), ['#', 'X [m]', 'Y [m]', `${t('ui.f.arc')} [°]`], [true, true, true, true], sectionRows, {
    facts: result ? [[t('ui.doc.area'), `${formatArea(result.section.area)} m²`], ['D', `${formatCoordinate(result.section.diameter)} m`], [t('ui.doc.centroid'), `${formatCoordinate(result.section.centroid[0])}, ${formatCoordinate(result.section.centroid[1])}`]] : [],
  }));

  const joints = Array.isArray(model.joints) ? model.joints : [];
  blocks.push(table(t('ui.section.joints'), [t('ui.f.id'), `${t('ui.f.dip')} [°]`, `${t('ui.f.dipDirection')} [°]`, `${t('ui.f.friction')} [°]`, `${t('ui.f.cohesion')} [kPa]`, `${t('ui.f.waterPressure')} [kPa]`], [false, true, true, true, true, true],
    [0, 1, 2].map((i) => {
      const j = isObject(joints[i]) ? joints[i] : {};
      return [jointId(model, i), formatNumber(j.dip), formatNumber(j.dipDirection), formatNumber(j.friction), formatNumber(j.cohesion ?? DEFAULTS.cohesion), formatNumber(j.waterPressure ?? DEFAULTS.waterPressure)];
    })));

  const rock = isObject(model.rock) ? model.rock : {};
  const seismic = isObject(model.seismic) ? model.seismic : null;
  const pressure = isObject(model.supports) && isObject(model.supports.pressure) ? model.supports.pressure : null;
  const off = t('ui.doc.off');
  blocks.push(keyValues(t('ui.doc.loads'), [
    [t('ui.f.unitWeight'), `${formatNumber(rock.unitWeight)} kN/m³`],
    [t('ui.doc.water'), t('ui.doc.waterNote')],
    [t('ui.section.seismic'), seismic ? `k = ${formatK(seismic.k)}, ${t('ui.f.trend')} ${formatNumber(seismic.trend)} °, ${t('ui.f.plunge')} ${formatNumber(seismic.plunge)} °` : off],
    [t('ui.section.pressure'), pressure ? `p = ${formatNumber(pressure.p)} kPa, ${t(pressure.mode === 'active' ? 'ui.f.active' : 'ui.f.passive')}` : off],
  ]));

  const bolts = isObject(model.supports) && Array.isArray(model.supports.bolts) ? model.supports.bolts : [];
  if (bolts.length) {
    blocks.push(table(t('ui.section.bolts'), [t('ui.f.id'), 'X [m]', 'Y [m]', t('ui.f.direction'), t('ui.f.length'), t('ui.f.capacity')], [false, true, true, false, true, true],
      bolts.map((b, i) => [
        isObject(b) && typeof b.id === 'string' ? b.id : `#${i + 1}`,
        formatNumber(b.collar && b.collar[0]), formatNumber(b.collar && b.collar[1]),
        Array.isArray(b.direction) ? `[${formatNumber(b.direction[0])}, ${formatNumber(b.direction[1])}]` : t('ui.f.directionNormal'),
        `${formatNumber(b.length)} m`, `${formatNumber(b.capacity)} kN`,
      ]), { facts: [[t('ui.f.efficiency'), t(model.supports.boltEfficiency === 'none' ? 'ui.f.none' : 'ui.f.cosine')]] }));
  } else blocks.push(keyValues(t('ui.section.bolts'), [[t('ui.section.bolts'), off]]));

  const analysis = isObject(model.analysis) ? model.analysis : {};
  const sia = analysis.mode === 'sia';
  blocks.push(keyValues(t('ui.section.analysis'), [
    [t('ui.res.head.mode'), t(sia ? 'ui.f.sia' : 'ui.f.characteristic')],
    [t('ui.f.arcMaxAngle'), `${formatNumber(analysis.arcMaxAngle ?? DEFAULTS.arcMaxAngle)} °`],
    [t('ui.f.minVolume'), `${formatNumber(analysis.minVolume ?? DEFAULTS.minVolume)} m³`],
  ]));
  if (sia) {
    const f = factorValues(model);
    blocks.push(table(t('ui.section.partialFactors'), FACTOR_SYMBOLS.map(([, s]) => s), FACTOR_SYMBOLS.map(() => true), [FACTOR_SYMBOLS.map(([key]) => formatFactor(f[key]))]));
  }
  return { title: t('ui.doc.inputs'), blocks };
}

// ---------- the tables (7 point 4) ----------

function documentTables({ model, calc, lang, t }) {
  const head = overviewHead(model, calc);
  const sia = head.mode === 'sia';
  const rows = pyramidRows(model, calc, { lang });
  const cols = [t('ui.res.col.code'), t('ui.res.col.zone'), t('ui.res.col.volume'), t('ui.res.col.weight'), t('ui.res.col.motion'), t(sia ? 'ui.res.col.mu' : 'ui.res.col.fs'), t('ui.res.col.bolts')];
  const numeric = [false, false, true, true, false, true, false];
  if (sia) { cols.push(t('ui.res.col.preq')); numeric.push(true); }
  const body = [];
  const states = [];
  for (const r of rows) {
    if (r.kind !== 'wedge') continue; // pyramids without a wedge are not listed (the head counts them)
    const verdict = (s) => (s.kind === 'sia' ? ` ${t(s.ok ? 'ui.fulfilled' : 'ui.notFulfilled')}` : '');
    const safety = r.safety.stable ? '–' : r.safety.infinite ? `∞${verdict(r.safety)}` : `${formatFactor(r.safety.value)}${verdict(r.safety)}`;
    const row = [r.code, r.zone, formatVolume(r.volume), formatForce(r.weight), r.motion, safety, r.bolts.join(', ')];
    if (sia) row.push(r.requiredPressure ? (r.requiredPressure.state === 'value' ? formatPressure(r.requiredPressure.p) : t(`ui.res.preq.${r.requiredPressure.state}`)) : '–');
    if (r.belowMinimum) { row[1] = `${r.zone} · ${t('ui.res.belowMin')}`; row[4] = '–'; row[5] = '–'; row[6] = ''; if (sia) row[7] = '–'; }
    body.push(row);
    states.push(r.belowMinimum ? 'below' : 'normal');
  }
  const overview = { title: t('ui.doc.overview'), head: cols.map(withIndices), numeric, rows: body, states };
  const bolts = boltRows(model, calc);
  const boltTable = bolts.length
    ? table(t('ui.res.g.bolts'), [t('ui.res.boltId'), t('ui.res.bt.length'), t('ui.res.bt.capacity'), t('ui.res.bt.wedges')], [false, true, true, false],
      bolts.map((b) => [b.id, formatCoordinate(b.length), formatForce(b.capacity), b.wedges.length ? b.wedges.map((w) => `${w.code} (${formatForce(w.force)} kN)`).join(', ') : t('ui.res.bt.none')]))
    : null;
  return { overview, bolts: boltTable };
}

// ---------- the sections of the wedges (7 point 5, 14 points 7 and 8) ----------

/** tan φ and the cohesion of the contact planes with their areas: [{ id, c, A, tanPhi, NA, NS }]. */
function contactTerms(model, p, st) {
  return st.contactPlanes.map((n) => {
    const j = isObject(model.joints) || Array.isArray(model.joints) ? model.joints[n - 1] : {};
    return {
      id: jointId(model, n - 1),
      c: isNum(j.cohesion) ? j.cohesion : DEFAULTS.cohesion,
      A: p.jointAreas[n - 1],
      tanPhi: Math.tan(j.friction * DEG),
      NA: st.normalForcesActive[n - 1],
      NS: st.normalForcesSupported[n - 1],
    };
  });
}

/** Lines of the mode characteristic (SPEC_ETAPPE1B 7.3): D_s, F_Fallen, R, F_ohne, F_mit, FS with their numbers. */
function characteristicLines(model, p, st, t) {
  const A = st.active;
  const P = st.passive;
  const nA = norm(A);
  const falling = st.mode === 'falling' || st.mode === 'lifting';
  const s0 = [A[0] / nA, A[1] / nA, A[2] / nA];
  const s = st.direction;
  const Ps0 = dot(P, s0);
  const lines = [];
  const kN = 'kN';
  const D = falling ? nA : dot(A, s);
  lines.push(line({
    label: t('ui.doc.f.drive'), symbol: falling ? sym('D', '0') : sym('D', 's'), symbolic: falling ? mrow(mo('|'), mi('A'), mo('|')) : mrow(mi('A'), dotOp, mi('s')),
    result: D, digits: 1, unitName: kN, recompute: () => (falling ? norm(A) : dot(A, s)),
  }));
  lines.push(line({
    label: t('ui.doc.f.falling'), symbol: sym('F', t('ui.doc.sub.falling')), symbolic: mfrac(mrow(mo('−'), mi('P'), dotOp, sym('s', '0')), mrow(mo('|'), mi('A'), mo('|'))),
    numbers: mfrac(mrow(mo('−'), paren(num(Ps0, 1))), num(nA, 1)), result: -Ps0 / nA, digits: 3, recompute: () => -dot(P, s0) / norm(A),
  }));
  const terms = falling ? [] : contactTerms(model, p, st);
  const Rohne = terms.reduce((sum, c) => sum + c.c * c.A + Math.max(0, c.NA) * c.tanPhi, 0);
  const Rmit = terms.reduce((sum, c) => sum + c.c * c.A + Math.max(0, c.NS) * c.tanPhi, 0);
  const Rsymbolic = (second) => mrow(mi('Σ'), paren(mi('c'), dotOp, mi('A'), mo('+'), mi('max'), paren(mn('0'), mo(','), second), dotOp, mi('tan φ')));
  const Rnumbers = (pick) => mrow(...terms.flatMap((c, i) => [i ? mo('+') : null, paren(num(c.c, 1), dotOp, num(c.A, 2), mo('+'), num(Math.max(0, pick(c)), 1), dotOp, num(c.tanPhi, 3))].filter(Boolean)));
  if (!falling) {
    lines.push(line({
      label: t('ui.doc.f.rUnsupported'), symbol: sym('R', t('ui.doc.sub.unsupported')), symbolic: Rsymbolic(sym('N', 'A')), numbers: Rnumbers((c) => c.NA),
      result: Rohne, digits: 1, unitName: kN, recompute: () => terms.reduce((sum, c) => sum + c.c * c.A + Math.max(0, c.NA) * c.tanPhi, 0),
    }));
    lines.push(line({
      label: t('ui.doc.f.rSupported'), symbol: sym('R', t('ui.doc.sub.supported')), symbolic: Rsymbolic(mrow(sym('N', 'A'), mo('+'), sym('N', 'P'))), numbers: Rnumbers((c) => c.NS),
      result: Rmit, digits: 1, unitName: kN, recompute: () => terms.reduce((sum, c) => sum + c.c * c.A + Math.max(0, c.NS) * c.tanPhi, 0),
    }));
  }
  const Fohne = falling ? 0 : Rohne / D;
  const Fmit = falling ? -Ps0 / nA : (Rmit - dot(P, s)) / D;
  lines.push(line({
    label: t('ui.doc.f.unsupported'), symbol: sym('F', t('ui.doc.sub.unsupported')), symbolic: falling ? null : mfrac(sym('R', t('ui.doc.sub.unsupported')), sym('D', 's')),
    numbers: falling ? null : mfrac(num(Rohne, 1), num(D, 1)), result: Fohne, digits: 3, recompute: () => (falling ? 0 : terms.reduce((sum, c) => sum + c.c * c.A + Math.max(0, c.NA) * c.tanPhi, 0) / dot(A, s)),
  }));
  lines.push(line({
    label: t('ui.doc.f.supported'), symbol: sym('F', t('ui.doc.sub.supported')),
    symbolic: falling ? sym('F', t('ui.doc.sub.falling')) : mfrac(mrow(sym('R', t('ui.doc.sub.supported')), mo('−'), mi('P'), dotOp, mi('s')), sym('D', 's')),
    numbers: falling ? null : mfrac(mrow(num(Rmit, 1), mo('−'), paren(num(dot(P, s), 1))), num(D, 1)), result: Fmit, digits: 3,
    recompute: () => (falling ? -dot(P, s0) / norm(A) : (terms.reduce((sum, c) => sum + c.c * c.A + Math.max(0, c.NS) * c.tanPhi, 0) - dot(P, s)) / dot(A, s)),
  }));
  const FS = Math.max(-Ps0 / nA, Fohne, Fmit);
  lines.push(line({
    label: t('ui.doc.f.fs'), symbol: mi('FS'), symbolic: mrow(mi('max'), paren(sym('F', t('ui.doc.sub.falling')), mo(','), sym('F', t('ui.doc.sub.unsupported')), mo(','), sym('F', t('ui.doc.sub.supported')))),
    numbers: mrow(mi('max'), paren(num(-Ps0 / nA, 3), mo(','), num(Fohne, 3), mo(','), num(Fmit, 3))), result: FS, digits: 3,
    recompute: () => Math.max(-dot(P, s0) / norm(A), Fohne, Fmit),
  }));
  return lines;
}

/** Lines of the mode sia (SPEC_ETAPPE1B 9.2): per case E_d, R_d, ΔR_d and mu = E_d / (R_d / gamma_R + ΔR_d). */
function siaLines(st, gammaR, t) {
  const out = [];
  for (const c of st.sia.cases) {
    const caseName = t(`ui.res.case.${c.name}`);
    const governing = c.name === st.sia.governing;
    const denominator = c.Rd / gammaR + c.dRd;
    const mu = denominator > 0 ? c.Ed / denominator : Infinity;
    out.push({
      caseName,
      governing,
      title: governing ? `${caseName} (${t('ui.res.governing')})` : caseName, // as in the view (ui/result.js); no sign that could mean "fulfilled" (SPEC_ETAPPE2C 15 point 2)
      e: line({ symbol: sym('E', 'd'), result: c.Ed, digits: 1, unitName: 'kN' }),
      r: line({ symbol: sym('R', 'd'), result: c.Rd, digits: 1, unitName: 'kN' }),
      dr: line({ symbol: mrow(mi('Δ'), sym('R', 'd')), result: c.dRd, digits: 1, unitName: 'kN' }),
      mu: line({
        symbol: mi('μ'), symbolic: mfrac(sym('E', 'd'), mrow(mfrac(sym('R', 'd'), sym('γ', 'R')), mo('+'), mi('Δ'), sym('R', 'd'))),
        numbers: mfrac(num(c.Ed, 1), mrow(mfrac(num(c.Rd, 1), num(gammaR, 3)), mo('+'), paren(num(c.dRd, 1)))),
        result: mu, digits: 3, recompute: () => { const d = c.Rd / gammaR + c.dRd; return d > 0 ? c.Ed / d : Infinity; },
      }),
    });
  }
  return out;
}

function documentWedges({ model, calc, lang, t }) {
  const result = resultOf(calc);
  const sia = isObject(model.analysis) && model.analysis.mode === 'sia';
  const gammaR = factorValues(model).R;
  const out = [];
  for (const p of result.pyramids) {
    if (p.status !== 'wedge' || p.belowMinimum || p.statics.mode === 'stable') continue; // only the wedges in motion (14 point 9: small ones only in the table)
    const st = p.statics;
    const d = wedgeDetail(model, calc, p.code);
    const section = {
      code: p.code,
      title: t('ui.doc.wedge', { code: p.code, zone: zoneText(lang, p.zone) }),
      geometry: [
        [t('ui.res.volume'), `${formatVolume(p.volume)} m³`],
        [t('ui.res.weight'), `${formatForce(p.weight)} kN`],
        ...d.geometry.jointAreas.map((a, i) => [t('ui.res.jointArea', { n: i + 1, id: a.id }), `${formatArea(a.value)} m²`]),
        [t('ui.res.excavationArea'), `${formatArea(p.excavationArea)} m²`],
      ],
      movement: [[t('ui.res.col.motion'), motionText(lang, model, st)], [t('ui.res.movement'), d.forces.movement]],
      forces: [
        [t('ui.res.active'), `${formatForce(d.forces.active.magnitude)} kN, ${d.forces.active.direction}`],
        [t('ui.res.passive'), `${formatForce(d.forces.passive.magnitude)} kN, ${d.forces.passive.direction}`],
        ...d.forces.normalActive.map((n) => [t('ui.res.normalActive', { id: n.id }), `${formatForce(n.value)} kN`]),
        ...d.forces.normalSupported.map((n) => [t('ui.res.normalSupported', { id: n.id }), `${formatForce(n.value)} kN`]),
      ],
      formulas: { kind: sia ? 'sia' : 'characteristic', lines: [], cases: [] },
      bolts: d.bolts.filter((b) => b.effective && b.force > 0).map((b) => `${b.id}: η = ${formatEta(b.eta)}, ${formatForce(b.force)} kN`),
      notes: [],
      verdict: null,
      requiredPressure: null,
    };
    if (!sia) {
      section.formulas.lines = characteristicLines(model, p, st, t);
    } else {
      section.formulas.cases = siaLines(st, gammaR, t);
      section.verdict = { governing: t(`ui.res.case.${st.sia.governing}`), mu: st.sia.utilisation === null ? '∞' : formatFactor(st.sia.utilisation), ok: st.sia.ok, text: t(st.sia.ok ? 'ui.fulfilled' : 'ui.notFulfilled') };
      const rp = pressureOf(st.requiredPressure);
      if (rp) {
        section.requiredPressure = line({
          label: t('ui.res.preq'), symbol: sym('p', t('ui.doc.sub.req')), result: rp.state === 'value' ? rp.p : NaN, digits: 2, unitName: 'kPa',
          recompute: () => (rp.state === 'value' ? rp.p : NaN),
        });
        section.requiredPressureText = rp.state === 'value' ? `${formatPressure(rp.p)} kPa` : t(`ui.res.preq.${rp.state}`);
      }
      // the notes of SPEC_ETAPPE1B 9.2 (once per document in the result; here with the wedge they concern)
      for (const code of calc.notes ?? []) if (code === 'N_SIA_PRESSURE_DESIGN' || code === 'N_SIA_BOLT_GZ2') section.notes.push({ code, text: t(code) });
      if (section.bolts.length) section.notes.push({ code: null, text: withIndices(t('ui.doc.siaBoltNote')) }); // 14 point 8
    }
    out.push(section);
  }
  return out;
}

// ---------- the whole document ----------

/**
 * The data of the result document.
 *   model, calc   the model and the calculation of the page (a valid result is needed)
 *   now           Date of the moment of the document
 *   lang          'de' | 'en'
 * Returns { head, assumptions, inputs, figures: [{ key, caption }], tables: { overview, bolts }, wedges: [...], footer: { app, note } }, or null without a result.
 */
export function buildResultDocument({ model, calc, now = new Date(), lang = 'en' }) {
  if (!resultOf(calc) || !isObject(model)) return null;
  const t = (key, params) => translate(lang, key, params);
  return {
    head: documentHead({ model, calc, now, t }),
    assumptions: documentAssumptions(t),
    inputs: documentInputs({ model, calc, t }),
    figures: [{ key: '2d', caption: t('ui.doc.fig.2d') }, { key: '3d', caption: t('ui.doc.fig.3d') }, { key: 'net', caption: t('ui.doc.fig.net') }],
    figuresTitle: t('ui.doc.figures'),
    tables: documentTables({ model, calc, lang, t }),
    wedgesTitle: t('ui.doc.wedges'),
    wedges: documentWedges({ model, calc, lang, t }),
    footer: { app: 'RockWedge', note: t('APP_PREDESIGN') },
    texts: { formulas: t('ui.doc.formulas'), geometry: t('ui.doc.geometry'), movement: t('ui.doc.movement'), forces: t('ui.doc.forces'), bolts: t('ui.doc.boltsActing'), page: t('ui.doc.page') },
  };
}
