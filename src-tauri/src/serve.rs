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
    let port = server.server_addr().to_ip().map(|a| a.port()).unwrap_or(0);
    // a request to /api/* needs this token (X-2DCAD-Token header, or the cookie that /?token=... sets),
    // so another web site open in a browser can't use the service
    let token = crate::native::random_token();
    // the tests read this line to find the port and the token
    eprintln!("2DCAD {} running at http://{}/ token {}", crate::VERSION, addr, token);
    let token = token.as_str();
    std::thread::scope(|s| {
        for mut rq in server.incoming_requests() {
            s.spawn(move || {
                let (path, query) = match rq.url().split_once('?') {
                    Some((p, q)) => (p.to_string(), q.to_string()),
                    None => (rq.url().to_string(), String::new()),
                };
                let method = rq.method().as_str().to_ascii_uppercase();
                let hdr = |k: &str| rq.headers().iter().find(|h| h.field.as_str().as_str().eq_ignore_ascii_case(k)).map(|h| h.value.as_str().to_string()).unwrap_or_default();
                let verdict = check(&hdr("Host"), &hdr("Origin"), &hdr("X-2DCAD-Token"), &hdr("Cookie"), &path, &query, port, token);
                if let Some((status, msg)) = verdict.deny {
                    let _ = rq.respond(tiny_http::Response::from_string(msg).with_status_code(status));
                    return;
                }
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
                if verdict.set_cookie {
                    if let Ok(h) = tiny_http::Header::from_bytes(&b"Set-Cookie"[..], format!("twodcad_token={token}; Path=/; HttpOnly; SameSite=Strict").as_bytes()) {
                        out.add_header(h);
                    }
                }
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

pub struct Verdict {
    pub deny: Option<(u16, &'static str)>,
    pub set_cookie: bool,
}

/// Who may use the headless service: only requests addressed to 127.0.0.1 / localhost on its
/// port (no DNS rebinding), from no web page or from its own address, and, for /api/*, with the
/// token printed at start (header or cookie).
#[allow(clippy::too_many_arguments)]
pub fn check(host: &str, origin: &str, tok_header: &str, cookie: &str, path: &str, query: &str, port: u16, token: &str) -> Verdict {
    let hosts = [format!("127.0.0.1:{port}"), format!("localhost:{port}")];
    if !hosts.iter().any(|h| h.eq_ignore_ascii_case(host)) {
        return Verdict { deny: Some((403, "403 wrong host")), set_cookie: false };
    }
    if !origin.is_empty() && !hosts.iter().any(|h| origin.eq_ignore_ascii_case(&format!("http://{h}"))) {
        return Verdict { deny: Some((403, "403 other web sites can't use 2DCAD")), set_cookie: false };
    }
    let cookie_tok = cookie.split(';').filter_map(|kv| kv.trim().strip_prefix("twodcad_token=")).next().unwrap_or("");
    let query_tok = query.split('&').filter_map(|kv| kv.strip_prefix("token=")).next().unwrap_or("");
    let ok = tok_header == token || cookie_tok == token;
    if path.starts_with("/api/") && !ok {
        return Verdict { deny: Some((403, "403 token needed")), set_cookie: false };
    }
    Verdict { deny: None, set_cookie: !path.starts_with("/api/") && query_tok == token && !ok }
}

#[cfg(test)]
mod tests {
    use super::check;
    #[test]
    fn only_the_app_and_the_token() {
        let t = "abc";
        assert!(check("127.0.0.1:5", "", "abc", "", "/api/dwg/open", "", 5, t).deny.is_none());
        assert!(check("127.0.0.1:5", "", "", "", "/api/dwg/open", "", 5, t).deny.is_some());
        assert!(check("evil.example:5", "", "abc", "", "/api/dwg/open", "", 5, t).deny.is_some());
        assert!(check("127.0.0.1:5", "https://evil.example", "abc", "", "/api/dwg/open", "", 5, t).deny.is_some());
        assert!(check("localhost:5", "http://localhost:5", "", "x=1; twodcad_token=abc", "/api/dwg/save", "", 5, t).deny.is_none());
        assert!(check("127.0.0.1:5", "", "", "", "/index.html", "", 5, t).deny.is_none());
        assert!(check("127.0.0.1:5", "", "", "", "/", "token=abc", 5, t).set_cookie);
    }
}
