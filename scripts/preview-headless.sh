#!/bin/bash
# Render the built frontend in headless Chromium with a mocked backend and save a screenshot.
# Nothing appears on screen. Needs `npm run build` first.
# Usage: scripts/preview-headless.sh <out.png> ['file=test.md&cursor=40&keys=Ctrl+P'] [WxH]
# Hash options: see tests/harness/mock.js. SCALE=2 for a sharp picture.
set -e
here=$(cd "$(dirname "$0")/.." && pwd)
out=${1:?output png}; hash=${2:-file=test.md}; size=${3:-900x760}
tmp=$(mktemp -d "${TMPDIR:-/tmp}/allwrite-preview.XXXXXX")
trap 'kill $server 2>/dev/null; rm -rf "$tmp"' EXIT
cp -r "$here/dist/." "$tmp/"
mkdir -p "$tmp/doc" && cp -r "$here/logos" "$tmp/doc/"
python3 - "$here" "$tmp" <<'PY'
import json, os, sys
here, tmp = sys.argv[1:]
def theme(dark, bg, fg, c):
    return dict(source='pywal', dark=dark, bg=bg, fg=fg, cursor=fg, muted=c[8], accent=c[4], heading=fg, colors=c)
# A pywal palette (the one in docview's screenshots) and the built-in light one: the same picture on every machine.
dark = "#11171e #5d6072 #b36a6e #5b7394 #6587ae #7ea0c1 #92afb5 #bbcfd9 #829097".split()
light = "#fbfaf8 #c4423c #4f8a2e #a36a00 #2f6fd0 #8d44b8 #1f8a94 #33363d #8a8f99".split()
themes = dict(dark=theme(True, dark[0], "#bbcfd9", dark), light=theme(False, light[0], "#24262b", light))
files = {}
for name in os.listdir(os.path.join(here, 'tests', 'harness')) + ['test.md']:
    p = os.path.join(here, name) if name == 'test.md' else os.path.join(here, 'tests', 'harness', name)
    if os.path.isfile(p) and not name.endswith('.js'):
        files[name] = open(p).read()
config = dict(font=dict(text='Noto Sans', code='JetBrains Mono', size=16, line_height=1.6, column_width=72), app=dict(mode='system', autosave=False, remote_images=True, line_numbers=False), keys={}, theme={})
mock = open(os.path.join(here, 'tests', 'harness', 'mock.js')).read()
html = open(os.path.join(tmp, 'index.html')).read()
inject = '<script>window.__MOCK__=' + json.dumps(dict(themes=themes, files=files, config=config)).replace('</', '<\\/') + ';</script><script>' + mock + '</script>'
open(os.path.join(tmp, 'index.html'), 'w').write(html.replace('<head>', '<head>' + inject, 1))
PY
port=$((20000 + RANDOM % 20000))
python3 -m http.server "$port" --bind 127.0.0.1 --directory "$tmp" >/dev/null 2>&1 &
server=$!
sleep 0.4
# Chromium needs a short TMPDIR for its singleton socket.
TMPDIR="${XDG_RUNTIME_DIR:-/tmp}" chromium --headless=new --disable-gpu --no-first-run --user-data-dir="$tmp/profile" \
  --window-size="${size/x/,}" --force-device-scale-factor="${SCALE:-1}" --virtual-time-budget=5000 --screenshot="$out" \
  "http://127.0.0.1:$port/index.html#$hash" >"$tmp/chromium.log" 2>&1 || { tail -5 "$tmp/chromium.log"; exit 1; }
echo "wrote $out"
