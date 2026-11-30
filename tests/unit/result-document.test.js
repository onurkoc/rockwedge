// U24: data of the result document (SPEC_ETAPPE2C 7, 14 points 4 to 10) for H8, S1, V3: the same values as the result of the core; every formula gives its
// result from its numbers to the shown rounding.

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildResultDocument, formatDateTime, factorValues, FACTOR_SYMBOLS, withIndices } from '../../app/lib/result-document.js';
import { calculate } from '../../app/lib/calc.js';
import { translate } from '../../app/lib/i18n.js';
import { pageGraphic, PAGE_WIDTH_PX, FONT_PX, mmToPx, ptToPx, NET_WIDTH_PX, MAX_HEIGHT_MM } from '../../app/lib/page-graphic.js';
import { loadBenchmark } from './helpers.js';

const NOW = new Date(2026, 10, 20, 14, 32);
const modelOf = (name, over = {}) => {
  const m = loadBenchmark(name);
  delete m.expected;
  return { ...m, ...over };
};
const docOf = (name, lang = 'de', over = {}) => {
  const model = modelOf(name, over);
  const calc = calculate(model);
  return { model, calc, doc: buildResultDocument({ model, calc, now: NOW, lang }), result: calc.result };
};
const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b} (tol ${tol})`);

// ---- a small evaluator for the formula nodes with the numbers (mn, mo, mfrac, mrow, max) ----

function tokens(node, out = []) {
  switch (node.tag) {
    case 'mn': out.push({ n: Number(node.text === '∞' ? Infinity : node.text) }); break;
    case 'mo': out.push({ op: node.text }); break;
    case 'mi': if (node.text === 'max') out.push({ op: 'max' }); break;
    case 'mtext': break;
    case 'mfrac': out.push({ op: '(' }); tokens(node.children[0], out); out.push({ op: ')' }, { op: '/' }, { op: '(' }); tokens(node.children[1], out); out.push({ op: ')' }); break;
    default: for (const c of node.children) tokens(c, out);
  }
  return out;
}

function evaluate(node) {
  const tk = tokens(node);
  let i = 0;
  const peek = () => tk[i];
  const expr = () => {
    let v = term();
    while (peek() && (peek().op === '+' || peek().op === '−')) v = tk[i++].op === '+' ? v + term() : v - term();
    return v;
  };
  const term = () => {
    let v = factor();
    while (peek() && (peek().op === '·' || peek().op === '/')) v = tk[i++].op === '·' ? v * factor() : v / factor();
    return v;
  };
  const factor = () => {
    const x = tk[i++];
    if (x.n !== undefined) return x.n;
    if (x.op === '−') return -factor();
    if (x.op === '(') { const v = expr(); i++; return v; }
    if (x.op === 'max') {
      i++; // (
      const values = [expr()];
      while (tk[i].op === ',') { i++; values.push(expr()); }
      i++; // )
      return Math.max(...values);
    }
    throw new Error(`unexpected ${JSON.stringify(x)}`);
  };
  const v = expr();
  assert.equal(i, tk.length, 'all tokens used');
  return v;
}

/** The result of a line from its operands and from the numbers that are printed in it. */
function checkLine(l, label) {
  // 1. recompute() from the unrounded operands gives the shown result
  const again = l.recompute();
  if (Number.isNaN(l.result)) return;
  const shownAgain = again === Infinity ? '∞' : again.toFixed(l.digits);
  assert.equal(shownAgain, l.shown, `${label}: ${l.shown}`);
  // 2. the printed numbers give the result up to the rounding of the numbers
  const parts = l.math.children;
  const eqs = parts.map((p, i) => (p.tag === 'mo' && p.text === '=' ? i : -1)).filter((i) => i >= 0);
  if (eqs.length >= 3) {
    const numbersNode = parts[eqs[eqs.length - 1] - 1];
    const v = evaluate(numbersNode);
    // mu is infinite when the denominator R_d / gamma_R + dR_d is not positive (SPEC_ETAPPE1B 9.2): the numbers then show a denominator <= 0
    if (l.shown === '∞') assert.ok(v <= 0 || v === Infinity, `${label}: the numbers give ${v}, the line says infinity`); // E_d > 0 over a denominator <= 0
    else assert.ok(Math.abs(v - Number(l.shown)) <= 0.03 * Math.abs(Number(l.shown)) + 0.01, `${label}: numbers give ${v}, line says ${l.shown}`);
  }
  // 3. the line ends with its shown result
  const mnLast = [...parts].reverse().find((p) => p.tag === 'mn');
  assert.equal(mnLast.text, l.shown, label);
}

const byLabel = (lines, label) => lines.find((l) => l.label === label);

test('U24 S1: the wedge shows FS falling / without / with = 0.776 / 0.700 / 0.933 (Theory Manual UnWedge) with the formulas', () => {
  const { doc, result } = docOf('S1');
  assert.equal(doc.wedges.length, 1);
  const w = doc.wedges[0];
  const st = result.pyramids.find((p) => p.code === w.code).statics;
  const get = (key) => byLabel(w.formulas.lines, translate('de', key));
  assert.equal(get('ui.doc.f.falling').shown, '0.776');
  assert.equal(get('ui.doc.f.unsupported').shown, '0.700');
  assert.equal(get('ui.doc.f.supported').shown, '0.933');
  assert.equal(get('ui.doc.f.fs').shown, '0.933');
  close(get('ui.doc.f.falling').result, st.FSfalling);
  close(get('ui.doc.f.unsupported').result, st.FSunsupported);
  close(get('ui.doc.f.supported').result, st.FSsupported);
  close(get('ui.doc.f.fs').result, st.FS);
  for (const l of w.formulas.lines) checkLine(l, `S1 ${l.label}`);
  assert.equal(w.formulas.kind, 'characteristic');
  assert.deepEqual(w.notes, []); // the notes N_SIA_ only in mode sia
});

test('U24 V3 (characteristic): the wedges in motion have lines that give the FS of the result; small wedges only in the table', () => {
  const { doc, result } = docOf('V3');
  const moving = result.pyramids.filter((p) => p.status === 'wedge' && !p.belowMinimum && p.statics.mode !== 'stable').map((p) => p.code);
  assert.deepEqual(doc.wedges.map((w) => w.code), moving);
  assert.ok(moving.length >= 3);
  for (const w of doc.wedges) {
    const st = result.pyramids.find((p) => p.code === w.code).statics;
    const lines = w.formulas.lines;
    close(byLabel(lines, translate('de', 'ui.doc.f.fs')).result, st.FS);
    close(byLabel(lines, translate('de', 'ui.doc.f.falling')).result, st.FSfalling);
    close(byLabel(lines, translate('de', 'ui.doc.f.unsupported')).result, st.FSunsupported);
    close(byLabel(lines, translate('de', 'ui.doc.f.supported')).result, st.FSsupported);
    for (const l of lines) checkLine(l, `V3 ${w.code} ${l.label}`);
    // the forces and the geometry of the section are the values of the result
    const p = result.pyramids.find((q) => q.code === w.code);
    assert.equal(w.geometry[0][1], `${p.volume.toFixed(3)} m³`);
    assert.equal(w.geometry[1][1], `${p.weight.toFixed(1)} kN`);
  }
  // the wedge below the minimum volume: a grey row "< min" in the table, no section
  const small = result.pyramids.find((p) => p.status === 'wedge' && p.belowMinimum);
  assert.ok(small);
  assert.ok(!doc.wedges.some((w) => w.code === small.code));
  const row = doc.tables.overview.rows.find((r) => r[0] === small.code);
  assert.ok(row && row[1].includes('< min'));
  assert.equal(doc.tables.overview.states[doc.tables.overview.rows.indexOf(row)], 'below');
  // pyramids without a wedge are not listed; the table has no column p_erf in mode characteristic
  assert.equal(doc.tables.overview.rows.length, result.summary.wedges);
  assert.equal(doc.tables.overview.head.length, 7);
});

test('U24 H8 (sia): per case E_d, R_d, dR_d and mu = E_d / (R_d / gamma_R + dR_d) as in the result; governing case; p_erf; the notes of 9.2 and 14 point 8', () => {
  const { doc, result, model } = docOf('H8');
  assert.equal(doc.wedges.length, 1);
  const w = doc.wedges[0];
  const st = result.pyramids.find((p) => p.code === w.code).statics;
  assert.equal(w.formulas.kind, 'sia');
  assert.equal(w.formulas.cases.length, st.sia.cases.length);
  const gammaR = factorValues(model).R;
  assert.equal(gammaR, 1.1);
  st.sia.cases.forEach((c, i) => {
    const f = w.formulas.cases[i];
    close(f.e.result, c.Ed); close(f.r.result, c.Rd); close(f.dr.result, c.dRd);
    if (c.utilisation === null) assert.equal(f.mu.result, Infinity);
    else close(f.mu.result, c.utilisation);
    assert.equal(f.governing, c.name === st.sia.governing);
    for (const l of [f.e, f.r, f.dr, f.mu]) checkLine(l, `H8 ${c.name}`);
  });
  assert.equal(w.verdict.ok, st.sia.ok);
  assert.equal(w.verdict.mu, st.sia.utilisation.toFixed(3));
  assert.equal(w.verdict.governing, translate('de', `ui.res.case.${st.sia.governing}`));
  // p_erf
  close(w.requiredPressure.result, st.requiredPressure.p);
  assert.equal(w.requiredPressureText, `${st.requiredPressure.p.toFixed(2)} kPa`);
  // the head: mode, the pressure of the summary
  assert.equal(doc.head.entries.find((e) => e.label === translate('de', 'ui.res.head.mode')).value, 'SIA');
  assert.equal(doc.head.entries.find((e) => e.label === translate('de', 'ui.res.preq')).value, `${result.summary.requiredPressure.p.toFixed(2)} kPa (Keil ${result.summary.requiredPressure.code})`);
  // the table has the column p_erf
  assert.equal(doc.tables.overview.head.length, 8);
  assert.equal(doc.tables.overview.rows.find((r) => r[0] === '011')[7], st.requiredPressure.p.toFixed(2));
  // the notes: the bolt note of 9.2 and, with an effective bolt, the sentence about the normal force (14 point 8)
  assert.ok(w.bolts.length > 0);
  assert.ok(w.notes.some((n) => n.code === 'N_SIA_BOLT_GZ2'));
  assert.ok(w.notes.some((n) => n.code === null && JSON.stringify(n.text) === JSON.stringify(withIndices(translate('de', 'ui.doc.siaBoltNote')))));
  // the partial factors of the inputs
  const block = doc.inputs.blocks.find((b) => b.kind === 'table' && JSON.stringify(b.head[0]) === JSON.stringify(withIndices('γ_φ'))); // indices as subscripts (15 point 4)
  assert.deepEqual(block.head, FACTOR_SYMBOLS.map(([, s]) => withIndices(s)));
  assert.deepEqual(block.rows[0], ['1.200', '1.500', '1.000', '1.000', '1.100', '1.350']);
});

test('U24 H8 without an effective bolt: no sentence about the normal force of the bolts; with a pressure: the note N_SIA_PRESSURE_DESIGN', () => {
  const m = modelOf('H8');
  m.supports = { ...m.supports, bolts: [] };
  const calc = calculate(m);
  const doc = buildResultDocument({ model: m, calc, now: NOW, lang: 'de' });
  assert.ok(doc.wedges[0].notes.every((n) => n.code !== null));
  const withPressure = { ...modelOf('H8'), supports: { ...modelOf('H8').supports, pressure: { p: 20, mode: 'passive' } } };
  const doc2 = buildResultDocument({ model: withPressure, calc: calculate(withPressure), now: NOW, lang: 'de' });
  assert.ok(doc2.wedges[0].notes.some((n) => n.code === 'N_SIA_PRESSURE_DESIGN'));
});

test('U24 all benchmarks: every formula line of every wedge in motion gives its result (mode sia and characteristic)', () => {
  for (const name of ['G1', 'G2', 'H1', 'H3', 'H5', 'H6', 'H7', 'L1', 'S1', 'V1', 'V4', 'V6', 'W1', 'A1', 'A2', 'P1', 'P2', 'P3']) {
    for (const mode of ['characteristic', 'sia']) {
      const m = modelOf(name);
      m.analysis = { ...(m.analysis ?? {}), mode };
      const calc = calculate(m);
      if (!calc.result) continue;
      const doc = buildResultDocument({ model: m, calc, now: NOW, lang: 'en' });
      for (const w of doc.wedges) {
        const st = calc.result.pyramids.find((p) => p.code === w.code).statics;
        if (mode === 'characteristic') {
          for (const l of w.formulas.lines) checkLine(l, `${name} ${w.code} ${l.label}`);
          close(w.formulas.lines.at(-1).result, st.FS);
        } else {
          w.formulas.cases.forEach((f, i) => {
            for (const l of [f.e, f.r, f.dr, f.mu]) checkLine(l, `${name} ${w.code} ${f.caseName}`);
            const u = st.sia.cases[i].utilisation;
            if (u === null) assert.equal(f.mu.result, Infinity); else close(f.mu.result, u);
          });
        }
      }
    }
  }
});

test('U24 head, assumptions, inputs, figures, footer', () => {
  const { doc, model } = docOf('V3');
  assert.equal(doc.head.title, model.meta.name);
  assert.equal(doc.head.entries[0].value, '2026-11-20 14:32');
  assert.equal(formatDateTime(NOW), '2026-11-20 14:32');
  assert.equal(formatDateTime(new Date('x')), '');
  assert.equal(doc.head.note, translate('de', 'APP_PREDESIGN'));
  assert.equal(doc.assumptions.items.length, 6);
  assert.ok(doc.assumptions.items.every((s) => s.length > 20));
  // the inputs: axis, section, joints, loads, bolts, analysis (no partial factors in mode characteristic)
  const titles = doc.inputs.blocks.map((b) => b.title);
  assert.deepEqual(titles, ['Achse', 'Querschnitt', 'Trennflächen', 'Lasten', 'Anker', 'Analyse']);
  const section = doc.inputs.blocks[1];
  assert.deepEqual(section.rows, [['1', '-5', '0', '0.0'], ['2', '5', '0', '0.0'], ['3', '5', '4', '180.0'], ['4', '-5', '4', '0.0']]);
  assert.ok(section.facts.some(([, v]) => /m²/.test(v)));
  const joints = doc.inputs.blocks[2];
  assert.deepEqual(joints.rows[0], ['J1', '65', '30', '35', '20', '30']);
  const loads = doc.inputs.blocks[3].rows;
  assert.equal(loads[0][1], '26 kN/m³');
  assert.ok(loads[2][1].startsWith('k = 0.10')); // earthquake of V3
  assert.deepEqual(doc.figures.map((f) => f.key), ['2d', '3d', 'net']);
  assert.equal(doc.footer.app, 'RockWedge');
  assert.equal(doc.footer.note, doc.head.note);
  // sia: the partial factors are an input block
  assert.ok(docOf('H8').doc.inputs.blocks.some((b) => b.title === 'Teilsicherheiten'));
});

test('U24 languages: German and English, all texts there, numbers the same', () => {
  const de = docOf('H8', 'de').doc;
  const en = docOf('H8', 'en').doc;
  assert.notEqual(de.assumptions.items[0], en.assumptions.items[0]);
  assert.equal(en.head.entries[1].value, 'SIA');
  assert.equal(de.wedges[0].formulas.cases[0].mu.shown, en.wedges[0].formulas.cases[0].mu.shown);
  const json = JSON.stringify(en);
  assert.ok(!/ui\.(doc|res|f|section)\./.test(json), 'a text key shows instead of the text');
  assert.ok(!/ui\.(doc|res|f|section)\./.test(JSON.stringify(de)));
});

test('U24 no result: no document; the model is not changed', () => {
  assert.equal(buildResultDocument({ model: { x: 1 }, calc: { result: null }, lang: 'en' }), null);
  assert.equal(buildResultDocument({ model: null, calc: null }), null);
  const m = modelOf('H8');
  const before = JSON.stringify(m);
  buildResultDocument({ model: m, calc: calculate(m), now: NOW, lang: 'de' });
  assert.equal(JSON.stringify(m), before);
});

test('page graphic (SPEC_ETAPPE2C 14 point 6): 180 mm wide, 8 pt text, section as on the screen, cut at the top and bottom when higher than half a page', () => {
  assert.equal(PAGE_WIDTH_PX, 680);
  close(FONT_PX, ptToPx(8));
  close(FONT_PX, 10.6667, 1e-3);
  assert.equal(NET_WIDTH_PX, 340);
  const view = { scale: 20, x0: -10, y0: 8 };
  const size = { width: 900, height: 500 };
  const g = pageGraphic({ view, size });
  assert.equal(g.width, 680);
  close(g.height, 500 * (680 / 900));
  assert.equal(g.cropped, false);
  close(g.view.scale, 20 * (680 / 900));
  assert.equal(g.view.x0, -10);
  assert.equal(g.view.y0, 8);
  // a tall screen: the middle stays, the scale is not changed
  const tall = pageGraphic({ view, size: { width: 400, height: 900 } });
  assert.equal(tall.cropped, true);
  close(tall.height, mmToPx(MAX_HEIGHT_MM));
  const full = 900 * (680 / 400);
  close(tall.view.scale, 20 * (680 / 400));
  close(tall.view.y0, 8 - ((full - tall.height) / 2) / tall.view.scale);
  // the world point in the middle of the screen is in the middle of the cut
  const midWorld = 8 - 450 / 20;
  const midCut = tall.view.y0 - (tall.height / 2) / tall.view.scale;
  close(midCut, midWorld, 1e-9);
  assert.equal(pageGraphic({ view: null, size }), null);
  assert.equal(pageGraphic({ view, size: { width: 0, height: 5 } }), null);
});
