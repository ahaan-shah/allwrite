// Live preview: hide Markdown syntax and style the text, except where the cursor is.
// Only the visible part of the document is walked.

import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { type EditorState, type Range, countColumn } from '@codemirror/state'
import { Decoration, type DecorationSet, type EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import type { SyntaxNode } from '@lezer/common'
import { ImageWidget, imageCtx } from './images'
import { BulletWidget, CheckboxWidget, FenceWidget, HrWidget } from './widgets'

const hideDeco = Decoration.replace({ kind: 'hide' })
const bulletDecos = [0, 1, 2].map((level) => Decoration.replace({ widget: new BulletWidget(level), kind: 'bullet' }))
const escaped = Decoration.mark({ class: 'cm-escaped', kind: 'escaped' })
const hrDeco = Decoration.replace({ widget: new HrWidget(), kind: 'hr' })
const inlineCode = Decoration.mark({ class: 'cm-inline-code', kind: 'code' })
// The marker of a list line sits in a box as wide as the line's indent, so text starts at one column per level.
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

/** Indent of a list line. `hang`: its first row starts back at the edge, for the box. */
const listLines = new Map<string, Decoration>()
function listLine(level: number, cls: string): Decoration {
  const key = level + cls
  let d = listLines.get(key)
  if (!d) listLines.set(key, (d = Decoration.line({ class: cls, attributes: { style: `--li:${level}` }, kind: 'list', level })))
  return d
}

/** Blocks that hold other blocks. */
const CONTAINERS = new Set(['BulletList', 'OrderedList', 'ListItem', 'Blockquote'])

interface ListRow {
  level: number
  /** The marker (or the indent of a following line), from the start of the line to its text. */
  from: number
  to: number
  mark: Decoration | null
  /** The column its text starts at. */
  col: number
  /** 'quote': a quote inside the list item; 'code': code or a table, which keeps its own look. */
  kind: 'text' | 'quote' | 'code'
}

/** Length of the leading white space of `text` up to column `col`. */
function indentTo(text: string, col: number): number {
  let i = 0
  for (let at = 0; at < col && (text[i] === ' ' || text[i] === '\t'); i++) at = text[i] === '\t' ? at + 4 - (at % 4) : at + 1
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
  const rows = new Map<number, ListRow>()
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

    /** Note where the text of each visible line of a list item starts. Items inside it come later and win. */
    const listRows = (item: SyntaxNode) => {
      let level = 0
      let ordered = false
      let quotes = 0
      for (let p = item.parent; p; p = p.parent) {
        if (p.name === 'Blockquote') quotes++
        else if (p.name === 'BulletList' || p.name === 'OrderedList') {
          if (!level++) ordered = p.name === 'OrderedList'
        }
      }
      const quote = new RegExp(`^(?:[ \\t]*> ?){0,${quotes}}`)
      const first = doc.lineAt(item.from)
      const head = first.text.slice(quotes ? quote.exec(first.text)![0].length : 0)
      const col = countColumn(/^[ \t]*(?:[-+*]|\d+[.)])[ \t]{0,4}/.exec(head)?.[0] ?? '', 4)
      const last = lineNo(item.to)
      for (let n = lineNo(item.from); n <= last; n++) {
        const line = doc.line(n)
        const start = line.from + (quotes ? quote.exec(line.text)![0].length : 0)
        if (n !== first.number) {
          const rest = line.text.slice(start - line.from)
          const indent = /^[ \t]*/.exec(rest)![0].length
          rows.set(line.from, { level, from: start, to: start + indent, mark: null, col, kind: rest[indent] === '>' ? 'quote' : 'text' })
          continue
        }
        const marker = item.firstChild
        const task = item.getChild('Task')?.getChild('TaskMarker')
        const boxed = task && task.to <= line.to ? task : null
        let end = boxed ? boxed.to : marker ? marker.to : item.from
        while (end < line.to && /[ \t]/.test(line.text[end - line.from])) end++
        const mark = ordered ? boxNum : boxed ? boxCheck[+/x/i.test(doc.sliceString(boxed.from, boxed.to))] : bulletDecos[(level - 1) % 3]
        rows.set(line.from, { level, from: Math.min(start, item.from), to: end, mark, col, kind: 'text' })
      }
    }
    /** Code and tables in a list keep their own look, but start at its text column. */
    const codeRows = (node: Span) => {
      for (let n = lineNo(node.from); n <= lineNo(node.to); n++) {
        const row = rows.get(doc.line(n).from)
        if (!row) return
        row.kind = 'code'
        if (!row.mark) row.to = row.from + indentTo(doc.sliceString(row.from, row.to), row.col)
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
            const lastText = mark ? doc.lineAt(mark.from).number - 1 : doc.lineAt(ref.to).number
            for (let n = doc.lineAt(ref.from).number; n <= lastText; n++) {
              addLine(doc.line(n).from, `cm-h cm-h${name.endsWith('1') ? 1 : 2}`)
            }
            return
          }

          case 'Blockquote':
            blockLines(ref, 'cm-quote', false)
            return

          case 'QuoteMark':
            if (!lineActive(ref.from)) {
              hide(ref.from, doc.sliceString(ref.to, ref.to + 1) === ' ' ? ref.to + 1 : ref.to)
            }
            return

          case 'ListItem':
            listRows(ref.node)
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
            const marks = children(ref.node, 'CodeMark')
            if (!touches(ref.from, ref.to)) for (const m of marks) hide(m.from, m.to)
            out.push(inlineCode.range(ref.from, ref.to))
            return
          }

          case 'Escape':
            if (!touches(ref.from, ref.to)) {
              hide(ref.from, ref.from + 1)
              if (ref.to > ref.from + 1) out.push(escaped.range(ref.from + 1, ref.to))
            }
            return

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
  for (const [pos, row] of rows) {
    const { from, to, mark } = row
    if (row.kind === 'quote') {
      out.push(listLine(row.level, 'cm-li-quote').range(pos))
      if (!touches(from, to)) hide(from, to)
      continue
    }
    out.push(listLine(row.level, row.kind === 'code' ? 'cm-li-code' : to > from ? 'cm-li cm-li-hang' : 'cm-li').range(pos))
    if (to > from) out.push((mark && (mark === boxNum || !touches(from, to)) ? mark : boxRaw).range(from, to))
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
