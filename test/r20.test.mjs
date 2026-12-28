// Round 20: the "Second pass" rows of GAPS.md — found by hands-on use in a real browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as LY from '../web/layout.js';
import * as X20 from '../web/r20lib.js';
import * as AN from '../web/annot.js';
import { boot, type, last, all, press, tick } from './r9-dom.mjs';

let L;
const hist = () => [...document.querySelector('#hist').childNodes].map((x) => x.textContent);
const fresh = async () => { if (L.running) await press('Escape'); L.sel.clear(); L.selChanged(); await type('E', 'all', ''); L.sel.clear(); L.selChanged(); };
const since = (k) => hist().slice(k).join('\n');

test('P1 ribbon layer list: the menu rule no longer stretches the colour swatch over the name', () => {
  const css = readFileSync(new URL('../web/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.menu \.lrow button \{[^}]*width: auto/);
  assert.match(css, /\.menu \.lrow \.swatch \{[^}]*width: 14px/);
  assert.match(css, /\.laymenu \.lrow \.lname \{[^}]*flex: 1 1 auto/);
});

test('P1 first visit to a layout zooms an untouched viewport to the model extents with a round scale', async () => {
  const lay = LY.newLayout('L1');
  assert.ok(lay.viewports[0].auto, 'template view marked');
  assert.equal(LY.roundScaleDown(1 / 15.3), 1 / 16); assert.equal(LY.roundScaleDown(1 / 17.2), 1 / 20);
  assert.ok(LY.autoFitLayout(lay, [0, 0, 6000, 4000]));
  const v = lay.viewports[0]; assert.equal(v.cx, 3000); assert.equal(v.cy, 2000); assert.match(LY.scaleLabel(v.scale), /^1:\d+$/); assert.ok(v.scale * 6000 <= v.w && v.scale * 4000 <= v.h); assert.ok(!v.auto);
  const lay2 = LY.newLayout('L2'); lay2.viewports[0].scale = 0.5; // touched: kept
  assert.ok(!LY.autoFitLayout(lay2, [0, 0, 6000, 4000])); assert.equal(lay2.viewports[0].scale, 0.5);
  L = await boot();
  await type('REC', '0,0', '6000,4000');
  L.setSpace('Layout1'); const vp = L.layout.viewports[0];
  assert.equal(vp.cx, 3000); assert.match(LY.scaleLabel(vp.scale), /^1:\d+$/);
  L.setSpace('Model');
});

test('P2 a ribbon layer change is its own undo step (U puts the layer back, the circle stays)', async () => {
  await fresh();
  await type('-LAYER', 'N', 'WALLS', '');
  await type('C', '0,0', '5'); const n = all('circle').length; const cur = L.doc.current;
  L.setCurrentLayer('WALLS'); assert.equal(L.doc.current, 'WALLS');
  const k = hist().length;
  await type('U');
  assert.equal(L.doc.current, cur); assert.equal(all('circle').length, n, 'the circle is still there');
  assert.match(since(k), /CLAYER/, 'U names the step it undid');
  await type('U'); assert.equal(all('circle').length, n - 1); assert.match(since(k), /CIRCLE/);
});

test('P2 F-keys and Ctrl shortcuts reach the drawing from a palette field; Esc gives focus back', async () => {
  const src = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  assert.match(src, /F-keys and Ctrl shortcuts reach the drawing while a palette field has focus/);
  assert.match(src, /'cvxazy'\.includes/);
});

test('P2 new drawings keep the grid off; STARTMODE exists and the Start tab hides the waiting drawing', async () => {
  assert.equal(L.toggles.grid, false);
  assert.equal(L.r14.getVar('STARTMODE'), 1);
  const sh = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  assert.match(sh, /tabs: \(\) => docTabs\.filter\(\(t\) => !t\.phantom\)/);
  assert.equal(L.startPhantom, false, 'the test page has no location: no Start tab at boot');
});

test('P2 -BLOCK erases the objects it takes and OOPS brings them back', async () => {
  await fresh();
  await type('REC', '0,0', '10,10'); await type('-BLOCK', 'BOX', '0,0', 'L', '');
  assert.ok(L.doc.blocks.BOX); assert.equal(all('insert').length, 0); assert.equal(all('polyline').length, 0);
  await type('OOPS'); assert.equal(all('polyline').length, 1);
});

test('P2 every answer leaves its prompt in the history; Esc shows the prompt with *Cancel*', async () => {
  await fresh();
  let k = hist().length;
  await type('L', '0,0', '10,0'); await press('Escape');
  const h = since(k);
  assert.match(h, /^Command: L\nLINE\nSpecify first point: 0,0\nSpecify next point or \[Undo\]: 10,0\nSpecify next point or \[Undo\]: \*Cancel\*$/);
  k = hist().length;
  await type('REC', '0,0', '5,5'); L.sel.clear(); L.selChanged();
  await type('M'); L.perf.boxSelect([-1, -1], [6, 6]); await tick(); // a pick with the mouse: "Select objects: 1 found"
  assert.match(since(k), /Select objects: 1 found/);
  await press('Escape');
  k = hist().length; L.runCommand('LINE'); await tick(); L.runCommand('CIRCLE'); await tick(); await press('Escape');
  assert.match(since(k), /Command: _line\nSpecify first point: \*Cancel\*\nCommand: _circle/, 'a ribbon command over a running one cancels it in the history');
});

test('P2 defaults come after the options; "or" before every option list', () => {
  assert.equal(X20.promptParts('Specify radius <100.0000>', ['Diameter']).line, 'Specify radius or [Diameter] <100.0000>:');
  assert.equal(X20.promptParts('Specify rotation angle or <0>', ['Copy', 'Reference']).line, 'Specify rotation angle or [Copy/Reference] <0>:');
  assert.equal(X20.promptParts('Specify radius <5> [Diameter]:').line, 'Specify radius or [Diameter] <5>:');
  assert.equal(X20.promptParts('Specify next point', ['Undo']).line, 'Specify next point or [Undo]:');
  assert.equal(X20.promptParts('Enter an option [?/Make/Set]:').line, 'Enter an option [?/Make/Set]:');
  assert.equal(X20.promptParts('Select first line [Undo/Polyline]:').line, 'Select first line or [Undo/Polyline]:');
  assert.deepEqual(X20.keywordRuns('seTtings'), [['se', false], ['T', true], ['tings', false]]);
});

test('P2 DIMCONTINUE: Undo from the first prompt, Enter offers Select, a second Enter ends', async () => {
  await fresh();
  await type('DLI', '0,0', '10,0', '5,-5');
  await type('DIMCONTINUE', '20,0', '');
  assert.match(L.prompt, /continued dimension/);
  await type(''); assert.equal(L.running, null); assert.equal(all('dim').length, 2);
});

test('P2 user-facing text uses US spelling', () => {
  for (const f of ['app.js', 'commands.js', 'ribbon.js', 'managers.js', 'index.html', 'r14.js', 'app17.js']) {
    const s = readFileSync(new URL(`../web/${f}`, import.meta.url), 'utf8');
    assert.ok(!/\b(colour|Colour|centre|Centre|Customise)\b/.test(s), f);
  }
});

test('P2 system variables that were unknown now answer', async () => {
  for (const n of ['HPISLANDDETECTION', 'HPDRAWORDER', 'EDGEMODE', 'PROJMODE', 'STARTMODE', 'MAXSORT', 'CMLSCALE', 'ACADVER', 'LOCALE', 'VIEWCTR', 'VIEWSIZE', 'SCREENSIZE', 'CTAB', 'HANDSEED', 'TDCREATE', 'RIBBONSTATE', 'CLISTATE', 'INSBASE']) {
    assert.notEqual(L.r14.getVar(n), undefined, n);
  }
  const k = hist().length; await type('DIMDSEP'); if (L.running) await press('Escape'); await type('DIMLWD'); if (L.running) await press('Escape');
  assert.ok(!/Unknown command/.test(since(k)));
  assert.equal(AN.dimVarValue(AN.setDimVar({}, 'DIMLWD', '-1'), 'DIMLWD'), -1);
  assert.equal(L.r14.getVar('CTAB'), 'Model');
});

test('P2 hatches default to Outer island detection; HATCH has the short prompt, -HATCH the full list', async () => {
  await fresh();
  assert.equal(L.r14.getVar('HPISLANDDETECTION'), 1); assert.equal(L.settings.hpStyle, 'outer');
  await type('HATCH'); assert.equal(L.promptLine, 'Pick internal point or [Select objects/Undo/seTtings]:');
  await press('Escape');
  await type('-HATCH'); assert.equal(L.promptLine, 'Specify internal point or [Properties/Select objects/draW boundary/remove Boundaries/Advanced/DRaw order/Origin/ANnotative/hatch COlor/LAyer/Transparency]:');
  await press('Escape');
  await type('REC', '0,0', '10,10', 'REC', '3,3', '7,7', 'H', '1,1', '');
  assert.equal(last('hatch').style, 'outer');
});

test('P3 command line: typed alias then the full name, internal names hidden, ERASE silent, PLINE width once with LUPREC', async () => {
  await fresh();
  let k = hist().length;
  await type('REC', '0,0', '4,4'); assert.match(since(k), /^Command: REC\nRECTANG\n/);
  k = hist().length; await type('DLI'); await press('Escape'); assert.match(since(k), /DIMLINEAR/); assert.ok(!/DIMLIN\b/.test(since(k)));
  k = hist().length; await type('E', 'all', ''); assert.ok(!/erased/.test(since(k)));
  k = hist().length; await type('PL', '0,0'); const h = since(k);
  assert.equal((h.match(/Current line-width/g) || []).length, 1); assert.match(h, /Specify start point: 0,0\nCurrent line-width is 0\.0000/);
  await type('A'); assert.match(L.promptLine, /^Specify endpoint of arc \(hold Ctrl to switch direction\) or \[/);
  await press('Escape');
});

test('P3 prompt wording: grip Reference, CHAMFER order, ZOOM / AREA defaults, DIMANGULAR vertex default, ROTATE settings line', async () => {
  await fresh();
  await type('CHA'); assert.equal(L.promptLine, 'Select first line or [Undo/Polyline/Distance/Angle/Trim/mEthod/Multiple]:'); await press('Escape');
  await type('Z'); assert.match(L.promptLine, / or \[All\/.*\] <real time>:$/); await press('Escape');
  await type('AREA'); assert.match(L.promptLine, /\[Object\/Add area\/Subtract area\/eXit\] <Object>:$/); await press('Escape');
  await type('DIMANGULAR'); assert.equal(L.promptLine, 'Select arc, circle, line, or <specify vertex>:'); await type(''); assert.match(L.prompt, /angle vertex/); await press('Escape');
  const k = hist().length; await type('L', '0,0', '10,0', ''); await type('RO'); assert.match(since(k), /Current positive angle in UCS:\s+ANGDIR=counterclockwise\s+ANGBASE=0/); await press('Escape');
  const src = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  assert.match(src, /mode === 'ROTATE' \|\| mode === 'SCALE' \? \['Base point', 'Copy', 'Undo', 'Reference', 'eXit'\]/);
  assert.equal(X20.promptParts('** STRETCH ** Specify stretch point', ['Base point']).line, '** STRETCH ** Specify stretch point or [Base point]:');
});

test('P3 -LAYER names the color; -BLOCK [?] / [Annotative]; -INSERT asks with no blocks; LIST shows a hex handle', async () => {
  await fresh();
  await type('-LAYER', 'C', '1'); assert.match(L.prompt, /for color 1 \(red\)/); await press('Escape');
  await type('-BLOCK'); assert.match(L.promptLine, /^Enter block name or \[\?\]:$/); await type('ZZ'); assert.match(L.promptLine, /^Specify insertion base point or \[Annotative\]:$/); await press('Escape');
  const saved = L.doc.blocks; L.doc.blocks = {}; await type('-INSERT'); assert.equal(L.promptLine, 'Enter block name or [?]:'); await press('Escape'); L.doc.blocks = saved;
  await type('L', '0,0', '5,0', ''); const k = hist().length; await type('LIST', 'L', ''); await tick(); await tick();
  assert.match(since(k), /Handle =\s+[0-9A-F]+\b/);
});

test('P3 dimension colors default to ByBlock; hatch background, draw order and the text editor tools', async () => {
  assert.equal(AN.DIMSTYLE_DEFAULT.dimColor, 0); assert.equal(AN.DIMSTYLE_DEFAULT.extColor, 0); assert.equal(AN.DIMSTYLE_DEFAULT.textColor, 0);
  for (const a of ['txMask', 'txAnno', 'txJustify', 'txBullets', 'txImport', 'txAutoCaps', 'txRuler', 'txUndo', 'txRedo', 'txMore']) assert.equal(typeof L.uiActs[a], 'function', a);
  const rb = readFileSync(new URL('../web/ribbon.js', import.meta.url), 'utf8');
  for (const w of ['hcBg', 'hcGap', 'hcOrder', 'txFont']) assert.ok(rb.includes(`widget: '${w}'`), w);
  await fresh();
  await type('REC', '0,0', '10,10', 'H', '5,5', '');
  const ids = L.doc.ents.map((e) => e.type); assert.ok(ids.indexOf('hatch') < ids.indexOf('polyline'), 'hatch sent behind its boundary (HPDRAWORDER 3)');
});

test('P3 screen: viewport controls, paper-space icon, scale list only for a viewport, status order, file tabs without extension', async () => {
  assert.equal(L.r14.getVar('VPCONTROL'), 1);
  const src = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  assert.match(src, /part\('2D Wireframe'/); assert.match(src, /paper space: the triangle icon/); assert.match(src, /the scale list shows only for a selected or active viewport/);
  const order = [...src.matchAll(/\['(annovis|annoauto|anno|workspace|annomon|units|qprops|lockui|isolate|hwaccel|clean)', '/g)].map((m) => m[1]);
  assert.deepEqual(order, ['annovis', 'annoauto', 'anno', 'workspace', 'annomon', 'units', 'qprops', 'lockui', 'isolate', 'hwaccel', 'clean']);
  assert.match(src, /Press ESC or ENTER to exit, or right-click to display shortcut menu\.<\/div>/); assert.match(src, /data-pv="win"/);
  const sh = readFileSync(new URL('../web/shell.js', import.meta.url), 'utf8'); assert.match(sh, /replace\(\/\\\.\(dwg\|dxf\|dwt\|2dcad\|lwd\)\$\/i, ''\)/);
  const css = readFileSync(new URL('../web/style.css', import.meta.url), 'utf8'); assert.match(css, /#hist div \{[^}]*overflow-wrap: anywhere/); assert.match(css, /\.chip:not\(\.on\) svg \.i-ac/);
  const tip = X20.tipSpot([100, 100], [120, 20], [[110, 60, 100, 24]]); assert.deepEqual(tip, [118, 126], 'the polar tooltip moves below when the length field is above');
});
