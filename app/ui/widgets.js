// Adapted from GroundSlide app/ui/widgets.js (SPEC_ETAPPE2A 5.1, 5.3): element helper, fields with unit, number input.
// Small building blocks of the input parts.

import { parseNumber, formatNumber } from '../lib/numbers.js';
import { icon } from './icons.js';

/** Create an element. props: class, text, on<Event>, any attribute; false / null / undefined are skipped. */
export function h(tag, props = {}, children = []) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'text') el.textContent = value;
    else if (key.startsWith('on')) el.addEventListener(key.slice(2).toLowerCase(), value);
    else el.setAttribute(key, value === true ? '' : value);
  }
  for (const child of [].concat(children)) if (child !== null && child !== undefined && child !== false) el.append(child);
  return el;
}

/** Button with a symbol and an accessible name (also as tooltip). */
export function iconButton({ name, label, onClick, danger = false, path, disabled = false }) {
  return h('button', {
    type: 'button', class: `btn btn-icon${danger ? ' btn-icon-danger' : ''}`, 'aria-label': label, title: label, 'data-path': path, disabled, onClick,
  }, [icon(name)]);
}

let counter = 0;
export const uid = (prefix) => `${prefix}-${++counter}`;

/**
 * Number input. Shows the value unrounded with a point (or the unreadable text of the session); reads point or comma.
 * ctx: { invalid: Map(path -> { text, code }), edit(mutate), markInput(input, code), model() }.
 * `set(model, parsed)` writes the value to the model (lib/model-edit.js).
 */
export function numberInput(ctx, { path, get, set, placeholder, ariaLabel, onEdited, parse = parseNumber, format = formatNumber }) {
  const entry = ctx.invalid.get(path);
  const input = h('input', {
    type: 'text', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', 'data-path': path, placeholder, 'aria-label': ariaLabel,
  });
  input.value = entry ? entry.text : format(get(ctx.model()));
  input.addEventListener('input', () => {
    const parsed = parse(input.value);
    const code = parsed.code ?? 'APP_NUMBER_INVALID';
    if (parsed.ok) ctx.invalid.delete(path);
    else ctx.invalid.set(path, { text: input.value, code });
    ctx.markInput(input, parsed.ok ? null : code);
    ctx.edit((model) => set(model, parsed));
    if (onEdited) onEdited(parsed, input);
  });
  if (entry) ctx.markInput(input, entry.code);
  return input;
}

/** Text input; every change goes to the model. */
export function textInput(ctx, { path, get, set, ariaLabel, multiline = false, placeholder }) {
  const input = h(multiline ? 'textarea' : 'input', {
    'data-path': path, 'aria-label': ariaLabel, autocomplete: 'off', spellcheck: 'false', placeholder, ...(multiline ? { rows: '2' } : { type: 'text' }),
  });
  const entry = ctx.invalid.get(path);
  input.value = entry ? entry.text : (get(ctx.model()) ?? '');
  input.addEventListener('input', () => ctx.edit((model) => set(model, input.value)));
  return input;
}

/** Select. `options` = [{ value, label }]. */
export function selectInput({ path, options, value, onChange, ariaLabel, disabled = false }) {
  const select = h('select', { 'data-path': path, 'aria-label': ariaLabel, disabled }, options.map((o) => h('option', { value: o.value, text: o.label })));
  select.value = value;
  select.addEventListener('change', () => onChange(select.value));
  return select;
}

/** Labelled field with the unit inside the control on the right and a line for the error text. */
export function field({ label, unit, control, path, wide = false }) {
  const id = uid('f');
  control.id = id;
  return h('div', { class: `field${wide ? ' field-wide' : ''}`, 'data-field': path }, [
    h('label', { for: id, text: label }),
    h('div', { class: 'field-control' }, [control, unit ? h('span', { class: 'field-unit', text: unit }) : null]),
    h('span', { class: 'field-error', hidden: true }),
  ]);
}

export function numberField(ctx, { label, unit, path, get, set, placeholder, onEdited }) {
  return field({ label, unit, path, control: numberInput(ctx, { path, get, set, placeholder, ariaLabel: label, onEdited }) });
}

export function textField(ctx, { label, path, get, set, multiline, placeholder }) {
  return field({ label, path, wide: true, control: textInput(ctx, { path, get, set, ariaLabel: label, multiline, placeholder }) });
}

export function selectField({ label, path, options, value, onChange, disabled }) {
  return field({ label, path, control: selectInput({ path, options, value, onChange, ariaLabel: label, disabled }) });
}

/** Checkbox as switch with label text. */
export function switchInput({ label, checked, onChange, path }) {
  const input = h('input', { type: 'checkbox', 'data-path': path, checked });
  input.checked = !!checked;
  input.addEventListener('change', () => onChange(input.checked));
  return h('label', { class: 'check' }, [input, h('span', { text: label })]);
}
