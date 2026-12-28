// 2DCAD — parametric constraints and a small solver. Pure module (no DOM, no imports).
// doc.constraints: [{ id, type, refs:[ref], value?, name?, sign?, mode?, at?, pos? }]
//   ref → a point: { id, k:'s'|'e'|'c'|<vertex index> }  or a curve: { id, seg?:<polyline segment> }
//   geometric types: horizontal vertical parallel perpendicular coincident fix equal tangent concentric
//   dimensional types: dlinear (dir 'h'|'v'|'a'), dangular, dradius, ddiameter — value is the driving value.
// The solver moves the parameters of the objects the constraints touch (line ends, centers, radii, arc angles,
// polyline vertices) by damped minimum-norm Gauss-Newton steps, so the drawing changes as little as it can.

const TAU = Math.PI * 2;
const hyp = Math.hypot;
export const GEOMETRIC = ['horizontal', 'vertical', 'parallel', 'perpendicular', 'coincident', 'fix', 'equal', 'tangent', 'concentric'];
export const DIMENSIONAL = ['dlinear', 'daligned', 'dangular', 'dradius', 'ddiameter'];
export const isDim = (k) => k && (k.type || k).startsWith('d') && DIMENSIONAL.includes(k.type || k);
export const SUPPORTED = new Set(['line', 'circle', 'arc', 'polyline']);

// ---------------------------------------------------------------- parameters
export function paramsOf(e) {
  switch (e.type) {
    case 'line': return [e.x1, e.y1, e.x2, e.y2];
    case 'circle': return [e.cx, e.cy, e.r];
    case 'arc': return [e.cx, e.cy, e.r, e.a1, e.a2];
    case 'polyline': return (e.pts || []).flatMap((p) => [p[0], p[1]]);
    default: return [];
  }
}
export function withParams(e, x) {
  switch (e.type) {
    case 'line': return { ...e, x1: x[0], y1: x[1], x2: x[2], y2: x[3] };
    case 'circle': return { ...e, cx: x[0], cy: x[1], r: Math.abs(x[2]) };
    case 'arc': { const n = (a) => { a %= TAU; return a < 0 ? a + TAU : a; }; return { ...e, cx: x[0], cy: x[1], r: Math.abs(x[2]), a1: n(x[3]), a2: n(x[4]) }; }
    case 'polyline': { const pts = []; for (let i = 0; i + 1 < x.length; i += 2) { const b = (e.pts[i / 2] || [])[2]; pts.push(b ? [x[i], x[i + 1], b] : [x[i], x[i + 1]]); } const o = { ...e, pts }; delete o.spline; return o; }
    default: return e;
  }
}

export function pointOf(e, k) {
  if (!e) return null;
  switch (e.type) {
    case 'line': return k === 'e' ? [e.x2, e.y2] : k === 'c' ? [(e.x1 + e.x2) / 2, (e.y1 + e.y2) / 2] : [e.x1, e.y1];
    case 'circle': return [e.cx, e.cy];
    case 'arc':
      if (k === 's') return [e.cx + e.r * Math.cos(e.a1), e.cy + e.r * Math.sin(e.a1)];
      if (k === 'e') return [e.cx + e.r * Math.cos(e.a2), e.cy + e.r * Math.sin(e.a2)];
      return [e.cx, e.cy];
    case 'polyline': { const P = e.pts || []; const i = typeof k === 'number' ? k : k === 'e' ? P.length - 1 : 0; return P[i] ? P[i].slice() : null; }
    default: return null;
  }
}
/** The two ends of a straight piece: a line, or one polyline segment. */
export function segOf(e, seg) {
  if (!e) return null;
  if (e.type === 'line') return [[e.x1, e.y1], [e.x2, e.y2]];
  if (e.type === 'polyline') { const P = e.pts || [], i = seg | 0; const j = (i + 1) % P.length; return P[i] && P[j] ? [P[i], P[j]] : null; }
  return null;
}
const circOf = (e) => (e && (e.type === 'circle' || e.type === 'arc') ? { c: [e.cx, e.cy], r: e.r } : null);
const dirOf = (s) => { const dx = s[1][0] - s[0][0], dy = s[1][1] - s[0][1], L = hyp(dx, dy) || 1e-12; return [dx / L, dy / L, L]; };
const lenOf = (s) => hyp(s[1][0] - s[0][0], s[1][1] - s[0][1]);
const ptRef = (r) => r && r.k !== undefined;

/** Signed distance from point to the infinite line through segment s (left of travel positive). */
function sdist(s, p) { const [ux, uy] = dirOf(s); return (p[0] - s[0][0]) * -uy + (p[1] - s[0][1]) * ux; }
function angleBetween(s1, s2) { const a = dirOf(s1), b = dirOf(s2); return Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]); }
const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** What a dimensional constraint currently measures (in the same sense as its value). */
export function measureOf(k, get) {
  const R = k.refs;
  switch (k.type) {
    case 'dlinear': case 'daligned': {
      let a, b;
      if (R.length === 1) { const s = segOf(get(R[0].id), R[0].seg); if (!s) return NaN; [a, b] = s; }
      else { a = pointOf(get(R[0].id), R[0].k); b = pointOf(get(R[1].id), R[1].k); }
      if (!a || !b) return NaN;
      const dir = k.type === 'daligned' ? 'a' : k.dir || 'a';
      return dir === 'h' ? Math.abs(b[0] - a[0]) : dir === 'v' ? Math.abs(b[1] - a[1]) : hyp(b[0] - a[0], b[1] - a[1]);
    }
    case 'dradius': { const c = circOf(get(R[0].id)); return c ? c.r : NaN; }
    case 'ddiameter': { const c = circOf(get(R[0].id)); return c ? 2 * c.r : NaN; }
    case 'dangular': {
      const s1 = segOf(get(R[0].id), R[0].seg), s2 = segOf(get(R[1].id), R[1].seg);
      if (!s1 || !s2) return NaN;
      return Math.abs(wrapPi(angleBetween(s1, s2) * (k.sign || 1) - (k.flip || 0)));
    }
    default: return NaN;
  }
}

/** Residuals of one constraint given an entity lookup. */
export function residuals(k, get) {
  const R = k.refs || [];
  const e0 = R[0] && get(R[0].id), e1 = R[1] && get(R[1].id);
  const seg0 = () => (R.length >= 2 && ptRef(R[0]) && ptRef(R[1]) ? [pointOf(e0, R[0].k), pointOf(e1, R[1].k)] : segOf(e0, R[0].seg));
  switch (k.type) {
    case 'horizontal': { const s = seg0(); return s && s[0] && s[1] ? [s[1][1] - s[0][1]] : []; }
    case 'vertical': { const s = seg0(); return s && s[0] && s[1] ? [s[1][0] - s[0][0]] : []; }
    case 'parallel': case 'perpendicular': {
      const s1 = segOf(e0, R[0].seg), s2 = segOf(e1, R[1].seg); if (!s1 || !s2) return [];
      const a = dirOf(s1), b = dirOf(s2), sc = Math.max(1, Math.min(a[2], b[2]));
      return [k.type === 'parallel' ? (a[0] * b[1] - a[1] * b[0]) * sc : (a[0] * b[0] + a[1] * b[1]) * sc];
    }
    case 'coincident': { const p = pointOf(e0, R[0].k), q = pointOf(e1, R[1].k); return p && q ? [q[0] - p[0], q[1] - p[1]] : []; }
    case 'concentric': { const a = circOf(e0), b = circOf(e1); return a && b ? [b.c[0] - a.c[0], b.c[1] - a.c[1]] : []; }
    case 'equal': {
      const a = circOf(e0), b = circOf(e1);
      if (a && b) return [b.r - a.r];
      const s1 = segOf(e0, R[0].seg), s2 = segOf(e1, R[1].seg); return s1 && s2 ? [lenOf(s2) - lenOf(s1)] : [];
    }
    case 'tangent': {
      const a = circOf(e0), b = circOf(e1);
      if (a && b) { const d = hyp(b.c[0] - a.c[0], b.c[1] - a.c[1]); return [k.mode === 'in' ? d - Math.abs(a.r - b.r) : d - (a.r + b.r)]; }
      const s = segOf(a ? e1 : e0, (a ? R[1] : R[0]).seg), c = a || b; if (!s || !c) return [];
      return [(k.sign || 1) * sdist(s, c.c) - c.r];
    }
    case 'fix': {
      const at = k.at || [];
      if (ptRef(R[0])) { const p = pointOf(e0, R[0].k); return p ? [p[0] - at[0], p[1] - at[1]] : []; }
      const x = e0 ? paramsOf(e0) : []; return x.map((v, i) => v - (at[i] ?? v));
    }
    case 'dlinear': case 'daligned': {
      let a, b;
      if (R.length === 1) { const s = segOf(e0, R[0].seg); if (!s) return []; [a, b] = s; }
      else { a = pointOf(e0, R[0].k); b = pointOf(e1, R[1].k); }
      if (!a || !b) return [];
      const dir = k.type === 'daligned' ? 'a' : k.dir || 'a', sg = k.sign || 1;
      if (dir === 'h') return [sg * (b[0] - a[0]) - k.value];
      if (dir === 'v') return [sg * (b[1] - a[1]) - k.value];
      return [hyp(b[0] - a[0], b[1] - a[1]) - k.value];
    }
    case 'dradius': { const c = circOf(e0); return c ? [c.r - k.value] : []; }
    case 'ddiameter': { const c = circOf(e0); return c ? [2 * c.r - k.value] : []; }
    case 'dangular': {
      const s1 = segOf(e0, R[0].seg), s2 = segOf(e1, R[1].seg); if (!s1 || !s2) return [];
      const sc = Math.max(1, Math.min(lenOf(s1), lenOf(s2)));
      return [wrapPi(angleBetween(s1, s2) * (k.sign || 1) - (k.flip || 0) - k.value) * sc];
    }
    default: return [];
  }
}

// ---------------------------------------------------------------- solver
function solveDense(A, b) {
  const n = A.length, M = A.map((r, i) => [...r, b[i]]);
  for (let k = 0; k < n; k++) {
    let p = k; for (let i = k + 1; i < n; i++) if (Math.abs(M[i][k]) > Math.abs(M[p][k])) p = i;
    [M[k], M[p]] = [M[p], M[k]];
    const d = M[k][k]; if (Math.abs(d) < 1e-18) continue;
    for (let i = k + 1; i < n; i++) { const f = M[i][k] / d; if (f) for (let j = k; j <= n; j++) M[i][j] -= f * M[k][j]; }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) { let s = M[i][n]; for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j]; x[i] = Math.abs(M[i][i]) > 1e-18 ? s / M[i][i] : 0; }
  return x;
}

/**
 * Solve the constraints over the objects they reference.
 * ents: Map id → entity. opts.prefer: ids whose geometry should move least (the object just edited).
 * Returns { ents: Map of changed entities, ok, err }.
 */
export function solve(ents, constraints, opts = {}) {
  const list = (constraints || []).filter((k) => (k.refs || []).every((r) => ents.has(r.id) && SUPPORTED.has(ents.get(r.id).type)));
  const ids = [...new Set(list.flatMap((k) => k.refs.map((r) => r.id)))];
  if (!list.length) return { ents: new Map(), ok: true, err: 0 };
  const slots = [], x = [];
  for (const id of ids) { const p = paramsOf(ents.get(id)); slots.push({ id, at: x.length, n: p.length }); x.push(...p); }
  let scale = 1; for (const v of x) scale = Math.max(scale, Math.abs(v));
  const prefer = opts.prefer || new Set();
  const w = []; for (const s of slots) for (let i = 0; i < s.n; i++) w.push(prefer.has(s.id) ? 1e-3 : 1);
  const build = (xv) => { const m = new Map(); for (const s of slots) m.set(s.id, withParams(ents.get(s.id), xv.slice(s.at, s.at + s.n))); return m; };
  const resid = (xv) => { const m = build(xv), get = (id) => m.get(id); const r = []; for (const k of list) r.push(...residuals(k, get)); return r; };
  const norm = (r) => Math.sqrt(r.reduce((t, v) => t + v * v, 0));
  const tol = 1e-9 * scale;
  let r = resid(x), err = norm(r);
  for (let it = 0; it < 200 && err > tol; it++) {
    const m = r.length, n = x.length, J = Array.from({ length: m }, () => new Array(n).fill(0));
    for (let j = 0; j < n; j++) {
      const h = 1e-7 * Math.max(1, Math.abs(x[j]));
      const xp = x.slice(); xp[j] += h;
      const rp = resid(xp);
      for (let i = 0; i < m; i++) J[i][j] = (rp[i] - r[i]) / h;
    }
    // weighted minimum-norm step: dx = -W Jᵀ (J W Jᵀ + μI)⁻¹ r
    const A = Array.from({ length: m }, () => new Array(m).fill(0));
    for (let a = 0; a < m; a++) for (let b = a; b < m; b++) { let s = 0; for (let j = 0; j < n; j++) s += J[a][j] * w[j] * J[b][j]; A[a][b] = A[b][a] = s; }
    let tr = 0; for (let a = 0; a < m; a++) tr += A[a][a];
    const mu = 1e-12 * (tr / Math.max(1, m)) + 1e-15;
    for (let a = 0; a < m; a++) A[a][a] += mu;
    const y = solveDense(A, r);
    const dx = new Array(n).fill(0);
    for (let j = 0; j < n; j++) { let s = 0; for (let a = 0; a < m; a++) s += J[a][j] * y[a]; dx[j] = -w[j] * s; }
    let step = 1, ok = false;
    for (let ls = 0; ls < 12; ls++) {
      const xn = x.map((v, j) => v + step * dx[j]);
      const rn = resid(xn), en = norm(rn);
      if (en < err) { for (let j = 0; j < n; j++) x[j] = xn[j]; r = rn; err = en; ok = true; break; }
      step /= 2;
    }
    if (!ok) break;
  }
  const out = new Map();
  const solved = build(x);
  for (const s of slots) {
    const before = paramsOf(ents.get(s.id)), after = paramsOf(solved.get(s.id));
    if (before.some((v, i) => Math.abs(v - after[i]) > 1e-12 * scale)) out.set(s.id, solved.get(s.id));
  }
  return { ents: out, ok: err <= Math.max(tol, 1e-7 * scale), err };
}

// ---------------------------------------------------------------- helpers for commands
let seq = 0;
export const newCid = () => `k${(++seq).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Next free name for a dimensional constraint: d1, d2 … (rad1, dia1, ang1 for the others). */
export function nextName(cons, type) {
  const pre = type === 'dradius' ? 'rad' : type === 'ddiameter' ? 'dia' : type === 'dangular' ? 'ang' : 'd';
  const used = new Set((cons || []).map((k) => k.name));
  for (let i = 1; ; i++) if (!used.has(pre + i)) return pre + i;
}

/** Point reference nearest p among the objects (line ends, arc ends and centers, circle centers, polyline vertices). */
export function nearestPointRef(ents, p, tol) {
  let best = null, bd = tol;
  for (const e of ents) {
    if (!SUPPORTED.has(e.type)) continue;
    const keys = e.type === 'line' ? ['s', 'e'] : e.type === 'circle' ? ['c'] : e.type === 'arc' ? ['s', 'e', 'c'] : (e.pts || []).map((_, i) => i);
    for (const k of keys) { const q = pointOf(e, k); if (!q) continue; const d = hyp(q[0] - p[0], q[1] - p[1]); if (d <= bd) { bd = d; best = { id: e.id, k }; } }
  }
  return best;
}
/** Curve reference for a picked object at point p (polyline: nearest segment). */
export function curveRef(e, p) {
  if (e.type !== 'polyline') return { id: e.id };
  const P = e.pts || [], n = e.closed ? P.length : P.length - 1;
  let best = 0, bd = Infinity;
  for (let i = 0; i < n; i++) {
    const a = P[i], b = P[(i + 1) % P.length], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
    const d = hyp(a[0] + dx * t - p[0], a[1] + dy * t - p[1]);
    if (d < bd) { bd = d; best = i; }
  }
  return { id: e.id, seg: best };
}

/** Constraints that reference any of the ids. */
export const touching = (cons, ids) => (cons || []).filter((k) => (k.refs || []).some((r) => ids.has(r.id)));

/** AUTOCONSTRAIN: horizontal / vertical lines and coincident ends within the tolerances. */
export function autoConstraints(ents, cons, { dist = 0.05, angle = (1 * Math.PI) / 180 } = {}) {
  const out = [];
  const have = (type, refs) => (cons || []).concat(out).some((k) => k.type === type && JSON.stringify(k.refs) === JSON.stringify(refs));
  const lines = ents.filter((e) => e.type === 'line' || e.type === 'polyline');
  for (const e of lines) {
    const n = e.type === 'line' ? 1 : (e.closed ? e.pts.length : e.pts.length - 1);
    for (let i = 0; i < n; i++) {
      const s = segOf(e, i); if (!s) continue;
      const a = Math.atan2(s[1][1] - s[0][1], s[1][0] - s[0][0]);
      const ref = e.type === 'line' ? { id: e.id } : { id: e.id, seg: i };
      const offH = Math.abs(wrapPi(a * 2)) / 2, offV = Math.abs(wrapPi(a * 2 - Math.PI)) / 2;
      if (offH <= angle && !have('horizontal', [ref])) out.push({ id: newCid(), type: 'horizontal', refs: [ref] });
      else if (offV <= angle && !have('vertical', [ref])) out.push({ id: newCid(), type: 'vertical', refs: [ref] });
    }
  }
  // coincident ends
  const pts = [];
  for (const e of ents) {
    if (e.type === 'line') pts.push({ id: e.id, k: 's' }, { id: e.id, k: 'e' });
    else if (e.type === 'arc') pts.push({ id: e.id, k: 's' }, { id: e.id, k: 'e' });
    else if (e.type === 'polyline' && !e.closed && e.pts.length) pts.push({ id: e.id, k: 0 }, { id: e.id, k: e.pts.length - 1 });
  }
  const get = (id) => ents.find((x) => x.id === id);
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
    if (pts[i].id === pts[j].id) continue;
    const p = pointOf(get(pts[i].id), pts[i].k), q = pointOf(get(pts[j].id), pts[j].k);
    if (p && q && hyp(p[0] - q[0], p[1] - q[1]) <= dist && !have('coincident', [pts[i], pts[j]]) && !have('coincident', [pts[j], pts[i]])) out.push({ id: newCid(), type: 'coincident', refs: [pts[i], pts[j]] });
  }
  return out;
}

/** Where a constraint's glyph sits on each object it refers to: [{ id, at:[x,y] }]. */
export function glyphAnchors(k, get) {
  const out = [];
  for (const r of k.refs || []) {
    const e = get(r.id); if (!e) continue;
    if (r.k !== undefined) { const p = pointOf(e, r.k); if (p) out.push({ id: r.id, at: p, point: true }); continue; }
    const s = segOf(e, r.seg);
    if (s) out.push({ id: r.id, at: [(s[0][0] + s[1][0]) / 2, (s[0][1] + s[1][1]) / 2], dir: Math.atan2(s[1][1] - s[0][1], s[1][0] - s[0][0]) });
    else if (e.type === 'circle' || e.type === 'arc') {
      const a = e.type === 'arc' ? e.a1 + (((e.a2 - e.a1) % TAU + TAU) % TAU || TAU) / 2 : Math.PI / 4;
      out.push({ id: r.id, at: [e.cx + e.r * Math.cos(a), e.cy + e.r * Math.sin(a)], dir: a + Math.PI / 2 });
    }
  }
  return out;
}

export const GLYPH_LABEL = { horizontal: 'Horizontal', vertical: 'Vertical', parallel: 'Parallel', perpendicular: 'Perpendicular', coincident: 'Coincident', fix: 'Fix', equal: 'Equal', tangent: 'Tangent', concentric: 'Concentric' };
