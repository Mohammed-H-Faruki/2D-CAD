// Round 10 PDF underlays: the small PDF reader on hand-written files (raw content, FlateDecode content, an object
// stream), page vector paths and simple text, underlay objects, clipping, PDFSNAP, and PDFATTACH / PDFCLIP in the UI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import * as PR from '../web/pdfread.js';
import * as G from '../web/geom.js';
import { toPDF } from '../web/export.js';
import { boot, type, near } from './r9-dom.mjs';
import * as D from './r9-dom.mjs';

const CONTENT = `q 1 0 0 RG 2 w 10 10 m 100 10 l S Q
0 0 1 rg 20 20 50 30 re f
0 0 0 RG 50 50 m 60 70 70 70 80 50 c S
BT /F1 12 Tf 30 60 Td (Hello) Tj ET
BT /F2 10 Tf 0 0 Td (Skip) Tj ET
`;
const CONTENT2 = `0 1 0 RG 1 0 0 1 100 0 cm 0 0 m 50 50 l 0 50 l h S`;

/** Assemble a PDF from object bodies (strings or {dict, data}) — offsets and xref are written properly. */
function buildPDF(objs, rootNum = 1) {
  const parts = ['%PDF-1.5\n%\xe2\xe3\xcf\xd3\n'];
  const offs = [];
  let len = Buffer.byteLength(parts[0], 'latin1');
  objs.forEach((o, i) => {
    offs.push(len);
    let chunk;
    if (typeof o === 'string') chunk = Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`, 'latin1');
    else chunk = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n${o.dict.replace('%LEN%', o.data.length)}\nstream\n`, 'latin1'), o.data, Buffer.from('\nendstream\nendobj\n', 'latin1')]);
    parts.push(chunk); len += chunk.length;
  });
  const xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root ${rootNum} 0 R >>\nstartxref\n${len}\n%%EOF\n`;
  return new Uint8Array(Buffer.concat([...parts.map((p) => (typeof p === 'string' ? Buffer.from(p, 'latin1') : p)), Buffer.from(xref, 'latin1')]));
}
function twoPagePDF() {
  const raw = Buffer.from(CONTENT, 'latin1'), flate = zlib.deflateSync(Buffer.from(CONTENT2, 'latin1'));
  return buildPDF([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /MediaBox [0 0 200 100] >>',
    '<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 7 0 R >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 150] /Contents 8 0 R /Resources << >> >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Font /Subtype /Type0 /BaseFont /ABCDEF+SomeEmbedded /Encoding /Identity-H >>',
    { dict: '<< /Length %LEN% >>', data: raw },
    { dict: '<< /Length %LEN% /Filter /FlateDecode >>', data: flate },
  ]);
}

test('raw content stream: lines, rectangle fill, Bézier curve, colours, standard-font text', async () => {
  const info = await PR.describePDF(twoPagePDF());
  assert.equal(info.count, 2);
  assert.deepEqual(info.sizes, [[200, 100], [300, 150]]);
  const c = await PR.pageContent(info.pdf, 0);
  assert.equal(c.paths.length, 3);
  const [line, rect, curve] = c.paths;
  assert.deepEqual(line.pts, [[10, 10], [100, 10]]); assert.deepEqual(line.stroke, [1, 0, 0]); assert.equal(line.lw, 2);
  assert.ok(rect.fill && rect.closed && rect.pts.length === 4 && !rect.stroke);
  assert.deepEqual(rect.fill, [0, 0, 1]);
  assert.ok(curve.pts.length > 4 && near(curve.pts[curve.pts.length - 1][0], 80) && near(curve.pts[0][1], 50));
  assert.equal(c.texts.length, 1); assert.equal(c.texts[0].text, 'Hello'); assert.ok(near(c.texts[0].x, 30) && near(c.texts[0].y, 60));
  assert.equal(c.skipped.text, 1, 'embedded-font text is skipped');
});

test('FlateDecode content stream through DecompressionStream, with cm and h', async () => {
  const info = await PR.describePDF(twoPagePDF());
  const c = await PR.pageContent(info.pdf, 1);
  assert.equal(c.w, 300);
  assert.equal(c.paths.length, 1);
  assert.deepEqual(c.paths[0].pts, [[100, 0], [150, 50], [100, 50]]);
  assert.ok(c.paths[0].closed); assert.deepEqual(c.paths[0].stroke, [0, 1, 0]);
});

test('objects inside a compressed object stream', async () => {
  const objs = ['<< /Type /Catalog /Pages 7 0 R >>', '<< /Type /Pages /Kids [8 0 R] /Count 1 >>', '<< /Type /Page /Parent 7 0 R /MediaBox [0 0 100 100] /Contents 2 0 R >>'];
  let off = 0; const head = objs.map((o, k) => { const h = `${6 + k} ${off}`; off += o.length + 1; return h; }).join(' ') + ' ';
  const stm = zlib.deflateSync(Buffer.from(head + objs.join(' '), 'latin1'));
  const pdf = buildPDF([
    { dict: `<< /Type /ObjStm /N 3 /First ${head.length} /Length %LEN% /Filter /FlateDecode >>`, data: stm },
    { dict: '<< /Length %LEN% >>', data: Buffer.from('5 5 m 95 95 l S', 'latin1') },
  ], 6);
  const info = await PR.describePDF(pdf);
  assert.equal(info.count, 1);
  const c = await PR.pageContent(info.pdf, 0);
  assert.deepEqual(c.paths[0].pts, [[5, 5], [95, 95]]);
});

test('our own PDF export reads back (round trip of vector paths)', async () => {
  const doc = { version: 1, layers: [{ name: '0', color: 7, visible: true }], current: '0', blocks: {}, dimStyle: { textH: 2.5, arrow: 2.5, ext: 1.25, gap: 0.625, dec: 2 },
    ents: [{ id: 'a', type: 'line', layer: '0', color: 1, x1: 0, y1: 0, x2: 100, y2: 50 }, { id: 'b', type: 'circle', layer: '0', color: 3, cx: 50, cy: 25, r: 10 }] };
  const info = await PR.describePDF(toPDF(doc, { paper: 'A4', landscape: true }));
  const c = await PR.pageContent(info.pdf, 0);
  assert.ok(c.paths.length >= 2);
  const ents = PR.underlayEnts(c);
  assert.ok(ents.some((e) => e.type === 'polyline' && e.color === 1));
});

test('underlay objects, colour mapping and rectangular clipping', async () => {
  const info = await PR.describePDF(twoPagePDF());
  const ents = PR.underlayEnts(await PR.pageContent(info.pdf, 0));
  const k = PR.PT_MM;
  const line = ents.find((e) => e.type === 'polyline' && e.color === 1);
  assert.ok(line && near(line.pts[1][0], 100 * k, 1e-5));
  assert.ok(ents.some((e) => e.type === 'hatch' && e.color === 5));
  assert.ok(ents.some((e) => e.type === 'text' && e.text === 'Hello'));
  assert.equal(PR.rgbToAci([1, 1, 1]), null); assert.equal(PR.rgbToAci([0, 0, 0]), 7);
  const cl = PR.clipEnts(ents, [0, 0, 50 * k, 50 * k]);
  const cut = cl.find((e) => e.type === 'polyline' && e.color === 1);
  assert.ok(near(cut.pts[1][0], 50 * k, 1e-6), 'line cut at the clip edge');
  const h = cl.find((e) => e.type === 'hatch');
  assert.ok(h.loops[0].every((p) => p[0] <= 50 * k + 1e-9 && p[1] <= 50 * k + 1e-9));
  assert.ok(!cl.some((e) => e.type === 'text' && e.text === 'Hello'), 'text outside the clip left out');
});

test('UI: PDFATTACH page 2, fade, PDFSNAP, PDFCLIP', async () => {
  await boot();
  const bytes = twoPagePDF();
  D.L.r10.pickBinary = async () => ({ name: 'plan.pdf', bytes });
  await type('PDFATTACH', '1', '10,10', '2', '0');
  await new Promise((r) => setTimeout(r, 50));
  const ins = D.L.doc.ents.find((e) => e.type === 'insert');
  assert.ok(ins, 'underlay inserted');
  const blk = D.L.doc.blocks[ins.block];
  assert.equal(blk.underlay.name, 'plan.pdf'); assert.equal(blk.underlay.page, 1); assert.equal(ins.sx, 2); assert.equal(ins.ufade, 25);
  const sp = G.snapPoints(ins, D.L.doc);
  assert.ok(sp.end.some((p) => near(p[0], 10 + 2 * 100 * PR.PT_MM, 1e-6) && near(p[1], 10 + 2 * 10 * PR.PT_MM, 1e-6)), 'snaps to underlay endpoints');
  await type('PDFSNAP', '0');
  assert.equal(G.snapPoints(ins, D.L.doc).end.length, 0);
  await type('PDFSNAP', '1');
  const x0 = 10, x1 = 10 + 2 * 50 * PR.PT_MM;
  await type('PDFCLIP', `${10 + 2 * 15 * PR.PT_MM},${10 + 2 * 10 * PR.PT_MM}`, 'New boundary', `${x0},${x0}`, `${x1},${x1}`);
  const ins2 = D.L.doc.ents.find((e) => e.type === 'insert');
  assert.ok(Array.isArray(ins2.uclip) && ins2.uclipOn);
  const bb = G.bbox(ins2, D.L.doc);
  assert.ok(bb[2] <= x1 + 1e-6, `clipped extents (${bb[2]} <= ${x1})`);
});
