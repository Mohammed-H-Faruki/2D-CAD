// 2DCAD — screen shell around the drawing: file tabs (one per open drawing, Start, "+"), the start page with
// recent files, the navigation bar on the right edge of the drawing, the command search box in the title
// row, and the floating / docked command line. The app passes in what each part needs (see install()).

const RECENT_KEY = '2dcad.recent';
const CMD_KEY = '2dcad.cmdline';
const store = () => { try { return window.localStorage || null; } catch { return null; } };

// ---------------------------------------------------------------- recent files (names in localStorage, file handles in IndexedDB)
export function recentList() {
  try { const s = store(); const a = JSON.parse((s && s.getItem(RECENT_KEY)) || '[]'); return Array.isArray(a) ? a.filter((x) => x && typeof x.name === 'string') : []; } catch { return []; }
}
function idb() {
  return new Promise((res) => {
    try {
      if (typeof indexedDB === 'undefined') { res(null); return; }
      const r = indexedDB.open('2dcad', 1);
      r.onupgradeneeded = () => { try { r.result.createObjectStore('handles'); } catch { /* exists */ } };
      r.onsuccess = () => res(r.result); r.onerror = () => res(null);
    } catch { res(null); }
  });
}
async function idbDo(mode, fn) {
  const db = await idb(); if (!db) return null;
  return new Promise((res) => {
    try { const tx = db.transaction('handles', mode); const rq = fn(tx.objectStore('handles')); tx.oncomplete = () => res(rq ? rq.result : null); tx.onerror = () => res(null); } catch { res(null); }
  });
}
/** Start page picture of a drawing (a PNG data address kept in this browser), or null. */
export function thumbOf(name) { try { const s = store(); return (s && s.getItem(`2dcad.thumb:${name}`)) || null; } catch { return null; } }
export function keepThumb(name, url) { try { const s = store(); if (s && url && url.length < 60000) s.setItem(`2dcad.thumb:${name}`, url); } catch { /* full */ } }
export function noteRecent(name, handle) {
  if (!name) return;
  const now = Date.now();
  const was = recentList(), pin = was.some((x) => x.name === name && x.pin);
  const rest = [{ name, time: now, h: !!handle, ...(pin ? { pin: true } : {}) }, ...was.filter((x) => x.name !== name)];
  const list = [...rest.filter((x) => x.pin), ...rest.filter((x) => !x.pin).slice(0, 12)]; // pinned files never drop off
  try { const s = store(); if (s) s.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* full */ }
  if (handle) idbDo('readwrite', (os) => os.put(handle, name)).catch(() => {});
}
export async function recentHandle(name) { try { return await idbDo('readonly', (os) => os.get(name)); } catch { return null; } }

const ago = (t) => {
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString();
};

/**
 * api: { h, ICONS, LOGO, tabs() -> [{ name, dirty }], current() -> index | -1 (Start), activate(i), close(i), newDrawing(),
 *        openFile(), loadFile(file, handle), popupMenu(x, y, items, title), runCommand(name), suggest(text) -> [{ name, desc, alias }],
 *        labels() -> [{ label, cmd }], focusCmd(), histEl, cmdDock, resize(), toggleCmdLine(on) }
 */
export function install(api) {
  const { h, ICONS } = api;
  const $ = (s) => document.querySelector(s);

  // ------------------------------------------------------------ file tabs
  const bar = $('#fileTabs');
  function renderTabs() {
    if (!bar) return;
    bar.innerHTML = ''; if (Array.isArray(bar.childNodes)) bar.childNodes.splice(0);
    const menu = h('button', { class: 'ft-menu', title: 'Open drawings' }, ICONS.menu || '≡');
    menu.addEventListener('click', () => {
      const r = menu.getBoundingClientRect();
      api.popupMenu(r.left, r.bottom + 2, [
        { label: 'New', icon: 'new', run: () => api.newDrawing() }, { label: 'Open…', icon: 'open', run: () => api.openFile() }, '-',
        ...api.tabs().map((t, i) => ({ label: `${t.name}${t.dirty ? ' *' : ''}`, on: i === api.current(), run: () => api.activate(i) })),
        '-', { label: 'Close', icon: 'close', disabled: api.current() < 0, run: () => api.close(api.current()) },
        { label: 'Close All Others', disabled: api.tabs().length < 2 || api.current() < 0, run: () => { const keep = api.tabs()[api.current()]; for (let i = api.tabs().length - 1; i >= 0; i--) if (api.tabs()[i] !== keep) api.close(i); } },
      ], 'Drawings');
    });
    const start = h('button', { class: `ft-tab start${api.current() < 0 ? ' on' : ''}`, role: 'tab', title: 'Start: new drawing, open, recent files' });
    start.textContent = 'Start';
    start.addEventListener('click', () => api.activate(-1));
    bar.append(menu, start);
    api.tabs().forEach((t, i) => {
      const b = h('button', { class: `ft-tab${i === api.current() ? ' on' : ''}`, role: 'tab', title: t.name, 'data-i': String(i) });
      const nm = h('span', { class: 'ft-name' }); nm.textContent = `${String(t.name).replace(/\.(dwg|dxf|dwt|2dcad|lwd)$/i, '')}${t.dirty ? '*' : ''}`; // the extension shows in the title bar only
      const x = h('span', { class: 'ft-x', title: 'Close', role: 'button' }, ICONS.close || '×');
      x.addEventListener('click', (e) => { if (e && e.stopPropagation) e.stopPropagation(); api.close(i); });
      b.append(nm, x);
      b.addEventListener('click', () => { if (api.tabPreview) api.tabPreview(i, b, false); api.activate(i); });
      b.addEventListener('mouseenter', () => { if (api.tabPreview) api.tabPreview(i, b, true); }); // hover: model and layout thumbnails
      b.addEventListener('mouseleave', () => { if (api.tabPreview) setTimeout(() => api.tabPreview(i, b, false), 600); });
      b.addEventListener('auxclick', (e) => { if (e.button === 1) api.close(i); });
      b.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        api.popupMenu(e.clientX, e.clientY, [{ label: 'New', run: () => api.newDrawing() }, { label: 'Open…', run: () => api.openFile() }, { label: 'Save', run: () => { api.activate(i); api.runCommand('SAVE'); } }, { label: 'Save All', run: () => api.runCommand('SAVEALL') }, '-',
          { label: 'Close', run: () => api.close(i) }, { label: 'Close All', run: () => api.runCommand('CLOSEALL') }, { label: 'Close All Other Drawings', disabled: api.tabs().length < 2, run: () => { api.activate(i); api.runCommand('CLOSEALLOTHER'); } }, '-',
          { label: 'Copy Full File Path', run: () => { const p = t.path || t.name; try { navigator.clipboard.writeText(p); } catch { /* */ } api.echo && api.echo(`Copied: ${p}`); } },
          { label: 'Open File Location', disabled: !t.path, run: () => api.echo && api.echo(t.path ? `The drawing is in ${String(t.path).replace(/[\\/][^\\/]*$/, '') || 'its folder'}.` : 'The drawing has not been saved yet.') }], t.name);
      });
      bar.appendChild(b);
    });
    const add = h('button', { class: 'ft-add', title: 'New drawing (Ctrl+N)' }, ICONS.plus || '+');
    add.addEventListener('click', () => api.newDrawing());
    bar.appendChild(add);
  }

  // ------------------------------------------------------------ start page
  const page = $('#startPage');
  async function openRecent(r) {
    const hd = r.h ? await recentHandle(r.name) : null;
    if (hd && hd.getFile) {
      try {
        if (hd.queryPermission && (await hd.queryPermission({ mode: 'read' })) !== 'granted' && hd.requestPermission) await hd.requestPermission({ mode: 'readwrite' });
        await api.loadFile(await hd.getFile(), hd); return;
      } catch { /* fall back to the picker */ }
    }
    api.openFile();
  }
  let spFilter = '', spView = 'list';
  function renderStart() {
    if (!page) return;
    page.innerHTML = '';
    const wrap = h('div', { class: 'sp-wrap' });
    const left = h('div', {});
    left.appendChild(h('div', { class: 'sp-brand' }, `${api.LOGO}<span>2DCAD</span>`));
    const acts = h('div', { class: 'sp-actions' });
    const act = (label, icon, fn, cls = '') => { const b = h('button', { class: `sp-act ${cls}` }, `${ICONS[icon] || ''}<span>${label}</span>`); b.addEventListener('click', fn); acts.appendChild(b); };
    act('New drawing', 'new', () => api.newDrawing(), 'primary');
    { // the template drop-down beside New: pick a template, or browse the list
      const nb = acts.lastChild, dd = h('button', { class: 'sp-act sp-dd primary', title: 'Templates' }, ICONS.chevDown || '▾');
      dd.addEventListener('click', (ev) => { ev.stopPropagation(); const r = dd.getBoundingClientRect ? dd.getBoundingClientRect() : { left: 0, bottom: 0 }; api.popupMenu(r.left, r.bottom + 2, [...['2dcad-iso.dwt', '2dcad-imperial.dwt', '2dcad-blank.dwt'].map((t) => ({ label: t, run: () => (api.newFromTemplate ? api.newFromTemplate(t) : api.newDrawing()) })), '-', { label: 'Browse templates…', run: () => api.newDrawing() }], 'Templates'); });
      const row = h('div', { class: 'sp-split' }); if (nb && nb.parentNode === acts) { acts.removeChild(nb); row.append(nb, dd); acts.appendChild(row); }
    }
    act('Open…', 'open', () => api.openFile());
    act('Open Sheet Set', 'open', () => (api.runCommand ? api.runCommand('SHEETSET') : null));
    if (api.tabs().length) act(`Back to ${api.tabs()[Math.max(0, api.last())].name}`, 'undo', () => api.activate(Math.max(0, api.last())));
    left.appendChild(acts);
    const right = h('div', { class: 'sp-recent' });
    { // heading with a search box and the grid / list switch
      const hd = h('div', { class: 'sp-rhead' }); hd.appendChild(h('h3', {}, 'Recent files'));
      const sb = h('input', { class: 'sp-search', placeholder: 'Search', 'aria-label': 'Search recent files', value: spFilter });
      sb.addEventListener('input', () => { spFilter = sb.value; renderStart(); const n = page.querySelector && page.querySelector('.sp-search'); if (n && n.focus) { n.focus(); try { n.setSelectionRange(spFilter.length, spFilter.length); } catch { /* */ } } });
      sb.addEventListener('keydown', (e) => e.stopPropagation());
      const vg = h('button', { class: `mini sp-view${spView === 'grid' ? ' on' : ''}`, title: 'Grid view' }, '▦'), vl = h('button', { class: `mini sp-view${spView === 'list' ? ' on' : ''}`, title: 'List view' }, '☰');
      vg.addEventListener('click', () => { spView = 'grid'; renderStart(); }); vl.addEventListener('click', () => { spView = 'list'; renderStart(); });
      hd.append(sb, vg, vl); right.appendChild(hd);
    }
    const list = h('div', { class: `sp-list${spView === 'grid' ? ' sp-grid' : ''}` });
    const rec = recentList().slice().filter((r) => !spFilter.trim() || String(r.name).toLowerCase().includes(spFilter.trim().toLowerCase())).sort((a, b) => (b.pin ? 1 : 0) - (a.pin ? 1 : 0) || (b.time || 0) - (a.time || 0)); // pinned first, then by date
    const setPin = (name) => { try { const s0 = store(); const a = recentList().map((x) => (x.name === name ? { ...x, pin: !x.pin } : x)); if (s0) s0.setItem(RECENT_KEY, JSON.stringify(a)); } catch { /* */ } renderStart(); };
    if (!rec.length) list.appendChild(h('div', { class: 'sp-empty' }, 'Drawings you open or save show up here.'));
    for (const r of rec) {
      const b = h('button', { class: 'sp-file', title: r.h ? `Open ${r.name}` : `Open ${r.name} (you pick the file again)` });
      const nm = h('span', {}); nm.textContent = r.name;
      const when = h('span', { class: 'sp-when' }); when.textContent = ago(r.time);
      const pn = h('span', { class: `sp-pin${r.pin ? ' on' : ''}`, title: r.pin ? 'Unpin from the list' : 'Pin to the list' }, r.pin ? '●' : '○');
      pn.addEventListener('click', (ev) => { ev.stopPropagation(); setPin(r.name); });
      const th = thumbOf(r.name); // a small picture of the drawing, kept when it was last opened or saved
      const ic = th ? h('img', { class: 'sp-thumb', src: th, alt: '', width: '64', height: '44' }) : h('span', {}, ICONS[/\.dwg$/i.test(r.name) ? 'DWG' : /\.dxf$/i.test(r.name) ? 'DXF' : 'new'] || '');
      if (th && ic.style) ic.style.cssText = 'width:64px;height:44px;object-fit:contain;background:#1b2128;border:1px solid #3a4450;border-radius:3px';
      b.append(ic, nm, when, pn);
      b.addEventListener('contextmenu', (ev) => { ev.preventDefault(); api.popupMenu(ev.clientX, ev.clientY, [{ label: 'Open', run: () => openRecent(r) }, { label: 'Open Read-Only', run: () => { if (api.readOnlyNext) api.readOnlyNext(); openRecent(r); } }, '-', { label: r.pin ? 'Unpin' : 'Pin', run: () => setPin(r.name) }], r.name); });
      b.addEventListener('click', () => openRecent(r));
      list.appendChild(b);
    }
    right.appendChild(list);
    wrap.append(left, right);
    page.appendChild(wrap);
  }
  function showStart(on) {
    if (document.body && document.body.classList) document.body.classList.toggle('on-start', !!on);
    if (page) page.hidden = !on;
    if (on) renderStart();
  }

  // ------------------------------------------------------------ navigation bar (right edge of the drawing)
  const nav = $('#navBar');
  if (nav) {
    nav.innerHTML = '';
    const nb = (icon, title, fn) => { const b = h('button', { title, 'aria-label': title }, ICONS[icon] || icon); b.addEventListener('click', () => { fn(); api.focusCmd(); }); nav.appendChild(b); return b; };
    nb('PAN', 'Pan (P). Esc or Enter to stop', () => api.runCommand('PAN'));
    nav.appendChild(h('div', { class: 'nb-sep' }));
    nb('ze', 'Zoom Extents (ZE; double-click the wheel)', () => api.runCommand('ZE'));
    nb('ZW', 'Zoom Window', () => api.runZoom('Window'));
    nb('ZP', 'Zoom Previous', () => api.runZoom('Previous'));
    nav.appendChild(h('div', { class: 'nb-sep' }));
    nb('zin', 'Zoom In', () => api.zoomBy(1.6));
    nb('zout', 'Zoom Out', () => api.zoomBy(1 / 1.6));
  }

  // ------------------------------------------------------------ command search (title row)
  const box = $('#searchBox');
  const pop = h('div', { class: 'search-pop' }); pop.hidden = true;
  if (document.body) document.body.appendChild(pop);
  let hits = [], idx = 0;
  function search(q) {
    q = String(q || '').trim().toLowerCase();
    if (!q) return [];
    const out = [], seen = new Set();
    const add = (name, desc, label) => { if (!name || seen.has(name)) return; seen.add(name); out.push({ name, desc, label }); };
    for (const l of api.labels()) if (l.label.toLowerCase().includes(q) && l.cmd) add(l.cmd, l.desc || '', l.label);
    for (const s of api.suggest(q)) add(s.name, s.desc || '', '');
    for (const [name, desc] of api.commands()) if (out.length < 40 && desc && desc.toLowerCase().includes(q)) add(name, desc, '');
    return out.slice(0, 14);
  }
  function renderPop() {
    pop.innerHTML = '';
    if (!hits.length) { pop.appendChild(h('div', { class: 'sp-none' }, 'No matching commands')); }
    hits.forEach((it, i) => {
      const row = h('div', { class: `sp-row${i === idx ? ' act' : ''}` });
      row.innerHTML = `${ICONS[it.name] || ICONS.CMDLINE || ''}<span class="sp-name"></span><span class="sp-desc"></span>`;
      row.childNodes[1].textContent = it.label ? `${it.label} (${it.name})` : it.name;
      row.childNodes[2].textContent = it.desc;
      row.addEventListener('pointerdown', (e) => { e.preventDefault(); pick(i); });
      pop.appendChild(row);
    });
    const r = $('#cmdSearch').getBoundingClientRect();
    pop.style.left = `${Math.max(4, r.right - 340)}px`; pop.style.top = `${r.bottom + 3}px`;
    pop.hidden = false;
  }
  function pick(i) { const it = hits[i]; pop.hidden = true; if (!it) return; box.value = ''; api.focusCmd(); api.runCommand(it.name); }
  if (box) {
    box.addEventListener('input', () => { hits = search(box.value); idx = 0; if (box.value.trim()) renderPop(); else pop.hidden = true; });
    box.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'ArrowDown') { e.preventDefault(); idx = Math.min(hits.length - 1, idx + 1); renderPop(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); idx = Math.max(0, idx - 1); renderPop(); }
      else if (e.key === 'Enter') { e.preventDefault(); pick(idx); }
      else if (e.key === 'Escape') { pop.hidden = true; box.value = ''; api.focusCmd(); }
    });
    box.addEventListener('blur', () => setTimeout(() => { pop.hidden = true; }, 150));
    box.addEventListener('focus', () => { if (box.value.trim()) { hits = search(box.value); renderPop(); } });
  }
  const sIcon = $('#searchIcon'); if (sIcon) sIcon.innerHTML = ICONS.search || ICONS.zin || '';

  // ------------------------------------------------------------ command line: floating bar or docked strip
  const dock = api.cmdDock, hist = api.histEl, center = $('#center');
  let cfg = { float: true, x: null, y: null };
  try { const s = store(); const o = JSON.parse((s && s.getItem(CMD_KEY)) || 'null'); if (o && typeof o === 'object') cfg = { ...cfg, ...o }; } catch { /* */ }
  const saveCfg = () => { try { const s = store(); if (s) s.setItem(CMD_KEY, JSON.stringify(cfg)); } catch { /* */ } };
  function placeFloat() {
    if (!dock || !dock.style) return;
    if (cfg.float && cfg.x != null && cfg.y != null && center && center.getBoundingClientRect) {
      const cr = center.getBoundingClientRect(), w = dock.getBoundingClientRect().width || 600;
      const x = Math.max(0, Math.min(cr.width - Math.min(w, cr.width), cfg.x)), y = Math.max(24, Math.min(cr.height - 8, cfg.y));
      dock.style.left = `${x}px`; dock.style.top = ''; dock.style.bottom = `${Math.max(4, cr.height - y)}px`;
      dock.classList.add('moved');
    } else { dock.style.left = ''; dock.style.bottom = ''; dock.style.top = ''; dock.classList.remove('moved'); }
  }
  function setFloat(on) {
    cfg.float = !!on; if (!on) { cfg.x = null; cfg.y = null; }
    if (dock && dock.classList) { dock.classList.toggle('floating', cfg.float); dock.classList.remove('peek'); }
    placeFloat(); saveCfg(); api.resize();
    if (hist) hist.scrollTop = hist.scrollHeight;
  }
  setFloat(cfg.float);
  let peekT = 0;
  function peek() {
    if (!cfg.float || !dock || !dock.classList) return;
    const n = api.histLines ? api.histLines() : 3; if (!(n > 0)) return; // "lines of prompt history" (CMDHISTLINES, 3)
    if (hist && hist.style) hist.style.maxHeight = `${n * 17 + 6}px`;
    dock.classList.add('peek'); if (hist) hist.scrollTop = hist.scrollHeight;
    clearTimeout(peekT); peekT = setTimeout(() => { dock.classList.remove('peek'); }, 4500);
    if (peekT && peekT.unref) peekT.unref();
  }
  const handle = $('#cmdHandle');
  if (handle) {
    handle.addEventListener('pointerdown', (e) => {
      if (e.button != null && e.button !== 0) return;
      e.preventDefault();
      const cr = center.getBoundingClientRect(), r0 = dock.getBoundingClientRect();
      const ox = e.clientX - r0.left, oy = e.clientY - r0.bottom, sy = e.clientY;
      let moved = false;
      const mv = (ev) => {
        if (!cfg.float) { if (sy - ev.clientY > 30) { cfg.float = true; dock.classList.add('floating'); api.resize(); } else return; }
        moved = true;
        cfg.x = ev.clientX - ox - cr.left; cfg.y = ev.clientY - oy - cr.top; placeFloat();
      };
      const up = (ev) => {
        document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up);
        if (moved && cfg.float && ev.clientY >= cr.bottom - 6) { setFloat(false); return; } // dropped on the bottom edge: dock it
        saveCfg();
      };
      document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
    });
    handle.addEventListener('dblclick', () => setFloat(!cfg.float));
  }
  const closeB = $('#cmdClose'); if (closeB) { closeB.innerHTML = ICONS.close || '×'; closeB.addEventListener('click', () => api.toggleCmdLine(false)); }
  const histB = $('#cmdHistBtn'); if (histB) { histB.innerHTML = ICONS.chevUp || '^'; histB.addEventListener('click', () => api.toggleHistory()); }
  const optB = $('#cmdOpts');
  if (optB) {
    optB.innerHTML = ICONS.OPTIONS || ICONS.chevDown || '…';
    optB.addEventListener('click', () => {
      const r = optB.getBoundingClientRect();
      api.popupMenu(r.left, r.top - 150, [
        { label: cfg.float ? 'Dock under the drawing' : 'Float over the drawing', run: () => setFloat(!cfg.float) },
        { label: 'Command history (F2)', run: () => api.toggleHistory() },
        { label: 'Clear history', run: () => { if (hist) { hist.innerHTML = ''; if (Array.isArray(hist.childNodes)) hist.childNodes.splice(0); } } },
        { label: 'Reset position', disabled: !cfg.float, run: () => { cfg.x = null; cfg.y = null; placeFloat(); saveCfg(); } },
        '-', { label: 'Hide command line (Ctrl+9)', run: () => api.toggleCmdLine(false) },
      ], 'Command line');
    });
  }
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('resize', () => placeFloat());

  return { renderTabs, showStart, renderStart, peek, setFloat, openRecent, get floating() { return cfg.float; } };
}
