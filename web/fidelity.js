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

/**
 * What a save in this format changes or leaves out of 2DCAD's own objects: [{ text }]. fmt: 'dwg', 'dxf2000', 'dxf12', 'twod'.
 */
export function formatLosses(doc, fmt) {
  if (fmt === 'twod') return [];
  const c = {};
  const add = (k) => { c[k] = (c[k] || 0) + 1; };
  walk(doc, (e) => {
    if (e.type === 'image') add('image');
    else if (e.type === 'table') add('table');
    else if (e.type === 'mline') add('mline');
    else if (e.type === 'region') add('region');
    else if (e.type === 'wipeout') add('wipeout');
    else if (e.type === 'dim' && ['ordinate', 'arclen', 'jogged'].includes(e.kind)) add('dim9');
    else if (fmt === 'dxf12' && (e.type === 'xline' || e.type === 'ray')) add('xline');
  });
  const out = [];
  const say = (k, one, many, how) => { if (c[k]) out.push({ text: `${c[k]} ${c[k] === 1 ? one : many} ${how}` }); };
  say('image', 'picture', 'pictures', 'saved as a frame only (the picture itself is not in the file)');
  say('table', 'table', 'tables', 'saved as plain lines and text');
  say('mline', 'multiline', 'multilines', 'saved as plain lines');
  say('region', 'region', 'regions', 'saved as plain lines');
  say('wipeout', 'wipeout', 'wipeouts', 'saved as an outline (it no longer hides what is behind it)');
  say('dim9', 'ordinate, arc length or jogged dimension', 'ordinate, arc length or jogged dimensions', 'saved as plain lines and text');
  say('xline', 'construction line or ray', 'construction lines or rays', 'saved as ordinary lines (DXF R12 has none)');
  const cons = Array.isArray(doc.constraints) ? doc.constraints.length : 0;
  if (cons) out.push({ text: `${cons} geometric or dimensional constraint${cons === 1 ? '' : 's'} not saved (only .2dcad files keep them)` });
  let dyn = 0; for (const b of Object.values(doc.blocks || {})) if (b && b.dyn && Array.isArray(b.dyn.params) && b.dyn.params.length) dyn++;
  if (dyn) out.push({ text: `${dyn} dynamic block${dyn === 1 ? '' : 's'} saved with ${dyn === 1 ? 'its' : 'their'} current look only (no grips or options)` });
  if (fmt === 'dxf12' && (doc.layouts || []).filter(Boolean).length > 1) out.push({ text: `layouts after the first not saved (DXF R12 holds one paper space)` });
  return out;
}

/**
 * Everything a save would lose: the objects not read when the file was opened (dropped, from parseDXF) and
 * what the format can't hold. [{ text }], empty when nothing is lost.
 */
export function saveLosses(doc, fmt, dropped) {
  const out = describeDropped(dropped).map((t) => ({ text: `${t} from the original file (2DCAD can't read ${/^1 /.test(t) ? 'it' : 'them'} yet)` }));
  return [...out, ...formatLosses(doc, fmt)];
}

/** A fingerprint of a loss list: the same losses are asked about once. */
export const lossKey = (list) => list.map((x) => x.text).join('|');
