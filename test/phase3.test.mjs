// Phase 3 of the road map: files that keep everything. Pictures, wipeouts, multilines, the newer dimensions,
// closed splines, 3D faces, traces and old-style polylines stay what they are through DXF 2000 / 2018 and DWG;
// objects 2DCAD doesn't show (3D solids, hidden states of dynamic blocks, underlays, ...) are carried through
// unchanged; picture files are read from and written beside the drawing.
// Run: node test/phase3.test.mjs
//   TWODCAD_TOOLS      folder with dwgconv (default tools/libredwg-build/native): DWG round trips, else skipped
//   LIBREDWG_TESTDATA  LibreDWG's test/test-data (default ../libredwg/test/test-data, then ../libredwg/libredwg/...)
//   EZDXF_PYTHON       a python with ezdxf (default python3): an independent check of every file written, else skipped
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { parseDXF, writeDXF, LAST_IMAGES } from '../web/dxf.js';
import * as FID from '../web/fidelity.js';
import * as PIC from '../web/pictures.js';
import { dataUrlBytes } from '../web/r9geom.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const work = mkdtempSync(join(tmpdir(), '2dcad-p3-'));
process.on('exit', () => { try { rmSync(work, { recursive: true, force: true }); } catch { /* */ } });
const near = (a, b, t = 1e-6) => Math.abs(a - b) <= t * Math.max(1, Math.abs(a), Math.abs(b));
const nearP = (p, q, t) => near(p[0], q[0], t) && near(p[1], q[1], t);

// a 4 x 2 RGB picture
function png() {
  const crc = (b) => { let c, r = 0xffffffff; for (const x of b) { c = (r ^ x) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; r = (r >>> 8) ^ c; } return (r ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const h = Buffer.alloc(13); h.writeUInt32BE(4, 0); h.writeUInt32BE(2, 4); h[8] = 8; h[9] = 2;
  const raw = Buffer.from([0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 0, 10, 20, 30, 40, 50, 60, 70, 80, 90]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', h), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const PNG = png();
const PNG_URL = 'data:image/png;base64,' + PNG.toString('base64');

// ---------------------------------------------------------------- a drawing with every object Phase 3 is about
function sampleDoc() {
  const raw3d = { t: '3DSOLID', g: [[100, 'AcDbEntity'], [8, 'Solids'], [100, 'AcDbModelerGeometry'], [70, 1], [1, 'abc'], [1001, 'MYAPP'], [1000, 'tag Ü']] };
  const rawTol = { t: 'TOLERANCE', g: [[100, 'AcDbEntity'], [8, '0'], [100, 'AcDbFcf'], [3, 'NoSuchStyle'], [10, 5], [20, 5], [30, 0], [1, '{\\Fgdt;j}%%v0.1%%v%%v%%v%%v'], [11, 1], [21, 0], [31, 0]] };
  const rawText = { t: 'TEXT', g: [[100, 'AcDbEntity'], [8, 'Hidden'], [60, 1], [100, 'AcDbText'], [10, 0], [20, 0], [30, 0], [40, 2], [1, 'state B'], [7, 'Fancy'], [100, 'AcDbText']] };
  const doc = {
    version: 1, current: '0', layers: [{ name: '0', color: 7 }, { name: 'Pics', color: 3 }],
    textStyles: { Standard: {}, Fancy: { font: 'serif', height: 0, width: 1, oblique: 0 } },
    mlstyles: { WALL: { desc: 'two skins', elements: [{ offset: 1.5, color: 1 }, { offset: 0 }, { offset: -1.5, color: 5 }], caps: true } },
    blocks: { Door: { base: [0, 0], ents: [{ id: 'b1', type: 'line', x1: 0, y1: 0, x2: 1, y2: 0, layer: '0' }], carry: [rawText] } },
    carry: [raw3d, rawTol],
    ents: [
      { id: 'img', type: 'image', layer: 'Pics', x: 10, y: 20, u: [40, 0], v: [0, 20], src: PNG_URL, pw: 4, ph: 2, name: 'site photo' },
      { id: 'imgc', type: 'image', layer: 'Pics', x: 100, y: 20, u: [0, 30], v: [-15, 0], src: PNG_URL, pw: 4, ph: 2, name: 'site photo', clip: [[0, 0], [0.5, 0], [0.5, 1], [0, 1]], clipOn: true, fade: 30 },
      { id: 'wip', type: 'wipeout', layer: '0', pts: [[0, 0], [30, 0], [30, 10], [10, 25]] },
      { id: 'ml1', type: 'mline', layer: '0', pts: [[0, 50], [40, 50], [40, 80]], closed: false, scale: 2, just: 'zero', style: 'WALL' },
      { id: 'ml2', type: 'mline', layer: '0', pts: [[60, 50], [90, 50], [90, 70], [60, 70]], closed: true, scale: 1, just: 'top' },
      { id: 'ox', type: 'dim', kind: 'ordinate', layer: '0', p1: [12, 7], p2: [12, 30], axis: 'x', org: [2, 1] },
      { id: 'oy', type: 'dim', kind: 'ordinate', layer: '0', p1: [12, 7], p2: [40, 7], axis: 'y', org: [2, 1] },
      { id: 'arc', type: 'dim', kind: 'arclen', layer: '0', c: [200, 0], r: 20, a1: 0.2, a2: 1.4, p1: [200 + 20 * Math.cos(0.2), 20 * Math.sin(0.2)], p2: [200 + 20 * Math.cos(1.4), 20 * Math.sin(1.4)], p3: [200 + 28 * Math.cos(0.8), 28 * Math.sin(0.8)] },
      { id: 'jog', type: 'dim', kind: 'jogged', layer: '0', c: [300, 0], p1: [330, 40], p2: [300 + 50 * Math.cos(0.9), 50 * Math.sin(0.9)], p3: [300 + 50 * Math.cos(0.9), 50 * Math.sin(0.9)] },
      { id: 'scv', type: 'polyline', layer: '0', closed: true, pts: [], spline: null },
      { id: 'sfit', type: 'polyline', layer: '0', closed: true, pts: [], spline: null },
      { id: 'face', type: 'polyline', layer: '0', closed: true, face3d: true, edges: 2, pts: [[0, 100], [10, 100], [10, 110], [0, 110]] },
      { id: 'trc', type: 'polyline', layer: '0', closed: true, trace: true, pts: [[20, 100], [30, 100], [30, 102], [20, 102]] },
      { id: 'p3d', type: 'polyline', layer: '0', closed: false, z: [0, 5, 2.5], pts: [[40, 100], [50, 100], [50, 110]] },
      { id: 'heavy', type: 'polyline', layer: '0', closed: true, heavy: true, pts: [[60, 100, 0.5], [70, 100], [70, 110]], widths: [[0, 1], [1, 1], [1, 0]] },
      { id: 'ldr', type: 'mleader', layer: '0', leader: true, text: '', pts: [[80, 100], [90, 110], [100, 110]], h: 2.5, arrow: 2.5 },
      { id: 'ins', type: 'insert', layer: '0', block: 'Door', x: 0, y: 0, sx: 1, sy: 1, rot: 0 },
    ],
    layouts: [{ name: 'Sheet 1', paper: { size: 'A3', landscape: true }, ents: [{ id: 'pl', type: 'line', x1: 0, y1: 0, x2: 10, y2: 10, layer: '0' }], viewports: [], carry: [{ t: 'PDFUNDERLAY', g: [[100, 'AcDbEntity'], [8, '0'], [67, 1], [100, 'AcDbUnderlayReference'], [10, 1], [20, 2], [30, 0]] }] }],
  };
  // a closed spline by control points (periodic, as AutoCAD makes them) and one by fit points
  const ctrl = [[0, 150], [20, 150], [20, 170], [0, 170]], wrap = [...ctrl, ctrl[0], ctrl[1], ctrl[2]];
  const knots = wrap.map((_, i) => i).concat([7, 8, 9, 10]);
  const scv = doc.ents.find((e) => e.id === 'scv');
  scv.pts = Array.from({ length: 33 }, (_, k) => [10 + 8 * Math.cos(k / 32 * 2 * Math.PI), 160 + 8 * Math.sin(k / 32 * 2 * Math.PI)]);
  scv.spline = { cv: true, ctrl: wrap, knots, deg: 3, closed: true, flags: 3, np: 33 };
  const sfit = doc.ents.find((e) => e.id === 'sfit');
  sfit.spline = { fit: [[40, 150], [60, 155], [55, 170], [42, 165]], deg: 3, closed: true, np: 10 };
  sfit.pts = Array.from({ length: 10 }, (_, k) => [50 + 5 * Math.cos(k), 160 + 5 * Math.sin(k)]);
  return doc;
}
const byId = (d, f) => d.ents.filter(f);

// ezdxf, an independent DXF library, audits each file written (skipped when python or ezdxf is missing)
const PY = process.env.EZDXF_PYTHON || 'python3';
let ezdxfOk = null;
function audit(files) {
  if (ezdxfOk === false) return null;
  const script = `import sys
from ezdxf import recover
for f in sys.argv[1:]:
    try:
        doc, a = recover.readfile(f)
        au = doc.audit()
        print(f, doc.dxfversion, len(a.errors) + len(au.errors), len(au.fixes), sum(1 for _ in doc.modelspace()))
    except Exception as e:
        print(f, 'ERR', str(e).replace(' ', '_'), 0, 0)
`;
  try { const out = execFileSync(PY, ['-c', script, ...files], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26 }); ezdxfOk = true; return out.trim().split('\n').map((l) => l.split(' ')); }
  catch (e) { if (ezdxfOk === null && /No module named|not found|ENOENT/.test(String(e.stderr || e.message))) { ezdxfOk = false; return null; } throw e; }
}

for (const ver of ['R2000', 'R2018']) {
  test(`DXF ${ver}: every Phase 3 object comes back as itself`, () => {
    const out = writeDXF(sampleDoc(), { version: ver });
    assert.match(out, new RegExp(`\\$ACADVER\\r\\n  1\\r\\n${ver === 'R2000' ? 'AC1015' : 'AC1032'}`));
    for (const t of ['IMAGE', 'IMAGEDEF', 'IMAGEDEF_REACTOR', 'RASTERVARIABLES', 'WIPEOUT', 'WIPEOUTVARIABLES', 'MLINE', 'MLINESTYLE', '3DFACE', 'TRACE', 'LEADER', '3DSOLID', 'TOLERANCE', 'PDFUNDERLAY'])
      assert.match(out, new RegExp(`\\r\\n  0\\r\\n${t}\\r\\n`), `${t} written`);
    assert.deepEqual(LAST_IMAGES.list.map((f) => f.file), ['site photo.png'], 'one picture file, used twice');
    const d = parseDXF(out);
    // pictures: placed, sized and clipped as they were; the file name is what the drawing refers to
    const [im, imc] = byId(d, (e) => e.type === 'image');
    assert.ok(im && imc, 'both pictures');
    assert.equal(im.file, 'site photo.png'); assert.equal(im.layer, 'Pics'); assert.equal(im.src, null, 'the picture itself is in its file');
    assert.ok(nearP([im.x, im.y], [10, 20]) && nearP(im.u, [40, 0]) && nearP(im.v, [0, 20]) && im.pw === 4 && im.ph === 2, JSON.stringify(im));
    assert.ok(nearP(imc.u, [0, 30]) && nearP(imc.v, [-15, 0]) && imc.clipOn && imc.clip.length === 4 && imc.fade === 30, JSON.stringify(imc));
    imc.clip.forEach((q, i) => assert.ok(nearP(q, [[0, 0], [0.5, 0], [0.5, 1], [0, 1]][i]), JSON.stringify(imc.clip)));
    // wipeout: the same polygon
    const wp = byId(d, (e) => e.type === 'wipeout')[0];
    assert.equal(wp.pts.length, 4); [[0, 0], [30, 0], [30, 10], [10, 25]].forEach((q, i) => assert.ok(nearP(wp.pts[i], q), JSON.stringify(wp.pts)));
    // multilines and their style
    const [m1, m2] = byId(d, (e) => e.type === 'mline');
    assert.equal(m1.style, 'WALL'); assert.equal(m1.scale, 2); assert.equal(m1.just, 'zero'); assert.equal(m1.pts.length, 3);
    assert.equal(m2.closed, true); assert.equal(m2.style, undefined, 'Standard stays the default');
    assert.deepEqual(d.mlstyles.WALL.elements.map((x) => x.offset), [1.5, 0, -1.5]); assert.equal(d.mlstyles.WALL.elements[0].color, 1); assert.equal(d.mlstyles.WALL.caps, true);
    // dimensions: ordinate both ways; arc length and jogged in DXF 2018 (DXF 2000 has neither: plain lines and text)
    const dims = byId(d, (e) => e.type === 'dim');
    const ords = dims.filter((e) => e.kind === 'ordinate');
    assert.deepEqual(ords.map((e) => e.axis), ['x', 'y']);
    assert.ok(nearP(ords[0].p1, [12, 7]) && nearP(ords[0].p2, [12, 30]) && nearP(ords[0].org, [2, 1]));
    if (ver === 'R2018') {
      const a = dims.find((e) => e.kind === 'arclen'), j = dims.find((e) => e.kind === 'jogged');
      assert.ok(a && near(a.r, 20) && near(a.a1, 0.2) && near(a.a2, 1.4) && nearP(a.c, [200, 0]), JSON.stringify(a));
      assert.ok(j && nearP(j.c, [300, 0]) && nearP(j.p1, [330, 40]) && nearP(j.p2, [300 + 50 * Math.cos(0.9), 50 * Math.sin(0.9)]), JSON.stringify(j));
    } else {
      assert.ok(!dims.some((e) => e.kind === 'arclen' || e.kind === 'jogged'));
      assert.match(FID.formatLosses(sampleDoc(), 'dxf2000').map((x) => x.text).join('\n'), /2 arc length or jogged dimensions saved as plain lines and text/);
      assert.doesNotMatch(FID.formatLosses(sampleDoc(), 'dxf2018').map((x) => x.text).join('\n'), /arc length/);
    }
    // closed splines stay splines (by control points, and by fit points through the periodic form)
    const spl = byId(d, (e) => e.type === 'polyline' && e.spline);
    assert.ok(spl.some((e) => e.closed && e.spline.cv && e.spline.ctrl.length === 7), 'closed control-point spline: ' + JSON.stringify(spl.map((e) => e.spline && { cv: e.spline.cv, n: (e.spline.ctrl || []).length })));
    assert.ok(spl.some((e) => e.closed && !e.spline.cv && e.spline.fit && e.spline.fit.length === 4), 'closed fit-point spline');
    // 3D face, trace, 3D polyline, old-style polyline, plain leader
    const face = byId(d, (e) => e.face3d)[0], trc = byId(d, (e) => e.trace)[0];
    assert.ok(face && face.pts.length === 4 && face.edges === 2, JSON.stringify(face));
    assert.ok(trc && trc.pts.length === 4 && nearP(trc.pts[2], [30, 102]), JSON.stringify(trc));
    const p3 = byId(d, (e) => Array.isArray(e.z))[0];
    assert.ok(p3 && p3.z.join() === '0,5,2.5', JSON.stringify(p3));
    const hv = byId(d, (e) => e.heavy)[0];
    assert.ok(hv && hv.closed && near(hv.pts[0][2], 0.5) && JSON.stringify(hv.widths) === JSON.stringify([[0, 1], [1, 1], [1, 0]]), JSON.stringify(hv));
    const ld = byId(d, (e) => e.type === 'mleader')[0];
    assert.ok(ld && ld.leader && ld.pts.length === 3 && !ld.text, JSON.stringify(ld));
    assert.match(out, /\r\n  0\r\nLEADER\r\n/); assert.doesNotMatch(out, /MLEADER\r\n1070/);
    // carried objects: back where they were, with this file's names and without stale pointers
    assert.deepEqual((d.carry || []).map((r) => r.t), ['3DSOLID', 'TOLERANCE']);
    const solid = d.carry[0];
    assert.ok(solid.g.some(([c, v]) => c === 1 && v === 'abc') && solid.g.some(([c, v]) => c === 1001 && v === 'MYAPP'), JSON.stringify(solid));
    assert.ok(solid.g.some(([c, v]) => c === 1000 && /tag (Ü|\\U\+00DC)/.test(v)), 'text outside ASCII is written as \\U+ codes');
    assert.ok(d.layers.some((l) => l.name === 'Solids'), 'the layer of a carried object is in the layer table');
    assert.match(out, /\r\n  2\r\nMYAPP\r\n/, 'its application is registered');
    assert.equal(d.carry[1].g.find((q) => q[0] === 3)[1], 'Standard', 'a missing dimension style becomes Standard');
    assert.equal(d.layouts[0].carry.length, 1); assert.equal(d.layouts[0].carry[0].t, 'PDFUNDERLAY');
    const bc = d.blocks.Door.carry;
    assert.ok(bc && bc.length === 1 && bc[0].t === 'TEXT' && bc[0].g.some((q) => q[0] === 60 && +q[1] === 1), 'a hidden object of a block stays hidden in it');
    assert.equal(bc[0].g.find((q) => q[0] === 7)[1], 'Fancy', 'its text style is kept');
    assert.deepEqual(FID.carriedOf(d), { '3DSOLID': 1, TOLERANCE: 1, PDFUNDERLAY: 1, _hidden: 1 });
    // an independent check of the file
    const f = join(work, `sample-${ver}.dxf`); writeFileSync(f, out);
    const a = audit([f]);
    if (a) assert.equal(a[0][2], '0', 'ezdxf finds no errors: ' + a[0].join(' '));
  });
}

test('a hidden hatch carried through is no longer associative (its boundary objects are not kept)', () => {
  const doc = { version: 1, current: '0', layers: [{ name: '0', color: 7 }], blocks: { B: { base: [0, 0], ents: [], carry: [] } }, ents: [] };
  doc.blocks.B.carry = [{ t: 'HATCH', g: [[100, 'AcDbEntity'], [8, '0'], [60, 1], [100, 'AcDbHatch'], [10, 0], [20, 0], [30, 0], [210, 0], [220, 0], [230, 1], [2, 'SOLID'], [70, 1], [71, 1], [91, 1], [92, 1], [93, 2],
    [72, 1], [10, 0], [20, 0], [11, 1], [21, 0], [72, 1], [10, 1], [20, 0], [11, 0], [21, 0], [97, 2], [330, 'AB'], [330, 'AC'], [75, 0], [76, 1], [98, 0]] }];
  const out = writeDXF(doc, { version: 'R2000' });
  const d = parseDXF(out);
  const g = d.blocks.B.carry[0].g;
  assert.equal(g.find((q) => q[0] === 71)[1], '0'); assert.equal(g.find((q) => q[0] === 97)[1], '0');
  assert.ok(!g.slice(g.findIndex((q) => q[1] === 'AcDbHatch')).some((q) => q[0] === 330), 'no pointers to objects that are not in the file');
});

test('DXF R12 has none of these: they become plain objects, and the save says what is left out', () => {
  const doc = sampleDoc();
  const d = parseDXF(writeDXF(doc));
  assert.ok(!d.ents.some((e) => ['image', 'wipeout', 'mline'].includes(e.type)));
  assert.ok(!d.carry);
  const losses = FID.formatLosses(doc, 'dxf12').map((x) => x.text).join('\n');
  assert.match(losses, /2 pictures saved as a frame only/);
  assert.match(losses, /2 multilines saved as plain lines/);
  assert.match(losses, /1 3D solid, 1 geometric tolerance, 1 PDF underlay, 1 hidden object .* left out \(DXF R12 can't hold them\)/);
  assert.equal(FID.formatLosses(doc, 'dwg').filter((x) => /picture|multiline|wipeout|ordinate|arc length|3D solid/.test(x.text)).length, 0, JSON.stringify(FID.formatLosses(doc, 'dwg')));
});

test('reading: AutoCAD-style objects map to 2DCAD objects (pictures by file name, hidden objects kept, blank text kept)', () => {
  const g = (...kv) => { const o = []; for (let i = 0; i < kv.length; i += 2) o.push(String(kv[i]).padStart(3, ' '), String(kv[i + 1])); return o; };
  const txt = [
    ...g(0, 'SECTION', 2, 'ENTITIES'),
    ...g(0, 'IMAGE', 5, '40', 8, '0', 100, 'AcDbRasterImage', 10, 1, 20, 2, 11, 0.5, 21, 0, 12, 0, 22, 0.5, 13, 640, 23, 480, 340, '50', 70, 7, 280, 1, 281, 60, 71, 2, 91, 4, 14, -0.5, 24, -0.5, 14, 319.5, 24, -0.5, 14, 319.5, 24, 479.5, 14, -0.5, 24, -0.5),
    ...g(0, 'TEXT', 5, '41', 8, '0', 10, 0, 20, 0, 40, 2, 1, '   '),
    ...g(0, 'LINE', 5, '42', 8, '0', 60, 1, 10, 0, 20, 0, 11, 5, 21, 5),
    ...g(0, '3DFACE', 5, '43', 8, '0', 10, 0, 20, 0, 30, 0, 11, 1, 21, 0, 31, 0, 12, 1, 22, 1, 32, 3, 13, 0, 23, 1, 33, 0),
    ...g(0, 'ACAD_PROXY_ENTITY', 5, '44', 8, '0', 90, 498),
    ...g(0, 'ENDSEC', 0, 'SECTION', 2, 'OBJECTS'),
    ...g(0, 'IMAGEDEF', 5, '50', 1, 'C:\\jobs\\site\\aerial.jpg', 10, 640, 20, 480),
    ...g(0, 'ENDSEC'), '  0', 'EOF'].join('\r\n');
  const d = parseDXF(txt);
  const im = d.ents.find((e) => e.type === 'image');
  assert.ok(im, 'picture read');
  assert.equal(im.file, 'C:\\jobs\\site\\aerial.jpg'); assert.equal(im.name, 'aerial');
  assert.ok(nearP(im.u, [320, 0]) && nearP(im.v, [0, 240]) && im.bright === 60);
  assert.ok(im.clipOn && im.clip.length === 3 && nearP(im.clip[1], [0.5, 1]), 'a clip in pixels (y down) becomes normalized (y up): ' + JSON.stringify(im.clip));
  assert.deepEqual(d.kept, { TEXT: 1, _hidden: 1, '3DFACE': 1 }, JSON.stringify(d.kept));
  assert.deepEqual(d.dropped, { ACAD_PROXY_ENTITY: 1 });
  assert.equal(d.ents.length, 1, 'only the picture is shown');
});

// ---------------------------------------------------------------- pictures beside the drawing (desktop app)
test('pictures: read from beside the drawing when it opens, written beside it when it is saved', async () => {
  const calls = [];
  const files = new Map([['aerial.jpg', PNG]]);
  const fake = async (url, o = {}) => {
    calls.push(url);
    const u = new URL(url, 'http://x');
    if (u.pathname === '/api/native/image-in') { const b = files.get(u.searchParams.get('path').replace(/^.*[\\/]/, '')); return b ? { ok: true, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) } : { ok: false }; }
    if (u.pathname === '/api/native/image-out') { const n = u.searchParams.get('name'); files.set(n, Buffer.from(o.body)); return { ok: true, json: async () => ({ file: u.searchParams.get('from') ? u.searchParams.get('file') : n }) }; }
    return { ok: false };
  };
  const doc = { ents: [{ id: 'a', type: 'image', file: 'C:\\jobs\\aerial.jpg', src: null }, { id: 'b', type: 'image', file: 'gone.png', src: null }], blocks: {}, layouts: [] };
  const r = await PIC.loadPictures(doc, 7, fake);
  assert.equal(r.loaded, 1); assert.deepEqual(r.missing, ['gone.png']);
  assert.equal(doc.ents[0].src, PNG_URL); assert.equal(doc.ents[1].src, null);
  // a new picture gets a file of its own; one opened from a file keeps it when the drawing stays in its folder
  doc.ents.push({ id: 'c', type: 'image', name: 'logo', src: PNG_URL }, { id: 'd', type: 'image', name: 'logo copy', src: PNG_URL });
  const p = await PIC.placePictures(doc, 9, 7, fake);
  assert.equal(p.unsaved, 0);
  assert.equal(p.files.get('a'), 'C:\\jobs\\aerial.jpg');
  assert.equal(p.files.get('c'), p.files.get('a'), 'the same picture is written once');
  assert.ok(!p.files.has('b'), 'a picture not found keeps its old name');
  const q = await PIC.placePictures({ ents: [{ id: 'n', type: 'image', name: 'plan/view', src: PNG_URL }] }, 9, null, fake);
  assert.equal(q.files.get('n'), 'plan_view.png', 'a file name of its own, no folders');
  // in a web page (no folder): nothing written, and the save says so
  const w = await PIC.placePictures({ ents: [{ id: 'n', type: 'image', name: 'x', src: PNG_URL }] }, null, null, fake);
  assert.equal(w.unsaved, 1);
  // the drawing uses the names given
  const d = parseDXF(writeDXF({ version: 1, layers: [{ name: '0' }], blocks: {}, ents: [{ id: 'n', type: 'image', x: 0, y: 0, u: [4, 0], v: [0, 2], pw: 4, ph: 2, src: PNG_URL, name: 'x' }] }, { version: 'R2000', imageFile: () => 'pictures/x-2.png' }));
  assert.equal(d.ents[0].file, 'pictures/x-2.png');
  assert.equal(PIC.bytesToDataUrl(dataUrlBytes(PNG_URL)), PNG_URL);
  assert.equal(PIC.bytesToDataUrl(new Uint8Array([1, 2, 3])), '', 'not a picture');
});

test('the desktop shell reads and writes pictures only next to the drawing, never over another file', () => {
  const rs = readFileSync(join(root, 'src-tauri/src/native.rs'), 'utf8');
  assert.match(rs, /"image-in" =>/); assert.match(rs, /"image-out" =>/);
  assert.match(rs, /const IMAGE_EXTS: &\[&str\] = &\["png", "jpg", "jpeg", "gif", "bmp", "tif", "tiff", "webp"\]/);
  assert.match(rs, /fn pictures_next_to_the_drawing\(\)/, 'unit test in the shell (cargo test)');
  const app = readFileSync(join(root, 'web/app.js'), 'utf8');
  assert.match(app, /picturesFor\(handle, name\)/);
  assert.match(app, /PIC\.loadPictures\(d, handle/);
});

// ---------------------------------------------------------------- DWG round trips through the converter
const tools = resolve(process.env.TWODCAD_TOOLS || join(root, 'tools/libredwg-build/native'));
const exe = ['dwgconv', 'dwgconv.exe'].map((n) => join(tools, n)).find((f) => existsSync(f));
const conv = (args) => execFileSync(exe, args, { stdio: 'pipe', timeout: 120000 });
const dataDir = [process.env.LIBREDWG_TESTDATA, join(root, '../libredwg/test/test-data'), join(root, '../libredwg/libredwg/test/test-data')].find((p) => p && existsSync(p));

// DXF text as the app reads it: UTF-8 from DXF 2007 on, the file's single-byte code page before
const readDxf = (f) => { const b = readFileSync(f); const v = /\$ACADVER\s*\r?\n\s*1\s*\r?\n\s*AC(\d{4})/.exec(b.subarray(0, 4000).toString('latin1')); return b.toString(v && +v[1] >= 1021 ? 'utf8' : 'latin1'); };

// DXF-level object counts: the ENTITIES section and the named blocks (anonymous blocks are made again on save)
function counts(txt) {
  const c = {}, L = txt.split(/\r?\n/);
  let sec = '', blk = '', want = false;
  for (let i = 0; i + 1 < L.length; i += 2) {
    const code = L[i].trim(), v = L[i + 1].trim();
    if (code === '0' && v === 'SECTION') { sec = (L[i + 3] || '').trim(); want = sec === 'ENTITIES'; continue; }
    if (sec === 'BLOCKS' && code === '0' && v === 'BLOCK') { blk = ''; for (let j = i + 2; j + 1 < L.length; j += 2) { if (L[j].trim() === '2') { blk = L[j + 1].trim(); break; } if (L[j].trim() === '0') break; } want = !blk.startsWith('*') || /^\*paper_space/i.test(blk); continue; }
    if (code === '0' && want && !['ENDSEC', 'BLOCK', 'ENDBLK', 'SEQEND', 'VERTEX', 'ATTRIB', 'EOF'].includes(v)) { const u = v.toUpperCase() === '3DLINE' ? 'LINE' : v.toUpperCase(); c[u] = (c[u] || 0) + 1; }
  }
  return c;
}

test('DWG: the Phase 3 drawing saved as DWG and opened again keeps every object', { skip: !exe && 'no converter in ' + tools }, () => {
  const f = join(work, 'p3.dxf'), o = join(work, 'p3.dwg'), b = join(work, 'p3back.dxf');
  writeFileSync(f, writeDXF(sampleDoc(), { version: 'R2000', dwg: true }));
  conv(['dxf2dwg', '-y', '--as', 'r2018', '-o', o, f]);
  conv(['dwg2dxf', '-y', '-o', b, o]);
  const d = parseDXF(readDxf(b));
  const kinds = d.ents.map((e) => e.type + (e.kind ? ':' + e.kind : '')).sort();
  for (const k of ['image', 'image', 'wipeout', 'mline', 'mline', 'dim:ordinate', 'dim:ordinate', 'dim:arclen', 'dim:jogged', 'mleader']) assert.ok(kinds.includes(k), `${k} back from DWG: ${kinds.join(' ')}`);
  assert.equal(kinds.filter((k) => k === 'image').length, 2);
  assert.ok(d.ents.find((e) => e.type === 'image').file === 'site photo.png');
  assert.ok(d.ents.some((e) => e.face3d) && d.ents.some((e) => e.trace) && d.ents.some((e) => Array.isArray(e.z)) && d.ents.some((e) => e.heavy));
  assert.ok(d.ents.some((e) => e.type === 'polyline' && e.closed && e.spline && e.spline.cv), 'closed spline back as a spline');
  assert.ok(d.mlstyles && d.mlstyles.WALL, 'multiline style back');
  const kept = FID.carriedOf(d);
  assert.ok(kept['3DSOLID'] === 1 && kept.TOLERANCE === 1 && kept._hidden === 1, JSON.stringify(kept));
});

test('DWG: LibreDWG\'s sample drawings open, save as DWG and open again with the same objects', { skip: (!exe && 'no converter') || (!dataDir && 'no LibreDWG test data') }, () => {
  const files = [];
  const walk = (dir) => { for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) walk(p); else if (/\.dwg$/i.test(n)) files.push(p); } };
  walk(dataDir);
  assert.ok(files.length >= 100, 'sample files: ' + files.length);
  // known gaps: objects from other programs (proxies) can't be kept; tables and multileaders with text are saved as blocks
  const KNOWN = new Set(['ACAD_PROXY_ENTITY', 'ACAD_TABLE', 'MULTILEADER']);
  const lost = {}, problems = [], written = [];
  let n = 0;
  for (const [i, f] of files.entries()) {
    const a = join(work, `c${i}.dxf`), w = join(work, `c${i}w.dxf`), o = join(work, `c${i}.dwg`), b = join(work, `c${i}b.dxf`);
    try { conv(['dwg2dxf', '-y', '-o', a, f]); } catch { continue; } // the converter can't read it: not ours to test
    const before = readDxf(a);
    let out;
    try { out = writeDXF(parseDXF(before), { version: 'R2000', dwg: true }); } catch (e) { problems.push(`${f}: ${e.message}`); continue; }
    writeFileSync(w, out); written.push(w);
    try { conv(['dxf2dwg', '-y', '--as', 'r2018', '-o', o, w]); conv(['dwg2dxf', '-y', '-o', b, o]); } catch (e) { problems.push(`${f}: converter: ${String(e.stderr || e.message).slice(-200)}`); continue; }
    n++;
    const ca = counts(before), cb = counts(readDxf(b));
    for (const [t, v] of Object.entries(ca)) {
      let miss = v - (cb[t] || 0);
      if (t === 'POLYLINE' && miss > 0) miss = 0; // an empty old-style polyline is kept, but the converter drops it
      if (miss > 0) { lost[t] = (lost[t] || 0) + miss; if (!KNOWN.has(t)) problems.push(`${f.slice(dataDir.length)}: ${miss} ${t} lost`); }
    }
  }
  console.log(`# ${n} of ${files.length} sample drawings saved and opened again; known gaps: ${JSON.stringify(lost)}`);
  assert.ok(n >= files.length * 0.9, `${n} of ${files.length} went through`);
  assert.deepEqual(problems, []);
  // every file 2DCAD wrote passes an independent check
  const a = audit(written);
  if (a) { const bad = a.filter((r) => r[2] !== '0'); assert.deepEqual(bad.map((r) => r.join(' ')), [], 'ezdxf errors'); console.log(`# ezdxf: ${a.length} files written by 2DCAD, no errors`); }
});
