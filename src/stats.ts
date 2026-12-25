// Word count. Kept up to date from each change, so typing in a long document never recounts all of it.

import type { ChangeSet, Text } from '@codemirror/state'

export function countWords(text: string): number {
  return text.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu)?.length ?? 0
}

export function readingTime(words: number): string {
  const min = words / 230
  return min < 1 ? 'under a minute' : `${Math.round(min)} min`
}

/** How many words a change added or removed. A word never spans lines, so only touched lines matter.
 *  NaN when the change covers so much that counting the new text once is less work. */
export function wordDelta(before: Text, after: Text, changes: ChangeSet): number {
  let a = -1, aEnd = 0, b = 0, bEnd = 0
  changes.iterChangedRanges((fromA, toA, fromB, toB) => {
    if (a < 0) (a = fromA), (b = fromB)
    aEnd = toA
    bEnd = toB
  })
  if (a < 0) return 0
  if (aEnd - a + bEnd - b > after.length && after.length > 10_000) return NaN
  const lines = (doc: Text, from: number, to: number) => countWords(doc.sliceString(doc.lineAt(from).from, doc.lineAt(to).to))
  return lines(after, b, bEnd) - lines(before, a, aEnd)
}
