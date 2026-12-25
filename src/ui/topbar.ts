// Top bar: undo / redo, the document's name in a pill with its word count and cursor position, then a few commands.

import { redoDepth, undoDepth } from '@codemirror/commands'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { get, run } from '../commands'
import { homeShort } from '../doc'
import { keysFor } from '../keymap'
import { countWords, readingTime } from '../stats'
import { app, on } from '../state'
import { h, iconButton } from './dom'

const LEFT = ['undo', 'redo']
const FORMAT = ['heading', 'bold', 'italic', 'link', 'format']
const RIGHT = ['find', 'source', 'menu']

export function initTopbar(): void {
  const buttons = new Map<string, HTMLButtonElement>()
  const group = (cls: string, ids: string[]) =>
    h(
      'div',
      `group ${cls}`,
      ...ids.map((id) => {
        const cmd = get(id)!
        const b = iconButton(cmd.icon!, cmd.label, () => run(id))
        b.dataset.cmd = id
        buttons.set(id, b)
        return b
      }),
    )

  // Where you are: folder and name.
  const dir = h('bdi')
  const folder = h('span', 'folder', dir)
  const name = h('span', 'name')
  const dot = h('button', 'dot')
  dot.setAttribute('aria-label', 'Unsaved changes')
  dot.onclick = (e) => {
    e.stopPropagation()
    run('save')
  }
  const flag = h('span', 'flag')
  const words = h('span', 'words')
  const pos = h('button', 'pos')
  pos.onclick = (e) => {
    e.stopPropagation()
    run('goto-line')
  }
  const pill = h('div', 'pill', h('span', 'where', folder, name, dot), flag, words, pos)
  // A click opens recent files; a drag moves the window.
  let press: MouseEvent | null = null
  pill.onmousedown = (e) => {
    e.preventDefault()
    press = e.button === 0 && !(e.target as HTMLElement).closest('button') ? e : null
  }
  pill.onmousemove = (e) => {
    if (!press || Math.hypot(e.clientX - press.clientX, e.clientY - press.clientY) < 5) return
    press = null
    void getCurrentWindow().startDragging()
  }
  pill.onmouseup = () => {
    if (press) run('open-recent')
    press = null
  }
  pill.onmouseleave = () => (press = null)

  document.getElementById('topbar')!.append(group('history', LEFT), pill, group('format', FORMAT), group('', RIGHT))

  const set = (el: HTMLElement, text: string) => {
    if (el.textContent !== text) el.textContent = text
  }
  const showDoc = () => {
    const d = app.doc
    set(dir, homeShort(d.dir))
    folder.hidden = !d.path
    set(name, d.name)
    pill.dataset.tip = d.path ? d.path : ''
    dot.hidden = !d.dirty
    set(flag, d.readonly ? 'Read-only' : '')
    document.body.dataset.mode = d.mode
  }
  let shown = -1
  const showWords = () => {
    const doc = app.view.state.doc
    if (app.doc.mode === 'code') {
      shown = -1
      set(words, `${doc.lines.toLocaleString()} ${doc.lines === 1 ? 'line' : 'lines'}`)
      return
    }
    const n = app.words < 0 ? (app.words = countWords(doc.toString())) : app.words
    if (n !== shown) set(words, `${n.toLocaleString()} ${n === 1 ? 'word' : 'words'}`)
    shown = n
  }
  words.onmouseover = () => {
    const chars = `${app.view.state.doc.length.toLocaleString()} characters`
    words.dataset.tip = app.doc.mode === 'code' ? chars : `${chars}, ${readingTime(app.words)} to read`
  }
  const showCursor = () => {
    const state = app.view.state
    const head = state.selection.main.head
    const line = state.doc.lineAt(head)
    set(pos, `${line.number}:${head - line.from + 1}`)
    buttons.get('undo')!.disabled = !undoDepth(state)
    buttons.get('redo')!.disabled = !redoDepth(state)
    // A huge file is counted when it opens; after that every change is counted by itself.
    showWords()
  }
  const showKeys = () => {
    for (const [id, b] of buttons) {
      const cmd = get(id)!
      b.dataset.tip = cmd.label.replace(/…$/, '')
      b.dataset.key = keysFor(cmd, app.config.keys)
    }
    pos.dataset.tip = 'Go to line'
    pos.dataset.key = keysFor(get('goto-line')!, app.config.keys)
    dot.dataset.tip = 'Not saved yet. Save'
    dot.dataset.key = keysFor(get('save')!, app.config.keys)
  }
  on('doc', showDoc)
  on('cursor', showCursor)
  on('mode', () => {
    showDoc()
    buttons.get('source')!.classList.toggle('on', app.sourceMode)
    showWords()
  })
  on('config', showKeys)
  showKeys()
}
