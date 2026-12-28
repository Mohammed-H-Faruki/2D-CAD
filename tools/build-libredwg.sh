#!/bin/sh
# Build GNU LibreDWG (GPLv3+) converters for 2DCAD.
#   native  -> $OUT/native/{dwgconv,dwg2dxf,dxf2dwg,dwgread}       (for tests on the build host)
#   win64   -> $OUT/win64/{dwgconv,dwg2dxf,dxf2dwg,dwgread}.exe    (static, x86_64-w64-mingw32)
#              and dist-tools/win64/dwgconv.exe for packaging.
#   macos   -> $OUT/macos/dwgconv   (run on a Mac: clang, Xcode command line tools; ARCHS="arm64 x86_64"
#              builds each and joins them with lipo into one universal binary; only system libraries)
# dwgconv = LibreDWG's own dwg2dxf + dxf2dwg linked into ONE executable (tools/dwgconv.c), so the
# ~45 MB library is shipped once. 2DCAD runs "dwgconv dwg2dxf ..." / "dwgconv dxf2dwg ...".
# Usage: tools/build-libredwg.sh [native|win64|macos|all]   (default all = native + win64)
# Env:   SRC  = LibreDWG source tree   (default ../libredwg next to this repository)
#        OUT  = output dir             (default <repo>/tools/libredwg-build)
#        JOBS = parallel make jobs     (default nproc)
#        OPT  = compiler optimisation  (default -Os: ~37 MB instead of ~45 MB for the Windows exe; same test results)
#        ARCHS = macOS architectures   (default: the build machine's, e.g. arm64)
# Source: https://github.com/LibreDWG/libredwg  (see NOTICE.md for the commit used)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(dirname "$HERE")
SRC=${SRC:-$(cd "$(dirname "$0")/../.." && pwd)/libredwg}
OUT=${OUT:-$HERE/libredwg-build}
JOBS=${JOBS:-$(nproc 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null || echo 4)}
WHAT=${1:-all}
PROGS="dwg2dxf dxf2dwg dwgread"

# JSON in/out is off: it needs the jsmn git submodule, and DWG<->DXF does not use it.
COMMON="--disable-shared --enable-static --disable-bindings --disable-python \
  --disable-docs --disable-json --disable-werror --disable-trace"

prepare() {
  cd "$SRC"
  if [ ! -x configure ]; then
    # autogen.sh would 'git fetch --tags' for the version; do it offline instead.
    [ -f .version ] || echo "0.15.1-$(git rev-parse --short HEAD 2>/dev/null || echo src)" > .version
    if ! command -v libtoolize >/dev/null 2>&1 && command -v glibtoolize >/dev/null 2>&1; then
      export LIBTOOLIZE=glibtoolize # Homebrew's GNU libtool on macOS
    fi
    autoreconf -f --install --symlink -I m4
  fi
}

build() { # $1 = name, $2 = tool prefix ('' or x86_64-w64-mingw32-), rest = extra configure args
  name=$1; pre=$2; shift 2
  b="$OUT/build-$name"
  mkdir -p "$b" "$OUT/$name"
  cd "$b"
  [ -f Makefile ] || "$SRC/configure" $COMMON "$@"
  make -j"$JOBS" -C src
  ext=; case "$name" in win*) ext=.exe ;; esac
  # -all-static: libtool otherwise drops -static and the exes need libssp-0.dll on Windows
  make -j"$JOBS" -C programs LDFLAGS="-all-static -static-libgcc" $(for p in $PROGS; do printf '%s%s ' "$p" "$ext"; done)
  # dwgconv: rename each program's main, hide its other globals, link both with the library once
  ${pre}objcopy --redefine-sym main=dwg2dxf_main programs/dwg2dxf.o programs/conv-d2x.o
  ${pre}objcopy --wildcard --keep-global-symbol=dwg2dxf_main --keep-global-symbol='.refptr.*' programs/conv-d2x.o
  ${pre}objcopy --redefine-sym main=dxf2dwg_main programs/dxf2dwg.o programs/conv-x2d.o
  ${pre}objcopy --wildcard --keep-global-symbol=dxf2dwg_main --keep-global-symbol='.refptr.*' programs/conv-x2d.o
  pcre=$(sed -n 's/^PCRE2_LIBS = //p' programs/Makefile)
  extra=-fstack-protector   # as the library was built; links libssp statically on mingw
  ${pre}gcc ${OPT:--Os} -static -o "programs/dwgconv$ext" "$HERE/dwgconv.c" programs/conv-d2x.o programs/conv-x2d.o \
    src/.libs/libredwg.a -lm $pcre $extra || \
  ${pre}gcc ${OPT:--Os} -o "programs/dwgconv$ext" "$HERE/dwgconv.c" programs/conv-d2x.o programs/conv-x2d.o \
    src/.libs/libredwg.a -lm $pcre $extra
  PROGS="$PROGS dwgconv"
  for p in $PROGS; do
    for f in "programs/$p" "programs/$p.exe" "programs/.libs/$p" "programs/.libs/$p.exe"; do
      [ -f "$f" ] && cp "$f" "$OUT/$name/" && break
    done
  done
  ${pre}strip "$OUT/$name"/*
  ls -la "$OUT/$name"
}

# macOS: no objcopy and no static libc there. Each program is compiled again with its global
# names (main, minimal, binary, overwrite, buf, suffix: the ones both programs define) renamed
# by the preprocessor, which does the job objcopy does above, and everything links against the
# static libredwg.a; the system's libiconv is a dylib.
build_macos() {
  mac_min=11.0
  outs=
  for arch in ${ARCHS:-$(uname -m)}; do
    b="$OUT/build-macos-$arch"
    mkdir -p "$b" "$OUT/macos"
    cd "$b"
    host=
    if [ "$arch" != "$(uname -m)" ]; then
      case "$arch" in arm64) host=--host=aarch64-apple-darwin ;; *) host=--host=$arch-apple-darwin ;; esac
    fi
    [ -f Makefile ] || "$SRC/configure" $COMMON $host CC="clang -arch $arch" \
      CFLAGS="${OPT:--Os} -mmacosx-version-min=$mac_min" LDFLAGS="-mmacosx-version-min=$mac_min" \
      ac_cv_func_malloc_0_nonnull=yes ac_cv_func_realloc_0_nonnull=yes \
      ac_cv_lib_pcre2_8_pcre2_config_8=no ac_cv_lib_pcre2_16_pcre2_config_16=no
    make -j"$JOBS" -C src
    for pair in dwg2dxf:d2x dxf2dwg:x2d; do
      p=${pair%%:*}; t=${pair#*:}
      { for g in main minimal binary overwrite buf suffix; do echo "#define $g ${p}_$g"; done
        cat "$SRC/programs/$p.c"; } > "programs/conv-$t.c"
      rm -f "programs/conv-$t.o"
      make -C programs "conv-$t.o"
    done
    # the libraries the programs link with (iconv on macOS), as make expands them
    printf 'include Makefile\nprint-libs:\n\t@echo $(LIBS) $(LIBICONV)\n' > programs/print-libs.mk
    libs=$(make -s --no-print-directory -C programs -f print-libs.mk print-libs)
    clang -arch "$arch" ${OPT:--Os} -mmacosx-version-min=$mac_min -o "programs/dwgconv-$arch" "$HERE/dwgconv.c" \
      programs/conv-d2x.o programs/conv-x2d.o src/.libs/libredwg.a -lm $libs
    strip "programs/dwgconv-$arch"
    outs="$outs $b/programs/dwgconv-$arch"
  done
  # shellcheck disable=SC2086
  lipo -create $outs -output "$OUT/macos/dwgconv"
  codesign --force --sign - "$OUT/macos/dwgconv" # Apple silicon runs only signed code; ad-hoc is enough
  # the indented lines are the libraries (a universal binary also lists "(architecture ...):" headers)
  if otool -L "$OUT/macos/dwgconv" | grep -E '^[[:space:]]' | grep -vqE '^[[:space:]]*/(usr/lib|System)/'; then
    echo "dwgconv needs a library that is not part of macOS:" >&2; otool -L "$OUT/macos/dwgconv" >&2; exit 1
  fi
  lipo -info "$OUT/macos/dwgconv"
  "$OUT/macos/dwgconv" dwg2dxf --version
  ls -la "$OUT/macos"
}

prepare
case "$WHAT" in
  macos) build_macos ;;
esac
case "$WHAT" in
  native|all) build native "" CFLAGS="${OPT:--Os}" ;;
esac
case "$WHAT" in
  win64|all)
    build win64 x86_64-w64-mingw32- --host=x86_64-w64-mingw32 CFLAGS="${OPT:--Os}" LDFLAGS="-static -static-libgcc" \
      ac_cv_func_malloc_0_nonnull=yes ac_cv_func_realloc_0_nonnull=yes
    if x86_64-w64-mingw32-objdump -p "$OUT/win64/dwgconv.exe" | grep -i "DLL Name" | grep -vqiE "kernel32|msvcrt|advapi32|user32|ws2_32"; then
      echo "dwgconv.exe needs an unexpected DLL:" >&2; x86_64-w64-mingw32-objdump -p "$OUT/win64/dwgconv.exe" | grep "DLL Name" >&2; exit 1
    fi
    mkdir -p "$REPO/dist-tools/win64"
    rm -f "$REPO"/dist-tools/win64/*.exe
    cp "$OUT/win64/dwgconv.exe" "$REPO/dist-tools/win64/"
    ;;
esac
# Windows on ARM64: no aarch64-w64-mingw32 toolchain here; the x64 exes run under
# Windows 11 ARM64 x64 emulation.
