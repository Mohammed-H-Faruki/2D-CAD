import os, json, urllib.request, base64, sys, time
B='http://127.0.0.1:4444'
def req(m, p, body=None):
    r=urllib.request.Request(B+p, method=m, data=json.dumps(body).encode() if body is not None else None, headers={'Content-Type':'application/json'})
    return json.load(urllib.request.urlopen(r, timeout=120))
s=req('POST','/session',{'capabilities':{'alwaysMatch':{'browserName':'MiniBrowser','webkitgtk:browserOptions':{'binary':'/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser','args':['--automation']}}}})
sid=s['value']['sessionId']
try:
    req('POST',f'/session/{sid}/window/rect',{'width':1600,'height':900,'x':0,'y':0})
    req('POST',f'/session/{sid}/url',{'url':'http://127.0.0.1:8811/index.html'})
    time.sleep(2.5)
    if len(sys.argv)>2:
        r=req('POST',f'/session/{sid}/execute/async',{'script':'const done=arguments[arguments.length-1];(async()=>{'+sys.argv[2]+'})().then(v=>done(String(v)),e=>done("ERR "+(e&&e.stack||e)))','args':[]})
        print('script:', r.get('value'))
        time.sleep(1)
    print('errors:', req('POST',f'/session/{sid}/execute/sync',{'script':'return window.__errs','args':[]})['value'])
    d=req('GET',f'/session/{sid}/screenshot')['value']; open(os.environ.get('SHOTS','shots')+f'/{sys.argv[1]}.png','wb').write(base64.b64decode(d))
finally:
    req('DELETE',f'/session/{sid}')
