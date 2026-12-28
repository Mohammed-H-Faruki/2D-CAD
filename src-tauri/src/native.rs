// 2DCAD - /api/native/*: what the app window needs from the desktop that a web page can't do
// on every system: native Open/Save dialogs and file access where the webview has no File
// System Access API (WKWebView on macOS), alert/confirm/prompt on macOS, Ctrl-key editing in
// text boxes on macOS, printing, opening web links in the browser, and closing the app.
// web/native.js is the other half. Only the app window can reach these paths.
// Copyright (C) 2026 the 2DCAD authors. Licensed under the GNU GPL v3 or later; see LICENSE.

use crate::router::{json_resp, Req, Resp};
use serde::Deserialize;
use serde_json::json;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, Runtime, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_opener::OpenerExt;

#[derive(Default)]
pub struct State {
    /// Files the user picked in a native dialog this session: only these can be read or written.
    files: Mutex<HashMap<u64, PathBuf>>,
    prints: Mutex<HashMap<u64, String>>,
    next: AtomicU64,
    /// web/native.js is loaded: closing the window asks it first (unsaved drawings).
    pub alive: AtomicBool,
}

impl State {
    fn id(&self) -> u64 {
        self.next.fetch_add(1, Ordering::Relaxed) + 1
    }
    fn remember(&self, p: PathBuf) -> u64 {
        let id = self.id();
        self.files.lock().unwrap().insert(id, p);
        id
    }
    fn path(&self, req: &Req) -> Option<PathBuf> {
        let id: u64 = req.query_get("id")?.parse().ok()?;
        self.files.lock().unwrap().get(&id).cloned()
    }
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct Filter {
    #[serde(default)]
    name: String,
    #[serde(default)]
    extensions: Vec<String>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct PickReq {
    #[serde(default)]
    title: String,
    #[serde(default)]
    suggested_name: String,
    #[serde(default)]
    filters: Vec<Filter>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct DialogReq {
    #[serde(default)]
    kind: String,
    #[serde(default)]
    message: String,
    #[serde(default)]
    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
    value: String,
}

fn bad(msg: &str) -> Resp {
    json_resp(400, &json!({ "error": msg }))
}

fn file_name(p: &std::path::Path) -> String {
    p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
}

pub fn handle<R: Runtime>(app: &AppHandle<R>, req: &Req) -> Resp {
    let st = app.state::<State>();
    let op = req.path.trim_start_matches("/api/native/");
    match op {
        "hello" => {
            st.alive.store(true, Ordering::SeqCst);
            json_resp(200, &json!({ "os": std::env::consts::OS, "version": crate::VERSION }))
        }
        "pick-open" | "pick-save" => {
            let pr: PickReq = serde_json::from_slice(&req.body).unwrap_or_default();
            let mut d = app.dialog().file();
            if let Some(w) = app.get_webview_window("main") {
                d = d.set_parent(&w);
            }
            if !pr.title.is_empty() {
                d = d.set_title(pr.title);
            }
            for f in &pr.filters {
                let exts: Vec<&str> = f.extensions.iter().map(|e| e.trim_start_matches('.')).filter(|e| !e.is_empty()).collect();
                if !exts.is_empty() {
                    d = d.add_filter(if f.name.is_empty() { "Files" } else { &f.name }, &exts);
                }
            }
            let picked = if op == "pick-open" {
                d.blocking_pick_file()
            } else {
                if !pr.suggested_name.is_empty() {
                    d = d.set_file_name(pr.suggested_name);
                }
                d.blocking_save_file()
            };
            match picked.and_then(|p| p.into_path().ok()) {
                Some(p) => {
                    let name = file_name(&p);
                    let id = st.remember(p);
                    json_resp(200, &json!({ "id": id, "name": name }))
                }
                None => Resp::empty(204), // cancelled
            }
        }
        "read" => {
            let Some(p) = st.path(req) else { return bad("unknown file") };
            match std::fs::read(&p) {
                Ok(b) => {
                    let mut r = Resp::new(200, "application/octet-stream", b);
                    let modified = std::fs::metadata(&p)
                        .and_then(|m| m.modified())
                        .ok()
                        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                        .map(|d| d.as_millis())
                        .unwrap_or(0);
                    r.header("X-File-Modified", &modified.to_string());
                    r
                }
                Err(e) => json_resp(500, &json!({ "error": e.to_string() })),
            }
        }
        "write" => {
            if req.method != "POST" {
                return bad("use POST");
            }
            let Some(p) = st.path(req) else { return bad("unknown file") };
            // write next to it, then replace, so a failed write never leaves half a drawing
            let tmp = p.with_file_name(format!(".{}.2dcad-part", file_name(&p)));
            let res = std::fs::write(&tmp, &req.body).and_then(|_| std::fs::rename(&tmp, &p));
            match res {
                Ok(()) => Resp::empty(204),
                Err(_) => {
                    let _ = std::fs::remove_file(&tmp);
                    match std::fs::write(&p, &req.body) {
                        Ok(()) => Resp::empty(204),
                        Err(e) => json_resp(500, &json!({ "error": e.to_string() })),
                    }
                }
            }
        }
        "download" => {
            // a page "download" (a typed name with FILEDIA 0): goes to the Downloads folder
            let name = req.query_get("name").unwrap_or_default();
            let name: String = name.chars().filter(|c| !"/\\:*?\"<>|".contains(*c) && !c.is_control()).collect();
            let name = if name.trim().is_empty() { "download".to_string() } else { name.trim().to_string() };
            let Ok(dir) = app.path().download_dir() else { return json_resp(500, &json!({ "error": "no Downloads folder" })) };
            let (stem, ext) = match name.rsplit_once('.') {
                Some((s, e)) if !s.is_empty() => (s.to_string(), format!(".{e}")),
                _ => (name.clone(), String::new()),
            };
            let mut p = dir.join(&name);
            let mut i = 1;
            while p.exists() {
                p = dir.join(format!("{stem} ({i}){ext}"));
                i += 1;
            }
            match std::fs::write(&p, &req.body) {
                Ok(()) => json_resp(200, &json!({ "path": p.to_string_lossy(), "name": file_name(&p) })),
                Err(e) => json_resp(500, &json!({ "error": e.to_string() })),
            }
        }
        "dialog" => {
            let dr: DialogReq = serde_json::from_slice(&req.body).unwrap_or_default();
            dialog(app, dr)
        }
        "edit" => {
            #[cfg(target_os = "macos")]
            {
                let action = req.query_get("op").unwrap_or_default();
                let _ = app.run_on_main_thread(move || crate::macos::edit_action(&action));
            }
            Resp::empty(204)
        }
        "open-url" => {
            let u = req.query_get("u").unwrap_or_default();
            let lower = u.to_ascii_lowercase();
            if !(lower.starts_with("https://") || lower.starts_with("http://") || lower.starts_with("mailto:")) {
                return bad("only web and mail links open in the browser");
            }
            match app.opener().open_url(u, None::<&str>) {
                Ok(()) => Resp::empty(204),
                Err(e) => json_resp(500, &json!({ "error": e.to_string() })),
            }
        }
        "print" => {
            if req.method != "POST" {
                return bad("use POST");
            }
            let id = st.id();
            st.prints.lock().unwrap().insert(id, String::from_utf8_lossy(&req.body).into_owned());
            let app2 = app.clone();
            let _ = app.run_on_main_thread(move || open_print_window(&app2, id));
            Resp::empty(204)
        }
        "printdoc" => {
            let id: u64 = req.query_get("id").and_then(|s| s.parse().ok()).unwrap_or(0);
            match st.prints.lock().unwrap().remove(&id) {
                Some(html) => Resp::new(200, "text/html; charset=utf-8", html.into_bytes()),
                None => Resp::text(404, "gone"),
            }
        }
        "quit" => {
            app.exit(0);
            Resp::empty(204)
        }
        _ => Resp::text(404, "404 page not found"),
    }
}

/// alert / confirm / prompt for web/native.js on macOS, where WKWebView shows none of them.
fn dialog<R: Runtime>(app: &AppHandle<R>, dr: DialogReq) -> Resp {
    let (ok, value) = if dr.kind == "prompt" {
        let v = prompt(app, &dr);
        (v.is_some(), v)
    } else {
        let confirm = dr.kind == "confirm";
        let kind = if confirm { MessageDialogKind::Warning } else { MessageDialogKind::Info };
        let mut b = app.dialog().message(dr.message).title("2DCAD").kind(kind);
        if let Some(w) = app.get_webview_window("main") {
            b = b.parent(&w);
        }
        if confirm {
            b = b.buttons(MessageDialogButtons::OkCancel);
        }
        (b.blocking_show() || !confirm, None)
    };
    json_resp(200, &json!({ "ok": ok, "value": value }))
}

#[cfg(target_os = "macos")]
fn prompt<R: Runtime>(app: &AppHandle<R>, dr: &DialogReq) -> Option<String> {
    let (tx, rx) = std::sync::mpsc::channel();
    let (m, v) = (dr.message.clone(), dr.value.clone());
    app.run_on_main_thread(move || {
        let _ = tx.send(crate::macos::prompt(&m, &v));
    })
    .ok()?;
    rx.recv().ok().flatten()
}

/// Elsewhere the webview has its own prompt(); web/native.js only asks here on macOS.
#[cfg(not(target_os = "macos"))]
fn prompt<R: Runtime>(_app: &AppHandle<R>, _dr: &DialogReq) -> Option<String> {
    None
}

fn open_print_window<R: Runtime>(app: &AppHandle<R>, id: u64) {
    let url = format!("{}api/native/printdoc?id={id}", crate::origin());
    let Ok(u) = url.parse() else { return };
    let label = format!("print{id}");
    let _ = WebviewWindowBuilder::new(app, &label, WebviewUrl::CustomProtocol(u))
        .title("2DCAD - Print")
        .inner_size(900.0, 700.0)
        .on_page_load(|w, p| {
            if matches!(p.event(), tauri::webview::PageLoadEvent::Finished) {
                let _ = w.print();
            }
        })
        .build();
}
