// Public interface of the core (SPEC 9.1, 9.2).
import { checkModel, validateModel } from './model.js';
import { crossSectionFrame, jointNormal } from './orientation.js';
import { PYRAMID_CODES, classifyPyramid, inwardNormals, parallelJoints } from './pyramids.js';
import { computeWedge } from './wedge.js';
import { computeStatics } from './statics.js';

export { validateModel };

/**
 * SPEC_ETAPPE2C 12.1: `summary.requiredPressure` { p, code } (mode sia). code is the wedge with the largest p_req among the wedges that are not
 * below the minimum volume and whose `reason` is null; for equal p_req (also all 0) the first in the order of the codes. Only when no such wedge
 * exists (all stable) it is { p: 0, code: null }. A wedge with reason 'unreachable' gives { p: null, code } (the first one).
 * @param {Array} pyramids the entries of `pyramids`
 */
export function summarizeRequiredPressure(pyramids) {
  let best = null;
  for (const q of pyramids) {
    if (q.status !== 'wedge' || q.belowMinimum) continue;
    const r = q.statics.requiredPressure;
    if (r.reason === 'unreachable') return { p: null, code: q.code };
    if (r.reason === null && (best === null || r.p > best.p)) best = { p: r.p, code: q.code };
  }
  return best ?? { p: 0, code: null };
}

/** analyze(model) -> result (SPEC 9.2). Never throws. */
export function analyze(model) {
  try {
    const { errors, data } = checkModel(model);
    if (errors.length > 0) return { valid: false, errors, warnings: [] };

    const { axis, joints, unitWeight, minVolume, section } = data;
    const frame = crossSectionFrame(axis.trend, axis.plunge);
    const normals = joints.map((j) => jointNormal(j.dip, j.dipDirection));
    const warnings = [];

    for (const i of parallelJoints(normals, frame.u)) {
      warnings.push({
        code: 'W_JOINT_PARALLEL_AXIS',
        message: `joint ${joints[i].id} is parallel to the axis: prismatic wedges are possible but not computed in stage 1a`,
        joint: joints[i].id,
      });
    }

    const ctx = {
      frame,
      polygon: section.polygon,
      centroid: section.centroid,
      diameter: section.diameter,
      unitWeight,
      minVolume,
      joints: data.joints,
      seismic: data.seismic,
      pressure: data.pressure,
      bolts: data.bolts,
      boltEfficiency: data.boltEfficiency,
      mode: data.mode,
      factors: data.factors,
    };

    const pyramids = PYRAMID_CODES.map((code) => {
      const N = inwardNormals(code, normals);
      if (classifyPyramid(N, frame.u) === 'unbounded') return { code, status: 'unbounded' };
      const w = computeWedge(N, ctx);
      if (w.status !== 'wedge') return { code, status: w.status };
      const { internal, ...pub } = w; // internal data is not part of the result
      for (const ww of pub.warnings) warnings.push({ ...ww, pyramid: code });
      return { code, ...pub, statics: computeStatics(w, N, ctx) };
    });

    const notes = [];
    if (data.mode === 'sia') {
      if (data.pressure && data.pressure.p > 0) notes.push('N_SIA_PRESSURE_DESIGN');
      if (data.bolts.length > 0) notes.push('N_SIA_BOLT_GZ2');
    }

    const summary = {
      wedges: pyramids.filter((p) => p.status === 'wedge').length,
      belowMinimum: pyramids.filter((p) => p.status === 'wedge' && p.belowMinimum).length,
      none: pyramids.filter((p) => p.status === 'none').length,
      unbounded: pyramids.filter((p) => p.status === 'unbounded').length,
    };

    if (data.mode === 'sia') summary.requiredPressure = summarizeRequiredPressure(pyramids);

    return {
      valid: true,
      errors: [],
      warnings,
      frame,
      section: { polygon: section.polygon, area: section.area, centroid: section.centroid, diameter: section.diameter },
      pyramids,
      summary,
      notes,
    };
  } catch (e) {
    return {
      valid: false,
      errors: [{ code: 'E_INTERNAL', message: `unexpected internal error: ${e instanceof Error ? e.message : String(e)}`, path: '' }],
      warnings: [],
    };
  }
}
