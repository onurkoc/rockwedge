// Start, state and wiring of the parts (SPEC_ETAPPE2A 1.3, 2, 4, 5, 7, 9).
// Header, file functions (new, open, save), language, light/dark, tabs, adjustable input width,
// the input areas, the immediate calculation and the tab "Cross-section".
// Editing with the mouse in the cross-section, undo and redo (order 7). The table of the pyramids and the detail of a wedge
// (tab "Result") with table, detail and messages (order 8).

import { translate, loadLanguage, saveLanguage } from './lib/i18n.js';
import { loadTheme, saveTheme } from './lib/theme.js';
import { readModel, writeModel, createNewModel, fileNameFor } from './lib/model-io.js';
import { calculate, messageCount, DEBOUNCE_MS, DRAG_INTERVAL_MS } from './lib/calc.js';
import { createEditSession } from './lib/edit-session.js';
import { createStash, replaceSection, applyJointsFromLink, placeBolt } from './lib/model-edit.js';
import { createTabs } from './ui/tabs.js';
import { createMobileView } from './ui/mobile-view.js';
import { initSplitter } from './ui/splitter.js';
import { applyTranslations } from './ui/translate.js';
import { icon } from './ui/icons.js';
import { createInputs } from './ui/inputs.js';
import { createTemplateDialog } from './ui/template-dialog.js';
import { createDxfDialog } from './ui/dxf-dialog.js';
import { createJointsDialog } from './ui/joints-dialog.js';
import { createBoltOptimizeDialog } from './ui/bolt-optimize-dialog.js';
import { svgToPngBlob } from './ui/export-image.js';
import { fillPrintDocument, clearPrintDocument } from './ui/print-doc.js';
import { buildResultDocument } from './lib/result-document.js';
import { exportFileName, PNG_SCALE } from './lib/svg-export.js';
import { createSketch } from './ui/sketch.js';
import { createResultView } from './ui/result.js';
import { createStereonetView } from './ui/stereonet.js';
import { reconcileSelection, maxApexDistance } from './lib/result-view.js';

const $ = (id) => document.getElementById(id);

const storage = (() => {
  try {
    return window.localStorage;
  } catch {
    return null; // storage not available: choices last for the session only
  }
})();

/**
 * The one state of the page.
 *   model: the JSON model (without formatVersion), dirty: unsaved changes, stash: values kept in the session (SPEC_ETAPPE2A 5.1),
 *   notice: message of the last action { kind, code?, key?, params? } or null,
 *   calc: result of lib/calc.js for the current model, or null while the calculation is pending
 */
const state = {
  lang: loadLanguage(storage, navigator.language),
  theme: loadTheme(storage),
  model: null,
  dirty: false,
  stash: createStash(),
  notice: null,
  calc: null,
  pending: false,
  hidden: new Set(), // codes switched off by the box "visible" (SPEC_ETAPPE2A 8.1); kept through every calculation, reset by New and Open
  selected: null, // code of the selected wedge (8.1)
  selectedBolt: null, // id of the chosen bolt (SPEC_ETAPPE2C 3): until the next choice, New or Open
  colorMode: 'code', // colour of the wedges, 'code' | 'fs' (SPEC_ETAPPE2A 6.3); one source for the graphic, 3D and the table (SPEC_ETAPPE2B 6)
};

let mainTabs;
let mobileView; // narrow screens: input, graphic or result
let inputs;
let sketch;
let resultView;
let stereonet; // the tab "Stereonet" (SPEC_ETAPPE2B 5): follows the input at once, also without a valid result
let view3d = null; // the tab "3D": loaded when it is chosen for the first time (SPEC_ETAPPE2B 2)
let view3dLoading = false;
let view3dFailed = false;
let view3dFitPending = true; // after New, Open and the first opening: Iso, fitted (SPEC_ETAPPE2B 4)
let templateDialog;
let dxfDialog;
let jointsDialog;
let boltOptimizeDialog;
let timer = null;
const session = createEditSession(); // undo and redo (SPEC_ETAPPE2A 6.4); emptied by New and Open, not saved
let dragTimer = null; // the next calculation while a point is dragged (SPEC_ETAPPE2A 7)
let lastDragCalc = 0;
let inputsFrame = null;

// ---------- rendering ----------

function renderHeader() {
  const name = typeof state.model?.meta?.name === 'string' && state.model.meta.name.trim() !== ''
    ? state.model.meta.name
    : translate(state.lang, 'ui.model.unnamed');
  $('model-name').textContent = name;
  $('model-name').title = name;
  $('dirty-mark').hidden = !state.dirty;
  $('dirty-text').hidden = !state.dirty;
}

/** Status in the header (SPEC_ETAPPE2A 7): calculated in n ms, model invalid (n errors), calculation error. */
function renderStatus() {
  const c = state.calc;
  let text;
  if (state.pending || !c) text = translate(state.lang, state.pending ? 'ui.status.pending' : 'ui.status.none');
  else if (c.kind === 'computed') text = translate(state.lang, 'ui.status.computed', { ms: Math.round(c.ms) });
  else if (c.kind === 'internal') text = translate(state.lang, 'ui.status.internal');
  else text = translate(state.lang, 'ui.status.invalid', { count: c.errors.length });
  const el = $('calc-status');
  el.textContent = text;
  el.classList.toggle('is-error', !state.pending && !!c && c.kind !== 'computed');
}

function renderNotice() {
  const el = $('app-notice');
  el.replaceChildren();
  const n = state.notice;
  if (!n) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  el.className = `notice notice-${n.kind}`;
  if (n.code) {
    const code = document.createElement('span');
    code.className = 'code';
    code.textContent = n.code;
    el.append(code);
  }
  const text = document.createElement('span');
  text.className = 'notice-text';
  text.textContent = translate(state.lang, n.code || n.key, n.params);
  text.title = text.textContent; // the line is cut when it is long (model names)
  el.append(text);
}

function renderToggles() {
  for (const b of document.querySelectorAll('#lang-switch [data-lang]')) b.setAttribute('aria-pressed', String(b.dataset.lang === state.lang));
  for (const b of document.querySelectorAll('#theme-switch [data-theme-choice]')) {
    b.setAttribute('aria-pressed', String(b.dataset.themeChoice === state.theme));
  }
}

/** The mark at the tab "Result": number of errors and warnings while there are any. */
function renderBadge() {
  const badge = $('result-badge');
  const n = state.pending ? 0 : messageCount(state.calc);
  badge.hidden = n === 0;
  badge.textContent = n === 0 ? '' : String(n);
  badge.classList.toggle('is-error', !!state.calc && state.calc.errors.length > 0);
  badge.title = n === 0 ? '' : translate(state.lang, 'ui.tab.resultBadge', { count: n });
  const view = $('view-badge'); // the same number on the switch of narrow screens
  view.hidden = badge.hidden;
  view.textContent = badge.textContent;
  view.className = badge.className;
}

function renderResultPanel() {
  syncOptimizeButtons();
  $('btn-doc').disabled = !resultDocumentAvailable(); // SPEC_ETAPPE2C 14 point 4: with a valid result
  inputs.setApexDistance(state.pending ? null : maxApexDistance(state.calc)); // SPEC_ETAPPE2B 13.5
  resultView.render({
    model: state.model, calc: state.pending ? null : state.calc, pending: state.pending, hidden: state.hidden, selected: state.selected, selectedBolt: state.selectedBolt,
    colorMode: state.colorMode, notice: state.notice,
  });
}

/** The colour choice (graphic, 3D, table): one state. */
function setColorMode(mode) {
  if (mode === state.colorMode) return;
  state.colorMode = mode;
  sketch.setColorMode(mode);
  renderResultPanel();
  updateView3d();
}

/** The net takes the input model as it is (joints and axis with valid values; the rest is left out, SPEC_ETAPPE2B 5, 6). */
function updateStereonet() {
  stereonet.update(state.model);
}

/** Hand the state to the 3D view (only when it exists; the result of the last calculation, null while the model is invalid). */
function updateView3d() {
  if (!view3d || state.pending) return; // while a calculation is pending the scene of the last one stays; the new one follows with it
  view3d.update({ model: state.model, calc: state.calc, hidden: state.hidden, selected: state.selected, colorMode: state.colorMode });
}

/** The tab "3D" is chosen: Three.js and the view are loaded at the first time (dynamic import); without WebGL the tab shows APP_WEBGL_UNAVAILABLE. */
async function openView3d() {
  if (view3d || view3dLoading || view3dFailed) return;
  view3dLoading = true;
  const host = $('view3d');
  host.textContent = translate(state.lang, 'ui.v3.loading');
  try {
    const { createView3d } = await import('./ui/view3d.js');
    host.textContent = '';
    view3d = createView3d({
      container: host,
      getLang: () => state.lang,
      onSelect: (code) => selectWedge(code),
      onColorMode: (mode) => setColorMode(mode),
      onExport: (format) => exportGraphic('3d', format),
    });
    if (view3dFitPending) view3d.requestFit();
    view3dFitPending = false;
    if (state.calc && !state.pending) updateView3d();
    else if (state.calc === null) view3d.update({ model: state.model, calc: null, hidden: state.hidden, selected: state.selected, colorMode: state.colorMode });
  } catch (e) {
    view3dFailed = true;
    host.replaceChildren();
    const p = document.createElement('p');
    p.className = 'notice notice-error';
    const code = document.createElement('span');
    code.className = 'code';
    code.textContent = 'APP_WEBGL_UNAVAILABLE';
    const text = document.createElement('span');
    text.className = 'notice-text';
    text.textContent = translate(state.lang, 'APP_WEBGL_UNAVAILABLE');
    p.append(code, text);
    p.title = String(e && e.message ? e.message : e);
    host.append(p);
  } finally {
    view3dLoading = false;
  }
}

/**
 * Export of a graphic (SPEC_ETAPPE2C 6): the view '2d', 'stereonet' or '3d' as 'svg' or 'png'. The drawing is made by the view itself (light colours,
 * white ground); nothing on the screen changes. A failure is shown as the message APP_EXPORT_FAILED, the page stays usable.
 */
async function exportGraphic(view, format) {
  try {
    const fileName = exportFileName(state.model, view, format);
    if (view === '3d') {
      if (!view3d) throw new Error('nothing to export');
      download(fileName, view3d.exportPng(), 'image/png');
    } else {
      const drawing = view === '2d' ? sketch.exportSvg() : stereonet.exportSvg();
      if (format === 'svg') download(fileName, drawing.text, 'image/svg+xml');
      else download(fileName, await svgToPngBlob(drawing.text, drawing.width, drawing.height, PNG_SCALE), 'image/png');
    }
    showToast(translate(state.lang, 'APP_EXPORTED', { file: fileName })); // short, over the drawing, shifts nothing (SPEC_ETAPPE2C 14 point 1)
  } catch (e) {
    state.notice = { kind: 'error', code: 'APP_EXPORT_FAILED', params: { message: e && e.message ? e.message : String(e) } };
    renderNotice();
  }
}

/**
 * Result document (SPEC_ETAPPE2C 7, 14 points 4 to 10): the pictures are prepared first (the 3D picture may need a view that is made for it), then the
 * print dialog of the browser opens. The print view is filled just before printing ("beforeprint", which Ctrl+P triggers as well) and emptied
 * afterwards; model, result, tab and views stay as they are.
 */
async function openResultDocument() {
  if (!resultDocumentAvailable()) return;
  state.docImages = await prepareDocumentImages();
  window.print();
}

/** The document can be made when there is a valid result and no calculation is pending. */
const resultDocumentAvailable = () => !!state.calc && !!state.calc.result && !state.pending;

/** The pictures of the document: 2D drawn again for the page, the net drawn again, 3D as a PNG of the current view (SPEC_ETAPPE2C 14 point 6). */
async function prepareDocumentImages() {
  const images = { svg2d: null, png3d: null, svgNet: null };
  try { images.svg2d = sketch.pageSvg().text; } catch { /* the document is made without this picture */ }
  try { images.svgNet = stereonet.pageSvg().text; } catch { /* likewise */ }
  try { images.png3d = await picture3d(); } catch { /* likewise */ }
  return images;
}

/**
 * PNG (data URL) of the 3D view for the document: the view of the tab when it exists; otherwise a view that is made for this picture only, shows
 * "Iso" fitted, and is taken away again.
 */
async function picture3d() {
  if (view3d) return view3d.exportPngDataUrl();
  const { createView3d } = await import('./ui/view3d.js');
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = 'position:fixed;left:-100000px;top:0;width:900px;height:620px;display:flex;flex-direction:column';
  document.body.append(host);
  let temp = null;
  try {
    temp = createView3d({ container: host, getLang: () => state.lang, onSelect: () => {}, onColorMode: () => {} });
    host.querySelector('.v3-canvas').style.cssText = 'flex:1 1 0;min-height:0'; // the rule of the tab is bound to its id: the drawing area takes the rest here
    temp.update({ model: state.model, calc: state.calc, hidden: state.hidden, selected: null, colorMode: state.colorMode });
    for (let i = 0; i < 40 && !(temp.state.size.width > 0); i++) await new Promise((r) => setTimeout(r, 25)); // the size comes from the layout
    temp.setView('iso');
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return temp.exportPngDataUrl();
  } finally {
    if (temp) temp.dispose();
    host.remove();
  }
}

/** Fill the print area from the state of the page (just before printing). */
function buildPrintDocument() {
  if (!resultDocumentAvailable()) return; // without a result the page prints as it is
  const doc = buildResultDocument({ model: state.model, calc: state.calc, now: new Date(), lang: state.lang });
  if (!doc) return;
  let images = state.docImages;
  if (!images) { // Ctrl+P without the button: the pictures that can be made at once
    images = { svg2d: null, png3d: null, svgNet: null };
    try { images.svg2d = sketch.pageSvg().text; } catch { /* without */ }
    try { images.svgNet = stereonet.pageSvg().text; } catch { /* without */ }
    try { if (view3d) images.png3d = view3d.exportPngDataUrl(); } catch { /* without */ }
  }
  fillPrintDocument($('print-doc'), doc, images);
}

/** A short message over the page: about 4 s, can be closed, does not move anything. */
function showToast(text, ms = 4000) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.className = 'toast';
    el.setAttribute('role', 'status');
    document.body.append(el);
  }
  clearTimeout(showToast.timer);
  const message = document.createElement('span');
  message.className = 'toast-text';
  message.textContent = text;
  message.title = text;
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'toast-close';
  close.textContent = '×';
  close.setAttribute('aria-label', translate(state.lang, 'ui.btn.close'));
  close.addEventListener('click', () => { el.hidden = true; });
  el.replaceChildren(message, close);
  el.hidden = false;
  showToast.timer = setTimeout(() => { el.hidden = true; }, ms);
}

/** The bolt chosen in the graphic or in the table "Bolts" (SPEC_ETAPPE2C 3): both show it. */
function selectBolt(id) {
  state.selectedBolt = id;
  sketch.setSelectedBolt(id);
  renderResultPanel();
}

/** "Optimise bolt" can be used when a bolt that exists is chosen and there is a valid result (SPEC_ETAPPE2C 3). */
function syncOptimizeButtons() {
  const bolts = state.model && state.model.supports && Array.isArray(state.model.supports.bolts) ? state.model.supports.bolts : [];
  if (state.selectedBolt !== null && !bolts.some((b) => b && b.id === state.selectedBolt)) {
    state.selectedBolt = null; // the chosen bolt is gone (deleted or renamed)
    sketch.setSelectedBolt(null);
  }
  const on = state.selectedBolt !== null && !state.pending && !!state.calc && !!state.calc.result;
  inputs.setOptimizeEnabled(on);
  sketch.setOptimizeEnabled(on);
}

function openOptimize() {
  if (state.selectedBolt === null || !state.calc || !state.calc.result) return;
  boltOptimizeDialog.open({ boltId: state.selectedBolt, selectedCode: state.selected });
}

/** The wedge selected in the table or in the graphic (8.1): both show it. */
function selectWedge(code) {
  state.selected = code;
  sketch.setSelected(code);
  renderResultPanel();
  updateView3d();
}

/** The box "visible" of a wedge: only the graphic follows (8.1). */
function setVisible(code, visible) {
  if (visible) state.hidden.delete(code);
  else state.hidden.add(code);
  sketch.setHidden([...state.hidden]);
  updateView3d();
}

function jumpToField(path) {
  mobileView.showInput();
  if (inputs.jumpTo(path)) $('inputs').scrollIntoView?.({ block: 'nearest' });
}

function renderAll() {
  document.documentElement.lang = state.lang;
  applyTranslations(document, state.lang);
  renderHeader();
  renderStatus();
  renderNotice();
  renderToggles();
  renderBadge();
  renderResultPanel();
}

// ---------- calculation (SPEC_ETAPPE2A 5.4, 7) ----------

/** Check the model and calculate when it is valid; the result belongs to the model of this moment. */
function runCalc() {
  clearTimeout(timer);
  timer = null;
  state.pending = false;
  state.calc = calculate(state.model);
  state.selected = reconcileSelection(state.selected, state.calc); // stays while the pyramid has a wedge (8.1)
  inputs.applyErrors(state.calc.errors);
  sketch.setSelected(state.selected);
  sketch.update(state.model, state.calc);
  updateView3d();
  updateStereonet();
  if (state.calc.slow) state.notice = { kind: 'warn', code: 'APP_SLOW', params: { ms: Math.round(state.calc.ms) } };
  else if (state.notice && state.notice.code === 'APP_SLOW') state.notice = null;
  renderStatus();
  renderNotice();
  renderBadge();
  renderResultPanel();
}

/** 300 ms after the last change (or at once): check and calculate. */
function scheduleCalc(immediate = false) {
  clearTimeout(timer);
  if (immediate) {
    runCalc();
    return;
  }
  state.pending = true;
  state.calc = null; // a result belongs to the current model: it is gone until the new one is there
  timer = setTimeout(runCalc, DEBOUNCE_MS);
  renderStatus();
  renderBadge();
  renderResultPanel();
}

/** The path of the text field that has the focus: the keystrokes in one field are one step of the history. */
function typingGroup() {
  const a = document.activeElement;
  const text = a && a.dataset && a.dataset.path && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && a.type === 'text'));
  return text ? a.dataset.path : null;
}

/** A change of the model by the input (every change marks the model as unsaved; an accepted change is one step of the history). */
function applyEdit(mutate) {
  session.edit(state.model, mutate, typingGroup());
  if (!state.dirty) state.dirty = true;
  renderHeader();
  renderHistory();
  sketch.update(state.model, null); // the outline follows the input at once, the wedges come with the result
  updateStereonet(); // the net follows the input at once (SPEC_ETAPPE2B 5)
  scheduleCalc(false);
}

// ---------- model, file: new, open, save ----------

function setModel(model, notice) {
  state.model = model;
  state.dirty = false;
  state.stash = createStash();
  state.notice = notice;
  state.calc = null;
  state.hidden = new Set(); // New and Open reset the choice of the boxes and the selection
  state.selected = null;
  state.selectedBolt = null; // New and Open reset the choice of the bolt too
  if (sketch) {
    sketch.setHidden([]);
    sketch.setSelected(null);
    sketch.setSelectedBolt(null);
  }
  if (view3d) view3d.requestFit();
  view3dFitPending = true; // the next opening of the tab fits again
  session.clear(); // New and Open empty the list of steps
  clearTimeout(dragTimer);
  dragTimer = null;
  if (sketch) sketch.closeEditor();
  mainTabs.select('section'); // after "New" and "Open" the cross-section is shown (SPEC_ETAPPE2A 1.3)
  mobileView.leaveInput();
  sketch.requestFit(); // and fitted (6.1)
  inputs.reset();
  renderAll();
  renderHistory();
  scheduleCalc(true);
}

// ---------- editing with the mouse in the cross-section (SPEC_ETAPPE2A 6.4, 7) ----------

/** The input areas follow a drag, at most once per frame (their tables are built again each time). */
function scheduleInputs() {
  if (inputsFrame !== null) return;
  inputsFrame = requestAnimationFrame(() => {
    inputsFrame = null;
    inputs.refreshFromModel(['section', 'bolts']);
  });
}

/** While a point is dragged: at most one calculation per 100 ms, the last one with the end of the drag (SPEC_ETAPPE2A 7). */
function dragCalc() {
  const wait = DRAG_INTERVAL_MS - (performance.now() - lastDragCalc);
  const run = () => {
    dragTimer = null;
    lastDragCalc = performance.now();
    runCalc();
  };
  if (wait <= 0) run();
  else if (dragTimer === null) dragTimer = setTimeout(run, wait);
}

/** What the cross-section graphic needs to change the model (lib/section-edit.js decides what; this part keeps history, check and result in order). */
const sketchEdit = {
  canEdit: () => state.model !== null,
  begin() {
    if (!state.model) return false;
    session.begin(state.model);
    return true;
  },
  change(mutate) {
    mutate(state.model);
    if (!state.dirty) state.dirty = true;
    renderHeader();
    sketch.update(state.model, state.calc); // the outline follows the mouse at once; the traces with the next calculation
    scheduleInputs();
    dragCalc();
  },
  end() {
    clearTimeout(dragTimer);
    dragTimer = null;
    if (inputsFrame !== null) cancelAnimationFrame(inputsFrame);
    inputsFrame = null;
    if (session.end(state.model)) state.dirty = true;
    inputs.refreshFromModel(['section', 'bolts', 'pressure']);
    renderHeader();
    renderHistory();
    runCalc(); // once at the end (SPEC_ETAPPE2A 7)
  },
  commit(mutate) {
    if (!this.begin()) return;
    mutate(state.model);
    this.end();
  },
};

// ---------- undo and redo (SPEC_ETAPPE2A 6.4) ----------

function renderHistory() {
  sketch.setHistory({ canUndo: session.canUndo, canRedo: session.canRedo, onUndo: () => stepHistory('undo'), onRedo: () => stepHistory('redo') });
}

/**
 * One step back or forward (Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z, the two buttons). The model is replaced by the earlier or later state
 * (the whole model as JSON text, so unknown fields and their order come back); it is checked and calculated again at once.
 */
function stepHistory(direction) {
  if (!state.model) return false;
  const next = session.step(direction, state.model);
  if (next === null) return false;
  clearTimeout(dragTimer);
  dragTimer = null;
  sketch.closeEditor();
  state.model = next;
  state.dirty = true;
  inputs.reset();
  renderHeader();
  renderHistory();
  sketch.update(state.model, null);
  updateStereonet();
  scheduleCalc(true);
  return true;
}

/** Fields in which Ctrl+Z belongs to the text of the field (SPEC_ETAPPE2A 6.4): text fields, not checkboxes or selects. */
function isTextEntry(el) {
  if (!el || !el.closest) return false;
  const field = el.closest('input, textarea, [contenteditable]');
  if (!field) return false;
  if (field.tagName === 'INPUT') return !['checkbox', 'radio', 'button', 'range', 'color', 'file'].includes(field.type);
  return true;
}

function onHistoryKey(e) {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || isTextEntry(e.target)) return;
  const key = e.key.toLowerCase();
  const direction = key === 'z' && !e.shiftKey ? 'undo' : key === 'y' || (key === 'z' && e.shiftKey) ? 'redo' : null;
  if (direction === null) return;
  e.preventDefault();
  stepHistory(direction);
}

function confirmDiscard() {
  return !state.dirty || window.confirm(translate(state.lang, 'ui.confirm.discard'));
}

function newModel() {
  if (!confirmDiscard()) return;
  setModel(createNewModel(state.lang), { kind: 'info', key: 'ui.msg.created' });
}

function openDialog() {
  if (!confirmDiscard()) return;
  $('file-input').click();
}

async function openFile(file) {
  let text;
  try {
    text = await file.text();
  } catch {
    state.notice = { kind: 'error', key: 'ui.msg.readFailed' };
    renderNotice();
    return;
  }
  const result = readModel(text, state.lang);
  if (!result.ok) {
    // the current model stays as it is
    state.notice = { kind: 'error', code: result.error.code, params: result.error.params };
    renderNotice();
    renderResultPanel();
    return;
  }
  const name = typeof result.model.meta?.name === 'string' && result.model.meta.name.trim() !== '' ? result.model.meta.name : file.name;
  setModel(result.model, { kind: 'info', key: 'ui.msg.opened', params: { name } });
}

/** Offer a text as a download. */
function download(fileName, content, type = 'application/json') {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function saveFile() {
  if (!state.model) return;
  const fileName = fileNameFor(state.model);
  download(fileName, writeModel(state.model));
  state.dirty = false;
  state.notice = { kind: 'info', key: 'ui.msg.saved', params: { file: fileName } };
  renderHeader();
  renderNotice();
}

// ---------- language and light/dark ----------

function setLanguage(lang) {
  state.lang = lang;
  saveLanguage(storage, lang);
  renderAll();
  inputs.renderSections();
  sketch.redraw();
  if (view3d) view3d.redraw();
  stereonet.redraw();
  templateDialog.refresh();
  dxfDialog.refresh();
  boltOptimizeDialog.refresh();
  jointsDialog.refresh();
}

function applyTheme() {
  if (state.theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = state.theme;
}

function setTheme(theme) {
  state.theme = theme;
  saveTheme(storage, theme);
  applyTheme();
  renderToggles();
  if (view3d) view3d.refreshColors();
}

// ---------- start ----------

$('btn-new').addEventListener('click', newModel);
$('btn-open').addEventListener('click', openDialog);
$('btn-save').addEventListener('click', saveFile);
$('btn-doc').addEventListener('click', openResultDocument);
window.addEventListener('beforeprint', buildPrintDocument);
window.addEventListener('afterprint', () => { clearPrintDocument($('print-doc')); state.docImages = null; });
$('file-input').addEventListener('change', (e) => {
  const [file] = e.target.files;
  e.target.value = ''; // the same file can be opened again
  if (file) openFile(file);
});
for (const b of document.querySelectorAll('#lang-switch [data-lang]')) {
  b.addEventListener('click', () => setLanguage(b.dataset.lang));
}
for (const b of document.querySelectorAll('#theme-switch [data-theme-choice]')) {
  b.addEventListener('click', () => setTheme(b.dataset.themeChoice));
}
document.addEventListener('keydown', onHistoryKey);
document.addEventListener('focusout', () => session.breakGroup()); // leaving a field ends the group of its keystrokes
// warning when the page is closed with unsaved changes (SPEC_ETAPPE2A 4)
window.addEventListener('beforeunload', (e) => {
  if (!state.dirty) return;
  e.preventDefault();
  e.returnValue = '';
});

for (const el of document.querySelectorAll('[data-icon]')) el.prepend(icon(el.dataset.icon));

initSplitter($('splitter'), $('layout'));
mainTabs = createTabs({
  list: $('main-tabs'),
  panels: $('main-panels'),
  onSelect: (id) => {
    mobileView.tabChanged(id);
    if (id === 'view3d') openView3d();
  },
});
mobileView = createMobileView({ layout: $('layout'), list: $('view-switch'), tabs: mainTabs, resultTab: 'result' });
resultView = createResultView({
  container: $('result'),
  getLang: () => state.lang,
  onJump: (path) => jumpToField(path),
  onToggleVisible: setVisible,
  onSelect: (code) => selectWedge(code),
  onSelectBolt: (id) => selectBolt(id),
});
sketch = createSketch({
  container: $('sketch'), getLang: () => state.lang, edit: sketchEdit, onSelect: (code) => selectWedge(code), onColorMode: (mode) => setColorMode(mode),
  onSelectBolt: (id) => selectBolt(id), onOptimize: () => openOptimize(),
  onExport: (format) => exportGraphic('2d', format),
});
stereonet = createStereonetView({ container: $('stereonet'), getLang: () => state.lang, onExport: (format) => exportGraphic('stereonet', format) });
templateDialog = createTemplateDialog({
  getLang: () => state.lang,
  onApply: (section) => {
    sketch.requestFit(); // a new template is fitted (SPEC_ETAPPE2A 6.1)
    inputs.edit((m) => replaceSection(m, section), { rebuild: ['section'], clearInvalid: ['section['] });
  },
});
dxfDialog = createDxfDialog({
  getLang: () => state.lang,
  onApply: (section) => {
    sketch.requestFit(); // after a new section the view is fitted
    inputs.edit((m) => replaceSection(m, section), { rebuild: ['section'], clearInvalid: ['section['] });
  },
});
boltOptimizeDialog = createBoltOptimizeDialog({
  getLang: () => state.lang,
  getModel: () => state.model,
  onSetBest: ({ boltIndex, x, y }) => inputs.edit((m) => placeBolt(m, boltIndex, x, y), { rebuild: ['bolts'], clearInvalid: ['supports.bolts'] }),
});
jointsDialog = createJointsDialog({
  getLang: () => state.lang,
  onApply: (picks) => inputs.edit((m) => applyJointsFromLink(m, picks), { rebuild: ['joints'], clearInvalid: ['joints['] }),
});
inputs = createInputs({
  root: $('inputs'),
  getModel: () => state.model,
  getLang: () => state.lang,
  getStash: () => state.stash,
  onEdit: applyEdit,
  onTemplate: () => templateDialog.open(),
  onDxf: () => dxfDialog.open(),
  onJointsLink: () => jointsDialog.open(),
  onOptimize: () => openOptimize(),
});
applyTheme();
setModel(createNewModel(state.lang), null); // at the start the template "New" is loaded and calculated

/** Interface of the page for the browser check (and later parts). */
export const app = { prepareDocumentImages, buildPrintDocument, clearPrintDocument: () => clearPrintDocument($('print-doc')), setDocImages: (images) => { state.docImages = images; }, boltOptimizeDialog, dxfDialog, jointsDialog, state, session, sketch, stereonet, inputs, resultView, get view3d() { return view3d; }, openView3d, stepHistory, setModel, newModel, openFile, saveFile, setLanguage, setTheme, runCalc, applyEdit, markDirty: () => { state.dirty = true; renderHeader(); } };
