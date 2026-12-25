// Right-to-left lines (Arabic, Hebrew) run from the right. The editor reads each line's direction from the page,
// so those lines get dir="rtl"; a note without such letters costs one quick look at the visible text.

import { type Extension, RangeSetBuilder } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'

const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/
const rtl = Decoration.line({ attributes: { dir: 'rtl' } })

/** The first letter decides, as in a browser. */
export function runsLeft(text: string): boolean {
  const first = /\p{L}/u.exec(text)
  return !!first && RTL.test(first[0])
}

function build(view: EditorView): DecorationSet {
  const out = new RangeSetBuilder<Decoration>()
  for (const { from, to } of view.visibleRanges) {
    if (!RTL.test(view.state.sliceDoc(from, to))) continue
    for (let pos = from; pos <= to; ) {
      const line = view.state.doc.lineAt(pos)
      if (runsLeft(line.text)) out.add(line.from, line.from, rtl)
      pos = line.to + 1
    }
  }
  return out.finish()
}

export const direction: Extension = [
  EditorView.perLineTextDirection.of(true),
  ViewPlugin.fromClass(
    class {
      lines: DecorationSet
      constructor(view: EditorView) {
        this.lines = build(view)
      }
      update(u: ViewUpdate) {
        if (u.docChanged || u.viewportChanged) this.lines = build(u.view)
      }
    },
    { decorations: (p) => p.lines },
  ),
]
