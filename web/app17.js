// 2DCAD — round 17: the P3 rows of GAPS.md (the tiny details). Small commands and aliases, the TIME / STATUS reports,
// SNAP, SOLID, QUIT / CLOSEALL / SAVEALL, EXPORT / IMPORT, palettes on / off, UCSMAN, draw order helpers, the
// text window and command-line menus. app.js calls install(A) once, after round 16.
import * as G from './geom.js';
import * as X from './r17lib.js';
import * as P from './cmdparse.js';
import * as X14 from './r14lib.js';
import { RENDER } from './render.js';
import { CMDS } from './commands.js';
import * as CV from './curves.js';
import * as AN from './annot.js';
import * as X16 from './r16lib.js';
import * as HT from './hatch.js';
import * as AS from './assoc.js';
import * as LT from './linetype.js';
import * as LY from './layout.js';

export const R17_ALIASES = {
  IM: 'IMAGE', TEDIT: 'TEXTEDIT', LMAN: 'LAYERSTATE', BS: 'BSAVE', CT: 'CTABLESTYLE', HB: 'HATCHTOBACK', SN: 'SNAP', EXP: 'EXPORT', IMP: 'IMPORT',
  DRM: 'DRAWINGRECOVERY', TP: 'TOOLPALETTES', ADC: 'ADCENTER', DC: 'ADCENTER', DCENTER: 'ADCENTER', POFF: 'HIDEPALETTES', PON: 'SHOWPALETTES', UC: 'UCSMAN', TI: 'TILEMODE', CPARAM: 'BCPARAMETER', SO: 'SOLID', GR: 'DDGRIPS',
};
export const R17_DESCS = {
  DDGRIPS: 'Options at the Selection tab', IMAGE: 'External References palette with the attached images', CTABLESTYLE: 'Current table style', HATCHTOBACK: 'Send every hatch behind the other objects',
  TEXTTOFRONT: 'Bring text, dimensions or leaders in front of other objects', SNAP: 'Snap spacing, on / off, aspect, style and type',
  QUIT: 'Close the program (asks to save each drawing)', EXIT: 'Close the program (asks to save each drawing)', EXPORT: 'Export the drawing to another file type',
  IMPORT: 'Bring a DXF, 2DCAD or PDF file into the drawing', DRAWINGRECOVERY: 'Drawing Recovery: the automatic save copy', HIDEPALETTES: 'Hide the open palettes',
  SHOWPALETTES: 'Show the palettes hidden by HIDEPALETTES', UCSMAN: 'Named UCS list: set current, rename, delete', SOLID: 'Filled triangles and quadrilaterals',
  TIME: 'Date and time report for the drawing', STATUS: 'Drawing status report', SAVEALL: 'Save every open drawing', CLOSEALL: 'Close every open drawing',
  FILL: 'Fill solids, wide polylines and solid hatches on or off', QTEXT: 'Show text as boxes on or off', VIEWRES: 'Circle and arc smoothness on screen',
  DRAGMODE: 'How objects show while they are dragged', TEXTSCR: 'Text window with the full command history', BCPARAMETER: 'Constraint parameter in a block',
  SCALETEXT: 'Scale text objects about their own points', JUSTIFYTEXT: 'Change the justification of text without moving it', TXT2MTXT: 'Join single-line text into multiline text',
  HYPERLINK: 'Attach a hyperlink to objects', TOOLPALETTES: 'Tool palette: blocks, hatches and commands', ADCENTER: 'Drawing content browser (blocks, layers, styles)',
  DIMINSPECT: 'Inspection dimension: frame and rate', LINETYPE: 'Linetype Manager', LWEIGHT: 'Lineweight Settings', SCALELISTEDIT: 'Edit the scale list',
  CLOSEALLOTHER: 'Close every drawing but this one', LAYOUTTEMPLATE: 'New layout from a template file', EXPORTLAYOUT: 'Copy what a layout shows into the model space of a new drawing', VIEWDETAILS: 'Plot and publish details of this session', LOCKUI: 'Lock or unlock palette positions', UCSICONPROPS: 'UCS icon size and color', LAYRECONCILE: 'Mark every layer as reviewed (unreconciled layer warnings)', '-LINETYPE': 'Linetypes on the command line', '-LWEIGHT': 'Lineweights on the command line', '-HATCHEDIT': 'Hatch options on the command line',
};

export function install(A) {
  const { esc } = A;
  const C = A.APPCMDS;
  const doc = () => A.doc;
  const q = (root, s) => root.querySelector(s);
  const head = (t) => `<div class="card-head"><span>${esc(t)}</span><button class="mini" data-x>×</button></div>`;
  const wire = (c) => { c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = A.closeDialog)); return c; };
  const L = (v) => X.flen(v, doc());
  const store = (k, v) => { try { if (v === undefined) return JSON.parse(window.localStorage.getItem(`2dcad.${k}`) || 'null'); window.localStorage.setItem(`2dcad.${k}`, JSON.stringify(v)); } catch { /* */ } return null; };
  const onOff = async (c, prompt, cur) => { const k = await c.keyword(`${prompt} [ON/OFF] <${cur ? 'ON' : 'OFF'}>:`, ['ON', 'OFF'], cur ? 'ON' : 'OFF'); return k == null ? null : k === 'ON'; };

  // ---------------------------------------------------------------- section 1: aliases that open a place
  C.DDGRIPS = () => { A.runCommand('OPTIONS'); setTimeout(() => { const b = document.querySelector('#dialog [data-tab="sel"]'); if (b) b.click(); }, 0); };
  C.HATCHTOBACK = (c) => { const r = X.reorder(doc().ents, X.isHatch, false); if (!r.n) { c.msg('No hatch objects found.'); return; } c.editDoc((d) => { d.ents = X.reorder(d.ents, X.isHatch, false).ents; }); c.msg(`${r.n} hatch object${r.n > 1 ? 's' : ''} sent to back.`); };
  C.TEXTTOFRONT = async (c) => {
    const k = await c.keyword('Bring to front [Text/Dimensions/Leaders/All] <All>:', ['Text', 'Dimensions', 'Leaders', 'All'], 'All'); if (!k) return;
    const t = k === 'Text' ? X.isText : k === 'Dimensions' ? (e) => e.type === 'dim' : k === 'Leaders' ? (e) => e.type === 'mleader' : (e) => X.isText(e) || X.isDimOrLeader(e);
    const r = X.reorder(doc().ents, t, true); if (!r.n) { c.msg('No objects of that kind found.'); return; }
    c.editDoc((d) => { d.ents = X.reorder(d.ents, t, true).ents; }); c.msg(`${r.n} object${r.n > 1 ? 's' : ''} brought to front.`);
  };

  C.IMAGE = () => A.runCommand('XREF'); // the image manager is the External References palette, which lists images too

  // ---------------------------------------------------------------- SNAP
  C.SNAP = async (c) => {
    for (;;) {
      const su = A.getVar('SNAPUNIT') || [10, 10];
      const v = await c.dist(`Specify snap spacing or [ON/OFF/Aspect/Legacy/Style/Type] <${L(su[0])}>`, { keywords: ['ON', 'OFF', 'Aspect', 'Legacy', 'Style', 'Type'], default: su[0] });
      if (v == null) return;
      if (typeof v === 'number') { if (!(v > 0)) { c.msg('Value must be positive and nonzero.'); continue; } A.setVar('SNAPUNIT', [v, v]); A.setToggle('snap', true); return; }
      if (v === 'ON' || v === 'OFF') { A.setToggle('snap', v === 'ON'); return; }
      if (v === 'Aspect') {
        const x = await c.dist(`Specify horizontal spacing <${L(su[0])}>`, { default: su[0] }); if (typeof x !== 'number') return;
        const y = await c.dist(`Specify vertical spacing <${L(su[1])}>`, { default: su[1] }); if (typeof y !== 'number') return;
        A.setVar('SNAPUNIT', [x, y]); A.setToggle('snap', true); return;
      }
      if (v === 'Legacy') { const k = await c.keyword(`Snap to grid limits on the cursor [Yes/No] <${A.getVar('SNAPGRIDLEGACY') ? 'Yes' : 'No'}>:`, ['Yes', 'No'], A.getVar('SNAPGRIDLEGACY') ? 'Yes' : 'No'); if (k) try { A.setVar('SNAPGRIDLEGACY', k === 'Yes' ? 1 : 0); } catch { /* */ } continue; }
      if (v === 'Style') {
        const k = await c.keyword(`Enter snap grid style [Standard/Isometric] <${A.getVar('SNAPSTYL') ? 'I' : 'S'}>:`, ['Standard', 'Isometric'], A.getVar('SNAPSTYL') ? 'Isometric' : 'Standard'); if (!k) return;
        A.setVar('SNAPSTYL', k === 'Isometric' ? 1 : 0);
        if (k === 'Isometric') { const y = await c.dist(`Specify vertical spacing <${L(su[1])}>`, { default: su[1] }); if (typeof y === 'number' && y > 0) A.setVar('SNAPUNIT', [y, y]); }
        return;
      }
      if (v === 'Type') { const k = await c.keyword(`Enter snap type [Polar/Grid] <${A.getVar('SNAPTYPE') ? 'Polar' : 'Grid'}>:`, ['Polar', 'Grid'], A.getVar('SNAPTYPE') ? 'Polar' : 'Grid'); if (k) A.setVar('SNAPTYPE', k === 'Polar' ? 1 : 0); return; }
    }
  };

  // ---------------------------------------------------------------- SOLID (filled 2D solid)
  C.SOLID = async (c) => {
    let a = await c.point('Specify first point:'); if (!Array.isArray(a)) return;
    let b = await c.point('Specify second point:', { base: a }); if (!Array.isArray(b)) return;
    for (;;) {
      const p3 = await c.point('Specify third point:', { base: b, preview: (qq) => [{ type: 'solid', pts: [a, b, qq] }] }); if (!Array.isArray(p3)) return;
      const p4 = await c.point('Specify fourth point or <exit>:', { base: p3, default: '', preview: (qq) => [X.solidFromPicks([a, b, p3, qq])] });
      if (!Array.isArray(p4)) { c.add(X.solidFromPicks([a, b, p3])); return; }
      c.add(X.solidFromPicks([a, b, p3, p4])); a = p3; b = p4;
    }
  };

  // ---------------------------------------------------------------- FILL, QTEXT, VIEWRES, DRAGMODE
  C.FILL = async (c) => { const v = await onOff(c, 'Enter mode', A.getVar('FILLMODE') !== 0); if (v != null) { A.setVar('FILLMODE', v ? 1 : 0); c.msg('Regenerating model.'); } };
  C.QTEXT = async (c) => { const v = await onOff(c, 'Enter mode', A.getVar('QTEXTMODE') === 1); if (v != null) { A.setVar('QTEXTMODE', v ? 1 : 0); c.msg('Regenerating model.'); } };
  C.VIEWRES = async (c) => {
    const k = await c.keyword('Do you want fast zooms? [Yes/No] <Y>:', ['Yes', 'No'], 'Yes'); if (!k) return;
    const cur = A.getVar('VIEWRES') ?? 1000;
    const v = await c.string(`Enter circle zoom percent (1-20000) <${cur}>:`, { default: String(cur) }); if (v == null) return;
    const n = Math.round(+String(v).trim() || cur); if (!(n >= 1 && n <= 20000)) { c.msg('Requires an integer between 1 and 20000.'); return; }
    A.setVar('VIEWRES', n); c.msg('Regenerating model.');
  };
  C.DRAGMODE = async (c) => {
    const cur = ['OFF', 'ON', 'Auto'][A.getVar('DRAGMODE') ?? 2];
    const k = await c.keyword(`Enter new value [ON/OFF/Auto] <${cur}>:`, ['ON', 'OFF', 'Auto'], cur); if (!k) return;
    A.setVar('DRAGMODE', k === 'OFF' ? 0 : k === 'ON' ? 1 : 2);
  };
  A.dragOn = () => (A.getVar('DRAGMODE') ?? 2) !== 0;

  // ---------------------------------------------------------------- TIME
  const opened = new WeakMap(); const timer = { on: true, ms: 0, since: Date.now() };
  const times = () => {
    const d = doc(); if (!opened.has(d)) opened.set(d, Date.now());
    const v = d.vars || {}, now = Date.now();
    const created = v.TDCREATE || opened.get(d), edit = (v.TDINDWG || 0) + (now - opened.get(d));
    return { now, created, updated: v.TDUPDATE || created, edit, timer: timer.ms + (timer.on ? now - timer.since : 0), timerOn: timer.on, nextSave: A.isDirty && A.isDirty() ? Math.max(0, (A.getVar('SAVETIME') || 10) * 60000 - ((now - (A.lastAutosave ? A.lastAutosave() : opened.get(d))) % ((A.getVar('SAVETIME') || 10) * 60000))) : null };
  };
  A.noteSaved = (d) => { const t = times(); d.vars = { ...(d.vars || {}), TDCREATE: t.created, TDUPDATE: Date.now(), TDINDWG: t.edit }; opened.set(d, Date.now()); };
  C.TIME = async (c) => {
    for (;;) {
      for (const line of X.timeReport(times())) c.msg(line);
      const k = await c.keyword('Enter option [Display/ON/OFF/Reset]:', ['Display', 'ON', 'OFF', 'Reset'], ''); if (!k) return;
      const now = Date.now();
      if (k === 'ON' && !timer.on) { timer.on = true; timer.since = now; } else if (k === 'OFF' && timer.on) { timer.ms += now - timer.since; timer.on = false; } else if (k === 'Reset') { timer.ms = 0; timer.since = now; }
      if (k !== 'Display') c.msg(`Timer ${k === 'Reset' ? 'reset' : k === 'ON' ? 'on' : 'off'}.`);
    }
  };
  C.STATUS = (c) => {
    const d = doc(); const ext = A.extents ? A.extents() : null; const vr = A.viewRect ? A.viewRect() : [0, 0, 0, 0];
    const L0 = d.layers.find((l) => l.name === d.current) || { color: 7 };
    const osm = A.getVar('OSMODE') || 0; const os = osm & X14.OSMODE_OFF ? '' : X14.OSNAP_BITS.filter((b) => osm & b[1]).map((b) => b[2]).join(', ');
    const lay = A.curLayout && A.curLayout();
    for (const line of X.statusReport({ doc: d, count: d.ents.length, name: A.fileName(), limmin: A.getVar('LIMMIN') || [0, 0], limmax: A.getVar('LIMMAX') || [420, 297], limcheck: A.getVar('LIMCHECK') === 1,
      ext, view: vr, base: d.insbase || [0, 0], snap: A.getVar('SNAPUNIT') || [10, 10], grid: A.getVar('GRIDUNIT') || [10, 10], space: lay ? 'Paper space' : 'Model space', layout: lay ? lay.name : 'Model',
      layer: d.current, color: d.cecolor ? String(d.cecolor) : `BYLAYER -- ${L0.color}`, ltype: d.celtype && !/^bylayer$/i.test(d.celtype) ? `"${d.celtype}"` : `BYLAYER -- "${L0.ltype || 'Continuous'}"`,
      lweight: d.celweight == null ? 'BYLAYER' : `${(d.celweight / 100).toFixed(2)} mm`, fill: A.getVar('FILLMODE') !== 0, gridOn: !!A.toggles.grid, ortho: !!A.toggles.ortho, qtext: A.getVar('QTEXTMODE') === 1, snapOn: !!A.toggles.snap, osnaps: os })) c.msg(line);
  };

  // ---------------------------------------------------------------- QUIT / EXIT, CLOSEALL, SAVEALL
  async function closeAll(keep) {
    const tabs = A.tabsList ? A.tabsList() : [];
    for (let i = tabs.length - 1; i >= 0; i--) {
      if (keep != null && i === keep) continue;
      const before = A.tabsList().length; await A.closeTab(i);
      if (A.tabsList().length === before && !(before === 1 && i === 0)) return false; // canceled
    }
    return true;
  }
  C.CLOSEALL = async () => { await closeAll(null); };
  C.CLOSEALLOTHER = async () => { await closeAll(A.curTabIndex ? A.curTabIndex() : 0); };
  C.SAVEALL = async (c) => {
    const n = A.tabsList().length, cur = A.curTabIndex(); let saved = 0;
    for (let i = 0; i < n; i++) { const t = A.tabsList()[i]; if (i !== cur && !t.dirty) continue; if (i !== cur) A.activateTab(i); if (A.isDirty()) { await A.fileSave(false); saved++; } }
    if (cur >= 0 && cur < A.tabsList().length) A.activateTab(cur);
    c.msg(saved ? `${saved} drawing${saved > 1 ? 's' : ''} saved.` : 'No drawings needed saving.');
  };
  C.QUIT = async () => {
    if (!(await closeAll(null))) return;
    A.echo('Closing 2DCAD.', 'ok');
    try { if (typeof window.close === 'function') window.close(); } catch { /* */ }
  };
  C.EXIT = C.QUIT;

  // ---------------------------------------------------------------- EXPORT / IMPORT
  const EXPORTS = [['dwg', 'DWG drawing (*.dwg)', 'EXPORTDWG'], ['dxf', 'DXF 2018 (*.dxf)', 'EXPORTDXF'], ['pdf', 'PDF (*.pdf)', 'EXPORTPDF'], ['svg', 'SVG picture (*.svg)', 'EXPORTSVG'], ['wblock', 'Block (*.dwg) — WBLOCK', 'WBLOCK']];
  C.EXPORT = () => {
    const c = wire(A.openDialog(`${head('Export Data')}
      <label>File name <input id="exN" value="${esc(A.fileName().replace(/\.[^.]*$/, ''))}" style="width:240px"></label>
      <label>Files of type <select id="exT">${EXPORTS.map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select></label>
      <div class="row"><span class="spacer"></span><button class="btn" data-x>Cancel</button><button class="btn primary" id="exOk">Save</button></div>`));
    q(c, '#exOk').onclick = () => { const k = q(c, '#exT').value; const e = EXPORTS.find((x) => x[0] === k); A.closeDialog(); if (e) A.runCommand(e[2]); };
  };
  C.IMPORT = async (c) => {
    const f = A.pickFileBytes ? await A.pickFileBytes('.dxf,.2dcad,.json,.pdf') : null; if (!f) return;
    if (/\.pdf$/i.test(f.name)) { c.msg('PDF files come in as an underlay: PDFATTACH.'); A.runCommand('PDFATTACH'); return; }
    let d; try { const t = new TextDecoder().decode(f.bytes); d = /\.dxf$/i.test(f.name) || /^\s*0\s*\r?\n\s*SECTION/.test(t) ? A.parseDXF(t) : JSON.parse(t); } catch (e) { c.msg(`Could not read ${f.name}: ${e.message}`); return; }
    const ents = (d.ents || []).filter((e) => e).map((e) => { const o = { ...e }; delete o.id; return o; });
    for (const [nm, b] of Object.entries(d.blocks || {})) if (!(doc().blocks || {})[nm]) c.setBlock(nm, b);
    const need = [...new Set(ents.map((e) => e.layer).filter(Boolean))].filter((n) => !doc().layers.some((l) => l.name === n));
    if (need.length) c.editDoc((dd) => { dd.layers = [...dd.layers, ...need.map((n) => ({ ...((d.layers || []).find((l) => l.name === n) || {}), name: n, visible: true, locked: false }))]; });
    for (const e of ents) c.add(e);
    c.msg(`${ents.length} object(s) imported from ${f.name}.`);
  };

  // ---------------------------------------------------------------- DRAWINGRECOVERY
  C.DRAWINGRECOVERY = (c) => {
    let s = null; try { s = JSON.parse(window.localStorage.getItem('2dcad.autosave') || 'null'); } catch { s = null; }
    if (!s || !s.doc) { const cc = wire(A.openDialog(`${head('Drawing Recovery')}<div class="opt-note">No automatic save copies were found. 2DCAD keeps one every SAVETIME minutes (${A.getVar('SAVETIME') ?? 10}) while a drawing has changes.</div><div class="row"><span class="spacer"></span><button class="btn primary" data-x>Close</button></div>`)); void cc; c.msg('No drawing recovery files.'); return; }
    A.offerRecovery();
  };

  // ---------------------------------------------------------------- HIDEPALETTES / SHOWPALETTES
  const palHidden = () => document.body.classList.contains('pal-hidden');
  A.togglePalettes = (on) => { const hide = on == null ? !palHidden() : !on; document.body.classList.toggle('pal-hidden', hide); if (A.resize) A.resize(); A.echo(hide ? 'Palettes hidden (SHOWPALETTES or Ctrl+Shift+H brings them back).' : 'Palettes shown.'); };
  C.HIDEPALETTES = () => A.togglePalettes(false);
  C.SHOWPALETTES = () => A.togglePalettes(true);

  // ---------------------------------------------------------------- UCSMAN
  C.UCSMAN = () => {
    const d = doc(); const named = d.ucsNamed || {};
    const cur = d.ucs; const isCur = (u) => (!u ? !cur : cur && Math.hypot(cur.o[0] - u.o[0], cur.o[1] - u.o[1]) < 1e-9 && Math.abs((cur.a || 0) - (u.a || 0)) < 1e-9);
    const rows = [['World', null], ...Object.entries(named)];
    const c = wire(A.openDialog(`${head('UCS')}
      <div class="opt-note">Named UCSs. The current one is marked ▸.</div>
      <div class="ucs-list" id="ucL" style="max-height:220px;overflow:auto;border:1px solid var(--line)">${rows.map(([n, u], i) => `<div class="lf-row" data-i="${i}" style="padding:3px 8px;cursor:default">${isCur(u) ? '▸ ' : '&nbsp;&nbsp; '}${esc(n)}${u ? ` <span style="opacity:.6">origin ${esc(L(u.o[0]))},${esc(L(u.o[1]))} · ${esc(X.fang(u.a || 0, d))}°</span>` : ''}</div>`).join('')}</div>
      <div class="row"><button class="btn" id="ucSet">Set Current</button><button class="btn" id="ucRen">Rename</button><button class="btn" id="ucDel">Delete</button><span class="spacer"></span><button class="btn primary" data-x>OK</button></div>`));
    let pick = -1;
    c.querySelectorAll('[data-i]').forEach((r) => { r.onclick = () => { pick = +r.getAttribute('data-i'); c.querySelectorAll('[data-i]').forEach((x) => x.classList.toggle('sel', x === r)); }; r.ondblclick = () => { pick = +r.getAttribute('data-i'); setCur(); }; });
    const setCur = () => { if (pick < 0) return; const u = rows[pick][1]; A.editDoc((dd) => { dd.ucsPrev = [...(dd.ucsPrev || []), dd.ucs ? { ...dd.ucs } : null].slice(-10); if (!u) delete dd.ucs; else dd.ucs = { o: u.o.slice(), a: u.a || 0 }; }); A.closeDialog(); C.UCSMAN(); };
    q(c, '#ucSet').onclick = setCur;
    q(c, '#ucRen').onclick = () => { if (pick < 1) return; const old = rows[pick][0]; const nn = (window.prompt ? window.prompt('New name', old) : null); if (!nn || !nn.trim() || nn === old) return; A.editDoc((dd) => { const m = {}; for (const [k, v] of Object.entries(dd.ucsNamed || {})) m[k === old ? nn.trim() : k] = v; dd.ucsNamed = m; }); A.closeDialog(); C.UCSMAN(); };
    q(c, '#ucDel').onclick = () => { if (pick < 1) return; const old = rows[pick][0]; A.editDoc((dd) => { const m = { ...(dd.ucsNamed || {}) }; delete m[old]; dd.ucsNamed = m; }); A.closeDialog(); C.UCSMAN(); };
  };

  // ---------------------------------------------------------------- BCPARAMETER (constraint parameter inside the block editor)
  C.BCPARAMETER = async (c) => {
    if (!doc()._bedit) { c.msg('BCPARAMETER works in the block editor (BEDIT).'); return; }
    const k = await c.keyword('Enter parameter type [Linear/Horizontal/Vertical/Aligned/Angular/Radial/Diameter] <Linear>:', ['Linear', 'Horizontal', 'Vertical', 'Aligned', 'Angular', 'Radial', 'Diameter'], 'Linear'); if (!k) return;
    const map = { Linear: 'DCLINEAR', Horizontal: 'DCHORIZONTAL', Vertical: 'DCVERTICAL', Aligned: 'DCALIGNED', Angular: 'DCANGULAR', Radial: 'DCRADIUS', Diameter: 'DCDIAMETER' };
    A.afterRun(() => A.runCommand(map[k]));
  };

  // ---------------------------------------------------------------- TEXTSCR (Ctrl+F2): the text window
  C.TEXTSCR = () => {
    const lines = A.historyText ? A.historyText() : '';
    const c = wire(A.openDialog(`${head('2DCAD Text Window')}
      <textarea id="tsT" readonly style="width:640px;height:360px;font:12px/1.35 ui-monospace,Consolas,monospace;white-space:pre;background:var(--chrome);color:inherit">${esc(lines)}</textarea>
      <div class="row"><button class="btn" id="tsCopy">Copy History</button><span class="spacer"></span><button class="btn primary" data-x>Close</button></div>`));
    const t = q(c, '#tsT'); if (t) t.scrollTop = 1e9;
    q(c, '#tsCopy').onclick = () => { try { navigator.clipboard.writeText(lines); A.echo('History copied to the clipboard.'); } catch { /* */ } };
  };

  // ---------------------------------------------------------------- BOUNDARY and OVERKILL dialogs (-BOUNDARY, -OVERKILL stay on the command line)
  /** A dialog that answers with a value: resolves null when closed another way. */
  const ask = (html, wireUp) => new Promise((res) => {
    let done = false; const fin = (v) => { if (done) return; done = true; res(v); };
    const c = wire(A.openDialog(html)); if (A.onDialogClose) A.onDialogClose(() => fin(null));
    wireUp(c, (v) => { fin(v); A.closeDialog(); });
  });
  if (CMDS.BOUNDARY && !CMDS['-BOUNDARY']) CMDS['-BOUNDARY'] = CMDS.BOUNDARY;
  if (CMDS.OVERKILL && !CMDS['-OVERKILL']) CMDS['-OVERKILL'] = CMDS.OVERKILL;
  C.BOUNDARY = async (c) => {
    const st = A.settings; const kind = st.boType || 'Polyline', isl = st.boIslands !== false;
    const go = await ask(`${head('Boundary Creation')}
      <div class="row"><button class="btn primary" id="boPick">Pick Points</button><span class="opt-note">Click inside closed areas.</span></div>
      <label class="chk"><input type="checkbox" id="boIsl"${isl ? ' checked' : ''}> Island detection</label>
      <fieldset><legend>Boundary retention</legend><label>Object type <select id="boType"><option${kind === 'Polyline' ? ' selected' : ''}>Polyline</option><option${kind === 'Region' ? ' selected' : ''}>Region</option></select></label></fieldset>
      <fieldset><legend>Boundary set</legend><select id="boSet"><option>Current viewport</option></select></fieldset>
      <div class="row"><span class="spacer"></span><button class="btn" data-x>Cancel</button></div>`, (cc, ok) => {
      q(cc, '#boPick').onclick = () => { st.boType = q(cc, '#boType').value; st.boIslands = q(cc, '#boIsl').checked; ok(true); };
    });
    if (go) await CMDS['-BOUNDARY'](c);
  };
  C.OVERKILL = async (c) => {
    const ids = await c.select('Select objects:'); if (!ids || !ids.length) { c.msg('Nothing selected.'); return; }
    const st = A.settings; const ign = new Set(st.okIgnore || []);
    const props = [['color', 'Color'], ['layer', 'Layer'], ['ltype', 'Linetype'], ['ltscale', 'Linetype scale'], ['lw', 'Lineweight'], ['transp', 'Transparency']];
    const ok = await ask(`${head('Delete Duplicate Objects')}
      <fieldset><legend>Object comparison settings</legend><label>Tolerance <input id="okTol" value="${esc(String(st.okTol > 0 ? st.okTol : 0.000001))}" style="width:110px"></label>
      <div>Ignore object property:</div><div style="display:grid;grid-template-columns:1fr 1fr;gap:2px 16px">${props.map(([k, t]) => `<label class="chk"><input type="checkbox" data-ign="${k}"${ign.has(k) ? ' checked' : ''}> ${t}</label>`).join('')}</div></fieldset>
      <fieldset><legend>Options</legend><label class="chk"><input type="checkbox" checked disabled> Combine co-linear objects that partially overlap</label><br><label class="chk"><input type="checkbox" checked disabled> Combine co-linear objects when aligned end to end</label></fieldset>
      <div class="row"><span class="spacer"></span><button class="btn" data-x>Cancel</button><button class="btn primary" id="okOk">OK</button></div>`, (cc, done) => {
      q(cc, '#okOk').onclick = () => { const t = +q(cc, '#okTol').value; if (t > 0) st.okTol = t; st.okIgnore = [...cc.querySelectorAll('[data-ign]')].filter((b) => b.checked).map((b) => b.getAttribute('data-ign')); done(true); };
    });
    if (!ok) return;
    await CMDS['-OVERKILL'](Object.assign(Object.create(c), { select: async () => ids }));
  };

  // ---------------------------------------------------------------- SCALETEXT, JUSTIFYTEXT, TXT2MTXT
  const isTx = (e) => e && (e.type === 'text' || e.type === 'mtext' || e.type === 'attdef');
  const JK = ['Left', 'Align', 'Fit', 'Center', 'Middle', 'Right', 'TL', 'TC', 'TR', 'ML', 'MC', 'MR', 'BL', 'BC', 'BR'];
  const jCode = (k) => ({ Left: 'L', Align: 'A', Fit: 'F', Center: 'C', Middle: 'M', Right: 'R' }[k] || k);
  const rotP = (o, v, a) => [o[0] + v[0] * Math.cos(a) - v[1] * Math.sin(a), o[1] + v[0] * Math.sin(a) + v[1] * Math.cos(a)];
  /** Where justification j sits on text e, in the text's own frame relative to its insertion point. */
  function justLocal(e, j) {
    const d = doc(); const flat = { ...e, rot: 0 }; let b; try { b = G.bbox(flat, d); } catch { b = [e.x, e.y, e.x, e.y]; }
    const x0 = b[0] - e.x, x1 = b[2] - e.x, h = e.h || 2.5;
    const hx = (c) => (c === 'L' ? x0 : c === 'R' ? x1 : (x0 + x1) / 2);
    if (e.type === 'mtext') { const y0 = b[1] - e.y, y1 = b[3] - e.y; const v = j[0], c = j.length === 2 ? j[1] : j === 'R' ? 'R' : j === 'C' || j === 'M' ? 'C' : 'L'; return [hx(c), v === 'T' ? y1 : v === 'M' ? (y0 + y1) / 2 : v === 'B' ? y0 : y1]; }
    const base = AN.justBaseline(AN.textJust(e), h); // baseline relative to the insertion point
    if (j.length === 2) return [hx(j[1]), j[0] === 'T' ? base + h : j[0] === 'M' ? base + h / 2 : base - AN.DESC * h];
    if (j === 'M') return [hx('C'), base + h / 2];
    return [hx(j === 'A' || j === 'F' ? 'L' : j), base];
  }
  C.JUSTIFYTEXT = async (c) => {
    const ids = await c.select('Select objects:'); if (!ids || !ids.length) return;
    const k = await c.keyword('Enter a justification option [Left/Align/Fit/Center/Middle/Right/TL/TC/TR/ML/MC/MR/BL/BC/BR] <Existing>:', [...JK, 'Existing'], 'Existing'); if (!k || k === 'Existing') return;
    const j = jCode(k); let n = 0;
    for (const id of ids) {
      const e = c.get(id); if (!isTx(e)) continue;
      const jj = e.type === 'mtext' ? (j.length === 2 ? j : j === 'M' ? 'MC' : `T${j === 'R' ? 'R' : j === 'C' ? 'C' : 'L'}`) : j;
      const v = justLocal(e, jj), p = rotP([e.x, e.y], v, e.rot || 0);
      const u = { ...e, x: p[0], y: p[1] };
      if (e.type === 'mtext') u.attach = ['TL', 'TC', 'TR', 'ML', 'MC', 'MR', 'BL', 'BC', 'BR'].indexOf(jj) + 1; else { u.just = jj; u.align = AN.justAlign(jj); }
      c.update(u); n++;
    }
    c.msg(`${n} text object(s) changed.`); c.clearSel();
  };
  C.SCALETEXT = async (c) => {
    const ids = await c.select('Select objects:'); if (!ids || !ids.length) return;
    const k = await c.keyword('Enter a base point option for scaling [Existing/Left/Center/Middle/Right/TL/TC/TR/ML/MC/MR/BL/BC/BR] <Existing>:', ['Existing', 'Left', 'Center', 'Middle', 'Right', 'TL', 'TC', 'TR', 'ML', 'MC', 'MR', 'BL', 'BC', 'BR'], 'Existing'); if (!k) return;
    const h0 = A.getVar('TEXTSIZE') || 2.5;
    const v = await c.dist(`Specify new model height or [Paper height/Match object/Scale factor] <${h0}>`, { keywords: ['Paper height', 'Match object', 'Scale factor'], default: h0 }); if (v == null) return;
    let newH = null, fac = null;
    if (typeof v === 'number') newH = v;
    else if (v === 'Paper height') { const p = await c.dist(`Specify new paper height <${h0}>`, { default: h0 }); if (typeof p !== 'number') return; const r = doc().cannoscale ? X16.scaleRatio(doc().cannoscale) : 1; newH = p / (r || 1); }
    else if (v === 'Match object') { const t = await c.entity('Select a text object with the desired height:', { types: ['text', 'mtext', 'attdef'] }); if (!t || typeof t === 'string') return; newH = t.ent.h; }
    else { const f = await c.dist('Specify scale factor or [Reference] <2>', { keywords: ['Reference'], default: 2 }); if (f === 'Reference') { const a = await c.dist('Specify reference length <1>', { default: 1 }); const b = await c.dist('Specify new length', {}); if (typeof a !== 'number' || typeof b !== 'number' || !(a > 0)) return; fac = b / a; } else if (typeof f === 'number') fac = f; else return; }
    let n = 0;
    for (const id of ids) {
      const e = c.get(id); if (!isTx(e)) continue;
      const kf = fac != null ? fac : newH / (e.h || 1); if (!(kf > 0)) continue;
      let u = { ...e, h: (e.h || 2.5) * kf }; if (e.type === 'mtext' && e.w) u.w = e.w * kf;
      if (k !== 'Existing') { const lp = justLocal(e, jCode(k)), bp = rotP([e.x, e.y], lp, e.rot || 0); u.x = bp[0] + (e.x - bp[0]) * kf; u.y = bp[1] + (e.y - bp[1]) * kf; }
      c.update(u); n++;
    }
    c.msg(`${n} object(s) changed.`); c.clearSel();
  };
  C.TXT2MTXT = async (c) => {
    const ids = await c.select('Select objects or [SEttings]:'); if (!ids || !ids.length) return;
    const ts = ids.map((id) => c.get(id)).filter((e) => e && e.type === 'text');
    if (!ts.length) { c.msg('No single-line text selected.'); return; }
    const sorted = ts.slice().sort((a, b) => (Math.abs(b.y - a.y) > 1e-9 ? b.y - a.y : a.x - b.x));
    const top = sorted[0], d = doc(); let x0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const t of sorted) { try { const b = G.bbox(t, d); x0 = Math.min(x0, b[0]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]); } catch { /* */ } }
    const m = { type: 'mtext', x: isFinite(x0) ? x0 : top.x, y: isFinite(y1) ? y1 : top.y, h: top.h, rot: top.rot || 0, w: isFinite(x1) ? x1 - x0 : 0, attach: 1, text: sorted.map((t) => t.text).join('\n'), layer: top.layer, style: top.style };
    for (const k of ['color', 'ltype', 'lw']) if (top[k] != null) m[k] = top[k];
    c.remove(sorted.map((t) => t.id)); c.add(m); c.clearSel();
    c.msg(`${sorted.length} text object(s) joined into multiline text.`);
  };

  // ---------------------------------------------------------------- DIMINSPECT, DIMREGEN
  C.DIMINSPECT = async (c) => {
    const ids = await c.select('Select dimensions:'); if (!ids || !ids.length) return;
    const dims = ids.map((id) => c.get(id)).filter((e) => e && e.type === 'dim'); if (!dims.length) { c.msg('No dimensions selected.'); return; }
    const cur = dims[0].insp || { shape: 'round', label: '', rate: '100%' };
    const r = await ask(`${head('Inspection Dimension')}
      <fieldset><legend>Shape</legend><label class="chk"><input type="radio" name="inS" value="round"${cur.shape === 'round' ? ' checked' : ''}> Round</label> <label class="chk"><input type="radio" name="inS" value="angular"${cur.shape === 'angular' ? ' checked' : ''}> Angular</label> <label class="chk"><input type="radio" name="inS" value="none"${cur.shape === 'none' ? ' checked' : ''}> None</label></fieldset>
      <fieldset><legend>Label / inspection rate</legend><label class="chk"><input type="checkbox" id="inLo"${cur.label ? ' checked' : ''}> Label</label> <input id="inL" value="${esc(cur.label || '')}" style="width:80px"><br>
      <label class="chk"><input type="checkbox" id="inRo"${cur.rate != null && cur.rate !== '' ? ' checked' : ''}> Inspection rate</label> <input id="inR" value="${esc(cur.rate || '100%')}" style="width:80px"></fieldset>
      <div class="row"><button class="btn" id="inRm">Remove Inspection</button><span class="spacer"></span><button class="btn" data-x>Cancel</button><button class="btn primary" id="inOk">OK</button></div>`, (cc, done) => {
      q(cc, '#inOk').onclick = () => { const sh = [...cc.querySelectorAll('[name="inS"]')].find((x) => x.checked); done({ shape: sh ? sh.value : 'round', label: q(cc, '#inLo').checked ? q(cc, '#inL').value : '', rate: q(cc, '#inRo').checked ? q(cc, '#inR').value : '' }); };
      q(cc, '#inRm').onclick = () => done('remove');
    });
    if (!r) return;
    for (const d of dims) { const u = { ...d }; if (r === 'remove') delete u.insp; else u.insp = r; c.update(u); }
    c.msg(`${dims.length} dimension(s) ${r === 'remove' ? 'no longer inspection dimensions' : 'made inspection dimensions'}.`); c.clearSel();
  };
  C.DIMREGEN = () => { A.resetGeom && A.resetGeom(); A.scheduleDraw(true); };

  // ---------------------------------------------------------------- HATCHEDIT dialog (-HATCHEDIT keeps the options)
  if (CMDS.HATCHEDIT && !CMDS['-HATCHEDIT']) CMDS['-HATCHEDIT'] = CMDS.HATCHEDIT;
  C.HATCHEDIT = async (c) => {
    const pk = await c.entity('Select hatch object:', { types: ['hatch'] }); if (!pk || typeof pk === 'string') return;
    const e = pk.ent, deg = (r) => (r || 0) * 180 / Math.PI, names = ['SOLID', ...Object.keys(HT.PATTERNS).filter((n) => n !== 'SOLID')];
    const r = await ask(`${head('Hatch Edit')}
      <div style="display:grid;grid-template-columns:auto 1fr;gap:5px 10px;align-items:center">
        <span>Pattern</span><select id="heP">${names.map((n) => `<option${n === (e.pattern || 'SOLID') ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>
        <span>Angle</span><input id="heA" value="${esc(String(+deg(e.angle).toFixed(6)))}" style="width:90px">
        <span>Scale</span><input id="heS" value="${esc(String(e.scale || 1))}" style="width:90px">
        <span>Transparency</span><input id="heT" value="${esc(String(e.transp ?? 'ByLayer'))}" style="width:90px">
        <span>Island display style</span><select id="heI">${['normal', 'outer', 'ignore'].map((k) => `<option value="${k}"${(e.style || 'normal') === k ? ' selected' : ''}>${k[0].toUpperCase()}${k.slice(1)}</option>`).join('')}</select>
      </div>
      <label class="chk"><input type="checkbox" id="heAs"${AS.isAssoc(e) ? ' checked' : ''}${AS.isAssoc(e) ? '' : ' disabled'}> Associative</label>
      <div class="row"><span class="spacer"></span><button class="btn" data-x>Cancel</button><button class="btn primary" id="heOk">OK</button></div>`, (cc, done) => {
      q(cc, '#heOk').onclick = () => done({ pattern: q(cc, '#heP').value, angle: +q(cc, '#heA').value, scale: +q(cc, '#heS').value, transp: q(cc, '#heT').value.trim(), style: q(cc, '#heI').value, assoc: q(cc, '#heAs').checked });
    });
    if (!r) return;
    let u = { ...c.get(e.id) }; u.pattern = r.pattern; if (isFinite(r.angle)) u.angle = r.angle * Math.PI / 180; if (r.scale > 0) u.scale = r.scale;
    if (/^bylayer$/i.test(r.transp) || r.transp === '') delete u.transp; else if (+r.transp >= 0 && +r.transp <= 90) u.transp = +r.transp;
    if (r.style === 'normal') delete u.style; else u.style = r.style;
    if (!r.assoc && AS.isAssoc(u)) u = AS.dropAssoc(u);
    c.update(u);
  };

  // ---------------------------------------------------------------- Linetype Manager (LINETYPE; -LINETYPE keeps the options)
  if (CMDS.LINETYPE && !CMDS['-LINETYPE']) CMDS['-LINETYPE'] = CMDS.LINETYPE;
  const ltFilt = { mode: 'all', inv: false }; // Linetype filters: all / used / xref-dependent, and Invert filter
  C.LINETYPE = () => {
    const d = doc(), tbl = LT.linetypeTable(d), cur = d.celtype || 'ByLayer'; let pick = cur, details = !!store('ltDetails');
    const usedLt = new Set(['ByLayer', 'ByBlock', cur, ...d.ents.map((e) => e.ltype).filter(Boolean), ...d.layers.map((l) => l.ltype || 'Continuous')].map((x) => String(x).toUpperCase()));
    const keepLt = (n) => { const hit = ltFilt.mode === 'used' ? usedLt.has(n.toUpperCase()) : ltFilt.mode === 'xref' ? n.includes('|') : true; return ltFilt.mode === 'all' ? true : hit !== ltFilt.inv; };
    const rows = ['ByLayer', 'ByBlock', ...Object.keys(tbl)].filter(keepLt);
    const c = wire(A.openDialog(`${head('Linetype Manager')}
      <div class="row"><label>Linetype filters <select id="ltFilt"><option value="all"${ltFilt.mode === 'all' ? ' selected' : ''}>Show all linetypes</option><option value="used"${ltFilt.mode === 'used' ? ' selected' : ''}>Show all used linetypes</option><option value="xref"${ltFilt.mode === 'xref' ? ' selected' : ''}>Show all Xref dependent linetypes</option></select></label><label class="chk"><input type="checkbox" id="ltInv"${ltFilt.inv ? ' checked' : ''}> Invert filter</label></div>
      <div class="row"><span class="opt-note">Current linetype: <b id="ltCur">${esc(cur)}</b></span><span class="spacer"></span><button class="btn" id="ltLoad">Load…</button><button class="btn" id="ltDel">Delete</button><button class="btn" id="ltSet">Current</button><button class="btn" id="ltDet">${details ? 'Hide details' : 'Show details'}</button></div>
      <div style="max-height:220px;overflow:auto;border:1px solid var(--line)"><table class="lm-tbl" style="width:100%"><tr><th>Linetype</th><th>Appearance</th><th>Description</th></tr>${rows.map((n) => `<tr data-lt="${esc(n)}"${n === cur ? ' class="sel"' : ''}><td>${esc(n)}</td><td style="font-family:monospace;opacity:.8">${esc(tbl[n] ? (tbl[n].desc || '').replace(/^[^_.\- ]*\s*/, '').slice(0, 18) : '')}</td><td>${esc(tbl[n] ? tbl[n].desc || '' : '')}</td></tr>`).join('')}</table></div>
      <fieldset id="ltDetails"${details ? '' : ' hidden'}><legend>Details</legend><div style="display:grid;grid-template-columns:auto 90px auto 90px;gap:4px 10px;align-items:center">
        <span>Global scale factor</span><input id="ltG" value="${esc(String(d.ltscale ?? 1))}"><span>Current object scale</span><input id="ltO" value="${esc(String(d.celtscale ?? 1))}">
        <span>ISO pen width</span><select id="ltPen"><option>1.0 mm</option><option>0.13 mm</option><option>0.18 mm</option><option>0.25 mm</option><option>0.35 mm</option><option>0.5 mm</option><option>0.7 mm</option></select><span></span><span></span></div>
        <label class="chk"><input type="checkbox" id="ltPs"${A.getVar('PSLTSCALE') !== 0 ? ' checked' : ''}> Use paper space units for scaling</label></fieldset>
      <div class="row"><span class="spacer"></span><button class="btn" data-x>Cancel</button><button class="btn primary" id="ltOk">OK</button></div>`));
    const sel = () => c.querySelectorAll('[data-lt]').forEach((r) => r.classList.toggle('sel', r.getAttribute('data-lt') === pick));
    c.querySelectorAll('[data-lt]').forEach((r) => { r.onclick = () => { pick = r.getAttribute('data-lt'); sel(); }; r.ondblclick = () => { pick = r.getAttribute('data-lt'); q(c, '#ltCur').textContent = pick; }; });
    q(c, '#ltSet').onclick = () => { q(c, '#ltCur').textContent = pick; };
    q(c, '#ltFilt').onchange = () => { ltFilt.mode = q(c, '#ltFilt').value; A.closeDialog(); C.LINETYPE(); };
    q(c, '#ltInv').onchange = () => { ltFilt.inv = q(c, '#ltInv').checked; A.closeDialog(); C.LINETYPE(); };
    q(c, '#ltDet').onclick = () => { details = !details; store('ltDetails', details); q(c, '#ltDetails').hidden = !details; q(c, '#ltDet').textContent = details ? 'Hide details' : 'Show details'; };
    q(c, '#ltDel').onclick = () => { if (/^(bylayer|byblock|continuous)$/i.test(pick)) { A.echo(`${pick} cannot be deleted.`); return; } if (d.ents.some((e) => e.ltype === pick) || d.layers.some((l) => l.ltype === pick)) { A.echo(`Linetype "${pick}" is in use.`); return; } A.editDoc((dd) => { const t = { ...LT.linetypeTable(dd) }; delete t[pick]; dd.linetypes = t; }); A.closeDialog(); C.LINETYPE(); };
    q(c, '#ltLoad').onclick = () => {
      const have = LT.linetypeTable(doc()); const lib = Object.keys(LT.LINETYPE_LIBRARY).filter((n) => n !== 'Continuous');
      const cc = wire(A.openDialog(`${head('Load or Reload Linetypes')}<div class="row"><button class="btn" id="llFile">File…</button><span class="opt-note">Built-in library</span></div>
        <div style="max-height:260px;overflow:auto;border:1px solid var(--line)">${lib.map((n) => `<label class="chk" style="display:block;padding:1px 6px"><input type="checkbox" data-ll="${esc(n)}"> ${esc(n)} <span style="opacity:.6">${esc(LT.LINETYPE_LIBRARY[n].desc || '')}${have[n] ? ' (loaded)' : ''}</span></label>`).join('')}</div>
        <div class="row"><span class="spacer"></span><button class="btn" data-x>Cancel</button><button class="btn primary" id="llOk">OK</button></div>`));
      q(cc, '#llOk').onclick = () => { const ns = [...cc.querySelectorAll('[data-ll]')].filter((b) => b.checked).map((b) => b.getAttribute('data-ll')); if (ns.length) A.editDoc((dd) => { const t = { ...LT.linetypeTable(dd) }; for (const n of ns) t[n] = { ...LT.LINETYPE_LIBRARY[n], pattern: LT.LINETYPE_LIBRARY[n].pattern.slice() }; dd.linetypes = t; }); A.closeDialog(); C.LINETYPE(); };
      q(cc, '#llFile').onclick = async () => { const f = LT.IO.pickFile ? await LT.IO.pickFile('.lin,text/plain') : null; if (!f) return; const got = LT.IO.parseLin(f.text); if (Object.keys(got).length) A.editDoc((dd) => { dd.linetypes = { ...LT.linetypeTable(dd), ...got }; }); A.closeDialog(); C.LINETYPE(); };
    };
    q(c, '#ltOk').onclick = () => {
      const nc = q(c, '#ltCur').textContent, g = +q(c, '#ltG').value, o = +q(c, '#ltO').value;
      A.editDoc((dd) => { if (/^bylayer$/i.test(nc)) delete dd.celtype; else dd.celtype = nc; if (g > 0) dd.ltscale = g; if (o > 0) { if (o === 1) delete dd.celtscale; else dd.celtscale = o; } });
      try { A.setVar('PSLTSCALE', q(c, '#ltPs').checked ? 1 : 0); } catch { /* */ }
      A.closeDialog(); A.resetGeom && A.resetGeom(); A.scheduleDraw(true); A.refreshChips();
    };
  };

  // ---------------------------------------------------------------- Lineweight Settings (LWEIGHT; -LWEIGHT on the command line)
  if (CMDS.LWEIGHT && !CMDS['-LWEIGHT']) CMDS['-LWEIGHT'] = CMDS.LWEIGHT;
  C.LWEIGHT = () => {
    const d = doc(), inch = A.getVar('LWUNITS') === 0, cur = d.celweight == null ? -1 : d.celweight, def = A.getVar('LWDEFAULT') ?? 25;
    const name = (v) => (v === -1 ? 'ByLayer' : v === -2 ? 'ByBlock' : v === -3 ? 'Default' : inch ? `${(v / 2540).toFixed(3)}"` : `${(v / 100).toFixed(2)} mm`);
    const list = [-1, -2, -3, ...LT.LINEWEIGHTS];
    const c = wire(A.openDialog(`${head('Lineweight Settings')}
      <div style="display:grid;grid-template-columns:180px 1fr;gap:10px">
        <div><div>Lineweights</div><select id="lwL" size="10" style="width:170px">${list.map((v) => `<option value="${v}"${v === cur ? ' selected' : ''}>${esc(name(v))}</option>`).join('')}</select></div>
        <div><fieldset><legend>Units for listing</legend><label class="chk"><input type="radio" name="lwU" id="lwMm"${inch ? '' : ' checked'}> Millimeters (mm)</label><br><label class="chk"><input type="radio" name="lwU" id="lwIn"${inch ? ' checked' : ''}> Inches (in)</label></fieldset>
          <label class="chk"><input type="checkbox" id="lwD"${d.lwdisplay ? ' checked' : ''}> Display Lineweight</label>
          <label>Default <select id="lwDef">${LT.LINEWEIGHTS.map((v) => `<option value="${v}"${v === def ? ' selected' : ''}>${esc(name(v))}</option>`).join('')}</select></label>
          <label>Adjust Display Scale <input type="range" id="lwS" min="1" max="10" value="${store('lwScale') || 3}"></label></div></div>
      <div class="opt-note">Current Lineweight: ${esc(name(cur))}</div>
      <div class="row"><span class="spacer"></span><button class="btn" data-x>Cancel</button><button class="btn primary" id="lwOk">OK</button></div>`));
    q(c, '#lwOk').onclick = () => {
      const v = +q(c, '#lwL').value; A.setVar('CELWEIGHT', v); A.setVar('LWUNITS', q(c, '#lwIn').checked ? 0 : 1); A.setVar('LWDEFAULT', +q(c, '#lwDef').value); store('lwScale', +q(c, '#lwS').value);
      if (!!q(c, '#lwD').checked !== !!doc().lwdisplay) A.setToggle('lwt', !!q(c, '#lwD').checked);
      A.closeDialog(); A.refreshChips(); A.scheduleDraw(true);
    };
  };

  // ---------------------------------------------------------------- SCALELISTEDIT (the viewport / plot scale list)
  const saved = store('scalelist'); if (Array.isArray(saved) && saved.length) LY.STD_SCALES.splice(0, LY.STD_SCALES.length, ...saved.filter((x) => Array.isArray(x) && x[1] > 0));
  C.SCALELISTEDIT = () => {
    let list = LY.STD_SCALES.map((x) => x.slice()), pick = 0;
    const draw = (c) => { const b = q(c, '#slL'); b.innerHTML = list.map(([n], i) => `<option value="${i}"${i === pick ? ' selected' : ''}>${esc(n)}</option>`).join(''); };
    const c = wire(A.openDialog(`${head('Edit Drawing Scales')}
      <div style="display:grid;grid-template-columns:1fr auto;gap:8px"><select id="slL" size="14" style="width:220px"></select>
      <div style="display:flex;flex-direction:column;gap:4px"><button class="btn" id="slAdd">Add…</button><button class="btn" id="slEd">Edit…</button><button class="btn" id="slUp">Move Up</button><button class="btn" id="slDn">Move Down</button><button class="btn" id="slDel">Delete</button><button class="btn" id="slRes">Reset</button></div></div>
      <div class="row"><span class="spacer"></span><button class="btn" data-x>Cancel</button><button class="btn primary" id="slOk">OK</button></div>`));
    draw(c); q(c, '#slL').onchange = () => { pick = +q(c, '#slL').value; };
    const edit = (i) => { const old = list[i] || ['1:1', 1]; const nm = window.prompt ? window.prompt('Name appearing in the scale list (e.g. 1:25)', old[0]) : null; if (!nm) return; const r = LY.parseScale(nm); const v = r > 0 ? r : old[1]; if (i == null) { list.push([nm.trim(), v]); pick = list.length - 1; } else list[i] = [nm.trim(), v]; draw(c); };
    q(c, '#slAdd').onclick = () => edit(null); q(c, '#slEd').onclick = () => edit(pick);
    q(c, '#slUp').onclick = () => { if (pick > 0) { [list[pick - 1], list[pick]] = [list[pick], list[pick - 1]]; pick--; draw(c); } };
    q(c, '#slDn').onclick = () => { if (pick < list.length - 1) { [list[pick + 1], list[pick]] = [list[pick], list[pick + 1]]; pick++; draw(c); } };
    q(c, '#slDel').onclick = () => { if (list.length > 1) { list.splice(pick, 1); pick = Math.max(0, pick - 1); draw(c); } };
    q(c, '#slRes').onclick = () => { list = LY.STD_SCALES_DEFAULT.map((x) => x.slice()); pick = 0; draw(c); };
    q(c, '#slOk').onclick = () => { LY.STD_SCALES.splice(0, LY.STD_SCALES.length, ...list); store('scalelist', list); A.closeDialog(); A.refreshChips(); };
  };

  // ---------------------------------------------------------------- HYPERLINK (Ctrl+K)
  C.HYPERLINK = async (c) => {
    const ids = await c.select('Select objects:'); if (!ids || !ids.length) return;
    const ents = ids.map((id) => c.get(id)).filter(Boolean); const cur = ents[0].hyperlink || '', curD = ents[0].hyperlinkDesc || '';
    const r = await ask(`${head('Insert Hyperlink')}
      <label>Text to display <input id="hyD" value="${esc(curD)}" style="width:300px"></label>
      <label>Type the file or web page name <input id="hyU" value="${esc(cur)}" style="width:300px" placeholder="https://… or a file name"></label>
      <div class="row">${cur ? '<button class="btn" id="hyRm">Remove Link</button><button class="btn" id="hyGo">Open</button>' : ''}<span class="spacer"></span><button class="btn" data-x>Cancel</button><button class="btn primary" id="hyOk">OK</button></div>`, (cc, done) => {
      q(cc, '#hyOk').onclick = () => done({ url: q(cc, '#hyU').value.trim(), desc: q(cc, '#hyD').value.trim() });
      if (cur) { q(cc, '#hyRm').onclick = () => done({ url: '' }); q(cc, '#hyGo').onclick = () => { try { const base = A.getVar('HYPERLINKBASE') || ''; window.open(/^[a-z]+:/i.test(cur) ? cur : base + cur, '_blank', 'noopener'); } catch { /* */ } }; }
    });
    if (!r) return;
    for (const e of ents) { const u = { ...e }; if (r.url) { u.hyperlink = r.url; if (r.desc) u.hyperlinkDesc = r.desc; else delete u.hyperlinkDesc; } else { delete u.hyperlink; delete u.hyperlinkDesc; } c.update(u); }
    c.msg(r.url ? `Hyperlink attached to ${ents.length} object(s).` : 'Hyperlink removed.'); c.clearSel();
  };

  // ---------------------------------------------------------------- unreconciled new layers (LAYEREVAL, LAYERNOTIFY)
  A.layerCheck = (bit) => {
    const ev = A.getVar('LAYEREVAL') | 0, nt = A.getVar('LAYERNOTIFY') | 0; if (!ev || !(nt & bit)) return 0;
    if (!(doc().vars || {}).LAYERBASE) { doc().vars = { ...(doc().vars || {}), LAYERBASE: doc().layers.map((l) => l.name) }; return 0; } // the layers there when checking began
    const base = new Set(doc().vars.LAYERBASE); const fresh = doc().layers.filter((l) => !base.has(l.name) && (ev === 2 || l.xref)).map((l) => l.name);
    if (fresh.length) A.echo(`Unreconciled new layers exist in the drawing: ${fresh.slice(0, 8).join(', ')}${fresh.length > 8 ? ' …' : ''}. LAYRECONCILE marks them as reviewed.`, 'err');
    return fresh.length;
  };
  C.LAYRECONCILE = (c) => { c.editDoc((d) => { d.vars = { ...(d.vars || {}), LAYERBASE: d.layers.map((l) => l.name) }; }); c.msg('All layers reconciled.'); };
  { const pl = C.PLOT; if (pl) C.PLOT = (c) => { A.layerCheck(1); return pl(c); }; }

  // ---------------------------------------------------------------- layouts: from a template, export to model; plot details
  C.LAYOUTTEMPLATE = async (c) => {
    const f = A.pickFile ? await A.pickFile('.dxf,.2dcad,.dwt,.json') : null; if (!f) return;
    let src; try { src = /^\s*0\s*\r?\n\s*SECTION/.test(f.text) ? A.parseDXF(f.text) : JSON.parse(f.text); } catch (e) { c.msg(`Could not read ${f.name}: ${e.message}`); return; }
    const lays = (src.layouts || []).filter((l) => l && l.name); if (!lays.length) { c.msg(`${f.name} has no layouts.`); return; }
    const nm = lays.length === 1 ? lays[0].name : await c.string(`Enter layout(s) to insert [${lays.map((l) => l.name).join('/')}] <${lays[0].name}>:`, { default: lays[0].name, spaces: true });
    const L0 = lays.find((l) => l.name.toLowerCase() === String(nm || '').trim().toLowerCase()) || lays[0];
    const name = (doc().layouts || []).some((l) => l.name === L0.name) ? LY.uniqueLayoutName(doc(), L0.name) : L0.name;
    c.editDoc((d) => { d.layouts = [...(d.layouts || []), { ...JSON.parse(JSON.stringify({ ...L0, ents: L0.ents === null ? [] : L0.ents || [] })), name }]; });
    A.refreshTabs && A.refreshTabs(); c.msg(`Layout "${name}" added from ${f.name}.`);
  };
  C.EXPORTLAYOUT = async (c) => {
    const lay = A.curLayout(); if (!lay) { c.msg('EXPORTLAYOUT works on a layout tab.'); return; }
    const d = doc(), out = [];
    const clone = (e) => { const o = JSON.parse(JSON.stringify(e)); delete o.id; return o; };
    for (const e of LY.paperEnts(d, lay)) if (e && e.type !== 'viewport') out.push(clone(e));
    for (const vp of lay.viewports || []) {
      if (vp.on === false) continue; const r = LY.vpModelRect(vp), M = LY.vpMatrix(vp);
      for (const e of LY.modelEnts(d)) { let b; try { b = G.bbox(e, d); } catch { continue; } if (!b || b[2] < r[0] || b[0] > r[2] || b[3] < r[1] || b[1] > r[3]) continue; try { out.push(clone(G.transform(e, M))); } catch { /* */ } }
    }
    const fixed = A.fileName().replace(/\.[^.]*$/, '') + `_${lay.name}.dwg`;
    const blocks = JSON.parse(JSON.stringify(d.blocks || {})), layers = JSON.parse(JSON.stringify(d.layers)), styles = { textStyles: d.textStyles, dimStyles: d.dimStyles, linetypes: d.linetypes };
    A.newFromTemplate(null); const nd = doc(); nd.blocks = blocks; nd.layers = layers; Object.assign(nd, JSON.parse(JSON.stringify(styles)));
    A.addToSpace('model', out.map((e) => ({ ...e, id: G.newId() })));
    A.echo(`Layout "${lay.name}" exported to model space of a new drawing (${out.length} objects). Save it as ${fixed}.`, 'ok');
  };
  const plotLog = [];
  for (const k of ['PLOT', 'PUBLISH']) { const f0 = C[k]; if (f0) C[k] = async (c) => { const t = Date.now(), lay = A.curLayout(); try { await f0(c); plotLog.push({ t, what: k, layout: lay ? lay.name : 'Model', ok: true }); } catch (e) { plotLog.push({ t, what: k, layout: lay ? lay.name : 'Model', ok: false }); throw e; } }; }
  C.VIEWDETAILS = () => {
    wire(A.openDialog(`${head('Plot and Publish Details')}<div style="max-height:300px;overflow:auto;min-width:420px">${plotLog.length ? plotLog.slice().reverse().map((p) => `<div class="opt-note"><b>${esc(p.layout)}</b> · ${esc(p.what === 'PUBLISH' ? 'Batch plot' : 'Plot')} · ${esc(new Date(p.t).toLocaleTimeString())} · ${p.ok ? 'finished' : 'stopped'}</div>`).join('') : '<div class="opt-note">Nothing has been plotted in this session.</div>'}</div><div class="row"><span class="spacer"></span><button class="btn primary" data-x>Close</button></div>`));
  };

  // ---------------------------------------------------------------- Tool palettes (Ctrl+3) and the content browser (Ctrl+2)
  const TP_TOOLS = { Draw: ['LINE', 'PLINE', 'CIRCLE', 'ARC', 'RECTANG', 'POLYGON', 'ELLIPSE', 'SPLINE', 'HATCH', 'MTEXT'], Modify: ['MOVE', 'COPY', 'ROTATE', 'SCALE', 'MIRROR', 'OFFSET', 'TRIM', 'EXTEND', 'FILLET', 'ARRAY'], Annotate: ['DIMLINEAR', 'DIMALIGNED', 'DIMRADIUS', 'DIMANGULAR', 'MLEADER', 'TABLE'] };
  C.TOOLPALETTES = () => {
    const d = doc(); const tab = store('tpTab') || 'Blocks';
    const tabs = ['Blocks', 'Hatches', ...Object.keys(TP_TOOLS)];
    const items = tab === 'Blocks' ? Object.keys(d.blocks || {}).filter((n) => !n.startsWith('*') && !(d.blocks[n] || {}).xref && !n.includes('|')).map((n) => ({ label: n, run: () => A.runCommand('-INSERT') || A.afterRun(() => A.resolve && A.resolve(n)) }))
      : tab === 'Hatches' ? ['SOLID', 'ANSI31', 'ANSI32', 'ANSI37', 'AR-CONC', 'AR-SAND', 'AR-B816', 'BRICK', 'EARTH', 'GRAVEL', 'HEX', 'NET'].filter((n) => n === 'SOLID' || HT.PATTERNS[n]).map((n) => ({ label: n, run: () => { try { A.settings.hpName = n; } catch { /* */ } A.runCommand('HATCH'); } }))
        : TP_TOOLS[tab].map((n) => ({ label: n, run: () => A.runCommand(n) }));
    const c = wire(A.openDialog(`${head('Tool Palettes')}<div class="opt-tabs">${tabs.map((t) => `<button class="opt-tab${t === tab ? ' on' : ''}" data-tp="${esc(t)}">${esc(t)}</button>`).join('')}</div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:4px;min-width:420px;max-height:320px;overflow:auto">${items.length ? items.map((it, i) => `<button class="btn" data-ti="${i}">${esc(it.label)}</button>`).join('') : '<div class="opt-note">No blocks in this drawing yet.</div>'}</div>`));
    c.querySelectorAll('[data-tp]').forEach((b) => (b.onclick = () => { store('tpTab', b.getAttribute('data-tp')); A.closeDialog(); C.TOOLPALETTES(); }));
    c.querySelectorAll('[data-ti]').forEach((b) => (b.onclick = () => { const it = items[+b.getAttribute('data-ti')]; A.closeDialog(); it.run(); }));
  };
  C.ADCENTER = async () => {
    const f = A.pickFile ? await A.pickFile('.dxf,.2dcad,.json') : null; if (!f) return;
    let src; try { src = /^\s*0\s*\r?\n\s*SECTION/.test(f.text) ? A.parseDXF(f.text) : JSON.parse(f.text); } catch (e) { A.echo(`Could not read ${f.name}: ${e.message}`, 'err'); return; }
    const kinds = { Blocks: Object.keys(src.blocks || {}).filter((n) => !n.startsWith('*') && !n.includes('|')), Layers: (src.layers || []).map((l) => l.name), Linetypes: Object.keys(src.linetypes || {}), 'Text Styles': Object.keys(src.textStyles || {}), 'Dimension Styles': Object.keys(src.dimStyles || {}), Layouts: (src.layouts || []).map((l) => l.name) };
    const c = wire(A.openDialog(`${head(`Content Browser — ${f.name}`)}<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;min-width:480px;max-height:360px;overflow:auto">${Object.entries(kinds).map(([k, list]) => `<fieldset><legend>${esc(k)} (${list.length})</legend>${list.slice(0, 60).map((n) => `<label class="chk" style="display:block"><input type="checkbox" data-k="${esc(k)}" data-n="${esc(n)}"> ${esc(n)}</label>`).join('')}</fieldset>`).join('')}</div>
      <div class="row"><span class="opt-note">Tick what to add to this drawing.</span><span class="spacer"></span><button class="btn" data-x>Close</button><button class="btn primary" id="adAdd">Add to Drawing</button></div>`));
    q(c, '#adAdd').onclick = () => {
      const pick = [...c.querySelectorAll('[data-k]')].filter((b) => b.checked).map((b) => [b.getAttribute('data-k'), b.getAttribute('data-n')]); let n = 0;
      A.editDoc((d) => {
        for (const [k, nm] of pick) {
          if (k === 'Blocks' && !(d.blocks || {})[nm]) { d.blocks = { ...(d.blocks || {}), [nm]: JSON.parse(JSON.stringify(src.blocks[nm])) }; n++; }
          if (k === 'Layers' && !d.layers.some((l) => l.name === nm)) { d.layers.push({ ...JSON.parse(JSON.stringify(src.layers.find((l) => l.name === nm))), locked: false }); n++; }
          if (k === 'Linetypes') { d.linetypes = { ...LT.linetypeTable(d), [nm]: JSON.parse(JSON.stringify(src.linetypes[nm])) }; n++; }
          if (k === 'Text Styles') { d.textStyles = { ...(d.textStyles || {}), [nm]: JSON.parse(JSON.stringify(src.textStyles[nm])) }; n++; }
          if (k === 'Dimension Styles') { d.dimStyles = { ...(d.dimStyles || {}), [nm]: JSON.parse(JSON.stringify(src.dimStyles[nm])) }; n++; }
          if (k === 'Layouts' && !(d.layouts || []).some((l) => l.name === nm)) { const L0 = src.layouts.find((l) => l.name === nm); d.layouts = [...(d.layouts || []), JSON.parse(JSON.stringify({ ...L0, ents: L0.ents || [] }))]; n++; }
        }
      });
      A.closeDialog(); A.refreshLayers(); A.echo(`${n} item(s) added from ${f.name}.`, 'ok');
    };
  };

  // ---------------------------------------------------------------- Lock UI (LOCKUI) and UCS icon properties
  A.lockUI = (on) => { const v = on == null ? (A.getVar('LOCKUI') ? 0 : 15) : on ? 15 : 0; A.setVar('LOCKUI', v); document.body.classList.toggle('ui-locked', !!v); A.echo(v ? 'Palette and toolbar positions locked (LOCKUI).' : 'Palettes and toolbars unlocked.'); };
  if (A.getVar('LOCKUI')) document.body.classList.add('ui-locked');
  C.LOCKUI = (c) => { A.lockUI(); void c; };
  C.UCSICONPROPS = () => {
    const sz = A.getVar('UCSICONSIZE') ?? 50, col = A.getVar('UCSICONCOLOR') ?? 0;
    const c = wire(A.openDialog(`${head('UCS Icon')}<label>Icon size <input type="range" id="uiS" min="5" max="95" value="${sz}"> <span id="uiV">${sz}</span></label>
      <label>Model space icon color (0 = default, 1-255) <input id="uiC" value="${col}" style="width:60px"></label>
      <div class="row"><span class="spacer"></span><button class="btn" data-x>Cancel</button><button class="btn primary" id="uiOk">OK</button></div>`));
    q(c, '#uiS').oninput = () => { q(c, '#uiV').textContent = q(c, '#uiS').value; };
    q(c, '#uiOk').onclick = () => { A.setVar('UCSICONSIZE', +q(c, '#uiS').value); const cc = Math.round(+q(c, '#uiC').value); if (cc >= 0 && cc <= 255) A.setVar('UCSICONCOLOR', cc); A.closeDialog(); A.scheduleDraw(true); };
  };

  // ---------------------------------------------------------------- keys: F4 / F6 flags, Ctrl+Q, Ctrl+K, Ctrl+Shift+H, Ctrl+Home, Ctrl+F2, Alt key tips
  const flags = { osnap3d: false, ducs: false }; let tips = null;
  const clearTips = () => { if (!tips) return; document.body.classList.remove('keytips'); for (const b of tips.btns) delete b.dataset.kt; tips = null; };
  function showTips() {
    const btns = [...document.querySelectorAll('.rb-tab')].filter((b) => !b.hidden); if (!btns.length) return;
    const used = new Set(); for (const b of btns) { const w = String(b.textContent || '').toUpperCase().replace(/[^A-Z]/g, ''); let k = [...w].find((ch) => !used.has(ch)) || ''; used.add(k); b.dataset.kt = k; }
    document.body.classList.add('keytips'); tips = { btns };
  }
  function keys(e, o) {
    if (e.key === 'AltTips') { if (tips) clearTips(); else showTips(); return true; }
    if (tips) {
      const k = String(e.key || '').toUpperCase();
      if (k === 'ESCAPE') { clearTips(); e.preventDefault(); return true; }
      if (/^[A-Z]$/.test(k)) { const b = tips.btns.find((x) => x.dataset.kt === k); clearTips(); if (b) { e.preventDefault(); b.click(); return true; } }
      else if (k !== 'ALT') clearTips();
    }
    const k = String(e.key || '').toLowerCase();
    if (e.key === 'F4' && !o.mod) { e.preventDefault(); flags.osnap3d = !flags.osnap3d; A.echo(`<3D Object Snap ${flags.osnap3d ? 'on' : 'off'}> (no effect in 2D)`); return true; }
    if (e.key === 'F6' && !o.mod) { e.preventDefault(); flags.ducs = !flags.ducs; A.echo(`<Dynamic UCS ${flags.ducs ? 'on' : 'off'}> (no effect in 2D)`); return true; }
    if (!o.mod || (o.typing && !o.inCmd)) return false;
    if (e.key === 'F2') { e.preventDefault(); A.runCommand('TEXTSCR'); return true; }
    if (k === 'q' && !e.shiftKey) { e.preventDefault(); A.runCommand('QUIT'); return true; }
    if (k === 'k' && !e.shiftKey) { e.preventDefault(); A.runCommand('HYPERLINK'); return true; }
    if (k === 'h' && e.shiftKey) { e.preventDefault(); A.togglePalettes(); return true; }
    if (e.key === 'Home') { e.preventDefault(); A.activateTab(-1); return true; }
    return false;
  }

  // ---------------------------------------------------------------- command line: customize button and right-click menu
  const dockEl = document.querySelector('#cmdDock');
  const applyTransp = (v) => { if (dockEl && dockEl.style) dockEl.style.opacity = String(1 - Math.max(0, Math.min(90, v || 0)) / 100); };
  applyTransp(store('cmdTransp') || 0);
  const histLinesItem = () => ({ label: `Lines of Prompt History (${A.getVar('CMDHISTLINES') ?? 3})…`, run: () => { const v = window.prompt ? window.prompt('Lines of prompt history (0-50)', String(A.getVar('CMDHISTLINES') ?? 3)) : null; const n = Math.round(+v); if (v != null && n >= 0 && n <= 50) A.setVar('CMDHISTLINES', n); } });
  const inputItems = () => { const o = A.acOptions ? A.acOptions() : {}; const t = (label, k) => ({ label: `${o[k] === false ? '  ' : '✓ '}${label}`, run: () => A.acOptions({ [k]: o[k] === false }) });
    return [t('AutoCorrect', 'autocorrect'), t('Search Synonyms', 'synonyms'), t('Search Content', 'content'), t('Mid-string Search', 'mid'), { label: 'Delay Time…', run: () => A.runCommand('INPUTSEARCHOPTIONS') }]; };
  const transpItem = () => ({ label: 'Transparency…', run: () => {
    const cur = store('cmdTransp') || 0;
    const c = wire(A.openDialog(`${head('Transparency')}<label>Command line transparency <input type="range" id="trR" min="0" max="90" value="${cur}"> <span id="trV">${cur}%</span></label><div class="row"><span class="spacer"></span><button class="btn" data-x>Cancel</button><button class="btn primary" id="trOk">OK</button></div>`));
    const r = q(c, '#trR'); r.oninput = () => { q(c, '#trV').textContent = `${r.value}%`; applyTransp(+r.value); };
    q(c, '#trOk').onclick = () => { store('cmdTransp', +r.value); A.closeDialog(); };
    A.onDialogClose && A.onDialogClose(() => applyTransp(store('cmdTransp') || 0));
  } });
  A.cmdLineMenu = (x, y) => A.popupMenu(x, y, [{ label: 'Input Settings', sub: inputItems() }, histLinesItem(), transpItem(), { label: 'Options…', run: () => A.runCommand('OPTIONS') }], 'Customize');
  const row = document.querySelector('#cmdRow'), hb = document.querySelector('#cmdHistBtn');
  if (row && hb && typeof row.insertBefore === 'function') {
    const b = A.h('button', { class: 'mini', id: 'cmdCust', title: 'Customize the command line' }, '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>');
    b.addEventListener('click', () => { const r = b.getBoundingClientRect(); A.cmdLineMenu(r.left, r.top - 150); });
    row.insertBefore(b, hb);
  }
  const recentItems = () => { const L0 = A.recentCmds ? A.recentCmds() : []; return L0.length ? L0.slice(0, 10).map((n) => ({ label: n, run: () => A.runCommand(n) })) : [{ label: 'No commands yet', disabled: true }]; };
  const cmdCtx = (ev) => {
    ev.preventDefault(); ev.stopPropagation && ev.stopPropagation();
    A.popupMenu(ev.clientX, ev.clientY, [{ label: 'Recent Commands', sub: recentItems() }, { label: 'Input Settings', sub: inputItems() },
      { label: 'Copy History', run: () => { try { navigator.clipboard.writeText(A.historyText()); A.echo('History copied to the clipboard.'); } catch { /* */ } } },
      { label: 'Paste', run: async () => { try { const t = await navigator.clipboard.readText(); A.setCmdText((A.cmdIn.value || '') + t.split(/\r?\n/)[0]); } catch { /* */ } } },
      { label: 'Paste to Command Line', run: async () => { try { const t = await navigator.clipboard.readText(); A.setCmdText(t.split(/\r?\n/)[0]); } catch { /* */ } } },
      '-', histLinesItem(), transpItem(), { label: 'Options…', run: () => A.runCommand('OPTIONS') }].filter((x) => x !== '-'), 'Command Line');
  };
  for (const el of [row, A.histEl]) if (el && el.addEventListener) el.addEventListener('contextmenu', cmdCtx);
  A.cmdCtx = cmdCtx;

  // ---------------------------------------------------------------- block units: a block made in other units is scaled on insert (INSUNITS)
  const MM = { Inches: 25.4, Feet: 304.8, Millimeters: 1, Centimeters: 10, Meters: 1000, Kilometers: 1e6, Miles: 1609344, Microinches: 25.4e-6, Mils: 0.0254, Yards: 914.4, Decimeters: 100 };
  const INS = ['Unitless', 'Inches', 'Feet', 'Miles', 'Millimeters', 'Centimeters', 'Meters', 'Kilometers', 'Microinches', 'Mils', 'Yards'];
  function onNew(n) {
    if (!n || n.type !== 'insert' || n.uf != null) return n;
    const b = (doc().blocks || {})[n.block]; const bu = b && b.units; const tu = INS[A.getVar('INSUNITS') | 0];
    if (!bu || !MM[bu] || !tu || !MM[tu] || bu === tu) return n;
    const k = MM[bu] / MM[tu]; return { ...n, sx: (n.sx ?? 1) * k, sy: (n.sy ?? 1) * k, uf: k };
  }

  return { closeAll, times, keys, flags, onNew, layerCheck: (b) => A.layerCheck(b), lockUI: (v) => A.lockUI(v) };
}

void G; void P; void RENDER;
