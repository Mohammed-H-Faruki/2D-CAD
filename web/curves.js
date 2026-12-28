// 2DCAD — curve helpers: splines through fit points, points along objects, lengthen, overkill,
// revision clouds and donuts. Pure module (no DOM).
import * as BU from './bulge.js';
const TAU = Math.PI * 2;
const hyp = Math.hypot;
const normA = (a) => { a %= TAU; if (a < 0) a += TAU; return a; };
const sweepOf = (a1, a2) => { const s = normA(a2 - a1); return s < 1e-12 ? TAU : s; };

// ---------------------------------------------------------------- B-spline interpolation
function findSpan(n, p, u, U) {
  if (u >= U[n + 1]) return n;
  let lo = p, hi = n + 1, mid = (lo + hi) >> 1;
  while (u < U[mid] || u >= U[mid + 1]) { if (u < U[mid]) hi = mid; else lo = mid; mid = (lo + hi) >> 1; }
  return mid;
}
function basisFuns(i, u, p, U) {
  const N = [1], left = [], right = [];
  for (let j = 1; j <= p; j++) {
    left[j] = u - U[i + 1 - j]; right[j] = U[i + j] - u;
    let saved = 0;
    for (let r = 0; r < j; r++) {
      const den = right[r + 1] + left[j - r];
      const tmp = den !== 0 ? N[r] / den : 0;
      N[r] = saved + right[r + 1] * tmp;
      saved = left[j - r] * tmp;
    }
    N[j] = saved;
  }
  return N;
}
/** Point of a B-spline (degree p, control points P, knots U) at parameter u. */
export function bsplinePoint(p, P, U, u) {
  const n = P.length - 1, span = findSpan(n, p, u, U), N = basisFuns(span, u, p, U);
  let x = 0, y = 0;
  for (let j = 0; j <= p; j++) { const q = P[span - p + j]; x += N[j] * q[0]; y += N[j] * q[1]; }
  return [x, y];
}
function solve(A, B) { // dense Gaussian elimination with partial pivoting, B is n x 2
  const n = A.length;
  const M = A.map((r, i) => [...r, B[i][0], B[i][1]]);
  for (let k = 0; k < n; k++) {
    let piv = k; for (let i = k + 1; i < n; i++) if (Math.abs(M[i][k]) > Math.abs(M[piv][k])) piv = i;
    [M[k], M[piv]] = [M[piv], M[k]];
    const d = M[k][k]; if (Math.abs(d) < 1e-14) return null;
    for (let i = k + 1; i < n; i++) { const f = M[i][k] / d; if (!f) continue; for (let j = k; j < n + 2; j++) M[i][j] -= f * M[k][j]; }
  }
  const X = Array.from({ length: n }, () => [0, 0]);
  for (let i = n - 1; i >= 0; i--) for (const c of [0, 1]) {
    let s = M[i][n + c]; for (let j = i + 1; j < n; j++) s -= M[i][j] * X[j][c];
    X[i][c] = s / M[i][i];
  }
  return X;
}
/** Global interpolation through fit points (chord-length parameters, averaged knots). */
export function interpolate(fit, degree = 3, mode) {
  const Q = dedupe(fit);
  const n = Q.length - 1;
  if (n < 1) return null;
  const p = Math.min(degree, n);
  const ub = fitParams(Q, mode);
  const U = []; for (let i = 0; i <= p; i++) U.push(0);
  for (let j = 1; j <= n - p; j++) { let s = 0; for (let i = j; i <= j + p - 1; i++) s += ub[i]; U.push(s / p); }
  for (let i = 0; i <= p; i++) U.push(1);
  const A = Array.from({ length: n + 1 }, () => new Array(n + 1).fill(0));
  for (let k = 0; k <= n; k++) {
    const span = findSpan(n, p, ub[k], U), N = basisFuns(span, ub[k], p, U);
    for (let j = 0; j <= p; j++) A[k][span - p + j] = N[j];
  }
  const P = solve(A, Q);
  if (!P) return null;
  return { deg: p, ctrl: P, knots: U, params: ub };
}
function dedupe(pts) {
  const out = [];
  for (const q of pts) if (!out.length || hyp(q[0] - out[out.length - 1][0], q[1] - out[out.length - 1][1]) > 1e-9) out.push([q[0], q[1]]);
  return out;
}
/** Closed smooth curve through the points (centripetal Catmull-Rom). */
export function catmullRom(pts, closed, seg = 12) {
  const P = dedupe(pts);
  if (closed && P.length > 2 && hyp(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < 1e-9) P.pop();
  const n = P.length; if (n < 2) return P;
  const get = (i) => (closed ? P[(i + n) % n] : P[Math.max(0, Math.min(n - 1, i))]);
  const out = [];
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2);
    const tj = (a, b, t) => t + Math.sqrt(hyp(b[0] - a[0], b[1] - a[1])) + 1e-12;
    const t0 = 0, t1 = tj(p0, p1, t0), t2 = tj(p1, p2, t1), t3 = tj(p2, p3, t2);
    for (let k = 0; k < seg; k++) {
      const t = t1 + ((t2 - t1) * k) / seg;
      const L = (a, b, ta, tb) => [(a[0] * (tb - t) + b[0] * (t - ta)) / (tb - ta), (a[1] * (tb - t) + b[1] * (t - ta)) / (tb - ta)];
      const A1 = L(p0, p1, t0, t1), A2 = L(p1, p2, t1, t2), A3 = L(p2, p3, t2, t3);
      const B1 = L(A1, A2, t0, t2), B2 = L(A2, A3, t1, t3);
      out.push(L(B1, B2, t1, t2));
    }
  }
  if (!closed) out.push(P[n - 1].slice());
  return out;
}

/** Spline through fit points → polyline entity fields { pts, closed, spline:{fit, ctrl?, knots?, deg, closed} }. */
export function splineFromFit(fit, closed = false, o = {}) {
  const F = dedupe(fit);
  if (F.length < 2) return null;
  const extra = {};
  if (o.knots && o.knots !== 'Chord') extra.kp = o.knots;
  if (o.tol > 0) extra.tol = o.tol;
  if (o.t0) extra.t0 = o.t0.slice(); if (o.t1) extra.t1 = o.t1.slice();
  const Q = o.tol > 0 ? relax(F, o.tol, closed) : F;
  if (closed && F.length >= 3) {
    const pts = catmullRom(Q, true, 12);
    return { pts, closed: true, spline: { fit: F, deg: 3, closed: true, np: pts.length, ...extra } };
  }
  const s = (o.t0 || o.t1) ? interpolateTan(Q, o.t0, o.t1, o.knots) : interpolate(Q, 3, o.knots);
  if (!s) { const pts = catmullRom(Q, false, 12); return { pts, closed: false, spline: { fit: F, deg: 3, np: pts.length, ...extra } }; }
  const N = Math.max(16, (F.length - 1) * 12);
  const pts = [];
  for (let k = 0; k <= N; k++) pts.push(bsplinePoint(s.deg, s.ctrl, s.knots, k / N));
  pts[0] = Q[0].slice(); pts[N] = Q[Q.length - 1].slice();
  return { pts, closed: false, spline: { fit: F, ctrl: s.ctrl, knots: s.knots, deg: s.deg, np: pts.length, ...extra } };
}
/** Fit-point parameters: chord length (default), square root of chord length, or uniform. */
function fitParams(Q, mode) {
  const n = Q.length - 1, d = []; let tot = 0;
  for (let k = 1; k <= n; k++) { let s = hyp(Q[k][0] - Q[k - 1][0], Q[k][1] - Q[k - 1][1]); if (mode === 'Sqrt') s = Math.sqrt(s); else if (mode === 'Uniform') s = 1; d.push(s); tot += s; }
  const ub = [0]; for (let k = 1; k < n; k++) ub.push(ub[k - 1] + d[k - 1] / tot); ub.push(1);
  return ub;
}
/** Smooth the fit points, each kept within tol of where it was (fit tolerance). */
function relax(F, tol, closed) {
  let Q = F.map((q) => q.slice());
  for (let it = 0; it < 8; it++) {
    Q = Q.map((q, i) => {
      if (!closed && (i === 0 || i === Q.length - 1)) return F[i].slice();
      const a = Q[(i - 1 + Q.length) % Q.length], b = Q[(i + 1) % Q.length];
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], v = [m[0] - F[i][0], m[1] - F[i][1]], L = hyp(v[0], v[1]);
      return L <= tol ? m : [F[i][0] + (v[0] * tol) / L, F[i][1] + (v[1] * tol) / L];
    });
  }
  return Q;
}
/** Cubic interpolation with given start / end tangent directions (two more control points). */
export function interpolateTan(fit, t0, t1, mode) {
  const Q = dedupe(fit), n = Q.length - 1; if (n < 1) return null;
  const p = 3, ub = fitParams(Q, mode);
  let chord = 0; for (let k = 1; k <= n; k++) chord += hyp(Q[k][0] - Q[k - 1][0], Q[k][1] - Q[k - 1][1]);
  const dir = (t, i, j) => { const v = t || [Q[j][0] - Q[i][0], Q[j][1] - Q[i][1]], L = hyp(v[0], v[1]) || 1; return [(v[0] / L) * chord, (v[1] / L) * chord]; };
  const D0 = dir(t0, 0, 1), D1 = dir(t1, n - 1, n);
  const U = [0, 0, 0, 0, ...ub.slice(1, n), 1, 1, 1, 1], m = n + 2; // control points 0..m
  const A = Array.from({ length: m + 1 }, () => new Array(m + 1).fill(0)), B = [];
  let row = 0;
  for (let k = 0; k <= n; k++) {
    const span = findSpan(m, p, ub[k], U), N = basisFuns(span, ub[k], p, U);
    for (let j = 0; j <= p; j++) A[row][span - p + j] = N[j];
    B.push(Q[k].slice()); row++;
    if (k === 0) { const f = U[p + 1] / p; A[row][0] = -1; A[row][1] = 1; B.push([D0[0] * f, D0[1] * f]); row++; }
  }
  const f1 = (1 - U[m]) / p; A[row][m - 1] = -1; A[row][m] = 1; B.push([D1[0] * f1, D1[1] * f1]);
  const P = solve(A, B);
  return P ? { deg: p, ctrl: P, knots: U, params: ub } : null;
}
/** Spline by control vertices (clamped, uniform knots, degree up to 3). */
export function splineFromCV(ctrl, closed = false) {
  const P = dedupe(ctrl);
  if (closed && P.length > 2) P.push(P[0].slice());
  const n = P.length - 1; if (n < 1) return null;
  const p = Math.min(3, n);
  const U = []; for (let i = 0; i <= p; i++) U.push(0);
  for (let j = 1; j <= n - p; j++) U.push(j / (n - p + 1));
  for (let i = 0; i <= p; i++) U.push(1);
  const N = Math.max(16, n * 12), pts = [];
  for (let k = 0; k <= N; k++) pts.push(bsplinePoint(p, P, U, k / N));
  pts[0] = P[0].slice(); pts[N] = P[n].slice();
  if (closed) pts.pop();
  return { pts, closed: !!closed, spline: { cv: true, ctrl: P, knots: U, deg: p, np: pts.length, ...(closed ? { closed: true } : {}) } };
}
/** Re-make a spline after its fit points or control vertices moved. */
export function rebuildSpline(spl, pts) { return spl.cv ? splineFromCV(pts, !!spl.closed && false) : splineFromFit(pts, !!spl.closed, { knots: spl.kp, tol: spl.tol, t0: spl.t0, t1: spl.t1 }); }

/** The stored spline data still describes the polyline (not trimmed or offset since). */
export function splineValid(e) {
  const s = e && e.spline;
  if (!s || !Array.isArray(s.cv ? s.ctrl : s.fit) || !Array.isArray(e.pts) || e.pts.length !== s.np) return false;
  if (s.closed) return !!e.closed;
  const ref = s.cv ? s.ctrl : s.fit;
  const a = e.pts[0], b = e.pts[e.pts.length - 1], f0 = ref[0], f1 = ref[ref.length - 1];
  const tol = 1e-6 * Math.max(1, Math.abs(f0[0]), Math.abs(f0[1]));
  return hyp(a[0] - f0[0], a[1] - f0[1]) < tol && hyp(b[0] - f1[0], b[1] - f1[1]) < tol;
}

// ---------------------------------------------------------------- measuring along objects
/** Pieces of a curve: [{k:'s', a, b, L} | {k:'a', c, r, a0, sw (signed), L}] and total length. */
export function pathOf(e) {
  const parts = [];
  const S = (a, b) => { const L = hyp(b[0] - a[0], b[1] - a[1]); if (L > 0) parts.push({ k: 's', a, b, L }); };
  switch (e.type) {
    case 'line': S([e.x1, e.y1], [e.x2, e.y2]); break;
    case 'polyline': {
      const P = e.pts || [], n = e.closed && P.length > 2 ? P.length : P.length - 1;
      for (let i = 0; i < n; i++) {
        const a = P[i], b = P[(i + 1) % P.length], A = BU.bulgeArc(a, b, BU.bulgeOf(a));
        if (A) parts.push({ k: 'a', c: A.c, r: A.r, a0: Math.atan2(a[1] - A.c[1], a[0] - A.c[0]), sw: A.th, L: Math.abs(A.th) * A.r }); else S(a, b);
      }
      break;
    }
    case 'ellipse': { const F = BU.ellFlat(e, 256), full = BU.ellFull(e); for (let i = 0; i < F.length - (full ? 0 : 1); i++) S(F[i], F[(i + 1) % F.length]); break; }
    case 'circle': parts.push({ k: 'a', c: [e.cx, e.cy], r: e.r, a0: 0, sw: TAU, L: TAU * e.r }); break;
    case 'arc': { const sw = sweepOf(e.a1, e.a2); parts.push({ k: 'a', c: [e.cx, e.cy], r: e.r, a0: e.a1, sw, L: sw * e.r }); break; }
    default: return null;
  }
  return { parts, length: parts.reduce((t, p) => t + p.L, 0), closed: e.type === 'circle' || (e.type === 'polyline' && !!e.closed) || (e.type === 'ellipse' && BU.ellFull(e)) };
}
/** Point and tangent angle at distance s from the start of a path. */
export function atLength(path, s) {
  let acc = 0;
  for (let i = 0; i < path.parts.length; i++) {
    const p = path.parts[i];
    if (s <= acc + p.L + 1e-12 || i === path.parts.length - 1) {
      const t = Math.max(0, Math.min(1, (s - acc) / p.L));
      if (p.k === 's') return { pt: [p.a[0] + (p.b[0] - p.a[0]) * t, p.a[1] + (p.b[1] - p.a[1]) * t], ang: Math.atan2(p.b[1] - p.a[1], p.b[0] - p.a[0]) };
      const a = p.a0 + p.sw * t;
      return { pt: [p.c[0] + p.r * Math.cos(a), p.c[1] + p.r * Math.sin(a)], ang: a + (p.sw >= 0 ? Math.PI / 2 : -Math.PI / 2) };
    }
    acc += p.L;
  }
  return null;
}
/** DIVIDE: n-1 places that cut the object into n equal parts (closed objects: n places). */
export function divideStations(e, n) {
  const path = pathOf(e); if (!path || !(n >= 2) || !(path.length > 0)) return [];
  const out = [], step = path.length / n, count = path.closed && e.type === 'circle' ? n : n - 1;
  for (let k = 1; k <= count; k++) out.push(atLength(path, e.type === 'circle' ? step * (k - 1) : step * k));
  return out.filter(Boolean);
}
/** MEASURE: places every `len` from the start (the end nearest `from` is the start, as in the picking rule). */
export function measureStations(e, len, from) {
  let ent = e;
  if (from && (e.type === 'line' || (e.type === 'polyline' && !e.closed))) {
    const P = e.type === 'line' ? [[e.x1, e.y1], [e.x2, e.y2]] : e.pts;
    const a = P[0], b = P[P.length - 1];
    if (hyp(from[0] - b[0], from[1] - b[1]) < hyp(from[0] - a[0], from[1] - a[1])) ent = reverse(e);
  } else if (from && e.type === 'arc') {
    const a = [e.cx + e.r * Math.cos(e.a1), e.cy + e.r * Math.sin(e.a1)], b = [e.cx + e.r * Math.cos(e.a2), e.cy + e.r * Math.sin(e.a2)];
    if (hyp(from[0] - b[0], from[1] - b[1]) < hyp(from[0] - a[0], from[1] - a[1])) {
      const path = pathOf(e); const out = [];
      for (let s = len; s < path.length - 1e-9; s += len) { const q = atLength(path, path.length - s); out.push({ pt: q.pt, ang: q.ang + Math.PI }); if (out.length > 100000) break; }
      return out;
    }
  }
  const path = pathOf(ent); if (!path || !(len > 0)) return [];
  const out = [];
  for (let s = len; s < path.length - 1e-9; s += len) { out.push(atLength(path, s)); if (out.length > 100000) break; }
  return out;
}
function reverse(e) {
  if (e.type === 'line') return { ...e, x1: e.x2, y1: e.y2, x2: e.x1, y2: e.y1 };
  return { ...e, pts: e.pts.slice().reverse() };
}

// ---------------------------------------------------------------- lengthen
export function curveLength(e) { const p = pathOf(e); return p ? p.length : 0; }
export function arcAngle(e) { return e.type === 'arc' ? sweepOf(e.a1, e.a2) : NaN; }

/**
 * Change an object's length at the end nearest pick. mode: 'delta' | 'percent' | 'total' | 'to' (end goes to point q).
 * For arcs, opts.angle=true makes value an angle (radians) for delta/total. Returns the new entity or null.
 */
export function lengthen(e, pick, mode, value, opts = {}) {
  if (e.type === 'line') {
    const a = [e.x1, e.y1], b = [e.x2, e.y2], L = hyp(b[0] - a[0], b[1] - a[1]); if (!(L > 0)) return null;
    const atEnd = hyp(pick[0] - b[0], pick[1] - b[1]) <= hyp(pick[0] - a[0], pick[1] - a[1]);
    const u = atEnd ? [(b[0] - a[0]) / L, (b[1] - a[1]) / L] : [(a[0] - b[0]) / L, (a[1] - b[1]) / L];
    let NL;
    if (mode === 'to') { const o = atEnd ? a : b; NL = (value[0] - o[0]) * u[0] + (value[1] - o[1]) * u[1]; }
    else NL = mode === 'delta' ? L + value : mode === 'percent' ? (L * value) / 100 : value;
    if (!(NL > 1e-12)) return null;
    if (atEnd) return { ...e, x2: a[0] + u[0] * NL, y2: a[1] + u[1] * NL };
    return { ...e, x1: b[0] + u[0] * NL, y1: b[1] + u[1] * NL };
  }
  if (e.type === 'arc') {
    const sw = sweepOf(e.a1, e.a2), L = sw * e.r;
    const pS = [e.cx + e.r * Math.cos(e.a1), e.cy + e.r * Math.sin(e.a1)], pE = [e.cx + e.r * Math.cos(e.a2), e.cy + e.r * Math.sin(e.a2)];
    const atEnd = hyp(pick[0] - pE[0], pick[1] - pE[1]) <= hyp(pick[0] - pS[0], pick[1] - pS[1]);
    let nsw;
    if (mode === 'to') {
      const a = Math.atan2(value[1] - e.cy, value[0] - e.cx);
      nsw = atEnd ? normA(a - e.a1) : normA(e.a2 - a);
    } else if (opts.angle) nsw = mode === 'delta' ? sw + value : value;
    else { const NL = mode === 'delta' ? L + value : mode === 'percent' ? (L * value) / 100 : value; nsw = NL / e.r; }
    if (!(nsw > 1e-9) || nsw >= TAU - 1e-9) return null;
    return atEnd ? { ...e, a2: normA(e.a1 + nsw) } : { ...e, a1: normA(e.a2 - nsw) };
  }
  if (e.type === 'polyline' && !e.closed && (e.pts || []).length >= 2) {
    const P = e.pts.map((q) => q.slice());
    const atEnd = hyp(pick[0] - P[P.length - 1][0], pick[1] - P[P.length - 1][1]) <= hyp(pick[0] - P[0][0], pick[1] - P[0][1]);
    const total = curveLength(e);
    const i1 = atEnd ? P.length - 1 : 0, i0 = atEnd ? P.length - 2 : 1;
    const segL = hyp(P[i1][0] - P[i0][0], P[i1][1] - P[i0][1]); if (!(segL > 0)) return null;
    const u = [(P[i1][0] - P[i0][0]) / segL, (P[i1][1] - P[i0][1]) / segL];
    let delta;
    if (mode === 'to') delta = (value[0] - P[i0][0]) * u[0] + (value[1] - P[i0][1]) * u[1] - segL;
    else delta = mode === 'delta' ? value : mode === 'percent' ? (total * value) / 100 - total : value - total;
    const ns = segL + delta; if (!(ns > 1e-12)) return null;
    P[i1] = [P[i0][0] + u[0] * ns, P[i0][1] + u[1] * ns];
    const n = { ...e, pts: P }; delete n.spline; return n;
  }
  return null;
}

// ---------------------------------------------------------------- overkill
let IGN = new Set(); // OVERKILL "ignore object property" (layer, color, ltype, lw, ltscale, transp)
const propKey = (e) => ['layer', 'color', 'ltype', 'lw', 'ltscale', 'transp'].map((k) => (IGN.has(k) ? '' : String(e[k] ?? ''))).join('|');
/**
 * Duplicate and overlapping objects: returns { remove:[ids], add:[entities] }.
 * Collinear lines that overlap are merged into one; exact copies of any other object are dropped.
 */
export function overkill(ents, tol = 1e-6, opts = {}) {
  IGN = new Set(opts.ignore || []);
  try { return overkill0(ents, tol); } finally { IGN = new Set(); }
}
function overkill0(ents, tol) {
  const remove = new Set(), add = [];
  const lines = ents.filter((e) => e.type === 'line' && hyp(e.x2 - e.x1, e.y2 - e.y1) > tol);
  const groups = new Map();
  for (const e of lines) {
    let a = Math.atan2(e.y2 - e.y1, e.x2 - e.x1); if (a < 0) a += Math.PI; if (a >= Math.PI - 1e-9) a -= Math.PI;
    const u = [Math.cos(a), Math.sin(a)], off = -u[1] * e.x1 + u[0] * e.y1;
    let g = null;
    for (const G of groups.get(propKey(e)) || []) if (Math.abs(G.a - a) < 1e-7 && Math.abs(G.off - off) < tol) { g = G; break; }
    if (!g) { g = { a, u, off, items: [] }; if (!groups.has(propKey(e))) groups.set(propKey(e), []); groups.get(propKey(e)).push(g); }
    const t1 = u[0] * e.x1 + u[1] * e.y1, t2 = u[0] * e.x2 + u[1] * e.y2;
    g.items.push({ e, lo: Math.min(t1, t2), hi: Math.max(t1, t2) });
  }
  for (const list of groups.values()) for (const g of list) {
    if (g.items.length < 2) continue;
    g.items.sort((p, q) => p.lo - q.lo);
    const runs = [];
    for (const it of g.items) {
      const r = runs[runs.length - 1];
      if (r && it.lo < r.hi - tol) { r.hi = Math.max(r.hi, it.hi); r.items.push(it); } else if (r && Math.abs(it.lo - r.lo) <= tol && Math.abs(it.hi - r.hi) <= tol) r.items.push(it);
      else runs.push({ lo: it.lo, hi: it.hi, items: [it] });
    }
    for (const r of runs) {
      if (r.items.length < 2) continue;
      // keep the first object, stretched over the whole run
      const keep = r.items.find((it) => Math.abs(it.lo - r.lo) <= tol && Math.abs(it.hi - r.hi) <= tol) || r.items[0];
      for (const it of r.items) if (it !== keep) remove.add(it.e.id);
      if (keep.lo > r.lo + tol || keep.hi < r.hi - tol) {
        const n = [-g.u[1], g.u[0]], base = [n[0] * g.off, n[1] * g.off];
        const e = keep.e, fwd = (g.u[0] * (e.x2 - e.x1) + g.u[1] * (e.y2 - e.y1)) >= 0;
        const A = [base[0] + g.u[0] * r.lo, base[1] + g.u[1] * r.lo], B = [base[0] + g.u[0] * r.hi, base[1] + g.u[1] * r.hi];
        remove.add(e.id);
        add.push(fwd ? { ...e, x1: A[0], y1: A[1], x2: B[0], y2: B[1] } : { ...e, x1: B[0], y1: B[1], x2: A[0], y2: A[1] });
      }
    }
  }
  // exact copies of everything else (and of lines not merged above)
  const round = (v) => (typeof v === 'number' ? Math.round(v / tol) * tol : v);
  const sig = (e) => JSON.stringify(e, (k, v) => (k === 'id' || IGN.has(k) ? undefined : Array.isArray(v) ? v.map(round) : round(v)));
  const seen = new Map();
  for (const e of ents) {
    if (remove.has(e.id)) continue;
    let s = sig(e);
    if (e.type === 'line') { const r = { ...e, x1: e.x2, y1: e.y2, x2: e.x1, y2: e.y1 }; const s2 = sig(r); if (s2 < s) s = s2; }
    if (seen.has(s)) remove.add(e.id); else seen.set(s, e.id);
  }
  return { remove: [...remove], add };
}

// ---------------------------------------------------------------- revision cloud, donut
/** Closed (or open) path through pts → cloud polyline points with arcs of about arcLen bulging outward. */
export function revcloudPts(pts, arcLen, closed = true, inward = false) {
  const P = dedupe(pts); if (closed && P.length > 2 && hyp(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < 1e-9) P.pop();
  if (P.length < 2 || !(arcLen > 0)) return null;
  let area = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; area += a[0] * b[1] - b[0] * a[1]; }
  const ccw = area > 0;
  // stations along the path
  const st = [];
  const n = closed ? P.length : P.length - 1;
  let carry = 0;
  for (let i = 0; i < n; i++) {
    const a = P[i], b = P[(i + 1) % P.length], L = hyp(b[0] - a[0], b[1] - a[1]);
    const k = Math.max(1, Math.round(L / arcLen));
    for (let j = 0; j < k; j++) st.push([a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k]);
    void carry;
  }
  if (!closed) st.push(P[P.length - 1].slice());
  const out = [];
  const bulge = 0.5; // arc sagitta / chord ratio → about 110° arcs
  const m = closed ? st.length : st.length - 1;
  for (let i = 0; i < m; i++) {
    const a = st[i], b = st[(i + 1) % st.length], dx = b[0] - a[0], dy = b[1] - a[1], ch = hyp(dx, dy);
    if (!(ch > 0)) continue;
    // outward normal: right of travel for a CCW loop
    let nx = dy / ch, ny = -dx / ch;
    if (!ccw) { nx = -nx; ny = -ny; }
    if (inward) { nx = -nx; ny = -ny; }
    const sag = ch * bulge * 0.5, R = (ch * ch / 4 + sag * sag) / (2 * sag);
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], c = [mid[0] - nx * (R - sag), mid[1] - ny * (R - sag)];
    const a0 = Math.atan2(a[1] - c[1], a[0] - c[0]), a1 = Math.atan2(b[1] - c[1], b[0] - c[0]);
    let sw = a1 - a0; const am = Math.atan2(mid[1] + ny * sag - c[1], mid[0] + nx * sag - c[0]);
    // pick the direction that passes through the bulge point
    const onArc = (s) => { const t = normA(am - a0); return s > 0 ? t <= s : t >= TAU + s; };
    if (sw > 0 && !onArc(sw)) sw -= TAU; else if (sw < 0 && !onArc(sw)) sw += TAU;
    const steps = 6;
    for (let k = 0; k < steps; k++) { const t = a0 + (sw * k) / steps; out.push([c[0] + R * Math.cos(t), c[1] + R * Math.sin(t)]); }
  }
  if (!closed) out.push(st[st.length - 1].slice());
  return out;
}

export function circlePts(cx, cy, r, n = 72) {
  const out = []; for (let k = 0; k < n; k++) out.push([cx + r * Math.cos((TAU * k) / n), cy + r * Math.sin((TAU * k) / n)]);
  return out;
}
/** DONUT as a solid hatch: outer ring and (when the inside diameter > 0) an inner ring. */
export function donutEnt(c, din, dout) {
  const ro = Math.max(din, dout) / 2, ri = Math.min(din, dout) / 2;
  const loops = [circlePts(c[0], c[1], ro)];
  if (ri > 1e-12) loops.push(circlePts(c[0], c[1], ri).reverse());
  return { type: 'hatch', pattern: 'SOLID', scale: 1, angle: 0, loops, donut: { c: [c[0], c[1]], ri, ro } };
}
