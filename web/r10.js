// 2DCAD — round 10 commands: dynamic block authoring (BPARAMETER, BACTION, BVSTATE, BVHIDE, BVSHOW, BVMODE,
// BLOOKUPTABLE), PDF underlays (PDFATTACH, PDFCLIP, PDFADJUST, PDFSNAP), fields (FIELD, UPDATEFIELD, FIELDDISPLAY),
// sheet sets (SHEETSET / SSM), data extraction (DATAEXTRACTION / DX) and COUNT.
// Screens and files go through HOOKS, filled in by app10.js / app.js.
import * as G from './geom.js';
import * as P from './cmdparse.js';
import * as DB from './dynblock.js';
import * as PR from './pdfread.js';
import * as FL from './fields.js';
import { CMDS } from './commands.js';

const { fmt } = P;
const isPt = (v) => Array.isArray(v) && typeof v[0] === 'number';
const L = (p, q) => ({ type: 'line', x1: p[0], y1: p[1], x2: q[0], y2: q[1] });
const rectPl = (a, b) => ({ type: 'polyline', closed: true, pts: [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]] });

/** Filled in by the app: pickBinary, saveText, sheetSet, dataExtraction, lookupDialog, fieldCtx, selectIds, publish, fieldDialog. */
export const HOOKS = {};
const R10 = {};

const bedit = (c) => { const S = c.doc._bedit; if (!S) c.msg('This command works in the block editor (BEDIT).'); return S; };
const dynOfS = (S) => S.dyn || { params: [], actions: [] };
const setDyn = (c, fn) => c.editDoc((d) => { const D = JSON.parse(JSON.stringify(dynOfS(d._bedit))); fn(D, d._bedit); d._bedit.dyn = D; refreshVis(d._bedit); });
/** Objects hidden on screen in the editor: those hidden in the current visibility state (BVMODE 0). */
export function refreshVis(S) {
  const vis = S.dyn && S.dyn.params.find((p) => p.type === 'visibility');
  if (!vis || !vis.states || !vis.states.length) { delete S.vhide; delete S.vstate; return; }
  if (!vis.states.some((s) => s.name === S.vstate)) S.vstate = vis.states[0].name;
  const st = vis.states.find((s) => s.name === S.vstate);
  if (S.bvmode === 1 || !st.hidden.length) delete S.vhide; else S.vhide = st.hidden.slice();
}
async function askNum(c, prompt, def) {
  for (;;) {
    const v = await c.string(`${prompt}${def != null ? ` <${fmt(def)}>` : ''}:`, def != null ? { default: String(def) } : {});
    if (v === null || v === undefined || v === '') return def ?? null;
    const n = parseFloat(v); if (isFinite(n)) return n;
    c.msg('Requires a number.');
  }
}
async function askVset(c, what, toInternal = (x) => x) {
  const k = await c.keyword(`Enter ${what} value set type [None/List/Increment] <None>:`, ['None', 'List', 'Increment'], 'None');
  if (k === 'List') {
    const s = await c.string(`Enter list of ${what} values (separated by commas):`, { spaces: true });
    const list = String(s || '').split(/[,;\s]+/).map(parseFloat).filter(isFinite).map(toInternal).sort((a, b) => a - b);
    return list.length ? { type: 'list', list } : undefined;
  }
  if (k === 'Increment') {
    const incr = await askNum(c, `Enter ${what} increment`, 10); const min = await askNum(c, `Enter minimum ${what}`, 0); const max = await askNum(c, `Enter maximum ${what}`, 1000);
    if (!(incr > 0) || !(max >= min)) { c.msg('The increment must be positive and the maximum at least the minimum.'); return undefined; }
    return { type: 'incr', incr: toInternal(incr), min: toInternal(min), max: toInternal(max) };
  }
  return undefined;
}

// ------------------------------------------------------------------ dynamic block authoring
R10.BPARAMETER = async (c) => {
  const S = bedit(c); if (!S) return;
  const kws = ['Linear', 'Point', 'Rotation', 'Flip', 'Visibility', 'looKup'];
  const k = await c.keyword('Enter parameter type [Linear/Point/Rotation/Flip/Visibility/looKup] <Linear>:', kws, 'Linear'); if (!k) return;
  const type = k === 'looKup' ? 'lookup' : k.toLowerCase();
  const dyn = dynOfS(S);
  if (type === 'visibility' && dyn.params.some((p) => p.type === 'visibility')) { c.msg('This block already has a visibility parameter; add states with BVSTATE.'); return; }
  let name = DB.nextParamName(dyn, type), vset;
  const first = async (prompt, opts = {}) => {
    const kw = ['Name', ...(opts.vset ? ['Value set'] : [])];
    for (;;) {
      const v = await c.point(`${prompt} or [${kw.join('/')}]:`, { keywords: kw });
      if (v === 'Name') { const n = await c.string(`Enter parameter name <${name}>:`, { default: name, spaces: true }); if (n && !DB.paramOf(dyn, String(n).trim())) name = String(n).trim(); else if (n) c.msg('That name is in use.'); continue; }
      if (v === 'Value set') { vset = await opts.vset(); continue; }
      return isPt(v) ? v : null;
    }
  };
  let param = null;
  if (type === 'linear') {
    const p1 = await first('Specify start point', { vset: () => askVset(c, 'distance') }); if (!p1) return;
    const p2 = await c.point('Specify endpoint:', { base: p1, preview: (q) => [L(p1, q)] }); if (!isPt(p2)) return;
    if (Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) < 1e-9) { c.msg('The two points must differ.'); return; }
    param = { name, type, p1, p2 };
  } else if (type === 'point') {
    const p = await first('Specify parameter location'); if (!p) return; param = { name, type, p };
  } else if (type === 'rotation') {
    const cp = await first('Specify base point', { vset: () => askVset(c, 'angle', (d) => (d * Math.PI) / 180) }); if (!cp) return;
    const r = await c.dist('Specify radius of parameter:', { base: cp }); if (typeof r !== 'number' || !(r > 0)) return;
    const a0 = await c.angle('Specify default rotation angle <0>:', { base: cp, default: 0 }); if (typeof a0 !== 'number') return;
    param = { name, type, c: cp, r, a0 };
  } else if (type === 'flip') {
    const p1 = await first('Specify base point of reflection line'); if (!p1) return;
    const p2 = await c.point('Specify end point of reflection line:', { base: p1, preview: (q) => [L(p1, q)] }); if (!isPt(p2)) return;
    param = { name, type, p1, p2 };
  } else if (type === 'visibility') {
    const p = await first('Specify parameter location'); if (!p) return;
    param = { name, type, p, states: [{ name: 'VisibilityState0', hidden: [] }] };
  } else {
    const p = await first('Specify parameter location'); if (!p) return;
    param = { name, type, p, cols: [], rows: [] };
  }
  if (vset) param.vset = vset;
  setDyn(c, (D) => { D.params.push(param); D.actions = D.actions || []; });
  const next = { linear: 'Give it an action with BACTION (Stretch or Move).', point: 'Give it an action with BACTION (Move or Stretch).', rotation: 'Give it a Rotate action with BACTION.', flip: 'Give it a Flip action with BACTION.',
    visibility: 'Add states with BVSTATE and choose what each shows with BVHIDE / BVSHOW.', lookup: 'Fill in its table with BLOOKUPTABLE.' }[type];
  c.msg(`${name} added. ${next}`);
};

async function pickParam(c, dyn, prompt = 'Select parameter') {
  if (!dyn.params.length) { c.msg('The block has no parameters yet (BPARAMETER).'); return null; }
  for (;;) {
    const v = await c.point(`${prompt} or [Name]:`, { keywords: ['Name'] });
    if (v === 'Name') { const n = await c.string(`Enter parameter name (${dyn.params.map((p) => p.name).join(', ')}):`, { spaces: true }); const p = DB.paramOf(dyn, String(n || '').trim()); if (p) return p; c.msg('No parameter by that name.'); continue; }
    if (!isPt(v)) return null;
    const p = DB.paramAt(dyn, v, c.pickTol() * 2); if (p) return p;
    c.msg('No parameter there.');
  }
}
R10.BACTION = async (c) => {
  const S = bedit(c); if (!S) return;
  const dyn = dynOfS(S);
  const p = await pickParam(c, dyn); if (!p) return;
  c.msg(DB.describe(p));
  if (p.type === 'lookup') return R10.BLOOKUPTABLE(c, p);
  if (p.type === 'visibility') { c.msg('A visibility parameter works through its states: BVSTATE, BVHIDE, BVSHOW.'); return; }
  const types = DB.ACTIONS_FOR[p.type];
  let type = types[0];
  if (types.length > 1) { const k = await c.keyword(`Enter action type [Move/Stretch] <${type === 'move' ? 'Move' : 'Stretch'}>:`, ['Move', 'Stretch'], type === 'move' ? 'Move' : 'Stretch'); if (!k) return; type = k.toLowerCase(); }
  const act = { name: DB.nextActionName(dyn, type), type, param: p.name, ids: [] };
  if (p.type === 'linear') {
    const v = await c.point('Specify parameter point to associate with action or enter [sTart point/Second point] <Second>:', { keywords: ['sTart point', 'Second point'], default: 'Second point' });
    if (v === null || v === undefined) return;
    act.end = v === 'sTart point' || (isPt(v) && Math.hypot(v[0] - p.p1[0], v[1] - p.p1[1]) < Math.hypot(v[0] - p.p2[0], v[1] - p.p2[1])) ? 'p1' : 'p2';
  }
  if (type === 'stretch') {
    const a = await c.point('Specify first corner of stretch frame:'); if (!isPt(a)) return;
    const b = await c.point('Specify opposite corner:', { base: a, preview: (q) => [rectPl(a, q)] }); if (!isPt(b)) return;
    act.frame = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
    c.msg('Specify objects to stretch.');
  }
  c.__sel = true;
  const ids = await c.select('Select objects:');
  if (!ids || !ids.length) { c.msg('No objects selected; no action added.'); return; }
  act.ids = ids.slice();
  setDyn(c, (D) => { D.actions.push(act); });
  c.msg(`${act.name} (${type}) added to ${p.name} with ${ids.length} object(s).`);
};
const visParam = (S) => (S.dyn ? S.dyn.params.find((p) => p.type === 'visibility') : null);
R10.BVSTATE = async (c) => {
  const S = bedit(c); if (!S) return;
  if (!visParam(S)) { c.msg('Add a visibility parameter first (BPARAMETER Visibility).'); return; }
  const states = () => visParam(c.doc._bedit).states;
  const cur = () => c.doc._bedit.vstate || states()[0].name;
  const k = await c.keyword(`Enter an option [New/Set/Rename/Delete/List] <Set>:`, ['New', 'Set', 'Rename', 'Delete', 'List'], 'Set'); if (!k) return;
  const names = () => states().map((s) => s.name);
  const ask = async (prompt, def) => { const n = await c.string(`${prompt} <${def}>:`, { default: def, spaces: true }); return n == null ? null : String(n).trim() || def; };
  if (k === 'List') { c.msg(`Visibility states: ${names().map((n) => (n === cur() ? `${n} (current)` : n)).join(', ')}`); return; }
  if (k === 'New') {
    let i = states().length; while (names().includes(`VisibilityState${i}`)) i++;
    const n = await ask('Enter name of new visibility state', `VisibilityState${i}`); if (!n) return;
    if (names().includes(n)) { c.msg('A state with that name exists.'); return; }
    const m = await c.keyword('Visibility of existing objects in the new state [Hide all/Show all/Keep current] <Keep current>:', ['Hide all', 'Show all', 'Keep current'], 'Keep current'); if (!m) return;
    const curHidden = (states().find((s) => s.name === cur()) || { hidden: [] }).hidden;
    const hidden = m === 'Hide all' ? c.doc.ents.map((e) => e.id) : m === 'Show all' ? [] : curHidden.slice();
    setDyn(c, (D, SS) => { D.params.find((p) => p.type === 'visibility').states.push({ name: n, hidden }); SS.vstate = n; });
    c.msg(`Visibility state "${n}" added and made current.`); return;
  }
  const which = await ask(`Enter visibility state name (${names().join(', ')})`, cur()); if (!which) return;
  const hit = names().find((n) => n.toLowerCase() === which.toLowerCase());
  if (!hit) { c.msg('No visibility state by that name.'); return; }
  if (k === 'Set') { c.editDoc((d) => { d._bedit.vstate = hit; refreshVis(d._bedit); }); c.msg(`Current visibility state: ${hit}.`); return; }
  if (k === 'Rename') {
    const nn = await ask('Enter new name', hit); if (!nn || nn === hit) return;
    if (names().includes(nn)) { c.msg('A state with that name exists.'); return; }
    setDyn(c, (D, SS) => {
      const v = D.params.find((p) => p.type === 'visibility'); v.states.find((s) => s.name === hit).name = nn;
      for (const lk of D.params.filter((p) => p.type === 'lookup')) { const ci = lk.cols.indexOf(v.name); if (ci >= 0) for (const r of lk.rows) if (r.vals[ci] === hit) r.vals[ci] = nn; }
      if (SS.vstate === hit) SS.vstate = nn;
    });
    c.msg(`Renamed to "${nn}".`); return;
  }
  if (k === 'Delete') {
    if (states().length < 2) { c.msg('A visibility parameter needs at least one state.'); return; }
    setDyn(c, (D) => { const v = D.params.find((p) => p.type === 'visibility'); v.states = v.states.filter((s) => s.name !== hit); });
    c.msg(`Visibility state "${hit}" deleted.`);
  }
};
async function bvShowHide(c, hide) {
  const S = bedit(c); if (!S) return;
  if (!visParam(S)) { c.msg('Add a visibility parameter first (BPARAMETER Visibility).'); return; }
  c.__sel = true;
  const ids = await c.select(`Select objects to ${hide ? 'hide' : 'make visible'}:`); if (!ids || !ids.length) return;
  const k = await c.keyword(`${hide ? 'Hide' : 'Show'} for current state or [All visibility states] <Current>:`, ['Current', 'All visibility states'], 'Current'); if (!k) return;
  const cur = S.vstate || visParam(S).states[0].name;
  setDyn(c, (D) => {
    for (const st of D.params.find((p) => p.type === 'visibility').states) {
      if (k === 'Current' && st.name !== cur) continue;
      const h = new Set(st.hidden); for (const id of ids) hide ? h.add(id) : h.delete(id); st.hidden = [...h];
    }
  });
  c.msg(`${ids.length} object(s) ${hide ? 'hidden' : 'shown'} in ${k === 'Current' ? `state "${cur}"` : 'every state'}.`);
}
R10.BVHIDE = (c) => bvShowHide(c, true);
R10.BVSHOW = (c) => bvShowHide(c, false);
R10.BVMODE = async (c) => {
  const S = bedit(c); if (!S) return;
  const v = await askNum(c, 'Enter new value for BVMODE (0 hides objects of other states, 1 shows them)', S.bvmode || 0); if (v !== 0 && v !== 1) { if (v != null) c.msg('Requires 0 or 1.'); return; }
  c.editDoc((d) => { d._bedit.bvmode = v; refreshVis(d._bedit); });
};
/** Lookup table: input columns and rows (dialog when the app gives one, otherwise the command line). */
R10.BLOOKUPTABLE = async (c, given) => {
  const S = bedit(c); if (!S) return;
  const dyn = dynOfS(S);
  const lks = dyn.params.filter((p) => p.type === 'lookup');
  if (!lks.length) { c.msg('Add a lookup parameter first (BPARAMETER looKup).'); return; }
  const lk = given && given.type === 'lookup' ? given : lks.length === 1 ? lks[0] : await pickParam(c, { params: lks }, 'Select lookup parameter');
  if (!lk) return;
  const inputs = dyn.params.filter((p) => p.type !== 'lookup' && p.type !== 'point').map((p) => p.name);
  if (HOOKS.lookupDialog) {
    const res = await HOOKS.lookupDialog(lk, inputs);
    if (!res) return;
    setDyn(c, (D) => { const q = D.params.find((p) => p.name === lk.name); q.cols = res.cols; q.rows = res.rows; });
    c.msg(`${lk.name}: ${res.rows.length} row(s) over ${res.cols.join(', ') || 'no columns'}.`); return;
  }
  const colStr = await c.string(`Enter input properties for the columns, separated by commas (${inputs.join(', ')}) <${lk.cols.join(',')}>:`, { default: lk.cols.join(','), spaces: true });
  if (colStr == null) return;
  const cols = String(colStr).split(',').map((s) => s.trim()).filter(Boolean).map((n) => inputs.find((x) => x.toLowerCase() === n.toLowerCase())).filter(Boolean);
  let rows = cols.join(',') === lk.cols.join(',') ? lk.rows.map((r) => ({ ...r, vals: r.vals.slice() })) : [];
  for (;;) {
    const s = await c.string(`Enter a row as "label, ${cols.join(', ')}" or [Clear/List] (Enter when done):`, { spaces: true });
    if (s === null || s === undefined || s === '') break;
    if (/^c(lear)?$/i.test(s)) { rows = []; continue; }
    if (/^l(ist)?$/i.test(s)) { c.msg(rows.map((r) => `${r.label}: ${r.vals.join(', ')}`).join(' | ') || 'No rows.'); continue; }
    const parts = String(s).split(',').map((x) => x.trim());
    if (parts.length < 1 + cols.length) { c.msg(`Give a label and ${cols.length} value(s).`); continue; }
    rows = rows.filter((r) => r.label !== parts[0]); rows.push({ label: parts[0], vals: parts.slice(1, 1 + cols.length) });
  }
  setDyn(c, (D) => { const q = D.params.find((p) => p.name === lk.name); q.cols = cols; q.rows = rows; });
  c.msg(`${lk.name}: ${rows.length} row(s).`);
};

// ------------------------------------------------------------------ PDF underlays
const isUnderlay = (doc, e) => e && e.type === 'insert' && doc.blocks[e.block] && doc.blocks[e.block].underlay;
const UNITS = { MM: 1, Inches: 72 / 25.4, Points: 1 / PR.PT_MM };
R10.PDFATTACH = async (c) => {
  const pick = HOOKS.pickBinary; if (!pick) { c.msg('Not available here.'); return; }
  const f = await pick('.pdf,application/pdf'); if (!f) return;
  let info;
  try { info = await PR.describePDF(f.bytes); } catch (e) { c.msg(`Could not read the PDF: ${e.message}`); return; }
  if (!info.count) { c.msg('The PDF has no pages.'); return; }
  let page = 1;
  if (info.count > 1) { page = Math.round(await askNum(c, `Enter page number (1-${info.count})`, 1)); if (!(page >= 1 && page <= info.count)) { c.msg('No such page.'); return; } }
  return attachPage(c, info, page, f.name);
};
/** Shared by PDFATTACH and tests: read one page, ask placement, add the underlay. */
export async function attachPage(c, info, page, name) {
  let content;
  try { content = await PR.pageContent(info.pdf, page - 1); } catch (e) { c.msg(`Could not read page ${page}: ${e.message}`); return null; }
  const ents = PR.underlayEnts(content);
  const [w, h] = [content.w * PR.PT_MM, content.h * PR.PT_MM];
  let unit = 1;
  const ip = await c.point('Specify insertion point:', { preview: (q) => [rectPl(q, [q[0] + w * unit, q[1] + h * unit])] }); if (!isPt(ip)) return null;
  let s;
  for (;;) {
    s = await c.dist(`Specify scale factor or [Unit] <${fmt(1)}>:`, { base: ip, keywords: ['Unit'], default: 1 });
    if (s === 'Unit') { const u = await c.keyword('Enter units for PDF underlay [MM/Inches/Points] <MM>:', ['MM', 'Inches', 'Points'], 'MM'); unit = UNITS[u] || 1; continue; }
    break;
  }
  if (typeof s !== 'number' || !(s > 0)) return null;
  const rot = await c.angle(`Specify rotation <0>:`, { base: ip, default: 0 }); if (typeof rot !== 'number') return null;
  let bn = Object.keys(c.doc.blocks).find((k) => { const u = c.doc.blocks[k].underlay; return u && u.name === name && u.page === page; });
  if (!bn) { bn = DB.nextAnon(c.doc); c.setBlock(bn, { base: [0, 0], ents, underlay: { name, page, w, h } }); }
  const ins = c.add({ type: 'insert', block: bn, x: ip[0], y: ip[1], sx: s * unit, sy: s * unit, rot, ufade: 25 });
  const sk = [];
  if (content.skipped.text) sk.push(`${content.skipped.text} text run(s) in embedded fonts`);
  if (content.skipped.images) sk.push(`${content.skipped.images} image(s)`);
  c.msg(`Attached page ${page} of ${name}: ${content.paths.length} path(s), ${content.texts.length} text run(s).${sk.length ? ` Not shown: ${sk.join(', ')}.` : ''}`);
  return ins;
}
R10['-PDFATTACH'] = R10.PDFATTACH;
async function pickUnderlay(c, prompt) {
  for (;;) {
    const pk = await c.entity(prompt, {}); if (!pk || typeof pk === 'string') return null;
    if (isUnderlay(c.doc, pk.ent)) return pk.ent;
    c.msg('That is not a PDF underlay.');
  }
}
R10.PDFCLIP = async (c) => {
  const e = await pickUnderlay(c, 'Select PDF to clip:'); if (!e) return;
  const k = await c.keyword(`Enter PDF clipping option [ON/OFF/Delete/New boundary] <New boundary>:`, ['ON', 'OFF', 'Delete', 'New boundary'], 'New boundary'); if (!k) return;
  if (k === 'ON' || k === 'OFF') { if (!e.uclip) { c.msg('The underlay has no clipping boundary.'); return; } c.update({ ...e, uclipOn: k === 'ON' }); return; }
  if (k === 'Delete') { const n = { ...e }; delete n.uclip; delete n.uclipOn; c.update(n); c.msg('Clipping boundary removed.'); return; }
  const a = await c.point('Specify first corner point:'); if (!isPt(a)) return;
  const b = await c.point('Specify opposite corner point:', { base: a, preview: (q) => [rectPl(a, q)] }); if (!isPt(b)) return;
  const Mi = DB.invert(DB.insertMatrix(e, c.doc.blocks[e.block]));
  const C = [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]].map((p) => DB.apply(Mi, p));
  const xs = C.map((p) => p[0]), ys = C.map((p) => p[1]);
  c.update({ ...e, uclip: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], uclipOn: true });
  c.msg('Underlay clipped.');
};
R10.PDFADJUST = async (c) => {
  const e = await pickUnderlay(c, 'Select PDF underlay:'); if (!e) return;
  const v = await askNum(c, 'Enter fade value (0-80)', e.ufade ?? 25); if (v == null) return;
  if (!(v >= 0 && v <= 80)) { c.msg('Requires a value from 0 to 80.'); return; }
  c.update({ ...e, ufade: v });
};
R10.PDFSNAP = async (c) => {
  const cur = c.doc.pdfsnap === 0 ? 0 : 1;
  const v = await askNum(c, 'Enter new value for PDFSNAP (1 snaps to underlay geometry, 0 does not)', cur);
  if (v !== 0 && v !== 1) { if (v != null) c.msg('Requires 0 or 1.'); return; }
  c.editDoc((d) => { if (v === 1) delete d.pdfsnap; else d.pdfsnap = 0; });
};

// ------------------------------------------------------------------ fields
const fctx = (c) => (HOOKS.fieldCtx ? HOOKS.fieldCtx() : { doc: c.doc, find: (id) => c.get(id) });
R10.FIELD = async (c) => {
  if (HOOKS.fieldDialog) {
    let code = await HOOKS.fieldDialog(); if (!code) return;
    if (code.includes('Object(?)')) { const pk = await c.entity('Select object:', {}); if (!pk || typeof pk === 'string') return; code = code.replace('Object(?)', `Object(${pk.ent.id})`); }
    return placeField(c, code);
  }
  return R10['-FIELD'](c);
};
R10['-FIELD'] = async (c) => {
  const names = FL.FIELD_NAMES.map((f) => f[0]);
  const k = await c.keyword(`Enter field name [${names.join('/')}] <Date>:`, names, 'Date'); if (!k) return;
  let code;
  if (k === 'Date') { const f = await c.string('Enter date format <yyyy-MM-dd>:', { default: 'yyyy-MM-dd', spaces: true }); code = FL.fieldCode('Date', { fmt: f && f !== 'yyyy-MM-dd' ? f : '' }); }
  else if (k === 'Object') {
    const pk = await c.entity('Select object:', {}); if (!pk || typeof pk === 'string') return;
    const prop = await c.keyword('Enter property [Area/Length/Perimeter/Radius/Diameter/X/Y/Layer] <Area>:', FL.OBJECT_PROPS, 'Area'); if (!prop) return;
    const dec = await askNum(c, 'Enter decimal places', 2);
    code = FL.fieldCode('Object', { id: pk.ent.id, prop, fmt: dec === 2 ? '' : String(dec) });
  } else code = FL.fieldCode(k);
  return placeField(c, code);
};
async function placeField(c, code) {
  const v = await c.point('Specify start point or [Existing text]:', { keywords: ['Existing text'] });
  if (v === 'Existing text') {
    const pk = await c.entity('Select text to add the field to:', { types: ['text', 'mtext'] }); if (!pk || typeof pk === 'string') return;
    const src = `${pk.ent.fld || pk.ent.text || ''}${pk.ent.text ? ' ' : ''}${code}`;
    c.update(FL.withField(pk.ent, src, fctx(c))); return;
  }
  if (!isPt(v)) return;
  const h = await c.dist(`Specify height <${fmt(c.st.textH || 2.5)}>:`, { base: v, default: c.st.textH || 2.5 }); if (typeof h !== 'number' || !(h > 0)) return;
  const e = c.add(FL.withField({ type: 'mtext', x: v[0], y: v[1], h, rot: 0, w: 0, attach: 1 }, code, fctx(c)));
  c.msg(`Field: ${e.text}`);
}
R10.UPDATEFIELD = async (c) => {
  c.__sel = true;
  const ids = await c.select('Select objects or [All]:', { keywords: ['All'] });
  let opt = {};
  if (Array.isArray(ids) && ids.length) opt = { ids: new Set(ids) };
  else if (ids !== 'All') return;
  let n = 0;
  c.editDoc((d) => { n = FL.updateFields(d, { ...opt, fileName: fctx(c).fileName }); });
  c.msg(`${n} field(s) updated.`);
};
R10.FIELDDISPLAY = async (c) => {
  const v = await askNum(c, 'Enter new value for FIELDDISPLAY (1 shows a gray background behind fields)', c.doc.fielddisplay === 0 ? 0 : 1);
  if (v !== 0 && v !== 1) return;
  c.editDoc((d) => { if (v) delete d.fielddisplay; else d.fielddisplay = 0; });
};

// ------------------------------------------------------------------ sheet set, extraction, count
R10.SHEETSET = async (c) => {
  if (HOOKS.sheetSet) { HOOKS.sheetSet(); return; }
  c.msg(FL.sheetList(c.doc).map((s) => `${s.number} - ${s.title}`).join('\n') || 'No layouts.');
};
R10.SHEETSETHIDE = async () => { if (HOOKS.sheetSetHide) HOOKS.sheetSetHide(); };
R10.DATAEXTRACTION = async (c) => {
  if (!HOOKS.dataExtraction) return R10['-DATAEXTRACTION'](c);
  const res = await HOOKS.dataExtraction(); if (!res || !res.table) return;
  const p = await c.point('Specify insertion point:'); if (!isPt(p)) return;
  c.add(FL.tableFrom(res.table, { x: p[0], y: p[1] }));
  c.msg(`Table of ${res.table.rows.length} row(s) inserted.`);
};
R10['-DATAEXTRACTION'] = async (c) => {
  const src = await c.keyword('Extract from [Drawing/Select objects] <Drawing>:', ['Drawing', 'Select objects'], 'Drawing'); if (!src) return;
  let ents = c.doc.ents;
  if (src === 'Select objects') { c.__sel = true; const ids = await c.select('Select objects:'); if (!ids || !ids.length) return; ents = ids.map((id) => c.get(id)).filter(Boolean); }
  const data = FL.extract(c.doc, ents);
  if (!data.rows.length) { c.msg('No blocks found.'); return; }
  c.msg(`${data.rows.reduce((s, r) => s + r[0], 0)} block reference(s) in ${data.rows.length} row(s).`);
  const out = await c.keyword('Output to [Table/File/Both] <Table>:', ['Table', 'File', 'Both'], 'Table'); if (!out) return;
  if (out !== 'Table' && HOOKS.saveText) await HOOKS.saveText('data-extraction.csv', FL.toCSV(data));
  if (out !== 'File') {
    const p = await c.point('Specify insertion point:'); if (!isPt(p)) return;
    c.add(FL.tableFrom(data, { x: p[0], y: p[1] }));
  }
};
R10.COUNT = async (c) => {
  for (;;) {
    const pk = await c.entity('Select a block reference or [List] <List>:', { keywords: ['List'], default: 'List' });
    if (pk === 'List' || pk === null || pk === undefined || pk === '') {
      const m = FL.countBlocks(c.doc, c.doc.ents);
      if (!m.size) { c.msg('No block references here.'); return; }
      c.msg([...m.entries()].map(([n, ids]) => `${n}: ${ids.length}`).join('\n'));
      return;
    }
    if (typeof pk === 'string') return;
    if (pk.ent.type !== 'insert') { c.msg('Select a block reference.'); continue; }
    const m = FL.countBlocks(c.doc, c.doc.ents);
    const name = pk.ent.dynBlock || (c.doc.blocks[pk.ent.block] || {}).dynOf || pk.ent.block;
    const ids = m.get(name) || [pk.ent.id];
    if (HOOKS.selectIds) HOOKS.selectIds(ids);
    c.msg(`${ids.length} instance(s) of "${name}" (highlighted).`);
    return;
  }
};

export const R10_DESCS = {
  BPARAMETER: 'Add a parameter to the dynamic block in the block editor', BACTION: 'Add an action to a parameter of the dynamic block',
  BVSTATE: 'Create, set, rename or delete visibility states', BVHIDE: 'Hide objects in a visibility state', BVSHOW: 'Show objects in a visibility state',
  BVMODE: 'Hidden objects of other visibility states: 0 hidden, 1 shown', BLOOKUPTABLE: 'Lookup table: rows of parameter values',
  PDFATTACH: 'Attach a PDF page as an underlay', '-PDFATTACH': 'Attach a PDF page as an underlay (command line)', PDFCLIP: 'Clip a PDF underlay to a rectangle',
  PDFADJUST: 'Fade of a PDF underlay', PDFSNAP: 'Snap to PDF underlay geometry (1 on, 0 off)',
  FIELD: 'Insert a field (date, file name, sheet data, object property)', '-FIELD': 'Insert a field (command line)', UPDATEFIELD: 'Update fields', FIELDDISPLAY: 'Gray background behind fields (1 on, 0 off)',
  SHEETSET: 'Sheet Set Manager: the layouts as numbered sheets', SHEETSETHIDE: 'Close the Sheet Set Manager',
  DATAEXTRACTION: 'Extract block and attribute data to a table or CSV file', '-DATAEXTRACTION': 'Data extraction (command line)', COUNT: 'Count block references and highlight them',
};
export const R10_ALIASES = { BPARAM: 'BPARAMETER', PARAM: 'BPARAMETER', AC: 'BACTION', BVS: 'BVSTATE', SSM: 'SHEETSET', DX: 'DATAEXTRACTION', PDFOSNAP: 'PDFSNAP', UPDATEFIELDS: 'UPDATEFIELD' };
const KEEP_SEL = new Set(['COUNT']);
export function installR10() {
  for (const [k, fn] of Object.entries(R10)) {
    CMDS[k] = KEEP_SEL.has(k) ? fn : async (c, r) => { try { return await fn(c, r); } finally { if (c.__sel && c.clearSel) c.clearSel(); } };
  }
  Object.assign(P.COMMANDS, R10_DESCS);
  for (const [a, cm] of Object.entries(R10_ALIASES)) if (!P.ALIASES[a]) P.ALIASES[a] = cm;
}
export { R10 as R10_CMDS };
void G;
