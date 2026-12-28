// 2DCAD LISP — functions that work with the drawing and the command line: input (getpoint & co.), (command),
// selection sets, entity access, symbol tables, system variables, geometry helpers.
import { Sym, sym, T, Ename, PickSet, LispError, CANCEL_MSG, isNum, isStr, isInt, isCons, truthy, bool, int, num, list, items, cons, toPt } from './types.js';
import { show } from './reader.js';
import { needNum, needStr, needInt, needList, wcmatch } from './builtins.js';
import { toDxf, attribToDxf, fromDxf, attribFromDxf, grp, passes, OUR_TYPES, TYPE_NAMES } from './entities.js';
import * as G from '../geom.js';
import * as P from '../cmdparse.js';
import { VAR_DEFS } from '../r14lib.js';

const err = (m) => { throw new LispError(m); };
const what = (v) => (v === null || v === undefined ? 'nil' : show(v));
const P3 = (p) => [Number(p[0]), Number(p[1]), 0];
const needPt = (fn, v) => { const p = toPt(v); if (!p) err(`${fn} needs a point, not ${what(v)}`); return p; };
const VTYPE = new Map(VAR_DEFS.map((d) => [d[0], d[2]]));
const REALVARS = new Set(['TEXTSIZE', 'LTSCALE', 'CELTSCALE', 'DIMSCALE', 'VIEWSIZE', 'VIEWTWIST', 'ANGBASE', 'PDSIZE', 'ELEVATION', 'THICKNESS', 'PLINEWID', 'TRACEWID', 'HPSCALE', 'HPANG', 'CHAMFERA', 'CHAMFERB', 'FILLETRAD', 'OFFSETDIST', 'SNAPANG', 'DIMTXT', 'DIMASZ', 'DIMEXE', 'DIMEXO', 'DIMGAP', 'DIMLFAC', 'DIMDLI', 'MSLTSCALE', 'PSLTSCALE', 'CMLSCALE', 'DONUTID', 'DONUTOD', 'POLARANG', 'LENSLENGTH', 'CANNOSCALEVALUE', 'DATE', 'CDATE', 'TDINDWG', 'TDUSRTIMER']);
const OSNAP_WORD = /^_?(non|none|end|endp|endpoint|mid|midpoint|cen|center|qua|quad|quadrant|nod|node|ins|insert|int|intersection|nea|near|nearest|per|perp|tan|app|ext|par|gce|gcen)$/i;
const OSNAP_KEY = (w) => ({ end: 'end', endp: 'end', endpoint: 'end', mid: 'mid', midpoint: 'mid', cen: 'cen', center: 'cen', qua: 'quad', quad: 'quad', quadrant: 'quad', nod: 'node', node: 'node', ins: 'ins', insert: 'ins', int: 'int', intersection: 'int', nea: 'nea', near: 'nea', nearest: 'nea', gce: 'cen', gcen: 'cen' })[w.replace(/^_/, '').toLowerCase()] || null;
const stripCmd = (s) => String(s).trim().replace(/^[_.]+/, '').replace(/^-[_.]+/, '-').toUpperCase();
const stripKw = (s) => String(s).trim().replace(/^_/, '');

// ------------------------------------------------------------------ JS value ↔ LISP value
export function toLisp(v, name = '') {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 1n : 0n;
  if (typeof v === 'number') { const t = VTYPE.get(name); if (t === 'int' || (t !== 'real' && Number.isInteger(v) && !REALVARS.has(name))) return int(v); return v; }
  if (typeof v === 'string') return v;
  if (Array.isArray(v) && v.length >= 2 && v.every((x) => typeof x === 'number')) return v.length === 2 ? [v[0], v[1], 0] : v.slice();
  return show(v);
}
export function fromLisp(v) {
  if (v === null) return 0;
  if (isInt(v)) return Number(v);
  if (isNum(v) || isStr(v)) return v;
  const p = toPt(v); if (p) return p;
  return v === T ? 1 : v;
}

// ------------------------------------------------------------------ keywords (initget)
export function parseKeywords(s) {
  if (!s) return null;
  const words = String(s).trim().split(/\s+/).filter(Boolean);
  const u = words.findIndex((w) => w.startsWith('_'));
  const local = u >= 0 ? words.slice(0, u) : words;
  const global = u >= 0 ? [words[u].slice(1), ...words.slice(u + 1)] : words;
  return { local, global: local.map((w, i) => global[i] || w) };
}
const globalOf = (kw, k) => { let i = kw.local.indexOf(k); if (i < 0) { const m = P.matchKeyword(stripKw(k), kw.local); i = m ? kw.local.indexOf(m) : -1; if (i < 0 && m === null) { const g2 = P.matchKeyword(stripKw(k), kw.global); if (g2) return g2; } } return i >= 0 ? kw.global[i] : k; };

// ------------------------------------------------------------------ (command): commands fed from LISP
const INTERACTIVE = Symbol('interactive'), CMD_CANCEL = { cancel: true, message: CANCEL_MSG };

class CmdSession {
  constructor(H, name, fn) {
    this.H = H; this.name = name; this.queue = []; this.waiter = null; this.done = false; this.interactive = false; this.idle = []; this.error = null;
    this.override = null; this.lines = 0; this.oneLine = name === 'TEXT' || name === 'DTEXT';
    const c = H.ctx(); this.c = c;
    const sc = scriptCtx(c, this);
    this.promise = Promise.resolve().then(() => fn(sc)).catch((e) => { this.error = e; }).finally(() => { this.done = true; if (H.session === this) H.session = null; this.wake(); });
  }
  wake() { const w = this.idle; this.idle = []; for (const f of w) f(); }
  isIdle() { return this.done || (!!this.waiter && !this.queue.length); }
  waitIdle() { return this.isIdle() ? Promise.resolve() : new Promise((r) => this.idle.push(r)); }
  push(it) { if (this.waiter) { const w = this.waiter; this.waiter = null; w(it); } else this.queue.push(it); }
  next() {
    if (this.queue.length) return Promise.resolve(this.queue.shift());
    if (this.interactive) return Promise.resolve(INTERACTIVE);
    return new Promise((r) => { this.waiter = r; this.wake(); });
  }
  /** The LISP program is done (or paused): what the command still asks comes from the user. */
  release() { this.interactive = true; if (this.waiter) { const w = this.waiter; this.waiter = null; w(INTERACTIVE); } }
}

/** A copy of the command context whose prompts are answered from the session's queue. */
function scriptCtx(c, S) {
  const sc = Object.defineProperties({}, Object.getOwnPropertyDescriptors(c));
  const H = S.H;
  const echo = (prompt, text) => { if (H.cmdecho()) c.msg(`${String(prompt || '').replace(/\s+$/, '')} ${text}`); };
  const shown = (it) => { if (isStr(it)) return it; const p = toPt(it); if (p) return `${P.fmt(p[0], 6)},${P.fmt(p[1], 6)}`; if (it instanceof PickSet) return `${it.ids.length} found`; return show(it, false); };
  const last = () => H.lastPt || null;
  const setLast = (p) => { H.lastPt = p.slice(); if (c.setLast) c.setLast(p.slice()); };
  const kwMatch = (s, o) => { const k = stripKw(s); const kws = [...(o.keywords || []), ...(o.hiddenKw || [])]; return kws.length ? P.matchKeyword(k, kws) : null; };
  const snapIt = (pt) => { const ov = S.override; S.override = null; if (!ov || ov === 'none') return pt; const q = H.osnap(pt, [ov]); return q || pt; };
  const ask = (kind, prompt, o) => (kind === 'select' ? c.select(prompt, o) : kind === 'keyword' ? c.keyword(prompt, o.keywords, o.default) : c[kind](prompt, o));

  function convert(kind, it, prompt, o) {
    const s = isStr(it) ? it : null;
    if (s !== null && s.trim() === '') {
      if (kind === 'string') return { v: o.default !== undefined ? o.default : '' };
      return { v: o.default !== undefined ? o.default : null };
    }
    if (s !== null && kind !== 'string') { const k = kwMatch(s, o); if (k) return { v: k }; }
    switch (kind) {
      case 'point': {
        if (s !== null && OSNAP_WORD.test(s.trim())) { const k = OSNAP_KEY(s.trim()); S.override = k || 'none'; return { again: true }; }
        if (o.numbers && isNum(it)) return { v: num(it) };
        if (o.numbers && s !== null && isFinite(P.parseNumber(s))) return { v: P.parseNumber(s) };
        if (o.pattern && s !== null && o.pattern.test(s)) return { v: { text: s } };
        let p = toPt(it);
        if (!p && Array.isArray(it) && it[0] instanceof Ename) p = toPt(it[1]);
        if (!p && s !== null) { const q = P.parsePointInput(s, { last: last(), base: o.base || null }); if (q && q.kind === 'point') p = q.pt; }
        if (!p) return { bad: o.keywords && o.keywords.length ? 'Point or option keyword required.' : 'Invalid point.' };
        p = snapIt(p); setLast(p); return { v: p };
      }
      case 'dist': {
        if (isNum(it)) return { v: num(it) };
        if (s !== null && isFinite(P.parseNumber(s))) return { v: P.parseNumber(s) };
        let p = toPt(it); if (!p && s !== null) { const q = P.parsePointInput(s, { last: last(), base: o.base || null }); if (q && q.kind === 'point') p = q.pt; }
        if (p && o.base) return { v: Math.hypot(p[0] - o.base[0], p[1] - o.base[1]) };
        if (p) return { second: p };
        return { bad: 'Requires numeric distance or second point.' };
      }
      case 'angle': {
        if (isNum(it)) return { v: (num(it) * Math.PI) / 180 };
        if (s !== null) { const a = P.parseNumber(s.replace(/d$/i, '')); if (isFinite(a)) return { v: (a * Math.PI) / 180 }; }
        let p = toPt(it); if (!p && s !== null) { const q = P.parsePointInput(s, { last: last(), base: o.base || null }); if (q && q.kind === 'point') p = q.pt; }
        if (p && o.base) return { v: Math.atan2(p[1] - o.base[1], p[0] - o.base[0]) };
        if (p) return { second: p, angle: true };
        return { bad: 'Requires numeric angle or second point.' };
      }
      case 'string': return { v: s !== null ? s : isNum(it) ? show(it) : toPt(it) ? `${num(it[0])},${num(it[1])}` : show(it, false) };
      case 'keyword': return { bad: 'Invalid option keyword.' };
      case 'entity': {
        let e = null, pt = null;
        if (it instanceof Ename) { e = H.ent(it); }
        else if (Array.isArray(it) && it[0] instanceof Ename) { e = H.ent(it[0]); pt = toPt(it[1]); }
        else { const p = toPt(it) || (s !== null ? ((q) => (q && q.kind === 'point' ? q.pt : null))(P.parsePointInput(s, { last: last() })) : null); if (p) { pt = p; e = H.pickAt(p, o.types); if (!e) return { bad: 'No suitable object found.' }; } }
        if (!e) return { bad: 'Select an object.' };
        if (o.types && !o.types.includes(e.type)) return { bad: 'No suitable object found.' };
        return { v: { ent: e, pt: pt || H.pointOn(e) } };
      }
      default: return { bad: 'Invalid input.' };
    }
  }

  async function want(kind, prompt, o = {}) {
    let second = null;
    // single-line text from a program ends after its one line, as programs expect
    if (kind === 'string' && S.oneLine && S.lines >= 1 && !S.queue.length) { S.lines++; return ''; }
    for (;;) {
      const it = await S.next();
      if (it === CMD_CANCEL) throw CMD_CANCEL;
      if (it === INTERACTIVE || it === '\\') return ask(kind, prompt, o);
      if (second) { // the second point of a distance or angle given as two points
        const q = toPt(it); if (!q) { c.msg('Specify a second point.'); continue; }
        const v = second.angle ? Math.atan2(q[1] - second.p[1], q[0] - second.p[0]) : Math.hypot(q[0] - second.p[0], q[1] - second.p[1]);
        echo(prompt, shown(it)); return v;
      }
      const r = convert(kind, it, prompt, o);
      if (r.again) continue;
      if (r.bad) { c.msg(r.bad); continue; }
      if (r.second) { second = { p: r.second, angle: r.angle }; continue; }
      echo(prompt, shown(it));
      if (kind === 'string') S.lines = (S.lines || 0) + 1;
      return r.v;
    }
  }

  async function select(prompt, o = {}) {
    const ids = new Set();
    const add = (xs) => { for (const id of xs) ids.add(id); };
    for (;;) {
      const it = await S.next();
      if (it === CMD_CANCEL) throw CMD_CANCEL;
      if (it === INTERACTIVE) { const more = await c.select(prompt, o); add(more || []); return [...ids]; }
      if (it === '\\') { const more = await c.select(prompt, o); add(more || []); continue; }
      if (isStr(it) && it.trim() === '') { echo(prompt, `${ids.size} found`); return [...ids]; }
      if (it instanceof PickSet) { add(it.ids.filter((id) => H.ent(new Ename(id)))); continue; }
      if (it instanceof Ename) { const e = H.ent(it); if (e) ids.add(e.id); continue; }
      if (Array.isArray(it) && it[0] instanceof Ename) { const e = H.ent(it[0]); if (e) ids.add(e.id); continue; }
      const p = toPt(it);
      if (p) { const e = H.pickAt(p); if (e) ids.add(e.id); continue; }
      if (isStr(it)) {
        const w = stripKw(it).toUpperCase();
        if (w === 'ALL') { add(H.allIds(true)); continue; }
        if (w === 'L' || w === 'LAST') { const e = H.lastEnt(); if (e) ids.add(e.id); continue; }
        if (w === 'P' || w === 'PREVIOUS') { add(H.prevIds()); continue; }
        if (['W', 'WINDOW', 'C', 'CROSSING', 'BOX'].includes(w)) {
          const a = toPt(await S.next()), b = toPt(await S.next());
          if (a && b) add(H.boxIds(a, b, w[0] === 'W' ? 'window' : 'crossing')); else c.msg('A window needs two points.');
          continue;
        }
        if (['F', 'FENCE', 'WP', 'WPOLYGON', 'CP', 'CPOLYGON'].includes(w)) {
          const pts = []; for (;;) { const q = await S.next(); if (q === INTERACTIVE || (isStr(q) && q.trim() === '')) break; const pp = toPt(q); if (pp) pts.push(pp); }
          add(H.polyIds(pts, w[0] === 'F' ? 'fence' : w.startsWith('W') ? 'window' : 'crossing')); continue;
        }
        if (['R', 'REMOVE', 'A', 'ADD', 'AU', 'AUTO', 'M', 'MULTIPLE', 'SI', 'SINGLE'].includes(w)) continue;
        const q = P.parsePointInput(it, { last: last() });
        if (q && q.kind === 'point') { const e = H.pickAt(q.pt); if (e) ids.add(e.id); continue; }
      }
      c.msg('*Invalid selection*');
    }
  }

  sc.point = (p, o) => want('point', p, o || {});
  sc.dist = (p, o) => want('dist', p, o || {});
  sc.angle = (p, o) => want('angle', p, o || {});
  sc.string = (p, o) => want('string', p, o || {});
  sc.entity = (p, o) => want('entity', p, o || {});
  sc.keyword = (p, kws, def) => want('keyword', p, { keywords: kws, default: def });
  sc.select = (p, o) => select(p, o || {});
  sc.msg = (t) => { if (H.cmdecho()) c.msg(t); }; // CMDECHO 0: commands run from a program keep quiet
  sc.scripted = true;
  return sc;
}

// ------------------------------------------------------------------ install
export function installCad(I, H) {
  const D = (name, fn) => I.def(name, fn);
  let init = null; // the pending (initget)
  const takeInit = () => { const v = init; init = null; return v || { bits: 0, kw: null }; };
  const ctx = () => { I.flush(); return H.ctx(); };
  const wrapAsk = async (fn) => { try { return await fn(); } catch (e) { if (e && e.lisp) throw e; const le = new LispError(CANCEL_MSG); le.cancel = true; throw le; } };
  const ptPrompt = (a) => { let pt = null, msg = null; for (const x of a) { if (isStr(x)) msg = x; else if (toPt(x)) pt = toPt(x); } return { pt, msg }; };
  const cleanPrompt = (m, def) => (m == null ? def : String(m).replace(/^\n+/, ''));
  const kwOut = (ig, v) => (ig.kw && isStr(v) ? globalOf(ig.kw, v) : v);

  D('INITGET', (a) => {
    let bits = 0, kws = null;
    for (const x of a) { if (isInt(x)) bits = Number(x); else if (isStr(x)) kws = x; }
    init = { bits, kw: parseKeywords(kws) };
    return null;
  });

  D('GETPOINT', async (a) => {
    const ig = takeInit(), { pt, msg } = ptPrompt(a), c = ctx();
    for (;;) {
      const v = await wrapAsk(() => c.point(cleanPrompt(msg, 'Specify point:'), { base: pt || undefined, keywords: ig.kw ? ig.kw.local : undefined, rubber: pt ? undefined : false }));
      if (v == null) { if (ig.bits & 1) { c.msg('Point or option keyword required.'); continue; } return null; }
      if (isStr(v)) return kwOut(ig, v);
      if (Array.isArray(v)) { H.lastPt = v.slice(); return P3(v); }
      if (v && v.pt) return P3(v.pt);
      return null;
    }
  });
  D('GETCORNER', async (a) => {
    const ig = takeInit(), { pt, msg } = ptPrompt(a), c = ctx();
    if (!pt) err('getcorner needs a base point');
    const rect = (q) => [{ type: 'polyline', closed: true, pts: [[pt[0], pt[1]], [q[0], pt[1]], [q[0], q[1]], [pt[0], q[1]]] }];
    for (;;) {
      const v = await wrapAsk(() => c.point(cleanPrompt(msg, 'Specify opposite corner:'), { base: pt, rubber: false, preview: rect, keywords: ig.kw ? ig.kw.local : undefined }));
      if (v == null) { if (ig.bits & 1) continue; return null; }
      if (isStr(v)) return kwOut(ig, v);
      H.lastPt = v.slice(); return P3(v);
    }
  });
  const numAsk = (kind, defPrompt) => async (a) => {
    const ig = takeInit(), { pt, msg } = ptPrompt(a), c = ctx();
    for (;;) {
      const v = await wrapAsk(() => c[kind](cleanPrompt(msg, defPrompt), { base: pt || undefined, keywords: ig.kw ? ig.kw.local : undefined }));
      if (v == null) { if (ig.bits & 1) { c.msg('A value is needed.'); continue; } return null; }
      if (isStr(v)) return kwOut(ig, v);
      if (typeof v !== 'number') return null;
      if ((ig.bits & 2) && v === 0) { c.msg('The value must not be zero.'); continue; }
      if ((ig.bits & 4) && v < 0) { c.msg('The value must not be negative.'); continue; }
      return v;
    }
  };
  D('GETDIST', numAsk('dist', 'Specify distance:'));
  D('GETANGLE', numAsk('angle', 'Specify angle:'));
  D('GETORIENT', numAsk('angle', 'Specify angle:'));
  const typedNum = (whole) => async (a) => {
    const ig = takeInit(), c = ctx(); const msg = a.find(isStr);
    for (;;) {
      const s = await wrapAsk(() => c.string(cleanPrompt(msg, whole ? 'Enter a whole number:' : 'Enter a number:'), {}));
      const t = String(s ?? '').trim();
      if (!t) { if (ig.bits & 1) { c.msg('A value is needed.'); continue; } return null; }
      if (ig.kw) { const k = P.matchKeyword(stripKw(t), ig.kw.local); if (k) return globalOf(ig.kw, k); }
      const ok = whole ? /^[-+]?\d+$/.test(t) : /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(t);
      if (!ok) { c.msg(whole ? 'Enter a whole number (-32768 to 32767).' : 'Enter a number.'); continue; }
      const v = whole ? int(parseInt(t, 10)) : parseFloat(t);
      if ((ig.bits & 2) && num(v) === 0) { c.msg('The value must not be zero.'); continue; }
      if ((ig.bits & 4) && num(v) < 0) { c.msg('The value must not be negative.'); continue; }
      return v;
    }
  };
  D('GETINT', typedNum(true));
  D('GETREAL', typedNum(false));
  D('GETSTRING', async (a) => {
    takeInit(); const c = ctx();
    const spaces = a.length > 1 ? truthy(a[0]) : a.length === 1 && !isStr(a[0]) ? truthy(a[0]) : false;
    const msg = a.find(isStr);
    const s = await wrapAsk(() => c.string(cleanPrompt(msg, 'Enter text:'), { spaces }));
    return s == null ? '' : String(s);
  });
  D('GETKWORD', async (a) => {
    const ig = takeInit(), c = ctx();
    if (!ig.kw) err('getkword needs keywords set by initget first');
    for (;;) {
      const v = await wrapAsk(() => c.keyword(cleanPrompt(a[0], `[${ig.kw.local.join('/')}]:`), ig.kw.local, undefined));
      if (v == null || v === '') { if (ig.bits & 1) { c.msg('Choose one of the options.'); continue; } return null; }
      return globalOf(ig.kw, v);
    }
  });
  const entsel = async (a) => {
    const ig = takeInit(), c = ctx();
    for (;;) {
      const v = await wrapAsk(() => c.entity(cleanPrompt(a[0], 'Select object:'), { keywords: ig.kw ? ig.kw.local : undefined, locked: true }));
      if (v == null) return null;
      if (isStr(v)) return kwOut(ig, v);
      if (v && v.ent) return [H.ename(v.ent), P3(v.pt || H.pointOn(v.ent))];
      return null;
    }
  };
  D('ENTSEL', entsel);
  D('NENTSEL', entsel);
  D('NENTSELP', async (a) => entsel(a.filter(isStr)));

  // ---------------------------------------------------------------- (command)
  async function feed(args) {
    const flat = [];
    for (const x of args) { if (x === null || x === undefined) continue; flat.push(x === T ? 'T' : x); }
    if (!args.length) { // (command) cancels the command in progress
      const s = H.session; if (s) { s.push(CMD_CANCEL); await s.waitIdle(); } return null;
    }
    for (const it of flat) {
      let s = H.session;
      if (!s || s.done) {
        if (!isStr(it)) { ctx().msg(`A command name is needed, not ${what(it)}.`); continue; }
        if (it.trim() === '') continue; // Enter at the Command prompt
        const nm = stripCmd(it);
        if (nm.startsWith('(') || nm.startsWith("'")) continue;
        let name = H.resolve(nm);
        // from a program, commands answer on the command line: their "-NAME" form where there is one, UNDO with its options
        if (name && !name.startsWith('-')) { const dash = H.resolve(`-${name}`); if (dash && dash.startsWith('-') && H.commandFn(dash)) name = dash; }
        if (name === 'UNDO' && H.commandFn('UNDOOPTS')) name = 'UNDOOPTS';
        const fn = name && H.commandFn(name);
        if (!fn) { ctx().msg(`Unknown command "${nm}".`); err(`unknown command ${nm} given to (command)`); }
        if (H.cmdecho()) ctx().msg(`Command: ${nm}`);
        s = new CmdSession(H, name, fn); H.session = s;
        await s.waitIdle();
        continue;
      }
      s.push(it);
      await s.waitIdle();
    }
    const s = H.session;
    if (s && s.done && s.error) {
      const e = s.error; s.error = null;
      if (e === CMD_CANCEL || typeof e === 'symbol' || (e && e.cancel)) { const le = new LispError(CANCEL_MSG); le.cancel = true; throw le; }
      ctx().msg(`Error: ${e && e.message ? e.message : e}`);
    }
    return null;
  }
  H.finishCommands = async () => { // the LISP program ended: the user answers what the command still asks
    const s = H.session; if (!s) return;
    s.release(); await s.promise; H.session = null;
    const e = s.error; s.error = null;
    if (e === CMD_CANCEL || typeof e === 'symbol' || (e && e.cancel)) { const le = new LispError(CANCEL_MSG); le.cancel = true; throw le; }
    if (e) H.ctx().msg(`Error: ${e && e.message ? e.message : e}`);
  };
  D('COMMAND', (a) => feed(a));
  D('VL-CMDF', async (a) => { await feed(a); return T; });
  D('COMMAND-S', async (a) => { await feed(a); if (H.session) { H.session.release(); await H.session.promise; } return null; });

  // ---------------------------------------------------------------- selection sets
  const ssOf = (fn, v) => { if (!(v instanceof PickSet)) err(`${fn} needs a selection set, not ${what(v)}`); return v; };
  const enOf = (fn, v) => { if (!(v instanceof Ename)) err(`${fn} needs an entity name, not ${what(v)}`); return v; };
  const filt = (ids, flt) => (flt ? ids.filter((id) => { const e = H.ent(new Ename(id)); return e && passes(toDxf(e, new Ename(id), H.doc()), flt); }) : ids);
  const mk = (ids) => { const u = [...new Set(ids)]; if (!u.length) return null; const ss = new PickSet(u); H.prevSS = ss; return ss; };
  D('SSGET', async (a) => {
    let mode = null, k = 0;
    if (isStr(a[0])) { mode = a[0]; k = 1; }
    const rest = a.slice(k);
    let flt = null; if (rest.length && isCons(rest[rest.length - 1]) && isCons(rest[rest.length - 1][0])) flt = rest.pop();
    const raw = mode ? String(mode).replace(/_/g, '').toUpperCase() : '';
    const flags = raw.match(/:[A-Z]/g) || [], m = raw.replace(/:[A-Z]/g, '').replace(/[+.]/g, '');
    const noLocked = flags.includes(':L');
    const unlocked = (ids) => (noLocked ? ids.filter((id) => { const e = H.ent(new Ename(id)); const L = e && H.doc().layers.find((l) => l.name === e.layer); return !(L && L.locked); }) : ids);
    let ids;
    switch (m) {
      case 'X': case 'A': ids = H.allIds(false); break;
      case 'W': case 'C': { const p1 = needPt('ssget', rest[0]), p2 = needPt('ssget', rest[1]); ids = H.boxIds(p1, p2, m === 'W' ? 'window' : 'crossing'); break; }
      case 'WP': case 'CP': case 'F': { const pts = items(rest[0]).map((q) => needPt('ssget', q)); ids = H.polyIds(pts, m === 'F' ? 'fence' : m === 'WP' ? 'window' : 'crossing'); break; }
      case 'L': { const e = H.lastEnt(); ids = e ? [e.id] : []; break; }
      case 'P': ids = H.prevSS ? H.prevSS.ids.slice() : H.prevIds(); break;
      case 'I': ids = H.implied(); break;
      case '': {
        if (rest.length && toPt(rest[0])) { const e = H.pickAt(toPt(rest[0])); ids = e ? [e.id] : []; break; }
        const c = ctx();
        const got = await wrapAsk(() => c.select('Select objects:', {}));
        ids = got || [];
        if (flags.includes(':S') && ids.length > 1) ids = ids.slice(0, 1);
        break;
      }
      default: err(`ssget mode "${mode}" is not available`);
    }
    return mk(unlocked(filt(ids, flt)));
  });
  D('SSLENGTH', (a) => BigInt(ssOf('sslength', a[0]).ids.length));
  D('SSNAME', (a) => { const ss = ssOf('ssname', a[0]); const i = Number(needInt('ssname', a[1])); return i >= 0 && i < ss.ids.length ? new Ename(ss.ids[i]) : null; });
  D('SSADD', (a) => {
    if (!a.length || a[0] === null) return a[1] instanceof PickSet ? a[1] : new PickSet([]);
    const e = enOf('ssadd', a[0]);
    if (a[1] == null) return new PickSet([e.id]);
    const ss = ssOf('ssadd', a[1]); if (!ss.ids.includes(e.id)) ss.ids.push(e.id); return ss;
  });
  D('SSDEL', (a) => { const e = enOf('ssdel', a[0]), ss = ssOf('ssdel', a[1]); const i = ss.ids.indexOf(e.id); if (i < 0) return null; ss.ids.splice(i, 1); return ss; });
  D('SSMEMB', (a) => { const e = enOf('ssmemb', a[0]), ss = ssOf('ssmemb', a[1]); return ss.ids.includes(e.id) ? e : null; });
  D('SSSETFIRST', (a) => { H.setSelection(a[1] instanceof PickSet ? a[1].ids : []); return list([null, a[1] ?? null]); });
  D('SSGETFIRST', () => { const ids = H.implied(); return [null, ids.length ? new PickSet(ids) : null]; });
  D('SSNAMEX', (a) => { const ss = ssOf('ssnamex', a[0]); return list(ss.ids.map((id, i) => [0n, new Ename(id), BigInt(i)])); });

  // ---------------------------------------------------------------- entities
  D('ENTGET', (a) => H.entget(enOf('entget', a[0])));
  D('ENTLAST', () => { const e = H.lastEnt(); return e ? H.ename(e) : null; });
  D('ENTNEXT', (a) => H.entnext(a[0] ?? null));
  D('HANDENT', (a) => { const e = H.ent(new Ename(needStr('handent', a[0]))); return e ? H.ename(e) : null; });
  D('ENTMOD', (a) => H.entmod(needList('entmod', a[0])));
  D('ENTMAKE', (a) => (a.length && a[0] != null ? H.entmake(needList('entmake', a[0]), false) : (H.blockOpen = null, null)));
  D('ENTMAKEX', (a) => H.entmake(needList('entmakex', a[0]), true));
  D('ENTDEL', (a) => H.entdel(enOf('entdel', a[0])));
  D('ENTUPD', (a) => a[0] ?? null);
  D('TBLSEARCH', (a) => H.tblsearch(needStr('tblsearch', a[0]), needStr('tblsearch', a[1]), truthy(a[2])));
  D('TBLNEXT', (a) => H.tblnext(needStr('tblnext', a[0]), truthy(a[1])));
  D('TBLOBJNAME', (a) => (H.tblsearch(needStr('tblobjname', a[0]), needStr('tblobjname', a[1]), false) ? new Ename(`tbl:${String(a[0]).toUpperCase()}:${H.tblName(a[0], a[1])}`) : null));
  D('LAYOUTLIST', () => list((H.doc().layouts || []).map((l) => l.name)));

  // ---------------------------------------------------------------- system variables
  D('GETVAR', (a) => H.getvar(needStr('getvar', a[0])));
  D('SETVAR', (a) => H.setvar(needStr('setvar', a[0]), a[1] ?? null));

  // ---------------------------------------------------------------- geometry
  D('POLAR', (a) => { const p = needPt('polar', a[0]), ang = num(needNum('polar', a[1])), d = num(needNum('polar', a[2])); const r = [p[0] + d * Math.cos(ang), p[1] + d * Math.sin(ang)]; return items(a[0]).length === 3 ? [r[0], r[1], num(a[0][2])] : r; });
  D('DISTANCE', (a) => { const p = needPt('distance', a[0]), q = needPt('distance', a[1]); return Math.hypot(q[0] - p[0], q[1] - p[1]); });
  D('ANGLE', (a) => { const p = needPt('angle', a[0]), q = needPt('angle', a[1]); let r = Math.atan2(q[1] - p[1], q[0] - p[0]); if (r < 0) r += Math.PI * 2; return r; });
  D('INTERS', (a) => {
    const [p1, p2, p3, p4] = a.slice(0, 4).map((x) => needPt('inters', x)); const onSeg = a.length < 5 || truthy(a[4]);
    const d = (p2[0] - p1[0]) * (p4[1] - p3[1]) - (p2[1] - p1[1]) * (p4[0] - p3[0]);
    if (Math.abs(d) < 1e-14) return null;
    const t = ((p3[0] - p1[0]) * (p4[1] - p3[1]) - (p3[1] - p1[1]) * (p4[0] - p3[0])) / d, u = ((p3[0] - p1[0]) * (p2[1] - p1[1]) - (p3[1] - p1[1]) * (p2[0] - p1[0])) / d;
    if (onSeg && (t < -1e-12 || t > 1 + 1e-12 || u < -1e-12 || u > 1 + 1e-12)) return null;
    return [p1[0] + t * (p2[0] - p1[0]), p1[1] + t * (p2[1] - p1[1]), 0];
  });
  D('OSNAP', (a) => { const p = needPt('osnap', a[0]); const modes = needStr('osnap', a[1]).split(',').map((w) => OSNAP_KEY(w.trim())).filter(Boolean); const q = H.osnap(p, modes); return q ? P3(q) : null; });
  D('TRANS', (a) => { const p = needPt('trans', a[0]); return truthy(a[3]) ? [p[0], p[1], 0] : items(a[0]).length === 3 ? [p[0], p[1], num(a[0][2])] : [p[0], p[1]]; });
  D('CVUNIT', (a) => { const v = a[0]; const f = H.unitFactor(needStr('cvunit', a[1]), needStr('cvunit', a[2])); if (f == null) return null; return isNum(v) ? num(v) * f : toPt(v) ? items(v).map((x) => num(x) * f) : null; });

  // ---------------------------------------------------------------- loading files
  D('LOAD', async (a) => {
    const name = needStr('load', a[0]);
    const r = await H.load(name);
    if (r === undefined) { if (a.length > 1) return a[1]; err(`the file "${name}" is not among the files loaded with APPLOAD (load it there first)`); }
    return r;
  });
  D('STARTAPP', () => err('starting other programs is not available in 2DCAD'));
  D('GETFILED', () => err('getfiled is not available; load files with APPLOAD'));
  D('ACAD_COLORDLG', (a) => (a[0] ?? 7n));

  void sym; void cons; void wcmatch; void grp; void attribToDxf; void fromDxf; void attribFromDxf; void OUR_TYPES; void TYPE_NAMES; void G; void Sym; void bool;
}
