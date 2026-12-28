// 2DCAD export: SVG and PDF. Pure ES module, no DOM.
import * as BU from './bulge.js';
import { aciToHex, dimGeometry, expandInsert, proxyEnts, clipXline } from './geom.js';
import { effectivePattern, effectiveLwMM, toDashArray, LW_BYLAYER, LW_DEFAULT, LW_BYBLOCK, layerLw } from './linetype.js';
import { hatchSegments, isGradient, gradientGeom, gradientAt } from './hatch.js';
import * as AN from './annot.js';
import * as SF from './strokefont.js';
import * as LY from './layout.js';
import { layerShown, layerPlots } from './layfilter.js';
import * as R9 from './r9geom.js';
import { penColor } from './r14lib.js';

const TAU = Math.PI * 2;
const CAP = 0.718; // Helvetica cap height / em; CAD text height = cap height

// Helvetica advance widths (1/1000 em) for ASCII 32..126
const HW = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,
  1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,
  333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const HW_HI = { 0xb0: 400, 0xb1: 584, 0xd8: 778, 0xf8: 611, 0xb2: 333, 0xb3: 333, 0xb5: 556, 0xd7: 584, 0xa0: 278 };
function charW(c) { return c >= 32 && c <= 126 ? HW[c - 32] : (HW_HI[c] || 556); }
export function textWidth(str, h) {
  let w = 0;
  for (const ch of String(str)) w += charW(ch.codePointAt(0));
  return w / 1000 * h / CAP;
}

// ---------------------------------------------------------------- flattening

function hexToRgb(hex) {
  let h = String(hex || '#000').replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function isWhiteBg(bg) {
  if (bg == null || bg === 'none' || bg === 'transparent') return true;
  const [r, g, b] = hexToRgb(String(bg).toLowerCase() === 'white' ? '#ffffff' : bg);
  return (0.299 * r + 0.587 * g + 0.114 * b) > 160;
}

// Collect world-space primitives with resolved colors.
function collect(doc, opts) {
  const layers = new Map((doc.layers || []).map(l => [l.name, l]));
  const white = opts.whiteBg;
  const pens = opts.penTable && opts.penTable.pens ? opts.penTable : null; // plot style table: index color → pen
  const aciOf = (e) => { let c = parseInt(e.color, 10); if (!(c >= 1 && c <= 255)) { const L = layers.get(e.layer); c = L ? L.color : 7; } return c >= 1 && c <= 255 ? c : 7; };
  const colourOf = e => {
    if (opts.mono && !pens) return '#000000';
    let c = parseInt(e.color, 10), tc = c >= 1 && c <= 255 ? e.tc : undefined;
    if (!(c >= 1 && c <= 255)) { const L = layers.get(e.layer); c = L ? L.color : 7; tc = L ? L.tc : undefined; }
    if (!(c >= 1 && c <= 255)) c = 7;
    let hex;
    try { hex = tc != null ? `#${((tc >>> 0) & 0xffffff).toString(16).padStart(6, '0')}` : aciToHex(c); } catch (_) { hex = '#000000'; }
    if (pens) return penColor(pens, c, hex);
    if (white) {
      const [r, g, b] = hexToRgb(hex);
      if (c === 7 || c === 255 || (r > 235 && g > 235 && b > 235)) hex = '#000000';
    } else if (c === 7) hex = hex || '#e8e8e8';
    return hex;
  };
  // explicit lineweights (object or layer) print at their true width; "Default" falls back to the base pen
  const lw = (e, parent) => {
    if (pens) { const p = pens.pens[aciOf(e)]; if (p && p.lw >= 0) return p.lw; }
    let v = e.lw != null ? e.lw : LW_BYLAYER;
    if (v === LW_BYBLOCK) v = parent && parent.lw != null ? parent.lw : LW_BYLAYER;
    if (v === LW_BYLAYER) v = layerLw(layers.get(e.layer));
    if (v === LW_DEFAULT || v < 0) return 0;
    try { return effectiveLwMM({ ...e, lw: v }, doc); } catch (_) { return v / 100; }
  };
  const dashOf = (e, parent) => { let p = []; try { p = effectivePattern(e, doc, parent); } catch (_) { p = []; } return toDashArray(p, opts.ltK || 1); }; // ltK: PSLTSCALE / MSLTSCALE
  const frozen = opts.frozen instanceof Set ? opts.frozen : new Set(opts.frozen || []);
  const visible = e => { const L = layers.get(e.layer); return layerShown(L) && layerPlots(L) && !frozen.has(e.layer); };
  const prims = [];
  const aciCol = (n, fallback, evenMono) => {
    if ((opts.mono && !evenMono) || !(n >= 1 && n <= 255)) return fallback;
    let hex; try { hex = aciToHex(n); } catch (_) { return fallback; }
    if (white) { const [r, g, b] = hexToRgb(hex); if (n === 7 || n === 255 || (r > 235 && g > 235 && b > 235)) hex = '#000000'; }
    return hex;
  };
  const textPrims = (t, col) => {
    let runs; try { runs = AN.textRuns(t, doc); } catch (_) { runs = []; }
    for (const r of runs) {
      if (r.text === '') continue;
      if (SF.strokeKind(r.font)) { for (const pl of SF.strokeRunPolys(r)) if (pl.length > 1) prims.push({ t: 'poly', pts: pl, closed: false, col: aciCol(r.color, col), lw: r.bold ? 0.35 : 0 }); continue; } // stroke lettering plots as lines
      prims.push({ t: 'text', ...r, col: aciCol(r.color, col), lw: 0 });
    }
  };
  const annot = (g, col) => {
    const own = k => aciCol(g.colors && g.colors[k], col);
    (g.lines || []).forEach((L, i) => prims.push({ t: 'line', a: [L[0], L[1]], b: [L[2], L[3]], col: own(g.kinds && g.kinds[i] === 'e' ? 'ext' : 'dim'), lw: 0 }));
    for (const a of g.arcs || []) prims.push({ t: 'arc', c: a.c, r: a.r, a1: a.a1, a2: a.a2, col: own('dim'), lw: 0 });
    for (const a of g.arrows || []) {
      const sh = AN.arrowShapes(a, g.arrowType, g.arrowSize);
      for (const f of sh.fills) prims.push({ t: 'tri', pts: f, col: own('dim'), lw: 0 });
      for (const L of sh.lines) prims.push({ t: 'line', a: [L[0], L[1]], b: [L[2], L[3]], col: own('dim'), lw: 0 });
    }
    if (g.text && g.text.text) textPrims(g.text.type ? g.text : { type: 'text', align: 'center', ...g.text }, own('text'));
  };
  const add = (e, depth, parent) => {
    if (!e || !visible(e)) return;
    const col = colourOf(e), w = lw(e, parent);
    const P = o => { o.col = col; o.lw = w; prims.push(o); };
    const D = o => { const d = dashOf(e, parent); if (d.length) o.dash = d; P(o); };
    switch (e.type) {
      case 'line': D({ t: 'line', a: [e.x1, e.y1], b: [e.x2, e.y2] }); break;
      case 'circle': D({ t: 'circle', c: [e.cx, e.cy], r: e.r }); break;
      case 'arc': D({ t: 'arc', c: [e.cx, e.cy], r: e.r, a1: e.a1, a2: e.a2 }); break;
      case 'polyline': {
        if (!e.pts || e.pts.length < 2) break;
        if (Array.isArray(e.widths) && e.widths.some(w => w && (w[0] > 0 || w[1] > 0))) { for (const f of BU.widthOutlines(e)) P({ t: 'tri', pts: f }); break; }
        D({ t: 'poly', pts: BU.flatPts(e.pts, !!e.closed), closed: !!e.closed, ...(e.cw > 0 ? { ww: e.cw } : {}) }); break;
      }
      case 'ellipse': D({ t: 'poly', pts: BU.ellFlat(e, 144), closed: BU.ellFull(e) }); break;
      case 'hatch': {
        const loops = (e.loops || []).filter(L => L && L.length >= 3);
        if (!loops.length) break;
        let g; try { g = hatchSegments(e, doc); } catch (_) { g = { solid: true, count: 0, segs: [] }; }
        const hp = { t: 'hatch', loops, solid: !!g.solid, segs: g.segs, count: g.count || 0 };
        if (isGradient(e)) { const gg = gradientGeom(e); if (gg) hp.grad = { ...gg, stops: gg.stops.map(([t, n]) => [t, opts.mono ? grayOf(aciCol(n, col, true)) : aciCol(n, col)]) }; }
        P(hp);
        break;
      }
      case 'point': {
        const m = Number.isFinite(doc.pdmode) ? doc.pdmode | 0 : 0, r = (doc.pdsize > 0 ? doc.pdsize : 1) / 2, x = e.x, y = e.y, base = m & 7;
        if (base === 0 || base === 1) { if (base === 0) P({ t: 'circle', c: [x, y], r: Math.min(r, 0.1) }); }
        if (base === 2) { P({ t: 'line', a: [x - r, y], b: [x + r, y] }); P({ t: 'line', a: [x, y - r], b: [x, y + r] }); }
        if (base === 3) { P({ t: 'line', a: [x - r, y - r], b: [x + r, y + r] }); P({ t: 'line', a: [x - r, y + r], b: [x + r, y - r] }); }
        if (base === 4) P({ t: 'line', a: [x, y], b: [x, y + r] });
        if (m & 32) P({ t: 'circle', c: [x, y], r: r * 0.5 });
        if (m & 64) P({ t: 'poly', pts: [[x - r / 2, y - r / 2], [x + r / 2, y - r / 2], [x + r / 2, y + r / 2], [x - r / 2, y + r / 2]], closed: true });
        break;
      }
      case 'xline': case 'ray': xlines.push({ e, col, w, dash: dashOf(e, parent) }); break;
      case 'table': case 'mline': {
        let list; try { list = proxyEnts(e, doc); } catch (_) { list = []; }
        for (const s of list) add(s, depth + 1, parent || e);
        break;
      }
      case 'region': for (const L of e.loops || []) if (L.length >= 2) D({ t: 'poly', pts: L, closed: true }); break;
      case 'solid': { const pts = e.pts || []; if (pts.length >= 3) { prims.push({ t: 'hatch', loops: [pts], solid: true, segs: [], count: 0, col, lw: 0 }); P({ t: 'poly', pts, closed: true }); } break; }
      case 'wipeout': {
        const pts = e.pts || []; if (pts.length < 3) break;
        prims.push({ t: 'hatch', loops: [pts], solid: true, segs: [], count: 0, col: opts.bgHex || '#ffffff', lw: 0 });
        if (doc.wipeoutFrame == null || doc.wipeoutFrame === 1) P({ t: 'poly', pts, closed: true });
        break;
      }
      case 'image': {
        if (!e.u || !e.v) break;
        prims.push({ t: 'image', o: [e.x, e.y], u: e.u.slice(), v: e.v.slice(), ent: e, clip: R9.imageOutline(e), col, lw: 0 });
        if (doc.imageFrame == null || doc.imageFrame === 1) P({ t: 'poly', pts: R9.imageOutline(e), closed: true });
        break;
      }
      case 'text': case 'mtext': case 'attdef': if (e.text !== undefined && e.text !== '') textPrims(e, col); break;
      case 'dim': case 'mleader': {
        let g; try { g = e.type === 'dim' ? dimGeometry(e, doc) : AN.mleaderGeometry(e, doc); } catch (_) { g = null; }
        if (g) { const n = prims.length; annot(g, col); for (let k = n; k < prims.length; k++) prims[k].lw = w; }
        break;
      }
      case 'insert': {
        if (depth > 16) break;
        let list; try { list = expandInsert(e, doc); } catch (_) { list = []; }
        for (const s of list || []) add(s, depth + 1, parent || e);
        break;
      }
      default: break;
    }
  };
  const xlines = [];
  const all = opts.ents || doc.ents || [];
  for (const e of all.some(x => x && x.type === 'image') ? [...all.filter(x => x && x.type === 'image'), ...all.filter(x => !x || x.type !== 'image')] : all) add(e, 0);
  if (xlines.length) { // construction lines are cut to the extents of everything else (plus a margin)
    let b = prims.length ? extents(prims) : null;
    if (!b) { b = [Infinity, Infinity, -Infinity, -Infinity]; for (const x of xlines) b = [Math.min(b[0], x.e.x), Math.min(b[1], x.e.y), Math.max(b[2], x.e.x), Math.max(b[3], x.e.y)]; }
    const m = Math.max(b[2] - b[0], b[3] - b[1], 10) * 0.1;
    for (const x of xlines) {
      const l = clipXline(x.e, [b[0] - m, b[1] - m, b[2] + m, b[3] + m]);
      if (l) { const o = { t: 'line', a: [l[0], l[1]], b: [l[2], l[3]], col: x.col, lw: x.w }; if (x.dash.length) o.dash = x.dash; prims.push(o); }
    }
  }
  if (opts.gray) for (const p of prims) { p.col = grayOf(p.col); if (p.grad) p.grad.stops = p.grad.stops.map(([t, h]) => [t, grayOf(h)]); }
  if (opts.noLw) for (const p of prims) p.lw = 0;
  else if (opts.lwScale > 0 && opts.lwScale !== 1) for (const p of prims) if (p.lw) p.lw *= opts.lwScale; // Scale lineweights: in proportion to the plot scale
  return prims;
}
function grayOf(hex) {
  const [r, g, b] = hexToRgb(hex);
  const v = Math.round(0.299 * r + 0.587 * g + 0.114 * b), hh = Math.min(255, v).toString(16).padStart(2, '0');
  return `#${hh}${hh}${hh}`;
}

// ---------------------------------------------------------------- pages (layouts, plot areas)

/** Copy of a primitive scaled by s about the origin, then moved by (tx, ty). */
function movePrim(p, s, tx, ty) {
  const P = q => [q[0] * s + tx, q[1] * s + ty];
  const o = { ...p };
  if (o.dash) o.dash = o.dash.map(v => v * s);
  if (o.ww) o.ww = p.ww * s;
  switch (p.t) {
    case 'line': o.a = P(p.a); o.b = P(p.b); break;
    case 'circle': case 'arc': o.c = P(p.c); o.r = p.r * s; break;
    case 'poly': case 'tri': o.pts = p.pts.map(P); break;
    case 'hatch': {
      o.loops = p.loops.map(L => L.map(P));
      if (p.grad) o.grad = p.grad.kind === 'radial' ? { ...p.grad, c: P(p.grad.c), r: p.grad.r * s } : { ...p.grad, p0: P(p.grad.p0), p1: P(p.grad.p1) };
      if (p.segs && p.count) { const S = new Float64Array(p.count * 4); for (let i = 0; i < p.count * 4; i += 2) { S[i] = p.segs[i] * s + tx; S[i + 1] = p.segs[i + 1] * s + ty; } o.segs = S; }
      break;
    }
    case 'text': [o.x, o.y] = P([p.x, p.y]); o.h = p.h * s; if (p.fitW != null) o.fitW = p.fitW * s; break;
    case 'image': o.o = P(p.o); o.u = [p.u[0] * s, p.u[1] * s]; o.v = [p.v[0] * s, p.v[1] * s]; o.clip = p.clip.map(P); break;
  }
  return o;
}
/** A sheet primitive turned 180° about the middle of a W × H sheet. */
function flipPrim(p, W, H) {
  const F = q => [W - q[0], H - q[1]], o = { ...p };
  switch (p.t) {
    case 'line': o.a = F(p.a); o.b = F(p.b); break;
    case 'circle': case 'arc': o.c = F(p.c); if (p.a1 != null) { o.a1 = p.a1 + Math.PI; o.a2 = p.a2 + Math.PI; } break;
    case 'poly': case 'tri': o.pts = p.pts.map(F); break;
    case 'hatch': {
      o.loops = p.loops.map(L => L.map(F));
      if (p.grad) o.grad = p.grad.kind === 'radial' ? { ...p.grad, c: F(p.grad.c) } : { ...p.grad, p0: F(p.grad.p0), p1: F(p.grad.p1) };
      if (p.segs && p.count) { const S = new Float64Array(p.count * 4); for (let i = 0; i < p.count * 4; i += 2) { S[i] = W - p.segs[i]; S[i + 1] = H - p.segs[i + 1]; } o.segs = S; }
      break;
    }
    case 'text': [o.x, o.y] = F([p.x, p.y]); o.rot = (p.rot || 0) + Math.PI; break;
    case 'image': o.o = F(p.o); o.u = [-p.u[0], -p.u[1]]; o.v = [-p.v[0], -p.v[1]]; o.clip = p.clip.map(F); break;
  }
  return o;
}
const rectPrim = (r, col = '#000000') => ({ t: 'poly', pts: [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]], closed: true, col, lw: 0 });

/**
 * Lay out one plotted sheet. o = { layout (name or object), paper, landscape, margin (mm), area:
 * 'layout'|'extents'|'display'|'window', window:[x0,y0,x1,y1], scale:'fit'|mm per unit, center, offset:[x,y] mm,
 * style:'color'|'mono'|'gray', lineweights (default on), vpBorders }.
 * Returns { W, H (mm), groups:[{ prims (sheet mm), clip?:[x0,y0,x1,y1] }], s, placement }.
 */
export function buildPage(doc, o = {}) {
  doc = LY.canonical(doc);
  const lay = o.layout == null ? null : typeof o.layout === 'object' ? o.layout : LY.findLayout(doc, o.layout);
  const sheetPaper = o.paper ? { size: o.paper, landscape: !!o.landscape } : lay ? lay.paper : { size: 'A4', landscape: !!o.landscape };
  const [W, H] = LY.paperDims(sheetPaper);
  const m = o.margin != null ? o.margin : lay && !o.paper ? lay.paper.margins : 10;
  const printable = LY.printableRect({ ...sheetPaper, margins: m });
  const style = String(o.style || (o.mono ? 'mono' : 'color')).toLowerCase();
  const copt = { whiteBg: true, mono: style.startsWith('mono'), gray: style.startsWith('gr'), noLw: o.lineweights === false, penTable: o.penTable || null, lwScale: o.lwScale || 1 };
  const modelPrims = (frozen, ltK = 1) => collect(doc, { ...copt, ents: doc.ents || [], frozen, ltK });
  const vars = doc.vars || {};
  const groups = [];
  let area = o.area || (lay ? 'layout' : 'extents');
  let content; // [{prims, clip}] in the area's own units, before placement
  if (lay) {
    const LW = LY.paperDims(lay.paper);
    content = [];
    for (const vp of lay.viewports || []) {
      if (vp.on === false) continue;
      const M = LY.vpMatrix(vp);
      const ltK = vars.PSLTSCALE !== 0 && vp.scale > 0 ? 1 / vp.scale : 1; // PSLTSCALE 1: linetypes keep their paper size in every viewport
      content.push({ prims: modelPrims(vp.frozenLayers, ltK).map(p => movePrim(p, M[0], M[4], M[5])), clip: [vp.x, vp.y, vp.x + vp.w, vp.y + vp.h], ...(Array.isArray(vp.clip) && vp.clip.length > 2 ? { poly: vp.clip.map(q => q.slice(0, 2)) } : {}) });
      if (o.vpBorders) content.push({ prims: [rectPrim([vp.x, vp.y, vp.x + vp.w, vp.y + vp.h])] });
    }
    content.push({ prims: collect(doc, { ...copt, ents: lay.ents || [] }) });
    if (area === 'layout') area = [0, 0, LW[0], LW[1]];
  } else content = [{ prims: modelPrims(null, vars.MSLTSCALE !== 0 && doc.cannoscale ? 1 / (LY.parseScale(doc.cannoscale) || 1) : 1) }]; // MSLTSCALE: model linetypes follow the annotation scale
  let clipArea = null;
  if (area === 'extents') {
    const all = [];
    for (const g of content) for (const p of g.prims) all.push(p);
    area = extents(all);
  } else if (area === 'display' || area === 'window') {
    const w = o.window || [0, 0, 297, 210];
    area = [Math.min(w[0], w[2]), Math.min(w[1], w[3]), Math.max(w[0], w[2]), Math.max(w[1], w[3])];
    clipArea = area;
  }
  if (!Array.isArray(area)) area = [0, 0, W, H];
  const layout1to1 = lay && (o.area == null || o.area === 'layout') && o.scale !== 'fit' && !o.center;
  const pl = LY.plotPlacement({ area, sheet: [W, H], printable: layout1to1 ? [0, 0, W, H] : printable, scale: o.scale == null ? (lay ? 1 : 'fit') : o.scale, center: o.center != null ? !!o.center : !lay, offset: o.offset });
  const s = pl.s, tx = pl.ox - area[0] * s, ty = pl.oy - area[1] * s;
  const T = r => [r[0] * s + tx, r[1] * s + ty, r[2] * s + tx, r[3] * s + ty];
  const sheetClip = clipArea ? T(clipArea) : null;
  for (const g of content) {
    let clip = g.clip ? T(g.clip) : null;
    if (sheetClip) clip = clip ? [Math.max(clip[0], sheetClip[0]), Math.max(clip[1], sheetClip[1]), Math.min(clip[2], sheetClip[2]), Math.min(clip[3], sheetClip[3])] : sheetClip;
    if (clip && (clip[2] <= clip[0] || clip[3] <= clip[1])) continue;
    groups.push({ prims: g.prims.map(p => movePrim(p, s, tx, ty)), clip, ...(g.poly ? { poly: g.poly.map(q => [q[0] * s + tx, q[1] * s + ty]) } : {}) });
  }
  if (o.upsideDown) for (const g of groups) { // plot upside-down: the whole sheet turned half a turn
    g.prims = g.prims.map(p => flipPrim(p, W, H));
    if (g.clip) g.clip = [W - g.clip[2], H - g.clip[3], W - g.clip[0], H - g.clip[1]];
    if (g.poly) g.poly = g.poly.map(q => [W - q[0], H - q[1]]);
  }
  return { W, H, groups, s, placement: pl, area };
}

function arrowTri(a, size) {
  const c = Math.cos(a.ang), s = Math.sin(a.ang);
  const bx = a.p[0] - c * size, by = a.p[1] - s * size, hw = size / 6;
  return [[a.p[0], a.p[1]], [bx - s * hw, by + c * hw], [bx + s * hw, by - c * hw]];
}

function arcSweep(a1, a2) {
  let s = (a2 - a1) % TAU;
  if (s < 0) s += TAU;
  if (s < 1e-9) s = TAU;
  return s;
}

function textCorners(p) {
  const w = AN.runWidth(p);
  const x0 = p.align === 'center' ? -w / 2 : p.align === 'right' ? -w : 0;
  const c = Math.cos(p.rot || 0), s = Math.sin(p.rot || 0);
  return [[x0, -p.h * 0.3], [x0 + w, -p.h * 0.3], [x0 + w, p.h * 1.05], [x0, p.h * 1.05]].map(([u, v]) => [p.x + u * c - v * s, p.y + u * s + v * c]);
}
// horizontal scale of a run as drawn with the export fonts (fit text stretches to its exact width)
function runScale(p, family) {
  if (p.fitW == null) return p.wf > 0 ? p.wf : 1;
  const base = family === 'mono' ? AN.strWidth(p.text, p.h, 'mono') : family === 'serif' ? AN.strWidth(p.text, p.h, 'serif') : textWidth(p.text, p.h);
  return base > 0 ? p.fitW / base : 1;
}

function extents(prims) {
  let b = [Infinity, Infinity, -Infinity, -Infinity];
  const pt = (x, y) => { if (isFinite(x) && isFinite(y)) { if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; } };
  for (const p of prims) {
    switch (p.t) {
      case 'line': pt(...p.a); pt(...p.b); break;
      case 'circle': pt(p.c[0] - p.r, p.c[1] - p.r); pt(p.c[0] + p.r, p.c[1] + p.r); break;
      case 'arc': {
        const sw = arcSweep(p.a1, p.a2);
        pt(p.c[0] + p.r * Math.cos(p.a1), p.c[1] + p.r * Math.sin(p.a1));
        pt(p.c[0] + p.r * Math.cos(p.a1 + sw), p.c[1] + p.r * Math.sin(p.a1 + sw));
        for (let k = Math.ceil(p.a1 / (Math.PI / 2)); k * Math.PI / 2 <= p.a1 + sw; k++) pt(p.c[0] + p.r * Math.cos(k * Math.PI / 2), p.c[1] + p.r * Math.sin(k * Math.PI / 2));
        break;
      }
      case 'poly': case 'tri': p.pts.forEach(q => pt(q[0], q[1])); break;
      case 'hatch': p.loops.forEach(L => L.forEach(q => pt(q[0], q[1]))); break;
      case 'image': p.clip.forEach(q => pt(q[0], q[1])); break;
      case 'text': textCorners(p).forEach(q => pt(q[0], q[1])); break;
    }
  }
  if (!isFinite(b[0])) b = [0, 0, 100, 100];
  if (b[2] - b[0] < 1e-9) { b[0] -= 1; b[2] += 1; }
  if (b[3] - b[1] < 1e-9) { b[1] -= 1; b[3] += 1; }
  return b;
}

// ---------------------------------------------------------------- SVG

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const f = n => { const s = (Math.abs(n) < 1e-9 ? 0 : n).toFixed(4).replace(/\.?0+$/, ''); return s === '-0' ? '0' : s; };

let gradSeq = 0;
function svgBody(o, prims, st) {
  const Y = y => -y;
  for (const p of prims) {
    switch (p.t) {
      case 'image': {
        const id = `imc${++gradSeq}`;
        o.push(`<clipPath id="${id}"><polygon points="${p.clip.map(q => `${f(q[0])},${f(Y(q[1]))}`).join(' ')}"/></clipPath>`);
        o.push(`<image href="${esc(p.ent.src || '')}" x="0" y="0" width="1" height="1" preserveAspectRatio="none" clip-path="url(#${id})" transform="matrix(${f(p.u[0])} ${f(-p.u[1])} ${f(-p.v[0])} ${f(p.v[1])} ${f(p.o[0] + p.v[0])} ${f(-(p.o[1] + p.v[1]))})"${p.ent.fade > 0 ? ` opacity="${f(1 - p.ent.fade / 100)}"` : ''}/>`);
        break;
      }
      case 'line': o.push(`<line x1="${f(p.a[0])}" y1="${f(Y(p.a[1]))}" x2="${f(p.b[0])}" y2="${f(Y(p.b[1]))}" ${st(p)}/>`); break;
      case 'circle': o.push(`<circle cx="${f(p.c[0])}" cy="${f(Y(p.c[1]))}" r="${f(p.r)}" ${st(p)}/>`); break;
      case 'arc': {
        const s = arcSweep(p.a1, p.a2);
        if (s >= TAU - 1e-9) { o.push(`<circle cx="${f(p.c[0])}" cy="${f(Y(p.c[1]))}" r="${f(p.r)}" ${st(p)}/>`); break; }
        const sx = p.c[0] + p.r * Math.cos(p.a1), sy = p.c[1] + p.r * Math.sin(p.a1);
        const ex = p.c[0] + p.r * Math.cos(p.a1 + s), ey = p.c[1] + p.r * Math.sin(p.a1 + s);
        // world CCW appears clockwise once y is flipped -> sweep-flag 0 in SVG's y-down frame means CCW on screen
        o.push(`<path d="M${f(sx)} ${f(Y(sy))}A${f(p.r)} ${f(p.r)} 0 ${s > Math.PI ? 1 : 0} 0 ${f(ex)} ${f(Y(ey))}" ${st(p)}/>`);
        break;
      }
      case 'poly': {
        const pts = p.pts.map(q => `${f(q[0])},${f(Y(q[1]))}`).join(' ');
        o.push(`<${p.closed ? 'polygon' : 'polyline'} points="${pts}" ${st(p)}/>`);
        break;
      }
      case 'hatch': {
        if (p.solid) {
          const d = p.loops.map(L => 'M' + L.map(q => `${f(q[0])} ${f(Y(q[1]))}`).join('L') + 'Z').join('');
          let fillv = p.col;
          if (p.grad) {
            const id = `grad${++gradSeq}`, stops = p.grad.stops.map(([t, h]) => `<stop offset="${f(t)}" stop-color="${h}"/>`).join('');
            o.push(p.grad.kind === 'radial'
              ? `<defs><radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${f(p.grad.c[0])}" cy="${f(Y(p.grad.c[1]))}" r="${f(p.grad.r)}">${stops}</radialGradient></defs>`
              : `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${f(p.grad.p0[0])}" y1="${f(Y(p.grad.p0[1]))}" x2="${f(p.grad.p1[0])}" y2="${f(Y(p.grad.p1[1]))}">${stops}</linearGradient></defs>`);
            fillv = `url(#${id})`;
          }
          o.push(`<path d="${d}" fill="${fillv}" fill-rule="evenodd" stroke="none"/>`);
          break;
        }
        if (!p.count) break;
        const parts = [];
        for (let i = 0; i < p.count; i++) parts.push(`M${f(p.segs[i * 4])} ${f(Y(p.segs[i * 4 + 1]))}L${f(p.segs[i * 4 + 2])} ${f(Y(p.segs[i * 4 + 3]))}`);
        o.push(`<path d="${parts.join('')}" ${st(p)}/>`);
        break;
      }
      case 'tri': o.push(`<polygon points="${p.pts.map(q => `${f(q[0])},${f(Y(q[1]))}`).join(' ')}" fill="${p.col}" stroke="none"/>`); break;
      case 'text': {
        const anchor = p.align === 'center' ? 'middle' : p.align === 'right' ? 'end' : 'start';
        const deg = -(p.rot || 0) * 180 / Math.PI;
        const fam = AN.fontKind(p.font);
        const k = runScale(p, fam), ob = (p.obl || 0) * 180 / Math.PI;
        const family = esc(AN.fontCss(p.font).replace(/"/g, "'"));
        const extra = `${p.bold ? ' font-weight="bold"' : ''}${p.italic ? ' font-style="italic"' : ''}${p.ul ? ' text-decoration="underline"' : ''}`;
        let pos, tr;
        if (Math.abs(k - 1) > 1e-9 || Math.abs(ob) > 1e-9) {
          pos = 'x="0" y="0"';
          tr = ` transform="translate(${f(p.x)} ${f(Y(p.y))})${Math.abs(deg) > 1e-9 ? ` rotate(${f(deg)})` : ''}${Math.abs(ob) > 1e-9 ? ` skewX(${f(-ob)})` : ''}${Math.abs(k - 1) > 1e-9 ? ` scale(${f(k)} 1)` : ''}"`;
        } else {
          pos = `x="${f(p.x)}" y="${f(Y(p.y))}"`;
          tr = Math.abs(deg) > 1e-9 ? ` transform="rotate(${f(deg)} ${f(p.x)} ${f(Y(p.y))})"` : '';
        }
        o.push(`<text ${pos} font-family="${family}" font-size="${f(p.h / CAP)}" text-anchor="${anchor}" fill="${p.col}" stroke="none" xml:space="preserve"${extra}${tr}>${esc(p.text)}</text>`);
        break;
      }
    }
  }
}

export function toSVG(doc, opts = {}) {
  if (opts.layout != null || opts.area != null) return pageSVG(doc, opts);
  if (doc.layouts) doc = LY.canonical(doc);
  const bg = opts.bg == null ? 'white' : opts.bg;
  const whiteBg = isWhiteBg(bg);
  const prims = collect(doc, { mono: !!opts.mono, whiteBg, bgHex: /^#[0-9a-f]{6}$/i.test(bg) ? bg : '#ffffff' });
  const [x0, y0, x1, y1] = extents(prims);
  const span = Math.max(x1 - x0, y1 - y0);
  const m = opts.margin != null ? opts.margin : span * 0.05;
  const vx = x0 - m, vy = -(y1 + m), vw = x1 - x0 + 2 * m, vh = y1 - y0 + 2 * m;
  const size = opts.size || 1200;
  const k = size / Math.max(vw, vh);
  const sw = opts.strokeWidth || 1;
  const o = [];
  o.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  o.push(`<svg xmlns="http://www.w3.org/2000/svg" version="1.1" viewBox="${f(vx)} ${f(vy)} ${f(vw)} ${f(vh)}" width="${f(vw * k)}" height="${f(vh * k)}">`);
  if (opts.title) o.push(`<title>${esc(opts.title)}</title>`);
  if (bg && bg !== 'none' && bg !== 'transparent') o.push(`<rect x="${f(vx)}" y="${f(vy)}" width="${f(vw)}" height="${f(vh)}" fill="${esc(bg)}"/>`);
  o.push(`<g fill="none" stroke-linecap="round" stroke-linejoin="round">`);
  const st = p => {
    if (p.ww) return `stroke="${p.col}" stroke-width="${f(p.ww)}"${p.dash ? ` stroke-dasharray="${p.dash.map(v => f(v)).join(' ')}"` : ''}`;
    const px = p.lw ? Math.max(sw, p.lw * 3.78) : sw;
    // dashed: lengths are in drawing units, so the stroke must scale with the drawing too
    if (p.dash) return `stroke="${p.col}" stroke-width="${f(px / k)}" stroke-dasharray="${p.dash.map(v => f(v)).join(' ')}"`;
    return `stroke="${p.col}" stroke-width="${f(px)}" vector-effect="non-scaling-stroke"`;
  };
  svgBody(o, prims, st);
  o.push('</g>', '</svg>');
  return o.join('\n') + '\n';
}

/** A plotted sheet (layout or plot area) as SVG sized in millimeters. */
function pageSVG(doc, opts) {
  const pg = buildPage(doc, opts);
  const { W, H } = pg;
  const o = [];
  o.push('<?xml version="1.0" encoding="UTF-8"?>');
  o.push(`<svg xmlns="http://www.w3.org/2000/svg" version="1.1" viewBox="0 ${f(-H)} ${f(W)} ${f(H)}" width="${f(W)}mm" height="${f(H)}mm">`);
  if (opts.title) o.push(`<title>${esc(opts.title)}</title>`);
  o.push(`<rect x="0" y="${f(-H)}" width="${f(W)}" height="${f(H)}" fill="${esc(opts.bg && opts.bg !== 'none' ? opts.bg : 'white')}"/>`);
  const base = opts.lineWidth || 0.25 * 25.4 / 72;
  const st = p => {
    const w = p.ww ? Math.max(base, p.ww) : p.lw ? Math.max(base, p.lw) : base;
    return `stroke="${p.col}" stroke-width="${f(w)}"${p.dash ? ` stroke-dasharray="${p.dash.map(v => f(v)).join(' ')}"` : ''}`;
  };
  const defs = [];
  pg.groups.forEach((g, i) => { if (g.poly) defs.push(`<clipPath id="vpc${i}"><polygon points="${g.poly.map(q => `${f(q[0])},${f(-q[1])}`).join(' ')}"/></clipPath>`); else if (g.clip) defs.push(`<clipPath id="vpc${i}"><rect x="${f(g.clip[0])}" y="${f(-g.clip[3])}" width="${f(g.clip[2] - g.clip[0])}" height="${f(g.clip[3] - g.clip[1])}"/></clipPath>`); });
  if (defs.length) o.push(`<defs>${defs.join('')}</defs>`);
  pg.groups.forEach((g, i) => {
    o.push(`<g fill="none" stroke-linecap="round" stroke-linejoin="round"${g.clip || g.poly ? ` clip-path="url(#vpc${i})"` : ''}>`);
    svgBody(o, g.prims, st);
    o.push('</g>');
  });
  o.push('</svg>');
  return o.join('\n') + '\n';
}

// ---------------------------------------------------------------- PDF

const PAPER = { A4: [595, 842], A3: [842, 1191], A2: [1191, 1684], A1: [1684, 2384], A0: [2384, 3370], LETTER: [612, 792], TABLOID: [792, 1224] };
const p2 = n => { const s = (Math.abs(n) < 1e-6 ? 0 : n).toFixed(3).replace(/\.?0+$/, ''); return s === '-0' ? '0' : s; };

function pdfString(s) {
  let o = '(';
  for (const ch of String(s)) {
    let c = ch.codePointAt(0);
    if (c === 0x2300) c = 0xd8;
    if (c > 255 || (c > 126 && c < 160) || c < 32) c = 63; // '?'
    if (c === 40 || c === 41 || c === 92) o += '\\' + ch;
    else if (c > 126) o += '\\' + c.toString(8).padStart(3, '0');
    else o += String.fromCharCode(c);
  }
  return o + ')';
}

export function toPDF(doc, opts = {}) {
  const list = Array.isArray(opts.pages) && opts.pages.length ? opts.pages.map(p => ({ ...opts, pages: undefined, ...p })) : [opts];
  return pdfFile(list.map(o => pdfPage(doc, o)), opts.title || '2DCAD drawing');
}

const K_PT = 72 / 25.4;
function pdfPage(doc, opts) {
  const baseLw = opts.lineWidth || 0.25;
  if (opts.layout != null || opts.area != null) {
    const pg = buildPage(doc, opts);
    const PW = Math.round(pg.W * K_PT), PH = Math.round(pg.H * K_PT);
    const id = x => x * K_PT;
    const parts = [], imgs = [];
    for (const g of pg.groups) {
      const body = pdfStream(g.prims, id, id, K_PT, baseLw, imgs);
      if (g.poly) parts.push(`q ${g.poly.map((q, i) => `${p2(q[0] * K_PT)} ${p2(q[1] * K_PT)} ${i ? 'l' : 'm'}`).join(' ')} h W n\n${body}\nQ`); // VPCLIP shape
      else if (g.clip) {
        const [a, b, c2, d] = g.clip.map(v => v * K_PT);
        parts.push(`q ${p2(a)} ${p2(b)} ${p2(c2 - a)} ${p2(d - b)} re W n\n${body}\nQ`);
      } else parts.push(`q\n${body}\nQ`);
    }
    return { PW, PH, content: parts.join('\n'), imgs };
  }
  const paper = String(opts.paper || 'A4').toUpperCase();
  let [PW, PH] = PAPER[paper] || PAPER.A4;
  if (opts.landscape) [PW, PH] = [PH, PW];
  const marginPt = (opts.margin != null ? opts.margin : 10) * 72 / 25.4;
  const prims = collect(doc.layouts ? LY.canonical(doc) : doc, { mono: !!opts.mono, whiteBg: true, gray: opts.style === 'gray' });
  const [x0, y0, x1, y1] = extents(prims);
  const s = Math.min((PW - 2 * marginPt) / (x1 - x0), (PH - 2 * marginPt) / (y1 - y0));
  const ox = (PW - (x1 - x0) * s) / 2, oy = (PH - (y1 - y0) * s) / 2;
  const X = x => ox + (x - x0) * s, Y = y => oy + (y - y0) * s;
  const imgs = [];
  return { PW, PH, content: pdfStream(prims, X, Y, s, baseLw, imgs), imgs };
}

/** Content stream for primitives through X/Y (to points) with s points per unit. */
function pdfStream(prims, X, Y, s, baseLw, imgs = []) {
  const c = [];
  c.push('1 J 1 j', `${p2(baseLw)} w`);
  let curS = null, curF = null, curW = baseLw;
  const rgb = hex => hexToRgb(hex).map(v => p2(v / 255)).join(' ');
  const stroke = p => {
    const k = rgb(p.col);
    if (k !== curS) { c.push(`${k} RG`); curS = k; }
    const wv = p.ww ? Math.max(baseLw, p.ww * s) : p.lw ? Math.max(baseLw, p.lw * 72 / 25.4) : baseLw;
    if (wv !== curW) { c.push(`${p2(wv)} w`); curW = wv; }
  };
  const fill = p => { const k = rgb(p.col); if (k !== curF) { c.push(`${k} rg`); curF = k; } };
  let curD = '';
  const dash = p => {
    const d = p.dash ? `[${p.dash.map(v => p2(v * s)).join(' ')}] 0 d` : '[] 0 d';
    if (d !== curD) { if (p.dash || curD) c.push(d); curD = p.dash ? d : ''; }
  };
  const arcPath = (cx, cy, r, a1, sw, move) => {
    const n = Math.max(1, Math.ceil(sw / (Math.PI / 2) - 1e-9));
    const d = sw / n, kk = 4 / 3 * Math.tan(d / 4);
    let a = a1;
    const px = t => cx + r * Math.cos(t), py = t => cy + r * Math.sin(t);
    if (move) c.push(`${p2(X(px(a)))} ${p2(Y(py(a)))} m`);
    for (let i = 0; i < n; i++) {
      const b = a + d;
      const c1x = px(a) - kk * r * Math.sin(a), c1y = py(a) + kk * r * Math.cos(a);
      const c2x = px(b) + kk * r * Math.sin(b), c2y = py(b) - kk * r * Math.cos(b);
      c.push(`${p2(X(c1x))} ${p2(Y(c1y))} ${p2(X(c2x))} ${p2(Y(c2y))} ${p2(X(px(b)))} ${p2(Y(py(b)))} c`);
      a = b;
    }
  };
  for (const p of prims) {
    if (p.t !== 'text' && p.t !== 'tri') dash(p);
    switch (p.t) {
      case 'hatch': {
        if (p.solid && p.grad) { // banded gradient inside the hatch outline (clipped even-odd)
          const path = p.loops.map(L => L.map((q, i) => `${p2(X(q[0]))} ${p2(Y(q[1]))} ${i ? 'l' : 'm'}`).join(' ') + ' h').join('\n');
          c.push('q', path + ' W* n');
          const st = p.grad.stops.map(([t, h]) => [t, hexToRgb(h)]);
          const N = 64;
          if (p.grad.kind === 'radial') {
            for (let i = N; i >= 1; i--) {
              const k = gradientAt(st, i / N), r = p.grad.r * i / N * 1.02;
              c.push(`${k.map(v => p2(v / 255)).join(' ')} rg`);
              arcPath(p.grad.c[0], p.grad.c[1], r, 0, TAU, true); c.push('h f');
            }
          } else {
            const a = p.grad.p0, b = p.grad.p1, L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], n = [-u[1] * L * 2, u[0] * L * 2];
            for (let i = 0; i < N; i++) {
              const k = gradientAt(st, (i + 0.5) / N), t0 = (i / N) * L - (i ? 0.001 * L : L), t1 = ((i + 1) / N) * L + (i === N - 1 ? L : 0);
              const q0 = [a[0] + u[0] * t0, a[1] + u[1] * t0], q1 = [a[0] + u[0] * t1, a[1] + u[1] * t1];
              const pts = [[q0[0] - n[0], q0[1] - n[1]], [q1[0] - n[0], q1[1] - n[1]], [q1[0] + n[0], q1[1] + n[1]], [q0[0] + n[0], q0[1] + n[1]]];
              c.push(`${k.map(v => p2(v / 255)).join(' ')} rg`, pts.map((q, j) => `${p2(X(q[0]))} ${p2(Y(q[1]))} ${j ? 'l' : 'm'}`).join(' ') + ' h f');
            }
          }
          c.push('Q');
          break;
        }
        if (p.solid) {
          fill(p);
          c.push(p.loops.map(L => L.map((q, i) => `${p2(X(q[0]))} ${p2(Y(q[1]))} ${i ? 'l' : 'm'}`).join(' ') + ' h').join('\n') + ' f*');
          break;
        }
        if (!p.count) break;
        stroke(p);
        const S = p.segs;
        for (let i = 0; i < p.count; i += 400) {
          const part = [];
          for (let j = i; j < Math.min(p.count, i + 400); j++) part.push(`${p2(X(S[j * 4]))} ${p2(Y(S[j * 4 + 1]))} m ${p2(X(S[j * 4 + 2]))} ${p2(Y(S[j * 4 + 3]))} l`);
          c.push(part.join(' ') + ' S');
        }
        break;
      }
      case 'image': {
        let data = null; try { data = R9.pdfImageData(p.ent); } catch (_) { data = null; }
        if (!data) break;
        let k = imgs.findIndex(q => q.ent === p.ent);
        if (k < 0) { imgs.push({ ent: p.ent, data }); k = imgs.length - 1; }
        const clip = p.clip.map((q, i) => `${p2(X(q[0]))} ${p2(Y(q[1]))} ${i ? 'l' : 'm'}`).join(' ') + ' h W n';
        const ox = X(p.o[0]), oy = Y(p.o[1]);
        const ux = X(p.o[0] + p.u[0]) - ox, uy = Y(p.o[1] + p.u[1]) - oy, vx = X(p.o[0] + p.v[0]) - ox, vy = Y(p.o[1] + p.v[1]) - oy;
        c.push(`q ${clip} ${p2(ux)} ${p2(uy)} ${p2(vx)} ${p2(vy)} ${p2(ox)} ${p2(oy)} cm /Im${k} Do Q`);
        break;
      }
      case 'line': stroke(p); c.push(`${p2(X(p.a[0]))} ${p2(Y(p.a[1]))} m ${p2(X(p.b[0]))} ${p2(Y(p.b[1]))} l S`); break;
      case 'circle': stroke(p); arcPath(p.c[0], p.c[1], p.r, 0, TAU, true); c.push('h S'); break;
      case 'arc': stroke(p); arcPath(p.c[0], p.c[1], p.r, p.a1, arcSweep(p.a1, p.a2), true); c.push('S'); break;
      case 'poly': {
        stroke(p);
        const seg = p.pts.map((q, i) => `${p2(X(q[0]))} ${p2(Y(q[1]))} ${i ? 'l' : 'm'}`);
        c.push(seg.join(' ') + (p.closed ? ' h S' : ' S'));
        break;
      }
      case 'tri': fill(p); c.push(p.pts.map((q, i) => `${p2(X(q[0]))} ${p2(Y(q[1]))} ${i ? 'l' : 'm'}`).join(' ') + ' h f'); break;
      case 'text': {
        fill(p);
        const fam = AN.fontKind(p.font);
        const font = fam === 'mono' ? '/F3' : fam === 'serif' ? '/F2' : '/F1';
        const fs = p.h * s / CAP;
        const k = runScale(p, fam);
        const w = fam === 'sans' ? textWidth(p.text, p.h) * k : AN.strWidth(p.text, p.h, fam, k);
        const dx = p.align === 'center' ? -w / 2 : p.align === 'right' ? -w : 0;
        const cs = Math.cos(p.rot || 0), sn = Math.sin(p.rot || 0), tn = Math.tan(p.obl || 0);
        const tx = p.x + dx * cs, ty = p.y + dx * sn;
        c.push(`BT ${font} ${p2(fs)} Tf ${p2(k * cs)} ${p2(k * sn)} ${p2(tn * cs - sn)} ${p2(tn * sn + cs)} ${p2(X(tx))} ${p2(Y(ty))} Tm ${pdfString(p.text)} Tj ET`);
        if (p.ul) {
          dash({}); const rc = rgb(p.col); if (rc !== curS) { c.push(`${rc} RG`); curS = rc; }
          const ox = tx - sn * -p.h * 0.15, oy = ty + cs * -p.h * 0.15;
          c.push(`${p2(Math.max(0.3, p.h * s * 0.06))} w ${p2(X(ox))} ${p2(Y(oy))} m ${p2(X(ox + w * cs))} ${p2(Y(oy + w * sn))} l S ${p2(curW)} w`);
        }
        break;
      }
    }
  }
  return c.join('\n');
}

function pdfFile(pages, title) {
  // 1 catalog, 2 pages, 3 info, 4-6 fonts, then a page and its content per sheet
  const n = pages.length;
  const kids = pages.map((_, i) => `${7 + i * 2} 0 R`).join(' ');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids}] /Count ${n} >>`,
    `<< /Producer (2DCAD) /Title ${pdfString(title)} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>',
  ];
  // picture XObjects follow the pages
  let nextObj = 7 + n * 2;
  const imgObjs = [];
  pages.forEach((pg, i) => {
    const xo = (pg.imgs || []).map((im, k) => { const num = nextObj++; imgObjs.push(im.data); return `/Im${k} ${num} 0 R`; });
    const res = `/Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R >>${xo.length ? ` /XObject << ${xo.join(' ')} >>` : ''} /ProcSet [/PDF /Text${xo.length ? ' /ImageB /ImageC' : ''}]`;
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pg.PW} ${pg.PH}] /Resources << ${res} >> /Contents ${8 + i * 2} 0 R >>`);
    objs.push(`<< /Length ${pg.content.length} >>\nstream\n${pg.content}\nendstream`);
  });
  for (const d of imgObjs) {
    let bin = ''; for (let i = 0; i < d.bytes.length; i += 8192) bin += String.fromCharCode.apply(null, d.bytes.subarray(i, i + 8192));
    const cs = d.colors === 1 ? '/DeviceGray' : d.colors === 4 ? '/DeviceCMYK' : '/DeviceRGB';
    objs.push(`<< /Type /XObject /Subtype /Image /Width ${d.w} /Height ${d.h} /ColorSpace ${cs} /BitsPerComponent 8 /Filter /${d.filter}${d.parms ? ` /DecodeParms ${d.parms}` : ''}${d.colors === 4 ? ' /Decode [1 0 1 0 1 0 1 0]' : ''} /Length ${d.bytes.length} >>\nstream\n${bin}\nendstream`);
  }
  let out = '%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n';
  const offs = [];
  objs.forEach((body, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${body}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  offs.forEach(o => { out += String(o).padStart(10, '0') + ' 00000 n \n'; });
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 255;
  return bytes;
}
