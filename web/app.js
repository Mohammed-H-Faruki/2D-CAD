// 2DCAD — application shell: state, input, panels, files.
import * as G from './geom.js';
import { CMDS } from './commands.js';
import * as P from './cmdparse.js';
import { View, drawScene, drawEnt, drawSnapMarker, SNAP_NAMES, THEME, layerOf, isVisible, drawLayout, vpView, vpScreenRect } from './render.js';
import { ICONS, LOGO } from './icons.js';
import * as T from './tracking.js';
import * as GR from './grips.js';
import * as SL from './selection.js';
import * as D from './dynin.js';
import { defaultLinetypes, currentProps, LINEWEIGHTS, lwLabel } from './linetype.js';
import { pointInLoops, patternNames, hatchArea } from './hatch.js';
import { buildRibbon, RIBBON } from './ribbon.js';
import * as AN from './annot.js';
import * as LY from './layout.js';
import * as MG from './managers.js';
import * as DOCKS from './docks.js';
import * as BE from './blockedit.js';
import { layerPickable, usedLayers } from './layfilter.js';
import { installExtras } from './extras.js';
import * as GP from './groups.js';
import * as AS from './assoc.js';
import * as K from './constraints.js';
import * as ISO from './iso.js';
import * as TB from './table.js';
import { drawConstraints, MARKER, IMAGES, RENDER } from './render.js';
import { installR9, HOOKS as R9H } from './r9.js';
import * as R9G from './r9geom.js';
import * as APP9 from './app9.js';
import * as RC from './recovery.js';
import * as FID from './fidelity.js';
import * as PIC from './pictures.js';
import { installR10, HOOKS as R10H } from './r10.js';
import * as APP10 from './app10.js';
import * as DB from './dynblock.js';
import { installR11 } from './r11.js';
import { installR14, HOOKS as R14H, similarTo } from './r14.js';
import * as X14 from './r14lib.js';
import * as R17 from './r17lib.js';
import * as APP17 from './app17.js';
import * as APP18 from './app18.js';
import * as APP21 from './app21.js';
import * as APP23 from './r23.js';
import { installLisp } from './lisp/index.js';
import * as APP14 from './app14.js';
import { installR15, setApp as setR15App, R15_ALIASES } from './r15.js';
import * as X15 from './r15lib.js';
import * as X16 from './r16lib.js';
import * as APP15 from './app15.js';
import * as APP16 from './app16.js';
import { installR16, setApp as setR16App, R16_ALIASES, R16_DESCS } from './r16.js';
import * as APP11 from './app11.js';
import * as BU from './bulge.js';
import { SpatialIndex } from './spindex.js';
import * as UD from './undo.js';
import { clearRenderCaches } from './render.js';
import * as SH from './shell.js';
import * as X20 from './r20lib.js';
installExtras();
installR9();
installR10();
installR11();
installR14();
installR15();
installR16();
let app10 = null;

const $ = (s) => document.querySelector(s);
const h = (tag, attrs = {}, html) => { const e = document.createElement(tag); for (const k in attrs) { if (k === 'class') e.className = attrs[k]; else if (k.startsWith('on')) e.addEventListener(k.slice(2), attrs[k]); else e.setAttribute(k, attrs[k]); } if (html !== undefined) { if (tag === 'option') e.textContent = String(html); else e.innerHTML = html; } return e; }; // an option holds text only: names from a drawing never become markup
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let DXF = null, EXP = null;
let MG_ = null; // palettes and managers (managers.js), installed before the chrome is built
let shell = null; // file tabs, start page, navigation bar, search, command line placement (shell.js)
const loadDXF = async () => DXF || (DXF = await import('./dxf.js'));
const loadEXP = async () => EXP || (EXP = await import('./export.js'));

// ------------------------------------------------------------------ state
const newDoc = () => ({
  version: 1, layers: [{ name: '0', color: 7, visible: true, locked: false }], current: '0',
  blocks: {}, ents: [], dimStyle: { textH: 2.5, arrow: 2.5, ext: 1.25, gap: 0.625, dec: 2 },
  linetypes: defaultLinetypes(), ltscale: 1, textStyles: { ...AN.defaultTextStyles(), Annotative: { ...AN.TEXTSTYLE_DEFAULT, annotative: true } }, // the template's Annotative text style
  activeSpace: 'model', layouts: LY.ensureLayouts({}, { titleBlock: tbPref() }).layouts,
  dimStyles: { 'ISO-25': { ...X14.ISO25 }, Annotative: { ...X14.ISO25, annotative: true } }, cdimstyle: 'ISO-25',
});
let doc = newDoc();
let readOnly = false, roNext = false; // Open Read-Only: Save refuses, Save As makes a new file
let app14 = null; // round 14 screens (installed further down)
let app15h = null; // round 15 screens and app-level commands
let app16h = null; // round 16 screens (web/app16.js)
const regenSeen = new WeakSet(); // layouts shown once this session ("Regenerating layout." the first time)
let app23h = null; // round 23 (web/r23.js): the fourth-pass fixes
const view = new View();
const sel = new Set();
let hoverId = null;
let fileName = 'Drawing1.dwg', fileHandle = null, dirty = false, untitled = true;
let dwgVersion = 'R2018'; // DWG format the open .dwg is written back in
let undoStack = [], redoStack = [];
const UNDO_CAP = 1000; // UNDO keeps far more steps than it used to; UNDO Control sets None / One / All
const undoCtl = { mode: 'All', auto: true, group: null, marks: [] };
const toggles = { snap: false, grid: false, ortho: false, osnap: true, polar: true, otrack: true, dyn: true, iso: false, pickstyle: true, selcycle: false, transp: true };
const settings = { isoplane: 'left', hpGapTol: 0, textH: 2.5, textRot: 0, offsetDist: 0, lastR: 0, lastBlock: '', filletR: 0, chamD1: 0, chamD2: 0, polarAng: 90, cursorSize: 5, rightEnter: false };
// screen layout 13 (grid on since round 17): no docked palettes at start; settings saved by earlier versions keep everything else
try { if (window.localStorage.getItem('2dcad.screen') !== '13') { const st = window.localStorage; for (const k of ['2dcad.palettes', '2dcad.cmdH', '2dcad.ribbonMin']) st.removeItem(k); const tv = JSON.parse(st.getItem('2dcad.toggles') || 'null'); if (tv) { delete tv.grid; st.setItem('2dcad.toggles', JSON.stringify(tv)); } st.setItem('2dcad.screen', '13'); } } catch { /* no storage */ }
try { const sv = JSON.parse(window.localStorage.getItem('2dcad.toggles') || 'null'); if (sv) { for (const k in toggles) if (typeof sv[k] === 'boolean') toggles[k] = sv[k]; if (sv.polarAng > 0) settings.polarAng = +sv.polarAng; if (sv.cursorSize >= 1 && sv.cursorSize <= 100) settings.cursorSize = +sv.cursorSize; if (typeof sv.rightEnter === 'boolean') settings.rightEnter = sv.rightEnter; if (ISO.PLANES.includes(sv.isoplane)) settings.isoplane = sv.isoplane; } } catch { /* no storage */ }
const saveToggles = () => { try { window.localStorage.setItem('2dcad.toggles', JSON.stringify({ ...toggles, polarAng: settings.polarAng, cursorSize: settings.cursorSize, rightEnter: settings.rightEnter, isoplane: settings.isoplane })); } catch { /* */ } };
const viewHist = []; let lastWheelSave = 0;
let cursorS = [0, 0], cursorW = [0, 0], effPt = [0, 0], snapInfo = null, cursorIn = false;
let entById = new Map();
let bbCache = new WeakMap(), spCache = new WeakMap();
const CANCEL = Symbol('cancel');
let run = null, pending = null, lastCmd = null, lastPt = null, lastTypedCmd = null;
let selMode = null; // SIngle / Multiple at Select objects
let dragSel = null, lockHover = null, rtz = null; // drag-and-drop of the selection; a locked object under the cursor (lock badge)
let box = null, pan = null, spaceDown = false, spaceUsed = false, lastMid = 0;
const cmdHist = []; let cmdHistIdx = -1;
let lispH = null; // LISP add-ons (web/lisp/index.js)
// AutoCorrect (learned after repeated corrections) and the AutoComplete options of INPUTSEARCHOPTIONS
let lastTypo = null;
const acStore = (() => { try { return JSON.parse(window.localStorage.getItem('2dcad.autocorrect') || '{}') || {}; } catch { return {}; } })();
const acOpts = { autocorrect: true, times: 3, content: true, ...(acStore.opts || {}) };
const saveAc = () => { try { acStore.opts = acOpts; window.localStorage.setItem('2dcad.autocorrect', JSON.stringify(acStore)); } catch { /* */ } };
P.AC_OPTS.corrections = { ...(acStore.map || {}) }; if (acStore.opts) Object.assign(P.AC_OPTS, { mid: acOpts.mid !== false, synonyms: acOpts.synonyms !== false });
const recentCmds = [];
try { Object.assign(P.USAGE, JSON.parse(window.localStorage.getItem('2dcad.usage') || '{}') || {}); } catch { /* */ }
Object.assign(P.SYNONYMS, X14.SYNONYMS);
let usageTimer = 0;
function saveUsage() { clearTimeout(usageTimer); usageTimer = setTimeout(() => { try { window.localStorage.setItem('2dcad.usage', JSON.stringify(P.USAGE)); } catch { /* */ } }, 500); if (usageTimer && usageTimer.unref) usageTimer.unref(); }
let PICK_PX = 6, SNAP_PX = 10; /* PICK_PX = PICKBOX (3) scaled for the screen: x2 CSS pixels */ const TRACK_PX = 8, ACQUIRE_MS = 500, MAX_ACQ = 7;
// tracking / overrides / dynamic input / selection options / grips
let trackInfo = null, acquired = [], acqKey = null, acqTimer = null, shiftHeld = false, ctrlHeld = false;
let override = null, pickSeq = null;
const dyn = { field: 0, locks: [null, null], kwOpen: false, kwIdx: 0 };
let selSub = null, selRemoveMode = false, selUndo = [], prevSel = [];
let hoverGrip = null, gripDrag = null;
const ac = { items: [], idx: -1 };
// layouts: per-space views, the paper view while a viewport is active, the selected viewport frame
let viewStore = {}, curKey = 'model', mspace = false, selVp = null, vpDrag = null;
const paperView = new View();

const cv = $('#cv'), ov = $('#ov'), ctx = cv.getContext('2d'), octx = ov.getContext('2d');
const cmdIn = $('#cmd'), promptEl = $('#prompt'), histEl = $('#hist'), tip = $('#tip');

// ------------------------------------------------------------------ doc helpers
function normalizeDoc(d) {
  const n = newDoc();
  if (!d || typeof d !== 'object') return n;
  n.layers = Array.isArray(d.layers) && d.layers.length ? d.layers.map((l) => ({ name: String(l.name), color: +l.color || 7, visible: l.visible !== false, locked: !!l.locked, ...(l.lineweight != null ? { lineweight: l.lineweight } : {}), ...(l.lw != null ? { lw: l.lw } : {}), ...(l.ltype ? { ltype: String(l.ltype) } : {}), ...(l.frozen ? { frozen: true } : {}), ...(l.plot === false ? { plot: false } : {}), ...(typeof l.transp === 'number' && l.transp > 0 ? { transp: l.transp } : {}), ...(l.desc ? { desc: String(l.desc) } : {}), ...(l.xref ? { xref: String(l.xref) } : {}) })) : n.layers;
  if (!n.layers.find((l) => l.name === '0')) n.layers.unshift({ name: '0', color: 7, visible: true, locked: false });
  n.blocks = d.blocks && typeof d.blocks === 'object' ? d.blocks : {};
  n.dimStyle = { ...n.dimStyle, ...(d.dimStyle || {}) };
  if (d.linetypes && typeof d.linetypes === 'object') n.linetypes = { ...n.linetypes, ...d.linetypes };
  for (const k of ['ltscale', 'celtype', 'celweight', 'celtscale', 'lwdisplay', 'lwdefault', 'hatchPatterns', 'cecolor']) if (d[k] != null) n[k] = d[k];
  const seen = new Set();
  n.ents = (Array.isArray(d.ents) ? d.ents : []).filter((e) => e && e.type).map((e) => {
    let id = e.id != null ? String(e.id) : G.newId();
    if (seen.has(id)) id = G.newId();
    seen.add(id);
    return { ...e, id, layer: e.layer != null ? String(e.layer) : '0', color: e.color == null ? 256 : e.color };
  });
  for (const e of n.ents) if (!n.layers.find((l) => l.name === e.layer)) n.layers.push({ name: e.layer, color: 7, visible: true, locked: false });
  n.current = n.layers.find((l) => l.name === d.current) ? d.current : '0';
  if (d.lwdisplay) n.lwdisplay = true;
  for (const k of ['textStyles', 'ctextstyle', 'dimStyles', 'cdimstyle', 'modelPlot', 'layiso', 'insbase', 'groups', 'constraints', 'tableStyles', 'ctablestyle', 'pdmode', 'pdsize', 'cbarHidden', 'dconHidden', 'mlstyles', 'cmlstyle', 'mleaderStyles', 'carry']) if (d[k] != null) n[k] = d[k];
  // layouts: saved files are canonical; a working copy (paper space swapped in) is put back first
  if (Array.isArray(d.layouts)) {
    const src = LY.canonical(d);
    n.layouts = JSON.parse(JSON.stringify(src.layouts)).map((L) => ({ ...L, ents: (Array.isArray(L.ents) ? L.ents : []).filter((e) => e && e.type).map((e) => ({ ...e, id: e.id != null && !seen.has(String(e.id)) ? String(e.id) : G.newId(), layer: e.layer != null ? String(e.layer) : '0', color: e.color == null ? 256 : e.color })) }));
    if (Array.isArray(d._model)) n.ents = (src.ents || []).map((e) => ({ ...e, id: e.id != null ? String(e.id) : G.newId(), layer: e.layer != null ? String(e.layer) : '0', color: e.color == null ? 256 : e.color }));
  } else n.layouts = null;
  n.activeSpace = typeof d.activeSpace === 'string' ? d.activeSpace : 'model';
  LY.ensureLayouts(n, { titleBlock: tbPref(), extents: null });
  for (const L of n.layouts) for (const e of L.ents) if (!n.layers.find((l) => l.name === e.layer)) n.layers.push({ name: e.layer, color: 7, visible: true, locked: false });
  return n;
}
/** reindex() for a list that mostly holds the same objects as prev (undo / redo): only what changed is touched. */
function reindexFrom(prev) {
  const list = doc.ents;
  if (!prev || entById.size !== prev.length || Math.abs(prev.length - list.length) > list.length / 2) { reindex(); return; }
  const drop = (o) => { if (entById.get(o.id) === o) entById.delete(o.id); };
  let i = 0;
  for (let j = 0; j < list.length; j++) {
    const e = list[j];
    if (i < prev.length && prev[i] === e) { i++; continue; }
    if (entById.get(e.id) !== e) { entById.set(e.id, e); continue; }
    while (i < prev.length && prev[i] !== e) drop(prev[i++]);
    if (i < prev.length) i++;
  }
  for (; i < prev.length; i++) drop(prev[i]);
  if (entById.size !== list.length) { reindex(); return; }
  for (const id of [...sel]) if (!entById.has(id)) sel.delete(id);
  if (hoverId && !entById.has(hoverId)) hoverId = null;
}
function reindex() { entById = new Map(doc.ents.map((e) => [e.id, e])); for (const id of [...sel]) if (!entById.has(id)) sel.delete(id); if (hoverId && !entById.has(hoverId)) hoverId = null; }
const bboxOf = (e) => { let b = bbCache.get(e); if (b === undefined) { try { b = G.bbox(e, doc); } catch { b = null; } if (b && !b.every(isFinite)) b = null; bbCache.set(e, b); } return b; };
const snapsOf = (e) => { let s = spCache.get(e); if (s === undefined) { try { s = G.snapPoints(e, doc); } catch { s = null; } spCache.set(e, s); } return s; };
const canon = (d) => LY.canonical(BE.canonical(d));
// ---- spatial index over doc.ents (picking, hover, snaps, selection, view culling)
const spx = new SpatialIndex((e) => bboxOf(e));
let spxList = null, spxState = 2, spxTrust = false; // state: 0 in step, 1 diff against doc.ents, 2 rebuild
function resetGeom() { bbCache = new WeakMap(); spCache = new WeakMap(); spxState = 2; editVer++; clearRenderCaches(); }
function sidx() {
  if (spxState === 2 || !spxList) { spx.build(doc.ents); }
  else if (spxState === 1 || spxList !== doc.ents) spx.sync(doc.ents);
  spxList = doc.ents; spxState = 0; return spx;
}
let ordMap = null, ordList = null, ordAsks = 0;
const ordOf = (e) => { if (!ordMap || ordList !== doc.ents) { ordMap = new Map(); doc.ents.forEach((x, i) => ordMap.set(x, i)); ordList = doc.ents; } const i = ordMap.get(e); return i === undefined ? Infinity : i; };
const viewQuery = (rect) => (doc.ents.length < 2000 || sidx().coversMost(rect) ? null : nearEnts(rect));
const drawRank = (e) => (e ? (e.type === 'image' ? 0 : e.type === 'hatch' ? 1 : 2) * 1e12 + (ordMap && ordList === doc.ents ? ordOf(e) : doc.ents.indexOf(e)) : -1);
/** Candidates near rect from the index, in drawing order. */
function nearEnts(rect) {
  const ix = sidx();
  if (doc.ents.length > 2000 && ix.coversMost(rect)) return doc.ents;
  const out = ix.query(rect);
  if (out.length > 1) {
    // back in drawing order: from the position map when it is current, else by scanning for the few found
    // (the map costs a scan of its own: it is built once the drawing has gone a few queries without an edit)
    if ((ordMap && ordList === doc.ents) || (++ordAsks > 3 && doc.ents.length > 2000)) { ordAsks = 0; out.sort((a, b) => ordOf(a) - ordOf(b)); }
    else if (out.length <= 6) { const at = new Map(out.map((e) => [e, doc.ents.indexOf(e)])); out.sort((a, b) => at.get(a) - at.get(b)); }
    else { const s = new Set(out); return doc.ents.filter((e) => s.has(e)); }
  }
  return out;
}
const isSelectable = (e, anyLock = false) => { if (isoHidden.size && isoHidden.has(e.id)) return false; const L = layerOf(doc, e.layer); if (mspace && doc.activeVp) { const vp = activeVp(); if (vp && vp.frozenLayers && vp.frozenLayers.includes(e.layer)) return false; } return anyLock ? layerPickable(L ? { ...L, locked: false } : L) : layerPickable(L); };

function pushUndo(label) {
  if (app15h && app15h.noteLayers) app15h.noteLayers();
  if (undoCtl.mode === 'None') { redoStack = []; return; }
  if (undoCtl.group != null && undoStack.length > undoCtl.group) { redoStack = []; return; } // inside UNDO BEgin / End: one step for the lot
  { const rec = UD.snapshot(doc); rec.label = label || (undoCtl.group != null ? 'GROUP' : run && !run.grip ? run.disp || run.name : run && run.grip ? 'Grip Edit' : 'Edit'); undoStack.push(rec); } if (undoStack.length > (undoCtl.mode === 'One' ? 1 : UNDO_CAP)) { undoStack.shift(); undoCtl.marks = undoCtl.marks.map((m) => m - 1).filter((m) => m >= 0); } redoStack = [];
}
let editVer = 0;
function changed(full = true) { dirty = true; editVer++; if (full) ordMap = null; if (!spxTrust && spxState === 0) spxState = 1; spxTrust = false; if (full) reindex(); scheduleDraw(true); schedulePanels(); updateTitle(); queueFields(); }
let fieldsQueued = false;
/** Fields re-evaluate once after a burst of edits (object properties update live). */
function queueFields() {
  if (fieldsQueued || !app10) return; fieldsQueued = true;
  setTimeout(() => { fieldsQueued = false; try { if (app10.refreshFields()) { editVer++; spxState = Math.max(spxState, 1); reindex(); scheduleDraw(true); schedulePanels(); } } catch (e) { console.error(e); } }, 0);
}
function replaceDoc(d, fresh = false, keepGeom = false, store = null) {
  if (fresh) { viewStore = store ? { ...store } : {}; curKey = store ? '' : 'model'; mspace = false; } else { syncVpFromView(); captureView(); }
  const oldEnts = doc.ents;
  doc = d; editVer++; if (isoHidden.size && !keepGeom) { isoHidden.clear(); RENDER.hidden = null; } if (keepGeom) { spxState = Math.max(spxState, 1); ordMap = null; posHint.clear(); } else resetGeom(); sel.clear(); hoverId = null; hoverGrip = null; prevSel = []; selVp = null; vpDrag = null;
  if (!Array.isArray(doc.layouts)) LY.ensureLayouts(doc, { titleBlock: tbPref() });
  const lay = curLayout();
  if (!lay) { LY.swapOut(doc); doc.activeSpace = 'model'; delete doc.activeVp; }
  else if (doc.activeVp && !activeVp()) delete doc.activeVp;
  if (lay && !doc.activeVp && !LY.isSwapped(doc)) LY.swapIn(doc, lay.name);
  if (lay && doc.activeVp && LY.isSwapped(doc)) LY.swapOut(doc);
  applyViewForDoc();
  if (keepGeom) reindexFrom(oldEnts); else reindex();
  scheduleDraw(true); schedulePanels(); updateTitle(); refreshChips(); refreshTabs(); refreshStatusSpace(); queueFields();
  if (fresh && doc.ents.length > 20000) warmUp();
}
/** Big drawing just opened: build the spatial index and seal the objects for undo while the user looks at it. */
let warmTimer = 0;
function warmUp() {
  clearTimeout(warmTimer);
  warmTimer = setTimeout(() => { try { sidx(); UD.snapshot(doc); } catch (e) { console.warn(e); } }, 60);
  if (warmTimer && warmTimer.unref) warmTimer.unref();
}

function addEnt(e) { let n = { ...(e.id == null ? currentProps(doc) : {}), ...e, id: G.newId(), layer: e.layer ?? doc.current, color: e.color ?? (e.id == null && doc.cecolor ? doc.cecolor : 256) };
  if (DB.needsInit(doc, n)) n = DB.applyValues(doc, n, n.dyn || {}); // a dynamic block gets its own evaluated copy
  if (app10) n = app10.fieldFix(n, null);
  if (n.type === 'dim') n = withDimRefs(n);
  if (e.id == null && app23h) n = app23h.onNew(n); // dimension variables set at the Command prompt: overrides on new dimensions
  if (app16h && e.id == null) n = app16h.onNew(n);
  doc.ents.push(n); entById.set(n.id, n); if (ordMap) ordMap.set(n, doc.ents.length - 1); idxKeep(() => { spx.add(n); spx.prev.push(n); }); changed(false); return n; }
/** DIMASSOC 2: a new dimension remembers the object snap points it measures, so it follows them. */
function withDimRefs(n) {
  if (n.assoc) n = { ...n }; delete n.assoc;
  let mode = 2; try { mode = getVar('DIMASSOC'); } catch { /* */ }
  if (mode !== 2) return n;
  const pts = ['p1', 'p2', 'c'].map((k) => n[k]).filter(Array.isArray);
  if (!pts.length) return n;
  let bb = [Infinity, Infinity, -Infinity, -Infinity]; for (const q of pts) bb = [Math.min(bb[0], q[0]), Math.min(bb[1], q[1]), Math.max(bb[2], q[0]), Math.max(bb[3], q[1])];
  const tol = 1e-7 * Math.max(1, Math.abs(bb[0]), Math.abs(bb[1]), Math.abs(bb[2]), Math.abs(bb[3]));
  const near = nearEnts([bb[0] - tol, bb[1] - tol, bb[2] + tol, bb[3] + tol]).filter((e) => e.id !== n.id && isVisible(doc, e));
  let refs = null; try { refs = X14.dimRefs(n, near, doc, tol); } catch { refs = null; }
  return refs ? { ...n, assoc: refs } : n;
}
/** Keep the spatial index in step with a small edit (when it already was). */
/** Put a new object in place of the one at position i, keeping the maps and the index in step. */
function swapAt(i, e) {
  const old = doc.ents[i]; if (old === e) return;
  doc.ents[i] = e; entById.set(e.id, e); if (ordMap) ordMap.set(e, i);
  if (spxState === 0 && spxList === doc.ents) { spx.remove(old); spx.add(e); spx.prev[i] = e; } else spxState = Math.max(spxState, 1);
  spxTrust = true;
}
function idxKeep(f) { if (spxState === 0 && spxList === doc.ents) { f(); spxTrust = true; } }
/** Position of an entity (by id) in doc.ents: a cached guess checked before the linear search. */
const posHint = new Map();
let posMiss = 0;
function posOf(id) {
  const g = posHint.get(id); if (g !== undefined && doc.ents[g] && doc.ents[g].id === id) return g;
  const e = entById.get(id);
  // a few lookups: a scan for the object (fast pointer compares); many (a big edit): one map of every position
  if (doc.ents.length < 2000 || ++posMiss < 16) { const i = e && doc.ents[0] !== undefined ? doc.ents.indexOf(e) : -1; return i >= 0 ? i : doc.ents.findIndex((x) => x.id === id); }
  posMiss = 0; posHint.clear(); doc.ents.forEach((x, i) => posHint.set(x.id, i));
  const h = posHint.get(id); return h === undefined ? -1 : h;
}
function updateEnt(e) {
  const i = posOf(e.id);
  if (i >= 0) { const old = doc.ents[i]; if (app10) e = app10.fieldFix(e, old); doc.ents[i] = e; entById.set(e.id, e); if (ordMap) ordMap.set(e, ordMap.get(old)); idxKeep(() => { spx.remove(old); spx.add(e); spx.prev[i] = e; }); noteTouched(old, e); changed(false); }
}
function removeIds(ids) {
  const s = new Set(ids), was = doc.ents, inStep = spxState === 0 && spxList === was;
  doc.ents = doc.ents.filter((e) => !s.has(e.id));
  if (inStep) { for (const e of was) if (s.has(e.id)) spx.remove(e); spx.notePrev(doc.ents); spxList = doc.ents; spxTrust = true; }
  for (const id of s) { touched.add(id); removedIds.add(id); entById.delete(id); sel.delete(id); }
  if (hoverId && s.has(hoverId)) hoverId = null;
  ordMap = null; queueFlush(); changed(false);
}
function replaceEnt(id, ents) {
  const i = posOf(id); if (i < 0) return [];
  const o = doc.ents[i];
  const out = ents.map((e) => ({ ...e, id: G.newId(), layer: e.layer ?? o.layer, color: e.color ?? o.color }));
  doc.ents.splice(i, 1, ...out); idxKeep(() => { spx.remove(o); for (const e of out) spx.add(e); spx.prev.splice(i, 1, ...out); });
  posHint.clear(); touched.add(id); removedIds.add(id); queueFlush(); changed(); return out;
}
// ---- follow-up after edits: associative hatches, constraints, groups (run once the edit's own changes are in)
const touched = new Set(), removedIds = new Set();
let flushQueued = false, flushing = false;
const geomKey = (e) => JSON.stringify(e, (k, v) => (k === 'color' || k === 'layer' || k === 'ltype' || k === 'lw' || k === 'ltscale' || k === 'transp' || k === 'pattern' || k === 'scale' || k === 'angle' || k === 'grad' || k === 'style' || k === 'origin' ? undefined : v));
function noteTouched(old, e) {
  if (flushing) return;
  if (old && e.type === 'hatch' && old.type === 'hatch' && JSON.stringify(old.loops) === JSON.stringify(e.loops)) return; // a property edit
  if (old && old.type === e.type && geomKey(old) === geomKey(e)) return;
  touched.add(e.id); queueFlush();
}
function queueFlush() { if (!flushQueued) { flushQueued = true; queueMicrotask(flushEdits); } }
function flushEdits() {
  flushQueued = false;
  if (!touched.size) return;
  const t = new Set(touched), gone = new Set(removedIds);
  touched.clear(); removedIds.clear();
  flushing = true;
  try {
    let any = false;
    if (gone.size) {
      const has = (id) => !gone.has(id);
      const g2 = GP.prune(doc.groups, has);
      if (g2 !== doc.groups) { if (g2 && g2.length) doc.groups = g2; else delete doc.groups; any = true; }
      if (doc.constraints && doc.constraints.some((k) => k.refs.some((r) => gone.has(r.id)))) {
        doc.constraints = doc.constraints.filter((k) => !k.refs.some((r) => gone.has(r.id)));
        if (!doc.constraints.length) delete doc.constraints; any = true;
      }
    }
    if (doc.constraints && doc.constraints.length && K.touching(doc.constraints, t).length) {
      const r = K.solve(new Map(doc.ents.map((e) => [e.id, e])), doc.constraints, { prefer: t });
      for (const e of r.ents.values()) { const i = posOf(e.id); if (i >= 0) { swapAt(i, e); t.add(e.id); any = true; } }
      if (!r.ok) echo('Some constraints could not be met after that change.', 'err');
    }
    if (doc.ents.some(AS.isAssoc)) {
      for (const h of AS.refreshAssoc(doc.ents, t, doc)) { const i = posOf(h.id); if (i >= 0) { swapAt(i, h); any = true; } }
    }
    // associative dimensions follow the objects they measure
    for (let i = 0; i < doc.ents.length; i++) {
      const d = doc.ents[i]; if (d.type !== 'dim' || !d.assoc) continue;
      const ids = d.assoc.circ ? [d.assoc.circ] : Object.values(d.assoc).map((r) => r.id);
      if (!ids.some((id) => t.has(id))) continue;
      if (ids.some((id) => gone.has(id))) { const n = { ...d, assocLost: true }; delete n.assoc; swapAt(i, n); any = true; continue; } // the annotation monitor flags it
      let n = null; try { n = X14.followDim(d, (id) => entById.get(id), doc); } catch { n = null; }
      if (n) { swapAt(i, n); any = true; }
    }
    // center marks and center lines (CENTERMARK, CENTERLINE) follow their circles and lines
    for (let i = 0; i < doc.ents.length; i++) {
      const e = doc.ents[i], f = e.cfollow; if (!f) continue;
      const ids = f.src ? [f.src] : [f.a, f.b]; if (!ids.some((id) => t.has(id))) continue;
      if (ids.some((id) => gone.has(id) || !entById.get(id))) { const n = { ...e }; delete n.cfollow; swapAt(i, n); any = true; continue; }
      let g = null; try { g = f.src ? X15.centerMarkEnts(entById.get(f.src), f.sz, f.ext)[f.i] : X15.centerLineOf(entById.get(f.a), entById.get(f.b), f.ext); } catch { g = null; }
      if (g) { swapAt(i, { ...e, ...g, id: e.id, layer: e.layer, cfollow: f }); any = true; }
    }
    if (any) changed(false); // the objects were swapped one by one (index and maps kept in step)
  } catch (er) { console.warn(er); } finally { flushing = false; }
}

// ------------------------------------------------------------------ command line output
let echoSeq = 0;
function echo(text, cls = '') {
  try { if (cls !== 'err' && cls !== 'cmd' && sessionVars.NOMUTT === 1) return; } catch { /* booting */ } // NOMUTT 1: no messages
  echoSeq++;
  const d = h('div', cls ? { class: cls } : {}); d.textContent = text; histEl.appendChild(d);
  while (histEl.childNodes.length > 400) histEl.removeChild(histEl.firstChild);
  histEl.scrollTop = histEl.scrollHeight;
  if (shell) shell.peek();
}
const SEL_SUB_PROMPTS = { W: ['First corner', 'Opposite corner'], C: ['First corner', 'Opposite corner'], F: ['First fence point', 'Next fence point (Enter to finish)'], WP: ['First polygon point', 'Next polygon point (Enter to finish)'], CP: ['First polygon point', 'Next polygon point (Enter to finish)'] };
function promptText() {
  if (!pending) return '';
  if (selSub && SEL_SUB_PROMPTS[selSub.mode]) return SEL_SUB_PROMPTS[selSub.mode][selSub.pts.length ? 1 : 0] + ':';
  if (selSub) return (selSub.mode === 'G' ? 'Enter group name' : selSub.pts.length ? 'Specify opposite corner' : 'Specify first corner') + ':';
  if (pending.subPrompt) return pending.subPrompt + ':';
  if (pending.kind === 'select' && selRemoveMode) return 'Remove objects:';
  return pending.prompt;
}
const activeKeywords = () => (pending && !selSub && !pending.subPrompt ? pending.opts.keywords || [] : []);
function showPrompt() {
  ov.classList.toggle('panmode', !!pending && pending.kind === 'pan');
  ov.classList.toggle('brush', !!pending && pending.kind === 'select' && !!pending.opts.brush);
  promptEl.innerHTML = '';
  const pre = run && !run.grip && !run.quiet ? `${run.transparent ? '>>' : ''}${run.disp || run.name} ` : '';
  if (cmdIn) cmdIn.placeholder = !pending && !run ? 'Type a command' : '';
  if (!pending) { promptHist = ''; promptEl.textContent = run ? `${pre.trim() || '**'}` : 'Command:'; return; }
  if (pending.kind === 'string' && pending.opts && pending.opts.inplace) { promptHist = ''; promptEl.textContent = run ? (run.disp || run.name) : ''; return; } // the in-place text editor is open: only the command name
  let t = promptText(); const kws = activeKeywords();
  if (override) t = `${t.replace(/:\s*$/, '')} (${T.OVERRIDE_LABELS[override] || override} snap)`;
  const pp = X20.promptParts(t, kws);
  promptHist = `${run && run.transparent ? '>>' : ''}${pp.line}`;
  const head = h('span'); head.textContent = `${pre}${pp.text}`;
  promptEl.appendChild(head);
  if (pp.opts.length) { // options as separate words, the letters that pick them highlighted
    promptEl.appendChild(document.createTextNode(' ['));
    pp.opts.forEach((k, i) => {
      if (i) promptEl.appendChild(document.createTextNode(' '));
      const a = h('span', { class: 'kw', title: `Choose ${k}` });
      for (const [txt, key] of X20.keywordRuns(k)) { const r = h('span', key ? { class: 'kwk' } : {}); r.textContent = txt; a.appendChild(r); }
      if (!a.childNodes.length || a.textContent === '') a.textContent = k;
      a.onclick = () => { if (kws.includes(k)) { echoInput(k); resolvePending(k); } else submitInput(k); };
      promptEl.appendChild(a);
    });
    promptEl.appendChild(document.createTextNode(']'));
  }
  if (pp.tail) promptEl.appendChild(document.createTextNode(pp.tail));
  if (pp.def) promptEl.appendChild(document.createTextNode(` ${pp.def}`));
  promptEl.appendChild(document.createTextNode(':'));
}
let promptHist = '';
/** The history line of the prompt being answered: no command-name prefix, options with slashes. */
const histPrompt = () => (pending && promptHist ? promptHist : promptEl.textContent);
let typedEcho = -1; // history length right after a typed answer (a following message stands on its own line)
const echoInput = (s) => { if (pending && pending.opts && pending.opts.inplace && pending.kind === 'string') return; echo(`${histPrompt()}${s === '' ? '' : ` ${s}`}`, 'cmd'); typedEcho = echoSeq; };

// ------------------------------------------------------------------ command runner
const IMMEDIATE = {
  UNDO: () => undo(), REDO: () => redo(), ZE: () => zoomExtents(), NEW: () => (APPCMDS.NEW ? startRun('NEW', APPCMDS.NEW) : fileNew()),
  OPEN: () => (getVar('FILEDIA') === 0 && APPCMDS['-OPEN'] ? startRun('OPEN', APPCMDS['-OPEN']) : fileOpen()), // FILEDIA 0: the file name is typed on the command line
  SAVE: () => fileSave(false), SAVEAS: () => (getVar('FILEDIA') === 0 && APPCMDS['-SAVEAS'] ? startRun('SAVEAS', APPCMDS['-SAVEAS']) : fileSave(true)),
  ACTUSERINPUT: () => { if (!app9.recorder.on) { echo('ACTUSERINPUT works while an action is being recorded (ACTRECORD).'); return; } app9.recorder.push(';PAUSE'); echo('The action will wait for input here when played back.'); }, EXPORTDXF: () => exportDXF(), EXPORTDWG: () => exportDWG(), EXPORTSVG: () => exportDialog('svg'),
  EXPORTPDF: () => exportDialog('pdf'), PRINT: () => runCommand('PLOT'), HELP: () => toggleHelp(),
  CLOSE: () => closeTab(onStart ? -1 : curTab), REGEN: () => regen(),
  PROPERTIES: () => showPalette('props', true), COMMANDLINE: () => toggleCmdLine(), SELECTALL: () => selectAll(),
  RESETPALETTES: () => resetPalettes(),
};
const TRANSPARENT = new Set(['ZE', 'HELP', 'REGEN', 'PROPERTIES', 'COMMANDLINE', 'SELECTALL', 'RESETPALETTES', 'ACTUSERINPUT']);
// commands that may run inside another one when typed with a leading apostrophe ('Z, 'P ...)
const NESTABLE = new Set(['ZOOM', 'PAN', 'ZE', 'REGEN', 'HELP', 'DIST', 'ID', 'SETVAR', 'DYNMODE', 'POLARANG', 'ORTHOMODE', 'SNAPMODE', 'GRIDMODE', 'OSNAPMODE', 'TRACKMODE', 'POLARMODE', 'LWDISPLAY', 'CURSORSIZE', 'RIGHTCLICK_ENTER']);

// settings that can be typed by name
const flag = (k) => ({ get: () => (toggles[k] ? 1 : 0), set: (v) => setToggle(k, !!v) });
const SYSVARS = {
  ATTMODE: { get: () => (doc.attmode == null ? 1 : doc.attmode), set: (v) => { const n = +v; if (![0, 1, 2].includes(n)) throw new Error('Requires an integer between 0 and 2.'); if (n === 1) delete doc.attmode; else doc.attmode = n; scheduleDraw(true); } },
  ORTHOMODE: flag('ortho'), SNAPMODE: flag('snap'), GRIDMODE: flag('grid'), OSNAPMODE: flag('osnap'),
  TRACKMODE: flag('otrack'),
  LWDISPLAY: { get: () => (doc.lwdisplay ? 1 : 0), set: (v) => setToggle('lwt', !!v) },
  CURSORSIZE: { get: () => settings.cursorSize, set: (v) => { if (!(v >= 1 && v <= 100)) throw new Error('Crosshair size must be 1 to 100 (percent of the drawing area).'); settings.cursorSize = Math.round(v); saveToggles(); refreshChips(); scheduleDraw(); } },
  RIGHTCLICK_ENTER: { get: () => (settings.rightEnter ? 1 : 0), set: (v) => { settings.rightEnter = !!v; saveToggles(); echo(v ? 'Right-click now acts as Enter.' : 'Right-click now opens the shortcut menu.'); } },
  PICKSTYLE: { get: () => (toggles.pickstyle ? 1 : 0), set: (v) => setToggle('pickstyle', !!v) },
  SELECTIONCYCLING: { get: () => (toggles.selcycle ? 2 : 0), set: (v) => setToggle('selcycle', !!v) },
  HPGAPTOL: { get: () => settings.hpGapTol || 0, set: (v) => { if (!(v >= 0 && v <= 5000)) throw new Error('Gap tolerance runs from 0 to 5000.'); settings.hpGapTol = v; echo(v ? `Hatch boundaries may have gaps up to ${P.fmt(v)}.` : 'Hatch boundaries must be closed.'); } },
  TRIMMODE: { get: () => (settings.trimmode === 0 ? 0 : 1), set: (v) => { if (v !== 0 && v !== 1) throw new Error('TRIMMODE is 0 or 1.'); settings.trimmode = v; echo(v ? 'Fillet and chamfer trim the objects.' : 'Fillet and chamfer leave the objects as they are.'); } },
  POLARANG: { get: () => settings.polarAng, set: (v) => { if (!(v > 0 && v < 360)) throw new Error('Angle step must be between 0 and 360.'); settings.polarAng = v; saveToggles(); refreshChips(); echo(`Polar step ${P.fmt(v)}°`); } },
};
async function sysvarCmd(c, name) {
  const sv = SYSVARS[name];
  const v = await c.string(`Enter new value for ${name} <${P.fmt(sv.get())}>:`, { default: '' });
  if (v == null || String(v).trim() === '') return;
  const n = P.parseNumber(v);
  if (!isFinite(n)) { echo('Requires a number.', 'err'); return; }
  try { sv.set(n); } catch (e) { echo(e.message, 'err'); }
}
const APPCMDS = {
  async SELECT(c) {
    const ids = await c.select('Select objects:');
    if (!ids || !ids.length) { echo('Nothing selected.'); return; }
    prevSel = ids.slice(); sel.clear(); selChanged();
    echo(`${ids.length} object(s) kept as the Previous set.`);
  },
  async SETVAR(c) {
    const n = await c.string('Enter setting name or [?]:', { default: '' });
    const k = String(n || '').trim().toUpperCase();
    if (!k) return;
    if (k === '?') {
      const pat = await c.string('Enter variable(s) to list <*>:', { default: '*' }); const re = X14.wildcard(pat || '*');
      for (const nm of allVarNames().filter((x) => re.test(x))) { let v; try { v = AN.DIMVARS[nm] && !VDEF.has(nm) && !SYSVARS[nm] ? AN.dimVarValue(AN.dimStyleOf(doc, { style: doc.cdimstyle }), nm) : getVar(nm); } catch { v = ''; } echo(`${nm.padEnd(16)} ${X14.showVar(v ?? '')}${VDEF.get(nm) && VDEF.get(nm)[3] === 'read-only' ? '  (read only)' : ''}`); }
      return;
    }
    if (APPCMDS[k] && (SYSVARS[k] || VDEF.has(k))) { await (SYSVARS[k] ? sysvarCmd(c, k) : varCmd(c, k)); return; }
    if (AN.DIMVARS[k] && CMDS[k]) { await CMDS[k](c); return; }
    echo(`Unknown variable name "${k}". Type SETVAR then ? for a list.`, 'err');
  },
};
Object.assign(APPCMDS, {
  async COPYCLIP(c) {
    const ids = await c.select('Select objects:');
    if (!ids || !ids.length) { echo('Nothing selected.'); return; }
    clipStore(ids); echo(`${ids.length} object(s) copied to the clipboard.`);
  },
  async CUTCLIP(c) {
    const ids = await c.select('Select objects:');
    if (!ids || !ids.length) { echo('Nothing selected.'); return; }
    clipStore(ids); c.remove(ids); sel.clear(); selChanged(); echo(`${ids.length} object(s) cut to the clipboard.`);
  },
  async PASTECLIP(c) {
    const cb = getClip();
    if (!cb || !cb.ents.length) { echo('The clipboard is empty.'); return; }
    const moved = (q, cap) => {
      const M = G.matTranslate(q[0] - cb.base[0], q[1] - cb.base[1]); const out = [];
      for (const e of cap ? cb.ents.slice(0, cap) : cb.ents) { try { out.push(G.transform(e, M)); } catch { /* skip */ } }
      return out;
    };
    const p = await c.point('Specify insertion point:', { preview: (q) => moved(q, 400) });
    if (!Array.isArray(p)) return;
    pasteEnts(c, cb, p, true);
  },
});
/** Put the clipboard's objects into the drawing: at point p (base point there) or, with atBase false, where they were. */
function pasteEnts(c, cb, p, atBase) {
  {
    const moved = (q) => { const d = atBase ? [q[0] - cb.base[0], q[1] - cb.base[1]] : [0, 0]; const M = G.matTranslate(d[0], d[1]); const out = []; for (const e of cb.ents) { try { out.push(G.transform(e, M)); } catch { /* skip */ } } return out; };
    const missingBlocks = Object.entries(cb.blocks || {}).filter(([nm]) => !(doc.blocks || {})[nm]);
    for (const [nm, def] of missingBlocks) c.setBlock(nm, JSON.parse(JSON.stringify(def)));
    const needLayers = [...new Set(cb.ents.map((e) => e.layer))].filter((nm) => nm && !doc.layers.some((l) => l.name === nm));
    if (needLayers.length) c.editDoc((d) => { d.layers = [...d.layers, ...needLayers.map((nm) => ({ name: nm, color: 7, visible: true, locked: false }))]; });
    const made = moved(p).map((e) => c.add(e).id);
    sel.clear(); selChanged(); prevSel = made.slice();
    echo(`${made.length} object(s) pasted.`);
  }
}
Object.assign(APPCMDS, {
  async LAYMCH(c) {
    const ids = await c.select('Select objects to be changed:');
    if (!ids || !ids.length) { echo('Nothing selected.'); return; }
    const t = await c.entity('Select object on destination layer:');
    if (!t || typeof t === 'string') return;
    const L = t.ent.layer; let n = 0;
    for (const id of ids) { const e = c.get(id); if (e && e.layer !== L) { c.update({ ...e, layer: L }); n++; } }
    echo(`${n} object(s) changed to layer "${L}".`); c.clearSel();
  },
  async ISOLATEOBJECTS(c) {
    const ids = await c.select('Select objects to isolate:');
    if (!ids || !ids.length) { echo('Nothing selected.'); return; }
    setIsolation(ids, 'isolate'); echo(`${ids.length} object(s) isolated. UNISOLATEOBJECTS shows the rest again.`);
  },
  async HIDEOBJECTS(c) {
    const ids = await c.select('Select objects to hide:');
    if (!ids || !ids.length) { echo('Nothing selected.'); return; }
    setIsolation([...isoHidden, ...ids], 'hide'); echo(`${ids.length} object(s) hidden. UNISOLATEOBJECTS shows them again.`);
  },
  UNISOLATEOBJECTS() { const n = isoHidden.size; setIsolation([], null); echo(n ? 'Object isolation ended.' : 'No objects are isolated or hidden.'); },
  CLEANSCREENON() { cleanScreen(true); },
  CLEANSCREENOFF() { cleanScreen(false); },
});
for (const k of Object.keys(SYSVARS)) APPCMDS[k] = (c) => sysvarCmd(c, k);
// ---- the full system variable table (r14lib VAR_DEFS): drawing values in doc.vars, user values in this browser
const userVars = (() => { try { return JSON.parse(window.localStorage.getItem('2dcad.vars') || '{}') || {}; } catch { return {}; } })();
const sessionVars = {};
const saveUserVars = () => { try { window.localStorage.setItem('2dcad.vars', JSON.stringify(userVars)); } catch { /* */ } };
// 0.20: Midpoint joined the running snaps. An OSMODE kept from the old default (4133, which the Drafting Settings OK button
// could save without the user choosing it) moves to the new default once; a value chosen after this stays as chosen.
try { const ls = window.localStorage; if (ls && !ls.getItem('2dcad.osm20')) { if (userVars.OSMODE === 4133) { userVars.OSMODE = X14.OSMODE_DEFAULT; saveUserVars(); } ls.setItem('2dcad.osm20', '1'); } } catch { /* no storage */ }
const VDEF = new Map(X14.VAR_DEFS.map((d) => [d[0], d]));
const dvar = (n) => { const v = doc.vars && doc.vars[n]; return v === undefined ? VDEF.get(n)[1] : v; };
const setDvar = (n, v) => { if (run && run.alive && !run.mutated) { pushUndo(); run.mutated = true; } doc.vars = { ...(doc.vars || {}), [n]: v }; dirty = true; };
const SPECIAL = {
  OSMODE: { get: () => (userVars.OSMODE ?? X14.OSMODE_DEFAULT) | (toggles.osnap ? 0 : X14.OSMODE_OFF), set: (v) => { userVars.OSMODE = v & 16383; saveUserVars(); setToggle('osnap', !(v & X14.OSMODE_OFF)); } },
  CLAYER: { get: () => doc.current, set: (v) => { const L = doc.layers.find((l) => l.name.toLowerCase() === String(v).toLowerCase()); if (!L) throw new Error(`Layer "${v}" not found.`); doc.current = L.name; refreshLayers(); } },
  TEXTSTYLE: { get: () => doc.ctextstyle || 'Standard', set: (v) => { doc.ctextstyle = v; } },
  READONLY: { get: () => (readOnly ? 1 : 0) },
  CANNOSCALE: { get: () => doc.cannoscale || '1:1', set: (v) => { if (app16h) app16h.setAnnoScale(String(v)); else doc.cannoscale = v; } },
  DIMSTYLE: { get: () => doc.cdimstyle || 'Standard' },
  LTSCALE: { get: () => doc.ltscale ?? 1, set: (v) => { if (!(v > 0)) throw new Error('Requires a positive value.'); doc.ltscale = v; resetGeom(); scheduleDraw(true); } },
  CECOLOR: { get: () => (doc.cecolor ? String(doc.cecolor) : 'BYLAYER'), set: (v) => { const n = /^bylayer$/i.test(v) ? 256 : /^byblock$/i.test(v) ? 0 : parseInt(v, 10); if (!(n >= 0 && n <= 256)) throw new Error('Requires a color number 1-255, BYLAYER or BYBLOCK.'); if (n === 256) delete doc.cecolor; else doc.cecolor = n; } },
  CELTYPE: { get: () => doc.celtype || 'ByLayer', set: (v) => { doc.celtype = v; } },
  CTABLESTYLE: { get: () => doc.ctablestyle || 'Standard', set: (v) => { const n = String(v); if (n.toLowerCase() !== 'standard' && !((doc.tableStyles || {})[n])) throw new Error(`Table style "${n}" not found.`); if (n.toLowerCase() === 'standard') delete doc.ctablestyle; else doc.ctablestyle = n; } },
  DWGNAME: { get: () => fileName }, DWGPREFIX: { get: () => '' },
  POLARMODE: { get: () => ((userVars.POLARBITS ?? 0) & ~1) | (settings.polarRel ? 1 : 0), set: (v) => { if (!(v >= 0 && v <= 15) || !Number.isInteger(v)) throw new Error('Requires an integer between 0 and 15.'); userVars.POLARBITS = v; settings.polarRel = !!(v & 1); saveUserVars(); } },
  DATE: { get: () => { const t = Date.now(); return 2440587.5 + t / 86400000; } }, MILLISECS: { get: () => Math.round(performance.now()) },
  TILEMODE: { get: () => (curLayout() ? 0 : 1), set: (v) => { if (v !== 0 && v !== 1) throw new Error('TILEMODE is 0 or 1.'); if (v === 1) setSpace('Model'); else if (!curLayout()) { const L = (doc.layouts || [])[Math.max(0, (doc.layouts || []).findIndex((l) => l.name === lastLayoutName))]; if (L) setSpace(L.name); } } },
  FILLMODE: { get: () => (doc.fillmode === 0 ? 0 : 1), set: (v) => { if (run && run.alive && !run.mutated) { pushUndo(); run.mutated = true; } if (v) delete doc.fillmode; else doc.fillmode = 0; resetGeom(); } },
  QTEXTMODE: { get: () => (doc.qtextmode ? 1 : 0), set: (v) => { if (run && run.alive && !run.mutated) { pushUndo(); run.mutated = true; } if (v) doc.qtextmode = 1; else delete doc.qtextmode; resetGeom(); } },
  XDWGFADECTL: { get: () => userVars.XDWGFADECTL ?? 70, set: (v) => { if (!(v >= -90 && v <= 90)) throw new Error('Requires an integer between -90 and 90.'); userVars.XDWGFADECTL = v; saveUserVars(); RENDER.xfade = v > 0 ? v : 0; } }, LASTPOINT: { get: () => (lastPt || [0, 0]).slice(), set: (v) => { lastPt = v; } },
  CDATE: { get: () => { const d = new Date(), z = (n) => String(n).padStart(2, '0'); return +`${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}.${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`; } },
  VIEWCTR: { get: () => [view.cx, view.cy] }, VIEWSIZE: { get: () => (view.scale > 0 ? view.h / view.scale : 0) }, SCREENSIZE: { get: () => [Math.round(view.w), Math.round(view.h)] },
  CTAB: { get: () => (curLayout() ? curLayout().name : 'Model'), set: (v) => { if (!setSpace(String(v))) throw new Error(`No tab named "${v}".`); } },
  HANDSEED: { get: () => (LY.modelEnts(doc).length + (doc.layers || []).length + 256).toString(16).toUpperCase() }, TDCREATE: { get: () => { const t = (doc.vars && doc.vars.TDCREATE) || Date.now(); return +(t / 86400000 + 2440587.5).toFixed(8); } },
  RIBBONSTATE: { get: () => ($('#ribbon') && $('#ribbon').hidden ? 0 : 1) }, CLISTATE: { get: () => (palState.cmdline === false ? 0 : 1) },
  EXTMIN: { get: () => { const b = docExtents(); return b ? [b[0], b[1]] : [0, 0]; } }, EXTMAX: { get: () => { const b = docExtents(); return b ? [b[2], b[3]] : [0, 0]; } },
  APERTURE: { get: () => SNAP_PX, set: (v) => { SNAP_PX = v; userVars.APERTURE = v; opt9.aperture = v; saveUserVars(); } },
  PICKBOX: { get: () => PICK_PX / 2, set: (v) => { PICK_PX = Math.max(1, v * 2); userVars.PICKBOX = v; opt9.pickbox = v; saveUserVars(); } },
  GRIPSIZE: { get: () => GRIP_PX, set: (v) => { GRIP_PX = v; userVars.GRIPSIZE = v; saveUserVars(); } },
  LUNITS: 'lunits', LUPREC: 'luprec', AUNITS: 'aunits', AUPREC: 'auprec', ANGDIR: 'angdir', INSUNITS: 'insunits',
  ANGBASE: { get: () => P.deg(X14.unitsOf(doc).angbase), set: (v) => { doc.units = { ...X14.unitsOf(doc), angbase: P.rad(v) }; unitsChanged(); } },
  DBLCLKEDIT: { get: () => (opt9.dblEdit === false ? 0 : userVars.DBLCLKEDIT ?? 1), set: (v) => { userVars.DBLCLKEDIT = v; opt9.dblEdit = !!v; saveUserVars(); } },
  SELECTIONPREVIEW: { get: () => (opt9.selPreview === false ? 0 : userVars.SELECTIONPREVIEW ?? 3), set: (v) => { userVars.SELECTIONPREVIEW = v; opt9.selPreview = v > 0; saveUserVars(); } },
  // round 15
  DYNMODE: { get: () => { const b = userVars.DYNBITS ?? 3; return toggles.dyn ? b : userVars.DYNZERO ? 0 : -b; }, set: (v) => { if (!(v >= -3 && v <= 3) || !Number.isInteger(v)) throw new Error('Requires an integer between -3 and 3.'); if (v) { userVars.DYNBITS = Math.abs(v); delete userVars.DYNZERO; } else userVars.DYNZERO = 1; saveUserVars(); setToggle('dyn', v > 0); } },
  AUTOSNAP: { get: () => ((userVars.AUTOSNAP ?? 63) & ~24) | (toggles.polar ? 8 : 0) | (toggles.otrack ? 16 : 0), set: (v) => { userVars.AUTOSNAP = v; saveUserVars(); if (!!(v & 8) !== !!toggles.polar) setToggle('polar', !!(v & 8)); if (!!(v & 16) !== !!toggles.otrack) setToggle('otrack', !!(v & 16)); } },
  CELWEIGHT: { get: () => (doc.celweight == null ? -1 : doc.celweight), set: (v) => { if (!(v >= -3 && v <= 211)) throw new Error('Requires -1, -2, -3 or a lineweight in mm x 100.'); if (v === -1) delete doc.celweight; else doc.celweight = v; } },
  CETRANSPARENCY: { get: () => (doc.cetransp == null ? 'ByLayer' : String(doc.cetransp)), set: (v) => { const t = String(v).trim(); if (/^bylayer$/i.test(t)) delete doc.cetransp; else if (/^byblock$/i.test(t)) doc.cetransp = 'ByBlock'; else { const n = +t; if (!(n >= 0 && n <= 90)) throw new Error('Requires ByLayer, ByBlock or 0-90.'); doc.cetransp = n; } } },
  SNAPSTYL: { get: () => (toggles.iso ? 1 : 0), set: (v) => setToggle('iso', v === 1) },
  CONSTRAINTINFER: { get: () => (toggles.infer ? 1 : 0), set: (v) => setToggle('infer', !!v) },
  SAVETIME: { get: () => (opt9.autosave ?? 10), set: (v) => { if (!(v >= 0 && v <= 600)) throw new Error('Requires 0 to 600 minutes.'); opt9.autosave = v; if (app9 && app9.setOptions) try { app9.setOptions({ ...opt9 }); } catch { /* */ } } },
  LAYLOCKFADECTL: { get: () => userVars.LAYLOCKFADECTL ?? 50, set: (v) => { userVars.LAYLOCKFADECTL = v; saveUserVars(); RENDER.lockFade = v > 0 ? v / 100 : 0; } },
  SELECTIONEFFECT: { get: () => userVars.SELECTIONEFFECT ?? 1, set: (v) => { userVars.SELECTIONEFFECT = v; saveUserVars(); RENDER.selEffect = v; } },
};
function docExtents() { let b = null; for (const e of doc.ents) { const q = bboxOf(e); if (q) b = b ? [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[2]), Math.max(b[3], q[3])] : q.slice(); } return b; }
function getVar(n) {
  n = String(n).toUpperCase();
  if (SYSVARS[n]) return SYSVARS[n].get();
  const sp = SPECIAL[n];
  if (typeof sp === 'string') return X14.unitsOf(doc)[sp];
  if (sp) return sp.get();
  const d = VDEF.get(n); if (!d) return undefined;
  if (d[3] === 'drawing') return dvar(n);
  if (d[3] === 'user') return userVars[n] ?? d[1];
  return sessionVars[n] ?? d[1];
}
function setVar(n, v) {
  n = String(n).toUpperCase();
  if (SYSVARS[n]) { SYSVARS[n].set(v); return; }
  const sp = SPECIAL[n], d = VDEF.get(n);
  if (typeof sp === 'string') { doc.units = { ...X14.unitsOf(doc), [sp]: v }; dirty = true; unitsChanged(); return; }
  if (sp) { if (!sp.set) throw new Error(`${n} is read-only.`); sp.set(v); dirty = true; refreshChips(); scheduleDraw(true); return; }
  if (!d) throw new Error(`Unknown variable "${n}".`);
  if (d[3] === 'read-only') throw new Error(`${n} is read-only.`);
  if (d[3] === 'drawing') setDvar(n, v); else if (d[3] === 'user') { userVars[n] = v; saveUserVars(); } else sessionVars[n] = v;
  if (/^(SNAPUNIT|GRIDUNIT|GRIDMAJOR|GRIDSTYLE|PSLTSCALE|LIMMIN|LIMMAX)$/.test(n)) scheduleDraw(true);
  if (n === 'QPMODE') refreshChips();
  if (n === 'VPCONTROL' || n === 'NAVBARDISPLAY') refreshVpCtl();
  if (n === 'LAYOUTTAB') { try { app21h.applyLayoutTab(); } catch { /* booting */ } }
}
function unitsChanged() { dirty = true; refreshChips(); schedulePanels(); scheduleDraw(); }
// settings that commands read through c.st keep their old names but live in the drawing / the table
for (const [k, n] of [['textH', 'TEXTSIZE'], ['filletR', 'FILLETRAD'], ['chamD1', 'CHAMFERA'], ['chamD2', 'CHAMFERB'], ['dnIn', 'DONUTID'], ['dnOut', 'DONUTOD']]) Object.defineProperty(settings, k, { get: () => dvar(n), set: (v) => setDvar(n, v), enumerable: true });
Object.defineProperty(settings, 'polarRel', { get: () => !!userVars.POLARREL, set: (v) => { userVars.POLARREL = v ? 1 : 0; saveUserVars(); }, enumerable: true, configurable: true });
// the hatch defaults the HATCH command keeps in c.st are the saved HP* variables
Object.defineProperty(settings, 'hpName', { get: () => dvar('HPNAME'), set: (v) => { if (v !== dvar('HPNAME')) setDvar('HPNAME', v); }, enumerable: true, configurable: true });
Object.defineProperty(settings, 'hpScale', { get: () => dvar('HPSCALE'), set: (v) => { if (v !== dvar('HPSCALE')) setDvar('HPSCALE', v); }, enumerable: true, configurable: true });
Object.defineProperty(settings, 'hpAng', { get: () => P.rad(dvar('HPANG') || 0), set: (v) => { const d = P.deg(v || 0); if (Math.abs(d - (dvar('HPANG') || 0)) > 1e-12) setDvar('HPANG', d); }, enumerable: true, configurable: true });
{ const IS = ['normal', 'outer', 'ignore']; Object.defineProperty(settings, 'hpStyle', { get: () => IS[dvar('HPISLANDDETECTION')] || 'outer', set: (v) => { const n = IS.indexOf(v); if (n >= 0 && n !== dvar('HPISLANDDETECTION')) setDvar('HPISLANDDETECTION', n); }, enumerable: true, configurable: true }); } // HPISLANDDETECTION (1 = Outer)
Object.defineProperty(settings, 'hpAssoc', { get: () => dvar('HPASSOC') !== 0, set: (v) => { const n = v === false ? 0 : 1; if (n !== dvar('HPASSOC')) setDvar('HPASSOC', n); }, enumerable: true, configurable: true });
Object.defineProperty(settings, 'hpTransp', { get: () => { const t = String(dvar('HPTRANSPARENCY')); return /^\d+$/.test(t) ? +t : 0; }, set: (v) => { const t = v ? String(v) : 'use current'; if (t !== String(dvar('HPTRANSPARENCY'))) setDvar('HPTRANSPARENCY', t); }, enumerable: true, configurable: true });
Object.defineProperty(settings, 'offsetDist', { get: () => Math.max(0, sessionVars.OFFSETDIST ?? 0), set: (v) => { sessionVars.OFFSETDIST = v; }, enumerable: true });
if (userVars.APERTURE) SNAP_PX = userVars.APERTURE; if (userVars.PICKBOX) PICK_PX = Math.max(1, userVars.PICKBOX * 2);
async function varCmd(c, name) {
  const d = VDEF.get(name), t = d ? d[2] : 'real';
  const cur = getVar(name);
  if (d && d[3] === 'read-only') { echo(`${name} = ${X14.showVar(cur)} (read only)`); return; }
  const v = await c.string(`Enter new value for ${name} <${t === 'real' && typeof cur === 'number' && !/ANG|DATE/.test(name) ? R17.flen(cur, doc) : X14.showVar(cur)}>:`, { default: '' });
  if (v == null || String(v).trim() === '') return;
  try { setVar(name, X14.parseVar(t, v, name)); } catch (e) { echo(e.message || String(e), 'err'); }
}
for (const a of ['AUTOSNAP', 'AUTOTRACK']) delete P.ALIASES[a]; // AUTOSNAP is the snap-marker bit code
for (const [n] of X14.VAR_DEFS) if (!SYSVARS[n] && !P.COMMANDS[n] && !APPCMDS[n]) { APPCMDS[n] = (c) => varCmd(c, n); P.VARNAMES.set(n, VDEF.get(n)[4]); }
APPCMDS.DYNMODE = (c) => varCmd(c, 'DYNMODE');
for (const [n] of X14.VAR_DEFS) if (!APPCMDS[n] && !CMDS[n]) APPCMDS[n] = (c) => varCmd(c, n); // described but never wired (POLARMODE …)
RENDER.xfade = Math.max(0, userVars.XDWGFADECTL ?? 70); RENDER.lockFade = (userVars.LAYLOCKFADECTL ?? 50) > 0 ? (userVars.LAYLOCKFADECTL ?? 50) / 100 : 0; RENDER.selEffect = userVars.SELECTIONEFFECT ?? 1;
Object.assign(R14H, {
  getVar, setVar, clipStore: (ids, b) => clipStore(ids, b), getClip: () => getClip(), pasteEnts: (c, cb, p, at) => pasteEnts(c, cb, p, at),
  pickAt: (p, types) => pickAt(p, types), selectIds: (ids) => { sel.clear(); for (const id of ids) if (entById.has(id) && isSelectable(entById.get(id))) sel.add(id); selChanged(); },
  unitsChanged: () => unitsChanged(),
});
const allVarNames = () => [...new Set([...Object.keys(SYSVARS), ...X14.VAR_DEFS.map((d) => d[0]), ...Object.keys(AN.DIMVARS)])].sort();
Object.assign(APPCMDS, {
  async ISODRAFT(c) {
    const cur = toggles.iso ? ISO.PLANE_LABEL[settings.isoplane] : 'Orthographic';
    const k = await c.keyword(`Enter an option [Orthographic/isoplane Left/isoplane Top/isoplane Right] <${cur}>:`, ['Orthographic', 'isoplane Left', 'isoplane Top', 'isoplane Right'], null);
    if (k === null) { setToggle('iso', !toggles.iso); return; }
    if (k === 'Orthographic') { setToggle('iso', false); return; }
    setIsoplane(k.split(' ')[1].toLowerCase(), true);
  },
  async ISOPLANE(c) {
    const k = await c.keyword(`Enter isometric plane setting [Left/Top/Right] <${ISO.PLANE_LABEL[ISO.nextPlane(settings.isoplane)]}>:`, ['Left', 'Top', 'Right'], ISO.PLANE_LABEL[ISO.nextPlane(settings.isoplane)]);
    if (k) setIsoplane(k.toLowerCase(), false);
  },
});
{ // ELLIPSE gains Isocircle while isometric drafting is on
  const ell0 = CMDS.ELLIPSE;
  CMDS.ELLIPSE = async (c) => {
    if (!toggles.iso) return ell0(c);
    const first = await c.point('Specify axis endpoint of ellipse or [Arc/Center/Isocircle]', { keywords: ['Arc', 'Center', 'Isocircle'] });
    if (!first) return;
    if (first !== 'Isocircle') { let once = true; const c2 = Object.assign(Object.create(c), { point: (p, o) => (once ? (once = false, Promise.resolve(first)) : c.point(p, o)) }); return ell0(c2); }
    const ce = await c.point('Specify center of isocircle:'); if (!Array.isArray(ce)) return;
    const mk = (r) => BU.isoEllipse(ce, r, settings.isoplane);
    let r = await c.dist('Specify radius of isocircle or [Diameter]', { base: ce, keywords: ['Diameter'], preview: (q) => { const d = Math.hypot(q[0] - ce[0], q[1] - ce[1]); return d > 1e-9 ? [mk(d)] : []; } });
    if (r === 'Diameter') { const d = await c.dist('Specify diameter of isocircle', { base: ce }); if (typeof d !== 'number') return; r = d / 2; }
    if (typeof r !== 'number' || !(r > 0)) return;
    c.add(mk(r));
  };
}
// commands the app adds on top of cmdparse.js (help, autocomplete and the command line pick them up)
Object.assign(P.COMMANDS, {
  COPYCLIP: 'Copy selected objects to the clipboard (Ctrl+C)', CUTCLIP: 'Cut selected objects to the clipboard (Ctrl+X)',
  PASTECLIP: 'Paste the clipboard at a picked point (Ctrl+V)', LAYMCH: 'Match layer: move objects onto the layer of a picked object',
  SELECTALL: 'Select every object on unlocked, visible layers (Ctrl+A)', PROPERTIES: 'Show the properties palette (Ctrl+1)',
  COMMANDLINE: 'Show or hide the command line (Ctrl+9)', RESETPALETTES: 'Put every palette back in its default place and size',
  CURSORSIZE: 'Crosshair size, percent of the drawing area (100 = full screen)',
  RIGHTCLICK_ENTER: 'Right-click acts as Enter (1) or opens the shortcut menu (0)',
  ISODRAFT: 'Isometric drafting: Orthographic or the Left / Top / Right isoplane', ISOPLANE: 'Current isoplane (F5 steps through them)',
  PICKSTYLE: 'Group selection: 1 picks whole groups, 0 single objects (Ctrl+Shift+A)', SELECTIONCYCLING: 'List overlapping objects when you click (Ctrl+W); Shift+Space cycles them',
  HPGAPTOL: 'Largest gap a hatch boundary may have (0 = must be closed)',
  ISOLATEOBJECTS: 'Show only the selected objects for a while (screen only)', HIDEOBJECTS: 'Hide the selected objects for a while (screen only)',
  UNISOLATEOBJECTS: 'Show the objects ISOLATEOBJECTS / HIDEOBJECTS took away', CLEANSCREENON: 'Hide the ribbon and palettes (Ctrl+0)',
  CLEANSCREENOFF: 'Bring the ribbon and palettes back (Ctrl+0)',
});
for (const [a, c] of Object.entries({ PR: 'PROPERTIES', PROPS: 'PROPERTIES', CH: 'PROPERTIES', MO: 'PROPERTIES', CLI: 'COMMANDLINE' })) if (!P.ALIASES[a] && !P.COMMANDS[a]) P.ALIASES[a] = c;

// ------------------------------------------------------------------ clipboard (objects, kept inside the app)
let clip = null;
function usedBlocks(ents, out = {}) {
  for (const e of ents) if (e.type === 'insert') for (const n of [e.block, e.dynBlock]) if (n && doc.blocks && doc.blocks[n] && !out[n]) { out[n] = doc.blocks[n]; usedBlocks(doc.blocks[n].ents || [], out); }
  return out;
}
function clipStore(ids, base) {
  const live = ids.map((id) => entById.get(id)).filter(Boolean);
  let bb = null;
  for (const e of live) { const b = bboxOf(e); if (b) bb = bb ? [Math.min(bb[0], b[0]), Math.min(bb[1], b[1]), Math.max(bb[2], b[2]), Math.max(bb[3], b[3])] : b.slice(); }
  clip = { t: Date.now(), base: base ? base.slice() : bb ? [bb[0], bb[1]] : [0, 0], ents: JSON.parse(JSON.stringify(live)), blocks: JSON.parse(JSON.stringify(usedBlocks(live))) };
  try { window.localStorage.setItem('2dcad.clip', JSON.stringify(clip)); } catch { /* storage full or missing: the in-memory copy still works */ }
}
function getClip() {
  try { const s = JSON.parse(window.localStorage.getItem('2dcad.clip') || 'null'); if (s && Array.isArray(s.ents) && (!clip || s.t > clip.t)) clip = s; } catch { /* */ }
  return clip;
}
function selectAll() {
  const ids = doc.ents.filter(isSelectable).map((e) => e.id);
  if (pending && pending.kind === 'select') { applyIds(ids, selRemoveMode); return; }
  if (run) return;
  for (const id of ids) sel.add(id); selChanged();
  echo(`${ids.length} object(s) selected.`);
}
function regen() { resetGeom(); reindex(); scheduleDraw(true); schedulePanels(); echo('Regenerating drawing.'); }

function cancelCommand(silent) {
  if (lispH) lispH.onCancel(); // Esc also stops a LISP loop that is only computing
  if (!run) return;
  const r = run; r.alive = false; run = null;
  const p = pending; pending = null; box = null; selSub = null; override = null; pickSeq = null; gripDrag = null;
  if (app14) app14.closeInplace();
  const ph = p && promptHist ? promptHist : '';
  if (p) p.reject(CANCEL);
  if (!silent) echo(ph ? `${ph} *Cancel*` : '*Cancel*');
  showPrompt(); markActiveTool(); scheduleDraw();
}

function runCommand(name) {
  if (IMMEDIATE[name]) { const t = typedCmd; typedCmd = null; if (!TRANSPARENT.has(name)) cancelCommand(true); let mine = null; if (t && !run) { echo(`Command: ${String(t).toUpperCase()}`, 'cmd'); mine = histEl.childNodes[histEl.childNodes.length - 1]; } const r0 = run; IMMEDIATE[name](); if (mine && run && run !== r0 && mine.parentNode !== null) { try { histEl.removeChild(mine); } catch { /* */ } } return; } // typed U / REDO / SAVE … leave "Command: U" in the history
  const fn = APPCMDS[name] || CMDS[name];
  if (!fn) { echo(`Unknown command "${name}". Press F1 for help.`, 'err'); return; }
  if (onStart && docTabs[lastTab] && docTabs[lastTab].phantom) activateTab(lastTab); // a drawing command from the Start tab opens Drawing1
  lastCmd = name; lastTypedCmd = typedCmd && /^-/.test(typedCmd) ? typedCmd : null; // Enter repeats -MTEXT as -MTEXT, not as the dialog
  if (app9 && app9.recorder.on && name !== 'ACTSTOP' && name !== 'ACTRECORD') app9.recorder.push(name);
  { const i = recentCmds.indexOf(name); if (i >= 0) recentCmds.splice(i, 1); recentCmds.unshift(name); if (recentCmds.length > 10) recentCmds.pop(); }
  P.USAGE[name] = (P.USAGE[name] || 0) + 1; saveUsage();
  const typed = typedCmd; typedCmd = null;
  startRun(name, fn, { typed, ui: !typed });
}
/** Internal command names shown under the name the user knows. */
const DISPLAY_NAMES = { RECT: 'RECTANG', DIMLIN: 'DIMLINEAR', DIMRAD: 'DIMRADIUS', DIMDIA: 'DIMDIAMETER' };
let typedCmd = null;
function startRun(name, fn, { grip = null, typed = null, ui = false, quiet = false } = {}) {
  typedCmd = null;
  if (run) cancelCommand(!!run.grip || !!grip);
  let disp = DISPLAY_NAMES[name] || name; if (typed && /^-/.test(typed) && !/^-/.test(disp)) disp = `-${disp}`;
  const r = { disp, name, alive: true, quiet, mutated: false, presel: !grip && sel.size > 0 && getVar('PICKFIRST') !== 0, grip, n0: /^(LINE|PLINE|RECT|ARC|POLYGON|CIRCLE)$/.test(name) ? doc.ents.length : null };
  run = r; box = null; acquired = []; hideAC();
  if (!grip && !quiet) { // typed: what was typed, then the full name when it differs; ribbon and menus: _name
    if (typed) { const t = String(typed).toUpperCase(); echo(`Command: ${t}`, 'cmd'); if (t !== disp) echo(disp); }
    else echo(`Command: ${ui ? `_${disp.toLowerCase()}` : disp}`, 'cmd');
  }
  showPrompt(); markActiveTool();
  if (app14) { app14.onCommand(name, true); app14.quickProps(); }
  Promise.resolve().then(() => fn(makeCtx(r), r)).catch((e) => {
    if (e !== CANCEL) { console.error(e); echo(`Error: ${e && e.message ? e.message : e}`, 'err'); }
  }).finally(() => {
    if (app14) { app14.onCommand(name, false); if (run === r || !run) app14.closeInplace(); }
    if (toggles.infer && r.n0 != null && doc.ents.length > r.n0) inferConstraints(doc.ents.slice(r.n0));
    if (run === r) { run = null; pending = null; acquired = []; showPrompt(); markActiveTool(); scheduleDraw(true); }
  });
}
/** Run a command inside the current one ('Z, 'P ...) and come back to the waiting prompt. */
function runTransparent(name) {
  if (!run) { runCommand(name); return; }
  if (IMMEDIATE[name] && TRANSPARENT.has(name)) { IMMEDIATE[name](); return; }
  if (!NESTABLE.has(name)) { echo(`${name} can't be used inside another command.`, 'err'); return; }
  if (run.transparent) { echo('Finish the inner command first.', 'err'); return; }
  const fn = APPCMDS[name] || CMDS[name];
  if (!fn) return;
  const outer = run, outerPending = pending;
  pending = null; selSub = null;
  const r = { name, alive: true, mutated: false, presel: false, transparent: true };
  run = r; echo(`>>${name}`, 'cmd'); showPrompt();
  Promise.resolve().then(() => fn(makeCtx(r))).catch((e) => {
    if (e !== CANCEL) { console.error(e); echo(`Error: ${e && e.message ? e.message : e}`, 'err'); }
  }).finally(() => {
    if (run === r || run === null) {
      run = outer; pending = outerPending;
      if (pending) echo(`Back to ${outer.name}.`);
      showPrompt(); computeEff(); scheduleDraw(true);
    } else { outer.alive = false; if (outerPending) outerPending.reject(CANCEL); }
  });
}

function request(r, kind, prompt, opts = {}) {
  if (!r.alive || run !== r) return Promise.reject(CANCEL);
  return new Promise((resolve, reject) => {
    pending = { kind, prompt: R17.precPrompt(prompt, kind, doc), opts: { ...opts }, resolve, reject, r };
    override = null; pickSeq = null; dyn.field = 0; dyn.locks = [null, null]; dyn.kwOpen = false; dyn.kwIdx = 0;
    if (kind === 'select') { selSub = null; selRemoveMode = false; selUndo = []; selMode = null; }
    if (app14 && opts.inplace) { try { app14.openInplace(pending); } catch (e) { console.warn(e); } }
    showPrompt(); computeEff(); scheduleDraw();
  });
}
function recordAnswer(p, v) {
  const R = app9.recorder, n = (x) => P.fmt(x, 6);
  if (p.kind === 'select') {
    const ids = Array.isArray(v) ? v : [];
    if (ids.length && ids.length === doc.ents.filter((e) => isSelectable(e)).length) R.push('ALL');
    else for (const id of ids) { const e = entById.get(id); if (!e) continue; let q = null; try { const sp = G.snapPoints(e, doc); q = sp.mid[0] || sp.end[0] || sp.ins[0] || sp.quad[0] || sp.node[0]; } catch { /* */ } if (!q) { try { q = G.nearest(e, [0, 0], doc); } catch { /* */ } } if (q) R.push(`${n(q[0])},${n(q[1])}`); }
    R.push(''); return;
  }
  if (recTyping) return;
  if (Array.isArray(v) && typeof v[0] === 'number') R.push(`${n(v[0])},${n(v[1])}`);
  else if (v && v.pt) R.push(`${n(v.pt[0])},${n(v.pt[1])}`);
  else if (typeof v === 'number') R.push(p.kind === 'angle' ? n(P.deg(v)) : n(v));
  else if (typeof v === 'string') R.push(v);
  else if (v == null) R.push('');
}
let recTyping = false;
// deferred tangent: { r: run, ent, pick, pt } for the point just given; deferFix: { r, old, pt } the corrected point
let deferTan = null, deferFix = null;
function noteDeferred(p, v) {
  if (!Array.isArray(v) || typeof v[0] !== 'number') return;
  const si = snapInfo && override === 'tan' ? snapInfo : null;
  if (si && si.fix && deferTan) { deferFix = { r: p.r, old: deferTan.pt, pt: si.fix }; deferTan = null; return; }
  if (deferTan && deferTan.r === p.r && p.opts.base === deferTan.pt) {
    let q = null; try { q = T.tanPoint(deferTan.ent, v, deferTan.pick); } catch { q = null; }
    if (q) deferFix = { r: p.r, old: deferTan.pt, pt: q };
    deferTan = null;
  }
  if (si && si.defer) deferTan = { r: p.r, ent: si.defer.ent, pick: si.defer.pick, pt: v };
}
let resolveCount = 0;
function resolvePending(v) {
  const p = pending; if (!p) return;
  resolveCount++;
  if (app14) app14.closeInplace();
  if (p.kind === 'point') noteDeferred(p, v);
  if (app9 && app9.recorder.on) recordAnswer(p, v);
  if (!p.noEcho && promptHist) { // every answer leaves its prompt in the history, also a click or a pick
    const hn = histEl.childNodes, lastLine = hn.length ? String(hn[hn.length - 1].textContent || '') : '', bare = promptHist.replace(/:$/, '');
    if (!lastLine.includes(bare)) echo(promptHist, 'cmd');
  }
  pending = null; selSub = null; override = null; pickSeq = null; trackInfo = null;
  if (Array.isArray(v) && v.length === 2 && typeof v[0] === 'number' && p.kind === 'point') lastPt = v;
  if (p.kind === 'select' && Array.isArray(v) && v.length) prevSel = v.slice();
  showPrompt(); scheduleDraw(); p.resolve(v);
}

function makeCtx(r) {
  const mut = () => { if (!r.alive) throw CANCEL; if (!r.mutated) { pushUndo(); r.mutated = true; } };
  return {
    get doc() { return doc; }, getVar: (n) => { try { return getVar(n); } catch { return undefined; } },
    st: settings, ctrlHeld: () => ctrlHeld, invoked: r.disp || r.name, setVar: (n, v) => setVar(n, v),
    point: (p, o) => request(r, 'point', p, o),
    dist: (p, o) => request(r, 'dist', p, o),
    angle: (p, o) => request(r, 'angle', p, o),
    string: (p, o) => request(r, 'string', p, o),
    entity: (p, o) => request(r, 'entity', p, o),
    keyword: (p, kws, def) => request(r, 'keyword', p, { keywords: kws, default: def }),
    pickTol: () => PICK_PX / view.scale,
    shift: () => shiftHeld,
    select: (p, o) => {
      if (r.presel && sel.size) { r.presel = false; const ids = [...sel].filter((id) => entById.has(id) && isSelectable(entById.get(id))); echo(`${ids.length} object(s) selected.`); if (ids.length) prevSel = ids.slice(); return Promise.resolve(ids); }
      r.presel = false;
      return request(r, 'select', p, o || {});
    },
    add: (e) => { mut(); return addEnt(e); },
    update: (e) => { mut(); updateEnt(e); },
    remove: (ids) => { mut(); removeIds(ids); },
    replace: (id, ents) => { mut(); return replaceEnt(id, ents); },
    setEnts: (ents) => { mut(); doc.ents = ents; changed(); },
    setBlock: (name, def) => { mut(); doc.blocks = { ...doc.blocks, [name]: def }; resetGeom(); changed(); },
    get: (id) => entById.get(id),
    visibleEnts: (rect) => (rect ? nearEnts(rect) : doc.ents).filter((e) => isVisible(doc, e)),
    viewRect: () => view.worldRect(),
    bbox: (e) => bboxOf(e),
    msg: (t) => echo(t),
    setLast: (p) => { lastPt = p; },
    /** The corrected position of a point given as a deferred tangent (once the next point fixed it), else null. */
    deferred: (pt) => { const f = deferFix; if (!f || f.r !== r || (f.old !== pt && !(f.old[0] === pt[0] && f.old[1] === pt[1]))) return null; deferFix = null; return f.pt; },
    clearSel: () => { sel.clear(); selChanged(); },
    crossing: (rect) => nearEnts(rect).filter((e) => isSelectable(e) && crossesRect(e, rect)).map((e) => e.id),
    editDoc: (fn) => {
      mut(); fn(doc);
      if (!doc.layers.find((l) => l.name === doc.current)) doc.current = '0';
      for (const e of doc.ents) if (!isSelectable(e)) sel.delete(e.id);
      resetGeom(); changed();
    },
    zoom: (o) => doZoom(o),
    pan: (p) => request(r, 'pan', p, {}),
    rtzoom: (p) => request(r, 'rtzoom', p, {}),
    focusLayers: () => focusLayers(),
  };
}
function focusLayers() {
  MG_.openLayerMgr();
  if (!palState.layers) return;
  const pnl = $('#layersPanel');
  if (pnl.scrollIntoView) pnl.scrollIntoView({ block: 'nearest' });
  pnl.classList.add('flash'); setTimeout(() => pnl.classList.remove('flash'), 700);
}

// ------------------------------------------------------------------ typed input
const NUMRE = /^([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)\s*[xX]?$/;
const curBase = () => {
  if (!pending) return null;
  if (pickSeq && pickSeq.kind === 'from' && pickSeq.stage === 'offset') return pickSeq.base;
  if (pickSeq && pickSeq.kind === 'm2p' && pickSeq.stage === 'second') return pickSeq.first;
  if (pickSeq) return null;
  return pending.opts.base || null;
};
const dynActive = () => toggles.dyn && cursorIn && !pan;
const kwExact = (kw, s) => { const l = s.toLowerCase(); return kw.toLowerCase() === l || kw.replace(/[a-z\s]/g, '').toLowerCase() === l; };

/** A point was given at a 'point' prompt (click or typed): handles FROM and mid-between-2-points first. */
function acceptPoint(pt) {
  if (pickSeq && pickSeq.kind === 'filter') { // .X / .Y / .XY point filters: the next point gives those coordinates, then the rest
    const f = pickSeq;
    if (f.stage === 'take') { f.got = pt.slice(); f.stage = 'rest'; override = null; pending.subPrompt = `(need ${f.keys === 'X' ? 'Y' : f.keys === 'Y' ? 'X' : 'Z'})`; if (f.keys === 'XY') { pickSeq = null; pending.subPrompt = null; acceptPoint(f.got); return; } showPrompt(); computeEff(); scheduleDraw(); return; }
    pickSeq = null; pending.subPrompt = null;
    pt = f.keys === 'X' ? [f.got[0], pt[1]] : [pt[0], f.got[1]];
  }
  if (pickSeq && pickSeq.kind === 'tt') { // temporary track point: becomes a tracking point, then the real point is picked
    pickSeq = null; pending.subPrompt = null; acquired.push(pt.slice()); if (acquired.length > MAX_ACQ) acquired.shift(); override = null; showPrompt(); computeEff(); scheduleDraw(); return;
  }
  if (getVar('LIMCHECK') === 1 && !inPaper() && !pickSeq) { const lo = getVar('LIMMIN') || [0, 0], hi = getVar('LIMMAX') || [420, 297]; if (pt[0] < lo[0] - 1e-9 || pt[1] < lo[1] - 1e-9 || pt[0] > hi[0] + 1e-9 || pt[1] > hi[1] + 1e-9) { echo('**Outside limits', 'err'); return; } }
  { const b0 = curBase(); if (b0 && !pickSeq) lastSegDir = Math.atan2(pt[1] - b0[1], pt[0] - b0[0]); }
  if (pickSeq && pickSeq.kind === 'from') {
    if (pickSeq.stage === 'base') {
      pickSeq.base = pt.slice(); pickSeq.stage = 'offset'; lastPt = pt.slice(); override = null;
      pending.subPrompt = 'Offset from base point (e.g. @10,0)'; dyn.locks = [null, null]; dyn.field = 0;
      showPrompt(); computeEff(); scheduleDraw(); return;
    }
    pickSeq = null; resolvePending(pt); return;
  }
  if (pickSeq && pickSeq.kind === 'm2p') {
    if (pickSeq.stage === 'first') {
      pickSeq.first = pt.slice(); pickSeq.stage = 'second'; override = null;
      pending.subPrompt = 'Second point of the pair'; showPrompt(); computeEff(); scheduleDraw(); return;
    }
    const m = T.midOf(pickSeq.first, pt); pickSeq = null; resolvePending(m); return;
  }
  resolvePending(pt);
}

function setOverride(k) {
  if (!pending || !['point', 'dist', 'angle'].includes(pending.kind)) { echo('A snap override only works while a point is asked for.', 'err'); return; }
  if (k === 'from' || k === 'm2p') {
    if (pending.kind !== 'point') { echo('FROM and M2P work at point prompts.', 'err'); return; }
    pickSeq = k === 'from' ? { kind: 'from', stage: 'base' } : { kind: 'm2p', stage: 'first' };
    pending.subPrompt = k === 'from' ? 'Base point' : 'First point of the pair';
    override = null;
  } else override = k;
  showPrompt(); computeEff(); scheduleDraw();
}

function snapshotSel() { selUndo.push([...sel]); if (selUndo.length > 100) selUndo.shift(); }
function applyIds(ids, remove) {
  if (toggles.pickstyle && doc.groups && doc.groups.length && !(pending && pending.opts && pending.opts.noGroups)) ids = GP.expandIds(doc, ids);
  snapshotSel();
  let n = 0, dup = 0, rm = 0, other = 0;
  for (const id of ids) { const e = entById.get(id); if (!e) continue; if (!isSelectable(e)) { if (e.space && e.space !== (curLayout() ? curLayout().name : 'model')) other++; continue; } n++; if (remove) { if (sel.delete(id)) rm++; } else if (!sel.has(id)) sel.add(id); else dup++; }
  selChanged();
  if (pending && pending.kind === 'select') {
    { const m = remove ? `${n} found, ${rm} removed, ${sel.size} total` : R17.foundMsg(n, dup, sel.size, other); echo(pending && pending.kind === 'select' && !selSub && typedEcho !== echoSeq ? `${histPrompt()} ${m}` : m, pending && pending.kind === 'select' ? 'cmd' : ''); }
    if (!remove && pending.opts.onPick) { try { pending.opts.onPick(ids.filter((id) => sel.has(id))); } catch (e) { console.warn(e); } }
    if (selMode === 'single' && sel.size) { selMode = null; const pp = pending; Promise.resolve().then(() => { if (pending === pp) resolvePending([...sel]); }); }
  }
  return n;
}
/** Typed option at "Select objects:" → true if handled. */
function selectOption(s) {
  const u = s.toUpperCase();
  const sub = { W: 'W', WINDOW: 'W', C: 'C', CROSSING: 'C', F: 'F', FENCE: 'F', WP: 'WP', WPOLYGON: 'WP', CP: 'CP', CPOLYGON: 'CP', BOX: 'BOX', G: 'G', GROUP: 'G' }[u];
  if (sub) { selSub = { mode: sub, pts: [] }; if (sub === 'G') pending.subPrompt = 'Enter group name'; showPrompt(); scheduleDraw(); return true; }
  switch (u) {
    case 'AU': case 'AUTO': selMode = null; echo('Pick an object, or a point in empty space to start a window.'); return true;
    case 'SI': case 'SINGLE': selMode = 'single'; return true;
    case 'M': case 'MULTIPLE': selMode = 'multiple'; pending.subPrompt = 'Select objects (Multiple)'; showPrompt(); return true;
    case 'ALL': applyIds(doc.ents.map((e) => e.id), selRemoveMode); return true;
    case 'L': case 'LAST': {
      for (let i = doc.ents.length - 1; i >= 0; i--) { const e = doc.ents[i]; if (isSelectable(e)) { applyIds([e.id], selRemoveMode); return true; } }
      echo('Nothing to pick as last.'); return true;
    }
    case 'P': case 'PREVIOUS':
      if (!prevSel.length) { echo('No previous selection.'); return true; }
      applyIds(prevSel.filter((id) => entById.has(id)), selRemoveMode); return true;
    case 'R': case 'REMOVE': selRemoveMode = true; showPrompt(); return true;
    case 'A': case 'ADD': selRemoveMode = false; showPrompt(); return true;
    case 'U': case 'UNDO':
      if (!selUndo.length) { echo('Nothing to step back.'); return true; }
      sel.clear(); for (const id of selUndo.pop()) if (entById.has(id)) sel.add(id); selChanged(); echo(`${sel.size} total.`); return true;
    case '?': echo('*Invalid selection*'); echo(`Expects a point or ${X15.SELECT_OPTIONS}`); return true;
  }
  return false;
}
/** Point added to a W / C / F / WP / CP sub-selection. */
function selSubPoint(pt) {
  const ss = selSub; ss.pts.push(pt.slice());
  if (ss.mode === 'G') { echo('Enter a group name.', 'err'); ss.pts = []; return; }
  if ((ss.mode === 'W' || ss.mode === 'C' || ss.mode === 'BOX' || ss.mode === 'IMP') && ss.pts.length === 2) { selSub = null; if (pending) pending.subPrompt = null; boxSelect(ss.pts[0], ss.pts[1], selRemoveMode, ss.mode === 'C' ? 'crossing' : ss.mode === 'W' ? 'window' : ss.mode === 'IMP' && pending && pending.opts.crossingDefault ? 'crossing' : undefined); }
  showPrompt(); scheduleDraw();
}
function finishSelSub() {
  const ss = selSub; selSub = null;
  if (ss.mode === 'F' && ss.pts.length >= 2) polySelect(ss.pts, 'fence', selRemoveMode);
  else if ((ss.mode === 'WP' || ss.mode === 'CP') && ss.pts.length >= 3) polySelect(ss.pts, ss.mode === 'WP' ? 'window' : 'crossing', selRemoveMode);
  else echo('Selection shape canceled.');
  showPrompt(); scheduleDraw();
}

const recentInputs = []; // values typed at prompts, newest first (right-click > Recent Input during a command)
function submitInput(raw, fromDyn = false) {
  if (pending && pending.kind !== 'select') { const t = String(raw).trim(); if (t && !/^[a-z]+$/i.test(t)) { const i = recentInputs.indexOf(t); if (i >= 0) recentInputs.splice(i, 1); recentInputs.unshift(t); recentInputs.length = Math.min(recentInputs.length, 12); } }
  if (app9 && app9.recorder.on && pending && pending.kind !== 'select') { app9.recorder.push(String(raw).trim()); recTyping = true; try { return submitInputIn(raw, fromDyn); } finally { recTyping = false; } }
  return submitInputIn(raw, fromDyn);
}
function submitInputIn(raw, fromDyn = false) {
  const s = String(raw).trim();
  cmdIn.value = ''; hideAC();
  if (s) { cmdHist.push(s); if (cmdHist.length > 100) cmdHist.shift(); }
  cmdHistIdx = -1;
  if (lispH && !pending && !run && lispH.handleTyped(raw)) return; // "(…)" / "!name" at the Command prompt, and the rest of an open expression
  if (lispH && pending && pending.kind !== 'string' && lispH.isExpr(s)) { lispH.evalForPrompt(s).then((v) => { if (v != null && pending) submitInput(v); }); return; } // a LISP value as the answer to a prompt
  if (s[0] === "'" && s.length > 1) {
    const name = P.resolveCommand(s.slice(1));
    if (!name) { echo(`Unknown command "${s.slice(1)}".`, 'err'); return; }
    if (pending) echoInput(s);
    runTransparent(name); return;
  }
  if (!pending) {
    if (run) return; // command busy between prompts
    if (!s) { if (lastCmd) { typedCmd = lastTypedCmd || DISPLAY_NAMES[lastCmd] || lastCmd; runCommand(lastCmd); } return; }
    if (/^undo$/i.test(s) && APPCMDS.UNDOOPTS) { startRun('UNDO', APPCMDS.UNDOOPTS); return; } // U undoes one step; UNDO asks how many
    let name = P.resolveCommand(s);
    if (!name && acOpts.autocorrect && P.AC_OPTS.corrections[s.toUpperCase()]) { name = P.AC_OPTS.corrections[s.toUpperCase()]; echo(`Command: ${s}`, 'cmd'); echo(`AutoCorrect: ${s.toUpperCase()} runs ${name}.`); }
    if (name) { if (lastTypo && acOpts.autocorrect && X15.learnTypo(acStore, lastTypo, name, acOpts.times)) { P.AC_OPTS.corrections = { ...acStore.map }; echo(`AutoCorrect will run ${name} for ${lastTypo} from now on.`); } if (lastTypo) saveAc(); lastTypo = null; typedCmd = s; runCommand(name); return; }
    lastTypo = s.toUpperCase();
    echo(`Command: ${s}`, 'cmd');
    echo(`Unknown command "${s}". Press F1 for help.`, 'err');
    return;
  }
  const p = pending, o = p.opts;
  echoInput(s);
  if (p.kind === 'string') { resolvePending(s === '' && o.default !== undefined ? o.default : raw.replace(/^\s+|\s+$/g, '')); return; }
  // selection sub-shapes (W, C, F, WP, CP)
  if (selSub && selSub.mode === 'G') {
    selSub = null; p.subPrompt = null;
    if (s === '') { showPrompt(); return; }
    const g = (doc.groups || []).find((q) => q.name.toLowerCase() === s.toLowerCase());
    if (!g) { echo(`Group "${s}" has not been defined.`, 'err'); showPrompt(); return; }
    applyIds(g.ids.filter((id) => entById.has(id)), selRemoveMode); showPrompt(); return;
  }
  if (selSub) {
    if (s === '' && selSub.mode === 'IMP') { selSub = null; p.subPrompt = null; resolvePending([...sel]); return; } // Enter instead of the far corner: done selecting
    if (s === '') { finishSelSub(); return; }
    const q = P.parsePointInput(s, { last: selSub.pts.at(-1) || lastPt });
    if (q && q.kind === 'point') { selSubPoint(q.pt); return; }
    echo('Enter a point as x,y.', 'err'); return;
  }
  const pointish = p.kind === 'point' || p.kind === 'dist' || p.kind === 'angle';
  if (dyn.kwOpen) dyn.kwOpen = false;
  // dynamic-input tooltip with locked fields and Enter
  if (fromDyn && p.kind === 'point' && s === '' && (dyn.locks[0] != null || dyn.locks[1] != null)) {
    const r = D.dynResolve('', { base: o.dimBase || curBase(), last: lastPt, cursor: effPt, locks: dyn.locks, field: dyn.field, mode: o.dimBase ? 'polar' : dynMode(curBase()) });
    if (r) { acceptPoint(r.pt); return; }
  }
  if (s === '') {
    if (p.kind === 'select' && selMode === 'multiple') { selMode = null; p.subPrompt = null; showPrompt(); echo(`${sel.size} found`); return; }
    if (p.kind === 'select') { resolvePending([...sel]); return; }
    if (pickSeq) { echo('Point needed.', 'err'); return; }
    resolvePending(o.default !== undefined ? o.default : null); return;
  }
  const kws = activeKeywords();
  const kw = P.matchKeyword(s, kws) || (selSub || p.subPrompt ? null : P.matchKeyword(s, p.opts.hiddenKw || [])); // hidden keywords (old script words) still work typed
  if (kw && kwExact(kw, s)) { resolvePending(kw); return; }
  if (p.kind === 'select' && selectOption(s)) return;
  if (pointish) {
    const fl = X15.pointFilter(s);
    if (fl && p.kind === 'point') { pickSeq = { kind: 'filter', keys: fl, stage: 'take' }; p.subPrompt = `${s.toUpperCase()} of`; showPrompt(); computeEff(); scheduleDraw(); return; }
    const u = s.toUpperCase();
    if ((u === 'TT' || u === 'TK') && p.kind === 'point') { pickSeq = { kind: 'tt' }; p.subPrompt = 'Specify temporary OTRACK point'; showPrompt(); return; }
    const extra = { PAR: 'par', PARALLEL: 'par', NOD: 'node', NODE: 'node', GCE: 'gcen', GCEN: 'gcen', INS: 'ins', INSERT: 'ins', INSERTION: 'ins' }[u];
    if (extra) { setOverride(extra); return; }
    const ov = T.parseOsnapOverride(s); if (ov) { setOverride(ov); return; }
  }
  const base = curBase(), dynBase = o.dimBase || base;
  if (fromDyn && p.kind === 'point' && !(o.numbers && NUMRE.test(s))) {
    const r = D.dynResolve(s, { base: o.dimBase && !/[,<@#]/.test(s) ? dynBase : base, last: lastPt, cursor: effPt, locks: dyn.locks, field: dyn.field, mode: o.dimBase ? 'polar' : dynMode(base) });
    if (r) { acceptPoint(r.pt); return; }
  }
  const pctx = { last: lastPt, base: dynBase, dir: dynBase ? [effPt[0] - dynBase[0], effPt[1] - dynBase[1]] : null, ucs: inPaper() ? null : doc.ucs };
  const parsed = P.parsePointInput(s, pctx);
  if (kw && (!parsed || kw.toLowerCase() === s.toLowerCase())) { resolvePending(kw); return; }
  switch (p.kind) {
    case 'keyword': echo('Invalid option keyword.', 'err'); return;
    case 'select':
      if (parsed && parsed.kind === 'point') { const ent = pickAt(parsed.pt); if (ent) applyIds([ent.id], selRemoveMode); else if ((getVar('PICKAUTO') & 1) !== 0) { selSub = { mode: 'IMP', pts: [parsed.pt.slice()] }; pending.subPrompt = 'Specify opposite corner'; showPrompt(); scheduleDraw(); } else echo('No object found at that point.'); lastPt = parsed.pt.slice(); return; }
      break;
    case 'entity':
      if (parsed && parsed.kind === 'point') { const ent = pickAt(parsed.pt, o.types, PICK_PX, !!o.locked); if (ent) resolvePending({ ent, pt: parsed.pt, shift: shiftHeld }); else if (o.emptyPick) resolvePending({ ent: null, pt: parsed.pt, shift: shiftHeld }); else echo('No suitable object found.'); return; }
      break;
    case 'point':
      if (o.numbers && !pickSeq) { const m = NUMRE.exec(s); if (m) { resolvePending(parseFloat(m[1])); return; } }
      if (o.pattern && !pickSeq && o.pattern.test(s)) { resolvePending({ text: s }); return; }
      if (parsed && parsed.kind === 'point') { const oc = getVar('OSNAPCOORD'); acceptPoint((oc === 0 || (oc === 2 && app9.scripting)) && snapInfo && !p.opts.nosnap ? snapInfo.pt.slice() : parsed.pt); return; } // OSNAPCOORD 0: the running snap beats the typed point
      if (parsed && parsed.kind === 'dist') {
        if (parsed.pt) { acceptPoint(parsed.pt); return; }
        echo('A distance needs a base point; enter x,y.', 'err'); return;
      }
      break;
    case 'dist': {
      if (parsed && parsed.kind === 'dist') { resolvePending(parsed.value); return; }
      if (parsed && parsed.kind === 'point' && o.base) { resolvePending(Math.hypot(parsed.pt[0] - o.base[0], parsed.pt[1] - o.base[1])); return; }
      echo(activeKeywords().length ? 'Requires numeric distance, second point, or option keyword.' : 'Requires numeric distance or second point.', 'err'); return;
    }
    case 'angle': {
      if (parsed && parsed.kind === 'dist') { resolvePending(P.rad(parsed.value)); return; }
      if (parsed && parsed.kind === 'point' && o.base) { resolvePending(Math.atan2(parsed.pt[1] - o.base[1], parsed.pt[0] - o.base[0])); return; }
      echo(activeKeywords().length ? 'Requires numeric angle, second point, or option keyword.' : 'Requires numeric angle or second point.', 'err'); return;
    }
  }
  const name = P.resolveCommand(s);
  if (name && TRANSPARENT.has(name)) { IMMEDIATE[name](); return; }
  // a command name typed inside a command is no answer to its prompt (type 'NAME for the ones that can run inside)
  echo(p.kind === 'point' || p.kind === 'entity' ? (activeKeywords().length ? 'Point or option keyword required.' : 'Invalid point.') : p.kind === 'select' ? '*Invalid selection*' : p.kind === 'keyword' ? 'Invalid option keyword.' : 'Invalid input.', 'err');
  if (p.kind === 'select') echo('Expects a point or Window/Last/Crossing/BOX/ALL/Fence/WPolygon/CPolygon/Group/Add/Remove/Multiple/Previous/Undo/AUto/SIngle');
  if (name && NESTABLE.has(name)) echo(`Type '${s} to use ${name} inside the running command.`);
}

// ------------------------------------------------------------------ picking & snapping
/** Inside a viewport, annotative objects are picked at the size the viewport's scale gives them. */
function annoVpK() { const vp = mspace && curLayout() ? activeVp() : null; return vp && vp.scale > 0 && RENDER.annoFix ? vp.scale : 0; }
function pickAt(p, types, px = PICK_PX, anyLock = false) {
  const tol = px / view.scale, ak = annoVpK();
  let best = null, bd = Infinity;
  const near = nearEnts([p[0] - tol, p[1] - tol, p[0] + tol, p[1] + tol]);
  const cand = ak ? [...new Set([...near, ...doc.ents.filter((e) => e.anno)])] : near;
  for (const e of cand) {
    if (!isSelectable(e, anyLock)) continue;
    if (types && !types.includes(e.type)) continue;
    const ge = ak && e.anno ? RENDER.annoFix(e, ak) : e; if (!ge) continue;
    let bb = null; if (ge === e) bb = bboxOf(e); else try { bb = G.bbox(ge, doc); } catch { bb = null; }
    if (bb && (p[0] < bb[0] - tol || p[0] > bb[2] + tol || p[1] < bb[1] - tol || p[1] > bb[3] + tol)) continue;
    let d; try { d = G.dist(ge, p, doc); } catch { continue; }
    // equally near: the one drawn on top (hatches and images sit behind, later objects over earlier ones)
    if (d <= tol && (d < bd - 1e-9 * Math.max(1, tol) || (Math.abs(d - bd) <= 1e-9 * Math.max(1, tol) && drawRank(e) > drawRank(best)))) { bd = d; best = e; }
  }
  return best;
}

/** Every pickable object near p, nearest first (selection cycling). */
function pickAllAt(p, types, px = PICK_PX) {
  const tol = px / view.scale, out = [];
  for (const e of nearEnts([p[0] - tol, p[1] - tol, p[0] + tol, p[1] + tol])) {
    if (!isSelectable(e)) continue;
    if (types && !types.includes(e.type)) continue;
    const bb = bboxOf(e);
    if (bb && (p[0] < bb[0] - tol || p[0] > bb[2] + tol || p[1] < bb[1] - tol || p[1] > bb[3] + tol)) continue;
    let d; try { d = G.dist(e, p, doc); } catch { continue; }
    if (d <= tol) out.push({ e, d });
  }
  return out.sort((a, b) => a.d - b.d).map((x) => x.e);
}
let cycle = null; // { s:[x,y] screen, list:[ent], idx }
const cycleHere = () => cycle && Math.hypot(cursorS[0] - cycle.s[0], cursorS[1] - cycle.s[1]) <= 3;
function cycleHover() {
  const types = pending && pending.kind === 'entity' ? pending.opts.types : undefined;
  if (!cycleHere()) { const list = pickAllAt(cursorW, types); if (list.length < 2) { echo(list.length ? 'Only one object here.' : 'No object here.'); return; } cycle = { s: cursorS.slice(), list, idx: 0 }; }
  cycle.idx = (cycle.idx + 1) % cycle.list.length;
  const e = cycle.list[cycle.idx]; hoverId = e.id;
  echo(`Cycling ${cycle.idx + 1} of ${cycle.list.length}: ${TYPE_NAMES[e.type] || e.type} on layer "${e.layer}". Click to pick it.`);
  scheduleDraw();
}
function cycledPick(types) { if (!cycleHere()) return null; const e = entById.get(hoverId); return e && (!types || types.includes(e.type)) ? e : null; }

function crossesRect(e, r) {
  const bb = bboxOf(e);
  if (!bb || !P.bboxOverlap(bb, r)) return false;
  if (P.bboxInside(bb, r)) return true;
  if (['text', 'mtext', 'attdef', 'dim', 'mleader', 'insert'].includes(e.type)) return true;
  if (e.type === 'circle') { const cs = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]]; if (cs.every((c) => Math.hypot(c[0] - e.cx, c[1] - e.cy) < e.r)) return false; }
  const sp = snapsOf(e);
  if (sp) for (const k of ['end', 'mid', 'quad']) for (const q of sp[k] || []) if (P.ptInRect(q, r)) return true;
  const edges = [[r[0], r[1], r[2], r[1]], [r[2], r[1], r[2], r[3]], [r[2], r[3], r[0], r[3]], [r[0], r[3], r[0], r[1]]].map(([x1, y1, x2, y2]) => ({ type: 'line', x1, y1, x2, y2 }));
  if (e.type === 'hatch') {
    const cs = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]];
    if ((e.loops || []).some((L) => L.some((p) => P.ptInRect(p, r))) || cs.some((c) => pointInLoops(e.loops, c))) return true;
    return (e.loops || []).some((L) => L.some((p, i) => { const q = L[(i + 1) % L.length]; const s = { type: 'line', x1: p[0], y1: p[1], x2: q[0], y2: q[1] }; return edges.some((ed) => { try { return G.intersect(s, ed, doc).length > 0; } catch { return false; } }); }));
  }
  for (const ed of edges) { try { if (G.intersect(e, ed, doc).length) return true; } catch { /* ignore */ } }
  return false;
}

function boxSelect(a, b, remove, force) {
  const r = P.rectFrom(a, b), crossing = force ? force === 'crossing' : b[0] < a[0];
  if (pending && pending.kind === 'select' && pending.opts.windows) pending.opts.windows.push({ rect: r, crossing });
  const ids = [];
  for (const e of nearEnts(r)) {
    if (!isSelectable(e)) continue;
    const bb = bboxOf(e); if (!bb) continue;
    if (crossing ? crossesRect(e, r) : P.bboxInside(bb, r)) ids.push(e.id);
  }
  applyIds(ids, remove);
}
/** Lasso / WP / CP (mode 'window' | 'crossing') or fence (mode 'fence') selection. */
function polySelect(pts, mode, remove) {
  const ids = [];
  if (pending && pending.kind === 'select' && pending.opts.windows && mode !== 'fence') pending.opts.windows.push({ poly: pts.map((q) => q.slice()), crossing: mode === 'crossing' });
  let xs = [Infinity, Infinity, -Infinity, -Infinity];
  for (const q of pts) xs = [Math.min(xs[0], q[0]), Math.min(xs[1], q[1]), Math.max(xs[2], q[0]), Math.max(xs[3], q[1])];
  for (const e of nearEnts(xs)) {
    if (!isSelectable(e)) continue;
    const bb = bboxOf(e); if (!bb || !P.bboxOverlap(bb, xs)) continue;
    const sp = snapsOf(e);
    let hit = false;
    try { hit = mode === 'fence' ? SL.crossesFence(e, pts, doc, bb) : mode === 'window' ? SL.insidePoly(e, pts, doc, bb, sp) : SL.crossesPoly(e, pts, doc, bb, sp); } catch { hit = false; }
    if (hit) ids.push(e.id);
  }
  applyIds(ids, remove);
}

// running snaps come from OSMODE (default 4135: endpoint, midpoint, center, intersection, extension)
const runningKinds = () => new Set(X14.osmodeKinds(userVars.OSMODE ?? X14.OSMODE_DEFAULT));
let extAcq = []; // extension snap: ends the cursor rested on, newest last { pt, dir, ent }
function noteExtEnd(e, q) {
  if (!e || (e.type !== 'line' && e.type !== 'arc' && e.type !== 'polyline')) return;
  let dir = null;
  if (e.type === 'line') { const a = [e.x1, e.y1], b = [e.x2, e.y2]; dir = Math.hypot(q[0] - b[0], q[1] - b[1]) < Math.hypot(q[0] - a[0], q[1] - a[1]) ? [b[0] - a[0], b[1] - a[1]] : [a[0] - b[0], a[1] - b[1]]; }
  else if (e.type === 'polyline' && e.pts && e.pts.length > 1 && !e.closed) { const P0 = e.pts, n = P0.length; const atEnd = Math.hypot(q[0] - P0[n - 1][0], q[1] - P0[n - 1][1]) < Math.hypot(q[0] - P0[0][0], q[1] - P0[0][1]); const a = atEnd ? P0[n - 2] : P0[1], b = atEnd ? P0[n - 1] : P0[0]; if (!(atEnd ? a[2] : b[2])) dir = [b[0] - a[0], b[1] - a[1]]; }
  const k = `${q[0]},${q[1]}`;
  if (extAcq.some((x) => x.k === k)) return;
  extAcq.push({ k, pt: q.slice(), dir, ent: e }); if (extAcq.length > 4) extAcq.shift();
}
function findSnap(p, only, base) {
  const ap = SNAP_PX / view.scale;
  const K = only ? new Set([only]) : runningKinds();
  const cands = [];
  const hatchToo = getVar('OSNAPHATCH') === 1;
  for (const e of nearEnts([p[0] - ap, p[1] - ap, p[0] + ap, p[1] + ap])) {
    if (!isVisible(doc, e) || (e.type === 'hatch' && !hatchToo)) continue;
    const bb = bboxOf(e);
    if (bb && (p[0] < bb[0] - ap || p[0] > bb[2] + ap || p[1] < bb[1] - ap || p[1] > bb[3] + ap)) continue;
    cands.push(e);
  }
  if (cands.length > 80) { // a crowded spot: keep the objects whose boxes come closest to the cursor (not the first found)
    const bd0 = (e) => { const bb = bboxOf(e); if (!bb) return Infinity; return Math.hypot(Math.max(bb[0] - p[0], 0, p[0] - bb[2]), Math.max(bb[1] - p[1], 0, p[1] - bb[3])); };
    const keyed = cands.map((e) => [bd0(e), e]); keyed.sort((a, b) => a[0] - b[0]); cands.length = 0; for (const [, e] of keyed.slice(0, 80)) cands.push(e);
  }
  let best = null, bd = ap; const all = [];
  const pri = { end: 0, int: 0.05, app: 0.05, cen: 0.1, gcen: 0.1, ins: 0.1, node: 0.1, mid: 0.15, quad: 0.2, per: 0.12, tan: 0.12, ext: 0.3, par: 0.3, nea: 0.6 };
  const consider = (q, kind, ent, extra) => { if (!K.has(kind)) return; if (!q || !isFinite(q[0]) || !isFinite(q[1])) return; const d = Math.hypot(q[0] - p[0], q[1] - p[1]) + pri[kind] * ap * 0.2; if (d < ap * 1.2) all.push({ pt: q, kind, ent, d, ...(extra || {}) }); if (d < bd) { bd = d; best = { pt: q, kind, ent, ...(extra || {}) }; } };
  // a snap found by hovering the object rather than the point itself (Center from the curve of a circle or arc, as AutoCAD does)
  const considerAt = (q, kind, ent, dd) => { if (!K.has(kind) || !q || !isFinite(q[0]) || !isFinite(q[1])) return; if (dd < ap * 1.2) all.push({ pt: q, kind, ent, d: dd }); if (dd < bd) { bd = dd; best = { pt: q, kind, ent }; } };
  const near = [];
  for (const e of cands) {
    const sp = snapsOf(e);
    if (sp) for (const k of ['end', 'mid', 'cen', 'quad', 'ins', 'node']) if (K.has(k)) for (const q of sp[k] || []) consider(q, k, e);
    let d = Infinity; try { d = G.dist(e, p, doc); } catch { /* */ }
    if (d <= ap && e.type !== 'text' && e.type !== 'mtext') near.push(e);
    if (d <= ap && (e.type === 'circle' || e.type === 'arc' || e.type === 'ellipse') && isFinite(e.cx) && isFinite(e.cy)) considerAt([e.cx, e.cy], 'cen', e, d + ap * 0.35);
  }
  for (const e of near) {
    if (K.has('gcen') && e.type === 'polyline' && e.closed && e.pts && e.pts.length > 2) { let A = 0, cx = 0, cy = 0; const Q = e.pts; for (let i = 0; i < Q.length; i++) { const a = Q[i], b = Q[(i + 1) % Q.length], f = a[0] * b[1] - b[0] * a[1]; A += f; cx += (a[0] + b[0]) * f; cy += (a[1] + b[1]) * f; } if (Math.abs(A) > 1e-12) { const g = [cx / (3 * A), cy / (3 * A)]; if (Math.hypot(g[0] - p[0], g[1] - p[1]) < ap * 4) { const dd = Math.max(0, Math.hypot(g[0] - p[0], g[1] - p[1]) - ap * 3); if (dd < bd) { bd = dd; best = { pt: g, kind: 'gcen', ent: e }; } } } }
    if (K.has('nea')) { try { consider(G.nearest(e, p, doc), 'nea', e); } catch { /* */ } }
    if (base && K.has('per')) { try { consider(T.perpPoint(e, base, p), 'per', e); } catch { /* */ } }
    if (base && K.has('tan') && (e.type === 'circle' || e.type === 'arc')) { try { consider(T.tanPoint(e, base, p), 'tan', e); } catch { /* */ } }
  }
  if (K.has('int') || K.has('app')) {
    const N = near.slice(0, 16);
    for (let i = 0; i < N.length; i++) for (let j = i + 1; j < N.length; j++) {
      let xs = []; try { xs = G.intersect(N[i], N[j], doc); } catch { /* */ }
      for (const q of xs) consider(q, K.has('int') ? 'int' : 'app');
    }
  }
  if (K.has('ext') && !(best && bd < ap * 0.5)) {
    for (const a of extAcq) {
      if (!entById.has(a.ent.id)) continue;
      if (a.dir) {
        const L = Math.hypot(a.dir[0], a.dir[1]); if (L < 1e-12) continue;
        const u = [a.dir[0] / L, a.dir[1] / L], t = (p[0] - a.pt[0]) * u[0] + (p[1] - a.pt[1]) * u[1];
        if (t <= ap * 0.5) continue;
        const q = [a.pt[0] + u[0] * t, a.pt[1] + u[1] * t];
        if (Math.hypot(q[0] - p[0], q[1] - p[1]) < ap) consider(q, 'ext', a.ent, { from: a.pt });
      } else if (a.ent.type === 'arc') {
        const e = a.ent, ang = Math.atan2(p[1] - e.cy, p[0] - e.cx), q = [e.cx + e.r * Math.cos(ang), e.cy + e.r * Math.sin(ang)];
        const on = P.normAng(ang - e.a1) <= P.normAng(e.a2 - e.a1);
        if (!on && Math.hypot(q[0] - p[0], q[1] - p[1]) < ap) consider(q, 'ext', e, { from: a.pt, arc: e });
      }
    }
  }
  if (K.has('par') && base) { // parallel: hover a line to pick up its direction, then the rubber band snaps parallel to it
    for (const e of near) if (e.type === 'line') { const u = [e.x2 - e.x1, e.y2 - e.y1], L = Math.hypot(u[0], u[1]); if (L > 1e-12 && !parAcq.some((a) => a.id === e.id)) { parAcq.push({ id: e.id, u: [u[0] / L, u[1] / L] }); if (parAcq.length > 3) parAcq.shift(); } }
    for (const a of parAcq) {
      const v = [p[0] - base[0], p[1] - base[1]], t = v[0] * a.u[0] + v[1] * a.u[1], q = [base[0] + a.u[0] * t, base[1] + a.u[1] * t];
      if (Math.abs(t) > ap && Math.hypot(q[0] - p[0], q[1] - p[1]) < ap * 0.6) consider(q, 'par', null, { parDir: a.u });
    }
  }
  if (best && best.kind === 'end' && !only) noteExtEnd(best.ent, best.pt);
  if (!only) { all.sort((a, b) => a.d - b.d); snapCands = all.filter((x, i) => all.findIndex((y) => y.kind === x.kind && Math.abs(y.pt[0] - x.pt[0]) < 1e-9 && Math.abs(y.pt[1] - x.pt[1]) < 1e-9) === i); }
  return best;
}
let snapCands = [], snapCycle = null, parAcq = [], heldOv = null; // Tab cycling of snap candidates; parallel directions picked up; Shift+key overrides held

function gridSnap(p) { const su = getVar('SNAPUNIT') || [10, 10], sx = su[0] > 0 ? su[0] : 10, sy = su[1] > 0 ? su[1] : sx; return [Math.round(p[0] / sx) * sx, Math.round(p[1] / sy) * sy]; }

/** One-shot snap chosen by a typed override or the Shift+right-click menu. */
function overrideSnap(kind, p, from, base) {
  if (['end', 'mid', 'cen', 'quad', 'int', 'ins', 'node', 'ext', 'gcen', 'app', 'par'].includes(kind)) return findSnap(p, kind, base);
  const ent = pickAt(p, kind === 'tan' ? ['circle', 'arc'] : undefined, SNAP_PX);
  if (!ent) return null;
  let q = null;
  if (kind === 'tan' && run) {
    // tangent from a deferred tangent: the line touching both circles
    if (deferTan && deferTan.r === run && base && deferTan.pt === base && deferTan.ent.id !== ent.id) {
      const tt = T.commonTangent(deferTan.ent, deferTan.pick, ent, p);
      if (tt) return { pt: tt[1], kind, fix: tt[0] };
    }
    // nothing to be tangent from yet: a deferred tangent (fixed once the next point is known)
    if (!from) { try { q = G.nearest(ent, p, doc); } catch { q = null; } return q ? { pt: q, kind, defer: { ent, pick: p.slice() } } : null; }
  }
  try {
    if (kind === 'nea') q = G.nearest(ent, p, doc);
    else if (kind === 'per') q = from ? T.perpPoint(ent, from, p) : G.nearest(ent, p, doc);
    else if (kind === 'tan') q = from ? T.tanPoint(ent, from, p) : null;
  } catch { q = null; }
  return q && isFinite(q[0]) && isFinite(q[1]) ? { pt: q, kind } : null;
}

const acqKinds = new Map(); // acquired point -> the snap it was acquired with (names the tracking tooltip: "Endpoint: 40 < 90°")
function noteAcquire(si) {
  if (!toggles.otrack || !si) { acqKey = null; clearTimeout(acqTimer); return; }
  const key = `${si.pt[0]},${si.pt[1]}`;
  if (key === acqKey) return;
  acqKey = key; clearTimeout(acqTimer);
  acqTimer = setTimeout(() => {
    if (acqKey !== key || !pending || !snapInfo) return;
    const q = snapInfo.pt, i = acquired.findIndex((a) => Math.abs(a[0] - q[0]) < 1e-9 && Math.abs(a[1] - q[1]) < 1e-9);
    if (i >= 0) acquired.splice(i, 1); else { acquired.push(q.slice()); acqKinds.set(`${q[0]},${q[1]}`, snapInfo.kind); if (acquired.length > MAX_ACQ) acquired.shift(); }
    computeEff(); scheduleDraw();
  }, ACQUIRE_MS);
  if (acqTimer && acqTimer.unref) acqTimer.unref();
}

function computeEff() {
  snapInfo = null; trackInfo = null;
  let p = cursorW;
  const k = pending && pending.kind;
  if (k === 'point' || k === 'dist' || k === 'angle') {
    const TG = heldOv && heldOv.t ? { ...toggles, ...heldOv.t } : toggles; // Shift+key overrides held down
    const ovr = heldOv && heldOv.kind ? heldOv.kind : override;
    const o = pending.opts, base = curBase() || (k !== 'point' ? o.base : null);
    if (ovr && ovr !== 'none') snapInfo = overrideSnap(ovr, cursorW, ovr === 'tan' ? base : base || lastPt, base);
    else if (TG.osnap && !o.nosnap && ovr !== 'none') {
      snapInfo = findSnap(cursorW, undefined, base || (k === 'point' ? null : o.base));
      if (snapInfo && snapCycle && Math.hypot(cursorS[0] - snapCycle.s[0], cursorS[1] - snapCycle.s[1]) < 4 && snapCands.length > 1) snapInfo = snapCands[snapCycle.idx % snapCands.length]; // Tab cycles
      else if (snapCycle && Math.hypot(cursorS[0] - snapCycle.s[0], cursorS[1] - snapCycle.s[1]) >= 4) snapCycle = null;
    }
    if (snapInfo) { p = snapInfo.pt; noteAcquire(snapInfo); }
    else {
      noteAcquire(null);
      const polarSnap = TG.snap && getVar('SNAPTYPE') === 1;
      if (TG.snap && !polarSnap) p = toggles.iso ? ISO.isoSnap(p, (getVar('SNAPUNIT') || [10, 10])[1] || 10) : gridSnap(p);
      const orthoOn = heldOv ? TG.ortho : TG.ortho !== shiftHeld;
      if (orthoOn && base) p = toggles.iso ? ISO.isoOrtho(base, p, settings.isoplane) : P.orthoPoint(base, p);
      else if (!ovr) {
        const acq = TG.otrack && TG.osnap ? acquired : [];
        if ((TG.polar && base) || acq.length) {
          trackInfo = polarTrack(cursorW, base, TG.polar, acq);
          if (trackInfo) {
            p = trackInfo.pt;
            if (polarSnap && base && trackInfo.paths && trackInfo.paths[0] && trackInfo.paths[0].from === 'polar') { const st = getVar('POLARDIST') > 0 ? getVar('POLARDIST') : (getVar('SNAPUNIT') || [10, 10])[0]; p = X15.polarSnapPt(base, p, st); trackInfo = { ...trackInfo, pt: p, dist: Math.hypot(p[0] - base[0], p[1] - base[1]) }; }
          }
        }
      }
    }
    if (k === 'point' && (dyn.locks[0] != null || dyn.locks[1] != null)) p = o.dimBase ? D.applyLocks(o.dimBase, p, dyn.locks) : D.applyLocks(base, p, dyn.locks, dynMode(base));
  }
  effPt = p;
}
/** Polar tracking with the increment, the additional angles (POLARADDANG) and, when asked, angles measured from the last segment. */
function polarTrack(cur, base, polarOn, acq) {
  const inc = polarOn ? settings.polarAng : null, tol = TRACK_PX / view.scale;
  const extra = polarOn && (getVar('POLARMODE') & 4) ? X15.parseAddAngles(getVar('POLARADDANG')) : []; // additional angles count when POLARMODE has 4
  const rel = polarOn && settings.polarRel && lastSegDir != null ? lastSegDir : 0;
  if (!rel && !extra.length) return T.trackSnap(cur, { base: polarOn ? base : null, polarInc: inc, acquired: acq, tol });
  // rotate into the frame of the last segment, track there, rotate back
  const rot = (q, a) => { const c0 = Math.cos(a), s0 = Math.sin(a), d = [q[0] - base[0], q[1] - base[1]]; return [base[0] + d[0] * c0 - d[1] * s0, base[1] + d[0] * s0 + d[1] * c0]; };
  let best = base ? T.trackSnap(rot(cur, -rel), { base, polarInc: inc, acquired: [], tol }) : null;
  if (best) best = { ...best, pt: rot(best.pt, rel), ang: (best.ang || 0) + rel, paths: best.paths.map((ph) => ({ ...ph, ang: ph.ang + rel })) };
  for (const a0 of extra) {
    const a = (a0 * Math.PI) / 180 + rel, u = [Math.cos(a), Math.sin(a)], v = [cur[0] - base[0], cur[1] - base[1]], t = v[0] * u[0] + v[1] * u[1];
    const q = [base[0] + u[0] * t, base[1] + u[1] * t], off = Math.hypot(q[0] - cur[0], q[1] - cur[1]);
    if (t > 0 && off <= tol && (!best || off < Math.hypot(best.pt[0] - cur[0], best.pt[1] - cur[1]))) best = { pt: q, paths: [{ o: base, ang: a, from: 'polar', along: t, off }], kind: 'path', dist: t, ang: a };
  }
  if (!best && acq.length) best = T.trackSnap(cur, { base: null, polarInc: null, acquired: acq, tol });
  return best;
}
let lastSegDir = null; // direction of the last segment drawn (polar angles relative to it)
/** Pointer input form for a second point: polar (DYNPIFORMAT 0) or Cartesian, relative (DYNPICOORDS 0) or absolute. */
function dynMode(base) { if (!base) return 'polar'; if (!((userVars.DYNBITS ?? 3) & 2) && getVar('DYNPIFORMAT') === 1) return getVar('DYNPICOORDS') === 1 ? 'abs' : 'rel'; return 'polar'; }

// ------------------------------------------------------------------ drawing
let needBase = true, drawQueued = false;
function scheduleDraw(base = false) { if (base) needBase = true; if (!drawQueued) { drawQueued = true; requestAnimationFrame(drawNow); } }
// Heavy drawings: while panning or wheel-zooming, show the last full frame moved / scaled, and redraw in full
// once the view rests for a moment.
const frame = { ms: 0, cx: 0, cy: 0, scale: 0, copy: null, ok: false };
let viewMoving = 0, restTimer = 0;
function noteViewMove() {
  viewMoving = performance.now();
  clearTimeout(restTimer);
  restTimer = setTimeout(() => { viewMoving = 0; scheduleDraw(true); }, 140);
  if (restTimer && restTimer.unref) restTimer.unref();
}
function blitPreview() {
  if (!frame.ok || !frame.copy || frame.ms < 24 || !viewMoving || curLayout() || tilesOn()) return false;
  const k = view.scale / frame.scale, d = view.dpr, w = view.w, hh = view.h;
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = doc._bedit ? MG_.BEDIT_BG : THEME.bg; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.setTransform(k * d, 0, 0, k * d, d * (w / 2 - (w / 2) * k + (frame.cx - view.cx) * view.scale), d * (hh / 2 - (hh / 2) * k - (frame.cy - view.cy) * view.scale));
    ctx.drawImage(frame.copy, 0, 0, frame.copy.width / d, frame.copy.height / d);
    ctx.setTransform(d, 0, 0, d, 0, 0);
  } catch { return false; }
  return true;
}
function keepFrame(ms) {
  frame.ms = ms; frame.cx = view.cx; frame.cy = view.cy; frame.scale = view.scale; frame.ok = false;
  if (ms < 24 || curLayout() || tilesOn()) return;
  try {
    if (!frame.copy) frame.copy = document.createElement('canvas');
    if (frame.copy.width !== cv.width || frame.copy.height !== cv.height) { frame.copy.width = cv.width; frame.copy.height = cv.height; }
    const c2 = frame.copy.getContext('2d'); c2.setTransform(1, 0, 0, 1, 0, 0); c2.drawImage(cv, 0, 0); frame.ok = true;
  } catch { frame.ok = false; }
}
function drawNow() {
  drawQueued = false;
  if (needBase && blitPreview()) { needBase = false; drawOverlay(); return; }
  if (needBase) {
    needBase = false;
    { const gd = getVar('GRIDDISPLAY') ?? 2, a = getVar('LIMMIN') || [0, 0], b = getVar('LIMMAX') || [420, 297]; RENDER.grid = { style: ((getVar('GRIDSTYLE') | 0) & (curLayout() ? 4 : doc._bedit ? 2 : 1)) ? 1 : 0, unit: getVar('GRIDUNIT'), major: getVar('GRIDMAJOR'), ucs: doc.ucs && !curLayout() ? { o: doc.ucs.o, a: doc.ucs.a || 0 } : null, lim: gd & 1 || curLayout() ? null : [a[0], a[1], b[0], b[1]] }; }
    const t0 = performance.now();
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    const lay = curLayout();
    RENDER.ltK = 1;
    if (lay) {
      syncVpFromView();
      drawLayout(ctx, mspace ? paperView : view, doc, lay, { paper: LY.paperDims(lay.paper), printable: LY.printableRect(lay.paper),
        paperEnts: layEnts(lay), modelEnts: LY.modelEnts(doc), editing: mspace ? 'model' : 'paper', activeVp: doc.activeVp, selVp, selected: sel, bboxOf });
    } else if (tilesOn()) drawTiles();
    else { RENDER.ltK = !curLayout() && getVar('MSLTSCALE') !== 0 && doc.cannoscale ? 1 / (LY.parseScale(doc.cannoscale) || 1) : 1; drawScene(ctx, view, doc, { toggles, selected: sel, bboxOf, bg: doc._bedit ? MG_.BEDIT_BG : undefined, query: viewQuery, version: editVer + (spxState === 2 ? 0.5 : 0) }); MG_.drawBeditMarks(ctx, view); if (app10 && doc._bedit) app10.drawBedit(ctx, view, doc); }
    { const gu = getVar('GRIDUNIT') || [10, 10]; $('#gridInfo').textContent = toggles.grid || toggles.snap ? `grid ${P.fmt(gu[0])}` : ''; }
    keepFrame(performance.now() - t0);
  }
  drawOverlay();
}

let GRIP_PX = 5; const MAX_GRIP_ENTS = 300;
/** Grips of the current selection (shown when idle or while a grip edit runs), with screen positions. */
function gripList() {
  const lim = getVar('GRIPOBJLIMIT');
  if ((run && !run.grip) || !sel.size || getVar('GRIPS') === 0 || (lim > 0 && sel.size > lim) || sel.size > Math.max(MAX_GRIP_ENTS, lim)) return [];
  const gg = groupGrip(); if (gg) return [gg];
  GR.OPTS.gripBlock = getVar('GRIPBLOCK') === 1;
  const out = [];
  for (const id of sel) {
    const e = entById.get(id); if (!e || !isSelectable(e)) continue;
    let gs = []; try { gs = GR.gripPoints(e, doc); } catch { /* */ }
    for (const g of gs) if (isFinite(g.pt[0]) && isFinite(g.pt[1])) out.push({ ...g, id, s: view.w2s(g.pt[0], g.pt[1]) });
  }
  return out;
}
/** GROUPDISPLAYMODE 1 / 2: a whole selected group shows one grip at its center (2: and a box round it). */
function groupGrip() {
  const mode = getVar('GROUPDISPLAYMODE'); if (!mode || sel.size < 2 || !(doc.groups || []).length) return null;
  const g = doc.groups.find((x) => (x.ids || []).length === sel.size && x.ids.every((id) => sel.has(id))); if (!g) return null;
  const gb = X16.groupBox(g.ids.map((id) => entById.get(id)).filter(Boolean).map((e) => bboxOf(e))); if (!gb) return null;
  return { pt: gb.grip, kind: 'gcen', i: 0, id: g.ids[0], s: view.w2s(gb.grip[0], gb.grip[1]), box: gb.box, mode };
}
/** A grip color set with GRIPCOLOR / GRIPHOVER / GRIPHOT (ACI), else our own. */
const gripCol = (n, own) => aciHex(n in userVars ? getVar(n) : own); // defaults GRIPCOLOR 150, GRIPHOVER 11, GRIPHOT 12, GRIPCONTOUR 251
function drawGrips(c) {
  const list = gripList(); if (!list.length) return;
  const hot = run && run.grip ? run.hot : null;
  c.save(); c.setLineDash([]); c.lineWidth = 1;
  if (list[0].kind === 'gcen' && list[0].mode === 2) { const a = view.w2s(list[0].box[0], list[0].box[3]), b = view.w2s(list[0].box[2], list[0].box[1]); c.save(); c.strokeStyle = gripCol('GRIPCOLOR', 150); c.setLineDash([4, 3]); c.strokeRect(Math.round(a[0]) + 0.5, Math.round(a[1]) + 0.5, Math.round(b[0] - a[0]), Math.round(b[1] - a[1])); c.restore(); }
  for (const g of list) {
    const x = Math.round(g.s[0]) + 0.5, y = Math.round(g.s[1]) + 0.5;
    const isHot = hot && Math.abs(g.pt[0] - hot[0]) < 1e-7 && Math.abs(g.pt[1] - hot[1]) < 1e-7;
    const isHover = !isHot && hoverGrip && hoverGrip.id === g.id && hoverGrip.kind === g.kind && hoverGrip.i === g.i;
    c.fillStyle = isHot ? gripCol('GRIPHOT', 12) : isHover ? gripCol('GRIPHOVER', 11) : gripCol('GRIPCOLOR', 150);
    c.strokeStyle = gripCol('GRIPCONTOUR', 251);
    const r = isHover || isHot ? GRIP_PX + 1 : GRIP_PX;
    if (g.kind === 'dyn' && app10) { app10.drawDynGrip(c, g, x, y, r, isHot || isHover); continue; }
    if (g.kind === 'arr' && g.sub !== 'move' && g.sub !== 'pcen') { // array count / spacing grips: arrowheads pointing away from the base grip
      const b = list.find((o) => o.kind === 'arr' && o.id === g.id && (o.sub === 'move' || o.sub === 'pcen')); const an = b ? Math.atan2(y - b.s[1], x - b.s[0]) : 0, R = r + 2;
      c.beginPath(); for (const [k, rr] of [[0, R], [2.4, R * 0.8], [-2.4, R * 0.8]]) { const px = x + Math.cos(an + k) * rr, py = y + Math.sin(an + k) * rr; k === 0 ? c.moveTo(px, py) : c.lineTo(px, py); } c.closePath(); c.fill(); c.stroke(); continue;
    }
    if (g.kind === 'smid' || g.kind === 'gcen') { const rw = g.kind === 'gcen' ? r : r, rh = g.kind === 'gcen' ? r : Math.max(2, Math.round(r * 0.55)); c.fillRect(x - rw, y - rh, 2 * rw, 2 * rh); c.strokeRect(x - rw, y - rh, 2 * rw, 2 * rh); continue; } // segment midpoints: a smaller, flatter grip
    c.fillRect(x - r, y - r, 2 * r, 2 * r); c.strokeRect(x - r, y - r, 2 * r, 2 * r);
  }
  c.restore();
}
function drawPathLine(c, o, ang, through, short) {
  const u = [Math.cos(ang), Math.sin(ang)];
  const far = short && through ? 0 : (Math.hypot(view.w, view.h) / view.scale) * 1.5;
  const t = through ? (through[0] - o[0]) * u[0] + (through[1] - o[1]) * u[1] : 0;
  const A = view.w2s(o[0], o[1]), B = view.w2s(o[0] + u[0] * (t + far), o[1] + u[1] * (t + far));
  c.beginPath(); c.moveTo(A[0], A[1]); c.lineTo(B[0], B[1]); c.stroke();
}
function drawExtraMarker(c, kind, x, y) {
  const r = MARKER.size; // our own glyphs for the snaps render.js does not draw, same size and color as the others
  c.save(); c.setLineDash([]); c.strokeStyle = MARKER.color; c.lineWidth = 2; c.beginPath();
  if (kind === 'per') { c.moveTo(x - r, y - r); c.lineTo(x - r, y + r); c.lineTo(x + r, y + r); c.moveTo(x - r, y); c.lineTo(x, y); c.lineTo(x, y + r); }
  else if (kind === 'tan') { c.arc(x, y + 1, r - 1, 0, Math.PI * 2); c.moveTo(x - r, y - r + 1); c.lineTo(x + r, y - r + 1); }
  else if (kind === 'ext') { const k = Math.max(3, r - 2); c.moveTo(x - k, y); c.lineTo(x + k, y); c.moveTo(x, y - k); c.lineTo(x, y + k); } // a small plus at the point on the extension path
  else if (kind === 'app') { c.rect(x - r, y - r, 2 * r, 2 * r); c.moveTo(x - r, y - r); c.lineTo(x + r, y + r); c.moveTo(x + r, y - r); c.lineTo(x - r, y + r); }
  else if (kind === 'gcen') { c.arc(x, y, r, 0, Math.PI * 2); for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 4; c.moveTo(x - Math.cos(a) * r * 0.6, y - Math.sin(a) * r * 0.6); c.lineTo(x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6); } }
  else if (kind === 'par') { c.moveTo(x - r, y + r * 0.3); c.lineTo(x - r * 0.1, y - r); c.moveTo(x - r * 0.1 + r * 0.9, y + r * 0.3); c.lineTo(x + r, y - r); }
  else { c.moveTo(x - r, y - r); c.lineTo(x + r, y - r); c.lineTo(x - r, y + r); c.lineTo(x + r, y + r); c.closePath(); } // nearest: the hourglass
  c.stroke(); c.restore();
}
let snapShown = null; // what the overlay last showed for the running snap: { kind, at: marker screen point, cross: crosshair screen point, tip }
function polyPath(c, pts, close) {
  c.beginPath(); pts.forEach((q, i) => { const S = view.w2s(q[0], q[1]); if (i) c.lineTo(S[0], S[1]); else c.moveTo(S[0], S[1]); }); if (close) c.closePath();
}
const SEL_FILL = {}, SEL_LINE = {};
/** Selection-area colors: the Drawing Window Colors choice (THEME.selWin / selCross) or our own blue and green. */
const selHex = (k) => (k === 'window' ? THEME.selWin || '#5fb3ff' : THEME.selCross || '#5ac878');
const rgbaOf = (hex, a) => { const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex) || [0, '5f', 'b3', 'ff']; return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a.toFixed(3)})`; };
for (const k of ['window', 'crossing']) { Object.defineProperty(SEL_LINE, k, { get: () => selHex(k) }); Object.defineProperty(SEL_FILL, k, { get: () => (getVar('SELECTIONAREA') ? rgbaOf(selHex(k), getVar('SELECTIONAREAOPACITY') / 100) : 'rgba(0,0,0,0)') }); }

let conBoxes = [], hotCon = null;
const conAt = (sx, sy) => { const b = conBoxes.find((q) => sx >= q.box[0] && sx <= q.box[2] && sy >= q.box[1] && sy <= q.box[3]); return b ? b.id : null; };
function drawOverlay() {
  const c = octx;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, ov.width, ov.height);
  const [tx, ty] = tileOff();
  c.save();
  c.setTransform(view.dpr, 0, 0, view.dpr, view.dpr * tx, view.dpr * ty);
  if (tx || ty || tilesOn()) { c.beginPath(); c.rect(0, 0, view.w, view.h); c.clip(); }
  try { drawOverlayIn(c); } finally { c.restore(); }
}
function drawOverlayIn(c) {
  const k = pending && pending.kind;
  const pointish = k === 'point' || k === 'dist' || k === 'angle';
  if (hoverId && opt9.selPreview !== false && !box && !pan && (!pending || k === 'select' || k === 'entity')) {
    const e = entById.get(hoverId);
    if (e) { // hover: the object drawn thicker in its own color (HOVERSTYLE yellow keeps the old look)
      c.save();
      if (userVars.HOVERCOLOR === 'yellow') { c.globalAlpha = 0.9; drawEnt(c, view, e, doc, { color: THEME.hover, width: 2 }); }
      else { c.globalAlpha = 0.35; drawEnt(c, view, e, doc, { width: 5 }); c.globalAlpha = 1; drawEnt(c, view, e, doc, { width: 2.5 }); }
      c.restore();
      if (k === 'entity' && pending.opts.hoverPreview) { let ents = []; try { ents = pending.opts.hoverPreview(e, cursorW) || []; } catch { ents = []; } for (const x of ents) if (x) drawEnt(c, view, { layer: doc.current, color: 256, ...x }, doc, { color: THEME.preview }); }
    }
  }
  if (dragSel && dragSel.moved) {
    const M = G.matTranslate(cursorW[0] - dragSel.w0[0], cursorW[1] - dragSel.w0[1]); let n = 0;
    for (const id of sel) { if (n++ > 300) break; const e = entById.get(id); if (!e) continue; try { drawEnt(c, view, G.transform(e, M), doc, { color: THEME.preview }); } catch { /* */ } }
  }
  if (lockHover && cursorIn && !pending) { // a locked object under the cursor: a small padlock beside it
    const x = cursorS[0] + 14, y = cursorS[1] - 20;
    c.save(); c.setLineDash([]); c.fillStyle = 'rgba(30,34,40,.85)'; c.fillRect(x - 3, y - 3, 18, 20); c.strokeStyle = '#d9e2ea'; c.lineWidth = 1.5;
    c.beginPath(); c.arc(x + 6, y + 5, 3.5, Math.PI, 0); c.stroke(); c.fillStyle = '#d9e2ea'; c.fillRect(x + 1, y + 6, 10, 8); c.restore();
  }
  drawGrips(c);
  if (app18h) app18h.overlay(c);
  try { conBoxes = (doc.constraints && doc.constraints.length && !inPaper()) ? drawConstraints(c, view, doc, { bars: !doc.cbarHidden, dims: !doc.dconHidden, hot: hotCon }) : []; } catch { conBoxes = []; }
  if (pending && pointish && cursorIn) {
    if (pending.opts.preview && !pickSeq) {
      let ents = []; try { ents = pending.opts.preview(effPt) || []; } catch (e) { /* preview failure is non-fatal */ }
      for (const e of ents) if (e) drawEnt(c, view, { layer: doc.current, color: 256, ...e }, doc, { color: THEME.preview });
    }
    const b = curBase();
    if (b && pending.opts.rubber !== false) {
      const A = view.w2s(b[0], b[1]), B = view.w2s(effPt[0], effPt[1]);
      c.save(); c.setLineDash([4, 4]); c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(A[0], A[1]); c.lineTo(B[0], B[1]); c.stroke(); c.restore();
    }
  }
  // tracking: acquired points and alignment paths
  if (pending && pointish) {
    c.save(); c.setLineDash([]); c.strokeStyle = '#9fe8c8'; c.lineWidth = 1.5;
    for (const q of acquired) { const S = view.w2s(q[0], q[1]); c.beginPath(); c.moveTo(S[0] - 5, S[1]); c.lineTo(S[0] + 5, S[1]); c.moveTo(S[0], S[1] - 5); c.lineTo(S[0], S[1] + 5); c.stroke(); }
    if (trackInfo && cursorIn) {
      c.setLineDash([2, 5]); c.strokeStyle = 'rgba(127,209,255,.9)'; c.lineWidth = 1;
      { const tp = getVar('TRACKPATH') | 0; if (tp !== 3) for (const ph of trackInfo.paths) if (!(tp & 2 && ph.from === 'polar')) drawPathLine(c, ph.o, ph.ang, effPt, tp & 1); } // TRACKPATH: 1 to the point, 2 no polar path, 3 none
      const S = view.w2s(effPt[0], effPt[1]); c.setLineDash([]); c.strokeStyle = '#7fd1ff';
      c.beginPath(); c.moveTo(S[0] - 4, S[1] - 4); c.lineTo(S[0] + 4, S[1] + 4); c.moveTo(S[0] + 4, S[1] - 4); c.lineTo(S[0] - 4, S[1] + 4); c.stroke();
    }
    c.restore();
  }
  if (box) {
    c.save();
    if (box.dragged && box.wPts && box.wPts.length > 2) {
      const mode = box.lasso || SL.lassoMode(box.sPts);
      if (mode === 'fence') { c.strokeStyle = SEL_LINE.crossing; c.setLineDash([5, 4]); polyPath(c, box.wPts, false); c.stroke(); } else {
        c.fillStyle = SEL_FILL[mode]; c.strokeStyle = SEL_LINE[mode]; c.setLineDash(mode === 'crossing' ? [5, 4] : []);
        polyPath(c, box.wPts, true); c.fill(); c.stroke(); }
    } else {
      const A = view.w2s(box.a[0], box.a[1]), B = view.w2s(box.b[0], box.b[1]);
      const mode = box.b[0] < box.a[0] ? 'crossing' : 'window';
      c.fillStyle = SEL_FILL[mode]; c.strokeStyle = SEL_LINE[mode]; c.setLineDash(mode === 'crossing' ? [5, 4] : []);
      c.fillRect(A[0], A[1], B[0] - A[0], B[1] - A[1]); c.strokeRect(A[0] + 0.5, A[1] + 0.5, B[0] - A[0], B[1] - A[1]);
    }
    c.restore();
  }
  if (selSub && selSub.pts.length && cursorIn) {
    const pts = [...selSub.pts, cursorW], m = selSub.mode;
    const mode = m === 'C' || m === 'CP' || m === 'F' ? 'crossing' : 'window';
    c.save(); c.fillStyle = SEL_FILL[mode]; c.strokeStyle = SEL_LINE[mode]; c.setLineDash(mode === 'crossing' ? [5, 4] : []);
    if (m === 'W' || m === 'C' || m === 'BOX' || m === 'IMP') { if (m === 'BOX' || m === 'IMP') { const cr = (m === 'IMP' && pending && pending.opts.crossingDefault) || cursorW[0] < pts[0][0]; c.fillStyle = SEL_FILL[cr ? 'crossing' : 'window']; c.strokeStyle = SEL_LINE[cr ? 'crossing' : 'window']; c.setLineDash(cr ? [5, 4] : []); } const A = view.w2s(pts[0][0], pts[0][1]), B = view.w2s(cursorW[0], cursorW[1]); c.fillRect(A[0], A[1], B[0] - A[0], B[1] - A[1]); c.strokeRect(A[0], A[1], B[0] - A[0], B[1] - A[1]); }
    else if (m === 'F') { polyPath(c, pts, false); c.stroke(); }
    else { polyPath(c, pts, true); c.fill(); c.stroke(); }
    c.restore();
  }
  // snap / tracking tooltip (AUTOSNAP: 1 marker, 2 snap tip, 4 magnet, 32 polar and tracking tips)
  let tipText = ''; snapShown = null;
  const asnap = getVar('AUTOSNAP');
  if (snapInfo && pointish) {
    const q = view.w2s(snapInfo.pt[0], snapInfo.pt[1]);
    if (snapInfo.kind === 'ext' && snapInfo.from) { // dotted extension path from the end
      const A = view.w2s(snapInfo.from[0], snapInfo.from[1]); c.save(); c.setLineDash([2, 4]); c.strokeStyle = 'rgba(127,209,255,.9)'; c.lineWidth = 1; c.beginPath();
      if (snapInfo.arc) { const e = snapInfo.arc, C = view.w2s(e.cx, e.cy); const a0 = -Math.atan2(snapInfo.from[1] - e.cy, snapInfo.from[0] - e.cx), a1 = -Math.atan2(snapInfo.pt[1] - e.cy, snapInfo.pt[0] - e.cx); c.arc(C[0], C[1], e.r * view.scale, Math.min(a0, a1), Math.max(a0, a1)); }
      else { c.moveTo(A[0], A[1]); c.lineTo(q[0], q[1]); }
      c.stroke(); c.restore();
    }
    if (!(asnap & 1)) { /* no marker */ } else if (SNAP_NAMES[snapInfo.kind]) drawSnapMarker(c, snapInfo.kind, q[0], q[1]); else drawExtraMarker(c, snapInfo.kind, q[0], q[1]);
    snapShown = { kind: snapInfo.kind, pt: snapInfo.pt.slice(), at: asnap & 1 ? q.slice() : null, cross: null, tip: '' };
    tipText = snapInfo.kind === 'ext' ? R17.trackTip('Extension', Math.hypot(snapInfo.pt[0] - snapInfo.from[0], snapInfo.pt[1] - snapInfo.from[1]), Math.atan2(snapInfo.pt[1] - snapInfo.from[1], snapInfo.pt[0] - snapInfo.from[0]), doc) : SNAP_NAMES[snapInfo.kind] || T.OVERRIDE_LABELS[snapInfo.kind] || X14.OSNAP_BITS.find((b) => b[0] === snapInfo.kind)?.[2] || '';
    if (!(asnap & 2) && snapInfo.kind !== 'ext') tipText = '';
  } else if (trackInfo && pointish && (asnap & 32)) {
    const t = trackInfo;
    const pth = (t.paths || [])[0] || {}, nm = (ph) => { if (ph.from === 'polar' || !ph.from) return 'Polar'; const ak = ph.from === 'track' && ph.o ? acqKinds.get(`${ph.o[0]},${ph.o[1]}`) : null; return SNAP_NAMES[ak] || SNAP_NAMES[ph.from] || T.OVERRIDE_LABELS[ph.from] || 'Object Track'; };
    tipText = t.kind === 'cross' && t.paths && t.paths.length > 1 ? t.paths.slice(0, 2).map((ph) => `${nm(ph)}: < ${R17.fang(P.normAng(ph.ang), doc)}°`).join(', ') : `${R17.trackTip(nm(pth), t.dist || 0, P.normAng(t.ang ?? pth.ang ?? 0), doc)}°`;
  } else if (override && pointish) tipText = `${T.OVERRIDE_LABELS[override]}: hover an object`;
  const b0 = pointish ? curBase() : null;
  if (pointish && b0 && cursorIn && !toggles.dyn) {
    const dx = effPt[0] - b0[0], dy = effPt[1] - b0[1];
    const extra = `${R17.flen(Math.hypot(dx, dy), doc)} < ${R17.fang(P.normAng(Math.atan2(dy, dx)), doc)}°`;
    tipText = tipText ? `${tipText}  ·  ${extra}` : extra;
  }
  if (tipText && cursorIn) { // kept clear of the dimensional input fields and the pointer input box
    tip.hidden = false; tip.textContent = tipText; if (snapShown) snapShown.tip = tipText;
    const boxes = dimRects.filter((b, i) => b && dimIn[i] && !dimIn[i].hidden);
    if (dynEl && !dynEl.hidden && dynBox) boxes.push(dynBox);
    const [tx, ty] = X20.tipSpot(cursorS, [tipText.length * 7 + 14, 20], boxes);
    tip.style.left = `${tx + tileOff()[0]}px`; tip.style.top = `${ty + tileOff()[1]}px`;
  }
  else tip.hidden = true;
  renderDyn();
  drawDimInput(c);
  drawAxisIcon(c);
  // crosshair (CURSORSIZE percent of the drawing area; 100 = full screen) with the pick box at its center
  if (cursorIn && !pan) {
    const at = (asnap & 4) && snapInfo && pointish ? view.w2s(snapInfo.pt[0], snapInfo.pt[1]) : cursorS; // magnet: the crosshair locks onto the snap point
    const [x, y] = [Math.round(at[0]) + 0.5, Math.round(at[1]) + 0.5];
    if (snapShown) snapShown.cross = [at[0], at[1]];
    c.save(); c.setLineDash([]); c.strokeStyle = opt9.cursorColor || 'rgba(235,240,245,.85)'; c.lineWidth = 1; c.beginPath();
    const arm = settings.cursorSize >= 100 ? Math.max(view.w, view.h) * 2 : Math.max(6, (settings.cursorSize / 100) * Math.max(view.w, view.h) / 2);
    const gap = pointish ? 0 : PICK_PX;
    if (toggles.iso) { // isometric crosshair: along the two axes of the current isoplane
      for (const dg of ISO.crosshairAngles(settings.isoplane)) {
        const a = (dg * Math.PI) / 180, ux = Math.cos(a), uy = -Math.sin(a);
        c.moveTo(x - ux * arm, y - uy * arm); c.lineTo(x - ux * gap, y - uy * gap); c.moveTo(x + ux * gap, y + uy * gap); c.lineTo(x + ux * arm, y + uy * arm);
      }
      c.stroke();
    } else {
    c.moveTo(x - arm, y); c.lineTo(x - gap, y); c.moveTo(x + gap, y); c.lineTo(x + arm, y);
    c.moveTo(x, y - arm); c.lineTo(x, y - gap); c.moveTo(x, y + gap); c.lineTo(x, y + arm); c.stroke();
    }
    if (!pointish && (!pending || pending.kind === 'select' || pending.kind === 'entity')) c.strokeRect(x - PICK_PX, y - PICK_PX, PICK_PX * 2, PICK_PX * 2); // the pick box: Command prompt and object picking only
    else if (pointish && getVar('APBOX') === 1 && toggles.osnap) c.strokeRect(x - SNAP_PX, y - SNAP_PX, SNAP_PX * 2, SNAP_PX * 2); // APBOX: the snap aperture box
    c.restore();
  }
}
/** Coordinate-axes indicator at the bottom-left corner of the drawing area. */
function drawAxisIcon(c) {
  if (vpCtlEl) { const hide = !!curLayout() || getVar('VPCONTROL') === 0 || onStart; if (vpCtlEl.hidden !== hide) vpCtlEl.hidden = hide; } // viewport controls: model space only
  if (doc.ucs && !inPaper()) { drawUcsIcon(c); return; }
  if (doc.ucsicon && doc.ucsicon.off) return;
  const ox = 22.5, oy = Math.round(view.h - 22) + 0.5, L = Math.round(38 * (getVar('UCSICONSIZE') ?? 50) / 50), ic = getVar('UCSICONCOLOR') | 0; // UCSICON Properties: size and color
  if (view.h < 80 || view.w < 80) return;
  if (curLayout() && !mspace) { // paper space: the triangle icon
    c.save(); c.setLineDash([]); c.lineWidth = 1.4; c.lineJoin = 'round';
    c.strokeStyle = ic ? aciHex(ic) : '#d7dee5'; c.fillStyle = c.strokeStyle; c.font = '600 10px "Segoe UI", system-ui, sans-serif'; c.textBaseline = 'middle';
    c.beginPath(); c.moveTo(ox, oy); c.lineTo(ox + L, oy); c.lineTo(ox, oy - L); c.closePath(); c.stroke();
    c.fillText('X', ox + L + 5, oy); c.textAlign = 'center'; c.fillText('Y', ox, oy - L - 8);
    c.restore(); return;
  }
  c.save(); c.setLineDash([]); c.lineWidth = 1.5; c.lineCap = 'round'; c.lineJoin = 'round';
  c.font = '600 10px "Segoe UI", system-ui, sans-serif'; c.textBaseline = 'middle';
  c.strokeStyle = ic ? aciHex(ic) : '#e05a4f'; c.fillStyle = c.strokeStyle;
  c.beginPath(); c.moveTo(ox, oy); c.lineTo(ox + L, oy); c.moveTo(ox + L - 6, oy - 4); c.lineTo(ox + L, oy); c.lineTo(ox + L - 6, oy + 4); c.stroke();
  c.fillText('X', ox + L + 5, oy);
  c.strokeStyle = ic ? aciHex(ic) : '#9fe8c8'; c.fillStyle = c.strokeStyle;
  c.beginPath(); c.moveTo(ox, oy); c.lineTo(ox, oy - L); c.moveTo(ox - 4, oy - L + 6); c.lineTo(ox, oy - L); c.lineTo(ox + 4, oy - L + 6); c.stroke();
  c.textAlign = 'center'; c.fillText('Y', ox, oy - L - 8);
  c.strokeStyle = 'rgba(215,222,229,.75)'; c.lineWidth = 1; c.strokeRect(ox - 3, oy - 3, 6, 6);
  c.restore();
}

/** The coordinate icon of a user coordinate system: arrows along its axes, at its origin when that is on screen (UCSICON ORigin). */
function drawUcsIcon(c) {
  if (doc.ucsicon && doc.ucsicon.off) return;
  const a = doc.ucs.a || 0, L = 38;
  let [ox, oy] = [22.5, Math.round(view.h - 22) + 0.5];
  if (doc.ucsicon && doc.ucsicon.origin) { const q = view.w2s(doc.ucs.o[0], doc.ucs.o[1]); if (q[0] > 30 && q[0] < view.w - 50 && q[1] > 50 && q[1] < view.h - 30) [ox, oy] = q; }
  const ux = Math.cos(a), uy = -Math.sin(a), vx = -uy, vy = -ux; // screen y is down
  c.save(); c.setLineDash([]); c.lineWidth = 1.5; c.lineCap = 'round'; c.font = '600 10px "Segoe UI", system-ui, sans-serif'; c.textBaseline = 'middle'; c.textAlign = 'center';
  const arrow = (dx, dy, col, label) => {
    c.strokeStyle = col; c.fillStyle = col; c.beginPath(); c.moveTo(ox, oy); c.lineTo(ox + dx * L, oy + dy * L);
    c.moveTo(ox + dx * (L - 6) - dy * 4, oy + dy * (L - 6) + dx * 4); c.lineTo(ox + dx * L, oy + dy * L); c.lineTo(ox + dx * (L - 6) + dy * 4, oy + dy * (L - 6) - dx * 4); c.stroke();
    c.fillText(label, ox + dx * (L + 9), oy + dy * (L + 9));
  };
  arrow(ux, uy, '#e05a4f', 'X'); arrow(vx, vy, '#9fe8c8', 'Y');
  c.restore();
}

// ------------------------------------------------------------------ dynamic input tooltip
const dynEl = h('div', { id: 'dyn', class: 'dyn' });
dynEl.hidden = true;
const f3 = (n) => P.fmt(n, 4);
function renderDyn() {
  const typed = cmdIn.value;
  const show = dynActive() && (pending ? pending.kind !== 'pan' && pending.kind !== 'rtzoom' : !!typed.trim() && !run);
  dimIn.forEach((el) => { el.hidden = true; });
  if (!show) { dynEl.hidden = true; return; }
  const bits = userVars.DYNBITS ?? 3, promptOn = getVar('DYNPROMPT') !== 0;
  let html = '';
  if (!pending) html = `<div class="dyn-row"><span class="dyn-f act">${esc(typed)}<b class="caret"></b></span></div>`;
  else {
    const kws = activeKeywords();
    if (promptOn) html += `<div class="dyn-p">${esc(promptText().replace(/:\s*$/, ''))}${kws.length ? ' <span class="dyn-more" title="Down arrow shows the options">&#9662;</span>' : ''}</div>`;
    const base = curBase(), kind = pending.kind;
    const coordTyping = /[,<@#']/.test(typed) || !!T.parseOsnapOverride(typed) || /^[a-z]/i.test(typed.trim());
    const dimMode = kind === 'point' && !selSub && !coordTyping && (pending.opts.dimBase || (base && (bits & 2))) && pending.opts.rubber !== false;
    if (dimMode) showDimInput(pending.opts.dimBase || base, typed);
    else if (kind === 'point' && !selSub && !coordTyping && !(bits & 1)) { /* pointer input off: only the prompt */ }
    else if (kind === 'point' && !selSub && !coordTyping) {
      const kinds = D.dynFieldKinds(!!base, dynMode(base));
      html += '<div class="dyn-row">';
      for (let i = 0; i < 2; i++) {
        const lock = dyn.locks[i], act = dyn.field === i;
        const deg = kinds[i] === 'ang' ? '°' : '';
        const text = act && typed ? typed : lock != null ? `${f3(lock)}${deg}` : D.liveField(kinds[i], base || [0, 0], effPt, f3);
        html += `<span class="dyn-f${act ? ' act' : ''}${lock != null ? ' lock' : ''}">${esc(text)}${act ? '<b class="caret"></b>' : ''}${lock != null ? `<i class="dyn-lock">${ICONS.lock || ''}</i>` : ''}</span>`;
      }
      html += '</div>';
    } else if ((kind === 'dist' || kind === 'angle') && pending.opts.base && !typed) {
      const b = pending.opts.base, dx = effPt[0] - b[0], dy = effPt[1] - b[1];
      html += `<div class="dyn-row"><span class="dyn-f act">${kind === 'dist' ? f3(Math.hypot(dx, dy)) : `${f3(P.deg(P.normAng(Math.atan2(dy, dx))))}°`}<b class="caret"></b></span></div>`;
    } else html += `<div class="dyn-row"><span class="dyn-f act">${esc(typed)}<b class="caret"></b></span></div>`;
    if (dyn.kwOpen && kws.length) {
      html += '<div class="dyn-list">' + kws.map((kw, i) => `<div class="dyn-opt${i === dyn.kwIdx ? ' act' : ''}" data-kw="${esc(kw)}">${i === dyn.kwIdx ? '&#9656; ' : ''}${esc(kw)}</div>`).join('') + '</div>';
    }
  }
  if (dynEl.innerHTML !== html) dynEl.innerHTML = html;
  dynEl.hidden = !html;
  const x = Math.min(cursorS[0] + 20, Math.max(0, view.w - 260)) + tileOff()[0], y = Math.min(cursorS[1] + 22, Math.max(0, view.h - 60)) + tileOff()[1];
  dynEl.style.left = `${x}px`; dynEl.style.top = `${y}px`;
  dynBox = html ? [x - tileOff()[0], y - tileOff()[1], 220, 24 * (1 + (html.match(/dyn-row|dyn-opt/g) || []).length)] : null;
}
// dimensional input: the length on a dimension line beside the rubber band, the angle on an arc from 0°
const dimIn = [0, 1, 2].map(() => { const el = h('div', { class: 'dyn dyn-dim' }); el.hidden = true; return el; });
let dimGeo = null;
function showDimInput(base, typed) {
  const L = Math.hypot(effPt[0] - base[0], effPt[1] - base[1]); if (L * view.scale < 4) { dimGeo = null; return; }
  const a = Math.atan2(effPt[1] - base[1], effPt[0] - base[0]);
  const A = view.w2s(base[0], base[1]), B = view.w2s(effPt[0], effPt[1]);
  const nx = -(B[1] - A[1]), ny = B[0] - A[0], nl = Math.hypot(nx, ny) || 1, off = 26, ox = (nx / nl) * off, oy = (ny / nl) * off;
  const R = Math.min(Math.max(30, Math.hypot(B[0] - A[0], B[1] - A[1]) * 0.45), 90);
  dimGeo = { A, B, ox, oy, R, a };
  const vals = [dyn.locks[0] != null ? dyn.locks[0] : L, dyn.locks[1] != null ? dyn.locks[1] : P.deg(P.normAng(a))];
  const na = P.normAng(a), pos = [[(A[0] + B[0]) / 2 + ox, (A[1] + B[1]) / 2 + oy], [A[0] + (R + 14) * Math.cos(-na / 2), A[1] + (R + 14) * Math.sin(-na / 2)]];
  const gr = pending && pending.opts.grip ? pending.opts.gripFrom : null; // grip stretching: DYNDIVIS picks how many fields show
  const nShow = gr ? [1, 2, 3][Math.max(0, Math.min(2, getVar('DYNDIVIS') ?? 1))] : 2;
  dimIn[2].hidden = true;
  if (gr && nShow > 2) { // the change fields: how much the length and the angle moved from where the grip started
    const L0 = Math.hypot(gr[0] - base[0], gr[1] - base[1]), a0 = Math.atan2(gr[1] - base[1], gr[0] - base[0]);
    const dl = vals[0] - L0, da = P.deg(Math.atan2(Math.sin(a - a0), Math.cos(a - a0)));
    const el = dimIn[2], t = `Δ ${dl >= 0 ? '+' : ''}${f3(dl)}  ${da >= 0 ? '+' : ''}${f3(da)}°`;
    const html = `<span class="dyn-f">${esc(t)}</span>`; if (el.innerHTML !== html) el.innerHTML = html;
    el.hidden = false; el.style.left = `${B[0] + 16 + tileOff()[0]}px`; el.style.top = `${B[1] + 14 + tileOff()[1]}px`;
  }
  for (let i = 0; i < 2; i++) {
    const el = dimIn[i], act = dyn.field === i, lock = dyn.locks[i] != null;
    if (i >= nShow && !act) { el.hidden = true; continue; }
    const text = act && typed ? typed : `${f3(vals[i])}${i ? '°' : ''}`;
    const html = `<span class="dyn-f${act ? ' act' : ''}${lock ? ' lock' : ''}">${esc(text)}${act ? '<b class="caret"></b>' : ''}</span>`;
    if (el.innerHTML !== html) el.innerHTML = html;
    el.hidden = false; el.style.left = `${pos[i][0] - 30 + tileOff()[0]}px`; el.style.top = `${pos[i][1] - 9 + tileOff()[1]}px`;
    dimRects[i] = [pos[i][0] - 30, pos[i][1] - 9, text.length * 8 + 24, 22];
  }
}
const dimRects = [null, null, null];
let dynBox = null;
/** The dimension line and angle arc of dimensional input (drawn under the two fields). */
function drawDimInput(c) {
  if (!dimGeo || dimIn[0].hidden) return;
  const { A, B, ox, oy, R, a } = dimGeo;
  c.save(); c.setLineDash([]); c.strokeStyle = 'rgba(159,208,255,.75)'; c.lineWidth = 1; c.beginPath();
  c.moveTo(A[0], A[1]); c.lineTo(A[0] + ox * 1.15, A[1] + oy * 1.15); c.moveTo(B[0], B[1]); c.lineTo(B[0] + ox * 1.15, B[1] + oy * 1.15);
  c.moveTo(A[0] + ox, A[1] + oy); c.lineTo(B[0] + ox, B[1] + oy); c.stroke();
  for (const [P0, P1] of [[[A[0] + ox, A[1] + oy], [B[0] + ox, B[1] + oy]], [[B[0] + ox, B[1] + oy], [A[0] + ox, A[1] + oy]]]) { const d = Math.atan2(P1[1] - P0[1], P1[0] - P0[0]); c.beginPath(); c.moveTo(P0[0], P0[1]); c.lineTo(P0[0] + 7 * Math.cos(d + 0.35), P0[1] + 7 * Math.sin(d + 0.35)); c.moveTo(P0[0], P0[1]); c.lineTo(P0[0] + 7 * Math.cos(d - 0.35), P0[1] + 7 * Math.sin(d - 0.35)); c.stroke(); }
  c.setLineDash([3, 3]); c.beginPath(); c.moveTo(A[0], A[1]); c.lineTo(A[0] + R + 12, A[1]); c.stroke(); c.setLineDash([]);
  c.beginPath(); c.arc(A[0], A[1], R, 0, -P.normAng(a), true); c.stroke();
  c.restore();
}
dynEl.addEventListener('pointerdown', (e) => {
  const it = e.target && e.target.closest ? e.target.closest('[data-kw]') : null;
  if (!it || !pending) return;
  e.preventDefault(); e.stopPropagation();
  const kw = it.getAttribute('data-kw'); dyn.kwOpen = false; echoInput(kw); resolvePending(kw);
});

function resize() {
  const r = $('#canvasWrap').getBoundingClientRect();
  view.dpr = window.devicePixelRatio || 1;
  const keep = view.w > 0 ? view.s2w(view.w / 2, view.h / 2) : null;
  fullW = Math.max(1, r.width); fullH = Math.max(1, r.height);
  view.w = fullW; view.h = fullH;
  for (const c of [cv, ov]) { c.width = Math.round(fullW * view.dpr); c.height = Math.round(fullH * view.dpr); }
  paperView.w = fullW; paperView.h = fullH; paperView.dpr = view.dpr;
  layoutTiles();
  if (keep) { view.cx = keep[0]; view.cy = keep[1]; }
  scheduleDraw(true);
}

function saveView() { viewHist.push({ cx: view.cx, cy: view.cy, scale: view.scale }); if (viewHist.length > 10) viewHist.shift(); } // ZOOM Previous: the last 10 views
function drawingExtents() {
  let bb = null;
  for (const e of doc.ents) {
    if (!isVisible(doc, e)) continue;
    const b = bboxOf(e); if (!b) continue;
    bb = bb ? [Math.min(bb[0], b[0]), Math.min(bb[1], b[1]), Math.max(bb[2], b[2]), Math.max(bb[3], b[3])] : b.slice();
  }
  return bb;
}
/** Fit a model box into the active viewport (or, with its display locked, move the paper view instead). */
function fitActiveVp(bb, margin = 0.04) {
  const vp = activeVp(); if (!vp) return false;
  if (vp.locked) { echo('The viewport display is locked; zooming moves the paper.'); return false; }
  const dx = Math.max(bb[2] - bb[0], 1e-6), dy = Math.max(bb[3] - bb[1], 1e-6);
  vp.scale = Math.min(vp.w / dx, vp.h / dy) * (1 - 2 * margin); vp.cx = (bb[0] + bb[2]) / 2; vp.cy = (bb[1] + bb[3]) / 2;
  refreshComposite(); refreshStatusSpace(); scheduleDraw(true); return true;
}
/** Fit a view to a box, keeping clear of the floating command line at the bottom of the drawing. */
function fitClear(v, bb, margin) {
  const inset = shell && shell.floating && palState.cmdline && v.h > 300 ? 44 : 0;
  const h0 = v.h; v.h = h0 - inset; v.fit(bb, margin); v.h = h0;
  v.cy -= inset / (2 * v.scale);
}
function zoomExtents() {
  saveView();
  const lay = curLayout();
  if (lay && !mspace) { const [W, H] = LY.paperDims(lay.paper); const b = drawingExtents(); fitClear(view, b ? [Math.min(b[0], 0), Math.min(b[1], 0), Math.max(b[2], W), Math.max(b[3], H)] : [0, 0, W, H], 0.04); scheduleDraw(true); return; }
  if (lay && mspace) { const b = drawingExtents(); if (fitActiveVp(b || [0, 0, 297, 210])) return; }
  let bb = drawingExtents();
  if (!bb) bb = [0, 0, 297, 210];
  if (bb[2] - bb[0] < 1e-9 && bb[3] - bb[1] < 1e-9) bb = [bb[0] - 10, bb[1] - 10, bb[2] + 10, bb[3] + 10];
  const from = { cx: view.cx, cy: view.cy, scale: view.scale };
  fitClear(view, bb);
  smoothView(from);
  scheduleDraw(true);
}
/** Smooth view transition (VTENABLE, VTDURATION) from an old view to the one just set; skipped in scripts and without a real browser. */
let vtTimer = 0;
function smoothView(from) {
  const ms = getVar('VTDURATION') ?? 750, on = (getVar('VTENABLE') ?? 3) & 1;
  if (!on || !(ms > 0) || (app9 && app9.scripting) || typeof window.matchMedia !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const to = { cx: view.cx, cy: view.cy, scale: view.scale }; const t0 = performance.now(); const my = ++vtTimer;
  if (Math.abs(Math.log(to.scale / from.scale)) < 1e-6 && Math.hypot(to.cx - from.cx, to.cy - from.cy) * to.scale < 1) return;
  const step = () => {
    if (my !== vtTimer) return; const k = Math.min(1, (performance.now() - t0) / Math.min(ms, 5000)), e = k < 0.5 ? 2 * k * k : 1 - 2 * (1 - k) * (1 - k);
    view.scale = Math.exp(Math.log(from.scale) + (Math.log(to.scale) - Math.log(from.scale)) * e); view.cx = from.cx + (to.cx - from.cx) * e; view.cy = from.cy + (to.cy - from.cy) * e;
    scheduleDraw(true); if (k < 1) requestAnimationFrame(step); else { view.cx = to.cx; view.cy = to.cy; view.scale = to.scale; }
  };
  view.cx = from.cx; view.cy = from.cy; view.scale = from.scale; requestAnimationFrame(step);
}
function doZoom(o) {
  if (o.previous) {
    const v = viewHist.pop();
    if (!v) { echo('No previous view.'); return; }
    const from = { cx: view.cx, cy: view.cy, scale: view.scale };
    view.cx = v.cx; view.cy = v.cy; view.scale = v.scale; smoothView(from); scheduleDraw(true); return;
  }
  if (o.extents) { zoomExtents(); return; }
  if (o.xp) { // nXP: scale relative to paper space (the viewport's scale)
    const t = String(o.xp).replace(/\s*xp$/i, ''), k = /[:/]/.test(t) ? LY.parseScale(t) : parseFloat(t);
    const vp = mspace ? activeVp() : null;
    if (!vp) { echo('nXP scaling works inside a layout viewport (MSPACE).', 'err'); return; }
    if (!(k > 0)) { echo('Enter a scale such as 1/50XP.', 'err'); return; }
    if (vp.locked) { echo('The viewport display is locked.', 'err'); return; }
    setVpScale(vp, k); return;
  }
  saveView();
  if (o.all) {
    const b = drawingExtents(), lo = getVar('LIMMIN') || [0, 0], hi = getVar('LIMMAX') || [420, 297], lim = [lo[0], lo[1], hi[0], hi[1]];
    view.fit(b ? [Math.min(b[0], lim[0]), Math.min(b[1], lim[1]), Math.max(b[2], lim[2]), Math.max(b[3], lim[3])] : lim);
  } else if (o.window) { if (!(mspace && fitActiveVp(o.window, 0.01))) view.fit(o.window, 0.02); }
  else if (o.factor) view.zoomAt(view.w / 2, view.h / 2, o.factor);
  scheduleDraw(true);
}
const zoomBy = (f) => { saveView(); view.zoomAt(view.w / 2, view.h / 2, f); scheduleDraw(true); };

// ------------------------------------------------------------------ mouse
function updateCursor(e) {
  const r = ov.getBoundingClientRect();
  const [tx, ty] = tileOff();
  cursorS = [e.clientX - r.left - tx, e.clientY - r.top - ty];
  cursorW = view.s2w(cursorS[0], cursorS[1]);
  computeEff();
  let shown = pending && ['point', 'dist', 'angle'].includes(pending.kind) ? effPt : cursorW;
  if (doc.ucs && !inPaper()) shown = R9G.worldToUcs(doc.ucs, shown);
  const u = X14.unitsOf(doc); // drawing units (UNITS): format and LUPREC places
  $('#coords').textContent = `${X14.formatLength(shown[0], u)}, ${X14.formatLength(shown[1], u)}, ${X14.formatLength(0, u)}`;
}

ov.addEventListener('pointerenter', () => { cursorIn = true; scheduleDraw(); });
ov.addEventListener('pointerleave', () => { cursorIn = false; if (!pan) { hoverId = null; } scheduleDraw(); });
ov.addEventListener('contextmenu', (e) => { e.preventDefault(); });
ov.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); }); // no autoscroll
ov.addEventListener('auxclick', (e) => e.preventDefault());
ov.addEventListener('pointerdown', (e) => {
  if (tilesOn() && (e.button === 0 || e.button === 1)) { const r = ov.getBoundingClientRect(), i = tileAt(e.clientX - r.left, e.clientY - r.top); if (i >= 0 && i !== tiles.active) { activateTile(i); if (e.button === 0) { updateCursor(e); e.preventDefault(); return; } } }
  updateCursor(e);
  cmdIn.focus({ preventScroll: true });
  e.preventDefault();
  if (e.button === 0 && pending && pending.kind === 'rtzoom') { saveView(); rtz = { y: cursorS[1] }; ov.setPointerCapture(e.pointerId); return; } // real-time zoom: drag up to zoom in, down to zoom out
  if (e.button === 1 || (e.button === 0 && (spaceDown || (pending && pending.kind === 'pan')))) {
    const now = performance.now();
    if (e.button === 1 && now - lastMid < 350) { lastMid = 0; zoomExtents(); return; }
    if (e.button === 1) lastMid = now;
    if (spaceDown) spaceUsed = true;
    saveView();
    pan = { s: cursorS.slice(), cx: view.cx, cy: view.cy };
    ov.setPointerCapture(e.pointerId); ov.classList.add('panning');
    return;
  }
  if (e.button === 2) {
    if (e.shiftKey || e.ctrlKey) { snapMenu(e.clientX, e.clientY); return; }
    if (!run && sel.size && !settings.rightEnter) { const ht = pickAt(cursorW); if (ht && sel.has(ht.id)) { dragSel = { s0: cursorS.slice(), w0: cursorW.slice(), btn: 2, moved: false, cx: e.clientX, cy: e.clientY }; ov.setPointerCapture(e.pointerId); return; } }
    if (dyn.kwOpen) { dyn.kwOpen = false; scheduleDraw(); return; }
    if (selSub) { finishSelSub(); return; }
    if (settings.rightEnter) { submitInput(cmdIn.value, dynActive()); return; } // right click = Enter
    if (app16h) { // right-click customization: default / edit / command modes, time-sensitive right-click
      const mode = run ? 'command' : sel.size ? 'edit' : 'default', t0 = Date.now(), cx = e.clientX, cy = e.clientY, hasOpts = !!(pending && (pending.opts.keywords || []).length);
      const act = (a) => { if (a === 'menu') canvasMenu(cx, cy); else if (run) submitInput(cmdIn.value, dynActive()); else if (a === 'repeat' || a === 'enter') submitInput('', false); };
      const r0 = app16h.rightClick(mode, 0, hasOpts);
      if (app16h.rcTimed && app16h.rcTimed()) {
        let fired = false; const tm = setTimeout(() => { fired = true; act('menu'); }, app16h.rcTimed());
        const up = () => { window.removeEventListener('pointerup', up); if (!fired) { clearTimeout(tm); act(app16h.rightClick(mode, Date.now() - t0, hasOpts)); } };
        window.addEventListener('pointerup', up); return;
      }
      act(r0); return;
    }
    canvasMenu(e.clientX, e.clientY); return;
  }
  if (e.button !== 0) return;
  ov.setPointerCapture(e.pointerId);
  closePopups();
  const k = pending && pending.kind;
  if (selSub) { selSubPoint(cursorW); return; }
  if (!run && curLayout()) {
    if (mspace) { // a click inside another viewport makes it the active one
      const pp = paperPt(), av = activeVp();
      if (av && !LY.vpContains(av, pp)) { const o = vpAt(pp); if (o && o.id !== av.id) { enterVp(o.id); return; } }
    } else {
      const g = vpGripAt(cursorS[0], cursorS[1]);
      if (g) { pushUndo(); vpDrag = { vp: g.vp, corner: g.corner, start: cursorW.slice(), orig: { x: g.vp.x, y: g.vp.y, w: g.vp.w, h: g.vp.h } }; return; }
    }
  }
  if (!run && hoverGrip) { startGrip(hoverGrip); gripDrag = { s0: cursorS.slice(), moved: false }; return; }
  if (box && !box.dragged && box.armed) { if (box.replace) sel.clear(); boxSelect(box.a, cursorW, box.remove); box = null; scheduleDraw(); return; }
  if (k === 'point' && app14 && run && (run.name === 'HATCH' || run.name === 'GRADIENT') && app14.hatchClick(effPt)) return;
  if (k === 'point') { acceptPoint(effPt.slice()); return; }
  if (k === 'dist' || k === 'angle') {
    const o = pending.opts;
    if (!o.base) { o.base = effPt.slice(); pending.prompt = 'Specify second point:'; showPrompt(); scheduleDraw(); return; }
    const dx = effPt[0] - o.base[0], dy = effPt[1] - o.base[1];
    resolvePending(k === 'dist' ? Math.hypot(dx, dy) : Math.atan2(dy, dx)); return;
  }
  if (k === 'entity') {
    const ent = cycledPick(pending.opts.types) || pickAt(cursorW, pending.opts.types, PICK_PX, !!pending.opts.locked);
    if (ent) resolvePending({ ent, pt: cursorW.slice(), shift: !!e.shiftKey });
    else if (pending.opts.emptyPick) resolvePending({ ent: null, pt: effPt.slice(), shift: !!e.shiftKey });
    else echo('No suitable object found.');
    return;
  }
  if (k === 'string' && app14 && app14.inplaceClick(effPt)) return;
  if (k === 'string' || k === 'keyword') return;
  if (run && k !== 'select') return;
  if (!run && getVar('PICKFIRST') === 0) return; // PICKFIRST 0: objects are chosen after the command starts
  let removing = e.shiftKey !== (k === 'select' && selRemoveMode);
  const cyc = cycledPick();
  const hit = cyc || pickAt(cursorW);
  let replaceSel = false; // PICKADD 0: a pick replaces the set, Shift+pick adds or takes away
  if (getVar('PICKADD') === 0 && !(k === 'select' && selRemoveMode)) { replaceSel = !e.shiftKey; removing = !!(e.shiftKey && hit && sel.has(hit.id)); }
  if (hit && !cyc && toggles.selcycle) {
    const all = pickAllAt(cursorW);
    if (all.length > 1) {
      popupMenu(e.clientX + 12, e.clientY + 12, all.slice(0, 12).map((x) => ({ label: `${TYPE_NAMES[x.type] || x.type}  ·  ${x.layer}`, run: () => applyIds([x.id], removing) })), `Selection (${all.length})`);
      return;
    }
  }
  if (hit) {
    cycle = null; if (selVp) { selVp = null; scheduleDraw(true); }
    if (!run && sel.has(hit.id) && !e.shiftKey && !hoverGrip) { dragSel = { s0: cursorS.slice(), w0: cursorW.slice(), btn: 0, moved: false }; return; } // press on the selection: drag it (MOVE), Ctrl copies
    if (replaceSel) sel.clear();
    applyIds([hit.id], removing); return;
  }
  if (!run && inPaper()) { // viewport frames are picked on their border; a second press on it drags the frame
    const vb = vpBorderHit(cursorW);
    if (vb) {
      if (selVp === vb.id) { pushUndo(); vpDrag = { vp: vb, corner: 'move', start: cursorW.slice(), orig: { x: vb.x, y: vb.y, w: vb.w, h: vb.h } }; return; }
      sel.clear(); selVp = vb.id; selChanged(); refreshStatusSpace(); return;
    }
    if (selVp) { selVp = null; selChanged(); refreshStatusSpace(); }
  }
  { const pa = getVar('PICKAUTO'); if (k === 'select' ? !(pa & 1) : !(pa & 4)) { if (replaceSel && sel.size) { sel.clear(); selChanged(); } return; } } // PICKAUTO: no window from a click in empty space
  box = { a: cursorW.slice(), b: cursorW.slice(), s0: cursorS.slice(), sPts: [cursorS.slice()], wPts: [cursorW.slice()], dragged: false, armed: false, remove: removing, replace: replaceSel };
  scheduleDraw();
});
ov.addEventListener('pointermove', (e) => {
  shiftHeld = !!e.shiftKey;
  updateCursor(e);
  if (rtz && (e.buttons & 1)) { const f = Math.exp(-(cursorS[1] - rtz.y) * 0.01); rtz.y = cursorS[1]; view.zoomAt(view.w / 2, view.h / 2, f); cursorW = view.s2w(cursorS[0], cursorS[1]); noteViewMove(); scheduleDraw(true); return; }
  if (pan) {
    view.cx = pan.cx - (cursorS[0] - pan.s[0]) / view.scale;
    view.cy = pan.cy + (cursorS[1] - pan.s[1]) / view.scale;
    cursorW = view.s2w(cursorS[0], cursorS[1]);
    noteViewMove(); scheduleDraw(true); return;
  }
  if (vpDrag && (e.buttons & 1)) {
    const d = vpDrag, o = d.orig, dx = cursorW[0] - d.start[0], dy = cursorW[1] - d.start[1];
    let x0 = o.x, y0 = o.y, x1 = o.x + o.w, y1 = o.y + o.h;
    if (d.corner === 'move') { x0 += dx; x1 += dx; y0 += dy; y1 += dy; }
    else { if (d.corner[1] === 'l') x0 += dx; else x1 += dx; if (d.corner[0] === 'l') y0 += dy; else y1 += dy; }
    const keepC = [d.vp.x + d.vp.w / 2, d.vp.y + d.vp.h / 2];
    const ncx = (Math.min(x0, x1) + Math.max(x0, x1)) / 2, ncy = (Math.min(y0, y1) + Math.max(y0, y1)) / 2;
    if (d.corner !== 'move') { d.vp.cx += (ncx - keepC[0]) / d.vp.scale; d.vp.cy += (ncy - keepC[1]) / d.vp.scale; } // the model stays put on the paper
    d.vp.x = Math.min(x0, x1); d.vp.y = Math.min(y0, y1); d.vp.w = Math.max(1, Math.abs(x1 - x0)); d.vp.h = Math.max(1, Math.abs(y1 - y0));
    dirty = true; scheduleDraw(true); return;
  }
  if (gripDrag && (e.buttons & 1) && Math.hypot(cursorS[0] - gripDrag.s0[0], cursorS[1] - gripDrag.s0[1]) > 4) gripDrag.moved = true;
  if (dragSel) { if ((e.buttons & (dragSel.btn === 2 ? 2 : 1)) && Math.hypot(cursorS[0] - dragSel.s0[0], cursorS[1] - dragSel.s0[1]) > 5) dragSel.moved = true; scheduleDraw(); return; }
  hoverGrip = null;
  if (box) {
    box.b = cursorW.slice();
    if (e.buttons & 1) {
      const last = box.sPts[box.sPts.length - 1];
      if (Math.hypot(cursorS[0] - last[0], cursorS[1] - last[1]) > 2) { box.sPts.push(cursorS.slice()); box.wPts.push(cursorW.slice()); }
      if (Math.hypot(cursorS[0] - box.s0[0], cursorS[1] - box.s0[1]) > 4 && !box.armed) box.dragged = true;
    }
  } else if (!pending || pending.kind === 'select' || pending.kind === 'entity') {
    if (!run && sel.size) hoverGrip = GR.gripAt(gripList(), cursorS, GRIP_PX + 1);
    if (app16h) app16h.gripHover(hoverGrip, cursorS, e);
    if (cycle && !cycleHere()) cycle = null;
    const hit = hoverGrip ? null : cycledPick() || pickAt(cursorW, pending && pending.kind === 'entity' ? pending.opts.types : undefined);
    const spv = getVar('SELECTIONPREVIEW');
    hoverId = hit && (run ? spv & 1 : spv & 2) ? hit.id : null;
    if (app16h) app16h.hover(!run && hit ? hit.id : null, cursorS);
    lockHover = !hit && !run && !box ? lockedAt(cursorW) : null;
    const hc = conAt(cursorS[0], cursorS[1]); if (hc !== hotCon) hotCon = hc;
  } else hoverId = null;
  scheduleDraw();
});
/** Drop of a dragged selection: move it (Ctrl: copy); a right-drag asks what to do. */
function dropSel(d, e) {
  const dx = cursorW[0] - d.w0[0], dy = cursorW[1] - d.w0[1], ids = [...sel].filter((id) => entById.has(id));
  const go = (copy, asBlock) => {
    if (!ids.length) return;
    if (asBlock) { clipStore(ids, d.w0); runCommand('PASTEBLOCK'); Promise.resolve().then(() => { if (pending && pending.kind === 'point' && run && run.name === 'PASTEBLOCK') resolvePending([cursorW[0], cursorW[1]]); }); return; }
    pushUndo(); const M = G.matTranslate(dx, dy); let n = 0;
    for (const id of ids) { const ent = entById.get(id); if (!ent) continue; const t = G.transform(ent, M); if (copy) addEnt({ ...t, id: undefined }); else updateEnt({ ...t, id }); n++; }
    echo(`${n} object(s) ${copy ? 'copied' : 'moved'}.`); scheduleDraw(true);
  };
  if (d.btn === 2) popupMenu(e.clientX, e.clientY, [{ label: 'Move Here', run: () => go(false) }, { label: 'Copy Here', run: () => go(true) }, { label: 'Paste as Block', run: () => go(false, true) }, '-', { label: 'Cancel', run: () => {} }]);
  else go(!!(e.ctrlKey || e.metaKey));
}
ov.addEventListener('pointerup', (e) => {
  if (rtz) { rtz = null; return; }
  if (dragSel) { const d = dragSel; dragSel = null; if (d.moved) dropSel(d, e); else if (d.btn === 2) canvasMenu(d.cx, d.cy); scheduleDraw(); return; }
  if (pan && (e.button === 1 || e.button === 0)) { pan = null; viewMoving = 0; ov.classList.remove('panning'); scheduleDraw(true); return; }
  if (vpDrag && e.button === 0) { vpDrag = null; updateTitle(); schedulePanels(); scheduleDraw(true); return; }
  if (e.button === 0 && gripDrag) {
    const g = gripDrag; gripDrag = null;
    if (g.moved && pending && pending.opts.grip && pending.kind === 'point') { updateCursor(e); acceptPoint(effPt.slice()); }
    return;
  }
  if (e.button === 0 && box) {
    const pd = getVar('PICKDRAG'); // 0 click two corners, 1 press and drag, 2 either
    if (box.dragged && pd !== 0) {
      const b = box; box = null;
      if (b.replace) sel.clear();
      if (b.wPts.length >= 3) polySelect(b.wPts, b.lasso || SL.lassoMode(b.sPts), b.remove); else boxSelect(b.a, b.b, b.remove);
    } else if (pd === 1) box = null; // press and drag only: a click alone draws no window
    else { box.dragged = false; box.armed = true; } // click-click window
    scheduleDraw();
  }
});
ov.addEventListener('dblclick', (e) => { // double-click an annotation object to edit its text
  if (run || e.button !== 0 || opt9.dblEdit === false) return;
  updateCursor(e);
  if (curLayout()) { // double-click in a viewport works in it (MSPACE), outside goes back to the paper (PSPACE)
    const pp = paperPt();
    if (mspace) { const av = activeVp(); if (!av || !LY.vpContains(av, pp)) { const o = vpAt(pp); if (o) enterVp(o.id); else exitVp(); return; } }
    else if (!pickAt(cursorW, ['text', 'mtext', 'dim', 'mleader'])) { const o = vpAt(pp); if (o) { enterVp(o.id); return; } }
  }
  const cid = conAt(cursorS[0], cursorS[1]);
  if (cid) { box = null; startRun('DCEDIT', (c) => CMDS.DCEDIT(Object.assign(Object.create(c), { preset: { cid } }))); return; }
  const tbl = pickAt(cursorW, ['table']);
  if (tbl && TB.cellAt(tbl, cursorW)) {
    box = null; sel.clear(); selChanged();
    const pt = cursorW.slice();
    startRun('TABLEDIT', (c) => CMDS.TABLEDIT(Object.assign(Object.create(c), { preset: { text: true } })));
    Promise.resolve().then(() => { if (pending && pending.kind === 'entity' && run && run.name === 'TABLEDIT') resolvePending({ ent: tbl, pt }); });
    return;
  }
  const hit = pickAt(cursorW, ['text', 'mtext', 'attdef', 'dim', 'mleader']);
  if (!hit) {
    const ins = pickAt(cursorW, ['insert']);
    if (!ins) { // other objects: polylines → PEDIT, hatches → the hatch tab / HATCHEDIT, the rest → Quick Properties
      const o = pickAt(cursorW);
      if (!o) return;
      box = null; sel.clear(); sel.add(o.id); selChanged();
      if (o.type === 'polyline') { runCommand('PEDIT'); return; }
      if (o.type === 'hatch') { runCommand('HATCHEDIT'); Promise.resolve().then(() => { if (pending && pending.kind === 'entity' && run && run.name === 'HATCHEDIT') resolvePending({ ent: o, pt: cursorW.slice() }); }); return; }
      if (o.type === 'mline' && CMDS.MLEDIT) { runCommand('MLEDIT'); return; }
      if (app14) app14.quickProps(true);
      return;
    }
    box = null; sel.clear(); selChanged();
    if ((ins.attribs || []).length) MG_.attribDialog(ins);
    else if (doc.blocks[ins.block] && !doc.blocks[ins.block].xref && !doc.blocks[ins.block].underlay && !doc._bedit) { runCommand('BEDIT'); answerNext(ins.dynBlock || ins.block); }
    return;
  }
  if (hit.type === 'attdef') { box = null; sel.clear(); sel.add(hit.id); showPalette('props', true); selChanged(); return; }
  box = null; sel.clear();
  runCommand('TEXTEDIT');
  Promise.resolve().then(() => { if (pending && pending.kind === 'entity' && run && run.name === 'TEXTEDIT') resolvePending({ ent: hit, pt: cursorW.slice() }); });
});
ov.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (tilesOn()) { const r = ov.getBoundingClientRect(), i = tileAt(e.clientX - r.left, e.clientY - r.top); if (i >= 0 && i !== tiles.active) activateTile(i); }
  updateCursor(e);
  { const now = performance.now(); if (now - lastWheelSave > 800) saveView(); lastWheelSave = now; }
  const notches = e.deltaY / (e.deltaMode === 1 ? 3 : 100), step = 1 + Math.max(3, Math.min(100, getVar('ZOOMFACTOR') || 60)) / 240; // ZOOMFACTOR 60: about 25% a notch
  const f = Math.pow(step, (getVar('ZOOMWHEEL') === 1 ? 1 : -1) * notches);
  view.zoomAt(cursorS[0], cursorS[1], f);
  cursorW = view.s2w(cursorS[0], cursorS[1]); computeEff();
  noteViewMove(); scheduleDraw(true);
}, { passive: false });

// ------------------------------------------------------------------ keyboard
/** Ctrl+Tab / Ctrl+Shift+Tab: next / previous drawing; Ctrl+F4 closes it; Ctrl+PageDown / PageUp: next / previous layout tab. */
/** CONSTRAINTINFER: horizontal, vertical and coincident constraints for what was just drawn (only where the geometry already holds them). */
function inferConstraints(made) {
  const ents = made.filter((e) => e && (e.type === 'line' || e.type === 'polyline' || e.type === 'arc')); if (!ents.length) return;
  const near = new Set(ents.map((e) => e.id));
  const pool = [...ents]; for (const e of ents) { const b = bboxOf(e); if (b) for (const o of nearEnts([b[0] - 1e-6, b[1] - 1e-6, b[2] + 1e-6, b[3] + 1e-6])) if (!near.has(o.id) && (o.type === 'line' || o.type === 'arc' || o.type === 'polyline')) { near.add(o.id); pool.push(o); } }
  let add = []; try { add = K.autoConstraints(pool, doc.constraints || [], { dist: 1e-6, angle: 1e-9 }).filter((k) => k.refs.some((rf) => ents.some((e) => e.id === rf.id))); } catch { add = []; }
  // parallel / perpendicular with a joined segment (not horizontal or vertical, which are inferred above)
  const segs = (e) => { const P = e.type === 'line' ? [[e.x1, e.y1], [e.x2, e.y2]] : e.type === 'polyline' ? (e.pts || []) : []; const out = []; const n = e.type === 'polyline' ? P.length - (e.closed ? 0 : 1) : 1; for (let i = 0; i < n && P.length > 1; i++) { if (e.type === 'polyline' && P[i][2]) continue; out.push({ ref: e.type === 'line' ? { id: e.id } : { id: e.id, seg: i }, a: P[i], b: P[(i + 1) % P.length] }); } return out; };
  const hv = (s0) => { const t = Math.atan2(s0.b[1] - s0.a[1], s0.b[0] - s0.a[0]); return Math.abs(Math.sin(t)) < 1e-9 || Math.abs(Math.cos(t)) < 1e-9; };
  const touch = (s1, s2) => [s1.a, s1.b].some((p) => [s2.a, s2.b].some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6));
  const all = pool.flatMap(segs), mine = ents.flatMap(segs), have = (t, r1, r2) => [...(doc.constraints || []), ...add].some((k) => k.type === t && k.refs.length === 2 && ((JSON.stringify(k.refs[0]) === JSON.stringify(r1) && JSON.stringify(k.refs[1]) === JSON.stringify(r2)) || (JSON.stringify(k.refs[0]) === JSON.stringify(r2) && JSON.stringify(k.refs[1]) === JSON.stringify(r1))));
  for (const s1 of mine) {
    if (hv(s1)) continue;
    for (const s2 of all) {
      if (s1 === s2 || (s2.ref.id === s1.ref.id && s2.ref.seg === s1.ref.seg) || hv(s2) || !touch(s1, s2)) continue;
      const u = [s1.b[0] - s1.a[0], s1.b[1] - s1.a[1]], v = [s2.b[0] - s2.a[0], s2.b[1] - s2.a[1]], lu = Math.hypot(u[0], u[1]), lv = Math.hypot(v[0], v[1]); if (!(lu > 0 && lv > 0)) continue;
      const cr = (u[0] * v[1] - u[1] * v[0]) / (lu * lv), dt = (u[0] * v[0] + u[1] * v[1]) / (lu * lv);
      const t = Math.abs(cr) < 1e-9 ? 'parallel' : Math.abs(dt) < 1e-9 ? 'perpendicular' : null;
      if (t && !have(t, s1.ref, s2.ref)) add.push({ id: K.newCid(), type: t, refs: [s2.ref, s1.ref] });
    }
  }
  if (add.length) { doc.constraints = [...(doc.constraints || []), ...add]; dirty = true; scheduleDraw(); }
}
function stepTabs(key, back) {
  if (key === 'F4') { closeTab(onStart ? -1 : curTab); return; }
  if (key === 'Tab') { const n = docTabs.length; if (n < 2 || onStart) return; activateTab((curTab + (back ? n - 1 : 1)) % n); return; }
  const names = ['Model', ...(doc.layouts || []).map((l) => l.name)], cur = curLayout() ? names.indexOf(curLayout().name) : 0;
  const i = cur + (key === 'PageDown' ? 1 : -1); if (i < 0 || i >= names.length) return;
  setSpace(names[i]);
}
/** Ctrl+R: the next tiled viewport, or the next layout viewport. */
function nextViewport() {
  if (tilesOn()) { activateTile((tiles.active + 1) % tiles.rects.length); return; }
  const lay = curLayout(); if (!lay) return;
  const vps = (lay.viewports || []).filter((v) => v.on !== false); if (!vps.length) return;
  const av = activeVp(), i = av ? vps.findIndex((v) => v.id === av.id) : -1;
  if (i === vps.length - 1 && mspace) { exitVp(); return; }
  enterVp(vps[i + 1].id);
}
const HOLD_KEYS = { // the temporary overrides (held with Shift)
  KeyE: () => ({ kind: 'end' }), KeyV: () => ({ kind: 'mid' }), KeyC: () => ({ kind: 'cen' }),
  KeyA: () => ({ t: { osnap: !toggles.osnap } }), Quote: () => ({ t: { osnap: !toggles.osnap } }), KeyQ: () => ({ t: { otrack: !toggles.otrack } }), KeyX: () => ({ t: { polar: !toggles.polar } }),
  KeyD: () => ({ t: { osnap: false, otrack: false, polar: false, snap: false } }), KeyL: () => ({ t: { osnap: false, otrack: false, polar: false, snap: false } }),
};
function lockedAt(p) { let e = null; try { e = pickAt(p, undefined, PICK_PX, true); } catch { e = null; } const L = e && layerOf(doc, e.layer); return L && L.locked ? e : null; }
function isTypingTarget(t) { return t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable); }
function handleEsc() {
  if (selVp && !run) { selVp = null; scheduleDraw(true); schedulePanels(); refreshStatusSpace(); }
  closePopups();
  if (dyn.kwOpen) { dyn.kwOpen = false; scheduleDraw(); return; }
  if (ac.items.length) { hideAC(); cmdIn.value = ''; return; }
  if (!run && lispH && lispH.partial !== null) { lispH.onCancel(); cmdIn.value = ''; echo('*Cancel*'); return; } // Esc drops an unfinished LISP expression
  if (run) { cancelCommand(); return; }
  if (box) { box = null; scheduleDraw(); return; }
  if (sel.size) { sel.clear(); selChanged(); }
  cmdIn.value = '';
}
// status bar toggles, left to right
const CHIP_DEFS = [
  ['grid', 'GRID', 'Grid display — GRIDMODE (F7)'], ['snap', 'SNAP', 'Snap the cursor to grid steps — SNAPMODE (F9)'],
  ['ortho', 'ORTHO', 'Ortho: keep to horizontal and vertical — ORTHOMODE (F8; hold Shift to flip it for a moment)'],
  ['polar', 'POLAR', 'Polar tracking (F10). Right-click to pick the angle step'],
  ['iso', 'ISO', 'Isometric drafting — ISODRAFT (F5 or Ctrl+E steps through the Left, Top and Right planes). Right-click to pick a plane'],
  ['otrack', 'OTRACK', 'Object snap tracking: rest on a snap point to pick it up — TRACKMODE (F11)'],
  ['osnap', 'OSNAP', 'Object snap — OSNAPMODE (F3). Right-click, or Shift+right-click in the drawing, for a one-time snap'],
  ['lwt', 'LWT', 'Show lineweights — LWDISPLAY'], ['dyn', 'DYN', 'Dynamic input next to the cursor — DYNMODE (F12)'],
];
const palState = { props: false, layers: false, cmdline: true };
const chipOn = (k) => (k === 'lockui' ? !!getVar('LOCKUI') : k === 'qprops' ? getVar('QPMODE') > 0 : k === 'annovis' ? getVar('ANNOALLVISIBLE') !== 0 : k === 'annoauto' ? getVar('ANNOAUTOSCALE') > 0 : k === 'annomon' ? getVar('ANNOMONITOR') > 0 : k === 'lwt' ? !!doc.lwdisplay : k === 'fullcursor' ? settings.cursorSize >= 100 : k === 'isolate' ? isoHidden.size > 0 : k === 'clean' ? !!(document.body && document.body.classList && document.body.classList.contains('clean')) : k in palState ? palState[k] : !!toggles[k]);
let ribbonApi = null;
function refreshChips() {
  for (const c of chipEls) {
    const k = c.dataset.t; c.classList.toggle('on', k !== 'anno' && k !== 'units' && chipOn(k));
    if (k === 'anno' || k === 'units') { const v = c.querySelector ? c.querySelector('.cv') : null; if (v) v.textContent = k === 'anno' ? doc.cannoscale || '1:1' : X14.LUNITS_NAMES[X14.unitsOf(doc).lunits] || cap(lunits); }
    if (k === 'polar') c.title = `Polar tracking every ${P.fmt(settings.polarAng)}° (F10). Right-click to pick the angle step`;
  }
  if (ribbonApi) ribbonApi.refresh(chipOn);
}
const chipEls = [];
function setIsoplane(pl, turnOn) {
  settings.isoplane = pl;
  if (turnOn && !toggles.iso) { toggles.iso = true; }
  echo(`<Isoplane ${ISO.PLANE_LABEL[pl]}>`); saveToggles(); refreshChips(); computeEff(); scheduleDraw(true);
}
const setToggle = (k, v) => {
  if (k === 'lwt') { doc.lwdisplay = v ?? !doc.lwdisplay; if (!doc.lwdisplay) delete doc.lwdisplay; dirty = true; updateTitle(); echo(`<LWT ${doc.lwdisplay ? 'on' : 'off'}>`); refreshChips(); scheduleDraw(true); return; }
  toggles[k] = v ?? !toggles[k];
  if (k === 'ortho' && toggles.ortho) toggles.polar = false;
  if (k === 'polar' && toggles.polar) toggles.ortho = false;
  if (k === 'otrack' && !toggles.otrack) acquired = [];
  if (k === 'iso') { echo(toggles.iso ? `<Isoplane ${ISO.PLANE_LABEL[settings.isoplane]}>` : '<Isometric drafting off>'); saveToggles(); refreshChips(); computeEff(); scheduleDraw(true); return; }
  if (k === 'pickstyle') { echo(`<Group ${toggles.pickstyle ? 'on' : 'off'}>`); saveToggles(); refreshChips(); return; }
  if (k === 'selcycle') { echo(`<Selection cycling ${toggles.selcycle ? 'on' : 'off'}>`); saveToggles(); refreshChips(); return; }
  if (k === 'transp') { RENDER.transp = toggles.transp; echo(`<Transparency ${toggles.transp ? 'on' : 'off'}>`); saveToggles(); refreshChips(); scheduleDraw(true); return; }
  echo(`<${k.toUpperCase()} ${toggles[k] ? 'on' : 'off'}>`);
  saveToggles(); refreshChips(); computeEff(); scheduleDraw(true);
};

// ------------------------------------------------------------------ grip editing
const GRIP_LABEL = { STRETCH: 'stretch point', MOVE: 'move point', ROTATE: 'rotation angle', SCALE: 'scale factor', MIRROR: 'second point' };
/** DYNDIGRIP: the fixed end a stretched line end (or polyline vertex) is measured from, so its length and angle can be typed. */
function gripDimBase(list, g) {
  if (!(getVar('DYNDIGRIP') & 5) || list.length !== 1) return null;
  const e = list[0];
  if (e.type === 'line' && g.kind === 'end') return g.i === 0 ? [e.x2, e.y2] : [e.x1, e.y1];
  if (e.type === 'arc' && g.kind === 'arcrad') return [e.cx, e.cy]; // the arc's Radius grip option: the field is the radius
  if (e.type === 'polyline' && g.kind === 'end' && e.pts && e.pts.length > 1) { const i = g.i, n = e.pts.length, j = i > 0 ? i - 1 : e.closed ? n - 1 : 1; return e.pts[j] ? [e.pts[j][0], e.pts[j][1]] : null; }
  return null;
}
function startGrip(g) {
  hoverGrip = null;
  startRun('GRIP', (c, r) => gripCmd(c, r, g), { grip: g });
}
async function gripCmd(c, r, g) {
  if (g.kind === 'dyn' && app10) return app10.dynGrip(c, r, g);
  if (g.kind === 'arr' && app18h) return app18h.arrayGrip(c, r, g);
  let mode = g.kind === 'gcen' ? 'MOVE' : 'STRETCH', base = g.pt.slice(), copy = false; // a group's center grip moves the group
  const made = [];
  const ids = [...sel].filter((id) => entById.has(id));
  r.hot = g.pt.slice(); lastPt = base.slice();
  const ents = () => ids.map((id) => c.get(id)).filter(Boolean);
  const stretchTo = (q) => [r.hot[0] + q[0] - base[0], r.hot[1] + q[1] - base[1]];
  const stretchAll = (q) => { const t = stretchTo(q); if (g.kind !== 'arcrad') return GR.stretchEnts(ents(), r.hot, t, doc); const R = Math.hypot(t[0] - g.c[0], t[1] - g.c[1]); return R > 1e-9 ? ents().filter((e) => e.id === g.id && e.type === 'arc').map((e) => ({ ...e, r: R })) : []; };
  for (;;) {
    r.mode = mode;
    const preview = (q) => {
      if (mode === 'STRETCH') return stretchAll(q);
      const M = GR.gripMatrix(mode, base, q); if (!M) return [];
      const out = []; for (const e of ents().slice(0, 400)) { try { out.push(G.transform(e, M)); } catch { /* */ } } return out;
    };
    const v = await c.point(`** ${mode}${copy ? ' (copies)' : ''} ** Specify ${GRIP_LABEL[mode]}`, {
      base, keywords: mode === 'ROTATE' || mode === 'SCALE' ? ['Base point', 'Copy', 'Undo', 'Reference', 'eXit'] : ['Base point', 'Copy', 'Undo', 'eXit'], hiddenKw: ['MOve', 'MIrror', 'ROtate', 'SCale', 'STretch', 'Reference'], preview, numbers: mode === 'ROTATE' || mode === 'SCALE', grip: true, dimBase: mode === 'STRETCH' && !copy ? gripDimBase(ents(), g) : null, gripFrom: g.pt.slice(),
    });
    if (v === null || v === undefined) { mode = GR.nextGripMode(mode); continue; } // Enter / Space: next mode
    if (v === 'eXit') return;
    if (typeof v === 'string' && /^(MOve|MIrror|ROtate|SCale|STretch)$/.test(v)) { mode = { MOve: 'MOVE', MIrror: 'MIRROR', ROtate: 'ROTATE', SCale: 'SCALE', STretch: 'STRETCH' }[v]; continue; } // typed or picked from the hot-grip menu
    if (v === 'Reference' && (mode === 'ROTATE' || mode === 'SCALE')) { // ROTATE / SCALE Reference: old angle or length, then the new one
      const rot = mode === 'ROTATE';
      const a = rot ? await c.angle('Specify reference angle <0>:', { default: 0 }) : await c.dist('Specify reference length <1>', { default: 1, base });
      if (typeof a !== 'number' || (!rot && !(a > 0))) continue;
      const b = rot ? await c.angle('Specify new angle:', { base }) : await c.dist('Specify new length:', { base });
      if (typeof b !== 'number') continue;
      const M = rot ? G.matMul(G.matTranslate(base[0], base[1]), G.matMul(G.matRotate(b - a), G.matTranslate(-base[0], -base[1]))) : G.matMul(G.matTranslate(base[0], base[1]), G.matMul(G.matScaleXY(b / a, b / a), G.matTranslate(-base[0], -base[1])));
      const out = []; for (const e of ents()) { try { out.push(G.transform(e, M)); } catch { /* */ } }
      if (copy) { made.push(out.map((e) => { const { id, ...rest } = e; return c.add(rest).id; })); continue; }
      for (const e of out) c.update(e); return;
    }
    if (v === 'Copy') { copy = true; continue; }
    if (v === 'Base point') { const b = await c.point('Specify base point:'); if (Array.isArray(b)) base = b.slice(); continue; }
    if (v === 'Undo') { const last = made.pop(); if (last) c.remove(last); else echo('Nothing to step back.'); continue; }
    let out = [];
    if (mode === 'STRETCH') { if (typeof v === 'number') { echo('Pick or type a point.', 'err'); continue; } out = stretchAll(v); }
    else {
      const M = GR.gripMatrix(mode, base, v);
      if (!M) { echo('That value does not give a change; try again.', 'err'); continue; }
      for (const e of ents()) { try { out.push(G.transform(e, M)); } catch { /* */ } }
    }
    if (!out.length) { echo('Nothing changed.'); if (!copy) return; continue; }
    if (copy) { const added = out.map((e) => { const { id, ...rest } = e; return c.add(rest).id; }); made.push(added); continue; }
    for (const e of out) c.update(e);
    return;
  }
}

// ------------------------------------------------------------------ popup menus
function menuItems(m, items) {
  for (const it of items) {
    if (it === '-') { m.appendChild(h('div', { class: 'menu-sep' })); continue; }
    if (it.title && !it.run && !it.sub) { const t = h('div', { class: 'menu-title' }); t.textContent = it.title; m.appendChild(t); continue; }
    const b = h('button');
    if (it.icon && ICONS[it.icon]) b.innerHTML = ICONS[it.icon];
    const lbl = h('span'); lbl.textContent = it.label; b.appendChild(lbl);
    if (it.hint) { const hs = h('span', { class: 'hint' }); hs.textContent = it.hint; b.appendChild(hs); }
    if (it.on) b.classList.add('checked');
    if (it.tip) b.title = it.tip;
    if (it.disabled) { b.disabled = true; m.appendChild(b); continue; }
    if (it.sub) {
      const sw = h('div', { class: 'subwrap' }); const sm = h('div', { class: 'menu popmenu' });
      menuItems(sm, it.sub); sw.append(b, sm); m.appendChild(sw); continue;
    }
    b.onclick = () => { closePopups(); it.run(); if (!isTypingTarget(document.activeElement) || document.activeElement === cmdIn) cmdIn.focus(); };
    m.appendChild(b);
  }
}
function popupMenu(x, y, items, title) {
  closePopups();
  const wrapEl = h('span', { class: 'dropdown popwrap' });
  const m = h('div', { class: 'menu popmenu' });
  if (title) { const t = h('div', { class: 'menu-title' }); t.textContent = title; m.appendChild(t); }
  menuItems(m, items);
  wrapEl.appendChild(m); document.body.appendChild(wrapEl);
  m.style.position = 'fixed';
  m.style.left = `${Math.max(4, Math.min(window.innerWidth - 200, x))}px`;
  m.style.top = `${Math.max(4, Math.min(window.innerHeight - (m.offsetHeight || 300) - 4, y))}px`;
}
function snapItems() {
  const kinds = ['end', 'mid', 'cen', 'quad', 'int', 'per', 'nea', 'tan', 'ins', '-', 'from', 'm2p', '-', 'none'];
  return [
    ...kinds.map((k) => (k === '-' ? '-' : { label: T.OVERRIDE_LABELS[k], on: override === k, run: () => { echo(`Snap for this point: ${T.OVERRIDE_LABELS[k]}`); setOverride(k); } })),
    '-', { label: `Running object snap ${toggles.osnap ? 'off' : 'on'}`, run: () => setToggle('osnap') },
  ];
}
function snapMenu(x, y) { popupMenu(x, y, snapItems(), 'Snap once to'); }
/** Shortcut menu for a right-click in the drawing: depends on whether a command runs and what is selected. */
function canvasMenu(x, y) {
  x += 2; y += 2;
  const cmd = (name) => () => runCommand(name);
  const clipEmpty = !getClip() || !getClip().ents.length;
  if (run && pending) {
    const kws = activeKeywords();
    const pointish = ['point', 'dist', 'angle'].includes(pending.kind);
    popupMenu(x, y, [
      { label: 'Enter', hint: 'Enter', run: () => submitInput(cmdIn.value, false) },
      { label: 'Cancel', hint: 'Esc', run: () => cancelCommand() },
      ...(kws.length ? ['-', ...kws.map((k) => ({ label: k, run: () => { if (!pending) return; echoInput(k); resolvePending(k); } }))] : []),
      ...(run.grip && app16h ? ['-', ...app16h.hotGripItems()] : []),
      '-', { label: 'Recent Input', sub: recentInputs.length ? recentInputs.slice(0, 10).map((t) => ({ label: t, run: () => { if (pending) submitInput(t); } })) : [{ label: 'Nothing typed yet', disabled: true }] },
      ...(pointish ? [{ label: 'Snap Overrides', sub: snapItems() }] : []),
      '-', { label: 'Pan', icon: 'PAN', run: () => runTransparent('PAN') }, { label: 'Zoom', icon: 'zin', run: () => runTransparent('ZOOM') },
      { label: 'QuickCalc', icon: 'QUICKCALC', run: () => runCommand('QUICKCALC') },
    ], run.grip ? 'Grip edit' : run.name);
    return;
  }
  if (run) { popupMenu(x, y, [{ label: 'Cancel', hint: 'Esc', run: () => cancelCommand() }], run.name); return; }
  const recent = recentCmds.slice(0, 8).map((n) => ({ label: n, run: cmd(n) }));
  const head = [
    { label: lastCmd ? `Repeat ${lastCmd}` : 'Repeat', disabled: !lastCmd, run: () => runCommand(lastCmd) },
    { label: 'Recent Input', sub: recent.length ? recent : [{ label: 'Nothing yet', disabled: true }] },
  ];
  const clipItems = [
    { label: 'Cut', icon: 'CUT', hint: 'Ctrl+X', disabled: !sel.size, run: cmd('CUTCLIP') },
    { label: 'Copy', icon: 'CLIPCOPY', hint: 'Ctrl+C', disabled: !sel.size, run: cmd('COPYCLIP') },
    { label: 'Copy with Base Point', icon: 'COPYBASE', hint: 'Ctrl+Shift+C', disabled: !sel.size, run: cmd('COPYBASE') },
    { label: 'Paste', icon: 'PASTE', hint: 'Ctrl+V', disabled: clipEmpty, run: cmd('PASTECLIP') },
    { label: 'Paste as Block', icon: 'PASTEBLOCK', hint: 'Ctrl+Shift+V', disabled: clipEmpty, run: cmd('PASTEBLOCK') },
    { label: 'Paste to Original Coordinates', icon: 'PASTEORIG', disabled: clipEmpty, run: cmd('PASTEORIG') },
  ];
  const clipboard = { label: 'Clipboard', sub: clipItems };
  if (sel.size) { // edit mode: the order AutoCAD drafters know (clipboard and isolate first, then the edits)
    popupMenu(x, y, [
      ...head, '-', clipboard,
      { label: 'Isolate', sub: [{ label: 'Isolate Objects', run: () => { const ids = [...sel]; sel.clear(); setIsolation(ids, 'isolate'); } }, { label: 'Hide Objects', run: () => { const ids = [...sel]; sel.clear(); setIsolation([...isoHidden, ...ids], 'hide'); } }, { label: 'End Object Isolation', disabled: !isoHidden.size, run: () => setIsolation([], null) }] },
      '-',
      { label: 'Erase', icon: 'ERASE', hint: 'Del', run: cmd('ERASE') }, { label: 'Move', icon: 'MOVE', run: cmd('MOVE') },
      { label: 'Copy Selection', icon: 'COPY', run: cmd('COPY') }, { label: 'Scale', icon: 'SCALE', run: cmd('SCALE') },
      { label: 'Rotate', icon: 'ROTATE', run: cmd('ROTATE') },
      { label: 'Draw Order', sub: [{ label: 'Bring to Front', run: () => { runCommand('DRAWORDER'); answerNext('Front'); } }, { label: 'Send to Back', run: () => { runCommand('DRAWORDER'); answerNext('Back'); } }, { label: 'Bring Above Objects', run: () => { runCommand('DRAWORDER'); answerNext('Above objects'); } }, { label: 'Send Under Objects', run: () => { runCommand('DRAWORDER'); answerNext('Under objects'); } }, { label: 'Bring Text and Dimensions to Front', run: () => { runCommand('TEXTTOFRONT'); answerNext('All'); } }, { label: 'Send Hatches to Back', run: () => runCommand('HATCHTOBACK') }] },
      { label: 'Group', icon: 'GROUP', run: cmd('GROUP') }, '-',
      { label: 'Add Selected', run: () => runCommand('ADDSELECTED') }, { label: 'Select Similar', icon: 'SELSIM', run: () => { const ids = similarTo(doc, selEnts(), ['Layer', 'Name', 'Objectstyle']); sel.clear(); for (const id of ids) if (isSelectable(entById.get(id))) sel.add(id); selChanged(); echo(`${sel.size} object(s) selected.`); } },
      { label: 'Deselect All', run: () => { sel.clear(); selChanged(); } }, '-',
      { label: 'Quick Select…', icon: 'QSELECT', run: cmd('QSELECT') }, { label: 'QuickCalc', icon: 'QUICKCALC', hint: 'Ctrl+8', run: cmd('QUICKCALC') },
      { label: 'Find…', icon: 'FIND', run: cmd('FIND') },
      { label: 'Properties', icon: 'PROPS', hint: 'Ctrl+1', run: () => showPalette('props', true) },
      { label: 'Quick Properties', icon: 'QPROPS', run: () => app14 && app14.quickProps(true) },
    ]);
    return;
  }
  const uLab = undoStack.length && undoStack[undoStack.length - 1].label ? ` ${undoStack[undoStack.length - 1].label}` : '';
  const rLab = redoStack.length && redoStack[redoStack.length - 1].label ? ` ${redoStack[redoStack.length - 1].label}` : '';
  popupMenu(x, y, [
    ...head, '-', clipboard,
    { label: 'Isolate', sub: [{ label: 'Isolate Objects', disabled: true }, { label: 'Hide Objects', disabled: true }, { label: 'End Object Isolation', disabled: !isoHidden.size, run: cmd('UNISOLATEOBJECTS') }] }, '-',
    { label: `Undo${uLab}`, icon: 'undo', hint: 'Ctrl+Z', disabled: !undoStack.length, run: cmd('UNDO') },
    { label: `Redo${rLab}`, icon: 'redo', hint: 'Ctrl+Y', disabled: !redoStack.length, run: cmd('REDO') },
    { label: 'Pan', icon: 'PAN', run: cmd('PAN') }, { label: 'Zoom', icon: 'zin', run: cmd('ZOOM') }, '-',
    { label: 'Action Recorder', sub: [{ label: 'Record', run: cmd('ACTRECORD') }, { label: 'Stop', run: cmd('ACTSTOP') }, { label: 'Play a Script…', run: cmd('SCRIPT') }] },
    { label: 'Quick Select…', icon: 'QSELECT', run: cmd('QSELECT') }, { label: 'QuickCalc', icon: 'QUICKCALC', hint: 'Ctrl+8', run: cmd('QUICKCALC') },
    { label: 'Find…', icon: 'FIND', run: cmd('FIND') }, '-',
    { label: 'Options…', icon: 'OPTIONS', run: cmd('OPTIONS') },
  ]);
}
function polarMenu(anchor) {
  const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: 0, top: 0 };
  popupMenu(r.left, r.top - 260, [
    ...T.POLAR_INCS.map((inc) => ({ label: `Every ${inc}°`, on: settings.polarAng === inc, run: () => { settings.polarAng = inc; if (!toggles.polar) setToggle('polar', true); else { saveToggles(); refreshChips(); } echo(`Polar step ${inc}°`); } })),
    '-', { label: toggles.polar ? 'Turn polar tracking off' : 'Turn polar tracking on', run: () => setToggle('polar') },
    { label: 'Tracking Settings…', run: () => app14 && app14.draftingDialog('polar') },
  ], 'Track angles');
}

// ------------------------------------------------------------------ command-line autocomplete
const acEl = h('div', { class: 'ac' }); acEl.hidden = true;
function hideAC() { ac.items = []; ac.idx = -1; acEl.hidden = true; acEl.innerHTML = ''; }
let acTimer = 0;
function updateAC() {
  const v = cmdIn.value, m = getVar('AUTOCOMPLETEMODE');
  const ok = v.trim() && (!pending || v.trim()[0] === "'") && !/[\s,<@#]/.test(v.trim()) && cmdHistIdx < 0 && (m & 1);
  clearTimeout(acTimer);
  if (!ok) { hideAC(); return; }
  P.AC_OPTS.vars = !!(m & 16);
  const items = [...P.suggestCommands(v, 10), ...(acOpts.content && !pending ? contentItems(v) : [])];
  const show = () => { ac.items = items; ac.idx = m & 2 && items.length ? 0 : -1; if (!items.length || !(m & 4)) { acEl.hidden = true; acEl.innerHTML = ''; if (!(m & 4)) { ac.items = items.slice(0, 1); } return; } renderAC(); };
  const delay = (getVar('AUTOCOMPLETEDELAY') || 0) * 1000;
  if (delay > 0 && typeof window.requestAnimationFrame === 'function' && !globalThis.process) { ac.items = items; ac.idx = m & 2 && items.length ? 0 : -1; acTimer = setTimeout(show, delay); } else show();
}
/** Content search in the suggestion list: layers, blocks, hatch patterns, text and dimension styles (pick one to use it). */
function contentItems(v) {
  const k = String(v).trim().toUpperCase(); if (k.length < 2) return [];
  const out = [], hit = (n) => String(n).toUpperCase().includes(k);
  for (const L of doc.layers) if (hit(L.name) && out.length < 4) out.push({ name: L.name, desc: 'Layer: make it current', content: 'layer', run: () => { setVar('CLAYER', L.name); echo(`Current layer: ${L.name}`); } });
  for (const n of Object.keys(doc.blocks || {})) if (!n.startsWith('*') && !doc.blocks[n].xref && hit(n) && out.length < 8) out.push({ name: n, desc: 'Block: insert it', content: 'block', run: () => { runCommand('-INSERT'); answerNext(n); } });
  for (const n of ['ANSI31', 'ANSI32', 'ANSI37', 'SOLID', 'BRICK', 'DOTS', 'GRAVEL', 'HONEY', 'NET', 'CROSS', ...Object.keys(doc.hatchPatterns || {})]) if (hit(n) && out.length < 10) out.push({ name: n, desc: 'Hatch pattern: hatch with it', content: 'hatch', run: () => { settings.hpPattern = n; try { setVar('HPNAME', n); } catch { /* */ } runCommand('HATCH'); } });
  for (const n of Object.keys(doc.textStyles || {})) if (hit(n) && out.length < 12) out.push({ name: n, desc: 'Text style: make it current', content: 'textstyle', run: () => { doc.ctextstyle = n; dirty = true; echo(`Current text style: ${n}`); } });
  for (const n of Object.keys(doc.dimStyles || {})) if (hit(n) && out.length < 14) out.push({ name: n, desc: 'Dimension style: make it current', content: 'dimstyle', run: () => { doc.cdimstyle = n; dirty = true; echo(`Current dimension style: ${n}`); } });
  return out.filter((it) => !P.COMMANDS[it.name.toUpperCase()]);
}
function pickAC(it) { if (it.run) { cmdIn.value = ''; hideAC(); it.run(); return; } const pre = cmdIn.value.trim()[0] === "'" ? "'" : ''; submitInput(pre + it.name); }
function renderAC() {
  acEl.innerHTML = '';
  ac.items.forEach((it, i) => {
    const row = h('div', { class: `ac-row${i === ac.idx ? ' act' : ''}` });
    const nm = h('span', { class: 'ac-name' }); nm.textContent = it.alias ? `${it.alias}  →  ${it.name}` : it.name;
    const ds = h('span', { class: 'ac-desc' }); ds.textContent = it.desc;
    row.append(nm, ds);
    row.addEventListener('pointerdown', (e) => { e.preventDefault(); pickAC(it); });
    if (it.content) row.classList.add('ac-content');
    acEl.appendChild(row);
  });
  acEl.hidden = false;
}
cmdIn.addEventListener('input', () => { cmdHistIdx = -1; updateAC(); scheduleDraw(); });

// r20: F-keys and Ctrl shortcuts reach the drawing while a palette field has focus (fields keep their own
// editing keys); Esc in such a field hands focus back to the command line.
let keyHandler = null;
document.addEventListener('keydown', (e) => {
  const t = e.target; if (t === cmdIn || !isTypingTarget(t) || !keyHandler) return;
  if (t.closest && t.closest('#dialog, #help, .popmenu')) return;
  const k = String(e.key || ''), mod = e.ctrlKey || e.metaKey;
  if (k === 'Escape') { setTimeout(() => { const a = document.activeElement; if (!a || a === document.body || a === t) { if (a === t && t.blur) t.blur(); cmdIn.focus(); } }, 0); return; }
  const fkey = /^F([1-9]|1[0-2])$/.test(k), ctrl = mod && !e.altKey && (k.length === 1 ? !'cvxazy'.includes(k.toLowerCase()) : k === 'Tab' || k === 'F4');
  if (!fkey && !ctrl) return;
  e.stopPropagation(); e.preventDefault();
  keyHandler({ key: k, code: e.code || '', target: cmdIn, ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey, altKey: e.altKey, repeat: e.repeat, preventDefault() {}, stopPropagation() {} });
}, true);
document.addEventListener('keydown', keyHandler = function onKeyDown(e) {
  const t = e.target, typing = isTypingTarget(t), inCmd = t === cmdIn;
  const mod = e.ctrlKey || e.metaKey;
  { // round 17: Ctrl+J / Ctrl+M act as Enter, Ctrl+[ and Ctrl+\ as Esc; Alt key tips on the ribbon
    const kk = String(e.key || '').toLowerCase();
    if (e.ctrlKey && !e.shiftKey && !e.altKey && ['j', 'm', '[', '\\'].includes(kk) && !(typing && !inCmd)) { e.preventDefault(); return onKeyDown({ key: kk === 'j' || kk === 'm' ? 'Enter' : 'Escape', code: '', target: e.target, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, preventDefault() {}, stopPropagation() {} }); }
    altAlone = e.key === 'Alt';
    if (app17keys && app17keys(e, { mod, typing, inCmd })) return;
    if (app18h && app18h.keys(e, { mod, typing, inCmd })) return;
  }
  if (e.key === 'F1') { e.preventDefault(); toggleHelp(); return; }
  if (onStart) { const k = String(e.key).toLowerCase(); if (mod && (k === 'n' || k === 'o')) { e.preventDefault(); runCommand(k === 'n' ? 'NEW' : 'OPEN'); } return; } // Start page: no drawing to type into
  if (e.key === 'F3') { e.preventDefault(); setToggle('osnap'); return; }
  if (e.key === 'F7') { e.preventDefault(); setToggle('grid'); return; }
  if (e.key === 'F8') { e.preventDefault(); setToggle('ortho'); return; }
  if (e.key === 'F9') { e.preventDefault(); setToggle('snap'); return; }
  if (e.key === 'F10') { e.preventDefault(); setToggle('polar'); return; }
  if (e.key === 'F11') { e.preventDefault(); setToggle('otrack'); return; }
  if (e.key === 'F12') { e.preventDefault(); setToggle('dyn'); return; }
  if (e.key === 'F5' || (mod && !e.shiftKey && e.key.toLowerCase() === 'e')) { e.preventDefault(); setIsoplane(ISO.nextPlane(settings.isoplane), false); return; }
  if (mod && e.shiftKey && e.key.toLowerCase() === 'a') { e.preventDefault(); setToggle('pickstyle'); return; }
  if (mod && e.shiftKey && e.key.toLowerCase() === 'i') { e.preventDefault(); setToggle('infer'); return; }
  if (mod && (e.key === 'Tab' || e.key === 'F4' || e.key === 'PageUp' || e.key === 'PageDown')) { e.preventDefault(); stepTabs(e.key, e.shiftKey); return; }
  if (mod && !e.shiftKey && e.key.toLowerCase() === 'w') { e.preventDefault(); setToggle('selcycle'); return; }
  if (e.key === ' ' && box && box.dragged && box.wPts && box.wPts.length > 2) { e.preventDefault(); const order = ['window', 'crossing', 'fence']; box.lasso = order[(order.indexOf(box.lasso || SL.lassoMode(box.sPts)) + 1) % 3]; echo(`Lasso: ${box.lasso[0].toUpperCase()}${box.lasso.slice(1)}. Press Spacebar to cycle options.`); scheduleDraw(); return; }
  if (e.key === ' ' && e.shiftKey && !(inCmd && cmdIn.value) && cursorIn && (!pending || pending.kind === 'select' || pending.kind === 'entity')) { e.preventDefault(); cycleHover(); return; }
  if (e.key === 'F2') { e.preventDefault(); toggleHistory(); return; }
  if (e.key === 'Shift' && !shiftHeld) { shiftHeld = true; if (pending) { computeEff(); scheduleDraw(); } }
  if (e.key === 'Control' && !ctrlHeld) { ctrlHeld = true; if (pending) scheduleDraw(); } // arcs: hold Ctrl to switch direction
  if (e.key === 'Escape') { if (!$('#help').hidden) { toggleHelp(false); return; } if (!$('#dialog').hidden) { closeDialog(); return; } e.preventDefault(); handleEsc(); return; }
  if (!$('#dialog').hidden) return;
  if (mod) {
    const k = e.key.toLowerCase();
    if (typing && !inCmd && ['z', 'y', 'a', 'c', 'x', 'v'].includes(k)) return; // let fields handle their own editing keys
    if (k === '1') { e.preventDefault(); togglePalette('props'); return; }
    if (!e.shiftKey && !e.altKey && !(typing && !inCmd)) { // the drafting toggles on Ctrl as well as the F-keys
      const tg = { g: 'grid', l: 'ortho', b: 'snap', f: 'osnap', u: 'polar' }[k];
      if (tg) { e.preventDefault(); setToggle(tg); return; }
      if (k === 'd') { e.preventDefault(); echo('<Dynamic UCS: not used in 2D>'); return; }
      if (k === 'h') { e.preventDefault(); setToggle('pickstyle'); return; }
      if (k === 'r') { e.preventDefault(); nextViewport(); return; }
      if (k === '8') { e.preventDefault(); runCommand('QUICKCALC'); return; }
      if (k === '2' || k === '3') { e.preventDefault(); if (!$('#dialog').hidden) { closeDialog(); return; } runCommand(k === '3' ? 'TOOLPALETTES' : 'ADCENTER'); return; } // Ctrl+3 tool palettes, Ctrl+2 content browser
    }
    if (k === '9') { e.preventDefault(); toggleCmdLine(); return; }
    if (k === '0') { e.preventDefault(); cleanScreen(); return; }
    if (k === '4') { e.preventDefault(); if (MG_.isOpen('ssmPal')) MG_.closePalette('ssmPal'); else R10H.sheetSet(); return; }
    if (['c', 'x', 'v'].includes(k) && !(inCmd && cmdIn.value)) {
      e.preventDefault();
      if (k === 'v') { if (run && !(pending && pending.kind === 'select')) cancelCommand(true); runCommand(e.shiftKey ? 'PASTEBLOCK' : 'PASTECLIP'); return; }
      if (k === 'c' && e.shiftKey) { if (run) cancelCommand(true); runCommand('COPYBASE'); return; }
      if (!run && !sel.size) { echo('Select objects first, then press Ctrl+' + k.toUpperCase() + '.'); return; }
      if (!run) runCommand(k === 'c' ? 'COPYCLIP' : 'CUTCLIP');
      return;
    }
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); runCommand('UNDO'); return; }
    if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); runCommand('REDO'); return; }
    if (k === 'n') { e.preventDefault(); runCommand('NEW'); return; }
    if (k === 'o') { e.preventDefault(); runCommand('OPEN'); return; }
    if (k === 's') { e.preventDefault(); runCommand(e.shiftKey ? 'SAVEAS' : 'SAVE'); return; }
    if (k === 'p') { e.preventDefault(); if (e.shiftKey) { setVar('QPMODE', getVar('QPMODE') > 0 ? -1 : 1); echo(getVar('QPMODE') > 0 ? 'Quick Properties on.' : 'Quick Properties off.'); app14.quickProps(); } else runCommand('PLOT'); return; }
    if (k === 'a' && !(inCmd && cmdIn.value)) { e.preventDefault(); if (!pending || pending.kind === 'select') selectAll(); return; }
    return;
  }
  if (typing && !inCmd) return;
  if (e.key === 'Delete' && !(inCmd && cmdIn.value)) {
    e.preventDefault();
    if (!run && selVp && !sel.size && inPaper()) { deleteVp(selVp); return; }
    if (!run && sel.size) { const ids = [...sel]; if (app15h && app15h.noteErased) app15h.noteErased(ids.map((id) => entById.get(id)).filter(Boolean)); pushUndo(); removeIds(ids); sel.clear(); selChanged(); echo(`${ids.length} object(s) erased.`); }
    return;
  }
  const kws = activeKeywords();
  if (dyn.kwOpen && kws.length && (e.key === 'Enter' || e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    e.preventDefault();
    if (e.key === 'Enter') { const kw = kws[dyn.kwIdx]; dyn.kwOpen = false; cmdIn.value = ''; echoInput(kw); resolvePending(kw); return; }
    dyn.kwIdx = (dyn.kwIdx + (e.key === 'ArrowDown' ? 1 : kws.length - 1)) % kws.length; scheduleDraw(); return;
  }
  if (e.key === 'ArrowDown' && dynActive() && kws.length && !cmdIn.value && !ac.items.length) { e.preventDefault(); dyn.kwOpen = true; dyn.kwIdx = 0; scheduleDraw(); return; }
  if (e.shiftKey && !mod && !e.altKey && pending && ['point', 'dist', 'angle'].includes(pending.kind) && !cmdIn.value && HOLD_KEYS[e.code]) { // Shift+key: a snap or toggle only while held
    e.preventDefault();
    if (!e.repeat && (!heldOv || heldOv.code !== e.code)) { heldOv = { ...HOLD_KEYS[e.code](), code: e.code }; computeEff(); scheduleDraw(); }
    return;
  }
  if (e.key === 'Tab' && pending && ['point', 'dist', 'angle'].includes(pending.kind) && !cmdIn.value && snapInfo && snapCands.length > 1) { // Tab steps through the snaps under the cursor
    e.preventDefault();
    snapCycle = snapCycle ? { s: snapCycle.s, idx: snapCycle.idx + 1 } : { s: cursorS.slice(), idx: 1 };
    computeEff(); scheduleDraw(); return;
  }
  if ((e.key === ',' || e.key === '<') && inCmd && pending && pending.kind === 'point' && toggles.dyn && !selSub && dyn.field === 0 && /^\s*[-+]?[\d.]+\s*$/.test(cmdIn.value) && cursorIn) { // , moves to the Y field, < to the angle field
    const b = curBase(), polar = !!b && dynMode(b) === 'polar';
    if ((e.key === ',') !== polar) { e.preventDefault(); const v = P.parseNumber(cmdIn.value); if (isFinite(v)) { dyn.locks[0] = v; cmdIn.value = ''; dyn.field = 1; computeEff(); scheduleDraw(); } return; }
  }
  if (e.key === 'Tab' && pending && pending.kind === 'point' && toggles.dyn && !selSub) {
    e.preventDefault();
    const v = P.parseNumber(cmdIn.value);
    if (isFinite(v)) { dyn.locks[dyn.field] = v; cmdIn.value = ''; }
    dyn.field = 1 - dyn.field; computeEff(); scheduleDraw(); return;
  }
  if (e.key === 'Enter' && ac.items.length && ac.idx >= 0) { e.preventDefault(); pickAC(ac.items[ac.idx]); return; }
  if (e.key === 'Enter') { e.preventDefault(); submitInput(cmdIn.value, dynActive()); return; }
  if (e.key === ' ') {
    if (inCmd && lispH && lispH.wantsSpace(cmdIn.value)) return; // typing a LISP expression: a real space
    if (inCmd && pending && pending.kind === 'string' && pending.opts.spaces) return; // literal space
    e.preventDefault();
    if (cmdIn.value.trim()) { if (ac.items.length && ac.idx >= 0) { const pre = cmdIn.value.trim()[0] === "'" ? "'" : ''; submitInput(pre + ac.items[ac.idx].name); } else submitInput(cmdIn.value, dynActive()); return; }
    if (!e.repeat) { spaceDown = true; spaceUsed = false; }
    return;
  }
  if (inCmd && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && ac.items.length && cmdHistIdx < 0) {
    e.preventDefault();
    const n = ac.items.length; ac.idx = ac.idx < 0 ? (e.key === 'ArrowDown' ? 0 : n - 1) : (ac.idx + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
    renderAC(); return;
  }
  if (inCmd && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && cmdHist.length && (!cmdIn.value || cmdHistIdx >= 0)) {
    e.preventDefault(); hideAC();
    if (cmdHistIdx < 0) cmdHistIdx = cmdHist.length;
    cmdHistIdx = Math.max(0, Math.min(cmdHist.length, cmdHistIdx + (e.key === 'ArrowUp' ? -1 : 1)));
    cmdIn.value = cmdHist[cmdHistIdx] || '';
    return;
  }
  if (!inCmd && e.key.length === 1 && !e.altKey) cmdIn.focus({ preventScroll: true });
});
let altAlone = false, app17keys = null, app18h = null;
document.addEventListener('keyup', (e) => {
  if (e.key === 'Alt' && altAlone && app17keys) { altAlone = false; app17keys({ key: 'AltTips', preventDefault() {} }, {}); }
  if (heldOv && (e.code === heldOv.code || e.key === 'Shift')) { heldOv = null; if (pending) { computeEff(); scheduleDraw(); } }
  if (e.key === 'Shift') { shiftHeld = false; if (pending) { computeEff(); scheduleDraw(); } }
  if (e.key === 'Control') { ctrlHeld = false; if (pending) scheduleDraw(); }
  if (e.key === ' ' && spaceDown) {
    spaceDown = false;
    if (!spaceUsed && (!isTypingTarget(e.target) || e.target === cmdIn)) submitInput(cmdIn.value, dynActive());
    spaceUsed = false;
  }
});
window.addEventListener('blur', () => { spaceDown = false; shiftHeld = false; ctrlHeld = false; heldOv = null; });

// ------------------------------------------------------------------ undo / redo
function undo(quiet = false) {
  if (!undoStack.length) { if (!quiet) echo('Nothing to undo.'); return null; }
  const cur = UD.snapshot(doc), rec = undoStack.pop(); cur.label = rec.label;
  redoStack.push(cur);
  const keep = [...sel];
  replaceDoc(UD.restore(rec), false, UD.geomKey(rec) === UD.geomKey(cur));
  keep.forEach((id) => entById.has(id) && sel.add(id));
  dirty = true; updateTitle(); queueFields(); if (!quiet) echo(undoName(rec, 'Undo')); return undoName(rec, 'Undo');
}
function redo(quiet = false) {
  if (!redoStack.length) { if (!quiet) echo('Nothing to redo.'); return null; }
  const cur = UD.snapshot(doc), rec = redoStack.pop(); cur.label = rec.label;
  undoStack.push(cur);
  replaceDoc(UD.restore(rec), false, UD.geomKey(rec) === UD.geomKey(cur));
  dirty = true; updateTitle(); queueFields(); if (!quiet) echo(undoName(rec, 'Redo')); return undoName(rec, 'Redo');
}
/** What U / REDO print: the command name of the step ("CIRCLE"), or the plain word for unnamed edits. */
function undoName(rec, word) { const n = rec && rec.label; return n && n !== 'Edit' ? String(n).toUpperCase().replace(/ /g, '_') : word; }

// ------------------------------------------------------------------ panels
let panelsQueued = false;
function schedulePanels() { if (!panelsQueued) { panelsQueued = true; requestAnimationFrame(() => { panelsQueued = false; renderLayers(); renderProps(); MG_.refresh(); if (app10) app10.renderSheets(); }); } }
function selChanged() { scheduleDraw(true); schedulePanels(); if (app14) app14.quickProps(); if (app16h) app16h.selChanged(); }

const aciHex = (i) => { try { return G.aciToHex(i); } catch { return '#e8e8e8'; } };

function refreshLayers() { renderLayers(); try { MG_.renderLayerMgr(); } catch { /* */ } schedulePanels(); scheduleDraw(true); }
function renderLayers() {
  const list = $('#layerList'); list.innerHTML = '';
  const used = layerUsage();
  for (const L of doc.layers) {
    const row = h('div', { class: `lrow${L.name === doc.current ? ' current' : ''}` });
    const cur = h('button', { class: 'cur', title: 'Make current' }); cur.onclick = () => setCurrentLayer(L.name);
    const sw = h('button', { class: 'swatch', title: `Color ${L.color}` }); sw.style.background = aciHex(L.color);
    sw.onclick = () => openColorPicker(sw, L.color, false, (c, tc) => editLayer(L.name, { color: c, tc }));
    const nm = h('span', { class: 'lname', title: 'Double-click to rename' }); nm.textContent = L.name;
    nm.ondblclick = () => { if (L.name === '0') { echo('Layer 0 cannot be renamed.', 'err'); return; } startRename(nm, L.name); };
    const vis = h('button', { class: `mini${L.visible === false ? ' off' : ''}`, title: L.visible === false ? 'Show layer' : 'Hide layer' }, L.visible === false ? ICONS.eyeoff : ICONS.eye);
    vis.onclick = () => editLayer(L.name, { visible: L.visible === false });
    const lk = h('button', { class: `mini${L.locked ? '' : ' off'}`, title: L.locked ? 'Unlock layer' : 'Lock layer' }, L.locked ? ICONS.lock : ICONS.unlock);
    lk.onclick = () => editLayer(L.name, { locked: !L.locked });
    const fzb = h('button', { class: `mini${L.frozen ? '' : ' off'}`, title: L.frozen ? 'Thaw layer' : 'Freeze layer' }, L.frozen ? ICONS.LAYFRZ : ICONS.LAYTHW);
    fzb.onclick = () => { if (!L.frozen && L.name === doc.current) { echo(`Cannot freeze layer "${L.name}". It is the current layer.`, 'err'); return; } editLayer(L.name, { frozen: L.frozen ? undefined : true }); };
    const del = h('button', { class: 'mini', title: 'Delete layer' }, ICONS.trash);
    del.onclick = () => deleteLayer(L.name, usedLayers(doc));
    if (L.name === '0' || used.has(L.name)) del.classList.add('off');
    const lt = ltSelect(L.ltype || 'Continuous', false, (v) => editLayer(L.name, { ltype: v === 'Continuous' ? undefined : v }));
    lt.title = 'Linetype';
    const lwv = L.lw != null ? L.lw : L.lineweight != null ? Math.round(L.lineweight * 100) : -3;
    const lw = lwSelect(lwv, false, (v) => editLayer(L.name, v < 0 ? { lw: undefined, lineweight: undefined } : { lw: v, lineweight: v / 100 }));
    lw.title = 'Lineweight';
    const lprops = h('div', { class: 'lprops' }); lprops.append(lt, lw);
    const tvp = curLayout() ? targetVp() : null;
    if (tvp) { // freeze in the current viewport only (VPLAYER)
      const fz = (tvp.frozenLayers || []).includes(L.name);
      const vf = h('button', { class: `mini${fz ? '' : ' off'}`, title: fz ? 'Thaw in this viewport' : 'Freeze in this viewport' }, ICONS.VPLAYER);
      vf.onclick = () => { pushUndo(); tvp.frozenLayers = fz ? tvp.frozenLayers.filter((n) => n !== L.name) : [...(tvp.frozenLayers || []), L.name]; if (mspace) { for (const id of [...sel]) { const e = entById.get(id); if (e && !isSelectable(e)) sel.delete(id); } } dirty = true; updateTitle(); scheduleDraw(true); schedulePanels(); };
      row.append(cur, sw, nm, vis, fzb, lk, vf, del, lprops);
    } else row.append(cur, sw, nm, vis, fzb, lk, del, lprops);
    list.appendChild(row);
  }
  renderRibbonWidgets();
}
let luCache = null; // layers in use, recounted once per edit (the layer panels ask on every refresh)
function layerUsage() {
  const now = performance.now(), fresh = luCache && luCache.doc === doc && (luCache.ver === editVer || (doc.ents.length > 50000 && now - luCache.t < 1500)); // big drawings: the panel's gray icons may lag a moment
  if (!fresh) luCache = { ver: editVer, doc, t: now, used: usedLayers(doc) };
  return luCache.used;
}
function setCurrentLayer(name) { if (doc.current === name) return; pushUndo('CLAYER'); doc.current = name; dirty = true; updateTitle(); schedulePanels(); }
function editLayer(name, patch) {
  pushUndo();
  doc.layers = doc.layers.map((l) => (l.name === name ? dropUndef({ ...l, ...patch }) : l));
  if (patch.visible === false || patch.locked || patch.frozen) for (const e of doc.ents) if (e.layer === name) sel.delete(e.id);
  bbCache = new WeakMap(); changed();
}
function deleteLayer(name, used) {
  if (name === '0') { echo('Layer 0 cannot be deleted.', 'err'); return; }
  if (used.has(name)) { echo(`Layer "${name}" has objects on it and cannot be deleted.`, 'err'); return; }
  pushUndo();
  doc.layers = doc.layers.filter((l) => l.name !== name);
  if (doc.current === name) doc.current = '0';
  changed();
}
function startRename(span, old) {
  const inp = h('input', { class: 'lname', value: old });
  span.replaceWith(inp); inp.focus(); inp.select();
  let done = false;
  const finish = (ok) => {
    if (done) return; done = true;
    const nn = inp.value.trim();
    if (ok && nn && nn !== old) {
      if (doc.layers.some((l) => l.name === nn)) { echo(`Layer "${nn}" already exists.`, 'err'); }
      else {
        pushUndo();
        doc.layers = doc.layers.map((l) => (l.name === old ? { ...l, name: nn } : l));
        doc.ents = doc.ents.map((e) => (e.layer === old ? { ...e, layer: nn } : e));
        for (const b of Object.values(doc.blocks || {})) b.ents = (b.ents || []).map((e) => (e.layer === old ? { ...e, layer: nn } : e));
        if (doc.current === old) doc.current = nn;
        resetGeom(); changed(); return;
      }
    }
    schedulePanels();
  };
  inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); };
  inp.onblur = () => finish(true);
}
function addLayer() {
  let i = 1; while (doc.layers.some((l) => l.name === `Layer${i}`)) i++;
  pushUndo();
  const colors = [1, 2, 3, 4, 5, 6, 8, 30, 140, 210];
  doc.layers = [...doc.layers, { name: `Layer${i}`, color: colors[(i - 1) % colors.length], visible: true, locked: false }];
  changed();
  requestAnimationFrame(() => { const rows = document.querySelectorAll('#layerList .lname'); const last = rows[rows.length - 1]; if (last) startRename(last, `Layer${i}`); });
}

const LOCAL_ICONS = {
  HATCH: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16"/><path d="M4 12l8-8M4 20L20 4M12 20l8-8"/></svg>',
};
// linetype / lineweight dropdowns shared by the properties and layers panels
function ltSelect(cur, withBy, onset) {
  const s = h('select', { class: 'ltsel' });
  const opts = [...(withBy ? ['ByLayer', 'ByBlock'] : []), ...Object.keys(doc.linetypes || {})];
  if (cur === null) s.appendChild(h('option', { value: '' }, '*varies*'));
  for (const n of opts) { const o = h('option', { value: n }); o.textContent = n; if (cur !== null && String(cur).toLowerCase() === n.toLowerCase()) o.selected = true; s.appendChild(o); }
  s.onchange = () => { if (s.value) onset(s.value); };
  s.onkeydown = (ev) => ev.stopPropagation();
  return s;
}
function lwSelect(cur, withBy, onset) {
  const s = h('select', { class: 'lwsel' });
  const opts = [...(withBy ? [-1, -2] : []), -3, ...LINEWEIGHTS];
  if (cur === null) s.appendChild(h('option', { value: '' }, '*varies*'));
  for (const v of opts) { const o = h('option', { value: String(v) }); o.textContent = lwLabel(v); if (cur !== null && v === cur) o.selected = true; s.appendChild(o); }
  s.onchange = () => { if (s.value !== '') onset(+s.value); };
  s.onkeydown = (ev) => ev.stopPropagation();
  return s;
}
const dropUndef = (o) => { for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]; return o; };
const TYPE_NAMES = { point: 'Point', xline: 'Construction Line', ray: 'Ray', table: 'Table', hatch: 'Hatch', mline: 'Multiline', region: 'Region', wipeout: 'Wipeout', image: 'Raster Image', line: 'Line', circle: 'Circle', arc: 'Arc', polyline: 'Polyline', ellipse: 'Ellipse', text: 'Text', mtext: 'MText', mleader: 'Multileader', dim: 'Dimension', insert: 'Block reference' };
function renderProps() {
  const box = $('#props'); box.innerHTML = '';
  const ents = [...sel].map((id) => entById.get(id)).filter(Boolean);
  MG_.renderPropsBar(ents);
  if (ents.length) { clearEl(box); MG_.renderProps(box, ents); return; }
  if (!ents.length && selVp && inPaper()) { const vp = (curLayout().viewports || []).find((v) => v.id === selVp); if (vp) { renderVpProps(box, vp); return; } }
  if (!ents.length) { // nothing selected: the drawing's current properties, as AutoCAD's palette shows them (General, Plot style, View, Misc)
    const setCur = (fn) => { fn(doc); dirty = true; updateTitle(); refreshChips(); schedulePanels(); };
    const sec = (title, rows) => {
      const w = h('div', { class: 'pp-sec' }); const hd = h('div', { class: 'pp-sech' }); hd.textContent = title; w.appendChild(hd);
      const tb = h('table'); for (const [label, el] of rows) { const tr = h('tr'); const a = h('td'); a.textContent = label; const b = h('td'); if (typeof el === 'string') { const sp = h('span', { class: 'pp-ro' }); sp.textContent = el; b.appendChild(sp); } else b.appendChild(el); tr.append(a, b); tb.appendChild(tr); }
      w.appendChild(tb); box.appendChild(w);
    };
    const ccol = doc.cecolor ?? 256, cb = h('button', { class: 'colbtn' }), sw = h('span', { class: 'swatch' }), lab = h('span');
    if (ccol === 256) { const L = layerOf(doc, doc.current); sw.style.background = aciHex(L ? L.color : 7); lab.textContent = 'ByLayer'; } else if (ccol === 0) { sw.style.background = 'transparent'; lab.textContent = 'ByBlock'; } else { sw.style.background = aciHex(ccol); lab.textContent = `Color ${ccol}`; }
    cb.append(sw, lab); cb.onclick = () => openColorPicker(cb, ccol, true, (c, tc) => setCur((d) => { if (c === 256 || c == null) delete d.cecolor; else d.cecolor = c; if (tc != null) d.cetc = tc; else delete d.cetc; }));
    const ls = h('select'); for (const L of doc.layers) { const o = h('option', { value: L.name }); o.textContent = L.name; if (L.name === doc.current) o.selected = true; ls.appendChild(o); }
    ls.onchange = () => { setVar('CLAYER', ls.value); schedulePanels(); }; ls.onkeydown = (ev) => ev.stopPropagation();
    const cs = h('input', { type: 'number', step: 'any', min: '0', value: P.fmt(doc.celtscale ?? 1, 6) }); cs.onkeydown = (ev) => ev.stopPropagation();
    cs.onchange = () => { const v = parseFloat(cs.value); if (v > 0) setCur((d) => { if (v === 1) delete d.celtscale; else d.celtscale = v; }); };
    const tr = h('input', { value: String(getVar('CETRANSPARENCY') ?? 'ByLayer') }); tr.onkeydown = (ev) => ev.stopPropagation();
    tr.onchange = () => { try { setVar('CETRANSPARENCY', tr.value); } catch (er) { echo(er.message, 'err'); } schedulePanels(); };
    sec('General', [['Color', cb], ['Layer', ls], ['Linetype', ltSelect(doc.celtype || 'ByLayer', true, (v) => setCur((d) => { if (v === 'ByLayer') delete d.celtype; else d.celtype = v; }))], ['Linetype scale', cs], ['Plot style', 'ByColor'],
      ['Lineweight', lwSelect(doc.celweight ?? -1, true, (v) => setCur((d) => { if (v === -1) delete d.celweight; else d.celweight = v; }))], ['Transparency', tr], ['Thickness', P.fmt(0, 4)]]);
    sec('Plot style', [['Plot style', 'ByColor'], ['Plot style table', String((curLayout() && curLayout().plot && curLayout().plot.ctb) || 'None')], ['Plot table attached to', inPaper() ? (curLayout() || {}).name || 'Layout' : 'Model'], ['Plot table type', 'Color dependent']]);
    const vr = view.worldRect(), f4 = (n) => P.fmt(n, 4);
    sec('View', [['Center X', f4((vr[0] + vr[2]) / 2)], ['Center Y', f4((vr[1] + vr[3]) / 2)], ['Center Z', f4(0)], ['Height', f4(vr[3] - vr[1])], ['Width', f4(vr[2] - vr[0])]]);
    const yn = (key, inv) => { const sl = h('select'); const on = !!(doc.ucsicon && doc.ucsicon[key]) !== !!inv; for (const [v, t] of [[1, 'Yes'], [0, 'No']]) { const o = h('option', { value: String(v) }); o.textContent = t; if ((v === 1) === on) o.selected = true; sl.appendChild(o); } sl.onkeydown = (ev) => ev.stopPropagation(); sl.onchange = () => { setCur((d) => { const u = { ...(d.ucsicon || {}) }; u[key] = (sl.value === '1') !== !!inv; d.ucsicon = u; }); scheduleDraw(); }; return sl; };
    sec('Misc', [['Annotation scale', String(getVar('CANNOSCALE') ?? '1:1')], ['UCS icon On', yn('off', true)], ['UCS icon at origin', yn('origin')], ['UCS per viewport', 'Yes'], ['UCS Name', ''], ['Visual Style', '2D Wireframe']]);
    return;
  }
  const head = h('div', { class: 'ptype' });
  if (ents.length === 1) head.textContent = TYPE_NAMES[ents[0].type] || ents[0].type;
  else { const cnt = {}; ents.forEach((e) => (cnt[e.type] = (cnt[e.type] || 0) + 1)); head.textContent = `${ents.length} objects (${Object.entries(cnt).map(([k, v]) => `${v} ${TYPE_NAMES[k] || k}`).join(', ')})`; }
  box.appendChild(head);
  const tbl = h('table'); box.appendChild(tbl);
  const row = (label, el) => { const tr = h('tr'); const a = h('td'); a.textContent = label; const b = h('td'); if (typeof el === 'string') b.textContent = el; else b.appendChild(el); tr.append(a, b); tbl.appendChild(tr); };
  const applyAll = (fn) => { pushUndo(); for (const e of ents) { const cur = entById.get(e.id); if (cur) { const i = doc.ents.indexOf(cur); doc.ents[i] = fn(cur); } } changed(); };
  // layer
  const ls = h('select');
  const layersSame = ents.every((e) => e.layer === ents[0].layer);
  if (!layersSame) ls.appendChild(h('option', { value: '' }, '*varies*'));
  for (const L of doc.layers) { const o = h('option', { value: L.name }); o.textContent = L.name; if (layersSame && L.name === ents[0].layer) o.selected = true; ls.appendChild(o); }
  ls.onchange = () => { if (ls.value) applyAll((e) => ({ ...e, layer: ls.value })); };
  row('Layer', ls);
  // color
  const colSame = ents.every((e) => (e.color ?? 256) === (ents[0].color ?? 256));
  const cval = colSame ? ents[0].color ?? 256 : null;
  const cb = h('button', { class: 'colbtn' });
  const sw = h('span', { class: 'swatch' }); const lab = h('span');
  if (cval === 256) { const L = layerOf(doc, ents[0].layer); sw.style.background = aciHex(L ? L.color : 7); lab.textContent = 'ByLayer'; }
  else if (cval == null) { sw.style.background = 'transparent'; lab.textContent = '*varies*'; }
  else { sw.style.background = aciHex(cval); lab.textContent = `Color ${cval}`; }
  cb.append(sw, lab);
  cb.onclick = () => openColorPicker(cb, cval ?? 256, true, (c, tc) => applyAll((e) => dropUndef({ ...e, color: c, tc })), ents[0] && ents[0].tc);
  row('Color', cb);
  // linetype, linetype scale, lineweight (entities replaced, never mutated: render caches per object)
  const ltSame = ents.every((x) => (x.ltype || 'ByLayer') === (ents[0].ltype || 'ByLayer'));
  row('Linetype', ltSelect(ltSame ? ents[0].ltype || 'ByLayer' : null, true, (v) => applyAll((x) => dropUndef({ ...x, ltype: v === 'ByLayer' ? undefined : v }))));
  const lsSame = ents.every((x) => (x.ltscale ?? 1) === (ents[0].ltscale ?? 1));
  const lsi = h('input', { type: 'number', step: 'any', min: '0', value: lsSame ? P.fmt(ents[0].ltscale ?? 1, 6) : '', placeholder: '*varies*' }); lsi.onkeydown = (ev) => ev.stopPropagation();
  lsi.onchange = () => { const v = parseFloat(lsi.value); if (v > 0) applyAll((x) => dropUndef({ ...x, ltscale: v === 1 ? undefined : v })); };
  row('Linetype scale', lsi);
  const lwSame = ents.every((x) => (x.lw ?? -1) === (ents[0].lw ?? -1));
  row('Lineweight', lwSelect(lwSame ? ents[0].lw ?? -1 : null, true, (v) => applyAll((x) => dropUndef({ ...x, lw: v === -1 ? undefined : v }))));
  if (ents.length !== 1) return;
  const e = ents[0], f = (n) => P.fmt(n, 4), fd = (a) => `${P.fmt(P.deg(P.normAng(a)), 3)}°`;
  const numEdit = (val, onset) => { const i = h('input', { type: 'number', step: 'any', value: P.fmt(val, 6) }); i.onchange = () => { const v = parseFloat(i.value); if (isFinite(v)) onset(v); }; i.onkeydown = (ev) => ev.stopPropagation(); return i; };
  const set = (patch) => { pushUndo(); updateEnt({ ...entById.get(e.id), ...patch }); };
  const rep = (fn) => { pushUndo(); updateEnt(fn({ ...entById.get(e.id) })); };
  const styleSel = (names, cur, onset) => {
    const sl = h('select'); sl.onkeydown = (ev) => ev.stopPropagation();
    for (const n of names.includes(cur) ? names : [cur, ...names]) { const o = h('option', { value: n }); o.textContent = n; if (n === cur) o.selected = true; sl.appendChild(o); }
    sl.value = cur; sl.onchange = () => onset(sl.value); return sl;
  };
  switch (e.type) {
    case 'line': {
      row('Start', `${f(e.x1)}, ${f(e.y1)}`); row('End', `${f(e.x2)}, ${f(e.y2)}`);
      row('Length', f(Math.hypot(e.x2 - e.x1, e.y2 - e.y1))); row('Angle', fd(Math.atan2(e.y2 - e.y1, e.x2 - e.x1)));
      row('Delta X / Y', `${f(e.x2 - e.x1)} / ${f(e.y2 - e.y1)}`); break;
    }
    case 'circle':
      row('Center', `${f(e.cx)}, ${f(e.cy)}`); row('Radius', numEdit(e.r, (v) => v > 0 && set({ r: v })));
      row('Diameter', f(2 * e.r)); row('Circumference', f(2 * Math.PI * e.r)); row('Area', f(Math.PI * e.r * e.r)); break;
    case 'arc': {
      const sweep = P.normAng(e.a2 - e.a1) || 2 * Math.PI;
      row('Center', `${f(e.cx)}, ${f(e.cy)}`); row('Radius', numEdit(e.r, (v) => v > 0 && set({ r: v })));
      row('Start angle', fd(e.a1)); row('End angle', fd(e.a2)); row('Included', fd(sweep)); row('Arc length', f(e.r * sweep)); break;
    }
    case 'polyline': {
      const pts = e.pts || []; let Lsum = 0, area = 0;
      for (let i = 0; i < pts.length - (e.closed ? 0 : 1); i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; Lsum += Math.hypot(b[0] - a[0], b[1] - a[1]); area += a[0] * b[1] - b[0] * a[1]; }
      row('Vertices', String(pts.length));
      const cl = h('select'); cl.innerHTML = '<option value="0">No</option><option value="1">Yes</option>'; cl.value = e.closed ? '1' : '0';
      cl.onchange = () => set({ closed: cl.value === '1' }); row('Closed', cl);
      row('Length', f(Lsum)); if (e.closed) row('Area', f(Math.abs(area) / 2)); break;
    }
    case 'text': {
      const ti = h('input', { value: e.text ?? '' }); ti.onchange = () => set({ text: ti.value }); ti.onkeydown = (ev) => ev.stopPropagation();
      row('Contents', ti); row('Style', styleSel(AN.textStyleNames(doc), e.style || 'Standard', (v) => rep((x) => dropUndef({ ...x, style: v === 'Standard' ? undefined : v }))));
      row('Height', numEdit(e.h, (v) => v > 0 && set({ h: v })));
      row('Rotation', numEdit(P.deg(e.rot || 0), (v) => set({ rot: P.rad(v) })));
      const al = h('select'); al.onkeydown = (ev) => ev.stopPropagation();
      const curJ = AN.textJust(e);
      for (const j of AN.JUSTS) { const o = h('option', { value: j }); o.textContent = AN.JUST_NAMES[j] || j; if (j === curJ) o.selected = true; al.appendChild(o); }
      al.value = curJ;
      al.onchange = () => rep((x) => {
        const n = { ...x, just: al.value, align: AN.justAlign(al.value) };
        if ((al.value === 'A' || al.value === 'F') && n.ax == null) {
          let w = 0; try { const r = AN.textRuns(x, doc)[0]; w = r ? AN.runWidth(r) : 0; } catch { /* */ }
          n.ax = x.x + (w || x.h || 1); n.ay = x.y;
        }
        return n;
      });
      row('Justify', al);
      const tst = AN.textStyleOf(doc, e.style);
      row('Width factor', numEdit(e.width ?? tst.width ?? 1, (v) => v > 0 && rep((x) => dropUndef({ ...x, width: v === (tst.width ?? 1) ? undefined : v }))));
      row('Oblique', numEdit(P.deg(e.oblique ?? tst.oblique ?? 0), (v) => rep((x) => ({ ...x, oblique: P.rad(v) }))));
      row('Position', `${f(e.x)}, ${f(e.y)}`); break;
    }
    case 'mtext': {
      const ti = h('textarea', { rows: '3' }); ti.value = e.text ?? ''; ti.onkeydown = (ev) => ev.stopPropagation();
      ti.onchange = () => { if (ti.value !== '') set({ text: ti.value }); };
      row('Contents', ti);
      row('Style', styleSel(AN.textStyleNames(doc), e.style || 'Standard', (v) => rep((x) => dropUndef({ ...x, style: v === 'Standard' ? undefined : v }))));
      row('Height', numEdit(e.h, (v) => v > 0 && set({ h: v })));
      row('Width', numEdit(e.w || 0, (v) => v >= 0 && set({ w: v })));
      const at = h('select'); at.onkeydown = (ev) => ev.stopPropagation();
      ['Top Left', 'Top Center', 'Top Right', 'Middle Left', 'Middle Center', 'Middle Right', 'Bottom Left', 'Bottom Center', 'Bottom Right'].forEach((nm, i) => { const o = h('option', { value: String(i + 1) }); o.textContent = nm; at.appendChild(o); });
      at.value = String(e.attach || 1); at.onchange = () => set({ attach: +at.value });
      row('Attachment', at);
      row('Line spacing', numEdit(e.lineSpacing ?? 1, (v) => v > 0 && rep((x) => dropUndef({ ...x, lineSpacing: v === 1 ? undefined : v }))));
      row('Rotation', numEdit(P.deg(e.rot || 0), (v) => set({ rot: P.rad(v) })));
      row('Position', `${f(e.x)}, ${f(e.y)}`); break;
    }
    case 'mleader': {
      const ti = h('input', { value: e.text ?? '' }); ti.onchange = () => set({ text: ti.value }); ti.onkeydown = (ev) => ev.stopPropagation();
      row('Contents', ti);
      row('Height', numEdit(e.h || 2.5, (v) => v > 0 && set({ h: v })));
      row('Arrowhead', styleSel(AN.ARROWS, e.arrowType || 'closed', (v) => set({ arrowType: v })));
      row('Arrow size', numEdit(e.arrow ?? 2.5, (v) => v >= 0 && set({ arrow: v })));
      row('Landing length', numEdit(e.landing ?? 2.5, (v) => v >= 0 && set({ landing: v })));
      break;
    }
    case 'dim': {
      let m = NaN; try { m = G.measure(e); } catch { /* */ }
      row('Kind', e.kind); row('Measurement', e.kind === 'angular' ? fd(m) : f(m));
      row('Dimension style', styleSel(AN.dimStyleNames(doc), e.style || 'Standard', (v) => rep((x) => dropUndef({ ...x, style: v === 'Standard' ? undefined : v }))));
      const ti = h('input', { value: e.text ?? '', placeholder: '<> = measured' }); ti.onkeydown = (ev) => ev.stopPropagation();
      ti.onchange = () => { const cur = { ...entById.get(e.id) }; if (ti.value === '' || ti.value === '<>') delete cur.text; else cur.text = ti.value; pushUndo(); updateEnt(cur); };
      row('Text override', ti);
      row('Text rotation', numEdit(P.deg(e.trot || 0), (v) => rep((x) => dropUndef({ ...x, trot: v ? P.rad(v) : undefined }))));
      break;
    }
    case 'hatch': {
      const ps = h('select'); const names = patternNames(doc); const curP = String(e.pattern || 'SOLID').toUpperCase();
      for (const n of names.includes(curP) ? names : [curP, ...names]) { const o = h('option', { value: n }); o.textContent = n; if (n === curP) o.selected = true; ps.appendChild(o); }
      ps.onchange = () => set({ pattern: ps.value }); ps.onkeydown = (ev) => ev.stopPropagation();
      row('Pattern', ps);
      row('Scale', numEdit(e.scale ?? 1, (v) => v > 0 && set({ scale: v })));
      row('Angle', numEdit(P.deg(e.angle || 0), (v) => set({ angle: P.rad(v) })));
      let a = NaN; try { a = hatchArea(e.loops); } catch { /* */ }
      row('Area', f(a)); break;
    }
    case 'insert':
      row('Block', e.block); row('Insertion', `${f(e.x)}, ${f(e.y)}`);
      row('Scale', numEdit(e.sx ?? 1, (v) => v !== 0 && set({ sx: v, sy: v }))); row('Rotation', numEdit(P.deg(e.rot || 0), (v) => set({ rot: P.rad(v) })));
      break;
  }
}

// color picker
function openColorPicker(anchor, current, allowByLayer, onPick, curTc) {
  const pop = $('#colorPop'); pop.innerHTML = '';
  const pick = (c, tc) => { closePopups(); onPick(c, tc); };
  // Index Color | True Color tabs (true color: RGB / HSL; the object keeps the nearest index color as well)
  const tabs = h('div', { class: 'cp-tabs' }); const tI = h('button', { class: 'btn on' }, 'Index Color'), tT = h('button', { class: 'btn' }, 'True Color');
  tabs.append(tI, tT); pop.appendChild(tabs);
  const idx = h('div', { class: 'cp-index' }), tru = h('div', { class: 'cp-true' }); tru.hidden = true;
  tI.onclick = () => { idx.hidden = false; tru.hidden = true; tI.classList.add('on'); tT.classList.remove('on'); };
  tT.onclick = () => { idx.hidden = true; tru.hidden = false; tT.classList.add('on'); tI.classList.remove('on'); };
  { const start = curTc != null ? curTc : X14.tcOfHex(aciHex(current >= 1 && current <= 255 ? current : 7));
    const v = [(start >> 16) & 255, (start >> 8) & 255, start & 255];
    const prev = h('div', { class: 'cp-prev' }); prev.style.cssText = 'width:100%;height:28px;border:1px solid #555;margin:4px 0';
    const inp = ['R', 'G', 'B'].map((n, i) => { const x = h('input', { type: 'number', min: 0, max: 255, value: v[i], style: 'width:54px' }); x.onkeydown = (e) => e.stopPropagation(); x.oninput = () => upd(); return x; });
    const hue = h('input', { type: 'range', min: 0, max: 360, value: 0 }), satv = h('input', { type: 'range', min: 0, max: 100, value: 100 }), lum = h('input', { type: 'range', min: 0, max: 100, value: 50 });
    const hex = h('input', { value: X14.hexOfTc(start), style: 'width:80px' }); hex.onkeydown = (e) => e.stopPropagation();
    const cur = () => (Math.max(0, Math.min(255, +inp[0].value | 0)) << 16) | (Math.max(0, Math.min(255, +inp[1].value | 0)) << 8) | Math.max(0, Math.min(255, +inp[2].value | 0));
    const upd = () => { const t = cur(); prev.style.background = X14.hexOfTc(t); hex.value = X14.hexOfTc(t); idxNote.textContent = `nearest index color ${X14.nearestAci(t)}`; };
    const fromHsl = () => { const rgb = X14.hslToRgb(+hue.value, +satv.value, +lum.value); rgb.forEach((c, i) => { inp[i].value = c; }); upd(); };
    hue.oninput = fromHsl; satv.oninput = fromHsl; lum.oninput = fromHsl;
    hex.onchange = () => { const t = X14.tcOfHex(hex.value); if (isFinite(t)) { inp[0].value = (t >> 16) & 255; inp[1].value = (t >> 8) & 255; inp[2].value = t & 255; upd(); } };
    const idxNote = h('div', { class: 'opt-note' });
    const okT = h('button', { class: 'btn primary' }, 'OK'); okT.onclick = () => { const t = cur(); pick(X14.nearestAci(t), t); };
    const rowR = h('div', { class: 'row' }); rowR.append(h('span', {}, 'RGB'), ...inp, hex);
    const rowH = h('div', { class: 'cp-hsl' }); rowH.style.cssText = 'display:grid;grid-template-columns:auto 1fr;gap:4px 8px;align-items:center;margin-top:6px'; rowH.append(h('label', {}, 'Hue'), hue, h('label', {}, 'Saturation'), satv, h('label', {}, 'Luminance'), lum);
    tru.append(rowR, rowH, prev, idxNote, okT); upd(); }
  const pop0 = pop; { const pop = idx; pop0.append(idx, tru);
  const basic = h('div', { class: 'basic' });
  for (let i = 1; i <= 9; i++) { const s = h('button', { class: 'swatch', title: `ACI ${i}` }); s.style.background = aciHex(i); if (i === current) s.style.outline = '2px solid #fff'; s.onclick = () => pick(i); basic.appendChild(s); }
  pop.appendChild(basic);
  const grid = h('div', { class: 'grid' });
  for (let i = 10; i <= 255; i++) { const d = h('div', { title: `ACI ${i}` }); d.style.background = aciHex(i); d.onclick = () => pick(i); grid.appendChild(d); }
  pop.appendChild(grid);
  const foot = h('div', { class: 'foot' });
  const num = h('input', { type: 'number', min: 1, max: 255, value: current >= 1 && current <= 255 ? current : 7 });
  num.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') ok.click(); if (e.key === 'Escape') closePopups(); };
  const ok = h('button', { class: 'btn' }, 'OK'); ok.onclick = () => { const v = Math.round(+num.value); if (v >= 1 && v <= 255) pick(v); };
  foot.append(h('span', {}, 'ACI'), num, ok);
  if (allowByLayer) { const bl = h('button', { class: 'btn' }, 'ByLayer'); bl.onclick = () => pick(256); foot.appendChild(bl); }
  pop.appendChild(foot); }
  pop.hidden = false;
  const r = anchor.getBoundingClientRect();
  pop.style.left = `${Math.max(4, Math.min(window.innerWidth - 280, r.left - 200))}px`;
  pop.style.top = `${Math.min(window.innerHeight - pop.offsetHeight - 4, r.bottom + 4)}px`;
}
function closePopups() { $('#colorPop').hidden = true; $('#appBtn').classList.remove('open'); document.querySelectorAll('.menu').forEach((m) => m.remove()); document.querySelectorAll('.popwrap').forEach((m) => m.remove()); }
document.addEventListener('pointerdown', (e) => {
  if (!$('#colorPop').hidden && !e.target.closest('#colorPop') && !e.target.closest('.swatch, .colbtn')) $('#colorPop').hidden = true;
  if (!e.target.closest('.dropdown')) { document.querySelectorAll('.menu').forEach((m) => m.remove()); document.querySelectorAll('.popwrap').forEach((m) => m.remove()); }
}, true);

// ------------------------------------------------------------------ files
const baseName = (n) => n.replace(/\.[^.]+$/, '');
function updateTitle() {
  document.title = `${fileName}${dirty ? ' *' : ''} — 2DCAD`;
  const t = docTabs[curTab]; if (t) { t.name = fileName; t.dirty = dirty; }
  if (onStart) $('#docName').innerHTML = '2DCAD &nbsp;&nbsp;<b>Start</b>';
  else $('#docName').innerHTML = `2DCAD &nbsp;&nbsp;<b>${esc(fileName)}</b>${dirty ? '*' : ''}${readOnly ? ' [Read Only]' : ''}`;
  if (shell && (tabSig !== tabSignature())) { tabSig = tabSignature(); shell.renderTabs(); }
}
function confirmDiscard() { return !dirty || confirm('The drawing has unsaved changes. Discard them?'); }
function resetHistory() { undoStack = []; redoStack = []; }

// ------------------------------------------------------------------ open drawings: one file tab each, with its own
// document, view, undo stack and file handle; switching tabs swaps them in
const docTabs = [{ name: 'Drawing1.dwg', dirty: false }];
let curTab = 0, lastTab = 0, onStart = false, drawSeq = 1, tabSig = '';
const tabSignature = () => `${onStart ? 's' : curTab}|${docTabs.map((t) => `${t.name}${t.dirty ? '*' : ''}`).join('|')}`;
function stashTab() {
  const t = docTabs[curTab]; if (!t) return;
  syncVpFromView(); captureView();
  Object.assign(t, { doc, name: fileName, fileHandle, dirty, untitled, dwgVersion, undo: undoStack, redo: redoStack, viewStore: { ...viewStore }, view: { cx: view.cx, cy: view.cy, scale: view.scale }, viewHist: viewHist.splice(0), sel: [...sel] });
}
function restoreTab(i) {
  const t = docTabs[i]; curTab = i; lastTab = i;
  fileName = t.name; fileHandle = t.fileHandle || null; dirty = !!t.dirty; untitled = !!t.untitled; dwgVersion = t.dwgVersion || 'R2018';
  undoStack = t.undo || []; redoStack = t.redo || [];
  replaceDoc(t.doc, true, false, t.viewStore);
  viewHist.splice(0, viewHist.length, ...(t.viewHist || []));
  if (!curLayout() && t.view) { view.cx = t.view.cx; view.cy = t.view.cy; view.scale = t.view.scale; }
  for (const id of t.sel || []) if (entById.has(id)) sel.add(id);
  scheduleDraw(true); schedulePanels(); updateTitle(); showPrompt();
}
/** Switch to drawing tab i, or to the Start tab (i < 0). */
function activateTab(i) {
  if (i >= docTabs.length) return;
  if (i < 0) { if (!onStart) { if (run) cancelCommand(true); stashTab(); } onStart = true; shell.showStart(true); updateTitle(); return; }
  if (!onStart && i === curTab) return;
  if (run) cancelCommand(true);
  if (!onStart) stashTab();
  if (docTabs[i].phantom) { delete docTabs[i].phantom; shell.renderTabs(); } // the first drawing action opens the drawing kept behind the Start tab
  onStart = false; shell.showStart(false);
  restoreTab(i); resize(); cmdIn.focus();
}
function newTab(name) {
  if (run) cancelCommand(true);
  if (docTabs.length === 1 && docTabs[0].phantom) { docTabs.splice(0, 1); onStart = true; if (/^Drawing\d+\.dwg$/.test(name)) { drawSeq = 1; name = 'Drawing1.dwg'; } } // STARTMODE 1: no drawing was open yet
  if (!onStart) stashTab();
  onStart = false; if (shell) shell.showStart(false);
  docTabs.push({ name, dirty: false }); readOnly = false;
  curTab = docTabs.length - 1; lastTab = curTab;
  fileName = name; fileHandle = null; dirty = false; untitled = true; dwgVersion = 'R2018'; viewHist.splice(0);
  resetHistory(); replaceDoc(newDoc(), true);
  resize(); view.fit([0, 0, 297, 210]); scheduleDraw(true); updateTitle();
}
async function closeTab(i) {
  if (i < 0 || i >= docTabs.length) return;
  if ((i !== curTab || onStart) && docTabs[i].dirty && app16h) { activateTab(i); await Promise.resolve(); i = curTab; }
  if (i === curTab && !onStart && dirty && app16h) { // "Save changes to …?" Yes / No / Cancel
    const a = await app16h.closeChoice(fileName); if (a === 'Cancel') return;
    if (a === 'Yes') { await fileSave(false); if (dirty) return; }
    dirty = false;
  }
  if (i !== curTab || onStart) { const t = docTabs[i]; if (t.dirty && !confirm(`${t.name} has unsaved changes. Close it anyway?`)) return; clearTabAutosave(t); docTabs.splice(i, 1); if (curTab > i) curTab--; lastTab = Math.min(lastTab, docTabs.length - 1); if (!docTabs.length) { newTab(`Drawing${++drawSeq}.dwg`); } updateTitle(); if (onStart) shell.renderStart(); return; }
  if (!confirmDiscard()) return;
  if (run) cancelCommand(true);
  clearTabAutosave(docTabs[i]);
  docTabs.splice(i, 1);
  if (!docTabs.length) { curTab = -1; newTab(`Drawing${++drawSeq}.dwg`); echo('New drawing.', 'ok'); return; }
  restoreTab(Math.min(i, docTabs.length - 1)); resize();
}
/** A tab nobody has touched yet: an opened file goes there instead of a new tab. */
const pristine = () => !onStart && untitled && !dirty && !doc.ents.length && !undoStack.length && !fileHandle;

// ------------------------------------------------------------------ automatic save of every open drawing with changes
// (recovery.js keeps them in the app's data folder, or in the browser's IndexedDB): one entry per tab
const tabKey = (t) => (t.rkey = t.rkey || RC.newKey());
function clearTabAutosave(t) { if (!t || !t.rkey) return; const k = t.rkey; t.autoFp = null; RC.remove(k).catch(() => {}); }
let autoBusy = false, autoErr = '';
/** Writes each open drawing that has changes and has changed since its last automatic save. Returns how many were written. */
async function autosaveAll(force) {
  if (autoBusy) return 0;
  autoBusy = true; let n = 0;
  try {
    for (let i = 0; i < docTabs.length; i++) {
      const t = docTabs[i]; if (!t || t.phantom) continue;
      const cur = i === curTab && !onStart;
      const d = cur ? doc : t.doc, name = cur ? fileName : t.name;
      if (!(cur ? dirty : t.dirty) || !d) continue;
      let text;
      try { text = JSON.stringify(canon(d), (k, v) => (k === 'activeVp' ? undefined : v)); } catch (e) { echo(`Automatic save of ${name} failed: ${e.message}`, 'err'); continue; }
      const fp = RC.fingerprint(text);
      if (!force && t.autoFp === fp) continue;
      try {
        await RC.write(tabKey(t), { name, count: (d.ents || []).length + ((LY.isSwapped(d) && d._model) ? d._model.length : 0) }, text);
        t.autoFp = fp; n++; autoErr = '';
      } catch (e) { const m = `Automatic save of ${name} failed: ${e.message}`; if (m !== autoErr) { autoErr = m; echo(m, 'err'); } }
    }
  } finally { autoBusy = false; }
  if (n) echo(`Automatic save: ${n === 1 ? '1 drawing' : `${n} drawings`} kept for recovery.`);
  return n;
}
/** A drawing from an automatic save, in a tab of its own (it keeps its recovery entry until saved or closed). */
function recoverDoc(d, name, key) {
  try {
    if (run) cancelCommand(true);
    const nm = String(name || 'Drawing1.dwg');
    if (!pristine()) newTab(nm);
    replaceDoc(normalizeDoc(d), true); resetHistory();
    fileName = nm; fileHandle = null; untitled = true; dirty = true;
    const t = docTabs[curTab]; if (t) { t.rkey = key || RC.newKey(); t.autoFp = null; }
    updateTitle(); if (!curLayout()) zoomExtents();
    return true;
  } catch (e) { console.error(e); echo(`Could not recover ${name}: ${e.message}`, 'err'); return false; }
}

function fileNew() {
  newTab(`Drawing${++drawSeq}.dwg`);
  echo('New drawing.', 'ok');
}

async function fileOpen() {
  if (window.showOpenFilePicker) {
    try {
      const [hd] = await window.showOpenFilePicker({ types: [{ description: 'Drawings (.2dcad, .dwg, .dxf)', accept: { 'application/octet-stream': ['.2dcad', '.lwd', '.dwg', '.dxf'] } }], excludeAcceptAllOption: false });
      await loadFile(await hd.getFile(), hd);
    } catch (e) { if (e.name !== 'AbortError') { console.error(e); echo(`Could not open: ${e.message}`, 'err'); } }
  } else $('#fileInput').click();
}
$('#fileInput').addEventListener('change', async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) await loadFile(f, null); });

// ---- DWG through the server's GNU LibreDWG converter
const DWG_NAMES = { AC1014: 'R14', AC1015: 'R2000', AC1018: 'R2004', AC1021: 'R2007', AC1024: 'R2010', AC1027: 'R2013', AC1032: 'R2018' };
const dwgNameOf = (ac) => DWG_NAMES[String(ac || '').trim().toUpperCase()] || 'R2018';
const DWG_FALLBACK_VERSIONS = [
  ['R2018', 'DWG drawing (*.dwg)'], ['R2013', 'DWG 2013 format (*.dwg)'], ['R2010', 'DWG 2010 format (*.dwg)'],
  ['R2007', 'DWG 2007 format (*.dwg)'], ['R2004', 'DWG 2004 format (*.dwg)'], ['R2000', 'DWG 2000 format (*.dwg)'],
  ['R14', 'DWG R14 format (*.dwg)'],
].map(([name, label]) => ({ name, label }));
let dwgStatusP = null;
function dwgStatus() {
  if (!dwgStatusP) {
    dwgStatusP = (async () => {
      try { const r = await fetch('/api/dwg/status'); return r.ok ? await r.json() : null; } catch { return null; }
    })();
  }
  return dwgStatusP;
}
const dwgVersions = (st) => (st && Array.isArray(st.saveVersions) && st.saveVersions.length ? st.saveVersions : DWG_FALLBACK_VERSIONS);
const dwgLabel = (ver, st) => { const v = dwgVersions(st).find((x) => x.name === ver); return v ? v.label.replace(/\s*Drawing\s*\(\*\.dwg\)\s*$/i, '').replace(/\/.*$/, '') : ver; };
function lastDwgVersion(st) {
  let v = ''; try { v = window.localStorage.getItem('2dcad.dwgVersion') || ''; } catch { /* no storage */ }
  const list = dwgVersions(st);
  return list.some((x) => x.name === v) ? v : (st && st.defaultVersion) || 'R2018';
}
function rememberDwgVersion(v) { try { window.localStorage.setItem('2dcad.dwgVersion', v); } catch { /* no storage */ } }
const DWG_MSG = { not_dwg: 'This is not a DWG file.', too_large: 'The file is larger than 200 MB.', empty: 'The file is empty.' };
async function dwgError(r, what) {
  const j = await r.json().catch(() => ({}));
  if (j.detail) console.warn(`DWG ${what}: ${j.detail}`);
  return new Error(DWG_MSG[j.code] || j.error || `DWG ${what} failed (${r.status})`);
}
function busy(text) { const el = $('#busyInfo'); if (el) { el.textContent = text || ''; el.hidden = !text; } }
async function dwgFetch(url, body, what) {
  busy('Converting DWG…');
  try {
    const r = await fetch(url, { method: 'POST', body });
    if (!r.ok) throw await dwgError(r, what);
    return r;
  } finally { busy(''); }
}
// DWG: written through DXF 2000 text (the converter takes the newer dimensions in it too)
async function dwgBytes(version, imageFile) {
  const D = await loadDXF();
  const r = await dwgFetch('/api/dwg/save?version=' + encodeURIComponent(version), D.writeDXF(canon(doc), { version: 'R2000', dwg: true, imageFile }), 'save');
  return new Uint8Array(await r.arrayBuffer());
}
/** Pictures go next to the drawing before it is written; returns the names the file should use for them. */
async function picturesFor(handle, name) {
  if (!PIC.imageEnts(doc).length) return undefined;
  const t = docTabs[curTab];
  const res = await PIC.placePictures(doc, handle && handle.nativeId != null ? handle.nativeId : null, t && t.srcId != null ? t.srcId : null);
  if (res.unsaved) echo(`${res.unsaved} picture${res.unsaved === 1 ? ' was' : 's were'} not written next to ${name}${handle && handle.nativeId != null ? '' : ' (a web page has no folder to write to: use the desktop app, or keep the picture files with the drawing yourself)'}. The drawing still refers to ${res.unsaved === 1 ? 'it' : 'them'} by file name.`, 'err');
  return (e) => res.files.get(e.id);
}
// tells the user up front when the server has no converter (the request would answer 503 anyway)
async function dwgCheck() {
  const st = await dwgStatus();
  if (st && st.available === false) { echo(st.message || 'DWG support is not installed.', 'err'); return false; }
  return true;
}

async function loadFile(file, handle) {
  try {
    let head = new Uint8Array(0);
    try { head = new Uint8Array(await file.slice(0, 6).arrayBuffer()); } catch { /* no slice: go by the name */ }
    const isDwg = /\.dwg$/i.test(file.name) || (head[0] === 0x41 && head[1] === 0x43 && head[2] === 0x31); // "AC1"
    let d, nm = fileName, nh = null, nv = dwgVersion;
    if (isDwg) {
      if (!(await dwgCheck())) return;
      echo(`Opening ${file.name}…`);
      const r = await dwgFetch('/api/dwg/open', file, 'open');
      const D = await loadDXF(); d = D.parseDXF(await r.text());
      const warn = +(r.headers.get('X-DWG-Warnings') || 0);
      if (warn) console.warn(`${file.name}: ${warn} conversion warning(s)`);
      nm = `${baseName(file.name)}.dwg`; nh = handle || null;
      nv = dwgNameOf(r.headers.get('X-DWG-Version'));
    } else {
      const text = await file.text();
      if (/\.dxf$/i.test(file.name) || /^\s*0\s*\r?\n\s*SECTION/.test(text)) {
        const D = await loadDXF(); d = D.parseDXF(text);
        nm = `${baseName(file.name)}.2dcad`; nh = null;
      } else {
        d = JSON.parse(text); nm = file.name; nh = handle && /\.(2dcad|lwd)$/i.test(file.name) ? handle : null;
      }
    }
    if (run) cancelCommand(true);
    const dropped = d && d.dropped && Object.keys(d.dropped).length ? { ...d.dropped } : null;
    const kept = d ? FID.describeCarried(d) : null;
    let pics = null;
    if (d && PIC.imageEnts(d).some((e) => e.file && !e.src)) pics = await PIC.loadPictures(d, handle && handle.nativeId != null ? handle.nativeId : null);
    const nd = normalizeDoc(d);
    if (!pristine()) newTab(nm);
    if (docTabs[curTab]) { docTabs[curTab].dropped = dropped; docTabs[curTab].lossOk = ''; docTabs[curTab].srcId = handle && handle.nativeId != null ? handle.nativeId : null; }
    fileName = nm; fileHandle = nh; dwgVersion = nv; untitled = false; dirty = false; resetHistory(); readOnly = roNext; roNext = false; if (readOnly) fileHandle = null;
    replaceDoc(nd, true); updateTitle();
    if (!curLayout()) zoomExtents();
    SH.noteRecent(file.name, handle || null); noteSaved(); if (app18h) app18h.keepThumb(file.name);
    echo(`Opened ${file.name} (${doc.ents.length} objects, ${doc.layers.length} layers).`, 'ok');
    if (kept && kept.length) echo(`${file.name} holds objects 2DCAD doesn't show yet: ${kept.join(', ')}. They are kept unchanged and saved back with the drawing (DWG, DXF 2000 / 2018 and .2dcad files).`);
    if (pics && pics.missing.length) echo(`${pics.missing.length} picture file${pics.missing.length === 1 ? '' : 's'} not found next to ${file.name} (${pics.missing.slice(0, 5).join(', ')}${pics.missing.length > 5 ? ', ...' : ''}): shown as ${pics.missing.length === 1 ? 'a frame' : 'frames'}. The drawing keeps the file names.`, 'err');
    if (dropped) echo(`${file.name} holds objects 2DCAD can't read yet: ${FID.describeDropped(dropped).join(', ')}. They are not shown, and saving this drawing would leave them out (2DCAD asks first). Keep the original file.`, 'err');
  } catch (e) { console.error(e); echo(`Could not open ${file.name}: ${e.message}`, 'err'); }
}

let noPicker = false; // FILEDIA 0: the typed name is used, no save dialog
/** SAVEAS with FILEDIA 0: save under a typed name (the format follows its extension). */
async function saveNamed(name, ver) {
  const fmt = fmtOf(name), same = name.toLowerCase() === String(fileName).toLowerCase();
  if (readOnly && same) { echo('This drawing was opened read-only; type another name.', 'err'); return false; }
  noPicker = true;
  try {
    if (same) keepPrev(name);
    const v = fmt === 'dwg' ? ver || dwgVersion || 'R2018' : fmt === 'dxf' ? ver || 'R2000' : null;
    const out = await writeAs(name, fmt, v, same ? fileHandle : null);
    if (fmt !== 'dxf') { fileName = name; fileHandle = out || (same ? fileHandle : null); untitled = false; if (fmt === 'dwg') dwgVersion = v; }
    dirty = false; updateTitle(); app9.clearAutosave(); noteSaved(); SH.noteRecent(name, fileHandle); if (app18h) app18h.keepThumb(name);
    echo(`Saved ${name}.`, 'ok'); return true;
  } catch (e) { if (e.name !== 'AbortError' && !e.quiet) echo(`Save failed: ${e.message}`, 'err'); return false; } finally { noPicker = false; }
}
async function writeFile(suggested, data, desc, mime, ext, handle) {
  if (handle) { const w = await handle.createWritable(); await w.write(data); await w.close(); return handle; }
  if (window.showSaveFilePicker && !noPicker) {
    const hd = await window.showSaveFilePicker({ suggestedName: suggested, types: [{ description: desc, accept: { [mime]: [ext] } }] });
    const w = await hd.createWritable(); await w.write(data); await w.close(); return hd;
  }
  const url = URL.createObjectURL(new Blob([data], { type: mime }));
  const a = h('a', { href: url, download: suggested }); document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return null;
}

// file types offered by Save As / Export, in "Files of type" order
const SAVE_TYPES = {
  dwg: { description: 'DWG drawing (*.dwg)', accept: { 'application/acad': ['.dwg'] } },
  twod: { description: '2DCAD drawing (*.2dcad)', accept: { 'application/json': ['.2dcad'] } },
  dxf12: { description: 'DXF R12 format (*.dxf)', accept: { 'application/dxf': ['.dxf'] } },
  dxf2000: { description: 'DXF 2000 format (*.dxf)', accept: { 'application/dxf': ['.dxf'] } },
};
const DXF_FLAVOURS = [{ name: 'R2018', label: 'DXF 2018 format (*.dxf)' }, { name: 'R2000', label: 'DXF 2000 format (*.dxf)' }, { name: 'R12', label: 'DXF R12 format (*.dxf)' }];
const dxfLabel = (v) => (v === 'R2018' ? '2018 format' : v === 'R2000' ? '2000 format' : 'R12 format');
let lastDxfFlavour = 'R12';

// small "Files of type" step: resolves to the chosen option's name, or null on Cancel
function chooseType(title, options, def, nameField) {
  return new Promise((resolve) => {
    let done = false;
    const opts = options.map((o) => `<option value="${esc(o.name)}"${o.name === def ? ' selected' : ''}>${esc(o.label)}</option>`).join('');
    const c = openDialog(`<div class="card-head"><span>${esc(title)}</span><button class="mini" data-x>×</button></div>
      ${nameField != null ? `<label>File name <input id="dName" value="${esc(nameField)}" style="width:260px"></label>` : ''}
      <label>Files of type <select id="dType">${opts}</select></label>
      <div class="row"><button class="btn" data-x>Cancel</button><button class="btn primary" id="dGo">Save</button></div>`);
    dialogOnClose = () => { if (!done) { done = true; resolve(null); } };
    c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = closeDialog));
    c.querySelector('#dGo').onclick = () => {
      const type = c.querySelector('#dType').value || def;
      const name = nameField != null ? (c.querySelector('#dName').value || nameField).trim() : null;
      done = true; closeDialog(); resolve({ type, name });
    };
  });
}

/**
 * Before a drawing is written: if the file would lose anything (objects not read when it was opened, or objects
 * the format can't hold), say what and ask. The same list is asked about once per drawing; after that each save
 * says it in one line. Resolves to false when the user says no.
 */
let lossAsk = (msg) => confirm(msg);
async function lossCheck(fmt, name) {
  const t = docTabs[curTab];
  const list = FID.saveLosses(doc, fmt, t && t.dropped);
  if (!list.length) return true;
  const key = `${fmt}|${FID.lossKey(list)}`;
  if (t && t.lossOk === key) { echo(`Not kept in ${name}: ${list.map((x) => x.text).join('; ')}.`, 'err'); return true; }
  const ok = await lossAsk(`Saving ${name} will not keep everything:\n\n${list.map((x) => `• ${x.text}`).join('\n')}\n\nSave anyway? (Choose Cancel to keep the file as it is; a .2dcad file keeps all of 2DCAD's own objects.)`);
  if (!ok) { echo('Not saved: the file would have lost objects (see the list).', 'err'); return false; }
  if (t) t.lossOk = key;
  echo(`Not kept in ${name}: ${list.map((x) => x.text).join('; ')}.`, 'err');
  return true;
}
// writes the drawing in the format chosen by extension (and DWG version / DXF flavour)
async function writeAs(name, fmt, ver, handle) {
  if (!(await lossCheck(fmt === 'dxf' ? (ver === 'R2000' ? 'dxf2000' : ver === 'R2018' ? 'dxf2018' : 'dxf12') : fmt, name))) throw Object.assign(new Error('Not saved.'), { name: 'AbortError' });
  if (fmt === 'dwg') {
    if (!(await dwgCheck())) throw Object.assign(new Error('DWG support is not installed.'), { quiet: true });
    return writeFile(name, await dwgBytes(ver, await picturesFor(handle, name)), 'DWG drawing', 'application/acad', '.dwg', handle);
  }
  if (fmt === 'dxf') {
    const D = await loadDXF();
    const modern = ver === 'R2000' || ver === 'R2018';
    const imageFile = modern ? await picturesFor(handle, name) : undefined;
    return writeFile(name, D.writeDXF(canon(doc), modern ? { version: ver, imageFile } : undefined), 'DXF drawing', 'application/dxf', '.dxf', handle);
  }
  const json = JSON.stringify(canon(doc), (k, v) => (k === 'activeVp' ? undefined : v));
  return writeFile(name, json, '2DCAD drawing', 'application/json', '.2dcad', handle);
}
const fmtOf = (n) => (/\.dwg$/i.test(n) ? 'dwg' : /\.dxf$/i.test(n) ? 'dxf' : 'twod');

/** ISAVEBAK 1: keep the file as it was before it is saved over (in this browser: a page can't put a .bak beside it). */
async function keepBak(hd) {
  if (!hd || getVar('ISAVEBAK') !== 1) return;
  if (hd.nativeId) { hd.bakOnWrite = true; return; } // the desktop app copies the file to plan.bak beside it before it is replaced
  if (!hd.getFile) return;
  try { const f = await hd.getFile(); const b = new Uint8Array(await f.arrayBuffer()); lastBak = { name: `${baseName(f.name)}.bak`, bytes: b, time: Date.now() };
    if (b.length < 1.5e6) { let bin = ''; for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); window.localStorage.setItem(`2dcad.bak:${f.name}`, btoa(bin)); } } catch { /* nothing to keep */ }
}
let lastBak = null;
/** ISAVEBAK in this browser: the drawing as it was last opened or saved is kept as its previous version (RESTOREPREVIOUS). */
const savedTexts = new Map(); // file name -> the drawing as last opened or saved
function noteSaved() { try { savedTexts.set(fileName, JSON.stringify(canon(doc))); } catch { savedTexts.delete(fileName); } }
function keepPrev(name) {
  const savedText = savedTexts.get(name);
  if (getVar('ISAVEBAK') !== 1 || !savedText) return;
  let now = null; try { now = JSON.stringify(canon(doc)); } catch { now = null; }
  if (now === savedText) return;
  try { if (savedText.length < 4e6) window.localStorage.setItem(`2dcad.prev:${name}`, JSON.stringify({ name, time: Date.now(), text: savedText })); } catch { /* storage full */ }
}
async function fileSave(as) {
  if (app17h && app17h.layerCheck) app17h.layerCheck(16);
  if (readOnly && !as) { echo('This drawing was opened read-only. Use SAVEAS to save it under another name.', 'err'); return; }
  try {
    if (untitled && !fileHandle) as = true; // a new drawing gets a name and a type first
    const isDwg = /\.dwg$/i.test(fileName) && !untitled;
    // plain Save of an open DWG: write it back in its own version, no dialog
    if (!as && isDwg && fileHandle) {
      await keepBak(fileHandle); keepPrev(fileName);
      await writeAs(fileName, 'dwg', dwgVersion, fileHandle); noteSaved(); if (app18h) app18h.keepThumb(fileName);
      dirty = false; updateTitle(); app9.clearAutosave(); echo(`Saved ${fileName} (${dwgLabel(dwgVersion, await dwgStatus())} format).`, 'ok');
      return;
    }
    if (!as && !isDwg && !fileHandle && opt9.saveFmt && opt9.saveFmt !== 'twod') { await fileSave(true); return; } // Options: save as DWG / DXF by default
    if (!as && !isDwg) { // plain Save of a 2DCAD drawing: as before (to its handle, else picker / download)
      await keepBak(fileHandle); keepPrev(fileName);
      const hd = await writeAs(fileName, 'twod', null, fileHandle); noteSaved(); if (app18h) app18h.keepThumb(hd ? hd.name : fileName);
      if (hd) { fileHandle = hd; fileName = hd.name; }
      dirty = false; untitled = false; updateTitle(); app9.clearAutosave(); SH.noteRecent(fileName, fileHandle); echo(`Saved ${fileName}.`, 'ok');
      return;
    }
    const st = await dwgStatus();
    let name, fmt, ver = null, hd = null;
    if (window.showSaveFilePicker) {
      const pref = String(opt9.saveFmt || 'twod');
      const types = isDwg || pref.startsWith('dwg') ? [SAVE_TYPES.dwg, SAVE_TYPES.twod, SAVE_TYPES.dxf12, SAVE_TYPES.dxf2000] : pref === 'dxf:R2000' ? [SAVE_TYPES.dxf2000, SAVE_TYPES.twod, SAVE_TYPES.dwg, SAVE_TYPES.dxf12] : pref === 'dxf:R12' ? [SAVE_TYPES.dxf12, SAVE_TYPES.twod, SAVE_TYPES.dwg, SAVE_TYPES.dxf2000] : [SAVE_TYPES.twod, SAVE_TYPES.dwg, SAVE_TYPES.dxf12, SAVE_TYPES.dxf2000];
      hd = await window.showSaveFilePicker({ suggestedName: isDwg ? fileName : `${baseName(fileName)}${pref.startsWith('dwg') ? '.dwg' : pref.startsWith('dxf') ? '.dxf' : '.2dcad'}`, types });
      name = hd.name; fmt = fmtOf(name);
      if (hd.nativeId && getVar('ISAVEBAK') === 1) hd.bakOnWrite = true; // saving over a file: its old copy goes to .bak first
      if (fmt === 'dwg') {
        const ch = await chooseType('DWG options', dwgVersions(st), isDwg ? dwgVersion : lastDwgVersion(st));
        if (!ch) return;
        ver = ch.type;
      } else if (fmt === 'dxf') {
        const ch = await chooseType('DXF options', DXF_FLAVOURS, lastDxfFlavour);
        if (!ch) return;
        ver = ch.type; lastDxfFlavour = ver;
      }
    } else {
      // download fallback: one Save As dialog with every type
      const options = [{ name: 'twod', label: '2DCAD drawing (*.2dcad)' }, ...dwgVersions(st).map((v) => ({ name: `dwg:${v.name}`, label: v.label })), ...DXF_FLAVOURS.map((v) => ({ name: `dxf:${v.name}`, label: v.label }))];
      const def = isDwg ? `dwg:${dwgVersion}` : opt9.saveFmt || 'twod';
      const ch = await chooseType('Save Drawing As', options, def, baseName(fileName));
      if (!ch) return;
      const [f, v] = ch.type.split(':'); fmt = f; ver = v || null;
      name = `${baseName(ch.name || baseName(fileName))}${fmt === 'dwg' ? '.dwg' : fmt === 'dxf' ? '.dxf' : '.2dcad'}`;
    }
    if (fmt === 'dwg') rememberDwgVersion(ver);
    const out = await writeAs(name, fmt, ver, hd);
    if (fmt === 'dxf') { dirty = false; updateTitle(); app9.clearAutosave(); echo(`Saved ${name} (${dxfLabel(ver)} DXF).`, 'ok'); return; }
    if (name === fileName) keepPrev(name);
    fileName = name; fileHandle = out || null; untitled = false; noteSaved(); if (app18h) app18h.keepThumb(name);
    if (fmt === 'dwg') dwgVersion = ver;
    dirty = false; updateTitle(); app9.clearAutosave(); SH.noteRecent(fileName, fileHandle);
    echo(fmt === 'dwg' ? `Saved ${name} (${dwgLabel(ver, st)} format).` : `Saved ${name}.`, 'ok');
  } catch (e) { if (e.name !== 'AbortError' && !e.quiet) { console.error(e); echo(`Save failed: ${e.message}`, 'err'); } }
}

async function exportDXF() {
  try {
    const ch = await chooseType('Export DXF', DXF_FLAVOURS, lastDxfFlavour);
    if (!ch) return;
    lastDxfFlavour = ch.type;
    await writeAs(`${baseName(fileName)}.dxf`, 'dxf', ch.type, null);
    echo(`Exported DXF (${dxfLabel(ch.type)}).`, 'ok');
  } catch (e) { if (e.name !== 'AbortError') { console.error(e); echo(`DXF export failed: ${e.message}`, 'err'); } }
}

async function exportDWG() {
  try {
    const st = await dwgStatus();
    if (!(await dwgCheck())) return;
    const ch = await chooseType('Export DWG', dwgVersions(st), lastDwgVersion(st));
    if (!ch) return;
    rememberDwgVersion(ch.type);
    await writeAs(`${baseName(fileName)}.dwg`, 'dwg', ch.type, null);
    echo(`Exported ${baseName(fileName)}.dwg (${dwgLabel(ch.type, st)} format).`, 'ok');
  } catch (e) { if (e.name !== 'AbortError' && !e.quiet) { console.error(e); echo(`DWG export failed: ${e.message}`, 'err'); } }
}

function openDialog(html) { const c = $('#dialogCard'); c.innerHTML = html; $('#dialog').hidden = false; return c; }
let dialogOnClose = null;
function closeDialog() { $('#dialog').hidden = true; cmdIn.focus(); const f = dialogOnClose; dialogOnClose = null; if (f) f(); }
$('#dialog').addEventListener('pointerdown', (e) => { if (e.target.id === 'dialog') { e.preventDefault(); const c = $('#dialogCard'); if (c && c.animate) c.animate([{ transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'none' }], { duration: 160 }); } }); // a click outside a modal dialog does not close it (only its own buttons and Esc do)

function exportDialog(kind) {
  const c = openDialog(kind === 'pdf'
    ? `<div class="card-head"><span>Export PDF</span><button class="mini" data-x>×</button></div>
       <label>Paper <select id="dPaper"><option>A4</option><option>A3</option><option>A2</option><option>A1</option><option>A0</option><option>Letter</option></select></label>
       <label>Orientation <select id="dOrient"><option value="1">Landscape</option><option value="0">Portrait</option></select></label>
       <label>Margin (mm) <input id="dMargin" type="number" value="10" min="0" max="50" style="width:80px"></label>
       <div class="row"><button class="btn" data-x>Cancel</button><button class="btn primary" id="dGo">Export</button></div>`
    : `<div class="card-head"><span>Export SVG</span><button class="mini" data-x>×</button></div>
       <label>Background <select id="dBg"><option value="white">White</option><option value="none">Transparent</option><option value="#1b1f24">Dark</option></select></label>
       <label>Monochrome <input id="dMono" type="checkbox"></label>
       <div class="row"><button class="btn" data-x>Cancel</button><button class="btn primary" id="dGo">Export</button></div>`);
  c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = closeDialog));
  c.querySelector('#dGo').onclick = async () => {
    try {
      const X = await loadEXP();
      const lay = curLayout(), cdoc = canon(doc);
      if (kind === 'pdf') {
        const opts = { paper: c.querySelector('#dPaper').value, landscape: c.querySelector('#dOrient').value === '1', margin: +c.querySelector('#dMargin').value || 10 };
        closeDialog();
        // on a layout tab the sheet is exported as laid out (its own paper size, at 1:1)
        await writeFile(`${baseName(fileName)}${lay ? `-${lay.name}` : ''}.pdf`, lay ? X.toPDF(cdoc, { layout: lay.name, title: baseName(fileName) }) : X.toPDF(cdoc, opts), 'PDF document', 'application/pdf', '.pdf', null);
      } else {
        const opts = { bg: c.querySelector('#dBg').value, mono: c.querySelector('#dMono').checked };
        closeDialog();
        await writeFile(`${baseName(fileName)}${lay ? `-${lay.name}` : ''}.svg`, lay ? X.toSVG(cdoc, { layout: lay.name, style: opts.mono ? 'mono' : 'color' }) : X.toSVG(cdoc, opts), 'SVG image', 'image/svg+xml', '.svg', null);
      }
      echo(`Exported ${kind.toUpperCase()}.`, 'ok');
    } catch (e) { if (e.name !== 'AbortError') { console.error(e); echo(`Export failed: ${e.message}`, 'err'); } }
  };
}

// drag & drop
const wrap = $('#canvasWrap');
wrap.addEventListener('dragover', (e) => { e.preventDefault(); const t = e.dataTransfer && e.dataTransfer.types; if (!(t && [...t].includes('text/x-2dcad-block'))) $('#dropHint').hidden = false; });
wrap.addEventListener('dragleave', (e) => { if (!wrap.contains(e.relatedTarget)) $('#dropHint').hidden = true; });
wrap.addEventListener('drop', async (e) => {
  e.preventDefault(); $('#dropHint').hidden = true;
  let bn = ''; try { bn = e.dataTransfer.getData('text/x-2dcad-block'); } catch { /* */ }
  if (bn) { updateCursor(e); MG_.dropBlock(bn, cursorW.slice()); return; }
  const f = e.dataTransfer.files && e.dataTransfer.files[0];
  if (!f) return;
  if (!confirmDiscard()) return;
  let hd = null;
  try { const it = e.dataTransfer.items && e.dataTransfer.items[0]; if (it && it.getAsFileSystemHandle) hd = await it.getAsFileSystemHandle(); } catch { /* */ }
  await loadFile(f, hd && hd.kind === 'file' ? hd : null);
});
window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

// keep-alive for the desktop shell
const ping = () => { try { fetch('/api/ping', { method: 'POST' }).catch(() => {}); } catch { /* */ } };
ping(); setInterval(ping, 5000);

// ------------------------------------------------------------------ help
function toggleHelp(force) {
  const el = $('#help'); const show = force ?? el.hidden;
  if (show && !$('#helpBody').innerHTML) {
    const rev = {}; for (const [a, c] of Object.entries(P.ALIASES)) (rev[c] = rev[c] || []).push(a);
    const rows = Object.entries(P.COMMANDS).map(([k, d]) => `<tr><td><code>${k}</code></td><td>${esc((rev[k] || []).join(', '))}</td><td>${esc(d)}</td></tr>`).join('');
    $('#helpBody').innerHTML = `
      <p class="about">DWG support: GNU LibreDWG (GPLv3+). 2DCAD is free software under the GNU GPL v3 or later — see LICENSE and NOTICE.md.</p>
      <h4>Commands</h4><table><tr><td><b>Name</b></td><td><b>Alias</b></td><td><b>What it does</b></td></tr>${rows}</table>
      <h4>Typing coordinates</h4><table>
        <tr><td><code>x,y</code></td><td>Absolute point</td></tr><tr><td><code>@dx,dy</code></td><td>Relative to last point</td></tr>
        <tr><td><code>@dist&lt;angle</code></td><td>Polar, relative (degrees)</td></tr><tr><td><code>dist</code></td><td>Distance toward the cursor (works with ORTHO)</td></tr>
        <tr><td>Option letters</td><td>Type the capitals of a [Option], or click it</td></tr>
        <tr><td>Cursor input (DYN)</td><td>When typing over the drawing, <code>x,y</code> for a next point is measured from the last point; start with <code>#</code> for an absolute point (<code>@</code> also works). Tab moves between length and angle and locks a typed value. Down arrow lists the options.</td></tr>
        <tr><td><code>END MID CEN QUA INT PER NEA TAN INS</code></td><td>Snap once to that kind of point (or Shift+right-click for a menu)</td></tr>
        <tr><td><code>FROM</code> / <code>M2P</code></td><td>Point offset from a base point / point halfway between two picks</td></tr>
        <tr><td><code>'Z  'P  'ZE</code></td><td>Zoom or pan in the middle of another command</td></tr></table>
      <h4>Selecting</h4><table>
        <tr><td>Press, drag and release</td><td>Lasso: dragging rightwards keeps objects fully inside, leftwards catches anything touched</td></tr>
        <tr><td>Click, then click</td><td>Window (left to right) or crossing (right to left) box</td></tr>
        <tr><td>At "Select objects"</td><td><code>W C F WP CP ALL L P R A U</code>: window, crossing, fence, polygon window, polygon crossing, all, last, previous, remove mode, add mode, step back</td></tr>
        <tr><td>Grips</td><td>Select with no command running, then click a square. Drag or click to stretch; Enter or Space steps through stretch, move, rotate, scale and mirror. Type C for copies, B for another base point.</td></tr></table>
      <h4>Mouse</h4><table>
        <tr><td>Wheel</td><td>Zoom at cursor</td></tr><tr><td>Middle drag / Space+drag</td><td>Pan (or PAN, then left-drag)</td></tr>
        <tr><td>Double middle-click</td><td>Zoom extents</td></tr><tr><td>Right click</td><td>Shortcut menu: repeat, recent input, clipboard, edit tools, or Enter / Cancel / options and snap overrides inside a command (<code>RIGHTCLICK_ENTER 1</code> makes it plain Enter)</td></tr>
        <tr><td>Drag left→right</td><td>Window select (fully inside)</td></tr><tr><td>Drag right→left</td><td>Crossing select (touching)</td></tr>
        <tr><td>Shift + pick</td><td>Remove from selection</td></tr>
        <tr><td>Select, then command</td><td>Edit commands (move, copy, rotate, scale, mirror, erase, explode, array, join, list, match properties) use the current selection</td></tr></table>
      <h4>Keys</h4><table>
        <tr><td>Enter / Space</td><td>Confirm, or repeat last command</td></tr><tr><td>Esc</td><td>Cancel / clear selection</td></tr>
        <tr><td>Delete</td><td>Erase selection</td></tr><tr><td>Ctrl+Z / Ctrl+Y</td><td>Undo / redo</td></tr>
        <tr><td>Ctrl+N / O / S</td><td>New / open / save (Shift = save as)</td></tr><tr><td>Ctrl+A</td><td>Select all</td></tr><tr><td>Ctrl+C / X / V</td><td>Copy / cut / paste objects (paste asks for an insertion point)</td></tr><tr><td>Ctrl+1 / Ctrl+9</td><td>Properties palette / command line on or off</td></tr><tr><td><code>CURSORSIZE</code></td><td>Crosshair size in percent (100 = full screen)</td></tr>
        <tr><td>F1</td><td>This help</td></tr><tr><td>F3</td><td>Object snap on/off</td></tr><tr><td>F7</td><td>Grid on/off</td></tr>
        <tr><td>F8</td><td>Ortho on/off (hold Shift to flip it while pointing)</td></tr><tr><td>F9</td><td>Grid snap on/off</td></tr>
        <tr><td>F10</td><td>Polar tracking on/off (right-click POLAR for the angle step)</td></tr><tr><td>F11</td><td>Snap-point tracking on/off</td></tr>
        <tr><td>F12</td><td>Cursor input on/off</td></tr><tr><td>F2</td><td>Show more of the command history</td></tr>
        <tr><td>Up / Down</td><td>Pick from the suggestions while typing a command, or step through earlier input</td></tr></table>`;
  }
  el.hidden = !show;
}
$('#help').addEventListener('click', (e) => { if (e.target.id === 'help' || e.target.closest('[data-close]')) toggleHelp(false); });

// ------------------------------------------------------------------ UI construction
const ribbonIndex = new Map();
const CMD_LABEL = (c) => c.charAt(0) + c.slice(1).toLowerCase();
function aliasOf(c) { let best = null; for (const [a, n] of Object.entries(P.ALIASES)) if (n === c && (!best || a.length < best.length)) best = a; return best; }
/** Tooltip: label, command name and alias, then what it does. */
function toolTip(it) {
  const name = it.cmd || it.tipCmd;
  const title = it.sub ? `${it.label}, ${it.sub}` : it.label;
  if (!name) return title + (it.keys ? ` (${it.keys})` : '');
  const al = aliasOf(name);
  const desc = P.COMMANDS[name] || '';
  return `${title}\n${name}${al ? `  ·  alias ${al}` : ''}${it.keys ? `  ·  ${it.keys}` : ''}${it.kw ? `  ·  option ${it.kw}` : ''}${desc ? `\n${desc}` : ''}`;
}
/** Run a command, or a command followed by one of its first-prompt options (Circle 2P, Zoom Window ...). */
function fireTool(it) {
  closePopups(); unpeekRibbon();
  if (it.act) { (UI_ACTS[it.act] || (() => {}))(); cmdIn.focus(); return; }
  runCommand(it.cmd);
  if (it.kw) {
    const want = run;
    const answer = (tries) => {
      if (run !== want || !run) return;
      if (pending && (pending.opts.keywords || []).concat(pending.opts.hiddenKw || []).includes(it.kw)) { echoInput(it.kw); resolvePending(it.kw); return; }
      if (tries > 0) setTimeout(() => answer(tries - 1), 0);
    };
    Promise.resolve().then(() => answer(5));
  }
  cmdIn.focus();
}
const UI_ACTS = {
  toggleLayers: () => togglePalette('layers'), layerMgr: () => MG_.openLayerMgr(), blocksPal: () => runCommand('BLOCKSPALETTE'), xrefPal: () => runCommand('XREF'), toggleProps: () => togglePalette('props'), toggleCmdLine: () => toggleCmdLine(),
  toggleGrid: () => setToggle('grid'), toggleLwt: () => setToggle('lwt'),
  toggleFullCursor: () => { settings.cursorSize = settings.cursorSize >= 100 ? 5 : 100; saveToggles(); refreshChips(); echo(`Crosshair size ${settings.cursorSize}%.`); },
  togglePickstyle: () => setToggle('pickstyle'),
};
let toastTimer = 0;
function toast(text) {
  const t = $('#toast'); t.textContent = text; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
  echo(text);
}

// palettes: dockable on the left or right, floating, auto-hidden (docks.js); command line under the drawing
let DK = null;
const PAL_IDS = { props: 'props', layers: 'layers' };
function syncPalState() {
  if (!DK) return;
  for (const k in PAL_IDS) palState[k] = DK.isOpen(PAL_IDS[k]);
  refreshChips();
}
function showPalette(k, on) {
  if (DK && DK.has(PAL_IDS[k] || k)) DK.show(PAL_IDS[k] || k, on); else palState[k] = on;
  syncPalState(); resize();
}
const togglePalette = (k) => showPalette(k, !(DK ? DK.isOpen(PAL_IDS[k] || k) : palState[k]));
function resetPalettes() {
  if (!DK) return;
  DK.reset(); histEl.style.height = '';
  try { window.localStorage.removeItem('2dcad.cmdH'); } catch { /* */ }
  resize(); echo('Palettes reset to their default places and sizes.');
}
function toggleHistory() { const bt = $('#cmdDock'); bt.classList.toggle('histx'); histEl.scrollTop = histEl.scrollHeight; }
function toggleCmdLine(force) {
  palState.cmdline = force ?? !palState.cmdline;
  $('#cmdDock').classList.toggle('cmd-hidden', !palState.cmdline);
  if (!palState.cmdline) echo('Command line hidden: keep typing, the input follows the cursor. Ctrl+9 brings it back.');
  refreshChips(); resize(); cmdIn.focus();
}
function setupPalettes() {
  DK = DOCKS.createDocks({
    h, ICONS, roots: { left: $('#dockL'), right: $('#dockR') }, main: $('#main'), floatRoot: document.body,
    onLayout: () => resize(), onChange: () => syncPalState(), onClosed: () => cmdIn.focus(),
  });
  const add = $('#addLayer'); add.innerHTML = ICONS.plus; add.onclick = addLayer;
  const pp = DK.create('props', { title: 'Properties', side: 'left', open: false, restoreOpen: true, elId: 'propsPanel', x: 70, y: 150, w: 290, h: 420 });
  pp._body.append($('#propsBar'), $('#props'));
  const lp = DK.create('layers', { title: 'Layers', side: 'right', open: false, restoreOpen: true, elId: 'layersPanel', extra: [add], x: Math.max(80, (window.innerWidth || 1200) - 360), y: 170, w: 300, h: 300 });
  lp._body.append($('#layerList'));
  syncPalState();
  // command history height: drag the grip above it (pointer captured, so it follows outside the grip)
  const grip = $('#cmdGrip');
  try { const hv = +window.localStorage.getItem('2dcad.cmdH'); if (hv > 0) histEl.style.height = `${Math.min(hv, (window.innerHeight || 800) * 0.6)}px`; } catch { /* */ }
  grip.addEventListener('pointerdown', (e) => {
    const y0 = e.clientY, h0 = histEl.getBoundingClientRect().height;
    if (!DOCKS.dragPointer(e, grip, {
      cursor: 'ns-resize',
      move: (ev) => { const hh = Math.max(0, Math.min(window.innerHeight * 0.6, h0 + (y0 - ev.clientY))); histEl.style.height = `${hh}px`; resize(); },
      end: () => { grip.classList.remove('drag'); histEl.scrollTop = histEl.scrollHeight; try { window.localStorage.setItem('2dcad.cmdH', String(parseFloat(histEl.style.height) || '')); } catch { /* */ } },
    })) return;
    grip.classList.add('drag');
  });
  grip.addEventListener('dblclick', () => { histEl.style.height = ''; try { window.localStorage.removeItem('2dcad.cmdH'); } catch { /* */ } resize(); });
}

// ribbon widgets: layer picker, color / linetype / lineweight for the selection or for new objects
const rbw = {};
function selEnts() { return [...sel].map((id) => entById.get(id)).filter(Boolean); }
function applyToSel(fn) { pushUndo(); for (const e of selEnts()) { const i = doc.ents.indexOf(e); if (i >= 0) doc.ents[i] = fn(e); } changed(); }
function buildWidget(name) {
  const el = h('div', { class: 'rbw' });
  rbw[name] = el; return el;
}
function layerMenu(anchor, at) {
  const r0 = anchor.getBoundingClientRect(), r = at || { left: r0.left, bottom: r0.bottom };
  const again = () => layerMenu(anchor, r);
  closePopups();
  const wrapEl = h('span', { class: 'dropdown popwrap' });
  const m = h('div', { class: 'menu popmenu laymenu' });
  for (const L of doc.layers) {
    const row = h('div', { class: `lrow${L.name === doc.current ? ' current' : ''}` });
    const vis = h('button', { class: `mini${L.visible === false ? ' off' : ''}`, title: L.visible === false ? 'Turn on' : 'Turn off' }, L.visible === false ? ICONS.eyeoff : ICONS.eye);
    vis.onclick = (ev) => { ev.stopPropagation(); editLayer(L.name, { visible: L.visible === false }); again(); };
    const lk = h('button', { class: `mini${L.locked ? '' : ' off'}`, title: L.locked ? 'Unlock' : 'Lock' }, L.locked ? ICONS.lock : ICONS.unlock);
    lk.onclick = (ev) => { ev.stopPropagation(); editLayer(L.name, { locked: !L.locked }); again(); };
    const sw = h('button', { class: 'swatch', title: `Color ${L.color}` }); sw.style.background = aciHex(L.color);
    sw.onclick = (ev) => { ev.stopPropagation(); closePopups(); openColorPicker(anchor, L.color, false, (c, tc) => editLayer(L.name, { color: c, tc })); };
    const nm = h('span', { class: 'lname', title: 'Make current' }); nm.textContent = L.name;
    nm.onclick = () => {
      closePopups();
      if (sel.size && !run) { applyToSel((e) => ({ ...e, layer: L.name })); echo(`Selection moved to layer "${L.name}".`); }
      else setCurrentLayer(L.name);
      cmdIn.focus();
    };
    const fz = h('button', { class: `mini${L.frozen ? '' : ' off'}`, title: L.frozen ? 'Thaw' : 'Freeze' }, L.frozen ? ICONS.LAYFRZ : ICONS.LAYTHW);
    fz.onclick = (ev) => { ev.stopPropagation(); if (L.name === doc.current && !L.frozen) { echo('Cannot freeze the current layer.', 'err'); return; } editLayer(L.name, { frozen: !L.frozen }); again(); };
    const pl = h('button', { class: `mini${L.plot === false ? '' : ' off'}`, title: L.plot === false ? 'Plot this layer' : 'Do not plot this layer' }, L.plot === false ? ICONS.NOPLOT : ICONS.PLOTON);
    pl.onclick = (ev) => { ev.stopPropagation(); editLayer(L.name, { plot: L.plot === false }); again(); };
    row.append(vis, fz, lk, pl, sw, nm); m.appendChild(row);
  }
  wrapEl.appendChild(m); document.body.appendChild(wrapEl);
  m.style.position = 'fixed'; m.style.left = `${r.left}px`; m.style.top = `${r.bottom + 2}px`;
}
function renderRibbonWidgets() {
  const ents = selEnts();
  if (rbw.layerPicker) {
    const el = rbw.layerPicker; el.innerHTML = '';
    const same = ents.length ? ents.every((e) => e.layer === ents[0].layer) : true;
    const name = ents.length ? (same ? ents[0].layer : '*varies*') : doc.current;
    const L = doc.layers.find((l) => l.name === name);
    const b = h('button', { class: 'picker', title: ents.length ? 'Layer of the selected objects (pick one to move them)' : 'Current layer (pick one to make it current)' });
    const vis = h('span', { class: `mini${L && L.visible === false ? ' off' : ''}`, title: 'On / off' }, L && L.visible === false ? ICONS.eyeoff : ICONS.eye);
    const lk = h('span', { class: `mini${L && L.locked ? '' : ' off'}`, title: 'Lock / unlock' }, L && L.locked ? ICONS.lock : ICONS.unlock);
    const sw = h('span', { class: 'swatch' }); sw.style.background = L ? aciHex(L.color) : 'transparent';
    const nm = h('span', { class: 'pname' }); nm.textContent = name;
    const car = h('span', { class: 'caret-dn' }, ICONS.chevDown);
    if (L) {
      vis.onclick = (ev) => { ev.stopPropagation(); editLayer(L.name, { visible: L.visible === false }); };
      lk.onclick = (ev) => { ev.stopPropagation(); editLayer(L.name, { locked: !L.locked }); };
      sw.onclick = (ev) => { ev.stopPropagation(); openColorPicker(b, L.color, false, (c, tc) => editLayer(L.name, { color: c, tc })); };
    }
    b.append(vis, lk, sw, nm, car);
    b.onclick = () => layerMenu(b);
    el.appendChild(b);
  }
  if (rbw.colorPicker) {
    const el = rbw.colorPicker; el.innerHTML = '';
    const cval = ents.length ? (ents.every((e) => (e.color ?? 256) === (ents[0].color ?? 256)) ? ents[0].color ?? 256 : null) : doc.cecolor || 256;
    const b = h('button', { class: 'picker colbtn', title: ents.length ? 'Color of the selected objects' : 'Color for new objects' });
    const sw = h('span', { class: 'swatch' }); const lab = h('span', { class: 'pname' });
    if (cval === 256) { const L = layerOf(doc, ents.length ? ents[0].layer : doc.current); sw.style.background = aciHex(L ? L.color : 7); lab.textContent = 'ByLayer'; }
    else if (cval == null) { sw.style.background = 'transparent'; lab.textContent = '*varies*'; }
    else { sw.style.background = aciHex(cval); lab.textContent = `Color ${cval}`; }
    b.append(sw, lab, h('span', { class: 'caret-dn' }, ICONS.chevDown));
    b.onclick = () => openColorPicker(b, cval ?? 256, true, (c, tc) => {
      if (selEnts().length) applyToSel((e) => dropUndef({ ...e, color: c, tc }));
      else { pushUndo('CECOLOR'); if (c === 256) delete doc.cecolor; else doc.cecolor = c; if (tc != null) doc.cetc = tc; else delete doc.cetc; dirty = true; updateTitle(); schedulePanels(); }
    });
    el.appendChild(b);
  }
  if (rbw.ltypePicker) {
    const el = rbw.ltypePicker; el.innerHTML = '';
    const cur = ents.length ? (ents.every((x) => (x.ltype || 'ByLayer') === (ents[0].ltype || 'ByLayer')) ? ents[0].ltype || 'ByLayer' : null) : doc.celtype || 'ByLayer';
    const s = ltSelect(cur, true, (v) => {
      if (selEnts().length) applyToSel((x) => dropUndef({ ...x, ltype: v === 'ByLayer' ? undefined : v }));
      else { pushUndo('CELTYPE'); if (v === 'ByLayer') delete doc.celtype; else doc.celtype = v; dirty = true; updateTitle(); schedulePanels(); }
      cmdIn.focus();
    });
    s.classList.add('rb-select'); s.title = ents.length ? 'Linetype of the selected objects' : 'Linetype for new objects';
    el.appendChild(s);
  }
  if (rbw.lwPicker) {
    const el = rbw.lwPicker; el.innerHTML = '';
    const cur = ents.length ? (ents.every((x) => (x.lw ?? -1) === (ents[0].lw ?? -1)) ? ents[0].lw ?? -1 : null) : doc.celweight ?? -1;
    const s = lwSelect(cur, true, (v) => {
      if (selEnts().length) applyToSel((x) => dropUndef({ ...x, lw: v === -1 ? undefined : v }));
      else { pushUndo('CELWEIGHT'); if (v === -1) delete doc.celweight; else doc.celweight = v; dirty = true; updateTitle(); schedulePanels(); }
      cmdIn.focus();
    });
    s.classList.add('rb-select'); s.title = ents.length ? 'Lineweight of the selected objects' : 'Lineweight for new objects';
    el.appendChild(s);
  }
  // annotation style pickers (Home > Annotation and Annotate > Text / Dimensions)
  const stylePick = (names, cur, field, title) => {
    const s = h('select', { class: 'rb-select', title });
    for (const n of names) { const o = h('option', { value: n }); o.textContent = n; if (n === cur) o.selected = true; s.appendChild(o); }
    s.value = cur;
    s.onchange = () => {
      pushUndo();
      if (s.value === 'Standard') delete doc[field]; else doc[field] = s.value;
      changed(false); cmdIn.focus();
    };
    return s;
  };
  for (const k of ['textStylePicker', 'textStylePicker2']) if (rbw[k]) { const el = rbw[k]; el.innerHTML = ''; el.appendChild(stylePick(AN.textStyleNames(doc), doc.ctextstyle || 'Standard', 'ctextstyle', 'Current text style')); }
  for (const k of ['dimStylePicker', 'dimStylePicker2']) if (rbw[k]) { const el = rbw[k]; el.innerHTML = ''; el.appendChild(stylePick(AN.dimStyleNames(doc), doc.cdimstyle || 'Standard', 'cdimstyle', 'Current dimension style')); }
  if (rbw.mlStylePicker) { const el = rbw.mlStylePicker; el.innerHTML = ''; el.appendChild(stylePick(['Standard', ...Object.keys(doc.mleaderStyles || {}).filter((n) => n !== 'Standard')], doc.cmleaderstyle || 'Standard', 'cmleaderstyle', 'Current multileader style')); }
  if (rbw.tableStylePicker) { const el = rbw.tableStylePicker; el.innerHTML = ''; el.appendChild(stylePick(['Standard', ...Object.keys(doc.tableStyles || {}).filter((n) => n !== 'Standard')], doc.ctablestyle || 'Standard', 'ctablestyle', 'Current table style')); }
  if (rbw.dimLayerPicker) { // Annotate > Dimensions: the layer new dimensions go on (DIMLAYER, "Use Current" = ".")
    const el = rbw.dimLayerPicker; el.innerHTML = ''; const s = h('select', { class: 'rb-select', title: 'Dimension layer override (DIMLAYER)' }); const cur = String(getVar('DIMLAYER') ?? '.');
    for (const n of ['Use Current', ...doc.layers.map((l) => l.name)]) { const o = h('option', { value: n === 'Use Current' ? '.' : n }); o.textContent = n; s.appendChild(o); }
    s.value = cur === '' ? '.' : cur; s.onchange = () => { setVar('DIMLAYER', s.value); cmdIn.focus(); }; el.appendChild(s);
  }
  if (rbw.transpPicker) { // Home > Properties: transparency of the selection, or for new objects (CETRANSPARENCY)
    const el = rbw.transpPicker; el.innerHTML = '';
    const cur = ents.length ? (ents.every((x) => (x.transp ?? -1) === (ents[0].transp ?? -1)) ? ents[0].transp ?? -1 : null) : doc.cetransp ?? -1;
    const i = h('input', { type: 'range', min: '0', max: '90', step: '1', value: String(cur > 0 ? cur : 0), class: 'rb-range', title: ents.length ? 'Transparency of the selected objects' : 'Transparency for new objects' });
    i.onchange = () => { const v = +i.value; if (selEnts().length) applyToSel((x) => dropUndef({ ...x, transp: v || undefined })); else { if (!v) delete doc.cetransp; else doc.cetransp = v; dirty = true; } cmdIn.focus(); };
    el.append(h('span', { class: 'rbl' }, 'Transparency'), i);
  }
  if (rbw.annoScalePicker) {
    const el = rbw.annoScalePicker; el.innerHTML = ''; const s = h('select', { class: 'rb-select', title: 'Annotation scale' });
    for (const [n] of LY.STD_SCALES) { const o = h('option', { value: n }); o.textContent = n; if (n === (doc.cannoscale || '1:1')) o.selected = true; s.appendChild(o); }
    s.onchange = () => { if (app16h) app16h.setAnnoScale(s.value); cmdIn.focus(); }; el.appendChild(s);
  }
  const si = $('#selInfo'); if (si) si.textContent = ents.length ? `${ents.length} selected` : '';
}

// ribbon minimize / peek
function unpeekRibbon() { const rb = $('#ribbon'); if (rb && rb.classList) rb.classList.remove('peek'); }
// the minimize button cycles: full ribbon → panel buttons → panel titles → tabs → full (double-click a tab: full ↔ the last minimized state)
let ribbonMin = false, ribbonState = 0, ribbonLastMin = 3;
const RB_STATES = ['', 'min-buttons', 'min-titles', 'min'], RB_NEXT = ['Minimize to panel buttons', 'Minimize to panel titles', 'Minimize to tabs', 'Show the full ribbon'];
function setRibbonMin(v) {
  const st = v === true ? ribbonLastMin : v === false ? 0 : v; ribbonState = st; ribbonMin = st === 3; if (st) ribbonLastMin = st; const rb = $('#ribbon');
  for (const c of RB_STATES) if (c) rb.classList.toggle(c, c === RB_STATES[st]); rb.classList.remove('peek');
  for (const p of document.querySelectorAll('#ribbonBody .rb-panel.popped')) p.classList.remove('popped');
  $('#ribbonToggle').innerHTML = st ? ICONS.chevDown : ICONS.chevUp;
  $('#ribbonToggle').title = RB_NEXT[st];
  try { window.localStorage.setItem('2dcad.ribbonMin', st === 3 ? '1' : st ? RB_STATES[st] : ''); } catch { /* */ }
  resize();
}

function buildChrome() {
  $('#logo').innerHTML = LOGO; { const ac = $('#appBtn .app-caret'); if (ac) ac.innerHTML = ICONS.chevDown; }
  // app menu (file commands)
  const appBtn = $('#appBtn'), appWrap = $('#appWrap');
  appBtn.onclick = () => {
    if (appWrap.querySelector('.menu') && document.querySelector('#appMenu')) { closePopups(); appBtn.classList.remove('open'); return; }
    closePopups();
    const m = h('div', { class: 'menu', id: 'appMenu', role: 'menu' });
    const head = h('div', { class: 'menu-head' }, `${LOGO}<span>2DCAD</span>`); m.appendChild(head);
    { // search commands: type part of a name or description, Enter runs the first match
      const box = h('input', { class: 'am-search', placeholder: 'Search commands', 'aria-label': 'Search commands' }); const res = h('div', { class: 'am-res' });
      const hits = () => { const t = box.value.trim().toUpperCase(); if (!t) return []; return Object.entries(P.COMMANDS).filter(([k, d]) => !k.startsWith('-') && (k.includes(t) || String(d).toUpperCase().includes(t))).sort((x, y) => (x[0].startsWith(t) ? 0 : 1) - (y[0].startsWith(t) ? 0 : 1) || x[0].length - y[0].length).slice(0, 8); };
      box.addEventListener('input', () => { res.innerHTML = ''; for (const [k, d] of hits()) { const b = h('button', { class: 'am-hit', title: String(d) }); b.textContent = `${k} — ${d}`; b.onclick = () => { closePopups(); appBtn.classList.remove('open'); runCommand(k); }; res.appendChild(b); } });
      box.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { const f = hits()[0]; if (f) { closePopups(); appBtn.classList.remove('open'); runCommand(f[0]); } } else if (e.key === 'Escape') { closePopups(); appBtn.classList.remove('open'); cmdIn.focus(); } });
      m.append(box, res); setTimeout(() => box.focus(), 0);
    }
    const C = (label, cmd, icon, hint) => ({ label, icon, hint, run: () => runCommand(cmd) });
    menuItems(m, [
      { label: 'New', icon: 'new', sub: [C('Drawing', 'NEW', 'new', 'Ctrl+N'), C('Sheet Set', 'SHEETSET')] },
      { label: 'Open', icon: 'open', sub: [C('Drawing…', 'OPEN', 'open', 'Ctrl+O'), { label: 'Drawing Read-Only…', icon: 'open', run: () => { roNext = true; fileOpen(); } }, C('Sheet Set', 'SHEETSET'), { label: 'Restore Previous Version…', run: () => runCommand('RESTOREPREVIOUS') }] },
      C('Save', 'SAVE', 'save', 'Ctrl+S'),
      { label: 'Save As', icon: 'saveas', sub: [C('Drawing…', 'SAVEAS', 'saveas', 'Ctrl+Shift+S'), C('Save Layout as Drawing…', 'EXPORTLAYOUT'), C('Write Block…', 'WBLOCK')] },
      { label: 'Import', icon: 'open', sub: [C('PDF Underlay…', 'PDFATTACH', 'PDFATTACH'), C('Other Formats…', 'IMPORT')] },
      { label: 'Export', icon: 'export', sub: [C('DWG…', 'EXPORTDWG', 'DWG'), C('DXF…', 'EXPORTDXF', 'DXF'), C('PDF…', 'EXPORTPDF', 'PDF'), C('SVG…', 'EXPORTSVG', 'SVG')] },
      { label: 'Publish', sub: [C('Publish Sheets…', 'PUBLISH'), C('eTransmit…', 'ETRANSMIT')] },
      { label: 'Print', icon: 'print', sub: [C('Plot…', 'PLOT', 'print', 'Ctrl+P'), C('Batch Plot…', 'PUBLISH'), C('Plot Preview', 'PREVIEW'), C('View Plot and Publish Details…', 'VIEWDETAILS'), C('Page Setup…', 'PAGESETUP')] },
      { label: 'Drawing Utilities', sub: [C('Drawing Properties…', 'DWGPROPS'), C('Units…', 'UNITS'), C('Audit', 'AUDIT'), C('Status', 'STATUS'), C('Purge…', 'PURGE'), C('Recover…', 'RECOVER'), C('Drawing Recovery Manager', 'DRAWINGRECOVERY')] },
      { label: 'Close', icon: 'close', sub: [C('Current Drawing', 'CLOSE', 'close'), C('All Drawings', 'CLOSEALL')] }, '-',
      { label: 'Recent Documents', icon: 'open', sub: (() => { const r = SH.recentList().slice().sort((a, b) => (b.pin ? 1 : 0) - (a.pin ? 1 : 0) || (b.time || 0) - (a.time || 0)).slice(0, Math.max(0, getVar('NFILELIST') ?? 9)); return r.length ? r.map((x) => ({ label: `${x.pin ? '● ' : ''}${x.name}`, run: () => shell.openRecent(x) })) : [{ label: 'No recent documents', disabled: true }]; })() },
      { label: 'Open Documents', sub: docTabs.filter((t) => !t.phantom).map((t) => ({ label: String(t.name || '').replace(/\.(dwg|dxf|2dcad)$/i, ''), on: docTabs.indexOf(t) === curTab && !onStart, run: () => activateTab(docTabs.indexOf(t)) })) }, '-',
      C('Options…', 'OPTIONS', 'OPTIONS'), C('Exit 2DCAD', 'QUIT'),
    ]);
    appWrap.appendChild(m); appBtn.classList.add('open');
  };
  // quick access strip
  const qat = $('#qat');
  for (const [icon, cmd, tipText] of [['new', 'NEW', 'New (Ctrl+N)'], ['open', 'OPEN', 'Open (Ctrl+O)'], ['save', 'SAVE', 'Save (Ctrl+S)'], ['saveas', 'SAVEAS', 'Save As (Ctrl+Shift+S)'],
    ['print', 'PRINT', 'Plot (Ctrl+P)'], ['undo', 'UNDO', 'Undo (Ctrl+Z)'], ['redo', 'REDO', 'Redo (Ctrl+Y)']]) {
    const b = h('button', { class: 'qb', title: `${tipText} — ${cmd}` }, ICONS[icon]);
    b.addEventListener('click', () => { runCommand(cmd); cmdIn.focus(); });
    ribbonIndex.set(`QAT/${cmd}`, b);
    qat.appendChild(b);
    if (cmd === 'UNDO' || cmd === 'REDO') { // the drop-down list of the steps to undo / redo, newest first
      const dd = h('button', { class: 'qb qdd', title: cmd === 'UNDO' ? 'Undo list' : 'Redo list' }, ICONS.chevDown || '▾');
      dd.addEventListener('click', () => { const stk = cmd === 'UNDO' ? undoStack : redoStack; const r = dd.getBoundingClientRect(); const items = stk.slice(-20).reverse().map((rec, i) => ({ label: `${rec.label || 'Edit'}`, run: () => { for (let k = 0; k <= i; k++) (cmd === 'UNDO' ? undo : redo)(); } }));
        popupMenu(r.left - 60, r.bottom + 2, items.length ? items : [{ label: cmd === 'UNDO' ? 'Nothing to undo' : 'Nothing to redo', disabled: true }], cmd === 'UNDO' ? 'Undo' : 'Redo'); });
      qat.appendChild(dd);
    }
  }
  $('#helpBtn').innerHTML = ICONS.help; $('#helpBtn').onclick = () => toggleHelp();
  // ribbon
  ribbonApi = buildRibbon($('#ribbonTabs'), $('#ribbonBody'), {
    h, icon: (k) => ICONS[k] || LOCAL_ICONS[k] || ICONS.LINE, tip: toolTip, fire: fireTool, widget: buildWidget,
    register: (k, el) => { if (!ribbonIndex.has(k)) ribbonIndex.set(k, el); },
    menu: (anchor, items) => { const r = anchor.getBoundingClientRect(); popupMenu(r.left, r.bottom + 2, items); },
    onTab: (name, fromClick) => { if (fromClick && ribbonMin) $('#ribbon').classList.add('peek'); if (fromClick) cmdIn.focus(); },
    onTabDbl: () => setRibbonMin(ribbonState ? 0 : ribbonLastMin),
  });
  // move the minimize button after the tabs
  const tabs = $('#ribbonTabs'); const sp = h('span', { class: 'rb-spacer' }); tabs.appendChild(sp); tabs.appendChild($('#ribbonToggle'));
  $('#ribbonToggle').onclick = () => setRibbonMin((ribbonState + 1) % 4);
  let startMin = 0; try { const v = window.localStorage.getItem('2dcad.ribbonMin'); startMin = v === '1' ? 3 : Math.max(0, RB_STATES.indexOf(v || '')); } catch { /* */ }
  setRibbonMin(startMin);
  // minimized to panel buttons / titles: each panel shows its collapsed button, which pops the panel (the ribbon's own collapsed mode)
  document.addEventListener('pointerdown', (e) => { if (e.target && e.target.closest && !e.target.closest('#ribbon') && !e.target.closest('.popwrap')) unpeekRibbon(); });
  // palettes, layers
  setupPalettes();
  // model / layout tabs
  refreshTabs();
  // status row: model / layout tabs on the left, status icons on the right (customize menu at the end)
  const lmb = $('#layoutMenuBtn'); lmb.innerHTML = ICONS.menu;
  lmb.onclick = () => { const r = lmb.getBoundingClientRect(); popupMenu(r.left, r.top - 30 - 26 * ((doc.layouts || []).length + 4), [
    { label: 'Model', on: !curLayout(), run: () => setSpace('model') }, ...(doc.layouts || []).map((L) => ({ label: L.name, on: curLayout() === L, run: () => setSpace(L.name) })),
    '-', { label: 'New Layout', icon: 'LAYOUTNEW', run: () => { const n = newLayoutNamed(); if (n) setSpace(n); } }, { label: 'Plot All Layouts…', icon: 'PUBLISH', run: () => runCommand('PUBLISH') }], 'Layouts'); };
  buildStatus();
  refreshChips();
  $('#cmdIcon').innerHTML = ICONS.CMDLINE;
  shell = SH.install({ readOnlyNext: () => { roNext = true; }, histLines: () => getVar('CMDHISTLINES') ?? 3, echo: (t) => echo(t),
    h, ICONS, LOGO, tabs: () => docTabs.filter((t) => !t.phantom), current: () => (onStart ? -1 : curTab), last: () => lastTab, activate: (i) => activateTab(i), close: (i) => closeTab(i), tabPreview: (i, el, on) => app16h && app16h.tabPreview(i, el, on),
    newDrawing: () => runCommand('NEW'), newFromTemplate: (t) => newFromTemplate(t), openFile: () => fileOpen(), loadFile: (f, hd) => loadFile(f, hd), popupMenu: (x, y, items, title) => popupMenu(x, y, items, title),
    runCommand: (n) => { if (onStart) activateTab(lastTab); runCommand(n); }, runZoom: (kw) => { if (run) cancelCommand(true); scripted('ZOOM', [kw]); }, zoomBy: (f) => zoomBy(f),
    suggest: (t) => P.suggestCommands(t, 10), commands: () => Object.entries(P.COMMANDS), labels: () => ribbonLabels(),
    focusCmd: () => cmdIn.focus(), histEl, cmdDock: $('#cmdDock'), resize: () => resize(), toggleCmdLine: (on) => toggleCmdLine(on), toggleHistory: () => toggleHistory(),
  });
  shell.renderTabs(); tabSig = tabSignature();
  $('#canvasWrap').appendChild(dynEl); for (const el of dimIn) $('#canvasWrap').appendChild(el);
  $('#cmdRow').appendChild(acEl);
  try { const l = h('link', { rel: 'stylesheet', href: 'interact.css' }); (document.head || document.body).appendChild(l); } catch { /* */ }
}
// ------------------------------------------------------------------ status bar
const STATUS_ITEMS = [
  ['coords', 'Coordinates', false], ['model', 'Model Space', true], ['grid', 'Grid', true], ['snap', 'Snap Mode', true],
  ['infer', 'Infer Constraints', false], ['dyn', 'Dynamic Input', false], ['ortho', 'Ortho Mode', true], ['polar', 'Polar Tracking', true],
  ['iso', 'Isometric Drafting', true], ['otrack', 'Object Snap Tracking', true], ['osnap', 'Object Snap', true], ['lwt', 'LineWeight', false],
  ['transp', 'Transparency', false], ['selcycle', 'Selection Cycling', false],
  ['annovis', 'Annotation Visibility', true], ['annoauto', 'AutoScale', true], ['anno', 'Annotation Scale', true], ['workspace', 'Workspace Switching', true],
  ['annomon', 'Annotation Monitor', true], ['units', 'Units', false], ['qprops', 'Quick Properties', false], ['lockui', 'Lock UI', true],
  ['isolate', 'Isolate Objects', true], ['hwaccel', 'Graphics Performance', true], ['clean', 'Clean Screen', true],
];
const ICON_OF = { grid: 'GRID', snap: 'SNAP', ortho: 'ORTHO', polar: 'POLAR', iso: 'ISO', otrack: 'OTRACK', osnap: 'OSNAP', lwt: 'LWT', dyn: 'DYN', transp: 'TRANSP', selcycle: 'SELCYCLE' };
const EXTRA_CHIPS = {
  transp: 'Show transparency — TRANSPARENCYDISPLAY', selcycle: 'Selection cycling: list overlapping objects when you click (Ctrl+W)',
};
function statusShown() {
  const o = {}; for (const [k, , d] of STATUS_ITEMS) o[k] = d;
  try { const sv = JSON.parse(window.localStorage.getItem('2dcad.status') || 'null'); if (sv) for (const k in o) if (typeof sv[k] === 'boolean') o[k] = sv[k]; } catch { /* */ }
  return o;
}
const isoHidden = new Set(); // ISOLATEOBJECTS / HIDEOBJECTS: screen only
function setIsolation(ids, mode) {
  isoHidden.clear();
  if (mode === 'isolate') { const keep = new Set(ids); for (const e of doc.ents) if (!keep.has(e.id)) isoHidden.add(e.id); }
  else if (mode === 'hide') for (const id of ids) isoHidden.add(id);
  RENDER.hidden = isoHidden.size ? isoHidden : null;
  for (const id of [...sel]) if (isoHidden.has(id)) sel.delete(id);
  refreshChips(); scheduleDraw(true); schedulePanels();
}
let lunits = 'decimal';
try { const u = window.localStorage.getItem('2dcad.lunits'); if (AN.UNITS.includes(u)) lunits = u; } catch { /* */ }
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
function buildStatus() {
  const chips = $('#status .chips'); clearEl(chips); chipEls.length = 0;
  const shown = statusShown();
  const coords = $('#coords'); if (coords) coords.hidden = !shown.coords;
  const add = (el) => { chips.appendChild(el); return el; };
  const chip = (k, title, icon, onClick, disabled) => {
    const b = h('button', { class: 'chip', 'data-t': k, title, 'aria-label': title }, ICONS[icon] || icon);
    if (disabled) { b.disabled = true; b.setAttribute('aria-disabled', 'true'); } else if (onClick) b.addEventListener('click', () => { onClick(b); cmdIn.focus(); });
    return add(b);
  };
  const defs = new Map(CHIP_DEFS.map((d) => [d[0], d]));
  for (const [k] of STATUS_ITEMS) {
    if (!shown[k] || k === 'coords') continue;
    if (k === 'model') {
      const model = h('button', { class: 'chip label model', title: 'Drawing in model space' }); model.textContent = 'MODEL';
      add(model); buildSpaceStatus(chips, model); continue;
    }
    if (defs.has(k) || EXTRA_CHIPS[k]) {
      const d = defs.get(k);
      const b = chip(k, d ? d[2] : EXTRA_CHIPS[k], ICON_OF[k], () => setToggle(k));
      b.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (k === 'polar') { polarMenu(b); }
        else if (k === 'iso') { const r = b.getBoundingClientRect(); popupMenu(r.left, r.top - 120, [...ISO.PLANES.map((pl) => ({ label: `Isoplane ${ISO.PLANE_LABEL[pl]}`, on: toggles.iso && settings.isoplane === pl, run: () => setIsoplane(pl, true) })), '-', { label: 'Orthographic', on: !toggles.iso, run: () => setToggle('iso', false) }]); }
        else if (k === 'osnap') { const r = b.getBoundingClientRect(); if (e.shiftKey && pending && ['point', 'dist', 'angle'].includes(pending.kind)) snapMenu(r.left, r.top - 330); else app14.osnapMenu(r.left, r.top - 26 * 16 - 20); }
        else if (['grid', 'snap', 'otrack', 'dyn', 'ortho', 'selcycle'].includes(k)) { const r = b.getBoundingClientRect(); const tab = { grid: 'snap', snap: 'snap', otrack: 'osnap', dyn: 'dyn', ortho: 'polar', selcycle: 'cycle' }[k]; popupMenu(r.left, r.top - 80, [{ label: `${d ? d[1] : k} ${chipOn(k) ? 'off' : 'on'}`, run: () => setToggle(k) }, '-', { label: `${{ grid: 'Grid', snap: 'Snap', otrack: 'Object Snap Tracking', dyn: 'Dynamic Input', ortho: 'Drafting', selcycle: 'Selection Cycling' }[k]} Settings…`, run: () => app14.draftingDialog(tab) }]); }
      });
      if (k === 'polar' || k === 'iso') { // Polar and Isometric Drafting have their menus on an arrow (right-click still works)
        const ar = h('button', { class: 'chip arrow', title: k === 'polar' ? 'Polar tracking angles' : 'Isometric planes', 'aria-label': k === 'polar' ? 'Polar tracking angles' : 'Isometric planes' }, ICONS.chevDown || '▾'); ar.style.cssText = 'min-width:14px;width:14px;padding:0';
        ar.addEventListener('click', () => { if (typeof b.dispatchEvent === 'function' && typeof MouseEvent === 'function') b.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 0, clientY: 0 })); });
        add(ar);
      }
      if (k === 'snap') { // Snap: Polar Snap / Grid Snap / Snap Settings (the grid has no arrow)
        const ar = h('button', { class: 'chip arrow', title: k === 'snap' ? 'Snap mode options' : 'Grid options', 'aria-label': k === 'snap' ? 'Snap mode options' : 'Grid options' }, ICONS.chevDown || '▾'); ar.style.cssText = 'min-width:14px;width:14px;padding:0';
        ar.addEventListener('click', () => { const r = ar.getBoundingClientRect(); popupMenu(r.left - 20, r.top - (k === 'snap' ? 100 : 50), k === 'snap'
          ? [{ label: 'Polar Snap', on: getVar('SNAPTYPE') === 1, run: () => { setVar('SNAPTYPE', 1); if (!toggles.snap) setToggle('snap'); } }, { label: 'Grid Snap', on: getVar('SNAPTYPE') !== 1, run: () => { setVar('SNAPTYPE', 0); if (!toggles.snap) setToggle('snap'); } }, '-', { label: 'Snap Settings…', run: () => app14.draftingDialog('snap') }]
          : [{ label: 'Grid Settings…', run: () => app14.draftingDialog('snap') }]); });
        add(ar);
      }
      if (k === 'osnap') { const ar = h('button', { class: 'chip arrow', title: 'Running object snaps', 'aria-label': 'Running object snaps' }, ICONS.chevDown || '▾'); ar.style.cssText = 'min-width:14px;width:14px;padding:0'; ar.addEventListener('click', () => { const r = ar.getBoundingClientRect(); app14.osnapMenu(r.left - 20, r.top - 26 * 16 - 20); }); add(ar); }
      chipEls.push(b); continue;
    }
    if (k === 'infer') chip(k, 'Infer constraints while drawing — CONSTRAINTINFER (Ctrl+Shift+I)', 'INFER', () => setToggle('infer'));
    else if (k === 'workspace') chip(k, 'Workspace switching (one workspace: Drafting & Annotation)', 'WORKSPACE', null, true);
    else if (k === 'qprops') { const b = chip(k, 'Quick Properties: show a properties panel by the cursor when objects are selected (QPMODE)', 'QPROPS', () => { setVar('QPMODE', getVar('QPMODE') > 0 ? -1 : 1); refreshChips(); if (app14) app14.quickProps(); }); chipEls.push(b); }
    else if (k === 'annovis') { const b = chip(k, 'Annotation visibility: show annotative objects of every scale (ANNOALLVISIBLE)', 'ANNO', () => { setVar('ANNOALLVISIBLE', getVar('ANNOALLVISIBLE') === 0 ? 1 : 0); if (app16h) app16h.syncRender(); refreshChips(); scheduleDraw(true); }); chipEls.push(b); }
    else if (k === 'annoauto') { const b = chip(k, 'Add scales to annotative objects when the annotation scale changes (ANNOAUTOSCALE)', 'SCALE', () => { const v = getVar('ANNOAUTOSCALE'); setVar('ANNOAUTOSCALE', -v || 4); refreshChips(); }); chipEls.push(b); }
    else if (k === 'annomon') { const b = chip(k, 'Annotation monitor: flag dimensions that lost their objects (ANNOMONITOR)', 'ANNOMON', () => { const v = getVar('ANNOMONITOR'); setVar('ANNOMONITOR', v > 0 ? -2 : 2); refreshChips(); scheduleDraw(true); }); chipEls.push(b); }
    else if (k === 'hwaccel') chip(k, 'Hardware acceleration (handled by the browser)', 'HWACCEL', null, true);
    else if (k === 'anno') {
      const b = chip(k, 'Annotation scale of the current view', '', (el) => {
        const r = el.getBoundingClientRect();
        popupMenu(r.left, r.top - 26 * 14, LY.STD_SCALES.slice(0, 13).map(([n]) => ({ label: n, on: (doc.cannoscale || '1:1') === n, run: () => { if (app16h) app16h.setAnnoScale(n); else { doc.cannoscale = n; if (n === '1:1') delete doc.cannoscale; } dirty = true; updateTitle(); refreshChips(); } })), 'Annotation scale');
      });
      b.classList.add('txt'); b.innerHTML = `${ICONS.ANNO}<span class="cv"></span>`; chipEls.push(b);
    } else if (k === 'units') {
      const b = chip(k, 'Drawing units for the coordinate display', '', (el) => {
        const r = el.getBoundingClientRect();
        const cu = X14.unitsOf(doc);
        popupMenu(r.left, r.top - 26 * 8, [...Object.entries(X14.LUNITS_NAMES).map(([n, label]) => ({ label, on: cu.lunits === +n, run: () => { doc.units = { ...X14.unitsOf(doc), lunits: +n }; unitsChanged(); } })), '-', { label: 'Units…', run: () => runCommand('UNITS') }], 'Units');
      });
      b.classList.add('txt'); b.innerHTML = '<span class="cv"></span>'; chipEls.push(b);
    } else if (k === 'isolate') {
      const b = chip(k, 'Isolate objects: show only some objects for a while', 'ISOLATE', (el) => {
        const r = el.getBoundingClientRect();
        popupMenu(r.left, r.top - 110, [{ label: 'Isolate Objects', run: () => runCommand('ISOLATEOBJECTS') }, { label: 'Hide Objects', run: () => runCommand('HIDEOBJECTS') }, { label: 'End Object Isolation', disabled: !isoHidden.size, run: () => runCommand('UNISOLATEOBJECTS') }], 'Isolate');
      });
      chipEls.push(b);
    } else if (k === 'clean') { const b = chip(k, 'Clean screen: hide the ribbon and palettes (Ctrl+0)', 'CLEAN', () => cleanScreen()); chipEls.push(b); }
    else if (k === 'lockui') { const b = chip(k, 'Lock UI: keep palettes where they are (LOCKUI)', 'VPLOCK', () => { app17h.lockUI(); refreshChips(); }); chipEls.push(b); }
  }
  const cust = h('button', { class: 'chip', title: 'Customize the status bar', 'aria-label': 'Customize' }, ICONS.menu);
  cust.addEventListener('click', () => {
    const r = cust.getBoundingClientRect(), cur = statusShown();
    popupMenu(Math.max(4, r.right - 230), Math.max(4, r.top - 26 * STATUS_ITEMS.length - 30), STATUS_ITEMS.map(([k, label]) => ({ label, on: cur[k], run: () => {
      cur[k] = !cur[k]; try { window.localStorage.setItem('2dcad.status', JSON.stringify(cur)); } catch { /* */ } buildStatus(); refreshChips(); refreshStatusSpace();
    } })), 'Customization');
  });
  add(cust);
}
function cleanScreen(force) {
  const on = force ?? !document.body.classList.contains('clean');
  document.body.classList.toggle('clean', on);
  echo(on ? 'Clean screen on (Ctrl+0 to bring the ribbon and palettes back).' : 'Clean screen off.');
  refreshChips(); resize(); if (ribbonApi && ribbonApi.fit) ribbonApi.fit();
}
/** Every ribbon tool by its label, for the search box in the title row. */
let ribLabels = null;
function ribbonLabels() {
  if (ribLabels) return ribLabels;
  ribLabels = [];
  const walk = (it) => { if (!it) return; if (it.split) it.items.forEach(walk); else if (it.row) it.row.forEach(walk); else if (it.cmd && it.label) ribLabels.push({ label: it.sub ? `${it.label}, ${it.sub}` : it.label, cmd: it.kw ? it.cmd : it.cmd, desc: P.COMMANDS[it.cmd] || '' }); };
  for (const t of RIBBON) for (const p of t.panels) for (const c of [...p.cols, ...(p.more || [])]) { if (c.big) walk(c.big); else for (const x of c.stack) walk(x); }
  return ribLabels;
}
function markActiveTool() {
  for (const b of ribbonIndex.values()) if (b.classList && b.dataset && b.classList.contains('active')) b.classList.remove('active'); // the ribbon keeps no running-command highlight
  const ic = $('#cmdIcon'); if (ic) ic.innerHTML = run && !run.grip && ICONS[run.name] ? ICONS[run.name] : ICONS.CMDLINE;
}

// ------------------------------------------------------------------ layouts (paper space), viewports
// doc.activeSpace is 'model' or a layout name. In a layout, paper space is edited with that layout's
// entities swapped into doc.ents (layout.js swapIn); with a viewport active (doc.activeVp) the model is
// edited through it and `view` is the viewport's model view in the screen frame of `paperView`.
/** Empty an element (also the test harness's array-backed stand-ins). */
function clearEl(el) { el.innerHTML = ''; if (Array.isArray(el.childNodes)) el.childNodes.splice(0); }
function tbPref() { try { return window.localStorage.getItem('2dcad.titleBlock') !== '0'; } catch { return true; } }
const curLayout = () => (doc.activeSpace && doc.activeSpace !== 'model' ? LY.findLayout(doc, doc.activeSpace) : null);
const activeVp = () => { const L = curLayout(); return L && doc.activeVp ? (L.viewports || []).find((v) => v.id === doc.activeVp) || null : null; };
const inPaper = () => !!curLayout() && !mspace;
const layEnts = (lay) => LY.paperEnts(doc, lay);
function captureView() { const src = mspace ? paperView : view; viewStore[curKey] = { cx: src.cx, cy: src.cy, scale: src.scale }; }
function fitPaperView(v, lay) { const [W, H] = LY.paperDims(lay.paper); fitClear(v, [-W * 0.04, -H * 0.04, W * 1.04, H * 1.04], 0.03); }
function refreshComposite() { const vp = activeVp(); if (!vp) return; const v = vpView(paperView, vp); view.cx = v.cx; view.cy = v.cy; view.scale = v.scale; }
/** Point the views at the space the doc says is current (after a switch, an undo or a load). */
function applyViewForDoc() {
  const lay = curLayout(), vp = activeVp();
  const key = lay ? `L:${lay.name}` : 'model';
  paperView.w = fullW; paperView.h = fullH; paperView.dpr = view.dpr;
  const target = vp ? paperView : view;
  const st = viewStore[key];
  if (key !== curKey || vp || (!vp && mspace)) {
    if (st) { target.cx = st.cx; target.cy = st.cy; target.scale = st.scale; }
    else if (lay) fitPaperView(target, lay);
  }
  curKey = key; mspace = !!vp;
  if (vp) refreshComposite();
}
/** Keep the active viewport (or, when it is locked, the paper view) in step with pans and zooms of `view`. */
function syncVpFromView() {
  if (!mspace) return;
  const vp = activeVp(); if (!vp) return;
  const pcx = vp.x + vp.w / 2, pcy = vp.y + vp.h / 2;
  if (vp.locked) {
    paperView.scale = view.scale / vp.scale;
    paperView.cx = pcx + (view.cx - vp.cx) * vp.scale; paperView.cy = pcy + (view.cy - vp.cy) * vp.scale;
  } else {
    const s = view.scale / paperView.scale;
    if (!(s > 0) || !isFinite(s)) return;
    const ncx = view.cx - (paperView.cx - pcx) / s, ncy = view.cy - (paperView.cy - pcy) / s;
    if (Math.abs(s - vp.scale) > vp.scale * 1e-12 || Math.abs(ncx - vp.cx) > 1e-9 || Math.abs(ncy - vp.cy) > 1e-9) { vp.scale = s; vp.cx = ncx; vp.cy = ncy; refreshStatusSpace(); }
  }
}
/** Change space: fn edits the doc (swap in/out, activeSpace, activeVp). */
function switchSpace(fn, { keepRun = false } = {}) {
  if (run && !keepRun) cancelCommand(true);
  syncVpFromView();
  captureView();
  sel.clear(); hoverId = null; hoverGrip = null; selVp = null; vpDrag = null; acquired = [];
  fn();
  resetGeom();
  applyViewForDoc(); layoutTiles(); reindex();
  refreshTabs(); refreshStatusSpace(); scheduleDraw(true); schedulePanels();
}
let lastLayoutName = null;
function setSpace(name, opts) {
  const lay = name && String(name).toLowerCase() !== 'model' ? LY.findLayout(doc, name) : null;
  if (name && String(name).toLowerCase() !== 'model' && !lay) { echo(`No layout named "${name}".`, 'err'); return false; }
  const target = lay ? lay.name : 'model';
  if (doc._bedit && target !== 'model') { echo('Close the block editor first (BCLOSE).', 'err'); return false; }
  if (target === (doc.activeSpace || 'model') && !mspace) return true;
  if (lay) { lastLayoutName = lay.name; if (lay.viewports && lay.viewports.some((v) => v.auto)) { LY.autoFitLayout(lay, modelBBox()); queueFields(); } }
  prevSpaceName = doc.activeSpace && doc.activeSpace !== 'model' ? doc.activeSpace : 'Model'; selLayouts = [];
  switchSpace(() => { LY.swapOut(doc); delete doc.activeVp; doc.activeSpace = target; if (lay) LY.swapIn(doc, lay.name); }, opts);
  if (lay && !regenSeen.has(lay)) { regenSeen.add(lay); echo('Regenerating layout.'); } // the first visit only, then the cached view
  return true;
}
function enterVp(id, opts) {
  const lay = curLayout(); if (!lay) return false;
  const vp = lay.viewports.find((v) => v.id === id);
  if (!vp || vp.on === false) return false;
  if (mspace && doc.activeVp === id) return true;
  switchSpace(() => { LY.swapOut(doc); doc.activeVp = id; lay.lastVp = id; }, opts);
  return true;
}
function exitVp(opts) {
  const lay = curLayout(); if (!lay || !mspace) return;
  switchSpace(() => { delete doc.activeVp; LY.swapIn(doc, lay.name); }, opts);
}
const vpAt = (p) => { const lay = curLayout(); if (!lay) return null; const l = (lay.viewports || []).filter((v) => v.on !== false && LY.vpContains(v, p)); return l[l.length - 1] || null; };
const paperPt = () => (mspace ? paperView.s2w(cursorS[0], cursorS[1]) : cursorW);
/** The viewport the status-bar scale and lock apply to. */
function targetVp() {
  const lay = curLayout(); if (!lay) return null;
  const vps = lay.viewports || [];
  return activeVp() || vps.find((v) => v.id === selVp) || vps.find((v) => v.id === lay.lastVp) || (vps.length === 1 ? vps[0] : null);
}
function setVpScale(vp, s) {
  if (!vp || !(s > 0)) return;
  pushUndo(); vp.scale = s; dirty = true; updateTitle();
  if (mspace && activeVp() === vp) refreshComposite();
  refreshStatusSpace(); scheduleDraw(true); schedulePanels();

}
function setVpLock(vp, on) {
  if (!vp) return;
  pushUndo(); vp.locked = on ?? !vp.locked; dirty = true; updateTitle();
  refreshStatusSpace(); scheduleDraw(true); schedulePanels();
  echo(`Viewport display ${vp.locked ? 'locked' : 'unlocked'}.`);
}
function deleteVp(id) {
  const lay = curLayout(); if (!lay) return;
  pushUndo(); lay.viewports = lay.viewports.filter((v) => v.id !== id);
  if (doc.activeVp === id) exitVp({ keepRun: true });
  selVp = null; dirty = true; updateTitle(); scheduleDraw(true); schedulePanels(); echo('Viewport erased.');
}
function modelBBox() {
  let bb = null;
  for (const e of LY.modelEnts(doc)) { if (!isVisible(doc, e)) continue; const b = bboxOf(e); if (b) bb = bb ? [Math.min(bb[0], b[0]), Math.min(bb[1], b[1]), Math.max(bb[2], b[2]), Math.max(bb[3], b[3])] : b.slice(); }
  return bb;
}
function vpGripAt(sx, sy) {
  const lay = curLayout(); if (!lay || !selVp || mspace) return null;
  const vp = lay.viewports.find((v) => v.id === selVp); if (!vp) return null;
  const [x, y, w, h] = vpScreenRect(view, vp);
  const cs = [[x, y + h, 'll'], [x + w, y + h, 'lr'], [x, y, 'ul'], [x + w, y, 'ur']];
  for (const [gx, gy, k] of cs) if (Math.abs(sx - gx) <= 6 && Math.abs(sy - gy) <= 6) return { vp, corner: k };
  return null;
}
function vpBorderHit(p) {
  const lay = curLayout(); if (!lay || mspace) return null;
  const tol = PICK_PX / view.scale;
  const l = (lay.viewports || []).filter((v) => LY.vpBorderDist(v, p) <= tol);
  return l[l.length - 1] || null;
}

// ---- tabs and status bar
function refreshTabs() {
  const lt = $('#layoutTabs'); if (!lt) return;
  clearEl(lt);
  const cur = doc.activeSpace || 'model';
  const mk = (name, isModel) => {
    const on = isModel ? cur === 'model' : cur === name;
    const b = h('button', { class: `lt-tab${on ? ' on' : ''}`, role: 'tab', 'aria-selected': on ? 'true' : 'false', title: isModel ? 'Model space' : `${name} (paper space). Right-click for layout options; double-click to rename` });
    b.textContent = name; if (!isModel) b.setAttribute('data-layout', name);
    b.addEventListener('click', () => { setSpace(isModel ? 'model' : name); cmdIn.focus(); });
    b.addEventListener('contextmenu', (e) => { e.preventDefault(); tabMenu(e.clientX, e.clientY, isModel ? null : name); });
    if (!isModel) b.addEventListener('dblclick', () => scripted('LAYOUT', ['Rename', name]));
    lt.appendChild(b);
  };
  mk('Model', true);
  for (const L of doc.layouts || []) mk(L.name, false);
  const add = h('button', { class: 'lt-tab lt-add', title: 'New layout' }, ICONS.plus || '+');
  add.addEventListener('click', () => { const n = newLayoutNamed(); if (n) setSpace(n); cmdIn.focus(); });
  lt.appendChild(add);
  if (ribbonApi && ribbonApi.setTabVisible) ribbonApi.setTabVisible('Layout', cur !== 'model');
}
let selLayouts = [], prevSpaceName = null;
function renderLayoutTabsSel() { for (const b of document.querySelectorAll('#layoutTabs [data-layout]')) b.classList.toggle('msel', selLayouts.includes(b.getAttribute('data-layout'))); }
function tabMenu(x, y, name) {
  const lays = doc.layouts || [];
  const i = name ? lays.findIndex((l) => l.name === name) : -1;
  const items = [
    { label: 'New Layout', icon: 'LAYOUTNEW', run: () => { const n = newLayoutNamed(); if (n) toast(`Layout "${n}" added.`); } },
  ];
  if (name) {
    items.push(
      { label: 'Copy Layout', run: () => scripted('LAYOUT', ['Copy', name, '']) },
      { label: 'Delete', disabled: lays.length <= 1, run: () => { if (confirm(`Delete layout "${name}"? Its paper space objects and viewports go with it.`)) scripted('LAYOUT', ['Delete', name]); } },
      { label: 'Rename', run: () => scripted('LAYOUT', ['Rename', name]) },
      { label: 'Move', sub: [{ label: 'Move Left', disabled: i <= 0, run: () => moveLayout(name, -1) }, { label: 'Move Right', disabled: i >= lays.length - 1, run: () => moveLayout(name, 1) }] },
      '-', { label: 'Plot…', icon: 'print', run: () => { setSpace(name); runCommand('PLOT'); } });
  }
  const above = document.body.classList.contains('laytabs-above');
  items.splice(1, 0, { label: 'From Template…', run: () => runCommand('LAYOUTTEMPLATE') });
  items.push('-', { label: 'Select All Layouts', run: () => { selLayouts = lays.map((l) => l.name); renderLayoutTabsSel(); toast(`${lays.length} layouts selected.`); } },
    { label: 'Activate Previous Layout', disabled: !prevSpaceName, run: () => setSpace(prevSpaceName) }, { label: 'Activate Model Tab', run: () => setSpace('Model') },
    '-', { label: 'Page Setup Manager…', icon: 'PAGESETUP', run: () => runCommand('PAGESETUP') }, { label: 'Plot All Layouts…', icon: 'PUBLISH', run: () => runCommand('PUBLISH') },
    { label: 'Import Layout as Sheet…', run: () => runCommand('IMPORTLAYOUTSHEET') }, ...(name ? [{ label: 'Export Layout to Model…', run: () => { setSpace(name); runCommand('EXPORTLAYOUT'); } }] : []),
    '-', { label: above ? 'Dock Inline with Status Bar' : 'Dock Above Status Bar', run: () => { document.body.classList.toggle('laytabs-above', !above); try { setVar('STATUSBARLAYOUTTABS', above ? 1 : 0); } catch { /* */ } resize(); } },
    { label: 'Hide Layout and Model Tabs', run: () => { document.body.classList.add('laytabs-hidden'); toast('Layout and model tabs hidden: the MODEL / PAPER button on the status bar switches, right-click it to show them again.'); resize(); } },
    { label: 'Title Block on New Layouts', on: tbPref(), run: () => { try { window.localStorage.setItem('2dcad.titleBlock', tbPref() ? '0' : '1'); } catch { /* */ } toast(`Title block on new layouts ${tbPref() ? 'on' : 'off'}.`); } });
  popupMenu(x, y - 20, items, name || 'Model');
}
function newLayoutNamed(name) {
  const n = name || LY.uniqueLayoutName(doc);
  if (LY.findLayout(doc, n)) { echo(`A layout named "${n}" already exists.`, 'err'); return null; }
  pushUndo();
  const ref = curLayout() || (doc.layouts || [])[0];
  doc.layouts = [...(doc.layouts || []), LY.newLayout(n, { size: ref ? ref.paper.size : 'A3', landscape: ref ? ref.paper.landscape : true, titleBlock: tbPref(), extents: modelBBox() })];
  dirty = true; updateTitle(); refreshTabs();
  try { if (window.localStorage.getItem('2dcad.psetupNew') === '1') setTimeout(() => { setSpace(n); runCommand('PAGESETUP'); }, 0); } catch { /* */ } // Page Setup Manager: "Display when creating a new layout"
  return n;
}
function moveLayout(name, d) {
  const lays = doc.layouts || []; const i = lays.findIndex((l) => l.name === name); const j = i + d;
  if (i < 0 || j < 0 || j >= lays.length) return;
  pushUndo(); const a = lays.slice(); [a[i], a[j]] = [a[j], a[i]]; doc.layouts = a; dirty = true; updateTitle(); refreshTabs();
}
/** Run a command and answer its first prompts, as if typed. */
function scripted(cmd, answers) {
  runCommand(cmd);
  const want = run;
  let i = 0, tries = 0;
  const step = () => {
    if (!run || run !== want || i >= answers.length || tries++ > 200) return;
    if (pending) submitInput(answers[i++]);
    setTimeout(step, 0);
  };
  Promise.resolve().then(step);
}

let spaceEls = null;
// VPCONTROL 1: the viewport label menu at the top left of model space ([-][Top][2D Wireframe])
let vpCtlEl = null;
function refreshVpCtl() {
  if (!vpCtlEl && wrap && typeof wrap.appendChild === 'function') {
    vpCtlEl = h('div', { id: 'vpCtl', class: 'vpctl' });
    const part = (t, items) => { const b = h('span', { class: 'vpc-part', role: 'button' }); b.textContent = `[${t}]`; b.onclick = (ev) => { const r = b.getBoundingClientRect(); popupMenu(r.left, r.bottom + 2, items(), ev && ev.target ? undefined : undefined); }; return b; };
    vpCtlEl.append(
      part('-', () => [{ label: 'Maximize Viewport', disabled: !tiles, run: () => runCommand('VPMAX') }, { label: 'Viewport Configuration List…', run: () => runCommand('VPORTS') }, '-',
        { label: 'Navigation Bar', on: (getVar('NAVBARDISPLAY') ?? 1) !== 0, run: () => { setVar('NAVBARDISPLAY', (getVar('NAVBARDISPLAY') ?? 1) ? 0 : 1); refreshVpCtl(); } },
        { label: 'Viewport Controls', on: true, run: () => { setVar('VPCONTROL', 0); refreshVpCtl(); } }]),
      part('Top', () => [{ label: 'Top', on: true, run: () => {} }, '-', { label: 'View Manager…', run: () => runCommand('VIEW') }]),
      part('2D Wireframe', () => [{ label: '2D Wireframe', on: true, run: () => {} }]),
    );
    wrap.appendChild(vpCtlEl);
  }
  if (vpCtlEl) vpCtlEl.hidden = !!curLayout() || getVar('VPCONTROL') === 0 || onStart;
  const nb = $('#navBar'); if (nb) nb.hidden = getVar('NAVBARDISPLAY') === 0;
}
function refreshStatusSpace() {
  if (!spaceEls) return;
  const lay = curLayout();
  spaceEls.model.textContent = !lay ? 'MODEL' : mspace ? 'MODEL' : 'PAPER';
  spaceEls.model.title = !lay ? 'Drawing in model space' : mspace ? 'Working in model space through a viewport. Click for paper space (PSPACE)' : 'Working on the paper. Click to work in a viewport (MSPACE)';
  const vp = targetVp();
  spaceEls.wrap.hidden = !lay;
  refreshVpCtl();
  { const vps = lay ? lay.viewports || [] : []; const shown = !!(activeVp() || (selVp && vps.find((v) => v.id === selVp))); // the scale list shows only for a selected or active viewport
    spaceEls.scale.hidden = !shown; spaceEls.lock.hidden = !shown; }
  spaceEls.scale.disabled = !vp; spaceEls.lock.disabled = !vp;
  const s = vp ? vp.scale : null;
  const sel = spaceEls.scale;
  clearEl(sel);
  const lbl = s ? LY.scaleLabel(s) : '—';
  let found = false;
  for (const [n] of LY.STD_SCALES) { const o = h('option', { value: n }); o.textContent = n; if (n === lbl) { o.selected = true; found = true; } sel.appendChild(o); }
  if (!found) { const o = h('option', { value: lbl }); o.textContent = s ? lbl : 'No viewport'; o.selected = true; sel.appendChild(o); }
  const c = h('option', { value: '__custom' }); c.textContent = 'Custom…'; sel.appendChild(c);
  const fitO = h('option', { value: '__fit' }); fitO.textContent = 'Scale to fit'; sel.appendChild(fitO);
  sel.value = lbl;
  spaceEls.lock.classList.toggle('on', !!(vp && vp.locked));
  spaceEls.lock.title = vp ? (vp.locked ? 'Viewport display locked: zooming pans the paper. Click to unlock' : 'Viewport display unlocked. Click to lock its scale and view') : 'Lock the viewport display';
}
function customScaleDialog(vp) {
  const c = openDialog(`<div class="card-head"><span>Custom viewport scale</span><button class="mini" data-x>×</button></div>
    <div class="row2"><label>Paper units (mm) <input id="csP" type="number" step="any" min="0" value="1" style="width:90px"></label>
    <label>= drawing units <input id="csU" type="number" step="any" min="0" value="${P.fmt(1 / vp.scale, 6)}" style="width:90px"></label></div>
    <div class="row"><button class="btn" data-x>Cancel</button><button class="btn primary" id="csGo">OK</button></div>`);
  c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = () => { closeDialog(); refreshStatusSpace(); }));
  c.querySelector('#csGo').onclick = () => { const p = parseFloat(c.querySelector('#csP').value), u = parseFloat(c.querySelector('#csU').value); closeDialog(); if (p > 0 && u > 0) setVpScale(vp, p / u); else refreshStatusSpace(); };
}
function buildSpaceStatus(chips, modelBtn) {
  const wrap = h('span', { class: 'vpwrap' });
  const scale = h('select', { class: 'vpscale', title: 'Scale of the viewport (paper mm : drawing units)', 'aria-label': 'Viewport scale' });
  scale.addEventListener('change', () => {
    const vp = targetVp(); if (!vp) return;
    if (scale.value === '__custom') { customScaleDialog(vp); return; }
    if (scale.value === '__fit') { const b = drawingExtents() || [0, 0, 297, 210]; const dx = Math.max(b[2] - b[0], 1e-6), dy = Math.max(b[3] - b[1], 1e-6); pushUndo(); vp.scale = Math.min(vp.w / dx, vp.h / dy); vp.cx = (b[0] + b[2]) / 2; vp.cy = (b[1] + b[3]) / 2; changed(); refreshComposite(); refreshStatusSpace(); cmdIn.focus(); return; }
    const s = LY.parseScale(scale.value); if (s > 0) setVpScale(vp, s);
    cmdIn.focus();
  });
  const lock = h('button', { class: 'chip vplock', 'aria-label': 'Viewport lock' }, ICONS.VPLOCK || 'LOCK');
  lock.addEventListener('click', () => { setVpLock(targetVp()); cmdIn.focus(); });
  wrap.append(scale, lock);
  modelBtn.addEventListener('contextmenu', (e) => { if (!document.body.classList.contains('laytabs-hidden')) return; e.preventDefault(); popupMenu(e.clientX, e.clientY - 40, [{ label: 'Display Layout and Model Tabs', run: () => { document.body.classList.remove('laytabs-hidden'); resize(); } }]); });
  modelBtn.addEventListener('click', () => {
    const lay = curLayout();
    if (!lay) { toast('You are in model space. Pick a layout tab to work on paper.'); return; }
    if (mspace) exitVp(); else { const vp = targetVp() || (lay.viewports || []).find((v) => v.on !== false); if (vp) enterVp(vp.id); else echo('This layout has no viewport. Make one with MVIEW.'); }
    cmdIn.focus();
  });
  chips.appendChild(wrap);
  spaceEls = { model: modelBtn, scale, lock, wrap };
  refreshStatusSpace();
}

// ---- viewport properties (palette)
function renderVpProps(box, vp) {
  const head = h('div', { class: 'ptype' }); head.textContent = 'Viewport'; box.appendChild(head);
  const tbl = h('table'); box.appendChild(tbl);
  const row = (label, el) => { const tr = h('tr'); const a = h('td'); a.textContent = label; const b = h('td'); if (typeof el === 'string') b.textContent = el; else b.appendChild(el); tr.append(a, b); tbl.appendChild(tr); };
  const num = (v, set) => { const i = h('input', { type: 'number', step: 'any', value: P.fmt(v, 4) }); i.onkeydown = (ev) => ev.stopPropagation(); i.onchange = () => { const n = parseFloat(i.value); if (isFinite(n)) { pushUndo(); set(n); dirty = true; updateTitle(); scheduleDraw(true); schedulePanels(); refreshStatusSpace(); } }; return i; };
  row('Center X', num(vp.x + vp.w / 2, (n) => { vp.x = n - vp.w / 2; }));
  row('Center Y', num(vp.y + vp.h / 2, (n) => { vp.y = n - vp.h / 2; }));
  row('Width', num(vp.w, (n) => { if (n > 0) { vp.x += (vp.w - n) / 2; vp.w = n; } }));
  row('Height', num(vp.h, (n) => { if (n > 0) { vp.y += (vp.h - n) / 2; vp.h = n; } }));
  const ss = h('select');
  const lbl = LY.scaleLabel(vp.scale);
  let found = false;
  for (const [n] of LY.STD_SCALES) { const o = h('option', { value: n }); o.textContent = n; if (n === lbl) { o.selected = true; found = true; } ss.appendChild(o); }
  if (!found) { const o = h('option', { value: lbl }); o.textContent = `${lbl} (custom)`; o.selected = true; ss.appendChild(o); }
  ss.onchange = () => setVpScale(vp, LY.parseScale(ss.value));
  row('Standard scale', ss);
  row('Custom scale', num(vp.scale, (n) => { if (n > 0) vp.scale = n; }));
  const yn = (v, set) => { const s = h('select'); for (const [k, t] of [['1', 'Yes'], ['0', 'No']]) { const o = h('option', { value: k }); o.textContent = t; if ((v ? '1' : '0') === k) o.selected = true; s.appendChild(o); } s.onchange = () => { pushUndo(); set(s.value === '1'); dirty = true; updateTitle(); scheduleDraw(true); refreshStatusSpace(); }; return s; };
  row('On', yn(vp.on !== false, (v) => { if (v) delete vp.on; else vp.on = false; }));
  row('Display locked', yn(!!vp.locked, (v) => { vp.locked = v; }));
  row('Frozen layers', (vp.frozenLayers || []).join(', ') || 'none');
}

// ---- commands
async function pickViewports(c, prompt) {
  const out = [];
  for (;;) {
    const p = await c.point(`${prompt} (Enter to finish):`, { allowNone: true });
    if (!Array.isArray(p)) break;
    const vp = vpAt(p) || vpBorderHit(p);
    if (vp && !out.includes(vp)) { out.push(vp); c.msg(`${out.length} viewport(s) found.`); } else if (!vp) c.msg('No viewport there.');
  }
  return out;
}
function rectPreview(a) { return (q) => [{ type: 'polyline', layer: doc.current, color: 256, pts: [a, [q[0], a[1]], q, [a[0], q[1]]], closed: true }]; }
async function needPaper(c, name) {
  const lay = curLayout();
  if (!lay) { c.msg(`** ${name} works on a layout. Pick a layout tab first. **`); return null; }
  if (mspace) exitVp({ keepRun: true });
  return lay;
}
Object.assign(APPCMDS, {
  async MSPACE(c) {
    const lay = curLayout();
    if (!lay) { c.msg('** Already in model space (Model tab). **'); return; }
    if (mspace) { c.msg('Already in model space.'); return; }
    const vp = targetVp() || (lay.viewports || []).find((v) => v.on !== false);
    if (!vp) { c.msg('There is no viewport on this layout. Use MVIEW to make one.'); return; }
    enterVp(vp.id, { keepRun: true });
  },
  async PSPACE(c) {
    if (!curLayout()) { c.msg('** Paper space works on a layout tab. **'); return; }
    if (!mspace) { c.msg('Already in paper space.'); return; }
    exitVp({ keepRun: true });
  },
  async MVIEW(c) {
    const lay = await needPaper(c, 'MVIEW'); if (!lay) return;
    const bb = modelBBox();
    const add = (rects) => { c.editDoc((d) => { const L = LY.findLayout(d, lay.name); for (const r of rects) L.viewports = [...L.viewports, LY.makeViewport(L, r, bb)]; }); c.msg('Regenerating model.'); scheduleDraw(true); };
    const corners = async (fitOk = true) => {
      const a = await c.point(fitOk ? 'Specify first corner or [Fit] <Fit>:' : 'Specify first corner:', { keywords: fitOk ? ['Fit'] : [], default: fitOk ? 'Fit' : undefined });
      if (a === 'Fit' || a == null || a === '') return LY.printableRect(lay.paper);
      if (!Array.isArray(a)) return null;
      const b = await c.point('Specify opposite corner:', { preview: rectPreview(a) });
      return Array.isArray(b) ? [a[0], a[1], b[0], b[1]] : null;
    };
    const k = await c.point('Specify corner of viewport or [ON/OFF/Fit/Shadeplot/Lock/Object/Polygonal/Restore/LAyer/2/3/4] <Fit>:', { keywords: ['ON', 'OFF', 'Fit', 'Shadeplot', 'Lock', 'Object', 'Polygonal', 'Restore', 'LAyer', '2', '3', '4'], default: 'Fit' });
    const clipped = (poly) => { const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]); const r = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      c.editDoc((d) => { const L = LY.findLayout(d, lay.name); const vp = LY.makeViewport(L, r, bb); vp.clip = poly.map((p) => [p[0], p[1]]); L.viewports = [...L.viewports, vp]; }); c.msg('1 viewport made.'); scheduleDraw(true); };
    if (k === 'Shadeplot') { const v = await c.keyword('Shade plot? [As displayed/Wireframe/Hidden] <As displayed>:', ['As displayed', 'Wireframe', 'Hidden'], 'As displayed'); if (v) { const vps = await pickViewports(c, 'Select objects'); if (vps.length) c.editDoc((d) => { const L = LY.findLayout(d, lay.name); for (const x of L.viewports) if (vps.some((y) => y.id === x.id)) x.shadeplot = v; }); } return; }
    if (k === 'Polygonal') {
      const pts = [];
      for (;;) { const q = await c.point(pts.length ? `Specify next point or [${pts.length > 2 ? 'Close/' : ''}Undo]:` : 'Specify start point:', { base: pts[pts.length - 1], keywords: pts.length ? (pts.length > 2 ? ['Close', 'Undo'] : ['Undo']) : [], preview: (z) => (pts.length ? [{ type: 'polyline', pts: [...pts, z], closed: true }] : []) });
        if (q === 'Undo') { pts.pop(); continue; } if (!Array.isArray(q)) break; pts.push(q); }
      if (pts.length < 3) { c.msg('A polygonal viewport needs three points or more.'); return; }
      clipped(pts); return;
    }
    if (k === 'Object') {
      const pk = await c.entity('Select object to clip viewport:', { types: ['polyline', 'circle', 'ellipse'] }); if (!pk || typeof pk === 'string') return;
      const e = pk.ent; const f = e.type === 'circle' ? Array.from({ length: 64 }, (_, i) => [e.cx + e.r * Math.cos((i * Math.PI) / 32), e.cy + e.r * Math.sin((i * Math.PI) / 32)]) : e.type === 'ellipse' ? BU.ellFlat(e, 64) : BU.flatPts(e.pts || [], true);
      if (e.type === 'polyline' && !e.closed) { c.msg('Select a closed polyline, circle or ellipse.'); return; }
      clipped(f); return;
    }
    if (k === 'Restore') {
      const names = Object.keys(R9G.TILE_LABELS || {});
      const v = await c.string(`Enter viewport configuration name or [?] <*ACTIVE>:`, { default: '*ACTIVE' }); if (v == null) return;
      if (v === '?') { c.msg(`Configurations: ${names.join(', ') || '*ACTIVE'}`); return; }
      const cfg = tiles ? tiles.cfg : null; const n = cfg && R9G.TILE_LABELS[cfg] ? (String(R9G.TILE_LABELS[cfg]).match(/\d/) || ['1'])[0] : '1';
      const r = await corners(true); if (r) add(+n > 1 ? LY.splitRect(r, Math.min(4, +n), 'V') : [r]); return;
    }
    if (k === 'LAyer') {
      const v = await c.keyword('Reset viewport layer property overrides back to global properties [Yes/No] <No>:', ['Yes', 'No'], 'No');
      if (v !== 'Yes') return;
      const vps = await pickViewports(c, 'Select viewports');
      if (vps.length) c.editDoc((d) => { const L = LY.findLayout(d, lay.name); for (const x of L.viewports) if (vps.some((y) => y.id === x.id)) { delete x.layerOverrides; x.frozenLayers = []; } });
      return;
    }
    if (Array.isArray(k)) {
      const b = await c.point('Specify opposite corner:', { preview: rectPreview(k) });
      if (Array.isArray(b)) add([[k[0], k[1], b[0], b[1]]]);
      return;
    }
    if (k === 'Fit' || k == null || k === '') { add([LY.printableRect(lay.paper)]); return; }
    if (k === 'ON' || k === 'OFF') {
      const vps = await pickViewports(c, 'Select viewport');
      if (vps.length) c.editDoc((d) => { const L = LY.findLayout(d, lay.name); for (const v of L.viewports) if (vps.some((x) => x.id === v.id)) { if (k === 'ON') delete v.on; else v.on = false; } });
      return;
    }
    if (k === 'Lock') {
      const on = await c.keyword('Viewport view locking [ON/OFF] <ON>:', ['ON', 'OFF'], 'ON');
      const vps = await pickViewports(c, 'Select viewport');
      if (vps.length) c.editDoc((d) => { const L = LY.findLayout(d, lay.name); for (const v of L.viewports) if (vps.some((x) => x.id === v.id)) v.locked = on !== 'OFF'; });
      refreshStatusSpace();
      return;
    }
    const n = +k;
    let dir = 'V';
    if (n === 2) dir = (await c.keyword('Enter viewport arrangement [Horizontal/Vertical] <Vertical>:', ['Horizontal', 'Vertical'], 'Vertical')) === 'Horizontal' ? 'H' : 'V';
    if (n === 3) dir = (await c.keyword('Enter viewport arrangement [Left/Right] <Right>:', ['Left', 'Right'], 'Right')) === 'Left' ? 'Left' : 'Right';
    const r = await corners(true);
    if (r) add(LY.splitRect(r, n, dir));
  },
  async VPLAYER(c) {
    const lay = curLayout();
    if (!lay) { c.msg('** VPLAYER works on a layout tab. **'); return; }
    for (;;) {
      const k = await c.keyword('Enter an option [?/Freeze/Thaw/Reset] <exit>:', ['?', 'Freeze', 'Thaw', 'Reset'], null);
      if (!k) return;
      if (k === '?') {
        const vp = activeVp() || (await pickViewports(c, 'Select a viewport'))[0];
        if (vp) c.msg(`Frozen in this viewport: ${(vp.frozenLayers || []).join(', ') || 'none'}`);
        continue;
      }
      let names = [];
      if (k !== 'Reset') {
        const s = await c.string(`Enter layer name(s) to ${k === 'Freeze' ? 'freeze' : 'thaw'} (comma separated, * allowed):`, { default: '' });
        const pats = String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
        if (!pats.length) continue;
        const re = (p) => new RegExp(`^${p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i');
        names = doc.layers.map((L) => L.name).filter((n) => pats.some((p) => re(p).test(n)));
        if (!names.length) { c.msg('No matching layer.'); continue; }
      }
      const which = await c.keyword('Apply to [All/Select/Current] <Current>:', ['All', 'Select', 'Current'], 'Current');
      let vps;
      if (which === 'All') vps = lay.viewports.slice();
      else if (which === 'Select' || !activeVp()) {
        const wasM = mspace; if (wasM) exitVp({ keepRun: true });
        vps = await pickViewports(c, 'Select viewport');
        if (wasM && vps[0]) enterVp(vps[0].id, { keepRun: true });
      } else vps = [activeVp()];
      if (!vps.length) continue;
      const ids = new Set(vps.map((v) => v.id));
      c.editDoc((d) => {
        const L = LY.findLayout(d, lay.name);
        for (const v of L.viewports) {
          if (!ids.has(v.id)) continue;
          if (k === 'Reset') v.frozenLayers = [];
          else if (k === 'Freeze') v.frozenLayers = [...new Set([...(v.frozenLayers || []), ...names])];
          else v.frozenLayers = (v.frozenLayers || []).filter((n) => !names.includes(n));
        }
      });
      if (mspace) for (const id of [...sel]) { const e = entById.get(id); if (e && activeVp() && activeVp().frozenLayers.includes(e.layer)) sel.delete(id); }
      c.msg(`${k === 'Reset' ? 'Reset' : names.length + ' layer(s) ' + (k === 'Freeze' ? 'frozen' : 'thawed')} in ${vps.length} viewport(s).`);
    }
  },
  async LAYOUT(c) {
    const cur = curLayout();
    const k = await c.keyword('Enter layout option [Copy/Delete/New/Rename/Set/?] <Set>:', ['Copy', 'Delete', 'New', 'Rename', 'Set', '?'], 'Set');
    const ask = async (p, def) => { const s = await c.string(`${p}${def ? ` <${def}>` : ''}:`, { default: def || '', spaces: true }); return String(s == null || s === '' ? def || '' : s).trim(); };
    const lays = () => doc.layouts || [];
    if (k === '?') { for (const L of lays()) c.msg(`${L.name === doc.activeSpace ? '*' : ' '} ${L.name}  ${L.paper.size} ${L.paper.landscape ? 'landscape' : 'portrait'}, ${L.viewports.length} viewport(s)`); return; }
    if (k === 'New') {
      const n = await ask('Enter name of new layout', LY.uniqueLayoutName(doc));
      if (!n) return;
      if (/^model$/i.test(n) || LY.findLayout(doc, n)) { c.msg(`Layout "${n}" already exists.`); return; }
      const ref = cur || lays()[0];
      const lay = LY.newLayout(n, { size: ref ? ref.paper.size : 'A3', landscape: ref ? ref.paper.landscape : true, titleBlock: tbPref(), extents: modelBBox() });
      c.editDoc((d) => { d.layouts = [...(d.layouts || []), lay]; });
      refreshTabs(); c.msg(`Layout "${n}" created.`); return;
    }
    if (k === 'Copy') {
      const src = LY.findLayout(doc, await ask('Enter name of layout to copy', cur ? cur.name : (lays()[0] || {}).name));
      if (!src) { c.msg('No such layout.'); return; }
      let base = `${src.name} (2)`, i = 2; while (LY.findLayout(doc, base)) base = `${src.name} (${++i})`;
      const n = await ask('Enter layout name for copy', base);
      if (!n || LY.findLayout(doc, n) || /^model$/i.test(n)) { c.msg(`Layout "${n}" already exists.`); return; }
      const copy = JSON.parse(JSON.stringify({ ...src, ents: layEnts(src) }));
      copy.name = n; copy.ents = copy.ents.map((e) => ({ ...e, id: G.newId() })); delete copy.lastVp;
      c.editDoc((d) => { const at = d.layouts.findIndex((l) => l.name === src.name); const a = d.layouts.slice(); a.splice(at + 1, 0, copy); d.layouts = a; });
      refreshTabs(); c.msg(`Layout "${n}" created.`); return;
    }
    if (k === 'Delete') {
      const n = await ask('Enter name of layout to delete', cur ? cur.name : '');
      const lay = LY.findLayout(doc, n);
      if (!lay) { c.msg(`No layout named "${n}".`); return; }
      if (lays().length <= 1) { c.msg('A drawing keeps at least one layout.'); return; }
      if (cur && cur.name === lay.name) setSpace('model', { keepRun: true });
      c.editDoc((d) => { d.layouts = d.layouts.filter((l) => l.name !== lay.name); });
      refreshTabs(); c.msg(`Layout "${lay.name}" deleted.`); return;
    }
    if (k === 'Rename') {
      const lay = LY.findLayout(doc, await ask('Enter layout to rename', cur ? cur.name : ''));
      if (!lay) { c.msg('No such layout.'); return; }
      const n = await ask('Enter new layout name', '');
      if (!n) return;
      if (/^model$/i.test(n) || (LY.findLayout(doc, n) && LY.findLayout(doc, n) !== lay) || /[<>/\\":;?*|=`]/.test(n)) { c.msg(`"${n}" can't be used as a layout name.`); return; }
      const old = lay.name;
      c.editDoc((d) => { const L = LY.findLayout(d, old); L.name = n; if (d.activeSpace === old) d.activeSpace = n; });
      if (curKey === `L:${old}`) curKey = `L:${n}`; if (viewStore[`L:${old}`]) viewStore[`L:${n}`] = viewStore[`L:${old}`];
      refreshTabs(); c.msg(`Layout "${old}" renamed to "${n}".`); return;
    }
    // Set
    const last = cur ? cur.name : (lays()[0] || {}).name;
    const n = await ask('Enter layout to make current', last);
    setSpace(n, { keepRun: true });
  },
  async TITLEBLOCK(c) {
    const lay = curLayout();
    const k = await c.keyword(`Title block on this layout [ON/OFF${lay ? '' : ''}] and on new layouts <${tbPref() ? 'ON' : 'OFF'}>:`, ['ON', 'OFF'], tbPref() ? 'ON' : 'OFF');
    const on = k !== 'OFF';
    try { window.localStorage.setItem('2dcad.titleBlock', on ? '1' : '0'); } catch { /* */ }
    if (!lay) { c.msg(`New layouts ${on ? 'get' : 'skip'} the title block.`); return; }
    const has = layEnts(lay).some((e) => e.tb);
    if (on && !has) { const tb = LY.titleBlock(lay.paper, {}).ents; for (const e of tb) mspace ? c.editDoc((d) => { LY.findLayout(d, lay.name).ents.push(e); }) : c.add(e); }
    if (!on && has) { if (mspace) c.editDoc((d) => { const L = LY.findLayout(d, lay.name); L.ents = L.ents.filter((e) => !e.tb); }); else c.remove(doc.ents.filter((e) => e.tb).map((e) => e.id)); }
    c.msg(`Title block ${on ? 'on' : 'off'}.`);
  },
  async PLOT(c) { await plotCommand(c, false); },
  async '-PLOT'(c) { await plotCommand(c, true); },
  async PREVIEW(c) { const st = plotState(); if ((await previewPlot(st)) === 'plot') await plotTo(st); },
  async PUBLISH(c) {
    const m = await c.keyword('Include the Model tab [Yes/No] <No>:', ['Yes', 'No'], 'No');
    await publishAll(m === 'Yes');
  },
});
Object.assign(P.COMMANDS, {
  MSPACE: 'Work in model space through the active viewport of a layout', PSPACE: 'Work on the paper of a layout',
  MVIEW: 'Make layout viewports (two corners, Fit, 2/3/4), turn them on/off or lock them', VPLAYER: 'Freeze or thaw layers in layout viewports',
  LAYOUT: 'New, copy, rename, delete or switch layouts', TITLEBLOCK: 'Title block on the current layout and on new layouts (ON/OFF)',
  PLOT: 'Plot the model or a layout to PDF, SVG or the printer (Ctrl+P)', '-PLOT': 'Plot from the command line', PREVIEW: 'Full-window plot preview',
  PUBLISH: 'Plot all layouts into one multi-page PDF',
});
delete P.ALIASES.PLOT;
for (const [a, cm] of Object.entries({ MS: 'MSPACE', PS: 'PSPACE', MV: 'MVIEW', LO: 'LAYOUT', PRE: 'PREVIEW' })) if (!P.ALIASES[a] && !P.COMMANDS[a]) P.ALIASES[a] = cm;

// ---- plotting
let lastPlot = null;
function plotState() {
  const lay = curLayout();
  const saved = lay ? lay.plot : doc.modelPlot;
  const base = lay
    ? { format: 'pdf', paper: lay.paper.size, landscape: lay.paper.landscape, area: 'layout', fit: false, scale: '1:1', mm: 1, units: 1, center: false, ox: 0, oy: 0, style: 'color', lineweights: true, vpBorders: false }
    : { format: 'pdf', paper: 'A3', landscape: true, area: 'extents', fit: true, scale: '1:100', mm: 1, units: 100, center: true, ox: 0, oy: 0, style: 'color', lineweights: true };
  const st = { ...base, ...(saved || {}) };
  if (!lay && st.area === 'layout') st.area = 'extents';
  return st;
}
function displayRect() { return (mspace ? paperView : view).worldRect(); }
/** Export options for a plot set-up. */
function plotOpts(st, layName) {
  const lay = layName === undefined ? curLayout() : layName ? LY.findLayout(doc, layName) : null;
  const o = { paper: st.paper, landscape: !!st.landscape, style: st.style, lineweights: st.lineweights !== false, title: baseName(fileName), ...(st.scaleLw && !st.fit && st.mm > 0 && st.units > 0 ? { lwScale: st.mm / st.units } : {}) };
  if (st.withStyles !== false && st.penTable && st.penTable !== 'None' && app14) { const t = app14.penTable(st.penTable); if (t) o.penTable = t; }
  if (lay) { o.layout = lay.name; o.margin = lay.paper.margins; o.vpBorders = !!st.vpBorders; } else o.margin = LY.DEFAULT_MARGINS;
  o.area = st.area === 'layout' && !lay ? 'extents' : st.area;
  if (o.area === 'display') o.window = st.window || displayRect();
  if (o.area === 'window') o.window = st.window || displayRect();
  if (o.area === 'limits') { const a = getVar('LIMMIN') || [0, 0], b = getVar('LIMMAX') || [420, 297]; o.area = 'window'; o.window = [a[0], a[1], b[0], b[1]]; }
  if (o.area === 'view') { const v = (doc.views || []).find((x) => x.name === st.view) || (doc.views || [])[0]; if (v && v.scale > 0) { const hw = (v.w || view.w) / 2 / v.scale, hh = (v.h || view.h) / 2 / v.scale; o.window = [v.cx - hw, v.cy - hh, v.cx + hw, v.cy + hh]; } else o.window = displayRect(); o.area = 'window'; }
  if (st.plotTransparency) o.transparency = true;
  o.scale = st.fit ? 'fit' : (st.mm > 0 && st.units > 0 ? st.mm / st.units : 1);
  o.center = !!st.center;
  o.offset = [+st.ox || 0, +st.oy || 0];
  if (st.upsideDown) o.upsideDown = true;
  return o;
}
async function plotTo(st, layName) {
  const X = await loadEXP();
  let cdoc = canon(doc);
  const o = plotOpts(st, layName);
  if (st.stamp) { // plot stamp: drawing name, layout and date in the lower-left corner
    const txt = `${fileName}  ·  ${o.layout || 'Model'}  ·  ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
    if (o.layout) { const m = (o.margin || [5, 5, 5, 5]); const t = { id: G.newId(), type: 'text', layer: '0', color: 7, x: (m[0] || 5) + 2, y: (m[3] ?? m[1] ?? 5) + 2, h: 2, rot: 0, text: txt }; cdoc = { ...cdoc, layouts: (cdoc.layouts || []).map((L) => (L.name === o.layout ? { ...L, ents: [...(L.ents || []), t] } : L)) }; }
    else { const w = o.window || drawingExtents(); if (w) { const k = typeof o.scale === 'number' && o.scale > 0 ? 1 / o.scale : Math.max(w[2] - w[0], w[3] - w[1]) / 150; cdoc = { ...cdoc, ents: [...cdoc.ents, { id: G.newId(), type: 'text', layer: '0', color: 7, x: w[0] + k, y: w[1] + k, h: 2 * k, rot: 0, text: txt }] }; } }
  }
  if (st.saveToLayout && !layName) applyPlotToLayout(st);
  const tag = o.layout ? `-${o.layout}` : '-Model';
  if (st.format === 'svg') {
    let svg = X.toSVG(cdoc, o);
    // upside-down plots are turned in buildPage (o.upsideDown), the same for SVG, PDF and print
    lastPlot = { name: st.fileName ? String(st.fileName).replace(/\.[a-z0-9]+$/i, '') + '.svg' : `${baseName(fileName)}${tag}.svg`, bytes: svg, format: 'svg' };
    await writeFile(lastPlot.name, svg, 'SVG image', 'image/svg+xml', '.svg', null);
  } else if (st.format === 'print') {
    const svg = X.toSVG(cdoc, { ...o, title: fileName }).replace(/^<\?xml[^>]*>\s*/, '');
    const pg = X.buildPage(cdoc, o);
    lastPlot = { name: 'print', bytes: svg, format: 'print' };
    printHtml(`<!doctype html><html><head><title>${esc(fileName)}</title><style>@page{size:${P.fmt(pg.W, 2)}mm ${P.fmt(pg.H, 2)}mm;margin:0}html,body{margin:0}svg{display:block;width:${P.fmt(pg.W, 2)}mm;height:${P.fmt(pg.H, 2)}mm}</style></head><body>${Array.from({ length: Math.max(1, Math.min(99, Math.round(+st.copies || 1))) }, () => svg).join("")}</body></html>`);
  } else {
    const n = Math.max(1, Math.min(99, Math.round(+st.copies || 1)));
    const pdf = X.toPDF(cdoc, n > 1 ? { ...o, pages: Array.from({ length: n }, () => ({})) } : o); // number of copies: one page per copy
    lastPlot = { name: st.fileName ? String(st.fileName).replace(/\.[a-z0-9]+$/i, '') + '.pdf' : `${baseName(fileName)}${tag}.pdf`, bytes: pdf, format: 'pdf' };
    await writeFile(lastPlot.name, pdf, 'PDF document', 'application/pdf', '.pdf', null);
  }
  { const sz = LY.PAPER_SIZES[LY.paperName(st.paper)] || [297, 420], W = st.landscape ? Math.max(sz[0], sz[1]) : Math.min(sz[0], sz[1]), H = st.landscape ? Math.min(sz[0], sz[1]) : Math.max(sz[0], sz[1]);
    const m = o.margin || LY.DEFAULT_MARGINS, ml = (m.l ?? m[0] ?? 6) + (m.r ?? m[2] ?? 6), mb = (m.b ?? m[1] ?? 6) + (m.t ?? m[3] ?? 6);
    echo(`Effective plotting area: ${(W - ml).toFixed(2)} wide by ${(H - mb).toFixed(2)} high`); } // as the plot is reported
  return lastPlot;
}
async function publishAll(withModel, only = null) {
  try {
    const X = await loadEXP();
    const cdoc = canon(doc);
    const pages = [];
    const keep = doc.activeSpace;
    if (withModel) { const ms = { ...plotStateFor(null) }; pages.push(plotOpts(ms, null)); }
    for (const L of doc.layouts || []) if (!only || only.includes(L.name)) pages.push(plotOpts(plotStateFor(L), L.name));
    if (!pages.length) { echo('Nothing to plot.'); return null; }
    const pdf = X.toPDF(cdoc, { pages, title: baseName(fileName) });
    lastPlot = { name: `${baseName(fileName)}-sheets.pdf`, bytes: pdf, format: 'pdf', pages: pages.length };
    await writeFile(lastPlot.name, pdf, 'PDF document', 'application/pdf', '.pdf', null);
    echo(`Plotted ${pages.length} sheet(s) into one PDF.`, 'ok');
    void keep;
    return lastPlot;
  } catch (e) { if (e.name !== 'AbortError') { console.error(e); echo(`Plot failed: ${e.message}`, 'err'); } return null; }
}
function plotStateFor(lay) {
  const saved = lay ? lay.plot : doc.modelPlot;
  const base = lay
    ? { format: 'pdf', paper: lay.paper.size, landscape: lay.paper.landscape, area: 'layout', fit: false, mm: 1, units: 1, center: false, ox: 0, oy: 0, style: 'color', lineweights: true }
    : { format: 'pdf', paper: 'A3', landscape: true, area: 'extents', fit: true, mm: 1, units: 100, center: true, ox: 0, oy: 0, style: 'color', lineweights: true };
  const st = { ...base, ...(saved || {}) };
  if (st.area === 'window' && !st.window) st.area = lay ? 'layout' : 'extents';
  if (st.area === 'display' && !st.window) st.area = lay ? 'layout' : 'extents';
  return st;
}
function applyPlotToLayout(st) {
  const lay = curLayout();
  pushUndo();
  const keep = { ...st }; if (keep.area === 'display') delete keep.window;
  if (lay) { lay.plot = keep; if (st.paper !== lay.paper.size || !!st.landscape !== !!lay.paper.landscape) { lay.paper = { ...lay.paper, size: LY.paperName(st.paper), landscape: !!st.landscape }; } }
  else doc.modelPlot = keep;
  dirty = true; updateTitle(); scheduleDraw(true);
  echo(lay ? `Plot settings saved to layout "${lay.name}".` : 'Plot settings saved for model space.');
}
function printHtml(html) {
  const w = window.open('', '_blank', 'width=900,height=700');
  if (w) { w.document.open(); w.document.write(html); w.document.close(); w.focus(); setTimeout(() => { try { w.print(); } catch { /* */ } }, 300); return; }
  const fr = h('iframe'); fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'; document.body.appendChild(fr);
  fr.contentDocument.open(); fr.contentDocument.write(html); fr.contentDocument.close();
  setTimeout(() => { fr.contentWindow.focus(); fr.contentWindow.print(); setTimeout(() => fr.remove(), 2000); }, 300);
}
/** Full-window preview of a plot set-up. Resolves 'plot' or 'close'. */
async function previewPlot(st) {
  let svg, o;
  try {
    const X = await loadEXP();
    o = plotOpts(st);
    svg = X.toSVG(canon(doc), o).replace(/^<\?xml[^>]*>\s*/, '');
  } catch (e) { console.error(e); echo(`Preview failed: ${e.message}`, 'err'); return 'close'; }
  return new Promise((resolve) => {
    let pv = document.querySelector('#plotPreview');
    if (!pv || !pv.id) { pv = h('div', { id: 'plotPreview', class: 'preview' }); document.body.appendChild(pv); }
    pv.innerHTML = `<div class="pv-bar"><span class="pv-title">Plot preview: ${esc(o.layout ? o.layout : 'Model')} · ${esc(st.paper)} ${st.landscape ? 'landscape' : 'portrait'}</span><span class="spacer"></span><button class="btn" data-pv="pan" title="Pan: drag the sheet">Pan</button><button class="btn" data-pv="zoom" title="Zoom: drag up to enlarge, down to reduce">Zoom</button><button class="btn" data-pv="win" title="Zoom Window: drag a rectangle">Zoom Window</button><button class="btn" data-pv="orig" title="Zoom Original: the whole sheet">Zoom Original</button><button class="btn" data-pv="plot">${ICONS.print || ''}Plot</button><button class="btn primary" data-pv="close">Close</button></div><div class="pv-sheet">${svg}</div><div class="pv-msg">Press ESC or ENTER to exit, or right-click to display shortcut menu.</div>`;
    pv.hidden = false;
    const finish = (r) => { pv.hidden = true; pv.innerHTML = ''; document.removeEventListener('keydown', onKey, true); cmdIn.focus(); resolve(r); };
    const onKey = (e) => { if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finish('close'); } };
    document.addEventListener('keydown', onKey, true);
    const bp = pv.querySelector('[data-pv="plot"]'), bc = pv.querySelector('[data-pv="close"]');
    if (bc) bc.onclick = () => finish('close');
    if (bp) bp.onclick = () => finish('plot');
    { // view tools: Pan, Zoom (real time), Zoom Window, Zoom Original; the wheel zooms at the cursor
      const sheet = pv.querySelector('.pv-sheet'), sv = sheet && sheet.querySelector('svg');
      const vw = { k: 1, x: 0, y: 0, mode: 'pan' };
      const apply = () => { if (sv && sv.style) { sv.style.transformOrigin = '0 0'; sv.style.transform = `translate(${vw.x}px, ${vw.y}px) scale(${vw.k})`; } };
      const setMode = (m) => { vw.mode = m; for (const b of pv.querySelectorAll('[data-pv]')) if (b.classList) b.classList.toggle('on', b.dataset && b.dataset.pv === m); if (sheet && sheet.style) sheet.style.cursor = m === 'pan' ? 'grab' : m === 'zoom' ? 'ns-resize' : 'crosshair'; };
      const zoomAt = (f, cx, cy) => { const k = Math.max(0.2, Math.min(40, vw.k * f)); vw.x = cx - (cx - vw.x) * (k / vw.k); vw.y = cy - (cy - vw.y) * (k / vw.k); vw.k = k; apply(); };
      const orig = () => { vw.k = 1; vw.x = 0; vw.y = 0; apply(); };
      for (const [m, f] of [['pan', () => setMode('pan')], ['zoom', () => setMode('zoom')], ['win', () => setMode('win')], ['orig', orig]]) { const b = pv.querySelector(`[data-pv="${m}"]`); if (b) b.onclick = f; }
      if (sheet && sv && sheet.addEventListener) {
        let drag = null, band = null;
        const local = (e) => { const r = sv.getBoundingClientRect(); return [e.clientX - r.left + vw.x * 0, e.clientY - r.top]; };
        sheet.addEventListener('wheel', (e) => { e.preventDefault(); const r = sheet.getBoundingClientRect(); zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - r.left - sv.offsetLeft, e.clientY - r.top - sv.offsetTop); }, { passive: false });
        sheet.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; drag = { x: e.clientX, y: e.clientY, vx: vw.x, vy: vw.y, k: vw.k }; if (vw.mode === 'win') { band = h('div', { class: 'pv-band' }); band.style.cssText = `position:fixed;border:1px dashed #4aa3ff;background:rgba(74,163,255,.12);left:${e.clientX}px;top:${e.clientY}px;width:0;height:0;pointer-events:none`; document.body.appendChild(band); } void local; });
        sheet.addEventListener('pointermove', (e) => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
          if (vw.mode === 'pan') { vw.x = drag.vx + dx; vw.y = drag.vy + dy; apply(); }
          else if (vw.mode === 'zoom') { const r = sheet.getBoundingClientRect(); vw.k = drag.k; vw.x = drag.vx; vw.y = drag.vy; zoomAt(Math.pow(1.01, -dy), drag.x - r.left - sv.offsetLeft, drag.y - r.top - sv.offsetTop); }
          else if (band) { band.style.left = `${Math.min(e.clientX, drag.x)}px`; band.style.top = `${Math.min(e.clientY, drag.y)}px`; band.style.width = `${Math.abs(dx)}px`; band.style.height = `${Math.abs(dy)}px`; } });
        const up = (e) => { if (!drag) return; const d = drag; drag = null;
          if (band) { band.remove(); band = null; const w = Math.abs(e.clientX - d.x), hh = Math.abs(e.clientY - d.y); if (w > 6 && hh > 6) { const r = sheet.getBoundingClientRect(), sr = sv.getBoundingClientRect(); const f = Math.min(r.width / w, r.height / hh) * 0.9; const cx = (Math.min(e.clientX, d.x) + w / 2) - sr.left, cy = (Math.min(e.clientY, d.y) + hh / 2) - sr.top; const k = Math.min(40, vw.k * f); const ux = cx / vw.k, uy = cy / vw.k; vw.k = k; vw.x = r.width / 2 - sv.offsetLeft - ux * k; vw.y = r.height / 2 - sv.offsetTop - uy * k; apply(); setMode('pan'); } } };
        sheet.addEventListener('pointerup', up); sheet.addEventListener('pointerleave', up);
        sheet.addEventListener('contextmenu', (e) => { e.preventDefault(); popupMenu(e.clientX, e.clientY, [{ label: 'Exit', run: () => finish('close') }, { label: 'Plot', run: () => finish('plot') }, '-', { label: 'Pan', on: vw.mode === 'pan', run: () => setMode('pan') }, { label: 'Zoom', on: vw.mode === 'zoom', run: () => setMode('zoom') }, { label: 'Zoom Window', on: vw.mode === 'win', run: () => setMode('win') }, { label: 'Zoom Original', run: orig }]); });
      }
      setMode('pan');
    }
    echo('Press ESC or ENTER to exit, or right-click to display shortcut menu.');
  });
}

/** The plot dialog: returns { action, st } where action is plot | preview | window | apply | publish | cancel. */
function plotDialogUI(st) {
  return new Promise((resolve) => {
    const lay = curLayout();
    const opt = (v, t, cur) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(t)}</option>`;
    const scaleOpts = LY.STD_SCALES.map(([n, v]) => opt(n, n, LY.scaleLabel(st.mm / st.units) === n ? n : '')).join('') + opt('custom', 'Custom', LY.STD_SCALES.some(([n]) => n === LY.scaleLabel(st.mm / st.units)) ? '' : 'custom');
    const c = openDialog(`<div class="card-head"><span>Plot — ${esc(lay ? lay.name : 'Model')}</span><button class="mini" data-x>×</button></div>
      <div class="plotgrid">
        <fieldset><legend>Page setup</legend>
          <div class="row2"><select id="pSetup"><option value="">&lt;None&gt;</option>${Object.keys(doc.pageSetups || {}).map((n) => opt(n, n, st.setupName || '')).join('')}</select><button class="btn" id="pAdd" title="Save these settings as a named page setup">Add…</button></div>
          <label>Number of copies <input id="pCopies" type="number" min="1" max="99" value="${st.copies || 1}" style="width:54px"></label></fieldset>
        <fieldset><legend>Printer / format</legend>
          <select id="pFmt">${opt('pdf', 'PDF file (vector)', st.format)}${opt('svg', 'SVG file (vector)', st.format)}${opt('print', 'System printer (browser print)', st.format)}</select>
          <div class="opt-note" id="pDev">Plotter: ${st.format === 'print' ? 'the system print dialog' : st.format === 'svg' ? 'SVG writer (vector)' : 'PDF writer (vector)'}<br>Where: ${st.format === 'print' ? 'chosen in the print dialog' : 'a file you save'}<br>Description: ${st.format === 'print' ? 'prints through the browser' : 'plots to a file'}</div>
          <label class="chk"><input type="checkbox" id="pToFile"${st.toFile || st.format !== 'print' ? ' checked' : ''}> Plot to file</label></fieldset>
        <fieldset><legend>Paper size</legend>
          <select id="pPaper">${LY.PAPER_NAMES.map((n) => { const d = LY.PAPER_SIZES[n]; return opt(n, `${n} (${P.fmt(d[0], 1)} × ${P.fmt(d[1], 1)} mm)`, st.paper); }).join('')}</select></fieldset>
        <fieldset><legend>Plot area</legend>
          <div class="row2"><select id="pArea">${lay ? opt('layout', 'Layout', st.area) : opt('limits', 'Limits', st.area)}${opt('extents', 'Extents', st.area)}${opt('display', 'Display', st.area)}${(doc.views || []).length ? opt('view', 'View', st.area) : ''}${opt('window', 'Window', st.area)}</select>
          ${(doc.views || []).length ? `<select id="pView" title="Named view to plot">${doc.views.map((v) => opt(v.name, v.name, st.view || '')).join('')}</select>` : ''}
          <button class="btn" id="pWin" title="Pick the two corners of the window in the drawing">Window &lt;</button></div></fieldset>
        <fieldset><legend>Plot scale</legend>
          <label class="chk"><input type="checkbox" id="pFit"${st.fit ? ' checked' : ''}> Fit to paper</label>
          <select id="pScale">${scaleOpts}</select>
          <div class="row2"><input id="pMm" type="number" step="any" min="0" value="${P.fmt(st.mm, 6)}" style="width:70px"> mm = <input id="pUnits" type="number" step="any" min="0" value="${P.fmt(st.units, 6)}" style="width:80px"> units</div>
          <label class="chk"><input type="checkbox" id="pSlw"${st.scaleLw ? ' checked' : ''}> Scale lineweights</label></fieldset>
        <fieldset><legend>Plot offset (from the printable area)</legend>
          <label class="chk"><input type="checkbox" id="pCenter"${st.center ? ' checked' : ''}> Center the plot</label>
          <div class="row2">X <input id="pOx" type="number" step="any" value="${P.fmt(st.ox, 3)}" style="width:70px"> mm  Y <input id="pOy" type="number" step="any" value="${P.fmt(st.oy, 3)}" style="width:70px"> mm</div></fieldset>
        <fieldset><legend>Plot style</legend>
          <div class="row2"><select id="pPen" title="Pen table: each index color plots with its own pen color, lineweight and screening">${app14.tableNames().map((n) => opt(n, n, st.penTable || 'None')).join('')}</select><button class="btn" id="pPenEd" title="Edit the pen table">Edit…</button><button class="btn" id="pPenNew" title="New pen table">New…</button></div>
          <select id="pStyle">${opt('color', 'Color (as displayed)', st.style)}${opt('mono', 'Monochrome', st.style)}${opt('gray', 'Grayscale', st.style)}</select>
          <label class="chk"><input type="checkbox" id="pLw"${st.lineweights !== false ? ' checked' : ''}> Plot object lineweights</label>
          <label class="chk"><input type="checkbox" id="pWs"${st.withStyles !== false ? ' checked' : ''}> Plot with plot styles</label>
          ${lay ? `<label class="chk"><input type="checkbox" id="pVpb"${st.vpBorders ? ' checked' : ''}> Plot viewport frames</label>` : ''}</fieldset>
        <fieldset><legend>Plot options</legend>
          <label class="chk"><input type="checkbox" id="pBg"${st.background ? ' checked' : ''}> Plot in background</label>
          <label class="chk"><input type="checkbox" id="pTr"${st.plotTransparency ? ' checked' : ''}> Plot transparency</label>
          <label class="chk"><input type="checkbox" id="pPsl"${st.paperspaceLast ? ' checked' : ''}> Plot paperspace last</label>
          <label class="chk"><input type="checkbox" id="pHide"${st.hidePaperspace ? ' checked' : ''}> Hide paperspace objects</label>
          <label class="chk"><input type="checkbox" id="pStamp"${st.stamp ? ' checked' : ''}> Plot stamp on</label>
          <label class="chk"><input type="checkbox" id="pSave"${st.saveToLayout ? ' checked' : ''}> Save changes to layout</label></fieldset>
        <fieldset><legend>Drawing orientation</legend>
          <label class="chk"><input type="checkbox" id="pUd"${st.upsideDown ? ' checked' : ''}> Plot upside-down</label>
          <label class="chk"><input type="radio" name="pOr" id="pPort"${st.landscape ? '' : ' checked'}> Portrait</label>
          <label class="chk"><input type="radio" name="pOr" id="pLand"${st.landscape ? ' checked' : ''}> Landscape</label></fieldset>
      </div>
      <div class="row"><button class="btn" id="pPrev">Preview…</button><button class="btn" id="pApply">Apply to Layout</button>${lay || (doc.layouts || []).length ? '<button class="btn" id="pPub" title="All layouts into one multi-page PDF">Plot All Layouts…</button>' : ''}<span class="spacer"></span><button class="btn" data-x>Cancel</button><button class="btn primary" id="pGo">OK</button></div>`);
    const q = (s) => c.querySelector(s);
    const read = () => {
      const g = (s, d) => { const el = q(s); return el && el.value !== undefined && el.value !== '' ? el.value : d; };
      const ck = (s, d) => { const el = q(s); return el && typeof el.checked === 'boolean' ? el.checked : d; };
      const out = { ...st, format: g('#pFmt', st.format), paper: g('#pPaper', st.paper), area: g('#pArea', st.area), fit: ck('#pFit', st.fit),
        mm: parseFloat(g('#pMm', st.mm)) || st.mm, units: parseFloat(g('#pUnits', st.units)) || st.units, center: ck('#pCenter', st.center),
        ox: parseFloat(g('#pOx', st.ox)) || 0, oy: parseFloat(g('#pOy', st.oy)) || 0, style: g('#pStyle', st.style), penTable: g('#pPen', st.penTable || 'None'), withStyles: ck('#pWs', st.withStyles !== false), scaleLw: ck('#pSlw', !!st.scaleLw), lineweights: ck('#pLw', st.lineweights !== false),
        vpBorders: ck('#pVpb', !!st.vpBorders), landscape: ck('#pLand', st.landscape),
        copies: Math.max(1, Math.min(99, parseInt(g('#pCopies', st.copies || 1), 10) || 1)), toFile: ck('#pToFile', !!st.toFile), view: g('#pView', st.view),
        background: ck('#pBg', !!st.background), plotTransparency: ck('#pTr', !!st.plotTransparency), paperspaceLast: ck('#pPsl', !!st.paperspaceLast), hidePaperspace: ck('#pHide', !!st.hidePaperspace),
        stamp: ck('#pStamp', !!st.stamp), saveToLayout: ck('#pSave', !!st.saveToLayout), upsideDown: ck('#pUd', !!st.upsideDown), setupName: g('#pSetup', st.setupName || '') };
      if (out.format === 'print' && out.toFile) out.format = 'pdf'; // printing to a file makes a PDF
      if (out.area !== 'window' && out.area !== 'display') delete out.window;
      return out;
    };
    const scaleSel = q('#pScale');
    if (scaleSel) scaleSel.onchange = () => { const v = LY.parseScale(scaleSel.value); if (v > 0) { const mm = q('#pMm'), un = q('#pUnits'); if (v >= 1) { mm.value = P.fmt(v, 6); un.value = '1'; } else { mm.value = '1'; un.value = P.fmt(1 / v, 6); } const f = q('#pFit'); if (f) f.checked = false; } };
    dialogOnClose = () => resolve({ action: 'cancel', st });
    const done = (action) => { const out = read(); dialogOnClose = null; closeDialog(); resolve({ action, st: out }); };
    c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = () => closeDialog()));
    const bind = (s, a) => { const el = q(s); if (el) el.onclick = () => done(a); };
    bind('#pGo', 'plot'); bind('#pPrev', 'preview'); bind('#pWin', 'window'); bind('#pApply', 'apply'); bind('#pPub', 'publish');
    if (q('#pSetup')) q('#pSetup').onchange = () => { const n = q('#pSetup').value; const ps = n && (doc.pageSetups || {})[n]; if (!ps) return; dialogOnClose = null; resolve({ action: 'reopen', st: { ...read(), ...ps, setupName: n } }); };
    if (q('#pAdd')) q('#pAdd').onclick = () => { // Add…: keep these settings as a named page setup
      let i = 1; while ((doc.pageSetups || {})[`Setup${i}`]) i++;
      const n = (typeof prompt === 'function' ? prompt('New page setup name:', `Setup${i}`) : null) || `Setup${i}`;
      const cur = read(); const { action: _a, setupName: _s, ...keep } = cur; pushUndo(); doc.pageSetups = { ...(doc.pageSetups || {}), [n]: keep }; changed();
      dialogOnClose = null; resolve({ action: 'reopen', st: { ...cur, setupName: n } });
    };
    const penEd = (nm) => { const keep = read(); dialogOnClose = null; app14.penEditor(nm, (saved) => { resolve({ action: 'reopen', st: { ...keep, penTable: saved || keep.penTable } }); }); };
    if (q('#pPenEd')) q('#pPenEd').onclick = () => { const nm = q('#pPen').value; if (nm === 'None') { echo('Pick a pen table to edit (or New…).'); return; } penEd(nm); };
    if (q('#pPenNew')) q('#pPenNew').onclick = () => { const nm = typeof prompt === 'function' ? prompt('New pen table name:', 'my pens.ctb') : null; if (nm) penEd(/\.ctb$/i.test(nm) ? nm : `${nm}.ctb`); };
  });
}
async function plotCommand(c, cli) {
  let st = plotState();
  if (cli) {
    const lay = curLayout();
    const areas = lay ? ['Layout', 'Extents', 'Display', 'Window'] : ['Extents', 'Display', 'Window'];
    const a = await c.keyword(`Enter plot area [${areas.join('/')}] <${lay ? 'Layout' : 'Extents'}>:`, areas, lay ? 'Layout' : 'Extents');
    st.area = String(a || (lay ? 'Layout' : 'Extents')).toLowerCase();
    if (st.area === 'window') {
      const p1 = await c.point('Specify first corner:'); if (!Array.isArray(p1)) return;
      const p2 = await c.point('Specify opposite corner:', { preview: rectPreview(p1) }); if (!Array.isArray(p2)) return;
      st.window = plotWindowFrom(p1, p2);
    }
    const sc = await c.string(`Enter plot scale (mm=units, e.g. 1:100) or [Fit] <${st.fit ? 'Fit' : LY.scaleLabel(st.mm / st.units)}>:`, { default: '' });
    const ss = String(sc || '').trim();
    if (/^f(it)?$/i.test(ss)) st.fit = true;
    else if (ss) { const v = LY.parseScale(ss); if (v > 0) { st.fit = false; st.mm = v >= 1 ? v : 1; st.units = v >= 1 ? 1 : 1 / v; } }
    const f = await c.keyword(`Output [PDF/SVG/Print] <${st.format === 'svg' ? 'SVG' : st.format === 'print' ? 'Print' : 'PDF'}>:`, ['PDF', 'SVG', 'Print'], st.format === 'svg' ? 'SVG' : st.format === 'print' ? 'Print' : 'PDF');
    st.format = String(f || 'PDF').toLowerCase();
    await plotTo(st);
    return;
  }
  for (;;) {
    const r = await plotDialogUI(st);
    st = r.st;
    if (r.action === 'cancel') { c.msg('Plot canceled.'); return; }
    if (r.action === 'window') {
      const p1 = await c.point('Specify first corner of the plot window:'); if (!Array.isArray(p1)) continue;
      const p2 = await c.point('Specify opposite corner:', { preview: rectPreview(p1) }); if (!Array.isArray(p2)) continue;
      st.window = plotWindowFrom(p1, p2); st.area = 'window';
      continue;
    }
    if (r.action === 'reopen') continue; // back from the pen table editor
    if (r.action === 'apply') { applyPlotToLayout(st); continue; }
    if (r.action === 'preview') { if ((await previewPlot(st)) !== 'plot') continue; }
    if (r.action === 'publish') { await publishAll(false); return; }
    try { await plotTo(st); } catch (e) { if (e.name !== 'AbortError') { console.error(e); echo(`Plot failed: ${e.message}`, 'err'); } }
    return;
  }
}
function plotWindowFrom(p1, p2) {
  let a = p1, b = p2;
  const vp = activeVp();
  if (mspace && vp) { a = LY.modelToPaper(vp, a); b = LY.modelToPaper(vp, b); }
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
}

// ------------------------------------------------------------------ palettes and managers (managers.js)
/** Answer the next string / keyword prompt of the command just started (palette buttons, double-click). */
function answerNext(text, tries = 8) {
  const want = run;
  const go = (n) => {
    if (!run || run !== want) return;
    if (pending && (pending.kind === 'string' || pending.kind === 'keyword')) { echoInput(text); resolvePending(text); return; }
    if (n > 0) setTimeout(() => go(n - 1), 0);
  };
  Promise.resolve().then(() => go(tries));
}
/** "Files of type" for the system's Open window, from an accept list such as "image/png,.png,.jpg". */
const acceptTypes = (accept) => { const exts = [...new Set(String(accept || '').split(',').map((x) => x.trim().toLowerCase()).filter((x) => /^\.[a-z0-9]+$/.test(x)))]; return exts.length ? [{ description: `Files (${exts.map((x) => `*${x}`).join(', ')})`, accept: { 'application/octet-stream': exts } }] : []; };
/** Picks files to read: in the desktop app the system's own Open window (macOS has no other), in a browser its file box. */
async function pickFilesDialog(accept, multiple) {
  if (window.__twodcadNative && typeof window.showOpenFilePicker === 'function') {
    try { const hs = await window.showOpenFilePicker({ types: acceptTypes(accept), multiple: !!multiple }); const out = []; for (const hd of hs) out.push(await hd.getFile()); return out; } catch (e) { if (e.name !== 'AbortError') echo(`Could not open the file: ${e.message}`, 'err'); return []; }
  }
  return new Promise((resolve) => {
    const inp = h('input', { type: 'file', accept }); inp.style.display = 'none'; if (multiple) inp.multiple = true;
    inp.addEventListener('change', () => { const f = [...(inp.files || [])]; inp.remove(); resolve(f); });
    document.body.appendChild(inp); inp.click();
  });
}
function pickFileDialog(accept) { return pickFilesDialog(accept, false).then((a) => a[0] || null); }
MG_ = MG.install({
  get doc() { return doc; }, sel, selEnts, h, $, ICONS, echo, settings, view, setVar: (n, v) => setVar(n, v), getVar: (n) => getVar(n),
  layerFilterDialog: (f) => app16h && app16h.layerFilterDialog(f), openDialog: (html) => openDialog(html), closeDialog: () => closeDialog(),
  layoutVp: () => { const L = curLayout(); if (!L) return null; const id = doc.activeVp || selVp || ((L.viewports || [])[0] || {}).id; return { L, vp: (L.viewports || []).find((v) => v.id === id) || null }; },
  editVp: (id, fn) => { const L = curLayout(); const v = L && (L.viewports || []).find((x) => x.id === id); if (!v) return; pushUndo(); fn(v); for (const k of Object.keys(v)) if (v[k] === undefined) delete v[k]; changed(); MG_.renderLayerMgr(); },
  pushUndo, changed, selChanged, schedulePanels, scheduleDraw, isSelectable, addEnt: (e) => addEnt(e),
  resetCaches: () => { resetGeom(); },
  markDirty: () => { dirty = true; updateTitle(); }, clearSel: () => { sel.clear(); selChanged(); },
  aciHex, openColorPicker, ltSelect, lwSelect, openDialog, closeDialog, popupMenu, runCommand, answer: (t) => answerNext(t),
  docks: () => DK, focus: () => cmdIn.focus(), showProps: () => showPalette('props', true), hideProps: () => showPalette('props', false),
  markVertex: () => scheduleDraw(true), zoomExtents: () => zoomExtents(),
  inLayout: () => !!curLayout(), setSpace: (n) => setSpace(n, { keepRun: true }),
  setTabVisible: (name, on) => { if (ribbonApi && ribbonApi.setTabVisible) ribbonApi.setTabVisible(name, on); },
  writeFile, loadDXF, pickFile: pickFileDialog, fileName: () => fileName, canonicalOf: (d) => canon(d),
}, APPCMDS, CMDS);

// ------------------------------------------------------------------ round 9: tiled model viewports, options, hooks
let fullW = 800, fullH = 600;
let tiles = null; // { cfg, rects:[{x,y,w,h}], views:[{cx,cy,scale}], active }
let opt9 = {};
function tilesOn() { return !!tiles && tiles.rects.length > 1 && !curLayout(); }
function tileOff() { return tilesOn() ? [tiles.rects[tiles.active].x, tiles.rects[tiles.active].y] : [0, 0]; }
function tileAt(x, y) { if (!tilesOn()) return -1; return tiles.rects.findIndex((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h); }
function layoutTiles() {
  if (!tiles || curLayout()) { if (view.w !== fullW || view.h !== fullH) { const k = view.s2w(view.w / 2, view.h / 2); view.w = fullW; view.h = fullH; view.cx = k[0]; view.cy = k[1]; } return; }
  tiles.rects = R9G.tileRects(tiles.cfg, fullW, fullH);
  if (tiles.active >= tiles.rects.length) tiles.active = 0;
  const r = tiles.rects[tiles.active], k = view.s2w(view.w / 2, view.h / 2);
  view.w = r.w; view.h = r.h; view.cx = k[0]; view.cy = k[1];
}
function saveActiveTile() { if (tiles) tiles.views[tiles.active] = { cx: view.cx, cy: view.cy, scale: view.scale }; }
function activateTile(i) {
  saveActiveTile();
  tiles.active = i;
  const v = tiles.views[i] || tiles.views[0], r = tiles.rects[i];
  view.w = r.w; view.h = r.h; view.cx = v.cx; view.cy = v.cy; view.scale = v.scale;
  scheduleDraw(true);
}
function setTiles(cfg) {
  if (curLayout()) { echo('Tiled viewports are for model space; on a layout use MVIEW.', 'err'); return; }
  const k = view.s2w(view.w / 2, view.h / 2), sc = view.scale * Math.min(fullW / view.w, fullH / view.h);
  if (!cfg || cfg === 'single') { tiles = null; view.w = fullW; view.h = fullH; view.cx = k[0]; view.cy = k[1]; view.scale = sc; scheduleDraw(true); echo('Single viewport.'); return; }
  const rects = R9G.tileRects(cfg, fullW, fullH);
  tiles = { cfg, rects, views: rects.map((r) => ({ cx: k[0], cy: k[1], scale: sc * Math.min(r.w / fullW, r.h / fullH) })), active: 0 };
  const big = rects.reduce((b, r, i) => (r.w * r.h > rects[b].w * rects[b].h ? i : b), 0);
  tiles.active = big;
  const v = tiles.views[big];
  view.w = rects[big].w; view.h = rects[big].h; view.cx = v.cx; view.cy = v.cy; view.scale = v.scale;
  scheduleDraw(true);
  echo(`${R9G.TILE_LABELS[cfg] || cfg} viewports. Click a viewport to make it current.`);
}
function drawTiles() {
  saveActiveTile();
  const dpr = view.dpr;
  tiles.rects.forEach((r, i) => {
    const v = i === tiles.active ? view : Object.assign(new View(), tiles.views[i], { w: r.w, h: r.h, dpr });
    ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, dpr * r.x, dpr * r.y);
    ctx.beginPath(); ctx.rect(0, 0, r.w, r.h); ctx.clip();
    drawScene(ctx, v, doc, { toggles, selected: sel, bboxOf, bg: doc._bedit ? MG_.BEDIT_BG : undefined });
    ctx.restore();
  });
  ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.lineWidth = 1; ctx.strokeStyle = '#59636e';
  for (const r of tiles.rects) ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
  const a = tiles.rects[tiles.active]; ctx.lineWidth = 2; ctx.strokeStyle = '#2b7de0'; ctx.strokeRect(a.x + 1, a.y + 1, a.w - 2, a.h - 2);
  ctx.restore();
}
function applyOptions(o) {
  opt9 = o;
  THEME.bg = o.bg; settings.cursorSize = o.cursorSize; settings.rightEnter = o.rightClick === 'enter';
  SNAP_PX = o.aperture; PICK_PX = Math.max(1, o.pickbox * 2); GRIP_PX = o.gripSize; MARKER.size = o.markerSize; MARKER.color = o.markerColor;
  if (typeof saveToggles === 'function') saveToggles();
  scheduleDraw(true);
}
async function imageFromFile() {
  const f = await pickFileDialog('image/png,image/jpeg,.png,.jpg,.jpeg');
  if (!f) return null;
  const bytes = new Uint8Array(await f.arrayBuffer());
  const sz = R9G.imageSize(bytes);
  if (!sz) { echo('Only PNG and JPEG pictures can be attached.', 'err'); return null; }
  const src = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(fr.error); fr.readAsDataURL(f); });
  let jpeg = null;
  if (sz.kind === 'png' && !(sz.depth === 8 && sz.interlace === 0 && (sz.color === 0 || sz.color === 2))) { // a copy PDF export can embed
    try { const im = new Image(); im.src = src; await im.decode(); const cvx = document.createElement('canvas'); cvx.width = sz.w; cvx.height = sz.h; const g = cvx.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, sz.w, sz.h); g.drawImage(im, 0, 0); jpeg = cvx.toDataURL('image/jpeg', 0.9); } catch { jpeg = null; }
  }
  return { src, name: f.name, pw: sz.w, ph: sz.h, jpeg };
}
const app9 = APP9.install({
  startRun: (n, f) => startRun(n, f), h, esc, echo, openDialog, closeDialog, sel, settings, get doc() { return doc; }, get: (id) => entById.get(id), isSelectable: (e) => isSelectable(e),
  applyOptions, submitInput: (t) => submitInput(t), atTextPrompt: () => !!pending && pending.kind === 'string',
  waitUserInput: () => new Promise((res) => { const c0 = resolveCount; const t = setInterval(() => { if (resolveCount !== c0 || !run) { clearInterval(t); setTimeout(res, 0); } }, 40); }),
  actionMessage: (t) => new Promise((res) => { const c = openDialog(`<div class="card-head"><span>Action message</span></div><p style="max-width:360px">${esc(t)}</p><div class="row"><span class="spacer"></span><button class="btn primary" data-ok>OK</button></div>`); dialogOnClose = () => res(); const b = c && c.querySelector && c.querySelector('[data-ok]'); if (b) b.onclick = () => closeDialog(); }),
  getView: () => R9H.getView(), setView: (v) => R9H.setView(v),
  editDoc: (fn) => { pushUndo(); fn(doc); changed(); },
  applyEdits: (ents) => { pushUndo(); for (const e of ents) updateEnt(e); changed(); },
  selectIds: (ids) => R9H.selectIds(ids), zoomToIds: (ids) => {
    let bb = null; for (const id of ids) { const e = entById.get(id); const b = e && bboxOf(e); if (b && b.every(isFinite)) bb = bb ? [Math.min(bb[0], b[0]), Math.min(bb[1], b[1]), Math.max(bb[2], b[2]), Math.max(bb[3], b[3])] : b; }
    if (bb) { const vr = view.worldRect(); if (bb[0] < vr[0] || bb[1] < vr[1] || bb[2] > vr[2] || bb[3] > vr[3]) { const m = Math.max(bb[2] - bb[0], bb[3] - bb[1], 1) * 0.3; doZoom({ window: [bb[0] - m, bb[1] - m, bb[2] + m, bb[3] + m] }); } }
  },
  isDirty: () => dirty, fileName: () => fileName, canonical: () => canon(doc),
  autosaveAll: (force) => autosaveAll(force), clearAutosave: () => clearTabAutosave(docTabs[curTab]),
  recoverDoc: (d, name, key) => recoverDoc(d, name, key),
  loadRecovered: (d, name) => { try { if (run) cancelCommand(true); replaceDoc(normalizeDoc(d), true); resetHistory(); fileName = name || 'Drawing1.2dcad'; fileHandle = null; dirty = true; updateTitle(); if (!curLayout()) zoomExtents(); echo('Recovered the automatically saved drawing. Save it to keep it.', 'ok'); } catch (e) { echo(`Recovery failed: ${e.message}`, 'err'); } },
});
{ // INSERT shows the Blocks palette (current drawing, recent, libraries) and still takes a typed name; -INSERT / CLASSICINSERT stay on the command line
  const ins1 = APPCMDS.INSERT || CMDS.INSERT; // the command that really runs (managers.js adds the attribute prompts on top of commands.js)
  CMDS['-INSERT'] = ins1; CMDS.CLASSICINSERT = ins1; APPCMDS['-INSERT'] = ins1; APPCMDS.CLASSICINSERT = ins1;
  const insPal = async (c) => { const bp = APPCMDS.BLOCKSPALETTE || CMDS.BLOCKSPALETTE; if (getVar('FILEDIA') !== 0 && !c.preset && bp && !MG_.isOpen('blocksPal')) { try { await bp(c); } catch { /* */ } } return ins1(c); };
  CMDS.INSERT = insPal; APPCMDS.INSERT = insPal;
  Object.assign(P.COMMANDS, { INSERT: 'Insert a block: the Blocks palette, or type its name', '-INSERT': 'Insert a block on the command line', CLASSICINSERT: 'Insert a block (name, point, scale, rotation)' });
  P.ALIASES['-I'] = '-INSERT';
}
app10 = APP10.install({
  h, esc, echo, openDialog, closeDialog, sel, get doc() { return doc; }, get: (id) => entById.get(id),
  findAny: (id) => { for (const L of DB.allLists(doc)) for (const e of L) if (e.id === id) return e; return null; },
  resetCaches: () => { resetGeom(); },
  clientOf: (pt) => { const r = ov.getBoundingClientRect(), [tx, ty] = tileOff(), s = view.w2s(pt[0], pt[1]); return [r.left + tx + s[0], r.top + ty + s[1]]; },
  popupMenu: (x, y, items, title) => popupMenu(x, y, items, title), answer: (t) => answerNext(t),
  palette: (id, title, o) => MG_.palette(id, title, o), isOpen: (id) => MG_.isOpen(id), closePalette: (id) => MG_.closePalette(id),
  baseName: () => baseName(fileName), fileName: () => fileName, editDoc: (fn) => { pushUndo(); fn(doc); resetGeom(); changed(); },
  inLayout: () => (curLayout() ? curLayout().name : null), setSpace: (n) => setSpace(n, { keepRun: true }), refreshTabs: () => refreshTabs(),
  publish: (names) => publishAll(false, names), onDialogClose: (f) => { dialogOnClose = f; },
  saveText: (n, t) => R9H.saveText(n, t), pickFile: (accept) => pickFileDialog(accept), selectIds: (ids) => R9H.selectIds(ids),
});
const app11 = APP11.install({
  esc, echo, openDialog, closeDialog, get doc() { return doc; }, onDialogClose: (f) => { dialogOnClose = f; },
  editDoc: (fn) => { pushUndo(); fn(doc); if (!doc.layers.find((l) => l.name === doc.current)) doc.current = '0'; resetGeom(); changed(); },
  saveText: (n, t) => R9H.saveText(n, t), pickFile: (accept) => R9H.pickFile(accept), refreshLayers: () => { renderLayers(); MG_.renderLayerMgr(); scheduleDraw(true); },
  activeVp: () => (curLayout() && doc.activeVp ? activeVp() : null),
});
app14 = APP14.install({
  cursor: () => cursorS, h, $, esc, echo, openDialog, closeDialog, get doc() { return doc; }, getVar, setVar, toggles, setToggle, settings, saveToggles, refreshChips, scheduleDraw, view, runCommand, popupMenu,
  selEnts, applyToSel, openColorPicker, rbw, UI_ACTS, ribbon: () => ribbonApi, canvasWrap: $('#canvasWrap'), get pending() { return pending; }, get running() { return !!run; },
  resolve: (v) => { if (pending) resolvePending(v); }, answer: (v, shown) => { if (!pending) return; echo(`${promptEl.textContent} ${shown}`, 'cmd'); resolvePending(v); },
  editDoc: (fn) => { pushUndo(); fn(doc); resetGeom(); changed(); }, saveText: (n, t) => R9H.saveText(n, t),
  pickFileBytes: async (accept) => { const f = await pickFileDialog(accept); return f ? { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) } : null; },
  anchorRect: (act) => { for (const [k, el] of ribbonIndex) if (k.endsWith(`/${act}`) && el.getBoundingClientRect) return el.getBoundingClientRect(); return { left: 200, bottom: 120 }; },
});
// ---- round 15: app-level commands and screens (web/app15.js) and the context for web/r15.js
const A15 = {
  h, esc, echo, openDialog, closeDialog, APPCMDS, get doc() { return doc; }, getVar, setVar, toggles, setToggle, settings, refreshChips, scheduleDraw, view, runCommand, popupMenu,
  startRun: (name, fn) => startRun(name, fn), openColorPicker: (anchor, cur, byLayer, onPick) => openColorPicker(anchor, cur, byLayer, onPick),
  anchorRect: (act) => { for (const [k, el] of ribbonIndex) if (k.endsWith(`/${act}`) && el.getBoundingClientRect) return el.getBoundingClientRect(); return { left: 300, bottom: 160, top: 140, right: 340 }; },
  editDoc: (fn) => { pushUndo(); fn(doc); if (!doc.layers.find((l) => l.name === doc.current)) doc.current = '0'; resetGeom(); changed(); }, refreshLayers: () => refreshLayers(),
  setCmdText: (t) => { cmdIn.value = t; cmdIn.focus(); updateAC(); }, isSelectable: (e) => isSelectable(e), pendingSelect: () => !!(pending && pending.kind === 'select'), applyIds: (ids) => applyIds(ids, false),
  selectIds: (ids) => { sel.clear(); for (const id of ids) if (entById.has(id) && isSelectable(entById.get(id))) sel.add(id); selChanged(); }, getClip: () => getClip(), get recorder() { return app9.recorder; },
  selEnts: () => selEnts(), clearSel: () => { sel.clear(); selChanged(); }, tabKey: () => (onStart ? -1 : curTab) + ':' + fileName,
  undo: (q) => undo(q), redo: (q) => redo(q), undoDepth: () => undoStack.length, redoDepth: () => redoStack.length, afterRun: (fn) => setTimeout(fn, 0),
  undoCtl: (o) => { if (o) { if (o.mode) { undoCtl.mode = o.mode; if (o.mode === 'None') { undoStack = []; redoStack = []; } else if (o.mode === 'One') undoStack.splice(0, Math.max(0, undoStack.length - 1)); } if (o.auto != null) undoCtl.auto = o.auto; } return { ...undoCtl }; },
  undoGroup: (k) => {
    if (k === 'begin') { undoCtl.group = undoStack.length; return true; }
    if (k === 'end') { if (undoCtl.group == null) echo('No UNDO BEgin to end.'); undoCtl.group = null; return true; }
    if (k === 'mark') { undoCtl.marks.push(undoStack.length); return true; }
    if (k === 'hasMark') return undoCtl.marks.length > 0;
    if (k === 'back') { const t = undoCtl.marks.length ? undoCtl.marks.pop() : 0; const names = []; while (undoStack.length > t) names.push(undo(true)); echo(names.length ? names.join(' ') : 'Nothing to undo.'); if (t) echo('Mark encountered'); return true; }
    return false;
  },
  curLayout: () => curLayout(), plotState: () => plotState(), applyPlot: (st) => applyPlotToLayout(st), pickFile: async (accept) => { const f = await pickFileDialog(accept); return f ? { name: f.name, text: await f.text() } : null; },
  parseDXF: (t) => { if (!DXF) throw new Error('The DXF reader is still loading; try again.'); return DXF.parseDXF(t); }, fileName: () => fileName, updateFields: () => queueFields(), canonical: () => canon(doc), resetGeom: () => resetGeom(),
  openRecovered: async (f, fix) => { const D = await loadDXF(); let d; try { d = /\.dxf$/i.test(f.name) ? D.parseDXF(f.text) : JSON.parse(f.text); } catch (e) { echo(`Could not read ${f.name}: ${e.message}`, 'err'); return; } fix(d); const nd = normalizeDoc(d); if (!pristine()) newTab(f.name); fileName = f.name.replace(/\.(dxf|json)$/i, '.2dcad'); untitled = false; dirty = true; resetHistory(); replaceDoc(nd, true); updateTitle(); if (!curLayout()) zoomExtents(); },
  setLayerVis: (fn) => { for (const L of doc.layers) L.visible = !!fn(L.name); resetGeom(); scheduleDraw(true); schedulePanels(); },
  activeVp: () => activeVp(), mspace: () => mspace, getView: () => ({ cx: view.cx, cy: view.cy, scale: view.scale }), pickAt: (p, t) => pickAt(p, t),
  addToSpace: (space, ents) => { if (space === 'model') { (LY.isSwapped(doc) ? doc._model : doc.ents).push(...ents); } else { const L = LY.findLayout(doc, space); if (L) (L.ents === null ? doc.ents : (L.ents = L.ents || [])).push(...ents); } resetGeom(); changed(); },
  setMaxVp: (vp, back) => {
    if (vp) { const r = LY.vpModelRect(vp); vpMaxRect = r; setSpace('Model'); view.fit(r, 0); echo('Maximized viewport: model space through it (VPMIN returns).'); scheduleDraw(true); return; }
    vpMaxRect = null; if (back) { setSpace(back.layout); if (back.vp) enterVp(back.vp); }
  },
  newFromTemplate: (t) => newFromTemplate(t), insertMatrix: (e, b) => { const base = b.base || [0, 0]; return G.matMul(G.matTranslate(e.x || 0, e.y || 0), G.matMul(G.matRotate(e.rot || 0), G.matMul(G.matScaleXY(e.sx ?? 1, e.sy ?? 1), G.matTranslate(-base[0], -base[1])))); },
  writeDXF2000: (d) => (DXF ? DXF.writeDXF(d, { version: 'R2000' }) : ''), writeFile: (n, d, desc, mime, ext, hd) => writeFile(n, d, desc, mime, ext, hd),
  imageFiles: (d) => { const out = []; let i = 0; const walk = (list) => { for (const e of list || []) if (e.type === 'image' && typeof e.src === 'string' && e.src.startsWith('data:')) { const m = /^data:image\/(png|jpe?g);base64,(.*)$/.exec(e.src); if (m) { const bin = atob(m[2]); const b = new Uint8Array(bin.length); for (let k = 0; k < bin.length; k++) b[k] = bin.charCodeAt(k); out.push({ name: `${e.name || `image${++i}`}.${m[1] === 'png' ? 'png' : 'jpg'}`.replace(/[\\/:*?"<>|]/g, '_'), data: b }); } } }; walk(d.ents); for (const L of d.layouts || []) walk(L.ents); return out; },
  acOptions: (o) => { if (o) { if (o.forget) { acStore.map = {}; acStore.counts = {}; P.AC_OPTS.corrections = {}; } for (const k of ['mid', 'autocorrect', 'times', 'synonyms', 'content']) if (o[k] != null) acOpts[k] = o[k]; P.AC_OPTS.mid = acOpts.mid !== false; P.AC_OPTS.synonyms = acOpts.synonyms !== false; saveAc(); } return { mid: acOpts.mid !== false, synonyms: acOpts.synonyms !== false, ...acOpts }; },
  saveView: () => saveView(), realtimeZoom: (c) => c.rtzoom('Press ESC or ENTER to exit, or right-click to display shortcut menu'), zoomRel: (k) => { saveView(); view.zoomAt(view.w / 2, view.h / 2, k); scheduleDraw(true); }, extents: () => drawingExtents(),
  makeGroup: (ids, desc) => { if (!ids.length) return; doc.groups = [...(doc.groups || []), { name: GP.anonName(doc), ids: ids.slice(), unnamed: true, desc }]; },
  dimAssoc: (n) => withDimRefs(n),
};
app15h = A15; setR15App(A15);
{ // the recent-commands button on the command line (the commands typed lately, newest first)
  const row = $('#cmdRow'), hb = $('#cmdHistBtn');
  if (row && hb && typeof row.insertBefore === 'function') {
    const b = h('button', { class: 'mini', id: 'cmdRecent', title: 'Recent commands' }, ICONS.chevDown || '▾');
    b.addEventListener('click', () => { const r = b.getBoundingClientRect(); const list = recentCmds.slice(0, 10); popupMenu(r.left, r.top - 26 * Math.max(1, list.length) - 30, list.length ? list.map((n) => ({ label: n, run: () => { if (run) cancelCommand(true); runCommand(n); } })) : [{ label: 'No commands yet', disabled: true }], 'Recent commands'); });
    row.insertBefore(b, hb);
  }
}
APP15.install(A15);
Object.assign(A15, { tabDoc: (i) => (i === curTab && !onStart ? doc : docTabs[i] && docTabs[i].doc), activateTab: (i, space) => { activateTab(i); if (space) setSpace(space); }, onDialogClose: (f) => { dialogOnClose = f; }, saveText: (n, t) => R9H.saveText(n, t), rbw, UI_ACTS, ribbon: () => ribbonApi, resolve: (v) => { if (pending) { echoInput(typeof v === 'string' ? v : ''); resolvePending(v); } }, canvasWrap: $('#canvasWrap'),
  startGripAt: (g, kw) => { const L = gripList(); const gg = L.find((x) => x.id === g.id && x.kind === g.kind && x.i === g.i) || g; startGrip(gg); if (kw) Promise.resolve().then(() => { if (pending) resolvePending(kw); }); } });
Object.defineProperty(A15, 'running', { get: () => !!run });
app16h = APP16.install(A15); LY.NEWVP.layers = () => doc.layers; setR16App(A15);
const A17 = Object.assign(A15, { tabsList: () => docTabs, closeTab: (i) => closeTab(i), curTabIndex: () => (onStart ? -1 : curTab), fileSave: (as) => fileSave(as), isDirty: () => dirty,
  offerRecovery: (always) => app9.offerRecovery(always), resize: () => resize(), historyText: () => [...histEl.childNodes].map((n) => n.textContent).join('\n'), viewRect: () => view.worldRect(),
  pickFileBytes: async (accept) => { const f = await pickFileDialog(accept); return f ? { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) } : null; }, setSpace: (n) => setSpace(n), cmdIn, histEl, promptEl, recentCmds: () => recentCmds.slice() });
const app17h = APP17.install(A17); app17keys = app17h.keys;
app18h = APP18.install(Object.assign(A17, { dwgVersion: () => dwgVersion, loadFile: (f, hd) => loadFile(f, hd), saveNamed: (n, v) => saveNamed(n, v), fileOpenDialog: () => fileOpen(), recentHandle: (n) => SH.recentHandle(n), recentList: () => SH.recentList(), keepThumbFor: (n, u) => SH.keepThumb(n, u),
  get runGrip() { return run && run.grip ? run.grip : null; }, cancelRun: () => { if (run) cancelCommand(true); }, gripMenu: (g) => (app16h && app16h.gripMenu ? app16h.gripMenu(g) : []), drawEntOn: (c, e, o) => drawEnt(c, view, e, doc, o),
  isSel: (id) => sel.has(id), tip, dynEl, readOnlyNext: () => { roNext = true; } }));
Object.assign(P.COMMANDS, APP18.R18_DESCS); for (const [a, cm] of Object.entries(APP18.R18_ALIASES)) P.ALIASES[a] = cm; { const on16 = app16h.onNew; app16h.onNew = (n) => app17h.onNew(on16(n)); }
Object.assign(P.COMMANDS, APP17.R17_DESCS);
for (const [a, cm] of Object.entries(APP17.R17_ALIASES)) P.ALIASES[a] = cm;
for (const k of ['-BOUNDARY', '-OVERKILL', '-HATCHEDIT', '-LINETYPE', '-LWEIGHT']) delete P.ALIASES[k]; P.ALIASES['-LT'] = '-LINETYPE'; P.ALIASES['-LTYPE'] = '-LINETYPE'; P.ALIASES['-LW'] = '-LWEIGHT'; P.ALIASES['-BO'] = '-BOUNDARY'; Object.assign(P.COMMANDS, { BOUNDARY: 'Boundary Creation dialog', '-BOUNDARY': 'Boundaries on the command line', OVERKILL: 'Delete Duplicate Objects dialog', '-OVERKILL': 'Delete duplicates on the command line' });
Object.assign(P.COMMANDS, R16_DESCS);
for (const [a, cm] of Object.entries(R16_ALIASES)) P.ALIASES[a] = cm;
delete P.ALIASES['-DIMSTYLE']; Object.assign(P.COMMANDS, { '-DIMSTYLE': 'Dimension styles on the command line', DIMSTYLE: 'Dimension Style Manager', BLOCK: 'Block Definition dialog', PURGE: 'Purge dialog: remove unused named objects' });
for (const [a, cm] of Object.entries(R15_ALIASES)) { const t = P.ALIASES[cm] && !APPCMDS[cm] && !CMDS[cm] ? P.ALIASES[cm] : cm; P.ALIASES[a] = t; }
delete P.ALIASES.LAYERP; // LAYERP is its own command now (layer previous)
// round 21: STYLE, ATTDEF, TABLESTYLE and TABLE open dialogs; the dashed names keep the command-line prompts
const app21h = APP21.install(A17);
for (const k of ['-STYLE', '-ATTDEF', '-TABLESTYLE', '-TABLE']) delete P.ALIASES[k];
Object.assign(P.COMMANDS, APP21.R21_DESCS); if (!P.COMMANDS.ATTMODE) P.VARNAMES.set('ATTMODE', VDEF.get('ATTMODE')[4]); for (const [a, cm] of Object.entries(APP21.R21_ALIASES)) P.ALIASES[a] = cm;
// round 22: LISP add-ons (APPLOAD, typed LISP, C:NAME commands)
lispH = installLisp({
  pickFiles: window.__twodcadNative ? (acc, many) => pickFilesDialog(acc, many) : undefined,
  get doc() { return doc; }, cmds: CMDS, descs: P.COMMANDS, aliases: P.ALIASES,
  commandFn: (n) => APPCMDS[n] || CMDS[n] || (IMMEDIATE[n] ? () => IMMEDIATE[n]() : null),
  resolveCommand: (s) => P.resolveCommand(s),
  startRun: (name, fn, o) => startRun(name, fn, o),
  getVar: (n) => getVar(n), setVar: (n, v) => setVar(n, v),
  echo: (t, cls) => echo(t, cls), alert: (t) => { try { window.alert(t); } catch { echo(t); } },
  openDialog: (html) => openDialog(html), closeDialog: () => closeDialog(),
  sel, selChanged: () => selChanged(), pickAt: (p) => pickAt(p), isSelectable: (e) => isSelectable(e),
  fileName: () => fileName,
});
for (const k of ['QUICKCALC', 'FILTER', 'PASTESPEC', 'MLEADERSTYLE', 'TOLERANCE', 'XBIND', 'REDRAWALL', 'ACTUSERMESSAGE', 'ACTUSERINPUT', 'ARRAYPATH', 'ARRAYEDIT', 'ARRAYCLASSIC', 'ADDSELECTED', 'OOPS', 'MREDO', 'PAGESETUP', 'DWGPROPS', 'AUDIT', 'RECOVER',
  'LAYWALK', 'LAYDEL', 'LAYCUR', 'COPYTOLAYER', 'LAYERP', 'LAYVPI', 'LAYTRANS', 'CHSPACE', 'VPMAX', 'VPMIN', 'VPCLIP', 'QNEW', 'BATTMAN', 'ETRANSMIT', 'INPUTSEARCHOPTIONS', 'COLOR', 'RENAME']) if (!P.COMMANDS[k]) P.COMMANDS[k] = k;
// round 23: the fourth pass (dimension variables as style overrides, -STYLE, -DIMSTYLE, -PLOT, LAYOUT, -VPORTS)
app23h = APP23.install(Object.assign(A17, { plotTo: (st, n) => plotTo(st, n), plotStateFor: (L) => plotStateFor(L), fileName: () => fileName, pickFile: (acc) => R9H.pickFile(acc), saveText: (n, t) => R9H.saveText(n, t),
  parseDXF: (t) => (DXF ? DXF.parseDXF(t) : null), P, r21: app21h }));
Object.assign(P.COMMANDS, APP23.R23_DESCS);
let vpMaxRect = null;
/** New drawing from a template: a built-in name, a kept template { name, doc }, a file { name, text }, or null (no template). */
function newFromTemplate(t) {
  newTab(`Drawing${++drawSeq}.dwg`);
  let d = null;
  try {
    if (t && typeof t === 'object' && t.doc) d = normalizeDoc(JSON.parse(JSON.stringify(t.doc)));
    else if (t && typeof t === 'object' && t.text) d = normalizeDoc(/^\s*0\s*\r?\n\s*SECTION/.test(t.text) ? (DXF ? DXF.parseDXF(t.text) : JSON.parse(t.text)) : JSON.parse(t.text));
    else if (t === '2dcad-imperial.dwt') { d = newDoc(); d.units = { ...X14.UNITS_DEFAULT, lunits: 4, luprec: 4, insunits: 1 }; d.vars = { ...(d.vars || {}), MEASUREMENT: 0, LIMMAX: [12, 9], SNAPUNIT: [0.5, 0.5], GRIDUNIT: [0.5, 0.5] }; for (const L of d.layouts || []) L.paper = { ...L.paper, size: 'Tabloid' }; }
    else if (t === '2dcad-blank.dwt') { d = newDoc(); d.layouts = LY.ensureLayouts({}, { titleBlock: false }).layouts; }
    else if (t === null) { d = newDoc(); d.layouts = LY.ensureLayouts({}, { titleBlock: false }).layouts; }
  } catch (e) { echo(`Template not read: ${e.message}`, 'err'); d = null; }
  if (d) { d.ents = (d.ents || []).filter((e) => e); replaceDoc(d, true); resetHistory(); }
  echo(`New drawing${t ? ` from ${typeof t === 'string' ? t : t.name}` : ' with no template'}.`, 'ok');
}
Object.assign(R9H, {
  getVar: (n) => getVar(n),
  getView: () => ({ space: curLayout() ? curLayout().name : 'model', cx: view.cx, cy: view.cy, scale: view.scale, w: view.w, h: view.h }),
  setView: (v) => {
    const here = curLayout() ? curLayout().name : 'model';
    if (v.space && String(v.space).toLowerCase() !== String(here).toLowerCase()) { if (!setSpace(v.space, { keepRun: true })) return; }
    else if (mspace && v.space !== 'model') exitVp({ keepRun: true });
    if (v.scale > 0) { saveView(); view.cx = v.cx; view.cy = v.cy; view.scale = v.scale; }
    if (v.ucs) doc.ucs = { ...v.ucs };
    scheduleDraw(true);
  },
  viewDialog: () => app9.viewDialog(), findDialog: () => app9.findDialog(), options: () => { app9.optionsDialog(); if (app16h) app16h.extendOptions(); if (app21h) app21h.extendOptions(); },
  tiles: (cfg) => setTiles(cfg), tilesInfo: () => (tiles ? R9G.TILE_LABELS[tiles.cfg] : 'Single'),
  pickFile: async (accept) => { const f = await pickFileDialog(accept); return f ? { name: f.name, text: await f.text() } : null; },
  pickImage: () => imageFromFile(),
  saveText: async (name, text) => { try { await writeFile(name, text, 'Text file', 'text/plain', `.${(name.split('.').pop() || 'txt')}`, null); echo(`Wrote ${name}.`, 'ok'); } catch (e) { if (e.name !== 'AbortError') echo(`Could not write ${name}: ${e.message}`, 'err'); } },
  runScript: (t) => app9.runScript(t), record: () => app9.recorder.start(), stopRecord: () => app9.recorder.stop(),
  selectIds: (ids) => { sel.clear(); for (const id of ids) if (entById.has(id)) sel.add(id); selChanged(); },
});
IMAGES.onLoad = () => scheduleDraw(true);
void RENDER;

// ------------------------------------------------------------------ boot
RENDER.transp = toggles.transp !== false;
buildChrome();
new ResizeObserver(resize).observe(wrap);
resize();
view.fit([0, 0, 297, 210]);
reindex(); renderLayers(); renderProps(); updateTitle(); showPrompt(); refreshVpCtl();
// the command history starts empty, as in AutoCAD (the input's placeholder says where to type)
dwgStatus(); // ask once at start-up whether DWG conversion is available
cmdIn.focus();
app9.offerRecovery().catch((e) => console.error(e));
// STARTMODE 1: open on the Start tab with no drawing; Drawing1 waits behind it until New or the first drawing action
if (getVar('STARTMODE') === 1 && typeof window.location !== 'undefined' && !/[?&]nostart\b/.test(String(window.location.search || '')) && pristine()) { docTabs[0].phantom = true; activateTab(-1); shell.renderTabs(); }

// small debugging/automation hook
window.twodcad = { p1: { autosaveAll: (f) => autosaveAll(f), setLossAsk: (f) => { lossAsk = f; }, tabs: () => docTabs, recoverDoc: (d, n, k) => recoverDoc(d, n, k) }, lisp: lispH, get r21() { return app21h; }, get doc() { return doc; }, setCurrentLayer: (n) => setCurrentLayer(n), get promptLine() { return pending ? promptHist : ''; }, get startPhantom() { return !!(docTabs[0] && docTabs[0].phantom); }, get r18() { return app18h; }, get fileName() { return fileName; }, get dwgVersion() { return dwgVersion; }, runCommand, loadFile, submitInput, view, zoomExtents, sel, startGrip, toggles, settings, get prompt() { return promptText(); }, get running() { return run ? run.name : null; },
  get r16() { return app16h; }, uiActs: UI_ACTS, ribbon: ribbonIndex, get ribbonApi() { return ribbonApi; }, tabs: { list: () => docTabs, get current() { return onStart ? -1 : curTab; }, activate: (i) => activateTab(i), close: (i) => closeTab(i), new: () => fileNew() }, cleanScreen, selChanged, get clipboard() { return getClip(); }, canvasMenu, palettes: palState, get docks() { return DK; }, resetPalettes,
  setSpace, enterVp, exitVp, get mspace() { return mspace; }, get layout() { return curLayout(); }, get lastPlot() { return lastPlot; }, plotTo, publishAll, plotState,
  get paperView() { return paperView; }, closeDialog, mg: MG_, props: { fields: () => MG_.propFields(), edit: (k, v) => MG_.editProp(k, v) }, qselect: (crit) => MG_.qselectApply(crit),
  layers: { set: (names, patch) => MG_.setLayerProps(names, patch), open: () => MG_.openLayerMgr(), merge: (from, to) => MG_.mergeInto(from, to) }, isSelectable: (e) => isSelectable(e), pickAt: (p) => pickAt(p), canonical: () => canon(doc), get selVp() { return selVp; },
  get snapShown() { return snapShown; }, get effPt() { return effPt; }, get acquired() { return acquired.map((q) => q.slice()); }, get trackInfo() { return trackInfo; }, drawOverlay: () => drawOverlay(),
  runScript: (t) => app9.runScript(t), app9, r9: R9H, app10, r10: R10H, app11, r14: { getVar, setVar, get app14() { return app14; }, findSnap: (p, base) => findSnap(p, undefined, base), resetExt: () => { extAcq = []; }, plotOpts: (st) => plotOpts(st) }, get tiles() { return tiles; }, activateTile: (i) => activateTile(i),
  // benchmark / test hooks (test/bench.mjs, test/e2e.test.mjs)
  perf: { setDoc: (d) => { replaceDoc(normalizeDoc(d), true); resetHistory(); }, findSnap: (p, only) => findSnap(p, only), pickAt: (p, t) => pickAt(p, t), pickAllAt: (p) => pickAllAt(p),
    boxSelect: (a, b, force) => { sel.clear(); boxSelect(a, b, false, force); return sel.size; }, polySelect: (pts, mode) => { sel.clear(); polySelect(pts, mode, false); return sel.size; },
    drawBase: () => { needBase = true; drawNow(); }, extents: () => drawingExtents(), pushUndo: () => pushUndo(), undo: () => undo(), redo: () => redo(),
    resetCaches: () => { resetGeom(); }, get undoDepth() { return undoStack.length; },
    /** Spatial index check: every object indexed under its current box, nothing extra. Returns a problem text or ''. */
    checkIndex: () => { const ix = sidx(); if (ix.size !== doc.ents.length) return `index holds ${ix.size}, doc ${doc.ents.length}`; for (const e of doc.ents) { if (!ix.has(e)) return `missing ${e.id}`; const b = bboxOf(e); if (b && !ix.query(b).includes(e)) return `misplaced ${e.id}`; } return ''; },
    writeAs: async (name, fmt, ver) => { let out = ''; const hd = { name, createWritable: async () => ({ write: async (d) => { out += typeof d === 'string' ? d : new TextDecoder().decode(d); }, close: async () => {} }) }; await writeAs(name, fmt, ver, hd); return out; } } };
