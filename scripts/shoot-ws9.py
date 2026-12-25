#!/usr/bin/env python3
"""Pictures of the real app, page by page, on Hyprland workspace 9 without switching to it.
Usage: scripts/shoot-ws9.py out-prefix [--file x.md] [--size 1000x1400] [--theme dark|light] [--js '...'] [--config '...'] [--pages N] [--bin path]
Writes out-prefix-1.png, -2.png ... one window height apart. Own config, state and palette under /tmp."""
import argparse, json, os, shutil, subprocess as sp, tempfile, time
REPO = os.path.realpath(os.path.dirname(__file__) + '/..')
a = argparse.ArgumentParser(); a.add_argument('out'); a.add_argument('--file', default=REPO + '/tests/harness/kitchen/kitchen-sink.md'); a.add_argument('--size', default='1000x1400')
a.add_argument('--theme', default='dark'); a.add_argument('--js', default=''); a.add_argument('--config', default=''); a.add_argument('--pages', type=int, default=1); a.add_argument('--first', type=int, default=1)
a.add_argument('--bin', default=REPO + '/src-tauri/target/release/allwrite'); a = a.parse_args()
C = dict(dark="#11171e #5d6072 #b36a6e #5b7394 #6587ae #7ea0c1 #92afb5 #bbcfd9 #829097", light="#fbfaf8 #c4423c #4f8a2e #a36a00 #2f6fd0 #8d44b8 #1f8a94 #24262b #8a8f99")[a.theme].split()
C = (C + C)[:16]
def shoot(page):
    x = tempfile.mkdtemp(prefix='aw-shot-'); os.makedirs(x + '/cache/wal'); os.makedirs(x + '/c/allwrite')
    shutil.copytree(os.path.dirname(os.path.realpath(a.file)), x + '/doc', ignore=shutil.ignore_patterns('*.js', '*.py'))
    open(x + '/c/allwrite/config.toml', 'w').write(a.config)
    json.dump(dict(special=dict(background=C[0], foreground=C[7], cursor=C[7]), colors={f'color{i}': v for i, v in enumerate(C)}), open(x + '/cache/wal/colors.json', 'w'))
    # Page by page through the scroller, so heights are measured on the way.
    open(x + '/js', 'w').write(f"(async () => {{ const s = allwrite.view.scrollDOM, wait = (ms) => new Promise((r) => setTimeout(r, ms)); {a.js}\n; for (let i = 1; i < {page}; i++) {{ s.scrollTop = i * (s.clientHeight - 60); await wait(250) }} }})()")
    out = os.path.realpath(a.out) + (f'-{page}.png' if a.pages > 1 or a.first > 1 else '.png')
    open(x + '/run.sh', 'w').write(f'''#!/bin/bash
export XDG_CONFIG_HOME={x}/c XDG_STATE_HOME={x}/s XDG_DATA_HOME={x}/d XDG_CACHE_HOME={x}/cache ALLWRITE_SNAPSHOT='{out}' ALLWRITE_SNAPSHOT_DELAY={3000 + page * 600} ALLWRITE_EVAL="$(cat {x}/js)"
echo $$ > {x}/pid
exec {a.bin} "{x}/doc/{os.path.basename(a.file)}" > {x}/log 2>&1
'''); os.chmod(x + '/run.sh', 0o755)
    w, h = a.size.split('x')
    sp.run(['hyprctl', 'eval', f'hl.exec_cmd("{x}/run.sh", {{ workspace = "9 silent", render_unfocused = true, float = true, size = {{ {w}, {h} }} }})'], stdout=sp.DEVNULL)
    end = time.time() + 20
    while time.time() < end and 'snapshot' not in (open(x + '/log').read() if os.path.exists(x + '/log') else ''): time.sleep(.1)
    try: os.kill(int(open(x + '/pid').read()), 15)
    except ProcessLookupError: pass
    time.sleep(.3); shutil.rmtree(x, ignore_errors=True)
for p in range(a.first, a.first + a.pages): shoot(p)
