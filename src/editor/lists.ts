// Enter, Tab, Shift+Tab and Backspace in Markdown lists. An item moves with everything inside it, its indent
// follows the width of the markers around it ("1. " needs three columns, "10. " four), and numbers stay in order.

import { deleteMarkupBackward, insertNewlineContinueMarkupCommand } from '@codemirror/lang-markdown'
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { type ChangeSpec, type EditorState, type StateCommand, type Text, type Transaction } from '@codemirror/state'
import type { SyntaxNode } from '@lezer/common'

interface Marker {
  /** Where the item's line starts, after any quote marks. */
  start: number
  indent: string
  /** Where the marker itself starts. (An item may start before it, in its indent.) */
  at: number
  /** "-", "12." and so on. */
  mark: string
  /** The marker with the space after it: what the item's text is indented by. */
  width: number
}

const ITEM = /^([ \t]*)([-+*]|\d{1,9}[.)])([ \t]*)/

function quoteDepth(node: SyntaxNode): number {
  let n = 0
  for (let p = node.parent; p; p = p.parent) if (p.name === 'Blockquote') n++
  return n
}

/** Length of up to `depth` quote marks at the start of a line. */
function quoteLength(text: string, depth: number): number {
  return depth ? new RegExp(`^(?:[ \\t]{0,3}> ?){0,${depth}}`).exec(text)![0].length : 0
}

function marker(doc: Text, item: SyntaxNode): Marker | null {
  const line = doc.lineAt(item.from)
  const q = quoteLength(line.text, quoteDepth(item))
  const m = ITEM.exec(line.text.slice(q))
  // An item that starts on another item's line ("- - a") has no indent of its own to change.
  const at = item.getChild('ListMark')?.from ?? item.from
  if (!m || line.from + q + m[1].length !== at) return null
  const gap = m[3].length >= 1 && m[3].length <= 4 ? m[3].length : 1
  return { start: line.from + q, indent: m[1], at, mark: m[2], width: m[2].length + gap }
}

/** The innermost list item the line at `pos` belongs to; none inside a code block. */
function itemAt(state: EditorState, pos: number): SyntaxNode | null {
  const tree = ensureSyntaxTree(state, state.doc.lineAt(pos).to, 200) ?? syntaxTree(state)
  const line = state.doc.lineAt(pos)
  const text = line.from + /^[\s>]*/.exec(line.text)![0].length
  const at = Math.min(Math.max(pos, text), line.to)
  let found: SyntaxNode | null = null
  for (const side of [1, -1] as const) {
    for (let n: SyntaxNode | null = tree.resolveInner(at, side); n; n = n.parent) {
      if (n.name === 'FencedCode' || n.name === 'CodeBlock') return null
      if (n.name === 'ListItem' && (!found || n.from > found.from)) {
        found = n
        break
      }
    }
  }
  return found
}

const isList = (n: SyntaxNode | null | undefined) => n?.name === 'BulletList' || n?.name === 'OrderedList'

function sibling(item: SyntaxNode, dir: 1 | -1): SyntaxNode | null {
  let n = dir === 1 ? item.nextSibling : item.prevSibling
  while (n && n.name !== 'ListItem') n = dir === 1 ? n.nextSibling : n.prevSibling
  return n
}

/** Give an item another indent or marker; the lines inside it keep their place relative to its text. */
function reshape(doc: Text, item: SyntaxNode, old: Marker, indent: string, mark: string, out: ChangeSpec[]): void {
  if (indent === old.indent && mark === old.mark) return
  if (indent !== old.indent) out.push({ from: old.start, to: old.start + old.indent.length, insert: indent })
  if (mark !== old.mark) out.push({ from: old.at, to: old.at + old.mark.length, insert: mark })
  const depth = quoteDepth(item)
  const wide = ' '.repeat(old.width)
  const pad = ' '.repeat(old.width + mark.length - old.mark.length)
  const last = doc.lineAt(item.to).number
  for (let n = doc.lineAt(item.from).number + 1; n <= last; n++) {
    const line = doc.line(n)
    const q = quoteLength(line.text, depth)
    const rest = line.text.slice(q)
    if (!rest.trim() || !rest.startsWith(old.indent)) continue
    const inner = rest.slice(old.indent.length)
    // A tab reaches past the marker whatever its width; a line with less indent hangs on lazily.
    const from = line.from + q
    if (inner.startsWith('\t')) {
      if (indent !== old.indent) out.push({ from, to: from + old.indent.length, insert: indent })
    } else if (inner.startsWith(wide)) {
      out.push({ from, to: from + old.indent.length + old.width, insert: indent + pad })
    }
  }
}

const number = (mark: string) => parseInt(mark, 10)

/** Lists written "1. 1. 1." on purpose are left that way. */
function counts(doc: Text, list: SyntaxNode): boolean {
  const [a, b] = list.getChildren('ListItem').map((i) => marker(doc, i))
  return !(a && b && number(a.mark) === number(b.mark))
}

interface Step {
  changes: ChangeSpec[]
  /** Items (by position before the change) whose lists need their numbers put in order;
   *  `first`: when the item now starts its list, that list starts at 1. */
  check: Array<{ at: number; first: boolean }>
}

/** Run a step and then put numbers in order, all as one undoable change. */
function apply(state: EditorState, step: Step, userEvent: string): Transaction {
  const tr = state.update({ changes: step.changes })
  let next = tr.state
  let all = tr.changes
  for (const { at, first } of step.check) {
    const pos = all.mapPos(at, 1)
    const item = itemAt(next, pos)
    const list = item?.parent
    if (!item || list?.name !== 'OrderedList') continue
    ensureSyntaxTree(next, Math.min(next.doc.length, next.doc.lineAt(list.to).to), 200)
    const items = list.getChildren('ListItem')
    const marks = items.map((i) => marker(next.doc, i))
    if (marks.some((m) => !m)) continue
    let n = first && items[0].from === item.from ? 1 : number(marks[0]!.mark)
    // One item at a time, last first, so that positions before it stay valid; widths only affect its own lines.
    const nested: ChangeSpec[] = []
    items.forEach((it, i) => reshape(next.doc, it, marks[i]!, marks[i]!.indent, n++ + marks[i]!.mark.slice(-1), nested))
    if (!nested.length) continue
    const more = next.update({ changes: nested })
    all = all.compose(more.changes)
    next = more.state
  }
  return state.update({ changes: all, selection: state.selection.map(all, 1), scrollIntoView: true, userEvent })
}

/** The items a Tab moves: those the selection touches, without the ones inside another of them. */
function selected(state: EditorState): SyntaxNode[] | null {
  const items: SyntaxNode[] = []
  for (const r of state.selection.ranges) {
    for (let n = state.doc.lineAt(r.from).number, last = state.doc.lineAt(r.to).number; n <= last; n++) {
      const line = state.doc.line(n)
      if (!line.text.trim() && !r.empty) continue
      const item = itemAt(state, r.empty ? r.head : line.from)
      if (!item) return null
      if (!items.some((i) => i.from <= item.from && i.to >= item.to)) items.push(item)
    }
  }
  return items.length ? items : null
}

/** Move the items one level in, under the item before them. */
export const indentItem: StateCommand = ({ state, dispatch }) => {
  const items = selected(state)
  if (!items) return false
  if (state.readOnly) return true
  const { doc } = state
  const step: Step = { changes: [], check: [] }
  for (const item of items) {
    const own = marker(doc, item)
    let prev = sibling(item, -1)
    // Items that move together keep their places under the same parent.
    while (prev && items.some((i) => i.from === prev!.from)) prev = sibling(prev, -1)
    const above = prev && marker(doc, prev)
    if (!own || !prev || !above) continue
    // Join the list that is already there, or start one.
    const inside = isList(prev.lastChild) ? marker(doc, prev.lastChild!.lastChild!) : null
    const tabs = own.indent.includes('\t') || above.indent.includes('\t') || /\n[ >]*\t/.test(state.sliceDoc(item.parent!.from, item.parent!.to))
    const indent = inside ? inside.indent : above.indent + (tabs ? '\t' : ' '.repeat(above.width))
    const joins = inside && /\d/.test(inside.mark) === /\d/.test(own.mark)
    reshape(doc, item, own, indent, joins && !/\d/.test(own.mark) ? inside!.mark : own.mark, step.changes)
    step.check.push({ at: item.from, first: true })
    const next = sibling(item, 1)
    if (next) step.check.push({ at: next.from, first: false })
  }
  if (step.changes.length) dispatch(apply(state, step, 'input.indent'))
  return true
}

/** Move the items one level out, to follow the item they were in. */
export const outdentItem: StateCommand = ({ state, dispatch }) => {
  const items = selected(state)
  if (!items) return false
  if (state.readOnly) return true
  const { doc } = state
  const step: Step = { changes: [], check: [] }
  for (const item of items) {
    const own = marker(doc, item)
    const outer = item.parent?.parent
    const above = outer?.name === 'ListItem' ? marker(doc, outer) : null
    if (!own) continue
    if (!above) {
      reshape(doc, item, own, '', own.mark, step.changes)
      continue
    }
    // It becomes the next item of the outer list, so it takes that list's kind of marker. A task keeps its box.
    const mark = /\d/.test(above.mark) ? number(above.mark) + 1 + above.mark.slice(-1) : above.mark
    reshape(doc, item, own, above.indent, mark, step.changes)
    step.check.push({ at: item.from, first: false })
    const next = sibling(item, 1)
    if (next && !items.some((i) => i.from === next.from)) step.check.push({ at: next.from, first: true })
  }
  if (step.changes.length) dispatch(apply(state, step, 'delete.dedent'))
  return true
}

/** One of the language's own commands, with the numbers and indents after it put right in the same step. */
function tidied(command: StateCommand): StateCommand {
  return ({ state, dispatch }) => {
    let tr: Transaction | null = null
    if (!command({ state, dispatch: (t) => (tr = t) })) return false
    const done = tr as Transaction | null
    if (!done) return true
    const pos = done.newSelection.main.head
    const before = itemAt(state, state.selection.main.head)?.parent
    if (state.selection.ranges.length > 1 || !before || (before.name === 'OrderedList' && !counts(state.doc, before))) {
      dispatch(done)
      return true
    }
    // Numbers further down are set here, not by the command: it would leave what is inside those items behind.
    const end = state.doc.lineAt(state.selection.main.head).to
    const near: ChangeSpec[] = []
    done.changes.iterChanges((from, to, _a, _b, insert) => void (from <= end && near.push({ from, to, insert })))
    const own = state.update({ changes: near })
    // The list the cursor is in now, and the one around it.
    const inner = itemAt(own.state, pos)
    const outer = inner?.parent?.parent
    const check: Step['check'] = []
    for (const n of [inner, outer]) if (n?.name === 'ListItem') check.push({ at: n.from, first: false })
    const placed = own.state.update({ selection: { anchor: pos } }).state
    const after = apply(placed, { changes: [], check }, 'input')
    dispatch(
      state.update({
        changes: own.changes.compose(after.changes),
        selection: after.newSelection,
        scrollIntoView: true,
        userEvent: done.isUserEvent('delete') ? 'delete' : 'input',
      }),
    )
    return true
  }
}

export const listKeymap = [
  { key: 'Enter', run: tidied(insertNewlineContinueMarkupCommand({ nonTightLists: false })) },
  { key: 'Backspace', run: tidied(deleteMarkupBackward) },
  { key: 'Tab', run: indentItem, shift: outdentItem },
]
