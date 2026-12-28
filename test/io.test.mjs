// node test/io.test.mjs  — DXF round-trip, DXF import edge cases, SVG and PDF export checks.
import { writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { parseDXF, writeDXF } from '../web/dxf.js';
import { toSVG, toPDF } from '../web/export.js';
import { mtextPlain } from '../web/annot.js';

let fails = 0, passes = 0;
const tools = [];
const ok = (cond, msg) => { if (cond) passes++; else { fails++; console.error('FAIL:', msg); } };
const near = (a, b, t = 1e-6) => Math.abs(a - b) <= t;
const id = (() => { let n = 0; return () => 't' + (++n); })();

const doc = {
  version: 1,
  layers: [{ name: '0', color: 7, visible: true, locked: false },
           { name: 'Walls & Doors', color: 1, visible: true, locked: true },
           { name: 'hidden', color: 3, visible: false, locked: false }],
  current: '0',
  blocks: { 'Chair 1': { base: [0, 0], ents: [
    { id: id(), type: 'circle', layer: '0', color: 256, cx: 0, cy: 0, r: 5 },
    { id: id(), type: 'line', layer: '0', color: 256, x1: -5, y1: 0, x2: 5, y2: 0 }] } },
  ents: [
    { id: id(), type: 'line', layer: '0', color: 256, x1: 0, y1: 0, x2: 100, y2: 0 },
    { id: id(), type: 'circle', layer: 'Walls & Doors', color: 5, cx: 50, cy: 50, r: 20 },
    { id: id(), type: 'arc', layer: '0', color: 256, cx: 0, cy: 50, r: 10, a1: 0, a2: Math.PI / 2 },
    { id: id(), type: 'arc', layer: '0', color: 2, cx: 20, cy: 80, r: 8, a1: 5.5, a2: 0.5 },
    { id: id(), type: 'polyline', layer: '0', color: 256, pts: [[0, 0], [10, 0], [10, 10], [0, 10]], closed: true },
    { id: id(), type: 'polyline', layer: 'hidden', color: 256, pts: [[0, 0], [30, 30], [60, 0]], closed: false },
    { id: id(), type: 'text', layer: '0', color: 256, x: 10, y: 90, h: 3.5, rot: Math.PI / 6, text: 'Hello (world) 45°', align: 'center' },
    { id: id(), type: 'text', layer: '0', color: 256, x: 90, y: 90, h: 2.5, rot: 0, text: 'Right', align: 'right' },
    { id: id(), type: 'insert', layer: '0', color: 6, block: 'Chair 1', x: 80, y: 40, sx: 1, sy: 1, rot: Math.PI / 4 },
    { id: id(), type: 'dim', layer: '0', color: 256, kind: 'linear', p1: [0, 0], p2: [100, 0], p3: [50, -15] },
    { id: id(), type: 'dim', layer: '0', color: 256, kind: 'radius', p1: [50, 50], p2: [70, 50], p3: [80, 55] }
  ],
  dimStyle: { textH: 2.5, arrow: 2.5, ext: 1.25, gap: 0.625, dec: 2 }
};

// ---- DXF round trip
const dxf = writeDXF(doc);
writeFileSync('/tmp/lw-test.dxf', dxf);
ok(dxf.includes('AC1009') && dxf.trim().endsWith('EOF'), 'header/EOF');
ok(dxf.includes('*MODEL_SPACE') && dxf.includes('*PAPER_SPACE'), 'model/paper space blocks');
ok(!/\n *8\r\nWalls & Doors/.test(dxf) && dxf.includes('Walls___Doors'), 'layer name sanitised');
ok(/LAYER\r\n *2\r\nhidden\r\n *70\r\n0\r\n *62\r\n-3/.test(dxf), 'hidden layer negative colour');
ok(/\n *70\r\n4\r\n *62\r\n1\r\n/.test(dxf), 'locked flag');
const back = parseDXF(dxf);
const count = (d, t) => d.ents.filter(e => e.type === t).length;
ok(count(back, 'line') === 1, 'lines: ' + count(back, 'line'));
ok(count(back, 'circle') === 1, 'circle');
ok(count(back, 'arc') === 2, 'arcs');
ok(count(back, 'insert') === 1, 'insert');
ok(count(back, 'text') === 2, 'texts: ' + count(back, 'text'));
ok(count(back, 'polyline') === 2, 'polylines: ' + count(back, 'polyline'));
ok(count(back, 'dim') === 2, 'dims come back as dims: ' + count(back, 'dim'));
ok(!Object.keys(back.blocks).some(n => n.startsWith('*D')), 'dim blocks not kept after import');
const arc2 = back.ents.filter(e => e.type === 'arc')[1];
ok(near(arc2.a1, 5.5, 1e-6) && near(arc2.a2, 0.5, 1e-6) && arc2.color === 2, 'wrapping arc angles');
const circ = back.ents.find(e => e.type === 'circle');
ok(near(circ.cx, 50) && near(circ.r, 20) && circ.color === 5 && circ.layer === 'Walls___Doors', 'circle geometry/colour/layer');
const sq = back.ents.find(e => e.type === 'polyline' && e.closed && e.pts.length === 4);
ok(sq && near(sq.pts[2][0], 10) && near(sq.pts[2][1], 10), 'closed polyline');
const t1 = back.ents.find(e => e.type === 'text' && e.text.startsWith('Hello'));
ok(t1 && t1.text === 'Hello (world) 45°' && t1.align === 'center' && near(t1.rot, Math.PI / 6) && near(t1.x, 10), 'text props: ' + JSON.stringify(t1));
ok(back.ents.find(e => e.type === 'text' && e.text === 'Right').align === 'right', 'right align');
const ins = back.ents.find(e => e.type === 'insert');
ok(ins.block === 'Chair_1' && back.blocks.Chair_1 && back.blocks.Chair_1.ents.length === 2 && near(ins.rot, Math.PI / 4), 'block + insert');
ok(!back.blocks['*MODEL_SPACE'] && !back.blocks['*Model_Space'], 'model space block skipped');
const hl = back.layers.find(l => l.name === 'hidden');
ok(hl && hl.visible === false && hl.color === 3, 'hidden layer');
ok(back.layers.find(l => l.name === 'Walls___Doors').locked === true, 'locked layer');
ok(back.ents.every(e => typeof e.id === 'string' && e.id), 'ids assigned');
ok(/\n *0\r\nDIMENSION\r\n/.test(dxf) && /\n *2\r\n\*D1\r\n/.test(dxf) && dxf.includes('DEFPOINTS'), 'DIMENSION entity + *D block + DEFPOINTS written');

// ---- DXF import edge cases (R2000-style, CRLF, LWPOLYLINE bulge, paper space, MTEXT, DIMENSION block, frozen layer, junk section)
const g = (...a) => { const o = []; for (let i = 0; i < a.length; i += 2) o.push('  ' + a[i], a[i + 1]); return o; };
const src = [
  ...g(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1015', 9, '$CLAYER', 8, 'A'), ...g(0, 'ENDSEC'),
  ...g(0, 'SECTION', 2, 'CLASSES', 0, 'CLASS', 1, 'X'), ...g(0, 'ENDSEC'),
  ...g(0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', 70, 2,
       0, 'LAYER', 2, 'A', 70, 1, 62, 4, 0, 'LAYER', 2, 'B', 70, 0, 62, -2, 0, 'ENDTAB'), ...g(0, 'ENDSEC'),
  ...g(0, 'SECTION', 2, 'BLOCKS',
       0, 'BLOCK', 8, '0', 2, '*Model_Space', 70, 0, 10, 0, 20, 0, 0, 'ENDBLK',
       0, 'BLOCK', 8, '0', 2, '*D1', 70, 1, 10, 0, 20, 0,
         0, 'LINE', 8, '0', 10, 0, 20, 0, 11, 5, 21, 0, 0, 'ENDBLK'), ...g(0, 'ENDSEC'),
  ...g(0, 'SECTION', 2, 'ENTITIES',
       0, 'LWPOLYLINE', 8, 'A', 90, 3, 70, 0, 10, 0, 20, 0, 42, 1, 10, 10, 20, 0, 10, 10, 20, 10,
       0, 'LINE', 8, 'P', 67, 1, 10, 0, 20, 0, 11, 1, 21, 1,
       0, 'MTEXT', 8, 'A', 10, 5, 20, 5, 40, 2, 71, 7, 1, '{\\fArial|b0;Line one}\\PLine two',
       0, 'DIMENSION', 8, 'A', 2, '*D1', 10, 0, 20, 0, 70, 0,
       0, 'POINT', 8, 'A', 10, 1, 20, 1,
       0, 'ELLIPSE', 8, 'A', 10, 0, 20, 0, 11, 10, 21, 0, 40, 0.5, 41, 0, 42, 6.283185307179586,
       0, 'ARC', 8, 'A', 10, 0, 20, 0, 40, 5, 50, 0, 51, 90, 230, -1), ...g(0, 'ENDSEC'),
  '  0', 'EOF'].join('\r\n');
const d2 = parseDXF(src);
ok(d2.layers[0].name === 'A' || d2.layers.some(l => l.name === '0'), 'layer 0 added');
{ const la = d2.layers.find(l => l.name === 'A'); ok(la.frozen === true && la.visible === true, 'frozen layer stays on (freeze and on/off are separate)'); }
ok(d2.layers.find(l => l.name === 'B').visible === false && d2.layers.find(l => l.name === 'B').color === 2, 'negative colour -> off');
ok(d2.current === 'A', '$CLAYER');
const lw = d2.ents.find(e => e.type === 'polyline' && !e.closed && e.pts.some(p => p[2]));
ok(lw && lw.pts.some(p => p[2] === 1), 'bulge kept on its vertex (true arc segment): ' + (lw && JSON.stringify(lw.pts)));
// semicircle from (0,0) to (10,0) with bulge 1 (CCW) dips below the chord: midpoint (5,-5)
ok(lw && snapPoints(lw).mid.some(p => near(p[0], 5, 1e-6) && near(p[1], -5, 1e-6)), 'bulge arc midpoint');
ok(!d2.ents.some(e => e.layer === 'P'), 'paper space skipped');
// MTEXT is kept as multiline text (formatting codes intact); its plain lines read as before
const mt = d2.ents.filter(e => e.type === 'mtext').flatMap(e => mtextPlain(e.text).split('\n'));
ok(mt.length === 2 && mt[0] === 'Line one' && mt[1] === 'Line two', 'mtext lines: ' + JSON.stringify(mt));
ok(d2.blocks['*D1'] && d2.ents.some(e => e.type === 'insert' && e.block === '*D1'), 'dimension -> anonymous block insert');
const el = d2.ents.find(e => e.type === 'ellipse');
ok(el && near(bbox(el)[3], 5, 0.05), 'true ellipse read');
const oa = d2.ents.find(e => e.type === 'arc');
ok(oa && near(oa.cx, 0) && near(oa.a1, Math.PI / 2) && near(oa.a2, Math.PI), 'OCS -Z arc mirrored');
ok(d2.ents.some(e => e.type === 'point' && near(e.x, 1) && near(e.y, 1)), 'POINT read as a point object');
// DXF with LF only and leading spaces/garbage blank lines
const d3 = parseDXF('0\nSECTION\n2\nENTITIES\n0\nCIRCLE\n8\n0\n10\n1\n20\n2\n40\n3\n0\nENDSEC\n0\nEOF\n\n');
ok(d3.ents.length === 1 && d3.ents[0].r === 3 && d3.layers[0].name === '0', 'minimal LF DXF without tables');

// ---- real DIMENSION round trip (each dim → DIMENSION + its own *D block → back to the same dim)
import { dimGeometry, measure, snapPoints, bbox } from '../web/geom.js';
const dimDoc = {
  version: 1, current: '0', dimStyle: { textH: 2.5, arrow: 2.5, ext: 1.25, gap: 0.625, dec: 2 },
  layers: [{ name: '0', color: 7, visible: true, locked: false }, { name: 'Dims', color: 2, visible: true, locked: false },
           { name: 'Frozen one', color: 4, visible: false, locked: false, frozen: true },
           { name: 'OffLocked', color: 5, visible: false, locked: true }],
  blocks: { 'Det A': { base: [0, 0], ents: [{ id: id(), type: 'dim', layer: '0', color: 256, kind: 'aligned', p1: [0, 0], p2: [3, 4], p3: [-2, 3] }] },
            'Det_A': { base: [1, 1], ents: [{ id: id(), type: 'line', layer: '0', color: 256, x1: 0, y1: 0, x2: 1, y2: 1 }] } },
  ents: [
    { id: id(), type: 'dim', layer: 'Dims', color: 256, kind: 'linear', p1: [0, 0], p2: [100, 20], p3: [30, -15] },
    { id: id(), type: 'dim', layer: 'Dims', color: 3, kind: 'linear', p1: [0, 0], p2: [40, 60], p3: [80, 10], text: '<> mm' },
    { id: id(), type: 'dim', layer: 'Dims', color: 256, kind: 'linear', p1: [5, 0], p2: [5, 30], p3: [-10, 7] },
    { id: id(), type: 'dim', layer: 'Dims', color: 256, kind: 'aligned', p1: [10, 10], p2: [40, 50], p3: [0, 40], text: 'GAP' },
    { id: id(), type: 'dim', layer: 'Dims', color: 256, kind: 'radius', p1: [50, 50], p2: [60, 60], p3: [70, 75] },
    { id: id(), type: 'dim', layer: 'Dims', color: 256, kind: 'diameter', p1: [-50, 50], p2: [-40, 50], p3: [-20, 52], text: '' },
    { id: id(), type: 'insert', layer: '0', color: 256, block: 'Det A', x: 200, y: 0, sx: 1, sy: 1, rot: 0 },
    { id: id(), type: 'insert', layer: '0', color: 256, block: 'Det_A', x: 210, y: 0, sx: 1, sy: 1, rot: 0 }
  ]
};
const dimDxf = writeDXF(dimDoc);
writeFileSync('/tmp/lw-dims.dxf', dimDxf);
ok(writeDXF(dimDoc) === dimDxf, 'writer is deterministic');
ok((dimDxf.match(/\n *0\r\nDIMENSION\r\n/g) || []).length === 7, 'seven DIMENSION entities');
ok((dimDxf.match(/\n *0\r\nPOINT\r\n *8\r\nDEFPOINTS\r\n/g) || []).length === 5 * 3 + 2 * 2, 'defpoints on DEFPOINTS layer');
ok(/DIMENSION\r\n *8\r\nDims\r\n *2\r\n\*D\d+\r\n *3\r\nSTANDARD\r\n(?:.*\r\n){12} *70\r\n32\r\n/.test(dimDxf), 'linear dim: block name, style, type 0|32');
ok(/ *1\r\n<> mm\r\n/.test(dimDxf) && / *1\r\n \r\n/.test(dimDxf), 'text override and suppression written');
const dimBack = parseDXF(dimDxf);
const dimsA = dimDoc.ents.filter(e => e.type === 'dim'), dimsB = dimBack.ents.filter(e => e.type === 'dim');
ok(dimsB.length === dimsA.length, 'dim count ' + dimsB.length);
const geomEq = (a, b) => {
  const ga = dimGeometry(a, dimDoc), gb = dimGeometry(b, dimBack);
  if (ga.lines.length !== gb.lines.length || ga.arrows.length !== gb.arrows.length) return false;
  for (let k = 0; k < ga.lines.length; k++) for (let j = 0; j < 4; j++) if (!near(ga.lines[k][j], gb.lines[k][j], 1e-6)) return false;
  return ga.text.text === gb.text.text && near(ga.text.x, gb.text.x, 1e-6) && near(ga.text.y, gb.text.y, 1e-6) && near(ga.text.rot, gb.text.rot, 1e-9);
};
dimsA.forEach((a, k) => {
  const b = dimsB[k];
  ok(b && b.kind === a.kind && b.layer === a.layer && b.color === a.color && near(measure(a), measure(b), 1e-9) && b.text === a.text && geomEq(a, b),
     `dim ${k} (${a.kind}) round trip: ` + JSON.stringify(b));
});
const blkDim = dimBack.blocks.Det_A && dimBack.blocks.Det_A.ents[0];
ok(blkDim && blkDim.type === 'dim' && blkDim.kind === 'aligned' && near(measure(blkDim), 5), 'dim inside a block round trip');
ok(dimBack.blocks.Det_A_1 && dimBack.blocks.Det_A_1.ents[0].type === 'line', 'colliding sanitised block names kept apart');
const insB = dimBack.ents.filter(e => e.type === 'insert');
ok(insB.length === 2 && insB[0].block === 'Det_A' && insB[1].block === 'Det_A_1', 'inserts still match their blocks');
ok(!Object.keys(dimBack.blocks).some(n => n.startsWith('*')), 'no anonymous dim blocks left in doc');
const fz = dimBack.layers.find(l => l.name === 'Frozen_one'), ol = dimBack.layers.find(l => l.name === 'OffLocked');
ok(fz && fz.frozen === true && fz.visible === false && fz.color === 4, 'frozen layer round trip');
ok(ol && !ol.frozen && ol.visible === false && ol.locked === true && ol.color === 5, 'off + locked layer round trip');
ok(dimBack.layers.some(l => l.name === 'DEFPOINTS'), 'DEFPOINTS layer created');

// ---- R2000-style (AC1015) file: true colour, LWPOLYLINE bulges, formatted MTEXT, attributes, nested blocks, every DIMENSION type
const r2k = [
  ...g(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1015', 9, '$INSUNITS', 70, 4), ...g(0, 'ENDSEC'),
  ...g(0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', 5, '2', 100, 'AcDbSymbolTable', 70, 3,
       0, 'LAYER', 5, '10', 100, 'AcDbSymbolTableRecord', 100, 'AcDbLayerTableRecord', 2, '0', 70, 0, 62, 7, 6, 'Continuous',
       0, 'LAYER', 5, '11', 100, 'AcDbSymbolTableRecord', 100, 'AcDbLayerTableRecord', 2, 'Wall Lines', 70, 4, 62, 1, 420, 0x00ff00, 6, 'Continuous', 370, 50,
       0, 'LAYER', 5, '12', 100, 'AcDbSymbolTableRecord', 100, 'AcDbLayerTableRecord', 2, 'Defpoints', 70, 0, 62, 7, 6, 'Continuous',
       0, 'ENDTAB'), ...g(0, 'ENDSEC'),
  ...g(0, 'SECTION', 2, 'BLOCKS',
       0, 'BLOCK', 5, '20', 8, '0', 2, 'Bolt Head', 70, 0, 10, 0, 20, 0, 30, 0, 3, 'Bolt Head',
         0, 'CIRCLE', 8, '0', 62, 0, 10, 0, 20, 0, 40, 2, 0, 'ENDBLK',
       0, 'BLOCK', 5, '21', 8, '0', 2, 'Plate', 70, 2, 10, 0, 20, 0, 30, 0, 3, 'Plate',
         0, 'LWPOLYLINE', 8, '0', 90, 4, 70, 1, 10, 0, 20, 0, 10, 20, 20, 0, 42, 0.4142, 10, 20, 20, 10, 10, 0, 20, 10,
         0, 'INSERT', 8, '0', 2, 'Bolt Head', 10, 5, 20, 5,
         0, 'INSERT', 8, '0', 2, 'Bolt Head', 10, 15, 20, 5,
         0, 'ATTDEF', 8, '0', 10, 0, 20, -3, 40, 2, 1, 'TAG?', 3, 'Tag', 2, 'TAG', 70, 0,
       0, 'ENDBLK'),
  ...g(0, 'BLOCK', 8, '0', 2, '*D7', 70, 1, 10, 0, 20, 0, 0, 'LINE', 8, '0', 10, 0, 20, 0, 11, 9, 21, 9, 0, 'ENDBLK'),
  ...g(0, 'BLOCK', 8, '0', 2, '*D8', 70, 1, 10, 0, 20, 0, 0, 'ARC', 8, '0', 10, 0, 20, 0, 40, 9, 50, 0, 51, 45, 0, 'ENDBLK'),
  ...g(0, 'ENDSEC'),
  ...g(0, 'SECTION', 2, 'ENTITIES',
       0, 'LWPOLYLINE', 5, '30', 100, 'AcDbEntity', 8, 'Wall Lines', 420, 0xff8000, 100, 'AcDbPolyline', 90, 3, 70, 0, 43, 0,
          10, 0, 20, 0, 42, -0.5, 10, 10, 20, 0, 42, 1, 10, 20, 20, 0),
       ...g(0, 'MTEXT', 5, '31', 100, 'AcDbEntity', 8, 'Wall Lines', 100, 'AcDbMText', 10, 0, 20, 50, 40, 2.5, 71, 1, 72, 5,
          3, '{\\fArial|b1|i0|c0|p34;Bold title}\\P\\H2.5x;Second \\C1;line\\Pthird {\\Lunder',
          1, 'lined} \\S1/2; end'),
       ...g(0, 'INSERT', 5, '32', 8, '0', 66, 1, 2, 'Plate', 10, 100, 20, 100, 41, 2, 42, 2, 50, 30),
       ...g(0, 'ATTRIB', 8, '0', 10, 100, 20, 94, 40, 2, 1, 'P-01', 2, 'TAG', 70, 0),
       ...g(0, 'ATTRIB', 8, '0', 10, 100, 20, 90, 40, 2, 1, 'secret', 2, 'HID', 70, 1),
       ...g(0, 'SEQEND', 8, '0'),
       // rotated 0, rotated 90, rotated 30, aligned, angular (block), diameter, radius, ordinate (block), 3-point angular without block
       ...g(0, 'DIMENSION', 8, '0', 420, 0x0000ff, 2, '*D1', 10, 50, 20, -10, 11, 25, 21, -8, 70, 32, 1, '', 13, 0, 23, 0, 14, 50, 24, 5, 50, 0),
       ...g(0, 'DIMENSION', 8, '0', 2, '*D2', 10, 70, 20, 40, 11, 72, 21, 20, 70, 160, 1, '<>', 13, 50, 23, 0, 14, 55, 24, 40, 50, 90),
       ...g(0, 'DIMENSION', 8, '0', 2, '*D3', 10, 0, 20, 10, 70, 32, 13, 0, 23, 0, 14, 10, 24, 10, 50, 30),
       ...g(0, 'DIMENSION', 8, '0', 2, '*D4', 10, -5, 20, 5, 70, 33, 1, '{\\fArial|b0;Ø<>\\PTYP}', 13, 0, 23, 0, 14, 10, 24, 10),
       ...g(0, 'DIMENSION', 8, '0', 2, '*D7', 10, 0, 20, 0, 70, 34, 13, 0, 23, 0, 14, 9, 24, 9, 15, 0, 25, 0, 16, 5, 26, 5),
       ...g(0, 'DIMENSION', 8, '0', 2, '*D5', 10, 110, 20, 50, 11, 130, 21, 50, 70, 35, 15, 90, 25, 50, 40, 0),
       ...g(0, 'DIMENSION', 8, '0', 2, '*D6', 10, 100, 20, 100, 11, 120, 21, 110, 70, 36, 1, 'R<> TYP', 15, 108, 24, 106, 25, 106, 40, 0),
       ...g(0, 'DIMENSION', 8, '0', 2, '*D8', 10, 0, 20, 0, 70, 102, 13, 5, 23, 5, 14, 9, 24, 5),
       ...g(0, 'DIMENSION', 8, '0', 10, 0, 20, 0, 70, 37, 13, 0, 23, 0, 14, 1, 24, 0, 15, 0, 25, 1),
       ...g(0, 'ARC_DIMENSION', 8, '0', 2, '*D7', 10, 0, 20, 0, 70, 37),
       ...g(0, 'HATCH', 8, '0', 2, 'SOLID', 70, 1, 91, 0),
  ...g(0, 'ENDSEC'),
  ...g(0, 'SECTION', 2, 'OBJECTS', 0, 'DICTIONARY', 5, 'C', 3, 'ACAD_GROUP', 350, 'D'), ...g(0, 'ENDSEC'),
  '  0', 'EOF'].join('\r\n');
let d4 = null;
try { d4 = parseDXF(r2k); } catch (e) { console.error(e); }
ok(d4, 'R2000 file loads without throwing');
if (d4) {
  const wl = d4.layers.find(l => l.name === 'Wall Lines');
  ok(wl && wl.color === 3 && wl.locked && wl.lineweight === 0.5, 'layer true colour -> ACI 3, locked, lineweight: ' + JSON.stringify(wl));
  const lwp = d4.ents.find(e => e.type === 'polyline');
  ok(lwp && lwp.color === 30 && lwp.pts.some(p => p[2]) && near(lwp.pts[lwp.pts.length - 1][0], 20), 'LWPOLYLINE bulges + true colour orange -> ACI 30: ' + (lwp && lwp.color));
  const mts = d4.ents.filter(e => e.type === 'mtext' && e.layer === 'Wall Lines').flatMap(t => mtextPlain(t.text).split('\n'));
  ok(JSON.stringify(mts) === JSON.stringify(['Bold title', 'Second line', 'third underlined 1/2 end']), 'MTEXT formatting stripped: ' + JSON.stringify(mts));
  ok(d4.blocks['Bolt Head'] && d4.blocks.Plate && d4.blocks.Plate.ents.filter(e => e.type === 'insert').length === 2, 'nested blocks');
  const att = d4.ents.filter(e => e.type === 'insert' && Array.isArray(e.attribs)).flatMap(e => e.attribs);
  const pv = att.find(a => a.value === 'P-01'), sv = att.find(a => a.value === 'secret');
  ok(pv && !pv.invisible && sv && sv.invisible === true && !d4.ents.some(e => e.type === 'text' && e.text === 'P-01'),
     'attributes go onto their insert, invisible ones kept as invisible: ' + JSON.stringify(att));
  const dd = d4.ents.filter(e => e.type === 'dim');
  ok(dd.length === 8 && dd[7].kind === 'angular' && near(measure(dd[7]), Math.PI / 4), 'six DIMENSIONs, the ordinate and the 3-point angular mapped to real dims: ' + dd.length);
  ok(dd[6].kind === 'ordinate' && dd[6].axis === 'x' && near(measure(dd[6]), 5), 'ordinate (type 6, X) read as an ordinate dimension: ' + JSON.stringify(dd[6]));
  const [h, v, rot, al, dia, rad] = dd;
  ok(h && h.kind === 'linear' && near(measure(h), 50) && h.text === undefined && h.color === 5 && near(h.p3[1], -10), 'rotated 0 -> horizontal linear: ' + JSON.stringify(h));
  ok(v && v.kind === 'linear' && near(measure(v), 40) && v.text === undefined && near(v.p3[0], 70), 'rotated 90 (flags 128) -> vertical linear');
  ok(rot && rot.kind === 'aligned' && near(measure(rot), 10 * Math.cos(Math.PI / 6) + 10 * Math.sin(Math.PI / 6), 1e-9), 'rotated 30 -> aligned with the same measured value: ' + (rot && measure(rot)));
  ok(al && al.kind === 'aligned' && near(measure(al), Math.hypot(10, 10)) && al.text === 'Ø<> TYP', 'aligned + formatted override: ' + (al && al.text));
  ok(dia && dia.kind === 'diameter' && near(dia.p1[0], 100) && near(measure(dia), 20) && near(dia.p3[0], 130), 'diameter');
  ok(rad && rad.kind === 'radius' && near(rad.p1[0], 100) && near(measure(rad), 10) && rad.text === 'R<> TYP', 'radius');
  ok(d4.ents.filter(e => e.type === 'insert' && e.block === '*D7').length === 2, 'the degenerate angular and arc-length dims fall back to their blocks');
  ok(d4.blocks['*D7'] && !d4.blocks['*D8'] && !d4.blocks['*D1'] && !d4.blocks['*D6'], 'blocks of mapped dims dropped, fallback blocks kept');
  ok(d4.layers.some(l => l.name === 'Defpoints'), 'Defpoints layer kept');
  // and it writes back out as a clean R12 file
  const again = parseDXF(writeDXF(d4));
  ok(again.ents.filter(e => e.type === 'dim').length === 7 && again.blocks.Bolt_Head && again.blocks.Plate.ents.some(e => e.type === 'insert' && e.block === 'Bolt_Head'), 'R2000 import re-exports to R12 and reloads');
  ok((writeDXF(d4).match(/\n *0\r\nLAYER\r\n *2\r\ndefpoints\r\n/gi) || []).length === 1, 'no duplicate DEFPOINTS layer');
}
// true colour helper edge cases
import { trueColorToAci } from '../web/dxf.js';
ok(trueColorToAci(0xff0000) === 1 && trueColorToAci(0xffffff) === 7 && trueColorToAci(0) === 7 && trueColorToAci(0x808080) === 8, 'trueColorToAci basics');

// ---- optional: validate our R12 output with ezdxf (set EZDXF_PYTHON to a python that has ezdxf)
try {
  const py = process.env.EZDXF_PYTHON || 'python3';
  const out = execSync(`${py} -I -c "
import sys, ezdxf
from ezdxf import recover
for f in sys.argv[1:]:
    doc, aud = recover.readfile(f)
    msp = doc.modelspace()
    dims = msp.query('DIMENSION')
    bad = [d for d in dims if d.dxf.geometry not in doc.blocks]
    print(f, doc.dxfversion, len(aud.errors), len(dims), len(bad), len(doc.blocks))
" /tmp/lw-test.dxf /tmp/lw-dims.dxf`, { stdio: 'pipe' }).toString().trim().split('\n');
  ok(out.length === 2 && out.every(l => / AC1009 0 \d+ 0 /.test(l)), 'ezdxf audit: ' + out.join(' | '));
  tools.push('ezdxf');
} catch (e) { if (!/No module named/.test(String(e.stderr))) ok(false, 'ezdxf check failed ' + e.stderr); }

// ---- SVG
const svg = toSVG(doc, { bg: 'white' });
writeFileSync('/tmp/lw-test.svg', svg);
ok(svg.startsWith('<?xml') && svg.includes('<svg') && svg.trim().endsWith('</svg>'), 'svg envelope');
ok(!svg.includes('#00ff00'), 'hidden layer omitted');
ok(!svg.includes('#e8e8e8') && svg.includes('stroke="#000000"'), 'colour 7 -> black on white');
ok(svg.includes('vector-effect="non-scaling-stroke"'), 'non-scaling strokes');
ok(svg.includes('rotate(-30') && svg.includes('text-anchor="middle"'), 'text rotation/anchor');
ok(svg.includes('Hello (world) 45°'), 'text content');
ok((svg.match(/stroke="none"/g) || []).length >= 3, 'filled arrows/text');
ok(toSVG(doc, { mono: true }).match(/#ff00ff|#0000ff/) === null, 'mono');
ok(toSVG(doc, { bg: '#202020' }).includes('#e8e8e8'), 'dark bg keeps light colour 7');
let xmlOk = false;
try { execSync('python3 -I -c "import sys,xml.dom.minidom as m; m.parse(sys.argv[1])" /tmp/lw-test.svg', { stdio: 'pipe' }); xmlOk = true; } catch (e) { console.error(String(e.stderr)); }
ok(xmlOk, 'svg is well-formed XML');

// ---- PDF
const pdf = toPDF(doc, { paper: 'A4', landscape: true, margin: 10 });
ok(pdf instanceof Uint8Array, 'pdf is Uint8Array');
writeFileSync('/tmp/lw-test.pdf', pdf);
const ptxt = Buffer.from(pdf).toString('latin1');
ok(ptxt.includes('/MediaBox [0 0 842 595]'), 'A4 landscape size');
ok(toPDF(doc, { paper: 'A3' }).length > 0 && Buffer.from(toPDF(doc, { paper: 'A3' })).toString('latin1').includes('[0 0 842 1191]'), 'A3 portrait');
// verify xref offsets ourselves
const sx = +ptxt.match(/startxref\n(\d+)/)[1];
ok(ptxt.slice(sx, sx + 4) === 'xref', 'startxref offset');
const entries = ptxt.slice(sx).split('\n').slice(3, 9).map(l => +l.slice(0, 10));
ok(entries.every((o, i) => ptxt.slice(o).startsWith(`${i + 1} 0 obj`)), 'xref object offsets');
ok(/ c\n/.test(ptxt) && ptxt.includes(' Tm (Hello \\(world\\) 45\\260) Tj'), 'beziers + escaped text');
try { execSync('qpdf --check /tmp/lw-test.pdf', { stdio: 'pipe' }); tools.push('qpdf'); } catch (e) { if (!/not found|ENOENT/.test(String(e.message))) { ok(false, 'qpdf: ' + e.stdout); } }
try {
  const out = execSync('pdftotext /tmp/lw-test.pdf - 2>&1', { stdio: 'pipe' }).toString();
  ok(out.includes('Right') && out.includes('R20.00') && !/Syntax Error|Error/i.test(out), 'pdftotext: ' + out.slice(0, 200));
  tools.push('pdftotext');
} catch (e) { if (!/not found/.test(String(e.message))) ok(false, 'pdftotext failed ' + e.message); }
try {
  const out = execSync(`python3 -I -c "import pypdf,sys; r=pypdf.PdfReader(sys.argv[1], strict=True); p=r.pages[0]; print(len(r.pages), p.mediabox.width, p.mediabox.height); print(p.extract_text())" /tmp/lw-test.pdf`, { stdio: 'pipe' }).toString();
  ok(out.startsWith('1 842 595') && out.includes('Right'), 'pypdf: ' + out.slice(0, 80));
  tools.push('pypdf');
} catch (e) { if (!/No module named/.test(String(e.stderr))) ok(false, 'pypdf failed ' + e.stderr); }

// ---- empty doc doesn't crash
const empty = { version: 1, layers: [{ name: '0', color: 7, visible: true, locked: false }], current: '0', blocks: {}, ents: [] };
ok(parseDXF(writeDXF(empty)).ents.length === 0, 'empty round trip');
ok(toSVG(empty).includes('<svg') && toPDF(empty).length > 300, 'empty exports');

console.log(`${passes} passed, ${fails} failed; PDF checked with: ${tools.join(', ') || 'internal checks only'}`);
process.exit(fails ? 1 : 0);
