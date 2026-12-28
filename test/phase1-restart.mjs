// Helper for test/phase1.test.mjs: one run of the app window whose automatic saves go to files in a folder (as
// the desktop shell keeps them). "write": three drawings get changes, the automatic save runs, then the process
// ends at once (no closing, no saving: a forced quit). "recover": a new run finds and recovers them.
//   node test/phase1-restart.mjs write|recover <folder>
import { readFileSync, writeFileSync, readdirSync, unlinkSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const [mode, dir] = process.argv.slice(2);
if (!mode) { console.log('phase1-restart: a helper for phase1.test.mjs'); process.exit(0); }
globalThis.__p1dir = dir;
const { boot, type, tick } = await import('./phase1-dom.mjs');
globalThis.window.__twodcadNative = {
  autosave: {
    list: async () => readdirSync(dir).filter((f) => f.endsWith('.meta.json')).map((f) => ({ key: f.slice(0, -10), meta: JSON.parse(readFileSync(join(dir, f), 'utf8')) })),
    get: async (key) => (existsSync(join(dir, `${key}.json`)) ? readFileSync(join(dir, `${key}.json`), 'utf8') : null),
    put: async (key, meta, text) => { writeFileSync(join(dir, `${key}.json`), text); writeFileSync(join(dir, `${key}.meta.json`), JSON.stringify(meta)); },
    del: async (key) => { for (const f of [`${key}.json`, `${key}.meta.json`]) if (existsSync(join(dir, f))) unlinkSync(join(dir, f)); },
  },
};
const L = await boot();
await tick(20);
if (mode === 'write') {
  await type('L', '0,0', '11,0', '');
  L.tabs.new(); await tick(); await type('C', '5,5', '3.5');
  L.tabs.new(); await tick(); await type('REC', '0,0', '21,13');
  const n = await L.p1.autosaveAll(true);
  console.log(`wrote ${n}`);
  process.exit(0); // forced quit: nothing is closed or cleaned up
}
if (mode === 'recover') {
  const RC = await import('../web/recovery.js');
  const found = await RC.leftOver();
  console.log(`found ${found.length}`);
  const before = L.tabs.list().length;
  const n = await L.app9.recover(found);
  console.log(`recovered ${n} (${L.tabs.list().length - before + 1} tabs)`);
  const docs = L.tabs.list().map((t, i) => (i === L.tabs.current ? L.doc : t.doc)).filter(Boolean);
  const has = (f) => docs.some((d) => (d.ents || []).some(f));
  const ok = has((e) => e.type === 'line' && Math.abs(e.x2 - 11) < 1e-9) && has((e) => e.type === 'circle' && Math.abs(e.r - 3.5) < 1e-9) && has((e) => e.type === 'polyline' && e.pts.some((p) => Math.abs(p[0] - 21) < 1e-9));
  console.log(ok ? 'contents ok' : `contents wrong: ${JSON.stringify(docs.map((d) => d.ents.map((e) => e.type)))}`);
  process.exit(0);
}
