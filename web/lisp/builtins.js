// 2DCAD LISP — built-in functions that don't touch the drawing: numbers, lists, strings, symbols, output, files.
import { Sym, sym, T, Ename, PickSet, Subr, Lambda, LFile, LispError, isInt, isNum, isStr, isList, isCons, truthy, bool, int, num, list, items, cons, car, cdr, typeName } from './types.js';
import { readAt, show, fmtReal } from './reader.js';
import { SILENT } from './eval.js';

const err = (m) => { throw new LispError(m); };
const what = (v) => (v === null ? 'nil' : show(v));
export function needNum(fn, v) { if (!isNum(v)) err(`${fn} needs a number, not ${what(v)}`); return v; }
export function needInt(fn, v) { if (!isInt(v)) err(`${fn} needs a whole number, not ${what(v)}`); return v; }
export function needStr(fn, v) { if (!isStr(v)) err(`${fn} needs a string, not ${what(v)}`); return v; }
export function needList(fn, v) { if (!isList(v)) err(`${fn} needs a list, not ${what(v)}`); return v; }
const n = num;
const TAU = Math.PI * 2;

/** Numeric fold keeping whole numbers whole while every argument is one. */
function arith(fn, a, op, opI, unit) {
  a.forEach((v) => needNum(fn, v));
  if (!a.length) return unit;
  if (a.every(isInt)) return a.slice(1).reduce((x, y) => int(opI(x, y)), a[0]);
  return a.slice(1).reduce((x, y) => op(n(x), n(y)), n(a[0]));
}
function cmp(fn, a, test) {
  if (!a.length) err(`${fn} needs at least one argument`);
  const nums = a.every(isNum), strs = a.every(isStr);
  if (!nums && !strs) err(`${fn} compares numbers or strings, not ${a.map(what).join(' and ')}`);
  for (let i = 0; i + 1 < a.length; i++) { const x = nums ? n(a[i]) : a[i], y = nums ? n(a[i + 1]) : a[i + 1]; if (!test(x, y)) return null; }
  return T;
}

export function equal(a, b, fuzz = 0) {
  if (isNum(a) && isNum(b)) return Math.abs(n(a) - n(b)) <= fuzz;
  if (a instanceof Ename && b instanceof Ename) return a.id === b.id && a.sub === b.sub;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!equal(a[i], b[i], fuzz)) return false;
    if (a.dot === undefined && b.dot === undefined) return true;
    return equal(a.dot ?? null, b.dot ?? null, fuzz);
  }
  return a === b;
}
const eq = (a, b) => a === b || (isNum(a) && isNum(b) && typeof a === typeof b && a === b) || (a instanceof Ename && b instanceof Ename && a.id === b.id && a.sub === b.sub);

// ------------------------------------------------------------------ wcmatch
function wcPart(p) {
  let neg = false, i = 0, re = '';
  if (p[0] === '~') { neg = true; i = 1; }
  for (; i < p.length; i++) {
    const c = p[i];
    if (c === '`' && i + 1 < p.length) { re += p[++i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); continue; }
    if (c === '#') re += '[0-9]';
    else if (c === '@') re += '[A-Za-z]';
    else if (c === '.') re += '[^A-Za-z0-9]';
    else if (c === '*') re += '[\\s\\S]*';
    else if (c === '?') re += '[\\s\\S]';
    else if (c === '[') {
      const j = p.indexOf(']', i + 2); if (j < 0) { re += '\\['; continue; }
      let body = p.slice(i + 1, j); let nb = false; if (body[0] === '~') { nb = true; body = body.slice(1); }
      re += `[${nb ? '^' : ''}${body.replace(/[\\\]^]/g, '\\$&')}]`; i = j;
    } else re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return { re: new RegExp(`^${re}$`), neg };
}
/** Wild-card match as programs for CAD expect: comma-separated patterns, # @ . * ? ~ [..] and ` escapes. */
export function wcmatch(str, pat) {
  const parts = []; let cur = '';
  for (let i = 0; i < pat.length; i++) { if (pat[i] === '`' && i + 1 < pat.length) { cur += pat[i] + pat[i + 1]; i++; continue; } if (pat[i] === ',') { parts.push(cur); cur = ''; } else cur += pat[i]; }
  parts.push(cur);
  return parts.some((p) => { const { re, neg } = wcPart(p); return re.test(str) !== neg; });
}

// ------------------------------------------------------------------ number formatting (rtos / angtos)
function trimZeros(s) { return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s; }
function gcdI(a, b) { while (b) [a, b] = [b, a % b]; return a; }
function fraction(x, prec) { // x ≥ 0 → "w n/d" with d = 2^prec
  const d = 2 ** Math.max(0, Math.min(8, prec)); let w = Math.floor(x), f = Math.round((x - w) * d);
  if (f === d) { w++; f = 0; }
  if (!f) return `${w}`;
  const g = gcdI(f, d); return w ? `${w} ${f / g}/${d / g}` : `${f / g}/${d / g}`;
}
export function rtos(x, mode = 2, prec = 4, zin = 0) {
  const neg = x < 0; const a = Math.abs(x); let s;
  switch (mode) {
    case 1: { s = a.toExponential(prec).replace(/e([+-])(\d)$/, 'e$10$2').toUpperCase(); if (zin & 8) s = s.replace(/\.?0+E/, 'E'); break; }
    case 3: { const ft = Math.floor(a / 12), inch = a - ft * 12; let t = inch.toFixed(prec); if (zin & 8) t = trimZeros(t); s = `${ft}'-${t}"`; break; }
    case 4: { const ft = Math.floor(a / 12), inch = a - ft * 12; s = `${ft}'-${fraction(inch, prec)}"`; break; }
    case 5: s = fraction(a, prec); break;
    default: s = a.toFixed(Math.max(0, Math.min(15, prec))); if (zin & 8) s = trimZeros(s); if (zin & 4 && s.startsWith('0.')) s = s.slice(1);
  }
  return neg && /[1-9]/.test(s) ? `-${s}` : s;
}
export function angtos(r, mode = 0, prec = 0) {
  let a = r % TAU; if (a < 0) a += TAU;
  const d = (a * 180) / Math.PI;
  switch (mode) {
    case 1: { let dd = Math.floor(d), mm = Math.floor((d - dd) * 60), ss = ((d - dd) * 60 - mm) * 60; if (ss > 59.9999995) { ss = 0; mm++; } if (mm === 60) { mm = 0; dd++; }
      const ps = Math.max(0, prec - 4); if (prec <= 0) return `${Math.round(d)}d`; if (prec <= 2) return `${dd}d${Math.round((d - dd) * 60)}'`; return `${dd}d${mm}'${ss.toFixed(ps)}"`; }
    case 2: return `${((a * 200) / Math.PI).toFixed(prec)}g`;
    case 3: return `${a.toFixed(prec)}r`;
    case 4: { // surveyor's units: N 45d0' E
      const az = (90 - d + 360) % 360; const ns = az <= 90 || az >= 270 ? 'N' : 'S'; let b = ns === 'N' ? (az >= 270 ? 360 - az : az) : Math.abs(180 - az); const ew = az > 0 && az < 180 ? 'E' : az > 180 ? 'W' : '';
      if (b < 1e-9) return ns; if (Math.abs(b - 90) < 1e-9) return az < 180 ? 'E' : 'W';
      return `${ns} ${prec <= 0 ? `${Math.round(b)}d` : `${Math.floor(b)}d${Math.round((b - Math.floor(b)) * 60)}'`} ${ew}`; }
    default: return d.toFixed(prec);
  }
}
export function distof(s, mode) {
  const t = String(s).trim();
  const fi = /^([-+]?\d+(?:\.\d+)?)'\s*-?\s*(?:(\d+(?:\.\d+)?)(?:\s+(\d+)\/(\d+))?|(\d+)\/(\d+))?"?$/.exec(t);
  if (fi && (mode == null || mode >= 3 || t.includes("'"))) { const ft = parseFloat(fi[1]); let inch = fi[2] ? parseFloat(fi[2]) : 0; if (fi[3]) inch += fi[3] / fi[4]; if (fi[5]) inch += fi[5] / fi[6]; return (ft < 0 || fi[1][0] === '-' ? -1 : 1) * (Math.abs(ft) * 12 + inch); }
  const fr = /^([-+]?)(?:(\d+)\s+)?(\d+)\/(\d+)"?$/.exec(t);
  if (fr) return (fr[1] === '-' ? -1 : 1) * ((fr[2] ? +fr[2] : 0) + fr[3] / fr[4]);
  const inch = /^([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)"$/.exec(t); if (inch) return parseFloat(inch[1]);
  if (/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(t)) return parseFloat(t);
  return null;
}
export function angtof(s, mode = 0) {
  const t = String(s).trim().toLowerCase();
  const num1 = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/;
  if (mode === 3 || /r$/.test(t)) { const m = num1.exec(t); return m ? parseFloat(m[0]) : null; }
  if (mode === 2 || /g$/.test(t)) { const m = num1.exec(t); return m ? (parseFloat(m[0]) * Math.PI) / 200 : null; }
  const dms = /^([-+]?\d+(?:\.\d+)?)d(?:(\d+(?:\.\d+)?)')?(?:(\d+(?:\.\d+)?)")?$/.exec(t);
  if (dms) return (((Math.abs(+dms[1]) + (dms[2] ? +dms[2] / 60 : 0) + (dms[3] ? +dms[3] / 3600 : 0)) * (dms[1][0] === '-' ? -1 : 1)) * Math.PI) / 180;
  const sv = /^([ns])\s*(\d+(?:\.\d+)?)d?(?:(\d+)')?\s*([ew])$/.exec(t);
  if (sv) { const b = +sv[2] + (sv[3] ? sv[3] / 60 : 0); let az = sv[1] === 'n' ? (sv[4] === 'e' ? b : 360 - b) : (sv[4] === 'e' ? 180 - b : 180 + b); const d = (90 - az + 360) % 360; return (d * Math.PI) / 180; }
  const m = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/.exec(t);
  return m ? (parseFloat(t) * Math.PI) / 180 : null;
}

// ------------------------------------------------------------------ install
export function installCore(I) {
  const D = (name, fn) => I.def(name, fn);
  // numbers
  D('+', (a) => arith('+', a, (x, y) => x + y, (x, y) => x + y, 0n));
  D('*', (a) => arith('*', a, (x, y) => x * y, (x, y) => x * y, 0n));
  D('-', (a) => { if (a.length === 1) { needNum('-', a[0]); return isInt(a[0]) ? int(-a[0]) : -a[0]; } return arith('-', a, (x, y) => x - y, (x, y) => x - y, 0n); });
  D('/', (a) => {
    a.forEach((v) => needNum('/', v));
    if (!a.length) return 0n;
    if (a.length === 1) return a[0];
    let acc = a[0];
    for (const y of a.slice(1)) {
      if (n(y) === 0) err('divide by zero');
      acc = isInt(acc) && isInt(y) ? int(acc / y) : n(acc) / n(y);
    }
    return acc;
  });
  D('1+', (a) => (isInt(needNum('1+', a[0])) ? int(a[0] + 1n) : a[0] + 1));
  D('1-', (a) => (isInt(needNum('1-', a[0])) ? int(a[0] - 1n) : a[0] - 1));
  D('ABS', (a) => (isInt(needNum('abs', a[0])) ? (a[0] < 0n ? int(-a[0]) : a[0]) : Math.abs(a[0])));
  D('MIN', (a) => { a.forEach((v) => needNum('min', v)); if (!a.length) return 0n; const m = Math.min(...a.map(n)); return a.every(isInt) ? BigInt(m) : m; });
  D('MAX', (a) => { a.forEach((v) => needNum('max', v)); if (!a.length) return 0n; const m = Math.max(...a.map(n)); return a.every(isInt) ? BigInt(m) : m; });
  D('REM', (a) => { a.forEach((v) => needNum('rem', v)); if (!a.length) return 0n; return a.slice(1).reduce((x, y) => { if (n(y) === 0) err('divide by zero'); return isInt(x) && isInt(y) ? x % y : n(x) % n(y); }, a[0]); });
  D('GCD', (a) => { needInt('gcd', a[0]); needInt('gcd', a[1]); let x = a[0] < 0n ? -a[0] : a[0], y = a[1] < 0n ? -a[1] : a[1]; while (y) [x, y] = [y, x % y]; return x; });
  D('FIX', (a) => int(Math.trunc(n(needNum('fix', a[0])))));
  D('FLOAT', (a) => n(needNum('float', a[0])));
  D('SQRT', (a) => { const x = n(needNum('sqrt', a[0])); if (x < 0) err('sqrt of a negative number'); return Math.sqrt(x); });
  D('SIN', (a) => Math.sin(n(needNum('sin', a[0]))));
  D('COS', (a) => Math.cos(n(needNum('cos', a[0]))));
  D('ATAN', (a) => (a.length > 1 ? Math.atan2(n(needNum('atan', a[0])), n(needNum('atan', a[1]))) : Math.atan(n(needNum('atan', a[0])))));
  D('EXPT', (a) => { needNum('expt', a[0]); needNum('expt', a[1]); return isInt(a[0]) && isInt(a[1]) && a[1] >= 0n ? int(a[0] ** a[1]) : n(a[0]) ** n(a[1]); });
  D('EXP', (a) => Math.exp(n(needNum('exp', a[0]))));
  D('LOG', (a) => { const x = n(needNum('log', a[0])); if (x <= 0) err('log of zero or a negative number'); return Math.log(x); });
  D('LOGAND', (a) => a.reduce((x, y) => x & needInt('logand', y), -1n));
  D('LOGIOR', (a) => a.reduce((x, y) => x | needInt('logior', y), 0n));
  D('~', (a) => int(~needInt('~', a[0])));
  D('LSH', (a) => { const x = needInt('lsh', a[0]), k = Number(a[1] ?? 0n); return int(k >= 0 ? BigInt.asUintN(32, x) << BigInt(k) : BigInt.asUintN(32, x) >> BigInt(-k)); });
  D('BOOLE', (a) => { const op = Number(needInt('boole', a[0])); return a.slice(2).reduce((x, y) => { needInt('boole', y); let r = 0n; for (let b = 0n; b < 32n; b++) { const i = (x >> b) & 1n, j = (y >> b) & 1n; if ((op >> Number(i * 2n + j)) & 1) r |= 1n << b; } return int(r); }, needInt('boole', a[1])); });
  D('NUMBERP', (a) => bool(isNum(a[0])));
  D('MINUSP', (a) => bool(n(needNum('minusp', a[0])) < 0));
  D('ZEROP', (a) => bool(n(needNum('zerop', a[0])) === 0));
  // comparison
  D('=', (a) => cmp('=', a, (x, y) => x === y));
  D('/=', (a) => cmp('/=', a, (x, y) => x !== y));
  D('<', (a) => cmp('<', a, (x, y) => x < y));
  D('>', (a) => cmp('>', a, (x, y) => x > y));
  D('<=', (a) => cmp('<=', a, (x, y) => x <= y));
  D('>=', (a) => cmp('>=', a, (x, y) => x >= y));
  D('EQ', (a) => bool(eq(a[0], a[1])));
  D('EQUAL', (a) => bool(equal(a[0] ?? null, a[1] ?? null, a[2] != null ? n(a[2]) : 0)));
  D('NOT', (a) => bool(!truthy(a[0])));
  I.alias('NULL', 'NOT');
  D('ATOM', (a) => bool(!isCons(a[0])));
  D('LISTP', (a) => bool(isList(a[0])));
  D('VL-CONSP', (a) => bool(isCons(a[0])));
  D('TYPE', (a) => { const t = typeName(a[0]); return t ? sym(t) : null; });
  D('VL-SYMBOLP', (a) => bool(a[0] instanceof Sym || a[0] === T));
  D('VL-SYMBOL-NAME', (a) => { if (!(a[0] instanceof Sym)) err(`vl-symbol-name needs a symbol, not ${what(a[0])}`); return a[0].name; });
  // lists
  D('CAR', (a) => car(needList('car', a[0])));
  D('CDR', (a) => cdr(needList('cdr', a[0])));
  for (const path of ['AA', 'AD', 'DA', 'DD', 'AAA', 'AAD', 'ADA', 'ADD', 'DAA', 'DAD', 'DDA', 'DDD', 'ADDD', 'DDDD']) {
    const fn = `C${path}R`;
    D(fn, (a) => { let v = a[0]; for (let i = path.length - 1; i >= 0; i--) { needList(fn.toLowerCase(), v); v = path[i] === 'A' ? car(v) : cdr(v); } return v ?? null; });
  }
  D('CONS', (a) => cons(a[0], a[1] ?? null));
  D('LIST', (a) => list(a.slice()));
  D('APPEND', (a) => { const out = []; for (const l of a) out.push(...items(needList('append', l))); return list(out); });
  D('LENGTH', (a) => BigInt(items(needList('length', a[0])).length));
  D('VL-LIST-LENGTH', (a) => (isList(a[0]) && !(a[0] && a[0].dot !== undefined) ? BigInt(items(a[0]).length) : null));
  D('NTH', (a) => { const i = Number(needInt('nth', a[0])); const l = items(needList('nth', a[1])); return i >= 0 && i < l.length ? l[i] : null; });
  D('REVERSE', (a) => list(items(needList('reverse', a[0])).slice().reverse()));
  D('LAST', (a) => { const l = items(needList('last', a[0])); return l.length ? l[l.length - 1] : null; });
  D('MEMBER', (a) => { const l = items(needList('member', a[1])); const i = l.findIndex((x) => equal(x, a[0])); return i < 0 ? null : list(l.slice(i)); });
  D('ASSOC', (a) => { for (const e of items(needList('assoc', a[1]))) if (isCons(e) && equal(e[0], a[0])) return e; return null; });
  D('SUBST', (a) => { const rep = (v) => (equal(v, a[1]) ? a[0] : Array.isArray(v) ? Object.assign(v.map(rep), v.dot !== undefined ? { dot: rep(v.dot) } : {}) : v); return rep(a[2] ?? null); });
  D('VL-REMOVE', (a) => list(items(needList('vl-remove', a[1])).filter((x) => !equal(x, a[0]))));
  D('VL-POSITION', (a) => { const i = items(needList('vl-position', a[1])).findIndex((x) => equal(x, a[0])); return i < 0 ? null : BigInt(i); });
  D('VL-LIST*', (a) => { if (a.length === 1) return a[0]; let r = a[a.length - 1]; for (let i = a.length - 2; i >= 0; i--) r = cons(a[i], r); return r; });
  D('VL-SORT', async (a, I) => { const l = items(needList('vl-sort', a[0])).slice(); return list(await msort(l, (x, y) => I.apply(a[1], [x, y]))); });
  D('VL-SORT-I', async (a, I) => { const l = items(needList('vl-sort-i', a[0])).map((v, i) => [v, i]); const r = await msort(l, (x, y) => I.apply(a[1], [x[0], y[0]])); return list(r.map((p) => BigInt(p[1]))); });
  D('ACAD_STRLSORT', (a) => list(items(needList('acad_strlsort', a[0])).slice().sort((x, y) => (x < y ? -1 : x > y ? 1 : 0))));
  const pred = (name, keep, pick) => D(name, async (a, I) => { const l = items(needList(name.toLowerCase(), a[1])); const out = []; for (let i = 0; i < l.length; i++) { const t = truthy(await I.apply(a[0], [l[i]])); if (pick) { if (t === keep) return list(l.slice(i)); } else if (t === keep) out.push(l[i]); } return pick ? null : list(out); });
  pred('VL-REMOVE-IF', false, false); pred('VL-REMOVE-IF-NOT', true, false); pred('VL-MEMBER-IF', true, true); pred('VL-MEMBER-IF-NOT', false, true);
  D('VL-SOME', async (a, I) => { const ls = a.slice(1).map(items); const k = Math.min(...ls.map((l) => l.length)); for (let i = 0; i < k; i++) { const v = await I.apply(a[0], ls.map((l) => l[i])); if (truthy(v)) return v; } return null; });
  D('VL-EVERY', async (a, I) => { const ls = a.slice(1).map(items); const k = Math.min(...ls.map((l) => l.length)); for (let i = 0; i < k; i++) if (!truthy(await I.apply(a[0], ls.map((l) => l[i])))) return null; return T; });
  // strings
  D('STRCAT', (a) => a.map((s) => needStr('strcat', s)).join(''));
  D('STRLEN', (a) => BigInt(a.reduce((k, s) => k + needStr('strlen', s).length, 0)));
  D('SUBSTR', (a) => { const s = needStr('substr', a[0]), st = Number(needInt('substr', a[1])); if (st < 1) err('substr starts at position 1'); return a[2] != null ? s.substr(st - 1, Math.max(0, Number(needInt('substr', a[2])))) : s.slice(st - 1); });
  D('STRCASE', (a) => (truthy(a[1]) ? needStr('strcase', a[0]).toLowerCase() : needStr('strcase', a[0]).toUpperCase()));
  D('ATOI', (a) => { const m = /^\s*[-+]?\d+/.exec(needStr('atoi', a[0])); return m ? int(parseInt(m[0], 10)) : 0n; });
  D('ATOF', (a) => { const m = /^\s*[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(needStr('atof', a[0])); return m ? parseFloat(m[0]) : 0; });
  D('ITOA', (a) => needInt('itoa', a[0]).toString());
  D('CHR', (a) => String.fromCharCode(Number(needInt('chr', a[0]))));
  D('ASCII', (a) => BigInt(needStr('ascii', a[0]).length ? a[0].charCodeAt(0) : 0));
  D('READ', (a) => { const r = readAt(needStr('read', a[0] ?? ''), 0); return r ? r[0] : null; });
  D('WCMATCH', (a) => bool(wcmatch(needStr('wcmatch', a[0]), needStr('wcmatch', a[1]))));
  D('VL-STRING-SEARCH', (a) => { const i = needStr('vl-string-search', a[1]).indexOf(needStr('vl-string-search', a[0]), a[2] != null ? Number(a[2]) : 0); return i < 0 ? null : BigInt(i); });
  D('VL-STRING-SUBST', (a) => { const s = needStr('vl-string-subst', a[2]), pat = needStr('vl-string-subst', a[1]); const i = s.indexOf(pat, a[3] != null ? Number(a[3]) : 0); return i < 0 ? s : s.slice(0, i) + needStr('vl-string-subst', a[0]) + s.slice(i + pat.length); });
  const trimSet = (set, s, left, right) => { let i = 0, j = s.length; if (left) while (i < j && set.includes(s[i])) i++; if (right) while (j > i && set.includes(s[j - 1])) j--; return s.slice(i, j); };
  D('VL-STRING-TRIM', (a) => trimSet(needStr('vl-string-trim', a[0]), needStr('vl-string-trim', a[1]), true, true));
  D('VL-STRING-LEFT-TRIM', (a) => trimSet(needStr('vl-string-left-trim', a[0]), needStr('vl-string-left-trim', a[1]), true, false));
  D('VL-STRING-RIGHT-TRIM', (a) => trimSet(needStr('vl-string-right-trim', a[0]), needStr('vl-string-right-trim', a[1]), false, true));
  D('VL-STRING-POSITION', (a) => { const s = needStr('vl-string-position', a[1]), ch = String.fromCharCode(Number(needInt('vl-string-position', a[0]))); const i = truthy(a[3]) ? s.lastIndexOf(ch, a[2] != null ? Number(a[2]) : undefined) : s.indexOf(ch, a[2] != null ? Number(a[2]) : 0); return i < 0 ? null : BigInt(i); });
  D('VL-STRING-TRANSLATE', (a) => { const from = needStr('vl-string-translate', a[0]), to = needStr('vl-string-translate', a[1]); return [...needStr('vl-string-translate', a[2])].map((c) => { const i = from.indexOf(c); return i < 0 ? c : to[Math.min(i, to.length - 1)] ?? c; }).join(''); });
  D('VL-STRING->LIST', (a) => list([...needStr('vl-string->list', a[0])].map((c) => BigInt(c.charCodeAt(0)))));
  D('VL-LIST->STRING', (a) => items(a[0]).map((c) => String.fromCharCode(Number(c))).join(''));
  D('VL-PRINC-TO-STRING', (a) => show(a[0] ?? null, false));
  D('VL-PRIN1-TO-STRING', (a) => show(a[0] ?? null, true));
  D('VL-FILENAME-BASE', (a) => needStr('vl-filename-base', a[0]).replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, ''));
  D('VL-FILENAME-EXTENSION', (a) => { const m = /\.[^.\\/]*$/.exec(needStr('vl-filename-extension', a[0])); return m ? m[0] : null; });
  D('VL-FILENAME-DIRECTORY', (a) => { const m = /^(.*)[\\/][^\\/]*$/.exec(needStr('vl-filename-directory', a[0])); return m ? m[1] : ''; });
  D('SNVALID', (a) => bool(/^[^<>/\\":;?*|,=`]{1,255}$/.test(needStr('snvalid', a[0])) && (truthy(a[1]) || !a[0].includes('|'))));
  D('RTOS', (a, I) => { const x = n(needNum('rtos', a[0])); const mode = a[1] != null ? Number(a[1]) : Number(I.host.getVar ? I.host.getVar('LUNITS') ?? 2 : 2); const prec = a[2] != null ? Number(a[2]) : Number(I.host.getVar ? I.host.getVar('LUPREC') ?? 4 : 4); return rtos(x, mode, prec, Number(I.host.getVar ? I.host.getVar('DIMZIN') ?? 0 : 0)); });
  D('ANGTOS', (a, I) => { const x = n(needNum('angtos', a[0])); const mode = a[1] != null ? Number(a[1]) : Number(I.host.getVar ? I.host.getVar('AUNITS') ?? 0 : 0); const prec = a[2] != null ? Number(a[2]) : Number(I.host.getVar ? I.host.getVar('AUPREC') ?? 0 : 0); return angtos(x, mode, prec); });
  D('DISTOF', (a) => distof(needStr('distof', a[0]), a[1] != null ? Number(a[1]) : null));
  D('ANGTOF', (a) => angtof(needStr('angtof', a[0]), a[1] != null ? Number(a[1]) : 0));
  // output
  const out = (I, v, quoted) => { I.write(show(v ?? null, quoted)); return v ?? null; };
  D('PRINC', (a, I) => (a.length ? (a[1] instanceof LFile ? fileWrite(a[1], show(a[0], false), a[0]) : out(I, a[0], false)) : SILENT));
  D('PRIN1', (a, I) => (a.length ? (a[1] instanceof LFile ? fileWrite(a[1], show(a[0], true), a[0]) : out(I, a[0], true)) : SILENT));
  D('PRINT', (a, I) => { if (!a.length) return SILENT; if (a[1] instanceof LFile) return fileWrite(a[1], `\n${show(a[0], true)} `, a[0]); I.write('\n'); out(I, a[0], true); I.write(' '); return a[0]; });
  D('PROMPT', (a, I) => { I.write(needStr('prompt', a[0])); return null; });
  D('TERPRI', (a, I) => { I.write('\n'); return null; });
  D('ALERT', (a, I) => { const t = show(a[0] ?? '', false); I.flush(); if (I.host.alert) I.host.alert(t); else I.emit(t); return null; });
  D('VER', () => '2DCAD LISP 1.0');
  // environment (kept in the browser)
  const envKey = (k) => `2dcad.env.${String(k).toUpperCase()}`;
  D('GETENV', (a) => { try { const v = globalThis.localStorage && globalThis.localStorage.getItem(envKey(needStr('getenv', a[0]))); return v == null ? null : v; } catch { return null; } });
  D('SETENV', (a) => { try { if (globalThis.localStorage) globalThis.localStorage.setItem(envKey(needStr('setenv', a[0])), needStr('setenv', a[1])); } catch { /* */ } return a[1]; });
  // files: read the .lsp/.txt files the user loaded, write into memory (the app may offer them for download)
  D('OPEN', (a, I) => {
    const name = needStr('open', a[0]), mode = needStr('open', a[1]).toLowerCase()[0];
    if (!'rwa'.includes(mode)) err('open takes the mode "r", "w" or "a"');
    const key = baseName(name); const txt = I.files ? I.files.get(key) : undefined;
    if (mode === 'r' && txt === undefined) return null;
    return new LFile(name, mode, txt ?? '');
  });
  D('CLOSE', (a, I) => { const f = a[0]; if (!(f instanceof LFile)) err('close needs an open file'); if (f.open && f.mode !== 'r') { if (!I.files) I.files = new Map(); I.files.set(baseName(f.name), f.buf); if (I.host.saveFile) I.host.saveFile(f.name, f.buf); } f.open = false; return null; });
  D('READ-LINE', (a) => { const f = a[0]; if (!(f instanceof LFile) || f.mode !== 'r') err('read-line needs a file opened with "r"'); if (f.pos >= f.lines.length || (f.pos === f.lines.length - 1 && f.lines[f.pos] === '')) return null; return f.lines[f.pos++]; });
  D('READ-CHAR', (a) => { const f = a[0]; if (!(f instanceof LFile) || f.mode !== 'r') return null; const all = f.lines.join('\n'); f.cpos = f.cpos ?? 0; return f.cpos < all.length ? BigInt(all.charCodeAt(f.cpos++)) : null; });
  D('WRITE-LINE', (a, I) => { if (a[1] instanceof LFile) { fileWrite(a[1], `${needStr('write-line', a[0])}\n`); return a[0]; } I.write(`${needStr('write-line', a[0])}\n`); return a[0]; });
  D('WRITE-CHAR', (a, I) => { const ch = String.fromCharCode(Number(needInt('write-char', a[0]))); if (a[1] instanceof LFile) fileWrite(a[1], ch); else I.write(ch); return a[0]; });
  D('FINDFILE', (a, I) => { const k = baseName(needStr('findfile', a[0])); return I.files && I.files.has(k) ? k : null; });
  D('VL-FILE-DIRECTORY-P', () => null);
  // things that need a host but do nothing useful in a browser
  for (const nm of ['VL-LOAD-COM', 'VL-LOAD-REACTORS', 'TEXTSCR', 'GRAPHSCR', 'TEXTPAGE', 'GRCLEAR', 'REDRAW', 'GRDRAW', 'GRVECS', 'GRTEXT', 'MENUCMD', 'REGAPP', 'VL-ARX-IMPORT', 'VL-DOC-EXPORT', 'VL-DOC-IMPORT', 'SETFUNHELP', 'AUTOARXLOAD', 'AUTOLOAD']) D(nm, () => null);
  void Subr; void Lambda; void PickSet; void fmtReal;
}
function fileWrite(f, text, ret) { if (!f.open || f.mode === 'r') err('this file is not open for writing'); f.buf += text; return ret === undefined ? text : ret; }
export const baseName = (p) => String(p).replace(/^.*[\\/]/, '').toLowerCase();

async function msort(arr, less) { // stable merge sort with an async "less than" test
  if (arr.length < 2) return arr;
  const m = arr.length >> 1, a = await msort(arr.slice(0, m), less), b = await msort(arr.slice(m), less), out = [];
  let i = 0, j = 0;
  while (i < a.length && j < b.length) { if (truthy(await less(b[j], a[i]))) out.push(b[j++]); else out.push(a[i++]); }
  return out.concat(a.slice(i), b.slice(j));
}
