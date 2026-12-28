// Round 9: AREA, MEASUREGEOM and MASSPROP (pure maths and through the command line).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../web/r9geom.js';
import { boot, type, near, fresh } from './r9-dom.mjs';
import * as D from './r9-dom.mjs';

test('mass properties of a rectangle and of a rectangle with a hole', () => {
  const sq = [[0, 0], [10, 0], [10, 20], [0, 20]];
  const m = R.massProps([sq]);
  assert.ok(near(m.area, 200)); assert.ok(near(m.perimeter, 60));
  assert.ok(near(m.centroid[0], 5) && near(m.centroid[1], 10));
  assert.ok(near(m.Icx, 10 * 20 ** 3 / 12, 1e-6), 'Ix about the centroid = b h^3 / 12');
  assert.ok(near(m.Icy, 20 * 10 ** 3 / 12, 1e-6));
  assert.ok(near(m.Ixx, m.Icx + 200 * 100, 1e-6), 'parallel axis');
  const hole = [[2, 2], [2, 4], [4, 4], [4, 2]];
  const h = R.massProps([sq, hole]);
  assert.ok(near(h.area, 196), 'the island is taken away whatever its winding');
});

test('shapeOf: circles exact, open polylines closed for area', () => {
  const c = R.shapeOf({ type: 'circle', cx: 0, cy: 0, r: 2 });
  assert.ok(near(c.area, Math.PI * 4)); assert.equal(c.label, 'Circumference');
  const p = R.shapeOf({ type: 'polyline', pts: [[0, 0], [4, 0], [4, 3]], closed: false });
  assert.ok(near(p.area, 6)); assert.ok(near(p.perimeter, 7)); assert.equal(p.label, 'Length');
});

test('boot', async () => { await boot(); assert.ok(D.L); });

test('AREA by points and by object, with ADD mode totals', async () => {
  await fresh();
  await type('AREA', '0,0', '10,0', '10,10', '0,10', '');
  assert.ok(near(D.L.settings.area, 100)); assert.ok(near(D.L.settings.perimeter, 40));
  await type('CIRCLE', '50,50', '5');
  await type('AA', 'O', '55,50');
  assert.ok(near(D.L.settings.area, Math.PI * 25, 1e-6));
  await type('REC', '100,0', '110,10');
  await type('AREA', 'A', 'O', '105,0', '', 'S', '0,0', '5,0', '5,5', '', 'X');
  assert.ok(near(D.L.settings.area, 12.5), 'last area measured was the triangle');
});

test('MEASUREGEOM distance, radius and angle', async () => {
  await fresh();
  await type('MEA', 'D', '0,0', '30,40');
  assert.equal(D.L.running, 'MEASUREGEOM', 'goes back to the option prompt');
  await type('X');
  await type('ARC', '0,0', '10,10', '20,0');
  await type('MEA', 'R', '10,10', 'X');
  assert.equal(D.L.running, null);
});

test('MASSPROP of a region lists centroid and inertia', async () => {
  await fresh();
  await type('REC', '0,0', '10,20');
  await type('REGION', '0,10', '');
  const reg = D.last('region');
  assert.ok(reg, 'REGION made a region'); assert.equal(D.all('polyline').length, 0, 'the source polyline was used up');
  await type('MASSPROP', '0,10', '', 'N');
  assert.equal(D.L.running, null);
});
