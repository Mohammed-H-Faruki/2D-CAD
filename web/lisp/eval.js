// 2DCAD LISP — the evaluator. Dynamic scope as in classic LISP for CAD: a function's arguments and its locals
// (after the "/" in its argument list) are bound on entry and put back on exit; everything else is global.
import { Sym, sym, S, T, Subr, Lambda, LispError, QUIT_MSG, CANCEL_MSG, items, list, truthy, isList, int } from './types.js';
import { readAll, show } from './reader.js';

export const SILENT = sym(''); // what (princ) returns: prints as nothing at the Command prompt
const YIELD_EVERY = 4000;
const sleep0 = () => new Promise((r) => setTimeout(r, 0));

export class Interp {
  constructor(host = {}) {
    this.g = new Map();      // symbol → value (functions live here too)
    this.host = host;        // { print(line), …CAD hooks, see cad.js }
    this.out = '';           // text printed by princ & co. that has no line end yet
    this.steps = 0; this.catchDepth = 0; this.aborted = false; this.depth = 0;
    this.protect = new Set();
  }
  get(s) { const v = this.g.get(s); return v === undefined ? null : v; }
  set(s, v) { if (v === null || v === undefined) this.g.delete(s); else this.g.set(s, v); return v; }
  def(name, fn, special = false) { const s = sym(name); this.g.set(s, new Subr(s.name, fn, special)); this.protect.add(s); }
  alias(name, other) { this.g.set(sym(name), this.g.get(sym(other))); }

  // ---------------------------------------------------------------- output
  write(text) {
    this.out += String(text);
    const parts = this.out.split('\n');
    this.out = parts.pop();
    for (const p of parts) this.emit(p);
  }
  flush() { if (this.out) { const t = this.out; this.out = ''; this.emit(t); } }
  emit(line) { if (this.host.print) this.host.print(line); }

  // ---------------------------------------------------------------- evaluation
  async tick() {
    if (++this.steps % YIELD_EVERY === 0) { await sleep0(); }
    if (this.aborted) { this.aborted = false; throw new LispError(CANCEL_MSG); }
  }

  async eval(x) {
    if (x instanceof Sym) return x === T ? T : this.get(x);
    if (!Array.isArray(x)) return x === undefined ? null : x;
    await this.tick();
    const head = x[0];
    let f;
    if (head instanceof Sym) {
      f = this.g.get(head);
      if (f === undefined || f === null) {
        if (/^(VLAX|VLA|VLR)-/.test(head.name)) throw new LispError(`${head.name} belongs to the ActiveX (COM) interface, which 2DCAD does not have; use entget, entmod and the other ent… functions instead`);
        throw new LispError(`${head.name} is not a function (nothing is defined under that name)`);
      }
      if (f instanceof Subr && f.special) return f.fn(this, x.slice(1));
    } else f = await this.eval(head);
    const args = [];
    for (let i = 1; i < x.length; i++) args.push(await this.eval(x[i]));
    return this.apply(f, args, head);
  }

  async progn(body) { let v = null; for (const f of body) v = await this.eval(f); return v; }

  /** Turn a defun-q style list ((args / locals) body…) into a function. */
  listFn(v) { return Array.isArray(v) && isList(v[0]) ? makeLambda(v[0], v.slice(1), null) : null; }

  async apply(f, args, head = null) {
    if (f instanceof Sym) { head = f; f = this.get(f); }
    if (Array.isArray(f) && f[0] === S.LAMBDA) f = makeLambda(f[1], f.slice(2), null);
    if (f instanceof Subr) {
      if (f.special) throw new LispError(`${f.name} can't be applied to evaluated arguments`);
      return f.fn(args, this);
    }
    if (!(f instanceof Lambda)) {
      const lf = this.listFn(f);
      if (!lf) throw new LispError(`${head instanceof Sym ? head.name : show(f)} is not a function`);
      f = lf;
    }
    const nm = f.name || 'the function';
    if (args.length < f.params.length) throw new LispError(`too few arguments for ${nm}`);
    if (args.length > f.params.length) throw new LispError(`too many arguments for ${nm}`);
    if (++this.depth > 3000) { this.depth = 0; throw new LispError('the program went too deep (endless recursion?)'); }
    const saved = [];
    const bind = (s, v) => { saved.push([s, this.g.has(s) ? this.g.get(s) : undefined]); this.set(s, v); };
    f.params.forEach((s, i) => bind(s, args[i]));
    for (const s of f.locals) bind(s, null);
    try { return await this.progn(f.body); }
    catch (e0) {
      const e = toLispError(e0);
      // *error* runs where the error happened, with every function's variables still in place
      if (!e.handled && this.catchDepth === 0) { e.handled = true; await this.callErrorFn(e); }
      throw e;
    } finally {
      this.depth--;
      for (let i = saved.length - 1; i >= 0; i--) { const [s, v] = saved[i]; if (v === undefined) this.g.delete(s); else this.g.set(s, v); }
    }
  }

  /** The message text of anything thrown. */
  static msgOf(e) {
    if (e && e.lisp) return e.message;
    if (e && e.cancel) return CANCEL_MSG;
    if (typeof e === 'symbol') return CANCEL_MSG; // the app's own cancel signal
    if (e && e.message) return e.message;
    return String(e);
  }

  async callErrorFn(e) {
    const msg = Interp.msgOf(e);
    const h = this.get(S.ERROR);
    this.flush();
    if (h instanceof Lambda || h instanceof Subr || this.listFn(h)) {
      try { await this.apply(h, [msg]); } catch (e2) { if (!e2.handled) this.emit(`; error in the *error* handler: ${Interp.msgOf(e2)}`); }
      this.flush();
      return;
    }
    if (msg === QUIT_MSG) return;
    this.emit(`; error: ${msg}`);
  }

  /** Run a piece of LISP from the outside (a typed expression, a loaded file, a command); errors end here. */
  async top(fn) {
    this.depth = 0; this.aborted = false;
    try { return { ok: true, value: await fn() }; }
    catch (e0) {
      const e = toLispError(e0);
      if (!e.handled) { e.handled = true; await this.callErrorFn(e); }
      return { ok: false, error: e.message, cancel: e.message === CANCEL_MSG };
    } finally { this.flush(); }
  }

  /** Evaluate every form of a text in turn. */
  async evalText(text) { let v = null; for (const f of readAll(text)) v = await this.eval(f); return v; }
}

/** Anything thrown (the app's cancel signal, a JS error) as a LispError. */
export function toLispError(e) {
  if (e && e.lisp) return e;
  const le = new LispError(Interp.msgOf(e));
  if (typeof e === 'symbol' || (e && e.cancel)) le.cancel = true;
  return le;
}

// ------------------------------------------------------------------ special forms
export function makeLambda(argList, body, name) {
  const params = [], locals = []; let afterSlash = false;
  for (const a of items(argList)) {
    if (!(a instanceof Sym)) throw new LispError(`${show(a)} can't be used as an argument name`);
    if (a === S.SLASH) { afterSlash = true; continue; }
    (afterSlash ? locals : params).push(a);
  }
  return new Lambda(params, locals, body, name);
}
const needSym = (v, what) => { if (!(v instanceof Sym) || v === T) throw new LispError(`${what}: ${show(v)} is not a variable name`); return v; };

export function installSpecial(I) {
  I.def('QUOTE', (I, a) => (a.length ? a[0] : null), true);
  I.def('FUNCTION', async (I, a) => (Array.isArray(a[0]) && a[0][0] === S.LAMBDA ? makeLambda(a[0][1], a[0].slice(2), null) : a[0] instanceof Sym ? I.get(a[0]) : a[0]), true);
  I.def('LAMBDA', (I, a) => makeLambda(a[0], a.slice(1), null), true);
  I.def('SETQ', async (I, a) => {
    if (a.length % 2) throw new LispError('setq needs a value for every variable');
    let v = null;
    for (let i = 0; i < a.length; i += 2) { const s = needSym(a[i], 'setq'); v = await I.eval(a[i + 1]); I.set(s, v); }
    return v;
  }, true);
  I.def('DEFUN', (I, a) => {
    const s = needSym(a[0], 'defun');
    if (!isList(a[1])) throw new LispError(`defun ${s.name}: the argument list is missing`);
    I.set(s, makeLambda(a[1], a.slice(2), s.name));
    if (I.host.onDefun) I.host.onDefun(s.name);
    return s;
  }, true);
  I.def('DEFUN-Q', (I, a) => {
    const s = needSym(a[0], 'defun-q');
    I.set(s, [a[1] ?? null, ...a.slice(2)]);
    if (I.host.onDefun) I.host.onDefun(s.name);
    return s;
  }, true);
  I.def('DEFUN-Q-LIST-REF', (a, I) => I.get(needSym(a[0], 'defun-q-list-ref')));
  I.def('DEFUN-Q-LIST-SET', (a, I) => { I.set(needSym(a[0], 'defun-q-list-set'), a[1]); if (I.host.onDefun) I.host.onDefun(a[0].name); return a[0]; });
  I.def('PROGN', (I, a) => I.progn(a), true);
  I.def('IF', async (I, a) => {
    if (a.length < 2 || a.length > 3) throw new LispError('if takes a test, a then-part and an optional else-part');
    return truthy(await I.eval(a[0])) ? I.eval(a[1]) : a.length > 2 ? I.eval(a[2]) : null;
  }, true);
  I.def('COND', async (I, a) => {
    for (const cl of a) {
      if (!Array.isArray(cl)) throw new LispError('each cond clause is a list');
      const t = await I.eval(cl[0]);
      if (truthy(t)) return cl.length > 1 ? I.progn(cl.slice(1)) : t;
    }
    return null;
  }, true);
  I.def('WHILE', async (I, a) => { let v = null; while (truthy(await I.eval(a[0]))) v = await I.progn(a.slice(1)); return v; }, true);
  I.def('REPEAT', async (I, a) => {
    const n = await I.eval(a[0]);
    if (typeof n !== 'bigint') throw new LispError(`repeat needs a whole number, not ${show(n)}`);
    let v = null; for (let i = 0n; i < n; i++) v = await I.progn(a.slice(1)); return v;
  }, true);
  I.def('FOREACH', async (I, a) => {
    const s = needSym(a[0], 'foreach');
    const lst = await I.eval(a[1]);
    if (!isList(lst)) throw new LispError(`foreach needs a list, not ${show(lst)}`);
    const had = I.g.has(s), old = I.g.get(s);
    let v = null;
    try { for (const it of items(lst)) { I.set(s, it); v = await I.progn(a.slice(2)); } }
    finally { if (had) I.g.set(s, old); else I.g.delete(s); }
    return v;
  }, true);
  I.def('AND', async (I, a) => { for (const f of a) if (!truthy(await I.eval(f))) return null; return T; }, true);
  I.def('OR', async (I, a) => { for (const f of a) if (truthy(await I.eval(f))) return T; return null; }, true);
  I.def('EVAL', (a, I) => I.eval(a[0]));
  I.def('APPLY', (a, I) => I.apply(a[0], items(a[1])));
  I.def('MAPCAR', async (a, I) => {
    const f = a[0], ls = a.slice(1).map(items);
    if (!ls.length) throw new LispError('mapcar needs a function and at least one list');
    const n = Math.min(...ls.map((l) => l.length)), out = [];
    for (let i = 0; i < n; i++) out.push(await I.apply(f, ls.map((l) => l[i])));
    return list(out);
  });
  I.def('EXIT', () => { throw new LispError(QUIT_MSG); });
  I.alias('QUIT', 'EXIT');
  I.def('VL-CATCH-ALL-APPLY', async (a, I) => {
    I.catchDepth++;
    try { return await I.apply(a[0], items(a[1])); }
    catch (e) { return { vlaErr: true, msg: Interp.msgOf(e) }; }
    finally { I.catchDepth--; }
  });
  I.def('VL-CATCH-ALL-ERROR-P', (a) => (a[0] && a[0].vlaErr ? T : null));
  I.def('VL-CATCH-ALL-ERROR-MESSAGE', (a) => (a[0] && a[0].vlaErr ? a[0].msg : null));
  I.set(sym('PI'), Math.PI);
  I.set(S.PAUSE, '\\');
  I.def('BOUNDP', (a, I) => (a[0] instanceof Sym && I.g.has(a[0]) && I.g.get(a[0]) !== null ? T : null));
  I.def('SET', (a, I) => I.set(needSym(a[0], 'set'), a[1]));
  I.def('ATOMS-FAMILY', (a, I) => {
    const names = [...I.g.keys()].map((s) => s.name);
    if (a[1] != null) return list(items(a[1]).map((n) => (names.includes(String(n).toUpperCase()) ? (a[0] === 1n || a[0] === 1 ? String(n).toUpperCase() : sym(n)) : null)));
    return list(names.map((n) => (a[0] === 1n || a[0] === 1 ? n : sym(n))));
  });
  I.def('VL-SYMBOL-VALUE', (a, I) => I.get(needSym(a[0], 'vl-symbol-value')));
  void int;
}
