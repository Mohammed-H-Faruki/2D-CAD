// Round 11: polyline arcs (bulges) and widths, true ellipses, fillet / chamfer with arcs, layer states, XCLIP,
// command aliases, DIMBREAK, SPELL — geometry, DXF round trips and the command-line flows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../web/geom.js';
import * as BU from '../web/bulge.js';
import * as X from '../web/r11lib.js';
import * as R from '../web/r9geom.js';
import { writeDXF, parseDXF } from '../web/dxf.js';
import { toSVG, toPDF } from '../web/export.js';
import * as HT from '../web/hatch.js';
import { boot, type, near, tick } from './r9-dom.mjs';
import * as D from './r9-dom.mjs';

const PI = Math.PI, TAU = 2 * PI;
const nearPt = (a, b, t = 1e-6) => assert.ok(near(a[0], b[0], t) && near(a[1], b[1], t), `${JSON.stringify(a)} ≈ ${JSON.stringify(b)}`);
const hasPt = (list, p, t = 1e-6) => assert.ok(list.some((q) => near(q[0], p[0], t) && near(q[1], p[1], t)), `${JSON.stringify(p)} in ${JSON.stringify(list)}`);
const pl = (pts, closed = false) => ({ id: 'p' + Math.random(), type: 'polyline', layer: '0', color: 256, pts, closed });
const ln = (x1, y1, x2, y2) => ({ id: 'l' + Math.random(), type: 'line', layer: '0', color: 256, x1, y1, x2, y2 });
const ell = (o) => ({ id: 'e' + Math.random(), type: 'ellipse', layer: '0', color: 256, cx: 0, cy: 0, mx: 10, my: 0, ratio: 0.5, a1: 0, a2: TAU, ...o });
const docOf = (ents) => ({ version: 1, layers: [{ name: '0', color: 7, visible: true, locked: false }], current: '0', blocks: {}, ents, dimStyle: { textH: 2.5, arrow: 2.5, ext: 1.25, gap: 0.625, dec: 2 } });
// slot: (0,0)→(10,0), half circle up to (10,10) bulging right, back to (0,10), half circle to the start
const slot = () => pl([[0, 0], [10, 0, 1], [10, 10], [0, 10, 1]], true);

test('bulge maths: arc, points, tangents, bulge from tangent / three points / centre', () => {
  const A = BU.bulgeArc([0, 0], [10, 0], 1);
  nearPt(A.c, [5, 0]); assert.ok(near(A.r, 5));
  nearPt(BU.segPoint([0, 0], [10, 0], 1, 0.5), [5, -5]);
  nearPt(BU.segPoint([0, 0], [10, 0], -1, 0.5), [5, 5]);
  assert.ok(near(BU.segLength([0, 0], [10, 0], 1), 5 * PI));
  assert.ok(near(BU.bulgeFromTangent([0, 0], [0, -1], [10, 0]), 1), 'tangent down → CCW semicircle');
  assert.ok(near(BU.bulgeFrom3([0, 0], [5, 5], [10, 0]), -1));
  const k = BU.bulgeFromCentre([10, 0], [0, 0], [0, 5], true); nearPt(k.end, [0, 10]); assert.ok(near(k.b, Math.tan(PI / 8)));
  assert.ok(near(BU.polyArea(slot().pts), 100 + 25 * PI), 'slot area: square + two half discs');
  const rv = BU.reversePts(slot().pts, true);
  assert.ok(near(Math.abs(BU.polyArea(rv)), 100 + 25 * PI) && BU.polyArea(rv) < 0, 'reversed slot keeps its area, turns clockwise');
});

test('bulged polylines: bbox, snaps, nearest, intersections, explode, mirror, area', () => {
  const s = slot();
  assert.deepEqual(G.bbox(s).map((v) => +v.toFixed(9)), [-5, 0, 15, 10]);
  const sp = G.snapPoints(s);
  hasPt(sp.mid, [15, 5]); hasPt(sp.mid, [-5, 5]); hasPt(sp.cen, [10, 5]); hasPt(sp.cen, [0, 5]);
  nearPt(G.nearest(s, [20, 5]), [15, 5]);
  assert.ok(near(G.dist(s, [20, 5]), 5));
  const x = G.intersect(s, ln(-20, 5, 20, 5));
  hasPt(x, [15, 5]); hasPt(x, [-5, 5]); assert.equal(x.length, 2);
  const parts = G.explode(s);
  assert.deepEqual(parts.map((e) => e.type), ['line', 'arc', 'line', 'arc']);
  assert.ok(near(parts[1].r, 5) && near(parts[1].cx, 10));
  const m = G.transform(s, G.matMirror([0, 0], [0, 1]));
  assert.ok(m.pts[1][2] === -1, 'mirror flips the bulge sign');
  nearPt(G.snapPoints(m).mid.find((p) => p[0] < -14), [-15, 5]);
  const sh = R.shapeOf(s); assert.ok(near(sh.area, 100 + 25 * PI, 1e-9) && near(sh.perimeter, 20 + 10 * PI, 1e-9));
});

test('bulged polylines: offset, trim, extend, break, join, fillet, PEDIT fit / decurve / reverse', () => {
  const s = slot();
  const out = G.offset(s, 1, [20, 5]); // outside
  assert.ok(out.closed); assert.equal(out.pts.filter((p) => p[2]).length, 2);
  nearPt(G.nearest(out, [30, 5]), [16, 5]);
  const inn = G.offset(s, 1, [5, 5]); nearPt(G.nearest(inn, [30, 5]), [14, 5]);
  // trim the right half circle with a vertical line at x = 12
  const t = G.trim(s, [ln(12, -20, 12, 30)], [15, 5]);
  assert.equal(t.length, 1); assert.ok(!t[0].closed);
  assert.ok(G.bbox(t[0])[2] <= 12 + 1e-9, 'the part right of x = 12 is gone');
  assert.ok(t[0].pts.some((p) => p[2]), 'the cut arcs keep true bulges');
  // extend an open polyline ending in an arc round its circle to a line
  const op = pl([[0, 0], [10, 0, Math.tan(PI / 8)], [15, 5]]); // quarter arc, centre (10,5)
  const ex = G.extend(op, [ln(-20, 10, 40, 10)], [15, 5]);
  nearPt(ex.pts.at(-1), [10, 10]); assert.ok(near(ex.pts[1][2], 1), 'now a half circle');
  const br = G.breakEnt(op, [5, 0], [5, 0]); assert.equal(br.length, 2);
  // join a line and an arc into one polyline with an arc segment
  const ch = G.joinChains([ln(0, 0, 10, 0), { id: 'a', type: 'arc', cx: 10, cy: 5, r: 5, a1: -PI / 2, a2: PI / 2 }, ln(0, 10, 10, 10)]);
  assert.equal(ch.length, 1); assert.equal(ch[0].pts.length, 4); assert.ok(near(ch[0].pts[1][2], 1));
  const f = G.filletPolyline(pl([[0, 0], [10, 0], [10, 10]]), 2);
  assert.equal(f.count, 1); assert.equal(f.ent.pts.length, 4); assert.ok(near(f.ent.pts[1][2], Math.tan(PI / 8)));
  nearPt(G.snapPoints(f.ent).cen[0], [8, 2]);
  // PEDIT Fit: pairs of tangent arcs through every vertex; Decurve straightens
  const fit = R.fitPts([[0, 0], [10, 5], [20, 0], [30, 5]], false);
  assert.equal(fit.length, 7); assert.ok(fit.slice(0, -1).every((p) => p[2]));
  for (let i = 1; i < fit.length - 1; i++) {
    const a = BU.segTangent(fit[i - 1], fit[i], fit[i - 1][2], 1), b = BU.segTangent(fit[i], fit[i + 1], fit[i][2], 0);
    assert.ok(near(a[0], b[0], 1e-9) && near(a[1], b[1], 1e-9), 'smooth at ' + i);
  }
  assert.ok(BU.straightPts(fit).every((p) => p.length === 2));
  const rv = R.reverseEnt({ ...op, widths: [[0, 1], [1, 2]] });
  nearPt(rv.pts[0], [15, 5]); assert.ok(near(rv.pts[0][2], -Math.tan(PI / 8))); assert.deepEqual(rv.widths, [[2, 1], [1, 0]]);
});

test('true ellipses: bbox, snaps, nearest, intersections (refined), trim, break, offset, mirror', () => {
  const e = ell({ mx: 6, my: 8 }); // major 10 along (0.6,0.8), minor 5
  const b = G.bbox(e), hx = Math.sqrt(36 + 0.25 * 64), hy = Math.sqrt(64 + 0.25 * 36);
  assert.ok(near(b[2], hx, 1e-9) && near(b[3], hy, 1e-9));
  const s = G.snapPoints(e); hasPt(s.cen, [0, 0]); hasPt(s.quad, [6, 8]); hasPt(s.quad, [-4, 3]);
  const e0 = ell();
  nearPt(G.nearest(e0, [0, 9]), [0, 5]); assert.ok(near(G.dist(e0, [13, 0]), 3, 1e-9));
  const x = G.intersect(e0, ln(-20, 2, 20, 2));
  assert.equal(x.length, 2); hasPt(x, [Math.sqrt(100 * (1 - 4 / 25)), 2], 1e-9);
  const xc = G.intersect(e0, { type: 'circle', cx: 10, cy: 0, r: 3 });
  for (const p of xc) { assert.ok(near(Math.hypot(p[0] - 10, p[1]), 3, 1e-9)); assert.ok(near((p[0] / 10) ** 2 + (p[1] / 5) ** 2, 1, 1e-9)); }
  const t = G.trim(e0, [ln(0, -20, 0, 20)], [10, 0]);
  assert.equal(t.length, 1); assert.equal(t[0].type, 'ellipse'); assert.ok(near(t[0].a1, PI / 2) && near(t[0].a2, 3 * PI / 2));
  const br = G.breakEnt(t[0], BU.ellPoint(t[0], PI * 0.75), BU.ellPoint(t[0], PI * 1.25));
  assert.equal(br.length, 2); assert.ok(near(br[0].a2, PI * 0.75, 1e-6));
  const o = G.offset(e0, 1, [20, 0]); assert.equal(o.type, 'polyline'); nearPt(G.nearest(o, [20, 0]), [11, 0], 1e-3);
  const m = G.transform(t[0], G.matMirror([0, 0], [0, 1]));
  hasPt(G.snapPoints(m).end, [0, 5]); hasPt(G.snapPoints(m).end, [0, -5]); nearPt(G.snapPoints(m).mid[0], [10, 0]);
  assert.ok(near(R.shapeOf(e0).area, PI * 50, 1e-9));
});

test('fillet and chamfer between lines, arcs and circles; no-trim mode', () => {
  const L1 = ln(0, 0, 20, 0), A = { id: 'a', type: 'arc', cx: 0, cy: 0, r: 10, a1: 0.2, a2: 2 };
  const f = G.filletCurves(L1, [15, 0], A, [-5, 8], 2);
  assert.ok(near(f.join.r, 2)); assert.ok(near(Math.hypot(f.join.cx, f.join.cy), 12), 'fillet centre 12 from the arc centre');
  assert.ok(near(f.e1.x1, f.join.cx), 'line ends under the fillet centre'); assert.ok(f.e2.a1 < 0.2, 'arc extended to the tangent point');
  const C = { id: 'c', type: 'circle', cx: 0, cy: 10, r: 5 };
  const fc = G.filletCurves(ln(-20, 0, 20, 0), [-15, 0], C, [-3, 7], 3);
  assert.equal(fc.e2.type, 'circle'); assert.ok(near(Math.hypot(fc.join.cx, fc.join.cy - 10), 8));
  assert.deepEqual(G.filletCurves(ln(-20, 0, 20, 0), [-15, 0], C, [-3, 7], 2), { tooBig: true });
  const aa = G.filletCurves({ id: 'a1', type: 'arc', cx: 0, cy: 0, r: 10, a1: 0, a2: PI }, [0, 10], { id: 'a2', type: 'arc', cx: 15, cy: 0, r: 10, a1: 0, a2: PI }, [15, 10], 2);
  assert.ok(near(Math.hypot(aa.join.cx, aa.join.cy), 12) && near(Math.hypot(aa.join.cx - 15, aa.join.cy), 12));
  const nt = G.filletCurves(L1, [15, 0], A, [-5, 8], 2, false);
  assert.equal(nt.e1, L1); assert.equal(nt.e2, A); assert.ok(nt.join);
  const ch = G.chamferCurves(ln(0, 0, 20, 0), [18, 0], { id: 'a', type: 'arc', cx: 0, cy: 0, r: 10, a1: 0, a2: 2 }, [-5, 8], 2, 2);
  nearPt([ch.e1.x1, ch.e1.y1], [12, 0]); assert.ok(near(ch.e2.a1, 0.2)); assert.equal(ch.join.type, 'line');
});

test('DXF round trips: bulged polylines, widths and ellipses in R12 and R2000', () => {
  const b = Math.tan(PI / 8);
  const doc = docOf([
    { id: 'p', type: 'polyline', layer: '0', color: 256, pts: [[0, 0], [10, 0, b], [20, 10], [0, 10, -0.5]], closed: true },
    { id: 'w', type: 'polyline', layer: '0', color: 256, pts: [[0, 20], [10, 20], [20, 30]], closed: false, widths: [[0, 2], [2, 2]] },
    { id: 'c', type: 'polyline', layer: '0', color: 256, pts: [[0, 40], [10, 40, 1], [10, 50]], closed: false, cw: 0.5 },
    ell({ id: 'e', cx: 5, cy: 5, mx: 10, my: 2, ratio: 0.4, a1: 0.5, a2: 4 }),
    ell({ id: 'f', cx: -5, cy: 5, mx: 0, my: 3 }),
  ]);
  for (const ver of ['R12', 'R2000']) {
    const txt = writeDXF(doc, ver === 'R2000' ? { version: 'R2000' } : undefined);
    if (ver === 'R12') assert.ok(!/\n\s*ELLIPSE\r?\n/.test(txt), 'R12 has no ELLIPSE entity');
    else assert.ok(/\nELLIPSE\r?\n/.test(txt) && /\nLWPOLYLINE\r?\n/.test(txt));
    const d = parseDXF(txt);
    const p = d.ents.find((e) => e.type === 'polyline' && e.closed);
    assert.equal(p.pts.length, 4, ver); assert.ok(near(p.pts[1][2], b, 1e-8) && near(p.pts[3][2], -0.5, 1e-8), ver + ' bulges stay bulges');
    assert.deepEqual(d.ents.find((e) => e.widths).widths, [[0, 2], [2, 2]]);
    assert.ok(near(d.ents.find((e) => e.cw).cw, 0.5));
    const es = d.ents.filter((e) => e.type === 'ellipse');
    assert.equal(es.length, 2, ver + ' ellipses come back as ellipses');
    const e1 = es.find((e) => near(e.cx, 5));
    assert.ok(near(e1.mx, 10) && near(e1.my, 2) && near(e1.ratio, 0.4) && near(e1.a1, 0.5) && near(e1.a2, 4), ver);
    assert.ok(BU.ellFull(es.find((e) => near(e.cx, -5))));
  }
  // a foreign R2000 LWPOLYLINE with a bulge and an ELLIPSE (extrusion 0,0,-1 mirrors it)
  const g = (...a) => a.map(String);
  const src = [...g(0, 'SECTION', 2, 'ENTITIES'), ...g(0, 'LWPOLYLINE', 8, '0', 90, 2, 70, 0, 10, 0, 20, 0, 42, 1, 10, 10, 20, 0),
    ...g(0, 'ELLIPSE', 8, '0', 10, 3, 20, 0, 30, 0, 11, 2, 21, 0, 31, 0, 210, 0, 220, 0, 230, -1, 40, 0.5, 41, 0, 42, PI / 2), ...g(0, 'ENDSEC', 0, 'EOF')].join('\n');
  const d2 = parseDXF(src);
  const lw = d2.ents.find((e) => e.type === 'polyline'); assert.deepEqual(lw.pts, [[0, 0, 1], [10, 0]]);
  const el = d2.ents.find((e) => e.type === 'ellipse'); nearPt([el.cx, el.cy], [-3, 0]);
  hasPt(G.snapPoints(el).end, [-5, 0]); hasPt(G.snapPoints(el).end, [-3, 1]);
});

test('exports draw arcs, widths and ellipses', () => {
  const doc = docOf([slot(), { ...pl([[0, 20], [10, 20], [20, 30]]), widths: [[0, 2], [2, 2]] }, ell({ cx: 30, cy: 0 })]);
  const svg = toSVG(doc, {}); assert.ok(svg.length > 200 && !/NaN/.test(svg));
  const pdf = toPDF(doc, { paper: 'A4' }); assert.ok(pdf.length > 300);
  assert.equal(BU.widthOutlines(doc.ents[1]).length, 2);
  const loops = HT.loopsFromObjects([slot(), ell({ cx: 30, cy: 0 })]);
  assert.equal(loops.length, 2); assert.ok(near(Math.abs(HT.loopArea(loops[0])), 100 + 25 * PI, 0.5), 'hatch boundary follows the arcs');
});

test('layer states, alias files, XCLIP clipping, dimension breaks, spelling (library)', () => {
  const d = docOf([]); d.layers.push({ name: 'A', color: 1, visible: true, locked: false }, { name: 'B', color: 2, visible: true, locked: false });
  assert.equal(X.saveState(d, 'Plan', 'all on'), null);
  d.layers = d.layers.map((L) => (L.name === 'A' ? { ...L, visible: false, color: 5 } : L));
  assert.equal(X.restoreState(d, 'plan', { props: ['visible'] }), null);
  assert.equal(d.layers.find((L) => L.name === 'A').visible, true); assert.equal(d.layers.find((L) => L.name === 'A').color, 5, 'colour not restored');
  X.restoreState(d, 'Plan'); assert.equal(d.layers.find((L) => L.name === 'A').color, 1);
  const json = X.exportStates(d, 'Plan');
  const d2 = docOf([]); const r = X.importStates(d2, json);
  assert.deepEqual(r.names, ['Plan']); assert.equal(r.added, 2); assert.ok(d2.layers.some((L) => L.name === 'B'));
  assert.equal(X.renameState(d2, 'Plan', 'Base'), null); assert.deepEqual(X.stateNames(d2), ['Base']);
  assert.equal(X.deleteState(d2, 'base'), null); assert.deepEqual(X.stateNames(d2), []);
  assert.ok(X.importStates(d2, 'nope').error);
  // aliases in PGP line format
  const m = X.parsePGP('; mine\r\nZZ,  *ZOOM\nKK,*line ; comment\nbad line\n');
  assert.deepEqual(m, { ZZ: 'ZOOM', KK: 'LINE' });
  assert.deepEqual(X.parsePGP(X.formatPGP(m)), m);
  assert.ok(X.aliasError('Q Q', 'LINE', { LINE: 1 })); assert.ok(X.aliasError('QQ', 'NOPE', { LINE: 1 })); assert.equal(X.aliasError('QQ', '*line', { LINE: 1 }), null);
  // clipping to a polygon
  const P = [[0, 0], [10, 0], [10, 10], [0, 10]];
  const c = X.clipToPolygon([ln(-5, 5, 15, 5), ln(20, 20, 30, 30), { id: 't', type: 'text', x: 5, y: 5, h: 1, text: 'in' }, { id: 'u', type: 'text', x: 50, y: 5, h: 1, text: 'out' }, { id: 'k', type: 'circle', cx: 5, cy: 5, r: 2 }], P, (e) => G.bbox(e));
  assert.equal(c.length, 3); const cut = c.find((e) => e.type === 'polyline'); nearPt(cut.pts[0], [0, 5]); nearPt(cut.pts.at(-1), [10, 5]);
  assert.ok(c.some((e) => e.type === 'circle'), 'wholly inside stays a circle');
  // breaking dimension lines
  const br = X.breakLines([[0, 0, 10, 0], [0, 5, 0, 9]], ['d', 'e'], [[5, 0]], 2);
  assert.deepEqual(br.lines.map((l) => l.map((v) => +v.toFixed(9))), [[0, 0, 4, 0], [6, 0, 10, 0], [0, 5, 0, 9]]); assert.deepEqual(br.kinds, ['d', 'd', 'e']);
  // spelling
  assert.ok(X.known('drawing') && X.known('Walls') && X.known('dimensions') && X.known('fillets') && X.known('A4') && X.known('HVAC'));
  assert.ok(!X.known('walll') && !X.known('dimensoin'));
  assert.ok(X.suggest('walll').includes('wall')); assert.equal(X.suggest('Dimensoin')[0], 'Dimension');
  const w = X.misspelled('{\\fArial|b1;Concreet} slab\\Pbeem');
  assert.deepEqual(w.map((x) => x.word), ['Concreet', 'beem']);
  assert.equal(X.replaceAt('a beem here', 2, 'beem', 'beam'), 'a beam here');
});

test('dimension breaks follow the dimension and show in its geometry', () => {
  const doc = docOf([]);
  const dim = { id: 'd', type: 'dim', kind: 'linear', layer: '0', color: 256, p1: [0, 0], p2: [20, 0], p3: [10, 10] };
  const plain = G.dimGeometry(dim, doc).lines.length;
  const withB = { ...dim, breaks: [{ p: [10, 10], size: 2 }] };
  assert.equal(G.dimGeometry(withB, doc).lines.length, plain + 1, 'the dimension line is split');
  const moved = G.transform(withB, G.matTranslate(5, 0)); nearPt(moved.breaks[0].p, [15, 10]);
});

test('UI: PLINE arcs and widths, ELLIPSE arc, FILLET line + arc with TRIMMODE', async () => {
  const L = await boot();
  await type('E', 'all', '');
  await type('PL', '0,0', '10,0', 'A', '10,10', 'L', '0,10', 'A', 'CL');
  let p = D.last('polyline');
  assert.ok(p.closed); assert.equal(p.pts.length, 4); assert.ok(near(p.pts[1][2], 1) && near(p.pts[3][2], 1), JSON.stringify(p.pts));
  assert.ok(near(BU.polyArea(p.pts), 100 + 25 * PI));
  await type('PL', '0,20', 'W', '0', '2', '10,20', '20,20', 'A', 'S', '25,25', '30,20', '');
  p = D.last('polyline');
  assert.deepEqual(p.widths, [[0, 2], [2, 2], [2, 2]]); assert.ok(near(p.pts[2][2], -1), 'second point arc: half circle (clockwise)');
  assert.equal(L.settings.plineW, 2, 'the last width is remembered for the next polyline'); L.settings.plineW = 0;
  await type('PL', '0,40', 'A', 'CE', '0,45', 'A', '90', 'R', '10', 'A', '180', '', '');
  p = D.last('polyline'); nearPt(p.pts[1], [5, 45]); assert.equal(p.pts.length, 3);
  await type('PL', '0,60', '10,60', 'L', '5', 'H', '1', '', '20,60', '');
  p = D.last('polyline'); nearPt(p.pts[2], [15, 60]); assert.deepEqual(p.widths.at(-1), [2, 2]);
  await type('E', 'all', '');
  await type('EL', 'A', '0,0', '20,0', '5', '0', '90');
  const e = D.last('ellipse'); assert.ok(e && !BU.ellFull(e)); nearPt(BU.ellPoint(e, e.a1), [0, 0]); nearPt(BU.ellPoint(e, e.a2), [10, -5]); // angles from the first axis point
  await type('EL', 'C', '50,0', '60,0', 'R', '60');
  assert.ok(near(D.last('ellipse').ratio, 0.5));
  await type('E', 'all', '');
  await type('L', '0,0', '20,0', '', 'ARC', 'C', '0,0', '10,0', '-5,8.66');
  const arc = D.last('arc'), line = D.last('line');
  await type('TRIMMODE', '0', 'F', 'R', '2', '15,0', '-5,8.66');
  assert.equal(D.all('arc').length, 2, 'no-trim: originals stay, fillet arc added'); assert.equal(L.doc.ents.find((x) => x.id === line.id).x1, 0);
  await type('U', 'TRIMMODE', '1', 'F', 'R', '2', '15,0', '-5,8.66'); // the radius set inside the undone FILLET went back too (FILLETRAD lives in the drawing)
  const f = D.all('arc').find((a) => near(a.r, 2)); assert.ok(f);
  assert.ok(near(L.doc.ents.find((x) => x.id === line.id).x1, f.cx, 1e-6), 'line trimmed to the fillet');
  assert.ok(L.doc.ents.find((x) => x.id === arc.id).a1 < 0.3);
  await type('E', 'all', '');
});

test('UI: -LAYERSTATE, XCLIP, -ALIASEDIT, DIMBREAK, SPELL', async () => {
  const L = D.L;
  await type('-LA', 'N', 'Walls', '', '-LAYERSTATE', 'S', 'All on', '');
  assert.ok(L.doc.layerStates['All on']);
  await type('-LA', 'OFF', 'Walls', '', '-LAYERSTATE', 'R', 'All on', '');
  assert.notEqual(L.doc.layers.find((x) => x.name === 'Walls').visible, false);
  // XCLIP a block reference
  L.doc.blocks.K = { base: [0, 0], ents: [{ id: 'k1', type: 'line', layer: '0', color: 256, x1: 0, y1: 0, x2: 100, y2: 0 }, { id: 'k2', type: 'circle', layer: '0', color: 256, cx: 80, cy: 0, r: 5 }] };
  await type('INSERT', 'K', '0,0', '', '', '');
  let ins = D.last('insert'); assert.ok(ins);
  await type('XCLIP', '50,0', '', '', 'R', '-10,-10', '50,10');
  ins = L.doc.ents.find((e) => e.id === ins.id);
  assert.ok(ins.xclip && ins.xclip.pts.length === 4);
  const kids = G.expandInsert(ins, L.doc);
  assert.ok(kids.every((k) => G.bbox(k, L.doc)[2] <= 50 + 1e-9), 'clipped at x = 50'); assert.ok(!kids.some((k) => k.type === 'circle'));
  await type('XCLIP', '20,0', '', 'OFF'); assert.equal(L.doc.ents.find((e) => e.id === ins.id).xclip.on, false);
  await type('XCLIP', '20,0', '', 'D'); assert.ok(!L.doc.ents.find((e) => e.id === ins.id).xclip);
  await type('E', 'all', '');
  // the dialogs open (and close) without trouble
  for (const k of ['LAYERSTATE', 'ALIASEDIT']) { L.runCommand(k); await tick(); L.closeDialog(); }
  // aliases
  await type('-ALIASEDIT', 'Add', 'QQ', 'CIRCLE', '');
  await type('QQ', '0,0', '3');
  assert.equal(D.last('circle').r, 3);
  await type('-ALIASEDIT', 'Delete', 'QQ', '');
  await type('E', 'all', '');
  // DIMBREAK where a line crosses the dimension line
  await type('DIMLIN', '0,0', '40,0', '20,10');
  await type('L', '20,-5', '20,20', '');
  const dim = D.last('dim');
  await type('DIMBREAK', '30,10', '');
  const db = L.doc.ents.find((e) => e.id === dim.id);
  assert.ok(Array.isArray(db.breaks) && db.breaks.length >= 1); nearPt(db.breaks[0].p, [20, 10]);
  await type('DIMBREAK', '30,10', 'R'); assert.ok(!L.doc.ents.find((e) => e.id === dim.id).breaks);
  await type('E', 'all', '');
  // spelling, with the dialog answered by code
  const R11 = await import('../web/r11.js');
  const answers = [{ action: 'change' }];
  R11.HOOKS.spellDialog = async (q) => ({ ...answers.shift(), to: q.suggestions[0] });
  await type('TEXT', '0,0', '2.5', '0', 'The beam is concreet', '');
  await type('SPELL', 'all', '');
  await tick();
  assert.equal(D.last('text').text, 'The beam is concrete');
  assert.equal(X.suggest('concreet')[0], 'concrete');
  await type('E', 'all', '');
});
