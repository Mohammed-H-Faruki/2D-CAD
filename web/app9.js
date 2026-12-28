// 2DCAD — round 9 screens: Options dialog (persisted), named views, Find and Replace, script runner and
// recorder, automatic save with recovery. Gets the app's internals through the `A` object passed to install().
import * as R from './r9geom.js';
import { findReplace } from './r9.js';
import * as RC from './recovery.js';

export const OPT_DEFAULTS = {
  bg: '#212932', cursorColor: '#ebf0f5', cursorSize: 5,
  saveFmt: 'dwg:R2018', autosave: 10,
  aperture: 10, markerSize: 6, markerColor: '#45f545',
  pickbox: 3, gripSize: 5, selPreview: true,
  rightClick: 'menu', dblEdit: true,
};
const KEY = '2dcad.options', AUTO = '2dcad.autosave';
export function loadOptions() {
  let o = {};
  try { o = JSON.parse(globalThis.localStorage ? globalThis.localStorage.getItem(KEY) || '{}' : '{}') || {}; } catch { o = {}; }
  const out = { ...OPT_DEFAULTS };
  for (const k of Object.keys(OPT_DEFAULTS)) if (o[k] !== undefined && typeof o[k] === typeof OPT_DEFAULTS[k]) out[k] = o[k];
  if (out.bg === '#1b1f24') out.bg = OPT_DEFAULTS.bg; // the earlier default background
  if (out.markerColor === '#ffb347') out.markerColor = OPT_DEFAULTS.markerColor; // the earlier default snap marker color
  return out;
}
export function saveOptions(o) { try { globalThis.localStorage && globalThis.localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* no storage */ } }

/** Script text → the inputs it types: every space or line end is an Enter; ';' starts a comment line; text prompts keep spaces. */
export function scriptTokens(text) {
  const out = [];
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  for (const line of lines) {
    const m = /^\s*;(PAUSE|MESSAGE)\b ?(.*)$/i.exec(line); // action recorder requests (ACTUSERINPUT / ACTUSERMESSAGE)
    if (m) { if (/^PAUSE$/i.test(m[1])) out.push({ pause: true }); else out.push({ message: m[2] }); continue; }
    if (/^\s*;/.test(line)) continue;
    out.push({ line });
  }
  return out;
}

export function install(A) {
  const { h, esc } = A;
  let stored = false; try { stored = !!(globalThis.localStorage && globalThis.localStorage.getItem(KEY)); } catch { stored = false; }
  let opts = loadOptions();
  if (!stored) { opts.cursorSize = A.settings.cursorSize; opts.rightClick = A.settings.rightEnter ? 'enter' : 'menu'; }
  A.applyOptions(opts);

  // ---------------------------------------------------------------- Options dialog
  function optionsDialog() {
    const o = { ...opts, cursorSize: A.settings.cursorSize, rightClick: A.settings.rightEnter ? 'enter' : 'menu' };
    const tabs = [['disp', 'Display'], ['save', 'Open and Save'], ['draft', 'Drafting'], ['sel', 'Selection'], ['user', 'User Preferences']];
    const c = A.openDialog(`<div class="card-head"><span>Options</span><button class="mini" data-x>×</button></div>
      <div class="opt-tabs">${tabs.map(([k, t], i) => `<button class="opt-tab${i ? '' : ' on'}" data-tab="${k}">${t}</button>`).join('')}</div>
      <div class="opt-pane" data-pane="disp">
        <label>Drawing area background <input type="color" id="oBg" value="${esc(o.bg)}"></label>
        <label>Crosshair color <input type="color" id="oCur" value="${esc(o.cursorColor)}"></label>
        <label>Crosshair size (% of screen) <input type="number" id="oCs" min="1" max="100" value="${o.cursorSize}" style="width:70px"></label>
      </div>
      <div class="opt-pane" data-pane="save" hidden>
        <label>Save as <select id="oFmt">
          <option value="twod">2DCAD drawing (*.2dcad)</option><option value="dwg:R2018">DWG 2018 format (*.dwg)</option><option value="dwg:R2013">DWG 2013 format (*.dwg)</option>
          <option value="dwg:R2010">DWG 2010 format (*.dwg)</option><option value="dwg:R2007">DWG 2007 format (*.dwg)</option><option value="dwg:R2004">DWG 2004 format (*.dwg)</option>
          <option value="dwg:R2000">DWG 2000 format (*.dwg)</option><option value="dxf:R2000">DXF 2000 format (*.dxf)</option><option value="dxf:R12">DXF R12 format (*.dxf)</option></select></label>
        <label>Automatic save every (minutes, 0 = off) <input type="number" id="oAuto" min="0" max="600" value="${o.autosave}" style="width:70px"></label>
        <div class="opt-note">Automatic saves are kept in this browser and offered for recovery the next time 2DCAD starts.</div>
      </div>
      <div class="opt-pane" data-pane="draft" hidden>
        <label>Snap aperture size (pixels) <input type="range" id="oAp" min="1" max="50" value="${o.aperture}"></label>
        <label>Snap marker size (pixels) <input type="range" id="oMs" min="3" max="20" value="${o.markerSize}"></label>
        <label>Snap marker color <input type="color" id="oMc" value="${esc(o.markerColor)}"></label>
      </div>
      <div class="opt-pane" data-pane="sel" hidden>
        <label>Pickbox size (pixels) <input type="range" id="oPb" min="1" max="20" value="${o.pickbox}"></label>
        <label>Grip size (pixels) <input type="range" id="oGs" min="2" max="12" value="${o.gripSize}"></label>
        <label>Selection preview (highlight under the cursor) <input type="checkbox" id="oSp"${o.selPreview ? ' checked' : ''}></label>
      </div>
      <div class="opt-pane" data-pane="user" hidden>
        <label>Right-click in the drawing area <select id="oRc"><option value="menu">Shortcut menu</option><option value="enter">Same as Enter</option></select></label>
        <label>Double-click editing <input type="checkbox" id="oDe"${o.dblEdit ? ' checked' : ''}></label>
      </div>
      <div class="row"><button class="btn" id="oReset">Defaults</button><span class="spacer"></span><button class="btn" data-x>Cancel</button><button class="btn" id="oApply">Apply</button><button class="btn primary" id="oOk">OK</button></div>`);
    const q = (s) => c.querySelector(s);
    if (q('#oFmt')) q('#oFmt').value = o.saveFmt;
    if (q('#oRc')) q('#oRc').value = o.rightClick;
    c.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => {
      c.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('on', x === b));
      c.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.getAttribute('data-pane') !== b.getAttribute('data-tab'); });
    }));
    const read = () => ({
      bg: q('#oBg').value, cursorColor: q('#oCur').value, cursorSize: Math.max(1, Math.min(100, +q('#oCs').value || 5)),
      saveFmt: q('#oFmt').value, autosave: Math.max(0, Math.min(600, +q('#oAuto').value || 0)),
      aperture: +q('#oAp').value, markerSize: +q('#oMs').value, markerColor: q('#oMc').value,
      pickbox: +q('#oPb').value, gripSize: +q('#oGs').value, selPreview: !!q('#oSp').checked,
      rightClick: q('#oRc').value, dblEdit: !!q('#oDe').checked,
    });
    const apply = () => { setOptions(read()); };
    c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = A.closeDialog));
    q('#oApply').onclick = apply;
    q('#oOk').onclick = () => { apply(); A.closeDialog(); };
    q('#oReset').onclick = () => { setOptions({ ...OPT_DEFAULTS }); A.closeDialog(); optionsDialog(); };
  }
  function setOptions(o) { opts = { ...OPT_DEFAULTS, ...o }; saveOptions(opts); A.applyOptions(opts); }

  // ---------------------------------------------------------------- named views
  function viewDialog() { // View Manager: Current, Model Views and Layout Views, with the selected view's properties
    const doc = A.doc, views = doc.views || [];
    const g = A.getView(), groups = [['Model Views', views.map((v, i) => [v, i]).filter(([v]) => v.space === 'model')], ['Layout Views', views.map((v, i) => [v, i]).filter(([v]) => v.space !== 'model')]];
    const row = (v, i) => `<div class="vm-row" data-i="${i}" style="padding-left:18px"><b>${esc(v.name)}</b></div>`;
    const c = A.openDialog(`<div class="card-head"><span>View Manager</span><button class="mini" data-x>×</button></div>
      <div style="display:grid;grid-template-columns:200px 1fr 120px;gap:10px">
        <div class="vm-list" style="max-height:260px;overflow:auto"><div class="vm-row" data-i="-1"><b>Current</b></div>${groups.map(([t, list]) => `<div class="opt-note">${t}</div>${list.length ? list.map(([v, i]) => row(v, i)).join('') : '<div class="opt-note" style="padding-left:18px">(none)</div>'}`).join('')}</div>
        <div id="vProps" class="opt-note" style="display:grid;grid-template-columns:110px 1fr;gap:2px 8px;align-content:start"></div>
        <div style="display:flex;flex-direction:column;gap:6px"><button class="btn primary" id="vSet">Set Current</button><button class="btn" id="vNewDlg">New…</button><button class="btn" id="vUpd">Update Layers</button><button class="btn" id="vDel">Delete</button></div>
      </div>
      <div class="row" style="display:none"><label>New view name <input id="vName" value="View${views.length + 1}" style="width:200px"></label><button class="btn" id="vNew">New</button></div>
      <div class="row"><span class="spacer"></span><button class="btn" data-x>Close</button></div>`);
    let pick = views.length ? 0 : -1;
    const f4 = (n) => String(Math.round(n * 1e4) / 1e4);
    const props = () => {
      const v = pick >= 0 ? (A.doc.views || [])[pick] : null, w = g.w && g.scale ? g.w / g.scale : 0, h = g.h && g.scale ? g.h / g.scale : 0;
      const rows = v ? [['Name', v.name], ['Category', v.category || '<None>'], ['UCS', v.ucs ? 'Unnamed' : 'World'], ['Layer snapshot', v.layers ? 'Yes' : 'No'], ['Center X', f4(v.cx)], ['Center Y', f4(v.cy)], ['Width', v.vw ? f4(v.vw) : '-'], ['Height', v.vh ? f4(v.vh) : '-']]
        : [['Name', 'Current'], ['Center X', f4(g.cx)], ['Center Y', f4(g.cy)], ['Width', f4(w)], ['Height', f4(h)]];
      const box = c.querySelector('#vProps'); if (box) box.innerHTML = rows.map(([k, val]) => `<span>${esc(k)}</span><span>${esc(String(val))}</span>`).join('');
    };
    const mark = () => { c.querySelectorAll('.vm-row').forEach((r) => r.classList.toggle('on', +r.getAttribute('data-i') === pick)); props(); };
    c.querySelectorAll('.vm-row').forEach((r) => { r.onclick = () => { pick = +r.getAttribute('data-i'); mark(); }; r.ondblclick = () => { pick = +r.getAttribute('data-i'); c.querySelector('#vSet').onclick(); }; });
    mark();
    c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = A.closeDialog));
    c.querySelector('#vSet').onclick = () => { const v = (A.doc.views || [])[pick]; if (v) { A.closeDialog(); setView(v); A.echo(`Restored view "${v.name}".`); } };
    c.querySelector('#vNew').onclick = () => { const n = c.querySelector('#vName').value.trim(); if (!n) return; saveView(n); viewDialog(); };
    c.querySelector('#vNewDlg').onclick = () => newViewDialog();
    c.querySelector('#vUpd').onclick = () => { const v = (A.doc.views || [])[pick]; if (!v) return; A.editDoc((d) => { d.views = (d.views || []).map((x) => (x === v ? { ...x, layers: layerSnap() } : x)); }); A.echo(`Layer snapshot of "${v.name}" updated.`); viewDialog(); };
    c.querySelector('#vDel').onclick = () => { const v = (A.doc.views || [])[pick]; if (!v) return; A.editDoc((d) => { d.views = (d.views || []).filter((x) => x !== v); if (!d.views.length) delete d.views; }); viewDialog(); };
  }
  const layerSnap = () => Object.fromEntries((A.doc.layers || []).map((l) => [l.name, { visible: l.visible !== false, frozen: !!l.frozen, locked: !!l.locked, color: l.color }]));
  function newViewDialog() {
    const views = A.doc.views || [], cats = [...new Set(views.map((v) => v.category).filter(Boolean))];
    const c = A.openDialog(`<div class="card-head"><span>New View</span><button class="mini" data-x>×</button></div>
      <label>View name: <input id="nvN" value="View${views.length + 1}" style="width:220px"></label>
      <label>View category: <input id="nvC" list="nvCats" value="" placeholder="&lt;None&gt;" style="width:220px"><datalist id="nvCats">${cats.map((k) => `<option value="${esc(k)}">`).join('')}</datalist></label>
      <fieldset><legend>Boundary</legend><label class="chk"><input type="radio" name="nvB" id="nvCur" checked> Current display</label> <label class="chk"><input type="radio" name="nvB" id="nvWin"> Define window</label></fieldset>
      <fieldset><legend>Settings</legend><label class="chk"><input type="checkbox" id="nvLay" checked> Save layer snapshot with view</label></fieldset>
      <div class="row"><span class="spacer"></span><button class="btn primary" id="nvOk">OK</button><button class="btn" data-x>Cancel</button></div>`);
    c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = () => viewDialog()));
    c.querySelectorAll('input').forEach((i) => i.addEventListener && i.addEventListener('keydown', (e) => e.stopPropagation()));
    c.querySelector('#nvOk').onclick = () => {
      const n = c.querySelector('#nvN').value.trim(); if (!n) return;
      const extra = { category: c.querySelector('#nvC').value.trim() || undefined, layers: c.querySelector('#nvLay').checked ? layerSnap() : undefined };
      if (c.querySelector('#nvWin').checked && A.startRun) {
        A.closeDialog();
        A.startRun('VIEW', async (cc) => {
          const p1 = await cc.point('Specify first corner:'); if (!Array.isArray(p1)) return;
          const p2 = await cc.point('Specify opposite corner:', { base: p1, rect: true }); if (!Array.isArray(p2)) return;
          const g = A.getView(), ww = Math.abs(p2[0] - p1[0]) || 1, hh = Math.abs(p2[1] - p1[1]) || 1;
          saveView(n, { ...extra, cx: (p1[0] + p2[0]) / 2, cy: (p1[1] + p2[1]) / 2, scale: Math.min((g.w || 800) / ww, (g.h || 600) / hh), vw: ww, vh: hh });
        });
        return;
      }
      saveView(n, extra); viewDialog();
    };
  }
  function saveView(name, extra = {}) {
    const g = A.getView();
    const v = { name, space: g.space, cx: g.cx, cy: g.cy, scale: g.scale, ...(g.w && g.scale ? { vw: g.w / g.scale, vh: g.h / g.scale } : {}), ...(A.doc.ucs ? { ucs: { ...A.doc.ucs } } : {}) };
    for (const [k, val] of Object.entries(extra)) if (val !== undefined) v[k] = val;
    A.editDoc((d) => { d.views = [...(d.views || []).filter((x) => x.name.toUpperCase() !== name.toUpperCase()), v]; });
    A.echo(`View "${name}" saved.`);
  }
  function setView(v) { A.setView(v); if (v.layers) A.editDoc((d) => { d.layers = d.layers.map((l) => (v.layers[l.name] ? { ...l, visible: v.layers[l.name].visible, frozen: v.layers[l.name].frozen || undefined, locked: v.layers[l.name].locked || undefined } : l)); }); } // a layer snapshot comes back with the view

  // ---------------------------------------------------------------- Find and Replace
  const findOpts = { where: 'all', list: false, more: false, matchCase: false, whole: false, wild: false, xrefs: false, blocks: false, hidden: true, types: { attr: true, dim: true, text: true, table: true, hypdesc: true, hyperlink: true } };
  function findDialog() {
    const F = findOpts, ck = (id, on, label, dis) => `<label class="chk"><input type="checkbox" id="${id}"${on ? ' checked' : ''}${dis ? ' disabled' : ''}> ${label}</label>`;
    const c = A.openDialog(`<div class="card-head"><span>Find and Replace</span><button class="mini" data-x>×</button></div>
      <div style="display:grid;grid-template-columns:1fr auto;gap:4px 12px;align-items:end">
        <label>Find what: <input id="fWhat" style="width:240px"></label>
        <label>Find where: <select id="fWhere"><option value="all"${F.where === 'all' ? ' selected' : ''}>Entire drawing</option><option value="space"${F.where === 'space' ? ' selected' : ''}>Current space/layout</option><option value="sel"${F.where === 'sel' ? ' selected' : ''}>Selected objects</option></select></label>
        <label>Replace with: <input id="fWith" style="width:240px"></label>
        ${ck('fList', F.list, 'List results')}
      </div>
      <div id="fMore" style="display:${F.more ? 'grid' : 'none'};grid-template-columns:1fr 1fr;gap:4px 16px;margin-top:6px">
        <fieldset><legend>Search Options</legend>${ck('fCase', F.matchCase, 'Match case')}<br>${ck('fWhole', F.whole, 'Find whole words only')}<br>${ck('fWild', F.wild, 'Use wildcards')}<br>${ck('fXref', F.xrefs, 'Search xrefs', true)}<br>${ck('fBlk', F.blocks, 'Search blocks')}<br>${ck('fHid', F.hidden, 'Ignore hidden items')}</fieldset>
        <fieldset><legend>Text Types</legend>${ck('fTa', F.types.attr, 'Block attribute value')}<br>${ck('fTd', F.types.dim, 'Dimension or leader text')}<br>${ck('fTt', F.types.text, 'Single-line or multiline text')}<br>${ck('fTb', F.types.table, 'Table text')}<br>${ck('fThd', F.types.hypdesc, 'Hyperlink description')}<br>${ck('fTh', F.types.hyperlink, 'Hyperlink')}</fieldset>
      </div>
      <div id="fRes" class="opt-note" style="max-height:160px;overflow:auto;display:${F.list ? 'block' : 'none'}"></div>
      <div class="opt-note" id="fInfo"></div>
      <div class="row"><button class="btn mini" id="fMoreBtn" title="More options">${F.more ? '«' : '»'}</button><span class="spacer"></span><button class="btn" id="fRep">Replace</button><button class="btn" id="fAll">Replace All</button><button class="btn primary" id="fFind">Find</button><button class="btn" data-x>Done</button></div>`);
    const q = (sel) => c.querySelector(sel);
    c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = A.closeDialog));
    c.querySelectorAll('input,select').forEach((i) => i.addEventListener && i.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); if (e.key === 'Enter') q('#fFind').onclick(); }));
    const read = () => {
      const v = (id) => !!(q(id) && q(id).checked);
      Object.assign(F, { where: q('#fWhere').value || 'all', list: v('#fList'), matchCase: v('#fCase'), whole: v('#fWhole'), wild: v('#fWild'), blocks: v('#fBlk'), hidden: v('#fHid'), types: { attr: v('#fTa'), dim: v('#fTd'), text: v('#fTt'), table: v('#fTb'), hypdesc: v('#fThd'), hyperlink: v('#fTh') } });
    };
    const shown = (e) => { const L = (A.doc.layers || []).find((l) => l.name === e.layer); return !L || (L.visible !== false && !L.frozen); };
    const scope = () => {
      let ents = F.where === 'sel' ? [...A.sel].map((id) => A.get(id)).filter(Boolean) : A.doc.ents.filter((e) => A.isSelectable(e) || (!F.hidden && e.layer));
      if (F.where === 'space' && A.spaceOf) ents = ents.filter((e) => A.spaceOf(e));
      if (F.hidden) ents = ents.filter(shown);
      return ents;
    };
    const opts = () => ({ matchCase: F.matchCase, whole: F.whole, wild: F.wild, types: new Set(Object.keys(F.types).filter((k) => F.types[k])) });
    let hitList = [], at = -1;
    const run = () => { read(); const w = q('#fWhat').value; if (!w) return null; const r = findReplace(scope(), w, null, opts()); hitList = r.objects; return r; };
    const list = (r) => {
      const box = q('#fRes'); box.style.display = F.list ? 'block' : 'none'; if (!F.list) return;
      box.innerHTML = r && r.found.length ? `<table class="tbl"><tr><th>Location</th><th>Object type</th><th>Text</th></tr>${r.found.map((f) => { const e = A.get(f.id) || {}; return `<tr><td>${A.esc ? A.esc(e.layer || '') : e.layer || ''}</td><td>${f.kind === 'attr' ? 'Attribute' : f.kind === 'dim' ? (e.type === 'mleader' ? 'Multileader' : 'Dimension') : f.kind === 'table' ? 'Table' : f.kind.startsWith('hyp') ? 'Hyperlink' : e.type === 'mtext' ? 'MText' : 'Text'}</td><td>${(A.esc ? A.esc(f.text) : f.text).slice(0, 60)}</td></tr>`; }).join('')}</table>` : 'No matches.';
    };
    q('#fList').onchange = () => { read(); list(run()); };
    q('#fMoreBtn').onclick = () => { F.more = !F.more; q('#fMore').style.display = F.more ? 'grid' : 'none'; q('#fMoreBtn').textContent = F.more ? '«' : '»'; };
    q('#fFind').onclick = () => { // Find: steps through the objects that match, one at a time
      const prevId = hitList[at];
      const r = run(); if (!r) return;
      list(r);
      if (!r.objects.length) { at = -1; q('#fInfo').textContent = 'No matches found.'; return; }
      const i = prevId ? r.objects.indexOf(prevId) : -1; at = (i + 1) % r.objects.length;
      A.selectIds([r.objects[at]]); A.zoomToIds([r.objects[at]]);
      q('#fInfo').textContent = `Object ${at + 1} of ${r.objects.length} (${r.hits} match${r.hits === 1 ? '' : 'es'} in all).`;
    };
    q('#fRep').onclick = () => { // Replace: the object found now, then on to the next
      read(); const w = q('#fWhat').value; if (!w) return;
      if (at < 0 || !hitList[at]) { q('#fFind').onclick(); return; }
      const e = A.get(hitList[at]); if (!e) return;
      const r = findReplace([e], w, q('#fWith').value, opts());
      if (r.changed.length) A.applyEdits(r.changed);
      q('#fInfo').textContent = `${r.hits} match${r.hits === 1 ? '' : 'es'} replaced.`; at = -1; q('#fFind').onclick();
    };
    q('#fAll').onclick = () => {
      read(); const w = q('#fWhat').value; if (!w) return;
      const r = findReplace(scope(), w, q('#fWith').value, opts());
      if (r.changed.length) A.applyEdits(r.changed);
      let nb = 0;
      if (F.blocks) A.editDoc((d) => { for (const [nm, b] of Object.entries(d.blocks || {})) { if (nm.startsWith('*') || b.xref) continue; const rb = findReplace(b.ents || [], w, q('#fWith').value, opts()); if (rb.changed.length) { const m = new Map(rb.changed.map((x) => [x.id, x])); b.ents = b.ents.map((x) => m.get(x.id) || x); nb += rb.hits; } } });
      q('#fInfo').textContent = `${r.hits + nb} match${r.hits + nb === 1 ? '' : 'es'} replaced in ${r.objects.length} object${r.objects.length === 1 ? '' : 's'}${nb ? ` and in block definitions` : ''}.`;
      list(run());
    };
    setTimeout(() => { try { q('#fWhat').focus(); } catch { /* */ } }, 0);
  }

  // ---------------------------------------------------------------- scripts
  let scriptStop = false, scripting = false;
  const settle = async () => { for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0)); };
  async function runScript(text) {
    if (scripting) { A.echo('A script is already running.', 'err'); return; }
    scripting = true; scriptStop = false;
    let n = 0;
    try {
      let skip = false;
      for (const { line, pause, message } of scriptTokens(text)) {
        if (scriptStop) { A.echo('Script stopped.', 'err'); return; }
        if (message != null) { A.echo(message, 'ok'); if (A.actionMessage) await A.actionMessage(message); continue; }
        if (pause) { A.echo('The action waits for your input.', 'ok'); if (A.waitUserInput) await A.waitUserInput(); skip = true; continue; }
        if (skip) { skip = false; continue; } // the value given while recording is replaced by the one just typed
        let i = 0, tok = '', started = false, keepSpaces = false;
        const send = async () => { A.submitInput(tok); n++; tok = ''; started = false; await settle(); };
        while (i < line.length) {
          const ch = line[i++];
          if (!started) { started = true; keepSpaces = A.atTextPrompt(); }
          if (ch === ' ' && !keepSpaces) { await send(); continue; }
          tok += ch;
        }
        await send(); // the end of the line is an Enter too
        if (scriptStop) { A.echo('Script stopped.', 'err'); return; }
      }
      A.echo(`Script finished (${n} inputs).`, 'ok');
    } finally { scripting = false; }
  }

  // ---------------------------------------------------------------- recorder (ACTRECORD / ACTSTOP)
  let rec = null;
  const recorder = {
    get on() { return !!rec; },
    push(s) { if (rec && !scripting) rec.push(String(s)); },
    start() { rec = []; A.echo('Recording: commands and the values you give them are written down until ACTSTOP.', 'ok'); },
    stop() { if (!rec) return null; const t = rec.join('\n'); rec = null; return t; }, // no line break after the last input: played back, it would be one Enter too many
  };

  // ---------------------------------------------------------------- automatic save and recovery (recovery.js)
  // Every open drawing with changes is kept every SAVETIME minutes; after a crash or a forced quit the
  // next start offers them all back.
  let lastAuto = Date.now();
  function autoTick(force) {
    if (!force && !(opts.autosave > 0)) return Promise.resolve(0);
    if (!force && Date.now() - lastAuto < opts.autosave * 60000) return Promise.resolve(0);
    lastAuto = Date.now();
    return A.autosaveAll ? A.autosaveAll(!!force) : Promise.resolve(0);
  }
  function clearAutosave() { if (A.clearAutosave) A.clearAutosave(); lastAuto = Date.now(); }
  async function offerRecovery(always) {
    const found = await RC.leftOver();
    if (!found.length) {
      if (always) { const c0 = A.openDialog(`<div class="card-head"><span>Drawing Recovery</span><button class="mini" data-x>×</button></div><div class="opt-note">No automatic save copies were found. 2DCAD keeps every drawing with changes every SAVETIME minutes (${esc(String(opts.autosave ?? 10))}).</div><div class="row"><span class="spacer"></span><button class="btn primary" data-x>Close</button></div>`); c0.querySelectorAll('[data-x]').forEach((b) => (b.onclick = A.closeDialog)); }
      return 0;
    }
    const when = (t) => { try { return new Date(t).toLocaleString(); } catch { return ''; } };
    const rows = found.map((x, i) => `<label class="chk" style="display:block"><input type="checkbox" data-r="${i}" checked> <b>${esc(String(x.meta.name || 'Drawing'))}</b> <span style="opacity:.7">${esc(when(x.meta.t))}${x.meta.count != null ? ` · ${esc(String(x.meta.count))} objects` : ''}</span></label>`).join('');
    return new Promise((resolve) => {
      const c = A.openDialog(`<div class="card-head"><span>Drawing Recovery</span><button class="mini" data-x>×</button></div>
        <div class="opt-note">2DCAD closed without saving. ${found.length === 1 ? 'An automatic save was found:' : `Automatic saves of ${found.length} drawings were found:`}</div>
        <div id="rList" style="max-height:240px;overflow:auto;margin:6px 0">${rows}</div>
        <div class="row"><button class="btn" id="rDrop">Discard</button><button class="btn" data-x>Later</button><span class="spacer"></span><button class="btn primary" id="rOpen">Recover</button></div>`);
      const picked = () => found.filter((x, i) => { const b = c.querySelector(`[data-r="${i}"]`); return !b || b.checked !== false; });
      c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = () => { A.closeDialog(); resolve(0); }));
      c.querySelector('#rDrop').onclick = async () => { const list = picked(); if (list.length > 1 && typeof confirm === 'function' && !confirm(`Discard ${list.length} automatic saves? They can't be brought back.`)) return; A.closeDialog(); for (const x of list) await RC.remove(x.key); resolve(0); };
      c.querySelector('#rOpen').onclick = async () => { const list = picked(); A.closeDialog(); resolve(await recover(list)); };
    });
  }
  /** Opens each automatic save in its own tab; returns how many came back. */
  async function recover(list) {
    let n = 0;
    for (const x of list) {
      let d = null;
      try { d = await RC.read(x.key); } catch (e) { A.echo(`Could not read the automatic save of ${x.meta.name || 'a drawing'}: ${e.message}`, 'err'); continue; }
      if (!d) continue;
      if (A.recoverDoc(d, x.meta.name, x.key === 'old' ? null : x.key)) n++;
      if (x.key === 'old') await RC.remove('old');
    }
    if (n) { A.echo(`Recovered ${n} drawing${n > 1 ? 's' : ''}. Save ${n > 1 ? 'them' : 'it'} to keep the changes.`, 'ok'); await autoTick(true); }
    return n;
  }
  const timer = typeof setInterval === 'function' ? setInterval(autoTick, 30000) : null;
  if (timer && timer.unref) timer.unref();

  void R;
  return { findOpts, get scripting() { return scripting; }, optionsDialog, viewDialog, findDialog, runScript, stopScript: () => { scriptStop = true; }, recorder, offerRecovery, recover, clearAutosave, get options() { return opts; }, setOptions, autoTick, saveView };
}
