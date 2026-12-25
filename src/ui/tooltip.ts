// Themed tooltips for anything with data-tip (and data-key for its shortcut).

import { h } from './dom'

const DELAY = 550

export function initTooltips(): void {
  const text = h('span')
  const key = h('span', 'tip-key')
  const tip = h('div', '', text, key)
  tip.id = 'tooltip'
  tip.hidden = true
  document.body.append(tip)
  let timer = 0
  let target: HTMLElement | null = null

  const hide = () => {
    clearTimeout(timer)
    target = null
    tip.hidden = true
  }
  const show = () => {
    if (!target?.isConnected) return
    text.textContent = target.dataset.tip!
    key.textContent = target.dataset.key ?? ''
    tip.hidden = false
    const r = target.getBoundingClientRect()
    const w = tip.offsetWidth, height = tip.offsetHeight
    const below = r.bottom + 6
    tip.style.left = `${Math.max(6, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 6))}px`
    tip.style.top = `${below + height > innerHeight ? r.top - height - 6 : below}px`
  }
  document.addEventListener('mouseover', (e) => {
    const el = (e.target as HTMLElement).closest?.<HTMLElement>('[data-tip]') ?? null
    if (el === target) return
    const shown = !tip.hidden
    hide()
    if (!el?.dataset.tip) return
    target = el
    // Going from button to button while a tip is up switches at once.
    if (shown) show()
    else timer = window.setTimeout(show, DELAY)
  })
  document.addEventListener('mouseleave', hide)
  document.addEventListener('mousedown', hide, true)
  document.addEventListener('keydown', hide, true)
  window.addEventListener('blur', hide)
}
