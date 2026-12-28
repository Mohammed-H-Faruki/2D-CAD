// 2DCAD DXF I/O. Pure ES module, no DOM.
// parseDXF(text) -> Doc ; writeDXF(doc) -> R12 (AC1009) ASCII DXF string; writeDXF(doc, {version:'R2000'}) -> R2000 (AC1015).
import { newId, dimGeometry, bbox, aciToHex, dimIsHorizontal as dimHoriz, transform as gTransform, matTranslate, proxyEnts, clipXline, explode as gExplode } from './geom.js';
import * as R9 from './r9geom.js';
import { splineFromFit, splineValid } from './curves.js';
import * as AN from './annot.js';
import * as SF from './strokefont.js';
import { hatchSegments, solidTrapezoids, findPattern, isSolid as isSolidHatch } from './hatch.js';
import { DEFAULT_LINETYPES, findLinetype, layerLw, LW_BYLAYER } from './linetype.js';
import { canonical, paperDims, marginsOf, PAPER_SIZES } from './layout.js';
import * as BU from './bulge.js';

const D2R = Math.PI / 180, R2D = 180 / Math.PI, TAU = Math.PI * 2;
const DEFAULT_DIMSTYLE = { textH: 2.5, arrow: 2.5, ext: 1.25, gap: 0.625, dec: 2 };

// ---------------------------------------------------------------- reading

function tokenize(text) {
  if (text.startsWith('AutoCAD Binary DXF')) throw new Error('Binary DXF is not supported; save as ASCII DXF');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const lines = text.split(/\r\n|\r|\n/);
  const pairs = [];
  let i = 0;
  while (i < lines.length - 1) {
    const cs = lines[i].trim();
    if (cs === '' || !/^-?\d+$/.test(cs)) { i++; continue; } // resync on junk
    const code = parseInt(cs, 10);
    let v = lines[i + 1];
    if (code === 1 && /^\s+$/.test(v)) v = ' '; // keep a lone ' ' (dim text suppression)
    else if (code === 1 || code === 3) v = v.replace(/\s+$/, '');
    else v = v.trim();
    pairs.push([code, v]);
    i += 2;
  }
  return pairs;
}

// Group pairs into records that each start with a code-0 pair.
function records(pairs) {
  const out = [];
  let cur = null;
  for (const p of pairs) {
    if (p[0] === 0) { cur = { type: p[1].toUpperCase(), g: [] }; if (cur.type !== p[1]) cur.name = p[1]; out.push(cur); }
    else if (cur) cur.g.push(p);
  }
  return out;
}

const gv = (r, c, d) => { for (const p of r.g) if (p[0] === c) return p[1]; return d; };
const gn = (r, c, d = 0) => { const v = gv(r, c); if (v === undefined) return d; const n = parseFloat(v); return isFinite(n) ? n : d; };
const gall = (r, c) => r.g.filter(p => p[0] === c).map(p => p[1]);

function decodeText(s) {
  return String(s)
    .replace(/\\U\+([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/%%[cC]/g, '\u00d8').replace(/%%[dD]/g, '\u00b0').replace(/%%[pP]/g, '\u00b1')
    .replace(/%%[uUoOkK]/g, '').replace(/%%%/g, '%')
    .replace(/%%(\d{3})/g, (_, n) => String.fromCharCode(+n));
}

function mtextPlain(s) {
  s = String(s)
    .replace(/\\\\/g, '\u0001').replace(/\\\{/g, '\u0002').replace(/\\\}/g, '\u0003')
    .replace(/\\P/g, '\n').replace(/\\~/g, ' ')
    .replace(/\\S([^;]*?)[\^/#]([^;]*?);/g, '$1/$2')
    .replace(/\\[ACcFfHhQqTtWwp][^;\\]*;/g, '')
    .replace(/\\[LlOoKkNnX]/g, '')
    .replace(/[{}]/g, '')
    .replace(/\u0001/g, '\\').replace(/\u0002/g, '{').replace(/\u0003/g, '}');
  return decodeText(s);
}

// True color (group 420, 0xRRGGBB) -> nearest ACI index 1..255. Color 7 is matched as white; near-black also maps to 7.
let ACI_RGB = null;
export function trueColorToAci(v) {
  const n = Number(v) & 0xffffff;
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  if (Math.max(r, g, b) < 24) return 7;
  if (!ACI_RGB) {
    ACI_RGB = [null];
    for (let i = 1; i <= 255; i++) {
      const h = i === 7 ? '#ffffff' : aciToHex(i);
      ACI_RGB.push([parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]);
    }
  }
  let best = 7, bd = Infinity;
  for (let i = 1; i <= 255; i++) {
    const q = ACI_RGB[i], dr = r - q[0], dg = g - q[1], db = b - q[2];
    const d = 2 * dr * dr + 4 * dg * dg + 3 * db * db; // rough perceptual weighting
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

function colorOf(r) {
  const tc = gv(r, 420);
  if (tc !== undefined && isFinite(parseInt(tc, 10))) return trueColorToAci(parseInt(tc, 10));
  const c = gv(r, 62);
  if (c === undefined) return 256;
  const n = Math.abs(parseInt(c, 10));
  if (!(n >= 1 && n <= 255)) return 256; // 0 ByBlock / 256 ByLayer -> ByLayer (layer-0 inheritance)
  return n;
}

function bulgePts(p0, p1, b, out) {
  const theta = 4 * Math.atan(b);
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
  const d = Math.hypot(dx, dy);
  if (d < 1e-12 || Math.abs(theta) < 1e-9) { out.push([p1[0], p1[1]]); return; }
  const ux = dx / d, uy = dy / d;
  const k = (d / 2) / Math.tan(theta / 2);
  const cx = (p0[0] + p1[0]) / 2 - uy * k, cy = (p0[1] + p1[1]) / 2 + ux * k;
  const r = Math.hypot(p0[0] - cx, p0[1] - cy);
  const a0 = Math.atan2(p0[1] - cy, p0[0] - cx);
  const n = Math.max(8, Math.min(16, Math.ceil(Math.abs(theta) / TAU * 32)));
  for (let i = 1; i < n; i++) {
    const a = a0 + theta * i / n;
    out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  out.push([p1[0], p1[1]]);
}

// verts: [{x,y,b}], returns pts with bulges expanded (closing segment bulge folded in, no duplicate end point)
function expandBulges(verts, closed) {
  if (!verts.length) return [];
  const pts = [[verts[0].x, verts[0].y]];
  const n = verts.length;
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = verts[i], b = verts[(i + 1) % n];
    if (a.b) bulgePts([a.x, a.y], [b.x, b.y], a.b, pts);
    else pts.push([b.x, b.y]);
  }
  if (closed) pts.pop(); // last point equals first
  return pts;
}

// verts [{x,y,b,sw,ew}] → polyline fields: pts keep their bulges ([x,y,b]); widths → cw or widths
function polyFields(verts, closed, defW) {
  let V = verts.slice();
  if (closed && V.length > 2) { const a = V[0], z = V[V.length - 1]; if (Math.abs(a.x - z.x) < 1e-12 && Math.abs(a.y - z.y) < 1e-12) V.pop(); }
  const out = { pts: V.map((v) => (v.b ? [v.x, v.y, v.b] : [v.x, v.y])) };
  const n = closed ? V.length : V.length - 1;
  const W = [];
  for (let i = 0; i < n; i++) { const v = V[i]; W.push([v.sw ?? defW[0] ?? 0, v.ew ?? defW[1] ?? 0]); }
  if (W.some((w) => w[0] > 0 || w[1] > 0)) {
    const w0 = W[0][0];
    if (W.every((w) => Math.abs(w[0] - w0) < 1e-12 && Math.abs(w[1] - w0) < 1e-12)) out.cw = w0; else out.widths = W;
  }
  return out;
}
function ellipseEnt(r, cx, cy, mx, my, ratio, a1, a2, ocsNeg) {
  const e = baseEnt(r, 'ellipse');
  const full = Math.abs(a2 - a1) >= TAU - 1e-6 || Math.abs(a2 - a1) < 1e-12;
  Object.assign(e, { cx, cy, mx, my, ratio: ratio > 0 && ratio <= 1 ? ratio : 1, a1: full ? 0 : a1, a2: full ? TAU : a2 });
  if (ocsNeg) { const t = gTransform(e, [-1, 0, 0, 1, 0, 0]); Object.assign(e, { cx: t.cx, cy: t.cy, mx: t.mx, my: t.my, a1: t.a1, a2: t.a2 }); }
  return e;
}

function ellipsePts(cx, cy, mx, my, ratio, t0, t1) {
  const ma = Math.hypot(mx, my), ang = Math.atan2(my, mx), mi = ma * ratio;
  let sweep = t1 - t0;
  while (sweep <= 0) sweep += TAU;
  const full = Math.abs(sweep - TAU) < 1e-6;
  const n = Math.max(12, Math.ceil(sweep / TAU * 64));
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const pts = [];
  const cnt = full ? n : n + 1;
  for (let i = 0; i < cnt; i++) {
    const t = t0 + sweep * i / n;
    const ex = ma * Math.cos(t), ey = mi * Math.sin(t);
    pts.push([cx + ex * ca - ey * sa, cy + ex * sa + ey * ca]);
  }
  return { pts, closed: full };
}

function splinePts(r) {
  const deg = gn(r, 71, 3);
  const knots = gall(r, 40).map(Number);
  const weights = gall(r, 41).map(Number);
  const cx = gall(r, 10).map(Number), cy = gall(r, 20).map(Number);
  const fx = gall(r, 11).map(Number), fy = gall(r, 21).map(Number);
  const closed = (gn(r, 70) & 1) === 1;
  const ctrl = cx.map((x, i) => [x, cy[i] || 0]);
  const n = ctrl.length;
  if (n >= deg + 1 && knots.length === n + deg + 1) {
    const w = weights.length === n ? weights : ctrl.map(() => 1);
    const lo = knots[deg], hi = knots[n];
    const samples = Math.max(32, n * 8);
    const pts = [];
    for (let s = 0; s <= samples; s++) {
      let t = lo + (hi - lo) * s / samples;
      if (s === samples) t = hi - 1e-10 * Math.max(1, Math.abs(hi));
      let k = deg;
      while (k < n - 1 && t >= knots[k + 1]) k++;
      const d = [];
      for (let j = 0; j <= deg; j++) {
        const P = ctrl[k - deg + j], ww = w[k - deg + j];
        d.push([P[0] * ww, P[1] * ww, ww]);
      }
      for (let rr = 1; rr <= deg; rr++) {
        for (let j = deg; j >= rr; j--) {
          const i = k - deg + j;
          const den = knots[i + deg - rr + 1] - knots[i];
          const a = den === 0 ? 0 : (t - knots[i]) / den;
          d[j] = [(1 - a) * d[j - 1][0] + a * d[j][0], (1 - a) * d[j - 1][1] + a * d[j][1], (1 - a) * d[j - 1][2] + a * d[j][2]];
        }
      }
      const q = d[deg];
      pts.push(q[2] ? [q[0] / q[2], q[1] / q[2]] : [q[0], q[1]]);
    }
    return { pts, closed: false };
  }
  if (fx.length >= 2) return { pts: fx.map((x, i) => [x, fy[i] || 0]), closed };
  if (n >= 2) return { pts: ctrl, closed };
  return null;
}

// Our own extended data (app "2DCAD"): values R12 has no group code for.
function xdata2d(r) {
  const g = r.g;
  let k = g.findIndex((p) => p[0] === 1001 && String(p[1]).toUpperCase() === '2DCAD');
  if (k < 0) return null;
  const out = [];
  for (k++; k < g.length && g[k][0] !== 1001; k++) out.push(g[k]);
  return out;
}
function xval(xd, key) {
  if (!xd) return undefined;
  for (let k = 0; k + 1 < xd.length; k++) if (xd[k][0] === 1000 && xd[k][1] === key) return parseFloat(xd[k + 1][1]);
  return undefined;
}
function ltypeOf(name) {
  if (name === undefined || name === null || name === '') return undefined;
  const u = String(name).toUpperCase();
  if (u === 'BYLAYER') return undefined;
  if (u === 'BYBLOCK') return 'ByBlock';
  if (u === 'CONTINUOUS') return 'Continuous';
  return String(name);
}

// transparency 0..90 from an AcCmTransparency value (0x02000000 | alpha); ByLayer/ByBlock -> undefined
export function transpFromDxf(v) {
  const n = parseInt(v, 10);
  if (!isFinite(n) || !(n & 0x02000000)) return undefined;
  const t = Math.round((1 - (n & 0xff) / 255) * 100);
  return Math.max(0, Math.min(90, t));
}
export const transpToDxf = (t) => (0x02000000 | Math.round(255 * (1 - Math.max(0, Math.min(90, +t || 0)) / 100))) >>> 0;
// the values of one XDATA application's run (group 1001 = app .. next 1001)
function xdataOf(r, app) {
  const g = r.g, A = app.toUpperCase();
  const k = g.findIndex((p) => p[0] === 1001 && String(p[1]).toUpperCase() === A);
  if (k < 0) return null;
  const out = [];
  for (let j = k + 1; j < g.length && g[j][0] !== 1001; j++) out.push(g[j]);
  return out;
}

const HANDLE = new WeakMap(); // entity → its DXF handle, while reading (GROUP objects refer to members by handle)
/** A SOLID's corners in DXF order (1, 2, then 4, 3 for a four-sided one; a triangle repeats its last corner). */
function solidCorners(pts) { const p = (pts || []).map((q) => [q[0], q[1]]); while (p.length < 3) p.push((p[p.length - 1] || [0, 0]).slice()); return p.length === 3 ? [p[0], p[1], p[2], p[2]] : [p[0], p[1], p[3], p[2]]; }
function baseEnt(r, type) {
  const e = { id: newId(), type, layer: gv(r, 8, '0') || '0', color: colorOf(r) };
  { const tc = gv(r, 420); if (tc !== undefined && isFinite(parseInt(tc, 10)) && e.color >= 1 && e.color <= 255) e.tc = parseInt(tc, 10) & 0xffffff; }
  const hv = gv(r, 5); if (hv !== undefined) HANDLE.set(e, String(hv).toUpperCase());
  const lt = ltypeOf(gv(r, 6));
  if (lt) e.ltype = lt;
  const xd = xdata2d(r);
  const lw = gv(r, 370) !== undefined ? gn(r, 370, -1) : xval(xd, 'LW');
  if (lw !== undefined && isFinite(lw) && lw !== -1) e.lw = Math.round(lw);
  const lts = gv(r, 48) !== undefined ? gn(r, 48, 1) : xval(xd, 'LTS');
  if (lts !== undefined && isFinite(lts) && lts > 0 && Math.abs(lts - 1) > 1e-12) e.ltscale = lts;
  const tr = gv(r, 440) !== undefined ? transpFromDxf(gv(r, 440)) : xval(xd, 'TRANSP');
  if (tr !== undefined && isFinite(tr) && tr > 0) e.transp = Math.min(90, Math.round(tr));
  return e;
}

// ---- HATCH (R2000+): boundary paths (polyline + line/arc/ellipse/spline edges), pattern, scale, angle
function arcEdgePts(cx, cy, r, a1, a2, ccw, ell) {
  // ell: {mx,my,ratio} for elliptic edges (a1/a2 are parameters); returns points from start to end
  let sw;
  if (ccw) { sw = (a2 - a1) % TAU; if (sw <= 1e-12) sw += TAU; } else { sw = (a1 - a2) % TAU; if (sw <= 1e-12) sw += TAU; sw = -sw; }
  const n = Math.max(2, Math.ceil(Math.abs(sw) / (TAU / 72)));
  const pts = [];
  for (let k = 0; k <= n; k++) {
    const t = a1 + (sw * k) / n;
    if (ell) { const c = Math.cos(t), s = Math.sin(t); pts.push([cx + ell.mx * c - ell.my * ell.ratio * s, cy + ell.my * c + ell.mx * ell.ratio * s]); }
    else pts.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]);
  }
  return pts;
}
const dpt = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function hatchFromRecord(r) {
  const g = r.g;
  let i = 0;
  const take = (code, stop) => {
    for (let k = i; k < g.length; k++) {
      if (g[k][0] === code) { i = k + 1; return g[k][1]; }
      if (stop && stop.includes(g[k][0])) return undefined;
    }
    return undefined;
  };
  const tn = (code, d = 0, stop) => { const v = take(code, stop); const n = parseFloat(v); return isFinite(n) ? n : d; };
  const name = String(gv(r, 2, 'SOLID') || 'SOLID');
  const solid = (gn(r, 70) & 1) === 1 || name.toUpperCase() === 'SOLID';
  i = g.findIndex((p) => p[0] === 91);
  if (i < 0) return null;
  const nPaths = parseInt(g[i][1], 10) || 0;
  i++;
  const loops = [];
  for (let pth = 0; pth < nPaths; pth++) {
    const flag = tn(92, 0);
    let pts = [];
    if (flag & 2) {
      const hasB = tn(72, 0, [10]) !== 0;
      const closed = tn(73, 1, [10]) !== 0;
      const nv = tn(93, 0);
      const verts = [];
      for (let k = 0; k < nv; k++) {
        const x = tn(10), y = tn(20);
        let b = 0;
        if (hasB && g[i] && g[i][0] === 42) { b = parseFloat(g[i][1]) || 0; i++; }
        verts.push({ x, y, b });
      }
      pts = expandBulges(verts, true);
      void closed;
    } else {
      const ne = tn(93, 0);
      for (let k = 0; k < ne; k++) {
        const et = tn(72, 1);
        let piece = null;
        if (et === 1) { const a = [tn(10), tn(20)], b = [tn(11), tn(21)]; piece = [a, b]; }
        else if (et === 2) {
          const cx = tn(10), cy = tn(20), rr = tn(40), a1 = tn(50) * D2R, a2 = tn(51) * D2R, ccw = tn(73, 1) !== 0;
          piece = ccw ? arcEdgePts(cx, cy, rr, a1, a2, true) : null;
          if (!ccw) { // clockwise edges store mirrored angles; pick the reading that joins its neighbour
            const A = arcEdgePts(cx, cy, rr, -a1, -a2, false), B = arcEdgePts(cx, cy, rr, a1, a2, false);
            const last = pts.length ? pts[pts.length - 1] : null;
            piece = !last || Math.min(dpt(A[0], last), dpt(A[A.length - 1], last)) <= Math.min(dpt(B[0], last), dpt(B[B.length - 1], last)) ? A : B;
          }
        } else if (et === 3) {
          const cx = tn(10), cy = tn(20), mx = tn(11), my = tn(21), ratio = tn(40, 1), a1 = tn(50) * D2R, a2 = tn(51) * D2R, ccw = tn(73, 1) !== 0;
          const ell = { mx, my, ratio };
          if (ccw) piece = arcEdgePts(cx, cy, 0, a1, a2, true, ell);
          else {
            const A = arcEdgePts(cx, cy, 0, -a1, -a2, false, ell), B = arcEdgePts(cx, cy, 0, a1, a2, false, ell);
            const last = pts.length ? pts[pts.length - 1] : null;
            piece = !last || Math.min(dpt(A[0], last), dpt(A[A.length - 1], last)) <= Math.min(dpt(B[0], last), dpt(B[B.length - 1], last)) ? A : B;
          }
        } else if (et === 4) { // spline: use fit points when present, else the control polygon
          tn(94); const rational = tn(73, 0) !== 0; tn(74);
          const nk = tn(95, 0), nc = tn(96, 0);
          for (let q = 0; q < nk; q++) tn(40);
          const cps = [];
          for (let q = 0; q < nc; q++) { cps.push([tn(10), tn(20)]); if (rational && g[i] && g[i][0] === 42) i++; }
          let fit = [];
          if (g[i] && g[i][0] === 97) { const nf = parseInt(g[i][1], 10) || 0; i++; for (let q = 0; q < nf; q++) fit.push([tn(11), tn(21)]); }
          piece = fit.length >= 2 ? fit : cps;
        }
        if (!piece || !piece.length) continue;
        if (pts.length) {
          const last = pts[pts.length - 1];
          if (dpt(piece[piece.length - 1], last) < dpt(piece[0], last)) piece = piece.slice().reverse();
          if (dpt(piece[0], last) < 1e-9) piece = piece.slice(1);
        }
        pts.push(...piece.map((p) => [p[0], p[1]]));
      }
      while (pts.length > 2 && dpt(pts[0], pts[pts.length - 1]) < 1e-9) pts.pop();
    }
    const ns = tn(97, 0, [92, 75]);
    for (let k = 0; k < ns; k++) take(330, [92, 75]);
    if (pts.length >= 3) loops.push(pts);
  }
  if (!loops.length) return null;
  const style = tn(75, 0); tn(76, 1);
  const angDeg = gv(r, 52) !== undefined ? tn(52, 0) : 0;
  const scale = gv(r, 41) !== undefined ? tn(41, 1) || 1 : 1;
  if (gv(r, 77) !== undefined) tn(77, 0);
  const e = baseEnt(r, 'hatch');
  e.loops = loops;
  e.pattern = solid ? 'SOLID' : name;
  e.scale = scale > 0 ? scale : 1;
  e.angle = angDeg * D2R;
  if (style === 1) e.style = 'outer'; else if (style === 2) e.style = 'ignore';
  e.assoc = false;
  if (!solid && !findPattern(name)) {
    // a pattern we don't have: keep the file's own line families, brought back to scale 1 / angle 0
    const nl = parseInt(take(78, [98, 1001]) ?? '0', 10) || 0;
    const ca = Math.cos(-e.angle), sa = Math.sin(-e.angle), sc = e.scale;
    const lines = [];
    for (let k = 0; k < nl; k++) {
      const aw = tn(53), bx = tn(43), by = tn(44), ox = tn(45), oy = tn(46), nd = tn(79, 0);
      const dash = [];
      for (let q = 0; q < nd; q++) dash.push(tn(49) / sc);
      const th = -aw * D2R;
      const along = (ox * Math.cos(th) - oy * Math.sin(th)) / sc, across = (ox * Math.sin(th) + oy * Math.cos(th)) / sc;
      lines.push({ a: aw - angDeg, o: [(bx * ca - by * sa) / sc, (bx * sa + by * ca) / sc], d: [along, across], dash });
    }
    if (lines.length) e.patdef = lines;
  }
  if (gn(r, 230, 1) < 0) { for (const L of e.loops) for (const p of L) p[0] = -p[0]; e.angle = Math.PI - e.angle; }
  return e;
}

// Hatch kept in our own XDATA on an R12 INSERT (written by writeDXF): restore it as a real hatch.
function hatchFromXdata(r) {
  const xd = xdata2d(r);
  if (!xd || !xd.some((p) => p[0] === 1000 && p[1] === 'HATCH')) return null;
  let k = 1;
  const nx = () => (k < xd.length ? xd[k++] : [0, '0']);
  const e = baseEnt(r, 'hatch');
  k = xd.findIndex((p) => p[0] === 1000 && p[1] === 'HATCH') + 1;
  e.pattern = String(nx()[1]);
  e.scale = parseFloat(nx()[1]) || 1;
  e.angle = (parseFloat(nx()[1]) || 0) * D2R;
  const st = parseInt(nx()[1], 10) || 0;
  if (st === 1) e.style = 'outer'; else if (st === 2) e.style = 'ignore';
  const nl = parseInt(nx()[1], 10) || 0;
  e.loops = [];
  for (let L = 0; L < nl; L++) {
    const n = parseInt(nx()[1], 10) || 0, pts = [];
    for (let q = 0; q < n; q++) { const x = parseFloat(nx()[1]) || 0, y = parseFloat(nx()[1]) || 0; nx(); pts.push([x, y]); }
    if (pts.length >= 3) e.loops.push(pts);
  }
  if (k < xd.length && xd[k][0] === 1000 && xd[k][1] === 'PATDEF') {
    k++;
    const nf = parseInt(nx()[1], 10) || 0, lines = [];
    for (let f = 0; f < nf; f++) {
      const a = parseFloat(nx()[1]) || 0, o = [parseFloat(nx()[1]) || 0, parseFloat(nx()[1]) || 0], d = [parseFloat(nx()[1]) || 0, parseFloat(nx()[1]) || 0];
      const nd = parseInt(nx()[1], 10) || 0, dash = [];
      for (let q = 0; q < nd; q++) dash.push(parseFloat(nx()[1]) || 0);
      lines.push({ a, o, d, dash });
    }
    if (lines.length) e.patdef = lines;
  }
  e.assoc = false;
  return e.loops.length ? e : null;
}

// style names: R12 writes the default style as STANDARD; 2DCAD calls it Standard
const styleIn = (n) => { const s = decodeText(n == null ? '' : n); return !s || s.toUpperCase() === 'STANDARD' ? AN.STD : s; };

function textEnt(r) {
  const h72 = gn(r, 72, 0), v73 = r.type === 'ATTRIB' || r.type === 'ATTDEF' ? gn(r, 74, 0) : gn(r, 73, gn(r, 74, 0));
  let j = AN.dxfToJust(h72, v73);
  let x = gn(r, 10), y = gn(r, 20);
  const has11 = gv(r, 11) !== undefined;
  const e = baseEnt(r, 'text');
  const h = gn(r, 40, 2.5) || 2.5;
  const rot = gn(r, 50) * D2R;
  const neg = gn(r, 230, 1) < 0;
  if (j === 'A' || j === 'F') {
    if (has11) { e.ax = gn(r, 11) * (neg ? -1 : 1); e.ay = gn(r, 21); } else j = 'L';
  } else if (j !== 'L' && has11) { x = gn(r, 11); y = gn(r, 21); }
  Object.assign(e, { x: neg ? -x : x, y, h, rot, text: decodeText(gv(r, 1, '')), align: AN.justAlign(j) });
  if (j !== 'L') e.just = j;
  e.width = gn(r, 41, 1) > 0 ? gn(r, 41, 1) : 1;  // tidied against the style once the file is read
  e.oblique = gn(r, 51, 0) * D2R;
  if (gv(r, 7) !== undefined) e.style = styleIn(gv(r, 7));
  return e;
}

// ATTDEF (attribute definition) and ATTRIB (attribute value on an insert), placed like TEXT
function attdefEnt(r) {
  const t = textEnt(r), flags = gn(r, 70, 0);
  const tag = decodeText(gv(r, 2, '') || '');
  const e = { ...t, type: 'attdef', tag, prompt: decodeText(gv(r, 3, '') || ''), def: t.text, text: tag };
  if (flags & 1) e.invisible = true;
  if (flags & 4) e.verify = true;
  if (flags & 8) e.preset = true;
  if (flags & 2) e.constant = true;
  return e;
}
function attribOf(r, ins) {
  const t = textEnt(r), flags = gn(r, 70, 0);
  const a = { tag: decodeText(gv(r, 2, '') || ''), value: t.text, x: t.x, y: t.y, h: t.h, rot: t.rot };
  for (const k of ['style', 'just', 'align', 'ax', 'ay', 'width', 'oblique']) if (t[k] !== undefined) a[k] = t[k];
  if (flags & 1) a.invisible = true;
  if (flags & 2) a.constant = true;
  if (t.layer && t.layer !== ins.layer) a.layer = t.layer;
  if (t.color >= 1 && t.color <= 255) a.color = t.color;
  return a;
}

function mtextEnt(r) {
  const raw = gall(r, 3).join('') + gv(r, 1, '');
  if (!AN.mtextPlain(raw).trim()) return null;
  const e = baseEnt(r, 'mtext');
  let rot = gn(r, 50) * D2R;
  if (gv(r, 11) !== undefined && gv(r, 50) === undefined) rot = Math.atan2(gn(r, 21), gn(r, 11));
  let x = gn(r, 10);
  if (gn(r, 230, 1) < 0) x = -x;
  Object.assign(e, { x, y: gn(r, 20), h: gn(r, 40, 2.5) || 2.5, rot, attach: Math.min(9, Math.max(1, gn(r, 71, 1) | 0 || 1)), text: raw });
  if (gn(r, 41, 0) > 0) e.w = gn(r, 41, 0);
  const ls = gn(r, 44, 1);
  if (ls > 0 && Math.abs(ls - 1) > 1e-9) e.lineSpacing = ls;
  { const bf = gn(r, 90, 0) | 0; if (bf & 1 || bf & 2) { e.bgmask = { off: gn(r, 45, 1.5) || 1.5 }; if (!(bf & 2) && gv(r, 63, null) != null) e.bgmask.color = gn(r, 63, 0) | 0; } } // background mask
  if (gv(r, 7) !== undefined) e.style = styleIn(gv(r, 7));
  return e;
}

// R2007+ MULTILEADER: first leader line + landing + its text (other leader lines become text-less leaders)
function mleaderEnts(r) {
  const g = r.g, out = [];
  let ctx = false, leader = false, line = null, text = '', h = 0, asz = 0, last = null, dogX = null, dogL = null, style;
  const lines = [];
  for (let k = 0; k < g.length; k++) {
    const [c, v] = g[k];
    const y = () => (g[k + 1] && g[k + 1][0] === c + 10 ? parseFloat(g[k + 1][1]) || 0 : 0);
    if (c === 300) { ctx = true; continue; }
    if (c === 301) { ctx = false; continue; }
    if (c === 302) { leader = true; continue; }
    if (c === 303) { leader = false; continue; }
    if (c === 304 && v === 'LEADER_LINE{') { line = []; continue; }
    if (c === 305) { if (line) lines.push({ pts: line, last }); line = null; continue; }
    if (line && c === 10) { line.push([parseFloat(v) || 0, y()]); continue; }
    if (leader && !line) {
      if (c === 10) last = [parseFloat(v) || 0, y()];
      else if (c === 11) dogX = parseFloat(v) || 0;
      else if (c === 40) dogL = parseFloat(v);
      continue;
    }
    if (ctx) {
      if (c === 304 && !text) text = v;
      else if (c === 41 && !h) h = parseFloat(v) || 0;
      else if (c === 140 && !asz) asz = parseFloat(v) || 0;
    }
  }
  lines.forEach((L, i) => {
    const pts = L.pts.slice();
    const end = L.last || last;
    if (end && (!pts.length || Math.hypot(pts[pts.length - 1][0] - end[0], pts[pts.length - 1][1] - end[1]) > 1e-12)) pts.push(end);
    if (pts.length < 2) return;
    const e = baseEnt(r, 'mleader');
    e.pts = pts; e.text = i === 0 ? text : ''; e.h = h > 0 ? h : 2.5;
    if (asz > 0) e.arrow = asz;
    if (dogL != null && isFinite(dogL)) e.landing = dogL;
    if (dogX) e.dir = dogX < 0 ? -1 : 1;
    if (style) e.style = style;
    out.push(e);
  });
  return out;
}

// our own MTEXT / multileader blocks (R12 has neither): INSERT of an anonymous block + extended data
function xstr(v) { const s = String(v == null ? '' : v); return s.length >= 2 && s[0] === '|' && s[s.length - 1] === '|' ? s.slice(1, -1) : s; }
function annotFromXdata(r) {
  const xd = xdata2d(r);
  const k0 = xd ? xd.findIndex((q) => q[0] === 1000 && (q[1] === 'MTEXT' || q[1] === 'MLEADER')) : -1;
  if (k0 < 0) return null;
  let k = k0 + 1;
  const nx = () => (k < xd.length ? xd[k++][1] : undefined);
  const nn = () => parseFloat(nx()) || 0;
  const pt = () => { const x = nn(), y = nn(); nx(); return [x, y]; };
  const chunks = () => { const n = parseInt(nx(), 10) || 0; let t = ''; for (let i = 0; i < n; i++) t += xstr(nx()); return t; };
  const e = baseEnt(r, xd[k0][1] === 'MTEXT' ? 'mtext' : 'mleader');
  try {
    if (e.type === 'mtext') {
      const p = pt();
      Object.assign(e, { x: p[0], y: p[1], h: nn() || 2.5 });
      const w = nn(); if (w > 0) e.w = w;
      e.rot = nn() * D2R; e.attach = parseInt(nx(), 10) || 1;
      const ls = nn(); if (ls > 0 && Math.abs(ls - 1) > 1e-9) e.lineSpacing = ls;
      const st = xstr(nx()); if (st) e.style = st;
      e.text = chunks();
    } else {
      const n = parseInt(nx(), 10) || 0;
      e.pts = []; for (let i = 0; i < n; i++) e.pts.push(pt());
      e.h = nn() || 2.5;
      const a = nn(), l = nn(); if (a >= 0) e.arrow = a; if (l >= 0) e.landing = l;
      const at = xstr(nx()); if (at && at !== 'closed') e.arrowType = at;
      const st = xstr(nx()); if (st) e.style = st;
      e.text = chunks();
      const w = nn(); if (w > 0) e.w = w;
      const d = parseInt(nx(), 10); if (d === 1 || d === -1) e.dir = d;
    }
  } catch (_) { return null; }
  return e;
}

// DIMENSION record -> 2DCAD dim entity, or null when it can't be represented (caller falls back to the *D block).
// Group 70 low bits: 0 rotated/horizontal/vertical, 1 aligned, 2 angular, 3 diameter, 4 radius, 5 angular 3-point, 6 ordinate;
// flags 32/64/128 are masked off. Rotated dims at 0/180 deg -> linear horizontal, 90/270 -> linear vertical; any other
// angle -> 'aligned' between the first extension origin and the second one projected onto the dimension direction,
// so the measured value stays the same (the second extension line may start a little away from its original point).
function dimFromRecord(r) {
  const t = gn(r, 70) & 0x0f;
  const P = c => [gn(r, c), gn(r, c + 10)];
  const has = c => gv(r, c) !== undefined;
  const e = baseEnt(r, 'dim');
  const eps = 1e-9;
  if (t === 0 || t === 1) {
    const p1 = P(13), p2 = P(14), d = P(10);
    if (t === 1) {
      if (Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) < eps) return null;
      Object.assign(e, { kind: 'aligned', p1, p2, p3: d });
    } else {
      let a = gn(r, 50) % 180; if (a < 0) a += 180;
      const span = Math.max(Math.abs(p1[0]), Math.abs(p2[0]), Math.abs(p1[1]), Math.abs(p2[1]), 1) * 1e-9;
      const lo = Math.min(p1[0], p2[0]), hi = Math.max(p1[0], p2[0]);
      if (Math.abs(a) < 1e-6 || Math.abs(a - 180) < 1e-6) {
        if (hi - lo <= span) return null; // zero-length horizontal measure
        let mx = has(11) ? gn(r, 11) : (lo + hi) / 2;
        if (!(mx > lo + span && mx < hi - span)) mx = (lo + hi) / 2;
        Object.assign(e, { kind: 'linear', p1, p2, p3: [mx, d[1]], dir: 'h' });
      } else if (Math.abs(a - 90) < 1e-6 && (hi - lo <= span || d[0] < lo - span * 10 || d[0] > hi + span * 10) && Math.abs(p2[1] - p1[1]) > span) {
        Object.assign(e, { kind: 'linear', p1, p2, p3: [d[0], (p1[1] + p2[1]) / 2], dir: 'v' });
      } else {
        const ar = gn(r, 50) * D2R, u = [Math.cos(ar), Math.sin(ar)];
        const k = (p2[0] - p1[0]) * u[0] + (p2[1] - p1[1]) * u[1];
        if (Math.abs(k) < eps) return null;
        Object.assign(e, { kind: 'aligned', p1, p2: [p1[0] + u[0] * k, p1[1] + u[1] * k], p3: d });
      }
    }
  } else if (t === 2) {
    const d = AN.angularFromLines(P(13), P(14), P(15), P(10), has(16) ? P(16) : P(10));
    if (!d) return null;
    Object.assign(e, { kind: 'angular', c: d.c, p1: d.p1, p2: d.p2, p3: has(16) ? P(16) : P(10) });
  } else if (t === 5) {
    const c = P(15), p1 = P(13), p2 = P(14), p3 = P(10);
    if (Math.hypot(p1[0] - c[0], p1[1] - c[1]) < eps || Math.hypot(p2[0] - c[0], p2[1] - c[1]) < eps || Math.hypot(p3[0] - c[0], p3[1] - c[1]) < eps) return null;
    Object.assign(e, { kind: 'angular', c, p1, p2, p3 });
  } else if (t === 6) {
    const p1 = P(13), p2 = P(14);
    if (Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) < eps) return null;
    Object.assign(e, { kind: 'ordinate', p1, p2, axis: (gn(r, 70) & 64) ? 'x' : 'y', org: P(10) });
  } else if (t === 3 || t === 4) {
    const a = P(10), b = P(15);
    const c = t === 3 ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] : a;
    if (Math.hypot(b[0] - c[0], b[1] - c[1]) < eps) return null;
    Object.assign(e, { kind: t === 3 ? 'diameter' : 'radius', p1: c, p2: b, p3: has(11) ? P(11) : b.slice() });
  } else return null;
  const ov = gv(r, 1);
  if (ov !== undefined && ov !== '' && ov !== '<>') e.text = ov === ' ' ? '' : mtextPlain(ov).replace(/\n/g, ' ');
  if (gv(r, 3) !== undefined && styleIn(gv(r, 3)) !== AN.STD) e.style = styleIn(gv(r, 3));
  return e;
}


// ---- VIEWPORT (paper space). R12 keeps the view in ACAD extended data; R2000+ in 12/22/45 and 90.
function viewportFromRecord(r) {
  const g = r.g;
  const vp = { type: '_viewport', id69: gn(r, 69, 0), status: gn(r, 68, 1), x: gn(r, 10), y: gn(r, 20), w: gn(r, 40), h: gn(r, 41), layer: gv(r, 8, '0') || '0', frozenH: [], frozen: [] };
  let vh = gv(r, 45) !== undefined ? gn(r, 45) : NaN, vcx = gv(r, 12) !== undefined ? gn(r, 12) : NaN, vcy = gv(r, 22) !== undefined ? gn(r, 22) : NaN;
  const k = g.findIndex((p) => p[0] === 1001 && String(p[1]).toUpperCase() === 'ACAD');
  if (k >= 0) {
    const f = [];
    for (let j = k + 1; j < g.length && g[j][0] !== 1001; j++) { if (g[j][0] === 1040) f.push(parseFloat(g[j][1])); if (g[j][0] === 1003) vp.frozen.push(decodeText(g[j][1])); }
    // 1040s: twist, view height, center x, center y, lens, front, back, ...
    if (!isFinite(vh) && f.length >= 4) { vh = f[1]; vcx = f[2]; vcy = f[3]; }
  }
  for (const [c, v] of g) if (c === 331 || c === 341) vp.frozenH.push(String(v).toUpperCase());
  if (gn(r, 90, 0) & 16384) vp.locked = true;
  const xd = xdata2d(r);
  if (xd) {
    for (let j = 0; j + 1 < xd.length; j++) {
      if (xd[j][0] !== 1000) continue;
      if (xd[j][1] === 'LOCK') vp.locked = parseFloat(xd[j + 1][1]) === 1;
      if (xd[j][1] === 'VPID') vp.vpid = String(xd[j + 1][1]);
      if (xd[j][1] === 'LAYOUT') {
        vp.layout = { name: xstr(xd[j + 1] ? xd[j + 1][1] : ''), size: xd[j + 2] ? String(xd[j + 2][1]) : '', landscape: xd[j + 3] ? parseFloat(xd[j + 3][1]) === 1 : false, margins: [] };
        for (let q = j + 4; q < xd.length && xd[q][0] === 1040; q++) vp.layout.margins.push(parseFloat(xd[q][1]));
      }
    }
  }
  vp.vh = vh; vp.vcx = vcx; vp.vcy = vcy;
  return vp;
}
function nearestPaper(w, h) {
  let best = null, bd = Infinity;
  for (const [n, [a, b]] of Object.entries(PAPER_SIZES)) {
    const d = Math.min(Math.abs(a - w) + Math.abs(b - h), Math.abs(b - w) + Math.abs(a - h));
    if (d < bd) { bd = d; best = n; }
  }
  return { size: best || 'A3', landscape: w > h };
}
/** Build a layout from DXF paper-space entities (with VIEWPORT pseudo entities among them). */
function layoutFromDxf(name, ents, info, layerByHandle) {
  const vps = ents.filter((e) => e.type === '_viewport');
  const own = vps.find((v) => v.layout);
  const shift = info && info.limmin ? info.limmin : [0, 0];
  let paper;
  if (own && own.layout && PAPER_SIZES[own.layout.size]) {
    const m = own.layout.margins;
    paper = { size: own.layout.size, landscape: own.layout.landscape, margins: m.length === 4 ? { l: m[0], b: m[1], r: m[2], t: m[3] } : undefined };
  } else if (info && info.w > 0 && info.h > 0) {
    paper = nearestPaper(info.rot % 2 ? info.h : info.w, info.rot % 2 ? info.w : info.h);
    if (info.margins) paper.margins = info.margins;
  } else paper = { size: 'A3', landscape: true };
  if (!paper.margins) delete paper.margins;
  paper.margins = marginsOf(paper);
  const [PW, PH] = paperDims(paper);
  const M = matTranslate(-shift[0], -shift[1]);
  const move = (e) => { delete e._paper; if (!shift[0] && !shift[1]) return e; try { return gTransform(e, M); } catch (_) { return e; } };
  const viewports = [];
  vps.forEach((v, i) => {
    if (v.id69 === 1 || (info && info.inactive && i === 0) || v.layout) return;
    if (!(v.w > 0 && v.h > 0)) return;
    const vh = v.vh > 0 ? v.vh : v.h;
    const vp = { id: v.vpid || `vp${Math.max(2, v.id69 || i + 2)}`, x: v.x - v.w / 2 - shift[0], y: v.y - v.h / 2 - shift[1], w: v.w, h: v.h,
      cx: isFinite(v.vcx) ? v.vcx : 0, cy: isFinite(v.vcy) ? v.vcy : 0, scale: v.h / vh, locked: !!v.locked,
      frozenLayers: [...new Set([...v.frozen, ...v.frozenH.map((hh) => layerByHandle[hh]).filter(Boolean)])] };
    if (v.status === 0) vp.on = false;
    if (v.layer && v.layer !== '0') vp.layer = v.layer;
    viewports.push(vp);
  });
  const seen = new Set();
  for (const v of viewports) { while (seen.has(v.id)) v.id = v.id + 'b'; seen.add(v.id); }
  return { name: (own && own.layout && own.layout.name) || name, paper, ents: ents.filter((e) => e.type !== '_viewport').map(move), viewports, _size: [PW, PH] };
}

// ---- pictures, wipeouts, multilines, tables and the newer dimensions (R2000+ objects read as 2DCAD objects)
const P2 = (r, c) => [gn(r, c), gn(r, c + 10)];
/** IMAGE / WIPEOUT clip boundary (group 14, pixel coordinates, y down from the top-left) → normalized 0..1 points (y up). */
function clipNorm(r, w, h) {
  const xs = gall(r, 14).map(Number), ys = gall(r, 24).map(Number);
  let P = xs.map((x, k) => [(x + 0.5) / (w || 1), 1 - ((ys[k] || 0) + 0.5) / (h || 1)]);
  if (gn(r, 71, 1) === 1 && P.length === 2) { const [a, b] = P; P = [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]]; }
  if (P.length > 3 && Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < 1e-12) P.pop();
  return P.length >= 3 ? P : null;
}
function imageFromRecord(r) {
  const pw = gn(r, 13, 0), ph = gn(r, 23, 0);
  if (!(pw > 0 && ph > 0)) return null;
  const e = baseEnt(r, 'image');
  const u = P2(r, 11), v = P2(r, 12);
  Object.assign(e, { x: gn(r, 10), y: gn(r, 20), u: [u[0] * pw, u[1] * pw], v: [v[0] * ph, v[1] * ph], src: null, pw, ph, name: 'image' });
  if (Math.abs(e.u[0] * e.v[1] - e.u[1] * e.v[0]) < 1e-300) return null;
  e._def = String(gv(r, 340, '') || '').toUpperCase();
  const fl = gn(r, 70, 3);
  if (!(fl & 1)) e.show = false;
  if (fl & 4) e.clipOn = gn(r, 280, 0) === 1;
  const clip = clipNorm(r, pw, ph);
  if (clip && gn(r, 280, 0) === 1 && !(clip.length === 4 && clip.every(([a, b]) => (Math.abs(a) < 1e-9 || Math.abs(a - 1) < 1e-9) && (Math.abs(b) < 1e-9 || Math.abs(b - 1) < 1e-9)))) { e.clip = clip; e.clipOn = true; }
  else delete e.clipOn;
  if (gn(r, 290, 0) === 1) e.clipInvert = true;
  const br = gn(r, 281, 50), co = gn(r, 282, 50), fa = gn(r, 283, 0);
  if (br !== 50) e.bright = br; if (co !== 50) e.contrast = co; if (fa > 0) e.fade = fa;
  return e;
}
function wipeoutFromRecord(r) {
  const o = [gn(r, 10), gn(r, 20)], u = P2(r, 11), v = P2(r, 12), w = gn(r, 13, 1) || 1, h = gn(r, 23, 1) || 1;
  const C = clipNorm(r, w, h) || [[0, 0], [1, 0], [1, 1], [0, 1]];
  const pts = C.map(([s, t]) => [o[0] + u[0] * w * s + v[0] * h * t, o[1] + u[1] * w * s + v[1] * h * t]);
  if (pts.length < 3) return null;
  const e = baseEnt(r, 'wipeout'); e.pts = pts; return e;
}
const ML_JUST = ['top', 'zero', 'bottom'];
function mlineFromRecord(r) {
  const g = r.g, pts = [];
  for (let k = 0; k < g.length; k++) if (g[k][0] === 11) pts.push([parseFloat(g[k][1]) || 0, g[k + 1] && g[k + 1][0] === 21 ? parseFloat(g[k + 1][1]) || 0 : 0]);
  if (pts.length < 2) return null;
  const e = baseEnt(r, 'mline');
  const fl = gn(r, 71, 1);
  Object.assign(e, { pts, closed: (fl & 2) === 2, scale: gn(r, 40, 1), just: ML_JUST[gn(r, 70, 0)] || 'top' });
  const st = gv(r, 2); if (st && String(st).toUpperCase() !== 'STANDARD') e.style = decodeText(st);
  if (fl & 4) e.noStartCap = true;
  if (fl & 8) e.noEndCap = true;
  if (gv(r, 340) !== undefined) e._mls = String(gv(r, 340)).toUpperCase();
  return e;
}
function mlStyleFromRecord(r) {
  const name = decodeText(gv(r, 2, '') || '');
  if (!name) return null;
  const fl = gn(r, 70, 0), els = [];
  let k = r.g.findIndex((q) => q[0] === 71);
  for (k = k < 0 ? r.g.length : k + 1; k < r.g.length; k++) {
    const [c, v] = r.g[k];
    if (c === 49) els.push({ offset: parseFloat(v) || 0 });
    else if (c === 62 && els.length) { const n = parseInt(v, 10); if (n >= 0 && n <= 255) els[els.length - 1].color = n; }
    else if (c === 6 && els.length) { const lt = ltypeOf(v); if (lt && lt !== 'Continuous') els[els.length - 1].ltype = lt; }
  }
  const style = { desc: decodeText(gv(r, 3, '') || ''), elements: els.length ? els : [{ offset: 0.5 }, { offset: -0.5 }], caps: (fl & (16 | 256)) !== 0 };
  if (fl & 1) { style.fill = true; const fc = gn(r, 62, 256); if (fc >= 1 && fc <= 255) style.fillColor = fc; }
  if (fl & 2) style.miters = true;
  const a1 = gn(r, 51, 90), a2 = gn(r, 52, 90); if (a1 !== 90) style.a1 = a1; if (a2 !== 90) style.a2 = a2;
  if (fl & (32 | 64 | 512 | 1024)) style.flags = fl;
  return { name, style };
}
function dimTextOf(r, e) {
  const ov = gv(r, 1);
  if (ov !== undefined && ov !== '' && ov !== '<>') e.text = ov === ' ' ? '' : mtextPlain(ov).replace(/\n/g, ' ');
  if (gv(r, 3) !== undefined && styleIn(gv(r, 3)) !== AN.STD) e.style = styleIn(gv(r, 3));
  return e;
}
function arcDimFromRecord(r) {
  const c = P2(r, 15), p1 = P2(r, 13), p2 = P2(r, 14), p3 = P2(r, 10);
  const rr = Math.hypot(p1[0] - c[0], p1[1] - c[1]);
  if (!(rr > 0) || Math.hypot(p2[0] - c[0], p2[1] - c[1]) < 1e-12) return null;
  const e = baseEnt(r, 'dim');
  Object.assign(e, { kind: 'arclen', c, r: rr, a1: Math.atan2(p1[1] - c[1], p1[0] - c[0]), a2: Math.atan2(p2[1] - c[1], p2[0] - c[0]), p1, p2, p3 });
  const k = r.g.findIndex((q) => q[0] === 100 && q[1] === 'AcDbArcDimension');
  if (k >= 0 && gn({ g: r.g.slice(k) }, 70, 0) === 1) e.partial = true;
  return dimTextOf(r, e);
}
function joggedDimFromRecord(r) {
  const c = P2(r, 10), ov = P2(r, 13), pj = P2(r, 14), ch = P2(r, 15);
  if (Math.hypot(ch[0] - c[0], ch[1] - c[1]) < 1e-12) return null;
  const e = baseEnt(r, 'dim');
  Object.assign(e, { kind: 'jogged', c, p1: ov, p2: ch, p3: gv(r, 11) !== undefined ? P2(r, 11) : ch.slice(), pj });
  if (gv(r, 40) !== undefined) e.jogAngle = gn(r, 40);
  return dimTextOf(r, e);
}
// ---- ACAD_TABLE: rows, columns, cell text and merges (the drawn *T block is made again on save)
const TBL_ALIGN = { 1: 'TL', 2: 'TC', 3: 'TR', 4: 'ML', 5: 'MC', 6: 'MR', 7: 'BL', 8: 'BC', 9: 'BR' };
function tableFromRecord(r, ctx) {
  const k0 = r.g.findIndex((q) => q[0] === 100 && q[1] === 'AcDbTable');
  if (k0 < 0) return null;
  const g = r.g.slice(k0 + 1);
  const T = { g };
  const nr = gn(T, 91, 0), nc = gn(T, 92, 0);
  const rows = gall(T, 141).map(Number).slice(0, nr), cols = gall(T, 142).map(Number).slice(0, nc);
  if (!(nr > 0 && nc > 0) || rows.length !== nr || cols.length !== nc || nr * nc > 100000) return null;
  // cells: each starts at a 171 (cell type); R2007+ keep the text in a CELL_VALUE run (302), older ones in 1/2/3
  const starts = []; for (let k = 0; k < g.length; k++) if (g[k][0] === 171) starts.push(k);
  if (starts.length < nr * nc) return null;
  const cells = [], merges = [];
  for (let rr = 0; rr < nr; rr++) cells.push(new Array(nc).fill(null));
  for (let n = 0; n < nr * nc; n++) {
    const a = starts[n], b = n + 1 < starts.length ? starts[n + 1] : g.length, C = g.slice(a, b);
    const rr = Math.floor(n / nc), cc = n % nc;
    const val = (code) => { const q = C.find((x) => x[0] === code); return q ? q[1] : undefined; };
    let text = '';
    const v302 = C.filter((x) => x[0] === 302);
    if (v302.length) text = v302.map((x) => x[1]).join('');
    else { let inVal = false; for (const [cd, v] of C) { if (cd === 301) inVal = true; if (cd === 304) inVal = false; if (!inVal && cd >= 1 && cd <= 3) text += v; } }
    const cell = { text: mtextPlain(decodeText(text)) };
    const al = parseInt(val(170), 10); if (TBL_ALIGN[al]) cell.align = TBL_ALIGN[al];
    cells[rr][cc] = cell;
    const merged = parseInt(val(173), 10) === 1, cw = parseInt(val(175), 10) || 1, chh = parseInt(val(176), 10) || 1;
    if (merged && (cw > 1 || chh > 1)) merges.push([rr, cc, Math.min(chh, nr - rr), Math.min(cw, nc - cc)]);
  }
  const e = baseEnt(r, 'table');
  const dir = [gn(T, 11, 1), gn(T, 21, 0)];
  Object.assign(e, { x: gn(r, 10), y: gn(r, 20), rot: Math.atan2(dir[1], dir[0]) || 0, rows, cols, cells, merges });
  e._ts = String(gv(T, 342, '') || '').toUpperCase();
  (ctx.tables || (ctx.tables = [])).push(e);
  return e;
}
function tableStyleFromRecord(r) {
  const name = decodeText(gv(r, 3, '') || gv(r, 2, '') || '');
  return name ? { name } : null;
}

const TABLE_OUT = false; // ACAD_TABLE writing (R2018)
const NOT_OBJECTS = new Set(['SEQEND', 'VERTEX', 'ENDBLK', 'BLOCK', 'ENDSEC', 'SECTION', 'EOF']);
// Convert records [i..] to entities. Returns { ents, next } consuming POLYLINE/VERTEX/SEQEND and INSERT/ATTRIB runs.
function convert(recs, i, ctx, inBlock) {
  const r = recs[i];
  const out = [];
  let next = i + 1;
  const ocsNeg = gn(r, 230, 1) < 0;
  const paper = gn(r, 67, 0) === 1 && !inBlock;
  const invisible = gn(r, 60, 0) === 1;
  // invisible objects (the hidden states of a dynamic block, mostly) are carried through unchanged, not shown
  if (invisible && r.type !== 'VIEWPORT' && !NOT_OBJECTS.has(r.type)) return carryRun(recs, i, ctx);
  switch (r.type) {
    case 'VIEWPORT': out.push(viewportFromRecord(r)); break;
    case 'IMAGE': { const e = imageFromRecord(r); if (e) { out.push(e); (ctx.images || (ctx.images = [])).push(e); break; } return carryRun(recs, i, ctx); }
    case 'WIPEOUT': { const e = wipeoutFromRecord(r); if (e) { out.push(e); break; } return carryRun(recs, i, ctx); }
    case 'MLINE': { const e = mlineFromRecord(r); if (e) { out.push(e); (ctx.mlines || (ctx.mlines = [])).push(e); break; } return carryRun(recs, i, ctx); }
    case 'ACAD_TABLE': { const e = tableFromRecord(r, ctx); if (e) { out.push(e); break; } return carryRun(recs, i, ctx); }
    case 'LINE': case '3DLINE': {
      const e = baseEnt(r, 'line');
      Object.assign(e, { x1: gn(r, 10), y1: gn(r, 20), x2: gn(r, 11), y2: gn(r, 21) });
      out.push(e); break;
    }
    case 'CIRCLE': {
      const e = baseEnt(r, 'circle');
      Object.assign(e, { cx: gn(r, 10) * (ocsNeg ? -1 : 1), cy: gn(r, 20), r: gn(r, 40) });
      if (e.r > 0) out.push(e); break;
    }
    case 'ARC': {
      const e = baseEnt(r, 'arc');
      let a1 = gn(r, 50) * D2R, a2 = gn(r, 51) * D2R, cx = gn(r, 10);
      if (ocsNeg) { cx = -cx; const t = a1; a1 = Math.PI - a2; a2 = Math.PI - t; }
      Object.assign(e, { cx, cy: gn(r, 20), r: gn(r, 40), a1, a2 });
      if (e.r > 0) out.push(e); break;
    }
    case 'LWPOLYLINE': {
      const verts = [];
      for (const [c, v] of r.g) {
        if (c === 10) verts.push({ x: parseFloat(v) || 0, y: 0, b: 0 });
        else if (c === 20 && verts.length) verts[verts.length - 1].y = parseFloat(v) || 0;
        else if (c === 42 && verts.length) verts[verts.length - 1].b = parseFloat(v) || 0;
        else if (c === 40 && verts.length) verts[verts.length - 1].sw = parseFloat(v) || 0;
        else if (c === 41 && verts.length) verts[verts.length - 1].ew = parseFloat(v) || 0;
      }
      if (ocsNeg) verts.forEach(p => { p.x = -p.x; p.b = -p.b; });
      const closed = (gn(r, 70) & 1) === 1;
      if (verts.length >= 2) { const e = baseEnt(r, 'polyline'); const f = polyFields(verts, closed, [gn(r, 43), gn(r, 43)]); e.pts = f.pts; e.closed = closed; if (f.cw) e.cw = f.cw; if (f.widths) e.widths = f.widths; out.push(e); }
      break;
    }
    case 'POLYLINE': {
      const flags = gn(r, 70);
      const verts = [];
      let j = i + 1;
      for (; j < recs.length; j++) {
        const v = recs[j];
        if (v.type === 'VERTEX') {
          const vf = gn(v, 70);
          if (vf & 16) continue;          // spline frame control point
          if ((vf & 128) && !(vf & 64)) continue; // polyface face record
          const vx = { x: gn(v, 10), y: gn(v, 20), b: gn(v, 42), z: gn(v, 30) };
          if (gv(v, 40) !== undefined) vx.sw = gn(v, 40);
          if (gv(v, 41) !== undefined) vx.ew = gn(v, 41);
          verts.push(vx);
        } else break;
      }
      next = (j < recs.length && recs[j].type === 'SEQEND') ? j + 1 : j;
      if (flags & (16 | 64)) return carryRun(recs, i, ctx, next); // 3D and polyface meshes: carried through unchanged
      if (ocsNeg) verts.forEach(p => { p.x = -p.x; p.b = -p.b; });
      const closed = (flags & 1) === 1;
      const xe = xdata2d(r), ell = xe && xe.findIndex((q) => q[0] === 1000 && q[1] === 'ELL');
      if (xe && ell >= 0) { // an ellipse written to R12 as a polyline
        const v = xe.slice(ell + 1, ell + 8).map((q) => parseFloat(q[1]));
        if (v.length === 7 && v.every(isFinite)) { out.push(ellipseEnt(r, v[0], v[1], v[2], v[3], v[4], v[5], v[6], false)); break; }
      }
      if (verts.length >= 2) {
        const e = baseEnt(r, 'polyline'); const f = polyFields(verts, closed, [gn(r, 40), gn(r, 41)]); e.pts = f.pts; e.closed = closed; if (f.cw) e.cw = f.cw; if (f.widths) e.widths = f.widths;
        if ((flags & 8) && e.pts.length === verts.length) e.z = verts.map((q) => q.z); // 3D polyline: heights kept for the save
        else if (!(flags & 8) && e.pts.length === verts.length) e.heavy = true; // an old-style 2D polyline: saved as one again
        out.push(e);
      } else return carryRun(recs, i, ctx, next); // too few vertices to show: kept as it was
      break;
    }
    case 'ATTDEF': out.push(attdefEnt(r)); break;
    case 'TEXT': case 'ATTRIB': { // a stray ATTRIB (no INSERT before it) is shown as text
      if (r.type === 'ATTRIB' && (gn(r, 70) & 1)) break; // invisible attribute
      const e = textEnt(r);
      if (e.text.trim() !== '') out.push(e);
      else return carryRun(recs, i, ctx); // a blank text is kept as it was
      break;
    }
    case 'MTEXT': { const e = mtextEnt(r); if (e) out.push(e); break; }
    case 'MULTILEADER': case 'MLEADER': out.push(...mleaderEnts(r)); break;
    case 'HATCH': {
      let e = null;
      try { e = hatchFromRecord(r); } catch (_) { e = null; }
      if (e) out.push(e);
      break;
    }
    case 'INSERT': {
      const name = gv(r, 2, '');
      const xh = hatchFromXdata(r) || annotFromXdata(r);
      if (xh) { out.push(xh); ctx.hatchBlocks.add(name); break; }
      let x = gn(r, 10), y = gn(r, 20), sx = gn(r, 41, 1) || 1, sy = gn(r, 42, 1) || 1, rot = gn(r, 50) * D2R;
      if (ocsNeg) { x = -x; sx = -sx; rot = -rot; }
      const nc = Math.max(1, gn(r, 70, 1)), nr = Math.max(1, gn(r, 71, 1));
      const cs = gn(r, 44), rs = gn(r, 45);
      const c = Math.cos(rot), s = Math.sin(rot);
      for (let row = 0; row < Math.min(nr, 1000); row++) for (let col = 0; col < Math.min(nc, 1000); col++) {
        const e = baseEnt(r, 'insert');
        const ox = col * cs, oy = row * rs;
        Object.assign(e, { block: name, x: x + ox * c - oy * s, y: y + ox * s + oy * c, sx, sy, rot });
        out.push(e);
      }
      ctx.insertNames.add(name);
      if (gn(r, 66) === 1) { // attributes follow: they belong to the (first) insert
        let j = i + 1;
        const attribs = [];
        for (; j < recs.length && recs[j].type === 'ATTRIB'; j++) attribs.push(attribOf(recs[j], out[0] || { layer: '0' }));
        if (attribs.length && out[0]) out[0].attribs = attribs;
        next = (j < recs.length && recs[j].type === 'SEQEND') ? j + 1 : j;
      }
      break;
    }
    case 'DIMENSION': case 'ARC_DIMENSION': case 'LARGE_RADIAL_DIMENSION': {
      const bname = gv(r, 2);
      const e = r.type === 'DIMENSION' ? dimFromRecord(r) : r.type === 'ARC_DIMENSION' ? arcDimFromRecord(r) : joggedDimFromRecord(r);
      if (e) {
        if (bname) ctx.dimBlocks.add(bname);
        out.push(e);
      } else if (bname) {
        // not representable as a 2DCAD dim (angular, ordinate, arc length, degenerate): show its drawn block
        const ins = baseEnt(r, 'insert');
        Object.assign(ins, { block: bname, x: gn(r, 12), y: gn(r, 22), sx: 1, sy: 1, rot: 0, _dim: true });
        ctx.insertNames.add(bname);
        out.push(ins);
      }
      break;
    }
    case 'ELLIPSE': {
      const e = ellipseEnt(r, gn(r, 10), gn(r, 20), gn(r, 11), gn(r, 21), gn(r, 40, 1), gn(r, 41, 0), gn(r, 42, TAU), ocsNeg);
      if (Math.hypot(e.mx, e.my) > 0) out.push(e);
      break;
    }
    case 'SPLINE': {
      const fx = gall(r, 11).map(Number), fy = gall(r, 21).map(Number);
      const closed = (gn(r, 70) & 1) === 1;
      const fit = fx.map((x, k) => [x, fy[k] || 0]);
      const own = fit.length >= 2 ? splineFromFit(fit, closed) : null;
      if (own) { const e = baseEnt(r, 'polyline'); Object.assign(e, own); out.push(e); break; }
      const res = splinePts(r);
      if (res && res.pts.length >= 2) {
        const e = baseEnt(r, 'polyline'); e.pts = res.pts; e.closed = res.closed;
        const cx = gall(r, 10).map(Number), cy = gall(r, 20).map(Number), deg = gn(r, 71, 3), knots = gall(r, 40).map(Number), wts = gall(r, 41).map(Number);
        const shut = closed || (gn(r, 70) & 2) === 2;
        if (cx.length >= 2 && knots.length === cx.length + deg + 1) {
          e.spline = { cv: true, ctrl: cx.map((x, k) => [x, cy[k] || 0]), knots, deg, np: res.pts.length };
          if (wts.length === cx.length && wts.some((v) => Math.abs(v - 1) > 1e-12)) e.spline.w = wts;
          if (shut) { e.closed = true; e.spline.closed = true; e.spline.flags = gn(r, 70) & 3; }
        }
        if (e.spline && !splineValid(e)) { delete e.spline; e.closed = res.closed; }
        out.push(e);
      }
      break;
    }
    case 'POINT': {
      if (String(gv(r, 8, '0')).toUpperCase() === 'DEFPOINTS') break;
      const e = baseEnt(r, 'point'); e.x = gn(r, 10); e.y = gn(r, 20); out.push(e); break;
    }
    case 'XLINE': case 'RAY': {
      const e = baseEnt(r, r.type === 'XLINE' ? 'xline' : 'ray');
      const dx = gn(r, 11, 1), dy = gn(r, 21, 0), L = Math.hypot(dx, dy) || 1;
      Object.assign(e, { x: gn(r, 10), y: gn(r, 20), dx: dx / L, dy: dy / L }); out.push(e); break;
    }
    case 'SOLID': case 'TRACE': case '3DFACE': {
      if (r.type === '3DFACE' && [30, 31, 32, 33].some((c) => Math.abs(gn(r, c, 0)) > 1e-12)) return carryRun(recs, i, ctx); // a face off the plan: kept, not shown
      const p = [[gn(r, 10), gn(r, 20)], [gn(r, 11), gn(r, 21)], [gn(r, 13), gn(r, 23)], [gn(r, 12), gn(r, 22)]];
      const pts = r.type === '3DFACE' ? [p[0], p[1], p[3], p[2]] : p;
      const uniq = pts.filter((q, k) => k === 0 || Math.hypot(q[0] - pts[k - 1][0], q[1] - pts[k - 1][1]) > 1e-12);
      if (uniq.length > 2 && Math.hypot(uniq[0][0] - uniq[uniq.length - 1][0], uniq[0][1] - uniq[uniq.length - 1][1]) < 1e-12) uniq.pop();
      if (ocsNeg && r.type !== '3DFACE') uniq.forEach(q => { q[0] = -q[0]; });
      if (r.type === 'SOLID' && uniq.length >= 3) { const e = baseEnt(r, 'solid'); e.pts = uniq; out.push(e); } // a filled 2D solid stays one
      else if (uniq.length >= 2) {
        const e = baseEnt(r, 'polyline'); e.pts = uniq; e.closed = uniq.length > 2;
        if (r.type === '3DFACE' && uniq.length >= 3) { e.face3d = true; if (gn(r, 70, 0)) e.edges = gn(r, 70, 0) & 15; } // saved as a 3D face again
        if (r.type === 'TRACE' && uniq.length >= 3) e.trace = true;
        out.push(e);
      }
      break;
    }
    case 'LEADER': {
      const xs = gall(r, 10).map(Number), ys = gall(r, 20).map(Number);
      if (xs.length >= 2) {
        const e = baseEnt(r, 'mleader'); e.pts = xs.map((x, k) => [x, ys[k] || 0]); e.text = '';
        if (gv(r, 71) !== undefined && gn(r, 71) === 0) e.arrowType = 'none';
        e._ldr = gv(r, 3) !== undefined ? styleIn(gv(r, 3)) : AN.STD;
        e.leader = true; // a plain LEADER: saved as one again while it has no text
        if (e._ldr !== AN.STD) e.dimstyle = e._ldr;
        if (gn(r, 72, 0) === 1) e.curved = true;
        out.push(e);
      }
      break;
    }
    case 'ACAD_PROXY_ENTITY': // its data holds handles and class numbers of the file it came from: not kept
      if (ctx) { ctx.dropped = ctx.dropped || {}; ctx.dropped[r.type] = (ctx.dropped[r.type] || 0) + 1; }
      break;
    default: // 3D objects, underlays, ...: not shown, carried through unchanged where the format allows
      if (ctx && r.type && !NOT_OBJECTS.has(r.type)) return carryRun(recs, i, ctx);
      break;
  }
  if (paper) for (const e of out) e._paper = true;
  return { ents: invisible && r.type !== 'VIEWPORT' ? [] : out, next };
}

/**
 * An object 2DCAD doesn't show (records i..next-1: the object and its VERTEX / ATTRIB / SEQEND run), kept as it was
 * read so a save can write it back: { t: type, g: groups, sub: [{ t, g }] }. Counted in ctx.kept by type.
 */
function carryRun(recs, i, ctx, next) {
  const r = recs[i];
  let j = next != null ? next : i + 1;
  if (next == null && (r.type === 'POLYLINE' || (r.type === 'INSERT' && gn(r, 66) === 1))) { while (j < recs.length && (recs[j].type === 'VERTEX' || recs[j].type === 'ATTRIB')) j++; if (j < recs.length && recs[j].type === 'SEQEND') j++; }
  const raw = { t: r.name || r.type, g: r.g.map((p) => [p[0], p[1]]) };
  if (ctx && ctx.classes && ctx.classes.has(r.type)) raw.cls = ctx.classes.get(r.type).slice();
  if (j > i + 1) raw.sub = recs.slice(i + 1, j).map((q) => ({ t: q.name || q.type, g: q.g.map((p) => [p[0], p[1]]) }));
  if (ctx) { const k = gn(r, 60, 0) === 1 ? '_hidden' : r.type; ctx.kept = ctx.kept || {}; ctx.kept[k] = (ctx.kept[k] || 0) + 1; }
  return { ents: [], next: j, carry: [raw] };
}

function convertRun(recs, i, end, ctx, inBlock) {
  const ents = [], carry = [];
  while (i < end) {
    const t = recs[i].type;
    if (t === 'ENDSEC' || t === 'ENDBLK' || t === 'EOF') break;
    const res = convert(recs, i, ctx, inBlock);
    ents.push(...res.ents);
    if (res.carry) carry.push(...res.carry);
    i = res.next;
  }
  return { ents, next: i, carry };
}

// font file / family -> style font ('sans' | 'serif' | 'mono' | family name)
function fontFromFile(f) {
  const base = String(f || '').replace(/^.*[\\/]/, '');
  const stem = base.replace(/\.(shx|ttf|otf|ttc|pfb)$/i, '');
  const u = stem.toLowerCase();
  if (u && /\.shx$/i.test(base) && SF.strokeKind(u)) return u; // single-line lettering stays a stroke font
  if (!u || /^(txt|simplex|romans|isocp\d*|iso\w*|arial|helvetica|gothic\w*|scriptc?|italic|greeks?|swiss\w*)$/.test(u)) return 'sans';
  if (/^(romanc|romand|romant|times( new roman)?|timesbd|timesi)$/.test(u)) return 'serif';
  if (/^(monotxt|cour|courier( new)?|courbd)$/.test(u)) return 'mono';
  return /\.shx$/i.test(base) ? AN.fontKind(u) : stem;
}
const DXF_UNITS = { 1: 'scientific', 2: 'decimal', 3: 'engineering', 4: 'architectural', 5: 'fractional', 6: 'decimal' };
const colIn = (v) => { const n = Math.abs(parseInt(v, 10)); return n >= 1 && n <= 255 ? n : 256; };
function dimStyleFromRecord(r) {
  const s = {};
  const num = (c, k, ok = (x) => isFinite(x)) => { const v = gv(r, c); if (v !== undefined) { const n = parseFloat(v); if (ok(n)) s[k] = n; } };
  num(40, 'dimscale', (x) => x > 0); num(41, 'arrow', (x) => x >= 0); num(42, 'gap', (x) => x >= 0); num(43, 'dli', (x) => x >= 0);
  num(44, 'ext', (x) => x >= 0); num(140, 'textH', (x) => x > 0); num(147, 'dimgap', (x) => isFinite(x)); num(144, 'lfac', (x) => isFinite(x) && x !== 0);
  num(271, 'dec', (x) => x >= 0 && x <= 8); num(179, 'adec', (x) => x >= 0 && x <= 8); num(78, 'zin', (x) => x >= 0 && x <= 15);
  if (s.dimgap != null) s.dimgap = Math.abs(s.dimgap);
  if (gv(r, 73) !== undefined) s.dimtih = gn(r, 73) === 1;
  if (gv(r, 74) !== undefined) s.dimtoh = gn(r, 74) === 1;
  if (gv(r, 77) !== undefined) s.textPos = gn(r, 77) === 0 ? 'centered' : 'above';
  if (gv(r, 176) !== undefined) s.dimColor = colIn(gv(r, 176));
  if (gv(r, 177) !== undefined) s.extColor = colIn(gv(r, 177));
  if (gv(r, 178) !== undefined) s.textColor = colIn(gv(r, 178));
  const post = gv(r, 3);
  if (post) { const v = decodeText(post), i = v.indexOf('<>'); if (i >= 0) { s.prefix = v.slice(0, i); s.suffix = v.slice(i + 2); } else s.suffix = v; }
  const un = gv(r, 277) !== undefined ? gn(r, 277) : gv(r, 270) !== undefined ? gn(r, 270) : null;
  if (un != null && DXF_UNITS[un]) s.unit = DXF_UNITS[un];
  if (gn(r, 170, 0) === 1) { s.dimalt = true; if (gn(r, 143, 0) > 0) s.altf = gn(r, 143); if (gv(r, 171) !== undefined) s.altd = gn(r, 171); if (gv(r, 4)) s.apost = decodeText(gv(r, 4)); }
  if (gn(r, 142, 0) > 0) s.arrowType = 'tick';
  else if (gv(r, 5) !== undefined) s.arrowType = AN.arrowFromName(gv(r, 5)) || 'closed';
  for (const [c, v] of r.g) if (c === 999) {
    const m = /^2DCAD (\w+)=(.*)$/.exec(String(v).trim());
    if (!m) continue;
    const k = m[1], val = m[2];
    if (k === 'DEC' || k === 'ADEC' || k === 'ZIN') { const n = parseInt(val, 10); if (n >= 0 && n <= 15) s[k === 'DEC' ? 'dec' : k === 'ADEC' ? 'adec' : 'zin'] = n; }
    else if (k === 'UNIT' && AN.UNITS.includes(val)) s.unit = val;
    else if (k === 'ARROW' && AN.ARROWS.includes(val)) s.arrowType = val;
    else if (k === 'TXSTY' && val) s.txsty = val;
  }
  const res = { style: s };
  if (gv(r, 340) !== undefined) res.txh = String(gv(r, 340)).toUpperCase();
  if (gv(r, 342) !== undefined) res.blkh = String(gv(r, 342)).toUpperCase();
  return res;
}

export function parseDXF(text) {
  const recs = records(tokenize(String(text)));
  const doc = { version: 1, layers: [], current: '0', blocks: {}, ents: [], dimStyle: { ...DEFAULT_DIMSTYLE } };
  const ctx = { insertNames: new Set(), dimBlocks: new Set(), hatchBlocks: new Set() };
  const handles = { style: {}, block: {} }, dsRefs = [];
  doc.linetypes = { Continuous: { ...DEFAULT_LINETYPES.Continuous, pattern: [] } };
  const layerMap = new Map();
  const layerByHandle = {}, paperBlocks = {}, layoutObjs = [], paperEntsTop = [], dictNames = new Map(), groupRecs = [];
  const modelCarry = [], paperCarry = {}, paperCarryTop = [], imageDefs = new Map(), mlsByHandle = {}, tableStyles = new Map();
  let plimmin = null;
  let section = null, table = null;
  let clayer = null;
  for (let i = 0; i < recs.length;) {
    const r = recs[i];
    if (r.type === 'SECTION') {
      section = (gv(r, 2, '') || '').toUpperCase();
      if (section === 'HEADER') {
        for (let k = 0; k < r.g.length; k++) {
          if (r.g[k][0] === 9 && r.g[k][1] === '$CLAYER' && r.g[k + 1]) clayer = r.g[k + 1][1];
          if (r.g[k][0] !== 9 || !r.g[k + 1]) continue;
          const vname = r.g[k][1], val = r.g[k + 1][1], nv = parseFloat(val);
          if (vname === '$PLIMMIN') { const x = parseFloat(val), y = r.g[k + 2] && r.g[k + 2][0] === 20 ? parseFloat(r.g[k + 2][1]) : 0; if (isFinite(x) && isFinite(y)) plimmin = [x, y]; }
          if (vname === '$LTSCALE' && nv > 0) doc.ltscale = nv;
          else if (vname === '$CELTSCALE' && nv > 0 && nv !== 1) doc.celtscale = nv;
          else if (vname === '$CELTYPE') { const lt = ltypeOf(val); if (lt && lt !== 'Continuous') doc.celtype = lt; }
          else if (vname === '$CELWEIGHT' && isFinite(nv) && nv !== -1) doc.celweight = Math.round(nv);
          else if (vname === '$LWDISPLAY' && nv) doc.lwdisplay = true;
          else if (vname === '$TEXTSTYLE' && val) doc.ctextstyle = styleIn(val);
          else if (vname === '$DIMSTYLE' && val) doc.cdimstyle = styleIn(val);
        }
        for (const [c, v] of r.g) if (c === 999) { // our own notes for values R12 cannot hold
          const m = /^2DCAD (CELWEIGHT|CELTSCALE|LWDISPLAY)=(-?[\d.]+)$/.exec(String(v).trim());
          if (!m) continue;
          const n = parseFloat(m[2]);
          if (m[1] === 'CELWEIGHT' && n !== -1) doc.celweight = Math.round(n);
          if (m[1] === 'CELTSCALE' && n > 0 && n !== 1) doc.celtscale = n;
          if (m[1] === 'LWDISPLAY' && n) doc.lwdisplay = true;
        }
      }
      i++; continue;
    }
    if (r.type === 'ENDSEC') { section = null; table = null; i++; continue; }
    if (r.type === 'EOF') break;
    if (section === 'CLASSES' && r.type === 'CLASS') {
      const n = String(gv(r, 1, '') || '').toUpperCase();
      if (n) (ctx.classes || (ctx.classes = new Map())).set(n, [n, String(gv(r, 2, '') || ''), String(gv(r, 3, '') || ''), gn(r, 90, 0), gn(r, 281, 0)]);
      i++; continue;
    }
    if (section === 'TABLES') {
      if (r.type === 'TABLE') table = (gv(r, 2, '') || '').toUpperCase();
      else if (r.type === 'ENDTAB') table = null;
      else if (r.type === 'LTYPE' && table === 'LTYPE') {
        const name = decodeText(gv(r, 2, '') || '');
        const u = name.toUpperCase();
        if (name && u !== 'BYLAYER' && u !== 'BYBLOCK' && u !== 'CONTINUOUS') {
          const pattern = gall(r, 49).map(Number).filter(isFinite);
          doc.linetypes[name] = { desc: decodeText(gv(r, 3, '') || ''), pattern };
          if (gall(r, 74).some((v) => parseInt(v, 10) > 0)) doc.linetypes[name].complex = true; // shapes/text are drawn as plain dashes
        }
      }
      else if (r.type === 'STYLE' && table === 'STYLE') {
        const raw = gv(r, 2, '') || '';
        if (raw && !(gn(r, 70) & 1)) {
          const name = styleIn(raw);
          const file = gv(r, 3, '') || '';
          let fam;
          const gi = r.g.findIndex((q) => q[0] === 1001 && String(q[1]).toUpperCase() === 'ACAD');
          if (gi >= 0 && r.g[gi + 1] && r.g[gi + 1][0] === 1000) fam = r.g[gi + 1][1];
          const st = { font: fontFromFile(fam || file), height: Math.max(0, gn(r, 40, 0)), width: gn(r, 41, 1) > 0 ? gn(r, 41, 1) : 1, oblique: gn(r, 50, 0) * D2R };
          if (file) st.file = file;
          (doc.textStyles || (doc.textStyles = {}))[name] = st;
          if (gv(r, 5) !== undefined) handles.style[String(gv(r, 5)).toUpperCase()] = name;
        }
      }
      else if (r.type === 'BLOCK_RECORD' && table === 'BLOCK_RECORD') {
        if (gv(r, 5) !== undefined) handles.block[String(gv(r, 5)).toUpperCase()] = gv(r, 2, '');
      }
      else if (r.type === 'DIMSTYLE' && table === 'DIMSTYLE') {
        const raw = gv(r, 2, '') || '';
        if (raw) { const res = dimStyleFromRecord(r); (doc.dimStyles || (doc.dimStyles = {}))[styleIn(raw)] = res.style; dsRefs.push(res); }
      }
      else if (r.type === 'LAYER' && table === 'LAYER') {
        const name = decodeText(gv(r, 2, '0') || '0');
        const c = parseInt(gv(r, 62, '7'), 10) || 7;
        const flags = gn(r, 70);
        const tc = gv(r, 420);
        const col = tc !== undefined && isFinite(parseInt(tc, 10)) ? trueColorToAci(parseInt(tc, 10)) : Math.min(255, Math.max(1, Math.abs(c)));
        const L = { name, color: col, visible: c >= 0, locked: !!(flags & 4) };
        if (tc !== undefined && isFinite(parseInt(tc, 10))) L.tc = parseInt(tc, 10) & 0xffffff;
        if (flags & 1) L.frozen = true;
        let lw = gn(r, 370, -3);
        if (gv(r, 290) !== undefined && gn(r, 290, 1) === 0 && name.toUpperCase() !== 'DEFPOINTS') L.plot = false;
        const xt = xdataOf(r, 'AcCmTransparency'), xt1 = xt && xt.find((q) => q[0] === 1071);
        if (xt1) { const t = transpFromDxf(xt1[1]); if (t > 0) L.transp = t; }
        const xs = xdataOf(r, 'AcAecLayerStandard'), xs1 = xs && xs.filter((q) => q[0] === 1000);
        if (xs1 && xs1.length >= 2 && xs1[1][1]) L.desc = decodeText(xs1[1][1]);
        for (const [cc, vv] of r.g) if (cc === 999) { // our own notes for values R12 cannot hold
          const sv = String(vv).trim();
          let m = /^2DCAD LW=(-?\d+)$/.exec(sv); if (m) { lw = parseInt(m[1], 10); continue; }
          m = /^2DCAD PLOT=0$/.exec(sv); if (m) { L.plot = false; continue; }
          m = /^2DCAD TRANSP=(\d+)$/.exec(sv); if (m) { const t = Math.min(90, parseInt(m[1], 10)); if (t > 0) L.transp = t; continue; }
          m = /^2DCAD DESC=(.*)$/.exec(sv); if (m && m[1]) L.desc = decodeText(m[1]);
        }
        if (lw >= 0) { L.lineweight = lw / 100; L.lw = lw; }
        const llt = ltypeOf(gv(r, 6));
        if (llt && llt !== 'Continuous' && llt !== 'ByBlock') L.ltype = llt;
        if (gv(r, 5) !== undefined) layerByHandle[String(gv(r, 5)).toUpperCase()] = name;
        if (!layerMap.has(name)) { layerMap.set(name, L); doc.layers.push(L); }
      }
      i++; continue;
    }
    if (section === 'BLOCKS' && r.type === 'BLOCK') {
      const name = gv(r, 2, '') || gv(r, 3, '');
      const flags = gn(r, 70);
      const run = convertRun(recs, i + 1, recs.length, ctx, true);
      i = run.next;
      if (i < recs.length && recs[i].type === 'ENDBLK') i++;
      const lname = name.toLowerCase();
      if (lname.startsWith('*paper_space') || lname.startsWith('$paper_space')) { paperBlocks[lname] = run.ents; if (run.carry.length) paperCarry[lname] = run.carry; continue; }
      if (lname.startsWith('*model_space') || lname.startsWith('$model_space')) { if (run.carry.length) modelCarry.push(...run.carry); continue; }
      if (!name) continue;
      doc.blocks[name] = { base: [gn(r, 10), gn(r, 20)], ents: (flags & 4) ? [] : run.ents };
      if (run.carry.length && !(flags & 4)) doc.blocks[name].carry = run.carry;
      if (flags & 4) doc.blocks[name].xref = { path: decodeText(gv(r, 1, '') || ''), loaded: false }; // listed for Reload
      continue;
    }
    if (section === 'ENTITIES') {
      const run = convertRun(recs, i, recs.length, ctx, false);
      for (const e of run.ents) (e._paper || e.type === '_viewport' ? paperEntsTop : doc.ents).push(e);
      for (const c of run.carry) (gn({ g: c.g }, 67, 0) === 1 ? paperCarryTop : modelCarry).push(c);
      i = run.next === i ? i + 1 : run.next;
      continue;
    }
    if (section === 'OBJECTS' && r.type === 'DICTIONARY') {
      let name = null;
      for (const [cc, vv] of r.g) { if (cc === 3) name = decodeText(String(vv)); else if ((cc === 350 || cc === 360) && name != null) { dictNames.set(String(vv).toUpperCase(), name); name = null; } }
    }
    if (section === 'OBJECTS' && r.type === 'IMAGEDEF') imageDefs.set(String(gv(r, 5, '')).toUpperCase(), { file: decodeText(gv(r, 1, '') || ''), pw: gn(r, 10, 0), ph: gn(r, 20, 0) });
    if (section === 'OBJECTS' && r.type === 'MLINESTYLE') { const m = mlStyleFromRecord(r); if (m) { (doc.mlstyles || (doc.mlstyles = {}))[m.name] = m.style; mlsByHandle[String(gv(r, 5, '')).toUpperCase()] = m.name; } }
    if (section === 'OBJECTS' && r.type === 'TABLESTYLE') { const t = tableStyleFromRecord(r); if (t) tableStyles.set(String(gv(r, 5, '')).toUpperCase(), t); }
    if (section === 'OBJECTS' && r.type === 'GROUP') {
      groupRecs.push({ h: String(gv(r, 5, '')).toUpperCase(), desc: decodeText(gv(r, 300, '') || ''), unnamed: gn(r, 70, 0) === 1, sel: gn(r, 71, 1) !== 0, members: gall(r, 340).map((v) => String(v).toUpperCase()) });
    }
    if (section === 'OBJECTS' && r.type === 'LAYOUT') {
      const k = r.g.findIndex((q) => q[0] === 100 && q[1] === 'AcDbLayout');
      const sub = k >= 0 ? { g: r.g.slice(k) } : r;
      const name = decodeText(gv(sub, 1, '') || '');
      if (name && name.toLowerCase() !== 'model') {
        const m = [gn(r, 40, NaN), gn(r, 41, NaN), gn(r, 42, NaN), gn(r, 43, NaN)];
        layoutObjs.push({ name, tab: gn(sub, 71, 0), block: String(gv(sub, 330, '') || '').toUpperCase(), w: gn(r, 44, 0), h: gn(r, 45, 0), rot: gn(r, 73, 0),
          limmin: [gn(sub, 10, 0), gn(sub, 20, 0)], margins: m.every(isFinite) ? { l: m[0], b: m[1], r: m[2], t: m[3] } : null });
      }
    }
    i++;
  }
  // paper space: LAYOUT objects (R2000+) name the block each layout's entities live in; R12 has one paper space
  try {
    const layouts = [];
    if (layoutObjs.length) {
      layoutObjs.sort((a, b) => a.tab - b.tab);
      for (const lo of layoutObjs) {
        const bn = String(handles.block[lo.block] || '').toLowerCase();
        const active = bn === '*paper_space' || (!bn && !layouts.length);
        const ents = active ? [...(paperBlocks['*paper_space'] || []), ...paperEntsTop] : (paperBlocks[bn] || []);
        const L = layoutFromDxf(lo.name, ents, { ...lo, inactive: !active }, layerByHandle);
        const cc = active ? [...(paperCarry['*paper_space'] || []), ...paperCarryTop] : (paperCarry[bn] || []);
        if (cc.length) L.carry = cc;
        layouts.push(L);
      }
    } else if (paperEntsTop.length || Object.values(paperBlocks).some((l) => l.length)) {
      const L = layoutFromDxf('Layout1', [...(paperBlocks['*paper_space'] || []), ...paperEntsTop], plimmin ? { limmin: plimmin } : null, layerByHandle);
      const cc = [...(paperCarry['*paper_space'] || []), ...paperCarryTop];
      if (cc.length) L.carry = cc;
      layouts.push(L);
    }
    if (layouts.length) {
      const names = new Set();
      for (const L of layouts) { let n = L.name || 'Layout'; while (names.has(n.toLowerCase())) n += '_'; L.name = n; names.add(n.toLowerCase()); delete L._size; }
      doc.layouts = layouts;
      for (const L of layouts) for (const e of L.ents) { if (e.layer && !layerMap.has(e.layer)) { const Ly = { name: e.layer, color: 7, visible: true, locked: false }; layerMap.set(e.layer, Ly); doc.layers.push(Ly); } }
    }
  } catch (_) { delete doc.layouts; } // unreadable paper space: model only
  // DIMENSION inserts: place the anonymous block so it shows at its defined coordinates
  const fix = list => {
    for (let k = list.length - 1; k >= 0; k--) {
      const e = list[k];
      if (e.type !== 'insert') continue;
      const b = doc.blocks[e.block];
      if (!b) { list.splice(k, 1); continue; }
      if (e._dim) { e.x += b.base[0]; e.y += b.base[1]; delete e._dim; }
    }
  };
  fix(doc.ents);
  for (const L of doc.layouts || []) fix(L.ents);
  for (const b of Object.values(doc.blocks)) fix(b.ents);
  // anonymous blocks that only drew dimensions we now hold as real dims are no longer needed
  for (const n of ctx.dimBlocks) if (!ctx.insertNames.has(n)) delete doc.blocks[n];
  for (const n of ctx.hatchBlocks) if (!ctx.insertNames.has(n)) delete doc.blocks[n];
  // linetype names used by entities/layers: match the table's spelling
  const fixLt = (o) => { if (o.ltype && o.ltype !== 'ByBlock' && o.ltype !== 'Continuous') { const f = findLinetype(doc, o.ltype); if (f) o.ltype = f[0]; } };
  doc.ents.forEach(fixLt); doc.layers.forEach(fixLt);
  for (const L of doc.layouts || []) L.ents.forEach(fixLt);
  for (const b of Object.values(doc.blocks)) b.ents.forEach(fixLt);
  // ensure every referenced layer exists, layer '0' first
  if (!layerMap.has('0')) { const L = { name: '0', color: 7, visible: true, locked: false }; layerMap.set('0', L); doc.layers.unshift(L); }
  const addLayer = name => { if (!layerMap.has(name)) { const L = { name, color: 7, visible: true, locked: false }; layerMap.set(name, L); doc.layers.push(L); } };
  doc.ents.forEach(e => addLayer(e.layer));
  for (const b of Object.values(doc.blocks)) b.ents.forEach(e => addLayer(e.layer));
  if (clayer && layerMap.has(clayer)) doc.current = clayer;
  // dimension styles: text style / arrowhead block given by handle (R2000+)
  for (const ref of dsRefs) {
    if (ref.txh && handles.style[ref.txh]) ref.style.txsty = handles.style[ref.txh];
    if (ref.blkh && handles.block[ref.blkh] !== undefined && !ref.style.arrowType) ref.style.arrowType = AN.arrowFromName(handles.block[ref.blkh]) || 'closed';
    if (ref.blkh === undefined && !ref.style.arrowType) delete ref.style.arrowType;
  }
  for (const st of Object.values(doc.dimStyles || {})) if (!st.arrowType) delete st.arrowType;
  // text: keep width factor / oblique only where they differ from the style; leaders take their dimension style's arrow size
  const tidy = (list) => list.forEach((e) => {
    const tidyText = (t) => {
      const ts = AN.textStyleOf(doc, t.style);
      if (Math.abs((t.width ?? 1) - ts.width) < 1e-9) delete t.width;
      if (Math.abs((t.oblique ?? 0) - (ts.oblique || 0)) < 1e-9) delete t.oblique;
    };
    if (e.type === 'text' || e.type === 'attdef') tidyText(e);
    else if (e.type === 'insert' && Array.isArray(e.attribs)) e.attribs.forEach(tidyText);
    else if (e.type === 'mleader' && e._ldr) {
      const ds = AN.dimScaled(AN.dimStyleOf(doc, { style: e._ldr }));
      e.arrow = ds.arrow; e.h = ds.textH; delete e._ldr;
    }
  });
  tidy(doc.ents);
  if (groupRecs.length) { // GROUP objects (R2000+): members by handle
    const byH = new Map(); for (const e of doc.ents) { const hh = HANDLE.get(e); if (hh) byH.set(hh, e.id); }
    const gs = [];
    for (const g of groupRecs) {
      const ids = g.members.map((m) => byH.get(m)).filter(Boolean);
      if (!ids.length) continue;
      let name = dictNames.get(g.h) || '';
      if (!name || gs.some((x) => x.name === name)) name = `*A${gs.length + 1}`;
      gs.push({ name, ids, ...(g.desc ? { desc: g.desc } : {}), ...(g.unnamed || name.startsWith('*') ? { unnamed: true } : {}), ...(g.sel ? {} : { off: true }) });
    }
    if (gs.length) doc.groups = gs;
  }
  for (const L of doc.layouts || []) tidy(L.ents);
  for (const b of Object.values(doc.blocks)) tidy(b.ents);
  if (doc.textStyles && !AN.findKey(doc.textStyles, AN.STD)) doc.textStyles = { [AN.STD]: { ...AN.TEXTSTYLE_DEFAULT }, ...doc.textStyles };
  if (modelCarry.length) doc.carry = modelCarry;
  // pictures: the file each IMAGEDEF names (the app loads it from beside the drawing)
  for (const e of ctx.images || []) {
    const d = imageDefs.get(e._def); delete e._def;
    if (d && d.file) { e.file = d.file; e.name = d.file.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '') || 'image'; }
    if (d && !(e.pw > 0) && d.pw > 0) { e.pw = d.pw; e.ph = d.ph; }
  }
  if (Object.keys(mlsByHandle).length) for (const e of ctx.mlines || []) { if (e._mls && mlsByHandle[e._mls] && !e.style && mlsByHandle[e._mls].toUpperCase() !== 'STANDARD') e.style = mlsByHandle[e._mls]; delete e._mls; }
  else for (const e of ctx.mlines || []) delete e._mls;
  for (const e of ctx.tables || []) { const ts = e._ts && tableStyles.get(e._ts); delete e._ts; if (ts && ts.name && ts.name.toUpperCase() !== 'STANDARD') e.style = ts.name; }
  if (ctx.dropped) doc.dropped = ctx.dropped; // { TYPE: n } objects that were not read and could not be kept
  if (ctx.kept) doc.kept = ctx.kept; // { TYPE: n } objects not shown but carried through to the next save (DXF 2000+ / DWG)
  return doc;
}

// ---------------------------------------------------------------- writing

function num(n) {
  if (!isFinite(n)) n = 0;
  n = Number(n);
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return `${n}.0`; // fast path (also turns -0 into 0.0)
  let s = n.toFixed(9);
  if (s.indexOf('.') >= 0) { let e = s.length; while (s.charCodeAt(e - 1) === 48) e--; if (s.charCodeAt(e - 1) === 46) e--; s = s.slice(0, e); }
  if (s === '-0') s = '0';
  if (s.indexOf('.') < 0) s += '.0';
  return s;
}

function encText(s) {
  let o = '';
  for (const ch of String(s).replace(/[\r\n]+/g, ' ')) {
    const c = ch.codePointAt(0);
    if (c < 32) continue;
    if (c > 126) {
      if (c === 0xb0) o += '%%d'; else if (c === 0xb1) o += '%%p'; else if (c === 0xd8 || c === 0x2300) o += '%%c';
      else if (c <= 0xffff) o += '\\U+' + c.toString(16).toUpperCase().padStart(4, '0');
      else o += '?';
    } else o += ch;
  }
  return o;
}

function sanitizeName(name, keepStar) {
  let s = String(name == null ? '' : name).replace(/\|/g, '$0$');
  let star = '';
  if (keepStar && s.startsWith('*')) { star = '*'; s = s.slice(1); }
  s = s.replace(/[^A-Za-z0-9_$\-]/g, '_').slice(0, 31 - star.length);
  if (!s) s = '_';
  return star + s;
}

// Deterministic name mapping for R12 (letters, digits, $ - _ ; max 31 chars; case-insensitive uniqueness).
// The same source name always maps to the same output name within one file, so INSERTs match their BLOCKs.
function makeNamer(keepStar) {
  const map = new Map(), used = new Set();
  const fn = name => {
    if (map.has(name)) return map.get(name);
    let base = sanitizeName(name, keepStar), s = base, k = 1;
    while (used.has(s.toUpperCase())) s = base.slice(0, 26) + '_' + (k++);
    used.add(s.toUpperCase()); map.set(name, s);
    return s;
  };
  fn.used = used; fn.map = map;
  return fn;
}

const dimIsHorizontal = (e) => dimHoriz(e);
// attribute tags hold no spaces
const attTag = (t) => encText(String(t == null || t === '' ? 'TAG' : t).replace(/\s+/g, '_'));

// DXF definition points for a 2DCAD dim (see DXF reference, DIMENSION group codes).
function dimDefPoints(e, g) {
  const p1 = e.p1, p2 = e.p2, p3 = e.p3 || e.p2;
  const out = { type: 0, d10: null, d13: null, d14: null, d15: null, d11: null, angle: null };
  if (e.kind === 'angular') {
    out.type = 5; out.angular = true;
    out.d10 = p3.slice(); out.d13 = p1.slice(); out.d14 = p2.slice(); out.d15 = (e.c || p1).slice();
    const t = g && g.text;
    out.d11 = t ? [t.x, t.y] : p3.slice();
    return out;
  }
  const tpt = () => { const t = g && g.text; return t ? [t.x, t.y] : p3.slice(); };
  if (e.kind === 'ordinate') {
    out.type = 6 | (e.axis === 'y' ? 0 : 64);
    out.d10 = (e.org || [0, 0]).slice(); out.d13 = p1.slice(); out.d14 = p2.slice(); out.d11 = tpt();
    return out;
  }
  if (e.kind === 'arclen') {
    out.type = 5; out.ent = 'ARC_DIMENSION';
    const c = e.c || p1, r = e.r ?? Math.hypot(p1[0] - c[0], p1[1] - c[1]);
    const a1 = e.a1 ?? 0, a2 = e.a2 ?? Math.PI / 2;
    out.d10 = p3.slice(); out.d13 = [c[0] + r * Math.cos(a1), c[1] + r * Math.sin(a1)]; out.d14 = [c[0] + r * Math.cos(a2), c[1] + r * Math.sin(a2)];
    out.d15 = c.slice(); out.a1 = a1; out.a2 = a2; out.d11 = tpt();
    return out;
  }
  if (e.kind === 'jogged') {
    out.type = 9; out.ent = 'LARGE_RADIAL_DIMENSION';
    const c = e.c || p1, o = e.p1 || c, L = Math.hypot(p2[0] - c[0], p2[1] - c[1]) || 1, u = [(p2[0] - c[0]) / L, (p2[1] - c[1]) / L];
    const t1 = (o[0] - c[0]) * u[0] + (o[1] - c[1]) * u[1];
    out.d10 = c.slice(); out.d13 = o.slice(); out.d14 = e.pj ? e.pj.slice() : [c[0] + u[0] * (t1 + L) / 2, c[1] + u[1] * (t1 + L) / 2];
    out.d15 = p2.slice(); out.d11 = tpt(); out.jog = e.jogAngle ?? Math.PI / 4;
    return out;
  }
  if (e.kind === 'radius' || e.kind === 'diameter') {
    out.type = e.kind === 'radius' ? 4 : 3;
    out.d10 = e.kind === 'radius' ? p1.slice() : [2 * p1[0] - p2[0], 2 * p1[1] - p2[1]];
    out.d15 = p2.slice(); out.d11 = p3.slice();
    return out;
  }
  out.d13 = p1.slice(); out.d14 = p2.slice();
  if (e.kind === 'aligned') {
    out.type = 1;
    const L = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) || 1;
    const n = [-(p2[1] - p1[1]) / L, (p2[0] - p1[0]) / L];
    const off = (p3[0] - p1[0]) * n[0] + (p3[1] - p1[1]) * n[1];
    out.d10 = [p2[0] + n[0] * off, p2[1] + n[1] * off];
  } else if (dimIsHorizontal(e)) { out.angle = 0; out.d10 = [p2[0], p3[1]]; }
  else { out.angle = 90; out.d10 = [p3[0], p2[1]]; }
  const t = g && g.text;
  if (t) { const h = (t.h || 2.5) / 2, r = t.rot || 0; out.d11 = [t.x - Math.sin(r) * h, t.y + Math.cos(r) * h]; }
  else out.d11 = out.d10.slice();
  return out;
}

function fontFile(st) {
  if (st.file) return st.file;
  const f = String(st.font || 'sans');
  const k = f.toLowerCase();
  if (k === 'sans') return 'txt';
  if (k === 'serif') return 'romanc';
  if (k === 'mono') return 'monotxt';
  if (SF.strokeKind(k)) return /\.shx$/i.test(f) ? f : `${k === 'stroke' || k === '2dcad-stroke' ? 'simplex' : k}.shx`;
  return /\.(shx|ttf|otf|ttc)$/i.test(f) ? f : f + '.ttf';
}

const normDeg = r => { let d = r * R2D % 360; if (d < 0) d += 360; return d; };

// One VIEWPORT for the sheet itself (id 1, carrying our layout settings) and one per layout viewport.
function writeViewports(w, lay, layerName, num) {
  const [PW, PH] = paperDims(lay.paper);
  const mview = (cx, cy, vh, frozen) => {
    w(1001, 'ACAD'); w(1000, 'MVIEW'); w(1002, '{'); w(1070, 16);
    w(1010, num(0)); w(1020, num(0)); w(1030, num(0)); // view target
    w(1010, num(0)); w(1020, num(0)); w(1030, num(1)); // view direction
    w(1040, num(0)); w(1040, num(vh)); w(1040, num(cx)); w(1040, num(cy)); w(1040, num(50)); w(1040, num(0)); w(1040, num(0));
    w(1070, 0); w(1070, 100); w(1070, 1); w(1070, 3); w(1070, 0); w(1070, 0); w(1070, 0); w(1070, 0);
    w(1040, num(0)); w(1040, num(0)); w(1040, num(0)); w(1040, num(10)); w(1040, num(10)); w(1040, num(10)); w(1040, num(10));
    w(1070, 0);
    w(1002, '{'); for (const n of frozen || []) w(1003, layerName(n)); w(1002, '}');
    w(1002, '}');
  };
  w(0, 'VIEWPORT'); w(8, '0'); w(67, 1);
  w(10, num(PW / 2)); w(20, num(PH / 2)); w(30, num(0)); w(40, num(PW)); w(41, num(PH)); w(68, 1); w(69, 1);
  mview(PW / 2, PH / 2, PH, []);
  const m = marginsOf(lay.paper);
  w(1001, '2DCAD'); w(1000, 'LAYOUT'); w(1000, `|${lay.name}|`); w(1000, lay.paper.size); w(1070, lay.paper.landscape ? 1 : 0);
  for (const v of [m.l, m.b, m.r, m.t]) w(1040, num(v));
  (lay.viewports || []).forEach((vp, i) => {
    const id = i + 2;
    w(0, 'VIEWPORT'); w(8, layerName(vp.layer || '0')); w(67, 1);
    w(10, num(vp.x + vp.w / 2)); w(20, num(vp.y + vp.h / 2)); w(30, num(0)); w(40, num(vp.w)); w(41, num(vp.h));
    w(68, vp.on === false ? 0 : id); w(69, id);
    mview(vp.cx, vp.cy, vp.h / (vp.scale > 0 ? vp.scale : 1), vp.frozenLayers);
    w(1001, '2DCAD'); w(1000, 'VPID'); w(1000, String(vp.id)); if (vp.locked) { w(1000, 'LOCK'); w(1070, 1); }
  });
}

// ---------------------------------------------------------------- R2000 (AC1015) writer
// A full R2000 drawing: handles, owners and subclass markers, all nine tables, BLOCK_RECORDs, the
// dictionaries and LAYOUT objects, with LWPOLYLINE, native HATCH and MTEXT, true DIMENSIONs (each with
// its drawn *D block), lineweights (370) and per-object linetype scale (48). Multileaders, which R2000
// lacks, are drawn into a *U block as in R12. This is the flavour the DWG converter is fed.

function sanitizeName2000(name, keepStar) {
  let s = String(name == null ? '' : name).replace(/\|/g, '$0$');
  let star = '';
  if (keepStar && s.startsWith('*')) { star = '*'; s = s.slice(1); }
  s = s.replace(/[<>\/\\":;?*|,=`\u0000-\u001f]/g, '_').trim().slice(0, 255 - star.length);
  if (!s) s = '_';
  return star + s;
}
function makeNamer2000(keepStar) {
  const map = new Map(), used = new Set();
  const fn = name => {
    if (map.has(name)) return map.get(name);
    let base = sanitizeName2000(name, keepStar), s = base, k = 1;
    while (used.has(s.toUpperCase())) s = base.slice(0, 240) + '_' + (k++);
    used.add(s.toUpperCase()); map.set(name, s);
    return s;
  };
  fn.used = used; fn.map = map;
  return fn;
}
const LUNIT_OUT = { scientific: 1, decimal: 2, engineering: 3, architectural: 4, fractional: 5 };

/**
 * Objects the DXF writers have no entity for, turned into ones they do: tables become an anonymous *T block
 * of lines and text inserted at 0,0; construction lines (R12 only) become lines cut to the drawing extents.
 */
function lowerForDXF(doc, r2000, keep = null) {
  const lists = [doc.ents || [], ...(doc.layouts || []).map((l) => (l && l.ents) || []), ...Object.values(doc.blocks || {}).map((b) => b.ents || [])];
  // keep: the object types (and 'dim:<kind>') the target writes as themselves
  const K = keep || new Set();
  const LOW9 = new Set(['mline', 'region', 'wipeout', 'image'].filter((t) => !K.has(t))), DIM9 = new Set(['ordinate', 'arclen', 'jogged'].filter((k) => !K.has('dim:' + k)));
  const lowTable = !K.has('table');
  if (!lists.some((l) => l.some((e) => e && ((lowTable && e.type === 'table') || LOW9.has(e.type) || (e.type === 'dim' && DIM9.has(e.kind)) || (!r2000 && (e.type === 'xline' || e.type === 'ray')))))) return doc;
  const blocks = { ...(doc.blocks || {}) };
  let t = 1;
  let ext = null;
  const extOf = () => {
    if (ext) return ext;
    let b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const e of doc.ents || []) { if (!e || e.type === 'xline' || e.type === 'ray') continue; try { const q = bbox(e, doc); if (q.every(isFinite)) b = [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[2]), Math.max(b[3], q[3])]; } catch (_) { /* skip */ } }
    if (!isFinite(b[0])) b = [-100, -100, 100, 100];
    const m = Math.max(b[2] - b[0], b[3] - b[1], 10) * 0.1;
    return (ext = [b[0] - m, b[1] - m, b[2] + m, b[3] + m]);
  };
  const low = (list) => list.map((e) => {
    if (!e) return e;
    // round 9 objects R12 / R2000 have no plain entity for: kept as an anonymous block of what they draw
    // (multilines → polylines, regions → lines, wipeout / image → their frame, the newer dimensions → exploded)
    if (LOW9.has(e.type) || (e.type === 'dim' && DIM9.has(e.kind)) || (lowTable && e.type === 'table')) {
      while (blocks['*T' + t]) t++;
      const name = '*T' + t++;
      let kids = [];
      try {
        if (e.type === 'table' || e.type === 'mline') kids = proxyEnts(e, doc);
        else if (e.type === 'wipeout') kids = [{ type: 'polyline', pts: e.pts, closed: true }];
        else if (e.type === 'image') kids = [{ type: 'polyline', pts: R9.imageOutline(e), closed: true }];
        else kids = gExplode(e, doc);
      } catch (_) { kids = []; }
      blocks[name] = { base: [0, 0], ents: kids.map((k) => ({ ...k, layer: '0', color: 0 })) };
      const o = { id: e.id, type: 'insert', block: name, x: 0, y: 0, sx: 1, sy: 1, rot: 0, layer: e.layer, color: e.color };
      for (const k of ['ltype', 'lw', 'ltscale', 'transp']) if (e[k] != null) o[k] = e[k];
      return o;
    }
    if (!r2000 && (e.type === 'xline' || e.type === 'ray')) {
      const l = clipXline(e, extOf()) || [e.x, e.y, e.x + (e.dx ?? 1), e.y + (e.dy ?? 0)];
      const o = { ...e, type: 'line', x1: l[0], y1: l[1], x2: l[2], y2: l[3] }; delete o.x; delete o.y; delete o.dx; delete o.dy; return o;
    }
    return e;
  });
  const out = { ...doc, ents: low(doc.ents || []) };
  if (doc.layouts) out.layouts = doc.layouts.map((l) => (l && l.ents ? { ...l, ents: low(l.ents) } : l));
  for (const [n, b] of Object.entries(blocks)) if (!n.startsWith('*T') || doc.blocks && doc.blocks[n]) blocks[n] = { ...b, ents: low(b.ents || []) };
  out.blocks = blocks;
  return out;
}

/**
 * opts.ver: 'R2000' (AC1015, default) or 'R2018' (AC1032). opts.dwg: the text goes to the DWG converter, which takes the
 * newer dimensions in any DXF version. Pictures, wipeouts, multilines and ordinate dimensions are written as themselves
 * in both; arc length and jogged dimensions where the target holds them; objects read but not shown (doc.carry,
 * layout.carry, block.carry) are written back as they were read, with new handles.
 */
/**
 * A closed cubic B-spline through the fit points of a closed spline (uniform, periodic: the first three control points
 * repeat at the end), for the SPLINE entity, which needs control points.
 */
function periodicFromFit(sp) {
  const F = sp.fit.map((q) => [q[0], q[1]]);
  if (F.length > 3 && Math.hypot(F[0][0] - F[F.length - 1][0], F[0][1] - F[F.length - 1][1]) < 1e-12) F.pop();
  const m = F.length;
  if (m < 3) return null;
  // (P[i-1] + 4 P[i] + P[i+1]) / 6 = F[i], cyclic: solved by Gauss-Seidel (the system is strongly diagonal)
  const P = F.map((q) => q.slice());
  for (let it = 0; it < 200; it++) {
    let d = 0;
    for (let i = 0; i < m; i++) {
      const a = P[(i + m - 1) % m], b = P[(i + 1) % m];
      const nx = (6 * F[i][0] - a[0] - b[0]) / 4, ny = (6 * F[i][1] - a[1] - b[1]) / 4;
      d = Math.max(d, Math.abs(nx - P[i][0]), Math.abs(ny - P[i][1]));
      P[i] = [nx, ny];
    }
    if (d < 1e-12 * (1 + Math.abs(F[0][0]) + Math.abs(F[0][1]))) break;
  }
  const ctrl = [...P, P[0], P[1], P[2]], knots = [];
  for (let k = 0; k < ctrl.length + 4; k++) knots.push(k);
  return { ctrl, knots, deg: 3, closed: true, flags: 3, fit: F, cv: false };
}

function writeDXF2000(doc, opts = {}) {
  const V18 = String(opts.ver || '').toUpperCase() === 'R2018';
  const keep = new Set(['image', 'wipeout', 'mline', 'dim:ordinate']);
  if (V18 || opts.dwg) { keep.add('dim:arclen'); keep.add('dim:jogged'); }
  if (V18 && !opts.dwg && TABLE_OUT) keep.add('table');
  doc = lowerForDXF(canonical(doc), true, keep);
  const layouts = Array.isArray(doc.layouts) ? doc.layouts.filter(Boolean) : [];
  let cur = [];
  // DXF 2000 is read in the file's code page (ANSI_1252): anything else goes in as \U+XXXX; DXF 2018 is UTF-8
  const ascii = (v) => (/[^\x00-\x7e]/.test(v) ? v.replace(/[^\x00-\x7e]/gu, (ch) => { const c = ch.codePointAt(0); return c <= 0xffff ? '\\U+' + c.toString(16).toUpperCase().padStart(4, '0') : '?'; }) : v);
  const w = V18 ? (c, v) => { cur.push(String(c).padStart(3, ' '), String(v)); } : (c, v) => { cur.push(String(c).padStart(3, ' '), ascii(String(v))); };
  let hseq = 0x20;
  const H = () => (hseq++).toString(16).toUpperCase();
  const layerName = makeNamer2000(false);
  const blockName = makeNamer2000(true);
  const allLists = [doc.ents || [], ...layouts.map(l => l.ents || []), ...Object.values(doc.blocks || {}).map(b => b.ents || [])];
  const eachEnt = fn => allLists.forEach(list => list.forEach(e => { if (e) fn(e); }));

  // layers
  const layers = (doc.layers || []).slice();
  const seen = new Set(layers.map(l => l.name));
  if (!seen.has('0')) { layers.unshift({ name: '0', color: 7, visible: true, locked: false }); seen.add('0'); }
  eachEnt(e => { for (const n of [e.layer || '0', ...(Array.isArray(e.attribs) ? e.attribs.map(a => a.layer).filter(Boolean) : [])]) if (!seen.has(n)) { seen.add(n); layers.push({ name: n, color: 7, visible: true, locked: false }); } });
  layouts.forEach(L => (L.viewports || []).forEach(v => { const n = v.layer || '0'; if (!seen.has(n)) { seen.add(n); layers.push({ name: n, color: 7, visible: true, locked: false }); } }));
  // objects carried through unread: their layers, applications and classes must be in the file too
  const carries = [doc.carry || [], ...layouts.map((L) => L.carry || []), ...Object.values(doc.blocks || {}).map((b) => (b && b.carry) || [])];
  const carryApps = new Set(), carryTs = new Set(), carryDs = new Set();
  const eachRaw = (fn) => carries.forEach((list) => list.forEach((rw) => { if (rw && rw.t && Array.isArray(rw.g)) { fn(rw); (rw.sub || []).forEach(fn); } }));
  eachRaw((rw) => {
    for (const [c, v] of rw.g) {
      if (c === 8) { const n = decodeText(v); if (n && !seen.has(n)) { seen.add(n); layers.push({ name: n, color: 7, visible: true, locked: false }); } }
      else if (c === 1001) carryApps.add(String(v));
      else if (c === 7) carryTs.add(styleIn(v));
      else if (c === 3 && /DIMENSION|TOLERANCE|LEADER/.test(rw.t)) carryDs.add(styleIn(v));
    }
  });
  const dimList = [];
  eachEnt(e => { if (e.type === 'dim' && e.p1 && e.p2) dimList.push(e); });
  if (dimList.length && !layers.some(l => String(l.name).toUpperCase() === 'DEFPOINTS')) layers.push({ name: 'Defpoints', color: 7, visible: true, locked: false, noplot: true });
  layerName('0');
  layers.forEach(l => layerName(l.name));
  const layerH = new Map(layers.map(l => [layerName(l.name).toUpperCase(), H()]));
  const defpts = layerName(layers.find(l => String(l.name).toUpperCase() === 'DEFPOINTS')?.name || 'Defpoints');

  // linetypes
  const ltName = makeNamer2000(false);
  ['ByBlock', 'ByLayer', 'Continuous'].forEach(ltName);
  const ltTable = doc.linetypes || DEFAULT_LINETYPES;
  const ltDefs = Object.entries(ltTable).filter(([n, d]) => !['CONTINUOUS', 'BYLAYER', 'BYBLOCK'].includes(n.toUpperCase()) && d && Array.isArray(d.pattern) && d.pattern.length);
  ltDefs.forEach(([n]) => ltName(n));
  const ltRef = lt => {
    if (!lt) return null;
    const u = String(lt).toUpperCase();
    if (u === 'BYLAYER') return null;
    if (u === 'BYBLOCK') return 'ByBlock';
    if (u === 'CONTINUOUS') return 'Continuous';
    const f = ltDefs.find(([n]) => n.toUpperCase() === u);
    return f ? ltName(f[0]) : 'Continuous';
  };

  // text and dimension styles
  const tsName = makeNamer2000(false);
  const tsOut = n => (!n || String(n).toUpperCase() === 'STANDARD' ? 'Standard' : tsName(n));
  tsName('Standard');
  const tsList = [AN.STD];
  const addTs = n => { if (n && !tsList.some(x => x.toUpperCase() === String(n).toUpperCase())) tsList.push(n); };
  Object.keys(doc.textStyles || {}).forEach(addTs);
  const dsName = makeNamer2000(false);
  const dsOut = n => (!n || String(n).toUpperCase() === 'STANDARD' ? 'Standard' : dsName(n));
  dsName('Standard');
  const dsList = [AN.STD];
  const addDs = n => { if (n && !dsList.some(x => x.toUpperCase() === String(n).toUpperCase())) dsList.push(n); };
  Object.keys(doc.dimStyles || {}).forEach(addDs);
  eachEnt(e => {
    if (e.type === 'text' || e.type === 'mtext' || e.type === 'mleader') addTs(e.style);
    if (e.type === 'dim') addDs(e.style);
    if (e.type === 'mleader' && e.leader && e.dimstyle) addDs(e.dimstyle);
  });
  if (doc.ctextstyle) addTs(doc.ctextstyle);
  if (doc.cdimstyle) addDs(doc.cdimstyle);
  for (const n of carryTs) if (AN.findKey(doc.textStyles || {}, n)) addTs(n);
  for (const n of carryDs) if (AN.findKey(doc.dimStyles || {}, n)) addDs(n);
  for (const n of dsList) addTs(AN.dimStyleOf(doc, { style: n }).txsty);
  tsList.forEach(tsOut); dsList.forEach(dsOut);
  const tsH = new Map(tsList.map(n => [tsOut(n).toUpperCase(), H()]));
  const tsHandle = n => tsH.get(tsOut(n).toUpperCase()) || tsH.get('STANDARD');

  // fixed objects
  const T = {}; for (const k of ['VPORT', 'LTYPE', 'LAYER', 'STYLE', 'VIEW', 'UCS', 'APPID', 'DIMSTYLE', 'BLOCK_RECORD']) T[k] = H();
  const ltH = new Map(['ByBlock', 'ByLayer', 'Continuous', ...ltDefs.map(([n]) => ltName(n))].map(n => [n.toUpperCase(), H()]));
  const O = {}; for (const k of ['root', 'group', 'layoutD', 'mlsD', 'psD', 'psnD', 'normal', 'mlsStd', 'vport', 'appAcad', 'app2d', 'appTransp', 'appLayStd']) O[k] = H();
  const dsH = new Map(dsList.map(n => [dsOut(n).toUpperCase(), H()]));

  // block records: model, paper spaces (one per layout), arrow blocks, dims, multileaders, the drawing's own
  const brecs = [];
  const addRec = (name, extra = {}) => { const r = { name, brec: H(), beg: H(), end: H(), ...extra }; brecs.push(r); blockName.used.add(name.toUpperCase()); return r; };
  const model = addRec('*Model_Space', { layoutH: H(), lay: null });
  const papers = layouts.map((L, i) => addRec(i === 0 ? '*Paper_Space' : '*Paper_Space' + (i - 1), { layoutH: H(), lay: L }));
  if (!papers.length) papers.push(addRec('*Paper_Space', { layoutH: H(), lay: null }));
  // arrowheads other than the default closed-filled one
  const arrowRec = {};
  const needArrow = t => {
    if (!t || t === 'closed' || t === 'tick' || arrowRec[t]) return;
    const nm = AN.ARROW_BLOCKS[t] ? AN.ARROW_BLOCKS[t].replace(/^_(.)(.*)$/, (m, a, b) => '_' + a + b.toLowerCase()) : null;
    if (nm) arrowRec[t] = addRec(nm, { arrow: t });
  };
  for (const n of dsList) needArrow(AN.dimStyleOf(doc, { style: n }).arrowType);
  const dimInfo = new Map();
  let dimSeq = 1;
  for (const e of dimList) {
    let g; try { g = dimGeometry(e, doc); } catch (_) { g = null; }
    if (!g) continue;
    while (blockName.used.has('*D' + dimSeq)) dimSeq++;
    const rec = addRec('*D' + dimSeq, { dim: e });
    dimInfo.set(e, { name: rec.name, g, dp: dimDefPoints(e, g), rec });
  }
  const annInfo = new Map();
  let uSeq = 1;
  eachEnt(e => {
    if (e.type !== 'mleader' || (e.leader && !String(e.text ?? '').trim() && (e.pts || []).length >= 2)) return;
    while (blockName.used.has('*U' + uSeq)) uSeq++;
    annInfo.set(e, addRec('*U' + uSeq, { ann: e }));
  });
  const blocks = doc.blocks || {};
  for (const [name, b] of Object.entries(blocks)) { const r = addRec(blockName(name), { user: b }); r.name = blockName(name); }

  // pictures: one IMAGEDEF per file; the file names go to LAST_IMAGES so the app can write the pictures beside the drawing
  const imgOf = new Map(), imgDefs = new Map(), imgFiles = [];
  {
    eachEnt((e) => {
      if (e.type !== 'image') return;
      let file = (opts.imageFile && opts.imageFile(e)) || (e.file ? String(e.file) : '');
      if (!file) {
        const ext = /^data:image\/jpe?g/i.test(String(e.src || '')) ? '.jpg' : '.png';
        const stem = String(e.name || 'image').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 60) || 'image';
        let n = stem + ext, k = 2;
        while (imgDefs.has(n.toLowerCase()) && imgDefs.get(n.toLowerCase()).src !== (e.src || null)) n = `${stem}-${k++}${ext}`;
        file = n;
      }
      let d = imgDefs.get(file.toLowerCase());
      if (!d) { d = { h: H(), file, pw: e.pw > 0 ? e.pw : 1, ph: e.ph > 0 ? e.ph : 1, users: [], rh: [], src: e.src || null }; imgDefs.set(file.toLowerCase(), d); imgFiles.push({ file, src: e.src || null, read: !!e.file }); }
      imgOf.set(e, d);
    });
  }
  let usesWipeout = false;
  // multiline styles: Standard plus the drawing's own
  const mlsName = makeNamer2000(false); mlsName('Standard');
  const mlsList = [['Standard', null]];
  for (const [n, st] of Object.entries(doc.mlstyles || {})) if (String(n).toUpperCase() !== 'STANDARD') { mlsList.push([mlsName(n), st]); }
  const mlsOut = (n) => (!n || String(n).toUpperCase() === 'STANDARD' ? 'Standard' : mlsName(n));
  const mlsH = new Map([['STANDARD', O.mlsStd]]);
  for (const [n] of mlsList.slice(1)) mlsH.set(n.toUpperCase(), H());
  const mlsHandle = (n) => mlsH.get(mlsOut(n).toUpperCase()) || mlsH.get('STANDARD');
  const brecOf = name => brecs.find(r => r.user && r.name === blockName(name));

  // extents
  let ext = [Infinity, Infinity, -Infinity, -Infinity];
  for (const e of doc.ents || []) {
    let b; try { b = bbox(e, doc); } catch (_) { b = null; }
    if (b && b.every(isFinite)) ext = [Math.min(ext[0], b[0]), Math.min(ext[1], b[1]), Math.max(ext[2], b[2]), Math.max(ext[3], b[3])];
  }
  if (!isFinite(ext[0])) ext = [0, 0, 0, 0];

  // ---- entities (written into their own buffers first, then put in order)
  const reactors = owner => { w(102, '{ACAD_REACTORS'); w(330, owner); w(102, '}'); };
  const lwOk = v => v != null && isFinite(v) && v !== LW_BYLAYER;
  const idH = new Map(); // entity id → handle (GROUP objects point at members by handle)
  LAST_HANDLES.map = idH; // LIST shows these handles
  const grpRecs = (Array.isArray(doc.groups) ? doc.groups : []).filter(g => g && Array.isArray(g.ids) && g.ids.length).map(g => ({ g, h: H(), members: [] }));
  const grpOf = new Map(); for (const r of grpRecs) for (const id of r.g.ids) { if (!grpOf.has(id)) grpOf.set(id, []); grpOf.get(id).push(r); }
  const common = (type, e, owner, paper, sub) => {
    const hh = H();
    const mine = e && e.id != null && owner === model.brec && !idH.has(e.id) ? grpOf.get(e.id) : null;
    if (e && e.id != null && !idH.has(e.id) && owner === model.brec) idH.set(e.id, hh);
    w(0, type); w(5, hh);
    if (mine) { w(102, '{ACAD_REACTORS'); for (const r of mine) { w(330, r.h); r.members.push(hh); } w(102, '}'); }
    w(330, owner); w(100, 'AcDbEntity');
    if (paper) w(67, 1);
    w(8, layerName(e.layer || '0'));
    const lt = ltRef(e.ltype); if (lt) w(6, lt);
    const c = parseInt(e.color, 10); if (c >= 0 && c <= 255) w(62, c);
    if (e.tc != null && c >= 1 && c <= 255) w(420, (e.tc >>> 0) & 0xffffff);
    if (lwOk(e.lw)) w(370, Math.round(e.lw));
    if (e.ltscale > 0 && Math.abs(e.ltscale - 1) > 1e-12) w(48, num(e.ltscale));
    if (e.transp > 0) w(440, transpToDxf(e.transp));
    if (sub) w(100, sub);
    return hh;
  };
  const headIn = (owner, paper) => (type, col, sub) => {
    w(0, type); w(5, H()); w(330, owner); w(100, 'AcDbEntity'); if (paper) w(67, 1); w(8, '0'); w(62, col >= 0 && col <= 255 ? col : 0);
    if (sub) w(100, sub);
  };
  const P3 = (c, p) => { w(c, num(p[0])); w(c + 10, num(p[1])); w(c + 20, num(0)); };

  // kind: { type: 'ATTDEF' | 'ATTRIB', tail(v) } writes the attribute subclass in place of TEXT's own tail
  function writeText(t, e, owner, paper, col = 0, kind = null) {
    const tt = { type: 'text', ...t };
    let j = AN.textJust(tt);
    if ((j === 'A' || j === 'F') && tt.ax == null) j = 'L';
    let r0 = null;
    try { r0 = AN.textRuns({ ...tt, text: String(tt.text ?? '').split('\n')[0] }, doc)[0]; } catch (_) { r0 = null; }
    if (e === null) headIn(owner, paper)(kind ? kind.type : 'TEXT', col, 'AcDbText');
    else common(kind ? kind.type : 'TEXT', e, owner, paper, 'AcDbText');
    const rot = r0 ? r0.rot : (t.rot || 0);
    let p10 = [t.x, t.y];
    if (r0 && j !== 'L' && j !== 'A' && j !== 'F') {
      const W = AN.runWidth(r0), off = r0.align === 'center' ? -W / 2 : r0.align === 'right' ? -W : 0;
      p10 = [r0.x + off * Math.cos(rot), r0.y + off * Math.sin(rot)];
    }
    const h = j === 'A' && r0 ? r0.h : (t.h || (r0 && r0.h) || 2.5);
    P3(10, p10); w(40, num(h)); w(1, encText(t.text == null ? '' : String(t.text).split('\n')[0]));
    if (rot) w(50, num(normDeg(rot)));
    if (t.width > 0 && Math.abs(t.width - 1) > 1e-12) w(41, num(t.width));
    else if (!(t.width > 0) && r0 && Math.abs(r0.wf - 1) > 1e-12 && j !== 'F') w(41, num(r0.wf));
    const ob = t.oblique != null ? t.oblique : r0 ? r0.obl : 0;
    if (ob) w(51, num(normDeg(ob)));
    w(7, tsOut(t.style));
    const [h72, v73] = AN.justToDxf(j);
    if (h72) w(72, h72);
    if (j !== 'L') P3(11, j === 'A' || j === 'F' ? [tt.ax, tt.ay] : [t.x, t.y]);
    if (kind) { kind.tail(v73); return; }
    w(100, 'AcDbText');
    if (v73) w(73, v73);
  }
  const attFlags = (a) => (a.invisible ? 1 : 0) | (a.constant ? 2 : 0) | (a.verify ? 4 : 0) | (a.preset ? 8 : 0);
  function writeAttdef2000(e, owner, paper) {
    writeText({ ...e, text: e.def == null ? '' : e.def }, e, owner, paper, 0, { type: 'ATTDEF', tail: (v) => {
      w(100, 'AcDbAttributeDefinition'); w(3, encText(e.prompt || '')); w(2, attTag(e.tag)); w(70, attFlags(e)); w(73, 0); if (v) w(74, v);
    } });
  }
  function writeAttribs2000(ins, owner, paper) {
    for (const a of ins.attribs) {
      const ent = { layer: a.layer || ins.layer || '0', color: a.color };
      writeText({ ...a, text: a.value == null ? '' : a.value }, ent, owner, paper, 0, { type: 'ATTRIB', tail: (v) => {
        w(100, 'AcDbAttribute'); w(2, attTag(a.tag)); w(70, attFlags(a)); w(73, 0); if (v) w(74, v);
      } });
    }
    w(0, 'SEQEND'); w(5, H()); w(330, owner); w(100, 'AcDbEntity'); if (paper) w(67, 1); w(8, layerName(ins.layer || '0'));
  }
  function writeShapes(g, head) {
    const cOf = k => { const v = g.colors && g.colors[k]; return v >= 1 && v <= 255 ? v : 0; };
    const line = (L, col) => { head('LINE', col, 'AcDbLine'); w(10, num(L[0])); w(20, num(L[1])); w(30, num(0)); w(11, num(L[2])); w(21, num(L[3])); w(31, num(0)); };
    (g.lines || []).forEach((L, i) => line(L, cOf(g.kinds && g.kinds[i] === 'e' ? 'ext' : 'dim')));
    for (const a of g.arcs || []) {
      head('ARC', cOf('dim'), 'AcDbCircle'); P3(10, a.c); w(40, num(a.r)); w(100, 'AcDbArc'); w(50, num(normDeg(a.a1))); w(51, num(normDeg(a.a2)));
    }
    for (const a of g.arrows || []) {
      const sh = AN.arrowShapes(a, g.arrowType, g.arrowSize);
      for (const f of sh.fills) {
        for (let k = 1; k + 1 < f.length; k++) {
          head('SOLID', cOf('dim'), 'AcDbTrace');
          P3(10, f[0]); P3(11, f[k]); P3(12, f[k + 1]); P3(13, f[k + 1]);
        }
      }
      for (const L of sh.lines) line(L, cOf('dim'));
    }
  }
  function writeRuns(t, owner, paper, col) {
    let runs = [];
    try { runs = AN.textRuns(t, doc); } catch (_) { runs = []; }
    for (const r of runs) {
      if (!r.text || !r.text.trim()) continue;
      writeText({ x: r.x, y: r.y, h: r.h, rot: r.rot, text: r.text, just: r.align === 'center' ? 'C' : r.align === 'right' ? 'R' : 'L', width: r.wf, oblique: r.obl, style: t.style },
        null, owner, paper, r.color >= 1 && r.color <= 255 ? r.color : col);
    }
  }
  const hatchPat = e => {
    if (isSolidHatch(e)) return null;
    const p = e.patdef && e.patdef.length ? { lines: e.patdef } : findPattern(e.pattern, doc);
    return p && p.lines ? p.lines : null;
  };

  const writeEnt = (e, owner, paper) => {
    if (!e) return;
    switch (e.type) {
      case 'line':
        common('LINE', e, owner, paper, 'AcDbLine'); w(10, num(e.x1)); w(20, num(e.y1)); w(30, num(0)); w(11, num(e.x2)); w(21, num(e.y2)); w(31, num(0)); break;
      case 'circle':
        common('CIRCLE', e, owner, paper, 'AcDbCircle'); P3(10, [e.cx, e.cy]); w(40, num(e.r)); break;
      case 'arc':
        common('ARC', e, owner, paper, 'AcDbCircle'); P3(10, [e.cx, e.cy]); w(40, num(e.r)); w(100, 'AcDbArc'); w(50, num(normDeg(e.a1))); w(51, num(normDeg(e.a2))); break;
      case 'point': common('POINT', e, owner, paper, 'AcDbPoint'); P3(10, [e.x, e.y]); break;
      case 'solid': { const q = solidCorners(e.pts); common('SOLID', e, owner, paper, 'AcDbTrace'); P3(10, q[0]); P3(11, q[1]); P3(12, q[2]); P3(13, q[3]); break; }
      case 'xline': case 'ray':
        common(e.type === 'xline' ? 'XLINE' : 'RAY', e, owner, paper, e.type === 'xline' ? 'AcDbXline' : 'AcDbRay');
        P3(10, [e.x, e.y]); { const L = Math.hypot(e.dx ?? 1, e.dy ?? 0) || 1; P3(11, [(e.dx ?? 1) / L, (e.dy ?? 0) / L]); }
        break;
      case 'polyline': {
        const pts = (e.pts || []).filter(p => p && isFinite(p[0]) && isFinite(p[1]));
        if (pts.length < 2) break;
        const flat = !pts.some((q) => q[2]) && !e.widths && !(e.cw > 0);
        if ((e.face3d || e.trace) && e.closed && flat && pts.length >= 3 && pts.length <= 4) { // a 3D face or a trace read from the file
          const q = pts.length === 3 ? [...pts, pts[2]] : pts;
          if (e.face3d) { common('3DFACE', e, owner, paper, 'AcDbFace'); P3(10, q[0]); P3(11, q[1]); P3(12, q[2]); P3(13, q[3]); if (e.edges) w(70, e.edges & 15); }
          else { const c = solidCorners(pts); common('TRACE', e, owner, paper, 'AcDbTrace'); P3(10, c[0]); P3(11, c[1]); P3(12, c[2]); P3(13, c[3]); }
          break;
        }
        if (Array.isArray(e.z) && e.z.length === pts.length && flat) { // a 3D polyline: its heights back
          const ph = common('POLYLINE', e, owner, paper, 'AcDb3dPolyline'); w(66, 1); P3(10, [0, 0]); w(70, 8 | (e.closed ? 1 : 0));
          pts.forEach((q, i) => {
            w(0, 'VERTEX'); w(5, H()); w(330, ph); w(100, 'AcDbEntity'); if (paper) w(67, 1); w(8, layerName(e.layer || '0')); w(100, 'AcDbVertex'); w(100, 'AcDb3dPolylineVertex');
            w(10, num(q[0])); w(20, num(q[1])); w(30, num(+e.z[i] || 0)); w(70, 32);
          });
          w(0, 'SEQEND'); w(5, H()); w(330, ph); w(100, 'AcDbEntity'); if (paper) w(67, 1); w(8, layerName(e.layer || '0'));
          break;
        }
        if (e.heavy && !e.spline) { // old-style 2D polyline (POLYLINE + VERTEX), as it was read
          const WW = Array.isArray(e.widths) ? e.widths : null;
          const ph = common('POLYLINE', e, owner, paper, 'AcDb2dPolyline'); w(66, 1); P3(10, [0, 0]); w(70, (e.closed ? 1 : 0) | (e.plinegen ? 128 : 0));
          if (!WW && e.cw > 0) { w(40, num(e.cw)); w(41, num(e.cw)); }
          pts.forEach((q, i) => {
            w(0, 'VERTEX'); w(5, H()); w(330, ph); w(100, 'AcDbEntity'); if (paper) w(67, 1); w(8, layerName(e.layer || '0')); w(100, 'AcDbVertex'); w(100, 'AcDb2dVertex');
            w(10, num(q[0])); w(20, num(q[1])); w(30, num(0));
            if (WW) { const ww = WW[i] || [0, 0]; if (ww[0]) w(40, num(ww[0])); if (ww[1]) w(41, num(ww[1])); }
            if (q[2]) w(42, num(q[2]));
            w(70, 0);
          });
          w(0, 'SEQEND'); w(5, H()); w(330, ph); w(100, 'AcDbEntity'); if (paper) w(67, 1); w(8, layerName(e.layer || '0'));
          break;
        }
        const sp0 = splineValid(e) ? e.spline : null;
        const sp = sp0 && sp0.ctrl && sp0.knots ? sp0 : sp0 && sp0.closed && Array.isArray(sp0.fit) && sp0.fit.length >= 3 ? periodicFromFit(sp0) : null;
        if (sp) {
          common('SPLINE', e, owner, paper, 'AcDbSpline');
          w(210, num(0)); w(220, num(0)); w(230, num(1));
          const fit = sp.cv ? [] : (sp.fit || []);
          const wts = Array.isArray(sp.w) && sp.w.length === sp.ctrl.length ? sp.w : null;
          w(70, 8 | (sp.closed ? (sp.flags & 3) || 3 : 0) | (wts ? 4 : 0)); w(71, sp.deg); w(72, sp.knots.length); w(73, sp.ctrl.length); w(74, fit.length);
          w(42, num(1e-10)); w(43, num(1e-10)); if (fit.length) w(44, num(1e-10));
          for (const k of sp.knots) w(40, num(k));
          if (wts) for (const v of wts) w(41, num(v));
          for (const q of sp.ctrl) P3(10, q);
          for (const q of fit) P3(11, q);
          break;
        }
        const WW = Array.isArray(e.widths) ? e.widths : null;
        common('LWPOLYLINE', e, owner, paper, 'AcDbPolyline'); w(90, pts.length); w(70, (e.closed ? 1 : 0) | (e.plinegen ? 128 : 0)); if (!WW) w(43, num(e.cw > 0 ? e.cw : 0));
        pts.forEach((p, i) => {
          w(10, num(p[0])); w(20, num(p[1]));
          if (WW) { const q = WW[i] || [0, 0]; w(40, num(q[0] || 0)); w(41, num(q[1] || 0)); }
          if (p[2]) w(42, num(p[2]));
        });
        break;
      }
      case 'ellipse':
        common('ELLIPSE', e, owner, paper, 'AcDbEllipse'); P3(10, [e.cx, e.cy]); P3(11, [e.mx, e.my]);
        w(210, num(0)); w(220, num(0)); w(230, num(1)); w(40, num(e.ratio > 0 ? e.ratio : 1)); w(41, num(e.a1 ?? 0)); w(42, num(e.a2 ?? TAU));
        break;
      case 'hatch': {
        const loops = (e.loops || []).filter(L => L && L.length >= 3);
        if (!loops.length) break;
        const fam = hatchPat(e);
        const solid = !fam;
        common('HATCH', e, owner, paper, 'AcDbHatch');
        w(10, num(0)); w(20, num(0)); w(30, num(0)); w(210, num(0)); w(220, num(0)); w(230, num(1));
        w(2, solid ? 'SOLID' : encText(e.pattern || 'ANSI31')); w(70, solid ? 1 : 0); w(71, 0); w(91, loops.length);
        loops.forEach((L, i) => {
          w(92, i === 0 ? 3 : 2); w(72, 0); w(73, 1); w(93, L.length);
          for (const p of L) { w(10, num(p[0])); w(20, num(p[1])); }
          w(97, 0);
        });
        w(75, e.style === 'outer' ? 1 : e.style === 'ignore' ? 2 : 0);
        const builtin = !solid && !(e.patdef && e.patdef.length) && findPattern(e.pattern);
        w(76, solid ? 1 : builtin ? 1 : 2);
        if (!solid) {
          const sc = e.scale > 0 ? e.scale : 1, ang = e.angle || 0, angDeg = normDeg(ang);
          w(52, num(angDeg)); w(41, num(sc)); w(77, 0); w(78, fam.length);
          const ca = Math.cos(ang), sa = Math.sin(ang);
          for (const f of fam) {
            const aw = (f.a || 0) + angDeg, th = aw * D2R;
            const o = f.o || [0, 0], d = f.d || [0, 1];
            w(53, num(aw));
            w(43, num((o[0] * ca - o[1] * sa) * sc)); w(44, num((o[0] * sa + o[1] * ca) * sc));
            w(45, num((d[0] * Math.cos(th) - d[1] * Math.sin(th)) * sc)); w(46, num((d[0] * Math.sin(th) + d[1] * Math.cos(th)) * sc));
            const dash = f.dash || [];
            w(79, dash.length); for (const v of dash) w(49, num(v * sc));
          }
        }
        w(98, 0);
        break;
      }
      case 'text': writeText(e, e, owner, paper); break;
      case 'mtext': {
        const raw = encMText(e.text);
        common('MTEXT', e, owner, paper, 'AcDbMText');
        P3(10, [e.x || 0, e.y || 0]); w(40, num(e.h || 2.5)); w(41, num(e.w > 0 ? e.w : 0));
        w(71, Math.min(9, Math.max(1, e.attach | 0 || 1))); w(72, 1);
        let k = 0; for (; raw.length - k > 250; k += 250) w(3, raw.slice(k, k + 250));
        w(1, raw.slice(k));
        w(7, tsOut(e.style));
        if (e.rot) w(50, num(normDeg(e.rot)));
        w(73, 1); w(44, num(e.lineSpacing > 0 ? e.lineSpacing : 1));
        if (e.bgmask) { w(90, e.bgmask.color ? 1 : 3); if (e.bgmask.color) w(63, e.bgmask.color | 0); w(45, num(e.bgmask.off || 1.5)); if (e.bgmask.color == null) w(441, 0); }
        break;
      }
      case 'mleader': {
        if (e.leader && !String(e.text ?? '').trim() && (e.pts || []).length >= 2) { // a plain leader (no text) stays a LEADER
          const P = e.pts.filter((q) => q && isFinite(q[0]) && isFinite(q[1]));
          common('LEADER', e, owner, paper, 'AcDbLeader');
          w(3, dsOut(e.dimstyle && AN.findKey(doc.dimStyles || {}, e.dimstyle) ? e.dimstyle : AN.STD)); w(71, e.arrowType === 'none' ? 0 : 1); w(72, e.curved ? 1 : 0);
          w(73, 3); w(74, 0); w(75, 0); w(40, num(0)); w(41, num(0)); w(76, P.length);
          for (const q of P) P3(10, q);
          w(210, num(0)); w(220, num(0)); w(230, num(1)); w(211, num(1)); w(221, num(0)); w(231, num(0)); P3(212, [0, 0]); P3(213, [0, 0]);
          break;
        }
        const rec = annInfo.get(e);
        if (!rec) break;
        common('INSERT', e, owner, paper, 'AcDbBlockReference'); w(2, rec.name); P3(10, [0, 0]);
        const raw = encText(String(e.text ?? '').replace(/\r?\n/g, '\\P'));
        const parts = []; for (let i = 0; i < raw.length; i += 240) parts.push([1000, '|' + raw.slice(i, i + 240) + '|']);
        if (!parts.length) parts.push([1000, '||']);
        const P = (e.pts || []).slice(0, 200);
        const more = [[1000, 'MLEADER'], [1070, P.length]];
        for (const p of P) more.push([1010, num(p[0])], [1020, num(p[1])], [1030, num(0)]);
        more.push([1040, num(e.h || 2.5)], [1040, num(e.arrow != null ? e.arrow : -1)], [1040, num(e.landing != null ? e.landing : -1)],
          [1000, '|' + (e.arrowType || 'closed') + '|'], [1000, '|' + encText(e.style || '') + '|'], [1070, parts.length], ...parts,
          [1040, num(e.w > 0 ? e.w : 0)], [1070, e.dir === -1 ? -1 : e.dir === 1 ? 1 : 0]);
        w(1001, '2DCAD'); for (const [c, v] of more) w(c, v);
        break;
      }
      case 'insert': {
        if (!blocks[e.block]) break;
        const hasAtt = Array.isArray(e.attribs) && e.attribs.length > 0;
        common('INSERT', e, owner, paper, 'AcDbBlockReference'); if (hasAtt) w(66, 1); w(2, blockName(e.block)); P3(10, [e.x, e.y]);
        w(41, num(e.sx == null ? 1 : e.sx)); w(42, num(e.sy == null ? 1 : e.sy)); w(43, num(1)); w(50, num(normDeg(e.rot || 0)));
        if (hasAtt) writeAttribs2000(e, owner, paper);
        break;
      }
      case 'attdef': writeAttdef2000(e, owner, paper); break;
      case 'dim': {
        const info = dimInfo.get(e);
        if (!info) break;
        const dp = info.dp;
        common(dp.ent || 'DIMENSION', e, owner, paper, 'AcDbDimension');
        w(2, info.name); P3(10, dp.d10); P3(11, dp.d11); w(70, dp.type | 32);
        if (e.text != null) w(1, e.text === '' ? ' ' : encText(e.text));
        w(3, dsOut(e.style));
        if (dp.type === 0 || dp.type === 1) {
          w(100, 'AcDbAlignedDimension'); P3(13, dp.d13); P3(14, dp.d14);
          if (dp.type === 0) { w(50, num(dp.angle || 0)); w(100, 'AcDbRotatedDimension'); }
        } else if (dp.type === 3 || dp.type === 4) {
          w(100, dp.type === 3 ? 'AcDbDiametricDimension' : 'AcDbRadialDimension'); P3(15, dp.d15); w(40, num(0));
        } else if (dp.ent === 'ARC_DIMENSION') {
          w(100, 'AcDbArcDimension'); P3(13, dp.d13); P3(14, dp.d14); P3(15, dp.d15); w(70, e.partial ? 1 : 0);
          w(40, num(dp.a1)); w(41, num(dp.a2)); w(71, 0); P3(16, [0, 0]); P3(17, [0, 0]);
        } else if (dp.ent === 'LARGE_RADIAL_DIMENSION') {
          w(100, 'AcDbRadialDimensionLarge'); P3(13, dp.d13); P3(14, dp.d14); P3(15, dp.d15); w(40, num(dp.jog));
        } else if (dp.type === 5) {
          w(100, 'AcDb3PointAngularDimension'); P3(13, dp.d13); P3(14, dp.d14); P3(15, dp.d15);
        } else if ((dp.type & 15) === 6) {
          w(100, 'AcDbOrdinateDimension'); P3(13, dp.d13); P3(14, dp.d14);
        }
        break;
      }
      case 'image': {
        const im = imgOf.get(e);
        if (!im) break;
        const pw = e.pw > 0 ? e.pw : 1, ph = e.ph > 0 ? e.ph : 1;
        const hh = common('IMAGE', e, owner, paper, 'AcDbRasterImage');
        im.users.push({ img: hh, rh: im.rh.shift() || H() });
        const me = im.users[im.users.length - 1];
        w(90, 0); P3(10, [e.x, e.y]); P3(11, [e.u[0] / pw, e.u[1] / pw]); P3(12, [e.v[0] / ph, e.v[1] / ph]);
        w(13, num(pw)); w(23, num(ph)); w(340, im.h);
        const clip = Array.isArray(e.clip) && e.clip.length >= 3 ? e.clip : null, on = !!clip && e.clipOn !== false;
        w(70, (e.show === false ? 0 : 1) | 2 | (on ? 4 : 0)); w(280, on ? 1 : 0);
        w(281, Math.round(e.bright ?? 50)); w(282, Math.round(e.contrast ?? 50)); w(283, Math.round(e.fade ?? 0)); w(360, me.rh);
        if (clip) {
          const P = clip.map(([a, b]) => [a * pw - 0.5, (1 - b) * ph - 0.5]); P.push(P[0]);
          w(71, 2); w(91, P.length); for (const q of P) { w(14, num(q[0])); w(24, num(q[1])); }
        } else { w(71, 1); w(91, 2); w(14, num(-0.5)); w(24, num(-0.5)); w(14, num(pw - 0.5)); w(24, num(ph - 0.5)); }
        if (V18) w(290, e.clipInvert ? 1 : 0);
        break;
      }
      case 'wipeout': {
        const P = (e.pts || []).filter((q) => q && isFinite(q[0]) && isFinite(q[1]));
        if (P.length < 3) break;
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const q of P) { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
        const sx = x1 - x0, sy = y1 - y0;
        if (!(sx > 0 && sy > 0)) break;
        usesWipeout = true;
        common('WIPEOUT', e, owner, paper, 'AcDbWipeout');
        w(90, 0); P3(10, [x0, y0]); P3(11, [sx, 0]); P3(12, [0, sy]); w(13, num(1)); w(23, num(1)); w(340, 0);
        w(70, 7); w(280, 1); w(281, 50); w(282, 50); w(283, 0); w(360, 0);
        const B = P.map((q) => [(q[0] - x0) / sx - 0.5, 0.5 - (q[1] - y0) / sy]); B.push(B[0]);
        w(71, 2); w(91, B.length); for (const q of B) { w(14, num(q[0])); w(24, num(q[1])); }
        if (V18) w(290, 0);
        break;
      }
      case 'mline': {
        const P = (e.pts || []).filter((q) => q && isFinite(q[0]) && isFinite(q[1]));
        if (P.length < 2) break;
        const st = R9.mlStyleOf(doc, e.style), k = e.scale ?? 1, sh = R9.mlJustShift(st, e.just), closed = !!e.closed && P.length > 2;
        common('MLINE', e, owner, paper, 'AcDbMline');
        w(2, mlsOut(st.name)); w(340, mlsHandle(st.name)); w(40, num(k)); w(70, Math.max(0, ML_JUST.indexOf(e.just || 'top')));
        w(71, 1 | (closed ? 2 : 0) | (e.noStartCap ? 4 : 0) | (e.noEndCap ? 8 : 0)); w(72, P.length); w(73, st.elements.length);
        P3(10, P[0]); w(210, num(0)); w(220, num(0)); w(230, num(1));
        const n = P.length, unitv = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1; return [dx / L, dy / L]; };
        for (let i = 0; i < n; i++) {
          const prev = i > 0 ? P[i - 1] : closed ? P[n - 1] : null, next = i < n - 1 ? P[i + 1] : closed ? P[0] : null;
          const dOut = next ? unitv(P[i], next) : unitv(prev, P[i]), dIn = prev ? unitv(prev, P[i]) : dOut;
          const nOut = [-dOut[1], dOut[0]], nIn = [-dIn[1], dIn[0]];
          let m = [nIn[0] + nOut[0], nIn[1] + nOut[1]]; const mL = Math.hypot(m[0], m[1]);
          m = mL > 1e-9 ? [m[0] / mL, m[1] / mL] : nOut;
          const cosA = m[0] * nOut[0] + m[1] * nOut[1] || 1;
          P3(11, P[i]); P3(12, dOut); P3(13, m);
          for (const el of st.elements) { w(74, 2); w(41, num(((el.offset + sh) * k) / cosA)); w(41, num(0)); w(75, 0); }
        }
        break;
      }
      default: break;
    }
  };
  // viewports of a layout: the sheet itself (id 1, with our layout settings) and one per layout viewport
  const writeViewports2000 = (lay, owner) => {
    const [PW, PH] = paperDims(lay.paper);
    const vpent = (layer, c, wdt, hgt, st, id, vc, vh, frozen, locked) => {
      const h = H();
      w(0, 'VIEWPORT'); w(5, h); w(330, owner); w(100, 'AcDbEntity'); w(67, 1); w(8, layerName(layer || '0')); w(100, 'AcDbViewport');
      P3(10, c); w(40, num(wdt)); w(41, num(hgt)); w(68, st); w(69, id);
      w(12, num(vc[0])); w(22, num(vc[1])); w(13, num(0)); w(23, num(0)); w(14, num(10)); w(24, num(10)); w(15, num(10)); w(25, num(10));
      w(16, num(0)); w(26, num(0)); w(36, num(1)); w(17, num(0)); w(27, num(0)); w(37, num(0));
      w(42, num(50)); w(43, num(0)); w(44, num(0)); w(45, num(vh)); w(50, num(0)); w(51, num(0)); w(72, 100);
      for (const n of frozen || []) { const fh = layerH.get(layerName(n).toUpperCase()); if (fh) w(331, fh); }
      w(90, 32864 | (locked ? 16384 : 0)); w(281, 0); w(71, 1); w(74, 0);
      w(110, num(0)); w(120, num(0)); w(130, num(0)); w(111, num(1)); w(121, num(0)); w(131, num(0)); w(112, num(0)); w(122, num(1)); w(132, num(0));
      w(79, 0); w(146, num(0));
      return h;
    };
    const first = vpent('0', [PW / 2, PH / 2], PW, PH, 1, 1, [PW / 2, PH / 2], PH, [], false);
    const m = marginsOf(lay.paper);
    w(1001, '2DCAD'); w(1000, 'LAYOUT'); w(1000, `|${encText(lay.name)}|`); w(1000, lay.paper.size); w(1070, lay.paper.landscape ? 1 : 0);
    for (const v of [m.l, m.b, m.r, m.t]) w(1040, num(v));
    (lay.viewports || []).forEach((vp, i) => {
      const id = i + 2;
      vpent(vp.layer || '0', [vp.x + vp.w / 2, vp.y + vp.h / 2], vp.w, vp.h, vp.on === false ? 0 : id, id, [vp.cx || 0, vp.cy || 0],
        vp.h / (vp.scale > 0 ? vp.scale : 1), vp.frozenLayers, vp.locked);
      w(1001, '2DCAD'); w(1000, 'VPID'); w(1000, String(vp.id)); if (vp.locked) { w(1000, 'LOCK'); w(1070, 1); }
    });
    return first;
  };

  // objects read but not shown: written back as they were, with new handles and owners. Pointers to other objects
  // are left out (the objects they point at were not kept); names are mapped to this file's tables.
  const DROP = (c) => c === 5 || c === 105 || (c >= 330 && c <= 369) || (c >= 390 && c <= 399) || c === 480 || c === 481;
  const blockRef = new Set(['INSERT', 'DIMENSION', 'ARC_DIMENSION', 'LARGE_RADIAL_DIMENSION']);
  const rawStr = (v) => { let o = ''; for (const ch of String(v)) { const c = ch.codePointAt(0); o += c > 126 ? (c <= 0xffff ? '\\U+' + c.toString(16).toUpperCase().padStart(4, '0') : '?') : c < 32 ? '' : ch; } return o; };
  const isStr = (c) => (c >= 1 && c <= 9) || c === 102 || (c >= 300 && c <= 309) || (c >= 410 && c <= 419) || (c >= 430 && c <= 439) || (c >= 470 && c <= 479) || c === 999 || (c >= 1000 && c <= 1009);
  let rawCount = 0;
  const extraClasses = [];
  eachRaw((rw) => { if (Array.isArray(rw.cls) && rw.cls.length === 5 && !extraClasses.some((c) => c[0] === rw.cls[0])) extraClasses.push(rw.cls.map((v, i) => (i >= 3 ? parseInt(v, 10) || 0 : rawStr(v)))); });
  const ownApps = ['ACAD', '2DCAD', 'AcCmTransparency', 'AcAecLayerStandard'];
  const moreApps = [...carryApps].filter((a) => a && !ownApps.some((o) => o.toUpperCase() === a.toUpperCase()) && /^[^<>\/\\":;?*|,=`]{1,255}$/.test(a));
  const appOk = (a) => ownApps.some((o) => o.toUpperCase() === String(a).toUpperCase()) || moreApps.includes(String(a));
  const writeRawOne = (rw, owner, paper) => {
    const g = rw.g;
    if (blockRef.has(rw.t)) { const b = gv({ g }, 2); if (b !== undefined && !blocks[b]) return null; }
    const hh = H();
    w(0, rw.t); w(5, hh); w(330, owner);
    let depth = 0, skipApp = false;
    const hatch = rw.t === 'HATCH';
    for (let k = 0; k < g.length; k++) {
      const [c, v0] = g[k];
      if (c === 1001) skipApp = !appOk(v0);
      if (skipApp) continue;
      if (c === 102) { const t = String(v0); if (t.startsWith('{')) depth++; else if (t === '}' && depth) depth--; continue; }
      if (depth || DROP(c)) continue;
      if (c === 67) { if (paper) w(67, 1); continue; }
      if (c === 8) { w(8, layerName(decodeText(v0) || '0')); continue; }
      if (c === 6) { const lt = String(v0).toUpperCase(); if (lt === 'BYLAYER' || lt === 'BYBLOCK' || lt === 'CONTINUOUS' || ltH.has(lt)) w(6, v0); continue; }
      if (c === 7 && !/^(MLINE|SHAPE)$/.test(rw.t)) { w(7, tsOut(AN.findKey(doc.textStyles || {}, styleIn(v0)) ? styleIn(v0) : AN.STD)); continue; }
      if (c === 3 && /DIMENSION|TOLERANCE|LEADER/.test(rw.t)) { w(3, dsOut(AN.findKey(doc.dimStyles || {}, styleIn(v0)) ? styleIn(v0) : AN.STD)); continue; }
      if (c === 2 && blockRef.has(rw.t)) { w(2, blockName(v0)); continue; }
      if (hatch && (c === 97 || c === 71)) { w(c, 0); continue; } // boundary objects not kept: the hatch is no longer associative
      w(c, isStr(c) ? rawStr(v0) : v0);
    }
    rawCount++;
    return hh;
  };
  const writeRaw = (list, owner, paper) => {
    for (const rw of list || []) {
      if (!rw || !rw.t || !Array.isArray(rw.g)) continue;
      const parentStart = cur.length;
      const hh = writeRawOne(rw, owner, paper);
      if (hh == null) { cur.length = parentStart; continue; }
      for (const sub of rw.sub || []) writeRawOne(sub, hh, paper);
    }
  };

  // ENTITIES section: model space, then the first layout's paper space
  const entBuf = []; cur = entBuf;
  (doc.ents || []).forEach(e => writeEnt(e, model.brec, false));
  writeRaw(doc.carry, model.brec, false);
  const p0 = papers[0];
  if (p0.lay) { p0.lastVp = writeViewports2000(p0.lay, p0.brec); (p0.lay.ents || []).forEach(e => writeEnt(e, p0.brec, true)); writeRaw(p0.lay.carry, p0.brec, true); }

  // BLOCKS section
  const blkBuf = []; cur = blkBuf;
  for (const r of brecs) {
    const paper = r.name.toUpperCase().startsWith('*PAPER_SPACE');
    w(0, 'BLOCK'); w(5, r.beg); w(330, r.brec); w(100, 'AcDbEntity'); if (paper) w(67, 1); w(8, '0'); w(100, 'AcDbBlockBegin');
    w(2, r.name); w(70, r.name.startsWith('*') && !r.name.startsWith('*Model') && !paper ? 1 : 0);
    const base = r.user && r.user.base ? r.user.base : [0, 0];
    P3(10, base); w(3, r.name); w(1, '');
    if (r.lay && r !== p0) { r.lastVp = writeViewports2000(r.lay, r.brec); (r.lay.ents || []).forEach(e => writeEnt(e, r.brec, true)); writeRaw(r.lay.carry, r.brec, true); }
    if (r.user) { (r.user.ents || []).forEach(e => writeEnt(e, r.brec, false)); writeRaw(r.user.carry, r.brec, false); }
    if (r.arrow) {
      const head = headIn(r.brec, false);
      if (r.arrow === 'open') for (const s of [1, -1]) { head('LINE', 0, 'AcDbLine'); P3(10, [-1, s / 6]); P3(11, [0, 0]); }
      if (r.arrow === 'dot') {
        head('LWPOLYLINE', 0, 'AcDbPolyline'); w(90, 2); w(70, 1); w(43, num(0.5));
        w(10, num(-0.25)); w(20, num(0)); w(42, num(1)); w(10, num(0.25)); w(20, num(0)); w(42, num(1));
      }
      if (r.arrow !== 'open' && r.arrow !== 'dot' && r.arrow !== 'none') { // the other shapes, drawn at unit size pointing along +X
        const sh = AN.arrowShapes({ p: [0, 0], ang: 0 }, r.arrow, 1);
        for (const l of sh.lines) { head('LINE', 0, 'AcDbLine'); P3(10, [l[0], l[1]]); P3(11, [l[2], l[3]]); }
        for (const f of sh.fills) { head('LWPOLYLINE', 0, 'AcDbPolyline'); w(90, f.length); w(70, 1); w(43, num(0)); for (const v of f) { w(10, num(v[0])); w(20, num(v[1])); } }
      }
    }
    if (r.dim) {
      const { g, dp } = dimInfo.get(r.dim);
      const head = headIn(r.brec, false);
      writeShapes(g, head);
      if (g.text && g.text.text) writeRuns({ ...g.text, align: g.text.align || 'center' }, r.brec, false, g.colors && g.colors.text);
      for (const p of [dp.d10, dp.d13, dp.d14, dp.d15]) if (p) {
        w(0, 'POINT'); w(5, H()); w(330, r.brec); w(100, 'AcDbEntity'); w(8, defpts); w(62, 0); w(100, 'AcDbPoint'); P3(10, p);
      }
    }
    if (r.ann) {
      let g = null; try { g = AN.mleaderGeometry(r.ann, doc); } catch (_) { g = null; }
      if (g) { writeShapes(g, headIn(r.brec, false)); if (g.text) writeRuns(g.text, r.brec, false, 0); }
    }
    w(0, 'ENDBLK'); w(5, r.end); w(330, r.brec); w(100, 'AcDbEntity'); if (paper) w(67, 1); w(8, '0'); w(100, 'AcDbBlockEnd');
  }

  // TABLES section
  const tabBuf = []; cur = tabBuf;
  const table = (name, h, n, sub) => { w(0, 'TABLE'); w(2, name); w(5, h); w(330, 0); w(100, 'AcDbSymbolTable'); w(70, n); if (sub) w(100, sub); };
  const rec = (type, h, owner, sub) => { w(0, type); w(type === 'DIMSTYLE' ? 105 : 5, h); w(330, owner); w(100, 'AcDbSymbolTableRecord'); w(100, sub); };
  table('VPORT', T.VPORT, 1);
  rec('VPORT', O.vport, T.VPORT, 'AcDbViewportTableRecord');
  {
    const vw = Math.max(ext[2] - ext[0], 1), vh = Math.max(ext[3] - ext[1], 1);
    w(2, '*Active'); w(70, 0); w(10, num(0)); w(20, num(0)); w(11, num(1)); w(21, num(1));
    w(12, num((ext[0] + ext[2]) / 2)); w(22, num((ext[1] + ext[3]) / 2)); w(13, num(0)); w(23, num(0)); w(14, num(10)); w(24, num(10)); w(15, num(10)); w(25, num(10));
    w(16, num(0)); w(26, num(0)); w(36, num(1)); w(17, num(0)); w(27, num(0)); w(37, num(0));
    w(40, num(Math.max(vh, vw / 1.6) * 1.1)); w(41, num(1.6)); w(42, num(50)); w(43, num(0)); w(44, num(0)); w(50, num(0)); w(51, num(0));
    w(71, 0); w(72, 1000); w(73, 1); w(74, 3); w(75, 0); w(76, 0); w(77, 0); w(78, 0);
  }
  w(0, 'ENDTAB');
  table('LTYPE', T.LTYPE, ltH.size);
  for (const [n, desc] of [['ByBlock', ''], ['ByLayer', ''], ['Continuous', 'Solid line']]) {
    rec('LTYPE', ltH.get(n.toUpperCase()), T.LTYPE, 'AcDbLinetypeTableRecord');
    w(2, n); w(70, 0); w(3, desc); w(72, 65); w(73, 0); w(40, num(0));
  }
  for (const [n, d] of ltDefs) {
    const pat = d.pattern.map(Number).filter(isFinite);
    rec('LTYPE', ltH.get(ltName(n).toUpperCase()), T.LTYPE, 'AcDbLinetypeTableRecord');
    w(2, ltName(n)); w(70, 0); w(3, encText(d.desc || '')); w(72, 65); w(73, pat.length);
    w(40, num(pat.reduce((t, v) => t + Math.abs(v), 0)));
    for (const v of pat) { w(49, num(v)); w(74, 0); }
  }
  w(0, 'ENDTAB');
  table('LAYER', T.LAYER, layers.length);
  for (const l of layers) {
    const ln = layerName(l.name);
    const c = Math.min(255, Math.max(1, Math.abs(parseInt(l.color, 10)) || 7));
    rec('LAYER', layerH.get(ln.toUpperCase()), T.LAYER, 'AcDbLayerTableRecord');
    w(2, ln); w(70, (l.frozen ? 1 : 0) | (l.locked ? 4 : 0));
    w(62, l.visible === false ? -c : c); if (l.tc != null) w(420, (l.tc >>> 0) & 0xffffff); w(6, ltRef(l.ltype) || 'Continuous');
    if (l.noplot || l.plot === false || ln.toUpperCase() === 'DEFPOINTS') w(290, 0);
    const llw = layerLw(l); w(370, llw >= 0 ? llw : -3);
    w(390, O.normal);
    if (l.desc) { w(1001, 'AcAecLayerStandard'); w(1000, ''); w(1000, encText(l.desc)); }
    if (l.transp > 0) { w(1001, 'AcCmTransparency'); w(1071, transpToDxf(l.transp)); }
  }
  w(0, 'ENDTAB');
  table('STYLE', T.STYLE, tsList.length);
  for (const n of tsList) {
    const st = AN.textStyleOf(doc, n);
    rec('STYLE', tsHandle(n), T.STYLE, 'AcDbTextStyleTableRecord');
    w(2, tsOut(n)); w(70, 0); w(40, num(st.height > 0 ? st.height : 0)); w(41, num(st.width > 0 ? st.width : 1));
    w(50, num((st.oblique || 0) * R2D)); w(71, 0); w(42, num(st.height > 0 ? st.height : 2.5)); w(3, encText(fontFile(st))); w(4, '');
  }
  w(0, 'ENDTAB');
  table('VIEW', T.VIEW, 0); w(0, 'ENDTAB');
  table('UCS', T.UCS, 0); w(0, 'ENDTAB');
  table('APPID', T.APPID, 4 + moreApps.length);
  rec('APPID', O.appAcad, T.APPID, 'AcDbRegAppTableRecord'); w(2, 'ACAD'); w(70, 0);
  rec('APPID', O.app2d, T.APPID, 'AcDbRegAppTableRecord'); w(2, '2DCAD'); w(70, 0);
  rec('APPID', O.appTransp, T.APPID, 'AcDbRegAppTableRecord'); w(2, 'AcCmTransparency'); w(70, 0);
  rec('APPID', O.appLayStd, T.APPID, 'AcDbRegAppTableRecord'); w(2, 'AcAecLayerStandard'); w(70, 0);
  for (const a of moreApps) { rec('APPID', H(), T.APPID, 'AcDbRegAppTableRecord'); w(2, a); w(70, 0); }
  w(0, 'ENDTAB');
  table('DIMSTYLE', T.DIMSTYLE, dsList.length, 'AcDbDimStyleTable');
  for (const n of dsList) {
    const d = AN.dimStyleOf(doc, { style: n });
    const col = v => (v >= 1 && v <= 255 ? v : 0);
    rec('DIMSTYLE', dsH.get(dsOut(n).toUpperCase()), T.DIMSTYLE, 'AcDbDimStyleTableRecord');
    w(2, dsOut(n)); w(70, 0);
    if (d.prefix || d.suffix) w(3, encText(`${d.prefix || ''}<>${d.suffix || ''}`));
    w(40, num(d.dimscale > 0 ? d.dimscale : 1)); w(41, num(d.arrow)); w(42, num(d.gap)); w(43, num(d.dli)); w(44, num(d.ext));
    w(140, num(d.textH)); w(141, num(2.5)); w(142, num(d.arrowType === 'tick' ? d.arrow : 0)); w(144, num(d.lfac || 1)); w(147, num(d.dimgap));
    w(73, d.dimtih ? 1 : 0); w(74, d.dimtoh ? 1 : 0); w(77, d.textPos === 'centered' ? 0 : 1); w(78, d.zin | 0);
    if (d.dimalt) { w(143, num(d.altf > 0 ? d.altf : 25.4)); w(170, 1); w(171, d.altd ?? 2); if (d.apost) w(4, encText(d.apost)); }
    w(172, 0); w(176, col(d.dimColor)); w(177, col(d.extColor)); w(178, col(d.textColor));
    w(179, d.adec | 0); w(271, d.dec | 0); w(272, d.dec | 0); w(277, LUNIT_OUT[d.unit] || 2); w(289, 3);
    w(340, tsHandle(d.txsty));
    const ar = arrowRec[d.arrowType];
    if (ar) w(342, ar.brec);
    w(371, -2); w(372, -2); // no 999 comments here: LibreDWG's DXF import drops a DIMSTYLE that has one
  }
  w(0, 'ENDTAB');
  table('BLOCK_RECORD', T.BLOCK_RECORD, brecs.length);
  for (const r of brecs) {
    rec('BLOCK_RECORD', r.brec, T.BLOCK_RECORD, 'AcDbBlockTableRecord');
    w(2, r.name);
    if (r.layoutH) w(340, r.layoutH);
  }
  w(0, 'ENDTAB');

  // OBJECTS section
  const objBuf = []; cur = objBuf;
  const dict = (h, owner, entries, type = 'DICTIONARY') => {
    w(0, type); w(5, h); if (owner !== '0') reactors(owner); w(330, owner); w(100, 'AcDbDictionary'); w(281, 1);
    for (const [k, v] of entries) { w(3, k); w(350, v); }
  };
  const usesImage = imgDefs.size > 0 && [...imgDefs.values()].some((d) => d.users.length);
  const imgDictH = usesImage ? H() : null, rasterH = usesImage ? H() : null, wipeVarsH = usesWipeout ? H() : null;
  const rootList = [['ACAD_GROUP', O.group]];
  if (usesImage) rootList.push(['ACAD_IMAGE_DICT', imgDictH], ['ACAD_IMAGE_VARS', rasterH]);
  rootList.push(['ACAD_LAYOUT', O.layoutD], ['ACAD_MLINESTYLE', O.mlsD], ['ACAD_PLOTSETTINGS', O.psD], ['ACAD_PLOTSTYLENAME', O.psnD]);
  if (usesWipeout) rootList.push(['ACAD_WIPEOUT_VARS', wipeVarsH]);
  dict(O.root, '0', rootList);
  dict(O.group, O.root, grpRecs.map(r => [encText(r.g.name), r.h]));
  for (const r of grpRecs) {
    w(0, 'GROUP'); w(5, r.h); reactors(O.group); w(330, O.group); w(100, 'AcDbGroup');
    w(300, encText(r.g.desc || '')); w(70, r.g.unnamed ? 1 : 0); w(71, r.g.off ? 0 : 1);
    for (const m of r.members) w(340, m);
  }
  const layRecs = [model, ...papers];
  const layName = r => (r === model ? 'Model' : r.lay ? r.lay.name : 'Layout1');
  dict(O.layoutD, O.root, layRecs.map(r => [encText(layName(r)), r.layoutH]));
  dict(O.mlsD, O.root, mlsList.map(([n]) => [encText(n), mlsH.get(n.toUpperCase())]));
  dict(O.psD, O.root, []);
  dict(O.psnD, O.root, [['Normal', O.normal]], 'ACDBDICTIONARYWDFLT'); w(100, 'AcDbDictionaryWithDefault'); w(340, O.normal);
  w(0, 'ACDBPLACEHOLDER'); w(5, O.normal); reactors(O.psnD); w(330, O.psnD);
  for (const [n, st0] of mlsList) {
    const st = st0 ? { ...R9.MLSTYLE_STD, ...st0 } : (doc.mlstyles && AN.findKey(doc.mlstyles, 'Standard') ? { ...R9.MLSTYLE_STD, ...doc.mlstyles[AN.findKey(doc.mlstyles, 'Standard')] } : R9.MLSTYLE_STD);
    const els = Array.isArray(st.elements) && st.elements.length ? st.elements.slice(0, 16) : R9.MLSTYLE_STD.elements;
    const fl = st.flags != null ? st.flags : (st.fill ? 1 : 0) | (st.miters ? 2 : 0) | (st.caps ? 16 | 256 : 0);
    w(0, 'MLINESTYLE'); w(5, mlsH.get(n.toUpperCase())); reactors(O.mlsD); w(330, O.mlsD); w(100, 'AcDbMlineStyle'); w(2, encText(n)); w(70, fl); w(3, encText(st.desc || ''));
    w(62, st.fillColor >= 1 && st.fillColor <= 255 ? st.fillColor : 256); w(51, num(st.a1 ?? 90)); w(52, num(st.a2 ?? 90)); w(71, els.length);
    for (const el of els) { w(49, num(el.offset || 0)); w(62, el.color >= 0 && el.color <= 255 ? el.color : 256); w(6, el.ltype ? ltRef(el.ltype) || 'BYLAYER' : 'BYLAYER'); }
  }
  if (usesImage) {
    dict(imgDictH, O.root, [...imgDefs.values()].filter((d) => d.users.length).map((d) => [encText(d.file.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '') || 'image'), d.h]));
    for (const d of imgDefs.values()) {
      if (!d.users.length) continue;
      w(0, 'IMAGEDEF'); w(5, d.h); w(102, '{ACAD_REACTORS'); w(330, imgDictH); for (const u of d.users) w(330, u.rh); w(102, '}'); w(330, imgDictH);
      w(100, 'AcDbRasterImageDef'); w(90, 0); w(1, encText(d.file)); w(10, num(d.pw)); w(20, num(d.ph)); w(11, num(1)); w(21, num(1)); w(280, 1); w(281, 0);
      for (const u of d.users) { w(0, 'IMAGEDEF_REACTOR'); w(5, u.rh); w(330, u.img); w(100, 'AcDbRasterImageDefReactor'); w(90, 2); w(330, u.img); }
    }
    w(0, 'RASTERVARIABLES'); w(5, rasterH); reactors(O.root); w(330, O.root); w(100, 'AcDbRasterVariables'); w(90, 0); w(70, doc.imageFrame === 0 ? 0 : 1); w(71, 1); w(72, 0);
  }
  if (usesWipeout) { w(0, 'WIPEOUTVARIABLES'); w(5, wipeVarsH); reactors(O.root); w(330, O.root); w(100, 'AcDbWipeoutVariables'); w(70, doc.wipeoutFrame ? 1 : 0); }
  layRecs.forEach((r, tab) => {
    const lay = r.lay;
    const [PW, PH] = lay ? paperDims(lay.paper) : [420, 297];
    const m = lay ? marginsOf(lay.paper) : { l: 0, b: 0, r: 0, t: 0 };
    w(0, 'LAYOUT'); w(5, r.layoutH); reactors(O.layoutD); w(330, O.layoutD);
    w(100, 'AcDbPlotSettings'); w(1, ''); w(2, 'none_device');
    w(4, lay ? `${lay.paper.size}_(${num(PW)}_x_${num(PH)}_MM)` : ''); w(6, '');
    w(40, num(m.l)); w(41, num(m.b)); w(42, num(m.r)); w(43, num(m.t)); w(44, num(PW)); w(45, num(PH));
    w(46, num(0)); w(47, num(0)); w(48, num(0)); w(49, num(0)); w(140, num(0)); w(141, num(0)); w(142, num(1)); w(143, num(1));
    w(70, r === model ? 1712 : 688); w(72, 1); w(73, 0); w(74, r === model ? 0 : 5); w(7, ''); w(75, 16); w(147, num(1)); w(148, num(0)); w(149, num(0));
    w(100, 'AcDbLayout'); w(1, encText(layName(r))); w(70, 1); w(71, tab);
    w(10, num(0)); w(20, num(0)); w(11, num(r === model ? 420 : PW)); w(21, num(r === model ? 297 : PH));
    P3(12, [0, 0]); P3(14, r === model ? [ext[0], ext[1]] : [0, 0]); P3(15, r === model ? [ext[2], ext[3]] : [PW, PH]);
    w(146, num(0)); P3(13, [0, 0]); w(16, num(1)); w(26, num(0)); w(36, num(0)); w(17, num(0)); w(27, num(1)); w(37, num(0));
    w(76, 0); w(330, r.brec);
    if (r.lastVp) w(331, r.lastVp);
  });

  // HEADER (last, so $HANDSEED is past every handle)
  const hdrBuf = []; cur = hdrBuf;
  const lay1 = layouts[0] || null;
  const cds = AN.dimStyleOf(doc, { style: doc.cdimstyle || AN.STD });
  const ds = { ...DEFAULT_DIMSTYLE, ...cds };
  w(9, '$ACADVER'); w(1, V18 ? 'AC1032' : 'AC1015');
  w(9, '$DWGCODEPAGE'); w(3, 'ANSI_1252');
  w(9, '$INSBASE'); P3(10, [0, 0]);
  w(9, '$EXTMIN'); P3(10, [ext[0], ext[1]]);
  w(9, '$EXTMAX'); P3(10, [ext[2], ext[3]]);
  w(9, '$LIMMIN'); w(10, num(0)); w(20, num(0));
  w(9, '$LIMMAX'); w(10, num(420)); w(20, num(297));
  w(9, '$LTSCALE'); w(40, num(doc.ltscale > 0 ? doc.ltscale : 1));
  w(9, '$TEXTSIZE'); w(40, num(AN.textStyleOf(doc, doc.ctextstyle).height || 2.5));
  w(9, '$TEXTSTYLE'); w(7, tsOut(doc.ctextstyle));
  w(9, '$CLAYER'); w(8, layerName(seen.has(doc.current) ? doc.current : '0'));
  w(9, '$CELTYPE'); w(6, ltRef(doc.celtype) || 'ByLayer');
  w(9, '$CECOLOR'); w(62, 256);
  w(9, '$CELTSCALE'); w(40, num(doc.celtscale > 0 ? doc.celtscale : 1));
  w(9, '$CELWEIGHT'); w(370, lwOk(doc.celweight) ? Math.round(doc.celweight) : -1);
  w(9, '$LWDISPLAY'); w(290, doc.lwdisplay ? 1 : 0);
  w(9, '$DIMSTYLE'); w(2, dsOut(doc.cdimstyle));
  w(9, '$DIMSCALE'); w(40, num(cds.dimscale > 0 ? cds.dimscale : 1));
  w(9, '$DIMASZ'); w(40, num(ds.arrow || 2.5));
  w(9, '$DIMEXO'); w(40, num(cds.gap));
  w(9, '$DIMDLI'); w(40, num(cds.dli));
  w(9, '$DIMEXE'); w(40, num(cds.ext));
  w(9, '$DIMTXT'); w(40, num(ds.textH || 2.5));
  w(9, '$DIMTSZ'); w(40, num(cds.arrowType === 'tick' ? cds.arrow : 0));
  w(9, '$DIMTIH'); w(70, cds.dimtih ? 1 : 0);
  w(9, '$DIMTOH'); w(70, cds.dimtoh ? 1 : 0);
  w(9, '$DIMTAD'); w(70, cds.textPos === 'centered' ? 0 : 1);
  w(9, '$DIMZIN'); w(70, cds.zin | 0);
  w(9, '$DIMLFAC'); w(40, num(cds.lfac || 1));
  w(9, '$DIMGAP'); w(40, num(cds.dimgap));
  w(9, '$DIMDEC'); w(70, cds.dec | 0);
  w(9, '$DIMADEC'); w(70, cds.adec | 0);
  w(9, '$DIMLUNIT'); w(70, LUNIT_OUT[cds.unit] || 2);
  w(9, '$DIMTXSTY'); w(7, tsOut(cds.txsty));
  w(9, '$TILEMODE'); w(70, lay1 && doc.activeSpace && doc.activeSpace !== 'model' && doc.activeSpace === lay1.name ? 0 : 1);
  if (lay1) {
    const [pw, ph] = paperDims(lay1.paper);
    w(9, '$PINSBASE'); P3(10, [0, 0]);
    w(9, '$PLIMMIN'); w(10, num(0)); w(20, num(0));
    w(9, '$PLIMMAX'); w(10, num(pw)); w(20, num(ph));
  }
  w(9, '$CMLSTYLE'); w(2, 'Standard');
  w(9, '$MEASUREMENT'); w(70, 1);
  w(9, '$INSUNITS'); w(70, 4);
  w(9, '$PSTYLEMODE'); w(290, 1);
  w(9, '$HANDSEED'); w(5, H());

  LAST_IMAGES.list = imgFiles.filter((f) => imgDefs.get(f.file.toLowerCase()).users.length);
  LAST_IMAGES.carried = rawCount;
  const out = [];
  cur = out;
  w(0, 'SECTION'); w(2, 'HEADER'); for (const x of hdrBuf) out.push(x); w(0, 'ENDSEC');
  w(0, 'SECTION'); w(2, 'CLASSES');
  const cls = [['ACDBDICTIONARYWDFLT', 'AcDbDictionaryWithDefault', 'ObjectDBX Classes', 0, 0], ['ACDBPLACEHOLDER', 'AcDbPlaceHolder', 'ObjectDBX Classes', 0, 0], ['LAYOUT', 'AcDbLayout', 'ObjectDBX Classes', 0, 0]];
  if (usesImage) cls.push(['IMAGE', 'AcDbRasterImage', 'ISM', 2175, 1], ['IMAGEDEF', 'AcDbRasterImageDef', 'ISM', 0, 0], ['IMAGEDEF_REACTOR', 'AcDbRasterImageDefReactor', 'ISM', 1, 0], ['RASTERVARIABLES', 'AcDbRasterVariables', 'ISM', 0, 0]);
  if (usesWipeout) cls.push(['WIPEOUT', 'AcDbWipeout', 'WipeOut', 127, 1], ['WIPEOUTVARIABLES', 'AcDbWipeoutVariables', 'WipeOut', 0, 0]);
  if (dimList.some((e) => e.kind === 'arclen' && dimInfo.has(e) && keep.has('dim:arclen'))) cls.push(['ARC_DIMENSION', 'AcDbArcDimension', 'ObjectDBX Classes', 1025, 1]);
  if (dimList.some((e) => e.kind === 'jogged' && dimInfo.has(e) && keep.has('dim:jogged'))) cls.push(['LARGE_RADIAL_DIMENSION', 'AcDbRadialDimensionLarge', 'ObjectDBX Classes', 1025, 1]);
  for (const c of extraClasses) if (!cls.some((x) => x[0] === c[0])) cls.push(c);
  for (const [n, c, app, pf, ent] of cls) {
    w(0, 'CLASS'); w(1, n); w(2, c); w(3, app); w(90, pf); if (V18) w(91, 0); w(280, 0); w(281, ent);
  }
  w(0, 'ENDSEC');
  w(0, 'SECTION'); w(2, 'TABLES'); for (const x of tabBuf) out.push(x); w(0, 'ENDSEC');
  w(0, 'SECTION'); w(2, 'BLOCKS'); for (const x of blkBuf) out.push(x); w(0, 'ENDSEC');
  w(0, 'SECTION'); w(2, 'ENTITIES'); for (const x of entBuf) out.push(x); w(0, 'ENDSEC');
  w(0, 'SECTION'); w(2, 'OBJECTS'); for (const x of objBuf) out.push(x); w(0, 'ENDSEC');
  w(0, 'EOF');
  return out.join('\r\n') + '\r\n';
}

// MTEXT content: newlines as \P, non-ASCII as \U+XXXX, control characters dropped.
function encMText(s) {
  let o = '';
  for (const ch of String(s == null ? '' : s).replace(/\r\n|\r|\n/g, '\\P')) {
    const c = ch.codePointAt(0);
    if (c < 32) continue;
    if (c > 126) o += c <= 0xffff ? '\\U+' + c.toString(16).toUpperCase().padStart(4, '0') : '?';
    else o += ch;
  }
  return o;
}

/**
 * writeDXF(doc) -> R12 (AC1009); writeDXF(doc, { version: 'R2000' }) -> R2000 (AC1015); { version: 'R2018' } -> AC1032.
 * More options for R2000 / R2018: dwg (the text goes to the DWG converter), imageFile(e) (the file name to give a picture).
 */
/** The entity handles of the last R2000 write (entity id → hex handle). */
export const LAST_HANDLES = { map: null };
/** The pictures the last R2000 / R2018 write refers to: [{ file, src, read }] (the app writes each src beside the drawing). */
export const LAST_IMAGES = { list: [], carried: 0 };
export function writeDXF(doc, opts) {
  if (opts && /2018|AC1032/i.test(String(opts.version || ''))) return writeDXF2000(doc, { ...opts, ver: 'R2018' });
  if (opts && /2000|AC1015/i.test(String(opts.version || ''))) return writeDXF2000(doc, { ...opts, ver: 'R2000' });
  doc = lowerForDXF(canonical(doc), false);
  const lay1 = Array.isArray(doc.layouts) && doc.layouts.length ? doc.layouts[0] : null;
  const paperList = lay1 ? (lay1.ents || []) : [];
  let inPaper = false;
  const out = [];
  const w = (c, v) => { out.push(String(c).padStart(3, ' '), String(v)); };
  const layerName = makeNamer(false);
  const blockName = makeNamer(true);
  const layers = (doc.layers || []).slice();
  const seen = new Set(layers.map(l => l.name));
  if (!seen.has('0')) { layers.unshift({ name: '0', color: 7, visible: true, locked: false }); seen.add('0'); }
  const visitLayers = ents => (ents || []).forEach(e => { if (!e) return; for (const n of [e.layer || '0', ...(Array.isArray(e.attribs) ? e.attribs.map(a => a.layer).filter(Boolean) : [])]) if (!seen.has(n)) { seen.add(n); layers.push({ name: n, color: 7, visible: true, locked: false }); } });
  visitLayers(doc.ents);
  visitLayers(paperList);
  const blocks = doc.blocks || {};
  Object.values(blocks).forEach(b => visitLayers(b.ents));
  // dims: each gets its own anonymous block *D<n> holding the drawn geometry
  const dimInfo = new Map();
  const dimList = [];
  const collectDims = ents => (ents || []).forEach(e => { if (e && e.type === 'dim' && e.p1 && e.p2) dimList.push(e); });
  collectDims(doc.ents);
  collectDims(paperList);
  Object.values(blocks).forEach(b => collectDims(b.ents));
  if (dimList.length && !layers.some(l => String(l.name).toUpperCase() === 'DEFPOINTS')) {
    layers.push({ name: 'DEFPOINTS', color: 7, visible: true, locked: false }); seen.add('DEFPOINTS');
  }
  layerName('0');
  layers.forEach(l => layerName(l.name));
  Object.keys(blocks).forEach(n => blockName(n));
  // linetypes: CONTINUOUS first, then the drawing's own
  const ltName = makeNamer(false);
  ltName('CONTINUOUS');
  const ltTable = doc.linetypes || DEFAULT_LINETYPES;
  const ltDefs = Object.entries(ltTable).filter(([n, d]) => n.toUpperCase() !== 'CONTINUOUS' && d && Array.isArray(d.pattern) && d.pattern.length);
  ltDefs.forEach(([n]) => ltName(n));
  const ltRef = (lt) => {
    if (!lt) return null;
    const u = String(lt).toUpperCase();
    if (u === 'BYLAYER') return null;
    if (u === 'BYBLOCK') return 'BYBLOCK';
    if (u === 'CONTINUOUS') return 'CONTINUOUS';
    const f = ltDefs.find(([n]) => n.toUpperCase() === u);
    return f ? ltName(f[0]) : 'CONTINUOUS';
  };
  // hatches: R12 has no HATCH entity, so each one is drawn into an anonymous *X block (lines / solids)
  // and the INSERT carries the hatch definition in our own extended data so 2DCAD reads it back as a hatch.
  const hatchInfo = new Map();
  let hSeq = 1;
  const collectHatches = ents => (ents || []).forEach(e => {
    if (!e || e.type !== 'hatch' || !e.loops || !e.loops.length) return;
    while (blockName.used.has('*X' + hSeq)) hSeq++;
    const name = '*X' + hSeq; blockName.used.add(name);
    hatchInfo.set(e, { name });
  });
  collectHatches(doc.ents);
  collectHatches(paperList);
  Object.values(blocks).forEach(b => collectHatches(b.ents));
  // multiline text and multileaders: R12 has neither, so each is drawn into an anonymous *U block
  // (TEXT / LINE / SOLID) and the INSERT carries the definition in our extended data.
  const annInfo = new Map();
  let uSeq = 1;
  const collectAnn = ents => (ents || []).forEach(e => {
    if (!e || (e.type !== 'mtext' && e.type !== 'mleader')) return;
    while (blockName.used.has('*U' + uSeq)) uSeq++;
    const name = '*U' + uSeq; blockName.used.add(name);
    annInfo.set(e, { name });
  });
  collectAnn(doc.ents);
  collectAnn(paperList);
  Object.values(blocks).forEach(b => collectAnn(b.ents));
  // text styles (STANDARD first) and dimension styles, including names only referenced by objects
  const tsName = makeNamer(false);
  const tsOut = (n) => (!n || String(n).toUpperCase() === 'STANDARD' ? 'STANDARD' : tsName(n));
  tsName('STANDARD');
  const tsList = [AN.STD];
  const addTs = (n) => { if (n && !tsList.some((x) => x.toUpperCase() === String(n).toUpperCase())) tsList.push(n); };
  Object.keys(doc.textStyles || {}).forEach(addTs);
  const dsName = makeNamer(false);
  const dsOut = (n) => (!n || String(n).toUpperCase() === 'STANDARD' ? 'STANDARD' : dsName(n));
  dsName('STANDARD');
  const dsList = [AN.STD];
  const addDs = (n) => { if (n && !dsList.some((x) => x.toUpperCase() === String(n).toUpperCase())) dsList.push(n); };
  Object.keys(doc.dimStyles || {}).forEach(addDs);
  const visitStyles = ents => (ents || []).forEach(e => {
    if (!e) return;
    if (e.type === 'text' || e.type === 'mtext' || e.type === 'mleader') addTs(e.style);
    if (e.type === 'dim') addDs(e.style);
  });
  visitStyles(doc.ents);
  visitStyles(paperList);
  Object.values(blocks).forEach(b => visitStyles(b.ents));
  if (doc.ctextstyle) addTs(doc.ctextstyle);
  if (doc.cdimstyle) addDs(doc.cdimstyle);
  for (const n of dsList) addTs(AN.dimStyleOf(doc, { style: n }).txsty);
  tsList.forEach(tsOut); dsList.forEach(dsOut);
  const defptsLayer = layerName(layers.find(l => String(l.name).toUpperCase() === 'DEFPOINTS')?.name || 'DEFPOINTS');
  let dimSeq = 1;
  for (const e of dimList) {
    let g; try { g = dimGeometry(e, doc); } catch (_) { g = null; }
    if (!g) continue;
    while (blockName.used.has('*D' + dimSeq)) dimSeq++;
    const name = '*D' + dimSeq;
    blockName.used.add(name);
    dimInfo.set(e, { name, g, dp: dimDefPoints(e, g) });
  }

  // extents
  let ext = [Infinity, Infinity, -Infinity, -Infinity];
  for (const e of doc.ents || []) {
    let b; try { b = bbox(e, doc); } catch (_) { b = null; }
    if (b && b.every(isFinite)) { ext = [Math.min(ext[0], b[0]), Math.min(ext[1], b[1]), Math.max(ext[2], b[2]), Math.max(ext[3], b[3])]; }
  }
  if (!isFinite(ext[0])) ext = [0, 0, 0, 0];

  // HEADER
  w(0, 'SECTION'); w(2, 'HEADER');
  w(9, '$ACADVER'); w(1, 'AC1009');
  w(9, '$DWGCODEPAGE'); w(3, 'ANSI_1252');
  w(9, '$INSBASE'); w(10, num(0)); w(20, num(0)); w(30, num(0));
  w(9, '$EXTMIN'); w(10, num(ext[0])); w(20, num(ext[1])); w(30, num(0));
  w(9, '$EXTMAX'); w(10, num(ext[2])); w(20, num(ext[3])); w(30, num(0));
  if (lay1) {
    const [pw, ph] = paperDims(lay1.paper);
    w(9, '$TILEMODE'); w(70, doc.activeSpace && doc.activeSpace !== 'model' && doc.activeSpace === lay1.name ? 0 : 1);
    w(9, '$PLIMMIN'); w(10, num(0)); w(20, num(0));
    w(9, '$PLIMMAX'); w(10, num(pw)); w(20, num(ph));
    w(9, '$PINSBASE'); w(10, num(0)); w(20, num(0)); w(30, num(0));
    // R12 holds one paper space; further layouts stay in the .2dcad file only
    if (doc.layouts.length > 1) w(999, `2DCAD only the first layout is written (${doc.layouts.length - 1} more kept in .2dcad files)`);
  }
  w(9, '$CLAYER'); w(8, layerName(seen.has(doc.current) ? doc.current : '0'));
  w(9, '$LTSCALE'); w(40, num(doc.ltscale > 0 ? doc.ltscale : 1));
  w(9, '$CELTYPE'); w(6, ltRef(doc.celtype) || 'BYLAYER');
  // R12 has no lineweights: keep ours as comments that other programs skip
  if (doc.celweight != null && doc.celweight !== LW_BYLAYER) w(999, '2DCAD CELWEIGHT=' + doc.celweight);
  if (doc.celtscale > 0 && doc.celtscale !== 1) w(999, '2DCAD CELTSCALE=' + doc.celtscale);
  if (doc.lwdisplay) w(999, '2DCAD LWDISPLAY=1');
  const cds = AN.dimStyleOf(doc, { style: doc.cdimstyle || AN.STD });
  const ds = { ...DEFAULT_DIMSTYLE, ...cds };
  w(9, '$TEXTSTYLE'); w(7, tsOut(doc.ctextstyle));
  w(9, '$TEXTSIZE'); w(40, num(AN.textStyleOf(doc, doc.ctextstyle).height || 2.5));
  w(9, '$DIMSTYLE'); w(2, dsOut(doc.cdimstyle));
  w(9, '$DIMSCALE'); w(40, num(cds.dimscale > 0 ? cds.dimscale : 1));
  w(9, '$DIMTXT'); w(40, num(ds.textH || 2.5));
  w(9, '$DIMASZ'); w(40, num(ds.arrow || 2.5));
  w(9, '$DIMEXO'); w(40, num(cds.gap));
  w(9, '$DIMEXE'); w(40, num(cds.ext));
  w(9, '$DIMGAP'); w(40, num(cds.dimgap));
  w(9, '$DIMDLI'); w(40, num(cds.dli));
  w(9, '$DIMTSZ'); w(40, num(cds.arrowType === 'tick' ? cds.arrow : 0));
  w(9, '$DIMLFAC'); w(40, num(cds.lfac || 1));
  w(9, '$DIMTAD'); w(70, cds.textPos === 'centered' ? 0 : 1);
  w(9, '$DIMTIH'); w(70, cds.dimtih ? 1 : 0);
  w(9, '$DIMTOH'); w(70, cds.dimtoh ? 1 : 0);
  w(9, '$DIMZIN'); w(70, cds.zin | 0);
  w(0, 'ENDSEC');

  // TABLES
  w(0, 'SECTION'); w(2, 'TABLES');
  w(0, 'TABLE'); w(2, 'LTYPE'); w(70, 1 + ltDefs.length);
  w(0, 'LTYPE'); w(2, 'CONTINUOUS'); w(70, 0); w(3, 'Solid line'); w(72, 65); w(73, 0); w(40, num(0));
  for (const [n, d] of ltDefs) {
    const pat = d.pattern.map(Number).filter(isFinite);
    w(0, 'LTYPE'); w(2, ltName(n)); w(70, 0); w(3, encText(d.desc || '')); w(72, 65); w(73, pat.length);
    w(40, num(pat.reduce((t, v) => t + Math.abs(v), 0)));
    for (const v of pat) w(49, num(v));
  }
  w(0, 'ENDTAB');
  w(0, 'TABLE'); w(2, 'LAYER'); w(70, layers.length);
  for (const l of layers) {
    const c = Math.min(255, Math.max(1, Math.abs(parseInt(l.color, 10)) || 7));
    w(0, 'LAYER'); w(2, layerName(l.name)); w(70, (l.frozen ? 1 : 0) | (l.locked ? 4 : 0));
    w(62, l.visible === false ? -c : c); w(6, ltRef(l.ltype) || 'CONTINUOUS');
    const llw = layerLw(l);
    if (llw >= 0) w(999, '2DCAD LW=' + llw);
    // values R12 has no field for: comments that other programs skip
    if (l.plot === false) w(999, '2DCAD PLOT=0');
    if (l.transp > 0) w(999, '2DCAD TRANSP=' + Math.min(90, Math.round(l.transp)));
    if (l.desc) w(999, '2DCAD DESC=' + encText(l.desc));
  }
  w(0, 'ENDTAB');
  w(0, 'TABLE'); w(2, 'STYLE'); w(70, tsList.length);
  for (const n of tsList) {
    const st = AN.textStyleOf(doc, n);
    w(0, 'STYLE'); w(2, tsOut(n)); w(70, 0); w(40, num(st.height > 0 ? st.height : 0)); w(41, num(st.width > 0 ? st.width : 1));
    w(50, num((st.oblique || 0) * R2D)); w(71, 0); w(42, num(st.height > 0 ? st.height : 2.5)); w(3, encText(fontFile(st))); w(4, '');
  }
  w(0, 'ENDTAB');
  w(0, 'TABLE'); w(2, 'APPID'); w(70, 2);
  w(0, 'APPID'); w(2, 'ACAD'); w(70, 0);
  w(0, 'APPID'); w(2, '2DCAD'); w(70, 0);
  w(0, 'ENDTAB');
  w(0, 'TABLE'); w(2, 'DIMSTYLE'); w(70, dsList.length);
  for (const n of dsList) {
    const d = AN.dimStyleOf(doc, { style: n });
    const col = (v) => (v >= 1 && v <= 255 ? v : 0);
    w(0, 'DIMSTYLE'); w(2, dsOut(n)); w(70, 0);
    w(3, encText(d.prefix || d.suffix ? `${d.prefix || ''}<>${d.suffix || ''}` : '')); w(4, ''); w(5, ''); w(6, ''); w(7, '');
    w(40, num(d.dimscale > 0 ? d.dimscale : 1)); w(41, num(d.arrow)); w(42, num(d.gap)); w(43, num(d.dli)); w(44, num(d.ext));
    w(45, num(0)); w(46, num(0)); w(47, num(0)); w(48, num(0));
    w(140, num(d.textH)); w(141, num(2.5)); w(142, num(d.arrowType === 'tick' ? d.arrow : 0)); w(143, num(25.4)); w(144, num(d.lfac || 1));
    w(145, num(0)); w(146, num(1)); w(147, num(d.dimgap));
    w(71, 0); w(72, 0); w(73, d.dimtih ? 1 : 0); w(74, d.dimtoh ? 1 : 0); w(75, 0); w(76, 0); w(77, d.textPos === 'centered' ? 0 : 1); w(78, d.zin | 0);
    w(170, 0); w(171, 2); w(172, 0); w(173, 0); w(174, 0); w(175, 0);
    w(176, col(d.dimColor)); w(177, col(d.extColor)); w(178, col(d.textColor));
    // values R12 has no group code for: kept as comments that other programs skip
    w(999, '2DCAD DEC=' + (d.dec | 0)); w(999, '2DCAD ADEC=' + (d.adec | 0));
    if (d.unit && d.unit !== 'decimal') w(999, '2DCAD UNIT=' + d.unit);
    if (d.arrowType && d.arrowType !== 'closed') w(999, '2DCAD ARROW=' + d.arrowType);
    if (d.txsty && d.txsty.toUpperCase() !== 'STANDARD') w(999, '2DCAD TXSTY=' + tsOut(d.txsty));
  }
  w(0, 'ENDTAB');
  w(0, 'ENDSEC');

  const common = (type, e, layerOverride) => {
    w(0, type); w(8, layerName(layerOverride || e.layer || '0'));
    if (inPaper) w(67, 1);
    const lt = ltRef(e.ltype);
    if (lt) w(6, lt);
    const c = parseInt(e.color, 10);
    if (c >= 1 && c <= 255) w(62, c);
  };
  // extended data for what R12 cannot store (lineweight, per-object linetype scale); must close the entity
  const xprops = e => {
    const o = [];
    if (e.lw != null && e.lw !== LW_BYLAYER && isFinite(e.lw)) o.push([1000, 'LW'], [1070, Math.round(e.lw)]);
    if (e.ltscale > 0 && Math.abs(e.ltscale - 1) > 1e-12) o.push([1000, 'LTS'], [1040, num(e.ltscale)]);
    if (e.transp > 0) o.push([1000, 'TRANSP'], [1070, Math.min(90, Math.round(e.transp))]);
    return o;
  };
  const xd = (e, more = []) => {
    const o = xprops(e).concat(more);
    if (!o.length) return;
    w(1001, '2DCAD');
    for (const [c, v] of o) w(c, v);
  };
  const writeEnt = e => {
    if (!e) return;
    switch (e.type) {
      case 'line':
        common('LINE', e); w(10, num(e.x1)); w(20, num(e.y1)); w(30, num(0)); w(11, num(e.x2)); w(21, num(e.y2)); w(31, num(0)); xd(e); break;
      case 'solid': { const q = solidCorners(e.pts); common('SOLID', e); q.forEach((c, k) => { w(10 + k, num(c[0])); w(20 + k, num(c[1])); w(30 + k, num(0)); }); xd(e); break; }
      case 'circle':
        common('CIRCLE', e); w(10, num(e.cx)); w(20, num(e.cy)); w(30, num(0)); w(40, num(e.r)); xd(e); break;
      case 'arc':
        common('ARC', e); w(10, num(e.cx)); w(20, num(e.cy)); w(30, num(0)); w(40, num(e.r)); w(50, num(normDeg(e.a1))); w(51, num(normDeg(e.a2))); xd(e); break;
      case 'hatch': {
        const info = hatchInfo.get(e);
        if (!info) break;
        common('INSERT', e); w(2, info.name); w(10, num(0)); w(20, num(0)); w(30, num(0));
        const more = [[1000, 'HATCH'], [1000, encText(e.pattern || 'SOLID')], [1040, num(e.scale > 0 ? e.scale : 1)], [1040, num(normDeg(e.angle || 0))],
          [1070, e.style === 'outer' ? 1 : e.style === 'ignore' ? 2 : 0]];
        const loops = e.loops.filter(L => L && L.length >= 3);
        const npts = loops.reduce((t, L) => t + L.length, 0);
        if (npts <= 500 && loops.length < 30000) { // stay well inside the 16 KB extended-data limit
          more.push([1070, loops.length]);
          for (const L of loops) { more.push([1070, L.length]); for (const p of L) more.push([1010, num(p[0])], [1020, num(p[1])], [1030, num(0)]); }
          if (e.patdef && e.patdef.length <= 12) {
            more.push([1000, 'PATDEF'], [1070, e.patdef.length]);
            for (const f of e.patdef) {
              more.push([1040, num(f.a)], [1040, num(f.o[0])], [1040, num(f.o[1])], [1040, num(f.d[0])], [1040, num(f.d[1])], [1070, (f.dash || []).length]);
              for (const v of f.dash || []) more.push([1040, num(v)]);
            }
          }
          xd(e, more);
        } else xd(e);
        break;
      }
      case 'point': common('POINT', e); w(10, num(e.x)); w(20, num(e.y)); w(30, num(0)); xd(e); break;
      case 'ellipse': { // R12 has no ELLIPSE: a polyline, with the true ellipse in our extended data
        const full = BU.ellFull(e), pl = { ...e, type: 'polyline', pts: BU.ellFlat(e, 96), closed: full };
        pl._ell = [[1000, 'ELL'], ...[e.cx, e.cy, e.mx, e.my, e.ratio, e.a1 ?? 0, e.a2 ?? TAU].map((v) => [1040, num(v)])];
        writeEnt(pl); break;
      }
      case 'polyline': {
        if (!e.pts || e.pts.length < 2) break;
        const WW = Array.isArray(e.widths) ? e.widths : null;
        common('POLYLINE', e); w(66, 1); w(10, num(0)); w(20, num(0)); w(30, num(0)); w(70, (e.closed ? 1 : 0) | (e.plinegen ? 128 : 0)); if (e.cw > 0 && !WW) { w(40, num(e.cw)); w(41, num(e.cw)); } xd(e, e._ell || []);
        e.pts.forEach((p, i) => {
          w(0, 'VERTEX'); w(8, layerName(e.layer || '0')); w(10, num(p[0])); w(20, num(p[1])); w(30, num(0));
          if (WW) { const q = WW[i] || [0, 0]; w(40, num(q[0] || 0)); w(41, num(q[1] || 0)); }
          if (p[2]) w(42, num(p[2]));
          w(70, 0);
        });
        w(0, 'SEQEND'); w(8, layerName(e.layer || '0'));
        break;
      }
      case 'text': writeText(e, e); xd(e); break;
      case 'mtext': case 'mleader': {
        const info = annInfo.get(e);
        if (!info) break;
        common('INSERT', e); w(2, info.name); w(10, num(0)); w(20, num(0)); w(30, num(0));
        const raw = encText(String(e.text ?? '').replace(/\r?\n/g, '\\P'));
        const parts = []; for (let i = 0; i < raw.length; i += 240) parts.push([1000, '|' + raw.slice(i, i + 240) + '|']);
        if (!parts.length) parts.push([1000, '||']);
        const more = [[1000, e.type === 'mtext' ? 'MTEXT' : 'MLEADER']];
        if (e.type === 'mtext') {
          more.push([1010, num(e.x || 0)], [1020, num(e.y || 0)], [1030, num(0)], [1040, num(e.h || 2.5)], [1040, num(e.w > 0 ? e.w : 0)],
            [1040, num(normDeg(e.rot || 0))], [1070, Math.min(9, Math.max(1, e.attach | 0 || 1))], [1040, num(e.lineSpacing > 0 ? e.lineSpacing : 1)],
            [1000, '|' + encText(e.style || '') + '|'], [1070, parts.length], ...parts);
        } else {
          const P = (e.pts || []).slice(0, 200);
          more.push([1070, P.length]);
          for (const p of P) more.push([1010, num(p[0])], [1020, num(p[1])], [1030, num(0)]);
          more.push([1040, num(e.h || 2.5)], [1040, num(e.arrow != null ? e.arrow : -1)], [1040, num(e.landing != null ? e.landing : -1)],
            [1000, '|' + (e.arrowType || 'closed') + '|'], [1000, '|' + encText(e.style || '') + '|'], [1070, parts.length], ...parts,
            [1040, num(e.w > 0 ? e.w : 0)], [1070, e.dir === -1 ? -1 : e.dir === 1 ? 1 : 0]);
        }
        xd(e, more);
        break;
      }
      case 'insert': {
        if (!blocks[e.block]) break;
        const hasAtt = Array.isArray(e.attribs) && e.attribs.length > 0;
        common('INSERT', e); if (hasAtt) w(66, 1); w(2, blockName(e.block)); w(10, num(e.x)); w(20, num(e.y)); w(30, num(0));
        w(41, num(e.sx == null ? 1 : e.sx)); w(42, num(e.sy == null ? 1 : e.sy)); w(43, num(1)); w(50, num(normDeg(e.rot || 0)));
        xd(e);
        if (hasAtt) {
          for (const a of e.attribs) {
            writeText({ ...a, text: a.value == null ? '' : a.value }, { layer: a.layer || e.layer || '0', color: a.color }, 0, { type: 'ATTRIB', extra: () => {
              w(2, attTag(a.tag)); w(70, attFlags(a)); w(73, 0);
            } });
          }
          w(0, 'SEQEND'); w(8, layerName(e.layer || '0'));
        }
        break;
      }
      case 'attdef':
        writeText({ ...e, text: e.def == null ? '' : e.def }, e, 0, { type: 'ATTDEF', extra: () => {
          w(3, encText(e.prompt || '')); w(2, attTag(e.tag)); w(70, attFlags(e)); w(73, 0);
        } });
        xd(e);
        break;
      case 'dim': {
        const info = dimInfo.get(e);
        if (!info) break;
        const dp = info.dp;
        const pt = (c, p) => { w(c, num(p[0])); w(c + 10, num(p[1])); w(c + 20, num(0)); };
        common('DIMENSION', e); w(2, info.name); w(3, dsOut(e.style));
        pt(10, dp.d10); pt(11, dp.d11); w(70, dp.type | 32);
        if (e.text != null) w(1, e.text === '' ? ' ' : encText(e.text));
        if (dp.d13) { pt(13, dp.d13); pt(14, dp.d14); }
        if (dp.d15) { pt(15, dp.d15); if (!dp.angular) w(40, num(0)); }
        if (dp.angle != null) w(50, num(dp.angle));
        xd(e);
        break;
      }
      default: break;
    }
  };
  const attFlags = (a) => (a.invisible ? 1 : 0) | (a.constant ? 2 : 0) | (a.verify ? 4 : 0) | (a.preset ? 8 : 0);
  // TEXT record. e = the entity (own layer/color), or null inside a block (layer 0, color `col`, BYBLOCK by default).
  // kind: { type: 'ATTDEF' | 'ATTRIB', extra() } writes an attribute instead (vertical alignment in 74, not 73)
  function writeText(t, e, col = 0, kind = null) {
    const tt = { type: 'text', ...t };
    let j = AN.textJust(tt);
    if ((j === 'A' || j === 'F') && tt.ax == null) j = 'L';
    let r0 = null;
    try { r0 = AN.textRuns({ ...tt, text: String(tt.text ?? '').split('\n')[0] }, doc)[0]; } catch (_) { r0 = null; }
    if (e === null) { w(0, kind ? kind.type : 'TEXT'); w(8, '0'); w(62, col >= 1 && col <= 255 ? col : 0); }
    else common(kind ? kind.type : 'TEXT', e);
    const rot = r0 ? r0.rot : (t.rot || 0);
    let p10 = [t.x, t.y];
    if (r0 && j !== 'L' && j !== 'A' && j !== 'F') {
      const W = AN.runWidth(r0), off = r0.align === 'center' ? -W / 2 : r0.align === 'right' ? -W : 0;
      p10 = [r0.x + off * Math.cos(rot), r0.y + off * Math.sin(rot)];
    }
    const h = j === 'A' && r0 ? r0.h : (t.h || (r0 && r0.h) || 2.5);
    w(10, num(p10[0])); w(20, num(p10[1])); w(30, num(0)); w(40, num(h)); w(1, encText(t.text == null ? '' : t.text));
    if (rot) w(50, num(normDeg(rot)));
    if (t.width > 0 && Math.abs(t.width - 1) > 1e-12) w(41, num(t.width));
    else if (!(t.width > 0) && r0 && Math.abs(r0.wf - 1) > 1e-12 && j !== 'F') w(41, num(r0.wf));
    const ob = t.oblique != null ? t.oblique : r0 ? r0.obl : 0;
    if (ob) w(51, num(normDeg(ob)));
    w(7, tsOut(t.style));
    const [h72, v73] = AN.justToDxf(j);
    if (h72) w(72, h72);
    if (j !== 'L') {
      const p11 = j === 'A' || j === 'F' ? [tt.ax, tt.ay] : [t.x, t.y];
      w(11, num(p11[0])); w(21, num(p11[1])); w(31, num(0));
    }
    if (kind) { kind.extra(); if (v73) w(74, v73); return; }
    if (v73) w(73, v73);
  }
  // block children for drawn annotation geometry (dims, multileaders)
  function writeShapes(g, head) {
    const cOf = (k) => { const v = g.colors && g.colors[k]; return v >= 1 && v <= 255 ? v : 0; };
    (g.lines || []).forEach((L, i) => {
      head('LINE', cOf(g.kinds && g.kinds[i] === 'e' ? 'ext' : 'dim'));
      w(10, num(L[0])); w(20, num(L[1])); w(30, num(0)); w(11, num(L[2])); w(21, num(L[3])); w(31, num(0));
    });
    for (const a of g.arcs || []) { head('ARC', cOf('dim')); w(10, num(a.c[0])); w(20, num(a.c[1])); w(30, num(0)); w(40, num(a.r)); w(50, num(normDeg(a.a1))); w(51, num(normDeg(a.a2))); }
    for (const a of g.arrows || []) {
      const sh = AN.arrowShapes(a, g.arrowType, g.arrowSize);
      for (const f of sh.fills) {
        for (let k = 1; k + 1 < f.length; k++) {
          const t = [f[0], f[k], f[k + 1]];
          head('SOLID', cOf('dim'));
          w(10, num(t[0][0])); w(20, num(t[0][1])); w(30, num(0));
          w(11, num(t[1][0])); w(21, num(t[1][1])); w(31, num(0));
          w(12, num(t[2][0])); w(22, num(t[2][1])); w(32, num(0));
          w(13, num(t[2][0])); w(23, num(t[2][1])); w(33, num(0));
        }
      }
      for (const L of sh.lines) { head('LINE', cOf('dim')); w(10, num(L[0])); w(20, num(L[1])); w(30, num(0)); w(11, num(L[2])); w(21, num(L[3])); w(31, num(0)); }
    }
  }
  // multiline text drawn as single-line TEXT records (one per line / formatting run)
  function writeRuns(t, col) {
    let runs = [];
    try { runs = AN.textRuns(t, doc); } catch (_) { runs = []; }
    for (const r of runs) {
      if (!r.text || !r.text.trim()) continue;
      writeText({ x: r.x, y: r.y, h: r.h, rot: r.rot, text: r.text, just: r.align === 'center' ? 'C' : r.align === 'right' ? 'R' : 'L', width: r.wf, oblique: r.obl, style: t.style },
        null, r.color >= 1 && r.color <= 255 ? r.color : col);
    }
  }

  // BLOCKS
  w(0, 'SECTION'); w(2, 'BLOCKS');
  for (const sp of ['*MODEL_SPACE', '*PAPER_SPACE']) {
    w(0, 'BLOCK'); w(8, '0'); w(2, sp); w(70, 0); w(10, num(0)); w(20, num(0)); w(30, num(0)); w(3, sp); w(1, '');
    w(0, 'ENDBLK'); w(8, '0');
  }
  for (const { name, g, dp } of dimInfo.values()) {
    w(0, 'BLOCK'); w(8, '0'); w(2, name); w(70, 1); w(10, num(0)); w(20, num(0)); w(30, num(0)); w(3, name); w(1, '');
    writeShapes(g, (t, col) => { w(0, t); w(8, '0'); w(62, col); });
    if (g.text && g.text.text) writeText({ ...g.text, align: g.text.align || 'center' }, null, g.colors && g.colors.text);
    for (const p of [dp.d10, dp.d13, dp.d14, dp.d15]) if (p) { w(0, 'POINT'); w(8, defptsLayer); w(62, 0); w(10, num(p[0])); w(20, num(p[1])); w(30, num(0)); }
    w(0, 'ENDBLK'); w(8, '0');
  }
  for (const [ae, { name }] of annInfo) {
    w(0, 'BLOCK'); w(8, '0'); w(2, name); w(70, 1); w(10, num(0)); w(20, num(0)); w(30, num(0)); w(3, name); w(1, '');
    if (ae.type === 'mtext') writeRuns(ae, 0);
    else {
      let g = null; try { g = AN.mleaderGeometry(ae, doc); } catch (_) { g = null; }
      if (g) { writeShapes(g, (t, col) => { w(0, t); w(8, '0'); w(62, col); }); if (g.text) writeRuns(g.text, 0); }
    }
    w(0, 'ENDBLK'); w(8, '0');
  }
  for (const [he, { name }] of hatchInfo) {
    w(0, 'BLOCK'); w(8, '0'); w(2, name); w(70, 1); w(10, num(0)); w(20, num(0)); w(30, num(0)); w(3, name); w(1, '');
    const head = t => { w(0, t); w(8, '0'); w(6, 'CONTINUOUS'); w(62, 0); };
    let r = null;
    try { r = hatchSegments(he, doc, { maxSegs: 200000 }); } catch (_) { r = null; }
    if (r && r.solid) {
      for (const t of solidTrapezoids(he.loops)) {
        head('SOLID'); // R12 SOLID corner order: 1, 2, then 4, 3
        w(10, num(t[0][0])); w(20, num(t[0][1])); w(30, num(0));
        w(11, num(t[1][0])); w(21, num(t[1][1])); w(31, num(0));
        w(12, num(t[3][0])); w(22, num(t[3][1])); w(32, num(0));
        w(13, num(t[2][0])); w(23, num(t[2][1])); w(33, num(0));
      }
    } else if (r) {
      const S = r.segs;
      for (let i = 0; i < r.count; i++) {
        const x1 = S[i * 4], y1 = S[i * 4 + 1], x2 = S[i * 4 + 2], y2 = S[i * 4 + 3];
        if (x1 === x2 && y1 === y2) { head('POINT'); w(10, num(x1)); w(20, num(y1)); w(30, num(0)); continue; }
        head('LINE'); w(10, num(x1)); w(20, num(y1)); w(30, num(0)); w(11, num(x2)); w(21, num(y2)); w(31, num(0));
      }
    }
    w(0, 'ENDBLK'); w(8, '0');
  }
  for (const [name, b] of Object.entries(blocks)) {
    const bn = blockName(name);
    const base = b.base || [0, 0];
    w(0, 'BLOCK'); w(8, '0'); w(2, bn); w(70, bn.startsWith('*') ? 1 : 0);
    w(10, num(base[0])); w(20, num(base[1])); w(30, num(0)); w(3, bn); w(1, '');
    (b.ents || []).forEach(writeEnt);
    w(0, 'ENDBLK'); w(8, '0');
  }
  w(0, 'ENDSEC');

  // ENTITIES
  w(0, 'SECTION'); w(2, 'ENTITIES');
  (doc.ents || []).forEach(writeEnt);
  if (lay1) {
    inPaper = true;
    writeViewports(w, lay1, layerName, num);
    paperList.forEach(writeEnt);
    inPaper = false;
  }
  w(0, 'ENDSEC');
  w(0, 'EOF');
  return out.join('\r\n') + '\r\n';
}

// Arrow triangle: tip at a.p, pointing along a.ang, body extends backwards.
export function arrowTri(a, size) {
  const c = Math.cos(a.ang), s = Math.sin(a.ang);
  const bx = a.p[0] - c * size, by = a.p[1] - s * size, hw = size / 6;
  return [[a.p[0], a.p[1]], [bx - s * hw, by + c * hw], [bx + s * hw, by - c * hw]];
}
