// 2DCAD LISP — value types shared by the reader, the evaluator and the built-in functions.
//
// Values: nil = null (also the empty list) · T = the symbol T · integers = BigInt (32-bit, as LISP integers are)
// · reals = JS numbers · strings = JS strings · symbols = Sym · lists = non-empty JS arrays, a dotted tail in
// `list.dot` (so the pair (a . b) is [a] with dot = b) · entity names = Ename · selection sets = PickSet
// · built-in functions = Subr · user functions = Lambda · open files = LFile.

export class Sym { constructor(name) { this.name = name; } toString() { return this.name; } }
const SYMS = new Map();
/** The one symbol with this name (names are not case sensitive, kept upper case). */
export function sym(name) { const k = String(name).toUpperCase(); let s = SYMS.get(k); if (!s) { s = new Sym(k); SYMS.set(k, s); } return s; }
export const T = sym('T');
export const S = {
  QUOTE: sym('QUOTE'), FUNCTION: sym('FUNCTION'), LAMBDA: sym('LAMBDA'), SLASH: sym('/'), PAUSE: sym('PAUSE'), ERROR: sym('*ERROR*'),
};

export class Ename { constructor(id, sub = null) { this.id = id; this.sub = sub; } }  // sub: attribute index, or 'seqend'
export class PickSet { constructor(ids = []) { this.ids = ids; this.n = ++PickSet.count; } }
PickSet.count = 0;
export class Subr { constructor(name, fn, special = false) { this.name = name; this.fn = fn; this.special = special; } }
export class Lambda { constructor(params, locals, body, name = null) { this.params = params; this.locals = locals; this.body = body; this.name = name; } }
export class LFile { constructor(name, mode, text = '') { this.name = name; this.mode = mode; this.lines = mode === 'r' ? String(text).split(/\r?\n/) : []; this.pos = 0; this.buf = mode === 'a' ? String(text) : ''; this.open = true; } }

/** An error raised by LISP code or a built-in; msg is the text handed to *error*. */
export class LispError extends Error { constructor(msg) { super(msg); this.lisp = true; } }
/** (exit) / (quit). */
export const QUIT_MSG = 'quit / exit abort';
/** Esc pressed while a LISP function was asking for input. */
export const CANCEL_MSG = 'Function cancelled';

export const isInt = (v) => typeof v === 'bigint';
export const isReal = (v) => typeof v === 'number';
export const isNum = (v) => typeof v === 'bigint' || typeof v === 'number';
export const isStr = (v) => typeof v === 'string';
export const isList = (v) => v === null || Array.isArray(v);
export const isCons = (v) => Array.isArray(v);
export const truthy = (v) => v !== null && v !== undefined && v !== false;
export const bool = (b) => (b ? T : null);
export const int = (n) => BigInt.asIntN(32, typeof n === 'bigint' ? n : BigInt(Math.trunc(Number(n)) || 0));
export const num = (v) => (typeof v === 'bigint' ? Number(v) : v);

/** A proper list from a JS array (nil when empty). */
export const list = (arr) => (arr && arr.length ? arr : null);
/** JS array of a list's elements (the dotted tail is dropped). */
export const items = (v) => (v === null || v === undefined ? [] : Array.isArray(v) ? v : [v]);
export function cons(a, b) {
  if (b === null) return [a];
  if (Array.isArray(b)) { const r = [a, ...b]; if (b.dot !== undefined) r.dot = b.dot; return r; }
  const r = [a]; r.dot = b; return r;
}
export const car = (v) => (Array.isArray(v) ? v[0] : null);
export function cdr(v) {
  if (!Array.isArray(v)) return null;
  if (v.length === 1) return v.dot !== undefined ? v.dot : null;
  const r = v.slice(1); if (v.dot !== undefined) r.dot = v.dot; return r;
}
export const pair = (a, b) => cons(a, b);
export const isPair = (v) => Array.isArray(v) && v.dot !== undefined;

/** A point list (x y) or (x y z) → [x, y] numbers, or null. */
export function toPt(v) {
  if (!Array.isArray(v) || v.dot !== undefined || v.length < 2 || v.length > 3 || !v.every(isNum)) return null;
  return [num(v[0]), num(v[1])];
}
export const fromPt = (p, z = false) => (z ? [Number(p[0]), Number(p[1]), 0] : [Number(p[0]), Number(p[1])]);

export function typeName(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Sym) return 'SYM';
  if (typeof v === 'bigint') return 'INT';
  if (typeof v === 'number') return 'REAL';
  if (typeof v === 'string') return 'STR';
  if (Array.isArray(v)) return 'LIST';
  if (v instanceof Ename) return 'ENAME';
  if (v instanceof PickSet) return 'PICKSET';
  if (v instanceof Subr) return 'SUBR';
  if (v instanceof Lambda) return 'USUBR';
  if (v instanceof LFile) return 'FILE';
  if (v && v.vlaErr) return 'VL-CATCH-ALL-APPLY-ERROR';
  return 'SYM';
}
