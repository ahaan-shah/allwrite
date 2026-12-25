#!/usr/bin/env python3
"""File safety in the real app: saves, outside changes, deletions, autosave, closing.
Usage: tests/harness/safety.py [binary]

Runs on Hyprland workspace 9 without switching to it, with its own config and state folders under /tmp.
The page runs a script (ALLWRITE_EVAL); where that calls disk('x'), the matching step here changes the files."""
import json, os, shutil, subprocess as sp, sys, tempfile, time
REPO = os.path.realpath(os.path.dirname(__file__) + '/../..')
BIN = os.path.realpath(sys.argv[1] if len(sys.argv) > 1 else REPO + '/src-tauri/target/release/allwrite')

LIB = r'''
const v = () => allwrite.view, wait = (ms) => new Promise((r) => setTimeout(r, ms)), inv = __TAURI_INTERNALS__.invoke
const title = (value) => inv('plugin:window|set_title', { label: 'main', value })
let n = 0
const disk = async (name) => { const go = 'GO' + ++n; await title('STEP ' + name); while (!(await inv('recent_files')).some((p) => p.endsWith('/' + go))) await wait(30) }
const until = async (what, f) => { for (let i = 0; i < 100; i++) { if (f()) return; await wait(50) } throw 'timed out: ' + what }
const type = (text) => v().dispatch({ changes: { from: v().state.doc.length, insert: text }, userEvent: 'input.type' })
const text = () => v().state.doc.toString()
const key = (k, o = {}) => (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: k, code: 'Key' + k.toUpperCase(), ctrlKey: true, bubbles: true, cancelable: true, ...o }))
const notice = () => { const e = document.getElementById('notice'); return e.hidden ? '' : e.textContent }
const click = (label) => { const b = [...document.querySelectorAll('#notice button, #overlay button')].find((b) => b.textContent === label); if (!b) throw 'no button ' + label; b.click() }
const is = (what, a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw `${what}: ${JSON.stringify(a)} is not ${JSON.stringify(b)}` }
'''

def case(name, files, js, steps=None, open_='a.md', config='', check=None, closes=False):
    x = tempfile.mkdtemp(prefix='aw-safe-'); d = x + '/doc'
    os.makedirs(d); os.makedirs(x + '/c/allwrite'); os.makedirs(x + '/s/allwrite')
    if config: open(x + '/c/allwrite/config.toml', 'w').write(config)
    for f, b in files.items(): open(f'{d}/{f}', 'wb').write(b)
    open(x + '/js', 'w').write(LIB + 'async function main() {' + js + '}\nmain().then(() => "ok", (e) => "FAILED " + (e?.message ?? e)).then((r) => title("DONE " + r))')
    open(x + '/run.sh', 'w').write(f'''#!/bin/bash
export XDG_CONFIG_HOME={x}/c XDG_STATE_HOME={x}/s XDG_DATA_HOME={x}/d XDG_CACHE_HOME={x}/cache ALLWRITE_SNAPSHOT=/dev/null ALLWRITE_SNAPSHOT_DELAY=2400
export ALLWRITE_EVAL="$(cat {x}/js)"
echo $$ > {x}/pid
exec {BIN} {d}/{open_} > {x}/log 2>&1
'''); os.chmod(x + '/run.sh', 0o755)
    sp.run(['hyprctl', 'eval', f'hl.exec_cmd("{x}/run.sh", {{ workspace = "9 silent", render_unfocused = true }})'], stdout=sp.DEVNULL)
    time.sleep(.6); pid = int(open(x + '/pid').read()); go = 0; out = 'FAILED no answer'; end = time.time() + 40
    while time.time() < end:
        w = [c for c in json.loads(sp.run(['hyprctl', 'clients', '-j'], capture_output=True, text=True).stdout) if c['pid'] == pid]
        t = w[0]['title'] if w else ''
        if not w and closes and not os.path.exists(f'/proc/{pid}/exe'): out = 'ok'; break
        if t.startswith('DONE '): out = t[5:]; break
        if t.startswith('STEP '):
            steps[t[5:]](d); go += 1; open(f'{x}/s/GO{go}', 'w').close()
            json.dump([f'{x}/s/GO{i}' for i in range(1, go + 1)], open(x + '/s/allwrite/recent.json', 'w'))
            while [c for c in json.loads(sp.run(['hyprctl', 'clients', '-j'], capture_output=True, text=True).stdout) if c['pid'] == pid and c['title'] == t]:
                sp.run(['true']); time.sleep(.04)
                if time.time() > end: break
        time.sleep(.04)
    try: os.kill(pid, 15)
    except ProcessLookupError: pass
    if out == 'ok' and check:
        try: check(d)
        except AssertionError as e: out = f'FAILED on disk: {e}'
    print(f'{"ok    " if out == "ok" else "FAILED"} {name}{"" if out == "ok" else ": " + out[7:]}', flush=True)
    if out != 'ok': print('   ', open(x + '/log').read()[-300:].strip().replace('\n', '\n    '))
    time.sleep(.3); subprocess_clean(x)
    return out == 'ok'

def subprocess_clean(x):
    sp.run(['chmod', '-R', 'u+rwX', x]); shutil.rmtree(x, ignore_errors=True)

def on_disk(f, want):
    def go(d):
        got = open(f'{d}/{f}', 'rb').read()
        assert got == want, f'{f} is {got[:80]!r}, not {want[:80]!r}'
    return go

def write(f, b): return lambda d: open(f'{d}/{f}', 'wb').write(b)
SAVE = "key('s'); await until('saved', () => !allwrite.doc.dirty);"
AUTO = '[app]\nautosave = true\n'
KITCHEN = open(REPO + '/tests/harness/kitchen/kitchen-sink.md', 'rb').read() if os.path.exists(REPO + '/tests/harness/kitchen/kitchen-sink.md') else b'# x\n'
ok = True
def run(*a, **k):
    global ok
    ok = case(*a, **k) and ok

for label, body in {'LF': b'one\ntwo\n', 'CRLF': b'one\r\ntwo\r\n', 'no newline at the end': b'one\ntwo', 'byte order mark': b'\xef\xbb\xbf# one\r\ntwo', 'old Mac': b'one\rtwo\r', 'empty': b'', 'kitchen sink': KITCHEN}.items():
    run(f'saving without an edit changes nothing: {label}', {'a.md': body}, "key('s'); await wait(400)", check=on_disk('a.md', body))
    run(f'edit, undo, save changes nothing: {label}', {'a.md': body}, "type('x'); key('s'); await until('saved', () => !allwrite.doc.dirty); key('z'); await until('undone', () => allwrite.doc.dirty); " + SAVE, check=on_disk('a.md', body))
run('CRLF stays on new lines', {'a.md': b'one\r\ntwo'}, r"type('\nthree');" + SAVE, check=on_disk('a.md', b'one\r\ntwo\r\nthree'))
run('mixed line endings become the usual one', {'a.md': b'one\r\ntwo\r\nthree\nfour'}, "is('said so', /Mixed line endings/.test(document.getElementById('toast').textContent), true); type('!');" + SAVE, check=on_disk('a.md', b'one\r\ntwo\r\nthree\r\nfour!'))
run('not UTF-8: opens read-only, is never written', {'a.md': b'caf\xe9\n'}, "is('readonly', allwrite.doc.readonly, true); key('s'); await wait(300); key('b'); await wait(200)", config=AUTO, check=on_disk('a.md', b'caf\xe9\n'))

def linked(d):
    assert os.path.islink(d + '/link.md'), 'the link was replaced'
    on_disk('a.md', b'one!')(d); assert os.stat(d + '/a.md').st_mode & 0o777 == 0o640, oct(os.stat(d + '/a.md').st_mode)
run('symbolic link and permissions stay', {'a.md': b'one'}, "await disk('link'); await inv('read_file', { path: allwrite.doc.dir + '/link.md' }); allwrite.doc.path = allwrite.doc.dir + '/link.md'; type('!');" + SAVE,
    {'link': lambda d: (os.chmod(d + '/a.md', 0o640), os.symlink('a.md', d + '/link.md'))}, check=linked)
run('an outside change behind a link is noticed', {'a.md': b'one'}, "await disk('link'); await inv('read_file', { path: allwrite.doc.dir + '/link.md' }); allwrite.doc.path = allwrite.doc.dir + '/link.md'; await disk('change'); await until('reloaded', () => text() === 'theirs')",
    {'link': lambda d: (os.makedirs(d + '/sub'), os.rename(d + '/a.md', d + '/sub/r.md'), os.symlink('sub/r.md', d + '/link.md')), 'change': write('sub/r.md', b'theirs')})

run('read-only file: says so, keeps the text and the file', {'a.md': b'one'}, "await disk('lock'); type('!'); key('s'); await until('notice', () => /read-only/.test(notice())); is('dirty', allwrite.doc.dirty, true); await disk('unlock'); click('Try again'); await until('saved', () => !allwrite.doc.dirty)",
    {'lock': lambda d: os.chmod(d + '/a.md', 0o444), 'unlock': lambda d: (on_disk('a.md', b'one')(d), os.chmod(d + '/a.md', 0o644))}, check=on_disk('a.md', b'one!'))
run('folder gone: says so and keeps the text', {'a.md': b'one'}, "type('!'); await disk('rm'); await until('notice', () => /deleted or moved/.test(notice())); click('Save it again'); await until('notice', () => /does not exist/.test(notice())); is('text', text(), 'one!'); is('dirty', allwrite.doc.dirty, true); await disk('mk'); click('Try again'); await until('saved', () => !allwrite.doc.dirty)",
    {'rm': lambda d: shutil.rmtree(d), 'mk': lambda d: os.makedirs(d)}, check=on_disk('a.md', b'one!'))

run('outside change, nothing unsaved: reloads, cursor stays, undo brings back', {'a.md': b'one\ntwo\nthree'}, r"v().dispatch({ selection: { anchor: 9 } }); await disk('change'); await until('reloaded', () => text() === 'one\n2 and more\nthree'); is('cursor', v().state.sliceDoc(v().state.selection.main.head), 'hree'); is('dirty', allwrite.doc.dirty, false); key('z'); await until('undone', () => text() === 'one\ntwo\nthree'); is('dirty', allwrite.doc.dirty, true)",
    {'change': write('a.md', b'one\n2 and more\nthree')}, check=on_disk('a.md', b'one\n2 and more\nthree'))
run('outside change, unsaved edits: asks, and Ctrl+S does not replace it', {'a.md': b'one'}, "type('!'); await disk('change'); await until('notice', () => /another program/.test(notice())); key('s'); await wait(500); is('text', text(), 'one!'); await disk('same'); click('Keep mine');" + SAVE,
    {'change': write('a.md', b'theirs'), 'same': on_disk('a.md', b'theirs')}, check=on_disk('a.md', b'one!'))
run('outside change, unsaved edits: Reload, then undo has both', {'a.md': b'one'}, "type('!'); await disk('change'); await until('notice', () => notice()); click('Reload'); await until('reloaded', () => text() === 'theirs'); is('dirty', allwrite.doc.dirty, false); key('z'); await until('mine again', () => text() === 'one!')", {'change': write('a.md', b'theirs')}, check=on_disk('a.md', b'theirs'))
run('outside change put back: the notice goes', {'a.md': b'one'}, "type('!'); await disk('change'); await until('notice', () => notice()); await disk('back'); await until('gone', () => !notice());" + SAVE, {'change': write('a.md', b'theirs'), 'back': write('a.md', b'one')}, check=on_disk('a.md', b'one!'))
run('deleted outside: says so, keeps the text, saving brings it back', {'a.md': b'one'}, "await disk('rm'); await until('notice', () => /deleted/.test(notice())); is('dirty', allwrite.doc.dirty, true); is('text', text(), 'one');" + SAVE, {'rm': lambda d: os.remove(d + '/a.md')}, check=on_disk('a.md', b'one'))

run('autosave writes', {'a.md': b'one'}, "type('!'); await until('saved', () => !allwrite.doc.dirty)", config=AUTO, check=on_disk('a.md', b'one!'))
run('autosave does not run over an outside change', {'a.md': b'one'}, "type('!'); await disk('change'); await until('notice', () => /another program/.test(notice())); type('?'); await wait(2000)", {'change': write('a.md', b'theirs')}, config=AUTO, check=on_disk('a.md', b'theirs'))
run('autosave does not bring back a deleted file by itself', {'a.md': b'one'}, "await disk('rm'); await until('notice', () => notice()); type('!'); await wait(2000)", {'rm': lambda d: os.remove(d + '/a.md')}, config=AUTO, check=lambda d: None if not os.path.exists(d + '/a.md') else on_disk('a.md', b'')(d))
run('a reload does not make autosave write', {'a.md': b'one\r\n'}, "await disk('change'); await until('reloaded', () => text() === 'theirs'); await wait(1800); is('dirty', allwrite.doc.dirty, false)", {'change': write('a.md', b'theirs')}, config=AUTO, check=on_disk('a.md', b'theirs'))
run('autosave of one file never lands in the next', {'a.md': b'one'}, "await disk('nothing'); type('!'); key('r', { shiftKey: true }); await until('list', () => document.querySelector('.picker .row')); document.querySelector('.picker .row').click(); await until('opened', () => allwrite.doc.name === 'GO1'); await wait(1800); is('text', text(), '')",
    {'nothing': lambda d: None}, config=AUTO, check=on_disk('a.md', b'one!'))
run('typing during a save is kept and still unsaved', {'a.md': b'one'}, "type('!'); key('s'); await wait(0); type('?'); await until('first save', () => allwrite.saved.toString() === 'one!'); is('dirty', allwrite.doc.dirty, true); is('text', text(), 'one!?');" + SAVE, check=on_disk('a.md', b'one!?'))
run('many saves in a row end with the last text', {'a.md': b''}, "for (let i = 0; i < 30; i++) { type(i + ' '); key('s') }" + "await until('saved', () => !allwrite.doc.dirty && allwrite.saved.length === text().length); await wait(300)", check=on_disk('a.md', b' '.join(str(i).encode() for i in range(30)) + b' '))

ASK = "key('q'); await until('asks', () => document.querySelector('.dialog'));"
run('closing: Save saves and closes', {'a.md': b'one'}, "type('!');" + ASK + "click('Save'); await wait(9000); throw 'still open'", closes=True, check=on_disk('a.md', b'one!'))
run('closing: Discard closes and leaves the file', {'a.md': b'one'}, "type('!');" + ASK + "click('Discard'); await wait(9000); throw 'still open'", closes=True, check=on_disk('a.md', b'one'))
run('closing: Cancel stays', {'a.md': b'one'}, "type('!');" + ASK + "click('Cancel'); await wait(500); is('dirty', allwrite.doc.dirty, true)", check=on_disk('a.md', b'one'))
run('closing: a save that fails stays open', {'a.md': b'one'}, "await disk('lock'); type('!');" + ASK + "click('Save'); await until('notice', () => /read-only/.test(notice())); await wait(400)", {'lock': lambda d: os.chmod(d + '/a.md', 0o444)}, check=on_disk('a.md', b'one'))
run('closing with autosave: saves without asking', {'a.md': b'one'}, "type('!'); key('q'); await wait(9000); throw 'still open'", config=AUTO, closes=True, check=on_disk('a.md', b'one!'))
run('closing right after a change in the settings keeps it', {'a.md': b'one'}, "key('=', { code: 'Equal' }); key('q'); await wait(9000); throw 'still open'", closes=True, config='# mine\n[font]\nsize = 18 # big\n',
    check=lambda d: (lambda t: (_ for _ in ()).throw(AssertionError(t)) if t != '# mine\n[font]\nsize = 19 # big\n' else None)(open(d + '/../c/allwrite/config.toml').read()))
print('all ok' if ok else 'SOME FAILED'); sys.exit(not ok)
