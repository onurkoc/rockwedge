// Joint normals, axis vector and cross-section frame (SPEC 3).
import { DEG, cross3, dot3, scale3, sub3, norm3 } from './vector.js';

/** Unit normal pointing up for a plane with dip alpha and dip direction beta (degrees). SPEC 3.3 */
export function jointNormal(dip, dipDirection) {
  const a = dip * DEG;
  const b = dipDirection * DEG;
  return [Math.sin(a) * Math.sin(b), Math.sin(a) * Math.cos(b), Math.cos(a)];
}

/** Unit axis vector for trend tau and plunge rho (degrees, plunge positive downwards). SPEC 3.4 */
export function axisVector(trend, plunge) {
  const t = trend * DEG;
  const p = plunge * DEG;
  return [Math.sin(t) * Math.cos(p), Math.cos(t) * Math.cos(p), -Math.sin(p)];
}

/** Cross-section frame {u, v, h}. SPEC 3.5 */
export function crossSectionFrame(trend, plunge) {
  const u = axisVector(trend, plunge);
  const ez = [0, 0, 1];
  const w = sub3(ez, scale3(u, dot3(ez, u)));
  const lw = norm3(w);
  const v = lw >= 1e-9 ? scale3(w, 1 / lw) : [0, 1, 0];
  const h = cross3(u, v);
  return { u, v, h };
}
