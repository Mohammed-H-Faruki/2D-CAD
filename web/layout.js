// 2DCAD — paper layouts, viewports, title block and plot maths. Pure ES module, no DOM.
// Paper space units are millimeters on the sheet; (0,0) is the sheet's lower-left corner.

/** Sheet sizes in mm, portrait (width, height). */
export const PAPER_SIZES = {
  A4: [210, 297], A3: [297, 420], A2: [420, 594], A1: [594, 841], A0: [841, 1189],
  Letter: [215.9, 279.4], Tabloid: [279.4, 431.8],
};
export const PAPER_NAMES = Object.keys(PAPER_SIZES);
export const DEFAULT_MARGINS = { l: 6, b: 6, r: 6, t: 6 };

/** Standard viewport / plot scales: label and paper mm per drawing unit. */
// the scale list (SCALELISTEDIT changes it): metric first, then the architectural scales (paper inches per model foot, inch drawings)
export const STD_SCALES = [
  ['1:1', 1], ['1:2', 1 / 2], ['1:5', 1 / 5], ['1:10', 1 / 10], ['1:20', 1 / 20], ['1:50', 1 / 50],
  ['1:100', 1 / 100], ['1:200', 1 / 200], ['1:500', 1 / 500], ['1:1000', 1 / 1000], ['2:1', 2], ['5:1', 5], ['10:1', 10],
  ['1:4', 1 / 4], ['1:8', 1 / 8], ['1:16', 1 / 16], ['1:30', 1 / 30], ['1:40', 1 / 40], ['4:1', 4], ['8:1', 8], ['100:1', 100],
  ...[[1 / 128, '1/128"'], [1 / 64, '1/64"'], [1 / 32, '1/32"'], [1 / 16, '1/16"'], [3 / 32, '3/32"'], [1 / 8, '1/8"'], [3 / 16, '3/16"'], [1 / 4, '1/4"'], [3 / 8, '3/8"'], [1 / 2, '1/2"'], [3 / 4, '3/4"'], [1, '1"'], [1.5, '1-1/2"'], [3, '3"'], [6, '6"'], [12, "1'-0\""]]
    .map(([inch, t]) => [`${t} = 1'-0"`, (inch * 25.4) / 12]),
];
export const STD_SCALES_DEFAULT = STD_SCALES.map((x) => x.slice());

const findKey = (obj, k) => Object.keys(obj).find((n) => n.toLowerCase() === String(k || '').toLowerCase());
export function paperName(n) { return findKey(PAPER_SIZES, n) || 'A3'; }

/** Sheet [width, height] in mm with orientation applied. */
export function paperDims(paper = {}) {
  const [w, h] = PAPER_SIZES[paperName(paper.size)];
  return paper.landscape ? [h, w] : [w, h];
}
export function marginsOf(paper = {}) {
  const m = paper.margins;
  if (typeof m === 'number') return { l: m, b: m, r: m, t: m };
  return { ...DEFAULT_MARGINS, ...(m || {}) };
}
/** Printable area [x0, y0, x1, y1] on the sheet (mm). */
export function printableRect(paper) {
  const [w, h] = paperDims(paper), m = marginsOf(paper);
  return [m.l, m.b, w - m.r, h - m.t];
}

/** Scale label for paper-mm-per-unit, e.g. 0.01 → "1:100", 2 → "2:1". */
export function scaleLabel(s) {
  if (!(s > 0)) return '?';
  for (const [n, v] of STD_SCALES) if (Math.abs(v - s) < v * 1e-9) return n;
  const f = (x) => String(+x.toPrecision(6));
  return s >= 1 ? `${f(s)}:1` : `1:${f(1 / s)}`;
}
/** Parse "1:50", "2:1", "1/100", "0.02xp" or a plain number (paper mm per drawing unit). */
export function parseScale(text) {
  { const hit = STD_SCALES.find(([n]) => n === String(text == null ? '' : text).trim()); if (hit) return hit[1]; } // a name from the scale list
  const t = String(text == null ? '' : text).trim().replace(/\s+/g, '');
  if (!t) return NaN;
  let m = /^([\d.]+)[:=]([\d.]+)$/.exec(t);
  if (m) { const a = +m[1], b = +m[2]; return a > 0 && b > 0 ? a / b : NaN; }
  m = /^([\d.]+)\/([\d.]+)$/.exec(t);
  if (m) { const a = +m[1], b = +m[2]; return a > 0 && b > 0 ? a / b : NaN; }
  m = /^([\d.]+)xp$/i.exec(t);
  if (m) return +m[1] > 0 ? +m[1] : NaN;
  const n = +t;
  return n > 0 ? n : NaN;
}

// ------------------------------------------------------------------ viewports

/** Affine [a,b,c,d,e,f] (geom.js form) from model to paper for a viewport. */
export function vpMatrix(vp) {
  const s = vp.scale;
  return [s, 0, 0, s, vp.x + vp.w / 2 - vp.cx * s, vp.y + vp.h / 2 - vp.cy * s];
}
export function modelToPaper(vp, p) { return [vp.x + vp.w / 2 + (p[0] - vp.cx) * vp.scale, vp.y + vp.h / 2 + (p[1] - vp.cy) * vp.scale]; }
export function paperToModel(vp, p) { return [vp.cx + (p[0] - vp.x - vp.w / 2) / vp.scale, vp.cy + (p[1] - vp.y - vp.h / 2) / vp.scale]; }
/** Model-space rectangle a viewport shows. */
export function vpModelRect(vp) { const a = paperToModel(vp, [vp.x, vp.y]), b = paperToModel(vp, [vp.x + vp.w, vp.y + vp.h]); return [a[0], a[1], b[0], b[1]]; }
export function vpContains(vp, p, tol = 0) { return p[0] >= vp.x - tol && p[0] <= vp.x + vp.w + tol && p[1] >= vp.y - tol && p[1] <= vp.y + vp.h + tol; }
/** Distance from paper point p to the viewport's border. */
export function vpBorderDist(vp, p) {
  const [x, y] = p, x0 = vp.x, y0 = vp.y, x1 = vp.x + vp.w, y1 = vp.y + vp.h;
  const inside = x >= x0 && x <= x1 && y >= y0 && y <= y1;
  if (inside) return Math.min(x - x0, x1 - x, y - y0, y1 - y);
  const dx = Math.max(x0 - x, 0, x - x1), dy = Math.max(y0 - y, 0, y - y1);
  return Math.hypot(dx, dy);
}
let vpCounter = 0;
export function newVpId(layout) {
  let n = 2; // id 1 is the paper sheet itself in DXF
  for (const v of (layout && layout.viewports) || []) { const k = parseInt(String(v.id).replace(/\D/g, ''), 10); if (k >= n) n = k + 1; }
  vpCounter = Math.max(vpCounter + 1, n);
  return `vp${n}`;
}
/** Make a viewport over paper rect [x0,y0,x1,y1] showing model box bb (or the default limits). */
/** Set by the app: the current drawing's layers, so new viewports start with their New VP Freeze layers frozen. */
export const NEWVP = { layers: null };
export function makeViewport(layout, rect, bb, opts = {}) {
  const x = Math.min(rect[0], rect[2]), y = Math.min(rect[1], rect[3]);
  const w = Math.max(1, Math.abs(rect[2] - rect[0])), h = Math.max(1, Math.abs(rect[3] - rect[1]));
  const vp = { id: newVpId(layout), x, y, w, h, cx: w / 2, cy: h / 2, scale: 1, locked: false, frozenLayers: (NEWVP.layers ? NEWVP.layers() : []).filter((L) => L.vpdflt).map((L) => L.name) }; // New VP Freeze
  if (opts.scale > 0) vp.scale = opts.scale;
  fitViewport(vp, bb, opts.scale > 0);
  return vp;
}
/** Zoom a viewport to show bb (model) whole; keepScale only re-centers. */
export function fitViewport(vp, bb, keepScale = false) {
  if (!bb || !bb.every(isFinite)) bb = [0, 0, 420, 297];
  const dx = Math.max(bb[2] - bb[0], 1e-6), dy = Math.max(bb[3] - bb[1], 1e-6);
  if (!keepScale) {
    const s = Math.min(vp.w / dx, vp.h / dy) * 0.92;
    vp.scale = isFinite(s) && s > 0 ? s : 1;
  }
  vp.cx = (bb[0] + bb[2]) / 2; vp.cy = (bb[1] + bb[3]) / 2;
  return vp;
}
/** Split rect into n viewports: 2 = side by side ('V') or stacked ('H'), 3 = one large + two, 4 = grid. */
export function splitRect(rect, n, dir = 'V') {
  const [x0, y0, x1, y1] = [Math.min(rect[0], rect[2]), Math.min(rect[1], rect[3]), Math.max(rect[0], rect[2]), Math.max(rect[1], rect[3])];
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  if (n === 2) return dir === 'H' ? [[x0, my, x1, y1], [x0, y0, x1, my]] : [[x0, y0, mx, y1], [mx, y0, x1, y1]];
  if (n === 3) return dir === 'Left' ? [[x0, y0, mx, y1], [mx, my, x1, y1], [mx, y0, x1, my]] : [[mx, y0, x1, y1], [x0, my, mx, y1], [x0, y0, mx, my]];
  return [[x0, my, mx, y1], [mx, my, x1, y1], [x0, y0, mx, my], [mx, y0, x1, my]];
}

// ------------------------------------------------------------------ title block

const TB_ROW = 9;
/** Our own simple title block: a drawing frame plus a table at the lower right. Returns { ents, frame, table }. */
/** Title block cells that are fields (fields.js codes): they follow the sheet set, layout and date. */
export const TB_FIELDS = { project: '%<Project "Project name">%', title: '%<SheetTitle>%', date: '%<Date>%', scale: '%<Scale>%', sheet: '%<SheetNumber>%' };
export function titleBlock(paper, fields = {}) {
  const [x0, y0, x1, y1] = printableRect(paper);
  const ents = [];
  const id = () => `tb${Math.random().toString(36).slice(2, 9)}`;
  const L = (a, b, c, d, lw) => ents.push({ id: id(), type: 'line', layer: '0', color: 256, x1: a, y1: b, x2: c, y2: d, tb: 1, ...(lw ? { lw } : {}) });
  const T = (x, y, h, text, field) => ents.push({ id: id(), type: 'text', layer: '0', color: 256, x, y, h, rot: 0, text, align: 'left', tb: 1, ...(field ? { tbf: field } : {}), ...(field && TB_FIELDS[field] && fields[field] == null ? { fld: TB_FIELDS[field] } : {}) });
  ents.push({ id: id(), type: 'polyline', layer: '0', color: 256, pts: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], closed: true, lw: 50, tb: 1 });
  const W = Math.min(180, (x1 - x0) * 0.7), tx = x1 - W, ty = y0 + TB_ROW * 3;
  ents.push({ id: id(), type: 'polyline', layer: '0', color: 256, pts: [[tx, y0], [x1, y0], [x1, ty], [tx, ty]], closed: true, lw: 35, tb: 1 });
  L(tx, y0 + TB_ROW, x1, y0 + TB_ROW); L(tx, y0 + TB_ROW * 2, x1, y0 + TB_ROW * 2);
  const q = W / 4;
  for (let k = 1; k < 4; k++) L(tx + q * k, y0, tx + q * k, y0 + TB_ROW);
  const lab = 1.8, val = 3;
  const cell = (cx, cy, label, value, field) => { T(cx + 1.5, cy + TB_ROW - 1.2 - lab, lab, label); T(cx + 1.5, cy + 1.6, val, value, field); };
  const today = fields.date || new Date().toISOString().slice(0, 10);
  cell(tx, y0 + TB_ROW * 2, 'PROJECT', fields.project ?? 'Project name', 'project');
  cell(tx, y0 + TB_ROW, 'DRAWING TITLE', fields.title ?? 'Drawing title', 'title');
  cell(tx, y0, 'DRAWN BY', fields.drawnBy ?? '-', 'drawnBy');
  cell(tx + q, y0, 'DATE', today, 'date');
  cell(tx + 2 * q, y0, 'SCALE', fields.scale ?? '1:1', 'scale');
  cell(tx + 3 * q, y0, 'SHEET NO.', fields.sheet ?? '1', 'sheet');
  return { ents, frame: [x0, y0, x1, y1], table: [tx, y0, x1, ty] };
}
/** Paper rect for the first viewport: the printable area, or inside the frame above the title table. */
export function defaultVpRect(paper, withTitle) {
  const [x0, y0, x1, y1] = printableRect(paper);
  if (!withTitle) return [x0, y0, x1, y1];
  const g = 4;
  return [x0 + g, y0 + TB_ROW * 3 + g, x1 - g, y1 - g];
}

/** A new layout with one viewport (and the title block unless opts.titleBlock === false). */
export function newLayout(name, opts = {}) {
  const paper = { size: paperName(opts.size || 'A3'), landscape: opts.landscape !== false, margins: { ...DEFAULT_MARGINS, ...(opts.margins || {}) } };
  const lay = { name, paper, ents: [], viewports: [] };
  const tbOn = opts.titleBlock !== false;
  if (tbOn) lay.ents = titleBlock(paper, opts.fields || {}).ents;
  lay.viewports.push(makeViewport(lay, defaultVpRect(paper, tbOn), opts.extents || null));
  if (!opts.extents) { const v = lay.viewports[0]; v.auto = { cx: v.cx, cy: v.cy, scale: v.scale }; } // still the template view: zoomed to the model on first visit
  if (tbOn) { const s = lay.ents.find((e) => e.tbf === 'scale'); if (s) s.text = scaleLabel(lay.viewports[0].scale) === '1:1' ? '1:1' : 'As shown'; }
  return lay;
}
/** The largest scale in the standard list that is not above s (so a fitted view keeps a round scale). */
export function roundScaleDown(s) {
  let best = 0;
  for (const [n, v] of STD_SCALES) if (/^\d+:\d+$/.test(n) && v <= s * (1 + 1e-9) && v > best) best = v;
  return best > 0 ? best : s;
}
/** First visit to a layout: every viewport still showing the template view is zoomed to the model box bb
 *  (scale rounded down to a standard one). Returns true when a viewport changed. */
export function autoFitLayout(lay, bb) {
  let n = 0;
  for (const v of (lay && lay.viewports) || []) {
    const a = v.auto; if (!a) continue;
    delete v.auto;
    if (!bb || !bb.every(isFinite) || Math.abs(a.cx - v.cx) > 1e-9 || Math.abs(a.cy - v.cy) > 1e-9 || Math.abs(a.scale - v.scale) > 1e-12) continue; // touched since
    fitViewport(v, bb); v.scale = roundScaleDown(v.scale); n++;
  }
  return n > 0;
}
/** Give a document its default layouts (Layout1, Layout2) when it has none, and tidy what it has. */
export function ensureLayouts(doc, opts = {}) {
  if (!Array.isArray(doc.layouts) || !doc.layouts.length) doc.layouts = [newLayout('Layout1', opts), newLayout('Layout2', opts)];
  const names = new Set();
  doc.layouts = doc.layouts.filter((l) => l && l.name && !names.has(l.name.toLowerCase()) && names.add(l.name.toLowerCase())).map((l) => ({
    ...l, paper: { size: paperName(l.paper && l.paper.size), landscape: !!(l.paper && l.paper.landscape), margins: marginsOf(l.paper || {}) },
    ents: Array.isArray(l.ents) || l.ents === null ? l.ents : [],
    viewports: (Array.isArray(l.viewports) ? l.viewports : []).filter((v) => v && v.w > 0 && v.h > 0).map((v) => ({ ...v, id: String(v.id || newVpId(l)), scale: v.scale > 0 ? v.scale : 1, locked: !!v.locked, frozenLayers: Array.isArray(v.frozenLayers) ? v.frozenLayers : [] })),
  }));
  if (doc.activeSpace !== 'model' && !doc.layouts.some((l) => l.name === doc.activeSpace)) doc.activeSpace = 'model';
  return doc;
}
export function findLayout(doc, name) { return (doc.layouts || []).find((l) => l.name.toLowerCase() === String(name || '').toLowerCase()); }
export function uniqueLayoutName(doc, base = 'Layout') {
  for (let n = 1; ; n++) if (!findLayout(doc, `${base}${n}`)) return `${base}${n}`;
}

// ------------------------------------------------------------------ working copy (paper space editing)
// While a layout is edited in paper space the app swaps that layout's entities into doc.ents and parks the
// model entities in doc._model (the layout's own ents is set to null). canonical() undoes this without
// mutating, for saving, exporting and plotting.
export function isSwapped(doc) { return !!doc && Array.isArray(doc._model); }
export function swapIn(doc, name) {
  if (isSwapped(doc)) swapOut(doc);
  const lay = findLayout(doc, name); if (!lay) return false;
  doc._model = doc.ents; doc.ents = lay.ents || []; lay.ents = null;
  return true;
}
export function swapOut(doc) {
  if (!isSwapped(doc)) return;
  const lay = (doc.layouts || []).find((l) => l.ents === null);
  if (lay) lay.ents = doc.ents;
  doc.ents = doc._model; delete doc._model;
}
export function canonical(doc) {
  if (!isSwapped(doc)) return doc;
  const out = { ...doc, ents: doc._model, layouts: doc.layouts.map((l) => (l.ents === null ? { ...l, ents: doc.ents } : l)) };
  delete out._model;
  return out;
}
/** Model entities and (if a layout is given) its paper entities, whichever way the doc is held. */
export function modelEnts(doc) { return isSwapped(doc) ? doc._model : doc.ents; }
export function paperEnts(doc, lay) { return lay ? (lay.ents === null ? doc.ents : lay.ents || []) : []; }

// ------------------------------------------------------------------ plot maths

/**
 * Where a plot area lands on the sheet.
 * o = { area:[x0,y0,x1,y1] (drawing units), sheet:[w,h] mm, printable:[x0,y0,x1,y1] mm,
 *       scale: 'fit' | mm per unit, center: bool, offset:[dx,dy] mm from the printable corner }
 * Returns { s (mm per unit), ox, oy (sheet mm of the area's lower-left), toSheet(p), fits }.
 */
export function plotPlacement(o) {
  const a = o.area, pr = o.printable || [0, 0, o.sheet[0], o.sheet[1]];
  const dx = Math.max(a[2] - a[0], 1e-9), dy = Math.max(a[3] - a[1], 1e-9);
  const pw = pr[2] - pr[0], ph = pr[3] - pr[1];
  const s = o.scale === 'fit' || !(o.scale > 0) ? Math.min(pw / dx, ph / dy) : o.scale;
  let ox, oy;
  if (o.center) { ox = pr[0] + (pw - dx * s) / 2; oy = pr[1] + (ph - dy * s) / 2; }
  else { const off = o.offset || [0, 0]; ox = pr[0] + (+off[0] || 0); oy = pr[1] + (+off[1] || 0); }
  const toSheet = (p) => [ox + (p[0] - a[0]) * s, oy + (p[1] - a[1]) * s];
  return { s, ox, oy, toSheet, fits: dx * s <= pw + 1e-6 && dy * s <= ph + 1e-6 };
}
