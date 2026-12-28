// 2DCAD — round 18: finishing the partly done rows of GAPS.md. Associative array grips, Ctrl cycling of grip
// options, faded scale representations and the annotation monitor badges, tooltip appearance, FILEDIA 0 for
// OPEN / SAVEAS, the previous version kept on save, Start page pictures, the Parameters Manager, Import Layout as
// Sheet, Export Layout to Model clipped to the viewports, QNEW from the Files tab. app.js calls install(A) once.
import * as G from './geom.js';
import * as X from './r18lib.js';
import * as X16 from './r16lib.js';
import * as LY from './layout.js';
import * as R11 from './r11lib.js';
import * as K from './constraints.js';
import * as AN from './annot.js';
import { View, drawEnt, isVisible, THEME } from './render.js';
import { CMDS } from './commands.js';
import { setConstraintValues } from './extras.js';

export const R18_DESCS = {
  '-OPEN': 'Open a drawing by typing its name (FILEDIA 0)', '-SAVEAS': 'Save the drawing under a typed name (FILEDIA 0)',
  RESTOREPREVIOUS: 'Open the version of this drawing kept when it was last saved over', PARAMETERS: 'Parameters Manager: names, expressions and values of the constraint parameters',
  IMPORTLAYOUTSHEET: 'Bring a layout from another drawing in as a sheet of this sheet set', EXPORTLAYOUT: 'Copy what a layout shows (clipped to its viewports) into the model space of a new drawing',
};
export const R18_ALIASES = { RESTOREBAK: 'RESTOREPREVIOUS' };
const isPt = (p) => Array.isArray(p) && typeof p[0] === 'number';
const deg = (r) => (r * 180) / Math.PI;

export function install(A) {
  const { esc } = A;
  const C = A.APPCMDS, doc = () => A.doc;
  const q = (root, s) => root.querySelector(s);
  const head = (t) => `<div class="card-head"><span>${esc(t)}</span><button class="mini" data-x>×</button></div>`;
  const wire = (c) => { c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = A.closeDialog)); return c; };
  const gv = (n, d) => { try { const v = A.getVar(n); return v == null ? d : v; } catch { return d; } };
  const fmt = (v) => String(+(+v).toFixed(4));

  // ---------------------------------------------------------------- tooltip colors and appearance (DYNTOOLTIPS)
  function applyTips() {
    const T = THEME || {}, app = A.tipApp ? A.tipApp() : { size: 0, transp: 0 };
    const k = 1 + (app.size || 0) * 0.12, op = String(1 - Math.min(80, app.transp || 0) / 100);
    const style = (el, fg, bg, on) => { if (!el || !el.style) return; el.style.color = fg || ''; el.style.background = bg || ''; el.style.fontSize = on && k !== 1 ? `${Math.round(12 * k)}px` : ''; el.style.opacity = on && op !== '1' ? op : ''; };
    style(A.dynEl, T.dynTip, T.tipBg, true);
    style(A.tip, T.tipFg, T.tipBg, gv('DYNTOOLTIPS', 1) !== 0); // DYNTOOLTIPS 1: the appearance applies to every drafting tooltip
  }
  A.applyTips = applyTips; try { applyTips(); } catch { /* */ }

  // ---------------------------------------------------------------- Ctrl cycles the options of a multi-functional grip (GRIPMULTIFUNCTIONAL bit 1)
  let cyc = null;
  function keys(e) {
    if (e.key !== 'Control' || e.repeat || !((gv('GRIPMULTIFUNCTIONAL', 3)) & 1)) return false;
    const g = A.runGrip || (cyc && cyc.live && A.running ? cyc.g : null); if (!g) return false;
    const base = cyc && cyc.g.id === g.id && cyc.g.i === g.i ? cyc : { g, k: 0 };
    const items = A.gripMenu(base.g).filter((it) => it && typeof it.run === 'function' && !it.disabled);
    if (items.length < 2) return false;
    base.k = (base.k + 1) % items.length; base.live = true; cyc = base;
    const it = items[base.k]; A.echo(`** ${String(it.label).toUpperCase()} **`);
    A.cancelRun(); setTimeout(() => it.run(), 0);
    return true;
  }

  // ---------------------------------------------------------------- associative array grips (kind 'arr')
  async function arrayGrip(c, r, g) {
    const e = c.get(g.id); const def = e && (doc().blocks || {})[e.block]; if (!def || !def.array) return;
    const P0 = { ...def.array }, M = X.insertM(e, def), Mi = X.matInv(M); if (!Mi) return;
    const label = X.ARRAY_GRIP_LABEL[g.sub] || 'STRETCH';
    if (g.sub === 'move' || g.sub === 'pcen') {
      const p = await c.point(`** ${label} **\nSpecify move point:`, { base: g.pt, preview: (z) => [G.transform(e, G.matTranslate(z[0] - g.pt[0], z[1] - g.pt[1]))] });
      if (isPt(p)) c.update({ ...e, x: (e.x || 0) + p[0] - g.pt[0], y: (e.y || 0) + p[1] - g.pt[1] });
      return;
    }
    const counts = g.sub === 'cols' || g.sub === 'rows';
    const fromNum = (v) => { const P = { ...P0 }; if (g.sub === 'cols') P.cols = Math.max(1, Math.round(v)); else if (g.sub === 'rows') P.rows = Math.max(1, Math.round(v)); else if (g.sub === 'dx') P.dx = v; else if (g.sub === 'dy') P.dy = v; else if (g.sub === 'between') { P.between = (v * Math.PI) / 180; P.fill = Math.min(2 * Math.PI, P.between * P.n); } else if (g.sub === 'fill') { P.fill = (v * Math.PI) / 180; delete P.between; } else return null; return P; };
    const build = (z) => (typeof z === 'number' ? fromNum(z) : X.arrayGripEdit(P0, g.sub, X.applyM(Mi, z), doc()));
    const world = (P) => A.arrayItems(P.src, P, doc()).slice(0, 400).map((it) => G.transform(it, M));
    const what = counts ? 'number of items' : g.sub === 'between' || g.sub === 'fill' ? 'angle' : 'distance';
    const v = await c.point(`** ${label} **\nSpecify the ${what} (pick or type a value):`, { base: g.pt, numbers: true, preview: (z) => { const P = build(z); return P ? world(P) : []; } });
    if (v == null || typeof v === 'string') return;
    const P = build(v); if (!P) { c.msg('That gives no change.'); return; }
    const src = P.src; c.setBlock(e.block, { ...def, ents: A.arrayItems(src, P, doc()), array: { ...P, src } }); c.update({ ...c.get(e.id) });
    void r;
  }

  // ---------------------------------------------------------------- overlay: faded scale representations, annotation monitor badges
  const badges = [];
  function overlay(c) {
    badges.length = 0;
    if (!c || typeof c.save !== 'function') return;
    const d = doc(), lay = A.curLayout ? A.curLayout() : null;
    if (!lay && gv('SELECTIONANNODISPLAY', 1) !== 0) { // the other scales of a selected annotative object, faded
      for (const e of A.selEnts()) {
        if (!e.anno || !Array.isArray(e.ascales) || e.ascales.length < 2) continue;
        const r0 = X16.scaleRatio(e.at || d.cannoscale || '1:1') || 1;
        for (const sc of e.ascales) {
          if (sc === (d.cannoscale || '1:1')) continue;
          const r1 = X16.scaleRatio(sc); if (!(r1 > 0)) continue;
          c.save(); c.globalAlpha = 0.35; if (c.setLineDash) c.setLineDash([4, 3]);
          try { A.drawEntOn(c, X16.annoAt(e, r0 / r1, d), { color: '#9fb4c8' }); } catch { /* */ }
          c.restore();
        }
      }
    }
    if (gv('ANNOMONITOR', -2) > 0) { // dimensions that lost the objects they measured
      const v = A.view;
      for (const e of (lay ? [] : d.ents)) {
        if (e.type !== 'dim' || !e.assocLost || e.assoc) continue;
        let t = null; try { t = G.dimGeometry(e, d).text; } catch { t = null; } if (!t) continue;
        const s = v.w2s(t.x, t.y); let tw = 0; try { tw = AN.strWidth(String(t.text || ''), t.h || 2.5, t.font) * v.scale; } catch { tw = 20; } const x = s[0] + tw / 2 + 10, y = s[1] - Math.max(8, (t.h || 2.5) * v.scale);
        c.save(); c.setLineDash && c.setLineDash([]); c.fillStyle = '#f2b134'; c.strokeStyle = '#3a2a00'; c.beginPath(); c.arc(x, y, 7, 0, Math.PI * 2); c.fill(); c.stroke();
        c.fillStyle = '#1b1300'; c.font = 'bold 11px sans-serif'; c.textAlign = 'center'; c.fillText('!', x, y + 4); c.restore();
        badges.push({ id: e.id, x, y });
      }
    }
  }
  A.monitorBadges = () => badges.slice();
  /** Dimensions flagged by the annotation monitor. */
  const lostDims = () => doc().ents.filter((e) => e.type === 'dim' && e.assocLost && !e.assoc);
  C.ANNOMONITORLIST = (c) => { const L = lostDims(); if (!L.length) { c.msg('No dimension has lost its objects.'); return; } A.selectIds(L.map((e) => e.id)); c.msg(`${L.length} dimension(s) are no longer associated; DIMREASSOCIATE links them again.`); };

  // ---------------------------------------------------------------- FILEDIA 0: OPEN and SAVEAS on the command line
  const baseOf = (n) => String(n || '').replace(/^.*[\\/]/, '').toLowerCase();
  C['-OPEN'] = async (c) => {
    const rec = A.recentList ? A.recentList() : [];
    const v = await c.string(`Enter name of drawing to open${rec[0] ? ` <${rec[0].name}>` : ''} (~ for the file dialog):`, { spaces: true, default: rec[0] ? rec[0].name : '' });
    if (v == null) return; const t = String(v).trim(); if (!t) return;
    if (t === '~') { A.fileOpenDialog(); return; }
    const w = baseOf(t), hit = rec.find((x) => baseOf(x.name) === w || baseOf(x.name).replace(/\.[^.]*$/, '') === w);
    if (!hit) { c.msg(`"${t}" is not among the drawings opened in this browser. Type ~ for the file dialog.`); return; }
    const hd = hit.h && A.recentHandle ? await A.recentHandle(hit.name) : null;
    if (!hd || !hd.getFile) { c.msg(`"${hit.name}" has to be picked again in this browser. Type ~ for the file dialog.`); return; }
    try { if (hd.queryPermission && (await hd.queryPermission({ mode: 'read' })) !== 'granted' && hd.requestPermission) await hd.requestPermission({ mode: 'readwrite' }); await A.loadFile(await hd.getFile(), hd); } catch (err) { c.msg(`Could not open ${hit.name}: ${err.message}`); }
  };
  C['-SAVEAS'] = async (c) => { // the file format first, then the name (a name typed first still works, as in earlier rounds)
    const cur = A.fileName(), ext0 = (/\.(dwg|dxf|2dcad|dwt)$/i.exec(cur) || [0, 'dwg'])[1].toLowerCase();
    const dv = String(A.dwgVersion ? A.dwgVersion() : 'R2018').replace(/^R(?=\d{4})/, '');
    const curFmt = ext0 === 'dxf' ? 'DXF' : ext0 === '2dcad' ? '2DCAD' : ext0 === 'dwt' ? 'Template' : dv;
    c.msg(`Current file format: ${curFmt === 'DXF' ? 'DXF' : curFmt === '2DCAD' ? '2DCAD drawing' : curFmt === 'Template' ? 'Drawing template' : `DWG ${curFmt}`}`);
    const FMTS = ['R14', '2000', '2004', '2007', '2010', '2013', '2018', 'Standards', 'DXF', 'Template'];
    const a = await c.string(`Enter file format [${FMTS.join('/')}] <${curFmt}>:`, { spaces: true, default: curFmt });
    if (a == null) return;
    const at = String(a).trim() || curFmt;
    let fmt = [...FMTS, '2DCAD'].find((k) => k.toUpperCase() === at.toUpperCase()) || (/^s(t(a(n(d(a(r(d(s)?)?)?)?)?)?)?)?$/i.test(at) ? 'Standards' : /^t(e(m(p(l(a(t(e)?)?)?)?)?)?)?$/i.test(at) ? 'Template' : null);
    let t = null;
    if (!fmt) { if (at === '~') { A.fileSave(true); return; } t = at; fmt = /\.dxf$/i.test(t) ? 'DXF' : /\.dwg$/i.test(t) ? dv : /\.2dcad$/i.test(t) || !/\./.test(t) ? (ext0 === 'dwg' ? dv : ext0 === 'dxf' ? 'DXF' : '2DCAD') : '2DCAD'; }
    let ver = null;
    if (fmt === 'DXF') {
      ver = 'R2000';
      for (;;) {
        const k = await c.string('Enter decimal places of accuracy (0 to 16) or [Objects/Version/Binary] <16>:', { default: '16' }); if (k == null) return;
        const u = String(k).trim().toUpperCase();
        if (/^V/.test(u)) { const v = await c.keyword('Enter version to save [R12/2000] <2000>:', ['R12', '2000'], '2000'); if (!v) return; ver = v === 'R12' ? 'R12' : 'R2000'; continue; }
        if (/^[OB]/.test(u)) { c.msg(u[0] === 'B' ? 'Binary DXF is not written here; the text form is used.' : 'Objects: the whole drawing is written.'); continue; }
        if (u === '' || (/^\d+$/.test(u) && +u <= 16)) break;
        c.msg('Requires an integer between 0 and 16, or an option keyword.');
      }
    } else if (/^\d{4}$|^R14$/.test(fmt)) ver = fmt === 'R14' ? 'R14' : `R${fmt}`;
    const extOf = fmt === 'DXF' ? 'dxf' : fmt === 'Template' ? 'dwt' : fmt === 'Standards' ? 'dws' : fmt === '2DCAD' ? '2dcad' : 'dwg';
    if (t == null) {
      const def = cur.replace(/\.[^.]+$/, '') + `.${extOf}`;
      const v = await c.string(`Save drawing as <${def}>:`, { spaces: true, default: def });
      if (v == null) return; t = String(v).trim() || def;
      if (t === '~') { A.fileSave(true); return; }
    }
    if (!/\.(2dcad|dwg|dxf|dwt|dws)$/i.test(t)) t += `.${extOf}`;
    if (/\.dws$/i.test(t)) { c.msg('Standards files are saved as drawings here.'); t = t.replace(/\.dws$/i, '.dwg'); }
    const known = (A.recentList ? A.recentList() : []).some((x) => baseOf(x.name) === baseOf(t));
    if (known && baseOf(t) !== baseOf(cur) && gv('EXPERT', 0) < 2) { const k = await c.keyword(`A drawing named ${t} already exists. Do you want to replace it? <N>`, ['Yes', 'No'], 'No'); if (k !== 'Yes') return; }
    await A.saveNamed(t, ver);
  };

  // ---------------------------------------------------------------- the previous version (ISAVEBAK in this browser)
  C.RESTOREPREVIOUS = async (c) => {
    const name = A.fileName(); let rec = null, bak = null;
    try { rec = JSON.parse(window.localStorage.getItem(`2dcad.prev:${name}`) || 'null'); } catch { rec = null; }
    try { bak = window.localStorage.getItem(`2dcad.bak:${name}`); } catch { bak = null; }
    if (!(rec && rec.text) && !bak) { c.msg(`No previous version of ${name} is kept in this browser. One is kept each time you save over a drawing (ISAVEBAK 1).`); return; }
    const when = rec && rec.time ? new Date(rec.time).toLocaleString() : 'before the last save';
    const k = await c.keyword(`Open the version of ${name} from ${when} in a new tab? [Yes/No] <Yes>:`, ['Yes', 'No'], 'Yes'); if (k !== 'Yes') return;
    const stem = name.replace(/\.[^.]*$/, '');
    let file;
    if (rec && rec.text) file = new File([rec.text], `${stem} (previous).2dcad`, { type: 'application/json' });
    else { const bin = atob(bak), b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); file = new File([b], `${stem} (previous)${(/\.[^.]*$/.exec(name) || ['.2dcad'])[0]}`); }
    await A.loadFile(file, null);
  };

  // ---------------------------------------------------------------- Start page pictures
  function keepThumb(name) {
    try {
      const d = doc(); const cv = document.createElement('canvas'); if (!cv || typeof cv.toDataURL !== 'function') return;
      cv.width = 160; cv.height = 110; const ctx = cv.getContext('2d'); if (!ctx) return;
      ctx.fillStyle = '#1b2128'; ctx.fillRect(0, 0, 160, 110);
      const list = (Array.isArray(d._model) ? d._model : d.ents).filter(Boolean).slice(0, 3000);
      let bb = null; for (const e of list) { let b; try { b = G.bbox(e, d); } catch { b = null; } if (b && isFinite(b[0])) bb = bb ? [Math.min(bb[0], b[0]), Math.min(bb[1], b[1]), Math.max(bb[2], b[2]), Math.max(bb[3], b[3])] : b.slice(); }
      if (!bb) return;
      const v = new View(); v.w = 160; v.h = 110; v.fit(bb);
      for (const e of list) { if (!isVisible(d, e)) continue; try { drawEnt(ctx, v, e, d); } catch { /* */ } }
      A.keepThumbFor(name, cv.toDataURL('image/png'));
    } catch { /* no picture */ }
  }

  // ---------------------------------------------------------------- Parameters Manager (the table of constraint and user parameters)
  const showVal = (k) => (k.type === 'dangular' ? deg(k.value) : k.value);
  function paramRows() {
    const d = doc(), rows = (d.constraints || []).filter((k) => K.isDim(k)).map((k) => ({ id: k.id, name: k.name, expr: k.expr != null ? k.expr : fmt(showVal(k)), type: k.type === 'dangular' ? 'Angular' : k.type.replace(/^d/, '').replace(/^./, (x) => x.toUpperCase()), ang: k.type === 'dangular' }));
    for (const u of d.userParams || []) rows.push({ user: true, name: u.name, expr: u.expr, type: 'User' });
    return rows;
  }
  function paramsDialog() {
    let rows = paramRows();
    const c = wire(A.openDialog(`${head(doc()._bedit ? 'Parameters Manager (block)' : 'Parameters Manager')}
      <div style="max-height:320px;overflow:auto;min-width:520px"><table class="pm-table" style="border-collapse:collapse;width:100%"><thead><tr><th>Name</th><th>Expression</th><th>Value</th><th>Type</th></tr></thead><tbody id="pmBody"></tbody></table></div>
      <div class="opt-note" id="pmMsg"></div>
      <div class="row"><button class="btn" id="pmNew">New User Parameter</button><button class="btn" id="pmDel">Delete User Parameter</button><span class="spacer"></span><button class="btn primary" id="pmOk">Apply</button><button class="btn" data-x>Close</button></div>`));
    let pick = -1;
    const draw = () => {
      const { values, errors } = X.solveParams(rows);
      const b = q(c, '#pmBody'); b.innerHTML = rows.map((r, i) => `<tr data-i="${i}"${i === pick ? ' class="on"' : ''}><td><input data-k="name" data-i="${i}" value="${esc(r.name)}" style="width:90px"></td><td><input data-k="expr" data-i="${i}" value="${esc(r.expr)}" style="width:170px"></td><td>${errors[r.name] ? `<span class="err">${esc(errors[r.name])}</span>` : esc(fmt(values[String(r.name).toLowerCase()] ?? NaN))}</td><td>${esc(r.type)}</td></tr>`).join('');
      b.querySelectorAll('input').forEach((x) => { x.onkeydown = (ev) => ev.stopPropagation(); x.onchange = () => { const i = +x.getAttribute('data-i'); rows[i] = { ...rows[i], [x.getAttribute('data-k')]: x.value.trim() }; pick = i; draw(); }; x.onfocus = () => { pick = +x.getAttribute('data-i'); }; });
      q(c, '#pmMsg').textContent = Object.keys(errors).length ? 'Fix the marked expressions before applying.' : `${rows.length} parameter(s). Expressions may use the other names, + - * / ^ ( ), pi and functions such as sqrt() or sin().`;
    };
    draw();
    q(c, '#pmNew').onclick = () => { let n = 1; while (rows.some((r) => String(r.name).toLowerCase() === `user${n}`)) n++; rows.push({ user: true, name: `user${n}`, expr: '1', type: 'User' }); pick = rows.length - 1; draw(); };
    q(c, '#pmDel').onclick = () => { if (pick >= 0 && rows[pick] && rows[pick].user) { rows.splice(pick, 1); pick = -1; draw(); } };
    q(c, '#pmOk').onclick = () => { const res = applyParams(rows); q(c, '#pmMsg').textContent = res; rows = paramRows(); };
    return c;
  }
  /** Apply a parameter table: user parameters are kept with the drawing, constraint values are solved. Returns a message. */
  function applyParams(rows) {
    const { values, errors } = X.solveParams(rows);
    if (Object.keys(errors).length) return `Not applied: ${Object.entries(errors).map(([n, m]) => `${n}: ${m}`).join('; ')}`;
    const names = rows.map((r) => String(r.name).toLowerCase()); if (new Set(names).size !== names.length) return 'Not applied: two parameters have the same name.';
    const changes = new Map();
    for (const r of rows) if (r.id) { const v = values[String(r.name).toLowerCase()]; if (!(v > 0)) return `Not applied: ${r.name} must be greater than zero.`; changes.set(r.id, { value: r.ang ? (v * Math.PI) / 180 : v, expr: /^[-+]?[\d.]+(e[-+]?\d+)?$/i.test(r.expr) ? null : r.expr, name: r.name }); }
    let ok = true;
    A.startRun('PARAMETERS', async (cc) => {
      cc.editDoc((d) => { d.userParams = rows.filter((r) => r.user).map((r) => ({ name: r.name, expr: r.expr })); if (!d.userParams.length) delete d.userParams; });
      if (changes.size) ok = setConstraintValues(cc, changes);
      if (!ok) cc.msg('Those values cannot be met with the other constraints.');
    });
    return ok ? 'Applied.' : 'Those values cannot be met with the other constraints.';
  }
  A.applyParams = applyParams;
  const par0 = C.PARAMETERS || CMDS.PARAMETERS;
  C.PARAMETERS = async (c) => { // the table, and the names can still be typed on the command line
    if (gv('CMDDIA', 1) !== 0 && !c.preset) paramsDialog();
    return par0 ? par0(c) : undefined;
  };

  // ---------------------------------------------------------------- Import Layout as Sheet, Export Layout to Model (clipped)
  C.IMPORTLAYOUTSHEET = async (c) => {
    const before = new Set((doc().layouts || []).map((l) => l.name));
    await C.LAYOUTTEMPLATE(c);
    const added = (doc().layouts || []).filter((l) => !before.has(l.name)).map((l) => l.name); if (!added.length) return;
    c.editDoc((d) => { let n = Math.max(0, ...(d.layouts || []).map((l) => parseInt((l.sheet || {}).number, 10) || 0)) + 1; for (const L of d.layouts) if (added.includes(L.name)) L.sheet = { number: String(n++), title: L.name, ...(L.sheet || {}) }; });
    c.msg(`${added.join(', ')} imported as sheet ${added.length > 1 ? 's' : ''}of the sheet set.`);
    A.afterRun(() => A.runCommand('SHEETSET'));
  };
  C.EXPORTLAYOUT = async (c) => {
    const lay = A.curLayout(); if (!lay) { c.msg('EXPORTLAYOUT works on a layout tab.'); return; }
    const d = doc(), out = [];
    const clone = (e) => { const o = JSON.parse(JSON.stringify(e)); delete o.id; return o; };
    for (const e of LY.paperEnts(d, lay)) if (e && e.type !== 'viewport') out.push(clone(e));
    for (const vp of lay.viewports || []) {
      if (vp.on === false) continue; const M = LY.vpMatrix(vp), frz = new Set(vp.frozenLayers || []);
      const poly = Array.isArray(vp.clip) && vp.clip.length > 2 ? vp.clip.map((p) => [p[0], p[1]]) : [[vp.x, vp.y], [vp.x + vp.w, vp.y], [vp.x + vp.w, vp.y + vp.h], [vp.x, vp.y + vp.h]];
      const r = LY.vpModelRect(vp), moved = [];
      for (const e of LY.modelEnts(d)) { if (frz.has(e.layer)) continue; let b; try { b = G.bbox(e, d); } catch { continue; } if (!b || b[2] < r[0] || b[0] > r[2] || b[3] < r[1] || b[1] > r[3]) continue; try { moved.push({ ...G.transform(e, M), id: e.id }); } catch { /* */ } }
      for (const e of R11.clipToPolygon(moved, poly, (e) => G.bbox(e, d))) out.push(clone(e)); // only what shows inside the viewport
    }
    const blocks = JSON.parse(JSON.stringify(d.blocks || {})), layers = JSON.parse(JSON.stringify(d.layers)), styles = JSON.parse(JSON.stringify({ textStyles: d.textStyles, dimStyles: d.dimStyles, linetypes: d.linetypes }));
    const fixed = `${A.fileName().replace(/\.[^.]*$/, '')}_${lay.name}.dwg`;
    A.newFromTemplate(null); const nd = doc(); nd.blocks = blocks; nd.layers = layers; Object.assign(nd, styles);
    A.addToSpace('model', out.map((e) => ({ ...e, id: G.newId() })));
    A.echo(`Layout "${lay.name}" exported to model space of a new drawing (${out.length} objects, clipped to the viewports). Save it as ${fixed}.`, 'ok');
  };

  // ---------------------------------------------------------------- QNEW: the default template from Options > Files
  const qnew0 = C.QNEW;
  C.QNEW = (c) => { const t = String(gv('QNEWTEMPLATE', '') || '').trim(); if (t && /^2dcad-(iso|imperial|blank)\.dwt$/i.test(t.replace(/^.*[\\/]/, ''))) { A.newFromTemplate(t.replace(/^.*[\\/]/, '').toLowerCase()); return; } return qnew0 ? qnew0(c) : undefined; };

  return { keys, arrayGrip, overlay, keepThumb, applyTips, paramsDialog, applyParams, lostDims };
}
