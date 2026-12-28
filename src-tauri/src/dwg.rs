// 2DCAD - DWG open/save through the bundled GNU LibreDWG converter.
// Copyright (C) 2026 the 2DCAD authors. Licensed under the GNU GPL v3 or later; see LICENSE.
//
// The converter (GNU LibreDWG, GPLv3+) is dwgconv(.exe), which holds LibreDWG's dwg2dxf and
// dxf2dwg in one file (see tools/dwgconv.c), or the two separate programs dwg2dxf(.exe) and
// dxf2dwg(.exe). DWG bytes go in and DXF text comes out, or the other way round, through
// temporary files. Same limits, answers and error codes as the Go shell (legacy/dwg.go).

use crate::router::{json_resp, Req, Resp};
use serde_json::json;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Condvar, Mutex, OnceLock};
use std::time::{Duration, Instant};

pub const MAX_BYTES: usize = 200 << 20;
const TIMEOUT: Duration = Duration::from_secs(60);

/// DWG versions 2DCAD offers for saving, as the converter names them.
const SAVE_VERSIONS: &[(&str, &str, &str)] = &[
    ("R2018", "r2018", "DWG 2018 format (*.dwg)"),
    ("R2013", "r2013", "DWG 2013 format (*.dwg)"),
    ("R2010", "r2010", "DWG 2010 format (*.dwg)"),
    ("R2007", "r2007", "DWG 2007 format (*.dwg)"),
    ("R2004", "r2004", "DWG 2004 format (*.dwg)"),
    ("R2000", "r2000", "DWG 2000 format (*.dwg)"),
    ("R14", "r14", "DWG R14 format (*.dwg)"),
];

pub struct DwgError {
    pub status: u16,
    pub code: &'static str,
    pub msg: String,
    pub detail: String,
}

impl DwgError {
    fn new(status: u16, code: &'static str, msg: &str) -> Self {
        DwgError { status, code, msg: msg.to_string(), detail: String::new() }
    }
    fn with_detail(mut self, d: String) -> Self {
        self.detail = d;
        self
    }
    pub fn resp(&self) -> Resp {
        let mut v = json!({ "code": self.code, "error": self.msg });
        if !self.detail.is_empty() {
            v["detail"] = json!(self.detail);
        }
        json_resp(self.status, &v)
    }
}

// ---------------------------------------------------------------- finding the converter

/// Where the converters may be, first match wins: $TWODCAD_TOOLS, <exe dir>/tools, <exe dir>
/// (a macOS sidecar sits in Contents/MacOS), Contents/Resources/tools on macOS, the folder the
/// Windows build unpacks its embedded copy to, ./tools.
fn tools_dirs() -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Ok(d) = std::env::var("TWODCAD_TOOLS") {
        if !d.is_empty() {
            out.push(PathBuf::from(d));
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        let exe = fs::canonicalize(&exe).unwrap_or(exe);
        if let Some(dir) = exe.parent() {
            out.push(dir.join("tools"));
            out.push(dir.to_path_buf());
            if cfg!(target_os = "macos") {
                out.push(dir.join("../Resources/tools"));
            }
        }
    }
    if let Some(d) = embedded_tools_dir() {
        out.push(d);
    }
    out.push(PathBuf::from("tools"));
    out
}

fn find_file(name: &str) -> Option<PathBuf> {
    let name = if cfg!(windows) { format!("{name}.exe") } else { name.to_string() };
    tools_dirs().into_iter().map(|d| d.join(&name)).find(|p| p.is_file())
}

/// The program and leading arguments that run converter "dwg2dxf" or "dxf2dwg": dwgconv with
/// the name as its first argument, or the standalone program.
fn find_tool(name: &str) -> Option<(PathBuf, Vec<String>)> {
    if let Some(p) = find_file("dwgconv") {
        return Some((p, vec![name.to_string()]));
    }
    find_file(name).map(|p| (p, Vec::new()))
}

#[cfg(windows)]
fn embedded_tools_dir() -> Option<PathBuf> {
    crate::embedded::tools_dir()
}
#[cfg(not(windows))]
fn embedded_tools_dir() -> Option<PathBuf> {
    None
}

fn command(p: &Path) -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new(p);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: no console flashes up
    }
    cmd
}

fn libredwg_version() -> String {
    static V: OnceLock<String> = OnceLock::new();
    V.get_or_init(|| {
        let Some((p, pre)) = find_tool("dwg2dxf") else { return String::new() };
        let Ok(dir) = TempDir::new() else { return String::new() };
        let mut cmd = command(&p);
        cmd.args(&pre).arg("--version");
        match run_with_timeout(cmd, Duration::from_secs(10), &dir.0.join("log.txt")) {
            Ok((_, out)) => out.lines().next().unwrap_or("").trim().to_string(),
            Err(_) => String::new(),
        }
    })
    .clone()
}

// ---------------------------------------------------------------- endpoints

pub fn status() -> Resp {
    let rd = find_tool("dwg2dxf").is_some();
    let wr = find_tool("dxf2dwg").is_some();
    let vers: Vec<_> = SAVE_VERSIONS.iter().map(|(n, _, l)| json!({ "name": n, "label": l })).collect();
    let mut v = json!({
        "available": rd && wr,
        "read": rd,
        "write": wr,
        "engine": "GNU LibreDWG",
        "license": "GPL-3.0-or-later",
        "saveVersions": vers,
        "defaultVersion": "R2018",
        "maxBytes": MAX_BYTES,
    });
    if rd {
        v["version"] = json!(libredwg_version());
    }
    if !rd || !wr {
        v["message"] = json!("DWG converter not found. Put dwgconv (or dwg2dxf and dxf2dwg) in the 'tools' folder next to 2DCAD.");
    }
    json_resp(200, &v)
}

fn check_body(b: &[u8]) -> Result<(), DwgError> {
    if b.len() > MAX_BYTES {
        return Err(DwgError::new(413, "too_large", "The file is larger than 200 MB."));
    }
    if b.is_empty() {
        return Err(DwgError::new(400, "empty", "The file is empty."));
    }
    Ok(())
}

fn warnings(logs: &str) -> usize {
    logs.matches("Warning:").count() + logs.matches("ERROR").count()
}

pub fn open(req: &Req) -> Resp {
    if req.method != "POST" {
        return DwgError::new(405, "method", "Use POST with the DWG file as the body.").resp();
    }
    if let Err(e) = check_body(&req.body) {
        return e.resp();
    }
    let b = &req.body;
    if b.len() < 6 || !b.starts_with(b"AC") {
        return DwgError::new(415, "not_dwg", "This is not a DWG file.").resp();
    }
    match convert("dwg2dxf", b, ".dwg", ".dxf", |i, o| vec!["-y".into(), "-o".into(), o, i]) {
        Ok((dxf, logs)) => {
            let mut r = Resp::new(200, "text/plain; charset=utf-8", dxf);
            r.header("X-DWG-Version", &String::from_utf8_lossy(&b[..6]));
            let n = warnings(&logs);
            if n > 0 {
                r.header("X-DWG-Warnings", &n.to_string());
            }
            r
        }
        Err(e) => e.resp(),
    }
}

pub fn save(req: &Req) -> Resp {
    if req.method != "POST" {
        return DwgError::new(405, "method", "Use POST with the DXF text as the body.").resp();
    }
    let mut want = req.query_get("version").unwrap_or_default().trim().to_uppercase();
    if want.is_empty() {
        want = "R2018".into();
    }
    if !want.starts_with('R') {
        want = format!("R{want}"); // "2000" -> "R2000"
    }
    let Some(arg) = SAVE_VERSIONS.iter().find(|v| v.0 == want).map(|v| v.1) else {
        return DwgError::new(400, "bad_version", &format!("Unknown DWG version {want}.")).resp();
    };
    if let Err(e) = check_body(&req.body) {
        return e.resp();
    }
    match convert("dxf2dwg", &req.body, ".dxf", ".dwg", |i, o| {
        vec!["-y".into(), "--as".into(), arg.into(), "-o".into(), o, i]
    }) {
        Ok((dwg, logs)) => {
            let mut r = Resp::new(200, "application/acad", dwg);
            r.header("Content-Disposition", "attachment; filename=\"drawing.dwg\"");
            let n = warnings(&logs);
            if n > 0 {
                r.header("X-DWG-Warnings", &n.to_string());
            }
            r
        }
        Err(e) => e.resp(),
    }
}

// ---------------------------------------------------------------- running the converter

/// At most two conversions run at once.
struct Sem {
    n: Mutex<usize>,
    cv: Condvar,
}
static SEM: Sem = Sem { n: Mutex::new(0), cv: Condvar::new() };
struct Permit;
fn acquire() -> Permit {
    let mut n = SEM.n.lock().unwrap();
    while *n >= 2 {
        n = SEM.cv.wait(n).unwrap();
    }
    *n += 1;
    Permit
}
impl Drop for Permit {
    fn drop(&mut self) {
        *SEM.n.lock().unwrap() -= 1;
        SEM.cv.notify_one();
    }
}

/// A temporary folder that is removed when dropped.
struct TempDir(PathBuf);
impl TempDir {
    fn new() -> std::io::Result<Self> {
        use std::sync::atomic::{AtomicU64, Ordering};
        static SEQ: AtomicU64 = AtomicU64::new(0);
        let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
        let p = std::env::temp_dir().join(format!(
            "2dcad-dwg-{}-{}-{}",
            std::process::id(),
            SEQ.fetch_add(1, Ordering::Relaxed),
            nanos % 1_000_000_000
        ));
        fs::create_dir_all(&p)?;
        Ok(TempDir(p))
    }
}
impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// Runs cmd with stdout and stderr written to log_path. Ok((success, log)); Err(true) on timeout.
fn run_with_timeout(mut cmd: Command, limit: Duration, log_path: &Path) -> Result<(bool, String), bool> {
    let f = fs::File::create(log_path).map_err(|_| false)?;
    let f2 = f.try_clone().map_err(|_| false)?;
    cmd.stdin(Stdio::null()).stdout(Stdio::from(f)).stderr(Stdio::from(f2));
    let mut child = cmd.spawn().map_err(|_| false)?;
    let start = Instant::now();
    let ok = loop {
        match child.try_wait() {
            Ok(Some(st)) => break st.success(),
            Ok(None) => {
                if start.elapsed() > limit {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(true);
                }
                std::thread::sleep(Duration::from_millis(20));
            }
            Err(_) => return Err(false),
        }
    };
    let mut b = Vec::new();
    if let Ok(mut f) = fs::File::open(log_path) {
        let _ = f.read_to_end(&mut b);
    }
    Ok((ok, String::from_utf8_lossy(&b).into_owned()))
}

fn tail(s: &str, n: usize) -> String {
    let s = s.trim();
    if s.len() > n {
        let mut i = s.len() - n;
        while !s.is_char_boundary(i) {
            i += 1;
        }
        format!("...{}", &s[i..])
    } else {
        s.to_string()
    }
}

/// Runs tool with args built from the in/out paths and returns the output file and the log.
fn convert(
    tool: &str,
    input: &[u8],
    in_ext: &str,
    out_ext: &str,
    args: impl Fn(String, String) -> Vec<String>,
) -> Result<(Vec<u8>, String), DwgError> {
    let Some((p, pre)) = find_tool(tool) else {
        return Err(DwgError::new(
            503,
            "no_converter",
            "DWG support is not installed: the converter (dwgconv) was not found in the 'tools' folder next to 2DCAD.",
        ));
    };
    let _permit = acquire();
    let internal = |e: std::io::Error| DwgError::new(500, "internal", &e.to_string());
    let dir = TempDir::new().map_err(internal)?;
    let inp = dir.0.join(format!("in{in_ext}"));
    let out = dir.0.join(format!("out{out_ext}"));
    fs::write(&inp, input).map_err(internal)?;
    let mut cmd = command(&p);
    cmd.args(&pre)
        .args(args(inp.to_string_lossy().into_owned(), out.to_string_lossy().into_owned()))
        .current_dir(&dir.0);
    let log = dir.0.join("log.txt");
    let (ok, logs) = match run_with_timeout(cmd, TIMEOUT, &log) {
        Ok((ok, l)) => (ok, tail(&l, 4000)),
        Err(true) => {
            let l = fs::read(&log).map(|b| tail(&String::from_utf8_lossy(&b), 4000)).unwrap_or_default();
            return Err(DwgError::new(504, "timeout", "The conversion took longer than 60 seconds and was stopped.").with_detail(l));
        }
        Err(false) => return Err(DwgError::new(500, "internal", "The converter could not be started.")),
    };
    match fs::read(&out) {
        Ok(res) if !res.is_empty() => Ok((res, logs)),
        _ => {
            let msg = if in_ext == ".dxf" {
                "The converter could not write a DWG from this drawing."
            } else {
                "The converter could not read this file."
            };
            let d = if ok { logs.clone() } else { format!("exit status: failed\n{logs}").trim().to_string() };
            Err(DwgError::new(422, "convert_failed", msg).with_detail(d))
        }
    }
}
