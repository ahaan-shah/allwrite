// Small menus that hang below a top-bar button: the main menu, the format menu, heading levels.

import { type Command, get, run } from '../commands'
import { keysFor } from '../keymap'
import { app } from '../state'
import { h } from './dom'
import { icon } from './icons'
import { closeOverlay, openOverlay } from './overlay'

export const MAIN_MENU = [
  ['new', 'open', 'open-recent', 'save', 'save-as'],
  ['outline', 'find', 'source', 'focus'],
  ['palette', 'shortcuts', 'settings'],
]
export const FORMAT_MENU = [
  ['bold', 'italic', 'strike', 'code', 'link'],
  ['bullet', 'ordered', 'task', 'quote'],
  ['codeblock', 'table', 'image', 'rule'],
]
export const HEADING_MENU = [['h1', 'h2', 'h3', 'normal']]

/** Open a menu of command ids (in groups) below the button that runs `anchorCmd`. */
export function openMenu(kind: string, groups: string[][], anchorCmd: string): void {
  const rows: HTMLElement[] = []
  const box = h('div', 'menu')
  box.tabIndex = -1
  box.setAttribute('role', 'menu')
  for (const group of groups) {
    const cmds = group.map(get).filter((c): c is Command => !!c && (c.enabled?.() ?? true))
    if (!cmds.length) continue
    if (rows.length) box.append(h('div', 'menu-gap'))
    for (const c of cmds) {
      const row = h('div', 'row', icon(c.icon ?? '', 16), h('span', 'label', c.label), c.checked?.() && icon('check', 15), h('span', 'hint', keysFor(c, app.config.keys)))
      row.setAttribute('role', 'menuitem')
      row.dataset.id = c.id
      rows.push(row)
      box.append(row)
    }
  }

  let at = -1
  const light = (i: number) => {
    if (i === at) return
    rows[at]?.classList.remove('on')
    at = i
    rows[at]?.classList.add('on')
  }
  const pick = (i: number) => {
    const id = rows[i]?.dataset.id
    if (!id) return
    closeOverlay()
    run(id)
  }
  const rowAt = (e: Event) => rows.indexOf((e.target as HTMLElement).closest<HTMLElement>('.row')!)
  // One handler decides which row is lit, so entering a row can never race with leaving another.
  box.onmousemove = (e) => light(rowAt(e))
  box.onmouseleave = () => light(-1)
  box.onclick = (e) => pick(rowAt(e))
  box.onkeydown = (e) => {
    const n = rows.length
    if (e.key === 'ArrowDown' || e.key === 'Tab' && !e.shiftKey) light((at + 1) % n)
    else if (e.key === 'ArrowUp' || e.key === 'Tab') light(at < 0 ? n - 1 : (at - 1 + n) % n)
    else if (e.key === 'Home') light(0)
    else if (e.key === 'End') light(n - 1)
    else if (e.key === 'Enter' || e.key === ' ') pick(at)
    else return
    e.preventDefault()
    rows[at]?.scrollIntoView({ block: 'nearest' })
  }

  openOverlay(kind, box)
  // Below its button when that is on screen, else (focus mode, narrow window) in the corner.
  const r = document.querySelector(`#topbar [data-cmd="${anchorCmd}"]`)?.getBoundingClientRect()
  const right = r?.width ? innerWidth - r.right - 4 : 10
  box.style.right = `${Math.max(10, Math.min(right, innerWidth - box.offsetWidth - 10))}px`
  box.style.top = `${r?.width ? r.bottom + 6 : 10}px`
  box.focus()
}
