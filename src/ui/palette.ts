// Command palette, also reused as a generic searchable picker (fonts, recent files, headings).

import { all } from '../commands'
import { keysFor } from '../keymap'
import { app } from '../state'
import { h } from './dom'
import { icon } from './icons'
import { openOverlay } from './overlay'

export interface Item {
  label: string
  hint?: string
  icon?: string
  /** Indentation level (headings). */
  depth?: number
  run: () => unknown
}

/** Subsequence match; higher is better, -1 is no match. */
export function fuzzyScore(query: string, text: string): number {
  if (!query) return 0
  const q = query.toLowerCase(), t = text.toLowerCase()
  const idx = t.indexOf(q)
  if (idx >= 0) return 1000 - idx - (t.length - q.length) * 0.01 + (idx === 0 || /\W/.test(t[idx - 1]) ? 50 : 0)
  let score = 0, ti = 0, streak = 0
  for (const ch of q) {
    if (ch === ' ') continue
    const found = t.indexOf(ch, ti)
    if (found < 0) return -1
    streak = found === ti ? streak + 1 : 0
    score += 1 + streak * 2 + (found === 0 || /\W/.test(t[found - 1]) ? 4 : 0) - (found - ti) * 0.05
    ti = found + 1
  }
  return score
}

export function filterItems<T extends { label: string }>(items: T[], query: string, limit = 60): T[] {
  if (!query.trim()) return items.slice(0, limit)
  return items
    .map((item, i) => ({ item, i, s: fuzzyScore(query.trim(), item.label) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.item)
}

interface PickerOptions {
  limit?: number
  /** Row to start on. */
  start?: number
  onClose?: () => void
}

/** Returns a function that adds rows that were not ready yet when the picker opened. */
export function openPicker(kind: string, items: Item[], hint: string, opts: PickerOptions = {}): (more: Item[]) => void {
  const input = h('input')
  input.placeholder = hint
  input.spellcheck = false
  const list = h('div', 'list')
  const close = openOverlay(kind, h('div', 'picker', h('div', 'picker-top', icon('search', 17), input), list), opts.onClose)

  let shown: Item[] = []
  let rows: HTMLElement[] = []
  let at = 0
  const choose = (i: number) => {
    const item = shown[i]
    if (!item) return
    close()
    item.run()
  }
  const light = (i: number, scroll = true) => {
    rows[at]?.classList.remove('on')
    at = i
    rows[at]?.classList.add('on')
    if (scroll) rows[at]?.scrollIntoView({ block: 'nearest' })
  }
  const render = (start = 0) => {
    shown = filterItems(items, input.value, opts.limit)
    // Labels line up, whether or not their row has an icon.
    const icons = items.some((i) => i.icon)
    rows = shown.map((item) => {
      const row = h('div', 'row', icons && icon(item.icon ?? '', 16), h('span', 'label', item.label), h('span', 'hint', item.hint))
      if (item.depth) row.style.paddingLeft = `${12 + Math.min(item.depth, 8) * 16}px`
      return row
    })
    list.replaceChildren(...(rows.length ? rows : [h('div', 'none', 'Nothing matches')]))
    light(Math.min(start, Math.max(0, rows.length - 1)))
  }

  const rowAt = (e: Event) => rows.indexOf((e.target as HTMLElement).closest<HTMLElement>('.row')!)
  // Only a real move picks a row: the list scrolling under a still pointer does not.
  list.onmousemove = (e) => {
    if (!e.movementX && !e.movementY) return
    const i = rowAt(e)
    if (i >= 0 && i !== at) light(i, false)
  }
  list.onmousedown = (e) => e.preventDefault() // the focus stays in the field
  list.onclick = (e) => choose(rowAt(e))
  input.oninput = () => render()
  input.onkeydown = (e) => {
    const n = rows.length
    const step = { ArrowDown: 1, ArrowUp: -1, Tab: e.shiftKey ? -1 : 1, PageDown: 8, PageUp: -8 }[e.key]
    if (step && n) light(Math.abs(step) === 1 ? (at + step + n) % n : Math.max(0, Math.min(n - 1, at + step)))
    else if (e.key === 'Enter' && !e.isComposing) choose(at)
    else if (!step) return
    e.preventDefault()
  }
  render(opts.start)
  input.focus()
  return (more) => {
    if (!input.isConnected) return
    items = [...items, ...more]
    render(at)
  }
}

export function openPalette(): (more: Item[]) => void {
  const items = all()
    .filter((c) => !c.hidden && (c.enabled?.() ?? true))
    .map((c) => ({ label: c.label, hint: keysFor(c, app.config.keys), icon: c.icon, run: c.run }))
  return openPicker('palette', items, 'Type a command')
}
