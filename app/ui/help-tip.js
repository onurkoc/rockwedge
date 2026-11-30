// Operating hint as a tooltip at a small "?" (mouse over or keyboard focus; Esc hides it). Same behaviour as the one in ui/sketch.js
// (from GroundSlide app/ui/sketch.js), as a part of its own for the tab "3D".

import { placeTooltip, tooltipMaxWidth } from '../lib/tooltip-position.js';
import { h } from './widgets.js';

/** Returns { element, setText(text, buttonLabel) }. */
export function createHelpTip() {
  const button = h('button', { type: 'button', class: 'sketch-help-button' }, [h('span', { text: '?', 'aria-hidden': 'true' })]);
  const tip = h('span', { class: 'sketch-help-tip', 'aria-hidden': 'true' });
  const wrap = h('span', { class: 'sketch-help' }, [button, tip]);
  const state = { hover: false, focus: false, dismissed: false };
  const place = () => {
    const viewport = { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight };
    tip.style.maxWidth = `${tooltipMaxWidth(viewport.width)}px`;
    const a = button.getBoundingClientRect();
    const box = tip.getBoundingClientRect();
    const { left, top } = placeTooltip({ anchor: a, tip: { width: box.width, height: box.height }, viewport });
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  };
  const update = () => {
    const open = (state.hover || state.focus) && !state.dismissed;
    wrap.classList.toggle('is-open', open);
    if (open) place();
  };
  button.addEventListener('mouseenter', () => { state.hover = true; update(); });
  wrap.addEventListener('mouseleave', () => { state.hover = false; if (!state.focus) state.dismissed = false; update(); });
  button.addEventListener('focus', () => { state.focus = true; update(); });
  button.addEventListener('blur', () => { state.focus = false; if (!state.hover) state.dismissed = false; update(); });
  button.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    state.dismissed = true;
    e.stopPropagation();
    update();
  });
  window.addEventListener('resize', () => { if (wrap.classList.contains('is-open')) place(); });
  return {
    element: wrap,
    setText(text, buttonLabel) {
      tip.textContent = text;
      button.setAttribute('aria-label', `${buttonLabel}: ${text}`);
      if (wrap.classList.contains('is-open')) place();
    },
  };
}
