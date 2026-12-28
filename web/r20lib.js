// 2DCAD — round 20 helpers (pure, no DOM): how a prompt is laid out on the command line.

/**
 * Split a prompt into its words, its options and its default, in the order the command line shows them:
 * "text or [A/B] <default>:". t is the prompt as a command asked it (options may be inside it as "[A/B]",
 * the default may stand before or after them); kws are the keywords given separately.
 * Returns { text, opts, def, line } where line is the history form with slashes.
 */
export function promptParts(t, kws = []) {
  let s = String(t || '').replace(/\s*:\s*$/, '');
  let opts = [], def = '', tail = '';
  const takeDef = (x) => { const m = /\s*(<[^<>]*>)\s*$/.exec(x); if (m && !def) { def = m[1]; return x.slice(0, m.index); } return x; };
  const i = s.indexOf('['), j = i >= 0 ? s.indexOf(']', i) : -1;
  if (i >= 0 && j > i) {
    opts = s.slice(i + 1, j).split('/').map((x) => x.trim()).filter(Boolean);
    const after = s.slice(j + 1).trim();
    s = s.slice(0, i).trimEnd();
    if (after) { const a = takeDef(after).trim(); if (a) tail = a.startsWith('?') ? a : ` ${a}`; } // words after the options stay after them: "[Yes/No]? <N>", "[?] (enter . for none) <>"
    s = takeDef(s);
  } else {
    opts = (kws || []).filter(Boolean).map(String);
    if (opts.length) s = takeDef(s);
  }
  s = s.trimEnd();
  if (opts.length) {
    const hadOr = /\sor$/i.test(s) || /^or$/i.test(s);
    if (hadOr) s = s.replace(/\s*\bor$/i, '');
    if (hadOr || /^(\*\*[^*]*\*\*\s*)?(specify|select|pick)\b/i.test(s)) s = `${s} or`;
  }
  const line = `${s}${opts.length ? ` [${opts.join('/')}]` : ''}${tail}${def ? ` ${def}` : ''}:`;
  return { text: s, opts, def, line, tail };
}

/** The letters of a keyword that select it (its capitals), as [text, isKey] runs for highlighting. */
export function keywordRuns(k) {
  const out = [];
  for (const ch of String(k)) {
    const key = ch !== ch.toLowerCase();
    if (out.length && out[out.length - 1][1] === key) out[out.length - 1][0] += ch; else out.push([ch, key]);
  }
  return out;
}

/** A length in the drawing's decimal places (LUPREC, 4 when unset), as AutoCAD prints settings lines. */
export function flin(v, doc) {
  const u = (doc && doc.units) || {}; const p = Number.isInteger(u.luprec) ? Math.max(0, Math.min(8, u.luprec)) : 4;
  return Number(v || 0).toFixed(p);
}

/** Where a cursor tooltip of size [w, h] goes so it covers none of the boxes ([x, y, w, h], screen pixels):
 *  above right first, then below right, above left, below left; the first spot that is clear wins. */
export function tipSpot(cur, size, boxes = []) {
  const [cx, cy] = cur, [w, h] = size;
  const spots = [[cx + 18, cy - 30], [cx + 18, cy + 26], [cx - 18 - w, cy - 30], [cx - 18 - w, cy + 26], [cx + 18, cy - 56], [cx + 18, cy + 52]];
  const hit = (x, y) => boxes.some((b) => b && x < b[0] + b[2] && x + w > b[0] && y < b[1] + b[3] && y + h > b[1]);
  for (const s of spots) if (!hit(s[0], s[1])) return s;
  return spots[0];
}
