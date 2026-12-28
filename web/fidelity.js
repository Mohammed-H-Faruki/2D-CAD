// 2DCAD - what a file can't keep. Two lists, so no drawing loses anything without a word:
//  - objects of an opened DWG / DXF that 2DCAD doesn't read (pictures, PDF underlays, 3D solids, ...):
//    they are not in the drawing, so any save of it leaves them out;
//  - 2DCAD objects that DWG / DXF can only hold in a plainer form (a picture becomes its frame, a table a
//    block of lines and text, ...), or not at all (constraints).
// Copyright (C) 2026 the 2DCAD authors. Licensed under the GNU GPL v3 or later; see LICENSE.

const NAMES = {
  IMAGE: ['picture', 'pictures'], PDFUNDERLAY: ['PDF underlay', 'PDF underlays'], DWFUNDERLAY: ['DWF underlay', 'DWF underlays'],
  DGNUNDERLAY: ['DGN underlay', 'DGN underlays'], MLINE: ['multiline', 'multilines'], REGION: ['region', 'regions'], WIPEOUT: ['wipeout', 'wipeouts'],
  TOLERANCE: ['geometric tolerance', 'geometric tolerances'], OLE2FRAME: ['OLE object', 'OLE objects'], OLEFRAME: ['OLE object', 'OLE objects'],
  ACAD_TABLE: ['table', 'tables'], '3DSOLID': ['3D solid', '3D solids'], BODY: ['3D body', '3D bodies'], SURFACE: ['surface', 'surfaces'],
  PLANESURFACE: ['surface', 'surfaces'], EXTRUDEDSURFACE: ['surface', 'surfaces'], REVOLVEDSURFACE: ['surface', 'surfaces'], SWEPTSURFACE: ['surface', 'surfaces'],
  LOFTEDSURFACE: ['surface', 'surfaces'], NURBSURFACE: ['surface', 'surfaces'], MESH: ['mesh', 'meshes'], POLYFACE: ['polyface mesh', 'polyface meshes'],
  ACAD_PROXY_ENTITY: ['object from another program', 'objects from other programs'], LIGHT: ['light', 'lights'], SUN: ['sun', 'suns'],
  HELIX: ['helix', 'helices'], SECTIONOBJECT: ['section plane', 'section planes'], GEOPOSITIONMARKER: ['geographic marker', 'geographic markers'],
};
const plural = (type, n) => { const w = NAMES[type] || [`${type} object`, `${type} objects`]; return `${n} ${n === 1 ? w[0] : w[1]}`; };

/** "3 pictures, 1 PDF underlay" from a { TYPE: count } map. */
export function describeDropped(dropped) {
  const m = new Map();
  for (const [t, n] of Object.entries(dropped || {})) { if (!(n > 0)) continue; const w = (NAMES[t] || [t])[0]; const k = NAMES[t] ? w : t; const x = m.get(k) || { t, n: 0 }; x.n += n; m.set(k, x); }
  return [...m.values()].sort((a, b) => b.n - a.n).map((x) => plural(x.t, x.n));
}

function walk(doc, fn) {
  const seen = new Set();
  const lists = [doc.ents || [], doc._model || [], ...(doc.layouts || []).map((l) => (l && l.ents) || []), ...Object.values(doc.blocks || {}).map((b) => (b && b.ents) || [])];
  for (const l of lists) { if (seen.has(l)) continue; seen.add(l); for (const e of l) if (e) fn(e); }
}

/** How many objects of a drawing are carried through unread ({ TYPE: n } from doc.carry, layout.carry, block.carry). */
export function carriedOf(doc) {
  const c = {};
  const add = (list) => { for (const r of list || []) if (r && r.t) { const hid = (r.g || []).some((q) => q[0] === 60 && +q[1] === 1); const k = hid ? '_hidden' : String(r.t).toUpperCase(); c[k] = (c[k] || 0) + 1; } };
  add(doc.carry);
  for (const L of doc.layouts || []) if (L) add(L.carry);
  for (const b of Object.values(doc.blocks || {})) if (b) add(b.carry);
  return c;
}
const describeKept = (kept) => { const k = { ...(kept || {}) }; const hid = k._hidden || 0; delete k._hidden; const out = describeDropped(k); if (hid) out.push(`${hid} hidden object${hid === 1 ? '' : 's'} (dynamic block states and the like)`); return out; };
/** "2 3D solids, 1 PDF underlay" for the objects a drawing carries through without showing them. */
export const describeCarried = (doc) => describeKept(carriedOf(doc));

/**
 * What a save in this format changes or leaves out of 2DCAD's own objects: [{ text }].
 * fmt: 'dwg', 'dxf2018', 'dxf2000', 'dxf12', 'twod'. Pictures, wipeouts, multilines and ordinate dimensions are kept
 * as themselves in DWG and DXF 2000 / 2018; arc length and jogged dimensions in DWG and DXF 2018.
 */
export function formatLosses(doc, fmt) {
  if (fmt === 'twod') return [];
  const r12 = fmt === 'dxf12', old = r12 || fmt === 'dxf2000';
  const c = {};
  const add = (k) => { c[k] = (c[k] || 0) + 1; };
  walk(doc, (e) => {
    if (e.type === 'image' && r12) add('image');
    else if (e.type === 'table') add('table');
    else if (e.type === 'mline' && r12) add('mline');
    else if (e.type === 'region') add('region');
    else if (e.type === 'wipeout' && r12) add('wipeout');
    else if (e.type === 'dim' && ((r12 && e.kind === 'ordinate') || (old && (e.kind === 'arclen' || e.kind === 'jogged')))) add('dim9');
    else if (e.type === 'mleader' && String(e.text ?? '').trim()) add('mleader');
    else if (r12 && (e.type === 'xline' || e.type === 'ray')) add('xline');
  });
  const out = [];
  const say = (k, one, many, how) => { if (c[k]) out.push({ text: `${c[k]} ${c[k] === 1 ? one : many} ${how}` }); };
  say('image', 'picture', 'pictures', 'saved as a frame only (DXF R12 has no pictures)');
  say('table', 'table', 'tables', 'saved as plain lines and text');
  say('mline', 'multiline', 'multilines', 'saved as plain lines');
  say('region', 'region', 'regions', 'saved as plain lines');
  say('wipeout', 'wipeout', 'wipeouts', 'saved as an outline (it no longer hides what is behind it)');
  say('dim9', r12 ? 'ordinate, arc length or jogged dimension' : 'arc length or jogged dimension', r12 ? 'ordinate, arc length or jogged dimensions' : 'arc length or jogged dimensions', `saved as plain lines and text (${r12 ? 'DXF R12' : 'DXF 2000'} has none; DWG and DXF 2018 keep them)`);
  say('mleader', 'multileader with text', 'multileaders with text', 'saved as a block of lines and text (2DCAD reads it back as a multileader)');
  say('xline', 'construction line or ray', 'construction lines or rays', 'saved as ordinary lines (DXF R12 has none)');
  if (r12) { const k = describeCarried(doc); if (k.length) out.push({ text: `${k.join(', ')} that 2DCAD keeps without showing them left out (DXF R12 can't hold them)` }); }
  const cons = Array.isArray(doc.constraints) ? doc.constraints.length : 0;
  if (cons) out.push({ text: `${cons} geometric or dimensional constraint${cons === 1 ? '' : 's'} not saved (only .2dcad files keep them)` });
  let dyn = 0; for (const b of Object.values(doc.blocks || {})) if (b && b.dyn && Array.isArray(b.dyn.params) && b.dyn.params.length) dyn++;
  if (dyn) out.push({ text: `${dyn} dynamic block${dyn === 1 ? '' : 's'} saved with ${dyn === 1 ? 'its' : 'their'} current look only (no grips or options)` });
  if (r12 && (doc.layouts || []).filter(Boolean).length > 1) out.push({ text: `layouts after the first not saved (DXF R12 holds one paper space)` });
  return out;
}

/**
 * Everything a save would lose: the objects not read when the file was opened and not kept (dropped, from
 * parseDXF) and what the format can't hold. [{ text }], empty when nothing is lost.
 */
export function saveLosses(doc, fmt, dropped) {
  const out = describeDropped(dropped).map((t) => ({ text: `${t} from the original file (2DCAD can't read or keep ${/^1 /.test(t) ? 'it' : 'them'} yet)` }));
  return [...out, ...formatLosses(doc, fmt)];
}

/** A fingerprint of a loss list: the same losses are asked about once. */
export const lossKey = (list) => list.map((x) => x.text).join('|');
