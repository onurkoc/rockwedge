// Tab "Stereonet" (SPEC_ETAPPE2B 5, 6): the Schmidt net with the joints, the axis and the lines of intersection.
// What is drawn is decided in lib/net-data.js and lib/net-draw.js (no DOM); this file puts the SVG into the drawing area,
// redraws it when the area changes its size, and shows the tooltip of an element. No zoom.

import { translate } from '../lib/i18n.js';
import { buildNetData } from '../lib/net-data.js';
import { netLayout, netSvg } from '../lib/net-draw.js';
import { placeTooltip, tooltipMaxWidth } from '../lib/tooltip-position.js';
import { h } from './widgets.js';
import { createExportButton } from './export-menu.js';
import { buildMarkupExport } from './svg-export.js';
import { NET_WIDTH_PX } from '../lib/page-graphic.js';

/**
 * container: the element of the tab; getLang(): current language; onExport(format): the button "Export graphic" ('svg' | 'png', SPEC_ETAPPE2C 6).
 * Returns { update(model), redraw(), exportSvg() }.
 */
export function createStereonetView({ container, getLang, onExport = null }) {
  const t = (key, params) => translate(getLang(), key, params);
  let model = null;
  let showGrid = true; // not saved (SPEC_ETAPPE2B 6)
  let size = { width: 0, height: 0 };

  const gridBox = h('input', { type: 'checkbox', id: 'sn-grid', checked: true });
  gridBox.addEventListener('change', () => {
    showGrid = gridBox.checked;
    draw();
  });
  const gridText = h('span');
  const exportButton = createExportButton({ formats: ['svg', 'png'], onExport: (format) => onExport && onExport(format) });
  const bar = h('div', { class: 'sketch-bar', role: 'toolbar' }, [h('label', { class: 'sketch-field', for: 'sn-grid' }, [gridBox, gridText]), exportButton.element]);
  const labelBar = () => exportButton.setTexts({ label: t('ui.export.graphic'), title: t('ui.export.graphicTitle'), formatLabels: { svg: t('ui.export.svg'), png: t('ui.export.png') } });
  labelBar();
  const holder = h('div', { class: 'net-holder' });
  const canvas = h('div', { class: 'sketch-canvas net-canvas' }, [holder]);
  const tip = h('div', { class: 'net-tip', 'aria-hidden': 'true' });
  container.replaceChildren(bar, canvas, tip);

  function draw() {
    if (size.width <= 0 || size.height <= 0) return; // the tab is hidden: it draws when it gets a size
    bar.setAttribute('aria-label', t('ui.sn.tools'));
    gridText.textContent = t('ui.sn.grid');
    labelBar();
    const layout = netLayout(buildNetData(model), size.width, size.height, t);
    holder.innerHTML = netSvg(layout, { grid: showGrid }, t('ui.sn.graphic')); // every text in it is escaped by lib/net-draw.js
    hideTip();
  }

  new ResizeObserver((entries) => {
    const r = entries[0].contentRect;
    size = { width: Math.floor(r.width), height: Math.floor(r.height) };
    draw();
  }).observe(canvas);

  // ---------- tooltip of an element (values of the joint, the axis, the line of intersection) ----------

  function hideTip() {
    tip.style.display = 'none';
  }
  function showTip(el, x, y) {
    tip.textContent = el.dataset.tip;
    tip.style.maxWidth = `${tooltipMaxWidth(window.innerWidth)}px`;
    tip.style.display = 'block';
    const box = tip.getBoundingClientRect();
    const at = placeTooltip({ anchor: { left: x, top: y, right: x, bottom: y }, tip: { width: box.width, height: box.height }, viewport: { width: window.innerWidth, height: window.innerHeight }, gap: 14 });
    tip.style.left = `${at.left}px`;
    tip.style.top = `${at.top}px`;
  }
  canvas.addEventListener('pointermove', (e) => {
    const el = e.target instanceof Element ? e.target.closest('[data-tip]') : null;
    if (!el) hideTip();
    else showTip(el, e.clientX, e.clientY);
  });
  canvas.addEventListener('pointerleave', hideTip);

  draw();

  return {
    /** The model as it is now (also while it is invalid or a calculation is pending): the net follows the input at once. */
    update(next) {
      model = next;
      draw();
    },
    /** Language changed. */
    redraw: draw,
    /**
     * The net for the page of the result document (SPEC_ETAPPE2C 14 point 6): drawn again, about 90 mm wide, square, light. Returns { text, width, height }.
     */
    pageSvg({ widthPx = NET_WIDTH_PX } = {}) {
      const layout = netLayout(buildNetData(model), widthPx, widthPx, t);
      return buildMarkupExport({ markup: netSvg(layout, { grid: showGrid }, t('ui.sn.graphic')), width: layout.w, height: layout.h, haloCopy: false });
    },
    /**
     * The net as one standalone SVG in the light colour scheme (SPEC_ETAPPE2C 6): the size and the grid as on the screen, without tooltip areas.
     * Returns { text, width, height }; throws when the tab has no size. The screen stays as it is.
     */
    exportSvg() {
      if (size.width <= 0 || size.height <= 0) throw new Error('nothing to export');
      const layout = netLayout(buildNetData(model), size.width, size.height, t);
      return buildMarkupExport({ markup: netSvg(layout, { grid: showGrid }, t('ui.sn.graphic')), width: layout.w, height: layout.h });
    },
  };
}
