// 2DCAD — round 15: the daily-work commands a drafter reaches for — COLOR, RENAME, the calculator, CHANGE, FILTER,
// PASTESPEC, SPLINEDIT, the multileader tools, center marks and lines, dimension overrides and re-association,
// feature control frames, jog lines, the dash (command-line) forms, XBIND, TEXTALIGN, associative arrays, OOPS, MREDO,
// page setups, LIMITS, drawing properties, AUDIT, the layer tools, CHSPACE, VPMAX / VPCLIP, templates, BATTMAN,
// ETRANSMIT, and the richer CHAMFER / STRETCH / JOIN / MATCHPROP / UNDO / SPLINE / REVCLOUD flows.
// Commands that only need the command context live in R15 (and go into CMDS); screens use the app API `A` (install()).
import * as G from './geom.js';
import * as P from './cmdparse.js';
import * as X from './r15lib.js';
import * as CV from './curves.js';
import * as AN from './annot.js';
import { CMDS } from './commands.js';

const { fmt } = P;
const TAU = Math.PI * 2;
const isPt = (v) => Array.isArray(v) && typeof v[0] === 'number';
const hyp = Math.hypot;
const deg = (r) => (r * 180) / Math.PI;
const rad = (d) => (d * Math.PI) / 180;
const Ln = (p, q) => ({ type: 'line', x1: p[0], y1: p[1], x2: q[0], y2: q[1] });
let A = null; // app API, set by install()
const V = (n, d) => { try { const v = A && A.getVar ? A.getVar(n) : undefined; return v === undefined ? d : v; } catch { return d; } };
const pickSel = async (c, p = 'Select objects:') => { const ids = await c.select(p); if (!ids || !ids.length) { c.msg('Nothing selected.'); return null; } return ids; };
const props = (e) => { const o = { layer: e.layer, color: e.color }; for (const k of ['ltype', 'lw', 'ltscale', 'transp', 'tc']) if (e[k] != null) o[k] = e[k]; return o; };
export const R15 = {};

// ------------------------------------------------------------------ COLOR / -COLOR
R15['-COLOR'] = async (c) => {
  const cur = c.doc.cecolor ? String(c.doc.cecolor) : 'BYLAYER';
  const v = await c.string(`Enter default object color [Truecolor/COlorbook] <${cur}>:`, { default: '' });
  if (v == null || String(v).trim() === '') return;
  const s = String(v).trim();
  if (/^t(r(u(e(c(o(l(o(r)?)?)?)?)?)?)?)?$/i.test(s)) {
    const t = await c.string('Red, Green, Blue:', { default: '' }); const m = /^(\d+)\s*,\s*(\d+)\s*,\s*(\d+)$/.exec(String(t || '').trim());
    if (!m) { c.msg('Enter three numbers 0-255, such as 255,128,0.'); return; }
    c.editDoc((d) => { d.cecolor = 7; d.cetc = (Math.min(255, +m[1]) << 16) | (Math.min(255, +m[2]) << 8) | Math.min(255, +m[3]); });
    c.msg(`New objects get color ${m[1]},${m[2]},${m[3]}.`); return;
  }
  if (/^co/i.test(s)) { c.msg('Color books are not available; use an index color or Truecolor.'); return; }
  const n = /^bylayer$/i.test(s) ? 256 : /^byblock$/i.test(s) ? 0 : ({ RED: 1, YELLOW: 2, GREEN: 3, CYAN: 4, BLUE: 5, MAGENTA: 6, WHITE: 7 })[s.toUpperCase()] ?? parseInt(s, 10);
  if (!(n >= 0 && n <= 256)) { c.msg('Requires a color number 1-255, a color name, BYLAYER or BYBLOCK.'); return; }
  c.editDoc((d) => { if (n === 256) delete d.cecolor; else d.cecolor = n; delete d.cetc; });
  c.msg(`New objects get color ${n === 256 ? 'ByLayer' : n === 0 ? 'ByBlock' : n}.`);
};
R15.COLOR = async (c) => {
  if (!A || !A.openColorPicker) return R15['-COLOR'](c);
  await new Promise((res) => {
    const cur = c.doc.cecolor ?? 256;
    const r = A.anchorRect ? A.anchorRect('COLOR') : { left: 300, bottom: 160, top: 140, right: 340 };
    A.openColorPicker({ getBoundingClientRect: () => r }, cur, true, (n, tc) => {
      A.editDoc((d) => { if (n === 256 || n == null) delete d.cecolor; else d.cecolor = n; if (tc != null) d.cetc = tc; else delete d.cetc; });
      A.echo(`New objects get color ${n === 256 ? 'ByLayer' : n === 0 ? 'ByBlock' : n}.`); A.refreshChips && A.refreshChips(); res();
    });
    setTimeout(res, 50);
  });
};

// ------------------------------------------------------------------ RENAME / -RENAME
R15['-RENAME'] = async (c) => {
  const kws = X.RENAME_TYPES.map((t) => t[0]);
  const k = await c.keyword(`Enter object type to rename [${kws.join('/')}]:`, kws, null); if (!k) return;
  const kind = X.RENAME_TYPES.find((t) => t[0] === k)[1];
  const from = await c.string(`Enter old ${k.toLowerCase()} name:`, { spaces: true }); if (!from) return;
  if (!X.namesOf(c.doc, kind).some((n) => n.toLowerCase() === String(from).trim().toLowerCase())) { c.msg(`*Invalid* "${from}" not found.`); return; }
  const to = await c.string(`Enter new ${k.toLowerCase()} name:`, { spaces: true }); if (!to) return;
  let err = '';
  c.editDoc((d) => { err = X.renameNamed(d, kind, String(from).trim(), to); });
  c.msg(err || `Renamed "${String(from).trim()}" to "${String(to).trim()}".`);
};

// ------------------------------------------------------------------ 'CAL
R15.CAL = async (c) => {
  const e = await c.string('>> Expression:', { spaces: true }); if (!e) return;
  try {
    const v = X.calc(e, { last: c.doc && A ? A.getVar('LASTPOINT') : [0, 0] });
    c.msg(X.showCalc(v));
    if (A) A.calcResult = v;
    return v;
  } catch (er) { c.msg(er.message); }
};

// ------------------------------------------------------------------ CHANGE (-CH)
R15.CHANGE = async (c) => {
  const ids = await pickSel(c); if (!ids) return;
  const p = await c.point('Specify change point or [Properties]', { keywords: ['Properties'] });
  if (p === 'Properties') { const c2 = Object.create(c); c2.select = () => Promise.resolve(ids); return CMDS.CHPROP(c2); }
  if (!isPt(p)) return;
  let n = 0;
  for (const id of ids) {
    const e = c.get(id); if (!e) continue;
    if (e.type === 'text') {
      const u = { ...e, x: p[0], y: p[1] };
      const st = await c.string(`Specify new text style <${e.style || 'Standard'}>:`, { default: '' }); if (st) u.style = st;
      const hh = await c.dist(`Specify new height <${fmt(e.h)}>`, { default: e.h }); if (typeof hh === 'number' && hh > 0) u.h = hh;
      const ra = await c.angle(`Specify new rotation angle <${fmt(deg(e.rot || 0))}>`, { default: e.rot || 0, base: p }); if (typeof ra === 'number') u.rot = ra;
      const t = await c.string(`Enter new text <${e.text}>:`, { default: '', spaces: true }); if (t) u.text = t;
      c.update(u); n++; continue;
    }
    const u = X.changePoint(e, p, A ? A.toggles.ortho : false);
    if (u) { c.update(u); n++; }
  }
  c.msg(`${n} object(s) changed.`); c.clearSel();
};

// ------------------------------------------------------------------ SPLINEDIT (SPE)
const isSpline = (e) => e && e.type === 'polyline' && e.spline;
R15.SPLINEDIT = async (c) => {
  const pk = await c.entity('Select spline:', { types: ['polyline'] }); if (!pk || typeof pk === 'string') return;
  let e = pk.ent;
  if (!isSpline(e)) { c.msg('That object is not a spline (SPLINE Object turns a polyline into one).'); return; }
  const undo = [];
  const put = (n) => { undo.push(c.get(e.id)); c.update({ ...n, id: e.id }); e = c.get(e.id); };
  const rebuild = (fit, closed, extra = {}) => { const s = e.spline, o = { knots: s.kp, tol: s.tol, t0: s.t0, t1: s.t1, ...extra }; const n = s.cv ? CV.splineFromCV(fit, closed) : CV.splineFromFit(fit, closed, o); return n ? { ...e, ...n } : null; };
  const ref = () => (e.spline.cv ? e.spline.ctrl : e.spline.fit).map((q) => q.slice());
  for (;;) {
    const closed = !!e.closed;
    const kws = [closed ? 'Open' : 'Close', 'Join', 'Fit data', 'Edit vertex', 'convert to Polyline', 'Reverse', 'Undo', 'eXit'];
    const k = await c.keyword(`Enter an option [${kws.join('/')}] <eXit>:`, kws, 'eXit');
    if (!k || k === 'eXit') return;
    if (k === 'Undo') { const o = undo.pop(); if (o) { c.update(o); e = c.get(e.id); } else c.msg('Nothing to undo.'); continue; }
    if (k === 'Close' || k === 'Open') { const n = rebuild(ref(), k === 'Close'); if (n) put(n); continue; }
    if (k === 'Reverse') { const n = rebuild(ref().reverse(), closed, { t0: e.spline.t1 && e.spline.t1.map((v) => -v), t1: e.spline.t0 && e.spline.t0.map((v) => -v) }); if (n) put(n); continue; }
    if (k === 'convert to Polyline') { const pr = await c.string('Specify a precision <10>:', { default: '10' }); void pr; const n = { ...e }; delete n.spline; c.update(n); c.msg('Converted to a polyline.'); return; }
    if (k === 'Join') {
      const ids = await c.select('Select any open curves to join to the source:'); if (!ids) continue;
      let fit = ref(); let joined = 0;
      for (let pass = 0; pass < 3; pass++) for (const id of ids) {
        const o = c.get(id); if (!o || o.id === e.id) continue;
        const pts = isSpline(o) ? (o.spline.fit || o.spline.ctrl) : o.type === 'line' ? [[o.x1, o.y1], [o.x2, o.y2]] : o.type === 'polyline' && !o.closed ? o.pts.map((q) => [q[0], q[1]]) : null;
        if (!pts) continue;
        const tol = 1e-6 * Math.max(1, ...fit.flat().map(Math.abs)), a = fit[0], b = fit[fit.length - 1], s0 = pts[0], s1 = pts[pts.length - 1], dd = (p, q) => hyp(p[0] - q[0], p[1] - q[1]) < tol;
        let add = null;
        if (dd(b, s0)) add = [...fit, ...pts.slice(1)]; else if (dd(b, s1)) add = [...fit, ...pts.slice(0, -1).reverse()];
        else if (dd(a, s1)) add = [...pts.slice(0, -1), ...fit]; else if (dd(a, s0)) add = [...pts.slice(1).reverse(), ...fit];
        if (add) { fit = add; c.remove([id]); ids.splice(ids.indexOf(id), 1); joined++; }
      }
      if (joined) { const n = rebuild(fit, closed); if (n) put(n); }
      c.msg(`${joined} object(s) joined to the spline.`); continue;
    }
    if (k === 'Fit data') {
      if (e.spline.cv) { c.msg('This spline is defined by control vertices; use Edit vertex.'); continue; }
      for (;;) {
        const fk = ['Add', closed ? 'Open' : 'Close', 'Delete', 'Kink', 'Move', 'Purge', 'Tangents', 'toLerance', 'eXit'];
        const f = await c.keyword(`Enter a fit data option [${fk.join('/')}] <eXit>:`, fk, 'eXit');
        if (!f || f === 'eXit') break;
        const F = ref();
        const nearest = (p) => { let bi = 0, bd = Infinity; F.forEach((q, i) => { const d = hyp(q[0] - p[0], q[1] - p[1]); if (d < bd) { bd = d; bi = i; } }); return bi; };
        if (f === 'Close' || f === 'Open') { const n = rebuild(F, f === 'Close'); if (n) put(n); break; }
        if (f === 'Purge') { const n = { ...e, spline: { ...e.spline } }; delete n.spline.fit; n.spline = { ...n.spline, cv: true, ctrl: e.spline.ctrl || F }; put(n); c.msg('Fit data removed; the spline keeps its control vertices.'); break; }
        if (f === 'Add' || f === 'Move' || f === 'Delete' || f === 'Kink') {
          const at = await c.point(`Specify ${f === 'Add' ? 'a fit point the new one goes after' : 'fit point'}:`); if (!isPt(at)) continue;
          const i = nearest(at);
          if (f === 'Delete') { if (F.length <= 2) { c.msg('A spline needs two fit points.'); continue; } F.splice(i, 1); }
          else { const q = await c.point(f === 'Add' ? 'Specify new fit point:' : 'Specify new location:', { base: F[i] }); if (!isPt(q)) continue; if (f === 'Add') F.splice(i + 1, 0, q); else if (f === 'Kink') F.splice(i + 1, 0, q, q.map((v) => v + 1e-7)); else F[i] = q; }
          const n = rebuild(F, closed); if (n) put(n); continue;
        }
        if (f === 'Tangents') {
          const t0 = await c.point('Specify start tangent or [System default]', { base: F[0], keywords: ['System default'] });
          const T0 = isPt(t0) ? [t0[0] - F[0][0], t0[1] - F[0][1]] : null;
          const t1 = await c.point('Specify end tangent or [System default]', { base: F[F.length - 1], keywords: ['System default'] });
          const T1 = isPt(t1) ? [t1[0] - F[F.length - 1][0], t1[1] - F[F.length - 1][1]] : null;
          const n = rebuild(F, closed, { t0: T0, t1: T1 }); if (n) { if (!T0) delete n.spline.t0; if (!T1) delete n.spline.t1; put(n); } continue;
        }
        if (f === 'toLerance') { const t = await c.dist(`Enter fit tolerance <${fmt(e.spline.tol || 0)}>`, { default: e.spline.tol || 0 }); if (typeof t === 'number' && t >= 0) { const n = rebuild(F, closed, { tol: t }); if (n) { if (!(t > 0)) delete n.spline.tol; put(n); } } continue; }
      }
      continue;
    }
    if (k === 'Edit vertex') {
      const ctrl = (e.spline.ctrl || ref()).map((q) => [q[0], q[1]]);
      const at = await c.point('Specify control vertex to move:'); if (!isPt(at)) continue;
      let bi = 0, bd = Infinity; ctrl.forEach((q, i) => { const d = hyp(q[0] - at[0], q[1] - at[1]); if (d < bd) { bd = d; bi = i; } });
      const q = await c.point('Specify new location:', { base: ctrl[bi] }); if (!isPt(q)) continue;
      ctrl[bi] = q; const n = CV.splineFromCV(ctrl, false); if (n) put({ ...e, ...n });
    }
  }
};

// ------------------------------------------------------------------ multileader styles and tools
const ML_DEFAULT = { h: 2.5, arrowType: 'closed', arrow: 2.5, landing: 5, gap: 1.25 };
export const mlStyleOf = (doc, name) => ({ ...ML_DEFAULT, ...(((doc.mleaderStyles || {})[name || doc.cmleaderstyle || 'Standard']) || {}) });
R15.MLEADERALIGN = async (c) => {
  const ids = (await pickSel(c, 'Select multileaders:') || []).filter((id) => c.get(id) && c.get(id).type === 'mleader'); if (!ids.length) return;
  let k = await c.entity('Select multileader to align to or [Options]', { types: ['mleader'], keywords: ['Options'] });
  let mode = c.st.mlaMode || 'Use current', spacing = c.st.mlaSpacing || 10;
  if (k === 'Options') {
    const o = await c.keyword(`Enter an option [Distribute/make leader segments Parallel/specify Spacing/Use current spacing] <${mode}>:`, ['Distribute', 'make leader segments Parallel', 'specify Spacing', 'Use current spacing'], mode);
    if (!o) return; mode = c.st.mlaMode = o;
    if (o === 'specify Spacing') { const s = await c.dist(`Specify spacing <${fmt(spacing)}>`, { default: spacing }); if (typeof s === 'number') spacing = c.st.mlaSpacing = s; }
    if (o === 'Distribute') {
      const a = await c.point('Specify first point:'); if (!isPt(a)) return; const b = await c.point('Specify second point:', { base: a }); if (!isPt(b)) return;
      const list = ids.map((id) => c.get(id)).sort((u, v) => u.pts[u.pts.length - 1][1] - v.pts[v.pts.length - 1][1]);
      list.forEach((m, i) => { const t = list.length > 1 ? i / (list.length - 1) : 0, q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; const pts = m.pts.map((p) => p.slice()); pts[pts.length - 1] = q; c.update({ ...m, pts }); });
      c.clearSel(); return;
    }
    k = await c.entity('Select multileader to align to:', { types: ['mleader'] });
  }
  if (!k || typeof k === 'string') return;
  const ref = k.ent, land = ref.pts[ref.pts.length - 1];
  const dirP = await c.point('Specify direction:', { base: land }); if (!isPt(dirP)) return;
  const d = [dirP[0] - land[0], dirP[1] - land[1]], L = hyp(d[0], d[1]) || 1, u = [d[0] / L, d[1] / L];
  const others = ids.filter((id) => id !== ref.id).map((id) => c.get(id));
  others.sort((a, b) => { const pa = a.pts[a.pts.length - 1], pb = b.pts[b.pts.length - 1]; return ((pa[0] - land[0]) * u[0] + (pa[1] - land[1]) * u[1]) - ((pb[0] - land[0]) * u[0] + (pb[1] - land[1]) * u[1]); });
  let n = 0;
  others.forEach((m, i) => {
    const q0 = m.pts[m.pts.length - 1], s = mode === 'specify Spacing' ? spacing * (i + 1) * Math.sign(((q0[0] - land[0]) * u[0] + (q0[1] - land[1]) * u[1]) || 1) : (q0[0] - land[0]) * u[0] + (q0[1] - land[1]) * u[1];
    const q = [land[0] + u[0] * s, land[1] + u[1] * s], pts = m.pts.map((p) => p.slice()); pts[pts.length - 1] = q;
    if (mode === 'make leader segments Parallel' && pts.length >= 2) { const rv = [ref.pts[0][0] - ref.pts[1][0], ref.pts[0][1] - ref.pts[1][1]], rl = hyp(rv[0], rv[1]) || 1, ln = hyp(pts[0][0] - q[0], pts[0][1] - q[1]); pts[0] = [q[0] + (rv[0] / rl) * ln, q[1] + (rv[1] / rl) * ln]; }
    c.update({ ...m, pts }); n++;
  });
  c.msg(`${n} multileader(s) aligned.`); c.clearSel();
};
R15.MLEADERCOLLECT = async (c) => {
  const ids = (await pickSel(c, 'Select multileaders:') || []).filter((id) => c.get(id) && c.get(id).type === 'mleader'); if (ids.length < 2) { c.msg('Select two or more multileaders.'); return; }
  const list = ids.map((id) => c.get(id));
  const o = await c.point('Specify collected multileader location or [Vertical/Horizontal/Wrap]', { keywords: ['Vertical', 'Horizontal', 'Wrap'] });
  let how = 'Horizontal', at = o;
  if (typeof o === 'string') { how = o; at = await c.point('Specify collected multileader location:'); }
  if (!isPt(at)) return;
  const joinWith = how === 'Vertical' ? '\\P' : '  ';
  const first = list[0], text = list.map((m) => m.text).filter(Boolean).join(joinWith);
  const pts = first.pts.map((p) => p.slice()); pts[pts.length - 1] = at;
  c.remove(ids.slice(1)); c.update({ ...first, pts, text });
  c.msg(`${ids.length} multileaders collected into one.`); c.clearSel();
};
R15.MLEADEREDIT = async (c) => {
  const pk = await c.entity('Select a multileader:', { types: ['mleader'] }); if (!pk || typeof pk === 'string') return;
  let m = pk.ent;
  const k = await c.keyword('Specify leader arrowhead location or [Remove leaders] <Add leader>:', ['Add leader', 'Remove leaders'], 'Add leader');
  if (!k) return;
  if (k === 'Add leader') {
    for (;;) { const p = await c.point('Specify leader arrowhead location:', { base: m.pts[m.pts.length - 1] }); if (!isPt(p)) return; m = { ...m, legs: [...(m.legs || []), [p]] }; c.update(m); }
  }
  for (;;) {
    const p = await c.point('Specify leaders to remove:'); if (!isPt(p)) return;
    const legs = m.legs || []; if (!legs.length) { c.msg('The multileader has only its main leader.'); return; }
    let bi = 0, bd = Infinity; legs.forEach((L, i) => { const d = hyp(L[0][0] - p[0], L[0][1] - p[1]); if (d < bd) { bd = d; bi = i; } });
    const d0 = hyp(m.pts[0][0] - p[0], m.pts[0][1] - p[1]);
    if (d0 < bd) { const nl = legs.slice(1); m = { ...m, pts: [...legs[0], m.pts[m.pts.length - 1]], legs: nl }; } else m = { ...m, legs: legs.filter((_, i) => i !== bi) };
    if (!m.legs.length) delete m.legs;
    c.update(m);
  }
};

// ------------------------------------------------------------------ center marks and center lines
const centerProps = (c) => { const lt = V('CENTERLTYPE', 'CENTER'); return (c.doc.linetypes || {})[lt] ? { ltype: lt } : {}; };
R15.DIMCENTER = async (c) => {
  for (;;) {
    const pk = await c.entity('Select arc or circle:', { types: ['circle', 'arc'] }); if (!pk || typeof pk === 'string') return;
    const sz = V('DIMCEN', 2.5) || 2.5;
    for (const e of X.centerMarkEnts(pk.ent, sz, sz < 0 ? Math.abs(sz) : 0)) c.add({ ...e, layer: c.doc.current });
    return;
  }
};
R15.CENTERMARK = async (c) => {
  for (;;) {
    const pk = await c.entity('Select circle or arc to add centermark:', { types: ['circle', 'arc'] }); if (!pk || typeof pk === 'string') return;
    const sz = Math.abs(V('DIMCEN', 2.5) || 2.5), ext = V('CENTEREXE', 3.5);
    const ids = X.centerMarkEnts(pk.ent, sz, ext).map((e, i) => c.add({ ...e, layer: c.doc.current, ...centerProps(c), cfollow: { src: pk.ent.id, i, sz, ext } }).id); // associative: follows the circle
    if (A && A.makeGroup) A.makeGroup(ids, 'center mark');
  }
};
R15.CENTERLINE = async (c) => {
  const a = await c.entity('Select first line:', { types: ['line'] }); if (!a || typeof a === 'string') return;
  const b = await c.entity('Select second line:', { types: ['line'] }); if (!b || typeof b === 'string') return;
  const cl = X.centerLineOf(a.ent, b.ent, V('CENTEREXE', 3.5));
  if (!cl) { c.msg('Those lines give no center line.'); return; }
  c.add({ ...cl, layer: c.doc.current, ...centerProps(c), cfollow: { a: a.ent.id, b: b.ent.id, ext: V('CENTEREXE', 3.5) } });
};

// ------------------------------------------------------------------ DIMOVERRIDE / DIMREASSOCIATE / DIMDISASSOCIATE / DIMJOGLINE
R15.DIMOVERRIDE = async (c) => {
  const sets = [];
  for (;;) {
    const v = await c.string(sets.length ? 'Enter dimension variable name to override:' : 'Enter dimension variable name to override or [Clear overrides]:', { default: '' });
    if (v == null || String(v).trim() === '') break;
    const nm = String(v).trim().toUpperCase();
    if (!sets.length && /^C(L(E(A(R( O(V(E(R(R(I(D(E(S)?)?)?)?)?)?)?)?)?)?)?)?)?$/.test(nm) && !AN.DIMVARS[nm]) {
      const ids = await pickSel(c); if (!ids) return; let n = 0;
      for (const id of ids) { const e = c.get(id); if (e && e.type === 'dim' && e.ov) { const u = { ...e }; delete u.ov; c.update(u); n++; } }
      c.msg(`Overrides cleared on ${n} dimension(s).`); return;
    }
    if (!AN.DIMVARS[nm]) { c.msg(`Unknown dimension variable "${nm}".`); continue; }
    const val = await c.string(`Enter new value for dimension variable <${X.showCalc ? '' : ''}>:`, { default: '' }); if (val == null || String(val).trim() === '') continue;
    sets.push([nm, String(val).trim()]);
  }
  if (!sets.length) return;
  const ids = await pickSel(c); if (!ids) return; let n = 0;
  for (const id of ids) {
    const e = c.get(id); if (!e || e.type !== 'dim') continue;
    let ov = { ...(e.ov || {}) };
    try { for (const [nm, val] of sets) { const st = AN.setDimVar({ ...ov }, nm, val); ov = st; } } catch (er) { c.msg(String(er.message || er)); return; }
    c.update({ ...e, ov }); n++;
  }
  c.msg(`${n} dimension(s) overridden.`);
};
R15.DIMDISASSOCIATE = async (c) => {
  const ids = await pickSel(c, 'Select dimensions to disassociate:'); if (!ids) return; let n = 0;
  for (const id of ids) { const e = c.get(id); if (e && e.type === 'dim' && (e.refs || e.assoc)) { const u = { ...e }; delete u.refs; delete u.assoc; c.update(u); n++; } }
  c.msg(`${n} disassociated.`);
};
R15.DIMREASSOCIATE = async (c) => {
  const ids = (await pickSel(c, 'Select dimensions to reassociate:') || []).filter((id) => c.get(id) && c.get(id).type === 'dim'); if (!ids.length) return;
  let n = 0;
  for (const id of ids) {
    const e = c.get(id);
    if (e.kind === 'radius' || e.kind === 'diameter') {
      const pk = await c.entity('Select arc or circle <next>:', { types: ['circle', 'arc'] }); if (!pk) return; if (typeof pk === 'string') continue;
      { let u = { ...e, p1: [pk.ent.cx, pk.ent.cy] }; delete u.assoc; if (A && A.dimAssoc) u = A.dimAssoc(u); c.update(u); } n++; continue;
    }
    if (!(e.p1 && e.p2)) continue;
    const a = await c.point('Specify first extension line origin or [Select object] <next>:', { keywords: ['Select object'] }); if (a === null || a === undefined) continue;
    if (a === 'Select object') {
      const pk = await c.entity('Select object:', { types: ['line'] }); if (!pk || typeof pk === 'string') continue;
      { let u = { ...e, p1: [pk.ent.x1, pk.ent.y1], p2: [pk.ent.x2, pk.ent.y2] }; delete u.assoc; if (A && A.dimAssoc) u = A.dimAssoc(u); c.update(u); } n++; continue;
    }
    if (!isPt(a)) continue;
    const b = await c.point('Specify second extension line origin <next>:', { base: a }); if (!isPt(b)) continue;
    let u = { ...e, p1: a, p2: b }; delete u.assoc; if (A && A.dimAssoc) u = A.dimAssoc(u); c.update(u); n++;
  }
  c.msg(`${n} dimension(s) reassociated.`);
};
R15.DIMJOGLINE = async (c) => {
  const pk = await c.entity('Select dimension to add jog or [Remove]:', { types: ['dim'], keywords: ['Remove'] }); if (!pk) return;
  if (pk === 'Remove') { const r = await c.entity('Select jog to remove:', { types: ['dim'] }); if (!r || typeof r === 'string') return; const u = { ...r.ent }; delete u.jog; c.update(u); return; }
  if (typeof pk === 'string') return;
  if (pk.ent.kind !== 'linear' && pk.ent.kind !== 'aligned') { c.msg('Jog lines go on linear and aligned dimensions.'); return; }
  const at = await c.point('Specify jog location (or press ENTER):', { default: null });
  let p = isPt(at) ? at : null;
  if (!p) { try { const g = G.dimGeometry(pk.ent, c.doc); const i = (g.kinds || []).indexOf('d'); const l = g.lines[i >= 0 ? i : 0]; p = [(l[0] + l[2]) / 2, (l[1] + l[3]) / 2]; } catch { p = pk.pt; } }
  c.update({ ...pk.ent, jog: { p } });
};

// ------------------------------------------------------------------ TOLERANCE (TOL)
R15.TOLERANCE = async (c) => {
  let rows = null;
  if (c.preset && Array.isArray(c.preset.rows)) rows = c.preset.rows;
  else {
    const sk = Object.keys(X.GDT);
    const sym = await c.keyword(`Enter geometric characteristic [${sk.join('/')}] <POS>:`, sk, 'POS'); if (!sym) return;
    const t1 = await c.string('Enter tolerance 1 (prefix with D for a diameter symbol):', { default: '' }); if (t1 == null) return;
    const d1 = await c.string('Enter datum 1 <none>:', { default: '' }); if (d1 == null) return;
    const d2 = d1 ? await c.string('Enter datum 2 <none>:', { default: '' }) : '';
    const s1 = String(t1).trim(); rows = [{ sym, tol1: s1.replace(/^d/i, ''), dia1: /^d/i.test(s1), d1: String(d1 || '').trim(), d2: String(d2 || '').trim() }];
  }
  if (!rows || !rows.length) return;
  const h = c.st.textH || 2.5;
  const p = await c.point('Enter tolerance location:', { preview: (q) => X.toleranceEnts(q, rows, h) }); if (!isPt(p)) return;
  const ents = X.toleranceEnts(p, rows, h);
  const ids = ents.map((e) => c.add({ ...e, layer: c.doc.current }).id);
  if (A && A.makeGroup) A.makeGroup(ids, 'feature control frame');
};

// ------------------------------------------------------------------ the dash forms
R15['-BLOCK'] = async (c) => CMDS.BLOCK(c);
R15['-PURGE'] = async (c) => {
  const kws = ['Blocks', 'Dimstyles', 'Groups', 'LAyers', 'LTypes', 'textSTyles', 'Mlinestyles', 'Tablestyles', 'Zero-length geometry', 'Empty text objects', 'All'];
  const k = await c.keyword(`Enter type of unused objects to purge [${kws.join('/')}]:`, kws, null); if (!k) return;
  if (k === 'Zero-length geometry' || k === 'Empty text objects' || k === 'All') {
    const bad = c.doc.ents.filter((e) => (k !== 'Empty text objects' && ((e.type === 'line' && hyp(e.x2 - e.x1, e.y2 - e.y1) < 1e-12) || ((e.type === 'circle' || e.type === 'arc') && !(e.r > 1e-12)) || (e.type === 'polyline' && (e.pts || []).length < 2))) || (k !== 'Zero-length geometry' && (e.type === 'text' || e.type === 'mtext') && !String(e.text || '').trim())).map((e) => e.id);
    if (bad.length) c.remove(bad); c.msg(`${bad.length} empty or zero-length object(s) deleted.`);
    if (k !== 'All') return;
  }
  const names = await c.string('Enter name(s) to purge <*>:', { default: '*' }); const re = new RegExp(`^${String(names || '*').trim().replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i');
  const verify = await c.keyword('Verify each name to be purged? [Yes/No] <Y>:', ['Yes', 'No'], 'Yes'); if (!verify) return;
  const all = (k === 'All'), used = { layers: new Set(['0', 'DEFPOINTS', String(c.doc.current).toUpperCase()]), blocks: new Set(), dim: new Set(), ts: new Set(['STANDARD']), lt: new Set(['CONTINUOUS', 'BYLAYER', 'BYBLOCK']), ml: new Set(['STANDARD']), tb: new Set(['STANDARD']) };
  const walk = (ents) => { for (const e of ents || []) { used.layers.add(String(e.layer).toUpperCase()); if (e.type === 'insert') { used.blocks.add(e.block); if (e.dynBlock) used.blocks.add(e.dynBlock); } if (e.type === 'dim') used.dim.add(e.style || 'Standard'); if (e.style) { used.ts.add(String(e.style).toUpperCase()); used.ml.add(String(e.style).toUpperCase()); used.tb.add(String(e.style).toUpperCase()); } if (e.ltype) used.lt.add(String(e.ltype).toUpperCase()); } };
  walk(c.doc.ents); if (Array.isArray(c.doc._model)) walk(c.doc._model); for (const L of c.doc.layouts || []) walk(L.ents); for (const b of Object.values(c.doc.blocks || {})) walk(b.ents);
  for (const l of c.doc.layers) if (l.ltype) used.lt.add(String(l.ltype).toUpperCase());
  for (const s of Object.values(c.doc.dimStyles || {})) if (s.txsty) used.ts.add(String(s.txsty).toUpperCase());
  if (c.doc.cdimstyle) used.dim.add(c.doc.cdimstyle); if (c.doc.ctextstyle) used.ts.add(String(c.doc.ctextstyle).toUpperCase()); if (c.doc.celtype) used.lt.add(String(c.doc.celtype).toUpperCase());
  const todo = [];
  if (all || k === 'Blocks') for (const n of Object.keys(c.doc.blocks || {})) if (!used.blocks.has(n) && !n.startsWith('*') && !c.doc.blocks[n].xref && !c.doc.blocks[n].dep && re.test(n)) todo.push(['blocks', n]);
  if (all || k === 'LAyers') for (const l of c.doc.layers) if (!used.layers.has(l.name.toUpperCase()) && !l.xref && re.test(l.name)) todo.push(['layers', l.name]);
  if (all || k === 'Dimstyles') for (const n of Object.keys(c.doc.dimStyles || {})) if (!used.dim.has(n) && n !== 'Standard' && re.test(n)) todo.push(['dimStyles', n]);
  if (all || k === 'textSTyles') for (const n of Object.keys(c.doc.textStyles || {})) if (!used.ts.has(n.toUpperCase()) && re.test(n)) todo.push(['textStyles', n]);
  if (all || k === 'LTypes') for (const n of Object.keys(c.doc.linetypes || {})) if (!used.lt.has(n.toUpperCase()) && re.test(n)) todo.push(['linetypes', n]);
  if (all || k === 'Mlinestyles') for (const n of Object.keys(c.doc.mlstyles || {})) if (!used.ml.has(n.toUpperCase()) && re.test(n)) todo.push(['mlstyles', n]);
  if (all || k === 'Tablestyles') for (const n of Object.keys(c.doc.tableStyles || {})) if (!used.tb.has(n.toUpperCase()) && re.test(n)) todo.push(['tableStyles', n]);
  if (all || k === 'Groups') for (const g of c.doc.groups || []) if (!(g.ids || []).length && re.test(g.name)) todo.push(['groups', g.name]);
  let n = 0;
  for (const [kind, name] of todo) {
    if (verify === 'Yes') { const y = await c.keyword(`Purge ${kind.replace(/s$/, '').replace(/([A-Z])/g, ' $1').toLowerCase()} "${name}"? [Yes/No] <N>:`, ['Yes', 'No'], 'No'); if (y === null || y === undefined) return; if (y !== 'Yes') continue; }
    c.editDoc((d) => { if (kind === 'layers') d.layers = d.layers.filter((l) => l.name !== name); else if (kind === 'groups') d.groups = d.groups.filter((g) => g.name !== name); else { const o = { ...(d[kind] || {}) }; delete o[name]; d[kind] = o; } });
    c.msg(`Deleting ${kind.replace(/s$/, '')} "${name}".`); n++;
  }
  c.msg(n ? `${n} item(s) purged.` : 'No unreferenced items found.');
};

// ------------------------------------------------------------------ XBIND (XB / -XB)
R15['-XBIND'] = async (c) => {
  const k = await c.keyword('Enter symbol type to bind [Block/Dimstyle/LAyer/LType/Style]:', ['Block', 'Dimstyle', 'LAyer', 'LType', 'Style'], null); if (!k) return;
  const nm = await c.string('Enter dependent name(s) to bind (ref|name):', { default: '' }); if (!nm) return;
  const re = new RegExp(`^${String(nm).trim().replace(/[.+^${}()[\]\\]/g, '\\$&').replace(/\|/g, '\\|').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i');
  let n = 0;
  c.editDoc((d) => { n = xbind(d, k, re); });
  c.msg(n ? `${n} ${k.toLowerCase()}(s) bound.` : 'No matching dependent names.');
};
/** Copy dependent layers / blocks ("ref|name") into the drawing as "ref$0$name". → count */
export function xbind(d, kind, re) {
  let n = 0; const bound = (s) => s.replace('|', '$0$');
  if (kind === 'LAyer') for (const l of d.layers.slice()) if (l.name.includes('|') && re.test(l.name) && !d.layers.some((q) => q.name === bound(l.name))) { const nl = { ...l, name: bound(l.name) }; delete nl.xref; d.layers.push(nl); n++; }
  if (kind === 'Block') for (const [bn, b] of Object.entries(d.blocks || {})) if (bn.includes('|') && re.test(bn) && !d.blocks[bound(bn)]) {
    const ents = b.ents.map((e) => { const q = { ...e, id: G.newId() }; if (q.layer && q.layer.includes('|')) { if (!d.layers.some((l) => l.name === bound(q.layer))) { const src = d.layers.find((l) => l.name === q.layer) || { color: 7 }; const nl = { ...src, name: bound(q.layer), visible: true }; delete nl.xref; d.layers.push(nl); } q.layer = bound(q.layer); } return q; });
    const nb = { ...b, ents }; delete nb.dep; d.blocks = { ...d.blocks, [bound(bn)]: nb }; n++;
  }
  return n;
}

// ------------------------------------------------------------------ TEXTALIGN (TA)
R15.TEXTALIGN = async (c) => {
  const ids = (await pickSel(c, 'Select text objects to align:') || []).filter((id) => { const e = c.get(id); return e && (e.type === 'text' || e.type === 'mtext'); }); if (!ids.length) return;
  for (;;) {
    const r = await c.entity('Select text object to align to or [Options]', { types: ['text', 'mtext'], keywords: ['Options'] }); if (!r) return;
    if (r === 'Options') { const o = await c.keyword('Enter an option [Distribute/Set spacing/Current vertical/Current horizontal] <Current vertical>:', ['Distribute', 'Set spacing', 'Current vertical', 'Current horizontal'], 'Current vertical'); if (o === 'Set spacing') { const s = await c.dist('Specify spacing'); if (typeof s === 'number') c.st.taGap = s; } else if (o) c.st.taMode = o; continue; }
    if (typeof r === 'string') return;
    const ref = r.ent, base = [ref.x, ref.y];
    const mode = c.st.taMode || 'Current vertical';
    const second = await c.point('Pick second point', { base, default: null, preview: (q) => [Ln(base, q)] });
    const dir = isPt(second) ? second : mode === 'Current horizontal' ? [base[0] + 1, base[1]] : [base[0], base[1] - 1];
    const list = ids.filter((id) => id !== ref.id).map((id) => c.get(id));
    const gap = mode === 'Distribute' ? 0 : c.st.taGap > 0 ? c.st.taGap : 0;
    let pts;
    if (mode === 'Distribute' && isPt(second)) pts = list.map((_, i) => [base[0] + (second[0] - base[0]) * ((i + 1) / list.length), base[1] + (second[1] - base[1]) * ((i + 1) / list.length)]);
    else pts = X.alignTextPts(list, base, dir, gap);
    list.forEach((e, i) => c.update({ ...e, x: pts[i][0], y: pts[i][1], ...(e.just ? { just: ref.just } : {}), align: ref.align, ...(ref.attach ? { attach: ref.attach } : {}) }));
    c.msg(`${list.length} text object(s) aligned.`); c.clearSel(); return;
  }
};

// ------------------------------------------------------------------ BREAKATPOINT
R15.BREAKATPOINT = async (c) => {
  const pk = await c.entity('Select object:', { types: ['line', 'arc', 'polyline', 'ellipse', 'spline', 'xline', 'ray'] }); if (!pk || typeof pk === 'string') return;
  const p = await c.point('Specify break point:'); if (!isPt(p)) return;
  let res = null; try { res = G.breakEnt(pk.ent, p, p); } catch { res = null; }
  if (!res || res.length < 2) { c.msg(pk.ent.type === 'circle' || pk.ent.closed ? 'A closed object needs two different break points.' : 'Nothing to break there.'); return; }
  c.replace(pk.ent.id, res);
};

// ------------------------------------------------------------------ LIMITS
R15.LIMITS = async (c) => {
  c.msg('Reset Model space limits:');
  const lo = V('LIMMIN', [0, 0]), hi = V('LIMMAX', [420, 297]);
  const a = await c.point(`Specify lower left corner or [ON/OFF] <${fmt(lo[0])},${fmt(lo[1])}>`, { keywords: ['ON', 'OFF'], default: 'keep', nosnap: true });
  if (a === 'ON' || a === 'OFF') { A.setVar('LIMCHECK', a === 'ON' ? 1 : 0); c.msg(a === 'ON' ? 'Points outside the limits are refused.' : 'Limits checking off.'); return; }
  if (a === null || a === undefined) return;
  const p0 = isPt(a) ? a : lo;
  const b = await c.point(`Specify upper right corner <${fmt(hi[0])},${fmt(hi[1])}>`, { default: 'keep', nosnap: true, base: p0 }); if (b === null || b === undefined) return;
  const p1 = isPt(b) ? b : hi;
  if (!(p1[0] > p0[0] && p1[1] > p0[1])) { c.msg('The upper right corner must be above and right of the lower left.'); return; }
  A.setVar('LIMMIN', p0.slice()); A.setVar('LIMMAX', p1.slice());
};

// ------------------------------------------------------------------ JOIN keeping lines / arcs whole
R15.JOIN = async (c) => {
  const src = await c.select('Select source object or multiple objects to join at once:'); if (!src || !src.length) { c.msg('Nothing selected.'); return; }
  let ids = src.slice();
  if (ids.length === 1) { const more = await c.select('Select objects to join:'); if (more && more.length) ids = [...ids, ...more.filter((i) => !ids.includes(i))]; }
  const ents = ids.map((id) => c.get(id)).filter(Boolean);
  if (ents.length < 2) { c.msg('Select two or more objects to join.'); return; }
  const tol = 1e-6 * Math.max(1, ...ents.map((e) => { try { const b = G.bbox(e, c.doc); return Math.max(...b.map(Math.abs)); } catch { return 1; } }));
  const same = X.joinSameType(ents, tol);
  if (same) {
    if (same.type === 'arc' || same.type === 'circle') { c.replace(ents[0].id, [{ ...same, ...props(ents[0]) }]); c.remove(ents.slice(1).map((e) => e.id)); c.msg(`${ents.length - 1} arc(s) joined to the source ${same.type === 'circle' ? 'and converted to a circle' : ''}.`); }
    else { c.replace(ents[0].id, [{ ...same, ...props(ents[0]) }]); c.remove(ents.slice(1).map((e) => e.id)); c.msg(`${ents.length - 1} line(s) joined to the source.`); }
    c.clearSel(); return;
  }
  const c2 = Object.create(c); c2.select = () => Promise.resolve(ids);
  return CMDS.__JOIN0(c2);
};

// ------------------------------------------------------------------ MATCHPROP with Settings, one target at a time
const MP_BITS = [['Color', 1], ['Layer', 2], ['Linetype', 4], ['Linetype scale', 8], ['Lineweight', 16], ['Transparency', 32], ['Text', 64], ['Dimension', 128], ['Hatch', 256], ['Polyline', 512], ['Viewport', 1024], ['Table', 2048], ['Multileader', 4096]];
export function matchProps(s, e, bits) {
  const u = { ...e };
  const cp = (k) => { if (s[k] === undefined) delete u[k]; else u[k] = s[k]; };
  if (bits & 1) { cp('color'); cp('tc'); } if (bits & 2) cp('layer'); if (bits & 4) cp('ltype'); if (bits & 8) cp('ltscale'); if (bits & 16) cp('lw'); if (bits & 32) cp('transp');
  if (bits & 64 && /^(text|mtext|attdef)$/.test(s.type) && s.type === e.type) { for (const k of ['style', 'h', 'width', 'oblique']) cp(k); }
  if (bits & 128 && s.type === 'dim' && e.type === 'dim') { cp('style'); cp('ov'); }
  if (bits & 256 && s.type === 'hatch' && e.type === 'hatch') { for (const k of ['pattern', 'scale', 'angle', 'patdef', 'gradient', 'bg']) cp(k); }
  if (bits & 512 && s.type === 'polyline' && e.type === 'polyline') { cp('cw'); if (!s.cw) delete u.widths; }
  if (bits & 2048 && s.type === 'table' && e.type === 'table') cp('style');
  if (bits & 4096 && s.type === 'mleader' && e.type === 'mleader') { for (const k of ['h', 'arrowType', 'arrow', 'landing', 'gap', 'style', 'mlstyle']) cp(k); }
  for (const q of Object.keys(u)) if (u[q] === undefined) delete u[q];
  return u;
}
R15.MATCHPROP = async (c) => {
  const src = await c.entity('Select source object:'); if (!src || typeof src === 'string') return;
  const s = src.ent;
  const pre = null;
  const bits = () => V('MATCHPROPSET', 2047) | 0;
  const SHORT = { Linetype: 'Ltype', 'Linetype scale': 'Ltscale', Dimension: 'Dim' }; // the words of the settings line
  const names = () => MP_BITS.filter(([, b]) => bits() & b).map(([n]) => SHORT[n] || n).join(' ');
  c.msg(`Current active settings:  ${names()}`);
  let n = 0; const done = new Set();
  const apply = (ids) => { for (const id of ids || []) { const e = c.get(id); if (!e || id === s.id || done.has(id)) continue; c.update(matchProps(s, e, bits())); done.add(id); n++; } };
  for (;;) {
    const ids = await c.select('Select destination object(s) or [Settings]:', { keywords: ['Settings'], onPick: apply, brush: true });
    if (ids === 'Settings') { if (A && A.matchpropSettings) await A.matchpropSettings(); else { const v = await c.string(`Enter MATCHPROPSET bit code <${bits()}>:`, { default: '' }); if (v && A) A.setVar('MATCHPROPSET', parseInt(v, 10) || 0); } continue; }
    apply(Array.isArray(ids) ? ids : []);
    break;
  }
  void pre; void n;
  c.clearSel();
};

// ------------------------------------------------------------------ STRETCH with the normal selection and Displacement
R15.STRETCH = async (c) => {
  c.msg('Select objects to stretch by crossing-window or crossing-polygon...');
  const wins = [];
  const ids = await c.select('Select objects:', { windows: wins, crossingDefault: true }); if (!ids || !ids.length) { c.msg('Nothing selected.'); return; }
  const shapes = wins.filter((w) => w.crossing);
  const inside = (q) => shapes.some((w) => (w.rect ? q[0] >= w.rect[0] && q[0] <= w.rect[2] && q[1] >= w.rect[1] && q[1] <= w.rect[3] : pip(q, w.poly)));
  const moveAll = (d, cap) => {
    const out = [];
    for (const id of cap ? ids.slice(0, cap) : ids) {
      const e = c.get(id); if (!e) continue;
      if (!shapes.length) { out.push([e, G.transform(e, G.matTranslate(d[0], d[1]))]); continue; } // picked only: moved whole
      let t = null;
      for (const w of shapes) { const r = w.rect || bboxPts(w.poly); try { t = stretchIn(t || e, r, d, w.poly ? inside : null, c.doc); } catch { t = null; } }
      out.push([e, t]);
    }
    return out;
  };
  const base = await c.point('Specify base point or [Displacement] <Displacement>', { keywords: ['Displacement'], default: 'Displacement' });
  if (base === null || base === undefined) return;
  let d;
  if (base === 'Displacement') { const v = await c.point(`Specify displacement <${fmt(c.st.lastDisp ? c.st.lastDisp[0] : 0)},${fmt(c.st.lastDisp ? c.st.lastDisp[1] : 0)}>:`, { default: c.st.lastDisp || [0, 0] }); if (!isPt(v)) return; d = v; }
  else {
    const q = await c.point('Specify second point or <use first point as displacement>', { base, default: base, preview: (z) => moveAll([z[0] - base[0], z[1] - base[1]], 200).map((x) => x[1]).filter(Boolean) });
    if (!isPt(q)) return;
    d = q === base ? base.slice() : [q[0] - base[0], q[1] - base[1]];
  }
  c.st.lastDisp = d.slice();
  let n = 0;
  for (const [e, t] of moveAll(d)) if (t) { c.update({ ...t, id: e.id }); n++; }
  c.msg(`${n} object(s) stretched.`); c.clearSel();
};
function pip(q, poly) { let ins = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > q[1]) !== (b[1] > q[1]) && q[0] < ((b[0] - a[0]) * (q[1] - a[1])) / (b[1] - a[1] || 1e-300) + a[0]) ins = !ins; } return ins; }
function bboxPts(pts) { let b = [Infinity, Infinity, -Infinity, -Infinity]; for (const q of pts) b = [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[0]), Math.max(b[3], q[1])]; return b; }
/** G.stretch for a window, or for a polygon (points inside it move; others stay). */
function stretchIn(e, r, d, insideFn, doc) {
  if (!insideFn) return G.stretch(e, r, d[0], d[1], doc) || e;
  // polygon: move the vertices / end points inside the polygon
  const mv = (q) => (insideFn(q) ? [q[0] + d[0], q[1] + d[1], ...q.slice(2)] : q);
  switch (e.type) {
    case 'line': { const a = mv([e.x1, e.y1]), b = mv([e.x2, e.y2]); return { ...e, x1: a[0], y1: a[1], x2: b[0], y2: b[1] }; }
    case 'polyline': return { ...e, pts: e.pts.map(mv) };
    case 'dim': return { ...e, p1: mv(e.p1), p2: mv(e.p2), p3: insideFn(e.p3) ? mv(e.p3) : e.p3 };
    default: { const k = G.snapPoints(e, doc); const key = (k.ins && k.ins[0]) || (k.cen && k.cen[0]) || (k.end && k.end[0]); return key && insideFn(key) ? G.transform(e, G.matTranslate(d[0], d[1])) : e; }
  }
}

// ------------------------------------------------------------------ CHAMFER with Undo, mEthod and Shift (sharp corner)
R15.CHAMFER = async (c) => {
  const ch0 = CMDS.__CHAMFER0;
  const done = []; let first = null;
  let method = V('CHAMMODE', 0) ? 'Angle' : 'Distance';
  const c2 = Object.create(c);
  c2.entity = async (prompt, o = {}) => {
    const isFirst = /first line/i.test(prompt);
    const kws = isFirst && o.keywords ? (() => { const k = [...new Set(['Undo', ...o.keywords, 'mEthod'])]; const m = k.indexOf('Multiple'); if (m >= 0) { k.splice(m, 1); k.push('Multiple'); } return k; })() : o.keywords; // [Undo/Polyline/Distance/Angle/Trim/mEthod/Multiple]
    const p = await c.entity(isFirst ? 'Select first line' : prompt, kws ? { ...o, keywords: kws } : o);
    if (p === 'Undo') { const u = done.pop(); if (u) { for (const e of u.upd) if (c.get(e.id)) c.update(e); if (u.add.length) c.remove(u.add.filter((id) => c.get(id))); c.msg('Undone.'); } else c.msg('Nothing to undo.'); return c2.entity(prompt, o); }
    if (p === 'mEthod') { const k = await c.keyword(`Enter trim method [Distance/Angle] <${method}>:`, ['Distance', 'Angle'], method); if (k) { method = k; if (A) A.setVar('CHAMMODE', k === 'Angle' ? 1 : 0); } return c2.entity(prompt, o); }
    if (p && typeof p === 'object' && p.ent && isFirst) { first = p; done.push({ upd: [], add: [] }); }
    if (p && typeof p === 'object' && p.ent && !isFirst && p.shift && first) { // Shift: a sharp corner instead of a chamfer
      let res = null; try { res = G.chamferCurves(first.ent, first.pt, p.ent, p.pt, 0, 0, true); } catch { res = null; }
      if (!res) { c.msg('Those objects do not meet.'); return null; }
      if (res.e1 && res.e1 !== first.ent) c2.update({ ...res.e1, id: first.ent.id });
      if (res.e2 && res.e2 !== p.ent) c2.update({ ...res.e2, id: p.ent.id });
      return null;
    }
    return p;
  };
  c2.update = (e) => { const last = done[done.length - 1]; const o = c.get(e.id); if (last && o) last.upd.push({ ...o }); return c.update(e); };
  c2.add = (e) => { const n = c.add(e); const last = done[done.length - 1]; if (last && n) last.add.push(n.id); return n; };
  return ch0(c2);
};

// ------------------------------------------------------------------ EXPLODE: hatches, tables, multilines, regions too; MTEXT → TEXT
R15.EXPLODE_TYPES = ['insert', 'polyline', 'dim', 'mtext', 'mleader', 'hatch', 'table', 'mline', 'region'];

// ------------------------------------------------------------------ SPLINE with Knots, toLerance, tangencies, Undo, Close
R15.SPLINE = async (c) => {
  let method = c.st.splMethod || 'Fit', knots = c.st.splKnots || 'Chord';
  for (;;) {
    c.msg(`Current settings: Method=${method}   Knots=${knots}`);
    const kws = method === 'Fit' ? ['Method', 'Knots', 'Object'] : ['Method', 'Degree', 'Object'];
    const p = await c.point(`Specify first point or [${kws.join('/')}]`, { keywords: kws });
    if (p === null || p === undefined) return;
    if (p === 'Method') { const k = await c.keyword(`Enter spline creation method [Fit/CV] <${method}>:`, ['Fit', 'CV'], method); if (k) method = c.st.splMethod = k; continue; }
    if (p === 'Knots') { const k = await c.keyword(`Enter knot parameterization [Chord/Square root/Uniform] <${knots === 'Sqrt' ? 'Square root' : knots}>:`, ['Chord', 'Square root', 'Uniform'], knots === 'Sqrt' ? 'Square root' : knots); if (k) knots = c.st.splKnots = k === 'Square root' ? 'Sqrt' : k; continue; }
    if (p === 'Degree') { await c.string('Enter degree of spline <3>:', { default: '3' }); c.msg('Degree 3 is used.'); continue; }
    if (p === 'Object') { const o0 = CMDS.__SPLINE0; let once = true; const c2 = Object.create(c); c2.point = (pr, o) => (once ? (once = false, Promise.resolve('Object')) : c.point(pr, o)); return o0(c2); }
    if (!isPt(p)) continue;
    const pts = [p]; let t0 = null, t1 = null, tol = 0;
    const mk = (q, closed) => { if (method === 'CV') { const s = CV.splineFromCV(q, closed); return s ? { type: 'polyline', ...s } : null; } const s = CV.splineFromFit(q, closed, { knots, t0, t1, tol }); return s ? { type: 'polyline', ...s } : null; };
    for (;;) {
      const first = pts.length === 1;
      const kws = method === 'Fit' ? (first ? ['start Tangency', 'toLerance'] : ['end Tangency', 'toLerance', 'Undo', ...(pts.length >= 3 ? ['Close'] : [])]) : (first ? [] : ['Undo', ...(pts.length >= 3 ? ['Close'] : [])]);
      const q = await c.point(`Enter next point${kws.length ? ` or [${kws.join('/')}]` : ''}`, { base: pts[pts.length - 1], keywords: kws, preview: (z) => { const n = mk([...pts, z], false); return n ? [n] : [Ln(pts[pts.length - 1], z)]; } });
      if (q === 'Undo') { if (pts.length > 1) pts.pop(); continue; }
      if (q === 'Close') { const n = mk(pts, true); if (n) c.add(n); return; }
      if (q === 'start Tangency') { const t = await c.point('Specify start tangent:', { base: pts[0] }); if (isPt(t)) t0 = [t[0] - pts[0][0], t[1] - pts[0][1]]; continue; }
      if (q === 'end Tangency') { const t = await c.point('Specify end tangent:', { base: pts[pts.length - 1] }); if (isPt(t)) t1 = [t[0] - pts[pts.length - 1][0], t[1] - pts[pts.length - 1][1]]; break; }
      if (q === 'toLerance') { const v = await c.dist(`Specify fit tolerance <${fmt(tol)}>`, { default: tol }); if (typeof v === 'number' && v >= 0) tol = v; continue; }
      if (!isPt(q)) break;
      if (hyp(q[0] - pts[pts.length - 1][0], q[1] - pts[pts.length - 1][1]) < 1e-12) continue;
      pts.push(q);
    }
    if (pts.length >= 2) { const n = mk(pts, false); if (n) c.add(n); }
    return;
  }
};

// ------------------------------------------------------------------ REVCLOUD Modify
R15.REVCLOUD = async (c) => {
  const r0 = CMDS.__REVCLOUD0;
  const c2 = Object.create(c);
  let first = true;
  c2.point = async (prompt, o = {}) => {
    if (!first) return c.point(prompt, o);
    first = false;
    const kws = [...(o.keywords || []), 'Modify'];
    const p = await c.point(prompt.replace('/Style]', '/Style/Modify]'), { ...o, keywords: kws });
    if (p !== 'Modify') return p;
    await revModify(c); return null;
  };
  return r0(c2);
};
async function revModify(c) {
  const pk = await c.entity('Select polyline to modify:', { types: ['polyline'] }); if (!pk || typeof pk === 'string') return;
  const e = pk.ent, arc = (e.revcloud && e.revcloud.arc) || c.st.rcArc || 15;
  const pts = [];
  const a = await c.point('Specify next point:'); if (!isPt(a)) return; pts.push(a);
  for (;;) { const q = await c.point('Specify next point or [Undo]', { base: pts[pts.length - 1], keywords: pts.length > 1 ? ['Undo'] : [] }); if (q === 'Undo') { pts.pop(); continue; } if (!isPt(q)) break; pts.push(q); }
  if (pts.length < 2) return;
  // the new run replaces the piece of the outline between the vertices nearest its two ends
  const V0 = e.pts.map((q) => [q[0], q[1]]);
  const near = (p) => { let bi = 0, bd = Infinity; V0.forEach((q, i) => { const d = hyp(q[0] - p[0], q[1] - p[1]); if (d < bd) { bd = d; bi = i; } }); return bi; };
  let i0 = near(pts[0]), i1 = near(pts[pts.length - 1]);
  const side = await c.point('Pick a point on the side to erase:');
  const pathA = []; for (let k = i0; ; k = (k + 1) % V0.length) { pathA.push(V0[k]); if (k === i1) break; }
  const pathB = []; for (let k = i1; ; k = (k + 1) % V0.length) { pathB.push(V0[k]); if (k === i0) break; }
  const dA = isPt(side) ? Math.min(...pathA.map((q) => hyp(q[0] - side[0], q[1] - side[1]))) : 0, dB = isPt(side) ? Math.min(...pathB.map((q) => hyp(q[0] - side[0], q[1] - side[1]))) : 1;
  const keep = dA < dB ? pathB : pathA; // erase the side that was picked
  const outline = dA < dB ? [...pts.map((q) => q.slice()), ...keep.slice(1, -1)] : [...keep, ...pts.slice(1, -1).reverse()];
  const np = CV.revcloudPts(outline, arc, true);
  if (!np) { c.msg('Could not rebuild the cloud.'); return; }
  void i0; void i1;
  c.update({ ...e, pts: np, closed: true, revcloud: { ...(e.revcloud || {}), arc } });
  c.msg('Revision cloud modified.');
}

// ------------------------------------------------------------------ PLINE: echo the width first
R15.PLINE = async (c) => {
  const w = c.st.plWidth ?? V('PLINEWID', 0) ?? 0;
  const p0 = CMDS.__PLINE0;
  let first = true;
  const c2 = Object.create(c);
  c2.point = (prompt, o) => { if (first) { first = false; } return c.point(prompt, o); };
  void w; // R11 prints "Current line-width is …" once, after the start point
  return p0(c2);
};

// ------------------------------------------------------------------ MIRROR: MIRRTEXT 1 mirrors text
export function mirrorTextFix(e, M) {
  // the text's frame goes through the mirror: its up direction maps over and its reading direction flips
  const p = [e.x, e.y], q = [M[0] * p[0] + M[2] * p[1] + M[4], M[1] * p[0] + M[3] * p[1] + M[5]];
  const r = e.rot || 0, up = [-Math.sin(r), Math.cos(r)], nu = [M[0] * up[0] + M[2] * up[1], M[1] * up[0] + M[3] * up[1]];
  const out = { ...e, x: q[0], y: q[1], rot: Math.atan2(nu[1], nu[0]) - Math.PI / 2 };
  if (e.mirrorX) delete out.mirrorX; else out.mirrorX = true;
  if (e.ax != null && e.ay != null) { out.ax = M[0] * e.ax + M[2] * e.ay + M[4]; out.ay = M[1] * e.ax + M[3] * e.ay + M[5]; }
  return out;
}
R15.MIRROR = async (c) => {
  const ids = await pickSel(c); if (!ids) return;
  const a = await c.point('Specify first point of mirror line:'); if (!isPt(a)) return;
  const tr = (q) => ids.slice(0, 300).map((id) => { const e = c.get(id); try { return e && mirOne(e, G.matMirror(a, q)); } catch { return null; } }).filter(Boolean);
  const b = await c.point('Specify second point of mirror line', { base: a, preview: (q) => (hyp(q[0] - a[0], q[1] - a[1]) > 1e-9 ? tr(q) : []) });
  if (!isPt(b) || hyp(b[0] - a[0], b[1] - a[1]) < 1e-12) return;
  const k = await c.keyword('Erase source objects? [Yes/No] <No>:', ['Yes', 'No'], 'No'); if (!k) return;
  const M = G.matMirror(a, b);
  for (const id of ids) { const e = c.get(id); if (!e) continue; let n; try { n = mirOne(e, M); } catch { n = null; } if (!n) continue; if (k === 'Yes') c.update({ ...n, id: e.id }); else c.add({ ...n, id: G.newId() }); }
  c.clearSel();
};
const mirOne = (e, M) => (V('MIRRTEXT', 0) === 1 && (e.type === 'text' || e.type === 'mtext' || e.type === 'attdef') ? mirrorTextFix(e, M) : G.transform(e, M));

export const R15_DESCS = {
  COLOR: 'Color for new objects (Select Color dialog)', '-COLOR': 'Color for new objects, on the command line', RENAME: 'Rename layers, blocks, styles, views, layouts…',
  '-RENAME': 'Rename a named object on the command line', QUICKCALC: 'Calculator palette (Ctrl+8)', CAL: 'Evaluate an expression (\'CAL works inside commands)',
  CHANGE: 'Change point of lines, circles, text, or object properties', FILTER: 'Selection filters: object type and property rules (named, saved)',
  PASTESPEC: 'Paste the clipboard as objects, as a block, or as text', SPLINEDIT: 'Edit a spline: close, join, fit data, vertices, reverse, to polyline',
  MLEADERSTYLE: 'Multileader styles', MLEADERALIGN: 'Line up multileaders', MLEADERCOLLECT: 'Gather several multileaders into one', MLEADEREDIT: 'Add or remove leader lines of a multileader',
  DIMCENTER: 'Center mark on a circle or arc', CENTERMARK: 'Center mark with center lines on a circle or arc', CENTERLINE: 'Center line between two lines',
  DIMOVERRIDE: 'Override dimension variables on chosen dimensions', DIMREASSOCIATE: 'Tie dimensions to objects again', DIMDISASSOCIATE: 'Cut dimensions loose from their objects',
  TOLERANCE: 'Geometric tolerance (feature control frame)', DIMJOGLINE: 'Add or remove a jog in a linear dimension', '-BLOCK': 'Make a block on the command line',
  '-PURGE': 'Purge on the command line', '-ARRAY': 'Rectangular or polar copies on the command line', XBIND: 'Bind layers or blocks of an external reference', '-XBIND': 'Bind dependent names on the command line',
  TEXTALIGN: 'Line up text objects', ARRAYPATH: 'Copies along a path (associative array)', ARRAYEDIT: 'Edit an associative array', ARRAYCLASSIC: 'Array dialog (rectangular / polar)',
  BREAKATPOINT: 'Split an object at one point', ADDSELECTED: 'Draw a new object like the selected one', OOPS: 'Bring back the objects erased last', MREDO: 'Redo several steps',
  PAGESETUP: 'Named page setups for layouts', LIMITS: 'Drawing limits (ZOOM All shows them)', DWGPROPS: 'Drawing properties: title, author, keywords, custom', AUDIT: 'Check the drawing and repair it',
  RECOVER: 'Open a damaged drawing and repair it', LAYWALK: 'Step through layers, showing one at a time', LAYDEL: 'Delete a layer and everything on it', LAYCUR: 'Put objects on the current layer',
  COPYTOLAYER: 'Copy objects onto another layer', LAYERP: 'Undo the last layer setting changes', LAYVPI: 'Freeze the layers of other objects in every other viewport', LAYTRANS: 'Translate layer names to a standard',
  CHSPACE: 'Move objects between paper space and model space', VPMAX: 'Enlarge the current layout viewport to the whole screen', VPMIN: 'Back from VPMAX', VPCLIP: 'Clip a layout viewport to a shape',
  QNEW: 'New drawing from the default template', BATTMAN: 'Block attribute manager', ETRANSMIT: 'Pack the drawing with its references into a zip', INPUTSEARCHOPTIONS: 'Command line AutoComplete and AutoCorrect settings',
  REDRAWALL: 'Redraw every view', ACTUSERMESSAGE: 'Put a message in the action being recorded', ACTUSERINPUT: 'Pause the recorded action for input here',
};
export const R15_ALIASES = {
  COL: 'COLOR', COLOUR: 'COLOR', '-COL': '-COLOR', '-COLOUR': '-COLOR', REN: 'RENAME', '-REN': '-RENAME', QC: 'QUICKCALC', '-CH': 'CHANGE', FI: 'FILTER', PA: 'PASTESPEC', SPE: 'SPLINEDIT',
  MLS: 'MLEADERSTYLE', MLA: 'MLEADERALIGN', MLC: 'MLEADERCOLLECT', MLE: 'MLEADEREDIT', DCE: 'DIMCENTER', CM: 'CENTERMARK', CL: 'CENTERLINE', DOV: 'DIMOVERRIDE', DRE: 'DIMREASSOCIATE', DDA: 'DIMDISASSOCIATE',
  TOL: 'TOLERANCE', DJL: 'DIMJOGLINE', '-B': '-BLOCK', '-PU': '-PURGE', '-AR': '-ARRAY', '-BO': '-BOUNDARY', '-H': '-HATCH', '-LA': '-LAYER', '-LT': '-LINETYPE', '-XR': '-XREF', '-W': '-WBLOCK', '-V': '-VIEW',
  '-G': '-GROUP', '-ATT': '-ATTDEF', '-ATE': '-ATTEDIT', ER: 'EXTERNALREFERENCES', REA: 'REGENALL', RA: 'REDRAWALL', ISOLATE: 'ISOLATEOBJECTS', UNISOLATE: 'UNISOLATEOBJECTS', UNHIDE: 'UNISOLATEOBJECTS',
  ARR: 'ACTRECORD', ARS: 'ACTSTOP', ARU: 'ACTUSERINPUT', ARM: 'ACTUSERMESSAGE', XB: 'XBIND', '-XB': '-XBIND', TA: 'TEXTALIGN', LAYERP: 'LAYERP', CHSPACE: 'CHSPACE',
};

export function setApp(a) { A = a; }
export function installR15() {
  for (const k of ['CHAMFER', 'JOIN', 'SPLINE', 'REVCLOUD', 'PLINE']) CMDS[`__${k}0`] = CMDS[k];
  for (const k of ['-COLOR', '-RENAME', 'CAL', 'CHANGE', 'SPLINEDIT', 'MLEADERALIGN', 'MLEADERCOLLECT', 'MLEADEREDIT', 'DIMCENTER', 'CENTERMARK', 'CENTERLINE', 'DIMOVERRIDE',
    'DIMREASSOCIATE', 'DIMDISASSOCIATE', 'DIMJOGLINE', 'TOLERANCE', '-BLOCK', '-PURGE', '-XBIND', 'TEXTALIGN', 'BREAKATPOINT', 'LIMITS', 'SPLINE', 'REVCLOUD', 'MIRROR', 'CHAMFER', 'JOIN', 'MATCHPROP', 'STRETCH', 'PLINE']) CMDS[k] = R15[k];
  CMDS['-ARRAY'] = CMDS.ARRAY;
  Object.assign(P.COMMANDS, R15_DESCS);
}
