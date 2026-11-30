// Adapted from GroundSlide app/ui/print-doc.js (SPEC_ETAPPE2C 7 and 14 points 4 to 10; GroundSlide SPEC_ETAPPE2 8.5). Changes: the content of RockWedge
// (assumptions, inputs, figures, tables, sections of the wedges with formulas), the images 2D, 3D and stereonet.
//
// Result document: fills the hidden print area of the page. It is shown only when printing (style.css, @media print); the browser prints it or
// saves it as PDF, the app writes no file. The area is emptied after printing.

import { h } from './widgets.js';
import { prefixIds } from '../lib/svg-export.js';
import { mrow, mo, mtext } from '../lib/result-document.js';

const MATHML = 'http://www.w3.org/1998/Math/MathML';

/** A formula node of lib/result-document.js as a MathML element (no package, no image). */
function mathNode(node) {
  const el = document.createElementNS(MATHML, node.tag);
  if (node.text !== undefined) el.textContent = node.text;
  for (const child of node.children || []) el.append(mathNode(child));
  return el;
}

/** A <math> element for a formula (display: its own line). */
function math(node, display = true) {
  const el = document.createElementNS(MATHML, 'math');
  if (display) el.setAttribute('display', 'block');
  el.append(mathNode(node));
  return el;
}

/** A text of lib/result-document.js as page content: a string, or runs ('x' and { sub }) with the indices as subscripts (SPEC_ETAPPE2C 15 point 4). */
const richText = (value) => (Array.isArray(value) ? value.map((run) => (typeof run === 'string' ? run : h('sub', { text: run.sub }))) : value);

const cell = (tag, numeric, text, extra = {}) => h(tag, { class: numeric ? 'num' : 'txt', ...extra }, richText(text));

/** A table of the document: head repeated on every page by the print style. */
function dataTable({ head, numeric, rows, states = [], cls = '' }) {
  return h('table', { class: `pd-table ${cls}`.trim() }, [
    h('thead', {}, [h('tr', {}, head.map((text, i) => cell('th', numeric[i], text, { scope: 'col' })))]),
    h('tbody', {}, rows.map((row, r) => h('tr', { class: states[r] === 'below' ? 'pd-below' : null }, row.map((text, i) => cell('td', numeric[i], text))))),
  ]);
}

function keyValueTable(rows, cls = '') {
  return h('table', { class: `pd-table pd-kv ${cls}`.trim() }, [h('tbody', {}, rows.map(([label, value]) => h('tr', {}, [h('th', { scope: 'row', class: 'txt', text: label }), h('td', { class: 'txt', text: value })])))]);
}

function inputsSection(inputs) {
  const parts = [h('h2', { text: inputs.title })];
  for (const b of inputs.blocks) {
    const block = [h('h3', { text: b.title })];
    if (b.kind === 'kv') block.push(keyValueTable(b.rows));
    else {
      block.push(dataTable(b));
      if (b.facts && b.facts.length) block.push(keyValueTable(b.facts, 'pd-facts'));
    }
    parts.push(h('div', { class: 'pd-block' }, block));
  }
  return h('section', { class: 'pd-section pd-inputs' }, parts);
}

function figuresSection(doc, images) {
  const parts = [h('h2', { text: doc.figuresTitle })];
  const add = (key, caption, content, cls) => {
    if (!content) return;
    parts.push(h('figure', { class: `pd-figure ${cls}` }, [content, h('figcaption', { text: caption })]));
  };
  const svg = (text) => {
    const box = h('div', { class: 'pd-svg', role: 'img' });
    box.innerHTML = prefixIds(String(text).replace(/^<[?]xml[^>]*[?]>\s*/, ''), `pd-${Math.random().toString(36).slice(2, 6)}-`); // the SVG of our own export; nothing a user typed is added as markup
    return box;
  };
  const caption = (key) => doc.figures.find((f) => f.key === key).caption;
  add('2d', caption('2d'), images.svg2d ? svg(images.svg2d) : null, 'pd-fig-2d');
  add('3d', caption('3d'), images.png3d ? h('img', { class: 'pd-img-3d', src: images.png3d, alt: caption('3d') }) : null, 'pd-fig-3d');
  add('net', caption('net'), images.svgNet ? svg(images.svgNet) : null, 'pd-fig-net');
  return h('section', { class: 'pd-section pd-figures' }, parts);
}

function tablesSection(doc) {
  const { overview, bolts } = doc.tables;
  const parts = [h('h2', { text: overview.title }), dataTable({ ...overview, cls: 'pd-overview' })];
  if (bolts) parts.push(h('h3', { text: bolts.title }), dataTable(bolts));
  return h('section', { class: 'pd-section' }, parts);
}

/** One section of a wedge in motion: geometry, movement, forces, the verification with its formulas, notes. */
function wedgeSection(w, texts) {
  const parts = [h('h3', { class: 'pd-wedge-title', text: w.title })];
  parts.push(h('div', { class: 'pd-cols' }, [
    h('div', {}, [h('h4', { text: texts.geometry }), keyValueTable(w.geometry)]),
    h('div', {}, [h('h4', { text: texts.movement }), keyValueTable(w.movement), h('h4', { text: texts.forces }), keyValueTable(w.forces)]),
  ]));
  parts.push(h('h4', { text: texts.formulas }));
  const math1 = (l) => h('div', { class: 'pd-formula' }, [h('span', { class: 'pd-formula-label', text: l.label ?? '' }), h('div', { class: 'pd-formula-math' }, [math(l.math)])]);
  if (w.formulas.kind === 'characteristic') {
    parts.push(h('div', { class: 'pd-math' }, w.formulas.lines.map(math1)));
  } else {
    for (const c of w.formulas.cases) {
      parts.push(h('div', { class: `pd-case${c.governing ? ' is-governing' : ''}` }, [
        h('p', { class: 'pd-case-name', text: c.title }),
        // E_d, R_d and dR_d in one line, then mu with its numbers
        h('div', { class: 'pd-math' }, [math1({ label: '', math: mrow(c.e.math, mo(','), mtext(' '), c.r.math, mo(','), mtext(' '), c.dr.math) }), math1(c.mu)]),
      ]));
    }
    if (w.verdict) parts.push(h('p', { class: 'pd-verdict' }, [`${w.verdict.governing}: μ = ${w.verdict.mu} → `, h('strong', { class: w.verdict.ok ? 'pd-ok' : 'pd-bad', text: w.verdict.text })]));
    if (w.requiredPressure) parts.push(h('div', { class: 'pd-math' }, [math1(w.requiredPressure)]));
    if (w.requiredPressureText && !w.requiredPressure.shown.includes('.')) parts.push(h('p', { class: 'pd-note', text: w.requiredPressureText }));
  }
  if (w.bolts.length) parts.push(h('p', { class: 'pd-bolts' }, [h('strong', { text: `${texts.bolts}: ` }), w.bolts.join('; ')]));
  for (const n of w.notes) parts.push(h('p', { class: 'pd-note' }, [n.code ? h('span', { class: 'code', text: `${n.code} ` }) : null, ...[].concat(richText(n.text))]));
  return h('section', { class: 'pd-wedge' }, parts);
}

/**
 * container   the print area (#print-doc)
 * doc         lib/result-document.js buildResultDocument()
 * images      { svg2d, png3d (data URL), svgNet }: the pictures; a missing one is left out
 */
export function fillPrintDocument(container, doc, images = {}) {
  const meta = h('dl', { class: 'pd-meta' });
  for (const e of doc.head.entries) meta.append(h('dt', { text: e.label }), h('dd', { text: e.value, class: 'num' }));
  const header = h('header', { class: 'pd-head' }, [
    h('h1', { text: doc.head.title }),
    doc.head.description ? h('p', { class: 'pd-description', text: doc.head.description }) : null,
    meta,
    h('p', { class: 'pd-note', text: doc.head.note }),
  ]);
  const assumptions = h('section', { class: 'pd-section pd-assumptions' }, [h('h2', { text: doc.assumptions.title }), h('ol', {}, doc.assumptions.items.map((text) => h('li', { text })))]);
  const wedges = doc.wedges.length
    ? h('section', { class: 'pd-section pd-wedges' }, [h('h2', { text: doc.wedgesTitle }), ...doc.wedges.map((w) => wedgeSection(w, doc.texts))])
    : null;
  const parts = [header, assumptions, inputsSection(doc.inputs), figuresSection(doc, images), tablesSection(doc), wedges];
  const foot = h('p', { class: 'pd-foot' }, [h('span', { text: doc.footer.app }), h('span', { text: doc.footer.note })]);
  // a table with a footer group: the footer is repeated at the bottom of every printed page
  container.replaceChildren(h('table', { class: 'pd-frame', role: 'presentation' }, [
    h('tbody', {}, [h('tr', {}, [h('td', {}, parts)])]),
    h('tfoot', {}, [h('tr', {}, [h('td', {}, [foot])])]),
  ]));
}

/** Empty the print area again (after printing). */
export function clearPrintDocument(container) {
  container.replaceChildren();
}
