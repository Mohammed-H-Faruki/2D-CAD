# Notices

2DCAD is free software, released under the GNU General Public License,
version 3 or (at your option) any later version. The full licence text is in
[LICENSE](LICENSE).

## GNU LibreDWG

DWG open and save in 2DCAD use **GNU LibreDWG**, a free library to read and
write DWG and DXF files.

- Copyright (C) 2009-2010, 2018-2025 Free Software Foundation, Inc.
  (as stated in LibreDWG's source files, for example `src/dwg.c`)
- Licence: GNU General Public License, version 3 or (at your option) any later
  version (GPL-3.0-or-later)
- Home page: <https://www.gnu.org/software/libredwg/>
- Source used for this build: <https://github.com/LibreDWG/libredwg>,
  commit `36803bb1badaa0046e9e78b36456c96a6889c76f` (2026-12-26),
  version string `0.15.1-36803bb`

2DCAD ships LibreDWG as a separate program, `dwgconv` (`dwgconv.exe` on
Windows). It is LibreDWG's own `dwg2dxf` and `dxf2dwg` programs linked into
one executable (the glue is `tools/dwgconv.c`, GPLv3+), built with
`tools/build-libredwg.sh`. 2DCAD runs it as a converter: DWG to DXF when a
drawing is opened, DXF to DWG when one is saved. On Windows it is carried
inside 2DCAD.exe (`embedded/dwgconv.exe.gz`) and unpacked to the user's
cache folder on first use; on macOS it is `2DCAD.app/Contents/MacOS/dwgconv`.

### Corresponding source

- LibreDWG: `dist-tools/libredwg-36803bb-src.tar.xz` holds the exact source
  tree the converter was built from (the commit above, without the
  `test/test-data` sample drawings). The same commit can be fetched with
  `git clone https://github.com/LibreDWG/libredwg && git checkout 36803bb1badaa0046e9e78b36456c96a6889c76f`.
- Build recipe: `tools/build-libredwg.sh` (configure options, the static
  mingw-w64 cross build for Windows, the macOS build (`macos`: arm64 and
  x86_64 joined into one universal binary, linked against the system's
  libiconv only) and the `dwgconv` link step) and `tools/dwgconv.c`. The
  macOS converter is built by `.github/workflows/build.yml` from the commit
  above.
- Toolchain used: x86_64-w64-mingw32-gcc 13 (win32 threads) for Windows,
  Apple clang (Xcode command line tools on GitHub's macOS runner) for macOS,
  GNU autotools; Rust and Tauri 2 for 2DCAD itself (0.21 and earlier: Go).

Anyone who receives 2DCAD with the converter must also be given (or offered)
this source, under the terms of the GPL. Keep the tarball next to the
installer or in the release assets (for the Windows and the macOS builds).

### Build options

JSON in/out is disabled (`--disable-json`; it needs the `jsmn` git
submodule and is not used for DWG/DXF), as are the Python/Perl bindings and
the documentation. Nothing else is changed in LibreDWG.

## Windows on ARM

There is no aarch64 mingw toolchain in the build environment, so only an x64
converter is built. Windows 11 on ARM64 runs it through its built-in x64
emulation.
