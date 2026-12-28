// 2DCAD — round 16 pure helpers (sections 12-27 of GAPS.md): annotative scaling, LIST layout, purge lists,
// layer filter trees, -LAYER and -INSERT option data, rollover tips, the right-click modes, dimension picks,
// status bar defaults, plot fields, close-drawing choices and the group box. No DOM.
import * as G from './geom.js';
import * as BU from './bulge.js';
import * as AN from './annot.js';
import * as HT from './hatch.js';
import * as LT from './linetype.js';

const TAU = Math.PI * 2;
const f4 = (v) => (Math.abs(v) < 5e-5 ? 0 : v).toFixed(4);
const deg = (r) => (r * 180) / Math.PI;
const normA = (a) => ((a % TAU) + TAU) % TAU;

// ---------------------------------------------------------------- annotative scaling
export const SCALES = [['1:1', 1], ['1:2', 1 / 2], ['1:4', 1 / 4], ['1:5', 1 / 5], ['1:8', 1 / 8], ['1:10', 1 / 10], ['1:16', 1 / 16], ['1:20', 1 / 20], ['1:30', 1 / 30], ['1:40', 1 / 40], ['1:50', 1 / 50], ['1:100', 1 / 100], ['1:200', 1 / 200], ['1:500', 1 / 500], ['1:1000', 1 / 1000], ['2:1', 2], ['4:1', 4], ['8:1', 8], ['10:1', 10], ['100:1', 100]];
/** Ratio (paper / drawing units) of a scale name such as '1:50' or '2:1'; NaN when it isn't one. */
export function scaleRatio(name) {
  const m = /^\s*([\d.]+)\s*[:=]\s*([\d.]+)\s*$/.exec(String(name || '1:1'));
  if (!m) return NaN; const a = +m[1], b = +m[2]; return a > 0 && b > 0 ? a / b : NaN;
}
/** Name of a ratio (the list's name when it is one, else "1:n"). */
export function scaleName(r) { for (const [n, v] of SCALES) if (Math.abs(v - r) < v * 1e-9) return n; return r >= 1 ? `${+r.toFixed(4)}:1` : `1:${+(1 / r).toFixed(4)}`; }
/** Types that can be annotative. */
export const ANNO_TYPES = new Set(['text', 'mtext', 'attdef', 'dim', 'mleader', 'hatch', 'insert']);
/** The annotative object drawn k times its stored size (about its own insertion point). */
export function annoAt(e, k, doc = null) {
  if (!(k > 0) || Math.abs(k - 1) < 1e-12) return e;
  switch (e.type) {
    case 'text': case 'attdef': return { ...e, h: (e.h || 2.5) * k, ...(e.ax != null ? { ax: e.x + (e.ax - e.x) * k, ay: e.y + (e.ay - e.y) * k } : {}) };
    case 'mtext': return { ...e, h: (e.h || 2.5) * k, ...(e.w > 0 ? { w: e.w * k } : {}) };
    case 'dim': { const st = AN.dimStyleOf(doc, e); return { ...e, ov: { ...(e.ov || {}), dimscale: ((e.ov && e.ov.dimscale) || st.dimscale || 1) * k } }; }
    case 'mleader': return { ...e, h: (e.h || 2.5) * k, ...(e.arrow != null ? { arrow: e.arrow * k } : {}), ...(e.landing != null ? { landing: e.landing * k } : {}), ...(e.gap != null ? { gap: e.gap * k } : {}) };
    case 'hatch': return HT.isSolid(e) ? e : { ...e, scale: (e.scale || 1) * k };
    case 'insert': return { ...e, sx: (e.sx ?? 1) * k, sy: (e.sy ?? 1) * k };
    default: return e;
  }
}
/** Change of the annotation scale from r0 to r1: the factor model-space annotative objects grow by. */
export const annoFactor = (r0, r1) => (r0 > 0 && r1 > 0 ? r0 / r1 : 1);
/** Does an annotative object support the scale (by name)? Objects without a list support only 1:1. */
export function supportsScale(e, name) { const L = Array.isArray(e.ascales) && e.ascales.length ? e.ascales : ['1:1']; return L.includes(name || '1:1'); }
/** Add or remove a scale on an object's list (OBJECTSCALE). */
export function editScales(e, name, add) {
  const L = new Set(Array.isArray(e.ascales) && e.ascales.length ? e.ascales : ['1:1']);
  if (add) L.add(name); else if (L.size > 1) L.delete(name);
  return { ...e, ascales: [...L] };
}
/** Is the style annotative (text style, dimension style or multileader style object)? */
export const isAnnoStyle = (st) => !!(st && (st.annotative || st.anno));

// ---------------------------------------------------------------- LIST
const TYPE_TITLE = { line: 'LINE', circle: 'CIRCLE', arc: 'ARC', polyline: 'LWPOLYLINE', text: 'TEXT', mtext: 'MTEXT', dim: 'DIMENSION', insert: 'BLOCK REFERENCE', hatch: 'HATCH', ellipse: 'ELLIPSE', point: 'POINT', mleader: 'MULTILEADER', spline: 'SPLINE', xline: 'XLINE', ray: 'RAY', attdef: 'ATTRIBUTE DEFINITION', image: 'IMAGE', wipeout: 'WIPEOUT', region: 'REGION', table: 'TABLE', mline: 'MLINE' };
const pad = (s, n) => String(s).padStart(n);
const xyz = (label, x, y) => `${pad(label, 20)}  X=${pad(f4(x), 10)}  Y=${pad(f4(y), 10)}  Z=${pad(f4(0), 10)}`;
/** A stable hexadecimal stand-in when the written handle is not known. */
function hexHandle(id) { let h = 0; for (const ch of String(id || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return (0x100 + (h % 0xfff00)).toString(16).toUpperCase(); }
/** LIST lines for one object: type and layer, space, handle, then the type's own values (4 decimals, Z shown). */
export function listLines(e, doc, space = 'Model space', handle = null) {
  const out = [`${pad(TYPE_TITLE[e.type] || String(e.type).toUpperCase(), 20)}  Layer: "${e.layer ?? '0'}"`, `${pad('', 20)}  Space: ${space}`];
  if (e.color != null && e.color !== 256) out.push(`${pad('Color:', 20)}  ${e.color === 0 ? 'BYBLOCK' : e.color}`);
  if (e.ltype) out.push(`${pad('Linetype:', 20)}  "${e.ltype}"`);
  if (e.lw != null && e.lw !== -1) out.push(`${pad('Lineweight:', 20)}  ${LT.lwLabel(e.lw)}`);
  if (typeof e.transp === 'number') out.push(`${pad('Transparency:', 20)}  ${e.transp}`);
  out.push(`${pad('Handle =', 20)}  ${handle || hexHandle(e.id)}`);
  if (e.anno) out.push(`${pad('Annotative:', 20)}  Yes`, `${pad('Annotative scale:', 20)}  ${(e.ascales || ['1:1']).join(', ')}`);
  const L = (s) => out.push(s);
  switch (e.type) {
    case 'line': {
      const dx = e.x2 - e.x1, dy = e.y2 - e.y1;
      L(xyz('from point,', e.x1, e.y1)); L(xyz('to point,', e.x2, e.y2));
      L(`${pad('Length =', 20)}  ${f4(Math.hypot(dx, dy))},  Angle in XY Plane = ${+deg(normA(Math.atan2(dy, dx))).toFixed(4)}`);
      L(`${pad('Delta X =', 20)}  ${f4(dx)}, Delta Y = ${f4(dy)}, Delta Z = ${f4(0)}`); break;
    }
    case 'circle': L(xyz('center point,', e.cx, e.cy)); L(`${pad('radius', 20)}  ${f4(e.r)}`); L(`${pad('circumference', 20)}  ${f4(TAU * e.r)}`); L(`${pad('area', 20)}  ${f4(Math.PI * e.r * e.r)}`); break;
    case 'arc': {
      const sw = normA(e.a2 - e.a1) || TAU;
      L(xyz('center point,', e.cx, e.cy)); L(`${pad('radius', 20)}  ${f4(e.r)}`); L(`${pad('start angle', 20)}  ${+deg(normA(e.a1)).toFixed(4)}`); L(`${pad('end angle', 20)}  ${+deg(normA(e.a2)).toFixed(4)}`);
      L(`${pad('length', 20)}  ${f4(e.r * sw)}`); L(`${pad('total angle', 20)}  ${+deg(sw).toFixed(4)}`); break;
    }
    case 'polyline': {
      const P = e.pts || []; let len = 0;
      for (let i = 0; i < P.length - (e.closed ? 0 : 1); i++) { const a = P[i], b = P[(i + 1) % P.length]; len += BU.segLength ? BU.segLength(a, b, BU.bulgeOf(a)) : Math.hypot(b[0] - a[0], b[1] - a[1]); }
      L(`${pad(e.closed ? 'Closed' : 'Open', 20)}`); L(`${pad('Constant width', 20)}  ${f4(e.cw || 0)}`);
      if (e.closed) { const F = BU.flatPts(P, true); let A = 0; for (let i = 0; i < F.length; i++) { const a = F[i], b = F[(i + 1) % F.length]; A += a[0] * b[1] - b[0] * a[1]; } L(`${pad('area', 20)}  ${f4(Math.abs(A) / 2)}`); }
      L(`${pad(e.closed ? 'perimeter' : 'length', 20)}  ${f4(len)}`);
      for (const p of P.slice(0, 100)) { L(xyz('at point', p[0], p[1])); if (BU.bulgeOf(p)) L(`${pad('bulge', 20)}  ${f4(BU.bulgeOf(p))}`); }
      if (P.length > 100) L(`${pad('', 20)}  … ${P.length - 100} more vertices`);
      break;
    }
    case 'ellipse': { const A = BU.ellAxes(e); L(xyz('Center:', e.cx, e.cy)); L(`${pad('Major Axis:', 20)}  X=${pad(f4(e.mx), 10)}  Y=${pad(f4(e.my), 10)}`); L(`${pad('Minor Axis:', 20)}  ${f4(A.b)}`); L(`${pad('Radius Ratio:', 20)}  ${f4(e.ratio)}`); break; }
    case 'text': case 'attdef': {
      const ts = AN.textStyleOf(doc, e.style);
      L(`${pad('Style =', 20)}  "${ts.name}"`); L(`${pad('Font file =', 20)}  ${ts.font}`); L(`${pad('', 20)}  ${(AN.JUST_NAMES[AN.textJust(e)] || 'Left').toLowerCase()} point,`);
      L(xyz('', e.x, e.y)); L(`${pad('height', 20)}  ${f4(e.h || 2.5)}`); L(`${pad('text', 20)}  ${e.text ?? e.tag ?? ''}`); L(`${pad('rotation angle', 20)}  ${+deg(normA(e.rot || 0)).toFixed(4)}`);
      L(`${pad('width scale factor', 20)}  ${f4(e.width || ts.width || 1)}`); L(`${pad('obliquing angle', 20)}  ${+deg(e.oblique || 0).toFixed(4)}`); break;
    }
    case 'mtext': L(xyz('Location:', e.x, e.y)); L(`${pad('Width:', 20)}  ${f4(e.w || 0)}`); L(`${pad('Normal:', 20)}  X=0.0000  Y=0.0000  Z=1.0000`); L(`${pad('Rotation:', 20)}  ${+deg(e.rot || 0).toFixed(4)}`); L(`${pad('Text style:', 20)}  "${AN.textStyleOf(doc, e.style).name}"`); L(`${pad('Text height:', 20)}  ${f4(e.h || 2.5)}`); L(`${pad('Contents:', 20)}  ${AN.mtextPlain(e.text)}`); break;
    case 'insert': L(`${pad('Block Name:', 20)}  "${e.block}"`); L(xyz('at point,', e.x, e.y)); L(`${pad('X scale factor:', 20)}  ${f4(e.sx ?? 1)}`); L(`${pad('Y scale factor:', 20)}  ${f4(e.sy ?? 1)}`); L(`${pad('rotation angle:', 20)}  ${+deg(normA(e.rot || 0)).toFixed(4)}`); L(`${pad('Z scale factor:', 20)}  ${f4(1)}`); for (const a of e.attribs || []) L(`${pad('ATTRIBUTE', 20)}  Tag: ${a.tag}  Value: ${a.value}`); break;
    case 'dim': {
      let m = NaN; try { m = G.measure(e); } catch { /* */ }
      L(`${pad('type:', 20)}  ${String(e.kind || 'linear').toUpperCase()}`); for (const k of ['p1', 'p2', 'p3']) if (Array.isArray(e[k])) L(xyz(`${k === 'p3' ? 'dim line point' : k === 'p1' ? '1st ext line' : '2nd ext line'},`, e[k][0], e[k][1]));
      L(`${pad('measurement:', 20)}  ${f4(m)}`); L(`${pad('default text', 20)}  ${e.text == null ? 'yes' : `no ("${e.text}")`}`); L(`${pad('dimension style:', 20)}  "${e.style || 'Standard'}"`); break;
    }
    case 'hatch': { let a = NaN; try { a = HT.hatchArea(e.loops); } catch { /* */ } L(`${pad('Hatch pattern', 20)}  ${e.pattern || 'SOLID'}`); L(`${pad('Hatch angle', 20)}  ${+deg(e.angle || 0).toFixed(4)}`); L(`${pad('Hatch scale', 20)}  ${f4(e.scale ?? 1)}`); L(`${pad('Associative', 20)}  ${e.assoc === false ? 'No' : 'Yes'}`); L(`${pad('Area', 20)}  ${f4(a)}`); break; }
    case 'point': L(xyz('at point', e.x, e.y)); break;
    default: break;
  }
  return out;
}

// ---------------------------------------------------------------- PURGE
/** What can be purged: [{ kind, name }] plus counts of zero-length geometry and empty text, and what is in use (with a reason). */
export function purgeInfo(doc) {
  const used = { layers: new Set(['0', 'DEFPOINTS', String(doc.current || '0').toUpperCase()]), blocks: new Set(), dim: new Set(['STANDARD']), ts: new Set(['STANDARD']), lt: new Set(['CONTINUOUS', 'BYLAYER', 'BYBLOCK']), ml: new Set(['STANDARD']), tb: new Set(['STANDARD']), mls: new Set(['STANDARD']) };
  const walk = (ents) => { for (const e of ents || []) {
    if (!e) continue; used.layers.add(String(e.layer ?? '0').toUpperCase());
    if (e.type === 'insert') { used.blocks.add(e.block); if (e.dynBlock) used.blocks.add(e.dynBlock); }
    if (e.type === 'dim') used.dim.add(String(e.style || 'Standard').toUpperCase());
    if ((e.type === 'text' || e.type === 'mtext' || e.type === 'attdef' || e.type === 'mleader') && e.style) used.ts.add(String(e.style).toUpperCase());
    if (e.ltype) used.lt.add(String(e.ltype).toUpperCase());
    if (e.type === 'mline' && e.style) used.ml.add(String(e.style).toUpperCase());
    if (e.type === 'table' && e.style) used.tb.add(String(e.style).toUpperCase());
    if (e.type === 'mleader' && e.mlstyle) used.mls.add(String(e.mlstyle).toUpperCase());
  } };
  walk(doc.ents); if (Array.isArray(doc._model)) walk(doc._model); for (const L of doc.layouts || []) walk(L.ents); for (const b of Object.values(doc.blocks || {})) walk(b.ents);
  for (const l of doc.layers || []) if (l.ltype) used.lt.add(String(l.ltype).toUpperCase());
  for (const s of Object.values(doc.dimStyles || {})) if (s.txsty) used.ts.add(String(s.txsty).toUpperCase());
  if (doc.cdimstyle) used.dim.add(String(doc.cdimstyle).toUpperCase()); if (doc.ctextstyle) used.ts.add(String(doc.ctextstyle).toUpperCase()); if (doc.celtype) used.lt.add(String(doc.celtype).toUpperCase());
  if (doc.cmleaderstyle) used.mls.add(String(doc.cmleaderstyle).toUpperCase());
  const items = [], kept = [];
  const put = (kind, name, inUse, why) => (inUse ? kept : items).push({ kind, name, ...(inUse ? { why } : {}) });
  for (const n of Object.keys(doc.blocks || {})) { if (n.startsWith('*')) continue; const b = doc.blocks[n]; put('Blocks', n, used.blocks.has(n) || b.xref || b.dep, b.xref ? 'external reference' : 'inserted in the drawing'); }
  for (const l of doc.layers || []) put('Layers', l.name, used.layers.has(l.name.toUpperCase()) || l.xref, l.name === '0' || /^defpoints$/i.test(l.name) ? 'always kept' : l.name === doc.current ? 'current layer' : 'objects on it');
  for (const n of Object.keys(doc.dimStyles || {})) put('Dimension styles', n, used.dim.has(n.toUpperCase()), n.toUpperCase() === 'STANDARD' ? 'always kept' : 'used or current');
  for (const n of Object.keys(doc.textStyles || {})) put('Text styles', n, used.ts.has(n.toUpperCase()), n.toUpperCase() === 'STANDARD' ? 'always kept' : 'used or current');
  for (const n of Object.keys(doc.linetypes || {})) put('Linetypes', n, used.lt.has(n.toUpperCase()), n.toUpperCase() === 'CONTINUOUS' ? 'always kept' : 'used by objects or layers');
  for (const n of Object.keys(doc.mlstyles || {})) put('Multiline styles', n, used.ml.has(n.toUpperCase()), 'used');
  for (const n of Object.keys(doc.mleaderStyles || {})) put('Multileader styles', n, used.mls.has(n.toUpperCase()), 'used or current');
  for (const n of Object.keys(doc.tableStyles || {})) put('Table styles', n, used.tb.has(n.toUpperCase()), 'used');
  for (const g of doc.groups || []) put('Groups', g.name, (g.ids || []).length > 0, 'has members');
  const zero = (doc.ents || []).filter((e) => (e.type === 'line' && Math.hypot(e.x2 - e.x1, e.y2 - e.y1) < 1e-12) || ((e.type === 'circle' || e.type === 'arc') && !(e.r > 1e-12)) || (e.type === 'polyline' && (e.pts || []).length < 2)).map((e) => e.id);
  const empty = (doc.ents || []).filter((e) => (e.type === 'text' || e.type === 'mtext') && !String(e.text ?? '').replace(/\\P|\s/g, '')).map((e) => e.id);
  return { items, kept, zero, empty };
}
/** Remove the chosen items from a drawing (mutates). nested: repeat while purging freed more. → names removed */
export function applyPurge(doc, chosen, nested = false) {
  const done = [];
  const key = { Blocks: 'blocks', 'Dimension styles': 'dimStyles', 'Text styles': 'textStyles', Linetypes: 'linetypes', 'Multiline styles': 'mlstyles', 'Multileader styles': 'mleaderStyles', 'Table styles': 'tableStyles' };
  let list = chosen;
  for (let pass = 0; pass < 10 && list.length; pass++) {
    for (const it of list) {
      if (it.kind === 'Layers') doc.layers = doc.layers.filter((l) => l.name !== it.name);
      else if (it.kind === 'Groups') doc.groups = (doc.groups || []).filter((g) => g.name !== it.name);
      else if (key[it.kind] && doc[key[it.kind]]) { const o = { ...doc[key[it.kind]] }; delete o[it.name]; doc[key[it.kind]] = o; }
      done.push(`${it.kind}: ${it.name}`);
    }
    if (!nested) break;
    const again = purgeInfo(doc).items.filter((x) => chosen.some((c) => c.kind === x.kind)); list = again;
  }
  return done;
}

// ---------------------------------------------------------------- layer filter tree
/** Does a layer pass a property filter { name?, color?, ltype?, on?, frozen?, locked?, plot? }? '*' and '?' wildcards in text. */
export function layerPasses(L, f, used) {
  const wild = (pat, v) => !pat || new RegExp(`^${String(pat).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i').test(String(v ?? ''));
  if (!f) return true;
  if (f.used && used && !used.has(L.name.toUpperCase())) return false;
  if (!wild(f.name, L.name)) return false;
  if (f.color != null && f.color !== '' && +f.color !== L.color) return false;
  if (f.ltype && !wild(f.ltype, L.ltype || 'Continuous')) return false;
  if (f.on != null && f.on !== '' && (L.visible !== false) !== !!f.on) return false;
  if (f.frozen != null && f.frozen !== '' && !!L.frozen !== !!f.frozen) return false;
  if (f.locked != null && f.locked !== '' && !!L.locked !== !!f.locked) return false;
  if (f.plot != null && f.plot !== '' && (L.plot !== false) !== !!f.plot) return false;
  return true;
}
/** Layers a filter node shows: 'all', 'used', a property filter or a group filter ({ layers:[…] }); invert flips it. */
export function filterLayers(doc, node, invert = false) {
  const used = new Set(); const walk = (ents) => { for (const e of ents || []) if (e) used.add(String(e.layer ?? '0').toUpperCase()); };
  walk(doc.ents); for (const L of doc.layouts || []) walk(L.ents); for (const b of Object.values(doc.blocks || {})) walk(b.ents);
  const test = (L) => {
    if (!node || node === 'all') return true;
    if (node === 'used') return used.has(L.name.toUpperCase());
    if (Array.isArray(node.layers)) return node.layers.some((n) => n.toUpperCase() === L.name.toUpperCase());
    return layerPasses(L, node.props || node, used);
  };
  return (doc.layers || []).filter((L) => test(L) !== !!invert).map((L) => L.name);
}

// ---------------------------------------------------------------- rollover tips, right-click modes
/** Rollover tip lines for an object (ROLLOVERTIPS): type, color, layer, linetype. */
export function rolloverLines(e, doc) {
  const L = (doc.layers || []).find((l) => l.name === e.layer);
  const col = e.color == null || e.color === 256 ? 'ByLayer' : e.color === 0 ? 'ByBlock' : String(e.color);
  const title = { line: 'Line', circle: 'Circle', arc: 'Arc', polyline: 'Polyline', text: 'Text', mtext: 'MText', dim: 'Dimension', insert: 'Block Reference', hatch: 'Hatch', ellipse: 'Ellipse', point: 'Point', mleader: 'Multileader' }[e.type] || e.type;
  const out = [title, `Color  ${col}${col === 'ByLayer' && L ? ` (${L.color})` : ''}`, `Layer  ${e.layer ?? '0'}`, `Linetype  ${e.ltype || 'ByLayer'}`];
  if (e.type === 'insert') out.splice(1, 0, `Name  ${e.block}`);
  return out;
}
/** Right-click customization: what a right click does, by mode ('default' | 'edit' | 'command'). */
export const RC_DEFAULTS = { timeSensitive: false, holdMs: 250, default: 'menu', edit: 'menu', command: 'menu' };
/** With time-sensitive right-click: a quick click repeats / enters, a longer press shows the menu. */
export function rcAction(cfg, mode, heldMs) {
  const c = { ...RC_DEFAULTS, ...(cfg || {}) };
  if (c.timeSensitive) return heldMs >= (c.holdMs || 250) ? 'menu' : mode === 'default' ? 'repeat' : 'enter';
  const v = c[mode] || 'menu';
  return v === 'repeat' ? (mode === 'default' ? 'repeat' : 'enter') : v;
}

// ---------------------------------------------------------------- dimensions from a picked object
/** Extension line origins for DIMLINEAR / DIMALIGNED <select object>: line ends, arc ends, a circle's diameter, a polyline segment. */
export function dimPickOrigins(e, pt) {
  switch (e.type) {
    case 'line': return [[e.x1, e.y1], [e.x2, e.y2]];
    case 'arc': return [[e.cx + e.r * Math.cos(e.a1), e.cy + e.r * Math.sin(e.a1)], [e.cx + e.r * Math.cos(e.a2), e.cy + e.r * Math.sin(e.a2)]];
    case 'circle': { const a = pt ? Math.atan2(pt[1] - e.cy, pt[0] - e.cx) : 0, c = Math.cos(a), s = Math.sin(a); return [[e.cx - e.r * c, e.cy - e.r * s], [e.cx + e.r * c, e.cy + e.r * s]]; }
    case 'polyline': {
      const P = e.pts || []; if (P.length < 2) return null;
      let best = 0, bd = Infinity;
      for (let i = 0; i < P.length - (e.closed ? 0 : 1); i++) { const a = P[i], b = P[(i + 1) % P.length]; const d = pt ? G.distPointSeg ? G.distPointSeg(pt, a, b) : segD(pt, a, b) : i; if (d < bd) { bd = d; best = i; } }
      return [P[best].slice(0, 2), P[(best + 1) % P.length].slice(0, 2)];
    }
    default: return null;
  }
}
function segD(p, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); }

// ---------------------------------------------------------------- status bar, options, plot
/** Status bar buttons shown by default (the rest wait in the customization menu), as AutoCAD ships its 2D drafting workspace. */
export const STATUS_HIDDEN_DEFAULT = ['dyn', 'lw', 'transp', 'selcycle', 'units', 'qp', 'infer', 'snapunit', 'locks', 'clean', 'annomon', 'iso3d', 'gizmo', 'hw', 'coords'];
/** Drawing window color elements per context (Options > Display > Colors). */
export const COLOR_CONTEXTS = ['2D model space', 'Sheet / layout', 'Block editor', 'Command line', 'Print preview'];
export const COLOR_ELEMENTS = [['bg', 'Uniform background', '#212830'], ['cross', 'Crosshairs', '#ffffff'], ['gridMajor', 'Grid major lines', '#3a4450'], ['gridMinor', 'Grid minor lines', '#2a323c'], ['gridAxis', 'Grid axis lines', '#4a5866'], ['marker', 'Autosnap marker', '#45f545'], ['track', 'Drafting tool tip / tracking vector', '#7fd1ff'], ['tipBg', 'Drafting tool tip background', '#2b333d'], ['dynTip', 'Dynamic input tool tip', '#e6edf3'], ['selArea', 'Window selection area', '#3b6fb0'], ['crossArea', 'Crossing selection area', '#3aa36b']];
export function defaultColors() { const o = {}; for (const c of COLOR_CONTEXTS) { o[c] = {}; for (const [k, , v] of COLOR_ELEMENTS) o[c][k] = c === 'Sheet / layout' && k === 'bg' ? '#ffffff' : c === 'Sheet / layout' && k === 'cross' ? '#000000' : v; } return o; }
/** Plot fields AutoCAD keeps on the plot dialog beyond paper / area / scale. */
export const PLOT_FIELDS = { copies: 1, toFile: false, background: false, plotTransparency: false, paperspaceLast: false, hidePaperspace: false, stamp: false, saveToLayout: false, upsideDown: false };
/** The three answers to "Save changes to …?". */
export const CLOSE_CHOICES = ['Yes', 'No', 'Cancel'];

// ---------------------------------------------------------------- groups
/** One box round a group's members (GROUPDISPLAYMODE 2) and the grip at its center. */
export function groupBox(boxes) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of boxes) if (b) { x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]); }
  return isFinite(x0) ? { box: [x0, y0, x1, y1], grip: [(x0 + x1) / 2, (y0 + y1) / 2] } : null;
}

// ---------------------------------------------------------------- -LAYER helpers
export const LAYER_OPTS = ['?', 'Make', 'Set', 'New', 'Rename', 'ON', 'OFF', 'Color', 'Ltype', 'LWeight', 'TRansparency', 'MATerial', 'Plot', 'Freeze', 'Thaw', 'LOck', 'Unlock', 'stAte', 'Description', 'rEconcile'];
/** Layer names matched by a typed list ("a,b*,?c"). */
export function matchLayers(doc, list) {
  const pats = String(list || '').split(',').map((s) => s.trim()).filter(Boolean).map((p) => new RegExp(`^${p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i'));
  return (doc.layers || []).filter((L) => pats.some((r) => r.test(L.name))).map((L) => L.name);
}
/** A saved layer state: the properties of every layer. */
export function captureState(doc) { return (doc.layers || []).map((L) => ({ name: L.name, visible: L.visible !== false, frozen: !!L.frozen, locked: !!L.locked, color: L.color, ltype: L.ltype, lw: L.lw, plot: L.plot !== false, transp: L.transp })); }
export function restoreState(doc, st) {
  const m = new Map(st.map((s) => [s.name.toUpperCase(), s]));
  doc.layers = doc.layers.map((L) => { const s = m.get(L.name.toUpperCase()); if (!s) return L; const n = { ...L, visible: s.visible, frozen: s.frozen, locked: s.locked, color: s.color, plot: s.plot }; for (const k of ['ltype', 'lw', 'transp']) { if (s[k] == null) delete n[k]; else n[k] = s[k]; } if (!n.frozen) delete n.frozen; if (!n.locked) delete n.locked; if (n.plot) delete n.plot; return n; });
}

// ---------------------------------------------------------------- QLEADER
export const QLEADER_DEFAULT = { annot: 'mtext', ltyp: 'straight', arrow: 'closed', maxpts: 3, ang1: 'any', ang2: 'any', width: 0, promptWidth: true, alwaysLeft: false, underline: false, reuse: 'none' };
/** Snap a leader point to the angle constraint (deg list 'any' | 90 | 45 | 30 | 15 | 'horizontal'). */
export function constrainLeader(a, b, c) {
  if (!c || c === 'any') return b;
  const v = [b[0] - a[0], b[1] - a[1]], L = Math.hypot(v[0], v[1]); if (!L) return b;
  if (c === 'horizontal') return [b[0], a[1]];
  const step = (+c * Math.PI) / 180, t = Math.round(Math.atan2(v[1], v[0]) / step) * step;
  return [a[0] + L * Math.cos(t), a[1] + L * Math.sin(t)];
}

// ---------------------------------------------------------------- stroke font (SHX-like names)
/** SHX font names that draw with our single-stroke font and its metrics (width of a capital, in text heights). */
export const STROKE_FONTS = { txt: 0.86, simplex: 0.76, romans: 0.76, romand: 0.78, isocp: 0.7, isocp2: 0.7, isoct: 0.7, iso: 0.7, monotxt: 1.0, complex: 0.8, italic: 0.76, gothice: 0.85, scripts: 0.78, gdt: 0.76 };
export function strokeFontOf(font) { const k = String(font || '').toLowerCase().replace(/\.shx$/, ''); return Object.prototype.hasOwnProperty.call(STROKE_FONTS, k) ? k : null; }

// ---------------------------------------------------------------- the round 16 system variables [name, default, type, saved-in, description]
export const VAR_DEFS16 = [
  ['TEXTEDITMODE', 0, 'int', 'user', 'TEXTEDIT keeps asking for objects (0) or edits one (1)'], ['DIMLAYER', '.', 'str', 'drawing', 'Layer for new dimensions ("." = the current layer)'],
  ['ANNOAUTOSCALE', -4, 'int', 'user', 'A new annotation scale is added to annotative objects (1-4 on, negative off)'], ['ANNOALLVISIBLE', 1, 'int', 'drawing', 'Annotative objects without the current scale are shown (1) or hidden (0)'],
  ['SELECTIONANNODISPLAY', 1, 'int', 'user', 'Other scale representations of a selected annotative object are shown faded (1)'], ['ANNOMONITOR', -2, 'int', 'user', 'Annotation monitor flags dimensions that lost their objects (1-2 on)'],
  ['ROLLOVERTIPS', 1, 'int', 'user', 'Hovering an object shows its color, layer and linetype (1)'], ['GROUPDISPLAYMODE', 2, 'int', 'user', 'A selected group shows grips on every object (0), one center grip (1) or a box with a center grip (2)'],
  ['SHORTCUTMENU', 11, 'int', 'user', 'Right-click menus in default, edit and command modes (bits 1, 2, 8; 16 = time-sensitive)'], ['SHORTCUTMENUDURATION', 250, 'int', 'user', 'Milliseconds a right button is held to show the menu (time-sensitive right-click)'],
  ['HPSEPARATE', 0, 'int', 'drawing', 'HATCH makes one hatch for all areas (0) or one per area (1)'], ['HPANNOTATIVE', 0, 'int', 'drawing', 'New hatches are annotative (1)'],
  ['PLOTTRANSPARENCYOVERRIDE', 1, 'int', 'user', 'Transparency is plotted: 0 never, 1 as the page setup says, 2 always'], ['READONLY', 0, 'int', 'read-only', 'The drawing was opened read-only (1)'],
  ['TOOLTIPS', 1, 'int', 'user', 'Tooltips on the ribbon and the status bar (1)'],
  ['CANNOSCALE', '1:1', 'str', 'drawing', 'Current annotation scale (model space)'],
];
export const RANGES16 = { TEXTEDITMODE: [0, 1], ANNOAUTOSCALE: [-4, 4], ANNOALLVISIBLE: [0, 1], SELECTIONANNODISPLAY: [0, 1], ANNOMONITOR: [-2, 2], ROLLOVERTIPS: [0, 1], GROUPDISPLAYMODE: [0, 2], SHORTCUTMENU: [0, 31], SHORTCUTMENUDURATION: [100, 10000], HPSEPARATE: [0, 1], HPANNOTATIVE: [0, 1], PLOTTRANSPARENCYOVERRIDE: [0, 2], TOOLTIPS: [0, 1] };
