//go:build windows

package main

// The Windows build carries the LibreDWG converter (GPLv3+, see NOTICE.md)
// inside 2DCAD.exe, so the app ships as one file. It is unpacked once into
// the user's cache folder the first time DWG support is needed.

import (
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"io"
	"os"
	"path/filepath"
	"sync"
)

//go:embed embedded/dwgconv.exe.gz
var dwgconvGz []byte

var (
	unpackOnce sync.Once
	unpackDir  string
)

// embeddedToolsDir returns the folder holding the unpacked dwgconv.exe, or "".
func embeddedToolsDir() string {
	unpackOnce.Do(func() {
		sum := sha256.Sum256(dwgconvGz)
		base, err := os.UserCacheDir()
		if err != nil {
			base = os.TempDir()
		}
		dir := filepath.Join(base, "2DCAD", "tools-"+hex.EncodeToString(sum[:6]))
		exe := filepath.Join(dir, "dwgconv.exe")
		if st, err := os.Stat(exe); err == nil && st.Size() > 0 {
			unpackDir = dir
			return
		}
		if os.MkdirAll(dir, 0o755) != nil {
			return
		}
		zr, err := gzip.NewReader(bytes.NewReader(dwgconvGz))
		if err != nil {
			return
		}
		tmp := exe + ".part"
		f, err := os.Create(tmp)
		if err != nil {
			return
		}
		_, err = io.Copy(f, zr)
		f.Close()
		if err != nil || os.Rename(tmp, exe) != nil {
			os.Remove(tmp)
			return
		}
		unpackDir = dir
	})
	return unpackDir
}
