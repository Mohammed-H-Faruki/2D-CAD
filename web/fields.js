// 2DCAD — fields, sheet set data and data extraction. Pure, no DOM.
//
// Fields: text / mtext with `fld` hold the source with placeholders %<Code>% / %<Code "format">% /
// %<Object(id).Property "decimals">%; `text` holds the last evaluated value (so drawing, plotting and DXF see plain text).
// Codes: Date, Filename, SheetNumber, SheetTitle, SheetDescription, SheetRevision, SheetSet, Project, SheetCount, Scale,
// Layout, Object(id).Area|Length|Perimeter|Radius|Diameter|X|Y|Layer. Unknown or unresolvable codes show ####.
// Sheet set (one drawing): doc.sheetset { name, project, desc }; each layout may carry sheet { number, title, desc, rev }.
import * as G from './geom.js';
import { shapeOf } from './r9geom.js';
import { scaleLabel } from './layout.js';
import { makeTable } from './table.js';

export const FIELD_RE = /%<\s*([A-Za-z]+)(?:\(([^)]*)\))?(?:\.([A-Za-z]+))?(?:\s+"([^"]*)")?\s*>%/g;
export const hasFields = (s) => typeof s === 'string' && /%<\s*[A-Za-z]+/.test(s);
export const NOVALUE = '####';
export const FIELD_NAMES = [
  ['Date', 'Date (today)', true], ['Filename', 'File name', true], ['SheetNumber', 'Sheet number'], ['SheetTitle', 'Sheet title'],
  ['SheetDescription', 'Sheet description'], ['SheetRevision', 'Sheet revision'], ['SheetSet', 'Sheet set name'], ['Project', 'Project'],
  ['SheetCount', 'Number of sheets'], ['Scale', 'Viewport scale'], ['Layout', 'Layout name'], ['Object', 'Object property', true],
  ['Title', 'Drawing title (DWGPROPS)'], ['Subject', 'Drawing subject (DWGPROPS)'], ['Author', 'Author (DWGPROPS)'], ['Keywords', 'Keywords (DWGPROPS)'],
  ['Comments', 'Comments (DWGPROPS)'], ['CustomDP', 'Custom drawing property (DWGPROPS)'],
];
export const OBJECT_PROPS = ['Area', 'Length', 'Perimeter', 'Radius', 'Diameter', 'X', 'Y', 'Layer'];
export const DATE_FORMATS = ['yyyy-MM-dd', 'dd/MM/yyyy', 'MM/dd/yyyy', 'd MMMM yyyy', 'dd.MM.yy', 'yyyy-MM-dd HH:mm'];

/** Placeholder text for a field. */
export function fieldCode(name, opts = {}) {
  if (name === 'Object') return `%<Object(${opts.id}).${opts.prop || 'Area'}${opts.fmt != null && opts.fmt !== '' ? ` "${opts.fmt}"` : ''}>%`;
  return `%<${name}${opts.fmt ? ` "${opts.fmt}"` : ''}>%`;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function formatDate(d, f = 'yyyy-MM-dd') {
  const p2 = (n) => String(n).padStart(2, '0');
  const H = d.getHours(), h12 = H % 12 || 12;
  const map = { yyyy: String(d.getFullYear()), yy: p2(d.getFullYear() % 100), MMMM: MONTHS[d.getMonth()], MMM: MONTHS[d.getMonth()].slice(0, 3), MM: p2(d.getMonth() + 1), M: String(d.getMonth() + 1),
    dd: p2(d.getDate()), d: String(d.getDate()), HH: p2(H), H: String(H), hh: p2(h12), h: String(h12), mm: p2(d.getMinutes()), ss: p2(d.getSeconds()), tt: H < 12 ? 'AM' : 'PM' };
  return String(f).replace(/yyyy|yy|MMMM|MMM|MM|M|dd|d|HH|H|hh|h|mm|ss|tt/g, (t) => map[t]);
}

// ------------------------------------------------------------------ sheets
const layoutsOf = (doc) => (Array.isArray(doc.layouts) ? doc.layouts : []);
export function sheetOf(doc, lay) {
  const i = layoutsOf(doc).indexOf(lay);
  const s = (lay && lay.sheet) || {};
  return { name: lay ? lay.name : '', number: s.number != null && s.number !== '' ? String(s.number) : String(i + 1), title: s.title != null && s.title !== '' ? s.title : lay ? lay.name : '', desc: s.desc || '', rev: s.rev || '', index: i };
}
export const sheetList = (doc) => layoutsOf(doc).map((l) => sheetOf(doc, l));
/** Set sheet properties of one layout (number, title, desc, rev). */
export function setSheet(doc, name, patch) {
  const lay = layoutsOf(doc).find((l) => l.name.toLowerCase() === String(name).toLowerCase()); if (!lay) return false;
  const s = { ...(lay.sheet || {}) };
  for (const k of ['number', 'title', 'desc', 'rev']) if (patch[k] !== undefined) { if (patch[k] === '' || patch[k] === null) delete s[k]; else s[k] = String(patch[k]); }
  lay.sheet = s; if (!Object.keys(s).length) delete lay.sheet;
  return true;
}
/** Renumber sheets in tab order: prefix + (start + k·step), zero-padded to `pad` digits. names = only those sheets. */
export function renumber(doc, { start = 1, step = 1, prefix = '', pad = 0, names = null } = {}) {
  let k = 0;
  for (const l of layoutsOf(doc)) {
    if (names && !names.some((n) => n.toLowerCase() === l.name.toLowerCase())) continue;
    l.sheet = { ...(l.sheet || {}), number: prefix + String(start + k * step).padStart(pad, '0') }; k++;
  }
  return k;
}
/** Move a sheet (layout) to a new position in the tab order. */
export function moveSheet(doc, name, to) {
  const L = layoutsOf(doc), i = L.findIndex((l) => l.name.toLowerCase() === String(name).toLowerCase());
  if (i < 0) return false;
  const [l] = L.splice(i, 1); L.splice(Math.max(0, Math.min(L.length, to)), 0, l); return true;
}

// ------------------------------------------------------------------ field values
function objectValue(e, prop, doc) {
  if (!e) return null;
  switch (prop.toLowerCase()) {
    case 'area': { const s = shapeOf(e); return s ? s.area : null; }
    case 'perimeter': { const s = shapeOf(e); return s ? s.perimeter : e.type === 'line' ? Math.hypot(e.x2 - e.x1, e.y2 - e.y1) : null; }
    case 'length': {
      if (e.type === 'line') return Math.hypot(e.x2 - e.x1, e.y2 - e.y1);
      const s = shapeOf(e); return s ? s.perimeter : null;
    }
    case 'radius': return e.r != null ? e.r : null;
    case 'diameter': return e.r != null ? 2 * e.r : null;
    case 'x': return e.cx ?? e.x ?? e.x1 ?? null;
    case 'y': return e.cy ?? e.y ?? e.y1 ?? null;
    case 'layer': return e.layer;
    default: void doc; return null;
  }
}
function vpScale(lay) {
  const vps = (lay && lay.viewports) || [];
  const sc = [...new Set(vps.filter((v) => v.on !== false).map((v) => scaleLabel(v.scale)))];
  return sc.length === 1 ? sc[0] : sc.length ? 'As shown' : NOVALUE;
}
/** Value of one field. ctx: { doc, fileName, layout, now, find(id) }. */
export function fieldValue(code, ctx) {
  const { name, arg, prop, fmt } = code;
  const doc = ctx.doc || {}, lay = ctx.layout || null, sh = lay ? sheetOf(doc, lay) : null;
  switch (name.toLowerCase()) {
    case 'date': return formatDate(ctx.now || new Date(), fmt || 'yyyy-MM-dd');
    case 'title': case 'subject': case 'author': case 'keywords': case 'comments': { const v = (doc.props || {})[name.toLowerCase()]; return v == null || v === '' ? NOVALUE : String(v); }
    case 'customdp': { const c = (doc.props || {}).custom || {}, k = Object.keys(c).find((q) => q.toLowerCase() === String(arg || fmt || '').toLowerCase()); return k ? String(c[k]) : NOVALUE; }
    case 'filename': { const f = ctx.fileName || 'Drawing1.2dcad'; return /noext/i.test(fmt || '') ? f.replace(/\.[^.]*$/, '') : f; }
    case 'sheetnumber': return sh ? sh.number : NOVALUE;
    case 'sheettitle': return sh ? sh.title : NOVALUE;
    case 'sheetdescription': return sh ? sh.desc || '' : NOVALUE;
    case 'sheetrevision': return sh ? sh.rev || '' : NOVALUE;
    case 'sheetset': return (doc.sheetset && doc.sheetset.name) || fmt || NOVALUE; // the format text is the fallback
    case 'project': return (doc.sheetset && doc.sheetset.project) || fmt || NOVALUE;
    case 'sheetcount': return String(layoutsOf(doc).length);
    case 'scale': return lay ? vpScale(lay) : NOVALUE;
    case 'layout': return lay ? lay.name : 'Model';
    case 'object': {
      const e = ctx.find ? ctx.find(arg) : null;
      const v = objectValue(e, prop || 'Area', doc);
      if (v == null) return NOVALUE;
      if (typeof v !== 'number') return String(v);
      const dec = fmt != null && fmt !== '' && isFinite(+fmt) ? +fmt : 2;
      return v.toFixed(Math.max(0, Math.min(8, dec)));
    }
    default: return NOVALUE;
  }
}
export function parseCodes(src) {
  const out = []; FIELD_RE.lastIndex = 0; let m;
  while ((m = FIELD_RE.exec(src))) out.push({ raw: m[0], name: m[1], arg: m[2], prop: m[3], fmt: m[4] });
  return out;
}
export function evalText(src, ctx) {
  return String(src).replace(FIELD_RE, (raw, name, arg, prop, fmt) => fieldValue({ name, arg, prop, fmt }, ctx));
}
/** Ids an object's fields refer to. */
export function fieldRefs(src) { return parseCodes(src || '').filter((c) => c.name.toLowerCase() === 'object' && c.arg).map((c) => c.arg); }

/** Every entity list with the layout it belongs to: [{ ents, layout|null }] (working copy aware). */
export function fieldScopes(doc) {
  const out = [];
  const model = Array.isArray(doc._model) ? doc._model : doc._bedit ? doc._bedit.model : doc.ents;
  out.push({ ents: model, layout: null });
  for (const l of layoutsOf(doc)) out.push({ ents: l.ents === null ? doc.ents : l.ents || [], layout: l });
  return out;
}
/**
 * Re-evaluate fields (in place, replacing changed objects in their arrays). opts.ids limits to those objects;
 * opts.objectOnly re-evaluates only fields with Object codes. Returns the number of changed objects.
 */
export function updateFields(doc, opts = {}) {
  const scopes = fieldScopes(doc);
  let index = null; // built only when a field asks for another object (big drawings have few fields)
  const look = (id) => { if (!index) { index = new Map(); for (const s of scopes) for (const e of s.ents || []) index.set(e.id, e); } return index.get(id); };
  const ctx0 = { doc, fileName: opts.fileName, now: opts.now || new Date(), find: (id) => look(id) || (opts.find ? opts.find(id) : null) };
  let n = 0;
  for (const s of scopes) {
    const L = s.ents || [];
    for (let i = 0; i < L.length; i++) {
      const e = L[i];
      if (!e.fld || (e.type !== 'text' && e.type !== 'mtext' && e.type !== 'attdef')) continue;
      if (opts.ids && !opts.ids.has(e.id)) continue;
      if (opts.objectOnly && !/%<\s*Object\(/i.test(e.fld)) continue;
      const v = evalText(e.fld, { ...ctx0, layout: s.layout });
      if (v !== e.text) { L[i] = { ...e, text: v }; n++; }
    }
  }
  return n;
}
/** Make an object a field text: keeps the source, evaluates the value now. */
export function withField(e, src, ctx) { return { ...e, fld: src, text: evalText(src, ctx) }; }

// ------------------------------------------------------------------ data extraction / count
const realName = (doc, e) => {
  const b = doc.blocks && doc.blocks[e.block];
  if (e.dynBlock) return e.dynBlock;
  if (b && b.dynOf) return b.dynOf;
  return e.block;
};
const countable = (doc, e) => {
  if (e.type !== 'insert') return false;
  const b = doc.blocks && doc.blocks[e.block]; if (!b) return false;
  if (b.underlay) return false;
  const n = realName(doc, e);
  return !(n.startsWith('*') && !b.dynOf);
};
/** Block instances by name: Map name → ids (in the given objects). */
export function countBlocks(doc, ents) {
  const m = new Map();
  for (const e of ents || []) if (countable(doc, e)) { const n = realName(doc, e); if (!m.has(n)) m.set(n, []); m.get(n).push(e.id); }
  return new Map([...m.entries()].sort((a, b) => a[0].localeCompare(b[0])));
}
/**
 * Block / attribute extraction: rows grouped by name and identical attribute (and dynamic property) values.
 * opts: { blocks: names to include (null = all), attribs (default true), dyn (default true), layer (column) }.
 * Returns { cols:['Count','Name',...], rows:[[...]] }.
 */
export function extract(doc, ents, opts = {}) {
  const want = opts.blocks ? new Set(opts.blocks) : null;
  const tags = new Set(), props = new Set(), groups = new Map();
  const items = [];
  for (const e of ents || []) {
    if (!countable(doc, e)) continue;
    const name = realName(doc, e); if (want && !want.has(name)) continue;
    const at = {}; if (opts.attribs !== false) for (const a of e.attribs || []) { at[a.tag] = a.value; tags.add(a.tag); }
    const dp = {}; if (opts.dyn !== false && e.dyn) for (const [k, v] of Object.entries(e.dyn)) { dp[k] = Array.isArray(v) ? v.map((x) => +(+x).toFixed(4)).join(',') : typeof v === 'number' ? +v.toFixed(4) : v; props.add(k); }
    items.push({ name, at, dp, layer: e.layer });
  }
  const T = [...tags].sort(), Pp = [...props].sort();
  for (const it of items) {
    const row = [it.name, ...(opts.layer ? [it.layer] : []), ...T.map((t) => it.at[t] ?? ''), ...Pp.map((p) => (it.dp[p] ?? ''))];
    const key = JSON.stringify(row);
    if (!groups.has(key)) groups.set(key, { row, n: 0 }); groups.get(key).n++;
  }
  const rows = [...groups.values()].sort((a, b) => String(a.row[0]).localeCompare(String(b.row[0])) || JSON.stringify(a.row).localeCompare(JSON.stringify(b.row))).map((g) => [g.n, ...g.row]);
  return { cols: ['Count', 'Name', ...(opts.layer ? ['Layer'] : []), ...T, ...Pp], rows };
}
export function toCSV(data) {
  const q = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [data.cols, ...data.rows].map((r) => r.map(q).join(',')).join('\r\n') + '\r\n';
}
/** A table object (title row, header row, one row per extracted row). */
export function tableFrom(data, { x = 0, y = 0, title = 'Block Count', rowH = 7, colW = 30 } = {}) {
  const t = makeTable({ x, y, rows: Math.max(1, data.rows.length), cols: data.cols.length, rowH, colW, title: true, header: true });
  t.cells[0][0] = { text: title };
  data.cols.forEach((c, i) => { t.cells[1][i] = { text: String(c) }; });
  data.rows.forEach((r, ri) => r.forEach((v, ci) => { t.cells[2 + ri][ci] = { text: String(v ?? '') }; }));
  return t;
}
void G;
