// Two helpers that keep the interface code short.

import { icon } from './icons'

type Kid = Node | string | null | undefined | false

/** Create an element: h('div', 'row', child, 'text'). */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  if (cls) el.className = cls
  for (const k of kids) if (k) el.append(k)
  return el
}

/** A round, borderless icon button. It never takes the focus away from the editor. */
export function iconButton(name: string, label: string, onClick: () => void, size?: number): HTMLButtonElement {
  const b = h('button', 'icon-btn', icon(name, size))
  b.type = 'button'
  b.setAttribute('aria-label', label)
  b.dataset.tip = label
  b.onmousedown = (e) => e.preventDefault()
  b.onclick = onClick
  return b
}
