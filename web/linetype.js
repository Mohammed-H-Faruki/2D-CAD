// 2DCAD linetypes and lineweights. Pure ES module, no DOM, no imports.
// Pattern = dash lengths in drawing units: +n dash, -n gap, 0 dot. [] = continuous.
import { MORE_LINETYPES, parseLin } from './patlib.js';
/** File access set by the app (LINETYPE Load File). */
export const IO = { pickFile: null, parseLin };
// Lineweights are stored like DXF group 370: mm × 100, or -1 ByLayer, -2 ByBlock, -3 Default.

/** Linetypes every new drawing starts with (our own numbers). */
export const DEFAULT_LINETYPES = {
  Continuous: { desc: 'Solid line', pattern: [] },
  DASHED: { desc: 'Dashed  ____  ____  ____', pattern: [12, -6] },
  HIDDEN: { desc: 'Hidden  __ __ __ __ __', pattern: [6, -3] },
  CENTER: { desc: 'Center  _____ _ _____ _ _____', pattern: [30, -6, 6, -6] },
  PHANTOM: { desc: 'Phantom  _____ _ _ _____ _ _', pattern: [30, -6, 6, -6, 6, -6] },
  DOT: { desc: 'Dotted  . . . . . . . . .', pattern: [0, -3] },
  DASHDOT: { desc: 'Dash dot  ___ . ___ . ___', pattern: [12, -6, 0, -6] },
  BORDER: { desc: 'Border  ___ ___ . ___ ___ .', pattern: [12, -6, 12, -6, 0, -6] },
  DIVIDE: { desc: 'Divide  ___ . . ___ . . ___', pattern: [12, -6, 0, -6, 0, -6] },
};

/** Library that LINETYPE Load draws from: the defaults plus half-size (…2) and double-size (…X2) variants. */
export const LINETYPE_LIBRARY = (() => {
  const lib = {};
  for (const [n, d] of Object.entries(DEFAULT_LINETYPES)) {
    lib[n] = d;
    if (!d.pattern.length) continue;
    lib[n + '2'] = { desc: d.desc.split('  ')[0] + ' (half size)', pattern: d.pattern.map((v) => v / 2) };
    lib[n + 'X2'] = { desc: d.desc.split('  ')[0] + ' (double size)', pattern: d.pattern.map((v) => v * 2) };
  }
  Object.assign(lib, MORE_LINETYPES); // ISO 128 and the complex ones (web/patlib.js)
  return lib;
})();

/** Standard lineweights, mm × 100 (the only values DXF allows). */
export const LINEWEIGHTS = [0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100, 106, 120, 140, 158, 200, 211];
export const LW_BYLAYER = -1, LW_BYBLOCK = -2, LW_DEFAULT = -3;
export const LW_DEFAULT_MM = 0.25;

export function defaultLinetypes() {
  const o = {};
  for (const [n, d] of Object.entries(DEFAULT_LINETYPES)) o[n] = { desc: d.desc, pattern: d.pattern.slice() };
  return o;
}

/** Snap any mm value to the nearest standard lineweight (returns mm × 100). */
export function nearestLineweight(mm) {
  const v = Math.round(Number(mm) * 100);
  let best = LINEWEIGHTS[0];
  for (const w of LINEWEIGHTS) if (Math.abs(w - v) < Math.abs(best - v)) best = w;
  return best;
}

/** Text for a lineweight code. */
export function lwLabel(lw) {
  if (lw == null || lw === LW_BYLAYER) return 'ByLayer';
  if (lw === LW_BYBLOCK) return 'ByBlock';
  if (lw === LW_DEFAULT) return 'Default';
  return (lw / 100).toFixed(2) + ' mm';
}

/** Parse what a user typed for a lineweight: ByLayer/ByBlock/Default or a number in mm. null if not understood. */
export function parseLineweight(s) {
  const t = String(s ?? '').trim().toLowerCase();
  if (!t) return null;
  if ('bylayer'.startsWith(t) && t.length >= 3) return LW_BYLAYER;
  if ('byblock'.startsWith(t) && t.length >= 3) return LW_BYBLOCK;
  if ('default'.startsWith(t)) return LW_DEFAULT;
  const n = parseFloat(t.replace(/mm$/, ''));
  if (!isFinite(n) || n < 0 || n > 2.11 + 1e-9) return null;
  return nearestLineweight(n);
}

export function linetypeTable(doc) { return (doc && doc.linetypes) || DEFAULT_LINETYPES; }

/** Find a linetype by name, ignoring case. Returns [name, def] or null. */
export function findLinetype(doc, name) {
  if (!name) return null;
  const lc = String(name).toLowerCase();
  if (lc === 'continuous') return ['Continuous', DEFAULT_LINETYPES.Continuous];
  for (const [n, d] of Object.entries(linetypeTable(doc))) if (n.toLowerCase() === lc) return [n, d];
  return null;
}

function layerOf(doc, name) { return doc && doc.layers ? doc.layers.find((l) => l.name === name) : null; }

/** Layer lineweight code (accepts the older `lineweight` field in mm). */
export function layerLw(L) {
  if (!L) return LW_DEFAULT;
  if (L.lw != null && L.lw >= 0) return L.lw;
  if (L.lineweight != null && L.lineweight >= 0) return Math.round(L.lineweight * 100);
  return LW_DEFAULT;
}

/** Resolve the linetype name an entity draws with. parent = the insert it came from (for ByBlock). */
export function effectiveLtypeName(ent, doc, parent) {
  let n = ent && ent.ltype;
  if (n && String(n).toLowerCase() === 'byblock') n = parent ? effectiveLtypeName(parent, doc) : 'Continuous';
  if (!n || String(n).toLowerCase() === 'bylayer') { const L = layerOf(doc, ent && ent.layer); n = (L && L.ltype) || 'Continuous'; }
  return n;
}

/** Dash pattern for an entity, already multiplied by LTSCALE × entity scale. [] = continuous. */
export function effectivePattern(ent, doc, parent) {
  const f = findLinetype(doc, effectiveLtypeName(ent, doc, parent));
  if (!f || !f[1].pattern || !f[1].pattern.length) return [];
  const k = (doc && doc.ltscale > 0 ? doc.ltscale : 1) * (ent && ent.ltscale > 0 ? ent.ltscale : 1);
  return f[1].pattern.map((v) => v * k);
}

/** Resolve an entity's lineweight in mm (Default → 0.25 mm). */
export function effectiveLwMM(ent, doc, parent) {
  let lw = ent && ent.lw != null ? ent.lw : LW_BYLAYER;
  if (lw === LW_BYBLOCK) lw = parent ? Math.round(effectiveLwMM(parent, doc) * 100) : LW_DEFAULT;
  if (lw === LW_BYLAYER) lw = layerLw(layerOf(doc, ent && ent.layer));
  if (lw === LW_DEFAULT || lw < 0) return (doc && doc.lwdefault >= 0 ? doc.lwdefault / 100 : LW_DEFAULT_MM);
  return lw / 100;
}

/** Convert a pattern to an on/off dash array (starting with "on"), scaled by k. Dots become 0-length dashes.
 *  Returns [] for continuous or a degenerate pattern. */
export function toDashArray(pattern, k = 1) {
  if (!pattern || !pattern.length) return [];
  const out = [];
  for (const v of pattern) {
    const on = v >= 0, L = Math.abs(v) * k;
    const wantOn = out.length % 2 === 0;
    if (on === wantOn) out.push(L);
    else if (out.length) out[out.length - 1] += L; // merge same-kind neighbours
    else out.push(0, L); // starts with a gap
  }
  if (out.length % 2) { // odd count: fold the trailing dash into the leading one when both are dashes
    if (out.length === 1) return [];
    out[0] += out.pop();
  }
  const total = out.reduce((s, v) => s + v, 0);
  if (!(total > 0)) return [];
  if (out.every((v, i) => i % 2 === 0 || v === 0)) return []; // no gaps: continuous
  return out;
}

export function patternLength(pattern) { return (pattern || []).reduce((s, v) => s + Math.abs(v), 0); }
export function hasDots(pattern) { return (pattern || []).some((v) => v === 0); }

/** Lineweight in screen pixels when LWDISPLAY is on (zoom independent, like most CAD programs). */
export function lwPixels(mm) { return mm <= 0.25 ? 1 : Math.max(1, mm * 3.4); }

/** Properties a new entity takes from the drawing's current settings (CELTYPE / CELWEIGHT / CELTSCALE). */
export function currentProps(doc) {
  const o = {};
  if (doc && doc.celtype && String(doc.celtype).toLowerCase() !== 'bylayer') o.ltype = doc.celtype;
  if (doc && doc.celweight != null && doc.celweight !== LW_BYLAYER) o.lw = doc.celweight;
  if (doc && doc.celtscale > 0 && doc.celtscale !== 1) o.ltscale = doc.celtscale;
  if (doc && typeof doc.cetransp === 'number') o.transp = doc.cetransp; // CETRANSPARENCY
  if (doc && doc.cecolor && doc.cetc != null) o.tc = doc.cetc; // true color from COLOR
  return o;
}

/**
 * Split a polyline path into dash pieces, the pattern running on across vertices.
 * pts: [[x,y],...]; pattern already scaled. Returns array of point lists (a dot is a 1-point list).
 */
export function dashPath(pts, pattern, maxPieces = 20000) {
  const da = toDashArray(pattern);
  if (!da.length || pts.length < 2) return [pts.map((p) => p.slice())];
  const out = [];
  let idx = 0, left = da[0], on = true, cur = [pts[0].slice()];
  for (let i = 1; i < pts.length; i++) {
    let a = pts[i - 1];
    const b = pts[i];
    let segL = Math.hypot(b[0] - a[0], b[1] - a[1]);
    while (segL > 1e-12) {
      if (left >= segL) {
        left -= segL; segL = 0;
        if (on) cur.push(b.slice());
      } else {
        const t = left / segL;
        const m = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        if (on) { const l = cur[cur.length - 1]; if (!l || l[0] !== m[0] || l[1] !== m[1]) cur.push(m); out.push(cur); if (out.length >= maxPieces) return out; }
        segL -= left; a = m;
        idx = (idx + 1) % da.length; on = idx % 2 === 0; left = da[idx];
        cur = on ? [m.slice()] : null;
        if (on && left === 0) { out.push([m.slice()]); idx = (idx + 1) % da.length; on = false; left = da[idx]; cur = null; }
      }
    }
  }
  if (on && cur && cur.length) out.push(cur);
  return out;
}
