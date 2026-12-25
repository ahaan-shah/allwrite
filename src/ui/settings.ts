// Settings (Ctrl+,): fonts, size, spacing and the app toggles. Every change applies at once.

import { pickFont } from '../actions'
import { updateConfig } from '../doc'
import { app } from '../state'
import { h, iconButton } from './dom'
import { openOverlay } from './overlay'

interface Row {
  el: HTMLElement
  toggle?: () => void
  step?: (dir: number) => void
  /** Called once the row is on screen. */
  show?: () => void
}

function row(label: string, control: HTMLElement, act: Omit<Row, 'el'>): Row {
  const el = h('div', 'setting', h('span', 'label', label), control)
  el.tabIndex = 0
  el.onclick = (e) => {
    if (!(e.target as HTMLElement).closest('button')) act.toggle?.()
  }
  return { el, ...act }
}

function font(label: string, slot: 'text' | 'code'): Row {
  const choose = () => void pickFont(slot, openSettings)
  const b = h('button', 'value-btn', app.config.font[slot])
  b.tabIndex = -1
  b.onclick = choose
  return row(label, b, { toggle: choose })
}

function stepper(label: string, get: () => number, set: (v: number) => void, step: number, min: number, max: number, show: (v: number) => string = String): Row {
  const out = h('output', '', show(get()))
  const move = (dir: number) => {
    // Rounded: 1.6 + 0.1 must not become 1.7000000000000002 in the config file.
    set(Math.max(min, Math.min(max, Math.round((get() + dir * step) * 100) / 100)))
    out.textContent = show(get())
  }
  const less = iconButton('minus', `Less`, () => move(-1), 14)
  const more = iconButton('plus', `More`, () => move(1), 14)
  for (const b of [less, more]) {
    b.tabIndex = -1
    delete b.dataset.tip
  }
  return row(label, h('div', 'stepper', less, out, more), { step: move })
}

function toggle(label: string, get: () => boolean, set: (v: boolean) => void): Row {
  const knob = h('span', 'switch')
  const show = () => {
    knob.classList.toggle('on', get())
    r.el.setAttribute('aria-checked', String(get()))
  }
  const put = (v: boolean) => {
    if (v !== get()) set(v)
    show()
  }
  const r = row(label, knob, { toggle: () => put(!get()), step: (dir) => put(dir > 0) })
  r.el.setAttribute('role', 'switch')
  show()
  return r
}

/** A pill with a few choices; the chosen one sits on a thumb that slides over. */
function choice<T extends string>(label: string, options: Array<{ label: string; value: T }>, get: () => T, set: (v: T) => void): Row {
  const thumb = h('span', 'thumb')
  const cells = options.map((o) => {
    const b = h('button', '', o.label)
    b.tabIndex = -1
    b.onclick = () => put(o.value)
    return b
  })
  const seg = h('div', 'segmented', thumb, ...cells)
  const index = () => Math.max(0, options.findIndex((o) => o.value === get()))
  const show = () => {
    const i = index()
    cells.forEach((c, n) => c.classList.toggle('on', n === i))
    thumb.style.width = `${cells[i].offsetWidth}px`
    thumb.style.transform = `translateX(${cells[i].offsetLeft}px)`
  }
  const put = (v: T) => {
    if (v !== get()) set(v)
    show()
  }
  return row(label, seg, {
    step: (dir) => {
      const next = options[index() + dir]
      if (next) put(next.value)
    },
    show,
  })
}

export function openSettings(): void {
  const c = () => app.config
  const rows = [
    font('Text font', 'text'),
    font('Code font', 'code'),
    stepper('Text size', () => c().font.size, (v) => updateConfig((x) => (x.font.size = v)), 1, 9, 40),
    stepper('Line height', () => c().font.line_height, (v) => updateConfig((x) => (x.font.line_height = v)), 0.1, 1, 3, (v) => v.toFixed(Math.round(v * 100) % 10 ? 2 : 1)),
    stepper('Column width', () => c().font.column_width, (v) => updateConfig((x) => (x.font.column_width = v)), 4, 32, 200),
    choice('Colors', [{ label: 'System', value: 'system' }, { label: 'Light', value: 'light' }, { label: 'Dark', value: 'dark' }], () => c().app.mode, (v) => updateConfig((x) => (x.app.mode = v))),
    toggle('Line numbers', () => c().app.line_numbers, (v) => updateConfig((x) => (x.app.line_numbers = v))),
    toggle('Save automatically', () => c().app.autosave, (v) => updateConfig((x) => (x.app.autosave = v))),
    toggle('Load images from the web', () => c().app.remote_images, (v) => updateConfig((x) => (x.app.remote_images = v))),
  ]
  const list = h('div', 'list', ...rows.map((r) => r.el), h('p', 'note', 'More in ~/.config/allwrite/config.toml'))
  const panel = h('div', 'settings', h('h2', '', 'Settings'), list)
  panel.onkeydown = (e) => {
    const i = rows.findIndex((r) => r.el === document.activeElement)
    if (e.key === 'ArrowDown') rows[(i + 1) % rows.length].el.focus()
    else if (e.key === 'ArrowUp') rows[(i <= 0 ? rows.length : i) - 1].el.focus()
    else if (i >= 0 && (e.key === ' ' || e.key === 'Enter')) rows[i].toggle?.()
    else if (i >= 0 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) rows[i].step?.(e.key === 'ArrowRight' ? 1 : -1)
    else return
    e.preventDefault()
  }
  openOverlay('settings', panel)
  for (const r of rows) r.show?.()
  rows[0].el.focus({ preventScroll: true })
}
