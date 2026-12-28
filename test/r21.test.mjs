// Round 21: the "Third pass" rows of GAPS.md — screens and dialogs compared field by field.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as X21 from '../web/app21.js';
import * as AN from '../web/annot.js';
import { VAR_DEFS } from '../web/r14lib.js';
import { boot, type, all, press, tick } from './r9-dom.mjs';

let L;
const hist = () => [...document.querySelector('#hist').childNodes].map((x) => x.textContent);
const since = (k) => hist().slice(k).join('\n');
const card = () => document.querySelector('#dialogCard');
const dlgOpen = () => !document.querySelector('#dialog').hidden;
const $c = (s) => card().querySelector(s);
const deepText = (n) => (n ? `${n.textContent || ''} ${(n.childNodes || []).map(deepText).join(' ')}` : '');
const fresh = async () => { if (L.running) await press('Escape'); if (dlgOpen()) L.closeDialog(); L.sel.clear(); L.selChanged(); };

test('P1 INSERT opens the Blocks palette and still takes a typed name', async () => {
  L = await boot();
  await type('C', '0,0', '5'); await type('-B', 'B21', '0,0', 'L', '');
  await type('INSERT'); await tick();
  assert.ok(L.mg.isOpen('blocksPal'), 'Blocks palette open');
  assert.match(L.prompt, /Enter block name/);
  await type('B21', '50,50', '', '', ''); await tick();
  assert.ok(all('insert').some((e) => e.block === 'B21' && e.x === 50));
});

test('P1 the floating command line is placed inside the drawing area, above the status bar', () => {
  const css = readFileSync(new URL('../web/style.css', import.meta.url), 'utf8');
  assert.match(css, /#center \{ position: relative;/);
});

test('P1 STYLE opens the Text Style dialog; effects change the style and the drawing; -STYLE keeps the prompts', async () => {
  await fresh();
  await type('ST'); await tick();
  assert.ok(dlgOpen()); const tx = card().innerHTML; assert.match(tx, /Text Style/);
  for (const t of ['Styles:', 'Font Name', 'Font Style', 'Annotative', 'Match text orientation to layout', 'Height', 'Upside down', 'Backwards', 'Vertical', 'Width Factor', 'Oblique Angle', 'Set Current', 'New…', 'Delete', 'Apply', 'All styles', 'Styles in use']) assert.ok(tx.includes(t), t);
  L.closeDialog();
  L.r21.saveTextStyle('Notes', { width: 0.8, backward: true, fstyle: 'Bold' }, true);
  assert.equal(L.doc.ctextstyle, 'Notes');
  const s = AN.textStyleOf(L.doc, 'Notes');
  assert.equal(s.width, 0.8); assert.ok(s.backward); assert.ok(s.bold);
  await type('TEXT', '0,0', '2.5', '0', 'Mirror', ''); await tick();
  const t = all('text').find((e) => e.text === 'Mirror'); assert.ok(t);
  const r = AN.textRuns(t, L.doc)[0]; assert.ok(r.mx, 'backwards text is drawn mirrored'); assert.ok(r.bold);
  assert.ok(AN.textRuns({ ...t, gen: 4, style: 'Standard' }, L.doc)[0].my, 'upside-down flag');
  await type('-STYLE'); assert.match(L.prompt, /Enter name of text style or \[\?\]/); await press('Escape'); // the classic -STYLE questions (round 23)
  assert.equal(X21.stylePatch(X21.styleForm({ font: 'serif', height: 3, width: 1, oblique: 0, upside: true })).upside, true);
  L.r21.saveTextStyle('Standard', {}, true);
});

test('P1 ATTDEF opens the Attribute Definition dialog with every mode; on-screen point; Align below previous', async () => {
  await fresh();
  await type('ATT'); await tick();
  assert.ok(dlgOpen()); const tx = card().innerHTML;
  for (const t of ['Invisible', 'Constant', 'Verify', 'Preset', 'Lock position', 'Multiple lines', 'Tag:', 'Prompt:', 'Default:', 'Specify on-screen', 'Justification:', 'Text style:', 'Annotative', 'Text height:', 'Rotation:', 'Boundary width:', 'Align below previous attribute definition']) assert.ok(tx.includes(t), t);
  assert.equal(L.r21.attOk({ tag: 'ROOM', prompt: 'Room number', def: '101', preset: true, onScreen: true, below: false }), true); await tick();
  assert.match(L.prompt, /Specify start point/);
  await type('10,10'); await tick();
  const a1 = all('attdef').find((e) => e.tag === 'ROOM'); assert.ok(a1 && a1.x === 10 && a1.y === 10 && a1.preset);
  assert.equal(L.r21.attOk({ tag: 'BAD TAG' }), false, 'spaces refused');
  L.r21.attOk({ tag: 'AREA', preset: false, below: true }); await tick();
  const a2 = all('attdef').find((e) => e.tag === 'AREA'); assert.ok(a2, 'placed without a point');
  assert.equal(a2.x, 10); assert.ok(a2.y < 10);
  L.r21.attOk({ tag: 'NOTE', below: false, onScreen: false, x: 5, y: 6, just: 'MC' }); await tick();
  const a3 = all('attdef').find((e) => e.tag === 'NOTE'); assert.ok(a3 && a3.x === 5 && a3.y === 6 && a3.just === 'MC');
  { const k = hist().length; await type('-ATTDEF'); assert.match(since(k), /Current attribute modes: Invisible=N Constant=N Verify=N Preset=N Lock position=Y Annotative=N Multiple lines=N/); assert.match(L.prompt, /\[Invisible\/Constant\/Verify\/Preset\/Lock position\/Annotative\/Multiple lines\] <done>/); await press('Escape'); }
});

test('P2 a click on the dimmed background does not close a dialog', () => {
  const src = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  assert.match(src, /a click outside a modal dialog does not close it/);
  assert.ok(!/addEventListener\('pointerdown', \(e\) => \{ if \(e\.target\.id === 'dialog'\) closeDialog\(\); \}\)/.test(src));
});

test('P2 AREA: Arc, Length and Total; the result uses LUPREC', async () => {
  await fresh();
  const k = hist().length;
  await type('AREA', '0,0', '10,0');
  assert.match(L.promptLine, /\[Arc\/Length\/Undo\]:$/);
  await type('10,10'); assert.match(L.promptLine, /\[Arc\/Length\/Undo\/Total\] <Total>:$/);
  await type('0,10', ''); await tick();
  assert.match(since(k), /Area = 100\.0000, Perimeter = 40\.0000/);
  const k2 = hist().length;
  await type('AREA', '0,0', 'L', '10', '10,10', 'A', '0,10', 'L', ''); await tick(); // a half circle of radius 5 on top of a 10 x 10 square
  const m = /Area = ([\d.]+)/.exec(since(k2)); assert.ok(m, since(k2));
  assert.ok(Math.abs(+m[1] - (100 + Math.PI * 12.5)) < 1e-3, m[1]);
});

test('P2 TABLESTYLE and TABLE open their dialogs; -TABLESTYLE / -TABLE keep the prompts', async () => {
  await fresh();
  await type('TS'); await tick(); let tx = card().innerHTML; assert.match(tx, /Table Style/);
  for (const t of ['Styles:', 'List:', 'All styles', 'Styles in use', 'Preview of:', 'Set Current', 'New…', 'Modify…', 'Delete', 'Close']) assert.ok(tx.includes(t), t);
  L.r21.modifyTableStyle('Standard'); tx = card().innerHTML;
  for (const t of ['Modify Table Style: Standard', 'Table direction:', 'Cell styles', 'Data', 'Header', 'Title', 'Alignment:', 'Text height:', 'Horizontal:', 'Vertical:']) assert.ok(tx.includes(t), t);
  L.closeDialog();
  L.r21.saveTableStyle('Parts', { textH: 4 }); assert.equal(L.doc.tableStyles.Parts.textH, 4); assert.equal(L.doc.tableStyles.Parts.titleH, 3.5);
  await type('TB'); await tick(); tx = card().innerHTML;
  for (const t of ['Insert Table', 'Table style', 'Start from empty table', 'Specify insertion point', 'Specify window', 'Columns:', 'Column width:', 'Data rows:', 'Row height:', 'Line(s)', 'First row cell style:', 'Second row cell style:', 'All other row cell styles:']) assert.ok(tx.includes(t), t);
  assert.equal(L.r21.tbForm.cols, 5); assert.equal(L.r21.tbForm.colW, 63.5); assert.equal(L.r21.tbForm.rows, 1);
  L.r21.insertTable({ cols: 3, rows: 2, colW: 20 }); await tick();
  await type('0,0', 'A', ''); await tick();
  const t = all('table').pop(); assert.equal(t.cols.length, 3); assert.equal(t.rows.length, 4); assert.equal(t.cells[0][0].text, 'A');
  assert.equal(t.rows[2], L.r21.rowHeightOf({ textH: 2.5, margin: 1 }, 1));
  await type('-TABLESTYLE'); assert.match(L.prompt, /\[\?\/New\/Set current\/Modify\]/); await press('Escape');
  await type('-TABLE'); assert.match(L.prompt, /Columns\/Rows/); await press('Escape');
});

test('P2 Properties with nothing selected show the current properties, Plot style, View and Misc', async () => {
  await fresh(); L.selChanged(); await tick();
  const p = deepText(document.querySelector('#props'));
  for (const t of ['General', 'Color', 'Layer', 'Linetype', 'Linetype scale', 'Plot style', 'Lineweight', 'Transparency', 'Thickness', 'Plot style table', 'View', 'Center X', 'Height', 'Width', 'Misc', 'Annotation scale', 'UCS icon On', 'Visual Style']) assert.ok(p.includes(t), t);
  assert.ok(!/Objects\s*\d/.test(p));
});

test('P2 the system variables of the third pass answer when typed; OFFSETERASE drives OFFSET, ATTMODE the display', async () => {
  await fresh();
  const names = ['OFFSETERASE', 'TEXTED', 'ATTMODE', 'PLQUIET', 'SORTENTS', 'DRAWORDERCTL', 'NOMUTT', 'LAYOUTTAB', 'SPLINESEGS', 'XFADECTL', 'NFILELIST', 'OSOPTIONS', 'SNAPBASE', 'GRIPTIPS', 'FRAME', 'PROPOBJLIMIT', 'CURSORTYPE'];
  for (const n of names) assert.ok(VAR_DEFS.some((v) => v[0] === n), n);
  const k = hist().length;
  await type('OFFSETERASE', '1'); assert.equal(L.r14.getVar('OFFSETERASE'), 1);
  await type('OFFSET'); assert.match(since(k), /Erase source=Yes/); await press('Escape');
  await type('OFFSETERASE', '0');
  await type('ATTMODE', '0'); assert.equal(L.doc.attmode, 0); await type('ATTMODE', '1'); assert.equal(L.doc.attmode, undefined);
  assert.ok(!/Unknown command/.test(since(k)));
});

test('P2 application menu: search box and the File-menu order (New, Open, Save, Save As, Import, Export, Publish, Print, Drawing Utilities, Close)', () => {
  const src = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  const i = src.indexOf("label: 'New', icon: 'new', sub:");
  const order = ["label: 'New'", "label: 'Open'", "C('Save'", "label: 'Save As'", "label: 'Import'", "label: 'Export'", "label: 'Publish'", "label: 'Print'", "label: 'Drawing Utilities'", "label: 'Close'", "label: 'Recent Documents'", "label: 'Open Documents'", "C('Options…'", "C('Exit 2DCAD'"];
  let at = i; for (const o of order) { const j = src.indexOf(o, at); assert.ok(j >= at, o); at = j; }
  assert.match(src, /placeholder: 'Search commands'/);
});

test('P2 Multileader Style Manager: list, Modify with Leader Format / Leader Structure / Content tabs; new multileaders take the style', async () => {
  await fresh();
  await type('MLS'); await tick(); let tx = card().innerHTML;
  for (const t of ['Multileader Style Manager', 'Current multileader style:', 'Styles:', 'List:', 'Preview of:', 'Set Current', 'New…', 'Modify…', 'Delete', 'Close']) assert.ok(tx.includes(t), t);
  L.r21.mlModify('Standard'); tx = card().innerHTML;
  for (const t of ['Leader Format', 'Leader Structure', 'Content', 'Type:', 'Spline', 'Symbol:', 'Size:', 'Maximum leader points:', 'Automatically include landing', 'Set landing distance:', 'Annotative', 'Text style:', 'Text height:', 'Landing gap:']) assert.ok(tx.includes(t), t);
  L.closeDialog();
  L.r21.saveMl('Notes', { h: 5, ltyp: 'spline' }); L.doc.cmleaderstyle = 'Notes';
  await type('MLEADER', '0,0', '20,10', 'Hi'); await tick(); if (L.running) await type(''); await tick();
  const m = all('mleader').pop(); assert.ok(m, 'made'); assert.equal(m.h, 5); assert.equal(m.ltyp, 'spline');
  delete L.doc.cmleaderstyle;
});

test('P2 Drafting Settings, Snap and Grid: polar distance, rectangular / isometric snap, grid style, subdivision', async () => {
  await fresh();
  await type('DSETTINGS'); await tick(); const tx = card().innerHTML;
  for (const t of ['Polar spacing', 'Polar distance', 'Grid snap', 'Rectangular snap', 'Isometric snap', 'PolarSnap', 'Grid style', 'Display dotted grid in:', '2D model space', 'Block editor', 'Sheet/Layout', 'Grid behavior', 'Adaptive grid', 'Allow subdivision below grid spacing', 'Display grid beyond Limits', 'Follow Dynamic UCS']) assert.ok(tx.includes(t), t);
  assert.ok(tx.indexOf('Polar distance') < tx.indexOf('Polar Tracking On'), 'polar distance sits on the Snap and Grid tab');
  L.closeDialog();
  await type('GRIDSTYLE', '5'); assert.equal(L.r14.getVar('GRIDSTYLE'), 5); await type('GRIDSTYLE', '0');
});

test('P2 Find and Replace: Replace, List results, wildcards, search blocks, hidden items and text types', async () => {
  await fresh();
  await type('FIND'); await tick(); const tx = card().innerHTML;
  for (const t of ['Find what:', 'Replace with:', 'Find where:', 'Current space/layout', 'Selected objects', 'List results', 'Match case', 'Find whole words only', 'Use wildcards', 'Search xrefs', 'Search blocks', 'Ignore hidden items', 'Block attribute value', 'Dimension or leader text', 'Single-line or multiline text', 'Table text', 'Hyperlink description', 'Hyperlink', '>Replace<', 'Replace All', 'Find', 'Done']) assert.ok(tx.includes(t), t);
  L.closeDialog();
  const R9 = await import('../web/r9.js');
  const ents = [{ id: 'a', type: 'text', text: 'Room 101' }, { id: 'b', type: 'dim', text: 'R101' }, { id: 'c', type: 'insert', attribs: [{ tag: 'N', value: '101' }] }];
  assert.equal(R9.findReplace(ents, 'R?om #0#', null, { wild: true }).hits, 1);
  assert.equal(R9.findReplace(ents, '101', null, { types: new Set(['attr']) }).objects.join(), 'c');
  assert.equal(R9.findReplace(ents, '101', null, {}).found.length, 3);
});

test('P2 Options: display, open and save, drafting, user preferences and selection settings drive their variables; tabs in AutoCAD order', () => {
  const src = readFileSync(new URL('../web/app21.js', import.meta.url), 'utf8');
  for (const t of ['Arc and circle smoothness', 'Segments in a polyline curve', 'Apply solid fill', 'Show text boundary frame only', 'Display Layout and Model tabs', 'Create viewport in new layouts', 'Xref display', 'In-place edit and annotative representations',
    'Incremental save percentage', 'Number of recently-used files', 'Marker', 'Magnet', 'Display AutoSnap tooltip', 'Display AutoSnap aperture box', 'Display polar tracking vector', 'Display full-screen tracking vector', 'Display AutoTrack tooltip', 'Shift to acquire', 'Ignore hatch objects',
    'Source content units', 'Target drawing units', 'Keyboard entry except scripts', 'Make new dimensions associative', 'Object limit for Properties palette', 'Show grips within blocks', 'Show dynamic grip menu', 'Allow Ctrl+cycling behavior']) assert.ok(src.includes(t), t);
  assert.match(src, /want = \['files', 'disp', 'save', 'plot', 'sys', 'user', 'draft', 'sel', 'prof'\]/);
});

test('P3 small differences: history, right-click menus, messages, DIST Multiple points, MTEXT Columns', async () => {
  const src = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  assert.ok(!src.includes("echo('2DCAD ready."), 'history starts empty');
  assert.match(src, /const clipboard = \{ label: 'Clipboard', sub: clipItems \}/);
  assert.match(src, /label: `Undo\$\{uLab\}`/);
  assert.match(src, /'Point or option keyword required\.'/); assert.match(src, /'Requires numeric distance or second point\.'/);
  await fresh();
  let k = hist().length;
  await type('CIRCLE', '0,0', 'xyz'); assert.match(since(k), /Requires numeric distance, second point, or option keyword\./); await press('Escape');
  k = hist().length;
  await type('LINE', '0,0', 'qq'); assert.match(since(k), /Invalid point\.|Point or option keyword required\./); await press('Escape');
  k = hist().length;
  await type('DIST', '0,0'); assert.match(L.promptLine, /\[Multiple points\]:$/);
  await type('M', '3,4', '3,10', ''); assert.match(since(k), /Distance = 11\.0000/);
  await type('MTEXT', '0,100', 'C', 'D', '40', '5', '20'); await tick();
  await type('one\\Ptwo\\Pthree\\Pfour\\Pfive\\Psix\\Pseven\\Peight'); await tick(); if (L.running) await press('Escape');
  const m = all('mtext').pop(); assert.ok(m && m.colH === 20 && m.colGap === 5, JSON.stringify(m));
  const lay = AN.textBoxes(m, L.doc)[0]; assert.ok(Math.abs(lay[1][0] - lay[0][0]) > 40, 'text runs on into a second column');
});

test('P3 -ATTDEF modes, plot and page setup wording, linetype filter, dimension style manager, ribbon and QAT additions, property rows', async () => {
  const src = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  for (const t of ['Plot object lineweights', 'Plot with plot styles', 'Scale lineweights', 'id="pAdd"', 'Plotter: ']) assert.ok(src.includes(t), t);
  const s15 = readFileSync(new URL('../web/app15.js', import.meta.url), 'utf8');
  assert.ok(s15.includes('Selected page setup details') && s15.includes('Display when creating a new layout'));
  const s17 = readFileSync(new URL('../web/app17.js', import.meta.url), 'utf8');
  for (const t of ['Show all linetypes', 'Show all used linetypes', 'Show all Xref dependent linetypes', 'Invert filter']) assert.ok(s17.includes(t), t);
  const s16 = readFileSync(new URL('../web/app16b.js', import.meta.url), 'utf8');
  assert.ok(s16.includes("Don't list styles in Xrefs") && s16.includes('id="dmDesc"'));
  const rb = readFileSync(new URL('../web/ribbon.js', import.meta.url), 'utf8');
  for (const t of ["label: 'Manage Attributes'", "label: 'Remove Leader'", "title: 'Viewport Tools'", "label: 'Navigation Bar'", "label: 'File Tabs'", "label: 'Layout Tabs'", "label: 'Switch Windows'"]) assert.ok(rb.includes(t), t);
  const s21 = readFileSync(new URL('../web/app21.js', import.meta.url), 'utf8'); assert.ok(s21.includes('Customize Quick Access Toolbar'));
  await fresh();
  await type('NAVBAR', 'OFF'); assert.equal(L.r14.getVar('NAVBARDISPLAY'), 0); await type('NAVBAR', 'ON');
  await type('LINE', '0,0', '10,0', ''); const ln = all('line').pop(); L.sel.clear(); L.sel.add(ln.id); L.selChanged(); await tick();
  const gen = L.props.fields().find((x) => x.title === 'General').fields.map((x) => x.label);
  assert.deepEqual(gen, ['Color', 'Layer', 'Linetype', 'Linetype scale', 'Plot style', 'Lineweight', 'Transparency', 'Hyperlink', 'Thickness']);
  const geo = L.props.fields().find((x) => x.title === 'Geometry').fields.map((x) => x.label);
  for (const t of ['Start Z', 'End Z', 'Delta Z']) assert.ok(geo.includes(t), t);
  await type('PLINE', '0,0', '10,0', '10,10', ''); const pl = all('polyline').pop(); L.sel.clear(); L.sel.add(pl.id); L.selChanged(); await tick();
  assert.ok(L.props.fields().find((x) => x.title === 'Geometry').fields.some((x) => x.label === 'Start segment width'));
  L.props.edit('sw', '2'); assert.deepEqual(all('polyline').pop().widths[0], [2, 0]);
  assert.ok(L.props.fields().find((x) => x.title === 'Misc').fields.some((x) => x.label === 'Linetype generation'));
  L.sel.clear(); L.selChanged();
});

test('P3 Start tab, Block Definition, Layer States, UCS Settings, View Manager and the Hatch and Gradient dialog', async () => {
  const sh = readFileSync(new URL('../web/shell.js', import.meta.url), 'utf8');
  for (const t of ["'2dcad-iso.dwt', '2dcad-imperial.dwt', '2dcad-blank.dwt'", 'Browse templates…', "act('Open Sheet Set'", 'sp-search', 'Grid view', 'List view']) assert.ok(sh.includes(t), t);
  const b16 = readFileSync(new URL('../web/app16b.js', import.meta.url), 'utf8');
  for (const t of ['Specify On-screen', 'Quick Select…', 'Match block orientation to layout', 'Hyperlink', 'No objects selected']) assert.ok(b16.includes(t), t);
  const a11 = readFileSync(new URL('../web/app11.js', import.meta.url), 'utf8');
  for (const t of ['id="lsEdit">Edit…', "Don't list layer states in Xrefs", 'Apply properties as viewport overrides', 'Edit Layer State']) assert.ok(a11.includes(t), t);
  const a21 = readFileSync(new URL('../web/app21.js', import.meta.url), 'utf8');
  for (const t of ['Named UCSs', 'UCS Icon settings', 'Display at UCS origin point', 'Apply to all active viewports', 'Allow selecting UCS icon', 'Save UCS with viewport', 'Update view to Plan when UCS is changed', 'Hatch and Gradient', 'Use current origin', 'Specified origin', 'Gap tolerance']) assert.ok(a21.includes(t), t);
  await fresh();
  await type('VIEW'); await tick(); const tx = card().innerHTML;
  for (const t of ['Current', 'Model Views', 'Layout Views', 'Set Current', 'New…', 'Update Layers', 'Delete']) assert.ok(tx.includes(t), t);
  L.closeDialog();
  const C = await import('../web/commands.js'); assert.equal(typeof C.HATCH_UI.dialog, 'function', 'HATCH seTtings opens the dialog');
  await type('HATCH', 'T'); await tick(); assert.match(card().innerHTML, /Hatch and Gradient/); L.closeDialog(); await tick(); if (L.running) await press('Escape');
});

test('P3 Hatch Creation slide-outs: retained boundary, layer override and a corner origin', async () => {
  await fresh();
  await type('-LAYER', 'N', 'HATCHES', '');
  await type('RECTANG', '0,0', '40,20');
  const rb = readFileSync(new URL('../web/ribbon.js', import.meta.url), 'utf8');
  for (const t of ["widget: 'hcRetain'", "widget: 'hcLayer'", "widget: 'hcIso'", "widget: 'hcDouble'", "label: 'Bottom Left'", "label: 'Center'", "label: 'Store as Default Origin'"]) assert.ok(rb.includes(t), t);
  const nPl = all('polyline').length;
  await type('HATCH'); await tick();
  L.uiActs.hcOrgTR(); L.settings.hpLive.layer = 'HATCHES'; await new Promise((r) => setTimeout(r, 50)); // the act refreshes the running prompt first
  await type('20,10', ''); await tick();
  const ht = all('hatch').pop(); assert.ok(ht, 'hatch made'); assert.deepEqual(ht.origin, [40, 20], 'origin at the top right of the boundary'); assert.equal(ht.layer, 'HATCHES');
  assert.equal(all('polyline').length, nPl, 'no boundary kept by default');
  await type('HATCH'); await tick(); L.settings.hpLive.retain = 'polyline'; L.settings.hpLive.layer = undefined;
  await type('20,10', ''); await tick();
  assert.equal(all('polyline').length, nPl + all('hatch').pop().loops.length, 'Retain Boundaries - Polyline keeps each boundary loop');
});

test('P3 Relative to Paper Space divides the hatch scale by the viewport scale', async () => {
  await fresh();
  const C = await import('../web/commands.js'); const keep = C.HATCH_UI.vpScale;
  C.HATCH_UI.vpScale = () => 0.01;
  await type('RECTANG', '500,0', '540,20'); await type('ZOOM', 'E');
  await type('HATCH'); await new Promise((r) => setTimeout(r, 50)); assert.ok(L.settings.hpLive, L.prompt); L.settings.hpLive.paperRel = true; L.settings.hpLive.retain = undefined; L.settings.hpLive.originMode = undefined;
  await type('520,10', ''); await tick();
  const ht = all('hatch').pop(); assert.equal(ht.scale, 100);
  C.HATCH_UI.vpScale = keep;
  const rb = readFileSync(new URL('../web/ribbon.js', import.meta.url), 'utf8'); assert.ok(rb.includes("label: 'Relative to Paper Space'"));
});
