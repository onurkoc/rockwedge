// Form "From Joints" for the joints (SPEC_ETAPPE2C 5, 11 points 4 to 6). The reading is in lib/joints-link.js; the form takes the link, lists the
// joints with a box each (exactly three can be chosen, invalid ones are locked with their reason) and "Apply" sets id, dip and dip direction of
// the three rows (friction, cohesion, water pressure stay; one step for undo).

import { translate } from '../lib/i18n.js';
import { parseJointsLink, jointsToApply } from '../lib/joints-link.js';
import { formatAngle } from '../lib/numbers.js';
import { h } from './widgets.js';

/**
 * getLang   current language
 * onApply   ([{ id, dip, dipDirection }]) set the three rows (one step)
 */
export function createJointsDialog({ getLang, onApply }) {
  const t = (key, params) => translate(getLang(), key, params);
  const dialog = h('dialog', { class: 'template-dialog tool-dialog', 'aria-labelledby': 'jl-title' });
  document.body.append(dialog);
  let text = '';
  let parsed = null; // result of parseJointsLink, null for an empty field
  let chosen = new Set(); // indices into the list

  /** Reading the field: the choice starts with the first three valid joints (all of them when there are three). */
  function read() {
    parsed = text.trim() === '' ? null : parseJointsLink(text);
    chosen = new Set(parsed && parsed.ok ? parsed.joints.filter((j) => j.valid).slice(0, 3).map((j) => j.index) : []);
  }

  const chosenJoints = () => (parsed && parsed.ok ? parsed.joints.filter((j) => chosen.has(j.index)) : []);

  /** Only the parts that change while one types or ticks: the list stays, so that the field keeps its focus. */
  function renderList() {
    const box = dialog.querySelector('[data-role="list"]');
    const count = chosen.size;
    const apply = dialog.querySelector('[data-action="apply"]');
    apply.disabled = jointsToApply(chosenJoints()) === null;
    dialog.querySelector('[data-role="count"]').textContent = parsed && parsed.ok ? t('ui.jl.count', { n: count }) : '';
    const error = dialog.querySelector('[data-role="error"]');
    error.hidden = !(parsed && !parsed.ok);
    error.replaceChildren(...(parsed && !parsed.ok ? [h('span', { class: 'code', text: parsed.code }), ' ', h('span', { class: 'notice-text', text: t(parsed.code) })] : []));
    if (!(parsed && parsed.ok)) { box.replaceChildren(); return; }
    const rows = parsed.joints.map((j) => {
      const input = h('input', { type: 'checkbox', 'data-joint': String(j.index), 'aria-label': `${t('ui.jl.choose')} ${j.index + 1}`, disabled: !j.valid });
      input.checked = chosen.has(j.index);
      input.addEventListener('change', () => {
        if (input.checked) chosen.add(j.index);
        else chosen.delete(j.index);
        renderList();
      });
      return h('tr', { class: j.valid ? null : 'is-muted', 'data-row': String(j.index) }, [
        h('td', {}, [input]),
        h('th', { scope: 'row', text: j.name }),
        h('td', { class: 'num', text: j.dipDirection === null ? '–' : formatAngle(j.dipDirection) }),
        h('td', { class: 'num', text: j.dip === null ? '–' : formatAngle(j.dip) }),
        h('td', { class: j.valid ? null : 'verdict-bad', text: j.valid ? '' : t(`ui.jl.reason.${j.reason}`) }),
      ]);
    });
    box.replaceChildren(h('div', { class: 'table-wrap' }, [h('table', { class: 'compact jl-table', 'aria-label': t('ui.jl.list') }, [
      h('thead', {}, [h('tr', {}, [h('th', { class: 'visually-hidden', text: t('ui.jl.choose') }), h('th', { scope: 'col', text: t('ui.jl.name') }),
        h('th', { class: 'num', scope: 'col', text: t('ui.jl.dipDirection') }), h('th', { class: 'num', scope: 'col', text: t('ui.jl.dip') }), h('th', { scope: 'col', text: t('ui.jl.problem') })])]),
      h('tbody', {}, rows),
    ])]));
  }

  function render() {
    const area = h('textarea', { rows: '3', class: 'jl-link', spellcheck: 'false', autocomplete: 'off', 'aria-label': t('ui.jl.link'), 'data-role': 'link' });
    area.value = text;
    area.addEventListener('input', () => { text = area.value; read(); renderList(); });
    dialog.replaceChildren(
      h('form', { method: 'dialog', class: 'template-form', onSubmit: (e) => e.preventDefault() }, [
        h('h2', { id: 'jl-title', text: t('ui.jl.title') }),
        h('div', { class: 'field field-wide' }, [h('label', { text: t('ui.jl.link') }), area]),
        h('p', { class: 'hint', text: t('ui.jl.hint') }),
        h('p', { class: 'notice notice-error', 'data-role': 'error', hidden: true }),
        h('div', { 'data-role': 'list' }),
        h('p', { class: 'hint', 'data-role': 'count' }),
        h('div', { class: 'dialog-actions' }, [
          h('button', { type: 'button', class: 'btn', 'data-action': 'cancel', text: t('ui.jl.cancel'), onClick: () => dialog.close() }),
          h('button', { type: 'button', class: 'btn btn-primary', 'data-action': 'apply', text: t('ui.jl.apply'), disabled: true, onClick: apply }),
        ]),
      ]),
    );
    renderList();
  }

  function apply() {
    const picks = jointsToApply(chosenJoints());
    if (!picks) return;
    dialog.close();
    onApply(picks);
  }

  return {
    open() {
      text = '';
      read();
      render();
      dialog.showModal();
      dialog.querySelector('[data-role="link"]').focus();
    },
    /** For the browser check: the link as if it had been typed. */
    setLink(value) {
      text = value;
      read();
      render();
    },
    /** The language changed while the form is open. */
    refresh() {
      if (dialog.open) render();
    },
  };
}
