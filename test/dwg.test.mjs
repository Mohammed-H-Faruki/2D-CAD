// node test/dwg.test.mjs — DWG open/save through the desktop shell's /api/dwg endpoints and GNU LibreDWG.
// Runs the Tauri shell headless (`2DCAD --serve`, built with `cargo build` in src-tauri), else the
// legacy Go shell (legacy/build.sh); needs a native converter build (tools/build-libredwg.sh native),
// otherwise it reports SKIP.
//   TWODCAD_EXE        the shell to test (default src-tauri/target/{release,debug}/twodcad, then legacy Go)
//   TWODCAD_SHELL=go   test the legacy Go shell even when a Tauri build is there
//   TWODCAD_TOOLS      folder with dwgconv (default tools/libredwg-build/native)
//   LIBREDWG_TESTDATA  LibreDWG's test/test-data folder (default ../libredwg/test/test-data next to this repository)
//   DWG_RESULTS        if set, write a Markdown results table to this file
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawn, execFileSync } from 'node:child_process';
import { dirname, join, basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { parseDXF, writeDXF } from '../web/dxf.js';
import { sampleDoc } from './sample2000.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tools = resolve(process.env.TWODCAD_TOOLS || join(root, 'tools/libredwg-build/native'));
const data = process.env.LIBREDWG_TESTDATA || new URL('../../libredwg/test/test-data', import.meta.url).pathname;
const skip = (why) => { console.log('dwg: SKIP (' + why + ')'); process.exit(0); };
if (!existsSync(join(tools, 'dwgconv')) && !existsSync(join(tools, 'dwg2dxf'))) skip('no converter in ' + tools);
const work = mkdtempSync(join(tmpdir(), '2dcad-dwgtest-'));
process.on('exit', () => { try { rmSync(work, { recursive: true, force: true }); } catch (_) {} });
const bin = (n) => (process.platform === 'win32' ? n + '.exe' : n);
let exe = process.env.TWODCAD_SHELL === 'go' ? '' : (process.env.TWODCAD_EXE && resolve(process.env.TWODCAD_EXE)) || ['release', 'debug'].flatMap((m) => ['twodcad', '2DCAD'].map((n) => join(root, 'src-tauri/target', m, bin(n)))).find((f) => existsSync(f));
let args = ['--serve', '--port', '0'];
if (!exe) { // legacy Go shell
  exe = join(work, '2dcad'); args = ['--no-browser', '--port', '0'];
  try { execFileSync('sh', [join(root, 'legacy/build.sh'), exe], { cwd: root, stdio: 'pipe' }); } catch (e) { skip('no Tauri build and the Go build failed: ' + String(e.stderr || e.message).slice(0, 200)); }
}
console.log('dwg: testing ' + exe);

let fails = 0, passes = 0;
const ok = (cond, msg) => { if (cond) passes++; else { fails++; console.error('FAIL:', msg); } };
const count = (d) => { const c = {}; for (const e of d.ents) c[e.type] = (c[e.type] || 0) + 1; return c; };

let tokenNow = ''; // the running service's token (each start prints a new one)
function start(env) {
  return new Promise((res, rej) => {
    const p = spawn(exe, args, { cwd: work, env: { ...process.env, ...env } });
    let buf = '';
    const t = setTimeout(() => rej(new Error('server did not start: ' + buf)), 10000);
    p.stderr.on('data', (d) => { buf += d; const m = /running at (http:\/\/[^\s]+)(?: token ([0-9a-f]+))?/.exec(buf); if (m && /\n/.test(buf.slice(m.index))) { clearTimeout(t); tokenNow = m[2] || ''; res({ p, url: m[1].replace(/\/$/, ''), token: m[2] || '' }); } });
    p.on('exit', (c) => rej(new Error('server exited ' + c + ': ' + buf)));
  });
}

const VER = { R14: 'AC1014', R2000: 'AC1015', R2004: 'AC1018', R2007: 'AC1021', R2010: 'AC1024', R2013: 'AC1027', R2018: 'AC1032' };
const rows = [];
const { p, url, token } = await start({ TWODCAD_TOOLS: tools });
// the service answers /api/* only with the token it printed (other web sites can't use it)
{
  const deny = await fetch(url + '/api/dwg/status');
  ok(deny.status === 403, 'no token: 403, got ' + deny.status);
  const real = globalThis.fetch;
  globalThis.fetch = (u, o = {}) => real(u, { ...o, headers: { ...(o.headers || {}), 'X-2DCAD-Token': tokenNow } });
  const other = await fetch(url + '/api/dwg/status', { headers: { Origin: 'https://evil.example' } });
  ok(other.status === 403, 'another web site: 403, got ' + other.status);
}
try {
  const st = await (await fetch(url + '/api/dwg/status')).json();
  ok(st.available && st.read && st.write && /LibreDWG|dwg2dxf/i.test(st.engine + st.version), 'status ' + JSON.stringify(st));
  ok(st.saveVersions.map((v) => v.name).join() === 'R2018,R2013,R2010,R2007,R2004,R2000,R14', 'save versions');

  // ---- open LibreDWG's own sample drawings
  const files = existsSync(data) ? readdirSync(data).filter((f) => f.endsWith('.dwg')).map((f) => join(data, f)) : [];
  for (const sub of ['r14', 'r13']) if (existsSync(join(data, sub))) for (const f of readdirSync(join(data, sub))) if (f.endsWith('.dwg')) files.push(join(data, sub, f));
  if (!files.length) console.log('dwg: no LibreDWG test data, open tests skipped');
  for (const f of files) {
    const bytes = readFileSync(f);
    const t0 = Date.now();
    const r = await fetch(url + '/api/dwg/open', { method: 'POST', body: bytes });
    let d = null, err = '';
    if (r.ok) { try { d = parseDXF(await r.text()); } catch (e) { err = e.message; } } else err = (await r.json()).error;
    ok(d && d.ents.length > 0, `open ${basename(f)}: ${err}`);
    rows.push({ what: 'open', file: basename(f), ver: bytes.subarray(0, 6).toString(), ok: !!(d && d.ents.length), ents: d ? d.ents.length : 0,
      blocks: d ? Object.keys(d.blocks).length : 0, layouts: d && d.layouts ? d.layouts.length : 0, ms: Date.now() - t0, note: d ? JSON.stringify(count(d)) : err });
  }

  // ---- save our drawing in every version and open the result again
  const doc = sampleDoc();
  const want = count(parseDXF(writeDXF(doc, { version: 'R2000' })));
  for (const flavour of ['R2000', 'R12']) {
    const dxf = writeDXF(doc, flavour === 'R12' ? undefined : { version: 'R2000' });
    for (const v of Object.keys(VER)) {
      if (flavour === 'R12' && v !== 'R2018' && v !== 'R2000') continue;
      const t0 = Date.now();
      const r = await fetch(url + '/api/dwg/save?version=' + v, { method: 'POST', body: dxf });
      const b = Buffer.from(await r.arrayBuffer());
      const sig = b.subarray(0, 6).toString();
      ok(r.ok && sig === VER[v], `save ${flavour}->${v}: status ${r.status} sig ${sig} ${r.ok ? '' : b.toString().slice(0, 200)}`);
      let d = null, err = '';
      if (r.ok) {
        const r2 = await fetch(url + '/api/dwg/open', { method: 'POST', body: b });
        if (r2.ok) { try { d = parseDXF(await r2.text()); } catch (e) { err = e.message; } } else err = (await r2.json()).error;
      }
      const got = d ? count(d) : {};
      const same = d && Object.keys(want).every((k) => got[k] === want[k]);
      ok(d && d.ents.length > 0, `reopen ${flavour}->${v}: ${err}`);
      const lost = d ? Object.keys(want).filter((k) => got[k] !== want[k]).map((k) => `${k} ${got[k] || 0}/${want[k]}`).join(', ') : err;
      const extra = [];
      if (d) {
        const L = d.ents.find((e) => e.type === 'line');
        if (v !== 'R14' && flavour === 'R2000') { ok(L && L.lw === 70, `${v}: lineweight kept`); if (!(L && L.lw === 70)) extra.push('lineweight lost'); }
        const h = d.ents.find((e) => e.type === 'hatch' && e.pattern === 'ANSI31');
        if (!h) extra.push('ANSI31 hatch missing');
        if (flavour === 'R2000') {
          const ds = d.dimStyles && d.dimStyles.Arch;
          const good = ds && ds.unit === 'architectural' && ds.arrowType === 'open';
          ok(ds && (good || v === 'R14'), `${v}: dim style kept ${JSON.stringify(ds)}`);
          if (!ds) extra.push('dim style Arch lost');
          else if (!good) extra.push('dim style unit/arrow block not kept (R14 has no DIMLUNIT/DIMBLK handle)');
        }
        const t = d.ents.find((e) => e.type === 'text');
        ok(t && t.text === 'Hello 45° Ω', `${v}: unicode text ${t && t.text}`);
        const nl = d.layouts ? d.layouts.length : 0;
        if (nl !== 2) extra.push(`layouts ${nl}/2`);
      }
      rows.push({ what: 'save', file: `sample (${flavour} DXF)`, ver: v, ok: !!(d && d.ents.length), ents: d ? d.ents.length : 0, blocks: d ? Object.keys(d.blocks).length : 0,
        layouts: d && d.layouts ? d.layouts.length : 0, ms: Date.now() - t0, note: same && !extra.length ? 'all entities back' : [lost, ...extra].filter(Boolean).join('; ') });
    }
  }

  // ---- open a real drawing, save it as DWG again, open the result
  for (const f of ['example_2000.dwg', 'example_2018.dwg'].map((n) => join(data, n)).filter(existsSync)) {
    const d0 = parseDXF(await (await fetch(url + '/api/dwg/open', { method: 'POST', body: readFileSync(f) })).text());
    for (const v of ['R2000', 'R2018']) {
      const t0 = Date.now();
      const r = await fetch(url + '/api/dwg/save?version=' + v, { method: 'POST', body: writeDXF(d0, { version: 'R2000', dwg: true }) });
      const b = Buffer.from(await r.arrayBuffer());
      ok(r.ok && b.subarray(0, 6).toString() === VER[v], `resave ${basename(f)} as ${v}`);
      const r2 = r.ok ? await fetch(url + '/api/dwg/open', { method: 'POST', body: b }) : null;
      const d1 = r2 && r2.ok ? parseDXF(await r2.text()) : null;
      // tables go to DWG as blocks of lines and text (the app says so before it saves)
      const asBlock = (x) => { if (x.table) { x.insert = (x.insert || 0) + x.table; delete x.table; } return x; };
      const a = asBlock(count(d0)), c = d1 ? asBlock(count(d1)) : {};
      const lost = Object.keys(a).filter((k) => a[k] !== c[k]).map((k) => `${k} ${c[k] || 0}/${a[k]}`).join(', ');
      ok(d1 && !lost, `resave ${basename(f)} ${v}: ${lost}`);
      rows.push({ what: 'open+save', file: basename(f), ver: v, ok: !!d1 && !lost, ents: d1 ? d1.ents.length : 0, blocks: d1 ? Object.keys(d1.blocks).length : 0,
        layouts: d1 && d1.layouts ? d1.layouts.length : 0, ms: Date.now() - t0, note: lost || 'all entities back' });
    }
  }

  // ---- errors
  let r = await fetch(url + '/api/dwg/open', { method: 'POST', body: 'not a drawing' });
  ok(r.status === 415 && (await r.json()).code === 'not_dwg', 'non-DWG refused');
  r = await fetch(url + '/api/dwg/open', { method: 'POST', body: '' });
  ok(r.status === 400 && (await r.json()).code === 'empty', 'empty refused');
  r = await fetch(url + '/api/dwg/save?version=R99', { method: 'POST', body: '0\nEOF\n' });
  ok(r.status === 400 && (await r.json()).code === 'bad_version', 'bad version refused');
  r = await fetch(url + '/api/dwg/open', { method: 'POST', body: Buffer.concat([Buffer.from('AC1015'), Buffer.alloc(2000, 7)]) });
  const j = r.ok ? null : await r.json();
  ok(!r.ok && j && j.code === 'convert_failed' && j.error, 'broken DWG gives a JSON error: ' + r.status);
  r = await fetch(url + '/api/dwg/open');
  ok(r.status === 405, 'GET open refused');
} finally { p.kill(); }

// ---- no converter installed (an app that carries its own converter, like the macOS .app with dwgconv
// beside it, still finds it: then there is nothing to check here)
{
  const { p: p2, url: u2 } = await start({ TWODCAD_TOOLS: join(work, 'no-such-tools') });
  try {
    const st = await (await fetch(u2 + '/api/dwg/status')).json();
    if (st.available) { console.log('dwg: the app carries its own converter; "no converter" checks skipped'); throw Object.assign(new Error('skip'), { skip: true }); }
    ok(st.available === false && st.message, 'status without converter');
    const r = await fetch(u2 + '/api/dwg/open', { method: 'POST', body: readFileSync(join(root, 'README.md')) });
    ok(r.status === 415 || r.status === 503, 'open without converter: ' + r.status);
    const r2 = await fetch(u2 + '/api/dwg/save?version=R2000', { method: 'POST', body: writeDXF(sampleDoc()) });
    const j2 = await r2.json();
    ok(r2.status === 503 && j2.code === 'no_converter', 'save without converter: ' + r2.status);
  } catch (e) { if (!e.skip) throw e; } finally { p2.kill(); }
}

if (process.env.DWG_RESULTS) {
  const md = ['| Test | File | DWG version | Result | Entities | Blocks | Layouts | ms | Notes |', '|---|---|---|---|---|---|---|---|---|',
    ...rows.map((x) => `| ${x.what} | ${x.file} | ${x.ver} | ${x.ok ? 'OK' : 'FAIL'} | ${x.ents} | ${x.blocks} | ${x.layouts} | ${x.ms} | ${String(x.note).replace(/\|/g, '/')} |`)];
  writeFileSync(process.env.DWG_RESULTS, md.join('\n') + '\n');
}
console.log(`dwg: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
