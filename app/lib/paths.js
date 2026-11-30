// Input areas and the places of errors (SPEC_ETAPPE2A 5.1, 5.4). No DOM access.
//
// An error of the core has a `path` such as "joints[0].dip", "section[2]", "supports.bolts[1].id" or "axis.trend".
// The path decides the area of the input (which opens when it holds an error) and the field or table row that is marked.

/** The input areas in the order of SPEC_ETAPPE2A 5.1. */
export const SECTIONS = ['project', 'axis', 'section', 'joints', 'rock', 'seismic', 'pressure', 'bolts', 'analysis', 'partialFactors'];

/** Input area of an error path, or null when the path belongs to none (e.g. "" for a model that is not an object). */
export function sectionForPath(path) {
  if (typeof path !== 'string' || path === '') return null;
  const head = path.split(/[.[]/, 1)[0];
  switch (head) {
    case 'meta': return 'project';
    case 'axis': return 'axis';
    case 'section': return 'section';
    case 'joints': return 'joints';
    case 'rock': return 'rock';
    case 'seismic': return 'seismic';
    case 'analysis': return 'analysis';
    case 'partialFactors': return 'partialFactors';
    case 'supports': return /^supports\.pressure/.test(path) ? 'pressure' : 'bolts';
    default: return null;
  }
}

/**
 * Candidates for the element that shows an error, from the exact path to the enclosing ones:
 * "supports.bolts[0].id" -> ["supports.bolts[0].id", "supports.bolts[0]", "supports.bolts", "supports"].
 */
export function pathCandidates(path) {
  if (typeof path !== 'string' || path === '') return [];
  const out = [path];
  let p = path;
  for (;;) {
    const next = p.replace(/(?:\[\d+\]|\.[^.[]+)$/, '');
    if (next === p || next === '') break;
    out.push(next);
    p = next;
  }
  return out;
}

/** Number of errors per input area: { project: 0, axis: 2, ... }. */
export function countBySection(errors) {
  const counts = Object.fromEntries(SECTIONS.map((id) => [id, 0]));
  for (const e of errors) {
    const id = sectionForPath(e.path);
    if (id) counts[id] += 1;
  }
  return counts;
}
