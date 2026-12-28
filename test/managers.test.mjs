// Boot tests for the palettes and managers (properties, quick select, layers, block editor, attributes, references).
// Run: node test/managers.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';

function fakeEl(tag = 'div') {
  const kids = [];
  const listeners = {};
  const target = {
    tagName: tag.toUpperCase(), style: {}, dataset: {}, hidden: false, value: '', textContent: '', innerHTML: '', childNodes: kids,
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    appendChild(c) { kids.push(c); return c; }, append(...c) { kids.push(...c); }, removeChild(c) { kids.splice(kids.indexOf(c), 1); },
    get firstChild() { return kids[0]; }, remove() {}, replaceWith() {}, focus() {}, select() {}, setAttribute(k, v) { this[k] = v; },
    click() { const ev = { target: this, preventDefault() {}, stopPropagation() {} }; this.dispatch('click', ev); if (typeof this.onclick === 'function') this.onclick(ev); },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); }, dispatch(t, e) { (listeners[t] || []).forEach((f) => f(e)); },
    querySelector: () => fakeEl(), querySelectorAll: () => [], closest: () => null, contains: () => false,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 }),
    setPointerCapture() {}, scrollTop: 0, scrollHeight: 0, offsetHeight: 10,
    getContext: () => new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ width: 10 })), set: (o, k, v) => { o[k] = v; return true; } }),
  };
  return target;
}
const els = {};
globalThis.document = {
  querySelector: (s) => (els[s] = els[s] || fakeEl(s === '#cv' || s === '#ov' ? 'canvas' : s === '#cmd' ? 'input' : 'div')),
  querySelectorAll: () => [], createElement: (t) => fakeEl(t), createTextNode: (t) => ({ t }), addEventListener() {}, body: fakeEl('body'), title: '',
};
globalThis.window = { addEventListener() {}, devicePixelRatio: 1, innerWidth: 1200, innerHeight: 800 };
globalThis.requestAnimationFrame = (f) => setTimeout(f, 0);
globalThis.ResizeObserver = class { observe() {} };
globalThis.fetch = () => Promise.reject(new Error('offline'));
globalThis.performance = globalThis.performance || { now: Date.now };
const realSetInterval = globalThis.setInterval; globalThis.setInterval = (f, t) => { const id = realSetInterval(f, t); id.unref?.(); return id; };


const tick = () => new Promise((r) => setTimeout(r, 5));
let L;
const type = async (...xs) => { for (const x of xs) { L.submitInput(x); await tick(); } };
const clear = async () => { L.sel.clear(); L.selChanged(); await type('E', 'all', ''); };

test('properties palette: editing a line\'s length moves its end point, with undo', async () => {
  await import('../web/app.js');
  L = window.twodcad;
  await clear();
  await type('L', '0,0', '30,40', '');
  const id = L.doc.ents[0].id;
  L.sel.add(id); L.selChanged();
  const secs = L.props.fields();
  assert.deepEqual(secs.map((s) => s.title), ['General', 'Geometry']);
  const len = secs[1].fields.find((f) => f.label === 'Length');
  assert.ok(Math.abs(len.value - 50) < 1e-9);
  assert.equal(L.props.edit('Length', '100'), 1);
  const e = L.doc.ents.find((x) => x.id === id);
  assert.ok(Math.abs(e.x2 - 60) < 1e-9 && Math.abs(e.y2 - 80) < 1e-9, 'end point moved along the line');
  L.props.edit('Transparency', '40'); assert.equal(L.doc.ents[0].transp, 40);
  await type('U'); assert.equal(L.doc.ents[0].transp, undefined);
  await type('U'); assert.ok(Math.abs(L.doc.ents[0].x2 - 30) < 1e-9, 'undo restores the old length');
  // multiple selection: *VARIES* and the type groups
  await type('L', '0,0', '10,0', ''); await type('C', '5,5', '2');
  for (const x of L.doc.ents) L.sel.add(x.id);
  L.selChanged();
  const g = L.props.fields();
  assert.deepEqual(g.map((s) => s.title), ['General']);
  assert.equal(g[0].fields.find((f) => f.key === 'color').value, 256);
  L.sel.clear(); for (const x of L.doc.ents.filter((x) => x.type === 'line')) L.sel.add(x.id); L.selChanged();
  assert.equal(L.props.fields()[1].fields.find((f) => f.label === 'Length').value, '*VARIES*');
});

test('QSELECT by layer selects exactly the objects on that layer', async () => {
  await clear();
  await type('-LA', 'N', 'Walls', '');
  await type('L', '0,0', '10,0', '');
  await type('-LA', 'S', 'Walls', '');
  await type('L', '0,5', '10,5', ''); await type('C', '0,0', '3');
  await type('-LA', 'S', '0', '');
  const ids = L.qselect({ scope: 'drawing', type: 'all', prop: 'Layer', op: '=', value: 'Walls' });
  assert.equal(ids.length, 2);
  assert.ok(ids.every((id) => L.doc.ents.find((e) => e.id === id).layer === 'Walls'));
  assert.equal(L.sel.size, 2);
  const lines = L.qselect({ scope: 'selection', type: 'line', prop: 'Layer', op: '=', value: 'Walls' });
  assert.equal(lines.length, 1);
  const notWalls = L.qselect({ scope: 'drawing', type: 'all', prop: 'Layer', op: '<>', value: 'Walls' });
  assert.equal(notWalls.length, 1);
  L.runCommand('QSELECT'); await tick(); L.closeDialog(); // dialog builds
});

test('freezing a layer hides it and keeps its objects out of selections', async () => {
  await clear();
  await type('-LA', 'N', 'Doors', 'S', 'Doors', '');
  await type('L', '0,0', '10,0', '');
  await type('-LA', 'S', '0', '');
  await type('L', '0,20', '10,20', '');
  const door = L.doc.ents.find((e) => e.layer === 'Doors');
  L.layers.open();
  assert.equal(L.layers.set(['Doors'], { frozen: true }), 1);
  assert.equal(L.doc.layers.find((l) => l.name === 'Doors').frozen, true);
  assert.equal(L.isSelectable(door), false);
  await type('SELECTALL');
  assert.ok(!L.sel.has(door.id)); assert.equal(L.sel.size, 1);
  L.sel.clear(); L.selChanged();
  await type('M', '5,0', '', '0,0', '@0,1'); // picking at a point on the frozen line finds nothing
  assert.equal(L.doc.ents.find((e) => e.id === door.id).y1, 0);
  const svg = (await import('../web/export.js')).toSVG(L.canonical(), {});
  assert.equal((svg.match(/<line|<path/g) || []).length >= 1, true);
  await type('LAYTHW');
  assert.ok(!L.doc.layers.find((l) => l.name === 'Doors').frozen);
  assert.equal(L.isSelectable(door), true);
  // freeze by picking, isolate and restore
  await type('LAYFRZ', '5,0', '');
  assert.equal(L.doc.layers.find((l) => l.name === 'Doors').frozen, true);
  await type('LAYTHW', 'LAYISO', '5,20', ''); // Enter isolates at once (the setting is under Settings, as in AutoCAD)
  assert.equal(L.doc.layers.find((l) => l.name === 'Doors').visible, false);
  await type('LAYUNISO');
  assert.equal(L.doc.layers.find((l) => l.name === 'Doors').visible, true);
  await type('LAYMRG', '5,0', '', '5,20', 'Y');
  assert.ok(!L.doc.layers.find((l) => l.name === 'Doors'), 'merged layer removed');
  assert.ok(L.doc.ents.every((e) => e.layer === '0'));
});

test('BEDIT: a change saved in the block editor shows in every insert', async () => {
  await clear();
  await type('L', '0,0', '10,0', '');
  await type('-B', 'Tag', '0,0', 'all', ''); await type('I', 'Tag', '0,0', '1', '', '0'); // -BLOCK erases its objects (as in AutoCAD)
  await type('I', 'Tag', '50,0', '1', '', '0');
  assert.equal(L.doc.ents.filter((e) => e.type === 'insert').length, 2);
  await type('BEDIT', 'Tag');
  assert.ok(L.doc._bedit, 'editor open');
  assert.equal(L.doc.ents.length, 1);
  await type('C', '0,0', '2');
  await type('BCLOSE', 'Y');
  assert.ok(!L.doc._bedit, 'editor closed');
  assert.equal(L.doc.blocks.Tag.ents.length, 2);
  const G = await import('../web/geom.js');
  for (const ins of L.doc.ents.filter((e) => e.type === 'insert')) {
    const kids = G.expandInsert(ins, L.doc);
    assert.equal(kids.length, 2); assert.ok(kids.some((k) => k.type === 'circle' && Math.abs(k.cx - ins.x) < 1e-9));
  }
  // discarding changes leaves the block alone
  await type('BE', 'Tag', 'E', 'all', '', 'BCLOSE', 'N');
  assert.equal(L.doc.blocks.Tag.ents.length, 2);
  assert.equal(L.doc.ents.filter((e) => e.type === 'insert').length, 2);
});

test('ATTDEF in a block, then INSERT asks for the value', async () => {
  await clear();
  await type('REC', '0,0', '20,10');
  await type('-B', 'Room', '0,0', 'all', ''); await type('I', 'Room', '0,0', '1', '', '0');
  await type('BEDIT', 'Room');
  await type('-ATTDEF', '', 'NUM', 'Room number', '101', '2,4', '2.5', '0');
  assert.equal(L.doc.ents.filter((e) => e.type === 'attdef').length, 1);
  await type('BSAVE', 'BCLOSE', 'Y');
  const ad = L.doc.blocks.Room.ents.find((e) => e.type === 'attdef');
  assert.equal(ad.tag, 'NUM'); assert.equal(ad.def, '101');
  // the insert made by BLOCK got the attribute with its default when the block was saved
  assert.equal(L.doc.ents[0].attribs[0].value, '101');
  await type('I', 'Room', '100,0', '1', '', '0', 'B-204');
  const ins = L.doc.ents.at(-1);
  assert.equal(ins.attribs.length, 1); assert.equal(ins.attribs[0].tag, 'NUM'); assert.equal(ins.attribs[0].value, 'B-204');
  assert.ok(Math.abs(ins.attribs[0].x - 102) < 1e-9 && Math.abs(ins.attribs[0].y - 4) < 1e-9);
  const G = await import('../web/geom.js');
  const txt = G.expandInsert(ins, L.doc).filter((k) => k.type === 'text');
  assert.equal(txt.length, 1); assert.equal(txt[0].text, 'B-204');
  await type('M', 'L', '', '0,0', '@10,0');
  assert.ok(Math.abs(L.doc.ents.at(-1).attribs[0].x - 112) < 1e-9, 'attributes move with the insert');
  await type('ATTEDIT', '112,4', 'C-1');
  assert.equal(L.doc.ents.at(-1).attribs[0].value, 'C-1');
  L.sel.add(L.doc.ents.at(-1).id); L.selChanged();
  const att = L.props.fields().find((s) => s.title === 'Attributes');
  assert.equal(att.fields[0].value, 'C-1');
  L.props.edit('NUM', 'D-9'); assert.equal(L.doc.ents.at(-1).attribs[0].value, 'D-9');
});

test('XATTACH a drawing, then Bind turns it into a block', async () => {
  await clear();
  const part = { version: 1, layers: [{ name: '0', color: 7, visible: true, locked: false }, { name: 'Steel', color: 3, visible: true, locked: false }], current: '0', blocks: {},
    ents: [{ id: 'p1', type: 'line', layer: 'Steel', color: 256, x1: 0, y1: 0, x2: 5, y2: 0 }, { id: 'p2', type: 'circle', layer: '0', color: 256, cx: 0, cy: 0, r: 1 }] };
  L.mg.setNextFile({ name: 'frame.2dcad', text: async () => JSON.stringify(part) });
  await type('XATTACH'); await tick();
  await type('', '10,10', '1', '0');
  const blk = L.doc.blocks.frame;
  assert.ok(blk && blk.xref, 'reference block made');
  assert.equal(blk.ents.length, 2);
  assert.ok(L.doc.layers.find((l) => l.name === 'frame|Steel' && l.xref === 'frame'), 'dependent layer added');
  const ins = L.doc.ents.find((e) => e.type === 'insert' && e.block === 'frame');
  assert.ok(ins && ins.x === 10);
  await type('BEDIT', 'frame');
  assert.ok(!L.doc._bedit, 'references are not edited in the block editor');
  L.sel.clear(); L.selChanged();
  await type('X', 'all', '');
  assert.ok(L.doc.ents.some((e) => e.type === 'insert' && e.block === 'frame'), 'references are not exploded');
  L.runCommand('XREF'); await tick();
  L.mg.renderXrefPal();
  assert.equal((await import('../web/blockedit.js')).xrefBind(L.doc, 'frame'), null);
  L.mg.refresh();
  assert.ok(!L.doc.blocks.frame.xref, 'bound: an ordinary block now');
  assert.ok(L.doc.layers.find((l) => l.name === 'frame$0$Steel' && !l.xref));
  assert.ok(L.doc.blocks.frame.ents.some((e) => e.layer === 'frame$0$Steel'));
  L.sel.clear(); L.selChanged();
  await type('X', 'all', '');
  assert.ok(!L.doc.ents.some((e) => e.type === 'insert'), 'a bound block explodes');
});

test('WBLOCK writes selected objects to a new drawing; Blocks palette drop inserts', async () => {
  await clear();
  await type('L', '10,10', '20,10', '');
  await type('WBLOCK', 'O', '10,10', 'all', '', 'piece', '2dcad');
  await tick();
  const wd = L.mg.lastWblock;
  assert.ok(wd && wd.ents.length === 1 && wd.ents[0].x1 === 0 && wd.ents[0].x2 === 10);
  await type('-B', 'Bar', '0,0', 'all', '');
  L.runCommand('BLOCKSPALETTE'); await tick();
  const n = L.mg.dropBlock('Bar', [5, 5]);
  assert.ok(n && n.block === 'Bar' && n.x === 5);
});
