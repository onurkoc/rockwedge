// Tab "Result" (SPEC_ETAPPE2A 8): sub-tabs "Overview" and "Messages". Overview: head, table of the eight pyramids with the box
// "visible", the colour, selection of a wedge, notes, detail of the selected wedge in four groups (8.2). Messages: errors with a
// jump to the field, warnings, messages of the app (8.4). Replaces the provisional list of order 6.
// What is shown is decided in lib/result-view.js; this file turns it into elements.

import { translate } from '../lib/i18n.js';
import { resultOf, overviewHead, criticalWedge, criticalWedgeText, pyramidRows, wedgeDetail, messageLists, boltRows, requiredPressureText } from '../lib/result-view.js';
import { formatCoordinate, formatVolume, formatArea, formatForce, formatFactor, formatEta, formatPressure } from '../lib/numbers.js';
import { createTabs } from './tabs.js';
import { createHelpTip } from './help-tip.js';
import { h } from './widgets.js';

const dash = '–';
const num = (f, v) => (typeof v === 'number' && Number.isFinite(v) ? f(v) : dash);

/**
 * container          element that holds the sub-tabs and their panels
 * getLang            current language
 * onJump(path)       a click on an error: focus its field
 * onToggleVisible(code, visible)  the box "visible" of a wedge (only the graphic follows)
 * onSelect(code)     a click on a row with a wedge
 */
export function createResultView({ container, getLang, onJump, onToggleVisible, onSelect, onSelectBolt }) {
  const t = (key, params) => translate(getLang(), key, params);

  const list = h('div', { class: 'tabs result-tabs', role: 'tablist' });
  const overviewTab = h('button', { type: 'button', role: 'tab', class: 'tab', id: 'rtab-overview', 'data-tab': 'overview', 'aria-controls': 'rpanel-overview', 'aria-selected': 'true' });
  const messagesTab = h('button', { type: 'button', role: 'tab', class: 'tab', id: 'rtab-messages', 'data-tab': 'messages', 'aria-controls': 'rpanel-messages', 'aria-selected': 'false', tabindex: '-1' });
  list.append(overviewTab, messagesTab);
  const overview = h('div', { role: 'tabpanel', class: 'result-panel', id: 'rpanel-overview', 'data-panel': 'overview', 'aria-labelledby': 'rtab-overview' });
  const messages = h('div', { role: 'tabpanel', class: 'result-panel', id: 'rpanel-messages', 'data-panel': 'messages', 'aria-labelledby': 'rtab-messages', hidden: true });
  const panels = h('div', { class: 'result-panels' }, [overview, messages]);
  container.replaceChildren(list, panels);
  const tabs = createTabs({ list, panels });

  // ---------- messages ----------

  function messageRow(kind, code, text, where, path) {
    const inner = [
      h('span', { class: 'code', text: code }),
      h('span', { class: 'notice-text', text }),
      where ? h('span', { class: 'where', text: where }) : null,
    ];
    if (path) return h('li', { class: `notice notice-${kind}` }, [h('button', { type: 'button', class: 'notice-jump', onClick: () => onJump(path) }, inner)]);
    return h('li', { class: `notice notice-${kind}` }, inner);
  }

  function messageSections(model, calc, notice) {
    const lists = messageLists(model, calc, notice);
    const out = [];
    const section = (titleKey, rows) => {
      if (rows.length) out.push(h('div', { class: 'result-section' }, [h('h3', { text: t(titleKey) }), h('ul', { class: 'messages-list' }, rows)]));
    };
    section('ui.result.errors', lists.errors.map((e) => messageRow('error', e.code, t(e.code), e.path ? t('ui.msg.path', { path: e.path }) : '', e.path)));
    section('ui.result.warnings', lists.warnings.map((w) => {
      const where = w.where.wedge ? t('ui.result.wedge', { code: w.where.wedge }) : w.where.joint ? t('ui.result.joint', { joint: w.where.joint }) : '';
      return messageRow('warn', w.code, t(w.code), where);
    }));
    section('ui.res.m.app', lists.app.map((m) => messageRow(m.kind, m.code, t(m.code, m.params))));
    return { nodes: out, count: lists.errors.length + lists.warnings.length + lists.app.length };
  }

  // ---------- overview ----------

  const apexTip = createHelpTip();
  const row2 = (label, value, { strong = false, help = null } = {}) => h('tr', { class: strong ? 'is-governing' : null }, [
    h('th', { scope: 'row' }, help ? [h('span', { text: label }), help] : [label]),
    h('td', { class: 'num', text: value }),
  ]);

  /** Text of a required pressure: the value in kPa, "stable" or "unreachable" (SPEC_ETAPPE2C 2.5). */
  const pressureText = (rp) => (rp.state === 'value' ? formatPressure(rp.p) : t(`ui.res.preq.${rp.state}`));

  function table(rows, { sia }) {
    const head = h('tr', {}, [
      h('th', { scope: 'col', text: t('ui.res.col.visible') }), h('th', { scope: 'col', text: t('ui.res.col.color') }), h('th', { scope: 'col', text: t('ui.res.col.code') }),
      h('th', { scope: 'col', text: t('ui.res.col.zone') }), h('th', { class: 'num', scope: 'col', text: t('ui.res.col.volume') }), h('th', { class: 'num', scope: 'col', text: t('ui.res.col.weight') }),
      h('th', { scope: 'col', text: t('ui.res.col.motion') }), h('th', { class: 'num', scope: 'col', text: t(sia ? 'ui.res.col.mu' : 'ui.res.col.fs') }), h('th', { scope: 'col', text: t('ui.res.col.bolts') }),
      sia ? h('th', { class: 'num', scope: 'col', text: t('ui.res.col.preq') }) : null,
    ]);
    return { head, rows };
  }

  const swatchOf = (colorVar, props = {}) => {
    const el = h('span', { class: 'swatch', 'aria-hidden': 'true', ...props });
    el.style.background = `var(${colorVar})`;
    return el;
  };

  /** Line of the critical wedge in the head (SPEC_ETAPPE2A 17 point 4); the wedge is a button that selects it like its row. */
  function criticalNodes(model, calc) {
    const critical = criticalWedge(calc);
    const text = criticalWedgeText(model, critical, getLang());
    const button = critical.code === null ? null : h('button', {
      type: 'button', class: 'link-button', 'data-critical': critical.code, text: text.wedge,
      onClick: () => {
        onSelect(critical.code);
        overview.querySelector('[data-critical]')?.focus(); // the overview was drawn again: keep the focus for the keyboard
      },
    });
    return [h('dt', { text: text.label }), h('dd', { 'data-critical-line': '' }, [text.before, button, text.after])];
  }

  function pyramidTr(r, selected) {
    if (r.kind !== 'wedge') {
      return h('tr', { class: 'is-muted', 'data-code': r.code }, [
        h('td'), h('td'), h('th', { scope: 'row', class: 'code-cell num', text: r.code }),
        h('td', { colspan: r.pressureColumn ? '7' : '6', text: t(r.kind === 'unbounded' ? 'ui.res.unbounded' : 'ui.res.none') }),
      ]);
    }
    const mark = r.mark ? swatchOf(r.mark.colorVar, { class: 'swatch safety-mark', title: r.mark.text }) : null;
    let fsCell;
    if (r.safety.kind === 'sia') {
      fsCell = h('td', { class: 'num' }, [
        mark, h('span', { text: r.safety.infinite ? '∞' : formatFactor(r.safety.value) }), ' ',
        h('span', { class: r.safety.ok ? 'verdict-ok' : 'verdict-bad', text: t(r.safety.ok ? 'ui.fulfilled' : 'ui.notFulfilled') }),
      ]);
      if (r.safety.stable) fsCell = h('td', { class: 'num', text: dash });
    } else fsCell = h('td', { class: 'num' }, [mark, r.safety.stable ? dash : formatFactor(r.safety.value)]);
    // stable wedge in mode sia: no check, sia is null (the row then shows the FS column as "–")
    let visibleCell;
    if (r.belowMinimum) visibleCell = h('td', { class: 'below-min', text: t('ui.res.belowMin') });
    else {
      const box = h('input', { type: 'checkbox', 'data-visible': r.code, 'aria-label': t('ui.res.visibleBox', { code: r.code }) });
      box.checked = r.visible;
      box.addEventListener('change', () => onToggleVisible(r.code, box.checked));
      const target = h('label', { class: 'visible-box' }, [box]); // larger area for the click than the box
      target.addEventListener('click', (e) => e.stopPropagation());
      visibleCell = h('td', {}, [target]);
    }
    const tr = h('tr', { class: `is-wedge${r.belowMinimum ? ' is-below-min' : ''}${selected === r.code ? ' is-selected' : ''}`, 'data-code': r.code, tabindex: '0', 'aria-selected': String(selected === r.code) }, [
      visibleCell,
      h('td', {}, [swatchOf(r.colorVar)]),
      h('th', { scope: 'row', class: 'code-cell num', text: r.code }),
      h('td', { text: r.zone }),
      h('td', { class: 'num', text: formatVolume(r.volume) }),
      h('td', { class: 'num', text: formatForce(r.weight) }),
      h('td', { text: r.motion }),
      fsCell,
      h('td', { text: r.bolts.join(', ') }),
      r.requiredPressure ? h('td', { class: 'num', 'data-preq': r.requiredPressure.state, text: pressureText(r.requiredPressure) }) : null,
    ]);
    tr.addEventListener('click', () => onSelect(r.code));
    tr.addEventListener('keydown', (e) => {
      if (e.target !== tr || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      onSelect(r.code);
    });
    return tr;
  }

  /** Table "Bolts" under the overview (SPEC_ETAPPE2B 12.6): id, length, capacity and the wedges in which the bolt acts. */
  function boltTable(rows, selectedBolt) {
    const head = h('tr', {}, [
      h('th', { scope: 'col', text: t('ui.res.boltId') }), h('th', { class: 'num', scope: 'col', text: t('ui.res.bt.length') }),
      h('th', { class: 'num', scope: 'col', text: t('ui.res.bt.capacity') }), h('th', { scope: 'col', text: t('ui.res.bt.wedges') }),
    ]);
    const body = rows.map((b) => {
      const tr = h('tr', {
        'data-bolt-row': b.id, class: b.id === selectedBolt ? 'is-selected is-pickable' : 'is-pickable', tabindex: '0', 'aria-selected': String(b.id === selectedBolt),
      }, [
        h('th', { scope: 'row', text: b.id }),
        h('td', { class: 'num', text: num(formatCoordinate, b.length) }),
        h('td', { class: 'num', text: num(formatForce, b.capacity) }),
        h('td', { text: b.wedges.length ? b.wedges.map((w) => `${w.code} (${formatForce(w.force)} kN)`).join(', ') : t('ui.res.bt.none') }),
      ]);
      // a row chooses the bolt (SPEC_ETAPPE2C 3)
      tr.addEventListener('click', () => { if (onSelectBolt) onSelectBolt(b.id); });
      tr.addEventListener('keydown', (e) => {
        if (e.target !== tr || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault();
        if (onSelectBolt) onSelectBolt(b.id);
      });
      return tr;
    });
    return h('section', { class: 'detail-group bolt-table' }, [
      h('h4', { text: t('ui.res.g.bolts') }),
      h('div', { class: 'table-wrap' }, [h('table', { class: 'compact', 'aria-label': t('ui.res.g.bolts') }, [h('thead', {}, [head]), h('tbody', {}, body)])]),
    ]);
  }

  function detailNodes(d, model) {
    const g = d.geometry;
    const group = (titleKey, body) => h('section', { class: 'detail-group' }, [h('h4', { text: t(titleKey) }), body]);
    const tbl = (rows) => h('div', { class: 'table-wrap' }, [h('table', { class: 'compact detail-table' }, [h('tbody', {}, rows)])]);
    apexTip.setText(t('ui.res.apexDistanceHelp'), t('ui.res.apexDistance'));
    const geometry = [
      row2(t('ui.res.apex'), `${formatCoordinate(g.apex[0])}, ${formatCoordinate(g.apex[1])}`),
      row2(t('ui.res.apexDistance'), num(formatCoordinate, g.apexDistance), { help: apexTip.element }),
      row2(t('ui.res.volume'), num(formatVolume, g.volume)),
      row2(t('ui.res.weight'), num(formatForce, g.weight)),
      ...g.jointAreas.map((a, i) => row2(t('ui.res.jointArea', { n: i + 1, id: a.id }), num(formatArea, a.value))),
      row2(t('ui.res.excavationArea'), num(formatArea, g.excavationArea)),
      row2(t('ui.res.excavationPerimeter'), num(formatCoordinate, g.excavationPerimeter)),
      row2(t('ui.res.axialRange'), Array.isArray(g.axialRange) ? `${formatCoordinate(g.axialRange[0])} … ${formatCoordinate(g.axialRange[1])}` : dash),
      row2(t('ui.res.axialLength'), num(formatCoordinate, g.axialLength)),
    ];
    const geometryNodes = [tbl(geometry)];
    if (g.warnings.length) {
      geometryNodes.push(h('p', { class: 'hint', text: t('ui.res.wedgeWarnings') }));
      geometryNodes.push(h('ul', { class: 'messages-list' }, g.warnings.map((code) => messageRow('warn', code, t(code)))));
    }
    const f = d.forces;
    const forces = [
      row2(t('ui.res.active'), `${formatForce(f.active.magnitude)}, ${f.active.direction}`),
      row2(t('ui.res.passive'), `${formatForce(f.passive.magnitude)}, ${f.passive.direction}`),
      row2(t('ui.res.movement'), f.movement),
      ...f.normalActive.map((n) => row2(t('ui.res.normalActive', { id: n.id }), formatForce(n.value))),
      ...f.normalSupported.map((n) => row2(t('ui.res.normalSupported', { id: n.id }), formatForce(n.value))),
    ];
    const s = d.safety;
    let safety;
    if (s.kind === 'stable') safety = h('p', { class: 'hint', text: t('ui.res.stableNoCheck') });
    else if (s.kind === 'fs') {
      safety = tbl([
        row2(t('ui.res.fsFalling'), num(formatFactor, s.falling)),
        row2(t('ui.res.fsUnsupported'), num(formatFactor, s.unsupported)),
        row2(t('ui.res.fsSupported'), num(formatFactor, s.supported)),
        row2(t('ui.res.fsGoverning'), num(formatFactor, s.fs), { strong: true }),
      ]);
    } else {
      const head = h('tr', {}, [
        h('th', { scope: 'col', text: t('ui.res.case') }), h('th', { class: 'num', scope: 'col', text: t('ui.res.Ed') }), h('th', { class: 'num', scope: 'col', text: t('ui.res.Rd') }),
        h('th', { class: 'num', scope: 'col', text: t('ui.res.dRd') }), h('th', { class: 'num', scope: 'col', text: t('ui.res.gammaR') }), h('th', { class: 'num', scope: 'col', text: t('ui.res.mu') }),
      ]);
      const body = s.cases.map((c) => h('tr', { class: c.governing ? 'is-governing' : null, 'data-case': c.name }, [
        h('th', { scope: 'row', text: c.governing ? `${t(`ui.res.case.${c.name}`)} (${t('ui.res.governing')})` : t(`ui.res.case.${c.name}`) }),
        h('td', { class: 'num', text: formatForce(c.Ed) }), h('td', { class: 'num', text: formatForce(c.Rd) }), h('td', { class: 'num', text: formatForce(c.dRd) }),
        h('td', { class: 'num', text: formatFactor(c.gammaR) }), h('td', { class: 'num', text: c.utilisation === null ? '∞' : formatFactor(c.utilisation) }),
      ]));
      safety = h('div', {}, [
        h('div', { class: 'table-wrap' }, [h('table', { class: 'compact detail-table cases-table' }, [h('thead', {}, [head]), h('tbody', {}, body)])]),
        h('p', { class: `verdict ${s.ok ? 'verdict-ok' : 'verdict-bad'}`, text: t(s.ok ? 'ui.fulfilled' : 'ui.notFulfilled') }),
      ]);
    }
    // SPEC_ETAPPE2C 2.5: the required pressure (design value) in the group "Safety", mode SIA only
    if (d.requiredPressure) {
      safety = h('div', {}, [safety, tbl([row2(t('ui.res.preq'), `${pressureText(d.requiredPressure)}${d.requiredPressure.state === 'value' ? ' kPa' : ''}`, { strong: true })])]);
    }
    let bolts;
    if (d.bolts.length === 0) bolts = h('p', { class: 'hint', text: t('ui.res.noBolts') });
    else {
      const head = h('tr', {}, [
        h('th', { scope: 'col', text: t('ui.res.boltId') }), h('th', { scope: 'col', text: t('ui.res.boltEffective') }), h('th', { class: 'num', scope: 'col', text: t('ui.res.boltLength') }),
        h('th', { class: 'num', scope: 'col', text: t('ui.res.boltEta') }), h('th', { class: 'num', scope: 'col', text: t('ui.res.boltForce') }),
        h('th', { class: 'num', scope: 'col', text: t('ui.res.boltAxial') }), h('th', { scope: 'col', text: t('ui.res.boltReason') }),
      ]);
      const body = d.bolts.map((b) => h('tr', { 'data-bolt': b.id }, [
        h('th', { scope: 'row', text: b.id }), h('td', { text: t(b.effective ? 'ui.res.yes' : 'ui.res.no') }),
        h('td', { class: 'num', text: num(formatCoordinate, b.lengthInWedge) }), h('td', { class: 'num', text: num(formatEta, b.eta) }), h('td', { class: 'num', text: num(formatForce, b.force) }),
        h('td', { class: 'num', text: num(formatCoordinate, b.axialPosition) }),
        h('td', { text: b.reason ? t(`ui.res.why.${b.reason}`, { t: num(formatCoordinate, b.lengthInWedge) }) : '' }),
      ]));
      bolts = h('div', { class: 'table-wrap' }, [h('table', { class: 'compact detail-table' }, [h('thead', {}, [head]), h('tbody', {}, body)])]);
    }
    return [
      h('h3', { class: 'detail-title', text: `${t('ui.res.detail', { code: d.code })} · ${d.zone ? translate(getLang(), `zone.${d.zone}`) : ''}` }),
      group('ui.res.g.geometry', h('div', {}, geometryNodes)),
      group('ui.res.g.forces', tbl(forces)),
      group('ui.res.g.safety', safety),
      group('ui.res.g.bolts', bolts),
    ];
  }

  function renderOverview({ model, calc, pending, hidden, selected, selectedBolt = null, colorMode, notice }) {
    const nodes = [];
    const result = resultOf(calc);
    if (pending) nodes.push(h('p', { class: 'hint', text: t('ui.status.pending') }));
    else if (!calc) nodes.push(h('p', { class: 'hint', text: t('ui.status.none') }));
    else if (!result) {
      nodes.push(h('p', { class: 'result-state is-error', text: t(calc.kind === 'internal' ? 'ui.result.internal' : 'ui.result.invalid') }));
      const m = messageSections(model, calc, null);
      nodes.push(...m.nodes);
    } else {
      const head = overviewHead(model, calc);
      const sia = head.mode === 'sia';
      const sm = head.summary;
      nodes.push(h('dl', { class: 'result-head' }, [
        h('dt', { text: t('ui.res.head.mode') }), h('dd', { text: t(sia ? 'ui.f.sia' : 'ui.f.characteristic') }),
        h('dt', { text: t('ui.res.head.axis') }), h('dd', { class: 'num', text: head.axis || dash }),
        h('dt', { text: t('ui.res.head.wedges') }), h('dd', { text: t('ui.res.head.counts', { wedges: sm.wedges, small: sm.belowMinimum, unbounded: sm.unbounded, none: sm.none }) }),
        ...criticalNodes(model, calc),
        ...(head.requiredPressure ? [h('dt', { text: t('ui.res.preq') }), h('dd', { class: 'num', 'data-preq-head': head.requiredPressure.state, text: requiredPressureText(head.requiredPressure, t) })] : []),
      ]));
      nodes.push(h('p', { class: 'notice notice-info', 'data-predesign': '', text: t('APP_PREDESIGN') }));
      const rows = pyramidRows(model, calc, { hidden, colorMode, lang: getLang() }).map((r) => ({ ...r, pressureColumn: sia }));
      const { head: thead } = table(rows, { sia });
      nodes.push(h('div', { class: 'table-wrap' }, [h('table', { class: 'compact result-table', 'aria-label': t('ui.res.table') }, [h('thead', {}, [thead]), h('tbody', {}, rows.map((r) => pyramidTr(r, selected)))])]));
      const bolts = boltRows(model, calc);
      if (bolts.length) nodes.push(boltTable(bolts, selectedBolt));
      for (const code of calc.notes) nodes.push(h('p', { class: 'notice notice-info', 'data-note': code }, [h('span', { class: 'code', text: code }), h('span', { class: 'notice-text', text: t(code) })]));
      const d = selected ? wedgeDetail(model, calc, selected) : null;
      if (d) nodes.push(h('div', { class: 'detail', 'data-detail': d.code }, detailNodes(d, model)));
      else nodes.push(h('p', { class: 'hint', text: t('ui.res.pickWedge') }));
    }
    overview.replaceChildren(...nodes);
  }

  function renderMessages({ model, calc, pending, notice }) {
    const m = messageSections(model, pending ? null : calc, notice);
    messages.replaceChildren(...(m.nodes.length ? m.nodes : [h('p', { class: 'hint', text: t('ui.msg.none') })]));
    messagesTab.replaceChildren(h('span', { text: t('ui.res.messages') }), ...(m.count ? [h('span', { class: 'tab-badge', text: String(m.count) })] : []));
  }

  return {
    /** Draw again. state: { model, calc, pending, hidden, selected, colorMode, notice }. The scroll position of the tab stays. */
    render(state) {
      const scroller = container.closest('.area');
      const top = scroller ? scroller.scrollTop : 0;
      list.setAttribute('aria-label', t('ui.res.tabs'));
      overviewTab.textContent = t('ui.res.overview');
      renderOverview(state);
      renderMessages(state);
      if (scroller) scroller.scrollTop = top;
    },
    select: (id) => tabs.select(id),
    get tab() {
      return tabs.current;
    },
  };
}
