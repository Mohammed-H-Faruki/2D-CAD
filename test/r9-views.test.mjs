// Round 9 views and settings: VIEW, VPORTS (tiled model viewports), UCS / UCSICON / PLAN, SCRIPT and the
// command recorder, OPTIONS (kept in browser storage), automatic save.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../web/r9geom.js';
import * as A9 from '../web/app9.js';
import { THEME, MARKER } from '../web/render.js';
import { boot, type, near, fresh, last, all, tick } from './r9-dom.mjs';
import * as D from './r9-dom.mjs';

const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), get length() { return store.size; }, key: (i) => [...store.keys()][i] ?? null };

test('tile layouts cover the drawing area', () => {
  for (const cfg of ['single', '2v', '2h', '3r', '3l', '3a', '3b', '3h', '3v', '4']) {
    const rs = R.tileRects(cfg, 801, 600);
    assert.equal(rs.reduce((s, r) => s + r.w * r.h, 0), 801 * 600, cfg);
  }
  assert.equal(R.tileRects('4', 800, 600).length, 4);
});

test('UCS conversions', () => {
  const u = { o: [10, 5], a: Math.PI / 2 };
  const w = R.ucsToWorld(u, [3, 0]); assert.ok(near(w[0], 10) && near(w[1], 8));
  const b = R.worldToUcs(u, w); assert.ok(near(b[0], 3) && near(b[1], 0));
  assert.ok(R.isWorld(null) && R.isWorld({ o: [0, 0], a: 0 }));
});

test('options load with defaults and keep what was saved', () => {
  store.clear();
  assert.deepEqual(A9.loadOptions(), A9.OPT_DEFAULTS);
  A9.saveOptions({ ...A9.OPT_DEFAULTS, pickbox: 9, bg: '#000000', bogus: 1 });
  const o = A9.loadOptions(); assert.equal(o.pickbox, 9); assert.equal(o.bg, '#000000'); assert.equal(o.bogus, undefined);
  store.clear();
});

test('boot', async () => { await boot(); assert.ok(D.L); });

test('VIEW save, restore and delete', async () => {
  await fresh();
  const v = D.L.view;
  v.cx = 123; v.cy = 45; v.scale = 7;
  await type('-VIEW', 'S', 'Front');
  assert.equal(D.L.doc.views.length, 1);
  v.cx = 0; v.cy = 0; v.scale = 1;
  await type('-VIEW', 'R', 'front');
  assert.ok(near(v.cx, 123) && near(v.cy, 45) && near(v.scale, 7));
  await type('-VIEW', 'W', 'Detail', '0,0', '100,50');
  const d = D.L.doc.views.find((x) => x.name === 'Detail'); assert.ok(near(d.cx, 50) && near(d.cy, 25));
  await type('-VIEW', 'D', 'Front');
  assert.equal(D.L.doc.views.length, 1);
});

test('VPORTS: tiles, each with its own view; click activates; back to single', async () => {
  await fresh();
  await type('-VPORTS', '4');
  assert.equal(D.L.tiles.rects.length, 4);
  const v = D.L.view; assert.equal(v.w, 400); assert.equal(v.h, 300);
  const a0 = D.L.tiles.active;
  v.cx = 500; v.cy = 500;
  const other = (a0 + 1) % 4;
  D.L.activateTile(other);
  assert.notEqual(D.L.view.cx, 500, 'the other tile keeps its own view');
  D.L.activateTile(a0);
  assert.ok(near(D.L.view.cx, 500));
  await type('L', '0,0', '10,10', '');
  assert.ok(last('line'), 'drawing works in a tile');
  await type('-VPORTS', '2', 'H');
  assert.equal(D.L.tiles.cfg, '2h');
  await type('-VPORTS', 'SI');
  assert.equal(D.L.tiles, null); assert.equal(D.L.view.w, 800);
});

test('UCS: origin, Z rotation, typed coordinates, Previous, World, named, icon', async () => {
  await fresh();
  await type('UCS', '100,0', '');
  await type('L', '0,0', '10,0', '');
  let l = last('line'); assert.ok(near(l.x1, 100) && near(l.x2, 110));
  await type('UCS', 'Z', '90');
  await type('L', '0,0', '10,0', '');
  l = last('line'); assert.ok(near(l.x2, 100, 1e-9) && near(l.y2, 10, 1e-9), 'X axis now points up');
  await type('UCS', 'NA', 'S', 'Turned');
  await type('UCS', 'P');
  assert.ok(near(D.L.doc.ucs.a || 0, 0));
  await type('UCS', 'W');
  assert.equal(D.L.doc.ucs, undefined);
  await type('UCS', 'NA', 'R', 'turned');
  assert.ok(near(D.L.doc.ucs.a, Math.PI / 2));
  await type('UCS', '3', '0,0', '0,10', '');
  await type('UCSICON', 'OR');
  assert.equal(D.L.doc.ucsicon.origin, true);
  await type('PLAN', '');
  await type('UCS', 'W');
});

test('SCRIPT runs typed commands; ACTRECORD / ACTSTOP writes them back out', async () => {
  await fresh();
  await D.L.runScript('; a comment line\nLINE 0,0 50,0 50,50 \nCIRCLE 25,25 5');
  assert.equal(all('line').length, 2); assert.equal(all('circle').length, 1);
  await D.L.runScript('TEXT 0,-10 2.5 0 Hello there\n');
  assert.equal(last('text').text, 'Hello there', 'text prompts keep their spaces');
  let saved = null;
  D.L.r9.saveText = async (n, t) => { saved = { n, t }; };
  await type('ACTRECORD');
  await type('L', '100,100', '120,100', '');
  await type('E', '110,100', '');
  await type('ACTSTOP', 'demo');
  assert.equal(saved.n, 'demo.scr');
  assert.ok(saved.t.includes('LINE\n100,100\n120,100\n\n'), saved.t);
  await fresh();
  await D.L.runScript(saved.t);
  assert.equal(all('line').length, 0, 'the recorded erase ran too');
});

test('OPTIONS: applying settings changes the app and is remembered', async () => {
  D.L.app9.setOptions({ ...D.L.app9.options, pickbox: 10, markerSize: 9, markerColor: '#00ff00', bg: '#202020', cursorSize: 100, rightClick: 'enter' });
  assert.equal(MARKER.size, 9); assert.equal(MARKER.color, '#00ff00'); assert.equal(THEME.bg, '#202020');
  assert.equal(D.L.settings.cursorSize, 100); assert.equal(D.L.settings.rightEnter, true);
  assert.equal(JSON.parse(store.get('2dcad.options')).pickbox, 10);
  await type('OP'); D.L.closeDialog();
  D.L.app9.setOptions({ ...A9.OPT_DEFAULTS });
  assert.equal(D.L.settings.rightEnter, false);
});

test('automatic save to browser storage and recovery offer', async () => {
  D.L.app9.setOptions({ ...D.L.app9.options, autosave: 1 });
  await type('L', '0,0', '1,1', '');
  const now = Date.now; Date.now = () => now() + 120000;
  let p; try { p = D.L.app9.autoTick(); } finally { Date.now = now; }
  assert.equal(await p, 1);
  const k = [...store.keys()].find((x) => x.startsWith('2dcad.auto:') && !x.endsWith(':meta'));
  const s = JSON.parse(store.get(k));
  assert.ok(s.ents.length >= 1);
  D.L.app9.offerRecovery(); D.L.closeDialog();
  D.L.app9.clearAutosave(); await tick(); assert.equal(store.get(k), undefined);
  await tick();
});

test('ribbon carries the new tools', () => {
  for (const k of ['Home/Utilities/MEASUREGEOM#Quick', 'Home/Utilities/AREA', 'Home/Modify/ALIGN', 'Home/Modify/PEDIT', 'Home/Modify/REVERSE', 'Home/Draw/BOUNDARY', 'Home/Draw/REGION',
    'Home/Draw/WIPEOUT', 'Home/Draw/MLINE', 'Home/Draw/POINT1', 'Insert/Reference/IMAGEATTACH', 'Insert/Reference/IMAGECLIP', 'View/Model Viewports/VPORTS#4', 'View/Named Views/VIEW',
    'View/Coordinates/UCS', 'View/Coordinates/UCS#World', 'Annotate/Dimensions/DIMORDINATE', 'Annotate/Dimensions/DIMARC', 'Annotate/Dimensions/DIMJOGGED', 'Annotate/Dimensions/QDIM',
    'Annotate/Text/FIND', 'Manage/Applications/SCRIPT']) assert.ok(D.L.ribbon.get(k), `${k} on the ribbon`);
});
