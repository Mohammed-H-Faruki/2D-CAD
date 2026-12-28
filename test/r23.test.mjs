// Round 23: the fourth pass of GAPS.md — three complete drafting sessions (an architectural floor plan, a mechanical
// part, editing a large imported DXF) driven the way a drafter works: typed commands and aliases, Enter repeats,
// Esc, and pointer events on the canvas. Each step checks what the command line says and what the drawing holds.
// Run: node test/r23.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, type, tick, near, press } from './r9-dom.mjs';

globalThis.confirm = () => true;
const L = await boot();
const errors = [];
const origErr = console.error;
console.error = (...a) => { errors.push(a.map(String).join(' ')); origErr(...a); };
const ov = document.querySelector('#ov');
const H = document.querySelector('#hist');
const pev = (wx, wy, x = {}) => { const [sx, sy] = L.view.w2s(wx, wy); return { clientX: sx, clientY: sy, button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse', shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, preventDefault() {}, stopPropagation() {}, ...x }; };
async function click(wx, wy) {
  ov.dispatch('pointermove', pev(wx, wy, { buttons: 0 })); await tick();
  ov.dispatch('pointerdown', pev(wx, wy)); ov.dispatch('pointerup', pev(wx, wy, { buttons: 0 })); await tick();
}
let markNode = null; // the last history line already seen (the history keeps its newest 400 lines)
/** History lines written since the last call. */
const since = () => { const k = H.childNodes; const i = markNode ? k.lastIndexOf(markNode) : -1; const out = k.slice(i + 1).map((d) => d.textContent); markNode = k[k.length - 1] || null; return out; };
const hist = (n = 25) => H.childNodes.slice(-n).map((d) => d.textContent).join('\n');
const ents = (t) => L.doc.ents.filter((e) => !t || e.type === t);
async function newDrawing() { if (L.running) await press('Escape'); L.sel.clear(); L.perf.setDoc({ version: 1 }); await tick(); markNode = H.childNodes[H.childNodes.length - 1] || null; }
async function reopen(name, text) {
  await L.loadFile({ name, text: async () => text, slice: () => ({ arrayBuffer: async () => new TextEncoder().encode(text.slice(0, 6)).buffer }) });
  await tick();
}
const AN = await import('../web/annot.js');

// ------------------------------------------------------------------ small rows, one by one
test('messages: a bad keyword, U / REDO echoed, an UNDO group is GROUP, UNDO n on one line', async () => {
  await newDrawing();
  await type('-LAYER', 'XYZ'); assert.ok(since().includes('Invalid option keyword.'), hist(4)); await press('Escape');
  await type('LINE', '0,0', '10,0', '', 'U'); const u = since(); assert.ok(u.includes('Command: U') && u.includes('LINE'), u.join('|'));
  await type('REDO'); assert.ok(since().includes('Command: REDO'));
  await type('UNDO', 'BE', 'CIRCLE', '0,0', '5', 'LINE', '0,0', '5,5', '', 'UNDO', 'E'); since();
  await type('U'); assert.ok(since().includes('GROUP'), hist(4));
  for (let i = 0; i < 3; i++) await type('C', `${i * 10},20`, '2');
  since(); await type('UNDO', '3'); await new Promise((r) => setTimeout(r, 20));
  assert.ok(since().includes('CIRCLE CIRCLE CIRCLE'), hist(4));
});

test('dimension variables: every one is known, real values show 4 places, and a typed value is an override for new dimensions', async () => {
  await newDrawing();
  for (const v of ['DIMTP', 'DIMTM', 'DIMTOL', 'DIMLIM', 'DIMTDEC', 'DIMTIX', 'DIMSE1', 'DIMJUST', 'DIMTFAC', 'DIMATFIT', 'DIMCONTINUEMODE', 'DIMANNO']) {
    await type(v); assert.ok(/^Enter new value for|read only|= /i.test(L.prompt || since().slice(-1)[0] || ''), `${v}: ${hist(3)}`); await press('Escape'); since();
  }
  await type('DIMLFAC'); assert.equal(L.prompt, 'Enter new value for DIMLFAC <1.0000>:'); await press('Escape');
  await type('DIMTOL'); assert.equal(L.prompt, 'Enter new value for DIMTOL <Off>:'); await press('Escape');
  await type('DLI', '0,0', '100,0', '@0,-10');
  const d0 = ents('dim')[0];
  await type('DIMTP', '0.1', 'DIMTM', '0.05', 'DIMTOL', '1');
  await type('DLI', '0,20', '50,20', '@0,10');
  const d1 = ents('dim')[1];
  assert.equal(L.doc.ents.find((e) => e.id === d0.id).ov, undefined, 'the earlier dimension is unchanged');
  assert.deepEqual(d1.ov, { tp: 0.1, tm: 0.05, tol: true });
  const st = AN.dimStyleOf(L.doc, { style: L.doc.cdimstyle });
  assert.ok(!st.tol, 'the named style itself is untouched');
  await type('-DIMSTYLE', 'S', 'TOL');
  assert.equal(L.doc.cdimstyle, 'TOL'); assert.equal(L.doc.dimStyles.TOL.tol, true); assert.ok(!L.doc.dimOv, 'Save takes the overrides into the style');
  await type('-DIMSTYLE', 'R', 'ISO-25'); assert.equal(L.doc.cdimstyle, 'ISO-25');
  await type('DIMTOL', 'S', '0.02'); // the tolerance words still work typed
  assert.equal(AN.dimStyleOf(L.doc, { style: 'ISO-25' }).tp, 0.02);
});

test('-STYLE asks the classic questions; -MTEXT takes lines until an empty one and Enter repeats -MTEXT', async () => {
  await newDrawing();
  await type('-MTEXT', '0,0', 'H', '5', '60,-20', 'LIVING', '20.2 m²', '');
  const mt = ents('mtext')[0]; assert.equal(mt.text, 'LIVING\\P20.2 m²'); assert.equal(mt.h, 5);
  since(); await type('');
  const rep = since(); await press('Escape');
  assert.ok(rep.includes('Command: -MTEXT'), rep.join('|'));
  assert.ok(rep.some((t) => /Text height: {2}5\.0000/.test(t)), 'the MTEXT height is remembered');
  await type('-STYLE', 'NOTES', 'romans.shx', '3.5', '0.8', '15', 'N', 'N');
  assert.ok(since().includes('"NOTES" is now the current text style.'), hist(10));
  const s = L.doc.textStyles.NOTES; assert.equal(s.font, 'stroke'); assert.equal(s.height, 3.5); assert.equal(s.width, 0.8); assert.ok(near(s.oblique, 15 * Math.PI / 180));
});

test('LAYISO shows its setting and isolates on Enter; LAYOFF asks before the current layer; LAYON / LAYTHW words', async () => {
  await newDrawing();
  L.view.fit([-20, -20, 120, 120]);
  await type('-LAYER', 'N', 'A,B', 'S', 'A', '', 'LINE', '0,0', '100,0', '', '-LAYER', 'S', 'B', '', 'LINE', '0,50', '100,50', '');
  assert.deepEqual(ents('line').map((e) => e.layer), ['A', 'B'], hist(30));
  since(); await type('LAYISO');
  assert.equal(since()[1], 'Current setting: Hide layers, Viewports=Off');
  await click(50, 0); await type('');
  assert.ok(since().includes('Layer A has been isolated.'), hist(4));
  assert.equal(L.doc.layers.find((l) => l.name === 'B').visible, false);
  await type('LAYON'); assert.ok(since().includes('All layers have been turned on.'));
  await type('LAYOFF'); await click(50, 0);
  assert.match(L.prompt, /Layer "A" is the current layer, do you want to turn it off\? \[Yes\/No\] <No>:/);
  await type('N', ''); assert.notEqual(L.doc.layers.find((l) => l.name === 'A').visible, false);
});

test('QDIM: priority line, Staggered and Edit; -ATTDEF Justify; -INSERT asks "Enter attribute values"', async () => {
  await newDrawing();
  L.view.fit([-50, -100, 450, 350]);
  await type('PLINE', '0,0', '@400,0', '@0,300', '@-400,0', 'C', 'LINE', '100,0', '100,300', '', 'LINE', '300,0', '300,300', '');
  since(); await type('QDIM');
  assert.equal(since()[1], 'Associative dimension priority = Endpoint');
  await type('ALL', '', 'S', '200,-60');
  const dims = ents('dim').map((d) => [d.p1[0], d.p2[0]].sort((a, b) => a - b).join('-')).sort();
  assert.deepEqual(dims, ['0-400', '100-300']);
  await type('-ATTDEF', '', 'NUM', 'Door no', 'D1', 'J', 'MC', '50,50', '10', '0');
  const ad = ents('attdef')[0]; assert.equal(ad.just, 'MC'); assert.ok(!since().some((t) => /Include it when/.test(t)));
  await type('-BLOCK', 'TAG', '50,50', 'L', ''); assert.ok(!since().some((t) => /defined with/.test(t)), '-BLOCK says nothing');
  await type('-INSERT', 'TAG', '500,0', '', '', ''); since();
  await type('D07'); assert.equal(ents('insert')[0].attribs[0].value, 'D07');
  assert.ok(hist(6).includes('Enter attribute values'), hist(6));
});

// ------------------------------------------------------------------ session 1: floor plan (metric)
test('session 1 — floor plan: layers, PLINE + OFFSET, TRIM, door block with attribute, ARRAY, hatch, labels, dimension chain, layouts at 1:50 and 1:20, PLOT, DXF round trip', async () => {
  await newDrawing();
  L.view.fit([-1000, -2000, 9000, 7000]);
  await type('-LAYER', 'M', 'A-WALL', 'C', '1', '', '', '-LAYER', 'N', 'A-DOOR,A-GLAZ,A-ANNO,A-HATCH', '');
  await type('PLINE', '0,0', '@8000,0', '@0,6000', '@-8000,0', 'C');
  await type('O', '200'); await click(4000, 0); await click(4000, 3000); await type('');
  assert.equal(ents('polyline').length, 2, hist());
  // an interior wall, then a door opening cut with BREAK (First point option) in it
  await type('L', '4000,200', '4000,5800', '');
  await type('BR'); await click(4000, 1000); await type('F'); await click(4000, 1000); await click(4000, 1900);
  const walls = ents('line').filter((l) => near(l.x1, 4000) && near(l.x2, 4000));
  assert.equal(walls.length, 2, 'the opening splits the wall'); assert.ok(walls.some((l) => near(Math.min(l.y1, l.y2), 1900) || near(Math.max(l.y1, l.y2), 1000)));
  // door block with an attribute, inserted, mirrored and rotated
  await type('-LAYER', 'S', 'A-DOOR', '');
  await type('L', '10000,0', '10900,0', '', 'ARC', 'C', '10000,0', '10900,0', 'A', '90');
  await type('-ATTDEF', '', 'NUM', 'Door number', 'D01', '10300,300', '150', '0');
  await type('-BLOCK', 'DOOR', '10000,0', 'C', '9900,-100', '11000,1000', '');
  assert.ok(L.doc.blocks.DOOR && L.doc.blocks.DOOR.ents.length === 3);
  await type('-INSERT', 'DOOR', '4000,1000', '', '', '90', 'D02');
  const door = ents('insert').find((e) => e.block === 'DOOR'); assert.equal(door.attribs[0].value, 'D02');
  await type('MIRROR', 'L', '', '4000,1000', '4000,2000', 'N');
  await type('RO', 'L', '', '4000,1000', '180');
  assert.equal(ents('insert').filter((e) => e.block === 'DOOR').length, 2);
  // windows: a rectangle arrayed along the south wall
  await type('-LAYER', 'S', 'A-GLAZ', '', 'RECTANG', '1000,0', '@1200,200', 'AR', 'L', '', 'R', 'COU', '3', '1', 'S', '2400', '', '');
  const arr = ents('insert').find((e) => /^\*A/.test(e.block)); assert.ok(arr, 'associative array'); assert.equal(L.doc.blocks[arr.block].ents.length, 3);
  // wall hatch between the two outlines
  await type('-LAYER', 'S', 'A-HATCH', '', '-HATCH', 'P', 'SOLID', '100,100', '');
  const hm = since(); assert.ok(hm.includes('Analyzing internal islands...') && !hm.some((t) => /Hatch created/.test(t)), hm.join('|'));
  assert.equal(ents('hatch').length, 1); assert.ok(ents('hatch')[0].loops.length >= 1, 'the wall band (the windows cut into it)');
  // room labels and a dimension chain
  await type('-LAYER', 'S', 'A-ANNO', '', '-MTEXT', '1500,4000', 'H', '250', '3500,3000', 'LIVING', '24.0 m²', '');
  await type('DLI', '0,0', '4000,0', '@0,-800'); since();
  await type('DCO', '8000,0', '', ''); assert.ok(since().some((t) => t === 'Dimension text = 4000'), hist(5));
  assert.equal(ents('dim').length, 2); assert.ok(ents('dim').every((d) => near(d.p3[1], -800)));
  await type('MLEADER', '6000,1000', '7000,2000', 'SEE DETAIL 1');
  assert.equal(ents('mleader').length, 1);
  const modelCount = L.doc.ents.length;
  // layouts: two viewports at 1:50 and 1:20, annotative scale on
  L.setSpace('Layout1'); await tick(); since();
  await type('MV', '20,20', '200,150'); assert.ok(since().includes('Regenerating model.'));
  await type('MS', 'Z', '1/50XP', 'PS');
  await type('-VPORTS', '210,20', '280,150'); // -VPORTS on a layout runs the floating viewport prompts
  const vps = L.layout.viewports.filter((v) => v.id !== L.layout.viewports[0].id || L.layout.viewports.length === 1);
  assert.ok(L.layout.viewports.length >= 3, 'paper viewport plus two');
  L.enterVp(L.layout.viewports.at(-1).id); await type('Z', '1/20XP', 'PS'); // the second viewport made current (as a click in it does)
  assert.ok(L.layout.viewports.some((v) => near(v.scale, 1 / 50, 1e-12)) && L.layout.viewports.some((v) => near(v.scale, 1 / 20, 1e-12)), L.layout.viewports.map((v) => v.scale).join(','));
  void vps;
  await type('-PLOT', 'N', '', '', 'PDF', 'plan-A1.pdf', 'N', 'Y'); await new Promise((r) => setTimeout(r, 30));
  assert.ok(L.lastPlot && L.lastPlot.format === 'pdf' && L.lastPlot.name === 'plan-A1.pdf', JSON.stringify(L.lastPlot && L.lastPlot.name));
  assert.ok(hist(3).includes('Effective plotting area:'));
  L.setSpace('model'); await tick();
  const text = await L.perf.writeAs('plan.dxf', 'dxf', 'R2000');
  await reopen('plan.dxf', text);
  assert.equal(L.doc.ents.length, modelCount, 'model objects survive the round trip');
  assert.ok(L.doc.blocks.DOOR && L.doc.layouts.some((l) => l.viewports.some((v) => near(v.scale, 1 / 20, 1e-6))));
  assert.deepEqual(errors.filter((e) => !/offline/.test(e)), []);
});

// ------------------------------------------------------------------ session 2: mechanical part
test('session 2 — mechanical part: tangent lines, polyline FILLET and CHAMFER, polar holes, tolerance dimensions as overrides, a LISP command, .2dcad round trip', async () => {
  await newDrawing();
  L.view.fit([-100, -150, 250, 120]);
  await type('C', '0,0', '40', 'C', '150,0', '25');
  await type('L', 'TAN', '0,40', 'TAN', '150,25', '');
  assert.equal(ents('line').length, 1, hist());
  // a plate outline with one filleted and one chamfered corner, both kept in the polyline
  await type('RECTANG', '-60,-120', '200,-60', 'F', 'R', '8');
  await click(50, -120); await click(200, -90);
  await type('CHA', 'D', '5', '5'); await click(-60, -90); await click(50, -60);
  const plate = ents('polyline').at(-1);
  assert.equal(plate.pts.length, 6, JSON.stringify(plate.pts)); assert.ok(plate.pts.some((p) => p[2]), 'the fillet is an arc segment');
  // six holes round the big circle
  await type('C', '0,28', '4', 'ARRAYPOLAR', 'L', '', '0,0', 'I', '6', '');
  assert.ok(ents('insert').some((e) => /^\*A/.test(e.block) && L.doc.blocks[e.block].ents.length === 6));
  // tolerance dimensions: the variables are overrides, so an earlier dimension keeps its look
  await type('DLI', '-40,0', '40,0', '@0,-50');
  await type('DIMTOL', 'ON', 'DIMTP', '0.02', 'DIMTM', '0.01', 'DIMTDEC', '2');
  await type('DLI', '125,0', '175,0', '@0,-35');
  const [dA, dB] = ents('dim');
  assert.ok(!dA.ov && dB.ov && dB.ov.tol && dB.ov.tp === 0.02);
  const G = await import('../web/geom.js');
  assert.match(G.dimGeometry(dB, L.doc).text.text, /\+0[.,]02/, 'the tolerance shows on the new dimension');
  // a small LISP utility typed at the command line, then run as a command
  L.submitInput('(defun c:bolt () (command "CIRCLE" (list 150 -90) 6))'); await new Promise((r) => setTimeout(r, 30));
  const nC = ents('circle').length; await type('BOLT'); await new Promise((r) => setTimeout(r, 30));
  assert.equal(ents('circle').length, nC + 1, hist(5));
  const before = JSON.parse(JSON.stringify(L.canonical()));
  const text = await L.perf.writeAs('part.2dcad', 'twod');
  await reopen('part.2dcad', text);
  const after = JSON.parse(JSON.stringify(L.canonical()));
  assert.deepEqual(after.ents, before.ents);
  assert.deepEqual(errors.filter((e) => !/offline/.test(e)), []);
});

// ------------------------------------------------------------------ session 3: a large DXF
test('session 3 — a 20,000-object DXF: open, freeze and isolate layers, ERASE ALL skips frozen layers, 30 undo steps back and forward', async () => {
  await newDrawing();
  const o = ['0', 'SECTION', '2', 'TABLES', '0', 'TABLE', '2', 'LAYER'];
  for (let i = 0; i < 20; i++) o.push('0', 'LAYER', '2', `L${i}`, '70', '0', '62', String((i % 7) + 1), '6', 'CONTINUOUS');
  o.push('0', 'ENDTAB', '0', 'ENDSEC', '0', 'SECTION', '2', 'BLOCKS', '0', 'BLOCK', '8', '0', '2', 'CHAIR', '70', '0', '10', '0', '20', '0', '0', 'LINE', '8', '0', '10', '0', '20', '0', '11', '500', '21', '0', '0', 'CIRCLE', '8', '0', '10', '250', '20', '250', '40', '100', '0', 'ENDBLK', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES');
  let n = 0;
  for (let i = 0; i < 200; i++) for (let j = 0; j < 100; j++, n++) {
    const x = i * 1000, y = j * 1000, ly = `L${(i + j) % 20}`;
    if (n % 3 === 0) o.push('0', 'LINE', '8', ly, '10', x, '20', y, '11', x + 800, '21', y + 300);
    else if (n % 3 === 1) o.push('0', 'CIRCLE', '8', ly, '10', x + 400, '20', y + 400, '40', '200');
    else o.push('0', 'INSERT', '8', ly, '2', 'CHAIR', '10', x, '20', y, '41', '1', '42', '1', '50', '0');
  }
  o.push('0', 'ENDSEC', '0', 'EOF');
  const t0 = performance.now();
  await reopen('big.dxf', o.join('\n'));
  assert.equal(L.doc.ents.length, 20000);
  assert.ok(performance.now() - t0 < 8000, 'opens in a few seconds');
  L.zoomExtents(); const t1 = performance.now(); for (let i = 0; i < 5; i++) { L.view.zoomAt(400, 300, 1.25); L.perf.drawBase(); } assert.ok(performance.now() - t1 < 4000, 'zooming stays quick');
  await type('-LAYER', 'F', 'L1,L2', '');
  await type('ERASE', 'ALL', ''); assert.equal(L.doc.ents.length, 2000, 'objects on frozen layers stay');
  await type('U'); assert.equal(L.doc.ents.length, 20000);
  await type('-LAYER', 'T', '*', '');
  // 30 edits, then back and forward again
  const ids = L.doc.ents.slice(0, 30).map((e) => e.id);
  const orig = JSON.stringify(L.canonical().ents.slice(0, 30));
  for (const id of ids) { L.sel.clear(); L.sel.add(id); await type('MOVE', '0,0', '5,5'); } // noun-verb: the picked object moves straight away
  assert.ok(!L.running, hist(4));
  const moved = JSON.stringify(L.canonical().ents.slice(0, 30));
  await type('UNDO', '30'); await new Promise((r) => setTimeout(r, 30));
  assert.equal(JSON.stringify(L.canonical().ents.slice(0, 30)), orig, 'UNDO 30 goes back to before the first move');
  assert.ok(hist(2).split('\n').some((t) => /^MOVE( MOVE){29}$/.test(t)), 'the 30 steps named on one line');
  await type('MREDO', 'A');
  assert.equal(JSON.stringify(L.canonical().ents.slice(0, 30)), moved, 'every step comes back');
  assert.deepEqual(errors.filter((e) => !/offline/.test(e)), []);
});

test('prompt words after the options stay there; LAYOUT offers Template and SAveas; FILLET joins a line to a polyline end', async () => {
  const X20 = await import('../web/r20lib.js');
  assert.equal(X20.promptParts('Save changes to page setup [Yes/No]? <N>').line, 'Save changes to page setup [Yes/No]? <N>:');
  assert.equal(X20.promptParts('Enter plot style table name or [?] (enter . for none) <>:').line, 'Enter plot style table name or [?] (enter . for none) <>:');
  await newDrawing();
  await type('LAYOUT'); assert.match(L.prompt, /\[Copy\/Delete\/New\/Template\/Rename\/SAveas\/Set\/\?\] <set>:/); await press('Escape');
  L.view.fit([150, -50, 400, 200]);
  await type('PLINE', '200,0', '300,0', '', 'LINE', '350,50', '350,150', '', 'FILLETRAD', '10', 'F');
  await click(250, 0); await click(350, 100);
  const pl = ents('polyline'); assert.equal(pl.length, 1); assert.equal(ents('line').length, 0, 'the line is joined');
  assert.deepEqual(pl[0].pts.map((p) => p.slice(0, 2).map((v) => Math.round(v))), [[200, 0], [340, 0], [350, 10], [350, 150]]);
  assert.ok(near(pl[0].pts[1][2], Math.tan(Math.PI / 8), 1e-9), 'a quarter-circle bulge');
});

test('-SAVEAS asks the file format first, then the name; a name typed first still saves', async () => {
  await newDrawing();
  await type('-SAVEAS'); const sv = since(); assert.ok(/^Current file format: /.test(sv[1] || ''), sv.join('|') + ' / ' + L.prompt);
  assert.match(L.prompt, /^Enter file format \[R14\/2000\/2004\/2007\/2010\/2013\/2018\/Standards\/DXF\/Template\] <(2018|2DCAD)>:$/);
  await type('DXF'); assert.match(L.prompt, /decimal places of accuracy/);
  await type(''); assert.match(L.prompt, /^Save drawing as <.+\.dxf>:$/); await press('Escape');
});
