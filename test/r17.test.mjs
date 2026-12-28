// Round 17: the P3 rows of GAPS.md — aliases, small commands, variables, report wording and precision, SOLID, text tools,
// inspection dimensions, associative centre marks, block units, dialogs that replace command-line options.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as X from '../web/r17lib.js';
import * as G from '../web/geom.js';
import * as CV from '../web/curves.js';
import { boot, type, near, last, all, press } from './r9-dom.mjs';

let L, P;
const hist = () => [...document.querySelector('#hist').childNodes].map((x) => x.textContent).join('\n');
const fresh = async () => { if (L.running) await press('Escape'); L.sel.clear(); L.selChanged(); await type('E', 'all', ''); L.sel.clear(); L.selChanged(); };

test('pure: LUPREC lengths, DIST / ID lines with Z, prompt defaults, TIME spans, found messages, solids', () => {
  assert.equal(X.flen(100, {}), '100.0000');
  assert.deepEqual(X.distReport([0, 0], [3, 4], {}), ['Distance = 5.0000,  Angle in XY Plane = 53,  Angle from XY Plane = 0', 'Delta X = 3.0000,  Delta Y = 4.0000,  Delta Z = 0.0000']);
  assert.match(X.idReport([1, 2], {}), /X = 1\.0000\s+Y = 2\.0000\s+Z = 0\.0000/);
  assert.equal(X.precPrompt('Specify height <2.5>', 'dist', {}), 'Specify height <2.5000>');
  assert.equal(X.precPrompt('Enter number of sides <4>', 'string', {}), 'Enter number of sides <4>');
  assert.equal(X.span(755123), '0 days 00:12:35.123');
  assert.equal(X.foundMsg(1, 0, 1), '1 found'); assert.equal(X.foundMsg(1, 0, 2), '1 found, 2 total'); assert.equal(X.foundMsg(1, 1, 2), '1 found (1 duplicate), 2 total');
  assert.deepEqual(X.solidFromPicks([[0, 0], [10, 0], [0, 10], [10, 10]]).pts, [[0, 0], [10, 0], [10, 10], [0, 10]]);
  assert.equal(X.trackTip('Polar', 25, Math.PI / 6, {}), 'Polar: 25.0000 < 30');
  const r = CV.overkill([{ id: 'a', type: 'line', x1: 0, y1: 0, x2: 10, y2: 0, layer: 'A' }, { id: 'b', type: 'line', x1: 0, y1: 0, x2: 10, y2: 0, layer: 'B' }], 1e-6, { ignore: ['layer'] });
  assert.equal(r.remove.length, 1, 'OVERKILL may ignore the layer');
});

test('aliases and new commands exist; variables: POLARMODE bits, TILEMODE, FILLMODE, QTEXTMODE, XDWGFADECTL, DATE, CTABLESTYLE', async () => {
  L = await boot(); P = await import('../web/cmdparse.js');
  for (const [a, c] of Object.entries({ IM: 'IMAGE', TEDIT: 'TEXTEDIT', LMAN: 'LAYERSTATE', BS: 'BSAVE', CT: 'CTABLESTYLE', HB: 'HATCHTOBACK', SN: 'SNAP', EXP: 'EXPORT', IMP: 'IMPORT', DRM: 'DRAWINGRECOVERY', POFF: 'HIDEPALETTES', PON: 'SHOWPALETTES', UC: 'UCSMAN', TI: 'TILEMODE', SO: 'SOLID', GR: 'DDGRIPS', '-BO': '-BOUNDARY' })) assert.equal(P.ALIASES[a], c, a);
  const g = L.r14.getVar;
  assert.equal(g('POLARMODE'), 0); await type('POLARMODE', '4'); assert.equal(g('POLARMODE'), 4); await type('POLARMODE', '0');
  assert.equal(g('XDWGFADECTL'), 70); assert.equal(g('TILEMODE'), 1); assert.ok(g('DATE') > 2400000); assert.equal(typeof g('MILLISECS'), 'number');
  await type('TILEMODE', '0'); assert.ok(L.layout, 'TILEMODE 0 goes to a layout'); await type('TILEMODE', '1'); assert.ok(!L.layout);
  await type('FILL', 'OFF'); assert.equal(g('FILLMODE'), 0); await type('FILL', 'ON');
  await type('QTEXT', 'ON'); assert.equal(L.doc.qtextmode, 1); await type('QTEXT', 'OFF');
  await type('VIEWRES', 'Y', '500'); assert.equal(g('VIEWRES'), 500);
  await type('DRAGMODE', 'OFF'); assert.equal(g('DRAGMODE'), 0); await type('DRAGMODE', 'A');
  assert.equal(g('CTABLESTYLE'), 'Standard'); assert.equal(g('SELECTIONAREAOPACITY'), 25);
  assert.equal(L.toggles.grid, false, 'grid off in a new drawing, as on the reference screen');
});

test('SNAP, SOLID, HATCHTOBACK / TEXTTOFRONT, TIME and STATUS reports', async () => {
  await fresh();
  await type('SNAP', '5'); assert.deepEqual(L.r14.getVar('SNAPUNIT'), [5, 5]); assert.equal(L.toggles.snap, true);
  await type('SNAP', 'A', '2', '3'); assert.deepEqual(L.r14.getVar('SNAPUNIT'), [2, 3]); await type('SNAP', 'OFF'); assert.equal(L.toggles.snap, false);
  await type('SNAP', '10');  await type('SNAP', 'OFF');
  await type('SOLID', '0,0', '10,0', '0,10', '10,10', '20,0', '');
  const s = all('solid'); assert.equal(s.length, 2, 'a strip of solids'); assert.equal(s[1].pts.length, 3);
  assert.ok(G.bbox(s[0])[2] === 10);
  await type('REC', '0,0', '5,5'); await type('H', '1,1', ''); assert.ok(all('hatch').length, 'hatch made');
  await type('TEXT', '50,0', '2.5', '0', 'note', '');
  await type('HB'); assert.equal(L.doc.ents[0].type, 'hatch');
  await type('TEXTTOFRONT', 'T'); assert.equal(L.doc.ents.at(-1).type, 'text');
  await type('TIME', ''); assert.match(hist(), /Total editing time:\s+0 days/); assert.match(hist(), /Times for this drawing:/);
  await type('STATUS'); assert.match(hist(), /objects in Drawing/); assert.match(hist(), /Snap resolution is/); assert.match(hist(), /Fill on {2}Grid off/);
});

test('report precision: DIST, ID, LIST, prompt defaults, TEXT settings line, FILLET settings, selection messages', async () => {
  await fresh();
  await type('DIST', '0,0', '30,40'); assert.match(hist(), /Distance = 50\.0000,  Angle in XY Plane = 53/); assert.match(hist(), /Delta Z = 0\.0000/);
  await type('ID', '1,2'); assert.match(hist(), /Z = 0\.0000/);
  await type('DONUT'); assert.match(L.prompt, /<0\.5000>/); await press('Escape');
  await type('TEXT'); assert.match(hist(), /Text height: {2}2\.5000 {2}Annotative: {2}No {2}Justify: {2}Left/); await press('Escape');
  await type('F'); assert.match(hist(), /Radius = 0\.0000/); await press('Escape');
  await type('L', '0,0', '10,0', ''); await type('L', '0,5', '10,5', '');
  await type('SELECT', '5,0'); assert.match(hist(), /1 found$/m); await type('5,5'); assert.match(hist(), /1 found, 2 total/); await type('5,5'); assert.match(hist(), /1 found \(1 duplicate\), 2 total/); await type('');
  await type('LIST', '5,0', ''); assert.match(hist(), /X= +0\.0000 +Y= +0\.0000 +Z= +0\.0000/);
  await type('LEN'); assert.match(L.prompt, /<DYnamic>/); await press('Escape');
});

test('text tools: JUSTIFYTEXT keeps the words in place, SCALETEXT, TXT2MTXT; mtext background mask survives DXF', async () => {
  await fresh();
  await type('TEXT', '0,0', '2.5', '0', 'Hello', ''); await type('TEXT', '0,-5', '2.5', '0', 'World', '');
  const t = last('text'); const b0 = G.bbox(t, L.doc);
  await type('JUSTIFYTEXT', 'L', '', 'MC'); const u = L.doc.ents.find((e) => e.id === t.id); assert.equal(u.just, 'MC');
  const b1 = G.bbox(u, L.doc); assert.ok(near(b0[0], b1[0], 0.05) && near(b0[2], b1[2], 0.05), 'the words did not move');
  await type('SCALETEXT', 'all', '', 'E', '5'); assert.deepEqual(all('text').map((e) => e.h), [5, 5]);
  await type('TXT2MTXT', 'all', ''); assert.equal(all('text').length, 0); assert.equal(last('mtext').text, 'Hello\nWorld');
  const D = await import('../web/dxf.js');
  const m = { ...last('mtext'), bgmask: { off: 1.5 } }; const out = D.writeDXF({ ...L.doc, ents: [m] }, { version: 'R2000' }); const back = D.parseDXF(out);
  assert.ok(back.ents.find((e) => e.type === 'mtext').bgmask, 'background mask read back');
});

test('SOLID in DXF, centre marks follow the circle, inspection dimensions, block units scale inserts', async () => {
  await fresh();
  const D = await import('../web/dxf.js');
  const back = D.parseDXF(D.writeDXF({ ...L.doc, ents: [{ id: 's1', type: 'solid', layer: '0', pts: [[0, 0], [10, 0], [10, 10], [0, 10]] }] }, { version: 'R2000' }));
  const b12 = D.parseDXF(D.writeDXF({ ...L.doc, ents: [{ id: 's1', type: 'solid', layer: '0', pts: [[0, 0], [10, 0], [5, 8]] }] })); assert.equal(b12.ents.find((e) => e.type === 'solid').pts.length, 3, 'R12 SOLID triangle');
  const so = back.ents.find((e) => e.type === 'solid'); assert.ok(so); assert.deepEqual(so.pts, [[0, 0], [10, 0], [10, 10], [0, 10]]);
  await type('C', '50,50', '10'); await type('CENTERMARK', '60,50', '');
  await type('M', '60,50', '', '50,50', '70,50');
  const cm = all('line').filter((l) => l.cfollow); assert.ok(cm.length >= 2); assert.ok(near((cm[0].x1 + cm[0].x2) / 2, 70), 'the mark moved with the circle');
  await type('DIMLIN', '0,0', '30,0', '15,-10'); const d = last('dim');
  const g = G.dimGeometry({ ...d, insp: { shape: 'round', label: 'A', rate: '100%' } }, L.doc); assert.equal(g.text.text, 'A  30  100%'); assert.equal(g.arcs.length, 2);
  L.doc.blocks = { ...L.doc.blocks, INCH: { base: [0, 0], ents: [{ type: 'line', x1: 0, y1: 0, x2: 1, y2: 0, layer: '0' }], units: 'Inches' } };
  await type('-INSERT', 'INCH', '0,0', '1', '', '0'); assert.ok(near(last('insert').sx, 25.4), 'inches into millimetres');
});

test('dialogs: BOUNDARY, OVERKILL, HATCHEDIT open; -BOUNDARY / -OVERKILL / -HATCHEDIT keep the options; keys and palettes', async () => {
  await fresh();
  await type('BOUNDARY'); assert.match(document.querySelector('#dialogCard').innerHTML, /Boundary Creation/); L.closeDialog(); await type('');
  await type('L', '0,0', '10,0', ''); await type('L', '0,0', '10,0', '');
  await type('-OVERKILL', 'all', ''); assert.equal(all('line').length, 1);
  await type('HIDEPALETTES'); assert.match(hist(), /Palettes hidden/); await type('SHOWPALETTES');
  await press('F4'); assert.match(hist(), /<3D Object Snap on>/); await press('F4');
  await type('L', '0,0'); await press('j', { ctrlKey: true }); assert.ok(!L.running, 'Ctrl+J acts as Enter');
  await type('UCSMAN'); assert.match(document.querySelector('#dialogCard').innerHTML, /World/); L.closeDialog();
  await type('TEXTSCR'); assert.match(document.querySelector('#dialogCard').innerHTML, /Text Window/); L.closeDialog();
});

test('managers and lists: Linetype Manager, Lineweight Settings, SCALELISTEDIT, HYPERLINK, imperial scales, undo labels', async () => {
  await fresh();
  const card = () => document.querySelector('#dialogCard').innerHTML;
  await type('LINETYPE'); assert.match(card(), /Linetype Manager/); L.closeDialog();
  await type('-LINETYPE', 'Load', 'CENTER', ''); assert.ok(Object.keys(L.doc.linetypes || {}).some((n) => /center/i.test(n)));
  await type('LWEIGHT'); assert.match(card(), /Lineweight Settings/); L.closeDialog();
  await type('SCALELISTEDIT'); assert.match(card(), /Edit Drawing Scales/); L.closeDialog();
  const LY = await import('../web/layout.js');
  assert.ok(near(LY.parseScale('1/4" = 1\'-0"'), 0.25 * 25.4 / 12), 'architectural scale by name'); assert.equal(LY.scaleLabel(1 / 4), '1:4');
  await type('C', '0,0', '5'); await type('HYPERLINK', 'L', ''); assert.match(card(), /Insert Hyperlink/); L.closeDialog(); await type('');
  const PM = await import('../web/propmodel.js'); void PM;
});

test('layouts and files: TOOLPALETTES, VIEWDETAILS, DIMINSPECT dialog, EXPORT dialog, LOCKUI, layer notify, recent pins', async () => {
  await fresh();
  const card = () => document.querySelector('#dialogCard').innerHTML;
  await type('TOOLPALETTES'); assert.match(card(), /Tool Palettes/); L.closeDialog();
  await type('VIEWDETAILS'); assert.match(card(), /Plot and Publish Details/); L.closeDialog();
  await type('EXPORT'); assert.match(card(), /Export Data/); assert.match(card(), /DXF 2018/); L.closeDialog();
  await type('DIMLIN', '0,0', '30,0', '15,-10'); await type('DIMINSPECT', 'L', ''); assert.match(card(), /Inspection Dimension/); L.closeDialog(); await type('');
  await type('LOCKUI'); assert.equal(L.r14.getVar('LOCKUI'), 15); await type('LOCKUI'); assert.equal(L.r14.getVar('LOCKUI'), 0);
  await type('LAYEREVAL', '2'); await type('LAYERNOTIFY', '1'); await type('-LAYER', 'N', 'FRESH', '');
  await type('LAYRECONCILE'); assert.ok(L.doc.vars.LAYERBASE.includes('FRESH'));
  await type('UCSICON', 'P'); assert.match(card(), /UCS Icon/); L.closeDialog();
});
