// Form "Template …" for the cross-section (SPEC_ETAPPE2A 5.2). The corners come from lib/templates.js; "Apply" replaces the
// section after a question. The dimensions are not saved.

import { translate } from '../lib/i18n.js';
import { parseNumber, formatNumber } from '../lib/numbers.js';
import { TEMPLATE_KINDS, TEMPLATES, templateDefaults, templateSection, checkTemplateDims } from '../lib/templates.js';
import { h, field } from './widgets.js';

/** Label key of a dimension of a template. */
const dimLabelKey = (kind, key) => (key === 'h' ? `ui.template.h${kind === 'horseshoe' ? 'Horseshoe' : 'Rectangle'}` : `ui.template.${key}`);
const UNIT = '[m]';

/**
 * getLang   current language
 * onApply   (section) replace the section of the model (one step; the caller fits the view)
 */
export function createTemplateDialog({ getLang, onApply }) {
  const t = (key, params) => translate(getLang(), key, params);
  const dialog = h('dialog', { class: 'template-dialog', 'aria-labelledby': 'template-title' });
  document.body.append(dialog);
  let kind = 'circle';
  let texts = {}; // text of the fields per kind and dimension, kept while the form is open
  let invalidKeys = new Set();

  function dims() {
    const out = {};
    for (const d of TEMPLATES[kind].dims) {
      const raw = texts[kind]?.[d.key];
      const parsed = raw === undefined ? { ok: true, value: d.default } : parseNumber(raw);
      out[d.key] = parsed.ok ? parsed.value : NaN;
    }
    return out;
  }

  function validate() {
    const check = checkTemplateDims(kind, dims());
    invalidKeys = new Set(check.invalid);
    for (const d of TEMPLATES[kind].dims) {
      const wrapper = dialog.querySelector(`[data-dim="${d.key}"]`);
      if (!wrapper) continue;
      const bad = invalidKeys.has(d.key);
      wrapper.classList.toggle('is-invalid', bad);
      const line = wrapper.querySelector('.field-error');
      line.hidden = !bad;
      line.textContent = bad ? t('APP_NUMBER_INVALID') : '';
      wrapper.querySelector('input').toggleAttribute('aria-invalid', bad);
    }
    dialog.querySelector('[data-action="apply"]').disabled = !check.ok;
  }

  function render() {
    const defaults = templateDefaults(kind);
    const fields = TEMPLATES[kind].dims.map((d) => {
      const input = h('input', {
        type: 'text', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', 'aria-label': t(dimLabelKey(kind, d.key)),
        value: texts[kind]?.[d.key] ?? formatNumber(defaults[d.key]),
      });
      input.addEventListener('input', () => {
        texts[kind] = { ...(texts[kind] || {}), [d.key]: input.value };
        validate();
      });
      const f = field({ label: t(dimLabelKey(kind, d.key)), unit: UNIT, control: input, path: d.key });
      f.dataset.dim = d.key;
      return f;
    });
    dialog.replaceChildren(
      h('form', { method: 'dialog', class: 'template-form', onSubmit: (e) => e.preventDefault() }, [
        h('h2', { id: 'template-title', text: t('ui.template.title') }),
        h('div', { class: 'segmented', role: 'group', 'aria-label': t('ui.template.kind') }, TEMPLATE_KINDS.map((k) => h('button', {
          type: 'button', 'data-kind': k, 'aria-pressed': String(k === kind), text: t(`ui.template.${k}`),
          onClick: () => { kind = k; render(); },
        }))),
        h('div', { class: 'field-grid' }, fields),
        h('div', { class: 'dialog-actions' }, [
          h('button', { type: 'button', class: 'btn', 'data-action': 'cancel', text: t('ui.template.cancel'), onClick: () => dialog.close() }),
          h('button', { type: 'button', class: 'btn btn-primary', 'data-action': 'apply', text: t('ui.template.apply'), onClick: apply }),
        ]),
      ]),
    );
    validate();
  }

  function apply() {
    const section = templateSection(kind, dims());
    if (!section) return;
    if (!window.confirm(t('ui.template.confirm'))) return;
    dialog.close();
    onApply(section);
  }

  return {
    open() {
      texts = {};
      render();
      dialog.showModal();
      dialog.querySelector('.template-form input')?.focus();
    },
    /** The language changed while the form is open. */
    refresh() {
      if (dialog.open) render();
    },
  };
}
