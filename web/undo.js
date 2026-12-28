// Undo records that share entity objects instead of serialising the whole drawing.
// A record keeps the doc's settings, layers, blocks and layouts as JSON (small), and every entity list
// (model, paper, swapped-out model) as an array of references to the entity objects themselves.
// Entities are values: an edit puts a new object in place of the old one. To keep a stored record from
// being changed behind its back, each entity is frozen (deeply) the first time a record holds it.

const NOT_GEOM = new Set(['layers', 'current', 'layouts', 'activeSpace', 'activeVp', 'groups', 'constraints', 'cecolor', 'celtype',
  'celweight', 'celtscale', 'lwdisplay', 'ucs', 'views', 'layiso', 'modelPlot', 'insbase', 'cbarHidden', 'dconHidden', 'ctextstyle', 'cdimstyle', 'ctablestyle']);

export function deepFreeze(o) {
  if (o === null || typeof o !== 'object' || Object.isFrozen(o)) return o;
  Object.freeze(o);
  if (Array.isArray(o)) { for (let i = 0; i < o.length; i++) { const v = o[i]; if (v !== null && typeof v === 'object') deepFreeze(v); } }
  else for (const k in o) { const v = o[k]; if (v !== null && typeof v === 'object') deepFreeze(v); }
  return o;
}
const freezeList = (list) => { if (list) for (let i = 0; i < list.length; i++) { const e = list[i]; if (e && !Object.isFrozen(e)) deepFreeze(e); } return list; };

/** A record of doc as it is now. */
export function snapshot(doc) {
  const top = {};
  for (const k of Object.keys(doc)) if (k !== 'ents' && k !== '_model' && k !== 'layouts') top[k] = doc[k];
  const lays = Array.isArray(doc.layouts) ? doc.layouts : null;
  const rec = {
    meta: JSON.stringify(top),
    layouts: lays ? JSON.stringify(lays.map((l) => { const c = { ...l }; delete c.ents; return c; })) : null,
    layEnts: lays ? lays.map((l) => (Array.isArray(l.ents) ? freezeList(l.ents.slice()) : l.ents)) : null,
    ents: freezeList((doc.ents || []).slice()),
    model: Array.isArray(doc._model) ? freezeList(doc._model.slice()) : undefined,
    hasLayouts: 'layouts' in doc,
  };
  return rec;
}
/** A working doc from a record (fresh settings objects; entity lists are new arrays of the same objects). */
export function restore(rec) {
  const d = JSON.parse(rec.meta);
  d.ents = rec.ents.slice();
  if (rec.model) d._model = rec.model.slice();
  if (rec.layouts) {
    const L = JSON.parse(rec.layouts);
    L.forEach((l, i) => { const e = rec.layEnts[i]; l.ents = Array.isArray(e) ? e.slice() : e === undefined ? undefined : e; if (l.ents === undefined) delete l.ents; });
    d.layouts = L;
  } else if (rec.hasLayouts) d.layouts = null;
  return d;
}
/** The part of a record's settings that bounding boxes and drawn geometry depend on. */
export function geomKey(rec) {
  if (rec._gk !== undefined) return rec._gk;
  const m = JSON.parse(rec.meta), o = {};
  for (const k of Object.keys(m).sort()) if (!NOT_GEOM.has(k)) o[k] = m[k];
  return (rec._gk = JSON.stringify(o));
}
