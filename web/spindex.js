// Uniform-grid spatial index over entity bounding boxes. Used for picking, hover, snaps, tracking,
// window/crossing/fence selection, trim/extend edge search, hatch boundary search and view culling.
// Entities are keyed by object identity (the doc treats entities as immutable values: an edit puts a new
// object in place of the old one), so add/remove take the entity object itself.

const OFF = 1048576;                 // cell coordinates are clamped to +-OFF
// Cell keys are small integers (15 bits per axis, wrapping): fast Map keys. Far-apart cells may share a key;
// that only adds candidates, and every caller checks the real bounding box of what a query returns.
const M15 = 0x7fff, key = (i, j) => ((i & M15) << 15) | (j & M15);
const BIG_CELLS = 256;               // an entity covering more cells than this goes in the "big" list

export class SpatialIndex {
  /** bboxOf(e) -> [x0,y0,x1,y1] | null (null = unbounded / unknown: always returned by queries). */
  constructor(bboxOf) { this.bboxOf = bboxOf; this.clear(); }
  clear() { this.cells = new Map(); this.where = new Map(); this.big = new Set(); this.size = 0; this.cell = 0; this.ext = null; this.built = 0; this.list = null; }

  /** Index a whole list (picks the cell size from its extents and count). */
  build(list) {
    this.clear();
    const bbs = new Array(list.length);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, n = 0;
    for (let i = 0; i < list.length; i++) {
      const b = this.bboxOf(list[i]); bbs[i] = b;
      if (!b) continue;
      n++; if (b[0] < x0) x0 = b[0]; if (b[1] < y0) y0 = b[1]; if (b[2] > x1) x1 = b[2]; if (b[3] > y1) y1 = b[3];
    }
    const w = n ? Math.max(x1 - x0, 1e-9) : 1, h = n ? Math.max(y1 - y0, 1e-9) : 1;
    // about two entities per cell on average, never absurdly small
    // cells about as big as a typical object (median of a sample), and about one object per cell on average
    const sz = [];
    for (let i = 0, st = Math.max(1, Math.floor(list.length / 1024)); i < list.length; i += st) { const b = bbs[i]; if (b) sz.push(Math.max(b[2] - b[0], b[3] - b[1])); }
    sz.sort((p, q) => p - q);
    const med = sz.length ? sz[sz.length >> 1] : 0;
    this.cell = Math.max(Math.sqrt((w * h) / Math.max(1, n)) * 1.5, med * 2, Math.max(w, h) / 4096, 1e-9);
    this.ext = n ? [x0, y0, x1, y1] : null;
    this.building = true;
    for (let i = 0; i < list.length; i++) this._put(list[i], bbs[i]);
    this.building = false;
    this.built = this.size; this.list = list; this.prev = list.slice();
  }
  _range(b) {
    const c = this.cell, cl = (v) => (v < -OFF ? -OFF : v > OFF - 1 ? OFF - 1 : v);
    return [cl(Math.floor(b[0] / c)), cl(Math.floor(b[1] / c)), cl(Math.floor(b[2] / c)), cl(Math.floor(b[3] / c))];
  }
  _put(e, b) {
    if (this.where.has(e)) return;
    this.size++;
    if (!b || !this.cell) { this.big.add(e); this.where.set(e, 0); return; }
    const [i0, j0, i1, j1] = this._range(b);
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > BIG_CELLS) { this.big.add(e); this.where.set(e, 0); }
    else {
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const k = key(i, j);
        const a = this.cells.get(k); if (a) a.push(e); else this.cells.set(k, [e]);
      }
      this.where.set(e, [i0, j0, i1, j1]);
    }
    if (b && !this.building) { const x = this.ext; if (!x) this.ext = b.slice(); else { if (b[0] < x[0]) x[0] = b[0]; if (b[1] < x[1]) x[1] = b[1]; if (b[2] > x[2]) x[2] = b[2]; if (b[3] > x[3]) x[3] = b[3]; } }
  }
  add(e) { if (!this.cell) { this.big.add(e); this.where.set(e, 0); this.size++; return; } this._put(e, this.bboxOf(e)); }
  remove(e) {
    const r = this.where.get(e); if (r === undefined) return false;
    this.where.delete(e); this.size--;
    if (r === 0) { this.big.delete(e); return true; }
    const [i0, j0, i1, j1] = r;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = key(i, j), a = this.cells.get(k); if (!a) continue;
      const at = a.indexOf(e); if (at >= 0) { a[at] = a[a.length - 1]; a.pop(); }
      if (!a.length) this.cells.delete(k);
    }
    return true;
  }
  has(e) { return this.where.has(e); }
  /** Bring the index in line with a list (entities added / removed / replaced since the last sync).
   *  Walks the list beside a copy of the list as last synced: edits keep the order of the objects they leave
   *  alone, so the walk only touches what changed. (Any order works; a reordered list just costs more.) */
  sync(list) {
    if (!this.cell || !this.prev || this.size > 4 * Math.max(64, this.built) || this.size * 4 < this.built) { this.build(list); return; }
    const prev = this.prev, W = this.where;
    let i = 0;
    for (let j = 0; j < list.length; j++) {
      const e = list[j];
      if (i < prev.length && prev[i] === e) { i++; continue; }
      if (!W.has(e)) { this.add(e); continue; }
      // e was there before, further on: what lies before it in the old list has gone (or moved, and comes back)
      while (i < prev.length && prev[i] !== e) { this.remove(prev[i]); i++; }
      if (i < prev.length) i++; else if (!W.has(e)) this.add(e);
    }
    for (; i < prev.length; i++) this.remove(prev[i]);
    if (this.size !== list.length) { this.build(list); return; } // repeated objects or an index edited outside the walk
    this.list = list; this.prev = list.slice();
    if (this.size > 4 * Math.max(64, this.built)) this.build(list);
  }
  /** Keep the copy used by sync() in step with an edit made through add()/remove(). */
  notePrev(list) { this.prev = list.slice(); this.list = list; }
  /** Every entity whose box may touch rect [x0,y0,x1,y1] (unordered, no duplicates). */
  query(rect) {
    const out = [];
    if (!this.cell) { for (const e of this.big) out.push(e); return out; }
    const [i0, j0, i1, j1] = this._range(rect);
    const cellsN = (i1 - i0 + 1) * (j1 - j0 + 1);
    const seen = new Set();
    const take = (a) => { for (const e of a) if (!seen.has(e)) { seen.add(e); out.push(e); } };
    if (cellsN > this.cells.size * 2) { // a huge window: walk the occupied cells instead
      const di = i1 - i0, dj = j1 - j0, allI = di >= M15, allJ = dj >= M15;
      for (const [k, a] of this.cells) { const i = k >> 15, j = k & M15; if ((allI || ((i - i0) & M15) <= di) && (allJ || ((j - j0) & M15) <= dj)) take(a); }
    } else {
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const a = this.cells.get(key(i, j)); if (a) take(a); }
    }
    for (const e of this.big) if (!seen.has(e)) out.push(e);
    return out;
  }
  queryPoint(p, tol) { return this.query([p[0] - tol, p[1] - tol, p[0] + tol, p[1] + tol]); }
  /** True when rect covers most of the indexed area (a linear scan is then as fast as a query). */
  coversMost(rect) {
    const e = this.ext; if (!e) return true;
    const ix = Math.max(0, Math.min(rect[2], e[2]) - Math.max(rect[0], e[0])), iy = Math.max(0, Math.min(rect[3], e[3]) - Math.max(rect[1], e[1]));
    const a = Math.max((e[2] - e[0]) * (e[3] - e[1]), 1e-18);
    return (ix * iy) / a > 0.4;
  }
}
