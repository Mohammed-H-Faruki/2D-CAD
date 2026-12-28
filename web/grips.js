// 2DCAD — grip points and grip editing maths. Pure module (no DOM).
import * as BU from './bulge.js';
import * as G from './geom.js';
import { arcFrom3 } from './cmdparse.js';
import { splineValid, rebuildSpline } from './curves.js';
import { loopsBBox } from './hatch.js';
import { insertGrips } from './dynblock.js';
import { arrayGrips } from './r18lib.js';

/** Grip options the app sets: gripBlock (GRIPBLOCK 1: a block reference shows the grips of the objects inside it). */
export const OPTS = { gripBlock: false };

export const GRIP_MODES = ['STRETCH', 'MOVE', 'ROTATE', 'SCALE', 'MIRROR'];
/** Enter/Space while a grip is hot steps to the next mode, wrapping round. */
export function nextGripMode(m) { const i = GRIP_MODES.indexOf(m); return GRIP_MODES[(i + 1) % GRIP_MODES.length]; }

const TAU = Math.PI * 2;
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** Grip points of one entity: [{pt, kind, i}] */
export function gripPoints(e, doc) {
  const g = (pt, kind, i = 0) => ({ pt, kind, i });
  switch (e.type) {
    case 'line': return [g([e.x1, e.y1], 'end', 0), g(mid([e.x1, e.y1], [e.x2, e.y2]), 'mid'), g([e.x2, e.y2], 'end', 1)];
    case 'circle': return [g([e.cx, e.cy], 'cen'), ...[0, 1, 2, 3].map((k) => g([e.cx + e.r * Math.cos((k * Math.PI) / 2), e.cy + e.r * Math.sin((k * Math.PI) / 2)], 'quad', k))];
    case 'arc': {
      const sw = ((e.a2 - e.a1) % TAU + TAU) % TAU || TAU, am = e.a1 + sw / 2;
      const at = (a) => [e.cx + e.r * Math.cos(a), e.cy + e.r * Math.sin(a)];
      return [g(at(e.a1), 'end', 0), g(at(am), 'mid'), g(at(e.a2), 'end', 1), g([e.cx, e.cy], 'cen')];
    }
    case 'point': return [g([e.x, e.y], 'ins')];
    case 'xline': case 'ray': return [g([e.x, e.y], 'ins')];
    case 'table': return [g([e.x, e.y], 'ins')];
    case 'hatch': {
      if (e.donut) return [g(e.donut.c.slice(), 'hcen')];
      const b = loopsBBox(e.loops); return isFinite(b[0]) ? [g([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], 'hcen')] : [];
    }
    case 'polyline': {
      if (splineValid(e)) return (e.spline.cv ? e.spline.ctrl : e.spline.fit).map((p, i) => g(p.slice(), 'fit', i));
      const P = e.pts || [], out = P.map((p, i) => g(p.slice(), 'vert', i));
      for (let i = 0; i < P.length - (e.closed ? 0 : 1); i++) out.push(g(BU.segPoint(P[i], P[(i + 1) % P.length], BU.bulgeOf(P[i]), 0.5), 'smid', i));
      return out;
    }
    case 'ellipse': return [g([e.cx, e.cy], 'cen'), ...[0, 1, 2, 3].map((k) => g(BU.ellPoint(e, (k * Math.PI) / 2), 'quad', k))];
    case 'text': case 'attdef': return [g([e.x, e.y], 'ins')];
    case 'insert': { // dynamic blocks add their parameter grips (kind 'dyn': param, shape, ang)
      const def = doc && doc.blocks ? doc.blocks[e.block] : null;
      if (def && def.array) { const a = arrayGrips(e, def, doc); if (a.length) return a; } // associative array: count, spacing and angle grips
      const out = [g([e.x, e.y], 'ins')];
      if (OPTS.gripBlock && doc && def) { let parts = []; try { parts = G.expandInsert(e, doc); } catch { parts = []; } for (const pe of parts.slice(0, 200)) for (const q of gripPoints(pe, null)) out.push(g(q.pt, 'bgrip', out.length)); }
      if (e.dynBlock && doc) insertGrips(e, doc).forEach((d, i) => out.push({ pt: d.pt, kind: 'dyn', i, param: d.param, shape: d.shape, ang: d.ang }));
      return out;
    }
    case 'mtext': return [g([e.x, e.y], 'ins')];
    case 'mleader': case 'mline': case 'wipeout': case 'solid': return (e.pts || []).map((p, i) => g(p.slice(), 'vert', i));
    case 'dim': { // definition points, then the text grip (its own position or where the style puts it)
      const out = ['p1', 'p2', 'p3', 'c'].filter((k) => Array.isArray(e[k])).map((k, i) => g(e[k].slice(), k, i));
      let tp = Array.isArray(e.tp) ? e.tp.slice() : null;
      if (!tp && doc) { try { const t = G.dimGeometry(e, doc).text; tp = [t.x, t.y]; } catch { tp = null; } }
      if (tp && !out.some((o) => Math.hypot(o.pt[0] - tp[0], o.pt[1] - tp[1]) < 1e-9)) out.push(g(tp, 'tp', out.length));
      return out;
    }
    default: {
      try { const s = G.snapPoints(e, doc); return [...(s.end || []), ...(s.ins || [])].map((p) => g(p, 'ins')); } catch { return []; }
    }
  }
}

/** Stretch one grip of an entity to newPt → new entity (same id) or null if not stretchable. */
export function stretchGrip(e, grip, q) {
  const d = [q[0] - grip.pt[0], q[1] - grip.pt[1]];
  switch (e.type) {
    case 'line':
      if (grip.kind === 'mid') return { ...e, x1: e.x1 + d[0], y1: e.y1 + d[1], x2: e.x2 + d[0], y2: e.y2 + d[1] };
      return grip.i === 0 ? { ...e, x1: q[0], y1: q[1] } : { ...e, x2: q[0], y2: q[1] };
    case 'circle':
      if (grip.kind === 'cen') return { ...e, cx: q[0], cy: q[1] };
      { const r = Math.hypot(q[0] - e.cx, q[1] - e.cy); return r > 1e-12 ? { ...e, r } : null; }
    case 'arc': {
      if (grip.kind === 'cen') return { ...e, cx: e.cx + d[0], cy: e.cy + d[1] };
      const gp = gripPoints(e);
      const s = gp[0].pt, m = gp[1].pt, t = gp[2].pt;
      const a = grip.kind === 'mid' ? arcFrom3(s, q, t) : grip.i === 0 ? arcFrom3(q, m, t) : arcFrom3(s, m, q);
      return a ? { ...e, ...a } : null;
    }
    case 'point': case 'xline': case 'ray': case 'table': case 'hatch': return G.transform(e, G.matTranslate(d[0], d[1]));
    case 'polyline': {
      if (grip.kind === 'fit' && e.spline) {
        const src = (e.spline.cv ? e.spline.ctrl : e.spline.fit).map((p) => p.slice());
        src[grip.i] = q.slice();
        const sp = rebuildSpline(e.spline, src);
        return sp ? { ...e, ...sp } : null;
      }
      const P = e.pts.map((p) => p.slice());
      const keepB = (k, x) => (BU.bulgeOf(P[k]) ? [x[0], x[1], P[k][2]] : [x[0], x[1]]);
      if (grip.kind === 'vert') P[grip.i] = keepB(grip.i, q);
      else if (BU.bulgeOf(P[grip.i])) { const j = (grip.i + 1) % P.length, b = BU.bulgeFrom3(P[grip.i], q, P[j]); if (!b) return null; P[grip.i] = [P[grip.i][0], P[grip.i][1], b]; } // arc segment: through the dragged midpoint
      else { const j = (grip.i + 1) % P.length; for (const k of [grip.i, j]) P[k] = keepB(k, [P[k][0] + d[0], P[k][1] + d[1]]); }
      const n = { ...e, pts: P }; delete n.spline; return n;
    }
    case 'insert': return G.transform(e, G.matTranslate(d[0], d[1])); // any grip of a block reference moves it
    case 'ellipse': {
      if (grip.kind === 'cen') return { ...e, cx: q[0], cy: q[1] };
      const A = BU.ellAxes(e), v = [q[0] - e.cx, q[1] - e.cy];
      if (grip.i % 2 === 0) { const L = Math.abs((v[0] * A.M[0] + v[1] * A.M[1]) / A.a); if (!(L > 1e-12)) return null; return { ...e, ...BU.makeEllipse(A.c, [A.M[0] / A.a * L, A.M[1] / A.a * L], A.b, e.a1 ?? 0, e.a2 ?? Math.PI * 2), id: e.id }; }
      const L = Math.abs((v[0] * A.m[0] + v[1] * A.m[1]) / A.b); if (!(L > 1e-12)) return null;
      return { ...e, ...BU.makeEllipse(A.c, A.M, L, e.a1 ?? 0, e.a2 ?? Math.PI * 2), id: e.id };
    }
    case 'mtext': return { ...e, x: q[0], y: q[1] };
    case 'mleader': case 'mline': case 'wipeout': case 'solid': { const P = e.pts.map((p) => p.slice()); P[grip.i] = q.slice(); return { ...e, pts: P }; }
    case 'text': case 'attdef': { // justified A/F text keeps its second point in step
      const n = { ...e, x: q[0], y: q[1] };
      if (e.ax != null) { n.ax = e.ax + q[0] - e.x; n.ay = e.ay + q[1] - e.y; }
      return n;
    }
    case 'dim': return { ...e, [grip.kind]: q.slice() };
    default: return null;
  }
}

/** STRETCH across a selection: every grip that sits on the hot point moves to q. */
export function stretchEnts(ents, hot, q, doc, eps = 1e-7) {
  const out = [];
  for (const e of ents) {
    let cur = e, hit = false;
    for (const gp of gripPoints(e, doc)) { if (gp.kind === 'dyn') continue;
      if (Math.abs(gp.pt[0] - hot[0]) > eps || Math.abs(gp.pt[1] - hot[1]) > eps) continue;
      const n = stretchGrip(cur, gp, q);
      if (n) { cur = n; hit = true; }
      break; // one grip per object (the first coincident one)
    }
    if (hit) out.push(cur);
  }
  return out;
}

/**
 * Affine matrix for the MOVE / ROTATE / SCALE / MIRROR grip modes.
 * v is a picked point, or a typed number (ROTATE: degrees, SCALE: factor). null if degenerate.
 */
export function gripMatrix(mode, base, v) {
  const num = typeof v === 'number';
  switch (mode) {
    case 'MOVE': return num ? null : G.matTranslate(v[0] - base[0], v[1] - base[1]);
    case 'ROTATE': {
      const a = num ? (v * Math.PI) / 180 : Math.atan2(v[1] - base[1], v[0] - base[0]);
      return G.matRotate(a, base[0], base[1]);
    }
    case 'SCALE': {
      const f = num ? v : Math.hypot(v[0] - base[0], v[1] - base[1]);
      return Math.abs(f) > 1e-12 ? G.matScale(f, base[0], base[1]) : null;
    }
    case 'MIRROR': return num || Math.hypot(v[0] - base[0], v[1] - base[1]) < 1e-12 ? null : G.matMirror(base, v);
    default: return null;
  }
}

/** Grip under screen point s, given grips with screen positions. tolPx half-size. */
export function gripAt(list, s, tolPx = 6) {
  let best = null, bd = Infinity;
  for (const g of list) { const dx = Math.abs(g.s[0] - s[0]), dy = Math.abs(g.s[1] - s[1]); if (dx <= tolPx && dy <= tolPx && dx + dy < bd) { bd = dx + dy; best = g; } }
  return best;
}
