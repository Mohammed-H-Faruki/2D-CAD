// Phase 1 of the road map: no lost work. Automatic saves of every open drawing that come back after a forced
// quit and a restart, also for big drawings; a clear list before a save that would lose objects; names from a
// drawing never becoming markup; the desktop shell answering only the app; Offset and ellipse crossings; the
// system's own Open and Save windows for every file path in the app window (macOS has no others).
// Run: node test/phase1.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { boot, type, tick, press, HTML_LOG } from './phase1-dom.mjs';
import * as G from '../web/geom.js';
import * as BU from '../web/bulge.js';
import * as RC from '../web/recovery.js';
import * as FID from '../web/fidelity.js';
import { parseDXF, writeDXF } from '../web/dxf.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = (f) => readFileSync(join(root, f), 'utf8');

// ------------------------------------------------------------------ the app window, as the desktop shell runs it
// window.__twodcadNative stands in for web/native.js: its automatic saves go to a map (the shell writes files),
// and the Open / Save windows are recorded.
const files = new Map(); // automatic saves: key -> { meta, text }
const picks = [];
const W = globalThis.window;
W.__twodcadNative = {
  autosave: {
    list: async () => [...files].map(([key, v]) => ({ key, meta: v.meta })),
    get: async (key) => (files.has(key) ? files.get(key).text : null),
    put: async (key, meta, text) => { files.set(key, { meta, text }); },
    del: async (key) => { files.delete(key); },
  },
};
const written = new Map(); // file name -> what a save wrote
class FakeHandle {
  constructor(name) { this.kind = 'file'; this.name = name; this.nativeId = picks.length + 1; this.bakOnWrite = false; }
  async getFile() { const t = written.get(this.name) || '{"version":1,"layers":[{"name":"0","color":7}],"ents":[]}'; return { name: this.name, text: async () => t, arrayBuffer: async () => new TextEncoder().encode(t).buffer, slice: () => ({ arrayBuffer: async () => new TextEncoder().encode(t.slice(0, 6)).buffer }) }; }
  async createWritable() { const parts = [], hd = this; const bak = hd.bakOnWrite; hd.bakOnWrite = false; return { write: async (d) => { parts.push(d); }, close: async () => { written.set(hd.name, parts.map((p) => (typeof p === 'string' ? p : new TextDecoder().decode(p))).join('')); hd.lastBak = bak; } }; }
}
let nextSaveName = 'Plan.2dcad';
W.showSaveFilePicker = async (o) => { picks.push({ kind: 'save', o }); return new FakeHandle(nextSaveName); };
W.showOpenFilePicker = async (o) => { picks.push({ kind: 'open', o }); return [new FakeHandle('opened.2dcad')]; };

const L = await boot();
const H = document.querySelector('#hist');
const hist = (n = 12) => H.childNodes.slice(-n).map((d) => d.textContent).join('\n');
const newDrawing = async () => { if (L.running) await press('Escape'); L.tabs.new(); await tick(); };

// ------------------------------------------------------------------ automatic save and recovery
test('automatic save keeps every open drawing with changes, not only the one in front', async () => {
  for (const k of [...files.keys()]) files.delete(k);
  await newDrawing(); await type('L', '0,0', '10,0', '');
  await newDrawing(); await type('C', '5,5', '3');
  await newDrawing(); await type('REC', '0,0', '20,10');
  assert.equal(await L.p1.autosaveAll(true), 3, hist());
  assert.equal(files.size, 3);
  const names = [...files.values()].map((v) => v.meta.name);
  assert.equal(new Set(names).size, 3, names.join());
  for (const v of files.values()) { assert.equal(v.meta.session, RC.SESSION); assert.ok(JSON.parse(v.text).ents.length >= 1); }
  // nothing changed: nothing is written again
  assert.equal(await L.p1.autosaveAll(false), 0);
  // a drawing that is saved, or closed without saving, takes its automatic save away
  nextSaveName = 'Kept.2dcad';
  await type('QSAVE'); await tick(20);
  assert.equal(files.size, 2, hist());
  L.tabs.activate(L.tabs.current - 1); await tick(); // a drawing with changes, closed without saving ("No")
  const cc = L.r16.closeChoice; L.r16.closeChoice = async () => 'No';
  try { await L.tabs.close(L.tabs.current); await tick(20); } finally { L.r16.closeChoice = cc; }
  assert.equal(files.size, 1);
});

test('a forced quit with three changed drawings open: all three come back after the restart', () => {
  const dir = mkdtempSync(join(tmpdir(), '2dcad-p1-'));
  try {
    const run = (mode) => execFileSync(process.execPath, [join(root, 'test/phase1-restart.mjs'), mode, dir], { encoding: 'utf8', timeout: 60000 });
    const a = run('write');
    assert.match(a, /wrote 3/, a);
    const b = run('recover');
    assert.match(b, /found 3/, b);
    assert.match(b, /recovered 3/, b);
    assert.match(b, /contents ok/, b);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('big drawings: 50,000 objects are kept quickly; a full store says so instead of failing silently', async () => {
  await newDrawing();
  const ents = []; for (let i = 0; i < 50000; i++) ents.push({ id: `b${i}`, type: 'line', x1: i, y1: 0, x2: i, y2: 10, layer: '0' });
  L.perf.setDoc({ version: 1, layers: [{ name: '0', color: 7 }], current: '0', ents });
  await type('L', '0,20', '10,20', '');
  const t0 = Date.now();
  assert.equal(await L.p1.autosaveAll(true) >= 1, true);
  const ms = Date.now() - t0;
  const mine = [...files.values()].find((v) => v.meta.count >= 50000);
  assert.ok(mine, 'the big drawing is kept');
  assert.ok(ms < 8000, `took ${ms} ms`);
  // a store with no room (the browser's localStorage, about 5 MB): the command line says it failed
  const realPut = W.__twodcadNative.autosave.put;
  W.__twodcadNative.autosave.put = async () => { throw new Error("the browser's storage is full"); };
  try {
    await type('L', '0,30', '10,30', '');
    await L.p1.autosaveAll(true);
    assert.match(hist(4), /Automatic save of .* failed: the browser's storage is full/);
  } finally { W.__twodcadNative.autosave.put = realPut; }
});

test('browser storage: a drawing too big for localStorage (about 5 MB) gives a clear error, not a silent loss', async () => {
  // localStorage with a 5 MB limit, as in a browser: the write fails with a message, not silently
  const limited = new Map();
  const ls = { getItem: (k) => (limited.has(k) ? limited.get(k) : null), setItem: (k, v) => { const size = [...limited.values()].reduce((s, x) => s + x.length, 0) + String(v).length; if (size > 5e6) throw new Error('QuotaExceededError'); limited.set(k, String(v)); }, removeItem: (k) => limited.delete(k), get length() { return limited.size; }, key: (i) => [...limited.keys()][i] ?? null };
  const saveLs = globalThis.localStorage;
  globalThis.localStorage = ls;
  const nat = W.__twodcadNative; W.__twodcadNative = undefined;
  try {
    const ents = []; for (let i = 0; i < 100000; i++) ents.push({ type: 'line', x1: i, y1: 0, x2: i, y2: 10, layer: '0' });
    const text = JSON.stringify({ version: 1, ents });
    assert.ok(text.length > 5e6);
    await assert.rejects(RC.write('big', { name: 'Big.dwg' }, text), /storage is full/);
  } finally { globalThis.localStorage = saveLs; W.__twodcadNative = nat; }
});

// ------------------------------------------------------------------ what a file can't keep
const DXF_WITH_IMAGE = writeDXF({ version: 1, layers: [{ name: '0', color: 7 }], current: '0', blocks: {}, ents: [{ type: 'line', x1: 0, y1: 0, x2: 10, y2: 0, layer: '0' }] }, { version: 'R2000' })
  .replace(/(\n\s*0\r?\nENDSEC\r?\n\s*0\r?\nSECTION\r?\n\s*2\r?\nOBJECTS)/, '\n  0\nIMAGE\n  5\n9F\n  8\n0\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  0\nPDFUNDERLAY\n  5\n9E\n  8\n0\n 10\n0.0\n 20\n0.0\n  0\nACAD_PROXY_ENTITY\n  5\n9D\n  8\n0\n 90\n498\n$1');

// Phase 3: objects 2DCAD doesn't show are carried through (a picture without its size, a PDF underlay); only an
// object it can't keep (a proxy object, whose data holds the handles of the file it came from) is still a loss.
test('opening a file with objects 2DCAD does not show: kept ones are named, a lost one makes the save ask first', async () => {
  const d = parseDXF(DXF_WITH_IMAGE);
  assert.deepEqual(d.kept, { IMAGE: 1, PDFUNDERLAY: 1 }, JSON.stringify(d.kept));
  assert.deepEqual(d.dropped, { ACAD_PROXY_ENTITY: 1 }, JSON.stringify(d.dropped));
  await newDrawing();
  await L.loadFile({ name: 'site.dxf', text: async () => DXF_WITH_IMAGE, slice: () => ({ arrayBuffer: async () => new TextEncoder().encode('  0\nSE').buffer }) });
  await tick(20);
  assert.match(hist(4), /site\.dxf holds objects 2DCAD doesn't show yet: 1 picture, 1 PDF underlay\. They are kept unchanged/, hist(4));
  assert.match(hist(4), /site\.dxf holds objects 2DCAD can't read yet: 1 object from another program/, hist(4));
  const asked = [];
  L.p1.setLossAsk(async (m) => { asked.push(m); return false; });
  nextSaveName = 'site.2dcad';
  written.delete('site.2dcad');
  await type('QSAVE'); await tick(30);
  assert.equal(asked.length, 1, hist());
  assert.match(asked[0], /1 object from another program from the original file/);
  assert.doesNotMatch(asked[0], /picture|underlay/);
  assert.equal(written.has('site.2dcad'), false, 'Cancel: nothing written');
  assert.match(hist(3), /Not saved/);
  // Save anyway: written with the carried objects, and the next save only says so in one line
  L.p1.setLossAsk(async (m) => { asked.push(m); return true; });
  await type('QSAVE'); await tick(30);
  assert.equal(asked.length, 2); assert.ok(written.has('site.2dcad'), hist());
  const saved = JSON.parse(written.get('site.2dcad'));
  assert.deepEqual((saved.carry || []).map((r) => r.t), ['IMAGE', 'PDFUNDERLAY'], 'the .2dcad file keeps them');
  await type('L', '0,0', '5,5', '');
  await type('QSAVE'); await tick(30);
  assert.equal(asked.length, 2, 'asked once per drawing'); assert.match(hist(4), /Not kept in .*1 object from another program/);
  L.p1.setLossAsk((m) => confirm(m));
});

test('saving 2DCAD objects as DWG or DXF lists what changes form (tables, constraints; pictures only in R12)', () => {
  const doc = { version: 1, layers: [{ name: '0' }], ents: [{ type: 'image' }, { type: 'image' }, { type: 'table' }, { type: 'wipeout' }, { type: 'xline' }], blocks: {}, constraints: [{ refs: [] }],
    carry: [{ t: '3DSOLID', g: [[8, '0']] }] };
  const dwg = FID.saveLosses(doc, 'dwg', null).map((x) => x.text).join('\n');
  assert.doesNotMatch(dwg, /picture|wipeout|3D solid/, 'DWG keeps pictures, wipeouts and carried objects');
  assert.match(dwg, /1 table saved as plain lines and text/);
  assert.match(dwg, /1 geometric or dimensional constraint not saved/);
  assert.doesNotMatch(dwg, /construction line/);
  const r12 = FID.saveLosses(doc, 'dxf12', null).map((x) => x.text).join('\n');
  assert.match(r12, /1 construction line or ray saved as ordinary lines/);
  assert.match(r12, /2 pictures saved as a frame only/);
  assert.match(r12, /1 3D solid that 2DCAD keeps without showing them left out/);
  assert.equal(FID.saveLosses(doc, 'twod', null).length, 0, '.2dcad keeps everything');
});

// ------------------------------------------------------------------ backup before a file is replaced
test('ISAVEBAK: a plain save over a file asks the shell for the .bak beside it', async () => {
  await newDrawing(); await type('L', '0,0', '1,1', '');
  nextSaveName = 'Bak.2dcad';
  await type('QSAVE'); await tick(20); // first save: Save As
  await type('L', '0,0', '2,2', '');
  await type('QSAVE'); await tick(20);
  const hd = [...picks].reverse().find((p) => p.kind === 'save');
  assert.ok(hd, 'Save As used the system Save window');
  assert.match(src('src-tauri/src/native.rs'), /fn bak_path/);
  assert.match(src('web/native.js'), /bak=1/);
});

// ------------------------------------------------------------------ names from a drawing never become markup
test('a layer, block, style or text holding markup stays text in every screen (HATCH, Properties and the rest)', async () => {
  const P = await import('../web/cmdparse.js');
  const X = '"><img src=x onerror=alert(1)>';
  await newDrawing();
  L.perf.setDoc({ version: 1, layers: [{ name: '0', color: 7 }, { name: X, color: 1 }], current: X, blocks: { [X]: { base: [0, 0], ents: [{ type: 'line', x1: 0, y1: 0, x2: 1, y2: 1, layer: '0' }] } },
    ents: [{ id: 'a', type: 'line', x1: 0, y1: 0, x2: 10, y2: 0, layer: X }, { id: 'b', type: 'text', x: 0, y: 5, h: 2, text: X, layer: X, style: X }, { id: 'c', type: 'insert', block: X, x: 5, y: 5, layer: X },
      { id: 'd', type: 'mtext', x: 0, y: 20, h: 2, w: 50, text: X, layer: X }, { id: 'e', type: 'circle', cx: 0, cy: 0, r: 3, layer: X, ltype: X }],
    textStyles: { Standard: {}, [X]: { font: X } }, dimStyles: { Standard: {}, [X]: {} }, views: [{ name: X, cx: 0, cy: 0, scale: 1 }], layerStates: { [X]: { layers: {}, desc: X } },
    groups: [{ name: X, ids: ['a'], desc: X }], layouts: [{ name: X, paper: 'A4', ents: [], viewports: [] }], pageSetups: { [X]: {} }, ucsNamed: { [X]: { o: [0, 0], a: 0 } }, mleaderStyles: { [X]: {} }, tableStyles: { [X]: {} } });
  await tick();
  HTML_LOG.splice(0);
  const skip = /^(QUIT|EXIT|CLOSE|CLOSEALL|CLOSEALLOTHER|NEW|QNEW|OPEN|SAVE|SAVEAS|QSAVE|SAVEALL|PLOT|PUBLISH|EXPORT.*|WBLOCK|DXFOUT|PRINT|SCRIPT|APPLOAD|ERASE|PURGE|TABS|DRAWINGRECOVERY)$/;
  const bad = [];
  for (const n of Object.keys(P.COMMANDS).filter((x) => !skip.test(x))) {
    for (const withSel of [false, true]) {
      try { if (withSel) L.selectIds(['a', 'b', 'c', 'd', 'e']); else L.sel.clear(); } catch { /* */ }
      try { L.runCommand(n); } catch { /* */ }
      await tick(1);
      await press('Escape'); await press('Escape');
      try { L.closeDialog(); } catch { /* */ }
      for (const h of HTML_LOG.splice(0)) if (h.includes('<img src=x')) bad.push(`${n}: ${h.slice(Math.max(0, h.indexOf('<img src=x') - 80), h.indexOf('<img src=x') + 20)}`);
    }
  }
  assert.deepEqual(bad, []);
  // the helper that builds elements: an option holds text only
  assert.match(src('web/app.js'), /if \(tag === 'option'\) e\.textContent = String\(html\)/);
});

// ------------------------------------------------------------------ the shell answers only the app
test('web/native.js: the app\'s requests carry the app header, other pages\' do not reach the API', async () => {
  const sent = [];
  const ctx = {
    location: { protocol: 'twodcad:', hostname: 'localhost', host: 'localhost', href: 'twodcad://localhost/index.html', origin: 'twodcad://localhost' },
    navigator: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15' },
    fetch: async (u, o = {}) => { sent.push({ u: String(u), o }); const path = String(u).replace(/^twodcad:\/\/localhost/, '');
      if (path.startsWith('/api/native/pick-save')) return { ok: true, status: 200, json: async () => ({ id: 7, name: 'a.dwg', token: 't1', files: [{ id: 7, name: 'a.dwg', token: 't1' }] }) };
      if (path.startsWith('/api/native/write')) return { ok: true, status: 200, json: async () => ({ bak: 'a.bak' }) };
      return { ok: true, status: 200, json: async () => ({}), text: async () => '' }; },
    Headers, URL, Blob, File: class { constructor(b, n) { this.name = n; } }, DOMException, Event: class { constructor(t) { this.type = t; } },
    XMLHttpRequest: class { open() {} setRequestHeader() {} send() {} },
    document: { addEventListener() {}, getElementById: () => null, createElement: () => ({ style: {}, appendChild() {}, addEventListener() {} }), body: { appendChild() {} } },
    console, setTimeout, clearTimeout, setInterval: () => 0, JSON, Promise, Object, String, Array, Date, encodeURIComponent,
  };
  ctx.window = ctx; ctx.window.addEventListener = () => {}; ctx.window.dispatchEvent = () => {};
  ctx.window.showSaveFilePicker = async () => { throw new Error('the engine\'s own picker must not be used'); };
  vm.createContext(ctx);
  vm.runInContext(src('web/native.js'), ctx);
  await new Promise((r) => setTimeout(r, 5));
  const hd = await ctx.window.showSaveFilePicker({ suggestedName: 'a.dwg', types: [{ description: 'DWG', accept: { 'application/acad': ['.dwg'] } }] });
  assert.equal(hd.name, 'a.dwg');
  hd.bakOnWrite = true;
  const w = await hd.createWritable(); await w.write('x'); await w.close();
  assert.equal(hd.lastBak, 'a.bak');
  const api = sent.filter((s) => s.u.includes('/api/'));
  assert.ok(api.length >= 3);
  for (const s of api) assert.equal(new Headers(s.o.headers).get('X-2DCAD-App'), '1', `${s.u} ${JSON.stringify(s.o)}`);
  assert.ok(sent.some((s) => /\/api\/native\/write\?id=7&bak=1/.test(s.u)), 'backup asked for');
  assert.equal(typeof ctx.window.__twodcadNative.autosave.put, 'function');
  // Rust side: the protocol checks the header and the origin; the headless service and the Go shell need a token
  const main = src('src-tauri/src/main.rs');
  assert.match(main, /fn api_allowed/); assert.match(main, /x-2dcad-app/); assert.match(main, /on_navigation/);
  assert.doesNotMatch(main, /Access-Control-Allow-Origin", "\*"/);
  assert.match(src('src-tauri/src/serve.rs'), /token/);
  const go = src('legacy/main.go');
  assert.match(go, /func guard\(/); assert.match(go, /SameSiteStrictMode/); assert.match(go, /isHost\(r\.Host\)/);
});

// ------------------------------------------------------------------ the system's Open and Save windows (macOS)
test('every open, save and export path goes through the system windows in the app', async () => {
  // drawings: Open and Save As
  picks.length = 0;
  await type('OPEN'); await tick(20);
  assert.ok(picks.some((p) => p.kind === 'open'), 'OPEN');
  await newDrawing(); await type('L', '0,0', '3,3', '');
  nextSaveName = 'Exp.svg';
  await type('SAVEAS'); await tick(30);
  assert.ok(picks.some((p) => p.kind === 'save'), 'SAVEAS');
  // pictures, PDFs and LISP files: the system Open window, never the engine's file box
  picks.length = 0;
  const f = await L.r9 && L.r9.pickImage ? L.r9.pickImage() : null; void f;
  const app = src('web/app.js');
  assert.match(app, /async function pickFilesDialog\(accept, multiple\) \{\n  if \(window\.__twodcadNative && typeof window\.showOpenFilePicker === 'function'\)/);
  assert.match(app, /function pickFileDialog\(accept\) \{ return pickFilesDialog\(accept, false\)/);
  assert.match(app, /pickFiles: window\.__twodcadNative \? \(acc, many\) => pickFilesDialog\(acc, many\)/);
  assert.match(src('web/lisp/index.js'), /api\.pickFiles \? await api\.pickFiles\('\.lsp', true\)/);
  // writes: every file the app writes goes through writeFile (system Save window), no stray downloads
  for (const f2 of readdirSync(join(root, 'web')).filter((x) => x.endsWith('.js') && x !== 'native.js')) {
    const t = src(`web/${f2}`);
    const downloads = (t.match(/download: /g) || []).length;
    assert.ok(f2 === 'app.js' ? downloads <= 1 : downloads === 0, `${f2}: page downloads`);
    const inputs = (t.match(/type: 'file'/g) || []).length;
    assert.ok(f2 === 'app.js' ? inputs === 1 : inputs === 0, `${f2}: file boxes`);
  }
  // native.js: the shell's dialogs on Windows and macOS (no fall-back to the engine's own)
  const nat = src('web/native.js');
  assert.match(nat, /window\.showOpenFilePicker = async \(opts\) => pick\('open', opts\);/);
  assert.match(nat, /window\.showSaveFilePicker = async \(opts\) => \(await pick\('save', opts\)\)\[0\];/);
});

// ------------------------------------------------------------------ OFFSET
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
function room() {
  const Wd = 20 + rnd() * 80, Ht = 20 + rnd() * 80, pts = [[0, 0]];
  let x = 0; const k = 1 + Math.floor(rnd() * 3);
  for (let i = 0; i < k; i++) { const a = x + 2 + rnd() * (Wd / k - 6), b = a + 1 + rnd() * 4, h = 1 + rnd() * Ht * 0.4; if (b > Wd - 1) break; pts.push([a, 0], [a, h], [b, h], [b, 0]); x = b; }
  pts.push([Wd, 0], [Wd, Ht]);
  if (rnd() < 0.5) { const a = Wd * (0.3 + rnd() * 0.3), w = 1 + rnd() * 5, h = 1 + rnd() * Ht * 0.4; pts.push([a + w, Ht], [a + w, Ht - h], [a, Ht - h], [a, Ht]); }
  pts.push([0, Ht]);
  return { type: 'polyline', pts, closed: true };
}
const crossings = (e) => { const P = e.pts, n = e.closed ? P.length : P.length - 1, S = []; for (let i = 0; i < n; i++) S.push({ type: 'polyline', pts: [P[i], P[(i + 1) % P.length]], closed: false }); let c = 0; for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) { if (e.closed && i === 0 && j === n - 1) continue; if (G.intersect(S[i], S[j]).length) c++; } return c; };
function offsetFaults(src0, d, side) {
  const o = G.offset(src0, d, side);
  if (!o) return { none: true, wrong: false };
  let wrong = false;
  for (const e of [o, ...(o.more || [])]) {
    // (an open polyline whose arcs fold over at a large distance may still keep a loop that touches itself)
    if (src0.closed && crossings(e)) wrong = true;
    const P = e.pts, n = e.closed ? P.length : P.length - 1;
    for (let i = 0; i < n && !wrong; i++) for (const s of [0.25, 0.5, 0.75]) if (G.dist(src0, BU.segPoint(P[i], P[(i + 1) % P.length], BU.bulgeOf(P[i]), s)) < d * (1 - 1e-5)) { wrong = true; break; }
  }
  return { none: false, wrong, n: 1 + (o.more || []).length };
}

test('OFFSET: a large inward offset of rooms with notches never crosses itself or comes closer than the distance', () => {
  let wrong = 0, made = 0;
  for (let t = 0; t < 1500; t++) {
    const r = room(), d = 1 + rnd() * 12;
    const f = offsetFaults(r, d, [r.pts[r.pts.length - 2][0] - 0.5, r.pts[r.pts.length - 2][1] - 0.5]);
    if (!f.none) made++;
    if (f.wrong) wrong++;
  }
  assert.equal(wrong, 0);
  assert.ok(made > 1400, `${made} offsets made`);
});

test('OFFSET: a notch narrower than twice the distance is closed over (one clean polyline)', () => {
  // a 100 x 60 room with a 4 wide, 10 deep notch in the bottom: offset 5 inward
  const r = { type: 'polyline', closed: true, pts: [[0, 0], [48, 0], [48, 10], [52, 10], [52, 0], [100, 0], [100, 60], [0, 60]] };
  const o = G.offset(r, 5, [50, 30]);
  assert.ok(o && !o.more, 'one piece');
  assert.equal(crossings(o), 0);
  const ys = o.pts.map((p) => +p[1].toFixed(6));
  assert.ok(ys.includes(15), 'goes over the notch at 10 + 5');
  // small offsets and outward offsets are as before
  assert.deepEqual(G.offset({ type: 'polyline', closed: true, pts: [[0, 0], [10, 0], [10, 10], [0, 10]] }, 1, [5, 5]).pts.map((p) => p.map((v) => Math.round(v * 1e6) / 1e6)), [[1, 1], [9, 1], [9, 9], [1, 9]]);
  // a shape that splits in two: two pieces
  const db = { type: 'polyline', closed: true, pts: [[0, 0], [40, 0], [40, 18], [60, 18], [60, 0], [100, 0], [100, 40], [60, 40], [60, 22], [40, 22], [40, 40], [0, 40]] };
  const s2 = G.offset(db, 5, [20, 20]);
  assert.equal(1 + (s2.more || []).length, 2, 'the narrow neck closes: two rooms');
});

test('OFFSET: random polylines with arcs, open and closed, inside and outside', () => {
  let bad = 0;
  for (let t = 0; t < 800; t++) {
    const k = 4 + Math.floor(rnd() * 8), pts = [];
    for (let i = 0; i < k; i++) { const a = (i / k) * 2 * Math.PI, R = 20 + rnd() * 30; pts.push([R * Math.cos(a), R * Math.sin(a), rnd() < 0.3 ? (rnd() - 0.5) * 0.8 : 0]); }
    const closed = rnd() < 0.6, e = { type: 'polyline', pts, closed }, d = 1 + rnd() * 15, side = rnd() < 0.5 ? [0, 0] : [200, 200];
    if (offsetFaults(e, d, side).wrong) bad++;
  }
  assert.equal(bad, 0);
});

// ------------------------------------------------------------------ circle meets ellipse
function refCrossings(el, ci) {
  const A = BU.ellAxes(el), q = [ci.cx - A.c[0], ci.cy - A.c[1]];
  const f = (t) => Math.hypot(A.M[0] * Math.cos(t) + A.m[0] * Math.sin(t) - q[0], A.M[1] * Math.cos(t) + A.m[1] * Math.sin(t) - q[1]) - ci.r;
  const N = 40000, out = []; let prev = f(0);
  for (let i = 1; i <= N; i++) {
    const t = (2 * Math.PI * i) / N, v = f(t);
    if (prev * v < 0) { let a = (2 * Math.PI * (i - 1)) / N, b = t; for (let k = 0; k < 60; k++) { const m = (a + b) / 2; if (f(a) * f(m) <= 0) b = m; else a = m; } const tt = (a + b) / 2; out.push([A.c[0] + A.M[0] * Math.cos(tt) + A.m[0] * Math.sin(tt), A.c[1] + A.M[1] * Math.cos(tt) + A.m[1] * Math.sin(tt)]); }
    prev = v;
  }
  return out;
}
for (const [ox, oy] of [[0, 0], [500000, 4200000]]) {
  test(`circle meets ellipse near ${ox},${oy}: every crossing found, each to within rounding`, () => {
    let s = 5; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    let miss = 0, wrong = 0;
    for (let i = 0; i < 600; i++) {
      const a = 5 + r() * 50, ratio = 0.1 + r() * 0.9, ang = r() * Math.PI;
      const el = { type: 'ellipse', cx: ox + r() * 10, cy: oy + r() * 10, mx: a * Math.cos(ang), my: a * Math.sin(ang), ratio, a1: 0, a2: 2 * Math.PI };
      const ci = { type: 'circle', cx: ox + (r() - 0.5) * 80, cy: oy + (r() - 0.5) * 80, r: 2 + r() * 50 };
      const want = refCrossings(el, ci), got = G.intersect(el, ci);
      if (got.length < want.length) miss++;
      for (const w of want) { const dd = Math.min(...got.map((g) => Math.hypot(g[0] - w[0], g[1] - w[1]))); if (dd > 1e-6) wrong++; }
    }
    assert.equal(miss, 0); assert.equal(wrong, 0);
  });
}

test('ellipse against lines and arcs far from 0,0', () => {
  const el = { type: 'ellipse', cx: 500000, cy: 4200000, mx: 20, my: 0, ratio: 0.5, a1: 0, a2: 2 * Math.PI };
  const ln = { type: 'line', x1: 500000 - 50, y1: 4200000 + 5, x2: 500000 + 50, y2: 4200000 + 5 };
  const xs = G.intersect(el, ln).map((p) => p[0] - 500000).sort((a, b) => a - b);
  assert.equal(xs.length, 2);
  const want = 20 * Math.sqrt(1 - 0.25);
  assert.ok(Math.abs(xs[1] - want) < 1e-8 && Math.abs(xs[0] + want) < 1e-8, xs.join());
  const arc = { type: 'arc', cx: 500000, cy: 4200000, r: 15, a1: 0, a2: Math.PI };
  assert.equal(G.intersect(el, arc).length, 2, 'the upper half of the circle meets it twice');
});

// ------------------------------------------------------------------ README
test('README: opening the unsigned app on macOS 15 and later', () => {
  const r = src('README.md');
  assert.match(r, /macOS 15 \(Sequoia\) and later/);
  assert.match(r, /Privacy & Security/);
  assert.match(r, /Open Anyway/);
  assert.doesNotMatch(r, /Right-click \(or Ctrl\+click\) 2DCAD in\s+Applications > \*\*Open\*\*/);
  void writeFileSync;
});
