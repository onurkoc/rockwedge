// Runs every tests/benchmarks/*.json against the core (SPEC 11.2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { analyze } from '../../core/index.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();

const REL_TOL = 1e-3;
const ABS_TOL_ZERO = 1e-6;

function checkRel(actual, expected, label) {
  if (expected === 0) {
    assert.ok(Math.abs(actual) <= ABS_TOL_ZERO, `${label}: expected 0, got ${actual}`);
  } else {
    const rel = Math.abs(actual - expected) / Math.abs(expected);
    assert.ok(rel <= REL_TOL, `${label}: expected ${expected}, got ${actual} (relative deviation ${(rel * 100).toFixed(4)} %)`);
  }
}

// Soll 0: absolute 1e-6; Soll null: Ist null; sonst relativ 0,1 % (SPEC 1b 12.1).
function checkValue(actual, expected, label) {
  if (expected === null) {
    assert.equal(actual, null, `${label}: expected null, got ${actual}`);
    return;
  }
  assert.ok(actual !== null && actual !== undefined, `${label}: expected ${expected}, got ${actual}`);
  checkRel(actual, expected, label);
}

// Required support pressure (SPEC_ETAPPE2C 2.6, U18): relative 1e-6 (absolute 1e-6 at 0); the Sollwerte in the files are rounded to six
// decimals, which is an absolute error of up to 5e-7: it is added so that a correct value is not rejected by the rounding of the file.
function checkPressure(actual, expected, label) {
  assert.ok(actual !== null && actual !== undefined, `${label}: expected ${expected}, got ${actual}`);
  const tol = expected === 0 ? 1e-6 : 1e-6 * Math.abs(expected) + 5e-7;
  assert.ok(Math.abs(actual - expected) <= tol, `${label}: expected ${expected}, got ${actual}`);
}

const f6 = (x) => (typeof x === 'number' ? x.toFixed(6) : String(x));

for (const file of files) {
  const model = JSON.parse(readFileSync(path.join(dir, file), 'utf8'));
  const expected = model.expected;
  if (!expected) continue;
  const result = analyze(model);

  test(`${file}: model is valid`, () => {
    assert.equal(result.valid, true, JSON.stringify(result.errors));
  });

  test(`${file}: warnings`, () => {
    const got = new Set(result.warnings.map((w) => w.code));
    const exp = new Set(expected.warnings ?? []);
    assert.deepEqual([...got].sort(), [...exp].sort());
  });

  for (const w of expected.wedges ?? []) {
    test(`${file}: pyramid ${w.code}`, () => {
      const p = result.pyramids.find((q) => q.code === w.code);
      assert.ok(p, `pyramid ${w.code} missing`);
      assert.equal(p.status, w.status, `status of ${w.code}`);
      if (w.status !== 'wedge') return;
      assert.equal(p.zone, w.zone, `zone of ${w.code}`);
      assert.equal(p.belowMinimum, w.belowMinimum, `belowMinimum of ${w.code}`);
      if (w.belowMinimum) return;
      const D = result.section.diameter;
      for (const key of ['volume', 'weight', 'excavationArea', 'excavationPerimeter', 'apexDistance']) {
        checkRel(p[key], w[key], `${w.code} ${key}`);
      }
      for (let i = 0; i < 3; i++) checkRel(p.jointAreas[i], w.jointAreas[i], `${w.code} jointAreas[${i}]`);
      for (let i = 0; i < 2; i++) {
        assert.ok(Math.abs(p.apexLocal[i] - w.apexLocal[i]) <= 1e-3 * D,
          `${w.code} apexLocal[${i}]: expected ${w.apexLocal[i]}, got ${p.apexLocal[i]}`);
      }
    });
  }

  // Statik (SPEC 1b 12.1): Keile ohne belowMinimum
  for (const e of expected.statics ?? []) {
    test(`${file}: statics ${e.code}`, () => {
      const p = result.pyramids.find((q) => q.code === e.code);
      assert.ok(p, `pyramid ${e.code} missing`);
      assert.equal(p.status, 'wedge', `status of ${e.code}`);
      if (p.belowMinimum) return;
      const st = p.statics;
      assert.ok(st, `statics of ${e.code} missing`);
      assert.equal(st.mode, e.mode, `mode of ${e.code}`);
      assert.deepEqual(st.contactPlanes, e.planes, `contact planes of ${e.code}`);
      for (const key of ['FS', 'FSfalling', 'FSunsupported', 'FSsupported']) {
        if (key in e) checkValue(st[key], e[key], `${e.code} ${key}`);
      }
      if (e.sia === null) assert.equal(st.sia, null, `${e.code} sia`);
      else if (e.sia) {
        assert.ok(st.sia, `${e.code} sia missing`);
        assert.equal(st.sia.governing, e.sia.governing, `${e.code} governing`);
        assert.equal(st.sia.ok, e.sia.ok, `${e.code} ok`);
        checkValue(st.sia.utilisation, e.sia.utilisation, `${e.code} utilisation`);
      }
      if (e.requiredPressure) {
        const rp = st.requiredPressure;
        assert.ok(rp, `${e.code} requiredPressure missing`);
        assert.equal(rp.reason, e.requiredPressure.reason, `${e.code} requiredPressure reason`);
        if (e.requiredPressure.p === null) assert.equal(rp.p, null, `${e.code} requiredPressure p`);
        else checkPressure(rp.p, e.requiredPressure.p, `${e.code} requiredPressure p`);
      }
      if (e.bolts) {
        assert.equal(st.bolts.length, e.bolts.length, `${e.code} number of bolts`);
        e.bolts.forEach((b, i) => {
          const got = st.bolts[i];
          assert.equal(got.id, b.id, `${e.code} bolt id`);
          assert.equal(got.effective, b.effective, `${e.code} ${b.id} effective`);
          checkValue(got.eta, b.eta, `${e.code} ${b.id} eta`);
          checkValue(got.force, b.force, `${e.code} ${b.id} force`);
        });
      }
    });
  }

  const lit = expected.literature;
  if (lit && lit.FS) {
    // G1, S1, L1: Literaturwerte des Sicherheitsfaktors, absolute Toleranz aus der Datei
    test(`${file}: literature FS`, (t) => {
      for (const code of Object.keys(lit.FS)) {
        const p = result.pyramids.find((q) => q.code === code);
        assert.equal(p.status, 'wedge');
        for (const key of Object.keys(lit.FS[code])) {
          const got = p.statics[key];
          t.diagnostic(`${code} ${key}: ${got.toFixed(4)} vs ${lit.FS[code][key]} (tolerance ${lit.toleranceFS})`);
          assert.ok(Math.abs(got - lit.FS[code][key]) <= lit.toleranceFS, `${code} ${key}: ${got} vs ${lit.FS[code][key]}`);
        }
      }
    });
  }
  if (lit && lit.volume) {
    // G1, G2: volume and joint areas of the named wedge, tolerance from the file (relative)
    test(`${file}: literature volume and joint areas`, () => {
      for (const code of Object.keys(lit.volume)) {
        const p = result.pyramids.find((q) => q.code === code);
        assert.equal(p.status, 'wedge');
        const tol = lit.tolerance;
        assert.ok(Math.abs(p.volume - lit.volume[code]) / lit.volume[code] <= tol, `${code} volume ${p.volume} vs ${lit.volume[code]}`);
        const ja = lit.jointAreas[code];
        for (let i = 0; i < 3; i++) {
          assert.ok(Math.abs(p.jointAreas[i] - ja[i]) / ja[i] <= tol, `${code} jointAreas[${i}] ${p.jointAreas[i]} vs ${ja[i]}`);
        }
      }
    });
  }
  if (lit && lit.weights) {
    // L1: weight / g in t against the book values
    test(`${file}: literature weights (${lit.unit})`, (t) => {
      for (const code of Object.keys(lit.weights)) {
        const p = result.pyramids.find((q) => q.code === code);
        assert.equal(p.status, 'wedge');
        const tons = p.weight / lit.g;
        const dev = Math.abs(tons - lit.weights[code]) / lit.weights[code];
        t.diagnostic(`${code}: ${tons.toFixed(3)} t vs ${lit.weights[code]} t (${(dev * 100).toFixed(2)} %)`);
        assert.ok(dev <= lit.tolerance, `${code} weight ${tons} t vs ${lit.weights[code]} t`);
      }
    });
  }

  if ('comparisonProgram' in expected) {
    const pending = expected.comparisonProgram === null;
    test(`${file}: comparison program`, { todo: pending ? 'comparison program values pending' : false }, (t) => {
      for (const p of result.pyramids) {
        if (p.status !== 'wedge') {
          t.diagnostic(`${p.code} ${p.status}`);
        } else {
          t.diagnostic(`${p.code} wedge ${p.zone} V=${f6(p.volume)} G=${f6(p.weight)} A=[${p.jointAreas.map(f6).join(', ')}] apexDistance=${f6(p.apexDistance)} ${p.statics.mode} FS=${p.statics.FS === null ? p.statics.sia?.utilisation ?? '-' : f6(p.statics.FS)}${p.belowMinimum ? ' (< min)' : ''}`);
        }
      }
    });
  }

  // Comparison program values checked on its own outline (SPEC 12.2)
  const cp = expected.comparisonProgram;
  if (cp) {
    test(`${file}: comparison program on its outline`, (t) => {
      const m = structuredClone(model);
      delete m.expected;
      for (const key of Object.keys(cp.input ?? {})) m[key] = structuredClone(cp.input[key]);
      const r = analyze(m);
      assert.equal(r.valid, true, JSON.stringify(r.errors));
      const wedges = r.pyramids.filter((p) => p.status === 'wedge');
      assert.equal(wedges.length, cp.wedges.length, `number of wedges: ${wedges.map((p) => p.code).join(', ')}`);
      const EPS = 1e-9;
      for (const e of cp.wedges) {
        const p = r.pyramids.find((q) => q.code === e.code);
        assert.ok(p, `pyramid ${e.code} missing`);
        assert.equal(p.status, 'wedge', `status of ${e.code} (${e.name})`);
        const st = p.statics;
        t.diagnostic(`${e.code} ${e.name}: V ${p.volume.toFixed(6)} vs ${e.volume}, G ${p.weight.toFixed(3)} vs ${e.weight} kN, FS ${st.FS === null ? st.mode : st.FS.toFixed(6)} vs ${e.FS}`);
        assert.ok(Math.abs(p.volume - e.volume) <= 0.0005 + EPS, `${e.code} volume ${p.volume} vs ${e.volume}`);
        assert.ok(Math.abs(p.weight - e.weight) <= 0.5 + EPS, `${e.code} weight ${p.weight} vs ${e.weight}`);
        if (e.FS === 'stable') {
          assert.equal(st.mode, 'stable', `${e.code} mode`);
        } else {
          assert.ok(st.FS !== null && Math.abs(st.FS - e.FS) <= 0.0005 + EPS, `${e.code} FS ${st.FS} vs ${e.FS}`);
        }
      }
    });
  }
}
