// Large-drawing benchmark: node test/bench.mjs [entityCount]
// Builds a doc with ~200k mixed entities + 2k inserts of 50 blocks, then times DXF I/O, zoom extents,
// snapping, picking, window/crossing selection, hatch boundary pick, a full redraw, and the undo snapshot.
import { boot, tick } from './r9-dom.mjs';
import { bigDoc } from './bench-doc.mjs';

const N = +(process.argv[2] || 200000);
// a plain 2D context: no-op methods, counts calls (cheaper and steadier than the harness's Proxy)
const calls = { n: 0 };
const noop = () => { calls.n++; };
const plainCtx = { measureText: () => ({ width: 10 }), createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }), createPattern: () => null, getImageData: () => ({ data: [] }) };
for (const k of ['save', 'restore', 'beginPath', 'closePath', 'moveTo', 'lineTo', 'arc', 'ellipse', 'rect', 'fill', 'stroke', 'fillRect', 'strokeRect', 'clearRect', 'fillText', 'strokeText', 'setLineDash', 'setTransform', 'transform', 'translate', 'rotate', 'scale', 'clip', 'drawImage', 'bezierCurveTo', 'quadraticCurveTo', 'putImageData', 'resetTransform']) plainCtx[k] = noop;
document.querySelector('#cv').getContext = () => plainCtx;

const now = () => performance.now();
function time(label, f, reps = 5) {
  const ts = []; let r;
  for (let i = 0; i < reps; i++) { const t = now(); r = f(); ts.push(now() - t); }
  ts.sort((a, b) => a - b);
  const med = ts[Math.floor(ts.length / 2)];
  out.push([label, med, ts[0]]);
  return r;
}
// async steps: time spent in the app's own code, without the harness's waits between inputs
async function timeA(label, f) { const r = await f(); out.push([label, r, r]); return r; }
async function inputs(...xs) { let busy = 0; for (const x of xs) { const t = now(); L.submitInput(x); await tick(); busy += Math.max(0, now() - t - 5); } return busy; } // tick = 5 ms timer; redraws run inside it
const out = [];

const L = await boot();
const P = L.perf;
const DXF = await import('../web/dxf.js');
const d0 = time('generate doc', () => bigDoc(N), 1);
P.setDoc(d0);
console.log(`entities: ${L.doc.ents.length}, blocks: ${Object.keys(L.doc.blocks).length}`);
if (!process.env.BENCH_NO_DXF) {
  const text = time('writeDXF R2000', () => DXF.writeDXF(L.canonical(), { version: 'R2000' }), 1);
  console.log(`DXF size: ${(text.length / 1e6).toFixed(1)} MB`);
  const parsed = time('parseDXF', () => DXF.parseDXF(text), 1);
  console.log(`parsed entities: ${parsed.ents.length}`);
}
P.resetCaches();
time('zoom extents (cold)', () => { P.resetCaches(); L.zoomExtents(); }, 1);
time('zoom extents (warm)', () => L.zoomExtents(), 3);
time('spatial index build', () => { P.resetCaches(); P.pickAt([1, 1]); }, 1);

time('redraw, zoomed out', () => P.drawBase(), 3);
L.view.cx = 2600; L.view.cy = 2100; L.view.scale = 0.15; // ~5 m x 4 m window of the plan
time('redraw, zoomed in', () => P.drawBase(), 3);
const onEdge = [100.5, 2100];
console.log('snap found:', !!P.findSnap(onEdge), ' pick found:', !!P.pickAt(onEdge));
time('snap search at a point', () => P.findSnap(onEdge), 20);
time('pick at a point', () => P.pickAt(onEdge), 20);
time('window selection (small)', () => P.boxSelect([0, 0], [6000, 5000], 'window'), 5);
time('crossing selection (small)', () => P.boxSelect([6000, 5000], [0, 0], 'crossing'), 5);
time('window selection (all)', () => P.boxSelect([-1e6, -1e6], [1e6, 1e6], 'window'), 1);
L.sel.clear();
time('undo snapshot (pushUndo)', () => P.pushUndo(), 3);
await timeA('hatch boundary pick', async () => {
  await inputs('HATCH');
  const dt = await inputs('2600,2100');
  await inputs('');
  return dt;
});
await timeA('move 1 object (whole command)', () => inputs('M', '100.5,2100', '', '0,0', '10,0'));
await timeA('undo of that move', () => inputs('U'));
await timeA('redo', () => inputs('REDO'));
await timeA('erase 1 object', () => inputs('E', '100.5,2100', ''));
await timeA('undo of the erase', () => inputs('U'));

const w = Math.max(...out.map((o) => o[0].length));
for (const [k, med, min] of out) console.log(`${k.padEnd(w)}  ${med.toFixed(2).padStart(9)} ms   (min ${min.toFixed(2)})`);
console.log(`canvas calls in last redraw-ish window: ${calls.n}`);
process.exit(0);
