// 2DCAD - the Windows build carries the LibreDWG converter (GPLv3+, see NOTICE.md) inside
// 2DCAD.exe, so the portable app is one file. It is unpacked once into the user's cache folder
// (%LOCALAPPDATA%\2DCAD\tools-<hash>) the first time DWG support is needed, as the Go shell did.
// Copyright (C) 2026 the 2DCAD authors. Licensed under the GNU GPL v3 or later; see LICENSE.

use sha2::{Digest, Sha256};
use std::io::Write;
use std::path::PathBuf;
use std::sync::OnceLock;

static DWGCONV_GZ: &[u8] = include_bytes!("../../embedded/dwgconv.exe.gz");

pub fn tools_dir() -> Option<PathBuf> {
    static DIR: OnceLock<Option<PathBuf>> = OnceLock::new();
    DIR.get_or_init(unpack).clone()
}

fn unpack() -> Option<PathBuf> {
    let sum = Sha256::digest(DWGCONV_GZ);
    let hex: String = sum[..6].iter().map(|b| format!("{b:02x}")).collect();
    let base = std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(std::env::temp_dir);
    let dir = base.join("2DCAD").join(format!("tools-{hex}"));
    let exe = dir.join("dwgconv.exe");
    if std::fs::metadata(&exe).map(|m| m.len() > 0).unwrap_or(false) {
        return Some(dir);
    }
    std::fs::create_dir_all(&dir).ok()?;
    let tmp = dir.join("dwgconv.exe.part");
    let res = (|| -> std::io::Result<()> {
        let mut dec = flate2::read::GzDecoder::new(DWGCONV_GZ);
        let mut f = std::fs::File::create(&tmp)?;
        std::io::copy(&mut dec, &mut f)?;
        f.flush()?;
        drop(f);
        std::fs::rename(&tmp, &exe)
    })();
    if res.is_err() {
        let _ = std::fs::remove_file(&tmp);
        return None;
    }
    Some(dir)
}
