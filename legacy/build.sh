#!/bin/sh
# Builds the legacy Go shell (2DCAD 0.21 and earlier), kept until the Tauri shell is confirmed
# on Windows and macOS. go:embed can't reach outside this folder, so web/ and embedded/ are
# copied in first (they are git-ignored here).
#   sh legacy/build.sh [output]          e.g. GOOS=windows GOARCH=amd64 sh legacy/build.sh 2DCAD.exe
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(dirname "$HERE")
OUT=${1:-$HERE/twodcad}
rm -rf "$HERE/web" "$HERE/embedded"
cp -R "$REPO/web" "$HERE/web"
cp -R "$REPO/embedded" "$HERE/embedded"
cd "$HERE"
case "$OUT" in /*) ;; *) OUT="$OLDPWD/$OUT" ;; esac
LDFLAGS=""
[ "${GOOS:-}" = windows ] && LDFLAGS="-H windowsgui"
go build -trimpath -ldflags "-s -w $LDFLAGS" -o "$OUT" .
echo "built $OUT"
