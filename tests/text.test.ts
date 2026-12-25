import { EditorState } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { describe, expect, it } from 'vitest'
import { runsLeft } from '../src/editor/direction'
import { bulletLine, isBullet, mapLines, orderedList, toggleInline } from '../src/editor/format'
import { linkTarget, resolveImage } from '../src/editor/images'
import { countWords, wordDelta } from '../src/stats'
import { difference, lineEnding } from '../src/text'

describe('line endings', () => {
  it('finds the usual one and notices a mix', () => {
    expect(lineEnding('')).toEqual({ eol: '\n', mixed: false })
    expect(lineEnding('a\nb')).toEqual({ eol: '\n', mixed: false })
    expect(lineEnding('a\r\nb\r\n')).toEqual({ eol: '\r\n', mixed: false })
    expect(lineEnding('a\rb\r')).toEqual({ eol: '\r', mixed: false })
    expect(lineEnding('a\r\nb\r\nc\n')).toEqual({ eol: '\r\n', mixed: true })
    expect(lineEnding('a\nb\nc\r\n')).toEqual({ eol: '\n', mixed: true })
  })
  it('gives a file back byte for byte', () => {
    for (const text of ['a\r\nb\r\n', 'a\r\nb', 'a\nb\n\n', 'no newline', '', 'a\rb\r', '\r\n', 'tab\t \u2028x\n', 'trailing  \n']) {
      const { doc } = EditorState.create({ doc: text })
      expect(doc.sliceString(0, doc.length, lineEnding(text).eol)).toBe(text)
    }
  })
})

describe('difference', () => {
  it('touches only what changed', () => {
    expect(difference('same', 'same')).toBe(null)
    expect(difference('one two three', 'one 2 three')).toEqual({ from: 4, to: 7, insert: '2' })
    expect(difference('aaa', 'aaaa')).toEqual({ from: 3, to: 3, insert: 'a' })
    expect(difference('', 'x')).toEqual({ from: 0, to: 0, insert: 'x' })
    expect(difference('x', '')).toEqual({ from: 0, to: 1, insert: '' })
  })
  it('never cuts an emoji in half, and always gives the new text', () => {
    const texts = ['a😀b', 'a😁b', 'a😀😀b', 'b', 'ab', '😀', '😁😀', 'aab', 'abab']
    for (const a of texts) for (const b of texts) {
      const d = difference(a, b)
      expect(d ? a.slice(0, d.from) + d.insert + a.slice(d.to) : a).toBe(b)
      if (d) expect(() => encodeURIComponent(d.insert)).not.toThrow() // throws on half an emoji
    }
  })
})

describe('word count', () => {
  it('stays right through edits', () => {
    let state = EditorState.create({ doc: 'one two\nthree\n\nfour five six' })
    let words = countWords(state.doc.toString())
    const edits = [{ from: 3, insert: 'x y' }, { from: 0, to: 9 }, { from: 2, insert: '\n' }, { from: 1, to: 4, insert: "it's" }, { from: 0, insert: 'a ' }]
    for (const e of edits) {
      const tr = state.update({ changes: e })
      words += wordDelta(state.doc, tr.newDoc, tr.changes)
      state = tr.state
      expect(words).toBe(countWords(state.doc.toString()))
    }
  })
})

/** Just enough of a view for the format commands. */
function edit(text: string, fn: (v: EditorView) => void, from = 0, to = text.length): string {
  const view = {
    state: EditorState.create({ doc: text, selection: { anchor: from, head: to } }),
    dispatch(tr: Parameters<EditorState['update']>[0]) {
      this.state = this.state.update(tr).state
    },
    focus() {},
  }
  fn(view as unknown as EditorView)
  return view.state.doc.toString()
}

describe('formatting a selection', () => {
  it('gives every line the format before it takes it away', () => {
    const list = (v: EditorView) => mapLines(v, bulletLine, isBullet)
    expect(edit('- a\nb\n\n- c', list)).toBe('- a\n- b\n\n- c')
    expect(edit('- a\n- b', list)).toBe('a\nb')
    expect(edit('1. a\nb', orderedList)).toBe('1. a\n2. b')
    expect(edit('1. a\n2. b', orderedList)).toBe('a\nb')
  })
  it('leaves spaces at the ends of a selection outside', () => {
    expect(edit('a word here', (v) => toggleInline(v, '**'), 2, 7)).toBe('a **word** here')
    expect(edit('a **word** here', (v) => toggleInline(v, '**'), 2, 11)).toBe('a **word** here'.replace(/\*\*/g, ''))
  })
})

describe('direction', () => {
  it('goes by the first letter', () => {
    for (const s of ['עברית', '- [ ] 12 עברית English', '> عربي', '**עברית**']) expect(runsLeft(s)).toBe(true)
    for (const s of ['', '- 1.', 'English עברית', 'é עברית', '日本 עברית']) expect(runsLeft(s)).toBe(false)
  })
})

describe('image links', () => {
  it('survive any file name', () => {
    for (const name of ['a.png', 'my pic.png', 'shot (1).png', '100% #2?.png', 'a<b>.png', 'ünï.png', 'a%20b.png']) {
      const ref = resolveImage(linkTarget('assets/' + name), '/n')
      expect(ref).toMatchObject({ kind: 'local', path: '/n/assets/' + name })
    }
    expect(linkTarget('assets/ünï-1.png')).toBe('assets/ünï-1.png')
  })
})
