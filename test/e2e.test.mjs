// End-to-end drafting jobs driven through the command line and the canvas (fake DOM): a floor plan, a mechanical
// part and an editing session. Run: node test/e2e.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, type, tick, near } from './r9-dom.mjs';

globalThis.confirm = () => true;
const L = await boot();
const errors = [];
const origErr = console.error;
console.error = (...a) => { errors.push(a.map(String).join(' ')); origErr(...a); };
const ov = document.querySelector('#ov');
const pev = (wx, wy, x = {}) => { const [sx, sy] = L.view.w2s(wx, wy); return { clientX: sx, clientY: sy, button: 0, buttons: 1, pointerId: 1, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, preventDefault() {}, stopPropagation() {}, ...x }; };
/** Move the mouse to a world point and click there. */
async function click(wx, wy) {
  ov.dispatch('pointermove', pev(wx, wy, { buttons: 0 })); await tick();
  ov.dispatch('pointerdown', pev(wx, wy)); ov.dispatch('pointerup', pev(wx, wy, { buttons: 0 })); await tick();
}
export const hist = (n = 20) => document.querySelector('#hist').childNodes.slice(-n).map((d) => d.textContent).join('\n');
const diffAt = (a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return `at ${i}: ...${a.slice(Math.max(0, i - 80), i + 60)} | vs ...${b.slice(Math.max(0, i - 80), i + 60)}`; };
const ents = (t) => L.doc.ents.filter((e) => !t || e.type === t);
const counts = (list) => { const m = {}; for (const e of list) m[e.type] = (m[e.type] || 0) + 1; return m; };
const strip = (d) => JSON.stringify(d, (k, v) => (k === '_gk' ? undefined : v));
async function newDrawing() { L.perf.setDoc({ version: 1 }); await tick(); }
/** Save in a format through the app's own writer; returns the text written. */
async function saveAs(name, fmt, ver) { return L.perf.writeAs(name, fmt, ver); }
async function reopen(name, text) {
  await L.loadFile({ name, text: async () => text, slice: () => ({ arrayBuffer: async () => new TextEncoder().encode(text.slice(0, 6)).buffer }) });
  await tick();
}

test('floor plan: walls, doors, openings, hatch, dimensions, labels, layout at 1:50, plot, DXF round trip', async () => {
  await newDrawing();
  await type('-LA', 'N', 'walls,doors,dims,text', 'C', '1', 'walls', 'C', '3', 'doors', 'C', '2', 'dims', 'S', 'walls', '');
  assert.ok(['walls', 'doors', 'dims', 'text'].every((n) => L.doc.layers.some((l) => l.name === n)), 'layers made');
  assert.equal(L.doc.current, 'walls');
  // outer wall, then the inner face by OFFSET
  await type('PL', '0,0', '6000,0', '6000,4000', '0,4000', 'C');
  assert.equal(ents('polyline').length, 1);
  await type('O', '200', '3000,0', '3000,2000', '');
  const walls = ents('polyline');
  assert.equal(walls.length, 2, 'offset made the inner wall');
  const inner = walls[1];
  assert.ok(inner.closed && inner.layer === 'walls');
  assert.deepEqual(inner.pts.map((p) => p.map(Math.round)), [[200, 200], [5800, 200], [5800, 3800], [200, 3800]]);
  // hatch the room inside the inner wall
  await type('-LA', 'S', '0', '');
  await type('H', '3000,2000', '');
  const hatch = ents('hatch')[0];
  assert.ok(hatch, 'room hatched');
  assert.ok(near(Math.abs(hatch.loops[0].reduce((a, p, i, P) => a + p[0] * P[(i + 1) % P.length][1] - P[(i + 1) % P.length][0] * p[1], 0) / 2), 5600 * 3600, 1), 'hatch area = room');
  // a door block: leaf and swing on layer doors, defined away from the plan
  await type('-LA', 'S', 'doors', '');
  await type('L', '10000,0', '10000,900', '');
  await type('A', 'C', '10000,0', '10900,0', '10000,900');
  assert.equal(ents('arc').length, 1);
  await type('-BLOCK', 'DOOR', '10000,0', 'W', '9990,-10', '10910,910', '');
  assert.ok(L.doc.blocks.DOOR && L.doc.blocks.DOOR.ents.length === 2, 'block defined\n' + hist());
  assert.equal(ents('line').length, 0, 'block source objects replaced by the insert');
  await type('E', '10000,450', '');
  assert.equal(ents('insert').length, 0);
  await type('I', 'DOOR', '1000,200', '1', '', '0');
  const door = ents('insert')[0];
  assert.ok(door && door.x === 1000 && door.y === 200);
  await type('MI', '1000,650', '', '3000,0', '3000,4000', 'N');
  const doors = ents('insert');
  assert.equal(doors.length, 2, 'mirrored door\n' + hist());
  assert.ok(near(doors[1].x, 5000) && near(doors[1].y, 200), 'mirror position');
  assert.ok(doors[1].sx * doors[1].sy < 0 || Math.abs(Math.abs(doors[1].rot) - Math.PI) < 1e-6, 'mirrored (flipped)');
  // door openings: jamb lines, then TRIM the walls between them
  await type('-LA', 'S', 'walls', '');
  await type('L', '1000,-50', '1000,250', '', 'L', '1900,-50', '1900,250', '');
  const jambs = ents('line').slice(-2).map((e) => e.id);
  L.sel.clear(); L.selChanged();
  await type('TR', '1450,0', '1450,200', ''); // Quick mode: the jambs cut the walls
  const wallsAfter = ents('polyline').filter((e) => e.layer === 'walls');
  assert.equal(wallsAfter.length, 2, 'both walls trimmed (each now open)');
  assert.ok(wallsAfter.every((w) => !w.closed), 'openings cut');
  assert.ok(jambs.every((id) => L.doc.ents.some((e) => e.id === id)), 'cutting edges kept');
  for (const w of wallsAfter) assert.ok(!w.pts.some((p) => p[0] > 1001 && p[0] < 1899 && (near(p[1], 0) || near(p[1], 200))), 'no wall left in the opening');
  // dimensions: a chain along the bottom
  await type('-LA', 'S', 'dims', '');
  await type('DLI', '0,0', '1000,0', '500,-800');
  await type('DIMCONTINUE', '1900,0', '6000,0', '', ''); // Enter offers Select, a second Enter ends (as in AutoCAD)
  const dims = ents('dim');
  assert.equal(dims.length, 3, 'linear + 2 continued');
  assert.ok(dims.every((d) => d.layer === 'dims' && near(d.p3[1], -800)), 'chain on one line');
  assert.deepEqual(dims.map((d) => Math.round(Math.abs(d.p2[0] - d.p1[0]))), [1000, 900, 4100]);
  // room label
  await type('-LA', 'S', 'text', '');
  await type('MT', '2500,2300', '3500,1700', 'LIVING\\P20.2 m²');
  const label = ents('mtext')[0];
  assert.ok(label && label.layer === 'text' && /LIVING/.test(label.text));
  const modelCounts = counts(L.doc.ents);
  // layout: one viewport at 1:50, plotted to PDF
  L.setSpace('Layout1'); await tick();
  await type('MV', '20,20', '200,150');
  await type('MS');
  assert.ok(L.mspace);
  const vp = L.layout.viewports.find((v) => v.id === L.doc.activeVp);
  await type('Z', 'E', 'Z', '1/50xp');
  assert.ok(near(vp.scale, 1 / 50, 1e-12), `viewport at 1:50 (got ${vp.scale})\n${hist(8)}`);
  await type('PS');
  await type('-PLOT', 'Layout', '1:1', 'PDF');
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(L.lastPlot && L.lastPlot.format === 'pdf', 'plotted to PDF');
  assert.ok(String.fromCharCode(...L.lastPlot.bytes.slice(0, 8)).startsWith('%PDF'));
  L.setSpace('model'); await tick();
  // DXF R2000 round trip
  const before = L.canonical();
  const text = await saveAs('plan.dxf', 'dxf', 'R2000');
  assert.ok(/AC1015/.test(text), 'R2000 header');
  await reopen('plan.dxf', text);
  const after = L.canonical();
  assert.deepEqual(counts(after.ents), modelCounts, 'model objects survive');
  for (const n of ['walls', 'doors', 'dims', 'text']) assert.ok(after.layers.some((l) => l.name === n), `layer ${n}`);
  assert.ok(after.blocks.DOOR && after.blocks.DOOR.ents.length === 2, 'block survives');
  assert.equal(after.layouts.length, before.layouts.length, 'layouts survive');
  const vp2 = after.layouts[0].viewports.find((v) => near(v.scale, 1 / 50, 1e-6));
  assert.ok(vp2, 'viewport scale survives');
  assert.deepEqual(errors.filter((e) => !/offline/.test(e)), [], 'no errors');
});

test('mechanical part: circles, tangent lines (TAN snap), fillet, polar hole array, radius/diameter dims, centre lines, .2dcad round trip', async () => {
  await newDrawing();
  L.view.fit([-100, -150, 250, 100]);
  await type('-LINETYPE', 'Load', 'CENTER', '');
  await type('-LA', 'N', 'part,center,dims', 'LType', 'CENTER', 'center', 'S', 'part', '');
  assert.equal(L.doc.layers.find((l) => l.name === 'center').ltype, 'CENTER');
  await type('C', '0,0', '40', 'C', '150,0', '25');
  // tangent-tangent lines between the two bosses, picked with the TAN override
  for (const [a, b] of [[[0, 40], [150, 25]], [[0, -40], [150, -25]]]) {
    await type('L', 'tan'); await click(a[0], a[1]);
    await type('tan'); await click(b[0], b[1]);
    await type('');
  }
  const tl = ents('line');
  assert.equal(tl.length, 2, 'two tangent lines\n' + hist());
  for (const l of tl) {
    const d = (cx, cy) => Math.abs((l.x2 - l.x1) * (l.y1 - cy) - (l.x1 - cx) * (l.y2 - l.y1)) / Math.hypot(l.x2 - l.x1, l.y2 - l.y1);
    assert.ok(near(d(0, 0), 40, 1e-6) && near(d(150, 0), 25, 1e-6), 'line touches both circles');
    assert.ok(near(Math.hypot(l.x1, l.y1), 40, 1e-6) && near(Math.hypot(l.x2 - 150, l.y2), 25, 1e-6), 'ends on the circles');
  }
  assert.ok(tl[0].y1 > 0 && tl[1].y1 < 0, 'upper and lower tangents');
  // base plate corner rounded with FILLET
  await type('L', '-80,-100', '230,-100', '230,-60', '');
  await type('F', 'R', '10', '100,-100', '230,-80');
  const fa = ents('arc');
  assert.equal(fa.length, 1, 'fillet arc\n' + hist());
  assert.ok(near(fa[0].r, 10) && near(fa[0].cx, 220) && near(fa[0].cy, -90));
  const base = ents('line').filter((l) => near(l.y1, -100) && near(l.y2, -100))[0];
  assert.ok(base && near(Math.max(base.x1, base.x2), 220), 'bottom edge trimmed to the fillet');
  // a bolt hole, arrayed round the big boss
  await type('C', '0,25', '4');
  await type('-AR', '4,25', '', 'P', '0,0', '6', '', 'Y');
  const holes = ents('circle').filter((c) => near(c.r, 4));
  assert.equal(holes.length, 6, 'six holes\n' + hist());
  for (const h of holes) assert.ok(near(Math.hypot(h.cx, h.cy), 25, 1e-9));
  // dimensions
  await type('-LA', 'S', 'dims', '');
  await type('DRA', '175,0', '200,30');
  await type('DDI', '-40,0', '-70,40');
  const dm = ents('dim');
  assert.deepEqual(dm.map((d) => d.kind), ['radius', 'diameter']);
  assert.ok(near(Math.hypot(dm[0].p2[0] - dm[0].p1[0], dm[0].p2[1] - dm[0].p1[1]), 25, 1e-6));
  // centre lines
  await type('-LA', 'S', 'center', '');
  await type('L', '-60,0', '190,0', '', 'L', '0,-60', '0,60', '');
  const cl = ents('line').filter((l) => l.layer === 'center');
  assert.equal(cl.length, 2);
  const LT = await import('../web/linetype.js');
  assert.ok(LT.effectivePattern(cl[0], L.doc).length > 0, 'centre lines draw dashed (CENTER linetype by layer)');
  L.perf.drawBase();
  // .2dcad round trip: every object back exactly
  const before = JSON.parse(JSON.stringify(L.canonical()));
  const text = await saveAs('part.2dcad', 'twod');
  await reopen('part.2dcad', text);
  const after = JSON.parse(JSON.stringify(L.canonical()));
  assert.deepEqual(after.ents, before.ents, 'objects identical after reopening');
  assert.deepEqual(after.layers, before.layers);
  assert.deepEqual(after.linetypes, before.linetypes);
  assert.deepEqual(errors.filter((e) => !/offline/.test(e)), [], 'no errors');
});

test('editing session: grip stretch, MATCHPROP, Properties edit, UNDO to the start and REDO to the end', async () => {
  await newDrawing();
  L.view.fit([-20, -20, 220, 120]);
  const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => [k, sorted(v[k])])) : v);
  const snap = () => JSON.stringify(sorted(L.canonical()));
  const s0 = snap();
  await type('-LA', 'N', 'red', 'C', '1', 'red', '');
  await type('L', '0,0', '100,0', '');
  await type('C', '150,50', '20');
  await type('REC', '0,40', '60,90');
  await type('-LA', 'S', 'red', '', 'L', '0,100', '80,100', '', '-LA', 'S', '0', '');
  const steps = [snap()];
  // grip stretch: select the first line, drag its end grip to 120,30
  const line = ents('line')[0];
  await click(50, 0);
  assert.ok(L.sel.has(line.id), 'line selected by clicking it');
  await click(100, 0); // on the end grip: starts STRETCH
  await click(120, 30);
  const l2 = L.doc.ents.find((e) => e.id === line.id);
  assert.ok(near(l2.x2, 120) && near(l2.y2, 30) && near(l2.x1, 0), 'end grip stretched\n' + hist());
  L.sel.clear(); L.selChanged(); await tick();
  steps.push(snap());
  // MATCHPROP: the red line's layer onto the circle and the rectangle
  await type('MA', '40,100', '170,50', '60,60', '');
  assert.ok(ents('circle')[0].layer === 'red' && ents('polyline')[0].layer === 'red', 'properties matched\n' + hist());
  steps.push(snap());
  // Properties palette: radius and colour of the circle
  const circ = ents('circle')[0];
  L.sel.clear(); L.sel.add(circ.id); L.selChanged(); await tick();
  const fields = L.props.fields();
  assert.ok(Array.isArray(fields) && fields.length, 'properties listed');
  L.props.edit('radius', 35); await tick();
  L.props.edit('color', 3); await tick();
  const c2 = L.doc.ents.find((e) => e.type === 'circle');
  assert.ok(near(c2.r, 35) && c2.color === 3, `properties edited (${JSON.stringify(fields.map((f) => f.key))})`);
  L.sel.clear(); L.selChanged(); await tick();
  steps.push(snap());
  // undo everything, then redo everything
  let guard = 0;
  while (L.perf.undoDepth && guard++ < 100) await type('U');
  assert.ok(snap() === s0, 'UNDO back to the start ' + diffAt(snap(), s0));
  guard = 0;
  for (;;) { const before = snap(); await type('REDO'); if (snap() === before || guard++ > 100) break; }
  assert.ok(snap() === steps.at(-1), 'REDO to the end ' + diffAt(snap(), steps.at(-1)));
  assert.deepEqual(errors.filter((e) => !/offline/.test(e)), [], 'no errors');
});
