// The layer above the document: one dialog, picker or menu at a time, plus the notice row and toasts.

import { app } from '../state'
import { h } from './dom'

interface Current {
  kind: string
  close: () => void
}
let current: Current | null = null
const layer = () => document.getElementById('overlay')!

/** What is open ('palette', 'settings', 'menu', 'ask', ...), or '' when nothing is. */
export function overlayKind(): string {
  return current?.kind ?? ''
}

/** Show `el` above the document. Escape or a click beside it closes it. Menus do not dim the page. */
export function openOverlay(kind: string, el: HTMLElement, onClose?: () => void): () => void {
  closeOverlay()
  const root = layer()
  el.classList.add('panel')
  root.replaceChildren(el)
  root.dataset.place = el.classList[0]
  root.hidden = false
  // Nothing behind the panel can be focused, clicked or typed into.
  document.getElementById('app')!.inert = true
  const me: Current = {
    kind,
    close: () => {
      if (current !== me) return
      current = null
      root.hidden = true
      root.replaceChildren()
      document.getElementById('app')!.inert = false
      app.view?.focus()
      onClose?.()
    },
  }
  current = me
  return me.close
}

export function closeOverlay(): void {
  current?.close()
}

export function initOverlay(): void {
  const root = layer()
  root.addEventListener('mousedown', (e) => {
    if (e.target !== root) return
    e.preventDefault()
    closeOverlay()
  })
  // On the document: a click on empty panel space can leave nothing focused.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !current) return
    e.preventDefault()
    e.stopPropagation()
    closeOverlay()
  }, true)
}

export function pillButton(label: string, onClick: () => void, primary = false): HTMLButtonElement {
  const b = h('button', primary ? 'pill-btn primary' : 'pill-btn', label)
  b.type = 'button'
  b.onclick = onClick
  return b
}

/** Ask with a set of buttons; resolves to the chosen value, or null when dismissed. */
export function ask<T extends string>(message: string, choices: Array<{ label: string; value: T; primary?: boolean }>): Promise<T | null> {
  return new Promise((resolve) => {
    let result: T | null = null
    const buttons = h('div', 'dialog-buttons')
    const close = openOverlay('ask', h('div', 'dialog', h('p', '', message), buttons), () => resolve(result))
    for (const c of choices) {
      buttons.append(
        pillButton(c.label, () => {
          result = c.value
          close()
        }, c.primary),
      )
    }
    buttons.addEventListener('keydown', (e) => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
      if (!step) return
      const all = [...buttons.children] as HTMLElement[]
      all[(all.indexOf(document.activeElement as HTMLElement) + step + all.length) % all.length].focus()
    })
    buttons.querySelector<HTMLElement>('.primary')?.focus()
  })
}

/** Ask for one line of text; resolves to null when dismissed. */
export function prompt(message: string, hint: string): Promise<string | null> {
  return new Promise((resolve) => {
    let result: string | null = null
    const input = h('input', 'field')
    input.placeholder = hint
    input.spellcheck = false
    const close = openOverlay('prompt', h('div', 'dialog', h('p', '', message), input), () => resolve(result))
    input.onkeydown = (e) => {
      if (e.key !== 'Enter') return
      e.preventDefault()
      result = input.value
      close()
    }
    input.focus()
  })
}

/** A row between the top bar and the document, for things that need an answer but do not block. */
export function showNotice(message: string, actions: Array<{ label: string; run: () => void }>): void {
  const el = document.getElementById('notice')!
  el.replaceChildren(
    h('span', '', message),
    ...actions.map((a) =>
      pillButton(a.label, () => {
        hideNotice()
        a.run()
      }),
    ),
  )
  el.hidden = false
}

export function hideNotice(): void {
  document.getElementById('notice')!.hidden = true
}

let toastTimer = 0
export function toast(message: string): void {
  const el = document.getElementById('toast')!
  el.textContent = message
  el.hidden = false
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => (el.hidden = true), Math.max(1800, message.length * 55))
}
