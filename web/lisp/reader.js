// 2DCAD LISP — reader (text → values) and printer (values → text).
import { sym, S, Sym, Ename, PickSet, Subr, Lambda, LFile, LispError, int } from './types.js';

const DELIM = new Set(['(', ')', '"', "'", ';', ' ', '\t', '\n', '\r', '\f', '\v']);
const NUM_RE = /^[+-]?(?:\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)$/;
const INT_RE = /^[+-]?\d+$/;

/** Skip blanks and comments (; to end of line, ;| … |; and #| … |#). Returns the new index. */
function skip(s, i) {
  for (;;) {
    while (i < s.length && /\s/.test(s[i])) i++;
    if (s[i] === ';' && s[i + 1] === '|') { const j = s.indexOf('|;', i + 2); i = j < 0 ? s.length : j + 2; continue; }
    if (s[i] === '#' && s[i + 1] === '|') { const j = s.indexOf('|#', i + 2); i = j < 0 ? s.length : j + 2; continue; }
    if (s[i] === ';') { while (i < s.length && s[i] !== '\n') i++; continue; }
    return i;
  }
}

function readString(s, i) { // s[i] is the opening quote
  let out = ''; i++;
  while (i < s.length && s[i] !== '"') {
    let ch = s[i++];
    if (ch === '\\' && i < s.length) {
      const e = s[i++];
      if (e === 'n') ch = '\n'; else if (e === 'r') ch = '\r'; else if (e === 't') ch = '\t'; else if (e === 'e') ch = '\x1b';
      else if (/[0-7]/.test(e)) { let o = e; while (o.length < 3 && /[0-7]/.test(s[i])) o += s[i++]; ch = String.fromCharCode(parseInt(o, 8)); }
      else ch = e; // \\ \" and anything else stand for themselves
    }
    out += ch;
  }
  if (i >= s.length) throw new LispError('the text ends inside a string (a closing " is missing)');
  return [out, i + 1];
}

export function atomOf(tok) {
  if (NUM_RE.test(tok)) {
    if (INT_RE.test(tok)) { const b = BigInt(tok); return b === BigInt.asIntN(32, b) ? b : Number(tok); }
    return Number(tok);
  }
  if (/^nil$/i.test(tok)) return null;
  return sym(tok);
}

/** Read one value starting at i. Returns [value, nextIndex] or null at the end of the text. */
export function readAt(s, i = 0) {
  i = skip(s, i);
  if (i >= s.length) return null;
  const ch = s[i];
  if (ch === ')') throw new LispError('extra right parenthesis');
  if (ch === "'") { const r = readAt(s, i + 1); if (!r) throw new LispError('nothing to quote after \''); return [[S.QUOTE, r[0]], r[1]]; }
  if (ch === '"') return readString(s, i);
  if (ch === '(') {
    const out = []; i++;
    for (;;) {
      i = skip(s, i);
      if (i >= s.length) throw new LispError('the text ends before a list is closed (a ")" is missing)');
      if (s[i] === ')') { i++; break; }
      if (s[i] === '.' && (i + 1 >= s.length || DELIM.has(s[i + 1])) && out.length) { // dotted pair
        const r = readAt(s, i + 1); if (!r) throw new LispError('nothing after the dot of a dotted pair');
        i = skip(s, r[1]); if (s[i] !== ')') throw new LispError('a dotted pair takes one value after the dot');
        i++; out.dot = r[0];
        if (out.dot === null) delete out.dot; // (a . nil) is just (a)
        else if (Array.isArray(out.dot)) { const tail = out.dot; delete out.dot; out.push(...tail); if (tail.dot !== undefined) out.dot = tail.dot; }
        break;
      }
      const r = readAt(s, i); out.push(r[0]); i = r[1];
    }
    return [out.length ? out : null, i];
  }
  let j = i; while (j < s.length && !DELIM.has(s[j])) j++;
  return [atomOf(s.slice(i, j)), j];
}

/** Every top-level value in a text. */
export function readAll(s) {
  const out = []; let i = 0;
  for (;;) { const r = readAt(s, i); if (!r) return out; out.push(r[0]); i = r[1]; }
}

/** How many lists are still open at the end of a text (and whether it ends inside a string). */
export function openDepth(s) {
  let d = 0, i = 0, inStr = false;
  while (i < s.length) {
    const ch = s[i];
    if (inStr) { if (ch === '\\') i++; else if (ch === '"') inStr = false; i++; continue; }
    if (ch === '"') inStr = true;
    else if (ch === ';' && s[i + 1] !== '|') { while (i < s.length && s[i] !== '\n') i++; continue; }
    else if (ch === '(') d++;
    else if (ch === ')') d--;
    i++;
  }
  return { depth: d, inStr };
}

// ------------------------------------------------------------------ printer
export function fmtReal(x) {
  if (!isFinite(x)) return x > 0 ? '1.#INF' : x < 0 ? '-1.#INF' : '-1.#IND';
  if (x === 0) return '0.0';
  let s = x.toPrecision(6);
  if (s.includes('e')) { const [m, e] = s.split('e'); const mm = m.includes('.') ? m.replace(/0+$/, '').replace(/\.$/, '') : m; const n = parseInt(e, 10); return `${mm}e${n < 0 ? '-' : '+'}${String(Math.abs(n)).padStart(2, '0')}`; }
  if (s.includes('.')) { s = s.replace(/0+$/, ''); if (s.endsWith('.')) s += '0'; } else s += '.0';
  return s;
}
const escStr = (t) => `"${t.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t').replace(/\x1b/g, '\\e')}"`;

/** Text of a value: quoted strings (prin1 / print) or raw strings (princ). */
export function show(v, quoted = true) {
  if (v === null || v === undefined) return 'nil';
  if (v === true) return 'T';
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'number') return fmtReal(v);
  if (typeof v === 'string') return quoted ? escStr(v) : v;
  if (v instanceof Sym) return v.name;
  if (Array.isArray(v)) {
    if (v.length === 2 && v[0] === S.QUOTE && v.dot === undefined) return `'${show(v[1], quoted)}`;
    const parts = v.map((x) => show(x, quoted));
    return `(${parts.join(' ')}${v.dot !== undefined ? ` . ${show(v.dot, quoted)}` : ''})`;
  }
  if (v instanceof Ename) return `<Entity name: ${v.id}${v.sub != null ? `:${v.sub}` : ''}>`;
  if (v instanceof PickSet) return `<Selection set: ${v.n}>`;
  if (v instanceof Subr) return `<Subr: ${v.name}>`;
  if (v instanceof Lambda) return `<Function${v.name ? `: ${v.name}` : ''}>`;
  if (v instanceof LFile) return `<File: "${v.name}">`;
  if (v && v.vlaErr) return `<Error: ${v.msg}>`;
  return String(v);
}

export { int };
