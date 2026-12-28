// 2DCAD — associative hatches: a hatch made by picking points remembers the objects around it (bnd ids) and
// the points picked (seeds), and is rebuilt when any of those objects changes. Pure module (no DOM).
import * as G from './geom.js';
import * as HT from './hatch.js';

const CURVES = new Set(['line', 'circle', 'arc', 'polyline', 'ellipse']);
const rootId = (id) => String(id).split('.')[0];
const center = (b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];

/** Curve entities (inserts expanded) of a set of top-level objects. */
function curvesOf(ents, doc) {
  const out = [];
  for (const e of ents) {
    if (e.type === 'insert') { try { for (const k of G.expandInsert(e, doc)) if (CURVES.has(k.type)) out.push(k); } catch { /* skip */ } }
    else if (CURVES.has(e.type)) out.push(e);
  }
  return out;
}

/** Ids of the objects whose geometry runs along the loops (two or more loop vertices on the object). */
export function boundaryIds(loops, ents, doc) {
  const bb = HT.loopsBBox(loops);
  const size = Math.max(1, bb[2] - bb[0], bb[3] - bb[1]);
  const tol = size * 1e-7 + 1e-9;
  const verts = loops.flat();
  const ids = new Set();
  for (const e of curvesOf(ents, doc)) {
    let b; try { b = G.bbox(e, doc); } catch { continue; }
    if (b[2] < bb[0] - tol || b[0] > bb[2] + tol || b[3] < bb[1] - tol || b[1] > bb[3] + tol) continue;
    let n = 0;
    for (const v of verts) { let d = Infinity; try { d = G.dist(e, v, doc); } catch { /* */ } if (d <= tol && ++n >= 2) break; }
    if (n >= 2) ids.add(rootId(e.id));
  }
  return [...ids];
}

function refsOf(ids, byId, doc) {
  const refs = {};
  for (const id of ids) { const e = byId.get(id); if (!e) continue; try { refs[id] = center(G.bbox(e, doc)); } catch { /* */ } }
  return refs;
}

/** Mark a new hatch as associative: seeds = points picked, picksLoops = loops found for each pick. */
export function makeAssociative(hatch, seeds, picksLoops, ents, doc) {
  const ids = boundaryIds(picksLoops.flat(), ents, doc);
  if (!ids.length) return hatch;
  const byId = new Map(ents.map((e) => [e.id, e]));
  return { ...hatch, assoc: true, bnd: ids, seeds: seeds.map((p) => [p[0], p[1]]), brefs: refsOf(ids, byId, doc) };
}

export const isAssoc = (h) => h && h.type === 'hatch' && h.assoc === true && Array.isArray(h.bnd) && h.bnd.length > 0;
export function dropAssoc(h) { const n = { ...h, assoc: false }; delete n.bnd; delete n.seeds; delete n.brefs; return n; }

/** Rebuild one associative hatch from its boundary objects. Returns the new hatch, or null if no boundary is found. */
export function rebuild(h, byId, doc) {
  const bents = h.bnd.map((id) => byId.get(id));
  if (bents.some((e) => !e)) return null;
  const curves = curvesOf(bents, doc);
  // how far the boundary moved on average (seed points travel with it)
  let dx = 0, dy = 0, n = 0;
  for (const e of bents) {
    const r = h.brefs && h.brefs[e.id]; if (!r) continue;
    try { const c = center(G.bbox(e, doc)); dx += c[0] - r[0]; dy += c[1] - r[1]; n++; } catch { /* */ }
  }
  if (n) { dx /= n; dy /= n; }
  let loops = [];
  if (Array.isArray(h.seeds) && h.seeds.length) {
    const R = HT.buildRegions(curves, { gapTol: h.gaptol || 0 });
    const seeds = [];
    for (const s of h.seeds) {
      const moved = [s[0] + dx, s[1] + dy];
      let L = R.pick(moved, h.style || 'normal'), used = moved;
      if (!L) { L = R.pick(s, h.style || 'normal'); used = s; }
      if (!L) return null;
      loops.push(...L); seeds.push(used);
    }
    const out = { ...h, loops, seeds, brefs: refsOf(h.bnd, byId, doc) };
    return out;
  }
  loops = HT.loopsFromObjects(curves);
  if (!loops.length) return null;
  return { ...h, loops, brefs: refsOf(h.bnd, byId, doc) };
}

/**
 * After an edit: touched = ids of objects changed or removed. Returns { updates:[hatch], } where every associative
 * hatch whose boundary changed is rebuilt, and one that was edited on its own (or lost a boundary object) lets go.
 */
export function refreshAssoc(ents, touched, doc) {
  const byId = new Map(ents.map((e) => [e.id, e]));
  const updates = [];
  for (const h of ents) {
    if (!isAssoc(h)) continue;
    const bTouched = h.bnd.some((id) => touched.has(id));
    const hTouched = touched.has(h.id);
    if (!bTouched && !hTouched) continue;
    if (!bTouched) { updates.push(dropAssoc(h)); continue; } // the hatch alone was moved or edited
    const n = rebuild(h, byId, doc);
    updates.push(n || dropAssoc(h));
  }
  return updates;
}
