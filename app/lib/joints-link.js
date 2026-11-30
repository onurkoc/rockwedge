// Joints from the link of the app Joints (SPEC_ETAPPE2C 5 and 11 points 4 to 6), without DOM.
// Pattern: Joints app/link.js (format A=118&B=10&H=8&n=3&j=295,85,1,Kl+1b&j=...: j = dip direction, dip, spacing, name; the name comes last and may
// contain commas and special characters). Unlike Joints, which replaces what is missing by default values, nothing is added here: a joint with
// invalid values is listed as invalid with its reason and cannot be chosen. Only the parameters j are read (A, B, H, n are skipped).

import { parseNumber } from './numbers.js';

/** Longest id taken over from a name (characters, not UTF-16 units). */
export const MAX_ID_LENGTH = 20;

/**
 * The part of the text that holds the parameters: all after the first #, else the text itself (without a leading ?).
 * @param {string} text the whole address or only the part after #
 */
function parameterPart(text) {
  const s = String(text).trim();
  const k = s.indexOf('#');
  return k >= 0 ? s.slice(k + 1) : s.replace(/^\?/, '');
}

/** One joint from "dip direction,dip,spacing,name" (the name is all after the third comma). */
function parseJoint(text, index) {
  const parts = [];
  let rest = text;
  for (let i = 0; i < 3; i++) {
    const k = rest.indexOf(',');
    if (k < 0) return { index, name: '', dipDirection: null, dip: null, valid: false, reason: 'format' };
    parts.push(rest.slice(0, k));
    rest = rest.slice(k + 1);
  }
  const dd = parseNumber(parts[0]);
  const dip = parseNumber(parts[1]);
  const joint = { index, name: rest, dipDirection: dd.ok ? dd.value : null, dip: dip.ok ? dip.value : null, valid: false, reason: null };
  if (!dd.ok || dd.value === null || !dip.ok || dip.value === null) joint.reason = 'number';
  else if (!(dd.value >= 0 && dd.value < 360)) joint.reason = 'dipDirection';
  else if (!(dip.value >= 0 && dip.value <= 90)) joint.reason = 'dip';
  else joint.valid = true;
  return joint;
}

/**
 * Joints of a link.
 * Returns { ok: true, joints: [{ index, name, dipDirection, dip, valid, reason }] } in the order of the link (reason: null for a valid joint,
 * else 'format' | 'number' | 'dipDirection' | 'dip'), or { ok: false, code: 'APP_JOINTS_LINK_INVALID' } when the text is no link or has no valid joint.
 */
export function parseJointsLink(text) {
  const invalid = { ok: false, code: 'APP_JOINTS_LINK_INVALID' };
  if (typeof text !== 'string') return invalid;
  let raw;
  try {
    raw = new URLSearchParams(parameterPart(text)).getAll('j');
  } catch {
    return invalid;
  }
  const joints = raw.map((r, i) => parseJoint(r, i));
  if (!joints.some((j) => j.valid)) return invalid;
  return { ok: true, joints };
}

/**
 * The ids for the chosen joints, in the order of the list: the name (without spaces at the ends) cut to MAX_ID_LENGTH characters; when it is
 * empty or already taken in the choice, J1, J2, J3 by the row (the next free one if that is taken too).
 * @param {{ name: string }[]} chosen
 * @returns {string[]}
 */
export function jointIds(chosen) {
  const used = new Set();
  return chosen.map((j, row) => {
    let id = Array.from(String(j.name).trim()).slice(0, MAX_ID_LENGTH).join('');
    if (id === '' || used.has(id)) {
      id = `J${row + 1}`;
      for (let k = 1; used.has(id); k++) id = `J${k}`;
    }
    used.add(id);
    return id;
  });
}

/**
 * What "Apply" puts into the three rows: [{ id, dip, dipDirection }] for exactly three chosen valid joints, else null.
 * @param {{ name: string, dip: number, dipDirection: number, valid: boolean }[]} chosen the chosen joints in the order of the list
 */
export function jointsToApply(chosen) {
  if (!Array.isArray(chosen) || chosen.length !== 3 || !chosen.every((j) => j && j.valid)) return null;
  const ids = jointIds(chosen);
  return chosen.map((j, i) => ({ id: ids[i], dip: j.dip, dipDirection: j.dipDirection }));
}
