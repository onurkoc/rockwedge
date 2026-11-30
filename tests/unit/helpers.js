import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
export const BENCH_DIR = path.join(here, '..', 'benchmarks');

export function loadBenchmark(prefix) {
  const file = readdirSync(BENCH_DIR).find((f) => f.startsWith(prefix) && f.endsWith('.json'));
  return JSON.parse(readFileSync(path.join(BENCH_DIR, file), 'utf8'));
}

export function validModel(over = {}) {
  return {
    axis: { trend: 0, plunge: 0 },
    section: [[-1.5, 0], [1.5, 0], [1.5, 3], [-1.5, 3]],
    joints: [
      { id: 'J1', dip: 45, dipDirection: 0, friction: 35 },
      { id: 'J2', dip: 45, dipDirection: 60, friction: 35 },
      { id: 'J3', dip: 45, dipDirection: 300, friction: 35 },
    ],
    rock: { unitWeight: 26 },
    ...over,
  };
}

export const codes = (r) => r.errors.map((e) => e.code);
