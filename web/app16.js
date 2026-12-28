// 2DCAD — round 16 screens (GAPS.md sections 12-27): annotative scaling, DIMLAYER / Defpoints, multifunction grip menus,
// the hot-grip right-click menu, contextual ribbon tabs (Hatch Editor, Array, Table Cell), Annotation Scaling actions,
// rollover tips and the dialogs that go with the round 16 commands. app.js calls install(A) once.
import * as G from './geom.js';
import * as AN from './annot.js';
import * as HT from './hatch.js';
import * as X from './r16lib.js';
import { RENDER, View, drawEnt, isVisible } from './render.js';
import { CMDS } from './commands.js';
import { install2 } from './app16b.js';
import * as LT from './linetype.js';
import * as PL from './patlib.js';
import * as TB from './table.js';

const isPt = (v) => Array.isArray(v) && typeof v[0] === 'number';

export function install(A) {
  const { esc, h } = A;
  const q = (root, s) => root.querySelector(s);
  const head = (t) => `<div class="card-head"><span>${esc(t)}</span><button class="mini" data-x>×</button></div>`;
  const wire = (c) => { c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = A.closeDialog)); return c; };
  const C = A.APPCMDS;
  const doc = () => A.doc;
  const later = (f) => setTimeout(f, 0);

  // ---------------------------------------------------------------- new objects: DIMLAYER, Defpoints, annotative styles
  const ratio = (n) => X.scaleRatio(n || '1:1') || 1;
  const curScale = () => doc().cannoscale || '1:1';
  function annoStyle(n) {
    const d = doc();
    try {
      if (n.type === 'text' || n.type === 'mtext' || n.type === 'attdef') return X.isAnnoStyle(AN.textStyleOf(d, n.style || d.ctextstyle));
      if (n.type === 'dim') return X.isAnnoStyle(AN.dimStyleOf(d, n));
      if (n.type === 'mleader') { const ms = (d.mleaderStyles || {})[n.mstyle || d.cmleaderstyle || 'Standard']; return X.isAnnoStyle(ms); }
      if (n.type === 'hatch') return A.getVar('HPANNOTATIVE') === 1;
      if (n.type === 'insert') return X.isAnnoStyle((d.blocks || {})[n.block]);
    } catch { /* */ }
    return false;
  }
  function ensureLayer(name, props = {}) {
    const d = doc(); if (d.layers.some((l) => l.name.toLowerCase() === name.toLowerCase())) return d.layers.find((l) => l.name.toLowerCase() === name.toLowerCase()).name;
    d.layers.push({ name, color: 7, visible: true, locked: false, ...props }); later(() => A.refreshLayers()); return name;
  }
  function onNew(n) {
    if (n.type === 'dim') {
      const dl = String(A.getVar('DIMLAYER') ?? '.').trim();
      if (dl && dl !== '.' && !/^use current$/i.test(dl) && n.layer === doc().current) n = { ...n, layer: ensureLayer(dl) };
      ensureLayer('Defpoints', { plot: false });
    }
    if (X.ANNO_TYPES.has(n.type) && !n.anno && !doc()._bedit && annoStyle(n)) {
      const cs = curScale();
      n = { ...X.annoAt(n, 1 / ratio(cs), doc()), anno: true, ascales: [cs], at: cs };
    }
    return n;
  }

  // ---------------------------------------------------------------- annotation scale (CANNOSCALE), ANNOAUTOSCALE, ANNOALLVISIBLE
  /** Make `name` the current annotation scale: annotative objects that support it change to its size. */
  function setAnnoScale(name) {
    if (!(X.scaleRatio(name) > 0)) throw new Error(`"${name}" is not a scale (use 1:50, 2:1 …).`);
    const nm = X.SCALES.find(([s]) => s === name) ? name : X.scaleName(X.scaleRatio(name));
    const auto = A.getVar('ANNOAUTOSCALE') > 0;
    A.editDoc((d) => {
      const fix = (list) => (list || []).map((e) => {
        if (!e || !e.anno) return e;
        let o = e; if (auto && !X.supportsScale(o, nm)) o = X.editScales(o, nm, true);
        if (!X.supportsScale(o, nm)) return o;
        const k = ratio(o.at) / ratio(nm); return Math.abs(k - 1) < 1e-12 ? { ...o, at: nm } : { ...X.annoAt(o, k, d), at: nm };
      });
      d.ents = fix(d.ents);
      if (nm === '1:1') delete d.cannoscale; else d.cannoscale = nm;
    });
    syncRender(); A.refreshChips(); A.scheduleDraw(true);
  }
  function syncRender() { RENDER.annoName = curScale(); RENDER.annoAll = A.getVar('ANNOALLVISIBLE') !== 0; }
  /** Viewports: an annotative object shows at the viewport's own scale. */
  RENDER.annoFix = (e, vpScale) => {
    if (!e.anno) return e;
    if (vpScale > 0) { const nm = X.scaleName(vpScale); if (!RENDER.annoAll && !X.supportsScale(e, nm)) return null; const k = ratio(e.at) / vpScale; return Math.abs(k - 1) < 1e-9 ? e : X.annoAt(e, k, doc()); }
    return !RENDER.annoAll && !X.supportsScale(e, RENDER.annoName || '1:1') ? null : e;
  };
  syncRender();

  // ---------------------------------------------------------------- multifunction grip menus (hover a grip)
  let hov = null, hovT = 0, hovMenu = false;
  function gripHover(g, s, ev) {
    if (!g) { hov = null; clearTimeout(hovT); return; }
    if (hov && hov.id === g.id && hov.kind === g.kind && hov.i === g.i) return;
    hov = g; clearTimeout(hovT); hovMenu = false;
    if (!((A.getVar('GRIPMULTIFUNCTIONAL') ?? 3) & 2)) return; // GRIPMULTIFUNCTIONAL bit 2: menus on hovered grips
    hovT = setTimeout(() => { if (hov !== g || A.running || (ev && ev.buttons)) return; const items = gripMenu(g); if (items.length) { hovMenu = true; A.popupMenu(s[0] + 12, s[1] + 12, items); } }, 650);
  }
  const ent = (id) => A.selEnts().find((e) => e.id === id) || (doc().ents || []).find((e) => e.id === id);
  const upd = (e) => A.editDoc((d) => { const i = d.ents.findIndex((x) => x.id === e.id); if (i >= 0) d.ents[i] = e; });
  const gripAs = (g, kw) => { A.startGripAt && A.startGripAt(g, kw); };
  function gripMenu(g) {
    const e = ent(g.id); if (!e) return [];
    const stretch = { label: 'Stretch', run: () => gripAs(g) };
    if (e.type === 'dim') {
      if (g.kind === 'tp') return [stretch,
        { label: 'Move with Dim Line', run: () => upd({ ...e, tmove: undefined }) },
        { label: 'Move Text Only', run: () => { upd({ ...e, tmove: 'only' }); gripAs(g); } },
        { label: 'Move with Leader', run: () => { upd({ ...e, tmove: 'leader' }); gripAs(g); } },
        { label: 'Above Dim Line', run: () => upd({ ...e, ov: { ...(e.ov || {}), textPos: 'above' } }) },
        { label: 'Center Vertically', run: () => upd({ ...e, ov: { ...(e.ov || {}), textPos: 'centered' } }) },
        { label: 'Reset Text Position', run: () => { const n = { ...e }; delete n.tp; delete n.tmove; upd(n); } }];
      const flip = (i) => ({ label: 'Flip Arrow', run: () => { const f = [...(e.flip || [false, false])]; f[i] = !f[i]; upd({ ...e, flip: f.some(Boolean) ? f : undefined }); } });
      const chain = [{ label: 'Continue Dimension', run: () => { A.selectIds([e.id]); A.runCommand('DIMCONTINUE'); } }, { label: 'Baseline Dimension', run: () => { A.selectIds([e.id]); A.runCommand('DIMBASELINE'); } }];
      if (g.kind === 'p3') return [stretch, ...chain, flip(0), flip(1)];
      if (g.kind === 'p1' || g.kind === 'p2') return [stretch, ...chain, flip(g.kind === 'p1' ? 0 : 1)];
      return [];
    }
    if (e.type === 'hatch' && g.kind === 'hcen') return [stretch,
      { label: 'Origin Point', run: () => A.startRun('HATCHORIGIN', async (c) => { const p = await c.point('Specify new hatch origin:'); if (isPt(p)) c.update({ ...c.get(e.id), origin: p.slice(0, 2) }); }) },
      { label: 'Hatch Angle', run: () => A.startRun('HATCHANGLE', async (c) => { const a = await c.angle(`Specify hatch angle <${((e.angle || 0) * 180 / Math.PI).toFixed(0)}>:`, { base: g.pt, default: e.angle || 0 }); if (typeof a === 'number') c.update({ ...c.get(e.id), angle: a }); }) },
      { label: 'Hatch Scale', run: () => A.startRun('HATCHSCALE', async (c) => { const v = await c.dist(`Specify hatch scale <${e.scale ?? 1}>`, { default: e.scale ?? 1 }); if (typeof v === 'number' && v > 0) c.update({ ...c.get(e.id), scale: v }); }) }];
    if (e.type === 'polyline' && (g.kind === 'vert' || g.kind === 'smid')) {
      const pts = e.pts || [];
      if (g.kind === 'vert') return [stretch,
        { label: 'Add Vertex', run: () => A.startRun('ADDVERTEX', async (c) => { const p = await c.point('Specify new vertex point:', { base: g.pt }); if (!isPt(p)) return; const P = pts.map((x) => x.slice()); P.splice(g.i + 1, 0, [p[0], p[1]]); c.update({ ...c.get(e.id), pts: P }); }) },
        { label: 'Remove Vertex', disabled: pts.length <= 2, run: () => { const P = pts.map((x) => x.slice()); P.splice(g.i, 1); upd({ ...e, pts: P }); } }];
      return [stretch,
        { label: 'Add Vertex', run: () => A.startRun('ADDVERTEX', async (c) => { const p = await c.point('Specify new vertex point:', { base: g.pt }); if (!isPt(p)) return; const P = pts.map((x) => x.slice()); P.splice(g.i + 1, 0, [p[0], p[1]]); c.update({ ...c.get(e.id), pts: P }); }) },
        { label: 'Convert to Arc', run: () => { const P = pts.map((x) => x.slice()); P[g.i][2] = P[g.i][2] ? 0 : 0.414214; upd({ ...e, pts: P }); } }];
    }
    if (e.type === 'arc' && g.kind === 'mid') return [stretch, { label: 'Radius', run: () => gripAs({ ...g, kind: 'arcrad', c: [e.cx, e.cy] }) }]; // keep the center and the angles, change the radius
    return [];
  }

  // ---------------------------------------------------------------- right-click on a hot grip
  function hotGripItems() {
    const ans = (k) => () => A.resolve(k);
    return [{ label: 'Enter', run: ans('eXit') }, '-',
      { label: 'Move', run: ans('MOve') }, { label: 'Mirror', run: ans('MIrror') }, { label: 'Rotate', run: ans('ROtate') }, { label: 'Scale', run: ans('SCale') }, { label: 'Stretch', run: ans('STretch') }, '-',
      { label: 'Base Point', run: ans('Base point') }, { label: 'Copy', run: ans('Copy') }, { label: 'Reference', run: ans('Reference') }, { label: 'Undo', run: ans('Undo') }, '-',
      { label: 'Properties…', run: () => A.runCommand('PROPERTIES') }, { label: 'Exit', run: ans('eXit') }];
  }

  // ---------------------------------------------------------------- contextual ribbon tabs for the selection
  let ctxTab = null;
  function selChanged() {
    const rb = A.ribbon && A.ribbon(); if (!rb) return;
    const s = A.selEnts();
    const want = s.length === 1 && !A.running ? (s[0].type === 'hatch' ? 'Hatch Editor' : s[0].type === 'table' ? 'Table Cell' : s[0].type === 'insert' && /^\*AR/i.test(s[0].block || '') ? 'Array' : null) : null;
    if (want === ctxTab) { if (want) fillCtx(want, s[0]); return; }
    if (ctxTab) rb.setTabVisible(ctxTab, false);
    ctxTab = want; if (want) { rb.setTabVisible(want, true); fillCtx(want, s[0]); }
  }
  const W = () => A.rbw || {};
  const num = (el, label, val, set, step = 'any') => { if (!el) return; el.innerHTML = ''; const i = h('input', { type: 'number', step, value: val, style: 'width:64px' }); i.onkeydown = (ev) => ev.stopPropagation(); i.onchange = () => set(parseFloat(i.value)); el.append(h('span', { class: 'rbl' }, label), i); };
  function fillCtx(tab, e) {
    const w = W(), set = (patch) => { upd({ ...e, ...patch }); };
    if (tab === 'Hatch Editor') {
      if (w.hePattern) { w.hePattern.innerHTML = ''; const s = h('select', { title: 'Pattern' }); for (const n of HT.patternNames(doc())) { const o = h('option', { value: n }, n); if (n === e.pattern) o.selected = true; s.appendChild(o); } s.onchange = () => set({ pattern: s.value }); w.hePattern.append(s); }
      num(w.heScale, 'Scale', e.scale ?? 1, (v) => { if (v > 0) set({ scale: v }); });
      num(w.heAngle, 'Angle', +(((e.angle || 0) * 180) / Math.PI).toFixed(2), (v) => { if (isFinite(v)) set({ angle: (v * Math.PI) / 180 }); });
      num(w.heTransp, 'Transparency', e.transp || 0, (v) => { if (v >= 0 && v <= 90) set({ transp: v || undefined }); }, '1');
      for (const [k, key, lab] of [['heColor', 'color', 'Color'], ['heBg', 'bg', 'Background']]) {
        if (!w[k]) continue; w[k].innerHTML = '';
        const cur = key === 'color' ? e.color ?? 256 : e.bg;
        const b = h('button', { class: 'btn', title: lab }, `${lab}: ${cur == null ? 'None' : cur === 256 ? 'ByLayer' : cur}`);
        b.onclick = () => A.openColorPicker(b, cur ?? 256, key === 'color', (c2) => set({ [key]: key === 'bg' && (c2 === 256 || c2 === 0) ? undefined : c2 }));
        w[k].append(b);
      }
      A.toggles.heAssoc = !!e.assoc; A.toggles.heAnno = !!e.anno; A.refreshChips();
    }
    if (tab === 'Array') {
      const p = ((doc().blocks || {})[e.block] || {}).array || e.arr || e.array || {};
      if (w.arCount) w.arCount.textContent = `Items: ${p.cols ?? p.n ?? '?'}${p.rows ? ` × ${p.rows}` : ''}`;
      if (w.arSpacing) w.arSpacing.textContent = p.dx != null ? `Spacing: ${+(+p.dx).toFixed(4)}${p.dy != null ? ` / ${+(+p.dy).toFixed(4)}` : ''}` : '';
    }
  }
  const closeCtx = () => { A.clearSel(); };
  /** Table Cell tab: pick a cell of the selected table, then insert / delete its row or column. */
  const tableCmd = (op) => () => {
    const e = A.selEnts().find((x) => x.type === 'table'); if (!e) return;
    A.startRun('TABLECELL', async (c) => {
      const p = await c.point('Select a table cell:'); if (!isPt(p)) return;
      const t = c.get(e.id) || e, rc = TB.cellAt(t, p), cell = rc && { r: rc[0], c: rc[1] }; if (!cell) { c.msg('That point is outside the table.'); return; }
      const n = op === 'ra' ? TB.insertRow(t, cell.r, false) : op === 'rb' ? TB.insertRow(t, cell.r, true) : op === 'rd' ? TB.deleteRow(t, cell.r) : op === 'cl' ? TB.insertCol(t, cell.c, false) : op === 'cr' ? TB.insertCol(t, cell.c, true) : TB.deleteCol(t, cell.c);
      if (n) c.update({ ...n, id: e.id });
    });
  };
  Object.assign(A.UI_ACTS || {}, {
    heOrigin: () => { const e = A.selEnts().find((x) => x.type === 'hatch'); if (!e) return; A.startRun('HATCHORIGIN', async (c) => { const p = await c.point('Specify new hatch origin:'); if (isPt(p)) c.update({ ...c.get(e.id), origin: p.slice(0, 2) }); }); },
    heAssoc: () => { const e = A.selEnts().find((x) => x.type === 'hatch'); if (e) upd({ ...e, assoc: !e.assoc || undefined }); },
    heAnno: () => { const e = A.selEnts().find((x) => x.type === 'hatch'); if (!e) return; upd(e.anno ? { ...e, anno: undefined, ascales: undefined, at: undefined } : { ...e, anno: true, ascales: [curScale()], at: curScale() }); },
    heClose: closeCtx, arClose: closeCtx, tcClose: closeCtx,
    tcRowAbove: tableCmd('ra'), tcRowBelow: tableCmd('rb'), tcRowDel: tableCmd('rd'), tcColLeft: tableCmd('cl'), tcColRight: tableCmd('cr'), tcColDel: tableCmd('cd'),
    annoAddCur: () => annoEditSel(true), annoDelCur: () => annoEditSel(false),
    annoSync: () => A.echo('Every scale of an annotative object shares one position here, so they are already in step.'),
  });
  function annoEditSel(add) {
    const s = A.selEnts().filter((e) => e.anno); if (!s.length) { A.echo('Select annotative objects first.'); return; }
    const nm = curScale();
    A.editDoc((d) => { d.ents = d.ents.map((e) => (s.some((x) => x.id === e.id) ? X.editScales(e, nm, add) : e)); });
    A.echo(`${s.length} object(s) ${add ? 'now support' : 'no longer support'} ${nm}.`);
  }

  // ---------------------------------------------------------------- rollover tips (ROLLOVERTIPS)
  let tipEl = null, tipT = 0, tipId = null;
  function hover(id, s) {
    if (id === tipId) { if (tipEl && !tipEl.hidden && s) { tipEl.style.left = `${s[0] + 18}px`; tipEl.style.top = `${s[1] + 20}px`; } return; }
    tipId = id; clearTimeout(tipT); if (tipEl) tipEl.hidden = true;
    if (!id || A.getVar('ROLLOVERTIPS') === 0 || A.running) return;
    tipT = setTimeout(() => {
      const e = (doc().ents || []).find((x) => x.id === id); if (!e || tipId !== id) return;
      if (!tipEl) { tipEl = h('div', { class: 'rollover-tip' }); tipEl.style.cssText = 'position:absolute;z-index:40;pointer-events:none;background:#2b333d;color:#e6edf3;border:1px solid #4a5563;border-radius:3px;padding:4px 7px;font-size:11px;line-height:1.45;white-space:pre'; (A.canvasWrap || document.body).appendChild(tipEl); }
      tipEl.textContent = X.rolloverLines(e, doc()).join('\n'); tipEl.style.left = `${s[0] + 18}px`; tipEl.style.top = `${s[1] + 20}px`; tipEl.hidden = false;
    }, 700);
  }

  // ---------------------------------------------------------------- user .lin / .pat files
  LT.IO.pickFile = (acc) => A.pickFile(acc);
  async function loadPat() {
    const f = await A.pickFile('.pat,text/plain'); if (!f) return;
    const got = PL.parsePat(f.text), ns = Object.keys(got); if (!ns.length) { A.echo(`No hatch patterns found in ${f.name}.`, 'err'); return; }
    A.editDoc((d) => { d.hatchPatterns = { ...(d.hatchPatterns || {}), ...got }; });
    A.echo(`${ns.length} hatch pattern(s) loaded from ${f.name}: ${ns.slice(0, 8).join(', ')}${ns.length > 8 ? ' …' : ''}.`);
  }
  Object.assign(A.UI_ACTS || {}, { patLoad: loadPat });
  C.PATLOAD = () => loadPat();

  // ---------------------------------------------------------------- HPSEPARATE: one hatch per outer area
  /** Split a hatch's loops into one hatch per outermost loop, each with the islands inside it. */
  function splitHatch(e) {
    const L = e.loops || []; if (L.length < 2) return [e];
    const inside = (a, b) => HT.pointInLoops([b], a[0]); // a's first point inside loop b
    const depth = L.map((a, i) => L.filter((b, j) => j !== i && inside(a, b)).length);
    const outers = L.map((a, i) => i).filter((i) => depth[i] === 0);
    if (outers.length < 2) return [e];
    return outers.map((o) => ({ ...e, loops: [L[o], ...L.filter((a, j) => j !== o && depth[j] > 0 && inside(a, L[o]))] }));
  }
  { const h0 = CMDS.HATCH; CMDS.HATCH = (c) => { const c2 = Object.create(c); c2.add = (e) => {
      if (!e || e.type !== 'hatch' || A.getVar('HPSEPARATE') !== 1) return c.add(e);
      const parts = splitHatch(e); let r = null; for (const p of parts) r = c.add(p); if (parts.length > 1) c.msg(`${parts.length} separate hatches made.`); return r;
    }; return h0(c2); }; }
  Object.assign(A.UI_ACTS || {}, { hcSeparate: () => { const v = A.getVar('HPSEPARATE') === 1 ? 0 : 1; A.setVar('HPSEPARATE', v); A.toggles.hcSeparate = !!v; A.refreshChips(); A.echo(v ? 'New hatches: one per area (HPSEPARATE 1).' : 'New hatches: one for all areas (HPSEPARATE 0).'); } });
  A.toggles.hcSeparate = A.getVar('HPSEPARATE') === 1; A.toggles.hcAnno = A.getVar('HPANNOTATIVE') === 1;
  A.UI_ACTS.hcAnno = () => { const v = A.getVar('HPANNOTATIVE') === 1 ? 0 : 1; A.setVar('HPANNOTATIVE', v); A.toggles.hcAnno = !!v; A.refreshChips(); };

  // ---------------------------------------------------------------- drawing tab hover: model thumbnail and the layouts
  let tabPop = null, tabT = 0;
  function tabPreview(i, el, on) {
    clearTimeout(tabT); if (!on && tabPop && tabPop.matches && tabPop.matches(':hover')) { tabPop.onmouseleave = () => tabPreview(i, null, false); return; }
    if (tabPop) { tabPop.remove(); tabPop = null; }
    if (!on || !el || !el.getBoundingClientRect) return;
    tabT = setTimeout(() => {
      const d = A.tabDoc ? A.tabDoc(i) : null; if (!d) return;
      const r = el.getBoundingClientRect();
      tabPop = h('div', { class: 'tab-preview' }); tabPop.style.cssText = `position:fixed;left:${Math.round(r.left)}px;top:${Math.round(r.bottom + 4)}px;z-index:60;background:#232a32;border:1px solid #4a5563;border-radius:6px;padding:6px;display:flex;gap:6px;box-shadow:0 6px 18px rgba(0,0,0,.45)`;
      const thumb = (label, ents) => {
        const box = h('div'); box.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:3px;font-size:11px;color:#cfd8e3;cursor:pointer';
        const cv = h('canvas', { width: '160', height: '110' }); cv.style.cssText = 'background:#1b2128;border:1px solid #3a4450';
        try {
          const ctx = cv.getContext('2d'), v = new View(); v.w = 160; v.h = 110;
          let bb = null; const list = (ents || []).filter(Boolean).slice(0, 4000);
          for (const e of list) { let b; try { b = G.bbox(e, d); } catch { b = null; } if (b && isFinite(b[0])) bb = bb ? [Math.min(bb[0], b[0]), Math.min(bb[1], b[1]), Math.max(bb[2], b[2]), Math.max(bb[3], b[3])] : b.slice(); }
          if (bb) { v.fit(bb); for (const e of list) { if (!isVisible(d, e)) continue; try { drawEnt(ctx, v, e, d); } catch { /* */ } } }
        } catch { /* */ }
        box.append(cv, h('span', {}, label)); return box;
      };
      const model = Array.isArray(d._model) ? d._model : d.ents;
      const mb = thumb('Model', model); mb.onclick = () => { A.closePreview && A.closePreview(); A.activateTab && A.activateTab(i, 'Model'); tabPreview(0, null, false); }; tabPop.appendChild(mb);
      for (const L of (d.layouts || []).slice(0, 4)) { const lb = thumb(L.name, L.ents === null ? d.ents : L.ents || []); lb.onclick = () => { A.activateTab && A.activateTab(i, L.name); tabPreview(0, null, false); }; tabPop.appendChild(lb); }
      document.body.appendChild(tabPop);
    }, 450);
  }

  // ---------------------------------------------------------------- CANNOSCALE typed at the prompt
  C.CANNOSCALE = async (c) => { const v = await c.string(`Enter new value for CANNOSCALE <"${curScale()}">:`, { default: curScale() }); if (v == null || v === '') return; try { setAnnoScale(String(v).trim()); } catch (err) { c.msg(err.message); } };

  const B = install2(A);
  return { ...B, tabPreview, onNew, gripHover, gripMenu, hotGripItems, selChanged, hover, setAnnoScale, syncRender, get hovMenu() { return hovMenu; } };
}
