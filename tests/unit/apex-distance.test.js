// Hint "Largest distance of the wedge apex from the outline" (SPEC_ETAPPE2B 13.5): data without DOM.

import test from 'node:test';
import assert from 'node:assert/strict';
import { maxApexDistance } from '../../app/lib/result-view.js';
import { calculate } from '../../app/lib/calc.js';
import { translate } from '../../app/lib/i18n.js';
import { formatCoordinate } from '../../app/lib/numbers.js';
import { loadBenchmark } from './helpers.js';

const calcOf = (name) => {
  const model = loadBenchmark(name);
  delete model.expected;
  return calculate(model);
};

test('maxApexDistance: the largest apexDistance of the wedges that are not below the minimum volume', () => {
  for (const name of ['A1', 'V3', 'H1']) {
    const calc = calcOf(name);
    const values = calc.result.pyramids.filter((p) => p.status === 'wedge' && !p.belowMinimum).map((p) => p.apexDistance);
    assert.ok(values.length > 0, name);
    assert.equal(maxApexDistance(calc), Math.max(...values), name);
  }
});

test('maxApexDistance: no result gives null (the line is missing)', () => {
  assert.equal(maxApexDistance(null), null);
  assert.equal(maxApexDistance({ errors: [{ code: 'E_SECTION_INVALID' }], result: null }), null);
});

test('the text of the hint, DE and EN', () => {
  const d = formatCoordinate(2.3456);
  assert.equal(d, '2.35');
  assert.equal(translate('de', 'ui.hint.apexDistance', { d }), 'Grösster Abstand der Keilspitze vom Umriss: 2.35 m');
  assert.match(translate('en', 'ui.hint.apexDistance', { d }), /distance of the wedge apex from the outline: 2\.35 m/);
});
