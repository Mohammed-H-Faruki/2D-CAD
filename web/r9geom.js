// 2DCAD — round 9 geometry (pure, no DOM): areas and mass properties, ALIGN, REVERSE, PEDIT curve fitting,
// multilines, regions and their booleans, raster images, wipeouts and the UCS. Imports only hatch.js.
import * as BU from './bulge.js';
import { pointInLoops } from './hatch.js';

const TAU = Math.PI * 2;
const hyp = Math.hypot;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const mul = (a, k) => [a[0] * k, a[1] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const crs = (a, b) => a[0] * b[1] - a[1] * b[0];
const unit = (v) => { const L = hyp(v[0], v[1]); return L > 1e-300 ? [v[0] / L, v[1] / L] : [1, 0]; };
const sweep = (a1, a2) => { let s = (a2 - a1) % TAU; if (s <= 1e-12) s += TAU; return s; };

// ---------------------------------------------------------------- polygons
export function polyArea(P) { let a = 0; for (let i = 0, n = P.length; i < n; i++) { const p = P[i], q = P[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; }
export function polyPerimeter(P, closed = true) { let s = 0; const n = P.length; for (let i = 0; i < (closed ? n : n - 1); i++) { const p = P[i], q = P[(i + 1) % n]; s += hyp(q[0] - p[0], q[1] - p[1]); } return s; }
export function circlePts(c, r, n = 128) { const o = []; for (let i = 0; i < n; i++) { const a = (i / n) * TAU; o.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]); } return o; }
export function arcPts(c, r, a1, a2, n) { const s = sweep(a1, a2), k = n || Math.max(4, Math.ceil(s / (TAU / 96))), o = []; for (let i = 0; i <= k; i++) { const a = a1 + (s * i) / k; o.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]); } return o; }

/** Raw moments of one polygon (signed by its winding): A, Sx = ∫x, Sy = ∫y, Ixx = ∫y², Iyy = ∫x², Ixy = ∫xy. */
function polyMoments(P) {
  let A = 0, Sx = 0, Sy = 0, Ixx = 0, Iyy = 0, Ixy = 0;
  for (let i = 0, n = P.length; i < n; i++) {
    const [x0, y0] = P[i], [x1, y1] = P[(i + 1) % n];
    const k = x0 * y1 - x1 * y0;
    A += k; Sx += (x0 + x1) * k; Sy += (y0 + y1) * k;
    Ixx += (y0 * y0 + y0 * y1 + y1 * y1) * k; Iyy += (x0 * x0 + x0 * x1 + x1 * x1) * k;
    Ixy += (x0 * y1 + 2 * x0 * y0 + 2 * x1 * y1 + x1 * y0) * k;
  }
  return { A: A / 2, Sx: Sx / 6, Sy: Sy / 6, Ixx: Ixx / 12, Iyy: Iyy / 12, Ixy: Ixy / 24 };
}

/** Loops filled even-odd: each loop's sign comes from how deeply it nests. */
function loopSigns(loops) {
  return loops.map((L, i) => { let d = 0; for (let j = 0; j < loops.length; j++) if (j !== i && L.length && pointInLoops([loops[j]], L[0])) d++; return d % 2 ? -1 : 1; });
}

/**
 * Mass properties of a closed shape given as loops (even-odd) → { area, perimeter, bbox, centroid, Ixx, Iyy, Ixy
 * (about the origin), Icx, Icy, Icxy (about the centroid), kx, ky (radii of gyration), I1, I2 (principal, about the centroid) }.
 */
export function massProps(loops, opts = {}) {
  loops = (loops || []).filter((L) => L && L.length >= 3);
  const sg = loopSigns(loops);
  const m = { A: 0, Sx: 0, Sy: 0, Ixx: 0, Iyy: 0, Ixy: 0 };
  let per = 0, bb = [Infinity, Infinity, -Infinity, -Infinity];
  loops.forEach((L, i) => {
    const q = polyMoments(L), s = Math.sign(q.A) * sg[i];
    for (const k of Object.keys(m)) m[k] += q[k] * s;
    per += polyPerimeter(L, true);
    for (const p of L) bb = [Math.min(bb[0], p[0]), Math.min(bb[1], p[1]), Math.max(bb[2], p[0]), Math.max(bb[3], p[1])];
  });
  if (opts.perimeter != null) per = opts.perimeter;
  const A = m.A;
  const cx = A ? m.Sx / A : 0, cy = A ? m.Sy / A : 0;
  const Icx = m.Ixx - A * cy * cy, Icy = m.Iyy - A * cx * cx, Icxy = m.Ixy - A * cx * cy;
  const avg = (Icx + Icy) / 2, rad = Math.sqrt(((Icx - Icy) / 2) ** 2 + Icxy * Icxy);
  return {
    area: A, perimeter: per, bbox: bb, centroid: [cx, cy], Ixx: m.Ixx, Iyy: m.Iyy, Ixy: m.Ixy, Icx, Icy, Icxy,
    kx: A > 0 ? Math.sqrt(Math.abs(m.Ixx / A)) : 0, ky: A > 0 ? Math.sqrt(Math.abs(m.Iyy / A)) : 0, I1: avg + rad, I2: avg - rad,
    principalAngle: 0.5 * Math.atan2(-2 * Icxy, Icx - Icy),
  };
}

/**
 * The closed outline of an object for AREA / MASSPROP / REGION: { loops, area, perimeter, closed, label } or null.
 * Circles are exact; open polylines are closed with a straight line (as AREA does) and report their length.
 */
export function shapeOf(e) {
  if (!e) return null;
  switch (e.type) {
    case 'circle': {
      const loops = [circlePts([e.cx, e.cy], e.r, 256)];
      return { loops, area: Math.PI * e.r * e.r, perimeter: TAU * e.r, closed: true, label: 'Circumference', exact: { c: [e.cx, e.cy], r: e.r } };
    }
    case 'arc': {
      const pts = arcPts([e.cx, e.cy], e.r, e.a1, e.a2, 128);
      const s = sweep(e.a1, e.a2);
      return { loops: [pts], area: Math.abs(e.r * e.r * (s - Math.sin(s)) / 2), perimeter: e.r * s, closed: false, label: 'Length' };
    }
    case 'ellipse': {
      const A = BU.ellAxes(e), full = BU.ellFull(e), sw = BU.ellSweep(e), pts = BU.ellFlat(e, 256);
      let per = 0; for (let i = 0; i < pts.length - (full ? 0 : 1); i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; per += hyp(q[0] - p[0], q[1] - p[1]); }
      return full ? { loops: [pts], area: Math.PI * A.a * A.b, perimeter: per, closed: true, label: 'Perimeter' }
        : { loops: [pts], area: (A.a * A.b / 2) * (sw - Math.sin(sw)), perimeter: per, closed: false, label: 'Length' };
    }
    case 'polyline': if (BU.hasBulges(e)) {
      const P = e.pts || [], closed = !!e.closed, n = closed ? P.length : P.length - 1;
      let per = 0; for (let i = 0; i < n; i++) per += BU.segLength(P[i], P[(i + 1) % P.length], BU.bulgeOf(P[i]));
      const Q = closed ? P : P.map((p, i) => (i === P.length - 1 ? [p[0], p[1]] : p));
      return { loops: [BU.flatPts(P, true)], area: Math.abs(BU.polyArea(Q)), perimeter: per, closed, label: closed ? 'Perimeter' : 'Length' };
    } // fall through
    case 'wipeout': case 'solid': {
      const P = e.pts || []; if (P.length < 3) return P.length === 2 ? { loops: [], area: 0, perimeter: polyPerimeter(P, false), closed: false, label: 'Length' } : null;
      const closed = e.type === 'wipeout' || e.type === 'solid' || !!e.closed;
      return { loops: [P], area: Math.abs(polyArea(P)), perimeter: polyPerimeter(P, closed), closed, label: closed ? 'Perimeter' : 'Length' };
    }
    case 'region': case 'hatch': {
      const loops = (e.loops || []).filter((L) => L.length >= 3);
      const sg = loopSigns(loops);
      const area = Math.abs(loops.reduce((s, L, i) => s + Math.abs(polyArea(L)) * sg[i], 0));
      return { loops, area, perimeter: loops.reduce((s, L) => s + polyPerimeter(L, true), 0), closed: true, label: 'Perimeter' };
    }
    case 'image': { const L = imageOutline(e); return { loops: [L], area: Math.abs(polyArea(L)), perimeter: polyPerimeter(L, true), closed: true, label: 'Perimeter' }; }
    default: return null;
  }
}

// ---------------------------------------------------------------- ALIGN, REVERSE
/**
 * ALIGN: matrix taking source point s1 to d1 and (with a second pair) the direction s1→s2 onto d1→d2,
 * scaled so |s1s2| becomes |d1d2| when scale is true. Returns a 2x3 affine [a,b,c,d,e,f].
 */
export function alignMatrix(s1, d1, s2, d2, scale = false) {
  let th = 0, k = 1;
  if (s2 && d2) {
    const u = sub(s2, s1), v = sub(d2, d1);
    th = Math.atan2(v[1], v[0]) - Math.atan2(u[1], u[0]);
    if (scale) { const Lu = hyp(u[0], u[1]); k = Lu > 1e-12 ? hyp(v[0], v[1]) / Lu : 1; }
  }
  const c = Math.cos(th) * k, s = Math.sin(th) * k;
  return [c, s, -s, c, d1[0] - (c * s1[0] - s * s1[1]), d1[1] - (s * s1[0] + c * s1[1])];
}

/** REVERSE: the same object with its direction flipped (lines, polylines, splines, multilines, wipeouts); null if it has none. */
export function reverseEnt(e) {
  switch (e.type) {
    case 'line': return { ...e, x1: e.x2, y1: e.y2, x2: e.x1, y2: e.y1 };
    case 'polyline': case 'mline': {
      if (e.type === 'polyline' && BU.hasBulges(e) && !e.pfit && !e.spline) {
        const N = (e.pts || []).length, n = { ...e, pts: BU.reversePts(e.pts, !!e.closed) };
        if (Array.isArray(e.widths)) n.widths = e.closed ? e.widths.map((_, k) => { const w = e.widths[(N - k - 1 + N) % N] || [0, 0]; return [w[1], w[0]]; }) : e.widths.slice().reverse().map(([a, b]) => [b, a]);
        return n;
      }
      const n = { ...e, pts: (e.pts || []).map((p) => p.slice()).reverse() };
      if (e.pfit) n.pfit = { ...e.pfit, verts: e.pfit.verts.map((p) => p.slice()).reverse() };
      if (e.spline) { n.spline = { ...e.spline }; if (e.spline.fit) n.spline.fit = e.spline.fit.map((p) => p.slice()).reverse(); if (e.spline.ctrl) n.spline.ctrl = e.spline.ctrl.map((p) => p.slice()).reverse(); delete n.spline.knots; if (n.spline.ctrl && !e.spline.cv) delete n.spline.ctrl; }
      if (Array.isArray(e.widths)) n.widths = e.widths.slice().reverse().map(([a, b]) => [b, a]);
      return n;
    }
    default: return null;
  }
}

// ---------------------------------------------------------------- PEDIT curve fitting
const dedupe = (P) => P.filter((p, i) => i === 0 || hyp(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) > 1e-12);
/** Smooth curve through every vertex (PEDIT Fit): a pair of true arcs (bulges) between each two vertices, tangent
 *  where they meet; the tangent at a vertex runs parallel to the line joining its neighbours. */
export function fitPts(verts, closed) {
  const P = dedupe(verts).map((p) => [p[0], p[1]]); const n = P.length; if (n < 3) return P;
  const U = (v) => { const l = hyp(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };
  const T = P.map((p, i) => {
    if (closed || (i > 0 && i < n - 1)) return U(sub(P[(i + 1) % n], P[(i - 1 + n) % n]));
    const [a, b, t2] = i === 0 ? [P[0], P[1], U(sub(P[2], P[0]))] : [P[n - 1], P[n - 2], U(sub(P[n - 3], P[n - 1]))];
    const c = U(sub(b, a)), k = 2 * (c[0] * t2[0] + c[1] * t2[1]); // reflect the neighbour's tangent about the chord
    const t = U([k * c[0] - t2[0], k * c[1] - t2[1]]);
    return i === 0 ? t : [-t[0], -t[1]];
  });
  const out = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p0 = P[i], p1 = P[(i + 1) % n], t0 = T[i], t1 = T[(i + 1) % n], v = sub(p1, p0);
    const tt = [t0[0] + t1[0], t0[1] + t1[1]], vt = v[0] * tt[0] + v[1] * tt[1], vv = v[0] * v[0] + v[1] * v[1], c = 2 * (1 - (t0[0] * t1[0] + t0[1] * t1[1]));
    const d = Math.abs(c) < 1e-9 ? vv / (2 * vt || 1) : (-vt + Math.sqrt(vt * vt + c * vv)) / c;
    const J = [(p0[0] + d * t0[0] + p1[0] - d * t1[0]) / 2, (p0[1] + d * t0[1] + p1[1] - d * t1[1]) / 2];
    out.push([p0[0], p0[1], BU.bulgeFromTangent(p0, t0, J)], [J[0], J[1], -BU.bulgeFromTangent(p1, [-t1[0], -t1[1]], J)]);
  }
  if (!closed) out.push(P[n - 1].slice());
  return out.map((p) => (p[2] && Math.abs(p[2]) > 1e-12 ? p : [p[0], p[1]]));
}
/** Spline frame (PEDIT Spline): uniform cubic B-spline with the vertices as its frame; open ends are clamped. */
export function splineFramePts(verts, closed, seg = 8) {
  const P = dedupe(verts); const n = P.length; if (n < 3) return P.map((p) => p.slice());
  const Q = closed ? P : [P[0], P[0], ...P, P[n - 1], P[n - 1]];
  const m = Q.length, out = [];
  const spans = closed ? m : m - 3;
  for (let i = 0; i < spans; i++) {
    const a = Q[i % m], b = Q[(i + 1) % m], c = Q[(i + 2) % m], d = Q[(i + 3) % m];
    for (let k = 0; k < seg; k++) {
      const t = k / seg, t2 = t * t, t3 = t2 * t;
      const w0 = (1 - t) ** 3 / 6, w1 = (3 * t3 - 6 * t2 + 4) / 6, w2 = (-3 * t3 + 3 * t2 + 3 * t + 1) / 6, w3 = t3 / 6;
      out.push([a[0] * w0 + b[0] * w1 + c[0] * w2 + d[0] * w3, a[1] * w0 + b[1] * w1 + c[1] * w2 + d[1] * w3]);
    }
  }
  if (!closed) out.push(P[n - 1].slice());
  return out;
}

// ---------------------------------------------------------------- multilines
export const MLSTYLE_STD = { name: 'STANDARD', desc: '', elements: [{ offset: 0.5 }, { offset: -0.5 }], caps: false };
export function mlStyleOf(doc, name) {
  const all = (doc && doc.mlstyles) || {};
  const k = Object.keys(all).find((n) => n.toUpperCase() === String(name || 'STANDARD').toUpperCase());
  return k ? { name: k, ...all[k] } : MLSTYLE_STD;
}
/** Polyline offset to the left by d with mitred corners (miters capped at 4·d). */
export function offsetPts(P, closed, d) {
  const n = P.length; if (n < 2 || !d) return P.map((p) => p.slice());
  const nrm = (a, b) => { const u = unit(sub(b, a)); return [-u[1], u[0]]; };
  const out = [];
  for (let i = 0; i < n; i++) {
    const prev = i > 0 ? P[i - 1] : closed ? P[n - 1] : null, next = i < n - 1 ? P[i + 1] : closed ? P[0] : null;
    if (!prev) { out.push(add(P[i], mul(nrm(P[i], next), d))); continue; }
    if (!next) { out.push(add(P[i], mul(nrm(prev, P[i]), d))); continue; }
    const n1 = nrm(prev, P[i]), n2 = nrm(P[i], next), m = unit(add(n1, n2));
    const c = dot(m, n1);
    out.push(add(P[i], mul(m, c > 0.25 ? d / c : d * 4)));
  }
  return out;
}
/** Offset of the multiline's own center line from its vertices for a justification. */
export function mlJustShift(st, just) {
  const offs = st.elements.map((x) => x.offset);
  if (just === 'top') return -Math.max(...offs);
  if (just === 'bottom') return -Math.min(...offs);
  return 0;
}
/** A multiline as plain objects: one polyline per element (+ end caps when the style has them). */
export function mlineEnts(e, doc) {
  const st = mlStyleOf(doc, e.style);
  const k = e.scale ?? 1, P = e.pts || [];
  if (P.length < 2) return [];
  const sh = mlJustShift(st, e.just);
  const lines = st.elements.map((el) => ({ type: 'polyline', pts: offsetPts(P, !!e.closed, (el.offset + sh) * k), closed: !!e.closed, layer: e.layer, color: el.color ?? e.color, ...(el.ltype ? { ltype: el.ltype } : {}) }));
  if (st.caps && !e.closed && lines.length > 1) {
    const a = lines[0].pts, b = lines[lines.length - 1].pts;
    lines.push({ type: 'line', x1: a[0][0], y1: a[0][1], x2: b[0][0], y2: b[0][1], layer: e.layer, color: e.color });
    lines.push({ type: 'line', x1: a.at(-1)[0], y1: a.at(-1)[1], x2: b.at(-1)[0], y2: b.at(-1)[1], layer: e.layer, color: e.color });
  }
  return lines;
}
/** The band a multiline covers, as one polygon (outer element forward, inner element back). */
export function mlineBand(e, doc) {
  const st = mlStyleOf(doc, e.style), k = e.scale ?? 1, sh = mlJustShift(st, e.just);
  const offs = st.elements.map((x) => (x.offset + sh) * k);
  const hi = Math.max(...offs), lo = Math.min(...offs);
  return [...offsetPts(e.pts, false, hi), ...offsetPts(e.pts, false, lo).reverse()];
}

// ---------------------------------------------------------------- segments against polygons
function segHits(a, b, L) {
  const ts = [];
  const d = sub(b, a);
  for (let i = 0; i < L.length; i++) {
    const p = L[i], q = L[(i + 1) % L.length], e = sub(q, p);
    const den = crs(d, e); if (Math.abs(den) < 1e-15) continue;
    const w = sub(p, a), t = crs(w, e) / den, u = crs(w, d) / den;
    if (t > 1e-9 && t < 1 - 1e-9 && u >= -1e-12 && u <= 1 + 1e-12) ts.push(t);
  }
  return ts;
}
/** Pieces of segment a-b that lie outside (keepInside false) or inside the polygon. */
export function cutSegment(a, b, poly, keepInside = false) {
  const ts = [0, ...segHits(a, b, poly).sort((x, y) => x - y), 1];
  const out = [];
  for (let i = 0; i < ts.length - 1; i++) {
    if (ts[i + 1] - ts[i] < 1e-12) continue;
    const m = add(a, mul(sub(b, a), (ts[i] + ts[i + 1]) / 2));
    if (pointInLoops([poly], m) === keepInside) out.push([add(a, mul(sub(b, a), ts[i])), add(a, mul(sub(b, a), ts[i + 1]))]);
  }
  // merge touching pieces
  const merged = [];
  for (const s of out) { const l = merged[merged.length - 1]; if (l && hyp(l[1][0] - s[0][0], l[1][1] - s[0][1]) < 1e-9) l[1] = s[1]; else merged.push(s); }
  return merged;
}

// ---------------------------------------------------------------- region booleans (edge classification)
function splitLoopEdges(A, others) {
  const out = [];
  for (const L of A) for (let i = 0; i < L.length; i++) {
    const a = L[i], b = L[(i + 1) % L.length];
    if (hyp(b[0] - a[0], b[1] - a[1]) < 1e-12) continue;
    let ts = [0, 1];
    for (const M of others) ts.push(...segHits(a, b, M));
    ts = [...new Set(ts.map((t) => +t.toFixed(12)))].sort((x, y) => x - y);
    for (let k = 0; k < ts.length - 1; k++) if (ts[k + 1] - ts[k] > 1e-12) out.push([add(a, mul(sub(b, a), ts[k])), add(a, mul(sub(b, a), ts[k + 1]))]);
  }
  return out;
}
/** Orient every loop so filled area is on the left (outer CCW, holes CW). */
function orient(loops) {
  const sg = loopSigns(loops);
  return loops.map((L, i) => ((polyArea(L) > 0) === (sg[i] > 0) ? L : L.slice().reverse()));
}
function chainEdges(edges, tol) {
  const loops = [], used = new Array(edges.length).fill(false);
  const key = (p) => `${Math.round(p[0] / tol)},${Math.round(p[1] / tol)}`;
  const byStart = new Map();
  edges.forEach((e, i) => { const k = key(e[0]); if (!byStart.has(k)) byStart.set(k, []); byStart.get(k).push(i); });
  for (let i = 0; i < edges.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    const L = [edges[i][0]]; let cur = edges[i][1];
    const startK = key(edges[i][0]);
    for (let guard = 0; guard < edges.length + 2; guard++) {
      if (key(cur) === startK) break;
      L.push(cur);
      const cand = (byStart.get(key(cur)) || []).find((j) => !used[j]);
      if (cand == null) { L.length = 0; break; }
      used[cand] = true; cur = edges[cand][1];
    }
    if (L.length >= 3) loops.push(simplify(L));
  }
  return loops.filter((L) => L.length >= 3 && Math.abs(polyArea(L)) > 1e-12);
}
function simplify(L) { // drop vertices that sit on a straight run
  const out = [];
  for (let i = 0; i < L.length; i++) {
    const p = L[(i - 1 + L.length) % L.length], q = L[i], r = L[(i + 1) % L.length];
    if (Math.abs(crs(sub(q, p), sub(r, q))) > 1e-10 * (hyp(...sub(q, p)) + hyp(...sub(r, q)) + 1e-30) ** 2) out.push(q);
  }
  return out;
}
/** UNION / SUBTRACT / INTERSECT of two even-odd loop sets → loops. op: 'union' | 'subtract' | 'intersect'. */
export function regionBoolean(A, B, op) {
  A = orient(A.filter((L) => L.length >= 3)); B = orient(B.filter((L) => L.length >= 3));
  const ea = splitLoopEdges(A, B), eb = splitLoopEdges(B, A);
  const mid = (s) => [(s[0][0] + s[1][0]) / 2, (s[0][1] + s[1][1]) / 2];
  const inside = (loops, s) => pointInLoops(loops, mid(s));
  // an edge shared by both outlines: keep it once when both shapes are on the same side of it
  const onEdge = (loops, s) => { const m = mid(s), u = unit(sub(s[1], s[0])), n = [-u[1], u[0]], h = 1e-7 * (1 + Math.abs(m[0]) + Math.abs(m[1])); return pointInLoops(loops, add(m, mul(n, h))) !== pointInLoops(loops, sub(m, mul(n, h))); };
  const sameSide = (loops, s) => { const m = mid(s), u = unit(sub(s[1], s[0])), n = [-u[1], u[0]], h = 1e-7 * (1 + Math.abs(m[0]) + Math.abs(m[1])); return pointInLoops(loops, add(m, mul(n, h))); };
  const edges = [];
  for (const s of ea) {
    const shared = onEdge(B, s);
    if (shared) { const same = sameSide(B, s); if ((op === 'union' || op === 'intersect') && same) edges.push(s); if (op === 'subtract' && !same) edges.push(s); continue; }
    const inB = inside(B, s);
    if (op === 'union' && !inB) edges.push(s);
    if (op === 'subtract' && !inB) edges.push(s);
    if (op === 'intersect' && inB) edges.push(s);
  }
  for (const s of eb) {
    if (onEdge(A, s)) continue;
    const inA = inside(A, s);
    if (op === 'union' && !inA) edges.push(s);
    if (op === 'subtract' && inA) edges.push([s[1], s[0]]);
    if (op === 'intersect' && inA) edges.push(s);
  }
  let span = 1; for (const L of [...A, ...B]) for (const p of L) span = Math.max(span, Math.abs(p[0]), Math.abs(p[1]));
  return chainEdges(edges, span * 1e-9);
}

// ---------------------------------------------------------------- images and wipeouts
/** Corner of an image at normalized (s,t) in 0..1 (0,0 = insertion point, lower-left of the picture). */
export function imagePt(e, s, t) { return [e.x + e.u[0] * s + e.v[0] * t, e.y + e.u[1] * s + e.v[1] * t]; }
/** World outline of an image: its clip boundary, or the four corners. */
export function imageOutline(e) {
  const C = Array.isArray(e.clip) && e.clip.length >= 3 && e.clipOn !== false ? e.clip : [[0, 0], [1, 0], [1, 1], [0, 1]];
  return C.map(([s, t]) => imagePt(e, s, t));
}
/** World point → normalized image coordinates. */
export function imageLocal(e, p) {
  const det = crs(e.u, e.v) || 1e-300, w = sub(p, [e.x, e.y]);
  return [crs(w, e.v) / det, crs(e.u, w) / det];
}
/** A new image object placed with its lower-left at p, `width` drawing units across, rotated by rot. */
export function makeImage(src, pw, ph, p, width, rot = 0, extra = {}) {
  const c = Math.cos(rot), s = Math.sin(rot), h = width * (ph / (pw || 1));
  return { type: 'image', x: p[0], y: p[1], u: [c * width, s * width], v: [-s * h, c * h], src, pw, ph, ...extra };
}
/** Clip rectangle (two world corners) → normalized clip polygon, kept inside the picture. */
export function rectClip(e, a, b) {
  const pts = [a, [b[0], a[1]], b, [a[0], b[1]]].map((p) => imageLocal(e, p).map((v) => Math.max(0, Math.min(1, v))));
  return Math.abs(polyArea(pts)) > 1e-9 ? pts : null;
}
/** Polygon clip (world points) → normalized polygon. */
export function polyClip(e, pts) { const q = pts.map((p) => imageLocal(e, p)); return Math.abs(polyArea(q)) > 1e-9 ? q : null; }

/** Width and height of a PNG or JPEG from its bytes; null when unknown. */
export function imageSize(bytes) {
  const b = bytes;
  if (b[0] === 0x89 && b[1] === 0x50) return { kind: 'png', w: (b[16] << 24 | b[17] << 16 | b[18] << 8 | b[19]) >>> 0, h: (b[20] << 24 | b[21] << 16 | b[22] << 8 | b[23]) >>> 0, depth: b[24], color: b[25], interlace: b[28] };
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1], L = (b[i + 2] << 8) | b[i + 3];
      if ((m >= 0xc0 && m <= 0xc3) || (m >= 0xc5 && m <= 0xc7) || (m >= 0xc9 && m <= 0xcb) || (m >= 0xcd && m <= 0xcf)) return { kind: 'jpeg', h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8], comps: b[i + 9] };
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      i += 2 + L;
    }
  }
  return null;
}
/** Bytes of a base64 data URL (or null). */
export function dataUrlBytes(url) {
  const m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(String(url || ''));
  if (!m) return null;
  if (!m[2]) { const s = decodeURIComponent(m[3]); const o = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) o[i] = s.charCodeAt(i) & 255; return o; }
  const bin = typeof atob === 'function' ? atob(m[3]) : Buffer.from(m[3], 'base64').toString('binary');
  const o = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) o[i] = bin.charCodeAt(i);
  return o;
}
/**
 * The picture as a PDF image XObject: JPEG passes through (DCTDecode); 8-bit gray or RGB PNG passes its zlib data
 * through (FlateDecode with the PNG predictor). Anything else uses the JPEG copy taken when it was attached.
 * → { w, h, filter, colors, bytes (Uint8Array), parms? } or null.
 */
export function pdfImageData(e) {
  for (const src of [e.src, e.jpeg]) {
    const b = dataUrlBytes(src); if (!b) continue;
    const sz = imageSize(b); if (!sz) continue;
    if (sz.kind === 'jpeg') return { w: sz.w, h: sz.h, filter: 'DCTDecode', colors: sz.comps === 1 ? 1 : sz.comps === 4 ? 4 : 3, bytes: b };
    if (sz.kind === 'png' && sz.depth === 8 && sz.interlace === 0 && (sz.color === 0 || sz.color === 2)) {
      const parts = []; let i = 8, n = 0;
      while (i + 8 <= b.length) {
        const L = (b[i] << 24 | b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3]) >>> 0, t = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
        if (t === 'IDAT') { parts.push(b.subarray(i + 8, i + 8 + L)); n += L; }
        if (t === 'IEND') break;
        i += 12 + L;
      }
      const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
      const colors = sz.color === 2 ? 3 : 1;
      return { w: sz.w, h: sz.h, filter: 'FlateDecode', colors, bytes: out, parms: `<< /Predictor 15 /Colors ${colors} /BitsPerComponent 8 /Columns ${sz.w} >>` };
    }
  }
  return null;
}

// ---------------------------------------------------------------- UCS (2D: an origin and an angle)
export const isWorld = (u) => !u || ((!u.o || (u.o[0] === 0 && u.o[1] === 0)) && !u.a);
export function ucsToWorld(u, p) { if (isWorld(u)) return p.slice(); const c = Math.cos(u.a || 0), s = Math.sin(u.a || 0), o = u.o || [0, 0]; return [o[0] + c * p[0] - s * p[1], o[1] + s * p[0] + c * p[1]]; }
export function worldToUcs(u, p) { if (isWorld(u)) return p.slice(); const c = Math.cos(u.a || 0), s = Math.sin(u.a || 0), o = u.o || [0, 0], d = sub(p, o); return [c * d[0] + s * d[1], -s * d[0] + c * d[1]]; }
export function ucsVec(u, v) { if (isWorld(u)) return v.slice(); const c = Math.cos(u.a || 0), s = Math.sin(u.a || 0); return [c * v[0] - s * v[1], s * v[0] + c * v[1]]; }

// ---------------------------------------------------------------- BLEND (smooth curve between two open ends)
/** Cubic Hermite curve from point a (tangent ta) to b (tangent tb), as points. */
export function blendPts(a, ta, b, tb, n = 32) {
  const L = hyp(b[0] - a[0], b[1] - a[1]);
  const A = mul(unit(ta), L), B = mul(unit(tb), L), out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, t2 = t * t, t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
    out.push([h00 * a[0] + h10 * A[0] + h01 * b[0] + h11 * B[0], h00 * a[1] + h10 * A[1] + h01 * b[1] + h11 * B[1]]);
  }
  return out;
}

// ---------------------------------------------------------------- tiled model viewports (VPORTS)
/** Tile rectangles {x,y,w,h} (screen pixels, y down) for a configuration inside a W × H drawing area. */
export function tileRects(cfg, W, H) {
  const R = (x, y, w, h) => ({ x: Math.round(x), y: Math.round(y), w: Math.round(x + w) - Math.round(x), h: Math.round(y + h) - Math.round(y) });
  const w2 = W / 2, h2 = H / 2, w3 = W / 3, h3 = H / 3;
  switch (cfg) {
    case '2v': return [R(0, 0, w2, H), R(w2, 0, W - w2, H)];
    case '2h': return [R(0, 0, W, h2), R(0, h2, W, H - h2)];
    case '3r': return [R(0, 0, w2, h2), R(0, h2, w2, H - h2), R(w2, 0, W - w2, H)];
    case '3l': return [R(0, 0, w2, H), R(w2, 0, W - w2, h2), R(w2, h2, W - w2, H - h2)];
    case '3a': return [R(0, 0, W, h2), R(0, h2, w2, H - h2), R(w2, h2, W - w2, H - h2)];
    case '3b': return [R(0, 0, w2, h2), R(w2, 0, W - w2, h2), R(0, h2, W, H - h2)];
    case '3h': return [R(0, 0, W, h3), R(0, h3, W, h3), R(0, 2 * h3, W, H - 2 * h3)];
    case '3v': return [R(0, 0, w3, H), R(w3, 0, w3, H), R(2 * w3, 0, W - 2 * w3, H)];
    case '4': return [R(0, 0, w2, h2), R(w2, 0, W - w2, h2), R(0, h2, w2, H - h2), R(w2, h2, W - w2, H - h2)];
    default: return [R(0, 0, W, H)];
  }
}
export const TILE_LABELS = { single: 'Single', '2v': 'Two: Vertical', '2h': 'Two: Horizontal', '3r': 'Three: Right', '3l': 'Three: Left', '3a': 'Three: Above', '3b': 'Three: Below', '3h': 'Three: Horizontal', '3v': 'Three: Vertical', '4': 'Four: Equal' };
