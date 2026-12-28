// 2DCAD — our own single-stroke lettering (drawn line by line like classic drafting text).
// Glyphs sit on a grid with cap height 9, x-height 6, baseline 0 and descenders to -3. Each glyph is
// "width|stroke;stroke…"; a stroke lists x,y points, and a token Ecx,cy,rx,ry,a0,a1 adds an elliptic arc
// (degrees, from a0 to a1, either direction) in place. All shapes are drawn for this project.

const RAW = {
  A: '6|0,0 3,9 6,0;1,3 5,3', B: '6|0,0 0,9 3.8,9 E3.8,6.75,2,2.25,90,-90 0,4.5;3.8,4.5 E3.8,2.25,2.2,2.25,90,-90 0,0',
  C: '6|E3.2,4.5,3.2,4.5,40,320', D: '6|0,0 0,9 2.5,9 E2.5,4.5,3.5,4.5,90,-90 0,0', E: '5|5,9 0,9 0,0 5,0;0,4.5 3.5,4.5',
  F: '5|5,9 0,9 0,0;0,4.5 3.5,4.5', G: '6|E3.2,4.5,3.2,4.5,40,360 3.5,4.5', H: '6|0,0 0,9;6,0 6,9;0,4.5 6,4.5', I: '0|0,0 0,9',
  J: '4|4,9 4,2 E2,2,2,2,0,-180', K: '6|0,0 0,9;6,9 0,3;2,5 6,0', L: '5|0,9 0,0 5,0', M: '7|0,0 0,9 3.5,2 7,9 7,0', N: '6|0,0 0,9 6,0 6,9',
  O: '6|E3,4.5,3,4.5,0,360', P: '6|0,0 0,9 3.5,9 E3.5,6.75,2.5,2.25,90,-90 0,4.5', Q: '6|E3,4.5,3,4.5,0,360;3.5,2 6.2,-0.6',
  R: '6|0,0 0,9 3.5,9 E3.5,6.75,2.5,2.25,90,-90 0,4.5;3,4.5 6,0', S: '6|E3,6.75,2.8,2.25,30,270 E3,2.25,3,2.25,90,-150',
  T: '6|0,9 6,9;3,9 3,0', U: '6|0,9 0,3 E3,3,3,3,180,360 6,9', V: '6|0,9 3,0 6,9', W: '8|0,9 2,0 4,7 6,0 8,9', X: '6|0,9 6,0;6,9 0,0',
  Y: '6|0,9 3,4.5 6,9;3,4.5 3,0', Z: '6|0,9 6,9 0,0 6,0',
  a: '5|E2.5,3,2.5,3,0,360;5,6 5,0', b: '5|0,9 0,0;E2.5,3,2.5,3,0,360', c: '5|E2.5,3,2.5,3,40,320', d: '5|5,9 5,0;E2.5,3,2.5,3,0,360',
  e: '5|0,3 5,3 E2.5,3,2.5,3,0,320', f: '4|4,9 E3,7.5,1.5,1.5,90,180 1.5,0;0,6 3.5,6', g: '5|E2.5,3,2.5,3,0,360;5,6 5,-1 E2.5,-1,2.5,2,0,-160',
  h: '5|0,9 0,0;0,3.5 E2.5,3.5,2.5,2.5,180,0 5,0', i: '0|0,0 0,6;0,8 0,8.6', j: '2|2,6 2,-1.5 E0.5,-1.5,1.5,1.5,0,-120;2,8 2,8.6',
  k: '5|0,0 0,9;5,6 0,2;1.8,3.5 5,0', l: '0|0,0 0,9', m: '8|0,0 0,6;0,4 E2,4,2,2,180,0 4,0;4,4 E6,4,2,2,180,0 8,0',
  n: '5|0,0 0,6;0,3.5 E2.5,3.5,2.5,2.5,180,0 5,0', o: '5|E2.5,3,2.5,3,0,360', p: '5|0,6 0,-3;E2.5,3,2.5,3,0,360', q: '5|5,6 5,-3;E2.5,3,2.5,3,0,360',
  r: '4|0,0 0,6;0,3.5 E2.5,3.5,2.5,2.5,180,60', s: '4.5|E2.25,4.5,2,1.5,20,270 E2.25,1.5,2.25,1.5,90,-150', t: '3.5|1,8 1,1 E2.2,1,1.2,1,180,270 3.5,0;0,6 3,6',
  u: '5|0,6 0,2.5 E2.5,2.5,2.5,2.5,180,360;5,6 5,0', v: '5|0,6 2.5,0 5,6', w: '7|0,6 1.75,0 3.5,5 5.25,0 7,6', x: '5|0,6 5,0;5,6 0,0',
  y: '5|0,6 2.5,0;5,6 2.5,0 1,-3 0,-3', z: '5|0,6 5,6 0,0 5,0',
  0: '5|E2.5,4.5,2.5,4.5,0,360;0.8,1.5 4.2,7.5', 1: '5|1,7.5 2.5,9 2.5,0', 2: '5|E2.5,6.5,2.5,2.5,160,-30 0,0 5,0', 3: '5|E2.5,6.75,2.3,2.25,150,-90 E2.5,2.25,2.5,2.25,90,-150',
  4: '5|4,0 4,9 0,2.5 5.2,2.5', 5: '5|4.5,9 0.6,9 0.3,5 E2.5,3,2.5,3,125,-150', 6: '5|E2.5,4.5,2.5,4.5,60,180 0,3;E2.5,3,2.5,3,0,360', 7: '5|0,9 5,9 1.5,0',
  8: '5|E2.5,6.75,2.2,2.25,0,360;E2.5,2.25,2.5,2.25,0,360', 9: '5|E2.5,6,2.5,3,0,360;5,6 E2.5,4.5,2.5,4.5,0,-120',
  ' ': '4|', '.': '0|0,0 0,0.6', ',': '1|0.5,0.6 0.5,0 0,-1.5', ':': '0|0,0 0,0.6;0,5 0,5.6', ';': '1|0.5,5 0.5,5.6;0.5,0.6 0.5,0 0,-1.5',
  '-': '4|0,4 4,4', '+': '6|3,1 3,7;0,4 6,4', '=': '6|0,3 6,3;0,5.5 6,5.5', '/': '5|0,-1 5,10', '\\': '5|0,10 5,-1', '(': '2|E4,4,4,6,120,240', ')': '2|E-2,4,4,6,60,-60',
  '[': '2|2,10 0,10 0,-1 2,-1', ']': '2|0,10 2,10 2,-1 0,-1', '%': '7|E1.5,7.5,1.5,1.5,0,360;E5.5,1.5,1.5,1.5,0,360;7,9 0,0', '!': '0|0,9 0,2.5;0,0 0,0.6',
  '?': '5|E2.5,6.75,2.5,2.25,180,-90 2.5,2.5;2.5,0 2.5,0.6', "'": '0|0,9 0,6.5', '"': '2|0,9 0,6.5;2,9 2,6.5', '#': '7.5|2,0 3,9;5,0 6,9;0.5,3 7,3;1,6 7.5,6',
  $: '6|E3,6.75,2.8,2.25,30,270 E3,2.25,3,2.25,90,-150;3,10 3,-1', '&': '7|7,0 1.2,6.6 E2.5,7.5,1.5,1.5,215,-35 0.8,3.5 E2.8,2.2,2.5,2.3,150,300 6.5,3.5',
  '*': '5|2.5,9 2.5,4;0,7.75 5,5.25;0,5.25 5,7.75', '<': '6|6,8 0,4 6,0', '>': '6|0,8 6,4 0,0', '@': '9|E4.5,4,4.5,4.5,-30,330;E4.5,4,2,2,0,360;6.5,6 6.5,3 E7.5,3,1,1,180,300',
  '^': '6|0,6 3,9 6,6', _: '6|0,-1.5 6,-1.5', '`': '1|0,9 1,7', '{': '3|3,10 E3,8.5,1.5,1.5,90,180 1.5,5.5 0,4.5 1.5,3.5 1.5,0.5 E3,0.5,1.5,1.5,180,270',
  '}': '3|0,10 E0,8.5,1.5,1.5,90,0 1.5,5.5 3,4.5 1.5,3.5 1.5,0.5 E0,0.5,1.5,1.5,0,-90', '|': '0|0,10 0,-1', '~': '6|0,4 1.5,5 3,4.5 4.5,4 6,5',
  '\u00b0': '3|E1.5,7.5,1.5,1.5,0,360', '\u00b1': '6|3,2 3,8;0,5 6,5;0,0 6,0', '\u00d8': '6|E3,4.5,3,4.5,0,360;-0.6,-0.6 6.6,9.6', '\u2205': '6|E3,4.5,3,4.5,0,360;-0.6,-0.6 6.6,9.6',
  '\u00b2': '3|E1.5,8,1.5,1,160,-30 0,5.5 3,5.5', '\u00b3': '3|E1.5,8.2,1.3,0.8,150,-90 E1.5,6.4,1.5,1,90,-150', '\u00d7': '6|0.5,1.5 5.5,6.5;5.5,1.5 0.5,6.5',
};
const MISSING = '5|0,0 0,9 5,9 5,0 0,0';
export const CAP = 9, GAP = 2;

/** Font names drawn with this lettering: our own name plus the single-line file names found in drawings. */
export const STROKE_NAMES = ['2dcad-stroke', 'stroke', 'txt', 'simplex', 'romans', 'romand', 'romanc', 'isocp', 'isocp2', 'isocp3', 'isoct', 'isoct2', 'iso', 'monotxt', 'complex', 'italic', 'gdt', 'scripts', 'gothice'];
/** Width of each named lettering against ours (txt runs wide, the ISO names narrow). */
export const STROKE_WIDTH = { txt: 1.25, romand: 1.03, romanc: 1.03, complex: 1.04, isocp: 0.88, isocp2: 0.88, isocp3: 0.88, isoct: 0.9, isoct2: 0.9, iso: 0.88, gothice: 1.1 };
export const strokeFactor = (font) => STROKE_WIDTH[String(font || '').toLowerCase().replace(/\.shx$/, '')] || 1;
/** The stroke lettering key for a font name ('mono' for fixed pitch), or null when the font is not a stroke font. */
export function strokeKind(font) {
  const k = String(font || '').toLowerCase().replace(/\.shx$/, '');
  if (!STROKE_NAMES.includes(k)) return null;
  return k === 'monotxt' ? 'mono' : k === 'italic' ? 'italic' : 'plain';
}

const cache = new Map();
function expand(tok, out) {
  if (tok[0] !== 'E') { const [x, y] = tok.split(',').map(Number); out.push([x, y]); return; }
  const [cx, cy, rx, ry, a0, a1] = tok.slice(1).split(',').map(Number);
  const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / 15));
  for (let i = 0; i <= n; i++) { const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180; out.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]); }
}
/** Parsed glyph { w, strokes:[[x,y]…] } on the 9-unit grid. */
export function glyph(ch) {
  let g = cache.get(ch); if (g) return g;
  const raw = RAW[ch] || MISSING;
  const [w, body] = raw.split('|');
  const strokes = body ? body.split(';').map((s) => { const out = []; for (const t of s.trim().split(/\s+/)) if (t) expand(t, out); return out; }) : [];
  g = { w: +w, strokes, known: !!RAW[ch] }; cache.set(ch, g); return g;
}
export const hasGlyph = (ch) => Object.prototype.hasOwnProperty.call(RAW, ch);
const advance = (ch, mono) => (mono ? 8 : glyph(ch).w + GAP);
/** Width of a string at cap height h (width factor wf), in drawing units. */
export function strokeWidth(str, h, wf = 1, mono = false) {
  let w = 0; const s = [...String(str ?? '')];
  for (const ch of s) w += advance(ch, mono);
  if (s.length && !mono) w -= GAP; // no gap after the last letter
  return (w * h / CAP) * (wf > 0 ? wf : 1);
}
/** Polylines in the string's own frame (baseline start at 0,0, cap height h), before width factor and slant. */
export function strokeText(str, h, mono = false) {
  const k = h / CAP, out = []; let x = 0;
  for (const ch of String(str ?? '')) {
    const g = glyph(ch); const ox = mono ? x + (8 - g.w) / 2 - 1 : x;
    for (const s of g.strokes) out.push(s.map(([u, v]) => [(ox + u) * k, v * k]));
    x += advance(ch, mono);
  }
  return out;
}
/** World polylines for a text run { text, x, y, h, rot, align, wf, obl, fitW, mx, font, italic, ul } drawn in stroke lettering. */
export function strokeRunPolys(r) {
  const kind = strokeKind(r.font), mono = kind === 'mono';
  const str = String(r.text ?? ''); if (!str) return [];
  const nat = strokeWidth(str, r.h, 1, mono);
  const kx = r.fitW != null && nat > 0 ? r.fitW / nat : (r.wf > 0 ? r.wf : 1) * strokeFactor(r.font);
  const W = nat * kx, x0 = r.align === 'center' ? -W / 2 : r.align === 'right' ? -W : 0;
  const t = Math.tan(r.obl || (r.italic || kind === 'italic' ? (15 * Math.PI) / 180 : 0));
  const c = Math.cos(r.rot || 0), s = Math.sin(r.rot || 0), m = r.mx ? -1 : 1;
  const P = ([u, v]) => { const lx = m * (x0 + u * kx + v * t), ly = v; return [r.x + lx * c - ly * s, r.y + lx * s + ly * c]; };
  const polys = strokeText(str, r.h, mono).map((pl) => pl.map(P));
  if (r.ul) polys.push([[0, -r.h * 0.2], [nat, -r.h * 0.2]].map(([u, v]) => P([u, v])));
  return polys;
}
