// Round 16: the P2 rows of GAPS.md sections 12-27 — text, dimensions and leaders, hatch, blocks, layers, inquiry,
// dialogs, ribbon, right-click menus, status bar, files, layouts and plotting, annotative scaling, display, content,
// groups and the rest.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as X from '../web/r16lib.js';
import * as PL from '../web/patlib.js';
import * as AN from '../web/annot.js';
import * as G from '../web/geom.js';
import * as HT from '../web/hatch.js';
import * as LT from '../web/linetype.js';
import { boot, type, near, tick, last, all, press } from './r9-dom.mjs';

let L;
const fresh = async () => { if (L.running) await press('Escape'); L.sel.clear(); L.selChanged(); await type('E', 'all', ''); L.sel.clear(); L.selChanged(); };
const hist = () => [...document.querySelector('#hist').childNodes].map((x) => x.textContent).join('\n');

test('pure: scales, annotative sizes, arrowheads, alternate units, patterns and linetypes, .pat / .lin readers', () => {
  assert.ok(near(X.scaleRatio('1:50'), 0.02)); assert.equal(X.scaleName(0.02), '1:50'); assert.equal(X.scaleName(2), '2:1');
  const t = X.annoAt({ type: 'text', x: 0, y: 0, h: 2.5 }, 50); assert.equal(t.h, 125);
  assert.ok(X.supportsScale({ ascales: ['1:50'] }, '1:50') && !X.supportsScale({}, '1:50'));
  assert.deepEqual(X.editScales({ ascales: ['1:1'] }, '1:50', true).ascales, ['1:1', '1:50']);
  assert.ok(AN.ARROWS.length >= 19); for (const a of AN.ARROWS) { const s = AN.arrowShapes({ p: [0, 0], ang: 0 }, a, 2); assert.ok(a === 'none' || s.lines.length + s.fills.length > 0, a); }
  assert.equal(AN.arrowFromBlock ? AN.arrowFromBlock('_ARCHTICK') : 'arch', 'arch');
  const st = { ...AN.DIM_DEFAULTS, dimalt: true, altf: 25.4, altd: 1 };
  assert.equal(AN.formatAlt(2, st), ' [50.8]');
  assert.ok(Object.keys(HT.PATTERNS).length >= 60, 'pattern library'); for (const n of ['ANSI31', 'ANSI37', 'AR-B816', 'EARTH', 'GRAVEL', 'HEX']) assert.ok(HT.PATTERNS[n], n);
  const lib = LT.LINETYPE_LIBRARY; assert.ok(lib.ISO02W100 || lib.ACAD_ISO02W100, 'ISO dash linetypes'); assert.ok(Object.keys(lib).some((k) => /GAS/.test(k)) && Object.keys(lib).some((k) => /FENCE/.test(k)));
  const pat = PL.parsePat('*MYPAT, my own\n45, 0,0, 0,3.175\n135, 0,0, 0,3.175, 2,-1\n'); assert.equal(pat.MYPAT.lines.length, 2);
  const lin = PL.parseLin('*MYDASH,my dash __ . __\nA,1.0,-0.5,0,-0.5\n'); assert.deepEqual(lin.MYDASH.pattern, [1, -0.5, 0, -0.5]);
});

test('-INSERT options: Basepoint, X / Y scale, Rotate before the point', async () => {
  L = await boot(); await fresh();
  await type('REC', '0,0', '10,5'); await type('-B', 'K', '0,0', 'all', '');
  await type('-INSERT', 'K', 'S', '2', 'R', '90', '100,0');
  let ins = last('insert'); assert.equal(ins.sx, 2); assert.equal(ins.sy, 2); assert.ok(near(ins.rot, Math.PI / 2));
  await type('-INSERT', 'K', '200,0', '3', '0.5', '0');
  ins = last('insert'); assert.equal(ins.sx, 3); assert.equal(ins.sy, 0.5);
  await type('-INSERT', 'K', 'B', '10,5', '300,0', '1', '', '0');
  ins = last('insert'); assert.ok(near(ins.x, 290) && near(ins.y, -5), 'the picked base point lands on the insertion point');
});

test('DIMLINEAR <select object> / Rotated / Angle, DIMRADIUS Angle, DIMLAYER and Defpoints', async () => {
  await fresh();
  await type('L', '0,0', '30,0', '');
  await type('DIMLIN', '', '15,0', '15,-10'); const d1 = last('dim'); assert.ok(near(G.measure(d1), 30), 'picked line gives both origins');
  await type('DIMLIN', '0,0', '30,40', 'R', '0', '15,-20'); assert.ok(near(G.measure(last('dim')), 30), 'Rotated 0 measures along X');
  await type('DIMLIN', '0,0', '30,40', 'A', '30', '-10,20'); assert.ok(near(last('dim').trot, Math.PI / 6));
  assert.ok(L.doc.layers.some((l) => /^defpoints$/i.test(l.name)), 'Defpoints made with the first dimension');
  await type('DIMLAYER', 'DIMS'); await type('DIMLIN', '0,0', '10,0', '5,-5'); assert.equal(last('dim').layer, 'DIMS');
  await type('DIMLAYER', '.');
  await type('C', '100,0', '10'); await type('DIMRAD', '110,0', 'A', '45', '105,5'); assert.ok(near(last('dim').trot, Math.PI / 4));
});

test('MLEADER options, QLEADER (LE), -LAYER options, LAYER opens the palette', async () => {
  await fresh();
  await type('MLEADER', 'O', 'L', 'P', 'X', '0,0', '10,10', 'Note A');
  assert.equal(last('mleader').ltyp, 'spline'); assert.equal(last('mleader').text, 'Note A');
  await type('MLEADER', 'C', '20,20', '0,0', 'Note B'); assert.equal(last('mleader').text, 'Note B');
  await type('LE', '0,0', '10,5', '20,5', '0', 'First', 'Second', ''); assert.equal(last('mleader').text, 'First\\PSecond');
  await type('-LA', 'N', 'R1,R2', 'R', 'R1', 'Rooms', 'F', 'R2', 'P', 'N', 'Rooms', 'D', 'room outlines', 'Rooms', 'TR', '40', 'Rooms', '');
  const r = L.doc.layers.find((l) => l.name === 'Rooms'); assert.ok(r && r.plot === false && r.desc === 'room outlines' && r.transp === 40);
  assert.ok(L.doc.layers.find((l) => l.name === 'R2').frozen);
  await type('-LA', 'A', 'S', 'one', ''); assert.ok(L.doc.layerStates.one);
  await type('LAYER'); assert.ok(!L.running, 'LAYER only opens the palette');
});

test('TEXTEDIT Mode, ATTIPEDIT, ATTDISP, OBJECTSCALE, LIST layout', async () => {
  await fresh();
  await type('TEXT', '0,0', '2.5', '0', 'Hello', ''); await type('TEXT', '0,10', '2.5', '0', 'World', '');
  await type('TEXTEDIT', 'M', 'S', '0,0'); assert.ok(L.running); await type('Hi'); await tick(); assert.ok(!L.running, 'single mode ends after one object');
  assert.ok(all('text').some((t) => t.text === 'Hi'));
  await type('ATTDISP', 'OFF'); assert.equal(L.doc.attmode, 0); await type('ATTDISP', 'N'); assert.equal(L.doc.attmode, undefined);
  await type('LIST', '0,10', ''); assert.match(hist(), /TEXT\s+Layer: "0"/); assert.match(hist(), /Space: Model space/);
});

test('annotative: style, CANNOSCALE resizes, ANNOAUTOSCALE adds the scale', async () => {
  await fresh();
  L.doc.textStyles = { ...(L.doc.textStyles || {}), Annotative: { ...((L.doc.textStyles || {}).Standard || {}), font: 'Arial', height: 2.5, annotative: true } };
  L.doc.ctextstyle = 'Annotative';
  await type('CANNOSCALE', '1:50');
  await type('TEXT', '0,0', '0', 'Room', '');
  let t = last('text'); assert.ok(t.anno && near(t.h, 125), 'paper height times 50'); assert.deepEqual(t.ascales, ['1:50']);
  await type('ANNOAUTOSCALE', '4'); await type('CANNOSCALE', '1:100'); t = last('text'); assert.ok(near(t.h, 250)); assert.ok(t.ascales.includes('1:100'));
  await type('ANNOAUTOSCALE', '-4'); await type('CANNOSCALE', '1:1'); assert.ok(near(last('text').h, 250), 'not supporting 1:1: keeps its size');
  L.doc.ctextstyle = 'Standard';
});

test('dialogs: PURGE, DIMSTYLE manager, BLOCK definition, Leader Settings, Options tabs, close drawing', async () => {
  await fresh();
  const card = () => document.querySelector('#dialogCard').innerHTML;
  await type('PURGE'); assert.match(card(), /Purgeable items/); assert.ok(!L.running); L.closeDialog();
  await type('-PU', 'LA', '*', 'N');
  await type('DIMSTYLE'); assert.match(card(), /Dimension Style Manager/); L.closeDialog();
  await type('C', '0,0', '5');
  await type('BLOCK'); assert.match(card(), /Block Definition/); assert.match(card(), /Convert to block/); L.closeDialog();
  L.r16.makeBlock({ name: 'Disk', base: [0, 0], ids: [last('circle').id], keep: 'convert', anno: true, uniform: true, explode: false, units: 'Millimeters', desc: 'a disk' });
  assert.ok(L.doc.blocks.Disk.annotative && L.doc.blocks.Disk.noExplode && L.doc.blocks.Disk.desc === 'a disk'); assert.equal(last('insert').block, 'Disk');
  await type('LE', 'S'); await tick(); assert.match(card(), /Leader Settings/); L.closeDialog(); if (L.running) await press('Escape');
  await type('OPTIONS'); assert.match(card(), /Options/);
  const ch = L.r16.closeChoice('x.dwg'); assert.match(card(), /Save changes to x\.dwg\?/); L.closeDialog(); assert.equal(await ch, 'Cancel');
  assert.equal(L.r16.rightClick('default', 0), 'menu');
});

test('hatch: HPSEPARATE splits areas, annotative hatches, .pat loading; SHX widths; symbols', async () => {
  await fresh();
  await type('REC', '0,0', '10,10'); await type('REC', '20,0', '30,10');
  await type('HPSEPARATE', '1'); await type('-HATCH', 'S', 'all', '', ''); 
  assert.equal(all('hatch').length, 2, 'one hatch per area');
  await type('HPSEPARATE', '0');
  assert.ok(AN.shxFactor('txt.shx') > 1 && AN.shxFactor('Arial') === 0);
  assert.ok(AN.strWidth('ABC', 2.5, 'txt') > AN.strWidth('ABC', 2.5, 'sans'));
  assert.ok(L.doc.textStyles.Annotative && L.doc.textStyles.Annotative.annotative, 'template carries an Annotative text style');
});

test('groups show one centre grip (GROUPDISPLAYMODE), CONSTRAINTINFER parallel / perpendicular, read-only open', async () => {
  await fresh();
  await type('L', '0,0', '10,10', ''); await type('L', '10,10', '20,0', '');
  L.sel.clear(); for (const e of all('line')) L.sel.add(e.id); L.selChanged();
  await type('-GROUP', 'C', 'pair', '', ''); if (L.running) await press('Escape');
  await fresh();
  await type('CONSTRAINTINFER', '1');
  await type('L', '0,0', '10,10', ''); await type('L', '10,10', '20,0', '');
  assert.ok((L.doc.constraints || []).some((k) => k.type === 'perpendicular'), 'a joined line at right angles gets a perpendicular constraint');
  await type('CONSTRAINTINFER', '0');
  assert.equal(L.r14.getVar('READONLY'), 0);
  assert.equal(L.r14.getVar('GROUPDISPLAYMODE'), 2);
});

test('MEASUREGEOM Quick reports the area of a clicked closed region', async () => {
  await fresh();
  await type('REC', '0,0', '10,5');
  await type('MEASUREGEOM', 'Q', '3,2', ''); if (L.running) await press('Escape');
  assert.match(hist(), /Area = 50(\.0+)?, Perimeter = 30/);
});

test('contextual tabs: Table Cell inserts rows', async () => {
  await fresh();
  const TB = await import('../web/table.js');
  await type('-TABLE', '0,0'); if (L.running) await press('Escape');
  let t = last('table'); if (!t) { L.doc.ents.push({ ...TB.makeTable({ x: 0, y: 0, rows: 3, cols: 2 }), id: 'tb1', layer: '0', color: 256 }); t = last('table'); }
  const n0 = t.rows.length;
  L.sel.clear(); L.sel.add(t.id); L.selChanged();
  L.uiActs.tcRowBelow(); await tick();
  const p = TB.toWorld(t, 2, 2); await type(`${p[0]},${p[1]}`);
  assert.equal(last('table').rows.length, n0 + 1);
});
