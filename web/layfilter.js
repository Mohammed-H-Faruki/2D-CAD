// 2DCAD — layer state helpers shared by the renderer, the exporters and the layer manager. Pure, no DOM.
// Layer fields: visible (On), frozen, locked, plot (false = not plotted), transp 0..90, desc, xref (dependent layer).

export const layerOn = (L) => !L || L.visible !== false;
export const layerFrozen = (L) => !!(L && L.frozen);
/** Drawn on screen: on and thawed. */
export const layerShown = (L) => !L || (L.visible !== false && !L.frozen);
/** Plotted and exported: on, thawed and plottable. */
export const layerPlots = (L) => !L || L.plot !== false;
/** Can be picked: shown and unlocked. */
export const layerPickable = (L) => layerShown(L) && !(L && L.locked);

const findL = (doc, name) => (doc && doc.layers ? doc.layers.find((l) => l.name === name) : null);

/** Transparency 0..90 of an object: its own value, else its layer's (ByLayer). */
export function entTransp(e, doc) {
  if (e && typeof e.transp === 'number') return Math.max(0, Math.min(90, e.transp));
  const L = findL(doc, e && e.layer);
  return L && typeof L.transp === 'number' ? Math.max(0, Math.min(90, L.transp)) : 0;
}
export const entAlpha = (e, doc) => 1 - entTransp(e, doc) / 100;

/** Wildcard match used by the layer filter box and name lists: * any run, ? one character, comma = or. */
export function nameMatch(name, pattern) {
  const p = String(pattern || '').trim();
  if (!p) return true;
  return p.split(',').map((x) => x.trim()).filter(Boolean).some((q) => {
    const neg = q.startsWith('~'); const body = neg ? q.slice(1) : q;
    const wild = /[*?]/.test(body);
    const re = new RegExp(`^${body.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i');
    const hit = wild ? re.test(name) : String(name).toLowerCase().includes(body.toLowerCase());
    return neg ? !hit : hit;
  });
}

const SORT_KEYS = {
  status: (L, doc) => (L.name === doc.current ? 0 : 1), name: (L) => L.name.toLowerCase(), on: (L) => (L.visible === false ? 1 : 0),
  freeze: (L) => (L.frozen ? 1 : 0), lock: (L) => (L.locked ? 1 : 0), plot: (L) => (L.plot === false ? 1 : 0), color: (L) => L.color,
  ltype: (L) => String(L.ltype || 'Continuous').toLowerCase(), lw: (L) => (L.lw != null ? L.lw : -3), transp: (L) => L.transp || 0,
  desc: (L) => String(L.desc || '').toLowerCase(),
};
/** Layers sorted by a column; layer 0 first unless sorting by name descending (as a list would show it). */
export function sortLayers(layers, key, desc, doc) {
  const f = SORT_KEYS[key] || SORT_KEYS.name;
  const nat = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  return layers.slice().sort((a, b) => { const x = f(a, doc || {}), y = f(b, doc || {}); const c = x < y ? -1 : x > y ? 1 : nat(a, b); return desc ? -c : c; });
}

/** Every entity list of a doc (model, layouts, blocks, the parked model while paper space or a block is edited). */
export function allEntLists(doc) {
  const out = [doc.ents || []];
  if (Array.isArray(doc._model)) out.push(doc._model);
  if (doc._bedit && Array.isArray(doc._bedit.model)) out.push(doc._bedit.model);
  for (const L of doc.layouts || []) if (Array.isArray(L.ents)) out.push(L.ents);
  for (const b of Object.values(doc.blocks || {})) if (b && Array.isArray(b.ents)) out.push(b.ents);
  return out;
}
/** Names of layers that hold objects anywhere in the drawing. */
export function usedLayers(doc) {
  const u = new Set();
  for (const list of allEntLists(doc)) for (const e of list) { u.add(e.layer); for (const a of e.attribs || []) if (a.layer) u.add(a.layer); }
  return u;
}

/** Rename a layer everywhere (in place). Returns an error text or null. */
export function renameLayer(doc, old, nn) {
  nn = String(nn || '').trim();
  if (!nn || nn === old) return null;
  if (old === '0') return 'Layer 0 cannot be renamed.';
  if (/[<>/\\":;?*|=,`]/.test(nn)) return 'A layer name cannot hold < > / \\ " : ; ? * | = , or `.';
  if (doc.layers.some((l) => l.name.toLowerCase() === nn.toLowerCase() && l.name !== old)) return `Layer "${nn}" already exists.`;
  doc.layers = doc.layers.map((l) => (l.name === old ? { ...l, name: nn } : l));
  moveEntsLayer(doc, new Set([old]), nn);
  if (doc.current === old) doc.current = nn;
  return null;
}
function moveEntsLayer(doc, from, to) {
  const fix = (list) => list.map((e) => {
    let n = e;
    if (from.has(e.layer)) n = { ...n, layer: to };
    if (Array.isArray(e.attribs) && e.attribs.some((a) => from.has(a.layer))) n = { ...n, attribs: e.attribs.map((a) => (from.has(a.layer) ? { ...a, layer: to } : a)) };
    return n;
  });
  doc.ents = fix(doc.ents || []);
  if (Array.isArray(doc._model)) doc._model = fix(doc._model);
  if (doc._bedit && Array.isArray(doc._bedit.model)) doc._bedit.model = fix(doc._bedit.model);
  for (const L of doc.layouts || []) if (Array.isArray(L.ents)) L.ents = fix(L.ents);
  for (const b of Object.values(doc.blocks || {})) if (b && Array.isArray(b.ents)) b.ents = fix(b.ents);
  for (const L of doc.layouts || []) for (const vp of L.viewports || []) if (vp.frozenLayers) vp.frozenLayers = vp.frozenLayers.filter((n) => !from.has(n));
}
/** Move every object on the `from` layers to `to`, then delete those layers (LAYMRG). In place; returns count of layers removed. */
export function mergeLayers(doc, from, to) {
  const s = new Set(from.filter((n) => n !== to && n !== '0'));
  if (!s.size || !doc.layers.some((l) => l.name === to)) return 0;
  moveEntsLayer(doc, s, to);
  doc.layers = doc.layers.filter((l) => !s.has(l.name));
  if (s.has(doc.current)) doc.current = to;
  return s.size;
}
/** Patch several layers (in place). Freezing / turning off never touches the current layer's freeze. */
export function patchLayers(doc, names, patch) {
  const s = new Set(names);
  doc.layers = doc.layers.map((l) => {
    if (!s.has(l.name)) return l;
    const n = { ...l, ...patch };
    if (n.frozen && l.name === doc.current) n.frozen = false;
    for (const k of Object.keys(n)) if (n[k] === undefined) delete n[k];
    return n;
  });
}
