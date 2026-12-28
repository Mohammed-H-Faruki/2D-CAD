// Fake DOM for test/phase1.test.mjs: like r9-dom.mjs, plus a localStorage (kept in a JSON file when
// TWODCAD_LS_FILE is set, so a second run of the app finds what the first one left, as after a restart)
// and a record of every markup string the app puts into the page (innerHTML / insertAdjacentHTML).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

export const HTML_LOG = [];
const lsFile = process.env.TWODCAD_LS_FILE || '';
const store = new Map(lsFile && existsSync(lsFile) ? Object.entries(JSON.parse(readFileSync(lsFile, 'utf8') || '{}')) : []);
const persist = () => { if (lsFile) writeFileSync(lsFile, JSON.stringify(Object.fromEntries(store))); };
export const storage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { store.set(k, String(v)); persist(); }, removeItem: (k) => { store.delete(k); persist(); },
  get length() { return store.size; }, key: (i) => [...store.keys()][i] ?? null, clear: () => { store.clear(); persist(); },
};

function fakeEl(tag = 'div') {
  const kids = [];
  const listeners = {};
  let html = '';
  const el = {
    tagName: tag.toUpperCase(), style: {}, dataset: {}, hidden: false, value: '', textContent: '', childNodes: kids,
    get innerHTML() { return html; }, set innerHTML(v) { html = String(v); if (html) HTML_LOG.push(html); },
    insertAdjacentHTML(pos, v) { HTML_LOG.push(String(v)); },
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    appendChild(c) { kids.push(c); return c; }, append(...c) { kids.push(...c); }, prepend(...c) { kids.unshift(...c); }, removeChild(c) { kids.splice(kids.indexOf(c), 1); },
    get firstChild() { return kids[0]; }, remove() {}, replaceWith() {}, focus() {}, blur() {}, select() {}, setAttribute(k, v) { this[k] = v; }, getAttribute(k) { return this[k] ?? null; }, removeAttribute(k) { delete this[k]; }, hasAttribute(k) { return k in this; },
    click() { const ev = { target: this, preventDefault() {}, stopPropagation() {} }; this.dispatch('click', ev); if (typeof this.onclick === 'function') this.onclick(ev); },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); }, removeEventListener() {}, dispatch(t, e) { (listeners[t] || []).forEach((f) => f(e)); },
    querySelector: () => fakeEl(), querySelectorAll: () => [], closest: () => null, contains: () => false,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 }),
    setPointerCapture() {}, releasePointerCapture() {}, scrollTop: 0, scrollHeight: 0, offsetHeight: 10, offsetWidth: 10, scrollIntoView() {},
    getContext: () => new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ width: 10 })), set: (o, k, v) => { o[k] = v; return true; } }),
  };
  return el;
}
const els = {};
const docL = {};
globalThis.document = {
  querySelector: (s) => (els[s] = els[s] || fakeEl(s === '#cv' || s === '#ov' ? 'canvas' : s === '#cmd' ? 'input' : 'div')),
  querySelectorAll: () => [], createElement: (t) => fakeEl(t), createTextNode: (t) => ({ t, textContent: t }), addEventListener: (t, f) => { (docL[t] = docL[t] || []).push(f); }, removeEventListener: (t, f) => { const a = docL[t] || []; const i = a.indexOf(f); if (i >= 0) a.splice(i, 1); }, body: fakeEl('body'), title: '',
  getElementById: () => null, activeElement: null,
};
globalThis.localStorage = storage;
globalThis.window = { addEventListener() {}, removeEventListener() {}, devicePixelRatio: 1, innerWidth: 1200, innerHeight: 800, localStorage: storage };
globalThis.requestAnimationFrame = (f) => setTimeout(f, 0);
globalThis.ResizeObserver = class { observe() {} };
globalThis.fetch = () => Promise.reject(new Error('offline'));
globalThis.confirm = () => true;
const realSetInterval = globalThis.setInterval; globalThis.setInterval = (f, t) => { const id = realSetInterval(f, t); id.unref?.(); return id; };

export const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
export let L = null;
export async function boot() { await import('../web/app.js'); L = globalThis.window.twodcad; for (const k of ['#help', '#dialog']) if (els[k] && els[k].hidden === false && !els[k].innerHTML) els[k].hidden = true; return L; }
export const type = async (...xs) => { for (const x of xs) { L.submitInput(x); await tick(); } };
export const press = async (key, x = {}) => { for (const f of docL.keydown || []) f({ key, target: document.querySelector('#cmd'), ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, preventDefault() {}, stopPropagation() {}, ...x }); await tick(); };
