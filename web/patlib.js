// 2DCAD — content library: more hatch patterns, the ISO 128 dash linetypes, our own complex linetypes (text and
// shapes along the line), and readers for the plain-text pattern (.pat) and linetype (.lin) files a user already has.
// Every definition here is our own geometry; names are the usual ones drafters type. Pure ES module, no imports.

const s = 3.175, q = s / 4, h3 = Math.sqrt(3) / 2, R2 = Math.SQRT2;
const F = (a, o, d, dash = []) => ({ a, o, d, dash });

/** Hatch families: angle a (deg), origin o, shift d = [along, across] between lines, dash list (+dash, -gap, 0 dot). */
export const MORE_PATTERNS = {
  ANSI33: { desc: 'Diagonal lines, every other one dashed (bronze, brass)', lines: [F(45, [0, 0], [0, 2 * s]), F(45, [-s * 0.707, s * 0.707], [s / 2, 2 * s], [s, -s / 2])] },
  ANSI34: { desc: 'Diagonal bands of four lines (plastic, rubber)', lines: [0, 1, 2, 3].map((k) => F(45, [-k * q * 0.707 * 2, k * q * 0.707 * 2], [0, 6 * s])) },
  ANSI35: { desc: 'Diagonal lines with dash-dot between (fire brick)', lines: [F(45, [0, 0], [0, 2 * s]), F(45, [-s * 0.707, s * 0.707], [0, 2 * s], [s * 2, -q, 0, -q])] },
  ANSI36: { desc: 'Diagonal dash-dot lines (marble, glass)', lines: [F(45, [0, 0], [s * 1.6, s], [s * 1.6, -q, 0, -q])] },
  ANSI38: { desc: 'Diagonal lines crossed by dashes (aluminium)', lines: [F(45, [0, 0], [0, s]), F(135, [0, 0], [2 * s, s], [s, -3 * s])] },
  'AR-B816': { desc: 'Concrete block 8x16, running bond', lines: [F(0, [0, 0], [0, 203.2]), F(90, [0, 0], [203.2, 203.2], [203.2, -203.2])] },
  'AR-B816C': { desc: 'Concrete block 8x16 with mortar joints', lines: [F(0, [0, 0], [203.2, 203.2], [396.875, -9.525]), F(0, [-203.2, 9.525], [203.2, 203.2], [396.875, -9.525]), F(90, [0, 0], [203.2, 203.2], [-9.525, 193.675]), F(90, [-9.525, 0], [203.2, 203.2], [-9.525, 193.675])] },
  'AR-B88': { desc: 'Concrete block 8x8, running bond', lines: [F(0, [0, 0], [0, 203.2]), F(90, [0, 0], [203.2, 101.6], [203.2, -203.2])] },
  'AR-BRELM': { desc: 'Brick in English bond with mortar', lines: [F(0, [0, 0], [0, 135.5]), F(0, [0, 67.75], [0, 135.5]), F(90, [0, 0], [0, -203.2], [67.75, -203.25]), F(90, [101.6, 67.75], [0, -101.6], [67.75, -67.75])] },
  'AR-BRSTD': { desc: 'Standard brick, running bond', lines: [F(0, [0, 0], [0, 67.75]), F(90, [0, 0], [67.75, 101.6], [67.75, -67.75])] },
  'AR-CONC': { desc: 'Concrete: scattered stones and grit', lines: [F(50, [0, 0], [104.9, -149.9], [19.05, -209.55]), F(355, [0, 0], [-51.6, 187.5], [15.2, -167.6]), F(100.45, [15.2, -1.3], [145, 52.8], [16.2, -178.3]), F(46.2, [0, 50.8], [158.3, -101.6], [7.6, -76.2, 0, -50]), F(96.2, [42, 32], [60, 37], [6, -60, 0, -40]), F(150, [10, 80], [50, 80], [0, -70])] },
  'AR-HBONE': { desc: 'Herringbone paving', lines: [F(45, [0, 0], [101.6, 101.6], [304.8, -101.6]), F(135, [71.842, 71.842], [101.6, -101.6], [304.8, -101.6])] },
  'AR-PARQ1': { desc: 'Parquet squares, 2x12 strips', lines: [0, 1, 2, 3, 4, 5, 6].map((k) => F(90, [k * 50.8, 0], [304.8, 304.8], [304.8, -304.8])).concat([0, 1, 2, 3, 4, 5, 6].map((k) => F(0, [0, 304.8 + k * 50.8], [304.8, -304.8], [304.8, -304.8]))) },
  'AR-RROOF': { desc: 'Roof shingles, horizontal runs', lines: [F(0, [0, 0], [55.88, 25.4], [381, -50.8, 127, -25.4]), F(0, [33.87, 12.7], [-25.4, 33.87], [76.2, -8.5, 152.4, -19]), F(0, [12.7, 21.17], [132.08, 17], [203.2, -35.56, 101.6, -25.4])] },
  'AR-RSHKE': { desc: 'Roof shakes', lines: [F(0, [0, 0], [647.7, 304.8], [152.4, -127, 177.8, -76.2, 228.6, -76.2]), F(0, [152.4, 12.7], [647.7, 304.8], [127, -482.6, 101.6, -152.4]), F(90, [0, 0], [304.8, 215.9], [292.1, -927.1]), F(90, [152.4, 0], [304.8, 215.9], [285.75, -933.45])] },
  'AR-SAND': { desc: 'Sand: random fine dots', lines: [F(37.5, [0, 0], [28.5, 31.4], [0, -38.6, 0, -16.8, 0, -36]), F(7.5, [0, 0], [79.3, 26.2], [0, -32.8, 0, -61.5, 0, -24.1]), F(-32.5, [-56.3, 0], [56, 40.6], [0, -20.9, 0, -48.6, 0, -11.9]), F(-37.5, [0, 0], [-22.3, 37.1], [0, -54.7, 0, -12.9, 0, -25])] },
  ANGLE: { desc: 'Angle steel: L shapes in a grid', lines: [F(0, [0, 0], [0, 2 * s], [1.5 * s, -0.5 * s]), F(90, [0, 0], [0, 2 * s], [1.5 * s, -0.5 * s])] },
  BOX: { desc: 'Squares inside squares', lines: [F(90, [0, 0], [0, 2 * s]), F(90, [0.5 * s, 0], [0, 2 * s]), F(0, [0, 0], [0, 2 * s], [-0.5 * s, s, -0.5 * s]), F(0, [0, 0.5 * s], [0, 2 * s], [-0.5 * s, s, -0.5 * s]), F(0, [0, 1.5 * s], [0, 2 * s], [-0.5 * s, s, -0.5 * s]), F(0, [0, 2 * s], [0, 2 * s], [-0.5 * s, s, -0.5 * s])] },
  BRASS: { desc: 'Horizontal lines, every other one dashed', lines: [F(0, [0, 0], [0, s]), F(0, [0, s / 2], [0, s], [s, -s / 2])] },
  BRSTONE: { desc: 'Brick and stone courses', lines: [F(0, [0, 0], [0, 2.67 * s]), F(90, [2.67 * s, 0], [2.67 * s, 2.67 * s], [2.67 * s, -2.67 * s]), F(90, [2.4 * s, 0], [2.67 * s, 2.67 * s], [2.67 * s, -2.67 * s]), F(0, [2.67 * s, 0.33 * s], [2.67 * s, 2.67 * s], [-2.67 * s, 2.67 * s]), F(0, [2.67 * s, 0.67 * s], [2.67 * s, 2.67 * s], [-2.67 * s, 2.67 * s])] },
  CLAY: { desc: 'Groups of three lines (clay, earthenware)', lines: [F(0, [0, 0], [0, 2 * s]), F(0, [0, q], [0, 2 * s]), F(0, [0, 2 * q], [0, 2 * s]), F(0, [0, 4 * q], [0, 2 * s], [3 * q, -5 * q])] },
  CORK: { desc: 'Cork: lines with short cross strokes', lines: [F(0, [0, 0], [0, s]), F(135, [s / 2, -s / 2], [0, 2 * s * R2], [s / 2 * R2, -1.5 * s * R2]), F(135, [s / 2 + q, -s / 2], [0, 2 * s * R2], [s / 2 * R2, -1.5 * s * R2])] },
  DOLMIT: { desc: 'Dolomite: horizontal lines with slanted dashes', lines: [F(0, [0, 0], [0, 2 * s]), F(45, [0, 0], [0, 4 * s * R2], [2 * s * R2, -6 * s * R2])] },
  EARTH: { desc: 'Earth: basket weave of short strokes', lines: [F(0, [0, 0], [2 * s, 2 * s], [2 * s, -2 * s]), F(0, [0, 0.75 * s], [2 * s, 2 * s], [2 * s, -2 * s]), F(0, [0, 1.5 * s], [2 * s, 2 * s], [2 * s, -2 * s]), F(90, [0.25 * s, 2 * s], [2 * s, 2 * s], [2 * s, -2 * s]), F(90, [1 * s, 2 * s], [2 * s, 2 * s], [2 * s, -2 * s]), F(90, [1.75 * s, 2 * s], [2 * s, 2 * s], [2 * s, -2 * s])] },
  ESCHER: { desc: 'Interlocking triangles', lines: [F(60, [0, 0], [-0.6 * s, 1.039 * s], [1.1 * s, -0.1 * s]), F(180, [0, 0], [-0.6 * s, -1.039 * s], [1.1 * s, -0.1 * s]), F(300, [0, 0], [0.6 * s, -1.039 * s], [1.1 * s, -0.1 * s]), F(60, [0.1 * s, 0], [-0.6 * s, 1.039 * s], [0.2 * s, -1 * s]), F(180, [0.1 * s, 0], [-0.6 * s, -1.039 * s], [0.2 * s, -1 * s]), F(300, [0.1 * s, 0], [0.6 * s, -1.039 * s], [0.2 * s, -1 * s])] },
  FLEX: { desc: 'Flexible material: lines with a wavy dash', lines: [F(0, [0, 0], [0, s], [s, -s]), F(45, [s, 0], [0.707 * s, 0.707 * s], [q, -0.707 * s * 2, q, -s])] },
  GRASS: { desc: 'Grass tufts', lines: [F(90, [0, 0], [2 * s * 0.707 * 2, 2 * s * 0.707 * 2], [0.75 * s, -4.9 * s]), F(45, [0, 0], [0, 4 * s], [0.75 * s, -3.25 * s]), F(135, [0, 0], [0, 4 * s], [0.75 * s, -3.25 * s])] },
  GRAVEL: { desc: 'Gravel: scattered pebbles', lines: [F(228.37, [0.72 * s, s], [-3.1 * s, 0.32 * s], [0.6 * s, -5.6 * s]), F(184.76, [0.63 * s, 0.6 * s], [5.4 * s, -0.36 * s], [0.4 * s, -4.4 * s]), F(132.51, [0.4 * s, 0.57 * s], [3.5 * s, -2.1 * s], [0.33 * s, -6.4 * s]), F(267.9, [0.18 * s, 0.81 * s], [-5.1 * s, 0.19 * s], [0.4 * s, -4.6 * s]), F(292.83, [0.17 * s, 0.4 * s], [-3.3 * s, 2.7 * s], [0.44 * s, -5.6 * s]), F(357.08, [0.36 * s, 0.24 * s], [3.4 * s, -0.17 * s], [0.47 * s, -6.2 * s]), F(37.38, [0.83 * s, 0.22 * s], [-2.9 * s, 3.7 * s], [0.39 * s, -5.3 * s])] },
  HEX: { desc: 'Large hexagons', lines: [F(0, [0, 0], [0, 2 * s * h3 * 2], [s, -2 * s]), F(120, [0, 0], [0, 2 * s * h3 * 2], [s, -2 * s]), F(60, [s, 0], [0, 2 * s * h3 * 2], [s, -2 * s])] },
  HOUND: { desc: 'Houndstooth check', lines: [F(0, [0, 0], [0.25 * s, s / 2], [s, -s / 2]), F(90, [0, 0], [-0.25 * s, s / 2], [s, -s / 2])] },
  INSUL: { desc: 'Insulation: lines with a dashed one between', lines: [F(0, [0, 0], [0, 3 * q]), F(0, [0, q], [0, 3 * q], [q, -q]), F(0, [0, 2 * q], [0, 3 * q], [q, -q])] },
  MUDST: { desc: 'Mudstone: dash-dot rows', lines: [F(0, [0, 0], [2 * s, s], [s, -s, 0, -s, 0, -s])] },
  PLAST: { desc: 'Plastic: groups of three close lines', lines: [F(0, [0, 0], [0, 2 * s]), F(0, [0, q * 0.6], [0, 2 * s]), F(0, [0, q * 1.2], [0, 2 * s])] },
  PLASTI: { desc: 'Plastic: groups of four close lines', lines: [F(0, [0, 0], [0, 2 * s]), F(0, [0, q * 0.6], [0, 2 * s]), F(0, [0, q * 1.2], [0, 2 * s]), F(0, [0, q * 2.4], [0, 2 * s])] },
  SACNCR: { desc: 'Concrete in section: diagonals with dots', lines: [F(45, [0, 0], [0, s]), F(45, [s / 2 * 0.707, 0], [0, s], [0, -s])] },
  STARS: { desc: 'Stars of David', lines: [F(0, [0, 0], [0, s * 1.732], [s, -s]), F(60, [0, 0], [0, s * 1.732], [s, -s]), F(120, [s / 2, s * h3], [0, s * 1.732], [s, -s])] },
  STEEL: { desc: 'Steel: paired diagonals', lines: [F(45, [0, 0], [0, s]), F(45, [0, q * 1.4], [0, s])] },
  SWAMP: { desc: 'Swamp: ground line with tufts', lines: [F(0, [0, 0], [4 * s, 3.5 * s], [s, -7 * s]), F(90, [s / 2, 0], [3.5 * s, 4 * s], [q * 1.5, -6.6 * s]), F(60, [0.6 * s, 0], [3.5 * s, 4 * s], [q * 1.2, -6.7 * s]), F(120, [0.4 * s, 0], [3.5 * s, 4 * s], [q * 1.2, -6.7 * s])] },
  TRANS: { desc: 'Heat transfer material', lines: [F(0, [0, 0], [0, s]), F(0, [0, s / 2], [0, s], [s, -s])] },
  TRIANG: { desc: 'Equilateral triangles', lines: [F(60, [0, 0], [s, s * 1.732], [s, -s]), F(120, [0, 0], [s, s * 1.732], [s, -s]), F(0, [-s / 2, s * h3], [s, s * 1.732], [s, -s])] },
  CROSSHATCH: { desc: 'Square crosshatch at 45°', lines: [F(45, [0, 0], [0, s]), F(135, [0, 0], [0, s])] },
};
// ISO 128 hatch patterns: rows of the ISO line types, 5 units apart; W100 = 1.00 pen width (dash lengths in multiples of it)
export const ISO_DASHES = {
  '02': [12, -3], '03': [12, -18], '04': [24, -3, 0.5, -3], '05': [24, -3, 0.5, -3, 0.5, -3], '06': [24, -3, 0.5, -3, 0.5, -6.5],
  '07': [0.5, -3], '08': [24, -3, 6, -3], '09': [24, -3, 6, -3, 6, -3], 10: [12, -3, 0.5, -3], 11: [12, -3, 12, -3, 0.5, -3],
  12: [12, -3, 0.5, -3, 0.5, -3], 13: [12, -3, 12, -3, 0.5, -6.5], 14: [12, -3, 0.5, -3, 0.5, -6.5], 15: [12, -3, 12, -3, 0.5, -10],
};
const ISO_NAMES = { '02': 'dashed', '03': 'dashed, spaced', '04': 'long dash dot', '05': 'long dash double dot', '06': 'long dash triple dot', '07': 'dotted', '08': 'long dash short dash', '09': 'long dash double short dash', 10: 'dash dot', 11: 'double dash dot', 12: 'dash double dot', 13: 'double dash double dot', 14: 'dash triple dot', 15: 'double dash triple dot' };
for (const [k, d] of Object.entries(ISO_DASHES)) MORE_PATTERNS[`ISO${String(k).padStart(2, '0')}W100`] = { desc: `ISO rows: ${ISO_NAMES[k]}`, lines: [F(0, [0, 0], [0, 5], d)] };

/** Linetypes: the ISO 128 set (1.00 pen width) and our own complex ones with marks along the line. */
export const MORE_LINETYPES = {};
for (const [k, d] of Object.entries(ISO_DASHES)) MORE_LINETYPES[`ISO${String(k).padStart(2, '0')}W100`] = { desc: `ISO ${ISO_NAMES[k]}`, pattern: d.slice() };
Object.assign(MORE_LINETYPES, {
  GAS_LINE: { desc: 'Gas line ----GAS----GAS----', pattern: [12, -8], marks: [{ at: 12, text: 'GAS', h: 2.5 }] },
  HOT_WATER_SUPPLY: { desc: 'Hot water supply ---- HW ---- HW', pattern: [12, -6], marks: [{ at: 12, text: 'HW', h: 2.5 }] },
  FENCELINE1: { desc: 'Fence line ----0-----0----', pattern: [6, -2, -2, 6], marks: [{ at: 8, shape: 'circle', r: 1 }] },
  FENCELINE2: { desc: 'Fence line ----[]-----[]----', pattern: [6, -2, -2, 6], marks: [{ at: 8, shape: 'box', r: 1 }] },
  TRACKS: { desc: 'Tracks -|-|-|-|-|-|-|-', pattern: [4], marks: [{ at: 2, shape: 'tie', r: 1.5 }] },
  BATTING: { desc: 'Batting SSSSSSSSSSSS', pattern: [-0.001, 4], marks: [{ at: 0, shape: 'batt', r: 2 }], hideLine: true },
  ZIGZAG: { desc: 'Zig zag /\\/\\/\\/\\/', pattern: [-0.001, 3], marks: [{ at: 0, shape: 'zig', r: 1.5 }], hideLine: true },
});

/**
 * Where a linetype's marks fall along a path (world points, the pattern scaled by k): [{ p, ang, mark }].
 * The marks repeat every pattern period; at most `cap` are returned.
 */
export function ltMarks(pts, lt, k = 1, cap = 4000) {
  const out = []; if (!lt || !lt.marks || !lt.marks.length || !pts || pts.length < 2) return out;
  const per = (lt.pattern || []).reduce((a, v) => a + Math.abs(v), 0) * k; if (!(per > 0)) return out;
  let total = 0; const seg = [];
  for (let i = 1; i < pts.length; i++) { const L = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); seg.push(L); total += L; }
  if (total / per > cap) return out;
  for (let base = 0; base < total; base += per) for (const m of lt.marks) {
    let t = base + (m.at || 0) * k; if (t > total) continue;
    for (let i = 0; i < seg.length; i++) {
      if (t <= seg[i] || i === seg.length - 1) {
        const a = pts[i], b = pts[i + 1], f = seg[i] > 0 ? Math.min(1, t / seg[i]) : 0;
        out.push({ p: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], ang: Math.atan2(b[1] - a[1], b[0] - a[0]), mark: m });
        break;
      }
      t -= seg[i];
    }
  }
  return out;
}

/** Line pieces that draw one shape mark (text marks are drawn as text by the caller). */
export function markLines(m, k = 1) {
  const r = (m.mark.r || 1) * k, c = Math.cos(m.ang), sn = Math.sin(m.ang), P = (u, v) => [m.p[0] + u * c - v * sn, m.p[1] + u * sn + v * c];
  const out = [];
  const poly = (list, closed) => { for (let i = 0; i < list.length - (closed ? 0 : 1); i++) { const a = P(...list[i]), b = P(...list[(i + 1) % list.length]); out.push([a[0], a[1], b[0], b[1]]); } };
  switch (m.mark.shape) {
    case 'circle': poly([...Array(12).keys()].map((i) => [r * Math.cos((i * Math.PI) / 6), r * Math.sin((i * Math.PI) / 6)]), true); break;
    case 'box': poly([[-r, -r], [r, -r], [r, r], [-r, r]], true); break;
    case 'tie': poly([[0, -r], [0, r]], false); break;
    case 'zig': poly([[0, 0], [r, r], [2 * r, 0]], false); break;
    case 'batt': poly([[0, 0], [0.5 * r, r], [1.5 * r, r], [2 * r, 0], [1.5 * r, -r], [0.5 * r, -r]].slice(0, 4), false); poly([[r, 0], [1.5 * r, -r], [2.5 * r, -r], [3 * r, 0]], false); break;
    default: break;
  }
  return out;
}

// ---------------------------------------------------------------- readers for the user's own files

/** Read a pattern file (*NAME, description lines followed by "angle, x,y, dx,dy [,dash…]" rows). -> { NAME: {desc, lines} } */
export function parsePat(text) {
  const out = {}; let cur = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/;.*$/, '').trim(); if (!line) continue;
    if (line[0] === '*') { const i = line.indexOf(','); const name = (i < 0 ? line.slice(1) : line.slice(1, i)).trim(); if (!name) { cur = null; continue; } cur = out[name.toUpperCase()] = { desc: i < 0 ? '' : line.slice(i + 1).trim(), lines: [] }; continue; }
    if (!cur) continue;
    const n = line.split(',').map((v) => parseFloat(v));
    if (n.length < 5 || n.slice(0, 5).some((v) => !isFinite(v))) continue;
    cur.lines.push({ a: n[0], o: [n[1], n[2]], d: [n[3], n[4]], dash: n.slice(5).filter((v) => isFinite(v)) });
  }
  for (const k of Object.keys(out)) if (!out[k].lines.length) delete out[k];
  return out;
}

/** Read a linetype file: "*NAME,description" then "A,dash,gap,…"; text and shape elements in [ ] become marks. -> { NAME: {desc, pattern, marks?} } */
export function parseLin(text) {
  const out = {}; let name = null, desc = '';
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/;;.*$/, '').trim(); if (!line) continue;
    if (line[0] === '*') { const i = line.indexOf(','); name = (i < 0 ? line.slice(1) : line.slice(1, i)).trim(); desc = i < 0 ? '' : line.slice(i + 1).trim(); continue; }
    if (!name || !/^A\s*,/i.test(line)) continue;
    const body = line.replace(/^A\s*,/i, '');
    const parts = []; let depth = 0, buf = '';
    for (const ch of body) { if (ch === '[') depth++; if (ch === ']') depth--; if (ch === ',' && depth === 0) { parts.push(buf.trim()); buf = ''; } else buf += ch; }
    if (buf.trim()) parts.push(buf.trim());
    const pattern = [], marks = []; let at = 0;
    for (const p of parts) {
      if (p[0] === '[') {
        const inner = p.slice(1, -1).split(',').map((x) => x.trim());
        const kv = {}; for (const x of inner.slice(2)) { const m = /^([SRXYU])\s*=\s*(-?[\d.]+)/i.exec(x); if (m) kv[m[1].toUpperCase()] = parseFloat(m[2]); }
        const t = /^"(.*)"$/.exec(inner[0]);
        if (t) marks.push({ at, text: t[1], h: kv.S > 0 ? kv.S : 2.5, dx: kv.X || 0, dy: kv.Y || 0 });
        else { const u = inner[0].toUpperCase(); marks.push({ at, shape: /CIRC/.test(u) ? 'circle' : /BOX|SQ/.test(u) ? 'box' : /TRACK|TIE/.test(u) ? 'tie' : /BAT/.test(u) ? 'batt' : /ZIG/.test(u) ? 'zig' : 'circle', r: (kv.S > 0 ? kv.S : 1) }); }
        continue;
      }
      const v = parseFloat(p); if (!isFinite(v)) continue;
      pattern.push(v); at += Math.abs(v);
    }
    out[name] = { desc, pattern, ...(marks.length ? { marks } : {}) }; name = null;
  }
  return out;
}
/** Write a linetype to the plain-text form (no marks). */
export function formatLin(name, lt) { return `*${name},${lt.desc || ''}\nA,${(lt.pattern || []).map((v) => +v.toFixed(4)).join(',')}\n`; }
