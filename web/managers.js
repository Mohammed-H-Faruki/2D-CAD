// 2DCAD — palettes and managers: Properties (sections, *VARIES*, type filter, Quick Select), Layer Properties
// Manager and the layer tools, block editor, block attributes, write block, external references and the
// Blocks palette. app.js calls install(host) once and hands over the pieces of the app these need.
import * as G from './geom.js';
import * as P from './cmdparse.js';
import * as PM from './propmodel.js';
import * as LF from './layfilter.js';
import * as BE from './blockedit.js';
import { drawEnt, View } from './render.js';
import { LINEWEIGHTS, lwLabel } from './linetype.js';
import * as LX from './r16lib.js';
import { INSERT_FILE } from './commands.js';

let H = null; // host
const st = { lmNode: 'all', lmInvert: false, type: 'all', vi: 0, selKey: '', collapsed: new Set(), lmSort: ['name', false], lmFilter: '', lmSel: new Set(), lmAnchor: null, xrSel: null, nextFile: null };
const pals = {};
const fmt = (n) => (typeof n === 'number' ? (isFinite(n) ? P.fmt(n, 4) : '') : String(n ?? ''));
const stop = (el) => { el.onkeydown = (ev) => ev.stopPropagation(); return el; };
const el = (tag, attrs, text) => { const e = H.h(tag, attrs || {}); if (text != null) e.textContent = text; return e; };
const clearEl = (e) => { e.innerHTML = ''; if (Array.isArray(e.childNodes)) e.childNodes.splice(0); };
const doc = () => H.doc;

// ------------------------------------------------------------------ palettes
// They open floating where they always did; the dock manager (docks.js) lets each one be docked left or
// right, auto-hidden, resized and moved, and remembers that between sessions.
const docks = () => (H && H.docks ? H.docks() : null);
function palette(id, title, { w = 520, x = 120, y = 120, onClose, side = 'float' } = {}) {
  const D = docks();
  if (D) { const p = D.create(id, { title, side, w, x, y, onClose }); pals[id] = p; return p; }
  if (pals[id]) { pals[id].hidden = false; pals[id].classList.add('open'); return pals[id]; }
  // no dock manager (should not happen in the app): a plain floating box
  const p = el('div', { class: 'pal floating', id });
  p.style.left = `${x}px`; p.style.top = `${y}px`; p.style.width = `${w}px`;
  const head = el('div', { class: 'pal-head' });
  const x1 = el('button', { class: 'mini', title: 'Close' }); x1.innerHTML = H.ICONS.close;
  x1.onclick = () => { closePalette(id); if (onClose) onClose(); };
  head.append(el('span', { class: 'pal-title' }, title), x1);
  const body = el('div', { class: 'pal-body' });
  p.append(head, body); p._body = body;
  document.body.appendChild(p);
  pals[id] = p;
  return p;
}
function closePalette(id) { const D = docks(); if (D && D.has(id)) D.show(id, false); else { const p = pals[id]; if (p) { p.hidden = true; p.classList.remove('open'); } } H.focus(); }
const isOpen = (id) => { const D = docks(); if (D && D.has(id)) return D.isOpen(id); return !!(pals[id] && !pals[id].hidden); };

// ------------------------------------------------------------------ properties palette
function selKey(ents) { return ents.map((e) => e.id).join(','); }
/** Fill the palette's top bar (type dropdown, Quick Select, Select Objects). */
function renderPropsBar(ents) {
  const bar = H.$('#propsBar'); if (!bar) return;
  clearEl(bar);
  const ts = stop(el('select', { class: 'pp-type', title: 'Objects shown below' }));
  if (!ents.length) { const o = el('option', { value: 'none' }, 'No selection'); ts.appendChild(o); ts.disabled = true; }
  else {
    const groups = PM.typeGroups(ents);
    for (const g of groups) { const o = el('option', { value: g.key }, groups.length === 1 && g.n === 1 ? PM.TYPE_NAMES[g.key] || g.key : g.label); if (g.key === st.type) o.selected = true; ts.appendChild(o); }
    ts.value = st.type;
    if (ts.selectedIndex < 0 && ts.options && ts.options.length) ts.selectedIndex = 0;
    ts.onchange = () => { st.type = ts.value; st.vi = 0; H.schedulePanels(); };
  }
  const qs = el('button', { class: 'mini', title: 'Quick Select (QSELECT): build a selection by object type and property' }); qs.innerHTML = H.ICONS.QSELECT;
  qs.onclick = () => H.runCommand('QSELECT');
  const so = el('button', { class: 'mini', title: 'Select Objects: pick objects to show here' }); so.innerHTML = H.ICONS.SELOBJ;
  so.onclick = () => H.runCommand('PROPSELECT');
  const pa = el('button', { class: 'mini', title: 'PICKADD: picks add to the selection (+) or replace it (1); click to switch' });
  const paSet = () => { const on = (H.getVar('PICKADD') ?? 2) !== 0; pa.textContent = on ? '+' : '1'; pa.classList.toggle('on', !on); };
  pa.onclick = () => { H.setVar('PICKADD', (H.getVar('PICKADD') ?? 2) !== 0 ? 0 : 2); paSet(); }; paSet();
  bar.append(ts, pa, so, qs);
}
function groupEnts(ents) {
  const k = selKey(ents);
  if (k !== st.selKey) { st.selKey = k; st.vi = 0; const g = PM.typeGroups(ents); st.type = g[0] ? g[0].key : 'all'; }
  if (!PM.typeGroups(ents).some((g) => g.key === st.type)) st.type = PM.typeGroups(ents)[0]?.key || 'all';
  return st.type === 'all' ? ents : ents.filter((e) => e.type === st.type);
}
/** Apply a palette edit (also used by tests): key = field key or label. Returns how many objects changed. */
function editProp(key, value) {
  const ents = H.selEnts(); if (!ents.length) return 0;
  const list = groupEnts(ents);
  if (/^vi$|^current vertex$/i.test(key)) { st.vi = Math.max(0, (+value || 1) - 1); H.schedulePanels(); return 0; }
  const b0 = doc().blocks; // dynamic block edits write new per-insert blocks (a new object): undo must see the old one
  const out = PM.applyProp(list, key, value, doc(), { vi: st.vi });
  const n = out.filter(Boolean).length;
  const b1 = doc().blocks;
  if (!n) { doc().blocks = b0; H.echo('That value is not valid here.', 'err'); H.schedulePanels(); return 0; }
  doc().blocks = b0; H.pushUndo(); doc().blocks = b1;
  if (b1 !== b0) H.resetCaches();
  const d = doc();
  out.forEach((ne, i) => { if (!ne) return; const j = d.ents.findIndex((x) => x.id === list[i].id); if (j >= 0) d.ents[j] = ne; });
  H.changed();
  return n;
}
function propFields() {
  const ents = H.selEnts(); if (!ents.length) return [];
  return PM.propSections(groupEnts(ents), doc(), { vi: st.vi });
}
function fieldEditor(fd, apply) {
  const V = fd.value === PM.VARIES;
  const d = doc();
  switch (fd.kind) {
    case 'ro': {
      const s = el('span', { class: 'pp-ro' });
      s.textContent = V ? PM.VARIES : fd.str ? String(fd.value ?? '') : (fd.ang || fd.key === 'sweep') ? `${P.fmt(PM.toDeg(fd.value), 3)}°` : fmt(fd.value);
      return s;
    }
    case 'num': case 'ang': {
      const i = stop(el('input', { type: 'text', class: 'pp-num', placeholder: V ? PM.VARIES : '' }));
      i.value = V ? '' : fd.kind === 'ang' ? P.fmt(PM.toDeg(fd.value), 4) : fmt(fd.value);
      i.onchange = () => { const v = String(i.value).trim(); if (v !== '') apply(v); };
      return i;
    }
    case 'text': {
      const i = stop(el('input', { type: 'text', placeholder: V ? PM.VARIES : '' })); i.value = V ? '' : String(fd.value ?? '');
      i.onchange = () => apply(i.value); return i;
    }
    case 'area': {
      const t = stop(el('textarea', { rows: '3', placeholder: V ? PM.VARIES : '' })); t.value = V ? '' : String(fd.value ?? '');
      t.onchange = () => apply(t.value); return t;
    }
    case 'bool': {
      const s = stop(el('select'));
      if (V) s.appendChild(el('option', { value: '' }, PM.VARIES));
      for (const [v, n] of [['Yes', 'Yes'], ['No', 'No']]) { const o = el('option', { value: v }, n); if (!V && (fd.value ? 'Yes' : 'No') === v) o.selected = true; s.appendChild(o); }
      if (!V) s.value = fd.value ? 'Yes' : 'No';
      s.onchange = () => { if (s.value) apply(s.value === 'Yes'); }; return s;
    }
    case 'sel': {
      const s = stop(el('select'));
      const opts = fd.options || [];
      if (V) s.appendChild(el('option', { value: '' }, PM.VARIES));
      for (const v of opts.includes(fd.value) || V ? opts : [fd.value, ...opts]) { const o = el('option', { value: v }, (fd.names && fd.names[v]) || v); if (v === fd.value) o.selected = true; s.appendChild(o); }
      if (!V) s.value = fd.value;
      s.onchange = () => { if (s.value) apply(s.value); }; return s;
    }
    case 'layer': {
      const s = stop(el('select'));
      if (V) s.appendChild(el('option', { value: '' }, PM.VARIES));
      for (const L of d.layers) { const o = el('option', { value: L.name }, L.name); if (L.name === fd.value) o.selected = true; s.appendChild(o); }
      if (!V) s.value = fd.value;
      s.onchange = () => { if (s.value) apply(s.value); }; return s;
    }
    case 'color': {
      const b = el('button', { class: 'colbtn' }); const sw = el('span', { class: 'swatch' }); const lab = el('span');
      if (V) { sw.style.background = 'transparent'; lab.textContent = PM.VARIES; }
      else if (fd.value === 256) { lab.textContent = 'ByLayer'; sw.style.background = H.aciHex(7); }
      else if (fd.value === 0) { lab.textContent = 'ByBlock'; sw.style.background = '#ffffff'; }
      else { sw.style.background = H.aciHex(fd.value); lab.textContent = [, 'Red', 'Yellow', 'Green', 'Cyan', 'Blue', 'Magenta', 'White'][fd.value] || `Color ${fd.value}`; }
      b.append(sw, lab);
      b.onclick = () => H.openColorPicker(b, V ? 256 : fd.value, true, (c) => apply(c));
      return b;
    }
    case 'ltype': return H.ltSelect(V ? null : fd.value, true, (v) => apply(v));
    case 'lw': return H.lwSelect(V ? null : fd.value, true, (v) => apply(v));
    case 'transp': {
      const i = stop(el('input', { type: 'text', placeholder: V ? PM.VARIES : '', title: 'ByLayer, or 0 (opaque) to 90' }));
      i.value = V ? '' : String(fd.value);
      i.onchange = () => apply(String(i.value).trim() || 'ByLayer'); return i;
    }
    case 'vstep': {
      const w = el('span', { class: 'pp-vstep' });
      const n = fd.count || 0, cur = V ? 0 : fd.value;
      const prev = el('button', { class: 'mini', title: 'Previous vertex' }, '‹'), next = el('button', { class: 'mini', title: 'Next vertex' }, '›');
      const lab = el('span', {}, `${cur + 1} / ${n}`);
      prev.onclick = () => { st.vi = (cur - 1 + n) % Math.max(1, n); H.schedulePanels(); H.markVertex(st.vi); };
      next.onclick = () => { st.vi = (cur + 1) % Math.max(1, n); H.schedulePanels(); H.markVertex(st.vi); };
      w.append(prev, lab, next); return w;
    }
    default: return el('span', {}, String(fd.value ?? ''));
  }
}
/** The properties palette body for a non-empty selection. */
function renderProps(box, ents) {
  clearEl(box);
  const list = groupEnts(ents);
  for (const sec of PM.propSections(list, doc(), { vi: st.vi })) {
    const wrap = el('div', { class: 'pp-sec' });
    const hd = el('div', { class: `pp-sech${st.collapsed.has(sec.title) ? ' shut' : ''}` }, sec.title);
    hd.onclick = () => { if (st.collapsed.has(sec.title)) st.collapsed.delete(sec.title); else st.collapsed.add(sec.title); H.schedulePanels(); };
    wrap.appendChild(hd);
    if (!st.collapsed.has(sec.title)) {
      const tb = el('table');
      for (const fd of sec.fields) {
        const tr = el('tr'); const a = el('td', {}, fd.label); const b = el('td');
        b.appendChild(fieldEditor(fd, (v) => editProp(fd.key, v)));
        tr.append(a, b); tb.appendChild(tr);
      }
      wrap.appendChild(tb);
    }
    box.appendChild(wrap);
  }
}

// ------------------------------------------------------------------ Quick Select
function qsTypes(pool) { return [{ key: 'all', label: 'Multiple' }, ...[...new Set(pool.map((e) => e.type))].map((t) => ({ key: t, label: PM.TYPE_NAMES[t] || t }))]; }
/** Run Quick Select. crit = { scope:'drawing'|'selection', type, prop, op, value, exclude, append }. Returns the ids now selected. */
function qselectApply(crit) {
  const d = doc();
  const pool = (crit.scope === 'selection' ? H.selEnts() : d.ents).filter((e) => H.isSelectable(e));
  let ids = PM.quickSelect(pool, d, crit);
  if (crit.append) ids = [...new Set([...H.sel, ...ids])];
  H.sel.clear(); for (const id of ids) H.sel.add(id);
  H.selChanged();
  H.echo(`${ids.length} item(s) selected.`);
  return ids;
}
function qselectDialog() {
  const d = doc();
  const card = H.openDialog('');
  const hd = el('div', { class: 'card-head' }); hd.appendChild(el('span', {}, 'Quick Select'));
  card.appendChild(hd);
  const grid = el('div', { class: 'qs-grid' });
  const row = (label, ctl) => { const l = el('label'); l.appendChild(el('span', {}, label)); l.appendChild(ctl); grid.appendChild(l); return ctl; };
  const scope = row('Apply to', stop(el('select')));
  for (const [v, n] of [['drawing', 'Entire drawing'], ['selection', 'Current selection']]) scope.appendChild(el('option', { value: v }, n));
  scope.value = H.sel.size ? 'selection' : 'drawing';
  const type = row('Object type', stop(el('select')));
  const prop = row('Properties', stop(el('select', { size: '7', class: 'qs-props' })));
  const op = row('Operator', stop(el('select')));
  for (const o of PM.QS_OPS) op.appendChild(el('option', { value: o }, PM.qsOpName(o)));
  const valWrap = el('span', { class: 'qs-val' }); row('Value', valWrap);
  let valCtl = null;
  const fillTypes = () => { clearEl(type); const pool = scope.value === 'selection' ? H.selEnts() : d.ents; for (const t of qsTypes(pool)) type.appendChild(el('option', { value: t.key }, t.label)); type.value = 'all'; fillProps(); };
  const fillProps = () => { clearEl(prop); for (const p of PM.qsProps(type.value, d)) prop.appendChild(el('option', { value: p.key }, p.label)); prop.value = 'color'; fillVal(); };
  const fillVal = () => {
    clearEl(valWrap);
    const k = prop.value;
    if (k === 'layer') { valCtl = stop(el('select')); for (const L of d.layers) valCtl.appendChild(el('option', { value: L.name }, L.name)); }
    else if (k === 'color') { valCtl = stop(el('select')); for (const [v, n] of [['256', 'ByLayer'], ['0', 'ByBlock'], ['1', 'Red'], ['2', 'Yellow'], ['3', 'Green'], ['4', 'Cyan'], ['5', 'Blue'], ['6', 'Magenta'], ['7', 'White']]) valCtl.appendChild(el('option', { value: v }, n)); }
    else if (k === 'ltype') { valCtl = stop(el('select')); for (const n of ['ByLayer', 'ByBlock', ...Object.keys(d.linetypes || {})]) valCtl.appendChild(el('option', { value: n }, n)); }
    else if (k === 'lw') { valCtl = stop(el('select')); for (const v of [-1, -2, -3, ...LINEWEIGHTS]) valCtl.appendChild(el('option', { value: String(v) }, lwLabel(v))); }
    else valCtl = stop(el('input', { type: 'text' }));
    valWrap.appendChild(valCtl);
  };
  scope.onchange = fillTypes; type.onchange = fillProps; prop.onchange = fillVal;
  fillTypes();
  const how = el('div', { class: 'row2' });
  const inc = el('input', { type: 'radio', name: 'qshow', checked: 'checked' }), exc = el('input', { type: 'radio', name: 'qshow' });
  const li = el('label', { class: 'chk' }); li.append(inc, el('span', {}, 'Include in new selection set'));
  const le = el('label', { class: 'chk' }); le.append(exc, el('span', {}, 'Exclude from new selection set'));
  const ap = el('input', { type: 'checkbox' }); const la = el('label', { class: 'chk' }); la.append(ap, el('span', {}, 'Append to current selection set'));
  how.append(li, le, la);
  card.append(grid, how);
  const btns = el('div', { class: 'row' });
  const ok = el('button', { class: 'btn primary' }, 'OK'), cancel = el('button', { class: 'btn' }, 'Cancel');
  ok.onclick = () => {
    let v = valCtl ? valCtl.value : '';
    if (prop.value === 'lw' && v !== '') v = String(v);
    qselectApply({ scope: scope.value, type: type.value, prop: prop.value, op: op.value, value: v, exclude: !!exc.checked, append: !!ap.checked });
    H.closeDialog();
  };
  cancel.onclick = () => H.closeDialog();
  btns.append(cancel, ok); card.appendChild(btns);
}

// ------------------------------------------------------------------ Layer Properties Manager
const LM_COLS = [['status', 'Status'], ['name', 'Name'], ['on', 'On'], ['freeze', 'Freeze'], ['lock', 'Lock'], ['plot', 'Plot'], ['color', 'Color'], ['ltype', 'Linetype'], ['lw', 'Lineweight'], ['transp', 'Transparency'], ['pstyle', 'Plot Style'], ['newvp', 'New VP Freeze'], ['desc', 'Description']];
/** Extra columns while a layout is current: the active (or selected) viewport's own layer settings. */
const LM_VPCOLS = [['vpfrz', 'VP Freeze'], ['vpcolor', 'VP Color'], ['vpltype', 'VP Linetype'], ['vplw', 'VP Lineweight'], ['vptransp', 'VP Transparency']];
/** Filter tree: All, All Used Layers, then the drawing's own property and group filters (doc.layerFilters). */
function lmFilterTree(d) {
  const box = el('div', { class: 'lm-tree' }); box.style.cssText = 'width:150px;min-width:120px;border-right:1px solid #3a4450;padding:4px;overflow:auto;font-size:12px';
  const node = (key, label, depth = 0) => { const b = el('div', { class: `lm-node${st.lmNode === key ? ' on' : ''}` }, label); b.style.cssText = `padding:2px 4px 2px ${6 + depth * 12}px;cursor:default;${st.lmNode === key ? 'background:#2f4a66;' : ''}`; b.onclick = () => { st.lmNode = key; renderLayerMgr(); }; box.appendChild(b); return b; };
  node('all', 'All'); node('used', 'All Used Layers', 1);
  for (const f of d.layerFilters || []) { const n = node(`f:${f.name}`, `${f.layers ? '▣' : '⚲'} ${f.name}`, 1); n.ondblclick = () => { if (!f.layers && H.layerFilterDialog) H.layerFilterDialog(f); }; n.oncontextmenu = (ev) => { ev.preventDefault && ev.preventDefault(); H.pushUndo(); d.layerFilters = (d.layerFilters || []).filter((x) => x !== f); st.lmNode = 'all'; H.changed(); renderLayerMgr(); }; n.title = f.layers ? 'Group filter (right-click to delete)' : 'Property filter: double-click to edit, right-click to delete'; }
  const inv = el('label', { class: 'chk' }); const ck = el('input', { type: 'checkbox' }); ck.checked = !!st.lmInvert; ck.onchange = () => { st.lmInvert = ck.checked; renderLayerMgr(); }; inv.append(ck, el('span', {}, ' Invert filter')); inv.style.cssText = 'display:block;margin-top:8px'; box.appendChild(inv);
  return box;
}
function lmNodeFilter(d) {
  const k = st.lmNode || 'all'; if (k === 'all' && !st.lmInvert) return null;
  const f = k.startsWith('f:') ? (d.layerFilters || []).find((x) => `f:${x.name}` === k) : k;
  return new Set(LX.filterLayers(d, f || 'all', !!st.lmInvert));
}
function lmTargets(name) { return st.lmSel.has(name) && st.lmSel.size > 1 ? [...st.lmSel] : [name]; }
/** Change layers from the manager (also used by tests and commands). */
function setLayerProps(names, patch, msg) {
  const d = doc();
  const list = names.filter((n) => d.layers.some((l) => l.name === n));
  if (!list.length) return 0;
  if (patch.frozen && list.includes(d.current)) H.echo(`Cannot freeze layer "${d.current}". It is the current layer.`, 'err');
  H.pushUndo();
  LF.patchLayers(d, list, patch);
  for (const e of d.ents) if (!H.isSelectable(e)) H.sel.delete(e.id);
  H.resetCaches(); H.changed();
  if (msg) H.echo(msg);
  return list.length;
}
function lmSetCurrent(name) {
  const d = doc(); const L = d.layers.find((l) => l.name === name); if (!L) return;
  if (L.frozen) { H.echo(`Cannot set a frozen layer current. Thaw "${name}" first.`, 'err'); return; }
  if (L.xref) { H.echo('A layer of an external reference cannot be made current.', 'err'); return; }
  d.current = name; H.markDirty(); H.schedulePanels(); H.echo(`Current layer: "${name}".`);
}
function lmNewLayer() {
  const d = doc(); let i = 1; while (d.layers.some((l) => l.name === `Layer${i}`)) i++;
  const base = d.layers.find((l) => st.lmSel.size === 1 && st.lmSel.has(l.name));
  H.pushUndo();
  const nl = base ? { ...base, name: `Layer${i}` } : { name: `Layer${i}`, color: 7, visible: true, locked: false };
  delete nl.xref; delete nl.frozen;
  d.layers = [...d.layers, nl];
  st.lmSel = new Set([nl.name]); st.lmRename = nl.name;
  H.changed();
}
function lmDelete() {
  const d = doc(); const used = LF.usedLayers(d); const bad = [];
  const del = [...st.lmSel].filter((n) => { const ok = n !== '0' && n !== d.current && n.toUpperCase() !== 'DEFPOINTS' && !used.has(n) && !(d.layers.find((l) => l.name === n) || {}).xref; if (!ok) bad.push(n); return ok; });
  if (bad.length) H.echo(`Not deleted (layer 0, the current layer, layers with objects and external reference layers stay): ${bad.join(', ')}`, 'err');
  if (!del.length) return;
  H.pushUndo(); const s = new Set(del);
  d.layers = d.layers.filter((l) => !s.has(l.name)); st.lmSel = new Set(); H.changed();
  H.echo(`${del.length} layer(s) deleted.`);
}
function lmRename(old, nn) {
  const d = doc(); const tmp = JSON.parse(JSON.stringify({ layers: d.layers }));
  if (!String(nn).trim() || nn === old) { H.schedulePanels(); return; }
  if ((d.layers.find((l) => l.name === old) || {}).xref) { H.echo('Layers of an external reference cannot be renamed.', 'err'); H.schedulePanels(); return; }
  H.pushUndo();
  const er = LF.renameLayer(d, old, nn);
  if (er) { d.layers = tmp.layers; H.echo(er, 'err'); H.schedulePanels(); return; }
  if (st.lmSel.has(old)) { st.lmSel.delete(old); st.lmSel.add(nn.trim()); }
  H.resetCaches(); H.changed();
}
function toggleCell(on, title, iconOn, iconOff, click) {
  const b = el('button', { class: `mini lm-tg${on ? '' : ' off'}`, title }); b.innerHTML = on ? iconOn : iconOff; b.onclick = (ev) => { ev.stopPropagation && ev.stopPropagation(); click(); }; return b;
}
function renderLayerMgr() {
  const p = pals.layerMgr; if (!p || p.hidden) return;
  const d = doc(); const body = p._body; clearEl(body);
  const I = H.ICONS;
  // toolbar
  const tb = el('div', { class: 'lm-bar' });
  const tbtn = (icon, title, fn) => { const b = el('button', { class: 'mini', title }); b.innerHTML = icon; b.onclick = fn; tb.appendChild(b); return b; };
  tbtn(I.LAYNEW || I.plus, 'New Layer (copies the selected layer\'s settings)', lmNewLayer);
  tbtn(I.trash, 'Delete Layer', lmDelete);
  tbtn(I.LAYCUR || I.LAYMCUR, 'Set Current', () => { const n = [...st.lmSel][0]; if (n) lmSetCurrent(n); });
  tbtn(I.LAYERSTATE || I.LAYERS, 'Layer States Manager', () => H.runCommand('LAYERSTATE'));
  tbtn(I.LAYMRG, 'Merge selected layers into another layer', () => { const names = [...st.lmSel]; if (names.length < 2) { H.echo('Select the layers to merge and then the target as the last one picked.'); return; } const to = st.lmAnchor && names.includes(st.lmAnchor) ? st.lmAnchor : names[names.length - 1]; mergeInto(names.filter((n) => n !== to), to); });
  tbtn(I.FILTER || I.LAYERS, 'New Property Filter…', () => H.layerFilterDialog && H.layerFilterDialog(null));
  tbtn(I.GROUP || I.LAYERS, 'New Group Filter (from the selected layers)', () => { const names = [...st.lmSel]; let i = 1; while ((d.layerFilters || []).some((f) => f.name === `Group Filter${i}`)) i++; H.pushUndo(); d.layerFilters = [...(d.layerFilters || []), { name: `Group Filter${i}`, layers: names }]; st.lmNode = `f:Group Filter${i}`; H.changed(); renderLayerMgr(); });
  tb.appendChild(el('span', { class: 'spacer' }));
  const fi = stop(el('input', { type: 'search', class: 'lm-filter', placeholder: 'Search for layer' })); fi.value = st.lmFilter;
  fi.oninput = () => { st.lmFilter = fi.value; renderLayerMgr(); const nf = pals.layerMgr && pals.layerMgr.querySelector('.lm-filter'); if (nf && nf.focus) { nf.focus(); try { nf.setSelectionRange(nf.value.length, nf.value.length); } catch { /* */ } } };
  tb.appendChild(fi);
  body.appendChild(tb);
  body.appendChild(el('div', { class: 'lm-cur' }, `Current layer: ${d.current}`));
  const nf = lmNodeFilter(d);
  const shown = LF.sortLayers(d.layers.filter((l) => LF.nameMatch(l.name, st.lmFilter) && (!nf || nf.has(l.name))), st.lmSort[0], st.lmSort[1], d);
  const lv = H.layoutVp ? H.layoutVp() : null, vp = lv && lv.vp;
  const vpSet = (name, patch) => H.editVp && H.editVp(vp.id, (v) => { const ov = { ...(v.layerOverrides || {}) }; const o = { ...(ov[name] || {}), ...patch }; for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]; if (Object.keys(o).length) ov[name] = o; else delete ov[name]; v.layerOverrides = Object.keys(ov).length ? ov : undefined; });
  // table
  const tbl = el('table', { class: 'lm-tbl' });
  const thead = el('tr');
  for (const [k, label] of [...LM_COLS.slice(0, -1), ...(vp ? LM_VPCOLS : []), LM_COLS[LM_COLS.length - 1]]) {
    const th = el('th', { class: `c-${k}` }, label + (st.lmSort[0] === k ? (st.lmSort[1] ? ' ▾' : ' ▴') : ''));
    th.onclick = () => { st.lmSort = [k, st.lmSort[0] === k ? !st.lmSort[1] : false]; renderLayerMgr(); };
    thead.appendChild(th);
  }
  tbl.appendChild(thead);
  const order = shown.map((l) => l.name);
  for (const L of shown) {
    const tr = el('tr', { class: `${st.lmSel.has(L.name) ? 'sel ' : ''}${L.name === d.current ? 'cur' : ''}${L.xref ? ' xr' : ''}` });
    tr.onclick = (ev) => {
      if (ev && ev.shiftKey && st.lmAnchor) { const a = order.indexOf(st.lmAnchor), b = order.indexOf(L.name); const [i, j] = a < b ? [a, b] : [b, a]; st.lmSel = new Set(order.slice(i, j + 1)); }
      else if (ev && (ev.ctrlKey || ev.metaKey)) { if (st.lmSel.has(L.name)) st.lmSel.delete(L.name); else st.lmSel.add(L.name); st.lmAnchor = L.name; }
      else { st.lmSel = new Set([L.name]); st.lmAnchor = L.name; }
      renderLayerMgr();
    };
    const td = (k, child) => { const c = el('td', { class: `c-${k}` }); if (child != null) { if (typeof child === 'string') c.textContent = child; else c.appendChild(child); } tr.appendChild(c); return c; };
    const stc = td('status', el('span', { class: `lm-status${L.name === d.current ? ' on' : ''}`, title: L.name === d.current ? 'Current layer' : 'Double-click to make current' }, L.name === d.current ? '✓' : ''));
    stc.ondblclick = () => lmSetCurrent(L.name);
    // name, double-click to rename (also starts right after New Layer)
    const nm = el('span', { class: 'lm-name', title: 'Double-click to rename' }, L.name);
    const startRename = () => {
      if (L.name === '0') { H.echo('Layer 0 cannot be renamed.', 'err'); return; }
      const inp = el('input', { class: 'lm-rename' }); inp.value = L.name;
      let done = false; const fin = (ok) => { if (done) return; done = true; st.lmRename = null; if (ok) lmRename(L.name, inp.value); else renderLayerMgr(); };
      inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') fin(true); if (e.key === 'Escape') fin(false); };
      inp.onblur = () => fin(true); inp.onclick = (e) => e.stopPropagation && e.stopPropagation();
      nm.replaceWith(inp); if (inp.focus) { inp.focus(); inp.select(); }
    };
    nm.ondblclick = startRename;
    td('name', nm);
    if (st.lmRename === L.name) requestAnimationFrame(startRename);
    td('on', toggleCell(L.visible !== false, L.visible !== false ? 'On: click to turn off' : 'Off: click to turn on', I.eye, I.eyeoff, () => setLayerProps(lmTargets(L.name), { visible: L.visible === false })));
    td('freeze', toggleCell(!L.frozen, L.frozen ? 'Frozen: click to thaw' : 'Thawed: click to freeze', I.LAYTHW, I.LAYFRZ, () => setLayerProps(lmTargets(L.name), { frozen: !L.frozen })));
    td('lock', toggleCell(!L.locked, L.locked ? 'Locked: click to unlock' : 'Unlocked: click to lock', I.unlock, I.lock, () => setLayerProps(lmTargets(L.name), { locked: !L.locked })));
    td('plot', toggleCell(L.plot !== false, L.plot === false ? 'Not plotted: click to plot' : 'Plotted: click to skip when plotting', I.print, I.NOPLOT, () => setLayerProps(lmTargets(L.name), { plot: L.plot === false ? undefined : false })));
    const cb = el('button', { class: 'colbtn lm-col' }); const sw = el('span', { class: 'swatch' }); sw.style.background = H.aciHex(L.color);
    cb.append(sw, el('span', {}, [, 'red', 'yellow', 'green', 'cyan', 'blue', 'magenta', 'white'][L.color] || String(L.color)));
    cb.onclick = (ev) => { ev.stopPropagation && ev.stopPropagation(); const tg = lmTargets(L.name); H.openColorPicker(cb, L.color, false, (c) => setLayerProps(tg, { color: c })); };
    td('color', cb);
    const lt = H.ltSelect(L.ltype || 'Continuous', false, (v) => setLayerProps(lmTargets(L.name), { ltype: v === 'Continuous' ? undefined : v })); lt.onclick = (e) => e.stopPropagation && e.stopPropagation();
    td('ltype', lt);
    const lwv = L.lw != null ? L.lw : L.lineweight != null ? Math.round(L.lineweight * 100) : -3;
    const lw = H.lwSelect(lwv, false, (v) => setLayerProps(lmTargets(L.name), v < 0 ? { lw: undefined, lineweight: undefined } : { lw: v, lineweight: v / 100 })); lw.onclick = (e) => e.stopPropagation && e.stopPropagation();
    td('lw', lw);
    const tp = stop(el('input', { type: 'number', min: '0', max: '90', step: '1', class: 'lm-tp' })); tp.value = String(L.transp || 0);
    tp.onclick = (e) => e.stopPropagation && e.stopPropagation();
    tp.onchange = () => { const v = Math.round(+tp.value); if (v >= 0 && v <= 90) setLayerProps(lmTargets(L.name), { transp: v || undefined }); else { H.echo('Transparency is 0 to 90.', 'err'); renderLayerMgr(); } };
    td('transp', tp);
    td('pstyle', `Color_${L.color}`);
    td('newvp', toggleCell(!L.vpdflt, L.vpdflt ? 'Frozen in new viewports: click to thaw' : 'Thawed in new viewports: click to freeze', I.LAYTHW, I.LAYFRZ, () => setLayerProps(lmTargets(L.name), { vpdflt: L.vpdflt ? undefined : true })));
    if (vp) {
      const ov = (vp.layerOverrides || {})[L.name] || {}, fz = (vp.frozenLayers || []).includes(L.name);
      td('vpfrz', toggleCell(!fz, fz ? 'Frozen in this viewport: click to thaw' : 'Thawed in this viewport: click to freeze', I.LAYTHW, I.LAYFRZ, () => H.editVp(vp.id, (v) => { const f = new Set(v.frozenLayers || []); for (const n of lmTargets(L.name)) { if (fz) f.delete(n); else f.add(n); } v.frozenLayers = [...f]; })));
      const vc = el('button', { class: 'colbtn lm-col' }); const vs = el('span', { class: 'swatch' }); vs.style.background = H.aciHex(ov.color ?? L.color); vc.append(vs, el('span', {}, String(ov.color ?? L.color)));
      vc.onclick = (ev) => { ev.stopPropagation && ev.stopPropagation(); H.openColorPicker(vc, ov.color ?? L.color, false, (c) => { for (const n of lmTargets(L.name)) vpSet(n, { color: c === L.color ? undefined : c }); }); };
      td('vpcolor', vc);
      const vl = H.ltSelect(ov.ltype || L.ltype || 'Continuous', false, (v) => { for (const n of lmTargets(L.name)) vpSet(n, { ltype: v === (L.ltype || 'Continuous') ? undefined : v }); }); vl.onclick = (e) => e.stopPropagation && e.stopPropagation(); td('vpltype', vl);
      const vw = H.lwSelect(ov.lw ?? (L.lw ?? -3), false, (v) => { for (const n of lmTargets(L.name)) vpSet(n, { lw: v < 0 ? undefined : v }); }); vw.onclick = (e) => e.stopPropagation && e.stopPropagation(); td('vplw', vw);
      const vt = stop(el('input', { type: 'number', min: '0', max: '90', step: '1', class: 'lm-tp' })); vt.value = String(ov.transp ?? L.transp ?? 0); vt.onclick = (e) => e.stopPropagation && e.stopPropagation();
      vt.onchange = () => { const v = Math.round(+vt.value); if (v >= 0 && v <= 90) for (const n of lmTargets(L.name)) vpSet(n, { transp: v === (L.transp || 0) ? undefined : v }); };
      td('vptransp', vt);
    }
    const de = stop(el('input', { type: 'text', class: 'lm-desc' })); de.value = L.desc || '';
    de.onclick = (e) => e.stopPropagation && e.stopPropagation();
    de.onchange = () => setLayerProps(lmTargets(L.name), { desc: de.value || undefined });
    td('desc', de);
    tbl.appendChild(tr);
  }
  const wrap = el('div', { class: 'lm-wrap' }); wrap.appendChild(tbl);
  const split = el('div', { class: 'lm-split' }); split.style.cssText = 'display:flex;gap:0;min-height:0;flex:1'; wrap.style.flex = '1'; split.append(lmFilterTree(d), wrap); body.appendChild(split);
  body.appendChild(el('div', { class: 'lm-foot' }, `All: ${shown.length} layers displayed of ${d.layers.length} total layers${st.lmSel.size > 1 ? `, ${st.lmSel.size} selected` : ''}`));
}
function openLayerMgr() { palette('layerMgr', 'Layer Properties Manager', { w: Math.min(1240, Math.max(860, (typeof window !== 'undefined' && window.innerWidth ? window.innerWidth : 1300) - 120)), x: 60, y: 110 }); /* wide enough for every column */ renderLayerMgr(); }
function mergeInto(from, to) {
  const d = doc();
  if (!d.layers.some((l) => l.name === to)) { H.echo(`Layer "${to}" not found.`, 'err'); return 0; }
  if (from.some((n) => (d.layers.find((l) => l.name === n) || {}).xref)) { H.echo('Layers of an external reference cannot be merged.', 'err'); return 0; }
  H.pushUndo();
  const n = LF.mergeLayers(d, from, to);
  st.lmSel = new Set([to]); H.resetCaches(); H.changed();
  H.echo(`${n} layer(s) merged into "${to}".`);
  return n;
}

// ------------------------------------------------------------------ block editor UI
let bannerEl = null;
function syncBedit() {
  const S = doc()._bedit;
  if (!bannerEl) {
    bannerEl = el('div', { class: 'be-banner' });
    const wrap = H.$('#canvasWrap'); if (wrap) wrap.appendChild(bannerEl);
  }
  bannerEl.hidden = !S;
  if (S) {
    clearEl(bannerEl);
    bannerEl.appendChild(el('span', { class: 'be-title' }, `Block editor — ${S.name || '(new block)'}`));
    const b1 = el('button', { class: 'btn' }, 'Save Block'); b1.onclick = () => H.runCommand('BSAVE');
    const b2 = el('button', { class: 'btn primary' }, 'Close editor'); b2.onclick = () => H.runCommand('BCLOSE');
    bannerEl.append(b1, b2);
  }
  H.setTabVisible('Block Editor', !!S);
}
/** Marks drawn on the base layer while a block is edited: the base point. */
function drawBeditMarks(ctx, view) {
  const S = doc()._bedit; if (!S) return;
  const [x, y] = view.w2s(S.base[0], S.base[1]);
  ctx.save(); ctx.setLineDash([]); ctx.strokeStyle = '#f0a040'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(x - 9, y); ctx.lineTo(x + 9, y); ctx.moveTo(x, y - 9); ctx.lineTo(x, y + 9); ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}
const BEDIT_BG = '#1d2a33';

// ------------------------------------------------------------------ Blocks palette
function thumb(name) {
  const d = doc(); const blk = d.blocks[name];
  const c = el('canvas', { class: 'bp-thumb', width: '64', height: '64' }); c.width = 64; c.height = 64;
  try {
    const ins = { type: 'insert', id: 'thumb', block: name, x: 0, y: 0, sx: 1, sy: 1, rot: 0, layer: '0', color: 256 };
    const bb = G.bbox(ins, d);
    const v = new View(); v.w = 64; v.h = 64; v.fit(bb, 0.12);
    const cx = c.getContext('2d'); cx.fillStyle = '#1b1f24'; cx.fillRect(0, 0, 64, 64);
    drawEnt(cx, v, ins, d);
  } catch { /* no preview */ }
  void blk;
  return c;
}
function renderBlocksPal(force) {
  const p = pals.blocksPal; if (!p || p.hidden) return;
  const d = doc();
  if (!force && st.bpKey === d.blocks) return; // thumbnails only change with the block table
  st.bpKey = d.blocks;
  const body = p._body; clearEl(body);
  const names = BE.blockNames(d);
  body.appendChild(el('div', { class: 'bp-hint' }, names.length ? 'Drag a block onto the drawing, or click it to insert.' : 'This drawing has no blocks yet (BLOCK makes one).'));
  const grid = el('div', { class: 'bp-grid' });
  for (const n of names) {
    const it = el('div', { class: 'bp-item', draggable: 'true', title: `${n}\n${BE.attdefsOf(d, n).length ? 'Has attributes\n' : ''}Right-click to edit the block` });
    it.append(thumb(n), el('span', {}, n));
    it.addEventListener('dragstart', (e) => { try { e.dataTransfer.setData('text/x-2dcad-block', n); e.dataTransfer.effectAllowed = 'copy'; } catch { /* */ } });
    it.onclick = () => insertNamed(n);
    it.addEventListener('contextmenu', (e) => { e.preventDefault(); H.popupMenu(e.clientX, e.clientY, [{ label: 'Insert', run: () => insertNamed(n) }, { label: 'Edit Block', run: () => beditNamed(n) }, { label: 'Write to File…', run: () => wblockOut(BE.wblockFromBlock(doc(), n), n) }]); });
    grid.appendChild(it);
  }
  body.appendChild(grid);
}
function insertNamed(name) {
  H.settings.lastBlock = name;
  H.runCommand('INSERT');
  H.answer(name);
}
function beditNamed(name) { H.runCommand('BEDIT'); H.answer(name); }
/** A block dragged from the palette and dropped at a screen point. */
function dropBlock(name, worldPt) {
  const d = doc(); if (!d.blocks[name]) return null;
  H.pushUndo();
  const ins = { type: 'insert', block: name, x: worldPt[0], y: worldPt[1], sx: 1, sy: 1, rot: 0 };
  const atts = BE.makeAttribs(ins, d);
  if (atts.length) ins.attribs = atts;
  const n = H.addEnt(ins); H.changed();
  H.echo(`Inserted "${name}".`);
  return n;
}

// ------------------------------------------------------------------ External References palette
function renderXrefPal() {
  const p = pals.xrefPal; if (!p || p.hidden) return;
  const d = doc(); const body = p._body; clearEl(body);
  const bar = el('div', { class: 'lm-bar' });
  const btn = (label, fn, title) => { const b = el('button', { class: 'btn', title: title || label }, label); b.onclick = fn; bar.appendChild(b); return b; };
  btn('Attach…', () => H.runCommand('XATTACH'), 'Attach a .2dcad or .dxf drawing as an external reference');
  const need = (fn) => () => { if (!st.xrSel || !BE.isXref(doc(), st.xrSel)) { H.echo('Pick a reference in the list first.'); return; } fn(st.xrSel); };
  btn('Reload', need((n) => reloadXref(n)), 'Pick the file again and refresh the reference');
  btn('Detach', need((n) => detachXref(n)), 'Remove the reference and every insert of it');
  btn('Bind', need((n) => bindXref(n)), 'Make the reference an ordinary block of this drawing');
  btn('Unload', need((n) => { H.pushUndo(); const b = d.blocks[n]; b.xref = { ...b.xref, unloaded: !b.xref.unloaded }; H.resetCaches(); H.changed(); H.echo(`Reference "${n}" ${b.xref.unloaded ? 'unloaded (Unload again or Reload brings it back)' : 'loaded'}.`); renderXrefPal(); }), 'Hide the reference without detaching it');
  btn('Open', need(() => H.runCommand('OPEN')), 'Open the referenced drawing in its own tab');
  btn('Attach Image…', () => H.runCommand('IMAGEATTACH'), 'Attach a PNG or JPEG picture');
  body.appendChild(bar);
  const tbl = el('table', { class: 'lm-tbl xr-tbl' });
  const hr = el('tr'); for (const t of ['Reference Name', 'Status', 'Objects', 'Inserts', 'Type', 'Path type', 'Date', 'Found At']) hr.appendChild(el('th', {}, t));
  tbl.appendChild(hr);
  for (const n of BE.xrefNames(d)) {
    const b = d.blocks[n]; const x = b.xref || {};
    const tr = el('tr', { class: st.xrSel === n ? 'sel' : '' }); tr.onclick = () => { st.xrSel = n; renderXrefPal(); };
    const dt = x.loaded ? new Date(x.loaded) : null;
    const PT = ['Full path', 'Relative path', 'No path'], base = String(x.path || n).split(/[\\/]/).pop();
    const shown = x.ptype === 2 ? base : x.ptype === 1 ? `.\\${base}` : x.path || n;
    [n, x.unloaded ? 'Unloaded' : 'Loaded', String((b.ents || []).length), String(BE.insertCount(d, n))].forEach((v) => tr.appendChild(el('td', {}, v)));
    const sel = (opts, cur, set) => { const td = el('td'); const s0 = el('select', { class: 'mini' }); opts.forEach((o, i) => { const op = el('option', { value: String(i) }, o); if (i === cur) op.selected = true; s0.appendChild(op); }); s0.onclick = (ev) => ev.stopPropagation(); s0.onchange = () => { H.pushUndo(); set(+s0.value); H.changed(); renderXrefPal(); }; td.appendChild(s0); return td; };
    tr.appendChild(sel(['Attach', 'Overlay'], x.overlay ? 1 : 0, (v) => { b.xref = { ...b.xref, overlay: v === 1 }; }));
    tr.appendChild(sel(PT, x.ptype | 0, (v) => { b.xref = { ...b.xref, ptype: v }; }));
    for (const v of [dt ? dt.toLocaleString() : '', shown]) tr.appendChild(el('td', {}, v));
    tbl.appendChild(tr);
  }
  for (const im of (d.ents || []).filter((e) => e.type === 'image')) { // raster images are listed with the references (the image manager)
    const tr = el('tr'); [im.name || 'image', 'Loaded', '1', '1', 'Image', '', '', ''].forEach((v) => tr.appendChild(el('td', {}, v))); tbl.appendChild(tr);
  }
  const wrap = el('div', { class: 'lm-wrap' }); wrap.appendChild(tbl);
  const split = el('div', { class: 'lm-split' }); split.style.cssText = 'display:flex;gap:0;min-height:0;flex:1'; wrap.style.flex = '1'; split.append(lmFilterTree(d), wrap); body.appendChild(split);
  if (!BE.xrefNames(d).length && !(d.ents || []).some((e) => e.type === 'image')) body.appendChild(el('div', { class: 'bp-hint' }, 'No external references. Attach… brings a drawing in as a faded, read-only reference.'));
}
async function readDrawing(file) {
  const text = await file.text();
  if (/\.dxf$/i.test(file.name) || /^\s*0\s*\r?\n\s*SECTION/.test(text)) { const D = await H.loadDXF(); return D.parseDXF(text); }
  const d = JSON.parse(text);
  return H.canonicalOf(d);
}
const baseName = (n) => String(n || '').replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');
// -INSERT with a name that is no block: the drawing file picked becomes a block of that name
INSERT_FILE.load = async (c, name) => {
  c.msg(`No block "${name}" in this drawing: pick the drawing file to insert.`);
  const f = await pickFile('.2dcad,.dxf'); if (!f) return null;
  let src; try { src = await readDrawing(f); } catch (e) { c.msg(`Could not read ${f.name}: ${e.message}`); return null; }
  const bn = baseName(/[\\/.]/.test(name) ? name : name || f.name) || baseName(f.name);
  for (const [k, v] of Object.entries(src.blocks || {})) if (!(c.doc.blocks || {})[k]) c.setBlock(k, v);
  c.setBlock(bn, { base: (src.vars && Array.isArray(src.vars.INSBASE) && src.vars.INSBASE) || [0, 0], ents: (src.ents || []).map((e) => ({ ...e })) });
  return bn;
};
async function pickFile(accept) {
  if (st.nextFile) { const f = st.nextFile; st.nextFile = null; return f; }
  return H.pickFile(accept);
}
async function reloadXref(name) {
  const f = await pickFile('.2dcad,.dxf'); if (!f) return;
  let src; try { src = await readDrawing(f); } catch (e) { H.echo(`Could not read ${f.name}: ${e.message}`, 'err'); return; }
  H.pushUndo(); BE.xrefLoad(doc(), src, name, f.name); H.resetCaches(); H.changed();
  H.echo(`Reference "${name}" reloaded from ${f.name}.`, 'ok');
}
function detachXref(name) { const d = doc(); H.pushUndo(); const er = BE.xrefDetach(d, name); if (er) { H.echo(er, 'err'); return; } st.xrSel = null; H.resetCaches(); H.changed(); H.echo(`Reference "${name}" detached.`); }
function bindXref(name) { const d = doc(); H.pushUndo(); const er = BE.xrefBind(d, name); if (er) { H.echo(er, 'err'); return; } st.xrSel = null; H.resetCaches(); H.changed(); H.echo(`Reference "${name}" bound: it is now a block of this drawing.`); }

// ------------------------------------------------------------------ write block
async function wblockOut(wd, suggested, fmtKind = '2dcad') {
  if (!wd) return;
  try {
    if (fmtKind === 'dxf') { const D = await H.loadDXF(); await H.writeFile(`${suggested}.dxf`, D.writeDXF(wd), 'DXF drawing', 'application/dxf', '.dxf', null); }
    else await H.writeFile(`${suggested}.2dcad`, JSON.stringify(wd), '2DCAD drawing', 'application/json', '.2dcad', null);
    st.lastWblock = wd;
    H.echo(`Written ${wd.ents.length} object(s) to ${suggested}.${fmtKind}.`, 'ok');
  } catch (e) { if (e.name !== 'AbortError') H.echo(`Write failed: ${e.message}`, 'err'); }
}

// ------------------------------------------------------------------ commands
async function pickLayerObj(c, prompt, opts = {}) {
  const r = await c.entity(prompt, opts);
  if (!r || typeof r === 'string') return r;
  return r.ent;
}
async function askAttribs(c, insId) {
  const d = c.doc; const ins = c.get(insId); if (!ins) return;
  const defs = BE.attdefsOf(d, ins.block); if (!defs.length) return;
  const vals = {};
  const gv = (n, def) => { try { const v = H.getVar ? H.getVar(n) : undefined; return v === undefined ? def : v; } catch { return def; } };
  if (gv('ATTREQ', 1) === 0 || gv('ATTDIA', 0) === 1) { // ATTREQ 0: the defaults, no questions; ATTDIA 1: the values in a dialog
    for (const ad of defs) if (!ad.constant) vals[ad.tag] = ad.def ?? '';
    const cur0 = c.get(insId); if (cur0) c.update({ ...cur0, attribs: BE.makeAttribs(cur0, c.doc, vals) });
    if (gv('ATTREQ', 1) !== 0) { const now = c.get(insId); if (now) setTimeout(() => attribDialog(now, (v2) => setAttribValues(now.id, v2)), 0); }
    return;
  }
  if (defs.some((ad) => !ad.constant && !ad.preset)) c.msg('Enter attribute values');
  for (const ad of defs) {
    if (ad.constant) continue;
    if (ad.preset) { vals[ad.tag] = ad.def ?? ''; continue; } // Preset: takes its default without asking
    const v = await c.string(`${ad.prompt || ad.tag} <${ad.def ?? ''}>:`, { default: ad.def ?? '', spaces: true });
    if (v === null || v === undefined) break;
    if (ad.verify) { const v2 = await c.string(`Verify ${ad.prompt || ad.tag} <${v}>:`, { default: v, spaces: true }); if (v2 === null || v2 === undefined) break; vals[ad.tag] = v2; continue; } // Verify: asks again
    vals[ad.tag] = v;
  }
  const cur = c.get(insId); if (!cur) return;
  c.update({ ...cur, attribs: BE.makeAttribs(cur, c.doc, vals) });
}
function attribDialog(ins, onOk) {
  const card = H.openDialog('');
  const hd = el('div', { class: 'card-head' }); hd.appendChild(el('span', {}, `Edit Attributes — ${ins.block}`)); card.appendChild(hd);
  const tbl = el('table', { class: 'lm-tbl' }); const hr = el('tr'); for (const t of ['Tag', 'Prompt', 'Value']) hr.appendChild(el('th', {}, t)); tbl.appendChild(hr);
  const defs = BE.attdefsOf(doc(), ins.block); const inputs = [];
  for (const a of ins.attribs || []) {
    const tr = el('tr'); const ad = defs.find((x) => x.tag === a.tag) || {};
    tr.append(el('td', {}, a.tag), el('td', {}, ad.prompt || a.tag));
    const i = stop(el('input', { type: 'text' })); i.value = a.value ?? ''; if (a.constant) i.disabled = true; inputs.push([a.tag, i]);
    const td = el('td'); td.appendChild(i); tr.appendChild(td); tbl.appendChild(tr);
  }
  card.appendChild(tbl);
  const btns = el('div', { class: 'row' }); const ok = el('button', { class: 'btn primary' }, 'OK'), cancel = el('button', { class: 'btn' }, 'Cancel');
  ok.onclick = () => { const vals = {}; for (const [t, i] of inputs) vals[t] = i.value; H.closeDialog(); onOk(vals); };
  cancel.onclick = () => H.closeDialog();
  btns.append(cancel, ok); card.appendChild(btns);
}
function setAttribValues(insId, vals) {
  const d = doc(); const i = d.ents.findIndex((e) => e.id === insId); if (i < 0) return;
  const e = d.ents[i];
  H.pushUndo();
  d.ents[i] = { ...e, attribs: (e.attribs || []).map((a) => (vals[a.tag] != null && !a.constant ? { ...a, value: String(vals[a.tag]) } : a)) };
  H.changed();
}

const CMDS = {
  async QSELECT() { qselectDialog(); },
  async PROPSELECT(c) {
    const ids = await c.select('Select objects:');
    if (!ids || !ids.length) return;
    H.sel.clear(); for (const id of ids) H.sel.add(id); H.showProps(); H.selChanged();
  },
  async LAYERCLOSE() { closePalette('layerMgr'); },
  async LAYISO(c) { // the setting is shown first and changed under Settings; Enter isolates at once
    const st = c.st.layIso || (c.st.layIso = { mode: 'Off', fade: 50 });
    let keep = new Set();
    for (;;) {
      c.msg(st.mode === 'Lock' ? `Current setting: Lock layers, Fade=${st.fade}` : 'Current setting: Hide layers, Viewports=Off');
      const r = await c.select('Select objects on the layer(s) to be isolated or [Settings]:', { keywords: ['Settings'] });
      if (r === 'Settings') {
        const k = await c.keyword(`Enter setting for layers not isolated [Off/Lock and fade] <${st.mode === 'Lock' ? 'Lock and fade' : 'Off'}>:`, ['Off', 'Lock and fade'], st.mode === 'Lock' ? 'Lock and fade' : 'Off');
        if (k === 'Off') { const v = await c.keyword('In paper space viewport use [Vpfreeze/Off] <Off>:', ['Vpfreeze', 'Off'], 'Off'); if (v == null) return; st.mode = 'Off'; }
        else if (k === 'Lock and fade') {
          const f = await c.string(`Enter fade value (0-90) <${st.fade}>:`, { default: String(st.fade) }); if (f == null) return;
          const n = parseInt(f, 10); if (n >= 0 && n <= 90) st.fade = n; else c.msg('Requires an integer between 0 and 90.');
          st.mode = 'Lock';
        } else if (k == null) return;
        continue;
      }
      if (!Array.isArray(r) || !r.length) return;
      keep = new Set(r.map((id) => c.get(id)).filter(Boolean).map((e) => e.layer));
      break;
    }
    const mode = st.mode;
    c.editDoc((d) => {
      d.layiso = { mode, prev: d.layers.map((l) => ({ name: l.name, visible: l.visible !== false, locked: !!l.locked, transp: l.transp })), current: d.current };
      d.layers = d.layers.map((l) => (keep.has(l.name) ? { ...l, visible: true } : mode === 'Lock' ? { ...l, locked: true, transp: st.fade } : { ...l, visible: false }));
      if (!keep.has(d.current)) d.current = [...keep][0];
    });
    c.msg(keep.size === 1 ? `Layer ${[...keep][0]} has been isolated.` : `${keep.size} layers have been isolated.`); c.clearSel();
  },
  async LAYUNISO(c) {
    const iso = c.doc.layiso; if (!iso) { c.msg('No layers have been isolated with LAYISO.'); return; }
    c.editDoc((d) => {
      const m = new Map(iso.prev.map((p) => [p.name, p]));
      d.layers = d.layers.map((l) => { const p = m.get(l.name); if (!p) return l; const n = { ...l, visible: p.visible, locked: p.locked }; if (p.transp == null) delete n.transp; else n.transp = p.transp; return n; });
      delete d.layiso;
    });
    c.msg('Layers restored to their state before LAYISO.');
  },
  async LAYOFF(c) {
    const undo = [];
    c.msg('Current settings: Viewports=Vpfreeze, Block nesting level=Block');
    for (;;) {
      const e = await pickLayerObj(c, 'Select an object on the layer to be turned off or [Settings/Undo]:', { keywords: ['Settings', 'Undo'] }); if (!e) return;
      if (e === 'Settings') { await c.keyword('Enter setting type for [Viewports/Block selection]:', ['Viewports', 'Block selection'], null); continue; }
      if (e === 'Undo') { const n = undo.pop(); if (n) c.editDoc((d) => { LF.patchLayers(d, [n], { visible: true }); }); else c.msg('Nothing to undo.'); continue; }
      if (typeof e !== 'object') return;
      if (e.layer === c.doc.current) {
        const k = await c.keyword(`Layer "${e.layer}" is the current layer, do you want to turn it off? [Yes/No] <No>:`, ['Yes', 'No'], 'No');
        if (k !== 'Yes') continue;
      }
      c.editDoc((d) => { LF.patchLayers(d, [e.layer], { visible: false }); }); undo.push(e.layer);
      c.msg(`Layer "${e.layer}" has been turned off.`);
    }
  },
  async LAYON(c) { c.editDoc((d) => LF.patchLayers(d, d.layers.map((l) => l.name), { visible: true })); c.msg('All layers have been turned on.'); },
  async LAYFRZ(c) {
    const undo = [];
    c.msg('Current settings: Viewports=Vpfreeze, Block nesting level=Block');
    for (;;) {
      const e = await pickLayerObj(c, 'Select an object on the layer to be frozen or [Settings/Undo]:', { keywords: ['Settings', 'Undo'] }); if (!e) return;
      if (e === 'Settings') { await c.keyword('Enter setting type for [Viewports/Block selection]:', ['Viewports', 'Block selection'], null); continue; }
      if (e === 'Undo') { const n = undo.pop(); if (n) c.editDoc((d) => LF.patchLayers(d, [n], { frozen: undefined })); else c.msg('Nothing to undo.'); continue; }
      if (typeof e !== 'object') return;
      if (e.layer === c.doc.current) { c.msg(`Cannot freeze layer "${e.layer}". It is the current layer.`); continue; }
      c.editDoc((d) => LF.patchLayers(d, [e.layer], { frozen: true })); undo.push(e.layer);
      c.msg(`Layer "${e.layer}" has been frozen.`);
    }
  },
  async LAYTHW(c) { c.editDoc((d) => LF.patchLayers(d, d.layers.map((l) => l.name), { frozen: undefined })); c.msg('All layers have been thawed.'); },
  async LAYLCK(c) {
    const e = await pickLayerObj(c, 'Select an object on the layer to be locked:'); if (!e) return;
    c.editDoc((d) => LF.patchLayers(d, [e.layer], { locked: true })); c.msg(`Layer "${e.layer}" has been locked.`);
  },
  async LAYULK(c) {
    const e = await pickLayerObj(c, 'Select an object on the layer to be unlocked:', { locked: true }); if (!e) return;
    c.editDoc((d) => LF.patchLayers(d, [e.layer], { locked: false })); c.msg(`Layer "${e.layer}" has been unlocked.`);
  },
  async LAYMCUR(c) {
    const e = await pickLayerObj(c, 'Select an object whose layer will become current:'); if (!e) return;
    const L = c.doc.layers.find((l) => l.name === e.layer);
    if (L && L.xref) { c.msg('A layer of an external reference cannot be made current.'); return; }
    c.editDoc((d) => { d.current = e.layer; }); c.msg(`"${e.layer}" is now the current layer.`);
  },
  async LAYMRG(c) {
    const from = new Set();
    for (;;) {
      const r = await c.entity(`Select an object on a layer to merge or [Name]${from.size ? ` (${[...from].join(', ')})` : ''} <done>:`, { keywords: ['Name'] });
      if (!r) break;
      if (r === 'Name') { const s = await c.string('Enter layer name(s) to merge:', { spaces: true }); for (const n of String(s || '').split(',').map((x) => x.trim()).filter(Boolean)) { const L = c.doc.layers.find((l) => l.name.toLowerCase() === n.toLowerCase()); if (L) from.add(L.name); else c.msg(`Layer "${n}" not found.`); } continue; }
      if (typeof r === 'object' && r.ent) from.add(r.ent.layer);
    }
    if (!from.size) return;
    let to = null;
    const r = await c.entity('Select an object on the target layer or [Name]:', { keywords: ['Name'] });
    if (!r) return;
    if (r === 'Name') { const s = await c.string('Enter target layer name:', { spaces: true }); const L = c.doc.layers.find((l) => l.name.toLowerCase() === String(s || '').trim().toLowerCase()); if (!L) { c.msg('Layer not found.'); return; } to = L.name; }
    else to = r.ent.layer;
    const list = [...from].filter((n) => n !== to);
    if (!list.length) { c.msg('Nothing to merge.'); return; }
    const k = await c.keyword(`Merge ${list.length} layer(s) into "${to}"? [Yes/No] <Yes>:`, ['Yes', 'No'], 'Yes');
    if (k !== 'Yes') return;
    let n = 0; c.editDoc((d) => { n = LF.mergeLayers(d, list, to); });
    c.msg(`${n} layer(s) merged into "${to}" and deleted.`);
  },

  // ---- block editor
  async BEDIT(c) {
    const d = c.doc;
    if (d._bedit) { c.msg('The block editor is already open. Close it first (BCLOSE).'); return; }
    const names = BE.blockNames(d);
    if (names.length) c.msg(`Blocks: ${names.join(', ')}`);
    const def = names.includes(H.settings.lastBlock) ? H.settings.lastBlock : names[0] || '';
    let name = await c.string(`Enter block name to edit or create${def ? ` <${def}>` : ''}:`, { default: def, spaces: true });
    if (!name) return;
    name = String(name).trim();
    const hit = Object.keys(d.blocks || {}).find((n) => n.toLowerCase() === name.toLowerCase());
    if (hit) name = hit;
    if (H.inLayout()) H.setSpace('model');
    let er = null; c.editDoc((dd) => { er = BE.beditStart(dd, name); });
    if (er) { c.msg(er); return; }
    H.settings.lastBlock = name;
    H.clearSel(); H.zoomExtents();
    c.msg(`Editing block "${name}". BASE sets the base point; BSAVE saves; BCLOSE closes the editor.`);
  },
  async BSAVE(c) {
    if (!c.doc._bedit) { c.msg('The block editor is not open.'); return; }
    let name = c.doc._bedit.name;
    if (!name) { name = await c.string('Enter a name for the new block:', { spaces: true }); if (!name) return; name = String(name).trim(); }
    let er = null; c.editDoc((d) => { er = BE.beditSave(d, name !== d._bedit.name ? name : undefined); });
    if (er) { c.msg(er); return; }
    H.resetCaches();
    c.msg(`Block "${name}" saved; ${BE.insertCount(c.doc, name)} insert(s) updated.`);
  },
  async BSAVEAS(c) {
    if (!c.doc._bedit) { c.msg('The block editor is not open.'); return; }
    const name = await c.string('Save block as:', { spaces: true }); if (!name) return;
    const nn = String(name).trim();
    if (c.doc.blocks[nn]) { const k = await c.keyword(`Block "${nn}" exists. Redefine? [Yes/No] <No>:`, ['Yes', 'No'], 'No'); if (k !== 'Yes') return; }
    let er = null; c.editDoc((d) => { er = BE.beditSave(d, nn); });
    if (er) { c.msg(er); return; }
    H.resetCaches(); c.msg(`Saved as block "${nn}".`);
  },
  async BCLOSE(c) {
    const S = c.doc._bedit; if (!S) { c.msg('The block editor is not open.'); return; }
    const k = await c.keyword('Save changes to the block? [Yes/No/Cancel] <Yes>:', ['Yes', 'No', 'Cancel'], 'Yes');
    if (!k || k === 'Cancel') return;
    if (k === 'Yes' && !S.name) { const n = await c.string('Enter a name for the new block:', { spaces: true }); if (!n) return; S.name = String(n).trim(); }
    let er = null; c.editDoc((d) => { er = BE.beditClose(d, k === 'Yes'); });
    if (er) { c.msg(er); return; }
    H.resetCaches(); H.clearSel(); H.zoomExtents();
    c.msg(k === 'Yes' ? 'Block saved; back in the drawing.' : 'Changes discarded; back in the drawing.');
  },
  async BASE(c) {
    const S = c.doc._bedit;
    const cur = S ? S.base : c.doc.insbase || [0, 0];
    const p = await c.point(`Enter base point <${P.fmt(cur[0])},${P.fmt(cur[1])}>:`, { default: cur });
    if (!Array.isArray(p)) return;
    c.editDoc((d) => { if (d._bedit) d._bedit.base = [p[0], p[1]]; else d.insbase = [p[0], p[1]]; });
    c.msg(S ? 'Block base point set (saved with the block).' : 'Drawing base point set.');
  },
  async ATTDEF(c) {
    const mode = { invisible: false, constant: false, verify: false, preset: false, lock: true, annotative: false, multi: false };
    const MK = [['Invisible', 'invisible'], ['Constant', 'constant'], ['Verify', 'verify'], ['Preset', 'preset'], ['Lock position', 'lock'], ['Annotative', 'annotative'], ['Multiple lines', 'multi']];
    for (;;) {
      c.msg(`Current attribute modes: ${MK.map(([t, k]) => `${t}=${mode[k] ? 'Y' : 'N'}`).join(' ')}`);
      const k = await c.keyword('Enter an option to change [Invisible/Constant/Verify/Preset/Lock position/Annotative/Multiple lines] <done>:', MK.map((m) => m[0]), null);
      if (!k) break;
      const key = (MK.find((m) => m[0] === k) || [])[1]; if (key) mode[key] = !mode[key];
    }
    const tag = await c.string('Enter attribute tag name:'); if (!tag || !String(tag).trim()) return;
    let prompt = tag, def = '';
    if (!mode.constant) { const pr = await c.string('Enter attribute prompt:', { spaces: true, default: '' }); if (pr === null || pr === undefined) return; prompt = pr || tag; }
    const dv = await c.string(mode.constant ? 'Enter attribute value:' : 'Enter default attribute value:', { spaces: true, default: '' });
    if (dv === null || dv === undefined) return; def = dv;
    let just = 'L', sty = c.doc.ctextstyle, p;
    const JW = { L: 'start', C: 'center', R: 'right', A: 'first', M: 'middle', F: 'first' };
    for (;;) { // Justify / Style before the point, as TEXT asks
      p = await c.point(just === 'L' ? 'Specify start point of text or [Justify/Style]:' : `Specify ${JW[just] || 'insertion'} point of text:`, just === 'L' ? { keywords: ['Justify', 'Style'] } : {});
      if (p === 'Justify') { const k = await c.keyword('Enter an option [Left/Center/Right/Align/Middle/Fit/TL/TC/TR/ML/MC/MR/BL/BC/BR]:', ['Left', 'Center', 'Right', 'Align', 'Middle', 'Fit', 'TL', 'TC', 'TR', 'ML', 'MC', 'MR', 'BL', 'BC', 'BR'], null); if (k) just = k.length === 2 ? k : k[0]; continue; }
      if (p === 'Style') { const n = await c.string(`Enter style name or [?] <${sty || 'Standard'}>:`, { default: sty || 'Standard', spaces: true }); if (n && n !== '?') sty = n; continue; }
      break;
    }
    if (!Array.isArray(p)) return;
    const hh = await c.dist(`Specify text height <${P.fmt(H.settings.textH)}>:`, { base: p, default: H.settings.textH }); if (typeof hh !== 'number' || !(hh > 0)) return;
    const rot = await c.angle('Specify rotation angle of text <0>:', { base: p, default: 0 }); if (typeof rot !== 'number') return;
    H.settings.textH = hh;
    const a = BE.newAttdef({ tag, prompt, def, x: p[0], y: p[1], h: hh, rot, invisible: mode.invisible, constant: mode.constant, style: sty });
    if (just !== 'L') { a.just = just; a.align = just === 'C' || /^.C$/.test(just) || just === 'M' ? 'center' : /R$/.test(just) ? 'right' : 'left'; }
    if (mode.verify) a.verify = true; if (mode.preset) a.preset = true; if (!mode.lock) a.unlocked = true; if (mode.annotative) a.annotative = true; if (mode.multi) a.multi = true;
    c.add(a); // AutoCAD says nothing more here
  },
  async ATTEDIT(c) {
    const r = await c.entity('Select block reference:', { types: ['insert'] }); if (!r || typeof r === 'string') return;
    const ins = r.ent;
    if (!(ins.attribs || []).length) { c.msg('That block has no editable attributes.'); return; }
    const vals = {};
    for (const a of ins.attribs) {
      if (a.constant) continue;
      const v = await c.string(`Enter value for ${a.tag} <${a.value}>:`, { default: a.value, spaces: true });
      if (v === null || v === undefined) return;
      vals[a.tag] = v;
    }
    const cur = c.get(ins.id);
    c.update({ ...cur, attribs: cur.attribs.map((a) => (vals[a.tag] != null && !a.constant ? { ...a, value: String(vals[a.tag]) } : a)) });
    c.msg('Attributes updated.');
  },
  async EATTEDIT(c) {
    const r = await c.entity('Select a block:', { types: ['insert'] }); if (!r || typeof r === 'string') return;
    if (!(r.ent.attribs || []).length) { c.msg('That block has no editable attributes.'); return; }
    attribDialog(r.ent, (vals) => setAttribValues(r.ent.id, vals));
  },
  async ATTSYNC(c) {
    const names = Object.keys(c.doc.blocks || {}).filter((n) => BE.attdefsOf(c.doc, n).length);
    const s = await c.string(`Enter name of block to synchronize or [?] <${names[0] || ''}>:`, { default: names[0] || '', spaces: true });
    if (!s) return;
    if (s === '?') { c.msg(names.join(', ') || 'No blocks with attributes.'); return; }
    const nm = Object.keys(c.doc.blocks || {}).find((n) => n.toLowerCase() === String(s).trim().toLowerCase());
    if (!nm) { c.msg('Block not found.'); return; }
    c.editDoc((d) => BE.attsyncAll(d, nm)); c.msg(`ATTSYNC of block "${nm}" complete.`);
  },
  async WBLOCK(c) {
    const src = await c.keyword('Source [Block/Entire drawing/Objects] <Objects>:', ['Block', 'Entire', 'Objects'], 'Objects'); if (!src) return;
    let wd = null, nm = 'NewBlock';
    if (src === 'Block') {
      const names = BE.blockNames(c.doc); if (!names.length) { c.msg('No blocks in this drawing.'); return; }
      const s = await c.string(`Enter block name <${names[0]}>:`, { default: names[0], spaces: true }); if (!s) return;
      nm = names.find((n) => n.toLowerCase() === String(s).trim().toLowerCase()); if (!nm) { c.msg('Block not found.'); return; }
      wd = BE.wblockFromBlock(c.doc, nm);
    } else if (src === 'Entire') { wd = JSON.parse(JSON.stringify(H.canonicalOf(c.doc))); nm = baseName(H.fileName()) || 'Drawing'; }
    else {
      const base = await c.point('Specify base point <0,0>:', { default: [0, 0] }); if (!Array.isArray(base)) return;
      const ids = await c.select('Select objects:'); if (!ids || !ids.length) { c.msg('Nothing selected.'); return; }
      wd = BE.wblockDoc(c.doc, ids.map((id) => c.get(id)).filter(Boolean), base);
      c.clearSel();
    }
    const fn = await c.string(`File name <${nm}>:`, { default: nm, spaces: true }); if (!fn) return;
    const f = await c.keyword('Format [2dcad/DXF] <2dcad>:', ['2dcad', 'DXF'], '2dcad'); if (!f) return;
    await wblockOut(wd, baseName(fn) || nm, f === 'DXF' ? 'dxf' : '2dcad');
  },
  async XATTACH(c) {
    const f = await pickFile('.2dcad,.dxf');
    if (!f) { c.msg('No file chosen.'); return; }
    let src; try { src = await readDrawing(f); } catch (e) { c.msg(`Could not read ${f.name}: ${e.message}`); return; }
    let name = baseName(f.name).replace(/[<>/\\":;?*|=,`]/g, '_') || 'XREF';
    if (c.doc.blocks[name] && !c.doc.blocks[name].xref) { let i = 1; while (c.doc.blocks[`${name}_${i}`]) i++; name = `${name}_${i}`; }
    const nn = await c.string(`Reference name <${name}>:`, { default: name, spaces: true }); if (!nn) return;
    name = String(nn).trim();
    if (!BE.validBlockName(name)) { c.msg('Invalid name.'); return; }
    if (c.doc.blocks[name] && !c.doc.blocks[name].xref) { c.msg(`A block called "${name}" already exists.`); return; }
    c.editDoc((d) => BE.xrefLoad(d, src, name, f.name));
    H.resetCaches();
    const mk = (p, s = 1, r = 0) => ({ type: 'insert', block: name, x: p[0], y: p[1], sx: s, sy: s, rot: r });
    const p = await c.point('Specify insertion point:', { preview: (q) => [mk(q)] }); if (!Array.isArray(p)) return;
    const s = await c.dist('Specify scale factor <1>', { base: p, default: 1 }); if (typeof s !== 'number' || !(s > 0)) return;
    const r = await c.angle('Specify rotation angle <0>', { base: p, default: 0 }); if (typeof r !== 'number') return;
    c.add({ ...mk(p, s, r), layer: c.doc.current });
    c.msg(`"${f.name}" attached as reference "${name}".`);
    if (isOpen('xrefPal')) renderXrefPal();
  },
  async XREF() { palette('xrefPal', 'External References', { w: 640, x: 160, y: 150 }); renderXrefPal(); },
  async XREFCLOSE() { closePalette('xrefPal'); },
  async BLOCKSPALETTE() { palette('blocksPal', 'Blocks', { w: 300, x: 220, y: 140 }); renderBlocksPal(true); },
  async BLOCKSPALETTECLOSE() { closePalette('blocksPal'); },
};

const DESCS = {
  QSELECT: 'Quick Select: build a selection set by object type, property and value',
  PROPSELECT: 'Pick objects to show in the properties palette',
  LAYERCLOSE: 'Close the Layer Properties Manager',
  LAYISO: 'Isolate the layers of the selected objects (others off, or locked and faded)', LAYUNISO: 'Restore the layers hidden or locked by LAYISO',
  LAYOFF: 'Turn off the layer of each picked object', LAYON: 'Turn on all layers', LAYFRZ: 'Freeze the layer of each picked object',
  LAYTHW: 'Thaw all layers', LAYLCK: 'Lock the layer of a picked object', LAYULK: 'Unlock the layer of a picked object',
  LAYMCUR: 'Make the layer of a picked object current', LAYMRG: 'Merge layers into a target layer (their objects move, the layers go)',
  BEDIT: 'Open a block definition in the block editor (or start a new block)', BSAVE: 'Save the block open in the block editor',
  BSAVEAS: 'Save the block editor contents as another block', BCLOSE: 'Close the block editor', BASE: 'Set the base point of the block being edited (or of the drawing)',
  ATTDEF: 'Define a block attribute: tag, prompt, default value, height and position', ATTEDIT: 'Change attribute values of a block reference at the command line',
  EATTEDIT: 'Edit the attribute values of a block reference in a dialog', ATTSYNC: 'Update block references to the block\'s current attribute definitions',
  WBLOCK: 'Write a block, the whole drawing or selected objects to a new .2dcad or .dxf file',
  XATTACH: 'Attach a .2dcad or .dxf drawing as an external reference', XREF: 'Show the External References palette (attach, reload, detach, bind)',
  XREFCLOSE: 'Close the External References palette', BLOCKSPALETTE: 'Show the Blocks palette (drag blocks into the drawing)', BLOCKSPALETTECLOSE: 'Close the Blocks palette',
};
const ALIAS = { QS: 'QSELECT', LAYERP: 'LAYER', '-LAYER': 'LAYER', BE: 'BEDIT', BC: 'BCLOSE', ATT: 'ATTDEF', DDATTDEF: 'ATTDEF', '-ATTDEF': 'ATTDEF', ATE: 'ATTEDIT', '-ATTEDIT': 'ATTEDIT', DDATTE: 'EATTEDIT',
  W: 'WBLOCK', '-WBLOCK': 'WBLOCK', XA: 'XATTACH', XR: 'XREF', EXTERNALREFERENCES: 'XREF', '-XREF': 'XREF', XREFS: 'XREF', BLOCKS: 'BLOCKSPALETTE', BP: 'BLOCKSPALETTE', PRCLOSE: 'PROPERTIESCLOSE', PROPERTIESCLOSE: 'PROPERTIESCLOSE' };

/**
 * Wire everything up. host: see app.js (doc, sel, selEnts, pushUndo, changed, ... ). Returns the hooks app.js calls.
 */
export function install(host, APPCMDS, baseCmds) {
  H = host;
  // INSERT: ask for attribute values after placing; EXPLODE: references stay whole
  const ins0 = baseCmds.INSERT, exp0 = baseCmds.EXPLODE;
  CMDS.INSERT = async (c) => {
    let made = null;
    const c2 = Object.create(c); c2.add = (e) => { const n = c.add(e); if (e.type === 'insert') made = n.id; return n; };
    await ins0(c2);
    if (made) await askAttribs(c, made);
  };
  CMDS.EXPLODE = async (c) => {
    const c2 = Object.create(c);
    c2.select = async (p) => { const ids = await c.select(p); if (!ids) return ids; const ok = ids.filter((id) => { const e = c.get(id); return !(e && e.type === 'insert' && BE.isXref(c.doc, e.block)); }); if (ok.length < ids.length) c.msg(`${ids.length - ok.length} external reference(s) cannot be exploded; bind them first.`); return ok; };
    await exp0(c2);
  };
  const blk0 = baseCmds.BLOCK, purge0 = baseCmds.PURGE;
  CMDS.BLOCK = async (c) => { // the insert that replaces the objects gets the attribute defaults
    let made = null;
    const c2 = Object.create(c); c2.add = (e) => { const n = c.add(e); if (e.type === 'insert') made = n.id; return n; };
    await blk0(c2);
    const ins = made && c.get(made);
    if (ins && BE.attdefsOf(c.doc, ins.block).length) c.update({ ...ins, attribs: BE.makeAttribs(ins, c.doc) });
  };
  CMDS.PURGE = async (c) => { if (c.doc._bedit) { c.msg('Close the block editor before purging.'); return; } await purge0(c); };
  CMDS.PROPERTIESCLOSE = async () => H.hideProps();
  Object.assign(APPCMDS, CMDS);
  Object.assign(P.COMMANDS, DESCS, { PROPERTIESCLOSE: 'Close the properties palette' });
  for (const [a, c] of Object.entries(ALIAS)) if (!P.COMMANDS[a] || a === c) { if (a !== c) P.ALIASES[a] = c; }
  return {
    renderProps, renderPropsBar, editProp, propFields, qselectApply, qselectDialog,
    openLayerMgr, renderLayerMgr, setLayerProps, mergeInto, lmSelect: (names) => { st.lmSel = new Set(names); renderLayerMgr(); },
    syncBedit, drawBeditMarks, BEDIT_BG, dropBlock, renderBlocksPal, renderXrefPal,
    refresh() { renderLayerMgr(); renderBlocksPal(); renderXrefPal(); syncBedit(); },
    setNextFile(f) { st.nextFile = f; }, get lastWblock() { return st.lastWblock; }, isOpen, closePalette, palette,
    attribDialog: (ins) => attribDialog(ins, (vals) => setAttribValues(ins.id, vals)),
  };
}
