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
    /// Files the user picked in a native dialog in any session (recent files), by a random token
    /// kept in the UI's recent list. Loaded from recent-files.json in the app data folder.
    recent: Mutex<Option<HashMap<String, PathBuf>>>,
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
    /// The file's recent-files token (made the first time the user picks it), kept on disk.
    fn token_for<R: Runtime>(&self, app: &AppHandle<R>, p: &std::path::Path) -> String {
        let mut g = self.recent.lock().unwrap();
        let map = g.get_or_insert_with(|| load_recent(app));
        if let Some((t, _)) = map.iter().find(|(_, q)| q.as_path() == p) {
            return t.clone();
        }
        let t = random_token();
        map.insert(t.clone(), p.to_path_buf());
        if map.len() > 200 {
            // keep the file small: drop entries whose file is gone
            map.retain(|_, q| q.exists());
        }
        save_recent(app, map);
        t
    }
    fn reopen<R: Runtime>(&self, app: &AppHandle<R>, token: &str) -> Option<PathBuf> {
        let mut g = self.recent.lock().unwrap();
        let map = g.get_or_insert_with(|| load_recent(app));
        map.get(token).cloned()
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
    #[serde(default)]
    multiple: bool,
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

/// 128 random bits as hex. RandomState is seeded from the system's random source.
pub fn random_token() -> String {
    use std::hash::{BuildHasher, Hasher};
    static N: AtomicU64 = AtomicU64::new(0);
    let mut out = String::new();
    for _ in 0..2 {
        let mut h = std::collections::hash_map::RandomState::new().build_hasher();
        h.write_u64(N.fetch_add(1, Ordering::Relaxed));
        h.write_u128(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0));
        out.push_str(&format!("{:016x}", h.finish()));
    }
    out
}

fn data_dir<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    let d = app.path().app_local_data_dir().ok()?;
    std::fs::create_dir_all(&d).ok()?;
    Some(d)
}

fn load_recent<R: Runtime>(app: &AppHandle<R>) -> HashMap<String, PathBuf> {
    let Some(d) = data_dir(app) else { return HashMap::new() };
    std::fs::read(d.join("recent-files.json"))
        .ok()
        .and_then(|b| serde_json::from_slice::<HashMap<String, PathBuf>>(&b).ok())
        .unwrap_or_default()
}

fn save_recent<R: Runtime>(app: &AppHandle<R>, map: &HashMap<String, PathBuf>) {
    if let Some(d) = data_dir(app) {
        if let Ok(b) = serde_json::to_vec(map) {
            let _ = write_atomic(&d.join("recent-files.json"), &b);
        }
    }
}

/// Writes next to the file, then renames over it, so a failed write never leaves half a file.
fn write_atomic(p: &std::path::Path, bytes: &[u8]) -> std::io::Result<()> {
    let tmp = p.with_file_name(format!(".{}.2dcad-part", file_name(p)));
    let res = std::fs::write(&tmp, bytes).and_then(|_| {
        if let Ok(f) = std::fs::File::open(&tmp) {
            let _ = f.sync_all();
        }
        std::fs::rename(&tmp, p)
    });
    if res.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    res
}

/// The backup AutoCAD makes before a save replaces a drawing: plan.dwg -> plan.bak
/// (plan.2dcad -> plan.2dcad.bak, plan.dxf -> plan.dxf.bak, so two drawings never share one).
pub fn bak_path(p: &std::path::Path) -> PathBuf {
    let name = file_name(p);
    if name.to_ascii_lowercase().ends_with(".dwg") {
        p.with_extension("bak")
    } else {
        p.with_file_name(format!("{name}.bak"))
    }
}

const IMAGE_EXTS: &[&str] = &["png", "jpg", "jpeg", "gif", "bmp", "tif", "tiff", "webp"];
const IMAGE_MAX: u64 = 64 << 20;

fn image_ext_ok(p: &std::path::Path) -> bool {
    p.extension().and_then(|e| e.to_str()).map(|e| IMAGE_EXTS.contains(&e.to_ascii_lowercase().as_str())).unwrap_or(false)
}

/// Where the picture a drawing names is: the path as given (relative to the drawing's folder, or
/// absolute), else a file of the same name in the drawing's folder (drawings are often moved
/// with their pictures). Only picture files, and not larger than IMAGE_MAX.
pub fn resolve_image(drawing: &std::path::Path, given: &str) -> Option<PathBuf> {
    let given = given.trim();
    if given.is_empty() || given.len() > 1024 || given.contains('\0') {
        return None;
    }
    let dir = drawing.parent()?;
    // either slash separates folders, whichever system wrote the drawing
    let parts: Vec<&str> = given.split(|c| c == '/' || c == '\\').filter(|s| !s.is_empty()).collect();
    let base = *parts.last()?;
    let mut tries = Vec::new();
    let as_given = PathBuf::from(given.replace('\\', std::path::MAIN_SEPARATOR_STR).replace('/', std::path::MAIN_SEPARATOR_STR));
    if as_given.is_absolute() {
        tries.push(as_given);
    } else {
        let mut p = dir.to_path_buf();
        for s in &parts {
            if *s != "." {
                p.push(s);
            }
        }
        tries.push(p);
    }
    tries.push(dir.join(base));
    tries.into_iter().find(|p| image_ext_ok(p) && std::fs::metadata(p).map(|m| m.is_file() && m.len() <= IMAGE_MAX).unwrap_or(false))
}

/// Puts a picture next to a drawing being saved and returns the name the drawing should use.
/// When the drawing is saved in the folder it was opened from and its picture is still there,
/// the original name is kept and nothing is written. A file that is already there is never
/// replaced: the same bytes reuse it, other bytes get a new name (photo-2.png, ...).
pub fn place_image(drawing: &std::path::Path, name: &str, bytes: &[u8], from: Option<(&std::path::Path, &str)>) -> Result<String, String> {
    let dir = drawing.parent().ok_or("no folder")?;
    if let Some((src, file)) = from {
        if !file.is_empty() {
            if let (Some(orig), Some(sd)) = (resolve_image(src, file), src.parent()) {
                let same = std::fs::canonicalize(sd).ok().zip(std::fs::canonicalize(dir).ok()).map(|(a, b)| a == b).unwrap_or(false);
                if same && std::fs::read(&orig).map(|b| b == bytes).unwrap_or(false) {
                    return Ok(file.to_string());
                }
            }
        }
    }
    if bytes.is_empty() || bytes.len() as u64 > IMAGE_MAX {
        return Err("The picture is empty or too large.".into());
    }
    let base: String = name.rsplit(|c| c == '/' || c == '\\').next().unwrap_or("").chars().filter(|c| !"/\\:*?\"<>|".contains(*c) && !c.is_control()).collect();
    let base = base.trim().trim_start_matches('.').to_string();
    let p0 = PathBuf::from(if base.is_empty() { "image.png".to_string() } else { base });
    if !image_ext_ok(&p0) {
        return Err("Pictures are saved as PNG, JPEG, GIF, BMP, TIFF or WebP files.".into());
    }
    let stem = p0.file_stem().and_then(|s| s.to_str()).unwrap_or("image").to_string();
    let ext = p0.extension().and_then(|s| s.to_str()).unwrap_or("png").to_string();
    for i in 1..1000 {
        let n = if i == 1 { format!("{stem}.{ext}") } else { format!("{stem}-{i}.{ext}") };
        let p = dir.join(&n);
        match std::fs::read(&p) {
            Ok(b) if b == bytes => return Ok(n),
            Ok(_) => continue,
            Err(_) if p.exists() => continue,
            Err(_) => return write_atomic(&p, bytes).map(|_| n).map_err(|e| e.to_string()),
        }
    }
    Err("No free file name for the picture.".into())
}

/// An automatic-save key from the UI: letters, digits and dashes only.
fn auto_key(req: &Req) -> Option<String> {
    let k = req.query_get("key")?;
    (!k.is_empty() && k.len() <= 64 && k.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')).then_some(k)
}

fn autosave_dir<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    let d = data_dir(app)?.join("autosave");
    std::fs::create_dir_all(&d).ok()?;
    Some(d)
}

/// Settings a 0.21 (Go shell) window left for this one: <config folder>/2DCAD/legacy-settings.json.
fn legacy_settings<R: Runtime>(app: &AppHandle<R>) -> Option<(PathBuf, serde_json::Value)> {
    let p = app.path().config_dir().ok()?.join("2DCAD").join("legacy-settings.json");
    let v: serde_json::Value = serde_json::from_slice(&std::fs::read(&p).ok()?).ok()?;
    v.is_object().then_some((p, v))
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
            let legacy = legacy_settings(app).map(|(_, v)| v).unwrap_or(serde_json::Value::Null);
            json_resp(200, &json!({ "os": std::env::consts::OS, "version": crate::VERSION, "legacySettings": legacy }))
        }
        "legacy-done" => {
            // the settings were moved over once: keep the file, renamed, so it isn't offered again
            if let Some((p, _)) = legacy_settings(app) {
                let _ = std::fs::rename(&p, p.with_extension("imported"));
            }
            Resp::empty(204)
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
            let picked: Vec<PathBuf> = if op == "pick-open" && pr.multiple {
                d.blocking_pick_files().unwrap_or_default().into_iter().filter_map(|p| p.into_path().ok()).collect()
            } else if op == "pick-open" {
                d.blocking_pick_file().and_then(|p| p.into_path().ok()).into_iter().collect()
            } else {
                if !pr.suggested_name.is_empty() {
                    d = d.set_file_name(pr.suggested_name);
                }
                d.blocking_save_file().and_then(|p| p.into_path().ok()).into_iter().collect()
            };
            if picked.is_empty() {
                return Resp::empty(204); // cancelled
            }
            let files: Vec<serde_json::Value> = picked
                .into_iter()
                .map(|p| {
                    let name = file_name(&p);
                    let token = st.token_for(app, &p);
                    let id = st.remember(p);
                    json!({ "id": id, "name": name, "token": token })
                })
                .collect();
            let mut v = files[0].clone();
            v["files"] = json!(files);
            json_resp(200, &v)
        }
        "reopen" => {
            // a recent file: only files the user once picked in a dialog have a token
            let token = req.query_get("token").unwrap_or_default();
            match st.reopen(app, &token) {
                Some(p) if p.is_file() => {
                    let name = file_name(&p);
                    let id = st.remember(p);
                    json_resp(200, &json!({ "id": id, "name": name, "token": token }))
                }
                Some(_) => json_resp(404, &json!({ "error": "The file is no longer there." })),
                None => json_resp(404, &json!({ "error": "unknown file" })),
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
            // ISAVEBAK: the file as it was goes to plan.bak first (a copy, so the original stays
            // in place until the new one is complete)
            let mut bak = String::new();
            if req.query_get("bak").as_deref() == Some("1") && p.is_file() {
                let b = bak_path(&p);
                match std::fs::copy(&p, &b) {
                    Ok(_) => bak = file_name(&b),
                    Err(e) => return json_resp(500, &json!({ "error": format!("The backup file could not be made: {e}") })),
                }
            }
            // write next to it, then replace, so a failed write never leaves half a drawing
            let res = write_atomic(&p, &req.body).or_else(|_| std::fs::write(&p, &req.body));
            match res {
                Ok(()) => json_resp(200, &json!({ "bak": bak })),
                Err(e) => json_resp(500, &json!({ "error": e.to_string() })),
            }
        }
        "image-in" => {
            // a picture a drawing refers to (IMAGEDEF file name): looked up next to the drawing
            let Some(dwg) = st.path(req) else { return bad("unknown file") };
            let given = req.query_get("path").unwrap_or_default();
            match resolve_image(&dwg, &given) {
                Some(p) => match std::fs::read(&p) {
                    Ok(b) => Resp::new(200, "application/octet-stream", b),
                    Err(e) => json_resp(500, &json!({ "error": e.to_string() })),
                },
                None => json_resp(404, &json!({ "error": "The picture file was not found next to the drawing." })),
            }
        }
        "image-out" => {
            // a picture saved with a drawing: written next to it (never over another file)
            if req.method != "POST" {
                return bad("use POST");
            }
            let Some(dwg) = st.path(req) else { return bad("unknown file") };
            let from = req.query_get("from").and_then(|v| v.parse::<u64>().ok()).and_then(|id| st.files.lock().unwrap().get(&id).cloned());
            let file = req.query_get("file").unwrap_or_default();
            let name = req.query_get("name").unwrap_or_default();
            match place_image(&dwg, &name, &req.body, from.as_deref().map(|f| (f, file.as_str()))) {
                Ok(n) => json_resp(200, &json!({ "file": n })),
                Err(e) => json_resp(400, &json!({ "error": e })),
            }
        }
        "autosave-list" => {
            // the automatic saves left from earlier sessions (and this one), without the drawings
            let Some(d) = autosave_dir(app) else { return json_resp(200, &json!([])) };
            let mut out = Vec::new();
            for e in std::fs::read_dir(&d).into_iter().flatten().flatten() {
                let p = e.path();
                let n = file_name(&p);
                let Some(key) = n.strip_suffix(".meta.json") else { continue };
                if let Ok(m) = std::fs::read(&p).map(|b| serde_json::from_slice::<serde_json::Value>(&b).unwrap_or_default()) {
                    if d.join(format!("{key}.json")).is_file() {
                        out.push(json!({ "key": key, "meta": m }));
                    }
                }
            }
            json_resp(200, &json!(out))
        }
        "autosave" => {
            let Some(key) = auto_key(req) else { return bad("bad key") };
            let Some(d) = autosave_dir(app) else { return json_resp(500, &json!({ "error": "no app data folder" })) };
            let (doc, meta) = (d.join(format!("{key}.json")), d.join(format!("{key}.meta.json")));
            match req.method.as_str() {
                "GET" => match std::fs::read(&doc) {
                    Ok(b) => Resp::new(200, "application/json", b),
                    Err(_) => Resp::text(404, "none"),
                },
                "DELETE" => {
                    let _ = std::fs::remove_file(&meta);
                    let _ = std::fs::remove_file(&doc);
                    Resp::empty(204)
                }
                "POST" | "PUT" => {
                    // the body is the drawing; the meta query value says whose it is (name, time)
                    let m = req.query_get("meta").unwrap_or_else(|| "{}".into());
                    let m: serde_json::Value = serde_json::from_str(&m).unwrap_or_default();
                    match write_atomic(&doc, &req.body).and_then(|_| write_atomic(&meta, m.to_string().as_bytes())) {
                        Ok(()) => json_resp(200, &json!({ "bytes": req.body.len() })),
                        Err(e) => json_resp(500, &json!({ "error": e.to_string() })),
                    }
                }
                _ => bad("use GET, POST or DELETE"),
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
        // the print page shows the app's own address only
        .on_navigation(|u| u.as_str().starts_with(&crate::origin()))
        .on_page_load(|w, p| {
            if matches!(p.event(), tauri::webview::PageLoadEvent::Finished) {
                let _ = w.print();
            }
        })
        .build();
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pictures_next_to_the_drawing() {
        let d = std::env::temp_dir().join(format!("2dcad-img-{}", random_token()));
        std::fs::create_dir_all(d.join("img")).unwrap();
        let dwg = d.join("plan.dwg");
        std::fs::write(&dwg, b"x").unwrap();
        std::fs::write(d.join("img").join("a.png"), b"PNG1").unwrap();
        std::fs::write(d.join("notes.txt"), b"secret").unwrap();
        assert_eq!(resolve_image(&dwg, "img\\a.png"), Some(d.join("img").join("a.png")));
        assert_eq!(resolve_image(&dwg, "C:/elsewhere/img/a.png").is_some(), false); // not there, and no a.png beside it
        std::fs::write(d.join("a.png"), b"PNG1").unwrap();
        assert_eq!(resolve_image(&dwg, "Z:/old/a.png"), Some(d.join("a.png")));
        assert_eq!(resolve_image(&dwg, "notes.txt"), None); // only pictures
        assert_eq!(place_image(&dwg, "a.png", b"PNG1", None).unwrap(), "a.png"); // same bytes: reused
        assert_eq!(place_image(&dwg, "a.png", b"PNG2", None).unwrap(), "a-2.png"); // never over another file
        assert_eq!(std::fs::read(d.join("a.png")).unwrap(), b"PNG1");
        assert_eq!(place_image(&dwg, "img/a.png", b"PNG1", Some((&dwg, "img/a.png"))).unwrap(), "img/a.png"); // same folder: kept
        assert!(place_image(&dwg, "../x.txt", b"z", None).is_err());
        let _ = std::fs::remove_dir_all(&d);
    }
}
