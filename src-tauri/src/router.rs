// 2DCAD - the paths the web UI asks for: its own files, /api/* and /about.
// Copyright (C) 2026 the 2DCAD authors. Licensed under the GNU GPL v3 or later; see LICENSE.
//
// The same router answers the app window (through the twodcad:// custom protocol) and the
// headless `--serve` mode the tests use (plain HTTP on 127.0.0.1).

use crate::{dwg, VERSION};
use std::borrow::Cow;

pub struct Req {
    pub method: String,
    pub path: String,
    pub query: String,
    pub body: Vec<u8>,
}

impl Req {
    /// The first value of a query parameter, percent-decoded.
    pub fn query_get(&self, key: &str) -> Option<String> {
        self.query.split('&').find_map(|kv| {
            let (k, v) = kv.split_once('=').unwrap_or((kv, ""));
            (decode(k) == key).then(|| decode(v))
        })
    }
}

pub fn decode(s: &str) -> String {
    let s = s.replace('+', " ");
    percent_encoding::percent_decode_str(&s).decode_utf8_lossy().into_owned()
}

pub struct Resp {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

impl Resp {
    pub fn new(status: u16, content_type: &str, body: Vec<u8>) -> Self {
        let mut r = Resp { status, headers: Vec::new(), body };
        if !content_type.is_empty() {
            r.header("Content-Type", content_type);
        }
        r
    }
    pub fn empty(status: u16) -> Self {
        Resp::new(status, "", Vec::new())
    }
    pub fn text(status: u16, s: &str) -> Self {
        Resp::new(status, "text/plain; charset=utf-8", s.as_bytes().to_vec())
    }
    pub fn header(&mut self, k: &str, v: &str) {
        self.headers.push((k.to_string(), v.to_string()));
    }
}

pub fn json_resp(status: u16, v: &serde_json::Value) -> Resp {
    Resp::new(status, "application/json", v.to_string().into_bytes())
}

/// Looks up one of the bundled web UI files by its path ("index.html", "lisp/cad.js").
pub type AssetFn<'a> = &'a (dyn Fn(&str) -> Option<Cow<'static, [u8]>> + Sync);

pub fn handle(req: &Req, assets: AssetFn) -> Resp {
    let mut r = route(req, assets);
    r.header("Cache-Control", "no-store");
    r
}

fn route(req: &Req, assets: AssetFn) -> Resp {
    match req.path.as_str() {
        // the Go shell quit when the pings stopped; here closing the window ends the app
        "/api/ping" => Resp::empty(204),
        "/api/version" => json_resp(
            200,
            &serde_json::json!({ "name": "2DCAD", "version": VERSION, "license": "GPL-3.0-or-later", "shell": "tauri" }),
        ),
        "/api/dwg/status" => dwg::status(),
        "/api/dwg/open" => dwg::open(req),
        "/api/dwg/save" => dwg::save(req),
        "/about" => about(),
        p if p.starts_with("/api/") => Resp::text(404, "404 page not found"),
        p => static_file(req, p, assets),
    }
}

fn static_file(req: &Req, path: &str, assets: AssetFn) -> Resp {
    if req.method != "GET" && req.method != "HEAD" {
        return Resp::text(405, "Method Not Allowed");
    }
    let mut p = decode(path).trim_start_matches('/').to_string();
    if p.is_empty() || p.ends_with('/') {
        p.push_str("index.html");
    }
    if p.split('/').any(|seg| seg == ".." || seg.contains('\\')) {
        return Resp::text(400, "bad path");
    }
    match assets(&p) {
        Some(b) => Resp::new(200, mime(&p), if req.method == "HEAD" { Vec::new() } else { b.into_owned() }),
        None => Resp::text(404, "404 page not found"),
    }
}

pub fn mime(p: &str) -> &'static str {
    let ext = p.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    match ext.as_str() {
        "html" | "htm" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "json" => "application/json",
        "woff2" => "font/woff2",
        "lsp" | "txt" | "md" => "text/plain; charset=utf-8",
        "wasm" => "application/wasm",
        _ => "application/octet-stream",
    }
}

const LICENSE: &str = include_str!("../../embedded/LICENSE.txt");
const NOTICE: &str = include_str!("../../embedded/NOTICE.md");

fn esc(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&#34;").replace('\'', "&#39;")
}

fn about() -> Resp {
    let html = format!(
        r#"<!doctype html><meta charset="utf-8"><title>About 2DCAD</title>
<style>body{{font:14px system-ui,sans-serif;margin:24px;max-width:900px}}pre{{white-space:pre-wrap;background:#f4f4f4;padding:12px}}</style>
<h1>2DCAD {}</h1><p>Free software under the GNU General Public License v3 or later. DWG support uses GNU LibreDWG.</p>
<h2>Notices</h2><pre>{}</pre><h2>Licence</h2><pre>{}</pre>"#,
        VERSION,
        esc(NOTICE),
        esc(LICENSE)
    );
    Resp::new(200, "text/html; charset=utf-8", html.into_bytes())
}
