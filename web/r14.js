// 2DCAD — round 14 commands: the drafting flows a drafter expects by default. LINE / ARC continue, every ARC
// construction, CIRCLE Ttr / Tan-Tan-Tan, RECTANG modes, MOVE / COPY displacement, OFFSET Through / Erase / Layer /
// Multiple, FILLET Undo and Shift for a sharp corner, Quick TRIM / EXTEND, the smart DIM command, SELECTSIMILAR,
// COPYBASE / PASTEBLOCK / PASTEORIG, UNITS / -UNITS, -OSNAP. Screens and app state go through HOOKS (app.js).
import * as G from './geom.js';
import * as P from './cmdparse.js';
import * as X from './r14lib.js';
import { CMDS, styleProp, curDimStyle, rememberDim } from './commands.js';

const { fmt } = P;
const TAU = Math.PI * 2;
const isPt = (v) => Array.isArray(v) && typeof v[0] === 'number';
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const len = (v) => Math.hypot(v[0], v[1]);
const angOf = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
const polar = (c, r, a) => [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];
const deg = (r) => (r * 180) / Math.PI;
const Ln = (p, q) => ({ type: 'line', x1: p[0], y1: p[1], x2: q[0], y2: q[1] });
const CONT = '__continue', FIRST = '__first';
const CURVES = ['line', 'circle', 'arc', 'polyline', 'ellipse', 'spline', 'xline', 'ray'];

/** Filled in by the app: getVar, setVar, clipStore, getClip, pickAt, similar, unitsDialog, osnapDialog, layerOf … */
export const HOOKS = {};
const V = (n, d) => { try { const v = HOOKS.getVar ? HOOKS.getVar(n) : undefined; return v === undefined ? d : v; } catch { return d; } };
const setV = (n, v) => { if (HOOKS.setVar) HOOKS.setVar(n, v); };
const R14 = {};

// remember where the last line or arc ended (for Enter at the first LINE / ARC prompt)
const noteEnd = (c, pt, dir, kind) => { c.st.lastCurve = { pt: pt.slice(), dir, kind }; };
function arcTravelEnd(a, s) {
  const [e1, e2] = X.arcEnds(a);
  return len(sub(e1, s)) < len(sub(e2, s)) ? { pt: e2, dir: a.a2 + Math.PI / 2 } : { pt: e1, dir: a.a1 - Math.PI / 2 };
}

// ------------------------------------------------------------------ LINE (Enter continues from the last line or arc)
R14.LINE = async (c) => {
  let first = await c.point('Specify first point:', { default: CONT });
  if (first === CONT) {
    const L = c.st.lastCurve;
    if (!L) { c.msg('No line or arc to continue.'); return; }
    if (L.kind === 'arc') {
      const d = await c.dist('Specify length of line:', { base: L.pt, preview: (q) => [Ln(L.pt, polar(L.pt, len(sub(q, L.pt)), L.dir))] });
      if (typeof d !== 'number' || !(d > 0)) return;
      const q = polar(L.pt, d, L.dir); c.add(Ln(L.pt, q)); noteEnd(c, q, L.dir, 'line'); first = L.pt; c.setLast(q);
      return lineLoop(c, L.pt, q, 1);
    }
    first = L.pt.slice(); c.setLast(first);
  }
  if (!isPt(first)) return;
  return lineLoop(c, first, first, 0);
};
async function lineLoop(c, first, p0, n0) {
  const segs = [];
  let n = n0;
  for (;;) {
    const kw = n >= 2 ? ['Close', 'Undo'] : ['Undo']; // Undo from the first "next point" (back to the first point)
    const p = await c.point('Specify next point', { base: p0, keywords: kw, preview: (q) => [Ln(p0, q)] });
    if (p === null || p === undefined) return;
    if (p === 'Undo' && !segs.length && n === 0) {
      const f = await c.point('Specify first point:'); if (!isPt(f)) return;
      first = f; p0 = f; continue;
    }
    if (p === 'Undo') {
      if (!segs.length) { c.msg('All segments already undone.'); continue; }
      c.remove([segs.pop()]); n--;
      const last = segs.length ? c.get(segs[segs.length - 1]) : null;
      p0 = last ? [last.x2, last.y2] : first; c.setLast(p0); continue;
    }
    if (p === 'Close') { c.add(Ln(p0, first)); noteEnd(c, first, angOf(p0, first), 'line'); return; }
    if (!isPt(p) || len(sub(p, p0)) < 1e-12) continue;
    const fx = c.deferred ? c.deferred(p0) : null;
    if (fx) { if (p0 === first) first = fx; p0 = fx; }
    segs.push(c.add(Ln(p0, p)).id); n++; noteEnd(c, p, angOf(p0, p), 'line'); p0 = p;
  }
}

// ------------------------------------------------------------------ ARC: every construction
const ARC_VARIANTS = ['3P', 'SCE', 'SCA', 'SCL', 'SEA', 'SED', 'SER', 'CSE', 'CSA', 'CSL', 'CONT'];
R14.ARC = async (c) => {
  const v0 = await c.point('Specify start point of arc or [Center]', { keywords: ['Center'], hiddenKw: ARC_VARIANTS, default: CONT });
  if (v0 === null || v0 === undefined) return;
  const plan = typeof v0 === 'string' && v0 !== 'Center' && v0 !== CONT ? v0 : null;
  const addArc = (a, s) => { if (!a || !(a.r > 0)) { c.msg('Those points do not make an arc.'); return; } c.add(a); const t = arcTravelEnd(a, s); noteEnd(c, t.pt, t.dir, 'arc'); c.setLast(t.pt); };
  if (v0 === CONT || plan === 'CONT') {
    const L = c.st.lastCurve; if (!L) { c.msg('No line or arc to continue.'); return; }
    const s = L.pt;
    const e = await c.point('Specify end point of arc (hold Ctrl to switch direction):', { base: s, preview: (q) => { const a = X.arcSED(s, q, L.dir); return a ? [a] : []; } });
    if (!isPt(e)) return;
    addArc(X.arcSED(s, e, L.dir), s); return;
  }
  if (v0 === 'Center' || (plan && plan[0] === 'C')) {
    const ce = await c.point('Specify center point of arc:'); if (!isPt(ce)) return;
    const s = await c.point('Specify start point of arc:', { base: ce }); if (!isPt(s)) return;
    return arcFromCentre(c, s, ce, plan ? plan[2] : null, addArc);
  }
  const s = isPt(v0) ? v0 : await c.point('Specify start point of arc:');
  if (!isPt(s)) return;
  let k = plan ? { C: 'Center', E: 'End', P: null }[plan[1]] : undefined;
  if (k === undefined) k = await c.point('Specify second point of arc or [Center/End]', { base: s, keywords: ['Center', 'End'] });
  if (k === null && plan !== '3P') return;
  if (isPt(k) || plan === '3P') {
    const p2 = isPt(k) ? k : await c.point('Specify second point of arc:', { base: s }); if (!isPt(p2)) return;
    const p3 = await c.point('Specify end point of arc:', { base: p2, preview: (q) => { const a = P.arcFrom3(s, p2, q); return a ? [{ type: 'arc', ...a }] : [Ln(s, q)]; } });
    if (!isPt(p3)) return;
    const a = P.arcFrom3(s, p2, p3); if (!a) { c.msg('Points are collinear.'); return; }
    const arc = { type: 'arc', ...a };
    c.add(arc);
    const t = len(sub(X.arcEnds(arc)[0], p3)) < len(sub(X.arcEnds(arc)[1], p3)) ? { pt: p3, dir: arc.a1 - Math.PI / 2 } : { pt: p3, dir: arc.a2 + Math.PI / 2 };
    noteEnd(c, t.pt, t.dir, 'arc'); return;
  }
  if (k === 'Center') {
    const ce = await c.point('Specify center point of arc:', { base: s }); if (!isPt(ce)) return;
    return arcFromCentre(c, s, ce, plan ? plan[2] : null, addArc);
  }
  if (k === 'End') {
    const e = await c.point('Specify end point of arc:', { base: s }); if (!isPt(e)) return;
    let o = plan ? { E: 'Center', A: 'Angle', D: 'Direction', R: 'Radius' }[plan[2]] : null;
    if (!o || o === 'Center') {
      const r = await c.point('Specify center point of arc (hold Ctrl to switch direction) or [Angle/Direction/Radius]', { keywords: o ? [] : ['Angle', 'Direction', 'Radius'], preview: (q) => [X.arcSCE(s, q, e)] });
      if (r === null || r === undefined) return;
      if (isPt(r)) { addArc(X.arcSCE(s, r, e), s); return; }
      o = r;
    }
    if (o === 'Angle') {
      const A = await c.angle('Specify included angle (hold Ctrl to switch direction):', { base: s, preview: (q) => { const a = X.arcSEA(s, e, angOf(s, q)); return a ? [a] : []; } });
      if (typeof A !== 'number') return; addArc(X.arcSEA(s, e, A), s); return;
    }
    if (o === 'Direction') {
      const D = await c.angle('Specify tangent direction for the start point of arc (hold Ctrl to switch direction):', { base: s, preview: (q) => { const a = X.arcSED(s, e, angOf(s, q)); return a ? [a] : []; } });
      if (typeof D !== 'number') return; addArc(X.arcSED(s, e, D), s); return;
    }
    if (o === 'Radius') {
      const R = await c.dist('Specify radius of arc (hold Ctrl to switch direction):', { base: e, preview: (q) => { const a = X.arcSER(s, e, len(sub(q, e))); return a ? [a] : []; } });
      if (typeof R !== 'number') return; const a = X.arcSER(s, e, R); if (!a) { c.msg('The radius is too small for those points.'); return; } addArc(a, s);
    }
  }
};
async function arcFromCentre(c, s, ce, sub2, addArc) {
  let o = sub2 ? { E: null, A: 'Angle', L: 'chord Length' }[sub2] : undefined;
  if (o === undefined || o === null) {
    const e = await c.point('Specify end point of arc (hold Ctrl to switch direction) or [Angle/chord Length]', { base: ce, keywords: sub2 === 'E' ? [] : ['Angle', 'chord Length'], preview: (q) => [X.arcSCE(s, ce, q)] });
    if (e === null || e === undefined) return;
    if (isPt(e)) { addArc(X.arcSCE(s, ce, e), s); return; }
    o = e;
  }
  if (o === 'Angle') {
    const A = await c.angle('Specify included angle (hold Ctrl to switch direction):', { base: ce, preview: (q) => [X.arcSCA(s, ce, angOf(ce, q) - angOf(ce, s))] });
    if (typeof A !== 'number') return; addArc(X.arcSCA(s, ce, A), s); return;
  }
  const L = await c.dist('Specify length of chord (hold Ctrl to switch direction):', { base: s, preview: (q) => { const a = X.arcSCL(s, ce, len(sub(q, s))); return a ? [a] : []; } });
  if (typeof L !== 'number') return; const a = X.arcSCL(s, ce, L); if (!a) { c.msg('The chord is longer than the diameter.'); return; } addArc(a, s);
}

// ------------------------------------------------------------------ CIRCLE: center, 2P, 3P, Ttr, Tan-Tan-Tan
R14.CIRCLE = async (c) => {
  const old = CMDS.__CIRCLE0;
  const p = await c.point('Specify center point for circle or [3P/2P/Ttr (tan tan radius)]', { keywords: ['3P', '2P', 'Ttr'], hiddenKw: ['TTT', 'CD'] });
  if (p === null || p === undefined) return;
  const TANS = ['line', 'circle', 'arc'];
  if (p === 'Ttr') {
    const a = await c.entity('Specify point on object for first tangent of circle:', { types: TANS }); if (!a || typeof a === 'string') return;
    const b = await c.entity('Specify point on object for second tangent of circle:', { types: TANS }); if (!b || typeof b === 'string') return;
    const r0 = c.st.lastR || 0;
    const r = await c.dist(`Specify radius of circle${r0 ? ` <${fmt(r0)}>` : ''}:`, { default: r0 || undefined, preview: (q) => { const k = X.circleTTR(a.ent, a.pt, b.ent, b.pt, len(sub(q, b.pt))); return k ? [k] : []; } });
    if (typeof r !== 'number' || !(r > 0)) return;
    const k = X.circleTTR(a.ent, a.pt, b.ent, b.pt, r);
    if (!k) { c.msg('Circle does not exist.'); return; }
    c.add(k); c.st.lastR = r; return;
  }
  if (p === 'CD') {
    const ce = await c.point('Specify center point for circle:'); if (!isPt(ce)) return;
    const d0 = (c.st.lastR || 0) * 2;
    const d = await c.dist(`Specify diameter of circle${d0 ? ` <${fmt(d0)}>` : ''}:`, { base: ce, default: d0 || undefined, preview: (q) => [{ type: 'circle', cx: ce[0], cy: ce[1], r: len(sub(q, ce)) / 2 }] });
    if (typeof d !== 'number' || !(d > 0)) return;
    c.add({ type: 'circle', cx: ce[0], cy: ce[1], r: d / 2 }); c.st.lastR = d / 2; return;
  }
  if (p === 'TTT') {
    const picks = [];
    for (const w of ['first', 'second', 'third']) {
      const a = await c.entity(`Specify ${w} point on circle: _tan to`, { types: TANS }); if (!a || typeof a === 'string') return;
      picks.push(a);
    }
    const k = X.circleTTT(picks.map((q) => q.ent), picks.map((q) => q.pt));
    if (!k) { c.msg('Circle does not exist.'); return; }
    c.add(k); c.st.lastR = k.r; return;
  }
  // center, 2P and 3P keep the first flow (answer its first prompt with what was given here)
  let once = true;
  const c2 = Object.assign(Object.create(c), { point: (pr, o) => (once ? (once = false, Promise.resolve(p)) : c.point(pr, o)) });
  return old(c2);
};

// ------------------------------------------------------------------ RECTANG modes
R14.RECT = async (c) => {
  const m = (c.st.rect = c.st.rect || { fillet: 0, ch1: 0, ch2: 0, width: 0, rot: 0, elev: 0, thick: 0 });
  const modes = [m.fillet > 0 ? `Fillet=${fmt(m.fillet)}` : '', m.ch1 > 0 || m.ch2 > 0 ? `Chamfer=${fmt(m.ch1)} x ${fmt(m.ch2)}` : '', m.width > 0 ? `Width=${fmt(m.width)}` : '', m.rot ? `Rotation=${fmt(deg(m.rot))}` : ''].filter(Boolean);
  if (modes.length) c.msg(`Current rectangle modes:  ${modes.join('  ')}`);
  let a;
  for (;;) {
    a = await c.point('Specify first corner point or [Chamfer/Elevation/Fillet/Thickness/Width]', { keywords: ['Chamfer', 'Elevation', 'Fillet', 'Thickness', 'Width'] });
    if (a === null || a === undefined) return;
    if (isPt(a)) break;
    if (a === 'Chamfer') {
      const d1 = await c.dist(`Specify first chamfer distance for rectangles <${fmt(m.ch1)}>`, { default: m.ch1 }); if (typeof d1 !== 'number') return;
      const d2 = await c.dist(`Specify second chamfer distance for rectangles <${fmt(d1)}>`, { default: d1 }); if (typeof d2 !== 'number') return;
      m.ch1 = Math.max(0, d1); m.ch2 = Math.max(0, d2); if (m.ch1 || m.ch2) m.fillet = 0;
    } else if (a === 'Fillet') {
      const r = await c.dist(`Specify fillet radius for rectangles <${fmt(m.fillet)}>`, { default: m.fillet }); if (typeof r !== 'number') return;
      m.fillet = Math.max(0, r); if (m.fillet) { m.ch1 = 0; m.ch2 = 0; }
    } else if (a === 'Width') {
      const w = await c.dist(`Specify line width for rectangles <${fmt(m.width)}>`, { default: m.width }); if (typeof w === 'number') m.width = Math.max(0, w);
    } else if (a === 'Elevation') { const z = await c.dist(`Specify the elevation for rectangles <${fmt(m.elev)}>`, { default: m.elev }); if (typeof z === 'number') m.elev = z; }
    else if (a === 'Thickness') { const z = await c.dist(`Specify thickness for rectangles <${fmt(m.thick)}>`, { default: m.thick }); if (typeof z === 'number') m.thick = z; }
  }
  const mk = (w, h) => X.rectEnt(X.rectCorners(a, w, h, m.rot), m);
  let dims = null;
  for (;;) {
    const b = await c.point('Specify other corner point or [Area/Dimensions/Rotation]', { base: a, rubber: false, keywords: ['Area', 'Dimensions', 'Rotation'],
      preview: (q) => { let [w, h] = X.rectSize(a, q, m.rot); if (dims) { w = Math.sign(w || 1) * dims[0]; h = Math.sign(h || 1) * dims[1]; } return Math.abs(w) > 1e-12 && Math.abs(h) > 1e-12 ? [mk(w, h)] : []; } });
    if (b === null || b === undefined) return;
    if (b === 'Rotation') {
      const r = await c.angle(`Specify rotation angle or [Pick points] <${fmt(deg(m.rot))}>`, { base: a, default: m.rot, keywords: ['Pick points'] });
      if (r === 'Pick points') { const p1 = await c.point('Specify first point:'); if (!isPt(p1)) return; const p2 = await c.point('Specify second point:', { base: p1 }); if (!isPt(p2)) return; m.rot = angOf(p1, p2); }
      else if (typeof r === 'number') m.rot = r;
      continue;
    }
    if (b === 'Area') {
      const A = await c.dist(`Enter area of rectangle in current units <${fmt(c.st.rectArea || 100)}>`, { default: c.st.rectArea || 100 }); if (typeof A !== 'number' || !(A > 0)) return;
      c.st.rectArea = A;
      const k = await c.keyword('Calculate rectangle dimensions based on [Length/Width] <Length>:', ['Length', 'Width'], 'Length'); if (!k) return;
      const L = await c.dist(`Enter rectangle ${k.toLowerCase()} <${fmt(10)}>`, { default: 10 }); if (typeof L !== 'number' || !(L > 0)) return;
      const w = k === 'Length' ? L : A / L, h = k === 'Length' ? A / L : L;
      c.add(mk(w, h)); return;
    }
    if (b === 'Dimensions') {
      const w = await c.dist(`Specify length for rectangles <${fmt(c.st.rectW || 10)}>`, { default: c.st.rectW || 10 }); if (typeof w !== 'number' || !(w > 0)) return;
      const h = await c.dist(`Specify width for rectangles <${fmt(c.st.rectH || 10)}>`, { default: c.st.rectH || 10 }); if (typeof h !== 'number' || !(h > 0)) return;
      c.st.rectW = w; c.st.rectH = h; dims = [w, h]; continue;
    }
    if (!isPt(b)) continue;
    let [w, h] = X.rectSize(a, b, m.rot);
    if (dims) { w = Math.sign(w || 1) * dims[0]; h = Math.sign(h || 1) * dims[1]; }
    if (Math.abs(w) < 1e-12 || Math.abs(h) < 1e-12) { c.msg('Rectangle has zero size.'); return; }
    c.add(mk(w, h)); return;
  }
};

// ------------------------------------------------------------------ MOVE / COPY with Displacement
async function pickIds(c) { const ids = await c.select('Select objects:'); if (!ids || !ids.length) { c.msg('Nothing selected.'); return null; } return ids; }
const moved = (c, ids, d, cap = 400) => { const M = G.matTranslate(d[0], d[1]), out = []; for (const id of ids.slice(0, cap)) { const e = c.get(id); if (e) { try { out.push(G.transform(e, M)); } catch { /* */ } } } return out; };
function apply(c, ids, d, copy) { const M = G.matTranslate(d[0], d[1]); let n = 0; for (const id of ids) { const e = c.get(id); if (!e) continue; const t = G.transform(e, M); if (copy) c.add({ ...t, id: undefined, layer: e.layer, color: e.color }); else c.update({ ...t, id: e.id }); n++; } return n; }
async function askDisplacement(c) {
  const last = c.st.lastDisp || [0, 0];
  const d = await c.point(`Specify displacement <${fmt(last[0])}, ${fmt(last[1])}>:`, { default: last, nosnap: true });
  return isPt(d) ? d : null;
}
R14.MOVE = async (c) => {
  const ids = await pickIds(c); if (!ids) return;
  const b = await c.point('Specify base point or [Displacement] <Displacement>', { keywords: ['Displacement'], default: 'Displacement' });
  if (b === null || b === undefined) return;
  let d;
  if (b === 'Displacement') d = await askDisplacement(c);
  else if (isPt(b)) {
    const q = await c.point('Specify second point or <use first point as displacement>', { base: b, default: FIRST, preview: (q) => moved(c, ids, sub(q, b)) });
    if (q === null || q === undefined) return;
    d = q === FIRST ? b.slice() : isPt(q) ? sub(q, b) : null;
  }
  if (!d) return;
  c.st.lastDisp = d; c.msg(`${apply(c, ids, d, false)} object(s) moved.`); c.clearSel();
};
R14.COPY = async (c) => {
  const ids = await pickIds(c); if (!ids) return;
  let single = V('COPYMODE', 0) === 1;
  c.msg(`Current settings:  Copy mode = ${single ? 'Single' : 'Multiple'}`);
  let b;
  for (;;) {
    b = await c.point('Specify base point or [Displacement/mOde] <Displacement>', { keywords: ['Displacement', 'mOde'], default: 'Displacement' });
    if (b === 'mOde') { const k = await c.keyword(`Enter a copy mode option [Single/Multiple] <${single ? 'Single' : 'Multiple'}>:`, ['Single', 'Multiple'], single ? 'Single' : 'Multiple'); if (k) { single = k === 'Single'; setV('COPYMODE', single ? 1 : 0); } continue; }
    break;
  }
  if (b === null || b === undefined) return;
  if (b === 'Displacement') { const d = await askDisplacement(c); if (d) { c.st.lastDisp = d; apply(c, ids, d, true); } c.clearSel(); return; }
  if (!isPt(b)) return;
  const made = [];
  let first = true;
  for (;;) {
    const kws = first ? ['Array'] : ['Array', 'Exit', 'Undo'];
    const q = await c.point(first ? 'Specify second point or [Array] <use first point as displacement>' : 'Specify second point or [Array/Exit/Undo] <Exit>', { base: b, keywords: kws, default: first ? FIRST : 'Exit', preview: (q) => moved(c, ids, sub(q, b)) });
    if (q === null || q === undefined || q === 'Exit') break;
    if (q === FIRST) { apply(c, ids, b, true); break; }
    if (q === 'Undo') { const last = made.pop(); if (last) c.remove(last); else c.msg('Nothing to undo.'); continue; }
    if (q === 'Array') {
      const n = await c.string(`Enter number of items to array <${c.st.copyArrN || 2}>:`, { default: String(c.st.copyArrN || 2) });
      const k = parseInt(n, 10); if (!(k >= 2 && k <= 10000)) { c.msg('Requires a whole number from 2 to 10000.'); continue; }
      c.st.copyArrN = k; let fit = false;
      let s = await c.point('Specify second point or [Fit]', { base: b, keywords: ['Fit'], preview: (q2) => { const o = []; for (let i = 1; i < k; i++) o.push(...moved(c, ids, sub(q2, b).map((v) => (v * i) / (fit ? k - 1 : 1)), 100)); return o; } });
      if (s === 'Fit') { fit = true; s = await c.point('Specify second point', { base: b }); }
      if (!isPt(s)) continue;
      const step = sub(s, b).map((v) => v / (fit ? k - 1 : 1)), batch = [];
      for (let i = 1; i < k; i++) { const before = c.doc.ents.length; apply(c, ids, step.map((v) => v * i), true); for (const e of c.doc.ents.slice(before)) batch.push(e.id); }
      made.push(batch); first = false; if (single) break; continue;
    }
    if (!isPt(q)) continue;
    const before = c.doc.ents.length; apply(c, ids, sub(q, b), true); made.push(c.doc.ents.slice(before).map((e) => e.id));
    first = false; if (single) break;
  }
  c.clearSel();
};

// ------------------------------------------------------------------ OFFSET with Through / Erase / Layer / Multiple / Undo
R14.OFFSET = async (c) => {
  const st = (c.st.off = c.st.off || { erase: false, layer: 'Source' });
  st.erase = !!V('OFFSETERASE', st.erase ? 1 : 0); // OFFSETERASE holds the Erase setting
  const curDist = () => V('OFFSETDIST', -1);
  let d;
  for (;;) {
    c.msg(`Current settings: Erase source=${st.erase ? 'Yes' : 'No'}  Layer=${st.layer}  OFFSETGAPTYPE=${V('OFFSETGAPTYPE', 0)}`);
    const def = curDist() < 0 ? 'Through' : fmt(curDist());
    d = await c.dist(`Specify offset distance or [Through/Erase/Layer] <${def}>`, { keywords: ['Through', 'Erase', 'Layer'], default: curDist() < 0 ? 'Through' : curDist() });
    if (d === null || d === undefined) return;
    if (d === 'Erase') { const k = await c.keyword(`Erase source object after offsetting? [Yes/No] <${st.erase ? 'Yes' : 'No'}>:`, ['Yes', 'No'], st.erase ? 'Yes' : 'No'); if (k) { st.erase = k === 'Yes'; try { setV('OFFSETERASE', st.erase ? 1 : 0); } catch { /* */ } } continue; }
    if (d === 'Layer') { const k = await c.keyword(`Enter layer option for offset objects [Current/Source] <${st.layer}>:`, ['Current', 'Source'], st.layer); if (k) st.layer = k; continue; }
    break;
  }
  const through = d === 'Through';
  if (!through) { if (typeof d !== 'number' || !(d > 0)) { if (typeof d === 'number') c.msg('Value must be positive and nonzero.'); return; } }
  setV('OFFSETDIST', through ? -1 : d);
  const made = [];
  const place = (ent, o) => { const n = c.add({ ...o, id: undefined, layer: st.layer === 'Current' ? c.doc.current : ent.layer, color: st.layer === 'Current' ? undefined : ent.color }); if (st.erase && c.get(ent.id)) c.remove([ent.id]); return n; };
  const off = (ent, dd, q) => { try { return G.offset(ent, dd, q); } catch { return null; } };
  for (;;) {
    const pick = await c.entity(`Select object to offset or [Exit/Undo] <Exit>:`, { types: CURVES, keywords: ['Exit', 'Undo'], default: 'Exit' });
    if (!pick || pick === 'Exit') return;
    if (pick === 'Undo') { const n = made.pop(); if (n) c.remove([n.id]); else c.msg('Nothing to undo.'); continue; }
    if (typeof pick === 'string') continue;
    let ent = pick.ent, multiple = false;
    for (;;) {
      const dist = (q) => (through ? G.dist(ent, q, c.doc) : d);
      const side = await c.point(`${through ? 'Specify through point' : 'Specify point on side to offset'} or [Exit/Multiple/Undo] <Exit>`, { keywords: ['Exit', 'Multiple', 'Undo'], default: 'Exit', nosnap: !through,
        preview: (q) => { const o = off(ent, dist(q), q); return o ? [o, ...(o.more || [])] : []; } });
      if (side === null || side === undefined || side === 'Exit') { if (multiple) break; return; }
      if (side === 'Multiple') { multiple = true; continue; }
      if (side === 'Undo') { const n = made.pop(); if (n) { c.remove([n.id]); if (multiple && made.length) ent = c.get(made[made.length - 1].id) || ent; } else c.msg('Nothing to undo.'); continue; }
      if (!isPt(side)) continue;
      const dd = dist(side); if (!(dd > 1e-12)) { c.msg('The point is on the object.'); continue; }
      const o = off(ent, dd, side);
      if (!o) { c.msg('Cannot offset that object.'); if (multiple) continue; break; }
      const n = place(ent, o); made.push(n);
      for (const x of o.more || []) made.push(place(ent, x)); // an offset that splits the shape gives more than one piece
      if (!multiple) break;
      ent = n; // Multiple: the next offset goes from the new copy, same distance
    }
  }
};

// ------------------------------------------------------------------ FILLET: Undo, Shift-select for a sharp corner, any line / arc / circle pair
const CORNER = ['line', 'arc', 'circle'];
R14.FILLET = async (c) => {
  let multiple = false;
  const hist = []; let said = false;
  for (;;) {
    const r0 = V('FILLETRAD', c.st.filletR || 0), tm = c.st.trimmode !== 0;
    if (!said && (said = true)) c.msg(`Current settings: Mode = ${tm ? 'TRIM' : 'NOTRIM'}, Radius = ${X.formatLength(r0, X.unitsOf(c.doc), true)}`);
    const a = await c.entity('Select first object or [Undo/Polyline/Radius/Trim/Multiple]', { types: CORNER, keywords: ['Undo', 'Polyline', 'Radius', 'Trim', 'Multiple'] });
    if (!a) return;
    if (a === 'Undo') { const h = hist.pop(); if (h) c.setEnts(h); else c.msg('Command has been completely undone.'); continue; }
    if (a === 'Radius') {
      const r = await c.dist(`Specify fillet radius <${fmt(r0)}>`, { default: r0 });
      if (typeof r === 'number' && r >= 0) { setV('FILLETRAD', r); c.st.filletR = r; } else if (typeof r === 'number') c.msg('Requires a positive value.');
      continue;
    }
    if (a === 'Trim') { const k = await c.keyword(`Enter Trim mode option [Trim/No trim] <${tm ? 'Trim' : 'No trim'}>:`, ['Trim', 'No trim'], tm ? 'Trim' : 'No trim'); if (k) c.st.trimmode = k === 'Trim' ? 1 : 0; continue; }
    if (a === 'Multiple') { multiple = true; continue; }
    if (a === 'Polyline') {
      const pk = await c.entity('Select 2D polyline or [Radius]:', { types: ['polyline'] });
      if (!pk || typeof pk === 'string') return;
      if (!(r0 > 0)) { c.msg('Radius is 0: polyline corners are already sharp.'); if (multiple) continue; return; }
      hist.push(c.doc.ents.slice());
      const res = G.filletPolyline(pk.ent, r0);
      if (res.count) c.update({ ...res.ent, id: pk.ent.id });
      c.msg(`${res.count} line${res.count === 1 ? ' was' : 's were'} filleted`);
      if (multiple) continue; return;
    }
    if (typeof a === 'string') continue;
    let done = false;
    while (!done) {
      const b = await c.entity('Select second object or shift-select to apply corner or [Radius]:', { types: CORNER, keywords: ['Radius'] });
      if (!b) return;
      if (b === 'Radius') { const r = await c.dist(`Specify fillet radius <${fmt(V('FILLETRAD', 0))}>`, { default: V('FILLETRAD', 0) }); if (typeof r === 'number' && r >= 0) { setV('FILLETRAD', r); c.st.filletR = r; } continue; }
      if (typeof b === 'string') continue;
      if (b.ent.id === a.ent.id) { c.msg('Cannot fillet an object to itself.'); continue; }
      const r = b.shift ? 0 : V('FILLETRAD', 0);
      const res = G.filletCurves(a.ent, a.pt, b.ent, b.pt, r, b.shift ? true : tm);
      if (!res) { c.msg('Those objects do not meet (parallel lines or curves that cannot be joined).'); continue; }
      if (res.tooBig) { c.msg('Radius is too large.'); continue; }
      hist.push(c.doc.ents.slice());
      if (res.e1 !== a.ent) { if (res.e1) c.update({ ...res.e1, id: a.ent.id }); else c.remove([a.ent.id]); }
      if (res.e2 !== b.ent) { if (res.e2) c.update({ ...res.e2, id: b.ent.id }); else c.remove([b.ent.id]); }
      if (res.join) c.add({ ...res.join, layer: a.ent.layer, color: a.ent.color });
      done = true;
    }
    if (!multiple) return;
  }
};

// ------------------------------------------------------------------ TRIM / EXTEND: Quick mode
const sameGeom = (a, b) => JSON.stringify({ ...a, id: 0 }) === JSON.stringify({ ...b, id: 0 });
async function quickTrimExtend(c, mode0, std) {
  if (V('TRIMEXTENDMODE', 1) === 0) return std(c);
  let edges = null; // null = every object is an edge
  const hist = [];
  c.msg(`Current settings: Projection=UCS, Edge=None, Mode=Quick`);
  const edgesFor = (ent, all) => {
    if (edges) return edges.map((id) => c.get(id)).filter((e) => e && e.id !== ent.id);
    if (!all && c.bbox) { const b = c.bbox(ent); if (b) { const m = Math.max(b[2] - b[0], b[3] - b[1]) * 0.01 + 1e-6; return c.visibleEnts([b[0] - m, b[1] - m, b[2] + m, b[3] + m]).filter((e) => e.id !== ent.id); } }
    return c.visibleEnts().filter((e) => e.id !== ent.id);
  };
  const one = (ent, pt, shift) => {
    const trim = (mode0 === 'trim') !== !!shift;
    try {
      if (trim) {
        if (!CURVES.includes(ent.type)) return false;
        const res = G.trim(ent, edgesFor(ent, false), pt, c.doc);
        if (!res || (res.length === 1 && sameGeom(res[0], ent))) {
          // nothing crosses it: Quick mode removes the whole object
          let crossed = false; for (const e of edgesFor(ent, false)) { try { if (G.intersect(ent, e, c.doc).length) { crossed = true; break; } } catch { /* */ } }
          if (crossed) return false;
          c.remove([ent.id]); return true;
        }
        c.replace(ent.id, res); return true;
      }
      if (!['line', 'arc', 'polyline'].includes(ent.type)) return false;
      const res = G.extend(ent, edgesFor(ent, true), pt, c.doc);
      if (!res || sameGeom(res, ent)) return false;
      c.update({ ...res, id: ent.id, layer: ent.layer, color: ent.color }); return true;
    } catch (er) { console.warn(er); return false; }
  };
  const many = (pairs, shift) => { let n = 0; for (const [e, p] of pairs) { const cur = c.get(e.id); if (cur && one(cur, p, shift)) n++; } return n; };
  const fencePairs = (pts) => {
    const out = [];
    for (let i = 0; i + 1 < pts.length; i++) {
      const s = Ln(pts[i], pts[i + 1]), r = [Math.min(pts[i][0], pts[i + 1][0]), Math.min(pts[i][1], pts[i + 1][1]), Math.max(pts[i][0], pts[i + 1][0]), Math.max(pts[i][1], pts[i + 1][1])];
      for (const e of c.visibleEnts(r)) { let xs = []; try { xs = G.intersect(e, s, c.doc); } catch { /* */ } if (xs.length && !out.some((o) => o[0].id === e.id)) out.push([e, xs[0]]); }
    }
    return out;
  };
  const crossPairs = (a, b) => {
    const r = P.rectFrom(a, b);
    return c.crossing(r).map((id) => c.get(id)).filter(Boolean).map((e) => { let q; try { q = G.nearest(e, [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2], c.doc); } catch { q = a; } return [e, q]; });
  };
  const word = mode0 === 'trim' ? 'trim or shift-select to extend' : 'extend or shift-select to trim';
  for (;;) {
    const kws = [mode0 === 'trim' ? 'cuTting edges' : 'Boundary edges', 'Fence', 'Crossing', 'mOde', 'Project', 'Erase'].concat(hist.length ? ['Undo'] : []);
    const pick = await c.entity(`Select object to ${word} or [${kws.join('/')}]:`, { types: null, keywords: kws, emptyPick: true });
    if (!pick) return;
    if (pick === 'Undo') { c.setEnts(hist.pop()); continue; }
    if (pick === 'cuTting edges' || pick === 'Boundary edges') {
      const ids = await c.select(`Select ${mode0 === 'trim' ? 'cutting' : 'boundary'} edges ... Select objects or <use all>:`);
      edges = ids && ids.length ? ids.slice() : null; c.clearSel(); continue;
    }
    if (pick === 'mOde') {
      const k = await c.keyword('Enter a trim mode option [Quick/Standard] <Quick>:', ['Quick', 'Standard'], 'Quick');
      if (k === 'Standard') { setV('TRIMEXTENDMODE', 0); return std(c); }
      continue;
    }
    if (pick === 'Project') { await c.keyword('Enter a projection option [None/Ucs/View] <Ucs>:', ['None', 'Ucs', 'View'], 'Ucs'); continue; }
    if (pick === 'Erase') { const ids = await c.select('Select objects to erase or <exit>:'); if (ids && ids.length) { hist.push(c.doc.ents.slice()); c.remove(ids); } c.clearSel(); continue; }
    if (pick === 'Fence') {
      const pts = []; const p0 = await c.point('Specify first fence point:'); if (!isPt(p0)) continue; pts.push(p0);
      for (;;) { const q = await c.point('Specify next fence point or [Undo]:', { base: pts[pts.length - 1], keywords: ['Undo'], preview: (q2) => [Ln(pts[pts.length - 1], q2)] }); if (q === 'Undo') { if (pts.length > 1) pts.pop(); continue; } if (!isPt(q)) break; pts.push(q); }
      const before = c.doc.ents.slice(); if (many(fencePairs(pts), false)) hist.push(before); continue;
    }
    if (pick === 'Crossing' || (pick && !pick.ent && isPt(pick.pt))) {
      const a = pick === 'Crossing' ? await c.point('Specify first corner:') : pick.pt; if (!isPt(a)) continue;
      const b = await c.point('Specify opposite corner:', { base: a, rubber: false, preview: (q) => [{ type: 'polyline', pts: [a, [q[0], a[1]], q, [a[0], q[1]]], closed: true }] }); if (!isPt(b)) continue;
      const before = c.doc.ents.slice(); if (many(crossPairs(a, b), pick.shift)) hist.push(before); continue;
    }
    if (typeof pick === 'string' || !pick.ent) continue;
    const before = c.doc.ents.slice();
    if (one(pick.ent, pick.pt, pick.shift)) hist.push(before);
    else c.msg(mode0 === 'trim' !== !!pick.shift ? 'No cut point found.' : 'Object does not intersect a boundary edge when extended.');
  }
}

// ------------------------------------------------------------------ DIM: one command, hover-driven
R14.DIM = async (c) => {
  const made = [];
  let layer = null;
  const style = () => styleProp(curDimStyle(c.doc));
  const put = (e) => { const n = rememberDim(c, { ...e, ...(layer ? { layer } : {}) }); made.push(n); return n; };
  const fitDim = (ent, q) => {
    if (ent.type === 'circle') { const v = sub(q, [ent.cx, ent.cy]), L = len(v) || 1; return { type: 'dim', kind: 'diameter', p1: [ent.cx, ent.cy], p2: [ent.cx + (v[0] / L) * ent.r, ent.cy + (v[1] / L) * ent.r], p3: q, ...style() }; }
    if (ent.type === 'arc') { const v = sub(q, [ent.cx, ent.cy]), L = len(v) || 1; return { type: 'dim', kind: 'radius', p1: [ent.cx, ent.cy], p2: [ent.cx + (v[0] / L) * ent.r, ent.cy + (v[1] / L) * ent.r], p3: q, ...style() }; }
    let p1, p2;
    if (ent.type === 'line') { p1 = [ent.x1, ent.y1]; p2 = [ent.x2, ent.y2]; }
    else if (ent.type === 'polyline' && ent.pts && ent.pts.length > 1) {
      // the segment under the cursor
      let bi = 0, bd = Infinity; for (let i = 0; i + 1 < ent.pts.length + (ent.closed ? 1 : 0); i++) { const a = ent.pts[i], b = ent.pts[(i + 1) % ent.pts.length]; const d = G.dist(Ln(a, b), q); if (d < bd) { bd = d; bi = i; } }
      p1 = ent.pts[bi].slice(0, 2); p2 = ent.pts[(bi + 1) % ent.pts.length].slice(0, 2);
    } else return null;
    const flat = Math.abs(p1[1] - p2[1]) < 1e-9 || Math.abs(p1[0] - p2[0]) < 1e-9;
    const e = { type: 'dim', kind: flat ? 'linear' : 'aligned', p1, p2, p3: q, ...style() };
    if (flat) e.dir = G.dimIsHorizontal(e) ? 'h' : 'v';
    return e;
  };
  const kws = ['Angular', 'Baseline', 'Continue', 'Ordinate', 'aliGn', 'Distribute', 'Layer', 'Undo'];
  for (;;) {
    const pick = await c.entity('Select objects or specify first extension line origin or [Angular/Baseline/Continue/Ordinate/aliGn/Distribute/Layer/Undo]', { types: ['line', 'circle', 'arc', 'polyline'], keywords: kws, emptyPick: true, hoverPreview: (ent, q) => { const d = fitDim(ent, q); return d ? [d] : []; } });
    if (!pick) return;
    if (pick === 'Undo') { const n = made.pop(); if (n) c.remove([n.id]); else c.msg('Nothing to undo.'); continue; }
    if (pick === 'Layer') { const s = await c.string(`Enter layer name or select an object to specify layer name or [Use current] <"${layer || 'Use current'}">:`, { default: '' }); if (s && s !== '.') { if (c.doc.layers.some((l) => l.name.toLowerCase() === String(s).toLowerCase())) layer = c.doc.layers.find((l) => l.name.toLowerCase() === String(s).toLowerCase()).name; else c.msg(`Layer "${s}" not found.`); } else if (s === '.') layer = null; continue; }
    if (pick === 'Angular') { await CMDS.DIMANGULAR(c); continue; }
    if (pick === 'Baseline') { await CMDS.DIMBASELINE(c); continue; }
    if (pick === 'Continue') { await CMDS.DIMCONTINUE(c); continue; }
    if (pick === 'Ordinate') { if (CMDS.DIMORDINATE) await CMDS.DIMORDINATE(c); continue; }
    if (pick === 'Distribute') { if (CMDS.DIMSPACE) await CMDS.DIMSPACE(c); continue; }
    if (pick === 'aliGn') {
      const base = await c.entity('Select base dimension:', { types: ['dim'] }); if (!base || typeof base === 'string') continue;
      const ids = await c.select('Select dimensions to align:'); if (!ids) continue;
      const b = base.ent; const u = b.kind === 'linear' ? (G.dimIsHorizontal(b) ? [0, 1] : [1, 0]) : null;
      for (const id of ids) { const e = c.get(id); if (!e || e.type !== 'dim' || e.id === b.id || !u || e.kind !== b.kind) continue; const p3 = e.p3.slice(); if (u[1]) p3[1] = b.p3[1]; else p3[0] = b.p3[0]; c.update({ ...e, p3 }); }
      c.clearSel(); continue;
    }
    if (typeof pick === 'string') continue;
    if (pick.ent) {
      const ent = pick.ent;
      const q = await c.point('Specify dimension line location or second line for angle [Mtext/Text/Angle/Undo]', { keywords: ['Mtext', 'Text', 'Angle', 'Undo'], rubber: false, preview: (q2) => { const d = fitDim(ent, q2); return d ? [d] : []; } });
      if (q === null || q === undefined || q === 'Undo') continue;
      if (q === 'Text' || q === 'Mtext') { const t = await c.string('Enter dimension text <>:', { spaces: true, default: '<>' }); const q2 = await c.point('Specify dimension line location:', { rubber: false, preview: (q3) => { const d = fitDim(ent, q3); return d ? [{ ...d, ...(t && t !== '<>' ? { text: t } : {}) }] : []; } }); if (isPt(q2)) { const d = fitDim(ent, q2); if (d) put({ ...d, ...(t && t !== '<>' ? { text: t } : {}) }); } continue; }
      if (!isPt(q)) continue;
      // a second line picked: angular dimension between the two
      const other = ent.type === 'line' && HOOKS.pickAt ? HOOKS.pickAt(q, ['line']) : null;
      if (other && other.id !== ent.id) {
        const xl = lineMeet(ent, other);
        if (xl) {
          const far = (l, p) => (len(sub([l.x1, l.y1], p)) > len(sub([l.x2, l.y2], p)) ? [l.x1, l.y1] : [l.x2, l.y2]);
          const mk = (q3) => ({ type: 'dim', kind: 'angular', c: xl, p1: far(ent, xl), p2: far(other, xl), p3: q3, ...style() });
          const loc = await c.point('Specify angle dimension location:', { rubber: false, preview: (q3) => [mk(q3)] });
          if (isPt(loc)) put(mk(loc));
          continue;
        }
      }
      const d = fitDim(ent, q); if (d) put(d);
      continue;
    }
    // a point: two extension line origins, then the location
    const p1 = pick.pt;
    const p2 = await c.point('Specify second extension line origin:', { base: p1 }); if (!isPt(p2)) continue;
    const mk = (q) => { const e = { type: 'dim', kind: 'linear', p1, p2, p3: q, ...style() }; e.dir = G.dimIsHorizontal(e) ? 'h' : 'v'; return e; };
    const q = await c.point('Specify dimension line location:', { rubber: false, preview: (q2) => [mk(q2)] });
    if (isPt(q)) put(mk(q));
  }
};
function lineMeet(a, b) {
  const p = [a.x1, a.y1], r = [a.x2 - a.x1, a.y2 - a.y1], q = [b.x1, b.y1], s = [b.x2 - b.x1, b.y2 - b.y1];
  const d = r[0] * s[1] - r[1] * s[0]; if (Math.abs(d) < 1e-12) return null;
  const t = ((q[0] - p[0]) * s[1] - (q[1] - p[1]) * s[0]) / d; return [p[0] + r[0] * t, p[1] + r[1] * t];
}

// ------------------------------------------------------------------ SELECTSIMILAR, clipboard with base point / as block / original place
const SIM_PROPS = ['Color', 'Layer', 'Linetype', 'Ltscale', 'Lineweight', 'Plotstyle', 'Objectstyle', 'Name'];
export function similarTo(doc, refs, props = ['Layer', 'Name', 'Objectstyle']) {
  const has = (k) => props.includes(k);
  const key = (e) => [e.type, has('Layer') ? e.layer : '', has('Color') ? String(e.color ?? 256) + (e.tc ?? '') : '', has('Linetype') ? e.ltype || 'ByLayer' : '', has('Ltscale') ? e.ltscale ?? 1 : '',
    has('Lineweight') ? e.lw ?? -1 : '', has('Objectstyle') ? e.style || e.pattern || e.mlstyle || '' : '', has('Name') ? e.block || e.name || '' : ''].join('|');
  const want = new Set(refs.map(key));
  return doc.ents.filter((e) => want.has(key(e))).map((e) => e.id);
}
R14.SELECTSIMILAR = async (c) => {
  c.st.simProps = c.st.simProps || ['Layer', 'Name', 'Objectstyle'];
  for (;;) {
    const ids = await c.select('Select objects or [SEttings]:', { keywords: ['SEttings'] });
    if (ids === 'SEttings') {
      const s = await c.string(`Similar based on (any of ${SIM_PROPS.join(', ')}) <${c.st.simProps.join(',')}>:`, { default: c.st.simProps.join(',') });
      const list = String(s || '').split(/[\s,]+/).map((w) => SIM_PROPS.find((p) => p.toLowerCase() === w.toLowerCase())).filter(Boolean);
      if (list.length) c.st.simProps = list; continue;
    }
    if (!ids || !ids.length) { c.msg('Nothing selected.'); return; }
    const refs = ids.map((id) => c.get(id)).filter(Boolean);
    const out = similarTo(c.doc, refs, c.st.simProps);
    if (HOOKS.selectIds) HOOKS.selectIds(out);
    c.msg(`${out.length} object(s) selected.`); return;
  }
};
R14.COPYBASE = async (c) => {
  const b = await c.point('Specify base point:'); if (!isPt(b)) return;
  const ids = await c.select('Select objects:'); if (!ids || !ids.length) { c.msg('Nothing selected.'); return; }
  HOOKS.clipStore(ids, b); c.msg(`${ids.length} object(s) copied with base point ${fmt(b[0])},${fmt(b[1])}.`); c.clearSel();
};
R14.PASTEORIG = async (c) => {
  const cb = HOOKS.getClip(); if (!cb || !cb.ents.length) { c.msg('The clipboard is empty.'); return; }
  HOOKS.pasteEnts(c, cb, [0, 0], false);
};
R14.PASTEBLOCK = async (c) => {
  const cb = HOOKS.getClip(); if (!cb || !cb.ents.length) { c.msg('The clipboard is empty.'); return; }
  let name = 'A$C1'; let i = 1; while ((c.doc.blocks || {})[name]) name = `A$C${++i}`;
  const b0 = cb.base || [0, 0];
  const p = await c.point('Specify insertion point:', { preview: (q) => cb.ents.slice(0, 400).map((e) => { try { return G.transform(e, G.matTranslate(q[0] - b0[0], q[1] - b0[1])); } catch { return null; } }).filter(Boolean) });
  if (!isPt(p)) return;
  for (const [nm, def] of Object.entries(cb.blocks || {})) if (!(c.doc.blocks || {})[nm]) c.setBlock(nm, JSON.parse(JSON.stringify(def)));
  c.setBlock(name, { base: b0.slice(), ents: cb.ents.map((e) => ({ ...JSON.parse(JSON.stringify(e)) })) });
  c.add({ type: 'insert', block: name, x: p[0], y: p[1], sx: 1, sy: 1, rot: 0 });
  c.msg(`Pasted as block "${name}".`);
};

// ------------------------------------------------------------------ UNITS / -UNITS, OSNAP / -OSNAP
R14.UNITS = async (c) => { if (HOOKS.unitsDialog) { HOOKS.unitsDialog(); return; } return R14['-UNITS'](c); };
R14['-UNITS'] = async (c) => {
  const u = X.unitsOf(c.doc);
  c.msg('Report formats:  1. Scientific  2. Decimal  3. Engineering  4. Architectural  5. Fractional');
  const n = async (p, def, lo, hi) => { const s = await c.string(`${p} <${def}>:`, { default: String(def) }); const v = parseInt(s, 10); return v >= lo && v <= hi ? v : def; };
  const lu = await n('Enter choice, 1 to 5', u.lunits, 1, 5);
  const lp = await n('Enter number of digits to right of decimal point (0 to 8)', u.luprec, 0, 8);
  c.msg('Systems of angle measure:  0. Decimal degrees  1. Degrees/minutes/seconds  2. Grads  3. Radians  4. Surveyor\'s units');
  const au = await n('Enter choice, 0 to 4', u.aunits, 0, 4);
  const ap = await n('Enter number of fractional places for display of angles (0 to 8)', u.auprec, 0, 8);
  const ab = await c.angle(`Enter direction for angle 0d0'0" <${fmt(deg(u.angbase))}>:`, { default: u.angbase });
  const k = await c.keyword(`Do you want angles measured clockwise? [Yes/No] <${u.angdir ? 'Y' : 'N'}>:`, ['Yes', 'No'], u.angdir ? 'Yes' : 'No');
  c.editDoc((d) => { d.units = { ...u, lunits: lu, luprec: lp, aunits: au, auprec: ap, angbase: typeof ab === 'number' ? ab : u.angbase, angdir: k === 'Yes' ? 1 : 0 }; });
  if (HOOKS.unitsChanged) HOOKS.unitsChanged();
};
R14.DSETTINGS = async () => { if (HOOKS.draftingDialog) HOOKS.draftingDialog('snap'); };
R14.OSNAP = async () => { if (HOOKS.draftingDialog) HOOKS.draftingDialog('osnap'); };
R14['-OSNAP'] = async (c) => {
  const cur = X.osmodeKinds(V('OSMODE', X.OSMODE_DEFAULT));
  const abbr = { end: 'END', mid: 'MID', cen: 'CEN', gcen: 'GCEN', node: 'NOD', quad: 'QUA', int: 'INT', ext: 'EXT', ins: 'INS', per: 'PER', tan: 'TAN', nea: 'NEA', app: 'APP', par: 'PAR' };
  const s = await c.string(`Current osnap modes: ${cur.map((k) => abbr[k]).join(',') || 'None'}\nEnter list of object snap modes:`, { default: '' });
  if (s === null || s === undefined || String(s).trim() === '') return;
  const words = String(s).toUpperCase().split(/[\s,]+/).filter(Boolean);
  if (words.includes('NON') || words.includes('NONE') || words.includes('OFF')) { setV('OSMODE', 0); return; }
  const kinds = [];
  for (const w of words) { const k = Object.keys(abbr).find((x) => abbr[x].startsWith(w.slice(0, 3)) || w.startsWith(abbr[x])); if (k) kinds.push(k); else { c.msg(`Unknown object snap mode "${w}".`); return; } }
  setV('OSMODE', X.osmodeOf(kinds));
};

// DIST / ID report in the drawing's units (UNITS: length type and precision, angle type and direction)
R14.DIST = async (c) => {
  const a = await c.point('Specify first point:'); if (!isPt(a)) return;
  const b = await c.point('Specify second point or', { base: a, keywords: ['Multiple points'] });
  const u = X.unitsOf(c.doc), L = (v) => X.formatLength(v, u);
  if (b === 'Multiple points') { // a running total along several points (Length continues in the last direction)
    const pts = [a]; let tot = 0;
    const sum = () => { let t = 0; for (let i = 1; i < pts.length; i++) t += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return t; };
    for (;;) {
      const last = pts[pts.length - 1];
      const q = await c.point(`Specify next point or${pts.length > 1 ? ' <Total>' : ''}`, { base: last, keywords: ['Length', 'Undo', 'Total'], default: pts.length > 1 ? 'Total' : undefined });
      if (q === 'Undo') { if (pts.length > 1) pts.pop(); tot = sum(); c.msg(`Distance = ${L(tot)}`); continue; }
      if (q === 'Length') {
        const d = await c.dist('Specify length of line:', { base: last }); if (typeof d !== 'number') continue;
        const p0 = pts.length > 1 ? pts[pts.length - 2] : [last[0] - 1, last[1]]; const k = Math.hypot(last[0] - p0[0], last[1] - p0[1]) || 1;
        pts.push([last[0] + (last[0] - p0[0]) / k * d, last[1] + (last[1] - p0[1]) / k * d]); tot = sum(); c.msg(`Distance = ${L(tot)}`); continue;
      }
      if (!isPt(q)) break;
      pts.push([q[0], q[1]]); tot = sum(); c.msg(`Distance = ${L(tot)}`);
    }
    c.msg(`Distance = ${L(sum())}`); if (pts.length > 1) c.setLast(pts[pts.length - 1]);
    return;
  }
  if (!isPt(b)) { if (b !== null && b !== undefined && typeof b !== 'string') return; if (typeof b === 'string') c.msg('Requires a point or Multiple points.'); return; }
  const dx = b[0] - a[0], dy = b[1] - a[1];
  c.msg(`Distance = ${L(Math.hypot(dx, dy))},  Angle in XY Plane = ${X.formatAngle(Math.atan2(dy, dx), u)},  Angle from XY Plane = ${X.formatAngle(0, u)}`);
  c.msg(`Delta X = ${L(dx)},  Delta Y = ${L(dy)},  Delta Z = ${L(0)}`);
  c.setLast(b);
};
R14.ID = async (c) => {
  const p = await c.point('Specify point:'); if (!isPt(p)) return;
  const u = X.unitsOf(c.doc); c.msg(`X = ${X.formatLength(p[0], u)}     Y = ${X.formatLength(p[1], u)}     Z = ${X.formatLength(0, u)}`);
};
export const R14_DESCS = {
  SELECTSIMILAR: 'Select every object like the selected ones (same type, layer and style; SEttings to choose)', COPYBASE: 'Copy objects to the clipboard with a base point',
  PASTEBLOCK: 'Paste the clipboard as one block', PASTEORIG: 'Paste the clipboard at its original coordinates', UNITS: 'Drawing units: length and angle format and precision',
  '-UNITS': 'Drawing units on the command line', DSETTINGS: 'Drafting settings: snap and grid, polar, object snap, dynamic input', OSNAP: 'Object snap settings',
  '-OSNAP': 'Set running object snaps by name (END,MID,CEN,…)',
};
export const R14_ALIASES = {
  T: 'MTEXT', '-T': 'MTEXT', DT: 'TEXT', DTEXT: 'TEXT', OS: 'OSNAP', '-OS': '-OSNAP', DS: 'DSETTINGS', SE: 'DSETTINGS', DDOSNAP: 'OSNAP', DDRMODES: 'DSETTINGS',
  UN: 'UNITS', '-UN': '-UNITS', DDUNITS: 'UNITS', SELSIM: 'SELECTSIMILAR', PASTEASBLOCK: 'PASTEBLOCK', RECTANG: 'RECT',
};
export function installR14() {
  CMDS.__CIRCLE0 = CMDS.CIRCLE;
  const stdTrim = CMDS.TRIM, stdExt = CMDS.EXTEND;
  Object.assign(CMDS, {
    LINE: R14.LINE, ARC: R14.ARC, CIRCLE: R14.CIRCLE, RECT: R14.RECT, MOVE: R14.MOVE, COPY: R14.COPY, OFFSET: R14.OFFSET, FILLET: R14.FILLET, DIM: R14.DIM,
    TRIM: (c) => quickTrimExtend(c, 'trim', stdTrim), EXTEND: (c) => quickTrimExtend(c, 'extend', stdExt),
  });
  CMDS.DIST = R14.DIST; CMDS.ID = R14.ID;
  for (const k of ['SELECTSIMILAR', 'COPYBASE', 'PASTEBLOCK', 'PASTEORIG', 'UNITS', '-UNITS', 'DSETTINGS', 'OSNAP', '-OSNAP']) CMDS[k] = R14[k];
  Object.assign(P.COMMANDS, R14_DESCS, {
    LINE: 'Draw line segments (Enter at the first point continues from the last line or arc)', ARC: 'Arc: 3 points, start/center/end, angle, chord length, direction, radius, continue',
    CIRCLE: 'Circle: center-radius, 2P, 3P, Ttr (tan tan radius)', RECT: 'Rectangle (Chamfer/Fillet/Width; Area/Dimensions/Rotation)',
    DIM: 'Dimension whatever you pick: lines, arcs, circles, or two points', OFFSET: 'Offset a curve by a distance or through a point',
  });
  for (const [a, cm] of Object.entries(R14_ALIASES)) P.ALIASES[a] = cm;
}
export { R14 };
