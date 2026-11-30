// Window "Optimise bolt" (SPEC_ETAPPE2C 3, 12 points 5 to 10). The calculation is in lib/bolt-optimize.js; the window runs it in parts with a
// progress bar and "Cancel", draws the curves (SVG), shows the values of the current and of the best position, and "Set at best position"
// puts the collar there (direction "normal"; one step for undo). A change of the model stops the run.

import { translate } from '../lib/i18n.js';
import { startOptimization, buildPlot, bestOf, defaultTarget } from '../lib/bolt-optimize.js';
import { zoneText } from '../lib/wedge-text.js';
import { formatCoordinate, formatFactor, formatAngle } from '../lib/numbers.js';
import { h } from './widgets.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const W = 640;
const H = 270;

function s(tag, attrs = {}, children = []) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null && v !== false) el.setAttribute(k, String(v));
  for (const c of [].concat(children)) if (c !== null && c !== undefined) el.append(c);
  return el;
}

/**
 * getLang    current language
 * getModel   the model of the page (to find out whether it was changed)
 * onSetBest  ({ boltIndex, x, y }) put the collar of the bolt there with the direction "normal" (one step); the window closes
 */
export function createBoltOptimizeDialog({ getLang, getModel, onSetBest }) {
  const t = (key, params) => translate(getLang(), key, params);
  const dialog = h('dialog', { class: 'template-dialog tool-dialog opt-dialog', 'aria-labelledby': 'opt-title' });
  document.body.append(dialog);
  let run = null;
  let session = null; // { boltIndex, boltId, selectedCode, snapshot, progress, result, state }

  const snapshotOf = () => JSON.stringify(getModel());
  const isStale = () => !session || snapshotOf() !== session.snapshot;

  function plotSvg(result, target) {
    const plot = buildPlot(result, { width: W, height: H, target });
    const { box } = plot;
    const svg = s('svg', { class: 'opt-plot', width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': t('ui.opt.plotLabel') });
    for (const b of plot.bands) {
      svg.append(s('rect', { class: `opt-band${b.shade ? ' is-shade' : ''}`, x: b.x0, y: box.y0, width: b.x1 - b.x0, height: box.y1 - box.y0 }));
      if (b.x1 - b.x0 > 30) svg.append(s('text', { class: 'opt-band-label', x: (b.x0 + b.x1) / 2, y: box.y0 + 11, 'text-anchor': 'middle' }, [document.createTextNode(zoneText(getLang(), b.zone))]));
    }
    svg.append(s('rect', { class: 'opt-frame', x: box.x0, y: box.y0, width: box.x1 - box.x0, height: box.y1 - box.y0 }));
    for (const tick of plot.yTicks) {
      svg.append(s('line', { class: 'opt-grid', x1: box.x0, x2: box.x1, y1: tick.y, y2: tick.y }));
      svg.append(s('text', { class: 'opt-tick', x: box.x0 - 5, y: tick.y + 4, 'text-anchor': 'end' }, [document.createTextNode(tick.label)]));
    }
    for (const tick of plot.xTicks) svg.append(s('text', { class: 'opt-tick', x: tick.x, y: box.y1 + 14, 'text-anchor': 'middle' }, [document.createTextNode(tick.label)]));
    svg.append(s('text', { class: 'opt-axis', x: (box.x0 + box.x1) / 2, y: H - 6, 'text-anchor': 'middle' }, [document.createTextNode(t('ui.opt.xAxis'))]));
    svg.append(s('text', { class: 'opt-axis', x: 4, y: box.y0 + 4 }, [document.createTextNode(plot.unit)]));
    svg.append(s('line', { class: 'opt-ref', x1: box.x0, x2: box.x1, y1: plot.ref.y, y2: plot.ref.y }));
    for (const [key, cls] of [['all', 'opt-line-all'], ['selected', 'opt-line-sel']]) {
      const series = plot.series[key];
      if (series.d) svg.append(s('path', { class: `opt-line ${cls} ${series.strong ? 'is-strong' : 'is-thin'}`, d: series.d, 'data-series': key, 'data-strong': series.strong ? 'true' : 'false' }));
      for (const x of series.arrows) svg.append(s('path', { class: `opt-arrow ${cls}`, d: `M${x - 4} ${box.y0 + 8}L${x} ${box.y0}L${x + 4} ${box.y0 + 8}Z` }));
    }
    for (const m of plot.marks) {
      svg.append(s('line', { class: `opt-mark opt-mark-${m.kind}`, x1: m.x, x2: m.x, y1: box.y0, y2: box.y1, 'data-mark': m.kind }));
      // the value at the line (the target of all wedges); on the right half of the plot the text stands left of the line
      const right = m.x > (box.x0 + box.x1) / 2;
      svg.append(s('text', { class: `opt-mark-value opt-mark-value-${m.kind}`, x: m.x + (right ? -4 : 4), y: box.y0 + (m.kind === 'best' ? 36 : 24), 'text-anchor': right ? 'end' : 'start', 'data-mark-value': m.kind }, [document.createTextNode(fmtValue(m.value))]));
    }
    return svg;
  }

  /** A value that rounds to 0 shows as 0 (no "-0.0"). */
  const near0 = (v, digits) => (Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v);
  const fmtValue = (v) => (v === null || v === undefined ? '–' : v === Infinity ? '∞' : formatFactor(v));

  function valuesTable(res, best) {
    const sia = res.mode === 'sia';
    const row = (key, pos) => h('tr', { 'data-row': key }, [
      h('th', { scope: 'row', text: t(`ui.opt.${key}`) }),
      h('td', { class: 'num', text: formatAngle(near0(pos.angle, 1)) }),
      h('td', { class: 'num', text: formatCoordinate(near0(pos.x, 2)) }),
      h('td', { class: 'num', text: formatCoordinate(near0(pos.y, 2)) }),
      h('td', { class: 'num', text: fmtValue(pos.all) }),
      h('td', { class: 'num', text: res.selectedCode ? fmtValue(pos.selected) : '–' }),
    ]);
    return h('div', { class: 'table-wrap' }, [h('table', { class: 'compact opt-table' }, [
      h('thead', {}, [h('tr', {}, [h('th', { scope: 'col', text: '' }), h('th', { class: 'num', scope: 'col', text: t('ui.opt.col.angle') }), h('th', { class: 'num', scope: 'col', text: 'X [m]' }),
        h('th', { class: 'num', scope: 'col', text: 'Y [m]' }), h('th', { class: 'num', scope: 'col', text: t(sia ? 'ui.opt.col.allMu' : 'ui.opt.col.allFs') }),
        h('th', { class: 'num', scope: 'col', text: res.selectedCode ? t(sia ? 'ui.opt.col.selMu' : 'ui.opt.col.selFs', { code: res.selectedCode }) : t('ui.opt.col.selNone') })])]),
      h('tbody', {}, [row('current', res.current), ...(best ? [row('best', best)] : [])]),
    ])]);
  }

  /** "Target: all wedges / chosen wedge" (SPEC_ETAPPE2C 13): switching only chooses the best position again, nothing is calculated. */
  function targetSwitch(res) {
    const radio = (value, label, disabled) => {
      const input = h('input', { type: 'radio', name: 'opt-target', value, 'data-target': value, disabled });
      input.checked = session.target === value;
      input.addEventListener('change', () => { if (input.checked) { session.target = value; render(); } });
      return h('label', { class: `dxf-choice${disabled ? ' is-disabled' : ''}`, title: disabled ? t('ui.opt.targetSelectedHint') : null }, [input, h('span', { text: label })]);
    };
    return h('fieldset', { class: 'dxf-group', 'data-group': 'target' }, [
      h('legend', { text: t('ui.opt.target') }),
      radio('all', t('ui.opt.targetAll'), false),
      radio('selected', res.selectedCode ? t('ui.opt.targetSelected', { code: res.selectedCode }) : t('ui.opt.targetSelectedNone'), !res.selectable),
    ]);
  }

  function render() {
    const sn = session;
    const res = sn.result;
    const running = !!run && !res && !sn.cancelled;
    const best = res ? bestOf(res, sn.target) : null;
    const body = [h('h2', { id: 'opt-title', text: t('ui.opt.title', { id: sn.boltId }) }), h('p', { class: 'hint', text: t('ui.opt.hint') })];
    if (running) {
      body.push(h('div', { class: 'opt-progress', 'data-role': 'progress' }, [
        h('progress', { max: String(sn.progress.total), value: String(sn.progress.done), 'aria-label': t('ui.opt.running', sn.progress) }),
        h('span', { class: 'hint', text: t('ui.opt.running', sn.progress) }),
      ]));
    } else if (sn.cancelled) {
      body.push(h('p', { class: 'notice notice-warn', 'data-role': 'cancelled', text: t(sn.cancelled === 'changed' ? 'ui.opt.changed' : sn.cancelled === 'invalid' ? 'ui.opt.invalid' : 'ui.opt.cancelled') }));
    } else if (res) {
      if (res.noMotion) body.push(h('p', { class: 'notice notice-info', 'data-role': 'no-motion', text: t('ui.opt.noMotion') }));
      else {
        body.push(targetSwitch(res));
        body.push(h('div', { class: 'opt-plot-wrap', 'data-role': 'plot' }, [plotSvg(res, sn.target)]));
        body.push(h('p', { class: 'opt-legend' }, [
          h('span', { class: 'opt-key opt-key-all', text: t('ui.opt.seriesAll') }),
          res.selectedCode ? h('span', { class: 'opt-key opt-key-sel', text: t('ui.opt.seriesSel', { code: res.selectedCode }) }) : null,
          h('span', { class: 'opt-key opt-key-current', text: t('ui.opt.current') }),
          h('span', { class: 'opt-key opt-key-best', text: t('ui.opt.best') }),
          h('span', { class: 'hint', text: t(res.mode === 'sia' ? 'ui.opt.arrowMu' : 'ui.opt.arrowFs') }),
        ]));
        body.push(valuesTable(res, best));
      }
      body.push(h('p', { class: 'hint', 'data-role': 'time', text: t('ui.opt.time', { n: res.positions.length, ms: Math.round(res.ms) }) }));
      if (isStale()) body.push(h('p', { class: 'notice notice-warn', 'data-role': 'stale', text: t('ui.opt.stale') }));
    }
    body.push(h('div', { class: 'dialog-actions' }, [
      running ? h('button', { type: 'button', class: 'btn', 'data-action': 'opt-cancel', text: t('ui.opt.cancel'), onClick: () => { if (run) run.cancel(); sn.cancelled = 'user'; run = null; render(); } }) : null,
      h('button', { type: 'button', class: 'btn', 'data-action': 'opt-close', text: t('ui.opt.close'), onClick: close }),
      h('button', {
        type: 'button', class: 'btn btn-primary', 'data-action': 'opt-set-best', text: t('ui.opt.setBest'), disabled: !(best && !isStale()),
        onClick: () => {
          if (!best || isStale()) return;
          dialog.close();
          onSetBest({ boltIndex: sn.boltIndex, x: best.x, y: best.y });
        },
      }),
    ]));
    dialog.replaceChildren(h('form', { method: 'dialog', class: 'template-form', onSubmit: (e) => e.preventDefault() }, body));
  }

  function close() {
    if (run) run.cancel();
    run = null;
    if (dialog.open) dialog.close();
  }
  dialog.addEventListener('close', () => { if (run) run.cancel(); run = null; });

  return {
    /** Start for the bolt `boltId` (the chosen one) and the chosen wedge (or null). */
    open({ boltId, selectedCode }) {
      const model = getModel();
      const bolts = model && model.supports && Array.isArray(model.supports.bolts) ? model.supports.bolts : [];
      const boltIndex = bolts.findIndex((b) => b && b.id === boltId);
      if (boltIndex < 0) return;
      session = { boltIndex, boltId, selectedCode, snapshot: snapshotOf(), progress: { done: 0, total: 360 }, result: null, cancelled: null, target: 'all' };
      const sn = session;
      run = startOptimization({
        model: JSON.parse(sn.snapshot), boltIndex, selectedCode, isStale,
        onProgress: (done, total) => {
          if (session !== sn) return;
          sn.progress = { done, total };
          const bar = dialog.querySelector('progress');
          if (bar) { bar.value = done; bar.max = total; dialog.querySelector('.opt-progress .hint').textContent = t('ui.opt.running', sn.progress); }
        },
        onDone: (r) => {
          if (session !== sn) return;
          run = null;
          if (r.cancelled) sn.cancelled = r.cancelled;
          else { sn.result = r; sn.target = defaultTarget(r); }
          render();
        },
      });
      render();
      if (!dialog.open) dialog.showModal();
    },
    close,
    refresh() { if (dialog.open && session) render(); },
    /** For the browser check: the state of the window. */
    get state() { return session ? { boltId: session.boltId, running: !!run, cancelled: session.cancelled, result: session.result } : null; },
  };
}
