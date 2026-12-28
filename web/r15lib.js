// 2DCAD — round 15 pure helpers (no DOM): the calculator, renaming named objects, the drawing audit, a small zip
// writer, learned command corrections, feature control frames, center marks and lines, JOIN that keeps the object
// type, TEXTALIGN, CHANGE, layer-previous snapshots, select-option names and the extra system variables.
import * as G from './geom.js';

const TAU = Math.PI * 2;
const hyp = Math.hypot;
const normA = (a) => { a %= TAU; if (a < 0) a += TAU; return a; };

// ---------------------------------------------------------------- calculator ('CAL and QuickCalc)
/** Evaluate an arithmetic expression: numbers, + - * / ^, ( ), [x,y] vectors, functions and constants, named variables.
 * Angles of sin/cos/tan are degrees (as the calculator users expect); r2d / d2r convert. → number | [x,y]; throws on error. */
export function calc(src, vars = {}) {
  const s = String(src); let i = 0;
  const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const err = (m) => { throw new Error(m || `Can't read the expression at "${s.slice(i, i + 8)}".`); };
  const isV = (v) => Array.isArray(v);
  const op = (a, b, o) => {
    if (isV(a) || isV(b)) {
      if (o === '+' || o === '-') { if (!isV(a) || !isV(b)) err('A vector can only be added to a vector.'); return o === '+' ? [a[0] + b[0], a[1] + b[1]] : [a[0] - b[0], a[1] - b[1]]; }
      if (o === '*') { if (isV(a) && isV(b)) return a[0] * b[0] + a[1] * b[1]; const k = isV(a) ? b : a, v = isV(a) ? a : b; return [v[0] * k, v[1] * k]; }
      if (o === '/') { if (isV(b)) err('Can\'t divide by a vector.'); return [a[0] / b, a[1] / b]; }
      err('A vector can\'t be raised to a power.');
    }
    return o === '+' ? a + b : o === '-' ? a - b : o === '*' ? a * b : o === '/' ? a / b : Math.pow(a, b);
  };
  const D = Math.PI / 180;
  const FN = { sin: (x) => Math.sin(x * D), cos: (x) => Math.cos(x * D), tan: (x) => Math.tan(x * D), asin: (x) => Math.asin(x) / D, acos: (x) => Math.acos(x) / D, atan: (x) => Math.atan(x) / D,
    sqrt: Math.sqrt, sqr: (x) => x * x, abs: (x) => (isV(x) ? hyp(x[0], x[1]) : Math.abs(x)), ln: Math.log, log: Math.log10, exp: Math.exp, exp10: (x) => Math.pow(10, x), round: Math.round,
    trunc: Math.trunc, r2d: (x) => x / D, d2r: (x) => x * D, abs2: (x) => x };
  const CONST = { pi: Math.PI, e: Math.E };
  function prim() {
    ws();
    if (s[i] === '(') { i++; const v = expr(); ws(); if (s[i] !== ')') err('A closing bracket is missing.'); i++; return v; }
    if (s[i] === '[') { i++; const a = expr(); ws(); if (s[i] !== ',') err('A vector is written [x,y].'); i++; const b = expr(); ws(); if (s[i] !== ']') err('A vector is written [x,y].'); i++; if (isV(a) || isV(b)) err(); return [a, b]; }
    if (s[i] === '-' || s[i] === '+') { const sg = s[i++]; const v = pow(); return sg === '-' ? (isV(v) ? [-v[0], -v[1]] : -v) : v; }
    const m = /^(\d+\.?\d*|\.\d+)(e[-+]?\d+)?/i.exec(s.slice(i));
    if (m) { i += m[0].length; return parseFloat(m[0]); }
    const w = /^[A-Za-z_][A-Za-z_0-9]*/.exec(s.slice(i));
    if (w) {
      i += w[0].length; const k = w[0].toLowerCase(); ws();
      if (FN[k] && s[i] === '(') { i++; const v = expr(); ws(); if (s[i] !== ')') err('A closing bracket is missing.'); i++; return FN[k](v); }
      if (k in CONST) return CONST[k];
      const vk = Object.keys(vars).find((q) => q.toLowerCase() === k); if (vk !== undefined) return vars[vk];
      err(`Unknown name "${w[0]}".`);
    }
    err();
  }
  function pow() { let a = prim(); ws(); while (s[i] === '^') { i++; const b = prim(); a = op(a, b, '^'); ws(); } return a; }
  function term() { let a = pow(); ws(); while (s[i] === '*' || s[i] === '/') { const o = s[i++]; a = op(a, pow(), o); ws(); } return a; }
  function expr() { let a = term(); ws(); while (s[i] === '+' || s[i] === '-') { const o = s[i++]; a = op(a, term(), o); ws(); } return a; }
  const v = expr(); ws(); if (i < s.length) err();
  if (isV(v) ? !(isFinite(v[0]) && isFinite(v[1])) : !isFinite(v)) err('The result is not a finite number.');
  return v;
}
export const showCalc = (v) => { const f = (x) => { const t = Number(x).toFixed(8).replace(/0+$/, '').replace(/\.$/, ''); return t === '-0' ? '0' : t; }; return Array.isArray(v) ? `[${f(v[0])},${f(v[1])}]` : f(v); };

// ---------------------------------------------------------------- RENAME (named objects)
export const RENAME_TYPES = [['Block', 'blocks'], ['Dimstyle', 'dimstyles'], ['LAyer', 'layers'], ['LType', 'linetypes'], ['Style', 'textstyles'], ['Tablestyle', 'tablestyles'], ['Mlinestyle', 'mlstyles'], ['VIew', 'views'], ['Layout', 'layouts'], ['Group', 'groups']];
/** Names of one kind, as the RENAME list shows them. */
export function namesOf(doc, kind) {
  switch (kind) {
    case 'blocks': return Object.keys(doc.blocks || {}).filter((n) => !n.startsWith('*') && !doc.blocks[n].xref);
    case 'dimstyles': return Object.keys(doc.dimStyles || {});
    case 'layers': return (doc.layers || []).map((l) => l.name);
    case 'linetypes': return Object.keys(doc.linetypes || {}).filter((n) => !/^(bylayer|byblock|continuous)$/i.test(n));
    case 'textstyles': return Object.keys(doc.textStyles || {});
    case 'tablestyles': return Object.keys(doc.tableStyles || {});
    case 'mlstyles': return Object.keys(doc.mlstyles || {});
    case 'views': return (doc.views || []).map((v) => v.name);
    case 'layouts': return (doc.layouts || []).map((l) => l.name);
    case 'groups': return (doc.groups || []).map((g) => g.name);
  }
  return [];
}
const FIXED = { layers: ['0', 'Defpoints'], textstyles: [], dimstyles: [], linetypes: [] };
function eachEntList(doc, f) {
  f(doc.ents || []);
  if (Array.isArray(doc._model)) f(doc._model);
  for (const L of doc.layouts || []) if (Array.isArray(L.ents)) f(L.ents);
  for (const b of Object.values(doc.blocks || {})) if (Array.isArray(b.ents)) f(b.ents);
}
/** Rename a named object and every reference to it. Returns '' or a message why not. Mutates doc. */
export function renameNamed(doc, kind, from, to) {
  to = String(to || '').trim();
  if (!to) return 'The new name is empty.';
  if (/[<>/\\":;?*|,=`]/.test(to)) return `"${to}" holds a character a name can't have.`;
  const list = namesOf(doc, kind), real = list.find((n) => n.toLowerCase() === String(from).toLowerCase());
  if (!real) return `"${from}" not found.`;
  if ((FIXED[kind] || []).some((n) => n.toLowerCase() === real.toLowerCase())) return `"${real}" can't be renamed.`;
  if (kind === 'layouts' && /^model$/i.test(to)) return '"Model" is kept for model space.';
  if (list.some((n) => n.toLowerCase() === to.toLowerCase() && n !== real)) return `"${to}" already exists.`;
  const sw = (v) => (v === real ? to : v);
  const renameKey = (obj) => { if (!obj || !(real in obj)) return obj; const o = {}; for (const [k, v] of Object.entries(obj)) o[k === real ? to : k] = v; return o; };
  switch (kind) {
    case 'layers':
      doc.layers = doc.layers.map((l) => (l.name === real ? { ...l, name: to } : l)); if (doc.current === real) doc.current = to;
      eachEntList(doc, (L) => { for (const e of L) if (e.layer === real) e.layer = to; });
      for (const L of doc.layouts || []) for (const v of L.viewports || []) { if (Array.isArray(v.frozenLayers)) v.frozenLayers = v.frozenLayers.map(sw); if (v.layerOverrides) v.layerOverrides = renameKey(v.layerOverrides); }
      break;
    case 'blocks':
      doc.blocks = renameKey(doc.blocks);
      eachEntList(doc, (L) => { for (const e of L) { if (e.type === 'insert' && e.block === real) e.block = to; if (e.dynBlock === real) e.dynBlock = to; } });
      break;
    case 'dimstyles':
      doc.dimStyles = renameKey(doc.dimStyles); if (doc.cdimstyle === real) doc.cdimstyle = to;
      eachEntList(doc, (L) => { for (const e of L) if ((e.type === 'dim') && e.style === real) e.style = to; });
      break;
    case 'linetypes':
      doc.linetypes = renameKey(doc.linetypes); if (doc.celtype === real) doc.celtype = to;
      doc.layers = doc.layers.map((l) => (l.ltype === real ? { ...l, ltype: to } : l));
      eachEntList(doc, (L) => { for (const e of L) if (e.ltype === real) e.ltype = to; });
      break;
    case 'textstyles':
      doc.textStyles = renameKey(doc.textStyles); if (doc.ctextstyle === real) doc.ctextstyle = to;
      eachEntList(doc, (L) => { for (const e of L) if (e.style === real && e.type !== 'dim' && e.type !== 'mline') e.style = to; });
      for (const s of Object.values(doc.dimStyles || {})) if (s.txsty === real) s.txsty = to;
      break;
    case 'tablestyles':
      doc.tableStyles = renameKey(doc.tableStyles); if (doc.ctablestyle === real) doc.ctablestyle = to;
      eachEntList(doc, (L) => { for (const e of L) if (e.type === 'table' && e.style === real) e.style = to; });
      break;
    case 'mlstyles':
      doc.mlstyles = renameKey(doc.mlstyles); if (doc.cmlstyle === real) doc.cmlstyle = to;
      eachEntList(doc, (L) => { for (const e of L) if (e.type === 'mline' && e.style === real) e.style = to; });
      break;
    case 'views': doc.views = doc.views.map((v) => (v.name === real ? { ...v, name: to } : v)); break;
    case 'layouts': doc.layouts = doc.layouts.map((l) => (l.name === real ? { ...l, name: to } : l)); if (doc.activeSpace === real) doc.activeSpace = to; break;
    case 'groups': doc.groups = doc.groups.map((g) => (g.name === real ? { ...g, name: to } : g)); break;
    default: return 'That kind of object can\'t be renamed.';
  }
  return '';
}

// ---------------------------------------------------------------- AUDIT / RECOVER
const KNOWN = new Set(['line', 'circle', 'arc', 'polyline', 'ellipse', 'text', 'mtext', 'dim', 'insert', 'hatch', 'mleader', 'point', 'xline', 'ray', 'table', 'mline', 'region', 'wipeout', 'image', 'attdef', 'leader', 'solid', 'spline', 'underlay', 'tolerance', 'ole', 'pdf']);
const finite = (...v) => v.every((x) => typeof x === 'number' && isFinite(x));
/** Check the drawing; with fix, repair what can be repaired. → { found, fixed, lines: [text] } */
export function audit(doc, fix) {
  const lines = []; let found = 0, fixed = 0;
  const note = (t, did) => { found++; if (did) fixed++; lines.push(`${t}${did ? '  (fixed)' : ''}`); };
  if (!Array.isArray(doc.layers)) { note('The layer table is missing.', fix); if (fix) doc.layers = []; }
  if (!doc.layers.some((l) => l.name === '0')) { note('Layer "0" is missing.', fix); if (fix) doc.layers.unshift({ name: '0', color: 7, visible: true, locked: false }); }
  const seen = new Set();
  for (const l of doc.layers) {
    if (!l || !l.name) { note('A layer has no name.', fix); continue; }
    if (seen.has(l.name.toLowerCase())) note(`Layer "${l.name}" appears twice.`, fix); seen.add(l.name.toLowerCase());
    if (!(l.color >= 1 && l.color <= 255) && l.tc == null) { note(`Layer "${l.name}" has color ${l.color}.`, fix); if (fix) l.color = 7; }
  }
  if (fix) { const s2 = new Set(); doc.layers = doc.layers.filter((l) => l && l.name && !s2.has(l.name.toLowerCase()) && s2.add(l.name.toLowerCase())); }
  if (!doc.layers.some((l) => l.name === doc.current)) { note(`The current layer "${doc.current}" does not exist.`, fix); if (fix) doc.current = '0'; }
  doc.blocks = doc.blocks || {};
  const ids = new Set();
  const checkList = (list, where) => {
    const out = [];
    for (const e of list || []) {
      if (!e || typeof e !== 'object') { note(`${where}: an empty object record.`, fix); continue; }
      if (!KNOWN.has(e.type)) { note(`${where}: object of unknown type "${e.type}".`, false); out.push(e); continue; }
      let bad = '';
      if (e.type === 'line' && !finite(e.x1, e.y1, e.x2, e.y2)) bad = 'a line with a missing coordinate';
      else if ((e.type === 'circle' || e.type === 'arc') && (!finite(e.cx, e.cy, e.r) || !(e.r > 0))) bad = `a ${e.type} with a bad center or radius`;
      else if (e.type === 'arc' && !finite(e.a1, e.a2)) bad = 'an arc with a bad angle';
      else if (e.type === 'polyline' && (!Array.isArray(e.pts) || e.pts.length < 2 || e.pts.some((p) => !Array.isArray(p) || !finite(p[0], p[1])))) bad = 'a polyline with too few or bad vertices';
      else if ((e.type === 'text' || e.type === 'mtext') && (!finite(e.x, e.y) || !(e.h > 0))) bad = 'text with a bad position or height';
      else if (e.type === 'insert' && !doc.blocks[e.block]) bad = `a reference to the missing block "${e.block}"`;
      else if (e.type === 'insert' && !finite(e.x, e.y)) bad = 'a block reference with a bad position';
      if (bad) { note(`${where}: ${bad}${e.id ? ` (${e.id})` : ''}.`, fix); if (fix) continue; }
      if (!e.id || ids.has(e.id)) { note(`${where}: object without a unique id.`, fix); if (fix) e.id = G.newId(); }
      ids.add(e.id);
      if (e.layer == null || !seen.has(String(e.layer).toLowerCase())) {
        note(`${where}: object ${e.id} is on the missing layer "${e.layer}".`, fix);
        if (fix) { if (e.layer == null) e.layer = '0'; else if (!doc.layers.some((l) => l.name === e.layer)) { doc.layers.push({ name: e.layer, color: 7, visible: true, locked: false }); seen.add(String(e.layer).toLowerCase()); } }
      }
      if (e.color != null && !(e.color >= 0 && e.color <= 256)) { note(`${where}: object ${e.id} has color ${e.color}.`, fix); if (fix) e.color = 256; }
      out.push(e);
    }
    return fix ? out : list;
  };
  doc.ents = checkList(doc.ents, 'Model');
  for (const L of doc.layouts || []) if (Array.isArray(L.ents)) L.ents = checkList(L.ents, `Layout "${L.name}"`);
  for (const [n, b] of Object.entries(doc.blocks)) {
    if (!b || !Array.isArray(b.ents)) { note(`Block "${n}" has no object list.`, fix); if (fix) doc.blocks[n] = { base: [0, 0], ents: [] }; continue; }
    if (!Array.isArray(b.base) || !finite(b.base[0], b.base[1])) { note(`Block "${n}" has a bad base point.`, fix); if (fix) b.base = [0, 0]; }
    b.ents = checkList(b.ents, `Block "${n}"`);
  }
  for (const g of doc.groups || []) { const n0 = (g.ids || []).length; const keep = (g.ids || []).filter((id) => ids.has(id)); if (keep.length !== n0) { note(`Group "${g.name}" lists ${n0 - keep.length} missing object(s).`, fix); if (fix) g.ids = keep; } }
  return { found, fixed, lines };
}

// ---------------------------------------------------------------- zip (stored, no compression) for ETRANSMIT
let CRC = null;
function crc32(b) {
  if (!CRC) { CRC = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
  let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
/** files: [{ name, data: Uint8Array | string }] → zip bytes. */
export function zipFiles(files) {
  const enc = new TextEncoder(), parts = [], cen = []; let off = 0;
  const u16 = (v) => [v & 255, (v >>> 8) & 255], u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
  for (const f of files) {
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data, name = enc.encode(f.name), crc = crc32(data);
    const head = [0x50, 0x4b, 3, 4, ...u16(20), ...u16(0x800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0)];
    parts.push(Uint8Array.from(head), name, data);
    cen.push(Uint8Array.from([0x50, 0x4b, 1, 2, ...u16(20), ...u16(20), ...u16(0x800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), name);
    off += head.length + name.length + data.length;
  }
  const csize = cen.reduce((s, b) => s + b.length, 0);
  const end = Uint8Array.from([0x50, 0x4b, 5, 6, ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(csize), ...u32(off), ...u16(0)]);
  const all = [...parts, ...cen, end], out = new Uint8Array(all.reduce((s, b) => s + b.length, 0)); let p = 0;
  for (const b of all) { out.set(b, p); p += b.length; }
  return out;
}

// ---------------------------------------------------------------- AutoCorrect: typos learned after 3 corrections
export function learnTypo(store, typo, cmd, times = 3) {
  const t = String(typo || '').toUpperCase(); if (!t || !cmd || t === cmd) return false;
  store.counts = store.counts || {}; store.map = store.map || {};
  const k = `${t}>${cmd}`; store.counts[k] = (store.counts[k] || 0) + 1;
  if (store.counts[k] >= times && store.map[t] !== cmd) { store.map[t] = cmd; return true; }
  return false;
}

// ---------------------------------------------------------------- TOLERANCE: a feature control frame drawn as plain objects
// symbol keys and their own little drawings, in a unit box (0..1) centered on 0.5,0.5
export const GDT = {
  POS: 'Position', CON: 'Concentricity', SYM: 'Symmetry', PAR: 'Parallelism', PERP: 'Perpendicularity', ANG: 'Angularity', CYL: 'Cylindricity',
  FLAT: 'Flatness', CIRC: 'Circularity', STR: 'Straightness', PROF: 'Profile of a surface', LINE: 'Profile of a line', RUN: 'Circular runout', TRUN: 'Total runout',
};
function gdtShape(k) {
  const L = (a, b, c, d) => ({ type: 'line', x1: a, y1: b, x2: c, y2: d }), C = (x, y, r) => ({ type: 'circle', cx: x, cy: y, r }), A = (x, y, r, a1, a2) => ({ type: 'arc', cx: x, cy: y, r, a1, a2 });
  switch (k) {
    case 'POS': return [C(0.5, 0.5, 0.3), L(0.1, 0.5, 0.9, 0.5), L(0.5, 0.1, 0.5, 0.9)];
    case 'CON': return [C(0.5, 0.5, 0.35), C(0.5, 0.5, 0.18)];
    case 'SYM': return [L(0.15, 0.5, 0.85, 0.5), L(0.3, 0.7, 0.7, 0.7), L(0.3, 0.3, 0.7, 0.3)];
    case 'PAR': return [L(0.25, 0.15, 0.55, 0.85), L(0.45, 0.15, 0.75, 0.85)];
    case 'PERP': return [L(0.15, 0.2, 0.85, 0.2), L(0.5, 0.2, 0.5, 0.85)];
    case 'ANG': return [L(0.15, 0.2, 0.85, 0.2), L(0.15, 0.2, 0.8, 0.75)];
    case 'CYL': return [C(0.5, 0.5, 0.25), L(0.15, 0.2, 0.4, 0.85), L(0.6, 0.15, 0.85, 0.8)];
    case 'FLAT': return [L(0.15, 0.3, 0.7, 0.3), L(0.7, 0.3, 0.85, 0.7), L(0.85, 0.7, 0.3, 0.7), L(0.3, 0.7, 0.15, 0.3)];
    case 'CIRC': return [C(0.5, 0.5, 0.33)];
    case 'STR': return [L(0.15, 0.5, 0.85, 0.5)];
    case 'PROF': return [A(0.5, 0.35, 0.33, 0, Math.PI), L(0.17, 0.35, 0.83, 0.35)];
    case 'LINE': return [A(0.5, 0.35, 0.33, 0, Math.PI)];
    case 'RUN': return [L(0.3, 0.2, 0.7, 0.8), L(0.7, 0.8, 0.62, 0.62), L(0.7, 0.8, 0.52, 0.74)];
    case 'TRUN': return [L(0.2, 0.2, 0.55, 0.8), L(0.45, 0.2, 0.8, 0.8), L(0.55, 0.8, 0.47, 0.64), L(0.8, 0.8, 0.72, 0.64), L(0.15, 0.2, 0.85, 0.2)];
  }
  return [];
}
/** Objects of a feature control frame at p (left middle of the first row): rows [{ sym, dia, tol1, tol2, d1, d2, d3 }], text height h. */
export function toleranceEnts(p, rows, h) {
  const out = [], H = h * 2, place = (e, x0, y0, s) => G.transform(e, [s, 0, 0, s, x0, y0]);
  const Tx = (t, x, y) => ({ type: 'text', x, y: y - h / 2, h, rot: 0, text: t, align: 'center' });
  const box = (x, y, w) => ({ type: 'polyline', pts: [[x, y - H / 2], [x + w, y - H / 2], [x + w, y + H / 2], [x, y + H / 2]], closed: true });
  rows.forEach((r, ri) => {
    const y = p[1] - ri * H; let x = p[0];
    if (r.sym) { out.push(box(x, y, H)); for (const e of gdtShape(r.sym)) out.push(place(e, x + H * 0.15, y - H * 0.35, H * 0.7)); x += H; }
    for (const [t, dia] of [[r.tol1, r.dia1], [r.tol2, r.dia2]]) {
      if (!t) continue;
      const s = `${dia ? '%%c' : ''}${t}`, w = Math.max(H, (s.replace('%%c', 'Ø').length * 0.75 + 1) * h);
      out.push(box(x, y, w), Tx(s, x + w / 2, y)); x += w;
    }
    for (const d of [r.d1, r.d2, r.d3]) { if (!d) continue; const w = Math.max(H, (d.length * 0.75 + 1) * h); out.push(box(x, y, w), Tx(d, x + w / 2, y)); x += w; }
  });
  return out.map((e) => ({ ...e, id: G.newId() }));
}

// ---------------------------------------------------------------- CENTERMARK / DIMCENTER / CENTERLINE
/** Center mark of a circle or arc: a cross of half-size `size` and, when ext > 0, lines out past the circle by ext. */
export function centerMarkEnts(e, size, ext) {
  const L = (a, b, c, d) => ({ type: 'line', x1: a, y1: b, x2: c, y2: d }), { cx, cy, r } = e, out = [];
  const s = Math.abs(size);
  out.push(L(cx - s, cy, cx + s, cy), L(cx, cy - s, cx, cy + s));
  if (ext > 0 || size < 0) { const g = s, o = r + (ext > 0 ? ext : s); out.push(L(cx + s + g, cy, cx + o, cy), L(cx - s - g, cy, cx - o, cy), L(cx, cy + s + g, cx, cy + o), L(cx, cy - s - g, cx, cy - o)); }
  return out;
}
/** Center line between two lines: from the middle of their start ends to the middle of the far ends, overshooting by ext. */
export function centerLineOf(a, b, ext = 0) {
  let p1 = [a.x1, a.y1], p2 = [a.x2, a.y2], q1 = [b.x1, b.y1], q2 = [b.x2, b.y2];
  if (hyp(p1[0] - q1[0], p1[1] - q1[1]) + hyp(p2[0] - q2[0], p2[1] - q2[1]) > hyp(p1[0] - q2[0], p1[1] - q2[1]) + hyp(p2[0] - q1[0], p2[1] - q1[1])) [q1, q2] = [q2, q1];
  const s = [(p1[0] + q1[0]) / 2, (p1[1] + q1[1]) / 2], t = [(p2[0] + q2[0]) / 2, (p2[1] + q2[1]) / 2];
  const L = hyp(t[0] - s[0], t[1] - s[1]); if (L < 1e-12) return null;
  const u = [(t[0] - s[0]) / L, (t[1] - s[1]) / L];
  return { type: 'line', x1: s[0] - u[0] * ext, y1: s[1] - u[1] * ext, x2: t[0] + u[0] * ext, y2: t[1] + u[1] * ext };
}

// ---------------------------------------------------------------- JOIN keeping the type
const collinear = (a, b, tol) => {
  const d = [a.x2 - a.x1, a.y2 - a.y1], L = hyp(d[0], d[1]); if (L < 1e-12) return false;
  const off = (x, y) => Math.abs((x - a.x1) * d[1] - (y - a.y1) * d[0]) / L;
  return off(b.x1, b.y1) < tol && off(b.x2, b.y2) < tol;
};
/** Lines on one line → one line; arcs on one circle → one arc (or a circle when they close it); else null. */
export function joinSameType(ents, tol = 1e-6) {
  if (ents.length < 2) return null;
  if (ents.every((e) => e.type === 'line')) {
    const a = ents[0]; if (!ents.every((e) => collinear(a, e, tol))) return null;
    const d = [a.x2 - a.x1, a.y2 - a.y1], L = hyp(d[0], d[1]), u = [d[0] / L, d[1] / L];
    const ts = ents.flatMap((e) => [[e.x1, e.y1], [e.x2, e.y2]]).map((p) => (p[0] - a.x1) * u[0] + (p[1] - a.y1) * u[1]);
    const lo = Math.min(...ts), hi = Math.max(...ts);
    return { type: 'line', x1: a.x1 + u[0] * lo, y1: a.y1 + u[1] * lo, x2: a.x1 + u[0] * hi, y2: a.y1 + u[1] * hi };
  }
  if (ents.every((e) => e.type === 'arc')) {
    const a = ents[0];
    if (!ents.every((e) => hyp(e.cx - a.cx, e.cy - a.cy) < tol && Math.abs(e.r - a.r) < tol)) return null;
    // walk CCW from the source arc, swallowing arcs that start inside or touch the covered span
    let s = a.a1, sw = normA(a.a2 - a.a1) || TAU; const rest = ents.slice(1).map((e) => ({ a1: e.a1, sw: normA(e.a2 - e.a1) || TAU }));
    for (let grew = true; grew && rest.length;) {
      grew = false;
      for (let i = 0; i < rest.length; i++) {
        const st = normA(rest[i].a1 - s);
        if (st <= sw + 1e-6) { sw = Math.max(sw, st + rest[i].sw); rest.splice(i, 1); grew = true; break; }
        const back = normA(s - rest[i].a1);
        if (back <= rest[i].sw + 1e-6) { sw = Math.max(sw + back, rest[i].sw); s = rest[i].a1; rest.splice(i, 1); grew = true; break; }
      }
    }
    if (rest.length) { for (const r of rest) { const st = normA(r.a1 - s); sw = Math.max(sw, st + r.sw); } } // gaps are bridged, as the source arc runs on
    if (sw >= TAU - 1e-6) return { type: 'circle', cx: a.cx, cy: a.cy, r: a.r };
    return { type: 'arc', cx: a.cx, cy: a.cy, r: a.r, a1: normA(s), a2: normA(s + sw) };
  }
  return null;
}

// ---------------------------------------------------------------- TEXTALIGN
/** Insertion points for texts lined up from p0 towards p1, spaced `gap` apart (gap 0 = keep their spacing along the line). */
export function alignTextPts(texts, p0, p1, gap) {
  const d = [p1[0] - p0[0], p1[1] - p0[1]], L = hyp(d[0], d[1]); if (L < 1e-12) return texts.map(() => p0.slice());
  const u = [d[0] / L, d[1] / L], n = [-u[1], u[0]];
  // order by distance along the line from p0
  const along = texts.map((t, i) => ({ i, s: (t.x - p0[0]) * u[0] + (t.y - p0[1]) * u[1] })).sort((a, b) => a.s - b.s);
  const out = new Array(texts.length);
  along.forEach((o, k) => { const s = gap > 0 ? (k + 1) * gap : o.s; out[o.i] = [p0[0] + u[0] * s, p0[1] + u[1] * s]; });
  void n; return out;
}

// ---------------------------------------------------------------- CHANGE (change point)
/** Move the line end nearest the point (ortho keeps it square), put a circle through it, or move a text / block there. */
export function changePoint(e, p, ortho = false) {
  switch (e.type) {
    case 'line': {
      const near1 = hyp(p[0] - e.x1, p[1] - e.y1) <= hyp(p[0] - e.x2, p[1] - e.y2);
      const fixed = near1 ? [e.x2, e.y2] : [e.x1, e.y1];
      let q = p.slice(); if (ortho) q = Math.abs(q[0] - fixed[0]) >= Math.abs(q[1] - fixed[1]) ? [q[0], fixed[1]] : [fixed[0], q[1]];
      return near1 ? { ...e, x1: q[0], y1: q[1] } : { ...e, x2: q[0], y2: q[1] };
    }
    case 'circle': { const r = hyp(p[0] - e.cx, p[1] - e.cy); return r > 1e-12 ? { ...e, r } : null; }
    case 'text': case 'mtext': case 'attdef': return { ...e, x: p[0], y: p[1] };
    case 'insert': return { ...e, x: p[0], y: p[1] };
  }
  return null;
}

// ---------------------------------------------------------------- LAYERP: layer settings snapshots
export const layerKey = (layers) => JSON.stringify((layers || []).map((l) => [l.name, l.color, l.tc, !!l.visible, !!l.locked, !!l.frozen, l.ltype, l.lw, l.transp, l.plot]));

// ---------------------------------------------------------------- select options (in the order AutoCAD's ? lists them)
export const SELECT_OPTIONS = 'Window/Last/Crossing/BOX/ALL/Fence/WPolygon/CPolygon/Group/Add/Remove/Multiple/Previous/Undo/AUto/SIngle';

// ---------------------------------------------------------------- the round 15 system variables
// [name, default, type, saved-in, description]
export const VAR_DEFS15 = [
  ['GRIPOBJLIMIT', 100, 'int', 'user', 'Grips are hidden when more objects than this are selected (0 = always shown)'], ['GRIPS', 2, 'int', 'user', 'Grips shown (1, 2 with polyline midpoint grips) or hidden (0)'],
  ['GRIPCOLOR', 150, 'int', 'user', 'Color of unselected grips (ACI)'], ['GRIPHOVER', 11, 'int', 'user', 'Color of the grip under the cursor (ACI)'], ['GRIPHOT', 12, 'int', 'user', 'Color of the grip being dragged (ACI)'],
  ['GRIPCONTOUR', 251, 'int', 'user', 'Color of the grip outline (ACI)'], ['GRIPMULTIFUNCTIONAL', 3, 'int', 'user', 'Multi-functional grip menus: 0 off, 1 Ctrl cycling, 2 hover menu, 3 both'],
  ['GRIPBLOCK', 0, 'int', 'user', 'Grips of block references: 0 the insertion point only, 1 every object in the block'],
  ['PICKDRAG', 2, 'int', 'user', 'Selection window: 0 click two corners, 1 press and drag, 2 either'], ['SELECTIONAREA', 1, 'int', 'user', 'Color the selection window'],
  ['SELECTIONAREAOPACITY', 25, 'int', 'user', 'Selection window color opacity (0-100)'], ['ZOOMWHEEL', 0, 'int', 'user', 'Wheel forward zooms in (0) or out (1)'],
  ['GRIDSTYLE', 0, 'int', 'drawing', 'Dotted grid in: 1 model space, 2 block editor, 4 layouts (bit code; 0 = lines)'], ['SNAPSTYL', 0, 'int', 'drawing', 'Snap style: 0 rectangular, 1 isometric'], ['POLARDIST', 0, 'real', 'drawing', 'Polar snap step (0 = the snap X spacing)'],
  ['POLARADDANG', '', 'str', 'user', 'Additional polar tracking angles, separated by ;'], ['POLARMODE2', 0, 'int', 'user', 'Polar angles measured absolute (0) or relative to the last segment (1)'],
  ['PSLTSCALE', 1, 'int', 'drawing', 'Linetype scale in viewports follows the viewport scale (1)'], ['MSLTSCALE', 1, 'int', 'drawing', 'Linetypes in model space scale with the annotation scale (1)'],
  ['CELWEIGHT', -1, 'int', 'drawing', 'Lineweight of new objects (-1 ByLayer, -2 ByBlock, -3 Default, else mm x 100)'], ['CETRANSPARENCY', 'ByLayer', 'str', 'drawing', 'Transparency of new objects (ByLayer, ByBlock or 0-90)'],
  ['HPLAYER', '.', 'str', 'drawing', 'Layer for new hatches ("." = the current layer)'], ['HPTRANSPARENCY', 'use current', 'str', 'drawing', 'Transparency of new hatches'],
  ['HPBACKGROUNDCOLOR', '.', 'str', 'drawing', 'Background color of new hatches ("." = none)'], ['HPORIGIN', [0, 0], 'pt', 'drawing', 'Origin of new hatch patterns'],
  ['LAYLOCKFADECTL', 50, 'int', 'user', 'Fading of objects on locked layers (0-90 percent; negative = off, remembered)'], ['ISAVEBAK', 1, 'int', 'user', 'Keep a .bak copy when saving over a drawing'],
  ['SAVEFILEPATH', '', 'str', 'user', 'Folder for automatic save files'], ['QNEWTEMPLATE', '', 'str', 'user', 'Template QNEW starts from (Options > Files); empty = the one picked in NEW'], ['TEMPLATEPATH', '', 'str', 'user', 'Template location shown in Options > Files (the browser keeps templates itself)'], ['CMDDIA', 1, 'int', 'user', 'Dialog boxes for PLOT and similar commands (1) or the command line (0)'],
  ['DYNPROMPT', 1, 'int', 'user', 'Prompts in the dynamic input tooltip'], ['DYNPIFORMAT', 0, 'int', 'user', 'Pointer input for a second point: 0 polar, 1 Cartesian'],
  ['DYNPICOORDS', 0, 'int', 'user', 'Pointer input for a second point: 0 relative, 1 absolute'], ['DYNDIGRIP', 31, 'int', 'user', 'Dimensions shown while grip stretching (bit code)'],
  ['DYNDIVIS', 1, 'int', 'user', 'How many dimensional input fields are shown while grip stretching (0-2)'], ['DYNTOOLTIPS', 1, 'int', 'user', 'Tooltip settings apply to all dynamic tooltips'],
  ['OSNAPHATCH', 0, 'int', 'user', 'Object snaps find hatch pattern lines (1) or ignore them (0)'], ['PEDITACCEPT', 0, 'int', 'user', 'PEDIT turns lines and arcs into polylines without asking (1)'],
  ['LIMMIN', [0, 0], 'pt', 'drawing', 'Lower-left drawing limit'], ['LIMMAX', [420, 297], 'pt', 'drawing', 'Upper-right drawing limit'], ['LIMCHECK', 0, 'int', 'drawing', 'Points must lie inside the limits (1)'],
  ['DIMCEN', 2.5, 'real', 'drawing', 'Center mark size (negative = with center lines)'], ['CENTEREXE', 3.5, 'real', 'drawing', 'How far center marks and center lines run past the object'],
  ['CENTERLTYPE', 'CENTER', 'str', 'drawing', 'Linetype of center marks and center lines'], ['ARRAYASSOCIATIVITY', 1, 'int', 'user', 'New arrays are associative (1)'],
  ['INPUTHISTORYMODE', 15, 'int', 'user', 'Command input history (bit code)'], ['AUTOCOMPLETEMODE', 63, 'int', 'user', 'Command line AutoComplete (bit code: 1 on, 2 append, 4 suggestion list, 8 icons, 16 system variables, 32 delay)'],
  ['AUTOCOMPLETEDELAY', 0.3, 'real', 'user', 'Seconds before the AutoComplete list appears'], ['UNDOCTL', 5, 'int', 'session', 'Undo state (bit code, read only)'],
  ['QCSTATE', 0, 'int', 'read-only', 'QuickCalc palette open (1)'], ['CONSTRAINTINFER', 0, 'int', 'user', 'Geometric constraints are inferred while drawing (1)'],
  ['MATCHPROPSET', 2047, 'int', 'user', 'What MATCHPROP copies (bit code)'], ['TEXTALIGNSPACING', 0, 'real', 'session', 'TEXTALIGN spacing (0 = keep)'],
];
export const RANGES15 = { GRIPOBJLIMIT: [0, 32767], GRIPS: [0, 2], PICKDRAG: [0, 2], SELECTIONAREAOPACITY: [0, 100], ZOOMWHEEL: [0, 1], GRIDSTYLE: [0, 7], SNAPSTYL: [0, 1],
  LAYLOCKFADECTL: [-90, 90], ISAVEBAK: [0, 1], CMDDIA: [0, 1], DYNPIFORMAT: [0, 1], DYNPICOORDS: [0, 1], DYNDIVIS: [0, 2], OSNAPHATCH: [0, 1], PEDITACCEPT: [0, 1], LIMCHECK: [0, 1],
  GRIPCOLOR: [1, 255], GRIPHOVER: [1, 255], GRIPHOT: [1, 255], GRIPCONTOUR: [1, 255], GRIPBLOCK: [0, 1], DYNMODE: [-3, 3], PICKADD: [0, 2], PICKFIRST: [0, 1], PICKAUTO: [0, 5], SELECTIONPREVIEW: [0, 3],
  AUTOSNAP: [0, 63], OSNAPCOORD: [0, 2], MIRRTEXT: [0, 1], FILEDIA: [0, 1], ATTDIA: [0, 1], ATTREQ: [0, 1], EXPERT: [0, 5], CONSTRAINTINFER: [0, 1], POLARMODE2: [0, 1], ARRAYASSOCIATIVITY: [0, 1] };

// ---------------------------------------------------------------- point filters (.X .Y .XY)
/** '.X' / '.y' / '.XY' typed at a point prompt → the coordinates to take from the next point, else null. */
export function pointFilter(s) { const m = /^\.([xy]{1,2}|z|xz|yz)$/i.exec(String(s).trim()); if (!m) return null; const k = m[1].toUpperCase(); return k.includes('X') || k.includes('Y') ? k : null; }

// ---------------------------------------------------------------- polar snap and additional angles
/** Snap a polar-tracked point to steps of `step` along its path from base. */
export function polarSnapPt(base, pt, step) {
  const d = hyp(pt[0] - base[0], pt[1] - base[1]); if (!(step > 0) || d < 1e-12) return pt;
  const k = Math.round(d / step) * step, u = [(pt[0] - base[0]) / d, (pt[1] - base[1]) / d];
  return [base[0] + u[0] * k, base[1] + u[1] * k];
}
export const parseAddAngles = (s) => String(s || '').split(/[;,]/).map((t) => parseFloat(t)).filter((v) => isFinite(v));
