package main

import (
	_ "embed"
	"fmt"
	"html"
	"net/http"
)

//go:embed embedded/LICENSE.txt
var licenseText string

//go:embed embedded/NOTICE.md
var noticeText string

func registerAbout(mux *http.ServeMux) {
	mux.HandleFunc("/about", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		fmt.Fprintf(w, `<!doctype html><meta charset="utf-8"><title>About 2DCAD</title>
<style>body{font:14px system-ui,sans-serif;margin:24px;max-width:900px}pre{white-space:pre-wrap;background:#f4f4f4;padding:12px}</style>
<h1>2DCAD %s</h1><p>Free software under the GNU General Public License v3 or later. DWG support uses GNU LibreDWG.</p>
<h2>Notices</h2><pre>%s</pre><h2>Licence</h2><pre>%s</pre>`, version, html.EscapeString(noticeText), html.EscapeString(licenseText))
	})
}
