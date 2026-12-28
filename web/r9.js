// 2DCAD — round 9 commands: inquiry (AREA, MEASUREGEOM, MASSPROP), ALIGN, BOUNDARY, REGION and its booleans,
// PEDIT, REVERSE, BLEND, ROTATE / SCALE Reference, WIPEOUT, MLINE / MLSTYLE / MLEDIT, raster images, the newer
// dimensions (ordinate, arc length, jogged, QDIM, DIMSPACE), FIND, SCRIPT, VIEW, UCS, VPORTS and OPTIONS.
// Commands that need the screen or files reach the app through HOOKS, which app.js fills in.
import * as BU from './bulge.js';
import * as G from './geom.js';
import * as P from './cmdparse.js';
import * as HT from './hatch.js';
import * as AN from './annot.js';
import * as R from './r9geom.js';
import { CMDS, hatchBoundaryEnts, styleProp, curDimStyle, rememberDim } from './commands.js';

const { fmt, deg, normAng } = P;
const f4 = (n) => fmt(n, 4);
const hyp = Math.hypot;
const isPt = (v) => Array.isArray(v) && typeof v[0] === 'number';
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const L = (p, q) => ({ type: 'line', x1: p[0], y1: p[1], x2: q[0], y2: q[1] });
const near = (a, b, t) => hyp(a[0] - b[0], a[1] - b[1]) <= t;

/** Filled in by app.js: getView, setView, viewSize, tiles, pickFile, saveText, runScript, record, stopRecord, options, selectIds, redraw. */
export const HOOKS = {};
const hook = (c, name) => { const f = HOOKS[name]; if (!f) c.msg('Not available here.'); return f; };

async function askNum(c, prompt, def, test = () => true, err = 'Requires a number.') {
  for (;;) {
    const v = await c.string(`${prompt} <${fmt(def)}>:`, { default: String(def) });
    if (v === null || v === undefined) return null;
    const n = parseFloat(v);
    if (Number.isFinite(n) && test(n)) return n;
    c.msg(err);
  }
}
async function pickSel(c, prompt) {
  c.__sel = true; // the selection is cleared when the command ends
  const ids = await c.select(prompt || 'Select objects:');
  if (!ids || !ids.length) { c.msg('Nothing selected.'); return null; }
  return ids;
}
const ucsOrigin = (doc) => (doc.ucs && doc.ucs.o ? doc.ucs.o.slice() : [0, 0]);

// ---------------------------------------------------------------- inquiry
/** AREA by points or objects, with running Add / Subtract totals. Returns { area, perimeter } of the last measure. */
async function areaFlow(c) {
  let mode = null, total = 0, last = null;
  const fl = (v) => { const k = Math.max(0, Math.min(8, (c.doc.units && c.doc.units.luprec) ?? 4)); return (Math.abs(v) < 0.5 * 10 ** -k ? 0 : v).toFixed(k); }; // LUPREC places, trailing zeros kept
  const report = (a, p, label = 'Perimeter') => {
    last = { area: a, perimeter: p };
    c.st.area = a; c.st.perimeter = p;
    c.msg(`Area = ${fl(a)}, ${label} = ${fl(p)}`);
    if (mode) { total += mode === 'add' ? a : -a; c.msg(`Total area = ${fl(total)}`); }
  };
  for (;;) {
    const pre = mode === 'add' ? '(ADD mode) ' : mode === 'sub' ? '(SUBTRACT mode) ' : '';
    const kws = mode ? ['Object', mode === 'add' ? 'Subtract area' : 'Add area', 'eXit'] : ['Object', 'Add area', 'Subtract area', 'eXit'];
    const first = await c.point(`${pre}Specify first corner point or <${mode ? 'eXit' : 'Object'}>`, { keywords: kws, default: mode ? 'eXit' : 'Object' });
    if (first === null || first === undefined || first === 'eXit') { if (mode) c.msg(`Total area = ${fl(total)}`); return last; }
    if (first === 'Add area') { mode = 'add'; continue; }
    if (first === 'Subtract area') { mode = 'sub'; continue; }
    if (first === 'Object') {
      for (;;) {
        const pk = await c.entity(`${pre}Select objects:`, {});
        if (!pk || typeof pk === 'string') break;
        const sh = R.shapeOf(pk.ent);
        if (!sh) { c.msg('That object has no area.'); if (!mode) return last; continue; }
        report(sh.area, sh.perimeter, sh.label);
        if (!mode) return last;
      }
      if (!mode) return last;
      continue;
    }
    const pts = [[first[0], first[1]]]; // [x, y, bulge of the segment that starts there]
    const dirAt = () => { // travel direction at the last point (along the last segment, tangent for an arc)
      if (pts.length < 2) return [1, 0];
      const a = pts[pts.length - 2], b = pts[pts.length - 1];
      return BU.segTangent(a, b, a[2] || 0, 1);
    };
    const flatPreview = (extra) => { const all = extra ? [...pts, extra] : pts; return [{ type: 'polyline', pts: all.map((v) => v.slice()), closed: all.length > 2 }]; };
    let arc = false;
    for (;;) {
      const n = pts.length, lastP = pts[n - 1];
      if (arc) {
        const kws = ['Line', 'Second pt', ...(n > 1 ? ['Undo'] : [])];
        const q = await c.point(`${pre}Specify endpoint of arc or`, { base: lastP, keywords: kws, preview: (x) => { const b = BU.bulgeFromTangent(lastP, dirAt(), x); const tmp = pts.map((v) => v.slice()); tmp[n - 1][2] = b; tmp.push([x[0], x[1]]); return [{ type: 'polyline', pts: tmp, closed: tmp.length > 2 }]; } });
        if (q === 'Line') { arc = false; continue; }
        if (q === 'Undo') { if (n > 1) { pts.pop(); delete pts[pts.length - 1][2]; } continue; }
        if (q === 'Second pt') {
          const m = await c.point(`${pre}Specify second point on arc:`, { base: lastP }); if (!isPt(m)) continue;
          const e = await c.point(`${pre}Specify end point of arc:`, { base: m, preview: (x) => { const tmp = pts.map((v) => v.slice()); tmp[n - 1][2] = BU.bulgeFrom3(lastP, m, x); tmp.push([x[0], x[1]]); return [{ type: 'polyline', pts: tmp, closed: true }]; } });
          if (!isPt(e)) continue;
          pts[n - 1][2] = BU.bulgeFrom3(lastP, m, e); pts.push([e[0], e[1]]); continue;
        }
        if (!isPt(q)) break;
        pts[n - 1][2] = BU.bulgeFromTangent(lastP, dirAt(), q); pts.push([q[0], q[1]]); continue;
      }
      const kws = ['Arc', 'Length', 'Undo', ...(n > 2 ? ['Total'] : [])];
      const q = await c.point(`${pre}Specify next point or${n > 2 ? ' <Total>' : ''}`, { base: lastP, keywords: kws, default: n > 2 ? 'Total' : undefined, preview: (x) => flatPreview([x[0], x[1]]) });
      if (q === 'Total') break;
      if (q === 'Arc') { arc = true; continue; }
      if (q === 'Undo') { if (n > 1) { pts.pop(); delete pts[pts.length - 1][2]; } continue; }
      if (q === 'Length') {
        const L = await c.dist(`${pre}Specify length of line:`, { base: lastP }); if (typeof L !== 'number') continue;
        const d = dirAt(); pts.push([lastP[0] + d[0] * L, lastP[1] + d[1] * L]); continue;
      }
      if (!isPt(q)) break;
      pts.push([q[0], q[1]]);
    }
    if (pts.length < 3 && !pts.some((v) => v[2])) { c.msg('Needs at least three points.'); if (!mode) return last; continue; }
    { let per = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; per += BU.segLength(a, b, a[2] || 0); } report(Math.abs(BU.polyArea(pts)), per); }
    if (!mode) return last;
  }
}

function angleBetweenLines(a, b) {
  const u = [a.x2 - a.x1, a.y2 - a.y1], v = [b.x2 - b.x1, b.y2 - b.y1];
  let t = Math.abs(Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]));
  return t;
}

/** Distances from q to the nearest geometry straight left, right, up and down (MEASUREGEOM Quick). */
export function quickRays(ents, q, doc, far) {
  const out = [];
  for (const d of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const ray = L(q, [q[0] + d[0] * far, q[1] + d[1] * far]);
    const rb = [Math.min(ray.x1, ray.x2), Math.min(ray.y1, ray.y2), Math.max(ray.x1, ray.x2), Math.max(ray.y1, ray.y2)];
    let best = null, bd = Infinity;
    for (const e of ents) {
      let bb; try { bb = G.bbox(e, doc); } catch { continue; }
      if (!bb || bb[2] < rb[0] || bb[0] > rb[2] || bb[3] < rb[1] || bb[1] > rb[3]) continue;
      let xs = []; try { xs = G.intersect(ray, e, doc); } catch { xs = []; }
      for (const x of xs) { const t = (x[0] - q[0]) * d[0] + (x[1] - q[1]) * d[1]; if (t > 1e-9 && t < bd) { bd = t; best = x; } }
    }
    if (best) out.push({ dir: d, pt: best, d: bd });
  }
  return out;
}

function sumProps(list) {
  const t = { A: 0, Sx: 0, Sy: 0, Ixx: 0, Iyy: 0, Ixy: 0, per: 0, bb: [Infinity, Infinity, -Infinity, -Infinity] };
  for (const m of list) {
    t.A += m.area; t.Sx += m.area * m.centroid[0]; t.Sy += m.area * m.centroid[1];
    t.Ixx += m.Ixx; t.Iyy += m.Iyy; t.Ixy += m.Ixy; t.per += m.perimeter;
    t.bb = [Math.min(t.bb[0], m.bbox[0]), Math.min(t.bb[1], m.bbox[1]), Math.max(t.bb[2], m.bbox[2]), Math.max(t.bb[3], m.bbox[3])];
  }
  const cx = t.A ? t.Sx / t.A : 0, cy = t.A ? t.Sy / t.A : 0;
  const Icx = t.Ixx - t.A * cy * cy, Icy = t.Iyy - t.A * cx * cx, Icxy = t.Ixy - t.A * cx * cy;
  const avg = (Icx + Icy) / 2, rad = Math.sqrt(((Icx - Icy) / 2) ** 2 + Icxy * Icxy), pa = 0.5 * Math.atan2(-2 * Icxy, Icx - Icy);
  return { area: t.A, perimeter: t.per, bbox: t.bb, centroid: [cx, cy], Ixx: t.Ixx, Iyy: t.Iyy, Ixy: t.Ixy, kx: t.A ? Math.sqrt(Math.abs(t.Ixx / t.A)) : 0, ky: t.A ? Math.sqrt(Math.abs(t.Iyy / t.A)) : 0, I1: avg + rad, I2: avg - rad, principalAngle: pa };
}
/** Mass properties of one object (circles exact). */
export function entMassProps(e) {
  const sh = R.shapeOf(e);
  if (!sh || !sh.closed && e.type !== 'polyline') return null;
  if (sh.exact) {
    const { c: [x, y], r } = sh.exact, A = Math.PI * r * r;
    return { area: A, perimeter: 2 * Math.PI * r, bbox: [x - r, y - r, x + r, y + r], centroid: [x, y], Ixx: A * (y * y + r * r / 4), Iyy: A * (x * x + r * r / 4), Ixy: A * x * y };
  }
  if (!sh.loops.length) return null;
  return R.massProps(sh.loops, { perimeter: sh.perimeter });
}
export function massPropsText(m, n) {
  const g = (v) => fmt(v, 4).padStart(14);
  const a = m.principalAngle || 0;
  return [
    `----------------   ${n === 1 ? 'REGION' : 'REGIONS'} (${n})   ----------------`,
    `Area:                     ${g(m.area)}`,
    `Perimeter:                ${g(m.perimeter)}`,
    `Bounding box:         X: ${g(m.bbox[0])}  --  ${fmt(m.bbox[2], 4)}`,
    `                      Y: ${g(m.bbox[1])}  --  ${fmt(m.bbox[3], 4)}`,
    `Centroid:             X: ${g(m.centroid[0])}`,
    `                      Y: ${g(m.centroid[1])}`,
    `Moments of inertia:   X: ${g(m.Ixx)}`,
    `                      Y: ${g(m.Iyy)}`,
    `Product of inertia:  XY: ${g(m.Ixy)}`,
    `Radii of gyration:    X: ${g(m.kx)}`,
    `                      Y: ${g(m.ky)}`,
    'Principal moments and X-Y directions about centroid:',
    `                      I: ${g(m.I1)} along [${fmt(Math.cos(a), 4)} ${fmt(Math.sin(a), 4)}]`,
    `                      J: ${g(m.I2)} along [${fmt(-Math.sin(a), 4)} ${fmt(Math.cos(a), 4)}]`,
  ];
}

// ---------------------------------------------------------------- PEDIT helpers
function toPolyline(e) {
  if (e.type === 'line') return { type: 'polyline', pts: [[e.x1, e.y1], [e.x2, e.y2]], closed: false };
  if (e.type === 'arc') return { type: 'polyline', pts: arcBulgePts(e), closed: false };
  return null;
}
// an arc as a two-vertex polyline with a true arc segment
function arcBulgePts(e) {
  const sw = (((e.a2 - e.a1) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) || 2 * Math.PI;
  return [[e.cx + e.r * Math.cos(e.a1), e.cy + e.r * Math.sin(e.a1), Math.tan(sw / 4)], [e.cx + e.r * Math.cos(e.a1 + sw), e.cy + e.r * Math.sin(e.a1 + sw)]];
}
function endsOf(e) {
  if (e.type === 'line') return [[e.x1, e.y1], [e.x2, e.y2]];
  if (e.type === 'arc') return arcBulgePts(e);
  if (e.type === 'polyline' && !e.closed) return (e.pfit ? e.pfit.verts : e.pts).map((p) => p.slice());
  return null;
}
/** Join touching lines, arcs and open polylines onto the ends of pts (fuzz tol). Returns { pts, used:[ids], closed }. */
export function joinOnto(pts, cands, tol = 1e-6) {
  let P = pts.map((p) => p.slice());
  const used = [];
  let again = true;
  const pool = cands.map((e) => ({ e, p: endsOf(e) })).filter((x) => x.p && x.p.length >= 2);
  while (again) {
    again = false;
    for (const x of pool) {
      if (used.includes(x.e.id)) continue;
      const a = x.p[0], b = x.p[x.p.length - 1], s = P[0], t = P[P.length - 1];
      const tail = (Q) => { const T = P[P.length - 1], b0 = BU.bulgeOf(Q[0]); P = [...P.slice(0, -1), b0 ? [T[0], T[1], b0] : [T[0], T[1]], ...Q.slice(1)]; };
      if (near(t, a, tol)) tail(x.p);
      else if (near(t, b, tol)) tail(BU.reversePts(x.p, false));
      else if (near(s, b, tol)) P = [...x.p.slice(0, -1), ...P];
      else if (near(s, a, tol)) P = [...BU.reversePts(x.p, false).slice(0, -1), ...P];
      else continue;
      used.push(x.e.id); again = true;
    }
  }
  const closed = (P.length > 3 || (P.length > 2 && P.some((p) => BU.bulgeOf(p)))) && near(P[0], P[P.length - 1], tol);
  if (closed) P.pop();
  return { pts: P, used, closed };
}

// ---------------------------------------------------------------- multiline editing helpers
function nearestSeg(P, p) {
  let bi = 0, bd = Infinity, bq = P[0];
  for (let i = 0; i < P.length - 1; i++) {
    const a = P[i], b = P[i + 1], d = sub(b, a), L2 = d[0] * d[0] + d[1] * d[1] || 1e-300;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / L2));
    const q = [a[0] + d[0] * t, a[1] + d[1] * t], dd = hyp(q[0] - p[0], q[1] - p[1]);
    if (dd < bd) { bd = dd; bi = i; bq = q; }
  }
  return { i: bi, q: bq, d: bd };
}
function lineX(a, b, c2, d) {
  const r = sub(b, a), s = sub(d, c2), den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-15) return null;
  const t = ((c2[0] - a[0]) * s[1] - (c2[1] - a[1]) * s[0]) / den;
  return [a[0] + r[0] * t, a[1] + r[1] * t];
}
/** Cut the element lines of multiline A where they cross multiline B's band → plain lines. */
function cutMline(A, B, doc, keepSide) {
  const band = R.mlineBand(B, doc), out = [];
  for (const pl of R.mlineEnts(A, doc)) {
    const Pp = pl.pts;
    for (let i = 0; i < Pp.length - 1 + (pl.closed ? 1 : 0); i++) {
      const a = Pp[i], b = Pp[(i + 1) % Pp.length];
      for (const [p, q] of R.cutSegment(a, b, band, false)) {
        if (keepSide && !keepSide([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2])) continue;
        out.push({ ...L(p, q), layer: A.layer, color: pl.color ?? A.color });
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- dimension helpers
const dimSt = (c) => AN.dimScaled(AN.dimStyleOf(c.doc, styleProp(curDimStyle(c.doc))));
async function dimTextOpt(c, kw, val) {
  if (kw === 'Text' || kw === 'Mtext') {
    const t = await c.string(`Enter dimension text <${val}>:`, { default: '' });
    return t === null || t === undefined || t === '' ? undefined : t;
  }
  return undefined;
}
function shapePoints(e) {
  switch (e.type) {
    case 'line': return [[e.x1, e.y1], [e.x2, e.y2]];
    case 'polyline': return e.pts.map((p) => p.slice());
    case 'arc': { const s = G.snapPoints(e); return [...s.end, ...s.cen]; }
    case 'circle': return [[e.cx, e.cy]];
    case 'point': return [[e.x, e.y]];
    default: { try { const s = G.snapPoints(e); return [...s.end, ...s.ins]; } catch { return []; } }
  }
}
const uniqSorted = (vals, tol) => { const s = vals.slice().sort((a, b) => a - b), o = []; for (const v of s) if (!o.length || Math.abs(v - o[o.length - 1]) > tol) o.push(v); return o; };

// ---------------------------------------------------------------- FIND helpers
function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
export function findRegex(find, { matchCase = false, whole = false, wild = false } = {}) {
  // Use wildcards: * any run, ? any one character, # a digit, @ a letter, ~ at the start finds what does not match (left to the caller)
  const body = wild ? String(find).split('').map((ch) => (ch === '*' ? '.*?' : ch === '?' ? '.' : ch === '#' ? '\\d' : ch === '@' ? '[A-Za-z]' : escRe(ch))).join('') : escRe(find);
  return new RegExp(whole ? `\\b${body}\\b` : body, matchCase ? 'g' : 'gi');
}
/** Text fields of an object that FIND reads / changes: [{ kind, get, set }]. kind: text, table, dim, attr, hyperlink, hypdesc. */
function textFields(e) {
  const F = [];
  if (['text', 'mtext'].includes(e.type) && typeof e.text === 'string') F.push({ kind: 'text', get: (x) => x.text, set: (x, v) => ({ ...x, text: v }) });
  if (e.type === 'mleader' && typeof e.text === 'string') F.push({ kind: 'dim', get: (x) => x.text, set: (x, v) => ({ ...x, text: v }) });
  if (e.type === 'attdef') F.push({ kind: 'attr', get: (x) => x.def ?? '', set: (x, v) => ({ ...x, def: v }) });
  if (e.type === 'dim' && typeof e.text === 'string') F.push({ kind: 'dim', get: (x) => x.text, set: (x, v) => ({ ...x, text: v }) });
  if (e.type === 'insert' && Array.isArray(e.attribs)) e.attribs.forEach((a, i) => F.push({ kind: 'attr', get: (x) => String(x.attribs[i].value ?? ''), set: (x, v) => ({ ...x, attribs: x.attribs.map((b, j) => (j === i ? { ...b, value: v } : b)) }) }));
  if (e.type === 'table' && Array.isArray(e.cells)) {
    e.cells.forEach((row, r) => (row || []).forEach((cell, k) => {
      if (cell && typeof cell.text === 'string') F.push({ kind: 'table', get: (x) => x.cells[r][k].text, set: (x, v) => ({ ...x, cells: x.cells.map((rw, i) => (i === r ? rw.map((cl, j) => (j === k ? { ...cl, text: v } : cl)) : rw)) }) });
    }));
  }
  const hl = e.hyperlink || e.hyper;
  if (hl && typeof hl === 'object') {
    if (typeof hl.url === 'string') F.push({ kind: 'hyperlink', get: (x) => (x.hyperlink || x.hyper).url, set: (x, v) => (x.hyperlink ? { ...x, hyperlink: { ...x.hyperlink, url: v } } : { ...x, hyper: { ...x.hyper, url: v } }) });
    if (typeof hl.desc === 'string') F.push({ kind: 'hypdesc', get: (x) => (x.hyperlink || x.hyper).desc, set: (x, v) => (x.hyperlink ? { ...x, hyperlink: { ...x.hyperlink, desc: v } } : { ...x, hyper: { ...x.hyper, desc: v } }) });
  } else if (typeof hl === 'string') F.push({ kind: 'hyperlink', get: (x) => String(x.hyperlink || x.hyper), set: (x, v) => (x.hyperlink != null ? { ...x, hyperlink: v } : { ...x, hyper: v }) });
  return F;
}
/** Find (and optionally replace) text in objects → { hits, objects, changed:[new ents], found:[{id, text, kind}] }. opts.types: kinds to search (all when absent). */
export function findReplace(ents, find, repl, opts = {}) {
  const re = findRegex(find, opts);
  let hits = 0; const objects = [], changed = [], found = [];
  for (const e of ents) {
    let cur = e, n = 0;
    for (const fd of textFields(e)) {
      if (opts.types && !opts.types.has(fd.kind)) continue;
      const s = fd.get(cur); re.lastIndex = 0; const m = s.match(re);
      if (!m) continue;
      n += m.length; found.push({ id: e.id, text: s, kind: fd.kind });
      if (repl != null) cur = fd.set(cur, s.replace(re, String(repl).replace(/\$/g, '$$$$')));
    }
    if (n) { hits += n; objects.push(e.id); if (repl != null) changed.push(cur); }
  }
  return { hits, objects, changed, found };
}

// ---------------------------------------------------------------- the commands
export const R9_CMDS = {
  async AREA(c) { await areaFlow(c); },

  async MEASUREGEOM(c) {
    let first = true;
    for (;;) {
      const opt = await c.keyword(`Enter an option [Distance/Radius/Angle/ARea/Quick/eXit] <${first ? 'Distance' : 'eXit'}>:`, ['Distance', 'Radius', 'Angle', 'ARea', 'Quick', 'eXit'], first ? 'Distance' : 'eXit');
      if (!opt || opt === 'eXit') return;
      first = false;
      if (opt === 'Distance') {
        const a = await c.point('Specify first point:'); if (!isPt(a)) continue;
        const pts = [a];
        let multi = false;
        for (;;) {
          const b = await c.point(multi ? 'Specify next point or' : 'Specify second point or', { base: pts[pts.length - 1], keywords: multi ? ['Undo', 'Total'] : ['Multiple points'], preview: (q) => [{ type: 'dim', kind: 'aligned', p1: pts[pts.length - 1], p2: q, p3: q }] });
          if (b === 'Multiple points') { multi = true; continue; }
          if (b === 'Undo') { if (pts.length > 1) pts.pop(); continue; }
          if (!isPt(b)) break;
          pts.push(b);
          const p = pts[pts.length - 2], dx = b[0] - p[0], dy = b[1] - p[1];
          if (!multi) {
            c.msg(`Distance = ${f4(hyp(dx, dy))},  Angle in XY Plane = ${fmt(deg(normAng(Math.atan2(dy, dx))), 0)}°,  Angle from XY Plane = 0°`);
            c.msg(`Delta X = ${f4(dx)},  Delta Y = ${f4(dy)},  Delta Z = ${f4(0)}`);
            break;
          }
          c.msg(`Distance = ${f4(R.polyPerimeter(pts, false))}`);
        }
      } else if (opt === 'Radius') {
        const pk = await c.entity('Select arc or circle:', { types: ['arc', 'circle'] });
        if (pk && pk.ent) { c.msg(`Radius = ${f4(pk.ent.r)}`); c.msg(`Diameter = ${f4(2 * pk.ent.r)}`); }
      } else if (opt === 'Angle') {
        const pk = await c.entity('Select arc, circle, line, or <Specify vertex>:', { types: ['arc', 'circle', 'line'] });
        let a = null;
        if (pk && pk.ent && pk.ent.type === 'arc') a = (normAng(pk.ent.a2 - pk.ent.a1) || Math.PI * 2);
        else if (pk && pk.ent && pk.ent.type === 'line') {
          const q = await c.entity('Select second line:', { types: ['line'] });
          if (q && q.ent) a = angleBetweenLines(pk.ent, q.ent);
        } else if (pk && pk.ent && pk.ent.type === 'circle') {
          const e = pk.ent, cc = [e.cx, e.cy];
          const b = await c.point('Specify second angle endpoint:', { base: cc });
          if (isPt(b)) a = Math.abs(normAng(Math.atan2(b[1] - cc[1], b[0] - cc[0]) - Math.atan2(pk.pt[1] - cc[1], pk.pt[0] - cc[0])));
        } else {
          const v = await c.point('Specify angle vertex:'); if (!isPt(v)) continue;
          const p1 = await c.point('Specify first angle endpoint:', { base: v }); if (!isPt(p1)) continue;
          const p2 = await c.point('Specify second angle endpoint:', { base: v }); if (!isPt(p2)) continue;
          a = Math.abs(normAng(Math.atan2(p2[1] - v[1], p2[0] - v[0]) - Math.atan2(p1[1] - v[1], p1[0] - v[0])));
          if (a > Math.PI) a = 2 * Math.PI - a;
        }
        if (a != null) c.msg(`Angle = ${fmt(deg(a), 0)}°`);
      } else if (opt === 'ARea') await areaFlow(c);
      else if (opt === 'Quick') {
        const ents = c.visibleEnts().filter((e) => e.type !== 'text' && e.type !== 'mtext').slice(0, 4000);
        const far = () => (c.pickTol ? c.pickTol() * 400 : 1e4);
        const show = (q) => {
          const hits = quickRays(ents, q, c.doc, far());
          const out = [], th = (c.pickTol ? c.pickTol() : 0.5) * 2;
          for (const hh of hits) {
            out.push(L(q, hh.pt));
            const m = [(q[0] + hh.pt[0]) / 2, (q[1] + hh.pt[1]) / 2];
            out.push({ type: 'text', x: m[0], y: m[1] + th * 0.3, h: th, rot: 0, text: fmt(hh.d, 4), align: 'center' });
          }
          return out;
        };
        for (;;) {
          const q = await c.point('Move the cursor over geometry; click to list the distances (Enter to finish)', { preview: show, rubber: false });
          if (!isPt(q)) break;
          const hits = quickRays(ents, q, c.doc, far());
          { // a click inside a closed area also reports its area and perimeter
            let loops = null; try { const flat = []; for (const e of ents) { if (e.type === 'insert') { try { flat.push(...G.expandInsert(e, c.doc)); } catch { /* */ } } else flat.push(e); } loops = HT.buildRegions(flat.slice(0, 6000)).pick(q, 'normal'); } catch { loops = null; }
            if (loops && loops.length) { const per = loops.reduce((t, L0) => t + L0.reduce((u, p, i) => u + Math.hypot(L0[(i + 1) % L0.length][0] - p[0], L0[(i + 1) % L0.length][1] - p[1]), 0), 0); c.msg(`Area = ${f4(HT.hatchArea(loops))}, Perimeter = ${f4(per)}`); }
          }
          if (!hits.length) c.msg('No geometry straight across from that point.');
          const name = (d) => (d[0] > 0 ? 'Right' : d[0] < 0 ? 'Left' : d[1] > 0 ? 'Up' : 'Down');
          for (const hh of hits) c.msg(`${name(hh.dir).padEnd(5)} ${f4(hh.d)}`);
        }
      }
    }
  },

  async MASSPROP(c) {
    const ids = await pickSel(c, 'Select objects:'); if (!ids) return;
    const list = [];
    for (const id of ids) { const e = c.get(id); const m = e && entMassProps(e); if (m) list.push(m); }
    if (!list.length) { c.msg('No closed shapes or regions selected.'); return; }
    const m = list.length === 1 ? { ...list[0], ...sumProps(list) } : sumProps(list);
    const lines = massPropsText(m, list.length);
    for (const s of lines) c.msg(s);
    const w = await c.keyword('Write analysis to a file? [Yes/No] <N>:', ['Yes', 'No'], 'No');
    if (w === 'Yes') { const f = hook(c, 'saveText'); if (f) await f('drawing.mpr', lines.join('\r\n') + '\r\n'); }
  },

  // ---------------------------------------------------------------- modify
  async ALIGN(c) {
    const ids = await pickSel(c); if (!ids) return;
    const s1 = await c.point('Specify first source point:'); if (!isPt(s1)) return;
    const d1 = await c.point('Specify first destination point:', { base: s1 }); if (!isPt(d1)) return;
    const s2 = await c.point('Specify second source point or <continue>:');
    let d2 = null;
    if (isPt(s2)) {
      d2 = await c.point('Specify second destination point:', { base: s2 });
      if (!isPt(d2)) return;
      await c.point('Specify third source point or <continue>:'); // 2D: the third pair changes nothing
    }
    let scale = false;
    if (d2) { const k = await c.keyword('Scale objects based on alignment points? [Yes/No] <N>:', ['Yes', 'No'], 'No'); if (!k) return; scale = k === 'Yes'; }
    const M = R.alignMatrix(s1, d1, isPt(s2) ? s2 : null, d2, scale);
    for (const id of ids) { const e = c.get(id); if (e) c.update({ ...G.transform(e, M), id: e.id }); }
    c.clearSel();
  },

  async REVERSE(c) {
    const ids = await pickSel(c, 'Select lines, polylines, splines or multilines to reverse:'); if (!ids) return;
    let n = 0;
    for (const id of ids) { const e = c.get(id); const r = e && R.reverseEnt(e); if (r) { c.update({ ...r, id: e.id }); n++; } }
    c.msg(`${n} object(s) direction has been reversed.`);
    c.clearSel();
  },

  async BOUNDARY(c) {
    let kind = c.st.boType || 'Polyline', islands = c.st.boIslands !== false;
    let index = null;
    const getIndex = () => { if (!index) { const b = hatchBoundaryEnts(c); index = HT.buildRegions(b.ents, { islands: islands ? b.islands : [] }); } return index; };
    let made = 0;
    for (;;) {
      c.msg(`Object type: ${kind}   Island detection: ${islands ? 'On' : 'Off'}`);
      const p = await c.point('Pick internal point or', { keywords: ['Object type', 'Islands'], rubber: false, preview: (q) => { const Lp = getIndex().pick(q, islands ? 'normal' : 'outer'); return Lp ? Lp.map((x) => ({ type: 'polyline', pts: x, closed: true })) : []; } });
      if (p === 'Object type') { const k = await c.keyword('Enter type of boundary object [Region/Polyline] <' + kind + '>:', ['Region', 'Polyline'], kind); if (k) kind = c.st.boType = k; continue; }
      if (p === 'Islands') { const k = await c.keyword('Detect islands? [Yes/No] <' + (islands ? 'Yes' : 'No') + '>:', ['Yes', 'No'], islands ? 'Yes' : 'No'); if (k) { islands = c.st.boIslands = k === 'Yes'; index = null; } continue; }
      if (!isPt(p)) break;
      const loops = getIndex().pick(p, islands ? 'normal' : 'outer');
      if (!loops) { c.msg('Valid boundary not found.'); continue; }
      if (kind === 'Region') { c.add({ type: 'region', loops: loops.map((x) => x.map((q) => q.slice())) }); made++; }
      else for (const x of loops) { c.add({ type: 'polyline', pts: x.map((q) => q.slice()), closed: true }); made++; }
      index = null;
    }
    c.msg(`BOUNDARY created ${made} ${kind === 'Region' ? 'region' : 'polyline'}${made === 1 ? '' : 's'}`);
  },

  async REGION(c) {
    const ids = await pickSel(c); if (!ids) return;
    const ents = ids.map((id) => c.get(id)).filter((e) => e && ['line', 'arc', 'circle', 'polyline'].includes(e.type));
    const closed = [], open = [];
    for (const e of ents) (e.type === 'circle' || (e.type === 'polyline' && e.closed) ? closed : open).push(e);
    const loops = [];
    const usedIds = [];
    for (const e of closed) { const sh = R.shapeOf(e); if (sh && sh.loops[0]) { loops.push(sh.loops[0]); usedIds.push(e.id); } }
    // chains of lines, arcs and open polylines that close on themselves
    let rest = open.slice();
    while (rest.length) {
      const e0 = rest.shift(), p0 = endsOf(e0);
      if (!p0) continue;
      const j = joinOnto(p0, rest, Math.max(1e-6, (c.pickTol ? c.pickTol() : 1) * 0.01));
      if (j.closed) { loops.push(j.pts); usedIds.push(e0.id, ...j.used); rest = rest.filter((x) => !j.used.includes(x.id)); }
    }
    c.msg(`${loops.length} loop${loops.length === 1 ? '' : 's'} extracted.`);
    if (!loops.length) return;
    for (const Lp of loops) c.add({ type: 'region', loops: [Lp], layer: c.get(usedIds[0]).layer });
    c.remove(usedIds);
    c.msg(`${loops.length} Region${loops.length === 1 ? '' : 's'} created.`);
  },
  UNION: (c) => boolCmd(c, 'union'),
  SUBTRACT: (c) => boolCmd(c, 'subtract'),
  INTERSECT: (c) => boolCmd(c, 'intersect'),

  async PEDIT(c) {
    let pk = await c.entity('Select polyline or', { types: ['polyline', 'line', 'arc'], keywords: ['Multiple'] });
    if (!pk) return;
    let ids;
    if (pk === 'Multiple') {
      const sel = await pickSel(c); if (!sel) return;
      ids = sel.filter((id) => { const e = c.get(id); return e && ['polyline', 'line', 'arc'].includes(e.type); });
    } else if (typeof pk === 'string') return;
    else ids = [pk.ent.id];
    if (ids.some((id) => c.get(id).type !== 'polyline')) {
      const k = HOOKS.getVar && HOOKS.getVar('PEDITACCEPT') === 1 ? 'Yes' : await c.keyword(`${ids.length > 1 ? 'Convert Lines, Arcs and Splines to polylines' : 'Object selected is not a polyline. Do you want to turn it into one'}? [Yes/No] <Y>:`, ['Yes', 'No'], 'Yes');
      if (k !== 'Yes') { ids = ids.filter((id) => c.get(id).type === 'polyline'); }
      else ids = ids.map((id) => { const e = c.get(id); if (e.type === 'polyline') return id; const pl = toPolyline(e); const n = c.replace(id, [pl]); return n[0].id; });
    }
    if (!ids.length) return;
    const multi = ids.length > 1;
    const undo = [];
    const snap = () => undo.push(ids.map((id) => ({ ...c.get(id) })));
    const each = (fn) => { snap(); for (const id of ids) { const e = c.get(id); if (e) { const n = fn(e); if (n) c.update({ ...n, id: e.id }); } } };
    for (;;) {
      const e0 = c.get(ids[0]);
      const kws = [e0 && e0.closed && !multi ? 'Open' : 'Close', ...(multi ? ['Open'] : []), 'Join', 'Width', ...(multi ? [] : ['Edit vertex']), 'Fit', 'Spline', 'Decurve', 'Ltype gen', 'Reverse', 'Undo'];
      const k = await c.keyword(`Enter an option [${kws.join('/')}]:`, kws, '');
      if (!k) break;
      if (k === 'Close' || k === 'Open') each((e) => ({ ...e, closed: k === 'Close', ...(e.pfit ? { pts: e.pfit.mode === 'spline' ? R.splineFramePts(e.pfit.verts, k === 'Close') : R.fitPts(e.pfit.verts, k === 'Close') } : {}) }));
      else if (k === 'Width') {
        const w = await c.dist('Specify new width for all segments', { default: e0.cw || 0 });
        if (typeof w === 'number' && w >= 0) each((e) => { const n = { ...e }; delete n.widths; if (w > 0) n.cw = w; else delete n.cw; return n; });
      } else if (k === 'Fit' || k === 'Spline') each((e) => { const verts = e.pfit ? e.pfit.verts : e.pts; return { ...e, pts: k === 'Fit' ? R.fitPts(verts, !!e.closed) : R.splineFramePts(verts, !!e.closed), pfit: { mode: k.toLowerCase(), verts: verts.map((p) => p.slice()) } }; });
      else if (k === 'Decurve') each((e) => { if (!e.pfit && !BU.hasBulges(e)) return null; const n = { ...e, pts: BU.straightPts(e.pfit ? e.pfit.verts : e.pts) }; delete n.pfit; return n; });
      else if (k === 'Reverse') each((e) => R.reverseEnt(e));
      else if (k === 'Ltype gen') { const on = await c.keyword('Full PLINE linetype ON/OFF <Off>:', ['ON', 'OFF'], 'OFF'); if (on) each((e) => ({ ...e, plinegen: on === 'ON' })); }
      else if (k === 'Undo') { const u = undo.pop(); if (!u) { c.msg('Nothing to undo.'); continue; } for (const e of u) c.update(e); }
      else if (k === 'Join') {
        c.__sel = true;
        const sel = await c.select('Select objects:'); if (!sel || !sel.length) continue;
        let fuzz = 1e-6;
        if (multi) { const v = await c.dist('Enter fuzz distance', { default: 0 }); if (typeof v === 'number' && v > 0) fuzz = v; }
        snap();
        let joined = 0;
        for (const id of ids) {
          const e = c.get(id); if (!e || e.closed) continue;
          const cands = sel.filter((x) => x !== id && !ids.includes(x)).map((x) => c.get(x)).filter(Boolean);
          const j = joinOnto(e.pfit ? e.pfit.verts : e.pts, cands, fuzz);
          if (!j.used.length) continue;
          const n = { ...e, pts: j.pts, closed: j.closed }; delete n.pfit;
          c.update(n); c.remove(j.used); joined += j.used.length;
          sel.splice(0, sel.length, ...sel.filter((x) => !j.used.includes(x)));
        }
        c.msg(`${joined} segment${joined === 1 ? '' : 's'} added to polyline`);
      } else if (k === 'Edit vertex') {
        let i = 0;
        for (;;) {
          const e = c.get(ids[0]); const V = e.pts;
          i = Math.max(0, Math.min(V.length - 1, i));
          const at = V[i], tick = (c.pickTol ? c.pickTol() : 1) * 1.5;
          const mk = () => [{ type: 'line', x1: at[0] - tick, y1: at[1] - tick, x2: at[0] + tick, y2: at[1] + tick }, { type: 'line', x1: at[0] - tick, y1: at[1] + tick, x2: at[0] + tick, y2: at[1] - tick }];
          const v = await c.point('Enter a vertex editing option', { keywords: ['Next', 'Previous', 'Insert', 'Move', 'Straighten', 'eXit'], default: 'Next', preview: mk, rubber: false });
          if (v === 'eXit' || v === null || v === undefined) break;
          if (v === 'Next') i = (i + 1) % V.length;
          else if (v === 'Previous') i = (i - 1 + V.length) % V.length;
          else if (v === 'Insert') { const q = await c.point('Specify location for new vertex:', { base: at }); if (isPt(q)) { snap(); const N = V.map((p) => p.slice()); N.splice(i + 1, 0, q); const n = { ...e, pts: N }; delete n.pfit; c.update(n); i++; } }
          else if (v === 'Move') { const q = await c.point('Specify new location for marked vertex:', { base: at }); if (isPt(q)) { snap(); const N = V.map((p) => p.slice()); N[i] = q; const n = { ...e, pts: N }; delete n.pfit; c.update(n); } }
          else if (v === 'Straighten') { const q = await c.keyword('Enter an option [Next/Previous/Go/eXit] <N>:', ['Next', 'Go', 'eXit'], 'Next'); if (q === 'Go' && i < V.length - 2) { snap(); const N = V.map((p) => p.slice()); N.splice(i + 1, 1); c.update({ ...e, pts: N }); } }
        }
      }
    }
  },

  async BLEND(c) {
    const pick = async (msg) => { const pk = await c.entity(msg, { types: ['line', 'arc', 'polyline'] }); return pk && pk.ent ? pk : null; };
    const a = await pick('Select first object:'); if (!a) return;
    const b = await pick('Select second object:'); if (!b) return;
    const endTan = (pk) => {
      const e = pk.ent;
      if (e.type === 'line') { const p = [e.x1, e.y1], q = [e.x2, e.y2]; return hyp(pk.pt[0] - p[0], pk.pt[1] - p[1]) < hyp(pk.pt[0] - q[0], pk.pt[1] - q[1]) ? { p, t: sub(p, q) } : { p: q, t: sub(q, p) }; }
      if (e.type === 'arc') {
        const s = [e.cx + e.r * Math.cos(e.a1), e.cy + e.r * Math.sin(e.a1)], t = [e.cx + e.r * Math.cos(e.a2), e.cy + e.r * Math.sin(e.a2)];
        return hyp(pk.pt[0] - s[0], pk.pt[1] - s[1]) < hyp(pk.pt[0] - t[0], pk.pt[1] - t[1]) ? { p: s, t: [Math.sin(e.a1), -Math.cos(e.a1)] } : { p: t, t: [-Math.sin(e.a2), Math.cos(e.a2)] };
      }
      const V = e.pts, n = V.length;
      return hyp(pk.pt[0] - V[0][0], pk.pt[1] - V[0][1]) < hyp(pk.pt[0] - V[n - 1][0], pk.pt[1] - V[n - 1][1]) ? { p: V[0], t: sub(V[0], V[1]) } : { p: V[n - 1], t: sub(V[n - 1], V[n - 2]) };
    };
    const A = endTan(a), B = endTan(b);
    const pts = R.blendPts(A.p, A.t, B.p, [-B.t[0], -B.t[1]]);
    c.add({ type: 'polyline', pts, closed: false });
  },

  // ---------------------------------------------------------------- draw
  async WIPEOUT(c) {
    for (;;) {
      const p = await c.point('Specify first point or', { keywords: ['Frames', 'Polyline'], default: 'Polyline' });
      if (p === 'Frames') {
        const cur = c.doc.wipeoutFrame == null ? 1 : c.doc.wipeoutFrame;
        const k = await c.keyword(`Enter mode [ON/OFF/Display but not plot] <${cur === 0 ? 'OFF' : cur === 2 ? 'Display but not plot' : 'ON'}>:`, ['ON', 'OFF', 'Display but not plot'], cur === 0 ? 'OFF' : cur === 2 ? 'Display but not plot' : 'ON');
        if (k) c.editDoc((d) => { d.wipeoutFrame = k === 'ON' ? 1 : k === 'OFF' ? 0 : 2; });
        return;
      }
      if (p === 'Polyline' || p === null || p === undefined) {
        if (p === null || p === undefined) { if (p === null) return; }
        const pk = await c.entity('Select a closed polyline:', { types: ['polyline'] });
        if (!pk || !pk.ent) return;
        if (!pk.ent.closed || pk.ent.pts.length < 3) { c.msg('The polyline must be closed and made of line segments only.'); continue; }
        c.add({ type: 'wipeout', pts: pk.ent.pts.map((q) => q.slice()), layer: pk.ent.layer });
        const k = await c.keyword('Erase polyline? [Yes/No] <No>:', ['Yes', 'No'], 'No');
        if (k === 'Yes') c.remove([pk.ent.id]);
        return;
      }
      if (!isPt(p)) return;
      const pts = [p];
      for (;;) {
        const q = await c.point('Specify next point or', { base: pts[pts.length - 1], keywords: pts.length > 1 ? ['Undo'] : [], preview: (x) => [{ type: 'polyline', pts: [...pts, x], closed: pts.length > 1 }] });
        if (q === 'Undo') { if (pts.length > 1) pts.pop(); continue; }
        if (!isPt(q)) break;
        pts.push(q);
      }
      if (pts.length >= 3) c.add({ type: 'wipeout', pts });
      return;
    }
  },

  async MLINE(c) {
    const st = c.st;
    if (!st.mlJust) st.mlJust = 'top';
    if (!(st.mlScale > 0)) st.mlScale = 20;
    st.mlStyle = c.doc.cmlstyle || st.mlStyle || 'STANDARD';
    const JW = { top: 'Top', zero: 'Zero', bottom: 'Bottom' };
    let first;
    for (;;) {
      c.msg(`Current settings: Justification = ${JW[st.mlJust]}, Scale = ${fmt(st.mlScale, 2)}, Style = ${R.mlStyleOf(c.doc, st.mlStyle).name}`);
      first = await c.point('Specify start point or', { keywords: ['Justification', 'Scale', 'STyle'] });
      if (first === 'Justification') { const k = await c.keyword(`Enter justification type [Top/Zero/Bottom] <${st.mlJust}>:`, ['Top', 'Zero', 'Bottom'], JW[st.mlJust]); if (k) st.mlJust = k.toLowerCase(); continue; }
      if (first === 'Scale') { const v = await askNum(c, 'Enter mline scale', st.mlScale, (n) => n !== 0, 'Requires a non-zero number.'); if (v != null) st.mlScale = v; continue; }
      if (first === 'STyle') {
        const s = await c.string('Enter mline style name or [?]:', {});
        if (s === '?') { for (const n of ['STANDARD', ...Object.keys(c.doc.mlstyles || {}).filter((x) => x.toUpperCase() !== 'STANDARD')]) c.msg(`  ${n}`); continue; }
        if (s) { const found = R.mlStyleOf(c.doc, s); if (found.name.toUpperCase() !== s.trim().toUpperCase()) c.msg(`Cannot find multiline style "${s}". Use MLSTYLE to create it.`); else { st.mlStyle = found.name; c.editDoc((d) => { d.cmlstyle = found.name; }); } }
        continue;
      }
      break;
    }
    if (!isPt(first)) return;
    const pts = [first];
    const mk = (P2, closed = false) => ({ type: 'mline', pts: P2, closed, scale: st.mlScale, just: st.mlJust, ...(st.mlStyle && st.mlStyle !== 'STANDARD' ? { style: st.mlStyle } : {}) });
    for (;;) {
      const q = await c.point('Specify next point or', { base: pts[pts.length - 1], keywords: pts.length >= 3 ? ['Close', 'Undo'] : pts.length >= 2 ? ['Undo'] : [], preview: (x) => [mk([...pts, x])] });
      if (q === 'Undo') { if (pts.length > 1) pts.pop(); continue; }
      if (q === 'Close') { c.add(mk(pts, true)); return; }
      if (!isPt(q)) break;
      if (hyp(q[0] - pts[pts.length - 1][0], q[1] - pts[pts.length - 1][1]) > 1e-12) pts.push(q);
    }
    if (pts.length >= 2) c.add(mk(pts));
  },

  async MLSTYLE(c) {
    for (;;) {
      const cur = R.mlStyleOf(c.doc, c.doc.cmlstyle).name;
      c.msg(`Current multiline style: ${cur}`);
      const k = await c.keyword('Enter an option [New/Set current/List/Delete] <exit>:', ['New', 'Set current', 'List', 'Delete'], '');
      if (!k) return;
      const all = c.doc.mlstyles || {};
      if (k === 'List') {
        for (const n of ['STANDARD', ...Object.keys(all).filter((x) => x.toUpperCase() !== 'STANDARD')]) { const s = R.mlStyleOf(c.doc, n); c.msg(`${n === cur ? '*' : ' '} ${n.padEnd(16)} elements ${s.elements.map((e) => fmt(e.offset, 3)).join(', ')}${s.caps ? '  capped' : ''}`); }
        continue;
      }
      const name = await c.string(k === 'New' ? 'Name of new multiline style:' : 'Multiline style name:', {});
      if (!name || !name.trim()) continue;
      const nm = name.trim();
      if (k === 'New') {
        if (!/^[^<>/\\":;?*|=,`]{1,255}$/.test(nm)) { c.msg('Invalid style name.'); continue; }
        const o = await c.string('Element offsets, separated by commas <0.5,-0.5>:', { default: '0.5,-0.5' });
        const offs = String(o || '0.5,-0.5').split(',').map((v) => parseFloat(v)).filter(Number.isFinite);
        if (!offs.length) { c.msg('Needs at least one offset.'); continue; }
        const cap = await c.keyword('Cap the ends with lines? [Yes/No] <No>:', ['Yes', 'No'], 'No');
        c.editDoc((d) => { d.mlstyles = { ...(d.mlstyles || {}), [nm.toUpperCase()]: { elements: offs.sort((a, b) => b - a).map((offset) => ({ offset })), caps: cap === 'Yes' } }; d.cmlstyle = nm.toUpperCase(); });
        c.st.mlStyle = nm.toUpperCase();
      } else if (k === 'Set current') {
        const s = R.mlStyleOf(c.doc, nm);
        if (s.name.toUpperCase() !== nm.toUpperCase()) { c.msg(`Cannot find multiline style "${nm}".`); continue; }
        c.editDoc((d) => { d.cmlstyle = s.name; }); c.st.mlStyle = s.name;
      } else if (k === 'Delete') {
        if (nm.toUpperCase() === 'STANDARD') { c.msg('The STANDARD style can\'t be deleted.'); continue; }
        if (c.doc.ents.some((e) => e.type === 'mline' && String(e.style || '').toUpperCase() === nm.toUpperCase())) { c.msg('That style is in use.'); continue; }
        c.editDoc((d) => { const m = { ...(d.mlstyles || {}) }; for (const key of Object.keys(m)) if (key.toUpperCase() === nm.toUpperCase()) delete m[key]; d.mlstyles = m; if (String(d.cmlstyle || '').toUpperCase() === nm.toUpperCase()) delete d.cmlstyle; });
      }
    }
  },

  async MLEDIT(c) {
    const OPTS = ['CC', 'OC', 'MC', 'CT', 'OT', 'CJ', 'AV', 'DV'];
    c.msg('Tools: CC closed cross, OC open cross, MC merged cross, CT closed tee, OT open tee, CJ corner joint, AV add vertex, DV delete vertex');
    const k = await c.keyword('Enter mline editing option [CC/OC/MC/CT/OT/CJ/AV/DV] <CJ>:', OPTS, 'CJ');
    if (!k) return;
    const pickM = async (msg) => { const pk = await c.entity(msg, { types: ['mline'] }); return pk && pk.ent ? pk : null; };
    if (k === 'AV' || k === 'DV') {
      for (;;) {
        const pk = await pickM('Select mline:'); if (!pk) return;
        const e = pk.ent, V = e.pts;
        if (k === 'AV') { const s = nearestSeg(V, pk.pt); const N = V.map((p) => p.slice()); N.splice(s.i + 1, 0, s.q); c.update({ ...e, pts: N }); }
        else {
          if (V.length <= 2) { c.msg('A multiline needs at least two vertices.'); continue; }
          let bi = 0; V.forEach((p, i) => { if (hyp(p[0] - pk.pt[0], p[1] - pk.pt[1]) < hyp(V[bi][0] - pk.pt[0], V[bi][1] - pk.pt[1])) bi = i; });
          c.update({ ...e, pts: V.filter((_, i) => i !== bi) });
        }
      }
    }
    const a = await pickM('Select first mline:'); if (!a) return;
    const b = await pickM('Select second mline:'); if (!b) return;
    if (a.ent.id === b.ent.id) { c.msg('Select two different multilines.'); return; }
    const A = a.ent, B = b.ent;
    if (k === 'CJ') {
      const endA = hyp(a.pt[0] - A.pts[0][0], a.pt[1] - A.pts[0][1]) < hyp(a.pt[0] - A.pts.at(-1)[0], a.pt[1] - A.pts.at(-1)[1]) ? 0 : A.pts.length - 1;
      const endB = hyp(b.pt[0] - B.pts[0][0], b.pt[1] - B.pts[0][1]) < hyp(b.pt[0] - B.pts.at(-1)[0], b.pt[1] - B.pts.at(-1)[1]) ? 0 : B.pts.length - 1;
      const sa = endA === 0 ? [A.pts[0], A.pts[1]] : [A.pts.at(-1), A.pts.at(-2)];
      const sb = endB === 0 ? [B.pts[0], B.pts[1]] : [B.pts.at(-1), B.pts.at(-2)];
      const X = lineX(sa[0], sa[1], sb[0], sb[1]);
      if (!X) { c.msg('The multilines are parallel.'); return; }
      const PA = (endA === 0 ? A.pts.slice().reverse() : A.pts.slice()).map((p) => p.slice()); PA[PA.length - 1] = X;
      const PB = (endB === 0 ? B.pts.slice() : B.pts.slice().reverse()).map((p) => p.slice()); PB[0] = X;
      if ((A.style || 'STANDARD') === (B.style || 'STANDARD') && (A.scale ?? 1) === (B.scale ?? 1) && (A.just || 'top') === (B.just || 'top') && !A.closed && !B.closed) {
        c.update({ ...A, pts: [...PA, ...PB.slice(1)] }); c.remove([B.id]);
      } else {
        c.update({ ...A, pts: endA === 0 ? PA.slice().reverse() : PA });
        c.update({ ...B, pts: endB === 0 ? PB : PB.slice().reverse() });
      }
      return;
    }
    // crosses and tees: shown by turning the multilines into lines
    let keep = null;
    if (k === 'CT' || k === 'OT') { // stem A stops at B: drop the part of A beyond B's center line
      const s = nearestSeg(B.pts, a.pt), p = B.pts[s.i], q = B.pts[s.i + 1], n = [-(q[1] - p[1]), q[0] - p[0]];
      const side = Math.sign((a.pt[0] - p[0]) * n[0] + (a.pt[1] - p[1]) * n[1]) || 1;
      keep = (m) => Math.sign((m[0] - p[0]) * n[0] + (m[1] - p[1]) * n[1]) === side;
    }
    const outA = cutMline(A, B, c.doc, keep);
    let outB = R.mlineEnts(B, c.doc).flatMap((pl) => pl.pts.slice(0, -1 + (pl.closed ? 1 : 0) || undefined).map((p, i) => ({ ...L(p, pl.pts[(i + 1) % pl.pts.length]), layer: B.layer, color: pl.color ?? B.color })));
    if (k === 'OC' || k === 'MC') outB = cutMline(B, A, c.doc, null);
    if (k === 'OT') { // open the side of B the stem meets
      const band = R.mlineBand(A, c.doc), s = nearestSeg(B.pts, a.pt), p = B.pts[s.i], q = B.pts[s.i + 1], n = [-(q[1] - p[1]), q[0] - p[0]];
      const side = Math.sign((a.pt[0] - p[0]) * n[0] + (a.pt[1] - p[1]) * n[1]) || 1;
      outB = outB.flatMap((ln) => {
        const m = [(ln.x1 + ln.x2) / 2, (ln.y1 + ln.y2) / 2];
        if (Math.sign((m[0] - p[0]) * n[0] + (m[1] - p[1]) * n[1]) !== side) return [ln];
        return R.cutSegment([ln.x1, ln.y1], [ln.x2, ln.y2], band, false).map(([u, v]) => ({ ...ln, ...L(u, v) }));
      });
    }
    c.replace(A.id, outA);
    c.replace(B.id, outB);
    c.msg('The multilines were turned into lines to show the joint.');
  },

  // ---------------------------------------------------------------- images
  async IMAGEATTACH(c) {
    const pick = hook(c, 'pickImage'); if (!pick) return;
    const img = await pick();
    if (!img || !img.src) return;
    const pw = img.pw || 1, ph = img.ph || 1;
    c.msg(`Base image size: Width: ${fmt(1, 6)}, Height: ${fmt(ph / pw, 6)}, Unitless`);
    const ins = await c.point('Specify insertion point <0,0>:', { default: [0, 0], preview: (q) => [{ type: 'polyline', closed: true, pts: R.imageOutline(R.makeImage('', pw, ph, q, c.st.imgScale || 1)) }] });
    if (!isPt(ins)) return;
    const s = await c.dist(`Specify scale factor or [Unit] <${fmt(c.st.imgScale || 1)}>`, { base: ins, default: c.st.imgScale || 1, preview: (q) => { const k = hyp(q[0] - ins[0], q[1] - ins[1]); return k > 1e-9 ? [{ type: 'polyline', closed: true, pts: R.imageOutline(R.makeImage('', pw, ph, ins, k)) }] : []; } });
    if (typeof s !== 'number' || !(s > 0)) { if (typeof s === 'number') c.msg('Scale factor must be positive.'); return; }
    c.st.imgScale = s;
    const a = await c.angle('Specify rotation angle <0>', { base: ins, default: 0, preview: (q) => [{ type: 'polyline', closed: true, pts: R.imageOutline(R.makeImage('', pw, ph, ins, s, Math.atan2(q[1] - ins[1], q[0] - ins[0]))) }] });
    if (typeof a !== 'number') return;
    c.add(R.makeImage(img.src, pw, ph, ins, s, a, { name: img.name || 'image', ...(img.jpeg ? { jpeg: img.jpeg } : {}) }));
  },

  async IMAGECLIP(c) {
    const pk = await c.entity('Select image to clip:', { types: ['image'] });
    if (!pk || !pk.ent) return;
    const e = pk.ent;
    const k = await c.keyword('Enter image clipping option [ON/OFF/Delete/New boundary] <New>:', ['ON', 'OFF', 'Delete', 'New boundary'], 'New boundary');
    if (!k) return;
    if (k === 'ON' || k === 'OFF') { if (!e.clip) { c.msg('The image has no clipping boundary.'); return; } c.update({ ...e, clipOn: k === 'ON' }); return; }
    if (k === 'Delete') { const n = { ...e }; delete n.clip; delete n.clipOn; c.update(n); return; }
    if (e.clip) { const d = await c.keyword('Delete old boundary? [Yes/No] <Yes>:', ['Yes', 'No'], 'Yes'); if (d !== 'Yes') return; }
    const t = await c.keyword('Enter clipping type [Polygonal/Rectangular] <Rectangular>:', ['Polygonal', 'Rectangular'], 'Rectangular');
    if (!t) return;
    let clip = null;
    if (t === 'Rectangular') {
      const a = await c.point('Specify first corner point:'); if (!isPt(a)) return;
      const b = await c.point('Specify opposite corner point:', { base: a, rubber: false, preview: (q) => [{ type: 'polyline', closed: true, pts: [a, [q[0], a[1]], q, [a[0], q[1]]] }] });
      if (!isPt(b)) return;
      clip = R.rectClip({ ...e, clip: undefined }, a, b);
    } else {
      const pts = [];
      for (;;) {
        const q = await c.point(pts.length ? 'Specify next point or' : 'Specify first point:', { base: pts[pts.length - 1], keywords: pts.length ? ['Undo'] : [], preview: (x) => (pts.length ? [{ type: 'polyline', pts: [...pts, x], closed: pts.length > 1 }] : []) });
        if (q === 'Undo') { pts.pop(); continue; }
        if (!isPt(q)) break;
        pts.push(q);
      }
      if (pts.length >= 3) clip = R.polyClip(e, pts);
    }
    if (!clip) { c.msg('The clipping boundary must enclose part of the image.'); return; }
    c.update({ ...e, clip, clipOn: true });
  },

  async IMAGEFRAME(c) {
    const cur = c.doc.imageFrame == null ? 1 : c.doc.imageFrame;
    const v = await c.string(`Enter new value for IMAGEFRAME <${cur}>:`, { default: String(cur) });
    const n = parseInt(v, 10);
    if (![0, 1, 2].includes(n)) { c.msg('0 = frames off, 1 = shown and plotted, 2 = shown but not plotted.'); return; }
    c.editDoc((d) => { d.imageFrame = n; });
  },

  async DRAWORDER(c) {
    const ids = await pickSel(c); if (!ids) return;
    const k = await c.keyword('Enter object ordering option [Above objects/Under objects/Front/Back] <Back>:', ['Above objects', 'Under objects', 'Front', 'Back'], 'Back');
    if (!k) return;
    let ref = null;
    if (k === 'Above objects' || k === 'Under objects') { ref = await pickSel(c, 'Select reference objects:'); if (!ref) return; }
    const set = new Set(ids);
    c.editDoc((d) => {
      const moving = d.ents.filter((e) => set.has(e.id)), rest = d.ents.filter((e) => !set.has(e.id));
      if (k === 'Front') d.ents = [...rest, ...moving];
      else if (k === 'Back') d.ents = [...moving, ...rest];
      else {
        const rs = new Set(ref);
        const idx = rest.map((e, i) => (rs.has(e.id) ? i : -1)).filter((i) => i >= 0);
        if (!idx.length) return;
        const at = k === 'Above objects' ? Math.max(...idx) + 1 : Math.min(...idx);
        d.ents = [...rest.slice(0, at), ...moving, ...rest.slice(at)];
      }
    });
  },

  // ---------------------------------------------------------------- dimensions
  async DIMORDINATE(c) {
    const feat = await c.point('Specify feature location:'); if (!isPt(feat)) return;
    let axis = null, text;
    const org = ucsOrigin(c.doc);
    const mk = (q) => ({ type: 'dim', kind: 'ordinate', p1: feat, p2: q, axis: axis || (Math.abs(q[1] - feat[1]) >= Math.abs(q[0] - feat[0]) ? 'x' : 'y'), org, ...styleProp(curDimStyle(c.doc)), ...(text !== undefined ? { text } : {}) });
    for (;;) {
      const q = await c.point('Specify leader endpoint or', { base: feat, keywords: ['Xdatum', 'Ydatum', 'Mtext', 'Text'], preview: (x) => [mk(x)] });
      if (q === 'Xdatum') { axis = 'x'; continue; }
      if (q === 'Ydatum') { axis = 'y'; continue; }
      if (q === 'Text' || q === 'Mtext') { text = await dimTextOpt(c, q, '<>'); continue; }
      if (!isPt(q)) return;
      const e = mk(q);
      rememberDim(c, e);
      c.msg(`Dimension text = ${AN.formatLinear(G.measure(e), dimSt(c))}`);
      return;
    }
  },

  async DIMARC(c) {
    const pk = await c.entity('Select arc or polyline arc segment:', { types: ['arc'] });
    if (!pk || !pk.ent) return;
    const e = pk.ent, ce = [e.cx, e.cy];
    let a1 = e.a1, a2 = e.a2, text;
    const mk = (q) => ({ type: 'dim', kind: 'arclen', c: ce, r: e.r, a1, a2, p1: [e.cx + e.r * Math.cos(a1), e.cy + e.r * Math.sin(a1)], p2: [e.cx + e.r * Math.cos(a2), e.cy + e.r * Math.sin(a2)], p3: q, ...styleProp(curDimStyle(c.doc)), ...(text !== undefined ? { text } : {}) });
    for (;;) {
      const q = await c.point('Specify arc length dimension location, or', { keywords: ['Mtext', 'Text', 'Partial'], preview: (x) => [mk(x)] });
      if (q === 'Text' || q === 'Mtext') { text = await dimTextOpt(c, q, '<>'); continue; }
      if (q === 'Partial') {
        const s = await c.point('Specify first point for arc length dimension:'); if (!isPt(s)) continue;
        const t = await c.point('Specify second point for arc length dimension:'); if (!isPt(t)) continue;
        a1 = Math.atan2(s[1] - ce[1], s[0] - ce[0]); a2 = Math.atan2(t[1] - ce[1], t[0] - ce[0]);
        continue;
      }
      if (!isPt(q)) return;
      const d = mk(q); rememberDim(c, d);
      c.msg(`Dimension text = ${AN.formatLinear(G.measure(d), dimSt(c))}`);
      return;
    }
  },

  async DIMJOGGED(c) {
    const pk = await c.entity('Select arc or circle:', { types: ['arc', 'circle'] });
    if (!pk || !pk.ent) return;
    const e = pk.ent, ce = [e.cx, e.cy];
    const ov = await c.point('Specify center location override:'); if (!isPt(ov)) return;
    let text;
    const onArc = (q) => { const a = Math.atan2(q[1] - ce[1], q[0] - ce[0]); return [ce[0] + e.r * Math.cos(a), ce[1] + e.r * Math.sin(a)]; };
    const mk = (q, pj) => ({ type: 'dim', kind: 'jogged', c: ce, p1: ov, p2: onArc(q), p3: q, ...(pj ? { pj } : {}), ...styleProp(curDimStyle(c.doc)), ...(text !== undefined ? { text } : {}) });
    let loc;
    for (;;) {
      loc = await c.point('Specify dimension line location or', { keywords: ['Mtext', 'Text'], preview: (x) => [mk(x)] });
      if (loc === 'Text' || loc === 'Mtext') { text = await dimTextOpt(c, loc, '<>'); continue; }
      break;
    }
    if (!isPt(loc)) return;
    const pj = await c.point('Specify jog location:', { preview: (x) => [mk(loc, x)] });
    const d = mk(loc, isPt(pj) ? pj : null); rememberDim(c, d);
    c.msg(`Dimension text = ${AN.formatLinear(e.r, dimSt(c))}`);
  },

  async QDIM(c) {
    c.msg(`Associative dimension priority = ${c.st.qdimPrio || 'Endpoint'}`);
    const ids = await pickSel(c, 'Select geometry to dimension:'); if (!ids) return;
    const ents = ids.map((id) => c.get(id)).filter(Boolean);
    const pts = ents.flatMap(shapePoints);
    if (!pts.length) { c.msg('Nothing to dimension in that selection.'); return; }
    let mode = c.st.qdimMode || 'Continuous';
    const style = styleProp(curDimStyle(c.doc)), st = dimSt(c);
    const bb = pts.reduce((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [Infinity, Infinity, -Infinity, -Infinity]);
    const tol = Math.max(bb[2] - bb[0], bb[3] - bb[1], 1) * 1e-9;
    const build = (q) => {
      const out = [];
      if (mode === 'Radius' || mode === 'Diameter') {
        for (const e of ents) if (e.type === 'circle' || e.type === 'arc') {
          const a = Math.atan2(q[1] - e.cy, q[0] - e.cx), p2 = [e.cx + e.r * Math.cos(a), e.cy + e.r * Math.sin(a)];
          out.push({ type: 'dim', kind: mode === 'Radius' ? 'radius' : 'diameter', p1: [e.cx, e.cy], p2, p3: [p2[0] + (p2[0] - e.cx) * 0.25, p2[1] + (p2[1] - e.cy) * 0.25], ...style });
        }
        return out;
      }
      const horiz = q[1] > bb[3] || q[1] < bb[1] || !(q[0] > bb[0] && q[0] < bb[2]);
      const useX = q[1] > bb[3] || q[1] < bb[1] ? true : !(q[0] > bb[2] || q[0] < bb[0]);
      void horiz;
      const k = useX ? 0 : 1;
      const vals = uniqSorted(pts.map((p) => p[k]), tol);
      const at = (v) => pts.find((p) => Math.abs(p[k] - v) <= tol);
      if (mode === 'Ordinate') {
        const org = ucsOrigin(c.doc);
        for (const v of vals) { const p = at(v); out.push({ type: 'dim', kind: 'ordinate', p1: p, p2: useX ? [p[0], q[1]] : [q[0], p[1]], axis: useX ? 'x' : 'y', org, ...style }); }
        return out;
      }
      const side = useX ? Math.sign(q[1] - (bb[1] + bb[3]) / 2) || 1 : Math.sign(q[0] - (bb[0] + bb[2]) / 2) || 1;
      if (mode === 'Staggered') { // pairs from the outside in, the inner pair on the picked line and each outer one a spacing further out
        const n = vals.length, half = Math.floor(n / 2);
        for (let i = 0; i < half; i++) {
          const a = at(vals[i]), b = at(vals[n - 1 - i]); if (!a || !b || Math.abs(vals[i] - vals[n - 1 - i]) <= tol) continue;
          const off = (half - 1 - i) * st.dli * side;
          out.push({ type: 'dim', kind: 'linear', p1: a, p2: b, p3: useX ? [(a[0] + b[0]) / 2, q[1] + off] : [q[0] + off, (a[1] + b[1]) / 2], dir: useX ? 'h' : 'v', ...style });
        }
        return out;
      }
      if (mode === 'Baseline' && datum) { const dv = datum[k]; if (!vals.some((v) => Math.abs(v - dv) <= tol)) { pts.push(datum.slice()); vals.push(dv); vals.sort((x, y) => x - y); } const i0 = vals.findIndex((v) => Math.abs(v - dv) <= tol); vals.unshift(...vals.splice(i0, 1)); }
      for (let i = 1; i < vals.length; i++) {
        const a = mode === 'Baseline' ? at(vals[0]) : at(vals[i - 1]), b = at(vals[i]);
        const off = mode === 'Baseline' ? (i - 1) * st.dli * side : 0;
        const p3 = useX ? [(a[0] + b[0]) / 2, q[1] + off] : [q[0] + off, (a[1] + b[1]) / 2];
        out.push({ type: 'dim', kind: 'linear', p1: a, p2: b, p3, dir: useX ? 'h' : 'v', ...style });
      }
      return out;
    };
    let datum = null;
    for (;;) {
      const q = await c.point(`Specify dimension line position, or [Continuous/Staggered/Baseline/Ordinate/Radius/Diameter/datumPoint/Edit/seTtings] <${mode}>`, { keywords: ['Continuous', 'Staggered', 'Baseline', 'Ordinate', 'Radius', 'Diameter', 'datumPoint', 'Edit', 'seTtings'], preview: build, rubber: false });
      if (q === 'datumPoint') { const p = await c.point('Select new datum point:'); if (isPt(p)) datum = p.slice(); continue; }
      if (q === 'seTtings') { const k = await c.keyword(`Associative dimension priority [Endpoint/Intersection] <${c.st.qdimPrio || 'Endpoint'}>:`, ['Endpoint', 'Intersection'], c.st.qdimPrio || 'Endpoint'); if (k) c.st.qdimPrio = k; continue; }
      if (q === 'Edit') { // remove or add dimension points, each shown with a mark while editing
        let add = false;
        for (;;) {
          const e = await c.point(`Indicate dimension point to ${add ? 'add' : 'remove'}, or [${add ? 'Remove' : 'Add'}/eXit] <eXit>:`, { keywords: [add ? 'Remove' : 'Add', 'eXit'], preview: () => pts.map((p) => ({ type: 'circle', cx: p[0], cy: p[1], r: c.pickTol() * 0.8 })) });
          if (e === 'Add') { add = true; continue; } if (e === 'Remove') { add = false; continue; }
          if (!isPt(e)) break;
          if (add) { pts.push(e.slice()); continue; }
          let bi = -1, bd = c.pickTol() * 2; pts.forEach((p, i) => { const d = Math.hypot(p[0] - e[0], p[1] - e[1]); if (d < bd) { bd = d; bi = i; } });
          if (bi >= 0) { const v = pts[bi]; for (let i = pts.length - 1; i >= 0; i--) if (Math.hypot(pts[i][0] - v[0], pts[i][1] - v[1]) <= tol) pts.splice(i, 1); } else c.msg('No dimension point found there.');
        }
        continue;
      }
      if (typeof q === 'string') { mode = c.st.qdimMode = q; continue; }
      if (!isPt(q)) return;
      const list = build(q);
      for (const d of list) rememberDim(c, d);
      return;
    }
  },

  async DIMSPACE(c) {
    const pk = await c.entity('Select base dimension:', { types: ['dim'] });
    if (!pk || !pk.ent || !['linear', 'aligned'].includes(pk.ent.kind)) { if (pk && pk.ent) c.msg('Select a linear or aligned dimension.'); return; }
    const base = pk.ent;
    const ids = await pickSel(c, 'Select dimensions to space:'); if (!ids) return;
    const v = await c.string('Enter value or [Auto] <Auto>:', { default: 'Auto' });
    if (v === null || v === undefined) return;
    const st = AN.dimScaled(AN.dimStyleOf(c.doc, base));
    const gap = /^a/i.test(String(v)) ? st.textH * 2 : parseFloat(v);
    if (!(gap >= 0)) { c.msg('Requires zero, a positive number or Auto.'); return; }
    // the dimension line of a linear / aligned dim, as a point and a normal
    const frame = (d) => {
      if (d.kind === 'aligned') { const u = [d.p2[0] - d.p1[0], d.p2[1] - d.p1[1]], Ln = hyp(...u) || 1; return { n: [-u[1] / Ln, u[0] / Ln], o: d.p1 }; }
      return G.dimIsHorizontal(d) ? { n: [0, 1], o: [0, 0] } : { n: [1, 0], o: [0, 0] };
    };
    const fb = frame(base);
    const offOf = (d) => (d.p3[0] - fb.o[0]) * fb.n[0] + (d.p3[1] - fb.o[1]) * fb.n[1];
    const b0 = offOf(base);
    const list = ids.map((id) => c.get(id)).filter((d) => d && d.type === 'dim' && d.id !== base.id && d.kind === base.kind && (d.kind === 'aligned' || G.dimIsHorizontal(d) === G.dimIsHorizontal(base)));
    list.sort((a, b) => Math.abs(offOf(a) - b0) - Math.abs(offOf(b) - b0));
    let up = 0, dn = 0;
    for (const d of list) {
      const s = Math.sign(offOf(d) - b0) || 1, k = s > 0 ? ++up : ++dn;
      const want = b0 + s * k * gap, dlt = want - offOf(d);
      c.update({ ...d, p3: [d.p3[0] + fb.n[0] * dlt, d.p3[1] + fb.n[1] * dlt], ...(d.tp ? { tp: [d.tp[0] + fb.n[0] * dlt, d.tp[1] + fb.n[1] * dlt] } : {}) });
    }
    c.msg(`${list.length} dimension${list.length === 1 ? '' : 's'} spaced.`);
  },

  async DIMTOL(c) { // tolerance display of the current style, as a short command-line dialog
    const name = curDimStyle(c.doc);
    const st = AN.dimStyleOf(c.doc, styleProp(name));
    const cur = AN.tolMode(st);
    const W = { none: 'None', symmetrical: 'Symmetrical', deviation: 'Deviation', limits: 'Limits' };
    const k = await c.keyword(`Tolerance display for style ${name} [None/Symmetrical/Deviation/Limits] <${W[cur]}>:`, ['None', 'Symmetrical', 'Deviation', 'Limits'], W[cur]);
    if (!k) return;
    let tp = st.tp || 0, tm = st.tm || 0;
    if (k !== 'None') {
      const a = await askNum(c, k === 'Symmetrical' ? 'Tolerance value' : 'Upper value (DIMTP)', tp, (n) => n >= 0, 'Requires zero or a positive number.'); if (a == null) return; tp = a;
      if (k !== 'Symmetrical') { const b = await askNum(c, 'Lower value (DIMTM)', tm, (n) => n >= 0, 'Requires zero or a positive number.'); if (b == null) return; tm = b; }
    }
    c.editDoc((d) => {
      const all = { ...(d.dimStyles || {}) };
      const key = AN.findKey(all, name) ?? name;
      all[key] = AN.setTolMode({ ...(all[key] || {}) }, k.toLowerCase(), tp, tm);
      d.dimStyles = all;
    });
    c.msg(`Style ${name}: ${k === 'None' ? 'no tolerance' : k.toLowerCase()} ${k === 'None' ? '' : AN.formatTol(10, { ...AN.dimStyleOf(c.doc, styleProp(name)) })}`.trim());
  },

  // ---------------------------------------------------------------- text
  async FIND(c) {
    if (HOOKS.findDialog) { HOOKS.findDialog(); return; }
    return R9_CMDS['-FIND'](c);
  },
  async '-FIND'(c) {
    const find = await c.string(`Enter text to find${c.st.findLast ? ` <${c.st.findLast}>` : ''}:`, { default: c.st.findLast || '' });
    if (!find) return;
    c.st.findLast = find;
    const repl = await c.string('Enter replacement text <find only>:', { default: '' });
    const opts = { matchCase: !!c.st.findCase, whole: !!c.st.findWhole };
    let ents = null;
    for (;;) {
      const k = await c.keyword(`Find where? [Entire drawing/Selection/Match case (${opts.matchCase ? 'on' : 'off'})/Whole words (${opts.whole ? 'on' : 'off'})] <Entire drawing>:`, ['Entire drawing', 'Selection', 'Match case', 'Whole words'], 'Entire drawing');
      if (!k) return;
      if (k === 'Match case') { opts.matchCase = c.st.findCase = !opts.matchCase; continue; }
      if (k === 'Whole words') { opts.whole = c.st.findWhole = !opts.whole; continue; }
      if (k === 'Selection') { const ids = await pickSel(c); if (!ids) return; ents = ids.map((id) => c.get(id)).filter(Boolean); }
      else ents = c.visibleEnts();
      break;
    }
    const r = findReplace(ents, find, repl ? repl : null, opts);
    if (repl) { for (const e of r.changed) c.update(e); c.msg(`${r.hits} match${r.hits === 1 ? '' : 'es'} replaced in ${r.objects.length} object${r.objects.length === 1 ? '' : 's'}.`); }
    else c.msg(`Found ${r.hits} match${r.hits === 1 ? '' : 'es'} in ${r.objects.length} object${r.objects.length === 1 ? '' : 's'}.`);
    if (!repl && r.objects.length && HOOKS.selectIds) HOOKS.selectIds(r.objects);
  },

  // ---------------------------------------------------------------- automation
  async SCRIPT(c) {
    const pf = hook(c, 'pickFile'); if (!pf) return;
    const f = await pf('.scr,.txt', 'text');
    if (!f || f.text == null) return;
    c.msg(`Running script ${f.name || ''}…`);
    const run = hook(c, 'runScript'); if (run) setTimeout(() => run(f.text), 0);
  },
  async ACTRECORD(c) { const f = hook(c, 'record'); if (f) f(); },
  async ACTSTOP(c) {
    const f = hook(c, 'stopRecord'); if (!f) return;
    const text = f();
    if (text == null) { c.msg('Nothing is being recorded.'); return; }
    const name = await c.string('Script file name <macro.scr>:', { default: 'macro.scr' });
    const save = hook(c, 'saveText');
    if (save) await save(/\.scr$/i.test(name) ? name : `${name}.scr`, text);
  },

  // ---------------------------------------------------------------- views and coordinates
  async VIEW(c) { if (HOOKS.viewDialog) { HOOKS.viewDialog(); return; } return R9_CMDS['-VIEW'](c); },
  async '-VIEW'(c) {
    const views = () => c.doc.views || [];
    const findV = (n) => views().find((v) => v.name.toUpperCase() === String(n).trim().toUpperCase());
    const k = await c.keyword('Enter an option [?/Delete/Restore/Save/Window]:', ['?', 'Delete', 'Restore', 'Save', 'Window'], '');
    if (!k) return;
    if (k === '?') { if (!views().length) c.msg('No named views.'); for (const v of views()) c.msg(`  ${v.name.padEnd(24)} ${v.space === 'model' ? 'Model' : v.space}   center ${f4(v.cx)},${f4(v.cy)}`); return; }
    const name = await c.string(`Enter view name to ${k === 'Window' ? 'save' : k.toLowerCase()}:`, {});
    if (!name || !name.trim()) return;
    if (k === 'Restore') { const v = findV(name); if (!v) { c.msg(`Cannot find view "${name}".`); return; } const f = hook(c, 'setView'); if (f) f(v); c.msg(`Restored view "${v.name}".`); return; }
    if (k === 'Delete') { if (!findV(name)) { c.msg(`Cannot find view "${name}".`); return; } c.editDoc((d) => { d.views = views().filter((v) => v.name.toUpperCase() !== name.trim().toUpperCase()); if (!d.views.length) delete d.views; }); return; }
    const g = hook(c, 'getView'); if (!g) return;
    const cur = g();
    let v = { name: name.trim(), space: cur.space, cx: cur.cx, cy: cur.cy, scale: cur.scale };
    if (k === 'Window') {
      const a = await c.point('Specify first corner:'); if (!isPt(a)) return;
      const b = await c.point('Specify opposite corner:', { base: a, rubber: false, preview: (q) => [{ type: 'polyline', closed: true, pts: [a, [q[0], a[1]], q, [a[0], q[1]]] }] });
      if (!isPt(b)) return;
      const w = Math.max(Math.abs(b[0] - a[0]), 1e-9), h = Math.max(Math.abs(b[1] - a[1]), 1e-9);
      v = { ...v, cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2, scale: Math.min(cur.w / w, cur.h / h) };
    }
    if (c.doc.ucs) v.ucs = { ...c.doc.ucs };
    c.editDoc((d) => { d.views = [...views().filter((x) => x.name.toUpperCase() !== v.name.toUpperCase()), v]; });
    c.msg(`View "${v.name}" saved.`);
  },

  async UCS(c) {
    const cur = c.doc.ucs;
    const set = (u) => c.editDoc((d) => {
      if (d.ucs || u) d.ucsPrev = [...(d.ucsPrev || []), d.ucs ? { ...d.ucs } : null].slice(-10);
      if (!u || R.isWorld(u)) delete d.ucs; else d.ucs = { o: u.o.slice(), a: normAng(u.a || 0) };
    });
    const k = await c.point('Specify origin of UCS or', { keywords: ['NAmed', 'OBject', 'Previous', 'World', 'Z', '3point'], default: 'World' });
    if (k === null || k === undefined) return;
    const base = cur ? { o: cur.o.slice(), a: cur.a || 0 } : { o: [0, 0], a: 0 };
    if (k === 'World') { set(null); c.msg('UCS: World.'); return; }
    if (k === 'Previous') { const prev = c.doc.ucsPrev || []; if (!prev.length) { c.msg('No previous UCS.'); return; } c.editDoc((d) => { const p = d.ucsPrev.pop(); if (p) d.ucs = p; else delete d.ucs; if (!d.ucsPrev.length) delete d.ucsPrev; }); return; }
    if (k === 'Z') { const a = await c.angle('Specify rotation angle about Z axis <90>', { base: base.o, default: Math.PI / 2 }); if (typeof a === 'number') set({ o: base.o, a: base.a + a }); return; }
    if (k === '3point') {
      const o = await c.point('Specify new origin point <0,0>:', { default: base.o }); if (!isPt(o)) return;
      const x = await c.point('Specify point on positive portion of X-axis:', { base: o }); if (!isPt(x)) return;
      await c.point('Specify point on positive-Y portion of the UCS XY plane <accept>:', { base: o });
      set({ o, a: Math.atan2(x[1] - o[1], x[0] - o[0]) }); return;
    }
    if (k === 'OBject') {
      const pk = await c.entity('Select object to align UCS:', {}); if (!pk || !pk.ent) return;
      const e = pk.ent;
      if (e.type === 'line') { const a = [e.x1, e.y1], b = [e.x2, e.y2], s = hyp(pk.pt[0] - a[0], pk.pt[1] - a[1]) <= hyp(pk.pt[0] - b[0], pk.pt[1] - b[1]); const o = s ? a : b, t = s ? b : a; set({ o, a: Math.atan2(t[1] - o[1], t[0] - o[0]) }); }
      else if (e.type === 'circle' || e.type === 'arc') set({ o: [e.cx, e.cy], a: Math.atan2(pk.pt[1] - e.cy, pk.pt[0] - e.cx) });
      else if (e.type === 'polyline' && e.pts.length >= 2) set({ o: e.pts[0], a: Math.atan2(e.pts[1][1] - e.pts[0][1], e.pts[1][0] - e.pts[0][0]) });
      else if (e.x != null) set({ o: [e.x, e.y], a: e.rot || 0 });
      else c.msg('Cannot align the UCS to that object.');
      return;
    }
    if (k === 'NAmed') {
      const n = await c.keyword('Enter an option [Restore/Save/Delete/?]:', ['Restore', 'Save', 'Delete', '?'], '');
      if (!n) return;
      const all = c.doc.ucsNamed || {};
      if (n === '?') { const ks = Object.keys(all); if (!ks.length) c.msg('No named UCSs.'); for (const key of ks) c.msg(`  ${key.padEnd(20)} origin ${f4(all[key].o[0])},${f4(all[key].o[1])}  angle ${fmt(deg(all[key].a || 0), 4)}°`); return; }
      const name = await c.string(`Enter name of UCS to ${n.toLowerCase()}:`, {}); if (!name || !name.trim()) return;
      const key = Object.keys(all).find((x) => x.toUpperCase() === name.trim().toUpperCase());
      if (n === 'Save') { const u = cur ? { o: cur.o.slice(), a: cur.a || 0 } : { o: [0, 0], a: 0 }; c.editDoc((d) => { d.ucsNamed = { ...(d.ucsNamed || {}), [key || name.trim()]: u }; }); return; }
      if (!key) { c.msg(`Cannot find UCS "${name}".`); return; }
      if (n === 'Restore') set(all[key]);
      else c.editDoc((d) => { const m = { ...d.ucsNamed }; delete m[key]; d.ucsNamed = m; });
      return;
    }
    if (!isPt(k)) return;
    // a picked origin, then optionally the X direction
    const x = await c.point('Specify point on X-axis or <Accept>:', { base: k });
    set({ o: k, a: isPt(x) && hyp(x[0] - k[0], x[1] - k[1]) > 1e-12 ? Math.atan2(x[1] - k[1], x[0] - k[0]) : base.a });
  },

  async UCSICON(c) {
    const k = await c.keyword('Enter an option [ON/OFF/All/Noorigin/ORigin/Selectable/Properties] <ON>:', ['ON', 'OFF', 'All', 'Noorigin', 'ORigin', 'Selectable', 'Properties'], 'ON');
    if (!k) return;
    if (k === 'Properties') { c.msg('UCS icon properties: size and color.'); if (CMDS.UCSICONPROPS) return CMDS.UCSICONPROPS(c); if (globalThis.window && window.twodcad) window.twodcad.runCommand('UCSICONPROPS'); return; }
    if (k === 'All' || k === 'Selectable') { c.msg(k === 'All' ? 'The change applies to every viewport.' : 'The UCS icon is not selectable in 2DCAD.'); return; }
    c.editDoc((d) => { const u = { ...(d.ucsicon || {}) }; if (k === 'ON' || k === 'OFF') u.off = k === 'OFF'; else u.origin = k === 'ORigin'; d.ucsicon = u; });
  },

  async PLAN(c) {
    const k = await c.keyword('Enter an option [Current ucs/Ucs/World] <Current>:', ['Current ucs', 'Ucs', 'World'], 'Current ucs');
    if (!k) return;
    if (k === 'Ucs') { const n = await c.string('Enter name of UCS:', {}); void n; }
    c.zoom({ extents: true });
    c.msg('Plan view of the current coordinate system (views stay square to the World axes).');
  },

  async VPORTS(c) { return R9_CMDS['-VPORTS'](c); },
  async '-VPORTS'(c) {
    const f = hook(c, 'tiles'); if (!f) return;
    const k = await c.keyword('Enter an option [SIngle/2/3/4/Join/?] <3>:', ['SIngle', '2', '3', '4', 'Join', '?'], '3');
    if (!k) return;
    if (k === '?') { const info = HOOKS.tilesInfo ? HOOKS.tilesInfo() : null; c.msg(info ? `Current configuration: ${info}` : 'Single viewport.'); return; }
    if (k === 'SIngle' || k === 'Join') { f('single'); return; }
    if (k === '2') { const o = await c.keyword('Enter a configuration option [Horizontal/Vertical] <Vertical>:', ['Horizontal', 'Vertical'], 'Vertical'); if (o) f(o === 'Vertical' ? '2v' : '2h'); return; }
    if (k === '3') { const o = await c.keyword('Enter a configuration option [Horizontal/Vertical/Above/Below/Left/Right] <Right>:', ['Horizontal', 'Vertical', 'Above', 'Below', 'Left', 'Right'], 'Right'); if (o) f(`3${o[0].toLowerCase()}`); return; }
    f('4');
  },

  async OPTIONS(c) { const f = hook(c, 'options'); if (f) f(); },
};

async function boolCmd(c, op) {
  const regions = (ids) => ids.map((id) => c.get(id)).filter((e) => e && e.type === 'region');
  if (op === 'subtract') {
    c.msg('Select regions to subtract from ..');
    const a = await pickSel(c, 'Select objects:'); if (!a) return;
    const A = regions(a); if (!A.length) { c.msg('No regions selected.'); return; }
    c.msg('Select regions to subtract ..');
    const b = await pickSel(c, 'Select objects:'); if (!b) return;
    const B = regions(b).filter((e) => !A.some((x) => x.id === e.id)); if (!B.length) { c.msg('No regions to subtract.'); return; }
    let loops = A.flatMap((e) => e.loops);
    if (A.length > 1) { loops = A[0].loops; for (const e of A.slice(1)) loops = R.regionBoolean(loops, e.loops, 'union'); }
    for (const e of B) loops = R.regionBoolean(loops, e.loops, 'subtract');
    c.remove([...A.slice(1), ...B].map((e) => e.id));
    if (!loops.length) { c.remove([A[0].id]); c.msg('Null region created - deleted.'); return; }
    c.update({ ...A[0], loops });
    return;
  }
  const ids = await pickSel(c); if (!ids) return;
  const list = regions(ids);
  if (list.length < 2) { c.msg('At least 2 regions must be selected.'); return; }
  let loops = list[0].loops;
  for (const e of list.slice(1)) loops = R.regionBoolean(loops, e.loops, op);
  c.remove(list.slice(1).map((e) => e.id));
  if (!loops.length) { c.remove([list[0].id]); c.msg('Null region created - deleted.'); return; }
  c.update({ ...list[0], loops });
}

// ---------------------------------------------------------------- ROTATE / SCALE with Copy and Reference
const PREVIEW_CAP = 400;
const prevT = (c, ids, M) => ids.slice(0, PREVIEW_CAP).map((id) => c.get(id)).filter(Boolean).map((e) => { try { return G.transform(e, M); } catch { return null; } }).filter(Boolean);
const applyT = (c, ids, M, copy) => { for (const id of ids) { const e = c.get(id); if (!e) continue; const t = G.transform(e, M); if (copy) c.add({ ...t, id: undefined }); else c.update({ ...t, id: e.id }); } };
R9_CMDS.ROTATE = async (c) => {
  { const u = c.doc.units || {}; const ab = +(u.angbase || 0); c.msg(`Current positive angle in UCS:  ANGDIR=${u.angdir ? 'clockwise' : 'counterclockwise'}  ANGBASE=${+(ab * 180 / Math.PI).toFixed(4)}`); }
  const ids = await pickSel(c); if (!ids) return;
  const b = await c.point('Specify base point:'); if (!isPt(b)) return;
  let copy = false;
  const M = (a) => G.matRotate(a, b[0], b[1]);
  for (;;) {
    const a = await c.angle(`Specify rotation angle or <${fmt(deg(c.st.lastRot || 0))}>`, { base: b, keywords: ['Copy', 'Reference'], default: c.st.lastRot || 0, preview: (q) => prevT(c, ids, M(Math.atan2(q[1] - b[1], q[0] - b[0]))) });
    if (a === 'Copy') { copy = true; c.msg('Rotating a copy of the selected objects.'); continue; }
    if (a === 'Reference') {
      const r = await c.angle(`Specify the reference angle <${fmt(0)}>`, { default: 0 }); if (typeof r !== 'number') return;
      const n = await c.angle('Specify the new angle or [Points]', { base: b, keywords: ['Points'], preview: (q) => prevT(c, ids, M(Math.atan2(q[1] - b[1], q[0] - b[0]) - r)) });
      let na = n;
      if (n === 'Points') { const p1 = await c.point('Specify first point:'); if (!isPt(p1)) return; const p2 = await c.point('Specify second point:', { base: p1 }); if (!isPt(p2)) return; na = Math.atan2(p2[1] - p1[1], p2[0] - p1[0]); }
      if (typeof na !== 'number') return;
      applyT(c, ids, M(na - r), copy); c.st.lastRot = na - r; c.clearSel(); return;
    }
    if (typeof a !== 'number') return;
    applyT(c, ids, M(a), copy); c.st.lastRot = a; c.clearSel(); return;
  }
};
R9_CMDS.SCALE = async (c) => {
  const ids = await pickSel(c); if (!ids) return;
  const b = await c.point('Specify base point:'); if (!isPt(b)) return;
  let copy = false;
  const M = (s) => G.matScale(s, b[0], b[1]);
  for (;;) {
    const s = await c.dist('Specify scale factor or', { base: b, keywords: ['Copy', 'Reference'], preview: (q) => { const k = hyp(q[0] - b[0], q[1] - b[1]); return k > 1e-9 ? prevT(c, ids, M(k)) : []; } });
    if (s === 'Copy') { copy = true; c.msg('Scaling a copy of the selected objects.'); continue; }
    if (s === 'Reference') {
      const r = await c.dist(`Specify reference length <${fmt(1)}>`, { default: 1 }); if (typeof r !== 'number' || !(r > 0)) return;
      const n = await c.dist(`Specify new length or [Points] <${fmt(1)}>`, { base: b, keywords: ['Points'], default: 1, preview: (q) => { const k = hyp(q[0] - b[0], q[1] - b[1]) / r; return k > 1e-9 ? prevT(c, ids, M(k)) : []; } });
      let nl = n;
      if (n === 'Points') { const p1 = await c.point('Specify first point:'); if (!isPt(p1)) return; const p2 = await c.point('Specify second point:', { base: p1 }); if (!isPt(p2)) return; nl = hyp(p2[0] - p1[0], p2[1] - p1[1]); }
      if (typeof nl !== 'number' || !(nl > 0)) return;
      applyT(c, ids, M(nl / r), copy); c.clearSel(); return;
    }
    if (typeof s !== 'number' || !(s > 0)) { if (typeof s === 'number') c.msg('Scale factor must be positive.'); return; }
    applyT(c, ids, M(s), copy); c.clearSel(); return;
  }
};

export const R9_DESCS = {
  AREA: 'Area and perimeter of points or objects (Add / Subtract running totals)',
  MEASUREGEOM: 'Measure distance, radius, angle, area, or measure quickly under the cursor',
  MASSPROP: 'Area, centroid, moments of inertia of regions and closed shapes',
  ALIGN: 'Move, rotate and optionally scale objects by one or two point pairs',
  REVERSE: 'Reverse the direction of lines, polylines and multilines',
  BOUNDARY: 'Closed polyline or region from an area picked inside',
  REGION: 'Turn closed shapes into region objects', UNION: 'Join regions', SUBTRACT: 'Subtract regions from regions', INTERSECT: 'Keep the overlap of regions',
  PEDIT: 'Edit polylines: close, join, width, vertices, fit, spline, decurve',
  BLEND: 'Smooth curve joining the ends of two objects',
  WIPEOUT: 'Masking area that hides objects behind it (Frames on/off)',
  MLINE: 'Multiline: parallel lines drawn together', MLSTYLE: 'Create or set multiline styles', MLEDIT: 'Edit multiline joints and vertices',
  IMAGEATTACH: 'Attach a PNG or JPEG picture', IMAGE: 'Attach a PNG or JPEG picture', IMAGECLIP: 'Clip an image to a rectangle or polygon', IMAGEFRAME: 'Image frames off (0), on (1), shown but not plotted (2)',
  DRAWORDER: 'Bring objects to the front or send them to the back',
  DIMORDINATE: 'Ordinate dimension (X or Y datum)', DIMARC: 'Arc length dimension', DIMJOGGED: 'Jogged radius dimension', QDIM: 'Quick dimensions from selected geometry',
  DIMSPACE: 'Even out the spacing of parallel dimensions', DIMTOL: 'Tolerance display of the current dimension style',
  FIND: 'Find and replace text', '-FIND': 'Find and replace text (command line)',
  SCRIPT: 'Run a script file of commands', ACTRECORD: 'Record typed commands as a script', ACTSTOP: 'Stop recording and save the script',
  VIEW: 'Named views: save and restore', '-VIEW': 'Named views (command line)',
  UCS: 'User coordinate system: origin and rotation', UCSICON: 'Coordinate icon on or off', PLAN: 'Plan view of the current coordinate system',
  VPORTS: 'Split model space into tiled viewports', '-VPORTS': 'Tiled viewports (command line)', OPTIONS: 'Options: display, files, drafting, selection, preferences',
};
export const R9_ALIASES = {
  AA: 'AREA', MEA: 'MEASUREGEOM', AL: 'ALIGN', BO: 'BOUNDARY', '-BOUNDARY': 'BOUNDARY', REG: 'REGION', UNI: 'UNION', SU: 'SUBTRACT', IN: 'INTERSECT',
  PE: 'PEDIT', ML: 'MLINE', '-MLEDIT': 'MLEDIT', IAT: 'IMAGEATTACH', IM: 'IMAGEATTACH', ICL: 'IMAGECLIP', DR: 'DRAWORDER',
  DOR: 'DIMORDINATE', DAR: 'DIMARC', DJO: 'DIMJOGGED', JOG: 'DIMJOGGED', SCR: 'SCRIPT', V: 'VIEW', OP: 'OPTIONS', PREFERENCES: 'OPTIONS',
  '-IMAGE': 'IMAGEATTACH', MASSPROP: 'MASSPROP',
};

const KEEP_SEL = new Set(['FIND', '-FIND']);
export function installR9() {
  for (const [k, fn] of Object.entries(R9_CMDS)) {
    CMDS[k] = KEEP_SEL.has(k) ? fn : async (c, r) => { try { return await fn(c, r); } finally { if (c.__sel && c.clearSel) c.clearSel(); } };
  }
  CMDS.IMAGE = CMDS.IMAGEATTACH;
  Object.assign(P.COMMANDS, R9_DESCS);
  for (const [a, cm] of Object.entries(R9_ALIASES)) if (a !== cm) P.ALIASES[a] = cm;
}
