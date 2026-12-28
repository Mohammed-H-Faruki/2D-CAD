// 2DCAD — round 14 pure helpers (no DOM): object snap mode bits, drawing units, the system variable
// catalog, command synonyms and usage ranking, arc / circle / rectangle constructions, associative
// dimension references, the ISO-25 dimension style and pen (plot style) tables.
import * as G from './geom.js';
import { VAR_DEFS15, RANGES15 } from './r15lib.js';
import { VAR_DEFS16, RANGES16 } from './r16lib.js';
import { VAR_DEFS17, RANGES17 } from './r17vars.js';
import { VAR_DEFS20, RANGES20 } from './r20vars.js';
import { VAR_DEFS21, RANGES21 } from './r21vars.js';

const TAU = Math.PI * 2;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const len = (v) => Math.hypot(v[0], v[1]);
const angOf = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
const polar = (c, r, a) => [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];
const normA = (a) => { a %= TAU; return a < 0 ? a + TAU : a; };

// ---------------------------------------------------------------- object snap modes (OSMODE bit code)
export const OSNAP_BITS = [
  ['end', 1, 'Endpoint'], ['mid', 2, 'Midpoint'], ['cen', 4, 'Center'], ['gcen', 1024, 'Geometric Center'], ['node', 8, 'Node'],
  ['quad', 16, 'Quadrant'], ['int', 32, 'Intersection'], ['ext', 4096, 'Extension'], ['ins', 64, 'Insertion'],
  ['per', 128, 'Perpendicular'], ['tan', 256, 'Tangent'], ['nea', 512, 'Nearest'], ['app', 2048, 'Apparent Intersection'], ['par', 8192, 'Parallel'],
];
export const OSMODE_DEFAULT = 4135; // endpoint, midpoint, center, intersection, extension (no Nearest)
export const OSMODE_OFF = 16384;
/** Running snap kinds switched on by an OSMODE value. */
export function osmodeKinds(v) { v = v | 0; return OSNAP_BITS.filter(([, b]) => v & b).map(([k]) => k); }
export function osmodeOf(kinds) { let v = 0; for (const [k, b] of OSNAP_BITS) if (kinds.includes(k)) v |= b; return v; }

// ---------------------------------------------------------------- drawing units (LUNITS / AUNITS)
export const LUNITS_NAMES = { 1: 'Scientific', 2: 'Decimal', 3: 'Engineering', 4: 'Architectural', 5: 'Fractional' };
export const AUNITS_NAMES = { 0: 'Decimal Degrees', 1: 'Deg/Min/Sec', 2: 'Grads', 3: 'Radians', 4: 'Surveyor\'s Units' };
export const INSUNITS_NAMES = ['Unitless', 'Inches', 'Feet', 'Miles', 'Millimeters', 'Centimeters', 'Meters', 'Kilometers', 'Microinches', 'Mils', 'Yards',
  'Angstroms', 'Nanometers', 'Microns', 'Decimeters', 'Decameters', 'Hectometers', 'Gigameters', 'Astronomical Units', 'Light Years', 'Parsecs', 'US Survey Feet'];
export const LUNIT_WORD = { 1: 'scientific', 2: 'decimal', 3: 'engineering', 4: 'architectural', 5: 'fractional' };
export const UNITS_DEFAULT = { lunits: 2, luprec: 4, aunits: 0, auprec: 0, angbase: 0, angdir: 0, insunits: 4 };
export const unitsOf = (doc) => ({ ...UNITS_DEFAULT, ...((doc && doc.units) || {}) });

const trim0 = (s) => (s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s);
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
const frac = (n, d) => { const g = gcd(n, d); return `${n / g}/${d / g}`; };
/** A length in the drawing's units, LUPREC places (decimal keeps the trailing zeros, as the status bar does). */
export function formatLength(v, u = UNITS_DEFAULT, keepZeros = true) {
  const p = Math.max(0, Math.min(8, u.luprec | 0)), neg = v < 0 ? '-' : '', a = Math.abs(v);
  switch (u.lunits) {
    case 1: return neg + a.toExponential(p).replace(/e([+-])(\d)$/, 'E$10$2').replace('e', 'E');
    case 3: { let ft = Math.floor(a / 12), inch = +(a - ft * 12).toFixed(p); if (inch >= 12) { ft++; inch = 0; } return `${neg}${ft}'-${inch.toFixed(p)}"`; }
    case 4: {
      const den = 2 ** p, n = Math.round(a * den), ft = Math.floor(n / (12 * den)), rem = n - ft * 12 * den, w = Math.floor(rem / den), f = rem % den;
      return `${neg}${ft}'-${w}${f ? ` ${frac(f, den)}` : ''}"`;
    }
    case 5: { const den = 2 ** p, n = Math.round(a * den), w = Math.floor(n / den), f = n % den; return neg + (f ? (w ? `${w} ${frac(f, den)}` : frac(f, den)) : String(w)); }
    default: { const s = a.toFixed(p); return (neg && +s !== 0 ? neg : '') + (keepZeros ? s : trim0(s)); }
  }
}
/** An angle (radians, from +X CCW) in the drawing's angle units, measured from ANGBASE in the ANGDIR sense. */
export function formatAngle(r, u = UNITS_DEFAULT) {
  let a = r - (u.angbase || 0); if (u.angdir) a = -a; a = normA(a);
  const p = Math.max(0, Math.min(8, u.auprec | 0)), d = (a * 180) / Math.PI;
  switch (u.aunits) {
    case 1: { const tot = Math.round(d * 3600 * 10 ** Math.max(0, p - 4)) / 10 ** Math.max(0, p - 4); const D = Math.floor(tot / 3600), M = Math.floor((tot - D * 3600) / 60), S = tot - D * 3600 - M * 60; return p === 0 ? `${Math.round(d)}d` : p <= 2 ? `${D}d${Math.round((d - D) * 60)}'` : `${D}d${M}'${trim0(S.toFixed(Math.max(0, p - 4)))}"`; }
    case 2: return `${(d / 0.9).toFixed(p)}g`;
    case 3: return `${a.toFixed(p)}r`;
    case 4: { const az = normA(Math.PI / 2 - r); const q = az <= Math.PI / 2 ? ['N', 'E', az] : az <= Math.PI ? ['S', 'E', Math.PI - az] : az <= 1.5 * Math.PI ? ['S', 'W', az - Math.PI] : ['N', 'W', TAU - az]; return `${q[0]} ${Math.round((q[2] * 180) / Math.PI)}d ${q[1]}`; }
    default: return d.toFixed(p);
  }
}
/** The dimension-style unit word that matches LUNITS (for new dims of a drawing set up that way). */
export const dimUnitWord = (u) => LUNIT_WORD[u.lunits] || 'decimal';

// ---------------------------------------------------------------- system variables
// [name, default, type, saved-in, description]; type: int | real | str | pt | bool (0/1). saved: drawing | user | session | read-only
export const VAR_DEFS = [
  ['DIMCONTINUEMODE', 1, 'int', 'user', 'DIMCONTINUE / DIMBASELINE: 1 the new dimensions take the style and layer of the one they continue, 0 the current ones'],
  ['DIMANNO', 0, 'int', 'read-only', 'The current dimension style is annotative (1) or not (0)'],
  ['APERTURE', 10, 'int', 'user', 'Object snap target size in pixels (1-50)'], ['PICKBOX', 3, 'int', 'user', 'Pick box size in pixels (0-50)'],
  ['GRIPSIZE', 5, 'int', 'user', 'Grip box size in pixels (1-255)'], ['OSMODE', OSMODE_DEFAULT, 'int', 'user', 'Running object snaps (bit code)'],
  ['AUTOSNAP', 63, 'int', 'user', 'Snap markers, tooltips, magnet, tracking (bit code)'], ['OSNAPCOORD', 2, 'int', 'user', 'Typed coordinates override running snaps (2 = except scripts)'],
  ['SNAPUNIT', [10, 10], 'pt', 'drawing', 'Snap spacing X,Y'], ['GRIDUNIT', [10, 10], 'pt', 'drawing', 'Grid spacing X,Y'], ['GRIDMAJOR', 5, 'int', 'drawing', 'Grid lines per major line (1-100)'],
  ['SNAPTYPE', 0, 'int', 'user', 'Snap type: 0 grid, 1 polar'], ['SNAPANG', 0, 'real', 'drawing', 'Snap and grid rotation (degrees)'], ['GRIDDISPLAY', 2, 'int', 'drawing', 'Grid display bits (2 = adaptive)'],
  ['OFFSETDIST', -1, 'real', 'session', 'Offset distance (-1 = Through)'], ['OFFSETGAPTYPE', 0, 'int', 'user', 'Offset gaps of closed polylines: 0 extend, 1 fillet, 2 chamfer'],
  ['FILLETRAD', 0, 'real', 'drawing', 'Fillet radius'], ['CHAMFERA', 0, 'real', 'drawing', 'First chamfer distance'], ['CHAMFERB', 0, 'real', 'drawing', 'Second chamfer distance'],
  ['CHAMFERC', 0, 'real', 'drawing', 'Chamfer length'], ['CHAMFERD', 0, 'real', 'drawing', 'Chamfer angle (degrees)'], ['CHAMMODE', 0, 'int', 'session', 'Chamfer by distances (0) or length and angle (1)'],
  ['TEXTSIZE', 2.5, 'real', 'drawing', 'Height of new text'], ['TEXTSTYLE', 'Standard', 'str', 'drawing', 'Current text style'], ['DIMSTYLE', 'ISO-25', 'str', 'read-only', 'Current dimension style'],
  ['DIMASSOC', 2, 'int', 'drawing', 'Dimension associativity: 0 exploded, 1 not associative, 2 associative'], ['TRIMEXTENDMODE', 1, 'int', 'user', 'TRIM and EXTEND: 1 Quick mode, 0 Standard'],
  ['COPYMODE', 0, 'int', 'user', 'COPY repeats (0) or copies once (1)'], ['DBLCLKEDIT', 1, 'int', 'user', 'Double-click editing on (1) or off (0)'],
  ['QPMODE', -1, 'int', 'user', 'Quick Properties: 1 on for all, 2 on for listed types, -1 off'], ['QPLOCATION', 0, 'int', 'user', 'Quick Properties next to the cursor (0) or floating (1)'],
  ['PICKFIRST', 1, 'int', 'user', 'Select first, then run a command'], ['PICKADD', 2, 'int', 'user', 'Each pick adds to the selection'], ['PICKAUTO', 5, 'int', 'user', 'Automatic windowing at Select objects'],
  ['SELECTIONPREVIEW', 3, 'int', 'user', 'Highlight objects under the cursor'], ['HIGHLIGHT', 1, 'int', 'user', 'Highlight selected objects'], ['SELECTIONEFFECT', 1, 'int', 'user', 'Selection shown with a glow (1) or dashed (0)'],
  ['LUNITS', 2, 'int', 'drawing', 'Length units: 1 Scientific, 2 Decimal, 3 Engineering, 4 Architectural, 5 Fractional'], ['LUPREC', 4, 'int', 'drawing', 'Length precision (0-8)'],
  ['AUNITS', 0, 'int', 'drawing', 'Angle units: 0 degrees, 1 d/m/s, 2 grads, 3 radians, 4 surveyor'], ['AUPREC', 0, 'int', 'drawing', 'Angle precision (0-8)'],
  ['ANGBASE', 0, 'real', 'drawing', 'Direction of angle 0 (degrees)'], ['ANGDIR', 0, 'int', 'drawing', 'Angles counter-clockwise (0) or clockwise (1)'],
  ['INSUNITS', 4, 'int', 'drawing', 'Insertion units (4 = millimeters)'], ['MEASUREMENT', 1, 'int', 'drawing', 'Metric (1) or imperial (0) hatch patterns and linetypes'],
  ['MIRRTEXT', 0, 'int', 'drawing', 'MIRROR flips text (1) or keeps it readable (0)'], ['PLINEWID', 0, 'real', 'drawing', 'Default polyline width'], ['CIRCLERAD', 0, 'real', 'session', 'Default circle radius'],
  ['FILEDIA', 1, 'int', 'user', 'File dialogs on (1) or command-line file names (0)'], ['CMDECHO', 1, 'int', 'session', 'Echo prompts while scripts run'], ['EXPERT', 0, 'int', 'session', 'Fewer "are you sure" prompts'],
  ['ZOOMFACTOR', 60, 'int', 'user', 'Wheel zoom step (3-100)'], ['MBUTTONPAN', 1, 'int', 'user', 'Middle button pans'], ['SHORTCUTMENU', 11, 'int', 'user', 'Right-click shortcut menus (bit code)'],
  ['SAVETIME', 10, 'int', 'user', 'Automatic save interval in minutes'], ['PDMODE', 0, 'int', 'drawing', 'Point display style'], ['PDSIZE', 0, 'real', 'drawing', 'Point display size'],
  ['ATTREQ', 1, 'int', 'user', 'Ask for attribute values on insert'], ['ATTDIA', 0, 'int', 'user', 'Attribute values in a dialog (1) or on the command line (0)'],
  ['PLOTSTYLE', 'None', 'str', 'drawing', 'Pen table used for plotting'], ['HPNAME', 'ANSI31', 'str', 'drawing', 'Default hatch pattern'], ['HPSCALE', 1, 'real', 'drawing', 'Default hatch scale'],
  ['HPANG', 0, 'real', 'drawing', 'Default hatch angle (degrees)'], ['HPASSOC', 1, 'int', 'drawing', 'New hatches are associative'], ['LTSCALE', 1, 'real', 'drawing', 'Global linetype scale'],
  ['CDATE', 0, 'real', 'read-only', 'Current date and time'], ['DWGNAME', '', 'str', 'read-only', 'Drawing file name'], ['DWGPREFIX', '', 'str', 'read-only', 'Drawing folder'],
  ['LASTPOINT', [0, 0], 'pt', 'session', 'Last point entered'], ['EXTMIN', [0, 0], 'pt', 'read-only', 'Lower-left of the drawing extents'], ['EXTMAX', [0, 0], 'pt', 'read-only', 'Upper-right of the drawing extents'],
  ['CLAYER', '0', 'str', 'drawing', 'Current layer'], ['CECOLOR', 'BYLAYER', 'str', 'drawing', 'Color of new objects'], ['CELTYPE', 'ByLayer', 'str', 'drawing', 'Linetype of new objects'],
  ['DYNMODE', 3, 'int', 'user', 'Dynamic input: 0 off, 1 pointer, 2 dimensional, 3 both'], ['TOOLTIPS', 1, 'int', 'user', 'Show tooltips'],
];
const RANGES = { APERTURE: [1, 50], PICKBOX: [0, 50], GRIPSIZE: [1, 255], OSMODE: [0, 32767], GRIDMAJOR: [1, 100], LUPREC: [0, 8], AUPREC: [0, 8], LUNITS: [1, 5], AUNITS: [0, 4], ANGDIR: [0, 1],
  DIMASSOC: [0, 2], TRIMEXTENDMODE: [0, 1], COPYMODE: [0, 1], DBLCLKEDIT: [0, 1], CHAMMODE: [0, 1], INSUNITS: [0, 21], ZOOMFACTOR: [3, 100], OFFSETGAPTYPE: [0, 2], SELECTIONEFFECT: [0, 1] };
Object.assign(RANGES, RANGES15, RANGES16, RANGES17, RANGES20, RANGES21);
for (const d of [...VAR_DEFS15, ...VAR_DEFS16, ...VAR_DEFS17, ...VAR_DEFS20, ...VAR_DEFS21]) if (!VAR_DEFS.some((v) => v[0] === d[0])) VAR_DEFS.push(d);
export const varRange = (n) => RANGES[n] || null;
/** Shell-style wildcard (* ? #) to a RegExp, for SETVAR ? and lists. */
export function wildcard(p) {
  const s = String(p || '*').trim().toUpperCase() || '*';
  return new RegExp(`^${s.split('').map((ch) => (ch === '*' ? '.*' : ch === '?' ? '.' : ch === '#' ? '\\d' : ch.replace(/[.+^${}()|[\]\\]/g, '\\$&'))).join('')}$`);
}
/** Parse a typed value for a variable of type t → value or throws. */
export function parseVar(t, s, name) {
  const v = String(s).trim();
  if (t === 'str') return v.replace(/^"(.*)"$/, '$1');
  if (t === 'pt') { const m = /^([-+]?[\d.eE+-]+)\s*,\s*([-+]?[\d.eE+-]+)$/.exec(v); if (m) return [parseFloat(m[1]), parseFloat(m[2])]; const n = parseFloat(v); if (isFinite(n)) return [n, n]; throw new Error('Requires a point (x,y).'); }
  if (/^(on|off)$/i.test(v)) return /^on$/i.test(v) ? 1 : 0;
  const n = Number(v);
  if (!isFinite(n) || v === '') throw new Error(t === 'int' ? 'Requires an integer value.' : 'Requires a number.');
  if (t === 'int' && !Number.isInteger(n)) throw new Error('Requires an integer value.');
  const r = RANGES[name]; if (r && (n < r[0] || n > r[1])) throw new Error(`Requires an integer between ${r[0]} and ${r[1]}.`);
  return n;
}
export function showVar(v) {
  if (Array.isArray(v)) return `${trim0(Number(v[0]).toFixed(4))},${trim0(Number(v[1]).toFixed(4))}`;
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : trim0(v.toFixed(4));
  return `"${v}"`;
}

// ---------------------------------------------------------------- command synonyms and adaptive ranking
// own list: words a drafter might type for a command they can't name
export const SYNONYMS = {
  ROUND: 'FILLET', RADIUS: 'FILLET', CORNER: 'FILLET', BEVEL: 'CHAMFER', SQUARE: 'RECT', BOX: 'RECT', ERASE: 'ERASE', REMOVE: 'ERASE', KILL: 'ERASE',
  DUPLICATE: 'COPY', CLONE: 'COPY', SHIFT: 'MOVE', DRAG: 'MOVE', TURN: 'ROTATE', SPIN: 'ROTATE', FLIP: 'MIRROR', PARALLEL: 'OFFSET', CUT: 'TRIM',
  LENGTHEN: 'EXTEND', SIZE: 'SCALE', RESIZE: 'SCALE', SHAPE: 'POLYGON', HEXAGON: 'POLYGON', OVAL: 'ELLIPSE', WORDS: 'MTEXT', NOTE: 'MTEXT', LABEL: 'TEXT',
  WRITE: 'MTEXT', MEASURE: 'MEASUREGEOM', DISTANCE: 'DIST', FILL: 'HATCH', PATTERN: 'HATCH', SOLID: 'HATCH', REPEAT: 'ARRAY', GRIDCOPY: 'ARRAYRECT',
  SYMBOL: 'INSERT', COMPONENT: 'INSERT', GROUPOBJ: 'GROUP', LEVEL: 'LAYER', LEVELS: 'LAYER', PAINT: 'MATCHPROP', CLEAN: 'PURGE', PRINTOUT: 'PLOT',
  DIMENSION: 'DIM', LEADERLINE: 'MLEADER', CALLOUT: 'MLEADER', SPLIT: 'BREAK', MERGE: 'JOIN', SEGMENTS: 'EXPLODE', ZOOMALL: 'ZOOM', SNAPSETTINGS: 'DSETTINGS',
  DRAFTING: 'DSETTINGS', UNIT: 'UNITS', COLOUR: 'COLOR', PROPERTIES: 'PROPERTIES', CIRC: 'CIRCLE', CURVE: 'ARC',
};
/** Rank suggestion names by use: more uses first, then the original order. */
export function rankByUse(items, counts) {
  if (!counts) return items;
  return items.map((it, i) => ({ it, i, n: counts[it.name] || 0 })).sort((a, b) => b.n - a.n || a.i - b.i).map((x) => x.it);
}

// ---------------------------------------------------------------- arcs
/** Arc from a center, start point and end angle (CCW). */
const arcCSA = (c, s, a2) => ({ type: 'arc', cx: c[0], cy: c[1], r: len(sub(s, c)), a1: normA(angOf(c, s)), a2: normA(a2) });
/** Start, center and end point (CCW from start). */
export const arcSCE = (s, c, e) => arcCSA(c, s, angOf(c, e));
/** Start, center and included angle (negative = clockwise). */
export function arcSCA(s, c, A) {
  const a1 = angOf(c, s), r = len(sub(s, c));
  if (A < 0) return { type: 'arc', cx: c[0], cy: c[1], r, a1: normA(a1 + A), a2: normA(a1) };
  return { type: 'arc', cx: c[0], cy: c[1], r, a1: normA(a1), a2: normA(a1 + A) };
}
/** Start, center and chord length (negative = the long way round). */
export function arcSCL(s, c, L) {
  const r = len(sub(s, c)); if (Math.abs(L) > 2 * r + 1e-12) return null;
  let A = 2 * Math.asin(Math.min(1, Math.abs(L) / (2 * r))); if (L < 0) A = TAU - A;
  return arcSCA(s, c, A);
}
/** Start, end and included angle (positive: CCW from start to end). */
export function arcSEA(s, e, A) {
  const ch = len(sub(e, s)); if (ch < 1e-12 || Math.abs(A) < 1e-12 || Math.abs(A) >= TAU) return null;
  const r = ch / 2 / Math.sin(Math.abs(A) / 2), m = [(s[0] + e[0]) / 2, (s[1] + e[1]) / 2];
  const u = [(e[0] - s[0]) / ch, (e[1] - s[1]) / ch], left = [-u[1], u[0]], d = (ch / 2) / Math.tan(Math.abs(A) / 2);
  const k = A > 0 ? 1 : -1, c = [m[0] + left[0] * d * k, m[1] + left[1] * d * k];
  return { ...(A > 0 ? arcSCE(s, c, e) : arcSCE(e, c, s)), r };
}
/** Start, end and the tangent direction (angle) at the start. */
export function arcSED(s, e, dirAng) {
  const t = angOf(s, e) - dirAng; let th = Math.atan2(Math.sin(t), Math.cos(t)); // chord angle vs tangent
  return arcSEA(s, e, 2 * th);
}
/** Start, end and radius (negative = the long way round), CCW from start to end. */
export function arcSER(s, e, R) {
  const ch = len(sub(e, s)), r = Math.abs(R); if (ch < 1e-12 || ch > 2 * r + 1e-12) return null;
  let A = 2 * Math.asin(Math.min(1, ch / (2 * r))); if (R < 0) A = TAU - A;
  return arcSEA(s, e, A);
}
/** Direction of travel at the end of a line or arc (as drawn: arcs end at a2 going CCW unless flipped). */
export function endTangent(e, atEnd = true) {
  if (e.type === 'line') return atEnd ? angOf([e.x1, e.y1], [e.x2, e.y2]) : angOf([e.x2, e.y2], [e.x1, e.y1]);
  if (e.type === 'arc') return (e.rev ? e.a1 - Math.PI / 2 : e.a2 + Math.PI / 2);
  return 0;
}
export const arcEnds = (a) => [polar([a.cx, a.cy], a.r, a.a1), polar([a.cx, a.cy], a.r, a.a2)];

// ---------------------------------------------------------------- circles tangent to objects
const carrier = (e) => (e.type === 'line' ? { k: 's', p: [e.x1, e.y1], q: [e.x2, e.y2] } : e.type === 'circle' || e.type === 'arc' ? { k: 'a', c: [e.cx, e.cy], r: e.r } : null);
function distTo(C, x) {
  if (C.k === 's') { const d = sub(C.q, C.p), L = len(d) || 1; return Math.abs((d[0] * (x[1] - C.p[1]) - d[1] * (x[0] - C.p[0])) / L); }
  return Math.abs(len(sub(x, C.c)) - C.r);
}
function footOn(C, x) {
  if (C.k === 's') { const d = sub(C.q, C.p), t = ((x[0] - C.p[0]) * d[0] + (x[1] - C.p[1]) * d[1]) / (d[0] * d[0] + d[1] * d[1]); return [C.p[0] + d[0] * t, C.p[1] + d[1] * t]; }
  const v = sub(x, C.c), L = len(v) || 1; return [C.c[0] + (v[0] / L) * C.r, C.c[1] + (v[1] / L) * C.r];
}
/** Circle of radius r tangent to two lines / arcs / circles, the one whose touching points lie nearest the picks. */
export function circleTTR(e1, p1, e2, p2, r) {
  const res = G.filletCurves(e1, p1, e2, p2, r, false);
  if (!res || res.tooBig || !res.join) return null;
  return { type: 'circle', cx: res.join.cx, cy: res.join.cy, r };
}
/** Circle tangent to three lines / arcs / circles, near the three pick points (least squares from the circle through the picks). */
export function circleTTT(ents, picks) {
  const C = ents.map(carrier); if (C.some((x) => !x)) return null;
  const T = picks.map((p, i) => footOn(C[i], p));
  let x = null;
  const ax = T[0][0], ay = T[0][1], bx = T[1][0], by = T[1][1], cx = T[2][0], cy = T[2][1];
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) > 1e-12) { const a2 = ax * ax + ay * ay, b2 = bx * bx + by * by, c2 = cx * cx + cy * cy; const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d, uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d; x = [ux, uy, Math.hypot(ax - ux, ay - uy)]; }
  else x = [(ax + bx + cx) / 3, (ay + by + cy) / 3, 1];
  const F = (v) => C.map((k) => distTo(k, [v[0], v[1]]) - v[2]);
  let lam = 1e-3;
  for (let it = 0; it < 200; it++) {
    const f = F(x), e0 = f.reduce((s, v) => s + v * v, 0);
    if (e0 < 1e-24) break;
    const h = Math.max(1e-7, Math.abs(x[2]) * 1e-7), J = [];
    for (let j = 0; j < 3; j++) { const y = x.slice(); y[j] += h; const g = F(y); J.push(g.map((v, i) => (v - f[i]) / h)); }
    // normal equations (3×3) with damping
    const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { for (let k = 0; k < 3; k++) A[j][k] += J[j][i] * J[k][i]; b[j] -= J[j][i] * f[i]; }
    for (let j = 0; j < 3; j++) A[j][j] *= 1 + lam;
    const s = solve3(A, b); if (!s) break;
    const xn = [x[0] + s[0], x[1] + s[1], x[2] + s[2]], e1 = F(xn).reduce((t, v) => t + v * v, 0);
    if (e1 < e0) { x = xn; lam *= 0.3; } else lam *= 10;
  }
  const err = F(x).reduce((t, v) => Math.max(t, Math.abs(v)), 0);
  if (!(x[2] > 0) || err > Math.max(1e-6, x[2] * 1e-6)) return null;
  return { type: 'circle', cx: x[0], cy: x[1], r: x[2] };
}
function solve3(A, b) {
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < 3; c++) {
    let p = c; for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-30) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < 3; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k < 4; k++) M[r][k] -= f * M[c][k]; }
  }
  return [M[0][3] / M[0][0], M[1][3] / M[1][1], M[2][3] / M[2][2]];
}

// ---------------------------------------------------------------- rectangles
/** Corner points of a rectangle from corner a, size (w, h signed) and rotation. */
export function rectCorners(a, w, h, rot = 0) {
  const c = Math.cos(rot), s = Math.sin(rot), P = (x, y) => [a[0] + x * c - y * s, a[1] + x * s + y * c];
  return [P(0, 0), P(w, 0), P(w, h), P(0, h)];
}
/** Rectangle polyline with the RECTANG modes (fillet radius, chamfer distances, width). */
export function rectEnt(pts, m = {}) {
  let e = { type: 'polyline', pts: pts.map((p) => p.slice()), closed: true };
  if (m.fillet > 0) { const r = G.filletPolyline(e, m.fillet); if (r && r.count) e = r.ent; }
  else if (m.ch1 > 0 || m.ch2 > 0) { const r = G.chamferPolyline(e, m.ch1 || 0, m.ch2 ?? m.ch1); if (r && r.count) e = r.ent; }
  if (m.width > 0) e.cw = m.width;
  return e;
}
/** Size of the rectangle from the other corner b in the rotated frame of a. */
export function rectSize(a, b, rot = 0) { const d = sub(b, a), c = Math.cos(-rot), s = Math.sin(-rot); return [d[0] * c - d[1] * s, d[0] * s + d[1] * c]; }

// ---------------------------------------------------------------- associative dimensions
const SNAP_KINDS = ['end', 'mid', 'cen', 'quad', 'node', 'ins'];
/** A reference to a snap point of one of the objects: { id, k, i } or null. */
export function refAt(pt, ents, doc, tol) {
  for (const e of ents) {
    if (e.type === 'dim' || e.type === 'text' || e.type === 'mtext' || e.type === 'hatch') continue;
    let sp; try { sp = G.snapPoints(e, doc); } catch { continue; }
    for (const k of SNAP_KINDS) { const L = sp[k] || []; for (let i = 0; i < L.length; i++) if (Math.abs(L[i][0] - pt[0]) <= tol && Math.abs(L[i][1] - pt[1]) <= tol) return { id: e.id, k, i }; }
  }
  return null;
}
export function refPoint(ref, ent, doc) { try { const L = G.snapPoints(ent, doc)[ref.k] || []; return L[ref.i] ? L[ref.i].slice() : null; } catch { return null; } }
/** References for a new dimension's measured points → dim.assoc or null. */
export function dimRefs(dim, near, doc, tol) {
  const keys = dim.kind === 'angular' ? ['c', 'p1', 'p2'] : ['p1', 'p2'];
  const out = {}; let any = false;
  if ((dim.kind === 'radius' || dim.kind === 'diameter') && dim.p1) {
    const circ = near.find((e) => (e.type === 'circle' || e.type === 'arc') && Math.abs(e.cx - dim.p1[0]) <= tol && Math.abs(e.cy - dim.p1[1]) <= tol);
    if (circ) return { circ: circ.id };
    return null;
  }
  for (const k of keys) { if (!Array.isArray(dim[k])) continue; const r = refAt(dim[k], near, doc, tol); if (r) { out[k] = r; any = true; } }
  return any ? out : null;
}
/** The dimension moved onto its objects' new geometry, or null when nothing changed. byId(id) → entity. */
export function followDim(dim, byId, doc) {
  const a = dim.assoc; if (!a) return null;
  if (a.circ) {
    const c = byId(a.circ); if (!c || (c.type !== 'circle' && c.type !== 'arc')) return null;
    const o = dim.p1, nc = [c.cx, c.cy], dd = sub(nc, o), v = sub(dim.p2, o), L = len(v) || 1;
    const p2 = [nc[0] + (v[0] / L) * c.r, nc[1] + (v[1] / L) * c.r];
    if (len(dd) < 1e-12 && len(sub(p2, dim.p2)) < 1e-12) return null;
    const out = { ...dim, p1: nc, p2, p3: add(dim.p3, dd) }; if (dim.tp) out.tp = add(dim.tp, dd); return out;
  }
  const out = { ...dim }; let moved = false; const deltas = [];
  for (const k of Object.keys(a)) {
    const e = byId(a[k].id); if (!e) continue;
    const q = refPoint(a[k], e, doc); if (!q) continue;
    const d = sub(q, dim[k]); if (len(d) > 1e-12) { out[k] = q; moved = true; deltas.push(d); }
  }
  if (!moved) return null;
  if (dim.p3 && deltas.length) {
    // the dimension line keeps its distance from the measured points: move it with them
    const n = Object.keys(a).length, k = deltas.length === n ? deltas.reduce((s, d) => add(s, d), [0, 0]).map((v) => v / n) : [0, 0];
    out.p3 = add(dim.p3, k); if (dim.tp) out.tp = add(dim.tp, k);
  }
  return out;
}

// ---------------------------------------------------------------- dimension styles of the metric template
// own definition of a metric 2.5 mm style: text above the line, comma decimal separator, trailing zeros off
export const ISO25 = { textH: 2.5, arrow: 2.5, arrowType: 'closed', ext: 1.25, gap: 0.625, dimgap: 0.625, dec: 2, adec: 0, dimscale: 1, dli: 3.75, textPos: 'above', dimtih: false, dimtoh: false, zin: 8, dsep: ',' };
export function ensureIsoStyles(doc) {
  doc.dimStyles = doc.dimStyles || {};
  if (!doc.dimStyles['ISO-25']) doc.dimStyles['ISO-25'] = { ...ISO25 };
  if (!doc.dimStyles.Annotative) doc.dimStyles.Annotative = { ...ISO25, annotative: true };
  if (!doc.dimStyles.Standard) doc.dimStyles.Standard = { textH: 2.5, arrow: 2.5, ext: 1.25, gap: 0.625, dec: 2 };
  if (!doc.cdimstyle) doc.cdimstyle = 'ISO-25';
  return doc;
}

// ---------------------------------------------------------------- pen tables (plot styles)
/** A pen: { color: null (object color) | 1..255 | '#rrggbb', lw: mm or -1 (object lineweight), screen: 0..100 % }. */
export function penTable(name) {
  const t = { name, pens: {} };
  for (let i = 1; i <= 255; i++) t.pens[i] = { color: name === 'monochrome.ctb' ? 7 : name === 'grayscale.ctb' ? 'gray' : null, lw: -1, screen: 100 };
  return t;
}
export const PEN_TABLES = ['monochrome.ctb', 'grayscale.ctb', 'acad.ctb', 'screening 50%.ctb'];
export function builtinTable(name) {
  const t = penTable(name === 'acad.ctb' ? 'acad.ctb' : name);
  if (name === 'screening 50%.ctb') for (const p of Object.values(t.pens)) p.screen = 50;
  return t;
}
/** Color a pen table gives an object of ACI color aci (hex in, hex out) for a white sheet. */
export function penColor(table, aci, hex) {
  const p = table && table.pens ? table.pens[aci] : null;
  let col = hex;
  if (p) {
    if (p.color === 7) col = '#000000';
    else if (p.color === 'gray') { const v = parseInt(hex.slice(1), 16), r = (v >> 16) & 255, g = (v >> 8) & 255, b = v & 255; const y = Math.round(0.3 * r + 0.59 * g + 0.11 * b); const z = y.toString(16).padStart(2, '0'); col = `#${z}${z}${z}`; }
    else if (typeof p.color === 'number') col = G.aciToHex(p.color);
    else if (typeof p.color === 'string' && /^#[0-9a-f]{6}$/i.test(p.color)) col = p.color;
    if (p.screen != null && p.screen < 100) { const v = parseInt(col.slice(1), 16), k = p.screen / 100; const m = (x) => Math.round(255 - (255 - x) * k).toString(16).padStart(2, '0'); col = `#${m((v >> 16) & 255)}${m((v >> 8) & 255)}${m(v & 255)}`; }
  }
  if (col.toLowerCase() === '#e8e8e8' || col.toLowerCase() === '#ffffff') col = '#000000';
  return col;
}
/** Read a user .ctb-like text table ("color 1: pen 7, lw 0.35, screen 100" lines or JSON). */
export function parsePenTable(text, name) {
  try { const j = JSON.parse(text); if (j && j.pens) return { name: j.name || name, pens: j.pens }; } catch { /* plain text */ }
  const t = penTable(name);
  for (const ln of String(text).split(/\r?\n/)) {
    const m = /color\s*(\d+)\s*[:=]\s*(.*)$/i.exec(ln); if (!m) continue;
    const i = +m[1]; if (!(i >= 1 && i <= 255)) continue;
    const p = t.pens[i];
    const pen = /pen\s*(#[0-9a-f]{6}|\d+|object)/i.exec(m[2]); if (pen) p.color = /object/i.test(pen[1]) ? null : pen[1][0] === '#' ? pen[1] : +pen[1];
    const lw = /lw\s*([\d.]+|object)/i.exec(m[2]); if (lw) p.lw = /object/i.test(lw[1]) ? -1 : +lw[1];
    const sc = /screen\s*(\d+)/i.exec(m[2]); if (sc) p.screen = Math.max(0, Math.min(100, +sc[1]));
  }
  return t;
}
export function formatPenTable(t) { return JSON.stringify({ name: t.name, pens: t.pens }, null, 0); }

// ---------------------------------------------------------------- true color
export const hexOfTc = (tc) => `#${(tc >>> 0 & 0xffffff).toString(16).padStart(6, '0')}`;
export const tcOfHex = (h) => parseInt(String(h).replace('#', ''), 16) & 0xffffff;
/** Nearest index color (1..255) of an RGB value. */
export function nearestAci(tc) {
  const r = (tc >> 16) & 255, g = (tc >> 8) & 255, b = tc & 255; let best = 7, bd = Infinity;
  for (let i = 1; i <= 255; i++) { const v = parseInt(G.aciToHex(i).slice(1), 16), d = (((v >> 16) & 255) - r) ** 2 + (((v >> 8) & 255) - g) ** 2 + ((v & 255) - b) ** 2; if (d < bd) { bd = d; best = i; } }
  return best;
}
export function hslToRgb(h, s, l) {
  s /= 100; l /= 100; const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

/** Pens from a compressed .ctb file (its text after the zlib header), or from our own JSON / text form. */
export async function readPenFile(bytes, name = 'table') {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const head = new TextDecoder('latin1').decode(u8.slice(0, 60));
  if (/^PIAFILEVERSION/.test(head)) {
    const i = head.indexOf('pmzlibcodec'); if (i < 0) return null;
    const z = u8.slice(i + 'pmzlibcodec'.length + 12); // adler, sizes
    let text;
    try {
      const ds = new DecompressionStream('deflate');
      const out = new Response(new Blob([z]).stream().pipeThrough(ds));
      text = new TextDecoder('latin1').decode(new Uint8Array(await out.arrayBuffer()));
    } catch { return null; }
    return parseCtbText(text, name);
  }
  return parsePenTable(new TextDecoder().decode(u8), name);
}
/** The plot_style section of a .ctb's text: color, lineweight index and screening per index color. */
export function parseCtbText(text, name = 'table') {
  const t = penTable(name), lws = [];
  const lt = /custom_lineweight_table\{([^}]*)\}/.exec(text);
  if (lt) for (const m of lt[1].matchAll(/(\d+)=([\d.]+)/g)) lws[+m[1]] = +m[2];
  const ps = text.indexOf('plot_style{'); if (ps < 0) return t;
  const body = text.slice(ps);
  for (const m of body.matchAll(/\n\s*(\d+)\{([^}]*)\}/g)) {
    const i = +m[1] + 1; if (!(i >= 1 && i <= 255)) continue;
    const kv = {}; for (const l of m[2].split(/\r?\n/)) { const x = /^\s*(\w+)=(.*)$/.exec(l); if (x) kv[x[1]] = x[2].trim(); }
    const p = t.pens[i], col = parseInt(kv.color, 10);
    if (isFinite(col)) { const v = col >>> 0, top = v >>> 24, low = v & 0xffffff; p.color = top === 0xc3 && low === 0xffffff ? null : top === 0xc3 ? (low & 255) || null : `#${low.toString(16).padStart(6, '0')}`; if (p.color === '#000000') p.color = 7; }
    const lw = parseInt(kv.lineweight, 10); p.lw = isFinite(lw) && lw > 0 && lws[lw] != null ? lws[lw] : -1;
    const sc = parseInt(kv.screen, 10); if (isFinite(sc)) p.screen = Math.max(0, Math.min(100, sc));
  }
  return t;
}
