// CodeMirror configuration per file type.

import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { HighlightStyle, bracketMatching, indentOnInput, syntaxHighlighting, syntaxTree } from '@codemirror/language'
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search'
import { Compartment, EditorState, type Extension, Prec, type Range, RangeSet, StateField } from '@codemirror/state'
import { EditorView, GutterMarker, drawSelection, gutterLineClass, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, type ViewUpdate } from '@codemirror/view'
import { styleTags, tags as t } from '@lezer/highlight'
import type { Mode } from '../types'
import { findPanel } from '../ui/find'
import { eachBlock } from './blocks'
import { direction } from './direction'
import { frontMatter } from './frontMatter'
import { languages, loadLanguage } from './languages'
import { listKeymap } from './lists'
import { livePreview } from './livePreview'
import { noHtml } from './noHtml'
import { tables } from './tables'

// Colors are CSS variables, so a palette change needs no editor reconfiguration.
const highlight = HighlightStyle.define([
  { tag: t.heading, fontWeight: '700', color: 'var(--heading)' },
  { tag: t.strong, fontWeight: '700', color: 'var(--bright)' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: t.link, color: 'var(--link)' },
  { tag: t.url, color: 'var(--muted)' },
  { tag: t.monospace, fontFamily: 'var(--font-code)', fontSize: '0.9em' },
  { tag: t.quote, color: 'var(--quote)' },
  { tag: [t.processingInstruction, t.contentSeparator, t.meta], color: 'var(--muted)' },
  { tag: t.labelName, color: 'var(--muted)' },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: 'var(--muted)', fontStyle: 'italic' },
  { tag: [t.keyword, t.controlKeyword, t.operatorKeyword, t.definitionKeyword, t.moduleKeyword, t.modifier], color: 'var(--c5)' },
  { tag: [t.string, t.special(t.string), t.character, t.regexp], color: 'var(--c2)' },
  { tag: [t.number, t.bool, t.null, t.atom, t.escape], color: 'var(--c3)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName], color: 'var(--c4)' },
  { tag: [t.typeName, t.className, t.namespace, t.tagName], color: 'var(--c6)' },
  { tag: [t.attributeName, t.propertyName, t.self, t.constant(t.variableName)], color: 'var(--c1)' },
  { tag: [t.operator, t.punctuation, t.bracket], color: 'var(--punct)' },
  { tag: t.invalid, color: 'var(--c1)' },
])

const chrome = EditorView.theme({
  '&': { height: '100%', color: 'var(--fg)', backgroundColor: 'transparent' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-text)', lineHeight: 'var(--line-height)', overflowX: 'auto' },
  '.cm-content': { caretColor: 'var(--cursor)', padding: '40px 0 45vh' },
  '.cm-line': { padding: '0 28px' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--cursor)', borderLeftWidth: '2px' },
  // The cursor blinks for ten seconds after the last key or click and then stays: blinking on for ever
  // costs 1-2% of a CPU core for as long as the window has the focus.
  '.cm-cursorLayer': { animationIterationCount: '8 !important' },
  '.cm-selectionBackground': { backgroundColor: 'var(--well)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': { backgroundColor: 'var(--selection)' },
  '.cm-selectionMatch': { backgroundColor: 'var(--well)' },
  '.cm-searchMatch': { backgroundColor: 'var(--match)', outline: 'none', borderRadius: '3px' },
  '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'var(--match-now)', color: 'var(--bright)' },
  '.cm-activeLine': { backgroundColor: 'transparent' },
  '.cm-gutters': { backgroundColor: 'transparent', color: 'var(--muted)', border: 'none', fontFamily: 'var(--font-code)', fontSize: '0.85em' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--fg)' },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 10px 0 16px' },
  // The find bar floats over the corner; the editor still scrolls matches clear of it.
  '.cm-panels.cm-panels-top': {
    position: 'absolute', top: '12px', right: '12px', left: 'auto', width: 'min(440px, calc(100% - 24px))',
    backgroundColor: 'var(--pop)', color: 'var(--fg)', border: '1px solid var(--edge)', borderRadius: '20px',
  },
  '.cm-matchingBracket, .cm-nonmatchingBracket': { backgroundColor: 'var(--chosen)', outline: 'none' },
})

const modeC = new Compartment()
const langC = new Compartment()
const readOnlyC = new Compartment()
const gutterC = new Compartment()

/** Line numbers in Markdown and text files (a setting); code files always have them. */
let proseNumbers = false

class HeadingGutterClass extends GutterMarker {
  constructor(readonly elementClass: string) {
    super()
  }
}
const headingClasses = [1, 2, 3, 4, 5, 6].map((n) => new HeadingGutterClass(`gl-h${n}`))

function headingMarks(state: EditorState): RangeSet<GutterMarker> {
  const marks: Range<GutterMarker>[] = []
  eachBlock(syntaxTree(state), (name, _, from) => {
    const i = name.indexOf('Heading')
    if (i > 0) marks.push(headingClasses[Number(name[i + 7]) - 1].range(state.doc.lineAt(from).from))
  })
  return RangeSet.of(marks)
}

/** Tags gutter rows of heading lines so their numbers line up with the bigger heading text.
 *  Walks only top-level blocks, and only when the document or its parse tree changed. */
const headingGutter = StateField.define<RangeSet<GutterMarker>>({
  create: headingMarks,
  update: (marks, tr) => (tr.docChanged || syntaxTree(tr.state) !== syntaxTree(tr.startState) ? headingMarks(tr.state) : marks),
  provide: (f) => gutterLineClass.from(f),
})

function gutterExtensions(mode: Mode): Extension {
  if (mode === 'code') return [lineNumbers(), highlightActiveLineGutter()]
  if (!proseNumbers) return []
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    mode === 'markdown' ? headingGutter : [],
    EditorView.editorAttributes.of({ class: 'numbered' }),
  ]
}

/** Turn line numbers for Markdown / text files on or off (code files always have them).
 *  Without a view it only sets the value the next document picks up. */
export function setLineNumbers(on: boolean, view?: EditorView, mode?: Mode): void {
  if (on === proseNumbers) return
  proseNumbers = on
  if (view && mode) view.dispatch({ effects: gutterC.reconfigure(gutterExtensions(mode)) })
}

export interface EditorHooks {
  onUpdate: (u: ViewUpdate) => void
  openUrl: (url: string) => void
  /** Return true when the paste was handled (images, links over a selection). */
  onPaste: (e: ClipboardEvent, view: EditorView) => boolean
}

let hooks: EditorHooks
let loadToken = 0

const markdownSupport = markdown({
  base: markdownLanguage,
  codeLanguages: languages,
  htmlTagLanguage: noHtml,
  completeHTMLTags: false,
  addKeymap: false, // listKeymap instead
  extensions: [{ props: [styleTags({ 'HTMLBlock HTMLTag': t.meta })] }, frontMatter],
})

function modeExtensions(mode: Mode, live: boolean): Extension {
  if (mode === 'markdown') {
    return [
      markdownSupport,
      Prec.high(keymap.of(listKeymap)),
      EditorView.lineWrapping,
      direction,
      EditorView.editorAttributes.of({ class: live ? 'mode-prose mode-live' : 'mode-prose mode-source' }),
      live ? [livePreview(hooks.openUrl), tables] : [],
    ]
  }
  if (mode === 'text') {
    return [EditorView.lineWrapping, direction, EditorView.editorAttributes.of({ class: 'mode-prose mode-text' })]
  }
  return [
    highlightActiveLine(),
    bracketMatching(),
    closeBrackets(),
    keymap.of(closeBracketsKeymap),
    indentOnInput(),
    EditorView.editorAttributes.of({ class: 'mode-code' }),
  ]
}

export function createEditor(parent: HTMLElement, h: EditorHooks): EditorView {
  hooks = h
  return new EditorView({ parent })
}

export interface DocOptions {
  content: string
  name: string
  mode: Mode
  live: boolean
  readonly: boolean
}

/** Replace the editor state with a fresh document (new history, new mode). */
export function showDocument(view: EditorView, o: DocOptions): void {
  const token = ++loadToken
  view.setState(
    EditorState.create({
      doc: o.content,
      extensions: [
        history(),
        drawSelection(),
        EditorState.allowMultipleSelections.of(true),
        search({ top: true, createPanel: findPanel }),
        highlightSelectionMatches({ minSelectionLength: 2 }),
        keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
        syntaxHighlighting(highlight),
        chrome,
        modeC.of(modeExtensions(o.mode, o.live)),
        gutterC.of(gutterExtensions(o.mode)),
        langC.of([]),
        readOnlyC.of(EditorState.readOnly.of(o.readonly)),
        EditorView.updateListener.of((u) => hooks.onUpdate(u)),
        EditorView.domEventHandlers({ paste: (e, view) => hooks.onPaste(e, view) }),
        EditorView.contentAttributes.of({ spellcheck: 'false', autocorrect: 'off', autocapitalize: 'off' }),
      ],
    }),
  )
  if (o.mode === 'code') {
    loadLanguage(o.name).then(
      (lang) => {
        if (lang && token === loadToken) view.dispatch({ effects: langC.reconfigure(lang) })
      },
      () => {},
    )
  }
}

/** Switch live preview on or off without touching the document or history. */
export function setLive(view: EditorView, mode: Mode, live: boolean): void {
  view.dispatch({ effects: modeC.reconfigure(modeExtensions(mode, live)) })
}
