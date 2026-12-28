// 2DCAD: a small 2D drafting app. Serves the embedded web UI on localhost
// and opens it in an app window. Exits shortly after the window closes.
//
// Copyright (C) 2026 the 2DCAD authors.
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. It comes WITHOUT ANY WARRANTY; see the LICENSE file for details.
// DWG support uses GNU LibreDWG (GPLv3+); see NOTICE.md.
package main

import (
	"crypto/rand"
	"crypto/subtle"
	"embed"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync/atomic"
	"time"
)

//go:embed web
var webFS embed.FS

const version = "0.23.0"

// preferredPort keeps the window's address the same from one start to the next, so the
// browser keeps 2DCAD's settings, recent files and automatic saves (they are stored per address).
const preferredPort = 47321

var lastPing atomic.Int64

func main() {
	port := flag.Int("port", 0, "port to listen on (0 = random)")
	noBrowser := flag.Bool("no-browser", false, "don't open a window")
	flag.Parse()

	sub, _ := fs.Sub(webFS, "web")
	mux := http.NewServeMux()
	mux.Handle("/", http.FileServer(http.FS(sub)))
	mux.HandleFunc("/api/ping", func(w http.ResponseWriter, r *http.Request) {
		lastPing.Store(time.Now().UnixNano())
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("/api/version", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, `{"name":"2DCAD","version":%q,"license":"GPL-3.0-or-later"}`, version)
	})
	mux.HandleFunc("/api/settings", saveLegacySettings)
	registerDWG(mux)
	registerAbout(mux)

	var ln net.Listener
	var err error
	if *port == 0 && !*noBrowser {
		ln, err = net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", preferredPort))
	}
	if ln == nil {
		ln, err = net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", *port))
	}
	if err != nil {
		log.Fatal(err)
	}
	token := newToken()
	url := "http://" + ln.Addr().String() + "/"
	log.Printf("2DCAD %s running at %s token %s", version, url, token)

	lastPing.Store(time.Now().UnixNano())
	if !*noBrowser {
		openWindow(url + "?token=" + token)
		go watchdog()
	}
	log.Fatal(http.Serve(ln, guard(ln.Addr().(*net.TCPAddr).Port, token, noCache(mux))))
}

func newToken() string {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		log.Fatal(err)
	}
	return hex.EncodeToString(b)
}

// guard lets only 2DCAD's own window use the service: the request must be addressed to
// 127.0.0.1 or localhost on this port (no DNS rebinding), come from no web page or from this
// address, and /api/* needs the random token from the start (the cookie the window gets with
// its first page, or the X-2DCAD-Token header).
func guard(port int, token string, h http.Handler) http.Handler {
	hosts := []string{fmt.Sprintf("127.0.0.1:%d", port), fmt.Sprintf("localhost:%d", port)}
	isHost := func(s string) bool {
		for _, x := range hosts {
			if strings.EqualFold(s, x) {
				return true
			}
		}
		return false
	}
	same := func(a, b string) bool { return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1 }
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !isHost(r.Host) {
			http.Error(w, "wrong host", http.StatusForbidden)
			return
		}
		if o := r.Header.Get("Origin"); o != "" && !(strings.HasPrefix(o, "http://") && isHost(strings.TrimPrefix(o, "http://"))) {
			http.Error(w, "other web sites can't use 2DCAD", http.StatusForbidden)
			return
		}
		ok := same(r.Header.Get("X-2DCAD-Token"), token)
		if c, err := r.Cookie("twodcad_token"); err == nil && same(c.Value, token) {
			ok = true
		}
		if strings.HasPrefix(r.URL.Path, "/api/") && !ok {
			http.Error(w, "token needed", http.StatusForbidden)
			return
		}
		if !ok && same(r.URL.Query().Get("token"), token) {
			http.SetCookie(w, &http.Cookie{Name: "twodcad_token", Value: token, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode})
		}
		h.ServeHTTP(w, r)
	})
}

// saveLegacySettings keeps this window's settings in <config folder>/2DCAD/legacy-settings.json,
// where the 0.22 app (Tauri) picks them up once.
func saveLegacySettings(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "use POST", http.StatusMethodNotAllowed)
		return
	}
	b, err := io.ReadAll(io.LimitReader(r.Body, 4<<20))
	var m map[string]any
	if err != nil || json.Unmarshal(b, &m) != nil {
		http.Error(w, "bad settings", http.StatusBadRequest)
		return
	}
	dir, err := os.UserConfigDir()
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	dir = filepath.Join(dir, "2DCAD")
	if os.MkdirAll(dir, 0o700) != nil || os.WriteFile(filepath.Join(dir, "legacy-settings.json"), b, 0o600) != nil {
		http.Error(w, "could not save", http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func noCache(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		h.ServeHTTP(w, r)
	})
}

// Quit when the UI has stopped pinging (it pings every 5s) for 3 minutes: a hidden or minimised
// window may ping only once a minute, and after the computer sleeps the pings start again late,
// so a long gap between two checks (the computer slept) starts the count again.
func watchdog() {
	start := time.Now()
	last := time.Now().Round(0) // wall clock: the monotonic clock may stand still while the computer sleeps
	for range time.Tick(5 * time.Second) {
		now := time.Now().Round(0)
		if now.Sub(last) > 20*time.Second { // the computer slept (or the process was stopped)
			lastPing.Store(now.UnixNano())
		}
		last = now
		idle := now.Sub(time.Unix(0, lastPing.Load()))
		if now.Sub(start) > 60*time.Second && idle > 3*time.Minute {
			os.Exit(0)
		}
	}
}

func openWindow(url string) {
	if runtime.GOOS == "windows" {
		for _, p := range edgePaths() {
			if _, err := os.Stat(p); err == nil {
				if exec.Command(p, "--app="+url, "--new-window").Start() == nil {
					return
				}
			}
		}
		exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
		return
	}
	if runtime.GOOS == "darwin" {
		exec.Command("open", url).Start()
		return
	}
	exec.Command("xdg-open", url).Start()
}

func edgePaths() []string {
	var out []string
	for _, env := range []string{"ProgramFiles(x86)", "ProgramFiles", "LocalAppData"} {
		if d := os.Getenv(env); d != "" {
			out = append(out,
				filepath.Join(d, "Microsoft", "Edge", "Application", "msedge.exe"),
				filepath.Join(d, "Google", "Chrome", "Application", "chrome.exe"))
		}
	}
	return out
}
