// Only the icons we use are imported, so only those end up in the bundle.

import {
  Bold, CaseSensitive, Check, ChevronDown, ChevronRight, ChevronUp, Code, Command, Ellipsis, Eye, FilePlus, FileText, FolderOpen, Hash, Heading, History,
  Image, Italic, Keyboard, Link, List, ListOrdered, ListTodo, Maximize, Minus, Pilcrow, Plus, Redo2, Regex, Replace, RotateCcw, Save, SaveAll,
  Search, Settings, SquareCode, SunMoon, Strikethrough, Table, TableOfContents, TextQuote, Type, Undo2, WholeWord, X, createElement,
} from 'lucide'

const ICONS = {
  new: FilePlus, open: FolderOpen, recent: History, file: FileText, save: Save, saveas: SaveAll, reload: RotateCcw, undo: Undo2, redo: Redo2,
  bold: Bold, italic: Italic, strike: Strikethrough, code: Code, link: Link, heading: Heading, text: Pilcrow,
  list: List, ordered: ListOrdered, task: ListTodo, quote: TextQuote, codeblock: SquareCode, table: Table, image: Image, rule: Minus,
  outline: TableOfContents, search: Search, replace: Replace, source: Eye, focus: Maximize, numbers: Hash, font: Type,
  palette: Command, colors: SunMoon, keyboard: Keyboard, settings: Settings, menu: Ellipsis, plus: Plus, minus: Minus,
  check: Check, close: X, up: ChevronUp, down: ChevronDown, right: ChevronRight, case: CaseSensitive, word: WholeWord, regex: Regex,
} as const

export function icon(name: string, size = 18): SVGElement {
  return createElement(ICONS[name as keyof typeof ICONS] ?? [], { width: size, height: size, 'stroke-width': 1.75, 'aria-hidden': 'true' })
}
