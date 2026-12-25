// The top-level blocks of a Markdown syntax tree, walked without creating a node object for each one.
// The parser keeps the Tree of every block an edit did not touch, so callers can cache by it.

import { Tree } from '@lezer/common'

export function eachBlock(tree: Tree, visit: (name: string, block: Tree, from: number) => void, at = 0): void {
  for (let i = 0; i < tree.children.length; i++) {
    const child = tree.children[i]
    if (!(child instanceof Tree)) continue
    const from = at + tree.positions[i]
    // Long documents are balanced into unnamed groups of blocks.
    if (child.type.isAnonymous) eachBlock(child, visit, from)
    else visit(child.type.name, child, from)
  }
}
