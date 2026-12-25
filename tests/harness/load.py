#!/usr/bin/env python3
"""Load test of one or more builds in the real app (workspace 9, own settings folders).
Usage: tests/harness/load.py [--runs N] [--memory] [--notes long,pictures] [binary ...]
Makes two notes in src-tauri/target/load (not in git): the kitchen-sink note repeated to 10,000 lines, and one with 200 pictures.
Prints, per build: the time of every step in load.js (ms), memory (PSS of the app and its WebKit processes, MB) before, at its
highest and 20 s after, processor time, and idle processor time. Builds take turns, so drift hits all of them."""
import argparse, json, os, re, shutil, statistics as st, subprocess as sp, time
R = os.path.realpath(os.path.dirname(__file__) + '/../..'); D = R + '/src-tauri/target/load'; K = R + '/tests/harness/kitchen'
a = argparse.ArgumentParser(); a.add_argument('--runs', type=int, default=1); a.add_argument('--notes', default='long,pictures'); a.add_argument('--memory', action='store_true', help='highest memory in each step'); a.add_argument('bin', nargs='*'); a = a.parse_args()
BINS = [os.path.realpath(b) for b in a.bin or [R + '/src-tauri/target/release/allwrite']]
TICK = os.sysconf('SC_CLK_TCK')

def make_notes():
    os.makedirs(D, exist_ok=True); shutil.copytree(K + '/img', D + '/img', dirs_exist_ok=True)
    note = open(K + '/kitchen-sink.md').read().split('---\n', 2)[2].rstrip('\n') + '\n```\n'   # without front matter, last block closed
    n = 10000 // note.count('\n') + 1
    open(D + '/long.md', 'w').write('\n'.join(note.replace('# Kitchen sink', f'# Kitchen sink {i}', 1) for i in range(n)))
    os.makedirs(D + '/pics', exist_ok=True)
    for i in range(200):
        f = f'{D}/pics/{i}.jpg'
        if not os.path.exists(f): sp.run(['magick', '-size', '1600x1000', f'gradient:hsl({i * 9 % 360},40%,35%)-hsl({i * 9 % 360 + 40},30%,65%)', '-fill', 'white', '-draw', f'circle {200 + i * 6},500 {200 + i * 6},{380 - i}', '-quality', '80', f], check=True)
    open(D + '/pictures.md', 'w').write('# Pictures\n\n' + '\n\n'.join(f'## Picture {i}\n\nSome words above the picture.\n\n![Picture {i}](pics/{i}.jpg)\n\n- one ![](img/tiny.png)\n- two' for i in range(200)) + '\n')

def tree(p):
    out = [p]
    for c in sp.run(['pgrep', '-P', str(p)], capture_output=True, text=True).stdout.split(): out += tree(int(c))
    return out
def pss(pids):
    t = 0
    for p in pids:
        try: t += int(re.search(r'^Pss:\s+(\d+)', open(f'/proc/{p}/smaps_rollup').read(), re.M)[1]) / 1024
        except (OSError, TypeError): pass
    return t
def cpu(pids):
    t = 0
    for p in pids:
        try: f = open(f'/proc/{p}/stat').read().rsplit(')', 1)[1].split(); t += int(f[11]) + int(f[12])
        except OSError: pass
    return t / TICK
def title(pid): return next((c['title'] for c in json.loads(sp.run(['hyprctl', 'clients', '-j'], capture_output=True, text=True).stdout) if c['pid'] == pid), '')

def run(binary, note, x):
    os.makedirs(x, exist_ok=True); file = f'{x}/{note}.md'; shutil.copy(f'{D}/{note}.md', file)
    for d in ('img', 'pics'):
        if not os.path.lexists(f'{x}/{d}'): shutil.copytree(f'{D}/{d}', f'{x}/{d}')
    before = open(file, 'rb').read()
    open(x + '/js', 'w').write(open(R + '/tests/harness/load.js').read() + "\n;main().catch((e) => 'ERROR ' + e + e.stack).then((r) => { for (let i = 0; i < 20; i++) setTimeout(() => __TAURI_INTERNALS__.invoke('plugin:window|set_title', { label: 'main', value: 'DONE ' + r }), i * 200) })")
    open(x + '/run.sh', 'w').write(f'''#!/bin/bash
export XDG_CONFIG_HOME={x}/c XDG_STATE_HOME={x}/s XDG_DATA_HOME={x}/d ALLWRITE_SNAPSHOT=/dev/null ALLWRITE_SNAPSHOT_DELAY=14000 ALLWRITE_EVAL="$(cat {x}/js)"
echo $$ > {x}/pid
exec {binary} {file} > {x}/log 2>&1
'''); os.chmod(x + '/run.sh', 0o755)
    if os.path.exists(x + '/pid'): os.unlink(x + '/pid')
    t0 = time.time()
    sp.run(['hyprctl', 'eval', f'hl.exec_cmd("{x}/run.sh", {{ workspace = "9 silent", render_unfocused = true, float = true, size = {{ 1100, 900 }} }})'], stdout=sp.DEVNULL)
    while not os.path.exists(x + '/pid'): time.sleep(.01)
    time.sleep(.05); pid = int(open(x + '/pid').read())
    while f'{note}.md' not in title(pid): time.sleep(.02)
    r = dict(open=round((time.time() - t0) * 1000)); time.sleep(4.5)
    r['mem_open'] = round(pss(tree(pid))); c0 = cpu(tree(pid)); peak = 0; step = 'open'; mem = {}; got = ''; end = time.time() + 600
    while time.time() < end:
        now = pss(tree(pid)); peak = max(peak, now); got = title(pid)
        if got.startswith('STEP '): step = got[5:]
        mem[step] = max(mem.get(step, 0), round(now))
        if got.startswith('DONE') or not os.path.exists(f'/proc/{pid}'): break
        time.sleep(.4)
    r['cpu_s'] = round(cpu(tree(pid)) - c0, 1); r['mem_peak'] = round(peak)
    if not got.startswith('DONE {'): r['failed'] = got or 'the app ended'
    else: r |= json.loads(got[5:])
    if a.memory: r['mem_by_step'] = mem
    time.sleep(20); r['mem_after'] = round(pss(tree(pid))); c = cpu(tree(pid)); time.sleep(20); r['idle_s_in_20'] = round(cpu(tree(pid)) - c, 2)
    r['file_same'] = open(file, 'rb').read() == before
    try: os.kill(pid, 15)
    except ProcessLookupError: pass
    time.sleep(1); return r

make_notes()
for note in a.notes.split(','):
    print(f'\n{note}.md: {sum(1 for _ in open(f"{D}/{note}.md"))} lines, {os.path.getsize(f"{D}/{note}.md") // 1024} KB', flush=True)
    res = [[] for _ in BINS]
    for _ in range(a.runs):
        for i, b in enumerate(BINS): res[i].append(run(b, note, f'{D}/run'))
    names = [k for r in res for k in r[0]]
    for k in dict.fromkeys(names):
        if k == 'mem_by_step':
            for s in dict.fromkeys(s for r in res for s in r[0][k]): print(f'  {s:14}' + ''.join(f'{r[0][k].get(s, "-"):>14}' for r in res))
            continue
        cells = []
        for r in res:
            vals = [x[k] for x in r if k in x]
            cells.append(str(round(st.median(vals), 2) if vals and all(type(y) in (int, float) for y in vals) else ' / '.join(map(str, vals)) or '-'))
        print(f'{k:16}' + ''.join(f'{c:>14}' for c in cells), flush=True)
