// LISP for CAD (.lsp add-ons) in 2DCAD: reader, evaluator, built-ins, entity bridge, (command), selection sets,
// prompts with scripted input, and small real-world utilities. Runs against a stand-in command context
// with the real drawing commands from web/commands.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../web/geom.js';
import { CMDS } from '../web/commands.js';
import * as P from '../web/cmdparse.js';
import { installLisp, asInput } from '../web/lisp/index.js';
import { readAll, show } from '../web/lisp/reader.js';
import { wcmatch, rtos, angtos } from '../web/lisp/builtins.js';

// ------------------------------------------------------------------ a stand-in for the app
function makeApp() {
  const doc = { version: 1, layers: [{ name: '0', color: 7, visible: true, locked: false }, { name: 'Walls', color: 1, visible: true, locked: false }], current: '0', blocks: {}, ents: [] };
  const log = [], answers = [], vars = { OSMODE: 4133, TEXTSIZE: 2.5, CLAYER: null, LUPREC: 4, FILLETRAD: 0 };
  let nid = 0;
  const take = (kind, prompt, o) => {
    log.push(prompt);
    if (!answers.length) return Promise.reject(Symbol('cancel'));
    const a = answers.shift();
    return Promise.resolve(typeof a === 'function' ? a(kind, prompt, o) : a);
  };
  const cmds = Object.create(CMDS); // C: commands land here, not in the shared table
  const descs = { ...P.COMMANDS };
  const ctx = {
    get doc() { return doc; },
    getVar: (n) => (n === 'CLAYER' ? doc.current : vars[n]),
    setVar: (n, v) => { if (n === 'CLAYER') { doc.current = v; return; } if (!(n in vars)) throw new Error(`Unknown variable "${n}".`); vars[n] = v; },
    st: {}, msg: (t) => log.push(t), setLast() {}, pickTol: () => 0.5,
    point: (p, o) => take('point', p, o), dist: (p, o) => take('dist', p, o), angle: (p, o) => take('angle', p, o),
    string: (p, o) => take('string', p, o), entity: (p, o) => take('entity', p, o), keyword: (p, kws, def) => take('keyword', p, { keywords: kws, default: def }),
    select: (p, o) => take('select', p, o),
    add: (e) => { const n = { ...e, id: `e${++nid}`, layer: e.layer ?? doc.current, color: e.color ?? 256 }; doc.ents.push(n); return n; },
    update: (e) => { const i = doc.ents.findIndex((x) => x.id === e.id); doc.ents[i] = e; },
    remove: (ids) => { doc.ents = doc.ents.filter((e) => !ids.includes(e.id)); },
    get: (id) => doc.ents.find((e) => e.id === id),
    editDoc: (fn) => fn(doc), setBlock: (n, d) => { doc.blocks = { ...doc.blocks, [n]: d }; },
    bbox: (e) => G.bbox(e, doc),
  };
  const sel = new Set();
  const api = {
    get doc() { return doc; }, cmds, descs, aliases: { ...P.ALIASES }, autoStart: false,
    resolveCommand: (s) => { const k = String(s).toUpperCase(); return descs[k] ? k : P.ALIASES[k] || (cmds[k] ? k : null); },
    commandFn: (n) => cmds[n] || null,
    getVar: (n) => ctx.getVar(n), setVar: (n, v) => ctx.setVar(n, v), echo: (t) => log.push(t), sel, selChanged() {},
    startRun: (name, fn) => { Promise.resolve().then(() => fn(ctx)).catch((e) => log.push(`run error ${e && e.message}`)); },
  };
  const L = installLisp(api);
  /** Evaluate LISP text as if typed (the result printed to the log); resolves when done. */
  const ev = async (text) => { const r = await L.evalTyped(text); return r; };
  /** The value of an expression. */
  const val = async (text) => { const r = await L.evalTyped(`(setq *t* ${text})`); assert.ok(r.ok, `${text}: ${r.error}`); return L.interp.get(L.interp.g.keys().next() && [...L.interp.g.keys()].find((s) => s.name === '*T*')); };
  /** Run a typed command (a C: function) with scripted answers to its prompts. */
  const run = async (name, ...ans) => { answers.push(...ans); await cmds[name](ctx); };
  return { doc, log, answers, ctx, api, L, ev, val, run, cmds, descs, vars };
}
const S = (v) => show(v);

test('reader: lists, strings with escapes, numbers, quote, comments, dotted pairs', () => {
  const f = readAll(`; a comment
    (setq a '(1 2.5 "x\\"y\\n" sym)) #| block
    comment |# (b . c) .5 -3 1e2 ;| inline |; nil`);
  assert.equal(f.length, 6);
  assert.equal(S(f[0]), '(SETQ A (QUOTE (1 2.5 "x\\"y\\n" SYM)))'.replace('(QUOTE (1 2.5 "x\\"y\\n" SYM))', "'(1 2.5 \"x\\\"y\\n\" SYM)"));
  assert.equal(S(f[1]), '(B . C)');
  assert.equal(f[2], 0.5); assert.equal(f[3], -3n); assert.equal(f[4], 100); assert.equal(f[5], null);
  assert.equal(readAll('"a\\\\b"')[0], 'a\\b');
  assert.throws(() => readAll('(1 2'), /list is closed/);
});

test('evaluator basics: arithmetic keeps whole numbers whole, defun with locals, dynamic scope, control forms', async () => {
  const A = makeApp();
  const cases = [
    ['(+ 1 2 3)', '6'], ['(/ 7 2)', '3'], ['(/ 7 2.0)', '3.5'], ['(* 2 2.5)', '5.0'], ['(- 5)', '-5'], ['(rem 7 3)', '1'], ['(fix 3.7)', '3'], ['(float 2)', '2.0'],
    ['(max 1 2.0)', '2.0'], ['(min 3 1 2)', '1'], ['(abs -2.5)', '2.5'], ['(sqrt 16)', '4.0'], ['(expt 2 8)', '256'], ['(atan 1 1)', '0.785398'], ['(1+ 1)', '2'],
    ['(= 1 1.0)', 'T'], ['(/= 1 2)', 'T'], ['(< 1 2 3)', 'T'], ['(> 1 2)', 'nil'], ['(eq \'a \'a)', 'T'], ['(equal \'(1 (2)) \'(1 (2)))', 'T'], ['(minusp -1)', 'T'], ['(zerop 0.0)', 'T'], ['(numberp "1")', 'nil'],
    ['(progn (defun sq (x / y) (setq y (* x x)) y) (sq 5))', '25'], ['(if nil 1 2)', '2'], ['(cond ((= 1 2) "a") ((= 1 1) "b"))', '"b"'],
    ['(progn (setq i 0 n 0) (while (< i 5) (setq n (+ n i) i (1+ i))) n)', '10'], ['(progn (setq n 0) (repeat 4 (setq n (+ n 2))) n)', '8'],
    ['(progn (setq s 0) (foreach v \'(1 2 3) (setq s (+ s v))) s)', '6'], ['(mapcar \'+ \'(1 2) \'(10 20))', '(11 22)'], ['(apply \'max \'(4 9 2))', '9'],
    ['(mapcar (function (lambda (x) (* x x))) \'(1 2 3))', '(1 4 9)'], ['(and 1 nil)', 'nil'], ['(or nil 2)', 'T'], ['(not nil)', 'T'], ['(eval \'(+ 1 1))', '2'],
    ['(progn (defun-q dq (a) (* a 3)) (dq 3))', '9'], ['(quote (a b))', '(A B)'], ['(type 1)', 'INT'], ['(type 1.0)', 'REAL'], ['(type "s")', 'STR'], ['(type car)', 'SUBR'],
  ];
  for (const [src, want] of cases) assert.equal(S(await A.val(src)), want, src);
  // dynamic scope: a function sees its caller's locals; locals are put back afterwards
  await A.ev('(setq g 1) (defun inner () g) (defun outer (/ g) (setq g 42) (inner))');
  assert.equal(S(await A.val('(list (outer) g)')), '(42 1)');
  assert.ok(A.log.includes('(42 1)'), 'typed expressions print their value');
});

test('built-ins: lists, strings, conversions, wcmatch', async () => {
  const A = makeApp();
  const cases = [
    ['(car \'(1 2 3))', '1'], ['(cdr \'(1 2 3))', '(2 3)'], ['(cadr \'(1 2 3))', '2'], ['(caddr \'(1 2 3))', '3'], ['(cadar \'((1 2) 3))', '2'], ['(cons 1 \'(2))', '(1 2)'], ['(cons 1 2)', '(1 . 2)'],
    ['(cdr \'(8 . "W"))', '"W"'], ['(append \'(1) \'(2 3) nil)', '(1 2 3)'], ['(length \'(1 2 3))', '3'], ['(nth 2 \'(a b c))', 'C'], ['(reverse \'(1 2 3))', '(3 2 1)'],
    ['(member 2 \'(1 2 3))', '(2 3)'], ['(assoc 8 \'((0 . "LINE") (8 . "Walls")))', '(8 . "Walls")'], ['(subst \'x 2 \'(1 2 3))', '(1 X 3)'], ['(last \'(1 2 3))', '3'],
    ['(vl-remove 2 \'(1 2 3 2))', '(1 3)'], ['(vl-sort \'(3 1 2) \'<)', '(1 2 3)'], ['(vl-sort \'("b" "a") (function (lambda (a b) (< a b))))', '("a" "b")'], ['(vl-position \'c \'(a b c))', '2'],
    ['(vl-remove-if \'minusp \'(1 -2 3))', '(1 3)'], ['(listp nil)', 'T'], ['(atom \'(1))', 'nil'], ['(null nil)', 'T'],
    ['(strcat "a" "b" "c")', '"abc"'], ['(substr "Hello" 2 3)', '"ell"'], ['(substr "Hello" 3)', '"llo"'], ['(strlen "abc")', '3'], ['(strcase "Wall")', '"WALL"'], ['(strcase "Wall" T)', '"wall"'],
    ['(atoi "42abc")', '42'], ['(atof "2.5")', '2.5'], ['(itoa -7)', '"-7"'], ['(rtos 3.14159 2 2)', '"3.14"'], ['(rtos 2.0 2 3)', '"2.000"'], ['(angtos pi 0 0)', '"180"'], ['(distof "12.5")', '12.5'],
    ['(angtof "90")', '1.5708'], ['(read "(1 . 2)")', '(1 . 2)'], ['(vl-string-search "ll" "Hello")', '2'], ['(vl-string-subst "J" "H" "Hello")', '"Jello"'], ['(vl-string-trim " " "  x  ")', '"x"'],
    ['(chr 65)', '"A"'], ['(ascii "A")', '65'], ['(wcmatch "A-101" "A-###")', 'T'], ['(wcmatch "Door" "Wall*,Door*")', 'T'], ['(wcmatch "Door" "~D*")', 'nil'],
    ['(polar \'(0 0) 0 10)', '(10.0 0.0)'], ['(distance \'(0 0) \'(3 4))', '5.0'], ['(angle \'(0 0) \'(0 5))', '1.5708'], ['(inters \'(0 0) \'(10 0) \'(5 -5) \'(5 5))', '(5.0 0.0 0.0)'],
    ['(inters \'(0 0) \'(1 0) \'(5 -5) \'(5 5))', 'nil'], ['(inters \'(0 0) \'(1 0) \'(5 -5) \'(5 5) nil)', '(5.0 0.0 0.0)'], ['(trans \'(1 2 0) 1 0)', '(1.0 2.0 0.0)'],
  ];
  for (const [src, want] of cases) assert.equal(S(await A.val(src)), want, src);
  assert.ok(wcmatch('LAYER1', 'LAYER[0-9]')); assert.ok(!wcmatch('LAYERX', 'LAYER[0-9]')); assert.ok(wcmatch('a,b', 'a`,b'));
  assert.equal(rtos(1.5, 4, 4), '0\'-1 1/2"'); assert.equal(angtos(Math.PI / 2, 3, 2), '1.57r');
  // output functions
  A.log.length = 0;
  await A.ev('(princ "one") (princ "\\ntwo") (terpri) (prin1 "q") (princ)');
  assert.deepEqual(A.log.slice(0, 2), ['one', 'two']);
  assert.ok(A.log.includes('"q"'));
});

test('errors print "; error:" lines and reach a program\'s own *error* handler with its variables still bound', async () => {
  const A = makeApp();
  A.log.length = 0;
  await A.ev('(car 5)');
  assert.ok(A.log.some((l) => /^; error: car needs a list, not 5/.test(l)), A.log.join('|'));
  await A.ev('(undefined-fn 1)');
  assert.ok(A.log.some((l) => /; error: UNDEFINED-FN is not a function/.test(l)));
  await A.ev('(vlax-get-acad-object)');
  assert.ok(A.log.some((l) => /ActiveX \(COM\) interface/.test(l)));
  A.log.length = 0;
  await A.ev('(defun c:bad (/ *error* keep) (setq keep "restored") (defun *error* (msg) (princ (strcat "handler: " msg " " keep)) (princ)) (/ 1 0))');
  await A.run('BAD');
  assert.ok(A.log.includes('handler: divide by zero restored'), A.log.join('|'));
  assert.equal(A.L.interp.get(A.L.interp.g.keys().next().value && [...A.L.interp.g.keys()].find((s) => s.name === '*ERROR*')), null, 'the local *error* is gone after the command');
  assert.equal(S(await A.val("(vl-catch-all-error-message (vl-catch-all-apply '/ '(1 0)))")), '"divide by zero"');
  // (exit) is quiet
  A.log.length = 0; await A.ev('(defun c:q () (exit)) (c:q)'); assert.ok(!A.log.some((l) => /error/.test(l)), A.log.join('|'));
});

test('C: functions become commands; (command "LINE" p1 p2 "") draws through the real LINE command', async () => {
  const A = makeApp();
  await A.ev('(defun c:ln2 (/ p1 p2) (setq p1 (list 0 0) p2 \'(100 50)) (command "_.LINE" p1 p2 "") (princ))');
  assert.ok(A.cmds.LN2, 'LN2 is now a command'); assert.match(A.descs.LN2, /LISP command/);
  assert.equal(A.api.resolveCommand('ln2'), 'LN2');
  await A.run('LN2');
  const ln = A.doc.ents.filter((e) => e.type === 'line');
  assert.equal(ln.length, 1);
  assert.deepEqual([ln[0].x1, ln[0].y1, ln[0].x2, ln[0].y2], [0, 0, 100, 50]);
  // relative points and several segments in one call, then (command) given in two parts
  await A.ev('(command "LINE" \'(0 0) "@10,0" "@0,10" "c")');
  assert.equal(A.doc.ents.filter((e) => e.type === 'line').length, 4, 'three more segments, the last one closing');
  await A.ev('(progn (command "LINE" \'(200 0)) (command \'(210 0) ""))');
  assert.ok(A.doc.ents.some((e) => e.type === 'line' && e.x1 === 200 && e.x2 === 210));
  // a command the drawing doesn't know
  A.log.length = 0; await A.ev('(command "NOSUCHCMD")');
  assert.ok(A.log.some((l) => /Unknown command "NOSUCHCMD"/.test(l)));
  // a C:name that is already one of 2DCAD's commands keeps the built-in
  A.log.length = 0; await A.ev('(defun c:line () (princ "mine"))');
  assert.equal(A.cmds.LINE, CMDS.LINE); assert.ok(A.log.some((l) => /keeps its name/.test(l)));
});

test('(command) hands the rest to the user when the program ends, and PAUSE asks the user mid-way', async () => {
  const A = makeApp();
  await A.ev('(defun c:half () (command "LINE" \'(0 0)) (princ))');
  await A.run('HALF', [5, 5], null); // the user gives the next point, then Enter
  assert.ok(A.doc.ents.some((e) => e.type === 'line' && e.x2 === 5 && e.y2 === 5));
  await A.ev('(defun c:pz () (command "CIRCLE" pause 7) (princ))');
  await A.run('PZ', [50, 60]);
  const c = A.doc.ents.find((e) => e.type === 'circle'); assert.ok(c); assert.equal(c.cx, 50); assert.equal(c.r, 7);
});

test('entget / entmod / entmake / entdel round trip for lines, circles, polylines, text, inserts', async () => {
  const A = makeApp();
  A.ctx.add({ type: 'line', x1: 0, y1: 0, x2: 10, y2: 0 });
  A.ctx.add({ type: 'circle', cx: 5, cy: 5, r: 2, color: 3 });
  A.ctx.add({ type: 'polyline', pts: [[0, 0], [10, 0, 0.5], [10, 10]], closed: true });
  A.ctx.add({ type: 'text', x: 1, y: 2, h: 3, rot: 0, text: 'Hi', align: 'left' });
  const ed = await A.val('(entget (car (entsel)))'.replace('(car (entsel))', '(entnext)'));
  assert.equal(S(ed.find((g) => Number(g[0]) === 0)), '(0 . "LINE")');
  assert.equal(S(ed.find((g) => Number(g[0]) === 10)), '(10 0.0 0.0 0.0)');
  assert.equal(S(ed.find((g) => Number(g[0]) === 8)), '(8 . "0")');
  assert.ok(!ed.some((g) => Number(g[0]) === 62), 'ByLayer colour has no 62 group');
  // move the end point and change the layer
  await A.ev('(defun c:mod (/ e d) (setq e (entnext) d (entget e)) (setq d (subst (cons 11 \'(20.0 5.0 0.0)) (assoc 11 d) d)) (setq d (append d (list (cons 8 "Walls") (cons 62 1)))) (entmod d) (princ))');
  await A.run('MOD');
  const ln = A.doc.ents[0]; assert.equal(ln.x2, 20); assert.equal(ln.y2, 5); assert.equal(ln.layer, 'Walls'); assert.equal(ln.color, 1);
  // entmod on a layer that doesn't exist yet makes it
  await A.ev('(entmod (subst (cons 8 "New-Layer") (assoc 8 (entget (entnext))) (entget (entnext))))');
  assert.ok(A.doc.layers.some((l) => l.name === 'New-Layer')); assert.equal(A.doc.ents[0].layer, 'New-Layer');
  // circle, polyline, text read back
  assert.equal(S(await A.val('(cdr (assoc 40 (entget (entnext (entnext)))))')), '2.0');
  assert.equal(S(await A.val('(cdr (assoc 62 (entget (entnext (entnext)))))')), '3');
  const pl = await A.val('(entget (entnext (entnext (entnext))))');
  assert.equal(pl.filter((g) => Number(g[0]) === 10).length, 3);
  assert.equal(S(pl.find((g) => Number(g[0]) === 70)), '(70 . 1)');
  assert.equal(pl.filter((g) => Number(g[0]) === 42).map((g) => g.dot)[1], 0.5);
  // polyline vertices changed through entmod keep the bulge
  await A.ev('(progn (setq e (entnext (entnext (entnext))) d (entget e)) (entmod (subst \'(10 20.0 20.0) (assoc 10 (reverse d)) d)))');
  const p2 = A.doc.ents[2]; assert.deepEqual(p2.pts.map((p) => [p[0], p[1]]), [[0, 0], [10, 0], [20, 20]]); assert.equal(p2.pts[1][2], 0.5);
  // text: new value
  await A.ev('(progn (setq e (entlast) d (entget e)) (entmod (subst (cons 1 "Changed") (assoc 1 d) d)))');
  assert.equal(A.doc.ents[3].text, 'Changed');
  // entmake: line, circle, text, lwpolyline, layer record, block definition + insert
  await A.ev(`(progn
    (entmake '((0 . "LINE") (8 . "Walls") (10 0.0 0.0 0.0) (11 5.0 5.0 0.0)))
    (entmake '((0 . "CIRCLE") (10 1.0 1.0 0.0) (40 . 4.0) (62 . 2)))
    (entmake '((0 . "TEXT") (10 0.0 0.0 0.0) (40 . 2.5) (1 . "Note") (72 . 1) (11 50.0 50.0 0.0)))
    (entmake '((0 . "LWPOLYLINE") (100 . "AcDbEntity") (100 . "AcDbPolyline") (90 . 2) (70 . 0) (10 0.0 0.0) (10 3.0 4.0)))
    (entmake '((0 . "LAYER") (100 . "AcDbSymbolTableRecord") (100 . "AcDbLayerTableRecord") (2 . "Hidden") (70 . 0) (62 . 5) (6 . "Continuous")))
    (entmake '((0 . "BLOCK") (2 . "BOX") (10 0.0 0.0 0.0) (70 . 0)))
    (entmake '((0 . "LINE") (10 0.0 0.0 0.0) (11 1.0 1.0 0.0)))
    (entmake '((0 . "ENDBLK")))
    (entmake '((0 . "INSERT") (2 . "BOX") (10 7.0 8.0 0.0) (41 . 2.0) (42 . 2.0) (50 . 0.0))))`);
  const made = A.doc.ents.slice(4);
  assert.deepEqual(made.map((e) => e.type), ['line', 'circle', 'text', 'polyline', 'insert']);
  assert.equal(made[0].layer, 'Walls'); assert.equal(made[1].r, 4); assert.equal(made[1].color, 2);
  assert.equal(made[2].just, 'C'); assert.equal(made[2].x, 50);
  assert.ok(A.doc.layers.some((l) => l.name === 'Hidden' && l.color === 5));
  assert.equal(A.doc.blocks.BOX.ents.length, 1); assert.equal(made[4].block, 'BOX'); assert.equal(made[4].sx, 2);
  assert.equal(S(await A.val('(cdr (assoc 2 (entget (entlast))))')), '"BOX"');
  assert.equal(S(await A.val('(cdr (assoc 0 (entget (cdr (assoc -2 (tblsearch "BLOCK" "BOX"))))))')), '"LINE"');
  // a bad entmake fails and makes nothing
  const n0 = A.doc.ents.length; A.log.length = 0;
  await A.ev('(entmake \'((0 . "CIRCLE") (10 0.0 0.0 0.0)))');
  assert.equal(A.doc.ents.length, n0); assert.ok(A.log.some((l) => /; error: .*radius/.test(l)), A.log.join('|'));
  // entdel twice brings it back
  await A.ev('(setq gone (entlast)) (entdel gone)'); assert.equal(A.doc.ents.length, n0 - 1);
  await A.ev('(entdel gone)'); assert.equal(A.doc.ents.length, n0);
  assert.equal(S(await A.val('(cdr (assoc 0 (entget gone)))')), '"INSERT"');
});

test('attributes walk with entnext to SEQEND and change with entmod', async () => {
  const A = makeApp();
  A.doc.blocks.TAG = { base: [0, 0], ents: [{ type: 'attdef', tag: 'ROOM', prompt: 'Room', def: '', x: 0, y: 0, h: 2, rot: 0, text: 'ROOM' }] };
  A.ctx.add({ type: 'insert', block: 'TAG', x: 5, y: 5, sx: 1, sy: 1, rot: 0, attribs: [{ tag: 'ROOM', value: '101', x: 5, y: 5, h: 2, rot: 0 }, { tag: 'AREA', value: '12', x: 5, y: 2, h: 2, rot: 0 }] });
  await A.ev(`(defun attvals (e / d out) (setq e (entnext e))
      (while (= "ATTRIB" (cdr (assoc 0 (setq d (entget e))))) (setq out (cons (cons (cdr (assoc 2 d)) (cdr (assoc 1 d))) out) e (entnext e)))
      (reverse out))`);
  assert.equal(S(await A.val('(attvals (entlast))')), '(("ROOM" . "101") ("AREA" . "12"))');
  assert.equal(S(await A.val('(cdr (assoc 66 (entget (entlast))))')), '1');
  assert.equal(S(await A.val('(cdr (assoc 0 (entget (entnext (entnext (entnext (entlast)))))))')), '"SEQEND"');
  await A.ev('(progn (setq a (entnext (entlast)) d (entget a)) (entmod (subst (cons 1 "202") (assoc 1 d) d)))');
  assert.equal(A.doc.ents[0].attribs[0].value, '202');
});

test('ssget: "X" with filters (types, layers, -4 groups, colours), W/C windows, interactive with a filter; ssname/sslength/ssadd/ssdel', async () => {
  const A = makeApp();
  A.ctx.add({ type: 'line', x1: 0, y1: 0, x2: 10, y2: 0, layer: 'Walls' });
  A.ctx.add({ type: 'line', x1: 0, y1: 5, x2: 10, y2: 5, layer: '0', color: 1 });
  A.ctx.add({ type: 'circle', cx: 50, cy: 50, r: 5, layer: 'Walls' });
  A.ctx.add({ type: 'text', x: 100, y: 100, h: 2, rot: 0, text: 'A-101', align: 'left' });
  const n = (src) => A.val(`(if (setq s ${src}) (sslength s) 0)`).then(Number);
  assert.equal(await n('(ssget "X")'), 4);
  assert.equal(await n('(ssget "_X" \'((0 . "LINE")))'), 2);
  assert.equal(await n('(ssget "X" \'((0 . "LINE") (8 . "Walls")))'), 1);
  assert.equal(await n('(ssget "X" \'((0 . "LINE,CIRCLE") (8 . "walls")))'), 2, 'names match without regard to case');
  assert.equal(await n('(ssget "X" \'((-4 . "<OR") (0 . "CIRCLE") (0 . "TEXT") (-4 . "OR>")))'), 2);
  assert.equal(await n('(ssget "X" \'((-4 . "<NOT") (0 . "LINE") (-4 . "NOT>")))'), 2);
  assert.equal(await n('(ssget "X" \'((62 . 1)))'), 1);
  assert.equal(await n('(ssget "X" \'((62 . 256) (0 . "LINE")))'), 1, 'ByLayer is colour 256');
  assert.equal(await n('(ssget "X" \'((0 . "CIRCLE") (-4 . ">") (40 . 4.0)))'), 1);
  assert.equal(await n('(ssget "X" \'((1 . "A-###")))'), 1);
  assert.equal(await n('(ssget "X" \'((0 . "ARC")))'), 0);
  assert.equal(await n('(ssget "W" \'(-1 -1) \'(11 6))'), 2);
  assert.equal(await n('(ssget "C" \'(5 -1) \'(6 1))'), 1);
  assert.equal(await n('(ssget "L")'), 1);
  // interactive selection, then the filter keeps only lines
  A.answers.push(A.doc.ents.map((e) => e.id));
  assert.equal(await n('(ssget \'((0 . "LINE")))'), 2);
  assert.equal(S(await A.val('(cdr (assoc 0 (entget (ssname s 0))))')), '"LINE"');
  assert.equal(await A.val('(ssname s 5)'), null);
  assert.equal(Number(await A.val('(sslength (ssadd (entlast) s))')), 3);
  assert.equal(Number(await A.val('(sslength (ssdel (entlast) s))')), 2);
  assert.equal(Number(await A.val('(sslength (ssadd))')), 0);
  assert.ok(await A.val('(ssmemb (ssname s 0) s)'));
  // (command) takes a selection set
  await A.ev('(command "ERASE" (ssget "X" \'((0 . "CIRCLE"))) "")');
  assert.ok(!A.doc.ents.some((e) => e.type === 'circle'));
});

test('getpoint / getdist / getint / getreal / getstring / getkword with initget, using scripted answers', async () => {
  const A = makeApp();
  await A.ev(`(defun c:ask (/ p d i r s k)
      (setq p (getpoint "\\nBase point: "))
      (setq d (getdist p "\\nLength: "))
      (initget 7) (setq i (getint "\\nCount: "))
      (setq r (getreal "\\nFactor: "))
      (setq s (getstring T "\\nLabel: "))
      (initget 1 "Yes No")
      (setq k (getkword "\\nKeep it? [Yes/No] <Yes>: "))
      (setq *got* (list p d i r s k))
      (princ))`);
  await A.run('ASK', [3, 4], 25, '0', 'x', '5', '1.5', 'Room one', null, 'n');
  assert.equal(S(A.L.interp.get([...A.L.interp.g.keys()].find((s) => s.name === '*GOT*'))), '((3.0 4.0 0.0) 25.0 5 1.5 "Room one" "No")');
  assert.ok(A.log.some((l) => /must not be zero/.test(l)), 'initget 2 refused 0');
  assert.ok(A.log.some((l) => /whole number/.test(l)), 'getint refused x');
  assert.ok(A.log.includes('Base point: '), 'prompts lose their leading line break');
  // keywords at a point prompt, global keywords after "_"
  await A.ev('(defun c:kw () (initget "Width Close _W C") (setq *kw* (getpoint "Point or [Width/Close]: ")) (princ))');
  await A.run('KW', 'Close');
  assert.equal(A.L.interp.get([...A.L.interp.g.keys()].find((s) => s.name === '*KW*')), 'C');
  // Esc at a prompt: the program stops with "Function cancelled"
  A.log.length = 0;
  await A.ev('(defun c:esc () (getpoint "Pick: ") (princ "not reached"))');
  await A.run('ESC'); // no answers queued: the stand-in cancels
  assert.ok(A.log.some((l) => /Function cancelled/.test(l))); assert.ok(!A.log.includes('not reached'));
  // entsel returns (ename point)
  A.ctx.add({ type: 'circle', cx: 0, cy: 0, r: 1 });
  await A.ev('(defun c:pick () (setq *es* (entsel "\\nSelect circle: ")) (princ))');
  await A.run('PICK', { ent: A.doc.ents[0], pt: [1, 0] });
  assert.equal(S(A.L.interp.get([...A.L.interp.g.keys()].find((s) => s.name === '*ES*'))[1]), '(1.0 0.0 0.0)');
});

test('getvar / setvar, tblsearch / tblnext / tblobjname for layers', async () => {
  const A = makeApp();
  assert.equal(S(await A.val('(getvar "OSMODE")')), '4133');
  assert.equal(S(await A.val('(getvar "TEXTSIZE")')), '2.5');
  assert.equal(S(await A.val('(getvar "CLAYER")')), '"0"');
  await A.ev('(setvar "OSMODE" 0) (setvar "CMDECHO" 0) (setvar "CLAYER" "Walls")');
  assert.equal(A.vars.OSMODE, 0); assert.equal(A.doc.current, 'Walls');
  assert.equal(S(await A.val('(getvar "CMDECHO")')), '0', 'variables 2DCAD has no use for are kept for the program');
  assert.equal(S(await A.val('(cdr (assoc 62 (tblsearch "LAYER" "walls")))')), '1');
  assert.equal(await A.val('(tblsearch "LAYER" "Nope")'), null);
  assert.equal(S(await A.val('(progn (setq names nil l (tblnext "LAYER" T)) (while l (setq names (cons (cdr (assoc 2 l)) names) l (tblnext "LAYER"))) (reverse names))')), '("0" "Walls")');
  await A.ev('(progn (setq d (entget (tblobjname "LAYER" "Walls"))) (entmod (subst (cons 62 -3) (assoc 62 d) d)))');
  const w = A.doc.layers.find((l) => l.name === 'Walls'); assert.equal(w.color, 3); assert.equal(w.visible, false);
  assert.equal(S(await A.val('(tblsearch "STYLE" "Standard")')).startsWith('((0 . "STYLE")'), true);
});

test('the Command prompt: (expressions), !symbol, expressions over several lines, values typed at a prompt', async () => {
  const A = makeApp();
  A.log.length = 0;
  assert.equal(A.L.handleTyped('LINE'), false);
  assert.equal(A.L.handleTyped('(setq width 12.5)'), true);
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(A.log.includes('Command: (setq width 12.5)')); assert.ok(A.log.includes('12.5'));
  A.L.handleTyped('!width'); await new Promise((r) => setTimeout(r, 20));
  assert.equal(A.log.filter((l) => l === '12.5').length, 2);
  assert.equal(A.L.wantsSpace('(setq'), true); assert.equal(A.L.wantsSpace('LINE'), false);
  assert.equal(A.L.handleTyped('(defun c:two ()'), true); assert.ok(A.L.partial !== null);
  assert.equal(A.L.handleTyped('(princ "two") (princ))'), true); await new Promise((r) => setTimeout(r, 20));
  assert.equal(A.L.partial, null); assert.ok(A.cmds.TWO);
  assert.equal(await A.L.evalForPrompt('(* width 2)'), '25');
  assert.equal(await A.L.evalForPrompt("(list 1.5 2)"), '1.5,2');
  assert.equal(await A.L.evalForPrompt('!width'), '12.5');
  assert.equal(asInput(null), null);
});

test('load and the Startup Suite: files are kept, (load) finds them, the suite loads at start', async () => {
  const mem = new Map();
  globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  try {
    const A = makeApp();
    const r = await A.L.loadText('tools.lsp', '(defun c:hello () (princ "hello") (princ)) (defun helper (x) (* x 10)) (princ)');
    assert.ok(r.ok); assert.deepEqual(r.commands, ['HELLO']);
    assert.ok(A.log.some((l) => /tools\.lsp loaded\. Commands: HELLO/.test(l)));
    await A.run('HELLO'); assert.ok(A.log.includes('hello'));
    assert.equal(S(await A.val('(findfile "tools.lsp")')), '"tools.lsp"');
    assert.equal(S(await A.val('(progn (setq helper nil) (load "tools") (helper 2))')), '20');
    A.log.length = 0; await A.ev('(load "missing.lsp")'); assert.ok(A.log.some((l) => /not among the files loaded/.test(l)));
    assert.equal(S(await A.val('(load "missing.lsp" "fallback")')), '"fallback"');
    const bad = await A.L.loadText('broken.lsp', '(defun c:ok () 1) (car 1)');
    assert.equal(bad.ok, false);
    // the suite survives a restart
    A.L.suite.add('startup.lsp', '(defun c:fromsuite () (princ "suite") (princ))');
    const B = makeApp();
    assert.deepEqual(B.L.suite.list().map((f) => f.name), ['startup.lsp']);
    await B.L.loadSuite(); assert.ok(B.cmds.FROMSUITE);
    // the APPLOAD dialog lists the loaded files and the suite
    let html = '';
    const stub = () => ({ onclick: null, onchange: null, click() {}, files: [], checked: true, textContent: '', getAttribute: () => 'startup.lsp' });
    B.api.openDialog = (h) => { html = h; return { querySelector: () => stub(), querySelectorAll: () => [stub()] }; };
    B.api.closeDialog = () => {};
    await B.cmds.APPLOAD(B.ctx);
    assert.match(html, /LISP Files/); assert.match(html, /startup\.lsp/); assert.match(html, /Startup Suite/); assert.match(html, /Load Files/);
    assert.equal(B.api.resolveCommand('AP') || B.api.aliases.AP, 'APPLOAD');
    B.L.suite.auto = false; const C = makeApp(); await C.L.loadSuite(); assert.ok(!C.cmds.FROMSUITE);
    B.L.suite.remove('startup.lsp'); assert.equal(B.L.suite.list().length, 0);
  } finally { delete globalThis.localStorage; }
});

// ------------------------------------------------------------------ small real-world utilities
test('utility: rectangle from two points (getpoint + getcorner + command PLINE)', async () => {
  const A = makeApp();
  await A.L.loadText('rect.lsp', `
    ;;; RB - draw a rectangle from two corners
    (defun c:RB (/ p1 p2 oldos *error*)
      (defun *error* (msg) (if oldos (setvar "OSMODE" oldos)) (princ))
      (setq oldos (getvar "OSMODE"))
      (if (and (setq p1 (getpoint "\\nFirst corner: "))
               (setq p2 (getcorner p1 "\\nOther corner: ")))
        (progn
          (setvar "OSMODE" 0)
          (command "_.PLINE" p1 (list (car p2) (cadr p1)) p2 (list (car p1) (cadr p2)) "_C")
          (setvar "OSMODE" oldos)))
      (princ))`);
  await A.run('RB', [0, 0], [40, 25]);
  const pl = A.doc.ents.find((e) => e.type === 'polyline');
  assert.ok(pl && pl.closed); assert.deepEqual(pl.pts, [[0, 0], [40, 0], [40, 25], [0, 25]]);
  assert.equal(A.vars.OSMODE, 4133, 'OSMODE put back');
});

test('utility: change selected objects to a layer typed by the user (ssget + entmod)', async () => {
  const A = makeApp();
  for (let i = 0; i < 3; i++) A.ctx.add({ type: 'line', x1: i, y1: 0, x2: i, y2: 5 });
  A.ctx.add({ type: 'circle', cx: 0, cy: 0, r: 3 });
  await A.L.loadText('chlay.lsp', `
    (defun c:TOLAYER (/ ss lay i e d n)
      (setq lay (getstring "\\nLayer name: "))
      (if (not (tblsearch "LAYER" lay)) (entmake (list '(0 . "LAYER") (cons 2 lay) '(70 . 0) '(62 . 4))))
      (if (setq ss (ssget))
        (progn
          (setq i 0 n (sslength ss))
          (repeat n
            (setq e (ssname ss i) d (entget e))
            (entmod (subst (cons 8 lay) (assoc 8 d) d))
            (setq i (1+ i)))
          (princ (strcat "\\n" (itoa n) " object(s) moved to layer " lay "."))))
      (princ))`);
  const ids = A.doc.ents.map((e) => e.id);
  await A.run('TOLAYER', 'Doors', ids);
  assert.ok(A.doc.ents.every((e) => e.layer === 'Doors'));
  assert.ok(A.doc.layers.some((l) => l.name === 'Doors'));
  assert.ok(A.log.includes('4 object(s) moved to layer Doors.'), A.log.join('|'));
});

test('utility: sum the lengths of selected lines (filtered ssget, foreach, rtos)', async () => {
  const A = makeApp();
  A.ctx.add({ type: 'line', x1: 0, y1: 0, x2: 3, y2: 4 });
  A.ctx.add({ type: 'line', x1: 0, y1: 0, x2: 10, y2: 0 });
  A.ctx.add({ type: 'circle', cx: 0, cy: 0, r: 2 });
  await A.L.loadText('sumlen.lsp', `
    (defun ss->list (ss / i out)
      (setq i -1)
      (if ss (while (setq e (ssname ss (setq i (1+ i)))) (setq out (cons e out))))
      (reverse out))
    (defun c:SUMLEN (/ ss tot)
      (setq tot 0.0)
      (foreach e (ss->list (ssget '((0 . "LINE"))))
        (setq d (entget e)
              tot (+ tot (distance (cdr (assoc 10 d)) (cdr (assoc 11 d))))))
      (princ (strcat "\\nTotal length: " (rtos tot 2 2)))
      (setq *total* tot)
      (princ))`);
  await A.run('SUMLEN', A.doc.ents.map((e) => e.id));
  assert.ok(A.log.includes('Total length: 15.00'), A.log.join('|'));
});

test('a loop that never ends can be stopped with Esc', async () => {
  const A = makeApp();
  const p = A.ev('(while T (setq x 1))');
  setTimeout(() => A.L.onCancel(), 30);
  const r = await p;
  assert.equal(r.ok, false); assert.equal(r.cancel, true);
});
