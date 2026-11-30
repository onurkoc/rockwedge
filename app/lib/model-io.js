// Adapted from GroundSlide app/lib/model-io.js (SPEC_ETAPPE2A chapter 4: new template, file name rule).
// Reading and writing the model file. No DOM access.
//
// The file is the JSON model of SPEC.md 4 and SPEC_ETAPPE1B 4 plus the top-level field
// "formatVersion". Fields the app does not know (e.g. "expected" of the benchmarks) are
// kept unchanged, in their order.

import { translate } from './i18n.js';

/** Highest file format version this app knows. */
export const FORMAT_VERSION = 1;

/** App error codes of this module (texts in i18n.js). */
export const APP_JSON_INVALID = 'APP_JSON_INVALID';
export const APP_FORMAT_VERSION = 'APP_FORMAT_VERSION';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function failure(lang, code, params) {
  return { ok: false, error: { code, params, message: translate(lang, code, params) } };
}

/**
 * Text -> model.
 * Returns { ok: true, model, formatVersion } or { ok: false, error: { code, params, message } }.
 * - invalid JSON or not a JSON object: APP_JSON_INVALID
 * - formatVersion missing: 1; greater than FORMAT_VERSION (or not an integer >= 1): APP_FORMAT_VERSION,
 *   the file is not loaded
 * The returned model does not contain formatVersion; writeModel adds it.
 */
export function readModel(text, lang = 'en') {
  let data;
  try {
    data = JSON.parse(typeof text === 'string' ? text.replace(/^﻿/, '') : text);
  } catch {
    return failure(lang, APP_JSON_INVALID);
  }
  if (!isObject(data)) return failure(lang, APP_JSON_INVALID);

  const { formatVersion = 1, ...model } = data;
  if (!Number.isInteger(formatVersion) || formatVersion < 1 || formatVersion > FORMAT_VERSION) {
    return failure(lang, APP_FORMAT_VERSION, { version: JSON.stringify(formatVersion), known: FORMAT_VERSION });
  }
  return { ok: true, model, formatVersion };
}

/** Model -> JSON text, 2 spaces indent, formatVersion first, all other fields unchanged and in their order. */
export function writeModel(model) {
  if (!isObject(model)) throw new TypeError('writeModel: model must be an object');
  const { formatVersion: _ignored, ...rest } = model;
  return JSON.stringify({ formatVersion: FORMAT_VERSION, ...rest }, null, 2);
}

/** Template for "New" (SPEC_ETAPPE2A 4, G10): horseshoe B 10 m, walls 4 m, axis 120/10, joints as V3. */
export function createNewModel(lang = 'en') {
  return {
    meta: { name: translate(lang, 'model.newName'), units: 'SI' },
    axis: { trend: 120, plunge: 10 },
    section: [[-5, 0], [5, 0], [5, 4, 1], [-5, 4]],
    joints: [
      { id: 'J1', dip: 65, dipDirection: 30, friction: 35, cohesion: 0, waterPressure: 0 },
      { id: 'J2', dip: 70, dipDirection: 150, friction: 35, cohesion: 0, waterPressure: 0 },
      { id: 'J3', dip: 40, dipDirection: 270, friction: 35, cohesion: 0, waterPressure: 0 },
    ],
    rock: { unitWeight: 26 },
    analysis: { mode: 'characteristic', arcMaxAngle: 1, minVolume: 0.001 },
  };
}

/** Name of the model as a file name without extension; characters not allowed in file names are replaced by "_". */
export function baseNameFor(model) {
  const name = isObject(model) && isObject(model.meta) && typeof model.meta.name === 'string' ? model.meta.name : '';
  const clean = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .trim()
    .replace(/[. ]+$/, '');
  return clean || 'rockwedge';
}

/** Download file name "<meta.name>.json" of the saved model. */
export function fileNameFor(model) {
  return `${baseNameFor(model)}.json`;
}
