// Round 10 sheet sets, fields and data extraction: sheet list / properties / renumber, title block fields, field codes
// (date, file name, sheet data, live object area), UPDATEFIELD, block counts with attributes and dynamic properties,
// CSV and table output, COUNT and DATAEXTRACTION in the UI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as FL from '../web/fields.js';
import * as LY from '../web/layout.js';
import * as DB from '../web/dynblock.js';
import { boot, type, tick } from './r9-dom.mjs';
import * as D from './r9-dom.mjs';

const mkDoc = () => {
  const doc = { version: 1, layers: [{ name: '0', color: 7 }], current: '0', blocks: {}, ents: [] };
  LY.ensureLayouts(doc, { titleBlock: true });
  doc.layouts.push(LY.newLayout('Details', { titleBlock: true }));
  return doc;
};

test('sheet list, properties and renumbering', () => {
  const doc = mkDoc();
  let L = FL.sheetList(doc);
  assert.deepEqual(L.map((s) => [s.number, s.title]), [['1', 'Layout1'], ['2', 'Layout2'], ['3', 'Details']]);
  FL.setSheet(doc, 'Details', { title: 'Wall details', rev: 'B', desc: 'Sections' });
  FL.renumber(doc, { prefix: 'A-', start: 101, step: 1 });
  L = FL.sheetList(doc);
  assert.deepEqual(L.map((s) => s.number), ['A-101', 'A-102', 'A-103']);
  assert.equal(L[2].title, 'Wall details'); assert.equal(L[2].rev, 'B');
  FL.renumber(doc, { start: 5, step: 5, pad: 3, names: ['Layout2'] });
  assert.equal(FL.sheetList(doc)[1].number, '005');
  FL.moveSheet(doc, 'Details', 0);
  assert.equal(doc.layouts[0].name, 'Details');
});

test('title block cells are fields that follow the sheet set, layout and date', () => {
  const doc = mkDoc();
  const tb = (lay, f) => lay.ents.find((e) => e.tbf === f);
  assert.equal(tb(doc.layouts[0], 'sheet').fld, '%<SheetNumber>%');
  doc.sheetset = { name: 'Tower', project: 'Tower block' };
  FL.setSheet(doc, 'Layout2', { title: 'Ground floor plan' });
  FL.renumber(doc, { prefix: 'S', start: 1 });
  const now = new Date(2026, 11, 26);
  const n = FL.updateFields(doc, { now, fileName: 'tower.2dcad' });
  assert.ok(n >= 6);
  assert.equal(tb(doc.layouts[1], 'title').text, 'Ground floor plan');
  assert.equal(tb(doc.layouts[1], 'sheet').text, 'S2');
  assert.equal(tb(doc.layouts[2], 'project').text, 'Tower block');
  assert.equal(tb(doc.layouts[0], 'date').text, '2026-12-26');
  assert.equal(tb(doc.layouts[0], 'scale').text, LY.scaleLabel(doc.layouts[0].viewports[0].scale));
  // working copy: a layout swapped in is still updated as that layout
  LY.swapIn(doc, 'Layout2');
  FL.setSheet(doc, 'Layout2', { title: 'First floor' });
  FL.updateFields(doc, { now });
  assert.equal(doc.ents.find((e) => e.tbf === 'title').text, 'First floor');
});

test('field codes: date formats, file name, object area / length, unknown codes', () => {
  const doc = { layers: [], blocks: {}, ents: [{ id: 'c1', type: 'circle', cx: 0, cy: 0, r: 10 }, { id: 'l1', type: 'line', x1: 0, y1: 0, x2: 3, y2: 4 }] };
  const ctx = { doc, fileName: 'plan.2dcad', now: new Date(2026, 0, 5, 14, 7), find: (id) => doc.ents.find((e) => e.id === id) };
  assert.equal(FL.evalText('%<Date "dd/MM/yyyy">%', ctx), '05/01/2026');
  assert.equal(FL.evalText('%<Date "d MMMM yyyy HH:mm">%', ctx), '5 January 2026 14:07');
  assert.equal(FL.evalText('File %<Filename>% / %<Filename "noext">%', ctx), 'File plan.2dcad / plan');
  assert.equal(FL.evalText('A=%<Object(c1).Area>%', ctx), `A=${(Math.PI * 100).toFixed(2)}`);
  assert.equal(FL.evalText('%<Object(l1).Length "1">%', ctx), '5.0');
  assert.equal(FL.evalText('%<Object(zz).Area>% %<Nope>%', ctx), '#### ####');
  assert.equal(FL.fieldCode('Object', { id: 'c1', prop: 'Area' }), '%<Object(c1).Area>%');
  // live update after the object changes
  doc.ents.push(FL.withField({ id: 't', type: 'mtext', x: 0, y: 0, h: 2.5, text: '' }, 'Area: %<Object(c1).Area "0">%', ctx));
  assert.equal(doc.ents[2].text, 'Area: 314');
  doc.ents[0] = { ...doc.ents[0], r: 20 };
  assert.equal(FL.updateFields(doc, { objectOnly: true }), 1);
  assert.equal(doc.ents[2].text, 'Area: 1257');
});

test('data extraction counts blocks, groups by attribute values and dynamic properties', () => {
  const doc = { layers: [{ name: '0', color: 7 }], blocks: {
    CHAIR: { base: [0, 0], ents: [{ id: 'c', type: 'circle', cx: 0, cy: 0, r: 5 }] },
    DESK: { base: [0, 0], ents: [{ id: 'r', type: 'polyline', pts: [[0, 0], [10, 0], [10, 5]], closed: true }],
      dyn: { params: [{ name: 'Width', type: 'linear', p1: [0, 0], p2: [10, 0] }], actions: [{ name: 'S', type: 'stretch', param: 'Width', frame: [9, -1, 11, 6], ids: ['r'] }] } },
  }, ents: [] };
  const I = (block, x, extra = {}) => ({ id: `i${x}`, type: 'insert', block, x, y: 0, layer: '0', ...extra });
  doc.ents.push(I('CHAIR', 1, { attribs: [{ tag: 'COLOR', value: 'Red' }] }), I('CHAIR', 2, { attribs: [{ tag: 'COLOR', value: 'Red' }] }), I('CHAIR', 3, { attribs: [{ tag: 'COLOR', value: 'Blue' }] }));
  doc.ents.push(DB.applyValues(doc, I('DESK', 4), { Width: 12 }), DB.applyValues(doc, I('DESK', 5), { Width: 12 }), DB.applyValues(doc, I('DESK', 6), { Width: 16 }));
  const cnt = FL.countBlocks(doc, doc.ents);
  assert.deepEqual([...cnt.keys()], ['CHAIR', 'DESK']);
  assert.equal(cnt.get('DESK').length, 3, 'anonymous dynamic copies count under their definition');
  const data = FL.extract(doc, doc.ents);
  assert.deepEqual(data.cols, ['Count', 'Name', 'COLOR', 'Width']);
  assert.deepEqual(data.rows, [[1, 'CHAIR', 'Blue', ''], [2, 'CHAIR', 'Red', ''], [2, 'DESK', '', 12], [1, 'DESK', '', 16]]);
  const csv = FL.toCSV(data);
  assert.ok(csv.startsWith('Count,Name,COLOR,Width\r\n1,CHAIR,Blue,\r\n'));
  const t = FL.tableFrom(data, { x: 0, y: 0 });
  assert.equal(t.type, 'table'); assert.equal(t.cells.length, 2 + 4); assert.equal(t.cells[2][1].text, 'CHAIR');
  const only = FL.extract(doc, doc.ents, { blocks: ['DESK'], dyn: false });
  assert.deepEqual(only.rows, [[3, 'DESK']]);
});

test('UI: FIELD, UPDATEFIELD, typed placeholders, COUNT and -DATAEXTRACTION', async () => {
  await boot();
  await type('CIRCLE', '0,0', '10');
  const circ = D.L.doc.ents.find((e) => e.type === 'circle');
  await type('-FIELD', 'Object', '10,0', 'Area', '1', '50,50', '2.5');
  let f = D.L.doc.ents.find((e) => e.fld);
  assert.ok(f && f.fld.includes(`Object(${circ.id}).Area`), JSON.stringify(f));
  assert.equal(f.text, (Math.PI * 100).toFixed(1));
  D.L.sel.clear(); D.L.sel.add(circ.id); D.L.selChanged();
  D.L.props.edit('Radius', 20); await tick();
  await type('REGEN'); await tick();
  f = D.L.doc.ents.find((e) => e.fld);
  assert.equal(f.text, (Math.PI * 400).toFixed(1), 'object field follows the circle');
  await type('TEXT', '0,-30', '2.5', '0', 'Sheet %<SheetCount>%', '');
  const t = D.L.doc.ents.find((e) => e.type === 'text' && e.fld);
  assert.ok(t && /^Sheet \d+$/.test(t.text), JSON.stringify(t));
  await type('UPDATEFIELD', 'All');
  // blocks, COUNT, extraction
  await type('LINE', '200,0', '210,0', '');
  await type('-BLOCK', 'PIN', '200,0', '205,0', '');
  await type('INSERT', 'PIN', '100,0', '1', '', '0');
  await type('INSERT', 'PIN', '120,0', '1', '', '0');
  const pins = D.L.doc.ents.filter((e) => e.type === 'insert');
  assert.ok(pins.length >= 2);
  await type('COUNT', '105,0');
  assert.equal(D.L.sel.size, pins.length, 'all instances highlighted');
  const before = D.L.doc.ents.length;
  await type('-DATAEXTRACTION', 'Drawing', 'Table', '0,100');
  const tab = D.L.doc.ents.find((e) => e.type === 'table');
  assert.ok(tab && D.L.doc.ents.length === before + 1);
  assert.equal(tab.cells[2][0].text, String(pins.length)); assert.equal(tab.cells[2][1].text, 'PIN');
});
