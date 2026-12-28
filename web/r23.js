// 2DCAD — round 23: the "Fourth pass" rows of GAPS.md (complete drafting sessions compared step by step).
// Dimension variables typed at the Command prompt become overrides of the current dimension style (new dimensions
// get them, existing ones stay as they are), and the command-line forms drafters run from scripts ask their
// questions in the usual order: -STYLE, -DIMSTYLE, -PLOT, LAYOUT Template / SAveas, -VPORTS on a layout.
import * as AN from './annot.js';
import * as LY from './layout.js';
import { CMDS } from './commands.js';

const RAD = Math.PI / 180;
const f4 = (v) => (Number.isFinite(+v) ? (+v).toFixed(4) : String(v ?? ''));
const yes = (s) => /^y/i.test(String(s || ''));
const REALS = new Set(['num+', 'num0', 'num', 'any']);

export const R23_DESCS = {
  DIMCONTINUEMODE: 'System variable: DIMCONTINUE / DIMBASELINE follow the style and layer of the dimension they continue',
};

/** Install the round 23 behaviour. A: the app API (A17 plus a few plot hooks). */
export function install(A) {
  const doc = () => A.doc;
  const C = A.APPCMDS || {};
  const cmd = (n) => C[n] || CMDS[n];
  const curDim = () => (doc().cdimstyle || AN.STD);
  const same = (a, b) => String(a || AN.STD).toUpperCase() === String(b || AN.STD).toUpperCase();
  /** The overrides that apply now: those set while the current style was current. */
  const activeOv = (d = doc()) => (d.dimOv && Object.keys(d.dimOv).length && same(d.dimOvStyle, d.cdimstyle) ? d.dimOv : null);
  const effStyle = () => AN.dimStyleOf(doc(), { style: curDim(), ov: activeOv() || undefined });
  const shown = (v, now) => {
    const kind = AN.DIMVARS[v][1];
    if (kind === 'bool') return now === 'ON' ? 'On' : 'Off';
    if (REALS.has(kind)) return f4(now);
    return String(now ?? '');
  };

  // ---------------------------------------------------------------- dimension variables at the Command prompt
  const tolOld = cmd('DIMTOL');
  async function dimVarCmd(c, v) {
    const [, kind] = AN.DIMVARS[v];
    const st = effStyle(), now = AN.dimVarValue(st, v);
    const quoted = kind === 'arrow' || kind === 'post' || kind === 'raw' || kind === 'str';
    const showNow = kind === 'arrow' ? (now === 'closed' ? '' : (AN.ARROW_BLOCKS && AN.ARROW_BLOCKS[now] ? AN.ARROW_BLOCKS[now].replace(/^_/, '') : now)) : shown(v, now);
    const s = await c.string(quoted ? `Enter new value for ${v}, or . for none <"${showNow}">:` : `Enter new value for ${v} <${showNow}>:`, { default: '', spaces: quoted });
    if (s === null || s === undefined || String(s).trim() === '') return;
    const t = String(s).trim();
    if (v === 'DIMTOL' && tolOld && !/^(on|off|1|0)$/i.test(t)) { // the tolerance words of the ribbon tool still work typed
      const w = ['None', 'Symmetrical', 'Deviation', 'Limits'].find((x) => x.toLowerCase().startsWith(t.toLowerCase()));
      if (w) { const c2 = Object.create(c); let first = true; c2.keyword = (p, k, d) => { if (first) { first = false; return Promise.resolve(w); } return c.keyword(p, k, d); }; return tolOld(c2); }
    }
    let next;
    try { next = AN.setDimVar({}, v, t); } catch (msg) { c.msg(String(msg && msg.message ? msg.message : msg)); return; }
    if (v === 'DIMTXSTY' && !AN.textStyleNames(c.doc).some((n) => same(n, next.txsty))) { c.msg(`Text style "${next.txsty}" not found.`); return; }
    c.editDoc((d) => { // an override of the current style, as the Dimension Style Manager lists under <style overrides>
      const keep = activeOv(d) || {};
      d.dimOv = { ...keep, ...next }; d.dimOvStyle = d.cdimstyle || AN.STD;
    });
  }
  for (const v of Object.keys(AN.DIMVARS)) {
    CMDS[v] = (c) => dimVarCmd(c, v);
    if (C[v]) C[v] = CMDS[v];
    if (A.P && !A.P.COMMANDS[v] && !A.P.VARNAMES.has(v)) A.P.VARNAMES.set(v, `Dimension variable ${v}`);
  }
  if (tolOld) CMDS.DIMTOLMODE = tolOld;

  // ---------------------------------------------------------------- -STYLE (the classic question order)
  async function styleCli(c) {
    const d = doc(), names = AN.textStyleNames(d), cur = AN.textStyleOf(d, d.ctextstyle).name || AN.STD;
    const nm = await c.string(`Enter name of text style or [?] <${cur}>:`, { default: cur, spaces: true });
    if (nm === null || nm === undefined) return;
    let n = String(nm).trim() || cur;
    if (n === '?') {
      const pat = await c.string('Enter text style(s) to list <*>:', { default: '*' }); if (pat === null || pat === undefined) return;
      const re = new RegExp(`^${String(pat || '*').replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i');
      c.msg('Text styles:');
      for (const x of names.filter((y) => re.test(y))) { const st = AN.textStyleOf(d, x); c.msg(`Style name: "${x}"  Font files: ${st.font}`); c.msg(`   Height: ${f4(st.height)}  Width factor: ${f4(st.width || 1)}  Obliquing angle: ${Math.round(((st.oblique || 0) / RAD) * 1e6) / 1e6}`); c.msg(`   Generation: ${st.backward ? 'Backwards ' : ''}${st.upside ? 'Upside-down' : ''}${!st.backward && !st.upside ? 'Normal' : ''}`); }
      c.msg(`Current text style:  ${cur}`);
      return;
    }
    if (/[<>/\\":;?*|=`]/.test(n)) { c.msg('Invalid style name.'); return; }
    const ex = names.find((x) => same(x, n));
    if (ex) n = ex;
    c.msg(ex ? 'Existing style.' : 'New style.');
    const st = AN.textStyleOf(d, ex || cur);
    const form = { font: st.font || 'sans', height: +st.height || 0, width: +st.width > 0 ? +st.width : 1, obliqueDeg: Math.round(((+st.oblique || 0) / RAD) * 1e6) / 1e6, annotative: !!st.annotative, orient: !!st.orient, upside: !!st.upside, backward: !!st.backward };
    const font = await c.string(`Specify full font name or font filename (TTF or SHX) <${form.font}>:`, { default: form.font, spaces: true }); if (font === null || font === undefined) return;
    { const t = String(font).trim(); if (t) form.font = /\.shx$|^(txt|simplex|romans|romand|romant|isocp|isocp2|isoct|monotxt|complex|italic|gdt)$/i.test(t) ? 'stroke' : t.replace(/\.(ttf|otf)$/i, ''); }
    for (;;) {
      const h = await c.string(`Specify ${form.annotative ? 'paper text height' : 'height of text'} or [Annotative] <${f4(form.height)}>:`, { default: String(form.height) });
      if (h === null || h === undefined) return;
      if (/^a/i.test(String(h).trim())) {
        const a = await c.keyword(`Create annotative text style [Yes/No] <${form.annotative || !ex ? 'Yes' : 'No'}>:`, ['Yes', 'No'], form.annotative || !ex ? 'Yes' : 'No'); if (!a) return;
        form.annotative = a === 'Yes';
        if (form.annotative) { const o = await c.keyword(`Match text orientation to layout? [Yes/No] <${form.orient ? 'Yes' : 'No'}>:`, ['Yes', 'No'], form.orient ? 'Yes' : 'No'); if (!o) return; form.orient = o === 'Yes'; }
        continue;
      }
      const v = parseFloat(h); if (!(v >= 0)) { c.msg('Requires a non-negative value.'); continue; }
      form.height = v; break;
    }
    for (;;) { const w = await c.string(`Specify width factor <${f4(form.width)}>:`, { default: String(form.width) }); if (w === null || w === undefined) return; const v = parseFloat(w); if (v > 0) { form.width = v; break; } c.msg('Requires a value greater than zero.'); }
    for (;;) { const o = await c.string(`Specify obliquing angle <${form.obliqueDeg}>:`, { default: String(form.obliqueDeg) }); if (o === null || o === undefined) return; const v = parseFloat(o); if (Math.abs(v) <= 85) { form.obliqueDeg = v; break; } c.msg('Value must be between -85 and 85.'); }
    const b = await c.keyword(`Display text backwards? [Yes/No] <${form.backward ? 'Yes' : 'No'}>:`, ['Yes', 'No'], form.backward ? 'Yes' : 'No'); if (!b) return; form.backward = b === 'Yes';
    const u = await c.keyword(`Display text upside-down? [Yes/No] <${form.upside ? 'Yes' : 'No'}>:`, ['Yes', 'No'], form.upside ? 'Yes' : 'No'); if (!u) return; form.upside = u === 'Yes';
    if (A.r21 && A.r21.saveTextStyle) A.r21.saveTextStyle(n, form, true);
    c.msg(`"${n}" is now the current text style.`);
  }
  CMDS['-STYLE'] = styleCli; if (C['-STYLE']) C['-STYLE'] = styleCli;

  // ---------------------------------------------------------------- -DIMSTYLE
  const dimOld = cmd('-DIMSTYLE') || CMDS.DIMSTYLE;
  async function askDimStyle(c, prompt) {
    for (;;) {
      const s = await c.string(prompt, { default: '', spaces: true });
      if (s === null || s === undefined) return null;
      const t = String(s).trim();
      if (t === '') { const pk = await c.entity('Select dimension:', { types: ['dim'] }); if (!pk || typeof pk === 'string' || !pk.ent) return null; return pk.ent.style || AN.STD; }
      if (t === '?') { listDimStyles(c, '*'); continue; }
      const n = AN.dimStyleNames(doc()).find((x) => same(x, t));
      if (!n) { c.msg(`Dimension style ${t} not found.`); continue; }
      return n;
    }
  }
  function listDimStyles(c, pat) {
    const re = new RegExp(`^${String(pat || '*').replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i');
    c.msg('Named dimension styles:');
    for (const n of AN.dimStyleNames(doc()).filter((x) => re.test(x))) c.msg(`${n}${same(n, curDim()) ? '  (current)' : ''}`);
  }
  async function dimstyleCli(c) {
    const d = doc(), st = effStyle();
    c.msg(`Current dimension style: ${curDim()}  Annotative: ${st.anno ? 'Yes' : 'No'}`);
    if (activeOv()) c.msg('Current dimension overrides:'), Object.keys(AN.DIMVARS).filter((v) => AN.DIMVARS[v][0] in activeOv()).forEach((v) => c.msg(`  ${v.padEnd(10)} ${shown(v, AN.dimVarValue(st, v))}`));
    const k = await c.point('Enter a dimension style option [ANnotative/Save/Restore/STatus/Variables/Apply/?] <Restore>:', { keywords: ['ANnotative', 'Save', 'Restore', 'STatus', 'Variables', 'Apply', '?'], hiddenKw: ['New', 'Set current', 'List', 'Delete'], default: 'Restore', nosnap: true });
    if (k === null || k === undefined) return;
    if (k === 'New' || k === 'Set current' || k === 'List' || k === 'Delete') { // the older words still work typed
      const c2 = Object.create(c); let first = true;
      c2.string = (p, o) => { if (first) { first = false; return Promise.resolve(k); } return c.string(p, o); };
      return dimOld(c2);
    }
    if (k === '?') { const p = await c.string('Enter dimension style(s) to list <*>:', { default: '*' }); if (p === null || p === undefined) return; listDimStyles(c, p); return; }
    if (k === 'ANnotative') { const a = await c.keyword(`Create annotative dimension style [Yes/No] <${st.anno ? 'Yes' : 'No'}>:`, ['Yes', 'No'], st.anno ? 'Yes' : 'No'); if (!a) return; c.editDoc((dd) => { dd.dimOv = { ...(activeOv(dd) || {}), anno: a === 'Yes' }; dd.dimOvStyle = dd.cdimstyle || AN.STD; }); return; }
    if (k === 'STatus') { for (const v of Object.keys(AN.DIMVARS).sort()) c.msg(`${v.padEnd(16)}${shown(v, AN.dimVarValue(st, v))}`); return; }
    if (k === 'Variables') {
      const n = await askDimStyle(c, 'Enter a dimension style name, [?] or <select dimension>:'); if (!n) return;
      const s2 = AN.dimStyleOf(d, { style: n }); c.msg(`Dimension style: ${n}`);
      for (const v of Object.keys(AN.DIMVARS).sort()) c.msg(`${v.padEnd(16)}${shown(v, AN.dimVarValue(s2, v))}`);
      return;
    }
    if (k === 'Restore' || (Array.isArray(k) && k.length === 2)) {
      const n = await askDimStyle(c, 'Enter a dimension style name, [?] or <select dimension>:'); if (!n) return;
      c.editDoc((dd) => { if (same(n, AN.STD) && !(dd.dimStyles || {})[n]) delete dd.cdimstyle; else dd.cdimstyle = n; delete dd.dimOv; delete dd.dimOvStyle; });
      return;
    }
    if (k === 'Save') {
      let n;
      for (;;) {
        const s = await c.string('Enter name for new dimension style or [?]:', { spaces: true }); if (s === null || s === undefined || String(s).trim() === '') return;
        n = String(s).trim();
        if (n === '?') { listDimStyles(c, '*'); continue; }
        if (/[<>/\\":;?*|=`]/.test(n)) { c.msg('Invalid style name.'); continue; }
        const ex = AN.dimStyleNames(d).find((x) => same(x, n));
        if (ex) { const r = await c.keyword('That name is already in use, redefine it? <N>:', ['Yes', 'No'], 'No'); if (r !== 'Yes') return; n = ex; }
        break;
      }
      const { name: _n, ...all } = st; void _n;
      c.editDoc((dd) => { dd.dimStyles = { ...(dd.dimStyles || {}) }; const key = AN.findKey(dd.dimStyles, n) ?? n; dd.dimStyles[key] = all; dd.cdimstyle = key; delete dd.dimOv; delete dd.dimOvStyle; });
      return;
    }
    if (k === 'Apply') {
      const ids = await c.select('Select objects:'); if (!ids || !ids.length) return;
      const ov = activeOv(); let n = 0;
      for (const id of ids) { const e = c.get(id); if (!e || e.type !== 'dim') continue; const u = { ...e, style: curDim() }; if (ov) u.ov = { ...ov }; else delete u.ov; if (same(u.style, AN.STD) && !(doc().dimStyles || {})[u.style]) delete u.style; c.update(u); n++; }
      void n; c.clearSel();
    }
  }
  CMDS['-DIMSTYLE'] = dimstyleCli; if (C['-DIMSTYLE']) C['-DIMSTYLE'] = dimstyleCli;

  // ---------------------------------------------------------------- -PLOT
  const plotOld = cmd('-PLOT');
  const DEVICES = { pdf: 'PDF file', svg: 'SVG file', print: 'System printer' };
  const devOf = (s) => { const t = String(s || '').trim().toLowerCase(); if (!t) return null; if (/^p(df)?( file)?$/.test(t) || /pdf/.test(t)) return 'pdf'; if (/svg/.test(t)) return 'svg'; if (/print|system/.test(t)) return 'print'; if (t === 'none') return 'none'; return null; };
  async function plotCli(c) {
    const first = await c.string('Detailed plot configuration? [Yes/No] <No>:', { default: 'No' });
    if (first === null || first === undefined) return;
    const f0 = String(first).trim();
    if (!/^(y(es)?|no?)$/i.test(f0)) { // the short form of earlier rounds (area, scale, output) still runs typed
      if (!plotOld) return;
      const c2 = Object.create(c); let used = false;
      c2.keyword = (p, k, d) => { if (!used) { used = true; const w = (k || []).find((x) => x.toLowerCase().startsWith(f0.toLowerCase())); if (w) return Promise.resolve(w); } return c.keyword(p, k, d); };
      return plotOld(c2);
    }
    const detailed = /^y/i.test(f0);
    const d = doc();
    const curName = A.curLayout() ? A.curLayout().name : 'Model';
    let layName;
    for (;;) {
      const s = await c.string(`Enter a layout name or [?] <${curName}>:`, { default: curName, spaces: true }); if (s === null || s === undefined) return;
      const t = String(s).trim() || curName;
      if (t === '?') { c.msg(['Model', ...(d.layouts || []).map((L) => L.name)].join(', ')); continue; }
      if (/^model$/i.test(t)) { layName = null; break; }
      const L = LY.findLayout(d, t); if (!L) { c.msg(`Layout "${t}" not found.`); continue; }
      layName = L.name; break;
    }
    const lay = layName ? LY.findLayout(d, layName) : null;
    const st = { ...(A.plotStateFor ? A.plotStateFor(lay) : A.plotState()) };
    if (!detailed) {
      const ps = await c.string('Enter a page setup name <>:', { default: '', spaces: true }); if (ps === null || ps === undefined) return;
      if (String(ps).trim()) { const k = Object.keys(d.pageSetups || {}).find((x) => same(x, String(ps).trim())); if (k) Object.assign(st, d.pageSetups[k]); else c.msg(`Page setup "${String(ps).trim()}" not found.`); }
    }
    for (;;) {
      const s = await c.string(`Enter an output device name or [?] <${DEVICES[st.format] || 'PDF file'}>:`, { default: '', spaces: true }); if (s === null || s === undefined) return;
      const t = String(s).trim();
      if (t === '?') { c.msg(Object.values(DEVICES).join(', ')); continue; }
      if (!t) break;
      const dv = devOf(t); if (!dv || dv === 'none') { c.msg(`Output device "${t}" not found.`); continue; }
      st.format = dv; break;
    }
    if (detailed) {
      for (;;) {
        const s = await c.string(`Enter paper size or [?] <${st.paper}>:`, { default: st.paper, spaces: true }); if (s === null || s === undefined) return;
        const t = String(s).trim() || st.paper; if (t === '?') { c.msg(LY.PAPER_NAMES.join(', ')); continue; }
        const k = LY.PAPER_NAMES.find((x) => same(x, t) || same(x, t.replace(/^ISO[ _]/i, '').replace(/[ _(].*$/, ''))); if (!k) { c.msg(`Paper size "${t}" not found.`); continue; }
        st.paper = k; break;
      }
      const un = await c.keyword('Enter paper units [Inches/Millimeters] <Millimeters>:', ['Inches', 'Millimeters'], 'Millimeters'); if (!un) return; st.inches = un === 'Inches';
      const o = await c.keyword(`Enter drawing orientation [Portrait/Landscape] <${st.landscape ? 'Landscape' : 'Portrait'}>:`, ['Portrait', 'Landscape'], st.landscape ? 'Landscape' : 'Portrait'); if (!o) return; st.landscape = o === 'Landscape';
      const ud = await c.keyword(`Plot upside down? [Yes/No] <${st.upsideDown ? 'Yes' : 'No'}>:`, ['Yes', 'No'], st.upsideDown ? 'Yes' : 'No'); if (!ud) return; st.upsideDown = ud === 'Yes';
      const areas = lay ? ['Display', 'Extents', 'Layout', 'View', 'Window'] : ['Display', 'Extents', 'Limits', 'View', 'Window'];
      const defA = areas.find((x) => x.toLowerCase() === st.area) || (lay ? 'Layout' : 'Display');
      const a = await c.keyword(`Enter plot area [${areas.join('/')}] <${defA}>:`, areas, defA); if (!a) return;
      st.area = a.toLowerCase();
      if (a === 'View') { const v = await c.string('Enter view name <>:', { default: '', spaces: true }); if (v === null || v === undefined) return; st.view = String(v).trim(); }
      if (a === 'Window') {
        const w0 = st.window || [0, 0, 0, 0];
        const p1 = await c.string(`Enter lower left corner of window <${w0[0].toFixed(6)},${w0[1].toFixed(6)}>:`, { default: `${w0[0]},${w0[1]}` }); if (p1 === null || p1 === undefined) return;
        const p2 = await c.string(`Enter upper right corner of window <${w0[2].toFixed(6)},${w0[3].toFixed(6)}>:`, { default: `${w0[2]},${w0[3]}` }); if (p2 === null || p2 === undefined) return;
        const a1 = String(p1).split(',').map(Number), a2 = String(p2).split(',').map(Number);
        if ([...a1, ...a2].some((x) => !Number.isFinite(x)) || a1.length < 2 || a2.length < 2) { c.msg('Requires two points as x,y.'); return; }
        st.window = [Math.min(a1[0], a2[0]), Math.min(a1[1], a2[1]), Math.max(a1[0], a2[0]), Math.max(a1[1], a2[1])];
      }
      for (;;) {
        const cur = st.fit ? 'Fit' : `${f4(st.mm || 1).replace(/\.?0+$/, '')}=${f4(st.units || 1).replace(/\.?0+$/, '')}`;
        const s = await c.string(`Enter plot scale (Plotted Millimeters=Drawing Units) or [Fit] <${cur}>:`, { default: '' }); if (s === null || s === undefined) return;
        const t = String(s).trim(); if (!t) break;
        if (/^f(it)?$/i.test(t)) { st.fit = true; break; }
        const m = /^([\d.]+)\s*[=:]\s*([\d.]+)$/.exec(t);
        if (m && +m[1] > 0 && +m[2] > 0) { st.fit = false; st.mm = +m[1]; st.units = +m[2]; break; }
        if (+t > 0) { st.fit = false; st.mm = +t; st.units = 1; break; }
        c.msg('Requires a scale as mm=units, or Fit.');
      }
      for (;;) {
        const s = await c.string(`Enter plot offset (x,y) or [Center] <${(+st.ox || 0).toFixed(2)},${(+st.oy || 0).toFixed(2)}>:`, { default: '' }); if (s === null || s === undefined) return;
        const t = String(s).trim(); if (!t) break;
        if (/^c(enter)?$/i.test(t)) { st.center = true; break; }
        const q = t.split(',').map(Number); if (q.length === 2 && q.every(Number.isFinite)) { st.center = false; st.ox = q[0]; st.oy = q[1]; break; }
        c.msg('Requires x,y or Center.');
      }
      const ws = await c.keyword(`Plot with plot styles? [Yes/No] <${st.withStyles === false ? 'No' : 'Yes'}>:`, ['Yes', 'No'], st.withStyles === false ? 'No' : 'Yes'); if (!ws) return; st.withStyles = ws === 'Yes';
      if (st.withStyles) {
        const pt = await c.string(`Enter plot style table name or [?] (enter . for none) <${st.penTable && st.penTable !== 'None' ? st.penTable : ''}>:`, { default: '', spaces: true }); if (pt === null || pt === undefined) return;
        const t = String(pt).trim(); if (t === '.') st.penTable = 'None'; else if (t && t !== '?') st.penTable = t;
      }
      const lw = await c.keyword(`Plot with lineweights? [Yes/No] <${st.lineweights === false ? 'No' : 'Yes'}>:`, ['Yes', 'No'], st.lineweights === false ? 'No' : 'Yes'); if (!lw) return; st.lineweights = lw === 'Yes';
      if (lay) {
        const sl = await c.keyword(`Scale lineweights with plot scale? [Yes/No] <${st.scaleLw ? 'Yes' : 'No'}>:`, ['Yes', 'No'], st.scaleLw ? 'Yes' : 'No'); if (!sl) return; st.scaleLw = sl === 'Yes';
        const pf = await c.keyword('Plot paper space first? [Yes/No] <No>:', ['Yes', 'No'], 'No'); if (!pf) return;
        const hp = await c.keyword('Hide paperspace objects? [Yes/No] <No>:', ['Yes', 'No'], 'No'); if (!hp) return;
      } else {
        const sh = await c.keyword('Enter shade plot setting [As displayed/legacy Wireframe/legacy Hidden/Visual styles/Rendered] <As displayed>:', ['As displayed', 'legacy Wireframe', 'legacy Hidden', 'Visual styles', 'Rendered'], 'As displayed'); if (!sh) return;
      }
    }
    if (st.format !== 'print') {
      const base = String(A.fileName ? A.fileName() : 'Drawing1').replace(/\.[^.]+$/, '');
      const def = `${base}-${layName || 'Model'}.${st.format}`;
      const fn = await c.string(`Enter file name <${def}>:`, { default: def, spaces: true }); if (fn === null || fn === undefined) return;
      st.fileName = String(fn).trim() || def;
    } else {
      const w = await c.keyword('Write the plot to a file [Yes/No] <N>:', ['Yes', 'No'], 'No'); if (!w) return;
    }
    const sv = await c.keyword('Save changes to page setup [Yes/No]? <N>', ['Yes', 'No'], 'No'); if (!sv) return;
    const go = await c.keyword('Proceed with plot [Yes/No] <Y>:', ['Yes', 'No'], 'Yes'); if (go !== 'Yes') return;
    if (sv === 'Yes') c.editDoc((dd) => { const { fileName: _f, ...keep } = st; void _f; if (layName) { const L = LY.findLayout(dd, layName); if (L) L.plot = keep; } else dd.modelPlot = keep; });
    try { await A.plotTo(st, layName); } catch (e) { if (e && e.name !== 'AbortError') c.msg(`Plot failed: ${e.message || e}`); }
  }
  C['-PLOT'] = plotCli; CMDS['-PLOT'] = plotCli;

  // ---------------------------------------------------------------- -VPORTS on a layout runs the floating viewport prompts
  { const vp0 = cmd('-VPORTS'); const mv = () => cmd('MVIEW'); if (vp0) { const f = (c) => (A.curLayout() && mv() ? mv()(c) : vp0(c)); if (C['-VPORTS']) C['-VPORTS'] = f; CMDS['-VPORTS'] = f; } }

  // ---------------------------------------------------------------- LAYOUT: Template and SAveas
  { const lay0 = cmd('LAYOUT');
    if (lay0) {
      const f = async (c) => {
        const k = await c.keyword('Enter layout option [Copy/Delete/New/Template/Rename/SAveas/Set/?] <set>:', ['Copy', 'Delete', 'New', 'Template', 'Rename', 'SAveas', 'Set', '?'], 'Set');
        if (k === null || k === undefined) return;
        if (k === 'Template') {
          const file = A.pickFile ? await A.pickFile('.dwt,.2dcad,.dxf,.json') : null; if (!file) { c.msg('No template chosen.'); return; }
          let src; try { src = /^\s*0\s*\r?\n\s*SECTION/.test(file.text) && A.parseDXF ? A.parseDXF(file.text) : JSON.parse(file.text); } catch (e) { c.msg(`Template not read: ${e.message}`); return; }
          const list = (src.layouts || []).map((L) => L.name);
          if (!list.length) { c.msg('That file has no layouts.'); return; }
          const s = await c.string(`Enter layout name(s) or [?] <${list[0]}>:`, { default: list[0], spaces: true }); if (s === null || s === undefined) return;
          const want = String(s).trim() === '*' ? list : String(s).split(',').map((x) => x.trim()).filter(Boolean);
          c.editDoc((dd) => { for (const w of want) { const L = (src.layouts || []).find((x) => same(x.name, w)); if (!L) continue; let nm = L.name, i = 1; while (LY.findLayout(dd, nm)) nm = `${L.name} (${++i})`; dd.layouts = [...(dd.layouts || []), { ...JSON.parse(JSON.stringify(L)), name: nm }]; } });
          return;
        }
        if (k === 'SAveas') {
          const cur = A.curLayout() ? A.curLayout().name : ((doc().layouts || [])[0] || {}).name;
          const s = await c.string(`Enter layout to save to template <${cur}>:`, { default: cur, spaces: true }); if (s === null || s === undefined) return;
          const L = LY.findLayout(doc(), String(s).trim() || cur); if (!L) { c.msg(`Layout "${s}" not found.`); return; }
          const out = { version: 1, layers: doc().layers, blocks: doc().blocks, ents: [], layouts: [JSON.parse(JSON.stringify(L))] };
          if (A.saveText) await A.saveText(`${L.name}.dwt`, JSON.stringify(out));
          return;
        }
        const c2 = Object.create(c); let first = true;
        c2.keyword = (p, kw, d) => { if (first) { first = false; return Promise.resolve(k); } return c.keyword(p, kw, d); };
        return lay0(c2);
      };
      if (C.LAYOUT) C.LAYOUT = f; CMDS.LAYOUT = f;
    }
  }

  // ---------------------------------------------------------------- FILLET / CHAMFER on polyline segments
  // Two segments of one polyline that meet get the arc or the bevel inside the polyline; a line and the end segment
  // of an open polyline are joined into it, as the usual result is one polyline.
  const hyp = Math.hypot;
  const segIndex = (pl, q) => { const n = pl.pts.length, m = pl.closed ? n : n - 1; let bi = 0, bd = Infinity; for (let i = 0; i < m; i++) { const a = pl.pts[i], b = pl.pts[(i + 1) % n]; const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1; const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / L2)); const d = hyp(a[0] + t * dx - q[0], a[1] + t * dy - q[1]); if (d < bd) { bd = d; bi = i; } } return bi; };
  const segLine = (pl, i) => { const n = pl.pts.length, a = pl.pts[i], b = pl.pts[(i + 1) % n]; return { type: 'line', id: pl.id, layer: pl.layer, color: pl.color, x1: a[0], y1: a[1], x2: b[0], y2: b[1], _pl: { id: pl.id, i } }; };
  const bulged = (pl, i) => !!(pl.pts[i] && pl.pts[i][2]);
  function cornerSame(c, pl, i, j, kind, sharp) {
    const n = pl.pts.length;
    let v = -1;
    if (j === i + 1) v = j; else if (i === j + 1) v = i; else if (pl.closed && ((i === 0 && j === n - 1) || (j === 0 && i === n - 1))) v = 0;
    if (v < 0 || (!pl.closed && (v === 0 || v === n - 1))) { c.msg('Select two segments of the polyline that meet.'); return; }
    const pv = (v - 1 + n) % n, nv = (v + 1) % n;
    if (bulged(pl, pv) || bulged(pl, v)) { c.msg('Arc segments of a polyline are filleted with the Polyline option.'); return; }
    const V = pl.pts[v], Pp = pl.pts[pv], N = pl.pts[nv];
    const l1 = hyp(Pp[0] - V[0], Pp[1] - V[1]), l2 = hyp(N[0] - V[0], N[1] - V[1]); if (!(l1 > 0 && l2 > 0)) return;
    const u1 = [(Pp[0] - V[0]) / l1, (Pp[1] - V[1]) / l1], u2 = [(N[0] - V[0]) / l2, (N[1] - V[1]) / l2];
    const cosT = Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1])), th = Math.acos(cosT);
    if (th < 1e-9 || Math.PI - th < 1e-9) { c.msg('The segments are parallel.'); return; }
    let t1, t2, bulge = 0;
    if (kind === 'fillet') {
      const r = sharp ? 0 : (A.getVar('FILLETRAD') ?? c.st.filletR ?? 0);
      if (!(r > 0)) return; // already a sharp corner
      t1 = t2 = r / Math.tan(th / 2);
      const turn = (V[0] - Pp[0]) * (N[1] - V[1]) - (V[1] - Pp[1]) * (N[0] - V[0]);
      bulge = Math.tan((Math.PI - th) / 4) * (turn > 0 ? 1 : -1);
    } else {
      const d1 = c.st.chamD1 || 0, d2 = c.st.chamD2 ?? d1; if (sharp || (!(d1 > 0) && !(d2 > 0))) return;
      const firstIsPrev = (i === pv) || (pv === n - 1 && i === n - 1);
      t1 = firstIsPrev ? d1 : d2; t2 = firstIsPrev ? d2 : d1;
    }
    if (t1 > l1 + 1e-9 || t2 > l2 + 1e-9) { c.msg(kind === 'fillet' ? 'Radius is too large.' : 'Distance is too large.'); return; }
    const T1 = [V[0] + u1[0] * t1, V[1] + u1[1] * t1], T2 = [V[0] + u2[0] * t2, V[1] + u2[1] * t2];
    const pts = pl.pts.map((q) => q.slice());
    pts.splice(v, 1, bulge ? [T1[0], T1[1], bulge] : T1, T2);
    c.update({ ...pl, pts });
  }
  function wrapCorner(inner, kind) {
    return async (c) => {
      let firstPl = null; const join = { seg: null, upd: null, add: null, other: null };
      const c2 = Object.create(c);
      c2.entity = async (prompt, o = {}) => {
        const corner = o.types && o.types.includes('line') && !o.types.includes('polyline');
        if (!corner) return c.entity(prompt, o);
        const p = await c.entity(prompt, { ...o, types: [...o.types, 'polyline'] });
        const isFirst = /first/i.test(prompt);
        if (isFirst && p && typeof p === 'object' && p.ent) Object.assign(join, { seg: null, upd: null, add: null, other: null });
        if (p && typeof p === 'object' && p.ent && p.ent.type !== 'polyline') join.other = p.ent.id; // the line that may be joined
        if (!p || typeof p !== 'object' || !p.ent || p.ent.type !== 'polyline') { if (isFirst) firstPl = null; return p; }
        const pl = p.ent, i = segIndex(pl, p.pt);
        if (isFirst) { firstPl = { ent: pl, i }; join.seg = { id: pl.id, i }; return { ...p, ent: segLine(pl, i) }; }
        if (firstPl && firstPl.ent.id === pl.id) { cornerSame(c, c.get(pl.id) || pl, firstPl.i, i, kind, !!p.shift); return null; }
        if (bulged(pl, i)) { c.msg('Arc segments of a polyline are filleted with the Polyline option.'); return null; }
        if (firstPl) { c.msg('Select one polyline and one line.'); return null; }
        join.seg = { id: pl.id, i };
        return { ...p, ent: segLine(pl, i) };
      };
      c2.update = (e) => { if (join.seg && e.id === join.seg.id && e.type !== 'polyline') { join.upd = e; return e; } return c.update(e); };
      c2.remove = (ids) => c.remove(ids.filter((id) => !(join.seg && id === join.seg.id)));
      c2.add = (e) => { if (join.seg && (join.upd || e.type === 'arc' || e.type === 'line')) { join.add = e; return { ...e, id: '_join' }; } return c.add(e); };
      await inner(c2);
      if (!join.seg || !join.upd) { if (join.add) c.add(join.add); return; }
      // move the polyline's free end and take the arc (or bevel) and the line into it
      const pl = c.get(join.seg.id); if (!pl) return;
      const n = pl.pts.length, i = join.seg.i, A0 = pl.pts[i], B0 = pl.pts[(i + 1) % n], e = join.upd;
      const near = (q, x, y) => hyp(q[0] - x, q[1] - y) < 1e-7;
      const pts = pl.pts.map((q) => q.slice());
      let atEnd;
      if (near(A0, e.x1, e.y1) || near(A0, e.x2, e.y2)) { atEnd = true; const m = near(A0, e.x1, e.y1) ? [e.x2, e.y2] : [e.x1, e.y1]; pts[(i + 1) % n] = [m[0], m[1]]; }
      else { atEnd = false; const m = near(B0, e.x1, e.y1) ? [e.x2, e.y2] : [e.x1, e.y1]; pts[i] = [m[0], m[1], ...(pts[i][2] ? [pts[i][2]] : [])]; }
      if (pl.closed || (atEnd && i + 1 !== n - 1) || (!atEnd && i !== 0)) { c.msg('Only the end segment of an open polyline joins a line.'); if (join.add) c.add(join.add); return; }
      const endPt = atEnd ? pts[n - 1] : pts[0];
      const other = join.other ? c.get(join.other) : null;
      const chain = []; // points after the polyline's end, in order, each [x, y, bulge of the segment from the previous one]
      let tip = endPt;
      if (join.add) {
        const j = join.add;
        if (j.type === 'arc') {
          const s0 = [j.cx + j.r * Math.cos(j.a1), j.cy + j.r * Math.sin(j.a1)], s1 = [j.cx + j.r * Math.cos(j.a2), j.cy + j.r * Math.sin(j.a2)];
          let inc = j.a2 - j.a1; while (inc <= 0) inc += 2 * Math.PI; while (inc > 2 * Math.PI) inc -= 2 * Math.PI;
          const fromStart = hyp(s0[0] - tip[0], s0[1] - tip[1]) <= hyp(s1[0] - tip[0], s1[1] - tip[1]);
          chain.push({ to: fromStart ? s1 : s0, b: Math.tan(inc / 4) * (fromStart ? 1 : -1) }); tip = fromStart ? s1 : s0;
        } else if (j.type === 'line') { const a = [j.x1, j.y1], b = [j.x2, j.y2]; const far = hyp(a[0] - tip[0], a[1] - tip[1]) > hyp(b[0] - tip[0], b[1] - tip[1]) ? a : b; chain.push({ to: far, b: 0 }); tip = far; }
      }
      if (other && other.type === 'line') { const a = [other.x1, other.y1], b = [other.x2, other.y2]; const da = hyp(a[0] - tip[0], a[1] - tip[1]), db = hyp(b[0] - tip[0], b[1] - tip[1]); if (Math.min(da, db) < 1e-6) chain.push({ to: da < db ? b : a, b: 0 }); }
      if (atEnd) { let last = pts[n - 1]; for (const k of chain) { pts[pts.length - 1] = [last[0], last[1], ...(k.b ? [k.b] : [])]; pts.push([k.to[0], k.to[1]]); last = k.to; } }
      else { for (const k of chain) { pts.unshift([k.to[0], k.to[1], ...(k.b ? [-k.b] : [])]); } }
      c.update({ ...pl, pts });
      if (other && chain.length && other.type === 'line' && chain[chain.length - 1].b === 0 && (!join.add || chain.length > 1)) c.remove([other.id]);
    };
  }
  for (const [nm, kind] of [['FILLET', 'fillet'], ['CHAMFER', 'chamfer']]) { const f0 = cmd(nm); if (f0) { const f = wrapCorner(f0, kind); if (C[nm]) C[nm] = f; CMDS[nm] = f; } }

  return {
    /** A new dimension takes the current style's overrides (dimension variables typed at the Command prompt). */
    onNew(n) {
      if (!n || n.type !== 'dim' || n.ov) return n;
      const ov = activeOv(); if (!ov) return n;
      if (n.style != null && !same(n.style, curDim())) return n;
      return { ...n, ov: { ...ov } };
    },
    activeOv: () => activeOv(),
  };
}
