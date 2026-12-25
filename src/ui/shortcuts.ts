// Keyboard shortcut sheet (Ctrl+/): every bound command, grouped, with the user's overrides applied.

import { all, get } from '../commands'
import { keysFor } from '../keymap'
import { app } from '../state'
import { h } from './dom'
import { openOverlay } from './overlay'

const GROUPS: Array<[string, string[]]> = [
  ['File', ['new', 'open', 'open-recent', 'save', 'save-as', 'quit']],
  ['Edit', ['undo', 'redo', 'find', 'replace', 'paste-image']],
  ['Text', ['bold', 'italic', 'strike', 'code', 'link', 'h1', 'h2', 'h3', 'normal']],
  ['Blocks', ['bullet', 'ordered', 'task', 'quote', 'codeblock', 'image']],
  ['Go to', ['outline', 'goto-line']],
  ['View', ['source', 'focus', 'line-numbers', 'zoom-in', 'zoom-out', 'zoom-reset']],
  ['App', ['menu', 'palette', 'settings', 'shortcuts']],
]

/** Built into the editor itself rather than the command registry. */
const EDITOR_KEYS: Array<[string, string]> = [
  ['Indent, outdent', 'Tab, Shift+Tab'],
  ['Move line up, down', 'Alt+↑, Alt+↓'],
  ['Copy line up, down', 'Shift+Alt+↑, ↓'],
  ['Select next match', 'Ctrl+D'],
  ['Next, previous match', 'F3, Shift+F3'],
  ['Open a link', 'Ctrl+click'],
]

export function openShortcuts(): void {
  const listed = new Set(GROUPS.flatMap(([, ids]) => ids))
  const rows = (ids: string[]) =>
    ids.flatMap((id): Array<[string, string]> => {
      const c = get(id)
      const keys = c && keysFor(c, app.config.keys)
      return keys ? [[c.label.replace(/…$/, ''), keys]] : []
    })
  const sections: Array<[string, Array<[string, string]>]> = [
    ...GROUPS.map(([title, ids]): [string, Array<[string, string]>] => [title, rows(ids)]),
    // Anything the user bound in config.toml that the groups above do not name.
    ['Other', rows(all().map((c) => c.id).filter((id) => !listed.has(id)))],
    ['In the text', EDITOR_KEYS],
  ]
  const columns = h(
    'div',
    'columns',
    ...sections
      .filter(([, r]) => r.length)
      .map(([title, r]) => h('section', '', h('h3', '', title), ...r.map(([label, keys]) => h('div', 'shortcut', h('span', 'label', label), h('span', 'hint', keys))))),
  )
  const sheet = h('div', 'sheet', columns)
  sheet.tabIndex = -1
  openOverlay('shortcuts', h('div', 'shortcuts', h('h2', '', 'Keyboard shortcuts'), sheet, h('p', 'note', 'Change any of these under [keys] in ~/.config/allwrite/config.toml')))
  sheet.focus() // arrow and page keys scroll
}
