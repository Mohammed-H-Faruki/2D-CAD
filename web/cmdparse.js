// 2DCAD — command-line parsing and small UI maths. Pure module (no DOM), testable in node.

export const COMMANDS = {
  LINE: 'Draw chained line segments',
  PLINE: 'Draw a polyline (open or closed)',
  RECT: 'Draw a rectangle from two corners',
  CIRCLE: 'Circle by center-radius or 2 points',
  ARC: 'Arc by 3 points or center-start-end',
  TEXT: 'Single-line text',
  DIMLIN: 'Linear (horizontal/vertical) dimension',
  DIMALIGNED: 'Aligned dimension',
  DIMRAD: 'Radius dimension',
  DIMDIA: 'Diameter dimension',
  MOVE: 'Move objects',
  COPY: 'Copy objects (multiple)',
  ROTATE: 'Rotate objects',
  SCALE: 'Scale objects',
  MIRROR: 'Mirror objects',
  OFFSET: 'Offset a curve by a distance',
  TRIM: 'Trim to cutting edges',
  EXTEND: 'Extend to boundary edges',
  ERASE: 'Erase objects',
  EXPLODE: 'Break compound objects apart',
  BLOCK: 'Define a block from objects',
  INSERT: 'Insert a block',
  FILLET: 'Round (or square) the corner between two lines, or all corners of a polyline',
  CHAMFER: 'Bevel the corner between two lines, or all corners of a polyline',
  STRETCH: 'Stretch objects caught by a crossing window',
  ARRAY: 'Copy objects in a rectangular grid or around a center',
  ARRAYRECT: 'Rectangular array', ARRAYPOLAR: 'Polar array',
  POLYGON: 'Regular polygon (inscribed, circumscribed or by edge)',
  ELLIPSE: 'Ellipse (as a closed polyline)',
  JOIN: 'Join touching lines and polylines into one polyline',
  BREAK: 'Remove the part of an object between two points',
  MATCHPROP: 'Copy layer and color from one object to others',
  DIST: 'Measure distance and angle between two points',
  ID: 'Show the coordinates of a point',
  LIST: 'List properties of selected objects',
  TEXTEDIT: 'Edit the text of a text or dimension',
  DIM: 'Dimension (choose linear, aligned, radius or diameter)',
  LAYER: 'Layers: open the panel or manage layers by name',
  PURGE: 'Remove unused blocks and empty layers',
  UNDO: 'Undo last change',
  REDO: 'Redo',
  ZOOM: 'Zoom: Extents, Window, Previous, All or a scale factor',
  ZE: 'Zoom to drawing extents',
  PAN: 'Pan the view by dragging (Esc or Enter to finish)',
  REGEN: 'Redraw the screen',
  NEW: 'New drawing', OPEN: 'Open file', SAVE: 'Save', SAVEAS: 'Save as', CLOSE: 'Close drawing (start a new one)',
  EXPORTDXF: 'Export DXF (R12 or 2000 format)', EXPORTDWG: 'Export DWG (choose the DWG version)', EXPORTSVG: 'Export SVG', EXPORTPDF: 'Export PDF', PRINT: 'Print',
  HELP: 'Show help',
  SELECT: 'Build a selection set (it becomes the Previous set)',
  DYNMODE: 'Cursor input tooltip on (1) or off (0)', POLARANG: 'Angle step for polar tracking (degrees)',
  ORTHOMODE: 'Ortho on (1) or off (0)', SNAPMODE: 'Grid snap on (1) or off (0)', GRIDMODE: 'Grid display on (1) or off (0)',
  OSNAPMODE: 'Running object snap on (1) or off (0)', TRACKMODE: 'Object snap tracking on (1) or off (0)',
  POLARMODE: 'Polar tracking bits: relative angles, additional angles, Shift to acquire', LWDISPLAY: 'Show lineweights on (1) or off (0)',
  SETVAR: 'Show or change a setting by name',
  HATCH: 'Fill an area with a pattern or solid color (pick inside points or select objects)',
  HATCHEDIT: 'Change the pattern, scale, angle or origin of a hatch',
  LINETYPE: 'Load, list or set the current linetype',
  LTSCALE: 'Set the overall linetype scale',
  CELTSCALE: 'Set the linetype scale for new objects',
  LWEIGHT: 'Set the lineweight for new objects',
  CHPROP: 'Change color, layer, linetype, linetype scale or lineweight of objects',
  STYLE: 'Create, set current or change text styles (font, height, width factor, oblique angle)',
  MTEXT: 'Multiline text in a box (\\P for a new line)',
  MLEADER: 'Multileader: arrowhead, landing and text',
  LEADER: 'Leader through several points with annotation text',
  DIMSTYLE: 'Create, set current or change dimension styles and their variables',
  DIMANGULAR: 'Angular dimension between two lines, on an arc or circle, or by three points',
  DIMCONTINUE: 'Continue a chain of dimensions from the last linear or aligned one',
  DIMBASELINE: 'More dimensions from the same first extension line',
  DIMEDIT: 'Change dimension text (new text, rotate, restore position)',
  DIMTEDIT: 'Move or rotate a dimension\'s text',
  DIMSCALE: 'Overall scale of dimension sizes (current style)', DIMTXT: 'Dimension text height', DIMASZ: 'Arrowhead size',
  DIMDEC: 'Decimal places (or fraction precision) of dimensions', DIMADEC: 'Decimal places of angular dimensions',
  DIMEXE: 'Extension line extension beyond the dimension line', DIMEXO: 'Extension line offset from the origin',
  DIMGAP: 'Gap between dimension line and text', DIMDLI: 'Spacing of baseline dimensions', DIMLFAC: 'Measurement scale factor',
  DIMLUNIT: 'Dimension units: Decimal, Architectural, Engineering, Fractional, Scientific', DIMBLK: 'Arrowhead: Closed, Open, Tick, Dot, None',
  DIMDSEP: 'Decimal separator of dimension text', DIMLWD: 'Lineweight of dimension lines', DIMLWE: 'Lineweight of extension lines',
  DIMTAD: 'Text above (1) or centered on (0) the dimension line', DIMTIH: 'Text inside extension lines horizontal (ON/OFF)',
  DIMTOH: 'Text outside extension lines horizontal (ON/OFF)', DIMZIN: 'Zero suppression', DIMPOST: 'Prefix and suffix (prefix<>suffix)',
  DIMCLRD: 'Dimension line color', DIMCLRE: 'Extension line color', DIMCLRT: 'Dimension text color', DIMTXSTY: 'Text style of dimension text',
};

export const ALIASES = {
  MT: 'MTEXT', '-MTEXT': 'MTEXT', ST: 'STYLE', '-STYLE': 'STYLE', DDSTYLE: 'STYLE',
  MLD: 'MLEADER', MLEAD: 'MLEADER', LE: 'LEADER', LEAD: 'LEADER', QLEADER: 'LEADER',
  D: 'DIMSTYLE', DST: 'DIMSTYLE', DIMSTY: 'DIMSTYLE', DDIM: 'DIMSTYLE', '-DIMSTYLE': 'DIMSTYLE',
  DAN: 'DIMANGULAR', DIMANG: 'DIMANGULAR', DCO: 'DIMCONTINUE', DIMCONT: 'DIMCONTINUE', DBA: 'DIMBASELINE', DIMBASE: 'DIMBASELINE',
  DED: 'DIMEDIT', DIMED: 'DIMEDIT', DIMTED: 'DIMTEDIT',
  L: 'LINE', PL: 'PLINE', REC: 'RECT', RECTANG: 'RECT', RECTANGLE: 'RECT', C: 'CIRCLE', A: 'ARC',
  T: 'MTEXT', '-T': 'MTEXT', DT: 'TEXT', M: 'MOVE', CO: 'COPY', CP: 'COPY', RO: 'ROTATE', SC: 'SCALE', MI: 'MIRROR',
  O: 'OFFSET', TR: 'TRIM', EX: 'EXTEND', E: 'ERASE', DEL: 'ERASE', X: 'EXPLODE', B: 'BLOCK', I: 'INSERT',
  DLI: 'DIMLIN', DIMLINEAR: 'DIMLIN', DAL: 'DIMALIGNED', DRA: 'DIMRAD', DIMRADIUS: 'DIMRAD',
  DDI: 'DIMDIA', DIMDIAMETER: 'DIMDIA', U: 'UNDO', Z: 'ZOOM', PLOT: 'PRINT', '?': 'HELP',
  POLYLINE: 'PLINE', DTEXT: 'TEXT', F: 'FILLET', CHA: 'CHAMFER', S: 'STRETCH',
  AR: 'ARRAY', POL: 'POLYGON', EL: 'ELLIPSE', J: 'JOIN', BR: 'BREAK', MA: 'MATCHPROP', PAINTER: 'MATCHPROP',
  DI: 'DIST', LI: 'LIST', LS: 'LIST', ED: 'TEXTEDIT', DDEDIT: 'TEXTEDIT', LA: 'LAYER', P: 'PAN', RE: 'REGEN',
  REGENALL: 'REGEN', REDRAW: 'REGEN', R: 'REGEN', PU: 'PURGE', QSAVE: 'SAVE', DXFOUT: 'EXPORTDXF', DWGOUT: 'EXPORTDWG', DIMALI: 'DIMALIGNED',
  DELETE: 'ERASE', SET: 'SETVAR', AUTOSNAP: 'POLARMODE', AUTOTRACK: 'TRACKMODE',
  H: 'HATCH', BH: 'HATCH', BHATCH: 'HATCH', '-HATCH': 'HATCH', HE: 'HATCHEDIT', '-HATCHEDIT': 'HATCHEDIT',
  LT: 'LINETYPE', LTYPE: 'LINETYPE', '-LINETYPE': 'LINETYPE', LTS: 'LTSCALE',
  LW: 'LWEIGHT', LINEWEIGHT: 'LWEIGHT', '-LWEIGHT': 'LWEIGHT', LWT: 'LWDISPLAY',
};

/** System variables that can be typed at the Command prompt (name → description), filled by the app. */
export const VARNAMES = new Map();
/** Words that suggest a command (ROUND → FILLET), filled by the app. */
export const SYNONYMS = {};
/** How often each command was used (adaptive suggestion order), filled by the app. */
export const USAGE = {};
export function resolveCommand(s) {
  const k = String(s || '').trim().toUpperCase();
  if (!k) return null;
  if (COMMANDS[k]) return k;
  if (ALIASES[k]) return ALIASES[k];
  if (VARNAMES.has(k)) return k;
  return null;
}

const NUM = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][-+]?\\d+)?';
const reNum = new RegExp(`^${NUM}$`);
const reXY = new RegExp(`^(${NUM})\\s*,\\s*(${NUM})$`);
const rePolar = new RegExp(`^(${NUM})\\s*<\\s*(${NUM})$`);

export function parseNumber(s) {
  s = String(s).trim();
  return reNum.test(s) ? parseFloat(s) : NaN;
}

export const deg = (r) => (r * 180) / Math.PI;
export const rad = (d) => (d * Math.PI) / 180;

/**
 * Parse typed point input.
 *  "x,y" / "#x,y"  absolute     "@dx,dy" relative to last     "@d<a" polar relative to last (deg)
 *  "d<a" polar from origin      "@" = last point               "d" plain distance along dir from base
 * ctx: { last:[x,y]|null, base:[x,y]|null, dir:[ux,uy]|null, dynRel?:bool }
 *  dynRel (typed in the cursor tooltip for a next point): "x,y" and "d<a" are relative; "#" forces absolute.
 * returns { kind:'point', pt, how } | { kind:'dist', value, pt|null } | null
 */
export function parsePointInput(input, ctx = {}) {
  let s = String(input || '').trim().replace(/\s+/g, ' ');
  if (!s) return null;
  const last = ctx.last || [0, 0];
  let rel = false, dyn = false;
  if (s[0] === '@') { rel = true; s = s.slice(1).trim(); if (!s) return { kind: 'point', pt: [last[0], last[1]], how: 'rel' }; }
  else if (s[0] === '#') s = s.slice(1).trim();
  else if (ctx.dynRel) dyn = true; // dynamic-input tooltip: coordinates after the first point are relative
  let m = reXY.exec(s);
  if (m && dyn) rel = true;
  if (!m && dyn && rePolar.test(s)) rel = true;
  // user coordinate system (2D: origin u.o, X axis at angle u.a): typed coordinates are in it
  const u = ctx.ucs && ((u0) => (u0.o && (u0.o[0] || u0.o[1])) || u0.a ? u0 : null)(ctx.ucs);
  const ua = u ? u.a || 0 : 0, uc = Math.cos(ua), us = Math.sin(ua), uo = u ? u.o || [0, 0] : [0, 0];
  const rot = (x, y) => (u ? [uc * x - us * y, us * x + uc * y] : [x, y]);
  if (m) {
    const x = parseFloat(m[1]), y = parseFloat(m[2]);
    if (rel) { const d = rot(x, y); return { kind: 'point', pt: [last[0] + d[0], last[1] + d[1]], how: 'rel' }; }
    const w = rot(x, y);
    return { kind: 'point', pt: [uo[0] + w[0], uo[1] + w[1]], how: 'abs' };
  }
  m = rePolar.exec(s);
  if (m) {
    const d = parseFloat(m[1]), a = rad(parseFloat(m[2])) + ua;
    const o = rel ? last : uo;
    return { kind: 'point', pt: [o[0] + d * Math.cos(a), o[1] + d * Math.sin(a)], how: rel ? 'polar' : 'polarabs' };
  }
  if (!rel && reNum.test(s)) {
    const value = parseFloat(s);
    let pt = null;
    const b = ctx.base, dir = ctx.dir;
    if (b && dir) {
      const L = Math.hypot(dir[0], dir[1]);
      if (L > 1e-12) pt = [b[0] + (dir[0] / L) * value, b[1] + (dir[1] / L) * value];
    }
    return { kind: 'dist', value, pt };
  }
  return null;
}

/**
 * Command-line autocomplete: names and short names that start with the text, then names that
 * contain it. → [{name, alias|null, desc}] (unique by name), best first.
 */
/** AutoComplete options (INPUTSEARCHOPTIONS / AUTOCOMPLETEMODE) and the learned corrections (AutoCorrect). */
export const AC_OPTS = { vars: true, mid: true, synonyms: true, corrections: {} };
export function suggestCommands(input, limit = 12) {
  const k = String(input || '').trim().toUpperCase().replace(/^'/, '');
  if (!k) return [];
  const out = [], seen = new Set();
  if (AC_OPTS.corrections[k] && COMMANDS[AC_OPTS.corrections[k]]) { const nm = AC_OPTS.corrections[k]; seen.add(nm); out.push({ name: nm, alias: null, desc: `${COMMANDS[nm]} (AutoCorrect)` }); }
  const push = (name, alias) => { if (seen.has(name)) return; const d = COMMANDS[name] || (VARNAMES.has(name) ? `System variable: ${VARNAMES.get(name)}` : null); if (!d) return; seen.add(name); out.push({ name, alias: alias || null, desc: d, ...(VARNAMES.has(name) && !COMMANDS[name] ? { variable: true } : {}) }); };
  if (COMMANDS[k]) push(k);
  if (ALIASES[k]) push(ALIASES[k], k);
  const names = Object.keys(COMMANDS);
  names.filter((n) => n.startsWith(k)).sort((a, b) => a.length - b.length || (a < b ? -1 : 1)).forEach((n) => push(n));
  Object.keys(ALIASES).filter((a) => a.startsWith(k)).sort((a, b) => a.length - b.length || (a < b ? -1 : 1)).forEach((a) => push(ALIASES[a], a));
  const vars = AC_OPTS.vars ? [...VARNAMES.keys()] : [];
  vars.filter((n) => n.startsWith(k)).sort((a, b) => a.length - b.length || (a < b ? -1 : 1)).forEach((n) => push(n));
  if (k.length >= 3 && AC_OPTS.synonyms) for (const [w, cmd] of Object.entries(SYNONYMS)) if (w.startsWith(k) && w !== cmd) push(cmd, null);
  if (k.length >= 2 && AC_OPTS.mid) names.filter((n) => n.includes(k)).forEach((n) => push(n));
  // adaptive order: among the names that start with the text, the ones used most come first
  const used = (it) => USAGE[it.name] || 0;
  const lead = out.filter((it) => it.name === k || it.alias === k || (it.desc && / \(AutoCorrect\)$/.test(it.desc)));
  const rest = out.filter((it) => !lead.includes(it)).map((it, i) => ({ it, i })).sort((a, b) => used(b.it) - used(a.it) || a.i - b.i).map((x) => x.it);
  return [...lead, ...rest].slice(0, limit);
}

/** Match typed text against prompt keywords: exact, capital-letter abbreviation, or unique prefix. */
export function matchKeyword(input, keywords) {
  const s = String(input || '').trim().toLowerCase();
  if (!s || !keywords || !keywords.length) return null;
  for (const k of keywords) if (k.toLowerCase() === s) return k;
  for (const k of keywords) { const ab = k.replace(/[a-z\s]/g, ''); if (ab.length && ab.toLowerCase() === s) return k; }
  const hits = keywords.filter((k) => k.toLowerCase().startsWith(s));
  return hits.length === 1 ? hits[0] : null;
}

export function fmt(n, dec = 4) {
  if (!isFinite(n)) return String(n);
  let s = n.toFixed(dec);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  return s === '-0' ? '0' : s;
}

export function normAng(a) { const t = 2 * Math.PI; a %= t; return a < 0 ? a + t : a; }

/** Circle through 3 points → arc from p1 through p2 to p3: {cx,cy,r,a1,a2} (CCW a1→a2) or null if collinear. */
export function arcFrom3(p1, p2, p3) {
  const c = circleFrom3(p1, p2, p3);
  if (!c) return null;
  const A1 = Math.atan2(p1[1] - c.cy, p1[0] - c.cx);
  const A2 = Math.atan2(p2[1] - c.cy, p2[0] - c.cx);
  const A3 = Math.atan2(p3[1] - c.cy, p3[0] - c.cx);
  // CCW from A1 to A3 passing A2?
  const ccw = normAng(A2 - A1) < normAng(A3 - A1);
  return ccw ? { ...c, a1: A1, a2: A3 } : { ...c, a1: A3, a2: A1 };
}

export function circleFrom3(p1, p2, p3) {
  const [ax, ay] = p1, [bx, by] = p2, [cx, cy] = p3;
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-12) return null;
  const a2 = ax * ax + ay * ay, b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
  const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
  const uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
  return { cx: ux, cy: uy, r: Math.hypot(ax - ux, ay - uy) };
}

/** Constrain p to horizontal/vertical from base. */
export function orthoPoint(base, p) {
  return Math.abs(p[0] - base[0]) >= Math.abs(p[1] - base[1]) ? [p[0], base[1]] : [base[0], p[1]];
}

/** Adaptive grid step (1/2/5 × 10^k) so minor spacing is at least minPx screen pixels. */
export function niceStep(scale, minPx = 12) {
  const raw = minPx / scale;
  const k = Math.pow(10, Math.floor(Math.log10(raw)));
  for (const m of [1, 2, 5, 10]) if (k * m >= raw) return k * m;
  return k * 10;
}

/** Rectangle helpers for window/crossing selection. r = [minx,miny,maxx,maxy] */
export const rectFrom = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
export const bboxInside = (bb, r) => bb[0] >= r[0] && bb[1] >= r[1] && bb[2] <= r[2] && bb[3] <= r[3];
export const bboxOverlap = (bb, r) => !(bb[2] < r[0] || bb[0] > r[2] || bb[3] < r[1] || bb[1] > r[3]);
export const ptInRect = (p, r) => p[0] >= r[0] && p[0] <= r[2] && p[1] >= r[1] && p[1] <= r[3];
