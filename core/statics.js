// Statics of a wedge: forces, movement mode, normal forces, resistance, safety factor
// (SPEC_ETAPPE1B 5 to 9).
import { DEG, add3, cross3, dot3, norm3, scale3, sub3 } from './vector.js';
import { axisVector } from './orientation.js';

const ZERO = [0, 0, 0];

/** SPEC 1b 7.1: normal forces on the planes for a force F. `contact` holds 0-based plane indices. */
export function normalForces(F, N, contact) {
  const out = [0, 0, 0];
  if (contact.length === 1) {
    out[contact[0]] = -dot3(F, N[contact[0]]);
  } else if (contact.length === 2) {
    const [i, j] = contact;
    const nij = cross3(N[i], N[j]);
    const nji = cross3(N[j], N[i]);
    const d2 = dot3(nij, nij);
    out[i] = -dot3(cross3(F, N[j]), nij) / d2;
    out[j] = -dot3(cross3(F, N[i]), nji) / d2;
  }
  return out;
}

/** Movement direction projected on plane i: (N_i x A) x N_i, normalised (null if A is parallel to N_i). */
function slideOnPlane(Ni, A) {
  const v = cross3(cross3(Ni, A), Ni);
  const l = norm3(v);
  return l > 0 ? scale3(v, 1 / l) : null;
}

/** SPEC 1b 6: movement mode from the active resultant A. */
export function movementMode(A, N, G) {
  const nA = norm3(A);
  if (nA <= 1e-12 * G) return { mode: 'stable', contact: [], s: null, s0: null, nA };
  const s0 = scale3(A, 1 / nA);

  // 1 falling / lifting
  if ([0, 1, 2].every((i) => dot3(N[i], s0) > 0)) {
    return { mode: s0[2] <= 0 ? 'falling' : 'lifting', contact: [], s: s0, s0, nA };
  }
  const si = [0, 1, 2].map((i) => slideOnPlane(N[i], A));

  // 2 sliding on one plane
  for (let i = 0; i < 3; i++) {
    if (!(dot3(A, N[i]) < 0) || si[i] === null) continue;
    const others = [0, 1, 2].filter((j) => j !== i);
    if (others.every((j) => dot3(si[i], N[j]) > 0)) return { mode: 'plane', contact: [i], s: si[i], s0, nA };
  }

  // 3 sliding on two planes
  for (const [i, j, k] of [[0, 1, 2], [0, 2, 1], [1, 2, 0]]) {
    const e = cross3(N[i], N[j]);
    const le = norm3(e);
    if (!(le > 0)) continue;
    const sg = Math.sign(dot3(e, A));
    const sij = scale3(e, sg / le);
    const sIJ = si[i] === null ? 0 : dot3(si[i], N[j]);
    const sJI = si[j] === null ? 0 : dot3(si[j], N[i]);
    if (dot3(sij, N[k]) > 0 && sIJ <= 0 && sJI <= 0) return { mode: 'twoPlanes', contact: [i, j], s: sij, s0, nA };
  }
  return { mode: 'stable', contact: [], s: null, s0, nA };
}

/**
 * Position of a bolt along the tunnel axis (SPEC_ETAPPE1B 15 (1.2)).
 * For the collar point (X, Y) the point on the axis line is x(s) = X*h + Y*v + s*u. Each condition
 * N_i . (x(s) - a) >= -tol is linear in s: c[i] + s*k[i] >= -tol. Their intersection is the hit range [s1, s2]
 * (null if empty: the bolt does not start in the wedge). The length in the wedge at s is
 * t(s) = min over i with nb[i] < 0 of -(c[i] + s*k[i]) / nb[i]: concave and piecewise linear.
 * s_b is the point of the range with the largest t(s) (the thickest point of the wedge along the bolt line);
 * if the maximum is reached on a segment (within tol) its middle is taken.
 * @param {number[]} c    N_i . (X*h + Y*v - a)
 * @param {number[]} k    N_i . u
 * @param {number[]} nb   N_i . b
 * @param {number} tol    tolerance (1e-9 * D)
 * @param {[number, number]} bounds finite axial range of the wedge, only used where the hit range is unbounded
 * @returns {null | {s1: number, s2: number, sb: number, tAus: number|null, lines: {alpha: number, beta: number}[], t: (s: number) => number}}
 *   tAus null if no plane limits the bolt; t(s) is Infinity then
 */
export function locateBolt(c, k, nb, tol, bounds) {
  let s1 = -Infinity;
  let s2 = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(k[i]) < 1e-12) {
      if (c[i] < -tol) return null; // the line runs parallel to the plane on the wrong side
    } else if (k[i] > 0) {
      s1 = Math.max(s1, (-tol - c[i]) / k[i]);
    } else {
      s2 = Math.min(s2, (-tol - c[i]) / k[i]);
    }
  }
  if (s1 > s2) return null;
  // a one-sided unbounded range is cut at the axial range of the wedge (it cannot be unbounded on both sides)
  if (!Number.isFinite(s1)) s1 = Math.min(bounds[0], s2);
  if (!Number.isFinite(s2)) s2 = Math.max(bounds[1], s1);

  // lines t_i(s) = alpha_i + beta_i * s
  const lines = [];
  for (let i = 0; i < 3; i++) {
    if (nb[i] < 0) lines.push({ alpha: -c[i] / nb[i], beta: -k[i] / nb[i] });
  }
  const t = (s) => (lines.length === 0 ? Infinity : Math.max(0, Math.min(...lines.map((l) => l.alpha + l.beta * s))));
  if (lines.length === 0) return { s1, s2, sb: 0.5 * (s1 + s2), tAus: null, lines, t };

  const cand = [s1, s2];
  for (let p = 0; p < lines.length; p++) {
    for (let q = p + 1; q < lines.length; q++) {
      const db = lines[p].beta - lines[q].beta;
      if (Math.abs(db) < 1e-14) continue;
      const s = (lines[q].alpha - lines[p].alpha) / db;
      if (s > s1 && s < s2) cand.push(s);
    }
  }
  const tMax = Math.max(...cand.map(t));
  const best = cand.filter((s) => t(s) >= tMax - tol);
  const sb = 0.5 * (Math.min(...best) + Math.max(...best));
  return { s1, s2, sb, tAus: t(sb), lines, t };
}

/**
 * Common cross-section of the bolts of one wedge (SPEC_ETAPPE1B 16 (1.3)).
 * hits: results of locateBolt (not null) of the bolts that start in the wedge.
 * k* is the largest number of bolts whose hit ranges have a common point. For every set M of k* bolts with a common
 * range R = [max s1, min s2], m(s) = min over M of t_j(s) (concave, piecewise linear) and its maximum m* over R
 * (candidates: the ends of R and the intersections of every two lines of all t_j inside R; on a segment of equal
 * value its middle). s_w is the point of the largest m* over all sets; for equal m* (within tol) the set with the
 * smallest start of R. With one bolt s_w is the thickest point of the wedge along the bolt (15).
 * @returns {null | {sw: number, members: number[]}} members: indices into hits of the bolts of the chosen set
 */
export function commonSection(hits, tol) {
  if (hits.length === 0) return null;
  // the sets of bolts that share a point: at the left end of each hit range
  const sets = new Map();
  for (const hj of hits) {
    const p = hj.s1;
    const members = [];
    hits.forEach((hk, i) => { if (hk.s1 <= p + tol && hk.s2 >= p - tol) members.push(i); });
    sets.set(members.join(','), members);
  }
  const kStar = Math.max(...[...sets.values()].map((m) => m.length));
  let best = null;
  for (const members of sets.values()) {
    if (members.length !== kStar) continue;
    let lo = Math.max(...members.map((i) => hits[i].s1));
    let hi = Math.min(...members.map((i) => hits[i].s2));
    if (lo > hi) lo = hi = 0.5 * (lo + hi);
    const m = (s) => Math.min(...members.map((i) => hits[i].t(s)));
    const lines = members.flatMap((i) => hits[i].lines);
    const cand = [lo, hi];
    for (let p = 0; p < lines.length; p++) {
      for (let q = p + 1; q < lines.length; q++) {
        const db = lines[p].beta - lines[q].beta;
        if (Math.abs(db) < 1e-14) continue;
        const s = (lines[q].alpha - lines[p].alpha) / db;
        if (s > lo && s < hi) cand.push(s);
      }
    }
    const mMax = Math.max(...cand.map(m));
    const top = cand.filter((s) => m(s) >= mMax - tol);
    const sw = 0.5 * (Math.min(...top) + Math.max(...top));
    // larger m* wins; equal within tol: the smaller start of R
    if (best === null || mMax > best.mMax + tol || (mMax >= best.mMax - tol && lo < best.lo)) best = { mMax, lo, sw, members };
  }
  return { sw: best.sw, members: best.members };
}

/**
 * Bolts of one wedge (SPEC 1b 8.2, 8.3; position along the axis SPEC_ETAPPE1B 16 (1.3): one cross-section s_w for all bolts).
 * s is the movement direction (null if stable), Td the bolt capacity factor (1 or 1/gamma_M).
 * Returns { results, force }.
 */
function boltEffects(w, N, ctx, s, capacityFactor) {
  const { frame } = ctx;
  const { h, v, u } = frame;
  const a = w.apexGlobal;
  const D = ctx.diameter;

  let force = ZERO;
  const results = [];
  const tol = 1e-9 * D;
  // per bolt: SPEC_ETAPPE1B 8.2 (1.1) condition 1 (the collar lies on the excavation face of the wedge, i.e. an edge of
  // the section at the collar is visible from the apex, SPEC.md 8.1) and the hit range along the axis (15, 16)
  const prepared = ctx.bolts.map((bolt) => {
    const xs = add3(scale3(h, bolt.collarSnapped[0]), scale3(v, bolt.collarSnapped[1]));
    const b = add3(scale3(h, bolt.d[0]), scale3(v, bolt.d[1]));
    const rel = sub3(xs, a);
    const onFace = bolt.edges.some((k) => w.internal.vis[k]);
    const hit = onFace
      ? locateBolt([0, 1, 2].map((i) => dot3(N[i], rel)), [0, 1, 2].map((i) => dot3(N[i], u)), [0, 1, 2].map((i) => dot3(N[i], b)), tol, w.axialRange)
      : null;
    return { bolt, b, hit };
  });
  // SPEC_ETAPPE1B 16 (1.3): the common cross-section s_w of the wedge
  const hitIdx = prepared.map((p, i) => (p.hit ? i : -1)).filter((i) => i >= 0);
  const section = commonSection(hitIdx.map((i) => prepared[i].hit), tol);
  const sw = section ? section.sw : null;

  for (const { bolt, b, hit } of prepared) {
    const entry = {
      id: bolt.id, effective: false, collarSnapped: bolt.collarSnapped, axialPosition: null,
      lengthInWedge: null, eta: 0, force: 0,
    };
    // the bolt starts in the wedge if s_w lies in its hit range; then t_aus = t_j(s_w)
    if (hit && sw !== null && sw >= hit.s1 - tol && sw <= hit.s2 + tol) {
      const tAus = hit.t(sw);
      entry.axialPosition = sw;
      entry.lengthInWedge = Number.isFinite(tAus) ? tAus : null;
      entry.effective = Number.isFinite(tAus) && bolt.length > tAus;
    }
    if (entry.effective) {
      let eta = 1;
      if (ctx.boltEfficiency === 'cosine') eta = s ? Math.max(0, -dot3(b, s)) : 0;
      else if (!s) eta = 0;
      entry.eta = eta;
      const B = scale3(b, bolt.capacity * capacityFactor * eta);
      entry.force = norm3(B);
      force = add3(force, B);
    }
    results.push(entry);
  }
  return { results, force };
}

/** SPEC 1b 9.2: check E_d <= R_d / gamma_R + dR_d for the cases falling, unsupported, supported. */
function siaCheck({ falling, P, s, s0, nA, Ds, Rohne, Rmit, gammaR }) {
  const cases = [{ name: 'falling', Ed: nA, Rd: 0, dRd: -dot3(P, s0) }];
  if (!falling) {
    cases.push({ name: 'unsupported', Ed: Ds, Rd: Rohne, dRd: 0 });
    cases.push({ name: 'supported', Ed: Ds, Rd: Rmit, dRd: -dot3(P, s) });
  }
  let best = null;
  for (const c of cases) {
    const denom = c.Rd / gammaR + c.dRd;
    c.mu = denom > 0 ? c.Ed / denom : Infinity;
    if (best === null || c.mu < best.mu) best = c;
  }
  return {
    governing: best.name,
    Ed: best.Ed,
    Rd: best.Rd,
    dRd: best.dRd,
    utilisation: Number.isFinite(best.mu) ? best.mu : null,
    ok: best.mu <= 1,
    // SPEC_ETAPPE2A 8.3: all checked cases (falling, unsupported, supported); utilisation null for mu = infinity
    cases: cases.map((c) => ({ name: c.name, Ed: c.Ed, Rd: c.Rd, dRd: c.dRd, utilisation: Number.isFinite(c.mu) ? c.mu : null })),
  };
}

/**
 * Smallest p >= 0 with max over the cases of g(p) >= 0 (SPEC_ETAPPE2C 2.3). Every case is piecewise linear in p:
 * g_case(p) = a + b * p, with the kinks of the case at the given points (the linear pieces between them are given by
 * g(p) itself). cases: [{ g: (p) => number, kinks: number[] }]. Returns null when no p satisfies it.
 */
export function smallestPressure(cases) {
  const kinks = [...new Set([0, ...cases.flatMap((c) => c.kinks).filter((p) => p > 0 && Number.isFinite(p))])].sort((a, b) => a - b);
  for (let k = 0; k < kinks.length; k++) {
    const pa = kinks[k];
    const pb = k + 1 < kinks.length ? kinks[k + 1] : Infinity;
    let best = null;
    for (const c of cases) {
      const ga = c.g(pa);
      let p = null;
      if (ga >= 0) p = pa;
      else {
        // linear on [pa, pb]: the slope from a second point inside the piece (exact: g is linear there)
        const q = Number.isFinite(pb) ? pa + 0.5 * (pb - pa) : pa + Math.max(1, Math.abs(pa));
        const slope = (c.g(q) - ga) / (q - pa);
        if (slope > 0) {
          const root = pa - ga / slope;
          if (root <= pb) p = root;
        }
      }
      if (p !== null && (best === null || p < best)) best = p;
    }
    if (best !== null) return best;
  }
  return null;
}

/**
 * Required support pressure of a wedge in mode sia (SPEC_ETAPPE2C 2.2 to 2.4): the smallest passive design pressure p >= 0 on the
 * excavation face with which one of the cases of SPEC_ETAPPE1B 9.2 is satisfied (R_d/gamma_R + dR_d >= E_d). An input pressure is
 * replaced by p (an active one is not part of A here). Movement mode and direction do not depend on p.
 * Returns { p, reason }: reason null, 'stable' (no movement, p null) or 'unreachable' (no p satisfies it, p null).
 */
function requiredPressure(w, N, ctx, forces) {
  const { frame, joints, factors: f } = ctx;
  const { h, v } = frame;
  const { W, U, E, G } = forces;
  const A = add3(add3(W, U), E);
  const { mode, contact, s, s0, nA } = movementMode(A, N, G);
  if (mode === 'stable') return { p: null, reason: 'stable' };
  // force of the bolts with the movement direction of this A (SPEC_ETAPPE1B 16)
  const B = boltEffects(w, N, ctx, s, 1 / f.bolt).force;
  // X1: force of the pressure 1 kPa on the excavation face
  let X1 = ZERO;
  for (const part of w.internal.parts) X1 = add3(X1, scale3(add3(scale3(h, part.mf[0]), scale3(v, part.mf[1])), part.area));
  const falling = mode === 'falling' || mode === 'lifting';

  // case "falling": g(p) = -(B + p X1) . s0 - |A|
  const cases = [{ g: (p) => -dot3(add3(B, scale3(X1, p)), s0) - nA, kinks: [] }];
  if (!falling) {
    const nAc = normalForces(A, N, contact);
    const nBc = normalForces(B, N, contact);
    const nXc = normalForces(X1, N, contact);
    let cohesion = 0;
    let Rohne = 0;
    const tphi = contact.map((i) => Math.tan(joints[i].friction * DEG) / f.phi);
    contact.forEach((i, k) => {
      const c = (joints[i].cohesion / f.c) * w.jointAreas[i];
      cohesion += c;
      Rohne += c + Math.max(0, nAc[i]) * tphi[k];
    });
    const Ds = dot3(A, s);
    // case "unsupported": independent of p
    cases.push({ g: () => Rohne / f.R - Ds, kinks: [] });
    // case "supported": kinks where a normal force changes sign
    cases.push({
      g: (p) => {
        let R = cohesion;
        contact.forEach((i, k) => { R += Math.max(0, nAc[i] + nBc[i] + p * nXc[i]) * tphi[k]; });
        return R / f.R - dot3(add3(B, scale3(X1, p)), s) - Ds;
      },
      kinks: contact.map((i) => (nXc[i] !== 0 ? -(nAc[i] + nBc[i]) / nXc[i] : NaN)),
    });
  }
  const p = smallestPressure(cases);
  return p === null ? { p: null, reason: 'unreachable' } : { p, reason: null };
}

/**
 * Statics of one wedge.
 * w: wedge from computeWedge (with internal parts), N: inward normals,
 * ctx: { frame, joints, unitWeight, seismic, pressure }.
 */
export function computeStatics(w, N, ctx) {
  const { frame, joints } = ctx;
  const { h, v } = frame;
  const G = ctx.unitWeight * w.volume;
  const sia = ctx.mode === 'sia';
  const f = ctx.factors;

  // forces (characteristic values, or design values in mode sia, SPEC 1b 9.1)
  const W = [0, 0, -(sia ? f.G * G : G)];
  let U = ZERO;
  for (let i = 0; i < 3; i++) U = add3(U, scale3(N[i], (sia ? f.water : 1) * joints[i].waterPressure * w.jointAreas[i]));
  let E = ZERO;
  if (ctx.seismic && ctx.seismic.k > 0) E = scale3(axisVector(ctx.seismic.trend, ctx.seismic.plunge), ctx.seismic.k * G);
  let X = ZERO;
  if (ctx.pressure && ctx.pressure.p > 0) {
    for (const part of w.internal.parts) {
      const m3 = add3(scale3(h, part.mf[0]), scale3(v, part.mf[1]));
      X = add3(X, scale3(m3, ctx.pressure.p * part.area));
    }
  }
  const xActive = ctx.pressure && ctx.pressure.mode === 'active';
  let A = add3(add3(W, U), E);
  if (xActive) A = add3(A, X);
  let P = xActive ? ZERO : X;

  const mv = movementMode(A, N, G);
  const { mode, contact, s, s0, nA } = mv;
  const bolts = boltEffects(w, N, ctx, s, sia ? 1 / f.bolt : 1);
  P = add3(P, bolts.force);

  const out = {
    mode,
    contactPlanes: contact.map((i) => i + 1),
    direction: s,
    active: A,
    passive: P,
    normalForcesActive: [0, 0, 0],
    normalForcesSupported: [0, 0, 0],
    FS: null, FSfalling: null, FSunsupported: null, FSsupported: null,
    sia: null,
    bolts: bolts.results,
  };
  out.passive = P;
  if (sia) out.requiredPressure = requiredPressure(w, N, ctx, { W, U, E, G }); // SPEC_ETAPPE2C 2
  if (mode === 'stable') return out;

  const nA2 = normalForces(A, N, contact);
  const nP = normalForces(P, N, contact);
  out.normalForcesActive = nA2;
  out.normalForcesSupported = nA2.map((x, i) => x + nP[i]);

  let Rohne = 0;
  let Rmit = 0;
  for (const i of contact) {
    const tphi = Math.tan(joints[i].friction * DEG) / (sia ? f.phi : 1);
    const c = (joints[i].cohesion / (sia ? f.c : 1)) * w.jointAreas[i];
    Rohne += c + Math.max(0, nA2[i]) * tphi;
    Rmit += c + Math.max(0, nA2[i] + nP[i]) * tphi;
  }
  const falling = mode === 'falling' || mode === 'lifting';
  const Ds = dot3(A, s);
  if (sia) {
    out.sia = siaCheck({ falling, P, s, s0, nA, Ds, Rohne, Rmit, gammaR: f.R });
    return out;
  }
  const Ffall = -dot3(P, s0) / nA;
  const Fohne = falling ? 0 : Rohne / Ds;
  const Fmit = falling ? Ffall : (Rmit - dot3(P, s)) / Ds;
  out.FSfalling = Ffall;
  out.FSunsupported = Fohne;
  out.FSsupported = Fmit;
  out.FS = Math.max(Ffall, Fohne, Fmit);
  return out;
}
