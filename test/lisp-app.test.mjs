// Round 22: LISP wired into the app — typed expressions at the Command prompt, (command …), C:NAME defuns as
// commands, a LISP value as the answer to a prompt, and APPLOAD / AP. Boots web/app.js on the shared fake DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, type, all, press, tick } from './r9-dom.mjs';

let L;
const hist = () => [...document.querySelector('#hist').childNodes].map((x) => x.textContent);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('(command "LINE" …) typed at the Command prompt draws the line', async () => {
  L = await boot();
  assert.ok(L.lisp && L.lisp.installed, 'lisp hook present');
  L.submitInput('(command "LINE" \'(0 0) \'(10 0) "")'); await tick(); await tick();
  assert.ok(L.doc.ents.some((e) => e.type === 'line' && e.x2 === 10));
  assert.equal(L.running, null);
});

test('(+ 1 2) prints 3 and an unfinished expression waits for its closing parenthesis', async () => {
  const k = hist().length;
  L.submitInput('(+ 1 2)'); await sleep(20);
  assert.ok(hist().slice(k).some((t) => /^3$/.test(String(t).trim())), hist().slice(k).join(' | '));
  L.submitInput('(setq a (+ 2'); await sleep(20);
  assert.notEqual(L.lisp.partial, null);
  L.submitInput('5))'); await sleep(20);
  assert.equal(L.lisp.partial, null);
  const k2 = hist().length;
  L.submitInput('!a'); await sleep(20);
  assert.ok(hist().slice(k2).some((t) => /^7$/.test(String(t).trim())), hist().slice(k2).join(' | '));
});

test('a C:NAME defun becomes a typed command, quietly run', async () => {
  const n0 = L.doc.ents.length;
  L.submitInput('(defun c:sq () (command "RECTANG" (list 0 0) (list 50 50)))'); await sleep(30);
  const k = hist().length;
  L.submitInput('SQ'); await sleep(60);
  assert.equal(L.doc.ents.length, n0 + 1, 'SQ drew one rectangle');
  const r = L.doc.ents[L.doc.ents.length - 1];
  assert.ok(r.type === 'polyline' && r.closed && r.pts.length === 4, JSON.stringify(r));
  assert.ok(r.pts.some((p) => p[0] === 50 && p[1] === 50));
  assert.ok(!hist().slice(k).some((t) => /Command: LISP/.test(t)), 'no "Command: LISP" echo');
  assert.equal(L.running, null);
});

test('a LISP value answers a point prompt', async () => {
  await type('C', '(list 100 100)'); await sleep(30);
  assert.match(L.prompt, /radius|Radius/);
  await type('(* 2 5)'); await sleep(30);
  const c = all('circle').pop();
  assert.ok(c && c.cx === 100 && c.cy === 100 && c.r === 10, JSON.stringify(c));
});

test('APPLOAD and AP open the LISP Files dialog; Esc clears an open expression', async () => {
  await type('AP'); await tick();
  assert.equal(document.querySelector('#dialog').hidden, false);
  L.closeDialog?.();
  L.submitInput('(setq b'); await tick();
  assert.notEqual(L.lisp.partial, null);
  await press('Escape');
  assert.equal(L.lisp.partial, null);
});
