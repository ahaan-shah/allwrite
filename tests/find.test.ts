import { SearchQuery } from '@codemirror/search'
import { EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { allMatches, firstMatch } from '../src/ui/find'

const state = EditorState.create({ doc: 'One one\nÉclair one… ONE\n\n\tone(one)\naaaa end' })
const find = (q: ConstructorParameters<typeof SearchQuery>[0]) => {
  const query = new SearchQuery({ literal: true, ...q })
  const slow: Array<[number, number]> = []
  const cursor = query.getCursor(state)
  for (let m = cursor.next(); !m.done; m = cursor.next()) slow.push([m.value.from, m.value.to])
  expect(allMatches(state, query)).toEqual(slow) // the shortcut finds what the editor highlights
  return slow.length
}

describe('counting matches', () => {
  it('agrees with the editor', () => {
    expect(find({ search: 'one' })).toBe(6)
    expect(find({ search: 'one', caseSensitive: true })).toBe(4)
    expect(find({ search: 'aa' })).toBe(2)
    expect(find({ search: 'one', wholeWord: true })).toBe(6)
    expect(find({ search: 'e.', regexp: true, literal: false })).toBeGreaterThan(3)
    expect(find({ search: '…' })).toBeGreaterThan(0)
    expect(find({ search: '\\t' })).toBe(0)
  })
  it('starts at the cursor and wraps', () => {
    const q = new SearchQuery({ search: 'one' })
    expect(firstMatch(state, q, 4)).toEqual([4, 7])
    expect(firstMatch(state, q, state.doc.length)).toEqual([0, 3])
    expect(firstMatch(state, new SearchQuery({ search: 'zzz' }), 0)).toBe(null)
  })
})
