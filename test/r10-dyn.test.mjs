// Round 10 dynamic blocks: stretch / move / rotate / flip actions, visibility states, lookup tables, value sets,
// per-insert anonymous blocks, block editor round trip, DXF output, and the BEDIT → BPARAMETER → BACTION flow in the UI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as DB from '../web/dynblock.js';
import * as BE from '../web/blockedit.js';
import * as G from '../web/geom.js';
import * as PM from '../web/propmodel.js';
import { writeDXF, parseDXF } from '../web/dxf.js';
import { boot, type, near, tick } from './r9-dom.mjs';
import * as D from './r9-dom.mjs';

const door = () => ({
  base: [0, 0],
  ents: [
    { id: 'r', type: 'polyline', layer: '0', color: 256, pts: [[0, 0], [100, 0], [100, 50], [0, 50]], closed: true },
    { id: 'sw', type: 'line', layer: '0', color: 256, x1: 0, y1: 50, x2: 100, y2: 100 },
    { id: 'k', type: 'circle', layer: '0', color: 256, cx: 20, cy: 25, r: 3 },
  ],
  dyn: {
    params: [
      { name: 'Distance1', type: 'linear', p1: [0, 0], p2: [100, 0], vset: { type: 'incr', incr: 10, min: 50, max: 200 } },
      { name: 'Visibility1', type: 'visibility', p: [50, -10], states: [{ name: 'Open', hidden: [] }, { name: 'Closed', hidden: ['sw'] }] },
      { name: 'Lookup1', type: 'lookup', p: [80, -10], cols: ['Distance1', 'Visibility1'], rows: [{ label: 'Small', vals: ['60', 'Closed'] }, { label: 'Large', vals: ['150', 'Open'] }] },
      { name: 'Position1', type: 'point', p: [20, 25] },
      { name: 'Angle1', type: 'rotation', c: [20, 25], r: 10, a0: 0 },
      { name: 'Flip state1', type: 'flip', p1: [0, -5], p2: [100, -5] },
    ],
    actions: [
      { name: 'Stretch1', type: 'stretch', param: 'Distance1', frame: [90, -10, 110, 60], ids: ['r'] },
      { name: 'Move1', type: 'move', param: 'Position1', ids: ['k'] },
    ],
  },
});
const xsOf = (e) => e.pts.map((p) => p[0]);

test('stretch action follows the linear parameter, snapped to its increment value set', () => {
  const def = door();
  let ents = DB.evaluate(def, { Distance1: 150 });
  assert.deepEqual(Math.max(...xsOf(ents.find((e) => e.id === 'r'))), 150);
  assert.equal(DB.clampValue(def.dyn.params[0], 153), 150);
  assert.equal(DB.clampValue(def.dyn.params[0], 20), 50);
  assert.equal(DB.clampValue(def.dyn.params[0], 999), 200);
  ents = DB.evaluate(def, { Distance1: 37 });
  assert.equal(Math.max(...xsOf(ents.find((e) => e.id === 'r'))), 50, 'clamped to the minimum');
  // left side stays put, the line outside the frame is untouched
  assert.equal(Math.min(...xsOf(ents.find((e) => e.id === 'r'))), 0);
  assert.equal(ents.find((e) => e.id === 'sw').x2, 100);
  // list value set
  const p = { name: 'D', type: 'linear', p1: [0, 0], p2: [10, 0], vset: { type: 'list', list: [5, 10, 20] } };
  assert.equal(DB.clampValue(p, 14), 10); assert.deepEqual(DB.choices(p), [5, 10, 20]);
});

test('visibility states hide their objects; lookup rows drive values and reverse lookup names the row', () => {
  const def = door();
  assert.ok(DB.evaluate(def, {}).some((e) => e.id === 'sw'), 'first state (Open) shows everything');
  assert.ok(!DB.evaluate(def, { Visibility1: 'Closed' }).some((e) => e.id === 'sw'));
  let V = DB.setValue(def, {}, 'Lookup1', 'Small');
  assert.equal(V.Distance1, 60); assert.equal(V.Visibility1, 'Closed'); assert.equal(V.Lookup1, 'Small');
  V = DB.setValue(def, V, 'Distance1', 150); // Distance 150 + Closed matches no row
  assert.equal(V.Lookup1, DB.CUSTOM);
  V = DB.setValue(def, V, 'Visibility1', 'Open');
  assert.equal(V.Lookup1, 'Large', 'reverse lookup');
  assert.deepEqual(DB.choices(def.dyn.params[2]), ['Small', 'Large', DB.CUSTOM]);
});

test('move, rotate and flip actions', () => {
  const def = door();
  def.dyn.actions.push({ name: 'Rotate1', type: 'rotate', param: 'Angle1', ids: ['sw'] }, { name: 'Flip1', type: 'flip', param: 'Flip state1', ids: ['r'] });
  const e1 = DB.evaluate(def, { Position1: [5, -5] });
  const k = e1.find((e) => e.id === 'k'); assert.ok(near(k.cx, 25) && near(k.cy, 20));
  const e2 = DB.evaluate(def, { Angle1: Math.PI / 2 });
  const sw = e2.find((e) => e.id === 'sw'); assert.ok(near(sw.x1, 20 - 25) && near(sw.y1, 25 + (0 - 20)), 'rotated about the parameter base');
  const e3 = DB.evaluate(def, { 'Flip state1': 1 });
  const r = e3.find((e) => e.id === 'r'); assert.ok(near(Math.min(...r.pts.map((q) => q[1])), -60), 'mirrored about y = -5');
});

test('grips sit at the parameter values in world space; dragging gives the value back', () => {
  const doc = { layers: [{ name: '0', color: 7 }], blocks: { DOOR: door() }, ents: [] };
  const ins = DB.applyValues(doc, { id: 'i1', type: 'insert', block: 'DOOR', x: 10, y: 20, sx: 1, sy: 1, rot: 0, layer: '0', color: 256 }, { Distance1: 150 });
  const gs = DB.insertGrips(ins, doc);
  const lin = gs.find((g) => g.param === 'Distance1');
  assert.deepEqual(lin.pt, [160, 20]); assert.equal(lin.shape, 'arrow');
  assert.equal(gs.find((g) => g.param === 'Visibility1').shape, 'dropdown');
  assert.equal(gs.find((g) => g.param === 'Angle1').shape, 'circle');
  assert.equal(gs.find((g) => g.param === 'Flip state1').shape, 'triangle');
  assert.equal(DB.valueFromPoint(doc.blocks.DOOR, ins, 'Distance1', [131, 77]), 120);
  const rot = { ...ins, rot: Math.PI / 2 };
  assert.ok(near(DB.insertGrips(rot, doc).find((g) => g.param === 'Distance1').pt[1], 20 + 150));
});

test('each insert owns an anonymous block of its geometry; copies split on edit; definition edits refresh all', () => {
  const doc = { layers: [{ name: '0', color: 7 }], blocks: { DOOR: door() }, ents: [] };
  const a = DB.applyValues(doc, { id: 'a', type: 'insert', block: 'DOOR', x: 0, y: 0, layer: '0', color: 256 }, {});
  assert.ok(a.block.startsWith('*U') && a.dynBlock === 'DOOR' && doc.blocks[a.block].dynOf === 'DOOR');
  const b = { ...a, id: 'b', x: 300 };
  doc.ents.push(a, b);
  const b2 = DB.applyValues(doc, b, { ...b.dyn, Distance1: 200 }, 'Distance1');
  assert.notEqual(b2.block, a.block, 'a shared copy is split off');
  doc.ents[1] = b2;
  const bb = G.bbox(b2, doc); assert.ok(near(bb[2] - bb[0], 200));
  assert.ok(near(G.bbox(a, doc)[2], 100));
  // grips.js adds the parameter grips
  // edit the definition in the block editor: drop the knob, keep the stretch; inserts follow
  assert.equal(BE.beditStart(doc, a.block), null, 'opening an anonymous copy opens its definition');
  assert.equal(doc._bedit.name, 'DOOR');
  assert.ok(doc._bedit.dyn.actions[0].ids.every((id) => doc.ents.some((e) => e.id === id)), 'action ids follow the editor copies');
  doc.ents = doc.ents.filter((e) => e.type !== 'circle');
  assert.equal(BE.beditClose(doc, true), null);
  assert.ok(doc.blocks.DOOR.dyn.actions.find((x) => x.type === 'stretch').ids.length === 1);
  assert.equal(doc.blocks.DOOR.dyn.actions.find((x) => x.type === 'move').ids.length, 0);
  const b3 = doc.ents.find((e) => e.id === 'b');
  assert.ok(!doc.blocks[b3.block].ents.some((e) => e.type === 'circle'));
  assert.ok(near(G.bbox(b3, doc)[2] - G.bbox(b3, doc)[0], 200), 'values kept after the definition changed');
  assert.equal(BE.insertCount(doc, 'DOOR'), 2);
  // properties palette custom rows
  const secs = PM.propSections([b3], doc);
  const custom = secs.find((s) => s.title === 'Custom');
  assert.ok(custom && custom.fields.some((f) => f.label === 'Distance1' && f.value === 200));
  const out = PM.applyProp([b3], 'Visibility1', 'Closed', doc);
  assert.equal(out[0].dyn.Visibility1, 'Closed');
  assert.ok(!doc.blocks[out[0].block].ents.some((e) => e.type === 'line'));
});

test('DXF writes a dynamic insert as an anonymous block of its current geometry', () => {
  const doc = { version: 1, layers: [{ name: '0', color: 7, visible: true }], current: '0', blocks: { DOOR: door() }, ents: [], dimStyle: { textH: 2.5, arrow: 2.5, ext: 1.25, gap: 0.625, dec: 2 } };
  doc.ents.push(DB.applyValues(doc, { id: 'a', type: 'insert', block: 'DOOR', x: 0, y: 0, sx: 1, sy: 1, rot: 0, layer: '0', color: 256 }, { Distance1: 180, Visibility1: 'Closed' }));
  const back = parseDXF(writeDXF(doc));
  const ins = back.ents.find((e) => e.type === 'insert');
  assert.ok(ins, 'insert read back');
  const world = G.expandInsert(ins, back);
  assert.ok(world.some((e) => e.type === 'polyline' && near(Math.max(...e.pts.map((p) => p[0])), 180)) || world.filter((e) => e.type === 'line').some((l) => near(Math.max(l.x1, l.x2), 180)));
  assert.ok(!world.some((e) => e.type === 'line' && near(e.y2, 100)), 'hidden state objects are not written');
});

test('UI: BEDIT, BPARAMETER Linear, BACTION Stretch, BSAVE; INSERT gets grips and the value edits', async () => {
  await boot();
  await type('BEDIT', 'WIN');
  assert.ok(D.L.doc._bedit);
  await type('RECTANG', '0,0', '100,50');
  await type('BPARAMETER', 'Linear', '0,0', '100,0');
  assert.equal(D.L.doc._bedit.dyn.params[0].name, 'Distance1');
  await type('BACTION', '50,0', 'Stretch', '', '90,-10', '110,60', '100,25', '');
  const act = D.L.doc._bedit.dyn.actions[0];
  assert.equal(act && act.type, 'stretch'); assert.equal(act.ids.length, 1);
  await type('BPARAMETER', 'Visibility', '50,-20');
  await type('BVSTATE', 'New', 'Narrow', 'Keep current');
  assert.equal(D.L.doc._bedit.vstate, 'Narrow');
  await type('BCLOSE', 'Yes');
  assert.ok(!D.L.doc._bedit && D.L.doc.blocks.WIN.dyn.params.length === 2);
  await type('INSERT', 'WIN', '10,10', '1', '', '0');
  const ins = D.L.doc.ents.find((e) => e.type === 'insert');
  assert.equal(ins.dynBlock, 'WIN'); assert.ok(ins.block.startsWith('*U'));
  D.L.sel.clear(); D.L.sel.add(ins.id); D.L.selChanged();
  assert.ok(D.L.props.fields().flatMap((s) => s.fields).some((f) => f.label === 'Distance1'));
  D.L.props.edit('Distance1', 160);
  await tick();
  const ins2 = D.L.doc.ents.find((e) => e.type === 'insert');
  const bb = G.bbox(ins2, D.L.doc);
  assert.ok(near(bb[2], 170), `stretched to 160 wide (got ${bb[2]})`);
  await type('U');
  const ins3 = D.L.doc.ents.find((e) => e.type === 'insert');
  assert.ok(near(G.bbox(ins3, D.L.doc)[2], 110), 'undo restores the old geometry');
});
