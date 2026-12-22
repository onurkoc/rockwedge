// The input areas (SPEC_ETAPPE2A 5): builds the bodies of the <details>, writes edits to the model through `onEdit`,
// shows errors at the fields and rows and opens the areas that hold an error. Structure adapted from GroundSlide app/ui/inputs.js.

import { translate } from '../lib/i18n.js';
import { SECTIONS, countBySection, pathCandidates } from '../lib/paths.js';
import { formatNumber, formatK, formatCoordinate } from '../lib/numbers.js';
import { formatAxis, formatJoints } from '../lib/direction.js';
import { parseArc, formatArc } from '../lib/arc.js';
import * as E from '../lib/model-edit.js';
import { h, numberField, numberInput, textField, selectField, selectInput, switchInput, iconButton } from './widgets.js';
import { createHelpTip } from './help-tip.js';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * root       the aside with <details data-section="...">
 * getModel   current model; getLang current language; getStash values kept in the session
 * onEdit     (mutate) apply a change to the model (dirty mark, calculation, outline)
 * onTemplate () open the template form
 * onDxf      () open the form "Open DXF" (SPEC_ETAPPE2C 4)
 * onJointsLink () open the form "From Joints" (SPEC_ETAPPE2C 5)
 * onOptimize () open the window "Optimise bolt" (SPEC_ETAPPE2C 3)
 */
export function createInputs({ root, getModel, getLang, getStash, onEdit, onTemplate, onDxf, onJointsLink, onOptimize }) {
  const invalid = new Map(); // path -> { text, code }: fields with unreadable text or a refused id in this session
  let lastErrors = [];
  let marked = [];
  let previousCounts = Object.fromEntries(SECTIONS.map((id) => [id, 0]));

  const t = (key, params) => translate(getLang(), key, params);

  const panels = Object.fromEntries(SECTIONS.map((id) => {
    const details = root.querySelector(`details[data-section="${id}"]`);
    return [id, { details, body: details.querySelector('.panel-body'), info: details.querySelector('.summary-info'), badge: details.querySelector('.summary-errors') }];
  }));

  // ---------- marks of errors ----------

  function setMark(el, texts) {
    const on = texts.length > 0;
    const wrapper = el.closest('.field');
    (wrapper || el).classList.toggle('is-invalid', on);
    if (el.matches('input, select, textarea')) {
      if (on) el.setAttribute('aria-invalid', 'true');
      else el.removeAttribute('aria-invalid');
    }
    const line = wrapper ? wrapper.querySelector('.field-error') : null;
    if (line) {
      line.hidden = !on;
      line.textContent = texts.join(' ');
    } else if (on) el.title = texts.join('\n');
    else if (el.dataset.fullText) el.title = el.dataset.fullText; // the tooltip of a field without an error (id of a joint)
    else el.removeAttribute('title');
    if (on) marked.push(el);
  }

  /** Mark of a field right after typing (the check of the model follows after the pause). */
  function markInput(input, code) {
    setMark(input, code ? [t(code)] : []);
  }

  /** Mark fields and rows of the errors of the core, open the areas with errors, count them in the summaries. */
  function applyErrors(errors) {
    lastErrors = errors;
    for (const el of marked) setMark(el, []);
    marked = [];
    const elements = new Map();
    for (const el of root.querySelectorAll('.panel-body [data-path]')) if (!elements.has(el.dataset.path)) elements.set(el.dataset.path, el);
    const byElement = new Map();
    for (const e of errors) {
      const target = pathCandidates(e.path).map((p) => elements.get(p)).find(Boolean);
      if (!target) continue;
      if (!byElement.has(target)) byElement.set(target, []);
      byElement.get(target).push(t(e.code));
    }
    for (const [el, texts] of byElement) setMark(el, [...new Set(texts)]);
    // refused ids and unreadable numbers of the session stay marked
    for (const [path, entry] of invalid) {
      const el = elements.get(path);
      if (el) markInput(el, entry.code);
    }
    refreshVisibility();
    const counts = countBySection(errors);
    for (const id of SECTIONS) {
      const n = counts[id];
      const badge = panels[id].badge;
      badge.hidden = n === 0;
      badge.textContent = n === 0 ? '' : t(n === 1 ? 'ui.sum.error1' : 'ui.sum.errors', { n });
      if (n > 0 && previousCounts[id] === 0) panels[id].details.open = true; // an area with a new error opens (SPEC_ETAPPE2A 5.4)
    }
    previousCounts = counts;
  }

  // ---------- summaries and visibility ----------

  function summary(id, m) {
    switch (id) {
      case 'axis': return formatAxis(m.axis);
      case 'section': return Array.isArray(m.section) ? t('ui.sum.corners', { n: m.section.length }) : '';
      case 'joints': return formatJoints(m.joints);
      case 'seismic': return isObject(m.seismic) ? `k = ${formatK(m.seismic.k) || '–'}` : t('ui.sum.off');
      case 'pressure': {
        const p = isObject(m.supports) ? m.supports.pressure : undefined;
        return isObject(p) ? `${formatNumber(p.p) || '–'} kPa, ${t(p.mode === 'active' ? 'ui.sum.active' : 'ui.sum.passive')}` : t('ui.sum.off');
      }
      case 'bolts': {
        const n = isObject(m.supports) && Array.isArray(m.supports.bolts) ? m.supports.bolts.length : 0;
        return n === 0 ? '' : t(n === 1 ? 'ui.sum.bolt1' : 'ui.sum.bolts', { n });
      }
      case 'analysis': return m.analysis && m.analysis.mode === 'sia' ? t('ui.sum.sia') : t('ui.sum.characteristic');
      default: return '';
    }
  }

  function refreshSummaries() {
    const m = getModel();
    for (const id of SECTIONS) panels[id].info.textContent = summary(id, m);
    panels.joints.info.title = panels.joints.info.textContent; // may be cut off (SPEC_ETAPPE2A 17 point 2)
  }

  /** Partial factors: only in the mode sia, or when an error is in the area (with the note that they apply to sia only). */
  function refreshVisibility() {
    const m = getModel();
    const sia = isObject(m.analysis) && m.analysis.mode === 'sia';
    const errorCount = countBySection(lastErrors).partialFactors;
    panels.partialFactors.details.hidden = !(sia || errorCount > 0);
    const note = panels.partialFactors.body.querySelector('[data-pf-note]');
    if (note) note.hidden = sia;
  }

  /** The hint under the earthquake area appears when k > 0 (SPEC_ETAPPE2A 5.1). */
  function refreshHints() {
    const k = isObject(getModel().seismic) ? getModel().seismic.k : undefined;
    const hint = panels.seismic.body.querySelector('[data-seismic-hint]');
    if (hint) hint.hidden = !(typeof k === 'number' && k > 0);
  }

  // ---------- context for the builders ----------

  const ctx = { model: getModel, t, invalid, markInput, edit, stash: getStash };

  /** A change of the model. opts: rebuild (ids of areas to build again), clearInvalid (path prefixes whose session entries are dropped). */
  function edit(mutate, opts = {}) {
    if (opts.clearInvalid) for (const key of [...invalid.keys()]) if (opts.clearInvalid.some((p) => key.startsWith(p))) invalid.delete(key);
    onEdit(mutate);
    if (opts.rebuild) renderSections(opts.rebuild);
    refreshSummaries();
    refreshHints();
  }

  // ---------- builders ----------

  const optionList = (pairs) => pairs.map(([value, key]) => ({ value, label: t(key) }));

  function buildProject() {
    return [
      textField(ctx, { label: t('ui.f.name'), path: 'meta.name', get: (m) => m.meta?.name, set: (m, text) => E.setText(m, ['meta', 'name'], text) }),
      textField(ctx, {
        label: t('ui.f.description'), path: 'meta.description', multiline: true, get: (m) => m.meta?.description,
        set: (m, text) => E.setText(m, ['meta', 'description'], text, { removeWhenEmpty: true }),
      }),
    ];
  }

  function buildAxis() {
    const num = (key, label, unit) => numberField(ctx, { label, unit, path: `axis.${key}`, get: (m) => m.axis?.[key], set: (m, p) => E.setNumber(m, ['axis', key], p) });
    return [h('div', { class: 'field-row' }, [num('trend', t('ui.f.trend'), '°'), num('plunge', t('ui.f.plunge'), '°')])];
  }

  /** Table cell with a number input. */
  const cell = (input) => h('td', { class: 'num' }, [input]);
  const th = (text, unit) => h('th', { class: 'num', text: unit ? `${text} [${unit}]` : text, scope: 'col' });

  function buildSection() {
    const m = getModel();
    const rows = Array.isArray(m.section) ? m.section : [];
    const structural = { rebuild: ['section'], clearInvalid: ['section['] };
    const body = rows.map((_, i) => {
      // column 2: the arc angle theta in degrees (SPEC_ETAPPE2B 12.4); the model keeps the bulge b
      const num = (col, label) => cell(numberInput(ctx, {
        path: `section[${i}][${col}]`, ariaLabel: `${label} ${i + 1}`, get: (mm) => mm.section?.[i]?.[col],
        set: (mm, p) => E.setSectionCell(mm, i, col, p), placeholder: col === 2 ? '0' : undefined,
        ...(col === 2 ? { parse: parseArc, format: formatArc } : {}),
      }));
      return h('tr', { 'data-path': `section[${i}]` }, [
        h('th', { class: 'num', scope: 'row', text: String(i + 1) }),
        num(0, t('ui.f.x')), num(1, t('ui.f.y')), num(2, t('ui.f.arc')),
        h('td', { class: 'actions' }, [
          iconButton({ name: 'plus', label: t('ui.btn.insertRow'), onClick: () => edit((mm) => E.insertSectionRow(mm, i), structural) }),
          iconButton({ name: 'trash', label: t('ui.btn.deleteRow'), danger: true, disabled: rows.length <= 2, onClick: () => edit((mm) => E.deleteSectionRow(mm, i), structural) }),
        ]),
      ]);
    });
    return [
      h('div', { class: 'toolbar-row' }, [
        h('button', { type: 'button', class: 'btn', 'data-action': 'template', onClick: () => onTemplate() }, [h('span', { text: t('ui.btn.template') })]),
        h('button', { type: 'button', class: 'btn', 'data-action': 'dxf', onClick: () => onDxf() }, [h('span', { text: t('ui.btn.dxf') })]),
      ]),
      h('div', { class: 'table-wrap' }, [h('table', { class: 'compact' }, [
        h('thead', {}, [h('tr', {}, [h('th', { class: 'num', text: '#', scope: 'col' }), th(t('ui.f.x'), 'm'), th(t('ui.f.y'), 'm'), th(t('ui.f.arc'), '°'), h('th', { scope: 'col', class: 'visually-hidden', text: '' })])]),
        h('tbody', {}, body),
      ])]),
      h('p', { class: 'hint', text: t('ui.hint.sectionOrder') }),
    ];
  }

  /** The full id as the tooltip of its field: a long id is cut off there (SPEC_ETAPPE2A 17 point 3). */
  function setFullText(input) {
    input.dataset.fullText = input.value;
    if (input.getAttribute('aria-invalid') === 'true') return; // the tooltip shows the error
    if (input.value) input.title = input.value;
    else input.removeAttribute('title');
  }

  function buildJoints() {
    const rows = [0, 1, 2].map((i) => {
      const num = (key, label, optional, placeholder) => cell(numberInput(ctx, {
        path: `joints[${i}].${key}`, ariaLabel: `${label} J${i + 1}`, get: (m) => m.joints?.[i]?.[key], placeholder,
        set: (m, p) => E.setJointNumber(m, i, key, p, optional),
      }));
      const idInput = h('input', {
        type: 'text', class: 'cell-text', 'data-path': `joints[${i}].id`, 'aria-label': `${t('ui.f.id')} ${i + 1}`, placeholder: `J${i + 1}`, autocomplete: 'off', spellcheck: 'false',
        value: getModel().joints?.[i]?.id ?? '',
        onInput: (e) => {
          setFullText(e.target);
          edit((m) => E.setJointId(m, i, e.target.value));
        },
      });
      setFullText(idInput);
      return h('tr', { 'data-path': `joints[${i}]` }, [
        h('td', {}, [idInput]),
        num('dip', t('ui.f.dip'), false), num('dipDirection', t('ui.f.dipDirection'), false), num('friction', t('ui.f.friction'), false),
        num('cohesion', t('ui.f.cohesion'), true, formatNumber(E.DEFAULTS.cohesion)), num('waterPressure', t('ui.f.waterPressure'), true, formatNumber(E.DEFAULTS.waterPressure)),
      ]);
    });
    return [
      h('div', { class: 'toolbar-row' }, [
        h('button', { type: 'button', class: 'btn', 'data-action': 'joints-link', onClick: () => onJointsLink() }, [h('span', { text: t('ui.btn.joints') })]),
      ]),
      h('div', { class: 'table-wrap' }, [h('table', { class: 'compact joints-table' }, [
        h('thead', {}, [h('tr', {}, [h('th', { text: t('ui.f.id'), scope: 'col' }), th(t('ui.f.dip'), '°'), th(t('ui.f.dipDirection'), '°'), th(t('ui.f.friction'), '°'), th(t('ui.f.cohesion'), 'kPa'), th(t('ui.f.waterPressure'), 'kPa')])]),
        h('tbody', {}, rows),
      ])]),
      h('p', { class: 'hint', text: t('ui.hint.jointOrder') }),
    ];
  }

  function buildRock() {
    return [numberField(ctx, { label: t('ui.f.unitWeight'), unit: 'kN/m³', path: 'rock.unitWeight', get: (m) => m.rock?.unitWeight, set: (m, p) => E.setNumber(m, ['rock', 'unitWeight'], p) })];
  }

  function buildSeismic() {
    const on = isObject(getModel().seismic);
    const nodes = [switchInput({
      label: t('ui.f.seismicOn'), checked: on, path: 'seismic',
      onChange: (checked) => edit((m) => E.setSeismicOn(m, checked, getStash()), { rebuild: ['seismic'], clearInvalid: ['seismic'] }),
    })];
    if (on) {
      const num = (key, label, unit) => numberField(ctx, { label, unit, path: `seismic.${key}`, get: (m) => m.seismic?.[key], set: (m, p) => E.setNumber(m, ['seismic', key], p) });
      nodes.push(h('div', { class: 'field-row' }, [num('k', t('ui.f.k'), '–'), num('trend', t('ui.f.trend'), '°'), num('plunge', t('ui.f.plunge'), '°')]));
    }
    nodes.push(h('p', { class: 'notice notice-info', 'data-seismic-hint': '', hidden: true, text: t('APP_HINT_SEISMIC') }));
    return nodes;
  }

  function buildPressure() {
    const pressure = isObject(getModel().supports) ? getModel().supports.pressure : undefined;
    const on = isObject(pressure);
    const nodes = [switchInput({
      label: t('ui.f.pressureOn'), checked: on, path: 'supports.pressure',
      onChange: (checked) => edit((m) => E.setPressureOn(m, checked, getStash()), { rebuild: ['pressure', 'bolts'], clearInvalid: ['supports.pressure'] }),
    })];
    if (on) {
      nodes.push(h('div', { class: 'field-row' }, [
        numberField(ctx, { label: t('ui.f.p'), unit: 'kPa', path: 'supports.pressure.p', get: (m) => m.supports?.pressure?.p, set: (m, p) => E.setNumber(m, ['supports', 'pressure', 'p'], p) }),
        selectField({
          label: t('ui.f.pressureMode'), path: 'supports.pressure.mode', value: pressure.mode === 'active' ? 'active' : 'passive',
          options: optionList([['passive', 'ui.f.passive'], ['active', 'ui.f.active']]), onChange: (value) => edit((m) => E.setPressureMode(m, value)),
        }),
      ]));
    }
    return nodes;
  }

  // SPEC_ETAPPE2B 13.5, 15.1: the largest distance of a wedge apex from the outline with a "?" help tip; hidden without a result
  const apexText = h('span');
  const apexTip = createHelpTip();
  const apexHint = h('p', { class: 'hint', 'data-apex-distance': '', hidden: true }, [apexText, apexTip.element]);
  let apexDistance = null;
  function updateApexHint() {
    apexHint.hidden = apexDistance === null;
    apexText.textContent = apexDistance === null ? '' : t('ui.hint.apexDistance', { d: formatCoordinate(apexDistance) });
    apexTip.setText(t('ui.hint.apexDistanceHelp'), t('ui.res.apexDistance'));
  }
  /** The line under the bolts; null (no result) hides it. */
  function setApexDistance(value) {
    apexDistance = value;
    updateApexHint();
  }

  // SPEC_ETAPPE2C 3: the button "Optimise bolt" (one element: its state follows the choice of the bolt and the result)
  const optimizeButton = h('button', { type: 'button', class: 'btn', 'data-action': 'optimize-bolt', disabled: true, onClick: () => onOptimize() }, [h('span', { 'data-label': '' })]);
  function labelOptimize() {
    optimizeButton.querySelector('[data-label]').textContent = t('ui.btn.optimize');
    optimizeButton.title = t('ui.btn.optimizeHint');
  }
  function setOptimizeEnabled(on) {
    optimizeButton.disabled = !on;
  }

  function buildBolts() {
    labelOptimize();
    updateApexHint();
    const m = getModel();
    const bolts = isObject(m.supports) && Array.isArray(m.supports.bolts) ? m.supports.bolts : [];
    const structural = { rebuild: ['bolts', 'pressure'], clearInvalid: ['supports.bolts'] };
    const rows = bolts.map((bolt, i) => {
      const base = `supports.bolts[${i}]`;
      const vector = isObject(bolt) && Array.isArray(bolt.direction);
      const num = (path, label, get, set) => cell(numberInput(ctx, { path, ariaLabel: `${label} ${i + 1}`, get, set }));
      const idPath = `${base}.id`;
      const idEntry = invalid.get(idPath);
      const idInput = h('input', {
        type: 'text', class: 'cell-text', 'data-path': idPath, 'aria-label': `${t('ui.f.id')} ${i + 1}`, autocomplete: 'off', spellcheck: 'false',
        value: idEntry ? idEntry.text : (isObject(bolt) && typeof bolt.id === 'string' ? bolt.id : ''),
      });
      idInput.addEventListener('input', () => {
        if (E.isBoltIdFree(getModel(), i, idInput.value)) {
          invalid.delete(idPath);
          markInput(idInput, null);
          edit((mm) => {
            const r = E.setBoltId(mm, i, idInput.value);
            const stash = getStash();
            if (r.ok && r.oldId !== undefined && stash.boltVectors.has(r.oldId)) {
              stash.boltVectors.set(idInput.value.trim(), stash.boltVectors.get(r.oldId));
              stash.boltVectors.delete(r.oldId);
            }
          }, { rebuild: [] });
        } else {
          // not adopted: the model keeps the old id, the field shows the error (SPEC_ETAPPE2A 5.1)
          invalid.set(idPath, { text: idInput.value, code: 'APP_BOLT_ID_INVALID' });
          markInput(idInput, 'APP_BOLT_ID_INVALID');
        }
      });
      const dir = selectInput({
        path: `${base}.direction`, ariaLabel: `${t('ui.f.direction')} ${i + 1}`, value: vector ? 'vector' : 'normal',
        options: optionList([['normal', 'ui.f.directionNormal'], ['vector', 'ui.f.directionVector']]),
        onChange: (value) => edit((mm) => E.setBoltDirectionKind(mm, i, value, getStash()), { rebuild: ['bolts'], clearInvalid: [`${base}.direction`] }),
      });
      const vec = (col, label) => (vector
        ? num(`${base}.direction[${col}]`, label, (mm) => mm.supports?.bolts?.[i]?.direction?.[col], (mm, p) => E.setBoltVector(mm, i, col, p))
        : h('td', { class: 'num muted', text: '–' }));
      return h('tr', { 'data-path': base }, [
        h('td', {}, [idInput]),
        num(`${base}.collar[0]`, t('ui.f.x'), (mm) => mm.supports?.bolts?.[i]?.collar?.[0], (mm, p) => E.setBoltCollar(mm, i, 0, p)),
        num(`${base}.collar[1]`, t('ui.f.y'), (mm) => mm.supports?.bolts?.[i]?.collar?.[1], (mm, p) => E.setBoltCollar(mm, i, 1, p)),
        h('td', {}, [dir]),
        vec(0, t('ui.f.dx')), vec(1, t('ui.f.dy')),
        num(`${base}.length`, t('ui.f.length'), (mm) => mm.supports?.bolts?.[i]?.length, (mm, p) => E.setBoltNumber(mm, i, 'length', p)),
        num(`${base}.capacity`, t('ui.f.capacity'), (mm) => mm.supports?.bolts?.[i]?.capacity, (mm, p) => E.setBoltNumber(mm, i, 'capacity', p)),
        h('td', { class: 'actions' }, [iconButton({ name: 'trash', label: t('ui.btn.deleteBolt'), danger: true, onClick: () => edit((mm) => E.deleteBolt(mm, i), structural) })]),
      ]);
    });
    const efficiency = isObject(m.supports) && m.supports.boltEfficiency === 'none' ? 'none' : 'cosine';
    return [
      h('div', { class: 'toolbar-row' }, [
        h('button', { type: 'button', class: 'btn', 'data-action': 'add-bolt', onClick: () => edit((mm) => E.addBolt(mm), structural) }, [h('span', { text: t('ui.btn.addBolt') })]),
        optimizeButton,
      ]),
      bolts.length === 0 ? null : h('div', { class: 'table-wrap' }, [h('table', { class: 'compact bolts-table' }, [
        h('thead', {}, [h('tr', {}, [
          h('th', { text: t('ui.f.id'), scope: 'col' }), th(t('ui.f.x'), 'm'), th(t('ui.f.y'), 'm'), h('th', { text: t('ui.f.direction'), scope: 'col' }),
          th(t('ui.f.dx'), '–'), th(t('ui.f.dy'), '–'), th(t('ui.f.length'), 'm'), th(t('ui.f.capacity'), 'kN'), h('th', { scope: 'col', class: 'visually-hidden', text: '' }),
        ])]),
        h('tbody', {}, rows),
      ])]),
      selectField({
        label: t('ui.f.efficiency'), path: 'supports.boltEfficiency', value: efficiency, disabled: bolts.length === 0,
        options: optionList([['cosine', 'ui.f.cosine'], ['none', 'ui.f.none']]), onChange: (value) => edit((mm) => E.setBoltEfficiency(mm, value)),
      }),
      bolts.length === 0 ? h('p', { class: 'hint', text: t('ui.hint.boltsDisabled') }) : null,
      apexHint,
    ];
  }

  function buildAnalysis() {
    const m = getModel();
    const mode = isObject(m.analysis) && m.analysis.mode === 'sia' ? 'sia' : 'characteristic';
    return [
      selectField({
        label: t('ui.f.mode'), path: 'analysis.mode', value: mode, options: optionList([['characteristic', 'ui.f.characteristic'], ['sia', 'ui.f.sia']]),
        onChange: (value) => edit((mm) => E.setMode(mm, value, getStash()), { rebuild: ['analysis', 'partialFactors'], clearInvalid: ['partialFactors'] }),
      }),
      h('div', { class: 'field-row' }, [
        numberField(ctx, {
          label: t('ui.f.arcMaxAngle'), unit: '°', path: 'analysis.arcMaxAngle', placeholder: formatNumber(E.DEFAULTS.arcMaxAngle),
          get: (mm) => mm.analysis?.arcMaxAngle, set: (mm, p) => E.setNumber(mm, ['analysis', 'arcMaxAngle'], p, { optional: true }),
        }),
        numberField(ctx, {
          label: t('ui.f.minVolume'), unit: 'm³', path: 'analysis.minVolume', placeholder: formatNumber(E.DEFAULTS.minVolume),
          get: (mm) => mm.analysis?.minVolume, set: (mm, p) => E.setNumber(mm, ['analysis', 'minVolume'], p, { optional: true }),
        }),
      ]),
    ];
  }

  function buildPartialFactors() {
    const keys = ['phi', 'c', 'G', 'water', 'R', 'bolt'];
    return [
      h('p', { class: 'hint', 'data-pf-note': '', text: t('ui.hint.factorsSia') }),
      h('div', { class: 'field-grid' }, keys.map((key) => numberField(ctx, {
        label: t(`ui.pf.${key}`), unit: '–', path: `partialFactors.${key}`, placeholder: formatNumber(E.DEFAULTS.partialFactors[key]),
        get: (mm) => mm.partialFactors?.[key], set: (mm, p) => E.setFactor(mm, key, p),
      }))),
    ];
  }

  const BUILDERS = {
    project: buildProject, axis: buildAxis, section: buildSection, joints: buildJoints, rock: buildRock, seismic: buildSeismic,
    pressure: buildPressure, bolts: buildBolts, analysis: buildAnalysis, partialFactors: buildPartialFactors,
  };

  const FOCUSABLE = 'input:not([readonly]), select, textarea, button';

  /** Build the bodies of the areas again (all, or the given ids); the focus stays at the field with the same path. */
  function renderSections(ids = SECTIONS) {
    const active = document.activeElement;
    const activePath = active && active.dataset ? active.dataset.path : null;
    const selection = active && typeof active.selectionStart === 'number' ? [active.selectionStart, active.selectionEnd] : null;
    for (const id of ids) panels[id].body.replaceChildren(...BUILDERS[id]().flat().filter(Boolean));
    refreshSummaries();
    applyErrors(lastErrors);
    refreshHints();
    if (activePath) {
      const el = [...root.querySelectorAll('.panel-body [data-path]')].find((e) => e.dataset.path === activePath);
      if (el) {
        const target = el.matches(FOCUSABLE) ? el : el.querySelector(FOCUSABLE);
        if (target) {
          target.focus();
          if (selection && typeof target.setSelectionRange === 'function') {
            try { target.setSelectionRange(selection[0], selection[1]); } catch { /* not a text field */ }
          }
        }
      }
    }
  }

  // ---------- jump from a message to its field ----------

  /** Open the area of the path, focus the field or the row. */
  function jumpTo(path) {
    const candidates = pathCandidates(path);
    for (const c of candidates) {
      const el = [...root.querySelectorAll('.panel-body [data-path]')].find((e) => e.dataset.path === c);
      if (!el) continue;
      const details = el.closest('details');
      if (details) details.open = true;
      const target = el.matches(FOCUSABLE) ? el : el.querySelector(FOCUSABLE) || el;
      target.focus();
      target.scrollIntoView({ block: 'center' });
      return true;
    }
    return false;
  }

  /** A new model (New, Open): the session entries are dropped, all areas are built again. */
  function reset() {
    invalid.clear();
    lastErrors = [];
    previousCounts = Object.fromEntries(SECTIONS.map((id) => [id, 0]));
    renderSections();
  }

  /**
   * The model was changed from outside the fields (mouse in the graphic): build the given areas again (default: section, bolts and
   * pressure) and forget the unreadable texts of their fields, which no longer belong to the rows.
   */
  const AREA_PATHS = { section: 'section[', bolts: 'supports.bolts', pressure: 'supports.pressure' };
  function refreshFromModel(ids = ['section', 'bolts', 'pressure']) {
    const prefixes = ids.map((id) => AREA_PATHS[id]).filter(Boolean);
    for (const key of [...invalid.keys()]) if (prefixes.some((p) => key.startsWith(p))) invalid.delete(key);
    renderSections(ids);
  }

  return { setOptimizeEnabled, setApexDistance, refreshFromModel, renderSections, applyErrors, refreshSummaries, refreshHints, jumpTo, reset, edit, ctx };
}
