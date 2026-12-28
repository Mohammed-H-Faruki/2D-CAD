// 2DCAD — round 16 dialogs: layer property filters, the extra Options tabs (Files, Plot and Publish, System, Profiles,
// drawing window colors, right-click customization, selection settings), the Purge dialog, "Save changes?" on close,
// Leader Settings (QLEADER), the Dimension Style Manager and the Block Definition dialog.
import * as G from './geom.js';
import * as AN from './annot.js';
import * as X from './r16lib.js';
import { THEME, MARKER, PAPER_THEME, drawEnt, View } from './render.js';
import { CMDS } from './commands.js';

export function install2(A) {
  const { esc } = A;
  const q = (root, s) => root.querySelector(s);
  const head = (t) => `<div class="card-head"><span>${esc(t)}</span><button class="mini" data-x>×</button></div>`;
  const wire = (c) => { c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = A.closeDialog)); return c; };
  const C = A.APPCMDS;
  const doc = () => A.doc;
  const store = (k, v) => { try { if (v === undefined) return JSON.parse(window.localStorage.getItem(`2dcad.${k}`) || 'null'); window.localStorage.setItem(`2dcad.${k}`, JSON.stringify(v)); } catch { /* */ } return null; };
  const tabsHtml = (tabs) => `<div class="opt-tabs">${tabs.map(([k, t], i) => `<button class="opt-tab${i ? '' : ' on'}" data-tab="${k}">${esc(t)}</button>`).join('')}</div>`;
  const wireTabs = (c) => c.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => {
    c.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('on', x === b));
    c.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.getAttribute('data-pane') !== b.getAttribute('data-tab'); });
  }));

  // ---------------------------------------------------------------- Layer Filter Properties
  function layerFilterDialog(f) {
    const d = doc(); const p = (f && (f.props || f)) || {};
    let i = 1; while ((d.layerFilters || []).some((x) => x.name === `Properties Filter${i}`)) i++;
    const tri = (id, label, v) => `<label>${label} <select id="${id}"><option value="">any</option><option value="1"${v === true || v === 1 ? ' selected' : ''}>yes</option><option value="0"${v === false || v === 0 ? ' selected' : ''}>no</option></select></label>`;
    const c = wire(A.openDialog(`${head('Layer Filter Properties')}
      <label>Filter name <input id="lfN" value="${esc(f ? f.name : `Properties Filter${i}`)}" style="width:200px"></label>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 14px">
        <label>Name (* and ? allowed) <input id="lfName" value="${esc(p.name || '')}" style="width:120px"></label>
        <label>Color number <input id="lfCol" value="${esc(p.color ?? '')}" style="width:60px"></label>
        <label>Linetype <input id="lfLt" value="${esc(p.ltype || '')}" style="width:120px"></label>
        <label class="chk"><input type="checkbox" id="lfUsed"${p.used ? ' checked' : ''}> Used layers only</label>
        ${tri('lfOn', 'On', p.on)}${tri('lfFz', 'Frozen', p.frozen)}${tri('lfLk', 'Locked', p.locked)}${tri('lfPl', 'Plot', p.plot)}
      </div>
      <div class="opt-note" id="lfPrev"></div>
      <div class="row"><span class="spacer"></span><button class="btn" data-x>Cancel</button><button class="btn primary" id="lfOk">OK</button></div>`));
    const read = () => { const t = (id) => { const v = q(c, id).value; return v === '' ? undefined : v === '1'; }; return { name: q(c, '#lfName').value.trim() || undefined, color: q(c, '#lfCol').value.trim() || undefined, ltype: q(c, '#lfLt').value.trim() || undefined, used: q(c, '#lfUsed').checked || undefined, on: t('#lfOn'), frozen: t('#lfFz'), locked: t('#lfLk'), plot: t('#lfPl') }; };
    const prev = () => { const n = X.filterLayers(d, { props: read() }); q(c, '#lfPrev').textContent = `Shows ${n.length} layer(s): ${n.slice(0, 12).join(', ')}${n.length > 12 ? ' …' : ''}`; };
    c.querySelectorAll('input,select').forEach((x) => { x.oninput = prev; x.onchange = prev; x.onkeydown = (e) => e.stopPropagation(); }); prev();
    q(c, '#lfOk').onclick = () => {
      const nm = q(c, '#lfN').value.trim(); if (!nm) return;
      const props = read(); for (const k of Object.keys(props)) if (props[k] === undefined) delete props[k];
      A.editDoc((dd) => { const list = (dd.layerFilters || []).filter((x) => x !== f && x.name !== nm); dd.layerFilters = [...list, { name: nm, props }]; });
      A.closeDialog(); A.refreshLayers();
    };
  }

  // ---------------------------------------------------------------- Options: the extra tabs and settings
  const colors = () => ({ ...X.defaultColors(), ...(store('wincolors') || {}) });
  function applyColors(all = colors()) {
    const m = all['2D model space'] || {}, s = all['Sheet / layout'] || {};
    if (m.gridMajor) THEME.gridMajor = m.gridMajor; if (m.gridMinor) THEME.gridMinor = m.gridMinor; if (m.marker && MARKER) MARKER.color = m.marker === '#ffb347' ? '#45f545' : m.marker; // the earlier default marker color follows the new one
    if (m.selArea) THEME.selWin = m.selArea; if (m.crossArea) THEME.selCross = m.crossArea; if (m.track) THEME.track = m.track;
    if (s.bg && PAPER_THEME) PAPER_THEME.paper = s.bg;
    THEME.tipBg = m.tipBg; THEME.tipFg = m.track; THEME.dynTip = m.dynTip; // tool tips: drafting (snap / tracking) and dynamic input
    if (A.applyTips) A.applyTips();
    A.scheduleDraw(true);
  }
  if (store('wincolors')) applyColors();
  function colorsDialog(back) {
    const all = colors(); let ctx = X.COLOR_CONTEXTS[0];
    const c = A.openDialog(`${head('Drawing Window Colors')}
      <div style="display:flex;gap:12px"><div><div class="opt-note">Context</div><select id="wcCtx" size="6" style="width:170px">${X.COLOR_CONTEXTS.map((n, i) => `<option${i ? '' : ' selected'}>${esc(n)}</option>`).join('')}</select></div>
      <div><div class="opt-note">Interface element</div><select id="wcEl" size="11" style="width:240px">${X.COLOR_ELEMENTS.map(([k, n], i) => `<option value="${k}"${i ? '' : ' selected'}>${esc(n)}</option>`).join('')}</select>
      <label>Color <input type="color" id="wcCol"></label></div></div>
      <div class="row"><button class="btn" id="wcOne">Restore Current Element</button><button class="btn" id="wcAll">Restore All Contexts</button><span class="spacer"></span><button class="btn" id="wcCancel">Cancel</button><button class="btn primary" id="wcOk">Apply &amp; Close</button></div>`);
    const el = () => q(c, '#wcEl').value, show = () => { q(c, '#wcCol').value = (all[ctx] || {})[el()] || '#000000'; };
    q(c, '#wcCtx').onchange = () => { ctx = q(c, '#wcCtx').value; show(); }; q(c, '#wcEl').onchange = show;
    q(c, '#wcCol').oninput = () => { all[ctx] = { ...(all[ctx] || {}), [el()]: q(c, '#wcCol').value }; };
    q(c, '#wcOne').onclick = () => { const dflt = X.defaultColors(); all[ctx][el()] = dflt[ctx][el()]; show(); };
    q(c, '#wcAll').onclick = () => { Object.assign(all, X.defaultColors()); show(); };
    const close = () => { A.closeDialog(); if (back) back(); };
    q(c, '#wcCancel').onclick = close; c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = close));
    q(c, '#wcOk').onclick = () => {
      store('wincolors', all); applyColors(all);
      const m = all['2D model space']; const o = A.opts ? A.opts() : null; if (o && A.setOpts) A.setOpts({ ...o, bg: m.bg, cursorColor: m.cross });
      close();
    };
    show();
  }
  const rcCfg = () => ({ ...X.RC_DEFAULTS, ...(store('rightclick') || {}) });
  function rightClickDialog(back) {
    const r = rcCfg();
    const grp = (k, t, opts) => `<fieldset style="border:1px solid #3a4450;padding:4px 8px"><legend>${t}</legend>${opts.map(([v, l]) => `<label class="chk"><input type="radio" name="rc${k}" value="${v}"${r[k] === v ? ' checked' : ''}> ${l}</label>`).join('<br>')}</fieldset>`;
    const c = A.openDialog(`${head('Right-Click Customization')}
      <label class="chk"><input type="checkbox" id="rcTs"${r.timeSensitive ? ' checked' : ''}> Turn on time-sensitive right-click: quick click = Enter, longer click shows the menu</label>
      <label>Longer click duration (ms) <input type="number" id="rcMs" min="100" max="10000" value="${r.holdMs}" style="width:80px"></label>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px">
        ${grp('default', 'Default Mode (nothing selected)', [['repeat', 'Repeat last command'], ['menu', 'Shortcut menu']])}
        ${grp('edit', 'Edit Mode (objects selected)', [['repeat', 'Repeat last command'], ['menu', 'Shortcut menu']])}
        ${grp('command', 'Command Mode (in a command)', [['enter', 'Enter'], ['menu', 'Shortcut menu: always'], ['menuopts', 'Shortcut menu: when options are offered']])}
      </div>
      <div class="row"><span class="spacer"></span><button class="btn" id="rcCancel">Cancel</button><button class="btn primary" id="rcOk">Apply &amp; Close</button></div>`);
    const close = () => { A.closeDialog(); if (back) back(); };
    q(c, '#rcCancel').onclick = close; c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = close));
    q(c, '#rcOk').onclick = () => {
      const v = (k) => (c.querySelector(`input[name=rc${k}]:checked`) || {}).value;
      const n = { timeSensitive: q(c, '#rcTs').checked, holdMs: Math.max(100, Math.min(10000, +q(c, '#rcMs').value || 250)), default: v('default') || 'menu', edit: v('edit') || 'menu', command: v('command') || 'menu' };
      store('rightclick', n); try { A.setVar('SHORTCUTMENU', (n.default === 'menu' ? 1 : 0) | (n.edit === 'menu' ? 2 : 0) | (n.command !== 'enter' ? 4 : 0) | (n.command === 'menuopts' ? 8 : 0) | (n.timeSensitive ? 16 : 0)); A.setVar('SHORTCUTMENUDURATION', n.holdMs); } catch { /* */ }
      close();
    };
  }
  /** What a right click does now: 'menu', 'enter' or 'repeat' (time-sensitive: decided when the button comes up). */
  function rightClick(mode, held = 0, hasOpts = false) {
    const r = rcCfg();
    if (r.timeSensitive) return X.rcAction(r, mode, held);
    if (mode === 'command' && r.command === 'menuopts') return hasOpts ? 'menu' : 'enter';
    return X.rcAction(r, mode, held);
  }
  const profiles = () => store('profiles') || { '<<Unnamed Profile>>': {} };
  function extendOptions() { try { extendOptions0(); } catch (e) { console.warn(e); } }
  function extendOptions0() {
    const c = document.querySelector('#dialogCard'); if (!c || !c.querySelector('.opt-tabs')) return;
    const tabs = c.querySelector('.opt-tabs'), firstPane = c.querySelector('[data-pane]');
    const addTab = (k, t, html, before) => {
      const b = document.createElement('button'); b.className = 'opt-tab'; b.setAttribute('data-tab', k); b.textContent = t;
      const ref = before ? tabs.querySelector(`[data-tab="${before}"]`) : null; if (ref && tabs.insertBefore) tabs.insertBefore(b, ref); else tabs.appendChild(b);
      const p = document.createElement('div'); p.className = 'opt-pane'; p.setAttribute('data-pane', k); p.hidden = true; p.innerHTML = html;
      const foot = [...c.querySelectorAll('.row')].pop(), par = firstPane.parentNode || c; if (foot && par.insertBefore) par.insertBefore(p, foot); else par.appendChild(p); return p;
    };
    const v = (n) => { try { return A.getVar(n); } catch { return ''; } };
    const varIn = (n, label, type = 'number', w = 70) => `<label>${label} <input data-var="${n}" type="${type}" value="${esc(v(n) ?? '')}" style="width:${w}px"></label>`;
    const varChk = (n, label) => `<label class="chk"><input type="checkbox" data-var="${n}" data-bool="1"${v(n) ? ' checked' : ''}> ${label}</label>`;
    addTab('files', 'Files', `<div class="opt-note">Search paths and file locations (kept in this browser).</div>
      ${varIn('TEMPLATEPATH', 'Drawing template file location', 'text', 260)}${varIn('QNEWTEMPLATE', 'Default template for QNEW', 'text', 260)}${varIn('SAVEFILEPATH', 'Automatic save file location', 'text', 260)}`, 'disp');
    addTab('plot', 'Plot and Publish', `${varChk('PLOTTRANSPARENCYOVERRIDE', 'Plot transparency')}
      <label>Default plot style behavior <select data-var="PSTYLEPOLICY"><option value="1">Use color dependent plot styles</option><option value="0">Use named plot styles</option></select></label>
      ${varChk('BACKGROUNDPLOT', 'Plot in background')}${varIn('PLOTOFFSET', 'Plot offset relative to (0 printable area, 1 paper edge)')}`, 'user');
    addTab('sys', 'System', `${varChk('TOOLTIPS', 'Show tooltips')}${varChk('ROLLOVERTIPS', 'Show rollover tooltips')}${varIn('MAXSORT', 'Maximum names sorted in lists')}${varIn('SAVETIME', 'Minutes between automatic saves')}
      <div class="opt-note">Graphics are drawn by the browser; there is no separate hardware setting.</div>`, null);
    const pr = profiles(); const cur = store('profile') || Object.keys(pr)[0];
    const pp = addTab('prof', 'Profiles', `<div class="opt-note">Current profile: <b id="opCur">${esc(cur)}</b></div><select id="opList" size="5" style="width:260px">${Object.keys(pr).map((n) => `<option${n === cur ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>
      <div class="row"><button class="btn" id="opSet">Set Current</button><button class="btn" id="opAdd">Add to List…</button><button class="btn" id="opDel">Delete</button><button class="btn" id="opExp">Export…</button><button class="btn" id="opImp">Import…</button></div>`, null);
    const snap = () => { const o = {}; for (const k of ['2dcad.vars', '2dcad.options', '2dcad.toggles', '2dcad.wincolors', '2dcad.rightclick']) { try { o[k] = window.localStorage.getItem(k); } catch { /* */ } } return o; };
    q(pp, '#opAdd').onclick = () => { const n = window.prompt ? window.prompt('Profile name:') : null; if (!n) return; const p2 = profiles(); p2[n] = snap(); store('profiles', p2); const o = document.createElement('option'); o.textContent = n; q(pp, '#opList').appendChild(o); };
    q(pp, '#opSet').onclick = () => { const n = q(pp, '#opList').value; const p2 = profiles(); const cp = store('profile'); if (cp && p2[cp]) { p2[cp] = snap(); store('profiles', p2); } const s = p2[n] || {}; for (const [k, val] of Object.entries(s)) { try { if (val == null) window.localStorage.removeItem(k); else window.localStorage.setItem(k, val); } catch { /* */ } } store('profile', n); q(pp, '#opCur').textContent = n; A.echo(`Profile "${n}" is current; some settings take effect after a restart.`); };
    q(pp, '#opDel').onclick = () => { const n = q(pp, '#opList').value; if (n === store('profile')) { A.echo('The current profile cannot be deleted.', 'err'); return; } const p2 = profiles(); delete p2[n]; store('profiles', p2); const o = [...q(pp, '#opList').options].find((x) => x.value === n); if (o) o.remove(); };
    q(pp, '#opExp').onclick = () => { const n = q(pp, '#opList').value; if (A.saveText) A.saveText(`${n.replace(/[^\w-]+/g, '_')}.2dprofile.json`, JSON.stringify({ name: n, data: profiles()[n] || snap() }, null, 1)); };
    q(pp, '#opImp').onclick = async () => { const f = A.pickFile ? await A.pickFile('.json') : null; if (!f) return; try { const o = JSON.parse(f.text); const p2 = profiles(); p2[o.name || f.name] = o.data || {}; store('profiles', p2); A.echo(`Profile "${o.name || f.name}" imported.`); } catch { A.echo('Not a profile file.', 'err'); } };
    // Display: colors; User Preferences: right-click; Selection: the rest
    const disp = c.querySelector('[data-pane="disp"]'); if (disp) { const b = document.createElement('button'); b.className = 'btn'; b.textContent = 'Colors…'; b.onclick = () => { A.closeDialog(); colorsDialog(() => A.runCommand('OPTIONS')); }; disp.appendChild(b); }
    const user = c.querySelector('[data-pane="user"]'); if (user) { const b = document.createElement('button'); b.className = 'btn'; b.textContent = 'Right-click Customization…'; b.onclick = () => { A.closeDialog(); rightClickDialog(() => A.runCommand('OPTIONS')); }; user.appendChild(b); }
    const sel = c.querySelector('[data-pane="sel"]');
    if (sel) {
      const div = document.createElement('div');
      div.innerHTML = `${varChk('PICKFIRST', 'Noun/verb selection (PICKFIRST)')}${varChk('PICKADD', 'Shift to add to selection off: picks add (PICKADD)')}${varChk('PICKAUTO', 'Implied windowing (PICKAUTO)')}${varChk('PICKDRAG', 'Press and drag for a window (PICKDRAG)')}
        ${varIn('GRIPOBJLIMIT', 'Object selection limit for display of grips')}${varChk('GRIPS', 'Show grips')}${varChk('GRIPTIPS', 'Show grip tips')}
        <label>Grip colors: unselected ${aci('GRIPCOLOR')} hover ${aci('GRIPHOVER')} selected ${aci('GRIPHOT')} contour ${aci('GRIPCONTOUR')}</label>`;
      sel.appendChild(div);
    }
    for (const i of c.querySelectorAll('[data-var]')) { i.onkeydown = (e) => e.stopPropagation(); if (i.tagName === 'SELECT') i.value = String(v(i.getAttribute('data-var'))); }
    const ok = c.querySelector('#oOk'), ap = c.querySelector('#oApply');
    const save = () => { for (const i of c.querySelectorAll('[data-var]')) { const n = i.getAttribute('data-var'); let val = i.getAttribute('data-bool') ? (i.checked ? 1 : 0) : i.type === 'number' || i.tagName === 'SELECT' ? +i.value : i.value; if (i.type === 'number' && !isFinite(val)) continue; try { if (String(v(n)) !== String(val)) A.setVar(n, val); } catch (e) { A.echo(`${n}: ${e.message}`, 'err'); } } };
    for (const b of [ok, ap]) if (b) { const f = b.onclick; b.onclick = (ev) => { save(); if (f) f(ev); }; }
    wireTabs(c);
  }
  const aci = (n) => { let v = 0; try { v = A.getVar(n); } catch { /* */ } return `<input data-var="${n}" type="number" min="1" max="255" value="${v}" style="width:48px">`; };

  // ---------------------------------------------------------------- PURGE dialog (-PURGE stays on the command line)
  function purgeDialog() {
    let mode = 'purgeable';
    const c = wire(A.openDialog(`${head('Purge')}
      <div class="row"><label class="chk"><input type="radio" name="pgM" value="purgeable" checked> Purgeable items</label><label class="chk"><input type="radio" name="pgM" value="kept"> Non-purgeable items</label></div>
      <div id="pgTree" style="max-height:300px;min-height:180px;overflow:auto;border:1px solid #3a4450;padding:4px;font-size:12px"></div>
      <div id="pgWhy" class="opt-note"></div>
      <label class="chk"><input type="checkbox" id="pgConf" checked> Confirm each item to be purged</label>
      <label class="chk"><input type="checkbox" id="pgNest"> Purge nested items</label>
      <div style="font-weight:600;margin-top:6px">Unnamed objects</div>
      <label class="chk"><input type="checkbox" id="pgZero"> <span id="pgZeroT">Zero-length geometry</span></label><label class="chk"><input type="checkbox" id="pgEmpty"> <span id="pgEmptyT">Empty text objects</span></label>
      <div class="row"><span class="spacer"></span><button class="btn" id="pgSel">Purge Checked Items</button><button class="btn" id="pgAll">Purge All</button><button class="btn" data-x>Close</button></div>`));
    const render = () => {
      const info = X.purgeInfo(doc()), list = mode === 'kept' ? info.kept : info.items, by = {};
      for (const it of list) (by[it.kind] = by[it.kind] || []).push(it);
      const kinds = ['Blocks', 'Dimension styles', 'Groups', 'Layers', 'Linetypes', 'Multileader styles', 'Multiline styles', 'Table styles', 'Text styles'];
      q(c, '#pgTree').innerHTML = kinds.map((k) => `<details${by[k] ? ' open' : ''}><summary>${mode === 'purgeable' ? `<input type="checkbox" data-kind="${esc(k)}"${by[k] ? ' checked' : ' disabled'}> ` : ''}${esc(k)} (${(by[k] || []).length})</summary>${(by[k] || []).map((it) => `<div style="padding-left:22px" data-why="${esc(it.why || '')}">${mode === 'purgeable' ? `<input type="checkbox" data-item="${esc(k)}" data-name="${esc(it.name)}" checked> ` : ''}${esc(it.name)}</div>`).join('')}</details>`).join('');
      q(c, '#pgZeroT').textContent = `Zero-length geometry (${info.zero.length})`; q(c, '#pgEmptyT').textContent = `Empty text objects (${info.empty.length})`;
      c.querySelectorAll('[data-kind]').forEach((k) => (k.onchange = () => c.querySelectorAll(`[data-item="${k.getAttribute('data-kind')}"]`).forEach((x) => (x.checked = k.checked))));
      c.querySelectorAll('[data-why]').forEach((r) => (r.onclick = () => { q(c, '#pgWhy').textContent = r.getAttribute('data-why') ? `Kept: ${r.getAttribute('data-why')}.` : ''; }));
      q(c, '#pgSel').disabled = mode === 'kept'; q(c, '#pgAll').disabled = mode === 'kept';
    };
    c.querySelectorAll('input[name=pgM]').forEach((r) => (r.onchange = () => { mode = r.value; render(); }));
    const go = (all) => {
      const chosen = [...c.querySelectorAll('[data-item]')].filter((x) => all || x.checked).map((x) => ({ kind: x.getAttribute('data-item'), name: x.getAttribute('data-name') }));
      const conf = q(c, '#pgConf').checked && !all ? chosen.filter((it) => (typeof window.confirm === 'function' ? window.confirm(`Purge ${it.kind.toLowerCase()} "${it.name}"?`) : true)) : chosen;
      const zero = q(c, '#pgZero').checked || all, empty = q(c, '#pgEmpty').checked || all; let n = 0;
      A.editDoc((d) => {
        const info = X.purgeInfo(d), kill = new Set([...(zero ? info.zero : []), ...(empty ? info.empty : [])]);
        if (kill.size) { d.ents = d.ents.filter((e) => !kill.has(e.id)); n += kill.size; }
        n += X.applyPurge(d, conf, q(c, '#pgNest').checked || all).length;
      });
      A.echo(`${n} item(s) purged.`); A.refreshLayers(); render();
    };
    q(c, '#pgSel').onclick = () => go(false); q(c, '#pgAll').onclick = () => go(true);
    render();
  }
  { const p0 = C.PURGE || CMDS.PURGE; C.PURGE = async (c) => { if (A.getVar('CMDDIA') === 0 || c.preset) return CMDS['-PURGE'] ? CMDS['-PURGE'](c) : p0(c); if (c.doc._bedit) { c.msg('Close the block editor before purging.'); return; } purgeDialog(); }; }

  // ---------------------------------------------------------------- "Save changes to …?" when closing a changed drawing
  function closeChoice(name) {
    return new Promise((res) => {
      const c = A.openDialog(`${head('2DCAD')}<div style="padding:8px 2px">Save changes to ${esc(name)}?</div>
        <div class="row"><span class="spacer"></span><button class="btn primary" id="ccY">Yes</button><button class="btn" id="ccN">No</button><button class="btn" id="ccC">Cancel</button></div>`);
      const done = (v) => { A.onDialogClose && A.onDialogClose(null); A.closeDialog(); res(v); };
      if (A.onDialogClose) A.onDialogClose(() => res('Cancel'));
      q(c, '#ccY').onclick = () => done('Yes'); q(c, '#ccN').onclick = () => done('No'); q(c, '#ccC').onclick = () => done('Cancel');
      c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = () => done('Cancel')));
    });
  }

  // ---------------------------------------------------------------- Leader Settings (QLEADER)
  A.qleaderDialog = () => new Promise((res) => {
    const s = { ...X.QLEADER_DEFAULT, ...(doc().qleader || {}) };
    const opt = (id, cur, list) => `<select id="${id}">${list.map(([v, t]) => `<option value="${v}"${String(cur) === String(v) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
    const angs = [['any', 'Any angle'], ['horizontal', 'Horizontal'], ['90', '90°'], ['45', '45°'], ['30', '30°'], ['15', '15°']];
    const c = A.openDialog(`${head('Leader Settings')}${tabsHtml([['an', 'Annotation'], ['ll', 'Leader Line & Arrow'], ['at', 'Attachment']])}
      <div class="opt-pane" data-pane="an"><label>Annotation type ${opt('qlAn', s.annot, [['mtext', 'MText'], ['copy', 'Copy an object'], ['tolerance', 'Tolerance'], ['none', 'None']])}</label>
        <label class="chk"><input type="checkbox" id="qlPw"${s.promptWidth ? ' checked' : ''}> Prompt for width</label><label class="chk"><input type="checkbox" id="qlLeft"${s.alwaysLeft ? ' checked' : ''}> Always left justify</label>
        <label>Annotation reuse ${opt('qlRe', s.reuse, [['none', 'None'], ['next', 'Reuse next'], ['current', 'Reuse current']])}</label></div>
      <div class="opt-pane" data-pane="ll" hidden><label>Leader line ${opt('qlLt', s.ltyp, [['straight', 'Straight'], ['spline', 'Spline']])}</label>
        <label>Arrowhead ${opt('qlAr', s.arrow, AN.ARROWS.map((a) => [a, AN.ARROW_NAMES[a] || a]))}</label>
        <label>Number of points (0 = no limit) <input id="qlMax" type="number" min="0" value="${s.maxpts}" style="width:60px"></label>
        <label>Angle constraints: first segment ${opt('qlA1', s.ang1, angs)} second segment ${opt('qlA2', s.ang2, angs)}</label></div>
      <div class="opt-pane" data-pane="at" hidden><label class="chk"><input type="checkbox" id="qlUl"${s.underline ? ' checked' : ''}> Underline bottom line</label></div>
      <div class="row"><span class="spacer"></span><button class="btn" id="qlC">Cancel</button><button class="btn primary" id="qlOk">OK</button></div>`);
    wireTabs(c);
    const done = () => { A.closeDialog(); res(); };
    q(c, '#qlC').onclick = done; c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = done));
    q(c, '#qlOk').onclick = () => {
      const n = { ...s, annot: q(c, '#qlAn').value, promptWidth: q(c, '#qlPw').checked, alwaysLeft: q(c, '#qlLeft').checked, reuse: q(c, '#qlRe').value, ltyp: q(c, '#qlLt').value, arrow: q(c, '#qlAr').value, maxpts: Math.max(0, Math.round(+q(c, '#qlMax').value || 0)), ang1: q(c, '#qlA1').value, ang2: q(c, '#qlA2').value, underline: q(c, '#qlUl').checked };
      A.editDoc((d) => { d.qleader = n; }); done();
    };
  });

  // ---------------------------------------------------------------- Dimension Style Manager
  const TABS = [['lines', 'Lines'], ['sym', 'Symbols and Arrows'], ['text', 'Text'], ['fit', 'Fit'], ['pu', 'Primary Units'], ['alt', 'Alternate Units'], ['tol', 'Tolerances']];
  const UNIT_OPTS = [['decimal', 'Decimal'], ['engineering', 'Engineering'], ['architectural', 'Architectural'], ['fractional', 'Fractional'], ['scientific', 'Scientific']].filter(([u]) => !AN.UNITS || AN.UNITS.includes(u));
  /** Fields per tab: [style key, label, kind, options]. */
  const FIELDS = {
    lines: [['dimColor', 'Dimension line color', 'color'], ['dli', 'Baseline spacing', 'num'], ['extColor', 'Extension line color', 'color'], ['ext', 'Extend beyond dim lines', 'num'], ['gap', 'Offset from origin', 'num']],
    sym: [['arrowType', 'Arrowheads', 'sel', AN.ARROWS.map((a) => [a, AN.ARROW_NAMES[a] || a])], ['arrow', 'Arrow size', 'num']],
    text: [['txsty', 'Text style', 'sel', null], ['textColor', 'Text color', 'color'], ['textH', 'Text height', 'num'], ['textPos', 'Text placement vertical', 'sel', [['above', 'Above'], ['centered', 'Centered']]], ['dimgap', 'Offset from dim line', 'num'], ['dimtih', 'Text inside: horizontal', 'bool'], ['dimtoh', 'Text outside: horizontal', 'bool']],
    fit: [['dimscale', 'Use overall scale of', 'num'], ['annotative', 'Annotative', 'bool']],
    pu: [['unit', 'Unit format', 'sel', UNIT_OPTS], ['dec', 'Precision', 'int'], ['dsep', 'Decimal separator', 'sel', [['.', "'.' (Period)"], [',', "',' (Comma)"], [' ', "' ' (Space)"]]], ['prefix', 'Prefix', 'text'], ['suffix', 'Suffix', 'text'], ['lfac', 'Measurement scale factor', 'num'], ['zin', 'Zero suppression (DIMZIN)', 'int'], ['adec', 'Angular precision', 'int']],
    alt: [['dimalt', 'Display alternate units', 'bool'], ['altu', 'Unit format', 'sel', UNIT_OPTS], ['altd', 'Precision', 'int'], ['altf', 'Multiplier for alt units', 'num'], ['apost', 'Suffix', 'text'], ['altz', 'Zero suppression', 'int']],
    tol: [['tolmode', 'Method', 'sel', [['none', 'None'], ['symmetrical', 'Symmetrical'], ['deviation', 'Deviation'], ['limits', 'Limits']]], ['tdec', 'Precision', 'int'], ['tp', 'Upper value', 'num'], ['tm', 'Lower value', 'num']],
  };
  function previewSvg(st) {
    const d = { dimStyles: { __p: { ...st } }, textStyles: doc().textStyles };
    const ents = [{ type: 'dim', kind: 'linear', p1: [10, 10], p2: [50, 10], p3: [30, 30], dir: 'h', style: '__p' }, { type: 'dim', kind: 'linear', p1: [50, 10], p2: [50, 40], p3: [62, 25], dir: 'v', style: '__p' }, { type: 'dim', kind: 'radius', p1: [25, 52], p2: [32, 59], p3: [40, 66], style: '__p' }];
    let s = ''; const S = (x, y) => `${(x * 3).toFixed(1)},${(220 - y * 3).toFixed(1)}`;
    s += `<polyline points="${S(10, 10)} ${S(10, 40)} ${S(50, 40)} ${S(50, 10)} ${S(10, 10)}" fill="none" stroke="#7a8696"/><circle cx="${25 * 3}" cy="${220 - 52 * 3}" r="${Math.hypot(7, 7) * 3}" fill="none" stroke="#7a8696"/>`;
    for (const e of ents) {
      let g; try { g = G.dimGeometry(e, d); } catch { continue; }
      for (const l of g.lines) s += `<line x1="${l[0] * 3}" y1="${220 - l[1] * 3}" x2="${l[2] * 3}" y2="${220 - l[3] * 3}" stroke="#9fe8c8" stroke-width="1"/>`;
      for (const a of g.arrows || []) { const sh = AN.arrowShapes(a, g.arrowType, g.arrowSize); for (const f of sh.fills) s += `<polygon points="${f.map((p) => S(p[0], p[1])).join(' ')}" fill="#9fe8c8"/>`; for (const l of sh.lines) s += `<line x1="${l[0] * 3}" y1="${220 - l[1] * 3}" x2="${l[2] * 3}" y2="${220 - l[3] * 3}" stroke="#9fe8c8"/>`; }
      if (g.text) s += `<text x="${g.text.x * 3}" y="${220 - g.text.y * 3}" font-size="${Math.max(6, g.text.h * 3)}" fill="#e6edf3" text-anchor="middle" transform="rotate(${(-(g.text.rot || 0) * 180) / Math.PI} ${g.text.x * 3} ${220 - g.text.y * 3})">${esc(g.text.text)}</text>`;
    }
    return `<svg viewBox="0 0 240 220" width="240" height="220" style="background:#1b2128;border:1px solid #3a4450">${s}</svg>`;
  }
  function dimStyleEdit(name, base, isNew, done) {
    const st = { ...AN.DIMSTYLE_DEFAULT, ...base }; st.tolmode = AN.tolMode(st);
    const field = ([k, label, kind, opts]) => {
      const v = st[k];
      if (kind === 'bool') return `<label class="chk"><input type="checkbox" data-k="${k}" data-t="bool"${v ? ' checked' : ''}> ${esc(label)}</label>`;
      if (kind === 'sel') { const o = opts || AN.textStyleNames(doc()).map((n) => [n, n]); return `<label>${esc(label)} <select data-k="${k}">${o.map(([a, t]) => `<option value="${esc(a)}"${String(v) === String(a) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`; }
      if (kind === 'color') return `<label>${esc(label)} <select data-k="${k}" data-t="int"><option value="256"${v === 256 ? ' selected' : ''}>ByLayer</option><option value="0"${v === 0 ? ' selected' : ''}>ByBlock</option>${[1, 2, 3, 4, 5, 6, 7].map((n) => `<option value="${n}"${v === n ? ' selected' : ''}>${['', 'Red', 'Yellow', 'Green', 'Cyan', 'Blue', 'Magenta', 'White'][n]}</option>`).join('')}${v > 7 && v < 256 ? `<option value="${v}" selected>Color ${v}</option>` : ''}</select></label>`;
      return `<label>${esc(label)} <input data-k="${k}" data-t="${kind}" value="${esc(v ?? '')}" style="width:${kind === 'text' ? 120 : 70}px"></label>`;
    };
    const c = A.openDialog(`${head(`${isNew ? 'New' : 'Modify'} Dimension Style: ${name}`)}${tabsHtml(TABS)}
      <div style="display:flex;gap:12px"><div style="min-width:330px">${TABS.map(([k], i) => `<div class="opt-pane" data-pane="${k}"${i ? ' hidden' : ''}>${FIELDS[k].map(field).join('')}</div>`).join('')}</div><div id="dsPrev"></div></div>
      <div class="row"><span class="spacer"></span><button class="btn" id="dsC">Cancel</button><button class="btn primary" id="dsOk">OK</button></div>`);
    wireTabs(c);
    const read = () => {
      const o = { ...st };
      for (const i of c.querySelectorAll('[data-k]')) {
        const k = i.getAttribute('data-k'), t = i.getAttribute('data-t');
        o[k] = t === 'bool' ? i.checked : t === 'num' ? +i.value : t === 'int' ? Math.round(+i.value) : i.value;
        if ((t === 'num' || t === 'int') && !isFinite(o[k])) o[k] = st[k];
      }
      const tm = AN.setTolMode(o, o.tolmode); delete o.tolmode; return { ...o, tol: tm.tol, lim: tm.lim, tp: tm.tp ?? o.tp, tm: tm.tm ?? o.tm };
    };
    const prev = () => { q(c, '#dsPrev').innerHTML = previewSvg(read()); };
    c.querySelectorAll('[data-k]').forEach((i) => { i.onchange = prev; i.oninput = prev; i.onkeydown = (e) => e.stopPropagation(); }); prev();
    const close = (v) => { A.closeDialog(); done(v); };
    q(c, '#dsC').onclick = () => close(null); c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = () => close(null)));
    q(c, '#dsOk').onclick = () => { const o = read(); for (const k of Object.keys(o)) if (o[k] === AN.DIMSTYLE_DEFAULT[k]) delete o[k]; close(o); };
  }
  function dimStyleManager() {
    let pick = doc().cdimstyle || 'Standard';
    const c = A.openDialog(`${head('Dimension Style Manager')}
      <div style="display:flex;gap:12px"><div><div class="opt-note">Current dimension style: <b id="dmCur"></b></div><div class="opt-note">Styles:</div><select id="dmList" size="10" style="width:180px"></select>
      <label>List <select id="dmShow"><option value="all">All styles</option><option value="used">Styles in use</option></select></label>
      <label class="chk"><input type="checkbox" id="dmNoX" checked> Don't list styles in Xrefs</label></div>
      <div><div class="opt-note">Preview of: <b id="dmName"></b></div><div id="dmPrev"></div><div class="opt-note">Description</div><div id="dmDesc" class="opt-note" style="border:1px solid #3a4450;padding:3px 6px;min-height:18px"></div></div>
      <div style="display:flex;flex-direction:column;gap:4px"><button class="btn" id="dmSet">Set Current</button><button class="btn" id="dmNew">New…</button><button class="btn" id="dmMod">Modify…</button><button class="btn" id="dmOv">Override…</button><button class="btn" id="dmDel">Delete</button></div></div>
      <div class="row"><span class="spacer"></span><button class="btn primary" data-x>Close</button></div>`);
    wire(c);
    const names = () => { const all0 = AN.dimStyleNames(doc()), all = q(c, '#dmNoX') && q(c, '#dmNoX').checked ? all0.filter((n) => !String(n).includes('|')) : all0; if (q(c, '#dmShow').value !== 'used') return all; const u = new Set((doc().ents || []).filter((e) => e.type === 'dim').map((e) => e.style || 'Standard')); return all.filter((n) => u.has(n) || n === (doc().cdimstyle || 'Standard')); };
    const render = () => {
      const L = names(); if (!L.includes(pick)) pick = L[0];
      const ovOn = (() => { const d = doc(); return !!(d.dimOv && Object.keys(d.dimOv).length && String(d.dimOvStyle || 'Standard').toUpperCase() === String(d.cdimstyle || 'Standard').toUpperCase()); })();
      if (pick === '<style overrides>' && !ovOn) pick = doc().cdimstyle || 'Standard';
      q(c, '#dmList').innerHTML = L.map((n) => `<option${n === pick ? ' selected' : ''}>${esc(n)}</option>${ovOn && n === (doc().cdimstyle || 'Standard') ? `<option${pick === '<style overrides>' ? ' selected' : ''}>&lt;style overrides&gt;</option>` : ''}`).join('');
      q(c, '#dmCur').textContent = doc().cdimstyle || 'Standard'; q(c, '#dmName').textContent = pick;
      q(c, '#dmPrev').innerHTML = previewSvg(pick === '<style overrides>' ? AN.dimStyleOf(doc(), { style: doc().cdimstyle, ov: doc().dimOv }) : AN.dimStyleOf(doc(), { style: pick }));
      { const ov = ovOn && (pick === (doc().cdimstyle || 'Standard') || pick === '<style overrides>'); q(c, '#dmDesc').textContent = `${pick}${ov ? ' + overrides' : ''}${(doc().dimStyles || {})[pick] && doc().dimStyles[pick].annotative ? ' (annotative)' : ''}`; }
    };
    q(c, '#dmList').onchange = () => { pick = q(c, '#dmList').value; render(); }; q(c, '#dmShow').onchange = render; q(c, '#dmNoX').onchange = render;
    q(c, '#dmSet').onclick = () => { if (pick === '<style overrides>') return; A.editDoc((d) => { if (pick === 'Standard') delete d.cdimstyle; else d.cdimstyle = pick; delete d.dimOv; delete d.dimOvStyle; }); render(); }; // another current style drops the overrides
    const reopen = () => { dimStyleManager(); };
    q(c, '#dmNew').onclick = () => {
      let i = 1; while (AN.dimStyleNames(doc()).includes(`Copy of ${pick}${i > 1 ? ` (${i})` : ''}`)) i++;
      const nm = (window.prompt ? window.prompt('New style name:', `Copy of ${pick}${i > 1 ? ` (${i})` : ''}`) : null) || `Copy of ${pick}`;
      if (AN.dimStyleNames(doc()).includes(nm)) { A.echo(`Style "${nm}" exists already.`, 'err'); return; }
      A.closeDialog(); dimStyleEdit(nm, AN.dimStyleOf(doc(), { style: pick }), true, (o) => { if (o) A.editDoc((d) => { d.dimStyles = { ...(d.dimStyles || {}), [nm]: o }; }); pick = nm; reopen(); });
    };
    q(c, '#dmMod').onclick = () => { const nm = pick; A.closeDialog(); dimStyleEdit(nm, AN.dimStyleOf(doc(), { style: nm }), false, (o) => { if (o) A.editDoc((d) => { d.dimStyles = { ...(d.dimStyles || {}), [nm]: o }; }); reopen(); }); };
    q(c, '#dmOv').onclick = () => { // the overrides of the current style: what differs from it is kept, given to new dimensions (as typed dimension variables are)
      const nm = doc().cdimstyle || 'Standard', base = AN.dimStyleOf(doc(), { style: nm }), d0 = doc();
      const cur = d0.dimOv && String(d0.dimOvStyle || 'Standard').toUpperCase() === nm.toUpperCase() ? d0.dimOv : {};
      A.closeDialog(); dimStyleEdit(`<style overrides> of ${nm}`, { ...base, ...cur }, false, (o) => {
        if (o) A.editDoc((d) => { const diff = {}; for (const k of Object.keys(o)) if (k !== 'name' && JSON.stringify(o[k]) !== JSON.stringify(base[k])) diff[k] = o[k]; if (Object.keys(diff).length) { d.dimOv = diff; d.dimOvStyle = nm; } else { delete d.dimOv; delete d.dimOvStyle; } delete d.dimOverride; });
        pick = Object.keys(doc().dimOv || {}).length ? '<style overrides>' : nm; reopen();
      });
    };
    q(c, '#dmDel').onclick = () => {
      if (pick === 'Standard' || pick === (doc().cdimstyle || 'Standard')) { A.echo('The current style and Standard cannot be deleted.', 'err'); return; }
      if ((doc().ents || []).some((e) => e.type === 'dim' && e.style === pick)) { A.echo(`Style "${pick}" is in use.`, 'err'); return; }
      A.editDoc((d) => { const o = { ...(d.dimStyles || {}) }; delete o[pick]; d.dimStyles = o; }); render();
    };
    render();
  }
  { const d0 = C.DIMSTYLE || CMDS.DIMSTYLE; C['-DIMSTYLE'] = d0; C.DIMSTYLE = async (c) => { if (A.getVar('CMDDIA') === 0 || c.preset) return d0(c); dimStyleManager(); }; }

  // ---------------------------------------------------------------- Block Definition dialog (BLOCK; -BLOCK stays on the command line)
  function blockDialog(c0, pre = {}) {
    const st = { name: '', base: [0, 0], ids: (A.selEnts() || []).map((e) => e.id), keep: 'convert', anno: false, uniform: false, explode: true, units: 'Millimeters', desc: '', edit: false, ...pre };
    const c = A.openDialog(`${head('Block Definition')}
      <label>Name <input id="bdN" value="${esc(st.name)}" list="bdNames" style="width:220px"><datalist id="bdNames">${Object.keys(doc().blocks || {}).filter((n) => !n.startsWith('*')).map((n) => `<option value="${esc(n)}">`).join('')}</datalist></label>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px">
        <fieldset style="border:1px solid #3a4450;padding:4px 8px"><legend>Base point</legend><label class="chk"><input type="checkbox" id="bdBOn"${st.baseOn ? ' checked' : ''}> Specify On-screen</label><br><button class="btn" id="bdPick">Pick point</button><br>X <input id="bdX" value="${st.base[0]}" style="width:70px"><br>Y <input id="bdY" value="${st.base[1]}" style="width:70px"></fieldset>
        <fieldset style="border:1px solid #3a4450;padding:4px 8px"><legend>Objects</legend><label class="chk"><input type="checkbox" id="bdOOn"${st.objOn ? ' checked' : ''}> Specify On-screen</label><br><button class="btn" id="bdSel">Select objects</button> <button class="btn" id="bdQs" title="Quick Select">Quick Select…</button><div class="opt-note" id="bdCnt">${st.ids.length ? `${st.ids.length} object(s) selected` : 'No objects selected'}</div>
          ${[['retain', 'Retain'], ['convert', 'Convert to block'], ['delete', 'Delete']].map(([v, t]) => `<label class="chk"><input type="radio" name="bdK" value="${v}"${st.keep === v ? ' checked' : ''}> ${t}</label>`).join('<br>')}</fieldset>
        <fieldset style="border:1px solid #3a4450;padding:4px 8px"><legend>Behavior</legend><label class="chk"><input type="checkbox" id="bdA"${st.anno ? ' checked' : ''}> Annotative</label><br><label class="chk" style="margin-left:18px"><input type="checkbox" id="bdMo"${st.orient ? ' checked' : ''}${st.anno ? '' : ' disabled'}> Match block orientation to layout</label><br><label class="chk"><input type="checkbox" id="bdU"${st.uniform ? ' checked' : ''}> Scale uniformly</label><br><label class="chk"><input type="checkbox" id="bdE"${st.explode ? ' checked' : ''}> Allow exploding</label></fieldset>
      </div>
      <label>Block unit <select id="bdUn">${['Unitless', 'Millimeters', 'Centimeters', 'Meters', 'Inches', 'Feet'].map((u) => `<option${u === st.units ? ' selected' : ''}>${u}</option>`).join('')}</select></label>
      <label>Description <input id="bdD" value="${esc(st.desc)}" style="width:320px"></label>
      <label>Hyperlink <input id="bdH" value="${esc(st.hyper || '')}" placeholder="web address or file" style="width:320px"></label>
      <label class="chk"><input type="checkbox" id="bdEd"${st.edit ? ' checked' : ''}> Open in block editor</label>
      <div class="row"><span class="spacer"></span><button class="btn" data-x>Cancel</button><button class="btn primary" id="bdOk">OK</button></div>`);
    wire(c);
    c.querySelectorAll('input').forEach((i) => (i.onkeydown = (e) => e.stopPropagation()));
    const read = () => Object.assign(st, { baseOn: !!q(c, '#bdBOn').checked, objOn: !!q(c, '#bdOOn').checked, orient: !!q(c, '#bdMo').checked && !!q(c, '#bdA').checked, hyper: q(c, '#bdH').value.trim(), name: q(c, '#bdN').value.trim(), base: [+q(c, '#bdX').value || 0, +q(c, '#bdY').value || 0], keep: (c.querySelector('input[name=bdK]:checked') || {}).value || 'convert', anno: q(c, '#bdA').checked, uniform: q(c, '#bdU').checked, explode: q(c, '#bdE').checked, units: q(c, '#bdUn').value, desc: q(c, '#bdD').value, edit: q(c, '#bdEd').checked });
    q(c, '#bdPick').onclick = () => { read(); A.closeDialog(); A.startRun('BLOCK', async (cc) => { const p = await cc.point('Specify insertion base point:'); if (Array.isArray(p)) st.base = [p[0], p[1]]; blockDialog(cc, st); }); };
    q(c, '#bdSel').onclick = () => { read(); A.closeDialog(); A.startRun('BLOCK', async (cc) => { const ids = await cc.select('Select objects:'); if (ids && ids.length) st.ids = ids; blockDialog(cc, st); }); };
    q(c, '#bdA').onchange = () => { q(c, '#bdMo').disabled = !q(c, '#bdA').checked; };
    q(c, '#bdQs').onclick = () => { read(); A.closeDialog(); A.runCommand('QSELECT'); const t = setInterval(() => { const dlg = document.querySelector('#dialog'); if (dlg && dlg.hidden) { clearInterval(t); st.ids = (A.selEnts() || []).map((e) => e.id); blockDialog(c0, st); } }, 200); };
    q(c, '#bdOk').onclick = () => {
      read();
      if (!st.name || /[<>/\\":;?*|=`]/.test(st.name)) { A.echo('Enter a valid block name.', 'err'); return; }
      if (st.baseOn || st.objOn) { // Specify On-screen: the point and / or the objects are asked after OK
        const exists0 = !!(doc().blocks || {})[st.name];
        if (exists0 && !(A.getVar('EXPERT') >= 2) && typeof window.confirm === 'function' && !window.confirm(`Block "${st.name}" is already defined. Redefine it?`)) return;
        A.closeDialog();
        A.startRun('BLOCK', async (cc) => {
          if (st.baseOn) { const p = await cc.point('Specify insertion base point:'); if (!Array.isArray(p)) return; st.base = [p[0], p[1]]; }
          if (st.objOn) { const ids = await cc.select('Select objects:'); if (!ids || !ids.length) { cc.msg('No objects selected.'); return; } st.ids = ids; }
          if (!st.ids.length) { cc.msg('No objects selected.'); return; }
          makeBlock(st);
        });
        return;
      }
      if (!st.ids.length) { A.echo('No objects selected.', 'err'); return; }
      const exists = !!(doc().blocks || {})[st.name];
      if (exists && !(A.getVar('EXPERT') >= 2) && typeof window.confirm === 'function' && !window.confirm(`Block "${st.name}" is already defined. Redefine it?`)) return;
      A.closeDialog(); makeBlock(st);
    };
  }
  function makeBlock(st) {
    A.editDoc((d) => {
      const set = new Set(st.ids), src = d.ents.filter((e) => set.has(e.id));
      const ents = src.map((e) => { const { id, ...r } = e; return JSON.parse(JSON.stringify(r)); });
      d.blocks = { ...(d.blocks || {}), [st.name]: { ...((d.blocks || {})[st.name] || {}), base: st.base.slice(), ents, ...(st.anno ? { annotative: true } : {}), ...(st.anno && st.orient ? { orient: true } : {}), ...(st.hyper ? { hyperlink: st.hyper } : {}), ...(st.uniform ? { uniform: true } : {}), ...(st.explode ? {} : { noExplode: true }), units: st.units, ...(st.desc ? { desc: st.desc } : {}) } };
      if (st.keep !== 'retain') {
        const at = d.ents.findIndex((e) => set.has(e.id));
        d.ents = d.ents.filter((e) => !set.has(e.id));
        if (st.keep === 'convert') d.ents.splice(Math.max(0, at), 0, { id: G.newId(), type: 'insert', block: st.name, x: st.base[0], y: st.base[1], sx: 1, sy: 1, rot: 0, layer: d.current, color: 256 });
      }
    });
    A.clearSel(); A.echo(`Block "${st.name}" defined with ${st.ids.length} object(s).`);
    if (st.edit) A.runCommand(`BEDIT`), setTimeout(() => A.resolve && A.resolve(st.name), 0);
  }
  { const b0 = C.BLOCK || CMDS.BLOCK; C['-BLOCK'] = async (c) => { // -BLOCK erases the objects it takes (OOPS brings them back); only the dialog can convert them
    const c2 = Object.create(c);
    c2.add = (e) => (e && e.type === 'insert' ? { id: null } : c.add(e));
    c2.remove = (ids) => { if (A.noteErased) A.noteErased(ids.map((id) => c.get(id)).filter(Boolean)); return c.remove(ids); };
    return b0(c2);
  }; C.BLOCK = async (c) => { if (A.getVar('CMDDIA') === 0 || c.preset || c.doc._bedit) return b0(c); blockDialog(c); }; }

  // ---------------------------------------------------------------- Enhanced Attribute Editor (EATTEDIT): Attribute, Text Options, Properties
  function eattDialog(insId) {
    const d = doc(), ins = d.ents.find((e) => e.id === insId); if (!ins) return;
    const at = (ins.attribs || []).map((a) => ({ ...a })); let cur = 0;
    const opts = (list, v) => list.map((x) => `<option${String(x) === String(v) ? ' selected' : ''}>${esc(x)}</option>`).join('');
    const c = A.openDialog(`${head('Enhanced Attribute Editor')}<div class="opt-note">Block: <b>${esc(ins.block)}</b> &nbsp; Tag: <b id="eaTag"></b></div>
      ${tabsHtml([['att', 'Attribute'], ['txt', 'Text Options'], ['prop', 'Properties']])}
      <div class="opt-pane" data-pane="att"><select id="eaList" size="6" style="width:100%"></select><label>Value <input id="eaVal" style="width:260px"></label></div>
      <div class="opt-pane" data-pane="txt" hidden><label>Text Style <select id="eaSty">${opts(AN.textStyleNames(d), '')}</select></label>
        <label>Justification <select id="eaJ">${opts(['L', 'C', 'R', 'M', 'TL', 'TC', 'TR', 'ML', 'MC', 'MR', 'BL', 'BC', 'BR'], '')}</select></label>
        <label>Height <input id="eaH" style="width:70px"></label><label>Rotation <input id="eaR" style="width:70px"></label>
        <label>Width Factor <input id="eaW" style="width:70px"></label><label>Oblique Angle <input id="eaO" style="width:70px"></label>
        <label class="chk"><input type="checkbox" id="eaBk"> Backwards</label></div>
      <div class="opt-pane" data-pane="prop" hidden><label>Layer <select id="eaLay">${opts(d.layers.map((l) => l.name), '')}</select></label>
        <label>Color <select id="eaCol"><option value="256">ByLayer</option><option value="0">ByBlock</option>${[1, 2, 3, 4, 5, 6, 7].map((n) => `<option value="${n}">${['', 'Red', 'Yellow', 'Green', 'Cyan', 'Blue', 'Magenta', 'White'][n]}</option>`).join('')}</select></label></div>
      <div class="row"><button class="btn" id="eaSel">Select block</button><span class="spacer"></span><button class="btn" id="eaApply">Apply</button><button class="btn" data-x>Cancel</button><button class="btn primary" id="eaOk">OK</button></div>`);
    wire(c); wireTabs(c);
    const deg = (r) => +(((r || 0) * 180) / Math.PI).toFixed(4);
    const show = () => {
      q(c, '#eaList').innerHTML = at.map((a, i) => `<option value="${i}"${i === cur ? ' selected' : ''}>${esc(a.tag)}  —  ${esc(a.value ?? '')}</option>`).join('');
      const a = at[cur] || {}; q(c, '#eaTag').textContent = a.tag || ''; q(c, '#eaVal').value = a.value ?? ''; q(c, '#eaVal').disabled = !!a.constant;
      q(c, '#eaSty').value = a.style || 'Standard'; q(c, '#eaJ').value = a.just || 'L'; q(c, '#eaH').value = a.h ?? 2.5; q(c, '#eaR').value = deg(a.rot); q(c, '#eaW').value = a.width ?? 1; q(c, '#eaO').value = deg(a.oblique);
      q(c, '#eaBk').checked = !!a.mx; q(c, '#eaLay').value = a.layer || ins.layer; q(c, '#eaCol').value = String(a.color ?? 256);
    };
    const read = () => {
      const a = at[cur]; if (!a) return;
      if (!a.constant) a.value = q(c, '#eaVal').value;
      const num = (id, f = (x) => x) => { const v = +q(c, id).value; return isFinite(v) ? f(v) : undefined; };
      Object.assign(a, { style: q(c, '#eaSty').value === 'Standard' ? undefined : q(c, '#eaSty').value, just: q(c, '#eaJ').value === 'L' ? undefined : q(c, '#eaJ').value, h: num('#eaH') > 0 ? num('#eaH') : a.h, rot: num('#eaR', (v) => (v * Math.PI) / 180) ?? a.rot, width: num('#eaW') > 0 && num('#eaW') !== 1 ? num('#eaW') : undefined, oblique: num('#eaO', (v) => (v * Math.PI) / 180) || undefined, mx: q(c, '#eaBk').checked || undefined, layer: q(c, '#eaLay').value === ins.layer ? undefined : q(c, '#eaLay').value, color: +q(c, '#eaCol').value === 256 ? undefined : +q(c, '#eaCol').value });
      for (const k of Object.keys(a)) if (a[k] === undefined) delete a[k];
    };
    c.querySelectorAll('input,select').forEach((i) => { i.onkeydown = (e) => e.stopPropagation(); });
    q(c, '#eaList').onchange = () => { read(); cur = +q(c, '#eaList').value; show(); };
    const apply = () => { read(); A.editDoc((dd) => { const i = dd.ents.findIndex((e) => e.id === insId); if (i >= 0) dd.ents[i] = { ...dd.ents[i], attribs: at.map((a) => ({ ...a })) }; }); show(); };
    q(c, '#eaApply').onclick = apply; q(c, '#eaOk').onclick = () => { apply(); A.closeDialog(); };
    q(c, '#eaSel').onclick = () => { A.closeDialog(); A.runCommand('EATTEDIT'); };
    show();
  }
  C.EATTEDIT = async (c) => {
    const r = await c.entity('Select a block:', { types: ['insert'] }); if (!r || typeof r === 'string') return;
    if (!(r.ent.attribs || []).length) { c.msg('That block has no editable attributes.'); return; }
    eattDialog(r.ent.id);
  };
  const rcTimed = () => { const r = rcCfg(); return r.timeSensitive ? r.holdMs || 250 : 0; };
  return { eattDialog, makeBlock, rcTimed, layerFilterDialog, extendOptions, rightClick, closeChoice, purgeDialog, dimStyleManager, blockDialog, colorsDialog, rightClickDialog };
}
