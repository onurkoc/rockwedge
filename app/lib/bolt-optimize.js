// "Optimise bolt" (SPEC_ETAPPE2C 3 and 12 points 5 to 10), without DOM: positions along the outline, angle about the centroid, the targets per
// position, the best position, the run in parts and the data of the curves. The calculation of a position is `analyze` of the core.

import { analyze as coreAnalyze } from '../../core/index.js';

const DEG = Math.PI / 180;

/** Number of positions along the outline (SPEC_ETAPPE2C 12 point 5). */
export const POSITION_COUNT = 360;

/** Angle of a point about the centroid in degrees: 0 = up, positive to the right, -180 to 180 (SPEC.md 8.3). */
export const angleAbout = (centroid, p) => Math.atan2(p[0] - centroid[0], p[1] - centroid[1]) / DEG;

/** Zone of an angle (SPEC.md 8.3, the same table as the core). */
export function zoneOfAngle(theta) {
  const a = Math.abs(theta);
  if (a <= 22.5) return 'roof';
  if (a > 157.5) return 'floor';
  if (theta > 0) {
    if (theta <= 67.5) return 'upperRight';
    if (theta <= 112.5) return 'right';
    return 'lowerRight';
  }
  if (theta >= -67.5) return 'upperLeft';
  if (theta >= -112.5) return 'left';
  return 'lowerLeft';
}

/** The bands of the zones from -180 to 180 for the background of the curves: [{ zone, from, to }] (the floor appears twice). */
export const ZONE_BANDS = [
  { zone: 'floor', from: -180, to: -157.5 }, { zone: 'lowerLeft', from: -157.5, to: -112.5 }, { zone: 'left', from: -112.5, to: -67.5 },
  { zone: 'upperLeft', from: -67.5, to: -22.5 }, { zone: 'roof', from: -22.5, to: 22.5 }, { zone: 'upperRight', from: 22.5, to: 67.5 },
  { zone: 'right', from: 67.5, to: 112.5 }, { zone: 'lowerRight', from: 112.5, to: 157.5 }, { zone: 'floor', from: 157.5, to: 180 },
];

/**
 * `n` points at equal distances of the arc length along the closed polygon, the first at its first corner.
 * Returns [{ x, y, s, angle }] (s: arc length from the first corner, angle about the centroid).
 */
export function perimeterPositions(polygon, centroid, n = POSITION_COUNT) {
  const m = polygon.length;
  const cum = [0];
  for (let i = 0; i < m; i++) {
    const p = polygon[i];
    const q = polygon[(i + 1) % m];
    cum.push(cum[i] + Math.hypot(q[0] - p[0], q[1] - p[1]));
  }
  const total = cum[m];
  const out = [];
  let edge = 0;
  for (let k = 0; k < n; k++) {
    const s = (k * total) / n;
    while (edge < m - 1 && cum[edge + 1] <= s) edge++;
    const p = polygon[edge];
    const q = polygon[(edge + 1) % m];
    const len = cum[edge + 1] - cum[edge];
    const t = len > 0 ? (s - cum[edge]) / len : 0;
    const x = p[0] + (q[0] - p[0]) * t;
    const y = p[1] + (q[1] - p[1]) * t;
    out.push({ x, y, s, angle: angleAbout(centroid, [x, y]) });
  }
  return out;
}

/**
 * Targets of one result (SPEC_ETAPPE2C 12 points 6 and 7).
 *   all       characteristic: smallest FS over the wedges that are not below the minimum volume and move; sia: largest mu (Infinity for
 *             null) over the same wedges; null when no wedge moves
 *   selected  FS or mu of the chosen wedge (null without a choice or when it does not move)
 */
export function targetsOf(result, mode, selectedCode = null) {
  const value = (p) => (mode === 'sia' ? (p.statics.sia && p.statics.sia.utilisation !== null ? p.statics.sia.utilisation : Infinity) : p.statics.FS);
  const moving = result.pyramids.filter((p) => p.status === 'wedge' && !p.belowMinimum && p.statics && p.statics.mode !== 'stable');
  const all = moving.length === 0 ? null : (mode === 'sia' ? Math.max(...moving.map(value)) : Math.min(...moving.map(value)));
  const sel = selectedCode ? moving.find((p) => p.code === selectedCode) : null;
  return { all, selected: sel ? value(sel) : null };
}

/** Index of the best position: characteristic the largest smallest FS, sia the smallest largest mu; the first one for equal values; -1 when none. */
export function bestIndex(values, mode) {
  let best = -1;
  values.forEach((v, i) => {
    if (v === null || v === undefined) return;
    if (best < 0 || (mode === 'sia' ? v < values[best] : v > values[best])) best = i;
  });
  return best;
}

/** The model with the bolt at a position, direction "normal", length and capacity unchanged. */
export function modelAt(model, boltIndex, pos) {
  const m = JSON.parse(JSON.stringify(model));
  m.supports.bolts[boltIndex].collar = [pos.x, pos.y];
  m.supports.bolts[boltIndex].direction = 'normal';
  return m;
}

const modeOf = (model) => (model && model.analysis && model.analysis.mode === 'sia' ? 'sia' : 'characteristic');

/** The collar of a bolt as the core placed it (snapped to the outline), else the collar of the model. */
function collarOf(model, result, boltIndex) {
  for (const p of result.pyramids) if (p.status === 'wedge' && p.statics && p.statics.bolts[boltIndex]) return p.statics.bolts[boltIndex].collarSnapped;
  return model.supports.bolts[boltIndex].collar;
}

/** The targets of the window (SPEC_ETAPPE2C 13): 'all' (all wedges) and 'selected' (the chosen wedge). */
export const TARGETS = ['all', 'selected'];

/** The target the window starts with: the chosen wedge when it can be chosen (13 point 2), else all wedges. */
export const defaultTarget = (result) => (result && result.selectable ? 'selected' : 'all');

/** The best position for a target (no new calculation: the values of all positions are there), or null. */
export const bestOf = (result, target) => (target === 'selected' ? result.bestSelected : result.best);

/**
 * Run the optimisation in parts.
 *   model, boltIndex, selectedCode   the model as it is, the chosen bolt (index in supports.bolts), the chosen wedge (or null)
 *   chunk        positions per part (default 10)
 *   schedule     (fn) => void, runs the next part later (default setTimeout 0); the tests run it at once
 *   isStale      () => boolean, true when the model was changed: the run stops with { cancelled: 'changed' }
 *   onProgress   (done, total)
 *   onDone       (result): { cancelled } or the result
 *   analyze, now injectable
 * The result: { mode, boltId, boltIndex, selectedCode, positions, all, selected, current, best, bestSelected, selectable, noMotion, ms } with
 *   current  { x, y, angle, all, selected } the bolt as it is now; best { index, x, y, angle, all, selected } or null (target "all wedges");
 *   bestSelected the same for the target "chosen wedge" (null when it is not selectable); selectable: a wedge is chosen and it moves
 * Returns { cancel() }.
 */
export function startOptimization({
  model, boltIndex, selectedCode = null, chunk = 10, schedule = (fn) => setTimeout(fn, 0), isStale = () => false,
  onProgress = () => {}, onDone, analyze = coreAnalyze, now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
}) {
  const mode = modeOf(model);
  const t0 = now();
  let cancelled = false;
  const finishCancelled = (reason) => onDone({ cancelled: reason });
  const here = analyze(model);
  if (!here.valid) {
    finishCancelled('invalid');
    return { cancel() {} };
  }
  const positions = perimeterPositions(here.section.polygon, here.section.centroid);
  const cur = targetsOf(here, mode, selectedCode);
  const c = collarOf(model, here, boltIndex);
  const current = { x: c[0], y: c[1], angle: angleAbout(here.section.centroid, c), all: cur.all, selected: cur.selected };
  const all = [];
  const selected = [];
  let k = 0;

  function step() {
    if (cancelled) return;
    if (isStale()) {
      cancelled = true;
      finishCancelled('changed');
      return;
    }
    const end = Math.min(positions.length, k + chunk);
    for (; k < end; k++) {
      const r = analyze(modelAt(model, boltIndex, positions[k]));
      const t = r.valid ? targetsOf(r, mode, selectedCode) : { all: null, selected: null };
      all.push(t.all);
      selected.push(t.selected);
    }
    onProgress(k, positions.length);
    if (k < positions.length) {
      schedule(step);
      return;
    }
    const pick = (values) => {
      const bi = bestIndex(values, mode);
      return bi < 0 ? null : { index: bi, x: positions[bi].x, y: positions[bi].y, angle: positions[bi].angle, all: all[bi], selected: selected[bi] };
    };
    const best = pick(all); // target "all wedges" (SPEC_ETAPPE2C 12 point 8)
    onDone({
      mode, boltId: model.supports.bolts[boltIndex].id, boltIndex, selectedCode, positions, all, selected, current, best,
      // target "chosen wedge" (SPEC_ETAPPE2C 13 point 3): selectable when a wedge is chosen and it moves
      bestSelected: cur.selected === null ? null : pick(selected), selectable: cur.selected !== null,
      noMotion: best === null, ms: now() - t0, cancelled: false,
    });
  }
  schedule(step);
  return { cancel() { cancelled = true; } };
}

/**
 * Data of the curves for the SVG of the window (SPEC_ETAPPE2C 12 point 9): X = angle -180 to 180, Y = FS 0 to 3 or mu 0 to 2 (larger values and
 * infinity at the top edge, marked by an arrow), the line FS = 1 or mu = 1, the current and the best position as vertical lines with their values.
 * Returns { w, h, box: { x0, y0, x1, y1 }, unit, yMax, xOf, yOf, bands, series: { all, selected }, ref, marks, yTicks, xTicks }.
 *   series.x: { d: path data, arrows: [x], strong } (the arrow where a run of values reaches the top edge; strong: the curve of the target)
 *   marks: [{ kind: 'current' | 'best', x, value (of the target), valueOther, angle }]
 */
export function buildPlot(result, { width = 640, height = 260, margin = { l: 44, r: 12, t: 14, b: 34 }, target = 'all' } = {}) {
  const sia = result.mode === 'sia';
  const yMax = sia ? 2 : 3;
  const box = { x0: margin.l, y0: margin.t, x1: width - margin.r, y1: height - margin.b };
  const xOf = (a) => box.x0 + ((a + 180) / 360) * (box.x1 - box.x0);
  const yOf = (v) => box.y1 - (Math.min(Math.max(v, 0), yMax) / yMax) * (box.y1 - box.y0);
  const f = (v) => (Math.round(v * 100) / 100).toString();
  const order = result.positions.map((p, i) => i).sort((a, b) => result.positions[a].angle - result.positions[b].angle || a - b);
  const series = (values) => {
    let d = '';
    let pen = false;
    const arrows = [];
    let up = false;
    for (const i of order) {
      const v = values[i];
      if (v === null || v === undefined) { pen = false; up = false; continue; }
      const x = xOf(result.positions[i].angle);
      d += `${pen ? 'L' : 'M'}${f(x)} ${f(yOf(v))}`;
      pen = true;
      const high = v > yMax;
      if (high && !up) arrows.push(x);
      up = high;
    }
    return { d, arrows };
  };
  const best = bestOf(result, target);
  const marks = [{ kind: 'current', pos: result.current }];
  if (best) marks.push({ kind: 'best', pos: best });
  const step = sia ? 0.5 : 1;
  const yTicks = [];
  for (let v = 0; v <= yMax + 1e-9; v += step) yTicks.push({ y: yOf(v), label: String(v) });
  return {
    w: width, h: height, box, unit: sia ? 'μ' : 'FS', yMax, xOf, yOf,
    bands: ZONE_BANDS.map((b, i) => ({ zone: b.zone, x0: xOf(b.from), x1: xOf(b.to), shade: i % 2 === 0 })),
    target,
    series: { all: { ...series(result.all), strong: target === 'all' }, selected: { ...series(result.selected), strong: target === 'selected' } },
    ref: { y: yOf(1) },
    marks: marks.map((m) => ({ kind: m.kind, x: xOf(m.pos.angle), value: target === 'selected' ? m.pos.selected : m.pos.all, valueOther: target === 'selected' ? m.pos.all : m.pos.selected, angle: m.pos.angle })),
    yTicks,
    xTicks: [-180, -90, 0, 90, 180].map((a) => ({ x: xOf(a), label: `${a}°` })),
  };
}
