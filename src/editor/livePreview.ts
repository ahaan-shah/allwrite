// Live preview: hide Markdown syntax and style the text, except where the cursor is.
// Only the visible part of the document is walked.

import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import type { EditorState, Range } from '@codemirror/state'
import { Decoration, type DecorationSet, type EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import type { SyntaxNode } from '@lezer/common'
import { ImageWidget, imageCtx } from './images'
import { BulletWidget, CheckboxWidget, FenceWidget, HrWidget } from './widgets'

const hideDeco = Decoration.replace({ kind: 'hide' })
const bulletDecos = [0, 1, 2].map((level) => Decoration.replace({ widget: new BulletWidget(level), kind: 'bullet' }))
const escaped = Decoration.mark({ class: 'cm-escaped', kind: 'escaped' })
const hrDeco = Decoration.replace({ widget: new HrWidget(), kind: 'hr' })
const inlineCode = Decoration.mark({ class: 'cm-inline-code', kind: 'code' })
// What stands before the text of a line in a list or quote (indent, quote marks, list marker) sits in a box
// of no net width, so text starts at one column per level and stays there whatever the box shows.
const boxNum = Decoration.mark({ class: 'cm-li-box cm-list-num', kind: 'num' })
const boxRaw = Decoration.mark({ class: 'cm-li-box', kind: 'indent' })
const boxCheck = [false, true].map((on) => Decoration.replace({ widget: new CheckboxWidget(on, true), kind: 'checkbox' }))
const inlineCheck = [false, true].map((on) => Decoration.replace({ widget: new CheckboxWidget(on, false), kind: 'checkbox' }))
const taskDone = Decoration.mark({ class: 'cm-task-done', kind: 'done' })

const lineCache = new Map<string, Decoration>()
function lineDeco(cls: string): Decoration {
  let d = lineCache.get(cls)
  if (!d) lineCache.set(cls, (d = Decoration.line({ class: cls, kind: 'line' })))
  return d
}

/** The indent of a line and the bars of the quotes it is in. `path`: its containers from the outside in, "L" a list
 *  item and "Q" a quote. */
const indents = new Map<string, Decoration>()
function indent(path: string, cls: string): Decoration {
  const key = path + cls
  let d = indents.get(key)
  if (d) return d
  const width = (p: string) => `calc(${p.split('L').length - 1} * var(--step) + ${p.split('Q').length - 1} * var(--quote-step))`
  const bars = [...path].flatMap((c, i) => (c === 'Q' ? [`linear-gradient(var(--chosen), var(--chosen)) ${width(path.slice(0, i))} 0 / 3px 100% no-repeat`] : []))
  const style = `--x: ${width(path)}` + (bars.length ? `; --bars: ${bars.join(', ')}` : '')
  d = Decoration.line({ class: cls + (bars.length ? ' cm-quote' : ''), attributes: { style }, kind: 'nest', path })
  indents.set(key, d)
  return d
}

/** Blocks that hold other blocks. */
const CONTAINERS = new Set(['BulletList', 'OrderedList', 'ListItem', 'Blockquote'])

/** A line inside lists and quotes. */
interface Row {
  path: string
  /** Start of the innermost container counted so far. */
  inner: number
  /** What stands before the text: from the start of the line to `to`. */
  from: number
  to: number
  mark: Decoration | null
  /** Where the list marker starts. */
  markAt: number
  /** Code and tables keep their own look and start at the text column. */
  code: boolean
}

/** Length of the leading white space of `text` that lies within `cols` columns. */
function indentTo(text: string, cols: number): number {
  let i = 0
  for (let at = 0; at < cols && (text[i] === ' ' || text[i] === '\t'); i++) at = text[i] === '\t' ? at + 4 - (at % 4) : at + 1
  return i
}

function children(node: SyntaxNode, name: string): SyntaxNode[] {
  const out: SyntaxNode[] = []
  for (let c = node.firstChild; c; c = c.nextSibling) if (c.name === name) out.push(c)
  return out
}

export interface Span {
  from: number
  to: number
}

/**
 * Decorations for the given visible ranges. Each decoration's `spec.kind` says what it does
 * ('hide', 'line', 'link', 'image', ...) so the logic can be tested without a DOM.
 */
export function buildDecorations(state: EditorState, visible: readonly Span[]): Range<Decoration>[] {
  const out: Range<Decoration>[] = []
  const doc = state.doc
  const sel = state.selection.ranges
  const touches = (from: number, to: number) => sel.some((r) => r.from <= to && r.to >= from)
  const lineActive = (pos: number) => {
    const l = doc.lineAt(pos)
    return touches(l.from, l.to)
  }
  const hide = (from: number, to: number) => {
    if (to > from) out.push(hideDeco.range(from, to))
  }
  const seen = visible.length > 1 ? new Set<string>() : null
  const rows = new Map<number, Row>()
  const lineSeen = new Set<string>()
  const addLine = (pos: number, cls: string) => {
    const key = pos + cls
    if (lineSeen.has(key)) return
    lineSeen.add(key)
    out.push(lineDeco(cls).range(pos))
  }

  const end = visible.reduce((m, r) => Math.max(m, r.to), 0)
  const tree = ensureSyntaxTree(state, end, 30) ?? syntaxTree(state)

  for (const { from, to } of visible) {
    const lineNo = (pos: number) => doc.lineAt(Math.min(Math.max(pos, from), to, doc.length)).number

    /** Add a quote or list item to the rows of its visible lines. Containers inside it come later. */
    const nest = (node: SyntaxNode, kind: 'L' | 'Q') => {
      const first = doc.lineAt(node.from).number
      const last = lineNo(node.to)
      const marker = kind === 'L' ? node.firstChild : null
      const width = marker ? marker.to - node.from + Math.min(4, Math.max(1, /^[ \t]*/.exec(doc.sliceString(marker.to, marker.to + 4))![0].length)) : 0
      for (let n = lineNo(node.from); n <= last; n++) {
        const line = doc.line(n)
        let row = rows.get(line.from)
        if (!row) rows.set(line.from, (row = { path: '', inner: -1, from: line.from, to: line.from, mark: null, markAt: 0, code: false }))
        if (node.from <= row.inner) continue // seen in another visible range
        row.inner = node.from
        row.path += kind
        const rest = line.text.slice(row.to - line.from)
        if (kind === 'Q') {
          row.to += /^(?:[ \t]*> ?)?/.exec(rest)![0].length
          continue
        }
        if (n !== first || !marker) {
          row.to += indentTo(rest, width)
          continue
        }
        const ordered = node.parent?.name === 'OrderedList'
        const task = node.getChild('Task')?.getChild('TaskMarker')
        const boxed = task && task.to <= line.to ? task : null
        row.markAt = marker.from
        row.to = boxed ? boxed.to : marker.to
        while (row.to < line.to && /[ \t]/.test(line.text[row.to - line.from])) row.to++
        const level = row.path.split('L').length - 2
        row.mark = ordered ? boxNum : boxed ? boxCheck[+/x/i.test(doc.sliceString(boxed.from, boxed.to))] : bulletDecos[level % 3]
      }
    }
    const codeRows = (node: Span) => {
      for (let n = lineNo(node.from); n <= lineNo(node.to); n++) {
        const row = rows.get(doc.line(n).from)
        if (row) row.code = true
      }
    }

    /** Add a class to every visible line of a block node. */
    const blockLines = (node: Span, cls: string, edges: boolean) => {
      const first = doc.lineAt(node.from).number
      const last = doc.lineAt(Math.max(node.from, node.to)).number
      const a = Math.max(first, doc.lineAt(from).number)
      const b = Math.min(last, doc.lineAt(Math.min(to, doc.length)).number)
      for (let n = a; n <= b; n++) {
        const l = doc.line(n)
        addLine(l.from, cls + (edges && n === first ? ` ${cls}-first` : '') + (edges && n === last ? ` ${cls}-last` : ''))
      }
    }

    tree.iterate({
      from,
      to,
      enter(ref) {
        const name = ref.name
        if (name === 'Document' || name === 'Paragraph') return
        if (seen && !CONTAINERS.has(name)) {
          const key = name + '@' + ref.from
          if (seen.has(key)) return false
          seen.add(key)
        }

        if (name.startsWith('ATXHeading')) {
          const line = doc.lineAt(ref.from)
          addLine(line.from, `cm-h cm-h${name[10]}`)
          if (!touches(line.from, line.to)) {
            for (const m of children(ref.node, 'HeaderMark')) {
              if (m.from === ref.from) {
                // leading #'s and the space after them
                hide(m.from, doc.sliceString(m.to, m.to + 1) === ' ' ? m.to + 1 : m.to)
              } else {
                hide(m.from, m.to)
              }
            }
          }
          return
        }

        switch (name) {
          case 'SetextHeading1':
          case 'SetextHeading2': {
            const mark = ref.node.getChild('HeaderMark')
            const first = doc.lineAt(ref.from).number
            const lastText = mark ? doc.lineAt(mark.from).number - 1 : doc.lineAt(ref.to).number
            for (let n = first; n <= lastText; n++) {
              addLine(doc.line(n).from, `cm-h cm-h${name.endsWith('1') ? 1 : 2}${n > first ? ' cm-h-more' : ''}`)
            }
            if (mark && !touches(ref.from, ref.to)) hide(mark.from, mark.to)
            return
          }

          case 'Blockquote':
            nest(ref.node, 'Q')
            return

          case 'ListItem':
            nest(ref.node, 'L')
            return

          case 'Task': {
            const marker = ref.node.getChild('TaskMarker')
            if (marker && /x/i.test(doc.sliceString(marker.from, marker.to))) {
              const gap = /^\s*/.exec(doc.sliceString(marker.to, ref.to))![0].length
              if (ref.to > marker.to + gap) out.push(taskDone.range(marker.to + gap, ref.to))
            }
            return
          }

          case 'TaskMarker':
            // In a bullet list the checkbox takes the bullet's place, see listRows.
            if (ref.node.parent?.parent?.parent?.name === 'OrderedList' && !touches(ref.from, ref.to)) {
              out.push(inlineCheck[+/x/i.test(doc.sliceString(ref.from, ref.to))].range(ref.from, ref.to))
            }
            return

          case 'HorizontalRule':
            if (!lineActive(ref.from) && ref.to > ref.from) out.push(hrDeco.range(ref.from, ref.to))
            return

          case 'FencedCode': {
            blockLines(ref, 'cm-codeblock', true)
            codeRows(ref)
            if (!touches(ref.from, ref.to)) {
              // Away from the cursor the fences give way to a small language label.
              const first = doc.lineAt(ref.from)
              const last = doc.lineAt(ref.to)
              const info = ref.node.getChild('CodeInfo')
              const lang = info ? doc.sliceString(info.from, info.to) : ''
              if (first.to > ref.from) {
                out.push(Decoration.replace({ widget: new FenceWidget(lang), kind: 'fence' }).range(ref.from, first.to))
              }
              const close = ref.node.lastChild
              if (last.number > first.number && close?.name === 'CodeMark') hide(close.from, last.to)
            }
            return false
          }

          case 'CodeBlock':
            blockLines(ref, 'cm-codeblock', true)
            codeRows(ref)
            return false

          case 'Table':
            // Rendered as a widget by tables.ts when the cursor is elsewhere.
            blockLines(ref, 'cm-table', false)
            codeRows(ref)
            return false

          case 'Emphasis':
          case 'StrongEmphasis':
          case 'Strikethrough':
            if (!touches(ref.from, ref.to)) {
              const markName = name === 'Strikethrough' ? 'StrikethroughMark' : 'EmphasisMark'
              for (const m of children(ref.node, markName)) hide(m.from, m.to)
            }
            return

          case 'InlineCode': {
            if (!touches(ref.from, ref.to)) {
              const [a, b] = children(ref.node, 'CodeMark')
              // "`` a ` b ``": one space on each side belongs to the marks.
              const text = b ? doc.sliceString(a.to, b.from) : ''
              const pad = /^ .*\S.* $/.test(text) ? 1 : 0
              hide(a.from, a.to + pad)
              if (b) hide(b.from - pad, b.to)
            }
            out.push(inlineCode.range(ref.from, ref.to))
            return
          }

          case 'Escape':
            if (!touches(ref.from, ref.to)) {
              hide(ref.from, ref.from + 1)
              if (ref.to > ref.from + 1) out.push(escaped.range(ref.from + 1, ref.to))
            }
            return

          case 'HardBreak':
            if (doc.sliceString(ref.from, ref.from + 1) === '\\' && !lineActive(ref.from)) hide(ref.from, ref.from + 1)
            return

          case 'FrontMatter':
            blockLines(ref, 'cm-codeblock', true)
            return false

          case 'Link': {
            const marks = children(ref.node, 'LinkMark')
            const url = ref.node.getChild('URL')
            if (!url || marks.length < 2) return // reference-style: leave as typed
            const textFrom = marks[0].to
            const textTo = marks[1].from
            if (textTo > textFrom) {
              out.push(linkMark(doc.sliceString(url.from, url.to)).range(textFrom, textTo))
            }
            if (!touches(ref.from, ref.to) && textTo > textFrom) {
              hide(marks[0].from, marks[0].to)
              hide(marks[1].from, ref.to)
            }
            return
          }

          case 'Autolink': {
            if (!touches(ref.from, ref.to)) for (const m of children(ref.node, 'LinkMark')) hide(m.from, m.to)
            return
          }

          case 'URL': {
            // Bare URLs and <autolinks>; URLs inside [text](url) are handled by 'Link'.
            const parent = ref.node.parent?.name
            if (parent === 'Link' || parent === 'Image') return
            if (ref.to > ref.from) out.push(linkMark(doc.sliceString(ref.from, ref.to)).range(ref.from, ref.to))
            return
          }

          case 'Image': {
            const marks = children(ref.node, 'LinkMark')
            const url = ref.node.getChild('URL')
            if (!url || marks.length < 2) return false
            const alt = doc.sliceString(marks[0].to, marks[1].from)
            if (!touches(ref.from, ref.to)) hide(ref.from, ref.to)
            // The same widget in both states, so the image stays put when the cursor enters.
            out.push(
              Decoration.widget({
                widget: new ImageWidget(doc.sliceString(url.from, url.to), alt, imageCtx.dir, imageCtx.remote),
                side: 1,
                kind: 'image',
              }).range(ref.to),
            )
            return false
          }
        }
      },
    })
  }
  for (const row of rows.values()) {
    const { from, mark } = row
    let { to } = row
    if (!row.code && !mark) while (/[ \t]/.test(doc.sliceString(to, to + 1))) to++
    out.push(indent(row.path, row.code ? 'cm-nest cm-nest-code' : 'cm-nest').range(from))
    if (to === from) continue
    if (touches(from, to)) out.push((mark === boxNum ? boxNum : boxRaw).range(from, to))
    else if (mark === boxNum) {
      hide(from, row.markAt)
      out.push(boxNum.range(row.markAt, to))
    } else if (mark) out.push(mark.range(from, to))
    else hide(from, to)
  }
  return out
}

const linkCache = new Map<string, Decoration>()
function linkMark(url: string): Decoration {
  let d = linkCache.get(url)
  if (!d) {
    if (linkCache.size > 500) linkCache.clear()
    let href = url.startsWith('<') && url.endsWith('>') ? url.slice(1, -1) : url
    if (/^www\./i.test(href)) href = 'https://' + href
    d = Decoration.mark({ class: 'cm-link', attributes: { 'data-url': href, title: `${href}\nCtrl+click to open` }, kind: 'link', url: href })
    linkCache.set(url, d)
  }
  return d
}

function build(view: EditorView): DecorationSet {
  return Decoration.set(buildDecorations(view.state, view.visibleRanges), true)
}

export function livePreview(openUrl: (url: string) => void) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet
      constructor(view: EditorView) {
        this.decorations = build(view)
      }
      update(u: ViewUpdate) {
        if (u.docChanged || u.viewportChanged || u.selectionSet || syntaxTree(u.startState) !== syntaxTree(u.state)) {
          this.decorations = build(u.view)
        }
      }
    },
    {
      decorations: (v) => v.decorations,
      eventHandlers: {
        mousedown(e: MouseEvent) {
          if (!(e.ctrlKey || e.metaKey) || e.button !== 0) return false
          const link = (e.target as HTMLElement).closest?.('.cm-link') as HTMLElement | null
          const url = link?.dataset.url
          if (!url) return false
          e.preventDefault()
          openUrl(url)
          return true
        },
      },
    },
  )
}
