// 2DCAD — a small PDF reader for underlays. Pure, no DOM, no libraries.
//
// Reads the objects of a PDF (classic `n g obj` objects and compressed object streams), walks the page tree and runs
// each page's content streams (raw or FlateDecode, through DecompressionStream('deflate')) to collect vector paths:
// m l c v y h re, S s f F f* B B* b b* n, q Q cm w, color operators (G g RG rg K k SC SCN sc scn), form XObjects (Do).
// Simple text (Tj TJ ' " with one of the 14 standard fonts) comes out as text runs; other text is skipped.
// Not supported: encryption, images, shadings and patterns, clipping paths (W W* are ignored), Type 3 / embedded font
// text, dash patterns, filters other than FlateDecode (LZW, ASCII85, RunLength ...) and PNG predictors.
// Output units are PDF points (1/72 inch) in page space with the MediaBox lower-left at 0,0.
import { aciToHex } from './geom.js';

const td = (b) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return s; };
const isWS = (c) => c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0;
const isDelim = (c) => c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37;

export class Ref { constructor(n, g) { this.n = n; this.g = g; } }
export class Name { constructor(s) { this.s = s; } toString() { return this.s; } }
const nm = (v) => (v instanceof Name ? v.s : null);

/** Tokeniser / object parser over a byte array (latin1 string view kept alongside for searches). */
class Lexer {
  constructor(bytes, pos = 0) { this.b = bytes; this.p = pos; }
  skip() {
    const b = this.b;
    for (;;) {
      while (this.p < b.length && isWS(b[this.p])) this.p++;
      if (b[this.p] === 37) { while (this.p < b.length && b[this.p] !== 10 && b[this.p] !== 13) this.p++; continue; }
      return;
    }
  }
  token() {
    this.skip();
    const b = this.b; if (this.p >= b.length) return null;
    const c = b[this.p];
    if (c === 91 || c === 93 || c === 123 || c === 125) { this.p++; return { k: String.fromCharCode(c) }; }
    if (c === 60 && b[this.p + 1] === 60) { this.p += 2; return { k: '<<' }; }
    if (c === 62 && b[this.p + 1] === 62) { this.p += 2; return { k: '>>' }; }
    if (c === 47) { // name
      let s = ''; this.p++;
      while (this.p < b.length && !isWS(b[this.p]) && !isDelim(b[this.p])) {
        if (b[this.p] === 35) { s += String.fromCharCode(parseInt(String.fromCharCode(b[this.p + 1], b[this.p + 2]), 16)); this.p += 3; } else s += String.fromCharCode(b[this.p++]);
      }
      return { v: new Name(s) };
    }
    if (c === 40) return { v: this.litString() };
    if (c === 60) return { v: this.hexString() };
    let s = '';
    while (this.p < b.length && !isWS(b[this.p]) && !isDelim(b[this.p])) s += String.fromCharCode(b[this.p++]);
    if (!s) { this.p++; return this.token(); }
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(s)) return { v: parseFloat(s), num: true };
    if (s === 'true') return { v: true }; if (s === 'false') return { v: false }; if (s === 'null') return { v: null };
    return { k: s };
  }
  litString() {
    const b = this.b; let depth = 1, out = ''; this.p++;
    while (this.p < b.length) {
      const c = b[this.p++];
      if (c === 92) {
        const n = b[this.p++];
        const map = { 110: '\n', 114: '\r', 116: '\t', 98: '\b', 102: '\f', 40: '(', 41: ')', 92: '\\' };
        if (map[n] !== undefined) out += map[n];
        else if (n >= 48 && n <= 55) { let o = n - 48; for (let k = 0; k < 2 && b[this.p] >= 48 && b[this.p] <= 55; k++) o = o * 8 + b[this.p++] - 48; out += String.fromCharCode(o & 255); }
        else if (n === 13) { if (b[this.p] === 10) this.p++; } else if (n !== 10) out += String.fromCharCode(n);
        continue;
      }
      if (c === 40) depth++;
      else if (c === 41 && --depth === 0) break;
      out += String.fromCharCode(c);
    }
    return out;
  }
  hexString() {
    const b = this.b; let h = ''; this.p++;
    while (this.p < b.length && b[this.p] !== 62) { const c = b[this.p++]; if (!isWS(c)) h += String.fromCharCode(c); }
    this.p++;
    if (h.length % 2) h += '0';
    let out = ''; for (let i = 0; i < h.length; i += 2) out += String.fromCharCode(parseInt(h.slice(i, i + 2), 16));
    return out;
  }
  /** Parse one object (handles `n g R`). */
  object(tok = this.token()) {
    if (!tok) return undefined;
    if (tok.k === '[') { const a = []; for (;;) { const t = this.token(); if (!t || t.k === ']') return a; a.push(this.object(t)); } }
    if (tok.k === '<<') {
      const d = {};
      for (;;) { const t = this.token(); if (!t || t.k === '>>') return d; const key = nm(t.v); if (key == null) continue; d[key] = this.object(); }
    }
    if (tok.num) { // maybe a reference
      if (this.noRef) return tok.v;
      const save = this.p; const t2 = this.token();
      if (t2 && t2.num && Number.isInteger(t2.v)) { const t3 = this.token(); if (t3 && t3.k === 'R') return new Ref(tok.v, t2.v); }
      this.p = save; return tok.v;
    }
    if ('v' in tok) return tok.v;
    return { op: tok.k };
  }
}

async function inflate(bytes) {
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot decompress PDF streams.');
  const ds = new DecompressionStream('deflate');
  const w = ds.writable.getWriter();
  w.write(bytes).catch(() => {}); w.close().catch(() => {});
  const chunks = []; const r = ds.readable.getReader(); let n = 0;
  try { for (;;) { const { value, done } = await r.read(); if (done) break; chunks.push(value); n += value.length; } }
  catch (e) { if (!n) throw e; } // keep what decoded before a damaged tail
  const out = new Uint8Array(n); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

/** Parsed file: objects by number, trailer, and helpers. */
export async function openPDF(bytes) {
  if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
  const s = td(bytes);
  if (!s.startsWith('%PDF')) { const k = s.indexOf('%PDF'); if (k < 0 || k > 1024) throw new Error('Not a PDF file.'); }
  if (/\/Encrypt\s/.test(s)) throw new Error('Encrypted PDF files are not supported.');
  const objs = new Map();
  const re = /(\d+)\s+(\d+)\s+obj\b/g; let m;
  while ((m = re.exec(s))) {
    const L = new Lexer(bytes, m.index + m[0].length);
    let v; try { v = L.object(); } catch { continue; }
    const save = L.p, t = L.token();
    if (t && t.k === 'stream' && v && typeof v === 'object') {
      let p = L.p; if (bytes[p] === 13) p++; if (bytes[p] === 10) p++;
      let len = typeof v.Length === 'number' ? v.Length : -1;
      let end = len >= 0 ? p + len : -1;
      if (end < 0 || end > bytes.length || s.slice(end, end + 30).indexOf('endstream') < 0) { end = s.indexOf('endstream', p); if (end < 0) end = bytes.length; }
      objs.set(+m[1], { dict: v, raw: bytes.subarray(p, end) });
      re.lastIndex = end;
    } else { L.p = save; objs.set(+m[1], { v }); }
  }
  let trailer = {};
  const tk = s.lastIndexOf('trailer');
  if (tk >= 0) { try { trailer = new Lexer(bytes, tk + 7).object() || {}; } catch { trailer = {}; } }
  const pdf = { objs, trailer, bytes };
  // compressed object streams
  for (const [, o] of [...objs]) {
    if (!o.dict || nm(o.dict.Type) !== 'ObjStm') continue;
    let data; try { data = await streamData(pdf, o); } catch { continue; }
    const n = o.dict.N | 0, first = o.dict.First | 0;
    const H = new Lexer(data, 0), heads = [];
    for (let i = 0; i < n; i++) { const a = H.token(), b = H.token(); if (!a || !b) break; heads.push([a.v, b.v]); }
    for (const [num, off] of heads) { if (objs.has(num) && !objs.get(num).fromStm) continue; try { objs.set(num, { v: new Lexer(data, first + off).object(), fromStm: true }); } catch { /* skip */ } }
  }
  if (!trailer.Root) for (const [, o] of objs) if (o.dict && nm(o.dict.Type) === 'XRef' && o.dict.Root) { trailer = o.dict; break; }
  pdf.trailer = trailer;
  return pdf;
}
export function resolve(pdf, v, depth = 0) {
  while (v instanceof Ref && depth++ < 32) { const o = pdf.objs.get(v.n); if (!o) return null; v = o.dict ? o : o.v; }
  return v;
}
const dictOf = (pdf, v) => { const x = resolve(pdf, v); return x && x.dict ? x.dict : x; };
/** Decoded bytes of a stream object ({dict, raw}). */
export async function streamData(pdf, o) {
  let data = o.raw;
  let filters = resolve(pdf, o.dict.Filter); if (!filters) return data;
  if (!Array.isArray(filters)) filters = [filters];
  for (const f of filters) {
    const n = nm(resolve(pdf, f));
    if (n === 'FlateDecode' || n === 'Fl') data = await inflate(data);
    else throw new Error(`PDF stream filter ${n} is not supported.`);
  }
  return data;
}

/** Pages in order: [{ dict, box:[x0,y0,x1,y1], rotate, res }]. */
export function pages(pdf) {
  let root = dictOf(pdf, pdf.trailer.Root);
  if (!root || !root.Pages) for (const [, o] of pdf.objs) { const d = o.dict || o.v; if (d && nm(d.Type) === 'Catalog') { root = d; break; } }
  const out = [], seen = new Set();
  const walk = (ref, inh) => {
    const node = dictOf(pdf, ref); if (!node || seen.has(node)) return; seen.add(node);
    const I = { box: node.MediaBox ? resolve(pdf, node.MediaBox) : inh.box, res: node.Resources ? node.Resources : inh.res, rot: node.Rotate != null ? resolve(pdf, node.Rotate) : inh.rot, crop: node.CropBox ? resolve(pdf, node.CropBox) : inh.crop };
    if (nm(node.Type) === 'Pages' || Array.isArray(resolve(pdf, node.Kids))) { for (const k of resolve(pdf, node.Kids) || []) walk(k, I); return; }
    const box = (I.crop || I.box || [0, 0, 612, 792]).map((x) => Number(resolve(pdf, x)) || 0);
    out.push({ dict: node, box, rotate: ((Number(I.rot) || 0) % 360 + 360) % 360, res: I.res });
  };
  if (root && root.Pages) walk(root.Pages, { box: null, res: null, rot: 0, crop: null });
  if (!out.length) for (const [, o] of pdf.objs) { const d = o.v; if (d && nm(d.Type) === 'Page') out.push({ dict: d, box: (resolve(pdf, d.MediaBox) || [0, 0, 612, 792]).map(Number), rotate: 0, res: d.Resources }); }
  return out;
}

// ------------------------------------------------------------------ content streams
const STD_FONTS = /^(Helvetica|Arial|Times|Courier|Symbol|ZapfDingbats)/i;
const mul = (A, B) => [A[0] * B[0] + A[1] * B[2], A[0] * B[1] + A[1] * B[3], A[2] * B[0] + A[3] * B[2], A[2] * B[1] + A[3] * B[3], A[4] * B[0] + A[5] * B[2] + B[4], A[4] * B[1] + A[5] * B[3] + B[5]];
const ap = (M, x, y) => [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]];
const cmyk = (c, m, y, k) => [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)];
function colorFrom(args) {
  const n = args.filter((a) => typeof a === 'number');
  if (n.length >= 4) return cmyk(n[0], n[1], n[2], n[3]);
  if (n.length === 3) return n.slice(0, 3);
  if (n.length >= 1) return [n[0], n[0], n[0]];
  return [0, 0, 0];
}

/**
 * Vector content of one page: { w, h, paths:[{ pts, closed, stroke:[r,g,b]|null, fill:[r,g,b]|null, lw }],
 * texts:[{ x, y, h, rot, text, color }], skipped:{ text, images } }. Coordinates in points, page lower-left = 0,0,
 * /Rotate applied.
 */
export async function pageContent(pdf, index = 0, opts = {}) {
  const P = pages(pdf)[index]; if (!P) throw new Error(`The PDF has no page ${index + 1}.`);
  const [bx0, by0, bx1, by1] = P.box, W = bx1 - bx0, H = by1 - by0;
  let base = [1, 0, 0, 1, -bx0, -by0];
  if (P.rotate === 90) base = mul(base, [0, -1, 1, 0, 0, W]);
  else if (P.rotate === 180) base = mul(base, [-1, 0, 0, -1, W, H]);
  else if (P.rotate === 270) base = mul(base, [0, 1, -1, 0, H, 0]);
  const out = { w: P.rotate % 180 ? H : W, h: P.rotate % 180 ? W : H, paths: [], texts: [], skipped: { text: 0, images: 0 } };
  const maxPaths = opts.maxPaths || 200000;
  const contents = resolve(pdf, P.dict.Contents);
  const list = Array.isArray(contents) ? contents : contents ? [P.dict.Contents] : [];
  const parts = [];
  for (const c of list) { const o = resolve(pdf, c); if (o && o.raw) parts.push(await streamData(pdf, o)); }
  let len = 0; for (const p of parts) len += p.length + 1;
  const all = new Uint8Array(len); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; all[o++] = 10; }
  await runContent(pdf, all, dictOf(pdf, P.res) || {}, base, out, maxPaths, 0);
  return out;
}

async function runContent(pdf, bytes, res, ctm0, out, maxPaths, depth) {
  const L = new Lexer(bytes); L.noRef = true;
  const gs = { ctm: ctm0, lw: 1, stroke: [0, 0, 0], fill: [0, 0, 0] };
  const stack = [];
  let path = [], cur = null, start = null, args = [];
  const text = { tm: [1, 0, 0, 1, 0, 0], lm: [1, 0, 0, 1, 0, 0], font: null, size: 12, lead: 0, std: false };
  const fonts = dictOf(pdf, res.Font) || {}, xobjs = dictOf(pdf, res.XObject) || {};
  const flat = (p0, p1, p2, p3) => {
    const d = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]) + Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) + Math.hypot(p2[0] - p3[0], p2[1] - p3[1]);
    const n = Math.max(4, Math.min(48, Math.ceil(d / 4)));
    for (let i = 1; i <= n; i++) {
      const t = i / n, u = 1 - t;
      cur.push([u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]]);
    }
  };
  const T = (x, y) => ap(gs.ctm, x, y);
  const last = () => (cur && cur.length ? cur[cur.length - 1] : [0, 0]);
  const scaleOf = (M) => Math.sqrt(Math.abs(M[0] * M[3] - M[1] * M[2])) || 1;
  const finish = (stroke, fill, close) => {
    if (out.paths.length < maxPaths) {
      for (const sp of path) {
        if (sp.pts.length < 2) continue;
        out.paths.push({ pts: sp.pts, closed: sp.closed || (close && true) || !!fill, stroke: stroke ? gs.stroke.slice() : null, fill: fill ? gs.fill.slice() : null, lw: gs.lw * scaleOf(gs.ctm) });
      }
    }
    path = []; cur = null;
  };
  const showText = (s) => {
    if (!text.std || !s) { if (s) out.skipped.text++; return; }
    const M = mul(mul([text.size, 0, 0, text.size, 0, text.rise || 0], text.tm), gs.ctm);
    const p = ap(M, 0, 0), h = Math.hypot(M[2], M[3]) * 0.72 || text.size;
    out.texts.push({ x: p[0], y: p[1], h, rot: Math.atan2(M[1], M[0]), text: s.replace(/[\x00-\x1f]/g, ''), color: gs.fill.slice() });
    const adv = s.length * text.size * 0.5 * (text.hs || 1); // rough advance so following runs do not pile up
    text.tm = mul([1, 0, 0, 1, adv, 0], text.tm);
  };
  for (;;) {
    const tok = L.token(); if (!tok) break;
    if (!tok.k || tok.k === '[' || tok.k === '<<') { args.push(L.object(tok)); continue; }
    const op = tok.k, a = args; args = [];
    const n = (i) => Number(a[i]) || 0;
    switch (op) {
      case 'q': stack.push({ ...gs, stroke: gs.stroke.slice(), fill: gs.fill.slice() }); break;
      case 'Q': if (stack.length) Object.assign(gs, stack.pop()); break;
      case 'cm': gs.ctm = mul([n(0), n(1), n(2), n(3), n(4), n(5)], gs.ctm); break;
      case 'w': gs.lw = n(0); break;
      case 'm': cur = [T(n(0), n(1))]; start = [n(0), n(1)]; path.push({ pts: cur, closed: false }); break;
      case 'l': if (!cur) { cur = [T(0, 0)]; path.push({ pts: cur, closed: false }); } cur.push(T(n(0), n(1))); break;
      case 'c': if (cur) flat(last(), T(n(0), n(1)), T(n(2), n(3)), T(n(4), n(5))); break;
      case 'v': if (cur) flat(last(), last(), T(n(0), n(1)), T(n(2), n(3))); break;
      case 'y': if (cur) flat(last(), T(n(0), n(1)), T(n(2), n(3)), T(n(2), n(3))); break;
      case 'h': if (cur) { path[path.length - 1].closed = true; cur = null; } void start; break;
      case 're': { const x = n(0), y = n(1), w = n(2), hh = n(3); path.push({ pts: [T(x, y), T(x + w, y), T(x + w, y + hh), T(x, y + hh)], closed: true }); cur = null; break; }
      case 'S': finish(true, false, false); break;
      case 's': finish(true, false, true); break;
      case 'f': case 'F': case 'f*': finish(false, true, true); break;
      case 'B': case 'B*': finish(true, true, true); break;
      case 'b': case 'b*': finish(true, true, true); break;
      case 'n': path = []; cur = null; break;
      case 'W': case 'W*': break; // clipping paths are not applied
      case 'G': gs.stroke = [n(0), n(0), n(0)]; break;
      case 'g': gs.fill = [n(0), n(0), n(0)]; break;
      case 'RG': gs.stroke = [n(0), n(1), n(2)]; break;
      case 'rg': gs.fill = [n(0), n(1), n(2)]; break;
      case 'K': gs.stroke = cmyk(n(0), n(1), n(2), n(3)); break;
      case 'k': gs.fill = cmyk(n(0), n(1), n(2), n(3)); break;
      case 'SC': case 'SCN': gs.stroke = colorFrom(a); break;
      case 'sc': case 'scn': gs.fill = colorFrom(a); break;
      case 'BT': text.tm = [1, 0, 0, 1, 0, 0]; text.lm = [1, 0, 0, 1, 0, 0]; break;
      case 'Tf': {
        const fd = dictOf(pdf, fonts[nm(a[0])]); text.size = n(1) || 12;
        const bf = fd ? nm(resolve(pdf, fd.BaseFont)) || '' : '', sub = fd ? nm(resolve(pdf, fd.Subtype)) : '';
        const enc = fd ? resolve(pdf, fd.Encoding) : null;
        text.std = !!fd && (sub === 'Type1' || sub === 'TrueType') && STD_FONTS.test(bf.replace(/^[A-Z]{6}\+/, '')) && !(enc && typeof enc === 'object' && !(enc instanceof Name) && enc.Differences);
        break;
      }
      case 'Tz': text.hs = n(0) / 100; break;
      case 'Ts': text.rise = n(0); break;
      case 'TL': text.lead = n(0); break;
      case 'Td': text.lm = mul([1, 0, 0, 1, n(0), n(1)], text.lm); text.tm = text.lm.slice(); break;
      case 'TD': text.lead = -n(1); text.lm = mul([1, 0, 0, 1, n(0), n(1)], text.lm); text.tm = text.lm.slice(); break;
      case 'Tm': text.lm = [n(0), n(1), n(2), n(3), n(4), n(5)]; text.tm = text.lm.slice(); break;
      case 'T*': text.lm = mul([1, 0, 0, 1, 0, -text.lead], text.lm); text.tm = text.lm.slice(); break;
      case 'Tj': showText(String(a[0] ?? '')); break;
      case "'": text.lm = mul([1, 0, 0, 1, 0, -text.lead], text.lm); text.tm = text.lm.slice(); showText(String(a[0] ?? '')); break;
      case '"': text.lm = mul([1, 0, 0, 1, 0, -text.lead], text.lm); text.tm = text.lm.slice(); showText(String(a[2] ?? '')); break;
      case 'TJ': showText((Array.isArray(a[0]) ? a[0] : []).map((x) => (typeof x === 'string' ? x : (x < -200 ? ' ' : ''))).join('')); break;
      case 'Do': {
        const x = resolve(pdf, xobjs[nm(a[0])]);
        if (!x || !x.dict) break;
        const st = nm(x.dict.Subtype);
        if (st === 'Image') { out.skipped.images++; break; }
        if (st === 'Form' && depth < 8) {
          let data; try { data = await streamData(pdf, x); } catch { break; }
          const fm = (resolve(pdf, x.dict.Matrix) || [1, 0, 0, 1, 0, 0]).map(Number);
          await runContent(pdf, data, dictOf(pdf, x.dict.Resources) || res, mul(fm, gs.ctm), out, maxPaths, depth + 1);
        }
        break;
      }
      case 'BI': { // inline image: skip to EI
        const s = td(bytes.subarray(L.p, Math.min(bytes.length, L.p + 4000000)));
        const k = s.search(/\sEI(\s|$)/); L.p += k < 0 ? s.length : k + 3; out.skipped.images++; break;
      }
      default: break;
    }
  }
}

/** One PDF page as a description of a PDF (page count, sizes) for the attach dialog. */
export async function describePDF(bytes) {
  const pdf = await openPDF(bytes);
  const ps = pages(pdf);
  return { pdf, count: ps.length, sizes: ps.map((p) => { const w = p.box[2] - p.box[0], h = p.box[3] - p.box[1]; return p.rotate % 180 ? [h, w] : [w, h]; }) };
}

// ------------------------------------------------------------------ to 2DCAD objects
let ACI = null;
function palette() {
  if (ACI) return ACI;
  ACI = [];
  for (let i = 1; i <= 255; i++) { const h = aciToHex(i).replace('#', ''); ACI.push([i, parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255]); }
  return ACI;
}
/** Nearest color index for an RGB triple (0..1); black and near-grays map to 7 / 8 / 9. null for near-white. */
export function rgbToAci(c) {
  const [r, g, b] = c;
  if (r > 0.93 && g > 0.93 && b > 0.93) return null;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  if (mx - mn < 0.08) return mx < 0.35 ? 7 : mx < 0.62 ? 8 : 9;
  let best = 7, bd = Infinity;
  for (const [i, R, G2, B] of palette()) { if (i === 7) continue; const d = (R - r) ** 2 + (G2 - g) ** 2 + (B - b) ** 2; if (d < bd) { bd = d; best = i; } }
  return best;
}
export const PT_MM = 25.4 / 72;
/**
 * Block objects for an underlay of a page's content (millimeters, page lower-left at 0,0): polylines for strokes,
 * solid hatches for fills (near-white skipped), text for simple runs.
 */
export function underlayEnts(content, opts = {}) {
  const k = opts.unit || PT_MM, ents = [];
  const P = (p) => [+(p[0] * k).toFixed(6), +(p[1] * k).toFixed(6)];
  let n = 0; const id = () => `u${(n++).toString(36)}`;
  for (const p of content.paths) {
    const pts = p.pts.map(P);
    const dd = []; for (const q of pts) { const l = dd[dd.length - 1]; if (!l || Math.abs(l[0] - q[0]) > 1e-6 || Math.abs(l[1] - q[1]) > 1e-6) dd.push(q); }
    if (dd.length < 2) continue;
    if (p.fill && opts.fills !== false) { const c = rgbToAci(p.fill); if (c != null && dd.length >= 3) ents.push({ id: id(), type: 'hatch', layer: '0', color: c, loops: [dd], pattern: 'SOLID', scale: 1, angle: 0, assoc: false }); }
    if (p.stroke || (!p.fill && !p.stroke)) { const c = rgbToAci(p.stroke || [0, 0, 0]); if (c != null) ents.push({ id: id(), type: 'polyline', layer: '0', color: c, pts: dd, closed: !!p.closed && dd.length > 2 }); }
  }
  if (opts.text !== false) for (const t of content.texts) {
    if (!t.text.trim()) continue;
    const c = rgbToAci(t.color); if (c == null) continue;
    const q = P([t.x, t.y]);
    ents.push({ id: id(), type: 'text', layer: '0', color: c, x: q[0], y: q[1], h: Math.max(0.1, t.h * k), rot: t.rot, text: t.text, align: 'left' });
  }
  return ents;
}

// ------------------------------------------------------------------ clipping (rectangle, block coordinates)
/** Pieces of a polyline inside rect r=[x0,y0,x1,y1] (Liang–Barsky per segment, joined). */
export function clipPolyline(pts, closed, r) {
  const P = closed ? [...pts, pts[0]] : pts, out = []; let curr = null;
  for (let i = 0; i + 1 < P.length; i++) {
    const s = clipSeg(P[i], P[i + 1], r);
    if (!s) { curr = null; continue; }
    if (curr && Math.abs(curr[curr.length - 1][0] - s[0][0]) < 1e-9 && Math.abs(curr[curr.length - 1][1] - s[0][1]) < 1e-9) curr.push(s[1]);
    else { curr = [s[0], s[1]]; out.push(curr); }
  }
  return out;
}
function clipSeg(a, b, r) {
  let t0 = 0, t1 = 1; const dx = b[0] - a[0], dy = b[1] - a[1];
  const pq = [[-dx, a[0] - r[0]], [dx, r[2] - a[0]], [-dy, a[1] - r[1]], [dy, r[3] - a[1]]];
  for (const [p, q] of pq) {
    if (Math.abs(p) < 1e-15) { if (q < 0) return null; continue; }
    const t = q / p;
    if (p < 0) { if (t > t1) return null; if (t > t0) t0 = t; } else { if (t < t0) return null; if (t < t1) t1 = t; }
  }
  return [[a[0] + t0 * dx, a[1] + t0 * dy], [a[0] + t1 * dx, a[1] + t1 * dy]];
}
/** A polygon cut to rect r (Sutherland–Hodgman). */
export function clipPolygon(pts, r) {
  let P = pts.slice();
  const edges = [[(p) => p[0] >= r[0], (a, b) => [r[0], a[1] + (b[1] - a[1]) * (r[0] - a[0]) / (b[0] - a[0])]],
    [(p) => p[0] <= r[2], (a, b) => [r[2], a[1] + (b[1] - a[1]) * (r[2] - a[0]) / (b[0] - a[0])]],
    [(p) => p[1] >= r[1], (a, b) => [a[0] + (b[0] - a[0]) * (r[1] - a[1]) / (b[1] - a[1]), r[1]]],
    [(p) => p[1] <= r[3], (a, b) => [a[0] + (b[0] - a[0]) * (r[3] - a[1]) / (b[1] - a[1]), r[3]]]];
  for (const [inside, cut] of edges) {
    if (!P.length) break;
    const Q = [];
    for (let i = 0; i < P.length; i++) { const a = P[(i + P.length - 1) % P.length], b = P[i]; if (inside(b)) { if (!inside(a)) Q.push(cut(a, b)); Q.push(b); } else if (inside(a)) Q.push(cut(a, b)); }
    P = Q;
  }
  return P;
}
/** Underlay block objects clipped to rect r (block coordinates). */
export function clipEnts(ents, r) {
  const out = [];
  const inR = (p) => p[0] >= r[0] && p[0] <= r[2] && p[1] >= r[1] && p[1] <= r[3];
  for (const e of ents) {
    if (e.type === 'polyline') clipPolyline(e.pts, e.closed, r).forEach((pts, i) => out.push({ ...e, id: `${e.id}~${i}`, pts, closed: false }));
    else if (e.type === 'hatch') { const loops = e.loops.map((L) => clipPolygon(L, r)).filter((L) => L.length >= 3); if (loops.length) out.push({ ...e, loops }); }
    else if (e.type === 'text') { if (inR([e.x, e.y])) out.push(e); }
    else out.push(e);
  }
  return out;
}
