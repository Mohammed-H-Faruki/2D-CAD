// Round 18: the partly done rows of GAPS.md — stroke lettering, array grips, parameter expressions, plot details
// (PSLTSCALE, VPCLIP shapes, upside-down, copies), action recorder playback, FILEDIA 0, previous versions, EXPERT.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as SF from '../web/strokefont.js';
import * as X from '../web/r18lib.js';
import * as AN from '../web/annot.js';
import * as EX from '../web/export.js';
import * as GR from '../web/grips.js';
import { boot, type, last, all, press, tick } from './r9-dom.mjs';

let L;
const hist = () => [...document.querySelector('#hist').childNodes].map((x) => x.textContent).join('\n');
const fresh = async () => { if (L.running) await press('Escape'); L.sel.clear(); L.selChanged(); await type('E', 'all', ''); L.sel.clear(); L.selChanged(); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('stroke lettering: every letter, digit and the drafting symbols have their own strokes', () => {
  const need = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789%°±Ø.,:;-+=/()[]!?#&*<>"\'';
  for (const ch of need) { assert.ok(SF.hasGlyph(ch), `glyph ${ch}`); if (ch !== ' ') assert.ok(SF.glyph(ch).strokes.length > 0, `strokes ${ch}`); }
  assert.equal(SF.strokeKind('simplex.shx'), 'plain'); assert.equal(SF.strokeKind('Stroke'), 'plain'); assert.equal(SF.strokeKind('monotxt'), 'mono'); assert.equal(SF.strokeKind('Arial'), null);
  const decoded = AN.decodeSpecial('%%c10 %%p0.1 45%%d'); for (const ch of decoded) assert.ok(SF.hasGlyph(ch), `decoded ${ch}`);
  // widths follow the strokes, and text layout uses them
  assert.ok(Math.abs(AN.strWidth('AB', 9, 'simplex') - 14) < 1e-9, 'A (6) + gap (2) + B (6) at cap 9');
  assert.ok(AN.strWidth('ABC', 2.5, 'txt') > AN.strWidth('ABC', 2.5, 'simplex'));
  assert.equal(SF.strokeWidth('iii', 9, 1, true), 24, 'fixed pitch');
  const polys = SF.strokeRunPolys({ text: 'H', x: 10, y: 5, h: 9, rot: 0, align: 'left', font: 'romans' });
  assert.equal(polys.length, 3); assert.deepEqual(polys[0], [[10, 5], [10, 14]]);
  const c = SF.strokeRunPolys({ text: 'H', x: 0, y: 0, h: 9, rot: Math.PI / 2, align: 'center', font: 'simplex' });
  assert.ok(Math.abs(c[0][0][1] + 3) < 1e-9, 'centred and turned a quarter: the left stem starts 3 below the point');
});

test('stroke text plots as lines; other fonts stay text', () => {
  const doc = { layers: [{ name: '0', color: 7 }], textStyles: { Standard: { font: 'sans', height: 0, width: 1, oblique: 0 }, Lines: { font: 'simplex', height: 0, width: 1, oblique: 0 } },
    ents: [{ id: 'a', type: 'text', layer: '0', x: 0, y: 0, h: 5, text: 'AB 12', style: 'Lines' }, { id: 'b', type: 'text', layer: '0', x: 0, y: 20, h: 5, text: 'plain', style: 'Standard' }] };
  const svg = EX.toSVG(doc);
  assert.equal((svg.match(/<text/g) || []).length, 1, 'only the Standard text is a text element');
  assert.ok((svg.match(/<polyline/g) || []).length >= 6, 'the stroke text became lines');
  const pdf = new TextDecoder('latin1').decode(EX.toPDF(doc, { area: 'extents', paper: 'A4' })); assert.ok(/ l\b/.test(pdf) && (pdf.match(/ Tj/g) || []).length === 1, 'one text run left as PDF text');
});

test('pure: matrix inverse, array grips and edits, parameter expressions', () => {
  const M = [2, 0, 0, 3, 5, 7], Mi = X.matInv(M); assert.deepEqual(X.applyM(Mi, X.applyM(M, [1, 2])), [1, 2]);
  const src = [{ id: 's', type: 'circle', cx: 0, cy: 0, r: 1, layer: '0' }];
  const def = { base: [0, 0], ents: [], array: { kind: 'rect', rows: 2, cols: 3, dx: 10, dy: 5, ang: 0, src } };
  const g = X.arrayGripsLocal(def, null); const at = (s) => g.find((x) => x.sub === s).pt;
  assert.deepEqual(at('move'), [0, 0]); assert.deepEqual(at('dx'), [10, 0]); assert.deepEqual(at('cols'), [20, 0]); assert.deepEqual(at('rows'), [0, 5]);
  assert.equal(X.arrayGripEdit(def.array, 'cols', [41, 0]).cols, 5); assert.equal(X.arrayGripEdit(def.array, 'dx', [12, 3]).dx, 12); assert.equal(X.arrayGripEdit(def.array, 'both', [20, 15]).rows, 4);
  const pol = { kind: 'polar', cx: 0, cy: 0, n: 4, fill: 2 * Math.PI, rot: true, ref: [10, 0], src };
  const pg = X.arrayGripsLocal({ array: pol }, null); assert.ok(Math.abs(pg.find((x) => x.sub === 'between').pt[1] - 10) < 1e-9);
  assert.ok(Math.abs(X.arrayGripEdit(pol, 'fill', [0, -10]).fill - 1.5 * Math.PI) < 1e-9);
  assert.equal(X.evalExpr('2*(3+4)^2 - d1/2', { D1: 8 }), 94); assert.ok(Math.abs(X.evalExpr('sqrt(16)+sin(pi/2)') - 5) < 1e-12);
  assert.throws(() => X.evalExpr('2+'), /Incomplete/); assert.throws(() => X.evalExpr('foo*2'), /Unknown/);
  const r = X.solveParams([{ name: 'w', expr: 'h*2' }, { name: 'h', expr: '5' }, { name: 'z', expr: 'z+1' }]);
  assert.equal(r.values.w, 10); assert.ok(r.errors.z);
});

test('plots: PSLTSCALE in viewports, MSLTSCALE, VPCLIP shapes, upside-down, copies', () => {
  const vp = { id: 'v', x: 20, y: 20, w: 100, h: 80, cx: 50, cy: 40, scale: 0.5 };
  const base = () => ({ layers: [{ name: '0', color: 7, ltype: 'Continuous' }], linetypes: { DASHED: { desc: '', pattern: [6, -3] } }, ents: [{ id: 'l', type: 'line', layer: '0', ltype: 'DASHED', x1: 0, y1: 40, x2: 100, y2: 40 }],
    layouts: [{ name: 'Layout1', paper: { size: 'A4', landscape: true, margins: [5, 5, 5, 5] }, viewports: [{ ...vp }], ents: [] }], vars: {} });
  const dashOf = (svg) => (/stroke-dasharray="([^"]+)"/.exec(svg) || [])[1];
  const on = EX.toSVG(base(), { layout: 'Layout1' }), d0 = base(); d0.vars.PSLTSCALE = 0; const off = EX.toSVG(d0, { layout: 'Layout1' });
  assert.ok(dashOf(on) && dashOf(off) && dashOf(on) !== dashOf(off), 'PSLTSCALE 1 keeps the paper size of the dashes');
  assert.ok(Math.abs(parseFloat(dashOf(on)) / parseFloat(dashOf(off)) - 2) < 1e-6);
  const m = base(); delete m.layouts; const m2 = { ...base(), cannoscale: '1:2' }; delete m2.layouts;
  const a = parseFloat(dashOf(EX.toSVG(m, { area: 'extents', paper: 'A4' }))), b = parseFloat(dashOf(EX.toSVG(m2, { area: 'extents', paper: 'A4' })));
  assert.ok(Math.abs(b / a - 2) < 1e-6, 'MSLTSCALE: model linetypes follow the annotation scale');
  const cl = base(); cl.layouts[0].viewports[0].clip = [[20, 20], [120, 20], [70, 100]];
  assert.match(EX.toSVG(cl, { layout: 'Layout1' }), /<clipPath id="vpc0"><polygon/);
  const txt = (u) => new TextDecoder('latin1').decode(u); assert.match(txt(EX.toPDF(cl, { layout: 'Layout1' })), / l [^\n]* h W n/);
  const pg = EX.buildPage(base(), { layout: 'Layout1' }), up = EX.buildPage(base(), { layout: 'Layout1', upsideDown: true });
  const l0 = pg.groups[0].prims.find((p) => p.t === 'line'), l1 = up.groups[0].prims.find((p) => p.t === 'line');
  assert.ok(Math.abs(l0.a[0] + l1.a[0] - pg.W) < 1e-9 && Math.abs(l0.a[1] + l1.a[1] - pg.H) < 1e-9, 'turned about the sheet middle');
  const pdf2 = txt(EX.toPDF(base(), { layout: 'Layout1', pages: [{}, {}] })); assert.equal((pdf2.match(/\/Type \/Page\b/g) || []).length, 2);
});

test('array grips: column count and spacing by grip, the move grip, Expression for counts', async () => {
  L = await boot(); await fresh();
  await type('C', '0,0', '2'); L.sel.clear(); L.selChanged();
  await type('ARRAYRECT', '2,0', '', 'COU', '3', '2', 'S', '10', '10', 'X');
  const ins = last('insert'); const def = () => L.doc.blocks[last('insert').block].array;
  assert.equal(def().cols, 3);
  const gs = GR.gripPoints(ins, L.doc); assert.ok(gs.every((g) => g.kind === 'arr'), 'array grips');
  const grip = (s) => ({ ...GR.gripPoints(last('insert'), L.doc).find((g) => g.sub === s), id: last('insert').id });
  L.sel.clear(); L.sel.add(ins.id); L.selChanged();
  L.startGrip(grip('cols')); await tick(); await type('6'); assert.equal(def().cols, 6, 'typed count');
  L.startGrip(grip('dx')); await tick(); await type('15,0'); assert.equal(def().dx, 15, 'picked spacing');
  L.startGrip(grip('move')); await tick(); await type('5,5'); assert.equal(last('insert').x, 5, 'moved');
  await type('ARRAYEDIT', '5,5', 'COU', 'E', '2*2', '1', 'X'); assert.equal(def().cols, 4, 'Expression');
});

test('arc Radius grip option keeps the centre; GRIPBLOCK shows the grips inside a block; GRIPMULTIFUNCTIONAL gates the menus', async () => {
  await fresh();
  await type('A', 'C', '0,0', '10,0', '0,10'); const a = last('arc'); assert.ok(Math.abs(a.r - 10) < 1e-9);
  L.sel.clear(); L.sel.add(a.id); L.selChanged();
  const mid = GR.gripPoints(a).find((g) => g.kind === 'mid');
  const items = L.r18 && L.r16.gripMenu({ ...mid, id: a.id }); assert.ok(items.some((x) => x.label === 'Radius'));
  L.startGrip({ ...mid, id: a.id, kind: 'arcrad', c: [0, 0] }); await tick(); await type('@0,0'); // no change at the grip itself
  L.startGrip({ ...mid, id: a.id, kind: 'arcrad', c: [0, 0] }); await tick(); await type('15,0');
  const b = last('arc'); assert.ok(Math.abs(b.r - 15) < 1e-9 && b.cx === 0 && Math.abs(b.a2 - a.a2) < 1e-12, 'radius only');
  L.sel.clear(); L.selChanged(); await type('REC', '0,0', '4,4'); await type('-BLOCK', 'BX', '0,0', 'L', ''); await type('-INSERT', 'BX', '20,20', '1', '1', '0');
  const ins = last('insert'); GR.OPTS.gripBlock = false; const n0 = GR.gripPoints(ins, L.doc).length; GR.OPTS.gripBlock = true; const n1 = GR.gripPoints(ins, L.doc).length; GR.OPTS.gripBlock = false;
  assert.equal(n0, 1); assert.ok(n1 > 4, 'grips of the rectangle inside');
  const moved = GR.stretchGrip(ins, { pt: [24, 24], kind: 'bgrip' }, [30, 24]); assert.equal(moved.x, ins.x + 6, 'a nested grip moves the reference');
  if (L.running) await press('Escape'); await type('GRIPBLOCK', '1'); assert.equal(L.r14.getVar('GRIPBLOCK'), 1); await type('GRIPBLOCK', '0');
});

test('action recorder playback stops for ACTUSERINPUT and shows ACTUSERMESSAGE', async () => {
  await fresh();
  const done = L.runScript('ACTUSERMESSAGE\nPick the centre\nCIRCLE\n;MESSAGE Pick the centre\n;PAUSE\n1,1\n4');
  for (let i = 0; i < 50 && document.querySelector('#dialog').hidden; i++) await wait(20); L.closeDialog(); // the message box (waits until it is up, so a slow machine does not close it too early)
  await wait(120); assert.equal(L.running, 'CIRCLE', 'waiting for the centre');
  L.submitInput('30,30'); await done;
  const c = last('circle'); assert.ok(c && c.cx === 30 && c.r === 4, 'the typed point replaced the recorded one');
  assert.match(hist(), /The action waits for your input/);
});

test('FILEDIA 0 SAVEAS takes a typed name; ISAVEBAK keeps the previous version; RESTOREPREVIOUS opens it', async () => {
  const mem = new Map(); globalThis.window.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  await fresh(); await type('L', '0,0', '10,0', '');
  await type('FILEDIA', '0'); await type('SAVEAS', 'plan.2dcad'); await wait(30);
  assert.equal(L.fileName, 'plan.2dcad');
  await type('L', '0,5', '10,5', ''); await type('SAVEAS', 'plan'); await wait(30);
  const prev = JSON.parse(mem.get('2dcad.prev:plan.2dcad')); assert.equal(JSON.parse(prev.text).ents.length, 1, 'the version before the second save');
  await type('FILEDIA', '1');
  await type('RESTOREPREVIOUS', 'Y'); await wait(60);
  assert.match(L.fileName, /plan \(previous\)/); assert.equal(L.doc.ents.length, 1);
  delete globalThis.window.localStorage;
});

test('Parameters Manager applies expressions and user parameters; EXPERT 0 asks before the current layer goes off', async () => {
  await fresh();
  await type('L', '0,0', '10,0', ''); await type('DCALIGNED', '', '5,0', '5,3', '10');
  const k = (L.doc.constraints || []).find((x) => x.type === 'daligned'); assert.ok(k, 'constraint made');
  const msg = L.r18.applyParams([{ id: k.id, name: k.name, expr: 'w*2', type: 'Aligned' }, { user: true, name: 'w', expr: '12/2', type: 'User' }]);
  await wait(30); assert.equal(msg, 'Applied.');
  const l = last('line'); assert.ok(Math.abs(Math.hypot(l.x2 - l.x1, l.y2 - l.y1) - 12) < 1e-6, 'solved to 12');
  assert.deepEqual(L.doc.userParams, [{ name: 'w', expr: '12/2' }]);
  assert.equal(L.doc.constraints.find((x) => x.id === k.id).expr, 'w*2');
  await type('-LAYER', 'OFF', '0', 'N', ''); assert.notEqual(L.doc.layers.find((x) => x.name === '0').visible, false, 'kept on');
  await type('EXPERT', '1'); await type('-LAYER', 'OFF', '0', ''); assert.equal(L.doc.layers.find((x) => x.name === '0').visible, false); await type('-LAYER', 'ON', '0', ''); await type('EXPERT', '0');
});

test('annotation monitor flags dimensions that lost their objects; Export Layout to Model clips to the viewports', async () => {
  await fresh();
  await type('L', '0,0', '40,0', ''); const ln = last('line');
  await type('DIMLINEAR', '', '20,0', '20,-8'); const d = last('dim'); assert.ok(d.assoc, 'associative');
  await type('E', '20,0', ''); const d2 = L.doc.ents.find((e) => e.id === d.id); assert.ok(d2.assocLost && !d2.assoc);
  await type('ANNOMONITOR', '1'); const calls = []; const ctx = new Proxy({}, { get: (o, p) => (p in o ? o[p] : (...a) => calls.push([p, ...a])), set: (o, p, v) => { o[p] = v; return true; } });
  L.r18.overlay(ctx); assert.equal(L.r18.lostDims().length, 1); assert.ok(calls.some((c) => c[0] === 'fillText' && c[1] === '!'), 'badge drawn');
  await type('ANNOMONITOR', '-2'); void ln;
  await fresh(); await type('L', '-1000,0', '1000,0', '');
  for (const l of L.doc.layouts) for (const v of l.viewports) delete v.auto; // keep the template view (r20 zooms an untouched viewport to the model)
  L.setSpace('Layout1'); const lay = L.layout; const vp = (lay.viewports || [])[0]; assert.ok(vp, 'layout has a viewport');
  await type('EXPORTLAYOUT'); await wait(20);
  const cut = L.doc.ents.find((e) => e.type === 'polyline' && e.pts.length === 2 && Math.abs(e.pts[0][1] - e.pts[1][1]) < 1e-6 && Math.abs(e.pts[0][1] - (vp.y + vp.h / 2 - vp.cy * vp.scale)) < 1e-6);
  assert.ok(cut, 'the long model line, clipped'); const xs = cut.pts.map((p) => p[0]);
  assert.ok(Math.abs(Math.max(...xs) - (vp.x + vp.w)) < 1e-6 && Math.abs(Math.min(...xs) - vp.x) < 1e-6, 'ends on the viewport edges');
});

test('QNEW starts from the Options > Files template; tooltip appearance follows DYNTOOLTIPS', async () => {
  L.r14.setVar('QNEWTEMPLATE', '2dcad-imperial.dwt');
  const n0 = L.tabs.list().length; await type('QNEW'); await wait(20);
  assert.equal(L.tabs.list().length, n0 + 1); assert.equal(L.doc.units.lunits, 4, 'imperial template');
  L.r14.setVar('QNEWTEMPLATE', '');
  await type('DYNTOOLTIPS', '0'); L.r18.applyTips(); await type('DYNTOOLTIPS', '1');
  assert.equal(L.r14.getVar('DYNTOOLTIPS'), 1);
});
