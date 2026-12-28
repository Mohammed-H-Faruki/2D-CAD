// Boot tests for the dockable palettes (web/docks.js): dock width resize and its persistence, float /
// dock, stacked splitters, auto-hide, floating resize, re-open and reset. The fake DOM here keeps real
// class lists, parents and listeners so the dock manager's layout can be checked.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const byId = new Map();
function fakeEl(tag = 'div') {
  const kids = [];
  const listeners = {};
  const cls = new Set();
  const e = {
    tagName: tag.toUpperCase(), style: {}, dataset: {}, hidden: false, value: '', textContent: '', childNodes: kids, parentNode: null, _html: '',
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = v; if (v === '') { for (const k of kids) k.parentNode = null; kids.splice(0); } },
    get className() { return [...cls].join(' '); }, set className(v) { cls.clear(); for (const c of String(v).split(/\s+/)) if (c) cls.add(c); },
    classList: { add: (...c) => c.forEach((x) => cls.add(x)), remove: (...c) => c.forEach((x) => cls.delete(x)), toggle: (c, on) => { const v = on === undefined ? !cls.has(c) : !!on; if (v) cls.add(c); else cls.delete(c); return v; }, contains: (c) => cls.has(c) },
    appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); kids.push(c); c.parentNode = e; return c; },
    append(...cs) { for (const c of cs) e.appendChild(c); },
    removeChild(c) { const i = kids.indexOf(c); if (i >= 0) kids.splice(i, 1); c.parentNode = null; return c; },
    remove() { if (e.parentNode) e.parentNode.removeChild(e); },
    get firstChild() { return kids[0]; }, replaceWith() {}, focus() {}, select() {}, scrollIntoView() {},
    setAttribute(k, v) { this[k] = v; if (k === 'id') byId.set(`#${v}`, e); }, getAttribute(k) { return this[k]; },
    click() { const ev = { target: e, preventDefault() {}, stopPropagation() {} }; e.dispatch('click', ev); if (typeof e.onclick === 'function') e.onclick(ev); },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener(t, f) { const a = listeners[t]; if (a) { const i = a.indexOf(f); if (i >= 0) a.splice(i, 1); } },
    dispatch(t, ev) { (listeners[t] || []).slice().forEach((f) => f(ev)); },
    querySelector: () => fakeEl(), querySelectorAll: () => [],
    closest(sel) { let n = e; while (n) { if (sel.split(',').some((s) => { s = s.trim(); return s.startsWith('.') ? n.classList.contains(s.slice(1)) : s.startsWith('#') ? n.id === s.slice(1) : n.tagName === s.toUpperCase(); })) return n; n = n.parentNode; } return null; },
    contains(x) { while (x) { if (x === e) return true; x = x.parentNode; } return false; },
    rect: null,
    getBoundingClientRect() { return e.rect ? e.rect() : { left: 0, top: 0, right: 300, bottom: 400, width: 300, height: 400 }; },
    captured: null, setPointerCapture(id) { e.captured = id; }, releasePointerCapture() { e.captured = null; },
    scrollTop: 0, scrollHeight: 0, offsetHeight: 10,
    getContext: () => new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ width: 10 })), set: (o, k, v) => { o[k] = v; return true; } }),
  };
  return e;
}
const els = {};
const docL = {};
globalThis.document = {
  querySelector: (s) => byId.get(s) || (els[s] = els[s] || fakeEl(s === '#cv' || s === '#ov' ? 'canvas' : s === '#cmd' ? 'input' : 'div')),
  querySelectorAll: () => [], createElement: (t) => fakeEl(t), createTextNode: (t) => ({ t }), body: fakeEl('body'), title: '',
  addEventListener: (t, f) => { (docL[t] = docL[t] || []).push(f); },
  removeEventListener: (t, f) => { const a = docL[t]; if (a) { const i = a.indexOf(f); if (i >= 0) a.splice(i, 1); } },
};
const fireDoc = (t, ev) => (docL[t] || []).slice().forEach((f) => f(ev));
const mem = new Map();
const storage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.window = { addEventListener() {}, devicePixelRatio: 1, innerWidth: 1200, innerHeight: 800, localStorage: storage };
globalThis.requestAnimationFrame = (f) => setTimeout(f, 0);
globalThis.ResizeObserver = class { observe() {} };
globalThis.fetch = () => Promise.reject(new Error('offline'));
globalThis.performance = globalThis.performance || { now: Date.now };
const realSetInterval = globalThis.setInterval; globalThis.setInterval = (f, t) => { const id = realSetInterval(f, t); id.unref?.(); return id; };

// the drawing area is what the two docks leave of a 1200 px window
const px = (v) => parseFloat(v) || 0;
const dockW = (root) => (root.hidden ? 0 : root.childNodes.reduce((s, c) => s + (c.hidden ? 0 : c.classList.contains('dock-edge') ? 5 : c.classList.contains('dock-strip') ? 26 : c.classList.contains('dock-stack') ? px(c.style.width) : 0), 0));
const wrap = document.querySelector('#canvasWrap');
wrap.rect = () => { const w = 1200 - dockW(document.querySelector('#dockL')) - dockW(document.querySelector('#dockR')); return { left: 0, top: 0, right: w, bottom: 600, width: w, height: 600 }; };

const tick = () => new Promise((r) => setTimeout(r, 5));
let L, DK;
const type = async (...xs) => { for (const x of xs) { L.submitInput(x); await tick(); } };
const pdown = (el, x, y, id = 1) => el.dispatch('pointerdown', { target: el, clientX: x, clientY: y, pointerId: id, pointerType: 'mouse', button: 0, preventDefault() {}, stopPropagation() {} });
const pmove = (x, y, id = 1) => fireDoc('pointermove', { clientX: x, clientY: y, pointerId: id, preventDefault() {} });
const pup = (x, y, id = 1) => fireDoc('pointerup', { clientX: x, clientY: y, pointerId: id });
const drag = (el, x0, y0, x1, y1) => { pdown(el, x0, y0); pmove((x0 + x1) / 2, (y0 + y1) / 2); pmove(x1, y1); pup(x1, y1); };
const part = (root, c) => root.childNodes.find((n) => n.classList.contains(c));
const saved = () => JSON.parse(mem.get('2dcad.palettes'));

test('dock width: drag the inner edge, canvas follows, width is clamped and remembered', async () => {
  await import('../web/app.js');
  L = window.twodcad; DK = L.docks;
  assert.ok(DK, 'dock manager present');
  const left = document.querySelector('#dockL'), right = document.querySelector('#dockR');
  assert.deepEqual(DK.order('left'), ['props']); assert.deepEqual(DK.order('right'), ['layers']);
  // nothing docked at start: Properties and Layers open on demand, in their docks
  assert.equal(L.palettes.props, false); assert.equal(L.palettes.layers, false);
  assert.ok(left.hidden && right.hidden, 'no palettes docked at start');
  DK.show('props', true); DK.show('layers', true);
  assert.equal(L.palettes.props, true); assert.equal(L.palettes.layers, true);
  assert.equal(DK.width('left'), 262);
  const edge = part(left, 'dock-edge'), stack = part(left, 'dock-stack');
  assert.ok(edge && !edge.hidden, 'left dock has a resize handle');
  assert.equal(stack.style.width, '262px');
  const w0 = L.view.w;
  pdown(edge, 262, 300);
  assert.equal(edge.captured, 1, 'pointer captured by the handle');
  assert.ok(document.body.classList.contains('pal-dragging'), 'text selection blocked while dragging');
  pmove(400, 300);
  assert.equal(DK.width('left'), 400); assert.equal(stack.style.width, '400px');
  assert.equal(L.view.w, w0 - 138, 'the drawing resized at once (no stretching)');
  pup(400, 300);
  assert.ok(!document.body.classList.contains('pal-dragging'));
  assert.equal(saved().w.left, 400, 'width saved');
  // clamped to 60 % of the window and to 180 px
  drag(edge, 400, 300, 5000, 300); assert.equal(DK.width('left'), 720);
  drag(edge, 720, 300, 0, 300); assert.equal(DK.width('left'), 180);
  // the right dock grows when its edge is dragged left
  const redge = part(right, 'dock-edge');
  drag(redge, 900, 200, 850, 200); assert.equal(DK.width('right'), 350);
  edge.dispatch('dblclick', {}); assert.equal(DK.width('left'), 262, 'double-click restores the default');
  // a new manager over the same storage restores the widths
  const { createDocks } = await import('../web/docks.js');
  const D2 = createDocks({ h: (t, a = {}) => { const e = document.createElement(t); for (const k in a) if (k === 'class') e.className = a[k]; else e.setAttribute(k, a[k]); return e; }, roots: { left: fakeEl(), right: fakeEl() }, floatRoot: fakeEl() });
  assert.equal(D2.width('right'), 350); assert.equal(D2.width('left'), 262);
});

test('float and dock: buttons, title-bar drag to an edge, stacked splitter, floating resize', async () => {
  const lay = DK.el('layers'), B = lay._btns;
  assert.ok(!B.float.hidden && B.dockR.hidden && !B.dockL.hidden);
  B.float.click();
  assert.equal(DK.state('layers').side, 'float');
  assert.ok(lay.classList.contains('floating')); assert.equal(lay.parentNode, document.body);
  assert.ok(document.querySelector('#dockR').hidden, 'empty right dock hides');
  assert.ok(B.float.hidden && !B.dockL.hidden && !B.dockR.hidden);
  assert.equal(L.palettes.layers, true, 'still open');
  // move it by its title bar
  const s0 = DK.state('layers');
  drag(lay._head, s0.fx + 50, s0.fy + 10, s0.fx + 10, s0.fy + 40);
  assert.equal(DK.state('layers').fx, s0.fx - 40); assert.equal(DK.state('layers').fy, s0.fy + 30);
  // resize from the bottom-right corner
  const se = lay.childNodes.find((n) => n.classList.contains('rz-se'));
  lay.rect = () => ({ left: DK.state('layers').fx, top: DK.state('layers').fy, width: 300, height: 400, right: 0, bottom: 0 });
  drag(se, 500, 500, 560, 450);
  assert.equal(DK.state('layers').fw, 360); assert.equal(DK.state('layers').fh, 350);
  assert.equal(lay.style.width, '360px'); assert.equal(lay.style.height, '350px');
  // dock left with the button: stacked under Properties with a splitter between them
  B.dockL.click();
  assert.deepEqual(DK.order('left'), ['props', 'layers']);
  const stack = part(document.querySelector('#dockL'), 'dock-stack');
  assert.deepEqual(stack.childNodes.map((n) => n.className.split(' ')[0]), ['pal', 'dock-split', 'pal']);
  const split = stack.childNodes[1];
  const pr = DK.el('props'); pr.rect = () => ({ height: 400 }); lay.rect = () => ({ height: 400 });
  drag(split, 0, 400, 0, 300);
  assert.equal(DK.state('props').h, 300); assert.equal(DK.state('layers').h, 500);
  assert.equal(pr.style.flex, '300 1 0px'); assert.equal(lay.style.flex, '500 1 0px');
  drag(split, 0, 300, 0, -1000);
  assert.equal(DK.state('props').h, 60, 'never below the minimum height');
  // drag the docked Layers palette off (tears off and floats), drop it on the right window edge
  lay.rect = () => ({ left: 0, top: 300, width: 262, height: 300 });
  pdown(lay._head, 100, 310); pmove(102, 311);
  assert.equal(DK.state('layers').side, 'left', 'a small move does not tear it off');
  pmove(600, 330); assert.equal(DK.state('layers').side, 'float');
  pmove(1190, 330); pup(1190, 330);
  assert.equal(DK.state('layers').side, 'right'); assert.deepEqual(DK.order('right'), ['layers']);
  assert.equal(saved().pals.layers.side, 'right');
  // double-click on the title bar floats, again docks back
  lay._head.dispatch('dblclick', { target: lay._head }); assert.equal(DK.state('layers').side, 'float');
  lay._head.dispatch('dblclick', { target: lay._head }); assert.equal(DK.state('layers').side, 'right');
});

test('auto-hide: collapse to a strip, fly out on click, pin back; close and re-open with Ctrl+1 / PROPERTIES', async () => {
  const pr = DK.el('props'), left = document.querySelector('#dockL');
  const wBefore = L.view.w;
  pr._btns.hide.click();
  assert.equal(DK.state('props').collapsed, true); assert.equal(saved().pals.props.collapsed, true);
  const strip = part(left, 'dock-strip'), stack = part(left, 'dock-stack');
  assert.ok(!strip.hidden && stack.hidden, 'only the strip is left on the edge');
  assert.equal(strip.childNodes.length, 1); assert.equal(strip.childNodes[0].textContent, 'Properties');
  assert.ok(L.view.w > wBefore, 'drawing takes the freed width');
  assert.equal(L.palettes.props, true, 'auto-hidden palettes stay open');
  strip.childNodes[0].click();
  assert.ok(pr.classList.contains('flyout') && pr.classList.contains('show'), 'fly-out shown');
  fireDoc('pointerdown', { target: wrap }); assert.ok(!pr.classList.contains('show'), 'click elsewhere hides it');
  pr._btns.hide.click();
  assert.equal(DK.state('props').collapsed, false); assert.ok(!stack.hidden && strip.hidden);
  // close, then the command and the toggle bring it back
  pr._btns.close.click(); assert.equal(L.palettes.props, false); assert.ok(pr.hidden);
  await type('PROPERTIES'); assert.equal(L.palettes.props, true); assert.ok(!pr.hidden);
  assert.equal(saved().pals.props.open, true);
  document.querySelector('#dialog').hidden = true; document.querySelector('#help').hidden = true;
  const key = (k) => fireDoc('keydown', { key: k, ctrlKey: true, target: document.querySelector('#cmd'), preventDefault() {}, stopPropagation() {} });
  key('1'); assert.equal(L.palettes.props, false, 'Ctrl+1 hides it');
  key('1'); assert.equal(L.palettes.props, true, 'Ctrl+1 shows it again');
});

test('manager palettes dock too; RESETPALETTES puts everything back', async () => {
  await type('BLOCKSPALETTE');
  assert.ok(DK.has('blocksPal') && DK.isOpen('blocksPal')); assert.equal(DK.state('blocksPal').side, 'float');
  DK.dock('blocksPal', 'right');
  assert.deepEqual(DK.order('right'), ['layers', 'blocksPal']);
  await type('BLOCKSPALETTECLOSE'); assert.equal(DK.isOpen('blocksPal'), false);
  await type('BLOCKSPALETTE'); assert.equal(DK.state('blocksPal').side, 'right', 'reopens where it was docked');
  DK.setWidth('left', 333); DK.collapse('layers', true); DK.float('props');
  await type('RESETPALETTES');
  assert.equal(DK.width('left'), 262); assert.equal(DK.width('right'), 300);
  assert.equal(DK.state('props').side, 'left'); assert.equal(DK.state('layers').side, 'right'); assert.equal(DK.state('layers').collapsed, false);
  assert.equal(DK.state('blocksPal').side, 'float');
  assert.equal(saved().w.left, 262);
});
