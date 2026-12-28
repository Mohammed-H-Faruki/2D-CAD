// Round 8 through the command line: associative hatch, groups, tables, isometric drafting, constraints and the
// new draw / modify commands. Boots web/app.js against a tiny fake DOM (as ui-boot.test.mjs does).
import { test } from 'node:test';
import assert from 'node:assert/strict';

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
const els = {};
globalThis.document = {
  querySelector: (s) => (els[s] = els[s] || fakeEl(s === '#cv' || s === '#ov' ? 'canvas' : s === '#cmd' ? 'input' : 'div')),
  querySelectorAll: () => [], createElement: (t) => fakeEl(t), createTextNode: (t) => ({ t }), addEventListener: (t, f) => { (docL[t] = docL[t] || []).push(f); }, body: fakeEl('body'), title: '',
};
const docL = {};
globalThis.window = { addEventListener() {}, devicePixelRatio: 1, innerWidth: 1200, innerHeight: 800 };
globalThis.requestAnimationFrame = (f) => setTimeout(f, 0);
globalThis.ResizeObserver = class { observe() {} };
globalThis.fetch = () => Promise.reject(new Error('offline'));
const realSetInterval = globalThis.setInterval; globalThis.setInterval = (f, t) => { const id = realSetInterval(f, t); id.unref?.(); return id; };

const tick = () => new Promise((r) => setTimeout(r, 5));
let L;
const type = async (...xs) => { for (const x of xs) { L.submitInput(x); await tick(); } };
const near = (a, b, t = 1e-6) => Math.abs(a - b) <= t;
const key = async (k, mods = {}) => { for (const f of docL.keydown || []) f({ key: k, target: {}, preventDefault() {}, ...mods }); await tick(); };

test('boot', async () => { await import('../web/app.js'); L = window.twodcad; assert.ok(L); });

test('associative hatch follows its boundary after MOVE, and lets go when moved alone', async () => {
  await type('E', 'all', '');
  await type('REC', '0,0', '100,60');
  await type('H', 'P', 'SOLID', '50,30', '');
  const h0 = L.doc.ents.find((e) => e.type === 'hatch');
  assert.equal(h0.assoc, true, 'picked-point hatch is associative');
  assert.equal(h0.bnd.length, 1);
  const rec = L.doc.ents.find((e) => e.type === 'polyline');
  await type('M', '0,30', '', '0,0', '@20,10'); // move the rectangle only (picked on its left edge)
  await tick();
  const h1 = L.doc.ents.find((e) => e.type === 'hatch');
  const xs = h1.loops[0].map((p) => p[0]), ys = h1.loops[0].map((p) => p[1]);
  assert.ok(near(Math.min(...xs), 20) && near(Math.max(...xs), 120) && near(Math.min(...ys), 10) && near(Math.max(...ys), 70), 'hatch rebuilt on the moved rectangle');
  assert.equal(h1.assoc, true);
  // STRETCH the right side: the hatch grows with it
  await type('S', 'C', '110,0', '130,80', '', '0,0', '@30,0');
  await tick();
  const h2 = L.doc.ents.find((e) => e.type === 'hatch');
  assert.ok(near(Math.max(...h2.loops[0].map((p) => p[0])), 150), 'stretched boundary rebuilds the hatch');
  // hatch moved on its own (click inside picks it): association drops
  await type('M', '60,40', '', '0,0', '@5,0');
  await tick();
  const h3 = L.doc.ents.find((e) => e.type === 'hatch');
  assert.notEqual(h3.assoc, true, 'a hatch moved alone is no longer associative');
  void rec;
  // associativity off
  await type('E', 'all', '', 'REC', '0,0', '10,10', 'H', 'AS', 'N', '5,5', '');
  assert.notEqual(L.doc.ents.find((e) => e.type === 'hatch').assoc, true);
  await type('H', 'AS', 'Y', '', 'E', 'all', '');
});

test('gap tolerance closes small gaps; gradient fills', async () => {
  await type('L', '0,0', '100,0', '100,50', '0,50', '0,0.5', '');
  await type('H', 'P', 'SOLID', '50,25', '');
  assert.ok(!L.doc.ents.some((e) => e.type === 'hatch'), 'open boundary: nothing');
  await type('HPGAPTOL', '1');
  await type('H', '50,25', '');
  assert.ok(L.doc.ents.some((e) => e.type === 'hatch'), 'gap within tolerance closes');
  await type('HPGAPTOL', '0', 'E', 'all', '');
  await type('REC', '0,0', '40,20', 'GD', 'G', 'SPHERICAL', '1', '3', '0', '20,10', '');
  const g = L.doc.ents.find((e) => e.type === 'hatch');
  assert.equal(g.pattern, 'GRADIENT'); assert.equal(g.grad.name, 'SPHERICAL'); assert.equal(g.grad.c2, 3);
  await type('E', 'all', '');
});

test('groups: one pick selects the whole group; Ctrl+Shift+A turns it off; UNGROUP / GROUPEDIT', async () => {
  await type('L', '0,0', '10,0', '', 'L', '0,5', '10,5', '', 'C', '50,50', '3');
  await type('G', 'N', 'pair', 'D', 'two lines', '5,0', '5,5', '');
  assert.equal(L.doc.groups.length, 1); assert.equal(L.doc.groups[0].name, 'pair'); assert.equal(L.doc.groups[0].ids.length, 2);
  await type('M', '5,0', '', '0,0', '@0,100');
  assert.equal(L.doc.ents[0].y1, 100); assert.equal(L.doc.ents[1].y1, 105, 'the other member moved too');
  await key('A', { ctrlKey: true, shiftKey: true });
  assert.equal(L.toggles.pickstyle, false);
  await type('M', '5,100', '', '0,0', '@0,-100');
  assert.equal(L.doc.ents[0].y1, 0); assert.equal(L.doc.ents[1].y1, 105, 'group selection off: one object');
  await key('A', { ctrlKey: true, shiftKey: true });
  await type('GROUPEDIT', '5,0', 'A', '50,53', '', '');
  assert.equal(L.doc.groups[0].ids.length, 3);
  await type('GROUPEDIT', '5,0', 'R', '50,53', '', '');
  assert.equal(L.doc.groups[0].ids.length, 2);
  await type('UNGROUP', '5,0', '');
  assert.ok(!L.doc.groups || !L.doc.groups.length);
  await type('G', 'all', '');
  assert.equal(L.doc.groups[0].name, '*A1');
  await type('E', '5,0', '');
  assert.equal(L.doc.ents.length, 0, 'erasing one pick erases the group');
  await tick();
  assert.ok(!L.doc.groups, 'empty groups are dropped');
});

test('tables: place, type into cells, merge, align', async () => {
  await type('-TABLE', 'C', '3', 'R', '2', 'W', '30', 'H', '10', '0,0', 'Parts', 'No.', 'Name', 'Qty', '1', 'Bolt', '');
  const t = L.doc.ents.find((e) => e.type === 'table');
  assert.ok(t); assert.equal(t.cols.length, 3); assert.equal(t.rows.length, 4, 'title + header + 2 data rows');
  assert.equal(t.cells[0][0].text, 'Parts'); assert.equal(t.cells[1][2].text, 'Qty'); assert.equal(t.cells[2][1].text, 'Bolt');
  // edit a cell by picking inside it (row 3, column 3)
  await type('TABLEDIT', '75,-35', 'T', '4', '');
  assert.equal(L.doc.ents.find((e) => e.type === 'table').cells[3][2].text, '4');
  await type('TABLEDIT', '15,-35', 'M', '45,-35', 'A', 'ML', '');
  const t2 = L.doc.ents.find((e) => e.type === 'table');
  assert.ok(t2.merges.some((m) => m[0] === 3 && m[1] === 0 && m[3] === 2), 'merged two cells');
  assert.equal(t2.cells[3][0].align, 'ML');
  await type('M', '5,-5', '', '0,0', '@100,0');
  assert.equal(L.doc.ents.find((e) => e.type === 'table').x, 100);
  await type('-TABLESTYLE', 'N', 'Big', '5', '', '', '', '', '');
  assert.equal(L.doc.ctablestyle, 'Big');
  await type('E', 'all', '');
});

test('isometric drafting: ISODRAFT, F5 cycles planes, ortho follows the iso axes, Isocircle', async () => {
  await type('ISODRAFT', 'T');
  assert.equal(L.toggles.iso, true); assert.equal(L.settings.isoplane, 'top');
  await key('F5'); assert.equal(L.settings.isoplane, 'right');
  await key('F5'); assert.equal(L.settings.isoplane, 'left');
  await key('F5'); assert.equal(L.settings.isoplane, 'top');
  await type('EL', 'I', '0,0', '10');
  const el = L.doc.ents.at(-1);
  assert.equal(el.type, 'ellipse'); // a true ellipse
  const onEll = (p) => { const a = Math.hypot(el.mx, el.my), b = a * el.ratio, v = [p[0] - el.cx, p[1] - el.cy], x = (v[0] * el.mx + v[1] * el.my) / a / a, y = (-v[0] * el.my + v[1] * el.mx) / a / b; return near(x * x + y * y, 1, 1e-9); };
  assert.ok(onEll([10 * Math.cos(Math.PI / 6), 5]), 'passes through r along the 30° axis');
  await type('ISOPLANE', 'L');
  assert.equal(L.settings.isoplane, 'left');
  await type('ISODRAFT', 'O');
  assert.equal(L.toggles.iso, false);
  await type('E', 'all', '');
});

test('constraints from the command line, re-solved after an edit', async () => {
  await type('L', '0,0', '100,8', '96,60', '');
  const [a, b] = L.doc.ents;
  await type('GCCOINCIDENT', '100,8', '100,8');
  await type('GCHORIZONTAL', '50,4');
  await type('GCPERPENDICULAR', '50,4', '98,34');
  await type('DCALIGNED', '', '98,34', '120,30', '40');
  const A = L.doc.ents.find((e) => e.id === a.id), B = L.doc.ents.find((e) => e.id === b.id);
  assert.ok(near(A.y1, A.y2, 1e-6), 'horizontal');
  assert.ok(near(B.x1, B.x2, 1e-6), 'perpendicular to a horizontal line');
  assert.ok(near(Math.hypot(B.x2 - B.x1, B.y2 - B.y1), 40, 1e-6), 'length 40');
  assert.ok(near(A.x2, B.x1, 1e-6) && near(A.y2, B.y1, 1e-6), 'still joined');
  assert.equal(L.doc.constraints.length, 4);
  // edit the parameter: the second line follows
  await type('PARAMETERS', 'd1', '25', '');
  const B2 = L.doc.ents.find((e) => e.id === b.id);
  assert.ok(near(Math.hypot(B2.x2 - B2.x1, B2.y2 - B2.y1), 25, 1e-6));
  // move the first line: constraints keep the corner
  await type('M', '50,' + A.y1, '', '0,0', '@0,10');
  await tick();
  const A3 = L.doc.ents.find((e) => e.id === a.id), B3 = L.doc.ents.find((e) => e.id === b.id);
  assert.ok(near(A3.x2, B3.x1, 1e-6) && near(A3.y2, B3.y1, 1e-6), 'coincident after the move');
  await type('DELCON', 'all', '');
  assert.ok(!L.doc.constraints);
  await type('AUTOCONSTRAIN', 'all', '');
  assert.ok(L.doc.constraints.length >= 2);
  await type('CONSTRAINTBAR', 'H'); assert.equal(L.doc.cbarHidden, true);
  await type('CONSTRAINTBAR', 'S'); assert.ok(!L.doc.cbarHidden);
  await type('E', 'all', '');
});

test('overkill, divide, measure, spline, lengthen, xline, ray, donut, revcloud, points', async () => {
  await type('L', '0,0', '100,0', '', 'L', '50,0', '150,0', '', 'L', '0,0', '100,0', '', 'C', '0,50', '5', 'C', '0,50', '5');
  await type('-OVERKILL', 'all', '');
  assert.equal(L.doc.ents.filter((e) => e.type === 'line').length, 1);
  assert.equal(L.doc.ents.filter((e) => e.type === 'circle').length, 1);
  const ln = L.doc.ents.find((e) => e.type === 'line');
  assert.ok(near(Math.min(ln.x1, ln.x2), 0) && near(Math.max(ln.x1, ln.x2), 150), 'overlap merged');
  await type('DIV', '75,0', '5');
  assert.equal(L.doc.ents.filter((e) => e.type === 'point').length, 4);
  await type('ME', '0,45', '10');
  assert.equal(L.doc.ents.filter((e) => e.type === 'point').length, 4 + 3);
  await type('PTYPE', '35', '2');
  assert.equal(L.doc.pdmode, 35);
  await type('E', 'all', '');
  await type('SPL', '0,0', '10,10', '20,0', '30,10', '');
  const sp = L.doc.ents.at(-1);
  assert.equal(sp.type, 'polyline'); assert.ok(sp.spline && sp.spline.fit.length === 4);
  for (const f of sp.spline.fit) assert.ok(sp.pts.some((p) => near(p[0], f[0], 1e-6) && near(p[1], f[1], 1e-6)), 'passes through its fit points');
  await type('E', 'all', '', 'L', '0,0', '10,0', '');
  await type('LEN', 'DE', '5', '10,0', '');
  assert.ok(near(L.doc.ents[0].x2, 15));
  await type('LEN', 'P', '200', '15,0', '');
  assert.ok(near(L.doc.ents[0].x2, 30));
  await type('LEN', 'T', '12', '30,0', '');
  assert.ok(near(L.doc.ents[0].x2, 12));
  await type('E', 'all', '');
  await type('XL', 'H', '0,5', '', 'XL', '0,0', '10,10', '', 'RAY', '0,0', '0,10', '');
  assert.equal(L.doc.ents.filter((e) => e.type === 'xline').length, 2); assert.equal(L.doc.ents.filter((e) => e.type === 'ray').length, 1);
  await type('ZE');
  assert.ok(isFinite(L.view.scale) && L.view.scale > 0, 'zoom extents ignores endless lines');
  await type('DO', '2', '4', '0,0', '10,0', '');
  assert.equal(L.doc.ents.filter((e) => e.type === 'hatch' && e.donut).length, 2);
  await type('REVCLOUD', 'A', '5', 'R', '0,0', '40,20');
  const cl = L.doc.ents.at(-1);
  assert.ok(cl.revcloud && cl.closed && cl.pts.length > 20);
  await type('PO', '3,3');
  assert.equal(L.doc.ents.at(-1).type, 'point');
  await type('LIST', 'all', '');
  await type('E', 'all', '');
});

test('selection cycling with Shift+Space', async () => {
  await type('L', '0,0', '10,0', '', 'L', '0,0', '10,0.0001', '');
  L.settings; // cursor is not over the canvas in the test, so only the toggle is exercised
  await key('w', { ctrlKey: true });
  assert.equal(L.toggles.selcycle, true);
  await key('w', { ctrlKey: true });
  assert.equal(L.toggles.selcycle, false);
  await type('E', 'all', '');
});
