// Round 9 drawing objects: wipeouts, multilines (MLINE / MLSTYLE / MLEDIT), DRAWORDER, and how they export.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../web/r9geom.js';
import * as G from '../web/geom.js';
import { toSVG, toPDF } from '../web/export.js';
import { writeDXF, parseDXF } from '../web/dxf.js';
import { boot, type, near, fresh, last, all } from './r9-dom.mjs';
import * as D from './r9-dom.mjs';

test('multiline geometry: two mitred lines, justification and scale', () => {
  const e = { type: 'mline', pts: [[0, 0], [10, 0], [10, 10]], scale: 2, just: 'zero' };
  const [a, b] = R.mlineEnts(e, {});
  assert.deepEqual(a.pts[0].map((v) => +v.toFixed(9)), [0, 1]);
  assert.deepEqual(a.pts[1].map((v) => +v.toFixed(9)), [9, 1], 'inner corner mitred');
  assert.deepEqual(b.pts[1].map((v) => +v.toFixed(9)), [11, -1]);
  const top = R.mlineEnts({ ...e, just: 'top' }, {});
  assert.ok(near(top[0].pts[0][1], 0), 'Top: the top line runs through the picked points');
  const bb = G.bbox(e, {}); assert.ok(near(bb[0], 0) && near(bb[2], 11));
  const ex = G.explode(e, {}); assert.equal(ex.length, 4); assert.ok(ex.every((x) => x.type === 'line'));
  const M = G.matMirror([0, 0], [0, 1]);
  const key = (list) => list.flatMap((x) => x.pts).map((p) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`).sort().join(' ');
  assert.equal(key(R.mlineEnts(G.transform(e, M), {})), key(R.mlineEnts(e, {}).map((x) => G.transform(x, M))), 'mirrored band = band of the mirrored multiline');
});

test('boot', async () => { await boot(); assert.ok(D.L); });

test('MLINE with options, MLSTYLE and MLEDIT corner joint / add vertex / cross', async () => {
  await fresh();
  await type('ML', 'J', 'Z', 'S', '10', '0,0', '100,0', '');
  let m = last('mline');
  assert.equal(m.just, 'zero'); assert.equal(m.scale, 10); assert.equal(m.pts.length, 2);
  await type('ML', '100,50', '100,100', '');
  await type('MLEDIT', 'CJ', '95,5', '105,55');
  assert.equal(all('mline').length, 1, 'corner joint merges the two multilines');
  m = last('mline'); assert.equal(m.pts.length, 3); assert.ok(near(m.pts[1][0], 100) && near(m.pts[1][1], 0));
  await type('MLEDIT', 'AV', '50,5', '');
  assert.equal(last('mline').pts.length, 4);
  await type('MLEDIT', 'DV', '50,5', '');
  assert.equal(last('mline').pts.length, 3);
  await type('MLSTYLE', 'N', 'WALL3', '1,0,-1', 'Y', '');
  assert.ok(D.L.doc.mlstyles.WALL3); assert.equal(D.L.doc.cmlstyle, 'WALL3');
  await type('ML', '0,-50', '200,-50', '');
  assert.equal(last('mline').style, 'WALL3');
  assert.equal(G.proxyEnts(last('mline'), D.L.doc).length, 5, 'three lines and two caps');
  await type('MLSTYLE', 'S', 'STANDARD', '');
  await fresh();
  await type('ML', '-50,0', '50,0', ''); await type('ML', '0,-50', '0,50', '');
  await type('MLEDIT', 'OC', '-40,5', '5,40');
  assert.equal(all('mline').length, 0); assert.ok(all('line').length >= 8, 'both multilines opened into lines');
});

test('WIPEOUT by points and from a polyline, frames on/off, draw order', async () => {
  await fresh();
  await type('WIPEOUT', '0,0', '10,0', '10,10', '0,10', '');
  const w = last('wipeout'); assert.equal(w.pts.length, 4);
  await type('REC', '20,0', '30,10');
  await type('WIPEOUT', 'P', '20,5', 'Y');
  assert.equal(all('wipeout').length, 2); assert.equal(all('polyline').length, 0);
  await type('WIPEOUT', 'F', 'OFF');
  assert.equal(D.L.doc.wipeoutFrame, 0);
  await type('L', '-5,5', '40,5', '');
  await type('DRAWORDER', '-5,5', '', 'B');
  assert.equal(D.L.doc.ents[0].type, 'line', 'sent to the back');
  await type('DR', '-5,5', '', 'F');
  assert.equal(D.L.doc.ents.at(-1).type, 'line');
});

test('wipeouts, regions and multilines in SVG, PDF and DXF', () => {
  const doc = { version: 1, layers: [{ name: '0', color: 7 }], current: '0', blocks: {}, ents: [
    { id: 'a', type: 'line', layer: '0', color: 256, x1: 0, y1: 0, x2: 10, y2: 10 },
    { id: 'w', type: 'wipeout', layer: '0', color: 256, pts: [[2, 2], [8, 2], [8, 8], [2, 8]] },
    { id: 'r', type: 'region', layer: '0', color: 256, loops: [[[20, 0], [30, 0], [30, 10]]] },
    { id: 'm', type: 'mline', layer: '0', color: 256, pts: [[0, 20], [20, 20]], scale: 2 },
    { id: 'd', type: 'dim', kind: 'ordinate', layer: '0', color: 256, p1: [5, 5], p2: [5, 30], axis: 'x' },
    { id: 'p', type: 'polyline', layer: '0', color: 256, pts: [[0, 40], [10, 40]], closed: false, cw: 1.5 },
  ] };
  const svg = toSVG(doc);
  assert.ok(svg.includes('fill="#ffffff"') || /<path[^>]*fill="#ffffff"/.test(svg) || svg.includes('#ffffff'));
  assert.ok(svg.includes('stroke-width="1.5"'), 'polyline width in drawing units');
  const pdf = new TextDecoder('latin1').decode(toPDF(doc));
  assert.ok(pdf.includes('f*'), 'wipeout filled'); assert.ok(pdf.startsWith('%PDF'));
  for (const v of ['R12', 'R2000']) {
    const back = parseDXF(writeDXF(doc, { version: v }));
    assert.ok(back.ents.length >= 5, `${v}: everything comes back as something`);
    const pl = back.ents.find((e) => e.type === 'polyline' && e.cw);
    assert.ok(pl && near(pl.cw, 1.5), `${v}: constant width survives`);
  }
});
