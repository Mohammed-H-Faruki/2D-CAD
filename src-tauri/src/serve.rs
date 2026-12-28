// 2DCAD - headless mode for tests and scripting: `2DCAD --serve [--port N]` answers the same
// paths as the app window over plain HTTP on 127.0.0.1 and opens no window.
// Copyright (C) 2026 the 2DCAD authors. Licensed under the GNU GPL v3 or later; see LICENSE.

use crate::router::{self, AssetFn, Req};
use std::io::Read;

pub fn run(port: u16, assets: AssetFn) {
    let server = match tiny_http::Server::http(("127.0.0.1", port)) {
        Ok(s) => s,
        Err(e) => {
            eprintln!("2DCAD: cannot listen on 127.0.0.1:{port}: {e}");
            std::process::exit(1);
        }
    };
    let addr = server.server_addr().to_ip().map(|a| a.to_string()).unwrap_or_default();
    // the tests read this line to find the port
    eprintln!("2DCAD {} running at http://{}/", crate::VERSION, addr);
    std::thread::scope(|s| {
        for mut rq in server.incoming_requests() {
            s.spawn(move || {
                let (path, query) = match rq.url().split_once('?') {
                    Some((p, q)) => (p.to_string(), q.to_string()),
                    None => (rq.url().to_string(), String::new()),
                };
                let method = rq.method().as_str().to_ascii_uppercase();
                let too_big = rq.body_length().is_some_and(|n| n > crate::dwg::MAX_BYTES);
                let mut body = Vec::new();
                if !too_big {
                    let _ = rq.as_reader().take(crate::dwg::MAX_BYTES as u64 + 1).read_to_end(&mut body);
                }
                let resp = if too_big && path.starts_with("/api/dwg/") && method == "POST" {
                    let mut r = router::json_resp(413, &serde_json::json!({ "code": "too_large", "error": "The file is larger than 200 MB." }));
                    r.header("Cache-Control", "no-store");
                    r
                } else {
                    router::handle(&Req { method, path, query, body }, assets)
                };
                let mut out = tiny_http::Response::from_data(resp.body).with_status_code(resp.status);
                for (k, v) in resp.headers {
                    if let Ok(h) = tiny_http::Header::from_bytes(k.as_bytes(), v.as_bytes()) {
                        out.add_header(h);
                    }
                }
                let _ = rq.respond(out);
            });
        }
    });
}
