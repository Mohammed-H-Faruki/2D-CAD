// 2DCAD - where automatic saves are kept, so a drawing comes back after a crash, a forced quit or a
// restart. One entry per open drawing with changes: { key, meta: { name, t, session, count }, text }.
//  - in the desktop app: files in the app's data folder (/api/native/autosave*, web/native.js), so
//    there is no size limit and nothing depends on the window's web address;
//  - in a browser: IndexedDB (hundreds of MB), else localStorage (a few MB) as the last resort.
// Copyright (C) 2026 the 2DCAD authors. Licensed under the GNU GPL v3 or later; see LICENSE.

const LS_PREFIX = '2dcad.auto:';
const OLD_KEY = '2dcad.autosave'; // 0.21 and earlier kept one drawing here

const ls = () => { try { return globalThis.localStorage || null; } catch { return null; } };

/** A key for one open drawing: letters, digits and dashes. */
export function newKey() {
  let r = '';
  try { const b = new Uint8Array(8); globalThis.crypto.getRandomValues(b); r = [...b].map((x) => x.toString(16).padStart(2, '0')).join(''); } catch { r = Math.random().toString(16).slice(2, 18); }
  return `d${Date.now().toString(36)}-${r}`;
}
/** This run of the app: its own automatic saves aren't offered back to it. */
export const SESSION = newKey();

// ---------------------------------------------------------------- backends
function nativeBackend() {
  const N = globalThis.window && globalThis.window.__twodcadNative;
  return N && N.autosave ? { kind: 'file', ...N.autosave } : null;
}

function idbBackend() {
  if (typeof indexedDB === 'undefined') return null;
  let dbp = null;
  const db = () => (dbp = dbp || new Promise((res, rej) => {
    const r = indexedDB.open('2dcad-recovery', 1);
    r.onupgradeneeded = () => { try { r.result.createObjectStore('auto'); } catch { /* exists */ } };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error || new Error('IndexedDB could not be opened'));
  }));
  const run = async (mode, fn) => {
    const d = await db();
    return new Promise((res, rej) => {
      const tx = d.transaction('auto', mode); const rq = fn(tx.objectStore('auto'));
      tx.oncomplete = () => res(rq ? rq.result : undefined); tx.onerror = () => rej(tx.error || new Error('IndexedDB error')); tx.onabort = () => rej(tx.error || new Error('IndexedDB: not enough space'));
    });
  };
  return {
    kind: 'browser',
    list: async () => { const all = (await run('readonly', (os) => os.getAll())) || []; return all.map((x) => ({ key: x.key, meta: x.meta })); },
    get: async (key) => { const x = await run('readonly', (os) => os.get(key)); return x ? x.text : null; },
    put: async (key, meta, text) => { await run('readwrite', (os) => os.put({ key, meta, text }, key)); },
    del: async (key) => { await run('readwrite', (os) => os.delete(key)); },
  };
}

function lsBackend() {
  const s = ls(); if (!s) return null;
  const keys = () => { const out = []; for (let i = 0; i < (s.length || 0); i++) { const k = s.key(i); if (k && k.startsWith(LS_PREFIX) && k.endsWith(':meta')) out.push(k.slice(LS_PREFIX.length, -5)); } return out; };
  return {
    kind: 'browser',
    list: async () => keys().map((key) => { let meta = {}; try { meta = JSON.parse(s.getItem(`${LS_PREFIX}${key}:meta`) || '{}'); } catch { /* */ } return { key, meta }; }),
    get: async (key) => s.getItem(`${LS_PREFIX}${key}`),
    put: async (key, meta, text) => {
      try { s.setItem(`${LS_PREFIX}${key}`, text); s.setItem(`${LS_PREFIX}${key}:meta`, JSON.stringify(meta)); } catch (e) { try { s.removeItem(`${LS_PREFIX}${key}`); } catch { /* */ } throw new Error(`the browser's storage is full (${Math.round(text.length / 1e6)} MB drawing)`); }
    },
    del: async (key) => { s.removeItem(`${LS_PREFIX}${key}`); s.removeItem(`${LS_PREFIX}${key}:meta`); },
  };
}

let forced = null;
/** Tests: use this backend ({ list, get, put, del }) instead. */
export function setBackend(b) { forced = b; }
export function backend() { return forced || nativeBackend() || idbBackend() || lsBackend(); }

// ---------------------------------------------------------------- the store
/** Every automatic save there is, newest first, with the old single 0.21 one as key "old". */
export async function list() {
  const b = backend(); let out = [];
  if (b) { try { out = await b.list(); } catch { out = []; } }
  const s = ls();
  try { const o = s && JSON.parse(s.getItem(OLD_KEY) || 'null'); if (o && o.doc) out.push({ key: 'old', meta: { name: o.name || 'Drawing', t: o.t || 0, count: (o.doc.ents || []).length } }); } catch { /* */ }
  return out.filter((x) => x && x.key && x.meta).sort((a, b) => (b.meta.t || 0) - (a.meta.t || 0));
}
/** The entries left by another run of the app (a crash or a forced quit). */
export async function leftOver() { return (await list()).filter((x) => x.meta.session !== SESSION); }
/** The drawing of one entry (parsed), or null. */
export async function read(key) {
  if (key === 'old') { try { const o = JSON.parse(ls().getItem(OLD_KEY) || 'null'); return o && o.doc ? o.doc : null; } catch { return null; } }
  const b = backend(); if (!b) return null;
  const t = await b.get(key); if (!t) return null;
  return JSON.parse(t);
}
export async function write(key, meta, text) {
  const b = backend(); if (!b) throw new Error('there is no storage for automatic saves');
  await b.put(key, { ...meta, session: SESSION, t: meta.t || Date.now() }, text);
  return b.kind;
}
export async function remove(key) {
  if (!key) return;
  if (key === 'old') { try { ls().removeItem(OLD_KEY); } catch { /* */ } return; }
  const b = backend(); if (!b) return;
  try { await b.del(key); } catch { /* gone already */ }
}

/** A quick fingerprint of a long text, to skip a save when nothing changed. */
export function fingerprint(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return `${s.length}:${h}`;
}
