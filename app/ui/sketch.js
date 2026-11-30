// Tab "Cross-section" (SPEC_ETAPPE2A 6.1 to 6.4): the graphic with outline, wedge traces, apexes, labels, bolts, arrows,
// axes, grid, zoom, pan, fit, full screen, mouse position, tooltip "?", colours and legend, and editing with the mouse
// (drag corners and the collars of bolts, double click, tool "set bolt", undo and redo buttons).
// Pattern from GroundSlide app/ui/sketch.js (tool bar, axes, tooltip, handles, drag, double click).
// What is drawn is decided in lib/section-draw.js, what the mouse changes in lib/section-edit.js; this file only turns it into SVG
// for the current view and passes the events on.

import { translate } from '../lib/i18n.js';
import { worldToScreen, screenToWorld, fitView, zoomAt, panBy, resizeView } from '../lib/view.js';
import { viewTicks } from '../lib/axes.js';
import { GRID_CHOICES, gridLines, isGridChoice, snapStepFor } from '../lib/grid-step.js';
import {
  allHandles, pickHandle, dragValues, setHandleValues, editFields, canDeleteCorner, deleteCorner, deleteBoltAt, sectionEdges, hitEdge,
  insertCornerOnEdge, outlineCatch, addBoltAt, CATCH_PX, DRAG_MIN_PX,
} from '../lib/section-edit.js';
import { openNodeEditor } from './node-editor.js';
import { parseArc, formatArc } from '../lib/arc.js';
import { buildDrawing, svgArcFlags, wedgeAtPoint } from '../lib/section-draw.js';
import { wedgeColorVar } from '../lib/colors.js';
import { layoutLabels, estimateTextWidth } from '../lib/label-layout.js';
import { labelItems, arrowsBox, axisTexts, boltNamePosition } from '../lib/label-items.js';
import { legendItems } from '../lib/legend.js';
import { formatCoordinate } from '../lib/numbers.js';
import { formatTrendPlunge } from '../lib/direction.js';
import { placeTooltip, tooltipMaxWidth } from '../lib/tooltip-position.js';
import { h, iconButton } from './widgets.js';
import { createExportButton } from './export-menu.js';
import { buildSketchExport } from './svg-export.js';
import { pageGraphic, PAGE_WIDTH_PX, FONT_PX, mmToPx, MAX_HEIGHT_MM } from '../lib/page-graphic.js';
import { icon } from './icons.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const LABEL_FONT = 12; // px
const LINE_HEIGHT = 15; // px
const FIT_MARGIN = 56; // px around the drawing when fitting: room for labels and axes

function s(tag, attrs = {}, children = []) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v === true ? '' : v);
  for (const c of [].concat(children)) if (c !== null && c !== undefined) el.append(c);
  return el;
}

const text = (str) => document.createTextNode(str);
const px = (n) => (Math.round(n * 100) / 100).toString();

/** Measure text with the font of the labels; falls back to an estimate when no 2D context exists. */
const measurer = (() => {
  let ctx = null;
  try {
    ctx = document.createElement('canvas').getContext('2d');
  } catch {
    ctx = null;
  }
  return (str, bold, font = LABEL_FONT) => {
    if (!ctx) return estimateTextWidth(str, font);
    ctx.font = `${bold ? '600 ' : ''}${font}px system-ui, sans-serif`;
    return Math.ceil(ctx.measureText(str).width);
  };
})();

/**
 * container   the element that holds tool bar, drawing area and legend
 * getLang     current language
 * edit        what the graphic needs to change the model (the page keeps model, history and calculation in order); null: no editing
 *   canEdit()          may the model be edited now
 *   begin()            a drag begins (true) or is refused (false)
 *   change(mutate)     during the drag: mutate(model); the page draws again and calculates at most every 100 ms
 *   end()              the drag is over: one step of the history, calculation at once
 *   commit(mutate)     one edit that is one step (double click, input field, tool): begin, mutate, end
 * onSelect(code)      a click on the trace of a wedge selects it (SPEC_ETAPPE2A 6.1)
 * onColorMode(mode)   the choice of the colour changed ('code' | 'fs'): the table follows
 * onSelectBolt(id)    a click on a bolt (collar, end or line) chooses it (SPEC_ETAPPE2C 3)
 * onOptimize()        the button "Optimise bolt"
 * onExport(format)    the button "Export graphic" ('svg' | 'png', SPEC_ETAPPE2C 6)
 */
export function createSketch({ container, getLang, edit = null, onSelect = null, onColorMode = null, onSelectBolt = null, onOptimize = null, onExport = null }) {
  const t = (key, params) => translate(getLang(), key, params);

  let model = null;
  let calc = null;
  let drawing = buildDrawing(null, null);
  let hidden = new Set(); // codes switched off in the result table
  let selected = null; // code of the wedge selected in the result table (drawn with a stronger outline)
  let view = { scale: 1, x0: 0, y0: 0 };
  let size = { width: 0, height: 0 };
  let lastSize = null;
  let hasView = false;
  let pendingFit = true;
  let showGrid = true;
  let gridChoice = 'auto';
  let colorMode = 'code'; // 'code' | 'fs'
  let drag = null; // { id, kind: 'pan' | 'handle', handle, polygon, startX, startY, lastX, lastY, active }
  let justPanned = false; // the click after a pan sets no bolt
  let snapOn = true;
  let selectedBoltId = null; // the chosen bolt (SPEC_ETAPPE2C 3)
  let labelFont = LABEL_FONT; // text size of the labels; the page graphic of the result document uses 8 pt (SPEC_ETAPPE2C 14 point 6)
  let lineHeight = LINE_HEIGHT;
  let pageMode = false; // true while the graphic of the result document is made: every label lies inside the frame (SPEC_ETAPPE2C 15 point 1)
  let optimizeEnabled = false;
  let boltTool = false; // the tool "set bolt" (SPEC_ETAPPE2A 6.4)
  let handleList = [];
  let handleEls = new Map(); // id -> circle in the SVG (hover without drawing again)
  let hoverId = null;
  let readout = null; // { id, text }: coordinates at the node while it is dragged
  let editor = null;
  let historyState = { canUndo: false, canRedo: false, onUndo: null, onRedo: null };
  let autoFit = false; // true while the view is the fitted one: a change of the area size fits again (until the user zooms or pans)

  const coords = h('span', { class: 'sketch-coords num', 'aria-live': 'off' });
  const empty = h('div', { class: 'sketch-empty hint' });
  const svg = s('svg', { role: 'img', class: 'sketch-svg' });
  const canvas = h('div', { class: 'sketch-canvas', tabindex: '0' }, [svg, empty, coords]);
  const legend = h('ul', { class: 'sketch-legend' });
  const bar = h('div', { class: 'sketch-bar', role: 'toolbar' });
  container.replaceChildren(bar, canvas, legend);

  // ---------- full screen ----------

  const canFullscreen = typeof document.fullscreenEnabled === 'boolean' && document.fullscreenEnabled && typeof container.requestFullscreen === 'function';
  const isFullscreen = () => document.fullscreenElement === container;
  function toggleFullscreen() {
    if (isFullscreen()) document.exitFullscreen().catch(() => {});
    else if (canFullscreen) container.requestFullscreen().catch(() => {});
  }
  document.addEventListener('fullscreenchange', () => renderBar());

  // ---------- tool bar ----------

  const gridSelect = h('select', { class: 'sketch-select', id: 'sketch-grid-width' });
  gridSelect.addEventListener('change', () => {
    const value = gridSelect.value === 'auto' ? 'auto' : Number(gridSelect.value);
    if (isGridChoice(value)) gridChoice = value;
    render();
  });
  const undoButton = h('button', { type: 'button', class: 'btn btn-icon', 'data-action': 'undo', onClick: () => historyState.onUndo && historyState.onUndo() }, [icon('undo')]);
  const redoButton = h('button', { type: 'button', class: 'btn btn-icon', 'data-action': 'redo', onClick: () => historyState.onRedo && historyState.onRedo() }, [icon('redo')]);
  const boltToolButton = h('button', { type: 'button', class: 'btn btn-small', 'data-action': 'bolt-tool', onClick: () => setBoltTool(!boltTool) }, [icon('bolt'), h('span', { 'data-label': '' })]);
  const exportButton = createExportButton({ formats: ['svg', 'png'], onExport: (format) => onExport && onExport(format) });
  const optimizeButton = h('button', { type: 'button', class: 'btn btn-small', 'data-action': 'optimize-bolt', onClick: () => onOptimize && onOptimize() }, [icon('bolt'), h('span', { 'data-label': '' })]);
  const colorSelect = h('select', { class: 'sketch-select', id: 'sketch-color' });
  colorSelect.addEventListener('change', () => {
    colorMode = colorSelect.value === 'fs' ? 'fs' : 'code';
    render();
    renderLegend();
    if (onColorMode) onColorMode(colorMode);
  });

  /** Operating hint as a tooltip at a small "?" (mouse over or keyboard focus; Esc hides it). */
  function createHelpTip() {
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
    const setText = (str) => {
      tip.textContent = str;
      button.setAttribute('aria-label', `${t('ui.sk.hintButton')}: ${str}`);
      if (wrap.classList.contains('is-open')) place();
    };
    return { element: wrap, setText };
  }
  const helpTip = createHelpTip();

  function renderBar() {
    helpTip.setText(t('ui.sk.hint'));
    const gridHadFocus = document.activeElement === gridSelect;
    const colorHadFocus = document.activeElement === colorSelect;
    gridSelect.replaceChildren(...GRID_CHOICES.map((c) => h('option', { value: String(c), text: c === 'auto' ? t('ui.sk.gridAuto') : `${c} m` })));
    gridSelect.value = String(gridChoice);
    colorSelect.replaceChildren(h('option', { value: 'code', text: t('ui.sk.colorCode') }), h('option', { value: 'fs', text: t('ui.sk.colorFs') }));
    colorSelect.value = colorMode;
    const fullBtn = h('button', { type: 'button', class: 'btn btn-small', 'aria-pressed': String(isFullscreen()), disabled: !canFullscreen, title: canFullscreen ? null : t('ui.sk.fullscreenNone'), onClick: toggleFullscreen }, [
      icon('fullscreen'), h('span', { text: t(isFullscreen() ? 'ui.sk.fullscreenExit' : 'ui.sk.fullscreen') }),
    ]);
    const check = h('input', { type: 'checkbox', checked: showGrid });
    check.checked = showGrid;
    check.addEventListener('change', () => { showGrid = check.checked; render(); });
    const snapCheck = h('input', { type: 'checkbox', checked: snapOn, 'data-action': 'snap' });
    snapCheck.checked = snapOn;
    snapCheck.addEventListener('change', () => { snapOn = snapCheck.checked; });
    bar.setAttribute('aria-label', t('ui.sk.tools'));
    renderHistoryButtons();
    boltToolButton.querySelector('[data-label]').textContent = t('ui.sk.boltTool');
    boltToolButton.title = t('ui.sk.boltToolHint');
    boltToolButton.setAttribute('aria-pressed', String(boltTool));
    optimizeButton.querySelector('[data-label]').textContent = t('ui.btn.optimize');
    optimizeButton.title = t('ui.btn.optimizeHint');
    optimizeButton.disabled = !optimizeEnabled;
    exportButton.setTexts({ label: t('ui.export.graphic'), title: t('ui.export.graphicTitle'), formatLabels: { svg: t('ui.export.svg'), png: t('ui.export.png') } });
    bar.replaceChildren(
      undoButton,
      redoButton,
      h('button', { type: 'button', class: 'btn btn-small', 'data-action': 'fit', onClick: () => fit() }, [icon('fit'), h('span', { text: t('ui.sk.fit') })]),
      fullBtn,
      iconButton({ name: 'zoomIn', label: t('ui.sk.zoomIn'), onClick: () => zoomCentre(1.4) }),
      iconButton({ name: 'zoomOut', label: t('ui.sk.zoomOut'), onClick: () => zoomCentre(1 / 1.4) }),
      helpTip.element,
      h('label', { class: 'check' }, [check, h('span', { text: t('ui.sk.grid') })]),
      h('label', { class: 'check' }, [snapCheck, h('span', { text: t('ui.sk.snap') })]),
      h('label', { class: 'sketch-field', for: 'sketch-grid-width' }, [h('span', { text: t('ui.sk.gridWidth') }), gridSelect]),
      boltToolButton,
      optimizeButton,
      exportButton.element,
      h('label', { class: 'sketch-field', for: 'sketch-color' }, [h('span', { text: t('ui.sk.color') }), colorSelect]),
    );
    if (gridHadFocus) gridSelect.focus();
    if (colorHadFocus) colorSelect.focus();
  }

  /** Undo and redo (SPEC_ETAPPE2A 6.4): two buttons, locked when there is nothing to undo or redo. */
  function renderHistoryButtons() {
    for (const [button, key, enabled] of [[undoButton, 'ui.edit.undo', historyState.canUndo], [redoButton, 'ui.edit.redo', historyState.canRedo]]) {
      button.disabled = !enabled;
      button.title = t(key);
      button.setAttribute('aria-label', t(key));
    }
  }

  /** The tool "set bolt" on or off (Esc, the switch). */
  function setBoltTool(on) {
    if (boltTool === on) return;
    boltTool = on;
    if (on) closeEditor();
    boltToolButton.setAttribute('aria-pressed', String(on));
    canvas.classList.toggle('is-bolt-tool', on);
    setHover(null);
    render();
  }

  // ---------- legend ----------

  function renderLegend() {
    legend.setAttribute('aria-label', t('ui.sk.legend'));
    const sia = model && model.analysis && model.analysis.mode === 'sia';
    const items = legendItems(drawing.wedges, colorMode, !!sia);
    const nodes = [];
    if (colorMode === 'fs') nodes.push(h('li', { class: 'legend-title', text: t(sia ? 'ui.sk.legendMu' : 'ui.sk.legendFs') }));
    for (const item of items) {
      const swatch = h('span', { class: 'swatch', 'aria-hidden': 'true' });
      swatch.style.background = `var(${item.colorVar})`;
      const label = item.kind === 'wedge' ? item.code : item.kind === 'stable' ? t('ui.sk.legendStable') : item.text;
      nodes.push(h('li', { class: 'legend-item' }, [swatch, h('span', { class: 'num', text: label })]));
    }
    legend.replaceChildren(...nodes);
  }

  // ---------- view ----------

  function setSize(width, height) {
    const usable = width > 0 && height > 0;
    size = { width, height };
    if (usable && (pendingFit || autoFit) && drawing.bounds) {
      lastSize = { width, height };
      fit();
      return;
    }
    if (usable) {
      if (hasView && lastSize) view = resizeView(view, lastSize, size);
      lastSize = { width, height };
    }
    render();
  }

  /** Fit outline, traces and bolts into the area (SPEC_ETAPPE2A 6.1). */
  function fit() {
    if (!drawing.bounds || size.width <= 0 || size.height <= 0) {
      pendingFit = true;
      render();
      return;
    }
    pendingFit = false;
    autoFit = true;
    view = fitView(drawing.bounds, size, FIT_MARGIN);
    lastSize = { ...size };
    hasView = true;
    render();
  }

  function zoomCentre(factor) {
    autoFit = false;
    view = zoomAt(view, size.width / 2, size.height / 2, factor);
    render();
  }

  const pointer = (e) => {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  function showCoords(e) {
    const [sx, sy] = pointer(e);
    const [x, y] = screenToWorld(view, sx, sy);
    coords.textContent = drawing.bounds ? t('ui.sk.coords', { x: formatCoordinate(x), y: formatCoordinate(y) }) : '';
  }

  canvas.addEventListener('wheel', (e) => {
    if (!drawing.bounds) return;
    e.preventDefault();
    autoFit = false;
    const [sx, sy] = pointer(e);
    view = zoomAt(view, sx, sy, Math.min(Math.max(Math.exp(-e.deltaY * 0.0015), 0.5), 2));
    render();
    showCoords(e);
  }, { passive: false });

  // ---------- editing with the mouse (SPEC_ETAPPE2A 6.4) ----------

  const canEditNow = () => !!edit && edit.canEdit() && !!model;
  /** Corners can always be dragged; the collar of a bolt only with a valid result (the outline of the result is its base). */
  const acceptHandle = (handle) => handle.type === 'corner' || drawing.hasResult;
  const worldAt = (sx, sy) => screenToWorld(view, sx, sy);
  const snapStep = () => snapStepFor(snapOn, gridChoice, view.scale);

  function setHover(id) {
    if (id === hoverId) return;
    const previous = handleEls.get(hoverId);
    hoverId = id;
    if (previous) previous.classList.remove('is-active');
    const next = handleEls.get(id);
    if (next) next.classList.add('is-active');
    canvas.classList.toggle('is-over-handle', id !== null);
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !drawing.bounds) return;
    const [sx, sy] = pointer(e);
    // pressing beside a handle moves the view as before; no handles while the tool "set bolt" is on
    const handle = boltTool || !canEditNow() ? null : pickHandle(handleList, sx, sy, toScreen, CATCH_PX, acceptHandle);
    justPanned = false;
    canvas.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, kind: handle ? 'handle' : 'pan', handle, polygon: drawing.polygon, startX: e.clientX, startY: e.clientY, lastX: e.clientX, lastY: e.clientY, active: false };
  });

  /** Move the node under the pointer: the value goes into the model (corners snapped to the grid width when "Snap" is on). */
  function moveNode(e) {
    const [sx, sy] = pointer(e);
    const [x, y] = worldAt(sx, sy);
    const values = dragValues(drag.handle, [x, y], snapStep(), drag.polygon);
    if (!values) return;
    readout = drag.handle.type === 'boltEnd'
      ? { id: drag.handle.id, text: t('ui.sk.boltReadout', { length: formatCoordinate(values.length) }) }
      : { id: drag.handle.id, text: t('ui.sk.coords', { x: formatCoordinate(values.x), y: formatCoordinate(values.y) }) };
    edit.change((m) => setHandleValues(m, drag.handle, values));
  }

  canvas.addEventListener('pointermove', (e) => {
    showCoords(e);
    if (!drag) {
      if (!boltTool && canEditNow()) {
        const [sx, sy] = pointer(e);
        setHover(pickHandle(handleList, sx, sy, toScreen, CATCH_PX, acceptHandle)?.id ?? null);
      }
      return;
    }
    if (drag.id !== e.pointerId) return;
    if (!drag.active) {
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < DRAG_MIN_PX) return; // under 3 px: not a drag
      if (drag.kind === 'handle') {
        if (!edit.begin()) { // locked
          releasePointer(e);
          drag = null;
          return;
        }
        canvas.classList.add('is-moving-node');
        justPanned = true; // the click after a drag selects nothing
      } else {
        canvas.classList.add('is-dragging');
        justPanned = true; // the click after a pan sets no bolt
        autoFit = false;
      }
      drag.active = true;
    }
    if (drag.kind === 'pan') {
      view = panBy(view, e.clientX - drag.lastX, e.clientY - drag.lastY);
      drag.lastX = e.clientX;
      drag.lastY = e.clientY;
      render();
    } else {
      moveNode(e);
    }
  });

  function releasePointer(e) {
    if (e && canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
  }

  const endDrag = (e) => {
    releasePointer(e);
    const finished = drag;
    drag = null;
    canvas.classList.remove('is-dragging', 'is-moving-node');
    if (finished && finished.kind === 'handle' && finished.active) {
      readout = null;
      edit.end(); // one step of the history from pressing to releasing; the calculation at the end
      render();
    }
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('pointerleave', () => {
    if (!drag) setHover(null);
  });

  // a click on the trace of a wedge selects it (not after a drag, not on a handle, not with the tool "set bolt")
  canvas.addEventListener('click', (e) => {
    if (boltTool || e.button !== 0 || justPanned || e.detail > 1 || !onSelect || !drawing.bounds) return;
    const [sx, sy] = pointer(e);
    const handle = pickHandle(handleList, sx, sy, toScreen, CATCH_PX, acceptHandle);
    if (handle) {
      if (handle.type !== 'corner' && onSelectBolt) onSelectBolt(handle.boltId); // the collar or the end of a bolt: choose the bolt
      return;
    }
    const bolt = boltAtPoint(sx, sy);
    if (bolt && onSelectBolt) {
      onSelectBolt(bolt.id);
      return;
    }
    const wedge = wedgeAtPoint(drawing.wedges, worldAt(sx, sy));
    if (wedge) onSelect(wedge.code);
  });

  /** The bolt whose drawn line is closer than 6 px to the point (screen coordinates), or null. */
  function boltAtPoint(sx, sy) {
    let best = null;
    for (const b of drawing.bolts) {
      const [x1, y1] = toScreen(b.from);
      const [x2, y2] = toScreen(b.to);
      const dx = x2 - x1;
      const dy = y2 - y1;
      const l2 = dx * dx + dy * dy;
      const k = l2 > 0 ? Math.max(0, Math.min(1, ((sx - x1) * dx + (sy - y1) * dy) / l2)) : 0;
      const d = Math.hypot(sx - (x1 + k * dx), sy - (y1 + k * dy));
      if (d <= 6 && (best === null || d < best.d)) best = { id: b.id, d };
    }
    return best;
  }

  // the tool "set bolt": a click closer than about 8 px to the outline sets a bolt (the second click of a double click does not)
  canvas.addEventListener('click', (e) => {
    if (!boltTool || e.button !== 0 || !canEditNow()) return;
    if (justPanned) {
      justPanned = false;
      return;
    }
    if (e.detail > 1) return;
    const [sx, sy] = pointer(e);
    const near = outlineCatch(drawing.polygon, worldAt(sx, sy), view.scale);
    if (near) edit.commit((m) => addBoltAt(m, near.point));
  });

  function closeEditor() {
    if (editor) editor.close();
  }

  /** Double click on a corner or on the collar of a bolt: the small input field. */
  function openEditor(handle) {
    closeEditor();
    const [sx, sy] = toScreen([handle.x, handle.y]);
    const corner = handle.type === 'corner';
    const labels = { x: [t('ui.f.x'), 'm'], y: [t('ui.f.y'), 'm'], b: [t('ui.f.arc'), '°'] };
    editor = openNodeEditor({
      host: canvas,
      anchor: { x: sx, y: sy },
      fields: editFields(model, handle).map((f) => ({ ...f, label: labels[f.key][0], unit: labels[f.key][1], ...(f.key === 'b' ? { parse: parseArc, format: formatArc } : {}) })),
      deleteLabel: t(corner ? 'ui.edit.deleteCorner' : 'ui.edit.deleteBolt'),
      canDelete: corner ? canDeleteCorner(model) : true,
      lang: getLang(),
      onApply: (values) => edit.commit((m) => setHandleValues(m, handle, values)),
      onDelete: () => edit.commit((m) => (corner ? deleteCorner(m, handle.index) : deleteBoltAt(m, handle.index))),
      onClose: () => {
        editor = null;
        canvas.focus(); // back to the graphic
      },
    });
  }

  // double click: on a corner or on the collar of a bolt the input field, on an edge a new corner, elsewhere nothing
  canvas.addEventListener('dblclick', (e) => {
    if (boltTool || !canEditNow() || !drawing.bounds) return;
    e.preventDefault(); // the double click neither zooms nor moves
    const [sx, sy] = pointer(e);
    const handle = pickHandle(handleList, sx, sy, toScreen, CATCH_PX, (hd) => hd.type !== 'boltEnd'); // the end of a bolt has no input field
    if (handle) {
      openEditor(handle);
      return;
    }
    const click = worldAt(sx, sy);
    if (!hitEdge(sectionEdges(model.section), click, view.scale)) return;
    const step = snapStep();
    edit.commit((m) => { insertCornerOnEdge(m, hitEdge(sectionEdges(m.section), click, view.scale)?.edge.index, click, step); });
  });

  // Esc ends the tool "set bolt" (also with the focus in the tool bar)
  container.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && boltTool && !e.defaultPrevented) {
      e.preventDefault();
      setBoltTool(false);
    }
  });
  canvas.addEventListener('keydown', (e) => {
    const actions = { '+': () => zoomCentre(1.4), '=': () => zoomCentre(1.4), '-': () => zoomCentre(1 / 1.4), 0: () => fit() };
    if (!actions[e.key] || !drawing.bounds) return;
    e.preventDefault();
    actions[e.key]();
  });

  // ---------- drawing ----------

  const toScreen = (p) => worldToScreen(view, p[0], p[1]);
  const pointsAttr = (poly) => poly.map((p) => toScreen(p).map(px).join(',')).join(' ');

  /** Path of the outline: lines and arcs from the bulge (SVG arc, radius in px). */
  function outlinePath() {
    const seg = drawing.segments;
    if (seg.length === 0) return '';
    const [sx0, sy0] = toScreen(seg[0].from);
    let d = `M${px(sx0)},${px(sy0)}`;
    for (const sg of seg) {
      const [x, y] = toScreen(sg.to);
      if (sg.kind === 'arc') {
        const r = sg.radius * view.scale;
        const { large, sweep } = svgArcFlags(sg);
        d += ` A${px(r)},${px(r)} 0 ${large} ${sweep} ${px(x)},${px(y)}`;
      } else d += ` L${px(x)},${px(y)}`;
    }
    return `${d} Z`;
  }

  function drawGrid(parent) {
    if (!showGrid) return;
    const { x, y } = gridLines(view, size, gridChoice);
    parent.append(s('g', { class: 'sk-grid' }, [
      ...x.map((p) => s('line', { x1: px(p), y1: 0, x2: px(p), y2: size.height })),
      ...y.map((p) => s('line', { x1: 0, y1: px(p), x2: size.width, y2: px(p) })),
    ]));
  }

  function drawAxes(parent) {
    const { x, y } = viewTicks(view, size);
    const parts = [
      s('line', { class: 'sk-axis-line', x1: 0, y1: size.height - 0.5, x2: size.width, y2: size.height - 0.5 }),
      s('line', { class: 'sk-axis-line', x1: 0.5, y1: 0, x2: 0.5, y2: size.height }),
    ];
    for (const m of x) parts.push(s('line', { class: 'sk-axis-line', x1: px(m.px), y1: size.height - 6, x2: px(m.px), y2: size.height }));
    for (const m of y) parts.push(s('line', { class: 'sk-axis-line', x1: 0, y1: px(m.px), x2: 6, y2: px(m.px) }));
    // where the texts stand is decided in lib/label-items.js (in the page graphic they lie inside the frame, SPEC_ETAPPE2C 15 point 1)
    const texts = axisTexts({ ticks: { x, y }, size, titles: { x: t('ui.sk.axisX'), y: t('ui.sk.axisY') }, measure: (str, bold) => measurer(str, bold, labelFont), fontPx: labelFont, pageMode });
    for (const a of texts) {
      parts.push(s('text', { class: a.kind === 'mark' ? 'sk-axis-label' : 'sk-axis-title', x: a.kind === 'mark' && a.axis === 'x' ? px(a.x) : a.x, y: a.kind === 'mark' && a.axis === 'y' ? px(a.y) : a.y, 'text-anchor': a.anchor === 'start' ? null : a.anchor }, [text(a.text)]));
    }
    parent.append(s('g', { class: 'sk-axes' }, parts));
  }

  /** Arrows of the cross-section system and the viewing direction, top left. Returns the rectangle they occupy. */
  function drawArrows(parent) {
    const shaft = model && model.axis && model.axis.plunge === 90;
    const right = t(shaft ? 'ui.sk.east' : 'ui.sk.right');
    const up = t(shaft ? 'ui.sk.north' : 'ui.sk.up');
    const a = model && model.axis;
    const look = a && Number.isFinite(a.trend) && Number.isFinite(a.plunge) ? t('ui.sk.lookDirection', { direction: formatTrendPlunge(a.trend, a.plunge) }) : '';
    const x0 = 72;
    const y0 = 72;
    const len = 34;
    parent.append(s('g', { class: 'sk-arrows' }, [
      s('line', { x1: x0, y1: y0, x2: x0 + len, y2: y0 }),
      s('path', { d: `M${x0 + len + 6},${y0} l-7,-3.5 l0,7 Z` }),
      s('line', { x1: x0, y1: y0, x2: x0, y2: y0 - len }),
      s('path', { d: `M${x0},${y0 - len - 6} l-3.5,7 l7,0 Z` }),
      s('text', { x: x0 + len + 12, y: y0 + 4 }, [text(right)]),
      s('text', { x: x0 + 8, y: y0 - len - 2 }, [text(up)]),
      look ? s('text', { class: 'sk-look', x: x0 - 24, y: y0 + 22 }, [text(look)]) : null,
    ]));
    return arrowsBox({ right, look, measure: (str) => measurer(str, false, labelFont) });
  }

  function drawWedges(parent) {
    for (const w of drawing.wedges) {
      const color = `var(${wedgeColorVar(w.code, w.statics, colorMode)})`;
      parent.append(s('polygon', { class: `sk-trace${w.code === selected ? ' is-selected' : ''}`, points: pointsAttr(w.trace), style: `fill: ${color}; stroke: ${color}`, 'data-code': w.code }));
    }
  }

  function drawLabels(parent, obstacles) {
    const lang = getLang();
    const items = labelItems({ wedges: drawing.wedges, model, lang, view, measure: (str, bold) => measurer(str, bold, labelFont), lineHeight });
    const placed = layoutLabels(items, size, obstacles, { clamp: pageMode });
    placed.forEach((p, i) => {
      const item = items[i];
      const color = `var(${wedgeColorVar(item.wedge.code, item.wedge.statics, colorMode)})`;
      const g = s('g', { class: 'sk-label', 'data-code': item.id });
      if (p.leader) g.append(s('line', { class: 'sk-leader', x1: px(p.leader.x1), y1: px(p.leader.y1), x2: px(p.leader.x2), y2: px(p.leader.y2), style: `stroke: ${color}` }));
      g.append(s('rect', { class: 'sk-label-bg', x: px(p.x), y: px(p.y), width: p.w, height: p.h, rx: 3, style: `stroke: ${color}` }));
      item.lines.forEach((line, k) => g.append(s('text', { x: px(p.x + 5), y: px(p.y + 3 + lineHeight * (k + 0.8)), class: k === 0 ? 'sk-label-title' : '' }, [text(line)])));
      parent.append(g);
    });
  }

  function drawBolts(parent) {
    for (const b of drawing.bolts) {
      const [x1, y1] = toScreen(b.from);
      const [x2, y2] = toScreen(b.to);
      const name = boltNamePosition({ end: [x2, y2], text: b.id, measure: (str, bold) => measurer(str, bold, labelFont), size, fontPx: labelFont, pageMode }); // inside the frame in the page graphic
      parent.append(s('g', { class: `sk-bolt${b.effective ? '' : ' is-ineffective'}${b.id === selectedBoltId ? ' is-selected' : ''}`, 'data-bolt': b.id }, [
        s('line', { x1: px(x1), y1: px(y1), x2: px(x2), y2: px(y2) }),
        s('text', { x: px(name.x), y: px(name.y) }, [text(b.id)]),
      ]));
    }
  }

  /** Handles (SPEC_ETAPPE2A 6.4): the corners of the section and the collars of the bolts, and the coordinates of the node that is dragged. */
  function drawHandles(parent) {
    handleEls = new Map();
    const parts = [];
    for (const handle of handleList) {
      const [x, y] = toScreen([handle.x, handle.y]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const locked = !acceptHandle(handle);
      const active = hoverId === handle.id || (drag && drag.active && drag.handle && drag.handle.id === handle.id);
      const el = s('circle', {
        class: `sk-handle sk-handle-${handle.type}${locked ? ' is-locked' : ''}${active ? ' is-active' : ''}`,
        cx: px(x), cy: px(y), r: 4.5, 'data-handle': handle.id,
      });
      handleEls.set(handle.id, el);
      parts.push(el);
    }
    parent.append(s('g', { class: 'sk-handles' }, parts));
    if (readout) {
      const handle = handleList.find((hd) => hd.id === readout.id);
      if (handle) {
        const [x, y] = toScreen([handle.x, handle.y]);
        parent.append(s('text', { class: 'sk-readout', x: px(x + 10), y: px(y - 10) }, [text(readout.text)]));
      }
    }
  }

  function render() {
    svg.setAttribute('aria-label', t('ui.sk.graphic'));
    svg.replaceChildren();
    if (size.width <= 0 || size.height <= 0) return;
    svg.setAttribute('viewBox', `0 0 ${size.width} ${size.height}`);
    const has = drawing.bounds !== null && hasView;
    empty.textContent = drawing.bounds ? '' : t('ui.sk.empty');
    if (!has) {
      drawArrows(svg);
      return;
    }
    paint(svg, false);
  }

  /**
   * The graphic into `target`; for the export (SPEC_ETAPPE2C 6, 14 point 2) without the handles of the mouse and without the highlight of a
   * chosen wedge or bolt (all as without a choice).
   */
  function paint(target, forExport) {
    const keep = { selected, selectedBoltId };
    if (forExport) {
      selected = null;
      selectedBoltId = null;
    }
    try {
      paintContent(target, forExport);
    } finally {
      selected = keep.selected;
      selectedBoltId = keep.selectedBoltId;
    }
  }

  function paintContent(target, forExport) {
    drawGrid(target);
    drawWedges(target);
    const d = outlinePath();
    if (d) target.append(s('path', { class: 'sk-outline', d }));
    drawBolts(target);
    if (!forExport) drawHandles(target);
    for (const w of drawing.wedges) {
      const [x, y] = toScreen(w.apex);
      const color = `var(${wedgeColorVar(w.code, w.statics, colorMode)})`;
      target.append(s('circle', { class: 'sk-apex', cx: px(x), cy: px(y), r: 4, style: `fill: ${color}` }));
    }
    drawAxes(target);
    const arrowsBox = drawArrows(target);
    drawLabels(target, [arrowsBox]);
  }

  /** The legend for the export: the same items as the legend on the screen. */
  function exportLegend() {
    const sia = !!(model && model.analysis && model.analysis.mode === 'sia');
    return {
      title: colorMode === 'fs' ? t(sia ? 'ui.sk.legendMu' : 'ui.sk.legendFs') : null,
      items: legendItems(drawing.wedges, colorMode, sia).map((item) => ({
        colorVar: item.colorVar,
        text: item.kind === 'wedge' ? item.code : item.kind === 'stable' ? t('ui.sk.legendStable') : item.text,
      })),
    };
  }

  new ResizeObserver((entries) => {
    const r = entries[0].contentRect;
    setSize(r.width, r.height);
  }).observe(canvas);

  renderBar();
  renderLegend();
  render();

  return {
    /** New model or new result: draw again; the view stays (except when a fit is pending). */
    update(nextModel, nextCalc) {
      model = nextModel;
      calc = nextCalc;
      drawing = buildDrawing(model, calc, hidden);
      handleList = allHandles(model ? model.section : null, drawing.bolts);
      renderLegend();
      if (pendingFit && drawing.bounds && size.width > 0) fit();
      else render();
    },
    /** The next update fits the drawing (after New, Open and applying a template; SPEC_ETAPPE2A 6.1). */
    requestFit() {
      pendingFit = true;
    },
    fit,
    /** Language changed: texts again. */
    redraw() {
      renderBar();
      renderLegend();
      render();
    },
    /** The colour choice of the page (one source in main.js, SPEC_ETAPPE2B 6): the select and the legend follow. */
    setColorMode(mode) {
      if (mode === colorMode) return;
      colorMode = mode;
      colorSelect.value = mode;
      renderLegend();
      render();
    },
    /** The wedge selected in the result table gets a stronger outline (null: none). */
    setSelected(code) {
      if (code === selected) return;
      selected = code;
      render();
    },
    /** Codes switched off in the result table. */
    setHidden(codes) {
      hidden = new Set(codes);
      drawing = buildDrawing(model, calc, hidden);
      handleList = allHandles(model ? model.section : null, drawing.bolts);
      renderLegend();
      render();
    },
    /** Undo and redo for the two buttons of the bar: { canUndo, canRedo, onUndo, onRedo }. */
    setHistory(next) {
      historyState = next;
      renderHistoryButtons();
    },
    /**
     * The graphic as one standalone SVG in the light colour scheme (SPEC_ETAPPE2C 6): the area as on the screen (same section and zoom, grid and
     * axes as they are switched on), without handles, tool bar and mouse position, with the legend below. Returns { text, width, height };
     * throws when there is nothing to show. The screen stays as it is.
     */
    exportSvg() {
      if (!(drawing.bounds !== null && hasView && size.width > 0 && size.height > 0)) throw new Error('nothing to export');
      return buildSketchExport({ paint: (target) => paint(target, true), size, legend: exportLegend() });
    },
    /**
     * The graphic for the page of the result document (SPEC_ETAPPE2C 7, 14 point 6): drawn again for the width of the page (180 mm), the section as
     * on the screen (cut at the top and bottom when it is higher than half a page, legend included), text 8 pt, light, without handles and without
     * highlight. Returns { text, width, height } like exportSvg(); throws when there is nothing to show.
     */
    pageSvg({ widthPx = PAGE_WIDTH_PX, fontPx = FONT_PX } = {}) {
      if (!(drawing.bounds !== null && hasView && size.width > 0 && size.height > 0)) throw new Error('nothing to export');
      const legend = exportLegend();
      const limit = mmToPx(MAX_HEIGHT_MM);
      const build = (maxHeightPx) => {
        const pg = pageGraphic({ view, size, widthPx, maxHeightPx });
        if (!pg) throw new Error('nothing to export');
        const saved = { view, size, labelFont, lineHeight, pageMode };
        view = pg.view;
        size = { width: pg.width, height: pg.height };
        labelFont = fontPx;
        lineHeight = (fontPx * LINE_HEIGHT) / LABEL_FONT;
        pageMode = true;
        try {
          return { pg, out: buildSketchExport({ paint: (target) => paint(target, true), size: { width: pg.width, height: pg.height }, legend, fontPx, haloCopy: false }) };
        } finally {
          ({ view, size, labelFont, lineHeight, pageMode } = saved);
        }
      };
      // the legend counts to the height: build once, take its height off, build again when the whole is higher than half a page
      let { pg, out } = build(limit);
      if (out.height > limit) {
        const legendHeight = out.height - pg.height;
        ({ out } = build(Math.max(limit - legendHeight, 1)));
      }
      return out;
    },
    /** Locked while a calculation is pending is not needed: the graphic of the model is always there. */
    setExportEnabled(on) {
      exportButton.setDisabled(!on);
    },
    /** The chosen bolt (id or null): drawn highlighted. */
    setSelectedBolt(id) {
      selectedBoltId = id;
      render();
    },
    /** "Optimise bolt" can be used now (a bolt is chosen and there is a valid result). */
    setOptimizeEnabled(on) {
      optimizeEnabled = !!on;
      optimizeButton.disabled = !optimizeEnabled;
    },
    /** Close the input field at a node (undo, redo, New, Open). */
    closeEditor,
    get state() {
      return { view, size, colorMode, showGrid, gridChoice, hasView, snapOn, boltTool };
    },
  };
}
