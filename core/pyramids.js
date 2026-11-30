// Joint pyramids: codes, inward normals, classification (SPEC 6).
import { dot3, scale3 } from './vector.js';

export const EPS = 1e-9;

/** The eight codes in order 000 ... 111 (first digit = J1; 0 = upper side). */
export const PYRAMID_CODES = ['000', '001', '010', '011', '100', '101', '110', '111'];

/** Inward normals N_i = sigma_i * n_i with sigma_i = +1 for digit 0 and -1 for digit 1. */
export function inwardNormals(code, normals) {
  return [0, 1, 2].map((i) => scale3(normals[i], code[i] === '0' ? 1 : -1));
}

/** Class of a pyramid for axis u: 'unbounded' or 'candidate'. */
export function classifyPyramid(N, u) {
  const m = N.map((n) => dot3(n, u));
  const mn = Math.min(...m);
  const mx = Math.max(...m);
  if (mn >= -EPS || mx <= EPS) return 'unbounded';
  return 'candidate';
}

/** Indices of joints that are parallel to the axis (|n_i . u| <= eps). */
export function parallelJoints(normals, u) {
  const out = [];
  for (let i = 0; i < 3; i++) if (Math.abs(dot3(normals[i], u)) <= EPS) out.push(i);
  return out;
}
