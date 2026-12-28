// Round 9 editing: ALIGN, REVERSE, PEDIT, BOUNDARY, REGION booleans, ROTATE / SCALE Reference, BLEND.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../web/r9geom.js';
import { boot, type, near, fresh, last, all } from './r9-dom.mjs';
import * as D from './r9-dom.mjs';

test('alignMatrix maps the first pair and turns onto the second, with optional scale', () => {
  const M = R.alignMatrix([0, 0], [10, 10], [1, 0], [10, 12], true);
  const ap = (p) => [M[0] * p[0] + M[2] * p[1] + M[4], M[1] * p[0] + M[3] * p[1] + M[5]];
  assert.deepEqual(ap([0, 0]).map((v) => +v.toFixed(9)), [10, 10]);
  assert.deepEqual(ap([1, 0]).map((v) => +v.toFixed(9)), [10, 12]);
});

test('region booleans: union and subtract of overlapping squares, holes kept', () => {
  const a = [[0, 0], [10, 0], [10, 10], [0, 10]], b = [[5, 5], [15, 5], [15, 15], [5, 15]];
  const area = (loops) => R.shapeOf({ type: 'region', loops }).area;
  assert.ok(near(area(R.regionBoolean([a], [b], 'union')), 175, 1e-6));
  assert.ok(near(area(R.regionBoolean([a], [b], 'subtract')), 75, 1e-6));
  assert.ok(near(area(R.regionBoolean([a], [b], 'intersect')), 25, 1e-6));
  const inner = [[3, 3], [7, 3], [7, 7], [3, 7]];
  const holed = R.regionBoolean([a], [inner], 'subtract');
  assert.equal(holed.length, 2); assert.ok(near(area(holed), 84, 1e-6));
});

test('PEDIT fit / spline keep the vertices for Decurve', () => {
  const v = [[0, 0], [10, 10], [20, 0], [30, 10]];
  assert.ok(R.fitPts(v, false).length > v.length);
  const sp = R.splineFramePts(v, false);
  assert.deepEqual(sp[0], [0, 0]); assert.deepEqual(sp[sp.length - 1], [30, 10]);
});

test('boot', async () => { await boot(); assert.ok(D.L); });

test('ALIGN with two pairs and scaling', async () => {
  await fresh();
  await type('L', '0,0', '10,0', '');
  await type('AL', '5,0', '', '0,0', '100,100', '10,0', '100,120', '', 'Y');
  const l = last('line');
  assert.ok(near(l.x1, 100) && near(l.y1, 100) && near(l.x2, 100) && near(l.y2, 120), JSON.stringify(l));
});

test('REVERSE flips a polyline', async () => {
  await fresh();
  await type('PL', '0,0', '10,0', '10,10', '');
  await type('REVERSE', '5,0', '');
  assert.deepEqual(last('polyline').pts[0], [10, 10]);
});

test('PEDIT: line to polyline, join, width, close, fit, decurve, undo', async () => {
  await fresh();
  await type('L', '0,0', '10,0', ''); await type('L', '10,0', '10,10', ''); await type('L', '10,10', '0,10', '');
  await type('PE', '5,0', 'Y', 'J', '10,5', '5,10', '', 'W', '2', 'C', '');
  const p = last('polyline');
  assert.equal(all('line').length, 0); assert.equal(p.pts.length, 4); assert.equal(p.closed, true); assert.equal(p.cw, 2);
  await type('PE', '0,5', 'F', '');
  const f = last('polyline'); assert.ok(f.pfit && f.pts.length > 4);
  await type('PE', '0,5', 'D', 'U', '');
  assert.ok(last('polyline').pfit, 'Undo inside PEDIT brings back the fit');
  await type('PE', '0,5', 'D', '');
  assert.equal(last('polyline').pts.length, 4);
});

test('PEDIT Multiple and Edit vertex', async () => {
  await fresh();
  await type('PL', '0,0', '10,0', '20,0', '');
  await type('PE', '5,0', 'E', 'N', 'M', '10,5', 'X', '');
  assert.deepEqual(last('polyline').pts[1], [10, 5]);
  await type('PL', '0,20', '10,20', '');
  await type('PE', 'M', '5,20', '15,2.5', '', 'C', '');
  assert.ok(all('polyline').every((p) => p.closed));
});

test('BOUNDARY makes a closed polyline (or a region) from a picked area', async () => {
  await fresh();
  await type('L', '0,0', '20,0', '20,20', '0,20', 'C');
  await type('-BO', '10,10', '');
  const p = last('polyline');
  assert.ok(p && p.closed && near(Math.abs(R.polyArea(p.pts)), 400, 1e-6));
  await type('-BO', 'O', 'R', '10,10', '');
  assert.ok(last('region'));
  D.L.settings.boType = 'Polyline';
});

test('REGION, UNION and SUBTRACT', async () => {
  await fresh();
  await type('REC', '0,0', '10,10'); await type('REC', '5,5', '15,15'); await type('C', '30,0', '2');
  await type('REG', 'all', '');
  assert.equal(all('region').length, 3);
  await type('UNI', '0,2', '15,10', '');
  assert.equal(all('region').length, 2);
  const u = all('region').find((r) => r.loops[0].some((p) => p[0] === 15));
  assert.ok(near(R.shapeOf(u).area, 175, 1e-6));
  await type('REC', '2,2', '4,4'); await type('REG', '2,3', '');
  await type('SU', '0,2', '', '2,3', '');
  const s = all('region').find((r) => r.loops.length === 2);
  assert.ok(s && near(R.shapeOf(s).area, 171, 1e-6));
});

test('ROTATE and SCALE with Reference and Copy', async () => {
  await fresh();
  await type('L', '0,0', '10,0', '');
  await type('RO', '5,0', '', '0,0', 'R', '0', '90');
  const l = last('line'); assert.ok(near(l.x2, 0, 1e-9) && near(l.y2, 10, 1e-9));
  await type('SC', '0,5', '', '0,0', 'R', '10', '25');
  const k = last('line'); assert.ok(near(k.y2, 25, 1e-9));
  await type('SC', '0,5', '', '0,0', 'C', '2');
  assert.equal(all('line').length, 2, 'Copy keeps the original');
  await type('RO', '0,5', '', '0,0', '90');
  assert.equal(all('line').length, 2);
});

test('BLEND joins two line ends with a smooth curve', async () => {
  await fresh();
  await type('L', '0,0', '10,0', ''); await type('L', '20,10', '30,10', '');
  await type('BLEND', '9,0', '21,10');
  const b = last('polyline');
  assert.ok(b); assert.deepEqual(b.pts[0], [10, 0]); assert.deepEqual(b.pts[b.pts.length - 1], [20, 10]);
});
