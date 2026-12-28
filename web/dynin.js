// 2DCAD — dynamic input (cursor tooltip fields) maths. Pure module (no DOM).
import { parsePointInput, parseNumber, rad } from './cmdparse.js';

/**
 * Fields shown for a point prompt: with a base point → distance + angle (degrees), else X + Y.
 * locks: array of two numbers|null (the locked values of field 0 and 1).
 */
export function dynFieldKinds(hasBase, mode = 'polar') { return hasBase ? (mode === 'polar' ? ['dist', 'ang'] : mode === 'rel' ? ['dx', 'dy'] : ['x', 'y']) : ['x', 'y']; }

/** Apply locked fields to a cursor point (used live while moving and when accepting). */
export function applyLocks(base, p, locks, mode = 'polar') {
  if (!locks || (locks[0] == null && locks[1] == null)) return p;
  if (base && mode === 'rel') return [locks[0] != null ? base[0] + locks[0] : p[0], locks[1] != null ? base[1] + locks[1] : p[1]];
  if (!base || mode === 'abs') return [locks[0] != null ? locks[0] : p[0], locks[1] != null ? locks[1] : p[1]];
  const dx = p[0] - base[0], dy = p[1] - base[1];
  let a = Math.atan2(dy, dx), d = Math.hypot(dx, dy);
  if (locks[1] != null) {
    a = rad(locks[1]);
    if (locks[0] == null) d = dx * Math.cos(a) + dy * Math.sin(a); // project cursor onto the locked direction
  }
  if (locks[0] != null) d = locks[0];
  return [base[0] + d * Math.cos(a), base[1] + d * Math.sin(a)];
}

/**
 * Resolve what was typed into the dynamic-input tooltip.
 *  - text with ',' '<' '@' or '#' follows the dynamic-input rule: relative to the last point when a base
 *    exists ('#' forces absolute, '@' is accepted too); absolute for a first point.
 *  - a bare number goes into the active field; together with any locked field it gives the point.
 * ctx: { base, last, cursor, locks:[a,b], field: 0|1 }
 * → {kind:'point', pt} | {kind:'lock', field, value} | null
 */
export function dynResolve(text, ctx = {}) {
  const s = String(text || '').trim();
  const locks = (ctx.locks || [null, null]).slice();
  const base = ctx.base || null;
  if (s && /[,<@#]/.test(s)) {
    const r = parsePointInput(s, { last: ctx.last || base, dynRel: !!base });
    return r && r.kind === 'point' ? { kind: 'point', pt: r.pt } : null;
  }
  if (s) {
    const v = parseNumber(s);
    if (!isFinite(v)) return null;
    locks[ctx.field || 0] = v;
  }
  if (locks[0] == null && locks[1] == null) return null;
  const cur = ctx.cursor || base || [0, 0];
  return { kind: 'point', pt: applyLocks(base, cur, locks, ctx.mode) };
}

/** Text for a field when it is not being typed into. */
export function liveField(kind, base, p, fmt) {
  if (kind === 'x') return fmt(p[0]);
  if (kind === 'y') return fmt(p[1]);
  if (kind === 'dx') return fmt(p[0] - base[0]);
  if (kind === 'dy') return fmt(p[1] - base[1]);
  const dx = p[0] - base[0], dy = p[1] - base[1];
  if (kind === 'dist') return fmt(Math.hypot(dx, dy));
  let a = (Math.atan2(dy, dx) * 180) / Math.PI; if (a < 0) a += 360;
  return `${fmt(a)}°`;
}
