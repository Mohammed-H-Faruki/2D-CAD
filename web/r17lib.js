// 2DCAD — round 17 (the P3 rows of GAPS.md): the small system variables, report formatting (TIME, STATUS, DIST, ID)
// and other pure helpers. No DOM here, so node tests can import it.
import { formatLength, formatAngle, unitsOf } from './r14lib.js';

export { VAR_DEFS17, RANGES17 } from './r17vars.js';

/** A length in the drawing's units with LUPREC places kept ("100.0000"). */
export const flen = (v, doc) => formatLength(v, unitsOf(doc), true);
/** An angle in the drawing's angular units (AUPREC). */
export const fang = (r, doc) => formatAngle(r, unitsOf(doc));

/** Prompt defaults shown in the units' precision: "<2.5>" becomes "<2.5000>" in a distance prompt. */
export function precPrompt(prompt, kind, doc) {
  if (kind !== 'dist' || typeof prompt !== 'string' || !/<[-\d.]+>/.test(prompt)) return prompt;
  return prompt.replace(/<(-?\d+(?:\.\d+)?)>/g, (m, n) => `<${flen(+n, doc)}>`);
}

/** DIST lines: Distance, angles, deltas (Z is always 0 in 2D). */
export function distReport(a, b, doc) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const ang = ((Math.atan2(dy, dx) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  return [`Distance = ${flen(Math.hypot(dx, dy), doc)},  Angle in XY Plane = ${fang(ang, doc)},  Angle from XY Plane = ${fang(0, doc)}`,
    `Delta X = ${flen(dx, doc)},  Delta Y = ${flen(dy, doc)},  Delta Z = ${flen(0, doc)}`];
}
export const idReport = (p, doc) => `X = ${flen(p[0], doc)}     Y = ${flen(p[1], doc)}     Z = ${flen(0, doc)}`;

/** Days, hours, minutes, seconds and milliseconds as "0 days 00:12:35.123". */
export function span(ms) {
  ms = Math.max(0, Math.round(ms)); const d = Math.floor(ms / 86400000), r = ms % 86400000, z = (n, k = 2) => String(n).padStart(k, '0');
  return `${d} days ${z(Math.floor(r / 3600000))}:${z(Math.floor(r / 60000) % 60)}:${z(Math.floor(r / 1000) % 60)}.${z(r % 1000, 3)}`;
}
/** The TIME report: { now, created, updated, edit, timer, timerOn, nextSave } in ms. */
export function timeReport(t) {
  const when = (ms) => { const d = new Date(ms); return `${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} at ${d.toLocaleTimeString('en-GB')}`; };
  const out = [`Current time:             ${when(t.now)}`, 'Times for this drawing:', `  Created:                ${when(t.created)}`, `  Last updated:           ${when(t.updated)}`,
    `  Total editing time:     ${span(t.edit)}`, `  Elapsed timer (${t.timerOn ? 'on' : 'off'}):    ${span(t.timer)}`];
  out.push(t.nextSave == null ? '  Next automatic save in: <no modifications yet>' : `  Next automatic save in: ${span(t.nextSave)}`);
  return out;
}

/** Julian day number of a time in ms (DATE). */
export const julian = (ms) => 2440587.5 + ms / 86400000;

/** Draw order for HATCHTOBACK / TEXTTOFRONT: move every object of the kind to the back or the front. */
export function reorder(ents, test, toFront) {
  const hit = ents.filter(test), rest = ents.filter((e) => !test(e));
  return { ents: toFront ? [...rest, ...hit] : [...hit, ...rest], n: hit.length };
}
export const isText = (e) => e && (e.type === 'text' || e.type === 'mtext');
export const isDimOrLeader = (e) => e && (e.type === 'dim' || e.type === 'mleader');
export const isHatch = (e) => e && e.type === 'hatch';

/** SOLID from 3 or 4 picked points (AutoCAD order: the third and fourth points close the shape like a Z). */
export function solidFromPicks(p) {
  if (p.length === 3) return { type: 'solid', pts: [p[0], p[1], p[2]].map((q) => q.slice()) };
  return { type: 'solid', pts: [p[0], p[1], p[3], p[2]].map((q) => q.slice()) };
}

/** Imperial architectural viewport scales (paper inches = model feet) and their ratios. */
export const IMPERIAL_SCALES = [["1/128\" = 1'-0\"", 1 / 1536], ["1/64\" = 1'-0\"", 1 / 768], ["1/32\" = 1'-0\"", 1 / 384], ["1/16\" = 1'-0\"", 1 / 192], ["3/32\" = 1'-0\"", 1 / 128], ["1/8\" = 1'-0\"", 1 / 96],
  ["3/16\" = 1'-0\"", 1 / 64], ["1/4\" = 1'-0\"", 1 / 48], ["3/8\" = 1'-0\"", 1 / 32], ["1/2\" = 1'-0\"", 1 / 24], ["3/4\" = 1'-0\"", 1 / 16], ["1\" = 1'-0\"", 1 / 12], ["1-1/2\" = 1'-0\"", 1 / 8], ["3\" = 1'-0\"", 1 / 4], ["6\" = 1'-0\"", 1 / 2], ["1'-0\" = 1'-0\"", 1]];

/** "1 found", "1 found (1 duplicate), 2 total" — the selection echo. */
export function foundMsg(found, dup, total, other) {
  let s = `${found} found`; if (dup) s += ` (${dup} duplicate${dup > 1 ? 's' : ''})`; if (total != null && total !== found) s += `, ${total} total`;
  if (other) s += `\n${other} ${other === 1 ? 'was' : 'were'} not in current space.`;
  return s;
}

/** The tracking / snap tooltip text: "Polar: 25.0000 < 30°", "Endpoint: 12.0000 < 0°". */
export function trackTip(name, dist, ang, doc) { return `${name}: ${flen(dist, doc)} < ${fang(ang, doc)}`; }

/** STATUS report lines. */
export function statusReport(s) {
  const L = (v) => flen(v, s.doc), P = (p) => `X: ${L(p[0]).padStart(12)}  Y: ${L(p[1]).padStart(12)}`;
  return [`${s.count} objects in ${s.name}`,
    `Model space limits are   ${P(s.limmin)}  (${s.limcheck ? 'On' : 'Off'})`, `                         ${P(s.limmax)}`,
    s.ext ? `Model space uses         ${P([s.ext[0], s.ext[1]])}` : 'Model space uses         *Nothing*', s.ext ? `                         ${P([s.ext[2], s.ext[3]])}` : null,
    `Display shows            ${P([s.view[0], s.view[1]])}`, `                         ${P([s.view[2], s.view[3]])}`,
    `Insertion base is        ${P(s.base)}  Z: ${L(0).padStart(12)}`, `Snap resolution is       ${P(s.snap)}`, `Grid spacing is          ${P(s.grid)}`, '',
    `Current space:           ${s.space}`, `Current layout:          ${s.layout}`, `Current layer:           "${s.layer}"`, `Current color:           ${s.color}`,
    `Current linetype:        ${s.ltype}`, `Current lineweight:      ${s.lweight}`, `Current elevation:       ${L(0)}  thickness:   ${L(0)}`,
    `Fill ${s.fill ? 'on' : 'off'}  Grid ${s.gridOn ? 'on' : 'off'}  Ortho ${s.ortho ? 'on' : 'off'}  Qtext ${s.qtext ? 'on' : 'off'}  Snap ${s.snapOn ? 'on' : 'off'}  Tablet off`,
    `Object snap modes:       ${s.osnaps || 'None'}`].filter((x) => x != null);
}
