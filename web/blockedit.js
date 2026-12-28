// 2DCAD — block editing session, block attributes, external references and write-block. Pure, no DOM.
//
// Block editor: doc._bedit = { name, model: Entity[] (the parked model), base:[x,y] (editor coords) } while a
// block definition is open; doc.ents then holds the block's objects (shown with the base point at 0,0).
// The session lives in the doc so undo/redo stay consistent; canonical() drops it for saving.
// Attributes: `attdef` objects inside a block ({tag, prompt, def, x,y,h,rot, style?, just?, invisible?, constant?},
// `text` mirrors tag so it draws like text); inserts carry `attribs:[{tag,value,x,y,h,rot,...}]` in world space.
// External references: a block with `xref:{path, loaded}` holding an embedded copy; its layers are named
// `NAME|layer` with `xref: NAME`; nested blocks `NAME|block`. Bind renames those to `NAME$0$...` and drops the flag.
import * as G from './geom.js';
import * as DB from './dynblock.js';

const clone = (x) => JSON.parse(JSON.stringify(x));
const BAD = /[<>/\\":;?*|=,`]/;
export const validBlockName = (n) => !!n && n.length <= 255 && !BAD.test(n);

// ------------------------------------------------------------------ block editor
export const beditOpen = (doc) => !!(doc && doc._bedit);
/** Open a block definition for editing (in place). Returns an error text or null. */
export function beditStart(doc, name) {
  if (doc._bedit) return 'The block editor is already open.';
  if (doc.blocks && doc.blocks[name] && doc.blocks[name].dynOf) name = doc.blocks[name].dynOf; // a dynamic insert's own copy → its definition
  const blk = doc.blocks && doc.blocks[name];
  if (blk && blk.underlay) return 'A PDF underlay cannot be edited in the block editor.';
  if (!blk && !validBlockName(name)) return 'Enter a valid block name.';
  if (blk && blk.xref) return `"${name}" is an external reference; bind it first to edit it here.`;
  const base = (blk && blk.base) || [0, 0];
  const M = G.matTranslate(-base[0], -base[1]);
  const idMap = new Map();
  const ents = ((blk && blk.ents) || []).map((e) => { const t = G.transform({ ...e }, M); t.id = G.newId(); idMap.set(e.id, t.id); return t; });
  doc._bedit = { name: name || '', model: doc.ents, base: [0, 0], fresh: !blk };
  if (blk && blk.dyn) {
    doc._bedit.dyn = DB.remapIds(DB.transformDyn(blk.dyn, M), idMap);
    const vis = doc._bedit.dyn.params.find((p) => p.type === 'visibility'); // show the first visibility state
    if (vis && vis.states && vis.states[0]) { doc._bedit.vstate = vis.states[0].name; if (vis.states[0].hidden.length) doc._bedit.vhide = vis.states[0].hidden.slice(); }
  }
  doc.ents = ents;
  return null;
}
function refersTo(doc, ents, name, seen = new Set()) {
  for (const e of ents) {
    if (e.type !== 'insert') continue;
    if (e.block === name) return true;
    if (!seen.has(e.block) && doc.blocks[e.block]) { seen.add(e.block); if (refersTo(doc, doc.blocks[e.block].ents || [], name, seen)) return true; }
  }
  return false;
}
/** Write the editor contents back to the block (or to `asName`). Inserts update; attributes are synchronized. */
export function beditSave(doc, asName) {
  const S = doc._bedit; if (!S) return 'The block editor is not open.';
  const name = asName || S.name;
  if (!validBlockName(name)) return 'Enter a valid block name.';
  if (refersTo(doc, doc.ents, name)) return 'A block cannot contain a reference to itself.';
  const old = doc.blocks[name];
  const idMap = new Map();
  const ents = doc.ents.map((e) => { const c = clone(e); delete c.id; c.id = G.newId(); idMap.set(e.id, c.id); return c; });
  const def = { ...(old || {}), base: S.base.slice(), ents };
  delete def.dyn;
  if (S.dyn && S.dyn.params && S.dyn.params.length) def.dyn = DB.remapIds(S.dyn, idMap);
  doc.blocks = { ...doc.blocks, [name]: def };
  if (def.dyn || (old && old.dyn)) DB.refreshAll(doc, name);
  attsyncAll(doc, name);
  if (asName) { S.name = asName; S.fresh = false; }
  S.fresh = false; S.saved = true;
  return null;
}
/** Close the editor (in place), optionally saving first. */
export function beditClose(doc, save) {
  const S = doc._bedit; if (!S) return null;
  if (save) { const er = beditSave(doc); if (er) return er; }
  doc.ents = S.model; delete doc._bedit;
  return null;
}
/** The doc as it is saved: the model in place, no editing session (unsaved block edits left out). */
export function canonical(doc) {
  if (!doc || !doc._bedit) return doc;
  const out = { ...doc, ents: doc._bedit.model };
  delete out._bedit;
  return out;
}

// ------------------------------------------------------------------ attributes
export const attdefsOf = (doc, name) => ((doc.blocks && doc.blocks[name] && doc.blocks[name].ents) || []).filter((e) => e.type === 'attdef');
export function insertMatrix(ins, doc) {
  const blk = doc.blocks && doc.blocks[ins.block]; const b = (blk && blk.base) || [0, 0];
  return G.matMul(G.matTranslate(ins.x || 0, ins.y || 0), G.matMul(G.matRotate(ins.rot || 0), G.matMul(G.matScaleXY(ins.sx ?? 1, ins.sy ?? 1), G.matTranslate(-b[0], -b[1]))));
}
/** One attribute placed for an insert from its definition. */
export function placeAttrib(ad, ins, doc, value) {
  const t = G.transform({ ...ad, type: 'text', text: value }, insertMatrix(ins, doc));
  const a = { tag: ad.tag, value: value == null ? ad.def ?? '' : String(value), x: t.x, y: t.y, h: t.h, rot: t.rot };
  for (const k of ['style', 'just', 'align', 'width', 'oblique', 'invisible', 'constant', 'unlocked', 'multi', 'bw']) if (ad[k] != null) a[k] = ad[k];
  if (t.ax != null) { a.ax = t.ax; a.ay = t.ay; }
  if (ad.layer && ad.layer !== '0') a.layer = ad.layer;
  if (ad.color != null && ad.color !== 256) a.color = ad.color;
  return a;
}
/** attribs for a new insert: values = { TAG: value } (missing → default). */
export function makeAttribs(ins, doc, values = {}) {
  return attdefsOf(doc, ins.block).map((ad) => placeAttrib(ad, ins, doc, ad.constant ? ad.def : values[ad.tag] ?? ad.def ?? ''));
}
/** Rebuild one insert's attributes from the block's definitions, keeping values of tags that remain. */
export function attsync(ins, doc) {
  const defs = attdefsOf(doc, ins.block);
  if (!defs.length && !(ins.attribs || []).length) return ins;
  const vals = {}; for (const a of ins.attribs || []) vals[a.tag] = a.value;
  const n = { ...ins, attribs: defs.map((ad) => placeAttrib(ad, ins, doc, ad.constant ? ad.def : vals[ad.tag] ?? ad.def ?? '')) };
  if (!n.attribs.length) delete n.attribs;
  return n;
}
/** ATTSYNC every insert of a block, in every entity list of the drawing (in place). */
export function attsyncAll(doc, name) {
  const fix = (list) => list.map((e) => (e.type === 'insert' && (e.block === name || e.dynBlock === name) ? attsync(e, doc) : e));
  const S = doc._bedit;
  if (S) S.model = fix(S.model); else doc.ents = fix(doc.ents);
  if (Array.isArray(doc._model)) doc._model = fix(doc._model);
  for (const L of doc.layouts || []) if (Array.isArray(L.ents)) L.ents = fix(L.ents);
  for (const [k, b] of Object.entries(doc.blocks || {})) if (k !== name && b && Array.isArray(b.ents) && b.ents.some((e) => e.type === 'insert' && e.block === name)) doc.blocks[k] = { ...b, ents: fix(b.ents) };
}
export function newAttdef(o) {
  const tag = String(o.tag || '').trim().toUpperCase().replace(/\s+/g, '_');
  const e = { type: 'attdef', tag, text: tag, prompt: o.prompt ?? tag, def: o.def ?? '', x: o.x, y: o.y, h: o.h || 2.5, rot: o.rot || 0, align: 'left' };
  if (o.invisible) e.invisible = true;
  if (o.constant) e.constant = true;
  if (o.style) e.style = o.style;
  return e;
}

// ------------------------------------------------------------------ external references
export const isXref = (doc, name) => !!(doc.blocks && doc.blocks[name] && doc.blocks[name].xref);
export const xrefNames = (doc) => Object.keys(doc.blocks || {}).filter((n) => doc.blocks[n] && doc.blocks[n].xref);
/** Blocks for the Blocks palette: named, not external, not dependent, not anonymous. */
export const blockNames = (doc) => Object.keys(doc.blocks || {}).filter((n) => !n.startsWith('*') && !n.includes('|') && !(doc.blocks[n] || {}).xref).sort((a, b) => a.localeCompare(b));

/** Bring a source drawing in as an external reference called `name` (in place; replaces an old copy). */
export function xrefLoad(doc, src, name, path) {
  const model = src._bedit ? src._bedit.model : Array.isArray(src._model) ? src._model : src.ents || [];
  const lname = (l) => (!l || l === '0' ? '0' : `${name}|${l}`);
  const bname = (b) => `${name}|${b}`;
  const map = (e) => {
    const c = clone(e); c.id = G.newId(); c.layer = lname(e.layer);
    if (c.type === 'insert') { c.block = bname(e.block); if (c.attribs) c.attribs = c.attribs.map((a) => ({ ...a, layer: a.layer ? lname(a.layer) : undefined })); }
    return c;
  };
  xrefDrop(doc, name, true);
  const blocks = { ...(doc.blocks || {}) };
  for (const [bn, b] of Object.entries(src.blocks || {})) if (b && !b.xref) blocks[bname(bn)] = { base: (b.base || [0, 0]).slice(), ents: (b.ents || []).map(map), dep: name };
  const old = (doc.blocks || {})[name], iu = src.units && src.units.insunits; // keep overlay / path type; the source's units scale the inserts
  const UN = ['', 'Inches', 'Feet', 'Miles', 'Millimeters', 'Centimeters', 'Meters', 'Kilometers', 'Microinches', 'Mils', 'Yards'];
  blocks[name] = { base: [0, 0], ents: model.filter((e) => e && e.type).map(map), xref: { ...(old && old.xref ? { overlay: old.xref.overlay, ptype: old.xref.ptype } : {}), path: path || name, loaded: Date.now() }, ...(UN[iu] ? { units: UN[iu] } : {}) };
  doc.blocks = blocks;
  const have = new Set(doc.layers.map((l) => l.name));
  for (const L of src.layers || []) {
    if (!L || L.name === '0') continue;
    const nm = lname(L.name);
    if (have.has(nm)) continue;
    const n = { name: nm, color: L.color || 7, visible: L.visible !== false, locked: false, xref: name };
    for (const k of ['ltype', 'lw', 'frozen', 'plot', 'transp']) if (L[k] != null) n[k] = L[k];
    doc.layers.push(n); have.add(nm);
  }
  return blocks[name];
}
function xrefDrop(doc, name, keepInserts) {
  const blocks = { ...(doc.blocks || {}) };
  for (const k of Object.keys(blocks)) if (k === name || (blocks[k] && blocks[k].dep === name)) delete blocks[k];
  doc.blocks = blocks;
  if (!keepInserts) {
    const keep = (list) => list.filter((e) => !(e.type === 'insert' && e.block === name));
    if (doc._bedit) doc._bedit.model = keep(doc._bedit.model); else doc.ents = keep(doc.ents);
    if (Array.isArray(doc._model)) doc._model = keep(doc._model);
    for (const L of doc.layouts || []) if (Array.isArray(L.ents)) L.ents = keep(L.ents);
    doc.layers = doc.layers.filter((l) => l.xref !== name);
    if (!doc.layers.some((l) => l.name === doc.current)) doc.current = '0';
  }
}
/** Remove an external reference, its inserts and its dependent layers (in place). */
export function xrefDetach(doc, name) { if (!isXref(doc, name)) return `"${name}" is not an external reference.`; xrefDrop(doc, name, false); return null; }
/** Make an external reference part of this drawing: an ordinary block, layers NAME$0$layer (in place). */
export function xrefBind(doc, name) {
  if (!isXref(doc, name)) return `"${name}" is not an external reference.`;
  const pre = `${name}|`, lay = (l) => (l && l.startsWith(pre) ? `${name}$0$${l.slice(pre.length)}` : l);
  const blk = (b) => (b && b.startsWith(pre) ? `${name}$0$${b.slice(pre.length)}` : b);
  const fix = (e) => { const c = { ...e, layer: lay(e.layer) }; if (c.type === 'insert') c.block = blk(c.block); if (c.attribs) c.attribs = c.attribs.map((a) => ({ ...a, layer: lay(a.layer) })); return c; };
  const blocks = {};
  for (const [k, b] of Object.entries(doc.blocks || {})) {
    if (k === name) { const n = { ...b, ents: b.ents.map(fix) }; delete n.xref; blocks[k] = n; }
    else if (b && b.dep === name) { const n = { ...b, ents: b.ents.map(fix) }; delete n.dep; blocks[blk(k)] = n; }
    else blocks[k] = b;
  }
  doc.blocks = blocks;
  doc.layers = doc.layers.map((l) => { if (l.xref !== name) return l; const n = { ...l, name: lay(l.name) }; delete n.xref; return n; });
  return null;
}
/** Count of inserts of a block in the model (and layouts). */
export function insertCount(doc, name) {
  let n = 0;
  const lists = [doc._bedit ? doc._bedit.model : doc.ents, ...(Array.isArray(doc._model) ? [doc._model] : []), ...(doc.layouts || []).map((l) => l.ents || [])];
  for (const list of lists) for (const e of list || []) if (e.type === 'insert' && (e.block === name || e.dynBlock === name)) n++;
  return n;
}

// ------------------------------------------------------------------ write block
function usedBlocksOf(doc, ents, out = {}) {
  for (const e of ents) if (e.type === 'insert' && doc.blocks[e.block] && !out[e.block]) { out[e.block] = clone(doc.blocks[e.block]); usedBlocksOf(doc, doc.blocks[e.block].ents || [], out); }
  return out;
}
/** A new drawing holding `ents` moved so `base` lands at 0,0, with the blocks, layers and styles they use. */
export function wblockDoc(doc, ents, base = [0, 0]) {
  const M = G.matTranslate(-base[0], -base[1]);
  const moved = ents.map((e) => { const t = G.transform(clone(e), M); t.id = G.newId(); return t; });
  const blocks = usedBlocksOf(doc, moved);
  const names = new Set(['0']);
  const visit = (list) => { for (const e of list) { names.add(e.layer || '0'); for (const a of e.attribs || []) if (a.layer) names.add(a.layer); } };
  visit(moved); for (const b of Object.values(blocks)) visit(b.ents || []);
  const out = { version: 1, layers: doc.layers.filter((l) => names.has(l.name)).map((l) => ({ ...l })), current: '0', blocks, ents: moved, dimStyle: { ...(doc.dimStyle || {}) } };
  if (!out.layers.some((l) => l.name === '0')) out.layers.unshift({ name: '0', color: 7, visible: true, locked: false });
  for (const k of ['linetypes', 'ltscale', 'textStyles', 'dimStyles', 'hatchPatterns']) if (doc[k] != null) out[k] = clone(doc[k]);
  return out;
}
/** A block definition written out as its own drawing (base point at 0,0). */
export function wblockFromBlock(doc, name) {
  const b = doc.blocks[name]; if (!b) return null;
  return wblockDoc(doc, b.ents || [], b.base || [0, 0]);
}
