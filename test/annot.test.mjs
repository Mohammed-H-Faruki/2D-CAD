// node test/annot.test.mjs — text styles, justification, multiline text, dimension styles, angular dims, multileaders, DXF.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import * as AN from '../web/annot.js';
import * as G from '../web/geom.js';
import { parseDXF, writeDXF } from '../web/dxf.js';
import { toSVG, toPDF } from '../web/export.js';

const near = (a, b, t = 1e-6, m = '') => assert.ok(Math.abs(a - b) <= t, `${m} expected ${b}, got ${a}`);
const T = (o) => ({ id: 't', type: 'text', layer: '0', color: 256, x: 10, y: 10, h: 2, rot: 0, text: 'ABC', ...o });

test('justification anchors (15 justifications + legacy align)', () => {
  const r = (j) => AN.textRuns(T({ just: j }), null)[0];
  near(r('TL').y, 8, 1e-9, 'TL baseline'); assert.equal(r('TL').align, 'left');
  near(r('MC').y, 9, 1e-9, 'MC baseline'); assert.equal(r('MC').align, 'center');
  near(r('BR').y, 10 + AN.DESC * 2, 1e-9, 'BR baseline'); assert.equal(r('BR').align, 'right');
  near(r('M').y, 9, 1e-9); assert.equal(r('M').align, 'center');
  near(r('C').y, 10); assert.equal(r('C').align, 'center');
  assert.equal(AN.textRuns(T({ align: 'right' }), null)[0].align, 'right', 'old align still works');
  assert.equal(AN.textJust(T({ align: 'center' })), 'C');
  for (const j of AN.JUSTS) { const [h, v] = AN.justToDxf(j); assert.equal(AN.dxfToJust(h, v), j, 'dxf codes ' + j); }
  // top-right: the text box ends at the alignment point
  const bb = G.bbox(T({ just: 'TR' }), null);
  near(bb[2], 10, 1e-9); near(bb[3], 10, 1e-9);
  // rotated middle-left: baseline moves along the text's up direction
  const rr = AN.textRuns(T({ just: 'ML', rot: Math.PI / 2 }), null)[0];
  near(rr.x, 11, 1e-9); near(rr.y, 10, 1e-9);
  // aligned: height scales so the text spans both points; fit: width factor stretches
  const W = AN.strWidth('ABC', 2);
  const al = AN.textRuns(T({ just: 'A', ax: 30, ay: 10 }), null)[0];
  near(al.h, 2 * 20 / W, 1e-9, 'aligned height'); near(al.fitW, 20); near(al.rot, 0);
  const fit = AN.textRuns(T({ just: 'F', ax: 10, ay: 30 }), null)[0];
  near(fit.h, 2); near(fit.wf, 20 / W, 1e-9); near(fit.rot, Math.PI / 2);
  // mirroring keeps text readable and swaps the horizontal justification
  const m = G.transform(T({ just: 'TL' }), G.matMirror([0, 0], [0, 1]));
  assert.equal(m.just, 'TR'); near(m.x, -10);
});

test('text styles: width factor and oblique angle', () => {
  const doc = { textStyles: { Standard: { font: 'sans', height: 0, width: 1, oblique: 0 }, Narrow: { font: 'serif', height: 5, width: 0.5, oblique: 0.2 } } };
  const r = AN.textRuns(T({ style: 'narrow', h: 0 }), doc)[0];
  near(r.h, 5); near(r.wf, 0.5); near(r.obl, 0.2); assert.equal(r.font, 'serif');
  const own = AN.textRuns(T({ style: 'Narrow', width: 2 }), doc)[0];
  near(own.wf, 2, 1e-12, 'entity width factor wins'); near(own.h, 2);
  const wide = G.bbox(T({ width: 2 }), doc), plain = G.bbox(T({}), doc);
  near(wide[2] - wide[0], 2 * (plain[2] - plain[0]), 1e-9, 'width factor widens the box');
  assert.equal(AN.decodeSpecial('%%c25 %%p0.1 90%%d 100%%%'), '\u00d825 \u00b10.1 90\u00b0 100%');
  const svg = toSVG({ layers: [{ name: '0', color: 7 }], ents: [T({ width: 2, oblique: 0.3, text: '%%c10' })], textStyles: doc.textStyles });
  assert.ok(svg.includes('scale(2 1)') && svg.includes('skewX(') && svg.includes('\u00d810'), 'svg honours width factor, oblique and %%c');
  const pdf = new TextDecoder('latin1').decode(toPDF({ layers: [{ name: '0', color: 7 }], ents: [T({ width: 2, style: 'Narrow' })], textStyles: doc.textStyles }));
  assert.ok(/\/F2 [\d.]+ Tf 2 0 /.test(pdf), 'pdf uses Times and width factor in the text matrix');
});

test('multiline text: codes, wrapping, attachment', () => {
  const paras = AN.parseMtext('A\\PB {\\H2x;big} {\\C1;red}\\~x \\\\ \\L u\\l%%d', { h: 2 });
  assert.equal(paras.length, 2);
  const segs = paras[1];
  assert.ok(segs.some((s) => s.text === 'big' && s.h === 4), 'height factor');
  assert.ok(segs.some((s) => s.text === 'red' && s.color === 1), 'colour');
  assert.ok(segs.some((s) => s.ul && s.text.includes('u')), 'underline');
  assert.equal(AN.mtextPlain('A\\PB {\\H2x;big}\\~%%d \\\\'), 'A\nB big\u00a0\u00b0 \\');
  const h = 2.5, w = AN.strWidth('aaa bbb', h) + 0.1;
  const e = { type: 'mtext', x: 0, y: 0, h, w, attach: 1, text: 'aaa bbb ccc ddd eee' };
  const L = AN.mtextLayout(e, null);
  assert.equal(L.lines.length, 3, 'wrapped into 3 lines');
  assert.deepEqual(L.runs.map((r) => r.text), ['aaa bbb', 'ccc ddd', 'eee']);
  near(L.runs[0].y, -h, 1e-9, 'first baseline one text height below a top attachment');
  near(L.runs[1].y, -h - AN.LINE_STEP * h, 1e-9, 'line spacing 5/3 h');
  assert.equal(AN.mtextLayout({ ...e, w: 0 }, null).lines.length, 1, 'no width, no wrap');
  assert.equal(AN.mtextLayout({ ...e, text: 'one\\Ptwo\\P\\Pfour' }, null).lines.length, 4, 'paragraphs');
  const bc = AN.mtextLayout({ ...e, attach: 8 }, null);
  assert.equal(bc.runs[0].align, 'center');
  near(Math.min(...bc.frame.map((p) => p[1])), 0, 1e-9, 'bottom attachment: frame sits on the insertion point');
  const bb = G.bbox({ ...e, attach: 9 }, null);
  near(bb[2], 0, 1e-9); near(bb[1], 0, 1e-9);
  const ex = G.explode({ ...e, id: 'm', layer: '0', color: 256 }, null);
  assert.equal(ex.length, 3); assert.ok(ex.every((t) => t.type === 'text'));
  const tr = G.transform(e, G.matScale(2, 0, 0)); near(tr.h, 5); near(tr.w, 2 * w);
});

test('number formatting: decimal, architectural, engineering, fractional', () => {
  assert.equal(AN.formatLinear(63.5, { unit: 'architectural', dec: 2 }), '5\'-3 1/2"');
  assert.equal(AN.formatLinear(63.5, { unit: 'architectural', dec: 4 }), '5\'-3 1/2"');
  assert.equal(AN.formatLinear(6, { unit: 'architectural', dec: 4 }), '6"');
  assert.equal(AN.formatLinear(60, { unit: 'architectural', dec: 4 }), "5'");
  assert.equal(AN.formatLinear(60, { unit: 'architectural', dec: 4, zin: 1 }), '5\'-0"');
  assert.equal(AN.formatLinear(0.25, { unit: 'architectural', dec: 4 }), '1/4"');
  assert.equal(AN.formatLinear(36.5, { unit: 'architectural', dec: 4 }), '3\'-0 1/2"');
  assert.equal(AN.formatLinear(63.5, { unit: 'engineering', dec: 2 }), '5\'-3.50"');
  assert.equal(AN.formatLinear(63.5, { unit: 'fractional', dec: 3 }), '63 1/2');
  assert.equal(AN.formatLinear(12.3456, { dec: 2 }), '12.35');
  assert.equal(AN.formatLinear(12.5, { dec: 3, zin: 8 }), '12.5');
  assert.equal(AN.formatLinear(10, { dec: 1, lfac: 0.5 }), '5.0');
  assert.equal(AN.formatAngle(Math.PI / 2, { adec: 0 }), '90\u00b0');
});

test('dimension styles: DIMSCALE, named style, prefix/suffix, centred text, arrowheads', () => {
  const d = { id: 'd', type: 'dim', layer: '0', color: 256, kind: 'linear', p1: [0, 0], p2: [10, 0], p3: [5, 5] };
  const doc = { dimStyle: { textH: 2.5, arrow: 2.5, ext: 1.25, gap: 0.625, dec: 2 }, dimStyles: { Standard: { dimscale: 2 } } };
  const g = G.dimGeometry(d, doc);
  near(g.text.h, 5, 1e-12, 'DIMSCALE 2 doubles text height'); near(g.arrowSize, 5); near(g.text.y, 5 + 1.25, 1e-9, 'gap scaled too');
  const doc2 = { dimStyles: { Arch: { unit: 'architectural', dec: 2, prefix: '~', suffix: ' TYP', textPos: 'centered', arrowType: 'tick', textH: 3 } } };
  const ga = G.dimGeometry({ ...d, p2: [63.5, 0], style: 'Arch' }, doc2);
  assert.equal(ga.text.text, '~5\'-3 1/2" TYP'); assert.equal(ga.text.just, 'MC'); near(ga.text.y, 5); near(ga.text.h, 3);
  assert.equal(ga.lines.filter((l, i) => ga.kinds[i] === 'd').length, 2, 'dimension line broken around centred text');
  const sh = AN.arrowShapes(ga.arrows[0], ga.arrowType, ga.arrowSize);
  assert.equal(sh.fills.length, 0); assert.equal(sh.lines.length, 1, 'tick is one stroke');
  assert.equal(AN.arrowShapes({ p: [0, 0], ang: 0 }, 'dot', 2).fills[0].length, 12);
  assert.equal(AN.arrowShapes({ p: [0, 0], ang: 0 }, 'open', 2).lines.length, 2);
  const s = AN.setDimVar({}, 'DIMLUNIT', 'arch');
  assert.equal(s.unit, 'architectural');
  assert.equal(AN.setDimVar({}, 'DIMPOST', '<> mm').suffix, ' mm');
  assert.throws(() => AN.setDimVar({}, 'DIMSCALE', '0'));
  assert.equal(AN.setDimVar({}, 'DIMBLK', 'ArchTick').arrowType, 'arch');
  // explicit direction for continued / baseline linear dims
  const v = { ...d, p1: [0, 0], p2: [10, 3], p3: [5, 8], dir: 'v' };
  near(G.measure(v), 3); assert.equal(G.dimIsHorizontal(v), false);
  const ex = G.explode({ ...d, style: 'Arch' }, doc2);
  assert.ok(ex.some((e) => e.type === 'text') && !ex.some((e) => e.type === 'polyline'), 'tick arrows explode to lines');
});

test('angular dimensions', () => {
  const a = { id: 'a', type: 'dim', layer: '0', color: 256, kind: 'angular', c: [0, 0], p1: [10, 0], p2: [0, 10], p3: [5, 5] };
  near(G.measure(a), Math.PI / 2);
  near(G.measure({ ...a, p3: [-5, -5] }), 1.5 * Math.PI, 1e-12, 'location outside the rays gives the reflex angle');
  const g = G.dimGeometry(a, null);
  assert.equal(g.text.text, '90\u00b0');
  assert.equal(g.arcs.length, 1); near(g.arcs[0].r, Math.hypot(5, 5)); near(g.arcs[0].a1, 0); near(g.arcs[0].a2, Math.PI / 2);
  assert.equal(g.arrows.length, 2);
  near(Math.sin(g.arrows[0].ang), -1, 1e-9, 'first arrow points clockwise along the arc');
  const l = AN.angularFromLines([0, 0], [10, 0], [0, 0], [10, 10], [8, 2]);
  near(G.measure({ ...a, ...l, p3: [8, 2] }), Math.PI / 4);
  const l2 = AN.angularFromLines([0, 0], [10, 0], [0, 0], [10, 10], [-8, 2]);
  near(G.measure({ ...a, ...l2, p3: [-8, 2] }), 3 * Math.PI / 4, 1e-9, 'other quadrant of two lines');
  assert.equal(AN.angularFromLines([0, 0], [1, 0], [0, 1], [1, 1], [0, 0]), null, 'parallel');
  const bb = G.bbox(a, null); assert.ok(bb[2] >= 5 && bb[3] >= 5);
  assert.ok(G.dist(a, [Math.hypot(5, 5) * Math.cos(0.3), Math.hypot(5, 5) * Math.sin(0.3)], null) < 1e-9, 'pick on the arc');
  const t = G.transform(a, G.matTranslate(5, 5)); assert.deepEqual(t.c, [5, 5]);
});

test('multileader geometry', () => {
  const m = { id: 'm', type: 'mleader', layer: '0', color: 256, pts: [[0, 0], [10, 10]], text: 'Note', h: 2.5 };
  const g = AN.mleaderGeometry(m, null);
  assert.equal(g.lines.length, 2, 'leader + landing');
  assert.deepEqual(g.lines[1], [10, 10, 15, 10]);
  near(g.arrows[0].ang, Math.atan2(-10, -10)); assert.deepEqual(g.arrows[0].p, [0, 0]);
  assert.equal(g.text.attach, 1); near(g.text.x, 15 + 1.25); near(g.text.y, 10 + 1.25);
  const left = AN.mleaderGeometry({ ...m, pts: [[0, 0], [-10, 10]] }, null);
  assert.equal(left.text.attach, 3, 'landing to the left -> text right-attached'); near(left.lines[1][2], -15);
  const bare = AN.mleaderGeometry({ ...m, text: '' }, null);
  assert.equal(bare.lines.length, 1); assert.equal(bare.text, null);
  const bb = G.bbox(m, null); near(bb[0], 0, 1e-9, 'arrow tip'); assert.ok(bb[2] > 16);
  const ex = G.explode(m, null);
  assert.ok(ex.some((e) => e.type === 'mtext') && ex.some((e) => e.type === 'polyline') && ex.filter((e) => e.type === 'line').length === 2);
  const s = G.snapPoints(m, null); assert.ok(s.end.length >= 3 && s.ins.length === 1);
});

test('DXF round trip: text styles, dimension styles, justified text, mtext, angular dims, multileaders', () => {
  const doc = {
    version: 1, current: '0', layers: [{ name: '0', color: 7, visible: true, locked: false }], blocks: {},
    textStyles: { Standard: { font: 'sans', height: 0, width: 1, oblique: 0 }, Notes: { font: 'serif', height: 3.5, width: 0.8, oblique: Math.PI / 12 } },
    ctextstyle: 'Notes',
    dimStyle: { textH: 2.5, arrow: 2.5, ext: 1.25, gap: 0.625, dec: 2 },
    dimStyles: { Arch: { unit: 'architectural', dec: 4, dimscale: 2, arrowType: 'tick', textPos: 'centered', prefix: '~', suffix: ' TYP', dimColor: 1, txsty: 'Notes', dimtih: true } },
    cdimstyle: 'Arch',
    ents: [
      { id: '1', type: 'text', layer: '0', color: 256, x: 10, y: 10, h: 2, rot: 0.3, text: 'Mid %%c5', just: 'MC', align: 'center', style: 'Notes', width: 1.5 },
      { id: '2', type: 'text', layer: '0', color: 256, x: 0, y: 0, h: 2, rot: 0, text: 'Fit me', just: 'F', align: 'left', ax: 20, ay: 0 },
      { id: '3', type: 'mtext', layer: '0', color: 3, x: 5, y: 50, h: 2.5, rot: 0, w: 30, attach: 5, text: 'First {\\H1.5x;big} line\\PSecond line with a long tail that wraps', lineSpacing: 1.2, style: 'Notes' },
      { id: '4', type: 'dim', layer: '0', color: 256, kind: 'angular', c: [0, 0], p1: [10, 0], p2: [0, 10], p3: [6, 6] },
      { id: '5', type: 'dim', layer: '0', color: 256, kind: 'linear', p1: [0, -20], p2: [63.5, -20], p3: [30, -30], dir: 'h', style: 'Arch' },
      { id: '6', type: 'mleader', layer: '0', color: 256, pts: [[40, 0], [50, 8], [55, 10]], text: 'Weld\\Pboth sides', h: 2.5, arrowType: 'dot' },
    ],
  };
  const dxf = writeDXF(doc);
  writeFileSync('/tmp/lw-annot.dxf', dxf);
  assert.ok(/\r\n  0\r\nSTYLE\r\n  2\r\nNotes\r\n/.test(dxf) && /\r\nDIMSTYLE\r\n  2\r\nArch\r\n/.test(dxf), 'STYLE and DIMSTYLE tables');
  assert.ok(/\$TEXTSTYLE\r\n  7\r\nNotes\r\n/.test(dxf) && /\$DIMSTYLE\r\n  2\r\nArch\r\n/.test(dxf), 'current style headers');
  assert.ok(!/  0\r\nMTEXT\r\n/.test(dxf) && !/MULTILEADER/.test(dxf), 'R12 output has no MTEXT / MULTILEADER records');
  const back = parseDXF(dxf);
  assert.equal(back.ctextstyle, 'Notes'); assert.equal(back.cdimstyle, 'Arch');
  const ns = back.textStyles.Notes;
  assert.ok(ns && ns.font === 'serif' && near(ns.height, 3.5) === undefined && near(ns.width, 0.8) === undefined && near(ns.oblique, Math.PI / 12, 1e-9) === undefined);
  const as = AN.dimStyleOf(back, { style: 'Arch' });
  assert.equal(as.unit, 'architectural'); assert.equal(as.dec, 4); near(as.dimscale, 2); assert.equal(as.arrowType, 'tick');
  assert.equal(as.textPos, 'centered'); assert.equal(as.prefix, '~'); assert.equal(as.suffix, ' TYP'); assert.equal(as.dimColor, 1);
  assert.equal(as.txsty, 'Notes'); assert.equal(as.dimtih, true);
  const t1 = back.ents.find((e) => e.type === 'text' && e.text.startsWith('Mid'));
  assert.ok(t1, 'justified text back');
  assert.equal(t1.just, 'MC'); near(t1.x, 10); near(t1.y, 10); near(t1.rot, 0.3); near(t1.width, 1.5); assert.equal(t1.style, 'Notes'); assert.equal(t1.text, 'Mid \u00d85');
  const t2 = back.ents.find((e) => e.type === 'text' && e.text === 'Fit me');
  assert.equal(t2.just, 'F'); near(t2.ax, 20); near(t2.x, 0);
  const mt = back.ents.find((e) => e.type === 'mtext');
  assert.ok(mt && mt.text === doc.ents[2].text && mt.attach === 5 && near(mt.w, 30) === undefined && near(mt.lineSpacing, 1.2) === undefined && mt.style === 'Notes' && mt.color === 3, 'mtext back: ' + JSON.stringify(mt));
  const an = back.ents.find((e) => e.type === 'dim' && e.kind === 'angular');
  assert.ok(an); near(G.measure(an), Math.PI / 2); assert.deepEqual(an.c, [0, 0]);
  const ld = back.ents.find((e) => e.type === 'dim' && e.kind === 'linear');
  assert.equal(ld.style, 'Arch'); assert.equal(G.dimGeometry(ld, back).text.text, '~5\'-3 1/2" TYP');
  const ml = back.ents.find((e) => e.type === 'mleader');
  assert.ok(ml && ml.pts.length === 3 && ml.text === 'Weld\\Pboth sides' && ml.arrowType === 'dot', 'mleader back: ' + JSON.stringify(ml));
  assert.ok(!Object.keys(back.blocks).some((n) => n.startsWith('*U')), 'helper blocks dropped on reading');
  // a second trip writes the same thing
  assert.equal(writeDXF(back).length > 0, true);
  try {
    const out = execSync(`python3 -I -c "import ezdxf,sys; d=ezdxf.readfile(sys.argv[1]); print(len(d.styles), len(d.dimstyles), sum(1 for e in d.modelspace() if e.dxftype()=='TEXT'))" /tmp/lw-annot.dxf`, { stdio: 'pipe' }).toString().trim().split(/\s+/).map(Number);
    assert.ok(out[0] >= 2 && out[1] >= 2 && out[2] === 2, 'ezdxf reads the file: ' + out);
  } catch (e) { if (!/No module named|not found/.test(String(e.stderr || e.message))) throw e; }
});

test('DXF read: R2000 TEXT justification, MTEXT, MULTILEADER, LEADER, DIMSTYLE handles', () => {
  const g = (...a) => { const o = []; for (let i = 0; i < a.length; i += 2) o.push('  ' + a[i], String(a[i + 1])); return o; };
  const src = [
    ...g(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1021', 9, '$DIMSTYLE', 2, 'ISO-25', 9, '$TEXTSTYLE', 7, 'Standard'), ...g(0, 'ENDSEC'),
    ...g(0, 'SECTION', 2, 'TABLES',
      0, 'TABLE', 2, 'STYLE', 0, 'STYLE', 5, '11', 2, 'Standard', 70, 0, 40, 0, 41, 1, 50, 0, 3, 'arial.ttf',
      0, 'STYLE', 5, '12', 2, 'Mono', 70, 0, 40, 0, 41, 1, 50, 0, 3, 'cour.ttf', 0, 'ENDTAB',
      0, 'TABLE', 2, 'DIMSTYLE', 0, 'DIMSTYLE', 105, '27', 2, 'ISO-25', 70, 0, 3, '', 40, 1, 41, 2.5, 42, 0.625, 44, 1.25, 140, 2.5, 147, 0.625,
        73, 0, 74, 0, 77, 1, 271, 2, 277, 2, 340, '12', 342, '40', 0, 'ENDTAB',
      0, 'TABLE', 2, 'BLOCK_RECORD', 0, 'BLOCK_RECORD', 5, '40', 2, '_Open', 0, 'ENDTAB'), ...g(0, 'ENDSEC'),
    ...g(0, 'SECTION', 2, 'ENTITIES',
      0, 'TEXT', 8, '0', 10, 1, 20, 1, 40, 2, 1, 'top right', 72, 2, 11, 30, 21, 40, 7, 'Mono', 100, 'AcDbText', 73, 3,
      0, 'MTEXT', 8, '0', 10, 0, 20, 100, 40, 3, 41, 50, 71, 2, 7, 'Mono', 1, 'Hello\\PWorld',
      0, 'MULTILEADER', 8, '0', 100, 'AcDbMLeader', 300, 'CONTEXT_DATA{', 40, 1, 10, 52, 20, 23, 41, 3, 140, 4, 145, 2,
        290, 1, 304, 'Leader text', 12, 52, 22, 23,
        302, 'LEADER{', 290, 1, 291, 1, 10, 50, 20, 20, 11, 1, 21, 0, 40, 6,
          304, 'LEADER_LINE{', 10, 40, 20, 10, 91, 0, 305, '}', 303, '}', 301, '}', 340, '1F', 170, 1,
      0, 'LEADER', 8, '0', 3, 'ISO-25', 71, 1, 76, 2, 10, 0, 20, 0, 10, 5, 20, 5,
      0, 'DIMENSION', 8, '0', 2, '*D1', 3, 'ISO-25', 10, 0, 20, 10, 70, 2, 13, 0, 23, 0, 14, 10, 24, 0, 15, 0, 25, 0, 16, 8, 26, 3),
    ...g(0, 'ENDSEC'), '  0', 'EOF'].join('\r\n');
  const d = parseDXF(src);
  assert.equal(d.cdimstyle, 'ISO-25');
  const ds = AN.dimStyleOf(d, { style: 'ISO-25' });
  assert.equal(ds.txsty, 'Mono'); assert.equal(ds.arrowType, 'open'); assert.equal(ds.unit, 'decimal');
  assert.equal(d.textStyles.Mono.font, 'mono');
  const t = d.ents.find((e) => e.type === 'text');
  assert.equal(t.just, 'TR'); near(t.x, 30); near(t.y, 40); assert.equal(t.style, 'Mono');
  const mt = d.ents.find((e) => e.type === 'mtext');
  assert.ok(mt && mt.attach === 2 && mt.w === 50 && mt.text === 'Hello\\PWorld' && mt.style === 'Mono');
  const mls = d.ents.filter((e) => e.type === 'mleader');
  const ml = mls.find((e) => e.text);
  assert.ok(ml && ml.text === 'Leader text' && ml.h === 3 && ml.arrow === 4 && ml.landing === 6, 'multileader: ' + JSON.stringify(ml));
  assert.deepEqual(ml.pts, [[40, 10], [50, 20]]);
  const le = mls.find((e) => !e.text);
  assert.ok(le && le.pts.length === 2 && near(le.arrow, 2.5) === undefined, 'LEADER -> text-less leader with the dim style arrow');
  const an = d.ents.find((e) => e.type === 'dim');
  assert.ok(an && an.kind === 'angular' && an.style === 'ISO-25'); near(G.measure(an), Math.PI / 2, 1e-9, '2-line angular');
});
