// 2DCAD — round 11 helpers (pure, no DOM): layer states, command alias files, clipping block references
// (XCLIP), dimension breaks (DIMBREAK) and spelling.
import * as BU from './bulge.js';
import { WORDS } from './words.js';

// ---------------------------------------------------------------- layer states
// doc.layerStates = { [name]: { desc?, saved: ISO date, layers: { [layer]: { visible, frozen, locked, plot, color, ltype, lw, transp } } } }
export const LS_PROPS = ['visible', 'frozen', 'locked', 'plot', 'color', 'ltype', 'lw', 'transp'];
const pickProps = (L) => { const o = {}; for (const k of LS_PROPS) o[k] = L[k] === undefined ? null : L[k]; return o; };
const findKey = (obj, name) => Object.keys(obj || {}).find((k) => k.toUpperCase() === String(name).trim().toUpperCase());
export function stateNames(doc) { return Object.keys(doc.layerStates || {}).sort((a, b) => a.localeCompare(b)); }
export function saveState(doc, name, desc) {
  name = String(name || '').trim();
  if (!name) return 'A layer state needs a name.';
  const S = { ...(doc.layerStates || {}) };
  const old = findKey(S, name); if (old) delete S[old];
  const layers = {};
  for (const L of doc.layers || []) layers[L.name] = pickProps(L);
  S[name] = { ...(desc ? { desc } : {}), saved: new Date().toISOString(), current: doc.current, layers };
  doc.layerStates = S;
  return null;
}
/** Apply a saved state. props: which settings to restore (default all); offMissing: layers not in the state are turned off. */
export function restoreState(doc, name, { props = LS_PROPS, offMissing = false, current = false } = {}) {
  const k = findKey(doc.layerStates, name); if (!k) return `Layer state "${name}" not found.`;
  const st = doc.layerStates[k];
  doc.layers = (doc.layers || []).map((L) => {
    const s = st.layers[L.name];
    if (!s) return offMissing ? { ...L, visible: false } : L;
    const n = { ...L };
    for (const p of props) { if (!(p in s)) continue; if (s[p] === null) delete n[p]; else n[p] = s[p]; }
    if (n.name === '0' && n.color == null) n.color = 7;
    return n;
  });
  if (current && st.current && doc.layers.some((L) => L.name === st.current)) doc.current = st.current;
  return null;
}
export function deleteState(doc, name) {
  const k = findKey(doc.layerStates, name); if (!k) return `Layer state "${name}" not found.`;
  const S = { ...doc.layerStates }; delete S[k]; doc.layerStates = S; return null;
}
export function renameState(doc, from, to) {
  const k = findKey(doc.layerStates, from); to = String(to || '').trim();
  if (!k) return `Layer state "${from}" not found.`;
  if (!to) return 'A layer state needs a name.';
  if (findKey(doc.layerStates, to) && findKey(doc.layerStates, to) !== k) return `Layer state "${to}" already exists.`;
  const S = {}; for (const [n, v] of Object.entries(doc.layerStates)) S[n === k ? to : n] = v; doc.layerStates = S; return null;
}
/** One state (or all) as a JSON text file. */
export function exportStates(doc, name) {
  const all = doc.layerStates || {};
  const pick = name ? { [findKey(all, name)]: all[findKey(all, name)] } : all;
  return JSON.stringify({ format: '2dcad-layerstates', version: 1, states: pick }, null, 1);
}
/** Read states from JSON text; layers named in a state but missing from the drawing are added (as the state has them). → { names, added } or { error } */
export function importStates(doc, text, { addLayers = true } = {}) {
  let o; try { o = JSON.parse(text); } catch { return { error: 'That file is not a layer state file.' }; }
  const states = o && (o.states || (o.layers ? { [o.name || 'Imported']: o } : null));
  if (!states || typeof states !== 'object') return { error: 'No layer states in that file.' };
  const S = { ...(doc.layerStates || {}) }, names = [];
  let added = 0;
  for (const [n, st] of Object.entries(states)) {
    if (!st || typeof st.layers !== 'object') continue;
    const old = findKey(S, n); if (old) delete S[old];
    S[n] = st; names.push(n);
    if (addLayers) for (const [ln, p] of Object.entries(st.layers)) {
      if ((doc.layers || []).some((L) => L.name === ln)) continue;
      const L = { name: ln, color: p.color >= 1 && p.color <= 255 ? p.color : 7, visible: p.visible !== false, locked: !!p.locked };
      for (const k of ['frozen', 'plot', 'ltype', 'lw', 'transp']) if (p[k] != null) L[k] = p[k];
      doc.layers = [...(doc.layers || []), L]; added++;
    }
  }
  doc.layerStates = S;
  return names.length ? { names, added } : { error: 'No layer states in that file.' };
}

// ---------------------------------------------------------------- command aliases (PGP-style text)
/** Parse "AL,*ALIGN" lines (comments start with ';'). → { [alias]: COMMAND } */
export function parsePGP(text) {
  const out = {};
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/;.*$/, '').trim();
    const m = /^([^\s,]+)\s*,\s*\*\s*([^\s,]+)/.exec(line);
    if (m) out[m[1].toUpperCase()] = m[2].toUpperCase();
  }
  return out;
}
export function formatPGP(aliases, title = '2DCAD command aliases') {
  const lines = [`; ${title}`, '; one per line: ALIAS,*COMMAND', ''];
  const keys = Object.keys(aliases).sort();
  const w = Math.max(4, ...keys.map((k) => k.length)) + 1;
  for (const k of keys) lines.push(`${(k + ',').padEnd(w + 1)}*${aliases[k]}`);
  return lines.join('\r\n') + '\r\n';
}
/** Check an alias edit: names are letters, digits and - _ ? ; the command must exist. → error text or null */
export function aliasError(alias, cmd, commands) {
  const a = String(alias || '').trim().toUpperCase(), c = String(cmd || '').trim().toUpperCase().replace(/^\*/, '');
  if (!/^[A-Z0-9_?\-.]{1,31}$/.test(a)) return 'An alias is one word of letters and digits.';
  if (!commands[c]) return `"${c}" is not a command.`;
  if (commands[a] && a !== c) return `"${a}" is already a command name.`;
  return null;
}
/** Merge user changes over the built-in table: overrides { alias: CMD | null (deleted) }. */
export function applyAliasEdits(base, overrides) {
  const out = { ...base };
  for (const [a, c] of Object.entries(overrides || {})) { if (c == null) delete out[a]; else out[a] = c; }
  return out;
}

// ---------------------------------------------------------------- XCLIP: clip world objects to a boundary polygon
function inPoly(P, x, y) {
  let ins = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const a = P[i], b = P[j];
    if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) ins = !ins;
  }
  return ins;
}
// parameters (0..1) where segment p→q crosses the polygon edges
function crossParams(P, p, q) {
  const ts = [0, 1], r = [q[0] - p[0], q[1] - p[1]];
  for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length], s = [b[0] - a[0], b[1] - a[1]];
    const den = r[0] * s[1] - r[1] * s[0]; if (Math.abs(den) < 1e-15) continue;
    const w = [a[0] - p[0], a[1] - p[1]], t = (w[0] * s[1] - w[1] * s[0]) / den, u = (w[0] * r[1] - w[1] * r[0]) / den;
    if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
  }
  return ts.sort((x, y) => x - y);
}
/** Pieces of a point chain inside polygon P → array of point chains. */
export function clipChain(pts, closed, P) {
  const Q = closed ? [...pts, pts[0]] : pts, out = [];
  let cur = null;
  for (let i = 0; i + 1 < Q.length; i++) {
    const p = Q[i], q = Q[i + 1], ts = crossParams(P, p, q);
    for (let k = 0; k + 1 < ts.length; k++) {
      const t0 = ts[k], t1 = ts[k + 1]; if (t1 - t0 < 1e-12) continue;
      const at = (t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t], m = at((t0 + t1) / 2);
      if (inPoly(P, m[0], m[1])) { const a = at(t0), b = at(t1); if (!cur) { cur = [a]; out.push(cur); } cur.push(b); } else cur = null;
    }
  }
  if (closed && out.length > 1 && inPoly(P, pts[0][0], pts[0][1])) { const first = out.shift(); out[out.length - 1].push(...first.slice(1)); }
  return out.filter((c) => c.length >= 2);
}
const bbOfPts = (P) => P.reduce((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [Infinity, Infinity, -Infinity, -Infinity]);
function curvePts(e) {
  switch (e.type) {
    case 'line': return { pts: [[e.x1, e.y1], [e.x2, e.y2]], closed: false };
    case 'polyline': return { pts: BU.flatPts(e.pts || [], !!e.closed), closed: !!e.closed };
    case 'circle': { const n = 96, pts = []; for (let i = 0; i < n; i++) pts.push([e.cx + e.r * Math.cos((2 * Math.PI * i) / n), e.cy + e.r * Math.sin((2 * Math.PI * i) / n)]); return { pts, closed: true }; }
    case 'arc': { let sw = (e.a2 - e.a1) % (2 * Math.PI); if (sw <= 0) sw += 2 * Math.PI; const n = Math.max(8, Math.ceil(sw / (Math.PI / 36))), pts = []; for (let i = 0; i <= n; i++) pts.push([e.cx + e.r * Math.cos(e.a1 + (sw * i) / n), e.cy + e.r * Math.sin(e.a1 + (sw * i) / n)]); return { pts, closed: false }; }
    case 'ellipse': return { pts: BU.ellFlat(e, 128), closed: BU.ellFull(e) };
    default: return null;
  }
}
/** Clip world objects to polygon P (world points). bboxOf(e) gives a box for objects that are kept or dropped whole. */
export function clipToPolygon(ents, P, bboxOf) {
  const pb = bbOfPts(P), out = [];
  const inside = (p) => inPoly(P, p[0], p[1]);
  for (const e of ents) {
    let b = null; try { b = bboxOf ? bboxOf(e) : null; } catch { b = null; }
    if (b && isFinite(b[0]) && (b[2] < pb[0] || b[0] > pb[2] || b[3] < pb[1] || b[1] > pb[3])) continue; // wholly outside the box
    if (b && isFinite(b[0]) && [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]].every(inside) && !P.some((p) => p[0] > b[0] && p[0] < b[2] && p[1] > b[1] && p[1] < b[3])) { out.push(e); continue; }
    const cv = curvePts(e);
    if (cv) {
      const pieces = clipChain(cv.pts, cv.closed, P);
      pieces.forEach((pts, i) => {
        const n = { ...e, id: `${e.id}~${i}`, type: 'polyline', pts, closed: false };
        for (const k of ['x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'a1', 'a2', 'mx', 'my', 'ratio', 'widths', 'spline', 'pfit']) delete n[k];
        out.push(n);
      });
      continue;
    }
    if (e.type === 'hatch' || e.type === 'region') { if (b && inside([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2])) out.push(e); continue; }
    const anchor = e.x != null ? [e.x, e.y] : b ? [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] : null;
    if (anchor && inside(anchor)) out.push(e);
  }
  return out;
}

// ---------------------------------------------------------------- DIMBREAK: gaps in dimension geometry
/** Split lines [x1,y1,x2,y2] (kinds kept in step) where they pass through break points, leaving gaps of size gap. */
export function breakLines(lines, kinds, points, gap) {
  const L = [], K = [];
  lines.forEach((l, i) => {
    const p = [l[0], l[1]], d = [l[2] - l[0], l[3] - l[1]], len = Math.hypot(d[0], d[1]);
    if (!(len > 0)) { L.push(l); K.push(kinds && kinds[i]); return; }
    const cuts = [];
    for (const q of points) {
      const t = ((q[0] - p[0]) * d[0] + (q[1] - p[1]) * d[1]) / (len * len);
      const off = Math.abs((q[0] - p[0]) * d[1] - (q[1] - p[1]) * d[0]) / len;
      if (off < Math.max(1e-6, len * 1e-9) && t > -1e-9 && t < 1 + 1e-9) cuts.push([t - gap / 2 / len, t + gap / 2 / len]);
    }
    if (!cuts.length) { L.push(l); K.push(kinds && kinds[i]); return; }
    cuts.sort((a, b) => a[0] - b[0]);
    let t = 0;
    const emit = (a, b) => { if (b - a > 1e-9) { L.push([p[0] + d[0] * a, p[1] + d[1] * a, p[0] + d[0] * b, p[1] + d[1] * b]); K.push(kinds && kinds[i]); } };
    for (const [a, b] of cuts) { emit(t, Math.max(t, Math.min(1, a))); t = Math.max(t, Math.min(1, b)); }
    emit(t, 1);
  });
  return { lines: L, kinds: kinds ? K : kinds };
}

// ---------------------------------------------------------------- spelling
let DICT = null;
const dict = () => (DICT || (DICT = new Set(WORDS.split(/\s+/).filter(Boolean))));
const STEMS = [['ies', 'y'], ['ied', 'y'], ['es', ''], ['s', ''], ['ed', ''], ['ed', 'e'], ['ing', ''], ['ing', 'e'], ['ly', ''], ['er', ''], ['er', 'e'], ['est', ''], ['ness', ''], ['ment', ''], ["'s", ''], ['able', ''], ['ation', 'e'], ['ation', '']];
/** Is a word known? Numbers, single letters, all-caps codes up to 4 letters and words with digits pass. */
export function known(word, extra) {
  const w = String(word).toLowerCase().replace(/^'+|'+$/g, '');
  if (!w || w.length < 2 || /\d/.test(w)) return true;
  if (/^[A-Z]{2,4}$/.test(word)) return true;
  const D = dict();
  if (D.has(w) || (extra && extra.has(w))) return true;
  for (const [suf, rep] of STEMS) if (w.endsWith(suf) && w.length > suf.length + 1) { const s = w.slice(0, -suf.length) + rep; if (D.has(s) || (extra && extra.has(s))) return true; if (suf.length > 1 && w.length > suf.length + 2 && s.length > 2 && s[s.length - 1] === s[s.length - 2] && D.has(s.slice(0, -1))) return true; }
  return false;
}
/** Words of a text (MTEXT format codes dropped) with their positions: [{ word, at }] */
export function wordsOf(text) {
  const s = String(text || '').replace(/\\[fFHCQWTAh][^;\\{}]*;/g, (m) => ' '.repeat(m.length)).replace(/\\S[^;]*;/g, (m) => ' '.repeat(m.length)).replace(/\\./g, '  ').replace(/[{}]/g, ' ').replace(/%%[dpc]/gi, '   ');
  const out = [];
  const re = /[A-Za-z][A-Za-z']*/g;
  let m;
  while ((m = re.exec(s))) out.push({ word: m[0], at: m.index });
  return out;
}
export function misspelled(text, extra) { return wordsOf(text).filter((w) => !known(w.word, extra)); }
function edits1(w) {
  const L = 'abcdefghijklmnopqrstuvwxyz', out = new Set();
  for (let i = 0; i <= w.length; i++) {
    const a = w.slice(0, i), b = w.slice(i);
    if (b) out.add(a + b.slice(1));
    if (b.length > 1) out.add(a + b[1] + b[0] + b.slice(2));
    for (const c of L) { if (b) out.add(a + c + b.slice(1)); out.add(a + c + b); }
  }
  return out;
}
/** Up to n suggestions, closest first; the case of the original is kept (Capitalised / UPPER). */
export function suggest(word, n = 6, extra) {
  const w = word.toLowerCase(), D = dict(), found = [];
  const ok = (x) => D.has(x) || (extra && extra.has(x));
  for (const x of edits1(w)) if (ok(x)) found.push(x);
  if (found.length < n && w.length > 3) for (const x of edits1(w)) for (const y of edits1(x)) if (ok(y) && !found.includes(y)) { found.push(y); if (found.length > 40) break; }
  const sorted = (x) => [...x].sort().join(''), sw = sorted(w);
  const score = (x, i) => (x[0] === w[0] ? 4 : 0) + (sorted(x) === sw ? 3 : 0) + (x.length === w.length ? 1 : 0) - (i >= found.length ? 0 : i / 1e6);
  const uniq = [...new Set(found)].map((x, i) => [x, score(x, i)]).sort((a, b) => b[1] - a[1]).map((a) => a[0]).slice(0, n);
  const fixCase = (x) => (word === word.toUpperCase() ? x.toUpperCase() : word[0] === word[0].toUpperCase() ? x[0].toUpperCase() + x.slice(1) : x);
  return uniq.map(fixCase);
}
/** Replace the word at position at (from wordsOf) with rep. */
export function replaceAt(text, at, word, rep) { return text.slice(0, at) + rep + text.slice(at + word.length); }
