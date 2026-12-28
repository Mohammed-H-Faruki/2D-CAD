// 2DCAD hatching: pattern library, boundary detection, pattern clipping. Pure ES module, no DOM, no imports.
// A hatch entity: { type:'hatch', loops:[[[x,y],...],...], pattern:'SOLID'|name, scale, angle (radians), style?, origin? }
// Loops are filled with the even-odd rule, so nested loops become holes (islands) automatically.
import * as BU from './bulge.js';
import { MORE_PATTERNS } from './patlib.js';

const TAU = Math.PI * 2, D2R = Math.PI / 180;

// ---------------------------------------------------------------- pattern library
// Each family is a set of parallel lines: angle a (degrees), a line through origin o, the next line shifted by
// d = [along, across] in the line's own frame, and an optional dash pattern (+dash, -gap, 0 dot).
// All geometry below is our own; sizes are in drawing units at pattern scale 1.
const s = 3.175, h = s * Math.sqrt(3) / 2, r2 = Math.SQRT2;
export const PATTERNS = {
  SOLID: { desc: 'Solid fill', lines: null },
  ANSI31: { desc: 'Diagonal lines 45° (general section)', lines: [{ a: 45, o: [0, 0], d: [0, s], dash: [] }] },
  ANSI32: { desc: 'Paired diagonal lines (steel)', lines: [{ a: 45, o: [0, 0], d: [0, 3 * s], dash: [] }, { a: 45, o: [-0.75 * s * Math.SQRT1_2, 0.75 * s * Math.SQRT1_2], d: [0, 3 * s], dash: [] }] },
  ANSI37: { desc: 'Diagonal crosshatch', lines: [{ a: 45, o: [0, 0], d: [0, s], dash: [] }, { a: 135, o: [0, 0], d: [0, s], dash: [] }] },
  LINE: { desc: 'Horizontal lines', lines: [{ a: 0, o: [0, 0], d: [0, s], dash: [] }] },
  NET: { desc: 'Square grid', lines: [{ a: 0, o: [0, 0], d: [0, s], dash: [] }, { a: 90, o: [0, 0], d: [0, s], dash: [] }] },
  NET3: { desc: 'Triangular grid (0°/60°/120°)', lines: [{ a: 0, o: [0, 0], d: [0, s], dash: [] }, { a: 60, o: [0, 0], d: [0, s], dash: [] }, { a: 120, o: [0, 0], d: [0, s], dash: [] }] },
  DASH: { desc: 'Dashed lines', lines: [{ a: 0, o: [0, 0], d: [s, s], dash: [s, -s] }] },
  DOTS: { desc: 'Rows of dots', lines: [{ a: 0, o: [0, 0], d: [s / 2, s], dash: [0, -s] }] },
  BRICK: { desc: 'Brick courses', lines: [{ a: 0, o: [0, 0], d: [0, 2 * s], dash: [] }, { a: 90, o: [0, 0], d: [2 * s, -2 * s], dash: [2 * s, -2 * s] }] },
  HONEY: { desc: 'Honeycomb (hexagons)', lines: [
    { a: 0, o: [-s / 2, h], d: [1.5 * s, h], dash: [s, -2 * s] },
    { a: 60, o: [-s, 0], d: [1.5 * s, h], dash: [s, -2 * s] },
    { a: 120, o: [-s / 2, -h], d: [1.5 * s, h], dash: [s, -2 * s] }] },
  SQUARE: { desc: 'Small squares', lines: [
    { a: 0, o: [0, 0], d: [0, 2 * s], dash: [s, -s] }, { a: 0, o: [0, s], d: [0, 2 * s], dash: [s, -s] },
    { a: 90, o: [0, 0], d: [0, -2 * s], dash: [s, -s] }, { a: 90, o: [s, 0], d: [0, -2 * s], dash: [s, -s] }] },
  CROSS: { desc: 'Scattered plus signs', lines: [
    { a: 0, o: [-s / 2, 0], d: [0, 4 * s], dash: [s, -3 * s] }, { a: 90, o: [0, -s / 2], d: [0, -4 * s], dash: [s, -3 * s] }] },
  GRATE: { desc: 'Grating (dense horizontal, sparse vertical)', lines: [{ a: 0, o: [0, 0], d: [0, s / 4], dash: [] }, { a: 90, o: [0, 0], d: [0, s], dash: [] }] },
  ZIGZAG: { desc: 'Zig-zag rows', lines: [
    { a: 45, o: [0, 0], d: [s / r2, s / r2], dash: [s * r2, -s * r2] },
    { a: -45, o: [s, s], d: [-s / r2, s / r2], dash: [s * r2, -s * r2] }] },
};
Object.assign(PATTERNS, MORE_PATTERNS); // the larger library (web/patlib.js)

export function patternNames(doc) {
  return [...Object.keys(PATTERNS), ...Object.keys((doc && doc.hatchPatterns) || {}).filter((n) => !PATTERNS[n.toUpperCase()])];
}

/** Look a pattern up (case-insensitive) in the built-in library, then the drawing's own (doc.hatchPatterns). */
export function findPattern(name, doc) {
  const u = String(name || '').toUpperCase();
  if (PATTERNS[u]) return { name: u, ...PATTERNS[u] };
  if (u === 'GRADIENT') return { name: 'GRADIENT', desc: 'Two-color gradient fill', lines: null };
  const own = (doc && doc.hatchPatterns) || {};
  for (const [n, p] of Object.entries(own)) if (n.toUpperCase() === u) return { name: n, ...p };
  return null;
}
export const isSolid = (ent) => { const u = String(ent && ent.pattern || 'SOLID').toUpperCase(); return u === 'SOLID' || u === 'GRADIENT'; };
export const isGradient = (ent) => String(ent && ent.pattern || '').toUpperCase() === 'GRADIENT';
export const GRADIENTS = ['LINEAR', 'CYLINDER', 'INVCYLINDER', 'SPHERICAL', 'INVSPHERICAL'];

/**
 * Gradient fill geometry for a hatch with pattern GRADIENT and grad { name, c1, c2 (ACI, c2 0/absent = white), angle, centered }.
 * Returns { kind:'linear', p0, p1, stops } or { kind:'radial', c, r, stops }; stops are [t, aci].
 */
export function gradientGeom(ent) {
  const g = ent.grad || {};
  const b = loopsBBox(ent.loops);
  if (!isFinite(b[0])) return null;
  const c1 = g.c1 >= 1 && g.c1 <= 255 ? g.c1 : 5, c2 = g.c2 >= 1 && g.c2 <= 255 ? g.c2 : 7;
  const name = String(g.name || 'LINEAR').toUpperCase(), a = g.angle || 0;
  const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
  if (name === 'SPHERICAL' || name === 'INVSPHERICAL') {
    const r = Math.hypot(b[2] - b[0], b[3] - b[1]) / 2 || 1;
    const stops = name === 'SPHERICAL' ? [[0, c2], [1, c1]] : [[0, c1], [1, c2]];
    return { kind: 'radial', c: [cx, cy], r, stops };
  }
  const u = [Math.cos(a), Math.sin(a)];
  let lo = Infinity, hi = -Infinity;
  for (const q of [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]]) { const t = (q[0] - cx) * u[0] + (q[1] - cy) * u[1]; lo = Math.min(lo, t); hi = Math.max(hi, t); }
  const p0 = [cx + u[0] * lo, cy + u[1] * lo], p1 = [cx + u[0] * hi, cy + u[1] * hi];
  const stops = name === 'CYLINDER' ? [[0, c1], [0.5, c2], [1, c1]] : name === 'INVCYLINDER' ? [[0, c2], [0.5, c1], [1, c2]] : [[0, c1], [1, c2]];
  return { kind: 'linear', p0, p1, stops };
}
/** Color (as [r,g,b]) of a gradient at t, given stops with [r,g,b] colors. */
export function gradientAt(stops, t) {
  if (t <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [t1, c1] = stops[i - 1], [t2, c2] = stops[i];
    if (t <= t2) { const k = t2 > t1 ? (t - t1) / (t2 - t1) : 0; return [0, 1, 2].map((j) => Math.round(c1[j] + (c2[j] - c1[j]) * k)); }
  }
  return stops[stops.length - 1][1];
}

// ---------------------------------------------------------------- small geometry helpers

export function loopArea(P) { let a = 0; for (let i = 0, n = P.length; i < n; i++) { const p = P[i], q = P[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; }

export function pointInLoop(P, x, y) {
  let inside = false;
  for (let i = 0, n = P.length, j = n - 1; i < n; j = i++) {
    const a = P[i], b = P[j];
    if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
/** Even-odd test against all loops. */
export function pointInLoops(loops, p) { let k = 0; for (const L of loops || []) if (pointInLoop(L, p[0], p[1])) k++; return k % 2 === 1; }

export function loopsBBox(loops) {
  let b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const L of loops || []) for (const p of L) { if (p[0] < b[0]) b[0] = p[0]; if (p[1] < b[1]) b[1] = p[1]; if (p[0] > b[2]) b[2] = p[0]; if (p[1] > b[3]) b[3] = p[1]; }
  return b;
}

/** Filled area of a set of non-crossing loops (even-odd: nesting depth decides the sign). */
export function hatchArea(loops) {
  let A = 0;
  (loops || []).forEach((L, i) => {
    let depth = 0;
    const p = L[0];
    (loops || []).forEach((M, j) => { if (j !== i && Math.abs(loopArea(M)) > Math.abs(loopArea(L)) && pointInLoop(M, p[0], p[1])) depth++; });
    A += (depth % 2 ? -1 : 1) * Math.abs(loopArea(L));
  });
  return A;
}

function arcSteps(sweep, r, n360 = 72) { return Math.max(2, Math.ceil(Math.abs(sweep) / (TAU / n360))); }
function sweepOf(a1, a2) { let d = (a2 - a1) % TAU; if (d < 0) d += TAU; return d < 1e-12 ? TAU : d; }

/** Flatten a curve entity to {pts, closed}. Unsupported types give null. */
export function flatten(e) {
  switch (e && e.type) {
    case 'line': return { pts: [[e.x1, e.y1], [e.x2, e.y2]], closed: false };
    case 'polyline': return e.pts && e.pts.length >= 2 ? { pts: BU.flatPts(e.pts, !!e.closed), closed: !!e.closed } : null;
    case 'ellipse': return { pts: BU.ellFlat(e, 96), closed: BU.ellFull(e) };
    case 'circle': {
      const n = arcSteps(TAU, e.r), pts = [];
      for (let k = 0; k < n; k++) pts.push([e.cx + e.r * Math.cos((TAU * k) / n), e.cy + e.r * Math.sin((TAU * k) / n)]);
      return { pts, closed: true };
    }
    case 'arc': {
      const sw = sweepOf(e.a1, e.a2), n = arcSteps(sw, e.r), pts = [];
      for (let k = 0; k <= n; k++) { const t = e.a1 + (sw * k) / n; pts.push([e.cx + e.r * Math.cos(t), e.cy + e.r * Math.sin(t)]); }
      return { pts, closed: false };
    }
    case 'hatch': return null;
    default: return null;
  }
}

function closeLoop(pts, tol) {
  const P = pts.slice();
  while (P.length > 1 && Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) <= tol) P.pop();
  return P.length >= 3 ? P : null;
}

/** "Select objects" mode: each closed object is a loop; touching open lines/arcs/polylines are chained into loops. */
export function loopsFromObjects(ents, tol) {
  const loops = [], open = [];
  for (const e of ents || []) {
    const f = flatten(e);
    if (!f) continue;
    if (f.closed) { const L = closeLoop(f.pts, 1e-12); if (L) loops.push(L); } else open.push(f.pts);
  }
  if (open.length) {
    let ext = 0; for (const p of open) for (const q of p) ext = Math.max(ext, Math.abs(q[0]), Math.abs(q[1]));
    const t = tol != null ? tol : Math.max(1e-6, ext * 1e-7);
    const same = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= t;
    const used = new Array(open.length).fill(false);
    for (let i = 0; i < open.length; i++) {
      if (used[i]) continue;
      used[i] = true;
      let chain = open[i].slice();
      if (same(chain[0], chain[chain.length - 1]) && chain.length > 3) { const L = closeLoop(chain, t); if (L) loops.push(L); continue; }
      for (let grown = true; grown && !same(chain[0], chain[chain.length - 1]);) {
        grown = false;
        for (let j = 0; j < open.length; j++) {
          if (used[j]) continue;
          const o = open[j], hd = chain[0], tl = chain[chain.length - 1], a = o[0], b = o[o.length - 1];
          if (same(tl, a)) chain = chain.concat(o.slice(1));
          else if (same(tl, b)) chain = chain.concat(o.slice(0, -1).reverse());
          else if (same(hd, b)) chain = o.slice(0, -1).concat(chain);
          else if (same(hd, a)) chain = o.slice(1).reverse().concat(chain);
          else continue;
          used[j] = true; grown = true;
          if (same(chain[0], chain[chain.length - 1])) break;
        }
      }
      if (chain.length > 3 && same(chain[0], chain[chain.length - 1])) { const L = closeLoop(chain, t); if (L) loops.push(L); }
    }
  }
  return loops;
}

// ---------------------------------------------------------------- boundary detection (pick internal point)

/**
 * Build a region finder from boundary entities (line/arc/circle/polyline; expand inserts before calling).
 * Intersections split every edge, dangling edges are dropped and faces are walked.
 * opts: { islands: polygons that always count as islands (e.g. text boxes), maxSegs }
 * Returns { pick(pt, style='normal'|'outer'|'ignore') -> loops|null, faceCount }.
 */
export function buildRegions(ents, opts = {}) {
  const raw = [];
  for (const e of ents || []) {
    const f = flatten(e);
    if (!f) continue;
    const P = f.pts, n = f.closed ? P.length : P.length - 1;
    for (let i = 0; i < n; i++) { const a = P[i], b = P[(i + 1) % P.length]; if (a[0] !== b[0] || a[1] !== b[1]) raw.push([a[0], a[1], b[0], b[1]]); }
  }
  if (opts.gapTol > 0) bridgeGaps(raw, opts.gapTol);
  const closedFallback = (ents || []).map(flatten).filter((f) => f && f.closed).map((f) => closeLoop(f.pts, 1e-12)).filter(Boolean);
  const extraIslands = (opts.islands || []).filter((L) => L && L.length >= 3);
  const maxSegs = opts.maxSegs || 60000;
  let faces = [];
  if (raw.length && raw.length <= maxSegs) faces = facesOf(raw);
  const pos = faces.filter((f) => f.area > 0), neg = faces.filter((f) => f.area < 0);

  function containing(list, p) {
    let best = null;
    for (const f of list) {
      const b = f.bb;
      if (p[0] < b[0] || p[0] > b[2] || p[1] < b[1] || p[1] > b[3]) continue;
      if (!pointInLoop(f.pts, p[0], p[1])) continue;
      if (!best || Math.abs(f.area) < Math.abs(best.area)) best = f;
    }
    return best;
  }
  const inside = (outer, L) => L.every((q, i) => i > 2 || pointInLoop(outer, q[0], q[1])) || pointInLoop(outer, ...centroid(L));

  function pick(p, style = 'normal') {
    let F = containing(pos, p);
    let outerPts, outerArea, comp = -1;
    if (F) { outerPts = F.pts; outerArea = F.area; comp = F.comp; } else {
      let best = null;
      for (const L of closedFallback) if (pointInLoop(L, p[0], p[1]) && (!best || Math.abs(loopArea(L)) < Math.abs(loopArea(best)))) best = L;
      if (!best) return null;
      outerPts = best; outerArea = Math.abs(loopArea(best));
    }
    const loops = [outerPts.map((q) => q.slice())];
    if (style === 'ignore') return loops;
    let cands = [];
    const src = F ? neg.filter((f) => f.comp !== comp).map((f) => f.pts) : closedFallback.filter((L) => L !== outerPts);
    for (const L of src.concat(extraIslands)) {
      if (Math.abs(loopArea(L)) >= Math.abs(outerArea)) continue;
      if (pointInLoop(L, p[0], p[1])) continue;
      if (!inside(outerPts, L)) continue;
      cands.push(L);
    }
    if (style === 'outer') cands = cands.filter((L) => !cands.some((M) => M !== L && Math.abs(loopArea(M)) > Math.abs(loopArea(L)) && pointInLoop(M, L[0][0], L[0][1])));
    for (const L of cands) loops.push(L.map((q) => q.slice()));
    return loops;
  }
  return { pick, faceCount: pos.length };
}

/** HPGAPTOL: join free segment ends that lie within tol of each other (or of another segment) with short bridges. */
function bridgeGaps(raw, tol) {
  const key = (x, y) => `${Math.round(x * 1e6)},${Math.round(y * 1e6)}`;
  const count = new Map();
  for (const s of raw) for (const [x, y] of [[s[0], s[1]], [s[2], s[3]]]) { const k = key(x, y); count.set(k, (count.get(k) || 0) + 1); }
  const onSeg = (x, y, s) => { const dx = s[2] - s[0], dy = s[3] - s[1], L2 = dx * dx + dy * dy; if (!L2) return false; const t = ((x - s[0]) * dx + (y - s[1]) * dy) / L2; if (t < 1e-9 || t > 1 - 1e-9) return false; return Math.hypot(s[0] + dx * t - x, s[1] + dy * t - y) < 1e-9; };
  const free = [];
  for (const s of raw) for (const [x, y] of [[s[0], s[1]], [s[2], s[3]]]) if (count.get(key(x, y)) === 1 && !raw.some((o) => o !== s && onSeg(x, y, o))) free.push([x, y, s]);
  const used = new Set();
  for (let i = 0; i < free.length; i++) {
    if (used.has(i)) continue;
    let best = -1, bd = tol;
    for (let j = 0; j < free.length; j++) {
      if (j === i || used.has(j) || free[j][2] === free[i][2]) continue;
      const d = Math.hypot(free[j][0] - free[i][0], free[j][1] - free[i][1]);
      if (d <= bd) { bd = d; best = j; }
    }
    if (best >= 0) { used.add(i); used.add(best); if (bd > 0) raw.push([free[i][0], free[i][1], free[best][0], free[best][1]]); continue; }
    // otherwise the nearest point on another segment
    let bp = null; bd = tol;
    for (const o of raw) {
      if (o === free[i][2]) continue;
      const dx = o[2] - o[0], dy = o[3] - o[1], L2 = dx * dx + dy * dy; if (!L2) continue;
      const t = Math.max(0, Math.min(1, ((free[i][0] - o[0]) * dx + (free[i][1] - o[1]) * dy) / L2));
      const q = [o[0] + dx * t, o[1] + dy * t], d = Math.hypot(q[0] - free[i][0], q[1] - free[i][1]);
      if (d > 0 && d <= bd) { bd = d; bp = q; }
    }
    if (bp) { used.add(i); raw.push([free[i][0], free[i][1], bp[0], bp[1]]); }
  }
}

function centroid(L) { let x = 0, y = 0; for (const p of L) { x += p[0]; y += p[1]; } return [x / L.length, y / L.length]; }

// Planar graph from raw segments [x1,y1,x2,y2] → faces {pts, area, bb, comp}
function facesOf(raw) {
  let ext = 0, bb = [Infinity, Infinity, -Infinity, -Infinity];
  for (const s of raw) {
    bb = [Math.min(bb[0], s[0], s[2]), Math.min(bb[1], s[1], s[3]), Math.max(bb[2], s[0], s[2]), Math.max(bb[3], s[1], s[3])];
  }
  ext = Math.max(bb[2] - bb[0], bb[3] - bb[1], 1e-9);
  const tol = ext * 1e-9 + 1e-12, mergeTol = ext * 1e-7 + 1e-10;
  const n = raw.length;
  // spatial grid for candidate pairs
  const cells = Math.max(1, Math.min(512, Math.ceil(Math.sqrt(n) * 1.5)));
  const cw = (bb[2] - bb[0]) / cells || 1, ch = (bb[3] - bb[1]) / cells || 1;
  const grid = new Map();
  const cellRange = (s) => [Math.floor((Math.min(s[0], s[2]) - bb[0]) / cw), Math.floor((Math.min(s[1], s[3]) - bb[1]) / ch),
    Math.floor((Math.max(s[0], s[2]) - bb[0]) / cw), Math.floor((Math.max(s[1], s[3]) - bb[1]) / ch)].map((v) => Math.max(0, Math.min(cells - 1, v)));
  raw.forEach((s, i) => { const [a, b, c, d] = cellRange(s); for (let x = a; x <= c; x++) for (let y = b; y <= d; y++) { const k = x * 4096 + y; let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(i); } });
  const splits = raw.map(() => [0, 1]);
  const stamp = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    const A = raw[i];
    const [a, b, c, d] = cellRange(A);
    for (let x = a; x <= c; x++) for (let y = b; y <= d; y++) {
      const l = grid.get(x * 4096 + y); if (!l) continue;
      for (const j of l) {
        if (j <= i || stamp[j] === i) continue;
        stamp[j] = i;
        segSeg(A, raw[j], tol, splits[i], splits[j]);
      }
    }
  }
  // nodes
  const nodes = [], nodeMap = new Map();
  const q = mergeTol * 4;
  const nodeOf = (x, y) => {
    const gx = Math.round(x / q), gy = Math.round(y / q);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const l = nodeMap.get((gx + dx) + ',' + (gy + dy));
      if (l) for (const k of l) if (Math.abs(nodes[k][0] - x) <= q && Math.abs(nodes[k][1] - y) <= q) return k;
    }
    const k = nodes.length; nodes.push([x, y]);
    const key = gx + ',' + gy; const l = nodeMap.get(key); if (l) l.push(k); else nodeMap.set(key, [k]);
    return k;
  };
  const edgeSet = new Set(), edges = [];
  raw.forEach((s, i) => {
    const ts = [...new Set(splits[i])].sort((a, b) => a - b);
    let prev = nodeOf(s[0], s[1]);
    for (let k = 1; k < ts.length; k++) {
      const t = ts[k];
      const cur = t >= 1 ? nodeOf(s[2], s[3]) : nodeOf(s[0] + (s[2] - s[0]) * t, s[1] + (s[3] - s[1]) * t);
      if (cur !== prev) {
        const key = prev < cur ? prev + '_' + cur : cur + '_' + prev;
        if (!edgeSet.has(key)) { edgeSet.add(key); edges.push([prev, cur]); }
      }
      prev = cur;
    }
  });
  // drop dangling edges
  const deg = new Int32Array(nodes.length);
  for (const [a, b] of edges) { deg[a]++; deg[b]++; }
  const alive = edges.map(() => true);
  const inc = nodes.map(() => []);
  edges.forEach(([a, b], k) => { inc[a].push(k); inc[b].push(k); });
  const stack = []; for (let v = 0; v < nodes.length; v++) if (deg[v] === 1) stack.push(v);
  while (stack.length) {
    const v = stack.pop();
    if (deg[v] !== 1) continue;
    for (const k of inc[v]) if (alive[k]) {
      alive[k] = false; const [a, b] = edges[k]; deg[a]--; deg[b]--;
      const o = a === v ? b : a; if (deg[o] === 1) stack.push(o);
    }
  }
  const E = edges.filter((_, k) => alive[k]);
  // components (union-find)
  const par = nodes.map((_, i) => i);
  const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  for (const [a, b] of E) par[find(a)] = find(b);
  // half-edges
  const hes = []; // {from,to,ang}
  const out = nodes.map(() => []);
  for (const [a, b] of E) {
    const i = hes.length;
    hes.push({ from: a, to: b, twin: i + 1, ang: Math.atan2(nodes[b][1] - nodes[a][1], nodes[b][0] - nodes[a][0]) });
    hes.push({ from: b, to: a, twin: i, ang: Math.atan2(nodes[a][1] - nodes[b][1], nodes[a][0] - nodes[b][0]) });
    out[a].push(i); out[b].push(i + 1);
  }
  for (const l of out) l.sort((x, y) => hes[x].ang - hes[y].ang);
  const posIn = new Int32Array(hes.length);
  out.forEach((l) => l.forEach((h, k) => { posIn[h] = k; }));
  const used = new Uint8Array(hes.length);
  const faces = [];
  for (let h0 = 0; h0 < hes.length; h0++) {
    if (used[h0]) continue;
    const pts = [];
    let h = h0, guard = 0;
    while (!used[h] && guard++ < hes.length + 2) {
      used[h] = 1;
      pts.push(nodes[hes[h].from]);
      const v = hes[h].to, l = out[v];
      const tw = hes[h].twin;
      h = l[(posIn[tw] - 1 + l.length) % l.length];
    }
    if (pts.length < 3) continue;
    const area = loopArea(pts);
    if (Math.abs(area) <= tol * ext) continue;
    faces.push({ pts, area, bb: loopsBBox([pts]), comp: find(hes[h0].from) });
  }
  return faces;
}

// segment-segment intersection, appending split params to ta / tb
function segSeg(A, B, tol, ta, tb) {
  const rx = A[2] - A[0], ry = A[3] - A[1], sx = B[2] - B[0], sy = B[3] - B[1];
  const LA = Math.hypot(rx, ry), LB = Math.hypot(sx, sy);
  if (Math.max(A[0], A[2]) < Math.min(B[0], B[2]) - tol || Math.max(B[0], B[2]) < Math.min(A[0], A[2]) - tol ||
    Math.max(A[1], A[3]) < Math.min(B[1], B[3]) - tol || Math.max(B[1], B[3]) < Math.min(A[1], A[3]) - tol) return;
  const den = rx * sy - ry * sx;
  const wx = B[0] - A[0], wy = B[1] - A[1];
  if (Math.abs(den) <= 1e-12 * LA * LB) {
    // parallel: collinear overlap adds each segment's ends that lie on the other
    if (Math.abs(wx * ry - wy * rx) / LA > tol) return;
    const proj = (x, y, S, L, Lx, Ly) => ((x - S[0]) * Lx + (y - S[1]) * Ly) / (L * L);
    for (const [x, y] of [[B[0], B[1]], [B[2], B[3]]]) { const t = proj(x, y, A, LA, rx, ry); if (t > 0 && t < 1) ta.push(t); }
    for (const [x, y] of [[A[0], A[1]], [A[2], A[3]]]) { const t = proj(x, y, B, LB, sx, sy); if (t > 0 && t < 1) tb.push(t); }
    return;
  }
  const t = (wx * sy - wy * sx) / den, u = (wx * ry - wy * rx) / den;
  const ea = tol / LA, eb = tol / LB;
  if (t < -ea || t > 1 + ea || u < -eb || u > 1 + eb) return;
  ta.push(Math.min(1, Math.max(0, t))); tb.push(Math.min(1, Math.max(0, u)));
}

// ---------------------------------------------------------------- pattern clipping

/**
 * Clip a hatch's pattern to its loops (even-odd). Returns { solid, segs:Float64Array [x1,y1,x2,y2,...], count,
 * dense, spacing } — spacing is the smallest line spacing used (world units), dense means it was cut short.
 */
export function hatchSegments(ent, doc, opts = {}) {
  const loops = (ent.loops || []).filter((L) => L && L.length >= 3);
  if (!loops.length) return { solid: false, segs: new Float64Array(0), count: 0, dense: false, spacing: Infinity };
  // the hatch's own definition (from a file) wins; an unknown name without one draws as ANSI31 rather than solid
  const pat = ent.patdef && ent.patdef.length ? { lines: ent.patdef } : (findPattern(ent.pattern || 'SOLID', doc) || PATTERNS.ANSI31);
  if (!pat.lines) return { solid: true, segs: new Float64Array(0), count: 0, dense: false, spacing: 0 };
  const maxSegs = opts.maxSegs || 400000, maxLines = opts.maxLines || 40000;
  const sc = ent.scale > 0 ? ent.scale : 1, ang = ent.angle || 0, org = ent.origin || [0, 0];
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const edges = [];
  for (const L of loops) for (let i = 0; i < L.length; i++) { const p = L[i], q = L[(i + 1) % L.length]; edges.push(p, q); }
  let out = new Float64Array(4096), cnt = 0, dense = false, spacing = Infinity;
  const push = (x1, y1, x2, y2) => {
    if (cnt * 4 + 4 > out.length) { const nb = new Float64Array(out.length * 2); nb.set(out); out = nb; }
    out[cnt * 4] = x1; out[cnt * 4 + 1] = y1; out[cnt * 4 + 2] = x2; out[cnt * 4 + 3] = y2; cnt++;
  };
  for (const fam of pat.lines) {
    if (cnt >= maxSegs) { dense = true; break; }
    const th = fam.a * D2R + ang, ux = Math.cos(th), uy = Math.sin(th), nx = -uy, ny = ux;
    const ox = org[0] + (fam.o[0] * ca - fam.o[1] * sa) * sc, oy = org[1] + (fam.o[0] * sa + fam.o[1] * ca) * sc;
    const dAlong = fam.d[0] * sc, dAcross = fam.d[1] * sc;
    if (Math.abs(dAcross) < 1e-12) continue;
    spacing = Math.min(spacing, Math.abs(dAcross));
    const c0 = ox * nx + oy * ny, t00 = ox * ux + oy * uy;
    // edge buckets by line index
    let vmin = Infinity, vmax = -Infinity;
    for (let i = 0; i < edges.length; i++) { const v = edges[i][0] * nx + edges[i][1] * ny; if (v < vmin) vmin = v; if (v > vmax) vmax = v; }
    let k0 = Math.ceil((vmin - c0) / dAcross), k1 = Math.floor((vmax - c0) / dAcross);
    if (k0 > k1) [k0, k1] = [k1, k0];
    if (k1 - k0 + 1 > maxLines) { dense = true; continue; }
    const nL = k1 - k0 + 1;
    const buckets = Array.from({ length: Math.max(0, nL) }, () => []);
    for (let i = 0; i < edges.length; i += 2) {
      const vp = edges[i][0] * nx + edges[i][1] * ny - c0, vq = edges[i + 1][0] * nx + edges[i + 1][1] * ny - c0;
      let a = Math.ceil(Math.min(vp, vq) / dAcross), b = Math.floor(Math.max(vp, vq) / dAcross);
      if (dAcross < 0) { a = Math.ceil(Math.max(vp, vq) / dAcross); b = Math.floor(Math.min(vp, vq) / dAcross); }
      for (let k = Math.max(a, k0); k <= Math.min(b, k1); k++) buckets[k - k0].push(i);
    }
    const dash = (fam.dash || []).map((v) => v * sc);
    const period = dash.reduce((t, v) => t + Math.abs(v), 0);
    const ts = [];
    for (let k = k0; k <= k1; k++) {
      const ck = c0 + k * dAcross;
      ts.length = 0;
      for (const i of buckets[k - k0]) {
        const p = edges[i], q = edges[i + 1];
        const vp = p[0] * nx + p[1] * ny - ck, vq = q[0] * nx + q[1] * ny - ck;
        if ((vp > 0) === (vq > 0)) continue;
        const tp = p[0] * ux + p[1] * uy, tq = q[0] * ux + q[1] * uy;
        ts.push(tp + (tq - tp) * (vp / (vp - vq)));
      }
      if (ts.length < 2) continue;
      ts.sort((a, b) => a - b);
      const bx = ck * nx, by = ck * ny;
      const P = (t) => [bx + t * ux, by + t * uy];
      const tOrg = t00 + k * dAlong;
      for (let m = 0; m + 1 < ts.length; m += 2) {
        const a = ts[m], b = ts[m + 1];
        if (b - a <= 1e-12) continue;
        if (!(period > 0)) { const A = P(a), B = P(b); push(A[0], A[1], B[0], B[1]); continue; }
        let st = tOrg + Math.floor((a - tOrg) / period) * period;
        let guard = 0;
        while (st <= b && guard++ < 1e6) {
          for (const v of dash) {
            if (st > b) break;
            if (v > 0) { const lo = Math.max(a, st), hi = Math.min(b, st + v); if (hi > lo) { const A = P(lo), B = P(hi); push(A[0], A[1], B[0], B[1]); } }
            else if (v === 0) { if (st >= a && st <= b) { const A = P(st); push(A[0], A[1], A[0], A[1]); } }
            st += Math.abs(v);
          }
          if (cnt >= maxSegs) { dense = true; break; }
        }
        if (cnt >= maxSegs) break;
      }
      if (cnt >= maxSegs) { dense = true; break; }
    }
  }
  return { solid: false, segs: out.subarray(0, cnt * 4), count: cnt, dense, spacing };
}

// ---------------------------------------------------------------- solid fill as trapezoids (for R12 export)

/** Split the even-odd filled loops into trapezoids [[x,y]x4] (bottom-left, bottom-right, top-right, top-left). */
export function solidTrapezoids(loops) {
  const edges = [];
  const ys = [];
  for (const L of loops || []) for (let i = 0; i < L.length; i++) {
    const p = L[i], q = L[(i + 1) % L.length];
    ys.push(p[1]);
    if (p[1] !== q[1]) edges.push(p[1] < q[1] ? [p, q] : [q, p]);
  }
  const Y = [...new Set(ys)].sort((a, b) => a - b);
  const out = [];
  const xAt = (e, y) => e[0][0] + (e[1][0] - e[0][0]) * (y - e[0][1]) / (e[1][1] - e[0][1]);
  for (let i = 0; i + 1 < Y.length; i++) {
    const y0 = Y[i], y1 = Y[i + 1], ym = (y0 + y1) / 2;
    if (y1 - y0 <= 1e-12) continue;
    const act = edges.filter((e) => e[0][1] <= ym && e[1][1] >= ym).map((e) => ({ m: xAt(e, ym), a: xAt(e, y0), b: xAt(e, y1) })).sort((p, q) => p.m - q.m);
    for (let k = 0; k + 1 < act.length; k += 2) {
      const L = act[k], R = act[k + 1];
      out.push([[L.a, y0], [R.a, y0], [R.b, y1], [L.b, y1]]);
    }
  }
  return out;
}

// ---------------------------------------------------------------- entity helpers

/** Transform loops with a 2x3 affine matrix [a,b,c,d,e,f]. */
export function transformLoops(loops, M) {
  return (loops || []).map((L) => L.map((p) => [M[0] * p[0] + M[2] * p[1] + M[4], M[1] * p[0] + M[3] * p[1] + M[5]]));
}

/** Pattern lines as plain line entities (for EXPLODE / R12 export). Solid hatches give closed polylines of the loops. */
export function hatchToLines(ent, doc) {
  const base = { layer: ent.layer, color: ent.color };
  const r = hatchSegments(ent, doc);
  if (r.solid) return (ent.loops || []).map((L) => ({ type: 'polyline', ...base, pts: L.map((p) => p.slice()), closed: true }));
  const out = [];
  for (let i = 0; i < r.count; i++) {
    const x1 = r.segs[i * 4], y1 = r.segs[i * 4 + 1], x2 = r.segs[i * 4 + 2], y2 = r.segs[i * 4 + 3];
    out.push({ type: 'line', ...base, x1, y1, x2, y2 });
  }
  return out;
}
