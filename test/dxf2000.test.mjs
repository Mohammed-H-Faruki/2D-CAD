// node test/dxf2000.test.mjs — R2000 (AC1015) DXF writer: structure and round trip through parseDXF.
import { writeFileSync } from 'node:fs';
import { parseDXF, writeDXF } from '../web/dxf.js';
import { sampleDoc } from './sample2000.mjs';

let fails = 0, passes = 0;
const ok = (cond, msg) => { if (cond) passes++; else { fails++; console.error('FAIL:', msg); } };
const near = (a, b, t = 1e-6) => Math.abs(a - b) <= t;

const doc = sampleDoc();
const dxf = writeDXF(doc, { version: 'R2000' });
writeFileSync('/tmp/lw-test-2000.dxf', dxf);
ok(writeDXF(doc).includes('AC1009'), 'default stays R12');
ok(dxf.includes('AC1015') && dxf.trim().endsWith('EOF'), 'AC1015 header and EOF');
for (const t of ['VPORT', 'LTYPE', 'LAYER', 'STYLE', 'VIEW', 'UCS', 'APPID', 'DIMSTYLE', 'BLOCK_RECORD'])
  ok(new RegExp(`TABLE\\r\\n *2\\r\\n${t}\\r\\n`).test(dxf), 'table ' + t);
for (const s of ['HEADER', 'CLASSES', 'TABLES', 'BLOCKS', 'ENTITIES', 'OBJECTS']) ok(dxf.includes(`SECTION\r\n  2\r\n${s}\r\n`), 'section ' + s);
for (const t of ['LWPOLYLINE', 'HATCH', 'MTEXT', 'DIMENSION', 'LAYOUT', 'ACDBPLACEHOLDER', 'MLINESTYLE', 'VIEWPORT'])
  ok(dxf.includes(`  0\r\n${t}\r\n`), 'record ' + t);
ok(!dxf.includes('  0\r\nPOLYLINE\r\n'), 'no old-style POLYLINE');
ok(dxf.includes('Walls & Doors'), 'R2000 keeps spaces and & in names');
ok(dxf.includes('*Paper_Space0'), 'second layout has its own paper space block');
// every handle is unique and below $HANDSEED
const pairs = dxf.split('\r\n');
const hs = [];
for (let i = 0; i + 1 < pairs.length; i += 2) { const c = +pairs[i]; if (c === 5 || c === 105) hs.push(parseInt(pairs[i + 1], 16)); }
const seed = parseInt(/\$HANDSEED\r\n *5\r\n([0-9A-F]+)/.exec(dxf)[1], 16);
ok(new Set(hs).size === hs.length, 'unique handles');
ok(hs.filter(h => h !== seed).every(h => h < seed), 'handles below $HANDSEED');
// every 330 owner points at a handle that exists (or 0)
const hset = new Set(hs);
let badOwner = 0;
for (let i = 0; i + 1 < pairs.length; i += 2) if (+pairs[i] === 330 && pairs[i + 1] !== '0' && !hset.has(parseInt(pairs[i + 1], 16))) badOwner++;
ok(badOwner === 0, 'all owners exist: ' + badOwner);

// ---- round trip
const back = parseDXF(dxf);
const of = t => back.ents.filter(e => e.type === t);
ok(of('line').length === 1 && of('circle').length === 1 && of('arc').length === 1, 'line/circle/arc');
ok(of('polyline').length === 2, 'polylines ' + of('polyline').length);
ok(of('text').length === 1 && of('mtext').length === 1, 'text + mtext');
ok(of('hatch').length === 3, 'hatches ' + of('hatch').length);
ok(of('dim').length === 4, 'dims ' + of('dim').length);
ok(of('mleader').length === 1, 'mleader via block + xdata');
ok(of('insert').length === 1 && back.blocks['Chair 1'], 'insert + block');
ok(!Object.keys(back.blocks).some(n => n.startsWith('*')), 'anonymous blocks dropped');
const L = of('line')[0];
ok(L.lw === 70 && near(L.ltscale, 0.5) && L.ltype === 'CENTER', 'lineweight / ltscale / ltype native: ' + JSON.stringify([L.lw, L.ltscale, L.ltype]));
ok(of('polyline').find(p => p.closed).lw === 30, 'polyline lw');
const wl = back.layers.find(l => l.name === 'Walls & Doors');
ok(wl && wl.locked && wl.color === 1 && (wl.lw === 50 || wl.lineweight === 0.5) && wl.ltype === 'DASHED', 'layer props ' + JSON.stringify(wl));
ok(back.layers.find(l => l.name === 'hidden').visible === false, 'hidden layer');
const arc = of('arc')[0];
ok(near(arc.a1, 5.5) && near(arc.a2, 0.5), 'wrapping arc');
const sol = of('hatch').find(h => h.pattern === 'SOLID');
ok(sol && sol.loops[0].length === 4 && sol.color === 3, 'solid hatch');
const a31 = of('hatch').find(h => h.pattern === 'ANSI31');
ok(a31 && near(a31.scale, 2) && near(a31.angle, Math.PI / 6) && a31.style === 'outer' && a31.loops.length === 2, 'ANSI31 scale/angle/style/islands');
const my = of('hatch').find(h => h.pattern === 'MYPAT');
ok(my && my.patdef && my.patdef.length === 1 && near(my.patdef[0].a, 30) && near(my.patdef[0].d[1], 4) && near(my.patdef[0].dash[0], 3), 'custom pattern lines ' + JSON.stringify(my && my.patdef));
const mt = of('mtext')[0];
ok(mt && /Line one/.test(mt.text) && near(mt.w, 40) && mt.color === 4, 'mtext ' + JSON.stringify(mt && mt.text));
const kinds = of('dim').map(d => d.kind).sort().join(',');
ok(kinds === 'aligned,diameter,linear,radius', 'dim kinds ' + kinds);
ok(of('dim').find(d => d.kind === 'aligned').style === 'Arch', 'dim style kept');
ok(back.dimStyles && back.dimStyles.Arch && back.dimStyles.Arch.unit === 'architectural' && back.dimStyles.Arch.arrowType === 'open', 'dim style unit/arrow ' + JSON.stringify(back.dimStyles && back.dimStyles.Arch));
const ins = of('insert')[0];
ok(near(ins.x, 80) && near(ins.sx, 2) && near(ins.rot, Math.PI / 4), 'insert placement');
ok(back.layouts && back.layouts.length === 2, 'two layouts ' + (back.layouts || []).length);
if (back.layouts && back.layouts.length === 2) {
  const [A, B] = back.layouts;
  ok(A.name === 'Sheet A' && A.paper.size === 'A3' && A.paper.landscape, 'layout A paper ' + JSON.stringify(A.paper));
  ok(A.ents.length === 1 && A.ents[0].type === 'text', 'layout A ents');
  ok(A.viewports.length === 1 && near(A.viewports[0].scale, 0.5) && A.viewports[0].locked && A.viewports[0].frozenLayers.includes('hidden'), 'viewport ' + JSON.stringify(A.viewports[0]));
  ok(B.name === 'Sheet B' && B.paper.size === 'A4' && B.ents.length === 1, 'layout B');
}
ok(back.current === 'Walls & Doors', 'current layer');
ok(near(back.ltscale, 2), 'ltscale');

// empty drawing still makes a complete file
const empty = writeDXF({ version: 1, layers: [{ name: '0', color: 7 }], current: '0', blocks: {}, ents: [] }, { version: 'R2000' });
ok(empty.includes('*Model_Space') && empty.includes('*Paper_Space') && parseDXF(empty).ents.length === 0, 'empty drawing');

console.log(`dxf2000: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
