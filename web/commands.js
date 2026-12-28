// 2DCAD — drawing & editing commands. Each command is an async function driven by the
// input context `c` provided by app.js (c.point / c.dist / c.angle / c.string / c.entity / c.select ...).
import * as G from './geom.js';
import { arcFrom3, circleFrom3, deg, fmt, normAng, rectFrom } from './cmdparse.js';
import * as R17 from './r17lib.js';

const L = (p, q) => ({ type: 'line', x1: p[0], y1: p[1], x2: q[0], y2: q[1] });
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const len = (v) => Math.hypot(v[0], v[1]);
const ang = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
const rectPts = (a, b) => [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]];
const CURVES = ['line', 'circle', 'arc', 'polyline', 'ellipse'];
const PREVIEW_CAP = 400;

function transformPreview(c, ids, M) {
  const out = [];
  for (const id of ids.slice(0, PREVIEW_CAP)) { const e = c.get(id); if (e) { try { out.push(G.transform(e, M)); } catch { /* skip */ } } }
  return out;
}

function applyTransform(c, ids, M, copy = false) {
  let n = 0;
  for (const id of ids) {
    const e = c.get(id); if (!e) continue;
    const t = G.transform(e, M);
    if (copy) c.add(t); else c.update({ ...t, id: e.id });
    n++;
  }
  return n;
}

async function pickSel(c, prompt) {
  const ids = await c.select(prompt || 'Select objects:');
  if (!ids || !ids.length) { c.msg('Nothing selected.'); return null; }
  return ids;
}

export const CMDS = {
  async LINE(c) {
    let first = await c.point('Specify first point:');
    if (!first || typeof first === 'string') return;
    let p0 = first; const segs = [];
    for (;;) {
      const kw = segs.length >= 2 ? ['Close', 'Undo'] : ['Undo'];
      const p = await c.point('Specify next point', { base: p0, keywords: kw, preview: (q) => [L(p0, q)] });
      if (p === null) return;
      if (p === 'Undo' && !segs.length) { // back to the first point
        first = await c.point('Specify first point:'); if (!first || typeof first === 'string') return;
        p0 = first; continue;
      }
      if (p === 'Undo') {
        c.remove([segs.pop()]);
        const last = segs.length ? c.get(segs[segs.length - 1]) : null;
        p0 = last ? [last.x2, last.y2] : first; c.setLast(p0); continue;
      }
      if (p === 'Close') { c.add(L(p0, first)); return; }
      if (len(sub(p, p0)) < 1e-12) continue;
      const fx = c.deferred ? c.deferred(p0) : null; // a start given as a deferred tangent, now fixed
      if (fx) { if (p0 === first) first = fx; p0 = fx; }
      segs.push(c.add(L(p0, p)).id); p0 = p;
    }
  },

  async PLINE(c) {
    const first = await c.point('Specify start point:');
    if (!first || typeof first === 'string') return;
    const pts = [first];
    for (;;) {
      const kw = pts.length >= 3 ? ['Close', 'Undo'] : pts.length >= 2 ? ['Undo'] : [];
      const p = await c.point('Specify next point', { base: pts[pts.length - 1], keywords: kw, preview: (q) => [{ type: 'polyline', pts: [...pts, q], closed: false }] });
      if (p === null) break;
      if (p === 'Undo') { pts.pop(); c.setLast(pts[pts.length - 1]); continue; }
      if (p === 'Close') { c.add({ type: 'polyline', pts, closed: true }); return; }
      pts.push(p);
    }
    if (pts.length >= 2) c.add({ type: 'polyline', pts, closed: false });
  },

  async RECT(c) {
    const a = await c.point('Specify first corner:');
    if (!a) return;
    const b = await c.point('Specify other corner', { base: a, rubber: false, preview: (q) => [{ type: 'polyline', pts: rectPts(a, q), closed: true }] });
    if (!b || typeof b === 'string') return;
    if (Math.abs(b[0] - a[0]) < 1e-12 || Math.abs(b[1] - a[1]) < 1e-12) { c.msg('Rectangle has zero size.'); return; }
    c.add({ type: 'polyline', pts: rectPts(a, b), closed: true });
  },

  async CIRCLE(c) {
    const p = await c.point('Specify center point', { keywords: ['2P', '3P'] });
    if (!p) return;
    if (p === '2P') {
      const a = await c.point('Specify first end of diameter:'); if (!a || typeof a === 'string') return;
      const b = await c.point('Specify second end of diameter', { base: a, preview: (q) => [{ type: 'circle', cx: (a[0] + q[0]) / 2, cy: (a[1] + q[1]) / 2, r: len(sub(q, a)) / 2 }] });
      if (!b || typeof b === 'string') return;
      const r = len(sub(b, a)) / 2; if (r < 1e-12) return;
      c.add({ type: 'circle', cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2, r }); c.st.lastR = r; return;
    }
    if (p === '3P') {
      const a = await c.point('Specify first point on circle:'); if (!a || typeof a === 'string') return;
      const b = await c.point('Specify second point on circle', { base: a }); if (!b || typeof b === 'string') return;
      const q3 = await c.point('Specify third point on circle', { preview: (q) => { const k = circleFrom3(a, b, q); return k ? [{ type: 'circle', ...k }] : []; } });
      if (!q3 || typeof q3 === 'string') return;
      const k = circleFrom3(a, b, q3); if (!k) { c.msg('Points are collinear.'); return; }
      c.add({ type: 'circle', ...k }); c.st.lastR = k.r; return;
    }
    let r = await c.dist(`Specify radius${c.st.lastR ? ` <${fmt(c.st.lastR)}>` : ''}`, {
      base: p, keywords: ['Diameter'], default: c.st.lastR, preview: (q) => [{ type: 'circle', cx: p[0], cy: p[1], r: len(sub(q, p)) }],
    });
    if (r === 'Diameter') {
      const d = await c.dist('Specify diameter', { base: p, preview: (q) => [{ type: 'circle', cx: p[0], cy: p[1], r: len(sub(q, p)) / 2 }] });
      if (typeof d !== 'number') return; r = d / 2;
    }
    if (typeof r !== 'number' || !(r > 0)) return;
    c.add({ type: 'circle', cx: p[0], cy: p[1], r }); c.st.lastR = r;
  },

  async ARC(c) {
    const p1 = await c.point('Specify start point of arc', { keywords: ['Center'] });
    if (!p1) return;
    if (p1 === 'Center') {
      const ce = await c.point('Specify center point of arc:'); if (!ce || typeof ce === 'string') return;
      const s = await c.point('Specify start point of arc', { base: ce }); if (!s || typeof s === 'string') return;
      const r = len(sub(s, ce)); if (r < 1e-12) return;
      const a1 = ang(ce, s);
      const mk = (q) => ({ type: 'arc', cx: ce[0], cy: ce[1], r, a1, a2: ang(ce, q) });
      const e = await c.point('Specify end point of arc (counter-clockwise)', { base: ce, preview: (q) => [mk(q)] });
      if (!e || typeof e === 'string') return;
      c.add(mk(e)); return;
    }
    const p2 = await c.point('Specify second point of arc', { base: p1 }); if (!p2 || typeof p2 === 'string') return;
    const p3 = await c.point('Specify end point of arc', { base: p2, preview: (q) => { const a = arcFrom3(p1, p2, q); return a ? [{ type: 'arc', ...a }] : [L(p1, q)]; } });
    if (!p3 || typeof p3 === 'string') return;
    const a = arcFrom3(p1, p2, p3); if (!a) { c.msg('Points are collinear.'); return; }
    c.add({ type: 'arc', ...a });
  },

  async TEXT(c) {
    const p = await c.point('Specify start point of text:'); if (!p || typeof p === 'string') return;
    const h = await c.dist(`Specify height <${fmt(c.st.textH)}>`, { base: p, default: c.st.textH });
    if (typeof h !== 'number' || !(h > 0)) return;
    c.st.textH = h;
    const rot = await c.angle(`Specify rotation angle <${fmt(deg(c.st.textRot))}>`, { base: p, default: c.st.textRot });
    if (typeof rot !== 'number') return;
    c.st.textRot = rot;
    const text = await c.string('Enter text:', { spaces: true });
    if (!text) return;
    c.add({ type: 'text', x: p[0], y: p[1], h, rot, text, align: 'left' });
  },

  DIMLIN: (c) => linDim(c, 'linear'),
  DIMALIGNED: (c) => linDim(c, 'aligned'),
  DIMRAD: (c) => radDim(c, 'radius'),
  DIMDIA: (c) => radDim(c, 'diameter'),

  async MOVE(c) {
    const ids = await pickSel(c); if (!ids) return;
    const b = await c.point('Specify base point:'); if (!b || typeof b === 'string') return;
    const M = (q) => G.matTranslate(q[0] - b[0], q[1] - b[1]);
    const q = await c.point('Specify second point', { base: b, preview: (q) => transformPreview(c, ids, M(q)) });
    if (!q || typeof q === 'string') return;
    c.msg(`${applyTransform(c, ids, M(q))} object(s) moved.`);
    c.clearSel();
  },

  async COPY(c) {
    const ids = await pickSel(c); if (!ids) return;
    const b = await c.point('Specify base point:'); if (!b || typeof b === 'string') return;
    const M = (q) => G.matTranslate(q[0] - b[0], q[1] - b[1]);
    for (;;) {
      const q = await c.point('Specify second point or <exit>', { base: b, preview: (q) => transformPreview(c, ids, M(q)) });
      if (!q || typeof q === 'string') break;
      applyTransform(c, ids, M(q), true);
    }
    c.clearSel();
  },

  async ROTATE(c) {
    const ids = await pickSel(c); if (!ids) return;
    const b = await c.point('Specify base point:'); if (!b || typeof b === 'string') return;
    const M = (a) => G.matRotate(a, b[0], b[1]);
    const a = await c.angle('Specify rotation angle', { base: b, preview: (q) => transformPreview(c, ids, M(ang(b, q))) });
    if (typeof a !== 'number') return;
    applyTransform(c, ids, M(a)); c.clearSel();
  },

  async SCALE(c) {
    const ids = await pickSel(c); if (!ids) return;
    const b = await c.point('Specify base point:'); if (!b || typeof b === 'string') return;
    const M = (s) => G.matScale(s, b[0], b[1]);
    const s = await c.dist('Specify scale factor', { base: b, preview: (q) => { const f = len(sub(q, b)); return f > 1e-9 ? transformPreview(c, ids, M(f)) : []; } });
    if (typeof s !== 'number' || !(s > 0)) { if (typeof s === 'number') c.msg('Scale factor must be positive.'); return; }
    applyTransform(c, ids, M(s)); c.clearSel();
  },

  async MIRROR(c) {
    const ids = await pickSel(c); if (!ids) return;
    const a = await c.point('Specify first point of mirror line:'); if (!a || typeof a === 'string') return;
    const b = await c.point('Specify second point of mirror line', { base: a, preview: (q) => (len(sub(q, a)) > 1e-9 ? transformPreview(c, ids, G.matMirror(a, q)) : []) });
    if (!b || typeof b === 'string' || len(sub(b, a)) < 1e-12) return;
    const k = await c.keyword('Erase source objects? [Yes/No] <No>:', ['Yes', 'No'], 'No');
    if (!k) return;
    applyTransform(c, ids, G.matMirror(a, b), k === 'No'); c.clearSel();
  },

  async OFFSET(c) {
    const d = await c.dist(`Specify offset distance${c.st.offsetDist ? ` <${fmt(c.st.offsetDist)}>` : ''}`, { default: c.st.offsetDist });
    if (typeof d !== 'number' || !(d > 0)) return;
    c.st.offsetDist = d;
    for (;;) {
      const pick = await c.entity('Select object to offset or <exit>:', { types: CURVES });
      if (!pick || typeof pick === 'string') return;
      const ent = pick.ent;
      const side = await c.point('Specify point on side to offset', { nosnap: true, preview: (q) => { try { const o = G.offset(ent, d, q); return o ? [o, ...(o.more || [])] : []; } catch { return []; } } });
      if (!side || typeof side === 'string') return;
      let o = null; try { o = G.offset(ent, d, side); } catch (e) { console.warn(e); }
      if (o) { for (const x of [o, ...(o.more || [])]) c.add({ ...x, layer: ent.layer, color: ent.color }); } else c.msg('Cannot offset that object.');
    }
  },

  TRIM: (c) => trimExtend(c, 'trim'),
  EXTEND: (c) => trimExtend(c, 'extend'),

  async ERASE(c) {
    const ids = await pickSel(c); if (!ids) return;
    c.remove(ids); c.clearSel(); // ERASE prints nothing after removing the objects
  },

  async EXPLODE(c) {
    const ids = await pickSel(c); if (!ids) return;
    let n = 0;
    for (const id of ids) {
      const e = c.get(id); if (!e || !['insert', 'polyline', 'dim'].includes(e.type)) continue;
      let parts = null; try { parts = G.explode(e, c.doc); } catch (er) { console.warn(er); }
      if (parts && parts.length) { c.replace(id, parts); n++; }
    }
    c.msg(n ? `${n} object(s) exploded.` : 'No explodable objects (blocks, polylines, dimensions) selected.');
    c.clearSel();
  },

  async BLOCK(c) {
    let name;
    for (;;) {
      name = await c.string('Enter block name or [?]:', { spaces: true });
      if (!name) return;
      name = name.trim();
      if (name !== '?') break;
      const ns = Object.keys(c.doc.blocks || {}).filter((n) => !/^\*/.test(n)).sort();
      c.msg(ns.length ? `Defined blocks: ${ns.join(', ')}` : 'No blocks defined in this drawing.');
    }
    if (!/^[^<>\/\\":;?*|=,`]{1,255}$/.test(name)) { c.msg('Invalid block name.'); return; }
    if (c.doc.blocks[name]) {
      const k = await c.keyword(`Block "${name}" exists. Redefine? [Yes/No] <No>:`, ['Yes', 'No'], 'No');
      if (k !== 'Yes') return;
    }
    let base, anno = false;
    for (;;) {
      base = await c.point('Specify insertion base point or', { keywords: ['Annotative'] });
      if (base !== 'Annotative') break;
      const k = await c.keyword(`Create annotative block [Yes/No] <${anno ? 'Yes' : 'No'}>:`, ['Yes', 'No'], anno ? 'Yes' : 'No'); if (k) anno = k === 'Yes';
    }
    if (!base || typeof base === 'string') return;
    const ids = await pickSel(c); if (!ids) return;
    const ents = ids.map((id) => c.get(id)).filter(Boolean).map((e) => G.clone(e));
    if (ents.some((e) => e.type === 'insert' && e.block === name)) { c.msg('A block cannot contain itself.'); return; }
    c.setBlock(name, { base: [base[0], base[1]], ents, ...(anno ? { annotative: true } : {}) });
    c.remove(ids);
    c.add({ type: 'insert', block: name, x: base[0], y: base[1], sx: 1, sy: 1, rot: 0 });
    if (!/^-/.test(c.invoked || '')) c.msg(`Block "${name}" defined with ${ents.length} object(s).`); // -BLOCK ends without a word
    c.clearSel();
  },

  async INSERT(c) { // -INSERT: name, then [Basepoint/Scale/X/Y/Z/Rotate] before the point, X / Y scales with Corner / XYZ after it
    const names = Object.keys(c.doc.blocks || {}).filter((n) => !/^\*/.test(n));
    const def = c.st.lastBlock && c.doc.blocks[c.st.lastBlock] ? c.st.lastBlock : names[0] || null;
    let name;
    for (;;) { // always asked, also with no blocks: a drawing file name can be typed
      name = await c.string(`Enter block name or [?]${def ? ` <${def}>` : ''}:`, { ...(def ? { default: def } : {}), spaces: true });
      if (!name) return;
      if (name.trim() !== '?') break;
      c.msg(names.length ? `Defined blocks: ${names.join(', ')}` : 'No blocks defined in this drawing.');
    }
    const typed = name.trim();
    name = names.find((n) => n.toLowerCase() === typed.toLowerCase());
    if (!name && INSERT_FILE.load) name = await INSERT_FILE.load(c, typed);
    if (!name) { c.msg(`Block "${typed}" not found, and no drawing file was picked.`); return; }
    c.st.lastBlock = name;
    const base = c.doc.blocks[name].base || [0, 0];
    let bp = null, sx = null, sy = null, rot = null;
    const place = (p, x, y, r) => { // the insertion point that puts the chosen base point at p
      if (!bp) return [p[0], p[1]];
      const v = [(bp[0] - base[0]) * x, (bp[1] - base[1]) * y], cs = Math.cos(r), sn = Math.sin(r);
      return [p[0] - (v[0] * cs - v[1] * sn), p[1] - (v[0] * sn + v[1] * cs)];
    };
    const mk = (p, x = 1, y = x, r = 0) => { const q = place(p, x, y, r); return { type: 'insert', block: name, x: q[0], y: q[1], sx: x, sy: y, rot: r }; };
    let p;
    for (;;) {
      p = await c.point('Specify insertion point or [Basepoint/Scale/X/Y/Z/Rotate]:', { keywords: ['Basepoint', 'Scale', 'X', 'Y', 'Z', 'Rotate'], preview: (q) => [mk(q, sx ?? 1, sy ?? sx ?? 1, rot ?? 0)] });
      if (!p) return;
      if (Array.isArray(p)) break;
      if (p === 'Basepoint') { const b = await c.point('Specify base point:'); if (Array.isArray(b)) bp = [b[0], b[1]]; continue; }
      if (p === 'Scale') { const v = await c.dist('Specify scale factor for XYZ axes <1>', { default: 1 }); if (typeof v === 'number' && v !== 0) { sx = v; sy = v; } continue; }
      if (p === 'X' || p === 'Z') { const v = await c.dist(`Specify ${p} scale factor <1>`, { default: 1 }); if (typeof v === 'number' && v !== 0 && p === 'X') sx = v; continue; }
      if (p === 'Y') { const v = await c.dist('Specify Y scale factor <1>', { default: 1 }); if (typeof v === 'number' && v !== 0) sy = v; continue; }
      if (p === 'Rotate') { const v = await c.angle('Specify rotation angle <0>', { default: 0 }); if (typeof v === 'number') rot = v; continue; }
    }
    if (sx == null) {
      for (;;) {
        const v = await c.point('Enter X scale factor, specify opposite corner, or [Corner/XYZ] <1>:', { numbers: true, keywords: ['Corner', 'XYZ'], default: 1, base: p, rubber: false });
        if (v === null || v === undefined) return;
        if (typeof v === 'number') { if (v === 0) { c.msg('Value must be nonzero.'); continue; } sx = v; break; }
        if (v === 'XYZ') continue;
        if (v === 'Corner') { const q = await c.point('Specify opposite corner:', { base: p }); if (Array.isArray(q)) { sx = q[0] - p[0] || 1; sy = q[1] - p[1] || 1; } break; }
        if (Array.isArray(v)) { sx = v[0] - p[0] || 1; sy = v[1] - p[1] || 1; break; }
      }
      if (sy == null) { const v = await c.dist('Enter Y scale factor <use X scale factor>', { default: sx }); if (v === null || v === undefined) return; sy = typeof v === 'number' && v !== 0 ? v : sx; }
    } else if (sy == null) sy = sx;
    if (rot == null) {
      const r = await c.angle('Specify rotation angle <0>', { base: p, default: 0, preview: (q) => [mk(p, sx, sy, ang(p, q))] });
      if (typeof r !== 'number') return; rot = r;
    }
    c.add(mk(p, sx, sy, rot));
  },
};

/** Set by the app: load a drawing file as a block for -INSERT when the typed name is no block (returns the block name). */
export const INSERT_FILE = { load: null };
Object.assign(CMDS, {
  async FILLET(c) {
    let multiple = false;
    for (;;) {
      const r0 = c.st.filletR || 0, tm = c.st.trimmode !== 0;
      c.msg(`Current settings: Mode = ${tm ? 'TRIM' : 'NOTRIM'}, Radius = ${R17.flen(r0, c.doc)}`);
      const a = await c.entity('Select first object', { types: CORNER_TYPES, keywords: ['Polyline', 'Radius', 'Trim', 'Multiple'] });
      if (!a) return;
      if (a === 'Radius') {
        const r = await c.dist(`Specify fillet radius <${fmt(r0)}>`, { default: r0 });
        if (typeof r === 'number' && r >= 0) c.st.filletR = r; else if (typeof r === 'number') c.msg('Radius must not be negative.');
        continue;
      }
      if (a === 'Trim') { await askTrim(c); continue; }
      if (a === 'Multiple') { multiple = true; continue; }
      if (a === 'Polyline') {
        const pk = await c.entity('Select 2D polyline:', { types: ['polyline'] });
        if (!pk || typeof pk === 'string') return;
        if (!(r0 > 0)) { c.msg('Radius is 0: polyline corners are already sharp.'); if (multiple) continue; return; }
        const res = G.filletPolyline(pk.ent, r0);
        if (res.count) c.update({ ...res.ent, id: pk.ent.id });
        c.msg(`${res.count} line${res.count === 1 ? ' was' : 's were'} filleted`);
        if (multiple) continue; return;
      }
      const ok = await cornerTwo(c, a, (b) => G.filletCurves(a.ent, a.pt, b.ent, b.pt, r0, tm), 'Select second object');
      if (ok === 'exit' || !multiple) return;
    }
  },

  async CHAMFER(c) {
    let multiple = false, said = false;
    for (;;) {
      const d1 = c.st.chamD1 || 0, d2 = c.st.chamD2 ?? d1, tm = c.st.trimmode !== 0;
      if (!said && (said = true)) c.msg(`(${tm ? 'TRIM' : 'NOTRIM'} mode) Current chamfer Dist1 = ${R17.flen(d1, c.doc)}, Dist2 = ${R17.flen(d2, c.doc)}`);
      const a = await c.entity('Select first line', { types: CORNER_TYPES, keywords: ['Polyline', 'Distance', 'Angle', 'Trim', 'Multiple'] });
      if (!a) return;
      if (a === 'Distance') {
        const x = await c.dist(`Specify first chamfer distance <${fmt(d1)}>`, { default: d1 });
        if (typeof x !== 'number' || x < 0) continue;
        const y = await c.dist(`Specify second chamfer distance <${fmt(x)}>`, { default: x });
        if (typeof y !== 'number' || y < 0) continue;
        c.st.chamD1 = x; c.st.chamD2 = y; continue;
      }
      if (a === 'Angle') { // length on the first line and angle from it
        const x = await c.dist(`Specify chamfer length on the first line <${fmt(d1)}>`, { default: d1 });
        if (typeof x !== 'number' || x < 0) continue;
        const an = await c.angle('Specify chamfer angle from the first line <45>', { default: Math.PI / 4 });
        if (typeof an !== 'number' || !(an > 0 && an < Math.PI / 2)) { c.msg('The angle must be between 0 and 90 degrees.'); continue; }
        c.st.chamD1 = x; c.st.chamD2 = x * Math.tan(an); continue; // for a square corner
      }
      if (a === 'Trim') { await askTrim(c); continue; }
      if (a === 'Multiple') { multiple = true; continue; }
      if (a === 'Polyline') {
        const pk = await c.entity('Select 2D polyline:', { types: ['polyline'] });
        if (!pk || typeof pk === 'string') return;
        const res = G.chamferPolyline(pk.ent, d1, d2);
        if (res.count) c.update({ ...res.ent, id: pk.ent.id });
        c.msg(`${res.count} line${res.count === 1 ? ' was' : 's were'} chamfered`);
        if (multiple) continue; return;
      }
      const ok = await cornerTwo(c, a, (b) => G.chamferCurves(a.ent, a.pt, b.ent, b.pt, d1, d2, tm), 'Select second line');
      if (ok === 'exit' || !multiple) return;
    }
  },

  async STRETCH(c) {
    c.msg('Select objects to stretch by crossing window.');
    const a = await c.point('Specify first corner:', { nosnap: true }); if (!a || typeof a === 'string') return;
    const b = await c.point('Specify opposite corner', { nosnap: true, rubber: false, preview: (q) => [{ type: 'polyline', pts: rectPts(a, q), closed: true }] });
    if (!b || typeof b === 'string') return;
    const r = rectFrom(a, b);
    const ids = c.crossing(r);
    if (!ids.length) { c.msg('Nothing selected.'); return; }
    c.msg(`${ids.length} object(s) found.`);
    const base = await c.point('Specify base point:'); if (!base || typeof base === 'string') return;
    const st = (q) => ids.slice(0, PREVIEW_CAP).map((id) => { const e = c.get(id); try { return e && G.stretch(e, r, q[0] - base[0], q[1] - base[1], c.doc); } catch { return null; } }).filter(Boolean);
    const q = await c.point('Specify second point', { base, preview: st });
    if (!q || typeof q === 'string') return;
    let n = 0;
    for (const id of ids) {
      const e = c.get(id); if (!e) continue;
      const t = G.stretch(e, r, q[0] - base[0], q[1] - base[1], c.doc);
      if (t) { c.update({ ...t, id: e.id }); n++; }
    }
    c.msg(`${n} object(s) stretched.`); c.clearSel();
  },

  ARRAY: (c) => arrayCmd(c, null),
  ARRAYRECT: (c) => arrayCmd(c, 'Rectangular'),
  ARRAYPOLAR: (c) => arrayCmd(c, 'Polar'),

  async POLYGON(c) {
    const n = await askInt(c, 'Enter number of sides', c.st.polySides || 4, 3, 1024);
    if (n === null) return;
    c.st.polySides = n;
    const ce = await c.point('Specify center of polygon', { keywords: ['Edge'] });
    if (!ce) return;
    if (ce === 'Edge') {
      const p1 = await c.point('Specify first endpoint of edge:'); if (!p1 || typeof p1 === 'string') return;
      const p2 = await c.point('Specify second endpoint of edge', { base: p1, preview: (q) => (len(sub(q, p1)) > 1e-9 ? [{ type: 'polyline', pts: G.polygonFromEdge(n, p1, q), closed: true }] : []) });
      if (!p2 || typeof p2 === 'string' || len(sub(p2, p1)) < 1e-12) return;
      c.add({ type: 'polyline', pts: G.polygonFromEdge(n, p1, p2), closed: true }); return;
    }
    const def = c.st.polyMode || 'Inscribed';
    const mode = await c.keyword(`Enter an option [Inscribed in circle/Circumscribed about circle] <${def[0]}>:`, ['Inscribed', 'Circumscribed'], def);
    if (!mode) return;
    c.st.polyMode = mode;
    const ins = mode === 'Inscribed';
    const mk = (q) => {
      if (typeof q === 'number') return G.polygonPts(n, ce, q, ins, ins ? Math.PI / 2 : -Math.PI / 2);
      const r = len(sub(q, ce)); return r > 1e-12 ? G.polygonPts(n, ce, r, ins, ang(ce, q)) : null;
    };
    const rq = await c.point('Specify radius of circle', { base: ce, numbers: true, preview: (q) => { const pts = mk(q); return pts ? [{ type: 'polyline', pts, closed: true }] : []; } });
    if (rq === null || typeof rq === 'string') return;
    const pts = mk(rq); if (!pts) return;
    c.add({ type: 'polyline', pts, closed: true });
  },

  async ELLIPSE(c) {
    const first = await c.point('Specify axis endpoint of ellipse', { keywords: ['Center'] });
    if (!first) return;
    let ce, v;
    if (first === 'Center') {
      ce = await c.point('Specify center of ellipse:'); if (!ce || typeof ce === 'string') return;
      const e = await c.point('Specify endpoint of axis', { base: ce }); if (!e || typeof e === 'string') return;
      v = sub(e, ce);
    } else {
      const e2 = await c.point('Specify other endpoint of axis', { base: first, preview: (q) => [L(first, q)] }); if (!e2 || typeof e2 === 'string') return;
      ce = [(first[0] + e2[0]) / 2, (first[1] + e2[1]) / 2]; v = sub(e2, ce);
    }
    if (len(v) < 1e-12) { c.msg('Axis has zero length.'); return; }
    const mk = (b) => ({ type: 'polyline', pts: G.ellipsePts(ce, v, b, 64), closed: true });
    const b = await c.dist('Specify distance to other axis', { base: ce, preview: (q) => { const d = len(sub(q, ce)); return d > 1e-9 ? [mk(d)] : []; } });
    if (typeof b !== 'number' || !(b > 0)) return;
    c.add(mk(b));
  },

  async JOIN(c) {
    const ids = await pickSel(c, 'Select lines and polylines to join:'); if (!ids) return;
    const ents = ids.map((id) => c.get(id)).filter(Boolean);
    const sz = ents.reduce((m, e) => { try { const b = G.bbox(e, c.doc); return Math.max(m, Math.abs(b[0]), Math.abs(b[1]), Math.abs(b[2]), Math.abs(b[3])); } catch { return m; } }, 1);
    const chains = G.joinChains(ents, sz * 1e-9 + 1e-9);
    if (!chains.length) { c.msg('No touching lines or open polylines to join.'); c.clearSel(); return; }
    let n = 0;
    for (const ch of chains) {
      const src = c.get(ch.ids[0]);
      c.remove(ch.ids); n += ch.ids.length;
      c.add({ type: 'polyline', pts: ch.pts, closed: ch.closed, layer: src.layer, color: src.color });
    }
    c.msg(`${n} object(s) joined into ${chains.length} polyline(s).`); c.clearSel();
  },

  async BREAK(c) {
    const pick = await c.entity('Select object:', { types: CURVES });
    if (!pick || typeof pick === 'string') return;
    let p1 = pick.pt; c.setLast(p1);
    let p2 = await c.point('Specify second break point', { keywords: ['First point'] });
    if (!p2) return;
    if (p2 === 'First point') {
      p1 = await c.point('Specify first break point:'); if (!p1 || typeof p1 === 'string') return;
      p2 = await c.point('Specify second break point', { base: p1 }); if (!p2 || typeof p2 === 'string') return;
    }
    const e = pick.ent;
    let res = null; try { res = G.breakEnt(e, p1, p2); } catch (er) { console.warn(er); }
    if (!res || (res.length === 1 && sameGeom(res[0], e))) { c.msg(e.type === 'circle' || (e.type === 'polyline' && e.closed) ? 'A closed object needs two different break points.' : 'Nothing to break.'); return; }
    c.replace(e.id, res);
  },

  async MATCHPROP(c) {
    const src = await c.entity('Select source object:');
    if (!src || typeof src === 'string') return;
    const s = src.ent;
    c.msg(`Source: layer "${s.layer}", color ${s.color === 256 || s.color == null ? 'ByLayer' : s.color}.`);
    const ids = await pickSel(c, 'Select destination objects:'); if (!ids) return;
    let n = 0;
    for (const id of ids) { const e = c.get(id); if (!e || id === s.id) continue; const u = { ...e, layer: s.layer, color: s.color ?? 256, ltype: s.ltype, lw: s.lw, ltscale: s.ltscale };
      if (s.type === 'hatch' && e.type === 'hatch') Object.assign(u, { pattern: s.pattern, scale: s.scale, angle: s.angle });
      for (const q of Object.keys(u)) if (u[q] === undefined) delete u[q];
      c.update(u); n++; }
    c.msg(`${n} object(s) updated.`); c.clearSel();
  },

  async DIST(c) {
    const a = await c.point('Specify first point:'); if (!a || typeof a === 'string') return;
    const b = await c.point('Specify second point', { base: a }); if (!b || typeof b === 'string') return;
    for (const line of R17.distReport(a, b, c.doc)) c.msg(line);
  },

  async ID(c) {
    const p = await c.point('Specify point:'); if (!p || typeof p === 'string') return;
    c.msg(R17.idReport(p, c.doc));
  },

  async LIST(c) {
    const ids = await pickSel(c); if (!ids) return;
    for (const id of ids.slice(0, 200)) { const e = c.get(id); if (e) for (const line of describe(e, c.doc)) c.msg(line); }
    if (ids.length > 200) c.msg(`… ${ids.length - 200} more object(s) not listed.`);
    c.clearSel();
  },

  async TEXTEDIT(c) {
    for (;;) {
      const pick = await c.entity('Select text or dimension to edit:', { types: ['text', 'dim'] });
      if (!pick || typeof pick === 'string') return;
      const e = pick.ent;
      const cur = e.type === 'text' ? e.text ?? '' : e.text ?? '<>';
      const t = await c.string(`Enter new text <${cur}>:`, { spaces: true, default: cur });
      if (t === null || t === undefined) return;
      if (e.type === 'text') { if (t === '') { c.msg('Text cannot be empty.'); continue; } c.update({ ...c.get(e.id), text: t }); }
      else { const n = { ...c.get(e.id) }; if (t === '' || t === '<>') delete n.text; else n.text = t; c.update(n); }
    }
  },

  async DIM(c) {
    const k = await c.keyword('Dimension type [Linear/Aligned/Radius/Diameter] <Linear>:', ['Linear', 'Aligned', 'Radius', 'Diameter'], 'Linear');
    if (!k) return;
    return CMDS[{ Linear: 'DIMLIN', Aligned: 'DIMALIGNED', Radius: 'DIMRAD', Diameter: 'DIMDIA' }[k]](c);
  },

  async ZOOM(c) {
    const v = await c.point('Specify corner of window, enter a scale factor (nX or nXP), or', { keywords: ['All', 'Extents', 'Previous', 'Window'], numbers: true, nosnap: true, pattern: /^[\d.]+(?:\s*[:/]\s*[\d.]+)?\s*xp$/i });
    if (v === null || v === undefined) return;
    if (v && v.text) { c.zoom({ xp: v.text }); return; }
    if (typeof v === 'number') { if (v > 0) c.zoom({ factor: v }); else c.msg('Scale factor must be positive.'); return; }
    if (v === 'Extents') { c.zoom({ extents: true }); return; }
    if (v === 'All') { c.zoom({ all: true }); return; }
    if (v === 'Previous') { c.zoom({ previous: true }); return; }
    let a = v;
    if (v === 'Window') { a = await c.point('Specify first corner:', { nosnap: true }); if (!a || typeof a === 'string') return; }
    const b = await c.point('Specify opposite corner', { nosnap: true, rubber: false, preview: (q) => [{ type: 'polyline', pts: rectPts(a, q), closed: true }] });
    if (!b || typeof b === 'string') return;
    if (Math.abs(b[0] - a[0]) < 1e-12 && Math.abs(b[1] - a[1]) < 1e-12) return;
    c.zoom({ window: rectFrom(a, b) });
  },

  async PAN(c) {
    await c.pan('Drag to pan. Press Esc or Enter to exit.');
  },

  async LAYER(c) {
    c.focusLayers();
    const find = (nm) => c.doc.layers.find((l) => l.name.toLowerCase() === String(nm).trim().toLowerCase());
    const names = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
    for (;;) {
      const k = await c.keyword(`Current layer: "${c.doc.current}". Enter an option [New/Make/Set/On/Off/Lock/Unlock/Color/LType/LWeight/List] <exit>:`, ['New', 'Make', 'Set', 'On', 'Off', 'Lock', 'Unlock', 'Color', 'LType', 'LWeight', 'List'], null);
      if (!k) return;
      if (k === 'LType' || k === 'LWeight') {
        const v = await c.string(k === 'LType' ? 'Enter a loaded linetype name <Continuous>:' : 'Enter lineweight (mm) or Default <Default>:', { default: k === 'LType' ? 'Continuous' : 'Default' });
        if (v === null || v === undefined) continue;
        const s = await c.string('Enter name list of layer(s):', { spaces: true }); if (!s) continue;
        const ls = names(s).map(find).filter(Boolean); if (!ls.length) { c.msg('No matching layer.'); continue; }
        let patch;
        if (k === 'LType') { const f = LT.findLinetype(c.doc, v); if (!f) { c.msg('Linetype not loaded (use LINETYPE Load).'); continue; } patch = { ltype: f[0] === 'Continuous' ? undefined : f[0] }; }
        else { const w = LT.parseLineweight(v); if (w === null || w === -1 || w === -2) { c.msg('Enter 0 to 2.11 mm or Default.'); continue; } patch = w < 0 ? { lw: undefined, lineweight: undefined } : { lw: w, lineweight: w / 100 }; }
        c.editDoc((d) => { d.layers = d.layers.map((l) => { if (!ls.includes(l)) return l; const n = { ...l, ...patch }; for (const q of Object.keys(n)) if (n[q] === undefined) delete n[q]; return n; }); });
        c.msg(`${ls.length} layer(s) changed.`); continue;
      }
      if (k === 'List') { for (const l of c.doc.layers) c.msg(`${l.name === c.doc.current ? '*' : ' '} ${l.name}  color ${l.color}${l.visible === false ? '  off' : ''}${l.locked ? '  locked' : ''}`); continue; }
      if (k === 'Color') {
        const col = await askInt(c, 'Enter color number (1-255)', 7, 1, 255); if (col === null) continue;
        const s = await c.string('Enter name list of layer(s) for color:', { spaces: true }); if (!s) continue;
        const ls = names(s).map(find).filter(Boolean);
        if (!ls.length) { c.msg('No matching layer.'); continue; }
        c.editDoc((d) => { d.layers = d.layers.map((l) => (ls.includes(l) ? { ...l, color: col } : l)); });
        c.msg(`${ls.length} layer(s) changed.`); continue;
      }
      const s = await c.string(k === 'New' || k === 'Make' ? 'Enter name(s) for new layer(s):' : k === 'Set' ? 'Enter layer name to make current:' : `Enter name list of layer(s) to turn ${k.toLowerCase()}:`, { spaces: true });
      if (!s) continue;
      if (k === 'New' || k === 'Make') {
        const bad = /[<>\/\\":;?*|=,`]/;
        const fresh = (k === 'Make' ? [s.trim()] : names(s)).filter((n) => !bad.test(n));
        let made = 0;
        c.editDoc((d) => {
          for (const n of fresh) if (!d.layers.some((l) => l.name.toLowerCase() === n.toLowerCase())) { d.layers = [...d.layers, { name: n, color: 7, visible: true, locked: false }]; made++; }
          if (k === 'Make' && fresh[0]) d.current = d.layers.find((l) => l.name.toLowerCase() === fresh[0].toLowerCase()).name;
        });
        c.msg(k === 'Make' && fresh[0] ? `Layer "${c.doc.current}" is current.` : `${made} layer(s) created.`); continue;
      }
      if (k === 'Set') {
        const l = find(s); if (!l) { c.msg(`Layer "${s.trim()}" not found.`); continue; }
        if (l.visible === false) c.msg('Note: that layer is turned off.');
        c.editDoc((d) => { d.current = l.name; }); continue;
      }
      let ls = names(s).map(find).filter(Boolean);
      if (!ls.length) { c.msg('No matching layer.'); continue; }
      if (k === 'Off' && (c.getVar ? c.getVar('EXPERT') : 0) === 0 && ls.some((l) => l.name === c.doc.current)) { // EXPERT 0 asks first
        const a = await c.keyword(`Really want layer "${c.doc.current}" (the CURRENT layer) off? [Yes/No] <No>:`, ['Yes', 'No'], 'No');
        if (a !== 'Yes') ls = ls.filter((l) => l.name !== c.doc.current); if (!ls.length) continue;
      }
      const patch = { On: { visible: true }, Off: { visible: false }, Lock: { locked: true }, Unlock: { locked: false } }[k];
      c.editDoc((d) => { d.layers = d.layers.map((l) => (ls.includes(l) ? { ...l, ...patch } : l)); });
      if (k === 'Off' && ls.some((l) => l.name === c.doc.current)) c.msg('Note: the current layer is now off.');
      c.msg(`${ls.length} layer(s) changed.`);
    }
  },

  async PURGE(c) {
    const d = c.doc;
    const blocks = { ...(d.blocks || {}) };
    const usedBlocks = () => {
      const u = new Set(); const walk = (ents) => { for (const e of ents) if (e.type === 'insert') for (const n of [e.block, e.dynBlock]) if (n && !u.has(n)) { u.add(n); if (blocks[n]) walk(blocks[n].ents || []); } };
      walk(d.ents); return u;
    };
    const ub = usedBlocks();
    const dropB = Object.keys(blocks).filter((n) => !ub.has(n));
    for (const n of dropB) delete blocks[n];
    const ul = new Set(d.ents.map((e) => e.layer));
    for (const b of Object.values(blocks)) for (const e of b.ents || []) ul.add(e.layer);
    const dropL = d.layers.filter((l) => l.name !== '0' && l.name !== d.current && !ul.has(l.name)).map((l) => l.name);
    if (!dropB.length && !dropL.length) { c.msg('Nothing to purge.'); return; }
    c.editDoc((doc) => { doc.blocks = blocks; doc.layers = doc.layers.filter((l) => !dropL.includes(l.name)); });
    c.msg(`Purged ${dropB.length} block(s)${dropB.length ? ` (${dropB.join(', ')})` : ''} and ${dropL.length} layer(s)${dropL.length ? ` (${dropL.join(', ')})` : ''}.`);
  },
});

const CORNER_TYPES = ['line', 'arc', 'circle'];
async function askTrim(c) {
  const k = await c.keyword(`Enter Trim mode option [Trim/No trim] <${c.st.trimmode !== 0 ? 'Trim' : 'No trim'}>:`, ['Trim', 'No trim'], c.st.trimmode !== 0 ? 'Trim' : 'No trim');
  if (k) c.st.trimmode = k === 'Trim' ? 1 : 0;
}
async function cornerTwo(c, a, fn, prompt) {
  const b = await c.entity(`${prompt}:`, { types: CORNER_TYPES });
  if (!b || typeof b === 'string') return 'exit';
  if (b.ent.id === a.ent.id) { c.msg('Select two different objects.'); return 'retry'; }
  const res = fn(b);
  if (!res) { c.msg('Those objects do not meet (parallel lines or curves that cannot be joined).'); return 'retry'; }
  if (res.tooBig) { c.msg('The radius is too large for these objects.'); return 'retry'; }
  if (res.e1 !== a.ent) { if (res.e1) c.update({ ...res.e1, id: a.ent.id }); else c.remove([a.ent.id]); }
  if (res.e2 !== b.ent) { if (res.e2) c.update({ ...res.e2, id: b.ent.id }); else c.remove([b.ent.id]); }
  if (res.join) c.add({ ...res.join, layer: a.ent.layer, color: a.ent.color });
  return 'done';
}
async function askInt(c, prompt, def, lo, hi) {
  for (;;) {
    const v = await c.string(`${prompt} <${def}>:`, { default: String(def) });
    if (v === null || v === undefined) return null;
    const n = typeof v === 'number' ? v : Number(String(v).trim() || def);
    if (Number.isInteger(n) && n >= lo && n <= hi) return n;
    c.msg(`Requires a whole number from ${lo} to ${hi}.`);
  }
}

async function arrayCmd(c, kind) {
  const ids = await pickSel(c); if (!ids) return;
  if (!kind) kind = await c.keyword(`Enter array type [Rectangular/Polar] <${c.st.arrayKind || 'Rectangular'}>:`, ['Rectangular', 'Polar'], c.st.arrayKind || 'Rectangular');
  if (!kind) return;
  c.st.arrayKind = kind;
  const ents = ids.map((id) => c.get(id)).filter(Boolean);
  let made = 0;
  if (kind === 'Rectangular') {
    const rows = await askInt(c, 'Enter number of rows', c.st.arRows || 1, 1, 10000); if (rows === null) return;
    const cols = await askInt(c, 'Enter number of columns', c.st.arCols || 1, 1, 10000); if (cols === null) return;
    if (rows * cols * ents.length > 100000) { c.msg('Array too large.'); return; }
    let dy = 0, dx = 0;
    if (rows > 1) { dy = await c.dist(`Specify distance between rows <${fmt(c.st.arDy || 10)}>`, { default: c.st.arDy || 10 }); if (typeof dy !== 'number') return; }
    if (cols > 1) { dx = await c.dist(`Specify distance between columns <${fmt(c.st.arDx || 10)}>`, { default: c.st.arDx || 10 }); if (typeof dx !== 'number') return; }
    Object.assign(c.st, { arRows: rows, arCols: cols, arDy: dy || c.st.arDy, arDx: dx || c.st.arDx });
    for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
      if (!r && !k) continue;
      const M = G.matTranslate(k * dx, r * dy);
      for (const e of ents) { c.add({ ...G.transform(e, M), layer: e.layer, color: e.color }); made++; }
    }
  } else {
    const ce = await c.point('Specify center point of array:'); if (!ce || typeof ce === 'string') return;
    const n = await askInt(c, 'Enter number of items', c.st.arN || 6, 2, 100000); if (n === null) return;
    const fill = await c.angle('Specify the angle to fill (+=ccw, -=cw) <360>', { base: ce, default: 2 * Math.PI });
    if (typeof fill !== 'number' || Math.abs(fill) < 1e-12) return;
    const rot = await c.keyword('Rotate arrayed objects? [Yes/No] <Yes>:', ['Yes', 'No'], 'Yes');
    if (!rot) return;
    c.st.arN = n;
    const full = Math.abs(Math.abs(fill) - 2 * Math.PI) < 1e-9 || Math.abs(fill) > 2 * Math.PI;
    const step = full ? (Math.sign(fill) * 2 * Math.PI) / n : fill / (n - 1);
    let ref = null;
    for (const e of ents) { try { const b = G.bbox(e, c.doc); ref = ref ? [Math.min(ref[0], b[0]), Math.min(ref[1], b[1]), Math.max(ref[2], b[2]), Math.max(ref[3], b[3])] : b.slice(); } catch { /* */ } }
    const rc = ref ? [(ref[0] + ref[2]) / 2, (ref[1] + ref[3]) / 2] : ce;
    for (let i = 1; i < n; i++) {
      const a = step * i;
      let M = G.matRotate(a, ce[0], ce[1]);
      if (rot === 'No') { const R = M; const q = [R[0] * rc[0] + R[2] * rc[1] + R[4], R[1] * rc[0] + R[3] * rc[1] + R[5]]; M = G.matTranslate(q[0] - rc[0], q[1] - rc[1]); }
      for (const e of ents) { c.add({ ...G.transform(e, M), layer: e.layer, color: e.color }); made++; }
    }
  }
  c.msg(`${made} object(s) created.`); c.clearSel();
}

const TNAME = { hatch: 'HATCH', line: 'LINE', circle: 'CIRCLE', arc: 'ARC', polyline: 'POLYLINE', text: 'TEXT', dim: 'DIMENSION', insert: 'BLOCK REFERENCE', mline: 'MLINE', solid: 'SOLID', region: 'REGION', wipeout: 'WIPEOUT', image: 'IMAGE' };
function describe(e, doc) {
  const f = (n) => R17.flen(n, doc), pt = (x, y) => `X=${f(x).padStart(10)}  Y=${f(y).padStart(10)}  Z=${f(0).padStart(10)}`, fa = (a) => R17.fang(normAng(a), doc);
  const out = [`${TNAME[e.type] || e.type.toUpperCase()}   Layer: "${e.layer}"   Color: ${e.color === 256 || e.color == null ? 'ByLayer' : e.color}`];
  switch (e.type) {
    case 'line': out.push(`  from ${pt(e.x1, e.y1)}  to ${pt(e.x2, e.y2)}`, `  Length = ${f(Math.hypot(e.x2 - e.x1, e.y2 - e.y1))},  Angle = ${fa(Math.atan2(e.y2 - e.y1, e.x2 - e.x1))},  Delta X = ${f(e.x2 - e.x1)},  Delta Y = ${f(e.y2 - e.y1)}`); break;
    case 'circle': out.push(`  center ${pt(e.cx, e.cy)}  radius ${f(e.r)}`, `  Circumference = ${f(2 * Math.PI * e.r)},  Area = ${f(Math.PI * e.r * e.r)}`); break;
    case 'arc': { const sw = normAng(e.a2 - e.a1) || 2 * Math.PI; out.push(`  center ${pt(e.cx, e.cy)}  radius ${f(e.r)}`, `  start ${fa(e.a1)}  end ${fa(e.a2)}  length ${f(e.r * sw)}`); break; }
    case 'polyline': {
      const P = e.pts || []; let Ls = 0, A = 0;
      for (let i = 0; i < P.length - (e.closed ? 0 : 1); i++) { const a = P[i], b = P[(i + 1) % P.length]; Ls += Math.hypot(b[0] - a[0], b[1] - a[1]); A += a[0] * b[1] - b[0] * a[1]; }
      out.push(`  ${e.closed ? 'Closed' : 'Open'}, ${P.length} vertices,  Length = ${f(Ls)}${e.closed ? `,  Area = ${f(Math.abs(A) / 2)}` : ''}`);
      for (const p of P.slice(0, 50)) out.push(`  at ${pt(p[0], p[1])}`);
      if (P.length > 50) out.push(`  … ${P.length - 50} more vertices`);
      break;
    }
    case 'text': out.push(`  "${e.text}"  at ${pt(e.x, e.y)}  height ${f(e.h)}  rotation ${fa(e.rot || 0)}  ${e.align || 'left'}`); break;
    case 'dim': { let m = NaN; try { m = G.measure(e); } catch { /* */ } out.push(`  ${e.kind}  measurement ${f(m)}${e.text !== undefined ? `  text "${e.text}"` : ''}`); break; }
    case 'insert': out.push(`  block "${e.block}"  at ${pt(e.x, e.y)}  scale ${f(e.sx ?? 1)}  rotation ${fa(e.rot || 0)}`); break;
    case 'mline': out.push(`  ${e.closed ? 'Closed' : 'Open'}, ${(e.pts || []).length} vertices,  Scale = ${f(e.scale ?? 1)},  Justification = ${e.just || 'top'},  Style = ${e.style || 'STANDARD'}`); break;
    case 'region': case 'wipeout': { const sh = R9.shapeOf(e); if (sh) out.push(`  Area = ${f(sh.area)},  Perimeter = ${f(sh.perimeter)}${e.type === 'region' ? `,  ${(e.loops || []).length} loop(s)` : ''}`); break; }
    case 'image': out.push(`  "${e.name || 'image'}"  at ${pt(e.x, e.y)}  width ${f(Math.hypot(...e.u))}  height ${f(Math.hypot(...e.v))}  rotation ${fa(Math.atan2(e.u[1], e.u[0]))}  ${e.pw}×${e.ph} pixels${e.clip && e.clipOn !== false ? '  clipped' : ''}`); break;
    case 'hatch': { let a = NaN; try { a = HT.hatchArea(e.loops); } catch { /* */ } out.push(`  pattern ${e.pattern || 'SOLID'}  scale ${f(e.scale ?? 1)}  angle ${fa(e.angle || 0)}  loops ${(e.loops || []).length}  Area = ${f(a)}`); break; }
  }
  out.push(`  Linetype: ${e.ltype || 'ByLayer'}${e.ltscale != null && e.ltscale !== 1 ? `  (scale ${f(e.ltscale)})` : ''}   Lineweight: ${LT.lwLabel(e.lw ?? -1)}`);
  return out;
}

async function linDim(c, kind) {
  const p1 = await c.point('Specify first extension line origin:'); if (!p1 || typeof p1 === 'string') return;
  const p2 = await c.point('Specify second extension line origin', { base: p1 }); if (!p2 || typeof p2 === 'string') return;
  let text;
  for (;;) {
    const mk = (q) => ({ type: 'dim', kind, p1, p2, p3: q, ...(text !== undefined ? { text } : {}) });
    const p3 = await c.point('Specify dimension line location', { keywords: ['Text'], rubber: false, preview: (q) => [mk(q)] });
    if (!p3) return;
    if (p3 === 'Text') { const t = await c.string('Enter dimension text (<> = measured):', { spaces: true, default: '<>' }); text = t === '<>' || t === '' ? undefined : t; continue; }
    c.add(mk(p3)); return;
  }
}

async function radDim(c, kind) {
  const pick = await c.entity(`Select arc or circle:`, { types: ['circle', 'arc'] });
  if (!pick || typeof pick === 'string') return;
  const e = pick.ent;
  const mk = (q) => {
    let v = sub(q, [e.cx, e.cy]); let l = len(v);
    if (l < 1e-9) { v = [1, 0]; l = 1; }
    return { type: 'dim', kind, p1: [e.cx, e.cy], p2: [e.cx + (v[0] / l) * e.r, e.cy + (v[1] / l) * e.r], p3: q };
  };
  const p3 = await c.point('Specify dimension line location', { rubber: false, preview: (q) => [mk(q)] });
  if (!p3 || typeof p3 === 'string') return;
  c.add(mk(p3));
}

async function trimExtend(c, mode) {
  const word = mode === 'trim' ? 'cutting' : 'boundary';
  const sel = await c.select(`Select ${word} edges <all objects>:`);
  let useAll = !sel || !sel.length;
  let edgeIds = useAll ? [] : [...sel];
  c.clearSel();
  c.msg(useAll ? `Using all objects as ${word} edges.` : `${edgeIds.length} ${word} edge(s).`);
  const hist = [];
  for (;;) {
    const pick = await c.entity(`Select object to ${mode} or <exit>`, { types: mode === 'trim' ? CURVES : ['line', 'arc', 'polyline'], keywords: hist.length ? ['Undo'] : [] });
    if (!pick) return;
    if (pick === 'Undo') { const h = hist.pop(); c.setEnts(h.ents); edgeIds = h.edges; continue; }
    const ent = pick.ent;
    let near; // trimming only cuts where an edge crosses the object, so only edges near it matter
    if (useAll && mode === 'trim' && c.bbox) { const b = c.bbox(ent); if (b) { const m = Math.max(b[2] - b[0], b[3] - b[1]) * 0.01 + 1e-6; near = c.visibleEnts([b[0] - m, b[1] - m, b[2] + m, b[3] + m]); } }
    const edges = (useAll ? near || c.visibleEnts() : edgeIds.map((id) => c.get(id)).filter(Boolean)).filter((e) => e.id !== ent.id);
    const before = { ents: c.doc.ents.slice(), edges: edgeIds.slice() };
    try {
      if (mode === 'trim') {
        const res = G.trim(ent, edges, pick.pt, c.doc);
        if (!res || (res.length === 1 && sameGeom(res[0], ent))) { c.msg('No cut point found.'); continue; }
        const added = c.replace(ent.id, res);
        if (!useAll && edgeIds.includes(ent.id)) edgeIds = edgeIds.filter((i) => i !== ent.id).concat(added.map((a) => a.id));
      } else {
        const res = G.extend(ent, edges, pick.pt, c.doc);
        if (!res || sameGeom(res, ent)) { c.msg('Object does not intersect a boundary edge when extended.'); continue; }
        c.update({ ...res, id: ent.id, layer: ent.layer, color: ent.color });
      }
      hist.push(before);
    } catch (er) { console.warn(er); c.msg(`Could not ${mode} that object.`); }
  }
}

function sameGeom(a, b) {
  const strip = (e) => JSON.stringify({ ...e, id: 0 });
  return strip(a) === strip(b);
}

// ------------------------------------------------------------------ hatching, linetypes, lineweights
import * as HT from './hatch.js';
import * as R9 from './r9geom.js';
import * as LT from './linetype.js';
import * as AS from './assoc.js';

const HATCH_STYLES = { Normal: 'normal', Outer: 'outer', Ignore: 'ignore' };
const styleWord = (s) => (s === 'outer' ? 'Outer' : s === 'ignore' ? 'Ignore' : 'Normal');

function hatchBoundaryEnts(c) {
  const out = [], islands = [];
  // big drawings: like other CAD programs, look for the boundary among the objects in view
  const big = c.doc.ents.length > 5000 && c.viewRect;
  for (const e of big ? c.visibleEnts(c.viewRect()) : c.visibleEnts()) {
    if (e.type === 'insert') { try { for (const k of G.expandInsert(e, c.doc)) if (CURVES.includes(k.type)) out.push(k); } catch { /* skip */ } }
    else if (CURVES.includes(e.type)) out.push(e);
    else if (e.type === 'text') { // text keeps a clear box around it, like an island
      try { const b = G.bbox(e, c.doc), m = (e.h || 2.5) * 0.25; islands.push([[b[0] - m, b[1] - m], [b[2] + m, b[1] - m], [b[2] + m, b[3] + m], [b[0] - m, b[3] + m]]); } catch { /* skip */ }
    }
  }
  return { ents: out, islands };
}

async function askGradient(c, cur) {
  const g = { ...cur };
  const n = await c.keyword(`Gradient type [LINEAR/CYLINDER/INVCYLINDER/SPHERICAL/INVSPHERICAL] <${g.name || 'LINEAR'}>:`, HT.GRADIENTS, g.name || 'LINEAR');
  if (!n) return null; g.name = n;
  for (const [k, label] of [['c1', 'first'], ['c2', 'second']]) {
    const v = await c.string(`Color number for the ${label} color (1-255) <${g[k]}>:`, { default: String(g[k]) });
    if (v === null || v === undefined) return null;
    const x = parseInt(v, 10); if (x >= 1 && x <= 255) g[k] = x; else c.msg('Color numbers run from 1 to 255; kept the old one.');
  }
  const a = await c.angle(`Gradient angle <${fmt(deg(g.angle || 0))}>`, { default: g.angle || 0 });
  if (typeof a === 'number') g.angle = normAng(a);
  return g;
}
/** A point inside the filled part of a set of loops (for boundary sets picked as objects). */
function interiorPoint(loops) {
  const b = HT.loopsBBox(loops);
  if (!isFinite(b[0])) return null;
  const c0 = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  if (HT.pointInLoops(loops, c0)) return c0;
  for (let n = 4; n <= 64; n *= 2) for (let i = 1; i < n; i++) for (let j = 1; j < n; j++) {
    const q = [b[0] + ((b[2] - b[0]) * i) / n, b[1] + ((b[3] - b[1]) * j) / n];
    if (HT.pointInLoops(loops, q)) return q;
  }
  return null;
}

async function askPattern(c, cur) {
  for (;;) {
    const v = await c.string(`Enter a pattern name or [?/SOLID] <${cur}>:`, { default: cur });
    if (v === null || v === undefined) return null;
    const s = String(v).trim();
    if (s === '?') { for (const n of HT.patternNames(c.doc)) { const p = HT.findPattern(n, c.doc); c.msg(`  ${n.padEnd(8)} ${p ? p.desc : ''}`); } continue; }
    const p = HT.findPattern(s || cur, c.doc);
    if (!p) { c.msg(`Pattern "${s}" is not in the library. Type ? to list the patterns.`); continue; }
    return p.name;
  }
}

async function askHatchScale(c, cur) {
  const v = await c.dist(`Specify a scale for the pattern <${fmt(cur)}>`, { default: cur });
  if (typeof v !== 'number') return null;
  if (!(v > 0)) { c.msg('The scale must be greater than zero.'); return null; }
  return v;
}

async function askHatchAngle(c, cur) {
  const v = await c.angle(`Specify an angle for the pattern <${fmt(deg(cur))}>`, { default: cur });
  return typeof v === 'number' ? normAng(v) : null;
}

/** Load a linetype from the library into the drawing if it is not there yet. Returns its loaded name or null. */
function ensureLinetype(c, name) {
  const have = LT.findLinetype(c.doc, name);
  if (have) {
    if (!c.doc.linetypes && have[0] !== 'Continuous') c.editDoc((d) => { d.linetypes = LT.defaultLinetypes(); });
    return have[0];
  }
  const lib = Object.keys(LT.LINETYPE_LIBRARY).find((n) => n.toLowerCase() === String(name).toLowerCase().replace(/^acad_/, ''));
  if (!lib) return null;
  c.editDoc((d) => { d.linetypes = { ...(d.linetypes || LT.defaultLinetypes()), [lib]: { ...LT.LINETYPE_LIBRARY[lib], pattern: LT.LINETYPE_LIBRARY[lib].pattern.slice() } }; });
  c.msg(`Linetype ${lib} loaded.`);
  return lib;
}

/** Parse a linetype answer: ByLayer → null (meaning remove), ByBlock, or a loaded/loadable name. undefined = invalid. */
function linetypeAnswer(c, s) {
  const t = String(s || '').trim();
  if (!t || /^bylayer$/i.test(t)) return null;
  if (/^byblock$/i.test(t)) return 'ByBlock';
  return ensureLinetype(c, t) || undefined;
}

function listLinetypes(c) {
  const cur = c.doc.celtype || 'ByLayer';
  for (const [n, d] of Object.entries(LT.linetypeTable(c.doc))) c.msg(`${n === cur ? '*' : ' '} ${n.padEnd(12)} ${d.desc || ''}`);
}

function linetypeInUse(doc, name) {
  const lc = name.toLowerCase(), hit = (o) => o && String(o.ltype || '').toLowerCase() === lc;
  if (doc.layers.some(hit) || doc.ents.some(hit) || String(doc.celtype || '').toLowerCase() === lc) return true;
  return Object.values(doc.blocks || {}).some((b) => (b.ents || []).some(hit));
}

Object.assign(CMDS, {
  async HATCH(c) {
    const st = c.st;
    let pattern = st.hpName || 'ANSI31', scale = st.hpScale || 1, angle = st.hpAng || 0, style = st.hpStyle || 'normal';
    let assoc = st.hpAssoc !== false, grad = st.hpGrad || { name: 'LINEAR', c1: 5, c2: 7, angle: 0 };
    if (c.preset && c.preset.gradient) pattern = 'GRADIENT';
    // live settings shared with the Hatch Creation ribbon tab (it sets dirty and answers the prompt with Refresh)
    const live = (st.hpLive = { pattern, scale, angle, style, assoc, color: st.hpColor ?? null, transp: st.hpTransp || 0, origin: null, dirty: false, picks: 0 });
    const gapTol = st.hpGapTol > 0 ? st.hpGapTol : 0;
    let index = null;
    const getIndex = () => {
      if (!index) { const b = hatchBoundaryEnts(c); index = HT.buildRegions(b.ents, { islands: b.islands, gapTol }); }
      return index;
    };
    const picks = []; // each: loops[]
    const seeds = [];
    const dash = /^-/.test(c.invoked || ''); // -HATCH: the full option list for scripts; HATCH: the short prompt (the ribbon tab holds the settings)
    let hLayer = null, anno = false;
    const orgOf = (loops) => { // Origin slide-out: a corner or the center of the boundary extents
      const m = live.originMode; if (!m || !loops.length) return null;
      let b = [Infinity, Infinity, -Infinity, -Infinity]; for (const L of loops) for (const q of L) b = [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[0]), Math.max(b[3], q[1])];
      return m === 'BL' ? [b[0], b[1]] : m === 'BR' ? [b[2], b[1]] : m === 'TL' ? [b[0], b[3]] : m === 'TR' ? [b[2], b[3]] : [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
    };
    const mk = (loops) => ({ type: 'hatch', loops, pattern, scale: live.paperRel && HATCH_UI.vpScale && HATCH_UI.vpScale() > 0 ? scale / HATCH_UI.vpScale() : scale, angle, ...((live.layer || hLayer) ? { layer: live.layer || hLayer } : {}), ...(anno ? { annotative: true } : {}), ...(style !== 'normal' ? { style } : {}), ...(pattern === 'GRADIENT' ? { grad: { ...grad } } : {}),
      ...(live.color != null ? { color: live.color } : {}), ...(live.transp > 0 ? { transp: live.transp } : {}), ...(live.bg ? { bg: live.bg } : {}), ...(orgOf(loops) ? { origin: orgOf(loops) } : live.origin ? { origin: live.origin.slice() } : {}) });
    let memoKey = '', memoEnt = null, memoAll = null, memoAllKey = '';
    const taken = (q) => picks.some((L) => HT.pointInLoops(L, q));
    const preview = (q) => {
      const out = [];
      const allKey = `${picks.length}|${pattern}|${scale}|${angle}|${style}|${live.color}|${live.transp}|${live.origin}|${live.originMode}|${live.layer}`;
      if (picks.length) { if (allKey !== memoAllKey) { memoAll = mk(picks.flat()); memoAllKey = allKey; } out.push(memoAll); }
      if (taken(q)) return out;
      const L = getIndex().pick(q, style);
      if (!L) return out;
      const key = `${allKey}|${L.length}|${L[0].length}|${L[0][0][0]},${L[0][0][1]}|${HT.loopArea(L[0])}`;
      if (key !== memoKey) { memoKey = key; memoEnt = mk(L); }
      out.push(memoEnt);
      return out;
    };
    let shown = '';
    for (;;) {
      if (live.dirty) { ({ pattern, scale, angle, style, assoc } = live); live.dirty = false; memoKey = ''; memoAllKey = ''; }
      else Object.assign(live, { pattern, scale, angle, style, assoc });
      live.picks = picks.length;
      const info = pattern === 'GRADIENT'
        ? `Gradient: ${grad.name}   Colors: ${grad.c1}, ${grad.c2}   Angle: ${fmt(deg(grad.angle || 0))}°   Associative: ${assoc ? 'Yes' : 'No'}`
        : `Pattern: ${pattern}   Scale: ${fmt(scale)}   Angle: ${fmt(deg(angle))}°   Islands: ${styleWord(style)}   Associative: ${assoc ? 'Yes' : 'No'}${gapTol ? `   Gap tolerance: ${fmt(gapTol)}` : ''}`;
      if (dash && info !== shown) { c.msg(info); shown = info; }
      const kw = dash ? ['Properties', 'Select objects', 'draW boundary', 'remove Boundaries', 'Advanced', 'DRaw order', 'Origin', 'ANnotative', 'hatch COlor', 'LAyer', 'Transparency']
        : ['Select objects', 'Undo', 'seTtings'];
      const hid = dash ? ['Refresh', 'Undo'] : ['Refresh', 'Pattern', 'sCale', 'Angle', 'ASsociative', 'Gradient', 'Select'];
      let p = await c.point(`${dash ? 'Specify' : 'Pick'} internal point or`, { keywords: kw, rubber: false, preview, hiddenKw: hid });
      if (p === null || p === undefined) break;
      if (p === 'Refresh') continue;
      if (p === 'Select objects') p = 'Select';
      if (p === 'seTtings' && HATCH_UI.dialog && !(c.getVar && c.getVar('CMDDIA') === 0)) { // the Hatch and Gradient dialog
        const r = await HATCH_UI.dialog({ pattern, scale, angle, style, assoc, origin: live.origin || null, anno, grad });
        if (r) { ({ pattern, scale, angle, style, assoc, anno } = { pattern, scale, angle, style, assoc, anno, ...r }); if (r.grad) grad = r.grad; if ('origin' in r) live.origin = r.origin; if (r.pickOrigin) { const q = await c.point('Specify origin point:'); if (Array.isArray(q)) live.origin = q.slice(); } memoKey = ''; memoAllKey = ''; }
        continue;
      }
      if (p === 'seTtings') {
        const k = await c.keyword(`Hatch settings [Pattern/sCale/Angle/Island detection/ASsociative/Gradient] <exit>:`, ['Pattern', 'sCale', 'Angle', 'Island detection', 'ASsociative', 'Gradient'], null);
        if (!k) continue;
        p = k === 'Island detection' ? 'sTyle' : k;
      }
      if (p === 'Properties') {
        const v = await askPattern(c, pattern); if (v) pattern = v;
        if (v === 'GRADIENT') { grad = await askGradient(c, grad) || grad; continue; }
        if (pattern !== 'SOLID') { const sc = await askHatchScale(c, scale); if (sc) scale = sc; const an = await askHatchAngle(c, angle); if (an !== null) angle = an; }
        continue;
      }
      if (p === 'draW boundary') { // a boundary drawn point by point
        const pts = [];
        for (;;) { const q = await c.point(pts.length ? 'Specify next point or' : 'Specify start point:', { keywords: pts.length >= 3 ? ['Close'] : [], base: pts.length ? pts[pts.length - 1] : undefined }); if (!Array.isArray(q)) break; pts.push(q); }
        if (pts.length >= 3) { picks.push([pts]); seeds.push(null); c.msg('Boundary added.'); } else c.msg('A boundary needs at least three points.');
        continue;
      }
      if (p === 'remove Boundaries') { if (picks.length) { picks.pop(); seeds.pop(); c.msg('Boundary removed.'); } else c.msg('No boundaries to remove.'); continue; }
      if (p === 'Advanced') {
        const k = await c.keyword(`Enter an option [Island detection/Associativity/Gap tolerance] <exit>:`, ['Island detection', 'Associativity', 'Gap tolerance'], null);
        if (k === 'Island detection') p = 'sTyle'; else if (k === 'Associativity') p = 'ASsociative';
        else { if (k === 'Gap tolerance') c.msg('Set the gap tolerance with HPGAPTOL.'); continue; }
      }
      if (p === 'DRaw order') {
        const opts = ['do Not assign', 'send to Back', 'bring to Front', 'send beHind boundary', 'bring in front of bounDary'];
        const cur = opts[c.getVar('HPDRAWORDER') ?? 3] || opts[3];
        const k = await c.keyword(`Enter draw order [${opts.join('/')}] <${cur}>:`, opts, cur);
        if (k && c.setVar) { try { c.setVar('HPDRAWORDER', opts.indexOf(k)); } catch { /* */ } }
        continue;
      }
      if (p === 'Origin') {
        const k = await c.keyword('[Use current origin/Set new origin/Default to boundary extents] <Use current origin>:', ['Use current origin', 'Set new origin', 'Default to boundary extents'], 'Use current origin');
        if (k === 'Set new origin') { const q = await c.point('Specify origin point:'); if (Array.isArray(q)) live.origin = q.slice(); }
        else if (k === 'Use current origin') live.origin = null;
        continue;
      }
      if (p === 'ANnotative') { const k = await c.keyword(`Annotative hatch [Yes/No] <${anno ? 'Yes' : 'No'}>:`, ['Yes', 'No'], anno ? 'Yes' : 'No'); if (k) anno = k === 'Yes'; continue; }
      if (p === 'hatch COlor') {
        const v = await c.string(`Enter a color or [ByLayer/ByBlock] <${live.color == null ? 'use current' : live.color}>:`, { default: '' });
        if (v && String(v).trim()) { const t = String(v).trim(), n = /^bylayer$/i.test(t) ? 256 : /^byblock$/i.test(t) ? 0 : /^use/i.test(t) ? null : parseInt(t, 10); if (n === null || (n >= 0 && n <= 256)) live.color = n; else c.msg('Requires a color number 0-256, ByLayer or ByBlock.'); }
        continue;
      }
      if (p === 'LAyer') {
        const v = await c.string(`Enter a layer name or [use Current] <${hLayer || 'use current'}>:`, { default: '', spaces: true });
        if (v && String(v).trim()) { const t = String(v).trim(); if (/^(c|use current|current)$/i.test(t)) hLayer = null; else { const Ly = c.doc.layers.find((l) => l.name.toLowerCase() === t.toLowerCase()); if (Ly) hLayer = Ly.name; else c.msg(`Layer "${t}" not found.`); } }
        continue;
      }
      if (p === 'Transparency') {
        const v = await c.string(`Enter a transparency value (0-90) or [use Current] <${live.transp || 'use current'}>:`, { default: '' });
        if (v && String(v).trim()) { const n = /^(c|use)/i.test(String(v).trim()) ? 0 : parseInt(v, 10); if (n >= 0 && n <= 90) live.transp = n; else c.msg('Requires a value from 0 to 90.'); }
        continue;
      }
      if (p === 'Pattern') { const v = await askPattern(c, pattern); if (v) pattern = v; if (v === 'GRADIENT') grad = await askGradient(c, grad) || grad; continue; }
      if (p === 'Gradient') { const v = await askGradient(c, grad); if (v) { grad = v; pattern = 'GRADIENT'; } continue; }
      if (p === 'ASsociative') { const k = await c.keyword(`Keep the hatch associative with its boundary? [Yes/No] <${assoc ? 'Yes' : 'No'}>:`, ['Yes', 'No'], assoc ? 'Yes' : 'No'); if (k) assoc = k === 'Yes'; continue; }
      if (p === 'sCale') { const v = await askHatchScale(c, scale); if (v) scale = v; continue; }
      if (p === 'Angle') { const v = await askHatchAngle(c, angle); if (v !== null) angle = v; continue; }
      if (p === 'sTyle') {
        const k = await c.keyword(`Island detection [Normal/Outer/Ignore] <${styleWord(style)}>:`, ['Normal', 'Outer', 'Ignore'], styleWord(style));
        if (k) style = HATCH_STYLES[k];
        continue;
      }
      if (p === 'Undo') { if (!picks.length) { c.msg('Nothing to undo.'); continue; } picks.pop(); seeds.pop(); c.msg('Last boundary removed.'); continue; }
      if (p === 'Select') {
        const ids = await c.select('Select objects:');
        if (!ids || !ids.length) continue;
        const ents = [];
        for (const id of ids) {
          const e = c.get(id); if (!e) continue;
          if (e.type === 'insert') { try { ents.push(...G.expandInsert(e, c.doc)); } catch { /* skip */ } } else ents.push(e);
        }
        c.clearSel();
        const loops = HT.loopsFromObjects(ents);
        if (!loops.length) { c.msg('No closed boundary in the selection.'); continue; }
        picks.push(loops); seeds.push(interiorPoint(loops));
        continue;
      }
      if (typeof p === 'string') continue;
      if (taken(p)) { c.msg('That area is already part of this hatch.'); continue; }
      for (const t of ['Selecting everything...', 'Selecting everything visible...', 'Analyzing the selected data...', 'Analyzing internal islands...']) c.msg(t); // the boundary search, as it is reported
      const L = getIndex().pick(p, style);
      if (!L) { c.msg('No closed boundary found around that point. Close any gaps, or use Select objects.'); continue; }
      picks.push(L); seeds.push(p.slice());
    }
    Object.assign(st, { hpName: pattern, hpScale: scale, hpAng: angle, hpStyle: style, hpAssoc: assoc, hpGrad: grad, hpColor: live.color, hpTransp: live.transp });
    delete st.hpLive;
    if (!picks.length) return;
    let made = { ...mk(picks.flat()), assoc: false };
    if (assoc && seeds.every(Boolean)) {
      made = AS.makeAssociative(made, seeds, picks, c.visibleEnts(), c.doc);
      if (made.assoc && gapTol) made.gaptol = gapTol;
    }
    const ent = c.add(made);
    { // HPDRAWORDER: 1 to the back, 3 behind its boundary (the default), 2 / 4 front
      const ord = c.getVar('HPDRAWORDER') ?? 3, bnd = new Set(Array.isArray(ent.bnd) ? ent.bnd : []);
      if (ent && ent.id && c.editDoc && (ord === 1 || (ord === 3 && bnd.size))) c.editDoc((d) => {
        const i = d.ents.findIndex((e) => e.id === ent.id); if (i < 0) return; const [h] = d.ents.splice(i, 1);
        const at = ord === 1 ? 0 : Math.max(0, d.ents.findIndex((e) => bnd.has(e.id)));
        d.ents.splice(at, 0, h);
      });
    }
    if (live.retain === 'polyline' || live.retain === 'region') for (const L of ent.loops || []) if (L.length > 2) c.add(live.retain === 'region' ? { type: 'region', loops: [L.map((q) => [q[0], q[1]])] } : { type: 'polyline', pts: L.map((q) => [q[0], q[1]]), closed: true }); // Retain Boundaries
    if (live.storeOrigin && ent.origin) c.setVar && (() => { try { c.setVar('HPORIGIN', ent.origin.slice()); } catch { /* */ } })();
    const g = HT.hatchSegments(ent, c.doc);
    if (g.dense) c.msg('The pattern is very dense at this scale; consider a larger scale.');
  },

  async HATCHEDIT(c) {
    const pk = await c.entity('Select hatch object:', { types: ['hatch'] });
    if (!pk || typeof pk === 'string') return;
    let id = pk.ent.id;
    for (;;) {
      const e = c.get(id); if (!e) return;
      c.msg(`Pattern: ${e.pattern || 'SOLID'}   Scale: ${fmt(e.scale || 1)}   Angle: ${fmt(deg(e.angle || 0))}°   Islands: ${styleWord(e.style)}`);
      const k = await c.keyword(`Enter hatch option [Pattern/sCale/Angle/sTyle/Origin${AS.isAssoc(e) ? '/Disassociate' : ''}] <exit>:`, ['Pattern', 'sCale', 'Angle', 'sTyle', 'Origin', ...(AS.isAssoc(e) ? ['Disassociate'] : [])], null);
      if (!k) return;
      if (k === 'Disassociate') { c.update(AS.dropAssoc(e)); c.msg('The hatch no longer follows its boundary.'); continue; }
      const patch = {};
      if (k === 'Pattern') {
        const v = await askPattern(c, e.pattern || 'SOLID'); if (!v) continue; patch.pattern = v; if (e.patdef && v !== e.pattern) patch.patdef = undefined;
        if (v === 'GRADIENT') { const g = await askGradient(c, e.grad || { name: 'LINEAR', c1: 5, c2: 7, angle: 0 }); if (!g) continue; patch.grad = g; } else patch.grad = undefined;
      }
      if (k === 'sCale') { const v = await askHatchScale(c, e.scale || 1); if (!v) continue; patch.scale = v; }
      if (k === 'Angle') { const v = await askHatchAngle(c, e.angle || 0); if (v === null) continue; patch.angle = v; }
      if (k === 'Origin') { const v = await c.point('Specify new pattern origin:'); if (!Array.isArray(v)) continue; patch.origin = v; }
      if (k === 'sTyle') {
        const v = await c.keyword(`Island detection [Normal/Outer/Ignore] <${styleWord(e.style)}>:`, ['Normal', 'Outer', 'Ignore'], styleWord(e.style));
        if (!v) continue;
        c.msg('Island style applies to new boundaries; this hatch keeps its loops.');
        patch.style = HATCH_STYLES[v];
      }
      const n = { ...e, ...patch };
      for (const key of Object.keys(n)) if (n[key] === undefined) delete n[key];
      if (n.style === 'normal') delete n.style;
      c.update(n);
    }
  },

  async LINETYPE(c) {
    for (;;) {
      c.msg(`Current linetype: ${c.doc.celtype || 'ByLayer'}`);
      const k = await c.keyword('Enter an option [?/Load/Set/Delete] <exit>:', ['?', 'Load', 'Set', 'Delete'], null);
      if (!k) return;
      if (k === '?') { listLinetypes(c); continue; }
      if (k === 'Load') {
        const s = await c.string('Enter linetype(s) to load (comma list, * for all) or [?/File]:', { spaces: true });
        if (!s) continue;
        if (/^(file|~)$/i.test(s.trim())) { // a .lin file of the user's own
          const f = LT.IO.pickFile ? await LT.IO.pickFile('.lin,text/plain') : null; if (!f) continue;
          const got = LT.IO.parseLin(f.text), ns = Object.keys(got);
          if (!ns.length) { c.msg(`No linetypes found in ${f.name}.`); continue; }
          c.editDoc((d) => { d.linetypes = { ...(d.linetypes || LT.defaultLinetypes()), ...got }; });
          c.msg(`${ns.length} linetype(s) loaded from ${f.name}: ${ns.slice(0, 8).join(', ')}${ns.length > 8 ? ' …' : ''}.`); continue;
        }
        if (s.trim() === '?') { for (const [n, d] of Object.entries(LT.LINETYPE_LIBRARY)) c.msg(`  ${n.padEnd(12)} ${d.desc}`); continue; }
        const wanted = s.split(',').map((x) => x.trim()).filter(Boolean);
        const re = (w) => new RegExp('^' + w.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i');
        const names = Object.keys(LT.LINETYPE_LIBRARY).filter((n) => n !== 'Continuous' && wanted.some((w) => re(w).test(n)));
        if (!names.length) { c.msg('No matching linetype in the library. Type ? to list them.'); continue; }
        let fresh = 0;
        c.editDoc((d) => {
          const t = { ...(d.linetypes || LT.defaultLinetypes()) };
          for (const n of names) { if (!LT.findLinetype({ linetypes: t }, n)) fresh++; t[n] = { ...LT.LINETYPE_LIBRARY[n], pattern: LT.LINETYPE_LIBRARY[n].pattern.slice() }; }
          d.linetypes = t;
        });
        c.msg(`${names.length} linetype(s) loaded${names.length - fresh ? ` (${names.length - fresh} reloaded)` : ''}.`);
        continue;
      }
      if (k === 'Set') {
        const s = await c.string(`Specify linetype name or [?] <${c.doc.celtype || 'ByLayer'}>:`, { default: c.doc.celtype || 'ByLayer' });
        if (s === null || s === undefined) continue;
        if (String(s).trim() === '?') { listLinetypes(c); continue; }
        const v = linetypeAnswer(c, s);
        if (v === undefined) { c.msg(`Linetype "${String(s).trim()}" not found. Use Load first, or ? to list.`); continue; }
        c.editDoc((d) => { if (v === null) delete d.celtype; else d.celtype = v; });
        c.msg(`New objects use linetype ${v || 'ByLayer'}.`);
        continue;
      }
      if (k === 'Delete') {
        const s = await c.string('Enter linetype to delete:', {});
        if (!s) continue;
        const f = LT.findLinetype(c.doc, s);
        if (!f || f[0] === 'Continuous') { c.msg(f ? 'Continuous cannot be deleted.' : 'Linetype not found.'); continue; }
        if (linetypeInUse(c.doc, f[0])) { c.msg(`${f[0]} is in use and cannot be deleted.`); continue; }
        c.editDoc((d) => { const t = { ...(d.linetypes || LT.defaultLinetypes()) }; delete t[f[0]]; d.linetypes = t; });
        c.msg(`Linetype ${f[0]} deleted.`);
      }
    }
  },

  async LTSCALE(c) {
    const cur = c.doc.ltscale > 0 ? c.doc.ltscale : 1;
    const v = await c.dist(`Enter new linetype scale factor <${fmt(cur)}>`, { default: cur });
    if (typeof v !== 'number') return;
    if (!(v > 0)) { c.msg('The scale must be greater than zero.'); return; }
    if (v !== cur) c.editDoc((d) => { d.ltscale = v; });
    c.msg('Regenerating model.');
  },

  async CELTSCALE(c) {
    const cur = c.doc.celtscale > 0 ? c.doc.celtscale : 1;
    const v = await c.dist(`Enter linetype scale for new objects <${fmt(cur)}>`, { default: cur });
    if (typeof v !== 'number') return;
    if (!(v > 0)) { c.msg('The scale must be greater than zero.'); return; }
    if (v !== cur) c.editDoc((d) => { if (v === 1) delete d.celtscale; else d.celtscale = v; });
  },

  async LWEIGHT(c) {
    for (;;) {
      const cur = c.doc.celweight == null ? LT.LW_BYLAYER : c.doc.celweight;
      const s = await c.string(`Current lineweight: ${LT.lwLabel(cur)}. Enter lineweight for new objects (mm), ByLayer, ByBlock, Default or [?] <${LT.lwLabel(cur).replace(' mm', '')}>:`, { default: '' });
      if (s === null || s === undefined || String(s).trim() === '') return;
      if (String(s).trim() === '?') { c.msg('Lineweights (mm): ' + LT.LINEWEIGHTS.map((w) => (w / 100).toFixed(2)).join(', ')); continue; }
      const v = LT.parseLineweight(s);
      if (v === null) { c.msg('Enter a lineweight from 0 to 2.11 mm, or ByLayer / ByBlock / Default.'); continue; }
      c.editDoc((d) => { if (v === LT.LW_BYLAYER) delete d.celweight; else d.celweight = v; });
      c.msg(`New objects use lineweight ${LT.lwLabel(v)}.${c.doc.lwdisplay ? '' : ' (Lineweight display is off: LWDISPLAY)'}`);
      return;
    }
  },

  async LWDISPLAY(c) {
    const cur = c.doc.lwdisplay ? 'ON' : 'OFF';
    const k = await c.keyword(`Enter new value for LWDISPLAY [ON/OFF] <${cur}>:`, ['ON', 'OFF'], cur);
    if (!k) return;
    const on = k === 'ON';
    if (on !== !!c.doc.lwdisplay) c.editDoc((d) => { if (on) d.lwdisplay = true; else delete d.lwdisplay; });
    c.msg(`Lineweight display ${on ? 'on' : 'off'}.`);
  },

  async CHPROP(c) {
    const ids = await pickSel(c); if (!ids) return;
    const apply = (fn) => { let n = 0; for (const id of ids) { const e = c.get(id); if (!e) continue; const ne = { ...e }; fn(ne); for (const k of Object.keys(ne)) if (ne[k] === undefined) delete ne[k]; c.update(ne); n++; } c.msg(`${n} object(s) changed.`); };
    for (;;) {
      const k = await c.keyword('Enter property to change [Color/LAyer/LType/ltScale/LWeight] <exit>:', ['Color', 'LAyer', 'LType', 'ltScale', 'LWeight'], null);
      if (!k) { c.clearSel(); return; }
      if (k === 'Color') {
        const s = await c.string('New color (1-255) or [ByLayer] <ByLayer>:', { default: 'ByLayer' });
        if (s === null || s === undefined) continue;
        const t = String(s).trim();
        const col = /^bylayer$/i.test(t) || !t ? 256 : parseInt(t, 10);
        if (!(col >= 1 && col <= 256)) { c.msg('Requires a color number from 1 to 255, or ByLayer.'); continue; }
        apply((e) => { e.color = col; });
      } else if (k === 'LAyer') {
        const s = await c.string(`New layer <${c.doc.current}>:`, { default: c.doc.current, spaces: true });
        if (!s) continue;
        const L = c.doc.layers.find((l) => l.name.toLowerCase() === String(s).trim().toLowerCase());
        if (!L) { c.msg(`Layer "${String(s).trim()}" not found.`); continue; }
        apply((e) => { e.layer = L.name; });
      } else if (k === 'LType') {
        const s = await c.string('New linetype name or [ByLayer/ByBlock/?] <ByLayer>:', { default: 'ByLayer' });
        if (s === null || s === undefined) continue;
        if (String(s).trim() === '?') { listLinetypes(c); continue; }
        const v = linetypeAnswer(c, s);
        if (v === undefined) { c.msg(`Linetype "${String(s).trim()}" not found.`); continue; }
        apply((e) => { e.ltype = v === null ? undefined : v; });
      } else if (k === 'ltScale') {
        const v = await c.dist('New linetype scale <1>', { default: 1 });
        if (typeof v !== 'number' || !(v > 0)) { if (typeof v === 'number') c.msg('The scale must be greater than zero.'); continue; }
        apply((e) => { e.ltscale = v === 1 ? undefined : v; });
      } else if (k === 'LWeight') {
        const s = await c.string('New lineweight (mm) or [ByLayer/ByBlock/Default] <ByLayer>:', { default: 'ByLayer' });
        if (s === null || s === undefined) continue;
        const v = LT.parseLineweight(s);
        if (v === null) { c.msg('Enter a lineweight from 0 to 2.11 mm, or ByLayer / ByBlock / Default.'); continue; }
        apply((e) => { e.lw = v === LT.LW_BYLAYER ? undefined : v; });
      }
    }
  },
});

// ================================================================ annotation: text styles, text, multiline text,
// dimension styles and dimensions, multileaders (round 4)
import * as AN from './annot.js';

const STDN = AN.STD;
const isStd = (n) => !n || String(n).toUpperCase() === STDN.toUpperCase();
const styleProp = (n) => (isStd(n) ? {} : { style: n });
const validStyleName = (s) => /^[^<>\/\\":;?*|=,`]{1,255}$/.test(s);
const JUST_WORD = { Left: 'L', Center: 'C', Right: 'R', Align: 'A', Middle: 'M', Fit: 'F' };
const JUST_KWS = ['Left', 'Center', 'Right', 'Align', 'Middle', 'Fit', 'TL', 'TC', 'TR', 'ML', 'MC', 'MR', 'BL', 'BC', 'BR'];
const ATTACH_KWS = ['TL', 'TC', 'TR', 'ML', 'MC', 'MR', 'BL', 'BC', 'BR'];

/** Match a typed word against option names: exact, capital-letter abbreviation, then unique prefix. */
function pickWord(input, words) {
  const s = String(input || '').trim().toLowerCase();
  if (!s) return null;
  for (const k of words) if (k.toLowerCase() === s) return k;
  for (const k of words) { const ab = k.replace(/[^A-Z0-9?]/g, ''); if (ab && ab.toLowerCase() === s) return k; }
  const hits = words.filter((k) => k.toLowerCase().startsWith(s));
  return hits.length === 1 ? hits[0] : null;
}
const curTextStyle = (doc) => AN.textStyleOf(doc, doc.ctextstyle).name;
const curDimStyle = (doc) => AN.findKey(doc.dimStyles || {}, doc.cdimstyle || STDN) ?? (doc.cdimstyle || STDN);
function editTextStyle(c, name, patch) {
  c.editDoc((d) => {
    const m = { ...AN.defaultTextStyles(), ...(d.textStyles || {}) };
    if (AN.findKey(m, STDN) !== STDN && AN.findKey(m, STDN)) delete m[STDN];
    const k = AN.findKey(m, name) ?? name;
    m[k] = { ...AN.TEXTSTYLE_DEFAULT, ...(m[k] || {}), ...patch };
    d.textStyles = m;
  });
}
function editDimStyle(c, name, fn) {
  c.editDoc((d) => {
    const m = { ...(d.dimStyles || {}) };
    const k = AN.findKey(m, name) ?? name;
    m[k] = fn({ ...(m[k] || {}) });
    d.dimStyles = m;
  });
}
function textHeightOf(c) { const st = AN.textStyleOf(c.doc, c.doc.ctextstyle); return st.height > 0 ? st.height : c.st.textH > 0 ? c.st.textH : 2.5; }
function listTextStyles(c) {
  for (const n of AN.textStyleNames(c.doc)) {
    const s = AN.textStyleOf(c.doc, n);
    c.msg(`${s.name === curTextStyle(c.doc) ? '*' : ' '} ${s.name}   font ${s.font}   height ${fmt(s.height)}   width ${fmt(s.width)}   oblique ${fmt(deg(s.oblique || 0))}°`);
  }
}
function textStyleInUse(doc, name) {
  const u = name.toUpperCase();
  const hit = (ents) => (ents || []).some((e) => (e.type === 'text' || e.type === 'mtext' || e.type === 'mleader') && String(e.style || STDN).toUpperCase() === u);
  return hit(doc.ents) || Object.values(doc.blocks || {}).some((b) => hit(b.ents)) || Object.values(doc.dimStyles || {}).some((s) => String(s.txsty || '').toUpperCase() === u);
}
async function askStyleName(c, prompt, names, def) {
  const s = await c.string(`${prompt} or [?] <${def}>:`, { spaces: true, default: def });
  if (s === null || s === undefined) return null;
  const t = String(s).trim() || def;
  if (t === '?') { c.msg(names.join(', ')); return askStyleName(c, prompt, names, def); }
  const f = names.find((n) => n.toUpperCase() === t.toUpperCase());
  if (!f) { c.msg(`Style "${t}" not found.`); return null; }
  return f;
}

/** Ask for a justification keyword; returns a code (L, C, R, A, M, F, TL..BR) or null. */
async function askJust(c, cur) {
  const k = await c.keyword('Enter an option [Left/Center/Right/Align/Middle/Fit/TL/TC/TR/ML/MC/MR/BL/BC/BR]:', JUST_KWS, AN.JUST_NAMES[cur] && JUST_KWS.find((w) => (JUST_WORD[w] || w) === cur));
  if (!k) return null;
  return JUST_WORD[k] || k;
}

/** The UI may set HATCH_UI.dialog(state) → Promise<patch | null>: the Hatch and Gradient dialog behind HATCH seTtings. */
export const HATCH_UI = { dialog: null, vpScale: null }; // vpScale(): the scale of the layout viewport being drawn through (Relative to Paper Space)

Object.assign(CMDS, {
  async STYLE(c) {
    for (;;) {
      const cur = curTextStyle(c.doc), st = AN.textStyleOf(c.doc, cur);
      c.msg(`Current text style: "${cur}"   Font: ${st.font}   Height: ${fmt(st.height)}   Width factor: ${fmt(st.width)}   Oblique angle: ${fmt(deg(st.oblique || 0))}°`);
      const k = await c.keyword('Enter an option [New/Set current/Font/Height/Width/Oblique/List/Delete] <exit>:', ['New', 'Set current', 'Font', 'Height', 'Width', 'Oblique', 'List', 'Delete'], null);
      if (!k) return;
      const names = AN.textStyleNames(c.doc);
      if (k === 'List') { listTextStyles(c); continue; }
      if (k === 'New') {
        const s = await c.string('Enter name of new text style:', { spaces: true });
        if (!s) continue;
        const n = String(s).trim();
        if (!validStyleName(n)) { c.msg('Invalid style name.'); continue; }
        if (names.some((x) => x.toUpperCase() === n.toUpperCase())) { c.msg(`Style "${n}" already exists.`); continue; }
        const { name: _n, ...copy } = st;
        editTextStyle(c, n, copy);
        c.editDoc((d) => { d.ctextstyle = n; });
        c.msg(`Text style "${n}" created and made current.`);
        continue;
      }
      if (k === 'Set current') {
        const n = await askStyleName(c, 'Enter text style name', names, cur);
        if (!n) continue;
        c.editDoc((d) => { if (isStd(n)) delete d.ctextstyle; else d.ctextstyle = n; });
        continue;
      }
      if (k === 'Delete') {
        const n = await askStyleName(c, 'Enter text style to delete', names, cur);
        if (!n) continue;
        if (isStd(n)) { c.msg('The Standard style cannot be deleted.'); continue; }
        if (n === cur) { c.msg('The current style cannot be deleted.'); continue; }
        if (textStyleInUse(c.doc, n)) { c.msg(`Style "${n}" is in use and cannot be deleted.`); continue; }
        c.editDoc((d) => { const m = { ...(d.textStyles || {}) }; delete m[AN.findKey(m, n)]; d.textStyles = m; });
        c.msg(`Text style "${n}" deleted.`);
        continue;
      }
      if (k === 'Font') {
        const s = await c.string(`Specify font: Sans, Serif, Mono, Stroke or a font family name <${st.font}>:`, { spaces: true, default: st.font });
        if (s === null || s === undefined) continue;
        const t = String(s).trim() || st.font;
        const word = pickWord(t, ['Sans', 'Serif', 'Mono', 'Stroke']);
        editTextStyle(c, cur, { font: word ? word.toLowerCase() : t, file: undefined });
        c.editDoc((d) => { const m = d.textStyles; const key = AN.findKey(m, cur); if (m[key]) delete m[key].file; });
        continue;
      }
      if (k === 'Height') {
        const v = await c.dist(`Specify height (0 = ask each time) <${fmt(st.height)}>`, { default: st.height });
        if (typeof v !== 'number' || v < 0) { if (typeof v === 'number') c.msg('Height cannot be negative.'); continue; }
        editTextStyle(c, cur, { height: v }); continue;
      }
      if (k === 'Width') {
        const v = await c.dist(`Specify width factor <${fmt(st.width)}>`, { default: st.width });
        if (typeof v !== 'number' || !(v > 0) || v > 100) { if (typeof v === 'number') c.msg('Width factor must be between 0.01 and 100.'); continue; }
        editTextStyle(c, cur, { width: v }); continue;
      }
      if (k === 'Oblique') {
        const v = await c.string(`Specify obliquing angle in degrees (-85 to 85) <${fmt(deg(st.oblique || 0))}>:`, { default: String(deg(st.oblique || 0)) });
        if (v === null || v === undefined) continue;
        const n = parseFloat(v);
        if (!isFinite(n) || Math.abs(n) > 85) { c.msg('Requires an angle from -85 to 85 degrees.'); continue; }
        editTextStyle(c, cur, { oblique: (n * Math.PI) / 180 });
      }
    }
  },

  async TEXT(c) {
    let just = AN.JUSTS.includes(c.st.textJust) ? c.st.textJust : 'L';
    let styleName = curTextStyle(c.doc);
    let p;
    for (;;) {
      const st = AN.textStyleOf(c.doc, styleName);
      c.msg(`Current text style:  "${st.name}"  Text height:  ${R17.flen(st.height > 0 ? st.height : c.st.textH || 2.5, c.doc)}  Annotative:  ${st.annotative || st.anno ? 'Yes' : 'No'}  Justify:  ${AN.JUST_NAMES[just]}`);
      const pr = just === 'L' ? 'Specify start point of text or' : just === 'A' || just === 'F' ? 'Specify first endpoint of text baseline or' : `Specify ${AN.JUST_NAMES[just].toLowerCase()} point of text or`;
      p = await c.point(pr, { keywords: ['Justify', 'Style'] });
      if (!p) return;
      if (p === 'Justify') { const j = await askJust(c, just); if (j) { just = j; c.st.textJust = j; } continue; }
      if (p === 'Style') {
        const n = await askStyleName(c, 'Enter style name', AN.textStyleNames(c.doc), styleName);
        if (n) { styleName = n; c.editDoc((d) => { if (isStd(n)) delete d.ctextstyle; else d.ctextstyle = n; }); }
        continue;
      }
      if (typeof p === 'string') continue;
      break;
    }
    const st = AN.textStyleOf(c.doc, styleName);
    let q = null, h = st.height > 0 ? st.height : c.st.textH || 2.5, rot = c.st.textRot || 0;
    if (just === 'A' || just === 'F') {
      q = await c.point('Specify second endpoint of text baseline:', { base: p });
      if (!Array.isArray(q) || len(sub(q, p)) < 1e-12) return;
      rot = ang(p, q);
    }
    if (just !== 'A' && !(st.height > 0)) {
      const v = await c.dist(`Specify height <${fmt(h)}>`, { base: p, default: h });
      if (typeof v !== 'number' || !(v > 0)) return;
      h = v; c.st.textH = v;
    }
    if (!q) {
      const r = await c.angle(`Specify rotation angle of text <${fmt(deg(rot))}>`, { base: p, default: rot });
      if (typeof r !== 'number') return;
      rot = r; c.st.textRot = r;
    }
    // one line per command, like the earlier TEXT (set c.st.textRepeat for AutoCAD-style follow-on lines below)
    // like other CAD programs: type in place, line after line, until an empty line; a click elsewhere starts the next line there
    const down = [Math.sin(rot) * AN.LINE_STEP * h, -Math.cos(rot) * AN.LINE_STEP * h];
    let base = p, qd = q ? sub(q, p) : null;
    for (let i = 0; ; i++) {
      const off = [down[0] * i, down[1] * i];
      const r = await c.string(i ? 'Enter text (Enter on an empty line to finish):' : 'Enter text:', { spaces: true, inplace: { kind: 'text', x: base[0] + off[0], y: base[1] + off[1], h, rot, just, style: styleName } });
      let text = r, at = null;
      if (r && typeof r === 'object') { text = r.text; at = r.at; }
      if (text) {
        const e = { type: 'text', x: base[0] + off[0], y: base[1] + off[1], h, rot, text, align: AN.justAlign(just), ...styleProp(styleName) };
        if (just !== 'L') e.just = just;
        if (qd) { e.ax = e.x + qd[0]; e.ay = e.y + qd[1]; }
        c.add(e);
      }
      if (at) { base = at; i = -1; continue; }
      if (!text || c.st.textRepeat === false) return;
    }
  },

  async MTEXT(c) {
    let styleName = curTextStyle(c.doc);
    let h = textHeightOf(c), attach = c.st.mtAttach || 1, ls = c.st.mtSpacing || 1, rot = 0;
    c.msg(`Current text style:  "${styleName}"  Text height:  ${R17.flen(h, c.doc)}  Annotative:  No`);
    const a = await c.point('Specify first corner:');
    if (!Array.isArray(a)) return;
    const box = (q) => {
      const cs = Math.cos(rot), sn = Math.sin(rot);
      const d = sub(q, a), u = [d[0] * cs + d[1] * sn, -d[0] * sn + d[1] * cs];
      const x0 = Math.min(0, u[0]), x1 = Math.max(0, u[0]), y0 = Math.min(0, u[1]), y1 = Math.max(0, u[1]);
      const w2 = (x, y) => [a[0] + x * cs - y * sn, a[1] + x * sn + y * cs];
      return { x0, x1, y0, y1, w2, pts: [w2(x0, y0), w2(x1, y0), w2(x1, y1), w2(x0, y1)] };
    };
    let b, cols = null;
    for (;;) {
      b = await c.point('Specify opposite corner or', { base: a, rubber: false, keywords: ['Height', 'Justify', 'Line spacing', 'Rotation', 'Style', 'Width', 'Columns'], preview: (q) => [{ type: 'polyline', pts: box(q).pts, closed: true }] });
      if (!b) return;
      if (Array.isArray(b)) break;
      if (b === 'Columns') { // Dynamic / Static columns: column width, gutter and height (lines past the height go on in the next column)
        const k = await c.keyword(`Enter column type [Dynamic/Static/No columns] <${cols ? (cols.type === 'static' ? 'Static' : 'Dynamic') : 'Dynamic'}>:`, ['Dynamic', 'Static', 'No columns'], cols && cols.type === 'static' ? 'Static' : 'Dynamic');
        if (!k) continue;
        if (k === 'No columns') { cols = null; continue; }
        let n = 2, cw;
        if (k === 'Static') {
          const tw = await c.dist('Specify total width:', { base: a }); if (!(tw > 0)) continue;
          const nv = await c.string('Specify number of columns <2>:', { default: '2' }); n = Math.max(1, parseInt(nv, 10) || 2);
          const g = await c.dist(`Specify gutter width <${fmt(5 * h)}>:`, { default: 5 * h }); const gw = typeof g === 'number' && g >= 0 ? g : 5 * h;
          cw = (tw - (n - 1) * gw) / n; if (!(cw > 0)) { c.msg('The gutters take the whole width.'); continue; }
          const ch = await c.dist('Specify column height:', { base: a }); if (!(ch > 0)) continue;
          cols = { type: 'static', w: cw, gap: gw, h: ch };
        } else {
          const w0 = await c.dist('Specify column width:', { base: a }); if (!(w0 > 0)) continue;
          const g = await c.dist(`Specify gutter width <${fmt(5 * h)}>:`, { default: 5 * h }); const gw = typeof g === 'number' && g >= 0 ? g : 5 * h;
          const ch = await c.dist('Specify column height:', { base: a }); if (!(ch > 0)) continue;
          cols = { type: 'dynamic', w: w0, gap: gw, h: ch };
        }
        b = [a[0] + cols.w * Math.cos(rot) + cols.h * Math.sin(rot), a[1] + cols.w * Math.sin(rot) - cols.h * Math.cos(rot)];
        break;
      }
      if (b === 'Height') { const v = await c.dist(`Specify height <${fmt(h)}>`, { base: a, default: h }); if (typeof v === 'number' && v > 0) { h = v; c.st.textH = v; } continue; } // the height is kept (TEXTSIZE) for the next text
      if (b === 'Justify') {
        const k = await c.keyword(`Enter justification [TL/TC/TR/ML/MC/MR/BL/BC/BR] <${ATTACH_KWS[attach - 1]}>:`, ATTACH_KWS, ATTACH_KWS[attach - 1]);
        if (k) { attach = ATTACH_KWS.indexOf(k) + 1; c.st.mtAttach = attach; }
        continue;
      }
      if (b === 'Line spacing') {
        const v = await c.dist(`Enter line spacing factor (0.25-4) <${fmt(ls)}>`, { default: ls });
        if (typeof v === 'number' && v >= 0.25 && v <= 4) { ls = v; c.st.mtSpacing = v; } else if (typeof v === 'number') c.msg('Line spacing factor must be from 0.25 to 4.');
        continue;
      }
      if (b === 'Rotation') { const v = await c.angle(`Specify rotation angle <${fmt(deg(rot))}>`, { base: a, default: rot }); if (typeof v === 'number') rot = v; continue; }
      if (b === 'Style') { const n = await askStyleName(c, 'Enter style name', AN.textStyleNames(c.doc), styleName); if (n) { styleName = n; const st = AN.textStyleOf(c.doc, n); if (st.height > 0) h = st.height; } continue; }
      if (b === 'Width') {
        const v = await c.dist('Specify width', { base: a });
        if (typeof v !== 'number' || v < 0) continue;
        b = [a[0] + v * Math.cos(rot), a[1] + v * Math.sin(rot)];
        break;
      }
    }
    const B = box(b);
    const insOf = (at) => { const col = (at - 1) % 3, row = Math.floor((at - 1) / 3); return B.w2(col === 0 ? B.x0 : col === 1 ? (B.x0 + B.x1) / 2 : B.x1, row === 0 ? (B.y1 > 0 ? B.y1 : 0) : row === 1 ? (B.y0 + B.y1) / 2 : B.y0); };
    let ins = insOf(attach);
    if (/^-/.test(c.invoked || '')) { // -MTEXT: one "MText:" line at a time, an empty line ends the text
      const lines = [];
      for (;;) { const t = await c.string('MText:', { spaces: true, default: '' }); if (t === null || t === undefined) return; if (String(t) === '') break; lines.push(String(t)); }
      if (!lines.length) return;
      c.add({ type: 'mtext', x: ins[0], y: ins[1], h, rot, w: B.x1 - B.x0, attach, text: lines.join('\\P'), ...(ls !== 1 ? { lineSpacing: ls } : {}), ...styleProp(styleName) });
      return;
    }
    let text = await c.string('Enter text (\\P starts a new line; {\\H2x;...} doubles the height):', { spaces: true, inplace: { kind: 'mtext', x: ins[0], y: ins[1], h, rot, w: B.x1 - B.x0, attach, style: styleName, corner: B.w2(B.x0, B.y1 > 0 ? B.y1 : 0) } });
    const more = {};
    if (text && typeof text === 'object') { // from the in-place editor: text plus what its ribbon tab changed
      const r = text; text = r.text;
      if (r.attach >= 1 && r.attach <= 9) { attach = r.attach; ins = insOf(attach); }
      if (r.h > 0) h = r.h; if (r.style) styleName = r.style; if (r.ls >= 0.25) ls = r.ls;
      if (r.bgmask) more.bgmask = { off: 1.5 }; if (r.anno) more.anno = true;
    }
    if (!text) return;
    c.add({ type: 'mtext', x: ins[0], y: ins[1], h, rot, w: B.x1 - B.x0, attach, text, ...(ls !== 1 ? { lineSpacing: ls } : {}), ...(cols ? { colH: cols.h, colGap: cols.gap, ...(cols.type === 'static' ? { colType: 'static' } : {}) } : {}), ...styleProp(styleName), ...more });
  },

  async TEXTEDIT(c) {
    for (;;) {
      const pick = await c.entity('Select an annotation object to edit:', { types: ['text', 'mtext', 'dim', 'mleader'] });
      if (!pick || typeof pick === 'string') return;
      const e = c.get(pick.ent.id) || pick.ent;
      const cur = e.type === 'dim' ? e.text ?? '<>' : e.text ?? '';
      const t = await c.string(`Enter new text${e.type === 'mtext' || e.type === 'mleader' ? ' (\\P = new line)' : ''} <${cur}>:`, { spaces: true, default: cur, inplace: { kind: e.type === 'mtext' || e.type === 'mleader' ? 'mtext' : 'text', edit: e, value: cur } });
      if (t === null || t === undefined) return;
      if (t && typeof t === 'object') { const n = { ...e, text: t.text }; if (t.h > 0 && e.type === 'mtext') n.h = t.h; if (t.attach && e.type === 'mtext') n.attach = t.attach; if (!t.text && e.type !== 'dim') { c.msg('Text cannot be empty.'); continue; } c.update(n); return; }
      if (e.type === 'dim') { const n = { ...e }; if (t === '' || t === '<>') delete n.text; else n.text = t; c.update(n); continue; }
      if (e.type === 'text' || e.type === 'mtext') { if (t === '') { c.msg('Text cannot be empty.'); continue; } c.update({ ...e, text: t }); continue; }
      c.update({ ...e, text: t });
    }
  },

  async DIMSTYLE(c) {
    const OPTS = ['New', 'Set current', 'Variable', 'STatus', 'Apply', 'List', 'Delete'];
    for (;;) {
      const cur = curDimStyle(c.doc);
      c.msg(`Current dimension style: ${cur}`);
      const s = await c.string('Enter a dimension style option [New/Set current/Variable/STatus/Apply/List/Delete] or a variable name (DIMSCALE, DIMTXT ...) <exit>:', {});
      if (!s) return;
      const word = String(s).trim();
      const vn = word.toUpperCase();
      if (AN.DIMVARS[vn]) { await setDimVarCmd(c, vn); continue; }
      const k = pickWord(word, OPTS);
      if (!k) { c.msg('Unknown option or variable.'); continue; }
      const names = AN.dimStyleNames(c.doc);
      if (k === 'List') { for (const n of names) c.msg(`${n === cur ? '*' : ' '} ${n}`); continue; }
      if (k === 'STatus') { const st = AN.dimStyleOf(c.doc, { style: cur }); for (const v of Object.keys(AN.DIMVARS)) c.msg(`  ${v.padEnd(9)} ${AN.dimVarValue(st, v)}`); continue; }
      if (k === 'Variable') {
        const v = await c.string('Enter variable name (DIMSCALE, DIMTXT, DIMASZ, DIMDEC, DIMEXE, DIMEXO, DIMGAP, DIMLUNIT, DIMBLK ...):', {});
        if (!v) continue;
        if (!AN.DIMVARS[String(v).trim().toUpperCase()]) { c.msg('Unknown dimension variable.'); continue; }
        await setDimVarCmd(c, String(v).trim().toUpperCase()); continue;
      }
      if (k === 'New') {
        const n0 = await c.string('Enter name for new dimension style:', { spaces: true });
        if (!n0) continue;
        const n = String(n0).trim();
        if (!validStyleName(n)) { c.msg('Invalid style name.'); continue; }
        if (names.some((x) => x.toUpperCase() === n.toUpperCase())) { c.msg(`Dimension style "${n}" already exists.`); continue; }
        const { name: _n, ...copy } = AN.dimStyleOf(c.doc, { style: cur });
        editDimStyle(c, n, () => copy);
        c.editDoc((d) => { d.cdimstyle = n; });
        c.msg(`Dimension style "${n}" created from "${cur}" and made current.`);
        continue;
      }
      if (k === 'Set current') {
        const n = await askStyleName(c, 'Enter dimension style name', names, cur);
        if (n) c.editDoc((d) => { if (isStd(n)) delete d.cdimstyle; else d.cdimstyle = n; });
        continue;
      }
      if (k === 'Delete') {
        const n = await askStyleName(c, 'Enter dimension style to delete', names, cur);
        if (!n) continue;
        if (isStd(n) || n === cur) { c.msg('The Standard style and the current style cannot be deleted.'); continue; }
        const u = n.toUpperCase(), used = (ents) => (ents || []).some((e) => e.type === 'dim' && String(e.style || STDN).toUpperCase() === u);
        if (used(c.doc.ents) || Object.values(c.doc.blocks || {}).some((b) => used(b.ents))) { c.msg(`Dimension style "${n}" is in use.`); continue; }
        c.editDoc((d) => { const m = { ...(d.dimStyles || {}) }; delete m[AN.findKey(m, n)]; d.dimStyles = m; });
        continue;
      }
      if (k === 'Apply') {
        const ids = await pickSel(c, 'Select dimensions to give the current style:'); if (!ids) continue;
        let n = 0;
        for (const id of ids) { const e = c.get(id); if (!e || (e.type !== 'dim' && e.type !== 'mleader')) continue; if (e.type === 'dim') { const u = { ...e, ...styleProp(cur) }; if (isStd(cur)) delete u.style; delete u.ov; c.update(u); n++; } }
        c.msg(`${n} dimension(s) updated.`); c.clearSel();
      }
    }
  },

  DIMLIN: (c) => linDim2(c, 'linear'),
  DIMALIGNED: (c) => linDim2(c, 'aligned'),
  DIMRAD: (c) => radDim2(c, 'radius'),
  DIMDIA: (c) => radDim2(c, 'diameter'),
  DIMCONTINUE: (c) => chainDim(c, false),
  DIMBASELINE: (c) => chainDim(c, true),

  async DIMANGULAR(c) {
    const style = styleProp(curDimStyle(c.doc));
    let def = null;
    const pick = await c.entity('Select arc, circle, line, or <specify vertex>:', { types: ['arc', 'circle', 'line'], hiddenKw: ['Vertex'] });
    if (!pick || pick === 'Vertex') { // Enter (or V) starts vertex mode
      const v = await c.point('Specify angle vertex:'); if (!Array.isArray(v)) return;
      const a = await c.point('Specify first angle endpoint:', { base: v }); if (!Array.isArray(a)) return;
      const b = await c.point('Specify second angle endpoint:', { base: v }); if (!Array.isArray(b)) return;
      def = () => ({ c: v, p1: a, p2: b });
    } else if (typeof pick === 'string') return;
    else if (pick.ent.type === 'arc') {
      const e = pick.ent, ce = [e.cx, e.cy];
      const p1 = [e.cx + e.r * Math.cos(e.a1), e.cy + e.r * Math.sin(e.a1)], p2 = [e.cx + e.r * Math.cos(e.a2), e.cy + e.r * Math.sin(e.a2)];
      def = () => ({ c: ce, p1, p2 });
    } else if (pick.ent.type === 'circle') {
      const e = pick.ent, ce = [e.cx, e.cy];
      const v = sub(pick.pt, ce), l = len(v) || 1;
      const p1 = [e.cx + (v[0] / l) * e.r, e.cy + (v[1] / l) * e.r];
      const b = await c.point('Specify second angle endpoint:', { base: ce }); if (!Array.isArray(b)) return;
      def = () => ({ c: ce, p1, p2: b });
    } else {
      const l1 = pick.ent;
      const p2k = await c.entity('Select second line:', { types: ['line'] });
      if (!p2k || typeof p2k === 'string') return;
      const l2 = p2k.ent;
      if (!AN.angularFromLines([l1.x1, l1.y1], [l1.x2, l1.y2], [l2.x1, l2.y1], [l2.x2, l2.y2], [l2.x2, l2.y2])) { c.msg('Lines are parallel.'); return; }
      def = (q) => AN.angularFromLines([l1.x1, l1.y1], [l1.x2, l1.y2], [l2.x1, l2.y1], [l2.x2, l2.y2], q);
    }
    let text;
    const mk = (q) => { const d = def(q); return d ? { type: 'dim', kind: 'angular', ...d, p3: q, ...style, ...(text !== undefined ? { text } : {}) } : null; };
    for (;;) {
      const q = await c.point('Specify dimension arc line location or', { keywords: ['Text'], rubber: false, preview: (q) => { const e = mk(q); return e ? [e] : []; } });
      if (!q) return;
      if (q === 'Text') { const t = await c.string('Enter dimension text (<> = measured):', { spaces: true, default: '<>' }); text = t === '<>' || t === '' ? undefined : t; continue; }
      if (typeof q === 'string') continue;
      const e = mk(q); if (!e) { c.msg('Cannot place the dimension there.'); return; }
      const added = c.add(e); if (added) c.st.lastDimId = added.id;
      c.msg(`Dimension angle = ${AN.formatAngle(G.measure(e), AN.dimStyleOf(c.doc, e))}`);
      return;
    }
  },

  async DIMEDIT(c) {
    const k = await c.keyword('Enter type of dimension editing [Home/New/Rotate/Oblique] <Home>:', ['Home', 'New', 'Rotate', 'Oblique'], 'Home');
    if (!k) return;
    if (k === 'Oblique') { c.msg('Obliqued extension lines are not available yet; use Rotate for the text.'); return; }
    let patch;
    if (k === 'New') {
      const t = await c.string('Enter new dimension text (<> = measured value, empty = measured):', { spaces: true, default: '<>' });
      if (t === null || t === undefined) return;
      patch = (e) => { if (t === '' || t === '<>') delete e.text; else e.text = t; };
    } else if (k === 'Rotate') {
      const a = await c.angle('Specify angle for dimension text:', { default: 0 });
      if (typeof a !== 'number') return;
      patch = (e) => { e.trot = a; };
    } else patch = (e) => { delete e.tp; delete e.trot; };
    const ids = await pickSel(c, 'Select dimensions:'); if (!ids) return;
    let n = 0;
    for (const id of ids) { const e = c.get(id); if (!e || e.type !== 'dim') continue; const u = { ...e }; patch(u); c.update(u); n++; }
    c.msg(`${n} dimension(s) changed.`); c.clearSel();
  },

  async DIMTEDIT(c) {
    const pk = await c.entity('Select dimension:', { types: ['dim'] });
    if (!pk || typeof pk === 'string') return;
    const e = pk.ent;
    const q = await c.point('Specify new location for dimension text or', { keywords: ['Home', 'Angle'], rubber: false, preview: (q) => [{ ...e, tp: q }] });
    if (!q) return;
    if (q === 'Home') { const u = { ...e }; delete u.tp; delete u.trot; c.update(u); return; }
    if (q === 'Angle') { const a = await c.angle('Specify angle for dimension text:', { default: 0 }); if (typeof a === 'number') c.update({ ...e, trot: a }); return; }
    if (Array.isArray(q)) c.update({ ...e, tp: q });
  },

  async DIM(c) {
    const k = await c.keyword('Dimension type [Linear/Aligned/ANgular/Radius/Diameter/Continue/Baseline] <Linear>:', ['Linear', 'Aligned', 'ANgular', 'Radius', 'Diameter', 'Continue', 'Baseline'], 'Linear');
    if (!k) return;
    return CMDS[{ Linear: 'DIMLIN', Aligned: 'DIMALIGNED', ANgular: 'DIMANGULAR', Radius: 'DIMRAD', Diameter: 'DIMDIA', Continue: 'DIMCONTINUE', Baseline: 'DIMBASELINE' }[k]](c);
  },

  async MLEADER(c) {
    const h = textHeightOf(c), styleName = curTextStyle(c.doc);
    const mk = (pts, text) => ({ type: 'mleader', pts, text, h, ...styleProp(styleName) });
    const a = await c.point('Specify leader arrowhead location:');
    if (!Array.isArray(a)) return;
    const b = await c.point('Specify leader landing location:', { base: a, preview: (q) => [mk([a, q], ' ')] });
    if (!Array.isArray(b)) return;
    const t = await c.string('Enter text (\\P starts a new line):', { spaces: true });
    if (t === null || t === undefined) return;
    c.add(mk([a, b], t));
  },

  async LEADER(c) {
    const h = textHeightOf(c), styleName = curTextStyle(c.doc);
    const a = await c.point('Specify leader start point:');
    if (!Array.isArray(a)) return;
    const pts = [a];
    for (;;) {
      const p = await c.point(pts.length < 2 ? 'Specify next point:' : 'Specify next point or <annotation>', { base: pts[pts.length - 1], keywords: pts.length > 1 ? ['Undo'] : [], preview: (q) => [{ type: 'mleader', pts: [...pts, q], text: '', h }] });
      if (p === 'Undo') { if (pts.length > 1) pts.pop(); continue; }
      if (!Array.isArray(p)) { if (pts.length < 2) return; break; }
      pts.push(p);
    }
    const lines = [];
    for (;;) {
      const t = await c.string(lines.length ? 'Enter next line of annotation text <done>:' : 'Enter first line of annotation text <none>:', { spaces: true });
      if (t === null || t === undefined) { if (!lines.length) break; break; }
      if (t === '') break;
      lines.push(t);
    }
    c.add({ type: 'mleader', pts, text: lines.join('\\P'), h, ...styleProp(styleName) });
  },

  async EXPLODE(c) {
    const ids = await pickSel(c); if (!ids) return;
    let n = 0;
    for (const id of ids) {
      const e = c.get(id); if (!e || !['insert', 'polyline', 'dim', 'mtext', 'mleader', 'hatch', 'table', 'mline', 'region'].includes(e.type)) continue;
      let parts = null; try { parts = G.explode(e, c.doc); } catch (er) { console.warn(er); }
      if (parts && parts.length) { c.replace(id, parts); n++; }
    }
    c.msg(n ? `${n} object(s) exploded.` : 'No explodable objects (blocks, polylines, dimensions, multiline text, leaders, hatches, tables, multilines, regions) selected.');
    c.clearSel();
  },

  async LIST(c) {
    const ids = await pickSel(c); if (!ids) return;
    for (const id of ids.slice(0, 200)) {
      const e = c.get(id); if (!e) continue;
      for (const line of describe(e, c.doc)) c.msg(line);
      for (const line of describeAnnot(e, c.doc)) c.msg(line);
    }
    if (ids.length > 200) c.msg(`… ${ids.length - 200} more object(s) not listed.`);
    c.clearSel();
  },
});

// typed dimension variables (DIMSCALE, DIMTXT, DIMASZ, DIMDEC, DIMEXE, DIMEXO, DIMGAP, ...) act on the current style
for (const v of Object.keys(AN.DIMVARS)) CMDS[v] = (c) => setDimVarCmd(c, v);

async function setDimVarCmd(c, v) {
  const cur = curDimStyle(c.doc);
  const st = AN.dimStyleOf(c.doc, { style: cur });
  const now = AN.dimVarValue(st, v);
  const s = v === 'DIMBLK' || v === 'DIMPOST' || v === 'DIMAPOST'
    ? await c.string(`Enter new value for ${v}, or . for none <"${v === 'DIMBLK' ? (now === 'closed' ? '' : AN.ARROW_BLOCKS && AN.ARROW_BLOCKS[now] ? AN.ARROW_BLOCKS[now].replace(/^_/, '') : now) : now}">:`, { spaces: true, default: String(now) })
    : await c.string(`Enter new value for ${v} <${now}>:`, { spaces: v === 'DIMTXSTY', default: String(now) });
  if (s === null || s === undefined || String(s) === String(now)) return;
  let next;
  try { next = AN.setDimVar({}, v, s); } catch (msg) { c.msg(String(msg)); return; }
  if (v === 'DIMTXSTY' && !AN.textStyleNames(c.doc).some((n) => n.toUpperCase() === String(next.txsty).toUpperCase())) { c.msg(`Text style "${next.txsty}" not found.`); return; }
  editDimStyle(c, cur, (o) => ({ ...o, ...next }));
  c.msg(`${v} = ${AN.dimVarValue(AN.dimStyleOf(c.doc, { style: cur }), v)} (dimension style ${cur}).`);
}

function rememberDim(c, e) { const a = c.add(e); if (a && a.id) c.st.lastDimId = a.id; return a; }

async function linDim2(c, kind) {
  const style = styleProp(curDimStyle(c.doc));
  const p1 = await c.point('Specify first extension line origin:'); if (!Array.isArray(p1)) return;
  const p2 = await c.point('Specify second extension line origin', { base: p1 }); if (!Array.isArray(p2)) return;
  let text, dir;
  for (;;) {
    const mk = (q) => ({ type: 'dim', kind, p1, p2, p3: q, ...style, ...(dir ? { dir } : {}), ...(text !== undefined ? { text } : {}) });
    const kws = kind === 'linear' ? ['Text', 'Horizontal', 'Vertical'] : ['Text'];
    const p3 = await c.point('Specify dimension line location or', { keywords: kws, rubber: false, preview: (q) => [mk(q)] });
    if (!p3) return;
    if (p3 === 'Text') { const t = await c.string('Enter dimension text (<> = measured):', { spaces: true, default: '<>' }); text = t === '<>' || t === '' ? undefined : t; continue; }
    if (p3 === 'Horizontal') { dir = 'h'; continue; }
    if (p3 === 'Vertical') { dir = 'v'; continue; }
    if (typeof p3 === 'string') continue;
    const e = mk(p3);
    if (kind === 'linear' && !e.dir) e.dir = G.dimIsHorizontal(e) ? 'h' : 'v';
    rememberDim(c, e);
    c.msg(`Dimension text = ${G.dimGeometry(e, c.doc).text.text}`);
    return;
  }
}

async function radDim2(c, kind) {
  const style = styleProp(curDimStyle(c.doc));
  const pick = await c.entity('Select arc or circle:', { types: ['circle', 'arc'] });
  if (!pick || typeof pick === 'string') return;
  const e = pick.ent;
  let text;
  const mk = (q) => {
    let v = sub(q, [e.cx, e.cy]); let l = len(v);
    if (l < 1e-9) { v = [1, 0]; l = 1; }
    return { type: 'dim', kind, p1: [e.cx, e.cy], p2: [e.cx + (v[0] / l) * e.r, e.cy + (v[1] / l) * e.r], p3: q, ...style, ...(text !== undefined ? { text } : {}) };
  };
  for (;;) {
    const p3 = await c.point('Specify dimension line location or', { keywords: ['Text'], rubber: false, preview: (q) => [mk(q)] });
    if (!p3) return;
    if (p3 === 'Text') { const t = await c.string('Enter dimension text (<> = measured):', { spaces: true, default: '<>' }); text = t === '<>' || t === '' ? undefined : t; continue; }
    if (typeof p3 === 'string') continue;
    rememberDim(c, mk(p3));
    return;
  }
}

/** DIMCONTINUE / DIMBASELINE from the last linear or aligned dimension (or one picked). */
async function chainDim(c, baseline) {
  let base = c.st.lastDimId ? c.get(c.st.lastDimId) : null;
  if (!base || base.type !== 'dim' || (base.kind !== 'linear' && base.kind !== 'aligned')) {
    const pk = await c.entity(`Select ${baseline ? 'base' : 'continued'} dimension:`, { types: ['dim'] });
    if (!pk || typeof pk === 'string') return;
    base = pk.ent;
    if (base.kind !== 'linear' && base.kind !== 'aligned') { c.msg('Select a linear or aligned dimension.'); return; }
  }
  const st = AN.dimScaled(AN.dimStyleOf(c.doc, base));
  const horiz = base.kind === 'linear' ? G.dimIsHorizontal(base) : null;
  const props = { layer: base.layer, color: base.color, ...(base.style ? { style: base.style } : {}) };
  // signed offset of the base dimension line from its first origin
  let line;
  if (base.kind === 'linear') line = horiz ? base.p3[1] : base.p3[0];
  else { const u = sub(base.p2, base.p1); const L = len(u) || 1; const n = [-u[1] / L, u[0] / L]; line = (base.p3[0] - base.p1[0]) * n[0] + (base.p3[1] - base.p1[1]) * n[1]; }
  const outward = base.kind === 'linear' ? Math.sign(line - (horiz ? Math.max(base.p1[1], base.p2[1]) : Math.max(base.p1[0], base.p2[0]))) || Math.sign(line - (horiz ? base.p1[1] : base.p1[0])) || 1 : Math.sign(line) || 1;
  let from = baseline ? base.p1 : base.p2;
  let step = 0;
  const made = [];
  const mk = (q) => {
    const k = baseline ? step + 1 : 0;
    if (base.kind === 'linear') {
      const off = line + outward * st.dli * k;
      return { type: 'dim', kind: 'linear', dir: horiz ? 'h' : 'v', p1: from.slice(), p2: q, p3: horiz ? [(from[0] + q[0]) / 2, off] : [off, (from[1] + q[1]) / 2], ...props };
    }
    const u = sub(q, from), L = len(u) || 1, n = [-u[1] / L, u[0] / L];
    const off = line + outward * st.dli * k;
    return { type: 'dim', kind: 'aligned', p1: from.slice(), p2: q, p3: [q[0] + n[0] * off, q[1] + n[1] * off], ...props };
  };
  for (;;) {
    let q = await c.point('Specify a second extension line origin or <Select>', { keywords: ['Undo', 'Select'], preview: (q) => [mk(q)] });
    if (q === undefined) return;
    if (q === null) q = 'Select'; // Enter picks another dimension; Enter again at that prompt ends
    if (q === 'Undo' && !made.length) { c.msg('Nothing to undo.'); continue; }
    if (q === 'Undo') { const id = made.pop(); c.remove([id]); if (baseline) step--; else { const prev = made.length ? c.get(made[made.length - 1]) : base; from = prev.p2; } continue; }
    if (q === 'Select') {
      const pk = await c.entity(`Select ${baseline ? 'base' : 'continued'} dimension:`, { types: ['dim'] });
      if (!pk) return;
      if (typeof pk === 'string' || (pk.ent.kind !== 'linear' && pk.ent.kind !== 'aligned')) continue;
      c.st.lastDimId = pk.ent.id; return chainDim(c, baseline);
    }
    if (typeof q === 'string') continue;
    const e = mk(q);
    const a = rememberDim(c, e);
    if (a && a.id) { made.push(a.id); c.msg(`Dimension text = ${G.dimGeometry(a, c.doc).text.text}`); }
    if (baseline) step++; else from = q;
  }
}

function describeAnnot(e, doc) {
  const f = (n) => fmt(n, 4);
  switch (e.type) {
    case 'text': {
      const j = AN.textJust(e);
      const out = [`  Style: ${AN.textStyleOf(doc, e.style).name}   Justify: ${AN.JUST_NAMES[j]}`];
      if (e.width != null || e.oblique != null) out.push(`  Width factor: ${f(e.width ?? 1)}   Oblique: ${f(deg(e.oblique || 0))}°`);
      if (e.ax != null && (j === 'A' || j === 'F')) out.push(`  Second point X=${f(e.ax)}  Y=${f(e.ay)}`);
      return out;
    }
    case 'mtext': {
      const L = AN.mtextLayout(e, doc);
      return [`  "${AN.mtextPlain(e.text).replace(/\n/g, ' / ')}"`, `  at X=${f(e.x)}  Y=${f(e.y)}   height ${f(e.h || 2.5)}   width ${f(e.w || 0)}   lines ${L.lines.length}`,
        `  Style: ${AN.textStyleOf(doc, e.style).name}   Attachment: ${ATTACH_KWS[(e.attach || 1) - 1]}   Rotation: ${f(deg(e.rot || 0))}°`];
    }
    case 'mleader': return [`  ${(e.pts || []).length} leader point(s)   text "${AN.mtextPlain(e.text || '').replace(/\n/g, ' / ')}"   height ${f(e.h || 2.5)}`];
    case 'dim': return [`  Dimension style: ${AN.dimStyleOf(doc, e).name}${e.kind === 'angular' ? `   angle ${AN.formatAngle(G.measure(e), AN.dimStyleOf(doc, e))}` : ''}`];
    default: return [];
  }
}
export { hatchBoundaryEnts, styleProp, curDimStyle, rememberDim };
