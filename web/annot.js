// 2DCAD annotation core: text styles, justification, multiline text layout, dimension styles and
// number formatting, arrowheads, angular sectors and multileader geometry. Pure ES module, no imports, no DOM.
// Angles are radians (CCW from +X). Text height = capital-letter height, as in CAD programs.
import * as SF from './strokefont.js';

const TAU = Math.PI * 2;
export const CAP = 0.718;        // capital height as a fraction of the font em (Helvetica / Arial)
export const DESC = 0.3;         // descender depth (bottom justification) as a fraction of text height
export const LINE_STEP = 5 / 3;  // baseline-to-baseline spacing for multiline text, times the text height
export const STD = 'Standard';

const norm = (a) => { a %= TAU; if (a < 0) a += TAU; return a; };
const hyp = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const angOf = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
const polar = (c, r, a) => [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];

export function findKey(map, name) {
  if (!map || name == null) return undefined;
  if (Object.prototype.hasOwnProperty.call(map, name)) return name;
  const u = String(name).toUpperCase();
  return Object.keys(map).find((k) => k.toUpperCase() === u);
}

// ---------------------------------------------------------------- glyph widths (Helvetica metrics, 1/1000 em)

const HW = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,
  1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,
  333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const HW_HI = { 0xb0: 400, 0xb1: 584, 0xd8: 778, 0xf8: 611, 0xb2: 333, 0xb3: 333, 0xb5: 556, 0xd7: 584, 0xa0: 278, 0x2300: 778 };

/** 'sans' | 'serif' | 'mono' for any font name (style font, DXF font file or family). */
export function fontKind(font) {
  const f = String(font || 'sans').toLowerCase();
  if (/sans/.test(f)) return 'sans';
  if (f === 'mono' || /cour|mono|consol|lucida console/.test(f)) return 'mono';
  if (f === 'serif' || /times|romanc|romand|romant|serif|georgia|garamond|cambria|book|italic\b/.test(f)) return 'serif';
  return 'sans';
}
/** CSS font-family list for a style font. */
export function fontCss(font) {
  const f = String(font || 'sans');
  const k = f.toLowerCase();
  if (k === 'sans') return 'Arial, Helvetica, sans-serif';
  if (shxFactor(k)) return /^monotxt/.test(k) ? '"Courier New", monospace' : '"Segoe UI Light", "Helvetica Neue", Arial, sans-serif'; // a light single weight stands in for the stroke fonts
  if (k === 'serif') return '"Times New Roman", Times, serif';
  if (k === 'mono') return '"Courier New", Courier, monospace';
  const fam = f.replace(/\.(shx|ttf|otf|ttc)$/i, '').replace(/["\\]/g, '');
  const tail = fontKind(f) === 'serif' ? '"Times New Roman", serif' : fontKind(f) === 'mono' ? '"Courier New", monospace' : 'Arial, sans-serif';
  return /\.shx$/i.test(f) ? tail : `"${fam}", ${tail}`;
}
export function charW(cp, kind = 'sans') {
  if (kind === 'mono') return 600;
  let w = cp >= 32 && cp <= 126 ? HW[cp - 32] : (HW_HI[cp] || (cp >= 0x2e80 ? 1000 : 556));
  if (kind === 'serif') w *= 0.92;
  return w;
}
/** Estimated drawn width of str at cap height h with width factor wf. */
export function strWidth(str, h, font = 'sans', wf = 1) {
  const sk = SF.strokeKind(font); if (sk) return SF.strokeWidth(str, h, (wf > 0 ? wf : 1) * SF.strokeFactor(font), sk === 'mono');
  const kind = shxFactor(font) && /^monotxt/i.test(String(font)) ? 'mono' : fontKind(font);
  let w = 0;
  for (const ch of String(str)) w += charW(ch.codePointAt(0), kind);
  return (w / 1000) * (h / CAP) * (wf > 0 ? wf : 1) * (shxFactor(font) || 1);
}
/** SHX font names drafters use, drawn with a light single-weight sans whose advance is stretched to about their widths (our own estimates). */
export const SHX_WIDTH = { txt: 1.12, simplex: 1.0, romans: 1.0, romand: 1.03, romanc: 1.03, isocp: 0.9, isocp2: 0.9, isoct: 0.92, iso: 0.9, monotxt: 1, complex: 1.04, italic: 1.0, gothice: 1.1, scripts: 1.0, gdt: 1.0, bigfont: 1 };
/** Width factor for an SHX-like font name (0 when the name is no stroke font). */
export function shxFactor(font) { const k = String(font || '').toLowerCase().replace(/\.shx$/, ''); return Object.prototype.hasOwnProperty.call(SHX_WIDTH, k) ? SHX_WIDTH[k] : 0; }

/** %%d degree, %%p plus/minus, %%c diameter, %%nnn character code, %%% percent; %%u/%%o/%%k toggles dropped. */
export function decodeSpecial(s) {
  return String(s == null ? '' : s)
    .replace(/%%%/g, '\u0001')
    .replace(/%%[cC]/g, '\u00d8').replace(/%%[dD]/g, '\u00b0').replace(/%%[pP]/g, '\u00b1')
    .replace(/%%(\d{3})/g, (_, n) => String.fromCharCode(+n))
    .replace(/%%[uUoOkK]/g, '')
    .replace(/\\U\+([0-9a-fA-F]{4})/g, (_, x) => String.fromCharCode(parseInt(x, 16)))
    .replace(/\u0001/g, '%');
}

// ---------------------------------------------------------------- text styles

export const TEXTSTYLE_DEFAULT = { font: 'sans', height: 0, width: 1, oblique: 0 };
export function defaultTextStyles() { return { [STD]: { ...TEXTSTYLE_DEFAULT } }; }
export function textStyleNames(doc) {
  const n = Object.keys((doc && doc.textStyles) || {});
  return n.some((k) => k.toUpperCase() === STD.toUpperCase()) ? n : [STD, ...n];
}
/** Resolved text style (an entity without a style uses Standard). */
export function textStyleOf(doc, name) {
  const m = (doc && doc.textStyles) || {};
  const k = findKey(m, name || STD) ?? findKey(m, STD);
  const s = { ...TEXTSTYLE_DEFAULT, ...(k != null ? m[k] : {}) };
  s.name = k ?? STD;
  return s;
}

// ---------------------------------------------------------------- justification

export const JUSTS = ['L', 'C', 'R', 'A', 'M', 'F', 'TL', 'TC', 'TR', 'ML', 'MC', 'MR', 'BL', 'BC', 'BR'];
export const JUST_NAMES = { L: 'Left', C: 'Center', R: 'Right', A: 'Align', M: 'Middle', F: 'Fit', TL: 'Top Left', TC: 'Top Center', TR: 'Top Right',
  ML: 'Middle Left', MC: 'Middle Center', MR: 'Middle Right', BL: 'Bottom Left', BC: 'Bottom Center', BR: 'Bottom Right' };

export function textJust(e) {
  const j = e && e.just != null ? String(e.just).toUpperCase() : '';
  if (JUSTS.includes(j)) return j;
  return e && e.align === 'center' ? 'C' : e && e.align === 'right' ? 'R' : 'L';
}
export function justAlign(j) {
  if (j === 'A' || j === 'F') return 'left';
  if (j === 'M') return 'center';
  const c = j.length === 2 ? j[1] : j;
  return c === 'C' ? 'center' : c === 'R' ? 'right' : 'left';
}
/** Baseline offset (along the text's up direction) from the justification point. */
export function justBaseline(j, h) {
  if (j.length === 2) return j[0] === 'T' ? -h : j[0] === 'M' ? -h / 2 : DESC * h;
  return j === 'M' ? -h / 2 : 0;
}
export function justToDxf(j) {
  const i = ['L', 'C', 'R', 'A', 'M', 'F'].indexOf(j);
  if (i >= 0) return [i, 0];
  return [{ L: 0, C: 1, R: 2 }[j[1]], { T: 3, M: 2, B: 1 }[j[0]]];
}
export function dxfToJust(h72, v73) {
  h72 = h72 | 0; v73 = v73 | 0;
  if (!v73 || h72 >= 3) return ['L', 'C', 'R', 'A', 'M', 'F'][h72] || 'L';
  return ({ 3: 'T', 2: 'M', 1: 'B' }[v73] || 'B') + (['L', 'C', 'R'][h72] || 'L');
}
/** Keep the legacy align field in step with just. */
export function alignOf(j) { return justAlign(j); }

// ---------------------------------------------------------------- runs (what renderers draw)
// run: {x,y (baseline point at the run's align position), h, rot, text, align:'left'|'center'|'right',
//       wf (width factor), obl (oblique, radians), font, fitW? (exact width in drawing units), color?, ul?, bold?, italic?}

export function runWidth(r) { return r.fitW != null ? r.fitW : strWidth(r.text, r.h, r.font, r.wf); }
export function runCorners(r, minW = 0) {
  const W = Math.max(runWidth(r), minW);
  const x0 = r.align === 'center' ? -W / 2 : r.align === 'right' ? -W : 0;
  const c = Math.cos(r.rot || 0), s = Math.sin(r.rot || 0);
  return [[x0, 0], [x0 + W, 0], [x0 + W, r.h], [x0, r.h]].map(([u, v]) => [r.x + u * c - v * s, r.y + u * s + v * c]);
}

function singleRuns(ent, doc) {
  const st = textStyleOf(doc, ent.style);
  const font = st.font;
  let h = +ent.h > 0 ? +ent.h : st.height > 0 ? st.height : 2.5;
  let wf = +ent.width > 0 ? +ent.width : st.width > 0 ? st.width : 1;
  const obl = ent.oblique != null ? +ent.oblique || 0 : +st.oblique || 0;
  const j = textJust(ent);
  let rot = +ent.rot || 0;
  const x = +ent.x || 0, y = +ent.y || 0;
  const lines = decodeSpecial(ent.text).split('\n');
  let fitW;
  if ((j === 'A' || j === 'F') && ent.ax != null && ent.ay != null) {
    const L = Math.hypot(ent.ax - x, ent.ay - y);
    if (L > 1e-12) {
      rot = Math.atan2(ent.ay - y, ent.ax - x);
      const W = strWidth(lines[0], h, font, wf);
      if (W > 0) { if (j === 'A') h *= L / W; else wf *= L / W; }
      fitW = L;
    }
  }
  const align = justAlign(j);
  const c = Math.cos(rot), s = Math.sin(rot);
  return lines.map((t, i) => {
    const up = justBaseline(j, h) - i * LINE_STEP * h;
    const r = { x: x - s * up, y: y + c * up, h, rot, text: t, align, wf, obl, font };
    if (st.bold) r.bold = true;
    if (st.italic) r.italic = true;
    if ((ent.gen & 2) || st.backward) r.mx = true; // backwards (text generation flag 2 or the style's effect)
    if ((ent.gen & 4) || st.upside) r.my = true; // upside down (flag 4)
    if (fitW != null && i === 0) r.fitW = fitW;
    return r;
  });
}

/** Runs for a text or mtext entity (or a dimension / leader text object shaped like one). */
export function textRuns(ent, doc) {
  if (!ent) return [];
  const runs = ent.type === 'mtext' ? mtextLayout(ent, doc).runs : singleRuns(ent, doc);
  return ent.mirrorX ? runs.map((r) => ({ ...r, mx: !r.mx })) : runs; // MIRRTEXT 1: drawn as a mirror image
}
/** Pick / extents boxes (4-corner quads) for text and mtext. */
export function textBoxes(ent, doc) {
  if (ent.type === 'mtext') return [mtextLayout(ent, doc).frame];
  return singleRuns(ent, doc).map((r) => runCorners(r, r.h * 0.5));
}

// ---------------------------------------------------------------- multiline text

/** Parse multiline text codes into paragraphs of formatted segments. */
export function parseMtext(src, base = {}) {
  const s = String(src == null ? '' : src);
  const paras = [[]];
  let cur = { h: 2.5, color: null, ul: false, font: 'sans', bold: false, italic: false, wf: 1, obl: 0, ...base };
  const stack = [];
  let buf = '';
  const flush = () => { if (buf) { paras[paras.length - 1].push({ ...cur, text: decodeSpecial(buf) }); buf = ''; } };
  const set = (patch) => { flush(); cur = { ...cur, ...patch }; };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\n') { flush(); paras.push([]); continue; }
    if (ch === '\r') continue;
    if (ch === '{') { flush(); stack.push(cur); continue; }
    if (ch === '}') { flush(); if (stack.length) cur = stack.pop(); continue; }
    if (ch !== '\\' || i === s.length - 1) { buf += ch; continue; }
    const k = s[++i];
    const arg = () => { const e = s.indexOf(';', i + 1); const v = e < 0 ? s.slice(i + 1) : s.slice(i + 1, e); i = e < 0 ? s.length : e; return v; };
    switch (k) {
      case 'P': case 'N': case 'X': flush(); paras.push([]); break;
      case '~': buf += '\u00a0'; break;
      case '\\': case '{': case '}': buf += k; break;
      case 'L': set({ ul: true }); break;
      case 'l': set({ ul: false }); break;
      case 'O': case 'o': case 'K': case 'k': break;
      case 'H': { const v = arg(); const n = parseFloat(v); if (n > 0) set({ h: /x\s*$/i.test(v) ? cur.h * n : n }); break; }
      case 'C': { const n = parseInt(arg(), 10); if (n >= 0 && n <= 257) set({ color: n >= 1 && n <= 255 ? n : null }); break; }
      case 'c': arg(); break;
      case 'F': case 'f': {
        const parts = arg().split('|');
        const fam = parts[0].trim();
        set({ font: fam || cur.font, bold: parts.includes('b1'), italic: parts.includes('i1') });
        break;
      }
      case 'Q': { const n = parseFloat(arg()); if (isFinite(n)) set({ obl: (n * Math.PI) / 180 }); break; }
      case 'W': { const n = parseFloat(arg()); if (n > 0) set({ wf: n }); break; }
      case 'T': case 'A': case 'p': arg(); break;
      case 'S': { const v = arg(); buf += v.replace(/\\(.)/g, '$1').replace(/[\^#]/, '/').trim(); break; }
      case 'U':
        if (s[i + 1] === '+' && /^[0-9a-fA-F]{4}$/.test(s.slice(i + 2, i + 6))) { buf += String.fromCharCode(parseInt(s.slice(i + 2, i + 6), 16)); i += 5; }
        else buf += 'U';
        break;
      default: buf += k;
    }
  }
  flush();
  return paras;
}
/** Plain text of multiline text: paragraphs joined with \n, codes removed. */
export function mtextPlain(src) { return parseMtext(src).map((p) => p.map((g) => g.text).join('')).join('\n'); }

const sameFmt = (a, b) => a.h === b.h && a.color === b.color && a.ul === b.ul && a.font === b.font && a.bold === b.bold && a.italic === b.italic && a.wf === b.wf && a.obl === b.obl;

// layouts are cached per entity object (entities are replaced, never mutated) and text style table
const layoutCache = new WeakMap();
/** Layout of an mtext entity: wrapped lines, runs and the frame (4 corners). */
export function mtextLayout(ent, doc) {
  const ts = (doc && doc.textStyles) || null;
  const hit = layoutCache.get(ent);
  if (hit && hit.ts === ts && hit.text === ent.text && hit.x === ent.x && hit.y === ent.y && hit.h === ent.h && hit.w === ent.w && hit.rot === ent.rot && hit.attach === ent.attach && hit.style === ent.style && hit.ls === ent.lineSpacing) return hit.res;
  const res = layoutMtext(ent, doc);
  layoutCache.set(ent, { ts, text: ent.text, x: ent.x, y: ent.y, h: ent.h, w: ent.w, rot: ent.rot, attach: ent.attach, style: ent.style, ls: ent.lineSpacing, res });
  return res;
}
function layoutMtext(ent, doc) {
  const st = textStyleOf(doc, ent.style);
  const h = +ent.h > 0 ? +ent.h : st.height > 0 ? st.height : 2.5;
  const base = { h, color: null, ul: false, font: st.font, bold: !!st.bold, italic: !!st.italic, wf: st.width > 0 ? st.width : 1, obl: +st.oblique || 0 };
  const paras = parseMtext(ent.text, base);
  const W = +ent.w > 0 ? +ent.w : 0;
  const lines = [];
  for (const p of paras) {
    let line = { segs: [], width: 0 };
    for (const sg of p) {
      const pieces = sg.text.match(/[^ ]+ *| +/g) || [];
      for (const pc of pieces) {
        const core = pc.replace(/ +$/, '');
        const wCore = strWidth(core, sg.h, sg.font, sg.wf);
        if (W && line.segs.length && core && line.width + wCore > W * (1 + 1e-9)) { lines.push(line); line = { segs: [], width: 0 }; }
        if (!line.segs.length && !core && lines.length && lines[lines.length - 1].para === p) continue; // spaces at a wrap
        const last = line.segs[line.segs.length - 1];
        if (last && sameFmt(last, sg)) last.text += pc; else line.segs.push({ ...sg, text: pc });
        line.width += strWidth(pc, sg.h, sg.font, sg.wf);
        line.para = p;
      }
    }
    line.para = p;
    lines.push(line);
  }
  for (const L of lines) {
    const last = L.segs[L.segs.length - 1];
    if (last) { const t = last.text.replace(/ +$/, ''); L.width -= strWidth(last.text.slice(t.length), last.h, last.font, last.wf); last.text = t; }
    if (L.segs.length && !L.segs[L.segs.length - 1].text) L.segs.pop();
    L.maxH = L.segs.reduce((m, g) => Math.max(m, g.h), 0) || h;
    delete L.para;
  }
  const lsf = +ent.lineSpacing > 0 ? +ent.lineSpacing : 1;
  const bases = [];
  let yb = -lines[0].maxH;
  bases.push(yb);
  for (let k = 1; k < lines.length; k++) { yb -= lsf * LINE_STEP * Math.max(h, lines[k].maxH); bases.push(yb); }
  let H = -yb + DESC * lines[lines.length - 1].maxH;
  // columns (MTEXT Columns): lines that run past the column height continue at the top of the next column
  const colH = +ent.colH > 0 && W > 0 ? +ent.colH : 0, gapC = ent.colGap != null ? +ent.colGap : 5 * h;
  const colOf = lines.map(() => 0); let nCols = 1;
  if (colH) {
    let ci = 0, off = 0;
    for (let k = 0; k < lines.length; k++) {
      if (k > 0 && -(bases[k] - off) + DESC * lines[k].maxH > colH) { ci++; off = bases[k] + lines[k].maxH; }
      colOf[k] = ci; bases[k] -= off;
    }
    nCols = ci + 1; H = colH;
  }
  const att = Math.min(9, Math.max(1, (ent.attach | 0) || 1));
  const col = (att - 1) % 3, row = Math.floor((att - 1) / 3);
  const dy = row === 0 ? 0 : row === 1 ? H / 2 : H;
  const maxW = lines.reduce((m, L) => Math.max(m, L.width), 0);
  const boxW = W || maxW, frameW = nCols > 1 ? nCols * boxW + (nCols - 1) * gapC : boxW;
  const lx = col === 0 ? 0 : col === 1 ? -boxW / 2 : -boxW;
  const rot = +ent.rot || 0, c = Math.cos(rot), s = Math.sin(rot);
  const X = +ent.x || 0, Y = +ent.y || 0;
  const w2 = (u, v) => [X + u * c - v * s, Y + u * s + v * c];
  const runs = [];
  const align = ['left', 'center', 'right'][col];
  lines.forEach((L, k) => {
    const v = bases[k] + dy, xo = colOf[k] * (boxW + gapC);
    if (L.segs.length === 1) {
      const g = L.segs[0], p = w2(xo, v);
      runs.push(segRun(g, p, rot, align));
      return;
    }
    let u = xo + (col === 0 ? 0 : col === 1 ? -L.width / 2 : -L.width);
    for (const g of L.segs) {
      const p = w2(u, v);
      runs.push(segRun(g, p, rot, 'left'));
      u += strWidth(g.text, g.h, g.font, g.wf);
    }
  });
  const frame = [w2(lx, dy - H), w2(lx + frameW, dy - H), w2(lx + frameW, dy), w2(lx, dy)];
  return { lines, runs, frame, height: H, width: frameW, ...(nCols > 1 ? { columns: nCols } : {}) };
}
function segRun(g, p, rot, align) {
  const r = { x: p[0], y: p[1], h: g.h, rot, text: g.text, align, wf: g.wf, obl: g.obl, font: g.font };
  if (g.color != null) r.color = g.color;
  if (g.ul) r.ul = true;
  if (g.bold) r.bold = true;
  if (g.italic) r.italic = true;
  return r;
}

// ---------------------------------------------------------------- dimension styles

export const DIMSTYLE_DEFAULT = {
  textH: 2.5, arrow: 2.5, arrowType: 'closed', ext: 1.25, gap: 0.625, dec: 2, adec: 0, dimscale: 1,
  textPos: 'above', textColor: 0, dimColor: 0, extColor: 0, // DIMCLRT / DIMCLRD / DIMCLRE: ByBlock
  prefix: '', suffix: '', unit: 'decimal', lfac: 1,
  dimtih: false, dimtoh: false, dli: 3.75, zin: 0, txsty: STD,
  dimalt: false, altf: 25.4, altd: 2, altu: 'decimal', apost: '', altz: 0,
};
/** System variable name -> style key (and value kind). */
export const DIMVARS = {
  DIMSCALE: ['dimscale', 'num+'], DIMTXT: ['textH', 'num+'], DIMASZ: ['arrow', 'num0'], DIMDEC: ['dec', 'int8'], DIMADEC: ['adec', 'int8'],
  DIMEXE: ['ext', 'num0'], DIMEXO: ['gap', 'num0'], DIMGAP: ['dimgap', 'num0'], DIMLFAC: ['lfac', 'num'], DIMDLI: ['dli', 'num0'],
  DIMTIH: ['dimtih', 'bool'], DIMTOH: ['dimtoh', 'bool'], DIMTAD: ['textPos', 'tad'], DIMCLRD: ['dimColor', 'color'], DIMCLRE: ['extColor', 'color'],
  DIMCLRT: ['textColor', 'color'], DIMLUNIT: ['unit', 'unit'], DIMBLK: ['arrowType', 'arrow'], DIMZIN: ['zin', 'int8'], DIMTXSTY: ['txsty', 'str'],
  DIMPOST: ['post', 'post'], DIMDSEP: ['dsep', 'sep'], DIMLWD: ['dimlwd', 'lw'], DIMLWE: ['extlwd', 'lw'],
  DIMALT: ['dimalt', 'bool'], DIMALTF: ['altf', 'num'], DIMALTD: ['altd', 'int8'], DIMALTU: ['altu', 'unit'], DIMAPOST: ['apost', 'raw'], DIMALTZ: ['altz', 'int8'],
  DIMTOL: ['tol', 'bool'], DIMLIM: ['lim', 'bool'], DIMTP: ['tp', 'any'], DIMTM: ['tm', 'any'], DIMTDEC: ['tdec', 'int8'],
  // the rest of the dimension variables a drafter types at the Command prompt (kept on the style, written to DXF where we can)
  DIMTIX: ['tix', 'bool'], DIMSOXD: ['soxd', 'bool'], DIMSE1: ['se1', 'bool'], DIMSE2: ['se2', 'bool'], DIMSD1: ['sd1', 'bool'], DIMSD2: ['sd2', 'bool'],
  DIMTVP: ['tvp', 'any'], DIMJUST: ['just', 'i0-4'], DIMTFAC: ['tfac', 'num+'], DIMRND: ['rnd', 'num0'], DIMAUNIT: ['aunit', 'i0-4'], DIMAZIN: ['azin', 'i0-3'],
  DIMTMOVE: ['tmove', 'i0-2'], DIMATFIT: ['atfit', 'i0-3'], DIMFRAC: ['frac', 'i0-2'], DIMLDRBLK: ['ldrblk', 'arrow'], DIMTOLJ: ['tolj', 'i0-2'], DIMTZIN: ['tzin', 'int8'],
  DIMUPT: ['upt', 'bool'], DIMFXL: ['fxl', 'num0'], DIMFXLON: ['fxlon', 'bool'], DIMTFILL: ['tfill', 'i0-2'], DIMTFILLCLR: ['tfillclr', 'color'], DIMARCSYM: ['arcsym', 'i0-2'],
  DIMJOGANG: ['jogang', 'any'], DIMLTYPE: ['ltype', 'raw'], DIMLTEX1: ['ltex1', 'raw'], DIMLTEX2: ['ltex2', 'raw'], DIMTXTDIRECTION: ['txtdir', 'bool'], DIMTSZ: ['tsz', 'num0'],
  DIMBLK1: ['blk1', 'arrow'], DIMBLK2: ['blk2', 'arrow'], DIMSAH: ['sah', 'bool'], DIMTOFL: ['tofl', 'bool'], DIMSHO: ['sho', 'bool'], DIMALTRND: ['altrnd', 'num0'],
  DIMALTTD: ['alttd', 'int8'], DIMALTTZ: ['alttz', 'int8'],
};
/** AutoCAD's defaults for the variables above where a metric drawing differs from "unset". */
export const DIMVAR_DEFAULTS = { tix: false, soxd: false, se1: false, se2: false, sd1: false, sd2: false, tvp: 0, just: 0, tfac: 1, rnd: 0, aunit: 0, azin: 0, tmove: 0, atfit: 3, frac: 0, ldrblk: 'closed', tolj: 0, tzin: 8, upt: false, fxl: 1, fxlon: false, tfill: 0, tfillclr: 0, arcsym: 0, jogang: 45, ltype: '', ltex1: '', ltex2: '', txtdir: false, tsz: 0, blk1: 'closed', blk2: 'closed', sah: false, tofl: true, sho: true, altrnd: 0, alttd: 2, alttz: 0, cen: 2.5, tp: 0, tm: 0, tol: false, lim: false, tdec: 2 };
/** Tolerance display of a style: 'none' | 'symmetrical' | 'deviation' | 'limits'. */
export function tolMode(st) { if (st.lim) return 'limits'; if (!st.tol) return 'none'; return Math.abs((st.tp || 0) - (st.tm || 0)) < 1e-12 ? 'symmetrical' : 'deviation'; }
/** Set a style's tolerance display the way the dialog does: mode plus upper / lower values. */
export function setTolMode(st, mode, tp, tm) {
  const s = { ...st, tol: false, lim: false };
  if (tp != null) s.tp = Math.abs(tp);
  if (tm != null) s.tm = Math.abs(tm);
  if (mode === 'symmetrical') { s.tol = true; s.tm = s.tp ?? 0; }
  else if (mode === 'deviation') s.tol = true;
  else if (mode === 'limits') s.lim = true;
  return s;
}
/** A linear value with the style's tolerance: 50.00 ±0.10, 50.00 +0.10/-0.05, or limits 50.10/49.95. */
export function formatTol(v, st = {}) {
  const tp = st.tp || 0, tm = st.tm || 0;
  const tdec = st.tdec == null ? st.dec : st.tdec;
  const ft = (x) => formatLinear(x, { ...st, dec: tdec, lfac: 1 });
  if (st.lim) { const k = st.lfac || 1; return `${formatLinear(v + tp / k, st)}/${formatLinear(v - tm / k, st)}`; }
  const main = formatLinear(v, st);
  if (!st.tol) return main;
  if (Math.abs(tp - tm) < 1e-12) return `${main} \u00b1${ft(tp)}`;
  return `${main} +${ft(tp)}/-${ft(tm)}`;
}
export const UNITS = ['decimal', 'architectural', 'engineering', 'fractional', 'scientific'];
export const ARROWS = ['closed', 'blank', 'closedline', 'dot', 'arch', 'tick', 'open', 'origin', 'origin2', 'right', 'open30', 'dotsmall', 'dotblank', 'small', 'box', 'boxfilled', 'datum', 'datumfilled', 'integral', 'none'];
/** Display names of the arrowheads (our own wording), in list order. */
export const ARROW_NAMES = { closed: 'Closed filled', blank: 'Closed blank', closedline: 'Closed', dot: 'Dot', arch: 'Architectural tick', tick: 'Oblique', open: 'Open', origin: 'Origin indicator', origin2: 'Origin indicator 2', right: 'Right angle', open30: 'Open 30', dotsmall: 'Dot small', dotblank: 'Dot blank', small: 'Dot small blank', box: 'Box', boxfilled: 'Box filled', datum: 'Datum triangle', datumfilled: 'Datum triangle filled', integral: 'Integral', none: 'None' };
/** The DXF block name stored for an arrowhead ('' = the default closed filled one). */
export const ARROW_BLOCKS = { closed: '', blank: '_CLOSEDBLANK', closedline: '_CLOSED', dot: '_DOT', arch: '_ARCHTICK', tick: '_OBLIQUE', open: '_OPEN', origin: '_ORIGIN', origin2: '_ORIGIN2', right: '_OPEN90', open30: '_OPEN30', dotsmall: '_DOTSMALL', dotblank: '_DOTBLANK', small: '_SMALL', box: '_BOXBLANK', boxfilled: '_BOXFILLED', datum: '_DATUMBLANK', datumfilled: '_DATUMFILLED', integral: '_INTEGRAL', none: '_NONE' };

export function dimStyleNames(doc) {
  const n = Object.keys((doc && doc.dimStyles) || {});
  return n.some((k) => k.toUpperCase() === STD.toUpperCase()) ? n : [STD, ...n];
}
/** Resolved (unscaled) dimension style for a dim entity: defaults <- doc.dimStyle (older files) <- named style <- ent.ov. */
export function dimStyleOf(doc, ent) {
  const m = (doc && doc.dimStyles) || {};
  const k = findKey(m, (ent && ent.style) || STD) ?? findKey(m, STD);
  const st = { ...DIMSTYLE_DEFAULT, ...((doc && doc.dimStyle) || {}), ...(k != null ? m[k] : {}), ...((ent && ent.ov) || {}) };
  if (st.dimgap == null) st.dimgap = st.gap;
  st.name = k ?? STD;
  return st;
}
/** Sizes multiplied by DIMSCALE. */
export function dimScaled(st) {
  const k = st.dimscale > 0 ? st.dimscale : 1;
  return { ...st, textH: st.textH * k, arrow: st.arrow * k, ext: st.ext * k, gap: st.gap * k, dimgap: st.dimgap * k, dli: st.dli * k };
}
/** Set a system variable on a style object; returns the new style or throws a message string. */
export function setDimVar(style, varName, value) {
  const def = DIMVARS[String(varName).toUpperCase()];
  if (!def) throw `Unknown dimension variable ${varName}.`;
  const [key, kind] = def;
  const s = { ...style };
  const v = String(value).trim();
  const num = parseFloat(v);
  switch (kind) {
    case 'num+': if (!(num > 0)) throw 'Requires a value greater than zero.'; s[key] = num; break;
    case 'num0': if (!(num >= 0)) throw 'Requires zero or a positive value.'; s[key] = num; break;
    case 'num': if (!isFinite(num) || num === 0) throw 'Requires a non-zero number.'; s[key] = num; break;
    case 'int8': if (!(Number.isInteger(num) && num >= 0 && num <= 8)) throw 'Requires a whole number from 0 to 8.'; s[key] = num; break;
    case 'any': if (!isFinite(num) || v === '') throw 'Requires a number.'; s[key] = num; break;
    case 'bool': { const b = /^(on|1|yes|true)$/i.test(v) ? true : /^(off|0|no|false)$/i.test(v) ? false : null; if (b === null) throw 'Requires ON or OFF (1 or 0).'; s[key] = b; break; }
    case 'tad': s[key] = /^(0|off|centered|center|center)$/i.test(v) ? 'centered' : 'above'; break;
    case 'color': { const n = /^bylayer$/i.test(v) ? 256 : /^byblock$/i.test(v) ? 0 : parseInt(v, 10); if (!(n >= 0 && n <= 256)) throw 'Requires a color number 0-256, ByLayer or ByBlock.'; s[key] = n; break; }
    case 'unit': {
      const map = { 1: 'scientific', 2: 'decimal', 3: 'engineering', 4: 'architectural', 5: 'fractional', 6: 'decimal' };
      const u = map[v] || UNITS.find((x) => x.startsWith(v.toLowerCase()));
      if (!u || !v) throw 'Units: Decimal, Architectural, Engineering, Fractional, Scientific (or 1-5).';
      s[key] = u; break;
    }
    case 'arrow': {
      const t = arrowFromName(v);
      if (!t) throw `Arrowheads: ${Object.values(ARROW_NAMES).join(', ')}.`;
      s[key] = t; break;
    }
    case 'str': s[key] = v || STD; break;
    default: { const m = /^i(\d+)-(\d+)$/.exec(kind); if (m) { if (!(Number.isInteger(num) && num >= +m[1] && num <= +m[2])) throw `Requires an integer between ${m[1]} and ${m[2]}.`; s[key] = num; } }
    case 'raw': s[key] = v === '.' ? '' : v; break;
    case 'lw': { const n = /^bylayer$/i.test(v) ? -1 : /^byblock$/i.test(v) ? -2 : /^default$/i.test(v) ? -3 : parseInt(v, 10); if (!(Number.isInteger(n) && n >= -3 && n <= 211)) throw 'Requires -1 (ByLayer), -2 (ByBlock), -3 (Default) or a lineweight in mm x 100.'; s[key] = n; break; }
    case 'sep': { const ch = v === '' || v === '.' ? '.' : v.replace(/^"(.*)"$/, '$1').slice(0, 1); s[key] = ch === ',' || ch === ' ' ? ch : '.'; break; }
    case 'post': { const i = v.indexOf('<>'); if (i >= 0) { s.prefix = v.slice(0, i); s.suffix = v.slice(i + 2); } else { s.prefix = ''; s.suffix = v === '.' ? '' : v; } break; }
  }
  return s;
}
export function dimVarValue(style, varName) {
  const def = DIMVARS[String(varName).toUpperCase()];
  if (!def) return undefined;
  const [key, kind] = def;
  if (kind === 'post') return (style.prefix || style.suffix) ? `${style.prefix || ''}<>${style.suffix || ''}` : '';
  if (kind === 'bool') return style[key] ? 'ON' : 'OFF';
  if (kind === 'tad') return style[key] === 'centered' ? '0' : '1';
  if (kind === 'lw') return style[key] ?? -2;
  if (key === 'dimgap' && style.dimgap == null) return style.gap;
  if (style[key] === undefined && key in DIMVAR_DEFAULTS) return kind === 'bool' ? (DIMVAR_DEFAULTS[key] ? 'ON' : 'OFF') : DIMVAR_DEFAULTS[key];
  return style[key];
}
/** Arrowhead type from a typed word or a DXF block name. */
export function arrowFromName(name) {
  const raw = String(name || '').trim();
  const lc = raw.toLowerCase(); if (ARROWS.includes(lc)) return lc;
  if (raw === '.' || raw === '""') return 'closed'; // . for none: the default closed filled arrow
  for (const [k, v] of Object.entries(ARROW_NAMES)) if (v.toLowerCase() === lc) return k;
  const u = raw.toUpperCase().replace(/^_/, '');
  if (u === '' || u === 'CLOSEDFILLED' || u === 'C' || u === 'FILLED') return 'closed';
  for (const [k, v] of Object.entries(ARROW_BLOCKS)) if (v && v.slice(1) === u) return k;
  if (u === 'OPEN90') return 'right';
  if (/^OPEN|^O$/.test(u)) return 'open';
  if (/^ORIGIN/.test(u)) return 'origin';
  if (/^ARCH/.test(u)) return 'arch';
  if (/OBLIQUE|^TICK|^T$/.test(u)) return 'tick';
  if (/^DOT|^D$/.test(u)) return 'dot';
  if (/^BOX/.test(u)) return 'box';
  if (/^DATUM/.test(u)) return 'datum';
  if (u === 'NONE' || u === 'N') return 'none';
  return null;
}

// ---------------------------------------------------------------- number formatting

function trimZeros(s, zin) {
  if (zin & 8 && s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  if (zin & 4) s = s.replace(/^(-?)0\./, '$1.');
  return s;
}
function gcd(a, b) { while (b) [a, b] = [b, a % b]; return a; }
function frac(num, den) { const g = gcd(num, den) || 1; return `${num / g}/${den / g}`; }
// inch: text after feet (e.g. '0 1/2'); inchAlone: text when no feet are shown (e.g. '1/2')
function feetInches(feet, inch, inchZero, zin, inchAlone = inch) {
  zin = zin & 3;
  const showFeet = feet !== 0 || zin === 1 || zin === 2;
  const showInch = !inchZero || zin === 1 || zin === 3 || feet === 0;
  if (!showFeet) return `${inchAlone}"`;
  if (!showInch) return `${feet}'`;
  return `${feet}'-${inch}"`;
}
/** Format a length in the style's units (DIMLFAC applied). */
export function formatLinear(v, st = {}) {
  v *= st.lfac || 1;
  const dec = Math.min(8, Math.max(0, st.dec == null ? 2 : st.dec | 0));
  const neg = v < 0 ? '-' : '';
  const a = Math.abs(v);
  switch (st.unit) {
    case 'architectural': {
      const den = 2 ** dec;
      const n = Math.round(a * den);
      const feet = Math.floor(n / (12 * den)), rem = n - feet * 12 * den;
      const whole = Math.floor(rem / den), fr = rem % den;
      const inch = fr ? `${whole} ${frac(fr, den)}` : String(whole);
      return neg + feetInches(feet, inch, rem === 0, st.zin || 0, fr && !whole ? frac(fr, den) : inch);
    }
    case 'engineering': {
      let feet = Math.floor(a / 12), inch = +(a - feet * 12).toFixed(dec);
      if (inch >= 12) { feet++; inch = 0; }
      const s = trimZeros(inch.toFixed(dec), st.zin || 0);
      return neg + feetInches(feet, s, inch === 0, st.zin || 0);
    }
    case 'fractional': {
      const den = 2 ** dec;
      const n = Math.round(a * den), whole = Math.floor(n / den), fr = n % den;
      return neg + (fr ? (whole ? `${whole} ${frac(fr, den)}` : frac(fr, den)) : String(whole));
    }
    case 'scientific': return neg + a.toExponential(dec).replace(/e([+-])(\d)$/, 'E$10$2').replace('e', 'E');
    default: { const o = trimZeros(neg + a.toFixed(dec), st.zin || 0).replace(/^-(0(\.0*)?)$/, '$1'); return st.dsep && st.dsep !== '.' ? o.replace('.', st.dsep) : o; }
  }
}
/** Alternate units after the main value (DIMALT): ' [1.97]' with DIMALTF, DIMALTD, DIMALTU and DIMAPOST ('<>' marks the value). */
export function formatAlt(v, st = {}) {
  if (!st.dimalt) return '';
  const a = formatLinear(v * (st.altf > 0 ? st.altf : 25.4), { unit: st.altu || 'decimal', dec: st.altd ?? 2, zin: st.altz || 0, lfac: st.lfac || 1 });
  const post = st.apost || '';
  return ` [${post.includes('<>') ? post.replace('<>', a) : a + post}]`;
}
export function formatAngle(rad, st = {}) {
  const adec = Math.min(8, Math.max(0, st.adec == null ? 0 : st.adec | 0));
  return trimZeros(((rad * 180) / Math.PI).toFixed(adec), st.zin || 0) + '\u00b0';
}

// ---------------------------------------------------------------- arrowheads

/** Shapes for one arrowhead: tip at a.p pointing along a.ang. -> {fills:[[pts]], lines:[[x1,y1,x2,y2]]} */
export function arrowShapes(a, type = 'closed', size = 2.5) {
  const c = Math.cos(a.ang), s = Math.sin(a.ang), p = a.p;
  const back = (d, w) => [p[0] - c * d - s * w, p[1] - s * d + c * w];
  switch (type) {
    case 'none': return { fills: [], lines: [] };
    case 'open': {
      const b1 = back(size, size / 6), b2 = back(size, -size / 6);
      return { fills: [], lines: [[b1[0], b1[1], p[0], p[1]], [p[0], p[1], b2[0], b2[1]]] };
    }
    case 'tick': {
      const t = a.ang + Math.PI / 4, h = size / 2;
      const u = [Math.cos(t) * h, Math.sin(t) * h];
      return { fills: [], lines: [[p[0] - u[0], p[1] - u[1], p[0] + u[0], p[1] + u[1]]] };
    }
    case 'dot': case 'dotsmall': case 'dotblank': case 'small': case 'origin': case 'origin2': {
      const r = type === 'dotsmall' || type === 'small' ? size / 8 : type === 'origin' || type === 'origin2' ? size / 2 : size / 4, pts = [];
      for (let k = 0; k < 12; k++) pts.push(polar(p, r, (k * TAU) / 12));
      const ring = pts.map((a, i) => [a[0], a[1], pts[(i + 1) % 12][0], pts[(i + 1) % 12][1]]);
      if (type === 'dot' || type === 'dotsmall') return { fills: [pts], lines: [] };
      if (type === 'origin2') { const q2 = pts.map((a) => [p[0] + (a[0] - p[0]) * 0.6, p[1] + (a[1] - p[1]) * 0.6]); return { fills: [], lines: [...ring, ...q2.map((a, i) => [a[0], a[1], q2[(i + 1) % 12][0], q2[(i + 1) % 12][1]])] }; }
      return { fills: [], lines: ring };
    }
    case 'blank': case 'closedline': {
      const b1 = back(size, size / 6), b2 = back(size, -size / 6), L = [[p[0], p[1], b1[0], b1[1]], [b1[0], b1[1], b2[0], b2[1]], [b2[0], b2[1], p[0], p[1]]];
      if (type === 'closedline') { const b0 = back(size, 0); L.push([b0[0], b0[1], p[0], p[1]]); }
      return { fills: [], lines: L };
    }
    case 'arch': {
      const t = a.ang + Math.PI / 4, h = size / 2, u = [Math.cos(t) * h, Math.sin(t) * h], n = [-Math.sin(t) * size * 0.04, Math.cos(t) * size * 0.04];
      return { fills: [[[p[0] - u[0] - n[0], p[1] - u[1] - n[1]], [p[0] + u[0] - n[0], p[1] + u[1] - n[1]], [p[0] + u[0] + n[0], p[1] + u[1] + n[1]], [p[0] - u[0] + n[0], p[1] - u[1] + n[1]]]], lines: [] };
    }
    case 'right': case 'open30': {
      const w = type === 'right' ? size : Math.tan(Math.PI / 12) * size, b1 = back(size, w), b2 = back(size, -w);
      return { fills: [], lines: [[b1[0], b1[1], p[0], p[1]], [p[0], p[1], b2[0], b2[1]]] };
    }
    case 'box': case 'boxfilled': {
      const r = size / 4, Q = [[-r, -r], [r, -r], [r, r], [-r, r]].map(([x, y]) => [p[0] + x * c - y * s, p[1] + x * s + y * c]);
      return type === 'boxfilled' ? { fills: [Q], lines: [] } : { fills: [], lines: Q.map((v, i) => [v[0], v[1], Q[(i + 1) % 4][0], Q[(i + 1) % 4][1]]) };
    }
    case 'datum': case 'datumfilled': {
      const b1 = back(size, size / 2), b2 = back(size, -size / 2), T = [[p[0], p[1]], b1, b2];
      return type === 'datumfilled' ? { fills: [T], lines: [] } : { fills: [], lines: T.map((v, i) => [v[0], v[1], T[(i + 1) % 3][0], T[(i + 1) % 3][1]]) };
    }
    case 'integral': {
      const pts = []; for (let k = 0; k <= 12; k++) { const t = -1 + k / 6; pts.push(back(t * size / 2, Math.sin(t * Math.PI) * size / 6)); }
      return { fills: [], lines: pts.slice(1).map((v, i) => [pts[i][0], pts[i][1], v[0], v[1]]) };
    }
    default: return { fills: [[[p[0], p[1]], back(size, size / 6), back(size, -size / 6)]], lines: [] };
  }
}

// ---------------------------------------------------------------- angular dimensions

/** Sector measured by an angular dim {c, p1, p2, p3}: the side of the two rays that holds p3. -> {start, sweep, r1, r2, first} */
export function angularSector(ent) {
  const c = ent.c || [0, 0];
  const a1 = angOf(c, ent.p1), a2 = angOf(c, ent.p2), a3 = angOf(c, ent.p3 || ent.p2);
  let s = norm(a2 - a1); if (s < 1e-12) s = TAU;
  if (norm(a3 - a1) <= s + 1e-12) return { start: a1, sweep: s, r1: hyp(c, ent.p1), r2: hyp(c, ent.p2) };
  return { start: a2, sweep: TAU - s, r1: hyp(c, ent.p2), r2: hyp(c, ent.p1) };
}
/** Angular dim definition from two lines (endpoints) and the arc location: vertex + one point on each ray. null if parallel. */
export function angularFromLines(a1, b1, a2, b2, arcPt) {
  const d1 = [b1[0] - a1[0], b1[1] - a1[1]], d2 = [b2[0] - a2[0], b2[1] - a2[1]];
  const den = d1[0] * d2[1] - d1[1] * d2[0];
  const L1 = Math.hypot(...d1), L2 = Math.hypot(...d2);
  if (L1 < 1e-12 || L2 < 1e-12 || Math.abs(den) < 1e-12 * L1 * L2) return null;
  const t = ((a2[0] - a1[0]) * d2[1] - (a2[1] - a1[1]) * d2[0]) / den;
  const c = [a1[0] + d1[0] * t, a1[1] + d1[1] * t];
  const a3 = angOf(c, arcPt);
  const rayPt = (a, b, u) => {
    const cand = [a, b].filter((q) => (q[0] - c[0]) * u[0] + (q[1] - c[1]) * u[1] > 1e-9 * Math.max(1, Math.abs(c[0]), Math.abs(c[1])));
    if (cand.length) return cand.sort((p, q) => hyp(c, q) - hyp(c, p))[0].slice();
    const L = Math.max(hyp(c, a), hyp(c, b), 1e-6);
    return [c[0] + u[0] * L, c[1] + u[1] * L];
  };
  const u1 = [d1[0] / L1, d1[1] / L1], u2 = [d2[0] / L2, d2[1] / L2];
  for (const s1 of [1, -1]) for (const s2 of [1, -1]) {
    const u = [u1[0] * s1, u1[1] * s1], v = [u2[0] * s2, u2[1] * s2];
    const au = Math.atan2(u[1], u[0]), av = Math.atan2(v[1], v[0]);
    const sw = norm(av - au);
    if (sw <= Math.PI + 1e-12 && norm(a3 - au) <= sw + 1e-12) return { c, p1: rayPt(a1, b1, u), p2: rayPt(a2, b2, v) };
    const sw2 = norm(au - av);
    if (sw2 <= Math.PI + 1e-12 && norm(a3 - av) <= sw2 + 1e-12) return { c, p1: rayPt(a2, b2, v), p2: rayPt(a1, b1, u) };
  }
  return null;
}

// ---------------------------------------------------------------- multileader

/** Multileader geometry: {lines:[[x1,y1,x2,y2]], arrows:[{p,ang}], arrowType, arrowSize, text: mtext-like object|null}. */
/** A smooth curve through the points (Catmull-Rom, 8 steps a span). */
export function smoothPts(P) {
  const out = [P[0].slice()];
  for (let i = 0; i + 1 < P.length; i++) {
    const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(P.length - 1, i + 2)];
    for (let k = 1; k <= 8; k++) { const t = k / 8, t2 = t * t, t3 = t2 * t; out.push([0, 1].map((j) => 0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3))); }
  }
  return out;
}
export function mleaderGeometry(ent, doc) {
  const P = (ent.pts || []).filter((p) => Array.isArray(p));
  const h = +ent.h > 0 ? +ent.h : 2.5;
  const lines = [], arrows = [];
  const lt = ent.ltyp || 'straight'; // leader type: straight, spline (smoothed through the points) or none
  if (lt === 'spline' && P.length > 2) { const S = smoothPts(P); for (let i = 0; i + 1 < S.length; i++) lines.push([S[i][0], S[i][1], S[i + 1][0], S[i + 1][1]]); }
  else if (lt !== 'none') for (let i = 0; i + 1 < P.length; i++) if (hyp(P[i], P[i + 1]) > 0) lines.push([P[i][0], P[i][1], P[i + 1][0], P[i + 1][1]]);
  const asz = ent.arrow != null ? +ent.arrow : h;
  if (lt !== 'none' && P.length >= 2 && hyp(P[0], P[1]) > 0) arrows.push({ p: P[0].slice(), ang: angOf(lt === 'spline' && P.length > 2 ? smoothPts(P)[1] : P[1], P[0]) });
  if (Array.isArray(ent.legs) && P.length) { // extra leader lines (MLEADEREDIT Add leader) running to the same landing
    const land = P[P.length - 1];
    for (const leg of ent.legs) { const Q = (leg || []).filter((p) => Array.isArray(p)).concat([land]); for (let i = 0; i + 1 < Q.length; i++) if (hyp(Q[i], Q[i + 1]) > 0) lines.push([Q[i][0], Q[i][1], Q[i + 1][0], Q[i + 1][1]]); if (Q.length >= 2 && hyp(Q[0], Q[1]) > 0) arrows.push({ p: Q[0].slice(), ang: angOf(Q[1], Q[0]) }); }
  }
  let text = null;
  const has = ent.text != null && String(ent.text) !== '';
  if (P.length && has) {
    const end = P[P.length - 1], prev = P.length > 1 ? P[P.length - 2] : [end[0] - 1, end[1]];
    const dir = ent.dir === -1 || ent.dir === 1 ? ent.dir : end[0] >= prev[0] ? 1 : -1;
    const dog = ent.landing != null ? +ent.landing : 2 * h;
    const tip = [end[0] + dir * dog, end[1]];
    if (dog > 0) lines.push([end[0], end[1], tip[0], tip[1]]);
    const gap = ent.gap != null ? +ent.gap : h / 2;
    text = { type: 'mtext', x: tip[0] + dir * gap, y: end[1] + h / 2, h, rot: 0, w: +ent.w > 0 ? +ent.w : 0, attach: dir > 0 ? 1 : 3, text: String(ent.text), style: ent.style, lineSpacing: ent.lineSpacing };
  }
  return { lines, arrows, arrowType: ent.arrowType || 'closed', arrowSize: asz, text };
}
