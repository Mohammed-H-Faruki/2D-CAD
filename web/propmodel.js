// 2DCAD — the properties palette model (sections and fields per object type), live edits and Quick Select.
// Pure: no DOM. The palette (managers.js) renders sections; edits go through applyProp, which returns new
// entities (entities are never mutated: render caches are per object).
import * as G from './geom.js';
import * as BU from './bulge.js';
import * as AN from './annot.js';
import { hatchArea, patternNames } from './hatch.js';
import * as DB from './dynblock.js';

export const VARIES = '*VARIES*';
export const TYPE_NAMES = { line: 'Line', circle: 'Circle', arc: 'Arc', polyline: 'Polyline', ellipse: 'Ellipse', text: 'Text', mtext: 'MText', attdef: 'Attribute Definition',
  mleader: 'Multileader', dim: 'Dimension', insert: 'Block Reference', hatch: 'Hatch', mline: 'Multiline', region: 'Region', wipeout: 'Wipeout', image: 'Raster Image' };
const D = (r) => (r * 180) / Math.PI, R = (d) => (d * Math.PI) / 180;
const TAU = Math.PI * 2;
const normA = (a) => { const t = a % TAU; return t < 0 ? t + TAU : t; };
const drop = (o) => { for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]; return o; };
const num = (v) => (typeof v === 'number' ? v : parseFloat(v));

function polyStats(e) {
  if (BU.hasBulges(e)) { const pts = e.pts, n = e.closed ? pts.length : pts.length - 1; let L = 0; for (let i = 0; i < n; i++) L += BU.segLength(pts[i], pts[(i + 1) % pts.length], BU.bulgeOf(pts[i])); return { len: L, area: Math.abs(BU.polyArea(e.closed ? pts : pts.map((p, i) => (i === pts.length - 1 ? [p[0], p[1]] : p)))) }; }
  const pts = e.pts || []; let L = 0, A = 0;
  for (let i = 0; i < pts.length - (e.closed ? 0 : 1); i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; L += Math.hypot(b[0] - a[0], b[1] - a[1]); }
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; A += a[0] * b[1] - b[0] * a[1]; }
  return { len: L, area: Math.abs(A) / 2 };
}
const arcSweep = (e) => normA(e.a2 - e.a1) || TAU;

// insert placement matrix (same maths as geom.expandInsert), used to keep attributes in step with edits
function insMatrix(e, doc) {
  const blk = doc && doc.blocks && doc.blocks[e.block]; const b = (blk && blk.base) || [0, 0];
  return G.matMul(G.matTranslate(e.x || 0, e.y || 0), G.matMul(G.matRotate(e.rot || 0), G.matMul(G.matScaleXY(e.sx ?? 1, e.sy ?? 1), G.matTranslate(-b[0], -b[1]))));
}
function invert(M) {
  const [a, b, c, d, e, f] = M; const det = a * d - b * c; if (!det) return [1, 0, 0, 1, 0, 0];
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}
/** Re-place an insert, carrying its attributes along. */
export function movedInsert(old, patch, doc) {
  const n = { ...old, ...patch };
  if (!Array.isArray(old.attribs) || !old.attribs.length) return n;
  const M = G.matMul(insMatrix(n, doc), invert(insMatrix(old, doc)));
  const t = G.transform({ ...old, attribs: old.attribs, x: 0, y: 0, sx: 1, sy: 1, rot: 0 }, M);
  n.attribs = t.attribs;
  return n;
}

// field kinds: num, ang (shown in degrees), text, area (multi-line), sel (opts), color, layer, ltype, lw, transp, bool, ro, vstep
// f(key, label, kind, get, set?, extra)
const f = (key, label, kind, get, set, extra = {}) => ({ key, label, kind, get, set, ...extra });
/** Dimension override fields: shown from the resolved style, a change goes into the dimension's own overrides (ent.ov). */
function dimOv(list) {
  return list.map(([k, label, kind, opts]) => {
    const fk = kind === 'num0' || kind === 'num+' || kind === 'int' ? 'num' : kind;
    return f(`ov.${k}`, label, fk, (e, doc) => { const v = AN.dimStyleOf(doc, e)[k]; return kind === 'bool' ? !!v : v ?? ''; }, (e, v, doc) => {
      let x = v;
      if (kind === 'num0' || kind === 'num+' || kind === 'int') { x = num(v); if (!isFinite(x) || x < 0 || (kind === 'num+' && x <= 0)) return null; if (kind === 'int') x = Math.round(x); }
      if (kind === 'bool') x = v === true || v === 'Yes' || v === '1' || v === 'true';
      if (kind === 'color') x = +v;
      const base = AN.dimStyleOf(doc, { style: e.style }); const ov = { ...(e.ov || {}) };
      if (base[k] === x) delete ov[k]; else ov[k] = x;
      return drop({ ...e, ov: Object.keys(ov).length ? ov : undefined });
    }, opts ? { opts: typeof opts === 'function' ? opts : () => opts } : {});
  });
}
const flipSet = (e, i, v) => { const fl = [...(e.flip || [false, false])]; fl[i] = v === true || v === 'Yes' || v === '1' || v === 'true'; return fl.some(Boolean) ? fl : undefined; };
/** Annotative: on / off, and the object's scale list. */
const ANNO_SEC = () => ({ title: 'Annotative', fields: [
  f('anno', 'Annotative', 'bool', (e) => !!e.anno, (e, v, doc) => { const on = v === true || v === 'Yes' || v === '1' || v === 'true'; return drop({ ...e, anno: on || undefined, ascales: on ? (e.ascales || [(doc && doc.cannoscale) || '1:1']) : undefined }); }),
  ro('ascales', 'Annotative scale', (e) => (e.anno ? (e.ascales || ['1:1']).join(', ') : '')),
] });
const ro = (key, label, get, extra) => f(key, label, 'ro', get, null, extra);

const GENERAL = [
  f('color', 'Color', 'color', (e) => e.color ?? 256, (e, v) => ({ ...e, color: +v })),
  f('layer', 'Layer', 'layer', (e) => e.layer, (e, v, doc) => (doc.layers.some((l) => l.name === v) ? { ...e, layer: v } : null)),
  f('ltype', 'Linetype', 'ltype', (e) => e.ltype || 'ByLayer', (e, v) => drop({ ...e, ltype: v === 'ByLayer' ? undefined : v })),
  f('ltscale', 'Linetype scale', 'num', (e) => e.ltscale ?? 1, (e, v) => (num(v) > 0 ? drop({ ...e, ltscale: num(v) === 1 ? undefined : num(v) }) : null)),
  ro('plotstyle', 'Plot style', () => 'ByColor'),
  f('lw', 'Lineweight', 'lw', (e) => e.lw ?? -1, (e, v) => drop({ ...e, lw: +v === -1 ? undefined : +v })),
  f('transp', 'Transparency', 'transp', (e) => (typeof e.transp === 'number' ? e.transp : 'ByLayer'),
    (e, v) => { if (v === 'ByLayer' || v === '' || v == null) return drop({ ...e, transp: undefined }); const n = Math.round(num(v)); return n >= 0 && n <= 90 ? { ...e, transp: n } : null; }),
  f('hyperlink', 'Hyperlink', 'text', (e) => e.hyperlink || '', (e, v) => drop({ ...e, hyperlink: String(v || '').trim() || undefined })),
  ro('thickness', 'Thickness', () => '0'),
];

const TEXT_STYLE = (doc) => AN.textStyleNames(doc);
function textFields(attdef) {
  const out = [];
  if (attdef) {
    out.push(f('tag', 'Tag', 'text', (e) => e.tag ?? '', (e, v) => (String(v).trim() ? { ...e, tag: String(v).trim().toUpperCase().replace(/\s+/g, '_'), text: String(v).trim().toUpperCase().replace(/\s+/g, '_') } : null)));
    out.push(f('prompt', 'Prompt', 'text', (e) => e.prompt ?? '', (e, v) => ({ ...e, prompt: String(v) })));
    out.push(f('def', 'Value', 'text', (e) => e.def ?? '', (e, v) => ({ ...e, def: String(v) })));
  } else out.push(f('text', 'Contents', 'text', (e) => e.text ?? '', (e, v) => (String(v) !== '' ? withText(e, v) : null)));
  out.push(
    f('style', 'Style', 'sel', (e) => e.style || 'Standard', (e, v) => drop({ ...e, style: v === 'Standard' ? undefined : v }), { opts: TEXT_STYLE }),
    f('just', 'Justify', 'sel', (e) => AN.textJust(e), (e, v, doc) => {
      const n = { ...e, just: v, align: AN.justAlign(v) };
      if ((v === 'A' || v === 'F') && n.ax == null) { let w = 0; try { const r = AN.textRuns(e, doc)[0]; w = r ? AN.runWidth(r) : 0; } catch { /* */ } n.ax = e.x + (w || e.h || 1); n.ay = e.y; }
      return n;
    }, { opts: () => AN.JUSTS, names: AN.JUST_NAMES }),
    f('h', 'Height', 'num', (e) => e.h ?? 2.5, (e, v) => (num(v) > 0 ? { ...e, h: num(v) } : null)),
    f('rot', 'Rotation', 'ang', (e) => e.rot || 0, (e, v) => ({ ...e, rot: R(num(v)) })),
    f('width', 'Width factor', 'num', (e, doc) => e.width ?? AN.textStyleOf(doc, e.style).width ?? 1, (e, v) => (num(v) > 0 ? { ...e, width: num(v) } : null)),
    f('oblique', 'Obliquing', 'ang', (e, doc) => e.oblique ?? AN.textStyleOf(doc, e.style).oblique ?? 0, (e, v) => ({ ...e, oblique: R(num(v)) })),
  );
  return out;
}
const POS = [f('x', 'Position X', 'num', (e) => e.x, (e, v) => moveText(e, num(v) - e.x, 0)), f('y', 'Position Y', 'num', (e) => e.y, (e, v) => moveText(e, 0, num(v) - e.y)), ro('z', 'Position Z', () => 0)];
function moveText(e, dx, dy) { if (!isFinite(dx) || !isFinite(dy)) return null; const n = { ...e, x: e.x + dx, y: e.y + dy }; if (e.ax != null) { n.ax = e.ax + dx; n.ay = e.ay + dy; } return n; }

const segW = (e, ctx, k) => { const i = vIdx(e, ctx); const w = e.widths && e.widths[i]; return w ? +w[k] || 0 : +e.cw || 0; };
function setSegW(e, ctx, k, v) {
  if (!(v >= 0)) return null;
  const n = (e.pts || []).length - (e.closed ? 0 : 1); if (n < 1) return null;
  const i = Math.min(vIdx(e, ctx), n - 1), cw = +e.cw || 0;
  const widths = Array.from({ length: n }, (_, j) => (e.widths && e.widths[j] ? e.widths[j].slice() : [cw, cw]));
  widths[i][k] = v; return drop({ ...e, widths, cw: undefined });
}
function setLineLen(e, L) {
  if (!(L > 0)) return null;
  const a = Math.atan2(e.y2 - e.y1, e.x2 - e.x1) || 0;
  return { ...e, x2: e.x1 + L * Math.cos(a), y2: e.y1 + L * Math.sin(a) };
}

/** Sections per type: [{title, fields}] (General is added for every type). */
const TYPE_SECTIONS = {
  line: () => [{ title: 'Geometry', fields: [
    f('x1', 'Start X', 'num', (e) => e.x1, (e, v) => ({ ...e, x1: num(v) })), f('y1', 'Start Y', 'num', (e) => e.y1, (e, v) => ({ ...e, y1: num(v) })), ro('z1', 'Start Z', () => 0),
    f('x2', 'End X', 'num', (e) => e.x2, (e, v) => ({ ...e, x2: num(v) })), f('y2', 'End Y', 'num', (e) => e.y2, (e, v) => ({ ...e, y2: num(v) })), ro('z2', 'End Z', () => 0),
    ro('dx', 'Delta X', (e) => e.x2 - e.x1), ro('dy', 'Delta Y', (e) => e.y2 - e.y1), ro('dz', 'Delta Z', () => 0),
    f('length', 'Length', 'num', (e) => Math.hypot(e.x2 - e.x1, e.y2 - e.y1), (e, v) => setLineLen(e, num(v))),
    f('angle', 'Angle', 'ang', (e) => normA(Math.atan2(e.y2 - e.y1, e.x2 - e.x1)), (e, v) => { const L = Math.hypot(e.x2 - e.x1, e.y2 - e.y1), a = R(num(v)); return { ...e, x2: e.x1 + L * Math.cos(a), y2: e.y1 + L * Math.sin(a) }; }),
  ] }],
  circle: () => [{ title: 'Geometry', fields: [
    f('cx', 'Center X', 'num', (e) => e.cx, (e, v) => ({ ...e, cx: num(v) })), f('cy', 'Center Y', 'num', (e) => e.cy, (e, v) => ({ ...e, cy: num(v) })), ro('cz', 'Center Z', () => 0),
    f('r', 'Radius', 'num', (e) => e.r, (e, v) => (num(v) > 0 ? { ...e, r: num(v) } : null)),
    f('d', 'Diameter', 'num', (e) => 2 * e.r, (e, v) => (num(v) > 0 ? { ...e, r: num(v) / 2 } : null)),
    f('circ', 'Circumference', 'num', (e) => TAU * e.r, (e, v) => (num(v) > 0 ? { ...e, r: num(v) / TAU } : null)),
    f('area', 'Area', 'num', (e) => Math.PI * e.r * e.r, (e, v) => (num(v) > 0 ? { ...e, r: Math.sqrt(num(v) / Math.PI) } : null)),
  ] }],
  arc: () => [{ title: 'Geometry', fields: [
    ro('sx', 'Start X', (e) => e.cx + e.r * Math.cos(e.a1)), ro('sy', 'Start Y', (e) => e.cy + e.r * Math.sin(e.a1)),
    ro('ex', 'End X', (e) => e.cx + e.r * Math.cos(e.a2)), ro('ey', 'End Y', (e) => e.cy + e.r * Math.sin(e.a2)),
    f('cx', 'Center X', 'num', (e) => e.cx, (e, v) => ({ ...e, cx: num(v) })), f('cy', 'Center Y', 'num', (e) => e.cy, (e, v) => ({ ...e, cy: num(v) })), ro('cz', 'Center Z', () => 0),
    f('r', 'Radius', 'num', (e) => e.r, (e, v) => (num(v) > 0 ? { ...e, r: num(v) } : null)),
    f('a1', 'Start angle', 'ang', (e) => normA(e.a1), (e, v) => ({ ...e, a1: normA(R(num(v))) })),
    f('a2', 'End angle', 'ang', (e) => normA(e.a2), (e, v) => ({ ...e, a2: normA(R(num(v))) })),
    ro('sweep', 'Total angle', (e) => arcSweep(e), { ang: true }), ro('arclen', 'Arc length', (e) => e.r * arcSweep(e)),
    ro('area', 'Area', (e) => { const t = arcSweep(e); return (e.r * e.r * (t - Math.sin(t))) / 2; }),
  ] }],
  ellipse: () => [{ title: 'Geometry', fields: [
    f('cx', 'Center X', 'num', (e) => e.cx, (e, v) => ({ ...e, cx: num(v) })), f('cy', 'Center Y', 'num', (e) => e.cy, (e, v) => ({ ...e, cy: num(v) })), ro('cz', 'Center Z', () => 0),
    f('ma', 'Major radius', 'num', (e) => Math.hypot(e.mx, e.my), (e, v) => { const a = Math.hypot(e.mx, e.my), k = num(v) / a; return k > 0 && num(v) * (e.ratio || 1) > 0 ? { ...e, mx: e.mx * k, my: e.my * k, ratio: Math.min(1, e.ratio) } : null; }),
    f('mi', 'Minor radius', 'num', (e) => Math.hypot(e.mx, e.my) * (e.ratio || 1), (e, v) => { const a = Math.hypot(e.mx, e.my); return num(v) > 0 && num(v) <= a ? { ...e, ratio: num(v) / a } : null; }),
    f('rr', 'Radius ratio', 'num', (e) => e.ratio || 1, (e, v) => (num(v) > 0 && num(v) <= 1 ? { ...e, ratio: num(v) } : null)),
    f('a1', 'Start parameter', 'ang', (e) => normA(e.a1 ?? 0), (e, v) => ({ ...e, a1: normA(R(num(v))) })),
    f('a2', 'End parameter', 'ang', (e) => (BU.ellFull(e) ? TAU : normA(e.a2 ?? TAU)), (e, v) => ({ ...e, a2: normA(R(num(v))) || TAU })),
    ro('area', 'Area', (e) => { const a = Math.hypot(e.mx, e.my), b = a * (e.ratio || 1), sw = BU.ellSweep(e); return BU.ellFull(e) ? Math.PI * a * b : (a * b / 2) * (sw - Math.sin(sw)); }),
  ] }],
  polyline: (ctx) => [{ title: 'Geometry', fields: [
    f('vi', 'Current vertex', 'vstep', (e) => Math.min((ctx.vi || 0), Math.max(0, (e.pts || []).length - 1)), null, { count: (e) => (e.pts || []).length }),
    f('vx', 'Vertex X', 'num', (e) => (e.pts[vIdx(e, ctx)] || [0])[0], (e, v) => setVert(e, ctx, 0, num(v))),
    f('vy', 'Vertex Y', 'num', (e) => (e.pts[vIdx(e, ctx)] || [0, 0])[1], (e, v) => setVert(e, ctx, 1, num(v))),
    f('vb', 'Segment bulge', 'num', (e) => BU.bulgeOf(e.pts[vIdx(e, ctx)]), (e, v) => { const i = vIdx(e, ctx), b = num(v); if (!isFinite(b)) return null; const pts = e.pts.map((p) => p.slice()); pts[i] = b ? [pts[i][0], pts[i][1], b] : [pts[i][0], pts[i][1]]; return { ...e, pts }; }),
    f('sw', 'Start segment width', 'num', (e) => segW(e, ctx, 0), (e, v) => setSegW(e, ctx, 0, num(v))),
    f('ew', 'End segment width', 'num', (e) => segW(e, ctx, 1), (e, v) => setSegW(e, ctx, 1, num(v))),
    f('cw', 'Global width', 'num', (e) => e.cw || 0, (e, v) => (num(v) >= 0 ? drop({ ...e, cw: num(v) || undefined, widths: undefined }) : null)),
    ro('elev', 'Elevation', () => 0),
    ro('length', 'Length', (e) => polyStats(e).len), ro('area', 'Area', (e) => polyStats(e).area),
  ] }, { title: 'Misc', fields: [f('closed', 'Closed', 'bool', (e) => !!e.closed, (e, v) => ({ ...e, closed: v === true || v === 'Yes' || v === '1' || v === 'true' })),
    f('plinegen', 'Linetype generation', 'bool', (e) => !!e.plinegen, (e, v) => drop({ ...e, plinegen: v === true || v === 'Yes' || v === '1' || v === 'true' ? true : undefined }))] }],
  text: () => [{ title: 'Text', fields: textFields(false) }, { title: 'Geometry', fields: POS }, ANNO_SEC(), { title: 'Misc', fields: [
    f('upside', 'Upside down', 'bool', (e) => !!((e.gen | 0) & 4), (e, v) => { const on = v === true || v === 'Yes' || v === '1' || v === 'true'; const g = ((e.gen | 0) & ~4) | (on ? 4 : 0); return drop({ ...e, gen: g || undefined }); }),
    f('backward', 'Backward', 'bool', (e) => !!((e.gen | 0) & 2), (e, v) => { const on = v === true || v === 'Yes' || v === '1' || v === 'true'; const g = ((e.gen | 0) & ~2) | (on ? 2 : 0); return drop({ ...e, gen: g || undefined }); }),
  ] }],
  attdef: () => [{ title: 'Attribute', fields: textFields(true).slice(0, 3) }, { title: 'Text', fields: textFields(true).slice(3) }, { title: 'Geometry', fields: POS },
    { title: 'Misc', fields: [f('invisible', 'Invisible', 'bool', (e) => !!e.invisible, (e, v) => drop({ ...e, invisible: v === true || v === 'Yes' ? true : undefined })),
      f('constant', 'Constant', 'bool', (e) => !!e.constant, (e, v) => drop({ ...e, constant: v === true || v === 'Yes' ? true : undefined }))] }],
  mtext: () => [{ title: 'Text', fields: [
    f('text', 'Contents', 'area', (e) => e.text ?? '', (e, v) => (String(v) !== '' ? withText(e, v) : null)),
    f('style', 'Style', 'sel', (e) => e.style || 'Standard', (e, v) => drop({ ...e, style: v === 'Standard' ? undefined : v }), { opts: TEXT_STYLE }),
    f('attach', 'Justify', 'sel', (e) => String(e.attach || 1), (e, v) => ({ ...e, attach: +v }), { opts: () => ['1', '2', '3', '4', '5', '6', '7', '8', '9'], names: { 1: 'Top left', 2: 'Top center', 3: 'Top right', 4: 'Middle left', 5: 'Middle center', 6: 'Middle right', 7: 'Bottom left', 8: 'Bottom center', 9: 'Bottom right' } }),
    f('h', 'Text height', 'num', (e) => e.h ?? 2.5, (e, v) => (num(v) > 0 ? { ...e, h: num(v) } : null)),
    f('rot', 'Rotation', 'ang', (e) => e.rot || 0, (e, v) => ({ ...e, rot: R(num(v)) })),
    f('lineSpacing', 'Line space factor', 'num', (e) => e.lineSpacing ?? 1, (e, v) => (num(v) > 0 ? drop({ ...e, lineSpacing: num(v) === 1 ? undefined : num(v) }) : null)),
    f('w', 'Defined width', 'num', (e) => e.w || 0, (e, v) => (num(v) >= 0 ? { ...e, w: num(v) } : null)),
    f('bgmask', 'Background mask', 'sel', (e) => (e.bgmask ? 'Yes' : 'No'), (e, v) => drop({ ...e, bgmask: v === 'Yes' ? { off: 1.5 } : undefined }), { opts: () => ['No', 'Yes'] }),
  ] }, { title: 'Geometry', fields: [f('x', 'Position X', 'num', (e) => e.x, (e, v) => ({ ...e, x: num(v) })), f('y', 'Position Y', 'num', (e) => e.y, (e, v) => ({ ...e, y: num(v) }))] }, ANNO_SEC()],
  mleader: () => [{ title: 'Leaders', fields: [
    f('arrowType', 'Arrowhead', 'sel', (e) => e.arrowType || 'closed', (e, v) => ({ ...e, arrowType: v }), { opts: () => AN.ARROWS }),
    f('arrow', 'Arrowhead size', 'num', (e) => e.arrow ?? 2.5, (e, v) => (num(v) >= 0 ? { ...e, arrow: num(v) } : null)),
    f('landing', 'Landing distance', 'num', (e) => e.landing ?? 2.5, (e, v) => (num(v) >= 0 ? { ...e, landing: num(v) } : null)),
  ] }, { title: 'Text', fields: [
    f('text', 'Contents', 'text', (e) => e.text ?? '', (e, v) => ({ ...e, text: String(v) })),
    f('h', 'Text height', 'num', (e) => e.h || 2.5, (e, v) => (num(v) > 0 ? { ...e, h: num(v) } : null)),
  ] }, ANNO_SEC()],
  dim: () => [{ title: 'Misc', fields: [
    f('style', 'Dim style', 'sel', (e) => e.style || 'Standard', (e, v) => drop({ ...e, style: v === 'Standard' ? undefined : v }), { opts: (doc) => AN.dimStyleNames(doc) }),
  ] }, { title: 'Text', fields: [
    ro('measure', 'Measurement', (e) => { try { return G.measure(e); } catch { return NaN; } }, { angIf: (e) => e.kind === 'angular' }),
    f('text', 'Text override', 'text', (e) => e.text ?? '', (e, v) => drop({ ...e, text: v === '' || v === '<>' ? undefined : String(v) })),
    f('trot', 'Text rotation', 'ang', (e) => e.trot || 0, (e, v) => drop({ ...e, trot: num(v) ? R(num(v)) : undefined })),
    ...dimOv([['textH', 'Text height', 'num0'], ['textColor', 'Text color', 'color'], ['textPos', 'Text pos vert', 'sel', ['above', 'centered']], ['dimgap', 'Text offset', 'num0'], ['dimtih', 'Text inside align', 'bool'], ['dimtoh', 'Text outside align', 'bool'], ['txsty', 'Text style', 'sel', (doc) => AN.textStyleNames(doc)]]),
  ] }, { title: 'Lines & Arrows', fields: [
    ...dimOv([['arrowType', 'Arrow', 'sel', AN.ARROWS], ['arrow', 'Arrow size', 'num0'], ['dimColor', 'Dim line color', 'color'], ['extColor', 'Ext line color', 'color'], ['ext', 'Ext line ext', 'num0'], ['gap', 'Ext line offset', 'num0']]),
    f('flip1', 'Arrow 1 flipped', 'bool', (e) => !!(e.flip && e.flip[0]), (e, v) => drop({ ...e, flip: flipSet(e, 0, v) })),
    f('flip2', 'Arrow 2 flipped', 'bool', (e) => !!(e.flip && e.flip[1]), (e, v) => drop({ ...e, flip: flipSet(e, 1, v) })),
  ] }, { title: 'Fit', fields: dimOv([['dimscale', 'Dim scale overall', 'num+']]) },
  { title: 'Primary Units', fields: dimOv([['unit', 'Dim units', 'sel', AN.UNITS], ['dec', 'Precision', 'int'], ['prefix', 'Dim prefix', 'text'], ['suffix', 'Dim suffix', 'text'], ['lfac', 'Dim scale linear', 'num+'], ['zin', 'Suppress zeros', 'int'], ['dsep', 'Decimal separator', 'text']]) },
  { title: 'Alternate Units', fields: dimOv([['dimalt', 'Alt enabled', 'bool'], ['altf', 'Alt scale factor', 'num+'], ['altd', 'Alt precision', 'int'], ['altu', 'Alt format', 'sel', AN.UNITS], ['apost', 'Alt suffix', 'text']]) },
  { title: 'Tolerances', fields: [
    f('tolmode', 'Tolerance display', 'sel', (e, doc) => AN.tolMode(AN.dimStyleOf(doc, e)), (e, v, doc) => { const st = AN.setTolMode(AN.dimStyleOf(doc, e), v); return { ...e, ov: { ...(e.ov || {}), tol: st.tol, lim: st.lim, tp: st.tp, tm: st.tm } }; }, { opts: () => ['none', 'symmetrical', 'deviation', 'limits'] }),
    ...dimOv([['tp', 'Tolerance limit upper', 'num0'], ['tm', 'Tolerance limit lower', 'num0'], ['tdec', 'Tolerance precision', 'int']]),
  ] }, ANNO_SEC()],
  hatch: () => [{ title: 'Pattern', fields: [
    ro('htype', 'Type', (e) => (String(e.pattern || 'SOLID').toUpperCase() === 'SOLID' ? 'Predefined' : e.patdef ? 'Custom' : 'Predefined'), { str: true }),
    f('pattern', 'Pattern name', 'sel', (e) => String(e.pattern || 'SOLID').toUpperCase(), (e, v) => ({ ...e, pattern: v }), { opts: (doc) => patternNames(doc) }),
    f('angle', 'Angle', 'ang', (e) => e.angle || 0, (e, v) => ({ ...e, angle: R(num(v)) })),
    f('scale', 'Scale', 'num', (e) => e.scale ?? 1, (e, v) => (num(v) > 0 ? { ...e, scale: num(v) } : null)),
    f('ox', 'Origin X', 'num', (e) => (e.origin || [0, 0])[0], (e, v) => (isFinite(num(v)) ? { ...e, origin: [num(v), (e.origin || [0, 0])[1]] } : null)),
    f('oy', 'Origin Y', 'num', (e) => (e.origin || [0, 0])[1], (e, v) => (isFinite(num(v)) ? { ...e, origin: [(e.origin || [0, 0])[0], num(v)] } : null)),
  ] }, { title: 'Geometry', fields: [ro('elev', 'Elevation', () => 0), ro('area', 'Area', (e) => { try { return hatchArea(e.loops); } catch { return NaN; } })] },
  { title: 'Misc', fields: [
    f('assoc', 'Associative', 'bool', (e) => e.assoc !== false, (e, v) => drop({ ...e, assoc: v === true || v === 'Yes' || v === '1' || v === 'true' ? undefined : false })),
    f('hstyle', 'Island detection style', 'sel', (e) => e.style || 'normal', (e, v) => ({ ...e, style: v }), { opts: () => ['normal', 'outer', 'ignore'], names: { normal: 'Normal', outer: 'Outer', ignore: 'Ignore' } }),
    ro('bgc', 'Background color', (e) => (e.bgcolor ? `Color ${e.bgcolor}` : 'None'), { str: true }),
  ] }, ANNO_SEC()],
  insert: (ctx, ents, doc) => {
    const secs = [{ title: 'Geometry', fields: [
      f('x', 'Position X', 'num', (e) => e.x, (e, v, d) => movedInsert(e, { x: num(v) }, d)), f('y', 'Position Y', 'num', (e) => e.y, (e, v, d) => movedInsert(e, { y: num(v) }, d)),
      f('sx', 'Scale X', 'num', (e) => e.sx ?? 1, (e, v, d) => (num(v) ? movedInsert(e, { sx: num(v) }, d) : null)),
      f('sy', 'Scale Y', 'num', (e) => e.sy ?? 1, (e, v, d) => (num(v) ? movedInsert(e, { sy: num(v) }, d) : null)),
    ] }, { title: 'Misc', fields: [
      ro('block', 'Name', (e) => e.dynBlock || e.block, { str: true }),
      f('rot', 'Rotation', 'ang', (e) => e.rot || 0, (e, v, d) => movedInsert(e, { rot: R(num(v)) }, d)),
    ] }];
    // attributes: one row per tag shared by the selection
    const tags = []; for (const a of ((ents[0] && ents[0].attribs) || [])) if (ents.every((e) => (e.attribs || []).some((b) => b.tag === a.tag))) tags.push(a.tag);
    if (tags.length) secs.push({ title: 'Attributes', fields: tags.map((t) => f(`att:${t}`, t, 'text', (e) => ((e.attribs || []).find((a) => a.tag === t) || {}).value ?? '',
      (e, v) => ({ ...e, attribs: e.attribs.map((a) => (a.tag === t ? { ...a, value: String(v) } : a)) }))) });
    const blk = doc && doc.blocks && ents[0] && doc.blocks[ents[0].block];
    if (blk && blk.xref) secs[1].fields.push(ro('xref', 'External reference', () => blk.xref.path || ents[0].block, { str: true }));
    if (blk && blk.underlay) {
      secs[1].fields.push(ro('uname', 'Underlay name', () => blk.underlay.name || '', { str: true }), ro('upage', 'Page', () => blk.underlay.page || 1),
        f('ufade', 'Fade', 'num', (e) => e.ufade ?? 25, (e, v) => (num(v) >= 0 && num(v) <= 80 ? { ...e, ufade: num(v) } : null)));
      if (ents.every((e) => Array.isArray(e.uclip))) secs[1].fields.push(f('uclipOn', 'Show clipped', 'sel', (e) => (e.uclipOn === false ? 'No' : 'Yes'), (e, v) => ({ ...e, uclipOn: v !== 'No' }), { opts: () => ['Yes', 'No'] }));
    }
    const def = DB.defOf(doc, ents[0]);
    if (def && ents.every((e) => DB.defName(e) === DB.defName(ents[0]))) secs.push({ title: 'Custom', fields: dynFields(def) });
    secs.push(ANNO_SEC());
    return secs;
  },
};
/** Properties palette rows for a dynamic block's parameters (values per insert; edits re-evaluate the insert). */
function dynFields(def) {
  const out = [];
  const V = (e) => DB.resolve(def, e.dyn || {});
  const put = (name, conv) => (e, v, d) => DB.applyValues(d, e, { ...(e.dyn || {}), [name]: conv(v) }, name);
  for (const p of def.dyn.params) {
    const key = `dyn:${p.name}`, ch = DB.choices(p);
    if (p.type === 'point') {
      out.push(f(`${key}:x`, `${p.name} X`, 'num', (e) => p.p[0] + V(e)[p.name][0], put(p.name, (v) => v), { set: (e, v, d) => DB.applyValues(d, e, { ...(e.dyn || {}), [p.name]: [num(v) - p.p[0], V(e)[p.name][1]] }, p.name) }));
      out.push(f(`${key}:y`, `${p.name} Y`, 'num', (e) => p.p[1] + V(e)[p.name][1], null, { set: (e, v, d) => DB.applyValues(d, e, { ...(e.dyn || {}), [p.name]: [V(e)[p.name][0], num(v) - p.p[1]] }, p.name) }));
    } else if (p.type === 'flip') out.push(f(key, p.name, 'sel', (e) => (V(e)[p.name] ? 'Flipped' : 'Not flipped'), put(p.name, (v) => (v === 'Flipped' ? 1 : 0)), { opts: () => ch }));
    else if (ch) out.push(f(key, p.name, 'sel', (e) => (p.type === 'linear' || p.type === 'rotation' ? String(V(e)[p.name]) : V(e)[p.name]), put(p.name, (v) => (p.type === 'linear' ? num(v) : v)), { opts: () => ch.map(String) }));
    else if (p.type === 'rotation') out.push(f(key, p.name, 'ang', (e) => V(e)[p.name], put(p.name, (v) => R(num(v)))));
    else out.push(f(key, p.name, 'num', (e) => V(e)[p.name], put(p.name, (v) => num(v))));
  }
  return out;
}
/** New contents: placeholders %<...>% make (or keep) a field; plain text ends one. */
function withText(e, v) {
  const n = { ...e, text: String(v) };
  if (/%<\s*[A-Za-z]+/.test(n.text)) n.fld = n.text; else delete n.fld;
  return n;
}
const vIdx = (e, ctx) => Math.max(0, Math.min((ctx.vi || 0), (e.pts || []).length - 1));
function setVert(e, ctx, k, v) { if (!isFinite(v)) return null; const i = vIdx(e, ctx); const pts = e.pts.map((p) => p.slice()); if (!pts[i]) return null; pts[i][k] = v; return { ...e, pts }; }

const same = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a)) : a === b);

/** Counts for the type dropdown: [{key:'all'|type, label:'All (3)'|'Line (2)', n}] */
export function typeGroups(ents) {
  const cnt = {}; for (const e of ents) cnt[e.type] = (cnt[e.type] || 0) + 1;
  const out = [];
  if (Object.keys(cnt).length > 1) out.push({ key: 'all', label: `All (${ents.length})`, n: ents.length });
  for (const [t, n] of Object.entries(cnt)) out.push({ key: t, label: `${TYPE_NAMES[t] || t} (${n})`, n });
  return out;
}

/**
 * Sections for a selection (already filtered to one group). Each field gets .value (VARIES when the
 * objects disagree). ctx: { vi } (polyline vertex stepper).
 */
export function propSections(ents, doc, ctx = {}) {
  if (!ents.length) return [];
  const types = new Set(ents.map((e) => e.type));
  const secs = [{ title: 'General', fields: GENERAL }];
  if (types.size === 1) { const mk = TYPE_SECTIONS[ents[0].type]; if (mk) secs.push(...mk(ctx, ents, doc)); }
  return secs.map((s) => ({ title: s.title, fields: s.fields.map((fd) => {
    let v; try { v = fd.get(ents[0], doc); } catch { v = undefined; }
    for (const e of ents.slice(1)) { let w; try { w = fd.get(e, doc); } catch { w = undefined; } if (!same(v, w)) { v = VARIES; break; } }
    const out = { ...fd, value: v, ro: !fd.set };
    if (fd.kind === 'vstep') out.count = fd.count(ents[0]);
    if (fd.angIf) out.ang = fd.angIf(ents[0]);
    if (typeof fd.opts === 'function') out.options = fd.opts(doc);
    return out;
  }) }));
}
/** Look a field up by key or label (case-insensitive). */
export function findField(secs, k) {
  const l = String(k).toLowerCase();
  for (const s of secs) for (const fd of s.fields) if (fd.key.toLowerCase() === l || fd.label.toLowerCase() === l) return fd;
  return null;
}
/** Apply one field edit to each entity; returns the new entities (null where the value was refused). */
export function applyProp(ents, key, value, doc, ctx = {}) {
  const secs = propSections(ents, doc, ctx);
  const fd = findField(secs, key);
  if (!fd || !fd.set) return ents.map(() => null);
  let v = value;
  if (fd.kind === 'num' || fd.kind === 'ang') { v = num(value); if (!isFinite(v)) return ents.map(() => null); }
  return ents.map((e) => { try { const n = fd.set(e, v, doc, ctx); return n && n !== e ? n : null; } catch { return null; } });
}

// ------------------------------------------------------------------ Quick Select
export const QS_OPS = ['=', '<>', '>', '<', '*'];
const QS_OP_NAMES = { '=': '= Equals', '<>': '<> Not Equal', '>': '> Greater than', '<': '< Less than', '*': 'Select All' };
export const qsOpName = (o) => QS_OP_NAMES[o] || o;
/** Properties offered for an object type ('all' → the General ones). */
export function qsProps(type, doc, sample) {
  const ents = sample ? [sample] : type && type !== 'all' ? [sampleOf(type)] : [];
  const secs = ents.length ? propSections(ents, doc) : [{ fields: GENERAL }];
  const out = [];
  for (const s of secs) for (const fd of s.fields) if (fd.kind !== 'vstep') out.push({ key: fd.key, label: fd.label, kind: fd.kind });
  return out;
}
function sampleOf(type) {
  const S = { line: { x1: 0, y1: 0, x2: 1, y2: 0 }, circle: { cx: 0, cy: 0, r: 1 }, arc: { cx: 0, cy: 0, r: 1, a1: 0, a2: 1 }, polyline: { pts: [[0, 0], [1, 0]] },
    text: { x: 0, y: 0, h: 1, text: 'a' }, mtext: { x: 0, y: 0, h: 1, text: 'a' }, attdef: { x: 0, y: 0, h: 1, tag: 'A', text: 'A' }, insert: { block: '', x: 0, y: 0 },
    dim: { kind: 'linear', p1: [0, 0], p2: [1, 0], p3: [0, 1] }, hatch: { loops: [] }, mleader: { pts: [[0, 0], [1, 1]], text: '' } };
  return { type, layer: '0', color: 256, ...(S[type] || {}) };
}
function fieldValue(e, key, doc) {
  const secs = propSections([e], doc);
  const fd = findField(secs, key);
  return fd ? fd.value : undefined;
}
function compare(v, op, want, kind) {
  if (op === '*') return true;
  if (v === undefined) return false;
  let a = v, b = want;
  if (kind === 'ang' && typeof a === 'number') a = D(a);
  if (kind === 'color') { a = +a; b = /^bylayer$/i.test(String(want)) ? 256 : /^byblock$/i.test(String(want)) ? 0 : +want; }
  if (kind === 'lw') { b = /^bylayer$/i.test(String(want)) ? -1 : /^byblock$/i.test(String(want)) ? -2 : /^default$/i.test(String(want)) ? -3 : Math.round(parseFloat(want) * (String(want).includes('.') ? 100 : 1)); }
  if (kind === 'transp' && /^bylayer$/i.test(String(b))) b = 'ByLayer';
  if (kind === 'bool') { a = a ? 1 : 0; b = /^(yes|true|1|on)$/i.test(String(want)) ? 1 : 0; }
  const an = typeof a === 'number' ? a : parseFloat(a), bn = typeof b === 'number' ? b : parseFloat(b);
  const numeric = typeof a === 'number' && isFinite(bn);
  if (op === '=' || op === '<>') {
    const eq = numeric ? Math.abs(an - bn) <= 1e-6 * Math.max(1, Math.abs(bn)) : wildEq(String(a), String(b));
    return op === '=' ? eq : !eq;
  }
  if (!numeric) { const c = String(a).localeCompare(String(b), undefined, { sensitivity: 'base' }); return op === '>' ? c > 0 : c < 0; }
  return op === '>' ? an > bn : an < bn;
}
function wildEq(a, b) {
  if (/[*?]/.test(b)) return new RegExp(`^${b.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i').test(a);
  return a.toLowerCase() === b.toLowerCase();
}
/**
 * Quick Select. crit = { type:'all'|type, prop: key or label, op: '='|'<>'|'>'|'<'|'*', value, exclude?:bool }.
 * Returns the ids of the matching entities among `ents`.
 */
export function quickSelect(ents, doc, crit) {
  const type = !crit.type || /^all/i.test(crit.type) ? 'all' : String(crit.type).toLowerCase();
  const pool = type === 'all' ? ents : ents.filter((e) => e.type === type || (TYPE_NAMES[e.type] || '').toLowerCase() === type);
  const props = qsProps(type, doc);
  const pk = String(crit.prop || 'Color').toLowerCase();
  const pd = props.find((p) => p.key.toLowerCase() === pk || p.label.toLowerCase() === pk) || { key: crit.prop, kind: 'text' };
  const hits = pool.filter((e) => compare(fieldValue(e, pd.key, doc), crit.op || '=', crit.value, pd.kind));
  const ids = hits.map((e) => e.id);
  if (crit.exclude) { const s = new Set(ids); return pool.filter((e) => !s.has(e.id)).map((e) => e.id); }
  return ids;
}
export { D as toDeg, R as toRad };
