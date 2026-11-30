// Input validation (SPEC 4, 4.1; SPEC_ETAPPE1B 4, 4.1).
import { jointNormal } from './orientation.js';
import { cross3, dot3 } from './vector.js';
import { buildSection } from './section.js';
import { resolveBoltGeometry } from './bolts.js';

const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

const DEFAULT_ARC_MAX = 1;
const DEFAULT_MIN_VOLUME = 0.001;
export const DEFAULT_FACTORS = { phi: 1.2, c: 1.5, G: 1.0, water: 1.0, R: 1.1, bolt: 1.35 };

/**
 * Check a model. Returns { errors, data } where data (only if errors is empty)
 * holds the normalised input. Never throws on bad input.
 */
export function checkModel(model) {
  const errors = [];
  const add = (code, message, path) => errors.push({ code, message, path });

  if (!isObj(model)) {
    add('E_MODEL_INVALID', 'model must be an object', '');
    return { errors };
  }

  // axis
  let axis = null;
  if (!isObj(model.axis)) {
    add('E_AXIS_INVALID', 'axis is missing or not an object', 'axis');
  } else {
    const { trend, plunge } = model.axis;
    let ok = true;
    if (!isNum(trend) || trend < 0 || trend >= 360) {
      add('E_AXIS_INVALID', 'axis.trend must be a number in [0, 360)', 'axis.trend');
      ok = false;
    }
    if (!isNum(plunge) || plunge < 0 || plunge > 90) {
      add('E_AXIS_INVALID', 'axis.plunge must be a number in [0, 90]', 'axis.plunge');
      ok = false;
    }
    if (ok) axis = { trend, plunge };
  }

  // joints
  let joints = null;
  if (!Array.isArray(model.joints) || model.joints.length !== 3) {
    add('E_JOINTS_COUNT', 'joints must be an array with exactly three entries', 'joints');
  } else {
    joints = [];
    let geometryOk = true;
    let allOk = true;
    for (let i = 0; i < 3; i++) {
      const j = model.joints[i];
      const path = `joints[${i}]`;
      if (!isObj(j)) {
        add('E_JOINT_INVALID', 'joint must be an object', path);
        geometryOk = false;
        allOk = false;
        continue;
      }
      let gOk = true;
      let sOk = true;
      if (!isNum(j.dip) || j.dip < 0 || j.dip > 90) {
        add('E_JOINT_INVALID', 'dip must be a number in [0, 90]', `${path}.dip`);
        gOk = false;
      }
      if (!isNum(j.dipDirection) || j.dipDirection < 0 || j.dipDirection >= 360) {
        add('E_JOINT_INVALID', 'dipDirection must be a number in [0, 360)', `${path}.dipDirection`);
        gOk = false;
      }
      if (j.id !== undefined && typeof j.id !== 'string') {
        add('E_JOINT_INVALID', 'id must be a string', `${path}.id`);
        gOk = false;
      }
      if (!isNum(j.friction) || j.friction < 0 || j.friction >= 90) {
        add('E_JOINT_STRENGTH', 'friction must be a number in [0, 90)', `${path}.friction`);
        sOk = false;
      }
      if (j.cohesion !== undefined && (!isNum(j.cohesion) || j.cohesion < 0)) {
        add('E_JOINT_STRENGTH', 'cohesion must be a number >= 0', `${path}.cohesion`);
        sOk = false;
      }
      if (j.waterPressure !== undefined && (!isNum(j.waterPressure) || j.waterPressure < 0)) {
        add('E_JOINT_STRENGTH', 'waterPressure must be a number >= 0', `${path}.waterPressure`);
        sOk = false;
      }
      if (!gOk) geometryOk = false;
      if (!gOk || !sOk) allOk = false;
      if (gOk && sOk) {
        joints.push({
          id: j.id ?? `J${i + 1}`, dip: j.dip, dipDirection: j.dipDirection,
          friction: j.friction, cohesion: j.cohesion ?? 0, waterPressure: j.waterPressure ?? 0,
        });
      }
    }
    if (geometryOk) {
      const [n1, n2, n3] = model.joints.map((j) => jointNormal(j.dip, j.dipDirection));
      if (Math.abs(dot3(n1, cross3(n2, n3))) < 1e-6) {
        add('E_JOINTS_DEGENERATE', 'joints are degenerate: two parallel or a common line of intersection', 'joints');
        allOk = false;
      }
    }
    if (!allOk) joints = null;
  }

  // rock
  let unitWeight = null;
  if (!isObj(model.rock) || !isNum(model.rock.unitWeight) || !(model.rock.unitWeight > 0)) {
    add('E_ROCK_INVALID', 'rock.unitWeight must be a number > 0', 'rock.unitWeight');
  } else {
    unitWeight = model.rock.unitWeight;
  }

  // analysis (optional)
  let arcMaxAngle = DEFAULT_ARC_MAX;
  let minVolume = DEFAULT_MIN_VOLUME;
  let mode = 'characteristic';
  if (model.analysis !== undefined) {
    if (!isObj(model.analysis)) {
      add('E_ANALYSIS_INVALID', 'analysis must be an object', 'analysis');
    } else {
      const { arcMaxAngle: a, minVolume: m, mode: md } = model.analysis;
      if (a !== undefined) {
        if (!isNum(a) || !(a > 0) || a > 10) add('E_ANALYSIS_INVALID', 'arcMaxAngle must be in (0, 10]', 'analysis.arcMaxAngle');
        else arcMaxAngle = a;
      }
      if (m !== undefined) {
        if (!isNum(m) || m < 0) add('E_ANALYSIS_INVALID', 'minVolume must be >= 0', 'analysis.minVolume');
        else minVolume = m;
      }
      if (md !== undefined) {
        if (md !== 'characteristic' && md !== 'sia') add('E_MODE_INVALID', 'analysis.mode must be "characteristic" or "sia"', 'analysis.mode');
        else mode = md;
      }
    }
  }

  // partial factors (optional, validated in every mode)
  const factors = { ...DEFAULT_FACTORS };
  if (model.partialFactors !== undefined) {
    if (!isObj(model.partialFactors)) {
      add('E_FACTORS_INVALID', 'partialFactors must be an object', 'partialFactors');
    } else {
      for (const key of Object.keys(DEFAULT_FACTORS)) {
        const v = model.partialFactors[key];
        if (v === undefined) continue;
        if (!isNum(v) || !(v > 0)) add('E_FACTORS_INVALID', `partialFactors.${key} must be a number > 0`, `partialFactors.${key}`);
        else factors[key] = v;
      }
    }
  }

  // seismic (optional)
  let seismic = null;
  if (model.seismic !== undefined) {
    const s = model.seismic;
    if (!isObj(s)) {
      add('E_SEISMIC_INVALID', 'seismic must be an object', 'seismic');
    } else {
      let ok = true;
      if (!isNum(s.k) || s.k < 0) { add('E_SEISMIC_INVALID', 'seismic.k must be a number >= 0', 'seismic.k'); ok = false; }
      if (!isNum(s.trend) || s.trend < 0 || s.trend >= 360) { add('E_SEISMIC_INVALID', 'seismic.trend must be a number in [0, 360)', 'seismic.trend'); ok = false; }
      if (!isNum(s.plunge) || s.plunge < -90 || s.plunge > 90) { add('E_SEISMIC_INVALID', 'seismic.plunge must be a number in [-90, 90]', 'seismic.plunge'); ok = false; }
      if (ok) seismic = { k: s.k, trend: s.trend, plunge: s.plunge };
    }
  }

  // supports (optional)
  let pressure = null;
  let boltEfficiency = 'cosine';
  const rawBolts = []; // validated bolt fields, geometry resolved below
  let boltFieldsOk = true;
  if (model.supports !== undefined) {
    const sp = model.supports;
    if (!isObj(sp)) {
      add('E_SUPPORTS_INVALID', 'supports must be an object', 'supports');
    } else {
      if (sp.pressure !== undefined) {
        const pr = sp.pressure;
        if (!isObj(pr)) {
          add('E_PRESSURE_INVALID', 'supports.pressure must be an object', 'supports.pressure');
        } else {
          let ok = true;
          if (!isNum(pr.p) || pr.p < 0) { add('E_PRESSURE_INVALID', 'supports.pressure.p must be a number >= 0', 'supports.pressure.p'); ok = false; }
          if (pr.mode !== undefined && pr.mode !== 'active' && pr.mode !== 'passive') {
            add('E_PRESSURE_INVALID', 'supports.pressure.mode must be "active" or "passive"', 'supports.pressure.mode');
            ok = false;
          }
          if (ok) pressure = { p: pr.p, mode: pr.mode ?? 'passive' };
        }
      }
      if (sp.boltEfficiency !== undefined) {
        if (sp.boltEfficiency !== 'cosine' && sp.boltEfficiency !== 'none') {
          add('E_SUPPORTS_INVALID', 'supports.boltEfficiency must be "cosine" or "none"', 'supports.boltEfficiency');
        } else boltEfficiency = sp.boltEfficiency;
      }
      if (sp.bolts !== undefined) {
        if (!Array.isArray(sp.bolts)) {
          add('E_SUPPORTS_INVALID', 'supports.bolts must be an array', 'supports.bolts');
          boltFieldsOk = false;
        } else {
          const ids = new Set();
          for (let i = 0; i < sp.bolts.length; i++) {
            const b = sp.bolts[i];
            const path = `supports.bolts[${i}]`;
            const bad = (msg, sub) => { add('E_BOLT_INVALID', msg, sub ? `${path}.${sub}` : path); ok = false; };
            let ok = true;
            if (!isObj(b)) { bad('bolt must be an object'); boltFieldsOk = false; continue; }
            if (typeof b.id !== 'string') bad('id must be a string', 'id');
            else if (ids.has(b.id)) bad(`duplicate bolt id ${b.id}`, 'id');
            else ids.add(b.id);
            const collarOk = Array.isArray(b.collar) && b.collar.length === 2 && isNum(b.collar[0]) && isNum(b.collar[1]);
            if (!collarOk) bad('collar must be [X, Y] with finite numbers', 'collar');
            let direction = null;
            if (b.direction === 'normal') direction = 'normal';
            else if (Array.isArray(b.direction) && b.direction.length === 2 && isNum(b.direction[0]) && isNum(b.direction[1])) {
              if (Math.hypot(b.direction[0], b.direction[1]) > 0) direction = [b.direction[0], b.direction[1]];
              else bad('direction has length 0', 'direction');
            } else bad('direction must be "normal" or [dX, dY]', 'direction');
            if (!isNum(b.length) || !(b.length > 0)) bad('length must be a number > 0', 'length');
            if (!isNum(b.capacity) || !(b.capacity > 0)) bad('capacity must be a number > 0', 'capacity');
            if (ok) rawBolts.push({ id: b.id, collar: [b.collar[0], b.collar[1]], direction, length: b.length, capacity: b.capacity, path });
            else boltFieldsOk = false;
          }
        }
      }
    }
  }

  // section (uses the default arc division if arcMaxAngle itself was invalid)
  const section = buildSection(model.section, arcMaxAngle);
  for (const e of section.errors) errors.push(e);

  // bolt geometry needs the decomposed section
  const bolts = [];
  if (section.errors.length === 0 && boltFieldsOk) {
    for (const b of rawBolts) {
      const g = resolveBoltGeometry(b, section.polygon, section.diameter);
      if (g.error) {
        add('E_BOLT_INVALID', g.error, b.path);
      } else {
        bolts.push({ id: b.id, collar: b.collar, collarSnapped: g.snapped, edges: g.edges, d: g.d, length: b.length, capacity: b.capacity });
      }
    }
  }

  if (errors.length > 0) return { errors };
  return {
    errors,
    data: {
      axis, joints, unitWeight, arcMaxAngle, minVolume, section, mode, factors, seismic,
      pressure, bolts, boltEfficiency,
    },
  };
}

/** SPEC 9.1: validateModel(model) -> { valid, errors }. Never throws. */
export function validateModel(model) {
  try {
    const { errors } = checkModel(model);
    return { valid: errors.length === 0, errors };
  } catch (e) {
    return {
      valid: false,
      errors: [{ code: 'E_INTERNAL', message: `unexpected internal error during validation: ${e instanceof Error ? e.message : String(e)}`, path: '' }],
    };
  }
}
