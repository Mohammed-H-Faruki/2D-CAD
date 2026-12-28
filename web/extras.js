// 2DCAD — more drafting commands: groups, tables, points, DIVIDE / MEASURE, construction lines, donuts,
// revision clouds, splines, LENGTHEN, OVERKILL and the parametric constraints. Adds to CMDS and the command list.
import * as R17 from './r17lib.js';
import * as X20 from './r20lib.js';
import * as G from './geom.js';
import * as P from './cmdparse.js';
import { CMDS } from './commands.js';
import * as TB from './table.js';
import * as CV from './curves.js';
import * as K from './constraints.js';
import * as GP from './groups.js';

const { fmt, deg } = P;
const hyp = Math.hypot;
const CURVES = ['line', 'circle', 'arc', 'polyline', 'ellipse'];
const L = (p, q) => ({ type: 'line', x1: p[0], y1: p[1], x2: q[0], y2: q[1] });
const isPt = (v) => Array.isArray(v) && typeof v[0] === 'number';

async function askInt(c, prompt, def, lo, hi) {
  for (;;) {
    const v = await c.string(`${prompt} <${def}>:`, { default: String(def) });
    if (v === null || v === undefined) return null;
    const n = parseInt(v, 10);
    if (Number.isInteger(n) && n >= lo && n <= hi) return n;
    c.msg(`Enter a whole number from ${lo} to ${hi}.`);
  }
}
async function askNum(c, prompt, def) {
  for (;;) {
    const v = await c.string(`${prompt} <${fmt(def)}>:`, { default: String(def) });
    if (v === null || v === undefined) return null;
    const n = parseFloat(v);
    if (Number.isFinite(n)) return n;
    c.msg('Requires a number.');
  }
}
const groupsOf = (c) => c.doc.groups || [];
const setGroups = (c, gs) => c.editDoc((d) => { if (gs.length) d.groups = gs; else delete d.groups; });

export const EXTRA_CMDS = {
  // ---------------------------------------------------------------- groups
  async GROUP(c) {
    let name = null, desc = '';
    let ids = null;
    for (;;) {
      const v = await c.select('Select objects or [Name/Description]:', { keywords: ['Name', 'Description'], noGroups: false });
      if (v === 'Name') {
        const s = await c.string('Enter a group name or [?]:', {});
        if (s === null || s === undefined) return;
        if (s.trim() === '?') { for (const g of groupsOf(c)) c.msg(`  ${g.name.padEnd(16)} ${g.ids.length} object(s)${g.desc ? '  ' + g.desc : ''}`); continue; }
        const n = s.trim();
        if (!n) continue;
        if (!GP.validName(n)) { c.msg('Group names use letters, digits, spaces, - and _ only.'); continue; }
        if (GP.findGroup(c.doc, n)) { c.msg(`Group "${n}" already exists.`); continue; }
        name = n; continue;
      }
      if (v === 'Description') { const s = await c.string('Enter group description:', { spaces: true }); if (s === null || s === undefined) return; desc = s; continue; }
      ids = v; break;
    }
    if (!ids || !ids.length) { c.msg('Nothing selected.'); return; }
    const gs = groupsOf(c).slice();
    const g = { name: name || GP.anonName(c.doc), ids: [...new Set(ids)], ...(desc ? { desc } : {}), ...(name ? {} : { unnamed: true }) };
    gs.push(g); setGroups(c, gs);
    c.msg(`Group "${g.name}" has been created with ${g.ids.length} object(s).`);
    c.clearSel();
  },

  async UNGROUP(c) {
    const v = await c.select('Select group or [Name]:', { keywords: ['Name'], noGroups: false });
    let targets = [];
    if (v === 'Name') {
      const s = await c.string('Enter a group name or [?]:', {}); if (!s) return;
      if (s.trim() === '?') { for (const g of groupsOf(c)) c.msg(`  ${g.name}`); return; }
      const g = GP.findGroup(c.doc, s.trim()); if (!g) { c.msg(`Group "${s.trim()}" not found.`); return; }
      targets = [g];
    } else if (Array.isArray(v)) targets = GP.groupsContaining(c.doc, v);
    if (!targets.length) { c.msg('No group in the selection.'); c.clearSel(); return; }
    const drop = new Set(targets.map((g) => g.name));
    setGroups(c, groupsOf(c).filter((g) => !drop.has(g.name)));
    c.msg(targets.length === 1 ? `Group "${targets[0].name}" has been exploded.` : `${targets.length} groups have been exploded.`);
    c.clearSel();
  },

  async GROUPEDIT(c) {
    const pk = await c.entity('Select group or [Name]:', { keywords: ['Name'] });
    if (!pk) return;
    let g;
    if (pk === 'Name') { const s = await c.string('Enter a group name:', {}); if (!s) return; g = GP.findGroup(c.doc, s.trim()); }
    else g = GP.groupsContaining(c.doc, [pk.ent.id])[0];
    if (!g) { c.msg('That object is not in a group.'); return; }
    for (;;) {
      const live = GP.findGroup(c.doc, g.name) || g;
      c.msg(`Group "${live.name}": ${live.ids.length} object(s).`);
      const k = await c.keyword('Enter an option [Add objects/Remove objects/REName] <exit>:', ['Add objects', 'Remove objects', 'REName'], null);
      if (!k) return;
      if (k === 'REName') {
        const s = await c.string(`Enter new name for group or [?] <${live.name}>:`, { default: live.name });
        if (!s || s.trim() === live.name) continue;
        if (!GP.validName(s.trim()) || GP.findGroup(c.doc, s.trim())) { c.msg('That name is in use or not allowed.'); continue; }
        setGroups(c, groupsOf(c).map((x) => (x.name === live.name ? (({ unnamed, ...rest }) => ({ ...rest, name: s.trim() }))(x) : x)));
        g = { ...live, name: s.trim() }; continue;
      }
      const ids = await c.select(k === 'Add objects' ? 'Select objects to add to group:' : 'Remove objects from group:', { noGroups: true });
      if (!ids || !ids.length) continue;
      const set = new Set(live.ids);
      let n = 0;
      for (const id of ids) { if (k === 'Add objects' ? !set.has(id) : set.has(id)) { n++; if (k === 'Add objects') set.add(id); else set.delete(id); } }
      setGroups(c, groupsOf(c).map((x) => (x.name === live.name ? { ...x, ids: [...set] } : x)).filter((x) => x.ids.length));
      c.msg(`${n} object(s) ${k === 'Add objects' ? 'added to' : 'removed from'} the group.`);
      c.clearSel();
      if (!set.size) { c.msg('The group is empty and has been removed.'); return; }
    }
  },

  // ---------------------------------------------------------------- tables
  async TABLE(c) {
    const st = c.st;
    let cols = st.tbCols || 5, rows = st.tbRows || 1, colW = st.tbColW || 25, rowH = st.tbRowH || 8;
    let title = st.tbTitle !== false, header = st.tbHeader !== false;
    const style = c.doc.ctablestyle;
    c.msg(`Current table style: ${TB.tableStyleOf(c.doc, style).name}   Columns: ${cols}   Data rows: ${rows}   Column width: ${fmt(colW)}   Row height: ${fmt(rowH)}`);
    let p;
    for (;;) {
      const mk = (q) => { const t = TB.makeTable({ x: q[0], y: q[1], rows, cols, rowH, colW, title, header, style }); return [{ ...t, id: 'tbprev' }]; };
      p = await c.point('Specify insertion point or [Columns/Rows/column Width/row Height/Title/HEader]', { keywords: ['Columns', 'Rows', 'column Width', 'row Height', 'Title', 'HEader'], rubber: false, preview: mk });
      if (p === null || p === undefined) return;
      if (p === 'Columns') { const v = await askInt(c, 'Enter number of columns', cols, 1, 200); if (v) cols = v; continue; }
      if (p === 'Rows') { const v = await askInt(c, 'Enter number of data rows', rows, 1, 1000); if (v) rows = v; continue; }
      if (p === 'column Width') { const v = await c.dist(`Specify column width <${fmt(colW)}>`, { default: colW }); if (v > 0) colW = v; continue; }
      if (p === 'row Height') { const v = await c.dist(`Specify row height <${fmt(rowH)}>`, { default: rowH }); if (v > 0) rowH = v; continue; }
      if (p === 'Title') { const k = await c.keyword(`Title row? [Yes/No] <${title ? 'Yes' : 'No'}>:`, ['Yes', 'No'], title ? 'Yes' : 'No'); if (k) title = k === 'Yes'; continue; }
      if (p === 'HEader') { const k = await c.keyword(`Header row? [Yes/No] <${header ? 'Yes' : 'No'}>:`, ['Yes', 'No'], header ? 'Yes' : 'No'); if (k) header = k === 'Yes'; continue; }
      if (isPt(p)) break;
    }
    Object.assign(st, { tbCols: cols, tbRows: rows, tbColW: colW, tbRowH: rowH, tbTitle: title, tbHeader: header });
    const t = c.add(TB.makeTable({ x: p[0], y: p[1], rows, cols, rowH, colW, title, header, style }));
    c.msg(`Table placed: ${t.rows.length} rows by ${t.cols.length} columns. Double-click a cell to type in it.`);
    // fill the cells in reading order, as the in-place editor does; Enter on an empty line stops
    for (let r = 0; r < t.rows.length; r++) {
      for (let col = 0; col < t.cols.length; col++) {
        const cur = c.get(t.id); if (!cur) return;
        const m = TB.spanOf(cur, r, col); if (m[0] !== r || m[1] !== col) continue;
        const v = await c.string(`Cell ${r + 1},${col + 1} (${TB.rowKind(cur, r)}) text, or Enter to finish:`, { spaces: true });
        if (v === null || v === undefined || v === '') return;
        c.update(TB.fitRows(TB.setCell(cur, r, col, { text: v }), c.doc));
      }
    }
  },

  async TABLEDIT(c) {
    const pk = await c.entity('Select a table cell:', { types: ['table'] });
    if (!pk || typeof pk === 'string') return;
    const id = pk.ent.id;
    let cell = TB.cellAt(pk.ent, pk.pt);
    if (!cell) { c.msg('Pick inside the table.'); return; }
    let first = c.preset && c.preset.text ? 'Text' : null;
    for (;;) {
      const t = c.get(id); if (!t) return;
      const [r, col] = cell;
      const cur = (t.cells[r] && t.cells[r][col]) || { text: '' };
      const k = first || await c.keyword(`Cell ${r + 1},${col + 1}: "${cur.text || ''}". Enter an option [Text/Merge/Unmerge/Align/Rows/Columns/Next] <exit>:`, ['Text', 'Merge', 'Unmerge', 'Align', 'Rows', 'Columns', 'Next'], null);
      first = null;
      if (!k) return;
      if (k === 'Text') {
        const v = await c.string(`Cell text (\\P for a new line) <${cur.text || ''}>:`, { spaces: true, default: cur.text || '' });
        if (v === null || v === undefined) continue;
        c.update(TB.fitRows(TB.setCell(t, r, col, { text: v }), c.doc));
        continue;
      }
      if (k === 'Next') { const m = TB.spanOf(t, r, col); let nc = m[1] + m[3], nr = r; if (nc >= t.cols.length) { nc = 0; nr = (r + m[2]) % t.rows.length; } cell = (([a, b]) => [a, b])(TB.spanOf(t, nr, nc)); first = 'Text'; continue; }
      if (k === 'Merge') {
        const q = await c.point('Specify the opposite cell of the range to merge:');
        if (!isPt(q)) continue;
        const o = TB.cellAt(t, q); if (!o) { c.msg('That point is outside the table.'); continue; }
        const m2 = TB.spanOf(t, o[0], o[1]);
        c.update(TB.mergeCells(t, r, col, m2[0] + m2[2] - 1, m2[1] + m2[3] - 1)); continue;
      }
      if (k === 'Unmerge') { c.update(TB.unmergeCells(t, r, col)); continue; }
      if (k === 'Align') {
        const v = await c.keyword(`Cell alignment [TL/TC/TR/ML/MC/MR/BL/BC/BR] <${cur.align || 'MC'}>:`, TB.ALIGNS, cur.align || 'MC');
        if (v) c.update(TB.setCell(t, r, col, { align: v }));
        continue;
      }
      if (k === 'Rows') {
        const v = await c.keyword('Rows [Above/Below/Delete/Height]:', ['Above', 'Below', 'Delete', 'Height'], null);
        if (v === 'Above' || v === 'Below') c.update(TB.insertRow(t, r, v === 'Below'));
        else if (v === 'Delete') { if (t.rows.length > 1) { c.update(TB.deleteRow(t, r)); cell = [Math.min(r, t.rows.length - 2), col]; } }
        else if (v === 'Height') { const h = await c.dist(`Row height <${fmt(t.rows[r])}>`, { default: t.rows[r] }); if (h > 0) { const n = JSON.parse(JSON.stringify(t)); n.rows[r] = h; c.update(n); } }
        continue;
      }
      if (k === 'Columns') {
        const v = await c.keyword('Columns [Left/Right/Delete/Width]:', ['Left', 'Right', 'Delete', 'Width'], null);
        if (v === 'Left' || v === 'Right') c.update(TB.insertCol(t, col, v === 'Right'));
        else if (v === 'Delete') { if (t.cols.length > 1) { c.update(TB.deleteCol(t, col)); cell = [r, Math.min(col, t.cols.length - 2)]; } }
        else if (v === 'Width') { const w = await c.dist(`Column width <${fmt(t.cols[col])}>`, { default: t.cols[col] }); if (w > 0) { const n = JSON.parse(JSON.stringify(t)); n.cols[col] = w; c.update(n); } }
        continue;
      }
    }
  },

  async TABLESTYLE(c) {
    for (;;) {
      const cur = TB.tableStyleOf(c.doc, c.doc.ctablestyle);
      c.msg(`Current table style: ${cur.name}   Text height ${fmt(cur.textH)}, title ${fmt(cur.titleH)}, header ${fmt(cur.headerH)}, cell margin ${fmt(cur.margin)}, alignment ${cur.align}`);
      const k = await c.keyword('Enter an option [?/New/Set current/Modify] <exit>:', ['?', 'New', 'Set current', 'Modify'], null);
      if (!k) return;
      if (k === '?') { for (const n of [TB.STD, ...Object.keys(c.doc.tableStyles || {}).filter((x) => x.toUpperCase() !== TB.STD.toUpperCase())]) c.msg(`  ${n}`); continue; }
      if (k === 'Set current') {
        const s = await c.string(`Table style to make current <${cur.name}>:`, { default: cur.name }); if (!s) continue;
        const has = s.toUpperCase() === TB.STD.toUpperCase() || Object.keys(c.doc.tableStyles || {}).some((x) => x.toUpperCase() === s.toUpperCase());
        if (!has) { c.msg(`Table style "${s}" not found.`); continue; }
        c.editDoc((d) => { if (s.toUpperCase() === TB.STD.toUpperCase()) delete d.ctablestyle; else d.ctablestyle = s; });
        continue;
      }
      let name = cur.name;
      if (k === 'New') {
        const s = await c.string('Name of the new table style:', {}); if (!s || !s.trim()) continue;
        name = s.trim();
        c.editDoc((d) => { d.tableStyles = { ...(d.tableStyles || {}), [name]: { ...TB.TABLE_STYLE_DEFAULT, ...cur, name: undefined } }; delete d.tableStyles[name].name; d.ctablestyle = name; });
      }
      const st = TB.tableStyleOf(c.doc, name);
      const patch = {};
      for (const [key, label] of [['textH', 'Data text height'], ['titleH', 'Title text height'], ['headerH', 'Header text height'], ['margin', 'Cell margin']]) {
        const v = await c.dist(`${label} <${fmt(st[key])}>`, { default: st[key] });
        if (typeof v !== 'number') break;
        if (v > 0 || (key === 'margin' && v >= 0)) patch[key] = v;
      }
      const al = await c.keyword(`Data cell alignment [TL/TC/TR/ML/MC/MR/BL/BC/BR] <${st.align}>:`, TB.ALIGNS, st.align);
      if (al) patch.align = al;
      c.editDoc((d) => { const all = { ...(d.tableStyles || {}) }; const key = Object.keys(all).find((x) => x.toUpperCase() === name.toUpperCase()) || name; all[key] = { ...(all[key] || {}), ...patch }; d.tableStyles = all; });
    }
  },

  // ---------------------------------------------------------------- points, divide, measure
  async POINT(c) {
    c.msg(`Current point modes:  PDMODE=${c.doc.pdmode | 0}  PDSIZE=${X20.flin(c.doc.pdsize || 0, c.doc)}`);
    for (;;) {
      const p = await c.point('Specify a point:');
      if (!isPt(p)) return;
      c.add({ type: 'point', x: p[0], y: p[1] });
      if (!(c.preset && c.preset.multiple)) return;
    }
  },
  async PTYPE(c) {
    c.msg('Point styles: 0 dot, 1 nothing, 2 plus, 3 cross, 4 short line; add 32 for a circle, 64 for a square (e.g. 35 = cross in a circle).');
    const m = await askInt(c, 'Enter new value for PDMODE', c.doc.pdmode | 0, 0, 100);
    if (m === null) return;
    if ([0, 1, 2, 3, 4].indexOf(m & 31) < 0 || (m & ~(31 | 32 | 64))) { c.msg('Use 0-4, plus 32 and/or 64.'); return; }
    const s = await askNum(c, 'Point size (PDSIZE: 0 = 5% of the screen, below 0 = % of the screen, above 0 = drawing units)', c.doc.pdsize || 0);
    if (s === null) return;
    c.editDoc((d) => { if (m) d.pdmode = m; else delete d.pdmode; if (s) d.pdsize = s; else delete d.pdsize; });
  },
  async PDMODE(c) {
    const m = await askInt(c, 'Enter new value for PDMODE', c.doc.pdmode | 0, 0, 100); if (m === null) return;
    c.editDoc((d) => { if (m) d.pdmode = m; else delete d.pdmode; });
  },
  async PDSIZE(c) {
    const s = await askNum(c, 'Enter new value for PDSIZE', c.doc.pdsize || 0); if (s === null) return;
    c.editDoc((d) => { if (s) d.pdsize = s; else delete d.pdsize; });
  },
  DIVIDE: (c) => alongCmd(c, 'divide'),
  MEASURE: (c) => alongCmd(c, 'measure'),

  // ---------------------------------------------------------------- construction lines
  async XLINE(c) {
    const add = (p, v) => { const u = [v[0] / (hyp(v[0], v[1]) || 1), v[1] / (hyp(v[0], v[1]) || 1)]; return c.add({ type: 'xline', x: p[0], y: p[1], dx: u[0], dy: u[1] }); };
    const xl = (p, q) => ({ type: 'xline', x: p[0], y: p[1], dx: q[0] - p[0], dy: q[1] - p[1] });
    const first = await c.point('Specify a point or [Hor/Ver/Ang/Bisect/Offset]', { keywords: ['Hor', 'Ver', 'Ang', 'Bisect', 'Offset'] });
    if (!first) return;
    const fixedDir = async (v) => { for (;;) { const q = await c.point('Specify through point:', { preview: (z) => [{ type: 'xline', x: z[0], y: z[1], dx: v[0], dy: v[1] }] }); if (!isPt(q)) return; add(q, v); } };
    if (first === 'Hor') return fixedDir([1, 0]);
    if (first === 'Ver') return fixedDir([0, 1]);
    if (first === 'Ang') {
      const a = await c.angle(`Enter angle of xline <${fmt(deg(c.st.xlAng || 0))}>`, { default: c.st.xlAng || 0 });
      if (typeof a !== 'number') return; c.st.xlAng = a;
      return fixedDir([Math.cos(a), Math.sin(a)]);
    }
    if (first === 'Bisect') {
      const v = await c.point('Specify angle vertex point:'); if (!isPt(v)) return;
      const s = await c.point('Specify angle start point:', { base: v }); if (!isPt(s)) return;
      for (;;) {
        const bis = (e) => { const a1 = Math.atan2(s[1] - v[1], s[0] - v[0]), a2 = Math.atan2(e[1] - v[1], e[0] - v[0]); let d = a2 - a1; d = Math.atan2(Math.sin(d), Math.cos(d)); const m = a1 + d / 2; return [Math.cos(m), Math.sin(m)]; };
        const e = await c.point('Specify angle end point:', { base: v, preview: (z) => { const b = bis(z); return [{ type: 'xline', x: v[0], y: v[1], dx: b[0], dy: b[1] }]; } });
        if (!isPt(e)) return; add(v, bis(e));
      }
    }
    if (first === 'Offset') {
      const d = await c.dist(`Specify offset distance or [Through] <${c.st.xlOff ? fmt(c.st.xlOff) : 'Through'}>`, { keywords: ['Through'], default: c.st.xlOff || 'Through' });
      if (d === null || d === undefined) return;
      for (;;) {
        const pk = await c.entity('Select a line object:', { types: ['line', 'xline', 'ray', 'polyline'] }); if (!pk || typeof pk === 'string') return;
        const e = pk.ent;
        let a, b;
        if (e.type === 'line') { a = [e.x1, e.y1]; b = [e.x2, e.y2]; }
        else if (e.type === 'polyline') { const r = K.curveRef(e, pk.pt), s = K.segOf(e, r.seg); [a, b] = s; }
        else { a = [e.x, e.y]; b = [e.x + e.dx, e.y + e.dy]; }
        const u = [b[0] - a[0], b[1] - a[1]], Lu = hyp(u[0], u[1]) || 1, n = [-u[1] / Lu, u[0] / Lu];
        if (d === 'Through') { const q = await c.point('Specify through point:'); if (!isPt(q)) return; add(q, u); continue; }
        c.st.xlOff = d;
        const side = await c.point('Specify side to offset:'); if (!isPt(side)) return;
        const sg = Math.sign((side[0] - a[0]) * n[0] + (side[1] - a[1]) * n[1]) || 1;
        add([a[0] + n[0] * d * sg, a[1] + n[1] * d * sg], u);
      }
    }
    if (!isPt(first)) return;
    for (;;) { const q = await c.point('Specify through point:', { base: first, preview: (z) => (hyp(z[0] - first[0], z[1] - first[1]) > 1e-12 ? [xl(first, z)] : []) }); if (!isPt(q)) return; if (hyp(q[0] - first[0], q[1] - first[1]) > 1e-12) add(first, [q[0] - first[0], q[1] - first[1]]); }
  },
  async RAY(c) {
    const s = await c.point('Specify start point:'); if (!isPt(s)) return;
    for (;;) {
      const q = await c.point('Specify through point:', { base: s, preview: (z) => (hyp(z[0] - s[0], z[1] - s[1]) > 1e-12 ? [{ type: 'ray', x: s[0], y: s[1], dx: z[0] - s[0], dy: z[1] - s[1] }] : []) });
      if (!isPt(q)) return;
      const L0 = hyp(q[0] - s[0], q[1] - s[1]); if (L0 < 1e-12) continue;
      c.add({ type: 'ray', x: s[0], y: s[1], dx: (q[0] - s[0]) / L0, dy: (q[1] - s[1]) / L0 });
    }
  },

  // ---------------------------------------------------------------- donut, revcloud, spline
  async DONUT(c) {
    const din = await c.dist(`Specify inside diameter of donut <${fmt(c.st.dnIn ?? 0.5)}>`, { default: c.st.dnIn ?? 0.5 });
    if (typeof din !== 'number' || din < 0) return;
    const dout = await c.dist(`Specify outside diameter of donut <${fmt(c.st.dnOut ?? 1)}>`, { default: c.st.dnOut ?? 1 });
    if (typeof dout !== 'number' || !(dout > 0) || Math.abs(dout - din) < 1e-12) { if (typeof dout === 'number') c.msg('The two diameters must differ.'); return; }
    c.st.dnIn = din; c.st.dnOut = dout;
    for (;;) {
      const p = await c.point('Specify center of donut or <exit>:', { preview: (q) => [CV.donutEnt(q, din, dout)] });
      if (!isPt(p)) return;
      c.add(CV.donutEnt(p, din, dout));
    }
  },

  async REVCLOUD(c) {
    let arc = c.st.rcArc || 15, type = c.st.rcType || 'Rectangular', style = c.st.rcStyle || 'Normal';
    for (;;) {
      c.msg(`Minimum arc length: ${fmt(arc)}   Style: ${style}   Type: ${type}`);
      const p = await c.point(`Specify first point or [Arc length/Object/Rectangular/Polygonal/Freehand/Style] <Object>`, { keywords: ['Arc length', 'Object', 'Rectangular', 'Polygonal', 'Freehand', 'Style'], default: 'Object' });
      if (p === null || p === undefined) return;
      if (p === 'Arc length') { const v = await c.dist(`Specify minimum length of arc <${fmt(arc)}>`, { default: arc }); if (v > 0) arc = c.st.rcArc = v; continue; }
      if (p === 'Rectangular' || p === 'Polygonal' || p === 'Freehand') { type = c.st.rcType = p; continue; }
      if (p === 'Style') { const k = await c.keyword(`Select arc style [Normal/Calligraphy] <${style}>:`, ['Normal', 'Calligraphy'], style); if (k) style = c.st.rcStyle = k; continue; }
      const mk = (pts, closed) => { const q = CV.revcloudPts(pts, arc, closed); return q ? { type: 'polyline', pts: q, closed, revcloud: { arc, style } } : null; };
      if (p === 'Object') {
        const pk = await c.entity('Select object:', { types: ['polyline', 'circle', 'line', 'arc'] }); if (!pk || typeof pk === 'string') return;
        const e = pk.ent;
        const f = e.type === 'circle' ? { pts: CV.circlePts(e.cx, e.cy, e.r, Math.max(8, Math.round((2 * Math.PI * e.r) / arc))), closed: true }
          : e.type === 'polyline' ? { pts: e.pts, closed: !!e.closed } : e.type === 'line' ? { pts: [[e.x1, e.y1], [e.x2, e.y2]], closed: false }
          : { pts: (() => { const out = [], sw = ((e.a2 - e.a1) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) || 2 * Math.PI, n = Math.max(4, Math.round((sw * e.r) / arc)); for (let k = 0; k <= n; k++) out.push([e.cx + e.r * Math.cos(e.a1 + (sw * k) / n), e.cy + e.r * Math.sin(e.a1 + (sw * k) / n)]); return out; })(), closed: false };
        const n = mk(f.pts, f.closed); if (!n) { c.msg('Could not make a cloud from that object.'); return; }
        const rev = await c.keyword('Reverse direction [Yes/No] <No>:', ['Yes', 'No'], 'No');
        if (rev === 'Yes') { const q = CV.revcloudPts(f.pts, arc, f.closed, true); if (q) n.pts = q; }
        c.replace(e.id, [{ ...n, layer: e.layer, color: e.color }]);
        c.msg('Revision cloud finished.');
        return;
      }
      if (!isPt(p)) continue;
      if (type === 'Rectangular') {
        const q = await c.point('Specify opposite corner:', { base: p, rubber: false, preview: (z) => { const n = mk([p, [z[0], p[1]], z, [p[0], z[1]]], true); return n ? [n] : []; } });
        if (!isPt(q)) return;
        const n = mk([p, [q[0], p[1]], q, [p[0], q[1]]], true); if (n) c.add(n);
        c.msg('Revision cloud finished.'); return;
      }
      const pts = [p];
      for (;;) {
        const q = await c.point(type === 'Freehand' ? 'Guide crosshairs along cloud path (pick points, Enter to close)' : 'Specify next point or [Undo] (Enter to close)', {
          base: pts[pts.length - 1], keywords: pts.length > 1 ? ['Undo'] : [], preview: (z) => { const n = mk([...pts, z], true); return n ? [n] : []; },
        });
        if (q === 'Undo') { pts.pop(); continue; }
        if (!isPt(q)) break;
        pts.push(q);
      }
      if (pts.length >= 3) { const n = mk(pts, true); if (n) c.add(n); c.msg('Revision cloud finished.'); }
      else if (pts.length === 2) { const n = mk(pts, false); if (n) c.add(n); }
      return;
    }
  },

  async SPLINE(c) {
    let method = c.st.splMethod || 'Fit';
    const mk = (pts, closed) => {
      const s = method === 'CV' ? CV.splineFromCV(pts, false) : CV.splineFromFit(pts, closed);
      return s ? { type: 'polyline', ...s } : null;
    };
    for (;;) {
      c.msg(`Current settings: Method=${method}   Degree=3`);
      const p = await c.point('Specify first point or [Method/Object]', { keywords: ['Method', 'Object'] });
      if (p === null || p === undefined) return;
      if (p === 'Method') { const k = await c.keyword(`Enter spline creation method [Fit/CV] <${method}>:`, ['Fit', 'CV'], method); if (k) method = c.st.splMethod = k; continue; }
      if (p === 'Object') {
        const ids = await c.select('Select polylines to convert to splines:'); if (!ids || !ids.length) return;
        let n = 0;
        for (const id of ids) {
          const e = c.get(id); if (!e || e.type !== 'polyline' || (e.pts || []).length < 2) continue;
          const s = method === 'CV' ? CV.splineFromCV(e.pts, false) : CV.splineFromFit(e.pts, !!e.closed);
          if (s) { c.update({ ...e, ...s }); n++; }
        }
        c.msg(`${n} object(s) converted to splines.`); c.clearSel(); return;
      }
      if (!isPt(p)) continue;
      const pts = [p];
      for (;;) {
        const kws = ['Undo', ...(pts.length >= 3 ? ['Close'] : [])];
        const q = await c.point(`Enter next point or [${kws.join('/')}]`, { base: pts[pts.length - 1], keywords: kws, preview: (z) => { const n = mk([...pts, z], false); return n ? [n] : [L(pts[pts.length - 1], z)]; } });
        if (q === 'Undo') { if (pts.length > 1) pts.pop(); continue; }
        if (q === 'Close') { const n = mk(pts, true); if (n) c.add(n); return; }
        if (!isPt(q)) break;
        if (hyp(q[0] - pts[pts.length - 1][0], q[1] - pts[pts.length - 1][1]) < 1e-12) continue;
        pts.push(q);
      }
      if (pts.length >= 2) { const n = mk(pts, false); if (n) c.add(n); }
      return;
    }
  },

  // ---------------------------------------------------------------- lengthen, overkill
  async LENGTHEN(c) {
    let mode = c.st.lenMode || 'DYnamic';
    for (;;) {
      const pk = await c.entity(`Select an object to measure or [DElta/Percent/Total/DYnamic] <${mode}>:`, { types: ['line', 'arc', 'polyline', 'circle'], keywords: ['DElta', 'Percent', 'Total', 'DYnamic'] });
      if (pk === null || pk === undefined) { if (pk === null) return; }
      if (pk && typeof pk === 'object') {
        const e = pk.ent;
        c.msg(`Current length: ${R17.flen(CV.curveLength(e), c.doc)}${e.type === 'arc' ? `, included angle: ${R17.fang(CV.arcAngle(e), c.doc)}` : ''}`);
        continue;
      }
      if (!pk) return;
      mode = c.st.lenMode = pk === 'DElta' ? 'DElta' : pk;
      let value = null, angle = false;
      if (mode === 'DElta') {
        const v = await c.dist(`Enter delta length or [Angle] <${fmt(c.st.lenDelta ?? 0)}>`, { keywords: ['Angle'], default: c.st.lenDelta ?? 0 });
        if (v === 'Angle') { const a = await c.angle(`Enter delta angle <${fmt(deg(c.st.lenDA ?? 0))}>`, { default: c.st.lenDA ?? 0 }); if (typeof a !== 'number') return; value = c.st.lenDA = a; angle = true; }
        else if (typeof v === 'number') { value = c.st.lenDelta = v; } else return;
      } else if (mode === 'Percent') {
        const v = await askNum(c, 'Enter percentage length', c.st.lenPct ?? 100); if (v === null) return;
        if (!(v > 0)) { c.msg('The percentage must be greater than zero.'); continue; }
        value = c.st.lenPct = v;
      } else if (mode === 'Total') {
        const v = await c.dist(`Specify total length or [Angle] <${fmt(c.st.lenTotal ?? 1)}>`, { keywords: ['Angle'], default: c.st.lenTotal ?? 1 });
        if (v === 'Angle') { const a = await c.angle(`Specify total angle <${fmt(deg(c.st.lenTA ?? Math.PI / 3))}>`, { default: c.st.lenTA ?? Math.PI / 3 }); if (typeof a !== 'number') return; value = c.st.lenTA = a; angle = true; }
        else if (typeof v === 'number' && v > 0) value = c.st.lenTotal = v; else return;
      }
      const hist = [];
      for (;;) {
        const t = await c.entity('Select an object to change or [Undo]:', { types: ['line', 'arc', 'polyline'], keywords: hist.length ? ['Undo'] : [] });
        if (!t) return;
        if (t === 'Undo') { const h = hist.pop(); if (h) c.update(h); continue; }
        const e = t.ent;
        let n;
        if (mode === 'DYnamic') {
          const q = await c.point('Specify new end point:', { preview: (z) => { const r = CV.lengthen(e, t.pt, 'to', z); return r ? [r] : []; } });
          if (!isPt(q)) continue;
          n = CV.lengthen(e, t.pt, 'to', q);
        } else n = CV.lengthen(e, t.pt, mode === 'DElta' ? 'delta' : mode === 'Percent' ? 'percent' : 'total', value, { angle });
        if (!n) { c.msg(e.type === 'polyline' && e.closed ? 'Closed objects cannot be lengthened.' : 'That change would leave no length.'); continue; }
        hist.push(e); c.update(n);
      }
    }
  },

  async OVERKILL(c) {
    const ids = await c.select('Select objects:');
    if (!ids || !ids.length) { c.msg('Nothing selected.'); return; }
    const ents = ids.map((id) => c.get(id)).filter(Boolean);
    const tol = c.st.okTol > 0 ? c.st.okTol : 1e-6;
    const r = CV.overkill(ents, tol, { ignore: c.st.okIgnore || [] });
    if (!r.remove.length) { c.msg('0 duplicate(s) deleted, 0 overlapping object(s) or segment(s) deleted.'); c.clearSel(); return; }
    const merged = r.add.length;
    c.remove(r.remove);
    for (const e of r.add) { const { id, ...rest } = e; c.add(rest); }
    c.msg(`${r.remove.length - merged} duplicate(s) deleted, ${merged} overlapping object(s) or segment(s) merged.`);
    c.clearSel();
  },

  // ---------------------------------------------------------------- parametric
  GCHORIZONTAL: (c) => geomCon(c, 'horizontal'),
  GCVERTICAL: (c) => geomCon(c, 'vertical'),
  GCPARALLEL: (c) => geomCon(c, 'parallel'),
  GCPERPENDICULAR: (c) => geomCon(c, 'perpendicular'),
  GCCOINCIDENT: (c) => geomCon(c, 'coincident'),
  GCFIX: (c) => geomCon(c, 'fix'),
  GCEQUAL: (c) => geomCon(c, 'equal'),
  GCTANGENT: (c) => geomCon(c, 'tangent'),
  GCCONCENTRIC: (c) => geomCon(c, 'concentric'),
  async GEOMCONSTRAINT(c) {
    const k = await c.keyword('Enter constraint type [Horizontal/Vertical/Perpendicular/PArallel/Tangent/Coincident/CONcentric/Equal/Fix] <Coincident>:',
      ['Horizontal', 'Vertical', 'Perpendicular', 'PArallel', 'Tangent', 'Coincident', 'CONcentric', 'Equal', 'Fix'], 'Coincident');
    if (!k) return;
    return geomCon(c, { Horizontal: 'horizontal', Vertical: 'vertical', Perpendicular: 'perpendicular', PArallel: 'parallel', Tangent: 'tangent', Coincident: 'coincident', CONcentric: 'concentric', Equal: 'equal', Fix: 'fix' }[k]);
  },
  DCLINEAR: (c) => dimCon(c, 'linear'),
  DCHORIZONTAL: (c) => dimCon(c, 'h'),
  DCVERTICAL: (c) => dimCon(c, 'v'),
  DCALIGNED: (c) => dimCon(c, 'a'),
  DCRADIUS: (c) => dimCon(c, 'dradius'),
  DCDIAMETER: (c) => dimCon(c, 'ddiameter'),
  DCANGULAR: (c) => dimCon(c, 'dangular'),
  async DIMCONSTRAINT(c) {
    const k = await c.keyword('Enter constraint type [LInear/Horizontal/Vertical/Aligned/ANgular/Radius/Diameter] <Aligned>:', ['LInear', 'Horizontal', 'Vertical', 'Aligned', 'ANgular', 'Radius', 'Diameter'], 'Aligned');
    if (!k) return;
    return dimCon(c, { LInear: 'linear', Horizontal: 'h', Vertical: 'v', Aligned: 'a', ANgular: 'dangular', Radius: 'dradius', Diameter: 'ddiameter' }[k]);
  },
  async DELCON(c) {
    const ids = await c.select('Select objects to remove all constraints from:');
    if (!ids || !ids.length) return;
    const set = new Set(ids);
    const before = (c.doc.constraints || []).length;
    c.editDoc((d) => { d.constraints = (d.constraints || []).filter((k) => !(k.refs || []).some((r) => set.has(r.id))); if (!d.constraints.length) delete d.constraints; });
    c.msg(`${before - (c.doc.constraints || []).length} constraint(s) removed.`);
    c.clearSel();
  },
  async AUTOCONSTRAIN(c) {
    const ids = await c.select('Select objects:');
    if (!ids || !ids.length) return;
    const ents = ids.map((id) => c.get(id)).filter((e) => e && K.SUPPORTED.has(e.type));
    const add = K.autoConstraints(ents, c.doc.constraints || [], { dist: c.st.acDist || 0.05, angle: ((c.st.acAng || 1) * Math.PI) / 180 });
    if (!add.length) { c.msg('No constraints applied.'); c.clearSel(); return; }
    if (!applyConstraints(c, add)) { c.msg('The constraints could not all be met; none were applied.'); c.clearSel(); return; }
    c.msg(`${add.length} constraint(s) applied to ${ents.length} object(s).`);
    c.clearSel();
  },
  async CONSTRAINTBAR(c) {
    const k = await c.keyword('Enter an option [Showall/Hideall] <Showall>:', ['Showall', 'Hideall'], 'Showall');
    if (!k) return;
    c.editDoc((d) => { if (k === 'Hideall') d.cbarHidden = true; else delete d.cbarHidden; });
    c.msg(k === 'Hideall' ? 'Constraint bars hidden.' : 'Constraint bars shown.');
  },
  async DCDISPLAY(c) {
    const k = await c.keyword('Enter an option [Show/Hide] <Show>:', ['Show', 'Hide'], 'Show');
    if (!k) return;
    c.editDoc((d) => { if (k === 'Hide') d.dconHidden = true; else delete d.dconHidden; });
  },
  async PARAMETERS(c) {
    for (;;) {
      const dims = (c.doc.constraints || []).filter((k) => K.isDim(k));
      if (!dims.length) { c.msg('The drawing has no dimensional constraints.'); return; }
      for (const k of dims) c.msg(`  ${String(k.name).padEnd(8)} = ${fmt(k.type === 'dangular' ? deg(k.value) : k.value, 4)}`);
      const s = await c.string('Enter a parameter name to change it, or Enter to finish:', {});
      if (!s) return;
      const k = dims.find((x) => String(x.name).toLowerCase() === s.trim().toLowerCase());
      if (!k) { c.msg(`No parameter named "${s.trim()}".`); continue; }
      await editDimValue(c, k.id);
    }
  },
  async DCEDIT(c) { // reached by double-clicking a dimensional constraint
    const id = c.preset && c.preset.cid;
    if (!id) return CMDS.PARAMETERS(c);
    await editDimValue(c, id);
  },
};
EXTRA_CMDS.GRADIENT = (c) => CMDS.HATCH(Object.assign(Object.create(c), { preset: { gradient: true } }));
EXTRA_CMDS.MPOINT = (c) => EXTRA_CMDS.POINT(Object.assign(Object.create(c), { preset: { multiple: true } }));
EXTRA_CMDS.DDPTYPE = EXTRA_CMDS.PTYPE;
EXTRA_CMDS['-PARAMETERS'] = EXTRA_CMDS.PARAMETERS;

async function editDimValue(c, cid) {
  const k = (c.doc.constraints || []).find((x) => x.id === cid); if (!k) return;
  const ang = k.type === 'dangular';
  const cur = ang ? deg(k.value) : k.value;
  const v = await c.string(`${k.name} = <${fmt(cur, 4)}>:`, { default: String(cur) });
  if (v === null || v === undefined) return;
  const n = parseFloat(v);
  if (!Number.isFinite(n) || !(n > 0)) { c.msg('Enter a value greater than zero.'); return; }
  const nv = ang ? (n * Math.PI) / 180 : n;
  const list = (c.doc.constraints || []).map((x) => (x.id === cid ? { ...x, value: nv } : x));
  if (!solveAndApply(c, list, new Set())) { c.msg('That value cannot be met with the other constraints.'); return; }
  c.editDoc((d) => { d.constraints = list; });
}

/** Parameters Manager: give dimensional constraints new values (id -> { value (drawing units / radians), expr, name }). false when the values can't be met. */
export function setConstraintValues(c, changes) {
  const list = (c.doc.constraints || []).map((x) => { const ch = changes.get(x.id); if (!ch) return x; const n = { ...x, value: ch.value }; if (ch.expr != null) n.expr = ch.expr; else delete n.expr; if (ch.name) n.name = ch.name; return n; });
  if (!solveAndApply(c, list, new Set())) return false;
  c.editDoc((d) => { d.constraints = list; });
  return true;
}
/** Solve with the new list; apply geometry and keep the list only when every constraint is met. */
function solveAndApply(c, list, prefer) {
  const ents = new Map(c.doc.ents.map((e) => [e.id, e]));
  const r = K.solve(ents, list, { prefer });
  if (!r.ok) return false;
  for (const e of r.ents.values()) c.update(e);
  return true;
}
function applyConstraints(c, add) {
  const list = [...(c.doc.constraints || []), ...add];
  if (!solveAndApply(c, list, new Set())) return false;
  c.editDoc((d) => { d.constraints = list; });
  return true;
}

async function pickCurve(c, prompt, types) {
  const pk = await c.entity(prompt, { types });
  if (!pk || typeof pk === 'string') return null;
  return { ent: pk.ent, ref: K.curveRef(pk.ent, pk.pt), pt: pk.pt };
}
async function pickPointRef(c, prompt, notId) {
  for (;;) {
    const p = await c.point(prompt);
    if (!isPt(p)) return null;
    const tol = Math.max(1e-6, (c.pickTol ? c.pickTol() : 0) || 0);
    const pool = c.visibleEnts().filter((e) => e.id !== notId);
    const ref = K.nearestPointRef(pool, p, tol || 1e-6) || K.nearestPointRef(pool, p, Math.max(tol, 1e-3) * 50);
    if (ref) return ref;
    c.msg('No end point, vertex or center there; snap to one.');
  }
}

async function geomCon(c, type) {
  const LIN = ['line', 'polyline'], CIRC = ['circle', 'arc'];
  let k = null;
  if (type === 'coincident') {
    const a = await pickPointRef(c, 'Select first point:'); if (!a) return;
    const b = await pickPointRef(c, 'Select second point:', a.id); if (!b) return;
    k = { type, refs: [a, b] };
  } else if (type === 'horizontal' || type === 'vertical') {
    const v = await c.entity('Select an object or [2Points]:', { types: LIN, keywords: ['2Points'] });
    if (!v) return;
    if (v === '2Points') { const a = await pickPointRef(c, 'Select first point:'); if (!a) return; const b = await pickPointRef(c, 'Select second point:'); if (!b) return; k = { type, refs: [a, b] }; }
    else k = { type, refs: [K.curveRef(v.ent, v.pt)] };
  } else if (type === 'fix') {
    const v = await c.entity('Select point or [Object] <Object>:', { types: [...LIN, ...CIRC], keywords: ['Object'], default: 'Object' });
    if (!v) return;
    if (v === 'Object') { const o = await pickCurve(c, 'Select object:', [...LIN, ...CIRC]); if (!o) return; k = { type, refs: [{ id: o.ent.id }], at: K.paramsOf(o.ent) }; }
    else {
      const ref = K.nearestPointRef([v.ent], v.pt, Infinity);
      const p = K.pointOf(v.ent, ref.k), whole = hyp(p[0] - v.pt[0], p[1] - v.pt[1]) > (c.pickTol ? c.pickTol() * 2 : 1);
      k = whole ? { type, refs: [{ id: v.ent.id }], at: K.paramsOf(v.ent) } : { type, refs: [ref], at: p };
    }
  } else {
    const types = type === 'parallel' || type === 'perpendicular' ? LIN : type === 'concentric' ? CIRC : [...LIN, ...CIRC];
    const a = await pickCurve(c, 'Select first object:', types); if (!a) return;
    const b = await pickCurve(c, 'Select second object:', types); if (!b) return;
    if (a.ent.id === b.ent.id && JSON.stringify(a.ref) === JSON.stringify(b.ref)) { c.msg('Pick two different objects.'); return; }
    const aC = CIRC.includes(a.ent.type), bC = CIRC.includes(b.ent.type);
    if (type === 'equal' && aC !== bC) { c.msg('Equal needs two lines or two circles / arcs.'); return; }
    if (type === 'tangent' && !aC && !bC) { c.msg('Tangent needs a circle or an arc.'); return; }
    k = { type, refs: [a.ref, b.ref] };
    if (type === 'tangent') {
      if (aC && bC) { const d = hyp(b.ent.cx - a.ent.cx, b.ent.cy - a.ent.cy); k.mode = Math.abs(d - Math.abs(a.ent.r - b.ent.r)) < Math.abs(d - (a.ent.r + b.ent.r)) ? 'in' : 'out'; }
      else { const ln = aC ? b : a, cc = aC ? a : b, s = K.segOf(ln.ent, ln.ref.seg); const u = [s[1][0] - s[0][0], s[1][1] - s[0][1]], Lu = hyp(u[0], u[1]) || 1; const sd = ((cc.ent.cx - s[0][0]) * -u[1] + (cc.ent.cy - s[0][1]) * u[0]) / Lu; k.sign = sd >= 0 ? 1 : -1; }
    }
  }
  k.id = K.newCid();
  // the second object is the one that moves (as with the usual rule); prefer keeping the first in place
  const keep = new Set([k.refs[0].id]);
  const list = [...(c.doc.constraints || []), k];
  if (!solveAndApply(c, list, keep)) { c.msg('That constraint would over-constrain the geometry or cannot be met.'); return; }
  c.editDoc((d) => { d.constraints = list; });
  c.msg(`${K.GLYPH_LABEL[type]} constraint applied.`);
}

async function dimCon(c, kind) {
  let k;
  if (kind === 'dradius' || kind === 'ddiameter') {
    const o = await pickCurve(c, 'Select arc or circle:', ['circle', 'arc']); if (!o) return;
    const pos = await c.point('Specify dimension line location:', { rubber: false }); if (!isPt(pos)) return;
    k = { type: kind, refs: [{ id: o.ent.id }], pos, value: kind === 'dradius' ? o.ent.r : 2 * o.ent.r };
  } else if (kind === 'dangular') {
    const a = await pickCurve(c, 'Select first line:', ['line', 'polyline']); if (!a) return;
    const b = await pickCurve(c, 'Select second line:', ['line', 'polyline']); if (!b) return;
    const pos = await c.point('Specify dimension line location:', { rubber: false }); if (!isPt(pos)) return;
    const s1 = K.segOf(a.ent, a.ref.seg), s2 = K.segOf(b.ent, b.ref.seg);
    const ang = Math.atan2((s1[1][0] - s1[0][0]) * (s2[1][1] - s2[0][1]) - (s1[1][1] - s1[0][1]) * (s2[1][0] - s2[0][0]), (s1[1][0] - s1[0][0]) * (s2[1][0] - s2[0][0]) + (s1[1][1] - s1[0][1]) * (s2[1][1] - s2[0][1]));
    k = { type: 'dangular', refs: [a.ref, b.ref], pos, sign: ang >= 0 ? 1 : -1, value: Math.abs(ang) };
  } else {
    const v = await c.entity('Specify first constraint point or [Object] <Object>:', { types: ['line', 'polyline'], keywords: ['Object'], default: 'Object' });
    if (!v) return;
    let refs;
    if (v === 'Object') { const o = await pickCurve(c, 'Select object:', ['line', 'polyline']); if (!o) return; refs = [o.ref]; }
    else {
      // a pick near an end means points; anywhere else on the line means the object
      const r = K.nearestPointRef([v.ent], v.pt, Infinity), p = K.pointOf(v.ent, r.k);
      if (hyp(p[0] - v.pt[0], p[1] - v.pt[1]) <= (c.pickTol ? c.pickTol() * 2 : 1)) {
        const b = await pickPointRef(c, 'Specify second constraint point:', v.ent.id); if (!b) return; refs = [r, b];
      } else refs = [K.curveRef(v.ent, v.pt)];
    }
    const pos = await c.point('Specify dimension line location:', { rubber: false }); if (!isPt(pos)) return;
    let a, b;
    if (refs.length === 1) [a, b] = K.segOf(c.get(refs[0].id), refs[0].seg); else { a = K.pointOf(c.get(refs[0].id), refs[0].k); b = K.pointOf(c.get(refs[1].id), refs[1].k); }
    let dir = kind === 'linear' ? null : kind;
    if (!dir) { const xs = [a[0], b[0]].sort((p, q) => p - q); dir = pos[0] > xs[0] && pos[0] < xs[1] ? 'h' : 'v'; }
    const meas = dir === 'h' ? b[0] - a[0] : dir === 'v' ? b[1] - a[1] : hyp(b[0] - a[0], b[1] - a[1]);
    k = { type: dir === 'a' ? 'daligned' : 'dlinear', dir, refs, pos, sign: meas >= 0 ? 1 : -1, value: Math.abs(meas) };
  }
  if (!(k.value > 0)) { c.msg('Those points coincide.'); return; }
  k.id = K.newCid(); k.name = K.nextName(c.doc.constraints, k.type);
  const shown = k.type === 'dangular' ? deg(k.value) : k.value;
  const v = await c.string(`Dimension text = ${k.name}=<${fmt(shown, 4)}>:`, { default: String(shown) });
  if (v === null || v === undefined) return;
  const raw = String(v).replace(/^.*=/, '').trim();
  const n = parseFloat(raw);
  if (Number.isFinite(n) && n > 0) k.value = k.type === 'dangular' ? (n * Math.PI) / 180 : n;
  const list = [...(c.doc.constraints || []), k];
  if (!solveAndApply(c, list, new Set([k.refs[0].id]))) { c.msg('That dimension would over-constrain the geometry or cannot be met.'); return; }
  c.editDoc((d) => { d.constraints = list; });
}

async function alongCmd(c, mode) {
  const pk = await c.entity(`Select object to ${mode}:`, { types: CURVES });
  if (!pk || typeof pk === 'string') return;
  const e = pk.ent;
  let block = null, align = true;
  let v;
  if (mode === 'divide') {
    for (;;) {
      v = await c.string('Enter the number of segments or [Block]:', {});
      if (v === null || v === undefined || v === '') return;
      if (/^b(lock)?$/i.test(v.trim())) { const b = await askBlock(c); if (!b) return; block = b.name; align = b.align; continue; }
      const n = parseInt(v, 10);
      if (Number.isInteger(n) && n >= 2 && n <= 32767) { v = n; break; }
      c.msg('Enter a whole number from 2 to 32767.');
    }
  } else {
    for (;;) {
      v = await c.dist('Specify length of segment or [Block]', { keywords: ['Block'] });
      if (v === null || v === undefined) return;
      if (v === 'Block') { const b = await askBlock(c); if (!b) return; block = b.name; align = b.align; continue; }
      if (typeof v === 'number' && v > 0) break;
      c.msg('The length must be greater than zero.');
    }
  }
  const st = mode === 'divide' ? CV.divideStations(e, v) : CV.measureStations(e, v, pk.pt);
  if (!st.length) { c.msg('Nothing to place.'); return; }
  if (st.length > 20000) { c.msg('That would place too many objects.'); return; }
  for (const s of st) {
    if (block) c.add({ type: 'insert', block, x: s.pt[0], y: s.pt[1], sx: 1, sy: 1, rot: align ? s.ang : 0 });
    else c.add({ type: 'point', x: s.pt[0], y: s.pt[1] });
  }
  c.msg(`${st.length} ${block ? 'block(s)' : 'point(s)'} placed.${block || (c.doc.pdmode | 0) ? '' : ' (PTYPE sets how points look.)'}`);
}
async function askBlock(c) {
  for (;;) {
    const s = await c.string('Enter name of block to insert:', {});
    if (!s) return null;
    const name = Object.keys(c.doc.blocks || {}).find((n) => n.toUpperCase() === s.trim().toUpperCase());
    if (!name) { c.msg(`Block "${s.trim()}" is not in the drawing.`); continue; }
    const a = await c.keyword('Align block with object? [Yes/No] <Y>:', ['Yes', 'No'], 'Yes');
    if (!a) return null;
    return { name, align: a === 'Yes' };
  }
}

export const EXTRA_DESCS = {
  GROUP: 'Make a named group of objects (selecting one picks them all)', UNGROUP: 'Take objects out of their group', GROUPEDIT: 'Add or remove group members, rename a group',
  TABLE: 'Place a table (rows, columns, title and header rows)', TABLEDIT: 'Edit a table cell: text, merge, alignment, rows and columns', TABLESTYLE: 'Create, set current or change table styles',
  POINT: 'Place a point object', MPOINT: 'Place several point objects', PTYPE: 'Point style (PDMODE) and size (PDSIZE)', DDPTYPE: 'Point style (PDMODE) and size (PDSIZE)', PDMODE: 'Point display style', PDSIZE: 'Point display size',
  DIVIDE: 'Place points or blocks that split an object into equal parts', MEASURE: 'Place points or blocks at set distances along an object',
  XLINE: 'Construction line, endless both ways (Hor/Ver/Ang/Bisect/Offset)', RAY: 'Construction line from a point, endless one way',
  DONUT: 'Filled ring or disc', REVCLOUD: 'Revision cloud (rectangular, polygonal, freehand or from an object)', SPLINE: 'Smooth curve through fit points or by control vertices',
  LENGTHEN: 'Change the length of lines, arcs and open polylines (DElta/Percent/Total/DYnamic)', OVERKILL: 'Delete duplicate objects and merge overlapping lines',
  GRADIENT: 'Gradient fill (two colors, linear, cylinder or spherical)', HPGAPTOL: 'Largest gap a hatch boundary may have',
  GEOMCONSTRAINT: 'Apply a geometric constraint', GCHORIZONTAL: 'Constrain a line to horizontal', GCVERTICAL: 'Constrain a line to vertical', GCPARALLEL: 'Constrain two lines parallel',
  GCPERPENDICULAR: 'Constrain two lines at right angles', GCCOINCIDENT: 'Constrain two points to meet', GCFIX: 'Fix a point or an object in place', GCEQUAL: 'Constrain equal length or radius',
  GCTANGENT: 'Constrain a line or circle tangent to a circle', GCCONCENTRIC: 'Constrain circles and arcs to one center',
  DIMCONSTRAINT: 'Apply a dimensional constraint', DCLINEAR: 'Horizontal or vertical distance constraint', DCHORIZONTAL: 'Horizontal distance constraint', DCVERTICAL: 'Vertical distance constraint',
  DCALIGNED: 'Aligned distance constraint', DCRADIUS: 'Radius constraint', DCDIAMETER: 'Diameter constraint', DCANGULAR: 'Angle constraint',
  DELCON: 'Remove the constraints from objects', AUTOCONSTRAIN: 'Add horizontal, vertical and coincident constraints automatically', CONSTRAINTBAR: 'Show or hide constraint bars',
  DCDISPLAY: 'Show or hide dimensional constraints', PARAMETERS: 'List and change dimensional constraint values', '-PARAMETERS': 'List and change dimensional constraint values', DCEDIT: 'Change a dimensional constraint value',
  ISODRAFT: 'Isometric drafting on or off', ISOPLANE: 'Current isoplane (Left/Top/Right)', PICKSTYLE: 'Group selection on or off', SELECTIONCYCLING: 'Selection cycling on or off',
};
export const EXTRA_ALIASES = {
  G: 'GROUP', '-GROUP': 'GROUP', GROUPEDIT: 'GROUPEDIT', TB: 'TABLE', TS: 'TABLESTYLE', PO: 'POINT', DIV: 'DIVIDE', ME: 'MEASURE',
  XL: 'XLINE', DO: 'DONUT', DOUGHNUT: 'DONUT', SPL: 'SPLINE', LEN: 'LENGTHEN', '-OVERKILL': 'OVERKILL', GD: 'GRADIENT', RC: 'REVCLOUD',
  GCON: 'GEOMCONSTRAINT', DCON: 'DIMCONSTRAINT', PAR: 'PARAMETERS', CBAR: 'CONSTRAINTBAR', AUTOC: 'AUTOCONSTRAIN', DDPTYPE: 'DDPTYPE',
  PDMODE: 'PDMODE', PDSIZE: 'PDSIZE',
};

/** Put the commands on the shared command table. */
export function installExtras() {
  Object.assign(CMDS, EXTRA_CMDS);
  Object.assign(P.COMMANDS, EXTRA_DESCS);
  for (const [a, cm] of Object.entries(EXTRA_ALIASES)) if (a !== cm && !P.ALIASES[a]) P.ALIASES[a] = cm;
}
void G;
