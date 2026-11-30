// U25: the visible text of the result document for H8, S1, V3 (German and English): no sign that could mean "fulfilled" (SPEC_ETAPPE2C 15 point 2) and the
// governing case marked once per wedge with ui.res.governing.

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildResultDocument } from '../../app/lib/result-document.js';
import { calculate } from '../../app/lib/calc.js';
import { translate } from '../../app/lib/i18n.js';
import { loadBenchmark } from './helpers.js';

const NOW = new Date(2026, 10, 25, 9, 0);

/** Every string of the data of the document (text of tokens and cells too), with its path. */
function strings(value, path = 'doc', out = []) {
  if (typeof value === 'string') out.push({ path, text: value });
  else if (Array.isArray(value)) value.forEach((v, i) => strings(v, `${path}[${i}]`, out));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) strings(v, `${path}.${k}`, out);
  return out;
}

/** The documents of H8 (sia), S1 and V3, each also in the mode sia, German and English. */
function documents() {
  const out = [];
  for (const name of ['H8', 'S1', 'V3']) {
    for (const mode of ['characteristic', 'sia']) {
      for (const lang of ['de', 'en']) {
        const model = loadBenchmark(name);
        delete model.expected;
        model.analysis = { ...(model.analysis ?? {}), mode };
        const calc = calculate(model);
        assert.ok(calc.result, `${name} ${mode}: a result`);
        out.push({ label: `${name} ${mode} ${lang}`, name, mode, lang, model, calc, doc: buildResultDocument({ model, calc, now: NOW, lang }) });
      }
    }
  }
  return out;
}

test('U25 point 2: no check mark; the governing case is marked once per wedge with ui.res.governing', () => {
  for (const { label, mode, lang, doc } of documents()) {
    const all = strings(doc);
    assert.ok(!all.some((s) => /[✓✔☑]/.test(s.text)), `${label}: no check mark`);
    const mark = `(${translate(lang, 'ui.res.governing')})`;
    const marked = all.filter((s) => s.text.includes(mark));
    if (mode === 'sia') {
      assert.ok(doc.wedges.length > 0, `${label}: wedges in motion`);
      for (const w of doc.wedges) {
        const titles = w.formulas.cases.map((c) => c.title);
        assert.equal(titles.filter((x) => x.endsWith(mark)).length, 1, `${label} ${w.code}: one governing case marked`);
        const governing = w.formulas.cases.find((c) => c.governing);
        assert.equal(governing.title, `${governing.caseName} ${mark}`, `${label} ${w.code}: the name, then the mark`);
        assert.equal(w.formulas.cases.filter((c) => c.title !== c.caseName).length, 1, `${label} ${w.code}: the other cases carry no mark`);
      }
      assert.equal(marked.length, doc.wedges.length, `${label}: the mark appears once per wedge, nowhere else`);
    } else {
      assert.equal(marked.length, 0, `${label}: no governing mark in the mode characteristic`);
    }
  }
});

/** The text of the page for a value of the document: a string, or runs with the indices set as subscripts (as ui/print-doc.js does). */
const visible = (value) => (Array.isArray(value) ? value.map((run) => (typeof run === 'string' ? run : run.sub)).join('') : value);

// codes (SPEC_ETAPPE2C 15 point 4: N_..., W_..., E_..., APP_...) and the names that the user typed may contain "_"
const CODE = /\b(?:N|W|E|APP)_[A-Z0-9_]+/g;
const userTexts = (model) => [model.meta?.name, model.meta?.description, ...(model.joints ?? []).map((j) => j.id), ...(model.supports?.bolts ?? []).map((b) => b.id)].filter((x) => typeof x === 'string' && x !== '');

test('U25 point 4: no "_" in the visible text except in codes and names of the user; every index is a subscript run', () => {
  let indices = 0;
  for (const { label, model, doc } of documents()) {
    const users = userTexts(model);
    for (const { path, text } of strings(doc)) {
      if (!text.includes('_')) continue;
      let rest = text;
      for (const u of users) rest = rest.split(u).join('');
      rest = rest.replace(CODE, '');
      assert.ok(!rest.includes('_'), `${label} ${path}: "${text}"`);
    }
    // the heads and the note that carry symbols: runs, and the text of the page reads like the symbol
    const heads = [...doc.tables.overview.head, ...doc.inputs.blocks.filter((b) => b.kind === 'table').flatMap((b) => b.head)];
    for (const head of heads) if (Array.isArray(head)) { indices += head.filter((r) => typeof r !== 'string').length; assert.ok(head.every((r) => typeof r === 'string' || (typeof r.sub === 'string' && r.sub !== '')), label); }
    for (const w of doc.wedges) for (const n of w.notes) if (Array.isArray(n.text)) indices += n.text.filter((r) => typeof r !== 'string').length;
  }
  assert.ok(indices > 0, 'indices occur (partial factors, p_erf, the note on the bolts)');
});

test('U25 point 4: partial factors, p_erf and the note on the bolts are set with subscripts (H8, German and English)', () => {
  for (const lang of ['de', 'en']) {
    const model = loadBenchmark('H8');
    delete model.expected;
    const doc = buildResultDocument({ model, calc: calculate(model), now: NOW, lang });
    const factors = doc.inputs.blocks.find((b) => b.kind === 'table' && Array.isArray(b.head[0]));
    assert.deepEqual(factors.head.map(visible), ['γφ', 'γc', 'γG', 'γW', 'γR', 'γM']);
    assert.deepEqual(factors.head[0], ['γ', { sub: 'φ' }]);
    const preq = doc.tables.overview.head.at(-1);
    assert.deepEqual(preq.slice(0, 2), ['p', { sub: lang === 'de' ? 'erf' : 'req' }]);
    assert.equal(visible(preq), `p${lang === 'de' ? 'erf' : 'req'} [kPa]`);
    const note = doc.wedges.flatMap((w) => w.notes).find((n) => n.code === null);
    assert.ok(Array.isArray(note.text));
    assert.ok(note.text.some((r) => r.sub === (lang === 'de' ? 'mit,d' : 'sup,d')));
    assert.ok(note.text.some((r) => r.sub === 'R'));
    // the texts of the view are not changed (they keep their "_")
    assert.match(translate(lang, 'ui.res.col.preq'), /^p_/);
    assert.match(translate(lang, 'ui.doc.siaBoltNote'), /R_/);
  }
});
