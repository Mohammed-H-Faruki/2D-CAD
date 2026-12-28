// node --test test/dwg-ui.test.mjs — boots web/app.js on a fake DOM with a mocked fetch and checks the DWG
// wiring: opening a .dwg posts it to /api/dwg/open and loads the converted entities; Save writes DWG back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeDXF } from '../web/dxf.js';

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
globalThis.performance = globalThis.performance || { now: Date.now };
const realSetInterval = globalThis.setInterval; globalThis.setInterval = (f, t) => { const id = realSetInterval(f, t); id.unref?.(); return id; };


// the converter's answer: a small drawing as DXF text
const converted = writeDXF({
  version: 1, current: '0', blocks: {}, dimStyle: { textH: 2.5, arrow: 2.5, ext: 1.25, gap: 0.625, dec: 2 },
  layers: [{ name: '0', color: 7, visible: true, locked: false }, { name: 'Walls', color: 1, visible: true, locked: false }],
  ents: [
    { id: 'a', type: 'line', layer: 'Walls', color: 256, x1: 0, y1: 0, x2: 100, y2: 0 },
    { id: 'b', type: 'circle', layer: '0', color: 256, cx: 50, cy: 50, r: 10 },
    { id: 'c', type: 'text', layer: '0', color: 256, x: 5, y: 5, h: 2.5, rot: 0, text: 'From DWG' },
  ],
}, { version: 'R2000' });
const calls = [];
let openAnswer = () => new Response(converted, { status: 200, headers: { 'Content-Type': 'text/plain', 'X-DWG-Version': 'AC1027' } });
globalThis.fetch = async (url, opts = {}) => {
  calls.push({ url: String(url), method: opts.method || 'GET', body: opts.body });
  if (url === '/api/dwg/status') return Response.json({ available: true, read: true, write: true, engine: 'GNU LibreDWG', defaultVersion: 'R2018',
    saveVersions: [{ name: 'R2018', label: 'AutoCAD 2018 Drawing (*.dwg)' }, { name: 'R2013', label: 'AutoCAD 2013/LT2013 Drawing (*.dwg)' }] });
  if (url === '/api/dwg/open') return openAnswer();
  if (String(url).startsWith('/api/dwg/save')) return new Response(new Uint8Array([0x41, 0x43, 0x31, 0x30, 0x32, 0x37, 0, 0]), { status: 200, headers: { 'Content-Type': 'application/acad' } });
  throw new Error('offline');
};
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const lastEcho = () => { const k = document.querySelector('#hist').childNodes; return k.length ? k[k.length - 1].textContent : ''; };

test('opening a .dwg posts it to /api/dwg/open and loads the entities', async () => {
  await import('../web/app.js');
  const L = window.twodcad;
  await tick();
  assert.ok(calls.some((c) => c.url === '/api/dwg/status'), 'status asked once at start-up');
  const file = new File([new Uint8Array([0x41, 0x43, 0x31, 0x30, 0x32, 0x37, 1, 2, 3])], 'plan.dwg');
  const written = [];
  const handle = { name: 'plan.dwg', kind: 'file', createWritable: async () => ({ write: async (d) => written.push(d), close: async () => {} }) };
  await L.loadFile(file, handle);
  const op = calls.find((c) => c.url === '/api/dwg/open');
  assert.ok(op, 'converter called');
  assert.equal(op.method, 'POST');
  assert.equal(op.body, file, 'the DWG bytes are sent as they are');
  assert.equal(L.doc.ents.length, 3);
  assert.deepEqual(L.doc.ents.map((e) => e.type).sort(), ['circle', 'line', 'text']);
  assert.ok(L.doc.layers.some((l) => l.name === 'Walls'));
  assert.equal(L.fileName, 'plan.dwg');
  assert.equal(L.dwgVersion, 'R2013', 'AC1027 is written back as AutoCAD 2013');
  assert.match(lastEcho(), /Opened plan\.dwg \(3 objects/);

  // plain Save writes DWG again, in its own version, through the converter
  L.runCommand('SAVE'); await tick(20);
  const sv = calls.find((c) => c.url.startsWith('/api/dwg/save'));
  assert.ok(sv, 'save goes through the converter');
  assert.equal(sv.url, '/api/dwg/save?version=R2013');
  assert.match(String(sv.body), /AC1015/, 'the R2000 DXF flavour is sent');
  assert.equal(written.length, 1);
  assert.equal(written[0][0], 0x41);
  assert.match(lastEcho(), /Saved plan\.dwg \(AutoCAD 2013 format\)/);
});

test('a DWG is recognised by its first bytes, and converter errors are shown', async () => {
  const L = window.twodcad;
  calls.length = 0;
  await L.loadFile(new File([new TextEncoder().encode('AC1032 rest of file')], 'drawing.bin'), null);
  assert.ok(calls.some((c) => c.url === '/api/dwg/open'), 'detected by the AC1 magic');
  assert.equal(L.dwgVersion, 'R2013');
  openAnswer = () => Response.json({ code: 'not_dwg', error: 'not a DWG file' }, { status: 415 });
  const before = L.doc.ents.length;
  const err = console.error; console.error = () => {};
  try { await L.loadFile(new File([new Uint8Array([1, 2, 3])], 'broken.dwg'), null); } finally { console.error = err; }
  assert.equal(L.doc.ents.length, before, 'drawing unchanged');
  assert.match(lastEcho(), /Could not open broken\.dwg: This is not a DWG file\./);
});
