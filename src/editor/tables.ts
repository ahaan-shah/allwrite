// GFM tables: shown as a real table when the cursor is outside, raw text when it is inside.
// Block widgets that span lines must come from a StateField, not a ViewPlugin.

import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { type EditorState, type Range, StateField } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view'
import type { Tree } from '@lezer/common'
import { eachBlock } from './blocks'
import { ImageWidget, imageCtx, releaseImages } from './images'

export type Align = '' | 'left' | 'center' | 'right'

export interface Table {
  head: string[]
  align: Align[]
  rows: string[][]
}

/** Split one table row into cells. Pipes inside backticks or escaped with \ do not split. */
export function splitRow(line: string): string[] {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1)
  const cells: string[] = []
  let cur = ''
  let tick = 0
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (ch === '\\' && s[i + 1] === '|') {
      cur += '|'
      i++
    } else if (ch === '`') {
      let n = 1
      while (s[i + n] === '`') n++
      tick = tick === 0 ? n : tick === n ? 0 : tick
      cur += '`'.repeat(n)
      i += n - 1
    } else if (ch === '|' && tick === 0) {
      cells.push(cur.trim())
      cur = ''
    } else cur += ch
  }
  cells.push(cur.trim())
  return cells
}

export function parseTable(text: string): Table | null {
  const lines = text.split('\n').filter((l) => l.trim())
  if (lines.length < 2) return null
  const head = splitRow(lines[0])
  const delim = splitRow(lines[1])
  if (!delim.every((d) => /^:?-+:?$/.test(d))) return null
  const align = delim.map((d): Align => (d.startsWith(':') && d.endsWith(':') ? 'center' : d.endsWith(':') ? 'right' : d.startsWith(':') ? 'left' : ''))
  const rows = lines.slice(2).map(splitRow)
  return { head, align, rows }
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** A small inline Markdown renderer for table cells: code, bold, italic, strike, links. */
export function renderInline(src: string): string {
  // Finished pieces wait in here, so the rules after them do not find marks inside an address or code.
  const held: string[] = []
  const hold = (html: string) => `\u0000${held.push(html) - 1}\u0000`
  let s = src.replace(/(`+)(.+?)\1/g, (_, __, code: string) => hold(`<code class="cm-inline-code">${esc(code.trim())}</code>`))
  s = esc(s)
  s = s.replace(/!\[([^\]]*)\]\((&lt;.*?&gt;|[^)\s]*)(?:\s+&quot;[^&]*&quot;)?\)/g, (_, alt: string, url: string) => hold(`<span class="cm-cell-image" data-src="${url}" data-alt="${alt}"></span>`))
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (_, text: string, url: string) => `${hold(`<span class="cm-link" data-url="${url}">`)}${text}</span>`)
  s = s.replace(/\bhttps?:\/\/[^\s<\u0000]+/g, (url) => hold(`<span class="cm-link" data-url="${url}">${url}</span>`))
  s = s.replace(/\*\*(.+?)\*\*|__(.+?)__/g, (_, a, b) => `<strong>${a ?? b}</strong>`)
  s = s.replace(/(^|[^*\w])\*(?!\s)(.+?)\*(?!\w)|(^|\W)_(?!\s)(.+?)_(?!\w)/g, (_, p1, a, p2, b) => `${p1 ?? p2}<em>${a ?? b}</em>`)
  s = s.replace(/~~(.+?)~~/g, '<del>$1</del>')
  s = s.replace(/\\([\\`*_{}[\]()#+\-.!|~])/g, '$1')
  s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => held[Number(i)])
  // Only very long words may be broken; the others keep their column wide enough.
  return s.replace(/(^|>)([^<]*)/g, (_, tag: string, text: string) => tag + text.replace(/\S{28,}/g, '<span class="long">$&</span>'))
}

export class TableWidget extends WidgetType {
  /** What its pictures depend on. */
  private readonly images = imageCtx.dir + imageCtx.remote
  constructor(readonly source: string, readonly table: Table) {
    super()
  }

  current(): boolean {
    return this.images === imageCtx.dir + imageCtx.remote
  }

  eq(o: TableWidget): boolean {
    return o.source === this.source && o.images === this.images
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'cm-table-widget'
    const t = this.table
    const cols = Math.max(t.head.length, ...t.rows.map((r) => r.length))
    const cell = (tag: 'th' | 'td', text: string | undefined, i: number) => {
      const align = t.align[i] ? ` style="text-align:${t.align[i]}"` : ''
      return `<${tag}${align}>${renderInline(text ?? '')}</${tag}>`
    }
    const row = (cells: string[], tag: 'th' | 'td') => `<tr>${Array.from({ length: cols }, (_, i) => cell(tag, cells[i], i)).join('')}</tr>`
    wrap.innerHTML = `<table><thead>${row(t.head, 'th')}</thead><tbody>${t.rows.map((r) => row(r, 'td')).join('')}</tbody></table>`
    for (const s of wrap.querySelectorAll<HTMLElement>('.cm-cell-image')) {
      s.replaceWith(new ImageWidget(s.dataset.src!, s.dataset.alt!, imageCtx.dir, imageCtx.remote).toDOM(view))
    }
    wrap.addEventListener('mousedown', (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.target as HTMLElement).closest('.cm-link')) return // live preview opens it
      e.preventDefault()
      // Clicking the table reveals its source, with the cursor at the end of the clicked row.
      const from = view.posAtDOM(wrap)
      const tr = (e.target as HTMLElement).closest('tr')
      const rowIndex = tr ? [...wrap.querySelectorAll('tr')].indexOf(tr) : 0
      const lineNo = view.state.doc.lineAt(from).number + (rowIndex === 0 ? 0 : rowIndex + 1)
      const line = view.state.doc.line(Math.min(lineNo, view.state.doc.lines))
      view.dispatch({ selection: { anchor: line.to } })
      view.focus()
    })
    return wrap
  }

  destroy(dom: HTMLElement): void {
    releaseImages(dom)
  }

  ignoreEvent(e: Event): boolean {
    // Let the editor see Ctrl+click so live preview can open links; everything else is ours.
    return !(e instanceof MouseEvent && (e.ctrlKey || e.metaKey))
  }
}

interface Found {
  from: number
  to: number
  widget: TableWidget
}

/** Parsed tables by syntax node: a table is read once, not on every key pressed elsewhere. */
const parsed = new WeakMap<Tree, TableWidget | false>()

export function findTables(state: EditorState, tree: Tree): Found[] {
  const out: Found[] = []
  // Only top-level tables: those inside quotes or lists keep their raw form.
  eachBlock(tree, (name, block, start) => {
    if (name !== 'Table') return
    const from = state.doc.lineAt(start).from
    if (start !== from) return
    const to = state.doc.lineAt(start + block.length).to
    let widget = parsed.get(block)
    if (widget === undefined || (widget && !widget.current())) {
      const source = state.sliceDoc(from, to)
      const table = parseTable(source)
      parsed.set(block, (widget = table ? new TableWidget(source, table) : false))
    }
    if (widget) out.push({ from, to, widget })
  })
  return out
}

interface TableState {
  tree: Tree
  found: Found[]
  /** The found tables the selection does not touch. */
  shown: Found[]
  deco: DecorationSet
}

function build(state: EditorState, tree: Tree, found: Found[], old?: TableState): TableState {
  const sel = state.selection.ranges
  const shown = found.filter((t) => !sel.some((r) => r.from <= t.to && r.to >= t.from))
  const same = old && shown.length === old.shown.length && shown.every((t, i) => t.widget === old.shown[i].widget && t.from === old.shown[i].from)
  const deco = same ? old.deco : Decoration.set(shown.map((t) => Decoration.replace({ widget: t.widget, block: true, kind: 'table' }).range(t.from, t.to)))
  return { tree, found, shown, deco }
}

export const tables = StateField.define<TableState>({
  create(state) {
    const tree = ensureSyntaxTree(state, state.doc.length, 25) ?? syntaxTree(state)
    return build(state, tree, findTables(state, tree))
  },
  update(old, tr) {
    const tree = syntaxTree(tr.state)
    if (tr.docChanged || tree !== old.tree) return build(tr.state, tree, findTables(tr.state, tree), old)
    return tr.selection ? build(tr.state, tree, old.found, old) : old
  },
  provide: (f) => EditorView.decorations.from(f, (s) => s.deco),
})

/** For tests. */
export function tableDecorations(state: EditorState): Range<Decoration>[] {
  const out: Range<Decoration>[] = []
  const tree = ensureSyntaxTree(state, state.doc.length, 1000)!
  build(state, tree, findTables(state, tree)).deco.between(0, state.doc.length, (from, to, d) => void out.push(d.range(from, to)))
  return out
}
