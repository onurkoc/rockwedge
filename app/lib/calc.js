// One calculation of the app (SPEC_ETAPPE2A 5.4, 7): check the model, calculate when it is valid. No DOM access.
// The app reaches the core only through core/index.js.

import { validateModel, analyze } from '../../core/index.js';

/** A calculation that takes longer shows the hint APP_SLOW (SPEC_ETAPPE2A 7). */
export const SLOW_MS = 500;

/** Pause after the last change before the model is checked (SPEC_ETAPPE2A 5.4). */
export const DEBOUNCE_MS = 300;

/** While a point is dragged, at most one calculation per interval (SPEC_ETAPPE2A 7; used from order 7). */
export const DRAG_INTERVAL_MS = 100;

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/**
 * Check and calculate.
 *   { kind: 'invalid', errors, warnings: [], notes: [], result: null }          the model is not valid: no result
 *   { kind: 'internal', errors, ... }                                            E_INTERNAL of the core (header: "Calculation error")
 *   { kind: 'computed', ms, errors: [], warnings, notes, result, slow }          ms = time of analyze, slow: longer than SLOW_MS
 * A result always belongs to the model it was calculated from.
 */
export function calculate(model) {
  const check = validateModel(model);
  if (!check.valid) return failed(check.errors);
  const t0 = now();
  const result = analyze(model);
  const ms = now() - t0;
  if (!result.valid) return failed(result.errors);
  return {
    kind: 'computed',
    ms,
    errors: [],
    warnings: result.warnings ?? [],
    notes: result.notes ?? [],
    result,
    slow: ms > SLOW_MS,
  };
}

function failed(errors) {
  const internal = errors.some((e) => e.code === 'E_INTERNAL');
  return { kind: internal ? 'internal' : 'invalid', errors, warnings: [], notes: [], result: null, slow: false };
}

/** Number shown as mark at the tab "Result": errors and warnings of the current state. */
export function messageCount(calc) {
  return calc ? calc.errors.length + calc.warnings.length : 0;
}
