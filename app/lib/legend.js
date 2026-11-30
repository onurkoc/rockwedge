// Legend under the drawing area (SPEC_ETAPPE2A 6.1, 6.3). No DOM access.

import { CLASS_COUNT, FS_CLASS_TEXTS, MU_CLASS_TEXTS, wedgeColorVar } from './colors.js';

/**
 * Items of the legend.
 *   colorMode 'code': the drawn wedges with their code and colour: [{ kind: 'wedge', code, colorVar }]
 *   colorMode 'fs': the scale: [{ kind: 'class', cls, text, colorVar }], by FS (mode characteristic) or by utilisation (mode sia),
 *     and, when the drawing has a stable wedge, [{ kind: 'stable', colorVar }] at the end.
 * wedges: the drawn wedges of lib/section-draw.js; sia: true in the mode sia.
 */
export function legendItems(wedges, colorMode, sia) {
  if (colorMode !== 'fs') return wedges.map((w) => ({ kind: 'wedge', code: w.code, colorVar: wedgeColorVar(w.code, w.statics, 'code') }));
  const texts = sia ? MU_CLASS_TEXTS : FS_CLASS_TEXTS;
  const items = [];
  for (let cls = 1; cls <= CLASS_COUNT; cls++) items.push({ kind: 'class', cls, text: texts[cls - 1], colorVar: `--class-${cls}` });
  if (wedges.some((w) => w.statics.mode === 'stable')) items.push({ kind: 'stable', colorVar: '--wedge-stable' });
  return items;
}
