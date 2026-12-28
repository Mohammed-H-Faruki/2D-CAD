// 2DCAD — dockable palettes. Every palette (Properties, Layers, Layer Properties Manager, Blocks,
// External References, Sheet Set Manager, ...) lives in one of three places: docked on the left or the
// right of the drawing, or floating in its own window inside the app. Docks are resized from their inner
// edge, palettes stacked in one dock share its height through splitters, and a docked palette can be
// auto-hidden to a strip on the edge that flies out on hover or click. Layout is remembered in
// localStorage. All dragging uses Pointer Events with pointer capture (mouse, pen and touch).

export const KEY = '2dcad.palettes';
export const DEFAULT_W = { left: 262, right: 300 };
export const MIN_W = 180, MAX_FRAC = 0.6, MIN_H = 60, MIN_FW = 200, MIN_FH = 120, EDGE_SNAP = 32, TEAR_PX = 6;
const SIDES = ['left', 'right'];
const RZ = { n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', ne: 'nesw-resize', sw: 'nesw-resize', nw: 'nwse-resize', se: 'nwse-resize' };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const num = (v) => typeof v === 'number' && isFinite(v);
const winW = () => (typeof window !== 'undefined' && window.innerWidth) || 1200;
const winH = () => (typeof window !== 'undefined' && window.innerHeight) || 800;
const store = () => { try { return window.localStorage || null; } catch { return null; } };
const clearKids = (e) => { e.innerHTML = ''; if (Array.isArray(e.childNodes)) e.childNodes.splice(0); };

/**
 * Follow one pointer from pointerdown until it is released, wherever it goes: the handle captures the
 * pointer, and the listeners sit on the document so moves still arrive if the element is re-parented.
 * Text selection is blocked for the drag (body.pal-dragging) and the cursor is held for the whole drag.
 */
export function dragPointer(e, target, { move, end, cursor } = {}) {
  if (e.pointerType === 'mouse' && e.button != null && e.button !== 0) return false;
  if (e.preventDefault) e.preventDefault();
  const id = e.pointerId;
  try { if (target && target.setPointerCapture && id != null) target.setPointerCapture(id); } catch { /* not capturable */ }
  const body = document.body;
  if (body && body.classList) body.classList.add('pal-dragging');
  const oldCur = body && body.style ? body.style.cursor : '';
  if (cursor && body && body.style) body.style.cursor = cursor;
  const same = (ev) => id == null || ev.pointerId == null || ev.pointerId === id;
  const mv = (ev) => { if (!same(ev)) return; if (ev.preventDefault) ev.preventDefault(); if (move) move(ev); };
  const up = (ev) => {
    if (!same(ev)) return;
    document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up);
    try { if (target && target.releasePointerCapture && id != null) target.releasePointerCapture(id); } catch { /* */ }
    if (body && body.classList) body.classList.remove('pal-dragging');
    if (body && body.style) body.style.cursor = oldCur || '';
    if (end) end(ev);
  };
  document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
  return true;
}

/**
 * opts: { h, ICONS, roots: { left, right }, main, floatRoot, onLayout, onChange, onClosed }
 * Returns the dock manager; see the object at the end for its methods.
 */
export function createDocks(opts) {
  const { h, ICONS = {}, roots, main = null, floatRoot = document.body, onLayout = () => {}, onChange = () => {}, onClosed = () => {} } = opts;
  const P = {}; // id -> record { id, title, el, head, body, btns, st, def, opt }
  const made = []; // creation order
  const order = { left: [], right: [] };
  const W = { ...DEFAULT_W };
  let zTop = 0, saved = load();

  function load() {
    try { const s = store(); const o = s && JSON.parse(s.getItem(KEY) || 'null'); if (o && typeof o === 'object') return { w: o.w || {}, order: o.order || {}, pals: o.pals || {} }; } catch { /* bad or no storage */ }
    return { w: {}, order: {}, pals: {} };
  }
  function save() {
    const pals = { ...saved.pals };
    for (const id in P) { const s = P[id].st; pals[id] = { side: s.side, open: s.open, collapsed: s.collapsed, h: Math.round(s.h), fx: Math.round(s.fx), fy: Math.round(s.fy), fw: Math.round(s.fw), fh: s.fh == null ? null : Math.round(s.fh), lastSide: s.lastSide }; }
    saved = { w: { ...W }, order: { left: [...order.left], right: [...order.right] }, pals };
    try { const s = store(); if (s) s.setItem(KEY, JSON.stringify({ v: 1, ...saved })); } catch { /* full or blocked */ }
  }
  for (const side of SIDES) if (num(saved.w[side])) W[side] = saved.w[side];

  // ---------------------------------------------------------------- the two docks
  const D = {};
  for (const side of SIDES) {
    const root = roots[side];
    const strip = h('div', { class: 'dock-strip', role: 'tablist', 'aria-label': `Hidden palettes, ${side}` });
    const stack = h('div', { class: 'dock-stack' });
    const edge = h('div', { class: 'dock-edge', title: 'Drag to resize the palettes; double-click for the default width', role: 'separator', 'aria-orientation': 'vertical' });
    clearKids(root);
    if (side === 'left') root.append(strip, stack, edge); else root.append(edge, stack, strip);
    D[side] = { root, strip, stack, edge };
    edge.addEventListener('pointerdown', (e) => {
      if (document.body && document.body.classList && document.body.classList.contains('ui-locked')) return; // LOCKUI
      const w0 = W[side], x0 = e.clientX;
      if (!dragPointer(e, edge, {
        cursor: 'col-resize',
        move: (ev) => setWidth(side, side === 'left' ? w0 + (ev.clientX - x0) : w0 - (ev.clientX - x0)),
        end: () => { edge.classList.remove('drag'); save(); },
      })) return;
      edge.classList.add('drag');
    });
    edge.addEventListener('dblclick', () => { setWidth(side, DEFAULT_W[side]); save(); });
  }
  const hint = h('div', { class: 'dock-hint' }); hint.hidden = true; floatRoot.appendChild(hint);

  // ---------------------------------------------------------------- sizes
  function maxW(side) {
    const other = side === 'left' ? 'right' : 'left';
    const ow = D[other].root.hidden ? 0 : (D[other].stack.hidden ? 0 : W[other]) + (D[other].strip.hidden ? 0 : 26);
    return Math.max(MIN_W, Math.min(Math.floor(winW() * MAX_FRAC), winW() - ow - 160));
  }
  const clampW = (side, w) => Math.round(clamp(num(w) ? w : DEFAULT_W[side], MIN_W, maxW(side)));
  function applyWidth(side) {
    const px = `${W[side]}px`;
    D[side].stack.style.width = px;
    for (const id of order[side]) { const r = P[id]; if (r && r.st.collapsed) r.el.style.width = px; }
  }
  function setWidth(side, w) { W[side] = clampW(side, w); applyWidth(side); onLayout(); return W[side]; }
  function clampFloat(st) {
    if (num(st.fw)) st.fw = clamp(st.fw, MIN_FW, Math.max(MIN_FW, winW()));
    if (st.fh != null) st.fh = clamp(st.fh, MIN_FH, Math.max(MIN_FH, winH()));
    st.fx = clamp(num(st.fx) ? st.fx : 120, 0, Math.max(0, winW() - 80));
    st.fy = clamp(num(st.fy) ? st.fy : 120, 0, Math.max(0, winH() - 32));
  }
  function applyFloat(r) {
    const s = r.st, es = r.el.style;
    es.left = `${Math.round(s.fx)}px`; es.top = `${Math.round(s.fy)}px`; es.width = `${Math.round(s.fw)}px`;
    es.height = s.fh == null ? '' : `${Math.round(s.fh)}px`;
    r.el.classList.toggle('autoh', s.fh == null);
    es.right = ''; es.bottom = '';
  }
  const flexOf = (r) => `${Math.max(1, Math.round(r.st.h))} 1 0px`;

  // ---------------------------------------------------------------- auto-hide fly-outs
  let flyId = null, flyStick = false, flyT = 0;
  function showFly(id, stick) {
    clearTimeout(flyT);
    if (flyId && flyId !== id && P[flyId]) P[flyId].el.classList.remove('show');
    const r = P[id]; if (!r || !r.st.collapsed) return;
    flyId = id; flyStick = !!stick;
    r.el.style.width = `${W[r.st.side]}px`; r.el.classList.add('show');
    for (const t of D[r.st.side].strip.childNodes || []) if (t.classList) t.classList.toggle('on', t._pal === id);
  }
  function hideFly() {
    clearTimeout(flyT);
    if (flyId && P[flyId]) { P[flyId].el.classList.remove('show'); for (const side of SIDES) for (const t of D[side].strip.childNodes || []) if (t.classList) t.classList.remove('on'); }
    flyId = null; flyStick = false;
  }
  const hideSoon = () => { if (flyStick) return; clearTimeout(flyT); flyT = setTimeout(hideFly, 450); };
  document.addEventListener('pointerdown', (e) => {
    if (!flyId || !P[flyId]) return;
    const t = e.target;
    if (P[flyId].el.contains && P[flyId].el.contains(t)) return;
    if (t && t.closest && (t.closest('.dock-strip') || t.closest('#colorPop') || t.closest('.popwrap') || t.closest('.menu') || t.closest('.modal'))) return;
    hideFly();
  });

  // ---------------------------------------------------------------- palettes
  function create(id, o = {}) {
    if (P[id]) { if (o.open !== false) show(id, true); return P[id].el; }
    const title = o.title || id;
    const el = h('section', { class: `pal${o.cls ? ` ${o.cls}` : ''}`, id: o.elId || id, 'aria-label': `${title} palette` });
    const head = h('div', { class: 'pal-head', title: 'Drag to float or move; double-click to float or dock' });
    const ttl = h('span', { class: 'pal-title' }); ttl.textContent = title;
    const btns = h('span', { class: 'ph-btns' });
    for (const b of o.extra || []) btns.appendChild(b);
    const mk = (k, icon, tip, fn) => {
      const b = h('button', { class: 'mini', title: tip, 'data-pb': k, 'aria-label': tip }); b.innerHTML = ICONS[icon] || '';
      b.addEventListener('click', (ev) => { if (ev && ev.stopPropagation) ev.stopPropagation(); fn(); });
      btns.appendChild(b); return b;
    };
    const B = {
      hide: mk('hide', 'autohide', 'Auto-hide: collapse to the edge', () => collapse(id, !P[id].st.collapsed)),
      dockL: mk('dockL', 'dockL', 'Dock on the left', () => dock(id, 'left')),
      dockR: mk('dockR', 'dockR', 'Dock on the right', () => dock(id, 'right')),
      float: mk('float', 'float', 'Float', () => float(id)),
      close: mk('close', 'close', 'Close', () => { show(id, false); if (o.onClose) o.onClose(); onClosed(id); }),
    };
    head.append(ttl, btns);
    const body = h('div', { class: 'pal-body' });
    el.append(head, body);
    el._body = body; el._head = head; el._btns = B;
    for (const dir of Object.keys(RZ)) {
      const g = h('div', { class: `pal-rz rz-${dir}` });
      g.addEventListener('pointerdown', (e) => resizeFloat(id, dir, g, e));
      el.appendChild(g);
    }
    const side0 = ['left', 'right', 'float'].includes(o.side) ? o.side : 'float';
    const def = { side: side0, open: o.open !== false, collapsed: false, h: num(o.h) ? o.h : 300, fx: num(o.x) ? o.x : 120, fy: Math.max(num(o.y) ? o.y : 120, 186), // below the ribbon and the file tabs
      fw: num(o.w) ? o.w : 300, fh: num(o.fh) ? o.fh : null, lastSide: side0 === 'float' ? (o.dockSide || 'right') : side0 };
    const st = { ...def };
    const sv = saved.pals[id];
    if (sv && typeof sv === 'object') {
      if (['left', 'right', 'float'].includes(sv.side)) st.side = sv.side;
      if (SIDES.includes(sv.lastSide)) st.lastSide = sv.lastSide;
      st.collapsed = !!sv.collapsed && st.side !== 'float';
      for (const k of ['h', 'fx', 'fy', 'fw']) if (num(sv[k])) st[k] = sv[k];
      if (sv.fh === null || num(sv.fh)) st.fh = sv.fh;
      if (o.restoreOpen && typeof sv.open === 'boolean') st.open = sv.open;
    }
    const r = { id, title, el, head, body, btns: B, st, def, opt: o };
    P[id] = r; made.push(id);
    if (SIDES.includes(st.side)) addTo(st.side, id);
    head.addEventListener('pointerdown', (e) => { if (document.body && document.body.classList && document.body.classList.contains('ui-locked')) return; headDrag(id, e); }); // LOCKUI
    head.addEventListener('dblclick', (e) => { if (e.target && e.target.closest && e.target.closest('button')) return; if (P[id].st.side === 'float') dock(id, P[id].st.lastSide || 'right'); else float(id); });
    el.addEventListener('pointerdown', () => { if (P[id].st.side === 'float') front(id); });
    el.addEventListener('pointerenter', () => { if (flyId === id) clearTimeout(flyT); });
    el.addEventListener('pointerleave', () => { if (flyId === id) hideSoon(); });
    layout();
    if (st.side === 'float' && st.open) front(id);
    return el;
  }
  function addTo(side, id) {
    for (const s of SIDES) order[s] = order[s].filter((x) => x !== id);
    order[side].push(id);
    const so = saved.order[side];
    if (Array.isArray(so)) { const ix = (x) => { const i = so.indexOf(x); return i < 0 ? Infinity : i; }; order[side].sort((a, b) => ix(a) - ix(b)); }
  }
  // floating palettes stack between 30 and 39: above the docks and the ribbon, below pop-up menus (40) and dialogs
  function front(id) {
    const r = P[id]; if (!r) return;
    zTop += 1; r._z = zTop;
    const fl = made.map((x) => P[x]).filter((x) => x.st.side === 'float').sort((a, b) => (a._z || 0) - (b._z || 0));
    fl.forEach((x, i) => { x.el.style.zIndex = String(30 + Math.min(9, i)); });
  }

  function layout() {
    for (const side of SIDES) {
      const d = D[side];
      const ids = order[side].filter((id) => P[id] && P[id].st.open && P[id].st.side === side);
      const ex = ids.filter((id) => !P[id].st.collapsed), co = ids.filter((id) => P[id].st.collapsed);
      clearKids(d.stack); clearKids(d.strip);
      ex.forEach((id, i) => {
        if (i) d.stack.appendChild(splitter(side, ex[i - 1], id));
        const r = P[id]; d.stack.appendChild(r.el); r.el.style.flex = flexOf(r);
      });
      for (const id of co) {
        const r = P[id];
        const tab = h('button', { class: 'strip-tab', title: `${r.title} (auto-hidden): point or click to show`, role: 'tab' }); tab.textContent = r.title; tab._pal = id;
        tab.addEventListener('pointerenter', (e) => { if (!e.pointerType || e.pointerType === 'mouse' || e.pointerType === 'pen') showFly(id, false); });
        tab.addEventListener('pointerleave', () => hideSoon());
        tab.addEventListener('click', () => { if (flyId === id && flyStick) hideFly(); else showFly(id, true); });
        d.strip.appendChild(tab);
        d.root.appendChild(r.el); r.el.style.flex = ''; r.el.style.width = `${W[side]}px`;
      }
      d.root.hidden = !ids.length; d.stack.hidden = !ex.length; d.edge.hidden = !ex.length; d.strip.hidden = !co.length;
      d.root.classList.toggle('auto-only', !ex.length && co.length > 0);
      W[side] = clampW(side, W[side]); applyWidth(side);
    }
    for (const id of made) {
      const r = P[id], s = r.st, el = r.el;
      const docked = SIDES.includes(s.side), coll = docked && s.collapsed;
      if (s.side === 'float' && s.open) {
        if (el.parentNode !== floatRoot) floatRoot.appendChild(el);
        clampFloat(s); applyFloat(r); el.style.flex = '';
      } else if (!s.open && el.parentNode !== floatRoot) floatRoot.appendChild(el); // closed: stays in the page, hidden
      if (docked) { el.style.left = ''; el.style.top = ''; el.style.height = ''; if (!coll) el.style.width = ''; }
      el.hidden = !s.open;
      el.classList.toggle('floating', s.side === 'float');
      el.classList.toggle('docked', docked);
      el.classList.toggle('flyout', coll);
      el.classList.toggle('dock-left', s.side === 'left'); el.classList.toggle('dock-right', s.side === 'right');
      if (!coll) el.classList.remove('show');
      const B = r.btns;
      B.hide.hidden = !docked; B.hide.innerHTML = (coll ? ICONS.pin : ICONS.autohide) || '';
      B.hide.title = coll ? 'Keep open: dock the palette again' : 'Auto-hide: collapse to the edge';
      B.dockL.hidden = s.side === 'left' && !coll; B.dockR.hidden = s.side === 'right' && !coll;
      B.float.hidden = s.side === 'float';
    }
    if (flyId && !(P[flyId] && P[flyId].st.collapsed && P[flyId].st.open)) hideFly();
    onLayout(); onChange();
  }
  function splitter(side, a, b) {
    const s = h('div', { class: 'dock-split', title: 'Drag to share the height; double-click to make them equal', role: 'separator', 'aria-orientation': 'horizontal' });
    s.addEventListener('pointerdown', (e) => {
      const ex = order[side].filter((id) => P[id] && P[id].st.open && P[id].st.side === side && !P[id].st.collapsed);
      for (const id of ex) { const hh = P[id].el.getBoundingClientRect().height; if (hh > 0) P[id].st.h = Math.max(MIN_H, Math.round(hh)); P[id].el.style.flex = flexOf(P[id]); }
      const ra = P[a], rb = P[b], ha = ra.st.h, hb = rb.st.h, y0 = e.clientY;
      if (!dragPointer(e, s, {
        cursor: 'row-resize',
        move: (ev) => { const tot = ha + hb, na = clamp(ha + (ev.clientY - y0), MIN_H, Math.max(MIN_H, tot - MIN_H)); ra.st.h = na; rb.st.h = tot - na; ra.el.style.flex = flexOf(ra); rb.el.style.flex = flexOf(rb); },
        end: () => { s.classList.remove('drag'); save(); },
      })) return;
      s.classList.add('drag');
    });
    s.addEventListener('dblclick', () => { const t = (P[a].st.h + P[b].st.h) / 2; P[a].st.h = t; P[b].st.h = t; P[a].el.style.flex = flexOf(P[a]); P[b].el.style.flex = flexOf(P[b]); save(); });
    return s;
  }

  // ---------------------------------------------------------------- moving and resizing
  function headDrag(id, e) {
    if (e.target && e.target.closest && e.target.closest('button')) return;
    const r = P[id], st = r.st;
    if (st.collapsed) return;
    const sx = e.clientX, sy = e.clientY;
    let moving = st.side === 'float', dx = sx - st.fx, dy = sy - st.fy, target = null;
    if (moving) front(id);
    dragPointer(e, r.head, {
      cursor: 'move',
      move: (ev) => {
        if (!moving) {
          if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < TEAR_PX) return;
          const rc = r.el.getBoundingClientRect();
          st.lastSide = st.side; st.side = 'float'; st.collapsed = false;
          for (const s of SIDES) order[s] = order[s].filter((x) => x !== id);
          st.fw = Math.max(MIN_FW, Math.round(rc.width) || st.fw);
          st.fh = st.fh == null ? null : st.fh;
          dx = clamp(sx - rc.left, 8, st.fw - 40); dy = clamp(sy - rc.top, 4, 26);
          moving = true; st.fx = ev.clientX - dx; st.fy = ev.clientY - dy;
          layout(); front(id);
          try { if (r.head.setPointerCapture && ev.pointerId != null) r.head.setPointerCapture(ev.pointerId); } catch { /* */ }
        }
        st.fx = ev.clientX - dx; st.fy = ev.clientY - dy; clampFloat(st); applyFloat(r);
        target = ev.clientX <= EDGE_SNAP ? 'left' : ev.clientX >= winW() - EDGE_SNAP ? 'right' : null;
        showHint(target);
      },
      end: () => { showHint(null); if (!moving) return; if (target) dock(id, target); else save(); },
    });
  }
  function showHint(side) {
    if (!side) { hint.hidden = true; return; }
    const m = main && main.getBoundingClientRect ? main.getBoundingClientRect() : { top: 0, height: winH() };
    const w = clampW(side, W[side]);
    hint.style.top = `${Math.round(m.top)}px`; hint.style.height = `${Math.round(m.height)}px`; hint.style.width = `${w}px`;
    hint.style.left = side === 'left' ? '0px' : `${winW() - w}px`;
    hint.hidden = false;
  }
  function resizeFloat(id, dir, g, e) {
    const r = P[id], st = r.st;
    if (st.side !== 'float') return;
    if (e.stopPropagation) e.stopPropagation();
    front(id);
    const rc = r.el.getBoundingClientRect(), o = { x: st.fx, y: st.fy, w: rc.width || st.fw, h: rc.height || st.fh || 300 }, x0 = e.clientX, y0 = e.clientY;
    dragPointer(e, g, {
      cursor: RZ[dir],
      move: (ev) => {
        const ddx = ev.clientX - x0, ddy = ev.clientY - y0;
        let w = o.w, hh = o.h, x = o.x, y = o.y;
        if (dir.includes('e')) w = o.w + ddx;
        if (dir.includes('w')) w = o.w - ddx;
        if (dir.includes('s')) hh = o.h + ddy;
        if (dir.includes('n')) hh = o.h - ddy;
        w = clamp(w, MIN_FW, Math.max(MIN_FW, winW())); hh = clamp(hh, MIN_FH, Math.max(MIN_FH, winH()));
        if (dir.includes('w')) x = o.x + o.w - w;
        if (dir.includes('n')) y = Math.max(0, o.y + o.h - hh);
        st.fx = x; st.fy = y; st.fw = w;
        if (dir.includes('n') || dir.includes('s')) st.fh = hh;
        applyFloat(r);
      },
      end: () => save(),
    });
  }

  // ---------------------------------------------------------------- state changes
  function show(id, on = true) {
    const r = P[id]; if (!r) return false;
    r.st.open = !!on;
    layout();
    if (on && r.st.side === 'float') front(id);
    if (on && r.st.collapsed) showFly(id, true);
    save(); return true;
  }
  function dock(id, side) {
    const r = P[id]; if (!r || !SIDES.includes(side)) return;
    r.st.side = side; r.st.lastSide = side; r.st.collapsed = false; r.st.open = true;
    for (const s of SIDES) order[s] = order[s].filter((x) => x !== id);
    order[side].push(id);
    layout(); save();
  }
  function float(id, at) {
    const r = P[id]; if (!r) return;
    const st = r.st;
    if (st.side !== 'float') { st.lastSide = st.side; st.side = 'float'; } // reopens where it last floated
    st.collapsed = false; st.open = true;
    if (at) { st.fx = at.x; st.fy = at.y; }
    for (const s of SIDES) order[s] = order[s].filter((x) => x !== id);
    layout(); front(id); save();
  }
  function collapse(id, on = true) {
    const r = P[id]; if (!r || !SIDES.includes(r.st.side)) return;
    r.st.collapsed = !!on;
    if (!on && flyId === id) hideFly();
    layout(); save();
  }
  function reset() {
    hideFly();
    for (const side of SIDES) W[side] = DEFAULT_W[side];
    saved = { w: {}, order: {}, pals: {} };
    order.left = []; order.right = [];
    for (const id of made) {
      const r = P[id], keepOpen = r.st.open;
      r.st = { ...r.def };
      if (!r.opt.restoreOpen) r.st.open = keepOpen;
      if (SIDES.includes(r.st.side)) order[r.st.side].push(id);
    }
    try { const s = store(); if (s) s.removeItem(KEY); } catch { /* */ }
    layout(); save();
  }
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('resize', () => {
      for (const side of SIDES) { W[side] = clampW(side, W[side]); applyWidth(side); }
      for (const id of made) { const r = P[id]; if (r.st.side === 'float' && r.st.open) { clampFloat(r.st); applyFloat(r); } }
    });
  }

  return {
    create, show, toggle: (id) => show(id, !(P[id] && P[id].st.open)), isOpen: (id) => !!(P[id] && P[id].st.open),
    has: (id) => !!P[id], el: (id) => (P[id] ? P[id].el : null), dock, float, collapse, reset, layout, save,
    setWidth: (side, w) => { const v = setWidth(side, w); save(); return v; }, width: (side) => W[side],
    state: (id) => (P[id] ? { ...P[id].st } : null), order: (side) => [...order[side]], showFly, hideFly,
    get flyout() { return flyId; }, ids: () => [...made],
  };
}
