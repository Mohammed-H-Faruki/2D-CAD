// 2DCAD — polar tracking, object snap tracking and one-shot snap overrides.
// Pure module (no DOM). Angles here are in DEGREES for increments and RADIANS for maths.
import * as G from './geom.js';

export const POLAR_INCS = [90, 45, 30, 22.5, 18, 15, 10, 5];
const TAU = Math.PI * 2;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const hyp = (v) => Math.hypot(v[0], v[1]);

/** Angles (radians) of a polar increment: 0, inc, 2·inc … below 360°. */
export function polarAngles(incDeg) {
  const inc = Math.abs(+incDeg) > 1e-9 ? Math.abs(+incDeg) : 90;
  const out = [];
  for (let k = 0; k * inc < 360 - 1e-9; k++) out.push((k * inc * Math.PI) / 180);
  return out;
}

/**
 * Polar snap: if p lies within tol (world units) of a ray from base at a multiple of incDeg,
 * return the projection onto that ray. → {pt, ang, dist} | null
 */
export function polarSnap(base, p, incDeg, tol) {
  const v = sub(p, base), d = hyp(v);
  if (d < 1e-12) return null;
  const inc = ((Math.abs(+incDeg) || 90) * Math.PI) / 180;
  const a = Math.atan2(v[1], v[0]);
  const k = Math.round(a / inc);
  const ang = ((k * inc) % TAU + TAU) % TAU;
  const u = [Math.cos(ang), Math.sin(ang)];
  const along = v[0] * u[0] + v[1] * u[1];
  if (along <= 0) return null;
  const off = Math.abs(v[0] * u[1] - v[1] * u[0]);
  if (off > tol) return null;
  return { pt: [base[0] + u[0] * along, base[1] + u[1] * along], ang, dist: along };
}

/** Intersection of two infinite lines given as point + angle (radians). null if parallel. */
export function pathIntersect(p1, a1, p2, a2) {
  const d1 = [Math.cos(a1), Math.sin(a1)], d2 = [Math.cos(a2), Math.sin(a2)];
  const den = d1[0] * d2[1] - d1[1] * d2[0];
  if (Math.abs(den) < 1e-12) return null;
  const w = sub(p2, p1);
  const t = (w[0] * d2[1] - w[1] * d2[0]) / den;
  return [p1[0] + d1[0] * t, p1[1] + d1[1] * t];
}

/** Project p onto the line through o at angle a. → {pt, off, along} */
export function projectOnPath(o, a, p) {
  const u = [Math.cos(a), Math.sin(a)], v = sub(p, o);
  const along = v[0] * u[0] + v[1] * u[1];
  return { pt: [o[0] + u[0] * along, o[1] + u[1] * along], off: Math.abs(v[0] * u[1] - v[1] * u[0]), along };
}

/**
 * Combined tracking. Candidate paths: polar rays from `base` (when polarInc is set) and
 * horizontal/vertical lines (or every polar angle when trackAllPolar) through each acquired point.
 * The cursor snaps to the crossing of two nearby paths if it is close to it, else to the nearest path.
 * → {pt, paths:[{o, ang, from:'polar'|'track'}], kind:'path'|'cross', dist, ang} | null
 */
export function trackSnap(p, { base = null, polarInc = null, acquired = [], tol = 1, trackAllPolar = false } = {}) {
  const paths = [];
  if (base && polarInc) {
    for (const a of polarAngles(polarInc)) {
      const pr = projectOnPath(base, a, p);
      if (pr.along > 0 && pr.off <= tol) paths.push({ o: base, ang: a, from: 'polar', ...pr });
    }
  }
  const angs = trackAllPolar && polarInc ? polarAngles(polarInc) : [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2];
  for (const q of acquired) {
    for (const a of angs) {
      const pr = projectOnPath(q, a, p);
      if (pr.along > 1e-9 && pr.off <= tol) paths.push({ o: q, ang: a, from: 'track', ...pr });
    }
  }
  if (!paths.length) return null;
  paths.sort((x, y) => x.off - y.off);
  // crossing of two paths from different origins / directions
  for (let i = 0; i < paths.length; i++) for (let j = i + 1; j < paths.length; j++) {
    const A = paths[i], B = paths[j];
    if (Math.abs(Math.sin(A.ang - B.ang)) < 1e-6) continue;
    const x = pathIntersect(A.o, A.ang, B.o, B.ang);
    if (x && hyp(sub(x, p)) <= tol * 1.5) {
      const ref = base || A.o;
      return { pt: x, paths: [A, B], kind: 'cross', dist: hyp(sub(x, ref)), ang: Math.atan2(x[1] - ref[1], x[0] - ref[0]) };
    }
  }
  const A = paths[0];
  return { pt: A.pt, paths: [A], kind: 'path', dist: A.along, ang: A.ang };
}

// ------------------------------------------------------------------ snap overrides
const OVR = {
  END: 'end', ENDP: 'end', ENDPOINT: 'end', MID: 'mid', MIDP: 'mid', MIDPOINT: 'mid', CEN: 'cen', CENTER: 'cen', CENTRE: 'cen',
  QUA: 'quad', QUAD: 'quad', QUADRANT: 'quad', INT: 'int', INTERSECTION: 'int', PER: 'per', PERP: 'per', PERPENDICULAR: 'per',
  NEA: 'nea', NEAR: 'nea', NEAREST: 'nea', TAN: 'tan', TANGENT: 'tan', INS: 'ins', INSERT: 'ins', INSERTION: 'ins', NOD: 'node', NODE: 'node', PAR: 'par', PARALLEL: 'par', GCE: 'gcen',
  FROM: 'from', FRO: 'from', M2P: 'm2p', MTP: 'm2p', NON: 'none', NONE: 'none',
  EXT: 'ext', EXTENSION: 'ext', GCEN: 'gcen', APP: 'app', APPINT: 'app',
};
/** Typed one-shot snap override at a point prompt → 'end'|'mid'|...|'from'|'m2p'|'none' or null. */
export function parseOsnapOverride(s) {
  const k = String(s || '').trim().toUpperCase().replace(/^_/, '');
  return OVR[k] || null;
}
export const OVERRIDE_LABELS = {
  end: 'Endpoint', mid: 'Midpoint', cen: 'Center', quad: 'Quadrant', int: 'Intersection', per: 'Perpendicular',
  nea: 'Nearest', tan: 'Tangent', ins: 'Insertion', node: 'Node', par: 'Parallel', ext: 'Extension', gcen: 'Geometric Center', app: 'Apparent Intersection', from: 'From (base + offset)', m2p: 'Mid between 2 points', none: 'No snap',
};

/** Tangent points on circle (c, r) from an outside point q. → [] | [[x,y],[x,y]] */
export function tangentPoints(c, r, q) {
  const v = sub(q, c), d = hyp(v);
  if (d <= r + 1e-12) return [];
  const a0 = Math.atan2(v[1], v[0]), b = Math.acos(r / d);
  return [a0 + b, a0 - b].map((a) => [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]);
}

const angOnArc = (e, a) => { const s = ((e.a2 - e.a1) % TAU + TAU) % TAU || TAU; const t = ((a - e.a1) % TAU + TAU) % TAU; return t <= s + 1e-9; };

/** Foot of the perpendicular from q onto a segment's infinite line. */
export function perpFootLine(a, b, q) {
  const d = sub(b, a), L2 = d[0] * d[0] + d[1] * d[1];
  if (L2 < 1e-24) return a.slice();
  const t = ((q[0] - a[0]) * d[0] + (q[1] - a[1]) * d[1]) / L2;
  return [a[0] + d[0] * t, a[1] + d[1] * t];
}

function segments(e) {
  if (e.type === 'line') return [[[e.x1, e.y1], [e.x2, e.y2]]];
  if (e.type === 'polyline') { const s = [], P = e.pts || []; for (let i = 0; i < P.length - (e.closed ? 0 : 1); i++) s.push([P[i], P[(i + 1) % P.length]]); return s; }
  return [];
}

/**
 * Perpendicular snap: point on ent where a line from `from` meets it at 90°, choosing the
 * candidate closest to the cursor `near`. Lines use their infinite extension (deferred perpendicular).
 */
export function perpPoint(ent, from, near) {
  if (!ent || !from) return null;
  if (ent.type === 'circle' || ent.type === 'arc') {
    const c = [ent.cx, ent.cy], v = sub(from, c), d = hyp(v);
    if (d < 1e-12) return null;
    const a = Math.atan2(v[1], v[0]);
    let cands = [a, a + Math.PI];
    if (ent.type === 'arc') cands = cands.filter((x) => angOnArc(ent, x));
    const pts = cands.map((x) => [c[0] + ent.r * Math.cos(x), c[1] + ent.r * Math.sin(x)]);
    return closestTo(pts, near);
  }
  const segs = segments(ent);
  if (!segs.length) return null;
  if (segs.length === 1) return perpFootLine(segs[0][0], segs[0][1], from);
  // polyline: feet that land on a segment; else nearest segment's extended foot
  const on = [];
  for (const [a, b] of segs) {
    const f = perpFootLine(a, b, from);
    const d = sub(b, a), L2 = d[0] * d[0] + d[1] * d[1];
    const t = L2 ? ((f[0] - a[0]) * d[0] + (f[1] - a[1]) * d[1]) / L2 : 0;
    if (t >= -1e-9 && t <= 1 + 1e-9) on.push(f);
  }
  if (on.length) return closestTo(on, near);
  let best = null, bd = Infinity;
  for (const [a, b] of segs) { const q = G.nearest({ type: 'line', x1: a[0], y1: a[1], x2: b[0], y2: b[1] }, near); const dd = hyp(sub(q, near)); if (dd < bd) { bd = dd; best = [a, b]; } }
  return perpFootLine(best[0], best[1], from);
}

/** Tangent snap on a circle/arc from `from`, picking the tangent point closest to the cursor. */
export function tanPoint(ent, from, near) {
  if (!ent || !from || (ent.type !== 'circle' && ent.type !== 'arc')) return null;
  let pts = tangentPoints([ent.cx, ent.cy], ent.r, from);
  if (ent.type === 'arc') pts = pts.filter((q) => angOnArc(ent, Math.atan2(q[1] - ent.cy, q[0] - ent.cx)));
  return closestTo(pts, near);
}

function closestTo(pts, near) {
  let best = null, bd = Infinity;
  for (const q of pts) { const d = near ? hyp(sub(q, near)) : 0; if (d < bd) { bd = d; best = q; } }
  return best;
}

export const midOf = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** Tangent line touching two circles / arcs (deferred tangent → tangent): of the up to four common tangents, the one
 *  whose touching points lie nearest the two pick points. Returns [p1 on a, p2 on b] or null. */
export function commonTangent(a, pickA, b, pickB) {
  if (!a || !b || !['circle', 'arc'].includes(a.type) || !['circle', 'arc'].includes(b.type)) return null;
  const dx = b.cx - a.cx, dy = b.cy - a.cy, d = Math.hypot(dx, dy);
  if (d < 1e-12) return null;
  const vx = dx / d, vy = dy / d;
  let best = null, bd = Infinity;
  for (const k of [1, -1]) { // external (k = 1) and internal (k = -1) tangents
    const r2 = k * b.r, c = (a.r - r2) / d;
    if (Math.abs(c) > 1) continue;
    const hh = Math.sqrt(Math.max(0, 1 - c * c));
    for (const sh of [1, -1]) {
      const nx = vx * c - sh * vy * hh, ny = vy * c + sh * vx * hh;
      const p1 = [a.cx + a.r * nx, a.cy + a.r * ny], p2 = [b.cx + r2 * nx, b.cy + r2 * ny];
      let s = hyp(sub(p1, pickA)) + hyp(sub(p2, pickB));
      if (a.type === 'arc' && !angOnArc(a, Math.atan2(p1[1] - a.cy, p1[0] - a.cx))) s += 1e9;
      if (b.type === 'arc' && !angOnArc(b, Math.atan2(p2[1] - b.cy, p2[0] - b.cx))) s += 1e9;
      if (s < bd) { bd = s; best = [p1, p2]; }
    }
  }
  return best;
}
