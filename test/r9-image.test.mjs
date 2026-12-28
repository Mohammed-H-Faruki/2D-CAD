// Round 9 raster images: IMAGEATTACH, IMAGECLIP, IMAGEFRAME, drawn behind geometry, SVG / PDF / DXF output.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import * as R from '../web/r9geom.js';
import * as G from '../web/geom.js';
import { drawOrder } from '../web/render.js';
import { toSVG, toPDF } from '../web/export.js';
import { writeDXF, parseDXF } from '../web/dxf.js';
import { boot, type, near, fresh, last, all } from './r9-dom.mjs';
import * as D from './r9-dom.mjs';

function png(w, h, color = 2) { // tiny real PNG: 8-bit grey (0), RGB (2) or RGBA (6)
  const ch = color === 2 ? 3 : color === 6 ? 4 : 1, raw = [];
  for (let y = 0; y < h; y++) { raw.push(0); for (let x = 0; x < w * ch; x++) raw.push((x * 40 + y * 90) & 255); }
  const chunk = (t, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(t, 'latin1'), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0); return Buffer.concat([len, td, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = color; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const b = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.from(raw))), chunk('IEND', Buffer.alloc(0))]);
  return 'data:image/png;base64,' + b.toString('base64');
}
const JPEG = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0, 3, 0, 5, 3, 1, 0x11, 0, 0xff, 0xd9]).toString('base64');

test('picture sizes from PNG and JPEG bytes; PDF image data', () => {
  const p = R.imageSize(R.dataUrlBytes(png(4, 3)));
  assert.equal(p.kind, 'png'); assert.equal(p.w, 4); assert.equal(p.h, 3);
  const j = R.imageSize(R.dataUrlBytes(JPEG));
  assert.equal(j.kind, 'jpeg'); assert.equal(j.w, 5); assert.equal(j.h, 3); assert.equal(j.comps, 3);
  const d = R.pdfImageData({ src: png(4, 3) });
  assert.equal(d.filter, 'FlateDecode'); assert.ok(/Predictor 15/.test(d.parms)); assert.equal(d.colors, 3);
  assert.equal(R.pdfImageData({ src: png(2, 2, 6) }), null, 'RGBA needs the JPEG copy');
  assert.equal(R.pdfImageData({ src: png(2, 2, 6), jpeg: JPEG }).filter, 'DCTDecode');
});

test('image placement, outline, clip, transform', () => {
  const e = R.makeImage('x', 200, 100, [10, 10], 40, Math.PI / 2);
  const O = R.imageOutline(e);
  assert.ok(near(O[1][0], 10) && near(O[1][1], 50), 'width runs up when rotated 90°');
  const c = R.rectClip(R.makeImage('x', 200, 100, [0, 0], 40), [10, 5], [30, 15]);
  assert.deepEqual(c[0].map((v) => +v.toFixed(6)), [0.25, 0.25]);
  const m = G.transform({ ...e, type: 'image' }, G.matScale(2, 0, 0));
  assert.ok(near(Math.hypot(...m.u), 80));
  assert.deepEqual(drawOrder([{ type: 'line' }, { type: 'hatch' }, { type: 'image' }]).map((x) => x.type), ['image', 'hatch', 'line']);
});

test('boot', async () => { await boot(); assert.ok(D.L); });

test('IMAGEATTACH, IMAGECLIP and IMAGEFRAME through the command line', async () => {
  await fresh();
  D.L.r9.pickImage = async () => ({ src: png(4, 2), name: 'site.png', pw: 4, ph: 2 });
  await type('IAT', '10,10', '40', '0');
  const im = last('image');
  assert.ok(im, 'image attached'); assert.ok(near(im.u[0], 40) && near(im.v[1], 20)); assert.equal(im.name, 'site.png');
  await type('ICL', '30,10', 'N', 'R', '15,12', '35,25');
  const cl = last('image'); assert.ok(cl.clip && cl.clipOn);
  const bb = G.bbox(cl, D.L.doc); assert.ok(near(bb[0], 15) && near(bb[3], 25), 'clipped outline is the box');
  await type('ICL', '15,20', 'OFF');
  assert.equal(last('image').clipOn, false);
  await type('IMAGEFRAME', '0');
  assert.equal(D.L.doc.imageFrame, 0);
  await type('MOVE', '10,15', '', '0,0', '5,0');
  assert.ok(near(last('image').x, 15), 'images move like any object');
});

test('images in SVG (clip path), PDF (image XObject) and DXF (frame)', () => {
  const im = { id: 'i', type: 'image', layer: '0', color: 256, ...R.makeImage(png(4, 2), 4, 2, [0, 0], 40), clip: [[0, 0], [0.5, 0], [0.5, 1], [0, 1]] };
  const doc = { version: 1, layers: [{ name: '0', color: 7 }], current: '0', blocks: {}, ents: [{ id: 'l', type: 'line', layer: '0', color: 256, x1: 0, y1: 0, x2: 40, y2: 20 }, im] };
  const svg = toSVG(doc);
  assert.ok(svg.includes('<image href="data:image/png')); assert.ok(svg.includes('<clipPath id="imc'));
  assert.ok(svg.indexOf('<image') < svg.indexOf('<line'), 'drawn behind the line');
  const pdf = new TextDecoder('latin1').decode(toPDF(doc));
  assert.ok(pdf.includes('/Subtype /Image')); assert.ok(pdf.includes('/XObject << /Im0')); assert.ok(pdf.includes('/Im0 Do'));
  assert.ok(pdf.includes('/FlateDecode /DecodeParms'));
  const lay = toPDF({ ...doc, layouts: undefined }, { area: 'extents', paper: 'A4' });
  assert.ok(new TextDecoder('latin1').decode(lay).includes('/Im0 Do'), 'plot pages carry images too');
  const back = parseDXF(writeDXF(doc));
  assert.ok(back.ents.some((e) => e.type === 'insert' || e.type === 'polyline'), 'the frame is kept in DXF');
});
