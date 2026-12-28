// 2DCAD — dynamic blocks. Pure, no DOM.
//
// A block definition may carry `dyn: { params: Param[], actions: Action[] }` (block coordinates, like its objects).
//  Param  { name, type:'linear', p1, p2, value?, vset?, end? }         distance; value = length along p1→p2
//         { name, type:'point', p, value? }                              value = offset [dx,dy] of the point
//         { name, type:'rotation', c, r, a0, value?, vset? }            value = angle (radians) added to a0
//         { name, type:'flip', p1, p2, value? }                          value 0 | 1 (mirrored about p1→p2)
//         { name, type:'visibility', p, states:[{ name, hidden:[ids] }], value? }   value = state name
//         { name, type:'lookup', p, cols:[param names], rows:[{ label, vals:[...] }], value? }   value = row label
//  vset   { type:'list', list:[n...] } | { type:'incr', incr, min, max }
//  Action { name, type:'stretch'|'move'|'rotate'|'flip', param, ids:[object ids], frame?:[x0,y0,x1,y1], end?:'p1'|'p2' }
// An insert of a dynamic block points at a per-insert anonymous block (`*U<n>`, `dynOf` = definition name) holding its
// evaluated geometry, and keeps `dynBlock` (definition name) and `dyn` (values by parameter name). Everything that
// draws, plots or writes DXF/DWG sees an ordinary block; only grips and the Properties palette know the parameters.
import * as G from './geom.js';

const clone = (x) => JSON.parse(JSON.stringify(x));
const hyp = Math.hypot;
const EPS = 1e-9;
export const PARAM_TYPES = ['linear', 'point', 'rotation', 'flip', 'visibility', 'lookup'];
export const PARAM_PREFIX = { linear: 'Distance', point: 'Position', rotation: 'Angle', flip: 'Flip state', visibility: 'Visibility', lookup: 'Lookup' };
export const ACTIONS_FOR = { linear: ['stretch', 'move'], point: ['move', 'stretch'], rotation: ['rotate'], flip: ['flip'], visibility: [], lookup: [] };
const ACTION_ORDER = { stretch: 0, move: 1, rotate: 2, flip: 3 };
export const CUSTOM = '<Custom>';

export const dynOf = (blk) => (blk && blk.dyn && Array.isArray(blk.dyn.params) && blk.dyn.params.length ? blk.dyn : null);
/** Definition name of an insert (the dynamic block it came from, or its own block). */
export const defName = (ins) => (ins && (ins.dynBlock || ins.block)) || '';
export function defOf(doc, ins) { const b = doc && doc.blocks && doc.blocks[defName(ins)]; return dynOf(b) ? b : null; }
export const isDynamic = (doc, ins) => !!(ins && ins.type === 'insert' && defOf(doc, ins));
export const paramOf = (dyn, name) => (dyn ? dyn.params.find((p) => p.name === name) || null : null);

export function nextParamName(dyn, type) {
  const pre = PARAM_PREFIX[type] || 'Parameter';
  for (let i = 1; ; i++) if (!paramOf(dyn, pre + i)) return pre + i;
}
export function nextActionName(dyn, type) {
  const pre = type[0].toUpperCase() + type.slice(1);
  for (let i = 1; ; i++) if (!(dyn.actions || []).some((a) => a.name === pre + i)) return pre + i;
}

const unit = (a, b) => { const l = hyp(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
/** Default (as drawn) value of a parameter. */
export function baseValue(p) {
  switch (p.type) {
    case 'linear': return hyp(p.p2[0] - p.p1[0], p.p2[1] - p.p1[1]);
    case 'point': return [0, 0];
    case 'rotation': return 0;
    case 'flip': return 0;
    case 'visibility': return (p.states && p.states[0] && p.states[0].name) || '';
    case 'lookup': return (p.rows && p.rows[0] && p.rows[0].label) || CUSTOM;
    default: return null;
  }
}
export const defaultValue = (p) => (p.value !== undefined ? clone(p.value) : baseValue(p));

/** Snap a number to the parameter's value set (nearest list value, or min + k·incr inside [min, max]). */
export function clampValue(p, v) {
  if (p.type === 'flip') return v ? 1 : 0;
  if (typeof v !== 'number' || !isFinite(v)) return defaultValue(p);
  const vs = p.vset;
  if (p.type === 'linear' && !vs) return Math.max(0, v);
  if (!vs) return v;
  if (vs.type === 'list' && vs.list && vs.list.length) {
    let best = vs.list[0]; for (const x of vs.list) if (Math.abs(x - v) < Math.abs(best - v)) best = x; return best;
  }
  if (vs.type === 'incr') {
    const lo = isFinite(vs.min) ? vs.min : (p.type === 'linear' ? 0 : -Infinity), hi = isFinite(vs.max) ? vs.max : Infinity;
    let x = Math.min(hi, Math.max(lo, v));
    if (vs.incr > 0) { const o = isFinite(lo) ? lo : 0; x = o + Math.round((x - o) / vs.incr) * vs.incr; if (x > hi + EPS) x -= vs.incr; if (x < lo - EPS) x += vs.incr; }
    return +x.toFixed(10);
  }
  return v;
}
/** The value choices shown as a list (Properties dropdown): list value set, visibility states, lookup rows. */
export function choices(p) {
  if (p.type === 'visibility') return (p.states || []).map((s) => s.name);
  if (p.type === 'lookup') return [...(p.rows || []).map((r) => r.label), CUSTOM];
  if (p.type === 'flip') return ['Not flipped', 'Flipped'];
  if (p.vset && p.vset.type === 'list') return p.vset.list.slice();
  return null;
}

const sameVal = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-6 : String(a) === String(b));
/**
 * Complete value set for a definition: defaults ← given values; then a lookup with a row label pushes its row's values,
 * and any lookup whose columns now match a row shows that row (reverse lookup), otherwise <Custom>.
 */
export function resolve(def, values = {}, changed = null) {
  const dyn = dynOf(def); if (!dyn) return {};
  const V = {};
  for (const p of dyn.params) {
    let v = values[p.name] !== undefined ? clone(values[p.name]) : defaultValue(p);
    if (p.type === 'linear' || p.type === 'rotation' || p.type === 'flip') v = clampValue(p, Number(v));
    if (p.type === 'visibility' && !(p.states || []).some((s) => s.name === v)) v = baseValue(p);
    if (p.type === 'point' && !(Array.isArray(v) && v.length === 2)) v = [0, 0];
    V[p.name] = v;
  }
  const lookups = dyn.params.filter((p) => p.type === 'lookup');
  for (const L of lookups) { // forward: a row just picked drives its columns
    if (changed !== L.name) continue;
    const row = (L.rows || []).find((r) => r.label === V[L.name]);
    if (row) (L.cols || []).forEach((cn, i) => { const p = paramOf(dyn, cn); if (p && row.vals[i] !== undefined && row.vals[i] !== '') V[cn] = p.type === 'visibility' ? String(row.vals[i]) : clampValue(p, Number(row.vals[i])); });
  }
  for (const L of lookups) { // reverse
    const row = (L.rows || []).find((r) => (L.cols || []).every((cn, i) => r.vals[i] === undefined || r.vals[i] === '' || sameVal(V[cn], p2v(paramOf(dyn, cn), r.vals[i]))));
    V[L.name] = row ? row.label : CUSTOM;
  }
  return V;
}
const p2v = (p, x) => (!p ? x : p.type === 'visibility' ? String(x) : Number(x));
/** Values after setting one parameter (value-set snapping and lookups applied). */
export function setValue(def, values, name, v) {
  const dyn = dynOf(def); const p = paramOf(dyn, name); if (!p) return resolve(def, values);
  let x = v;
  if (p.type === 'linear' || p.type === 'rotation') x = clampValue(p, Number(v));
  else if (p.type === 'flip') x = (v === 'Flipped' || v === 1 || v === true || v === '1') ? 1 : 0;
  return resolve(def, { ...values, [name]: x }, name);
}

/** Displacement that a linear / point parameter's actions apply. */
function shiftOf(p, v, end) {
  if (p.type === 'point') return v;
  const d = v - baseValue(p), u = unit(p.p1, p.p2), s = end === 'p1' ? -1 : 1;
  return [u[0] * d * s, u[1] * d * s];
}
/** Evaluated objects (block coordinates) of a definition for a set of values. */
export function evaluate(def, values, doc = null) {
  const dyn = dynOf(def);
  const ents = clone(def.ents || []);
  if (!dyn) return ents;
  const V = resolve(def, values);
  const byId = new Map(ents.map((e, i) => [e.id, i]));
  const acts = [...(dyn.actions || [])].sort((a, b) => (ACTION_ORDER[a.type] ?? 9) - (ACTION_ORDER[b.type] ?? 9));
  for (const a of acts) {
    const p = paramOf(dyn, a.param); if (!p) continue;
    const v = V[p.name];
    const each = (fn) => { for (const id of a.ids || []) { const i = byId.get(id); if (i === undefined) continue; const n = fn(ents[i]); if (n) ents[i] = { ...n, id: ents[i].id }; } };
    if (a.type === 'stretch' || a.type === 'move') {
      if (p.type !== 'linear' && p.type !== 'point') continue;
      const [dx, dy] = shiftOf(p, v, a.end);
      if (Math.abs(dx) < EPS && Math.abs(dy) < EPS) continue;
      if (a.type === 'move' || !a.frame) each((e) => G.transform(e, G.matTranslate(dx, dy)));
      else {
        const f = a.frame, r = [Math.min(f[0], f[2]), Math.min(f[1], f[3]), Math.max(f[0], f[2]), Math.max(f[1], f[3])];
        each((e) => { try { return G.stretch(e, r, dx, dy, doc); } catch { return null; } });
      }
    } else if (a.type === 'rotate' && p.type === 'rotation') {
      if (Math.abs(v) < EPS) continue;
      const M = G.matRotate(v, p.c[0], p.c[1]); each((e) => G.transform(e, M));
    } else if (a.type === 'flip' && p.type === 'flip') {
      if (!v) continue;
      const M = G.matMirror(p.p1, p.p2); each((e) => G.transform(e, M));
    }
  }
  const vis = dyn.params.find((p) => p.type === 'visibility');
  if (vis) {
    const st = (vis.states || []).find((s) => s.name === V[vis.name]);
    if (st && st.hidden && st.hidden.length) { const h = new Set(st.hidden); return ents.filter((e) => !h.has(e.id)); }
  }
  return ents;
}

/** Custom grips in block coordinates: [{ pt, param, shape:'arrow'|'point'|'circle'|'triangle'|'dropdown', ang }]. */
export function gripsLocal(def, values) {
  const dyn = dynOf(def); if (!dyn) return [];
  const V = resolve(def, values), out = [];
  for (const p of dyn.params) {
    const v = V[p.name];
    switch (p.type) {
      case 'linear': {
        const u = unit(p.p1, p.p2);
        if (p.end === 'p1') { const b = baseValue(p); out.push({ pt: [p.p2[0] - u[0] * v, p.p2[1] - u[1] * v], param: p.name, shape: 'arrow', ang: Math.atan2(-u[1], -u[0]) }); void b; }
        else out.push({ pt: [p.p1[0] + u[0] * v, p.p1[1] + u[1] * v], param: p.name, shape: 'arrow', ang: Math.atan2(u[1], u[0]) });
        break;
      }
      case 'point': out.push({ pt: [p.p[0] + v[0], p.p[1] + v[1]], param: p.name, shape: 'point' }); break;
      case 'rotation': { const a = (p.a0 || 0) + v; out.push({ pt: [p.c[0] + p.r * Math.cos(a), p.c[1] + p.r * Math.sin(a)], param: p.name, shape: 'circle' }); break; }
      case 'flip': {
        const m = [(p.p1[0] + p.p2[0]) / 2, (p.p1[1] + p.p2[1]) / 2], u = unit(p.p1, p.p2), n = v ? [u[1], -u[0]] : [-u[1], u[0]];
        out.push({ pt: m, param: p.name, shape: 'triangle', ang: Math.atan2(n[1], n[0]) }); break;
      }
      case 'visibility': case 'lookup': out.push({ pt: p.p.slice(), param: p.name, shape: 'dropdown' }); break;
      default: break;
    }
  }
  return out;
}
/** Grips of an insert in world coordinates (for grips.js). */
export function insertGrips(ins, doc) {
  const def = defOf(doc, ins); if (!def) return [];
  const M = insertMatrix(ins, def);
  const rot = ins.rot || 0, mir = (ins.sx ?? 1) * (ins.sy ?? 1) < 0;
  return gripsLocal(def, ins.dyn || {}).map((g) => ({ ...g, pt: apply(M, g.pt), ang: g.ang == null ? undefined : (mir ? Math.PI - g.ang : g.ang) + rot }));
}
export function insertMatrix(ins, def) {
  const base = (def && def.base) || [0, 0];
  const sx = ins.sx == null ? 1 : ins.sx, sy = ins.sy == null ? 1 : ins.sy;
  return G.matMul(G.matTranslate(ins.x || 0, ins.y || 0), G.matMul(G.matRotate(ins.rot || 0), G.matMul(G.matScaleXY ? G.matScaleXY(sx, sy) : [sx, 0, 0, sy, 0, 0], G.matTranslate(-base[0], -base[1]))));
}
export const apply = (M, p) => [M[0] * p[0] + M[2] * p[1] + M[4], M[1] * p[0] + M[3] * p[1] + M[5]];
export function invert(M) {
  const [a, b, c, d, e, f] = M, k = a * d - b * c;
  if (Math.abs(k) < 1e-15) return [1, 0, 0, 1, 0, 0];
  return [d / k, -b / k, -c / k, a / k, (c * f - d * e) / k, (b * e - a * f) / k];
}
/** Value a grip drag to world point q gives (block coordinates worked out through the insert). */
export function valueFromPoint(def, ins, name, q) {
  const p = paramOf(dynOf(def), name); if (!p) return undefined;
  const L = apply(invert(insertMatrix(ins, def)), q);
  switch (p.type) {
    case 'linear': {
      const u = unit(p.p1, p.p2);
      return clampValue(p, p.end === 'p1' ? (p.p2[0] - L[0]) * u[0] + (p.p2[1] - L[1]) * u[1] : (L[0] - p.p1[0]) * u[0] + (L[1] - p.p1[1]) * u[1]);
    }
    case 'point': return [L[0] - p.p[0], L[1] - p.p[1]];
    case 'rotation': return clampValue(p, Math.atan2(L[1] - p.c[1], L[0] - p.c[0]) - (p.a0 || 0));
    default: return undefined;
  }
}

// ------------------------------------------------------------------ per-insert anonymous blocks
/** Every list of objects in the doc (model, layouts, block definitions), with the editor's parked model. */
export function allLists(doc) {
  const lists = [doc.ents];
  if (doc._bedit && doc._bedit.model) lists.push(doc._bedit.model);
  if (Array.isArray(doc._model)) lists.push(doc._model);
  for (const l of doc.layouts || []) if (Array.isArray(l.ents)) lists.push(l.ents);
  for (const b of Object.values(doc.blocks || {})) if (Array.isArray(b.ents)) lists.push(b.ents);
  return lists.filter((l) => Array.isArray(l));
}
function sharedBy(doc, bname, id) {
  for (const L of allLists(doc)) for (const e of L) if (e.type === 'insert' && e.block === bname && e.id !== id) return true;
  return false;
}
export function nextAnon(doc, pre = '*U') { for (let i = 1; ; i++) if (!doc.blocks[pre + i]) return pre + i; }
/** A dynamic insert with new values: (re)writes its own anonymous block in doc.blocks, returns the new insert. */
export function applyValues(doc, ins, values, changed = null) {
  const name = defName(ins), def = doc.blocks && doc.blocks[name];
  if (!dynOf(def)) return ins;
  const V = changed ? setValue(def, values, changed, values[changed]) : resolve(def, values);
  const ents = evaluate(def, V, doc);
  let u = ins.dynBlock && ins.block !== name && doc.blocks[ins.block] && doc.blocks[ins.block].dynOf === name ? ins.block : null;
  if (u && sharedBy(doc, u, ins.id)) u = null;
  if (!u) u = nextAnon(doc);
  doc.blocks = { ...doc.blocks, [u]: { base: (def.base || [0, 0]).slice(), ents, dynOf: name } };
  return { ...ins, block: u, dynBlock: name, dyn: V };
}
/** Insert that still points straight at a dynamic definition (just placed) → needs its anonymous block. */
export const needsInit = (doc, ins) => !!(ins && ins.type === 'insert' && !ins.dynBlock && dynOf(doc.blocks && doc.blocks[ins.block]));
/** After a definition changed: re-evaluate every insert of it; drop anonymous copies nobody uses. Returns count. */
export function refreshAll(doc, name) {
  let n = 0;
  for (const L of allLists(doc)) {
    for (let i = 0; i < L.length; i++) {
      const e = L[i];
      if (e.type !== 'insert' || (e.dynBlock !== name && !(e.block === name && dynOf(doc.blocks[name])))) continue;
      if (!dynOf(doc.blocks[name])) { L[i] = { ...e, block: name }; delete L[i].dynBlock; delete L[i].dyn; n++; continue; }
      L[i] = applyValues(doc, e, e.dyn || {}); n++;
    }
  }
  purgeAnon(doc);
  return n;
}
/** Remove anonymous dynamic copies (`dynOf`) that no insert refers to. */
export function purgeAnon(doc) {
  const used = new Set();
  for (const L of allLists(doc)) for (const e of L) if (e.type === 'insert') used.add(e.block);
  let changed = false; const b = { ...doc.blocks };
  for (const [k, v] of Object.entries(b)) if (v && v.dynOf && !used.has(k)) { delete b[k]; changed = true; }
  if (changed) doc.blocks = b;
}

// ------------------------------------------------------------------ authoring helpers (block editor)
/** Move every point-valued parameter / action field by matrix M (block editor open / save). */
export function transformDyn(dyn, M) {
  const d = clone(dyn);
  const P = (p) => apply(M, p);
  for (const p of d.params) {
    for (const k of ['p1', 'p2', 'p', 'c']) if (Array.isArray(p[k])) p[k] = P(p[k]);
  }
  for (const a of d.actions || []) if (a.frame) { const A = P([a.frame[0], a.frame[1]]), B = P([a.frame[2], a.frame[3]]); a.frame = [A[0], A[1], B[0], B[1]]; }
  return d;
}
/** Rename the object ids a dyn refers to (map old → new); ids without a mapping are dropped. */
export function remapIds(dyn, map) {
  const d = clone(dyn);
  const m = (ids) => (ids || []).map((id) => map.get(id)).filter((x) => x != null);
  for (const a of d.actions || []) a.ids = m(a.ids);
  for (const p of d.params) if (p.type === 'visibility') for (const s of p.states || []) s.hidden = m(s.hidden);
  return d;
}
/** Parameter nearest to point q (block coordinates) within tol, by its drawn geometry. */
export function paramAt(dyn, q, tol) {
  let best = null, bd = tol;
  const seg = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1; let t = ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l2; t = Math.max(0, Math.min(1, t)); return hyp(a[0] + t * dx - q[0], a[1] + t * dy - q[1]); };
  for (const p of (dyn && dyn.params) || []) {
    let d = Infinity;
    if (p.type === 'linear' || p.type === 'flip') d = seg(p.p1, p.p2);
    else if (p.type === 'rotation') d = Math.min(hyp(q[0] - p.c[0], q[1] - p.c[1]), Math.abs(hyp(q[0] - p.c[0], q[1] - p.c[1]) - p.r));
    else d = hyp(q[0] - p.p[0], q[1] - p.p[1]);
    if (d <= bd) { bd = d; best = p; }
  }
  return best;
}
/** Short description of a parameter (BACTION prompts, listings). */
export function describe(p) {
  const f = (n) => +Number(n).toFixed(4);
  switch (p.type) {
    case 'linear': return `${p.name} (linear, ${f(baseValue(p))}${p.vset ? p.vset.type === 'list' ? `, list ${p.vset.list.join(', ')}` : `, increment ${p.vset.incr} from ${p.vset.min} to ${p.vset.max}` : ''})`;
    case 'visibility': return `${p.name} (visibility: ${(p.states || []).map((s) => s.name).join(', ')})`;
    case 'lookup': return `${p.name} (lookup: ${(p.rows || []).length} row(s))`;
    default: return `${p.name} (${p.type})`;
  }
}
