// 2DCAD - the picture files of a drawing. A DWG or DXF drawing refers to its pictures by file name; the
// desktop app reads them from beside the drawing when it opens, and writes them beside it when it saves
// (never over another file). In a web page there is no folder to use: pictures then show as frames.
// Copyright (C) 2026 the 2DCAD authors. Licensed under the GNU GPL v3 or later; see LICENSE.
import { dataUrlBytes, imageSize } from './r9geom.js';

/** Every picture object of a drawing: model, layouts and blocks. */
export function imageEnts(doc) {
  const out = [], seen = new Set();
  const lists = [doc.ents || [], doc._model || [], ...(doc.layouts || []).map((l) => (l && l.ents) || []), ...Object.values(doc.blocks || {}).map((b) => (b && b.ents) || [])];
  for (const L of lists) { if (seen.has(L)) continue; seen.add(L); for (const e of L) if (e && e.type === 'image') out.push(e); }
  return out;
}

const MIME = { png: 'image/png', jpeg: 'image/jpeg' };
function sniff(b) {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif';
  if (b[0] === 0x42 && b[1] === 0x4d) return 'image/bmp';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57) return 'image/webp';
  if ((b[0] === 0x49 && b[1] === 0x49) || (b[0] === 0x4d && b[1] === 0x4d)) return 'image/tiff';
  return '';
}
/** Bytes → data: URL ('' when the bytes are not a picture a page can show). */
export function bytesToDataUrl(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const mime = sniff(b);
  if (!mime || mime === 'image/tiff') return '';
  let bin = '';
  for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  const b64 = typeof btoa === 'function' ? btoa(bin) : Buffer.from(bin, 'binary').toString('base64');
  return `data:${mime};base64,${b64}`;
}
const extOf = (src) => { const m = /^data:image\/(png|jpe?g|gif|bmp|webp)/i.exec(String(src || '')); return m ? (m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase()) : 'png'; };
const baseOf = (p) => String(p || '').replace(/^.*[\\/]/, '');

/**
 * Loads the pictures a drawing names from beside it. id: the drawing's file id in the desktop app.
 * → { loaded, missing: [file names] }. Pictures that are not found keep their file name (a save writes it back).
 */
export async function loadPictures(doc, id, fetchFn = globalThis.fetch) {
  const res = { loaded: 0, missing: [] };
  const todo = imageEnts(doc).filter((e) => e.file && !e.src);
  if (!todo.length) return res;
  const cache = new Map();
  for (const e of todo) {
    const key = String(e.file).toLowerCase();
    if (!cache.has(key)) {
      cache.set(key, (async () => {
        if (id == null) return '';
        try {
          const r = await fetchFn(`/api/native/image-in?id=${encodeURIComponent(id)}&path=${encodeURIComponent(e.file)}`);
          if (!r.ok) return '';
          return bytesToDataUrl(new Uint8Array(await r.arrayBuffer()));
        } catch { return ''; }
      })());
    }
    const url = await cache.get(key);
    if (url) {
      e.src = url;
      const sz = imageSize(dataUrlBytes(url) || []);
      if (sz && !(e.pw > 0 && e.ph > 0)) { e.pw = sz.w; e.ph = sz.h; }
      res.loaded++;
    } else if (!res.missing.includes(baseOf(e.file))) res.missing.push(baseOf(e.file));
  }
  return res;
}

/**
 * Writes the pictures of a drawing beside the file it is being saved as, before the drawing itself.
 * id: the file being written; srcId: the file the drawing was opened from (pictures still in that folder
 * keep their names). → { files: Map(entity id → file name for the drawing), unsaved: n pictures that are
 * not written (no folder to write to, or the write failed) }.
 */
export async function placePictures(doc, id, srcId, fetchFn = globalThis.fetch) {
  const files = new Map();
  let unsaved = 0;
  const done = new Map(); // src → file, so a picture used twice is written once
  for (const e of imageEnts(doc)) {
    if (!e.src) continue; // not loaded: its file name stays as it was
    if (id == null) { if (!e.file) unsaved++; continue; }
    if (done.has(e.src)) { files.set(e.id, done.get(e.src)); continue; }
    const want = e.file ? baseOf(e.file) : `${String(e.name || 'image').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 60) || 'image'}.${extOf(e.src)}`;
    const bytes = dataUrlBytes(e.src);
    if (!bytes || !bytes.length) { unsaved++; continue; }
    const q = `id=${encodeURIComponent(id)}&name=${encodeURIComponent(want)}${srcId != null && e.file ? `&from=${encodeURIComponent(srcId)}&file=${encodeURIComponent(e.file)}` : ''}`;
    try {
      const r = await fetchFn(`/api/native/image-out?${q}`, { method: 'POST', body: bytes });
      if (!r.ok) { unsaved++; continue; }
      const j = await r.json();
      if (j && j.file) { files.set(e.id, String(j.file)); done.set(e.src, String(j.file)); } else unsaved++;
    } catch { unsaved++; }
  }
  return { files, unsaved };
}

export { MIME };
