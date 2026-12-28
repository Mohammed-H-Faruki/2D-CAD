// Round 14: the AutoCAD-default drafting flows — aliases, the system variable table, running snaps from OSMODE,
// LINE / ARC continue and every ARC construction, CIRCLE Ttr / TTT, RECTANG modes, MOVE / COPY displacement,
// OFFSET Through / Erase / Multiple, FILLET Undo and Shift, Quick TRIM, smart DIM, associative dimensions, ISO-25,
// SELECTSIMILAR and the clipboard variants, UNITS, true colour, pen tables, in-place text and the hatch tab state.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as X from '../web/r14lib.js';
import * as P from '../web/cmdparse.js';
import * as G from '../web/geom.js';
import * as AN from '../web/annot.js';
import { writeDXF, parseDXF } from '../web/dxf.js';
import { boot, type, near, tick, last, all } from './r9-dom.mjs';

const nearPt = (a, b, t = 1e-6) => assert.ok(near(a[0], b[0], t) && near(a[1], b[1], t), `${JSON.stringify(a)} ≈ ${JSON.stringify(b)}`);
let L;
const fresh = async () => { L.sel.clear(); L.runCommand('ERASE'); await tick(); await type('all', ''); L.sel.clear(); L.selChanged(); };

test('pure: OSMODE bits, units formatting, variable parsing, wildcards, synonyms', () => {
  assert.equal(X.OSMODE_DEFAULT, 4135);
  assert.deepEqual(X.osmodeKinds(4133).sort(), ['cen', 'end', 'ext', 'int']);
  assert.deepEqual(X.osmodeKinds(4135).sort(), ['cen', 'end', 'ext', 'int', 'mid'], 'midpoint runs by default, nearest does not');
  assert.equal(X.osmodeOf(['end', 'mid']), 3);
  assert.equal(X.formatLength(1.5, { lunits: 2, luprec: 4 }), '1.5000');
  assert.equal(X.formatLength(18.5, { lunits: 4, luprec: 1 }), '1\'-6 1/2"');
  assert.equal(X.formatLength(2.25, { lunits: 5, luprec: 2 }), '2 1/4');
  assert.equal(X.formatAngle(Math.PI / 2, { aunits: 0, auprec: 0 }), '90');
  assert.equal(X.formatAngle(Math.PI / 2, { aunits: 0, auprec: 0, angdir: 1 }), '270');
  assert.deepEqual(X.parseVar('pt', '5', 'SNAPUNIT'), [5, 5]);
  assert.throws(() => X.parseVar('int', '60', 'APERTURE'));
  assert.ok(X.wildcard('DIM*').test('DIMASSOC') && !X.wildcard('DIM*').test('OSMODE'));
  assert.ok(X.wildcard('?SMODE').test('OSMODE'));
  assert.equal(X.SYNONYMS.ROUND, 'FILLET');
});

test('pure: arc constructions, tangent circles, rectangles, pen tables, .ctb text', () => {
  const a = X.arcSCE([10, 0], [0, 0], [0, 10]); assert.ok(near(a.r, 10) && near(a.a1, 0) && near(a.a2, Math.PI / 2));
  const b = X.arcSCA([10, 0], [0, 0], -Math.PI / 2); assert.ok(near(b.a1, 1.5 * Math.PI) && near(b.a2, 0), 'negative angle runs clockwise');
  const c = X.arcSEA([10, 0], [-10, 0], Math.PI); nearPt([c.cx, c.cy], [0, 0]); assert.ok(near(c.r, 10));
  const d = X.arcSED([0, 0], [10, 0], Math.PI / 2); nearPt([d.cx, d.cy], [5, 0]);
  const e = X.arcSER([0, 0], [10, 0], 5); assert.ok(near(e.r, 5)); assert.equal(X.arcSER([0, 0], [10, 0], 4), null);
  const f = X.arcSCL([10, 0], [0, 0], 10 * Math.SQRT2); assert.ok(near(f.a2, Math.PI / 2));
  const l1 = { type: 'line', x1: 0, y1: 0, x2: 100, y2: 0 }, l2 = { type: 'line', x1: 0, y1: 0, x2: 0, y2: 100 };
  const t = X.circleTTR(l1, [20, 0], l2, [0, 20], 5); nearPt([t.cx, t.cy], [5, 5]); assert.equal(t.r, 5);
  const l3 = { type: 'line', x1: 0, y1: 40, x2: 100, y2: 40 };
  const ttt = X.circleTTT([l1, l2, l3], [[25, 0], [0, 15], [25, 40]]); nearPt([ttt.cx, ttt.cy], [20, 20], 1e-5); assert.ok(near(ttt.r, 20, 1e-5));
  const rc = X.rectEnt(X.rectCorners([0, 0], 20, 10, 0), { fillet: 2 }); assert.ok(rc.pts.length === 8 && rc.closed);
  nearPt(X.rectSize([0, 0], [0, 10], Math.PI / 2), [10, 0]);
  const mono = X.builtinTable('monochrome.ctb'); assert.equal(X.penColor(mono, 1, '#ff0000'), '#000000');
  const gray = X.builtinTable('grayscale.ctb'); assert.match(X.penColor(gray, 1, '#ff0000'), /^#([0-9a-f]{2})\1\1$/);
  const ctb = X.parseCtbText('custom_lineweight_table{\n 0=0.00\n 5=0.35\n}\nplot_style{\n 0{\n  color=-1023410176\n  lineweight=5\n  screen=50\n }\n 1{\n  color=-1006632961\n }\n}', 'x.ctb');
  assert.equal(ctb.pens[1].lw, 0.35); assert.equal(ctb.pens[1].screen, 50);
  assert.equal(ctb.pens[2].color, null, 'object colour');
  assert.equal(X.nearestAci(0xff0000), 1);
});

test('aliases and command-line names', async () => {
  L = await boot();
  for (const [a, c] of Object.entries({ T: 'MTEXT', '-T': 'MTEXT', DT: 'TEXT', OS: 'OSNAP', '-OS': '-OSNAP', DS: 'DSETTINGS', SE: 'DSETTINGS', DDOSNAP: 'OSNAP', UN: 'UNITS', '-UN': '-UNITS', '-I': '-INSERT' })) assert.equal(P.resolveCommand(a), c, a);
  assert.equal(P.resolveCommand('OSMODE'), 'OSMODE', 'variables can be typed as commands');
  const sug = P.suggestCommands('ROUND').map((s) => s.name); assert.ok(sug.includes('FILLET'), 'synonym');
  const vs = P.suggestCommands('PICKB'); assert.ok(vs.some((s) => s.name === 'PICKBOX' && s.variable), 'variables in autocomplete');
  P.USAGE.ARRAYPOLAR = 50; const ar = P.suggestCommands('ARRAY').map((s) => s.name); assert.equal(ar[0], 'ARRAY'); assert.equal(ar[1], 'ARRAYPOLAR', 'used most ranks first');
  delete P.USAGE.ARRAYPOLAR;
});

test('system variables: OSMODE default, drawing values in doc.vars, SETVAR ? lists', async () => {
  const V = L.r14;
  assert.equal(V.getVar('OSMODE') & 16383, 4135);
  assert.equal(V.getVar('OFFSETDIST'), -1);
  await type('FILLETRAD', '3'); assert.equal(L.doc.vars.FILLETRAD, 3); assert.equal(L.settings.filletR, 3);
  await type('TEXTSIZE', '3.5'); assert.equal(V.getVar('TEXTSIZE'), 3.5);
  await type('SNAPUNIT', '5,5'); assert.deepEqual(V.getVar('SNAPUNIT'), [5, 5]);
  await type('PICKBOX', '99'); assert.notEqual(V.getVar('PICKBOX'), 99, 'out of range refused');
  await type('SETVAR', '?', 'TRIM*');
  await type('-OSNAP', 'END,MID'); assert.equal(V.getVar('OSMODE') & 16383, 3);
  V.setVar('OSMODE', 4135);
  await type('FILLETRAD', '0', 'SNAPUNIT', '10,10', 'TEXTSIZE', '2.5');
});

test('running snaps: per mode from OSMODE, extension from an end', async () => {
  await fresh();
  await type('L', '0,0', '100,0', '');
  L.view.fit([-50, -50, 200, 50]); await tick();
  L.r14.resetExt();
  const tol = 1 / L.view.scale;
  assert.equal(L.r14.findSnap([50 + tol, 0]).kind, 'mid', 'midpoint is a running snap by default');
  L.r14.setVar('OSMODE', 4133);
  assert.equal(L.r14.findSnap([50 + tol, 0]), null, 'without the midpoint bit');
  L.r14.setVar('OSMODE', 4135);
  assert.equal(L.r14.findSnap([100 + tol, tol]).kind, 'end'); // rest on the end: acquired for extension
  const ex = L.r14.findSnap([140, 2 * tol]);
  assert.ok(ex && ex.kind === 'ext' && near(ex.pt[1], 0, 1e-9) && near(ex.pt[0], 140, 1e-9), JSON.stringify(ex));
});

test('LINE and ARC: Enter continues; ARC variants by the ribbon keywords', async () => {
  await fresh();
  await type('L', '0,0', '10,0', '');
  await type('LINE', '', '10,10', '');
  const l2 = last('line'); assert.deepEqual([l2.x1, l2.y1, l2.x2, l2.y2], [10, 0, 10, 10]);
  await type('ARC', '', '0,20'); // tangent continuation from the line going up
  const a = last('arc'); nearPt([a.cx, a.cy], [0, 10]); assert.ok(near(a.r, 10));
  await type('LINE', '', '7');  // after an arc: a length along its tangent (the arc ends going left)
  const l3 = last('line'); nearPt([l3.x1, l3.y1], [0, 20]); nearPt([l3.x2, l3.y2], [-7, 20]);
  await type('');
  await fresh();
  L.ribbon.get('Home/Draw/ARC#SCA').click(); await tick(); await tick(); // the ribbon answers the first prompt with a hidden keyword
  await type('10,0', '0,0', '90');
  const s = last('arc'); assert.ok(near(s.a1, 0) && near(s.a2, Math.PI / 2), 'start, centre, angle');
  await type('ARC', '0,0', 'E', '10,0', 'R', '5');
  const r = last('arc'); assert.ok(near(r.r, 5));
  await type('ARC', '0,0', 'E', '10,0', 'D', '90');
  nearPt([last('arc').cx, last('arc').cy], [5, 0]);
});

test('CIRCLE Ttr / TTT and RECTANG modes', async () => {
  await fresh();
  await type('L', '0,0', '100,0', '', 'L', '0,0', '0,100', '');
  await type('C', 'T', '20,0', '0,20', '5');
  const c = last('circle'); nearPt([c.cx, c.cy], [5, 5]); assert.equal(c.r, 5);
  await type('L', '0,40', '100,40', '');
  L.ribbon.get('Home/Draw/CIRCLE#TTT').click(); await tick(); await tick();
  await type('25,0', '0,15', '25,40');
  const t3 = last('circle'); nearPt([t3.cx, t3.cy], [20, 20], 1e-5); assert.ok(near(t3.r, 20, 1e-5), 'Tan, Tan, Tan');
  await fresh();
  await type('REC', 'F', '2', '0,0', '20,10');
  const r = last('polyline'); assert.ok(r.closed && r.pts.length === 8 && r.pts.some((p) => p[2]), 'filleted corners');
  await type('REC', 'F', '0', 'W', '0.5', '30,0', 'D', '20', '10', '60,20');
  const r2 = last('polyline'); assert.equal(r2.cw, 0.5); assert.ok(near(Math.abs(r2.pts[2][0] - r2.pts[0][0]), 20) && near(Math.abs(r2.pts[2][1] - r2.pts[0][1]), 10));
  await type('REC', 'W', '0', '100,0', 'R', '90', '110,20');
  const r3 = last('polyline'); assert.ok(near(r3.pts[1][0], 100) && r3.pts[1][1] > 0, 'rotated 90°: first edge runs up');
  await type('REC', '200,0', 'R', '0', 'A', '50', 'L', '10');
  const r4 = last('polyline'); assert.ok(near(Math.abs(G.bbox(r4)[3] - G.bbox(r4)[1]), 5), 'area 50 with length 10');
});

test('MOVE / COPY displacement, COPY array, OFFSET Through / Erase / Multiple / Undo', async () => {
  await fresh();
  await type('L', '0,0', '10,0', '');
  const id = last('line').id;
  L.sel.clear(); await type('M', '0,0', '', '', '5,5');
  let ln = L.doc.ents.find((e) => e.id === id); assert.deepEqual([ln.x1, ln.y1], [5, 5]);
  L.sel.clear(); await type('M', '5,5', '', '1,1', '');
  ln = L.doc.ents.find((e) => e.id === id); assert.deepEqual([ln.x1, ln.y1], [6, 6], 'Enter at the second point: the first point is the displacement');
  L.sel.clear(); await type('CO', '6,6', '', '0,0', 'A', '4', '0,10');
  assert.equal(all('line').length, 4, 'array of 4 along the copy');
  await fresh();
  await type('L', '0,0', '100,0', '');
  await type('O', '', '50,0', '50,10', '');
  assert.ok(all('line').some((e) => near(e.y1, 10)), 'Through: by a point');
  assert.equal(L.r14.getVar('OFFSETDIST'), -1);
  await type('O', '5', '50,0', 'M', '50,30', '50,30', 'U', '', '');
  assert.equal(all('line').filter((e) => near(e.y1, 5)).length, 1, 'Multiple: 5 then 10 from the copy, Undo took the second back');
  assert.equal(all('line').filter((e) => near(e.y1, 10)).length, 1);
  await type('O', 'E', 'Y', '2', '50,5', '50,20', '');
  assert.ok(!all('line').some((e) => near(e.y1, 5)) && all('line').some((e) => near(e.y1, 7)), 'Erase source');
  await type('O', 'E', 'N', '', '');
});

test('FILLET Undo and Shift for a sharp corner; Quick TRIM removes what nothing cuts', async () => {
  await fresh();
  await type('L', '0,0', '20,0', '', 'L', '25,5', '25,30', '');
  await type('F', 'R', '3', '10,0', '25,10');
  assert.equal(all('arc').length, 1);
  await type('F', 'U', '');
  assert.equal(all('arc').length, 1, 'Undo inside a new FILLET has nothing to undo');
  await type('U');
  assert.equal(all('arc').length, 0);
  await fresh();
  await type('L', '0,0', '100,0', '', 'L', '50,-10', '50,10', '', 'L', '200,0', '220,0', '');
  await type('TR', '75,0', '210,0', '');
  assert.ok(all('line').some((e) => near(Math.max(e.x1, e.x2), 50) && near(e.y1, 0)), 'cut at the cross line');
  assert.ok(!all('line').some((e) => near(e.x1, 200) || near(e.x2, 220)), 'a line nothing crosses is erased in Quick mode');
  await type('TRIMEXTENDMODE', '0', 'TRIMEXTENDMODE', '1');
});

test('DIM picks the right kind; dimensions follow their objects; ISO-25 is current', async () => {
  await fresh();
  assert.equal(L.doc.cdimstyle, 'ISO-25');
  await type('L', '0,0', '40,0', '', 'C', '100,0', '10', 'ARC', '200,0', 'C', '190,0', '180,0');
  await type('DIM', '20,0', '20,10', '105,6', '110,10', '190,10', '200,20', '');
  const dims = all('dim');
  assert.deepEqual(dims.map((d) => d.kind), ['linear', 'diameter', 'radius']);
  assert.equal(G.dimGeometry(dims[0], L.doc).text.text, '40', 'ISO-25 drops trailing zeros');
  const st = AN.dimStyleOf(L.doc, dims[0]); assert.equal(st.dsep, ',');
  assert.equal(AN.formatLinear(12.5, st), '12,5');
  assert.ok(dims[0].assoc && dims[0].assoc.p1, 'associative');
  const line = all('line')[0];
  L.sel.clear(); await type('M', '20,0', '', '0,0', '0,5');
  const d0 = L.doc.ents.find((e) => e.id === dims[0].id); assert.ok(near(d0.p1[1], 5) && near(d0.p3[1], 15), 'the dimension moved with the line');
  const circ = all('circle')[0]; L.sel.clear(); await type('SCALE', '100,10', '', '100,0', '2');
  const d1 = L.doc.ents.find((e) => e.id === dims[1].id); assert.ok(near(G.measure(d1), 40), 'diameter follows the circle');
  void line; void circ;
});

test('SELECTSIMILAR, COPYBASE / PASTEORIG / PASTEBLOCK', async () => {
  await fresh();
  await type('C', '0,0', '5', 'C', '20,0', '5', 'L', '0,10', '10,10', '');
  const c0 = all('circle')[0];
  L.sel.clear(); L.sel.add(c0.id);
  await type('SELECTSIMILAR');
  assert.equal(L.sel.size, 2, 'both circles, not the line');
  L.sel.clear();
  await type('COPYBASE', '0,0', '0,10', '');
  assert.deepEqual(L.clipboard.base, [0, 0]);
  await type('PASTEORIG');
  assert.equal(all('line').length, 2); assert.ok(all('line').every((e) => near(e.y1, 10)), 'pasted where it was');
  await type('PASTEBLOCK', '50,50');
  const ins = last('insert'); assert.ok(ins && /^A\$C/.test(ins.block), 'pasted as an anonymous-style block');
});

test('UNITS on the command line drives coordinates; true colour round trip; pen table in plot options', async () => {
  await fresh();
  await type('-UNITS', '4', '2', '0', '0', '0', 'N');
  assert.equal(L.doc.units.lunits, 4); assert.equal(L.doc.units.luprec, 2);
  await type('-UNITS', '2', '4', '0', '0', '0', 'N');
  const d = { version: 1, layers: [{ name: '0', color: 7, visible: true, locked: false, tc: 0x336699 }], current: '0', blocks: {}, ents: [{ id: 'a', type: 'line', layer: '0', color: 30, tc: 0xff8000, x1: 0, y1: 0, x2: 1, y2: 1 }], dimStyle: {} };
  const back = parseDXF(writeDXF(d, { version: 'R2000' }));
  const e = back.ents.find((x) => x.type === 'line'); assert.equal(e.tc, 0xff8000); assert.equal(back.layers.find((l) => l.name === '0').tc, 0x336699);
  const o = L.r14.plotOpts({ paper: 'A4', style: 'color', penTable: 'monochrome.ctb', area: 'extents' });
  assert.ok(o.penTable && o.penTable.pens[1].color === 7);
});

test('TEXT keeps going line after line and moves to a clicked point; HATCH takes changes from its tab', async () => {
  await fresh();
  await type('DT', '0,0', '2.5', '0', 'One', 'Two');
  const t = all('text'); assert.equal(t.length, 2); assert.ok(t[1].y < t[0].y, 'next line below');
  assert.match(L.prompt, /Enter text/);
  await type('');
  await type('REC', '0,0', '10,10', 'H');
  const live = L.settings.hpLive; assert.ok(live, 'the hatch tab state is there while HATCH runs');
  live.pattern = 'SOLID'; live.dirty = true; L.submitInput('5,5'); await tick(); await type('');
  assert.equal(last('hatch').pattern, 'SOLID');
  assert.equal(L.settings.hpLive, undefined);
});
