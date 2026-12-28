// 2DCAD - DWG open/save through the bundled GNU LibreDWG converters.
// Copyright (C) 2026 the 2DCAD authors. Licensed under the GNU GPL v3 or later; see LICENSE.
//
// The converter (GNU LibreDWG, GPLv3+) lives in a "tools" folder next to the 2DCAD
// executable: dwgconv(.exe), which holds LibreDWG's dwg2dxf and dxf2dwg in one file
// (see tools/dwgconv.c), or the two separate programs dwg2dxf(.exe) and dxf2dwg(.exe). DWG bytes go in and DXF text comes out,
// or the other way round, through temporary files.
package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

const (
	dwgMaxBytes = 200 << 20
	dwgTimeout  = 60 * time.Second
)

// DWG versions 2DCAD offers for saving, as the converter names them.
var dwgSaveVersions = []struct{ Name, Arg, Label string }{
	{"R2018", "r2018", "DWG 2018 format (*.dwg)"},
	{"R2013", "r2013", "DWG 2013 format (*.dwg)"},
	{"R2010", "r2010", "DWG 2010 format (*.dwg)"},
	{"R2007", "r2007", "DWG 2007 format (*.dwg)"},
	{"R2004", "r2004", "DWG 2004 format (*.dwg)"},
	{"R2000", "r2000", "DWG 2000 format (*.dwg)"},
	{"R14", "r14", "DWG R14 format (*.dwg)"},
}

// dwgSem keeps at most two conversions running at once.
var dwgSem = make(chan struct{}, 2)

// toolsDirs lists where the converters may be, first match wins:
// $TWODCAD_TOOLS, <exe dir>/tools, <exe dir>, ./tools.
func toolsDirs() []string {
	var out []string
	if d := os.Getenv("TWODCAD_TOOLS"); d != "" {
		out = append(out, d)
	}
	if exe, err := os.Executable(); err == nil {
		if r, err := filepath.EvalSymlinks(exe); err == nil {
			exe = r
		}
		dir := filepath.Dir(exe)
		out = append(out, filepath.Join(dir, "tools"), dir)
	}
	if d := embeddedToolsDir(); d != "" {
		out = append(out, d)
	}
	return append(out, "tools")
}

func findFile(name string) string {
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	for _, d := range toolsDirs() {
		p := filepath.Join(d, name)
		if st, err := os.Stat(p); err == nil && st.Mode().IsRegular() {
			return p
		}
	}
	return ""
}

// findTool returns the program and leading arguments that run converter
// "dwg2dxf" or "dxf2dwg": dwgconv with the name as its first argument, or the
// standalone program. An empty path means it is not installed.
func findTool(name string) (string, []string) {
	if p := findFile("dwgconv"); p != "" {
		return p, []string{name}
	}
	return findFile(name), nil
}

type dwgError struct {
	status int
	Code   string `json:"code"`
	Msg    string `json:"error"`
	Detail string `json:"detail,omitempty"`
}

func (e *dwgError) Error() string { return e.Msg }

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

func failDWG(w http.ResponseWriter, err error) {
	var de *dwgError
	if !errors.As(err, &de) {
		de = &dwgError{status: 500, Code: "internal", Msg: err.Error()}
	}
	writeJSON(w, de.status, de)
}

var (
	verOnce sync.Once
	verStr  string
)

func libredwgVersion() string {
	verOnce.Do(func() {
		p, pre := findTool("dwg2dxf")
		if p == "" {
			return
		}
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		cmd := exec.CommandContext(ctx, p, append(pre, "--version")...)
		hideWindow(cmd)
		out, _ := cmd.Output()
		verStr = strings.TrimSpace(strings.SplitN(string(out), "\n", 2)[0])
	})
	return verStr
}

func dwgStatus(w http.ResponseWriter, r *http.Request) {
	rd, _ := findTool("dwg2dxf")
	wr, _ := findTool("dxf2dwg")
	vers := make([]map[string]string, 0, len(dwgSaveVersions))
	for _, v := range dwgSaveVersions {
		vers = append(vers, map[string]string{"name": v.Name, "label": v.Label})
	}
	res := map[string]any{
		"available":      rd != "" && wr != "",
		"read":           rd != "",
		"write":          wr != "",
		"engine":         "GNU LibreDWG",
		"license":        "GPL-3.0-or-later",
		"saveVersions":   vers,
		"defaultVersion": "R2018",
		"maxBytes":       dwgMaxBytes,
	}
	if rd != "" {
		res["version"] = libredwgVersion()
	}
	if rd == "" || wr == "" {
		res["message"] = "DWG converter not found. Put dwgconv (or dwg2dxf and dxf2dwg) in the 'tools' folder next to 2DCAD."
	}
	writeJSON(w, 200, res)
}

// readBody reads the request body up to dwgMaxBytes.
func readBody(r *http.Request) ([]byte, error) {
	if r.ContentLength > dwgMaxBytes {
		return nil, &dwgError{status: 413, Code: "too_large", Msg: "The file is larger than 200 MB."}
	}
	b, err := io.ReadAll(io.LimitReader(r.Body, dwgMaxBytes+1))
	if err != nil {
		return nil, &dwgError{status: 400, Code: "read_failed", Msg: "Could not read the uploaded file.", Detail: err.Error()}
	}
	if len(b) > dwgMaxBytes {
		return nil, &dwgError{status: 413, Code: "too_large", Msg: "The file is larger than 200 MB."}
	}
	if len(b) == 0 {
		return nil, &dwgError{status: 400, Code: "empty", Msg: "The file is empty."}
	}
	return b, nil
}

// convert runs tool with args (built from in/out paths) and returns the output file.
func convert(r *http.Request, tool string, input []byte, inExt, outExt string, args func(in, out string) []string) ([]byte, string, error) {
	p, pre := findTool(tool)
	if p == "" {
		return nil, "", &dwgError{status: 503, Code: "no_converter",
			Msg: "DWG support is not installed: the converter (dwgconv) was not found in the 'tools' folder next to 2DCAD."}
	}
	select {
	case dwgSem <- struct{}{}:
		defer func() { <-dwgSem }()
	case <-r.Context().Done():
		return nil, "", r.Context().Err()
	}
	dir, err := os.MkdirTemp("", "2dcad-dwg-")
	if err != nil {
		return nil, "", err
	}
	defer os.RemoveAll(dir)
	in, out := filepath.Join(dir, "in"+inExt), filepath.Join(dir, "out"+outExt)
	if err := os.WriteFile(in, input, 0o600); err != nil {
		return nil, "", err
	}
	ctx, cancel := context.WithTimeout(r.Context(), dwgTimeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, p, append(pre, args(in, out)...)...)
	cmd.Dir = dir
	hideWindow(cmd)
	var logb bytes.Buffer
	cmd.Stdout, cmd.Stderr = &logb, &logb
	runErr := cmd.Run()
	logs := tail(logb.String(), 4000)
	if ctx.Err() == context.DeadlineExceeded {
		return nil, logs, &dwgError{status: 504, Code: "timeout", Msg: "The conversion took longer than 60 seconds and was stopped.", Detail: logs}
	}
	res, rerr := os.ReadFile(out)
	if rerr != nil || len(res) == 0 {
		msg := "The converter could not read this file."
		if inExt == ".dxf" {
			msg = "The converter could not write a DWG from this drawing."
		}
		d := logs
		if runErr != nil {
			d = strings.TrimSpace(runErr.Error() + "\n" + logs)
		}
		return nil, logs, &dwgError{status: 422, Code: "convert_failed", Msg: msg, Detail: d}
	}
	return res, logs, nil
}

func tail(s string, n int) string {
	s = strings.TrimSpace(s)
	if len(s) > n {
		s = "..." + s[len(s)-n:]
	}
	return s
}

// warnHeader puts a one-line count of converter warnings in X-DWG-Warnings.
func warnHeader(w http.ResponseWriter, logs string) {
	n := strings.Count(logs, "Warning:") + strings.Count(logs, "ERROR")
	if n > 0 {
		w.Header().Set("X-DWG-Warnings", fmt.Sprint(n))
	}
}

func dwgOpen(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		failDWG(w, &dwgError{status: 405, Code: "method", Msg: "Use POST with the DWG file as the body."})
		return
	}
	b, err := readBody(r)
	if err != nil {
		failDWG(w, err)
		return
	}
	if len(b) < 6 || !bytes.HasPrefix(b, []byte("AC")) {
		failDWG(w, &dwgError{status: 415, Code: "not_dwg", Msg: "This is not a DWG file."})
		return
	}
	dxf, logs, err := convert(r, "dwg2dxf", b, ".dwg", ".dxf", func(in, out string) []string {
		return []string{"-y", "-o", out, in}
	})
	if err != nil {
		failDWG(w, err)
		return
	}
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Header().Set("X-DWG-Version", string(b[:6]))
	warnHeader(w, logs)
	w.Write(dxf)
}

func dwgSave(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		failDWG(w, &dwgError{status: 405, Code: "method", Msg: "Use POST with the DXF text as the body."})
		return
	}
	want := strings.ToUpper(strings.TrimSpace(r.URL.Query().Get("version")))
	if want == "" {
		want = "R2018"
	}
	if !strings.HasPrefix(want, "R") {
		want = "R" + want // "2000" -> "R2000"
	}
	arg := ""
	for _, v := range dwgSaveVersions {
		if v.Name == want {
			arg = v.Arg
		}
	}
	if arg == "" {
		failDWG(w, &dwgError{status: 400, Code: "bad_version", Msg: "Unknown DWG version " + want + "."})
		return
	}
	b, err := readBody(r)
	if err != nil {
		failDWG(w, err)
		return
	}
	dwg, logs, err := convert(r, "dxf2dwg", b, ".dxf", ".dwg", func(in, out string) []string {
		return []string{"-y", "--as", arg, "-o", out, in}
	})
	if err != nil {
		failDWG(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/acad")
	w.Header().Set("Content-Disposition", `attachment; filename="drawing.dwg"`)
	warnHeader(w, logs)
	w.Write(dwg)
}

func registerDWG(mux *http.ServeMux) {
	mux.HandleFunc("/api/dwg/status", dwgStatus)
	mux.HandleFunc("/api/dwg/open", dwgOpen)
	mux.HandleFunc("/api/dwg/save", dwgSave)
}
