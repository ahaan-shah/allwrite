// The settings some programs keep between two "---" lines at the very top of a note. Without this they would read
// as a rule and a heading.

import { tags as t } from '@lezer/highlight'
import type { MarkdownConfig } from '@lezer/markdown'

const KEY = /^["'\w][^:]*:(\s|$)/
/** Another key, a list entry, a comment or the rest of a longer value. */
const MORE = /^(["'\w][^:]*:(\s|$)|\s+\S|-(\s|$)|#|[\]}])/

export const frontMatter: MarkdownConfig = {
  defineNodes: [{ name: 'FrontMatter', block: true, style: t.meta }],
  parseBlock: [
    {
      name: 'FrontMatter',
      before: 'HorizontalRule',
      parse(cx, line) {
        if (cx.lineStart !== 0 || !/^---\s*$/.test(line.text) || !KEY.test(cx.peekLine())) return false
        // The parser cannot look far ahead, so this ends at the closing line or at the first that does not belong.
        let end = line.text.length
        while (cx.nextLine()) {
          const close = /^(---|\.\.\.)\s*$/.test(line.text)
          if (!close && !MORE.test(line.text)) break
          end = cx.lineStart + line.text.length
          if (!close) continue
          cx.nextLine()
          break
        }
        cx.addElement(cx.elt('FrontMatter', 0, end))
        return true
      },
    },
  ],
}
