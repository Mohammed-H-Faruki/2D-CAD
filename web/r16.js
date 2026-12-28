// 2DCAD — round 16 commands (GAPS.md sections 12-27): DIMLINEAR / DIMALIGNED with <select object> and
// Mtext/Text/Angle/Horizontal/Vertical/Rotated, DIMRADIUS / DIMDIAMETER with Mtext/Text/Angle, MLEADER options, QLEADER,
// -LAYER with every option, TEXTEDIT Mode, ATTIPEDIT, ATTDISP, OBJECTSCALE, -LINETYPE.
// Screens live in app16.js; this file only needs the command context `c` and the app API set by setApp().
import * as G from './geom.js';
import * as AN from './annot.js';
import * as LT from './linetype.js';
import * as X from './r16lib.js';
import * as BE from './blockedit.js';
import { CMDS } from './commands.js';

const isPt = (v) => Array.isArray(v) && typeof v[0] === 'number';
const rad = (d) => (d * Math.PI) / 180;
let A = null;
export function setApp(a) { A = a; }
export const R16 = {};
const STD = 'Standard';
const curDim = (doc) => AN.findKey(doc.dimStyles || {}, doc.cdimstyle || STD) ?? (doc.cdimstyle || STD);
const styleProp = (n) => (String(n).toUpperCase() === STD.toUpperCase() ? {} : { style: n });
const remember = (c, e) => { const a = c.add(e); if (a && a.id) c.st.lastDimId = a.id; return a; };
const measured = (e, doc) => { try { const g = G.dimGeometry({ ...e, text: undefined }, doc); return g.text.text; } catch { return ''; } };

// ------------------------------------------------------------------ DIMLINEAR / DIMALIGNED
async function textOpt(c, k, mk, q) {
  const m = measured(mk(q || [0, 0]), c.doc);
  if (k === 'Mtext') { const t = await c.string(`Enter dimension text <${m}>:`, { spaces: true, default: '<>', inplace: { kind: 'mtext', value: '<>' } }); if (t === null || t === undefined) return undefined; const s = typeof t === 'object' ? t.text : t; return s === '' || s === '<>' ? null : s; }
  const t = await c.string(`Enter dimension text <${m}>:`, { spaces: true, default: '<>' }); if (t === null || t === undefined) return undefined;
  return t === '' || t === '<>' ? null : t;
}
async function linDim(c, kind) {
  const style = styleProp(curDim(c.doc));
  let p1 = await c.point('Specify first extension line origin or <select object>:', { default: '' });
  let p2;
  if (p1 === null || p1 === undefined) return;
  if (!isPt(p1)) {
    const pk = await c.entity('Select object to dimension:', { types: ['line', 'arc', 'circle', 'polyline'] });
    if (!pk || typeof pk === 'string') return;
    const o = X.dimPickOrigins(pk.ent, pk.pt); if (!o) { c.msg('That object cannot be dimensioned this way.'); return; }
    [p1, p2] = o;
  } else {
    p2 = await c.point('Specify second extension line origin:', { base: p1 }); if (!isPt(p2)) return;
  }
  let text, dir, trot, rang;
  const kws = kind === 'linear' ? ['Mtext', 'Text', 'Angle', 'Horizontal', 'Vertical', 'Rotated'] : ['Mtext', 'Text', 'Angle'];
  const mk = (q) => ({ type: 'dim', kind, p1: p1.slice(0, 2), p2: p2.slice(0, 2), p3: q, ...style, ...(dir ? { dir } : {}), ...(text != null ? { text } : {}), ...(trot != null ? { trot } : {}), ...(rang != null ? { rang } : {}) });
  for (;;) {
    const p3 = await c.point(`Specify dimension line location or [${kws.join('/')}]:`, { keywords: kws, rubber: false, preview: (q) => [mk(q)] });
    if (!p3) return;
    if (p3 === 'Mtext' || p3 === 'Text') { const t = await textOpt(c, p3, mk); if (t !== undefined) text = t ?? undefined; continue; }
    if (p3 === 'Angle') { const a = await c.angle('Specify angle of dimension text:', { default: 0 }); if (typeof a === 'number') trot = a; continue; }
    if (p3 === 'Horizontal') { dir = 'h'; rang = undefined; continue; }
    if (p3 === 'Vertical') { dir = 'v'; rang = undefined; continue; }
    if (p3 === 'Rotated') { const a = await c.angle('Specify angle of dimension line <0>:', { default: 0, base: p1 }); if (typeof a === 'number') { rang = a; dir = undefined; } continue; }
    if (!isPt(p3)) continue;
    const e = mk(p3);
    if (kind === 'linear' && !e.dir && e.rang == null) e.dir = G.dimIsHorizontal(e) ? 'h' : 'v';
    remember(c, e);
    c.msg(`Dimension text = ${G.dimGeometry(e, c.doc).text.text}`);
    return;
  }
}
// ------------------------------------------------------------------ DIMRADIUS / DIMDIAMETER
async function radDim(c, kind) {
  const style = styleProp(curDim(c.doc));
  const pick = await c.entity('Select arc or circle:', { types: ['circle', 'arc'] });
  if (!pick || typeof pick === 'string') return;
  const e = pick.ent; let text, trot;
  const mk = (q) => {
    let v = [q[0] - e.cx, q[1] - e.cy], l = Math.hypot(v[0], v[1]); if (l < 1e-9) { v = [1, 0]; l = 1; }
    return { type: 'dim', kind, p1: [e.cx, e.cy], p2: [e.cx + (v[0] / l) * e.r, e.cy + (v[1] / l) * e.r], p3: q, ...style, ...(text != null ? { text } : {}), ...(trot != null ? { trot } : {}) };
  };
  c.msg(`Dimension text = ${String(measured(mk([e.cx + e.r, e.cy]), c.doc)).replace(/^(R|Ø|%%[cC])/, '')}`); // the value alone, no R or Ø
  for (;;) {
    const p3 = await c.point('Specify dimension line location or [Mtext/Text/Angle]:', { keywords: ['Mtext', 'Text', 'Angle'], rubber: false, preview: (q) => [mk(q)] });
    if (!p3) return;
    if (p3 === 'Mtext' || p3 === 'Text') { const t = await textOpt(c, p3, mk, [e.cx + e.r, e.cy]); if (t !== undefined) text = t ?? undefined; continue; }
    if (p3 === 'Angle') { const a = await c.angle('Specify angle of dimension text:', { default: 0 }); if (typeof a === 'number') trot = a; continue; }
    if (!isPt(p3)) continue;
    remember(c, mk(p3)); return;
  }
}
R16.DIMLIN = (c) => linDim(c, 'linear');
R16.DIMALIGNED = (c) => linDim(c, 'aligned');
R16.DIMRAD = (c) => radDim(c, 'radius');
R16.DIMDIA = (c) => radDim(c, 'diameter');

// ------------------------------------------------------------------ MLEADER with its options
const mlo = (c) => (c.st.mlo = c.st.mlo || { ltyp: 'straight', landing: true, content: 'mtext', maxpts: 2, first: 'arrow', ang1: 0, ang2: 0 });
R16.MLEADER = async (c) => {
  const o = mlo(c), h = (() => { const ts = AN.textStyleOf(c.doc, c.doc.ctextstyle); return ts.height > 0 ? ts.height : (c.doc.textsize > 0 ? c.doc.textsize : 2.5); })();
  const style = c.doc.ctextstyle && String(c.doc.ctextstyle).toUpperCase() !== 'STANDARD' ? { style: c.doc.ctextstyle } : {};
  const mk = (pts, text) => ({ type: 'mleader', pts, text, h, ...style, ...(o.ltyp !== 'straight' ? { ltyp: o.ltyp } : {}), ...(o.landing ? {} : { landing: 0 }) });
  let first = o.first;
  for (;;) {
    const p = first === 'arrow' ? 'Specify leader arrowhead location or [leader Landing first/Content first/Options] <Options>:' : first === 'landing' ? 'Specify leader landing location or [leader arrowHead first/Content first/Options] <Options>:' : 'Specify first corner of text or [leader arrowHead first/leader Landing first/Options] <Options>:';
    const kws = first === 'arrow' ? ['leader Landing first', 'Content first', 'Options'] : first === 'landing' ? ['leader arrowHead first', 'Content first', 'Options'] : ['leader arrowHead first', 'leader Landing first', 'Options'];
    const a = await c.point(p, { keywords: kws, default: 'Options' });
    if (a === null || a === undefined) return;
    if (a === 'leader Landing first') { first = o.first = 'landing'; continue; }
    if (a === 'leader arrowHead first') { first = o.first = 'arrow'; continue; }
    if (a === 'Content first') { first = o.first = 'content'; continue; }
    if (a === 'Options' || a === '') { if (await mlOptions(c, o) === false) return; continue; }
    if (!isPt(a)) continue;
    let pts;
    if (first === 'arrow') {
      pts = [a];
      while (pts.length < Math.max(2, o.maxpts)) {
        const q = await c.point(pts.length === 1 ? 'Specify leader landing location:' : 'Specify next point or <done>:', { base: pts[pts.length - 1], preview: (z) => [mk([...pts, z], ' ')] });
        if (!isPt(q)) { if (pts.length < 2) return; break; }
        pts.push(q);
      }
    } else {
      const q = await c.point('Specify leader arrowhead location:', { base: a, preview: (z) => [mk([z, a], ' ')] }); if (!isPt(q)) return;
      pts = [q, a];
    }
    let t;
    if (o.content === 'none') t = '';
    else { t = await c.string('Enter text (\\P starts a new line):', { spaces: true, inplace: { kind: 'mtext', corner: pts[pts.length - 1] } }); if (t === null || t === undefined) return; if (typeof t === 'object') t = t.text; }
    c.add(mk(pts, t));
    return;
  }
};
async function mlOptions(c, o) {
  for (;;) {
    const k = await c.keyword(`Enter an option [Leader type/leader lAnding/Content type/Maxpoints/First angle/Second angle/eXit options] <eXit options>:`, ['Leader type', 'leader lAnding', 'Content type', 'Maxpoints', 'First angle', 'Second angle', 'eXit options'], 'eXit options');
    if (k === null || k === undefined) return false;
    if (k === 'eXit options') return true;
    if (k === 'Leader type') { const v = await c.keyword(`Select a leader type [Straight/sPline/None] <${o.ltyp === 'spline' ? 'sPline' : o.ltyp === 'none' ? 'None' : 'Straight'}>:`, ['Straight', 'sPline', 'None'], o.ltyp === 'spline' ? 'sPline' : o.ltyp === 'none' ? 'None' : 'Straight'); if (v) o.ltyp = v === 'sPline' ? 'spline' : v.toLowerCase(); }
    if (k === 'leader lAnding') { const v = await c.keyword(`Use landing [Yes/No] <${o.landing ? 'Yes' : 'No'}>:`, ['Yes', 'No'], o.landing ? 'Yes' : 'No'); if (v) o.landing = v === 'Yes'; }
    if (k === 'Content type') { const v = await c.keyword('Select a content type [Block/Mtext/None] <Mtext>:', ['Block', 'Mtext', 'None'], 'Mtext'); if (v === 'Block') c.msg('Block content: use the multileader style for block content; Mtext is used here.'); else if (v) o.content = v.toLowerCase(); }
    if (k === 'Maxpoints') { const v = await c.dist(`Enter the maximum points for leader line <${o.maxpts}>`, { default: o.maxpts }); if (typeof v === 'number' && v >= 2) o.maxpts = Math.round(v); }
    if (k === 'First angle' || k === 'Second angle') { const v = await c.angle(`Enter ${k.toLowerCase()} constraint <0>`, { default: 0 }); if (typeof v === 'number') o[k === 'First angle' ? 'ang1' : 'ang2'] = v; }
  }
}

// ------------------------------------------------------------------ QLEADER (LE)
const qset = (doc) => ({ ...X.QLEADER_DEFAULT, ...(doc.qleader || {}) });
R16.QLEADER = async (c) => {
  for (;;) {
    const s = qset(c.doc);
    const a = await c.point('Specify first leader point, or [Settings] <Settings>:', { keywords: ['Settings'], default: 'Settings' });
    if (a === null || a === undefined) return;
    if (a === 'Settings' || a === '') { if (A && A.qleaderDialog && A.getVar('FILEDIA') !== 0) { await A.qleaderDialog(); continue; } await qleaderCmdSettings(c); continue; }
    if (!isPt(a)) continue;
    const pts = [a];
    const h = (() => { const ts = AN.textStyleOf(c.doc, c.doc.ctextstyle); return ts.height > 0 ? ts.height : (c.doc.textsize > 0 ? c.doc.textsize : 2.5); })();
    const max = s.maxpts > 0 ? s.maxpts : 99;
    const mk = (P, t) => ({ type: 'mleader', pts: P, text: t, h, ...(s.ltyp === 'spline' ? { ltyp: 'spline' } : {}), ...(s.arrow && s.arrow !== 'closed' ? { arrowType: s.arrow } : {}) });
    while (pts.length < max) {
      const con = pts.length === 1 ? s.ang1 : s.ang2;
      const q = await c.point(pts.length === 1 ? 'Specify next point:' : 'Specify next point <done>:', { base: pts[pts.length - 1], preview: (z) => [mk([...pts, X.constrainLeader(pts[pts.length - 1], z, con)], ' ')] });
      if (!isPt(q)) { if (pts.length < 2) return; break; }
      pts.push(X.constrainLeader(pts[pts.length - 1], q, con));
    }
    if (s.annot === 'none') { c.add(mk(pts, '')); return; }
    if (s.annot === 'tolerance') { c.add(mk(pts, '')); if (CMDS.TOLERANCE) { c.msg('Place the feature control frame at the leader end.'); await CMDS.TOLERANCE(c); } return; }
    if (s.annot === 'copy') {
      const pk = await c.entity('Select an object to copy:', { types: ['text', 'mtext'] }); if (!pk || typeof pk === 'string') return;
      c.add(mk(pts, pk.ent.text)); return;
    }
    if (s.promptWidth) { const w = await c.dist(`Specify text width <${s.width}>`, { default: s.width }); if (w === null || w === undefined) return; }
    const lines = [];
    for (;;) {
      const t = await c.string(lines.length ? 'Enter next line of annotation text:' : 'Enter first line of annotation text <Mtext>:', { spaces: true, default: '' });
      if (t === null || t === undefined) return;
      if (t === '') break;
      lines.push(t);
    }
    let text = lines.join('\\P');
    if (!lines.length) { const t = await c.string('Enter text (\\P starts a new line):', { spaces: true, inplace: { kind: 'mtext', corner: pts[pts.length - 1] } }); if (t === null || t === undefined) return; text = typeof t === 'object' ? t.text : t; }
    c.add(mk(pts, s.underline ? `\\L${text}` : text));
    return;
  }
};
async function qleaderCmdSettings(c) {
  const s = qset(c.doc);
  const an = await c.keyword(`Annotation type [Mtext/Copy/Tolerance/None] <${s.annot}>:`, ['Mtext', 'Copy', 'Tolerance', 'None'], s.annot[0].toUpperCase() + s.annot.slice(1)); if (!an) return;
  const n = await c.dist(`Maximum points <${s.maxpts}>`, { default: s.maxpts }); if (typeof n !== 'number') return;
  c.editDoc((d) => { d.qleader = { ...s, annot: an.toLowerCase(), maxpts: Math.max(2, Math.round(n)) }; });
}

// ------------------------------------------------------------------ LAYER (palette) and -LAYER (every option)
R16.LAYER = async (c) => { if (A && A.getVar && A.getVar('CMDDIA') === 0) return R16['-LAYER'](c); c.focusLayers(); };
R16['-LAYER'] = async (c) => {
  const names = async (p) => { const s = await c.string(p, { spaces: true }); if (!s) return null; const L = X.matchLayers(c.doc, s); if (!L.length) c.msg('No matching layer names found.'); return L.length ? L : null; };
  const patch = (list, fn) => c.editDoc((d) => { d.layers = d.layers.map((L) => (list.includes(L.name) ? clean(fn({ ...L })) : L)); });
  const clean = (L) => { for (const k of Object.keys(L)) if (L[k] === undefined) delete L[k]; return L; };
  for (;;) {
    const k = await c.keyword(`Current layer:  "${c.doc.current}"\nEnter an option [${X.LAYER_OPTS.join('/')}]:`, X.LAYER_OPTS, null);
    if (!k) return;
    if (k === '?') { const s = await c.string('Enter layer name(s) to list <*>:', { default: '*', spaces: true }); for (const n of X.matchLayers(c.doc, s || '*')) { const L = c.doc.layers.find((l) => l.name === n); c.msg(`${n.padEnd(24)} ${L.visible === false ? 'off' : 'on '} ${L.frozen ? 'frozen' : '      '} ${L.locked ? 'locked' : '      '} ${String(L.color).padStart(3)}  ${L.ltype || 'Continuous'}  ${L.plot === false ? 'no plot' : 'plot'}`); } continue; }
    if (k === 'Make' || k === 'New' || k === 'Set') {
      const s = await c.string(k === 'New' ? 'Enter name list for new layer(s):' : k === 'Make' ? `Enter name for new layer (becomes the current layer) <${c.doc.current}>:` : 'Enter layer name to make current or <select object>:', { spaces: true, default: '' });
      if (s === null || s === undefined) continue;
      if (k === 'Set' && !s) { const pk = await c.entity('Select object whose layer will become current:'); if (pk && typeof pk !== 'string') { c.editDoc((d) => { d.current = pk.ent.layer; }); } continue; }
      const list = String(s).split(',').map((x) => x.trim()).filter(Boolean); if (!list.length) continue;
      const bad = list.find((n) => !/^[^<>\/\\":;?*|=,`]{1,255}$/.test(n)); if (bad) { c.msg(`Invalid layer name "${bad}".`); continue; }
      if (k === 'Set') { const L = c.doc.layers.find((l) => l.name.toLowerCase() === list[0].toLowerCase()); if (!L) { c.msg(`Cannot find layer "${list[0]}".`); continue; } if (L.frozen) { c.msg('Cannot set a frozen layer current.'); continue; } c.editDoc((d) => { d.current = L.name; }); continue; }
      c.editDoc((d) => { for (const n of list) if (!d.layers.some((l) => l.name.toLowerCase() === n.toLowerCase())) d.layers.push({ name: n, color: 7, visible: true, locked: false }); if (k === 'Make') d.current = d.layers.find((l) => l.name.toLowerCase() === list[0].toLowerCase()).name; });
      continue;
    }
    if (k === 'Rename') {
      const from = await c.string('Enter old layer name:', { spaces: true }); if (!from) continue;
      const L = c.doc.layers.find((l) => l.name.toLowerCase() === from.trim().toLowerCase()); if (!L) { c.msg(`Cannot find layer "${from}".`); continue; }
      if (L.name === '0' || /^defpoints$/i.test(L.name)) { c.msg(`Layer ${L.name} cannot be renamed.`); continue; }
      const to = await c.string('Enter new layer name:', { spaces: true }); if (!to || !to.trim()) continue;
      if (c.doc.layers.some((l) => l !== L && l.name.toLowerCase() === to.trim().toLowerCase())) { c.msg(`Layer "${to}" already exists.`); continue; }
      const nn = to.trim(), old = L.name;
      c.editDoc((d) => { const re = (list) => { for (const e of list || []) if (e && e.layer === old) e.layer = nn; }; re(d.ents); for (const lo of d.layouts || []) re(lo.ents); for (const b of Object.values(d.blocks || {})) re(b.ents); d.layers = d.layers.map((l) => (l.name === old ? { ...l, name: nn } : l)); if (d.current === old) d.current = nn; });
      continue;
    }
    if (k === 'ON' || k === 'OFF' || k === 'Freeze' || k === 'Thaw' || k === 'LOck' || k === 'Unlock') {
      const L = await names(`Enter name list of layer(s) to ${k === 'LOck' ? 'lock' : k === 'Unlock' ? 'unlock' : k === 'ON' ? 'turn on' : k === 'OFF' ? 'turn off' : k.toLowerCase()}:`); if (!L) continue;
      if (k === 'Freeze' && L.includes(c.doc.current)) c.msg('Cannot freeze the current layer.');
      if (k === 'OFF' && L.includes(c.doc.current) && !(A && A.getVar && A.getVar('EXPERT') > 0)) { // EXPERT 0 asks first
        const a = await c.keyword(`Really want layer "${c.doc.current}" (the CURRENT layer) off? [Yes/No] <No>:`, ['Yes', 'No'], 'No');
        if (a !== 'Yes') { L.splice(L.indexOf(c.doc.current), 1); if (!L.length) continue; }
      }
      patch(L.filter((n) => !(k === 'Freeze' && n === c.doc.current)), (l) => { if (k === 'ON') l.visible = true; if (k === 'OFF') l.visible = false; if (k === 'Freeze') l.frozen = true; if (k === 'Thaw') l.frozen = undefined; if (k === 'LOck') l.locked = true; if (k === 'Unlock') l.locked = false; return l; });
      continue;
    }
    if (k === 'Color') {
      const v = await c.string('Enter color name or number (1-255) or [Truecolor/COlorbook]:', { default: '' }); if (!v) continue;
      const n = ({ RED: 1, YELLOW: 2, GREEN: 3, CYAN: 4, BLUE: 5, MAGENTA: 6, WHITE: 7 })[String(v).toUpperCase()] ?? parseInt(v, 10);
      if (!(n >= 1 && n <= 255)) { c.msg('Requires a color number 1-255 or a color name.'); continue; }
      const nm = ['', 'red', 'yellow', 'green', 'cyan', 'blue', 'magenta', 'white'][n]; const L = await names(`Enter name list of layer(s) for color ${n}${nm ? ` (${nm})` : ''} <${c.doc.current}>:`) || [c.doc.current]; patch(L, (l) => ({ ...l, color: n })); continue;
    }
    if (k === 'Ltype') {
      const v = await c.string('Enter a loaded linetype name or [?] <Continuous>:', { default: 'Continuous' }); if (v == null) continue;
      if (v === '?') { c.msg(Object.keys(c.doc.linetypes || LT.DEFAULT_LINETYPES).join(', ')); continue; }
      const f = LT.findLinetype(c.doc, v); if (!f) { c.msg(`Linetype "${v}" is not loaded.`); continue; }
      const L = await names(`Enter name list of layer(s) for linetype "${f[0]}" <${c.doc.current}>:`) || [c.doc.current]; patch(L, (l) => ({ ...l, ltype: f[0] === 'Continuous' ? undefined : f[0] })); continue;
    }
    if (k === 'LWeight') {
      const v = await c.string('Enter lineweight (0.0mm - 2.11mm):', { default: '' }); const w = LT.parseLineweight(v); if (w === null || w === -1 || w === -2) { c.msg('Invalid lineweight.'); continue; }
      const L = await names(`Enter name list of layers(s) for lineweight ${v} <${c.doc.current}>:`) || [c.doc.current]; patch(L, (l) => ({ ...l, lw: w < 0 ? undefined : w, lineweight: undefined })); continue;
    }
    if (k === 'TRansparency') {
      const v = await c.dist('Enter transparency value (0-90) <0>', { default: 0 }); if (typeof v !== 'number' || v < 0 || v > 90) { c.msg('Requires 0 to 90.'); continue; }
      const L = await names(`Enter name list of layer(s) for transparency ${v}% <${c.doc.current}>:`) || [c.doc.current]; patch(L, (l) => ({ ...l, transp: v ? Math.round(v) : undefined })); continue;
    }
    if (k === 'MATerial') { c.msg('Materials are for 3D rendering; this program draws in 2D.'); continue; }
    if (k === 'Plot') {
      const v = await c.keyword('Enter a plotting preference [Plot/No plot] <Plot>:', ['Plot', 'No plot'], 'Plot'); if (!v) continue;
      const L = await names(`Enter layer name(s) for this plot preference <${c.doc.current}>:`) || [c.doc.current]; patch(L, (l) => ({ ...l, plot: v === 'Plot' ? undefined : false })); continue;
    }
    if (k === 'Description') {
      const v = await c.string('Enter layer description:', { spaces: true, default: '' }); if (v == null) continue;
      const L = await names(`Enter name list of layer(s) for description <${c.doc.current}>:`) || [c.doc.current]; patch(L, (l) => ({ ...l, desc: v || undefined })); continue;
    }
    if (k === 'rEconcile') {
      const L = await names('Enter name list of layer(s) to reconcile or [?]:'); if (!L) continue;
      patch(L, (l) => ({ ...l, unrec: undefined })); c.msg(`${L.length} layer(s) reconciled.`); continue;
    }
    if (k === 'stAte') {
      const v = await c.keyword('Enter an option [?/Save/Restore/Edit/Name/Delete/Import/EXport]:', ['?', 'Save', 'Restore', 'Edit', 'Name', 'Delete', 'Import', 'EXport'], null); if (!v) continue;
      const states = c.doc.layerStates || {};
      if (v === '?') { c.msg(Object.keys(states).length ? Object.keys(states).join(', ') : 'No saved layer states.'); continue; }
      const n = await c.string(v === 'Save' ? 'Enter new layer state name:' : 'Enter name of layer state:', { spaces: true }); if (!n) continue;
      if (v === 'Save') { c.editDoc((d) => { d.layerStates = { ...(d.layerStates || {}), [n]: X.captureState(d) }; }); c.msg(`Layer state "${n}" saved.`); continue; }
      const key = Object.keys(states).find((s) => s.toLowerCase() === n.toLowerCase()); if (!key) { c.msg(`Layer state "${n}" not found.`); continue; }
      if (v === 'Restore') { c.editDoc((d) => { const st = d.layerStates[key]; X.restoreState(d, Array.isArray(st) ? st : st.layers || []); }); c.msg(`Layer state "${key}" restored.`); continue; }
      if (v === 'Delete') { c.editDoc((d) => { const o = { ...d.layerStates }; delete o[key]; d.layerStates = o; }); continue; }
      if (v === 'Name') { const nn = await c.string('Enter new name:', { spaces: true }); if (nn) c.editDoc((d) => { const o = { ...d.layerStates }; o[nn] = o[key]; delete o[key]; d.layerStates = o; }); continue; }
      c.msg('Use the Layer States Manager for Edit, Import and Export.'); continue;
    }
  }
};

// ------------------------------------------------------------------ TEXTEDIT with Mode (TEXTEDITMODE)
const te0 = () => CMDS.__te0;
R16.TEXTEDIT = async (c) => {
  let mode = (A && A.getVar ? A.getVar('TEXTEDITMODE') : 0) === 1 ? 'Single' : 'Multiple';
  const c2 = Object.create(c); let n = 0;
  c2.entity = async (p, o) => {
    for (;;) {
      if (n > 0 && mode === 'Single') return null;
      const v = await c.entity('Select an annotation object or [Undo/Mode]:', { ...o, keywords: ['Undo', 'Mode'] });
      if (v === 'Mode') { const k = await c.keyword(`Enter a text edit mode option [Single/Multiple] <${mode}>:`, ['Single', 'Multiple'], mode); if (k) { mode = k; if (A && A.setVar) try { A.setVar('TEXTEDITMODE', k === 'Single' ? 1 : 0); } catch { /* */ } } continue; }
      if (v === 'Undo') { if (A && A.undo && n > 0) { A.undo(); n--; } else c.msg('Nothing to undo.'); continue; }
      if (v && typeof v === 'object') n++;
      return v;
    }
  };
  return te0()(c2);
};

// ------------------------------------------------------------------ ATTIPEDIT, ATTDISP
R16.ATTIPEDIT = async (c) => {
  const pk = await c.entity('Select attribute to edit:', { types: ['insert'] }); if (!pk || typeof pk === 'string') return;
  const e = c.get(pk.ent.id) || pk.ent; const at = e.attribs || [];
  if (!at.length) { c.msg('That block has no attributes.'); return; }
  let i = 0, bd = Infinity; at.forEach((a, k) => { const d = Math.hypot((a.x ?? e.x) - pk.pt[0], (a.y ?? e.y) - pk.pt[1]); if (d < bd) { bd = d; i = k; } });
  const a = at[i]; if (a.constant) { c.msg('A constant attribute cannot be edited.'); return; }
  const v = await c.string(`Enter attribute value for ${a.tag} <${a.value ?? ''}>:`, { spaces: true, default: a.value ?? '', inplace: { kind: 'text', edit: { type: 'text', x: a.x, y: a.y, h: a.h || 2.5, rot: a.rot || 0 }, value: a.value ?? '' } });
  if (v === null || v === undefined) return;
  const val = typeof v === 'object' ? v.text : v;
  c.update({ ...e, attribs: at.map((x, k) => (k === i ? { ...x, value: val } : x)) });
};
R16.ATTDISP = async (c) => {
  const cur = c.doc.attmode == null ? 'Normal' : c.doc.attmode === 0 ? 'OFF' : c.doc.attmode === 2 ? 'ON' : 'Normal';
  const k = await c.keyword(`Enter attribute visibility setting [Normal/ON/OFF] <${cur}>:`, ['Normal', 'ON', 'OFF'], cur); if (!k) return;
  c.editDoc((d) => { if (k === 'Normal') delete d.attmode; else d.attmode = k === 'ON' ? 2 : 0; });
  if (A && A.resetGeom) A.resetGeom();
};

// ------------------------------------------------------------------ OBJECTSCALE (add / delete annotation scales on objects)
R16.OBJECTSCALE = async (c) => {
  const ids = await c.select('Select annotative objects:'); if (!ids || !ids.length) return;
  const ents = ids.map((id) => c.get(id)).filter((e) => e && e.anno);
  if (!ents.length) { c.msg('None of those objects is annotative.'); return; }
  if (A && A.objectScaleDialog && A.getVar('CMDDIA') !== 0) { await A.objectScaleDialog(ents.map((e) => e.id)); return; }
  for (;;) {
    const k = await c.keyword('Enter an option [Add/Delete/?] <Add>:', ['Add', 'Delete', '?'], 'Add'); if (!k) return;
    if (k === '?') { for (const e of ents) c.msg(`${e.type}: ${(e.ascales || ['1:1']).join(', ')}`); continue; }
    const n = await c.string('Enter named scale to add or delete <1:1>:', { default: '1:1' }); if (!n) return;
    if (!(X.scaleRatio(n) > 0)) { c.msg('Enter a scale such as 1:50 or 2:1.'); continue; }
    for (const e of ents) c.update(X.editScales(c.get(e.id) || e, n, k === 'Add'));
    c.msg(`${ents.length} object(s) ${k === 'Add' ? 'now support' : 'no longer support'} ${n}.`);
  }
};

// ------------------------------------------------------------------ LIST in the usual layout
R16.LIST = async (c) => {
  const ids = await c.select('Select objects:'); if (!ids || !ids.length) return;
  const sp = A && A.curLayout && A.curLayout() ? 'Paper space' : 'Model space';
  let hmap = null; // the hexadecimal handles the drawing gets when written (DXF / DWG)
  try { const D = await import('./dxf.js'); D.writeDXF(c.doc, { version: 'R2000' }); hmap = D.LAST_HANDLES.map; } catch { hmap = null; }
  for (const id of ids.slice(0, 200)) { const e = c.get(id); if (!e) continue; for (const l of X.listLines(e, c.doc, sp, hmap && hmap.get(e.id))) c.msg(l); c.msg(''); }
  if (ids.length > 200) c.msg(`… ${ids.length - 200} more object(s) not listed.`);
  c.clearSel();
};

export const R16_DESCS = {
  QLEADER: 'Leader with annotation, using the leader settings', ATTIPEDIT: 'Edit one attribute value in place', ATTDISP: 'Show attributes normally, all of them or none',
  OBJECTSCALE: 'Add or delete annotation scales on annotative objects', '-LAYER': 'Layers on the command line (every option)', TEXTEDITMODE: 'TEXTEDIT edits one object (1) or keeps asking (0)',
  '-LINETYPE': 'Linetypes on the command line', CANNOSCALE: 'Current annotation scale', ANNOAUTOSCALE: 'Add the new annotation scale to annotative objects when it changes',
};
export const R16_ALIASES = { LE: 'QLEADER', '-LA': '-LAYER', ATI: 'ATTIPEDIT', '-LT': '-LINETYPE', '-LTYPE': '-LINETYPE', OBJSCALE: 'OBJECTSCALE' };
export function installR16() {
  CMDS.__te0 = CMDS.__te0 || CMDS.TEXTEDIT;
  CMDS['-LINETYPE'] = CMDS['-LINETYPE'] || CMDS.LINETYPE;
  for (const k of Object.keys(R16)) CMDS[k] = R16[k];
}
