// 2DCAD LISP — the host: how LISP reaches the drawing, the command line and the running command.
import { sym, Ename, PickSet, LispError, isNum, isStr, isCons, num, list, items, int, toPt } from './types.js';
import { show } from './reader.js';
import { toDxf, attribToDxf, fromDxf, attribFromDxf, grp, OUR_TYPES } from './entities.js';
import { toLisp, fromLisp } from './cad.js';
import * as G from '../geom.js';

const err = (m) => { throw new LispError(m); };
const g = (code, v) => { const r = [BigInt(code)]; r.dot = v; return r; };
const REQUIRED = { line: ['x1', 'y1', 'x2', 'y2'], circle: ['cx', 'cy', 'r'], arc: ['cx', 'cy', 'r', 'a1', 'a2'], point: ['x', 'y'], ellipse: ['cx', 'cy', 'mx', 'my', 'ratio'], text: ['x', 'y'], mtext: ['x', 'y'], insert: ['x', 'y', 'block'], xline: ['x', 'y', 'dx', 'dy'], ray: ['x', 'y', 'dx', 'dy'], polyline: ['pts'] };
const LOCAL_DEFAULTS = { CMDECHO: 1n, BLIPMODE: 0n, HIGHLIGHT: 1n, EXPERT: 0n, MENUECHO: 0n, NOMUTT: 0n, CMDDIA: 1n, ATTREQ: 1n, ATTDIA: 0n, OSNAPZ: 0n, ELEVATION: 0, THICKNESS: 0 };

export function makeHost(api, I) {
  const H = {
    c: null, session: null, lastPt: null, prevSS: null, tbl: {}, deleted: new Map(), remap: new Map(), blockOpen: null, local: new Map(),
    doc: () => (typeof api.getDoc === 'function' ? api.getDoc() : api.doc),
    ctx() { if (!H.c) err('this needs a running command (type it at the Command prompt or run it from a command)'); return H.c; },
    print: (line) => (api.echo ? api.echo(line) : H.c && H.c.msg ? H.c.msg(line) : undefined),
    alert: (t) => (api.alert ? api.alert(t) : H.print(t)),
    resolve: (nm) => (api.resolveCommand ? api.resolveCommand(nm) : (api.cmds && api.cmds[nm] ? nm : null)),
    commandFn: (nm) => (api.commandFn ? api.commandFn(nm) : api.cmds ? api.cmds[nm] : null),
    cmdecho: () => { const v = H.getvar('CMDECHO'); return v !== null && num(v) !== 0; },
  };

  // ---------------------------------------------------------------- objects
  const idOf = (id) => { let k = String(id), n = 0; while (H.remap.has(k) && n++ < 50) k = H.remap.get(k); return k; };
  H.byId = (id) => { const k = idOf(id); if (H.c && H.c.get) { const e = H.c.get(k); if (e) return e; } return (H.doc().ents || []).find((e) => String(e.id) === k) || null; };
  H.ent = (en) => {
    if (!(en instanceof Ename)) return null;
    const s = String(en.id);
    if (s.startsWith('blk:')) { const m = /^blk:(.*):(\d+)$/.exec(s); const b = m && H.doc().blocks && H.doc().blocks[m[1]]; return b && b.ents ? b.ents[+m[2]] || null : null; }
    if (s.startsWith('tbl:')) return null;
    return H.byId(s);
  };
  H.ename = (e) => new Ename(String(e.id));
  H.lastEnt = () => { const es = H.doc().ents || []; return es.length ? es[es.length - 1] : null; };
  const selectable = (e) => (api.isSelectable ? api.isSelectable(e) : true);
  H.allIds = (onlySelectable) => (H.doc().ents || []).filter((e) => !onlySelectable || selectable(e)).map((e) => e.id);
  H.prevIds = () => (H.prevSS ? H.prevSS.ids.slice() : []);
  H.implied = () => (api.sel ? [...api.sel].filter((id) => H.byId(id)) : []);
  H.setSelection = (ids) => { if (!api.sel) return; api.sel.clear(); for (const id of ids) if (H.byId(id)) api.sel.add(id); if (api.selChanged) api.selChanged(); };
  const bboxOf = (e) => { try { return H.c && H.c.bbox ? H.c.bbox(e) : G.bbox(e, H.doc()); } catch { return null; } };
  const tol = () => (H.c && H.c.pickTol ? H.c.pickTol() : api.pickTol ? api.pickTol() : 0.5);
  H.pickAt = (p, types) => {
    if (!types && api.pickAt) { const e = api.pickAt(p); if (e) return e; }
    const t = tol(); let best = null, bd = Infinity;
    for (const e of H.doc().ents || []) {
      if (types && !types.includes(e.type)) continue;
      if (!selectable(e)) continue;
      const b = bboxOf(e); if (b && (p[0] < b[0] - t || p[0] > b[2] + t || p[1] < b[1] - t || p[1] > b[3] + t)) continue;
      let d; try { d = G.dist(e, p, H.doc()); } catch { continue; }
      if (d <= t && d < bd) { bd = d; best = e; }
    }
    return best;
  };
  H.pointOn = (e) => {
    try { const s = G.snapPoints(e, H.doc()); const q = s.mid[0] || s.end[0] || s.ins[0] || s.quad[0] || s.node[0]; if (q) return q; } catch { /* */ }
    const b = bboxOf(e); if (!b) return [0, 0];
    try { return G.nearest(e, [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], H.doc()); } catch { return [b[0], b[1]]; }
  };
  H.boxIds = (a, b, mode) => {
    const r = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
    if (mode === 'crossing' && H.c && H.c.crossing) return H.c.crossing(r);
    return (H.doc().ents || []).filter((e) => {
      if (!selectable(e)) return false;
      const q = bboxOf(e); if (!q) return false;
      if (mode === 'window') return q[0] >= r[0] - 1e-9 && q[1] >= r[1] - 1e-9 && q[2] <= r[2] + 1e-9 && q[3] <= r[3] + 1e-9;
      if (q[2] < r[0] || q[0] > r[2] || q[3] < r[1] || q[1] > r[3]) return false;
      if (q[0] >= r[0] && q[1] >= r[1] && q[2] <= r[2] && q[3] <= r[3]) return true;
      const border = { type: 'polyline', closed: true, pts: [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]] };
      try { return G.intersect(e, border, H.doc()).length > 0; } catch { return true; }
    }).map((e) => e.id);
  };
  const inPoly = (pts, p) => { let ins = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) ins = !ins; } return ins; };
  H.polyIds = (pts, mode) => {
    if (pts.length < 2) return [];
    const shape = { type: 'polyline', closed: mode !== 'fence', pts: pts.map((p) => [p[0], p[1]]) };
    return (H.doc().ents || []).filter((e) => {
      if (!selectable(e)) return false;
      const q = bboxOf(e); if (!q) return false;
      const corners = [[q[0], q[1]], [q[2], q[1]], [q[2], q[3]], [q[0], q[3]]];
      const inside = mode !== 'fence' && corners.every((c) => inPoly(pts, c));
      if (mode === 'window') return inside;
      if (inside) return true;
      try { return G.intersect(e, shape, H.doc()).length > 0; } catch { return false; }
    }).map((e) => e.id);
  };
  H.osnap = (p, modes) => {
    const t = tol() * 2.5; let best = null, bd = Infinity;
    const near = (H.doc().ents || []).filter((e) => { const b = bboxOf(e); return !b || !(p[0] < b[0] - t || p[0] > b[2] + t || p[1] < b[1] - t || p[1] > b[3] + t); });
    const take = (q) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d <= t && d < bd) { bd = d; best = [q[0], q[1]]; } };
    for (const e of near) {
      let s = null; try { s = G.snapPoints(e, H.doc()); } catch { continue; }
      for (const m of modes) {
        if (m === 'nea') { try { take(G.nearest(e, p, H.doc())); } catch { /* */ } continue; }
        if (m === 'int') { for (const f of near) if (f !== e) { try { for (const q of G.intersect(e, f, H.doc())) take(q); } catch { /* */ } } continue; }
        for (const q of s[m] || []) take(q);
      }
    }
    return best;
  };

  // ---------------------------------------------------------------- changes (need a running command)
  const ensureLayer = (name) => {
    if (name == null) return;
    const d = H.doc(); if ((d.layers || []).some((l) => l.name === name)) return;
    const hit = (d.layers || []).find((l) => l.name.toLowerCase() === String(name).toLowerCase()); if (hit) return hit.name;
    H.ctx().editDoc((doc) => { doc.layers = [...doc.layers, { name: String(name), color: 7, visible: true, locked: false }]; });
    return undefined;
  };
  const fixLayer = (e) => { if (e.layer == null) return e; const nm = ensureLayer(e.layer); if (nm) e.layer = nm; return e; };

  H.entget = (en) => {
    const s = String(en.id);
    if (s.startsWith('tbl:')) { const [, t, ...rest] = s.split(':'); const r = H.tblRecord(t, rest.join(':')); return r ? list([g(-1, en), ...r, g(5, s)]) : null; }
    const e = H.ent(en); if (!e) return null;
    if (typeof en.sub === 'number') { if (!e.attribs || !e.attribs[en.sub]) return null; return attribToDxf(e, en.sub, en); }
    if (en.sub === 'seqend') return list([g(-1, en), g(0, 'SEQEND'), g(5, `${e.id}.end`), g(8, e.layer || '0'), g(-2, new Ename(String(e.id)))]);
    const d = H.doc();
    let al = toDxf(s.startsWith('blk:') ? e : e, en, d);
    if (e.type === 'dim') { try { const m = G.measure(e); al = al.concat([g(42, m)]); } catch { /* */ } }
    return al;
  };
  H.entnext = (en) => {
    const es = H.doc().ents || [];
    if (en === null) return es.length ? H.ename(es[0]) : null;
    if (!(en instanceof Ename)) err(`entnext needs an entity name, not ${show(en)}`);
    const s = String(en.id);
    if (s.startsWith('blk:')) { const m = /^blk:(.*):(\d+)$/.exec(s); const b = m && H.doc().blocks[m[1]]; return b && b.ents && b.ents[+m[2] + 1] ? new Ename(`blk:${m[1]}:${+m[2] + 1}`) : null; }
    const e = H.ent(en); if (!e) return null;
    if (typeof en.sub === 'number') return e.attribs && en.sub + 1 < e.attribs.length ? new Ename(String(e.id), en.sub + 1) : new Ename(String(e.id), 'seqend');
    if (en.sub !== 'seqend' && e.type === 'insert' && e.attribs && e.attribs.length) return new Ename(String(e.id), 0);
    const i = es.indexOf(e); return i >= 0 && i + 1 < es.length ? H.ename(es[i + 1]) : null;
  };
  H.entmod = (al) => {
    const en = grp(al, -1); if (!(en instanceof Ename)) err('entmod needs a list that starts with (-1 . <entity name>)');
    const s = String(en.id), c = H.ctx();
    if (s.startsWith('tbl:')) { const [, t, ...rest] = s.split(':'); H.tblModify(t, rest.join(':'), al); return al; }
    const e = H.ent(en); if (!e) err('entmod: that object has been deleted');
    if (typeof en.sub === 'number') { const atts = e.attribs.slice(); atts[en.sub] = attribFromDxf(al, atts[en.sub]); c.update({ ...e, attribs: atts }); return al; }
    const t = grp(al, 0); if (t !== undefined && OUR_TYPES[String(t).toUpperCase()] && OUR_TYPES[String(t).toUpperCase()] !== e.type) err(`entmod can't change a ${e.type} into a ${String(t).toLowerCase()}`);
    const n = fixLayer(fromDxf(al, e));
    if (s.startsWith('blk:')) { const m = /^blk:(.*):(\d+)$/.exec(s); const b = H.doc().blocks[m[1]]; const ents = b.ents.slice(); ents[+m[2]] = n; c.setBlock(m[1], { ...b, ents }); return al; }
    c.update({ ...n, id: e.id });
    return al;
  };
  H.entmake = (al, wantName) => {
    const c = H.ctx();
    const t = String(grp(al, 0) ?? '').toUpperCase();
    if (!t) err('entmake needs the object type as (0 . "TYPE")');
    if (t === 'BLOCK') { const name = grp(al, 2); if (!isStr(name)) err('entmake BLOCK needs a name (2 . "NAME")'); H.blockOpen = { name, base: grp(al, 10) || [0, 0], ents: [] }; return wantName ? null : al; }
    if (t === 'ENDBLK') { const b = H.blockOpen; if (!b) err('ENDBLK without a BLOCK'); H.blockOpen = null; c.setBlock(b.name, { base: [b.base[0], b.base[1]], ents: b.ents }); return wantName ? null : b.name; }
    if (t === 'LAYER') {
      const name = String(grp(al, 2) ?? ''); if (!name) err('entmake LAYER needs a name (2 . "NAME")');
      const col = grp(al, 62); const flags = Number(num(grp(al, 70) ?? 0n));
      c.editDoc((d) => { if (d.layers.some((l) => l.name.toLowerCase() === name.toLowerCase())) return; const L = { name, color: col != null ? Math.abs(Number(num(col))) || 7 : 7, visible: !(col != null && num(col) < 0), locked: !!(flags & 4) }; if (flags & 1) L.frozen = true; const lt = grp(al, 6); if (isStr(lt) && !/^continuous$/i.test(lt)) L.ltype = lt; d.layers = [...d.layers, L]; });
      return wantName ? new Ename(`tbl:LAYER:${name}`) : al;
    }
    const type = OUR_TYPES[t]; if (!type) err(`entmake can't make a ${t} object`);
    if (t === 'POLYLINE' && !items(al).some((it) => isCons(it) && num(it[0]) === 10)) err('entmake: make old-style POLYLINE/VERTEX objects as one LWPOLYLINE instead');
    const e = fixLayer(fromDxf(al, { type }));
    for (const k of REQUIRED[type] || []) if (e[k] == null || (typeof e[k] === 'number' && !isFinite(e[k]))) err(`entmake ${t}: a required group is missing`);
    if (type === 'insert' && !(H.doc().blocks || {})[e.block]) err(`entmake INSERT: there is no block named "${e.block}"`);
    if (H.blockOpen) { H.blockOpen.ents.push({ ...e, id: G.newId(), layer: e.layer ?? '0', color: e.color ?? 256 }); return wantName ? null : al; }
    const made = c.add(e);
    return wantName ? H.ename(made) : al;
  };
  H.entdel = (en) => {
    const c = H.ctx(); const k = idOf(en.id);
    const e = H.byId(k);
    if (e) { H.deleted.set(k, e); c.remove([e.id]); return en; }
    const old = H.deleted.get(k); if (!old) return null;
    H.deleted.delete(k); const back = c.add({ ...old, id: old.id }); if (String(back.id) !== k) H.remap.set(k, String(back.id));
    return en;
  };

  // ---------------------------------------------------------------- symbol tables
  const TABLES = {
    LAYER: () => (H.doc().layers || []).map((l) => l.name),
    BLOCK: () => Object.keys(H.doc().blocks || {}).filter((n) => !n.startsWith('*')),
    LTYPE: () => { const s = new Set(['ByBlock', 'ByLayer', 'Continuous', ...Object.keys(H.doc().linetypes || {})]); return [...s]; },
    STYLE: () => [...new Set(['Standard', ...Object.keys(H.doc().textStyles || {})])],
    DIMSTYLE: () => [...new Set(['Standard', ...Object.keys(H.doc().dimStyles || {})])],
    VIEW: () => (H.doc().views || []).map((v) => v.name).filter(Boolean),
    UCS: () => (H.doc().ucsList || H.doc().namedUcs || []).map((v) => v.name).filter(Boolean),
    APPID: () => ['ACAD'], VPORT: () => ['*Active'],
  };
  const tname = (t) => { const k = String(t).toUpperCase(); if (!TABLES[k]) err(`there is no symbol table named "${t}"`); return k; };
  H.tblName = (t, n) => { const k = tname(t); const hit = TABLES[k]().find((x) => x.toLowerCase() === String(n).toLowerCase()); return hit ?? String(n); };
  H.tblRecord = (t, name) => {
    const d = H.doc();
    switch (t) {
      case 'LAYER': { const L = (d.layers || []).find((l) => l.name.toLowerCase() === name.toLowerCase()); if (!L) return null; const col = BigInt(L.color || 7) * (L.visible === false ? -1n : 1n);
        return [g(0, 'LAYER'), g(2, L.name), g(70, BigInt((L.frozen ? 1 : 0) | (L.locked ? 4 : 0))), g(62, col), g(6, L.ltype || 'Continuous'), g(290, L.plot === false ? 0n : 1n), g(370, BigInt(L.lw ?? -3))]; }
      case 'BLOCK': { const n = Object.keys(d.blocks || {}).find((k) => k.toLowerCase() === name.toLowerCase()); if (!n) return null; const b = d.blocks[n];
        const r = [g(0, 'BLOCK'), g(2, n), g(70, BigInt((b.xref ? 4 : 0) | ((b.ents || []).some((e) => e.type === 'attdef') ? 2 : 0))), [10n, Number(b.base ? b.base[0] : 0), Number(b.base ? b.base[1] : 0), 0]];
        if (b.ents && b.ents.length) r.push(g(-2, new Ename(`blk:${n}:0`)));
        return r; }
      case 'LTYPE': { const n = TABLES.LTYPE().find((k) => k.toLowerCase() === name.toLowerCase()); if (!n) return null; const lt = (d.linetypes || {})[n] || {}; return [g(0, 'LTYPE'), g(2, n), g(70, 0n), g(3, lt.desc || (n === 'Continuous' ? 'Solid line' : '')), g(73, BigInt((lt.pattern || []).length))]; }
      case 'STYLE': { const n = TABLES.STYLE().find((k) => k.toLowerCase() === name.toLowerCase()); if (!n) return null; const st = (d.textStyles || {})[n] || {}; return [g(0, 'STYLE'), g(2, n), g(70, 0n), g(40, Number(st.height || 0)), g(41, Number(st.width || 1)), g(50, Number(st.oblique || 0)), g(3, String(st.font || 'sans'))]; }
      default: { const n = (TABLES[t] ? TABLES[t]() : []).find((k) => k.toLowerCase() === name.toLowerCase()); return n ? [g(0, t), g(2, n), g(70, 0n)] : null; }
    }
  };
  H.tblsearch = (t, name, setnext) => {
    const k = tname(t); const r = H.tblRecord(k, String(name)); if (!r) return null;
    if (setnext) { const names = TABLES[k](); H.tbl[k] = names.findIndex((x) => x.toLowerCase() === String(name).toLowerCase()) + 1; }
    return list(r);
  };
  H.tblnext = (t, rewind) => {
    const k = tname(t); if (rewind || H.tbl[k] == null) H.tbl[k] = 0;
    const names = TABLES[k](); const i = H.tbl[k];
    if (i >= names.length) return null;
    H.tbl[k] = i + 1;
    return list(H.tblRecord(k, names[i]));
  };
  H.tblModify = (t, name, al) => {
    if (t !== 'LAYER') err(`entmod can change layer records, not ${t} records`);
    const c = H.ctx();
    c.editDoc((d) => {
      const L0 = d.layers.find((l) => l.name.toLowerCase() === name.toLowerCase()); if (!L0) err(`there is no layer "${name}"`);
      const L = { ...L0 };
      const col = grp(al, 62); if (col !== undefined) { L.color = Math.abs(Number(num(col))) || 7; L.visible = num(col) >= 0; }
      const f = grp(al, 70); if (f !== undefined) { const b = Number(num(f)); L.locked = !!(b & 4); if (b & 1) L.frozen = true; else delete L.frozen; }
      const lt = grp(al, 6); if (isStr(lt)) { if (/^continuous$/i.test(lt)) delete L.ltype; else L.ltype = lt; }
      const lw = grp(al, 370); if (lw !== undefined) L.lw = Number(num(lw));
      const nn = grp(al, 2); if (isStr(nn) && nn !== L.name && L.name !== '0') { const old = L.name; L.name = nn; d.ents = d.ents.map((e) => (e.layer === old ? { ...e, layer: nn } : e)); if (d.current === old) d.current = nn; }
      d.layers = d.layers.map((l) => (l === L0 ? L : l));
    });
  };

  // ---------------------------------------------------------------- system variables
  const special = (n) => {
    switch (n) {
      case 'LASTPOINT': return H.lastPt ? [H.lastPt[0], H.lastPt[1], 0] : [0, 0, 0];
      case 'DWGNAME': { const f = api.fileName ? (typeof api.fileName === 'function' ? api.fileName() : api.fileName) : null; return f || 'Drawing1.2dcad'; }
      case 'DWGPREFIX': return '';
      case 'CDATE': { const d = new Date(); const p = (x, k = 2) => String(x).padStart(k, '0'); return parseFloat(`${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}${p(Math.floor(d.getMilliseconds() / 10))}`); }
      case 'DATE': return Date.now() / 86400000 + 2440587.5;
      case 'MILLISECS': return int(Date.now() % 2147483647);
      case 'CMDACTIVE': return H.session ? 1n | 4n : H.c ? 4n : 0n;
      case 'CMDNAMES': return H.session ? H.session.name : '';
      case 'ACADVER': case 'PRODUCT': case 'PROGRAM': return '2DCAD';
      case 'PLATFORM': return 'Browser';
      case 'LOGINNAME': return 'user';
      case 'CLAYER': return H.doc().current || '0';
      default: return undefined;
    }
  };
  H.getvar = (name) => {
    const n = String(name).toUpperCase();
    if (H.local.has(n) && n !== 'CLAYER') return H.local.get(n);
    let v; try { v = api.getVar ? api.getVar(n) : undefined; } catch { v = undefined; }
    if (v !== undefined && v !== null) return toLisp(v, n);
    const s = special(n); if (s !== undefined) return s;
    if (n in LOCAL_DEFAULTS) return LOCAL_DEFAULTS[n];
    return null;
  };
  H.setvar = (name, val) => {
    const n = String(name).toUpperCase();
    const v = fromLisp(val);
    let known = false;
    if (api.setVar) {
      try { api.setVar(n, v); known = true; }
      catch (e) { if (!/unknown variable/i.test(String(e && e.message))) err(`setvar ${n}: ${e && e.message ? e.message : e}`); }
    }
    if (!known) {
      if (['LASTPOINT'].includes(n)) { const p = toPt(val); if (p) H.lastPt = p; return val; }
      if (special(n) !== undefined && !(n in LOCAL_DEFAULTS)) err(`setvar: ${n} can't be changed`);
      H.local.set(n, isNum(val) || isStr(val) || Array.isArray(val) ? val : null);
    } else H.local.delete(n);
    return val;
  };
  H.unitFactor = (from, to) => {
    const U = { mm: 1, millimeter: 1, millimeters: 1, cm: 10, centimeter: 10, m: 1000, meter: 1000, meters: 1000, km: 1e6, inch: 25.4, inches: 25.4, in: 25.4, foot: 304.8, feet: 304.8, ft: 304.8, yard: 914.4, yd: 914.4, mile: 1609344, degree: Math.PI / 180, degrees: Math.PI / 180, radian: 1, radians: 1 };
    const a = U[String(from).toLowerCase()], b = U[String(to).toLowerCase()]; return a && b ? a / b : null;
  };
  void sym; void PickSet; void int;
  return H;
}
