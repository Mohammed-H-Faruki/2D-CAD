// 2DCAD — round 11 screens: Layer States Manager, command alias editor and the spelling check dialog.
// app.js calls install() once; the dialogs are hooked into r11.js HOOKS.
import * as P from './cmdparse.js';
import * as X from './r11lib.js';
import * as R11 from './r11.js';

export function install(A) {
  const { esc } = A;
  const H = R11.HOOKS;
  H.saveText = A.saveText; H.pickFile = A.pickFile; H.refreshLayers = A.refreshLayers;

  // ---------------------------------------------------------------- Layer States Manager
  function layerStates() {
    const d = A.doc, names = X.stateNames(d);
    const c = A.openDialog(`<div class="card-head"><span>Layer States Manager</span><button class="mini" data-x>×</button></div>
      <div class="ls-wrap"><div><select id="lsList" size="8" style="min-width:260px">${names.filter((n) => !(lsNoX && n.includes('|'))).map((n) => `<option value="${esc(n)}">${esc(n)}${d.layerStates[n].desc ? ` — ${esc(d.layerStates[n].desc)}` : ''}</option>`).join('')}</select>
        <label class="chk"><input type="checkbox" id="lsNoX"${lsNoX ? ' checked' : ''}> Don't list layer states in Xrefs</label></div>
      <div class="ls-btns" style="display:flex;flex-direction:column;gap:4px">
        <button class="btn" id="lsNew">New…</button><button class="btn" id="lsSave">Update</button><button class="btn" id="lsEdit">Edit…</button><button class="btn" id="lsRen">Rename</button>
        <button class="btn" id="lsDel">Delete</button><button class="btn" id="lsImp">Import…</button><button class="btn" id="lsExp">Export…</button></div></div>
      <div class="ls-opts"><span>Settings to restore:</span>
        ${X.LS_PROPS.map((p) => `<label class="chk"><input type="checkbox" data-p="${p}" checked> ${{ visible: 'On/Off', frozen: 'Frozen', locked: 'Locked', plot: 'Plot', color: 'Color', ltype: 'Linetype', lw: 'Lineweight', transp: 'Transparency' }[p]}</label>`).join(' ')}
        <label class="chk"><input type="checkbox" id="lsOff"> Turn off layers not in the state</label>
        <label class="chk"><input type="checkbox" id="lsCur"> Set the saved current layer</label>
        <label class="chk"><input type="checkbox" id="lsVpo"${A.activeVp && A.activeVp() ? '' : ' disabled'}> Apply properties as viewport overrides</label></div>
      <div class="row"><span class="spacer"></span><button class="btn" data-x>Close</button><button class="btn primary" id="lsRestore">Restore</button></div>`);
    const q = (s) => c.querySelector(s);
    c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = A.closeDialog));
    const cur = () => q('#lsList').value;
    const ask = (t, v = '') => (typeof prompt === 'function' ? prompt(t, v) : null);
    const redo = (msg) => { if (msg) A.echo(msg); A.refreshLayers(); layerStates(); };
    q('#lsNew').onclick = () => { const n = ask('New layer state name:'); if (!n) return; const desc = ask('Description (optional):') || ''; let er = null; A.editDoc((dd) => { er = X.saveState(dd, n, desc); }); redo(er || `Layer state "${n.trim()}" saved.`); };
    q('#lsSave').onclick = () => { const n = cur(); if (!n) return; const desc = d.layerStates[n].desc; let er = null; A.editDoc((dd) => { er = X.saveState(dd, n, desc); }); redo(er || `Layer state "${n}" updated from the current layers.`); };
    q('#lsRen').onclick = () => { const n = cur(); if (!n) return; const to = ask('New name:', n); if (!to) return; let er = null; A.editDoc((dd) => { er = X.renameState(dd, n, to); }); redo(er); };
    q('#lsDel').onclick = () => { const n = cur(); if (!n) return; A.editDoc((dd) => { X.deleteState(dd, n); }); redo(`Layer state "${n}" deleted.`); };
    q('#lsExp').onclick = () => { const n = cur(); A.saveText(`${n || 'layer-states'}.las.json`, X.exportStates(A.doc, n || undefined)); };
    q('#lsImp').onclick = async () => { const f = await A.pickFile('.json,.las,.txt'); if (!f) return; let r = null; A.editDoc((dd) => { r = X.importStates(dd, f.text); }); redo(r.error || `Imported ${r.names.length} layer state(s)${r.added ? `, ${r.added} new layer(s)` : ''}.`); };
    q('#lsNoX').onchange = () => { lsNoX = !!q('#lsNoX').checked; layerStates(); };
    q('#lsEdit').onclick = () => { const n = cur(); if (n) editState(n); };
    q('#lsRestore').onclick = () => {
      const n = cur(); if (!n) { A.echo('Pick a layer state first.'); return; }
      let props = X.LS_PROPS.filter((p) => { const b = c.querySelector(`[data-p="${p}"]`); return !b || b.checked !== false; });
      const vp = q('#lsVpo') && q('#lsVpo').checked && A.activeVp ? A.activeVp() : null;
      if (vp && props.includes('frozen')) { props = props.filter((p) => p !== 'frozen'); const st = d.layerStates[n]; vp.frozenLayers = Object.entries(st.layers || {}).filter(([, s]) => s.frozen).map(([k]) => k); } // frozen layers become frozen in the current viewport only
      let er = null; A.editDoc((dd) => { er = X.restoreState(dd, n, { props, offMissing: !!q('#lsOff').checked, current: !!q('#lsCur').checked }); });
      A.echo(er || `Layer state "${n}" restored.`); A.refreshLayers(); A.closeDialog();
    };
  }

  function editState(n) { // Edit Layer State: the layers it holds and what it keeps for each
    const st = A.doc.layerStates[n], rows = Object.entries(st.layers || {});
    const ck = (k, on) => `<input type="checkbox" data-k="${k}"${on ? ' checked' : ''}>`;
    const c = A.openDialog(`<div class="card-head"><span>Edit Layer State - ${esc(n)}</span><button class="mini" data-x>×</button></div>
      <div style="max-height:300px;overflow:auto"><table class="lm-tbl"><tr><th>Name</th><th>On</th><th>Frozen</th><th>Locked</th><th>Plot</th><th>Color</th></tr>
      ${rows.map(([ln, s]) => `<tr data-l="${esc(ln)}"><td>${esc(ln)}</td><td>${ck('visible', s.visible !== false)}</td><td>${ck('frozen', !!s.frozen)}</td><td>${ck('locked', !!s.locked)}</td><td>${ck('plot', s.plot !== false)}</td><td><input data-k="color" value="${esc(String(s.color ?? ''))}" style="width:46px"></td></tr>`).join('')}</table></div>
      <div class="row"><span class="spacer"></span><button class="btn primary" id="leOk">OK</button><button class="btn" data-x>Cancel</button></div>`);
    c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = () => layerStates()));
    c.querySelector('#leOk').onclick = () => {
      const upd = {};
      c.querySelectorAll('[data-l]').forEach((tr) => { const ln = tr.getAttribute('data-l'), s = { ...(st.layers[ln] || {}) }; tr.querySelectorAll('[data-k]').forEach((i) => { const k = i.getAttribute('data-k'); if (k === 'color') { const v = parseInt(i.value, 10); if (v >= 1 && v <= 255) s.color = v; } else s[k] = !!i.checked; }); upd[ln] = s; });
      A.editDoc((dd) => { dd.layerStates = { ...dd.layerStates, [n]: { ...dd.layerStates[n], layers: { ...dd.layerStates[n].layers, ...upd } } }; });
      A.echo(`Layer state "${n}" edited.`); layerStates();
    };
  }
  let lsNoX = true;

  // ---------------------------------------------------------------- alias editor
  function aliasDialog(filter = '') {
    const all = Object.keys(P.ALIASES).sort();
    const f = filter.trim().toUpperCase();
    const list = all.filter((a) => !f || a.includes(f) || P.ALIASES[a].includes(f));
    const c = A.openDialog(`<div class="card-head"><span>Command Aliases</span><button class="mini" data-x>×</button></div>
      <div class="row"><input id="alFind" type="search" placeholder="Search alias or command" value="${esc(filter)}" style="width:220px"><span class="spacer"></span><span>${all.length} aliases</span></div>
      <select id="alList" size="12" style="width:100%;font-family:monospace">${list.map((a) => `<option value="${esc(a)}">${esc(a.padEnd(12, ' '))} ${esc(P.ALIASES[a])}</option>`).join('')}</select>
      <div class="row"><label>Alias <input id="alA" style="width:90px"></label><label>Command <input id="alC" style="width:160px" list="alCmds"></label>
        <datalist id="alCmds">${Object.keys(P.COMMANDS).sort().map((k) => `<option value="${esc(k)}">`).join('')}</datalist>
        <button class="btn primary" id="alSet">Add / Change</button><button class="btn" id="alDel">Delete</button></div>
      <div class="row"><button class="btn" id="alImp">Import…</button><button class="btn" id="alExp">Export…</button><button class="btn" id="alReset">Reset to built-in</button><span class="spacer"></span><button class="btn" data-x>Close</button></div>`);
    const q = (s) => c.querySelector(s);
    c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = A.closeDialog));
    q('#alFind').oninput = () => aliasDialog(q('#alFind').value);
    q('#alList').onchange = () => { const a = q('#alList').value; q('#alA').value = a; q('#alC').value = P.ALIASES[a] || ''; };
    q('#alSet').onclick = () => { const er = R11.setAlias(q('#alA').value, q('#alC').value); if (er) A.echo(er, 'err'); else { A.echo(`${q('#alA').value.toUpperCase()} now runs ${q('#alC').value.toUpperCase().replace(/^\*/, '')}.`); aliasDialog(filter); } };
    q('#alDel').onclick = () => { const a = (q('#alA').value || q('#alList').value || '').toUpperCase(); if (!P.ALIASES[a]) { A.echo(`"${a}" is not an alias.`, 'err'); return; } R11.setAlias(a, null); A.echo(`Alias ${a} deleted.`); aliasDialog(filter); };
    q('#alExp').onclick = () => A.saveText('2dcad-aliases.pgp', X.formatPGP(P.ALIASES));
    q('#alImp').onclick = async () => { const fl = await A.pickFile('.pgp,.txt'); if (!fl) return; const r = R11.importAliasText(fl.text); A.echo(`${r.added} alias(es) added${r.skipped.length ? `; skipped ${r.skipped.slice(0, 8).join(', ')}${r.skipped.length > 8 ? '…' : ''}` : ''}.`); aliasDialog(filter); };
    q('#alReset').onclick = () => { R11.resetAliases(); A.echo('Aliases set back to the built-in list.'); aliasDialog(filter); };
  }

  // ---------------------------------------------------------------- spelling
  function spellDialog(qn) {
    return new Promise((resolve) => {
      let done = false; const fin = (v) => { if (done) return; done = true; A.onDialogClose(null); A.closeDialog(); resolve(v); };
      const c = A.openDialog(`<div class="card-head"><span>Check Spelling</span><button class="mini" data-x>×</button></div>
        <label>Not in dictionary <input id="spW" value="${esc(qn.word)}" readonly style="width:200px"></label>
        <label>Change to <input id="spTo" value="${esc(qn.suggestions[0] || qn.word)}" style="width:200px"></label>
        <select id="spSug" size="5" style="width:200px">${qn.suggestions.map((s) => `<option>${esc(s)}</option>`).join('')}</select>
        <div class="sp-ctx" style="opacity:.75;max-width:420px;overflow:hidden">${esc(String(qn.context).slice(0, 160))}</div>
        <div class="row"><button class="btn" id="spAdd">Add to Dictionary</button><button class="btn" id="spIgn">Ignore</button><button class="btn" id="spIgnA">Ignore All</button>
          <button class="btn primary" id="spCh">Change</button><button class="btn" id="spChA">Change All</button><button class="btn" data-x>Close</button></div>`);
      const q = (s) => c.querySelector(s);
      A.onDialogClose(() => { if (!done) { done = true; resolve({ action: 'stop' }); } });
      c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = () => fin({ action: 'stop' })));
      q('#spSug').onchange = () => { q('#spTo').value = q('#spSug').value; };
      q('#spAdd').onclick = () => fin({ action: 'add' });
      q('#spIgn').onclick = () => fin({ action: 'ignore' });
      q('#spIgnA').onclick = () => fin({ action: 'ignoreAll' });
      q('#spCh').onclick = () => fin({ action: 'change', to: q('#spTo').value });
      q('#spChA').onclick = () => fin({ action: 'changeAll', to: q('#spTo').value });
    });
  }

  H.layerStates = layerStates; H.aliasDialog = () => aliasDialog(''); H.spellDialog = spellDialog;
  R11.loadAliasEdits();
  return { layerStates, aliasDialog, spellDialog };
}
