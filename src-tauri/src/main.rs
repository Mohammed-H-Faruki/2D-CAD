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

fn respond(app: &tauri::AppHandle, request: http::Request<Vec<u8>>) -> http::Response<Vec<u8>> {
    let (parts, body) = request.into_parts();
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
    let mut b = http::Response::builder()
        .status(resp.status)
        .header("Access-Control-Allow-Origin", "*")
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
            #[allow(unused_mut)]
            let mut w = WebviewWindowBuilder::new(app, "main", WebviewUrl::CustomProtocol(url))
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
