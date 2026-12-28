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
	"embed"
	"flag"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sync/atomic"
	"time"
)

//go:embed web
var webFS embed.FS

const version = "0.21.0"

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
	registerDWG(mux)
	registerAbout(mux)

	ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", *port))
	if err != nil {
		log.Fatal(err)
	}
	url := "http://" + ln.Addr().String() + "/"
	log.Printf("2DCAD %s running at %s", version, url)

	lastPing.Store(time.Now().UnixNano())
	if !*noBrowser {
		openWindow(url)
		go watchdog()
	}
	log.Fatal(http.Serve(ln, noCache(mux)))
}

func noCache(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		h.ServeHTTP(w, r)
	})
}

// Quit ~25s after the UI stops pinging (it pings every 5s), allowing a
// generous grace period on first start.
func watchdog() {
	start := time.Now()
	for range time.Tick(5 * time.Second) {
		idle := time.Since(time.Unix(0, lastPing.Load()))
		if time.Since(start) > 60*time.Second && idle > 25*time.Second {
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
