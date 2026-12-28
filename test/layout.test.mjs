// Layouts, viewports and plotting: transforms, plot maths, multi-page PDF, DXF paper space, and a UI boot run.
// Run: node test/layout.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as LY from '../web/layout.js';
import * as G from '../web/geom.js';
import { toPDF, toSVG, buildPage } from '../web/export.js';
import { parseDXF, writeDXF } from '../web/dxf.js';

const near = (a, b, t = 1e-9, m = '') => assert.ok(Math.abs(a - b) <= t, `${m} ${a} vs ${b}`);
const latin = (u8) => Buffer.from(u8).toString('latin1');
const baseDoc = () => ({ version: 1, layers: [{ name: '0', color: 7, visible: true, locked: false }, { name: 'Notes', color: 3, visible: true, locked: false }], current: '0', blocks: {},
  ents: [{ id: 'm1', type: 'line', layer: '0', color: 1, x1: 0, y1: 0, x2: 1000, y2: 500 }, { id: 'm2', type: 'circle', layer: 'Notes', color: 256, cx: 500, cy: 250, r: 100 }] });

test('viewport model → paper transform and back', () => {
  const vp = { x: 10, y: 20, w: 100, h: 50, cx: 500, cy: 250, scale: 0.1 };
  assert.deepEqual(LY.modelToPaper(vp, [500, 250]), [60, 45]);
  const p = LY.modelToPaper(vp, [700, 100]);
  near(p[0], 80); near(p[1], 30);
  const m = LY.paperToModel(vp, p); near(m[0], 700, 1e-9); near(m[1], 100, 1e-9);
  const t = G.transform({ id: 'x', type: 'line', layer: '0', x1: 500, y1: 250, x2: 600, y2: 250 }, LY.vpMatrix(vp));
  near(t.x1, 60); near(t.y1, 45); near(t.x2, 70); near(t.y2, 45);
  const r = LY.vpModelRect(vp); near(r[0], 0); near(r[2], 1000); near(r[1], 0); near(r[3], 500);
  assert.equal(LY.scaleLabel(0.01), '1:100'); assert.equal(LY.scaleLabel(2), '2:1'); assert.equal(LY.scaleLabel(1 / 75), '1:75');
  near(LY.parseScale('1:50'), 0.02); near(LY.parseScale('2:1'), 2); near(LY.parseScale('1/200'), 0.005);
  const fresh = LY.ensureLayouts({}, { titleBlock: true });
  assert.deepEqual(fresh.layouts.map((l) => l.name), ['Layout1', 'Layout2']);
  assert.equal(fresh.layouts[0].viewports.length, 1);
  assert.ok(fresh.layouts[0].ents.some((e) => e.tbf === 'project') && fresh.layouts[0].ents.some((e) => e.tbf === 'sheet'), 'title block fields');
  const plain = LY.newLayout('X', { titleBlock: false, size: 'A4', landscape: false });
  assert.equal(plain.ents.length, 0);
  assert.deepEqual([plain.viewports[0].x, plain.viewports[0].y, plain.viewports[0].w, plain.viewports[0].h], [6, 6, 198, 285], 'viewport fills the printable area');
});

test('plot window placement and scaling', () => {
  const sheet = LY.paperDims({ size: 'A4', landscape: true });
  assert.deepEqual(sheet, [297, 210]);
  const printable = LY.printableRect({ size: 'A4', landscape: true });
  const a = LY.plotPlacement({ area: [0, 0, 1000, 500], sheet, printable, scale: 1 / 10, center: true });
  near(a.s, 0.1); near(a.ox, 6 + (285 - 100) / 2); near(a.oy, 6 + (198 - 50) / 2); assert.ok(a.fits);
  const q = a.toSheet([1000, 500]); near(q[0], a.ox + 100); near(q[1], a.oy + 50);
  const f = LY.plotPlacement({ area: [0, 0, 1000, 500], sheet, printable, scale: 'fit', center: true });
  near(f.s, Math.min(285 / 1000, 198 / 500));
  const off = LY.plotPlacement({ area: [100, 100, 200, 200], sheet, printable, scale: 1, center: false, offset: [5, 7] });
  near(off.ox, 11); near(off.oy, 13); assert.ok(off.fits);
  assert.ok(!LY.plotPlacement({ area: [0, 0, 1000, 1000], sheet, printable, scale: 1 }).fits, 'too big at 1:1');
  // a window plot at 1:10 clips to the window and lands where the maths says
  const doc = baseDoc();
  const pg = buildPage(doc, { area: 'window', window: [400, 150, 600, 350], scale: 0.1, center: true, paper: 'A4', landscape: true, margin: 6 });
  assert.equal(pg.W, 297); near(pg.s, 0.1);
  const clip = pg.groups[0].clip; near(clip[2] - clip[0], 20); near(clip[3] - clip[1], 20); near(clip[0], 6 + (285 - 20) / 2);
  const circ = pg.groups[0].prims.find((p) => p.t === 'circle'); near(circ.r, 10); near(circ.c[0], clip[0] + 10); near(circ.c[1], clip[1] + 10);
  // a layout plots at 1:1 on its own sheet; viewport content is scaled by the viewport and clipped to it
  LY.ensureLayouts(doc, { titleBlock: false, extents: [0, 0, 1000, 500] });
  const vp = doc.layouts[0].viewports[0];
  const lp = buildPage(doc, { layout: 'Layout1' });
  assert.deepEqual([lp.W, lp.H], [420, 297]); near(lp.s, 1);
  const g0 = lp.groups[0]; assert.deepEqual(g0.clip, [vp.x, vp.y, vp.x + vp.w, vp.y + vp.h]);
  const ln = g0.prims.find((p) => p.t === 'line'); const w = LY.modelToPaper(vp, [1000, 500]); near(ln.b[0], w[0], 1e-9); near(ln.b[1], w[1], 1e-9);
  const pdf = latin(toPDF(doc, { layout: 'Layout1' }));
  assert.ok(/ re W n/.test(pdf), 'viewport clipped with a clipping path');
  assert.ok(pdf.includes('/MediaBox [0 0 1191 842]'), 'A3 landscape sheet');
  vp.frozenLayers = ['Notes'];
  assert.ok(!buildPage(doc, { layout: 'Layout1' }).groups[0].prims.some((p) => p.t === 'circle'), 'layer frozen in the viewport is not plotted');
  const gray = buildPage(doc, { layout: 'Layout1', style: 'gray' }).groups[0].prims.find((p) => p.t === 'line');
  assert.match(gray.col, /^#([0-9a-f]{2})\1\1$/, 'grayscale colour');
  assert.ok(toSVG(doc, { layout: 'Layout1' }).includes('clip-path="url(#vpc0)"'), 'SVG sheet clips viewports');
  assert.ok(latin(toPDF(baseDoc(), { paper: 'A4', landscape: true })).includes('/MediaBox [0 0 842 595]'), 'old call still works');
});

test('multi-page PDF (plot all layouts)', () => {
  const doc = baseDoc();
  LY.ensureLayouts(doc, { extents: [0, 0, 1000, 500] });
  doc.layouts.push(LY.newLayout('Layout3', { size: 'A4', landscape: false }));
  const pdf = latin(toPDF(doc, { pages: doc.layouts.map((l) => ({ layout: l.name })), title: 'set' }));
  assert.ok(pdf.includes('/Count 3'), 'three pages');
  assert.equal((pdf.match(/\/Type \/Page /g) || []).length, 3);
  assert.ok(pdf.includes('/MediaBox [0 0 595 842]'), 'A4 portrait page');
  const sx = +pdf.match(/startxref\n(\d+)/)[1];
  assert.equal(pdf.slice(sx, sx + 4), 'xref');
  const offs = pdf.slice(sx).split('\n').slice(3, 3 + 12).map((l) => +l.slice(0, 10));
  offs.forEach((o, i) => assert.ok(pdf.slice(o).startsWith(`${i + 1} 0 obj`), `xref entry ${i + 1}`));
});

test('DXF: Layout1 paper space and viewports round trip (R12), R2000 layouts read', () => {
  const doc = baseDoc();
  LY.ensureLayouts(doc, { extents: [0, 0, 1000, 500] });
  const L1 = doc.layouts[0];
  L1.viewports[0].frozenLayers = ['Notes']; L1.viewports[0].locked = true;
  L1.viewports.push(LY.makeViewport(L1, [20, 200, 120, 280], [400, 200, 600, 300]));
  L1.ents.push({ id: 'pd', type: 'dim', kind: 'linear', layer: '0', color: 256, p1: [20, 100], p2: [80, 100], p3: [50, 110] });
  L1.paper = { ...L1.paper, size: 'A2' };
  const txt = writeDXF(doc);
  assert.ok(/\n 67\r?\n1\r?\n/.test(txt), 'paper-space flag written');
  assert.equal((txt.match(/\nVIEWPORT\r?\n/g) || []).length, 3, 'sheet viewport + two');
  const back = parseDXF(txt);
  assert.equal(back.ents.length, 2, 'model untouched');
  assert.equal(back.layouts.length, 1, 'R12 keeps one paper space');
  const B = back.layouts[0];
  assert.equal(B.name, 'Layout1'); assert.equal(B.paper.size, 'A2'); assert.equal(B.paper.landscape, true);
  assert.equal(B.ents.length, L1.ents.length);
  assert.deepEqual(B.ents.map((e) => e.type).sort(), L1.ents.map((e) => e.type).sort());
  assert.equal(B.viewports.length, 2);
  for (const [a, b] of B.viewports.map((v, i) => [v, L1.viewports[i]])) {
    for (const k of ['x', 'y', 'w', 'h', 'cx', 'cy']) near(a[k], b[k], 1e-6, k);
    near(a.scale, b.scale, 1e-9, 'scale');
  }
  assert.equal(B.viewports[0].locked, true); assert.deepEqual(B.viewports[0].frozenLayers, ['Notes']);
  // a hand-made R2000-style file: two LAYOUT objects, the active one's entities in ENTITIES (67=1), the other's in *Paper_Space0
  const P = (...a) => a.join('\n');
  const r2k = P('0', 'SECTION', '2', 'TABLES', '0', 'TABLE', '2', 'BLOCK_RECORD',
    '0', 'BLOCK_RECORD', '5', '1F', '2', '*Model_Space', '0', 'BLOCK_RECORD', '5', '20', '2', '*Paper_Space', '0', 'BLOCK_RECORD', '5', '21', '2', '*Paper_Space0',
    '0', 'ENDTAB', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'BLOCKS', '0', 'BLOCK', '8', '0', '2', '*Paper_Space', '70', '0', '10', '0', '20', '0', '0', 'ENDBLK',
    '0', 'BLOCK', '8', '0', '2', '*Paper_Space0', '70', '0', '10', '0', '20', '0',
    '0', 'VIEWPORT', '8', '0', '67', '1', '10', '210', '20', '148.5', '40', '420', '41', '297', '68', '1', '69', '1', '12', '210', '22', '148.5', '45', '297',
    '0', 'VIEWPORT', '8', '0', '67', '1', '10', '100', '20', '100', '40', '100', '41', '80', '68', '2', '69', '2', '12', '500', '22', '250', '45', '800', '90', '16384',
    '0', 'LINE', '8', '0', '67', '1', '10', '0', '20', '0', '11', '50', '21', '0', '0', 'ENDBLK', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES', '0', 'LINE', '8', '0', '10', '0', '20', '0', '11', '1000', '21', '500',
    '0', 'VIEWPORT', '8', '0', '67', '1', '10', '148.5', '20', '105', '40', '297', '41', '210', '68', '1', '69', '1',
    '0', 'VIEWPORT', '8', '0', '67', '1', '10', '200', '20', '150', '40', '200', '41', '100', '68', '2', '69', '2', '12', '0', '22', '0', '45', '1000',
    '0', 'CIRCLE', '8', '0', '67', '1', '10', '20', '20', '20', '40', '5', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'OBJECTS',
    '0', 'LAYOUT', '5', '30', '330', 'A', '100', 'AcDbPlotSettings', '1', '', '4', 'ISO_A4', '40', '5', '41', '5', '42', '5', '43', '5', '44', '297', '45', '210', '73', '0',
    '100', 'AcDbLayout', '1', 'Sheet A', '70', '1', '71', '1', '10', '0', '20', '0', '330', '20',
    '0', 'LAYOUT', '5', '31', '330', 'A', '100', 'AcDbPlotSettings', '1', '', '44', '420', '45', '297', '73', '0', '100', 'AcDbLayout', '1', 'Sheet B', '70', '1', '71', '2', '10', '0', '20', '0', '330', '21',
    '0', 'LAYOUT', '5', '32', '330', 'A', '100', 'AcDbPlotSettings', '1', '', '100', 'AcDbLayout', '1', 'Model', '71', '0', '330', '1F',
    '0', 'ENDSEC', '0', 'EOF', '');
  const d2 = parseDXF(r2k);
  assert.equal(d2.ents.length, 1, 'model line only');
  assert.deepEqual(d2.layouts.map((l) => l.name), ['Sheet A', 'Sheet B']);
  const [A, Bs] = d2.layouts;
  assert.equal(A.paper.size, 'A4'); assert.equal(A.paper.landscape, true); assert.equal(A.ents[0].type, 'circle');
  assert.equal(A.viewports.length, 1); near(A.viewports[0].scale, 0.1); near(A.viewports[0].x, 100); near(A.viewports[0].y, 100);
  assert.equal(Bs.paper.size, 'A3'); assert.equal(Bs.ents.length, 1); assert.equal(Bs.viewports.length, 1);
  near(Bs.viewports[0].scale, 0.1); near(Bs.viewports[0].cx, 500); assert.equal(Bs.viewports[0].locked, true);
});

// ---------------------------------------------------------------- UI boot: Layout1, MVIEW, MS/PS, plot
function fakeEl(tag = 'div') {
  const kids = [];
  const listeners = {};
  return {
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
}
test('boot: switch to Layout1, MVIEW, work through the viewport, plot to PDF', async () => {
  const els = {};
  globalThis.document = {
    querySelector: (s) => (els[s] = els[s] || fakeEl(s === '#cv' || s === '#ov' ? 'canvas' : s === '#cmd' ? 'input' : 'div')),
    querySelectorAll: () => [], createElement: (t) => fakeEl(t), createTextNode: (t) => ({ t }), addEventListener() {}, removeEventListener() {}, body: fakeEl('body'), title: '',
  };
  globalThis.window = { addEventListener() {}, devicePixelRatio: 1, innerWidth: 1200, innerHeight: 800 };
  globalThis.requestAnimationFrame = (f) => setTimeout(f, 0);
  globalThis.ResizeObserver = class { observe() {} };
  globalThis.fetch = () => Promise.reject(new Error('offline'));
  const realSI = globalThis.setInterval; globalThis.setInterval = (f, t) => { const id = realSI(f, t); id.unref?.(); return id; };
  const errors = [];
  const origErr = console.error; console.error = (...a) => { errors.push(a.map(String).join(' ')); };
  try {
    await import('../web/app.js');
    const L = window.twodcad;
    const tick = () => new Promise((r) => setTimeout(r, 5));
    const type = async (...xs) => { for (const x of xs) { L.submitInput(x); await tick(); } };
    await type('L', '0,0', '1000,0', '1000,500', '');
    assert.equal(L.doc.ents.length, 2);
    assert.deepEqual(L.doc.layouts.map((l) => l.name), ['Layout1', 'Layout2']);
    L.setSpace('Layout1'); await tick();
    assert.equal(L.layout.name, 'Layout1');
    const tbCount = L.doc.ents.length;
    assert.ok(tbCount > 5 && L.doc.ents.every((e) => e.tb), 'paper space holds the title block');
    await type('MV', '30,60', '150,140');
    assert.equal(L.layout.viewports.length, 2, 'MVIEW made a viewport');
    await type('MVIEW', '2', 'Vertical', 'Fit');
    assert.equal(L.layout.viewports.length, 4, 'MVIEW 2');
    await type('LINE', '10,10', '60,10', '');
    assert.equal(L.doc.ents.length, tbCount + 1, 'drawing on paper');
    await type('MS');
    assert.ok(L.mspace, 'in model space through a viewport');
    assert.equal(L.doc.ents.length, 2, 'model entities while in MSPACE');
    await type('C', '500,250', '50');
    assert.equal(L.doc.ents.length, 3);
    await type('PS');
    assert.ok(!L.mspace);
    assert.equal(L.canonical().ents.length, 3, 'model kept');
    assert.equal(L.canonical().layouts[0].ents.length, tbCount + 1, 'paper kept');
    await type('VPLAYER', 'Freeze', '0', 'All', '');
    assert.ok(L.layout.viewports.every((v) => v.frozenLayers.includes('0')));
    await type('VPLAYER', 'Reset', 'All', '');
    await type('-PLOT', 'Layout', '1:1', 'PDF');
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(L.lastPlot && L.lastPlot.format === 'pdf', 'plotted');
    const pdf = latin(L.lastPlot.bytes);
    assert.ok(pdf.startsWith('%PDF-1.4') && / re W n/.test(pdf), 'PDF with clipped viewports');
    await type('PUBLISH', 'No');
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(L.lastPlot.pages, 2); assert.ok(latin(L.lastPlot.bytes).includes('/Count 2'));
    L.runCommand('PLOT'); await tick(); assert.equal(L.running, 'PLOT'); L.closeDialog(); await tick(); assert.equal(L.running, null, 'closing the dialog cancels the plot');
    await type('LAYOUT', 'New', 'Details');
    assert.ok(L.doc.layouts.some((l) => l.name === 'Details'));
    await type('LAYOUT', 'Rename', 'Details', 'Sheet 3');
    assert.ok(L.doc.layouts.some((l) => l.name === 'Sheet 3'));
    await type('LAYOUT', 'Set', 'Sheet 3');
    assert.equal(L.layout.name, 'Sheet 3');
    await type('LAYOUT', 'Delete', 'Sheet 3');
    assert.equal(L.layout, null, 'back to model after deleting the current layout');
    assert.equal(L.doc.layouts.length, 2);
    await type('U');
    assert.equal(L.doc.layouts.length, 3, 'undo brings the layout back');
    L.setSpace('Layout1'); await tick();
    await type('U'); await type('REDO');
    L.setSpace('model'); await tick();
    assert.equal(L.doc.ents.length, 3);
    await type('-PLOT', 'Extents', 'Fit', 'SVG');
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(String(L.lastPlot.bytes).includes('<svg'), 'model plotted to SVG');
    assert.deepEqual(errors.filter((e) => !/offline/.test(e)), [], 'no errors');
  } finally { console.error = origErr; }
});
