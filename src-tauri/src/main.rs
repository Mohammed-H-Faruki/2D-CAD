// 2DCAD: a 2D drafting app. This is the desktop shell (Tauri 2): one window that shows the web
// UI in web/ through the twodcad:// protocol, which also answers the UI's /api/* calls (DWG
// through GNU LibreDWG, native dialogs) and /about. `2DCAD --serve [--port N]` answers the same
// paths over HTTP on 127.0.0.1 without a window (for tests).
//
// Copyright (C) 2026 the 2DCAD authors.
// This program is free software: you can redistribute it and/or modify it under the terms of
// the GNU General Public License as published by the Free Software Foundation, either version 3
// of the License, or (at your option) any later version. It comes WITHOUT ANY WARRANTY; see the
// LICENSE file for details. DWG support uses GNU LibreDWG (GPLv3+); see NOTICE.md.
#![cfg_attr(all(not(debug_assertions), windows), windows_subsystem = "windows")]

mod dwg;
#[cfg(windows)]
mod embedded;
#[cfg(target_os = "macos")]
mod macos;
mod native;
mod router;
mod serve;

use router::Req;
use std::borrow::Cow;
use std::collections::HashSet;
use std::sync::atomic::Ordering;
use tauri::http;
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");
const SCHEME: &str = "twodcad";

/// The address the window loads: WebView2 serves custom protocols as http://<scheme>.localhost,
/// WKWebView and WebKitGTK as <scheme>://localhost.
pub fn origin() -> String {
    if cfg!(windows) {
        format!("http://{SCHEME}.localhost/")
    } else {
        format!("{SCHEME}://localhost/")
    }
}

/// Names of the bundled web UI files ("/index.html", ...), so a missing file answers 404
/// instead of Tauri's fall-back to index.html.
struct AssetNames(HashSet<String>);

/// Only the app's own pages may use /api/*: a request must come from the app's address (no
/// Origin, or the app's own) and carry the X-2DCAD-App header that web/native.js adds to the
/// app's own requests. A page from anywhere else can't add that header without the CORS
/// pre-check, which this protocol never grants. The window also never shows another site.
pub fn api_allowed(method: &str, path: &str, headers: &http::HeaderMap) -> bool {
    if !path.starts_with("/api/") {
        return true;
    }
    // the print window's page is loaded as a page (no header); it is used once and holds no data of the user's files
    if path == "/api/native/printdoc" && method == "GET" {
        return true;
    }
    let own = origin();
    let own = own.trim_end_matches('/');
    let h = |k: &str| headers.get(k).and_then(|v| v.to_str().ok()).unwrap_or("");
    let origin_ok = match h("origin") {
        "" => true,
        o => o == own,
    };
    let referer_ok = match h("referer") {
        "" => true,
        r => r == own || r.starts_with(&format!("{own}/")),
    };
    origin_ok && referer_ok && h("x-2dcad-app") == "1" && method != "OPTIONS"
}

/// Pages the main window may show: the app's own address only. Web links open in the browser.
fn navigation_allowed(app: &tauri::AppHandle, url: &tauri::Url) -> bool {
    let own = origin();
    let blob_own = format!("blob:{}", own.trim_end_matches('/'));
    if url.as_str().starts_with(own.as_str()) || url.as_str() == own.trim_end_matches('/') || url.scheme() == "about" || url.as_str().starts_with(&blob_own) {
        return true;
    }
    if matches!(url.scheme(), "http" | "https" | "mailto") {
        use tauri_plugin_opener::OpenerExt;
        let _ = app.opener().open_url(url.as_str(), None::<&str>);
    }
    false
}

fn respond(app: &tauri::AppHandle, request: http::Request<Vec<u8>>) -> http::Response<Vec<u8>> {
    let (parts, body) = request.into_parts();
    if !api_allowed(parts.method.as_str(), parts.uri.path(), &parts.headers) {
        return http::Response::builder()
            .status(403)
            .header("Content-Type", "text/plain; charset=utf-8")
            .header("Cache-Control", "no-store")
            .body(b"403 forbidden".to_vec())
            .unwrap_or_else(|_| http::Response::new(Vec::new()));
    }
    let req = Req {
        method: parts.method.as_str().to_ascii_uppercase(),
        path: parts.uri.path().to_string(),
        query: parts.uri.query().unwrap_or("").to_string(),
        body,
    };
    let resp = if req.path.starts_with("/api/native/") {
        let mut r = native::handle(app, &req);
        r.header("Cache-Control", "no-store");
        r
    } else {
        let names = app.state::<AssetNames>();
        let lookup = |p: &str| -> Option<Cow<'static, [u8]>> {
            if !names.0.contains(&format!("/{p}")) {
                return None;
            }
            app.asset_resolver().get(p.to_string()).map(|a| Cow::Owned(a.bytes))
        };
        router::handle(&req, &lookup)
    };
    let own = origin();
    let mut b = http::Response::builder()
        .status(resp.status)
        .header("Access-Control-Allow-Origin", own.trim_end_matches('/'))
        .header("Vary", "Origin")
        .header("X-Content-Type-Options", "nosniff")
        .header("Access-Control-Expose-Headers", "X-DWG-Version, X-DWG-Warnings, X-File-Modified");
    for (k, v) in &resp.headers {
        b = b.header(k.as_str(), v.as_str());
    }
    b.body(resp.body).unwrap_or_else(|_| http::Response::new(Vec::new()))
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let context = tauri::generate_context!();

    if args.iter().any(|a| a == "--serve") {
        let port = args
            .iter()
            .position(|a| a == "--port")
            .and_then(|i| args.get(i + 1))
            .and_then(|p| p.parse().ok())
            .unwrap_or(0);
        let assets = context.assets();
        let lookup = |p: &str| -> Option<Cow<'static, [u8]>> {
            assets.get(&p.into()).map(|c| Cow::Owned(c.into_owned()))
        };
        serve::run(port, &lookup);
        return;
    }

    #[allow(unused_mut)]
    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .manage(native::State::default())
        .register_asynchronous_uri_scheme_protocol(SCHEME, |ctx, request, responder| {
            // conversions and dialogs block: answer each request on its own thread
            let app = ctx.app_handle().clone();
            std::thread::spawn(move || responder.respond(respond(&app, request)));
        });

    #[cfg(target_os = "macos")]
    {
        use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
        // the one menu macOS needs; no File/Edit/View/Window/Help menus
        builder = builder
            .enable_macos_default_menu(false)
            .menu(|app| {
                let hide = PredefinedMenuItem::hide(app, Some("Hide 2DCAD"))?;
                let quit = MenuItem::with_id(app, "quit", "Quit 2DCAD", true, Some("CmdOrCtrl+Q"))?;
                let sub = Submenu::with_items(app, "2DCAD", true, &[&hide, &quit])?;
                Menu::with_items(app, &[&sub])
            })
            .on_menu_event(|app, ev| {
                if ev.id() == "quit" {
                    request_close(app);
                }
            });
    }

    builder
        .setup(|app| {
            let names: HashSet<String> = app.asset_resolver().iter().map(|(k, _)| k.into_owned()).collect();
            app.manage(AssetNames(names));
            let url = origin().parse().expect("app address");
            let nav = app.handle().clone();
            #[allow(unused_mut)]
            let mut w = WebviewWindowBuilder::new(app, "main", WebviewUrl::CustomProtocol(url))
                .on_navigation(move |u| navigation_allowed(&nav, u))
                .title("2DCAD")
                .inner_size(1400.0, 900.0)
                .min_inner_size(800.0, 560.0)
                .center()
                .resizable(true)
                // HTML drag and drop, so a drawing dropped on the window opens
                .disable_drag_drop_handler()
                .on_document_title_changed(|w, title| {
                    let _ = w.set_title(if title.trim().is_empty() { "2DCAD" } else { &title });
                });
            #[cfg(windows)]
            {
                // F5, Ctrl+R, Ctrl+P, Ctrl+F, F7... belong to 2DCAD, not to the browser engine
                w = w.browser_accelerator_keys(false);
            }
            w.build()?;
            #[cfg(target_os = "macos")]
            macos::apply_presentation();
            Ok(())
        })
        .on_window_event(|window, event| match event {
            WindowEvent::Focused(true) => {
                #[cfg(target_os = "macos")]
                macos::apply_presentation();
            }
            WindowEvent::CloseRequested { api, .. } if window.label() == "main" => {
                let app = window.app_handle();
                if app.state::<native::State>().alive.load(Ordering::SeqCst) {
                    // the UI asks about unsaved drawings, then calls /api/native/quit
                    api.prevent_close();
                    request_close(app);
                }
            }
            _ => {}
        })
        .run(context)
        .expect("error while running 2DCAD");
}

/// Asks the UI to close (it checks for unsaved drawings); quits at once if the UI isn't there.
fn request_close(app: &tauri::AppHandle) {
    let ui = app.state::<native::State>().alive.load(Ordering::SeqCst);
    match app.get_webview_window("main") {
        Some(w) if ui => {
            if w.eval("window.__twodcadNative && window.__twodcadNative.requestClose()").is_err() {
                app.exit(0);
            }
        }
        _ => app.exit(0),
    }
}

#[cfg(test)]
mod tests {
    use super::{api_allowed, origin};
    use tauri::http::{HeaderMap, HeaderValue};
    fn hm(pairs: &[(&'static str, &str)]) -> HeaderMap {
        let mut m = HeaderMap::new();
        for (k, v) in pairs {
            m.insert(*k, HeaderValue::from_str(v).unwrap());
        }
        m
    }
    #[test]
    fn only_the_app_reaches_the_api() {
        let own = origin();
        let own = own.trim_end_matches('/');
        assert!(api_allowed("GET", "/index.html", &hm(&[])));
        assert!(api_allowed("POST", "/api/native/write", &hm(&[("x-2dcad-app", "1"), ("origin", own)])));
        assert!(api_allowed("GET", "/api/native/read", &hm(&[("x-2dcad-app", "1"), ("referer", &format!("{own}/index.html"))])));
        assert!(!api_allowed("POST", "/api/native/write", &hm(&[])), "no header");
        assert!(!api_allowed("POST", "/api/dwg/open", &hm(&[("x-2dcad-app", "1"), ("origin", "https://evil.example")])));
        assert!(!api_allowed("GET", "/api/native/quit", &hm(&[("x-2dcad-app", "1"), ("referer", "https://evil.example/x")])));
        assert!(!api_allowed("OPTIONS", "/api/native/write", &hm(&[("x-2dcad-app", "1")])));
        assert!(api_allowed("GET", "/api/native/printdoc", &hm(&[])));
    }
}
