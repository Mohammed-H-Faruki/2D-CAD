// 2DCAD — round 14 screens: Drafting Settings, Drawing Units, the running object snap list, Quick Properties,
// in-place text editors (single-line and multiline, with the contextual Text Editor tab), the Hatch Creation tab,
// and the pen table (plot style) editor. app.js calls install() once with its API.
import * as X from './r14lib.js';
import * as G from './geom.js';
import * as AN from './annot.js';
import * as HT from './hatch.js';
import { HOOKS } from './r14.js';

export function install(A) {
  /** Tooltip appearance (size step -3..6, transparency %), kept in this browser. */
  const tipApp = (v) => { try { if (v) { globalThis.localStorage.setItem('2dcad.tipapp', JSON.stringify(v)); return v; } return { size: 0, transp: 0, ...JSON.parse(globalThis.localStorage.getItem('2dcad.tipapp') || '{}') }; } catch { return { size: 0, transp: 0, ...(v || {}) }; } };
  A.tipApp = tipApp;
  const { h, esc } = A;
  const q = (root, s) => root.querySelector(s);
  const fmtN = (v, d = 4) => { const s = Number(v).toFixed(d); return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s; };

  // ---------------------------------------------------------------- Drafting Settings (DSETTINGS / OSNAP / DS / SE / OS)
  function draftingDialog(tab = 'snap') {
    const T = A.toggles, ok = (b) => (b ? ' checked' : '');
    const su = A.getVar('SNAPUNIT') || [10, 10], gu = A.getVar('GRIDUNIT') || [10, 10], osm = A.getVar('OSMODE') & 16383;
    const kinds = new Set(X.osmodeKinds(osm));
    const polarList = [90, 45, 30, 22.5, 18, 15, 10, 5];
    const tabs = [['snap', 'Snap and Grid'], ['polar', 'Polar Tracking'], ['osnap', 'Object Snap'], ['dyn', 'Dynamic Input'], ['qp', 'Quick Properties'], ['cycle', 'Selection Cycling']];
    const c = A.openDialog(`<div class="card-head"><span>Drafting Settings</span><button class="mini" data-x>×</button></div>
      <div class="ds-tabs" style="display:flex;gap:2px;border-bottom:1px solid #444;margin-bottom:8px">${tabs.map(([k, t]) => `<button class="btn ds-tab${k === tab ? ' on' : ''}" data-tab="${k}">${t}</button>`).join('')}</div>
      <div class="ds-pane" data-pane="snap" style="display:grid;grid-template-columns:1fr 1fr;gap:10px;grid-auto-flow:dense">
        <fieldset style="grid-column:1"><legend><label class="chk"><input type="checkbox" id="dsSnap"${ok(T.snap)}> Snap On (F9)</label></legend>
          <label>Snap X spacing <input id="dsSx" type="number" step="any" min="0" value="${fmtN(su[0])}" style="width:90px"></label>
          <label>Snap Y spacing <input id="dsSy" type="number" step="any" min="0" value="${fmtN(su[1])}" style="width:90px"></label>
          <label class="chk"><input type="checkbox" id="dsEq" checked> Equal X and Y spacing</label>
          </fieldset>
        <fieldset style="grid-column:2"><legend>Grid style</legend><div>Display dotted grid in:</div>
          <label class="chk"><input type="checkbox" id="dsGs1"${ok((A.getVar('GRIDSTYLE') | 0) & 1)}> 2D model space</label><br><label class="chk"><input type="checkbox" id="dsGs2"${ok((A.getVar('GRIDSTYLE') | 0) & 2)}> Block editor</label><br><label class="chk"><input type="checkbox" id="dsGs4"${ok((A.getVar('GRIDSTYLE') | 0) & 4)}> Sheet/Layout</label></fieldset>
        <fieldset style="grid-column:1"><legend>Polar spacing</legend><label>Polar distance <input id="dsPd" type="number" step="any" min="0" value="${fmtN(A.getVar('POLARDIST') || 0)}" style="width:90px"></label></fieldset>
        <fieldset style="grid-column:1"><legend>Snap type</legend>
          <label class="chk"><input type="radio" name="dsSt" id="dsGrid"${ok(A.getVar('SNAPTYPE') !== 1)}> Grid snap</label>
          <div style="margin-left:20px"><label class="chk"><input type="radio" name="dsSs" id="dsRect"${ok(!A.getVar('SNAPSTYL'))}> Rectangular snap</label><br><label class="chk"><input type="radio" name="dsSs" id="dsIsoSnap"${ok(A.getVar('SNAPSTYL'))}> Isometric snap</label></div>
          <label class="chk"><input type="radio" name="dsSt" id="dsPolarSnap"${ok(A.getVar('SNAPTYPE') === 1)}> PolarSnap</label></fieldset>
        <fieldset style="grid-column:2;grid-row:span 2"><legend><label class="chk"><input type="checkbox" id="dsGridOn"${ok(T.grid)}> Grid On (F7)</label></legend>
          <label>Grid X spacing <input id="dsGx" type="number" step="any" min="0" value="${fmtN(gu[0])}" style="width:90px"></label>
          <label>Grid Y spacing <input id="dsGy" type="number" step="any" min="0" value="${fmtN(gu[1])}" style="width:90px"></label>
          <label>Major line every <input id="dsMaj" type="number" min="1" max="100" value="${A.getVar('GRIDMAJOR')}" style="width:60px"></label>
          <div style="margin-top:4px">Grid behavior</div>
          <label class="chk"><input type="checkbox" id="dsAdapt"${ok(A.getVar('GRIDDISPLAY') & 2)}> Adaptive grid</label>
          <label class="chk"><input type="checkbox" id="dsSub"${ok(A.getVar('GRIDDISPLAY') & 4)}> Allow subdivision below grid spacing</label>
          <label class="chk"><input type="checkbox" id="dsBeyond"${ok(A.getVar('GRIDDISPLAY') & 1)}> Display grid beyond Limits</label>
          <label class="chk"><input type="checkbox" id="dsFollow" disabled> Follow Dynamic UCS</label></fieldset>
      </div>
      <div class="ds-pane" data-pane="polar" hidden>
        <label class="chk"><input type="checkbox" id="dsPolar"${ok(T.polar)}> Polar Tracking On (F10)</label>
        <label>Increment angle <select id="dsInc">${polarList.map((v) => `<option${v === A.settings.polarAng ? ' selected' : ''}>${v}</option>`).join('')}${polarList.includes(A.settings.polarAng) ? '' : `<option selected>${A.settings.polarAng}</option>`}</select></label>
        <label class="chk"><input type="checkbox" id="dsAddOn"${ok(A.getVar('POLARMODE') & 4)}> Additional angles</label> <input id="dsAdd" value="${String(A.getVar('POLARADDANG') || '')}" placeholder="e.g. 12;75" style="width:120px">
        <div>Polar angle measurement: <label class="chk"><input type="radio" name="dsPm" id="dsAbs"${ok(!A.settings.polarRel)}> Absolute</label> <label class="chk"><input type="radio" name="dsPm" id="dsRel"${ok(A.settings.polarRel)}> Relative to last segment</label></div>
        <label class="chk"><input type="checkbox" id="dsOtrack"${ok(T.otrack)}> Object Snap Tracking On (F11)</label>
      </div>
      <div class="ds-pane" data-pane="osnap" hidden>
        <div class="row"><label class="chk"><input type="checkbox" id="dsOsnap"${ok(T.osnap)}> Object Snap On (F3)</label><label class="chk"><input type="checkbox" id="dsOtrack2"${ok(T.otrack)}> Object Snap Tracking On (F11)</label></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:2px 16px;margin:8px 0">${X.OSNAP_BITS.map(([k, , label]) => `<label class="chk"><input type="checkbox" data-os="${k}"${ok(kinds.has(k))}> ${label}</label>`).join('')}</div>
        <div class="row"><button class="btn" id="dsAll">Select All</button><button class="btn" id="dsNone">Clear All</button></div>
      </div>
      <div class="ds-pane" data-pane="dyn" hidden>
        <label class="chk"><input type="checkbox" id="dsDyn"${ok(T.dyn)}> Enable Pointer Input and Dimension Input (F12)</label>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 16px;margin-top:6px">
          <fieldset><legend>Pointer input: format for second points</legend>
            <label class="chk"><input type="radio" name="dsPif" id="dsPifPolar"${ok(A.getVar('DYNPIFORMAT') !== 1)}> Polar format</label> <label class="chk"><input type="radio" name="dsPif" id="dsPifCart"${ok(A.getVar('DYNPIFORMAT') === 1)}> Cartesian format</label><br>
            <label class="chk"><input type="radio" name="dsPic" id="dsPicRel"${ok(A.getVar('DYNPICOORDS') !== 1)}> Relative coordinates</label> <label class="chk"><input type="radio" name="dsPic" id="dsPicAbs"${ok(A.getVar('DYNPICOORDS') === 1)}> Absolute coordinates</label></fieldset>
          <fieldset><legend>Dimension input while grip stretching</legend>
            <label class="chk"><input type="radio" name="dsDiv" id="dsDiv0"${ok(A.getVar('DYNDIVIS') === 0)}> Show only 1 dimension input field</label><br>
            <label class="chk"><input type="radio" name="dsDiv" id="dsDiv1"${ok(A.getVar('DYNDIVIS') === 1)}> Show 2 dimension input fields at a time</label><br>
            <label class="chk"><input type="radio" name="dsDiv" id="dsDiv2"${ok(A.getVar('DYNDIVIS') === 2)}> Show every dimension input field (with the change fields)</label></fieldset>
          <fieldset style="grid-column:span 2"><legend>Tooltip appearance</legend>
            <label>Size <input id="dsTipSize" type="range" min="-3" max="6" step="1" value="${tipApp().size}"></label> <label>Transparency <input id="dsTipTr" type="range" min="0" max="80" step="5" value="${tipApp().transp}">%</label><br>
            <label class="chk"><input type="radio" name="dsTipAll" id="dsTipAll1"${ok(A.getVar('DYNTOOLTIPS') !== 0)}> Use these settings for every drafting tooltip</label>
            <label class="chk"><input type="radio" name="dsTipAll" id="dsTipAll0"${ok(A.getVar('DYNTOOLTIPS') === 0)}> Use them only for Dynamic Input tooltips</label></fieldset>
        </div>
        <label class="chk"><input type="checkbox" id="dsDynPrompt"${ok(A.getVar('DYNPROMPT') !== 0)}> Show command prompting and command input near the crosshairs</label>
      </div>
      <div class="ds-pane" data-pane="qp" hidden>
        <label class="chk"><input type="checkbox" id="dsQp"${ok(A.getVar('QPMODE') > 0)}> Show the Quick Properties palette on selection (Ctrl+Shift+P)</label>
        <div>Location: <label class="chk"><input type="radio" name="dsQl" id="dsQlCur"${ok(A.getVar('QPLOCATION') === 0)}> Next to the cursor</label> <label class="chk"><input type="radio" name="dsQl" id="dsQlFloat"${ok(A.getVar('QPLOCATION') === 1)}> Floating</label></div>
      </div>
      <div class="ds-pane" data-pane="cycle" hidden>
        <label class="chk"><input type="checkbox" id="dsCycle"${ok(T.selcycle)}> Allow selection cycling (Ctrl+W)</label>
      </div>
      <div class="row"><button class="btn" id="dsOpt">Options…</button><span class="spacer"></span><button class="btn primary" id="dsOk">OK</button><button class="btn" data-x>Cancel</button></div>`);
    c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = A.closeDialog));
    const show = (k) => { c.querySelectorAll('.ds-pane').forEach((p) => { p.hidden = p.dataset.pane !== k; p.style.display = p.dataset.pane !== k ? 'none' : p.dataset.pane === 'snap' ? 'grid' : 'block'; }); c.querySelectorAll('.ds-tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === k)); };
    c.querySelectorAll('.ds-tab').forEach((b) => (b.onclick = () => show(b.dataset.tab)));
    show(tab);
    const eq = q(c, '#dsEq');
    if (q(c, '#dsSx')) q(c, '#dsSx').oninput = () => { if (eq.checked) q(c, '#dsSy').value = q(c, '#dsSx').value; };
    const boxes = () => [...c.querySelectorAll('[data-os]')];
    if (q(c, '#dsAll')) q(c, '#dsAll').onclick = () => boxes().forEach((b) => { b.checked = true; });
    if (q(c, '#dsNone')) q(c, '#dsNone').onclick = () => boxes().forEach((b) => { b.checked = false; });
    if (q(c, '#dsOpt')) q(c, '#dsOpt').onclick = () => { A.closeDialog(); A.runCommand('OPTIONS'); };
    q(c, '#dsOk').onclick = () => {
      const num = (s, d) => { const v = parseFloat(q(c, s) && q(c, s).value); return v > 0 ? v : d; };
      A.setVar('SNAPUNIT', [num('#dsSx', su[0]), num('#dsSy', su[1])]);
      A.setVar('GRIDUNIT', [num('#dsGx', gu[0]), num('#dsGy', gu[1])]);
      A.setVar('GRIDMAJOR', Math.max(1, Math.min(100, Math.round(num('#dsMaj', 5)))));
      A.setVar('GRIDDISPLAY', (A.getVar('GRIDDISPLAY') & ~7) | (q(c, '#dsAdapt').checked ? 2 : 0) | (q(c, '#dsBeyond').checked ? 1 : 0) | (q(c, '#dsSub').checked ? 4 : 0));
      A.setVar('GRIDSTYLE', (q(c, '#dsGs1').checked ? 1 : 0) | (q(c, '#dsGs2').checked ? 2 : 0) | (q(c, '#dsGs4').checked ? 4 : 0));
      if (!!q(c, '#dsIsoSnap').checked !== !!A.getVar('SNAPSTYL')) A.setVar('SNAPSTYL', q(c, '#dsIsoSnap').checked ? 1 : 0);
      try { A.setVar('DYNPIFORMAT', q(c, '#dsPifCart').checked ? 1 : 0); A.setVar('DYNPICOORDS', q(c, '#dsPicAbs').checked ? 1 : 0); A.setVar('DYNDIVIS', q(c, '#dsDiv2').checked ? 2 : q(c, '#dsDiv0').checked ? 0 : 1); A.setVar('DYNTOOLTIPS', q(c, '#dsTipAll0').checked ? 0 : 1); tipApp({ size: +q(c, '#dsTipSize').value || 0, transp: +q(c, '#dsTipTr').value || 0 }); if (A.applyTips) A.applyTips(); A.setVar('DYNPROMPT', q(c, '#dsDynPrompt').checked ? 1 : 0); } catch { /* */ }
      A.setVar('SNAPTYPE', q(c, '#dsPolarSnap').checked ? 1 : 0);
      const flag = (id, k) => { const el = q(c, id); if (el && !!el.checked !== !!T[k]) A.setToggle(k, !!el.checked); };
      flag('#dsSnap', 'snap'); flag('#dsGridOn', 'grid'); flag('#dsPolar', 'polar'); flag('#dsDyn', 'dyn'); flag('#dsCycle', 'selcycle');
      const ot = q(c, '#dsOtrack2').checked !== !!T.otrack ? q(c, '#dsOtrack2').checked : q(c, '#dsOtrack').checked; if (ot !== !!T.otrack) A.setToggle('otrack', ot);
      const inc = parseFloat(q(c, '#dsInc').value); if (inc > 0) { A.settings.polarAng = inc; A.saveToggles(); }
      A.setVar('POLARADDANG', String(q(c, '#dsAdd').value || '').trim()); A.setVar('POLARMODE', (A.getVar('POLARMODE') & ~4) | (q(c, '#dsAddOn').checked ? 4 : 0));
      A.settings.polarRel = !!q(c, '#dsRel').checked;
      { const pd = parseFloat(q(c, '#dsPd').value); if (pd >= 0) A.setVar('POLARDIST', pd); }
      const on = boxes().filter((b) => b.checked).map((b) => b.dataset.os);
      A.setVar('OSMODE', X.osmodeOf(on) | (q(c, '#dsOsnap').checked ? 0 : X.OSMODE_OFF));
      A.setVar('QPMODE', q(c, '#dsQp').checked ? 1 : -1); A.setVar('QPLOCATION', q(c, '#dsQlFloat').checked ? 1 : 0);
      A.closeDialog(); A.refreshChips(); A.scheduleDraw(true); quickProps();
    };
  }

  // ---------------------------------------------------------------- Drawing Units (UNITS / UN)
  function unitsDialog() {
    const u = X.unitsOf(A.doc);
    const sel = (id, opts, cur) => `<select id="${id}">${opts.map(([v, t]) => `<option value="${v}"${String(v) === String(cur) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
    const precOpts = (lu, au) => [...Array(9).keys()].map((p) => [p, au === undefined ? X.formatLength(1.5, { lunits: lu, luprec: p }) : X.formatAngle(0, { aunits: au, auprec: p })]);
    const c = A.openDialog(`<div class="card-head"><span>Drawing Units</span><button class="mini" data-x>×</button></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
        <fieldset><legend>Length</legend><label>Type ${sel('unLu', Object.entries(X.LUNITS_NAMES), u.lunits)}</label><label>Precision <span id="unLpW">${sel('unLp', precOpts(u.lunits), u.luprec)}</span></label></fieldset>
        <fieldset><legend>Angle</legend><label>Type ${sel('unAu', Object.entries(X.AUNITS_NAMES), u.aunits)}</label><label>Precision <span id="unApW">${sel('unAp', precOpts(0, u.aunits), u.auprec)}</span></label>
          <label class="chk"><input type="checkbox" id="unCw"${u.angdir ? ' checked' : ''}> Clockwise</label></fieldset>
      </div>
      <fieldset><legend>Insertion scale</legend><label>Units to scale inserted content ${sel('unIns', X.INSUNITS_NAMES.map((n, i) => [i, n]), u.insunits)}</label></fieldset>
      <fieldset><legend>Sample Output</legend><div id="unSample" style="font-family:monospace"></div></fieldset>
      <div class="row"><button class="btn" id="unDir">Direction…</button><span class="spacer"></span><button class="btn primary" id="unOk">OK</button><button class="btn" data-x>Cancel</button></div>`);
    c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = A.closeDialog));
    let base = u.angbase;
    const cur = () => ({ lunits: +q(c, '#unLu').value, luprec: +q(c, '#unLp').value, aunits: +q(c, '#unAu').value, auprec: +q(c, '#unAp').value, angbase: base, angdir: q(c, '#unCw').checked ? 1 : 0, insunits: +q(c, '#unIns').value });
    const sample = () => { const v = cur(); const s = q(c, '#unSample'); if (s) s.textContent = `${X.formatLength(1.5, v)},${X.formatLength(2.0039, v)},${X.formatLength(0, v)}   ${X.formatLength(3, v)}<${X.formatAngle(Math.PI / 4, v)}`; };
    q(c, '#unLu').onchange = () => { const v = cur(); q(c, '#unLpW').innerHTML = sel('unLp', precOpts(v.lunits), Math.min(v.luprec, 8)); q(c, '#unLp').onchange = sample; sample(); };
    q(c, '#unAu').onchange = () => { const v = cur(); q(c, '#unApW').innerHTML = sel('unAp', precOpts(0, v.aunits), v.auprec); q(c, '#unAp').onchange = sample; sample(); };
    for (const id of ['#unLp', '#unAp', '#unCw']) if (q(c, id)) q(c, id).onchange = sample;
    q(c, '#unDir').onclick = () => {
      const v = prompt ? (typeof prompt === 'function' ? prompt('Base angle (degrees: 0 East, 90 North, 180 West, 270 South):', fmtN((base * 180) / Math.PI)) : null) : null;
      if (v !== null && v !== undefined && isFinite(parseFloat(v))) { base = (parseFloat(v) * Math.PI) / 180; sample(); }
    };
    q(c, '#unOk').onclick = () => { A.editDoc((d) => { d.units = cur(); }); A.closeDialog(); HOOKS.unitsChanged && HOOKS.unitsChanged(); A.echo(`Units: ${X.LUNITS_NAMES[cur().lunits]}, ${cur().luprec} places; angles ${X.AUNITS_NAMES[cur().aunits]}.`); };
    sample();
  }

  // ---------------------------------------------------------------- running object snaps: the tick list on the status bar
  function osnapMenu(x, y) {
    const v = A.getVar('OSMODE'), on = new Set(X.osmodeKinds(v & 16383));
    const toggle = (k) => { const s = new Set(on); if (s.has(k)) s.delete(k); else s.add(k); A.setVar('OSMODE', X.osmodeOf([...s]) | (v & X.OSMODE_OFF)); };
    A.popupMenu(x, y, [...X.OSNAP_BITS.map(([k, , label]) => ({ label, on: on.has(k), run: () => toggle(k) })), '-', { label: 'Object Snap Settings…', run: () => draftingDialog('osnap') }], 'Running object snaps');
  }

  // ---------------------------------------------------------------- Quick Properties
  let qpEl = null;
  const TYPE = { line: 'Line', circle: 'Circle', arc: 'Arc', polyline: 'Polyline', ellipse: 'Ellipse', text: 'Text', mtext: 'MText', dim: 'Dimension', hatch: 'Hatch', insert: 'Block Reference', mleader: 'Multileader', spline: 'Spline', point: 'Point' };
  function quickProps(force) {
    const ents = A.selEnts();
    const on = force || A.getVar('QPMODE') > 0;
    if (!on || !ents.length || A.running) { if (qpEl) { qpEl.remove(); qpEl = null; } return; }
    if (!qpEl) { qpEl = h('div', { class: 'qprops' }); qpEl.style.cssText = 'position:absolute;right:12px;top:12px;z-index:40;background:#2a323c;border:1px solid #4a5563;border-radius:6px;padding:6px 8px;min-width:220px;font-size:12px;box-shadow:0 4px 14px rgba(0,0,0,.4)'; (A.canvasWrap || document.body).appendChild(qpEl); }
    qpEl.innerHTML = '';
    if (A.getVar('QPLOCATION') === 0 && A.cursor && !force) { const cs = A.cursor(); if (cs) { qpEl.style.right = 'auto'; qpEl.style.left = `${Math.round(cs[0] + 28)}px`; qpEl.style.top = `${Math.max(8, Math.round(cs[1] - 20))}px`; } } // QPLOCATION 0: by the cursor
    const same = ents.every((e) => e.type === ents[0].type), e0 = ents[0];
    const head = h('div', { class: 'qp-head' }); head.style.cssText = 'display:flex;justify-content:space-between;font-weight:600;margin-bottom:4px';
    head.append(h('span', {}, `${esc(same ? TYPE[e0.type] || e0.type : 'All')} (${ents.length})`));
    const x = h('button', { class: 'mini', title: 'Close' }, '×'); x.onclick = () => { qpEl.remove(); qpEl = null; }; head.append(x);
    qpEl.append(head);
    const grid = h('div'); grid.style.cssText = 'display:grid;grid-template-columns:auto 1fr;gap:3px 8px;align-items:center'; qpEl.append(grid);
    const row = (label, el) => { grid.append(h('span', {}, esc(label)), el); };
    const ro = (label, v) => row(esc(label), h('span', { style: 'opacity:.8' }, esc(v == null ? '' : String(v))));
    const edit = (label, val, apply) => { const i = h('input', { value: val, style: 'width:110px' }); i.onkeydown = (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') { apply(i.value); } }; i.onchange = () => apply(i.value); row(label, i); };
    const col = e0.color ?? 256, colSame = ents.every((e) => (e.color ?? 256) === col);
    const cb = h('button', { class: 'colbtn' }, colSame ? (col === 256 ? 'ByLayer' : `Color ${col}${e0.tc != null ? ' (true)' : ''}`) : '*varies*');
    cb.onclick = () => A.openColorPicker(cb, colSame ? col : 256, true, (c2, tc) => { A.applyToSel((e) => { const n = { ...e, color: c2 }; if (tc != null) n.tc = tc; else delete n.tc; return n; }); quickProps(); }, e0.tc);
    row('Color', cb);
    const ls = h('select'); for (const L of A.doc.layers) { const o = h('option', { value: L.name }, L.name); if (ents.every((e) => e.layer === L.name)) o.selected = true; ls.appendChild(o); }
    ls.onchange = () => { A.applyToSel((e) => ({ ...e, layer: ls.value })); quickProps(); }; row('Layer', ls);
    ro('Linetype', ents.every((e) => (e.ltype || 'ByLayer') === (e0.ltype || 'ByLayer')) ? e0.ltype || 'ByLayer' : '*varies*');
    if (same && ents.length === 1) {
      const set = (patch) => { A.applyToSel((e) => ({ ...e, ...patch })); quickProps(); };
      const num = (v) => { const n = parseFloat(v); return isFinite(n) ? n : null; };
      switch (e0.type) {
        case 'line': ro('Length', fmtN(Math.hypot(e0.x2 - e0.x1, e0.y2 - e0.y1))); ro('Angle', `${fmtN((Math.atan2(e0.y2 - e0.y1, e0.x2 - e0.x1) * 180) / Math.PI)}°`); break;
        case 'circle': edit('Radius', fmtN(e0.r), (v) => { const n = num(v); if (n > 0) set({ r: n }); }); ro('Area', fmtN(Math.PI * e0.r * e0.r)); break;
        case 'arc': edit('Radius', fmtN(e0.r), (v) => { const n = num(v); if (n > 0) set({ r: n }); }); break;
        case 'polyline': { const s = h('select'); s.append(h('option', { value: '0' }, 'No'), h('option', { value: '1' }, 'Yes')); s.value = e0.closed ? '1' : '0'; s.onchange = () => set({ closed: s.value === '1' }); row('Closed', s); break; }
        case 'text': case 'mtext': edit('Contents', e0.text, (v) => v && set({ text: v })); edit('Height', fmtN(e0.h), (v) => { const n = num(v); if (n > 0) set({ h: n }); }); break;
        case 'dim': edit('Text override', e0.text ?? '', (v) => { const n = { ...e0 }; if (!v || v === '<>') delete n.text; else n.text = v; A.applyToSel(() => n); quickProps(); }); break;
        case 'hatch': edit('Pattern', e0.pattern || 'SOLID', (v) => { if (HT.findPattern(v, A.doc)) set({ pattern: HT.findPattern(v, A.doc).name }); }); edit('Scale', fmtN(e0.scale ?? 1), (v) => { const n = num(v); if (n > 0) set({ scale: n }); }); break;
        case 'insert': ro('Name', e0.block); edit('Rotation', fmtN(((e0.rot || 0) * 180) / Math.PI), (v) => { const n = num(v); if (n != null) set({ rot: (n * Math.PI) / 180 }); }); break;
      }
    }
  }

  // ---------------------------------------------------------------- in-place text editors
  let ed = null; // { el, kind, pending, opts }
  const txState = { bold: false };
  function closeInplace() {
    if (!ed) return;
    try { ed.el.remove(); if (ed.ruler) ed.ruler.remove(); } catch { /* */ }
    if (ed.kind === 'mtext') { const rb = A.ribbon(); if (rb) rb.setTabVisible('Text Editor', false); }
    ed = null;
  }
  function placeText(o) {
    let x = o.x, y = o.y, hh = o.h || 2.5, rot = o.rot || 0;
    const e = o.edit;
    if (e) {
      if (e.type === 'dim') { try { const g = G.dimGeometry(e, A.doc).text; x = g.x; y = g.y; hh = g.h; rot = g.rot || 0; } catch { /* */ } }
      else { x = e.x; y = e.y; hh = e.h || hh; rot = e.rot || 0; }
    }
    return { x, y, hh, rot };
  }
  function openInplace(p) {
    closeInplace();
    const o = p.opts.inplace; if (!o || !A.canvasWrap) return;
    const kind = o.kind === 'mtext' ? 'mtext' : 'text';
    const pl = placeText(o), V = A.view, s = V.w2s(pl.x, pl.y);
    const px = Math.max(8, Math.min(260, pl.hh * V.scale * 1.35)); // CSS sizes the em box; capitals are about 0.72 em
    const el = h(kind === 'mtext' ? 'textarea' : 'input', { class: `inplace inplace-${kind}`, spellcheck: 'true' });
    el.value = o.value != null ? String(o.value).replace(/\\P/g, kind === 'mtext' ? '\n' : ' ') : '';
    const st = el.style;
    st.position = 'absolute'; st.zIndex = '35'; st.background = 'rgba(20,26,32,.55)'; st.color = '#ffffff'; st.border = '1px dashed #9fe8c8'; st.outline = 'none';
    st.font = `${px}px sans-serif`; st.lineHeight = '1.25'; st.padding = '0 2px';
    const ang = -(pl.rot * 180) / Math.PI;
    if (kind === 'text') {
      st.left = `${s[0] - 3}px`; st.top = `${s[1] - px * 1.05}px`; st.minWidth = `${px * 3}px`; st.width = `${Math.max(px * 4, (el.value.length + 2) * px * 0.6)}px`;
      st.transformOrigin = `0 ${px * 1.1}px`; if (ang) st.transform = `rotate(${ang}deg)`;
      el.addEventListener('input', () => { st.width = `${Math.max(px * 4, (el.value.length + 2) * px * 0.6)}px`; });
    } else {
      const corner = o.corner || [pl.x, pl.y], cs = V.w2s(corner[0], corner[1]);
      const w = o.w > 0 ? o.w * V.scale : (o.edit && o.edit.w > 0 ? o.edit.w * V.scale : px * 20);
      st.left = `${cs[0]}px`; st.top = `${cs[1]}px`; st.width = `${Math.max(px * 6, w)}px`; st.minHeight = `${px * 3}px`; st.resize = 'both';
      if (ang) { st.transformOrigin = '0 0'; st.transform = `rotate(${ang}deg)`; }
      // the ruler above the box: ticks every text height
      const ruler = h('div', { class: 'inplace-ruler' }); const rs = ruler.style;
      rs.position = 'absolute'; rs.zIndex = '35'; rs.left = st.left; rs.top = `${cs[1] - 12}px`; rs.width = st.width; rs.height = '11px';
      rs.background = `repeating-linear-gradient(90deg, #9fe8c8 0 1px, transparent 1px ${Math.max(4, px)}px) bottom/100% 5px no-repeat, #2a323c`; rs.borderBottom = '1px solid #9fe8c8';
      A.canvasWrap.appendChild(ruler);
      ed = { ruler };
    }
    A.canvasWrap.appendChild(el);
    ed = { ...(ed || {}), el, kind, pending: p, opts: o, attach: o.attach || (o.edit && o.edit.attach) || 1, h: pl.hh, style: o.style };
    el.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') return; // the app cancels the command
      ev.stopPropagation();
      if (kind === 'text' && ev.key === 'Enter') { ev.preventDefault(); submit(); return; }
      if (kind === 'mtext' && ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); submit(); return; }
    });
    if (kind === 'mtext') { const rb = A.ribbon(); if (rb) rb.setTabVisible('Text Editor', true); fillTextWidgets(); }
    setTimeout(() => { try { el.focus(); if (el.select && o.value) el.select(); } catch { /* */ } }, 0);
  }
  function submit(extra) {
    if (!ed) return;
    const p = A.pending; if (!p || p !== ed.pending) { closeInplace(); return; }
    const raw = ed.el.value;
    if (ed.kind === 'mtext') {
      const text = raw.replace(/\r?\n/g, '\\P');
      const out = { text, attach: ed.attach, h: ed.h, style: ed.style, ...(ed.ls ? { ls: ed.ls } : {}), ...(ed.mask ? { bgmask: true } : {}), ...(ed.anno ? { anno: true } : {}), ...(extra || {}) };
      closeInplace(); A.answer(text ? out : '', text || '(empty)'); return;
    }
    closeInplace();
    if (extra && extra.at) { A.answer({ text: raw, at: extra.at }, raw || '(moved)'); return; }
    A.answer(raw, raw);
  }
  /** A click on the drawing while an editor is open: the single-line editor moves to the point, the multiline one closes. */
  function inplaceClick(pt) {
    if (!ed || !A.pending || A.pending !== ed.pending) return false;
    if (ed.kind === 'text' && !ed.opts.edit) { submit({ at: pt.slice() }); return true; }
    submit(); return true;
  }
  // Text Editor tab: formatting codes wrapped round the selection of the open multiline editor
  function wrapSel(pre, post = '}') {
    if (!ed || ed.kind !== 'mtext') return;
    const el = ed.el, a = el.selectionStart ?? el.value.length, b = el.selectionEnd ?? a;
    el.value = el.value.slice(0, a) + pre + el.value.slice(a, b) + post + el.value.slice(b);
    try { el.focus(); el.selectionStart = a + pre.length; el.selectionEnd = b + pre.length; } catch { /* */ }
  }
  const insertAt = (t) => { if (!ed) return; const el = ed.el, a = el.selectionStart ?? el.value.length; el.value = el.value.slice(0, a) + t + el.value.slice(el.selectionEnd ?? a); try { el.focus(); el.selectionStart = el.selectionEnd = a + t.length; } catch { /* */ } };
  function fillTextWidgets() {
    const W = A.rbw;
    if (W.txStyle) { W.txStyle.innerHTML = ''; const s = h('select', { title: 'Text style' }); for (const n of AN.textStyleNames(A.doc)) { const o = h('option', { value: n }, n); if (ed && n === (ed.style || AN.STD)) o.selected = true; s.appendChild(o); } s.onchange = () => { if (ed) ed.style = s.value; }; W.txStyle.appendChild(s); }
    if (W.txHeight) { W.txHeight.innerHTML = ''; const i = h('input', { type: 'number', step: 'any', min: '0', value: ed ? fmtN(ed.h) : '2.5', title: 'Text height', style: 'width:64px' }); i.onkeydown = (e) => e.stopPropagation(); i.onchange = () => { const v = parseFloat(i.value); if (!(v > 0) || !ed) return; const el = ed.el; if (el.selectionStart !== el.selectionEnd) wrapSel(`{\\H${fmtN(v / ed.h)}x;`); else ed.h = v; }; W.txHeight.append(h('span', {}, 'Height '), i); }
    if (W.txFont) { W.txFont.innerHTML = ''; const s = h('select', { title: 'Font of the selected text' }); for (const f of ['(style font)', 'Arial', 'Calibri', 'Consolas', 'Courier New', 'Georgia', 'Segoe UI', 'Tahoma', 'Times New Roman', 'Verdana', 'simplex', 'romans', 'txt']) s.appendChild(h('option', { value: f }, f)); s.onchange = () => { if (s.value && s.value[0] !== '(') wrapSel(`{\\f${s.value}|b0|i0;`); s.selectedIndex = 0; }; W.txFont.appendChild(s); }
    if (W.txColor) { W.txColor.innerHTML = ''; const b = h('button', { class: 'btn', title: 'Text color' }, 'Color'); b.onclick = () => A.openColorPicker(b, 7, true, (c2) => { if (c2 === 256) return; wrapSel(`{\\C${c2};`); }); W.txColor.appendChild(b); }
  }
  Object.assign(A.UI_ACTS, {
    txBold: () => wrapSel('{\\fsans|b1;'), txItalic: () => wrapSel('{\\fsans|i1;'), txUnder: () => wrapSel('\\L', '\\l'), txOver: () => wrapSel('\\O', '\\o'),
    txStack: () => { if (!ed) return; const el = ed.el, a = el.selectionStart, b = el.selectionEnd; const t = el.value.slice(a, b); if (/[/#^]/.test(t)) { el.value = el.value.slice(0, a) + `\\S${t.replace('/', '^')};` + el.value.slice(b); } },
    txLeft: () => { if (ed) ed.attach = 1 + 3 * Math.floor((ed.attach - 1) / 3); }, txCenter: () => { if (ed) ed.attach = 2 + 3 * Math.floor((ed.attach - 1) / 3); }, txRight: () => { if (ed) ed.attach = 3 + 3 * Math.floor((ed.attach - 1) / 3); },
    txSpacing: () => { if (!ed) return; const r = A.anchorRect('txSpacing'); A.popupMenu(r.left, r.bottom + 2, [1, 1.5, 2, 2.5].map((v) => ({ label: `${v}x`, run: () => { if (ed) ed.ls = v; } })), 'Line spacing'); },
    txWidth: () => { if (ed) ed.el.style.width = `${parseFloat(ed.el.style.width) * 1.25}px`; },
    txSymbol: () => { const r = A.anchorRect('txSymbol'); A.popupMenu(r.left, r.bottom + 2, [['Degree  %%d', '%%d'], ['Plus/Minus  %%p', '%%p'], ['Diameter  %%c', '%%c'], ['Almost equal  \\U+2248', '\\U+2248'], ['Angle  \\U+2220', '\\U+2220'], ['Boundary line  \\U+E100', '\\U+E100'], ['Center line  \\U+2104', '\\U+2104'], ['Delta  \\U+0394', '\\U+0394'], ['Electrical phase  \\U+0278', '\\U+0278'], ['Flow line  \\U+E101', '\\U+E101'], ['Identity  \\U+2261', '\\U+2261'], ['Initial length  \\U+E200', '\\U+E200'], ['Monument line  \\U+E102', '\\U+E102'], ['Not equal  \\U+2260', '\\U+2260'], ['Ohm  \\U+2126', '\\U+2126'], ['Omega  \\U+03A9', '\\U+03A9'], ['Property line  \\U+214A', '\\U+214A'], ['Subscript 2  \\U+2082', '\\U+2082'], ['Squared  \\U+00B2', '\\U+00B2'], ['Cubed  \\U+00B3', '\\U+00B3'], ['Non-breaking space', '\\~']].map(([l, t]) => ({ label: l, run: () => insertAt(t) })), 'Symbol'); },
    txField: () => { const d = new Date(); insertAt(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`); },
    txSpell: () => { if (!ed) return; const words = ed.el.value.split(/[^A-Za-z']+/).filter(Boolean); A.echo(words.length ? `Spell check runs on the text when it is placed (SPELL); ${words.length} word(s).` : 'No words to check.'); },
    txFind: () => { if (!ed) return; const f = typeof prompt === 'function' ? prompt('Find:') : null; if (!f) return; const r = typeof prompt === 'function' ? prompt(`Replace "${f}" with:`, '') : null; if (r === null) return; ed.el.value = ed.el.value.split(f).join(r); },
    txUpper: () => { if (!ed) return; const el = ed.el, a = el.selectionStart, b = el.selectionEnd; if (a === b) el.value = el.value.toUpperCase(); else el.value = el.value.slice(0, a) + el.value.slice(a, b).toUpperCase() + el.value.slice(b); },
    txClose: () => submit(),
    txMask: () => { if (!ed) return; ed.mask = !ed.mask; A.toggles.txMask = ed.mask; A.refreshChips(); A.echo(ed.mask ? 'Background mask on: the text hides what is behind it.' : 'Background mask off.'); },
    txAnno: () => { if (!ed) return; ed.anno = !ed.anno; A.toggles.txAnno = ed.anno; A.refreshChips(); },
    txJustify: () => { if (!ed) return; const r = A.anchorRect('txJustify'); const N = ['Top Left', 'Top Center', 'Top Right', 'Middle Left', 'Middle Center', 'Middle Right', 'Bottom Left', 'Bottom Center', 'Bottom Right']; A.popupMenu(r.left, r.bottom + 2, N.map((t, i) => ({ label: t, on: ed && ed.attach === i + 1, run: () => { if (ed) ed.attach = i + 1; } })), 'Justification'); },
    txBullets: () => { if (!ed) return; const r = A.anchorRect('txBullets'); const apply = (kind) => { const el = ed.el; const lines = el.value.split(/\r?\n/).map((l) => l.replace(/^(\u2022 |\d+\. |[a-z]\. )/, '')); el.value = lines.map((l, i) => (kind === 'b' ? `\u2022 ${l}` : kind === 'n' ? `${i + 1}. ${l}` : kind === 'l' ? `${String.fromCharCode(97 + (i % 26))}. ${l}` : l)).join('\n'); }; A.popupMenu(r.left, r.bottom + 2, [{ label: 'Off', run: () => apply('') }, { label: 'Numbered', run: () => apply('n') }, { label: 'Lettered', run: () => apply('l') }, { label: 'Bulleted', run: () => apply('b') }], 'Bullets and Numbering'); },
    txImport: async () => { if (!ed || !A.pickFileBytes) return; const f = await A.pickFileBytes('.txt,text/plain'); if (!f) return; insertAt(new TextDecoder().decode(f.bytes).replace(/\r\n/g, '\n')); },
    txAutoCaps: () => { if (!ed) return; ed.caps = !ed.caps; A.toggles.txAutoCaps = ed.caps; A.refreshChips(); if (ed.caps && !ed.capsOn) { ed.capsOn = true; ed.el.addEventListener('input', () => { if (!ed || !ed.caps) return; const el = ed.el, a = el.selectionStart; el.value = el.value.toUpperCase(); try { el.selectionStart = el.selectionEnd = a; } catch { /* */ } }); } },
    txRuler: () => { if (!ed) return; ed.ruler = !ed.ruler; A.toggles.txRuler = ed.ruler; A.refreshChips(); ed.el.style.backgroundImage = ed.ruler ? 'repeating-linear-gradient(90deg, rgba(140,160,180,.5) 0 1px, transparent 1px 10px)' : ''; ed.el.style.backgroundSize = ed.ruler ? '100% 6px' : ''; ed.el.style.backgroundRepeat = 'no-repeat'; },
    txUndo: () => { if (!ed) return; try { ed.el.focus(); document.execCommand('undo'); } catch { /* */ } },
    txRedo: () => { if (!ed) return; try { ed.el.focus(); document.execCommand('redo'); } catch { /* */ } },
    txMore: () => { if (!ed) return; const r = A.anchorRect('txMore'); A.popupMenu(r.left, r.bottom + 2, [{ label: 'Remove Character Formatting', run: () => { if (ed) ed.el.value = AN.mtextPlain(ed.el.value.replace(/\r?\n/g, '\\P')).replace(/\n/g, '\n'); } }, { label: 'Select All', run: () => { if (ed) { ed.el.focus(); ed.el.select(); } } }, { label: 'Background Mask', run: () => A.UI_ACTS.txMask() }], 'More'); },
  });

  // ---------------------------------------------------------------- Hatch Creation tab
  const live = () => A.settings.hpLive;
  const refresh = () => { const L = live(); if (!L) return; L.dirty = true; const p = A.pending; if (p && p.kind === 'point' && (p.opts.hiddenKw || []).includes('Refresh')) A.resolve('Refresh'); fillHatchWidgets(); };
  function fillHatchWidgets() {
    const W = A.rbw, L = live(); if (!L) return;
    if (W.hcGallery) {
      W.hcGallery.innerHTML = '';
      const g = h('div', { class: 'hc-gallery' }); g.style.cssText = 'display:grid;grid-template-columns:repeat(6,34px);gap:2px;max-height:64px;overflow:auto';
      for (const n of HT.patternNames(A.doc).slice(0, 60)) {
        const b = h('button', { class: `hc-pat${n === L.pattern ? ' on' : ''}`, title: n }); b.style.cssText = `width:34px;height:30px;font-size:8px;padding:0;border:1px solid ${n === L.pattern ? '#9fe8c8' : '#4a5563'};background:#20262d;color:#ccc;overflow:hidden`;
        b.innerHTML = patSwatch(n); b.onmouseenter = () => { L.preview = n; }; b.onclick = () => { L.pattern = n; refresh(); };
        g.appendChild(b);
      }
      W.hcGallery.appendChild(g);
    }
    const numIn = (W0, label, val, set, step = 'any') => { if (!W0) return; W0.innerHTML = ''; const i = h('input', { type: 'number', step, value: val, style: 'width:64px' }); i.onkeydown = (e) => e.stopPropagation(); i.onchange = () => { set(parseFloat(i.value)); refresh(); }; W0.append(h('span', {}, `${label} `), i); };
    const slider = (W0, label, val, min, max, set) => { // a slider with its value box, as on the Hatch Creation tab
      if (!W0) return; W0.innerHTML = '';
      const r = h('input', { type: 'range', min: String(min), max: String(max), step: '1', value: String(val), style: 'width:70px;vertical-align:middle', title: label });
      const i = h('input', { type: 'number', step: '1', min: String(min), max: String(max), value: String(val), style: 'width:46px' }); i.onkeydown = (e) => e.stopPropagation();
      r.oninput = () => { i.value = r.value; }; r.onchange = () => { set(parseFloat(r.value)); refresh(); }; i.onchange = () => { set(parseFloat(i.value)); refresh(); };
      W0.append(h('span', {}, `${label} `), r, i);
    };
    slider(W.hcAngle, 'Angle', Math.round((L.angle * 180) / Math.PI), 0, 359, (v) => { if (isFinite(v)) L.angle = (v * Math.PI) / 180; });
    numIn(W.hcScale, 'Scale', fmtN(L.scale), (v) => { if (v > 0) L.scale = v; });
    slider(W.hcTransp, 'Transparency', L.transp || 0, 0, 90, (v) => { if (v >= 0 && v <= 90) L.transp = v; });
    if (W.hcBg) { W.hcBg.innerHTML = ''; const b = h('button', { class: 'btn', title: 'Background color' }, L.bg ? `Background ${L.bg}` : 'Background: None'); b.onclick = () => A.openColorPicker(b, L.bg || 7, false, (c2) => { L.bg = c2 >= 1 && c2 <= 255 ? c2 : null; refresh(); }); b.oncontextmenu = (e) => { e.preventDefault(); L.bg = null; refresh(); }; W.hcBg.appendChild(b); }
    numIn(W.hcGap, 'Gap tolerance', fmtN(A.getVar('HPGAPTOL') || 0), (v) => { if (v >= 0) { try { A.setVar('HPGAPTOL', v); } catch { /* */ } } });
    if (W.hcOrder) { W.hcOrder.innerHTML = ''; const s = h('select', { title: 'Draw order of the new hatch' }); const cur = A.getVar('HPDRAWORDER') ?? 3; ['Do Not Assign', 'Send to Back', 'Bring to Front', 'Send Behind Boundary', 'Bring in Front of Boundary'].forEach((t, k) => { const o = h('option', { value: String(k) }, t); if (k === cur) o.selected = true; s.appendChild(o); }); s.onchange = () => { try { A.setVar('HPDRAWORDER', +s.value); } catch { /* */ } }; W.hcOrder.appendChild(s); }
    if (W.hcType) { W.hcType.innerHTML = ''; const s = h('select', { title: 'Hatch type' }); for (const [v, t] of [['pattern', 'Pattern'], ['SOLID', 'Solid'], ['GRADIENT', 'Gradient']]) { const o = h('option', { value: v }, t); if ((v === 'pattern' && L.pattern !== 'SOLID' && L.pattern !== 'GRADIENT') || v === L.pattern) o.selected = true; s.appendChild(o); } s.onchange = () => { L.pattern = s.value === 'pattern' ? 'ANSI31' : s.value; refresh(); }; W.hcType.appendChild(s); }
    if (W.hcColors) { W.hcColors.innerHTML = ''; const b = h('button', { class: 'btn', title: 'Hatch color' }, L.color == null ? 'Use Current' : L.color === 256 ? 'ByLayer' : L.color === 0 ? 'ByBlock' : `Color ${L.color}`); b.onclick = () => A.openColorPicker(b, L.color ?? 256, true, (c2) => { L.color = c2; refresh(); }); W.hcColors.appendChild(b); }
    if (W.hcIslands) { W.hcIslands.innerHTML = ''; const s = h('select', { title: 'Island detection' }); for (const [v, t] of [['normal', 'Normal Island Detection'], ['outer', 'Outer Island Detection'], ['ignore', 'Ignore Island Detection']]) { const o = h('option', { value: v }, t); if (v === L.style) o.selected = true; s.appendChild(o); } s.onchange = () => { L.style = s.value; refresh(); }; W.hcIslands.appendChild(s); }
    if (W.hcRetain) { W.hcRetain.innerHTML = ''; const s = h('select', { title: 'Retain boundaries' }); for (const [v, t] of [['', "Don't Retain Boundaries"], ['polyline', 'Retain Boundaries - Polyline'], ['region', 'Retain Boundaries - Region']]) { const o = h('option', { value: v }, t); if ((L.retain || '') === v) o.selected = true; s.appendChild(o); } s.onchange = () => { L.retain = s.value || undefined; }; W.hcRetain.appendChild(s); }
    if (W.hcLayer) { W.hcLayer.innerHTML = ''; const s = h('select', { title: 'Hatch layer override' }); s.appendChild(h('option', { value: '' }, 'Use Current')); for (const ly of A.doc.layers) { const o = h('option', { value: ly.name }, ly.name); if (L.layer === ly.name) o.selected = true; s.appendChild(o); } s.onchange = () => { L.layer = s.value || undefined; L.dirty = true; }; W.hcLayer.appendChild(s); }
    if (W.hcIso) { W.hcIso.innerHTML = ''; const iso = /^ISO/i.test(String(L.pattern || '')); const s = h('select', { title: 'ISO pen width' }); for (const v of ['0.13', '0.18', '0.25', '0.35', '0.50', '0.70', '1.00', '1.40', '2.00']) { const o = h('option', { value: v }, `${v} mm`); if (Math.abs((+L.scale || 1) - +v) < 1e-9) o.selected = true; s.appendChild(o); } s.disabled = !iso; s.onchange = () => { L.scale = +s.value; L.dirty = true; refresh(); }; W.hcIso.append(h('span', {}, 'ISO pen width '), s); }
    if (W.hcDouble) { W.hcDouble.innerHTML = ''; const lb = h('label', { class: 'chk', title: 'Cross-hatches a user-defined pattern (only user-defined patterns can be doubled)' }); const cb = h('input', { type: 'checkbox', disabled: 'disabled' }); lb.append(cb, h('span', {}, ' Double')); W.hcDouble.appendChild(lb); }
    A.toggles.hcOrgStore = !!L.storeOrigin; A.toggles.hcPaper = !!L.paperRel;
    A.toggles.hcAssoc = !!L.assoc; A.refreshChips();
  }
  function patSwatch(n) {
    if (n === 'SOLID') return '<svg viewBox="0 0 30 26" width="30" height="26"><rect x="2" y="2" width="26" height="22" fill="#9aa"/></svg>';
    const p = HT.findPattern(n, A.doc); const fams = (p && p.lines && p.lines.length && p.lines) || [{ a: 45, d: [0, 4] }];
    let d = '';
    for (const f of fams.slice(0, 3)) { const a = ((f.a ?? 0) * Math.PI) / 180, dd = Array.isArray(f.d) ? Math.abs(f.d[1]) || 3 : f.d || 3, sp = Math.max(3, Math.min(8, dd * 1.2)); const c = Math.cos(a), s2 = Math.sin(a); for (let k = -6; k <= 6; k++) { const ox = 15 - s2 * k * sp, oy = 13 + c * k * sp; d += `M${(ox - c * 30).toFixed(1)} ${(oy + s2 * 30).toFixed(1)}L${(ox + c * 30).toFixed(1)} ${(oy - s2 * 30).toFixed(1)}`; } }
    return `<svg viewBox="0 0 30 26" width="30" height="26"><clipPath id="c${n}"><rect x="2" y="2" width="26" height="22"/></clipPath><path d="${d}" stroke="#bcc" stroke-width=".8" clip-path="url(#c${n})"/><text x="15" y="25" font-size="5" text-anchor="middle" fill="#ddd">${esc(n.slice(0, 8))}</text></svg>`;
  }
  const answerKw = (kw) => { const p = A.pending; if (!p) return; const all = [...(p.opts.keywords || []), ...(p.opts.hiddenKw || [])]; const k = all.includes(kw) ? kw : kw === 'Select' && all.includes('Select objects') ? 'Select objects' : null; if (k) A.resolve(k); };
  Object.assign(A.UI_ACTS, {
    hcPick: () => A.echo('Pick internal points in the drawing.'), hcSelect: () => answerKw('Select'), hcUndo: () => answerKw('Undo'),
    hcOrigin: async () => { const L = live(); if (!L) return; A.echo('Click the new hatch origin in the drawing (next click).'); L.waitOrigin = true; },
    ...Object.fromEntries([['hcOrgBL', 'BL'], ['hcOrgBR', 'BR'], ['hcOrgTL', 'TL'], ['hcOrgTR', 'TR'], ['hcOrgC', 'C']].map(([k, m]) => [k, () => { const L = live(); if (!L) return; L.originMode = m; L.origin = null; L.dirty = true; refresh(); }])),
    hcOrgCur: () => { const L = live(); if (!L) return; L.originMode = undefined; L.origin = null; L.dirty = true; refresh(); },
    hcOrgStore: () => { const L = live(); if (!L) return; L.storeOrigin = !L.storeOrigin; refresh(); },
    hcPaper: () => { const L = live(); if (!L) return; L.paperRel = !L.paperRel; refresh(); },
    hcAssoc: () => { const L = live(); if (!L) return; L.assoc = !L.assoc; refresh(); },
    hcMatch: () => { const L = live(); if (!L) return; const e = A.selEnts().find((x) => x.type === 'hatch'); if (!e) { A.echo('Select a hatch first, then Match Properties.'); return; } Object.assign(L, { pattern: e.pattern, scale: e.scale ?? 1, angle: e.angle || 0, color: e.color === 256 ? null : e.color ?? null }); refresh(); },
    hcClose: () => { const p = A.pending; if (p) A.resolve(null); },
  });
  /** A click during HATCH that sets the origin (after Set Origin) instead of picking an area. */
  function hatchClick(pt) { const L = live(); if (!L || !L.waitOrigin) return false; L.waitOrigin = false; L.origin = pt.slice(); refresh(); A.echo('Hatch origin set.'); return true; }
  function onCommand(name, on) {
    const rb = A.ribbon(); if (!rb) return;
    if (name === 'HATCH' || name === 'GRADIENT') { rb.setTabVisible('Hatch Creation', on); if (on) setTimeout(fillHatchWidgets, 0); }
  }

  // ---------------------------------------------------------------- pen tables (plot styles)
  const userTables = () => { try { return JSON.parse(window.localStorage.getItem('2dcad.pentables') || '{}') || {}; } catch { return {}; } };
  const saveTables = (t) => { try { window.localStorage.setItem('2dcad.pentables', JSON.stringify(t)); } catch { /* */ } };
  function penTable(name) { if (!name || name === 'None') return null; const u = userTables(); if (u[name]) return u[name]; if (X.PEN_TABLES.includes(name)) return X.builtinTable(name); return null; }
  const tableNames = () => ['None', ...X.PEN_TABLES, ...Object.keys(userTables()).filter((n) => !X.PEN_TABLES.includes(n))];
  function penEditor(name, done) {
    const t = JSON.parse(JSON.stringify(penTable(name) || X.builtinTable('acad.ctb'))); t.name = name;
    let cur = 1;
    const c = A.openDialog(`<div class="card-head"><span>Pen Table Editor — ${esc(name)}</span><button class="mini" data-x>×</button></div>
      <div style="display:flex;gap:10px"><select id="peList" size="14" style="width:130px">${[...Array(255).keys()].map((i) => `<option value="${i + 1}"${i === 0 ? ' selected' : ''}>Color ${i + 1}</option>`).join('')}</select>
      <div style="display:flex;flex-direction:column;gap:6px">
        <label>Pen color <select id="peCol"><option value="obj">Use object color</option><option value="7">Black</option><option value="gray">Grayscale</option><option value="idx">Index color…</option><option value="hex">RGB…</option></select> <input id="peVal" style="width:80px"></label>
        <label>Lineweight (mm, empty = object) <input id="peLw" style="width:70px"></label>
        <label>Screening (%) <input id="peScr" type="number" min="0" max="100" style="width:70px"></label>
        <div class="row"><button class="btn" id="peAllBlack">All black</button><button class="btn" id="peAllObj">All object color</button></div></div></div>
      <div class="row"><button class="btn" id="peLoad">Load table…</button><button class="btn" id="peSaveF">Save to file…</button><span class="spacer"></span><button class="btn primary" id="peOk">Save &amp; Close</button><button class="btn" data-x>Cancel</button></div>`);
    c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = () => { A.closeDialog(); if (done) done(null); }));
    const show = () => { const p = t.pens[cur]; q(c, '#peCol').value = p.color == null ? 'obj' : p.color === 7 ? '7' : p.color === 'gray' ? 'gray' : typeof p.color === 'number' ? 'idx' : 'hex'; q(c, '#peVal').value = typeof p.color === 'number' && p.color !== 7 ? p.color : typeof p.color === 'string' && p.color[0] === '#' ? p.color : ''; q(c, '#peLw').value = p.lw >= 0 ? p.lw : ''; q(c, '#peScr').value = p.screen ?? 100; };
    const read = () => { const p = t.pens[cur]; const k = q(c, '#peCol').value, v = q(c, '#peVal').value.trim(); p.color = k === 'obj' ? null : k === '7' ? 7 : k === 'gray' ? 'gray' : k === 'idx' ? Math.max(1, Math.min(255, parseInt(v, 10) || 7)) : /^#[0-9a-f]{6}$/i.test(v) ? v : null; const lw = parseFloat(q(c, '#peLw').value); p.lw = lw >= 0 ? lw : -1; p.screen = Math.max(0, Math.min(100, parseInt(q(c, '#peScr').value, 10) || 100)); };
    for (const id of ['#peCol', '#peVal', '#peLw', '#peScr']) q(c, id).onchange = read;
    q(c, '#peList').onchange = () => { read(); cur = +q(c, '#peList').value; show(); };
    q(c, '#peAllBlack').onclick = () => { for (const p of Object.values(t.pens)) p.color = 7; show(); };
    q(c, '#peAllObj').onclick = () => { for (const p of Object.values(t.pens)) p.color = null; show(); };
    q(c, '#peLoad').onclick = async () => { const f = await A.pickFileBytes('.ctb,.json,.txt'); if (!f) return; const nt = await X.readPenFile(f.bytes, f.name); if (!nt) { A.echo('That file is not a pen table this program can read.', 'err'); return; } Object.assign(t.pens, nt.pens); show(); A.echo(`Pens read from ${f.name}.`); };
    q(c, '#peSaveF').onclick = () => { read(); A.saveText(`${name.replace(/\.ctb$/i, '')}.pens.json`, X.formatPenTable(t)); };
    q(c, '#peOk').onclick = () => { read(); const u = userTables(); u[name] = t; saveTables(u); A.closeDialog(); if (done) done(name); };
    show();
  }

  HOOKS.draftingDialog = draftingDialog; HOOKS.unitsDialog = unitsDialog;
  return { draftingDialog, unitsDialog, osnapMenu, quickProps, openInplace, closeInplace, inplaceClick, onCommand, hatchClick, penTable, tableNames, penEditor, get editing() { return !!ed; } };
}
