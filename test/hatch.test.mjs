// Hatching, linetypes and lineweights.
import assert from 'node:assert/strict';
import * as G from '../web/geom.js';
import * as H from '../web/hatch.js';
import * as LT from '../web/linetype.js';
import { parseDXF, writeDXF } from '../web/dxf.js';
import { toSVG, toPDF } from '../web/export.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a}`);
const L = (x1, y1, x2, y2) => ({ id: G.newId(), type: 'line', layer: '0', color: 256, x1, y1, x2, y2 });
const C = (cx, cy, r) => ({ id: G.newId(), type: 'circle', layer: '0', color: 256, cx, cy, r });
const P = (pts, closed) => ({ id: G.newId(), type: 'polyline', layer: '0', color: 256, pts, closed });
let n = 0;
const test = (name, fn) => { fn(); n++; console.log('ok -', name); };

const rect = P([[0, 0], [100, 0], [100, 60], [0, 60]], true);
const hole = C(50, 30, 15);
const circA = Math.PI * 15 * 15;

test('boundary: rectangle with an inner circle becomes an island', () => {
  const R = H.buildRegions([rect, hole]);
  const out = R.pick([10, 10]);
  assert.equal(out.length, 2, 'outer loop + island');
  near(Math.abs(H.loopArea(out[0])), 6000, 1e-6, 'outer');
  near(H.hatchArea(out), 6000 - circA, circA * 0.01, 'area minus island');
  assert.ok(!H.pointInLoops(out, [50, 30]), 'centre of the island is not filled');
  assert.ok(H.pointInLoops(out, [10, 10]), 'picked point is filled');
  const inner = R.pick([50, 30]);
  assert.equal(inner.length, 1);
  near(H.hatchArea(inner), circA, circA * 0.01, 'inside the circle');
  assert.equal(R.pick([200, 200]), null, 'outside everything');
  assert.equal(R.pick([10, 10], 'ignore').length, 1, 'ignore style drops islands');
});

test('boundary: crossing lines make faces; dangling ends ignored', () => {
  const ents = [L(0, 0, 100, 0), L(100, 0, 100, 100), L(100, 100, 0, 100), L(0, 100, 0, 0), L(50, -10, 50, 110), L(-10, 50, 110, 50)];
  const R = H.buildRegions(ents);
  const q = R.pick([25, 75]);
  assert.equal(q.length, 1);
  near(Math.abs(H.loopArea(q[0])), 2500, 1e-6, 'quarter square');
  const xs = q[0].map((p) => p[0]), ys = q[0].map((p) => p[1]);
  assert.deepEqual([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], [0, 50, 50, 100]);
});

test('boundary: nested islands alternate (normal) or stop at the first (outer)', () => {
  const ents = [rect, hole, P([[45, 25], [55, 25], [55, 35], [45, 35]], true)];
  const R = H.buildRegions(ents);
  assert.equal(R.pick([5, 5]).length, 3, 'normal keeps island-in-island');
  assert.equal(R.pick([5, 5], 'outer').length, 2, 'outer keeps only the outermost island');
  assert.ok(H.pointInLoops(R.pick([5, 5]), [50, 30]), 'inner square is filled again');
});

test('select objects: closed objects and chained lines', () => {
  const loops = H.loopsFromObjects([rect, hole]);
  assert.equal(loops.length, 2);
  const tri = H.loopsFromObjects([L(0, 0, 10, 0), L(10, 0, 5, 8), L(0, 0, 5, 8)]);
  assert.equal(tri.length, 1); near(Math.abs(H.loopArea(tri[0])), 40, 1e-9);
});

test('pattern clipping: segment counts and even-odd', () => {
  const sq = [[0, 0], [31.75, 0], [31.75, 31.75], [0, 31.75]];
  const lineH = H.hatchSegments({ loops: [sq], pattern: 'LINE', scale: 1, angle: 0 });
  assert.equal(lineH.count, 10, 'ten rows in a 10-spacing square (a row on the lower edge counts, the top one does not)');
  const net = H.hatchSegments({ loops: [sq], pattern: 'NET', scale: 1, angle: 0 });
  assert.equal(net.count, 20);
  for (let i = 0; i < lineH.count; i++) near(Math.hypot(lineH.segs[i * 4 + 2] - lineH.segs[i * 4], lineH.segs[i * 4 + 3] - lineH.segs[i * 4 + 1]), 31.75, 1e-9, 'full width');
  const scaled = H.hatchSegments({ loops: [sq], pattern: 'LINE', scale: 2, angle: 0 });
  assert.equal(scaled.count, 5, 'scale 2 doubles the spacing');
  const rot = H.hatchSegments({ loops: [sq], pattern: 'LINE', scale: 1, angle: Math.PI / 2 });
  assert.equal(rot.count, 10, 'rotated 90°');
  for (let i = 0; i < rot.count; i++) near(rot.segs[i * 4], rot.segs[i * 4 + 2], 1e-9, 'vertical');
  // island: a horizontal line through the hole is split in two
  const withHole = H.hatchSegments({ loops: [[[0, 0], [100, 0], [100, 60], [0, 60]], [[40, 20], [60, 20], [60, 40], [40, 40]]], pattern: 'LINE', scale: 10 / 3.175, angle: 0 });
  assert.equal(withHole.count, 8, 'rows at y=0..50; rows at 20 and 30 are split by the hole');
  const solid = H.hatchSegments({ loops: [sq], pattern: 'SOLID' });
  assert.ok(solid.solid && solid.count === 0);
  const dots = H.hatchSegments({ loops: [sq], pattern: 'DOTS', scale: 1, angle: 0 });
  assert.ok(dots.count > 50 && dots.segs[0] === dots.segs[2] && dots.segs[1] === dots.segs[3], 'dots are zero-length segments');
  for (const name of Object.keys(H.PATTERNS)) { const r = H.hatchSegments({ loops: [sq], pattern: name, scale: 1, angle: 0.3 }); assert.ok(r.solid || r.count > 0, name); }
  const dense = H.hatchSegments({ loops: [[[0, 0], [1e6, 0], [1e6, 1e6], [0, 1e6]]], pattern: 'ANSI31', scale: 1 });
  assert.ok(dense.dense, 'over-dense patterns are flagged, not hung');
});

test('solid trapezoids cover the filled area', () => {
  const loops = [[[0, 0], [100, 0], [100, 60], [0, 60]], [[40, 20], [60, 20], [60, 40], [40, 40]]];
  const tz = H.solidTrapezoids(loops);
  const area = tz.reduce((t, q) => t + Math.abs(H.loopArea(q)), 0);
  near(area, 6000 - 400, 1e-9);
});

test('hatch entity in geom: bbox, pick, transform, explode', () => {
  const h = { id: 'h', type: 'hatch', layer: '0', color: 256, loops: [[[0, 0], [10, 0], [10, 10], [0, 10]]], pattern: 'ANSI31', scale: 1, angle: 0 };
  assert.deepEqual(G.bbox(h), [0, 0, 10, 10]);
  assert.equal(G.dist(h, [5, 5]), 0);
  near(G.dist(h, [15, 5]), 5, 1e-9);
  const t = G.transform(h, G.matMul(G.matTranslate(100, 0), G.matScale(2)));
  assert.deepEqual(G.bbox(t), [100, 0, 120, 20]);
  assert.equal(t.scale, 2);
  const r = G.transform(h, G.matRotate(Math.PI / 2));
  near(r.angle, Math.PI / 2, 1e-12);
  const parts = G.explode(h);
  assert.ok(parts.length > 3 && parts.every((e) => e.type === 'line' && e.id));
});

test('linetypes: dash arrays, resolution and dash walking', () => {
  assert.deepEqual(LT.toDashArray([12, -6]), [12, 6]);
  assert.deepEqual(LT.toDashArray([12, -6, 0, -6], 0.5), [6, 3, 0, 3]);
  assert.deepEqual(LT.toDashArray([-2, 4]), [4, 2], 'a leading gap folds round to the end');
  assert.deepEqual(LT.toDashArray([]), []);
  const doc = { layers: [{ name: '0', color: 7 }, { name: 'H', color: 1, ltype: 'HIDDEN', lw: 50 }], linetypes: LT.defaultLinetypes(), ltscale: 2 };
  assert.equal(LT.effectiveLtypeName({ layer: 'H' }, doc), 'HIDDEN');
  assert.deepEqual(LT.effectivePattern({ layer: 'H', ltscale: 0.5 }, doc), [6, -3]);
  assert.deepEqual(LT.effectivePattern({ layer: '0' }, doc), []);
  assert.deepEqual(LT.effectivePattern({ layer: '0', ltype: 'ByBlock' }, doc, { layer: 'H' }), [12, -6]);
  assert.equal(LT.effectiveLwMM({ layer: 'H' }, doc), 0.5);
  assert.equal(LT.effectiveLwMM({ layer: '0' }, doc), 0.25);
  assert.equal(LT.effectiveLwMM({ layer: 'H', lw: 13 }, doc), 0.13);
  assert.equal(LT.parseLineweight('0.31'), 30);
  assert.equal(LT.parseLineweight('bylayer'), -1);
  assert.equal(LT.parseLineweight('3'), null);
  const pieces = LT.dashPath([[0, 0], [10, 0], [10, 10]], [4, -2]);
  assert.equal(pieces.length, 4, 'dashes run on around the corner');
  assert.deepEqual(pieces[1], [[6, 0], [10, 0]]);
  assert.deepEqual(pieces[2], [[10, 2], [10, 6]]);
  assert.deepEqual(LT.currentProps({ celtype: 'DASHED', celweight: 35 }), { ltype: 'DASHED', lw: 35 });
});

// A hand-written R2000 file: a solid hatch with a polyline path + an edge path (lines and an arc),
// a pattern hatch, and a hatch with a pattern we do not have (its definition lines come from the file).
const R2000 = [
  '0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1015', '9', '$LTSCALE', '40', '2.5', '9', '$CELTYPE', '6', 'HIDDEN', '9', '$CELWEIGHT', '370', '35', '0', 'ENDSEC',
  '0', 'SECTION', '2', 'TABLES',
  '0', 'TABLE', '2', 'LTYPE', '70', '2',
  '0', 'LTYPE', '2', 'HIDDEN', '70', '0', '3', 'Hidden __ __', '72', '65', '73', '2', '40', '9.0', '49', '6.0', '74', '0', '49', '-3.0', '74', '0',
  '0', 'LTYPE', '2', 'MyDots', '70', '0', '3', 'dots', '72', '65', '73', '2', '40', '2.0', '49', '0.0', '74', '0', '49', '-2.0', '74', '0',
  '0', 'ENDTAB',
  '0', 'TABLE', '2', 'LAYER', '70', '1',
  '0', 'LAYER', '2', 'Hid', '70', '0', '62', '3', '6', 'HIDDEN', '370', '50',
  '0', 'ENDTAB', '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'LINE', '8', 'Hid', '6', 'MYDOTS', '370', '18', '48', '0.5', '10', '0', '20', '0', '30', '0', '11', '10', '21', '0', '31', '0',
  '0', 'HATCH', '5', '2A', '100', 'AcDbEntity', '8', '0', '62', '1', '100', 'AcDbHatch', '10', '0', '20', '0', '30', '0', '210', '0', '220', '0', '230', '1',
  '2', 'SOLID', '70', '1', '71', '0', '91', '2',
  '92', '7', '72', '0', '73', '1', '93', '4', '10', '0', '20', '0', '10', '100', '20', '0', '10', '100', '20', '60', '10', '0', '20', '60', '97', '0',
  '92', '1', '93', '4',
  '72', '1', '10', '40', '20', '20', '11', '60', '21', '20',
  '72', '2', '10', '60', '20', '30', '40', '10', '50', '270', '51', '90', '73', '1',
  '72', '1', '10', '60', '20', '40', '11', '40', '21', '40',
  '72', '1', '10', '40', '20', '40', '11', '40', '21', '20',
  '97', '0',
  '75', '0', '76', '1', '98', '1', '10', '10', '20', '10',
  '0', 'HATCH', '8', '0', '100', 'AcDbHatch', '10', '0', '20', '0', '30', '0', '2', 'ANSI31', '70', '0', '71', '0', '91', '1',
  '92', '3', '72', '0', '73', '1', '93', '3', '10', '200', '20', '0', '10', '260', '20', '0', '10', '230', '20', '40', '97', '0',
  '75', '1', '76', '1', '52', '30.0', '41', '2.0', '77', '0', '78', '1', '53', '75.0', '43', '0', '44', '0', '45', '-6.1337', '46', '1.6435', '79', '0', '98', '0',
  '0', 'HATCH', '8', '0', '100', 'AcDbHatch', '10', '0', '20', '0', '30', '0', '2', 'STRIPE', '70', '0', '71', '0', '91', '1',
  '92', '3', '72', '0', '73', '1', '93', '4', '10', '300', '20', '0', '10', '340', '20', '0', '10', '340', '20', '40', '10', '300', '20', '40', '97', '0',
  '75', '0', '76', '1', '52', '0.0', '41', '2.0', '77', '0', '78', '1', '53', '0.0', '43', '0', '44', '0', '45', '0', '46', '10', '79', '2', '49', '8', '49', '-4', '98', '0',
  '0', 'ENDSEC', '0', 'EOF', ''].join('\r\n');

test('DXF: R2000 HATCH, LTYPE, lineweight and linetype scale are read', () => {
  const d = parseDXF(R2000);
  const hs = d.ents.filter((e) => e.type === 'hatch');
  assert.equal(hs.length, 3);
  const [s, a, u] = hs;
  assert.equal(s.pattern, 'SOLID'); assert.equal(s.color, 1); assert.equal(s.loops.length, 2);
  near(H.hatchArea(s.loops), 6000 - (400 + Math.PI * 100 / 2), 2, 'solid area: rectangle minus a D-shaped island');
  assert.ok(Math.max(...s.loops[1].map((p) => p[0])) > 69.9, 'arc edge bulges to x=70');
  assert.equal(a.pattern, 'ANSI31'); near(a.scale, 2, 1e-12); near(a.angle, Math.PI / 6, 1e-12); assert.equal(a.style, 'outer');
  assert.equal(u.pattern, 'STRIPE'); assert.ok(u.patdef && u.patdef.length === 1);
  near(u.patdef[0].d[1], 5, 1e-9, 'offset back at scale 1'); assert.deepEqual(u.patdef[0].dash, [4, -2]);
  const seg = H.hatchSegments(u);
  assert.ok(seg.count > 0 && !seg.solid, 'own definition renders');
  assert.equal(d.ltscale, 2.5); assert.equal(d.celtype, 'HIDDEN'); assert.equal(d.celweight, 35);
  assert.deepEqual(d.linetypes.HIDDEN.pattern, [6, -3]);
  assert.deepEqual(d.linetypes.MyDots.pattern, [0, -2]);
  const layer = d.layers.find((l) => l.name === 'Hid');
  assert.equal(layer.ltype, 'HIDDEN'); assert.equal(layer.lw, 50); assert.equal(layer.lineweight, 0.5);
  const line = d.ents.find((e) => e.type === 'line');
  assert.equal(line.ltype, 'MyDots', 'name matched to the table spelling'); assert.equal(line.lw, 18); assert.equal(line.ltscale, 0.5);
});

test('DXF: R12 round trip keeps hatches, linetypes and lineweights', () => {
  const doc = parseDXF(R2000);
  doc.lwdisplay = true;
  doc.ents.push({ id: 'z', type: 'circle', layer: '0', color: 256, cx: 0, cy: 0, r: 5, ltype: 'ByBlock', lw: -3 });
  const txt = writeDXF(doc);
  assert.ok(txt.includes('AC1009') && !/\n *0\r\nHATCH\r\n/.test(txt), 'R12 has no HATCH entity');
  assert.ok(/\n *2\r\n\*X1\r\n/.test(txt), 'anonymous hatch block written');
  assert.ok(/\n *0\r\nSOLID\r\n/.test(txt) && /\n *1001\r\n2DCAD\r\n/.test(txt), 'solids + our extended data');
  const back = parseDXF(txt);
  const hs = back.ents.filter((e) => e.type === 'hatch');
  assert.equal(hs.length, 3, 'hatches come back as hatches');
  assert.equal(Object.keys(back.blocks).filter((b) => b.startsWith('*X')).length, 0, 'their drawn blocks are dropped');
  assert.equal(hs[1].pattern, 'ANSI31'); near(hs[1].angle, Math.PI / 6, 1e-9); near(hs[1].scale, 2, 1e-12); assert.equal(hs[1].style, 'outer');
  assert.ok(hs[2].patdef && hs[2].patdef[0].dash.length === 2, 'own pattern definition kept');
  near(H.hatchArea(hs[0].loops), H.hatchArea(doc.ents.filter((e) => e.type === 'hatch')[0].loops), 1e-6, 'loops kept');
  assert.equal(back.ltscale, 2.5); assert.equal(back.celtype, 'HIDDEN'); assert.equal(back.celweight, 35); assert.equal(back.lwdisplay, true);
  assert.deepEqual(back.linetypes.MyDots.pattern, [0, -2]);
  const line = back.ents.find((e) => e.type === 'line');
  assert.equal(line.ltype, 'MyDots'); assert.equal(line.lw, 18); assert.equal(line.ltscale, 0.5);
  const layer = back.layers.find((l) => l.name === 'Hid');
  assert.equal(layer.ltype, 'HIDDEN'); assert.equal(layer.lw, 50);
  const circ = back.ents.find((e) => e.type === 'circle');
  assert.equal(circ.ltype, 'ByBlock'); assert.equal(circ.lw, -3);
});

test('export: SVG/PDF draw hatches, dashes and lineweights', () => {
  const doc = {
    layers: [{ name: '0', color: 7, visible: true }], blocks: {}, linetypes: LT.defaultLinetypes(), ltscale: 1,
    ents: [
      { type: 'line', layer: '0', color: 1, x1: 0, y1: 0, x2: 100, y2: 0, ltype: 'DASHED', lw: 50 },
      { type: 'hatch', layer: '0', color: 3, loops: [[[0, 0], [50, 0], [50, 50], [0, 50]]], pattern: 'SOLID' },
      { type: 'hatch', layer: '0', color: 5, loops: [[[60, 0], [100, 0], [100, 40], [60, 40]]], pattern: 'ANSI31', scale: 1, angle: 0 },
    ],
  };
  const svg = toSVG(doc, { bg: 'white' });
  assert.ok(svg.includes('stroke-dasharray="12 6"'), 'dash array in drawing units');
  assert.ok(svg.includes('fill-rule="evenodd"'), 'solid hatch filled even-odd');
  assert.ok(/<path d="M[^"]+" stroke="#0000ff"/.test(svg), 'pattern lines as one stroked path');
  const pdf = Buffer.from(toPDF(doc)).toString('latin1');
  assert.ok(/\[[\d. ]+\] 0 d/.test(pdf), 'PDF dash operator');
  assert.ok(/ f\*/.test(pdf), 'PDF even-odd fill');
  assert.ok(pdf.includes(`${(0.5 * 72 / 25.4).toFixed(3).replace(/0+$/, '')} w`), '0.50 mm printed at its true width');
});

console.log(`\n${n} tests passed`);
