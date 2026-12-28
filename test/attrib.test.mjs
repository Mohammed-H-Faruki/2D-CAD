// node test/attrib.test.mjs — ATTDEF / ATTRIB and the round-7 layer fields survive a DXF round trip,
// in both the R12 (default) and the R2000 writer. Optionally checked with ezdxf (EZDXF_PYTHON).
import { writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { parseDXF, writeDXF, transpToDxf, transpFromDxf } from '../web/dxf.js';

let fails = 0, passes = 0;
const ok = (cond, msg) => { if (cond) passes++; else { fails++; console.error('FAIL:', msg); } };
const near = (a, b, t = 1e-6) => Math.abs(a - b) <= t;

const doc = {
  version: 1, current: '0', ents: [], dimStyle: { textH: 2.5, arrow: 2.5, ext: 1.25, gap: 0.625, dec: 2 },
  layers: [
    { name: '0', color: 7, visible: true, locked: false },
    { name: 'FrozenOn', color: 3, visible: true, locked: false, frozen: true },
    { name: 'FrozenOff', color: 4, visible: false, locked: false, frozen: true },
    { name: 'NoPlot', color: 5, visible: true, locked: true, plot: false, transp: 40, desc: 'Construction lines, not printed' },
    { name: 'Tags', color: 1, visible: true, locked: false },
    { name: 'SITE|Walls', color: 2, visible: true, locked: false, xref: 'SITE' },
  ],
  blocks: {
    Door: {
      base: [0, 0],
      ents: [
        { id: 'b1', type: 'line', layer: '0', color: 256, x1: 0, y1: 0, x2: 10, y2: 0 },
        { id: 'b2', type: 'attdef', layer: '0', color: 256, tag: 'NUMBER', prompt: 'Door number', def: 'D-00', text: 'NUMBER', x: 1, y: 2, h: 2.5, rot: 0 },
        { id: 'b3', type: 'attdef', layer: '0', color: 256, tag: 'MAKER', prompt: 'Maker', def: 'ACME', text: 'MAKER', x: 5, y: -3, h: 1.8, rot: Math.PI / 2, just: 'C', align: 'center', invisible: true, constant: true },
      ],
    },
  },
};
doc.ents.push(
  { id: 'e1', type: 'insert', layer: '0', color: 256, block: 'Door', x: 100, y: 50, sx: 1, sy: 1, rot: 0,
    attribs: [
      { tag: 'NUMBER', value: 'D-12', x: 101, y: 52, h: 2.5, rot: 0, layer: 'Tags', color: 1 },
      { tag: 'MAKER', value: 'ACME', x: 105, y: 47, h: 1.8, rot: Math.PI / 2, just: 'C', align: 'center', invisible: true },
    ] },
  { id: 'e2', type: 'line', layer: 'NoPlot', color: 256, x1: 0, y1: 0, x2: 5, y2: 5, transp: 30 },
  { id: 'e3', type: 'line', layer: 'SITE|Walls', color: 256, x1: 0, y1: 0, x2: 5, y2: 0 },
);

ok(transpFromDxf(transpToDxf(40)) === 40 && transpFromDxf(transpToDxf(0)) === 0 && transpFromDxf(0) === undefined, 'transparency encoding');

const files = [];
for (const version of ['R12', 'R2000']) {
  const txt = writeDXF(doc, version === 'R2000' ? { version: 'R2000' } : undefined);
  const f = `/tmp/lw-attrib-${version}.dxf`; writeFileSync(f, txt); files.push(f);
  ok(/\n\s*ATTDEF\r?\n/.test(txt) && /\n\s*ATTRIB\r?\n/.test(txt) && /\n\s*SEQEND\r?\n/.test(txt), `${version}: ATTDEF, ATTRIB and SEQEND written`);
  ok(!/SITE\|Walls/.test(txt) && /SITE\$0\$Walls/.test(txt), `${version}: dependent layer written in its bound form`);
  const d = parseDXF(txt);
  // attribute definitions
  const blk = d.blocks.Door;
  const defs = blk ? blk.ents.filter((e) => e.type === 'attdef') : [];
  ok(defs.length === 2, `${version}: two attdefs in the block (${defs.length})`);
  const n = defs.find((a) => a.tag === 'NUMBER'), m = defs.find((a) => a.tag === 'MAKER');
  ok(n && n.prompt === 'Door number' && n.def === 'D-00' && n.text === 'NUMBER' && near(n.x, 1) && near(n.y, 2) && near(n.h, 2.5) && !n.invisible && !n.constant,
    `${version}: visible attdef round trip ${JSON.stringify(n)}`);
  ok(m && m.prompt === 'Maker' && m.def === 'ACME' && m.invisible === true && m.constant === true && m.just === 'C' && near(m.x, 5) && near(m.y, -3) && near(m.rot, Math.PI / 2),
    `${version}: invisible constant centred attdef round trip ${JSON.stringify(m)}`);
  ok(blk && blk.ents.some((e) => e.type === 'line'), `${version}: block geometry kept`);
  // attributes on the insert
  const ins = d.ents.find((e) => e.type === 'insert');
  const at = (ins && ins.attribs) || [];
  ok(at.length === 2, `${version}: two attribs on the insert (${at.length})`);
  const a0 = at.find((a) => a.tag === 'NUMBER'), a1 = at.find((a) => a.tag === 'MAKER');
  ok(a0 && a0.value === 'D-12' && near(a0.x, 101) && near(a0.y, 52) && near(a0.h, 2.5) && a0.layer === 'Tags' && a0.color === 1 && !a0.invisible,
    `${version}: attrib value, place, layer and colour ${JSON.stringify(a0)}`);
  ok(a1 && a1.value === 'ACME' && a1.invisible === true && a1.just === 'C' && near(a1.x, 105) && near(a1.y, 47) && near(a1.rot, Math.PI / 2),
    `${version}: invisible centred attrib kept ${JSON.stringify(a1)}`);
  ok(!d.ents.some((e) => e.type === 'text'), `${version}: attributes are not turned into loose text`);
  // layers
  const L = (nm) => d.layers.find((l) => l.name === nm);
  ok(L('FrozenOn') && L('FrozenOn').frozen === true && L('FrozenOn').visible === true, `${version}: frozen-but-on layer ${JSON.stringify(L('FrozenOn'))}`);
  ok(L('FrozenOff') && L('FrozenOff').frozen === true && L('FrozenOff').visible === false, `${version}: frozen and off layer`);
  const np = L('NoPlot');
  ok(np && np.plot === false && np.transp === 40 && np.desc === 'Construction lines, not printed' && np.locked, `${version}: plot / transparency / description ${JSON.stringify(np)}`);
  ok(L('Tags') && L('Tags').plot === undefined && L('Tags').transp === undefined, `${version}: ordinary layer has no extras`);
  ok(L('SITE$0$Walls') && d.ents.some((e) => e.layer === 'SITE$0$Walls'), `${version}: bound dependent layer read back`);
  const tl = d.ents.find((e) => e.type === 'line' && e.layer === 'NoPlot');
  ok(tl && tl.transp === 30, `${version}: entity transparency ${tl && tl.transp}`);
}

// an externally referenced block (70 & 4) is listed as an unloaded xref with its path
const xr = ['  0', 'SECTION', '  2', 'BLOCKS', '  0', 'BLOCK', '  8', '0', '  2', 'SITE', ' 70', '4', ' 10', '0.0', ' 20', '0.0', '  3', 'SITE', '  1', 'C:\\plans\\site.dwg',
  '  0', 'ENDBLK', '  8', '0', '  0', 'ENDSEC', '  0', 'EOF'].join('\r\n');
const dx = parseDXF(xr);
ok(dx.blocks.SITE && dx.blocks.SITE.xref && dx.blocks.SITE.xref.path === 'C:\\plans\\site.dwg' && dx.blocks.SITE.ents.length === 0, 'xref block read with its path');

// optional: ezdxf reads the attributes back from both files
try {
  const py = process.env.EZDXF_PYTHON || 'python3';
  const out = execSync(`${py} -I -c "
import sys
from ezdxf import recover
for f in sys.argv[1:]:
    doc, aud = recover.readfile(f)
    ins = doc.modelspace().query('INSERT')[0]
    defs = [e for e in doc.blocks.get('Door') if e.dxftype() == 'ATTDEF']
    print(doc.dxfversion, len(aud.errors), ','.join(a.dxf.tag + '=' + a.dxf.text for a in ins.attribs), ','.join(d.dxf.tag for d in defs))
" ${files.join(' ')}`, { stdio: 'pipe' }).toString().trim().split('\n');
  ok(out.length === 2 && out.every((l) => / 0 NUMBER=D-12,MAKER=ACME NUMBER,MAKER$/.test(l)), 'ezdxf reads attributes: ' + out.join(' | '));
} catch (e) { if (!/No module named/.test(String(e.stderr))) ok(false, 'ezdxf check failed ' + e.stderr); }

console.log(`attrib: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
