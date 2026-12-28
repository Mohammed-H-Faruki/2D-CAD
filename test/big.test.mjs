// Big drawings: the spatial index, culled / batched drawing and change-based undo must give the same answers as
// the plain paths. Uses a 30k-object drawing (see bench-doc.mjs). Run: node test/big.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, type, tick, near } from './r9-dom.mjs';
import { bigDoc } from './bench-doc.mjs';
import { SpatialIndex } from '../web/spindex.js';
import * as G from '../web/geom.js';
import * as R from '../web/render.js';

const L = await boot();
const errors = [];
const origErr = console.error;
console.error = (...a) => { errors.push(a.map(String).join(' ')); origErr(...a); };
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => [k, sorted(v[k])])) : v);
const snap = () => JSON.stringify(sorted(L.canonical()));

test('spatial index finds exactly what a full scan finds', () => {
  const d = bigDoc(20000);
  const bb = new Map(d.ents.map((e) => [e, (() => { try { return G.bbox(e, d); } catch { return null; } })()]));
  const ix = new SpatialIndex((e) => bb.get(e));
  ix.build(d.ents);
  let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const hits = (r) => d.ents.filter((e) => { const b = bb.get(e); return !b || !(b[2] < r[0] || b[0] > r[2] || b[3] < r[1] || b[1] > r[3]); });
  for (let i = 0; i < 40; i++) {
    const x = rnd() * 200000, y = rnd() * 140000, w = rnd() * (i % 4 ? 3000 : 120000), h = rnd() * 3000;
    const r = [x, y, x + w, y + h], got = new Set(ix.query(r));
    for (const e of hits(r)) assert.ok(got.has(e), 'query missed an object');
  }
  // removing and re-adding keeps it exact
  for (const e of d.ents.slice(0, 500)) ix.remove(e);
  assert.equal(ix.size, d.ents.length - 500);
  for (const e of d.ents.slice(0, 500)) ix.add(e);
  assert.equal(ix.size, d.ents.length);
  const r = [1000, 1000, 9000, 9000], got = new Set(ix.query(r));
  for (const e of hits(r)) assert.ok(got.has(e));
});

test('culled, batched drawing draws the same as a full scan', () => {
  const d = bigDoc(5000);
  for (const e of d.ents) e.id = e.id || G.newId();
  const bbc = new Map(); const bboxOf = (e) => { if (!bbc.has(e)) { let b = null; try { b = G.bbox(e, d); } catch { /* */ } bbc.set(e, b); } return bbc.get(e); };
  const ix = new SpatialIndex(bboxOf); ix.build(d.ents);
  const ord = new Map(d.ents.map((e, i) => [e, i]));
  const query = (rect) => ix.query(rect).sort((a, b) => ord.get(a) - ord.get(b));
  const count = () => { const n = { calls: 0 }; const c = new Proxy({ measureText: () => ({ width: 10 }) }, { get: (o, k) => (k in o ? o[k] : () => { n.calls++; n[k] = (n[k] || 0) + 1; }), set: () => true }); return [c, n]; };
  const v = new R.View(); v.w = 800; v.h = 600; v.cx = 50000; v.cy = 40000; v.scale = 0.08;
  const [c1, n1] = count(); R.drawEntList(c1, v, d, d.ents, { bboxOf });
  const [c2, n2] = count(); R.drawEntList(c2, v, d, d.ents, { bboxOf, query });
  const [c3, n3] = count(); R.drawEntList(c3, v, d, d.ents, { bboxOf, version: 1 });
  assert.ok(n1.calls > 100, 'something was drawn');
  for (const k of ['moveTo', 'lineTo', 'arc', 'stroke', 'fillRect', 'fillText']) {
    assert.equal(n2[k] || 0, n1[k] || 0, `query path: ${k}`);
    assert.equal(n3[k] || 0, n1[k] || 0, `prepared path: ${k}`);
  }
});

test('editing a big drawing: index, picking, trim, hatch and undo stay right', async () => {
  const d = bigDoc(30000);
  // a clear area far from the generated objects: a room crossed by two lines
  d.ents.push({ type: 'polyline', layer: '0', color: 256, closed: true, pts: [[-50000, 0], [-45000, 0], [-45000, 4000], [-50000, 4000]] });
  d.ents.push({ type: 'line', layer: '0', color: 256, x1: -51000, y1: 2000, x2: -44000, y2: 2000 });
  d.ents.push({ type: 'line', layer: '0', color: 256, x1: -47500, y1: -1000, x2: -47500, y2: 5000 });
  L.perf.setDoc(d); await tick();
  assert.equal(L.perf.checkIndex(), '');
  L.view.fit([-52000, -2000, -43000, 6000]); await tick();
  const s0 = snap();
  // pick: the crossing line, not something else
  const pk = L.perf.pickAt([-46000, 2000]);
  assert.ok(pk && pk.type === 'line' && pk.y1 === 2000, 'picked the line');
  // trim the horizontal line's left overhang with every object as an edge (index finds the cutters)
  await type('TR', '-50500,2000', ''); // Quick mode: every object is a cutting edge
  const hl = L.doc.ents.filter((e) => e.type === 'line' && e.y1 === 2000 && e.y2 === 2000);
  assert.equal(hl.length, 1);
  assert.ok(near(Math.min(hl[0].x1, hl[0].x2), -50000), 'trimmed back to the wall');
  assert.equal(L.perf.checkIndex(), '', 'index after trim');
  // hatch the lower-left quarter of the room (boundary found among the objects in view)
  await type('H', '-49000,1000', '');
  const h = L.doc.ents.filter((e) => e.type === 'hatch').at(-1);
  const area = Math.abs(h.loops[0].reduce((a, p, i, P) => a + p[0] * P[(i + 1) % P.length][1] - P[(i + 1) % P.length][0] * p[1], 0) / 2);
  assert.ok(near(area, 2500 * 2000, 1), `hatch area ${area}`);
  // move a window of objects, erase, copy; then undo all and redo all
  await type('M', 'W', '-52000,-2000', '-43000,6000', '', '0,0', '100,100');
  assert.ok(L.doc.ents.some((e) => e.type === 'polyline' && e.pts[0][0] === -49900), 'moved');
  await type('E', '-46000,2100', '');
  await type('CO', '-47400,1000', '', '0,0', '10,0', '');
  assert.equal(L.perf.checkIndex(), '', 'index after edits');
  const s1 = snap();
  for (let i = 0; i < 5; i++) await type('U');
  assert.ok(snap() === s0, 'undo back to the loaded drawing');
  assert.equal(L.perf.checkIndex(), '', 'index after undo');
  for (let i = 0; i < 5; i++) await type('REDO');
  assert.ok(snap() === s1, 'redo to the end');
  assert.equal(L.perf.checkIndex(), '', 'index after redo');
  // draw it zoomed out and zoomed in without errors
  L.zoomExtents(); L.perf.drawBase(); L.view.fit([-52000, -2000, -43000, 6000]); L.perf.drawBase();
  assert.deepEqual(errors.filter((e) => !/offline/.test(e)), []);
});
