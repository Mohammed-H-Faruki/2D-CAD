// Boots web/app.js against a tiny fake DOM (no browser needed) and drives a few commands
// through the command line, to catch runtime errors in the UI wiring. Run: node --test test/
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

test('app boots and runs commands from the command line', async () => {
  await import('../web/app.js');
  const L = window.twodcad;
  assert.ok(L, 'debug hook present');
  const tick = () => new Promise((r) => setTimeout(r, 5));
  const type = async (...xs) => { for (const x of xs) { L.submitInput(x); await tick(); } };
  await type('L', '0,0', '@100,0', '@0,50', 'c');
  assert.equal(L.doc.ents.length, 3);
  await type('C', '50,25', '10');
  await type('REC', '0,0', '@20<45');
  await type('DLI', '0,0', '100,0', '50,-10');
  await type('DT', '5,5', '3.5', '0', 'Hello', '');
  assert.equal(L.doc.ents.length, 7);
  await type('U');
  assert.equal(L.doc.ents.length, 6);
  await type('REDO');
  assert.equal(L.doc.ents.length, 7);
  await type('M', 'all', '', '0,0', '@10,10');
  assert.equal(L.doc.ents[0].x1, 10);
  await type('CO', 'all', '', '0,0', '200,0', '');
  assert.equal(L.doc.ents.length, 14);
  await type('E', 'all', '');
  assert.equal(L.doc.ents.length, 0);
  await type('U', 'U');
  assert.equal(L.doc.ents.length, 7);
  await type('ZE');
  await type('bogus');
  assert.ok(L.view.scale > 0);
});

test('drafting aliases run through the command line', async () => {
  const L = window.twodcad;
  const tick = () => new Promise((r) => setTimeout(r, 5));
  const type = async (...xs) => { for (const x of xs) { L.submitInput(x); await tick(); } };
  await type('E', 'all', '');
  await type('POL', '5', '0,0', 'I', '10,0');
  assert.equal(L.doc.ents.at(-1).pts.length, 5);
  await type('EL', '0,0', '20,0', '4');
  assert.equal(L.doc.ents.at(-1).type, 'ellipse'); assert.equal(L.doc.ents.at(-1).ratio, 0.4);
  await type('E', 'all', '');
  await type('L', '0,0', '10,0', '');
  await type('', '10,0', '10,10', ''); // Enter repeats LINE
  assert.equal(L.doc.ents.length, 2);
  await type('J', 'all', '');
  assert.equal(L.doc.ents.length, 1); assert.equal(L.doc.ents[0].type, 'polyline');
  await type('S', 'C', '9,-1', '11,11', '', '0,0', '@5,0');
  assert.equal(L.doc.ents[0].pts[2][0], 15);
  await type('-AR', 'all', '', 'R', '2', '3', '20', '30');
  assert.equal(L.doc.ents.length, 6);
  await type('-LA', 'N', 'Walls,Doors', 'S', 'Walls', 'C', '1', 'walls', 'OFF', 'Doors', '');
  assert.equal(L.doc.current, 'Walls');
  assert.equal(L.doc.layers.find((l) => l.name === 'Walls').color, 1);
  assert.equal(L.doc.layers.find((l) => l.name === 'Doors').visible, false);
  await type('-PU', 'LA', '*', 'N');
  assert.ok(!L.doc.layers.find((l) => l.name === 'Doors'), 'empty layer purged');
  assert.ok(L.doc.layers.find((l) => l.name === 'Walls'), 'current layer kept');
  await type('DI', '0,0', '3,4', 'ID', '1,2', 'LI', 'all', '');
  await type('Z', 'E'); const s1 = L.view.scale;
  await type('Z', '2'); assert.ok(Math.abs(L.view.scale - 2 * s1) < 1e-9 * s1);
  await type('Z', 'P'); assert.ok(Math.abs(L.view.scale - s1) < 1e-9 * s1);
  await type('Z', '0,0', '10,10');
  await type('P', '');
  await type('RE', 'REGEN');
  await type('DT', '0,0', '2', '0', 'Old', '');
  await type('ED', ''); // nothing picked with the keyboard: just exits
  await type('DIM', '0,0', '10,0', '5,5', '');
  assert.equal(L.doc.ents.at(-1).kind, 'linear');
  await type('U', ''); // Undo inside DIM, then Enter ends it
  assert.notEqual(L.doc.ents.at(-1).type, 'dim');
});

test('selection options, transparent zoom, snap overrides, settings and grips', async () => {
  const L = window.twodcad;
  const tick = () => new Promise((r) => setTimeout(r, 5));
  const type = async (...xs) => { for (const x of xs) { L.submitInput(x); await tick(); } };
  await type('E', 'all', '');
  await type('L', '0,0', '10,0', '');
  await type('L', '0,5', '10,5', '');
  await type('C', '50,50', '5');
  assert.equal(L.doc.ents.length, 3);
  // window / crossing / fence / polygons / last / previous / remove / step back
  await type('M', 'W', '-1,-1', '11,1', '', '0,0', '@0,1');
  assert.equal(L.doc.ents[0].y1, 1); assert.equal(L.doc.ents[1].y1, 5);
  await type('M', 'C', '5,-10', '6,10', '', '0,0', '@0,-1');
  assert.equal(L.doc.ents[0].y1, 0); assert.equal(L.doc.ents[1].y1, 4);
  await type('M', 'F', '5,-10', '5,2', '', '', '0,0', '@100,0');
  assert.equal(L.doc.ents[0].x1, 100); assert.equal(L.doc.ents[1].x1, 0);
  await type('M', 'P', '', '0,0', '@-100,0');
  assert.equal(L.doc.ents[0].x1, 0);
  await type('M', 'L', '', '0,0', '@1,0');
  assert.equal(L.doc.ents[2].cx, 51);
  await type('M', 'ALL', 'R', 'CP', '40,40', '60,40', '60,60', '', 'U', '', '0,0', '@0,10');
  assert.equal(L.doc.ents[2].cy, 60);
  await type('M', 'WP', '-1,-1', '11,-1', '11,11', '-1,11', '', '', '0,0', '@0,-10');
  assert.equal(L.doc.ents[2].cy, 60); assert.equal(L.doc.ents[0].y1, 0); assert.equal(L.doc.ents[1].y1, 14);
  // transparent zoom during a command, then carry on
  await type('L', '0,0');
  const s0 = L.view.scale;
  await type("'Z", '2');
  assert.ok(Math.abs(L.view.scale - 2 * s0) < 1e-9 * s0);
  assert.equal(L.running, 'LINE');
  await type('@5,0', '');
  assert.equal(L.doc.ents.at(-1).x2, 5);
  await type("'ZE"); assert.equal(L.running, null);
  // FROM and M2P typed at a point prompt
  await type('L', 'FROM', '100,100', '@5,5', 'M2P', '0,0', '10,10', '');
  const ln = L.doc.ents.at(-1); assert.equal(ln.x1, 105); assert.equal(ln.y1, 105); assert.equal(ln.x2, 5); assert.equal(ln.y2, 5);
  // CEN override snaps to the circle centre near the typed point? (typed points bypass snaps) – override then keyword still works
  await type('C', 'CEN', '0,0', '3'); assert.equal(L.doc.ents.at(-1).r, 3);
  // settings by name
  await type('POLARANG', '45'); assert.equal(L.settings.polarAng, 45);
  await type('DYNMODE', '0'); assert.equal(L.toggles.dyn, false);
  await type('SETVAR', 'DYNMODE', '1'); assert.equal(L.toggles.dyn, true);
  await type('ORTHOMODE', '1'); assert.equal(L.toggles.ortho, true); assert.equal(L.toggles.polar, false);
  await type('AUTOSNAP', '63'); assert.equal(L.toggles.ortho, false); // polar on (AUTOSNAP 8); POLARMODE is the polar bit code now
  await type('LWDISPLAY', '1'); assert.equal(L.doc.lwdisplay, true);
  await type('SELECT', 'ALL', ''); assert.equal(L.sel.size, 0);
  // grips: Enter cycles STRETCH → MOVE → ROTATE, typed angle rotates; copy option keeps going
  await type('E', 'all', '');
  await type('L', '0,0', '10,0', '');
  const id = L.doc.ents[0].id; L.sel.add(id);
  L.startGrip({ pt: [0, 0], kind: 'end', i: 0, id }); await tick();
  assert.match(L.prompt, /STRETCH/);
  await type('', '');
  assert.match(L.prompt, /ROTATE/);
  await type('90');
  const r = L.doc.ents[0]; assert.ok(Math.abs(r.x2) < 1e-9 && Math.abs(r.y2 - 10) < 1e-9);
  L.startGrip({ pt: [0, 10], kind: 'end', i: 1, id }); await tick();
  await type('5,10'); assert.equal(L.doc.ents[0].x2, 5);
  L.startGrip({ pt: [0, 0], kind: 'end', i: 0, id }); await tick();
  await type('', 'C', '@20,0', '@40,0', 'X');
  assert.equal(L.doc.ents.length, 3);
  await type('U'); assert.equal(L.doc.ents.length, 1);
});

test('HATCH fills a rectangle picked from an inside point', async () => {
  const L = window.twodcad;
  const tick = () => new Promise((r) => setTimeout(r, 5));
  const type = async (...xs) => { for (const x of xs) { L.submitInput(x); await tick(); } };
  L.sel.clear(); L.selChanged(); // (a selection left over would be erased by E at once)
  await type('E', 'all', '');
  await type('REC', '0,0', '20,10');
  await type('H', '5,5', '');
  const hs = L.doc.ents.filter((e) => e.type === 'hatch');
  assert.equal(hs.length, 1);
  assert.ok(hs[0].loops.length >= 1);
});

test('save and open keep LTSCALE and a layer linetype', async () => {
  const L = window.twodcad;
  const tick = () => new Promise((r) => setTimeout(r, 5));
  const type = async (...xs) => { for (const x of xs) { L.submitInput(x); await tick(); } };
  await type('LTSCALE', '2.5');
  assert.equal(L.doc.ltscale, 2.5);
  await type('-LA', 'LType', 'DASHED', '0', '');
  assert.equal(L.doc.layers.find((l) => l.name === '0').ltype, 'DASHED');
  const json = JSON.stringify(L.doc); // what SAVE writes
  await L.loadFile({ name: 'roundtrip.2dcad', text: async () => json }, null);
  assert.equal(L.doc.ltscale, 2.5);
  assert.equal(L.doc.layers.find((l) => l.name === '0').ltype, 'DASHED');
  assert.ok(L.doc.linetypes && L.doc.linetypes.DASHED);
});

test('ribbon: Home > Draw > Line starts LINE, split variants answer their option', async () => {
  const L = window.twodcad;
  const tick = () => new Promise((r) => setTimeout(r, 5));
  const type = async (...xs) => { for (const x of xs) { L.submitInput(x); await tick(); } };
  await type('E', 'all', '');
  const btn = L.ribbon.get('Home/Draw/LINE');
  assert.ok(btn, 'Line button registered on the Home tab, Draw panel');
  btn.click(); await tick();
  assert.equal(L.running, 'LINE');
  await type('0,0', '10,0', '');
  assert.equal(L.doc.ents.length, 1); assert.equal(L.doc.ents[0].type, 'line');
  L.ribbon.get('Home/Draw/CIRCLE#2P').click(); await tick();
  assert.equal(L.running, 'CIRCLE'); assert.match(L.prompt, /first end of diameter/i);
  await type('0,0', '10,0');
  assert.equal(L.doc.ents.at(-1).r, 5);
  for (const k of ['Home/Modify/MOVE', 'Home/Modify/TRIM', 'Home/Annotation/DIMLIN', 'Insert/Block/INSERT', 'Annotate/Text/TEXTEDIT', 'View/Navigate/ZE', 'Manage/Cleanup/PURGE', 'Output/Plot/PRINT', 'QAT/UNDO']) assert.ok(L.ribbon.get(k), `${k} present`);
  L.ribbon.get('View/Navigate/ZOOM#Window').click(); await tick();
  assert.equal(L.running, 'ZOOM'); assert.match(L.prompt, /first corner/i);
  await type('0,0', '10,10');
  assert.equal(L.running, null);
});

test('COPYCLIP / PASTECLIP / CUTCLIP keep objects on an in-app clipboard', async () => {
  const L = window.twodcad;
  const tick = () => new Promise((r) => setTimeout(r, 5));
  const type = async (...xs) => { for (const x of xs) { L.submitInput(x); await tick(); } };
  await type('E', 'all', '');
  await type('L', '0,0', '10,0', '');
  await type('C', '5,5', '2');
  await type('COPYCLIP', 'all', '');
  assert.equal(L.clipboard.ents.length, 2);
  assert.deepEqual(L.clipboard.base, [0, 0]);
  await type('PASTECLIP', '100,50');
  assert.equal(L.doc.ents.length, 4);
  const pl = L.doc.ents.find((e) => e.type === 'line' && e.x1 === 100);
  assert.ok(pl && pl.y1 === 50 && pl.x2 === 110, 'pasted line moved to the insertion point');
  assert.ok(L.doc.ents.some((e) => e.type === 'circle' && e.cx === 105 && e.cy === 55));
  assert.equal(new Set(L.doc.ents.map((e) => e.id)).size, 4, 'pasted objects get new ids');
  const id = L.doc.ents[0].id; L.sel.add(id); L.selChanged();
  await type('CUTCLIP');
  assert.equal(L.doc.ents.length, 3); assert.equal(L.clipboard.ents.length, 1);
  await type('PASTECLIP', '0,0');
  assert.equal(L.doc.ents.length, 4);
  await type('U'); assert.equal(L.doc.ents.length, 3);
  await type('RIGHTCLICK_ENTER', '1'); assert.equal(L.settings.rightEnter, true);
  await type('RIGHTCLICK_ENTER', '0'); assert.equal(L.settings.rightEnter, false);
  await type('CURSORSIZE', '100'); assert.equal(L.settings.cursorSize, 100);
  await type('CURSORSIZE', '5');
  L.canvasMenu(10, 10); // shortcut menu builds without errors
});

test('MTEXT with two corners and A\\PB makes one mtext; DIMSTYLE New then DIMSCALE 2', async () => {
  await import('../web/app.js');
  const L = window.twodcad;
  const tick = () => new Promise((r) => setTimeout(r, 5));
  const type = async (...xs) => { for (const x of xs) { L.submitInput(x); await tick(); } };
  await type('E', 'all', '');
  const n0 = L.doc.ents.length;
  await type('MT', '0,0', '40,-20', 'A\\PB');
  const mt = L.doc.ents.filter((e) => e.type === 'mtext');
  assert.equal(L.doc.ents.length, n0 + 1);
  assert.equal(mt.length, 1);
  assert.equal(mt[0].text, 'A\\PB');
  await type('DIMSCALE', '2', '-DIMSTYLE', 'Save', 'Big'); // a typed DIMSCALE is an override until -DIMSTYLE Save keeps it in a style (round 23)
  assert.ok(L.doc.dimStyles && L.doc.dimStyles.Big, 'new dim style created');
  assert.equal(L.doc.cdimstyle, 'Big');
  assert.equal(L.doc.dimStyles.Big.dimscale, 2);
});
