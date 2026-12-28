// 2DCAD — round 10 screens: dynamic block grips and block editor marks, Sheet Set Manager palette, Data Extraction,
// lookup table and field dialogs. Gets the app's internals through the `A` object passed to install().
import * as G from './geom.js';
import * as DB from './dynblock.js';
import * as FL from './fields.js';
import * as PR from './pdfread.js';
import { HOOKS, refreshVis } from './r10.js';

const PCOL = '#c08cff', ACOL = '#ffcf5a';

export function install(A) {
  const { h, esc } = A;
  const st = { ssSel: new Set() };

  // ---------------------------------------------------------------- grips
  /** Draw one dynamic grip (shape) at screen x,y. */
  function drawDynGrip(c, g, x, y, r, hot) {
    c.save();
    c.fillStyle = hot ? '#ff6b5a' : '#2bb3c8'; c.strokeStyle = hot ? '#ffe1dc' : '#d8f6ff'; c.lineWidth = 1;
    const a = -(g.ang || 0); // screen y is flipped
    c.beginPath();
    if (g.shape === 'arrow') { const R = r + 2; c.moveTo(x + Math.cos(a) * R * 1.4, y + Math.sin(a) * R * 1.4); c.lineTo(x + Math.cos(a + 2.4) * R, y + Math.sin(a + 2.4) * R); c.lineTo(x + Math.cos(a - 2.4) * R, y + Math.sin(a - 2.4) * R); c.closePath(); }
    else if (g.shape === 'circle') c.arc(x, y, r + 1, 0, Math.PI * 2);
    else if (g.shape === 'triangle') { const R = r + 2; c.moveTo(x + Math.cos(a) * R, y + Math.sin(a) * R); c.lineTo(x + Math.cos(a + 2.1) * R, y + Math.sin(a + 2.1) * R); c.lineTo(x + Math.cos(a - 2.1) * R, y + Math.sin(a - 2.1) * R); c.closePath(); }
    else if (g.shape === 'dropdown') { c.moveTo(x - r - 1, y - r + 1); c.lineTo(x + r + 1, y - r + 1); c.lineTo(x, y + r + 1); c.closePath(); }
    else c.rect(x - r, y - r, 2 * r, 2 * r);
    c.fill(); c.stroke(); c.restore();
  }
  const worldOf = (doc, ins, def, ents) => { const M = DB.insertMatrix(ins, def); return ents.filter((e) => e.type !== 'attdef').map((e) => { try { const w = G.transform({ ...e }, M); if (e.layer === '0' || e.layer == null) w.layer = ins.layer; return w; } catch { return null; } }).filter(Boolean).flatMap((e) => (e.type === 'insert' ? G.expandInsert(e, doc) : [e])); };
  const setVals = (c, id, vals, name) => {
    c.editDoc((d) => { const i = d.ents.findIndex((e) => e.id === id); if (i >= 0) d.ents[i] = DB.applyValues(d, d.ents[i], vals, name); });
    A.resetCaches();
  };
  /** A dynamic grip was clicked: change that parameter (drag for linear / point / rotation, click for flip, list for the rest). */
  async function dynGrip(c, r, g) {
    const doc = A.doc, ins = c.get(g.id), def = DB.defOf(doc, ins);
    const p = def && DB.paramOf(def.dyn, g.param); if (!p) return;
    const vals = { ...(ins.dyn || {}) };
    if (p.type === 'flip') { vals[p.name] = DB.resolve(def, vals)[p.name] ? 0 : 1; setVals(c, ins.id, vals, p.name); return; }
    if (p.type === 'visibility' || p.type === 'lookup') {
      const list = DB.choices(p).filter((x) => x !== DB.CUSTOM), cur = DB.resolve(def, vals)[p.name];
      const s = A.clientOf(g.pt);
      A.popupMenu(s[0], s[1] + 8, list.map((n) => ({ label: n, on: n === cur, run: () => A.answer(n) })), p.name);
      const v = await c.string(`** ${p.name} ** Pick from the list or type a value <${cur}>:`, { spaces: true, default: cur });
      if (v == null || v === '') return;
      const hit = list.find((n) => n.toLowerCase() === String(v).toLowerCase());
      if (!hit) { c.msg('Not one of the values.'); return; }
      vals[p.name] = hit; setVals(c, ins.id, vals, p.name); return;
    }
    const valueAt = (q) => (typeof q === 'number' ? (p.type === 'rotation' ? DB.clampValue(p, (q * Math.PI) / 180) : DB.clampValue(p, q)) : DB.valueFromPoint(def, ins, p.name, q));
    r.hot = g.pt.slice();
    const preview = (q) => { const v = valueAt(q); if (v === undefined) return []; return worldOf(doc, ins, def, DB.evaluate(def, DB.setValue(def, vals, p.name, v), doc)); };
    const label = { linear: 'distance', point: 'position', rotation: 'angle' }[p.type];
    const v = await c.point(`** ${p.name} ** Specify new ${label}${p.type === 'point' ? '' : ' or type a value'}:`, { base: g.pt, preview, numbers: p.type !== 'point', grip: true });
    if (v === null || v === undefined || typeof v === 'string') return;
    const nv = valueAt(v); if (nv === undefined) return;
    vals[p.name] = nv; setVals(c, ins.id, vals, p.name);
  }

  // ---------------------------------------------------------------- block editor marks (parameters, actions)
  function drawBedit(c, view, doc) {
    const S = doc._bedit; if (!S || !S.dyn || !S.dyn.params.length) return;
    const dyn = S.dyn;
    c.save(); c.lineWidth = 1; c.font = '11px system-ui, sans-serif';
    const W = (p) => view.w2s(p[0], p[1]);
    const label = (p, text, col = PCOL) => { const s = W(p); c.fillStyle = 'rgba(20,16,30,.8)'; const w = c.measureText(text).width + 8; c.fillRect(s[0] + 6, s[1] - 16, w, 15); c.fillStyle = col; c.fillText(text, s[0] + 10, s[1] - 5); return s; };
    const dot = (p) => { const s = W(p); c.beginPath(); c.arc(s[0], s[1], 3, 0, Math.PI * 2); c.fill(); };
    for (const p of dyn.params) {
      c.strokeStyle = PCOL; c.fillStyle = PCOL; c.setLineDash([]);
      const acts = (dyn.actions || []).filter((a) => a.param === p.name);
      let at;
      if (p.type === 'linear' || p.type === 'flip') {
        const A1 = W(p.p1), B1 = W(p.p2);
        if (p.type === 'flip') c.setLineDash([6, 4]);
        c.beginPath(); c.moveTo(A1[0], A1[1]); c.lineTo(B1[0], B1[1]); c.stroke(); c.setLineDash([]);
        dot(p.p1); dot(p.p2);
        at = label([(p.p1[0] + p.p2[0]) / 2, (p.p1[1] + p.p2[1]) / 2], p.type === 'linear' ? `${p.name} = ${(+DB.baseValue(p).toFixed(4))}` : p.name);
      } else if (p.type === 'rotation') {
        const C = W(p.c), R = p.r * view.scale;
        c.setLineDash([4, 4]); c.beginPath(); c.arc(C[0], C[1], R, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
        c.beginPath(); c.moveTo(C[0], C[1]); c.lineTo(C[0] + R * Math.cos(-(p.a0 || 0)), C[1] + R * Math.sin(-(p.a0 || 0))); c.stroke(); dot(p.c);
        at = label(p.c, p.name);
      } else {
        dot(p.p); at = label(p.p, p.type === 'visibility' ? `${p.name}: ${S.vstate || (p.states[0] || {}).name || ''}` : p.type === 'lookup' ? `${p.name} (${(p.rows || []).length} rows)` : p.name);
      }
      if (p.vset) { c.fillStyle = PCOL; c.fillText(p.vset.type === 'list' ? '|||' : '| |', at[0] - 14, at[1] - 5); }
      acts.forEach((a, i) => { // action badge: a bolt mark with the action name
        const x = at[0] + 10 + i * 86, y = at[1] + 4;
        c.fillStyle = 'rgba(40,30,8,.85)'; c.fillRect(x - 4, y, 82, 15);
        c.strokeStyle = ACOL; c.beginPath(); c.moveTo(x + 4, y + 2); c.lineTo(x, y + 8); c.lineTo(x + 5, y + 8); c.lineTo(x + 1, y + 14); c.stroke();
        c.fillStyle = ACOL; c.fillText(`${a.name} (${a.ids.length})`, x + 9, y + 11);
        if (a.frame) { const F0 = W([a.frame[0], a.frame[1]]), F1 = W([a.frame[2], a.frame[3]]); c.setLineDash([3, 3]); c.strokeRect(Math.min(F0[0], F1[0]), Math.min(F0[1], F1[1]), Math.abs(F1[0] - F0[0]), Math.abs(F1[1] - F0[1])); c.setLineDash([]); }
      });
    }
    c.restore();
  }

  // ---------------------------------------------------------------- Sheet Set Manager
  function sheetSet() {
    st.pal = A.palette('ssmPal', 'Sheet Set Manager', { w: 330, x: 70, y: 120 });
    renderSheets(); return st.pal;
  }
  function renderSheets() {
    const p = A.isOpen('ssmPal') ? st.pal : null; if (!p) return;
    const doc = A.doc, body = p._body; body.innerHTML = ''; if (Array.isArray(body.childNodes)) body.childNodes.splice(0);
    const ss = doc.sheetset || {};
    const head = h('div', { class: 'ssm-set' });
    head.innerHTML = `<label>Sheet set <input id="ssName" value="${esc(ss.name || A.baseName())}"></label><label>Project <input id="ssProj" value="${esc(ss.project || '')}"></label>`;
    body.appendChild(head);
    const q = (s) => head.querySelector(s);
    const setSS = (k, v) => A.editDoc((d) => { d.sheetset = { ...(d.sheetset || {}), [k]: v }; FL.updateFields(d, { fileName: A.fileName() }); });
    q('#ssName').onchange = (e) => setSS('name', e.target.value); q('#ssProj').onchange = (e) => setSS('project', e.target.value);
    for (const i of head.querySelectorAll('input')) i.onkeydown = (e) => e.stopPropagation();
    const list = h('div', { class: 'ssm-list' });
    const sheets = FL.sheetList(doc), cur = A.inLayout();
    for (const s of sheets) {
      const row = h('div', { class: `ssm-row${st.ssSel.has(s.name) ? ' on' : ''}${cur === s.name ? ' cur' : ''}` });
      row.innerHTML = `<span class="ssm-num">${esc(s.number)}</span><span class="ssm-title">${esc(s.title)}</span><span class="ssm-rev">${esc(s.rev)}</span>`;
      row.title = `${s.name}${s.desc ? ` — ${s.desc}` : ''}\nDouble-click to open`;
      row.onclick = (e) => { if (!(e && (e.ctrlKey || e.shiftKey))) st.ssSel.clear(); st.ssSel.has(s.name) ? st.ssSel.delete(s.name) : st.ssSel.add(s.name); renderSheets(); };
      row.ondblclick = () => A.setSpace(s.name);
      row.oncontextmenu = (e) => { e.preventDefault(); A.popupMenu(e.clientX, e.clientY, [
        { label: 'Open Sheet', run: () => A.setSpace(s.name) }, { label: 'Properties…', run: () => sheetProps(s.name) },
        { label: 'Rename & Renumber…', run: () => sheetProps(s.name) }, '-', { label: 'Publish to PDF', run: () => A.publish([s.name]) }]); };
      list.appendChild(row);
    }
    if (!sheets.length) { const n = h('div', { class: 'opt-note' }); n.textContent = 'No layouts in this drawing.'; list.appendChild(n); }
    body.appendChild(list);
    const bar = h('div', { class: 'row ssm-bar' });
    const btn = (t, f, tip) => { const b = h('button', { class: 'btn' }); b.textContent = t; b.title = tip || t; b.onclick = f; bar.appendChild(b); };
    btn('Open', () => { const n = [...st.ssSel][0]; if (n) A.setSpace(n); }, 'Open the selected sheet');
    btn('Properties', () => { const n = [...st.ssSel][0]; if (n) sheetProps(n); });
    btn('Renumber', renumberDialog, 'Number the sheets in tab order');
    btn('Publish', () => A.publish(st.ssSel.size ? sheets.filter((s) => st.ssSel.has(s.name)).map((s) => s.name) : sheets.map((s) => s.name)), 'Publish the selected sheets (or all) to one PDF');
    body.appendChild(bar);
    const note = h('div', { class: 'opt-note' }); note.textContent = 'Title blocks show these values through fields (sheet number, title, project, date, scale).'; body.appendChild(note);
  }
  function sheetProps(name) {
    const doc = A.doc, lay = (doc.layouts || []).find((l) => l.name === name); if (!lay) return;
    const s = FL.sheetOf(doc, lay);
    const c = A.openDialog(`<div class="card-head"><span>Sheet Properties</span><button class="mini" data-x>×</button></div>
      <label>Layout name <input id="spName" value="${esc(s.name)}" style="width:200px"></label>
      <label>Number <input id="spNum" value="${esc(s.number)}" style="width:80px"></label>
      <label>Title <input id="spTitle" value="${esc(s.title)}" style="width:220px"></label>
      <label>Description <input id="spDesc" value="${esc(s.desc)}" style="width:220px"></label>
      <label>Revision <input id="spRev" value="${esc(s.rev)}" style="width:80px"></label>
      <div class="row"><span class="spacer"></span><button class="btn" data-x>Cancel</button><button class="btn primary" id="spOk">OK</button></div>`);
    const q = (x) => c.querySelector(x);
    c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = A.closeDialog));
    q('#spOk').onclick = () => {
      const nn = q('#spName').value.trim();
      A.editDoc((d) => {
        const L = (d.layouts || []).find((l) => l.name === name);
        if (nn && nn !== name && !(d.layouts || []).some((l) => l.name.toLowerCase() === nn.toLowerCase())) { L.name = nn; if (d.activeSpace === name) d.activeSpace = nn; }
        FL.setSheet(d, L.name, { number: q('#spNum').value, title: q('#spTitle').value, desc: q('#spDesc').value, rev: q('#spRev').value });
        FL.updateFields(d, { fileName: A.fileName() });
      });
      A.closeDialog(); A.refreshTabs(); renderSheets();
    };
  }
  function renumberDialog() {
    const c = A.openDialog(`<div class="card-head"><span>Renumber Sheets</span><button class="mini" data-x>×</button></div>
      <label>Prefix <input id="rnPre" value="" style="width:80px"></label>
      <label>Start at <input id="rnStart" type="number" value="1" style="width:80px"></label>
      <label>Step <input id="rnStep" type="number" value="1" style="width:80px"></label>
      <label>Digits <input id="rnPad" type="number" value="0" min="0" max="6" style="width:80px"></label>
      <label>Only the selected sheets <input type="checkbox" id="rnSel" ${st.ssSel.size ? 'checked' : ''}></label>
      <div class="row"><span class="spacer"></span><button class="btn" data-x>Cancel</button><button class="btn primary" id="rnOk">Renumber</button></div>`);
    const q = (x) => c.querySelector(x);
    c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = A.closeDialog));
    q('#rnOk').onclick = () => {
      let n = 0;
      A.editDoc((d) => { n = FL.renumber(d, { prefix: q('#rnPre').value, start: +q('#rnStart').value || 0, step: +q('#rnStep').value || 1, pad: +q('#rnPad').value || 0, names: q('#rnSel').checked && st.ssSel.size ? [...st.ssSel] : null }); FL.updateFields(d, { fileName: A.fileName() }); });
      A.closeDialog(); renderSheets(); A.echo(`${n} sheet(s) renumbered.`);
    };
  }

  // ---------------------------------------------------------------- Data Extraction
  function dataExtraction() { return new Promise((resolve) => dxDialog(resolve)); }
  function dxDialog(resolve) {
    const doc = A.doc;
    const selIds = [...A.sel];
    const src = () => (c.querySelector('#dxSrc').value === 'sel' && selIds.length ? selIds.map((id) => A.get(id)).filter(Boolean) : doc.ents);
    const names = [...FL.countBlocks(doc, doc.ents).keys()];
    const c = A.openDialog(`<div class="card-head"><span>Data Extraction</span><button class="mini" data-x>×</button></div>
      <label>Objects <select id="dxSrc"><option value="all">Current space (${doc.ents.length} objects)</option>${selIds.length ? `<option value="sel" selected>Selected objects (${selIds.length})</option>` : ''}</select></label>
      <div class="dx-blocks">${names.map((n) => `<label class="dx-b"><input type="checkbox" data-b="${esc(n)}" checked> ${esc(n)}</label>`).join('') || '<div class="opt-note">No block references.</div>'}</div>
      <label>Attributes <input type="checkbox" id="dxAtt" checked></label>
      <label>Dynamic block properties <input type="checkbox" id="dxDyn" checked></label>
      <label>Layer column <input type="checkbox" id="dxLay"></label>
      <div class="dx-prev" id="dxPrev"></div>
      <div class="row"><button class="btn" id="dxCsv">Save CSV…</button><span class="spacer"></span><button class="btn" data-x>Cancel</button><button class="btn primary" id="dxTable">Insert Table</button></div>`);
    const q = (x) => c.querySelector(x);
    let done = false; const fin = (v) => { if (done) return; done = true; resolve(v); };
    A.onDialogClose(() => fin(null));
    c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = A.closeDialog));
    const data = () => FL.extract(doc, src(), { blocks: [...c.querySelectorAll('[data-b]')].filter((i) => i.checked).map((i) => i.dataset.b || i['data-b']), attribs: q('#dxAtt').checked, dyn: q('#dxDyn').checked, layer: q('#dxLay').checked });
    const prev = () => { const d = data(); q('#dxPrev').innerHTML = `<table><tr>${d.cols.map((x) => `<th>${esc(x)}</th>`).join('')}</tr>${d.rows.slice(0, 40).map((r) => `<tr>${r.map((x) => `<td>${esc(String(x))}</td>`).join('')}</tr>`).join('')}</table>`; };
    for (const i of c.querySelectorAll('input,select')) i.onchange = prev;
    prev();
    q('#dxCsv').onclick = () => { const d = data(); if (!d.rows.length) { A.echo('Nothing to extract.'); return; } A.saveText(`${A.baseName()}-extraction.csv`, FL.toCSV(d)); };
    q('#dxTable').onclick = () => { const d = data(); if (!d.rows.length) { A.echo('Nothing to extract.'); return; } fin({ table: d }); A.closeDialog(); };
  }

  // ---------------------------------------------------------------- lookup table and field dialogs
  function lookupDialog(lk, inputs) {
    return new Promise((resolve) => {
      const cols = lk.cols.length ? lk.cols : inputs.slice(0, 1);
      const text = [['Lookup', ...cols].join(', '), ...lk.rows.map((r) => [r.label, ...r.vals].join(', '))].join('\n');
      const c = A.openDialog(`<div class="card-head"><span>Lookup Table — ${esc(lk.name)}</span><button class="mini" data-x>×</button></div>
        <div class="opt-note">First line: Lookup followed by the input properties (${esc(inputs.join(', ') || 'none yet')}). Then one row per line: label, values.</div>
        <textarea id="lkText" rows="9" style="width:420px;font-family:monospace">${esc(text)}</textarea>
        <div class="row"><span class="spacer"></span><button class="btn" data-x>Cancel</button><button class="btn primary" id="lkOk">OK</button></div>`);
      let done = false; const fin = (v) => { if (done) return; done = true; resolve(v); };
      A.onDialogClose(() => fin(null));
      c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = A.closeDialog));
      const ta = c.querySelector('#lkText'); ta.onkeydown = (e) => e.stopPropagation();
      c.querySelector('#lkOk').onclick = () => {
        const lines = ta.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const head = (lines.shift() || '').split(',').map((s) => s.trim()).slice(1);
        const cl = head.map((n) => inputs.find((x) => x.toLowerCase() === n.toLowerCase())).filter(Boolean);
        const rows = lines.map((l) => { const v = l.split(',').map((s) => s.trim()); return { label: v[0], vals: cl.map((_, i) => v[i + 1] ?? '') }; }).filter((r) => r.label);
        fin({ cols: cl, rows }); A.closeDialog();
      };
    });
  }
  function fieldDialog() {
    return new Promise((resolve) => {
      const c = A.openDialog(`<div class="card-head"><span>Field</span><button class="mini" data-x>×</button></div>
        <label>Field name <select id="fdName">${FL.FIELD_NAMES.map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select></label>
        <label id="fdFmtL">Format <select id="fdFmt">${FL.DATE_FORMATS.map((f) => `<option>${esc(f)}</option>`).join('')}</select></label>
        <label id="fdPropL" hidden>Property <select id="fdProp">${FL.OBJECT_PROPS.map((f) => `<option>${f}</option>`).join('')}</select> decimals <input id="fdDec" type="number" value="2" min="0" max="8" style="width:50px"></label>
        <div class="opt-note">Object fields ask you to pick the object after OK.</div>
        <label>Preview <input id="fdPrev" readonly style="width:220px"></label>
        <label>Field expression <input id="fdCode" readonly style="width:260px;font-family:monospace"></label>
        <div class="row"><span class="spacer"></span><button class="btn" data-x>Cancel</button><button class="btn primary" id="fdOk">OK</button></div>`);
      let done = false; const fin = (v) => { if (done) return; done = true; resolve(v); };
      A.onDialogClose(() => fin(null));
      const q = (x) => c.querySelector(x);
      c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = A.closeDialog));
      const code = () => { const n = q('#fdName').value; return n === 'Object' ? FL.fieldCode('Object', { id: '?', prop: q('#fdProp').value, fmt: q('#fdDec').value === '2' ? '' : q('#fdDec').value }) : FL.fieldCode(n, { fmt: n === 'Date' && q('#fdFmt').value !== 'yyyy-MM-dd' ? q('#fdFmt').value : '' }); };
      const upd = () => { const n = q('#fdName').value; q('#fdFmtL').hidden = n !== 'Date'; q('#fdPropL').hidden = n !== 'Object'; q('#fdCode').value = code(); q('#fdPrev').value = n === 'Object' ? '(picked object)' : FL.evalText(code(), fieldCtx()); };
      for (const i of c.querySelectorAll('select,input')) i.onchange = upd; upd();
      q('#fdOk').onclick = () => {
        const cd = code(); fin(cd); A.closeDialog();
      };
    });
  }
  function fieldCtx() {
    const doc = A.doc, lay = A.inLayout() ? (doc.layouts || []).find((l) => l.name === A.inLayout()) : null;
    return { doc, fileName: A.fileName(), layout: lay, find: (id) => A.get(id) || A.findAny(id) };
  }
  /** After a command: re-evaluate every field (object properties live-update). Returns whether anything changed. */
  function refreshFields() {
    const d = A.doc; if (!d) return false;
    return FL.updateFields(d, { fileName: A.fileName(), find: (id) => A.findAny(id) }) > 0;
  }
  /** New or edited text with %<...>% placeholders becomes a field; edited field text without them stops being one. */
  function fieldFix(e, old) {
    if (!e || (e.type !== 'text' && e.type !== 'mtext')) return e;
    if (FL.hasFields(e.text)) return FL.withField(e, e.text, fieldCtx());
    if (e.fld && old && old.fld === e.fld && old.text !== e.text) { const n = { ...e }; delete n.fld; return n; }
    return e;
  }

  Object.assign(HOOKS, {
    pickBinary: async (accept) => { const f = await A.pickFile(accept); return f ? { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) } : null; },
    saveText: (n, t) => A.saveText(n, t), sheetSet, sheetSetHide: () => A.closePalette('ssmPal'), dataExtraction, lookupDialog, fieldDialog, fieldCtx,
    selectIds: (ids) => A.selectIds(ids), publish: (names) => A.publish(names),
  });
  return { drawDynGrip, dynGrip, drawBedit, renderSheets, refreshFields, fieldFix, fieldCtx, refreshVis, sheetSet, dataExtraction, PR };
}
