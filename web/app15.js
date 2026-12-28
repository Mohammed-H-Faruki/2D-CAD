// 2DCAD — round 15 screens and app-level commands: QuickCalc, RENAME, FILTER, PASTESPEC, multileader styles,
// feature control frames, associative arrays (ARRAYRECT / ARRAYPOLAR / ARRAYPATH / ARRAYEDIT / ARRAYCLASSIC),
// ADDSELECTED, OOPS, MREDO, UNDO options, page setups, drawing properties, AUDIT / RECOVER, the layer tools,
// CHSPACE, VPMAX / VPMIN / VPCLIP, templates for NEW / QNEW, BATTMAN, ETRANSMIT, input search options, ZOOM.
// app.js calls install(A) once; every dialog returns at once (its OK button starts the work as a command of its own).
import * as G from './geom.js';
import * as X18 from './r18lib.js';
import * as P from './cmdparse.js';
import * as X from './r15lib.js';
import * as CV from './curves.js';
import * as LY from './layout.js';
import { R15, xbind, mlStyleOf } from './r15.js';
import { CMDS } from './commands.js';

const { fmt } = P;
const TAU = Math.PI * 2;
const isPt = (v) => Array.isArray(v) && typeof v[0] === 'number';
const hyp = Math.hypot;

export function install(A) {
  const { esc } = A;
  const q = (root, s) => root.querySelector(s);
  const head = (t) => `<div class="card-head"><span>${esc(t)}</span><button class="mini" data-x>×</button></div>`;
  const wire = (c) => { c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = A.closeDialog)); return c; };
  const C = A.APPCMDS;
  const pickSel = async (c, p = 'Select objects:') => { const ids = await c.select(p); if (!ids || !ids.length) { c.msg('Nothing selected.'); return null; } return ids; };
  const runPreset = (name, preset) => A.startRun(name, (c) => (A.APPCMDS[name] || CMDS[name])(Object.assign(Object.create(c), { preset })));

  // ---------------------------------------------------------------- COLOR, -COLOR, RENAME
  C.COLOR = (c) => { if (A.getVar('FILEDIA') === 0) return R15['-COLOR'](c); return R15.COLOR(c); };
  C.RENAME = () => renameDialog();
  function renameDialog(kind = 'layers') {
    const d = A.doc;
    const c = wire(A.openDialog(`${head('Rename')}
      <div style="display:grid;grid-template-columns:160px 220px;gap:8px">
        <div><div class="opt-note">Named objects</div><select id="rnK" size="10" style="width:100%">${X.RENAME_TYPES.map(([k, v]) => `<option value="${v}"${v === kind ? ' selected' : ''}>${esc(k.replace(/^(.)(.*)$/, (m, a, b) => a + b.toLowerCase()).replace('Ltype', 'Linetype').replace('Style', 'Text style').replace('Mlinestyle', 'Multiline style'))}s</option>`).join('')}</select></div>
        <div><div class="opt-note">Items</div><select id="rnN" size="10" style="width:100%"></select></div>
      </div>
      <label>Old name <input id="rnOld" readonly style="width:250px"></label>
      <div class="row"><button class="btn" id="rnTo">Rename To:</button><input id="rnNew" style="width:250px"></div>
      <div class="row"><span class="spacer"></span><button class="btn primary" id="rnOk">OK</button><button class="btn" data-x>Cancel</button></div>`));
    const list = () => { const k = q(c, '#rnK').value; q(c, '#rnN').innerHTML = X.namesOf(A.doc, k).map((n) => `<option>${esc(n)}</option>`).join(''); q(c, '#rnOld').value = ''; };
    q(c, '#rnK').onchange = list; list();
    q(c, '#rnN').onchange = () => { q(c, '#rnOld').value = q(c, '#rnN').value; q(c, '#rnNew').value = q(c, '#rnN').value; };
    const go = () => {
      const from = q(c, '#rnOld').value, to = q(c, '#rnNew').value, k = q(c, '#rnK').value; if (!from) return;
      let err = ''; A.editDoc((dd) => { err = X.renameNamed(dd, k, from, to); });
      if (err) { A.echo(err, 'err'); return; }
      A.echo(`Renamed "${from}" to "${to.trim()}".`); A.refreshLayers(); list();
    };
    q(c, '#rnTo').onclick = go; q(c, '#rnOk').onclick = () => { if (q(c, '#rnOld').value && q(c, '#rnNew').value !== q(c, '#rnOld').value) go(); A.closeDialog(); };
    void d;
  }

  // ---------------------------------------------------------------- QuickCalc (QC, Ctrl+8) and 'CAL
  const calcHist = [];
  C.QUICKCALC = () => quickCalc();
  function quickCalc() {
    const c = wire(A.openDialog(`${head('QuickCalc')}
      <div style="width:360px"><div id="qcHist" style="min-height:90px;max-height:160px;overflow:auto;font-family:monospace;font-size:12px;border:1px solid #444;padding:4px;margin-bottom:6px"></div>
      <input id="qcIn" style="width:100%;font-family:monospace" placeholder="e.g. (12.5+4)*2, sqrt(2), [10,20]+[5,5], sin(30)">
      <div style="display:grid;grid-template-columns:repeat(5,54px);gap:3px;margin-top:6px">${['7', '8', '9', '/', 'sqrt(', '4', '5', '6', '*', '^', '1', '2', '3', '-', '(', '0', '.', 'pi', '+', ')'].map((k) => `<button class="btn" data-k="${esc(k)}">${esc(k)}</button>`).join('')}</div>
      <div class="row" style="flex-wrap:wrap"><button class="btn" id="qcPt" title="Pick a point in the drawing">Get Coordinates</button><button class="btn" id="qcDist" title="Pick two points">Distance</button><button class="btn" id="qcClr">C</button><span class="spacer"></span><button class="btn" id="qcPaste" title="Send the result to the command line">Paste value</button><button class="btn primary" id="qcEq">=</button></div></div>`));
    const inp = q(c, '#qcIn'), hist = q(c, '#qcHist');
    const show = () => { hist.innerHTML = calcHist.slice(-30).map(([e, v]) => `<div>${esc(e)} = <b>${esc(v)}</b></div>`).join(''); hist.scrollTop = 1e9; };
    show();
    const evalNow = () => { const e = inp.value.trim(); if (!e) return; try { const v = X.calc(e, { last: A.getVar('LASTPOINT') }); const s = X.showCalc(v); calcHist.push([e, s]); inp.value = s; A.calcResult = v; show(); } catch (er) { A.echo(er.message, 'err'); } };
    q(c, '#qcEq').onclick = evalNow;
    inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); evalNow(); } };
    c.querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => { inp.value += b.dataset.k; inp.focus && inp.focus(); }));
    q(c, '#qcClr').onclick = () => { inp.value = ''; };
    q(c, '#qcPaste').onclick = () => { const v = inp.value.trim(); A.closeDialog(); if (v) A.setCmdText(v.replace(/^\[|\]$/g, '')); };
    q(c, '#qcPt').onclick = () => { A.closeDialog(); A.startRun('QUICKCALC', async (cc) => { const p = await cc.point('Specify a point:'); if (isPt(p)) { calcHist.push(['point', X.showCalc(p)]); } quickCalc(); }); };
    q(c, '#qcDist').onclick = () => { A.closeDialog(); A.startRun('QUICKCALC', async (cc) => { const a = await cc.point('Specify first point:'); if (!isPt(a)) { quickCalc(); return; } const b = await cc.point('Specify second point:', { base: a }); if (isPt(b)) calcHist.push(['distance', X.showCalc(hyp(b[0] - a[0], b[1] - a[1]))]); quickCalc(); }); };
  }
  C.CAL = (c) => R15.CAL(c);

  // ---------------------------------------------------------------- FILTER (FI)
  const FTYPES = ['line', 'circle', 'arc', 'polyline', 'ellipse', 'text', 'mtext', 'dim', 'insert', 'hatch', 'mleader', 'point', 'xline', 'ray', 'table', 'mline', 'region', 'image', 'attdef'];
  const loadFilters = () => { try { return JSON.parse(globalThis.localStorage.getItem('2dcad.filters') || '{}') || {}; } catch { return {}; } };
  const saveFilters = (f) => { try { globalThis.localStorage.setItem('2dcad.filters', JSON.stringify(f)); } catch { /* */ } };
  /** Does object e pass the filter rules [{ key, op, value }] (all must hold)? */
  const passes = (e, rules) => rules.every((r) => {
    const v = r.key === 'type' ? e.type : r.key === 'layer' ? e.layer : r.key === 'color' ? (e.color ?? 256) : r.key === 'ltype' ? (e.ltype || 'ByLayer') : r.key === 'radius' ? e.r : r.key === 'height' ? e.h : r.key === 'block' ? e.block : r.key === 'text' ? e.text : undefined;
    if (v === undefined) return r.op === '!=';
    const num = typeof v === 'number', rv = num ? parseFloat(r.value) : String(r.value);
    if (!num) { const re = new RegExp(`^${String(rv).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i'); return r.op === '!=' ? !re.test(String(v)) : re.test(String(v)); }
    switch (r.op) { case '=': return Math.abs(v - rv) < 1e-9; case '!=': return Math.abs(v - rv) >= 1e-9; case '<': return v < rv; case '<=': return v <= rv; case '>': return v > rv; case '>=': return v >= rv; }
    return false;
  });
  A.filterPasses = passes;
  C.FILTER = () => filterDialog();
  function filterDialog() {
    const saved = loadFilters(); let rules = [];
    const c = wire(A.openDialog(`${head('Object Selection Filters')}
      <div id="fiList" style="min-height:80px;max-height:150px;overflow:auto;border:1px solid #444;padding:4px;font-family:monospace;font-size:12px"></div>
      <div class="row"><select id="fiKey"><option value="type">Object type</option><option value="layer">Layer</option><option value="color">Color</option><option value="ltype">Linetype</option><option value="radius">Radius</option><option value="height">Text height</option><option value="block">Block name</option><option value="text">Text value</option></select>
        <select id="fiOp"><option>=</option><option>!=</option><option>&lt;</option><option>&lt;=</option><option>&gt;</option><option>&gt;=</option></select>
        <input id="fiVal" list="fiVals" style="width:140px"><datalist id="fiVals">${FTYPES.map((t) => `<option>${t}</option>`).join('')}</datalist>
        <button class="btn" id="fiAdd">Add to List</button><button class="btn" id="fiDel">Delete</button><button class="btn" id="fiClr">Clear List</button></div>
      <div class="row">Named filters: <select id="fiNamed"><option value=""></option>${Object.keys(saved).map((n) => `<option>${esc(n)}</option>`).join('')}</select>
        <input id="fiName" placeholder="name" style="width:110px"><button class="btn" id="fiSave">Save As</button><button class="btn" id="fiDrop">Delete Current Filter List</button></div>
      <div class="row"><span class="spacer"></span><button class="btn primary" id="fiApply">Apply</button><button class="btn" data-x>Cancel</button></div>`));
    const show = () => { q(c, '#fiList').innerHTML = rules.length ? rules.map((r, i) => `<div data-i="${i}">${esc(r.key)} ${esc(r.op)} ${esc(r.value)}</div>`).join('') : '<div class="opt-note">No rules: everything passes.</div>'; };
    show();
    q(c, '#fiAdd').onclick = () => { const v = q(c, '#fiVal').value.trim(); if (!v) return; rules.push({ key: q(c, '#fiKey').value, op: q(c, '#fiOp').value, value: v }); show(); };
    q(c, '#fiDel').onclick = () => { rules.pop(); show(); };
    q(c, '#fiClr').onclick = () => { rules = []; show(); };
    q(c, '#fiNamed').onchange = () => { const n = q(c, '#fiNamed').value; rules = n ? (saved[n] || []).map((r) => ({ ...r })) : []; q(c, '#fiName').value = n; show(); };
    q(c, '#fiSave').onclick = () => { const n = q(c, '#fiName').value.trim(); if (!n) return; saved[n] = rules.map((r) => ({ ...r })); saveFilters(saved); A.echo(`Filter "${n}" saved.`); };
    q(c, '#fiDrop').onclick = () => { const n = q(c, '#fiNamed').value; if (n) { delete saved[n]; saveFilters(saved); } rules = []; show(); };
    q(c, '#fiApply').onclick = () => {
      const keep = rules.slice(); A.closeDialog();
      const ids = A.doc.ents.filter((e) => A.isSelectable(e) && passes(e, keep)).map((e) => e.id);
      if (A.pendingSelect()) { A.applyIds(ids); return; }
      A.selectIds(ids); A.echo(`${ids.length} object(s) pass the filter.`);
    };
  }

  // ---------------------------------------------------------------- PASTESPEC (PA)
  C.PASTESPEC = async (c) => {
    const cb = A.getClip(); let sysText = '';
    try { if (globalThis.navigator && navigator.clipboard && navigator.clipboard.readText) sysText = await Promise.race([navigator.clipboard.readText(), new Promise((r) => setTimeout(() => r(''), 300))]); } catch { sysText = ''; }
    const kws = [...(cb && cb.ents.length ? ['Objects', 'Block'] : []), ...(sysText ? ['Text'] : [])];
    if (!kws.length) { c.msg('The clipboard is empty.'); return; }
    const k = await c.keyword(`Paste as [${kws.join('/')}] <${kws[0]}>:`, kws, kws[0]); if (!k) return;
    if (k === 'Objects') return C.PASTECLIP(c);
    if (k === 'Block') return CMDS.PASTEBLOCK(c);
    const p = await c.point('Specify insertion point:'); if (!isPt(p)) return;
    c.add({ type: 'mtext', x: p[0], y: p[1], h: c.st.textH || 2.5, rot: 0, w: 0, attach: 1, text: sysText.replace(/\r?\n/g, '\\P') });
  };

  // ---------------------------------------------------------------- MLEADERSTYLE (MLS)
  C.MLEADERSTYLE = () => mlStyleDialog();
  function mlStyleDialog() {
    const d = A.doc, styles = { Standard: {}, ...(d.mleaderStyles || {}) }; let cur = d.cmleaderstyle || 'Standard';
    const c = wire(A.openDialog(`${head('Multileader Style Manager')}
      <div style="display:grid;grid-template-columns:170px 1fr;gap:10px">
        <div><div class="opt-note">Styles</div><select id="msL" size="8" style="width:100%"></select>
          <div class="row"><button class="btn" id="msCur">Set Current</button><button class="btn" id="msNew">New…</button><button class="btn" id="msDel">Delete</button></div></div>
        <div id="msF" style="display:grid;grid-template-columns:auto 90px;gap:4px 8px;align-content:start">
          <label>Text height</label><input id="msH" type="number" step="any" min="0">
          <label>Arrowhead</label><select id="msA"><option value="closed">Closed filled</option><option value="open">Open</option><option value="dot">Dot</option><option value="tick">Tick</option><option value="none">None</option></select>
          <label>Arrow size</label><input id="msAs" type="number" step="any" min="0">
          <label>Landing length</label><input id="msLd" type="number" step="any" min="0">
          <label>Landing gap</label><input id="msG" type="number" step="any" min="0">
        </div></div>
      <div class="row"><span class="spacer"></span><button class="btn primary" id="msOk">Close</button></div>`));
    const L = q(c, '#msL');
    const fill = () => { L.innerHTML = Object.keys(styles).map((n) => `<option${n === cur ? ' selected' : ''}>${esc(n)}${n === (d.cmleaderstyle || 'Standard') ? ' (current)' : ''}</option>`).join(''); const s = { ...mlStyleOf({}, ''), ...styles[cur] }; q(c, '#msH').value = s.h; q(c, '#msA').value = s.arrowType; q(c, '#msAs').value = s.arrow; q(c, '#msLd').value = s.landing; q(c, '#msG').value = s.gap; };
    fill();
    L.onchange = () => { cur = Object.keys(styles)[L.selectedIndex]; fill(); };
    const save = () => { const v = (id) => parseFloat(q(c, id).value); styles[cur] = { h: v('#msH') || 2.5, arrowType: q(c, '#msA').value, arrow: v('#msAs') >= 0 ? v('#msAs') : 2.5, landing: v('#msLd') >= 0 ? v('#msLd') : 5, gap: v('#msG') >= 0 ? v('#msG') : 1.25 }; };
    for (const id of ['#msH', '#msA', '#msAs', '#msLd', '#msG']) q(c, id).onchange = save;
    const commit = (fn) => A.editDoc((dd) => { dd.mleaderStyles = JSON.parse(JSON.stringify(styles)); if (fn) fn(dd); });
    q(c, '#msCur').onclick = () => { save(); commit((dd) => { dd.cmleaderstyle = cur; }); fill(); };
    q(c, '#msNew').onclick = () => { save(); let n = 'Copy of ' + cur, i = 2; while (styles[n]) n = `Copy of ${cur} (${i++})`; styles[n] = { ...styles[cur] }; cur = n; fill(); };
    q(c, '#msDel').onclick = () => { if (cur === 'Standard' || cur === d.cmleaderstyle) { A.echo('The current style and Standard stay.', 'err'); return; } delete styles[cur]; cur = 'Standard'; fill(); };
    q(c, '#msOk').onclick = () => { save(); commit(); A.closeDialog(); };
  }
  { // new multileaders take the current multileader style
    const ml0 = CMDS.MLEADER;
    CMDS.MLEADER = (c) => { const st = mlStyleOf(c.doc, c.doc.cmleaderstyle); const c2 = Object.create(c); c2.add = (e) => c.add(e && e.type === 'mleader' && (c.doc.cmleaderstyle || c.doc.mleaderStyles) ? { ...e, h: st.h, arrowType: st.arrowType, arrow: st.arrow, landing: st.landing, gap: st.gap, ...(c.doc.cmleaderstyle ? { mlstyle: c.doc.cmleaderstyle } : {}) } : e); return ml0(c2); };
  }

  // ---------------------------------------------------------------- TOLERANCE dialog
  C.TOLERANCE = (c) => {
    if (c.preset && c.preset.rows) return R15.TOLERANCE(c);
    if (A.getVar('CMDDIA') === 0 || A.getVar('FILEDIA') === 0) return R15.TOLERANCE(Object.assign(Object.create(c), { preset: {} }));
    const syms = Object.entries(X.GDT);
    const row = (i) => `<div class="row" data-r="${i}"><select data-f="sym"><option value=""></option>${syms.map(([k, v]) => `<option value="${k}" title="${esc(v)}">${esc(v)}</option>`).join('')}</select>
      <label class="chk"><input type="checkbox" data-f="dia1"> Ø</label><input data-f="tol1" style="width:60px" placeholder="tol 1"><label class="chk"><input type="checkbox" data-f="dia2"> Ø</label><input data-f="tol2" style="width:60px" placeholder="tol 2">
      <input data-f="d1" style="width:40px" placeholder="A"><input data-f="d2" style="width:40px" placeholder="B"><input data-f="d3" style="width:40px" placeholder="C"></div>`;
    const cd = wire(A.openDialog(`${head('Geometric Tolerance')}<div class="opt-note">Symbol, tolerances (Ø adds a diameter mark) and datums</div>${row(0)}${row(1)}
      <div class="row"><span class="spacer"></span><button class="btn primary" id="tlOk">OK</button><button class="btn" data-x>Cancel</button></div>`));
    q(cd, '#tlOk').onclick = () => {
      const rows = [...cd.querySelectorAll('[data-r]')].map((r) => { const o = {}; r.querySelectorAll('[data-f]').forEach((f) => { o[f.dataset.f] = f.type === 'checkbox' ? !!f.checked : String(f.value || '').trim(); }); return o; }).filter((o) => o.sym || o.tol1 || o.d1);
      A.closeDialog(); if (rows.length) runPreset('TOLERANCE', { rows });
    };
  };

  // ---------------------------------------------------------------- XBIND dialog
  C.XBIND = () => {
    const d = A.doc, deps = [...d.layers.filter((l) => l.name.includes('|')).map((l) => ['LAyer', l.name]), ...Object.keys(d.blocks || {}).filter((n) => n.includes('|')).map((n) => ['Block', n])];
    if (!deps.length) { A.echo('No external reference parts to bind.'); return; }
    const c = wire(A.openDialog(`${head('Bind Xrefs')}<div style="max-height:260px;overflow:auto">${deps.map(([k, n], i) => `<label class="chk" style="display:block"><input type="checkbox" data-i="${i}"> ${k === 'LAyer' ? 'Layer' : 'Block'}: ${esc(n)}</label>`).join('')}</div>
      <div class="row"><span class="spacer"></span><button class="btn primary" id="xbOk">OK</button><button class="btn" data-x>Cancel</button></div>`));
    q(c, '#xbOk').onclick = () => {
      const pick = [...c.querySelectorAll('[data-i]')].filter((b) => b.checked).map((b) => deps[+b.dataset.i]); A.closeDialog(); if (!pick.length) return;
      let n = 0; A.editDoc((dd) => { for (const [k, name] of pick) n += xbind(dd, k, new RegExp(`^${name.replace(/[.+^${}()|[\]\\]/g, '\\$&')}$`)); });
      A.echo(`${n} item(s) bound.`); A.refreshLayers();
    };
  };

  // ---------------------------------------------------------------- REDRAWALL, recorder prompts
  C.REDRAWALL = () => { A.scheduleDraw(true); };
  C.ACTUSERMESSAGE = async (c) => { const t = await c.string('Enter the message to show when the action is played back:', { spaces: true }); if (!t) return; if (A.recorder.on) { A.recorder.push(`;MESSAGE ${t}`); c.msg('Message added to the action.'); } else c.msg(t); };
  C.ACTUSERINPUT = async (c) => { if (!A.recorder.on) { c.msg('ACTUSERINPUT works while an action is being recorded (ACTRECORD).'); return; } A.recorder.push(';PAUSE'); c.msg('The action will wait for input here when played back.'); };

  // ---------------------------------------------------------------- associative arrays
  let arrSeq = 0;
  const arrName = (d) => { for (;;) { const n = `*AR${++arrSeq}`; if (!(d.blocks || {})[n]) return n; } };
  const bbAll = (ents, d) => { let b = null; for (const e of ents) { try { const q2 = G.bbox(e, d); b = b ? [Math.min(b[0], q2[0]), Math.min(b[1], q2[1]), Math.max(b[2], q2[2]), Math.max(b[3], q2[3])] : q2.slice(); } catch { /* */ } } return b || [0, 0, 0, 0]; };
  /** World copies of the source objects for array parameters P. */
  function arrayItems(src, P, d) {
    const out = [], put = (M) => { for (const e of src) { try { out.push({ ...G.transform(e, M), id: G.newId() }); } catch { /* */ } } };
    if (P.kind === 'rect') {
      const ca = Math.cos(P.ang || 0), sa = Math.sin(P.ang || 0);
      for (let r = 0; r < P.rows; r++) for (let k = 0; k < P.cols; k++) { const x = k * P.dx, y = r * P.dy; put(G.matTranslate(x * ca - y * sa, x * sa + y * ca)); }
    } else if (P.kind === 'polar') {
      const full = Math.abs(Math.abs(P.fill) - TAU) < 1e-9, step = P.between != null ? P.between : full ? P.fill / P.n : P.fill / Math.max(1, P.n - 1);
      const rc = P.ref || [P.cx, P.cy];
      for (let ro = 0; ro < (P.rows || 1); ro++) for (let i = 0; i < P.n; i++) {
        const a = step * i; let M = G.matRotate(a, P.cx, P.cy);
        if (!P.rot) { const q2 = [M[0] * rc[0] + M[2] * rc[1] + M[4], M[1] * rc[0] + M[3] * rc[1] + M[5]]; M = G.matTranslate(q2[0] - rc[0], q2[1] - rc[1]); }
        if (ro) { const dir = [rc[0] - P.cx, rc[1] - P.cy], L = hyp(dir[0], dir[1]) || 1, off = (P.rowDist || 0) * ro; M = G.matMul(M, G.matTranslate((dir[0] / L) * off, (dir[1] / L) * off)); }
        put(M);
      }
    } else if (P.kind === 'path') {
      const path = d.ents.find((e) => e.id === P.path) || P.pathEnt; if (!path) return src.map((e) => ({ ...e, id: G.newId() }));
      const pth = CV.pathOf(path); if (!pth) return [];
      const n = P.method === 'Divide' ? P.n : Math.min(P.n, Math.floor(pth.length / (P.spacing || 1) + 1e-9) + 1);
      const step = P.method === 'Divide' ? (pth.closed ? pth.length / n : pth.length / Math.max(1, n - 1)) : P.spacing;
      const st0 = CV.atLength(pth, 0), ref = P.ref || st0.pt;
      for (let i = 0; i < n; i++) {
        const s = Math.min(pth.length, i * step), at = CV.atLength(pth, s); if (!at) continue;
        let M = G.matTranslate(at.pt[0] - ref[0], at.pt[1] - ref[1]);
        if (P.align !== false) M = G.matMul(G.matRotate(at.ang - (P.tan0 ?? st0.ang), at.pt[0], at.pt[1]), M);
        put(M);
      }
    }
    return out;
  }
  A.arrayItems = arrayItems;
  function writeArray(c, ins, P, src) {
    const items = arrayItems(src, P, c.doc);
    const def = { base: [0, 0], ents: items, array: { ...P, src: src.map((e) => ({ ...e })) } };
    c.setBlock(ins.block, def);
    if (!c.get(ins.id)) { const n = c.add(ins); ins.id = n.id; return n; }
    c.update({ ...c.get(ins.id) }); return ins;
  }
  const askN = async (c, p, d, lo = 1) => { for (;;) { const v = await c.string(`${p} <${d}>:`, { default: String(d) }); if (v === null || v === undefined) return null; let t = String(v).trim() || String(d); // Expression: a typed formula, e.g. 2*6 or the value of a user parameter
      if (/^e(x(p(r(e(s(s(i(o(n)?)?)?)?)?)?)?)?)?$/i.test(t)) { const ex = await c.string('Enter expression:', { spaces: true }); if (ex == null) return null; t = String(ex).trim(); }
      let n = Math.round(Number(t)); if (!Number.isFinite(n)) { try { const vars = {}; for (const u of c.doc.userParams || []) { try { vars[u.name] = X18.evalExpr(u.expr, vars); } catch { /* */ } } for (const k of c.doc.constraints || []) if (k.name && typeof k.value === 'number') vars[k.name] = k.value; n = Math.round(X18.evalExpr(t, vars)); } catch (err) { c.msg(`Expression: ${err.message}.`); continue; } }
      if (n >= lo && n <= 100000) return n; c.msg(`Requires a whole number from ${lo} up.`); } };
  async function editLoop(c, ins, P, src, isNew) {
    const L = { rect: ['ASsociative', 'Base point', 'COUnt', 'Spacing', 'COLumns', 'Rows', 'Levels', 'eXit'], polar: ['ASsociative', 'Base point', 'Items', 'Angle between', 'Fill angle', 'ROWs', 'Levels', 'ROTate items', 'eXit'], path: ['ASsociative', 'Method', 'Base point', 'Tangent direction', 'Items', 'Rows', 'Levels', 'Align items', 'Z direction', 'eXit'] }[P.kind];
    let assoc = A.getVar('ARRAYASSOCIATIVITY') !== 0;
    for (;;) {
      writeArray(c, ins, P, src);
      const k = await c.keyword(`Select grip to edit array or [${L.join('/')}]<eXit>:`, L, 'eXit');
      if (k === null || k === undefined || k === 'eXit') break;
      if (k === 'ASsociative') { const a = await c.keyword(`Create associative array [Yes/No] <${assoc ? 'Yes' : 'No'}>:`, ['Yes', 'No'], assoc ? 'Yes' : 'No'); if (a) assoc = a === 'Yes'; continue; }
      if (k === 'Levels') { await askN(c, 'Enter the number of levels', 1); continue; }
      if (k === 'Z direction') { await c.keyword('Maintain Z direction of items? [Yes/No] <Yes>:', ['Yes', 'No'], 'Yes'); continue; }
      if (k === 'Base point') { const b = await c.point('Specify base point or [Key point] <centroid>:', { keywords: ['Key point'] }); if (isPt(b)) P.ref = b.slice(); continue; }
      if (P.kind === 'rect') {
        if (k === 'COUnt') { const cc = await askN(c, 'Enter number of columns or [Expression]', P.cols); if (cc === null) continue; const rr = await askN(c, 'Enter number of rows or [Expression]', P.rows); if (rr === null) continue; P.cols = cc; P.rows = rr; }
        else if (k === 'Spacing') { const a = await c.dist(`Specify the distance between columns or [Unit cell] <${fmt(P.dx)}>`, { default: P.dx }); if (typeof a === 'number') P.dx = a; const b = await c.dist(`Specify the distance between rows <${fmt(P.dy)}>`, { default: P.dy }); if (typeof b === 'number') P.dy = b; }
        else if (k === 'COLumns') { const cc = await askN(c, 'Enter the number of columns or [Expression]', P.cols); if (cc) P.cols = cc; const a = await c.dist(`Specify the distance between columns or [Total] <${fmt(P.dx)}>`, { default: P.dx }); if (typeof a === 'number') P.dx = a; }
        else if (k === 'Rows') { const rr = await askN(c, 'Enter the number of rows or [Expression]', P.rows); if (rr) P.rows = rr; const b = await c.dist(`Specify the distance between rows or [Total] <${fmt(P.dy)}>`, { default: P.dy }); if (typeof b === 'number') P.dy = b; await c.dist('Specify the incrementing elevation between rows <0>', { default: 0 }); }
      } else if (P.kind === 'polar') {
        if (k === 'Items') { const n = await askN(c, 'Enter number of items in array or [Expression]', P.n, 2); if (n) { P.n = n; delete P.between; } }
        else if (k === 'Angle between') { const a = await c.angle(`Specify the angle between items or [EXpression] <${fmt(P.fill / Math.max(1, P.n))}>`, { default: P.fill / P.n }); if (typeof a === 'number' && a) { P.between = a; P.fill = a * P.n; } }
        else if (k === 'Fill angle') { const a = await c.angle(`Specify the angle to fill (+=ccw, -=cw) or [EXpression] <${fmt(P.fill * 180 / Math.PI)}>`, { default: P.fill }); if (typeof a === 'number' && Math.abs(a) > 1e-9) { P.fill = a; delete P.between; } }
        else if (k === 'ROWs') { const r = await askN(c, 'Enter the number of rows or [Expression]', P.rows || 1); if (r) P.rows = r; const d2 = await c.dist(`Specify the distance between rows <${fmt(P.rowDist || 0)}>`, { default: P.rowDist || 0 }); if (typeof d2 === 'number') P.rowDist = d2; }
        else if (k === 'ROTate items') { const a = await c.keyword(`Rotate arrayed items? [Yes/No] <${P.rot ? 'Yes' : 'No'}>:`, ['Yes', 'No'], P.rot ? 'Yes' : 'No'); if (a) P.rot = a === 'Yes'; }
      } else {
        if (k === 'Method') { const m = await c.keyword(`Enter path method [Divide/Measure] <${P.method}>:`, ['Divide', 'Measure'], P.method); if (m) P.method = m; }
        else if (k === 'Items') {
          if (P.method === 'Measure') { const sp = await c.dist(`Specify the distance between items along path or [Expression] <${fmt(P.spacing)}>`, { default: P.spacing }); if (typeof sp === 'number' && sp > 0) P.spacing = sp; }
          const pth = CV.pathOf(c.get(P.path) || P.pathEnt), max = P.method === 'Measure' && pth ? Math.floor(pth.length / P.spacing + 1e-9) + 1 : 100000;
          const v = await c.string(`Specify number of items or [Fill entire path/Expression] <${Math.min(P.n, max)}>:`, { default: '' }); if (v === null || v === undefined) continue;
          if (/^f/i.test(String(v).trim())) P.n = max; else if (String(v).trim()) { const n = parseInt(v, 10); if (n >= 1) P.n = Math.min(n, max); }
        } else if (k === 'Tangent direction') { const a = await c.point('Specify first point of tangent vector:'); if (!isPt(a)) continue; const b = await c.point('Specify second point of tangent vector:', { base: a }); if (isPt(b)) P.tan0 = Math.atan2(b[1] - a[1], b[0] - a[0]); }
        else if (k === 'Align items') { const a = await c.keyword(`Align arrayed items to the path? [Yes/No] <${P.align !== false ? 'Yes' : 'No'}>:`, ['Yes', 'No'], P.align !== false ? 'Yes' : 'No'); if (a) P.align = a === 'Yes'; }
        else if (k === 'Rows') { await askN(c, 'Enter the number of rows or [Expression]', 1); }
      }
    }
    if (!assoc) { const cur = c.get(ins.id); let parts = []; try { parts = G.explode(cur, c.doc); } catch { parts = []; } c.replace(ins.id, parts); const bl = { ...c.doc.blocks }; delete bl[ins.block]; A.editDoc((dd) => { dd.blocks = bl; }); }
    void isNew;
  }
  async function startArray(c, kind, preIds) {
    const ids = preIds || await pickSel(c); if (!ids) return;
    const src = ids.map((id) => c.get(id)).filter(Boolean).map((e) => ({ ...e }));
    if (!src.length) return;
    const bb = bbAll(src, c.doc), w = bb[2] - bb[0], hh = bb[3] - bb[1], sz = Math.max(w, hh) || 10;
    let P;
    if (kind === 'rect') { c.msg('Type = Rectangular  Associative = Yes'); P = { kind: 'rect', rows: 3, cols: 4, dx: (w || sz) * 1.5, dy: (hh || sz) * 1.5, ang: 0 }; }
    else if (kind === 'polar') {
      c.msg('Type = Polar  Associative = Yes');
      let ce = await c.point('Specify center point of array or [Base point/Axis of rotation]', { keywords: ['Base point', 'Axis of rotation'] });
      let ref = null;
      while (typeof ce === 'string') { if (ce === 'Base point') { const b = await c.point('Specify base point:'); if (isPt(b)) ref = b; } ce = await c.point('Specify center point of array:', {}); }
      if (!isPt(ce)) return;
      P = { kind: 'polar', cx: ce[0], cy: ce[1], n: 6, fill: TAU, rot: true, ref: ref || [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2] };
    } else {
      c.msg('Type = Path  Associative = Yes');
      const pk = await c.entity('Select path curve:', { types: ['line', 'polyline', 'arc', 'circle', 'ellipse', 'spline'] }); if (!pk || typeof pk === 'string') return;
      const pth = CV.pathOf(pk.ent); if (!pth) { c.msg('That object cannot be a path.'); return; }
      const sp = sz * 1.5, n = Math.floor(pth.length / sp + 1e-9) + 1;
      P = { kind: 'path', path: pk.ent.id, pathEnt: { ...pk.ent }, method: 'Measure', spacing: sp, n, align: true, ref: [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2] };
      const st = CV.atLength(pth, 0); P.ref = [st.pt[0] + (P.ref[0] - st.pt[0]), st.pt[1] + (P.ref[1] - st.pt[1])]; P.ref = st.pt; // items keep their offset from the path start
    }
    c.remove(ids);
    const ins = { id: G.newId(), type: 'insert', block: arrName(c.doc), x: 0, y: 0, sx: 1, sy: 1, rot: 0, layer: src[0].layer, color: 256 };
    writeArray(c, ins, P, src);
    await editLoop(c, ins, P, src, true);
    c.clearSel();
  }
  C.ARRAYRECT = (c) => startArray(c, 'rect');
  C.ARRAYPOLAR = (c) => startArray(c, 'polar');
  C.ARRAYPATH = (c) => startArray(c, 'path');
  C.ARRAY = async (c) => {
    const ids = await pickSel(c); if (!ids) return;
    const k = await c.keyword(`Enter array type [Rectangular/PAth/POlar] <${c.st.arrayKind2 || 'Rectangular'}>:`, ['Rectangular', 'PAth', 'POlar'], c.st.arrayKind2 || 'Rectangular'); if (!k) return;
    c.st.arrayKind2 = k;
    return startArray(c, k === 'Rectangular' ? 'rect' : k === 'POlar' ? 'polar' : 'path', ids);
  };
  C.ARRAYEDIT = async (c) => {
    const pk = await c.entity('Select array:', { types: ['insert'] }); if (!pk || typeof pk === 'string') return;
    const def = (c.doc.blocks || {})[pk.ent.block];
    if (!def || !def.array) { c.msg('That object is not an associative array.'); return; }
    const P = { ...def.array }; const src = P.src; delete P.src;
    await editLoop(c, pk.ent, P, src, false);
  };
  C.ARRAYCLASSIC = () => {
    const c = wire(A.openDialog(`${head('Array')}
      <div class="row"><label class="chk"><input type="radio" name="acK" id="acR" checked> Rectangular Array</label><label class="chk"><input type="radio" name="acK" id="acP"> Polar Array</label></div>
      <div id="acRect" style="display:grid;grid-template-columns:auto 90px auto 90px;gap:4px 8px"><label>Rows</label><input id="acRows" type="number" min="1" value="4"><label>Columns</label><input id="acCols" type="number" min="1" value="4">
        <label>Row offset</label><input id="acDy" type="number" step="any" value="10"><label>Column offset</label><input id="acDx" type="number" step="any" value="10"><label>Angle of array</label><input id="acAng" type="number" step="any" value="0"></div>
      <div id="acPol" hidden style="display:grid;grid-template-columns:auto 90px auto 90px;gap:4px 8px"><label>Center X</label><input id="acCx" type="number" step="any" value="0"><label>Center Y</label><input id="acCy" type="number" step="any" value="0">
        <label>Total items</label><input id="acN" type="number" min="2" value="4"><label>Angle to fill</label><input id="acF" type="number" step="any" value="360"><label class="chk" style="grid-column:span 4"><input type="checkbox" id="acRot" checked> Rotate items as copied</label></div>
      <div class="row"><span class="spacer"></span><button class="btn primary" id="acOk">Select objects and OK</button><button class="btn" data-x>Cancel</button></div>`));
    const sw = () => { const r = q(c, '#acR').checked; q(c, '#acRect').hidden = !r; q(c, '#acRect').style.display = r ? 'grid' : 'none'; q(c, '#acPol').hidden = r; q(c, '#acPol').style.display = r ? 'none' : 'grid'; };
    q(c, '#acR').onchange = sw; q(c, '#acP').onchange = sw;
    q(c, '#acOk').onclick = () => {
      const v = (id) => parseFloat(q(c, id).value), rect = q(c, '#acR').checked;
      const Pp = rect ? { kind: 'rect', rows: Math.max(1, v('#acRows') | 0), cols: Math.max(1, v('#acCols') | 0), dy: v('#acDy') || 0, dx: v('#acDx') || 0, ang: (v('#acAng') || 0) * Math.PI / 180 } : { kind: 'polar', cx: v('#acCx') || 0, cy: v('#acCy') || 0, n: Math.max(2, v('#acN') | 0), fill: (v('#acF') || 360) * Math.PI / 180, rot: q(c, '#acRot').checked };
      A.closeDialog();
      A.startRun('ARRAYCLASSIC', async (cc) => {
        const ids = await pickSel(cc); if (!ids) return;
        const src = ids.map((id) => cc.get(id)).filter(Boolean);
        if (Pp.kind === 'polar') { const bb = bbAll(src, cc.doc); Pp.ref = [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2]; }
        const items = arrayItems(src, Pp, cc.doc).slice(src.length); // the first copy is the source itself
        for (const e of items) cc.add(e);
        cc.msg(`${items.length} object(s) created.`); cc.clearSel();
      });
    };
  };

  // ---------------------------------------------------------------- ADDSELECTED
  const ADD_CMD = { line: 'LINE', circle: 'CIRCLE', arc: 'ARC', polyline: 'PLINE', text: 'TEXT', mtext: 'MTEXT', hatch: 'HATCH', insert: '-INSERT', dim: 'DIM', ellipse: 'ELLIPSE', point: 'POINT', xline: 'XLINE', ray: 'RAY', mleader: 'MLEADER', table: 'TABLE', mline: 'MLINE', region: 'REGION', wipeout: 'WIPEOUT', attdef: 'ATTDEF' };
  C.ADDSELECTED = async (c) => {
    let e = A.selEnts()[0];
    if (!e) { const pk = await c.entity('Select object:'); if (!pk || typeof pk === 'string') return; e = pk.ent; }
    let name = ADD_CMD[e.type]; if (e.type === 'polyline' && e.spline) name = 'SPLINE';
    const fn = name && (A.APPCMDS[name] || CMDS[name]); if (!fn) { c.msg(`No drawing command makes a ${e.type}.`); return; }
    A.clearSel();
    const before = new Set(c.doc.ents.map((x) => x.id));
    let c2 = c;
    if (e.type === 'insert') { let once = true; c2 = Object.create(c); c2.string = (p, o) => (once && /block name/i.test(p) ? (once = false, Promise.resolve(e.block)) : c.string(p, o)); }
    if (e.type === 'hatch') { c.st.hpPattern = e.pattern; }
    await fn(c2);
    const keep = { layer: e.layer, color: e.color }; for (const k of ['ltype', 'lw', 'ltscale', 'transp', 'tc']) if (e[k] != null) keep[k] = e[k];
    const extra = e.type === 'text' || e.type === 'mtext' ? { h: e.h, ...(e.style ? { style: e.style } : {}) } : e.type === 'hatch' ? { pattern: e.pattern, scale: e.scale, angle: e.angle } : e.type === 'dim' && e.style ? { style: e.style } : {};
    for (const x of c.doc.ents.filter((x) => !before.has(x.id))) c.update({ ...x, ...keep, ...(x.type === e.type ? extra : {}) });
  };

  // ---------------------------------------------------------------- OOPS (last erased set, per drawing tab)
  const oops = new Map();
  A.noteErased = (ents) => { if (ents && ents.length) oops.set(A.tabKey(), ents.map((e) => JSON.parse(JSON.stringify(e)))); };
  { const er0 = CMDS.ERASE; CMDS.ERASE = (c) => { const c2 = Object.create(c); c2.remove = (ids) => { A.noteErased(ids.map((id) => c.get(id)).filter(Boolean)); return c.remove(ids); }; return er0(c2); }; }
  C.OOPS = (c) => {
    const list = oops.get(A.tabKey()); if (!list || !list.length) { c.msg('Nothing to bring back: OOPS restores the objects erased last.'); return; }
    let n = 0; for (const e of list) if (!c.get(e.id)) { c.add({ ...e }); n++; }
    oops.delete(A.tabKey()); c.msg(`${n} object(s) restored.`);
  };

  // ---------------------------------------------------------------- MREDO and the UNDO options
  C.MREDO = async (c) => {
    const v = await c.string('Enter number of actions or [All/Last]:', { default: '' }); if (v == null || String(v).trim() === '') return;
    const s = String(v).trim().toUpperCase(), n = /^A/.test(s) ? Infinity : /^L/.test(s) ? 1 : parseInt(s, 10);
    if (!(n >= 1)) { c.msg('Requires a positive whole number, All or Last.'); return; }
    const names = []; while (names.length < n && A.redoDepth() > 0) names.push(A.redo(true)); // the steps redone, on one line
    c.msg(names.length ? names.join(' ') : 'Nothing to redo.');
  };
  C.UNDOOPTS = async (c) => {
    const ctl = A.undoCtl();
    c.msg(`Current settings: Auto = ${ctl.auto ? 'On' : 'Off'}, Control = ${ctl.mode}, Combine = Yes, Layer = Yes`);
    const kws = ['Auto', 'Control', 'BEgin', 'End', 'Mark', 'Back'];
    const v = await c.point(`Enter the number of operations to undo or [${kws.join('/')}] <1>`, { keywords: kws, numbers: true, default: 1, nosnap: true });
    if (v === null || v === undefined) return;
    if (typeof v === 'number') { const n = Math.round(v); if (!(n >= 1)) { c.msg('Requires a positive whole number.'); return; } A.afterRun(() => { const names = []; while (names.length < n && A.undoDepth() > 0) names.push(A.undo(true)); A.echo(names.length ? names.join(' ') : 'Nothing to undo.'); }); return; }
    if (v === 'Auto') { const k = await c.keyword(`Enter UNDO Auto mode [ON/OFF] <${ctl.auto ? 'ON' : 'OFF'}>:`, ['ON', 'OFF'], ctl.auto ? 'ON' : 'OFF'); if (k) A.undoCtl({ auto: k === 'ON' }); return; }
    if (v === 'Control') { const k = await c.keyword('Enter an UNDO control option [All/None/One/Combine/Layer] <All>:', ['All', 'None', 'One', 'Combine', 'Layer'], 'All'); if (k === 'All' || k === 'None' || k === 'One') A.undoCtl({ mode: k }); else if (k) await c.keyword(`Combine zoom and pan operations? [Yes/No] <Y>:`, ['Yes', 'No'], 'Yes'); return; }
    if (v === 'BEgin') { A.undoGroup('begin'); return; }
    if (v === 'End') { A.undoGroup('end'); return; }
    if (v === 'Mark') { A.undoGroup('mark'); c.msg('Mark set.'); return; }
    if (v === 'Back') {
      if (!A.undoGroup('hasMark')) { const k = await c.keyword('This will undo everything. OK? <Y>', ['Yes', 'No'], 'Yes'); if (k !== 'Yes') return; }
      A.afterRun(() => A.undoGroup('back'));
    }
  };

  // ---------------------------------------------------------------- PAGESETUP (named page setups)
  C.PAGESETUP = () => pageSetupDialog();
  function pageSetupDialog() {
    const d = A.doc, lay = A.curLayout(), names = () => Object.keys(d.pageSetups || {});
    const c = wire(A.openDialog(`${head('Page Setup Manager')}<div class="opt-note">Current layout: <b>${esc(lay ? lay.name : 'Model')}</b>${(lay ? lay.pageSetup : d.modelPageSetup) ? ` — page setup "${esc(lay ? lay.pageSetup : d.modelPageSetup)}"` : ''}</div>
      <select id="psL" size="7" style="width:100%"></select>
      <div class="row"><button class="btn" id="psCur">Set Current</button><button class="btn" id="psNew">New…</button><button class="btn" id="psMod">Modify…</button><button class="btn" id="psDel">Delete</button><button class="btn" id="psImp">Import…</button></div>
      <fieldset style="border:1px solid #3a4450;padding:4px 8px"><legend>Selected page setup details</legend><div id="psInfo" class="opt-note" style="display:grid;grid-template-columns:90px 1fr;gap:2px 8px"></div></fieldset>
      <label class="chk"><input type="checkbox" id="psShow"${(() => { try { return window.localStorage.getItem('2dcad.psetupNew') === '1'; } catch { return false; } })() ? ' checked' : ''}> Display when creating a new layout</label>
      <div class="row"><span class="spacer"></span><button class="btn primary" data-x>Close</button></div>`));
    { const cb = q(c, '#psShow'); if (cb) cb.onchange = () => { try { window.localStorage.setItem('2dcad.psetupNew', cb.checked ? '1' : '0'); } catch { /* */ } }; }
    const L = q(c, '#psL');
    const fill = () => { L.innerHTML = `<option value="">*${esc(lay ? lay.name : 'Model')}*</option>` + names().map((n) => `<option>${esc(n)}</option>`).join(''); info(); };
    const info = () => { const n = L.value, st = n ? d.pageSetups[n] : A.plotState(); if (!st) { q(c, '#psInfo').textContent = ''; return; }
      const dev = st.format === 'print' ? 'System printer' : st.format === 'svg' ? 'SVG file' : 'PDF file', rows = [['Device name:', dev], ['Plotter:', st.format === 'print' ? 'the browser print dialog' : `${dev} writer (vector)`], ['Plot size:', `${st.paper}${st.landscape ? ' (Landscape)' : ' (Portrait)'}`], ['Where:', st.format === 'print' ? 'chosen when printing' : 'a file you save'], ['Description:', `${st.fit ? 'fit to paper' : `${fmt(st.mm || 1)} mm = ${fmt(st.units || 1)} units`}, area ${st.area}${st.penTable && st.penTable !== 'None' ? `, pens ${st.penTable}` : ''}`]];
      q(c, '#psInfo').innerHTML = rows.map(([k, v]) => `<span>${esc(k)}</span><span>${esc(v)}</span>`).join(''); };
    L.onchange = info; fill();
    q(c, '#psNew').onclick = () => { const base = 'Setup'; let i = 1; while ((d.pageSetups || {})[`${base}${i}`]) i++; const nm = (globalThis.prompt ? globalThis.prompt('New page setup name:', `${base}${i}`) : `${base}${i}`) || ''; if (!nm.trim()) return; A.editDoc((dd) => { dd.pageSetups = { ...(dd.pageSetups || {}), [nm.trim()]: { ...A.plotState() } }; }); fill(); };
    q(c, '#psMod').onclick = () => { A.closeDialog(); A.runCommand('PLOT'); };
    q(c, '#psDel').onclick = () => { const n = L.value; if (!n) return; A.editDoc((dd) => { const o = { ...(dd.pageSetups || {}) }; delete o[n]; dd.pageSetups = o; }); fill(); };
    q(c, '#psCur').onclick = () => { const n = L.value; if (!n) return; const st = d.pageSetups[n]; A.applyPlot({ ...st }); A.editDoc((dd) => { const l2 = A.curLayout(); if (l2) l2.pageSetup = n; else dd.modelPageSetup = n; }); A.echo(`Page setup "${n}" applied to ${lay ? `layout "${lay.name}"` : 'model space'}.`); A.closeDialog(); };
    q(c, '#psImp').onclick = async () => { const f = await A.pickFile('.2dcad,.dxf,.json'); if (!f) return; try { const src = /\.dxf$/i.test(f.name) ? A.parseDXF(f.text) : JSON.parse(f.text); const add = { ...(src.pageSetups || {}) }; for (const l of src.layouts || []) if (l.plot) add[`${l.name}`] = l.plot; A.editDoc((dd) => { dd.pageSetups = { ...(dd.pageSetups || {}), ...add }; }); fill(); A.echo(`${Object.keys(add).length} page setup(s) imported.`); } catch (e) { A.echo(`Could not read ${f.name}: ${e.message}`, 'err'); } };
  }

  // ---------------------------------------------------------------- DWGPROPS
  C.DWGPROPS = () => {
    const pr = A.doc.props || {}, cu = pr.custom || {};
    const c = wire(A.openDialog(`${head(`Drawing Properties — ${A.fileName()}`)}
      <div style="display:grid;grid-template-columns:90px 330px;gap:4px 8px">${['title', 'subject', 'author', 'keywords'].map((k) => `<label>${k[0].toUpperCase() + k.slice(1)}</label><input data-p="${k}" value="${esc(pr[k] || '')}">`).join('')}
        <label>Comments</label><textarea data-p="comments" rows="3">${esc(pr.comments || '')}</textarea><label>Hyperlink base</label><input data-p="hyperlinkBase" value="${esc(pr.hyperlinkBase || '')}"></div>
      <div class="opt-note">Custom properties (name = value, one per line). Fields can show them: Title, Author… and CustomDP.</div>
      <textarea id="dpC" rows="4" style="width:100%">${esc(Object.entries(cu).map(([k, v]) => `${k} = ${v}`).join('\n'))}</textarea>
      <div class="row"><span class="spacer"></span><button class="btn primary" id="dpOk">OK</button><button class="btn" data-x>Cancel</button></div>`));
    q(c, '#dpOk').onclick = () => {
      const o = {}; c.querySelectorAll('[data-p]').forEach((f) => { if (String(f.value).trim()) o[f.dataset.p] = String(f.value); });
      const custom = {}; for (const ln of String(q(c, '#dpC').value || '').split('\n')) { const m = /^\s*([^=]+?)\s*=\s*(.*)$/.exec(ln); if (m) custom[m[1]] = m[2]; }
      if (Object.keys(custom).length) o.custom = custom;
      A.closeDialog(); A.editDoc((d) => { d.props = o; }); A.updateFields && A.updateFields();
    };
  };

  // ---------------------------------------------------------------- AUDIT / RECOVER
  C.AUDIT = async (c) => {
    const k = await c.keyword('Fix any errors detected? [Yes/No] <N>:', ['Yes', 'No'], 'No'); if (!k) return;
    const probe = JSON.parse(JSON.stringify(A.canonical())); const r0 = X.audit(probe, false);
    if (k === 'Yes' && r0.found) { let r; c.editDoc((d) => { r = X.audit(d, true); }); for (const ln of r.lines.slice(0, 40)) c.msg(ln); c.msg(`Total errors found ${r.found} fixed ${r.fixed}`); A.resetGeom(); return; }
    for (const ln of r0.lines.slice(0, 40)) c.msg(ln);
    c.msg(`Total errors found ${r0.found} fixed 0`);
  };
  C.RECOVER = async (c) => {
    const f = await A.pickFile('.2dcad,.dxf,.json,.dwg'); if (!f) return;
    await A.openRecovered(f, (d) => { const r = X.audit(d, true); for (const ln of r.lines.slice(0, 40)) A.echo(ln); A.echo(`Drawing recovered: ${r.found} error(s) found, ${r.fixed} fixed.`, 'ok'); });
    void c;
  };

  // ---------------------------------------------------------------- layer tools
  const layerOfPick = async (c, prompt) => { const pk = await c.entity(prompt, { keywords: ['Name'], locked: true }); if (!pk) return null; if (pk === 'Name') { const n = await c.string('Enter layer name:', { spaces: true }); const L = c.doc.layers.find((l) => l.name.toLowerCase() === String(n || '').trim().toLowerCase()); if (!L) { c.msg(`Layer "${n}" not found.`); return null; } return L.name; } return typeof pk === 'string' ? null : pk.ent.layer; };
  C.LAYCUR = async (c) => {
    const ids = await pickSel(c, 'Select objects to be changed to the current layer:'); if (!ids) return; let n = 0;
    for (const id of ids) { const e = c.get(id); if (e && e.layer !== c.doc.current) { c.update({ ...e, layer: c.doc.current }); n++; } }
    c.msg(`${n} object(s) changed to layer "${c.doc.current}" (the current layer).`); c.clearSel();
  };
  C.LAYDEL = async (c) => {
    const names = [];
    for (;;) {
      const n = await layerOfPick(c, `Select object on layer to delete or [Name]${names.length ? ` (${names.join(', ')})` : ''}:`); if (!n) break;
      if (n === '0' || /^defpoints$/i.test(n) || n === c.doc.current) { c.msg(`Layer "${n}" can't be deleted (layer 0, Defpoints and the current layer stay).`); continue; }
      if (!names.includes(n)) names.push(n);
    }
    if (!names.length) return;
    const all = (list) => (list || []).filter((e) => names.includes(e.layer)).length;
    let count = all(c.doc.ents); for (const b of Object.values(c.doc.blocks || {})) count += all(b.ents);
    c.msg(`******** WARNING ********\nYou are about to delete layer "${names.join('", "')}" from this drawing. ${count} object(s) go with it.`);
    const y = await c.keyword('Do you wish to continue? [Yes/No] <No>:', ['Yes', 'No'], 'No'); if (y !== 'Yes') return;
    c.editDoc((d) => {
      d.ents = d.ents.filter((e) => !names.includes(e.layer));
      for (const b of Object.values(d.blocks || {})) b.ents = (b.ents || []).filter((e) => !names.includes(e.layer));
      for (const L of d.layouts || []) if (Array.isArray(L.ents)) L.ents = L.ents.filter((e) => !names.includes(e.layer));
      d.layers = d.layers.filter((l) => !names.includes(l.name));
    });
    c.msg(`Deleting layer "${names.join('", "')}".`); A.refreshLayers();
  };
  C.COPYTOLAYER = async (c) => {
    const ids = await pickSel(c, 'Select objects to copy:'); if (!ids) return;
    const L = await layerOfPick(c, 'Select object on destination layer or [Name] <Name>:'); if (!L) return;
    const made = ids.map((id) => c.get(id)).filter(Boolean).map((e) => c.add({ ...G.clone(e), id: G.newId(), layer: L }).id);
    c.msg(`${made.length} object(s) copied and placed on layer "${L}".`);
    const b = await c.point('Specify base point or [Displacement/eXit] <eXit>', { keywords: ['Displacement', 'eXit'], default: 'eXit' });
    let d = null;
    if (b === 'Displacement') { const v = await c.point('Specify displacement <0,0>:', { default: [0, 0] }); if (isPt(v)) d = v; }
    else if (isPt(b)) { const t = await c.point('Specify second point of displacement or <use first point as displacement>', { base: b, default: b }); if (isPt(t)) d = t === b ? b : [t[0] - b[0], t[1] - b[1]]; }
    if (d && (d[0] || d[1])) for (const id of made) { const e = c.get(id); if (e) c.update(G.transform(e, G.matTranslate(d[0], d[1]))); }
    c.clearSel();
  };
  // LAYERP: layer settings snapshots taken before each change (A.noteLayers is called before every undo step)
  const layHist = []; let layLast = null, layRestoring = false;
  A.noteLayers = () => { if (layRestoring) return; const k = X.layerKey(A.doc.layers); if (layLast !== null && k !== layLast) { layHist.push({ key: layLast, layers: laySnap }); if (layHist.length > 50) layHist.shift(); } layLast = k; laySnap = JSON.parse(JSON.stringify(A.doc.layers)); };
  let laySnap = null;
  A.noteLayers();
  C.LAYERP = (c) => {
    A.noteLayers();
    const h = layHist.pop(); if (!h) { c.msg('*No previous layer state.*'); return; }
    layRestoring = true;
    c.editDoc((d) => { const old = new Map(h.layers.map((l) => [l.name, l])); d.layers = d.layers.map((l) => (old.has(l.name) ? { ...old.get(l.name) } : l)); if (h.layers.some((l) => l.name === d.current)) void 0; });
    layRestoring = false; layLast = X.layerKey(A.doc.layers); laySnap = JSON.parse(JSON.stringify(A.doc.layers));
    c.msg('Restored previous layer states.'); A.refreshLayers();
  };
  C.LAYERPMODE = async (c) => { const k = await c.keyword('Enter LAYERP mode [ON/OFF] <ON>:', ['ON', 'OFF'], 'ON'); if (k) c.msg(`Layer-previous tracking is ${k === 'ON' ? 'on' : 'off (still recorded)'}.`); };
  C.LAYVPI = async (c) => {
    const lay = A.curLayout(); if (!lay || !(lay.viewports || []).length) { c.msg('LAYVPI works in a layout with viewports.'); return; }
    const ids = await pickSel(c, 'Select objects on the layer to be isolated in viewport:'); if (!ids) return;
    const keep = new Set(ids.map((id) => c.get(id)).filter(Boolean).map((e) => e.layer));
    const cur = A.activeVp(); let n = 0;
    c.editDoc(() => { for (const vp of lay.viewports) { if (cur && vp.id === cur.id) continue; const fz = new Set(vp.frozenLayers || []); for (const l of keep) fz.add(l); vp.frozenLayers = [...fz]; n++; } });
    c.msg(`Layer(s) ${[...keep].map((l) => `"${l}"`).join(', ')} isolated in the current viewport: frozen in ${n} other viewport(s).`);
  };
  C.LAYWALK = () => {
    const d = A.doc, before = d.layers.map((l) => ({ name: l.name, visible: l.visible !== false }));
    const c = wire(A.openDialog(`${head(`LayerWalk - Layers: ${d.layers.length}`)}<div class="opt-note">Pick layers to see only them (Ctrl / Shift for more).</div>
      <select id="lwL" multiple size="12" style="width:100%">${d.layers.map((l) => `<option${l.name === d.current ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}</select>
      <div class="row"><input id="lwF" placeholder="filter, e.g. A*" style="width:140px"><button class="btn" id="lwSel">Select</button><label class="chk"><input type="checkbox" id="lwRest" checked> Restore on exit</label><span class="spacer"></span><button class="btn primary" id="lwClose">Close</button></div>`));
    const L = q(c, '#lwL');
    const apply = () => { const on = new Set([...L.options].filter((o) => o.selected).map((o) => o.value || o.textContent)); if (!on.size) return; A.setLayerVis((n) => on.has(n)); };
    L.onchange = apply;
    q(c, '#lwSel').onclick = () => { const re = new RegExp(`^${(q(c, '#lwF').value || '*').replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i'); [...L.options].forEach((o) => { o.selected = re.test(o.value || o.textContent); }); apply(); };
    const done = () => { if (q(c, '#lwRest').checked) { const m = new Map(before.map((b) => [b.name, b.visible])); A.setLayerVis((n) => m.get(n) !== false); } A.closeDialog(); };
    q(c, '#lwClose').onclick = done; c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = done));
  };
  C.LAYTRANS = () => {
    const d = A.doc; let targets = []; const map = {};
    const c = wire(A.openDialog(`${head('Layer Translator')}
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><div><div class="opt-note">Translate From</div><select id="ltF" multiple size="10" style="width:100%">${d.layers.map((l) => `<option>${esc(l.name)}</option>`).join('')}</select></div>
        <div><div class="opt-note">Translate To</div><select id="ltT" size="8" style="width:100%"></select><div class="row"><button class="btn" id="ltLoad">Load…</button><input id="ltNew" placeholder="new layer" style="width:100px"><button class="btn" id="ltNewB">New</button></div></div></div>
      <div class="row"><button class="btn" id="ltMap">Map</button><button class="btn" id="ltSame">Map same</button></div>
      <div id="ltList" class="opt-note" style="max-height:110px;overflow:auto"></div>
      <div class="row"><span class="spacer"></span><button class="btn primary" id="ltGo">Translate</button><button class="btn" data-x>Cancel</button></div>`));
    const showT = () => { q(c, '#ltT').innerHTML = targets.map((t) => `<option>${esc(t.name)}</option>`).join(''); q(c, '#ltList').innerHTML = Object.entries(map).map(([a, b]) => `${esc(a)} → ${esc(b)}`).join('<br>') || 'No mappings yet.'; };
    showT();
    q(c, '#ltLoad').onclick = async () => { const f = await A.pickFile('.2dcad,.dxf,.dws,.dwt,.json'); if (!f) return; try { const src = /\.(dxf|dws|dwt)$/i.test(f.name) ? A.parseDXF(f.text) : JSON.parse(f.text); for (const l of src.layers || []) if (!targets.some((t) => t.name === l.name)) targets.push({ ...l }); showT(); } catch (e) { A.echo(`Could not read ${f.name}: ${e.message}`, 'err'); } };
    q(c, '#ltNewB').onclick = () => { const n = q(c, '#ltNew').value.trim(); if (n && !targets.some((t) => t.name === n)) { targets.push({ name: n, color: 7, visible: true, locked: false }); showT(); } };
    q(c, '#ltMap').onclick = () => { const to = q(c, '#ltT').value; if (!to) return; for (const o of q(c, '#ltF').options) if (o.selected) map[o.value || o.textContent] = to; showT(); };
    q(c, '#ltSame').onclick = () => { for (const t of targets) if (d.layers.some((l) => l.name.toLowerCase() === t.name.toLowerCase())) map[d.layers.find((l) => l.name.toLowerCase() === t.name.toLowerCase()).name] = t.name; showT(); };
    q(c, '#ltGo').onclick = () => {
      if (!Object.keys(map).length) { A.closeDialog(); return; }
      A.closeDialog();
      A.editDoc((dd) => {
        for (const t of targets) if (Object.values(map).includes(t.name) && !dd.layers.some((l) => l.name === t.name)) { const nl = { name: t.name, color: t.color || 7, visible: true, locked: false }; for (const k of ['ltype', 'lw', 'transp', 'plot', 'tc']) if (t[k] != null) nl[k] = t[k]; dd.layers.push(nl); }
        const mv = (list) => { for (const e of list || []) if (map[e.layer]) e.layer = map[e.layer]; };
        mv(dd.ents); for (const b of Object.values(dd.blocks || {})) mv(b.ents); for (const L of dd.layouts || []) mv(L.ents);
        if (map[dd.current]) dd.current = map[dd.current];
        dd.layers = dd.layers.filter((l) => !map[l.name] || map[l.name] === l.name || l.name === '0');
      });
      A.echo(`${Object.keys(map).length} layer(s) translated.`); A.refreshLayers();
    };
  };

  // ---------------------------------------------------------------- CHSPACE, VPMAX / VPMIN, VPCLIP
  C.CHSPACE = async (c) => {
    const lay = A.curLayout(); if (!lay) { c.msg('CHSPACE works on a layout tab.'); return; }
    const ids = await pickSel(c); if (!ids) return;
    let vp = A.mspace() ? A.activeVp() : null;
    if (!vp) { const vps = (lay.viewports || []).filter((v) => v.on !== false); if (!vps.length) { c.msg('The layout has no viewport.'); return; } vp = vps.length === 1 ? vps[0] : null;
      if (!vp) { const p = await c.point('Set the TARGET viewport active (pick inside it):'); if (!isPt(p)) return; vp = vps.find((v) => LY.vpContains(v, p)); if (!vp) { c.msg('No viewport there.'); return; } } }
    const toModel = !A.mspace();
    const ents = ids.map((id) => c.get(id)).filter(Boolean).map((e) => ({ ...e }));
    const M = toModel ? G.matMul(G.matTranslate(vp.cx, vp.cy), G.matMul(G.matScale(1 / vp.scale, 0, 0), G.matTranslate(-(vp.x + vp.w / 2), -(vp.y + vp.h / 2))))
      : G.matMul(G.matTranslate(vp.x + vp.w / 2, vp.y + vp.h / 2), G.matMul(G.matScale(vp.scale, 0, 0), G.matTranslate(-vp.cx, -vp.cy)));
    const moved = ents.map((e) => ({ ...G.transform(e, M), id: G.newId() }));
    c.remove(ids);
    A.addToSpace(toModel ? 'model' : lay.name, moved);
    c.msg(`${moved.length} object(s) changed from ${toModel ? 'PAPER space to MODEL space' : 'MODEL space to PAPER space'}.`);
    c.msg(`Objects were scaled by a factor of ${fmt(toModel ? 1 / vp.scale : vp.scale, 6)} to keep their look.`);
  };
  let vpMax = null;
  C.VPMAX = (c) => {
    const lay = A.curLayout(); if (!lay) { c.msg('VPMAX works on a layout tab.'); return; }
    const vp = A.activeVp() || ((lay.viewports || []).length === 1 ? lay.viewports[0] : null);
    if (!vp) { c.msg('Make a viewport current first (double-click inside it).'); return; }
    if (vpMax) { c.msg('The viewport is already maximized; VPMIN goes back.'); return; }
    vpMax = { layout: lay.name, vp: vp.id, view: A.getView() };
    A.setMaxVp(vp); c.msg('Viewport maximized. VPMIN (or the status bar button) returns to the layout.');
  };
  C.VPMIN = (c) => { if (!vpMax) { c.msg('No viewport is maximized.'); return; } A.setMaxVp(null, vpMax); vpMax = null; c.msg('Back to the layout.'); };
  A.vpMaxed = () => vpMax;
  C.VPCLIP = async (c) => {
    const lay = A.curLayout(); if (!lay) { c.msg('VPCLIP works on a layout tab.'); return; }
    const p = await c.point('Select viewport to clip:'); if (!isPt(p)) return;
    const vp = (lay.viewports || []).find((v) => LY.vpContains(v, p, 2)); if (!vp) { c.msg('No viewport there.'); return; }
    const k = await c.point(`Select clipping object or [Polygonal${vp.clip ? '/Delete' : ''}] <Polygonal>`, { keywords: ['Polygonal', ...(vp.clip ? ['Delete'] : [])], default: 'Polygonal' });
    if (k === null || k === undefined) return;
    if (k === 'Delete') { c.editDoc(() => { delete vp.clip; }); c.msg('Viewport clipping removed.'); return; }
    let poly = null;
    if (isPt(k)) { const e = A.pickAt(k); if (!e) { c.msg('No object there.'); return; } poly = e.type === 'circle' ? Array.from({ length: 64 }, (_, i) => [e.cx + e.r * Math.cos((i * TAU) / 64), e.cy + e.r * Math.sin((i * TAU) / 64)]) : e.type === 'polyline' && e.closed ? e.pts.map((q2) => [q2[0], q2[1]]) : null; if (!poly) { c.msg('Pick a closed polyline or a circle.'); return; } }
    else {
      const pts = [];
      for (;;) { const q2 = await c.point(pts.length ? 'Specify next point or [Undo]' : 'Specify start point:', { base: pts[pts.length - 1], keywords: pts.length ? ['Undo'] : [], preview: (z) => (pts.length ? [{ type: 'polyline', pts: [...pts, z], closed: true }] : []) }); if (q2 === 'Undo') { pts.pop(); continue; } if (!isPt(q2)) break; pts.push(q2); }
      if (pts.length < 3) return; poly = pts;
    }
    c.editDoc(() => { vp.clip = poly.map((q2) => [q2[0], q2[1]]); });
    c.msg('Viewport clipped.');
  };

  // ---------------------------------------------------------------- NEW / QNEW with templates
  const TEMPLATES = [
    { name: '2dcad-iso.dwt', desc: 'Metric: millimeters, ISO-25 dimensions, A3 layouts' },
    { name: '2dcad-imperial.dwt', desc: 'Imperial: inches, architectural units, Tabloid layouts', imperial: true },
    { name: '2dcad-blank.dwt', desc: 'Metric, no layouts with title blocks', blank: true },
  ];
  A.TEMPLATES = TEMPLATES;
  const userTpl = () => { try { return JSON.parse(globalThis.localStorage.getItem('2dcad.templates') || '[]') || []; } catch { return []; } };
  const qnewTpl = () => { try { return globalThis.localStorage.getItem('2dcad.qnew') || ''; } catch { return ''; } };
  C.NEW = () => {
    if (A.getVar('FILEDIA') === 0) { A.newFromTemplate(qnewTpl() || TEMPLATES[0].name); return; }
    const all = [...TEMPLATES, ...userTpl().map((t) => ({ name: t.name, desc: 'Your template', user: t }))];
    const c = wire(A.openDialog(`${head('Select template')}<select id="tpL" size="7" style="width:100%">${all.map((t, i) => `<option value="${i}"${i === 0 ? ' selected' : ''}>${esc(t.name)} — ${esc(t.desc)}</option>`).join('')}</select>
      <div class="row"><button class="btn" id="tpFile">Browse…</button><button class="btn" id="tpSave" title="Keep the current drawing as a template">Save current as template</button><label class="chk"><input type="checkbox" id="tpQ"> Use for QNEW</label>
        <span class="spacer"></span><button class="btn primary" id="tpOpen">Open</button><button class="btn" id="tpNone" title="Open with no template">Open with no Template</button><button class="btn" data-x>Cancel</button></div>`));
    const go = (t) => { if (q(c, '#tpQ').checked) { try { globalThis.localStorage.setItem('2dcad.qnew', t.name); } catch { /* */ } } A.closeDialog(); A.newFromTemplate(t.user || t.name); };
    q(c, '#tpOpen').onclick = () => go(all[+q(c, '#tpL').value || 0]);
    q(c, '#tpNone').onclick = () => { A.closeDialog(); A.newFromTemplate(null); };
    q(c, '#tpL').ondblclick = () => go(all[+q(c, '#tpL').value || 0]);
    q(c, '#tpFile').onclick = async () => { const f = await A.pickFile('.dwt,.dxf,.2dcad'); if (!f) return; A.closeDialog(); A.newFromTemplate({ name: f.name, text: f.text }); };
    q(c, '#tpSave').onclick = () => { const nm = `${A.fileName().replace(/\.[^.]*$/, '')}.dwt`; const list = userTpl().filter((t) => t.name !== nm); const d = JSON.parse(JSON.stringify(A.canonical())); d.ents = []; for (const L of d.layouts || []) L.ents = (L.ents || []).filter((e) => e.tb); list.push({ name: nm, doc: d }); try { globalThis.localStorage.setItem('2dcad.templates', JSON.stringify(list)); A.echo(`Template "${nm}" kept.`, 'ok'); } catch { A.echo('No room to keep the template.', 'err'); } A.closeDialog(); };
  };
  C.QNEW = () => { A.newFromTemplate(qnewTpl() || TEMPLATES[0].name); };

  // ---------------------------------------------------------------- BATTMAN
  C.BATTMAN = () => {
    const d = A.doc, withAtt = Object.keys(d.blocks || {}).filter((n) => (d.blocks[n].ents || []).some((e) => e.type === 'attdef'));
    if (!withAtt.length) { A.echo('This drawing contains no attributed blocks.'); return; }
    let blk = (A.selEnts().find((e) => e.type === 'insert' && withAtt.includes(e.block)) || {}).block || withAtt[0];
    const c = wire(A.openDialog(`${head('Block Attribute Manager')}<div class="row">Block: <select id="baB">${withAtt.map((n) => `<option${n === blk ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select><span id="baFound" class="opt-note"></span></div>
      <table class="grid" style="width:100%;font-size:12px"><thead><tr><th>Tag</th><th>Prompt</th><th>Default</th><th>Modes</th></tr></thead><tbody id="baT"></tbody></table>
      <div class="row"><button class="btn" id="baUp">Move Up</button><button class="btn" id="baDn">Move Down</button><button class="btn" id="baDel">Remove</button><button class="btn" id="baSync">Sync</button><span class="spacer"></span><button class="btn" id="baApply">Apply</button><button class="btn primary" id="baOk">OK</button><button class="btn" data-x>Cancel</button></div>`));
    let defs = [], selI = 0;
    const load = () => { defs = (d.blocks[blk].ents || []).filter((e) => e.type === 'attdef').map((e) => ({ ...e })); selI = 0; draw(); const n = d.ents.filter((e) => e.type === 'insert' && e.block === blk).length; q(c, '#baFound').textContent = `Found in drawing: ${n}`; };
    const draw = () => { q(c, '#baT').innerHTML = defs.map((a, i) => `<tr data-i="${i}" class="${i === selI ? 'sel' : ''}"><td><input data-k="tag" value="${esc(a.tag)}" style="width:80px"></td><td><input data-k="prompt" value="${esc(a.prompt || '')}" style="width:130px"></td><td><input data-k="def" value="${esc(a.def || '')}" style="width:90px"></td><td>${a.invisible ? 'I' : ''}${a.constant ? 'C' : ''}</td></tr>`).join('');
      c.querySelectorAll('#baT tr').forEach((tr) => { tr.onclick = () => { selI = +tr.dataset.i; c.querySelectorAll('#baT tr').forEach((t) => t.classList.toggle('sel', t === tr)); }; tr.querySelectorAll('input').forEach((f) => (f.oninput = () => { defs[+tr.dataset.i][f.dataset.k] = f.value; if (f.dataset.k === 'tag') defs[+tr.dataset.i].text = f.value; })); }); };
    q(c, '#baB').onchange = () => { blk = q(c, '#baB').value; load(); };
    const mv = (k) => { const j = selI + k; if (j < 0 || j >= defs.length) return; [defs[selI], defs[j]] = [defs[j], defs[selI]]; selI = j; draw(); };
    q(c, '#baUp').onclick = () => mv(-1); q(c, '#baDn').onclick = () => mv(1);
    q(c, '#baDel').onclick = () => { if (defs.length) { defs.splice(selI, 1); selI = Math.max(0, selI - 1); draw(); } };
    const apply = (sync) => {
      A.editDoc((dd) => {
        const b = dd.blocks[blk], others = (b.ents || []).filter((e) => e.type !== 'attdef');
        b.ents = [...others, ...defs.map((a) => ({ ...a }))];
        if (sync) for (const e of dd.ents) if (e.type === 'insert' && e.block === blk) {
          const old = new Map((e.attribs || []).map((a) => [String(a.tag).toUpperCase(), a]));
          e.attribs = defs.filter((a) => !a.constant).map((a) => { const o = old.get(String(a.tag).toUpperCase()); const loc = G.transform({ type: 'text', x: a.x, y: a.y, h: a.h, rot: a.rot || 0, text: '' }, A.insertMatrix(e, b)); return { tag: a.tag, value: o ? o.value : a.def || '', x: loc.x, y: loc.y, h: loc.h, rot: loc.rot, ...(a.style ? { style: a.style } : {}), ...(a.just ? { just: a.just } : {}), ...(a.invisible ? { invisible: true } : {}) }; });
        }
      });
    };
    q(c, '#baSync').onclick = () => { apply(true); A.echo(`References of "${blk}" brought in line with its attributes.`); load(); };
    q(c, '#baApply').onclick = () => apply(true);
    q(c, '#baOk').onclick = () => { apply(true); A.closeDialog(); };
    load();
  };

  // ---------------------------------------------------------------- ETRANSMIT
  C.ETRANSMIT = async (c) => {
    const d = A.canonical(), base = A.fileName().replace(/\.[^.]*$/, '') || 'Drawing';
    const files = [{ name: `${base}.2dcad`, data: JSON.stringify(d) }];
    let dxf = ''; try { dxf = A.writeDXF2000 ? A.writeDXF2000(d) : ''; } catch { dxf = ''; } if (dxf) files.push({ name: `${base}.dxf`, data: dxf });
    const xr = Object.entries(d.blocks || {}).filter(([, b]) => b.xref).map(([n, b]) => [n, b]);
    for (const [n, b] of xr) { const xd = { version: 1, layers: d.layers.filter((l) => l.xref === n).map((l) => ({ ...l, name: l.name.split('|').pop() })), blocks: {}, ents: (b.ents || []).map((e) => ({ ...e, layer: String(e.layer).split('|').pop() })), current: '0' }; if (!xd.layers.some((l) => l.name === '0')) xd.layers.unshift({ name: '0', color: 7, visible: true, locked: false }); files.push({ name: `xref/${String(b.xref.path || n).split(/[\\/]/).pop().replace(/\.[^.]*$/, '')}.2dcad`, data: JSON.stringify(xd) }); }
    const imgs = A.imageFiles ? A.imageFiles(d) : []; for (const im of imgs) files.push({ name: `images/${im.name}`, data: im.data });
    const report = [`Transmittal report — ${A.fileName()}`, `Created ${new Date().toISOString()}`, '', 'Files:', ...files.map((f) => `  ${f.name}`), '',
      `Fonts used: ${[...new Set(Object.values(d.textStyles || {}).map((s) => s.font || 'sans'))].join(', ') || 'sans'}`, `Pen tables: ${(d.vars && d.vars.PLOTSTYLE) || 'None'}`, `External references: ${xr.length}`, `Images: ${imgs.length}`];
    files.push({ name: `${base}.txt`, data: report.join('\r\n') });
    c.msg(`Packing ${files.length} file(s).`);
    const zip = X.zipFiles(files);
    A.lastTransmit = { name: `${base}.zip`, bytes: zip, files: files.map((f) => f.name) };
    try { await A.writeFile(`${base}.zip`, zip, 'Zip archive', 'application/zip', '.zip', null); } catch (e) { if (e && e.name !== 'AbortError') c.msg(`Could not write the zip: ${e.message}`); }
  };

  // ---------------------------------------------------------------- INPUTSEARCHOPTIONS
  C.INPUTSEARCHOPTIONS = () => {
    const m = A.getVar('AUTOCOMPLETEMODE'), o = A.acOptions();
    const ck = (b) => (b ? ' checked' : '');
    const c = wire(A.openDialog(`${head('Input Search Options')}
      <label class="chk"><input type="checkbox" id="isOn"${ck(m & 1)}> Enable AutoComplete</label>
      <label class="chk" style="margin-left:18px"><input type="checkbox" id="isApp"${ck(m & 2)}> Automatically append suggestion as you type</label>
      <label class="chk" style="margin-left:18px"><input type="checkbox" id="isList"${ck(m & 4)}> Show the suggestion list</label>
      <label class="chk" style="margin-left:18px"><input type="checkbox" id="isVars"${ck(m & 16)}> Include system variables</label>
      <label class="chk" style="margin-left:18px"><input type="checkbox" id="isMid"${ck(o.mid)}> Search for words inside command names</label>
      <label style="margin-left:18px">Delay before the list appears (seconds) <input id="isDelay" type="number" step="0.1" min="0" max="10" value="${A.getVar('AUTOCOMPLETEDELAY')}" style="width:60px"></label>
      <label class="chk"><input type="checkbox" id="isCorr"${ck(o.autocorrect)}> Enable AutoCorrect (after <input id="isTimes" type="number" min="2" max="10" value="${o.times}" style="width:40px"> corrections)</label>
      <label class="chk"><input type="checkbox" id="isSyn"${ck(o.synonyms)}> Search system synonyms</label>
      <label class="chk"><input type="checkbox" id="isCont"${ck(o.content)}> Search content (layers, blocks, hatch patterns, text and dimension styles)</label>
      <div class="row"><button class="btn" id="isForget" title="Forget the learned corrections">Clear AutoCorrect list</button><span class="spacer"></span><button class="btn primary" id="isOk">OK</button><button class="btn" data-x>Cancel</button></div>`));
    q(c, '#isForget').onclick = () => { A.acOptions({ forget: true }); A.echo('AutoCorrect list cleared.'); };
    q(c, '#isOk').onclick = () => {
      const b = (id) => !!q(c, id).checked;
      A.setVar('AUTOCOMPLETEMODE', (b('#isOn') ? 1 : 0) | (b('#isApp') ? 2 : 0) | (b('#isList') ? 4 : 0) | 8 | (b('#isVars') ? 16 : 0) | 32);
      const dl = parseFloat(q(c, '#isDelay').value); if (dl >= 0) A.setVar('AUTOCOMPLETEDELAY', dl);
      A.acOptions({ mid: b('#isMid'), autocorrect: b('#isCorr'), times: Math.max(2, parseInt(q(c, '#isTimes').value, 10) || 3), synonyms: b('#isSyn'), content: b('#isCont') });
      A.closeDialog();
    };
  };

  // ---------------------------------------------------------------- ZOOM with Center / Dynamic / Object / Scale and real time
  C.ZOOM = async (c) => {
    const kws = ['All', 'Center', 'Dynamic', 'Extents', 'Previous', 'Scale', 'Window', 'Object'];
    const v = await c.point('Specify corner of window, enter a scale factor (nX or nXP), or <real time>', { keywords: kws, numbers: true, nosnap: true, default: '__rt', pattern: /^[\d.]+(?:\s*[:/]\s*[\d.]+)?\s*xp?$/i });
    if (v === null || v === undefined) return;
    if (v === '__rt') { await A.realtimeZoom(c); return; }
    if (v && v.text) { const t = String(v.text).trim(); if (/xp$/i.test(t)) c.zoom({ xp: t }); else { const k = parseFloat(t); if (k > 0) A.zoomRel(k); } return; }
    if (typeof v === 'number') { if (v > 0) c.zoom({ factor: v }); else c.msg('Scale factor must be positive.'); return; }
    if (v === 'Extents') { c.zoom({ extents: true }); return; }
    if (v === 'All') { c.zoom({ all: true }); return; }
    if (v === 'Previous') { c.zoom({ previous: true }); return; }
    if (v === 'Center') {
      const ce = await c.point('Specify center point:', { nosnap: false }); if (!isPt(ce)) return;
      const cur = A.view.h / A.view.scale;
      const mag = await c.point(`Enter magnification or height <${fmt(cur)}>`, { numbers: true, default: cur, pattern: /^[\d.]+\s*xp?$/i, nosnap: true });
      if (mag === null || mag === undefined) return;
      let hgt = cur; if (typeof mag === 'number') hgt = mag; else if (mag && mag.text) hgt = cur / (parseFloat(mag.text) || 1);
      if (!(hgt > 0)) return;
      A.saveView(); A.view.cx = ce[0]; A.view.cy = ce[1]; A.view.scale = A.view.h / hgt; A.scheduleDraw(true); return;
    }
    if (v === 'Scale') { const s = await c.point('Enter a scale factor (nX or nXP):', { numbers: true, pattern: /^[\d.]+(?:\s*[:/]\s*[\d.]+)?\s*xp?$/i, nosnap: true }); if (typeof s === 'number' && s > 0) c.zoom({ factor: s }); else if (s && s.text) { if (/xp$/i.test(s.text)) c.zoom({ xp: s.text }); else { const k = parseFloat(s.text); if (k > 0) A.zoomRel(k); } } return; }
    if (v === 'Object') {
      const ids = await c.select('Select objects:'); if (!ids || !ids.length) return;
      let b = null; for (const id of ids) { const e = c.get(id); const q2 = e && c.bbox(e); if (q2) b = b ? [Math.min(b[0], q2[0]), Math.min(b[1], q2[1]), Math.max(b[2], q2[2]), Math.max(b[3], q2[3])] : q2.slice(); }
      if (b) c.zoom({ window: b[2] - b[0] < 1e-9 && b[3] - b[1] < 1e-9 ? [b[0] - 5, b[1] - 5, b[2] + 5, b[3] + 5] : b }); c.clearSel(); return;
    }
    if (v === 'Dynamic') { // show the extents, pick the new view's center and size
      const b = A.extents(); if (b) c.zoom({ window: [b[0], b[1], b[2], b[3]] });
      const hgt = A.view.h / A.view.scale * 0.5, wid = A.view.w / A.view.scale * 0.5;
      const ce = await c.point('Specify the center of the new view:', { nosnap: true, preview: (z) => [{ type: 'polyline', pts: [[z[0] - wid / 2, z[1] - hgt / 2], [z[0] + wid / 2, z[1] - hgt / 2], [z[0] + wid / 2, z[1] + hgt / 2], [z[0] - wid / 2, z[1] + hgt / 2]], closed: true }] });
      if (!isPt(ce)) return;
      const cor = await c.point('Specify a corner to size it (Enter keeps the box):', { nosnap: true, default: null, base: ce });
      const hw = isPt(cor) ? Math.abs(cor[0] - ce[0]) : wid / 2, hh = isPt(cor) ? Math.abs(cor[1] - ce[1]) : hgt / 2;
      c.zoom({ window: [ce[0] - hw, ce[1] - hh, ce[0] + hw, ce[1] + hh] }); return;
    }
    let a = v;
    if (v === 'Window') { a = await c.point('Specify first corner:', { nosnap: true }); if (!isPt(a)) return; }
    if (!isPt(a)) return;
    const b = await c.point('Specify opposite corner', { nosnap: true, rubber: false, preview: (z) => [{ type: 'polyline', pts: [a, [z[0], a[1]], z, [a[0], z[1]]], closed: true }] });
    if (!isPt(b)) return;
    if (Math.abs(b[0] - a[0]) < 1e-12 && Math.abs(b[1] - a[1]) < 1e-12) return;
    c.zoom({ window: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])] });
  };

  // ---------------------------------------------------------------- MATCHPROP Settings dialog
  A.matchpropSettings = () => new Promise((res) => {
    const bits = A.getVar('MATCHPROPSET') | 0;
    const L = [['Color', 1], ['Layer', 2], ['Linetype', 4], ['Linetype Scale', 8], ['Lineweight', 16], ['Transparency', 32], ['Text', 64], ['Dimension', 128], ['Hatch', 256], ['Polyline', 512], ['Viewport', 1024], ['Table', 2048], ['Multileader', 4096]];
    const c = wire(A.openDialog(`${head('Property Settings')}<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:2px 14px">${L.map(([n, b]) => `<label class="chk"><input type="checkbox" data-b="${b}"${bits & b ? ' checked' : ''}> ${n}</label>`).join('')}</div>
      <div class="row"><span class="spacer"></span><button class="btn primary" id="mpOk">OK</button><button class="btn" data-x>Cancel</button></div>`));
    c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = () => { A.closeDialog(); res(); }));
    q(c, '#mpOk').onclick = () => { let v = 0; c.querySelectorAll('[data-b]').forEach((b) => { if (b.checked) v |= +b.dataset.b; }); A.setVar('MATCHPROPSET', v); A.closeDialog(); res(); };
    setTimeout(res, 0); // the prompt goes on at once; the dialog changes the settings when closed
  });


  // ---------------------------------------------------------------- HATCH: HPLAYER, HPBACKGROUNDCOLOR, HPORIGIN for new hatches
  { const h0 = CMDS.HATCH; CMDS.HATCH = (c) => { const c2 = Object.create(c); c2.add = (e) => {
      if (!e || e.type !== 'hatch') return c.add(e);
      const n = { ...e }, hl = String(A.getVar('HPLAYER') || '.').trim(), bg = String(A.getVar('HPBACKGROUNDCOLOR') || '.').trim(), org = A.getVar('HPORIGIN');
      if (hl && hl !== '.') { if (!c.doc.layers.some((l) => l.name === hl)) c.editDoc((d) => { d.layers = [...d.layers, { name: hl, color: 7, visible: true, locked: false }]; }); n.layer = hl; }
      const bn = parseInt(bg, 10); if (bn >= 1 && bn <= 255) n.bg = bn;
      if (n.origin == null && Array.isArray(org) && (org[0] || org[1])) n.origin = org.slice();
      return c.add(n);
    }; return h0(c2); }; }
  // ---------------------------------------------------------------- CMDDIA 0: PLOT on the command line; FILEDIA 0: OPEN asks for a name
  { const pl0 = C.PLOT; if (pl0) C.PLOT = (c) => (A.getVar('CMDDIA') === 0 && C['-PLOT'] ? C['-PLOT'](c) : pl0(c)); }
  return { arrayItems, TEMPLATES, passes };
}
