// Round 22: object snap as AutoSnap does it — running snaps out of the box (OSMODE 4135: endpoint, midpoint, center,
// intersection, extension), the marker, magnet and tooltip while a point is asked for, with real pointer moves on the
// canvas of a high-DPI screen (devicePixelRatio 1.5, as a Windows laptop at 150%).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as X from '../web/r14lib.js';
import { boot, type, all, press, tick } from './r9-dom.mjs';

globalThis.window.devicePixelRatio = 1.5;
let L;
const ov = () => document.querySelector('#ov');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** A pointer move to a world point plus a screen offset in CSS pixels, then a frame for the overlay. */
async function hover(wx, wy, dx = 0, dy = 0) {
  const s = L.view.w2s(wx, wy), r = ov().getBoundingClientRect();
  const ev = { clientX: r.left + s[0] + dx, clientY: r.top + s[1] + dy, buttons: 0, button: 0, shiftKey: false, ctrlKey: false, pointerId: 1, pointerType: 'mouse', preventDefault() {}, stopPropagation() {} };
  ov().dispatch('pointerenter', ev); ov().dispatch('pointermove', ev);
  await tick(); await tick();
  return L.snapShown;
}
async function click() {
  const ev = { clientX: 0, clientY: 0, buttons: 1, button: 0, shiftKey: false, ctrlKey: false, pointerId: 1, preventDefault() {}, stopPropagation() {} };
  ov().dispatch('pointerdown', { ...ev, clientX: lastXY[0], clientY: lastXY[1] }); await tick();
  ov().dispatch('pointerup', { ...ev, buttons: 0, clientX: lastXY[0], clientY: lastXY[1] }); await tick();
}
let lastXY = [0, 0];
async function hoverAt(wx, wy, dx = 0, dy = 0) { const s = L.view.w2s(wx, wy), r = ov().getBoundingClientRect(); lastXY = [r.left + s[0] + dx, r.top + s[1] + dy]; return hover(wx, wy, dx, dy); }
const near = (a, b, t = 1e-9) => Math.abs(a - b) <= t;

test('defaults: OSMODE 4135 (no Nearest), AUTOSNAP 63, APERTURE 10, booted at DPR 1.5', async () => {
  L = await boot();
  assert.equal(L.view.dpr, 1.5);
  assert.equal(X.OSMODE_DEFAULT, 4135);
  assert.equal(L.r14.getVar('OSMODE') & 16383, 4135);
  assert.deepEqual(X.osmodeKinds(4135).sort(), ['cen', 'end', 'ext', 'int', 'mid']);
  assert.equal(L.r14.getVar('AUTOSNAP'), 63);
  assert.equal(L.r14.getVar('APERTURE'), 10);
});

test('LINE: hovering near a line\'s midpoint shows the triangle, pulls the crosshair there and a click takes it', async () => {
  await type('LINE', '0,0', '100,0', '');
  L.view.fit([-50, -60, 200, 60]); await tick();
  await type('LINE'); await tick();
  const m = await hoverAt(50, 0, 4, -3); // 5 CSS px off the midpoint
  assert.ok(m, 'a snap is shown');
  assert.equal(m.kind, 'mid');
  assert.ok(near(m.pt[0], 50) && near(m.pt[1], 0), JSON.stringify(m.pt));
  assert.ok(m.at, 'marker drawn');
  const S = L.view.w2s(50, 0);
  assert.ok(near(m.cross[0], S[0], 1e-6) && near(m.cross[1], S[1], 1e-6), 'magnet: the crosshair sits on the midpoint');
  assert.match(m.tip, /Midpoint/);
  await click();
  await hoverAt(100, 30, 2, 1); // second point away from anything
  await click();
  await press('Escape');
  const ln = all('line').at(-1);
  assert.ok(near(ln.x1, 50) && near(ln.y1, 0), `picked the snapped point ${ln.x1},${ln.y1}`);
});

test('endpoint square, nothing outside the aperture, center from the curve of a circle', async () => {
  await type('CIRCLE', '150,0', '20');
  await type('LINE'); await tick();
  const e = await hoverAt(100, 0, -3, 4);
  assert.equal(e && e.kind, 'end'); assert.match(e.tip, /Endpoint/);
  const none = await hoverAt(25, 0, 0, 13); // 13 CSS px off the line body: beyond APERTURE 10
  assert.equal(none, null);
  const c = await hoverAt(170, 0, 0, 3); // on the circle's quadrant: the quadrant is not a default snap, its center is offered
  assert.equal(c && c.kind, 'cen', JSON.stringify(c));
  const c2 = await hoverAt(150 + 20 * Math.cos(0.6), 20 * Math.sin(0.6), 1, 1);
  assert.equal(c2 && c2.kind, 'cen'); assert.ok(near(c2.pt[0], 150) && near(c2.pt[1], 0));
  await press('Escape');
});

test('Tab steps through the snaps under the cursor; tracking acquires a point after a pause', async () => {
  await type('LINE', '0,40', '0,-40', ''); // crosses the first line's start: end, int at (0,0)
  await type('LINE'); await tick();
  const a = await hoverAt(0, 0, 2, 2);
  assert.ok(a && ['end', 'int'].includes(a.kind), JSON.stringify(a));
  await press('Tab', { target: document.querySelector('#cmd') });
  const b = L.snapShown; assert.ok(b && b.kind !== a.kind, `Tab moved to another snap: ${a.kind} -> ${b && b.kind}`);
  await hoverAt(100, 0, 1, 1); await sleep(650); // rest on the end: acquired for tracking
  assert.ok(L.acquired.some((q) => near(q[0], 100) && near(q[1], 0)), JSON.stringify(L.acquired));
  await press('Escape');
});

test('MOVE base point and a dimension origin snap the same way', async () => {
  await type('LINE', '120,40', '160,40', '');
  L.sel.clear(); await type('MOVE', 'L', ''); await tick();
  const m = await hoverAt(140, 40, -4, 2);
  assert.equal(m && m.kind, 'mid', 'MOVE base point');
  await press('Escape');
  await type('DIMLINEAR'); await tick();
  const d = await hoverAt(100, 0, 3, 3);
  assert.equal(d && d.kind, 'end', 'dimension origin');
  await press('Escape');
});
