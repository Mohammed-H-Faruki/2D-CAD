// 2DCAD — Canvas2D renderer (world y-up → screen y-down).
import * as BU from './bulge.js';
import * as G from './geom.js';
import * as SF from './strokefont.js';
import { niceStep } from './cmdparse.js';
import { effectivePattern, effectiveLwMM, toDashArray, hasDots, lwPixels, findLinetype, effectiveLtypeName } from './linetype.js';
import { hatchSegments, isSolid, isGradient, gradientGeom, flatten as flatCurve } from './hatch.js';
import { ltMarks, markLines } from './patlib.js';
import * as K from './constraints.js';
import * as AN from './annot.js';
import { layerShown, entAlpha } from './layfilter.js';
import * as R9 from './r9geom.js';

const LINEAR = new Set(['line', 'circle', 'arc', 'polyline', 'ellipse', 'xline', 'ray', 'region']);
/** Snap marker look (OPTIONS → Drafting) and frame display of images / wipeouts (IMAGEFRAME, WIPEOUT Frames). */
export const MARKER = { size: 6, color: '#45f545' }; // AutoSnap marker: half-size in CSS px, color (a bright green, as AutoCAD's dark model space)
// pictures, decoded once per data URL; onLoad is set by the app to redraw when one arrives
const imgCache = new Map();
export const IMAGES = { onLoad: null };
function imageOf(src) {
  if (!src || typeof Image === 'undefined') return null;
  let im = imgCache.get(src);
  if (!im) { im = new Image(); im.onload = () => { if (IMAGES.onLoad) IMAGES.onLoad(); }; im.src = src; imgCache.set(src, im); }
  return im.complete && im.naturalWidth ? im : null;
}
const frameOn = (doc, key) => { const v = doc && doc[key]; return v == null ? true : v !== 0 && v !== false; };
const hatchCache = new WeakMap();
/** Clipped pattern segments for a hatch, cached per entity object (entities are replaced on edit). */
export function hatchGeom(ent, doc) {
  let g = hatchCache.get(ent);
  if (!g) { try { g = hatchSegments(ent, doc); } catch { g = { solid: true, segs: new Float64Array(0), count: 0, dense: false, spacing: 0 }; } hatchCache.set(ent, g); }
  return g;
}

function loopsPath(ctx, view, loops) {
  ctx.beginPath();
  for (const L of loops || []) {
    if (!L || L.length < 3) continue;
    L.forEach((p, i) => { const q = view.w2s(p[0], p[1]); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); });
    ctx.closePath();
  }
}

function drawHatch(ctx, view, ent, doc, style, color) {
  const g = hatchGeom(ent, doc);
  const solid = g.solid || isSolid(ent);
  if (solid) {
    loopsPath(ctx, view, ent.loops);
    if (style.dash) { ctx.stroke(); return; }
    if (!style.color && isGradient(ent)) {
      try {
        const gg = gradientGeom(ent);
        let grad;
        if (gg.kind === 'radial') { const c = view.w2s(gg.c[0], gg.c[1]); grad = ctx.createRadialGradient(c[0], c[1], 0, c[0], c[1], Math.max(1, gg.r * view.scale)); }
        else { const a = view.w2s(gg.p0[0], gg.p0[1]), b = view.w2s(gg.p1[0], gg.p1[1]); grad = ctx.createLinearGradient(a[0], a[1], b[0], b[1]); }
        for (const [t, aci] of gg.stops) grad.addColorStop(t, hexOf(aci, color));
        ctx.fillStyle = grad; ctx.fill('evenodd'); ctx.fillStyle = color;
        return;
      } catch { /* fall back to a plain fill */ }
    }
    if (style.color) { ctx.save(); ctx.globalAlpha *= 0.4; ctx.fill('evenodd'); ctx.restore(); ctx.stroke(); return; }
    ctx.fill('evenodd');
    return;
  }
  const px = g.spacing * view.scale;
  if (g.dense || px < 1.5) { // too fine to show line by line: draw an even tone instead
    loopsPath(ctx, view, ent.loops);
    ctx.save(); ctx.globalAlpha *= g.dense ? 0.5 : Math.max(0.15, Math.min(0.6, 0.9 / Math.max(px, 0.1))); ctx.fill('evenodd'); ctx.restore();
    if (style.dash) ctx.stroke();
    return;
  }
  const [x0, y0, x1, y1] = view.worldRect();
  const S = g.segs, cull = g.count > 2000;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < g.count; i++) {
    const ax = S[i * 4], ay = S[i * 4 + 1], bx = S[i * 4 + 2], by = S[i * 4 + 3];
    if (cull && ((ax < x0 && bx < x0) || (ax > x1 && bx > x1) || (ay < y0 && by < y0) || (ay > y1 && by > y1))) continue;
    const A = view.w2s(ax, ay), B = view.w2s(bx, by);
    ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]);
  }
  ctx.stroke();
  if (style.dash) { ctx.setLineDash(style.dash); loopsPath(ctx, view, ent.loops); ctx.stroke(); }
  ctx.restore();
}

export const THEME = {
  bg: '#212830', gridMinor: 'rgba(255,255,255,0.045)', gridMajor: 'rgba(255,255,255,0.10)',
  axisX: 'rgba(230,90,80,0.55)', axisY: 'rgba(90,200,120,0.55)',
  sel: '#5fb3ff', hover: '#ffd166', preview: '#9fe8c8', grip: '#3d8bfd',
};

export class View {
  constructor() { this.cx = 100; this.cy = 70; this.scale = 3; this.w = 800; this.h = 600; this.dpr = 1; }
  w2s(x, y) { return [(x - this.cx) * this.scale + this.w / 2, this.h / 2 - (y - this.cy) * this.scale]; }
  s2w(sx, sy) { return [(sx - this.w / 2) / this.scale + this.cx, (this.h / 2 - sy) / this.scale + this.cy]; }
  worldRect() { const a = this.s2w(0, this.h), b = this.s2w(this.w, 0); return [a[0], a[1], b[0], b[1]]; }
  zoomAt(sx, sy, f) {
    const [wx, wy] = this.s2w(sx, sy);
    this.scale = Math.min(1e7, Math.max(1e-7, this.scale * f));
    this.cx = wx - (sx - this.w / 2) / this.scale;
    this.cy = wy + (sy - this.h / 2) / this.scale;
  }
  fit(bb, margin = 0.08) {
    const dx = Math.max(bb[2] - bb[0], 1e-6), dy = Math.max(bb[3] - bb[1], 1e-6);
    this.scale = Math.min(this.w / dx, this.h / dy) * (1 - 2 * margin);
    if (!isFinite(this.scale) || this.scale <= 0) this.scale = 1;
    this.cx = (bb[0] + bb[2]) / 2; this.cy = (bb[1] + bb[3]) / 2;
  }
}

// layer lookup by name: a name -> position map per layers array, checked on every hit (layers can be edited in place)
const LAYPOS = new WeakMap();
export function layerOf(doc, name) {
  const ls = doc.layers;
  let m = LAYPOS.get(ls);
  if (m) { const i = m.get(name); if (i !== undefined) { const l = ls[i]; if (l && l.name === name) return l; } else if (m.n === ls.length) return undefined; }
  m = new Map(); m.n = ls.length; ls.forEach((l, i) => { if (!m.has(l.name)) m.set(l.name, i); }); LAYPOS.set(ls, m);
  const i = m.get(name); return i === undefined ? undefined : ls[i];
}
/** Drop cached render geometry (blocks redefined, entities edited in place). */
export function clearRenderCaches() { BLK = new WeakMap(); }

/** Shared render mode: on a white paper sheet color 7 (and white) draw black. */
export const RENDER = { paper: false, bg: null, transp: true, hidden: null };
const tcHex = (t) => `#${((t >>> 0) & 0xffffff).toString(16).padStart(6, '0')}`;
export function entColor(ent, doc) {
  let c = ent.color;
  if (c === undefined || c === null || c === 256) { const L = layerOf(doc, ent.layer); c = L ? L.color : 7; if (L && L.tc != null && !RENDER.paper) return tcHex(L.tc); if (L && L.tc != null && RENDER.paper) return tcHex(L.tc) === '#ffffff' ? '#111111' : tcHex(L.tc); }
  else if (ent.tc != null && c >= 1 && c <= 255) return RENDER.paper && tcHex(ent.tc) === '#ffffff' ? '#111111' : tcHex(ent.tc);
  if (c === 0) c = 7;
  if (RENDER.paper && (c === 7 || c === 255)) return '#111111';
  try { return G.aciToHex(c); } catch { return '#e8e8e8'; }
}

/** Grid spacing on screen: GRIDUNIT (RENDER.grid.unit), stepped up by GRIDMAJOR while lines would be closer than 6 px (adaptive). */
export function gridSteps(scale, g = RENDER.grid) {
  const u = g && Array.isArray(g.unit) ? g.unit : null, maj = g && g.major >= 1 ? g.major : 5;
  if (!u || !(u[0] > 0)) { const st = niceStep(scale, 12); return { sx: st, sy: st, major: 5 }; }
  let sx = u[0], sy = u[1] > 0 ? u[1] : u[0];
  const k = maj > 1 ? maj : 2;
  for (let n = 0; n < 12 && Math.min(sx, sy) * scale < 6; n++) { sx *= k; sy *= k; }
  return { sx, sy, major: maj };
}
export function drawGrid(ctx, view, toggles) {
  const gs = gridSteps(view.scale), step = gs.sx;
  let [x0, y0, x1, y1] = view.worldRect();
  const lim = RENDER.grid && RENDER.grid.lim; // GRIDDISPLAY without bit 1: the grid covers the LIMITS area only
  let sy0 = 0, sy1 = view.h, sx0 = 0, sx1 = view.w;
  if (lim) { x0 = Math.max(x0, lim[0]); y0 = Math.max(y0, lim[1]); x1 = Math.min(x1, lim[2]); y1 = Math.min(y1, lim[3]); const a = view.w2s(x0, y0), b = view.w2s(x1, y1); sx0 = a[0]; sx1 = b[0]; sy0 = b[1]; sy1 = a[1]; if (x1 < x0 || y1 < y0) x1 = x0 - 1; }
  const U = RENDER.grid && RENDER.grid.ucs, uo = U ? U.o : [0, 0], ua = U ? U.a || 0 : 0; // the grid follows the current UCS
  if (U && !toggles.iso) {
    const c0 = Math.cos(-ua), s0 = Math.sin(-ua), loc = (p) => [uo[0] + (p[0] - uo[0]) * c0 - (p[1] - uo[1]) * s0, uo[1] + (p[0] - uo[0]) * s0 + (p[1] - uo[1]) * c0];
    const wr = view.worldRect(), cs = [[wr[0], wr[1]], [wr[2], wr[1]], [wr[2], wr[3]], [wr[0], wr[3]]].map(loc);
    x0 = Math.min(...cs.map((p) => p[0])); x1 = Math.max(...cs.map((p) => p[0])); y0 = Math.min(...cs.map((p) => p[1])); y1 = Math.max(...cs.map((p) => p[1]));
    if (lim) { x0 = Math.max(x0, lim[0]); y0 = Math.max(y0, lim[1]); x1 = Math.min(x1, lim[2]); y1 = Math.min(y1, lim[3]); const a2 = view.w2s(x0, y0), b2 = view.w2s(x1, y1); sx0 = a2[0]; sx1 = b2[0]; sy0 = b2[1]; sy1 = a2[1]; }
    else { const dg = Math.hypot(view.w, view.h); sx0 = -dg; sx1 = view.w + dg; sy0 = -dg; sy1 = view.h + dg; }
    const O = view.w2s(uo[0], uo[1]); ctx.save(); ctx.translate(O[0], O[1]); ctx.rotate(-ua); ctx.translate(-O[0], -O[1]);
  }
  if (toggles.grid && toggles.iso) { drawIsoGrid(ctx, view, step); }
  else if (toggles.grid) {
    const lines = (stx, sty, style) => {
      ctx.strokeStyle = style; ctx.lineWidth = 1; ctx.beginPath();
      let i0 = Math.ceil((x0 - uo[0]) / stx), i1 = Math.floor((x1 - uo[0]) / stx);
      if (i1 - i0 < 600) for (let i = i0; i <= i1; i++) { const sx = Math.round(view.w2s(uo[0] + i * stx, 0)[0]) + 0.5; ctx.moveTo(sx, sy0); ctx.lineTo(sx, sy1); }
      i0 = Math.ceil((y0 - uo[1]) / sty); i1 = Math.floor((y1 - uo[1]) / sty);
      if (i1 - i0 < 600) for (let i = i0; i <= i1; i++) { const sy = Math.round(view.w2s(0, uo[1] + i * sty)[1]) + 0.5; ctx.moveTo(sx0, sy); ctx.lineTo(sx1, sy); }
      ctx.stroke();
    };
    const dots = (stx, sty, style) => { // GRIDSTYLE 1: a dot at every grid point
      const i0 = Math.ceil((x0 - uo[0]) / stx), i1 = Math.floor((x1 - uo[0]) / stx), j0 = Math.ceil((y0 - uo[1]) / sty), j1 = Math.floor((y1 - uo[1]) / sty);
      if ((i1 - i0) * (j1 - j0) > 40000) return;
      ctx.fillStyle = style;
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const q = view.w2s(uo[0] + i * stx, uo[1] + j * sty); ctx.fillRect(Math.round(q[0]), Math.round(q[1]), 1, 1); }
    };
    if (RENDER.grid && RENDER.grid.style === 1) { dots(gs.sx, gs.sy, THEME.gridMajor); }
    else {
    lines(gs.sx, gs.sy, THEME.gridMinor);
    if (gs.major > 1) lines(gs.sx * gs.major, gs.sy * gs.major, THEME.gridMajor);
    }
  }
  if (U && !toggles.iso) ctx.restore();
  if (!toggles.grid) return step;
  // origin axes (with the grid only)
  const [ox, oy] = view.w2s(0, 0);
  ctx.lineWidth = 1;
  ctx.strokeStyle = THEME.axisX; ctx.beginPath(); ctx.moveTo(0, Math.round(oy) + 0.5); ctx.lineTo(view.w, Math.round(oy) + 0.5); ctx.stroke();
  ctx.strokeStyle = THEME.axisY; ctx.beginPath(); ctx.moveTo(Math.round(ox) + 0.5, 0); ctx.lineTo(Math.round(ox) + 0.5, view.h); ctx.stroke();
  return step;
}

/** Isometric grid: rows along 30°, 150° and 90° through the isometric lattice. */
function drawIsoGrid(ctx, view, step) {
  const [x0, y0, x1, y1] = view.worldRect();
  const fam = (deg, sp, style) => {
    const a = (deg * Math.PI) / 180, u = [Math.cos(a), Math.sin(a)], n = [-u[1], u[0]];
    const cs = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map((q) => q[0] * n[0] + q[1] * n[1]);
    const lo = Math.ceil(Math.min(...cs) / sp), hi = Math.floor(Math.max(...cs) / sp);
    if (hi - lo > 500) return;
    ctx.strokeStyle = style; ctx.lineWidth = 1; ctx.beginPath();
    const big = Math.hypot(x1 - x0, y1 - y0) * 2, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    for (let i = lo; i <= hi; i++) {
      const o = i * sp, t = (cx - n[0] * o) * u[0] + (cy - n[1] * o) * u[1];
      const p = [n[0] * o + u[0] * t, n[1] * o + u[1] * t];
      const A = view.w2s(p[0] - u[0] * big, p[1] - u[1] * big), B = view.w2s(p[0] + u[0] * big, p[1] + u[1] * big);
      ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]);
    }
    ctx.stroke();
  };
  const h = step * Math.sqrt(3) / 2; // spacing of lattice rows across 30° / 150° lines
  for (const d of [30, 150, 90]) { fam(d, h, THEME.gridMinor); fam(d, h * 5, THEME.gridMajor); }
}

const hexOf = (c, fallback) => (c >= 1 && c <= 255 ? (RENDER.paper && (c === 7 || c === 255) ? '#111111' : G.aciToHex(c)) : fallback);

/** Draw one text run (see annot.js): baseline point, alignment, width factor, oblique angle, font. */
export function drawRun(ctx, view, r, color) {
  const px = (r.h / AN.CAP) * view.scale;
  const [sx, sy] = view.w2s(r.x, r.y);
  const str = String(r.text ?? '');
  if (!str) return;
  if (r.h * view.scale >= 2 && SF.strokeKind(r.font)) { // single-stroke lettering, drawn as lines
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = r.bold ? 2 : 1; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.beginPath();
    for (const pl of SF.strokeRunPolys(r)) pl.forEach((p, i) => { const q = view.w2s(p[0], p[1]); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); });
    ctx.stroke(); ctx.restore(); return;
  }
  ctx.save();
  ctx.translate(sx, sy); ctx.rotate(-(r.rot || 0)); if (r.mx || r.my) ctx.scale(r.mx ? -1 : 1, r.my ? -1 : 1);
  ctx.fillStyle = color;
  if (r.h * view.scale < 2) { // too small to read: draw a placeholder bar
    ctx.globalAlpha *= 0.5;
    const w = Math.max(1, AN.runWidth(r) * view.scale);
    const ox = r.align === 'center' ? -w / 2 : r.align === 'right' ? -w : 0;
    const hb = Math.max(r.h * view.scale, 1);
    ctx.fillRect(ox, -hb, w, hb);
  } else {
    const shx = AN.shxFactor(r.font);
    ctx.font = `${r.italic ? 'italic ' : ''}${r.bold ? 'bold ' : shx ? '300 ' : ''}${px}px ${AN.fontCss(r.font)}`;
    ctx.textAlign = r.align || 'left';
    ctx.textBaseline = 'alphabetic';
    let k = (r.wf > 0 ? r.wf : 1) * (shx || 1);
    let mw = null;
    const measure = () => { if (mw == null) { const m = ctx.measureText ? ctx.measureText(str) : null; mw = m && m.width > 0 ? m.width : AN.strWidth(str, r.h, r.font, 1) * view.scale; } return mw; };
    if (r.fitW != null) k = (r.fitW * view.scale) / measure();
    const t = Math.tan(r.obl || 0);
    if (k !== 1 || t) ctx.transform(k, 0, -t, 1, 0, 0);
    ctx.fillText(str, 0, 0);
    if (r.ul) {
      const w = measure(), ox = r.align === 'center' ? -w / 2 : r.align === 'right' ? -w : 0;
      ctx.fillRect(ox, px * 0.12, w, Math.max(1, px * 0.06));
    }
  }
  ctx.restore();
}
function textEnt(ctx, view, t, color, doc) {
  let runs;
  try { runs = AN.textRuns(t, doc); } catch { runs = []; }
  for (const r of runs) drawRun(ctx, view, r, hexOf(r.color, color));
}
function drawArrows(ctx, view, g, color) {
  ctx.fillStyle = color; ctx.strokeStyle = color;
  for (const ar of g.arrows || []) {
    const sh = AN.arrowShapes(ar, g.arrowType, g.arrowSize);
    for (const f of sh.fills) { ctx.beginPath(); f.forEach((p, i) => { const q = view.w2s(p[0], p[1]); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); ctx.closePath(); ctx.fill(); }
    if (sh.lines.length) { ctx.beginPath(); for (const l of sh.lines) { const a = view.w2s(l[0], l[1]), b = view.w2s(l[2], l[3]); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); } ctx.stroke(); }
  }
}
/** Dimension or multileader: lines (per-kind colors), arcs, arrowheads, text. */
function drawAnnot(ctx, view, g, doc, color, style) {
  const own = (k) => (style.color ? color : hexOf(g.colors && g.colors[k], color));
  for (const k of ['e', 'd']) {
    const idx = (g.lines || []).map((_, i) => i).filter((i) => ((g.kinds && g.kinds[i]) || 'd') === k);
    if (!idx.length) continue;
    ctx.strokeStyle = own(k === 'e' ? 'ext' : 'dim');
    ctx.beginPath();
    for (const i of idx) { const l = g.lines[i]; const a = view.w2s(l[0], l[1]), b = view.w2s(l[2], l[3]); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
    ctx.stroke();
  }
  ctx.strokeStyle = own('dim');
  for (const a of g.arcs || []) { const c = view.w2s(a.c[0], a.c[1]); ctx.beginPath(); ctx.arc(c[0], c[1], Math.max(a.r * view.scale, 0.5), -a.a1, -a.a2, true); ctx.stroke(); }
  drawArrows(ctx, view, g, own('dim'));
  if (g.text) textEnt(ctx, view, g.text.type ? g.text : { type: 'text', align: 'center', ...g.text }, own('text'), doc);
}

/** Draw one entity. style: {color, dash, width, alpha} overrides */
/** The linetype definition an entity draws with (null for Continuous). */
function ltDef(ent, doc, parent) { try { const f = findLinetype(doc, effectiveLtypeName(ent, doc, parent)); return f ? f[1] : null; } catch { return null; } }
// marks of complex linetypes are drawn right after the line itself (drawEnt) or after the batch (drawEntList)
let markLater = null;
function queueMicrotaskSafe(f) { (markLater || (markLater = [])).push(f); }
/** Text and shapes along a complex linetype (GAS_LINE, FENCELINE1 …). */
function drawLtMarks(ctx, view, ent, doc, color, parent) {
  const lt = ltDef(ent, doc, parent); if (!lt || !lt.marks) return;
  const f = flatCurve(ent); if (!f) return;
  const pts = f.closed ? [...f.pts, f.pts[0]] : f.pts;
  const k = (doc && doc.ltscale > 0 ? doc.ltscale : 1) * (ent.ltscale > 0 ? ent.ltscale : 1) * (RENDER.ltK || 1);
  const per = (lt.pattern || []).reduce((a, v) => a + Math.abs(v), 0) * k * view.scale; if (per < 4) return;
  const ms = ltMarks(pts, lt, k, 3000);
  ctx.save(); ctx.setLineDash([]); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.beginPath();
  for (const m of ms) {
    if (m.mark.text) {
      const p = view.w2s(m.p[0], m.p[1]), hp = (m.mark.h || 2.5) * k * view.scale;
      if (hp < 3) continue;
      let a = -m.ang; if (Math.cos(m.ang) < 0) a += Math.PI;
      ctx.save(); ctx.translate(p[0], p[1]); ctx.rotate(a); ctx.font = `${hp / 0.72}px Arial, sans-serif`; ctx.textBaseline = 'middle';
      ctx.fillText(m.mark.text, Math.cos(m.ang) < 0 ? -ctx.measureText(m.mark.text).width : 0, 0); ctx.restore();
      continue;
    }
    for (const l of markLines(m, k)) { const a = view.w2s(l[0], l[1]), b = view.w2s(l[2], l[3]); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
  }
  ctx.stroke(); ctx.restore();
}
export function drawEnt(ctx, view, ent, doc, style = {}, depth = 0) {
  if (depth === 0 && markLater) markLater = null;
  try { return drawEnt0(ctx, view, ent, doc, style, depth); } finally { if (depth === 0 && markLater) { const l = markLater; markLater = null; for (const f of l) f(); } }
}
function drawEnt0(ctx, view, ent, doc, style = {}, depth = 0) {
  const color = style.color || entColor(ent, doc);
  ctx.strokeStyle = color; ctx.fillStyle = color;
  let lw = style.width || 1;
  if (!style.width && doc && doc.lwdisplay && ent.type !== 'text' && ent.type !== 'mtext') { try { lw = lwPixels(effectiveLwMM(ent, doc, style.parent)); } catch { lw = 1; } }
  ctx.lineWidth = lw;
  let dash = style.dash || [];
  ctx.lineCap = 'butt';
  if (!style.dash && LINEAR.has(ent.type)) {
    let pat = [];
    try { pat = effectivePattern(ent, doc, style.parent); } catch { pat = []; }
    if (pat.length) {
      const da = toDashArray(pat, view.scale);
      const total = da.reduce((t, v) => t + v, 0);
      if (total >= 3 && total < 1e6) { dash = da; if (hasDots(pat) || da.some((v) => v === 0)) ctx.lineCap = 'round'; }
    }
    const lt = depth < 4 ? ltDef(ent, doc, style.parent) : null;
    if (lt && lt.marks) { if (lt.hideLine) dash = [0, 1e9]; queueMicrotaskSafe(() => drawLtMarks(ctx, view, ent, doc, color, style.parent)); }
  }
  ctx.setLineDash(dash); ctx.lineDashOffset = 0;
  const s = view.scale;
  switch (ent.type) {
    case 'line': {
      const a = view.w2s(ent.x1, ent.y1), b = view.w2s(ent.x2, ent.y2);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); break;
    }
    case 'circle': {
      const c = view.w2s(ent.cx, ent.cy);
      ctx.beginPath(); ctx.arc(c[0], c[1], Math.max(ent.r * s, 0.5), 0, Math.PI * 2); ctx.stroke(); break;
    }
    case 'arc': {
      const c = view.w2s(ent.cx, ent.cy);
      ctx.beginPath(); ctx.arc(c[0], c[1], Math.max(ent.r * s, 0.5), -ent.a1, -ent.a2, true); ctx.stroke(); break;
    }
    case 'polyline': {
      const P = ent.pts || [];
      if (!P.length) break;
      if (Array.isArray(ent.widths) && ent.widths.some((w) => w && (w[0] > 0 || w[1] > 0)) && !style.width && doc && doc.fillmode !== 0) {
        for (const f of BU.widthOutlines(ent)) { ctx.beginPath(); f.forEach((p, i) => { const q = view.w2s(p[0], p[1]); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); ctx.closePath(); ctx.fill(); }
        break;
      }
      if (ent.cw > 0 && !style.width) { ctx.lineWidth = Math.max(lw, ent.cw * s); ctx.lineJoin = 'miter'; ctx.miterLimit = 10; }
      const F = BU.flatPts(P, !!ent.closed);
      ctx.beginPath();
      F.forEach((p, i) => { const q = view.w2s(p[0], p[1]); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); });
      if (ent.closed) ctx.closePath();
      ctx.stroke(); break;
    }
    case 'ellipse': {
      const F = BU.ellFlat(ent, Math.min(720, Math.max(48, Math.round(Math.hypot(ent.mx, ent.my) * s / 2))));
      ctx.beginPath();
      F.forEach((p, i) => { const q = view.w2s(p[0], p[1]); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); });
      if (BU.ellFull(ent)) ctx.closePath();
      ctx.stroke(); break;
    }
    case 'text': case 'mtext': case 'attdef':
      if (ent.type === 'mtext' && ent.bgmask && !style.color) { // background mask: the drawing's background color (or a set color) behind the text, border offset x height
        try { const b = G.bbox({ ...ent, rot: 0 }, doc), o = ((ent.bgmask.off ?? 1.5) - 1) * (ent.h || 2.5) / 2, pts = [[b[0] - o, b[1] - o], [b[2] + o, b[1] - o], [b[2] + o, b[3] + o], [b[0] - o, b[3] + o]].map((p) => { const c0 = Math.cos(ent.rot || 0), s0 = Math.sin(ent.rot || 0), dx = p[0] - ent.x, dy = p[1] - ent.y; return view.w2s(ent.x + dx * c0 - dy * s0, ent.y + dx * s0 + dy * c0); });
          ctx.save(); ctx.fillStyle = ent.bgmask.color ? G.aciToHex(ent.bgmask.color) : RENDER.paper ? '#ffffff' : (RENDER.bg || THEME.bg); ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.closePath(); ctx.fill(); ctx.restore(); } catch { /* */ }
      }
      if (ent.fld && !(doc && doc.fielddisplay === 0)) fieldBack(ctx, view, ent, doc); // fields: light gray backdrop (screen only)
      if (doc && doc.qtextmode === 1 && ent.type !== 'attdef') { const b = G.bbox(ent, doc), a = view.w2s(b[0], b[1]), c = view.w2s(b[2], b[3]); ctx.strokeRect(Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.abs(c[0] - a[0]), Math.abs(c[1] - a[1])); break; } // QTEXT: a box in place of the words
      textEnt(ctx, view, ent, color, doc); break;
    case 'xline': case 'ray': {
      const r = view.worldRect(), m = 2 / view.scale;
      const l = G.clipXline(ent, [r[0] - m, r[1] - m, r[2] + m, r[3] + m]);
      if (!l) break;
      const a = view.w2s(l[0], l[1]), b = view.w2s(l[2], l[3]);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); break;
    }
    case 'point': drawPoint(ctx, view, ent, doc); break;
    case 'region': {
      ctx.beginPath();
      for (const L of ent.loops || []) L.forEach((p, i) => { const q = view.w2s(p[0], p[1]); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }), ctx.closePath();
      ctx.stroke(); break;
    }
    case 'solid': { // a filled 2D solid: FILL off (or QTEXT-like outline mode) shows only its edges
      const P = ent.pts || []; if (P.length < 3) break;
      ctx.beginPath(); P.forEach((p, i) => { const q = view.w2s(p[0], p[1]); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); ctx.closePath();
      if (!(doc && doc.fillmode === 0)) { ctx.save(); ctx.fillStyle = ctx.strokeStyle; ctx.fill(); ctx.restore(); }
      ctx.stroke(); break;
    }
    case 'wipeout': {
      const P = ent.pts || []; if (P.length < 3) break;
      ctx.beginPath(); P.forEach((p, i) => { const q = view.w2s(p[0], p[1]); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); ctx.closePath();
      if (!style.color && !style.dash) { ctx.save(); ctx.fillStyle = RENDER.paper ? '#ffffff' : (RENDER.bg || THEME.bg); ctx.fill(); ctx.restore(); }
      if (style.color || style.dash || frameOn(doc, 'wipeoutFrame')) ctx.stroke();
      break;
    }
    case 'image': {
      const im = style.color || style.dash ? null : imageOf(ent.src);
      const O = R9.imageOutline(ent);
      if (im) {
        ctx.save();
        ctx.beginPath(); O.forEach((p, i) => { const q = view.w2s(p[0], p[1]); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); ctx.closePath(); ctx.clip();
        const o = view.w2s(ent.x, ent.y);
        const m = [ent.u[0] * s / im.naturalWidth, -ent.u[1] * s / im.naturalWidth, -ent.v[0] * s / im.naturalHeight, ent.v[1] * s / im.naturalHeight];
        ctx.transform(m[0], m[1], m[2], m[3], o[0] + ent.v[0] * s, o[1] - ent.v[1] * s);
        if (ent.fade > 0) ctx.globalAlpha *= 1 - ent.fade / 100;
        ctx.drawImage(im, 0, 0);
        ctx.restore();
      }
      if (style.color || style.dash || !im || frameOn(doc, 'imageFrame')) {
        ctx.beginPath(); O.forEach((p, i) => { const q = view.w2s(p[0], p[1]); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); ctx.closePath(); ctx.stroke();
      }
      break;
    }
    case 'mline': {
      let sub; try { sub = G.proxyEnts(ent, doc); } catch { sub = []; }
      const kid = { ...style, parent: style.parent || ent };
      for (const e of sub) drawEnt(ctx, view, e, doc, kid, depth + 1);
      break;
    }
    case 'table': {
      let sub; try { sub = G.proxyEnts(ent, doc); } catch { sub = []; }
      const kid = { ...style, parent: style.parent || ent };
      for (const e of sub) drawEnt(ctx, view, e, doc, kid, depth + 1);
      break;
    }
    case 'hatch': ctx.setLineDash([]);
      if (ent.bg >= 1 && ent.bg <= 255 && !style.color && ent.pattern !== 'SOLID') { // background color (HPBACKGROUNDCOLOR)
        ctx.save(); ctx.fillStyle = G.aciToHex(ent.bg); ctx.beginPath();
        for (const L of ent.loops || []) L.forEach((p, i) => { const q = view.w2s(p[0], p[1]); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); });
        ctx.fill('evenodd'); ctx.restore();
      }
      drawHatch(ctx, view, ent, doc, style, color); break;
    case 'dim': case 'mleader': {
      let g;
      try { g = ent.type === 'dim' ? G.dimGeometry(ent, doc) : AN.mleaderGeometry(ent, doc); } catch { g = null; }
      if (g) drawAnnot(ctx, view, g, doc, color, style);
      break;
    }
    case 'insert': {
      if (depth > 8) break;
      let sub;
      try { sub = G.expandInsert(ent, doc); } catch { sub = []; }
      const kidStyle = { ...style, parent: style.parent || ent };
      const blk = doc && doc.blocks && doc.blocks[ent.block];
      if (blk && blk.xref && blk.xref.unloaded) break; // an unloaded reference keeps its insert but draws nothing
      const fade = style.color ? 1 : blk && blk.xref ? 1 - Math.max(0, Math.min(90, RENDER.xfade ?? 70)) / 100 : blk && blk.underlay ? 1 - Math.max(0, Math.min(80, ent.ufade ?? 25)) / 100 : 1; // references and PDF underlays draw faded
      if (fade < 1) { ctx.save(); ctx.globalAlpha *= fade; }
      for (const e of sub) if (isVisible(doc, e)) drawEnt(ctx, view, e, doc, kidStyle, depth + 1);
      if (fade < 1) ctx.restore();
      break;
    }
  }
}

/** POINT objects by PDMODE (0 dot, 1 nothing, 2 plus, 3 cross, 4 tick; +32 circle, +64 square) and PDSIZE. */
export function pointSizePx(view, doc) {
  const ps = doc && typeof doc.pdsize === 'number' ? doc.pdsize : 0;
  return ps > 0 ? ps * view.scale : ps < 0 ? (-ps / 100) * view.h : 0.05 * view.h;
}
function drawPoint(ctx, view, ent, doc) {
  const mode = doc && Number.isFinite(doc.pdmode) ? doc.pdmode | 0 : 0;
  const [x, y] = view.w2s(ent.x, ent.y);
  const r = Math.max(2, pointSizePx(view, doc) / 2);
  ctx.save(); ctx.setLineDash([]); ctx.lineWidth = 1;
  const base = mode & 7;
  ctx.beginPath();
  if (base === 0) { ctx.fillRect(x - 1, y - 1, 2, 2); }
  else if (base === 2) { ctx.moveTo(x - r, y); ctx.lineTo(x + r, y); ctx.moveTo(x, y - r); ctx.lineTo(x, y + r); }
  else if (base === 3) { ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r); ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r); }
  else if (base === 4) { ctx.moveTo(x, y); ctx.lineTo(x, y - r); }
  if (mode & 32) { ctx.moveTo(x + r * 0.5, y); ctx.arc(x, y, r * 0.5, 0, Math.PI * 2); }
  if (mode & 64) ctx.rect(x - r * 0.5, y - r * 0.5, r, r);
  ctx.stroke(); ctx.restore();
}

/**
 * Constraint bars (glyphs beside constrained objects) and dimensional constraints (name = value labels).
 * Returns hit boxes for the dimensional labels: [{ id, box:[x0,y0,x1,y1] (screen) }].
 */
export function drawConstraints(ctx, view, doc, { bars = true, dims = true, hot = null } = {}) {
  const cons = doc.constraints || [];
  if (!cons.length) return [];
  const byId = new Map(doc.ents.map((e) => [e.id, e]));
  const get = (id) => byId.get(id);
  const boxes = [];
  ctx.save(); ctx.setLineDash([]);
  if (bars) {
    const stack = new Map();
    for (const k of cons) {
      if (K.isDim(k)) continue;
      for (const a of K.glyphAnchors(k, get)) {
        const key = a.point ? `p${Math.round(a.at[0] * 1e4)},${Math.round(a.at[1] * 1e4)}` : a.id + ':' + Math.round(a.at[0] * 1e4);
        const n = stack.get(key) || 0; stack.set(key, n + 1);
        let [sx, sy] = view.w2s(a.at[0], a.at[1]);
        if (a.point) { if (k.type !== 'coincident' && k.type !== 'fix') { sx += 10 + n * 14; sy += 10; } else if (k.type === 'fix') { sx += 10 + n * 14; sy -= 12; } }
        else { const d = a.dir || 0, nx = -Math.sin(d), ny = -Math.cos(d); sx += nx * 12 + n * 14; sy += ny * 12; }
        drawGlyph(ctx, k.type, sx, sy, hot === k.id);
      }
    }
  }
  if (dims) {
    ctx.font = '11px sans-serif'; ctx.textBaseline = 'middle';
    for (const k of cons) {
      if (!K.isDim(k)) continue;
      const g = dimConstraintGeom(k, get); if (!g) continue;
      ctx.strokeStyle = hot === k.id ? '#ffd166' : '#6fb6ff'; ctx.fillStyle = ctx.strokeStyle; ctx.lineWidth = 1;
      ctx.beginPath();
      for (const l of g.lines) { const a = view.w2s(l[0], l[1]), b = view.w2s(l[2], l[3]); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
      if (g.arc) { const c = view.w2s(g.arc.c[0], g.arc.c[1]); ctx.moveTo(c[0] + g.arc.r * view.scale * Math.cos(-g.arc.a1), c[1] + g.arc.r * view.scale * Math.sin(-g.arc.a1)); ctx.arc(c[0], c[1], Math.max(2, g.arc.r * view.scale), -g.arc.a1, -g.arc.a2, true); }
      ctx.stroke();
      const label = `${k.name || ''}=${fmtNum(k.type === 'dangular' ? (k.value * 180) / Math.PI : k.value)}`;
      const [tx, ty] = view.w2s(g.text[0], g.text[1]);
      const w = ctx.measureText ? (ctx.measureText(label).width || label.length * 6) : label.length * 6;
      ctx.fillStyle = 'rgba(20,30,45,.85)'; ctx.fillRect(tx - w / 2 - 14, ty - 8, w + 18, 16);
      ctx.fillStyle = hot === k.id ? '#ffd166' : '#9fd0ff'; ctx.textAlign = 'left'; ctx.fillText(label, tx - w / 2 + 2, ty);
      drawLock(ctx, tx - w / 2 - 8, ty);
      boxes.push({ id: k.id, box: [tx - w / 2 - 14, ty - 8, tx + w / 2 + 4, ty + 8] });
    }
  }
  ctx.restore();
  return boxes;
}
const fmtNum = (v) => (Math.abs(v - Math.round(v)) < 1e-9 ? String(Math.round(v)) : Number(v.toFixed(4)).toString());
function drawLock(ctx, x, y) {
  ctx.save(); ctx.lineWidth = 1.2; ctx.strokeStyle = ctx.fillStyle;
  ctx.strokeRect(x - 3, y - 1, 6, 5); ctx.beginPath(); ctx.arc(x, y - 1, 2.2, Math.PI, 0); ctx.stroke(); ctx.restore();
}
function drawGlyph(ctx, type, x, y, hot) {
  const s = 6;
  ctx.save();
  ctx.fillStyle = hot ? 'rgba(255,209,102,.95)' : 'rgba(36,48,64,.92)'; ctx.strokeStyle = hot ? '#1b1f24' : '#9fd0ff'; ctx.lineWidth = 1.3;
  if (type === 'coincident') { ctx.fillStyle = hot ? '#ffd166' : '#4da3ff'; ctx.fillRect(x - 3, y - 3, 6, 6); ctx.restore(); return; }
  ctx.fillRect(x - s, y - s, 2 * s, 2 * s);
  ctx.beginPath();
  switch (type) {
    case 'horizontal': ctx.moveTo(x - 4, y); ctx.lineTo(x + 4, y); break;
    case 'vertical': ctx.moveTo(x, y - 4); ctx.lineTo(x, y + 4); break;
    case 'parallel': ctx.moveTo(x - 4, y + 3); ctx.lineTo(x - 1, y - 4); ctx.moveTo(x + 1, y + 4); ctx.lineTo(x + 4, y - 3); break;
    case 'perpendicular': ctx.moveTo(x - 4, y + 4); ctx.lineTo(x + 4, y + 4); ctx.moveTo(x, y + 4); ctx.lineTo(x, y - 4); break;
    case 'equal': ctx.moveTo(x - 4, y - 2); ctx.lineTo(x + 4, y - 2); ctx.moveTo(x - 4, y + 2); ctx.lineTo(x + 4, y + 2); break;
    case 'tangent': ctx.moveTo(x - 5, y + 4); ctx.lineTo(x + 5, y + 4); ctx.moveTo(x + 3, y); ctx.arc(x, y, 3, 0, Math.PI * 2); break;
    case 'concentric': ctx.moveTo(x + 4, y); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.moveTo(x + 1.5, y); ctx.arc(x, y, 1.5, 0, Math.PI * 2); break;
    case 'fix': ctx.rect(x - 3, y - 1, 6, 5); ctx.moveTo(x + 2, y - 1); ctx.arc(x, y - 1, 2, 0, Math.PI, true); break;
    default: ctx.rect(x - 3, y - 3, 6, 6);
  }
  ctx.stroke(); ctx.restore();
}
/** Lines, arc and text spot of a dimensional constraint, in world units. */
export function dimConstraintGeom(k, get) {
  const R = k.refs || [];
  const e0 = R[0] && get(R[0].id), e1 = R[1] && get(R[1].id);
  if (!e0) return null;
  if (k.type === 'dradius' || k.type === 'ddiameter') {
    if (e0.type !== 'circle' && e0.type !== 'arc') return null;
    const a = k.pos ? Math.atan2(k.pos[1] - e0.cy, k.pos[0] - e0.cx) : Math.PI / 4;
    const p = [e0.cx + e0.r * Math.cos(a), e0.cy + e0.r * Math.sin(a)];
    const q = k.type === 'ddiameter' ? [e0.cx - e0.r * Math.cos(a), e0.cy - e0.r * Math.sin(a)] : [e0.cx, e0.cy];
    const t = k.pos || [e0.cx + e0.r * 1.3 * Math.cos(a), e0.cy + e0.r * 1.3 * Math.sin(a)];
    return { lines: [[q[0], q[1], p[0], p[1]], [p[0], p[1], t[0], t[1]]], text: t };
  }
  if (k.type === 'dangular') {
    const s1 = K.segOf(e0, R[0].seg), s2 = e1 && K.segOf(e1, R[1].seg); if (!s1 || !s2) return null;
    const d1 = [s1[1][0] - s1[0][0], s1[1][1] - s1[0][1]], d2 = [s2[1][0] - s2[0][0], s2[1][1] - s2[0][1]];
    const den = d1[0] * d2[1] - d1[1] * d2[0];
    let c;
    if (Math.abs(den) < 1e-12) c = s1[0];
    else { const t = ((s2[0][0] - s1[0][0]) * d2[1] - (s2[0][1] - s1[0][1]) * d2[0]) / den; c = [s1[0][0] + d1[0] * t, s1[0][1] + d1[1] * t]; }
    const r = k.pos ? Math.hypot(k.pos[0] - c[0], k.pos[1] - c[1]) : Math.hypot(d1[0], d1[1]) / 3;
    let a1 = Math.atan2(d1[1], d1[0]), a2 = Math.atan2(d2[1], d2[0]);
    if (k.pos) { const ap = Math.atan2(k.pos[1] - c[1], k.pos[0] - c[0]); for (const f of [[a1, a2], [a1 + Math.PI, a2], [a1, a2 + Math.PI], [a1 + Math.PI, a2 + Math.PI]]) { const sw = ((f[1] - f[0]) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI), o = ((ap - f[0]) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI); if (o <= sw) { [a1, a2] = f; break; } } }
    const am = a1 + ((((a2 - a1) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) / 2;
    return { lines: [], arc: { c, r, a1, a2 }, text: k.pos || [c[0] + r * Math.cos(am), c[1] + r * Math.sin(am)] };
  }
  let a, b;
  if (R.length === 1) { const s = K.segOf(e0, R[0].seg); if (!s) return null; [a, b] = s; }
  else { a = K.pointOf(e0, R[0].k); b = e1 && K.pointOf(e1, R[1].k); }
  if (!a || !b) return null;
  const dir = k.type === 'daligned' ? 'a' : k.dir || 'a';
  let u = dir === 'h' ? [1, 0] : dir === 'v' ? [0, 1] : [b[0] - a[0], b[1] - a[1]];
  const L = Math.hypot(u[0], u[1]) || 1; u = [u[0] / L, u[1] / L];
  const n = [-u[1], u[0]];
  const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const off = k.pos ? (k.pos[0] - mid[0]) * n[0] + (k.pos[1] - mid[1]) * n[1] : Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.15 + 1;
  const pa = (p) => { const t = (p[0] - mid[0]) * n[0] + (p[1] - mid[1]) * n[1]; return [p[0] + n[0] * (off - t), p[1] + n[1] * (off - t)]; };
  const A = pa(a), B = pa(b);
  const tAlong = k.pos ? (k.pos[0] - mid[0]) * u[0] + (k.pos[1] - mid[1]) * u[1] : 0;
  const T = [mid[0] + n[0] * off + u[0] * tAlong, mid[1] + n[1] * off + u[1] * tAlong];
  return { lines: [[a[0], a[1], A[0], A[1]], [b[0], b[1], B[0], B[1]], [A[0], A[1], B[0], B[1]]], text: T };
}

export function isVisible(doc, ent) { return layerShown(layerOf(doc, ent.layer)) && !(doc && doc._bedit && doc._bedit.vhide && bvHidden(doc._bedit.vhide).has(ent.id)); }
const BVH = new WeakMap();
function bvHidden(list) { let s = BVH.get(list); if (!s) { s = new Set(list); BVH.set(list, s); } return s; }
function fieldBack(ctx, view, ent, doc) {
  let b; try { b = G.bbox(ent, doc); } catch { return; }
  if (!b || !b.every(isFinite)) return;
  const A = view.w2s(b[0], b[1]), B = view.w2s(b[2], b[3]), m = 1.5;
  ctx.save(); ctx.fillStyle = 'rgba(150,156,164,0.32)';
  ctx.fillRect(Math.min(A[0], B[0]) - m, Math.min(A[1], B[1]) - m, Math.abs(B[0] - A[0]) + 2 * m, Math.abs(B[1] - A[1]) + 2 * m);
  ctx.restore();
}

/** Draw order: raster images at the back, then hatches, then everything else as created (wipeouts mask what came before). */
export function drawOrder(ents) {
  if (!ents.some((e) => e.type === 'hatch' || e.type === 'image')) return ents;
  return [...ents.filter((e) => e.type === 'image'), ...ents.filter((e) => e.type === 'hatch'), ...ents.filter((e) => e.type !== 'hatch' && e.type !== 'image')];
}
// ---------------------------------------------------------------- fast paths for big drawings
// Simple curves (lines, circles, arcs, plain polylines) of one color / lineweight / linetype are stroked as one path;
// objects under a pixel draw as a dot, text under a few pixels as a box; block references whose definition holds
// only simple curves draw from a cached, flattened copy of the definition with the insert's transform.
const SIMPLE = new Set(['line', 'circle', 'arc', 'polyline']);
// per frame: stroke settings by the entity fields they depend on
let SK = new Map(), skFrame = null;
function strokeKey(ent, doc, view, parent) {
  if (parent) return strokeKey0(ent, doc, view, parent);
  const k = `${ent.layer}\u0001${ent.color}\u0001${ent.ltype || ''}\u0001${ent.ltscale || ''}\u0001${ent.lw ?? ''}`;
  let v = SK.get(k); if (!v) { v = strokeKey0(ent, doc, view); SK.set(k, v); }
  return v;
}
function strokeKey0(ent, doc, view, parent) {
  const color = entColor(ent, doc);
  let lw = 1;
  if (doc && doc.lwdisplay) { try { lw = lwPixels(effectiveLwMM(ent, doc, parent)); } catch { lw = 1; } }
  let dash = null, cap = 'butt';
  let pat = [];
  try { pat = effectivePattern(ent, doc, parent); } catch { pat = []; }
  if (pat.length) {
    const da = toDashArray(pat, view.scale * (RENDER.ltK || 1)); // RENDER.ltK: PSLTSCALE 1 keeps viewport linetypes at paper size
    const total = da.reduce((t, v) => t + v, 0);
    if (total >= 3 && total < 1e6) { dash = da; if (hasDots(pat) || da.some((v) => v === 0)) cap = 'round'; }
  }
  const lt = ltDef(ent, doc, parent), marks = !!(lt && lt.marks);
  if (lt && lt.hideLine) { dash = [0, 1e9]; cap = 'butt'; }
  return { color, lw, dash, cap, marks, key: `${color}|${lw}|${dash ? dash.join(',') : ''}|${cap}` };
}
class Batch {
  constructor(ctx) { this.ctx = ctx; this.key = null; this.n = 0; }
  use(k) {
    if (this.key === k.key) return;
    this.flush();
    const c = this.ctx;
    c.strokeStyle = k.color; c.lineWidth = k.lw; c.lineCap = k.cap; c.setLineDash(k.dash || []); c.lineDashOffset = 0;
    c.beginPath(); this.key = k.key; this.n = 0;
  }
  flush() { if (this.key !== null) { if (this.n) this.ctx.stroke(); this.key = null; this.n = 0; } }
}
function pathSimple(ctx, view, ent) {
  const s = view.scale;
  switch (ent.type) {
    case 'line': { const hw = view.w / 2, hh = view.h / 2; ctx.moveTo((ent.x1 - view.cx) * s + hw, hh - (ent.y1 - view.cy) * s); ctx.lineTo((ent.x2 - view.cx) * s + hw, hh - (ent.y2 - view.cy) * s); return; }
    case 'circle': { const c = view.w2s(ent.cx, ent.cy), r = Math.max(ent.r * s, 0.5); ctx.moveTo(c[0] + r, c[1]); ctx.arc(c[0], c[1], r, 0, Math.PI * 2); return; }
    case 'arc': { const c = view.w2s(ent.cx, ent.cy), r = Math.max(ent.r * s, 0.5); ctx.moveTo(c[0] + r * Math.cos(ent.a1), c[1] - r * Math.sin(ent.a1)); ctx.arc(c[0], c[1], r, -ent.a1, -ent.a2, true); return; }
    case 'polyline': {
      const F = BU.flatPts(ent.pts || [], !!ent.closed);
      F.forEach((p, i) => { const q = view.w2s(p[0], p[1]); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); });
      if (ent.closed) ctx.closePath();
    }
  }
}
const batchable = (e) => SIMPLE.has(e.type) && !(e.type === 'polyline' && ((e.cw > 0) || (Array.isArray(e.widths) && e.widths.some((w) => w && (w[0] > 0 || w[1] > 0)))));

// cached flattened block definitions: blk -> { ok, prims:[{ xy:Float64Array, closed, color, layer, ltype, lw }], maxR }
let BLK = new WeakMap();
function blockPrims(blk, doc) {
  let c = BLK.get(blk);
  if (c && c.ents === blk.ents) return c;
  c = { ents: blk.ents, ok: true, prims: [], maxR: 0 };
  if (blk.xref || blk.underlay || blk.dyn) c.ok = false;
  const base = blk.base || [0, 0];
  const add = (e) => {
    if (!c.ok) return;
    if (e.type === 'attdef') return;
    if (!batchable(e) || e.ltype || e.lw != null || e.transp != null) { c.ok = false; return; }
    let pts;
    if (e.type === 'line') pts = [[e.x1, e.y1], [e.x2, e.y2]];
    else if (e.type === 'polyline') pts = BU.flatPts(e.pts || [], !!e.closed);
    else {
      const full = e.type === 'circle', a1 = full ? 0 : e.a1; let sw = full ? Math.PI * 2 : e.a2 - e.a1; if (!full && sw <= 0) sw += Math.PI * 2;
      const n = Math.max(8, Math.ceil((sw / (Math.PI * 2)) * 72)); pts = [];
      for (let i = 0; i <= n; i++) { const t = a1 + (sw * i) / n; pts.push([e.cx + e.r * Math.cos(t), e.cy + e.r * Math.sin(t)]); }
      c.maxR = Math.max(c.maxR, e.r);
    }
    const xy = new Float64Array(pts.length * 2);
    pts.forEach((p, i) => { xy[2 * i] = p[0] - base[0]; xy[2 * i + 1] = p[1] - base[1]; });
    c.prims.push({ xy, closed: e.type === 'polyline' && !!e.closed, color: e.color, layer: e.layer });
  };
  for (const e of blk.ents || []) {
    if (e.type === 'insert') { c.ok = false; break; } // nested references take the exact path
    add(e);
  }
  BLK.set(blk, c);
  return c;
}
const plainLayer = (L) => !L || !L.ltype || /^(continuous|bylayer)$/i.test(L.ltype);
/** Draw an insert from the cached definition; false when it needs the exact path. */
function drawInsertFast(ctx, view, ent, doc, batch) {
  const blk = doc.blocks && doc.blocks[ent.block];
  if (!blk || (ent.attribs && ent.attribs.length) || ent.ltype || ent.lw != null || (doc && doc.lwdisplay) || ent.dyn) return false;
  const c = blockPrims(blk, doc);
  if (!c.ok) return false;
  const sx = ent.sx == null ? 1 : ent.sx, sy = ent.sy == null ? 1 : ent.sy;
  if (c.maxR * Math.max(Math.abs(sx), Math.abs(sy)) * view.scale > 150) return false; // big arcs: draw them exactly
  const insL = layerOf(doc, ent.layer);
  if (!plainLayer(insL)) return false;
  const cs = Math.cos(ent.rot || 0), sn = Math.sin(ent.rot || 0), s = view.scale, hw = view.w / 2, hh = view.h / 2;
  const a = cs * sx, b = -sn * sy, cc = sn * sx, d = cs * sy, tx = (ent.x || 0) - view.cx, ty = (ent.y || 0) - view.cy;
  // checks first (so nothing is drawn when the exact path is needed)
  const res = new Array(c.prims.length);
  for (let i = 0; i < c.prims.length; i++) {
    const p = c.prims[i];
    const layer = p.layer === '0' || p.layer == null ? ent.layer : p.layer;
    const color = p.color === 256 || p.color === 0 || p.color == null ? (ent.color == null ? 256 : ent.color) : p.color;
    const L = layer === ent.layer ? insL : layerOf(doc, layer);
    if (!layerShown(L)) { res[i] = null; continue; }
    if (!plainLayer(L)) return false;
    res[i] = { color, layer };
  }
  for (let i = 0; i < c.prims.length; i++) {
    const r = res[i]; if (!r) continue;
    const p = c.prims[i], xy = p.xy;
    batch.use(strokeKey({ type: 'line', color: r.color, layer: r.layer }, doc, view));
    for (let k = 0; k < xy.length; k += 2) {
      const X = (a * xy[k] + b * xy[k + 1] + tx) * s + hw, Y = hh - (cc * xy[k] + d * xy[k + 1] + ty) * s;
      k ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y);
    }
    if (p.closed) ctx.closePath();
    batch.n++;
  }
  return true;
}

/** Draw a list of entities (images, then hatches first), culled to the view; selected ones highlighted with grips.
 *  query(rect) may return the entities near rect in drawing order (a spatial index), or null to scan the list. */
// the whole list in draw order with its boxes in one typed array, kept while the list's version is unchanged
let PREP = { ents: null, ver: -1, order: null, bb: null };
function prepared(ents, ver, bboxOf) {
  if (PREP.ents === ents && PREP.ver === ver && PREP.n === ents.length) return PREP;
  const order = drawOrder(ents), bb = new Float64Array(order.length * 4);
  for (let i = 0; i < order.length; i++) { const b = bboxOf(order[i]); if (b) { bb[4 * i] = b[0]; bb[4 * i + 1] = b[1]; bb[4 * i + 2] = b[2]; bb[4 * i + 3] = b[3]; } else { bb[4 * i] = NaN; } }
  return (PREP = { ents, ver, n: ents.length, order, bb });
}
export function drawEntList(ctx, view, doc, ents, { selected, bboxOf, frozen = null, cull = null, query = null, version = null }) {
  const vr = cull || view.worldRect();
  const pad = 2 / view.scale;
  const selEnts = [];
  const near = query ? query([vr[0] - pad, vr[1] - pad, vr[2] + pad, vr[3] + pad]) : null;
  // hatches go behind everything else (as if sent behind their boundaries)
  const prep = !near && version != null ? prepared(ents, version, bboxOf) : null;
  const order = prep ? prep.order : drawOrder(near || ents), PB = prep ? prep.bb : null;
  const x0 = vr[0] - pad, y0 = vr[1] - pad, x1 = vr[2] + pad, y1 = vr[3] + pad;
  // per-layer facts for this frame
  const LI = new Map(), bedit = !!(doc && doc._bedit && doc._bedit.vhide), hid = RENDER.hidden;
  const lay = (name) => { let v = LI.get(name); if (!v) { const L = layerOf(doc, name); v = { shown: layerShown(L), alpha: (L && typeof L.transp === 'number' ? 1 - Math.max(0, Math.min(90, L.transp)) / 100 : 1) * (L && L.locked && RENDER.lockFade > 0 ? 1 - Math.min(0.9, RENDER.lockFade) : 1), fade: L && L.locked && RENDER.lockFade > 0 ? 1 - Math.min(0.9, RENDER.lockFade) : 1 }; LI.set(name, v); } return v; };
  const s = view.scale, batch = new Batch(ctx);
  SK = new Map(); // colors, linetypes and dash lengths can change between frames
  // dots: one per screen pixel is enough
  const dw = Math.max(1, Math.ceil(view.w)), dh = Math.max(1, Math.ceil(view.h));
  let dots = null;
  const nSel = selected ? selected.size : 0;
  let bb = null; const bbT = [0, 0, 0, 0]; let markQ = null;
  for (let i = 0; i < order.length; i++) {
    let e = order[i];
    if (e.anno && RENDER.annoFix) { e = RENDER.annoFix(e, RENDER.annoVp); if (!e) continue; } // annotative: the size for this scale
    if (PB) {
      const bx0 = PB[4 * i];
      if (bx0 === bx0) { if (PB[4 * i + 2] < x0 || bx0 > x1 || PB[4 * i + 3] < y0 || PB[4 * i + 1] > y1) continue; bbT[0] = bx0; bbT[1] = PB[4 * i + 1]; bbT[2] = PB[4 * i + 2]; bbT[3] = PB[4 * i + 3]; bb = bbT; } else bb = null;
    } else {
      bb = bboxOf(e);
      if (bb && (bb[2] < x0 || bb[0] > x1 || bb[3] < y0 || bb[1] > y1)) continue;
    }
    const li = lay(e.layer);
    if (!li.shown || (frozen && frozen.has(e.layer)) || (bedit && !isVisible(doc, e)) || (hid && hid.has(e.id))) continue;
    if (nSel && selected.has(e.id)) { selEnts.push(e); if (e.type !== 'image' && e.type !== 'wipeout') continue; } // pictures and masks keep their place
    const al = !RENDER.transp ? li.fade : typeof e.transp === 'number' ? entAlpha(e, doc) * li.fade : li.alpha;
    if (al >= 1 && bb && e.type !== 'image' && e.type !== 'wipeout' && e.type !== 'xline' && e.type !== 'ray') {
      const wpx = (bb[2] - bb[0]) * s, hpx = (bb[3] - bb[1]) * s;
      if (wpx < 1 && hpx < 1) { // under a pixel: a dot
        const q = view.w2s(bb[0], bb[1]), px = q[0] | 0, py = q[1] | 0;
        if (px >= 0 && py >= 0 && px < dw && py < dh) { if (!dots) dots = new Uint8Array(dw * dh); if (dots[py * dw + px]) continue; dots[py * dw + px] = 1; }
        { const col = entColor(e, doc); batch.use({ color: col, lw: 1, dash: null, cap: 'butt', key: `${col}|1||butt` }); } ctx.moveTo(q[0], q[1]); ctx.lineTo(q[0] + 1, q[1]); batch.n++;
        continue;
      }
      if ((e.type === 'text' || e.type === 'mtext' || e.type === 'attdef') && !e.fld && hpx < 3) { // tiny text: a box
        batch.flush();
        const q = view.w2s(bb[0], bb[3]);
        ctx.save(); ctx.globalAlpha *= 0.5; ctx.fillStyle = entColor(e, doc); ctx.fillRect(q[0], q[1], Math.max(1, wpx), Math.max(1, hpx)); ctx.restore();
        continue;
      }
      if (batchable(e) && !(e.type === 'polyline' && e.pts && e.pts.length > 5000)) {
        const sk = strokeKey(e, doc, view); batch.use(sk); pathSimple(ctx, view, e); batch.n++; if (sk.marks) (markQ || (markQ = [])).push([e, sk.color]);
        continue;
      }
      if (e.type === 'insert' && drawInsertFast(ctx, view, e, doc, batch)) continue;
    }
    batch.flush();
    if (al < 1) { ctx.save(); ctx.globalAlpha *= al; drawEnt(ctx, view, e, doc); ctx.restore(); } else drawEnt(ctx, view, e, doc);
  }
  batch.flush();
  if (markQ) for (const [e, col] of markQ) drawLtMarks(ctx, view, e, doc, col);
  for (const e of selEnts) {
    // selected: the object keeps its own color, with a soft glow of that color (or a blue one) and a dashed line over it
    if (RENDER.selEffect !== 0) { ctx.save(); ctx.globalAlpha = 0.3; drawEnt(ctx, view, e, doc, { color: RENDER.selGlow === 'blue' ? THEME.sel : undefined, width: 6 }); ctx.restore(); }
    drawEnt(ctx, view, e, doc, { dash: RENDER.selDash === false ? [] : [6, 4], width: 1.5 });
  }
  if (selEnts.length && selEnts.length <= 300) {
    ctx.setLineDash([]); ctx.fillStyle = THEME.grip; ctx.strokeStyle = '#cfe6ff'; ctx.lineWidth = 1;
    for (const e of selEnts) {
      if (e.type === 'insert' && doc.blocks && doc.blocks[e.block] && doc.blocks[e.block].array) continue; // an array shows its own grips
      let sp; try { sp = G.snapPoints(e, doc); } catch { sp = null; }
      if (!sp) continue;
      for (const p of [...(sp.end || []), ...(sp.mid || []), ...(sp.cen || []), ...(sp.ins || []), ...(sp.node || [])]) {
        const q = view.w2s(p[0], p[1]);
        ctx.fillRect(q[0] - 3, q[1] - 3, 6, 6); ctx.strokeRect(q[0] - 3.5, q[1] - 3.5, 7, 7);
      }
    }
  }
  ctx.setLineDash([]);
}

/** Base layer: background, grid, all visible entities, selection highlight + grips. */
export function drawScene(ctx, view, doc, { toggles, selected, bboxOf, bg, query, version }) {
  ctx.setLineDash([]);
  ctx.fillStyle = bg || THEME.bg; ctx.fillRect(0, 0, view.w, view.h); RENDER.bg = bg || THEME.bg;
  drawGrid(ctx, view, toggles);
  drawEntList(ctx, view, doc, doc.ents, { selected, bboxOf, query, version });
}

export const PAPER_THEME = { bg: '#3c4148', paper: '#ffffff', shadow: 'rgba(0,0,0,0.5)', margin: '#9aa0a8', vp: '#5a6470', vpActive: '#2b7de0', vpSel: '#5fb3ff', vpOff: '#b0b6bd' };

/** The view of model space a viewport shows, as a View in the same screen frame as the paper view. */
export function vpView(pview, vp) {
  const v = new View();
  v.w = pview.w; v.h = pview.h; v.dpr = pview.dpr;
  v.scale = pview.scale * vp.scale;
  v.cx = vp.cx + (pview.cx - (vp.x + vp.w / 2)) / vp.scale;
  v.cy = vp.cy + (pview.cy - (vp.y + vp.h / 2)) / vp.scale;
  return v;
}
export function vpScreenRect(pview, vp) {
  const a = pview.w2s(vp.x, vp.y + vp.h), b = pview.w2s(vp.x + vp.w, vp.y);
  return [a[0], a[1], b[0] - a[0], b[1] - a[1]];
}

/**
 * A layout: gray surround, the sheet with its shadow and dashed printable margin, every viewport's model
 * content clipped to its frame at its scale, then the paper-space objects on top.
 * o = { paper:[w,h], printable:[x0,y0,x1,y1], paperEnts, modelEnts, editing:'paper'|'model', activeVp, selVp,
 *       selected, bboxOf }
 */
const VPL = new WeakMap();
/** The layer list as one viewport sees it (its layerOverrides applied), or null when it has none. */
function vpLayers(doc, vp) {
  const ov = vp.layerOverrides; if (!ov || !Object.keys(ov).length) return null;
  let m = VPL.get(vp); if (m && m.src === doc.layers && m.ov === ov) return m.out;
  const out = doc.layers.map((L) => (ov[L.name] ? { ...L, ...ov[L.name] } : L)); VPL.set(vp, { src: doc.layers, ov, out }); return out;
}
export function drawLayout(ctx, pview, doc, lay, o) {
  ctx.setLineDash([]);
  ctx.fillStyle = PAPER_THEME.bg; ctx.fillRect(0, 0, pview.w, pview.h);
  const [W, H] = o.paper;
  const tl = pview.w2s(0, H), br = pview.w2s(W, 0);
  ctx.fillStyle = PAPER_THEME.shadow; ctx.fillRect(tl[0] + 5, tl[1] + 5, br[0] - tl[0], br[1] - tl[1]);
  ctx.fillStyle = PAPER_THEME.paper; ctx.fillRect(tl[0], tl[1], br[0] - tl[0], br[1] - tl[1]);
  const pr = o.printable;
  const a = pview.w2s(pr[0], pr[3]), b = pview.w2s(pr[2], pr[1]);
  ctx.save(); ctx.strokeStyle = PAPER_THEME.margin; ctx.lineWidth = 1; ctx.setLineDash([5, 4]);
  ctx.strokeRect(Math.round(a[0]) + 0.5, Math.round(a[1]) + 0.5, Math.round(b[0] - a[0]), Math.round(b[1] - a[1])); ctx.restore();
  RENDER.paper = true;
  try {
    for (const vp of lay.viewports || []) {
      const [x, y, w, h] = vpScreenRect(pview, vp);
      const active = o.editing === 'model' && o.activeVp === vp.id;
      if (vp.on !== false && w > 1 && h > 1) {
        const v = vpView(pview, vp);
        ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
        if (Array.isArray(vp.clip) && vp.clip.length > 2) { ctx.beginPath(); vp.clip.forEach((q, i) => { const S = pview.w2s(q[0], q[1]); if (i) ctx.lineTo(S[0], S[1]); else ctx.moveTo(S[0], S[1]); }); ctx.closePath(); ctx.clip(); }
        const m0 = v.s2w(Math.max(0, x), Math.min(pview.h, y + h)), m1 = v.s2w(Math.min(pview.w, x + w), Math.max(0, y));
        RENDER.ltK = !(doc.vars && doc.vars.PSLTSCALE === 0) && vp.scale > 0 ? 1 / vp.scale : 1;
        RENDER.annoVp = vp.scale > 0 ? vp.scale : 0;
        const ovL = vpLayers(doc, vp), keepL = doc.layers; if (ovL) doc.layers = ovL; // VP Color / Linetype / Lineweight / Transparency
        try {
        try { drawEntList(ctx, v, doc, o.modelEnts, { selected: active ? o.selected : null, bboxOf: o.bboxOf, frozen: vp.frozenLayers && vp.frozenLayers.length ? new Set(vp.frozenLayers) : null, cull: [m0[0], m0[1], m1[0], m1[1]] }); } finally { RENDER.ltK = 1; RENDER.annoVp = 0; }
        } finally { doc.layers = keepL; }
        ctx.restore();
      }
      ctx.save(); ctx.setLineDash(vp.on === false ? [4, 3] : []);
      const sel = o.selVp === vp.id;
      ctx.strokeStyle = active ? PAPER_THEME.vpActive : sel ? PAPER_THEME.vpSel : vp.on === false ? PAPER_THEME.vpOff : PAPER_THEME.vp;
      ctx.lineWidth = active ? 3 : sel ? 2 : 1;
      ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h));
      if (sel && o.editing !== 'model') { ctx.fillStyle = THEME.grip; ctx.strokeStyle = '#cfe6ff'; ctx.lineWidth = 1; for (const [gx, gy] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) { ctx.fillRect(gx - 4, gy - 4, 8, 8); ctx.strokeRect(gx - 4.5, gy - 4.5, 9, 9); } }
      if (vp.locked && w > 30 && h > 20) { ctx.fillStyle = ctx.strokeStyle; ctx.font = '11px sans-serif'; ctx.fillText('locked', x + 4, y + h - 5); }
      ctx.restore();
    }
    const pv = pview;
    drawEntList(ctx, pv, doc, o.paperEnts, { selected: o.editing === 'paper' ? o.selected : null, bboxOf: o.bboxOf });
  } finally { RENDER.paper = false; }
  ctx.setLineDash([]);
}

/** Snap marker glyphs — drawn in screen space at (x,y). */
export function drawSnapMarker(ctx, kind, x, y) {
  const r = MARKER.size;
  ctx.save(); ctx.setLineDash([]); ctx.strokeStyle = MARKER.color; ctx.lineWidth = 2; ctx.beginPath();
  switch (kind) {
    case 'end': ctx.rect(x - r, y - r, 2 * r, 2 * r); break;
    case 'mid': ctx.moveTo(x, y - r); ctx.lineTo(x + r, y + r * 0.8); ctx.lineTo(x - r, y + r * 0.8); ctx.closePath(); break;
    case 'cen': ctx.arc(x, y, r, 0, Math.PI * 2); ctx.moveTo(x - 2, y); ctx.lineTo(x + 2, y); break;
    case 'quad': ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath(); break;
    case 'int': ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r); ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r); break;
    case 'ins': ctx.rect(x - r, y - r, 2 * r, 2 * r); ctx.moveTo(x - r, y); ctx.lineTo(x + r, y); ctx.moveTo(x, y - r); ctx.lineTo(x, y + r); break;
    case 'node': ctx.arc(x, y, r, 0, Math.PI * 2); ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r); ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r); break;
    default: ctx.arc(x, y, 3, 0, Math.PI * 2);
  }
  ctx.stroke(); ctx.restore();
}

export const SNAP_NAMES = { end: 'Endpoint', mid: 'Midpoint', cen: 'Center', quad: 'Quadrant', int: 'Intersection', ins: 'Insertion', node: 'Node' };
