import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { history, undo } from '@codemirror/commands'
import { EditorState, type StateCommand, type Transaction } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { listKeymap } from '../src/editor/lists'

const key = (k: string): StateCommand => (k === 'Shift-Tab' ? listKeymap[2].shift! : listKeymap.find((b) => b.key === k)!.run)

/** Press keys in a document where | is the cursor (two of them: a selection). */
function press(text: string, ...keys: string[]): string {
  const [a, b, c] = text.split('|')
  let state = EditorState.create({
    doc: a + b + (c ?? ''),
    selection: { anchor: a.length, head: c === undefined ? a.length : a.length + b.length },
    extensions: [markdown({ base: markdownLanguage }), history()],
  })
  const original = state.doc.toString()
  const dispatch = (tr: Transaction) => void (state = tr.state)
  for (const k of keys) {
    const before = state
    if (!key(k)({ state, dispatch })) return 'not handled'
    if (before === state || keys.length > 1) continue
    const now = state
    undo({ state, dispatch })
    expect(state.doc.toString()).toBe(original) // one key, one undo
    state = now
  }
  const { head } = state.selection.main
  const doc = state.doc.toString()
  return doc.slice(0, head) + '|' + doc.slice(head)
}

describe('Tab in lists', () => {
  it('nests under the item before, as wide as its marker', () => {
    expect(press('- a\n- b|', 'Tab')).toBe('- a\n  - b|')
    expect(press('1. a\n2. b|\n3. c', 'Tab')).toBe('1. a\n   1. b|\n2. c')
    expect(press('9. a\n10. b\n11. c|', 'Tab')).toBe('9. a\n10. b\n    1. c|')
    expect(press('- a\n- [ ] b|', 'Tab')).toBe('- a\n  - [ ] b|')
    expect(press('> 1. a\n> 2. b|', 'Tab')).toBe('> 1. a\n>    1. b|')
  })
  it('joins the list that is there already', () => {
    expect(press('- a\n    - x\n- b|', 'Tab')).toBe('- a\n    - x\n    - b|')
    expect(press('1. a\n   1. x\n2. b|\n3. c', 'Tab')).toBe('1. a\n   1. x\n   2. b|\n2. c')
    expect(press('- a\n\t- x\n- b|', 'Tab')).toBe('- a\n\t- x\n\t- b|')
  })
  it('takes everything inside the item along', () => {
    expect(press('- a\n- b|\n  - c\n\n  more\n- d', 'Tab')).toBe('- a\n  - b|\n    - c\n\n    more\n- d')
  })
  it('has nowhere to go for a first item', () => {
    expect(press('- a|\n- b', 'Tab')).toBe('- a|\n- b')
    expect(press('- a\n  - b|', 'Tab')).toBe('- a\n  - b|')
  })
  it('moves a selection of items together', () => {
    expect(press('1. a\n2. |b\n3. c|\n4. d', 'Tab')).toBe('1. a\n   1. b\n   2. c|\n2. d')
  })
  it('leaves other text and code alone', () => {
    expect(press('plain|', 'Tab')).toBe('not handled')
    expect(press('- a\n- b\n  ```\n  co|de\n  ```', 'Tab')).toBe('not handled')
  })
})

describe('Shift+Tab in lists', () => {
  it('goes back to the level above and takes its marker', () => {
    expect(press('- a\n  - b|', 'Shift-Tab')).toBe('- a\n- b|')
    expect(press('1. a\n   1. b|\n2. c', 'Shift-Tab')).toBe('1. a\n2. b|\n3. c')
    expect(press('1. a\n   - b|\n2. c', 'Shift-Tab')).toBe('1. a\n2. b|\n3. c')
    expect(press('- a\n  1. b\n  2. c|', 'Shift-Tab')).toBe('- a\n  1. b\n- c|')
  })
  it('numbers what follows from one', () => {
    expect(press('1. a\n   1. b|\n   2. c\n2. d', 'Shift-Tab')).toBe('1. a\n2. b|\n   1. c\n3. d')
  })
  it('undoes Tab', () => {
    const doc = '1. a\n2. b|\n   - x\n\n   text\n3. c'
    expect(press(doc, 'Tab', 'Shift-Tab')).toBe(doc)
  })
})

describe('Enter in lists', () => {
  it('goes on with the next marker', () => {
    expect(press('- a|', 'Enter')).toBe('- a\n- |')
    expect(press('- [x] a|', 'Enter')).toBe('- [x] a\n- [ ] |')
    expect(press('1. a|\n2. b\n3. c', 'Enter')).toBe('1. a\n2. |\n3. b\n4. c')
    expect(press('> - a|', 'Enter')).toBe('> - a\n> - |')
  })
  it('moves what is inside an item when its number gets wider', () => {
    expect(press('8. a|\n9. b\n   - in b\n10. c\n    - in c', 'Enter')).toBe('8. a\n9. |\n10. b\n    - in b\n11. c\n    - in c')
    expect(press('98. a|\n99. b\n    text\n100. c', 'Enter')).toBe('98. a\n99. |\n100. b\n     text\n101. c')
  })
  it('steps out of the list from an empty item', () => {
    expect(press('- a\n- |', 'Enter')).toBe('- a\n|')
    expect(press('- a\n  - |', 'Enter')).toBe('- a\n- |')
    expect(press('1. a\n   - b\n   - |\n2. c', 'Enter')).toBe('1. a\n   - b\n2. |\n3. c')
  })
  it('keeps lists that repeat one number', () => {
    expect(press('1. a\n1. b|\n1. c', 'Enter')).toContain('1. a\n1. b\n')
  })
})

describe('Backspace after a marker', () => {
  it('takes the marker away and closes the gap in the numbers', () => {
    expect(press('1. a\n2. |b\n3. c', 'Backspace')).toBe('1. a\n   |b\n2. c')
    expect(press('- |a', 'Backspace')).toBe('|a')
    expect(press('a|b', 'Backspace')).toBe('not handled')
  })
})
