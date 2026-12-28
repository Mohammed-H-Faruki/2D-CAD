// 2DCAD — polygon, lasso and fence selection tests. Pure module (no DOM).
import * as G from './geom.js';

export function ptInPoly(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Points that stand in for an entity when testing "fully inside". */
export function samplePoints(e, bb, sp) {
  switch (e.type) {
    case 'line': return [[e.x1, e.y1], [e.x2, e.y2]];
    case 'polyline': return (e.pts || []).map((p) => p);
    case 'circle': { const o = []; for (let k = 0; k < 16; k++) { const a = (k * Math.PI) / 8; o.push([e.cx + e.r * Math.cos(a), e.cy + e.r * Math.sin(a)]); } return o; }
    case 'arc': {
      const sw = ((e.a2 - e.a1) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) || 2 * Math.PI, o = [];
      for (let k = 0; k <= 12; k++) { const a = e.a1 + (sw * k) / 12; o.push([e.cx + e.r * Math.cos(a), e.cy + e.r * Math.sin(a)]); }
      return o;
    }
    default: {
      if (!bb) return (sp && sp.ins) || [];
      return [[bb[0], bb[1]], [bb[2], bb[1]], [bb[2], bb[3]], [bb[0], bb[3]]];
    }
  }
}

const edgesOf = (pts, closed) => {
  const out = [];
  for (let i = 0; i < pts.length - (closed ? 0 : 1); i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; out.push({ type: 'line', x1: a[0], y1: a[1], x2: b[0], y2: b[1] }); }
  return out;
};

function touchesEdges(e, edges, doc) {
  for (const ed of edges) { try { if (G.intersect(e, ed, doc).length) return true; } catch { /* ignore */ } }
  return false;
}

/** Window polygon: entity entirely inside. */
export function insidePoly(e, poly, doc, bb, sp) {
  const s = samplePoints(e, bb, sp);
  if (!s.length || !s.every((p) => ptInPoly(p, poly))) return false;
  if (['text', 'mtext', 'attdef', 'dim', 'mleader', 'insert'].includes(e.type)) return true;
  return !touchesEdges(e, edgesOf(poly, true), doc);
}

/** Crossing polygon: entity inside or touching the boundary. */
export function crossesPoly(e, poly, doc, bb, sp) {
  const s = samplePoints(e, bb, sp);
  if (s.some((p) => ptInPoly(p, poly))) return true;
  if (sp) for (const k of ['end', 'mid', 'quad', 'ins']) for (const q of sp[k] || []) if (ptInPoly(q, poly)) return true;
  if (['text', 'mtext', 'attdef', 'dim', 'mleader', 'insert'].includes(e.type) && bb) {
    if (poly.some((p) => p[0] >= bb[0] && p[0] <= bb[2] && p[1] >= bb[1] && p[1] <= bb[3])) return true;
    const box = [[bb[0], bb[1]], [bb[2], bb[1]], [bb[2], bb[3]], [bb[0], bb[3]]];
    return touchesEdges({ type: 'polyline', pts: box, closed: true }, edgesOf(poly, true), doc);
  }
  return touchesEdges(e, edgesOf(poly, true), doc);
}

/** Fence: entity crossed by the open polyline through pts. */
export function crossesFence(e, pts, doc, bb) {
  if (pts.length < 2) return false;
  if (['text', 'mtext', 'attdef', 'dim', 'mleader', 'insert'].includes(e.type) && bb) {
    const box = [[bb[0], bb[1]], [bb[2], bb[1]], [bb[2], bb[3]], [bb[0], bb[3]]];
    return touchesEdges({ type: 'polyline', pts: box, closed: true }, edgesOf(pts, false), doc);
  }
  return touchesEdges(e, edgesOf(pts, false), doc);
}

/** Lasso direction from screen-space drag: first clear horizontal move decides. → 'window'|'crossing' */
export function lassoMode(screenPts, minPx = 3) {
  const s0 = screenPts[0];
  for (const p of screenPts) { const dx = p[0] - s0[0]; if (Math.abs(dx) >= minPx) return dx > 0 ? 'window' : 'crossing'; }
  const last = screenPts[screenPts.length - 1];
  return last && last[0] < s0[0] ? 'crossing' : 'window';
}
