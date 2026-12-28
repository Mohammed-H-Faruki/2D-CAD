// Robustness: every command in cmdparse's table gets random points, Enter, keywords and Esc for a few steps.
// Afterwards nothing may have thrown, no command may still be running, the drawing must be valid, and one UNDO
// must take the drawing back to how it was before the command (no half-made objects left behind).
// Run: node test/fuzz.test.mjs [seed]
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, type, tick, press } from './r9-dom.mjs';
import { COMMANDS } from '../web/cmdparse.js';

globalThis.confirm = () => true;
globalThis.alert = () => {};
const L = await boot();
const errors = [];
const origErr = console.error, origWarn = console.warn;
console.error = (...a) => { errors.push(a.map((x) => (x && x.stack) || String(x)).join(' ')); };
console.warn = () => {};

// file, print and window commands wait on dialogs / pickers that a test cannot answer
const SKIP = new Set(['NEW', 'QNEW', 'OPEN', 'SAVE', 'SAVEAS', 'CLOSE', 'EXPORTDXF', 'EXPORTDWG', 'EXPORTSVG', 'EXPORTPDF', 'PRINT']);
// commands whose effect is not a drawing edit (the undo machinery itself, display toggles kept in the file)
const NO_UNDO_CHECK = new Set(['UNDO', 'REDO', 'LWDISPLAY']);

let seed = +(process.argv[2] || 20261226);
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const pick = (a) => a[Math.floor(rnd() * a.length)];

const base = () => ({
  version: 1,
  layers: [{ name: '0', color: 7, visible: true, locked: false }, { name: 'A', color: 1, visible: true, locked: false }],
  current: '0',
  blocks: { B: { base: [0, 0], ents: [{ type: 'line', layer: '0', color: 256, x1: 0, y1: 0, x2: 10, y2: 10 }, { type: 'circle', layer: '0', color: 256, cx: 5, cy: 5, r: 3 }] } },
  ents: [
    { id: 'l1', type: 'line', layer: '0', color: 256, x1: 0, y1: 0, x2: 100, y2: 0 },
    { id: 'l2', type: 'line', layer: 'A', color: 256, x1: 100, y1: 0, x2: 100, y2: 80 },
    { id: 'l3', type: 'line', layer: '0', color: 256, x1: 0, y1: 80, x2: 100, y2: 80 },
    { id: 'c1', type: 'circle', layer: '0', color: 256, cx: 150, cy: 40, r: 20 },
    { id: 'a1', type: 'arc', layer: '0', color: 256, cx: 50, cy: 40, r: 15, a1: 0, a2: 2 },
    { id: 'p1', type: 'polyline', layer: '0', color: 256, closed: true, pts: [[10, 10], [40, 10], [40, 30], [10, 30]] },
    { id: 't1', type: 'text', layer: '0', color: 256, x: 60, y: 60, h: 5, rot: 0, text: 'Note', align: 'left' },
    { id: 'd1', type: 'dim', layer: '0', color: 256, kind: 'linear', p1: [0, 0], p2: [100, 0], p3: [50, -15] },
    { id: 'h1', type: 'hatch', layer: '0', color: 256, pattern: 'ANSI31', scale: 1, angle: 0, loops: [[[10, 10], [40, 10], [40, 30], [10, 30]]] },
    { id: 'i1', type: 'insert', layer: '0', color: 256, block: 'B', x: 120, y: 90, sx: 1, sy: 1, rot: 0 },
  ],
});
const POINTS = ['0,0', '100,0', '50,0', '100,80', '150,40', '170,40', '50,55', '25,10', '40,20', '62,61', '50,-15', '125,95', '200,120', '-30,-20', '75,40', '@20,0', '@10<45'];
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => [k, sorted(v[k])])) : v);
// switching between model and layouts is navigation, not an edit (it has no undo step of its own)
const snap = () => JSON.stringify(sorted({ ...L.canonical(), activeSpace: undefined, activeVp: undefined }));

function checkDoc(where) {
  const d = L.canonical();
  const lists = [d.ents, ...(d.layouts || []).map((l) => l.ents || []), ...Object.values(d.blocks || {}).map((b) => b.ents || [])];
  const ids = new Set();
  const layers = new Set(d.layers.map((l) => l.name));
  for (const list of lists) for (const e of list) {
    assert.ok(e && typeof e.type === 'string', `${where}: object without a type`);
    if (list === d.ents || (d.layouts || []).some((l) => l.ents === list)) {
      assert.ok(e.id != null && !ids.has(e.id), `${where}: missing or repeated id ${e.id}`);
      ids.add(e.id);
      assert.ok(layers.has(e.layer), `${where}: ${e.type} on unknown layer "${e.layer}"`);
    }
    const walk = (v, path) => {
      if (typeof v === 'number') assert.ok(Number.isFinite(v), `${where}: ${e.type}.${path} is ${v}`);
      else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
      else if (v && typeof v === 'object') for (const k of Object.keys(v)) walk(v[k], `${path}.${k}`);
    };
    walk(e, '');
  }
}
const kwsOf = (p) => { const m = /\[([^\]]+)\]/.exec(p || ''); return m ? m[1].split('/').map((s) => s.trim()).filter((s) => s && s !== '?') : []; };

test('every command survives random input and Esc, and undoes in one step', async () => {
  const names = Object.keys(COMMANDS).filter((n) => !SKIP.has(n));
  const problems = [];
  let mutated = 0, runs = 0;
  for (const name of names) {
    for (let round = 0; round < 3; round++) {
      L.perf.setDoc(base()); L.view.fit([-40, -40, 220, 140]); await tick(); await tick();
      const s0 = snap();
      const e0 = errors.length;
      const steps = [];
      await type(name); steps.push(name);
      const n = 2 + Math.floor(rnd() * 9);
      for (let i = 0; i < n && L.running; i++) {
        const r = rnd(), kws = kwsOf(L.prompt);
        let x;
        if (r < 0.08) { steps.push('Esc'); await press('Escape'); break; }
        if (r < 0.25) x = '';
        else if (r < 0.40 && kws.length) x = pick(kws);
        else if (r < 0.47) x = String(Math.round(rnd() * 40) + 1);
        else if (r < 0.52) x = 'all';
        else x = pick(POINTS);
        steps.push(JSON.stringify(x)); await type(x);
      }
      if (L.running) { await press('Escape'); steps.push('Esc'); }
      if (L.running) await press('Escape');
      try { L.closeDialog(); } catch { /* none open */ }
      await tick();
      const tag = `${name} [${steps.join(' ')}]`; runs++;
      if (process.env.FUZZ_VERBOSE) origErr(tag);
      try {
        assert.equal(L.running, null, `${tag}: still running`);
        assert.deepEqual(errors.slice(e0), [], `${tag}: threw`);
        checkDoc(tag);
        assert.equal(L.perf.checkIndex(), '', `${tag}: spatial index out of step`);
        if (snap() !== s0) mutated++;
        if (!NO_UNDO_CHECK.has(name) && snap() !== s0) {
          await type('U'); await tick();
          assert.ok(snap() === s0, `${tag}: one UNDO does not restore the drawing`);
          assert.equal(L.perf.checkIndex(), '', `${tag}: spatial index out of step after UNDO`);
        }
      } catch (er) { problems.push(er.message.split('\n')[0]); }
    }
  }
  origErr(`fuzz: ${runs} runs, ${mutated} changed the drawing, ${problems.length} problem(s)`);
  assert.deepEqual(problems, []);
});
process.on('exit', () => { console.error = origErr; console.warn = origWarn; });
