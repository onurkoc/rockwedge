// Form "Open DXF" for the cross-section (SPEC_ETAPPE2C 4). The reading is in lib/dxf.js; the form shows the closed lines of the file (layer,
// corners, area, a small preview), the unit and the position, and "Apply" replaces the section after a question (one step for undo).

import { translate } from '../lib/i18n.js';
import { parseDxf, decodeDxfBytes, placeSection, previewPath } from '../lib/dxf.js';
import { formatArea } from '../lib/numbers.js';
import { h } from './widgets.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const PREVIEW = { width: 72, height: 48 };

/**
 * getLang   current language
 * onApply   (section) replace the section of the model (one step; the caller fits the view)
 */
export function createDxfDialog({ getLang, onApply }) {
  const t = (key, params) => translate(getLang(), key, params);
  const dialog = h('dialog', { class: 'template-dialog tool-dialog', 'aria-labelledby': 'dxf-title' });
  document.body.append(dialog);
  let state = { lines: [], code: null, chosen: 0, unit: 'm', place: 'center', fileName: '' };

  const areaOf = (line) => line.area * (state.unit === 'mm' ? 1e-6 : 1);
  const sectionOf = (line) => placeSection(line.corners, { unit: state.unit, place: state.place });

  function preview(line) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'dxf-preview');
    svg.setAttribute('width', String(PREVIEW.width));
    svg.setAttribute('height', String(PREVIEW.height));
    svg.setAttribute('viewBox', `0 0 ${PREVIEW.width} ${PREVIEW.height}`);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', t('ui.dxf.preview'));
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', previewPath(sectionOf(line), PREVIEW.width, PREVIEW.height));
    svg.append(path);
    return svg;
  }

  function radio(name, value, label, checked, onChange) {
    const input = h('input', { type: 'radio', name, value, 'data-value': value });
    input.checked = checked;
    input.addEventListener('change', () => { if (input.checked) onChange(value); });
    return h('label', { class: 'dxf-choice' }, [input, h('span', { text: label })]);
  }

  async function readFile(file) {
    state.fileName = file.name;
    const parsed = parseDxf(decodeDxfBytes(new Uint8Array(await file.arrayBuffer())));
    state = { ...state, lines: parsed.ok ? parsed.lines : [], code: parsed.ok ? null : parsed.code, chosen: 0 };
    render();
  }

  function render() {
    const fileInput = h('input', { type: 'file', accept: '.dxf,.DXF', 'data-action': 'dxf-file', 'aria-label': t('ui.dxf.file') });
    fileInput.addEventListener('change', () => { if (fileInput.files && fileInput.files[0]) readFile(fileInput.files[0]); });
    const has = state.lines.length > 0;
    const rows = state.lines.map((line, i) => h('tr', { 'data-line': String(i), class: i === state.chosen ? 'is-selected' : null }, [
      h('td', {}, [radio('dxf-line', String(i), '', i === state.chosen, () => { state.chosen = i; render(); })]),
      h('th', { scope: 'row', text: line.layer }),
      h('td', { class: 'num', text: String(line.corners.length) }),
      h('td', { class: 'num', text: formatArea(areaOf(line)) }),
      h('td', {}, [preview(line)]),
    ]));
    dialog.replaceChildren(
      h('form', { method: 'dialog', class: 'template-form', onSubmit: (e) => e.preventDefault() }, [
        h('h2', { id: 'dxf-title', text: t('ui.dxf.title') }),
        h('div', { class: 'field' }, [h('label', { text: t('ui.dxf.file') }), fileInput, state.fileName ? h('span', { class: 'hint', 'data-role': 'file-name', text: state.fileName }) : null]),
        state.code ? h('p', { class: 'notice notice-error', 'data-error': state.code }, [h('span', { class: 'code', text: state.code }), ' ', h('span', { class: 'notice-text', text: t(state.code) })]) : null,
        !has && !state.code ? h('p', { class: 'hint', text: t('ui.dxf.none') }) : null,
        has ? h('div', { class: 'table-wrap' }, [h('table', { class: 'compact dxf-table', 'aria-label': t('ui.dxf.lines') }, [
          h('thead', {}, [h('tr', {}, [h('th', { class: 'visually-hidden', text: '' }), h('th', { text: t('ui.dxf.layer'), scope: 'col' }), h('th', { class: 'num', text: t('ui.dxf.corners'), scope: 'col' }),
            h('th', { class: 'num', text: t('ui.dxf.area'), scope: 'col' }), h('th', { text: t('ui.dxf.preview'), scope: 'col' })])]),
          h('tbody', {}, rows),
        ])]) : null,
        has ? h('fieldset', { class: 'dxf-group', 'data-group': 'unit' }, [h('legend', { text: t('ui.dxf.unit') }),
          radio('dxf-unit', 'm', 'm', state.unit === 'm', (v) => { state.unit = v; render(); }),
          radio('dxf-unit', 'mm', 'mm', state.unit === 'mm', (v) => { state.unit = v; render(); })]) : null,
        has ? h('fieldset', { class: 'dxf-group', 'data-group': 'place' }, [h('legend', { text: t('ui.dxf.place') }),
          radio('dxf-place', 'center', t('ui.dxf.placeCenter'), state.place === 'center', (v) => { state.place = v; render(); }),
          radio('dxf-place', 'file', t('ui.dxf.placeFile'), state.place === 'file', (v) => { state.place = v; render(); })]) : null,
        h('div', { class: 'dialog-actions' }, [
          h('button', { type: 'button', class: 'btn', 'data-action': 'cancel', text: t('ui.dxf.cancel'), onClick: () => dialog.close() }),
          h('button', { type: 'button', class: 'btn btn-primary', 'data-action': 'apply', text: t('ui.dxf.apply'), disabled: !has, onClick: apply }),
        ]),
      ]),
    );
  }

  function apply() {
    const line = state.lines[state.chosen];
    if (!line) return;
    if (!window.confirm(t('ui.dxf.confirm'))) return;
    dialog.close();
    onApply(sectionOf(line));
  }

  return {
    open() {
      state = { lines: [], code: null, chosen: 0, unit: 'm', place: 'center', fileName: '' };
      render();
      dialog.showModal();
    },
    /** For the browser check: the text of a DXF file as if it had been chosen. */
    loadText(text, name = 'test.dxf') {
      const parsed = parseDxf(text);
      state = { ...state, fileName: name, lines: parsed.ok ? parsed.lines : [], code: parsed.ok ? null : parsed.code, chosen: 0 };
      render();
    },
    /** The language changed while the form is open. */
    refresh() {
      if (dialog.open) render();
    },
  };
}
