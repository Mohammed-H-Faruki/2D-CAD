// Shared fake DOM for the round 9 UI tests: boots web/app.js and types into its command line.

function fakeEl(tag = 'div') {
  const kids = [];
  const listeners = {};
  return {
    tagName: tag.toUpperCase(), style: {}, dataset: {}, hidden: false, value: '', textContent: '', innerHTML: '', childNodes: kids,
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    appendChild(c) { kids.push(c); return c; }, append(...c) { kids.push(...c); }, removeChild(c) { kids.splice(kids.indexOf(c), 1); },
    get firstChild() { return kids[0]; }, remove() {}, replaceWith() {}, focus() {}, select() {}, setAttribute(k, v) { this[k] = v; },
    click() { const ev = { target: this, preventDefault() {}, stopPropagation() {} }; this.dispatch('click', ev); if (typeof this.onclick === 'function') this.onclick(ev); },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); }, dispatch(t, e) { (listeners[t] || []).forEach((f) => f(e)); },
    querySelector: () => fakeEl(), querySelectorAll: () => [], closest: () => null, contains: () => false,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 }),
    setPointerCapture() {}, scrollTop: 0, scrollHeight: 0, offsetHeight: 10,
    getContext: () => new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ width: 10 })), set: (o, k, v) => { o[k] = v; return true; } }),
  };
}
const els = {};
globalThis.document = {
  querySelector: (s) => (els[s] = els[s] || fakeEl(s === '#cv' || s === '#ov' ? 'canvas' : s === '#cmd' ? 'input' : 'div')),
  querySelectorAll: () => [], createElement: (t) => fakeEl(t), createTextNode: (t) => ({ t }), addEventListener: (t, f) => { (docL[t] = docL[t] || []).push(f); }, removeEventListener: (t, f) => { const a = docL[t] || []; const i = a.indexOf(f); if (i >= 0) a.splice(i, 1); }, body: fakeEl('body'), title: '',
};
const docL = {};
globalThis.window = { addEventListener() {}, devicePixelRatio: 1, innerWidth: 1200, innerHeight: 800 };
globalThis.requestAnimationFrame = (f) => setTimeout(f, 0);
globalThis.ResizeObserver = class { observe() {} };
globalThis.fetch = () => Promise.reject(new Error('offline'));
const realSetInterval = globalThis.setInterval; globalThis.setInterval = (f, t) => { const id = realSetInterval(f, t); id.unref?.(); return id; };



export const tick = () => new Promise((r) => setTimeout(r, 5));
export let L = null;
export async function boot() { await import('../web/app.js'); L = globalThis.window.twodcad; for (const k of ['#help', '#dialog']) if (els[k] && els[k].hidden === false && !els[k].innerHTML) els[k].hidden = true; return L; }
export const type = async (...xs) => { for (const x of xs) { L.submitInput(x); await tick(); } };
export const near = (a, b, t = 1e-6) => Math.abs(a - b) <= t;
export const fresh = async () => { await type('E', 'all', ''); };
export const last = (t) => [...L.doc.ents].reverse().find((e) => !t || e.type === t);
export const all = (t) => L.doc.ents.filter((e) => e.type === t);
/** Press a key on the page (document keydown), e.g. press('Escape'). */
export const press = async (key, x = {}) => { for (const f of docL.keydown || []) f({ key, target: document.querySelector('#cmd'), ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, preventDefault() {}, stopPropagation() {}, ...x }); await tick(); };
