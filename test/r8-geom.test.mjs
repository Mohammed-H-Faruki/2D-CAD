// node test/r8-geom.test.mjs — round 8 kernels: constraint solver, associative hatch rebuild, tables, isometric
// helpers, splines, DIVIDE / MEASURE, LENGTHEN, OVERKILL, gradients, and the DXF / SVG / PDF side of the new objects.
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import * as G from '../web/geom.js';
import * as H from '../web/hatch.js';
import * as K from '../web/constraints.js';
import * as AS from '../web/assoc.js';
import * as TB from '../web/table.js';
import * as ISO from '../web/iso.js';
import * as CV from '../web/curves.js';
import * as GR from '../web/grips.js';
import * as GP from '../web/groups.js';
import { parseDXF, writeDXF } from '../web/dxf.js';
import { toSVG, toPDF } from '../web/export.js';

let fails = 0, passes = 0;
const ok = (c, m) => { if (c) passes++; else { fails++; console.error('FAIL:', m); } };
const near = (a, b, t = 1e-6) => Math.abs(a - b) <= t;
const Ln = (id, x1, y1, x2, y2) => ({ id, type: 'line', layer: '0', color: 256, x1, y1, x2, y2 });

// ---- constraint solver: horizontal + perpendicular + coincident + distance
{
  const a = Ln('a', 0, 0, 100, 7), b = Ln('b', 100, 7, 95, 60);
  const cons = [{ type: 'horizontal', refs: [{ id: 'a' }] }, { type: 'perpendicular', refs: [{ id: 'a' }, { id: 'b' }] },
    { type: 'coincident', refs: [{ id: 'a', k: 'e' }, { id: 'b', k: 's' }] }, { type: 'daligned', refs: [{ id: 'b' }], value: 40 }];
  const r = K.solve(new Map([['a', a], ['b', b]]), cons);
  const A = r.ents.get('a'), B = r.ents.get('b');
  ok(r.ok, 'solver converged ' + r.err);
  ok(near(A.y1, A.y2), 'horizontal');
  ok(near((A.x2 - A.x1) * (B.x2 - B.x1) + (A.y2 - A.y1) * (B.y2 - B.y1), 0, 1e-5), 'perpendicular');
  ok(near(Math.hypot(B.x2 - B.x1, B.y2 - B.y1), 40), 'distance 40');
  ok(near(A.x2, B.x1) && near(A.y2, B.y1), 'coincident');
  // the preferred (just edited) object stays where it is
  const r2 = K.solve(new Map([['a', a], ['b', b]]), [cons[2]], { prefer: new Set(['a']) });
  const A2 = r2.ents.get('a') || a;
  ok(near(A2.x2, 100, 0.2) && near(A2.y2, 7, 0.2), 'edited object barely moves');
  // circles: tangent, concentric, equal, radius; fix keeps a point
  const c1 = { id: 'c1', type: 'circle', cx: 0, cy: 0, r: 5 }, c2 = { id: 'c2', type: 'circle', cx: 20, cy: 3, r: 3 }, ln = Ln('l', -20, 9, 20, 11);
  const rc = K.solve(new Map([['c1', c1], ['c2', c2], ['l', ln]]), [
    { type: 'fix', refs: [{ id: 'c1', k: 'c' }], at: [0, 0] }, { type: 'dradius', refs: [{ id: 'c1' }], value: 8 },
    { type: 'equal', refs: [{ id: 'c1' }, { id: 'c2' }] }, { type: 'tangent', refs: [{ id: 'l' }, { id: 'c1' }], sign: -1 },
    { type: 'horizontal', refs: [{ id: 'l' }] }, { type: 'tangent', refs: [{ id: 'c1' }, { id: 'c2' }], mode: 'out' }]);
  const C1 = rc.ents.get('c1') || c1, C2 = rc.ents.get('c2') || c2, LL = rc.ents.get('l') || ln;
  ok(rc.ok, 'circle system solved');
  ok(near(C1.cx, 0) && near(C1.cy, 0) && near(C1.r, 8) && near(C2.r, 8), 'fix, radius, equal');
  ok(near(Math.hypot(C2.cx - C1.cx, C2.cy - C1.cy), 16, 1e-5), 'circles tangent');
  ok(near(LL.y1, 8, 1e-5) && near(LL.y2, 8, 1e-5), 'line tangent on top');
  const auto = K.autoConstraints([Ln('p', 0, 0, 10, 0.05), Ln('q', 10.01, 0.05, 10, 10)], [], { dist: 0.05, angle: Math.PI / 180 });
  ok(auto.filter((k) => k.type === 'horizontal').length === 1 && auto.filter((k) => k.type === 'vertical').length === 1 && auto.some((k) => k.type === 'coincident'), 'autoconstrain');
}

// ---- associative hatch rebuild after the boundary moves or stretches
{
  const rect = { id: 'r', type: 'polyline', layer: '0', color: 256, pts: [[0, 0], [100, 0], [100, 60], [0, 60]], closed: true };
  const hole = { id: 'c', type: 'circle', layer: '0', color: 256, cx: 50, cy: 30, r: 10 };
  const R = H.buildRegions([rect, hole]);
  const L0 = R.pick([10, 10]);
  let h = AS.makeAssociative({ id: 'h', type: 'hatch', layer: '0', color: 256, loops: L0, pattern: 'SOLID' }, [[10, 10]], [L0], [rect, hole], {});
  ok(h.assoc && h.bnd.sort().join() === 'c,r', 'boundary objects found: ' + h.bnd);
  const moved = [G.transform(rect, G.matTranslate(30, 5)), G.transform(hole, G.matTranslate(30, 5)), h];
  const up = AS.refreshAssoc(moved, new Set(['r', 'c']), {});
  ok(up.length === 1 && up[0].assoc, 'rebuilt');
  const xs = up[0].loops[0].map((p) => p[0]);
  ok(near(Math.min(...xs), 30) && near(Math.max(...xs), 130), 'outer loop moved');
  ok(up[0].loops.length === 2 && near(H.hatchArea(up[0].loops), 6000 - Math.PI * 100, 20), 'island kept');
  const st = G.stretch(rect, [90, -10, 110, 70], 50, 0, {});
  const up2 = AS.refreshAssoc([st, hole, h], new Set(['r']), {});
  ok(near(Math.max(...up2[0].loops[0].map((p) => p[0])), 150), 'stretched');
  const up3 = AS.refreshAssoc([rect, hole, G.transform(h, G.matTranslate(1, 0))], new Set(['h']), {});
  ok(up3[0].assoc === false && !up3[0].bnd, 'hatch moved alone lets go');
  const up4 = AS.refreshAssoc([hole, h], new Set(['r']), {});
  ok(up4[0].assoc === false, 'erased boundary lets go');
  // gap tolerance
  const open = [Ln('1', 0, 0, 50, 0), Ln('2', 50, 0, 50, 30), Ln('3', 50, 30, 0, 30), Ln('4', 0, 30, 0, 0.4)];
  ok(H.buildRegions(open).pick([5, 5]) === null && H.buildRegions(open, { gapTol: 0.5 }).pick([5, 5]) !== null, 'HPGAPTOL bridges the gap');
  // hatch grip: the centre grip moves the hatch
  const g = GR.gripPoints(h, {});
  ok(g.length === 1 && g[0].kind === 'hcen', 'centre grip');
  const mv = GR.stretchGrip(h, g[0], [g[0].pt[0] + 5, g[0].pt[1]]);
  ok(near(mv.loops[0][0][0], h.loops[0][0][0] + 5), 'grip moves the hatch');
}

// ---- gradients
{
  const gh = { id: 'g', type: 'hatch', layer: '0', color: 256, pattern: 'GRADIENT', loops: [[[0, 0], [40, 0], [40, 20], [0, 20]]], grad: { name: 'LINEAR', c1: 1, c2: 5, angle: 0 } };
  const gg = H.gradientGeom(gh);
  ok(gg.kind === 'linear' && near(gg.p0[0], 0) && near(gg.p1[0], 40), 'linear gradient spans the box');
  ok(H.gradientGeom({ ...gh, grad: { name: 'SPHERICAL' } }).kind === 'radial', 'spherical is radial');
  ok(H.isSolid(gh) && H.hatchSegments(gh).solid, 'gradient fills as a solid');
  const doc = { layers: [{ name: '0', color: 7, visible: true }], blocks: {}, ents: [gh] };
  const svg = toSVG(doc, {});
  ok(/<linearGradient[^>]*>.*stop-color="#ff0000".*stop-color="#0000ff"/.test(svg) && /fill="url\(#grad\d+\)"/.test(svg), 'SVG gradient');
  const pdf = Buffer.from(toPDF(doc, {})).toString('latin1');
  ok(/W\* n/.test(pdf) && (pdf.match(/ rg\n/g) || []).length >= 60, 'PDF banded gradient inside a clip');
  const back = parseDXF(writeDXF(doc, { version: 'R2000' }));
  ok(back.ents.some((e) => e.type === 'hatch'), 'gradient written as a solid hatch');
}

// ---- tables
{
  let t = { ...TB.makeTable({ x: 0, y: 0, rows: 2, cols: 3, rowH: 10, colW: 30 }), id: 't', layer: '0', color: 256 };
  ok(t.rows.length === 4 && t.merges.length === 1, 'title + header + 2 rows, title merged');
  t = TB.setCell(t, 0, 0, { text: 'Title' }); t = TB.setCell(t, 2, 1, { text: 'x' });
  const g = TB.tableGeometry(t, {});
  ok(g.texts.length === 2, 'texts');
  const internalAtTitle = g.lines.filter((l) => near(l[1], 0) && near(l[3], -10) && l[0] > 1 && l[0] < 89);
  ok(internalAtTitle.length === 0, 'no vertical lines inside the merged title');
  ok(JSON.stringify(TB.cellAt(t, [45, -25])) === '[2,1]' && JSON.stringify(TB.cellAt(t, [80, -5])) === '[0,0]', 'cellAt (merged → anchor)');
  const m = TB.mergeCells(t, 2, 0, 3, 1);
  ok(m.merges.some((q) => q[0] === 2 && q[1] === 0 && q[2] === 2 && q[3] === 2) && m.cells[2][0].text === 'x', 'merge keeps the text');
  ok(G.bbox(t, {}).join() === '0,-40,90,0', 'bbox');
  const r = G.transform(t, G.matRotate(Math.PI / 2, 0, 0));
  ok(near(r.rot, Math.PI / 2), 'rotates');
  ok(G.explode(t, {}).filter((e) => e.type === 'mtext').length === 2, 'explode to lines + text');
  const doc = { layers: [{ name: '0', color: 7, visible: true }], blocks: {}, ents: [t] };
  const d12 = writeDXF(doc);
  ok(/\*T1/.test(d12) && !/ACAD_TABLE/.test(d12), 'R12: table as anonymous *T block');
  const b12 = parseDXF(d12);
  ok(b12.ents.some((e) => e.type === 'insert' && e.block === '*T1'), 'reads back as a block insert');
  ok(toSVG(doc, {}).includes('Title'), 'SVG text');
  const tt = TB.fitRows(TB.setCell(t, 2, 2, { text: 'a\\Pb\\Pc' }), {});
  ok(tt.rows[2] > t.rows[2], 'row grows to fit three lines');
}

// ---- isometric helpers
{
  ok(ISO.nextPlane('left') === 'top' && ISO.nextPlane('top') === 'right' && ISO.nextPlane('right') === 'left', 'isoplane cycle');
  const q = ISO.isoSnap([8.7, 5.1], 10);
  ok(near(q[0], 10 * Math.cos(Math.PI / 6)) && near(q[1], 5), 'iso snap lattice');
  const o = ISO.isoOrtho([0, 0], [10, 1], 'top');
  ok(near(Math.atan2(o[1], o[0]), Math.PI / 6), 'ortho along 30° in the top plane');
  const v = ISO.isoOrtho([0, 0], [1, 10], 'top');
  const av = ((Math.atan2(v[1], v[0]) * 180) / Math.PI + 360) % 180;
  ok(near(av, 30, 1e-6) || near(av, 150, 1e-6), 'top plane has no vertical: ' + av);
  const w = ISO.isoOrtho([0, 0], [1, 10], 'left');
  ok(near(w[0], 0), 'left plane keeps the vertical');
  const c = ISO.isoCirclePts([0, 0], 10, 'left');
  ok(c.length === 64 && c.some((p) => near(p[0], 0) && near(p[1], 10)), 'left isocircle reaches r along 90°');
}

// ---- splines, divide / measure, lengthen, overkill
{
  const s = CV.splineFromFit([[0, 0], [10, 10], [20, 0], [30, 10], [40, 0]]);
  ok(s.spline.ctrl.length === 5 && s.spline.knots.length === 9, 'cubic interpolation: control points and knots');
  for (const f of s.spline.fit) ok(s.pts.some((p) => near(p[0], f[0], 1e-6) && near(p[1], f[1], 1e-6)), 'passes through ' + f);
  const e = { id: 's', type: 'polyline', layer: '0', color: 256, ...s };
  ok(CV.splineValid(e) && !CV.splineValid({ ...e, pts: e.pts.slice(1) }), 'spline data valid until the curve is cut');
  const moved = G.transform(e, G.matTranslate(5, 0));
  ok(near(moved.spline.fit[0][0], 5), 'fit points move with the spline');
  const gp = GR.gripPoints(e, {});
  ok(gp.length === 5 && gp.every((g) => g.kind === 'fit'), 'grips on fit points');
  const st = GR.stretchGrip(e, gp[2], [20, -10]);
  ok(st.pts.some((p) => near(p[0], 20) && near(p[1], -10)), 'fit grip reshapes');
  const d2000 = writeDXF({ layers: [{ name: '0', color: 7 }], blocks: {}, ents: [e] }, { version: 'R2000' });
  ok(/\n *0\r\nSPLINE\r\n/.test(d2000), 'R2000 SPLINE');
  const sb = parseDXF(d2000).ents[0];
  ok(sb.type === 'polyline' && sb.spline && sb.spline.fit.length === 5, 'SPLINE reads back with its fit points');
  ok(!/SPLINE/.test(writeDXF({ layers: [{ name: '0', color: 7 }], blocks: {}, ents: [e] })), 'R12 writes a polyline');
  const cvs = CV.splineFromCV([[0, 0], [10, 10], [20, 0], [30, 10]]);
  ok(near(cvs.pts[0][0], 0) && near(cvs.pts.at(-1)[0], 30), 'CV spline ends on its end vertices');

  const line = Ln('l', 0, 0, 100, 0);
  ok(CV.divideStations(line, 5).length === 4, 'divide a line into 5: 4 points');
  ok(CV.divideStations({ type: 'circle', cx: 0, cy: 0, r: 10 }, 6).length === 6, 'divide a circle into 6: 6 points');
  const ms = CV.measureStations(line, 30, [100, 0]);
  ok(ms.length === 3 && near(ms[0].pt[0], 70), 'measure starts at the end nearest the pick');
  ok(CV.divideStations({ type: 'polyline', pts: [[0, 0], [10, 0], [10, 10]], closed: false }, 4).map((q) => q.pt.join()).join(';') === '5,0;10,0;10,5', 'divide a polyline');

  ok(near(CV.lengthen(line, [100, 0], 'delta', 10).x2, 110), 'lengthen delta');
  ok(near(CV.lengthen(line, [0, 0], 'delta', 10).x1, -10), 'lengthen at the start');
  ok(near(CV.lengthen(line, [100, 0], 'percent', 50).x2, 50), 'lengthen percent');
  ok(near(CV.lengthen(line, [100, 0], 'total', 70).x2, 70), 'lengthen total');
  ok(near(CV.lengthen(line, [100, 0], 'to', [130, 9]).x2, 130), 'lengthen dynamic');
  const arc = { type: 'arc', cx: 0, cy: 0, r: 10, a1: 0, a2: Math.PI / 2 };
  ok(near(CV.lengthen(arc, [0, 10], 'delta', Math.PI / 2, { angle: true }).a2, Math.PI), 'lengthen arc by angle');
  ok(near(CV.lengthen(arc, [0, 10], 'total', 10 * Math.PI).a2, Math.PI), 'lengthen arc to a total length');
  ok(CV.lengthen(line, [100, 0], 'delta', -100) === null, 'cannot shrink to nothing');

  const ok1 = CV.overkill([Ln('a', 0, 0, 100, 0), Ln('b', 50, 0, 150, 0), Ln('c', 100, 0, 0, 0), Ln('d', 0, 5, 10, 5), { id: 'e', type: 'circle', layer: '0', color: 256, cx: 0, cy: 0, r: 2 }, { id: 'f', type: 'circle', layer: '0', color: 256, cx: 0, cy: 0, r: 2 }]);
  ok(ok1.remove.length === 4 && ok1.add.length === 1 && near(ok1.add[0].x1, 0) && near(ok1.add[0].x2, 150), 'overkill merges overlaps and drops copies: ' + JSON.stringify(ok1));
  ok(CV.overkill([Ln('a', 0, 0, 10, 0), Ln('b', 10, 0, 20, 0)]).remove.length === 0, 'end-to-end lines stay apart');
  ok(CV.overkill([Ln('a', 0, 0, 10, 0), { ...Ln('b', 0, 0, 10, 0), layer: 'X' }]).remove.length === 0, 'different layers stay');
}

// ---- points, construction lines, donut, revcloud; DXF for them
{
  const doc = { layers: [{ name: '0', color: 7, visible: true }], blocks: {}, pdmode: 3, pdsize: 2,
    ents: [{ id: 'p', type: 'point', layer: '0', color: 256, x: 5, y: 5 }, { id: 'x', type: 'xline', layer: '0', color: 1, x: 0, y: 0, dx: 1, dy: 0 },
      { id: 'r', type: 'ray', layer: '0', color: 2, x: 0, y: 0, dx: 0, dy: 1 }, Ln('l', 0, 0, 50, 20), { id: 'd', layer: '0', color: 256, ...CV.donutEnt([20, 20], 2, 6) }] };
  ok(G.snapPoints(doc.ents[0], doc).node.length === 1, 'node snap on a point');
  ok(G.bbox(doc.ents[1], doc).every((v) => !isFinite(v)), 'xline has no extents');
  ok(G.intersect(doc.ents[1], { type: 'line', x1: 1e5, y1: -5, x2: 1e5, y2: 5 }, doc).length === 1, 'xline reaches far away');
  ok(near(G.dist(doc.ents[2], [0, -5], doc), 5), 'ray only goes one way');
  const r12 = writeDXF(doc);
  ok(/\n *0\r\nPOINT\r\n *8\r\n0\r\n/.test(r12), 'R12 POINT');
  ok(!/XLINE|\n *0\r\nRAY\r\n/.test(r12), 'R12: endless lines cut to lines');
  const b12 = parseDXF(r12);
  ok(b12.ents.filter((e) => e.type === 'line').length === 3 && b12.ents.some((e) => e.type === 'point'), 'R12 read back');
  const r20 = writeDXF(doc, { version: 'R2000' });
  ok(/\n *0\r\nXLINE\r\n/.test(r20) && /\n *0\r\nRAY\r\n/.test(r20), 'R2000 XLINE and RAY');
  const b20 = parseDXF(r20);
  ok(b20.ents.some((e) => e.type === 'xline') && b20.ents.some((e) => e.type === 'ray' && near(e.dy, 1)), 'R2000 read back');
  const svg = toSVG(doc, {});
  ok((svg.match(/<line /g) || []).length >= 5, 'SVG: point cross + clipped construction lines + line');
  const cloud = CV.revcloudPts([[0, 0], [40, 0], [40, 20], [0, 20]], 5, true);
  ok(cloud.length > 60 && Math.min(...cloud.map((p) => p[1])) < -0.5, 'cloud arcs bulge outward');
  ok(doc.ents[4].loops.length === 2 && near(H.hatchArea(doc.ents[4].loops), Math.PI * 8, 0.1), 'donut ring area');
  // groups survive R2000 DXF
  const gd = { layers: [{ name: '0', color: 7 }], blocks: {}, ents: [Ln('a', 0, 0, 1, 0), Ln('b', 0, 1, 1, 1)], groups: [{ name: 'G1', ids: ['a', 'b'], desc: 'pair' }] };
  const gb = parseDXF(writeDXF(gd, { version: 'R2000' }));
  ok(gb.groups && gb.groups[0].name === 'G1' && gb.groups[0].ids.length === 2, 'GROUP objects round trip');
  ok(GP.expandIds(gd, ['a']).length === 2 && GP.expandIds({ ...gd, groups: [{ ...gd.groups[0], off: true }] }, ['a']).length === 1, 'group expansion');
  ok(GP.prune(gd.groups, (id) => id !== 'a')[0].ids.join() === 'b' && GP.prune(gd.groups, () => false).length === 0, 'group prune');
  // ezdxf (optional) opens the R2000 file with SPLINE / XLINE / GROUP
  try {
    const all = { ...doc, ents: [...doc.ents, { id: 's', type: 'polyline', layer: '0', color: 256, ...CV.splineFromFit([[0, 0], [10, 10], [20, 0], [30, 5]]) }], groups: [{ name: 'G1', ids: ['p', 'l'] }] };
    writeFileSync('/tmp/lw-r8-2000.dxf', writeDXF(all, { version: 'R2000' }));
    const out = execSync(`python3 -I -c "import ezdxf,sys; d=ezdxf.readfile(sys.argv[1]); a=d.audit(); m=d.modelspace(); print(len(m.query('SPLINE')), len(m.query('XLINE')), len(m.query('POINT')), len(d.groups), len(a.errors))" /tmp/lw-r8-2000.dxf`, { stdio: 'pipe' }).toString().trim().split(/\s+/).map(Number);
    ok(out[0] === 1 && out[1] === 1 && out[2] === 1 && out[3] === 1 && out[4] === 0, 'ezdxf reads SPLINE, XLINE, POINT, GROUP with no audit errors: ' + out);
  } catch (e) { if (!/No module named|not found|ENOENT/i.test(String(e.stderr || e.message))) ok(false, 'ezdxf: ' + String(e.stderr || e.message).slice(0, 400)); }
}

console.log(`${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
