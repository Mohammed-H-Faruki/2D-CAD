// 2DCAD — round 18 pure helpers: matrix inverse, associative array grips, parameter expressions.
import * as G from './geom.js';

const TAU = Math.PI * 2;
/** Point through a 2D affine matrix [a, b, c, d, e, f] (x' = a x + c y + e, y' = b x + d y + f). */
export const applyM = (M, p) => [M[0] * p[0] + M[2] * p[1] + M[4], M[1] * p[0] + M[3] * p[1] + M[5]];
export function matInv(M) {
  const det = M[0] * M[3] - M[1] * M[2]; if (!(Math.abs(det) > 1e-15)) return null;
  const a = M[3] / det, b = -M[1] / det, c = -M[2] / det, d = M[0] / det;
  return [a, b, c, d, -(a * M[4] + c * M[5]), -(b * M[4] + d * M[5])];
}
/** Insert matrix: insertion point, rotation and scale about the block base. */
export function insertM(e, def) {
  const base = (def && def.base) || [0, 0];
  return G.matMul(G.matTranslate(e.x || 0, e.y || 0), G.matMul(G.matRotate(e.rot || 0), G.matMul(G.matScaleXY(e.sx ?? 1, e.sy ?? 1), G.matTranslate(-base[0], -base[1]))));
}
function srcCentre(src, doc) {
  let b = null;
  for (const e of src || []) { let q; try { q = G.bbox(e, doc); } catch { q = null; } if (q && isFinite(q[0])) b = b ? [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[2]), Math.max(b[3], q[3])] : q.slice(); }
  return b ? [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] : [0, 0];
}
/** Polar step between items. */
export const polarStep = (P) => { const full = Math.abs(Math.abs(P.fill) - TAU) < 1e-9; return P.between != null ? P.between : full ? P.fill / P.n : P.fill / Math.max(1, P.n - 1); };
const rotAbout = (p, c, a) => { const x = p[0] - c[0], y = p[1] - c[1], cs = Math.cos(a), sn = Math.sin(a); return [c[0] + x * cs - y * sn, c[1] + x * sn + y * cs]; };

/** Grips of an associative array (block definition with .array) in block coordinates: [{ pt, sub }]. */
export function arrayGripsLocal(def, doc) {
  const A = def && def.array; if (!A) return [];
  const P = A, out = [];
  if (P.kind === 'rect') {
    const b0 = P.ref || srcCentre(P.src, doc), ca = Math.cos(P.ang || 0), sa = Math.sin(P.ang || 0);
    const at = (x, y) => [b0[0] + x * ca - y * sa, b0[1] + x * sa + y * ca];
    out.push({ pt: b0, sub: 'move' });
    if (P.cols > 1) out.push({ pt: at(P.dx, 0), sub: 'dx' });
    out.push({ pt: at(P.dx * Math.max(1, P.cols - 1), 0), sub: 'cols' });
    if (P.rows > 1) out.push({ pt: at(0, P.dy), sub: 'dy' });
    out.push({ pt: at(0, P.dy * Math.max(1, P.rows - 1)), sub: 'rows' });
    out.push({ pt: at(P.dx * Math.max(1, P.cols - 1), P.dy * Math.max(1, P.rows - 1)), sub: 'both' });
  } else if (P.kind === 'polar') {
    const c = [P.cx, P.cy], rc = P.ref || srcCentre(P.src, doc), st = polarStep(P);
    out.push({ pt: c, sub: 'pcen' }, { pt: rc, sub: 'radius' }, { pt: rotAbout(rc, c, st), sub: 'between' });
    if (P.n > 2) out.push({ pt: rotAbout(rc, c, st * (P.n - 1)), sub: 'fill' });
  } else if (P.kind === 'path') {
    out.push({ pt: P.ref || srcCentre(P.src, doc), sub: 'move' });
  }
  return out;
}
/** World grips of an array insert (kind 'arr'). */
export function arrayGrips(e, def, doc) {
  const M = insertM(e, def);
  return arrayGripsLocal(def, doc).map((g, i) => ({ pt: applyM(M, g.pt), kind: 'arr', i, sub: g.sub }));
}
/** New array parameters after the grip `sub` is dragged to block-coordinate point q. null = no change. */
export function arrayGripEdit(P0, sub, q, doc) {
  const P = { ...P0 };
  if (P.kind === 'rect') {
    const b0 = P.ref || srcCentre(P.src, doc), ca = Math.cos(P.ang || 0), sa = Math.sin(P.ang || 0);
    const u = (q[0] - b0[0]) * ca + (q[1] - b0[1]) * sa, v = -(q[0] - b0[0]) * sa + (q[1] - b0[1]) * ca;
    if (sub === 'dx') { if (Math.abs(u) < 1e-9) return null; P.dx = u; }
    else if (sub === 'dy') { if (Math.abs(v) < 1e-9) return null; P.dy = v; }
    else if (sub === 'cols') P.cols = Math.max(1, Math.round(u / (P.dx || 1)) + 1);
    else if (sub === 'rows') P.rows = Math.max(1, Math.round(v / (P.dy || 1)) + 1);
    else if (sub === 'both') { P.cols = Math.max(1, Math.round(u / (P.dx || 1)) + 1); P.rows = Math.max(1, Math.round(v / (P.dy || 1)) + 1); }
    else return null;
    return P;
  }
  if (P.kind === 'polar') {
    const c = [P.cx, P.cy], rc = P.ref || srcCentre(P.src, doc), a0 = Math.atan2(rc[1] - c[1], rc[0] - c[0]);
    let a = Math.atan2(q[1] - c[1], q[0] - c[0]) - a0; a = ((a % TAU) + TAU) % TAU; if (a < 1e-9) return null;
    if (sub === 'between') { P.between = a; P.fill = Math.min(TAU, a * P.n); if (Math.abs(P.fill - TAU) < 1e-9) delete P.between; }
    else if (sub === 'fill') { P.fill = a; delete P.between; }
    else if (sub === 'radius') { const R = Math.hypot(q[0] - c[0], q[1] - c[1]); if (!(R > 1e-9)) return null; const R0 = Math.hypot(rc[0] - c[0], rc[1] - c[1]) || 1; P.ref = [c[0] + (rc[0] - c[0]) * R / R0, c[1] + (rc[1] - c[1]) * R / R0]; P.src = (P.src || []).map((e) => ({ ...G.transform(e, G.matTranslate(P.ref[0] - rc[0], P.ref[1] - rc[1])), id: e.id })); }
    else return null;
    return P;
  }
  return null;
}
export const ARRAY_GRIP_LABEL = { move: 'MOVE', dx: 'Column spacing', dy: 'Row spacing', cols: 'Column count', rows: 'Row count', both: 'Column and row count', pcen: 'MOVE', radius: 'Radius', between: 'Angle between items', fill: 'Fill angle' };

// ---------------------------------------------------------------- parameter expressions (Parameters Manager, array Expression)
const FN = { sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, sqrt: Math.sqrt, abs: Math.abs, round: Math.round, trunc: Math.trunc, floor: Math.floor, ceil: Math.ceil, ln: Math.log, log: Math.log10, exp: Math.exp, d2r: (x) => (x * Math.PI) / 180, r2d: (x) => (x * 180) / Math.PI, min: Math.min, max: Math.max };
/** Evaluate an arithmetic expression with + - * / ^ ( ), numbers, pi, functions and named values (vars, case-blind). Throws on bad input. */
export function evalExpr(src, vars = {}) {
  const s = String(src ?? ''), V = {}; for (const [k, v] of Object.entries(vars)) V[k.toLowerCase()] = v;
  let i = 0;
  const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const peek = () => { ws(); return s[i]; };
  const expect = (ch) => { if (peek() !== ch) throw new Error(`"${ch}" expected`); i++; };
  function prim() {
    const ch = peek();
    if (ch === '(') { i++; const v = add(); expect(')'); return v; }
    if (ch === '-') { i++; return -pow(); }
    if (ch === '+') { i++; return pow(); }
    const m = /^(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?)/i.exec(s.slice(i)); if (m) { i += m[0].length; return parseFloat(m[0]); }
    const w = /^[A-Za-z_][\w.]*/.exec(s.slice(i));
    if (w) {
      i += w[0].length; const n = w[0].toLowerCase();
      if (peek() === '(' && FN[n]) { i++; const args = [add()]; while (peek() === ',') { i++; args.push(add()); } expect(')'); return FN[n](...args); }
      if (n === 'pi') return Math.PI;
      if (n in V) { const v = V[n]; if (typeof v !== 'number' || !isFinite(v)) throw new Error(`"${w[0]}" has no value`); return v; }
      throw new Error(`Unknown name "${w[0]}"`);
    }
    throw new Error('Incomplete expression');
  }
  function pow() { const b = prim(); if (peek() === '^') { i++; return b ** pow(); } return b; }
  function mul() { let v = pow(); for (;;) { const ch = peek(); if (ch === '*') { i++; v *= pow(); } else if (ch === '/') { i++; const d = pow(); if (d === 0) throw new Error('Division by zero'); v /= d; } else return v; } }
  function add() { let v = mul(); for (;;) { const ch = peek(); if (ch === '+') { i++; v += mul(); } else if (ch === '-') { i++; v -= mul(); } else return v; } }
  const v = add(); ws(); if (i < s.length) throw new Error(`Unexpected "${s[i]}"`);
  if (!isFinite(v)) throw new Error('The result is not a number');
  return v;
}
/** Names an expression uses (to order evaluation). */
export const exprNames = (src) => [...String(src ?? '').matchAll(/[A-Za-z_][\w.]*/g)].map((m) => m[0].toLowerCase()).filter((n) => n !== 'pi' && !FN[n]);
/** Evaluate a parameter table [{ name, expr }] in dependency order → { values: {lower name: number}, errors: {name: text} }. */
export function solveParams(rows) {
  const by = new Map(rows.map((r) => [String(r.name).toLowerCase(), r])), values = {}, errors = {}, busy = new Set();
  const val = (n) => {
    if (n in values) return values[n]; const r = by.get(n); if (!r) return undefined;
    if (busy.has(n)) { errors[r.name] = 'Circular reference'; return undefined; }
    busy.add(n);
    for (const d of exprNames(r.expr)) if (by.has(d)) val(d);
    try { values[n] = evalExpr(r.expr, values); } catch (e) { errors[r.name] = e.message; }
    busy.delete(n); return values[n];
  };
  for (const n of by.keys()) val(n);
  return { values, errors };
}
