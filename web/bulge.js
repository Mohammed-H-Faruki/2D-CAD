// 2DCAD — arc segments in polylines (bulges) and true ellipses. Pure, no imports.
// A polyline vertex may carry a bulge as its third value: [x, y, b]. The bulge belongs to the segment that starts
// at that vertex: b = tan(θ/4), θ = included angle, positive = counter-clockwise, 0 / absent = straight.
// Ellipse entity: { cx, cy, mx, my (major axis end, relative to the center), ratio (minor/major), a1, a2 }
// with a1 → a2 the parameter range (CCW, radians; 0..2π = whole ellipse). Point(t) = C + M·cos t + m·sin t, m = ratio·perp(M).

const TAU = Math.PI * 2;
const normA = (a) => { a %= TAU; if (a < 0) a += TAU; return a; };
const sweep = (a1, a2) => { const s = normA(a2 - a1); return s < 1e-12 ? TAU : s; };

export const bulgeOf = (p) => (p && p.length > 2 && isFinite(p[2]) ? p[2] : 0);
export const hasBulges = (ent) => !!(ent && Array.isArray(ent.pts) && ent.pts.some((p) => bulgeOf(p) !== 0));
/** Included angle of a bulge (signed). */
export const bulgeAngle = (b) => 4 * Math.atan(b);
export const angleBulge = (th) => Math.tan(th / 4);

/** Arc of a bulged segment p→q: { c, r, a1, a2 } as a CCW arc (a1→a2), th = signed included angle. Null if straight. */
export function bulgeArc(p, q, b) {
  if (!b) return null;
  const dx = q[0] - p[0], dy = q[1] - p[1], d = Math.hypot(dx, dy);
  if (d < 1e-12) return null;
  const th = bulgeAngle(b);
  const k = d / 2 / Math.tan(th / 2);
  const c = [(p[0] + q[0]) / 2 - (dy / d) * k, (p[1] + q[1]) / 2 + (dx / d) * k];
  const r = Math.hypot(p[0] - c[0], p[1] - c[1]);
  const ap = Math.atan2(p[1] - c[1], p[0] - c[0]), aq = Math.atan2(q[1] - c[1], q[0] - c[0]);
  return b > 0 ? { c, r, a1: normA(ap), a2: normA(aq), th } : { c, r, a1: normA(aq), a2: normA(ap), th };
}
/** Point at fraction t (0..1) along a segment, in travel direction. */
export function segPoint(p, q, b, t) {
  const A = bulgeArc(p, q, b);
  if (!A) return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  const a = Math.atan2(p[1] - A.c[1], p[0] - A.c[0]) + A.th * t;
  return [A.c[0] + A.r * Math.cos(a), A.c[1] + A.r * Math.sin(a)];
}
/** Fraction (0..1, clamped) of the point on the segment nearest pt. */
export function segParam(p, q, b, pt) {
  const A = bulgeArc(p, q, b);
  if (!A) {
    const dx = q[0] - p[0], dy = q[1] - p[1], L = dx * dx + dy * dy;
    return L > 0 ? Math.min(1, Math.max(0, ((pt[0] - p[0]) * dx + (pt[1] - p[1]) * dy) / L)) : 0;
  }
  const a = Math.atan2(pt[1] - A.c[1], pt[0] - A.c[0]), a0 = Math.atan2(p[1] - A.c[1], p[0] - A.c[0]);
  const sw = Math.abs(A.th);
  let o = A.th > 0 ? normA(a - a0) : normA(a0 - a);
  if (o > sw) o = o - sw < TAU - o ? sw : 0;
  return o / sw;
}
/** Bulge of the part of a segment between fractions t0 and t1. */
export const subBulge = (b, t0, t1) => (b ? Math.tan((bulgeAngle(b) * (t1 - t0)) / 4) : 0);
export function segLength(p, q, b) {
  const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (!b) return d;
  const th = Math.abs(bulgeAngle(b));
  return th < 1e-12 ? d : (d / 2 / Math.sin(th / 2)) * th;
}
/** Unit travel direction at fraction t. */
export function segTangent(p, q, b, t) {
  const A = bulgeArc(p, q, b);
  if (!A) { const d = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[0] - p[0]) / d, (q[1] - p[1]) / d]; }
  const a = Math.atan2(p[1] - A.c[1], p[0] - A.c[0]) + A.th * t, s = Math.sign(A.th);
  return [-Math.sin(a) * s, Math.cos(a) * s];
}
/** Bulge of the arc from p, leaving along dir, ending at q (PLINE Arc mode default). */
export function bulgeFromTangent(p, dir, q) {
  const v = [q[0] - p[0], q[1] - p[1]];
  const half = Math.atan2(dir[0] * v[1] - dir[1] * v[0], dir[0] * v[0] + dir[1] * v[1]);
  return angleBulge(2 * half);
}
/** Bulge of the arc p → m → q (through m). 0 if collinear. */
export function bulgeFrom3(p, m, q) {
  const u = [p[0] - m[0], p[1] - m[1]], v = [q[0] - m[0], q[1] - m[1]];
  const cr = (m[0] - p[0]) * (q[1] - m[1]) - (m[1] - p[1]) * (q[0] - m[0]);
  if (Math.abs(cr) < 1e-14) return 0;
  const al = Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v)))));
  return Math.tan((Math.PI - al) / 2) * (cr > 0 ? 1 : -1);
}
/** Bulge of the arc from p about center c to the point where the ray c→q meets it; ccw chooses the direction. Returns { b, end }. */
export function bulgeFromCentre(p, c, q, ccw = true) {
  const r = Math.hypot(p[0] - c[0], p[1] - c[1]);
  const a0 = Math.atan2(p[1] - c[1], p[0] - c[0]), a1 = Math.atan2(q[1] - c[1], q[0] - c[0]);
  let th = ccw ? normA(a1 - a0) : -normA(a0 - a1);
  if (Math.abs(th) < 1e-12) th = ccw ? TAU - 1e-9 : -(TAU - 1e-9);
  return { b: angleBulge(th), end: [c[0] + r * Math.cos(a0 + th), c[1] + r * Math.sin(a0 + th)] };
}
/** End point of an arc from p, tangent dir, with included angle th and radius r. */
export function arcEndFrom(p, dir, th, r) {
  const s = Math.sign(th) || 1, n = [-dir[1] * s, dir[0] * s];
  const c = [p[0] + n[0] * r, p[1] + n[1] * r];
  const a = Math.atan2(p[1] - c[1], p[0] - c[0]) + th;
  return [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];
}

/** Polyline points with arc segments sampled (about every step radians); no repeated closing point. */
export function flatPts(pts, closed, step = Math.PI / 36) {
  const P = pts || [];
  if (P.length < 2 || !P.some((p) => bulgeOf(p))) return P.map((p) => [p[0], p[1]]);
  const out = [[P[0][0], P[0][1]]];
  const n = closed ? P.length : P.length - 1;
  for (let i = 0; i < n; i++) {
    const p = P[i], q = P[(i + 1) % P.length], b = bulgeOf(p);
    if (b) {
      const k = Math.max(2, Math.ceil(Math.abs(bulgeAngle(b)) / step));
      for (let j = 1; j < k; j++) out.push(segPoint(p, q, b, j / k));
    }
    out.push([q[0], q[1]]);
  }
  if (closed) out.pop();
  return out;
}
/** Signed area of a closed polyline, arc segments included. */
export function polyArea(pts) {
  const P = pts || [];
  let a = 0;
  for (let i = 0; i < P.length; i++) {
    const p = P[i], q = P[(i + 1) % P.length];
    a += (p[0] * q[1] - q[0] * p[1]) / 2;
    const b = bulgeOf(p);
    if (b) { const th = bulgeAngle(b), d = Math.hypot(q[0] - p[0], q[1] - p[1]), r = d / 2 / Math.sin(Math.abs(th) / 2); a += Math.sign(th) * (r * r / 2) * (Math.abs(th) - Math.sin(Math.abs(th))); }
  }
  return a;
}
/** Reverse a bulged point list (bulges move to the other end and change sign). */
export function reversePts(pts, closed) {
  const P = pts || [], n = P.length;
  if (!n) return [];
  const out = [];
  if (!closed) {
    for (let i = n - 1; i >= 0; i--) { const b = i > 0 ? bulgeOf(P[i - 1]) : 0; out.push(b ? [P[i][0], P[i][1], -b] : [P[i][0], P[i][1]]); }
    return out;
  }
  // closed: keep vertex 0 first; segment k of the reverse runs P[n-k]→P[n-k-1]
  for (let k = 0; k < n; k++) {
    const i = (n - k) % n, j = (i - 1 + n) % n, b = bulgeOf(P[j]);
    out.push(b ? [P[i][0], P[i][1], -b] : [P[i][0], P[i][1]]);
  }
  return out;
}
/** Drop every bulge (PEDIT Decurve). */
export const straightPts = (pts) => (pts || []).map((p) => [p[0], p[1]]);

// ---------------------------------------------------------------- ellipses

export function ellAxes(e) {
  const M = [e.mx, e.my], a = Math.hypot(e.mx, e.my), r = e.ratio > 0 ? e.ratio : 1;
  return { c: [e.cx, e.cy], M, m: [-e.my * r, e.mx * r], a, b: a * r };
}
export const ellFull = (e) => sweep(e.a1 ?? 0, e.a2 ?? TAU) >= TAU - 1e-9;
export const ellSweep = (e) => sweep(e.a1 ?? 0, e.a2 ?? TAU);
export function ellPoint(e, t) {
  const A = ellAxes(e), c = Math.cos(t), s = Math.sin(t);
  return [A.c[0] + A.M[0] * c + A.m[0] * s, A.c[1] + A.M[1] * c + A.m[1] * s];
}
export function ellDeriv(e, t) {
  const A = ellAxes(e), c = Math.cos(t), s = Math.sin(t);
  return [-A.M[0] * s + A.m[0] * c, -A.M[1] * s + A.m[1] * c];
}
/** Parameter of a point (exact for points on the ellipse). */
export function ellParamAt(e, pt) {
  const A = ellAxes(e), v = [pt[0] - A.c[0], pt[1] - A.c[1]];
  const x = (v[0] * A.M[0] + v[1] * A.M[1]) / (A.a * A.a || 1), y = (v[0] * A.m[0] + v[1] * A.m[1]) / (A.b * A.b || 1);
  return normA(Math.atan2(y, x));
}
/** Parameter of the nearest point on the ellipse (arc range respected). */
export function ellNearestT(e, pt) {
  const t1 = e.a1 ?? 0, sw = ellSweep(e), full = ellFull(e);
  const N = 72;
  let bt = t1, bd = Infinity;
  for (let k = 0; k <= N; k++) { const t = t1 + (sw * k) / N, q = ellPoint(e, t), d = (q[0] - pt[0]) ** 2 + (q[1] - pt[1]) ** 2; if (d < bd) { bd = d; bt = t; } }
  for (let it = 0; it < 30; it++) {
    const q = ellPoint(e, bt), d1 = ellDeriv(e, bt), d2 = [ellAxes(e).c[0] - q[0], ellAxes(e).c[1] - q[1]]; // second derivative = c - q
    const f = (q[0] - pt[0]) * d1[0] + (q[1] - pt[1]) * d1[1];
    const fp = d1[0] * d1[0] + d1[1] * d1[1] + (q[0] - pt[0]) * d2[0] + (q[1] - pt[1]) * d2[1];
    if (!(Math.abs(fp) > 1e-300)) break;
    let nt = bt - f / fp;
    if (!full) { const o = nt - t1; nt = t1 + Math.min(sw, Math.max(0, o)); }
    if (Math.abs(nt - bt) < 1e-13) { bt = nt; break; }
    bt = nt;
  }
  return bt;
}
/** Sample points along an ellipse (arc: both ends included; full: no repeated point). */
export function ellFlat(e, n = 96) {
  const t1 = e.a1 ?? 0, sw = ellSweep(e), full = ellFull(e);
  const k = Math.max(8, Math.ceil((n * sw) / TAU));
  const out = [];
  for (let i = 0; i <= (full ? k - 1 : k); i++) out.push(ellPoint(e, t1 + (sw * i) / k));
  return out;
}
/** Bounding box [x0,y0,x1,y1] of an ellipse or elliptical arc. */
export function ellBBox(e) {
  const A = ellAxes(e), t1 = e.a1 ?? 0, sw = ellSweep(e);
  const ts = [t1, t1 + sw];
  for (const base of [Math.atan2(A.m[0], A.M[0]), Math.atan2(A.m[1], A.M[1])]) for (const t of [base, base + Math.PI]) if (normA(t - t1) <= sw + 1e-12) ts.push(t);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const t of ts) { const p = ellPoint(e, t); x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
  return [x0, y0, x1, y1];
}
/** Make an ellipse entity from center, major axis end vector and the minor half-length. Major is always the longer axis. */
export function makeEllipse(c, v, b, a1 = 0, a2 = TAU) {
  const a = Math.hypot(v[0], v[1]);
  if (b > a) { // swap axes: the given direction becomes the minor axis
    const n = [-v[1] / a * b, v[0] / a * b];
    return { type: 'ellipse', cx: c[0], cy: c[1], mx: n[0], my: n[1], ratio: a / b, a1: a1 === 0 && a2 === TAU ? 0 : normA(a1 - Math.PI / 2), a2: a1 === 0 && a2 === TAU ? TAU : normA(a2 - Math.PI / 2) };
  }
  return { type: 'ellipse', cx: c[0], cy: c[1], mx: v[0], my: v[1], ratio: a > 0 ? b / a : 1, a1, a2 };
}
/** Parameter of the point at polar angle ang (from the major axis, around the center) — ELLIPSE Arc angles. */
export function ellParamOfAngle(e, ang) {
  const r = e.ratio > 0 ? e.ratio : 1;
  return normA(Math.atan2(Math.sin(ang) / r, Math.cos(ang)));
}
/** Isometric circle as a true ellipse: the rhombus of side 2r along the plane's two axes (30°, 90°, 150° sets). */
export function isoEllipse(c, r, plane = 'top') {
  // in an isoplane a circle of radius r becomes an ellipse with major = r·√(3/2), minor = r·√(1/2)
  const ang = plane === 'left' ? Math.PI / 3 * 2 : plane === 'right' ? Math.PI / 3 : 0; // major axis direction
  const a = r * Math.sqrt(1.5), b = r * Math.sqrt(0.5);
  return { type: 'ellipse', cx: c[0], cy: c[1], mx: a * Math.cos(ang), my: a * Math.sin(ang), ratio: b / a, a1: 0, a2: TAU };
}

/** Filled outlines of a polyline with widths: per segment [w0,w1] from ent.widths, else ent.cw on every segment.
 *  Returns polygons (world points), one per segment; [] when the polyline has no width. */
export function widthOutlines(ent) {
  const P = ent.pts || [], W = Array.isArray(ent.widths) ? ent.widths : null, cw = ent.cw > 0 ? ent.cw : 0;
  if (!W && !cw) return [];
  const n = ent.closed && P.length > 2 ? P.length : P.length - 1, out = [];
  for (let i = 0; i < n; i++) {
    const p = P[i], q = P[(i + 1) % P.length], b = bulgeOf(p);
    const w = W && W[i] ? W[i] : [cw, cw];
    if (!(w[0] > 0 || w[1] > 0)) continue;
    const k = b ? Math.max(2, Math.ceil(Math.abs(bulgeAngle(b)) / (Math.PI / 36))) : 1, L = [], R = [];
    for (let j = 0; j <= k; j++) {
      const t = j / k, c = segPoint(p, q, b, t), d = segTangent(p, q, b, t), h = (w[0] + (w[1] - w[0]) * t) / 2;
      L.push([c[0] - d[1] * h, c[1] + d[0] * h]); R.push([c[0] + d[1] * h, c[1] - d[0] * h]);
    }
    out.push(L.concat(R.reverse()));
  }
  return out;
}
