// Find and replace: a pill that floats over the document's corner. The editor's search extension does the work.

import {
  SearchQuery, closeSearchPanel, findNext, findPrevious, getSearchQuery, openSearchPanel, replaceAll, replaceNext, setSearchQuery,
} from '@codemirror/search'
import type { EditorState } from '@codemirror/state'
import type { EditorView, Panel, ViewUpdate } from '@codemirror/view'
import { h, iconButton } from './dom'
import { icon } from './icons'
import { pillButton } from './overlay'

/** Counting stops here; "1000+" says enough. */
const MAX = 1000

/** Start and end of every match, up to MAX. */
export function allMatches(state: EditorState, query: SearchQuery): Array<[number, number]> {
  const out: Array<[number, number]> = []
  if (!query.valid) return out
  const cursor = query.getCursor(state)
  for (let m = cursor.next(); !m.done && out.length < MAX; m = cursor.next()) out.push([m.value.from, m.value.to])
  return out
}

let replaceRow: HTMLElement | null = null

/** Open the find bar, with its replace row when asked for. */
export function openFind(view: EditorView, replace: boolean): void {
  openSearchPanel(view) // the selected text, if any, is what it looks for
  if (!replace || !replaceRow || view.state.readOnly) return
  replaceRow.hidden = false
  if (getSearchQuery(view.state).search) replaceRow.querySelector('input')!.focus()
}

export function findPanel(view: EditorView): Panel {
  let matches: Array<[number, number]> = []
  let timer = 0
  let start = view.state.selection.main.from

  const input = h('input')
  input.placeholder = 'Find'
  input.setAttribute('main-field', 'true')
  const count = h('span', 'count')
  const flags = { caseSensitive: false, wholeWord: false, regexp: false }
  const flagButton = (name: keyof typeof flags, glyph: string, label: string) => {
    const b = iconButton(glyph, label, () => {
      flags[name] = !flags[name]
      b.classList.toggle('on', flags[name])
      search()
    }, 15)
    return b
  }
  const by = { caseSensitive: flagButton('caseSensitive', 'case', 'Match case'), wholeWord: flagButton('wholeWord', 'word', 'Whole words'), regexp: flagButton('regexp', 'regex', 'Regular expression') }
  const replacement = h('input')
  replacement.placeholder = 'Replace with'
  for (const f of [input, replacement]) f.spellcheck = false
  const step = (dir: 1 | -1) => {
    ;(dir === 1 ? findNext : findPrevious)(view)
    start = view.state.selection.main.from
  }
  const up = iconButton('up', 'Previous match', () => step(-1), 15)
  up.dataset.key = 'Shift+Enter'
  const down = iconButton('down', 'Next match', () => step(1), 15)
  down.dataset.key = 'Enter'
  const more = iconButton('replace', 'Replace', () => {
    second.hidden = !second.hidden
    ;(second.hidden ? input : replacement).focus()
  }, 15)
  const shut = iconButton('close', 'Close', () => closeSearchPanel(view), 14)
  const second = h('div', 'find-row', icon('replace', 15), replacement, pillButton('Replace', () => replaceNext(view)), pillButton('All', () => replaceAll(view)))
  second.hidden = true
  replaceRow = second
  more.hidden = view.state.readOnly
  const dom = h('div', 'find', h('div', 'find-row', icon('search', 15), input, count, by.caseSensitive, by.wholeWord, by.regexp, more, up, down, shut), second)

  const showCount = () => {
    const query = getSearchQuery(view.state)
    if (!query.search) return void (count.textContent = '')
    const { from, to } = view.state.selection.main
    const i = matches.findIndex((m) => m[0] === from && m[1] === to)
    const total = matches.length >= MAX ? `${MAX}+` : String(matches.length)
    count.textContent = !query.valid ? 'Not valid' : !matches.length ? 'None' : i < 0 ? total : `${i + 1} of ${total}`
  }
  const recount = () => {
    matches = allMatches(view.state, getSearchQuery(view.state))
    showCount()
  }
  const send = () =>
    view.dispatch({
      // Taken literally: "\n" typed in the field means a backslash and an n, except in a regular expression.
      effects: setSearchQuery.of(new SearchQuery({ search: input.value, replace: replacement.value, literal: !flags.regexp, ...flags })),
    })
  /** Show the first match from where the search began, while typing. */
  const search = () => {
    send()
    const next = matches.find((m) => m[0] >= start) ?? matches[0]
    if (next) view.dispatch({ selection: { anchor: next[0], head: next[1] }, scrollIntoView: true, userEvent: 'select.search' })
  }
  input.oninput = search
  input.onfocus = () => (start = view.state.selection.main.from)
  replacement.oninput = send
  dom.onkeydown = (e) => {
    if (e.key === 'Escape') closeSearchPanel(view)
    else if (e.key === 'Enter' && e.target === input && !e.isComposing) step(e.shiftKey ? -1 : 1)
    else if (e.key === 'Enter' && e.target === replacement && !e.isComposing) replaceNext(view)
    else if (e.key === 'F3') step(e.shiftKey ? -1 : 1)
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  const read = () => {
    const q = getSearchQuery(view.state)
    if (q.search !== input.value) input.value = q.search
    if (q.replace !== replacement.value) replacement.value = q.replace
    for (const k of ['caseSensitive', 'wholeWord', 'regexp'] as const) {
      flags[k] = q[k]
      by[k].classList.toggle('on', q[k])
    }
  }
  read()
  return {
    dom,
    top: true,
    mount: () => {
      input.focus()
      input.select()
      recount()
    },
    update: (u: ViewUpdate) => {
      const asked = u.transactions.some((t) => t.effects.some((e) => e.is(setSearchQuery)))
      if (asked) read()
      if (u.docChanged) {
        clearTimeout(timer)
        timer = window.setTimeout(recount, 200)
      } else if (asked) recount()
      else if (u.selectionSet) showCount()
    },
    destroy: () => {
      clearTimeout(timer)
      replaceRow = null
    },
  }
}
