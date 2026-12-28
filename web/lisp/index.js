// 2DCAD LISP — the everyday add-on language for CAD (.lsp files) inside 2DCAD.
// installLisp(api) wires the interpreter into the app: C:NAME functions become typed commands, APPLOAD loads files
// (with a Startup Suite kept in the browser), and "(…)" or "!name" typed at the Command prompt is evaluated.
import { sym, Sym, Lambda, Subr, isStr, isNum, isInt, toPt, num } from './types.js';
import { Interp, installSpecial, SILENT } from './eval.js';
import { installCore, baseName } from './builtins.js';
import { installCad } from './cad.js';
import { makeHost } from './host.js';
import { show, openDepth } from './reader.js';
import { CMDS } from '../commands.js';
import * as P from '../cmdparse.js';

export const LISP_DESCS = {
  APPLOAD: 'Load LISP (.lsp) files and set up the Startup Suite',
  VLISP: 'About writing LISP programs for 2DCAD', VLIDE: 'About writing LISP programs for 2DCAD',
};
export const LISP_ALIASES = { AP: 'APPLOAD' };
const SUITE_KEY = '2dcad.lisp.suite', AUTO_KEY = '2dcad.lisp.suiteAuto';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const store = () => { try { return globalThis.localStorage || null; } catch { return null; } };

/** Text to hand to a prompt for a LISP value (full precision, points as x,y). */
export function asInput(v) {
  if (v === null || v === undefined || v === SILENT) return null;
  if (isStr(v)) return v;
  if (isInt(v)) return v.toString();
  if (isNum(v)) return String(v);
  const p = toPt(v); if (p) return `${p[0]},${p[1]}`;
  if (v instanceof Sym) return v.name;
  return show(v, false);
}

export function installLisp(api = {}) {
  const cmds = api.cmds || CMDS, descs = api.descs || P.COMMANDS, aliases = api.aliases || P.ALIASES;
  const echo = (t, cls) => { if (api.echo) api.echo(t, cls); };
  const I = new Interp();
  const hostApi = Object.create(api);
  if (!api.resolveCommand) hostApi.resolveCommand = (n) => P.resolveCommand(n);
  if (!api.commandFn) hostApi.commandFn = (n) => cmds[n] || null;
  hostApi.echo = (t) => echo(t);
  const H = makeHost(hostApi, I);
  I.host = { print: (l) => H.print(l), alert: (t) => H.alert(t), getVar: (n) => { const v = H.getvar(n); return v === null ? undefined : num(v); }, onDefun: (n) => onDefun(n), saveFile: api.saveFile };
  I.files = new Map();
  installSpecial(I); installCore(I); installCad(I, H);

  // ---------------------------------------------------------------- running LISP inside a command run
  let running = 0, partial = null, loadingFile = null;
  const lispCmds = new Set();
  async function runIn(c, body, { printResult = true } = {}) {
    const saved = { c: H.c, session: H.session };
    H.c = c; H.session = null; running++;
    try {
      const r = await I.top(async () => { const v = await body(); await H.finishCommands(); return v; });
      if (r.ok && printResult && r.value !== SILENT && r.value !== undefined) H.print(show(r.value, true));
      return r;
    } finally { H.c = saved.c; H.session = saved.session; running--; }
  }
  /** Run fn(c) as a quiet command run (so (command) and getpoint have somewhere to go); resolves when done. */
  function withRun(label, fn) {
    return new Promise((resolve) => {
      if (typeof api.startRun !== 'function') { Promise.resolve().then(() => fn(null)).then(resolve, () => resolve(undefined)); return; }
      // resolve once the run has closed, so a following run doesn't find this one still open
      const later = (v) => setTimeout(() => resolve(v), 0);
      api.startRun(label, async (c) => { try { later(await fn(c)); } catch (e) { later(undefined); throw e; } }, { quiet: true });
    });
  }

  function onDefun(name) {
    if (!/^C:./.test(name)) return;
    const cmd = name.slice(2).toUpperCase();
    const existing = P.resolveCommand(cmd);
    const builtin = (existing === cmd && !lispCmds.has(cmd)) || (api.commandFn && !lispCmds.has(cmd) && api.commandFn(cmd) && !cmds[cmd]);
    if (builtin) { H.print(`; ${name} is defined, but 2DCAD's own ${cmd} command keeps its name: run it with (${name.toLowerCase()})`); return; }
    lispCmds.add(cmd);
    descs[cmd] = `LISP command${loadingFile ? ` from ${loadingFile}` : ''}`;
    cmds[cmd] = async (c) => {
      const f = I.get(sym(name));
      if (!(f instanceof Lambda || f instanceof Subr || Array.isArray(f))) { c.msg(`${name} is no longer defined.`); return; }
      await runIn(c, () => I.apply(f, []));
    };
    if (loadingFile && newCmds) newCmds.push(cmd);
  }
  let newCmds = null;

  // ---------------------------------------------------------------- files
  async function evalFile(name, text) {
    const prev = loadingFile; loadingFile = name;
    try { return await I.evalText(text); } finally { loadingFile = prev; }
  }
  /** Load a .lsp text: keep it for (load)/(findfile), evaluate it, report the commands it adds. */
  async function loadText(name, text) {
    I.files.set(baseName(name), String(text));
    newCmds = [];
    const res = await withRun('LISP', (c) => runIn(c, () => evalFile(name, text), { printResult: false }));
    const added = newCmds; newCmds = null;
    const ok = !res || res.ok !== false;
    if (ok) echo(`${name} loaded.${added.length ? ` Commands: ${added.join(', ')}.` : ''}`, 'ok');
    else echo(`${name} stopped loading at an error.`, 'err');
    return { ok, commands: added };
  }
  H.load = async (name) => {
    const k = baseName(name), cand = [k, `${k}.lsp`];
    let key = cand.find((x) => I.files.has(x));
    if (!key) { const s = suiteList().find((f) => cand.includes(baseName(f.name))); if (s) { key = baseName(s.name); I.files.set(key, s.text); } }
    if (!key) return undefined;
    return evalFile(key, I.files.get(key));
  };

  // ---------------------------------------------------------------- Startup Suite
  function suiteList() { try { const v = JSON.parse((store() && store().getItem(SUITE_KEY)) || '[]'); return Array.isArray(v) ? v.filter((f) => f && f.name && typeof f.text === 'string') : []; } catch { return []; } }
  function suiteSave(list) { try { if (store()) store().setItem(SUITE_KEY, JSON.stringify(list)); return true; } catch { echo('The Startup Suite could not be saved (browser storage is full).', 'err'); return false; } }
  const suite = {
    list: suiteList,
    add(name, text) { const l = suiteList().filter((f) => baseName(f.name) !== baseName(name)); l.push({ name, text: String(text) }); return suiteSave(l); },
    remove(name) { suiteSave(suiteList().filter((f) => baseName(f.name) !== baseName(name))); },
    get auto() { try { return !store() || store().getItem(AUTO_KEY) !== '0'; } catch { return true; } },
    set auto(v) { try { if (store()) store().setItem(AUTO_KEY, v ? '1' : '0'); } catch { /* */ } },
  };
  async function loadSuite() { if (!suite.auto) return; for (const f of suiteList()) await loadText(f.name, f.text); }

  // ---------------------------------------------------------------- APPLOAD dialog
  const loadedNames = () => [...I.files.keys()];
  function applOadHtml() {
    const loaded = loadedNames();
    const sl = suiteList();
    return `<div class="card-head"><span>LISP Files</span><button class="mini" data-x>×</button></div>
      <div class="opt-note">Load .lsp files to add their commands. Compiled add-ons (ARX, .NET, VBA) can't run in 2DCAD.</div>
      <div class="row"><button class="btn primary" id="lspPick">Load Files…</button><input type="file" id="lspFile" accept=".lsp,.LSP" multiple hidden></div>
      <div class="opt-note"><b>Loaded in this session</b></div>
      <ul id="lspLoaded" class="lsp-list">${loaded.length ? loaded.map((n) => `<li>${esc(n)}</li>`).join('') : '<li class="dim">None yet</li>'}</ul>
      <div class="opt-note"><b>Startup Suite</b> — loaded every time 2DCAD starts (a copy of each file is kept in this browser)</div>
      <ul id="lspSuite" class="lsp-list">${sl.length ? sl.map((f) => `<li>${esc(f.name)} <button class="mini" data-rm="${esc(f.name)}" title="Remove from the Startup Suite">Remove</button></li>`).join('') : '<li class="dim">Empty</li>'}</ul>
      <div class="row"><button class="btn" id="lspAdd">Add to Suite…</button><input type="file" id="lspSuiteFile" accept=".lsp,.LSP" multiple hidden>
        <label><input type="checkbox" id="lspAuto"${suite.auto ? ' checked' : ''}> Load the suite at start</label></div>
      <div class="opt-note" id="lspMsg"></div>
      <div class="row"><button class="btn" data-x>Close</button></div>`;
  }
  // the system's own Open window where the app gives one (macOS has no other), else the browser's file box
  async function readFiles(input) {
    const list = api.pickFiles ? await api.pickFiles('.lsp', true) : [...(input.files || [])];
    const out = []; for (const f of list) out.push({ name: f.name, text: await f.text() }); return out;
  }
  function openAppload() {
    if (!api.openDialog) { echo('APPLOAD needs the app\'s dialog box.', 'err'); return; }
    const card = api.openDialog(applOadHtml());
    const q = (s) => card.querySelector(s);
    const msg = (t) => { const m = q('#lspMsg'); if (m) m.textContent = t; };
    const refresh = () => { openAppload(); };
    card.querySelectorAll('[data-x]').forEach((b) => { b.onclick = () => api.closeDialog && api.closeDialog(); });
    const pick = q('#lspPick'), file = q('#lspFile'), add = q('#lspAdd'), sfile = q('#lspSuiteFile'), auto = q('#lspAuto');
    if (pick && file) { const go = async () => { const fs = await readFiles(file); const notes = []; for (const f of fs) { const r = await loadText(f.name, f.text); notes.push(`${f.name}: ${r.ok ? (r.commands.length ? r.commands.join(', ') : 'loaded') : 'error (see the command line)'}`); } refresh(); const m2 = card.querySelector('#lspMsg'); if (m2) m2.textContent = notes.join(' · '); }; if (api.pickFiles) pick.onclick = go; else { pick.onclick = () => file.click(); file.onchange = go; } }
    if (add && sfile) { const go = async () => { const fs = await readFiles(sfile); for (const f of fs) suite.add(f.name, f.text); if (fs.length) refresh(); }; if (api.pickFiles) add.onclick = go; else { add.onclick = () => sfile.click(); sfile.onchange = go; } }
    if (auto) auto.onchange = () => { suite.auto = !!auto.checked; };
    card.querySelectorAll('[data-rm]').forEach((b) => { b.onclick = () => { suite.remove(b.getAttribute ? b.getAttribute('data-rm') || b['data-rm'] : b.dataset.rm); refresh(); }; });
    void msg;
    return card;
  }

  // ---------------------------------------------------------------- commands
  cmds.APPLOAD = async () => { openAppload(); };
  const about = async (c) => { c.msg('2DCAD runs LISP programs (.lsp) written in any text editor: load them with APPLOAD, or type (expressions) at the Command prompt.'); };
  cmds.VLISP = about; cmds.VLIDE = about;
  Object.assign(descs, LISP_DESCS);
  for (const [a, cm] of Object.entries(LISP_ALIASES)) if (!aliases[a] && !descs[a]) aliases[a] = cm;

  // ---------------------------------------------------------------- the Command prompt
  const isExpr = (t) => /^\s*\(/.test(t) || /^\s*![^\s]/.test(t);
  async function evalTyped(text) {
    const t = text.trim();
    const src = t.startsWith('!') ? t.slice(1) : t;
    return withRun('LISP', (c) => runIn(c, () => I.evalText(src)));
  }
  /** Text typed at the Command prompt (no prompt waiting): true if LISP took it. */
  function handleTyped(raw) {
    let s = String(raw ?? '');
    if (partial !== null) { s = `${partial}\n${s}`; partial = null; } else if (!isExpr(s)) return false;
    const t = s.trim();
    const { depth, inStr } = openDepth(t);
    if (inStr || depth > 0) { partial = s; echo(`(_> ${inStr ? 'the string is still open' : `${depth} list${depth > 1 ? 's' : ''} still open`}: type the rest`, 'cmd'); return true; }
    echo(`Command: ${t.replace(/\s*\n\s*/g, ' ')}`, 'cmd');
    if (depth < 0) { echo('; error: extra right parenthesis', 'err'); return true; }
    evalTyped(t);
    return true;
  }
  /** "(…)" or "!name" typed at a prompt of a running command → the text to answer it with (null: nothing). */
  async function evalForPrompt(raw) {
    const t = String(raw).trim(); if (!isExpr(t)) return null;
    const src = t.startsWith('!') ? t.slice(1) : t;
    const saved = { c: H.c, session: H.session }; H.c = null; H.session = null;
    try { const r = await I.top(() => I.evalText(src)); return r.ok ? asInput(r.value) : null; }
    finally { H.c = saved.c; H.session = saved.session; }
  }
  /** While typing a LISP expression the space bar types a space instead of ending the input. */
  const wantsSpace = (text) => partial !== null || /^\s*\(/.test(String(text ?? ''));
  /** Esc: stop a LISP program that is computing (one waiting for input is cancelled by the prompt itself). */
  const onCancel = () => { if (running) I.aborted = true; partial = null; };

  const handle = { interp: I, host: H, installed: true, handleTyped, evalForPrompt, evalTyped, wantsSpace, onCancel, loadText, loadSuite, suite, appload: openAppload, isExpr, get partial() { return partial; }, lispCommands: () => [...lispCmds] };
  if (api.autoStart !== false) setTimeout(() => { loadSuite().catch(() => {}); }, 0);
  return handle;
}
