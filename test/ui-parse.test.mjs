// UI non-DOM tests: command-line parsing + scripted command runs against real geom.js.
// Run: node --test test/ui-parse.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../web/cmdparse.js';
import * as G from '../web/geom.js';
import { CMDS } from '../web/commands.js';
import * as T from '../web/tracking.js';
import * as GR from '../web/grips.js';
import * as D from '../web/dynin.js';
import * as SL from '../web/selection.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const closePt = (p, q) => { close(p[0], q[0], 1e-9); close(p[1], q[1], 1e-9); };

test('absolute, relative and polar input', () => {
  const ctx = { last: [10, 20] };
  closePt(P.parsePointInput('3,4', ctx).pt, [3, 4]);
  closePt(P.parsePointInput(' -1.5 , 2e1 ', ctx).pt, [-1.5, 20]);
  closePt(P.parsePointInput('#5,6', ctx).pt, [5, 6]);
  closePt(P.parsePointInput('@5,-5', ctx).pt, [15, 15]);
  closePt(P.parsePointInput('@', ctx).pt, [10, 20]);
  closePt(P.parsePointInput('@10<90', ctx).pt, [10, 30]);
  closePt(P.parsePointInput('@2<180', ctx).pt, [8, 20]);
  closePt(P.parsePointInput('10<0', ctx).pt, [10, 0]);
  assert.equal(P.parsePointInput('abc', ctx), null);
  assert.equal(P.parsePointInput('1,2,3', ctx), null);
  assert.equal(P.parsePointInput('', ctx), null);
});

test('plain distance uses base + direction', () => {
  const r = P.parsePointInput('5', { base: [1, 1], dir: [0, 10] });
  assert.equal(r.kind, 'dist'); assert.equal(r.value, 5); closePt(r.pt, [1, 6]);
  const r2 = P.parsePointInput('7.5', {});
  assert.equal(r2.kind, 'dist'); assert.equal(r2.pt, null);
});

test('aliases and keywords', () => {
  for (const [a, c] of Object.entries({ L: 'LINE', pl: 'PLINE', REC: 'RECT', C: 'CIRCLE', A: 'ARC', T: 'MTEXT', M: 'MOVE', CO: 'COPY', RO: 'ROTATE', SC: 'SCALE', MI: 'MIRROR', O: 'OFFSET', TR: 'TRIM', EX: 'EXTEND', E: 'ERASE', X: 'EXPLODE', B: 'BLOCK', I: 'INSERT', DLI: 'DIMLIN', DAL: 'DIMALIGNED', DRA: 'DIMRAD', DDI: 'DIMDIA', U: 'UNDO', REDO: 'REDO', Z: 'ZOOM', ZE: 'ZE', F: 'FILLET', CHA: 'CHAMFER', S: 'STRETCH', AR: 'ARRAY', POL: 'POLYGON', EL: 'ELLIPSE', J: 'JOIN', BR: 'BREAK', MA: 'MATCHPROP', DI: 'DIST', LI: 'LIST', ED: 'TEXTEDIT', DDEDIT: 'TEXTEDIT', MT: 'MTEXT', DT: 'TEXT', LA: 'LAYER', P: 'PAN', RE: 'REGEN', PU: 'PURGE', QSAVE: 'SAVE', RECTANG: 'RECT', POLYLINE: 'PLINE', ERASE: 'ERASE', ID: 'ID', CLOSE: 'CLOSE', DIM: 'DIM' })) assert.equal(P.resolveCommand(a), c, a);
  assert.equal(P.resolveCommand('nope'), null);
  assert.equal(P.matchKeyword('c', ['Close', 'Undo']), 'Close');
  assert.equal(P.matchKeyword('2p', ['2P', '3P']), '2P');
  assert.equal(P.matchKeyword('y', ['Yes', 'No']), 'Yes');
  assert.equal(P.matchKeyword('x', ['Yes', 'No']), null);
});

test('maths helpers', () => {
  const a = P.arcFrom3([1, 0], [0, 1], [-1, 0]);
  close(a.cx, 0); close(a.cy, 0); close(a.r, 1); close(a.a1, 0); close(a.a2, Math.PI);
  const b = P.arcFrom3([-1, 0], [0, 1], [1, 0]); // clockwise pick → stored CCW from end to start
  close(b.a1, 0); close(b.a2, Math.PI);
  assert.equal(P.arcFrom3([0, 0], [1, 1], [2, 2]), null);
  closePt(P.orthoPoint([0, 0], [5, 2]), [5, 0]);
  closePt(P.orthoPoint([0, 0], [1, -4]), [0, -4]);
  for (const s of [0.01, 0.3, 1, 3.7, 50, 1234]) { const st = P.niceStep(s, 12); assert.ok(st * s >= 12 && st * s < 12 * 2.6, `${s}→${st}`); }
  assert.equal(P.fmt(1.50000), '1.5'); assert.equal(P.fmt(-0.00001), '0');
});

// ---- scripted command harness (mimics app.js ctx without DOM)
function harness(inputs) {
  const doc = { version: 1, layers: [{ name: '0', color: 7, visible: true, locked: false }], current: '0', blocks: {}, ents: [], dimStyle: { textH: 2.5, arrow: 2.5, ext: 1.25, gap: 0.625, dec: 2 } };
  const q = inputs.slice(); const sel = new Set();
  const next = () => { const v = q.shift(); return Promise.resolve(typeof v === 'function' ? v(doc) : v === undefined ? null : v); };
  const c = {
    doc, st: { textH: 2.5, textRot: 0, offsetDist: 0, lastR: 0 },
    point: (p, o) => { if (o && o.preview) o.preview([3, 3]); return next(); }, dist: next, angle: next, string: next, entity: next, keyword: next, select: next,
    add: (e) => { const n = { ...e, id: G.newId(), layer: e.layer ?? '0', color: e.color ?? 256 }; doc.ents.push(n); return n; },
    update: (e) => { const i = doc.ents.findIndex((x) => x.id === e.id); doc.ents[i] = e; },
    remove: (ids) => { doc.ents = doc.ents.filter((e) => !ids.includes(e.id)); c.doc.ents = doc.ents; },
    replace: (id, ents) => { const i = doc.ents.findIndex((x) => x.id === id); const out = ents.map((e) => ({ ...e, id: G.newId() })); doc.ents.splice(i, 1, ...out); return out; },
    setEnts: (e) => { doc.ents = e; }, setBlock: (n, d) => { doc.blocks[n] = d; },
    get: (id) => doc.ents.find((e) => e.id === id), visibleEnts: () => doc.ents, msg: () => {}, setLast: () => {}, clearSel: () => sel.clear(),
  };
  return { c, doc };
}
const ids = (doc, type) => doc.ents.filter((e) => !type || e.type === type).map((e) => e.id);

test('LINE chain with Undo and Close', async () => {
  const { c, doc } = harness([[0, 0], [10, 0], [10, 10], 'Undo', [10, 5], 'Close']);
  await CMDS.LINE(c);
  assert.equal(doc.ents.length, 3);
  const last = doc.ents[2]; closePt([last.x2, last.y2], [0, 0]);
});

test('RECT, CIRCLE 2P, ARC 3P, PLINE closed, TEXT', async () => {
  let h = harness([[0, 0], [20, 10]]); await CMDS.RECT(h.c); assert.equal(h.doc.ents[0].pts.length, 4); assert.equal(h.doc.ents[0].closed, true);
  h = harness(['2P', [0, 0], [10, 0]]); await CMDS.CIRCLE(h.c); close(h.doc.ents[0].r, 5); close(h.doc.ents[0].cx, 5);
  h = harness([[0, 0], 7]); await CMDS.CIRCLE(h.c); close(h.doc.ents[0].r, 7);
  h = harness([[1, 0], [0, 1], [-1, 0]]); await CMDS.ARC(h.c); assert.equal(h.doc.ents[0].type, 'arc');
  h = harness([[0, 0], [5, 0], [5, 5], 'Close']); await CMDS.PLINE(h.c); assert.equal(h.doc.ents[0].closed, true);
  h = harness([[0, 0], 5, 0, 'Hello world']); await CMDS.TEXT(h.c); assert.equal(h.doc.ents[0].text, 'Hello world'); assert.equal(h.doc.ents[0].h, 5);
});

test('MOVE / COPY / ROTATE / MIRROR / SCALE via geom transforms', async () => {
  const h = harness([]); const ln = h.c.add({ type: 'line', x1: 0, y1: 0, x2: 10, y2: 0 });
  const run = async (cmd, inputs) => { h.c.point = h.c.dist = h.c.angle = h.c.keyword = h.c.select = (() => { const q = inputs.slice(); return () => Promise.resolve(q.length ? q.shift() : null); })(); await CMDS[cmd](h.c); };
  await run('MOVE', [[ln.id], [0, 0], [5, 5]]); closePt([h.doc.ents[0].x1, h.doc.ents[0].y1], [5, 5]);
  await run('COPY', [[ln.id], [0, 0], [0, 10], [0, 20], null]); assert.equal(h.doc.ents.length, 3);
  await run('ROTATE', [[ln.id], [5, 5], Math.PI / 2]); closePt([h.doc.ents[0].x2, h.doc.ents[0].y2], [5, 15]);
  await run('SCALE', [[ln.id], [5, 5], 2]); closePt([h.doc.ents[0].x2, h.doc.ents[0].y2], [5, 25]);
  await run('MIRROR', [[ln.id], [0, 0], [0, 1], 'No']); assert.equal(h.doc.ents.length, 4);
  await run('ERASE', [[ln.id]]); assert.equal(h.doc.ents.length, 3);
});

test('OFFSET, TRIM, EXTEND, BLOCK/INSERT, EXPLODE, DIMs', async () => {
  let h = harness([]); const a = h.c.add({ type: 'line', x1: 0, y1: 0, x2: 10, y2: 0 });
  let q = [3, { ent: a, pt: [5, 0] }, [5, 1], null];
  h.c.dist = h.c.entity = h.c.point = () => Promise.resolve(q.shift() ?? null);
  await CMDS.OFFSET(h.c); assert.equal(h.doc.ents.length, 2); close(h.doc.ents[1].y1, 3);

  h = harness([]); const hz = h.c.add({ type: 'line', x1: 0, y1: 0, x2: 10, y2: 0 }); h.c.add({ type: 'line', x1: 5, y1: -5, x2: 5, y2: 5 });
  q = [[], { ent: hz, pt: [8, 0] }, null];
  h.c.select = h.c.entity = () => Promise.resolve(q.shift() ?? null);
  await CMDS.TRIM(h.c); const t = h.doc.ents.find((e) => e.y1 === 0 && e.y2 === 0); close(Math.max(t.x1, t.x2), 5);

  h = harness([]); const s = h.c.add({ type: 'line', x1: 0, y1: 0, x2: 3, y2: 0 }); h.c.add({ type: 'line', x1: 8, y1: -5, x2: 8, y2: 5 });
  q = [[], { ent: s, pt: [2.5, 0] }, null];
  h.c.select = h.c.entity = () => Promise.resolve(q.shift() ?? null);
  await CMDS.EXTEND(h.c); close(h.doc.ents[0].x2, 8);

  h = harness([]); const r = h.c.add({ type: 'circle', cx: 0, cy: 0, r: 2 });
  q = ['Bolt', [0, 0], [r.id]]; h.c.string = h.c.point = h.c.select = h.c.keyword = () => Promise.resolve(q.shift() ?? null);
  await CMDS.BLOCK(h.c); assert.ok(h.doc.blocks.Bolt); assert.equal(h.doc.ents[0].type, 'insert');
  q = ['bolt', [10, 10], 2, 2, 0]; h.c.string = h.c.point = h.c.dist = h.c.angle = () => Promise.resolve(q.shift() ?? null);
  await CMDS.INSERT(h.c); assert.equal(h.doc.ents.length, 2);
  const bb = G.bbox(h.doc.ents[1], h.doc); close(bb[2], 14, 1e-6);
  q = [[h.doc.ents[1].id]]; h.c.select = () => Promise.resolve(q.shift() ?? null);
  await CMDS.EXPLODE(h.c); assert.ok(h.doc.ents.some((e) => e.type === 'circle' && Math.abs(e.r - 4) < 1e-9));

  h = harness([[0, 0], [10, 0], [5, 5]]); await CMDS.DIMLIN(h.c); close(G.measure(h.doc.ents[0]), 10);
  h = harness([]); const cc = h.c.add({ type: 'circle', cx: 0, cy: 0, r: 3 });
  q = [{ ent: cc, pt: [3, 0] }, [6, 6]]; h.c.entity = h.c.point = () => Promise.resolve(q.shift() ?? null);
  await CMDS.DIMDIA(h.c); close(G.measure(h.doc.ents[1]), 6);
  const g = G.dimGeometry(h.doc.ents[1], h.doc); assert.ok(g.lines.length && g.text);
});

test('FILLET: radius option, two lines, polyline', async () => {
  const h = harness([]); const a = h.c.add({ type: 'line', x1: 0, y1: 0, x2: 10, y2: 0 }); const b = h.c.add({ type: 'line', x1: 12, y1: 2, x2: 12, y2: 10 });
  let q = ['Radius', 2, { ent: a, pt: [5, 0] }, { ent: b, pt: [12, 8] }];
  h.c.entity = h.c.dist = () => Promise.resolve(q.shift() ?? null);
  await CMDS.FILLET(h.c);
  assert.equal(h.doc.ents.length, 3); const arc = h.doc.ents.find((e) => e.type === 'arc'); close(arc.r, 2); close(arc.cx, 10); close(arc.cy, 2);
  close(h.c.get(b.id).y2, 2); assert.equal(h.c.st.filletR, 2);
  const sq = h.c.add({ type: 'polyline', pts: [[0, 20], [10, 20], [10, 30], [0, 30]], closed: true });
  q = ['Polyline', { ent: sq, pt: [5, 20] }];
  await CMDS.FILLET(h.c); assert.equal(h.c.get(sq.id).pts.filter((p) => p[2]).length, 4);
  h.c.st.filletR = 0; // sharp corner
  const c1 = h.c.add({ type: 'line', x1: 0, y1: 50, x2: 4, y2: 50 }), c2 = h.c.add({ type: 'line', x1: 6, y1: 52, x2: 6, y2: 60 });
  q = [{ ent: c1, pt: [1, 50] }, { ent: c2, pt: [6, 58] }];
  await CMDS.FILLET(h.c); close(h.c.get(c1.id).x2, 6); close(h.c.get(c2.id).y2, 50);
});

test('CHAMFER: distances and two lines', async () => {
  const h = harness([]); const a = h.c.add({ type: 'line', x1: 0, y1: 0, x2: 10, y2: 0 }); const b = h.c.add({ type: 'line', x1: 10, y1: 0, x2: 10, y2: 10 });
  const q = ['Distance', 2, 3, { ent: a, pt: [2, 0] }, { ent: b, pt: [10, 8] }];
  h.c.entity = h.c.dist = () => Promise.resolve(q.shift() ?? null);
  await CMDS.CHAMFER(h.c);
  close(h.c.get(a.id).x2, 8); close(h.c.get(b.id).y2, 3);
  const ch = h.doc.ents.find((e) => e.id !== a.id && e.id !== b.id); assert.equal(ch.type, 'line'); close(Math.hypot(ch.x2 - ch.x1, ch.y2 - ch.y1), Math.hypot(2, 3));
});

test('ARRAY rectangular and polar', async () => {
  let h = harness([]); const ln = h.c.add({ type: 'line', x1: 0, y1: 0, x2: 5, y2: 0 });
  let q = [[ln.id], 'Rectangular', '3', '4', 10, 20];
  h.c.select = h.c.keyword = h.c.string = h.c.dist = () => Promise.resolve(q.shift() ?? null);
  await CMDS.ARRAY(h.c);
  assert.equal(h.doc.ents.length, 12);
  assert.ok(h.doc.ents.some((e) => Math.abs(e.x1 - 60) < 1e-9 && Math.abs(e.y1 - 20) < 1e-9));
  h = harness([]); const c0 = h.c.add({ type: 'circle', cx: 10, cy: 0, r: 1 });
  q = [[c0.id], 'Polar', [0, 0], '4', 2 * Math.PI, 'Yes'];
  h.c.select = h.c.keyword = h.c.string = h.c.point = h.c.angle = () => Promise.resolve(q.shift() ?? null);
  await CMDS.ARRAY(h.c);
  assert.equal(h.doc.ents.length, 4);
  assert.ok(h.doc.ents.some((e) => Math.abs(e.cx) < 1e-9 && Math.abs(e.cy - 10) < 1e-9));
  assert.ok(h.doc.ents.some((e) => Math.abs(e.cx + 10) < 1e-9 && Math.abs(e.cy) < 1e-9));
});

test('POLYGON inscribed, circumscribed, edge', async () => {
  let h = harness(['6', [0, 0], 'Inscribed', [10, 0]]); await CMDS.POLYGON(h.c);
  let p = h.doc.ents[0]; assert.equal(p.pts.length, 6); assert.equal(p.closed, true); closePt(p.pts[0], [10, 0]);
  h = harness(['4', [0, 0], 'Circumscribed', [5, 0]]); await CMDS.POLYGON(h.c);
  p = h.doc.ents[0]; assert.equal(p.pts.length, 4); closePt(p.pts[0], [5, 5]);
  h = harness(['4', 'Edge', [0, 0], [10, 0]]); await CMDS.POLYGON(h.c);
  closePt(h.doc.ents[0].pts[2], [10, 10]);
});

test('JOIN lines into one closed polyline', async () => {
  const h = harness([]);
  const a = h.c.add({ type: 'line', x1: 0, y1: 0, x2: 10, y2: 0, layer: 'A', color: 3 });
  const b = h.c.add({ type: 'line', x1: 10, y1: 10, x2: 10, y2: 0 });
  const c2 = h.c.add({ type: 'polyline', pts: [[10, 10], [0, 10], [0, 0]], closed: false });
  const q = [[a.id, b.id, c2.id]]; h.c.select = () => Promise.resolve(q.shift() ?? null);
  await CMDS.JOIN(h.c);
  assert.equal(h.doc.ents.length, 1); const pl = h.doc.ents[0];
  assert.equal(pl.type, 'polyline'); assert.equal(pl.closed, true); assert.equal(pl.pts.length, 4); assert.equal(pl.layer, 'A'); assert.equal(pl.color, 3);
});

test('BREAK line between two points and with First point option', async () => {
  let h = harness([]); let ln = h.c.add({ type: 'line', x1: 0, y1: 0, x2: 10, y2: 0 });
  let q = [{ ent: ln, pt: [3, 0] }, [7, 0]];
  h.c.entity = h.c.point = () => Promise.resolve(q.shift() ?? null);
  await CMDS.BREAK(h.c);
  assert.equal(h.doc.ents.length, 2); assert.ok(h.doc.ents.some((e) => Math.abs(e.x2 - 3) < 1e-9)); assert.ok(h.doc.ents.some((e) => Math.abs(e.x1 - 7) < 1e-9));
  h = harness([]); const ci = h.c.add({ type: 'circle', cx: 0, cy: 0, r: 5 });
  q = [{ ent: ci, pt: [0, -5] }, 'First point', [5, 0], [0, 5]];
  h.c.entity = h.c.point = () => Promise.resolve(q.shift() ?? null);
  await CMDS.BREAK(h.c);
  assert.equal(h.doc.ents.length, 1); assert.equal(h.doc.ents[0].type, 'arc'); close(h.doc.ents[0].a1, Math.PI / 2); close(h.doc.ents[0].a2, 0);
});

// ---- drafting aids: polar tracking, snap tracking, overrides, cursor input, grips, selection shapes
test('polar snapping maths', () => {
  const r = T.polarSnap([0, 0], [10, 0.3], 90, 0.5);
  closePt(r.pt, [10, 0]); close(r.ang, 0); close(r.dist, 10);
  assert.equal(T.polarSnap([0, 0], [10, 2], 90, 0.5), null); // too far off the path
  const r45 = T.polarSnap([1, 1], [8.1, 7.9], 45, 0.5);
  close(r45.ang, Math.PI / 4); close(r45.pt[0] - 1, r45.pt[1] - 1);
  const r30 = T.polarSnap([0, 0], [-8.6, -5.05], 30, 0.2);
  close(r30.ang, (210 * Math.PI) / 180);
  const r225 = T.polarSnap([0, 0], [Math.cos(0.393) * 5, Math.sin(0.393) * 5], 22.5, 0.05);
  close(r225.ang, Math.PI / 8);
  assert.equal(T.polarAngles(90).length, 4); assert.equal(T.polarAngles(22.5).length, 16); assert.equal(T.polarAngles(5).length, 72);
  assert.deepEqual(T.POLAR_INCS, [90, 45, 30, 22.5, 18, 15, 10, 5]);
});

test('tracking paths and their intersection', () => {
  closePt(T.pathIntersect([0, 0], 0, [5, -3], Math.PI / 2), [5, 0]);
  assert.equal(T.pathIntersect([0, 0], 0, [0, 1], Math.PI), null);
  closePt(T.pathIntersect([0, 0], Math.PI / 4, [10, 0], (3 * Math.PI) / 4), [5, 5]);
  // two acquired points: horizontal from A and vertical from B cross at (B.x, A.y)
  const t = T.trackSnap([20.3, 9.8], { acquired: [[0, 10], [20, 0]], tol: 1 });
  assert.equal(t.kind, 'cross'); closePt(t.pt, [20, 10]);
  // near one path only
  const t1 = T.trackSnap([7, 10.4], { acquired: [[0, 10], [20, 0]], tol: 1 });
  assert.equal(t1.kind, 'path'); closePt(t1.pt, [7, 10]);
  // polar ray from the base crossing a tracking line from an acquired point
  const t2 = T.trackSnap([10.2, 10.1], { base: [0, 0], polarInc: 45, acquired: [[10, -5]], tol: 1 });
  assert.equal(t2.kind, 'cross'); closePt(t2.pt, [10, 10]);
  assert.equal(T.trackSnap([3, 7], { base: [0, 0], polarInc: 90, tol: 0.5 }), null);
});

test('typed snap overrides and the special snaps', () => {
  for (const [k, v] of Object.entries({ END: 'end', endp: 'end', MID: 'mid', CEN: 'cen', QUA: 'quad', INT: 'int', PER: 'per', NEA: 'nea', TAN: 'tan', INS: 'ins', NOD: 'node', FROM: 'from', M2P: 'm2p', MTP: 'm2p', NON: 'none', _end: 'end' })) assert.equal(T.parseOsnapOverride(k), v, k);
  for (const k of ['', 'L', 'C', '10,10', 'ENDX']) assert.equal(T.parseOsnapOverride(k), null, k);
  // perpendicular: to a line (extended), to a circle, to a polyline segment
  closePt(T.perpPoint({ type: 'line', x1: 0, y1: 0, x2: 10, y2: 0 }, [15, 5], [12, 0]), [15, 0]);
  closePt(T.perpPoint({ type: 'circle', cx: 0, cy: 0, r: 2 }, [10, 0], [3, 0]), [2, 0]);
  closePt(T.perpPoint({ type: 'polyline', pts: [[0, 0], [10, 0], [10, 10]], closed: false }, [4, 7], [9, 5]), [10, 7]);
  // tangent from an outside point to a circle: tangent point is at 90° to the radius
  const tp = T.tanPoint({ type: 'circle', cx: 0, cy: 0, r: 5 }, [10, 0], [2, 4]);
  close(tp[0] * (tp[0] - 10) + tp[1] * (tp[1] - 0), 0, 1e-9); assert.ok(tp[1] > 0); close(Math.hypot(tp[0], tp[1]), 5);
  assert.equal(T.tangentPoints([0, 0], 5, [1, 1]).length, 0);
  closePt(T.midOf([0, 0], [4, 6]), [2, 3]);
});

test("cursor input: '#' absolute, '@' and plain relative after the first point", () => {
  const ctx = { last: [10, 10], base: [10, 10] };
  closePt(D.dynResolve('5,0', ctx).pt, [15, 10]);
  closePt(D.dynResolve('@5,0', ctx).pt, [15, 10]);
  closePt(D.dynResolve('#5,0', ctx).pt, [5, 0]);
  closePt(D.dynResolve('10<90', ctx).pt, [10, 20]);
  closePt(D.dynResolve('5,5', { last: [10, 10], base: null }).pt, [5, 5]); // first point: absolute
  // command-line rules unchanged without dynRel
  closePt(P.parsePointInput('5,0', { last: [10, 10] }).pt, [5, 0]);
  closePt(P.parsePointInput('5,0', { last: [10, 10], dynRel: true }).pt, [15, 10]);
  closePt(P.parsePointInput('#5,0', { last: [10, 10], dynRel: true }).pt, [5, 0]);
  // locked fields: length typed, direction from cursor; angle locked, length from cursor projection
  closePt(D.dynResolve('5', { base: [0, 0], cursor: [0, 3], field: 0, locks: [null, null] }).pt, [0, 5]);
  closePt(D.dynResolve('', { base: [0, 0], cursor: [3, 4], locks: [null, 0] }).pt, [3, 0]);
  closePt(D.dynResolve('45', { base: [0, 0], cursor: [9, 9], field: 1, locks: [Math.SQRT2, null] }).pt, [1, 1]);
  closePt(D.applyLocks(null, [7, 8], [2, null]), [2, 8]);
  assert.equal(D.dynResolve('abc', { base: [0, 0] }), null);
  assert.deepEqual(D.dynFieldKinds(true), ['dist', 'ang']); assert.deepEqual(D.dynFieldKinds(false), ['x', 'y']);
});

test('grip modes cycle and grip edits', () => {
  assert.equal(GR.nextGripMode('STRETCH'), 'MOVE'); assert.equal(GR.nextGripMode('MOVE'), 'ROTATE');
  assert.equal(GR.nextGripMode('ROTATE'), 'SCALE'); assert.equal(GR.nextGripMode('SCALE'), 'MIRROR');
  assert.equal(GR.nextGripMode('MIRROR'), 'STRETCH');
  let m = 'STRETCH'; for (let i = 0; i < 10; i++) m = GR.nextGripMode(m); assert.equal(m, 'STRETCH');
  const doc = { layers: [], blocks: {}, ents: [] };
  const ln = { id: 'a', type: 'line', x1: 0, y1: 0, x2: 10, y2: 0 };
  assert.equal(GR.gripPoints(ln, doc).length, 3);
  assert.equal(GR.gripPoints({ type: 'circle', cx: 0, cy: 0, r: 1 }, doc).length, 5);
  assert.equal(GR.gripPoints({ type: 'polyline', pts: [[0, 0], [1, 0], [1, 1]], closed: true }, doc).length, 6);
  // stretch shared endpoint of two lines
  const l2 = { id: 'b', type: 'line', x1: 10, y1: 0, x2: 10, y2: 10 };
  const out = GR.stretchEnts([ln, l2], [10, 0], [12, 3], doc);
  assert.equal(out.length, 2); closePt([out[0].x2, out[0].y2], [12, 3]); closePt([out[1].x1, out[1].y1], [12, 3]);
  // mid grip moves the line; circle quadrant changes the radius
  const mv = GR.stretchGrip(ln, { pt: [5, 0], kind: 'mid' }, [5, 2]); close(mv.y1, 2); close(mv.y2, 2);
  close(GR.stretchGrip({ type: 'circle', cx: 0, cy: 0, r: 1 }, { pt: [1, 0], kind: 'quad' }, [0, 4]).r, 4);
  const arc = { type: 'arc', cx: 0, cy: 0, r: 1, a1: 0, a2: Math.PI };
  const a2 = GR.stretchGrip(arc, GR.gripPoints(arc)[1], [0, 2]); assert.ok(a2.r > 1);
  // matrices for the other modes
  const R = GR.gripMatrix('ROTATE', [0, 0], 90); const rl = G.transform(ln, R); closePt([rl.x2, rl.y2], [0, 10]);
  const Sc = GR.gripMatrix('SCALE', [0, 0], 2); close(G.transform(ln, Sc).x2, 20);
  close(G.transform(ln, GR.gripMatrix('MOVE', [0, 0], [1, 1])).y1, 1);
  close(G.transform(ln, GR.gripMatrix('MIRROR', [0, 0], [0, 1])).x2, -10);
  assert.equal(GR.gripMatrix('SCALE', [0, 0], 0), null);
  assert.equal(GR.gripAt([{ s: [100, 100] }, { s: [50, 50] }], [52, 49]).s[0], 50);
});

test('lasso, polygon and fence selection tests', () => {
  const sq = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.ok(SL.ptInPoly([5, 5], sq)); assert.ok(!SL.ptInPoly([15, 5], sq));
  const inside = { type: 'line', x1: 2, y1: 2, x2: 8, y2: 3 }, across = { type: 'line', x1: 5, y1: 5, x2: 20, y2: 5 }, out = { type: 'line', x1: 20, y1: 20, x2: 30, y2: 30 };
  const doc = { layers: [], blocks: {}, ents: [] };
  assert.ok(SL.insidePoly(inside, sq, doc)); assert.ok(!SL.insidePoly(across, sq, doc));
  assert.ok(SL.crossesPoly(across, sq, doc)); assert.ok(!SL.crossesPoly(out, sq, doc));
  assert.ok(SL.crossesFence(across, [[12, 0], [12, 10]], doc)); assert.ok(!SL.crossesFence(inside, [[12, 0], [12, 10]], doc));
  assert.equal(SL.lassoMode([[0, 0], [1, 1], [6, 2], [0, 9]]), 'window');
  assert.equal(SL.lassoMode([[0, 0], [-5, 1], [6, 2]]), 'crossing');
});

test('command autocomplete', () => {
  const s = P.suggestCommands('LI');
  assert.equal(s[0].name, 'LIST'); assert.ok(s.some((x) => x.name === 'LINE'));
  assert.equal(P.suggestCommands('l')[0].name, 'LINE');
  assert.ok(P.suggestCommands('POLAR').some((x) => x.name === 'POLARANG'));
  assert.ok(P.suggestCommands("'z").some((x) => x.name === 'ZOOM'));
  assert.deepEqual(P.suggestCommands(''), []);
  assert.equal(new Set(P.suggestCommands('D').map((x) => x.name)).size, P.suggestCommands('D').length);
});
