// Button "Export graphic" of a tab (SPEC_ETAPPE2C 6): with several formats a small menu (SVG, PNG), with one format the button exports at once.

import { h } from './widgets.js';
import { icon } from './icons.js';

/**
 * formats    ['svg', 'png'] or ['png']
 * onExport   (format) => void
 * Returns { element, setTexts({ label, title, formatLabels: { svg, png } }), setDisabled(on) }.
 */
export function createExportButton({ formats, onExport }) {
  const label = h('span', { 'data-label': '' });
  const button = h('button', { type: 'button', class: 'btn btn-small', 'data-action': 'export-graphic', 'aria-haspopup': formats.length > 1 ? 'menu' : null, 'aria-expanded': formats.length > 1 ? 'false' : null }, [icon('download'), label]);
  const menu = formats.length > 1 ? h('ul', { class: 'menu', role: 'menu', hidden: true }) : null;
  const element = h('span', { class: 'export-menu' }, [button, menu]);
  let disabled = false;
  const close = () => {
    if (!menu) return;
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
  };
  const outside = (e) => { if (!element.contains(e.target)) close(); };
  document.addEventListener('pointerdown', outside, true);
  element.addEventListener('keydown', (e) => { if (e.key === 'Escape') { close(); button.focus(); } });
  button.addEventListener('click', () => {
    if (disabled) return;
    if (!menu) { onExport(formats[0]); return; }
    const open = menu.hidden;
    menu.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (open) menu.querySelector('button')?.focus();
  });
  if (menu) {
    for (const f of formats) {
      const item = h('button', { type: 'button', role: 'menuitem', class: 'menu-item', 'data-format': f, onClick: () => { close(); onExport(f); } });
      menu.append(h('li', { role: 'none' }, [item]));
    }
  }
  return {
    element,
    setTexts({ label: text, title, formatLabels = {} }) {
      label.textContent = text;
      button.title = title ?? '';
      if (menu) for (const item of menu.querySelectorAll('[data-format]')) item.textContent = formatLabels[item.dataset.format] ?? item.dataset.format.toUpperCase();
    },
    setDisabled(on) {
      disabled = !!on;
      button.disabled = disabled;
      if (disabled) close();
    },
  };
}
