#!/usr/bin/env python3
"""Runs a script in the real app and prints what it reports. Workspace 9, own folders under /tmp.
Usage: tests/harness/in-app.py caret|ui [file] [WxH] [config.toml text] [binary]
  caret  walks the cursor through the note: what shifts, where a click misses, where keys get stuck
  ui     colors, focus mode, Escape, menus, and that every row lights up under the pointer"""
import json, os, shutil, subprocess as sp, sys, tempfile, time
R = os.path.realpath(os.path.dirname(__file__) + '/../..'); arg = lambda i, d: sys.argv[i] if len(sys.argv) > i and sys.argv[i] else d
js = arg(1, 'caret'); note = os.path.realpath(arg(2, R + '/tests/harness/kitchen/kitchen-sink.md')); w, h = arg(3, '900x900').split('x'); BIN = os.path.realpath(arg(5, R + '/src-tauri/target/release/allwrite'))
x = tempfile.mkdtemp(prefix='aw-caret-'); os.makedirs(x + '/c/allwrite'); open(x + '/c/allwrite/config.toml', 'w').write(arg(4, ''))
os.makedirs(x + '/doc'); shutil.copy(note, x + '/doc/' + os.path.basename(note))
if os.path.isdir(os.path.dirname(note) + '/img'): shutil.copytree(os.path.dirname(note) + '/img', x + '/doc/img')
open(x + '/js', 'w').write(open(f'{R}/tests/harness/{js}.js').read() + "\n;main().catch((e) => 'ERROR ' + e + e.stack).then((r) => __TAURI_INTERNALS__.invoke('save_image', new TextEncoder().encode(r), { headers: { ext: 'svg' } }))")
open(x + '/run.sh', 'w').write(f'''#!/bin/bash
export XDG_CONFIG_HOME={x}/c XDG_STATE_HOME={x}/s XDG_DATA_HOME={x}/d XDG_CACHE_HOME={x}/cache ALLWRITE_SNAPSHOT=/dev/null ALLWRITE_SNAPSHOT_DELAY=3000 ALLWRITE_EVAL="$(cat {x}/js)"
echo $$ > {x}/pid
exec {BIN} "{x}/doc/{os.path.basename(note)}" > {x}/log 2>&1
'''); os.chmod(x + '/run.sh', 0o755)
sp.run(['hyprctl', 'eval', f'hl.exec_cmd("{x}/run.sh", {{ workspace = "9 silent", render_unfocused = true, float = true, size = {{ {w}, {h} }} }})'], stdout=sp.DEVNULL)
out = 'no answer'; end = time.time() + 300
while time.time() < end:
    f = [x + '/doc/assets/' + n for n in os.listdir(x + '/doc/assets')] if os.path.isdir(x + '/doc/assets') else []
    if f: time.sleep(.2); out = open(f[0]).read(); break
    time.sleep(.2)
print(out.replace(' | ', '\n')); os.kill(int(open(x + '/pid').read()), 15); time.sleep(.3); shutil.rmtree(x, ignore_errors=True)
