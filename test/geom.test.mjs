import assert from 'node:assert/strict';
import * as G from '../web/geom.js';

const E = 1e-6;
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < E, `${msg || ''} expected ${b}, got ${a}`);
const nearPt = (p, q, msg) => { near(p[0], q[0], msg); near(p[1], q[1], msg); };
const hasPt = (pts, q, msg) => assert.ok(pts.some((p) => Math.hypot(p[0] - q[0], p[1] - q[1]) < E), `${msg || ''} missing ${q} in ${JSON.stringify(pts)}`);
const L = (x1, y1, x2, y2, id) => ({ id: id || G.newId(), type: 'line', layer: '0', color: 256, x1, y1, x2, y2 });
const C = (cx, cy, r) => ({ id: G.newId(), type: 'circle', layer: '0', color: 256, cx, cy, r });
const A = (cx, cy, r, a1, a2) => ({ id: G.newId(), type: 'arc', layer: '0', color: 256, cx, cy, r, a1, a2 });
const P = (pts, closed) => ({ id: G.newId(), type: 'polyline', layer: '0', color: 256, pts, closed });
const PI = Math.PI;
let n = 0;
const test = (name, fn) => { fn(); n++; console.log('ok -', name); };

test('ids and colours', () => {
  assert.notEqual(G.newId(), G.newId());
  assert.equal(G.aciToHex(1), '#ff0000');
  assert.equal(G.aciToHex(5), '#0000ff');
  assert.match(G.aciToHex(30), /^#[0-9a-f]{6}$/);
  assert.match(G.aciToHex(254), /^#[0-9a-f]{6}$/);
});

test('intersect line/line', () => {
  const r = G.intersect(L(0, 0, 10, 10), L(0, 10, 10, 0));
  assert.equal(r.length, 1); nearPt(r[0], [5, 5]);
  assert.equal(G.intersect(L(0, 0, 1, 1), L(0, 10, 10, 0)).length, 0, 'bounded');
  assert.equal(G.intersect(L(0, 0, 10, 0), L(0, 1, 10, 1)).length, 0, 'parallel');
});

test('intersect line/circle, line/arc', () => {
  const r = G.intersect(L(-10, 0, 10, 0), C(0, 0, 5));
  assert.equal(r.length, 2); hasPt(r, [5, 0]); hasPt(r, [-5, 0]);
  const t = G.intersect(L(-10, 5, 10, 5), C(0, 0, 5));
  assert.equal(t.length, 1, 'tangent'); nearPt(t[0], [0, 5]);
  const a = G.intersect(L(-10, 0, 10, 0), A(0, 0, 5, 0, PI / 2));
  assert.equal(a.length, 1); nearPt(a[0], [5, 0]);
  const w = G.intersect(L(-10, 1, 10, 1), A(0, 0, 5, 3 * PI / 2, PI / 4)); // wraps through 0
  assert.equal(w.length, 1); nearPt(w[0], [Math.sqrt(24), 1]);
});

test('intersect circle/circle, arc/arc, polyline', () => {
  const r = G.intersect(C(0, 0, 5), C(8, 0, 5));
  assert.equal(r.length, 2); hasPt(r, [4, 3]); hasPt(r, [4, -3]);
  assert.equal(G.intersect(C(0, 0, 5), C(0, 0, 3)).length, 0);
  const aa = G.intersect(A(0, 0, 5, 0, PI), A(8, 0, 5, 0, PI));
  assert.equal(aa.length, 1); nearPt(aa[0], [4, 3]);
  const sq = P([[0, 0], [10, 0], [10, 10], [0, 10]], true);
  const pl = G.intersect(sq, L(-5, 5, 15, 5));
  assert.equal(pl.length, 2); hasPt(pl, [0, 5]); hasPt(pl, [10, 5]);
  const corner = G.intersect(sq, L(-5, -5, 5, 5));
  assert.equal(corner.length, 1, 'vertex deduped'); nearPt(corner[0], [0, 0]);
});

test('intersect with insert', () => {
  const doc = { blocks: { B: { base: [0, 0], ents: [L(0, 0, 0, 10)] } } };
  const ins = { id: 'i1', type: 'insert', layer: '0', color: 256, block: 'B', x: 5, y: 0, sx: 1, sy: 1, rot: 0 };
  const r = G.intersect(ins, L(0, 5, 10, 5), doc);
  assert.equal(r.length, 1); nearPt(r[0], [5, 5]);
});

test('trim line', () => {
  const line = L(0, 0, 10, 0, 'L1');
  const cut = [L(3, -1, 3, 1), L(7, -1, 7, 1)];
  const mid = G.trim(line, cut, [5, 0]);
  assert.equal(mid.length, 2);
  assert.equal(mid[0].id, 'L1');
  near(mid[0].x2, 3); near(mid[1].x1, 7); near(mid[1].x2, 10);
  const end = G.trim(line, cut, [9, 0]);
  assert.equal(end.length, 1); near(end[0].x1, 0); near(end[0].x2, 7);
  const none = G.trim(line, [L(0, 5, 10, 5)], [5, 0]);
  assert.equal(none.length, 1); assert.equal(none[0], line);
  const all = G.trim(L(0, 0, 10, 0), [L(0, -1, 0, 1), L(10, -1, 10, 1)], [5, 0]);
  assert.equal(all.length, 1, 'end-point cuts ignored');
});

test('trim circle -> arc, arc, polyline', () => {
  const c = C(0, 0, 5);
  const r = G.trim(c, [L(0, -10, 0, 10)], [5, 0]);
  assert.equal(r.length, 1); assert.equal(r[0].type, 'arc');
  near(r[0].a1, PI / 2); near(r[0].a2, 3 * PI / 2); // left half kept
  const r2 = G.trim(c, [L(0, -10, 0, 10)], [-5, 0]);
  near(r2[0].a1, 3 * PI / 2); near(r2[0].a2, PI / 2); // right half kept (wraps)
  const arc = A(0, 0, 5, 0, PI);
  const ra = G.trim(arc, [L(0, -10, 0, 10)], [-4, 3]);
  assert.equal(ra.length, 1); near(ra[0].a1, 0); near(ra[0].a2, PI / 2);
  const pl = P([[0, 0], [10, 0], [10, 10]], false);
  const rp = G.trim(pl, [L(5, -1, 5, 1), L(9, 5, 11, 5)], [10, 2]);
  assert.equal(rp.length, 2);
  assert.deepEqual(rp[0].pts.map((p) => p.map(Math.round)), [[0, 0], [5, 0]]);
  assert.deepEqual(rp[1].pts.map((p) => p.map(Math.round)), [[10, 5], [10, 10]]);
  const sq = P([[0, 0], [10, 0], [10, 10], [0, 10]], true);
  const rs = G.trim(sq, [L(5, -1, 5, 11)], [10, 5]);
  assert.equal(rs.length, 1); assert.equal(rs[0].closed, false);
  assert.deepEqual(rs[0].pts.map((p) => p.map(Math.round)), [[5, 10], [0, 10], [0, 0], [5, 0]]);
});

test('extend line, arc, polyline', () => {
  const b = L(10, -5, 10, 5);
  const e = G.extend(L(0, 0, 5, 0), [b], [4, 0]);
  near(e.x2, 10); near(e.x1, 0);
  const s = G.extend(L(0, 0, 5, 0), [L(-3, -5, -3, 5)], [1, 0]);
  near(s.x1, -3);
  assert.equal(G.extend(L(0, 0, 5, 0), [L(-3, 1, -3, 5)], [1, 0]), null, 'bounded boundary missed');
  const ea = G.extend(A(0, 0, 5, 0, PI / 4), [L(-10, 4, 10, 4)], [4, 4]);
  near(ea.a2, Math.atan2(4, 3));
  const ep = G.extend(P([[0, 0], [5, 0], [5, 5]], false), [L(0, 8, 10, 8)], [5, 4]);
  nearPt(ep.pts[2], [5, 8]);
  const ec = G.extend(L(0, 0, 2, 0), [C(10, 0, 3)], [2, 0]);
  near(ec.x2, 7, 'nearest boundary intersection');
});

test('offset', () => {
  const o = G.offset(L(0, 0, 10, 0), 2, [5, 5]);
  near(o.y1, 2); near(o.y2, 2);
  near(G.offset(L(0, 0, 10, 0), 2, [5, -5]).y1, -2);
  near(G.offset(C(0, 0, 5), 1, [10, 0]).r, 6);
  near(G.offset(C(0, 0, 5), 1, [1, 0]).r, 4);
  assert.equal(G.offset(A(0, 0, 1, 0, 1), 2, [0, 0]), null);
  const sq = G.offset(P([[0, 0], [10, 0], [10, 10], [0, 10]], true), 1, [5, 5]);
  assert.deepEqual(sq.pts.map((p) => p.map((v) => Math.round(v * 1e6) / 1e6)), [[1, 1], [9, 1], [9, 9], [1, 9]]);
  const out = G.offset(P([[0, 0], [10, 0], [10, 10], [0, 10]], true), 1, [-3, 5]);
  nearPt(out.pts[0], [-1, -1]);
  const op = G.offset(P([[0, 0], [10, 0], [10, 10]], false), 1, [5, 1]);
  assert.deepEqual(op.pts.map((p) => p.map((v) => Math.round(v * 1e6) / 1e6)), [[0, 1], [9, 1], [9, 10]]);
});

test('transform: rotate, mirror arcs, text, insert', () => {
  const r = G.transform(L(1, 0, 2, 0, 'x'), G.matRotate(PI / 2, 0, 0));
  assert.equal(r.id, 'x'); nearPt([r.x2, r.y2], [0, 2]);
  const a = G.transform(A(0, 0, 5, 0, PI / 2), G.matMirror([0, 0], [0, 1]));
  near(a.a1, PI / 2); near(a.a2, PI);
  const b = G.transform(A(2, 0, 5, 0, PI / 2), G.matMirror([0, 0], [1, 0]));
  near(b.a1, 3 * PI / 2); near(b.a2, 0); near(b.cx, 2); near(b.r, 5);
  const sc = G.transform(A(0, 0, 5, 0, 1), G.matScale(2, 0, 0)); near(sc.r, 10);
  const comp = G.matMul(G.matTranslate(10, 0), G.matRotate(PI / 2));
  const cp = G.transform(L(1, 0, 1, 0), comp); nearPt([cp.x1, cp.y1], [10, 1]);
  const t = { id: 't', type: 'text', layer: '0', color: 256, x: 5, y: 0, h: 2, rot: 0, text: 'AB', align: 'left' };
  const tm = G.transform(t, G.matMirror([0, 0], [0, 1]));
  near(tm.x, -5); near(tm.rot, 0); assert.equal(tm.align, 'right');
  const th = G.transform(t, G.matMirror([0, 0], [1, 0]));
  near(th.rot, 0); near(th.y, -2, 'baseline moved so text sits in mirrored box');
  const ins = { id: 'i', type: 'insert', layer: '0', color: 256, block: 'B', x: 1, y: 0, sx: 1, sy: 1, rot: 0 };
  const im = G.transform(ins, G.matMirror([0, 0], [0, 1]));
  near(im.x, -1); near(im.sy * im.sx, -1);
  const doc = { blocks: { B: { base: [0, 0], ents: [L(0, 0, 2, 1)] } } };
  const direct = G.expandInsert(im, doc)[0];
  const ref = G.transform(G.expandInsert(ins, doc)[0], G.matMirror([0, 0], [0, 1]));
  nearPt([direct.x1, direct.y1], [ref.x1, ref.y1]); nearPt([direct.x2, direct.y2], [ref.x2, ref.y2]);
});

test('expandInsert inheritance, scaling, recursion', () => {
  const doc = {
    blocks: {
      IN: { base: [0, 0], ents: [{ ...L(0, 0, 1, 0), layer: '0', color: 256 }, { ...C(0, 0, 1), layer: 'W', color: 3 }] },
      OUT: { base: [1, 1], ents: [{ id: 'n', type: 'insert', layer: '0', color: 256, block: 'IN', x: 1, y: 1, sx: 2, sy: 2, rot: 0 }] },
      LOOP: { base: [0, 0], ents: [{ id: 'l', type: 'insert', layer: '0', color: 256, block: 'LOOP', x: 1, y: 0, sx: 1, sy: 1, rot: 0 }] },
    },
  };
  const ins = { id: 'o', type: 'insert', layer: 'L1', color: 5, block: 'OUT', x: 10, y: 10, sx: 1, sy: 1, rot: PI / 2 };
  const ents = G.expandInsert(ins, doc);
  assert.equal(ents.length, 2);
  const ln = ents.find((e) => e.type === 'line');
  assert.equal(ln.layer, 'L1'); assert.equal(ln.color, 5);
  nearPt([ln.x1, ln.y1], [10, 10]); nearPt([ln.x2, ln.y2], [10, 12]);
  const ci = ents.find((e) => e.type === 'circle');
  assert.equal(ci.layer, 'W'); assert.equal(ci.color, 3); near(ci.r, 2);
  const ns = G.expandInsert({ ...ins, block: 'IN', rot: 0, sx: 2, sy: 1 }, doc);
  assert.equal(ns.find((e) => e.layer === 'W').type, 'polyline', 'non-uniform circle approximated');
  assert.deepEqual(G.expandInsert({ ...ins, block: 'LOOP' }, doc), [], 'recursion limited');
  assert.deepEqual(G.expandInsert({ ...ins, block: 'NOPE' }, doc), []);
});

test('bbox', () => {
  assert.deepEqual(G.bbox(L(3, 4, 1, 2)), [1, 2, 3, 4]);
  assert.deepEqual(G.bbox(C(1, 1, 2)), [-1, -1, 3, 3]);
  const b = G.bbox(A(0, 0, 5, 0, PI / 2)); [0, 0, 5, 5].forEach((v, i) => near(b[i], v));
  const w = G.bbox(A(0, 0, 5, 3 * PI / 2, PI / 2)); [0, -5, 5, 5].forEach((v, i) => near(w[i], v));
  assert.deepEqual(G.bbox(P([[0, 0], [4, -1], [2, 3]])), [0, -1, 4, 3]);
  const doc = { blocks: { B: { base: [0, 0], ents: [L(0, 0, 2, 1)] } } };
  const ib = G.bbox({ id: 'i', type: 'insert', layer: '0', color: 256, block: 'B', x: 1, y: 1, sx: 2, sy: 2, rot: 0 }, doc);
  [1, 1, 5, 3].forEach((v, i) => near(ib[i], v));
  const tb = G.bbox({ id: 't', type: 'text', x: 0, y: 0, h: 2, rot: 0, text: 'ab', align: 'left' });
  near(tb[1], 0); near(tb[3], 2); assert.ok(tb[2] > 0);
});

test('snapPoints, nearest, dist', () => {
  const s = G.snapPoints(L(0, 0, 10, 0));
  assert.equal(s.end.length, 2); nearPt(s.mid[0], [5, 0]);
  const a = G.snapPoints(A(0, 0, 5, 0, PI));
  nearPt(a.cen[0], [0, 0]); nearPt(a.mid[0], [0, 5]); assert.equal(a.quad.length, 3);
  assert.equal(G.snapPoints(C(0, 0, 1)).quad.length, 4);
  const p = G.snapPoints(P([[0, 0], [2, 0], [2, 2]], true));
  assert.equal(p.end.length, 3); assert.equal(p.mid.length, 3);
  near(G.dist(L(0, 0, 10, 0), [5, 3]), 3);
  near(G.dist(C(0, 0, 5), [0, 8]), 3);
  near(G.dist(A(0, 0, 5, 0, PI / 2), [0, -5]), Math.hypot(5, 5));
  nearPt(G.nearest(A(0, 0, 5, 0, PI), [3, 4]), [3, 4]);
  near(G.dist({ id: 't', type: 'text', x: 0, y: 0, h: 2, rot: 0, text: 'abc', align: 'left' }, [1, 1]), 0);
});

test('dimGeometry linear/aligned/radius/diameter', () => {
  const doc = { dimStyle: { textH: 2.5, arrow: 2.5, ext: 1.25, gap: 0.625, dec: 2 } };
  const d = { id: 'd', type: 'dim', layer: '0', color: 256, kind: 'linear', p1: [0, 0], p2: [10, 0], p3: [5, 5] };
  const g = G.dimGeometry(d, doc);
  assert.equal(g.text.text, '10.00'); near(g.text.rot, 0);
  nearPt([g.text.x, g.text.y], [5, 5.625]);
  assert.equal(g.lines.length, 3);
  hasPt(g.lines.map((l) => [l[0], l[1]]), [0, 0.625], 'ext line starts after gap');
  hasPt(g.lines.map((l) => [l[2], l[3]]), [0, 6.25], 'ext line passes dim line');
  const ar = g.arrows.find((x) => Math.abs(x.p[0]) < E);
  nearPt(ar.p, [0, 5]); near(Math.cos(ar.ang), -1, 'arrow points to ext line');
  const v = G.dimGeometry({ ...d, p3: [15, 3], p2: [10, 4] }, doc);
  assert.equal(v.text.text, '4.00'); near(v.text.rot, PI / 2);
  assert.equal(G.measure({ ...d, p3: [15, 3], p2: [10, 4] }), 4);
  const al = G.dimGeometry({ ...d, kind: 'aligned', p1: [0, 0], p2: [3, 4], p3: [-4, 3], text: 'L=<>' }, doc);
  assert.equal(al.text.text, 'L=5.00'); near(al.text.rot, Math.atan2(4, 3));
  const lr = G.dimGeometry({ ...d, kind: 'aligned', p1: [10, 0], p2: [0, 0], p3: [5, -2] });
  near(lr.text.rot, 0, 'kept readable');
  assert.ok(lr.text.y > -2, 'text above dim line');
  const r = G.dimGeometry({ ...d, kind: 'radius', p1: [0, 0], p2: [5, 0], p3: [8, 0] }, { dimStyle: { dec: 1 } });
  assert.equal(r.text.text, 'R5.0'); assert.equal(r.arrows.length, 1); near(r.lines[0][2], 8);
  const dm = G.dimGeometry({ ...d, kind: 'diameter', p1: [0, 0], p2: [0, 5], p3: [0, 0] });
  assert.equal(dm.text.text, 'Ø10.00'); assert.equal(dm.arrows.length, 2); near(dm.text.rot, PI / 2);
  const ex = G.explode(d, doc);
  assert.equal(ex.filter((e) => e.type === 'text').length, 1);
  assert.equal(ex.filter((e) => e.type === 'polyline').length, 2);
  const bb = G.bbox(d, doc); assert.ok(bb[3] > 5.6 && bb[0] <= 0);
});

test('explode polyline', () => {
  const ls = G.explode(P([[0, 0], [1, 0], [1, 1]], true));
  assert.equal(ls.length, 3); assert.ok(ls.every((e) => e.type === 'line' && !e.pts));
});

test('fillet two lines (radius and sharp corner)', () => {
  const a = L(0, 0, 10, 0), b = L(12, 2, 12, 10);
  const r0 = G.filletLines(a, [5, 0], b, [12, 8], 0);
  nearPt([r0.e1.x2, r0.e1.y2], [12, 0], 'extended to corner'); nearPt([r0.e2.x2, r0.e2.y2], [12, 0]);
  assert.equal(r0.join, null); assert.equal(r0.e1.id, a.id);
  const r = G.filletLines(a, [5, 0], b, [12, 8], 2);
  nearPt([r.e1.x2, r.e1.y2], [10, 0]); nearPt([r.e2.x2, r.e2.y2], [12, 2]);
  assert.equal(r.join.type, 'arc'); near(r.join.cx, 10); near(r.join.cy, 2); near(r.join.r, 2);
  near(r.join.a1, 3 * PI / 2); near(r.join.a2, 0);
  const x = G.filletLines(L(-10, 0, 10, 0), [-5, 0], L(0, -10, 0, 10), [0, 5], 1); // crossing: keep picked halves
  nearPt([x.e1.x1, x.e1.y1], [-10, 0]); nearPt([x.e1.x2, x.e1.y2], [-1, 0]); nearPt([x.e2.x2, x.e2.y2], [0, 1]);
  assert.equal(G.filletLines(L(0, 0, 10, 0), [1, 0], L(0, 1, 10, 1), [1, 1], 1), null, 'parallel');
  assert.ok(G.filletLines(L(0, 0, 1, 0), [0.5, 0], L(1, 0, 1, 1), [1, 0.5], 5).tooBig);
});

test('chamfer two lines and polyline corners', () => {
  const r = G.chamferLines(L(0, 0, 10, 0), [2, 0], L(10, 0, 10, 10), [10, 8], 2, 3);
  nearPt([r.e1.x2, r.e1.y2], [8, 0]); nearPt([r.e2.x2, r.e2.y2], [10, 3]);
  assert.equal(r.join.type, 'line'); nearPt([r.join.x1, r.join.y1], [8, 0]); nearPt([r.join.x2, r.join.y2], [10, 3]);
  const sq = P([[0, 0], [10, 0], [10, 10], [0, 10]], true);
  const c = G.chamferPolyline(sq, 1);
  assert.equal(c.count, 4); assert.equal(c.ent.pts.length, 8); assert.equal(c.ent.closed, true); assert.equal(c.ent.id, sq.id);
  const f = G.filletPolyline(sq, 2);
  assert.equal(f.count, 4); assert.equal(f.ent.pts.length, 8); assert.equal(f.ent.pts.filter((p) => p[2]).length, 4, 'true arc segments');
  for (const p of f.ent.pts) assert.ok(p[0] >= -E && p[0] <= 10 + E && p[1] >= -E && p[1] <= 10 + E);
  hasPt(f.ent.pts, [2, 0]); hasPt(f.ent.pts, [0, 2]); hasPt(G.snapPoints(f.ent).mid, [10 - 2 + 2 * Math.cos(-PI / 4), 2 + 2 * Math.sin(-PI / 4)]);
  const open = G.filletPolyline(P([[0, 0], [10, 0], [10, 10]], false), 20);
  assert.equal(open.count, 0, 'radius too large is skipped');
});

test('break line, arc, circle, polyline', () => {
  const ln = L(0, 0, 10, 0);
  const b = G.breakEnt(ln, [3, 0], [6, 0]);
  assert.equal(b.length, 2); near(b[0].x2, 3); near(b[1].x1, 6); assert.equal(b[0].id, ln.id);
  assert.equal(G.breakEnt(ln, [4, 0], [4, 0]).length, 2, 'break at point');
  assert.equal(G.breakEnt(ln, [-5, 0], [6, 0]).length, 1, 'break off the end');
  const c = G.breakEnt(C(0, 0, 5), [5, 0], [0, 5]);
  assert.equal(c.length, 1); assert.equal(c[0].type, 'arc'); near(c[0].a1, PI / 2); near(c[0].a2, 0);
  const a = G.breakEnt(A(0, 0, 5, 0, PI), [5 * Math.cos(PI / 4), 5 * Math.sin(PI / 4)], [5 * Math.cos(PI / 2), 5]);
  assert.equal(a.length, 2); near(a[0].a2, PI / 4); near(a[1].a1, PI / 2);
  const pl = G.breakEnt(P([[0, 0], [10, 0], [10, 10]], false), [5, 0], [10, 5]);
  assert.equal(pl.length, 2); nearPt(pl[0].pts[1], [5, 0]); nearPt(pl[1].pts[0], [10, 5]);
  const sq = G.breakEnt(P([[0, 0], [10, 0], [10, 10], [0, 10]], true), [5, 0], [10, 5]);
  assert.equal(sq.length, 1); assert.equal(sq[0].closed, false); nearPt(sq[0].pts[0], [10, 5]); nearPt(sq[0].pts[sq[0].pts.length - 1], [5, 0]);
});

test('join chains, polygon, ellipse, stretch', () => {
  const ls = [L(0, 0, 10, 0), L(10, 10, 10, 0), P([[10, 10], [0, 10]], false), L(0, 10, 0, 0), L(50, 50, 60, 60)];
  const ch = G.joinChains(ls);
  assert.equal(ch.length, 1); assert.equal(ch[0].closed, true); assert.equal(ch[0].pts.length, 4); assert.equal(ch[0].ids.length, 4);
  const op = G.joinChains([L(0, 0, 1, 0), L(2, 0, 1, 0), L(5, 5, 6, 6)]);
  assert.equal(op.length, 1); assert.equal(op[0].closed, false); nearPt(op[0].pts[2], [2, 0]);
  const hx = G.polygonPts(6, [0, 0], 10, true, 0);
  assert.equal(hx.length, 6); nearPt(hx[0], [10, 0]); nearPt(hx[1], [5, Math.sqrt(75)]);
  const sqc = G.polygonPts(4, [0, 0], 5, false, 0);
  nearPt(sqc[0], [5, 5]);
  const e = G.polygonFromEdge(4, [0, 0], [10, 0]);
  nearPt(e[2], [10, 10]); nearPt(e[3], [0, 10]);
  const el = G.ellipsePts([0, 0], [10, 0], 5);
  assert.equal(el.length, 64); nearPt(el[0], [10, 0]); nearPt(el[16], [0, 5]);
  const r = [8, -1, 12, 11];
  const s = G.stretch(L(0, 0, 10, 0), r, 5, 0); near(s.x2, 15); near(s.x1, 0);
  assert.equal(G.stretch(L(0, 0, 1, 0), r, 5, 0), null);
  const ps = G.stretch(P([[0, 0], [10, 0], [10, 10], [0, 10]], true), r, 5, 0);
  nearPt(ps.pts[1], [15, 0]); nearPt(ps.pts[2], [15, 10]); nearPt(ps.pts[0], [0, 0]);
  const whole = G.stretch(C(10, 5, 1), r, 5, 0); near(whole.cx, 15);
  const ar = G.stretch(A(5, 0, 5, 0, PI), [9, -1, 11, 1], 2, 0);
  near(ar.cx + ar.r * Math.cos(ar.a1), 12); near(ar.cy + ar.r * Math.sin(ar.a1), 0);
});

console.log(`\n${n} tests passed`);
