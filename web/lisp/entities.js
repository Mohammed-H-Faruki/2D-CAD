// 2DCAD LISP — entity bridge: 2DCAD objects ↔ DXF-style association lists, as LISP programs for CAD read and
// write them with entget / entmod / entmake, and selection-set filters.
import { sym, Ename, LispError, isNum, isStr, isCons, num, items, list, pair, toPt } from './types.js';
import { wcmatch, equal } from './builtins.js';

const err = (m) => { throw new LispError(m); };
export const TYPE_NAMES = {
  line: 'LINE', circle: 'CIRCLE', arc: 'ARC', polyline: 'LWPOLYLINE', ellipse: 'ELLIPSE', text: 'TEXT', mtext: 'MTEXT', insert: 'INSERT',
  point: 'POINT', hatch: 'HATCH', dim: 'DIMENSION', mleader: 'MULTILEADER', xline: 'XLINE', ray: 'RAY', solid: 'SOLID', spline: 'SPLINE',
  leader: 'LEADER', table: 'ACAD_TABLE', wipeout: 'WIPEOUT', image: 'IMAGE', region: 'REGION', mline: 'MLINE', attdef: 'ATTDEF',
};
export const OUR_TYPES = Object.fromEntries(Object.entries(TYPE_NAMES).map(([k, v]) => [v, k]));
OUR_TYPES.POLYLINE = 'polyline';

const P3 = (x, y) => [Number(x) || 0, Number(y) || 0, 0];
const g = (code, v) => pair(BigInt(code), v);
const gp = (code, x, y) => [BigInt(code), Number(x) || 0, Number(y) || 0, 0];   // (10 x y z)
const gp2 = (code, x, y) => [BigInt(code), Number(x) || 0, Number(y) || 0];     // (10 x y), as lightweight polylines give
const I = (v) => BigInt(Math.trunc(Number(v) || 0));
const JUST = { L: [0, 0], C: [1, 0], R: [2, 0], A: [3, 0], M: [4, 0], F: [5, 0], BL: [0, 1], BC: [1, 1], BR: [2, 1], ML: [0, 2], MC: [1, 2], MR: [2, 2], TL: [0, 3], TC: [1, 3], TR: [2, 3] };
const JUST_OF = Object.fromEntries(Object.entries(JUST).map(([k, [h, v]]) => [`${h},${v}`, k]));
const justOf = (e) => e.just || ({ center: 'C', right: 'R' }[e.align] || 'L');
const ALIGN = { L: 'left', C: 'center', R: 'right', A: 'left', F: 'left', M: 'center', BL: 'left', BC: 'center', BR: 'right', ML: 'left', MC: 'center', MR: 'right', TL: 'left', TC: 'center', TR: 'right' };

/** The DXF-style list of a 2DCAD object. */
export function toDxf(e, ename, doc) {
  const out = [g(-1, ename), g(0, TYPE_NAMES[e.type] || String(e.type).toUpperCase()), g(5, String(e.id)), g(100, 'AcDbEntity')];
  if (e.space && e.space !== 'model') out.push(g(67, 1n));
  out.push(g(410, e.space && e.space !== 'model' ? String(e.space) : 'Model'));
  out.push(g(8, e.layer ?? '0'));
  if (e.ltype && e.ltype !== 'ByLayer') out.push(g(6, e.ltype));
  if (e.color != null && e.color !== 256) out.push(g(62, I(e.color)));
  if (e.lw != null && e.lw !== -1) out.push(g(370, I(e.lw)));
  if (e.ltscale != null && e.ltscale !== 1) out.push(g(48, Number(e.ltscale)));
  switch (e.type) {
    case 'line': out.push(g(100, 'AcDbLine'), gp(10, e.x1, e.y1), gp(11, e.x2, e.y2), [210n, 0, 0, 1]); break;
    case 'circle': out.push(g(100, 'AcDbCircle'), gp(10, e.cx, e.cy), g(40, Number(e.r)), [210n, 0, 0, 1]); break;
    case 'arc': out.push(g(100, 'AcDbCircle'), gp(10, e.cx, e.cy), g(40, Number(e.r)), g(100, 'AcDbArc'), g(50, Number(e.a1)), g(51, Number(e.a2)), [210n, 0, 0, 1]); break;
    case 'point': out.push(g(100, 'AcDbPoint'), gp(10, e.x, e.y)); break;
    case 'xline': case 'ray': { const L = Math.hypot(e.dx, e.dy) || 1; out.push(g(100, e.type === 'ray' ? 'AcDbRay' : 'AcDbXline'), gp(10, e.x, e.y), gp(11, e.dx / L, e.dy / L)); break; }
    case 'ellipse': out.push(g(100, 'AcDbEllipse'), gp(10, e.cx, e.cy), gp(11, e.mx, e.my), [210n, 0, 0, 1], g(40, Number(e.ratio)), g(41, Number(e.a1 ?? 0)), g(42, Number(e.a2 ?? Math.PI * 2))); break;
    case 'polyline': {
      const pts = e.pts || [];
      out.push(g(100, 'AcDbPolyline'), g(90, BigInt(pts.length)), g(70, BigInt((e.closed ? 1 : 0) | (e.plinegen ? 128 : 0))));
      if (e.cw) out.push(g(43, Number(e.cw)));
      out.push(g(38, 0));
      pts.forEach((p, i) => {
        const w = e.widths && e.widths[i] ? e.widths[i] : [e.cw || 0, e.cw || 0];
        out.push(gp2(10, p[0], p[1]), g(40, Number(w[0]) || 0), g(41, Number(w[1]) || 0), g(42, Number(p[2]) || 0));
      });
      out.push([210n, 0, 0, 1]);
      break;
    }
    case 'text': case 'attdef': {
      const j = justOf(e), [h, v] = JUST[j] || [0, 0];
      out.push(g(100, 'AcDbText'), gp(10, e.x, e.y), g(40, Number(e.h)), g(1, String(e.text ?? '')), g(50, Number(e.rot || 0)), g(41, Number(e.width ?? 1)), g(51, Number(e.oblique || 0)), g(7, e.style || 'Standard'), g(72, BigInt(h)));
      out.push(j === 'A' || j === 'F' ? gp(11, e.ax ?? e.x, e.ay ?? e.y) : gp(11, j === 'L' ? 0 : e.x, j === 'L' ? 0 : e.y));
      if (e.type === 'attdef') out.push(g(100, 'AcDbAttributeDefinition'), g(3, e.prompt ?? ''), g(2, e.tag ?? ''), g(70, BigInt((e.invisible ? 1 : 0) | (e.constant ? 2 : 0))));
      out.push(g(73, BigInt(v)));
      break;
    }
    case 'mtext': out.push(g(100, 'AcDbMText'), gp(10, e.x, e.y), g(40, Number(e.h)), g(41, Number(e.w || 0)), g(71, BigInt(e.attach || 1)), g(72, 1n), g(1, String(e.text ?? '')), g(7, e.style || 'Standard'), gp(11, Math.cos(e.rot || 0), Math.sin(e.rot || 0)), g(50, Number(e.rot || 0)), g(44, Number(e.lineSpacing || 1))); break;
    case 'insert': {
      out.push(g(100, 'AcDbBlockReference'));
      if (e.attribs && e.attribs.length) out.push(g(66, 1n));
      out.push(g(2, e.dynBlock || e.block), gp(10, e.x, e.y), g(41, Number(e.sx ?? 1)), g(42, Number(e.sy ?? 1)), g(43, 1), g(50, Number(e.rot || 0)), g(70, 0n), g(71, 0n), g(44, 0), g(45, 0), [210n, 0, 0, 1]);
      break;
    }
    case 'hatch': out.push(g(100, 'AcDbHatch'), gp(10, 0, 0), [210n, 0, 0, 1], g(2, e.pattern || 'SOLID'), g(70, BigInt(e.pattern === 'SOLID' ? 1 : 0)), g(71, BigInt(e.assoc === false ? 0 : 1)), g(91, BigInt((e.loops || []).length)), g(41, Number(e.scale ?? 1)), g(52, Number(e.angle || 0))); break;
    case 'dim': {
      out.push(g(100, 'AcDbDimension'), gp(10, ...(e.p3 || e.p2 || [0, 0])), g(1, e.text ?? ''), g(3, e.style || 'Standard'));
      if (e.p1) out.push(gp(13, ...e.p1)); if (e.p2) out.push(gp(14, ...e.p2));
      out.push(g(70, BigInt({ linear: 0, aligned: 1, angular: 2, diameter: 3, radius: 4, ordinate: 6 }[e.kind] ?? 0)));
      if (e.measured != null) out.push(g(42, Number(e.measured)));
      break;
    }
    case 'solid': case 'wipeout': (e.pts || []).slice(0, 4).forEach((p, i) => out.push(gp(10 + i, p[0], p[1]))); break;
    default: if (e.x != null && e.y != null) out.push(gp(10, e.x, e.y));
  }
  return list(out);
}

/** The DXF-style list of an insert's attribute. */
export function attribToDxf(ins, i, ename) {
  const a = ins.attribs[i]; const j = a.just || ({ center: 'C', right: 'R' }[a.align] || 'L'), [h, v] = JUST[j] || [0, 0];
  const out = [g(-1, ename), g(0, 'ATTRIB'), g(5, `${ins.id}.${i + 1}`), g(100, 'AcDbEntity'), g(8, a.layer || ins.layer || '0')];
  if (a.color != null && a.color !== 256) out.push(g(62, I(a.color)));
  out.push(g(100, 'AcDbText'), gp(10, a.x, a.y), g(40, Number(a.h || 2.5)), g(1, String(a.value ?? '')), g(50, Number(a.rot || 0)), g(41, Number(a.width ?? 1)), g(7, a.style || 'Standard'), g(72, BigInt(h)), gp(11, j === 'L' ? 0 : a.x, j === 'L' ? 0 : a.y),
    g(100, 'AcDbAttribute'), g(2, String(a.tag ?? '')), g(70, BigInt((a.invisible ? 1 : 0) | (a.constant ? 2 : 0))), g(74, BigInt(v)));
  return list(out);
}

// ------------------------------------------------------------------ list → object
/** Group value lookup: the cdr of the first (code . value), or for points the [x, y]. */
export function grp(al, code) {
  for (const it of items(al)) if (isCons(it) && num(it[0]) === code) return isPointGroup(it) ? [num(it[1]), num(it[2])] : it.dot !== undefined ? it.dot : it.length > 1 ? it.slice(1) : null;
  return undefined;
}
const isPointGroup = (it) => it.dot === undefined && it.length >= 3 && isNum(it[1]) && isNum(it[2]);
const allGroups = (al, code) => items(al).filter((it) => isCons(it) && num(it[0]) === code);

/** Apply a DXF-style list to an object. `base` = the object as it is now (entmod) or a new {type} (entmake). */
export function fromDxf(al, base) {
  const e = { ...base };
  const rev = list(items(al).slice().reverse()); // a group given twice: the later one counts
  const has = (c) => grp(rev, c) !== undefined;
  const v = (c) => grp(rev, c);
  const n = (c) => num(v(c));
  if (has(8)) e.layer = String(v(8));
  if (has(62)) e.color = Number(n(62));
  if (has(6)) { const lt = String(v(6)); if (/^bylayer$/i.test(lt)) delete e.ltype; else e.ltype = /^byblock$/i.test(lt) ? 'ByBlock' : /^continuous$/i.test(lt) ? 'Continuous' : lt; }
  if (has(370)) e.lw = Number(n(370));
  if (has(48)) e.ltscale = Number(n(48));
  const P = (c) => { const p = v(c); if (!Array.isArray(p) || p.length < 2) err(`group ${c} needs a point`); return p; };
  switch (e.type) {
    case 'line': if (has(10)) [e.x1, e.y1] = P(10); if (has(11)) [e.x2, e.y2] = P(11); break;
    case 'circle': if (has(10)) [e.cx, e.cy] = P(10); if (has(40)) e.r = n(40); if (!(e.r > 0)) err('a circle needs a radius above zero'); break;
    case 'arc': if (has(10)) [e.cx, e.cy] = P(10); if (has(40)) e.r = n(40); if (has(50)) e.a1 = n(50); if (has(51)) e.a2 = n(51); if (!(e.r > 0)) err('an arc needs a radius above zero'); break;
    case 'point': if (has(10)) [e.x, e.y] = P(10); break;
    case 'xline': case 'ray': if (has(10)) [e.x, e.y] = P(10); if (has(11)) [e.dx, e.dy] = P(11); break;
    case 'ellipse': if (has(10)) [e.cx, e.cy] = P(10); if (has(11)) [e.mx, e.my] = P(11); if (has(40)) e.ratio = n(40); if (has(41)) e.a1 = n(41); if (has(42)) e.a2 = n(42); break;
    case 'polyline': {
      const vs = []; let cur = null;
      for (const it of items(al)) {
        if (!isCons(it)) continue;
        const c = num(it[0]);
        if (c === 10) { cur = { p: isPointGroup(it) ? [num(it[1]), num(it[2])] : [0, 0], sw: null, ew: null, b: 0 }; vs.push(cur); } else if (cur && c === 40) cur.sw = num(it.dot); else if (cur && c === 41) cur.ew = num(it.dot); else if (cur && c === 42) cur.b = num(it.dot);
      }
      if (vs.length) {
        e.pts = vs.map((q) => (q.b ? [q.p[0], q.p[1], q.b] : [q.p[0], q.p[1]]));
        const cw = has(43) ? n(43) : e.cw || 0;
        const ws = vs.map((q) => [q.sw ?? cw, q.ew ?? cw]);
        if (ws.some((w) => w[0] !== ws[0][0] || w[1] !== ws[0][0])) e.widths = ws; else { delete e.widths; if (ws[0][0]) e.cw = ws[0][0]; else delete e.cw; }
      }
      if (has(43) && !e.widths) { if (n(43)) e.cw = n(43); else delete e.cw; }
      if (has(70)) { const f = Number(n(70)); e.closed = !!(f & 1); if (f & 128) e.plinegen = true; else delete e.plinegen; }
      if (!e.pts || e.pts.length < 2) err('a polyline needs at least two vertices (10 groups)');
      if (e.closed == null) e.closed = false;
      break;
    }
    case 'text': case 'attdef': {
      if (has(40)) e.h = n(40); if (has(1)) e.text = String(v(1)); if (has(50)) e.rot = n(50); if (has(41)) e.width = n(41); if (has(51)) e.oblique = n(51); if (has(7)) e.style = String(v(7));
      if (e.type === 'attdef') { if (has(2)) e.tag = String(v(2)); if (has(3)) e.prompt = String(v(3)); if (has(70)) { const f = Number(n(70)); e.invisible = !!(f & 1); e.constant = !!(f & 2); } }
      const h = has(72) ? Number(n(72)) : JUST[justOf(e)][0], vv = has(73) ? Number(n(73)) : has(74) ? Number(n(74)) : JUST[justOf(e)][1];
      const j = JUST_OF[`${h},${vv}`] || 'L';
      if (j !== justOf(e) || has(72)) { e.just = j; e.align = ALIGN[j]; }
      const p10 = has(10) ? P(10) : null, p11 = has(11) ? P(11) : null;
      if (j === 'L') { if (p10) [e.x, e.y] = p10; delete e.ax; delete e.ay; }
      else if (j === 'A' || j === 'F') { if (p10) [e.x, e.y] = p10; if (p11) [e.ax, e.ay] = p11; }
      else {
        const old = base.x != null ? [base.x, base.y] : null;
        const p11changed = p11 && !(old && Math.abs(p11[0] - old[0]) < 1e-12 && Math.abs(p11[1] - old[1]) < 1e-12) && !(p11[0] === 0 && p11[1] === 0 && p10);
        if (p11changed) [e.x, e.y] = p11; else if (p10) [e.x, e.y] = p10;
      }
      if (e.text == null) e.text = ''; if (!(e.h > 0)) e.h = 2.5;
      break;
    }
    case 'mtext': {
      if (has(10)) [e.x, e.y] = P(10); if (has(40)) e.h = n(40); if (has(41)) e.w = n(41); if (has(71)) e.attach = Number(n(71)); if (has(7)) e.style = String(v(7)); if (has(44)) e.lineSpacing = n(44);
      if (has(1) || has(3)) e.text = allGroups(al, 3).map((it) => String(it.dot)).join('') + String(has(1) ? v(1) : '');
      if (has(50)) e.rot = n(50); else if (has(11)) { const d = P(11); e.rot = Math.atan2(d[1], d[0]); }
      if (e.text == null) e.text = ''; if (!(e.h > 0)) e.h = 2.5; if (e.rot == null) e.rot = 0; if (e.w == null) e.w = 0; if (e.attach == null) e.attach = 1;
      break;
    }
    case 'insert': {
      if (has(2)) { const b = String(v(2)); if (b !== e.block && b !== e.dynBlock) { e.block = b; delete e.dynBlock; delete e.dyn; } }
      if (has(10)) [e.x, e.y] = P(10); if (has(41)) e.sx = n(41); if (has(42)) e.sy = n(42); if (has(50)) e.rot = n(50);
      if (e.sx == null) e.sx = 1; if (e.sy == null) e.sy = e.sx; if (e.rot == null) e.rot = 0;
      if (!e.block) err('an insert needs a block name (group 2)');
      break;
    }
    case 'hatch': if (has(2)) e.pattern = String(v(2)).toUpperCase(); if (has(41)) e.scale = n(41); if (has(52)) e.angle = n(52); break;
    case 'dim': if (has(1)) { const t = String(v(1)); if (t === '' || t === '<>') delete e.text; else e.text = t; } if (has(13)) e.p1 = P(13); if (has(14)) e.p2 = P(14); if (has(10)) e.p3 = P(10); if (has(3)) e.style = String(v(3)); break;
    case 'solid': case 'wipeout': { const pts = [10, 11, 12, 13].filter(has).map(P); if (pts.length >= 3) e.pts = pts; break; }
    default: break;
  }
  return e;
}

/** Apply a DXF-style list to one attribute of an insert (entmod of an ATTRIB). */
export function attribFromDxf(al, a) {
  const r = { ...a }; const has = (c) => grp(al, c) !== undefined;
  if (has(1)) r.value = String(grp(al, 1)); if (has(2)) r.tag = String(grp(al, 2));
  if (has(10)) { const p = grp(al, 10); r.x = p[0]; r.y = p[1]; }
  if (has(40)) r.h = num(grp(al, 40)); if (has(50)) r.rot = num(grp(al, 50)); if (has(8)) r.layer = String(grp(al, 8)); if (has(62)) r.color = Number(num(grp(al, 62)));
  if (has(70)) r.invisible = !!(Number(num(grp(al, 70))) & 1);
  return r;
}

// ------------------------------------------------------------------ selection filters
const REL = { '=': (a, b) => a === b, '/=': (a, b) => a !== b, '!=': (a, b) => a !== b, '<': (a, b) => a < b, '>': (a, b) => a > b, '<=': (a, b) => a <= b, '>=': (a, b) => a >= b, '*': () => true };

function testGroup(al, it, op) {
  const code = num(it[0]);
  const want = isPointGroup(it) ? it.slice(1).map(num) : it.dot !== undefined ? it.dot : it.slice(1);
  let have = grp(al, code);
  if (have === undefined && code === 62) have = 256n; // ByLayer has no 62 group
  if (have === undefined && code === 6) have = 'BYLAYER';
  if (have === undefined) return op === '/=' || op === '!=';
  if (isStr(want)) {
    if (!isStr(have)) return false;
    const ok = wcmatch(have.toUpperCase(), want.toUpperCase());
    return op === '/=' || op === '!=' ? !ok : ok;
  }
  if (Array.isArray(want)) { // points: one operator per coordinate ("<,>,*")
    const h = Array.isArray(have) ? have : [];
    const ops = String(op || '=').split(',').map((s) => s.trim());
    return want.slice(0, 2).every((w, i) => { const f = REL[ops[Math.min(i, ops.length - 1)]] || REL['=']; return f(Math.round((num(h[i]) ?? 0) * 1e9) / 1e9, Math.round(w * 1e9) / 1e9); });
  }
  if (isNum(want)) {
    if (!isNum(have)) return false;
    if (op === '&') return (BigInt(num(have)) & BigInt(num(want))) !== 0n;
    if (op === '&=') return (BigInt(num(have)) & BigInt(num(want))) === BigInt(num(want));
    const f = REL[op || '='] || REL['=']; return f(num(have), num(want));
  }
  return equal(have, want);
}

/** Does an object's list pass a filter list ((0 . "LINE") (8 . "Walls") (-4 . "<OR") … (-4 . "OR>"))? */
export function passes(al, filter) {
  const f = items(filter); let i = 0;
  const seq = (end) => { // → array of results until the closing operator
    const res = [];
    while (i < f.length) {
      const it = f[i];
      if (!isCons(it)) { i++; continue; }
      const code = num(it[0]);
      if (code === -4) {
        const op = String(it.dot).toUpperCase().trim();
        if (op.endsWith('>') && op.length > 1 && /^[A-Z]+>$/.test(op)) { i++; if (end && op !== `${end}>`) err(`filter group ${end} is closed by ${op}`); return res; }
        if (op.startsWith('<') && /^<[A-Z]+$/.test(op)) {
          i++; const kind = op.slice(1); const inner = seq(kind);
          res.push(kind === 'AND' ? inner.every(Boolean) : kind === 'OR' ? inner.some(Boolean) : kind === 'NOT' ? !inner[0] : kind === 'XOR' ? inner.filter(Boolean).length === 1 : err(`unknown filter group ${op}`));
          continue;
        }
        i++; const next = f[i++]; if (!next) err('a filter operator needs a group after it');
        res.push(testGroup(al, next, op));
        continue;
      }
      i++; res.push(testGroup(al, it, null));
    }
    if (end) err(`filter group <${end} is not closed`);
    return res;
  };
  return seq(null).every(Boolean);
}

export { sym, Ename, toPt, P3 };
