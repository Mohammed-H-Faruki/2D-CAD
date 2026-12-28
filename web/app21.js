// 2DCAD — round 21: the "Third pass" rows of GAPS.md. Text Style and Attribute Definition dialogs (STYLE / ATTDEF,
// with -STYLE / -ATTDEF kept on the command line), Table Style and Insert Table dialogs, and smaller screen fixes.
import * as AN from './annot.js';
import * as BE from './blockedit.js';
import * as TB from './table.js';
import * as G from './geom.js';
import { CMDS, HATCH_UI } from './commands.js';
import * as HT from './hatch.js';
import { ICONS } from './icons.js';

const RAD = Math.PI / 180;
export const R21_DESCS = {
  MLEADERREMOVE: 'Remove leader lines from a multileader', NAVBAR: 'Show or hide the navigation bar', FILETAB: 'Show the file tabs', FILETABCLOSE: 'Hide the file tabs', FILETABTOGGLE: 'Show or hide the file tabs',
  LAYOUTTABTOGGLE: 'Show or hide the Model and layout tabs', SWITCHWINDOWS: 'Switch to another open drawing',
  STYLE: 'Text Style dialog: fonts, height, width factor, oblique angle and effects', '-STYLE': 'Text styles on the command line',
  ATTDEF: 'Attribute Definition dialog', '-ATTDEF': 'Define an attribute on the command line',
  TABLESTYLE: 'Table Style dialog', '-TABLESTYLE': 'Table styles on the command line',
  TABLE: 'Insert Table dialog', '-TABLE': 'Insert a table from the command line',
};
export const R21_ALIASES = { ST: 'STYLE', DDSTYLE: 'STYLE', ATT: 'ATTDEF', DDATTDEF: 'ATTDEF', '-ATT': '-ATTDEF', TS: 'TABLESTYLE', TB: 'TABLE' };
/** Fonts offered in the Text Style dialog: our four built-in kinds, then common system families. */
export const FONT_LIST = [['sans', 'Sans (plain lettering)'], ['serif', 'Serif'], ['mono', 'Mono'], ['stroke', 'Stroke (single-line lettering)'],
  ['Arial', 'Arial'], ['Calibri', 'Calibri'], ['Segoe UI', 'Segoe UI'], ['Times New Roman', 'Times New Roman'], ['Courier New', 'Courier New'], ['Verdana', 'Verdana']];
export const FONT_STYLES = ['Regular', 'Bold', 'Italic', 'Bold Italic'];
/** The style object the dialog edits → the patch stored in doc.textStyles. */
export function stylePatch(f) {
  const p = { font: f.font || 'sans', height: Math.max(0, +f.height || 0), width: +f.width > 0 ? +f.width : 1, oblique: (+f.obliqueDeg || 0) * RAD };
  for (const k of ['annotative', 'orient', 'upside', 'backward', 'vertical', 'bigfont']) if (f[k]) p[k] = true;
  if (/Bold/.test(f.fstyle || '')) p.bold = true;
  if (/Italic/.test(f.fstyle || '')) p.italic = true;
  return p;
}
export function styleForm(st) {
  return { font: st.font || 'sans', fstyle: st.bold && st.italic ? 'Bold Italic' : st.bold ? 'Bold' : st.italic ? 'Italic' : 'Regular', height: +st.height || 0, width: +st.width > 0 ? +st.width : 1,
    obliqueDeg: Math.round(((+st.oblique || 0) / RAD) * 1e6) / 1e6, annotative: !!st.annotative, orient: !!st.orient, upside: !!st.upside, backward: !!st.backward, vertical: !!st.vertical, bigfont: !!st.bigfont };
}
/** Text styles used by any object (for the "Styles in use" filter and Delete). */
export function stylesInUse(doc) {
  const u = new Set();
  const scan = (ents) => { for (const e of ents || []) if (['text', 'mtext', 'attdef', 'mleader', 'table'].includes(e.type)) u.add(String(e.style || AN.STD).toUpperCase()); };
  scan(doc.ents); for (const b of Object.values(doc.blocks || {})) scan(b.ents);
  for (const s of Object.values(doc.dimStyles || {})) if (s && s.txsty) u.add(String(s.txsty).toUpperCase());
  u.add(String(doc.ctextstyle || AN.STD).toUpperCase());
  return u;
}
/** Attribute definition from the Attribute Definition dialog's fields. */
export function attdefFrom(f, at, doc) {
  const a = BE.newAttdef({ tag: f.tag, prompt: f.prompt, def: f.def, x: at[0], y: at[1], h: +f.h > 0 ? +f.h : 2.5, rot: (+f.rotDeg || 0) * RAD, invisible: f.invisible, constant: f.constant, style: f.style && f.style !== AN.STD ? f.style : (doc && doc.ctextstyle) || undefined });
  if (f.verify) a.verify = true;
  if (f.preset) a.preset = true;
  if (f.lock === false) a.unlocked = true;
  if (f.multi) { a.multi = true; if (+f.bw > 0) a.bw = +f.bw; }
  if (f.annotative) a.annotative = true;
  const j = f.just || 'L';
  if (j !== 'L') { a.just = j; a.align = AN.justAlign(j); }
  return a;
}
/** Where the next attribute goes when "Align below previous attribute definition" is on. */
export const belowPrev = (prev) => [prev.x, prev.y - (prev.h || 2.5) * AN.LINE_STEP];

export function install(A) {
  const { esc } = A;
  const C = A.APPCMDS;
  const doc = () => A.doc;
  const q = (root, s) => root.querySelector(s);
  const head = (t) => `<div class="card-head"><span>${esc(t)}</span><button class="mini" data-x>×</button></div>`;
  const wire = (c) => { c.querySelectorAll('[data-x]').forEach((b) => (b.onclick = A.closeDialog)); c.querySelectorAll('input,select,textarea').forEach((i) => i.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); })); return c; };
  const fs = (legend, body, extra = '') => `<fieldset class="r21fs"${extra}><legend>${esc(legend)}</legend>${body}</fieldset>`;
  const chk = (id, label, on, dis) => `<label class="chk"><input type="checkbox" id="${id}"${on ? ' checked' : ''}${dis ? ' disabled' : ''}> ${esc(label)}</label>`;
  const opt = (v, t, cur) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(t)}</option>`;
  const num = (v) => String(Math.round(+v * 1e4) / 1e4);
  const hooks = {};

  // ---------------------------------------------------------------- Text Style dialog (STYLE)
  const styleCmd0 = C.STYLE || CMDS.STYLE;
  function writeStyle(d, name, patch) {
    const m = { ...AN.defaultTextStyles(), ...(d.textStyles || {}) };
    const std = AN.findKey(m, AN.STD); if (std && std !== AN.STD && m[AN.STD]) delete m[AN.STD];
    const k = AN.findKey(m, name) ?? name;
    const keep = { ...(m[k] || {}) }; for (const f of ['bold', 'italic', 'annotative', 'orient', 'upside', 'backward', 'vertical', 'bigfont']) delete keep[f];
    m[k] = { ...AN.TEXTSTYLE_DEFAULT, ...keep, ...patch };
    if (patch.font !== keep.font) delete m[k].file;
    d.textStyles = m;
  }
  function textStyleDialog(pick) {
    const d = doc();
    const st = { sel: pick || AN.textStyleOf(d, d.ctextstyle).name, filter: 'all', form: null, dirty: false, adding: false };
    const load = () => { st.form = styleForm(AN.textStyleOf(doc(), st.sel)); st.dirty = false; };
    load();
    const c = wire(A.openDialog(`${head('Text Style')}
      <div class="opt-note">Current text style: <b id="tsCur"></b></div>
      <div class="r21cols" style="grid-template-columns:170px 1fr 120px">
        <div><div class="r21lab">Styles:</div><select id="tsList" size="9" style="width:100%"></select>
          <select id="tsFilt" style="width:100%;margin-top:4px">${opt('all', 'All styles', 'all')}${opt('used', 'Styles in use', '')}</select>
          <canvas id="tsPrev" width="170" height="56" class="r21prev"></canvas></div>
        <div>
          ${fs('Font', `<label>Font Name <select id="tsFont"></select></label><label>Font Style <select id="tsFS">${FONT_STYLES.map((s) => opt(s, s, '')).join('')}</select></label>${chk('tsBig', 'Use Big Font', false)}`)}
          ${fs('Size', `${chk('tsAnno', 'Annotative', false)}<br>${chk('tsOrient', 'Match text orientation to layout', false)}<label><span id="tsHLab">Height</span> <input id="tsH" style="width:80px"></label>`)}
          ${fs('Effects', `<div class="r21cols" style="grid-template-columns:1fr 1fr">${chk('tsUp', 'Upside down', false)}<label>Width Factor <input id="tsW" style="width:60px"></label>${chk('tsBack', 'Backwards', false)}<label>Oblique Angle <input id="tsObl" style="width:60px"></label>${chk('tsVert', 'Vertical', false)}</div>`)}
        </div>
        <div class="r21btns"><button class="btn" id="tsSet">Set Current</button><button class="btn" id="tsNew">New…</button><button class="btn" id="tsDel">Delete</button></div>
      </div>
      <div class="row" id="tsNewRow" style="display:none"><label>Style Name: <input id="tsNewName" style="width:180px"></label><button class="btn primary" id="tsNewOk">OK</button><button class="btn" id="tsNewNo">Cancel</button></div>
      <div class="row"><span class="spacer"></span><button class="btn" id="tsApply" disabled>Apply</button><button class="btn" id="tsClose">Close</button></div>`));
    const list = q(c, '#tsList');
    const fillList = () => {
      const used = stylesInUse(doc());
      const names = AN.textStyleNames(doc()).filter((n) => st.filter === 'all' || used.has(n.toUpperCase()));
      list.innerHTML = names.map((n) => opt(n, n, st.sel)).join('');
      q(c, '#tsCur').textContent = AN.textStyleOf(doc(), doc().ctextstyle).name;
    };
    const fillForm = () => {
      const f = st.form, fonts = FONT_LIST.some(([v]) => v.toLowerCase() === String(f.font).toLowerCase()) ? FONT_LIST : [...FONT_LIST, [f.font, f.font]];
      q(c, '#tsFont').innerHTML = fonts.map(([v, t]) => opt(v, t, FONT_LIST.find(([x]) => x.toLowerCase() === String(f.font).toLowerCase())?.[0] ?? f.font)).join('');
      q(c, '#tsFS').value = f.fstyle; q(c, '#tsH').value = num(f.height); q(c, '#tsW').value = num(f.width); q(c, '#tsObl').value = num(f.obliqueDeg);
      for (const [id, k] of [['#tsBig', 'bigfont'], ['#tsAnno', 'annotative'], ['#tsOrient', 'orient'], ['#tsUp', 'upside'], ['#tsBack', 'backward'], ['#tsVert', 'vertical']]) q(c, id).checked = !!f[k];
      sync();
    };
    const sync = () => { // which controls apply to the chosen font (single-line lettering has no font style but can use a big font and run vertically)
      const stroke = /^stroke$/i.test(st.form.font);
      q(c, '#tsFS').disabled = stroke; q(c, '#tsBig').disabled = !stroke; q(c, '#tsVert').disabled = !stroke;
      q(c, '#tsOrient').disabled = !q(c, '#tsAnno').checked;
      q(c, '#tsHLab').textContent = q(c, '#tsAnno').checked ? 'Paper Text Height' : 'Height';
      q(c, '#tsApply').disabled = !st.dirty; q(c, '#tsClose').textContent = st.dirty ? 'Cancel' : 'Close';
      q(c, '#tsDel').disabled = st.sel.toUpperCase() === AN.STD.toUpperCase() || st.sel === AN.textStyleOf(doc(), doc().ctextstyle).name || stylesInUse(doc()).has(st.sel.toUpperCase());
      preview();
    };
    const read = () => {
      const f = st.form;
      f.font = q(c, '#tsFont').value; f.fstyle = q(c, '#tsFS').value;
      const h = parseFloat(q(c, '#tsH').value); if (isFinite(h) && h >= 0) f.height = h;
      const w = parseFloat(q(c, '#tsW').value); if (isFinite(w) && w > 0) f.width = w;
      const o = parseFloat(q(c, '#tsObl').value); if (isFinite(o) && Math.abs(o) <= 85) f.obliqueDeg = o;
      for (const [id, k] of [['#tsBig', 'bigfont'], ['#tsAnno', 'annotative'], ['#tsOrient', 'orient'], ['#tsUp', 'upside'], ['#tsBack', 'backward'], ['#tsVert', 'vertical']]) f[k] = q(c, id).checked && !q(c, id).disabled;
      st.dirty = true; sync();
    };
    function preview() { try { preview0(); } catch { /* no canvas drawing here */ } }
    function preview0() {
      const cv = q(c, '#tsPrev'); const g = cv && cv.getContext && cv.getContext('2d'); if (!g) return;
      const f = st.form; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); g.fillStyle = '#f2f4f6'; g.fillRect(0, 0, cv.width, cv.height);
      g.translate(cv.width / 2, cv.height / 2 + 8); g.scale((f.backward ? -1 : 1) * Math.min(2, f.width), f.upside ? -1 : 1); g.transform(1, 0, -Math.tan((f.obliqueDeg || 0) * RAD), 1, 0, 0);
      g.fillStyle = '#1b2028'; g.textAlign = 'center'; g.font = `${/Italic/.test(f.fstyle) ? 'italic ' : ''}${/Bold/.test(f.fstyle) ? 'bold ' : ''}22px ${AN.fontCss(f.font)}`; g.fillText('AaBb123', 0, 0);
    }
    const apply = () => { if (!st.dirty) return; const name = st.sel, p = stylePatch(st.form); A.editDoc((d) => writeStyle(d, name, p)); st.dirty = false; A.echo(`Text style "${name}" updated.`); fillList(); sync(); };
    const leave = () => { if (st.dirty && (typeof window === 'undefined' || typeof window.confirm !== 'function' || window.confirm(`The style "${st.sel}" has been changed. Save the changes?`))) apply(); };
    c.querySelectorAll('#tsFont,#tsFS,#tsBig,#tsAnno,#tsOrient,#tsUp,#tsBack,#tsVert').forEach((x) => (x.onchange = read));
    c.querySelectorAll('#tsH,#tsW,#tsObl').forEach((x) => { x.oninput = read; });
    list.onchange = () => { leave(); st.sel = list.value; load(); fillForm(); };
    q(c, '#tsFilt').onchange = () => { st.filter = q(c, '#tsFilt').value; fillList(); };
    q(c, '#tsApply').onclick = apply;
    q(c, '#tsClose').onclick = () => A.closeDialog();
    q(c, '#tsSet').onclick = () => { apply(); A.editDoc((d) => { if (st.sel.toUpperCase() === AN.STD.toUpperCase()) delete d.ctextstyle; else d.ctextstyle = st.sel; }); A.refreshChips && A.refreshChips(); fillList(); sync(); };
    q(c, '#tsDel').onclick = () => {
      const n = st.sel; if (q(c, '#tsDel').disabled) return;
      A.editDoc((d) => { const m = { ...(d.textStyles || {}) }; delete m[AN.findKey(m, n)]; d.textStyles = m; });
      A.echo(`Text style "${n}" deleted.`); st.sel = AN.textStyleOf(doc(), doc().ctextstyle).name; load(); fillList(); fillForm();
    };
    q(c, '#tsNew').onclick = () => { let i = 1; while (AN.textStyleNames(doc()).some((n) => n.toLowerCase() === `style${i}`)) i++; q(c, '#tsNewName').value = `style${i}`; q(c, '#tsNewRow').style.display = ''; q(c, '#tsNewName').focus(); q(c, '#tsNewName').select && q(c, '#tsNewName').select(); };
    q(c, '#tsNewNo').onclick = () => { q(c, '#tsNewRow').style.display = 'none'; };
    q(c, '#tsNewOk').onclick = () => {
      const n = q(c, '#tsNewName').value.trim();
      if (!n || /[<>/\\":;?*|=`]/.test(n)) { A.echo('Invalid style name.', 'err'); return; }
      if (AN.textStyleNames(doc()).some((x) => x.toUpperCase() === n.toUpperCase())) { A.echo(`A style named "${n}" already exists.`, 'err'); return; }
      leave(); const p = stylePatch(st.form);
      A.editDoc((d) => { writeStyle(d, n, p); d.ctextstyle = n; });
      q(c, '#tsNewRow').style.display = 'none'; st.sel = n; load(); fillList(); fillForm(); A.refreshChips && A.refreshChips();
    };
    q(c, '#tsNewName').addEventListener('keydown', (e) => { if (e.key === 'Enter') q(c, '#tsNewOk').click(); });
    fillList(); fillForm();
    return c;
  }
  C['-STYLE'] = styleCmd0;
  C.STYLE = async (c) => { if (A.getVar('CMDDIA') === 0 || c.preset) return styleCmd0(c); textStyleDialog(); };
  hooks.textStyleDialog = textStyleDialog;
  hooks.saveTextStyle = (name, form, makeCurrent) => { const p = stylePatch({ ...styleForm(AN.textStyleOf(doc(), name)), ...form }); A.editDoc((d) => { writeStyle(d, name, p); if (makeCurrent) { if (name.toUpperCase() === AN.STD.toUpperCase()) delete d.ctextstyle; else d.ctextstyle = name; } }); };

  // ---------------------------------------------------------------- Attribute Definition dialog (ATTDEF)
  const attCmd0 = C.ATTDEF || CMDS.ATTDEF;
  let lastAtt = null; // the attribute this dialog made last (for "Align below previous attribute definition")
  const attForm = { invisible: false, constant: false, verify: false, preset: false, lock: true, multi: false, tag: '', prompt: '', def: '', onScreen: true, x: 0, y: 0, just: 'L', style: '', annotative: false, h: 2.5, rotDeg: 0, bw: 0, below: false };
  function attOk(f) { // the dialog's OK: check the tag, then place the attribute (on screen, at X/Y or below the previous one)
    if (!f.tag) { A.echo('Enter an attribute tag.', 'err'); return false; }
    if (/\s/.test(f.tag)) { A.echo('An attribute tag cannot contain spaces.', 'err'); return false; }
    A.closeDialog();
    const prev = f.below && lastAtt ? doc().ents.find((e) => e.id === lastAtt.id) : null;
    A.startRun('ATTDEF', async (cc) => {
      let at = prev ? belowPrev(prev) : [f.x, f.y];
      if (!prev && f.onScreen) { const p = await cc.point('Specify start point:'); if (!Array.isArray(p)) return; at = [p[0], p[1]]; }
      const ff = prev ? { ...f, just: prev.just || 'L', style: prev.style || AN.STD, h: prev.h, rotDeg: (prev.rot || 0) / RAD } : f;
      const a = attdefFrom(ff, at, doc());
      lastAtt = cc.add(a);
      void cc;
    });
    return true;
  }
  function attDialog() {
    const d = doc(), f = attForm;
    if (!f.style) f.style = AN.textStyleOf(d, d.ctextstyle).name;
    if (!(f.h > 0)) f.h = 2.5;
    const prevOk = !!(lastAtt && d.ents.some((e) => e.id === lastAtt.id));
    const c = wire(A.openDialog(`${head('Attribute Definition')}
      <div class="r21cols" style="grid-template-columns:200px 1fr">
        ${fs('Mode', [['adInv', 'Invisible', f.invisible], ['adCon', 'Constant', f.constant], ['adVer', 'Verify', f.verify], ['adPre', 'Preset', f.preset], ['adLock', 'Lock position', f.lock], ['adMul', 'Multiple lines', f.multi]].map(([i, t, v]) => chk(i, t, v)).join('<br>'))}
        ${fs('Attribute', `<label>Tag: <input id="adTag" value="${esc(f.tag)}" style="width:220px"></label><label>Prompt: <input id="adPr" value="${esc(f.prompt)}" style="width:220px"></label><label>Default: <input id="adDef" value="${esc(f.def)}" style="width:220px"></label>`)}
        ${fs('Insertion Point', `${chk('adOn', 'Specify on-screen', f.onScreen)}<label>X: <input id="adX" value="${num(f.x)}" style="width:90px"></label><label>Y: <input id="adY" value="${num(f.y)}" style="width:90px"></label><label>Z: <input id="adZ" value="0" style="width:90px" disabled></label>`)}
        ${fs('Text Settings', `<label>Justification: <select id="adJ">${AN.JUSTS.map((j) => opt(j, AN.JUST_NAMES[j], f.just)).join('')}</select></label>
          <label>Text style: <select id="adSt">${AN.textStyleNames(d).map((n) => opt(n, n, f.style)).join('')}</select></label>${chk('adAnno', 'Annotative', f.annotative)}
          <label>Text height: <input id="adH" value="${num(f.h)}" style="width:90px"></label><label>Rotation: <input id="adRot" value="${num(f.rotDeg)}" style="width:90px"></label>
          <label>Boundary width: <input id="adBW" value="${num(f.bw)}" style="width:90px"></label>`)}
      </div>
      ${chk('adBelow', 'Align below previous attribute definition', f.below && prevOk, !prevOk)}
      <div class="row"><span class="spacer"></span><button class="btn primary" id="adOk">OK</button><button class="btn" data-x>Cancel</button></div>`));
    const sync = () => {
      const on = q(c, '#adOn').checked, below = q(c, '#adBelow').checked && !q(c, '#adBelow').disabled;
      q(c, '#adX').disabled = on || below; q(c, '#adY').disabled = on || below; q(c, '#adOn').disabled = below;
      for (const id of ['#adJ', '#adSt', '#adAnno', '#adH', '#adRot']) q(c, id).disabled = below;
      q(c, '#adBW').disabled = !q(c, '#adMul').checked || below;
      q(c, '#adPr').disabled = q(c, '#adCon').checked; q(c, '#adPre').disabled = q(c, '#adCon').checked; q(c, '#adVer').disabled = q(c, '#adCon').checked;
    };
    c.querySelectorAll('input[type=checkbox]').forEach((x) => (x.onchange = sync)); sync();
    q(c, '#adTag').focus && q(c, '#adTag').focus();
    q(c, '#adOk').onclick = () => {
      const v = (id) => q(c, id).value, ck = (id) => q(c, id).checked && !q(c, id).disabled;
      Object.assign(f, { invisible: ck('#adInv'), constant: q(c, '#adCon').checked, verify: ck('#adVer'), preset: ck('#adPre'), lock: q(c, '#adLock').checked, multi: q(c, '#adMul').checked,
        tag: v('#adTag').trim(), prompt: v('#adPr'), def: v('#adDef'), onScreen: q(c, '#adOn').checked, x: parseFloat(v('#adX')) || 0, y: parseFloat(v('#adY')) || 0,
        just: v('#adJ'), style: v('#adSt'), annotative: q(c, '#adAnno').checked, h: parseFloat(v('#adH')) || f.h, rotDeg: parseFloat(v('#adRot')) || 0, bw: parseFloat(v('#adBW')) || 0, below: ck('#adBelow') });
      attOk(f);
    };
    return c;
  }
  C['-ATTDEF'] = attCmd0;
  C.ATTDEF = async (c) => { if (A.getVar('CMDDIA') === 0 || c.preset) return attCmd0(c); attDialog(); };
  hooks.attDialog = attDialog;
  hooks.attForm = attForm; hooks.attOk = (o) => attOk(Object.assign(attForm, o));

  // ---------------------------------------------------------------- Table Style dialog (TABLESTYLE)
  const tsCmd0 = C.TABLESTYLE || CMDS.TABLESTYLE;
  const tsNames = () => [TB.STD, ...Object.keys(doc().tableStyles || {}).filter((x) => x.toUpperCase() !== TB.STD.toUpperCase())];
  const tsUsed = () => { const u = new Set([String(doc().ctablestyle || TB.STD).toUpperCase()]); for (const e of doc().ents) if (e.type === 'table') u.add(String(e.style || TB.STD).toUpperCase()); return u; };
  function tableStyleDialog() {
    const st = { sel: TB.tableStyleOf(doc(), doc().ctablestyle).name, filter: 'all' };
    const c = wire(A.openDialog(`${head('Table Style')}
      <div class="opt-note">Current table style: <b id="tyCur"></b></div>
      <div class="r21cols" style="grid-template-columns:170px 1fr 120px">
        <div><div class="r21lab">Styles:</div><select id="tyList" size="8" style="width:100%"></select>
          <div class="r21lab" style="margin-top:4px">List:</div><select id="tyFilt" style="width:100%">${opt('all', 'All styles', 'all')}${opt('used', 'Styles in use', '')}</select></div>
        <div><div class="r21lab">Preview of: <span id="tyName"></span></div><canvas id="tyPrev" width="230" height="140" class="r21prev"></canvas></div>
        <div class="r21btns"><button class="btn" id="tySet">Set Current</button><button class="btn" id="tyNew">New…</button><button class="btn" id="tyMod">Modify…</button><button class="btn" id="tyDel">Delete</button></div>
      </div>
      <div class="row"><span class="spacer"></span><button class="btn" data-x>Close</button></div>`));
    const render = () => {
      const used = tsUsed();
      q(c, '#tyList').innerHTML = tsNames().filter((n) => st.filter === 'all' || used.has(n.toUpperCase())).map((n) => opt(n, n, st.sel)).join('');
      q(c, '#tyCur').textContent = TB.tableStyleOf(doc(), doc().ctablestyle).name; q(c, '#tyName').textContent = st.sel;
      q(c, '#tyDel').disabled = st.sel.toUpperCase() === TB.STD.toUpperCase() || used.has(st.sel.toUpperCase());
      tablePreview(q(c, '#tyPrev'), TB.tableStyleOf(doc(), st.sel));
    };
    q(c, '#tyList').onchange = () => { st.sel = q(c, '#tyList').value; render(); };
    q(c, '#tyFilt').onchange = () => { st.filter = q(c, '#tyFilt').value; render(); };
    q(c, '#tySet').onclick = () => { A.editDoc((d) => { if (st.sel.toUpperCase() === TB.STD.toUpperCase()) delete d.ctablestyle; else d.ctablestyle = st.sel; }); render(); };
    q(c, '#tyDel').onclick = () => { if (q(c, '#tyDel').disabled) return; const n = st.sel; A.editDoc((d) => { const m = { ...(d.tableStyles || {}) }; delete m[Object.keys(m).find((k) => k.toUpperCase() === n.toUpperCase())]; d.tableStyles = m; }); st.sel = TB.STD; render(); };
    q(c, '#tyNew').onclick = () => newTableStyle(st.sel);
    q(c, '#tyMod').onclick = () => modifyTableStyle(st.sel);
    render();
    return c;
  }
  function tablePreview(cv, sty) { try { tablePreview0(cv, sty); } catch { /* no canvas drawing here */ } }
  function tablePreview0(cv, sty) {
    const g = cv && cv.getContext && cv.getContext('2d'); if (!g) return;
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#f2f4f6'; g.fillRect(0, 0, cv.width, cv.height);
    const x0 = 15, y0 = 15, w = cv.width - 30, rh = 18, cols = 3; g.strokeStyle = '#59636e'; g.fillStyle = '#1b2028'; g.lineWidth = 1;
    const rows = [['title', sty.titleH], ['header', sty.headerH], ['data', sty.textH], ['data', sty.textH], ['data', sty.textH]];
    rows.forEach(([k, th], i) => {
      const y = y0 + i * rh; g.strokeRect(x0, y, w, rh);
      if (k !== 'title') for (let j = 1; j < cols; j++) { g.beginPath(); g.moveTo(x0 + (w * j) / cols, y); g.lineTo(x0 + (w * j) / cols, y + rh); g.stroke(); }
      const al = k === 'title' ? sty.titleAlign : k === 'header' ? sty.headerAlign : sty.align;
      g.font = `${Math.max(7, Math.min(13, th * 3.2))}px Arial, sans-serif`; g.textBaseline = 'middle';
      const cells = k === 'title' ? [[x0, w, 'Title']] : Array.from({ length: cols }, (_, j) => [x0 + (w * j) / cols, w / cols, k === 'header' ? 'Header' : 'Data']);
      for (const [cx, cw, t] of cells) { g.textAlign = al[1] === 'L' ? 'left' : al[1] === 'R' ? 'right' : 'center'; g.fillText(t, al[1] === 'L' ? cx + 3 : al[1] === 'R' ? cx + cw - 3 : cx + cw / 2, y + rh / 2); }
    });
  }
  function newTableStyle(from) {
    let i = 1; while (tsNames().some((n) => n.toLowerCase() === `copy of ${from}`.toLowerCase() + (i > 1 ? ` (${i})` : ''))) i++;
    const c = wire(A.openDialog(`${head('Create New Table Style')}
      <label>New Style Name: <input id="tnN" value="${esc(`Copy of ${from}${i > 1 ? ` (${i})` : ''}`)}" style="width:220px"></label>
      <label>Start With: <select id="tnF">${tsNames().map((n) => opt(n, n, from)).join('')}</select></label>
      <div class="row"><span class="spacer"></span><button class="btn primary" id="tnOk">Continue</button><button class="btn" id="tnNo">Cancel</button></div>`));
    q(c, '#tnNo').onclick = () => tableStyleDialog();
    q(c, '#tnOk').onclick = () => {
      const n = q(c, '#tnN').value.trim(); if (!n) return;
      if (tsNames().some((x) => x.toUpperCase() === n.toUpperCase())) { A.echo(`A style named "${n}" already exists.`, 'err'); return; }
      const { name: _x, ...base } = TB.tableStyleOf(doc(), q(c, '#tnF').value);
      A.editDoc((d) => { d.tableStyles = { ...(d.tableStyles || {}), [n]: { ...base } }; });
      modifyTableStyle(n, true);
    };
  }
  function modifyTableStyle(name, isNew) {
    const sty = TB.tableStyleOf(doc(), name), cell = { kind: 'data' };
    const key = { data: ['textH', 'align'], header: ['headerH', 'headerAlign'], title: ['titleH', 'titleAlign'] };
    const f = { ...sty };
    const c = wire(A.openDialog(`${head(`${isNew ? 'New' : 'Modify'} Table Style: ${name}`)}
      <div class="r21cols" style="grid-template-columns:1fr 1fr">
        <div>${fs('General', `<label>Table direction: <select id="tmDir">${opt('down', 'Down', f.dir === 'up' ? '' : 'down')}${opt('up', 'Up', f.dir === 'up' ? 'up' : '')}</select></label>`)}
          <canvas id="tmPrev" width="230" height="140" class="r21prev"></canvas></div>
        <div>${fs('Cell styles', `<select id="tmCell">${opt('data', 'Data', 'data')}${opt('header', 'Header', '')}${opt('title', 'Title', '')}</select>
          <div class="r21lab" style="margin-top:6px">Properties</div>
          <label>Alignment: <select id="tmAl">${TB.ALIGNS.map((a) => opt(a, AN.JUST_NAMES[a] || a, f.align)).join('')}</select></label>
          <label>Text height: <input id="tmH" style="width:80px"></label>
          <div class="r21lab" style="margin-top:6px">Margins</div>
          <label>Horizontal: <input id="tmMH" value="${num(f.margin)}" style="width:80px"></label>
          <label>Vertical: <input id="tmMV" value="${num(f.marginV ?? f.margin)}" style="width:80px"></label>`)}</div>
      </div>
      <div class="row"><span class="spacer"></span><button class="btn primary" id="tmOk">OK</button><button class="btn" id="tmNo">Cancel</button></div>`));
    const show = () => { const [h, a] = key[cell.kind]; q(c, '#tmH').value = num(f[h]); q(c, '#tmAl').value = f[a]; tablePreview(q(c, '#tmPrev'), f); };
    const read = () => { const [h, a] = key[cell.kind]; const v = parseFloat(q(c, '#tmH').value); if (v > 0) f[h] = v; f[a] = q(c, '#tmAl').value; const m = parseFloat(q(c, '#tmMH').value); if (m >= 0) f.margin = m; const mv = parseFloat(q(c, '#tmMV').value); if (mv >= 0) f.marginV = mv; f.dir = q(c, '#tmDir').value; tablePreview(q(c, '#tmPrev'), f); };
    q(c, '#tmCell').onchange = () => { read(); cell.kind = q(c, '#tmCell').value; show(); };
    c.querySelectorAll('#tmAl,#tmDir').forEach((x) => (x.onchange = read)); c.querySelectorAll('#tmH,#tmMH,#tmMV').forEach((x) => (x.oninput = read));
    q(c, '#tmNo').onclick = () => { if (isNew) A.editDoc((d) => { const m = { ...(d.tableStyles || {}) }; delete m[name]; d.tableStyles = m; }); tableStyleDialog(); };
    q(c, '#tmOk').onclick = () => {
      read(); const { name: _n, ...patch } = f; if (patch.dir !== 'up') delete patch.dir; if (patch.marginV === patch.margin) delete patch.marginV;
      A.editDoc((d) => { const all = { ...(d.tableStyles || {}) }; const k = Object.keys(all).find((x) => x.toUpperCase() === name.toUpperCase()) || name; all[k] = { ...(all[k] || {}), ...patch }; d.tableStyles = all; });
      tableStyleDialog();
    };
    show();
  }
  C['-TABLESTYLE'] = tsCmd0;
  C.TABLESTYLE = async (c) => { if (A.getVar('CMDDIA') === 0 || c.preset) return tsCmd0(c); tableStyleDialog(); };
  hooks.tableStyleDialog = tableStyleDialog; hooks.modifyTableStyle = modifyTableStyle;
  hooks.saveTableStyle = (name, patch, from) => A.editDoc((d) => { const all = { ...(d.tableStyles || {}) }; const k = Object.keys(all).find((x) => x.toUpperCase() === name.toUpperCase()) || name; const { name: _n, ...base } = TB.tableStyleOf(d, from || name); all[k] = { ...base, ...(all[k] || {}), ...patch }; d.tableStyles = all; });

  // ---------------------------------------------------------------- Insert Table dialog (TABLE)
  const tbCmd0 = C.TABLE || CMDS.TABLE;
  const tbForm = { style: '', how: 'point', cols: 5, colW: 63.5, rows: 1, lines: 1, first: 'title', second: 'header', other: 'data' };
  /** Row height for n lines of data text in a style (text height × 1.5 per line, plus the top and bottom margins). */
  const rowHeightOf = (sty, n) => Math.round((Math.max(1, n) * sty.textH * 1.5 + 2 * (sty.marginV ?? sty.margin)) * 1e4) / 1e4;
  hooks.rowHeightOf = rowHeightOf; hooks.tbForm = tbForm;
  function insertTableDialog() {
    const f = tbForm, d = doc(); f.style = TB.tableStyleOf(d, f.style || d.ctablestyle).name;
    const kinds = (v) => [['title', 'Title'], ['header', 'Header'], ['data', 'Data']].map(([k, t]) => opt(k, t, v)).join('');
    const c = wire(A.openDialog(`${head('Insert Table')}
      <div class="r21cols" style="grid-template-columns:1fr 1fr">
        <div>${fs('Table style', `<select id="itSt" style="width:100%">${tsNames().map((n) => opt(n, n, f.style)).join('')}</select>`)}
          ${fs('Insert options', `<label class="chk"><input type="radio" name="itSrc" checked> Start from empty table</label>`)}
          <canvas id="itPrev" width="230" height="140" class="r21prev"></canvas></div>
        <div>${fs('Insertion behavior', `<label class="chk"><input type="radio" name="itHow" value="point"${f.how === 'point' ? ' checked' : ''}> Specify insertion point</label><label class="chk"><input type="radio" name="itHow" value="window"${f.how === 'window' ? ' checked' : ''}> Specify window</label>`)}
          ${fs('Column &amp; row settings', `<label>Columns: <input id="itC" value="${f.cols}" style="width:70px"></label><label>Column width: <input id="itCW" value="${num(f.colW)}" style="width:70px"></label>
            <label>Data rows: <input id="itR" value="${f.rows}" style="width:70px"></label><label>Row height: <span><input id="itRH" value="${f.lines}" style="width:50px"> Line(s)</span></label>`)}
          ${fs('Set cell styles', `<label>First row cell style: <select id="it1">${kinds(f.first)}</select></label><label>Second row cell style: <select id="it2">${kinds(f.second)}</select></label><label>All other row cell styles: <select id="it3">${kinds(f.other)}</select></label>`)}</div>
      </div>
      <div class="row"><span class="spacer"></span><button class="btn primary" id="itOk">OK</button><button class="btn" data-x>Cancel</button></div>`));
    const syncHow = () => { const w = (c.querySelector('input[name=itHow]:checked') || {}).value === 'window'; q(c, '#itR').disabled = w; q(c, '#itCW').disabled = w; };
    c.querySelectorAll('input[name=itHow]').forEach((x) => (x.onchange = syncHow)); syncHow();
    const itPrev = () => tablePreview(q(c, '#itPrev'), TB.tableStyleOf(doc(), q(c, '#itSt').value)); q(c, '#itSt').onchange = itPrev; itPrev();
    q(c, '#itOk').onclick = () => {
      const iv = (id, lo, hi, d0) => { const v = parseInt(q(c, id).value, 10); return v >= lo && v <= hi ? v : d0; };
      Object.assign(f, { style: q(c, '#itSt').value, how: (c.querySelector('input[name=itHow]:checked') || {}).value || 'point', cols: iv('#itC', 1, 200, f.cols), rows: iv('#itR', 1, 1000, f.rows), lines: iv('#itRH', 1, 100, f.lines), first: q(c, '#it1').value, second: q(c, '#it2').value, other: q(c, '#it3').value });
      const cw = parseFloat(q(c, '#itCW').value); if (cw > 0) f.colW = cw;
      A.closeDialog();
      A.startRun('TABLE', (cc) => placeTable(cc, { ...f }));
    };
    return c;
  }
  async function placeTable(cc, f) {
    const sty = TB.tableStyleOf(doc(), f.style), rowH = rowHeightOf(sty, f.lines);
    const title = f.first === 'title', header = f.first === 'header' || (title && f.second === 'header');
    const style = f.style.toUpperCase() === TB.STD.toUpperCase() ? undefined : f.style;
    let at, cols = f.cols, colW = f.colW, rows = f.rows;
    if (f.how === 'window') {
      const p1 = await cc.point('Specify first corner:'); if (!Array.isArray(p1)) return;
      const p2 = await cc.point('Specify second corner:', { base: p1, rect: true }); if (!Array.isArray(p2)) return;
      const W = Math.abs(p2[0] - p1[0]), Hh = Math.abs(p2[1] - p1[1]);
      colW = W / cols > 0 ? W / cols : colW; rows = Math.max(1, Math.floor(Hh / rowH) - (title ? 1 : 0) - (header ? 1 : 0));
      at = [Math.min(p1[0], p2[0]), Math.max(p1[1], p2[1])];
    } else {
      const mk = (p) => [{ ...TB.makeTable({ x: p[0], y: p[1], rows, cols, rowH, colW, title, header, style }), id: 'tbprev' }];
      const p = await cc.point('Specify insertion point:', { rubber: false, preview: mk }); if (!Array.isArray(p)) return;
      at = p;
    }
    const t = cc.add(TB.makeTable({ x: at[0], y: at[1], rows, cols, rowH, colW, title, header, style }));
    for (let r = 0; r < t.rows.length; r++) {
      for (let col = 0; col < t.cols.length; col++) {
        const cur = cc.get(t.id); if (!cur) return;
        const m = TB.spanOf(cur, r, col); if (m[0] !== r || m[1] !== col) continue;
        const v = await cc.string(`Enter text for cell ${r + 1},${col + 1} (${TB.rowKind(cur, r)}), or Enter to finish:`, { spaces: true });
        if (v === null || v === undefined || v === '') return;
        cc.update(TB.fitRows(TB.setCell(cur, r, col, { text: v }), doc()));
      }
    }
  }
  C['-TABLE'] = tbCmd0;
  C.TABLE = async (c) => { if (A.getVar('CMDDIA') === 0 || c.preset) return tbCmd0(c); insertTableDialog(); };
  hooks.insertTableDialog = insertTableDialog; hooks.insertTable = (o) => { A.closeDialog(); A.startRun('TABLE', (cc) => placeTable(cc, { ...tbForm, style: TB.tableStyleOf(doc(), doc().ctablestyle).name, ...o })); };

  // ---------------------------------------------------------------- Multileader Style Manager (MLEADERSTYLE) with the tabbed Modify dialog
  const ML_DEF = { h: 2.5, arrowType: 'closed', arrow: 2.5, landing: 5, gap: 1.25, ltyp: 'straight', autoLanding: true, txsty: '', maxPts: 2, anno: false, scale: 1 };
  const mlStyles = () => ({ Standard: {}, ...(doc().mleaderStyles || {}) });
  const mlOf = (n) => ({ ...ML_DEF, ...(mlStyles()[n] || {}) });
  const mlUsed = () => { const u = new Set([doc().cmleaderstyle || 'Standard']); for (const e of doc().ents) if (e.type === 'mleader') u.add(e.mlstyle || 'Standard'); return u; };
  function saveMl(name, patch) { A.editDoc((d) => { const all = { ...(d.mleaderStyles || {}) }; all[name] = { ...(all[name] || {}), ...patch }; d.mleaderStyles = all; }); }
  function mlManager() {
    const st = { sel: doc().cmleaderstyle || 'Standard', filter: 'all' };
    const c = wire(A.openDialog(`${head('Multileader Style Manager')}
      <div class="opt-note">Current multileader style: <b id="mmCur"></b></div>
      <div class="r21cols" style="grid-template-columns:170px 1fr 120px">
        <div><div class="r21lab">Styles:</div><select id="mmList" size="8" style="width:100%"></select>
          <div class="r21lab" style="margin-top:4px">List:</div><select id="mmFilt" style="width:100%">${opt('all', 'All styles', 'all')}${opt('used', 'Styles in use', '')}</select></div>
        <div><div class="r21lab">Preview of: <span id="mmName"></span></div><canvas id="mmPrev" width="230" height="120" class="r21prev"></canvas></div>
        <div class="r21btns"><button class="btn" id="mmSet">Set Current</button><button class="btn" id="mmNew">New…</button><button class="btn" id="mmMod">Modify…</button><button class="btn" id="mmDel">Delete</button></div>
      </div>
      <div class="row"><span class="spacer"></span><button class="btn" data-x>Close</button></div>`));
    const render = () => {
      const used = mlUsed();
      q(c, '#mmList').innerHTML = Object.keys(mlStyles()).filter((n) => st.filter === 'all' || used.has(n)).map((n) => opt(n, n, st.sel)).join('');
      q(c, '#mmCur').textContent = doc().cmleaderstyle || 'Standard'; q(c, '#mmName').textContent = st.sel;
      q(c, '#mmDel').disabled = st.sel === 'Standard' || used.has(st.sel);
      mlPreview(q(c, '#mmPrev'), mlOf(st.sel));
    };
    q(c, '#mmList').onchange = () => { st.sel = q(c, '#mmList').value; render(); };
    q(c, '#mmFilt').onchange = () => { st.filter = q(c, '#mmFilt').value; render(); };
    q(c, '#mmSet').onclick = () => { A.editDoc((d) => { if (st.sel === 'Standard') delete d.cmleaderstyle; else d.cmleaderstyle = st.sel; }); render(); };
    q(c, '#mmDel').onclick = () => { if (q(c, '#mmDel').disabled) return; const n = st.sel; A.editDoc((d) => { const m = { ...(d.mleaderStyles || {}) }; delete m[n]; d.mleaderStyles = m; }); st.sel = 'Standard'; render(); };
    q(c, '#mmNew').onclick = () => { let n = `Copy of ${st.sel}`, i = 2; while (mlStyles()[n]) n = `Copy of ${st.sel} (${i++})`; saveMl(n, { ...mlOf(st.sel) }); mlModify(n, true); };
    q(c, '#mmMod').onclick = () => mlModify(st.sel);
    render(); return c;
  }
  function mlPreview(cv, s) {
    try {
      const g = cv && cv.getContext && cv.getContext('2d'); if (!g) return;
      g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#f2f4f6'; g.fillRect(0, 0, cv.width, cv.height); g.strokeStyle = '#1b2028'; g.fillStyle = '#1b2028';
      const a = [30, 95], b = [100, 45], l = s.autoLanding ? Math.min(60, s.landing * 6) : 0;
      g.beginPath(); if (s.ltyp === 'spline') { g.moveTo(a[0], a[1]); g.quadraticCurveTo(a[0] + 10, b[1] + 5, b[0], b[1]); } else if (s.ltyp !== 'none') { g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); }
      if (l) { g.moveTo(b[0], b[1]); g.lineTo(b[0] + l, b[1]); } g.stroke();
      if (s.ltyp !== 'none' && s.arrowType !== 'none') { const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), z = Math.max(4, s.arrow * 3); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(a[0] + z * Math.cos(ang - 0.3), a[1] + z * Math.sin(ang - 0.3)); g.lineTo(a[0] + z * Math.cos(ang + 0.3), a[1] + z * Math.sin(ang + 0.3)); g.closePath(); if (s.arrowType === 'closed' || s.arrowType === 'dot') g.fill(); else g.stroke(); }
      g.font = `${Math.max(8, Math.min(16, s.h * 4))}px Arial, sans-serif`; g.textBaseline = 'middle'; g.fillText('Default Text', b[0] + l + s.gap * 3, b[1]);
    } catch { /* no canvas drawing here */ }
  }
  function mlModify(name, isNew) {
    const f = mlOf(name);
    const tabs = [['fmt', 'Leader Format'], ['str', 'Leader Structure'], ['con', 'Content']];
    const arrows = [['closed', 'Closed filled'], ['open', 'Open'], ['dot', 'Dot'], ['tick', 'Architectural tick'], ['none', 'None']];
    const c = wire(A.openDialog(`${head(`Modify Multileader Style: ${name}`)}
      <div class="opt-tabs">${tabs.map(([k, t], i) => `<button class="opt-tab${i ? '' : ' on'}" data-tab="${k}">${esc(t)}</button>`).join('')}</div>
      <div class="r21cols" style="grid-template-columns:1fr 240px">
        <div>
          <div data-pane="fmt">${fs('General', `<label>Type: <select id="mfT">${[['straight', 'Straight'], ['spline', 'Spline'], ['none', 'None']].map(([v, t]) => opt(v, t, f.ltyp)).join('')}</select></label>`)}
            ${fs('Arrowhead', `<label>Symbol: <select id="mfA">${arrows.map(([v, t]) => opt(v, t, f.arrowType)).join('')}</select></label><label>Size: <input id="mfAs" value="${num(f.arrow)}" style="width:80px"></label>`)}</div>
          <div data-pane="str" hidden>${fs('Constraints', `<label>Maximum leader points: <input id="mfMax" value="${f.maxPts}" style="width:60px"></label>`)}
            ${fs('Landing settings', `${chk('mfAuto', 'Automatically include landing', f.autoLanding)}<label>Set landing distance: <input id="mfLd" value="${num(f.landing)}" style="width:80px"></label>`)}
            ${fs('Scale', `${chk('mfAnno', 'Annotative', f.anno)}<label>Specify scale: <input id="mfSc" value="${num(f.scale)}" style="width:80px"></label>`)}</div>
          <div data-pane="con" hidden>${fs('Multileader type', `<select disabled><option>Mtext</option></select>`)}
            ${fs('Text options', `<label>Text style: <select id="mfTs">${AN.textStyleNames(doc()).map((n) => opt(n, n, f.txsty || AN.STD)).join('')}</select></label><label>Text height: <input id="mfH" value="${num(f.h)}" style="width:80px"></label>`)}
            ${fs('Leader connection', `<label>Landing gap: <input id="mfG" value="${num(f.gap)}" style="width:80px"></label>`)}</div>
        </div>
        <canvas id="mfPrev" width="240" height="140" class="r21prev"></canvas>
      </div>
      <div class="row"><span class="spacer"></span><button class="btn primary" id="mfOk">OK</button><button class="btn" id="mfNo">Cancel</button></div>`));
    c.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { c.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('on', x === b)); c.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.getAttribute('data-pane') !== b.getAttribute('data-tab'); }); }));
    const read = () => {
      const n = (id, d) => { const v = parseFloat(q(c, id).value); return v >= 0 ? v : d; };
      Object.assign(f, { ltyp: q(c, '#mfT').value, arrowType: q(c, '#mfA').value, arrow: n('#mfAs', f.arrow), maxPts: Math.max(2, Math.round(n('#mfMax', f.maxPts))), autoLanding: q(c, '#mfAuto').checked, landing: n('#mfLd', f.landing), anno: q(c, '#mfAnno').checked, scale: n('#mfSc', f.scale) || 1, txsty: q(c, '#mfTs').value, h: n('#mfH', f.h) || f.h, gap: n('#mfG', f.gap) });
      mlPreview(q(c, '#mfPrev'), f);
    };
    c.querySelectorAll('input,select').forEach((x) => { x.onchange = read; });
    mlPreview(q(c, '#mfPrev'), f);
    q(c, '#mfNo').onclick = () => { if (isNew) A.editDoc((d) => { const m = { ...(d.mleaderStyles || {}) }; delete m[name]; d.mleaderStyles = m; }); mlManager(); };
    q(c, '#mfOk').onclick = () => { read(); saveMl(name, mlPatch(f)); mlManager(); };
  }
  const mlPatch = (f) => { const p = { ...f }; if (!p.txsty || p.txsty === AN.STD) delete p.txsty; return p; };
  C.MLEADERSTYLE = () => mlManager();
  hooks.mlManager = mlManager; hooks.mlModify = mlModify; hooks.saveMl = (n, p) => saveMl(n, mlPatch({ ...mlOf(n), ...p })); hooks.mlOf = mlOf;
  { // new multileaders take the current style's leader type, landing and text style as well
    const ml0 = C.MLEADER || CMDS.MLEADER;
    if (ml0) C.MLEADER = (c) => { const sty = doc().cmleaderstyle || (doc().mleaderStyles ? 'Standard' : null); if (!sty) return ml0(c); const s = mlOf(sty); const c2 = Object.create(c); c2.add = (e) => c.add(e && e.type === 'mleader' ? { ...e, h: s.h, arrowType: s.arrowType, arrow: s.arrow, landing: s.autoLanding ? s.landing : 0, gap: s.gap, ...(s.ltyp !== 'straight' ? { ltyp: s.ltyp } : {}), ...(s.txsty ? { style: s.txsty } : {}), ...(doc().cmleaderstyle ? { mlstyle: doc().cmleaderstyle } : {}) } : e); return ml0(c2); };
  }

  // ---------------------------------------------------------------- Options: the settings AutoCAD users look for on each tab (each drives its system variable)
  const UNITS_LIST = [[0, 'Unspecified - Unitless'], [1, 'Inches'], [2, 'Feet'], [3, 'Miles'], [4, 'Millimeters'], [5, 'Centimeters'], [6, 'Meters'], [7, 'Kilometers'], [14, 'Decimeters']];
  function extendOptions() { try { extendOptions0(); } catch (e) { console.warn(e); } }
  function extendOptions0() {
    const c = document.querySelector('#dialogCard'); if (!c || !c.querySelector('.opt-tabs')) return;
    const v = (n) => { try { return A.getVar(n); } catch { return 0; } };
    const vIn = (n, label, w = 70) => `<label>${esc(label)} <input data-var="${n}" type="number" value="${esc(String(v(n) ?? ''))}" style="width:${w}px"></label>`;
    const vChk = (n, label) => `<label class="chk"><input type="checkbox" data-var="${n}" data-bool="1"${v(n) ? ' checked' : ''}> ${esc(label)}</label>`;
    const bit = (n, b, label, inv) => `<label class="chk"><input type="checkbox" data-bitvar="${n}" data-bit="${b}"${inv ? ' data-inv="1"' : ''}${(!!((v(n) | 0) & b)) !== !!inv ? ' checked' : ''}> ${esc(label)}</label>`;
    const sel = (n, label, opts) => `<label>${esc(label)} <select data-var="${n}">${opts.map(([val, t]) => opt(val, t, v(n))).join('')}</select></label>`;
    const add = (pane, html) => { const p = c.querySelector(`[data-pane="${pane}"]`); if (!p) return; const d = document.createElement('div'); d.className = 'r21opt'; d.innerHTML = html; p.appendChild(d); };
    add('disp', `<div class="r21cols" style="grid-template-columns:1fr 1fr">
      ${fs('Window Elements', `${vChk('TOOLTIPS', 'Show ToolTips')}<br>${vChk('ROLLOVERTIPS', 'Show rollover ToolTips')}<br>${vChk('FILETABPREVIEW', 'Show pictures when hovering file tabs')}`)}
      ${fs('Display resolution', `${vIn('VIEWRES', 'Arc and circle smoothness')}${vIn('SPLINESEGS', 'Segments in a polyline curve')}`)}
      ${fs('Layout elements', `${vChk('LAYOUTTAB', 'Display Layout and Model tabs')}<br>${vChk('LAYOUTCREATEVIEWPORT', 'Create viewport in new layouts')}`)}
      ${fs('Display performance', `${vChk('FILLMODE', 'Apply solid fill')}<br>${vChk('QTEXTMODE', 'Show text boundary frame only')}`)}
      ${fs('Fade control', `${vIn('XDWGFADECTL', 'Xref display')}${vIn('XFADECTL', 'In-place edit and annotative representations')}`)}</div>`);
    add('save', `${fs('File Save', `${vIn('ISAVEPERCENT', 'Incremental save percentage')}${vChk('RASTERPREVIEW', 'Save a thumbnail preview image')}`)}
      ${fs('Application Menu', vIn('NFILELIST', 'Number of recently-used files'))}`);
    add('draft', `<div class="r21cols" style="grid-template-columns:1fr 1fr">
      ${fs('AutoSnap Settings', `${bit('AUTOSNAP', 1, 'Marker')}<br>${bit('AUTOSNAP', 4, 'Magnet')}<br>${bit('AUTOSNAP', 2, 'Display AutoSnap tooltip')}<br>${vChk('APBOX', 'Display AutoSnap aperture box')}`)}
      ${fs('AutoTrack Settings', `${bit('TRACKPATH', 2, 'Display polar tracking vector', true)}<br>${bit('TRACKPATH', 1, 'Display full-screen tracking vector', true)}<br>${bit('AUTOSNAP', 32, 'Display AutoTrack tooltip')}`)}
      ${fs('Alignment Point Acquisition', `<label class="chk"><input type="radio" name="r21acq" data-bitvar="POLARMODE" data-bit="8" data-inv="1"${(v('POLARMODE') & 8) ? '' : ' checked'}> Automatic</label><br><label class="chk"><input type="radio" name="r21acq" data-bitvar="POLARMODE" data-bit="8"${(v('POLARMODE') & 8) ? ' checked' : ''}> Shift to acquire</label>`)}
      ${fs('Object Snap Options', `${bit('OSOPTIONS', 1, 'Ignore hatch objects')}<br>${bit('OSOPTIONS', 2, 'Ignore dimension extension lines')}`)}</div>`);
    add('user', `<div class="r21cols" style="grid-template-columns:1fr 1fr">
      ${fs('Insertion scale', `${sel('INSUNITSDEFSOURCE', 'Source content units', UNITS_LIST)}${sel('INSUNITSDEFTARGET', 'Target drawing units', UNITS_LIST)}`)}
      ${fs('Priority for Coordinate Data Entry', [[0, 'Running object snap'], [1, 'Keyboard entry'], [2, 'Keyboard entry except scripts']].map(([k, t]) => `<label class="chk"><input type="radio" name="r21oc" data-radiovar="OSNAPCOORD" value="${k}"${v('OSNAPCOORD') === k ? ' checked' : ''}> ${t}</label>`).join('<br>'))}
      ${fs('Associative Dimensioning', `<label class="chk"><input type="checkbox" id="r21assoc"${v('DIMASSOC') === 2 ? ' checked' : ''}> Make new dimensions associative</label>`)}
      ${fs('Fields', vChk('FIELDDISPLAY', 'Display background of fields'))}</div>`);
    add('sel', `${fs('Selection and grips', `${vIn('PROPOBJLIMIT', 'Object limit for Properties palette', 80)}${vChk('GRIPBLOCK', 'Show grips within blocks')}<br>${bit('GRIPMULTIFUNCTIONAL', 2, 'Show dynamic grip menu')}<br>${bit('GRIPMULTIFUNCTIONAL', 1, 'Allow Ctrl+cycling behavior')}<br>${vIn('SELECTIONEFFECTCOLOR', 'Selection effect color (0 = default)')}`)}`);
    { // tab order as in AutoCAD: Files, Display, Open and Save, Plot and Publish, System, User Preferences, Drafting, Selection, Profiles
      const tabs = c.querySelector('.opt-tabs'), want = ['files', 'disp', 'save', 'plot', 'sys', 'user', 'draft', 'sel', 'prof'];
      const btns = [...(tabs.querySelectorAll ? tabs.querySelectorAll('[data-tab]') : [])];
      if (btns.length) for (const k of [...want, ...btns.map((b) => b.getAttribute('data-tab')).filter((k) => !want.includes(k))]) { const b = btns.find((x) => x.getAttribute('data-tab') === k); if (b) tabs.appendChild(b); }
    }
    const save = () => {
      const bits = {};
      for (const i of c.querySelectorAll('[data-bitvar]')) { const n = i.getAttribute('data-bitvar'), b = +i.getAttribute('data-bit'), inv = !!i.getAttribute('data-inv'); if (i.type === 'radio' && !i.checked) continue; const on = i.type === 'radio' ? !inv : !!i.checked !== inv; if (!(n in bits)) bits[n] = v(n) | 0; bits[n] = on ? bits[n] | b : bits[n] & ~b; }
      for (const [n, val] of Object.entries(bits)) { try { if (val !== (v(n) | 0)) A.setVar(n, val); } catch (e) { A.echo(`${n}: ${e.message}`, 'err'); } }
      for (const i of c.querySelectorAll('[data-radiovar]')) if (i.checked) { const n = i.getAttribute('data-radiovar'); try { if (+i.value !== v(n)) A.setVar(n, +i.value); } catch { /* */ } }
      const as = c.querySelector('#r21assoc'); if (as) { const want = as.checked ? 2 : (v('DIMASSOC') === 2 ? 1 : v('DIMASSOC')); try { if (want !== v('DIMASSOC')) A.setVar('DIMASSOC', want); } catch { /* */ } }
    };
    for (const id of ['#oOk', '#oApply']) { const b = c.querySelector(id); if (b) { const f = b.onclick; b.onclick = (ev) => { save(); if (f) f(ev); }; } }
    for (const i of c.querySelectorAll('.r21opt input, .r21opt select')) i.addEventListener && i.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });
  }
  hooks.extendOptions = extendOptions;

  // ---------------------------------------------------------------- ribbon helpers: Remove Leader, Navigation Bar, File / Layout tabs, Switch Windows
  C.MLEADERREMOVE = async (c) => { const me = C.MLEADEREDIT || CMDS.MLEADEREDIT; if (!me) return; const c2 = Object.create(c); c2.keyword = (p, k, d) => (/Remove leaders/.test(p) ? Promise.resolve('Remove leaders') : c.keyword(p, k, d)); return me(c2); };
  C.NAVBAR = async (c) => { const cur = (A.getVar('NAVBARDISPLAY') ?? 1) !== 0; const k = await c.keyword(`Enter an option [ON/OFF] <${cur ? 'ON' : 'OFF'}>:`, ['ON', 'OFF'], cur ? 'OFF' : 'ON'); if (!k) return; A.setVar('NAVBARDISPLAY', k === 'ON' ? 1 : 0); };
  const setFileTabs = (on) => { const el = document.querySelector('#fileTabs'); if (el) el.style.display = on ? '' : 'none'; try { window.localStorage.setItem('2dcad.fileTabs', on ? '1' : '0'); } catch { /* */ } };
  C.FILETAB = async () => setFileTabs(true); C.FILETABCLOSE = async () => setFileTabs(false);
  C.FILETABTOGGLE = async () => { const el = document.querySelector('#fileTabs'); setFileTabs(!!(el && el.style.display === 'none')); };
  const applyLayoutTab = () => { const el = document.querySelector('#layoutTabs'); if (el) el.style.display = (A.getVar('LAYOUTTAB') ?? 1) ? '' : 'none'; };
  C.LAYOUTTABTOGGLE = async () => { A.setVar('LAYOUTTAB', (A.getVar('LAYOUTTAB') ?? 1) ? 0 : 1); applyLayoutTab(); };
  C.SWITCHWINDOWS = async () => {
    const tabs = (A.tabsList ? A.tabsList() : []).filter((t) => !t.phantom), cur = A.curTabIndex ? A.curTabIndex() : -1, all = A.tabsList ? A.tabsList() : [];
    const r = document.querySelector('#ribbon') && document.querySelector('#ribbon').getBoundingClientRect ? document.querySelector('#ribbon').getBoundingClientRect() : { left: 200, bottom: 150 };
    if (A.popupMenu) A.popupMenu(r.right ? r.right - 260 : 200, r.bottom || 150, tabs.map((t) => ({ label: String(t.name || '').replace(/\.(dwg|dxf|2dcad)$/i, ''), on: all.indexOf(t) === cur, run: () => A.activateTab(all.indexOf(t)) })), 'Switch Windows');
  };
  try { if (window.localStorage.getItem('2dcad.fileTabs') === '0') setFileTabs(false); } catch { /* */ }
  applyLayoutTab();
  hooks.applyLayoutTab = applyLayoutTab;

  // ---------------------------------------------------------------- quick access toolbar: the customize drop-down (show or hide its commands)
  const QAT_EXTRA = [['PUBLISH', 'Batch Plot', 'PUBLISH'], ['PREVIEW', 'Plot Preview', 'PREVIEW'], ['PROPERTIES', 'Properties', 'PROPS'], ['SHEETSET', 'Sheet Set Manager', 'SHEETSET'], ['MATCHPROP', 'Match Properties', 'MATCHPROP']];
  const QAT_BASE = [['NEW', 'New'], ['OPEN', 'Open'], ['SAVE', 'Save'], ['SAVEAS', 'Save As'], ['PRINT', 'Plot'], ['UNDO', 'Undo'], ['REDO', 'Redo']];
  const qatStore = (v) => { try { if (v === undefined) return JSON.parse(window.localStorage.getItem('2dcad.qat') || 'null') || { hide: [], show: [] }; window.localStorage.setItem('2dcad.qat', JSON.stringify(v)); } catch { /* */ } return { hide: [], show: [] }; };
  function setupQat() {
    const qat = document.querySelector('#qat'); if (!qat || !qat.appendChild) return;
    const btnOf = (cmd) => [...(qat.querySelectorAll ? qat.querySelectorAll('button') : [])].find((b) => (b.title || '').endsWith(`— ${cmd}`) || b.getAttribute && b.getAttribute('data-qcmd') === cmd);
    const extras = {};
    for (const [cmd, label, icon] of QAT_EXTRA) {
      const b = document.createElement('button'); b.className = 'qb'; b.title = `${label} — ${cmd}`; b.innerHTML = ICONS[icon] || ''; b.setAttribute('data-qcmd', cmd); b.style.display = 'none';
      b.addEventListener('click', () => A.runCommand(cmd)); extras[cmd] = b;
    }
    const dd = document.createElement('button'); dd.className = 'qb qdd'; dd.title = 'Customize Quick Access Toolbar'; dd.innerHTML = ICONS.chevDown || '▾';
    for (const b of Object.values(extras)) qat.appendChild(b);
    qat.appendChild(dd);
    const apply = () => { const st = qatStore(); for (const [cmd] of QAT_BASE) { const b = btnOf(cmd); if (b) { b.style.display = st.hide.includes(cmd) ? 'none' : ''; const n = b.nextSibling; if (n && n.classList && n.classList.contains('qdd') && n !== dd) n.style.display = b.style.display; } } for (const [cmd] of QAT_EXTRA) extras[cmd].style.display = st.show.includes(cmd) ? '' : 'none'; };
    const flip = (cmd, base) => { const st = qatStore(); const key = base ? 'hide' : 'show'; st[key] = st[key].includes(cmd) ? st[key].filter((x) => x !== cmd) : [...st[key], cmd]; qatStore(st); apply(); };
    dd.addEventListener('click', () => {
      const st = qatStore(), r = dd.getBoundingClientRect ? dd.getBoundingClientRect() : { left: 200, bottom: 30 };
      A.popupMenu(r.left, r.bottom + 2, [...QAT_BASE.map(([cmd, t]) => ({ label: t, on: !st.hide.includes(cmd), run: () => flip(cmd, true) })), '-', ...QAT_EXTRA.map(([cmd, t]) => ({ label: t, on: st.show.includes(cmd), run: () => flip(cmd, false) }))], 'Customize Quick Access Toolbar');
    });
    apply();
    hooks.qatApply = apply;
  }
  setTimeout(() => { try { setupQat(); } catch (e) { console.warn(e); } }, 0); // after the chrome has built the bar's own buttons

  // ---------------------------------------------------------------- UCS dialog: the Settings tab (UCS icon and UCS settings)
  { const ucs0 = C.UCSMAN; if (ucs0) C.UCSMAN = (...a) => { const r = ucs0(...a); try { ucsSettingsTab(); } catch (e) { console.warn(e); } return r; }; }
  function ucsSettingsTab() {
    const c = document.querySelector('#dialogCard'); if (!c || !c.children) return;
    const ui = doc().ucsicon || {}, kids = [...c.children].filter((k) => !(k.classList && k.classList.contains('card-head')));
    const bar = document.createElement('div'); bar.className = 'opt-tabs'; bar.innerHTML = '<button class="opt-tab on" data-ut="named">Named UCSs</button><button class="opt-tab" data-ut="set">Settings</button>';
    const pane = document.createElement('div'); pane.style.display = 'none'; pane.setAttribute('data-utpane', 'set');
    pane.innerHTML = `${fs('UCS Icon settings', `${chk('usOn', 'On', !ui.off)}<br>${chk('usOrg', 'Display at UCS origin point', !!ui.origin)}<br>${chk('usAll', 'Apply to all active viewports', true)}<br>${chk('usSel', 'Allow selecting UCS icon', ui.selectable !== false)}`)}
      ${fs('UCS settings', `${chk('usVp', 'Save UCS with viewport', true)}<br>${chk('usPlan', 'Update view to Plan when UCS is changed', !!A.getVar('UCSFOLLOW'))}`)}`;
    const head0 = c.querySelector('.card-head'); if (head0 && head0.after) head0.after(bar); else c.insertBefore ? c.insertBefore(bar, kids[0] || null) : c.appendChild(bar);
    const foot = kids[kids.length - 1]; if (foot && foot.before) foot.before(pane); else c.appendChild(pane);
    const named = kids.slice(0, -1);
    bar.querySelectorAll('[data-ut]').forEach((b) => (b.onclick = () => { const set = b.getAttribute('data-ut') === 'set'; bar.querySelectorAll('[data-ut]').forEach((x) => x.classList.toggle('on', x === b)); pane.style.display = set ? '' : 'none'; for (const k of named) k.style.display = set ? 'none' : ''; }));
    const save = () => { A.editDoc((d) => { const u = { ...(d.ucsicon || {}) }; u.off = !q(pane, '#usOn').checked; u.origin = q(pane, '#usOrg').checked; if (q(pane, '#usSel').checked) delete u.selectable; else u.selectable = false; d.ucsicon = u; }); try { A.setVar('UCSFOLLOW', q(pane, '#usPlan').checked ? 1 : 0); } catch { /* */ } A.scheduleDraw && A.scheduleDraw(true); };
    pane.querySelectorAll('input').forEach((i) => (i.onchange = save));
  }

  // ---------------------------------------------------------------- Hatch and Gradient dialog (HATCH seTtings, the Options panel launcher)
  function hatchDialog(stt) {
    return new Promise((resolve) => {
      const names = HT.patternNames(doc()), f = { ...stt };
      const c = wire(A.openDialog(`${head('Hatch and Gradient')}
        <div class="r21cols" style="grid-template-columns:1fr 1fr">
          <div>${fs('Type and pattern', `<label>Type: <select disabled><option>Predefined</option></select></label><label>Pattern: <select id="hgP">${names.map((n) => opt(n, n, String(f.pattern).toUpperCase())).join('')}</select></label>`)}
            ${fs('Angle and scale', `<label>Angle: <input id="hgA" value="${num((f.angle || 0) / RAD)}" style="width:70px"></label><label>Scale: <input id="hgS" value="${num(f.scale || 1)}" style="width:70px"></label>`)}
            ${fs('Hatch origin', `<label class="chk"><input type="radio" name="hgO" id="hgOc"${f.origin ? '' : ' checked'}> Use current origin</label><br><label class="chk"><input type="radio" name="hgO" id="hgOs"${f.origin ? ' checked' : ''}> Specified origin</label><br><label class="chk" style="margin-left:18px"><input type="checkbox" id="hgOclick"> Click to set new origin</label>`)}</div>
          <div>${fs('Options', `<label class="chk"><input type="checkbox" id="hgAn"${f.anno ? ' checked' : ''}> Annotative</label><br><label class="chk"><input type="checkbox" id="hgAs"${f.assoc ? ' checked' : ''}> Associative</label>`)}
            ${fs('Islands', [['normal', 'Normal'], ['outer', 'Outer'], ['ignore', 'Ignore']].map(([v, t]) => `<label class="chk"><input type="radio" name="hgI" value="${v}"${f.style === v ? ' checked' : ''}> ${t}</label>`).join('<br>'))}
            ${fs('Gap tolerance', `<label>Tolerance: <input id="hgG" value="${num(A.getVar('HPGAPTOL') || 0)}" style="width:70px"> units</label>`)}</div>
        </div>
        <div class="row"><span class="spacer"></span><button class="btn primary" id="hgOk">OK</button><button class="btn" id="hgNo">Cancel</button></div>`));
      A.onDialogClose && A.onDialogClose(() => resolve(null));
      q(c, '#hgNo').onclick = () => { A.onDialogClose && A.onDialogClose(null); A.closeDialog(); resolve(null); };
      q(c, '#hgOk').onclick = () => {
        const a = parseFloat(q(c, '#hgA').value), sc = parseFloat(q(c, '#hgS').value), g = parseFloat(q(c, '#hgG').value);
        const r = { pattern: q(c, '#hgP').value, angle: isFinite(a) ? a * RAD : f.angle, scale: sc > 0 ? sc : f.scale, assoc: q(c, '#hgAs').checked, anno: q(c, '#hgAn').checked, style: (c.querySelector('input[name=hgI]:checked') || {}).value || f.style };
        if (q(c, '#hgOc').checked) r.origin = null; else if (q(c, '#hgOclick').checked) r.pickOrigin = true;
        if (g >= 0) { try { A.setVar('HPGAPTOL', g); } catch { /* */ } }
        A.onDialogClose && A.onDialogClose(null); A.closeDialog(); resolve(r);
      };
    });
  }
  HATCH_UI.dialog = hatchDialog;
  HATCH_UI.vpScale = () => { try { const vp = A.mspace && A.mspace() && A.activeVp ? A.activeVp() : null; return vp && vp.scale > 0 ? vp.scale : null; } catch { return null; } };
  hooks.hatchDialog = hatchDialog;

  return hooks;
}
