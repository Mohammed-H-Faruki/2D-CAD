// 2DCAD geometry kernel. Pure ES module: no DOM, no dependencies.
// Points are [x, y]; angles are radians CCW from +X; arcs run CCW from a1 to a2.
// Affine matrices are [a,b,c,d,e,f]: x' = a*x + c*y + e, y' = b*x + d*y + f.

import { transformLoops, hatchToLines, pointInLoops, loopsBBox } from './hatch.js';
import * as AN from './annot.js';
import * as TB from './table.js';
import { rebuildSpline } from './curves.js';
import * as R9 from './r9geom.js';
import { clipEnts as clipUnderlay } from './pdfread.js';
import * as BU from './bulge.js';
import { clipToPolygon, breakLines } from './r11lib.js';
export { BU };

const TAU = Math.PI * 2;
const HALF_PI = Math.PI / 2;
const REL = 1e-9;          // relative tolerance
const MAX_DEPTH = 16;

// ---------------------------------------------------------------- basics

let idCounter = 0;
export function newId() {
  idCounter = (idCounter + 1) % 2176782336;
  return idCounter.toString(36) + Math.random().toString(36).slice(2, 8);
}

// entities are plain JSON-like values: a hand-rolled deep copy is several times faster than structuredClone
function deepCopy(v) {
  if (Array.isArray(v)) { const n = v.length, a = new Array(n); for (let i = 0; i < n; i++) { const x = v[i]; a[i] = x !== null && typeof x === 'object' ? deepCopy(x) : x; } return a; }
  if (ArrayBuffer.isView(v)) return v.slice();
  if (v instanceof Map || v instanceof Set || v instanceof Date) return structuredClone(v);
  const o = {};
  for (const k in v) { const x = v[k]; o[k] = x !== null && typeof x === 'object' ? deepCopy(x) : x; }
  return o;
}
export function clone(ent) {
  return ent === null || typeof ent !== 'object' ? ent : deepCopy(ent);
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const mulv = (a, s) => [a[0] * s, a[1] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const len = (a) => Math.hypot(a[0], a[1]);
const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const unit = (a) => { const l = len(a); return l > 0 ? [a[0] / l, a[1] / l] : [1, 0]; };
const polar = (c, r, a) => [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function normA(a) { a %= TAU; if (a < 0) a += TAU; return a; }
function sweepOf(a1, a2) { const s = normA(a2 - a1); return s < 1e-12 ? TAU : s; }
function angOn(a, a1, a2, tolA) {
  const off = normA(a - a1);
  return off <= sweepOf(a1, a2) + tolA || off >= TAU - tolA;
}
function readable(a) {
  a = Math.atan2(Math.sin(a), Math.cos(a));
  if (a > HALF_PI + 1e-9) a -= Math.PI;
  else if (a <= -HALF_PI + 1e-9) a += Math.PI;
  return a;
}
function tolFor(...pts) {
  let m = 1;
  for (const p of pts) { if (p) { m = Math.max(m, Math.abs(p[0]), Math.abs(p[1])); } }
  return m * REL;
}
function dedupe(pts, tol) {
  const out = [];
  for (const p of pts) {
    if (!out.some((q) => Math.abs(q[0] - p[0]) <= tol && Math.abs(q[1] - p[1]) <= tol)) out.push(p);
  }
  return out;
}
function fresh(ent, props, keepId) {
  const e = clone(ent);
  if (!keepId) e.id = newId();
  return Object.assign(e, props);
}

// ---------------------------------------------------------------- colors

const ACI_BASE = { 1: '#ff0000', 2: '#ffff00', 3: '#00ff00', 4: '#00ffff', 5: '#0000ff', 6: '#ff00ff', 7: '#e8e8e8', 8: '#808080', 9: '#c0c0c0' };
const GREYS = [0x33, 0x5b, 0x84, 0xad, 0xd6, 0xff];
const hex2 = (v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0');
export function aciToHex(i) {
  i = Math.round(Number(i));
  if (ACI_BASE[i]) return ACI_BASE[i];
  if (i >= 250 && i <= 255) { const g = hex2(GREYS[i - 250]); return '#' + g + g + g; }
  if (!(i >= 10 && i <= 249)) return ACI_BASE[7];
  const hue = Math.floor((i - 10) / 10) * 15;
  const k = i % 10;
  const val = [1, 1, 0.8, 0.8, 0.6, 0.6, 0.5, 0.5, 0.3, 0.3][k];
  const sat = k % 2 ? 0.5 : 1;
  const c = val * sat, x = c * (1 - Math.abs(((hue / 60) % 2) - 1)), m = val - c;
  let r, g, b;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return '#' + hex2((r + m) * 255) + hex2((g + m) * 255) + hex2((b + m) * 255);
}

// ---------------------------------------------------------------- matrices

export function matTranslate(dx, dy) { return [1, 0, 0, 1, dx, dy]; }
export function matMul(A, B) { // A*B: apply B first, then A
  return [
    A[0] * B[0] + A[2] * B[1],
    A[1] * B[0] + A[3] * B[1],
    A[0] * B[2] + A[2] * B[3],
    A[1] * B[2] + A[3] * B[3],
    A[0] * B[4] + A[2] * B[5] + A[4],
    A[1] * B[4] + A[3] * B[5] + A[5],
  ];
}
function about(L, cx = 0, cy = 0) { return matMul(matTranslate(cx, cy), matMul(L, matTranslate(-cx, -cy))); }
export function matRotate(a, cx = 0, cy = 0) {
  const c = Math.cos(a), s = Math.sin(a);
  return about([c, s, -s, c, 0, 0], cx, cy);
}
export function matScale(s, cx = 0, cy = 0) { return about([s, 0, 0, s, 0, 0], cx, cy); }
export function matScaleXY(sx, sy) { return [sx, 0, 0, sy, 0, 0]; }
export function matMirror(p1, p2) {
  const phi = Math.atan2(p2[1] - p1[1], p2[0] - p1[0]);
  const c = Math.cos(2 * phi), s = Math.sin(2 * phi);
  return about([c, s, s, -c, 0, 0], p1[0], p1[1]);
}
function apply(M, p) { return [M[0] * p[0] + M[2] * p[1] + M[4], M[1] * p[0] + M[3] * p[1] + M[5]]; }
function applyV(M, v) { return [M[0] * v[0] + M[2] * v[1], M[1] * v[0] + M[3] * v[1]]; }
const det = (M) => M[0] * M[3] - M[1] * M[2];

// ---------------------------------------------------------------- primitives
// seg: {k:'s', p, q, i}   arc: {k:'a', c, r, a1, a2, full}

// polyline segments: straight → seg; bulged → arc prim carrying i, b and its travel ends p, q
function polySegs(ent) {
  const P = ent.pts || [];
  const n = ent.closed ? P.length : P.length - 1;
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = P[i], q = P[(i + 1) % P.length];
    if (!(dist2(p, q) > 0)) continue;
    const A = BU.bulgeArc(p, q, BU.bulgeOf(p));
    out.push(A ? { k: 'a', c: A.c, r: A.r, a1: A.a1, a2: A.a2, full: false, i, b: p[2], p, q } : { k: 's', p, q, i });
  }
  return out;
}
// ellipse prim: {k:'e', E (the entity), t1, sw, full, c, r (major, for tolerances)}
function ellPrim(e) { return { k: 'e', E: e, t1: e.a1 ?? 0, sw: BU.ellSweep(e), full: BU.ellFull(e), c: [e.cx, e.cy], r: Math.hypot(e.mx, e.my) }; }
function ellSegs(pr, n = 192) {
  const k = Math.max(16, Math.ceil((n * pr.sw) / TAU)), out = [];
  for (let j = 0; j < k; j++) out.push({ k: 's', p: BU.ellPoint(pr.E, pr.t1 + (pr.sw * j) / k), q: BU.ellPoint(pr.E, pr.t1 + (pr.sw * (j + 1)) / k), i: j, e0: pr.t1 + (pr.sw * j) / k, e1: pr.t1 + (pr.sw * (j + 1)) / k });
  return out;
}
// parametric form of a prim for Newton refinement: f(s), df(s)
function primFn(pr) {
  if (pr.k === 's') { const d = sub(pr.q, pr.p); return { f: (s) => add(pr.p, mulv(d, s)), df: () => d }; }
  if (pr.k === 'a') return { f: (s) => polar(pr.c, pr.r, s), df: (s) => [-pr.r * Math.sin(s), pr.r * Math.cos(s)] };
  return { f: (s) => BU.ellPoint(pr.E, s), df: (s) => BU.ellDeriv(pr.E, s) };
}
function primS(pr, pt) {
  if (pr.k === 's') return projT(pr.p, pr.q, pt);
  if (pr.k === 'a') return Math.atan2(pt[1] - pr.c[1], pt[0] - pr.c[0]);
  return BU.ellParamAt(pr.E, pt);
}
function onPrim(pr, pt, tol) {
  if (pr.k === 's') { const t = projT2(pr.p, pr.q, pt), L = len(sub(pr.q, pr.p)); return t >= -tol / Math.max(L, tol) - 1e-9 && t <= 1 + tol / Math.max(L, tol) + 1e-9; }
  if (pr.k === 'a') return onArcPrim(pr, pt, tol);
  return pr.full || normA(BU.ellParamAt(pr.E, pt) - pr.t1) <= pr.sw + 1e-7 || normA(BU.ellParamAt(pr.E, pt) - pr.t1) >= TAU - 1e-7;
}
function projT2(p, q, pt) { const d = sub(q, p), A = dot(d, d); return A > 0 ? dot(sub(pt, p), d) / A : 0; }
// intersections when an ellipse is involved: sample, then refine each hit by 2-D Newton on both parameters
/**
 * An ellipse against a line or a circle, solved on the ellipse's own parameter in coordinates centred on it
 * (far from 0,0 the drawing's coordinates leave too few digits for the chord-and-Newton method): the distance
 * function along the ellipse is sampled densely, each change of sign is bisected, and each near-zero minimum
 * (a touch) is refined, so no crossing is missed and each point is exact to rounding.
 */
function ixEllCurve(E, O, tol) {
  const Ax = BU.ellAxes(E.E), c = Ax.c, M = Ax.M, m = Ax.m;
  const loc = (t) => { const cs = Math.cos(t), sn = Math.sin(t); return [M[0] * cs + m[0] * sn, M[1] * cs + m[1] * sn]; };
  let f, scale;
  if (O.k === 's') {
    const p = sub(O.p, c), u = sub(O.q, O.p), L = len(u); if (!(L > 0)) return [];
    const nrm = [-u[1] / L, u[0] / L];
    f = (t) => { const P = loc(t); return (P[0] - p[0]) * nrm[0] + (P[1] - p[1]) * nrm[1]; };
    scale = Ax.a;
  } else {
    const q = sub(O.c, c), r = O.r;
    f = (t) => { const P = loc(t); return Math.hypot(P[0] - q[0], P[1] - q[1]) - r; };
    scale = Math.max(Ax.a, r);
  }
  const N = 720, ts = [], out = [];
  const add2 = (t) => { if (!ts.some((x) => Math.abs(normA(x - t + Math.PI) - Math.PI) < 1e-9)) ts.push(t); };
  const fv = []; for (let i = 0; i <= N; i++) fv.push(f((TAU * i) / N));
  for (let i = 0; i < N; i++) {
    let a = (TAU * i) / N, b = (TAU * (i + 1)) / N, fa = fv[i], fb = fv[i + 1];
    if (fa === 0) { add2(a); continue; }
    if (fa * fb < 0) { for (let k = 0; k < 80; k++) { const mid = (a + b) / 2, fm = f(mid); if (fm === 0) { a = b = mid; break; } if (fa * fm < 0) { b = mid; fb = fm; } else { a = mid; fa = fm; } } add2((a + b) / 2); continue; }
    // a touch: |f| has a minimum here that reaches (nearly) zero
    const fp = fv[(i + N - 1) % N];
    if (Math.abs(fa) <= Math.abs(fp) && Math.abs(fa) <= Math.abs(fb) && Math.abs(fa) < scale * 1e-2) {
      let lo = a - TAU / N, hi = a + TAU / N;
      for (let k = 0; k < 100; k++) { const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3; if (Math.abs(f(m1)) < Math.abs(f(m2))) hi = m2; else lo = m1; }
      const tm = (lo + hi) / 2;
      if (Math.abs(f(tm)) <= scale * 1e-9) add2(tm); // a touch, judged in the ellipse's own coordinates (the drawing's far-off ones would allow near misses)
    }
  }
  for (const t of ts) {
    const P = add(c, loc(t));
    if (onPrim(E, P, tol) && onPrim(O, P, tol)) out.push(P);
  }
  return out;
}

function ixEll(A, B, tol) {
  if (A.k === 'e' && B.k !== 'e') return ixEllCurve(A, B, tol);
  if (B.k === 'e' && A.k !== 'e') return ixEllCurve(B, A, tol);
  const SA = A.k === 'e' ? ellSegs(A) : [A], SB = B.k === 'e' ? ellSegs(B) : [B];
  const raw = [];
  for (const a of SA) for (const b of SB) for (const pt of ixPrims(a, b, tol * 1e3 + 1e-9)) raw.push(pt);
  const FA = primFn(A), FB = primFn(B), out = [];
  for (const x0 of raw) {
    let s = primS(A, x0), t = primS(B, x0), ok = false;
    for (let it = 0; it < 40; it++) {
      const P = FA.f(s), Q = FB.f(t), dA = FA.df(s), dB = FB.df(t);
      const F = sub(P, Q), D = -dA[0] * dB[1] + dA[1] * dB[0];
      if (Math.abs(D) < 1e-300) break;
      const ds = (-F[0] * -dB[1] + dB[0] * -F[1]) / D, dt = (dA[0] * -F[1] - dA[1] * -F[0]) / D;
      s += ds; t += dt;
      if (Math.abs(ds) + Math.abs(dt) < 1e-14) { ok = true; break; }
    }
    const P = FA.f(s);
    if (!ok && dist2(P, FB.f(t)) > tol * 10) { if (onPrim(A, x0, tol * 1e3) && onPrim(B, x0, tol * 1e3)) out.push(x0); continue; }
    if (dist2(P, x0) < Math.max(tol * 1e6, 1e-3 * (A.r || 1)) && onPrim(A, P, tol) && onPrim(B, P, tol)) out.push(P);
  }
  return out;
}

function geomPrims(ent, doc, depth = 0) {
  switch (ent.type) {
    case 'line': return [{ k: 's', p: [ent.x1, ent.y1], q: [ent.x2, ent.y2], i: 0 }];
    case 'polyline': return polySegs(ent);
    case 'circle': return [{ k: 'a', c: [ent.cx, ent.cy], r: ent.r, a1: 0, a2: TAU, full: true }];
    case 'arc': return [{ k: 'a', c: [ent.cx, ent.cy], r: ent.r, a1: ent.a1, a2: ent.a2, full: false }];
    case 'ellipse': return [ellPrim(ent)];
    case 'insert':
      if (depth > MAX_DEPTH) return [];
      return expandInsert(ent, doc).flatMap((e) => geomPrims(e, doc, depth + 1));
    case 'dim': {
      const g = dimGeometry(ent, doc);
      return g.lines.map((l) => ({ k: 's', p: [l[0], l[1]], q: [l[2], l[3]], i: 0 }))
        .concat((g.arcs || []).map((a) => ({ k: 'a', c: a.c, r: a.r, a1: a.a1, a2: a.a2, full: false })));
    }
    case 'mleader':
      return AN.mleaderGeometry(ent, doc).lines.map((l) => ({ k: 's', p: [l[0], l[1]], q: [l[2], l[3]], i: 0 }));
    case 'xline': case 'ray': { const l = xlineSeg(ent); return [{ k: 's', p: [l[0], l[1]], q: [l[2], l[3]], i: 0 }]; }
    case 'table': return TB.tableGeometry(ent, doc).lines.map((l) => ({ k: 's', p: [l[0], l[1]], q: [l[2], l[3]], i: 0 }));
    case 'mline': return R9.mlineEnts(ent, doc).flatMap((e) => geomPrims(e, doc, depth + 1));
    case 'region': return hatchPrims(ent);
    case 'wipeout': case 'solid': return polySegs({ pts: ent.pts, closed: true });
    case 'image': return polySegs({ pts: R9.imageOutline(ent), closed: true });
    default: return [];
  }
}

// construction lines: kept as a very long segment for picking, snapping and intersections
export const XLINE_FAR = 1e7;
export function xlineSeg(ent) {
  const u = unit([ent.dx ?? 1, ent.dy ?? 0]);
  const a = ent.type === 'ray' ? [ent.x, ent.y] : [ent.x - u[0] * XLINE_FAR, ent.y - u[1] * XLINE_FAR];
  return [a[0], a[1], ent.x + u[0] * XLINE_FAR, ent.y + u[1] * XLINE_FAR];
}
/** Clip an xline / ray to a box [x0,y0,x1,y1] → [x1,y1,x2,y2] or null. */
export function clipXline(ent, r) {
  const u = unit([ent.dx ?? 1, ent.dy ?? 0]);
  let t0 = ent.type === 'ray' ? 0 : -Infinity, t1 = Infinity;
  const P = [ent.x, ent.y];
  for (let k = 0; k < 2; k++) {
    const lo = r[k], hi = r[k + 2];
    if (Math.abs(u[k]) < 1e-15) { if (P[k] < lo || P[k] > hi) return null; continue; }
    let a = (lo - P[k]) / u[k], b = (hi - P[k]) / u[k];
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
  }
  if (!(t1 > t0)) return null;
  return [P[0] + u[0] * t0, P[1] + u[1] * t0, P[0] + u[0] * t1, P[1] + u[1] * t1];
}
/** Primitive entities standing in for a compound object (tables) — used by explode and exporters. */
export function proxyEnts(ent, doc) {
  if (ent.type === 'table') return TB.tableEnts(ent, doc);
  if (ent.type === 'mline') return R9.mlineEnts(ent, doc);
  return [];
}

// text-like objects: rotated boxes of their runs (text: one per line; mtext: its frame)
function textQuads(ent, doc) { try { return AN.textBoxes(ent, doc); } catch { return []; } }
function dimTextEnt(g) { return Object.assign({ type: 'text', align: 'center' }, g.text); }
const TEXTISH = new Set(['text', 'mtext', 'attdef']);
function rectSegs(cs) { return cs.map((p, i) => ({ k: 's', p, q: cs[(i + 1) % 4], i })); }

function pickPrims(ent, doc) {
  if (TEXTISH.has(ent.type)) return textQuads(ent, doc).flatMap(rectSegs);
  if (ent.type === 'dim') {
    const g = dimGeometry(ent, doc);
    return geomPrims(ent, doc).concat(textQuads(dimTextEnt(g), doc).flatMap(rectSegs));
  }
  if (ent.type === 'mleader') {
    const g = AN.mleaderGeometry(ent, doc);
    return geomPrims(ent, doc).concat(g.text ? textQuads(g.text, doc).flatMap(rectSegs) : []);
  }
  if (ent.type === 'insert') return expandInsert(ent, doc).flatMap((e) => pickPrims(e, doc));
  if (ent.type === 'hatch') return hatchPrims(ent);
  if (ent.type === 'table') return geomPrims(ent, doc).concat(TB.tableEnts(ent, doc).filter((e) => e.type === 'mtext').flatMap((e) => textQuads(e, doc).flatMap(rectSegs)));
  return geomPrims(ent, doc);
}

function hatchPrims(ent) {
  const out = [];
  for (const L of ent.loops || []) for (let i = 0; i < L.length; i++) { const p = L[i], q = L[(i + 1) % L.length]; if (dist2(p, q) > 0) out.push({ k: 's', p, q, i }); }
  return out;
}

function arcTol(pr, tol) { return 1e-9 + (pr.r > 0 ? tol / pr.r : 0); }
function onArcPrim(pr, pt, tol) {
  if (pr.full) return true;
  return angOn(Math.atan2(pt[1] - pr.c[1], pt[0] - pr.c[0]), pr.a1, pr.a2, arcTol(pr, tol));
}

// infinite line through p,q vs circle: [{t, pt}]
function lineCirc(p, q, c, r, tol) {
  const d = sub(q, p);
  const A = dot(d, d);
  if (A === 0) return [];
  const L = Math.sqrt(A);
  const t0 = dot(sub(c, p), d) / A;
  const foot = add(p, mulv(d, t0));
  const h = dist2(foot, c);
  if (h > r + tol) return [];
  if (Math.abs(h - r) <= tol) return [{ t: t0, pt: foot }];
  const half = Math.sqrt(Math.max(0, r * r - h * h)) / L;
  return [{ t: t0 - half, pt: add(p, mulv(d, t0 - half)) }, { t: t0 + half, pt: add(p, mulv(d, t0 + half)) }];
}
function circCirc(c1, r1, c2, r2, tol) {
  const v = sub(c2, c1);
  const d = len(v);
  if (d <= tol) return [];
  if (d > r1 + r2 + tol || d < Math.abs(r1 - r2) - tol) return [];
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h2 = r1 * r1 - a * a;
  const u = mulv(v, 1 / d);
  const base = add(c1, mulv(u, a));
  if (h2 <= tol * Math.max(1, r1)) return [base];
  const h = Math.sqrt(h2);
  const n = [-u[1], u[0]];
  return [add(base, mulv(n, h)), sub(base, mulv(n, h))];
}
// infinite lines: returns {t, u, pt} with t on p1-p2, u on p3-p4
function lineLine(p1, p2, p3, p4) {
  const r = sub(p2, p1), s = sub(p4, p3);
  const den = cross(r, s);
  if (Math.abs(den) <= 1e-12 * len(r) * len(s)) return null;
  const w = sub(p3, p1);
  const t = cross(w, s) / den, u = cross(w, r) / den;
  return { t, u, pt: add(p1, mulv(r, t)) };
}

function ixPrims(A, B, tol) {
  const te = 1e-9;
  if (A.k === 'e' || B.k === 'e') return ixEll(A, B, tol);
  if (A.k === 's' && B.k === 's') {
    const x = lineLine(A.p, A.q, B.p, B.q);
    if (!x) return [];
    const ta = te + tol / Math.max(len(sub(A.q, A.p)), tol), tb = te + tol / Math.max(len(sub(B.q, B.p)), tol);
    return x.t >= -ta && x.t <= 1 + ta && x.u >= -tb && x.u <= 1 + tb ? [x.pt] : [];
  }
  if (A.k === 'a' && B.k === 's') return ixPrims(B, A, tol);
  if (A.k === 's' && B.k === 'a') {
    const ts = te + tol / Math.max(len(sub(A.q, A.p)), tol);
    return lineCirc(A.p, A.q, B.c, B.r, tol)
      .filter((x) => x.t >= -ts && x.t <= 1 + ts && onArcPrim(B, x.pt, tol)).map((x) => x.pt);
  }
  return circCirc(A.c, A.r, B.c, B.r, tol).filter((p) => onArcPrim(A, p, tol) && onArcPrim(B, p, tol));
}

function primNearest(pr, x) {
  if (pr.k === 'e') return BU.ellPoint(pr.E, BU.ellNearestT(pr.E, x));
  if (pr.k === 's') {
    const d = sub(pr.q, pr.p);
    const A = dot(d, d);
    const t = A > 0 ? clamp(dot(sub(x, pr.p), d) / A, 0, 1) : 0;
    return add(pr.p, mulv(d, t));
  }
  const v = sub(x, pr.c);
  const ang = len(v) > 0 ? Math.atan2(v[1], v[0]) : pr.a1;
  if (pr.full || angOn(ang, pr.a1, pr.a2, 0)) return polar(pr.c, pr.r, ang);
  const s = polar(pr.c, pr.r, pr.a1), e = polar(pr.c, pr.r, pr.a2);
  return dist2(s, x) <= dist2(e, x) ? s : e;
}

// ---------------------------------------------------------------- queries

export function intersect(a, b, doc) {
  const pa = geomPrims(a, doc), pb = geomPrims(b, doc);
  const out = [];
  let tol = REL;
  for (const p of pa.concat(pb)) tol = Math.max(tol, p.k === 's' ? tolFor(p.p, p.q) : tolFor(p.c, [p.r, p.r]));
  for (const A of pa) for (const B of pb) out.push(...ixPrims(A, B, tol));
  return dedupe(out, tol * 100);
}

export function nearest(ent, p, doc) {
  if (ent.type === 'point') return [ent.x, ent.y];
  if (TEXTISH.has(ent.type) && textQuads(ent, doc).some((cs) => insideQuad(cs, p))) return [ent.x, ent.y];
  const prims = pickPrims(ent, doc);
  let best = null, bd = Infinity;
  for (const pr of prims) {
    const q = primNearest(pr, p);
    const d = dist2(q, p);
    if (d < bd) { bd = d; best = q; }
  }
  if (best) return best;
  if (ent.x != null) return [ent.x, ent.y];
  return [p[0], p[1]];
}
function insideQuad(cs, p) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const c = cross(sub(cs[(i + 1) % 4], cs[i]), sub(p, cs[i]));
    if (c !== 0) { if (sign && Math.sign(c) !== sign) return false; sign = Math.sign(c); }
  }
  return true;
}

export function dist(ent, p, doc) {
  if (TEXTISH.has(ent.type) && textQuads(ent, doc).some((cs) => insideQuad(cs, p))) return 0;
  if (ent.type === 'hatch' && pointInLoops(ent.loops, p)) return 0; // a click anywhere inside picks the hatch
  if (ent.type === 'table' && pointInLoops([TB.outline(ent)], p)) return 0;
  if (ent.type === 'point') return dist2([ent.x, ent.y], p);
  if (ent.type === 'dim') {
    const g = dimGeometry(ent, doc);
    if (textQuads(dimTextEnt(g), doc).some((cs) => insideQuad(cs, p))) return 0;
  }
  if (ent.type === 'mleader') {
    const g = AN.mleaderGeometry(ent, doc);
    if (g.text && textQuads(g.text, doc).some((cs) => insideQuad(cs, p))) return 0;
  }
  const prims = pickPrims(ent, doc);
  if (!prims.length) return ent.x != null ? dist2([ent.x, ent.y], p) : Infinity;
  let bd = Infinity;
  for (const pr of prims) bd = Math.min(bd, dist2(primNearest(pr, p), p));
  return bd;
}

function arcPoints(c, r, a1, a2) {
  const sw = sweepOf(a1, a2);
  const pts = [polar(c, r, a1), polar(c, r, a1 + sw)];
  for (let k = 0; k < 4; k++) {
    const q = k * HALF_PI;
    if (normA(q - a1) <= sw) pts.push(polar(c, r, q));
  }
  return pts;
}

export function bbox(ent, doc) {
  let pts;
  switch (ent.type) {
    case 'line': pts = [[ent.x1, ent.y1], [ent.x2, ent.y2]]; break;
    case 'circle': pts = [[ent.cx - ent.r, ent.cy - ent.r], [ent.cx + ent.r, ent.cy + ent.r]]; break;
    case 'arc': pts = arcPoints([ent.cx, ent.cy], ent.r, ent.a1, ent.a2); break;
    case 'polyline':
      pts = ent.pts && ent.pts.length ? ent.pts : [[0, 0]];
      if (BU.hasBulges(ent)) { pts = pts.slice(); for (const g of polySegs(ent)) if (g.k === 'a') pts.push(...arcPoints(g.c, g.r, g.a1, g.a2)); }
      if (ent.cw > 0 || ent.widths) { const b = bbox({ ...ent, cw: 0, widths: undefined }, doc), w = Math.max(ent.cw || 0, ...(ent.widths || []).flat()) / 2; return [b[0] - w, b[1] - w, b[2] + w, b[3] + w]; }
      break;
    case 'ellipse': return BU.ellBBox(ent);
    case 'hatch': case 'region': { const b = loopsBBox(ent.loops); return isFinite(b[0]) ? b : [0, 0, 0, 0]; }
    case 'wipeout': case 'solid': pts = ent.pts && ent.pts.length ? ent.pts : [[0, 0]]; break;
    case 'image': pts = R9.imageOutline(ent); break;
    case 'mline': pts = R9.mlineEnts(ent, doc).flatMap((e) => e.pts || [[e.x1, e.y1], [e.x2, e.y2]]); if (!pts.length) pts = [[0, 0]]; break;
    case 'xline': case 'ray': return [-Infinity, -Infinity, Infinity, Infinity]; // endless: callers treat as no box
    case 'table': pts = TB.outline(ent); break;
    case 'text': case 'mtext': case 'attdef': pts = textQuads(ent, doc).flat(); if (!pts.length) pts = [[ent.x || 0, ent.y || 0]]; break;
    case 'dim': case 'mleader': {
      const g = ent.type === 'dim' ? dimGeometry(ent, doc) : AN.mleaderGeometry(ent, doc);
      pts = g.text ? textQuads(ent.type === 'dim' ? dimTextEnt(g) : g.text, doc).flat() : [];
      for (const l of g.lines) pts.push([l[0], l[1]], [l[2], l[3]]);
      for (const a of g.arcs || []) pts.push(...arcPoints(a.c, a.r, a.a1, a.a2));
      for (const a of g.arrows) pts.push(a.p, add(a.p, mulv([Math.cos(a.ang), Math.sin(a.ang)], -(g.arrowSize || 0))));
      if (!pts.length) pts = [[0, 0]];
      break;
    }
    case 'insert': {
      const kids = expandInsert(ent, doc);
      if (!kids.length) return [ent.x, ent.y, ent.x, ent.y];
      let bb = null;
      for (const k of kids) {
        const b = bbox(k, doc);
        bb = bb ? [Math.min(bb[0], b[0]), Math.min(bb[1], b[1]), Math.max(bb[2], b[2]), Math.max(bb[3], b[3])] : b;
      }
      return bb;
    }
    default: pts = ent.x != null ? [[ent.x, ent.y]] : [[0, 0]];
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]);
  }
  return [x0, y0, x1, y1];
}

export function snapPoints(ent, doc) {
  const s = { end: [], mid: [], cen: [], quad: [], ins: [], node: [] };
  switch (ent.type) {
    case 'point': s.node.push([ent.x, ent.y]); break;
    case 'xline': s.mid.push([ent.x, ent.y]); break;
    case 'ray': s.end.push([ent.x, ent.y]); break;
    case 'table': s.end.push(...TB.gridPoints(ent)); s.ins.push([ent.x, ent.y]); break;
    case 'line':
      s.end.push([ent.x1, ent.y1], [ent.x2, ent.y2]);
      s.mid.push([(ent.x1 + ent.x2) / 2, (ent.y1 + ent.y2) / 2]);
      break;
    case 'circle': {
      const c = [ent.cx, ent.cy];
      s.cen.push(c);
      for (let k = 0; k < 4; k++) s.quad.push(polar(c, ent.r, k * HALF_PI));
      break;
    }
    case 'arc': {
      const c = [ent.cx, ent.cy], sw = sweepOf(ent.a1, ent.a2);
      s.end.push(polar(c, ent.r, ent.a1), polar(c, ent.r, ent.a1 + sw));
      s.mid.push(polar(c, ent.r, ent.a1 + sw / 2));
      s.cen.push(c);
      for (let k = 0; k < 4; k++) if (normA(k * HALF_PI - ent.a1) <= sw + 1e-12) s.quad.push(polar(c, ent.r, k * HALF_PI));
      break;
    }
    case 'polyline':
      for (const p of ent.pts || []) s.end.push([p[0], p[1]]);
      for (const g of polySegs(ent)) {
        if (g.k === 'a') { s.mid.push(BU.segPoint(g.p, g.q, g.b, 0.5)); s.cen.push(g.c.slice()); } else s.mid.push([(g.p[0] + g.q[0]) / 2, (g.p[1] + g.q[1]) / 2]);
      }
      break;
    case 'ellipse': {
      const t1 = ent.a1 ?? 0, sw = BU.ellSweep(ent), full = BU.ellFull(ent);
      s.cen.push([ent.cx, ent.cy]);
      for (let k = 0; k < 4; k++) if (full || normA(k * HALF_PI - t1) <= sw + 1e-12) s.quad.push(BU.ellPoint(ent, k * HALF_PI));
      if (!full) { s.end.push(BU.ellPoint(ent, t1), BU.ellPoint(ent, t1 + sw)); s.mid.push(BU.ellPoint(ent, t1 + sw / 2)); }
      break;
    }
    case 'mline': for (const k of R9.mlineEnts(ent, doc)) { const ks = snapPoints(k, doc); s.end.push(...ks.end); s.mid.push(...ks.mid); } break;
    case 'wipeout': case 'image': case 'solid': {
      const P = ent.type === 'image' ? R9.imageOutline(ent) : ent.pts || [];
      for (const p of P) s.end.push([p[0], p[1]]);
      for (const g of polySegs({ pts: P, closed: true })) s.mid.push([(g.p[0] + g.q[0]) / 2, (g.p[1] + g.q[1]) / 2]);
      if (ent.type === 'image') s.ins.push([ent.x, ent.y]);
      break;
    }
    case 'region': for (const L of ent.loops || []) for (const p of L) s.end.push([p[0], p[1]]); break;
    case 'text': case 'attdef': s.ins.push([ent.x, ent.y]); if (ent.ax != null && (ent.just === 'A' || ent.just === 'F')) s.ins.push([ent.ax, ent.ay]); break;
    case 'mtext': s.ins.push([ent.x, ent.y]); break;
    case 'mleader': {
      for (const p of ent.pts || []) s.end.push([p[0], p[1]]);
      const g = AN.mleaderGeometry(ent, doc);
      for (const l of g.lines.slice(Math.max(0, (ent.pts || []).length - 1))) s.end.push([l[2], l[3]]);
      if (g.text) s.ins.push([g.text.x, g.text.y]);
      break;
    }
    case 'dim': {
      const g = dimGeometry(ent, doc);
      s.end.push([ent.p1[0], ent.p1[1]], [ent.p2[0], ent.p2[1]]);
      for (const l of g.lines) s.end.push([l[2], l[3]]);
      s.ins.push([g.text.x, g.text.y]);
      if (ent.kind === 'radius' || ent.kind === 'diameter') s.cen.push([ent.p1[0], ent.p1[1]]);
      if (ent.kind === 'angular' && ent.c) s.cen.push([ent.c[0], ent.c[1]]);
      break;
    }
    case 'insert': {
      s.ins.push([ent.x, ent.y]);
      const ub = doc && doc.blocks && doc.blocks[ent.block];
      if (ub && ub.underlay && doc.pdfsnap === 0) break; // PDFSNAP 0: underlay geometry gives no snaps
      for (const k of expandInsert(ent, doc)) {
        const ks = snapPoints(k, doc);
        for (const key of ['end', 'mid', 'cen', 'quad', 'ins']) s[key].push(...ks[key]);
      }
      break;
    }
  }
  return s;
}

// ---------------------------------------------------------------- transform

export function transform(ent, M) {
  const e = clone(ent);
  const dt = det(M);
  const s = Math.sqrt(Math.abs(dt));
  const th = Math.atan2(M[1], M[0]);
  const mirrored = dt < 0;
  switch (e.type) {
    case 'line': {
      const a = apply(M, [e.x1, e.y1]), b = apply(M, [e.x2, e.y2]);
      e.x1 = a[0]; e.y1 = a[1]; e.x2 = b[0]; e.y2 = b[1];
      break;
    }
    case 'circle': {
      const c = apply(M, [e.cx, e.cy]);
      e.cx = c[0]; e.cy = c[1]; e.r = e.r * s;
      break;
    }
    case 'arc': {
      const c = apply(M, [e.cx, e.cy]);
      e.cx = c[0]; e.cy = c[1]; e.r = e.r * s;
      if (mirrored) { const a1 = th - ent.a2, a2 = th - ent.a1; e.a1 = normA(a1); e.a2 = normA(a2); }
      else { e.a1 = normA(ent.a1 + th); e.a2 = normA(ent.a2 + th); }
      break;
    }
    case 'polyline':
      e.pts = (e.pts || []).map((p) => { const q = apply(M, p); const b = BU.bulgeOf(p); if (b) q.push(mirrored ? -b : b); return q; });
      if (e.spline) { if (e.spline.fit) e.spline.fit = e.spline.fit.map((p) => apply(M, p)); if (e.spline.ctrl) e.spline.ctrl = e.spline.ctrl.map((p) => apply(M, p)); }
      if (e.pfit) e.pfit = { ...e.pfit, verts: e.pfit.verts.map((p) => apply(M, p)) };
      if (e.cw) e.cw *= s;
      if (Array.isArray(e.widths)) e.widths = e.widths.map(([a, b]) => [a * s, b * s]);
      break;
    case 'mline':
      e.pts = (e.pts || []).map((p) => apply(M, p));
      e.scale = (e.scale ?? 1) * s;
      if (mirrored) e.pts.reverse();
      break;
    case 'wipeout': case 'solid': e.pts = (e.pts || []).map((p) => apply(M, p)); break;
    case 'ellipse': {
      const c = apply(M, [e.cx, e.cy]), v = applyV(M, [e.mx, e.my]);
      e.cx = c[0]; e.cy = c[1]; e.mx = v[0]; e.my = v[1];
      if (mirrored && !BU.ellFull(ent)) { e.a1 = normA(-(ent.a2 ?? TAU)); e.a2 = normA(-(ent.a1 ?? 0)); if (e.a2 === 0) e.a2 = TAU; }
      break;
    }
    case 'region': e.loops = transformLoops(ent.loops, M); break;
    case 'image': { const p = apply(M, [e.x, e.y]); e.x = p[0]; e.y = p[1]; e.u = applyV(M, e.u); e.v = applyV(M, e.v); break; }
    case 'point': { const p = apply(M, [e.x, e.y]); e.x = p[0]; e.y = p[1]; break; }
    case 'xline': case 'ray': { const p = apply(M, [e.x, e.y]), v = unit(applyV(M, [e.dx ?? 1, e.dy ?? 0])); e.x = p[0]; e.y = p[1]; e.dx = v[0]; e.dy = v[1]; break; }
    case 'table': {
      const p = apply(M, [e.x, e.y]); e.x = p[0]; e.y = p[1];
      e.rot = Math.atan2(Math.sin((e.rot || 0) + (mirrored ? 0 : th)), Math.cos((e.rot || 0) + (mirrored ? 0 : th)));
      if (Math.abs(s - 1) > 1e-12) { e.rows = e.rows.map((v) => v * s); e.cols = e.cols.map((v) => v * s); e.th = (e.th > 0 ? e.th : TB.tableStyleOf(null, e.style).textH) * s; }
      break;
    }
    case 'hatch': {
      e.loops = transformLoops(ent.loops, M);
      e.scale = (ent.scale > 0 ? ent.scale : 1) * s;
      e.angle = normA(mirrored ? th - (ent.angle || 0) : (ent.angle || 0) + th);
      if (ent.origin) e.origin = apply(M, ent.origin);
      else if (M[4] || M[5] || th || s !== 1) e.origin = apply(M, [0, 0]); // keep the pattern fixed to the shape
      if (ent.donut) e.donut = { c: apply(M, ent.donut.c), ri: ent.donut.ri * s, ro: ent.donut.ro * s };
      if (ent.grad) e.grad = { ...ent.grad, angle: normA(mirrored ? th - (ent.grad.angle || 0) : (ent.grad.angle || 0) + th) };
      break;
    }
    case 'text': case 'attdef': {
      const rot = e.rot || 0;
      const h = (e.h || 2.5) * s;
      let A = apply(M, [e.x, e.y]);
      const v = applyV(M, [Math.cos(rot), Math.sin(rot)]);
      const up = unit(applyV(M, [-Math.sin(rot), Math.cos(rot)]));
      let nr = Math.atan2(v[1], v[0]);
      const j = AN.textJust(ent);
      if (j === 'A' || j === 'F') {
        let B = ent.ax != null ? apply(M, [ent.ax, ent.ay]) : null;
        if (mirrored && B) { const a0 = Math.atan2(B[1] - A[1], B[0] - A[0]); if (Math.abs(readable(a0) - a0) > 1e-9) [A, B] = [B, A]; }
        if (B) { e.ax = B[0]; e.ay = B[1]; nr = Math.atan2(B[1] - A[1], B[0] - A[0]); }
        e.x = A[0]; e.y = A[1]; e.h = h; e.rot = nr;
        break;
      }
      if (mirrored) {
        const vr = unit(v);
        nr = readable(nr);
        const dir = [Math.cos(nr), Math.sin(nr)], n = [-dir[1], dir[0]];
        const flipH = dot(vr, dir) < 0, flipV = dot(up, n) < 0;
        let nj = j;
        if (flipH) nj = nj.replace(/L$|R$/, (m) => (m === 'L' ? 'R' : 'L'));
        if (flipV) {
          if (nj.length === 2) nj = nj.replace(/^[TB]/, (m) => (m === 'T' ? 'B' : 'T'));
          else if (nj !== 'M') A = add(A, mulv(up, h)); // mirrored top line becomes the baseline
        }
        if (nj !== j) {
          if (ent.just == null && nj.length === 1) e.align = AN.justAlign(nj);
          else { e.just = nj; e.align = AN.justAlign(nj); }
        }
      }
      e.x = A[0]; e.y = A[1]; e.h = h; e.rot = nr;
      break;
    }
    case 'mtext': {
      const rot = e.rot || 0;
      const A = apply(M, [e.x, e.y]);
      const v = applyV(M, [Math.cos(rot), Math.sin(rot)]);
      const up = unit(applyV(M, [-Math.sin(rot), Math.cos(rot)]));
      let nr = Math.atan2(v[1], v[0]);
      if (mirrored) {
        nr = readable(nr);
        const dir = [Math.cos(nr), Math.sin(nr)], n = [-dir[1], dir[0]];
        let att = Math.min(9, Math.max(1, (e.attach | 0) || 1));
        let col = (att - 1) % 3, row = Math.floor((att - 1) / 3);
        if (dot(unit(v), dir) < 0) col = 2 - col;
        if (dot(up, n) < 0) row = 2 - row;
        e.attach = row * 3 + col + 1;
      }
      e.x = A[0]; e.y = A[1]; e.h = (e.h || 2.5) * s; e.rot = nr;
      if (e.w > 0) e.w *= s;
      break;
    }
    case 'mleader': {
      e.pts = (e.pts || []).map((p) => apply(M, p));
      if (Array.isArray(e.legs)) e.legs = e.legs.map((L) => (L || []).map((p) => apply(M, p)));
      e.h = (e.h || 2.5) * s;
      for (const k of ['arrow', 'landing', 'gap', 'w']) if (e[k] != null) e[k] *= s;
      if (e.dir) e.dir = Math.sign(applyV(M, [e.dir, 0])[0]) || e.dir;
      break;
    }
    case 'insert': {
      const p = apply(M, [e.x, e.y]);
      e.x = p[0]; e.y = p[1];
      const sx = e.sx == null ? 1 : e.sx, sy = e.sy == null ? 1 : e.sy, r = e.rot || 0;
      if (mirrored) { e.rot = th - r; e.sx = sx * s; e.sy = -sy * s; }
      else { e.rot = r + th; e.sx = sx * s; e.sy = sy * s; }
      e.rot = Math.atan2(Math.sin(e.rot), Math.cos(e.rot));
      if (Array.isArray(ent.attribs)) e.attribs = ent.attribs.map((a) => { const t = transform({ ...a, type: 'text', text: a.value }, M); const o = { ...a, x: t.x, y: t.y, h: t.h, rot: t.rot }; if (t.ax != null) { o.ax = t.ax; o.ay = t.ay; } return o; });
      break;
    }
    case 'dim':
      for (const k of ['p1', 'p2', 'p3', 'c', 'tp', 'org', 'pj']) if (e[k]) e[k] = apply(M, e[k]);
      if (e.kind === 'ordinate' && Math.abs(Math.sin(th)) > 0.7) e.axis = e.axis === 'y' ? 'x' : 'y';
      if (e.kind === 'arclen' && e.a1 != null) { if (mirrored) { const a1 = th - ent.a2, a2 = th - ent.a1; e.a1 = normA(a1); e.a2 = normA(a2); } else { e.a1 = normA(ent.a1 + th); e.a2 = normA(ent.a2 + th); } if (e.r) e.r *= s; }
      if (e.trot != null) e.trot = readable(e.trot + th);
      if (e.kind === 'angular' && mirrored) { const t = e.p1; e.p1 = e.p2; e.p2 = t; }
      if (e.dir && Math.abs(Math.sin(th)) > 0.7) e.dir = e.dir === 'h' ? 'v' : 'h';
      if (Array.isArray(ent.breaks)) e.breaks = ent.breaks.map((b) => ({ p: apply(M, b.p), size: (b.size || 3.75) * s }));
      break;
  }
  return e;
}

function arcToPoly(ent) {
  const c = [ent.cx, ent.cy];
  const full = ent.type === 'circle';
  const sw = full ? TAU : sweepOf(ent.a1, ent.a2);
  const a1 = full ? 0 : ent.a1;
  const n = Math.max(8, Math.ceil(sw / (Math.PI / 32)));
  const pts = [];
  for (let k = 0; k <= (full ? n - 1 : n); k++) pts.push(polar(c, ent.r, a1 + (sw * k) / n));
  const e = clone(ent);
  for (const k of ['cx', 'cy', 'r', 'a1', 'a2']) delete e[k];
  return Object.assign(e, { type: 'polyline', pts, closed: full });
}

// ---------------------------------------------------------------- blocks

const UCLIP = new WeakMap();
function underlayClip(blk, r) {
  const key = r.join(','), m = UCLIP.get(blk.ents);
  if (m && m.key === key) return m.ents;
  const R = [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])];
  const ents = clipUnderlay(blk.ents || [], R);
  UCLIP.set(blk.ents, { key, ents });
  return ents;
}
export function expandInsert(ent, doc, depth = 0) {
  const blk = doc && doc.blocks && doc.blocks[ent.block];
  if (!blk || depth >= MAX_DEPTH) return [];
  const base = blk.base || [0, 0];
  const sx = ent.sx == null ? 1 : ent.sx, sy = ent.sy == null ? 1 : ent.sy;
  const M = matMul(matTranslate(ent.x || 0, ent.y || 0),
    matMul(matRotate(ent.rot || 0), matMul(matScaleXY(sx, sy), matTranslate(-base[0], -base[1]))));
  const uniform = Math.abs(Math.abs(sx) - Math.abs(sy)) <= REL * Math.max(1, Math.abs(sx));
  const out = [];
  let src = blk.ents || [];
  if (blk.underlay && Array.isArray(ent.uclip) && ent.uclipOn !== false) src = underlayClip(blk, ent.uclip); // PDFCLIP
  src.forEach((child, i) => {
    if (child.type === 'attdef') return; // attribute definitions show only in the block editor
    let c = { ...child }; // transform() below makes the deep copy
    if (c.layer === '0' || c.layer == null) c.layer = ent.layer;
    if (c.color === 256 || c.color === 0 || c.color == null) c.color = ent.color == null ? 256 : ent.color;
    c.id = ent.id + '.' + (child.id != null ? child.id : i);
    if (!uniform && (c.type === 'circle' || c.type === 'arc')) c = arcToPoly(c);
    if (!uniform && c.type === 'polyline' && BU.hasBulges(c)) c.pts = BU.flatPts(c.pts, !!c.closed);
    if (!uniform && c.type === 'ellipse') { const f = BU.ellFlat(c, 96), full = BU.ellFull(c); for (const k of ['cx', 'cy', 'mx', 'my', 'ratio', 'a1', 'a2']) delete c[k]; Object.assign(c, { type: 'polyline', pts: f, closed: full }); }
    const w = transform(c, M);
    if (w.type === 'insert') out.push(...expandInsert(w, doc, depth + 1));
    else out.push(w);
  });
  // attribute values (world positions, kept on the insert) draw as text
  (ent.attribs || []).forEach((a, i) => {
    const am = doc && doc.attmode != null ? doc.attmode : 1; // ATTDISP / ATTMODE: 0 none, 1 normal, 2 all (invisible ones too)
    if (am === 0 || (a.invisible && am !== 2) || a.value == null || a.value === '') return;
    const t = { type: 'text', x: a.x, y: a.y, h: a.h || 2.5, rot: a.rot || 0, text: String(a.value), align: a.align || 'left', id: ent.id + '.@' + i,
      layer: a.layer && a.layer !== '0' ? a.layer : ent.layer, color: a.color == null || a.color === 256 || a.color === 0 ? (ent.color == null ? 256 : ent.color) : a.color };
    for (const k of ['style', 'just', 'ax', 'ay', 'width', 'oblique', 'mx']) if (a[k] != null) t[k] = a[k];
    if (a.just && !a.align) t.align = AN.justAlign(a.just);
    out.push(t);
  });
  if (ent.xclip && ent.xclip.on !== false && Array.isArray(ent.xclip.pts) && ent.xclip.pts.length >= 3) { // XCLIP boundary (block space)
    const W = ent.xclip.pts.map((p) => apply(M, p));
    return clipToPolygon(out, W, (e) => bbox(e, doc));
  }
  return out;
}

// ---------------------------------------------------------------- dimensions

/** Linear dims: explicit dir 'h'|'v' wins; otherwise horizontal when p3 lies within the x-span of p1..p2. */
export function dimIsHorizontal(ent) {
  if (ent.dir === 'h') return true;
  if (ent.dir === 'v') return false;
  return linearIsHorizontal(ent.p1, ent.p2, ent.p3 || ent.p2);
}

export function measure(ent) {
  switch (ent.type) {
    case 'dim': {
      const { p1, p2 } = ent;
      if (ent.kind === 'aligned') return dist2(p1, p2);
      if (ent.kind === 'radius') return dist2(p1, p2);
      if (ent.kind === 'diameter') return 2 * dist2(p1, p2);
      if (ent.kind === 'angular') return AN.angularSector(ent).sweep;
      if (ent.kind === 'ordinate') { const o = ent.org || [0, 0]; return Math.abs(ent.axis === 'y' ? p1[1] - o[1] : p1[0] - o[0]); }
      if (ent.kind === 'arclen') return (ent.r ?? 0) * sweepOf(ent.a1 ?? 0, ent.a2 ?? 0);
      if (ent.kind === 'jogged') return dist2(ent.c || p1, p2);
      return dimIsHorizontal(ent) ? Math.abs(p2[0] - p1[0]) : Math.abs(p2[1] - p1[1]);
    }
    case 'line': return Math.hypot(ent.x2 - ent.x1, ent.y2 - ent.y1);
    case 'circle': return TAU * ent.r;
    case 'arc': return sweepOf(ent.a1, ent.a2) * ent.r;
    case 'polyline': return polySegs(ent).reduce((s, g) => s + dist2(g.p, g.q), 0);
    default: return 0;
  }
}
function linearIsHorizontal(p1, p2, p3) {
  const lo = Math.min(p1[0], p2[0]), hi = Math.max(p1[0], p2[0]);
  const tol = tolFor(p1, p2);
  if (hi - lo <= tol) return false;
  return p3[0] >= lo - tol && p3[0] <= hi + tol;
}

/** Half-length of the dimension line hidden by a centered text box (text box + DIMGAP all round). */
function textBreak(text, h, font, wf, lineAng, rot, gap) {
  const W = AN.strWidth(text, h, font, wf);
  const ex = W / 2 + gap, ey = h / 2 + gap, ph = lineAng - rot;
  const cx = Math.abs(Math.cos(ph)), sy = Math.abs(Math.sin(ph));
  return Math.min(cx > 1e-12 ? ex / cx : Infinity, sy > 1e-12 ? ey / sy : Infinity);
}

/**
 * Drawn geometry of a dimension, using the dim's style (DIMSCALE applied).
 * -> {lines:[[x1,y1,x2,y2]], kinds:['e'|'d'], arcs:[{c,r,a1,a2}], arrows:[{p,ang}], arrowType, arrowSize,
 *     colors:{dim,ext,text}, text:{x,y,h,rot,text,align,just,style}, style}
 */
/** DIMJOGLINE: a zigzag in the dimension line at jog.p (jog.h = its height, default 1.5 x the arrow). */
function jogLine(g, jog) {
  let best = -1, bd = Infinity;
  g.lines.forEach((l, i) => { if (g.kinds && g.kinds[i] !== 'd') return; const d = distToSeg(jog.p, [l[0], l[1]], [l[2], l[3]]); if (d < bd) { bd = d; best = i; } });
  if (best < 0) return g;
  const l = g.lines[best], a = [l[0], l[1]], b = [l[2], l[3]], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1e-9) return g;
  const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], n = [-u[1], u[0]], h = jog.h > 0 ? jog.h : (g.arrowSize || 2.5) * 1.5;
  let t = (jog.p[0] - a[0]) * u[0] + (jog.p[1] - a[1]) * u[1]; t = Math.max(h, Math.min(L - h, t));
  const at = (s, k) => [a[0] + u[0] * s + n[0] * k, a[1] + u[1] * s + n[1] * k];
  const p0 = at(t - h / 2, 0), p1 = at(t - h / 4, h / 2), p2 = at(t + h / 4, -h / 2), p3 = at(t + h / 2, 0);
  const lines = g.lines.slice(), kinds = (g.kinds || g.lines.map(() => 'd')).slice();
  lines.splice(best, 1, [a[0], a[1], p0[0], p0[1]], [p0[0], p0[1], p1[0], p1[1]], [p1[0], p1[1], p2[0], p2[1]], [p2[0], p2[1], p3[0], p3[1]], [p3[0], p3[1], b[0], b[1]]);
  kinds.splice(best, 1, 'd', 'd', 'd', 'd', 'd');
  return { ...g, lines, kinds };
}
function distToSeg(p, a, b) { const d = [b[0] - a[0], b[1] - a[1]], L2 = d[0] * d[0] + d[1] * d[1]; const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / L2)) : 0; return Math.hypot(p[0] - a[0] - d[0] * t, p[1] - a[1] - d[1] * t); }
/** DIMINSPECT: label, value and inspection rate in one text, framed round (pill) or angular (pointed ends), with dividers. */
function inspectFrame(g, ins) {
  const t = g.text, h = t.h || 2.5, parts = [ins.label, t.text, ins.rate].filter((x) => x != null && String(x) !== '');
  const text = parts.join('  '), cw = 0.62 * h, W = Math.max(text.length, 1) * cw + h, H = 1.6 * h;
  const a = t.rot || 0, c = Math.cos(a), s = Math.sin(a), al = t.align === 'left' ? 0 : t.align === 'right' ? -1 : -0.5;
  const ox = t.x + al * (W - h) * c, oy = t.y + al * (W - h) * s; // left end of the words
  const j0 = String(t.just || 'L').length === 2 ? String(t.just)[0] : t.just === 'M' ? 'M' : 'L', vs = j0 === 'M' ? 0 : j0 === 'T' ? -h / 2 : h / 2; // text point to the middle of the words
  const P = (u, v) => [ox + (u - h / 2) * c - (v - h / 2 + vs) * s, oy + (u - h / 2) * s + (v - h / 2 + vs) * c];
  const L = (p, q) => [p[0], p[1], q[0], q[1]], lines = [], arcs = [], y0 = (h - H) / 2, y1 = y0 + H;
  if (ins.shape !== 'none') {
    lines.push(L(P(0, y0), P(W, y0)), L(P(0, y1), P(W, y1)));
    if (ins.shape === 'angular') lines.push(L(P(0, y0), P(-H / 2, h / 2)), L(P(-H / 2, h / 2), P(0, y1)), L(P(W, y0), P(W + H / 2, h / 2)), L(P(W + H / 2, h / 2), P(W, y1)));
    else { const r = H / 2, c1 = P(0, h / 2), c2 = P(W, h / 2); arcs.push({ c: c1, r, a1: a + Math.PI / 2, a2: a + 1.5 * Math.PI }, { c: c2, r, a1: a - Math.PI / 2, a2: a + Math.PI / 2 }); }
    let u = 0.5 * h; for (let i = 0; i < parts.length - 1; i++) { u += (parts[i].length + 1) * cw; lines.push(L(P(u, y0), P(u, y1))); }
  }
  return { ...g, text: { ...t, text, align: 'left', just: String(t.just || '').length === 2 ? `${j0}L` : 'L', x: ox, y: oy }, lines: [...g.lines, ...lines], kinds: g.kinds ? [...g.kinds, ...lines.map(() => 'd')] : g.kinds, arcs: [...(g.arcs || []), ...arcs] };
}
export function dimGeometry(ent, doc) {
  let g = dimGeometry0(ent, doc);
  if (ent.insp && g.text) g = inspectFrame(g, ent.insp);
  if (ent.jog && Array.isArray(ent.jog.p)) g = jogLine(g, ent.jog);
  if (!Array.isArray(ent.breaks) || !ent.breaks.length) return g;
  let lines = g.lines, kinds = g.kinds;
  for (const b of ent.breaks) { const r = breakLines(lines, kinds, [b.p], b.size > 0 ? b.size : 3.75); lines = r.lines; kinds = r.kinds; }
  return { ...g, lines, kinds };
}
function dimGeometry0(ent, doc) {
  const st = AN.dimScaled(AN.dimStyleOf(doc, ent));
  const tst = AN.textStyleOf(doc, st.txsty);
  const lines = [], kinds = [], arrows = [], arcs = [];
  const p1 = ent.p1, p2 = ent.p2, p3 = ent.p3 || ent.p2;
  let val, prefix = '', tpos, rot, just = 'C', angular = false;
  const seg = (a, b, k = 'd') => { if (dist2(a, b) > 0) { lines.push([a[0], a[1], b[0], b[1]]); kinds.push(k); } };
  const ang = (v) => Math.atan2(v[1], v[0]);
  const upOf = (r) => [-Math.sin(r), Math.cos(r)];
  const fmtd = () => (angular ? AN.formatAngle(val, st) : prefix + (st.prefix || '') + AN.formatTol(val, st) + (st.suffix || '') + AN.formatAlt(val, st));
  const label = () => { const m = fmtd(); return ent.text == null ? m : String(ent.text).replace(/<>/g, m); };
  const h = st.textH;

  if (ent.kind === 'radius' || ent.kind === 'diameter') {
    const c = p1, r = dist2(p1, p2), u = unit(sub(p2, p1));
    const tp = dot(sub(p3, c), u);
    const foot = add(c, mulv(u, tp));
    if (ent.kind === 'radius') {
      val = r; prefix = 'R';
      seg(c, add(c, mulv(u, Math.max(r, tp))));
      arrows.push({ p: p2, ang: ang(u) });
    } else {
      val = 2 * r; prefix = '\u00d8';
      const lo = Math.min(-r, tp), hi = Math.max(r, tp);
      seg(add(c, mulv(u, lo)), add(c, mulv(u, hi)));
      arrows.push({ p: p2, ang: ang(u) }, { p: sub(c, mulv(u, r)), ang: ang(mulv(u, -1)) });
    }
    if (st.dimtoh || st.dimtih) {
      rot = 0; just = u[0] >= 0 ? 'ML' : 'MR';
      const end = add(c, mulv(u, Math.max(tp, ent.kind === 'radius' ? r : -Infinity)));
      tpos = add(end, mulv([Math.sign(u[0]) || 1, 0], st.dimgap));
    } else {
      rot = readable(ang(u));
      tpos = add(foot, mulv(upOf(rot), st.dimgap));
      if (st.textPos === 'centered') { just = 'MC'; tpos = foot; }
    }
  } else if (ent.kind === 'angular') {
    angular = true;
    const c = ent.c || p1, sec = AN.angularSector(ent), R = dist2(c, p3);
    const a1 = sec.start, a2 = sec.start + sec.sweep;
    val = sec.sweep;
    const tol = tolFor(c, p3);
    for (const [a, r] of [[a1, sec.r1], [a2, sec.r2]]) {
      const u = [Math.cos(a), Math.sin(a)];
      if (R > r + tol) seg(add(c, mulv(u, r + Math.min(st.gap, R - r))), add(c, mulv(u, R + st.ext)), 'e');
    }
    arrows.push({ p: polar(c, R, a1), ang: a1 - HALF_PI }, { p: polar(c, R, a2), ang: a2 + HALF_PI });
    const mid = a1 + sec.sweep / 2, radial = [Math.cos(mid), Math.sin(mid)];
    const text0 = label();
    if (st.textPos === 'centered' || st.dimtih) {
      rot = st.dimtih ? 0 : readable(mid - HALF_PI); just = 'MC'; tpos = polar(c, R, mid);
      const hl = R > 0 ? textBreak(text0, h, tst.font, tst.width, mid - HALF_PI, rot, st.dimgap) / R : 0;
      if (hl * 2 < sec.sweep) { arcs.push({ c: c.slice(), r: R, a1: normA(a1), a2: normA(mid - hl) }, { c: c.slice(), r: R, a1: normA(mid + hl), a2: normA(a2) }); }
      else arcs.push({ c: c.slice(), r: R, a1: normA(a1), a2: normA(a2) });
    } else {
      arcs.push({ c: c.slice(), r: R, a1: normA(a1), a2: normA(a2) });
      rot = readable(mid - HALF_PI);
      const up = upOf(rot);
      tpos = dot(up, radial) >= 0 ? add(polar(c, R, mid), mulv(up, st.dimgap)) : polar(c, R + st.dimgap + h, mid);
    }
  } else if (ent.kind === 'ordinate') {
    const org = ent.org || [0, 0], xa = ent.axis !== 'y';
    val = Math.abs(xa ? p1[0] - org[0] : p1[1] - org[1]);
    const k = xa ? 1 : 0, dirv = Math.sign(p2[k] - p1[k]) || 1;
    const along = xa ? [0, dirv] : [dirv, 0];
    const start = add(p1, mulv(along, Math.min(st.gap, Math.abs(p2[k] - p1[k]))));
    const off = xa ? p2[0] - p1[0] : p2[1] - p1[1];
    if (Math.abs(off) <= tolFor(p1, p2)) seg(start, p2);
    else {
      const span = p2[k] - p1[k];
      const b = xa ? [p1[0], p1[1] + span / 3] : [p1[0] + span / 3, p1[1]];
      const c2 = xa ? [p2[0], p1[1] + (2 * span) / 3] : [p1[0] + (2 * span) / 3, p2[1]];
      seg(start, b); seg(b, c2); seg(c2, p2);
    }
    rot = xa ? HALF_PI : 0; just = dirv > 0 ? 'ML' : 'MR';
    tpos = add(p2, mulv(along, st.dimgap));
  } else if (ent.kind === 'arclen') {
    const c = ent.c || p1, r = ent.r ?? dist2(c, p1), a1 = ent.a1 ?? 0, a2 = ent.a2 ?? HALF_PI;
    const sw = sweepOf(a1, a2), R = Math.max(dist2(c, p3), 1e-9);
    val = r * sw;
    const tol = tolFor(c, p3);
    for (const a of [a1, a1 + sw]) {
      const u = [Math.cos(a), Math.sin(a)];
      if (Math.abs(R - r) > tol) { const s0 = R > r ? r + Math.min(st.gap, R - r) : r - Math.min(st.gap, r - R); seg(add(c, mulv(u, s0)), add(c, mulv(u, R + (R > r ? st.ext : -st.ext))), 'e'); }
    }
    arcs.push({ c: c.slice(), r: R, a1: normA(a1), a2: normA(a1 + sw) });
    arrows.push({ p: polar(c, R, a1), ang: a1 - HALF_PI }, { p: polar(c, R, a1 + sw), ang: a1 + sw + HALF_PI });
    const mid = a1 + sw / 2;
    rot = readable(mid - HALF_PI);
    const up = upOf(rot), radial = [Math.cos(mid), Math.sin(mid)];
    tpos = dot(up, radial) >= 0 ? add(polar(c, R, mid), mulv(up, st.dimgap)) : polar(c, R + st.dimgap + h, mid);
    if (ent.arcsym !== false) { // the arc-length mark above the value
      const tc = add(tpos, mulv(up, h * 1.35)), rs = h * 0.55;
      arcs.push({ c: sub(tc, mulv(up, rs * 0.5)), r: rs, a1: normA(rot + Math.PI / 6), a2: normA(rot + (5 * Math.PI) / 6) });
    }
  } else if (ent.kind === 'jogged') {
    const c = ent.c || p1, u = unit(sub(p2, c)), r = dist2(c, p2);
    val = r; prefix = 'R';
    const o = ent.p1 || c, t1 = dot(sub(o, c), u), offv = sub(o, add(c, mulv(u, t1)));
    const jh = Math.max(len(offv), h * 0.5);
    const pj = ent.pj || add(c, mulv(u, (t1 + r) / 2));
    const lo = t1 + jh / 2, hi = r - jh / 2;
    const tj = lo <= hi ? Math.max(lo, Math.min(hi, dot(sub(pj, c), u))) : (t1 + r) / 2;
    const B = add(add(c, offv), mulv(u, tj - jh / 2)), A = add(c, mulv(u, tj + jh / 2));
    seg(o, B); seg(B, A); seg(A, p2);
    arrows.push({ p: p2, ang: ang(u) });
    rot = readable(ang(u));
    tpos = add(mulv(add(A, p2), 0.5), mulv(upOf(rot), st.dimgap));
    if (st.textPos === 'centered') { just = 'MC'; tpos = mulv(add(A, p2), 0.5); }
  } else {
    let d1, d2;
    if (ent.kind === 'linear' && ent.rang != null && isFinite(ent.rang)) { // Rotated: measured along the given angle
      const u = [Math.cos(ent.rang), Math.sin(ent.rang)], n = [-u[1], u[0]];
      d1 = add(p1, mulv(n, dot(sub(p3, p1), n))); d2 = add(p2, mulv(n, dot(sub(p3, p2), n)));
      val = Math.abs(dot(sub(p2, p1), u));
    } else if (ent.kind === 'aligned') {
      const u = unit(sub(p2, p1)), n = [-u[1], u[0]];
      const off = dot(sub(p3, p1), n);
      d1 = add(p1, mulv(n, off)); d2 = add(p2, mulv(n, off));
      val = dist2(p1, p2);
    } else if (dimIsHorizontal(ent)) {
      d1 = [p1[0], p3[1]]; d2 = [p2[0], p3[1]];
      val = Math.abs(p2[0] - p1[0]);
    } else {
      d1 = [p3[0], p1[1]]; d2 = [p3[0], p2[1]];
      val = Math.abs(p2[1] - p1[1]);
    }
    for (const [q, d] of [[p1, d1], [p2, d2]]) {
      const v = sub(d, q), L = len(v);
      if (L <= tolFor(q, d)) continue;
      const u = mulv(v, 1 / L);
      seg(add(q, mulv(u, Math.min(st.gap, L))), add(d, mulv(u, st.ext)), 'e');
    }
    const dl = sub(d2, d1), mid = mulv(add(d1, d2), 0.5);
    const la = len(dl) > 0 ? ang(dl) : 0;
    rot = len(dl) > 0 ? readable(la) : 0;
    const horiz = st.dimtih && Math.abs(Math.sin(rot)) > 1e-9;
    if (horiz) rot = 0;
    if (st.textPos === 'centered' || horiz) {
      just = 'MC'; tpos = mid;
      const hl = textBreak(label(), h, tst.font, tst.width, la, rot, st.dimgap);
      const L = len(dl);
      if (L > 0 && 2 * hl < L) { const u = mulv(dl, 1 / L); seg(d1, sub(mid, mulv(u, hl))); seg(add(mid, mulv(u, hl)), d2); }
      else seg(d1, d2);
    } else {
      seg(d1, d2);
      tpos = add(mid, mulv(upOf(rot), st.dimgap));
    }
    if (len(dl) > 0) arrows.push({ p: d1, ang: ang(mulv(dl, -1)) }, { p: d2, ang: ang(dl) });
  }
  if (Array.isArray(ent.tp)) tpos = ent.tp.slice();
  if (ent.trot != null && isFinite(ent.trot)) rot = +ent.trot;
  if (Array.isArray(ent.flip)) ent.flip.forEach((f, i) => { if (f && arrows[i]) arrows[i] = { ...arrows[i], ang: arrows[i].ang + Math.PI }; }); // Flip Arrow
  if (Array.isArray(ent.tp) && ent.tmove === 'leader') { // text moved away with a leader back to the dimension line
    const tb = lines.length ? lines[kinds.lastIndexOf('d') >= 0 ? kinds.lastIndexOf('d') : 0] : null;
    if (tb) { const m = [(tb[0] + tb[2]) / 2, (tb[1] + tb[3]) / 2]; if (dist2(m, tpos) > h) { lines.push([m[0], m[1], tpos[0], tpos[1]]); kinds.push('d'); } }
  }
  const text = label();
  return {
    lines, kinds, arcs, arrows, arrowType: st.arrowType || 'closed', arrowSize: st.arrow,
    colors: { dim: st.dimColor, ext: st.extColor, text: st.textColor },
    text: { x: tpos[0], y: tpos[1], h, rot, text, align: AN.justAlign(just), just, style: st.txsty },
    style: st,
  };
}

// ---------------------------------------------------------------- explode

export function explode(ent, doc) {
  switch (ent.type) {
    case 'insert': return expandInsert(ent, doc).map((e) => Object.assign(e, { id: newId() }));
    case 'hatch': return hatchToLines(ent, doc).map((e) => Object.assign(e, { id: newId() }));
    case 'table': return TB.tableEnts(ent, doc).map((e) => Object.assign(e, { id: newId() }));
    case 'mline': return R9.mlineEnts(ent, doc).flatMap((k) => (k.type === 'polyline' ? explode({ ...k, ltype: k.ltype ?? ent.ltype, lw: ent.lw }, doc) : [{ ...k, id: newId() }])).map((k) => { for (const q of ['ltype', 'lw']) if (k[q] == null) delete k[q]; return k; });
    case 'region': return (ent.loops || []).flatMap((L) => polySegs({ pts: L, closed: true }).map((g) => ({ id: newId(), type: 'line', layer: ent.layer, color: ent.color, x1: g.p[0], y1: g.p[1], x2: g.q[0], y2: g.q[1] })));
    case 'polyline':
      return polySegs(ent).map((g) => {
        const e = g.k === 'a' ? fresh(ent, { type: 'arc', cx: g.c[0], cy: g.c[1], r: g.r, a1: g.a1, a2: g.a2 }) : fresh(ent, { type: 'line', x1: g.p[0], y1: g.p[1], x2: g.q[0], y2: g.q[1] });
        for (const k of ['pts', 'closed', 'cw', 'widths', 'spline', 'pfit', 'plinegen']) delete e[k];
        return e;
      });
    case 'dim': case 'mleader': {
      const g = ent.type === 'dim' ? dimGeometry(ent, doc) : AN.mleaderGeometry(ent, doc);
      const baseProps = { layer: ent.layer, color: ent.color };
      const col = (k) => (g.colors && g.colors[k] >= 1 && g.colors[k] <= 255 ? { color: g.colors[k] } : {});
      const out = g.lines.map((l, i) => ({ id: newId(), type: 'line', ...baseProps, ...col(g.kinds && g.kinds[i] === 'e' ? 'ext' : 'dim'), x1: l[0], y1: l[1], x2: l[2], y2: l[3] }));
      for (const a of g.arcs || []) out.push({ id: newId(), type: 'arc', ...baseProps, ...col('dim'), cx: a.c[0], cy: a.c[1], r: a.r, a1: a.a1, a2: a.a2 });
      for (const a of g.arrows) {
        const sh = AN.arrowShapes(a, g.arrowType, g.arrowSize);
        for (const f of sh.fills) out.push({ id: newId(), type: 'polyline', ...baseProps, ...col('dim'), closed: true, pts: f });
        for (const l of sh.lines) out.push({ id: newId(), type: 'line', ...baseProps, ...col('dim'), x1: l[0], y1: l[1], x2: l[2], y2: l[3] });
      }
      if (g.text && ent.type === 'dim') out.push({ id: newId(), type: 'text', ...baseProps, ...col('text'), ...g.text });
      if (g.text && ent.type === 'mleader') { const t = { id: newId(), ...baseProps, ...g.text }; for (const k of Object.keys(t)) if (t[k] === undefined) delete t[k]; out.push(t); }
      return out;
    }
    case 'mtext': {
      const out = [];
      for (const r of AN.mtextLayout(ent, doc).runs) {
        if (!r.text.trim()) continue;
        const t = { id: newId(), type: 'text', layer: ent.layer, color: r.color || ent.color, x: r.x, y: r.y, h: r.h, rot: r.rot, text: r.text, align: r.align };
        if (r.align !== 'left') t.just = r.align === 'center' ? 'C' : 'R';
        if (ent.style) t.style = ent.style;
        if (Math.abs(r.wf - AN.textStyleOf(doc, ent.style).width) > 1e-12) t.width = r.wf;
        if (r.obl) t.oblique = r.obl;
        for (const k of ['ltype', 'lw', 'ltscale']) if (ent[k] != null) t[k] = ent[k];
        out.push(t);
      }
      return out;
    }
    default: return [clone(ent)];
  }
}

// ---------------------------------------------------------------- offset

export function offset(ent, d, sidePt) {
  switch (ent.type) {
    case 'line': {
      const p = [ent.x1, ent.y1], q = [ent.x2, ent.y2];
      const u = unit(sub(q, p)), n = [-u[1], u[0]];
      const sg = cross(sub(q, p), sub(sidePt, p)) >= 0 ? 1 : -1;
      const o = mulv(n, d * sg);
      return fresh(ent, { x1: p[0] + o[0], y1: p[1] + o[1], x2: q[0] + o[0], y2: q[1] + o[1] });
    }
    case 'circle':
    case 'arc': {
      const inside = dist2([ent.cx, ent.cy], sidePt) < ent.r;
      const r = inside ? ent.r - d : ent.r + d;
      if (!(r > 0)) return null;
      return fresh(ent, { r });
    }
    case 'polyline': return offsetPoly(ent, d, sidePt);
    case 'ellipse': {
      const full = BU.ellFull(ent), t1 = ent.a1 ?? 0, sw = BU.ellSweep(ent), A = BU.ellAxes(ent);
      const v = sub(sidePt, A.c), x = dot(v, A.M) / (A.a * A.a), y = dot(v, A.m) / (A.b * A.b);
      const sg = x * x + y * y < 1 ? -1 : 1, n = 128, k = Math.max(16, Math.ceil((n * sw) / TAU)), pts = [];
      for (let i = 0; i <= (full ? k - 1 : k); i++) {
        const t = t1 + (sw * i) / k, p = BU.ellPoint(ent, t), dv = unit(BU.ellDeriv(ent, t));
        pts.push(add(p, mulv([dv[1], -dv[0]], d * sg))); // outward normal of a CCW curve is (dy, -dx)
      }
      const e = fresh(ent, { type: 'polyline', pts, closed: full });
      for (const q of ['cx', 'cy', 'mx', 'my', 'ratio', 'a1', 'a2']) delete e[q];
      return e;
    }
    default: return null;
  }
}

// polyline offset: straight segments shift sideways, arc segments change radius (same center); neighbours are
// joined where their offset curves meet (mitred corners), otherwise by a straight connector.
function offsetPoly(ent, d, sidePt) {
  const P = [];
  for (const p of ent.pts || []) {
    if (P.length && dist2(P[P.length - 1], p) === 0) { if (BU.bulgeOf(p)) P[P.length - 1] = [p[0], p[1], p[2]]; continue; }
    P.push(p);
  }
  if (ent.closed && P.length > 1 && dist2(P[0], P[P.length - 1]) === 0) P.pop();
  if (P.length < 2) return null;
  const closed = !!ent.closed && P.length > 2;
  const n = closed ? P.length : P.length - 1;
  const segs = [];
  for (let i = 0; i < n; i++) segs.push({ p: P[i], q: P[(i + 1) % P.length], b: BU.bulgeOf(P[i]) });
  let bi = 0, bd = Infinity;
  segs.forEach((g, i) => { const t = BU.segParam(g.p, g.q, g.b, sidePt), dd = dist2(BU.segPoint(g.p, g.q, g.b, t), sidePt); if (dd < bd) { bd = dd; bi = i; } });
  const g0 = segs[bi], t0 = BU.segParam(g0.p, g0.q, g0.b, sidePt);
  const sg = cross(BU.segTangent(g0.p, g0.q, g0.b, t0), sub(sidePt, BU.segPoint(g0.p, g0.q, g0.b, t0))) >= 0 ? 1 : -1;
  const off = [];
  for (const g of segs) {
    const A = BU.bulgeArc(g.p, g.q, g.b);
    if (!A) { const u = unit(sub(g.q, g.p)), o = mulv([-u[1], u[0]], d * sg); off.push({ s: add(g.p, o), e: add(g.q, o), v0: g.p, v1: g.q }); continue; }
    const r = A.r - d * sg * Math.sign(A.th);
    if (!(r > tolFor(A.c) * 1e3)) continue; // the arc vanishes on this side
    const ps = polar(A.c, r, Math.atan2(g.p[1] - A.c[1], g.p[0] - A.c[0])), pe = polar(A.c, r, Math.atan2(g.q[1] - A.c[1], g.q[0] - A.c[0]));
    off.push({ s: ps, e: pe, c: A.c, r, ccw: A.th > 0, v0: g.p, v1: g.q });
  }
  if (!off.length) return null;
  for (const o of off) { o.s0 = o.s; o.e0 = o.e; }
  const quads = []; // the corner each join adds: [vertex, end of one offset, joined point, start of the next]
  const pr = (o) => (o.c ? { k: 'a', c: o.c, r: o.r, a1: 0, a2: TAU, full: true } : { k: 's', p: o.s, q: o.e });
  const gap = new Array(off.length).fill(false), gapArc = new Array(off.length).fill(0);
  const join = (k1, k2) => {
    const A = off[k1], B = off[k2];
    if (dist2(A.e, B.s) <= tolFor(A.e) * 10) { B.s = A.e; return; }
    let cands;
    if (!A.c && !B.c) { const x = lineLine(A.s, A.e, B.s, B.e); cands = x ? [x.pt] : [B.s]; }
    else if (!A.c || !B.c) { const L = A.c ? B : A, C = A.c ? A : B; cands = lineCirc(L.s, L.e, C.c, C.r, tolFor(C.c)).map((x) => x.pt); }
    else cands = circCirc(A.c, A.r, B.c, B.r, tolFor(A.c));
    const mid = mulv(add(A.e, B.s), 0.5);
    let best = null, bdd = Infinity;
    for (const c of cands) { const dd = dist2(c, mid); if (dd < bdd) { bdd = dd; best = c; } }
    if (best && bdd <= Math.max(d * 4, dist2(A.e, B.s) * 2)) { if (dist2(A.v1, B.v0) <= tolFor(A.v1) * 10) quads.push([A.v1, A.e0, best, B.s0]); A.e = best; B.s = best; return; }
    gap[k1] = true;
    // the two offsets don't meet (arcs bending away from each other): round the corner with an arc about the
    // vertex, which is the offset of the corner itself, instead of a straight line that cuts in too close
    const V = A.v1;
    if (dist2(V, B.v0) <= tolFor(V) * 10 && Math.abs(dist2(A.e, V) - d) <= d * 1e-6 + tolFor(V) * 10 && Math.abs(dist2(B.s, V) - d) <= d * 1e-6 + tolFor(V) * 10) {
      const ccw = cross(sub(A.e, V), sub(B.s, V)) > 0;
      gapArc[k1] = BU.bulgeFromCentre(A.e, V, B.s, ccw).b;
    }
  };
  for (let k = 0; k + 1 < off.length; k++) join(k, k + 1);
  if (closed) join(off.length - 1, 0);
  const bulge = (o) => {
    if (!o.c) return 0;
    const as = Math.atan2(o.s[1] - o.c[1], o.s[0] - o.c[0]), ae = Math.atan2(o.e[1] - o.c[1], o.e[0] - o.c[0]);
    let th = o.ccw ? normA(ae - as) : -normA(as - ae);
    if (Math.abs(th) < 1e-12) th = 0;
    return BU.angleBulge(th);
  };
  const pts = [];
  off.forEach((o, k) => {
    const b = bulge(o);
    pts.push(b ? [o.s[0], o.s[1], b] : [o.s[0], o.s[1]]);
    if (gap[k] && (k + 1 < off.length || closed)) pts.push(gapArc[k] ? [o.e[0], o.e[1], gapArc[k]] : [o.e[0], o.e[1]]);
  });
  if (!closed) { const o = off[off.length - 1]; pts.push([o.e[0], o.e[1]]); }
  const raw = fresh(ent, { pts: cleanB(pts), closed });
  const parts = trimOffset(raw, { ...ent, pts: P, closed }, d, quads, sidePt);
  if (!parts.length) return null;
  const first = parts[0];
  if (parts.length > 1) Object.defineProperty(first, 'more', { value: parts.slice(1), enumerable: false }); // the other pieces (an offset can split a shape)
  return first;
}

/**
 * The raw offset of a polyline crosses itself where the distance is larger than a notch, a gap or a short
 * segment of the shape. As AutoCAD does, it is cut at every crossing and each piece that comes closer to the
 * original than the offset distance is dropped; what is left is joined again (one or more polylines).
 */
function trimOffset(raw, src, d, quads, sidePt) {
  const segs = polySegs(raw);
  if (segs.length < 2) return [raw];
  const n = segs.length, cyclic = !!raw.closed;
  let tol = REL; for (const g of segs) tol = Math.max(tol, tolFor(g.p, g.q));
  const box = (g) => { if (g.k === 's') return [Math.min(g.p[0], g.q[0]), Math.min(g.p[1], g.q[1]), Math.max(g.p[0], g.q[0]), Math.max(g.p[1], g.q[1])]; return [g.c[0] - g.r, g.c[1] - g.r, g.c[0] + g.r, g.c[1] + g.r]; };
  const bx = segs.map(box);
  const cuts = segs.map(() => []);
  const tOf = (g, pt) => (g.k === 's' ? projT(g.p, g.q, pt) : BU.segParam(g.p, g.q, g.b || 0, pt));
  const pad = tol * 10;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const A = bx[i], B = bx[j];
      if (A[0] > B[2] + pad || B[0] > A[2] + pad || A[1] > B[3] + pad || B[1] > A[3] + pad) continue;
      const adj = j === i + 1 || (cyclic && i === 0 && j === n - 1);
      for (const pt of ixPrims(segs[i], segs[j], tol)) {
        const ti = tOf(segs[i], pt), tj = tOf(segs[j], pt);
        // neighbours always meet at their shared end; only a crossing elsewhere counts
        if (adj) {
          const shared = j === i + 1 ? segs[i].q : segs[i].p;
          if (dist2(pt, shared) <= tol * 100) continue;
        }
        if (ti > 1e-9 && ti < 1 - 1e-9) cuts[i].push(ti); else if (!(ti <= 1e-9 && i === 0 && !cyclic) && !(ti >= 1 - 1e-9 && i === n - 1 && !cyclic)) cuts[i].push(Math.min(1, Math.max(0, ti)));
        if (tj > 1e-9 && tj < 1 - 1e-9) cuts[j].push(tj); else if (!(tj <= 1e-9 && j === 0 && !cyclic) && !(tj >= 1 - 1e-9 && j === n - 1 && !cyclic)) cuts[j].push(Math.min(1, Math.max(0, tj)));
      }
    }
  }
  // ... and where it enters or leaves the region within d of a corner of the original (circles round its
  // vertices, the sides of the corners the joins add), so each piece is wholly kept or wholly dropped
  const extra = [];
  for (const v of src.pts || []) extra.push({ k: 'a', c: [v[0], v[1]], r: Math.abs(d), a1: 0, a2: TAU, full: true });
  for (const q of quads || []) { if (dist2(q[0], q[1]) > tol) extra.push({ k: 's', p: q[0], q: q[1] }); if (dist2(q[0], q[3]) > tol) extra.push({ k: 's', p: q[0], q: q[3] }); }
  const ebx = extra.map(box);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < extra.length; j++) {
      const A = bx[i], B = ebx[j];
      if (A[0] > B[2] + pad || B[0] > A[2] + pad || A[1] > B[3] + pad || B[1] > A[3] + pad) continue;
      for (const pt of ixPrims(segs[i], extra[j], tol)) { const ti = tOf(segs[i], pt); if (ti > 1e-9 && ti < 1 - 1e-9) cuts[i].push(ti); }
    }
  }
  // the sides that never come closer to the original than d (a small allowance for rounding)
  const lim = Math.abs(d) * (1 - 1e-6) - tol * 100;
  const inPoly = (poly, pt) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < ((b[0] - a[0]) * (pt[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  const segD = (a, b, pt) => { const v = sub(b, a), L2 = dot(v, v); const t = L2 > 0 ? clamp(dot(sub(pt, a), v) / L2, 0, 1) : 0; return dist2(pt, add(a, mulv(v, t))); };
  const edgeTol = Math.abs(d) * 1e-6 + tol * 100;
  // strictly inside a corner: points on its outer sides are the offset itself
  const quadIn = (pt) => (quads || []).some((q) => inPoly(q, pt) && segD(q[1], q[2], pt) > edgeTol && segD(q[2], q[3], pt) > edgeTol);
  // a closed shape: the offset stays on the side that was picked (inside or outside)
  const outline = src.closed ? BU.flatPts(src.pts, true) : null;
  const wantInside = outline && sidePt ? inPoly(outline, sidePt) : null;
  const tooClose = (pt) => dist(src, pt) < lim || quadIn(pt) || (wantInside !== null && inPoly(outline, pt) !== wantInside);
  if (!cuts.some((c) => c.length)) {
    // no crossing: the whole offset is good unless it lies inside the distance (a shape too small for it)
    const g = segs[0]; return tooClose(BU.segPoint(g.p, g.q, g.b || 0, 0.5)) ? [] : [raw];
  }
  // walk the segments, cutting at every crossing: pieces = [{ pts: [[x,y,b]...], end: [x,y] }]
  const pieces = [];
  let cur = null;
  const startPiece = (pt) => { cur = { pts: [], start: pt, samples: [] }; };
  const addSub = (g, t0, t1) => {
    if (t1 - t0 < 1e-12) return;
    const a = BU.segPoint(g.p, g.q, g.b || 0, t0), b = BU.segPoint(g.p, g.q, g.b || 0, t1);
    const bb = g.k === 'a' ? BU.subBulge(g.b || 0, t0, t1) : 0;
    cur.pts.push(bb ? [a[0], a[1], bb] : [a[0], a[1]]);
    cur.info = cur.info || []; cur.info.push({ seg: g.i, t0, t1, arc: g.k === 'a' });
    cur.samples.push(BU.segPoint(g.p, g.q, g.b || 0, (t0 + t1) / 2));
    cur.end = b;
  };
  startPiece(segs[0].p);
  for (let i = 0; i < n; i++) {
    const g = segs[i];
    const ts = [...new Set(cuts[i].map((t) => Math.round(t * 1e12) / 1e12))].sort((a, b) => a - b);
    let t0 = 0;
    for (const t of ts) { addSub(g, t0, t); if (cur.pts.length || t > 0) { pieces.push(cur); startPiece(BU.segPoint(g.p, g.q, g.b || 0, t)); } t0 = t; }
    addSub(g, t0, 1);
  }
  if (cur.pts.length) pieces.push(cur);
  // a closed offset: the last piece runs on into the first one
  if (cyclic && pieces.length > 1 && !cuts[0].includes(0) && dist2(pieces[pieces.length - 1].end, pieces[0].start) <= tol * 100) {
    const last = pieces.pop(); pieces[0] = { pts: [...last.pts, ...pieces[0].pts], info: [...(last.info || []), ...(pieces[0].info || [])], start: last.start, end: pieces[0].end, samples: [...last.samples, ...pieces[0].samples] };
  }
  // a piece that closes on itself and runs the other way round than the shape is a fold of the offset, not part of it
  const areaOf = (pts) => BU.polyArea(pts);
  const srcSign = cyclic ? Math.sign(BU.polyArea(src.pts || [])) : 0;
  const folded = (pc) => cyclic && pieces.length > 1 && dist2(pc.end, pc.start) <= tol * 1000 && srcSign && Math.sign(areaOf(pc.pts)) === -srcSign;
  const keep = pieces.filter((pc) => pc.pts.length && pc.samples.length && !pc.samples.some(tooClose) && !folded(pc));
  if (!keep.length) return [];
  if (keep.length === pieces.length) return [raw]; // nothing to drop: the offset as it was
  // two offset segments can lie on top of each other (the sides of a narrow neck): keep such a piece once
  for (let i = keep.length - 1; i >= 0; i--) {
    const a = keep[i];
    if (keep.some((b, j) => j < i && b.pts.length === a.pts.length && dist2(a.start, b.start) <= tol * 1000 && dist2(a.end, b.end) <= tol * 1000 && a.samples.every((q, k) => b.samples[k] && dist2(q, b.samples[k]) <= tol * 1000))) keep.splice(i, 1);
  }
  // join the pieces that are left end to start
  const near = (a, b) => dist2(a, b) <= Math.max(tol * 1000, Math.abs(d) * 1e-7);
  const out = [];
  const pool = keep.slice();
  while (pool.length) {
    const chain = [pool.shift()];
    for (let grew = true; grew;) {
      grew = false;
      const tail = chain[chain.length - 1];
      if (near(tail.end, chain[0].start) && chain.length > 0 && (chain.length > 1 || tail.pts.length > 1)) break;
      const k = pool.findIndex((pc) => near(pc.start, tail.end));
      if (k >= 0) { chain.push(pool.splice(k, 1)[0]); grew = true; }
    }
    // the pieces of one segment that were cut and are both kept become one segment again
    const items = [];
    for (const pc of chain) pc.pts.forEach((pt, k) => items.push({ pt, ...((pc.info || [])[k] || { seg: -1 }), first: k === 0 }));
    const merged = [];
    for (const it of items) {
      const pv = merged[merged.length - 1];
      if (pv && it.seg >= 0 && pv.seg === it.seg && Math.abs(pv.t1 - it.t0) < 1e-9) {
        if (it.arc) { const b = Math.tan((BU.bulgeAngle(BU.bulgeOf(pv.pt)) + BU.bulgeAngle(BU.bulgeOf(it.pt))) / 4); pv.pt = b ? [pv.pt[0], pv.pt[1], b] : [pv.pt[0], pv.pt[1]]; }
        pv.t1 = it.t1; continue;
      }
      merged.push({ ...it });
    }
    const isClosed = near(chain[chain.length - 1].end, chain[0].start);
    // where two pieces meet in a straight line, the join point goes
    for (let k = merged.length - 1; k >= 0; k--) {
      if (!merged[k].first || merged.length < 4) continue;
      const pv = merged[(k - 1 + merged.length) % merged.length], nx = merged[(k + 1) % merged.length];
      if ((!isClosed && (k === 0 || k === merged.length - 1)) || BU.bulgeOf(pv.pt) || BU.bulgeOf(merged[k].pt)) continue;
      const u = sub(merged[k].pt, pv.pt), v = sub(nx.pt, merged[k].pt);
      if (Math.abs(cross(u, v)) <= tol * 100 * (len(u) + len(v)) && dot(u, v) > 0) merged.splice(k, 1);
    }
    const pts = merged.map((it) => it.pt);
    if (!isClosed) { const e = chain[chain.length - 1].end; pts.push([e[0], e[1]]); }
    const clean = cleanB(pts);
    if (clean.length < 2) continue;
    out.push(fresh(src, { pts: clean, closed: isClosed && clean.length > 2 }));
  }
  // a closed shape: a short open piece lying on one of the closed results is a leftover of such an overlap
  if (cyclic && out.some((e) => e.closed)) {
    const closedOnes = out.filter((e) => e.closed);
    for (let i = out.length - 1; i >= 0; i--) {
      const e = out[i]; if (e.closed) continue;
      const on = e.pts.every((q, k) => { const r = k + 1 < e.pts.length ? BU.segPoint(q, e.pts[k + 1], BU.bulgeOf(q), 0.5) : q; return closedOnes.some((c) => dist(c, q) <= tol * 1000 && dist(c, r) <= tol * 1000); });
      if (on) out.splice(i, 1);
    }
  }
  // the longest piece first
  const lenOf = (e) => { let L = 0; const P = e.pts; const m = e.closed ? P.length : P.length - 1; for (let i = 0; i < m; i++) L += BU.segLength(P[i], P[(i + 1) % P.length], BU.bulgeOf(P[i])); return L; };
  return out.sort((a, b) => lenOf(b) - lenOf(a));
}
// drop repeated points; a dropped point's bulge passes to the one kept
function cleanB(pts) {
  const out = [];
  for (const p of pts) {
    if (out.length && dist2(out[out.length - 1], p) <= tolFor(p) * 10) { const k = out[out.length - 1]; const b = BU.bulgeOf(p); out[out.length - 1] = b ? [k[0], k[1], b] : [k[0], k[1]]; continue; }
    out.push(p);
  }
  return out;
}

// ---------------------------------------------------------------- trim

// Parametrisation of a trimmable entity: own prims tagged with param mapping.
function paramModel(ent) {
  if (ent.type === 'line') {
    const p = [ent.x1, ent.y1], q = [ent.x2, ent.y2];
    return { L: 1, cyclic: false, prims: [{ k: 's', p, q, i: 0 }], param: (pr, pt) => projT(p, q, pt) };
  }
  if (ent.type === 'arc' || ent.type === 'circle') {
    const full = ent.type === 'circle';
    const a1 = full ? 0 : ent.a1, sw = full ? TAU : sweepOf(ent.a1, ent.a2);
    const pr = { k: 'a', c: [ent.cx, ent.cy], r: ent.r, a1, a2: full ? TAU : ent.a2, full };
    return {
      L: sw, cyclic: full, prims: [pr],
      param: (_, pt) => {
        let o = normA(Math.atan2(pt[1] - ent.cy, pt[0] - ent.cx) - a1);
        if (!full && o > sw) o = o - sw < TAU - o ? sw : 0;
        return o;
      },
    };
  }
  if (ent.type === 'polyline') {
    const P = ent.pts || [];
    const n = ent.closed ? P.length : P.length - 1;
    return {
      L: n, cyclic: !!ent.closed, prims: polySegs(ent),
      param: (pr, pt) => pr.i + (pr.k === 'a' ? BU.segParam(pr.p, pr.q, pr.b, pt) : projT(pr.p, pr.q, pt)),
    };
  }
  if (ent.type === 'ellipse') {
    const pr = ellPrim(ent);
    return {
      L: pr.sw, cyclic: pr.full, prims: [pr],
      param: (_, pt) => { let o = normA(BU.ellParamAt(ent, pt) - pr.t1); if (!pr.full && o > pr.sw) o = o - pr.sw < TAU - o ? pr.sw : 0; return o; },
    };
  }
  return null;
}
function projT(p, q, pt) {
  const d = sub(q, p), A = dot(d, d);
  return A > 0 ? clamp(dot(sub(pt, p), d) / A, 0, 1) : 0;
}

function piece(ent, model, u0, u1, keepId) {
  if (ent.type === 'line') {
    const p = [ent.x1, ent.y1], d = [ent.x2 - ent.x1, ent.y2 - ent.y1];
    return fresh(ent, { x1: p[0] + d[0] * u0, y1: p[1] + d[1] * u0, x2: p[0] + d[0] * u1, y2: p[1] + d[1] * u1 }, keepId);
  }
  if (ent.type === 'arc' || ent.type === 'circle') {
    const a1 = ent.type === 'circle' ? 0 : ent.a1;
    const e = fresh(ent, { type: 'arc', a1: normA(a1 + u0), a2: normA(a1 + u1) }, keepId);
    return e;
  }
  if (ent.type === 'ellipse') {
    const t1 = ent.a1 ?? 0;
    return fresh(ent, { a1: normA(t1 + u0), a2: normA(t1 + u1) || (u1 - u0 >= TAU - 1e-9 ? TAU : 0) }, keepId);
  }
  // polyline: walk the segments from u0 to u1 (u may run past n on closed ones); partial arcs get their own bulge
  const P = ent.pts, m = P.length, n = model.L;
  if (!model.cyclic) { u0 = clamp(u0, 0, n); u1 = clamp(u1, 0, n); }
  const pts = [];
  let u = u0, j = Math.min(Math.floor(u0 + 1e-12), model.cyclic ? Infinity : n - 1), lastPt = null;
  for (let guard = 0; u < u1 - 1e-12 && guard < 4 * m + 4; guard++, j++) {
    const a = P[((j % m) + m) % m], b = P[(((j + 1) % m) + m) % m], bl = BU.bulgeOf(a);
    const ts = clamp(u - j, 0, 1), te = clamp(Math.min(u1, j + 1) - j, 0, 1);
    const sp = BU.segPoint(a, b, bl, ts), sb = BU.subBulge(bl, ts, te);
    pts.push(sb ? [sp[0], sp[1], sb] : sp);
    lastPt = BU.segPoint(a, b, bl, te);
    u = j + te;
  }
  if (lastPt) pts.push(lastPt);
  return fresh(ent, { pts: cleanB(pts), closed: false, ...(ent.widths ? { widths: undefined } : {}) }, keepId);
}

export function trim(ent, cutters, pickPt, doc) {
  const model = paramModel(ent);
  if (!model || !model.prims.length) return [ent];
  let tol = REL;
  for (const p of model.prims) tol = Math.max(tol, p.k === 's' ? tolFor(p.p, p.q) : tolFor(p.c, [p.r, p.r]));
  const cuts = [];
  for (const c of cutters || []) {
    if (!c || c === ent || (c.id != null && c.id === ent.id)) continue;
    const cp = geomPrims(c, doc);
    for (const A of model.prims) for (const B of cp) for (const pt of ixPrims(A, B, tol)) cuts.push(model.param(A, pt));
  }
  if (!cuts.length) return [ent];
  const L = model.L, pe = 1e-9 * Math.max(1, L);
  // pick parameter
  let bestPr = model.prims[0], bd = Infinity;
  for (const pr of model.prims) { const d = dist2(primNearest(pr, pickPt), pickPt); if (d < bd) { bd = d; bestPr = pr; } }
  const tp = model.param(bestPr, primNearest(bestPr, pickPt));
  cuts.sort((a, b) => a - b);
  const uniq = [];
  for (const c of cuts) if (!uniq.length || c - uniq[uniq.length - 1] > pe) uniq.push(c);

  if (!model.cyclic) {
    const inner = uniq.filter((c) => c > pe && c < L - pe);
    if (!inner.length) return [ent];
    let ta = 0, tb = L;
    for (const c of inner) { if (c < tp) ta = c; else if (c > tp) { tb = c; break; } }
    const out = [];
    if (ta > pe) out.push(piece(ent, model, 0, ta, true));
    if (tb < L - pe) out.push(piece(ent, model, tb, L, !out.length));
    return out;
  }
  let cyc = uniq;
  if (cyc.length > 1 && cyc[cyc.length - 1] - cyc[0] > L - pe) cyc = cyc.slice(0, -1); // 0 and L are the same point
  if (cyc.length < 2) return [ent];
  let ta = cyc[cyc.length - 1], tb = cyc[0];
  for (const c of cyc) { if (c < tp) ta = c; }
  for (const c of cyc) { if (c > tp) { tb = c; break; } }
  if (!cyc.some((c) => c < tp)) ta = cyc[cyc.length - 1];
  let u1 = ta;
  if (u1 <= tb) u1 += L;
  return [piece(ent, model, tb, u1, true)];
}

// ---------------------------------------------------------------- extend

export function extend(ent, boundaries, pickPt, doc) {
  const bprims = [];
  for (const b of boundaries || []) {
    if (!b || b === ent || (b.id != null && b.id === ent.id)) continue;
    bprims.push(...geomPrims(b, doc));
  }
  if (!bprims.length) return null;

  const extendRay = (E, F) => { // E = end to move, F = inner point; returns new end or null
    const u = unit(sub(E, F));
    const tol = tolFor(E, F);
    const far = add(E, u);
    let best = null, bt = Infinity;
    for (const B of bprims) {
      let cands = [];
      if (B.k === 'e') {
        const dd = Math.max(1e6, B.r * 1e3);
        cands = ixEll({ k: 's', p: E, q: add(E, mulv(u, dd)) }, B, tol).map((pt) => ({ t: dot(sub(pt, E), u), pt }));
      } else if (B.k === 's') {
        const x = lineLine(E, far, B.p, B.q);
        const tb = 1e-9 + tol / Math.max(len(sub(B.q, B.p)), tol);
        if (x && x.u >= -tb && x.u <= 1 + tb) cands.push({ t: x.t, pt: x.pt });
      } else {
        cands = lineCirc(E, far, B.c, B.r, tol).filter((x) => onArcPrim(B, x.pt, tol));
      }
      for (const x of cands) if (x.t > tol * 10 && x.t < bt) { bt = x.t; best = x.pt; }
    }
    return best;
  };

  if (ent.type === 'line') {
    const p = [ent.x1, ent.y1], q = [ent.x2, ent.y2];
    const atStart = dist2(pickPt, p) < dist2(pickPt, q);
    const np = atStart ? extendRay(p, q) : extendRay(q, p);
    if (!np) return null;
    return atStart ? fresh(ent, { x1: np[0], y1: np[1] }, true) : fresh(ent, { x2: np[0], y2: np[1] }, true);
  }
  if (ent.type === 'polyline' && !ent.closed) {
    const P = ent.pts || [];
    if (P.length < 2) return null;
    const atStart = dist2(pickPt, P[0]) < dist2(pickPt, P[P.length - 1]);
    const pts = P.map((p) => p.slice());
    const endSeg = atStart ? 0 : P.length - 2, bE = BU.bulgeOf(P[endSeg]);
    if (bE) { // the end segment is an arc: carry on round its circle
      const A = BU.bulgeArc(P[endSeg], P[endSeg + 1], bE), sgn = Math.sign(A.th), c = A.c;
      const end = atStart ? P[0] : P[P.length - 1], aE = Math.atan2(end[1] - c[1], end[0] - c[0]);
      const full = { k: 'a', c, r: A.r, a1: 0, a2: TAU, full: true }, tol = tolFor(c, [A.r, A.r]);
      let best = Infinity;
      for (const B of bprims) for (const pt of ixPrims(full, B, tol)) {
        const a = Math.atan2(pt[1] - c[1], pt[0] - c[0]);
        const dl = (sgn > 0) !== atStart ? normA(a - aE) : normA(aE - a);
        if (dl > 1e-9 && Math.abs(A.th) + dl < TAU - 1e-9 && dl < best) best = dl;
      }
      if (!isFinite(best)) return null;
      const nb = BU.angleBulge(A.th + sgn * best);
      if (atStart) { const q = polar(c, A.r, aE - sgn * best); pts[0] = [q[0], q[1], nb]; } else { pts[endSeg] = [P[endSeg][0], P[endSeg][1], nb]; pts[P.length - 1] = polar(c, A.r, aE + sgn * best); }
      return fresh(ent, { pts }, true);
    }
    if (atStart) {
      let j = 1; while (j < P.length - 1 && dist2(P[j], P[0]) === 0) j++;
      const np = extendRay(P[0], P[j]); if (!np) return null; pts[0] = BU.bulgeOf(P[0]) ? [np[0], np[1], P[0][2]] : np;
    } else {
      const last = P.length - 1;
      let j = last - 1; while (j > 0 && dist2(P[j], P[last]) === 0) j--;
      const np = extendRay(P[last], P[j]); if (!np) return null; pts[last] = np;
    }
    return fresh(ent, { pts }, true);
  }
  if (ent.type === 'arc') {
    const c = [ent.cx, ent.cy], sw = sweepOf(ent.a1, ent.a2);
    const s = polar(c, ent.r, ent.a1), e = polar(c, ent.r, ent.a2);
    const atStart = dist2(pickPt, s) < dist2(pickPt, e);
    const tol = tolFor(c, [ent.r, ent.r]);
    const full = { k: 'a', c, r: ent.r, a1: 0, a2: TAU, full: true };
    const room = TAU - sw;
    let bestD = Infinity;
    for (const B of bprims) {
      for (const pt of ixPrims(full, B, tol)) {
        const a = Math.atan2(pt[1] - c[1], pt[0] - c[0]);
        const delta = atStart ? normA(ent.a1 - a) : normA(a - ent.a2);
        if (delta > 1e-9 && delta < room - 1e-9 && delta < bestD) bestD = delta;
      }
    }
    if (!isFinite(bestD)) return null;
    return atStart ? fresh(ent, { a1: normA(ent.a1 - bestD) }, true) : fresh(ent, { a2: normA(ent.a2 + bestD) }, true);
  }
  return null;
}

// ---------------------------------------------------------------- corners (fillet / chamfer)

// Corner at X between rays X+u1*s and X+u2*s (u1,u2 unit, pointing to the parts that are kept).
// mode 'fillet' (a = radius) or 'chamfer' (a, b = distances along u1, u2).
// Returns { t1, t2, arc|null, pts:[corner points from ray 1 to ray 2] } or null if the rays are parallel.
function cornerAt(X, u1, u2, mode, a, b) {
  const cr = cross(u1, u2), cs = clamp(dot(u1, u2), -1, 1);
  if (Math.abs(cr) < 1e-12) return null;
  if (mode === 'chamfer') {
    const T1 = add(X, mulv(u1, a)), T2 = add(X, mulv(u2, b));
    return { t1: a, t2: b, arc: null, pts: a === 0 && b === 0 ? [X] : [T1, T2] };
  }
  const r = a;
  if (!(r > 0)) return { t1: 0, t2: 0, arc: null, pts: [X] };
  const th = Math.acos(cs) / 2; // half the included angle
  const t = r / Math.tan(th);
  const T1 = add(X, mulv(u1, t)), T2 = add(X, mulv(u2, t));
  const C = add(X, mulv(unit(add(u1, u2)), r / Math.sin(th)));
  let a1 = Math.atan2(T1[1] - C[1], T1[0] - C[0]), a2 = Math.atan2(T2[1] - C[1], T2[0] - C[0]);
  const fromT1 = normA(a2 - a1) <= Math.PI;
  if (!fromT1) [a1, a2] = [a2, a1];
  const sw = normA(a2 - a1);
  const n = Math.max(2, Math.ceil(sw / (Math.PI / 36) - 1e-6));
  const pts = [];
  for (let i = 0; i <= n; i++) pts.push(polar(C, r, a1 + (sw * i) / n));
  if (!fromT1) pts.reverse();
  pts[0] = T1; pts[pts.length - 1] = T2;
  return { t1: t, t2: t, arc: { type: 'arc', cx: C[0], cy: C[1], r, a1: normA(a1), a2: normA(a2) }, pts };
}

function lineCorner(l1, pick1, l2, pick2, mode, a, b) {
  const p1 = [l1.x1, l1.y1], q1 = [l1.x2, l1.y2], p2 = [l2.x1, l2.y1], q2 = [l2.x2, l2.y2];
  const x = lineLine(p1, q1, p2, q2);
  if (!x) return null;
  const X = x.pt;
  const side = (p, q, pick) => {
    const d = unit(sub(q, p));
    const s = dot(sub(pick, X), d);
    // keep the side of X the pick lies on; if picked at X keep the longer side
    const sg = Math.abs(s) > 1e-12 ? Math.sign(s) : (Math.abs(dot(sub(q, X), d)) >= Math.abs(dot(sub(p, X), d)) ? 1 : -1);
    const u = mulv(d, sg);
    const fp = dot(sub(p, X), u), fq = dot(sub(q, X), u);
    return { u, far: fp >= fq ? p : q, f: Math.max(fp, fq) };
  };
  const s1 = side(p1, q1, pick1), s2 = side(p2, q2, pick2);
  const k = cornerAt(X, s1.u, s2.u, mode, a, b);
  if (!k) return null;
  const tol = tolFor(X, p1, q1, p2, q2) * 1e3;
  if (s1.f < k.t1 - tol || s2.f < k.t2 - tol) return { tooBig: true };
  const T1 = k.pts[0], T2 = k.pts[k.pts.length - 1];
  const mk = (l, far, T) => (dist2(far, T) <= tol ? null : fresh(l, { x1: far[0], y1: far[1], x2: T[0], y2: T[1] }, true));
  const e1 = mk(l1, s1.far, T1), e2 = mk(l2, s2.far, T2);
  let join = null;
  if (k.arc) join = k.arc;
  else if (k.pts.length === 2 && dist2(T1, T2) > tol) join = { type: 'line', x1: T1[0], y1: T1[1], x2: T2[0], y2: T2[1] };
  return { e1, e2, join };
}

/** Fillet two lines with radius r (0 = sharp corner). Picks choose the kept side of each line.
 *  Returns { e1, e2, join } (e1/e2 keep their ids; null if the line vanished; join = arc or null),
 *  { tooBig:true } if the radius does not fit, or null for parallel lines. */
export function filletLines(l1, pick1, l2, pick2, r) { return lineCorner(l1, pick1, l2, pick2, 'fillet', r || 0); }

/** Chamfer two lines: d1 along the first, d2 along the second. Same result shape as filletLines (join = line). */
export function chamferLines(l1, pick1, l2, pick2, d1, d2) { return lineCorner(l1, pick1, l2, pick2, 'chamfer', d1 || 0, d2 ?? d1 ?? 0); }

function polyCorners(pl, mode, a, b) {
  const P = [];
  for (const p of pl.pts || []) if (!P.length || dist2(P[P.length - 1], p) > 0) P.push(p.slice());
  const closed = !!pl.closed && P.length > 2;
  if (closed && dist2(P[0], P[P.length - 1]) === 0) P.pop();
  const n = P.length;
  if (n < 3) return { ent: pl, count: 0 };
  const segLen = (i) => dist2(P[i], P[(i + 1) % n]);
  const used = new Array(n).fill(0); // length consumed on segment i (P[i]→P[i+1])
  const out = [];
  let count = 0;
  for (let i = 0; i < n; i++) {
    const interior = closed || (i > 0 && i < n - 1);
    if (!interior) { out.push(P[i]); continue; }
    const ip = (i - 1 + n) % n, inx = (i + 1) % n;
    if (BU.bulgeOf(P[ip]) || BU.bulgeOf(P[i])) { out.push(P[i]); continue; } // corners next to arc segments stay as they are
    const u1 = unit(sub(P[ip], P[i])), u2 = unit(sub(P[inx], P[i]));
    const k = cornerAt(P[i], u1, u2, mode, a, b);
    const tol = tolFor(P[i]) * 1e3;
    const fits = k && k.pts.length > 1 && used[ip] + k.t1 <= segLen(ip) + tol && used[i] + k.t2 <= segLen(i) + tol;
    if (!fits) { out.push(P[i]); continue; }
    used[ip] += k.t1; used[i] += k.t2;
    if (k.arc) { const T1 = k.pts[0], T2 = k.pts[k.pts.length - 1]; out.push([T1[0], T1[1], BU.bulgeFromTangent(T1, mulv(u1, -1), T2)], [T2[0], T2[1]]); }
    else out.push(...k.pts);
    count++;
  }
  const clean = [];
  for (const p of out) {
    if (!clean.length || dist2(clean[clean.length - 1], p) > tolFor(p) * 10) clean.push(p);
    else if (BU.bulgeOf(p)) { const q = clean[clean.length - 1]; clean[clean.length - 1] = [q[0], q[1], p[2]]; }
  }
  if (closed && clean.length > 1 && dist2(clean[0], clean[clean.length - 1]) <= tolFor(clean[0]) * 10) { const q = clean.pop(); if (BU.bulgeOf(q)) clean[0] = [clean[0][0], clean[0][1], q[2]]; }
  return { ent: fresh(pl, { pts: clean, closed }, true), count };
}

/** Fillet every corner of a polyline (each fillet is a true arc segment, a bulge). → { ent, count } */
export function filletPolyline(pl, r) { return r > 0 ? polyCorners(pl, 'fillet', r) : { ent: pl, count: 0 }; }
/** Chamfer every corner of a polyline. → { ent, count } */
export function chamferPolyline(pl, d1, d2) { return d1 > 0 || d2 > 0 ? polyCorners(pl, 'chamfer', d1 || 0, d2 ?? d1) : { ent: pl, count: 0 }; }

// ---------------------------------------------------------------- fillet / chamfer between lines, arcs and circles

// the full curve under an object: {k:'s', p, q} (infinite line) or {k:'a', c, r}
function carrier(e) {
  if (e.type === 'line') return { k: 's', p: [e.x1, e.y1], q: [e.x2, e.y2] };
  if (e.type === 'arc' || e.type === 'circle') return { k: 'a', c: [e.cx, e.cy], r: e.r };
  return null;
}
function footOn(C, x) {
  if (C.k === 's') { const d = sub(C.q, C.p); return add(C.p, mulv(d, dot(sub(x, C.p), d) / dot(d, d))); }
  return add(C.c, mulv(unit(sub(x, C.c)), C.r));
}
function meetAll(A, B) {
  const t = tolFor(A.p || A.c, B.p || B.c);
  if (A.k === 's' && B.k === 's') { const x = lineLine(A.p, A.q, B.p, B.q); return x ? [x.pt] : []; }
  if (A.k === 's') return lineCirc(A.p, A.q, B.c, B.r, t).map((x) => x.pt);
  if (B.k === 's') return lineCirc(B.p, B.q, A.c, A.r, t).map((x) => x.pt);
  return circCirc(A.c, A.r, B.c, B.r, t);
}
function offsets(C, r) {
  if (C.k === 's') { const u = unit(sub(C.q, C.p)), n = mulv([-u[1], u[0]], r); return [{ k: 's', p: add(C.p, n), q: add(C.q, n) }, { k: 's', p: sub(C.p, n), q: sub(C.q, n) }]; }
  return [{ k: 'a', c: C.c, r: C.r + r }].concat(C.r - r > 1e-12 ? [{ k: 'a', c: C.c, r: C.r - r }] : []).concat(r - C.r > 1e-12 ? [{ k: 'a', c: C.c, r: r - C.r }] : []);
}
// shorten / lengthen e so it ends at T, keeping the part on the pick's side
function cutTo(e, T, pick) {
  if (e.type === 'circle') return e;
  if (e.type === 'line') {
    const p = [e.x1, e.y1], q = [e.x2, e.y2], d = unit(sub(q, p));
    if (dot(sub(pick, T), d) >= 0) return dist2(T, q) < 1e-12 ? null : fresh(e, { x1: T[0], y1: T[1] }, true);
    return dist2(T, p) < 1e-12 ? null : fresh(e, { x2: T[0], y2: T[1] }, true);
  }
  const c = [e.cx, e.cy], aT = normA(Math.atan2(T[1] - c[1], T[0] - c[0])), pk = nearest(e, pick), aP = Math.atan2(pk[1] - c[1], pk[0] - c[0]);
  const X1 = { a1: aT, a2: e.a2 }, X2 = { a1: e.a1, a2: aT };
  const has = (X) => angOn(aP, X.a1, X.a2, 0);
  const sw = (X) => sweepOf(X.a1, X.a2);
  let X;
  if (has(X1) && has(X2)) X = sw(X1) <= sw(X2) ? X1 : X2;
  else if (has(X1)) X = X1; else if (has(X2)) X = X2; else X = sw(X1) <= sw(X2) ? X1 : X2;
  if (sw(X) < 1e-9 || sw(X) > TAU - 1e-9) return null;
  return fresh(e, { a1: normA(X.a1), a2: normA(X.a2) }, true);
}
const pickScore = (TA, TB, p1, p2) => dist2(TA, p1) + dist2(TB, p2);
/** Fillet any two of line / arc / circle with radius r. trim false leaves the objects as they are.
 *  → { e1, e2, join } like filletLines, { tooBig:true } or null (no fillet possible). */
export function filletCurves(e1, pick1, e2, pick2, r, trim = true) {
  const A = carrier(e1), B = carrier(e2);
  if (!A || !B) return null;
  if (e1.type === 'line' && e2.type === 'line' && trim) return filletLines(e1, pick1, e2, pick2, r);
  let best = null;
  if (!(r > 0)) {
    for (const X of meetAll(A, B)) { const s = pickScore(X, X, pick1, pick2); if (!best || s < best.s) best = { s, TA: X, TB: X }; }
    if (!best) return null;
  } else {
    for (const OA of offsets(A, r)) for (const OB of offsets(B, r)) for (const C of meetAll(OA, OB)) {
      const TA = footOn(A, C), TB = footOn(B, C);
      if (Math.abs(dist2(TA, C) - r) > r * 1e-6 + 1e-9 || Math.abs(dist2(TB, C) - r) > r * 1e-6 + 1e-9) continue;
      const s = pickScore(TA, TB, pick1, pick2);
      if (!best || s < best.s) best = { s, TA, TB, C };
    }
    if (!best) return { tooBig: true };
  }
  const out = { e1: e1, e2: e2, join: null };
  if (trim) { out.e1 = cutTo(e1, best.TA, pick1); out.e2 = cutTo(e2, best.TB, pick2); }
  if (best.C) {
    let a1 = Math.atan2(best.TA[1] - best.C[1], best.TA[0] - best.C[0]), a2 = Math.atan2(best.TB[1] - best.C[1], best.TB[0] - best.C[0]);
    if (normA(a2 - a1) > Math.PI) [a1, a2] = [a2, a1];
    out.join = { type: 'arc', cx: best.C[0], cy: best.C[1], r, a1: normA(a1), a2: normA(a2) };
  }
  return out;
}
// point at distance d from X along curve C toward the pick
function along(C, X, d, pick) {
  if (C.k === 's') { const u = unit(sub(C.q, C.p)), s = dot(sub(pick, X), u) >= 0 ? 1 : -1; return add(X, mulv(u, d * s)); }
  const a = Math.atan2(X[1] - C.c[1], X[0] - C.c[0]), ap = Math.atan2(pick[1] - C.c[1], pick[0] - C.c[0]);
  const s = normA(ap - a) <= Math.PI ? 1 : -1;
  return polar(C.c, C.r, a + (s * d) / C.r);
}
/** Chamfer any two of line / arc / circle: d1, d2 measured along each curve from where they meet. Same result shape. */
export function chamferCurves(e1, pick1, e2, pick2, d1, d2, trim = true) {
  if (e1.type === 'line' && e2.type === 'line' && trim) return chamferLines(e1, pick1, e2, pick2, d1, d2);
  const A = carrier(e1), B = carrier(e2);
  if (!A || !B) return null;
  let X = null, bs = Infinity;
  for (const x of meetAll(A, B)) { const s = pickScore(x, x, pick1, pick2); if (s < bs) { bs = s; X = x; } }
  if (!X) return null;
  const TA = d1 > 0 ? along(A, X, d1, pick1) : X, TB = d2 > 0 ? along(B, X, d2, pick2) : X;
  const out = { e1, e2, join: null };
  if (trim) { out.e1 = cutTo(e1, TA, pick1); out.e2 = cutTo(e2, TB, pick2); }
  if (dist2(TA, TB) > 1e-12) out.join = { type: 'line', x1: TA[0], y1: TA[1], x2: TB[0], y2: TB[1] };
  return out;
}

// ---------------------------------------------------------------- break

/** Remove the part of a line/arc/circle/polyline between p1 and p2 (nearest points on the entity).
 *  Circles and closed polylines lose the part running forward (CCW / vertex order) from p1 to p2.
 *  p1 == p2 splits an open object in two. Returns the replacement entities (first keeps the id). */
export function breakEnt(ent, p1, p2) {
  const model = paramModel(ent);
  if (!model || !model.prims.length) return [ent];
  const par = (pt) => {
    let best = model.prims[0], bd = Infinity;
    for (const pr of model.prims) { const d = dist2(primNearest(pr, pt), pt); if (d < bd) { bd = d; best = pr; } }
    return model.param(best, primNearest(best, pt));
  };
  const L = model.L, pe = 1e-9 * Math.max(1, L);
  let u0 = par(p1), u1 = par(p2 || p1);
  if (!model.cyclic) {
    if (u0 > u1) [u0, u1] = [u1, u0];
    const out = [];
    if (u0 > pe) out.push(piece(ent, model, 0, u0, true));
    if (u1 < L - pe) out.push(piece(ent, model, u1, L, !out.length));
    return out;
  }
  if (Math.abs(u1 - u0) <= pe) return [ent]; // a closed object cannot be broken at a single point
  let e = u0;
  if (e <= u1) e += L;
  return [piece(ent, model, u1, e, true)];
}

// ---------------------------------------------------------------- join

function endsOf(e) {
  if (e.type === 'line') return [[e.x1, e.y1], [e.x2, e.y2]];
  if (e.type === 'arc') { const c = [e.cx, e.cy], sw = sweepOf(e.a1, e.a2), s = polar(c, e.r, e.a1); return [[s[0], s[1], BU.angleBulge(sw)], polar(c, e.r, e.a1 + sw)]; }
  if (e.type === 'polyline' && !e.closed && (e.pts || []).length >= 2) return e.pts.map((p) => p.slice());
  return null;
}
const revB = (pts) => BU.reversePts(pts, false);

/** Chain touching lines and open polylines (end to end, within tol) into polylines.
 *  Returns [{ pts, closed, ids }] — only chains made of two or more objects. */
export function joinChains(ents, tol = 1e-6) {
  const items = ents.map((e) => ({ id: e.id, pts: endsOf(e) })).filter((x) => x.pts);
  const usedSet = new Set();
  const same = (a, b) => dist2(a, b) <= tol;
  const chains = [];
  for (const start of items) {
    if (usedSet.has(start.id)) continue;
    usedSet.add(start.id);
    let pts = start.pts.slice();
    const ids = [start.id];
    for (let grown = true; grown;) {
      grown = false;
      for (const it of items) {
        if (usedSet.has(it.id)) continue;
        const h = pts[0], t = pts[pts.length - 1], a = it.pts[0], b = it.pts[it.pts.length - 1];
        if (same(h, t) && pts.length > 2) break;
        let add2 = null;
        const tailTo = (Q) => { const T = pts[pts.length - 1], b0 = BU.bulgeOf(Q[0]); pts = pts.slice(0, -1).concat([b0 ? [T[0], T[1], b0] : [T[0], T[1]]], Q.slice(1)); };
        const headFrom = (Q) => { pts = Q.slice(0, -1).concat(pts); };
        if (same(t, a)) add2 = () => tailTo(it.pts);
        else if (same(t, b)) add2 = () => tailTo(revB(it.pts));
        else if (same(h, b)) add2 = () => headFrom(it.pts);
        else if (same(h, a)) add2 = () => headFrom(revB(it.pts));
        if (add2) { add2(); usedSet.add(it.id); ids.push(it.id); grown = true; }
      }
    }
    if (ids.length < 2) continue;
    let closed = false;
    if ((pts.length > 3 || pts.some((p) => BU.bulgeOf(p))) && pts.length > 2 && same(pts[0], pts[pts.length - 1])) { pts.pop(); closed = true; }
    chains.push({ pts, closed, ids });
  }
  return chains;
}

// ---------------------------------------------------------------- shapes

/** Regular polygon vertices. inscribed: vertices lie on radius r, first vertex at angle a;
 *  circumscribed: edge midpoints lie on r, first edge midpoint at angle a. */
export function polygonPts(n, c, r, inscribed = true, a = 0) {
  n = Math.max(3, Math.round(n));
  const R = inscribed ? r : r / Math.cos(Math.PI / n);
  const a0 = inscribed ? a : a + Math.PI / n;
  const out = [];
  for (let i = 0; i < n; i++) out.push(polar(c, R, a0 + (TAU * i) / n));
  return out;
}

/** Regular polygon from one edge p1→p2 (polygon lies to the left of the edge). */
export function polygonFromEdge(n, p1, p2) {
  n = Math.max(3, Math.round(n));
  const out = [p1.slice()];
  let d = sub(p2, p1), p = p2.slice();
  const ext = TAU / n;
  for (let i = 1; i < n; i++) {
    out.push(p);
    const c = Math.cos(ext), s = Math.sin(ext);
    d = [d[0] * c - d[1] * s, d[0] * s + d[1] * c];
    p = add(p, d);
  }
  return out;
}

/** Ellipse as closed-polyline points: center c, major-axis end vector v (from c), minor semi-axis b. */
export function ellipsePts(c, v, b, n = 64) {
  const a = len(v), u = unit(v), w = [-u[1], u[0]];
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = (TAU * i) / n, x = a * Math.cos(t), y = b * Math.sin(t);
    out.push([c[0] + u[0] * x + w[0] * y, c[1] + u[1] * x + w[1] * y]);
  }
  return out;
}

// ---------------------------------------------------------------- stretch

/** Stretch: entities fully inside rect r=[minx,miny,maxx,maxy] move by (dx,dy); for the rest, line ends,
 *  polyline vertices, arc ends and dim points inside r move; circles/text/inserts move if their anchor is inside.
 *  Returns the changed entity (same id) or null if unaffected. */
export function stretch(ent, r, dx, dy, doc) {
  const inR = (p) => p[0] >= r[0] && p[0] <= r[2] && p[1] >= r[1] && p[1] <= r[3];
  const mv = (p) => (inR(p) ? [p[0] + dx, p[1] + dy] : p);
  let bb = null; try { bb = bbox(ent, doc); } catch { /* */ }
  if (bb && bb[0] >= r[0] && bb[1] >= r[1] && bb[2] <= r[2] && bb[3] <= r[3]) return transform(ent, matTranslate(dx, dy));
  switch (ent.type) {
    case 'line': {
      const a = [ent.x1, ent.y1], b = [ent.x2, ent.y2];
      if (!inR(a) && !inR(b)) return null;
      const A = mv(a), B = mv(b);
      return fresh(ent, { x1: A[0], y1: A[1], x2: B[0], y2: B[1] }, true);
    }
    case 'mline': case 'wipeout': case 'solid': {
      if (!(ent.pts || []).some(inR)) return null;
      return fresh(ent, { pts: ent.pts.map((p) => mv(p).slice()) }, true);
    }
    case 'polyline': {
      const src = ent.spline && (ent.spline.cv ? ent.spline.ctrl : ent.spline.fit);
      if (Array.isArray(src) && src.some(inR)) {
        const sp = rebuildSpline(ent.spline, src.map((p) => mv(p).slice()));
        if (sp) return fresh(ent, sp, true);
      }
      if (!(ent.pts || []).some(inR)) return null;
      const n = fresh(ent, { pts: ent.pts.map((p) => mv(p).slice()) }, true); delete n.spline; return n;
    }
    case 'arc': {
      const c = [ent.cx, ent.cy], s = polar(c, ent.r, ent.a1), e = polar(c, ent.r, ent.a2);
      const si = inR(s), ei = inR(e);
      if (!si && !ei) return null;
      if (si && ei) return transform(ent, matTranslate(dx, dy));
      const m = polar(c, ent.r, ent.a1 + sweepOf(ent.a1, ent.a2) / 2);
      const S = mv(s), E = mv(e);
      const k = circle3(S, m, E);
      if (!k) return fresh(ent, {}, true);
      let a1 = Math.atan2(S[1] - k.c[1], S[0] - k.c[0]), a2 = Math.atan2(E[1] - k.c[1], E[0] - k.c[0]);
      const am = Math.atan2(m[1] - k.c[1], m[0] - k.c[0]);
      if (!(normA(am - a1) < normA(a2 - a1))) [a1, a2] = [a2, a1];
      return fresh(ent, { cx: k.c[0], cy: k.c[1], r: k.r, a1: normA(a1), a2: normA(a2) }, true);
    }
    case 'dim': {
      const ps = ['p1', 'p2', 'p3', 'c', 'tp'].filter((k) => ent[k] && inR(ent[k]));
      if (!ps.length) return null;
      const patch = {};
      for (const k of ps) patch[k] = mv(ent[k]).slice();
      return fresh(ent, patch, true);
    }
    case 'circle': case 'ellipse': return inR([ent.cx, ent.cy]) ? transform(ent, matTranslate(dx, dy)) : null;
    case 'text': case 'insert': case 'mtext': case 'attdef': case 'point': case 'table': case 'xline': case 'ray': return inR([ent.x, ent.y]) ? transform(ent, matTranslate(dx, dy)) : null;
    case 'mleader': {
      const P = ent.pts || [];
      if (!P.some((p) => inR(p))) return null;
      return fresh(ent, { pts: P.map((p) => (inR(p) ? mv(p).slice() : p.slice())) }, true);
    }
    default: return null;
  }
}
function circle3(a, b, c) {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-12) return null;
  const A = dot(a, a), B = dot(b, b), C = dot(c, c);
  const ux = (A * (b[1] - c[1]) + B * (c[1] - a[1]) + C * (a[1] - b[1])) / d;
  const uy = (A * (c[0] - b[0]) + B * (a[0] - c[0]) + C * (b[0] - a[0])) / d;
  return { c: [ux, uy], r: dist2(a, [ux, uy]) };
}
