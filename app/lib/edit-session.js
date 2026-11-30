// Steps of the history for the edits of the page (SPEC_ETAPPE2A 6.4 "Rückgängig"): which change is one step. No DOM access.
// Pattern from GroundSlide app/main.js (applyEdit, sketchEdit.begin/end, stepHistory); the list itself is lib/history.js.
//
// One step is: an accepted field input (the keystrokes in one field are one step: `group` = path of the field), one drag
// (pressing to releasing, not one step per mouse move), an insertion, a deletion, "Apply" of a template.
// The state of a step is the JSON text of the whole model, so fields the app does not know and their order come back unchanged.

import { createHistory, snapshotModel, modelFromSnapshot } from './history.js';

export function createEditSession({ limit } = {}) {
  const history = createHistory(limit === undefined ? {} : { limit });
  let moveBefore = null; // state of the model when a drag began

  return {
    /** A change of the model by the input: `mutate(model)`. Recorded only when the model changed. Returns true when it changed. */
    edit(model, mutate, group = null) {
      const before = snapshotModel(model);
      mutate(model);
      if (snapshotModel(model) === before) return false;
      history.record(before, group);
      return true;
    },
    /** A drag or another edit with the mouse begins: the state before it. */
    begin(model) {
      moveBefore = snapshotModel(model);
    },
    /** The drag is over: one step when the model changed since `begin`. Returns true when a step was made. */
    end(model) {
      const changed = moveBefore !== null && snapshotModel(model) !== moveBefore;
      if (changed) history.record(moveBefore);
      moveBefore = null;
      history.breakGroup();
      return changed;
    },
    /** `direction` 'undo' or 'redo': the model of the earlier or later state (a new object), or null when there is none. */
    step(direction, model) {
      const current = snapshotModel(model);
      const target = direction === 'undo' ? history.undo(current) : history.redo(current);
      return target === null ? null : modelFromSnapshot(target);
    },
    /** The next change makes a new step (a field was left). */
    breakGroup: () => history.breakGroup(),
    /** New and Open empty the list. */
    clear() {
      history.clear();
      moveBefore = null;
    },
    get canUndo() {
      return history.canUndo;
    },
    get canRedo() {
      return history.canRedo;
    },
    get undoSteps() {
      return history.undoSteps;
    },
  };
}
