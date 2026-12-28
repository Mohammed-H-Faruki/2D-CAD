#!/bin/bash
# usage: shoot.sh NAME [JS-to-run-after-load]  -> $SHOTS/NAME.png (default ./shots), prints captured JS errors
rm -rf -- /tmp/wtest && cp -r "$(dirname "$0")/../web" /tmp/wtest && sed -i 's|<head>|<head><script>window.__errs=[];addEventListener("error",e=>__errs.push(String(e.message)+" "+e.filename+":"+e.lineno));addEventListener("unhandledrejection",e=>__errs.push("rej "+(e.reason\&\&e.reason.stack\|\|e.reason)));</script>|' /tmp/wtest/index.html
pgrep -f "http.server 8811" >/dev/null || (cd /tmp/wtest && nohup python3 -m http.server 8811 --bind 127.0.0.1 >/tmp/http.log 2>&1 &)
pgrep -x Xvfb >/dev/null || (nohup Xvfb :99 -screen 0 1920x1080x24 >/tmp/xvfb.log 2>&1 &)
sleep 0.5
pgrep -f WebKitWebDriver >/dev/null || (DISPLAY=:99 nohup WebKitWebDriver --port=4444 >/tmp/wd.log 2>&1 &)
sleep 1
DISPLAY=:99 timeout 150 python3 "$(dirname "$0")/shoot.py" "$@"
