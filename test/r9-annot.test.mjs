// Round 9 annotation: ordinate, arc length and jogged dimensions, tolerances, QDIM, DIMSPACE, FIND.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../web/geom.js';
import * as AN from '../web/annot.js';
import { findReplace } from '../web/r9.js';
import { writeDXF, parseDXF } from '../web/dxf.js';
import { boot, type, near, fresh, last, all } from './r9-dom.mjs';
import * as D from './r9-dom.mjs';

const doc0 = () => ({ layers: [{ name: '0', color: 7 }], ents: [], blocks: {} });

test('ordinate, arc length and jogged geometry and values', () => {
  const o = { type: 'dim', kind: 'ordinate', p1: [30, 10], p2: [30, 40], axis: 'x' };
  assert.equal(G.measure(o), 30);
  assert.equal(G.dimGeometry(o, doc0()).text.text, '30.00');
  assert.equal(G.measure({ ...o, axis: 'y' }), 10);
  const a = { type: 'dim', kind: 'arclen', c: [0, 0], r: 10, a1: 0, a2: Math.PI / 2, p3: [12, 12] };
  assert.ok(near(G.measure(a), 5 * Math.PI));
  const g = G.dimGeometry(a, doc0());
  assert.equal(g.arrows.length, 2); assert.equal(g.arcs.length, 2, 'dimension arc and the arc-length mark');
  const j = { type: 'dim', kind: 'jogged', c: [0, 0], p1: [40, 10], p2: [100, 0], p3: [80, 2], pj: [60, 0] };
  const gj = G.dimGeometry(j, doc0());
  assert.equal(gj.text.text, 'R100.00'); assert.equal(gj.lines.length, 3, 'override centre, jog, then on to the arc');
  const ex = G.explode(j, doc0()); assert.ok(ex.some((e) => e.type === 'text'));
});

test('tolerance display: symmetrical, deviation, limits', () => {
  const d = { layers: [], ents: [], blocks: {}, dimStyles: { Standard: { tol: true, tp: 0.1, tm: 0.1 } } };
  const e = { type: 'dim', kind: 'linear', p1: [0, 0], p2: [50, 0], p3: [25, 10] };
  assert.equal(G.dimGeometry(e, d).text.text, '50.00 \u00b10.10');
  d.dimStyles.Standard = AN.setTolMode({}, 'deviation', 0.2, 0.05);
  assert.equal(G.dimGeometry(e, d).text.text, '50.00 +0.20/-0.05');
  d.dimStyles.Standard = AN.setTolMode({}, 'limits', 0.2, 0.05);
  assert.equal(G.dimGeometry(e, d).text.text, '50.20/49.95');
  assert.equal(AN.tolMode(d.dimStyles.Standard), 'limits');
});

test('FIND / replace over text, mtext, attributes and dimension overrides', () => {
  const ents = [{ id: 'a', type: 'text', text: 'Door D1' }, { id: 'b', type: 'mtext', text: 'door frame' }, { id: 'c', type: 'insert', attribs: [{ tag: 'T', value: 'DOOR' }] }, { id: 'd', type: 'dim', text: '<> door' }];
  assert.equal(findReplace(ents, 'door', null).hits, 4);
  assert.equal(findReplace(ents, 'door', null, { matchCase: true }).hits, 2);
  const r = findReplace(ents, 'Door', 'Gate', { matchCase: true, whole: true });
  assert.equal(r.changed[0].text, 'Gate D1');
  assert.equal(findReplace(ents, 'DOOR', 'X').changed.find((e) => e.id === 'c').attribs[0].value, 'X');
});

test('new dimensions survive DXF as their drawn geometry', () => {
  const doc = { version: 1, layers: [{ name: '0', color: 7 }], current: '0', blocks: {}, ents: [{ id: 'o', type: 'dim', kind: 'arclen', layer: '0', color: 256, c: [0, 0], r: 10, a1: 0, a2: 1, p3: [14, 4] }] };
  for (const v of ['R12', 'R2000']) assert.ok(parseDXF(writeDXF(doc, { version: v })).ents.length >= 1);
});

test('boot', async () => { await boot(); assert.ok(D.L); });

test('DIMORDINATE, DIMARC, DIMJOGGED from the command line', async () => {
  await fresh();
  await type('DOR', '40,20', '40,60');
  let d = last('dim'); assert.equal(d.kind, 'ordinate'); assert.equal(d.axis, 'x'); assert.equal(G.measure(d), 40);
  await type('DOR', '40,20', 'Y', '90,25');
  d = last('dim'); assert.equal(d.axis, 'y'); assert.equal(G.measure(d), 20);
  await type('ARC', '100,0', '110,10', '120,0');
  await type('DAR', '110,10', '110,20');
  d = last('dim'); assert.equal(d.kind, 'arclen'); assert.ok(near(G.measure(d), 10 * Math.PI, 1e-6));
  await type('C', '200,0', '20');
  await type('DJO', '220,0', '260,40', '230,10', '205,5');
  d = last('dim'); assert.equal(d.kind, 'jogged'); assert.ok(near(G.measure(d), 20));
});

test('UCS origin is the ordinate datum', async () => {
  await fresh();
  await type('UCS', '10,10', '');
  await type('DOR', '40,20', '40,60'); // typed in the UCS
  const d = last('dim');
  await type('UCS', 'W');
  assert.deepEqual(d.p1, [50, 30], 'stored in world coordinates');
  assert.equal(G.measure(d), 40, 'measured from the UCS origin');
});

test('QDIM continuous and baseline, DIMSPACE', async () => {
  await fresh();
  await type('PL', '0,0', '10,0', '10,10', '30,10', '30,0', '50,0', '');
  await type('QDIM', '5,0', '', '25,30');
  assert.equal(all('dim').length, 3, 'x = 0, 10, 30, 50 → three continuous dims');
  assert.ok(all('dim').every((x) => x.dir === 'h'));
  await type('E', 'all', ''); await type('PL', '0,0', '10,0', '10,10', '30,10', '30,0', '50,0', '');
  await type('QDIM', '5,0', '', 'B', '25,30');
  const ds = all('dim'); assert.equal(ds.length, 3); assert.ok(ds.every((x) => x.p1[0] === 0), 'baseline from the first point');
  await type('DIMSPACE', ds[0].p3.join(','), ds[1].p3.join(','), ds[2].p3.join(','), '', '10');
  const ys = all('dim').map((x) => x.p3[1]).sort((a, b) => a - b);
  assert.ok(near(ys[1] - ys[0], 10) && near(ys[2] - ys[1], 10), ys.join(' '));
});

test('DIMTOL sets the current style; -FIND replaces text', async () => {
  await fresh();
  await type('DIMTOL', 'S', '0.05');
  const st = AN.dimStyleOf(D.L.doc, { style: D.L.doc.cdimstyle }); assert.equal(st.tol, true); assert.equal(st.tp, 0.05);
  await type('DIMTOL', 'N');
  await type('TEXT', '0,0', '2.5', '0', 'Room 101', ''); // TEXT keeps going until an empty line
  await type('-FIND', 'Room', 'Office', 'E');
  assert.equal(last('text').text, 'Office 101');
});
