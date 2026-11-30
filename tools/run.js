#!/usr/bin/env node
// Command line: node tools/run.js <model.json> [--json] [--svg <file.svg>]   (SPEC 10)
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { analyze } from '../core/index.js';
import { checkModel } from '../core/model.js';

const ZONE_LABEL = {
  roof: 'Firste', upperRight: 'rechts oben', right: 'Ulme rechts', lowerRight: 'rechts unten',
  floor: 'Sohle', upperLeft: 'links oben', left: 'Ulme links', lowerLeft: 'links unten',
};

const f = (x, d = 4) => (Number.isFinite(x) ? x.toFixed(d) : String(x));
const pad = (s, n) => String(s).padStart(n);
const padR = (s, n) => String(s).padEnd(n);
const jointText = (j, i) => `${j.id ?? `J${i + 1}`} ${f(j.dip, 0)}/${String(Math.round(j.dipDirection)).padStart(3, '0')}`;

const jointId = (model, i) => model?.joints?.[i]?.id ?? `J${i + 1}`;

/** Movement mode in German (SPEC 1b 11). */
export function modeLabel(model, st) {
  switch (st.mode) {
    case 'falling': return 'fällt';
    case 'lifting': return 'hebt ab';
    case 'plane': return `gleitet auf ${jointId(model, st.contactPlanes[0] - 1)}`;
    case 'twoPlanes': return `gleitet auf ${st.contactPlanes.map((n) => jointId(model, n - 1)).join('/')}`;
    default: return 'stabil';
  }
}

/** Safety factor (mode characteristic) or utilisation mu (mode sia) as text. */
export function safetyLabel(st) {
  if (st.sia) return `μ ${st.sia.utilisation === null ? '∞' : f(st.sia.utilisation, 3)} ${st.sia.ok ? 'erfüllt' : 'nicht erfüllt'}`;
  if (st.FS === null) return '–';
  return `FS ${f(st.FS, 3)}`;
}

// ---------------------------------------------------------------- table

export function formatTable(model, result) {
  const lines = [];
  const name = model?.meta?.name || '(ohne Name)';
  lines.push(`Modell: ${name}`);
  lines.push(`Achse: Trend ${f(model.axis.trend, 1)}°, Plunge ${f(model.axis.plunge, 1)}°`);
  lines.push(`Trennflächen (Fallen/Fallrichtung): ${model.joints.map(jointText).join('   ')}`);
  lines.push(`Rechenmodus: ${model?.analysis?.mode ?? 'characteristic'}`);
  lines.push(`Querschnitt: ${result.section.polygon.length} Ecken (nach Zerlegung), Fläche ${f(result.section.area)} m², D ${f(result.section.diameter)} m`);
  lines.push('');

  const head = `${padR('Code', 5)}${padR('Status', 10)}${padR('Lage', 13)}${pad('θ [°]', 8)}${pad('V [m³]', 12)}${pad('G [kN]', 12)}`
    + `${pad('A1 [m²]', 11)}${pad('A2 [m²]', 11)}${pad('A3 [m²]', 11)}${pad('Ausbr. [m²]', 12)}${pad('d_a [m]', 10)}${pad('L [m]', 10)}  ${padR('Bewegung', 20)}${'FS / μ'}`;
  const row = (p) => {
    if (p.status !== 'wedge') return `${padR(p.code, 5)}${padR(p.status, 10)}`;
    return `${padR(p.code, 5)}${padR('wedge', 10)}${padR(ZONE_LABEL[p.zone], 13)}${pad(f(p.theta, 1), 8)}${pad(f(p.volume), 12)}${pad(f(p.weight, 2), 12)}`
      + `${pad(f(p.jointAreas[0]), 11)}${pad(f(p.jointAreas[1]), 11)}${pad(f(p.jointAreas[2]), 11)}${pad(f(p.excavationArea), 12)}${pad(f(p.apexDistance), 10)}${pad(f(p.axialLength), 10)}  ${padR(modeLabel(model, p.statics), 20)}${safetyLabel(p.statics)}`;
  };
  lines.push(head);
  lines.push('-'.repeat(head.length));
  for (const p of result.pyramids) if (!(p.status === 'wedge' && p.belowMinimum)) lines.push(row(p));
  const small = result.pyramids.filter((p) => p.status === 'wedge' && p.belowMinimum);
  if (small.length > 0) {
    lines.push('');
    lines.push(`Unter Mindestgrösse (${f(model.analysis?.minVolume ?? 0.001, 4)} m³), nicht gezeichnet:`);
    for (const p of small) lines.push(`${row(p)}   < min`);
  }
  // bolts per wedge
  const boltLines = [];
  for (const p of result.pyramids) {
    if (p.status !== 'wedge') continue;
    for (const b of p.statics.bolts) {
      if (!b.effective) continue;
      boltLines.push(`  ${p.code}: Anker ${b.id} wirksam, η ${f(b.eta, 4)}, Kraft ${f(b.force, 2)} kN, Länge im Keil ${f(b.lengthInWedge, 3)} m`);
    }
  }
  if (boltLines.length > 0) {
    lines.push('');
    lines.push('Wirksame Anker:');
    lines.push(...boltLines);
  }
  lines.push('');
  const s = result.summary;
  lines.push(`Keile: ${s.wedges} (davon unter Mindestgrösse: ${s.belowMinimum}), kein Keil: ${s.none}, unbegrenzt: ${s.unbounded}`);
  if (result.warnings.length > 0) {
    lines.push('');
    lines.push('Warnungen:');
    for (const w of result.warnings) lines.push(`  ${w.code}${w.pyramid ? ` [${w.pyramid}]` : ''}${w.joint ? ` [${w.joint}]` : ''}: ${w.message}`);
  }
  if (result.notes && result.notes.length > 0) {
    lines.push('');
    lines.push('Hinweise:');
    for (const n of result.notes) lines.push(`  ${n}`);
  }
  return lines.join('\n');
}

export function formatErrors(result) {
  return ['Ungültiges Modell:', ...result.errors.map((e) => `  ${e.code}${e.path ? ` (${e.path})` : ''}: ${e.message}`)].join('\n');
}

// ---------------------------------------------------------------- SVG

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const num = (x) => (Math.round(x * 1000) / 1000).toString();
const COLORS = ['#c0392b', '#2471a3', '#1e8449', '#b9770e', '#7d3c98', '#17808f', '#7b7d7d', '#a04000'];

function niceLength(target) {
  const e = Math.floor(Math.log10(target));
  let best = null;
  for (const k of [e - 1, e, e + 1]) {
    for (const m of [1, 2, 5]) {
      const v = m * 10 ** k;
      if (best === null || Math.abs(Math.log(v / target)) < Math.abs(Math.log(best / target))) best = v;
    }
  }
  return best;
}

export function renderSvg(model, result) {
  const W = 900;
  const headerH = 96;
  const plotH = 540;
  const marginPx = 30;
  const poly = result.section.polygon;
  const D = result.section.diameter;
  const drawn = result.pyramids.filter((p) => p.status === 'wedge' && !p.belowMinimum);

  // world extent: section, traces, apexes
  const checked = checkModel(model);
  const bolts = checked.data ? checked.data.bolts : [];
  const pts = [...poly];
  for (const p of drawn) { for (const t of p.trace) pts.push(t); pts.push(p.apexLocal); }
  for (const b of bolts) pts.push(b.collarSnapped, [b.collarSnapped[0] + b.d[0] * b.length, b.collarSnapped[1] + b.d[1] * b.length]);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of pts) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }
  const pad10 = 0.1 * D;
  minX -= pad10; maxX += pad10; minY -= pad10; maxY += pad10;
  const availW = W - 2 * marginPx;
  const availH = plotH - 2 * marginPx;
  const k = Math.min(availW / (maxX - minX), availH / (maxY - minY));
  const ox = marginPx + (availW - k * (maxX - minX)) / 2;
  const oy = headerH + marginPx + (availH - k * (maxY - minY)) / 2;
  const sx = (X) => ox + k * (X - minX);
  const sy = (Y) => oy + k * (maxY - Y);
  const path = (ps) => `M${ps.map((p) => `${num(sx(p[0]))},${num(sy(p[1]))}`).join(' L')} Z`;

  const footer = [];
  const ub = result.pyramids.filter((p) => p.status === 'unbounded').map((p) => p.code);
  const none = result.pyramids.filter((p) => p.status === 'none').map((p) => p.code);
  footer.push(`unbounded: ${ub.length ? ub.join(' ') : '–'}`);
  footer.push(`kein Keil (none): ${none.length ? none.join(' ') : '–'}`);
  const small = result.pyramids.filter((p) => p.status === 'wedge' && p.belowMinimum);
  footer.push(`unter Mindestgrösse: ${small.length ? small.map((p) => `${p.code} V=${f(p.volume, 6)} m³`).join(', ') : '–'}`);
  for (const n of result.notes ?? []) footer.push(`Hinweis ${n}`);
  for (const w of result.warnings) footer.push(`Warnung ${w.code}${w.pyramid ? ` [${w.pyramid}]` : ''}${w.joint ? ` [${w.joint}]` : ''}`);
  const H = headerH + plotH + 14 + footer.length * 17 + 12;

  const out = [];
  out.push('<?xml version="1.0" encoding="UTF-8"?>');
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Helvetica, Arial, sans-serif">`);
  out.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>`);

  // header
  const fullName = model?.meta?.name || '(ohne Name)';
  const name = fullName.length > 90 ? `${fullName.slice(0, 89)}…` : fullName;
  out.push(`<text x="20" y="26" font-size="15" font-weight="bold" fill="#222">${esc(`RockWedge – ${name}`)}</text>`);
  out.push(`<text x="20" y="48" font-size="12" fill="#333">${esc(`Blick in Richtung Trend/Plunge ${f(model.axis.trend, 0)}°/${f(model.axis.plunge, 0)}°`)}</text>`);
  out.push(`<text x="20" y="66" font-size="12" fill="#333">${esc(`Trennflächen (Fallen/Fallrichtung): ${model.joints.map(jointText).join('   ')}`)}</text>`);
  out.push(`<text x="20" y="84" font-size="12" fill="#333">${esc(`Querschnitt: Fläche ${f(result.section.area, 3)} m², D ${f(result.section.diameter, 3)} m  ·  Rechenmodus: ${model?.analysis?.mode ?? 'characteristic'}`)}</text>`);
  // right / up arrows
  const ax = W - 130, ay = headerH + 70;
  out.push(`<g stroke="#222" stroke-width="1.5" fill="#222" vector-effect="non-scaling-stroke">`);
  out.push(`<line x1="${ax}" y1="${ay}" x2="${ax + 40}" y2="${ay}" vector-effect="non-scaling-stroke"/><path d="M${ax + 46},${ay} l-9,-4 l0,8 Z" stroke="none"/>`);
  out.push(`<line x1="${ax}" y1="${ay}" x2="${ax}" y2="${ay - 40}" vector-effect="non-scaling-stroke"/><path d="M${ax},${ay - 46} l-4,9 l8,0 Z" stroke="none"/>`);
  out.push('</g>');
  out.push(`<text x="${ax + 52}" y="${ay + 4}" font-size="12" fill="#222">rechts (+X)</text>`);
  out.push(`<text x="${ax + 8}" y="${ay - 38}" font-size="12" fill="#222">oben (+Y)</text>`);

  // plot frame
  out.push(`<rect x="10" y="${headerH}" width="${W - 20}" height="${plotH}" fill="none" stroke="#bbb" stroke-width="1" vector-effect="non-scaling-stroke"/>`);

  // traces
  drawn.forEach((p, idx) => {
    const col = COLORS[idx % COLORS.length];
    out.push(`<path d="${path(p.trace)}" fill="${col}" fill-opacity="0.28" stroke="${col}" stroke-width="1.5" vector-effect="non-scaling-stroke"/>`);
  });
  // bolts: solid if effective in at least one drawn wedge, dashed otherwise
  bolts.forEach((b, bi) => {
    const effective = drawn.some((p) => p.statics.bolts[bi] && p.statics.bolts[bi].effective);
    const x1 = b.collarSnapped[0] + b.d[0] * b.length;
    const y1 = b.collarSnapped[1] + b.d[1] * b.length;
    out.push(`<line x1="${num(sx(b.collarSnapped[0]))}" y1="${num(sy(b.collarSnapped[1]))}" x2="${num(sx(x1))}" y2="${num(sy(y1))}" stroke="#333" stroke-width="2.5"${effective ? '' : ' stroke-dasharray="6 4"'} vector-effect="non-scaling-stroke"/>`);
    out.push(`<circle cx="${num(sx(x1))}" cy="${num(sy(y1))}" r="2.5" fill="#333"/>`);
    out.push(`<text x="${num(sx(x1) + 5)}" y="${num(sy(y1) + 4)}" font-size="11" fill="#333">${esc(`${b.id}${effective ? '' : ' (unwirksam)'}`)}</text>`);
  });
  // section outline
  out.push(`<path d="${path(poly)}" fill="none" stroke="#111" stroke-width="2" vector-effect="non-scaling-stroke"/>`);
  // apexes and labels
  const cx0 = result.section.centroid[0];
  drawn.forEach((p, idx) => {
    const col = COLORS[idx % COLORS.length];
    const x = sx(p.apexLocal[0]);
    const y = sy(p.apexLocal[1]);
    out.push(`<circle cx="${num(x)}" cy="${num(y)}" r="3.5" fill="${col}" stroke="#fff" stroke-width="1" vector-effect="non-scaling-stroke"/>`);
    const label = `${p.code} · ${ZONE_LABEL[p.zone]} · V=${f(p.volume, 3)} m³`;
    let right = p.apexLocal[0] >= cx0;
    const textW = Math.max(label.length * 6.8, `${modeLabel(model, p.statics)} · ${safetyLabel(p.statics)}`.length * 6); // rough width at 12 px bold
    if (right && x + 7 + textW > W - 12) right = false;
    else if (!right && x - 7 - textW < 12) right = true;
    out.push(`<text x="${num(x + (right ? 7 : -7))}" y="${num(y - 6)}" font-size="12" font-weight="bold" fill="${col}" text-anchor="${right ? 'start' : 'end'}">${esc(label)}</text>`);
    const label2 = `${modeLabel(model, p.statics)} · ${safetyLabel(p.statics)}`;
    out.push(`<text x="${num(x + (right ? 7 : -7))}" y="${num(y + 9)}" font-size="11" fill="${col}" text-anchor="${right ? 'start' : 'end'}">${esc(label2)}</text>`);
  });

  // scale bar
  const target = (W / k) / 5;
  const bar = niceLength(target);
  const bx = marginPx + 10;
  const by = headerH + plotH - 22;
  out.push(`<g stroke="#222" stroke-width="2" vector-effect="non-scaling-stroke">`);
  out.push(`<line x1="${bx}" y1="${by}" x2="${num(bx + bar * k)}" y2="${by}" vector-effect="non-scaling-stroke"/>`);
  out.push(`<line x1="${bx}" y1="${by - 5}" x2="${bx}" y2="${by + 5}" vector-effect="non-scaling-stroke"/>`);
  out.push(`<line x1="${num(bx + bar * k)}" y1="${by - 5}" x2="${num(bx + bar * k)}" y2="${by + 5}" vector-effect="non-scaling-stroke"/>`);
  out.push('</g>');
  out.push(`<text x="${num(bx + (bar * k) / 2)}" y="${by - 8}" font-size="12" fill="#222" text-anchor="middle">${esc(`${bar} m`)}</text>`);

  // footer
  footer.forEach((line, i) => {
    out.push(`<text x="20" y="${headerH + plotH + 24 + i * 17}" font-size="12" fill="#333">${esc(line)}</text>`);
  });
  out.push('</svg>');
  return out.join('\n') + '\n';
}

// ---------------------------------------------------------------- main

export function main(argv, io = { out: (s) => process.stdout.write(`${s}\n`), err: (s) => process.stderr.write(`${s}\n`) }) {
  let file = null;
  let json = false;
  let svg = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') json = true;
    else if (a === '--svg') {
      svg = argv[++i];
      if (!svg) { io.err('--svg needs a file name'); return 2; }
    } else if (a.startsWith('--')) { io.err(`unknown option ${a}`); return 2; }
    else if (file === null) file = a;
    else { io.err('only one model file allowed'); return 2; }
  }
  if (file === null) {
    io.err('usage: node tools/run.js <model.json> [--json] [--svg <file.svg>]');
    return 2;
  }
  let model;
  try {
    model = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    io.err(`cannot read model ${file}: ${e.message}`);
    return 1;
  }
  const result = analyze(model);
  if (!result.valid) {
    if (json) io.out(JSON.stringify(result, null, 2));
    else io.err(formatErrors(result));
    return 1;
  }
  if (json) io.out(JSON.stringify(result, null, 2));
  else io.out(formatTable(model, result));
  if (svg) {
    try {
      writeFileSync(svg, renderSvg(model, result), 'utf8');
    } catch (e) {
      io.err(`cannot write ${svg}: ${e.message}`);
      return 1;
    }
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
