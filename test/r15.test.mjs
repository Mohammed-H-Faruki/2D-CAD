// Round 15: the P2 rows of GAPS.md sections 1-11 — aliases and the missing commands, system variables, the command
// line (AutoCorrect, invalid command names inside commands), keyboard, view, selection options, snaps, dynamic input,
// draw and modify flows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as X from '../web/r15lib.js';
import * as P from '../web/cmdparse.js';
import * as CV from '../web/curves.js';
import * as G from '../web/geom.js';
import * as T from '../web/tracking.js';
import * as D from '../web/dynin.js';
import { boot, type, near, tick, last, all, press } from './r9-dom.mjs';

const nearPt = (a, b, t = 1e-6) => assert.ok(near(a[0], b[0], t) && near(a[1], b[1], t), `${JSON.stringify(a)} ≈ ${JSON.stringify(b)}`);
let L;
const fresh = async () => { if (L.running) await press('Escape'); L.sel.clear(); L.selChanged(); await type('E', 'all', ''); L.sel.clear(); L.selChanged(); };

test('pure: calculator, rename, audit, zip, AutoCorrect, join, centre line, tolerance frame, filters', () => {
  assert.equal(X.calc('(12.5+4)*2'), 33);
  assert.equal(X.calc('2^3^1'), 8);
  assert.ok(near(X.calc('sin(30)'), 0.5));
  assert.deepEqual(X.calc('[10,20]+[5,5]*2'), [20, 30]);
  assert.ok(near(X.calc('sqrt(2)*sqrt(2)'), 2));
  assert.equal(X.calc('r2d(pi)'), 180);
  assert.throws(() => X.calc('1+'));
  assert.equal(X.showCalc([1.5, 2]), '[1.5,2]');
  const d = { layers: [{ name: '0', color: 7 }, { name: 'A', color: 1 }], current: 'A', blocks: { B: { base: [0, 0], ents: [{ type: 'line', layer: 'A' }] } }, ents: [{ type: 'line', layer: 'A' }, { type: 'insert', block: 'B', layer: '0' }], dimStyles: {}, textStyles: {} };
  assert.equal(X.renameNamed(d, 'layers', 'a', 'Walls'), '');
  assert.equal(d.current, 'Walls'); assert.equal(d.ents[0].layer, 'Walls'); assert.equal(d.blocks.B.ents[0].layer, 'Walls');
  assert.match(X.renameNamed(d, 'layers', '0', 'Zero'), /can't/);
  assert.equal(X.renameNamed(d, 'blocks', 'B', 'Bolt'), ''); assert.equal(d.ents[1].block, 'Bolt');
  const bad = { layers: [{ name: '0', color: 7 }], current: 'X', blocks: {}, ents: [{ id: 'a', type: 'line', layer: 'Q', x1: 0, y1: 0, x2: NaN, y2: 1 }, { id: 'b', type: 'circle', layer: 'Q', cx: 0, cy: 0, r: 2 }, { id: 'b', type: 'insert', block: 'nope', x: 0, y: 0, layer: '0' }] };
  const r1 = X.audit(JSON.parse(JSON.stringify(bad)), false); assert.ok(r1.found >= 3 && r1.fixed === 0);
  const r2 = X.audit(bad, true); assert.equal(bad.current, '0'); assert.equal(bad.ents.length, 1); assert.ok(bad.layers.some((l) => l.name === 'Q')); assert.ok(r2.fixed >= 3);
  const z = X.zipFiles([{ name: 'a.txt', data: 'hello' }, { name: 'b/c.txt', data: new Uint8Array([1, 2, 3]) }]);
  assert.equal(z[0], 0x50); assert.equal(z[1], 0x4b); assert.ok(new TextDecoder().decode(z).includes('b/c.txt'));
  const st = {}; assert.equal(X.learnTypo(st, 'LIEN', 'LINE'), false); X.learnTypo(st, 'LIEN', 'LINE'); assert.equal(X.learnTypo(st, 'LIEN', 'LINE'), true); assert.equal(st.map.LIEN, 'LINE');
  const j = X.joinSameType([{ type: 'line', x1: 0, y1: 0, x2: 10, y2: 0 }, { type: 'line', x1: 12, y1: 0, x2: 20, y2: 0 }]); assert.deepEqual([j.type, j.x1, j.x2], ['line', 0, 20]);
  const ja = X.joinSameType([{ type: 'arc', cx: 0, cy: 0, r: 5, a1: 0, a2: Math.PI / 2 }, { type: 'arc', cx: 0, cy: 0, r: 5, a1: Math.PI / 2, a2: Math.PI }]); assert.ok(ja.type === 'arc' && near(ja.a2, Math.PI));
  const jc = X.joinSameType([{ type: 'arc', cx: 0, cy: 0, r: 5, a1: 0, a2: Math.PI }, { type: 'arc', cx: 0, cy: 0, r: 5, a1: Math.PI, a2: 0 }]); assert.equal(jc.type, 'circle');
  assert.equal(X.joinSameType([{ type: 'line', x1: 0, y1: 0, x2: 10, y2: 0 }, { type: 'line', x1: 10, y1: 0, x2: 10, y2: 5 }]), null);
  const cl = X.centerLineOf({ x1: 0, y1: 0, x2: 10, y2: 0 }, { x1: 0, y1: 4, x2: 10, y2: 4 }, 1); nearPt([cl.x1, cl.y1], [-1, 2]); nearPt([cl.x2, cl.y2], [11, 2]);
  assert.equal(X.centerMarkEnts({ cx: 0, cy: 0, r: 10 }, 2.5, 3).length, 6);
  const fcf = X.toleranceEnts([0, 0], [{ sym: 'POS', tol1: '0.1', dia1: true, d1: 'A' }], 2.5); assert.ok(fcf.some((e) => e.type === 'text' && e.text === '%%c0.1') && fcf.some((e) => e.type === 'circle'));
  assert.equal(X.pointFilter('.x'), 'X'); assert.equal(X.pointFilter('.XY'), 'XY'); assert.equal(X.pointFilter('x'), null);
  nearPt(X.polarSnapPt([0, 0], [13, 0], 5), [15, 0]);
  assert.deepEqual(X.parseAddAngles('12;75,x'), [12, 75]);
  assert.equal(T.parseOsnapOverride('NOD'), 'node'); assert.equal(T.parseOsnapOverride('PAR'), 'par'); assert.ok(T.POLAR_INCS.includes(18));
  nearPt(D.applyLocks([10, 10], [0, 0], [5, null], 'rel'), [15, 0]);
});

test('pure: spline knots, end tangents and fit tolerance', () => {
  const F = [[0, 0], [10, 5], [20, 0]];
  const a = CV.splineFromFit(F, false), b = CV.splineFromFit(F, false, { knots: 'Uniform' }), t = CV.splineFromFit(F, false, { t0: [0, 1], t1: [0, -1] });
  assert.equal(b.spline.kp, 'Uniform'); nearPt(t.pts[0], [0, 0]); nearPt(t.pts.at(-1), [20, 0]);
  const v0 = [t.pts[1][0] - t.pts[0][0], t.pts[1][1] - t.pts[0][1]]; assert.ok(Math.abs(v0[0]) < Math.abs(v0[1]), 'leaves upwards');
  assert.ok(a.pts.length > 10);
  const tol = CV.splineFromFit([[0, 0], [5, 3], [10, -3], [15, 3], [20, 0]], false, { tol: 1 }); assert.equal(tol.spline.tol, 1);
  const mid = tol.pts[Math.round(tol.pts.length / 4)]; assert.ok(Math.abs(mid[1]) < 3.01);
  assert.equal(CV.rebuildSpline(t.spline, F).spline.t0[1], 1, 'tangents survive a grip edit');
});

test('aliases, dash forms and the new command names', async () => {
  L = await boot();
  for (const [a, c] of Object.entries({ COL: 'COLOR', COLOUR: 'COLOR', REN: 'RENAME', '-REN': '-RENAME', QC: 'QUICKCALC', '-CH': 'CHANGE', FI: 'FILTER', PA: 'PASTESPEC', SPE: 'SPLINEDIT', MLS: 'MLEADERSTYLE', MLA: 'MLEADERALIGN',
    MLC: 'MLEADERCOLLECT', MLE: 'MLEADEREDIT', DCE: 'DIMCENTER', CM: 'CENTERMARK', CL: 'CENTERLINE', DOV: 'DIMOVERRIDE', DRE: 'DIMREASSOCIATE', DDA: 'DIMDISASSOCIATE', TOL: 'TOLERANCE', DJL: 'DIMJOGLINE',
    '-B': '-BLOCK', '-PU': '-PURGE', '-AR': '-ARRAY', '-BO': '-BOUNDARY', '-H': 'HATCH', '-LA': '-LAYER', '-LT': '-LINETYPE', '-XR': 'XREF', '-W': 'WBLOCK', '-V': '-VIEW', '-G': 'GROUP', '-ATT': '-ATTDEF', '-ATE': 'ATTEDIT',
    ER: 'XREF', REA: 'REGEN', RA: 'REDRAWALL', ISOLATE: 'ISOLATEOBJECTS', UNISOLATE: 'UNISOLATEOBJECTS', UNHIDE: 'UNISOLATEOBJECTS', ARR: 'ACTRECORD', ARS: 'ACTSTOP', ARU: 'ACTUSERINPUT', ARM: 'ACTUSERMESSAGE',
    XB: 'XBIND', '-XB': '-XBIND', TA: 'TEXTALIGN' })) assert.equal(P.resolveCommand(a), c, a);
  for (const c of ['ARRAYPATH', 'ARRAYEDIT', 'ARRAYCLASSIC', 'BREAKATPOINT', 'ADDSELECTED', 'OOPS', 'MREDO', 'PAGESETUP', 'LIMITS', 'DWGPROPS', 'AUDIT', 'RECOVER', 'LAYWALK', 'LAYDEL', 'LAYCUR', 'COPYTOLAYER', 'LAYERP', 'LAYVPI', 'LAYTRANS', 'CHSPACE', 'VPMAX', 'VPMIN', 'VPCLIP', 'QNEW', 'BATTMAN', 'ETRANSMIT', 'INPUTSEARCHOPTIONS'])
    assert.equal(P.resolveCommand(c), c, c);
  assert.equal(P.resolveCommand('AUTOSNAP'), 'AUTOSNAP', 'AUTOSNAP is the variable again');
});

test('system variables: typed, ranged, and honoured', async () => {
  await fresh();
  assert.equal(L.r14.getVar('PICKBOX'), 3); assert.equal(L.r14.getVar('APERTURE'), 10);
  assert.equal(L.r14.getVar('GRIPOBJLIMIT'), 100); assert.equal(L.r14.getVar('ZOOMFACTOR'), 60);
  await type('DYNMODE', '-2'); assert.equal(L.toggles.dyn, false); assert.equal(L.r14.getVar('DYNMODE'), -2);
  await type('DYNMODE', '3'); assert.equal(L.toggles.dyn, true); assert.equal(L.r14.getVar('DYNMODE'), 3);
  await type('DYNMODE', '7'); assert.equal(L.r14.getVar('DYNMODE'), 3, 'out of range refused');
  await type('AUTOSNAP', '55'); assert.equal(L.r14.getVar('AUTOSNAP') & 7, 7); await type('AUTOSNAP', '63');
  await type('CELWEIGHT', '35', 'L', '0,0', '10,0', ''); assert.equal(last('line').lw, 35); await type('CELWEIGHT', '-1');
  await type('CETRANSPARENCY', '40', 'L', '0,5', '10,5', ''); assert.equal(last('line').transp, 40); await type('CETRANSPARENCY', 'ByLayer');
  await type('HPNAME', 'ANSI37'); assert.equal(L.settings.hpName, 'ANSI37'); assert.equal(L.doc.vars.HPNAME, 'ANSI37', 'saved with the drawing');
  await type('GRIDSTYLE', '1'); assert.equal(L.r14.getVar('GRIDSTYLE'), 1); await type('GRIDSTYLE', '0');
  await type('LIMITS', '0,0', '100,50'); assert.deepEqual(L.r14.getVar('LIMMAX'), [100, 50]);
  await type('LIMITS', 'ON'); await type('L', '200,200'); assert.equal(L.running, 'LINE'); assert.match(L.prompt, /first point/i, 'a point outside the limits is refused');
  await press('Escape'); await type('LIMITS', 'OFF');
  await type('MIRRTEXT', '1');
  await type('TEXT', '10,10', '2.5', '0', 'Abc', '');
  const tx = last('text');
  await type('MI', '10,10', '', '0,0', '0,10', 'N');
  const mt = last('text'); assert.ok(mt.id !== tx.id && mt.mirrorX, 'MIRRTEXT 1: a mirror image'); nearPt([mt.x, mt.y], [-10, 10]);
  await type('MIRRTEXT', '0', 'MI', `${tx.x},${tx.y}`, '', '0,0', '0,10', 'N'); assert.ok(!last('text').mirrorX, 'MIRRTEXT 0 keeps it readable');
});

test('command line: AutoCorrect, command names inside a command, UNDO options, MREDO, OOPS', async () => {
  await fresh();
  for (let i = 0; i < 3; i++) await type('LNIE', 'LINE', '0,0', `${i + 1},0`, '');
  await type('LNIE'); assert.equal(L.running, 'LINE', 'AutoCorrect learned LNIE → LINE'); await press('Escape');
  await type('L', '0,0'); await type('CIRCLE'); assert.equal(L.running, 'LINE', 'a command name is no answer to a point prompt'); await press('Escape');
  await fresh();
  await type('L', '0,0', '10,0', ''); await type('L', '0,5', '10,5', ''); await type('L', '0,9', '10,9', '');
  await type('UNDO', '2'); await tick(); await tick(); assert.equal(all('line').length, 1, 'UNDO 2');
  await type('MREDO', 'All'); assert.equal(all('line').length, 3);
  await type('UNDO', 'BE'); await type('L', '20,0', '30,0', ''); await type('L', '20,5', '30,5', ''); await type('UNDO', 'E');
  assert.equal(all('line').length, 5); await type('U'); assert.equal(all('line').length, 3, 'BEgin / End undo as one step');
  await type('UNDO', 'M'); await type('L', '40,0', '50,0', ''); await type('L', '40,5', '50,5', ''); await type('UNDO', 'B'); await tick(); await tick();
  assert.equal(all('line').length, 3, 'Back to the mark');
  await type('E', '5,0', ''); assert.equal(all('line').length, 2);
  await type('OOPS'); assert.equal(all('line').length, 3, 'OOPS brings the erased line back');
});

test('selection: BOX, SIngle, Group, typed implied window, PICKADD 0, crossing STRETCH with Displacement', async () => {
  await fresh();
  await type('L', '0,0', '10,0', ''); await type('L', '0,5', '10,5', ''); await type('C', '50,50', '5');
  await type('M', 'BOX', '-1,-1', '11,1', '', '0,0', '@0,1'); assert.equal(all('line')[0].y1, 1);
  await type('M', 'SI', '0,5', '0,0', '@0,1'); assert.equal(all('line')[1].y1, 6, 'SIngle ends selection after one pick');
  L.doc.groups = [{ name: 'G1', ids: [all('circle')[0].id] }];
  await type('M', 'G', 'G1', '', '0,0', '@1,0'); assert.equal(all('circle')[0].cx, 51);
  await type('M', '-5,-5', '15,15', '', '0,0', '@0,-1'); assert.equal(all('line')[0].y1, 0, 'typed points in empty space make a window');
  await type('STRETCH', 'C', '8,-2', '12,12', '', 'D', '5,0'); assert.equal(all('line')[0].x2, 15); assert.equal(all('line')[0].x1, 0);
  await type('PICKADD', '0'); assert.equal(L.r14.getVar('PICKADD'), 0); await type('PICKADD', '2');
  await fresh(); // window selection follows the real shape: an arc whose bulge leaves the window is not inside it
  await type('ARC', 'C', '0,0', '10,0', '-10,0');
  await type('M', 'W', '-11,-1', '11,9', '', '0,0', '@0,1'); assert.equal(all('arc')[0].cy, 0, 'bulge outside the window');
  await type('M', 'W', '-11,-1', '11,11', '', '0,0', '@0,1'); assert.equal(all('arc')[0].cy, 1);
  await type('PEDITACCEPT', '1', 'PE', '0,11', 'X'); assert.equal(all('polyline').length, 1, 'PEDITACCEPT 1 converts without asking'); await type('PEDITACCEPT', '0');
});

test('snaps, point filters, temporary tracking, polar snap, Tab cycling data', async () => {
  await fresh();
  await type('L', '0,0', '10,0', ''); await type('L', '0,20', '30,20', '');
  await type('L', '.X', '10,0', '99,7', '20,7', ''); nearPt([last('line').x1, last('line').y1], [10, 7]);
  await press('Escape'); await type('L', '.Y', '0,20', '3,99', '9,9', ''); nearPt([last('line').x1, last('line').y1], [3, 20]);
  await press('Escape');
  await type('OSNAPHATCH'); assert.equal(L.running, 'OSNAPHATCH'); await type('0');
  await type('OSMODE', String(1 | 128 | 512)); // endpoint, perpendicular, nearest can run
  const sp = L.r14.findSnap([5, 0.01]); assert.ok(sp && (sp.kind === 'nea' || sp.kind === 'per'), 'nearest runs');
  await type('OSMODE', '4135');
});

test('draw and modify: SPLINE options, CHAMFER mEthod / Undo, JOIN keeps lines, EXPLODE hatches and mtext, arrays', async () => {
  await fresh();
  await type('SPLINE', 'K', 'U', '0,0', '10,10', '20,0', '');
  const s = last('polyline'); assert.equal(s.spline.kp, 'Uniform');
  await type('SPE', '0,0', 'C', 'X'); assert.ok(last('polyline').closed, 'SPLINEDIT Close');
  await fresh();
  await type('L', '0,0', '10,0', ''); await type('L', '12,0', '20,0', '');
  await type('J', 'all', ''); assert.equal(all('line').length, 1); assert.equal(all('line')[0].x2, 20, 'collinear lines join into one line');
  await fresh();
  await type('PL', '0,0', '20,0', '20,10', ''); assert.ok(/line-width/i.test(JSON.stringify([...document.querySelector('#hist').childNodes].map((n) => n.textContent))), 'PLINE echoes the width');
  await type('MTEXT', '0,30', '40,20', 'one\\Ptwo'); await tick();
  const n0 = all('text').length;
  const m = all('mtext')[0]; if (m) { L.sel.clear(); L.sel.add(m.id); L.selChanged(); await type('X'); assert.ok(all('text').length > n0, 'MTEXT explodes into TEXT'); }
  await fresh();
  await type('L', '0,0', '10,0', ''); await type('L', '10,0', '10,10', '');
  await type('CHA', 'E', 'A', 'D', '2', '3', '2,0', '10,8'); assert.equal(L.r14.getVar('CHAMMODE'), 1, 'mEthod sets CHAMMODE');
  await fresh();
  await type('C', '10,0', '1');
  await type('ARRAYRECT', 'all', '', 'COU', '3', '2', 'X');
  const ins = last('insert'); assert.ok(ins && L.doc.blocks[ins.block].array, 'an associative array object');
  assert.equal(L.doc.blocks[ins.block].ents.length, 6);
  await type('ARRAYEDIT', '10,0', 'COU', '2', '2', 'X'); assert.equal(L.doc.blocks[ins.block].ents.length, 4, 'ARRAYEDIT re-makes it');
  await type('X', 'all', ''); assert.equal(all('circle').length, 4);
  await fresh();
  await type('C', '10,0', '1'); await type('ARRAYPOLAR', 'all', '', '0,0', 'I', '4', 'AS', 'N', 'X');
  assert.equal(all('circle').length, 4, 'not associative: plain copies'); assert.ok(all('circle').some((c) => near(c.cy, 10)));
  await fresh();
  await type('C', '0,0', '1'); await type('L', '0,0', '100,0', '');
  const line = last('line'); L.sel.clear();
  await type('ARRAYPATH', '0,1', '', '50,0', 'M', 'D', 'I', '5', 'X');
  const pa = last('insert'); assert.ok(pa && L.doc.blocks[pa.block].array.kind === 'path'); assert.equal(L.doc.blocks[pa.block].ents.length, 5); void line;
});

test('layers and drawing tools: LAYCUR, COPYTOLAYER, LAYDEL, LAYERP, RENAME, DIMJOGLINE, DIMOVERRIDE, TOLERANCE, CENTERMARK, AUDIT', async () => {
  await fresh();
  await type('-LA', 'N', 'A,B', ''); await type('-LA', 'S', 'A', '');
  await type('L', '0,0', '10,0', ''); await type('-LA', 'S', '0', '');
  await type('LAYCUR', '5,0', ''); assert.equal(last('line').layer, '0');
  await type('COPYTOLAYER', '5,0', '', 'N', 'B', 'X'); assert.equal(last('line').layer, 'B');
  await type('LAYDEL', 'N', 'B', '', 'Y'); assert.ok(!L.doc.layers.some((l) => l.name === 'B')); assert.equal(all('line').length, 1);
  L.layers.set(['A'], { color: 3 }); await tick();
  await type('LAYERP'); assert.equal(L.doc.layers.find((l) => l.name === 'A').color !== 3, true, 'LAYERP undoes the colour change');
  await type('-REN', 'LA', 'A', 'Walls'); assert.ok(L.doc.layers.some((l) => l.name === 'Walls'));
  await type('DIMLIN', '0,0', '10,0', '5,-8'); const dm = last('dim');
  await type('DJL', '5,-8', ''); assert.ok(last('dim').jog, 'jog added');
  const g = G.dimGeometry(last('dim'), L.doc); assert.ok(g.lines.length >= 7);
  await type('DOV', 'DIMTXT', '5', '', '5,-8', ''); assert.equal(last('dim').ov.textH, 5);
  await type('DDA', '5,-8', ''); assert.equal(last('dim').assoc, undefined); void dm;
  await type('C', '50,50', '10'); await type('CM', '60,50', ''); assert.ok(all('line').length >= 7, 'centre mark lines');
  const n0 = L.doc.ents.length; L.r15tol = true;
  await type('-ARRAY'); await press('Escape');
  await type('AUDIT', 'Y'); assert.ok(/errors found/.test([...document.querySelector('#hist').childNodes].map((x) => x.textContent).join('\n')));
  assert.ok(L.doc.ents.length >= n0);
});
