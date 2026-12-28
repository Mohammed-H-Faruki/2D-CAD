// 2DCAD — round 11 commands: PLINE with arc segments and widths, true ELLIPSE (Arc / Rotation / Parameter),
// LAYERSTATE (-LAYERSTATE), XCLIP, ALIASEDIT, DIMBREAK and SPELL. Screens go through HOOKS (filled in by app.js).
import * as G from './geom.js';
import * as X20 from './r20lib.js';
import * as P from './cmdparse.js';
import * as BU from './bulge.js';
import * as X from './r11lib.js';
import { CMDS } from './commands.js';

const { fmt } = P;
const TAU = Math.PI * 2;
const isPt = (v) => Array.isArray(v) && typeof v[0] === 'number';
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const len = (v) => Math.hypot(v[0], v[1]);
const unit = (v) => { const l = len(v); return l > 0 ? [v[0] / l, v[1] / l] : [1, 0]; };
const angOf = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
const polar = (c, r, a) => [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];
const deg = (r) => (r * 180) / Math.PI;

/** Filled in by the app: openDialog, closeDialog, h, saveText, pickFile, refreshLayers, store (localStorage-like). */
export const HOOKS = {};
const R11 = {};

// ------------------------------------------------------------------ PLINE: line and arc segments, widths
R11.PLINE = async (c) => {
  const first = await c.point('Specify start point:');
  if (!isPt(first)) return;
  let w0 = c.st.plineW || 0, w1 = w0; // width of the next segment (start, end)
  c.msg(`Current line-width is ${X20.flin(w0, c.doc)}`);
  const V = [[first[0], first[1]]], W = [], dirs = [null]; // dirs[i]: travel direction at the end of vertex i
  let mode = 'line';
  const last = () => V[V.length - 1];
  const lastDir = () => dirs[dirs.length - 1] || c.st.plineDir || [1, 0];
  const entOf = (closed) => {
    const e = { type: 'polyline', pts: V.map((p) => p.slice()), closed: !!closed };
    if (W.length && W.some((w) => w[0] > 0 || w[1] > 0)) {
      const k = W[0][0];
      if (W.every((w) => Math.abs(w[0] - k) < 1e-12 && Math.abs(w[1] - k) < 1e-12)) e.cw = k; else e.widths = W.map((w) => w.slice());
      if (closed && e.widths && e.widths.length < V.length) e.widths.push([w0, w1]);
    }
    return e;
  };
  const previewWith = (q, b) => { const e = entOf(false); const L = e.pts[e.pts.length - 1]; if (b) e.pts[e.pts.length - 1] = [L[0], L[1], b]; e.pts.push([q[0], q[1]]); if (e.widths) e.widths.push([w0, w1]); return [e]; };
  const addSeg = (q, b) => {
    const p = last();
    if (len(sub(q, p)) < 1e-12) return false;
    if (b) V[V.length - 1] = [p[0], p[1], b];
    V.push([q[0], q[1]]); W.push([w0, w1]); w0 = w1;
    dirs.push(BU.segTangent(p, q, b || 0, 1));
    c.setLast(q); return true;
  };
  const undo = () => {
    if (V.length < 2) { c.msg('All segments already undone.'); return; }
    V.pop(); W.pop(); dirs.pop();
    const p = last(); V[V.length - 1] = [p[0], p[1]]; c.setLast(p);
  };
  const askWidth = async (half) => {
    const k = half ? 0.5 : 1, nm = half ? 'half-width' : 'width';
    const a = await c.dist(`Specify starting ${nm} <${fmt(w0 * k)}>`, { base: last(), default: w0 * k });
    if (typeof a !== 'number' || a < 0) return;
    const b = await c.dist(`Specify ending ${nm} <${fmt(a)}>`, { base: last(), default: a });
    if (typeof b !== 'number' || b < 0) return;
    w0 = a / k; w1 = b / k; c.st.plineW = w1;
  };
  const finish = (closed) => {
    if (V.length < 2) return;
    if (closed && V.length > 2 && len(sub(V[0], last())) < 1e-12) { V.pop(); }
    c.add(entOf(closed));
    c.st.plineDir = lastDir();
  };
  for (;;) {
    const n = V.length - 1;
    if (mode === 'line') {
      const kw = ['Arc', ...(n >= 2 ? ['Close'] : []), 'Halfwidth', 'Length', 'Undo', 'Width'];
      const p = await c.point(`Specify next point or [${kw.join('/')}]`, { base: last(), keywords: kw, preview: (q) => previewWith(q, 0) });
      if (p === null || p === undefined || p === '') break;
      if (p === 'Arc') { mode = 'arc'; continue; }
      if (p === 'Close') { finish(true); return; }
      if (p === 'Undo') { undo(); continue; }
      if (p === 'Width' || p === 'Halfwidth') { await askWidth(p === 'Halfwidth'); continue; }
      if (p === 'Length') {
        const L = await c.dist('Specify length of line', { base: last() });
        if (typeof L === 'number' && L > 0) { const d = lastDir(); addSeg([last()[0] + d[0] * L, last()[1] + d[1] * L], 0); }
        continue;
      }
      if (isPt(p)) addSeg(p, 0);
      continue;
    }
    // arc mode
    const kw = ['Angle', 'CEnter', ...(n >= 1 ? ['CLose'] : []), 'Direction', 'Halfwidth', 'Line', 'Radius', 'Second pt', 'Undo', 'Width'];
    const flip = () => !!(c.ctrlHeld && c.ctrlHeld()); // hold Ctrl: the arc starts the other way round
    const tanB = (q) => { const d = lastDir(); return BU.bulgeFromTangent(last(), flip() ? [-d[0], -d[1]] : d, q); };
    const p = await c.point(`Specify endpoint of arc (hold Ctrl to switch direction) or [${kw.join('/')}]`, { base: last(), keywords: kw, preview: (q) => previewWith(q, tanB(q)) });
    if (p === null || p === undefined || p === '') break;
    if (p === 'Line') { mode = 'line'; continue; }
    if (p === 'Undo') { undo(); continue; }
    if (p === 'Width' || p === 'Halfwidth') { await askWidth(p === 'Halfwidth'); continue; }
    if (p === 'CLose') { const b = tanB(V[0]); const q = last(); V[V.length - 1] = [q[0], q[1], b]; W.push([w0, w1]); c.add(entOf(true)); return; }
    if (isPt(p)) { addSeg(p, tanB(p)); continue; }
    const s = last();
    if (p === 'Second pt') {
      const m = await c.point('Specify second point on arc:', { base: s }); if (!isPt(m)) continue;
      const q = await c.point('Specify end point of arc:', { base: m, preview: (x) => previewWith(x, BU.bulgeFrom3(s, m, x)) }); if (!isPt(q)) continue;
      const b = BU.bulgeFrom3(s, m, q); if (!b) { c.msg('The three points lie on a line.'); continue; }
      addSeg(q, b); continue;
    }
    if (p === 'Direction') {
      const a = await c.angle('Specify the tangent direction for the start point of arc:', { base: s }); if (typeof a !== 'number') continue;
      const d = [Math.cos(a), Math.sin(a)];
      const q = await c.point('Specify end point of the arc:', { base: s, preview: (x) => previewWith(x, BU.bulgeFromTangent(s, d, x)) }); if (!isPt(q)) continue;
      addSeg(q, BU.bulgeFromTangent(s, d, q)); continue;
    }
    if (p === 'CEnter') {
      const ce = await c.point('Specify center point of arc:', { base: s }); if (!isPt(ce)) continue;
      const r = len(sub(s, ce)); if (!(r > 1e-12)) continue;
      const q = await c.point('Specify end point of arc or [Angle/Length]', { base: ce, keywords: ['Angle', 'Length'], preview: (x) => { const k = BU.bulgeFromCentre(s, ce, x, true); return previewWith(k.end, k.b); } });
      if (isPt(q)) { const k = BU.bulgeFromCentre(s, ce, q, true); addSeg(k.end, k.b); continue; }
      let th = null;
      if (q === 'Angle') { const a = await c.angle('Specify included angle:', {}); if (typeof a === 'number') th = a; }
      else if (q === 'Length') { const L = await c.dist('Specify length of chord:', { base: s }); if (typeof L === 'number' && L > 0 && L <= 2 * r) th = 2 * Math.asin(L / (2 * r)); else if (typeof L === 'number') c.msg('The chord is longer than the diameter.'); }
      if (th) addSeg(polar(ce, r, angOf(ce, s) + th), BU.angleBulge(th));
      continue;
    }
    if (p === 'Angle') {
      const th = await c.angle('Specify included angle:', {}); if (typeof th !== 'number' || Math.abs(th) < 1e-9 || Math.abs(th) >= TAU) continue;
      const b = BU.angleBulge(th);
      const q = await c.point('Specify end point of arc or [CEnter/Radius]', { base: s, keywords: ['CEnter', 'Radius'], preview: (x) => previewWith(x, b) });
      if (isPt(q)) { addSeg(q, b); continue; }
      if (q === 'CEnter') { const ce = await c.point('Specify center point of arc:', { base: s }); if (isPt(ce)) addSeg(polar(ce, len(sub(s, ce)), angOf(ce, s) + th), b); continue; }
      if (q === 'Radius') {
        const r = await c.dist('Specify radius of arc:', { base: s }); if (typeof r !== 'number' || !(r > 0)) continue;
        const d0 = lastDir(), a0 = Math.atan2(d0[1], d0[0]) + th / 2;
        const a = await c.angle(`Specify direction of chord for arc <${fmt(deg(a0))}>`, { base: s, default: a0 }); if (typeof a !== 'number') continue;
        addSeg(polar(s, 2 * r * Math.sin(Math.abs(th) / 2), a), b);
      }
      continue;
    }
    if (p === 'Radius') {
      const r = await c.dist('Specify radius of arc:', { base: s }); if (typeof r !== 'number' || !(r > 0)) continue;
      const bR = (q) => { const d = len(sub(q, s)); return d > 0 && d <= 2 * r ? BU.angleBulge(2 * Math.asin(d / (2 * r))) : null; };
      const q = await c.point('Specify end point of arc or [Angle]', { base: s, keywords: ['Angle'], preview: (x) => { const b = bR(x); return b ? previewWith(x, b) : []; } });
      if (isPt(q)) { const b = bR(q); if (b) addSeg(q, b); else c.msg('The end point is too far away for that radius.'); continue; }
      if (q === 'Angle') {
        const th = await c.angle('Specify included angle:', {}); if (typeof th !== 'number' || Math.abs(th) < 1e-9) continue;
        const d0 = lastDir(), a0 = Math.atan2(d0[1], d0[0]) + th / 2;
        const a = await c.angle(`Specify direction of chord for arc <${fmt(deg(a0))}>`, { base: s, default: a0 }); if (typeof a !== 'number') continue;
        addSeg(polar(s, 2 * r * Math.sin(Math.abs(th) / 2), a), BU.angleBulge(th));
      }
    }
  }
  finish(false);
};

// ------------------------------------------------------------------ ELLIPSE: true ellipse and elliptical arc
R11.ELLIPSE = async (c) => {
  let first = await c.point('Specify axis endpoint of ellipse or [Arc/Center]', { keywords: ['Arc', 'Center'] });
  if (!first) return;
  let arc = false;
  if (first === 'Arc') { arc = true; first = await c.point('Specify axis endpoint of elliptical arc or [Center]', { keywords: ['Center'] }); if (!first) return; }
  let ce, v;
  if (first === 'Center') {
    ce = await c.point('Specify center of ellipse:'); if (!isPt(ce)) return;
    const e = await c.point('Specify endpoint of axis', { base: ce }); if (!isPt(e)) return;
    v = sub(e, ce);
  } else if (isPt(first)) {
    const e2 = await c.point('Specify other endpoint of axis', { base: first, preview: (q) => [{ type: 'line', x1: first[0], y1: first[1], x2: q[0], y2: q[1] }] }); if (!isPt(e2)) return;
    ce = [(first[0] + e2[0]) / 2, (first[1] + e2[1]) / 2]; v = sub(first, ce);
  } else return;
  if (len(v) < 1e-12) { c.msg('Axis has zero length.'); return; }
  const mk = (b) => BU.makeEllipse(ce, v, b);
  let b = await c.dist('Specify distance to other axis or [Rotation]', { base: ce, keywords: ['Rotation'], preview: (q) => { const d = len(sub(q, ce)); return d > 1e-9 ? [mk(d)] : []; } });
  if (b === 'Rotation') {
    const r = await c.angle('Specify rotation around major axis:', { base: ce });
    if (typeof r !== 'number') return;
    const k = Math.abs(Math.cos(r)); if (!(k > 1e-6) || Math.abs(deg(r) % 180) > 89.4 && Math.abs(deg(r) % 180) < 90.6) { c.msg('Rotation must be less than 89.4 degrees.'); return; }
    b = len(v) * k;
  }
  if (typeof b !== 'number' || !(b > 0)) return;
  const full = mk(b);
  if (!arc) { c.add(full); return; }
  // arc: angles are measured from the first axis (the direction center → first point), CCW
  const a0 = Math.atan2(v[1], v[0]);
  const tOfAng = (ang) => BU.ellParamAt(full, polar(ce, 1, a0 + ang));
  const readAng = async (prompt, kws, prev) => {
    const r = await c.point(prompt, { base: ce, keywords: kws, numbers: true, preview: prev });
    if (typeof r === 'number') return { ang: (r * Math.PI) / 180 };
    if (isPt(r)) return { ang: angOf(ce, r) - a0 };
    return r;
  };
  let s = await readAng('Specify start angle or [Parameter]', ['Parameter'], null);
  let t1;
  if (s === 'Parameter') { const pr = await c.angle('Specify start parameter:', { base: ce }); if (typeof pr !== 'number') return; t1 = pr; }
  else if (s && s.ang != null) t1 = tOfAng(s.ang); else return;
  const prevT = (t2) => [{ ...full, a1: t1, a2: t2 }];
  const e = await readAng('Specify end angle or [Parameter/Included angle]', ['Parameter', 'Included angle'], (q) => prevT(tOfAng(angOf(ce, q) - a0)));
  let t2;
  if (e === 'Parameter') { const pr = await c.angle('Specify end parameter:', { base: ce }); if (typeof pr !== 'number') return; t2 = pr; }
  else if (e === 'Included angle') {
    const ia = await c.angle('Specify included angle for arc <180>:', { base: ce, default: Math.PI }); if (typeof ia !== 'number') return;
    const sa = s === 'Parameter' ? Math.atan2(Math.sin(t1) * full.ratio, Math.cos(t1)) : s.ang;
    t2 = tOfAng(sa + ia);
  } else if (e && e.ang != null) t2 = tOfAng(e.ang); else return;
  const n = (a) => ((a % TAU) + TAU) % TAU;
  if (Math.abs(n(t2 - t1)) < 1e-9) { c.add(full); return; }
  c.add({ ...full, a1: n(t1), a2: n(t2) });
};

// ------------------------------------------------------------------ layer states
R11.LAYERSTATE = async (c) => { if (HOOKS.layerStates) { HOOKS.layerStates(); return; } return R11['-LAYERSTATE'](c); };
R11['-LAYERSTATE'] = async (c) => {
  for (;;) {
    const k = await c.keyword('Enter an option [?/Save/Restore/Edit/Name/Delete/Import/EXport]:', ['?', 'Save', 'Restore', 'Edit', 'Name', 'Delete', 'Import', 'EXport'], '');
    if (!k) return;
    const d = c.doc;
    if (k === '?') { const ns = X.stateNames(d); c.msg(ns.length ? ns.map((n) => `  ${n}${d.layerStates[n].desc ? ` — ${d.layerStates[n].desc}` : ''}`).join('\n') : 'No layer states saved.'); continue; }
    const name = await c.string(k === 'Import' ? 'Press Enter to pick a file:' : 'Enter layer state name:', { spaces: true, default: '' });
    if (k === 'Import') { await importStatesFile(c); continue; }
    if (!name) continue;
    if (k === 'Save') {
      const has = X.stateNames(d).some((n) => n.toUpperCase() === name.trim().toUpperCase());
      if (has) { const yn = await c.keyword(`Layer state "${name}" already exists. Overwrite? [Yes/No] <N>:`, ['Yes', 'No'], 'No'); if (yn !== 'Yes') continue; }
      let er = null; c.editDoc((dd) => { er = X.saveState(dd, name); }); c.msg(er || `Layer state "${name.trim()}" saved.`);
    } else if (k === 'Restore') { let er = null; c.editDoc((dd) => { er = X.restoreState(dd, name); }); c.msg(er || `Layer state "${name}" restored.`); if (HOOKS.refreshLayers) HOOKS.refreshLayers(); }
    else if (k === 'Delete') { let er = null; c.editDoc((dd) => { er = X.deleteState(dd, name); }); c.msg(er || `Layer state "${name}" deleted.`); }
    else if (k === 'Name') { const to = await c.string('Enter new name:', { spaces: true }); if (!to) continue; let er = null; c.editDoc((dd) => { er = X.renameState(dd, name, to); }); c.msg(er || `Renamed to "${to}".`); }
    else if (k === 'Edit') { // capture the drawing's current settings of one layer into the state
      const L = await c.string('Enter layer name to update in the state:', { spaces: true }); if (!L) continue;
      let er = null;
      c.editDoc((dd) => { const kk = Object.keys(dd.layerStates || {}).find((n) => n.toUpperCase() === name.toUpperCase()); const lay = dd.layers.find((l) => l.name.toUpperCase() === L.toUpperCase()); if (!kk) er = `Layer state "${name}" not found.`; else if (!lay) er = `Layer "${L}" not found.`; else { const st = { ...dd.layerStates[kk], layers: { ...dd.layerStates[kk].layers } }; const o = {}; for (const p of X.LS_PROPS) o[p] = lay[p] === undefined ? null : lay[p]; st.layers[lay.name] = o; dd.layerStates = { ...dd.layerStates, [kk]: st }; } });
      c.msg(er || 'Layer state updated.');
    } else if (k === 'EXport') {
      if (!X.stateNames(d).some((n) => n.toUpperCase() === name.toUpperCase())) { c.msg(`Layer state "${name}" not found.`); continue; }
      if (HOOKS.saveText) await HOOKS.saveText(`${name}.las.json`, X.exportStates(d, name)); else c.msg(X.exportStates(d, name));
    }
  }
};
async function importStatesFile(c) {
  const f = HOOKS.pickFile ? await HOOKS.pickFile('.json,.las,.txt') : null;
  if (!f) return;
  let res = null; c.editDoc((dd) => { res = X.importStates(dd, f.text); });
  c.msg(res.error || `Imported ${res.names.length} layer state(s)${res.added ? `, ${res.added} new layer(s)` : ''}.`);
  if (HOOKS.refreshLayers) HOOKS.refreshLayers();
}
R11.importStatesFile = importStatesFile;

// ------------------------------------------------------------------ XCLIP
function insertMatrix(ins, doc) {
  const blk = doc.blocks[ins.block] || {}, base = blk.base || [0, 0];
  const sx = ins.sx ?? 1, sy = ins.sy ?? 1;
  return G.matMul(G.matTranslate(ins.x || 0, ins.y || 0), G.matMul(G.matRotate(ins.rot || 0), G.matMul(G.matScaleXY(sx, sy), G.matTranslate(-base[0], -base[1]))));
}
const invert = (M) => { const d = M[0] * M[3] - M[1] * M[2]; return [M[3] / d, -M[1] / d, -M[2] / d, M[0] / d, (M[2] * M[5] - M[3] * M[4]) / d, (M[1] * M[4] - M[0] * M[5]) / d]; };
const applyM = (M, p) => [M[0] * p[0] + M[2] * p[1] + M[4], M[1] * p[0] + M[3] * p[1] + M[5]];
/** World boundary of an insert's clip (block space → world), or null. */
export function xclipWorld(ins, doc) {
  if (!ins.xclip || !Array.isArray(ins.xclip.pts)) return null;
  const M = insertMatrix(ins, doc);
  return ins.xclip.pts.map((p) => applyM(M, p));
}
R11.XCLIP = async (c) => {
  const ids = await c.select('Select objects:');
  const ins = (ids || []).map((id) => c.get(id)).filter((e) => e && e.type === 'insert');
  c.clearSel();
  if (!ins.length) { c.msg('No block or external references selected.'); return; }
  const k = await c.keyword('Enter clipping option [ON/OFF/Delete/generate Polyline/New boundary] <New boundary>:', ['ON', 'OFF', 'Delete', 'generate Polyline', 'New boundary'], 'New boundary');
  if (!k) return;
  if (k === 'ON' || k === 'OFF') { let n = 0; for (const e of ins) if (e.xclip) { c.update({ ...e, xclip: { ...e.xclip, on: k === 'ON' } }); n++; } c.msg(n ? `Clipping turned ${k} for ${n} reference(s).` : 'No clipped references selected.'); return; }
  if (k === 'Delete') { let n = 0; for (const e of ins) if (e.xclip) { const m = { ...e }; delete m.xclip; c.update(m); n++; } c.msg(`${n} clipping boundar${n === 1 ? 'y' : 'ies'} deleted.`); return; }
  if (k === 'generate Polyline') { let n = 0; for (const e of ins) { const W = xclipWorld(e, c.doc); if (W) { c.add({ type: 'polyline', pts: W, closed: true, layer: c.doc.current, color: 256 }); n++; } } c.msg(n ? `${n} boundary polyline(s) made.` : 'No clipped references selected.'); return; }
  if (ins.some((e) => e.xclip)) { const yn = await c.keyword('Delete old boundary(s)? [Yes/No] <Yes>:', ['Yes', 'No'], 'Yes'); if (yn !== 'Yes') return; }
  const how = await c.keyword('Specify clipping boundary or select invert option: [Select polyline/Polygonal/Rectangular] <Rectangular>:', ['Select polyline', 'Polygonal', 'Rectangular'], 'Rectangular');
  if (!how) return;
  let W = null;
  if (how === 'Rectangular') {
    const a = await c.point('Specify first corner:'); if (!isPt(a)) return;
    const b = await c.point('Specify opposite corner:', { base: a, rubber: false, preview: (q) => [{ type: 'polyline', pts: [a, [q[0], a[1]], q, [a[0], q[1]]], closed: true }] }); if (!isPt(b)) return;
    if (Math.abs(b[0] - a[0]) < 1e-12 || Math.abs(b[1] - a[1]) < 1e-12) { c.msg('The boundary has no area.'); return; }
    W = [a, [b[0], a[1]], b, [a[0], b[1]]];
  } else if (how === 'Polygonal') {
    const pts = [];
    const a = await c.point('Specify first point:'); if (!isPt(a)) return; pts.push(a);
    for (;;) {
      const q = await c.point(`Specify next point or [Undo]${pts.length > 2 ? ' <close>' : ''}:`, { base: pts[pts.length - 1], keywords: ['Undo'], preview: (x) => [{ type: 'polyline', pts: [...pts, x], closed: true }] });
      if (q === 'Undo') { if (pts.length > 1) pts.pop(); continue; }
      if (!isPt(q)) break;
      pts.push(q);
    }
    if (pts.length < 3) { c.msg('A polygonal boundary needs at least three points.'); return; }
    W = pts;
  } else {
    const pk = await c.entity('Select polyline:', { types: ['polyline'] }); if (!pk || typeof pk === 'string') return;
    if (!pk.ent.closed && (pk.ent.pts || []).length < 3) { c.msg('The polyline must be closed (or have three points or more).'); return; }
    W = BU.flatPts(pk.ent.pts, true).map((p) => [p[0], p[1]]);
  }
  for (const e of ins) {
    const Mi = invert(insertMatrix(e, c.doc));
    c.update({ ...e, xclip: { pts: W.map((p) => applyM(Mi, p)), on: true } });
  }
  c.msg(`${ins.length} reference(s) clipped.`);
};

// ------------------------------------------------------------------ ALIASEDIT
const ALIAS_KEY = '2dcad.aliases';
const store = () => HOOKS.store || (typeof localStorage !== 'undefined' ? localStorage : null);
/** Built-in aliases (as the app started) and the user's edits on top. */
export const ALIAS_STATE = { base: null, edits: {} };
export function loadAliasEdits() {
  try { const s = store(); const t = s && s.getItem(ALIAS_KEY); ALIAS_STATE.edits = t ? JSON.parse(t) || {} : {}; } catch { ALIAS_STATE.edits = {}; }
  applyAliases();
}
export function applyAliases() {
  if (!ALIAS_STATE.base) ALIAS_STATE.base = { ...P.ALIASES };
  const want = X.applyAliasEdits(ALIAS_STATE.base, ALIAS_STATE.edits);
  for (const k of Object.keys(P.ALIASES)) if (!(k in want)) delete P.ALIASES[k];
  Object.assign(P.ALIASES, want);
}
export function saveAliasEdits() { try { const s = store(); if (s) s.setItem(ALIAS_KEY, JSON.stringify(ALIAS_STATE.edits)); } catch { /* storage off */ } }
/** Set (cmd) or delete (cmd null) one alias. → error text or null */
export function setAlias(alias, cmd) {
  const a = String(alias || '').trim().toUpperCase();
  if (cmd == null) { ALIAS_STATE.edits[a] = null; applyAliases(); saveAliasEdits(); return null; }
  const er = X.aliasError(a, cmd, P.COMMANDS); if (er) return er;
  ALIAS_STATE.edits[a] = String(cmd).trim().toUpperCase().replace(/^\*/, ''); applyAliases(); saveAliasEdits(); return null;
}
export function resetAliases() { ALIAS_STATE.edits = {}; applyAliases(); saveAliasEdits(); }
/** Merge a PGP-style text: → { added, skipped:[alias] } */
export function importAliasText(text) {
  const m = X.parsePGP(text); let added = 0; const skipped = [];
  for (const [a, cm] of Object.entries(m)) { if (setAlias(a, cm)) skipped.push(a); else added++; }
  return { added, skipped };
}
R11.ALIASEDIT = async (c) => {
  if (HOOKS.aliasDialog) { HOOKS.aliasDialog(); return; }
  return R11['-ALIASEDIT'](c);
};
R11['-ALIASEDIT'] = async (c) => {
  for (;;) {
    const k = await c.keyword('Enter an option [?/Add/Delete/Import/EXport/Reset]:', ['?', 'Add', 'Delete', 'Import', 'EXport', 'Reset'], '');
    if (!k) return;
    if (k === '?') { const s = await c.string('Enter aliases to list <*>:', { default: '*' }); const re = new RegExp('^' + String(s || '*').toUpperCase().replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$'); c.msg(Object.keys(P.ALIASES).filter((a) => re.test(a)).sort().map((a) => `  ${a.padEnd(10)} ${P.ALIASES[a]}`).join('\n') || 'No matching aliases.'); continue; }
    if (k === 'Reset') { resetAliases(); c.msg('Aliases set back to the built-in list.'); continue; }
    if (k === 'EXport') { const t = X.formatPGP(P.ALIASES); if (HOOKS.saveText) await HOOKS.saveText('2dcad-aliases.pgp', t); else c.msg(t); continue; }
    if (k === 'Import') { const f = HOOKS.pickFile ? await HOOKS.pickFile('.pgp,.txt') : null; if (!f) continue; const r = importAliasText(f.text); c.msg(`${r.added} alias(es) added${r.skipped.length ? `; skipped ${r.skipped.join(', ')}` : ''}.`); continue; }
    const a = await c.string('Enter alias:'); if (!a) continue;
    if (k === 'Delete') { if (!P.ALIASES[a.toUpperCase()]) { c.msg(`"${a}" is not an alias.`); continue; } setAlias(a, null); c.msg(`Alias ${a.toUpperCase()} deleted.`); continue; }
    const cm = await c.string(`Enter command for ${a.toUpperCase()}:`); if (!cm) continue;
    const er = setAlias(a, cm); c.msg(er || `${a.toUpperCase()} now runs ${cm.toUpperCase().replace(/^\*/, '')}.`);
  }
};

// ------------------------------------------------------------------ DIMBREAK
const dimBreakSize = (doc) => (doc.dimBreakSize > 0 ? doc.dimBreakSize : 3.75);
/** Break points of a dimension against other objects (its own unbroken geometry). */
export function autoBreaks(dim, others, doc) {
  const plain = { ...dim }; delete plain.breaks;
  const g = G.dimGeometry(plain, doc), pts = [];
  for (const o of others) {
    if (!o || o.id === dim.id || o.type === 'text' || o.type === 'mtext') continue;
    for (const l of g.lines) { try { pts.push(...G.intersect({ type: 'line', x1: l[0], y1: l[1], x2: l[2], y2: l[3] }, o, doc)); } catch { /* skip */ } }
  }
  // not at the measured points themselves
  const ends = [dim.p1, dim.p2].filter(Boolean);
  return pts.filter((p) => !ends.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6));
}
R11.DIMBREAK = async (c) => {
  let pk = await c.entity('Select dimension to add/remove break or [Multiple]:', { types: ['dim'], keywords: ['Multiple'] });
  if (!pk) return;
  let dims;
  if (pk === 'Multiple') { const ids = await c.select('Select dimensions:'); dims = (ids || []).map((id) => c.get(id)).filter((e) => e && e.type === 'dim'); c.clearSel(); }
  else if (typeof pk === 'string') return; else dims = [pk.ent];
  if (!dims.length) { c.msg('No dimensions selected.'); return; }
  const opt = dims.length > 1 ? await c.keyword('Enter an option [Break/Remove] <Break>:', ['Break', 'Remove'], 'Break')
    : await c.entity('Select object to break dimension or [Auto/Manual/Remove] <Auto>:', { keywords: ['Auto', 'Manual', 'Remove'], default: 'Auto' });
  if (opt === null || opt === undefined) return;
  const size = dimBreakSize(c.doc);
  if (opt === 'Remove') { for (const d of dims) { const n = { ...d }; delete n.breaks; delete n.brkSize; c.update(n); } c.msg(`Breaks removed from ${dims.length} dimension(s).`); return; }
  if (opt === 'Manual') {
    const d = dims[0];
    const a = await c.point('Specify first break point:'); if (!isPt(a)) return;
    const b = await c.point('Specify second break point:', { base: a }); if (!isPt(b)) return;
    const n = G.nearest({ ...d, breaks: undefined }, a, c.doc), m = G.nearest({ ...d, breaks: undefined }, b, c.doc);
    const mid = [(n[0] + m[0]) / 2, (n[1] + m[1]) / 2];
    c.update({ ...d, breaks: [...(d.breaks || []), { p: mid, size: Math.max(1e-6, Math.hypot(m[0] - n[0], m[1] - n[1])) }] }); c.msg('1 break added.'); return;
  }
  let total = 0;
  const others = opt && opt.ent ? [opt.ent] : c.visibleEnts();
  for (const d of dims) {
    const pts = autoBreaks(d, others, c.doc);
    if (!pts.length) continue;
    c.update({ ...d, breaks: [...(d.breaks || []), ...pts.map((p) => ({ p, size }))] }); total += pts.length;
  }
  c.msg(total ? `${total} break${total === 1 ? '' : 's'} added.` : 'No objects cross the selected dimension(s).');
};

// ------------------------------------------------------------------ SPELL
const DICT_KEY = '2dcad.spell.custom';
export const SPELL = { custom: null };
export function customWords() {
  if (!SPELL.custom) { SPELL.custom = new Set(); try { const s = store(); const t = s && s.getItem(DICT_KEY); if (t) for (const w of JSON.parse(t)) SPELL.custom.add(String(w).toLowerCase()); } catch { /* */ } }
  return SPELL.custom;
}
export function addWord(w) { customWords().add(String(w).toLowerCase()); try { const s = store(); if (s) s.setItem(DICT_KEY, JSON.stringify([...SPELL.custom])); } catch { /* */ } }
const TEXT_TYPES = new Set(['text', 'mtext', 'attdef', 'mleader']);
/** Text pieces to check: [{ id, key ('text' | 'value' | attrib index), text }] */
export function spellTargets(ents) {
  const out = [];
  for (const e of ents) {
    if (TEXT_TYPES.has(e.type) && e.text) out.push({ id: e.id, key: 'text', text: String(e.text) });
    if (e.type === 'dim' && e.text) out.push({ id: e.id, key: 'text', text: String(e.text) });
    if (e.type === 'insert' && Array.isArray(e.attribs)) e.attribs.forEach((a, i) => { if (a.value) out.push({ id: e.id, key: i, text: String(a.value) }); });
  }
  return out;
}
/** Go through the misspellings one at a time. ask({ word, suggestions, context }) → { action:'change'|'changeAll'|'ignore'|'ignoreAll'|'add'|'stop', to } */
export async function runSpell(c, ids, ask) {
  const ents = ids.map((id) => c.get(id)).filter(Boolean);
  const extra = customWords(), ignoreAll = new Set(), changeAll = new Map();
  let changed = 0, found = 0;
  for (const t of spellTargets(ents)) {
    let text = t.text;
    for (let guard = 0; guard < 500; guard++) {
      const bad = X.misspelled(text, extra).filter((w) => !ignoreAll.has(w.word.toLowerCase()) && !(t._ign || []).includes(w.at));
      if (!bad.length) break;
      const w = bad[0]; found++;
      let ans;
      if (changeAll.has(w.word.toLowerCase())) ans = { action: 'change', to: changeAll.get(w.word.toLowerCase()) };
      else ans = await ask({ word: w.word, suggestions: X.suggest(w.word, 6, extra), context: text });
      if (!ans || ans.action === 'stop') { if (text !== t.text) commit(c, t, text); c.msg(`Spelling check stopped (${changed} change${changed === 1 ? '' : 's'}).`); return { changed, found, stopped: true }; }
      if (ans.action === 'ignore') { (t._ign = t._ign || []).push(w.at); continue; }
      if (ans.action === 'ignoreAll') { ignoreAll.add(w.word.toLowerCase()); continue; }
      if (ans.action === 'add') { addWord(w.word); continue; }
      if ((ans.action === 'change' || ans.action === 'changeAll') && ans.to) {
        if (ans.action === 'changeAll') changeAll.set(w.word.toLowerCase(), ans.to);
        text = X.replaceAt(text, w.at, w.word, ans.to); changed++;
        if (t._ign) t._ign = t._ign.map((a) => (a > w.at ? a + ans.to.length - w.word.length : a));
        continue;
      }
      (t._ign = t._ign || []).push(w.at);
    }
    if (text !== t.text) commit(c, t, text);
  }
  c.msg(found ? `Spelling check complete (${changed} change${changed === 1 ? '' : 's'}).` : 'Spelling check complete.');
  return { changed, found };
}
function commit(c, t, text) {
  const e = c.get(t.id); if (!e) return;
  if (t.key === 'text') c.update({ ...e, text });
  else { const at = e.attribs.slice(); at[t.key] = { ...at[t.key], value: text }; c.update({ ...e, attribs: at }); }
}
R11.SPELL = async (c) => {
  const k = await c.select('Select objects or [All]:', { keywords: ['All'] });
  let ids = k;
  if (k === 'All' || (Array.isArray(k) && !k.length)) ids = c.visibleEnts().map((e) => e.id);
  c.clearSel();
  if (!Array.isArray(ids) || !ids.length) return;
  const ask = HOOKS.spellDialog || (async (q) => {
    const kw = ['Change', 'change All', 'Ignore', 'ignore aLl', 'Add', 'Stop'];
    const a = await c.keyword(`"${q.word}" is not in the dictionary${q.suggestions.length ? ` (try ${q.suggestions.join(', ')})` : ''}. [${kw.join('/')}] <Ignore>:`, kw, 'Ignore');
    if (!a || a === 'Stop') return { action: 'stop' };
    if (a === 'Change' || a === 'change All') { const to = await c.string(`Change to <${q.suggestions[0] || q.word}>:`, { default: q.suggestions[0] || q.word }); return { action: a === 'Change' ? 'change' : 'changeAll', to }; }
    return { action: { Ignore: 'ignore', 'ignore aLl': 'ignoreAll', Add: 'add' }[a] };
  });
  await runSpell(c, ids, ask);
};

// ------------------------------------------------------------------ install
export const R11_DESCS = {
  LAYERSTATE: 'Save, restore and manage named layer states', '-LAYERSTATE': 'Layer states (command line)',
  XCLIP: 'Clip a block or external reference to a rectangle, polygon or polyline',
  ALIASEDIT: 'Edit command aliases (shortcuts); import and export them as a text file', '-ALIASEDIT': 'Command aliases (command line)',
  DIMBREAK: 'Break dimension and extension lines where other objects cross them', SPELL: 'Check the spelling of text in the drawing',
  TRIMMODE: 'Fillet and chamfer trim the selected objects (1) or leave them (0)',
};
export const R11_ALIASES = { LAS: 'LAYERSTATE', XC: 'XCLIP', SP: 'SPELL' };
export function installR11() {
  CMDS.PLINE = R11.PLINE;
  CMDS.ELLIPSE = R11.ELLIPSE;
  for (const k of ['LAYERSTATE', '-LAYERSTATE', 'XCLIP', 'ALIASEDIT', '-ALIASEDIT', 'DIMBREAK', 'SPELL']) CMDS[k] = R11[k];
  Object.assign(P.COMMANDS, R11_DESCS, { PLINE: 'Polyline: line and arc segments, widths (Arc/Halfwidth/Length/Width)', ELLIPSE: 'Ellipse or elliptical arc (Arc/Center/Rotation)' });
  for (const [a, cm] of Object.entries(R11_ALIASES)) if (!P.ALIASES[a]) P.ALIASES[a] = cm;
}
export { R11 };
