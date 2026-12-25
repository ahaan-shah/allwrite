// The headings of a Markdown document, from its syntax tree.

import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import type { EditorState } from '@codemirror/state'

export interface HeadingInfo {
  level: number
  title: string
  from: number
}

export function headings(state: EditorState): HeadingInfo[] {
  const out: HeadingInfo[] = []
  const tree = ensureSyntaxTree(state, state.doc.length, 1000) ?? syntaxTree(state)
  tree.iterate({
    enter(n) {
      const m = /^(ATX|Setext)Heading(\d)$/.exec(n.name)
      if (!m) return !n.type.is('Paragraph') && !n.type.is('FencedCode')
      const text = state.sliceDoc(n.from, n.to)
      const title = m[1] === 'ATX' ? text.replace(/^#+\s*/, '').replace(/\s+#+\s*$/, '') : text.replace(/\n[^\n]*$/, '')
      // Shown as plain text: emphasis and code marks go, a link keeps its text.
      const plain = title.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/(\*\*|__|~~|`)(.+?)\1/g, '$2').replace(/\s+/g, ' ')
      out.push({ level: Number(m[2]), title: plain.trim(), from: n.from })
      return false
    },
  })
  return out
}
