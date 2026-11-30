// Small 3D / 2D vector helpers. Pure functions, no state.

export const DEG = Math.PI / 180;

export const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross3 = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const norm3 = (a) => Math.hypot(a[0], a[1], a[2]);

export const cross2 = (a, b) => a[0] * b[1] - a[1] * b[0];
export const dot2 = (a, b) => a[0] * b[0] + a[1] * b[1];
export const norm2 = (a) => Math.hypot(a[0], a[1]);
