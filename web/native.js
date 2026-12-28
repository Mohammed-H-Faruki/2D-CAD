// 2DCAD - glue between the web UI and the desktop app window (src-tauri). In a browser this
// file does nothing. In the app it fills the gaps of the system's web view, so the UI works the
// same on Windows (WebView2) and macOS (WKWebView):
//  - Open/Save dialogs: where the File System Access API is missing (macOS), showOpenFilePicker /
//    showSaveFilePicker open the system's own dialogs through /api/native/pick-*, and the file
//    handles they give read and write that file;
//  - macOS: alert/confirm/prompt (WKWebView has none), Ctrl+C/V/X/A/Z/Y and Cmd+C/V/X/A/Z in
//    text boxes, Home/End in text boxes as on Windows, Ctrl+click is a click (not a right-click);
//  - right-click menus are 2DCAD's own (no browser menu outside text boxes);
//  - links: web links open in the browser, About opens in a panel, printing opens a print window,
//    page downloads go to the Downloads folder; closing the window asks about unsaved drawings.
// Copyright (C) 2026 the 2DCAD authors. Licensed under the GNU GPL v3 or later; see LICENSE.
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof location === 'undefined') return;
  const inShell = location.protocol === 'twodcad:' || location.hostname === 'twodcad.localhost';
  // settings that move to the new app once (not drawings, pictures or backups)
  const SETTING = (k) => /^2dcad\./.test(k) && !/^2dcad\.(auto|autosave|bak|prev|thumb|clip)\b/.test(k);
  if (!inShell) {
    // the 0.21 window (Go shell on 127.0.0.1): hand its settings to the 0.22 app, which takes them over once
    if (location.protocol === 'http:' && /^(127\.0\.0\.1|localhost)$/.test(location.hostname) && typeof fetch === 'function') {
      let last = '';
      const send = () => {
        try {
          const st = window.localStorage, o = {};
          for (let i = 0; i < st.length; i++) { const k = st.key(i); if (k && SETTING(k)) o[k] = st.getItem(k); }
          const body = JSON.stringify(o); if (body === last || body.length > 3e6) return; last = body;
          fetch('/api/settings', { method: 'POST', body, headers: { 'Content-Type': 'application/json' } }).catch(() => {});
        } catch { /* no storage */ }
      };
      setTimeout(send, 3000); const t = setInterval(send, 60000); if (t && t.unref) t.unref();
    }
    return;
  }
  // only the app's own requests carry this header; the desktop shell answers /api/* only with it
  const realFetch = window.fetch.bind(window);
  const isApi = (u) => { try { const x = new URL(typeof u === 'string' ? u : u && u.url ? u.url : String(u), location.href); return x.protocol === location.protocol && x.host === location.host && x.pathname.startsWith('/api/'); } catch { return false; } }; // (a custom scheme's URL has no origin of its own)
  window.fetch = (u, o) => {
    if (!isApi(u)) return realFetch(u, o);
    const opts = { ...(o || {}) }; const hd = new Headers(opts.headers || (u && u.headers) || {}); hd.set('X-2DCAD-App', '1'); opts.headers = hd;
    return realFetch(u, opts);
  };
  const ua = String(navigator.userAgent || '');
  const isMac = /Macintosh|Mac OS X/.test(ua) && !/Windows/.test(ua);
  const post = (path, body, type) => window.fetch(path, { method: 'POST', body, headers: type ? { 'Content-Type': type } : {} });
  const abortError = () => (typeof DOMException === 'function' ? new DOMException('The user aborted a request.', 'AbortError') : Object.assign(new Error('Aborted'), { name: 'AbortError' }));

  // ---------------------------------------------------------------- closing the app
  const quit = () => { post('/api/native/quit').catch(() => {}); };
  let closing = false;
  async function requestClose() {
    if (closing) return;
    closing = true;
    try {
      const L = window.twodcad;
      if (L && typeof L.runCommand === 'function') {
        // QUIT asks about each unsaved drawing, then calls window.close()
        try { await L.runCommand('QUIT'); return; } catch (e) { console.error(e); }
      }
      const ev = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(ev);
      if (ev.defaultPrevented && !window.confirm('The drawing has unsaved changes. Close 2DCAD anyway?')) return;
      quit();
    } finally { setTimeout(() => { closing = false; }, 300); }
  }
  window.close = quit;
  const api = { isMac, requestClose };
  Object.defineProperty(window, '__twodcadNative', { value: api });
  post('/api/native/hello').then((r) => (r.ok ? r.json() : null)).then((j) => {
    // settings a 0.21 window left behind: taken over once, without replacing any made here since
    const old = j && j.legacySettings;
    if (!old || typeof old !== 'object') return;
    try { const st = window.localStorage; for (const [k, v] of Object.entries(old)) if (SETTING(k) && typeof v === 'string' && st.getItem(k) == null) st.setItem(k, v); } catch { /* no storage */ }
    post('/api/native/legacy-done').catch(() => {});
    console.info('2DCAD: settings from version 0.21 were moved over.');
  }).catch(() => {});

  // ---------------------------------------------------------------- alert / confirm / prompt (macOS)
  function syncDialog(kind, message, value) {
    try {
      const x = new XMLHttpRequest();
      x.open('POST', '/api/native/dialog', false); // a page dialog stops the page until answered
      x.setRequestHeader('Content-Type', 'application/json');
      x.setRequestHeader('X-2DCAD-App', '1');
      x.send(JSON.stringify({ kind, message: message == null ? '' : String(message), value: value == null ? '' : String(value) }));
      if (x.status === 200) return JSON.parse(x.responseText);
    } catch (e) { console.warn('2DCAD: the system dialog could not be shown', e); }
    return null;
  }
  if (isMac) {
    window.alert = (m) => { syncDialog('alert', m); };
    window.confirm = (m) => { const r = syncDialog('confirm', m); return !!(r && r.ok); };
    window.prompt = (m, v) => { const r = syncDialog('prompt', m, v); return r && r.ok ? String(r.value == null ? '' : r.value) : null; };
  }

  // ---------------------------------------------------------------- Open / Save dialogs
  class NativeFileHandle {
    constructor(id, name, token) { this.kind = 'file'; this.name = name; this.nativeId = id; this.nativeToken = token || ''; this.bakOnWrite = false; this.lastBak = ''; }
    async getFile() {
      const r = await window.fetch(`/api/native/read?id=${this.nativeId}`);
      if (!r.ok) throw new Error(`Could not read ${this.name}.`);
      const b = await r.blob();
      return new File([b], this.name, { lastModified: +(r.headers.get('X-File-Modified') || 0) || Date.now() });
    }
    async createWritable() {
      const parts = [], id = this.nativeId, name = this.name, hd = this;
      // ISAVEBAK: the shell copies the file as it was to plan.bak before replacing it
      const bak = hd.bakOnWrite ? '&bak=1' : ''; hd.bakOnWrite = false;
      return {
        async write(d) { parts.push(d && typeof d === 'object' && d.type === 'write' ? d.data : d); },
        async close() {
          const r = await post(`/api/native/write?id=${id}${bak}`, new Blob(parts));
          if (!r.ok) { let m = ''; try { m = (await r.json()).error || ''; } catch { /* */ } throw new Error(`Could not write ${name}${m ? `: ${m}` : '.'}`); }
          try { const j = await r.json(); hd.lastBak = (j && j.bak) || ''; } catch { hd.lastBak = ''; }
        },
        async abort() { parts.length = 0; },
      };
    }
    async queryPermission() { return 'granted'; }
    async requestPermission() { return 'granted'; }
    async isSameEntry(o) { return !!o && o.nativeId === this.nativeId; }
  }
  const filtersOf = (types) => (Array.isArray(types) ? types : []).map((t) => ({
    name: String((t && t.description) || 'Files'),
    extensions: [].concat(...Object.values((t && t.accept) || {})).map((e) => String(e).replace(/^\.+/, '')).filter(Boolean),
  }));
  async function pick(kind, opts) {
    const o = opts || {};
    const r = await post(`/api/native/pick-${kind}`, JSON.stringify({ title: o.title || (kind === 'open' ? 'Open' : 'Save As'), suggestedName: o.suggestedName || '', filters: filtersOf(o.types), multiple: !!o.multiple }), 'application/json');
    if (r.status === 204) throw abortError();
    if (!r.ok) throw new Error('The file dialog could not be shown.');
    const j = await r.json();
    return (j.files || [j]).map((f) => new NativeFileHandle(f.id, f.name, f.token));
  }
  // The system's own Open and Save windows on Windows and macOS (WKWebView has no File System Access
  // API, and with the shell's own dialogs the backup file can go beside the drawing on both).
  const polyfilled = true;
  window.showOpenFilePicker = async (opts) => pick('open', opts);
  window.showSaveFilePicker = async (opts) => (await pick('save', opts))[0];
  /** A file from the recent list (only files picked in a dialog before have a token). */
  api.reopen = async (token) => {
    const r = await window.fetch(`/api/native/reopen?token=${encodeURIComponent(token)}`);
    if (!r.ok) return null;
    const j = await r.json();
    return new NativeFileHandle(j.id, j.name, j.token);
  };
  // automatic saves: files in the app's data folder (web/recovery.js)
  api.autosave = {
    list: async () => { const r = await window.fetch('/api/native/autosave-list'); if (!r.ok) throw new Error('the automatic saves could not be listed'); return r.json(); },
    get: async (key) => { const r = await window.fetch(`/api/native/autosave?key=${encodeURIComponent(key)}`); return r.ok ? r.text() : null; },
    put: async (key, meta, text) => {
      const r = await post(`/api/native/autosave?key=${encodeURIComponent(key)}&meta=${encodeURIComponent(JSON.stringify(meta))}`, text, 'application/json');
      if (!r.ok) { let m = ''; try { m = (await r.json()).error || ''; } catch { /* */ } throw new Error(m || `the file could not be written (${r.status})`); }
    },
    del: async (key) => { await window.fetch(`/api/native/autosave?key=${encodeURIComponent(key)}`, { method: 'DELETE' }); },
  };

  // ---------------------------------------------------------------- links, About, downloads, printing
  function showAbout() {
    let ov = document.getElementById('nativeAbout');
    if (!ov) {
      ov = document.createElement('div');
      ov.id = 'nativeAbout';
      ov.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center';
      const card = document.createElement('div');
      card.style.cssText = 'width:min(920px,92vw);height:86vh;background:#fff;border-radius:6px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 8px 32px rgba(0,0,0,.4)';
      const bar = document.createElement('div');
      bar.style.cssText = 'display:flex;justify-content:flex-end;padding:4px;background:#e8e8e8';
      const x = document.createElement('button');
      x.textContent = 'Close'; x.style.cssText = 'padding:3px 14px';
      const fr = document.createElement('iframe');
      fr.src = '/about'; fr.style.cssText = 'flex:1;border:0;width:100%';
      bar.appendChild(x); card.appendChild(bar); card.appendChild(fr); ov.appendChild(card);
      const close = () => ov.remove();
      x.onclick = close;
      ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
      ov.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
    }
    document.body.appendChild(ov);
    const b = ov.querySelector('button'); if (b) b.focus();
  }
  const openExternal = (href) => { post(`/api/native/open-url?u=${encodeURIComponent(href)}`).catch(() => {}); };
  function printWindow() {
    let html = '';
    const doc = { open() { html = ''; }, write(...s) { html += s.join(''); }, writeln(...s) { html += `${s.join('')}\n`; }, close() {} };
    return { document: doc, focus() {}, close() {}, print() { post('/api/native/print', html, 'text/html; charset=utf-8').catch(() => {}); } };
  }
  window.open = function (url, target, features) { // eslint-disable-line no-unused-vars
    const u = url == null ? '' : String(url);
    if (u === '' || u === 'about:blank') return printWindow();
    let abs = null; try { abs = new URL(u, location.href); } catch { return null; }
    if (abs.origin === location.origin || abs.protocol === location.protocol) { if (abs.pathname === '/about') showAbout(); return null; }
    if (/^(https?|mailto):$/.test(abs.protocol)) openExternal(abs.href);
    return null;
  };
  async function download(a) {
    try {
      const b = await (await realFetch(a.href)).blob();
      const name = a.getAttribute('download') || 'download';
      const r = await post(`/api/native/download?name=${encodeURIComponent(name)}`, b);
      if (r.ok) { const j = await r.json(); console.info(`2DCAD: saved ${j.path}`); }
    } catch (e) { console.error('2DCAD: download failed', e); }
  }
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0) return;
    const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    const href = a.getAttribute('href') || '';
    if (a.hasAttribute('download') && /^(blob|data):/i.test(a.href)) { if (polyfilled) { e.preventDefault(); download(a); } return; }
    let abs = null; try { abs = new URL(href, location.href); } catch { return; }
    if (abs.origin === location.origin || abs.protocol === location.protocol) {
      if (abs.pathname === '/about') { e.preventDefault(); showAbout(); } else if (a.target === '_blank') e.preventDefault();
      return;
    }
    if (/^(https?|mailto):$/.test(abs.protocol)) { e.preventDefault(); openExternal(abs.href); }
  });

  // ---------------------------------------------------------------- mouse and keyboard
  const TEXT_INPUT = /^(text|search|url|tel|email|password|number|)$/i;
  const editable = (t) => !!t && (t.isContentEditable || t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && TEXT_INPUT.test(t.type || '')));
  // the web view's own right-click menu shows only in text boxes (Cut / Copy / Paste)
  window.addEventListener('contextmenu', (e) => { if (!e.defaultPrevented && !editable(e.target)) e.preventDefault(); });

  if (isMac) {
    // Ctrl+click is a click with Ctrl held, as on Windows, not a right-click
    let ctrlLeftAt = 0;
    const down = (e) => { if (e.button === 0 && e.ctrlKey && !e.metaKey) ctrlLeftAt = Date.now(); };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('mousedown', down, true);
    window.addEventListener('contextmenu', (e) => {
      if (e.ctrlKey && Date.now() - ctrlLeftAt < 1000) { ctrlLeftAt = 0; e.preventDefault(); e.stopImmediatePropagation(); }
    }, true);

    // text boxes: Ctrl (and Cmd) + C/X/V/A/Z/Y as on Windows; 2DCAD's own shortcuts run first
    const EDIT = { c: 'copy', x: 'cut', v: 'paste', a: 'selectAll', z: 'undo', y: 'redo' };
    window.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || e.altKey || !editable(e.target)) return;
      const k = String(e.key || '').toLowerCase();
      if (e.ctrlKey !== e.metaKey) {
        const op = k === 'z' && e.shiftKey ? 'redo' : EDIT[k];
        if (op && (!e.shiftKey || k === 'z')) { e.preventDefault(); post(`/api/native/edit?op=${op}`).catch(() => {}); }
        return;
      }
      // Home / End move to the start / end of the line, as on Windows (macOS scrolls instead)
      if ((k === 'home' || k === 'end') && !e.metaKey && !e.ctrlKey) {
        const t = e.target;
        if (typeof t.selectionStart !== 'number') return;
        const v = String(t.value || ''), s = t.selectionStart, en = t.selectionEnd;
        const caret = t.selectionDirection === 'backward' ? s : en;
        const to = k === 'home' ? v.lastIndexOf('\n', caret - 1) + 1 : (v.indexOf('\n', caret) < 0 ? v.length : v.indexOf('\n', caret));
        e.preventDefault();
        if (e.shiftKey) { const anchor = t.selectionDirection === 'backward' ? en : s; t.setSelectionRange(Math.min(anchor, to), Math.max(anchor, to), to < anchor ? 'backward' : 'forward'); } else t.setSelectionRange(to, to);
      }
    });
  }
}());
