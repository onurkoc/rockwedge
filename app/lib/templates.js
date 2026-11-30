// Templates for the cross-section (SPEC_ETAPPE2A 5.2, test U6). No DOM access.
// A template only creates the corners; afterwards only the table counts. The dimensions are not saved.

/** Templates with their dimensions: key, default value and the rule ('positive': > 0, 'nonNegative': >= 0, 'any': a finite number). */
export const TEMPLATES = {
  circle: { dims: [{ key: 'r', default: 5, rule: 'positive' }, { key: 'xm', default: 0, rule: 'any' }, { key: 'ym', default: 0, rule: 'any' }] },
  horseshoe: { dims: [{ key: 'b', default: 10, rule: 'positive' }, { key: 'h', default: 4, rule: 'nonNegative' }] },
  rectangle: { dims: [{ key: 'b', default: 8, rule: 'positive' }, { key: 'h', default: 6, rule: 'positive' }] },
};

export const TEMPLATE_KINDS = Object.keys(TEMPLATES);

const RULES = {
  positive: (v) => v > 0,
  nonNegative: (v) => v >= 0,
  any: () => true,
};

/** Default dimensions of a template: { r: 5, xm: 0, ym: 0 } etc. */
export function templateDefaults(kind) {
  return Object.fromEntries(TEMPLATES[kind].dims.map((d) => [d.key, d.default]));
}

/** Check the dimensions: { ok, invalid: [keys] }. A dimension is invalid when it is not a finite number or breaks its rule. */
export function checkTemplateDims(kind, dims) {
  const spec = TEMPLATES[kind];
  if (!spec) return { ok: false, invalid: [] };
  const invalid = spec.dims
    .filter((d) => {
      const v = dims ? dims[d.key] : undefined;
      return typeof v !== 'number' || !Number.isFinite(v) || !RULES[d.rule](v);
    })
    .map((d) => d.key);
  return { ok: invalid.length === 0, invalid };
}

/**
 * The corners `section` of a template, or null for unusable dimensions.
 *   circle     r, xm, ym: [[xm + r, ym, 1], [xm - r, ym, 1]]
 *   horseshoe  b, h:      [[-b/2, 0], [b/2, 0], [b/2, h, 1], [-b/2, h]]
 *   rectangle  b, h:      [[-b/2, 0], [b/2, 0], [b/2, h], [-b/2, h]]
 */
export function templateSection(kind, dims) {
  if (!checkTemplateDims(kind, dims).ok) return null;
  const clean = (x) => (x === 0 ? 0 : x); // no minus zero
  if (kind === 'circle') {
    const { r, xm, ym } = dims;
    return [[clean(xm + r), clean(ym), 1], [clean(xm - r), clean(ym), 1]];
  }
  const { b, h } = dims;
  if (kind === 'horseshoe') return [[clean(-b / 2), 0], [clean(b / 2), 0], [clean(b / 2), clean(h), 1], [clean(-b / 2), clean(h)]];
  if (kind === 'rectangle') return [[clean(-b / 2), 0], [clean(b / 2), 0], [clean(b / 2), clean(h)], [clean(-b / 2), clean(h)]];
  return null;
}
