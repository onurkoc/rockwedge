// Changes of the model by the input (SPEC_ETAPPE2A 5.1): empty fields, switches, values kept in the session,
// removal of `supports`, bolt ids. No DOM access. All functions change the model they are given.
//
// Rules (5.1):
// - An empty required field is `null` in the model, the core reports the error. The app adds no values.
// - An empty field with a default of the core (cohesion, waterPressure, arcMaxAngle, minVolume, every value in
//   partialFactors) is removed from the model; the field shows the default as a placeholder.
// - Text that cannot be read as a number is `null` in the model (the field shows the error).
// - A switch that is off removes the object (seismic, pressure) from the model; the values stay in the session
//   (the `stash`) and return when the switch is turned on. The first time in a session the values are empty (null; for the
//   pressure the mode is "passive", the default of the core), the core reports the error until they are entered (SPEC_ETAPPE2A 14.7). The same holds for dX, dY of a bolt when the direction is
//   changed to "normal" and for the partial factors in the mode `characteristic`.
// - `supports` is removed when there is neither a pressure nor a bolt.
// - A bolt id that is empty or used twice is not accepted (APP_BOLT_ID_INVALID).

export const DEFAULT_BOLT_LENGTH = 4; // m
export const DEFAULT_BOLT_CAPACITY = 100; // kN
/** Defaults of the core shown as placeholders (SPEC.md 4, SPEC_ETAPPE1B 4). */
export const DEFAULTS = {
  cohesion: 0,
  waterPressure: 0,
  arcMaxAngle: 1,
  minVolume: 0.001,
  partialFactors: { phi: 1.2, c: 1.5, G: 1.0, water: 1.0, R: 1.1, bolt: 1.35 },
};

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

/** Values of one session that are kept while a switch is off. A new stash for every "New" and "Open". */
export function createStash() {
  return { seismic: null, pressure: null, partialFactors: null, boltVectors: new Map() };
}

// ---------- paths ----------

export function getAt(model, segments) {
  let o = model;
  for (const s of segments) {
    if (o === null || typeof o !== 'object') return undefined;
    o = o[s];
  }
  return o;
}

/** Set the value at the path; missing objects on the way are created. */
function setAt(model, segments, value) {
  let o = model;
  for (let i = 0; i < segments.length - 1; i++) {
    const s = segments[i];
    if (o[s] === null || typeof o[s] !== 'object') o[s] = typeof segments[i + 1] === 'number' ? [] : {};
    o = o[s];
  }
  o[segments[segments.length - 1]] = value;
}

function deleteAt(model, segments) {
  const parent = getAt(model, segments.slice(0, -1));
  if (parent !== null && typeof parent === 'object') delete parent[segments[segments.length - 1]];
}

/**
 * A number field. `parsed` is the result of parseNumber: { ok, value }.
 * Unreadable text: null. Empty: null, or removed when `optional`.
 */
export function setNumber(model, segments, parsed, { optional = false } = {}) {
  if (!parsed.ok) setAt(model, segments, null);
  else if (parsed.value === null) {
    if (optional) deleteAt(model, segments);
    else setAt(model, segments, null);
  } else setAt(model, segments, parsed.value);
  cleanup(model);
}

/** A text field; an empty text removes the field when `removeWhenEmpty`. */
export function setText(model, segments, text, { removeWhenEmpty = false } = {}) {
  if (removeWhenEmpty && text === '') deleteAt(model, segments);
  else setAt(model, segments, text);
}

/** Objects that are empty after removing the last default value are removed (partialFactors). */
function cleanup(model) {
  if (isObject(model.partialFactors) && Object.keys(model.partialFactors).length === 0) delete model.partialFactors;
}

// ---------- cross-section ----------

function sectionRow(model, i) {
  if (!Array.isArray(model.section)) model.section = [];
  if (!Array.isArray(model.section[i])) model.section[i] = [null, null];
  const row = model.section[i];
  while (row.length < 2) row.push(null);
  return row;
}

/** Cell of the section table: column 0 = X, 1 = Y, 2 = bulge (empty bulge: the corner has no third value). */
export function setSectionCell(model, i, column, parsed) {
  const row = sectionRow(model, i);
  const value = parsed.ok ? parsed.value : null;
  if (column === 2) {
    if (parsed.ok && value === null) row.length = 2;
    else row[2] = value;
  } else row[column] = value;
}

/** Insert an empty corner after row i (the user fills it; the app invents no values). */
export function insertSectionRow(model, i) {
  if (!Array.isArray(model.section)) model.section = [];
  model.section.splice(i + 1, 0, [null, null]);
}

/** Delete row i as long as two corners remain. Returns true when deleted. */
export function deleteSectionRow(model, i) {
  if (!Array.isArray(model.section) || model.section.length <= 2) return false;
  model.section.splice(i, 1);
  return true;
}

/** Replace the whole section (template). */
export function replaceSection(model, section) {
  model.section = clone(section);
}

// ---------- joints ----------

/**
 * Joints from the link of the app Joints (SPEC_ETAPPE2C 5): id, dip and dip direction of the three rows; friction, cohesion and water pressure
 * of the rows stay (Joints does not know them). picks: [{ id, dip, dipDirection }] for the three rows.
 */
export function applyJointsFromLink(model, picks) {
  if (!Array.isArray(model.joints)) model.joints = [];
  picks.forEach((p, i) => {
    if (typeof model.joints[i] !== 'object' || model.joints[i] === null || Array.isArray(model.joints[i])) model.joints[i] = {};
    model.joints[i].id = p.id;
    model.joints[i].dip = p.dip;
    model.joints[i].dipDirection = p.dipDirection;
  });
}

export function setJointNumber(model, i, key, parsed, optional = false) {
  setNumber(model, ['joints', i, key], parsed, { optional });
}

export function setJointId(model, i, text) {
  setText(model, ['joints', i, 'id'], text, { removeWhenEmpty: true });
}

// ---------- seismic, pressure, supports ----------

export function setSeismicOn(model, on, stash) {
  if (on) {
    if (!isObject(model.seismic)) model.seismic = clone(stash.seismic) ?? { k: null, trend: null, plunge: null };
  } else if (model.seismic !== undefined) {
    if (isObject(model.seismic)) stash.seismic = clone(model.seismic);
    delete model.seismic;
  }
}

/** `supports` is removed when there is neither a pressure nor a bolt. */
export function normalizeSupports(model) {
  const s = model.supports;
  if (!isObject(s)) return;
  const hasBolts = Array.isArray(s.bolts) && s.bolts.length > 0;
  if (!hasBolts && Array.isArray(s.bolts)) delete s.bolts;
  if (s.pressure === undefined && !hasBolts) delete model.supports;
}

function ensureSupports(model) {
  if (!isObject(model.supports)) model.supports = {};
  return model.supports;
}

export function setPressureOn(model, on, stash) {
  if (on) {
    const s = ensureSupports(model);
    if (!isObject(s.pressure)) s.pressure = clone(stash.pressure) ?? { p: null, mode: 'passive' };
  } else if (isObject(model.supports) && model.supports.pressure !== undefined) {
    if (isObject(model.supports.pressure)) stash.pressure = clone(model.supports.pressure);
    delete model.supports.pressure;
    normalizeSupports(model);
  }
}

export function setPressureMode(model, mode) {
  ensureSupports(model);
  if (!isObject(model.supports.pressure)) model.supports.pressure = { p: null };
  model.supports.pressure.mode = mode;
}

export function setBoltEfficiency(model, value) {
  ensureSupports(model).boltEfficiency = value;
}

// ---------- bolts ----------

/** Smallest free id "B<n>" with n >= 1. */
export function nextBoltId(bolts) {
  const used = new Set((Array.isArray(bolts) ? bolts : []).map((b) => (isObject(b) ? b.id : undefined)));
  let n = 1;
  while (used.has(`B${n}`)) n += 1;
  return `B${n}`;
}

/**
 * New bolt at the end of the list: smallest free id, collar not set (the user enters it), direction "normal", length and
 * capacity like the last bolt, otherwise 4 m and 100 kN (SPEC_ETAPPE2A 5.1, 6.4).
 */
export function addBolt(model) {
  const s = ensureSupports(model);
  if (!Array.isArray(s.bolts)) s.bolts = [];
  const last = [...s.bolts].reverse().find((b) => isObject(b) && Number.isFinite(b.length) && Number.isFinite(b.capacity));
  s.bolts.push({
    id: nextBoltId(s.bolts),
    collar: [null, null],
    direction: 'normal',
    length: last ? last.length : DEFAULT_BOLT_LENGTH,
    capacity: last ? last.capacity : DEFAULT_BOLT_CAPACITY,
  });
  return s.bolts.length - 1;
}

export function deleteBolt(model, i) {
  if (!isObject(model.supports) || !Array.isArray(model.supports.bolts)) return;
  model.supports.bolts.splice(i, 1);
  normalizeSupports(model);
}

/** May bolt i get this id? Not empty (after trimming) and not used by another bolt. */
export function isBoltIdFree(model, i, text) {
  const bolts = getAt(model, ['supports', 'bolts']);
  const id = String(text).trim();
  return id !== '' && Array.isArray(bolts) && !bolts.some((b, j) => j !== i && isObject(b) && b.id === id);
}

/** Bolt id: { ok: true } and set, or { ok: false, code: 'APP_BOLT_ID_INVALID' } and the model unchanged (empty or used twice). */
export function setBoltId(model, i, text) {
  if (!isBoltIdFree(model, i, text)) return { ok: false, code: 'APP_BOLT_ID_INVALID' };
  const bolts = model.supports.bolts;
  const oldId = bolts[i].id;
  bolts[i].id = String(text).trim();
  return { ok: true, oldId };
}

/** Collar of the bolt: column 0 = X, 1 = Y. */
export function setBoltCollar(model, i, column, parsed) {
  const bolt = model.supports.bolts[i];
  if (!Array.isArray(bolt.collar)) bolt.collar = [null, null];
  bolt.collar[column] = parsed.ok ? parsed.value : null;
}

/** The collar of the bolt at (x, y) with the direction "normal" (best position of "Optimise bolt", SPEC_ETAPPE2C 3). */
export function placeBolt(model, i, x, y) {
  const bolt = model.supports.bolts[i];
  bolt.collar = [x, y];
  bolt.direction = 'normal';
}

export function setBoltNumber(model, i, key, parsed) {
  model.supports.bolts[i][key] = parsed.ok ? parsed.value : null;
}

/** Direction "normal" or "vector"; dX, dY are kept in the session when switching to "normal" and come back. */
export function setBoltDirectionKind(model, i, kind, stash) {
  const bolt = model.supports.bolts[i];
  if (kind === 'normal') {
    if (Array.isArray(bolt.direction)) stash.boltVectors.set(bolt.id, [...bolt.direction]);
    bolt.direction = 'normal';
  } else if (!Array.isArray(bolt.direction)) {
    bolt.direction = stash.boltVectors.has(bolt.id) ? [...stash.boltVectors.get(bolt.id)] : [null, null];
  }
}

/** Component of the direction vector: column 0 = dX, 1 = dY. */
export function setBoltVector(model, i, column, parsed) {
  const bolt = model.supports.bolts[i];
  if (!Array.isArray(bolt.direction)) bolt.direction = [null, null];
  bolt.direction[column] = parsed.ok ? parsed.value : null;
}

// ---------- analysis ----------

/** Mode of the analysis; the partial factors leave the model in `characteristic` and return in `sia`. */
export function setMode(model, mode, stash) {
  if (!isObject(model.analysis)) model.analysis = {};
  model.analysis.mode = mode;
  if (mode === 'characteristic') {
    if (isObject(model.partialFactors)) stash.partialFactors = clone(model.partialFactors);
    delete model.partialFactors;
  } else if (mode === 'sia' && isObject(stash.partialFactors) && model.partialFactors === undefined) {
    model.partialFactors = clone(stash.partialFactors);
  }
}

export function setFactor(model, key, parsed) {
  setNumber(model, ['partialFactors', key], parsed, { optional: true });
}
