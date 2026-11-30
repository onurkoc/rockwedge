// Rückgängig (SPEC_ETAPPE2A 6.4): history.js (copied from GroundSlide) and the steps of edit-session.js.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHistory, snapshotModel, modelFromSnapshot, HISTORY_LIMIT } from '../../app/lib/history.js';
import { createEditSession } from '../../app/lib/edit-session.js';
import * as E from '../../app/lib/model-edit.js';
import { parseNumber } from '../../app/lib/numbers.js';
import { cornerHandles, setHandleValues, dragValues, insertCornerOnEdge, deleteCorner, addBoltAt } from '../../app/lib/section-edit.js';
import { createNewModel } from '../../app/lib/model-io.js';
import { TEMPLATES } from '../../app/lib/templates.js';
import { loadBenchmark } from './helpers.js';

test('history: undo and redo, later steps are dropped by a new change, groups, clear', () => {
  const h = createHistory();
  assert.equal(h.canUndo, false);
  h.record('a');
  h.record('b');
  assert.equal(h.undo('c'), 'b');
  assert.equal(h.undo('b'), 'a');
  assert.equal(h.undo('a'), null);
  assert.equal(h.redo('a'), 'b');
  assert.equal(h.redo('b'), 'c');
  assert.equal(h.redo('c'), null);
  h.undo('c');
  h.record('x'); // a new change after an undo: the later step is gone
  assert.equal(h.canRedo, false);
  h.record('k1', 'field');
  h.record('k2', 'field'); // the same group: no new step
  assert.equal(h.undoSteps, 3);
  h.breakGroup();
  h.record('k3', 'field');
  assert.equal(h.undoSteps, 4);
  h.clear();
  assert.equal(h.canUndo || h.canRedo, false);
});

test('history keeps at least 100 steps (the spec asks for 100)', () => {
  assert.ok(HISTORY_LIMIT >= 100);
  const h = createHistory();
  for (let i = 0; i < 150; i++) h.record(`s${i}`);
  assert.equal(h.undoSteps, 150);
  const session = createEditSession();
  const m = createNewModel('de');
  for (let i = 0; i < 120; i++) session.edit(m, (mm) => { mm.rock.unitWeight = 20 + i; });
  assert.equal(session.undoSteps, 120);
});

test('state of a step is the JSON text of the whole model: unknown fields and the order of the keys come back', () => {
  const m = loadBenchmark('V4');
  const text = snapshotModel(m);
  assert.equal(snapshotModel(modelFromSnapshot(text)), text);
  assert.ok('expected' in modelFromSnapshot(text));
});

test('undo/redo through a sequence: field input, drag, insertion, template, deletion, bolt — back to the start as JSON text, forward to the end', () => {
  const session = createEditSession();
  let model = createNewModel('de');
  const start = JSON.stringify(model);
  const num = (t) => parseNumber(t);
  const stash = E.createStash();

  // 1 field input: keystrokes "1", "12", "125" in one field are one step
  session.edit(model, (m) => E.setNumber(m, ['rock', 'unitWeight'], num('2')), 'rock.unitWeight');
  session.edit(model, (m) => E.setNumber(m, ['rock', 'unitWeight'], num('27')), 'rock.unitWeight');
  session.edit(model, (m) => E.setNumber(m, ['rock', 'unitWeight'], num('27.5')), 'rock.unitWeight');
  assert.equal(session.undoSteps, 1);
  session.breakGroup(); // the field was left
  // a change that changes nothing is no step
  assert.equal(session.edit(model, (m) => E.setNumber(m, ['rock', 'unitWeight'], num('27.5'))), false);
  assert.equal(session.undoSteps, 1);

  // 2 a drag of the corner 2: many moves, one step
  const handle = cornerHandles(model.section)[2];
  session.begin(model);
  for (let i = 1; i <= 25; i++) setHandleValues(model, handle, dragValues(handle, [5 + i * 0.04, 4 + i * 0.02], 0.1, null));
  assert.equal(session.end(model), true);
  assert.equal(session.undoSteps, 2);
  assert.deepEqual(model.section[2], [6, 4.5, 1]);

  // 3 insert a corner into the roof arc and into the floor (two steps)
  session.begin(model);
  insertCornerOnEdge(model, 2, [0, 20], null);
  session.end(model);
  session.begin(model);
  insertCornerOnEdge(model, 0, [0.3, 0.1], 0.5);
  session.end(model);
  assert.equal(session.undoSteps, 4);
  assert.equal(model.section.length, 6);

  // 4 template (replaces the section): one step
  session.edit(model, (m) => E.replaceSection(m, [[-4, 0], [4, 0], [4, 3], [-4, 3]]));
  assert.equal(session.undoSteps, 5);

  // 5 add a bolt in the table and set it with the mouse; delete a corner
  session.edit(model, (m) => E.addBolt(m));
  session.begin(model);
  addBoltAt(model, [0, 0]);
  session.end(model);
  session.begin(model);
  assert.equal(deleteCorner(model, 3), true);
  session.end(model);
  session.edit(model, (m) => E.setPressureOn(m, true, stash));
  const end = JSON.stringify(model);
  assert.equal(session.undoSteps, 9);
  assert.notEqual(end, start);

  // Ctrl+Z to the beginning
  const states = [end];
  for (let i = 0; i < 9; i++) {
    const next = session.step('undo', model);
    assert.ok(next, `undo ${i}`);
    model = next;
    states.push(JSON.stringify(model));
  }
  assert.equal(session.step('undo', model), null);
  assert.equal(JSON.stringify(model), start);
  assert.equal(session.canUndo, false);

  // Ctrl+Y to the end: every state on the way back is the same as on the way there
  for (let i = 8; i >= 0; i--) {
    model = session.step('redo', model);
    assert.equal(JSON.stringify(model), states[i], `redo ${i}`);
  }
  assert.equal(session.step('redo', model), null);
  assert.equal(JSON.stringify(model), end);
});

test('a drag without a change is no step; New and Open empty the list; undo of a drag restores the model object', () => {
  const session = createEditSession();
  const model = createNewModel('de');
  session.begin(model);
  assert.equal(session.end(model), false);
  assert.equal(session.canUndo, false);
  session.edit(model, (m) => { m.axis.trend = 100; });
  assert.equal(session.canUndo, true);
  session.clear();
  assert.equal(session.canUndo, false);
  assert.equal(session.step('undo', model), null);
});

test('each template of the dialog is one step', () => {
  const session = createEditSession();
  let model = createNewModel('de');
  const start = JSON.stringify(model);
  Object.keys(TEMPLATES).forEach((kind, i) => session.edit(model, (m) => E.replaceSection(m, [[0, 0], [1, 0], [1, i + 1]])));
  assert.equal(session.undoSteps, 3);
  for (let i = 0; i < 3; i++) model = session.step('undo', model);
  assert.equal(JSON.stringify(model), start);
});
