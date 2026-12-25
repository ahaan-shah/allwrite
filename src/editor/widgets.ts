// Small inline widgets used by live preview.

import type { ChangeSpec, EditorState } from '@codemirror/state'
import { type EditorView, WidgetType } from '@codemirror/view'

const BULLETS = ['•', '◦', '▪']

/** A list bullet; nested lists cycle through three glyphs. */
export class BulletWidget extends WidgetType {
  constructor(readonly level: number) {
    super()
  }
  eq(other: BulletWidget): boolean {
    return other.level === this.level
  }
  toDOM(): HTMLElement {
    const s = document.createElement('span')
    s.className = 'cm-li-box cm-bullet'
    s.textContent = BULLETS[this.level % BULLETS.length]
    return s
  }
  ignoreEvent(): boolean {
    return false
  }
}

/** Stands in for an opening code fence: just the language name, small and dim. */
export class FenceWidget extends WidgetType {
  constructor(readonly lang: string) {
    super()
  }
  eq(other: FenceWidget): boolean {
    return other.lang === this.lang
  }
  toDOM(): HTMLElement {
    const s = document.createElement('span')
    s.className = 'cm-fence-label'
    s.textContent = this.lang
    return s
  }
  ignoreEvent(): boolean {
    return false
  }
}

export class HrWidget extends WidgetType {
  eq(): boolean {
    return true
  }
  toDOM(): HTMLElement {
    const s = document.createElement('span')
    s.className = 'cm-hr'
    return s
  }
}

export class CheckboxWidget extends WidgetType {
  /** `boxed`: it takes the place of the bullet. */
  constructor(readonly checked: boolean, readonly boxed: boolean) {
    super()
  }
  eq(other: CheckboxWidget): boolean {
    return other.checked === this.checked && other.boxed === this.boxed
  }
  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('span')
    box.className = this.checked ? 'cm-checkbox checked' : 'cm-checkbox'
    box.setAttribute('role', 'checkbox')
    box.setAttribute('aria-checked', String(this.checked))
    box.addEventListener('mousedown', (e) => {
      e.preventDefault()
      const change = view.state.readOnly ? null : toggleTask(view.state, view.posAtDOM(box))
      if (change) view.dispatch({ changes: change })
    })
    if (!this.boxed) return box
    const s = document.createElement('span')
    s.className = 'cm-li-box'
    s.append(box)
    return s
  }
  ignoreEvent(e: Event): boolean {
    return (e.target as HTMLElement).classList.contains('cm-checkbox')
  }
}

/** The change that ticks or clears the first task marker at or after `pos` in its line. */
export function toggleTask(state: EditorState, pos: number): ChangeSpec | null {
  const line = state.doc.lineAt(pos)
  const m = /\[([ xX])\]/.exec(line.text.slice(pos - line.from))
  if (!m) return null
  const at = pos + m.index + 1
  return { from: at, to: at + 1, insert: m[1] === ' ' ? 'x' : ' ' }
}
