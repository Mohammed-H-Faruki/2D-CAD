// 2DCAD — table objects. Pure module, no imports.
// table { x, y (upper-left corner), rot, rows:[height...], cols:[width...], cells:[[{text, align?}|null]],
//         merges?:[[r, c, rowSpan, colSpan]], title?:bool (row 0 is a title row), header?:bool (next row is a header row),
//         style?: table style name, th?: data text height override }
// Doc optional: tableStyles { [name]: { textH, titleH, headerH, margin, align, titleAlign, headerAlign } }, ctablestyle.

export const STD = 'Standard';
export const TABLE_STYLE_DEFAULT = { textH: 2.5, titleH: 3.5, headerH: 3, margin: 1, align: 'MC', titleAlign: 'MC', headerAlign: 'MC' };
export const ALIGNS = ['TL', 'TC', 'TR', 'ML', 'MC', 'MR', 'BL', 'BC', 'BR'];

export function tableStyleOf(doc, name) {
  const all = (doc && doc.tableStyles) || {};
  const key = Object.keys(all).find((k) => k.toUpperCase() === String(name || STD).toUpperCase());
  return { ...TABLE_STYLE_DEFAULT, ...(key ? all[key] : {}), name: key || STD };
}

/** A fresh table: rows/cols counts, row height, column width. */
export function makeTable({ x = 0, y = 0, rows = 3, cols = 3, rowH = 8, colW = 25, title = true, header = true, style } = {}) {
  const R = Math.max(1, rows | 0) + (title ? 1 : 0) + (header ? 1 : 0), C = Math.max(1, cols | 0);
  const t = { type: 'table', x, y, rot: 0, rows: Array(R).fill(rowH), cols: Array(C).fill(colW), cells: [], merges: [] };
  for (let r = 0; r < R; r++) t.cells.push(Array.from({ length: C }, () => ({ text: '' })));
  if (title) { t.title = true; if (C > 1) t.merges.push([0, 0, 1, C]); }
  if (header) t.header = true;
  if (style) t.style = style;
  return t;
}

export function rowKind(t, r) {
  if (t.title && r === 0) return 'title';
  if (t.header && r === (t.title ? 1 : 0)) return 'header';
  return 'data';
}

/** The merge that covers cell r,c: [r0, c0, rs, cs] (a lone cell gives a 1x1 span). */
export function spanOf(t, r, c) {
  for (const m of t.merges || []) if (r >= m[0] && r < m[0] + m[2] && c >= m[1] && c < m[1] + m[3]) return m;
  return [r, c, 1, 1];
}

const sum = (a, n) => { let s = 0; for (let i = 0; i < n; i++) s += a[i]; return s; };
export const tableWidth = (t) => sum(t.cols, t.cols.length);
export const tableHeight = (t) => sum(t.rows, t.rows.length);

/** Local (u right, v down) → world. */
export function toWorld(t, u, v) {
  const c = Math.cos(t.rot || 0), s = Math.sin(t.rot || 0);
  return [t.x + u * c + v * s, t.y + u * s - v * c];
}
export function toLocal(t, p) {
  const c = Math.cos(t.rot || 0), s = Math.sin(t.rot || 0), dx = p[0] - t.x, dy = p[1] - t.y;
  return [dx * c + dy * s, dx * s - dy * c];
}
export function outline(t) {
  const W = tableWidth(t), H = tableHeight(t);
  return [toWorld(t, 0, 0), toWorld(t, W, 0), toWorld(t, W, H), toWorld(t, 0, H)];
}

/** Cell under a world point: [r, c] of the anchor cell of its merge, or null. */
export function cellAt(t, p) {
  const [u, v] = toLocal(t, p);
  if (u < 0 || v < 0 || u > tableWidth(t) || v > tableHeight(t)) return null;
  let r = 0, acc = 0; while (r < t.rows.length - 1 && v > acc + t.rows[r]) { acc += t.rows[r]; r++; }
  let c = 0; acc = 0; while (c < t.cols.length - 1 && u > acc + t.cols[c]) { acc += t.cols[c]; c++; }
  const m = spanOf(t, r, c);
  return [m[0], m[1]];
}

function cellRect(t, m) {
  const u0 = sum(t.cols, m[1]), v0 = sum(t.rows, m[0]);
  return [u0, v0, u0 + sum(t.cols.slice(m[1]), m[3]), v0 + sum(t.rows.slice(m[0]), m[2])];
}

const ATTACH = { TL: 1, TC: 2, TR: 3, ML: 4, MC: 5, MR: 6, BL: 7, BC: 8, BR: 9 };

function textHeightFor(t, st, kind) {
  const k = t.th > 0 ? t.th / st.textH : 1;
  return (kind === 'title' ? st.titleH : kind === 'header' ? st.headerH : st.textH) * k;
}

/**
 * Lines and text of a table in world space: { lines:[[x1,y1,x2,y2]], texts:[mtext entities] }.
 * Grid lines are left out inside merged cells.
 */
export function tableGeometry(t, doc) {
  const st = tableStyleOf(doc, t.style);
  const R = t.rows.length, C = t.cols.length;
  const W = tableWidth(t), H = tableHeight(t);
  const lines = [];
  const seg = (u1, v1, u2, v2) => { const a = toWorld(t, u1, v1), b = toWorld(t, u2, v2); lines.push([a[0], a[1], b[0], b[1]]); };
  const inMerge = (r, c) => (t.merges || []).some((m) => r >= m[0] && r < m[0] + m[2] && c >= m[1] && c < m[1] + m[3]);
  const sameMerge = (r1, c1, r2, c2) => { const a = spanOf(t, r1, c1), b = spanOf(t, r2, c2); return a === b && inMerge(r1, c1); };
  // horizontal lines at row boundaries k (between row k-1 and k)
  let v = 0;
  for (let k = 0; k <= R; k++) {
    let u = 0, start = null;
    for (let c = 0; c < C; c++) {
      const draw = k === 0 || k === R || !sameMerge(k - 1, c, k, c);
      if (draw && start === null) start = u;
      if (!draw && start !== null) { seg(start, v, u, v); start = null; }
      u += t.cols[c];
    }
    if (start !== null) seg(start, v, u, v);
    if (k < R) v += t.rows[k];
  }
  let u = 0;
  for (let k = 0; k <= C; k++) {
    let vv = 0, start = null;
    for (let r = 0; r < R; r++) {
      const draw = k === 0 || k === C || !sameMerge(r, k - 1, r, k);
      if (draw && start === null) start = vv;
      if (!draw && start !== null) { seg(u, start, u, vv); start = null; }
      vv += t.rows[r];
    }
    if (start !== null) seg(u, start, u, vv);
    if (k < C) u += t.cols[k];
  }
  void W; void H;
  const texts = [];
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    const m = spanOf(t, r, c);
    if (m[0] !== r || m[1] !== c) continue;
    const cell = t.cells[r] && t.cells[r][c];
    if (!cell || cell.text == null || cell.text === '') continue;
    const kind = rowKind(t, r);
    const al = cell.align || (kind === 'title' ? st.titleAlign : kind === 'header' ? st.headerAlign : st.align);
    const [u0, v0, u1, v1] = cellRect(t, m);
    const mg = st.margin;
    const uu = al[1] === 'L' ? u0 + mg : al[1] === 'R' ? u1 - mg : (u0 + u1) / 2;
    const vv = al[0] === 'T' ? v0 + mg : al[0] === 'B' ? v1 - mg : (v0 + v1) / 2;
    const p = toWorld(t, uu, vv);
    texts.push({ type: 'mtext', x: p[0], y: p[1], h: textHeightFor(t, st, kind), rot: t.rot || 0, w: Math.max(0, u1 - u0 - 2 * mg), attach: ATTACH[al] || 5, text: String(cell.text), cell: [r, c] });
  }
  return { lines, texts };
}

/** Primitive entities (lines + mtext) carrying the table's layer and color. */
export function tableEnts(t, doc) {
  const g = tableGeometry(t, doc);
  const base = { layer: t.layer, color: t.color == null ? 256 : t.color };
  const out = [];
  g.lines.forEach((l, i) => out.push({ id: `${t.id}.l${i}`, type: 'line', ...base, x1: l[0], y1: l[1], x2: l[2], y2: l[3] }));
  g.texts.forEach((x, i) => { const { cell, ...rest } = x; out.push({ id: `${t.id}.t${i}`, ...base, ...rest }); });
  return out;
}

/** Grid crossing points (for endpoint snaps). */
export function gridPoints(t) {
  const out = [];
  let v = 0;
  for (let r = 0; r <= t.rows.length; r++) {
    let u = 0;
    for (let c = 0; c <= t.cols.length; c++) { out.push(toWorld(t, u, v)); if (c < t.cols.length) u += t.cols[c]; }
    if (r < t.rows.length) v += t.rows[r];
  }
  return out;
}

const cloneT = (t) => JSON.parse(JSON.stringify(t));

export function setCell(t, r, c, patch) {
  const n = cloneT(t);
  if (!n.cells[r]) return n;
  n.cells[r][c] = { ...(n.cells[r][c] || { text: '' }), ...patch };
  return n;
}

/** Merge the rectangle r1..r2, c1..c2 (inclusive) into one cell; overlapping merges are dropped first. */
export function mergeCells(t, r1, c1, r2, c2) {
  const n = cloneT(t);
  const ra = Math.min(r1, r2), rb = Math.max(r1, r2), ca = Math.min(c1, c2), cb = Math.max(c1, c2);
  n.merges = (n.merges || []).filter((m) => m[0] + m[2] - 1 < ra || m[0] > rb || m[1] + m[3] - 1 < ca || m[1] > cb);
  if (ra === rb && ca === cb) return n;
  const texts = [];
  for (let r = ra; r <= rb; r++) for (let c = ca; c <= cb; c++) { const x = n.cells[r] && n.cells[r][c]; if (x && x.text) texts.push(x.text); if (!(r === ra && c === ca) && x) x.text = ''; }
  n.cells[ra][ca] = { ...(n.cells[ra][ca] || {}), text: texts.join(' ') };
  n.merges.push([ra, ca, rb - ra + 1, cb - ca + 1]);
  return n;
}

export function unmergeCells(t, r, c) {
  const n = cloneT(t);
  n.merges = (n.merges || []).filter((m) => !(r >= m[0] && r < m[0] + m[2] && c >= m[1] && c < m[1] + m[3]));
  return n;
}

export function insertRow(t, at, below = true) {
  const n = cloneT(t);
  const k = Math.max(0, Math.min(n.rows.length, at + (below ? 1 : 0)));
  n.rows.splice(k, 0, n.rows[Math.min(at, n.rows.length - 1)]);
  n.cells.splice(k, 0, Array.from({ length: n.cols.length }, () => ({ text: '' })));
  n.merges = (n.merges || []).map((m) => (m[0] >= k ? [m[0] + 1, m[1], m[2], m[3]] : m[0] + m[2] > k ? [m[0], m[1], m[2] + 1, m[3]] : m));
  return n;
}
export function insertCol(t, at, right = true) {
  const n = cloneT(t);
  const k = Math.max(0, Math.min(n.cols.length, at + (right ? 1 : 0)));
  n.cols.splice(k, 0, n.cols[Math.min(at, n.cols.length - 1)]);
  for (const row of n.cells) row.splice(k, 0, { text: '' });
  n.merges = (n.merges || []).map((m) => (m[1] >= k ? [m[0], m[1] + 1, m[2], m[3]] : m[1] + m[3] > k ? [m[0], m[1], m[2], m[3] + 1] : m));
  return n;
}
export function deleteRow(t, r) {
  if (t.rows.length <= 1) return t;
  const n = cloneT(t);
  n.rows.splice(r, 1); n.cells.splice(r, 1);
  n.merges = (n.merges || []).map((m) => (m[0] > r ? [m[0] - 1, m[1], m[2], m[3]] : m[0] + m[2] > r ? [m[0], m[1], m[2] - 1, m[3]] : m)).filter((m) => m[2] > 0 && m[2] * m[3] > 1);
  if (r === 0 && n.title) delete n.title;
  return n;
}
export function deleteCol(t, c) {
  if (t.cols.length <= 1) return t;
  const n = cloneT(t);
  n.cols.splice(c, 1); for (const row of n.cells) row.splice(c, 1);
  n.merges = (n.merges || []).map((m) => (m[1] > c ? [m[0], m[1] - 1, m[2], m[3]] : m[1] + m[3] > c ? [m[0], m[1], m[2], m[3] - 1] : m)).filter((m) => m[3] > 0 && m[2] * m[3] > 1);
  return n;
}

/** Grow a row so the text it holds fits (lines of \P-separated text at the row's text height). */
export function fitRows(t, doc) {
  const st = tableStyleOf(doc, t.style);
  const n = cloneT(t);
  for (let r = 0; r < n.rows.length; r++) {
    let need = 0;
    for (let c = 0; c < n.cols.length; c++) {
      const m = spanOf(n, r, c);
      if (m[0] !== r || m[1] !== c || m[2] !== 1) continue;
      const cell = n.cells[r][c];
      if (!cell || !cell.text) continue;
      const lines = String(cell.text).split(/\\P|\n/).length;
      need = Math.max(need, lines * textHeightFor(n, st, rowKind(n, r)) * 1.67 + 2 * st.margin - textHeightFor(n, st, rowKind(n, r)) * 0.67);
    }
    if (need > n.rows[r]) n.rows[r] = need;
  }
  return n;
}
