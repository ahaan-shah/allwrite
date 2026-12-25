// Every user action, registered once. See commands.ts.

import { redo, undo } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import { invoke } from '@tauri-apps/api/core'
import { open as openDialog } from '@tauri-apps/plugin-dialog'
import { type Command, register } from './commands'
import { ensureFonts, guard, homeShort, newFile, openFile, quit, reloadFromDisk, save, saveAs, toggleSource, updateConfig } from './doc'
import { bulletLine, headingLine, insertCodeBlock, insertLink, insertRule, insertTable, isBullet, isHeading, isQuote, isTask, mapLines, orderedList, quoteLine, taskLine, toggleInline } from './editor/format'
import { headings } from './editor/headings'
import { imageExt, imageFile, imagePaths, insertImageMarkdown } from './editor/images'
import { quickPicks } from './fonts'
import { app } from './state'
import { openFind } from './ui/find'
import { FORMAT_MENU, HEADING_MENU, MAIN_MENU, openMenu } from './ui/menu'
import { prompt, toast } from './ui/overlay'
import { type Item, openPalette, openPicker } from './ui/palette'
import { openSettings } from './ui/settings'
import { openShortcuts } from './ui/shortcuts'

const IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif']

export function openUrl(url: string): void {
  invoke('open_url', { url }).catch((e) => toast(String(e)))
}

/** Images live next to the document, so an untitled document is saved first. */
async function ensureSaved(): Promise<boolean> {
  if (app.doc.path) return true
  if (app.doc.mode !== 'markdown') return false
  toast('Choose where to save this document — images are stored next to it')
  return saveAs()
}

export async function addImages(paths: string[], pos?: number): Promise<void> {
  if (app.doc.readonly || !(await ensureSaved())) return
  const rels: string[] = []
  for (const src of paths) await invoke<string>('import_image', { src }).then((rel) => rels.push(rel), (e) => toast(String(e)))
  if (rels.length) insertImageMarkdown(app.view, rels, pos)
}

/** Save an image's bytes (from a paste or drop) into assets/ and link it. */
async function addImageBytes(file: File, pos?: number): Promise<void> {
  const ext = imageExt(file.type)
  if (!ext) return
  const buf = await file.arrayBuffer() // read before any dialog: the clipboard data does not survive it
  if (!(await ensureSaved())) return
  try {
    insertImageMarkdown(app.view, [await invoke<string>('save_image', new Uint8Array(buf), { headers: { ext } })], pos)
  } catch (e) {
    toast(String(e))
  }
}

/** Ask the backend to read the system clipboard (WebKitGTK does not always pass images to the page). */
async function pasteImageFromSystem(quiet: boolean): Promise<boolean> {
  try {
    // An untitled document needs a place first, but only when there is an image to put there.
    const read = () => invoke<string[]>('paste_image')
    const rels = await read().catch(async (e) => {
      if (e !== 'untitled') throw e
      return (await ensureSaved()) ? read() : null
    })
    if (!rels) return false
    if (!rels.length) {
      if (!quiet) toast('No image on the clipboard')
      return false
    }
    insertImageMarkdown(app.view, rels)
    return true
  } catch (e) {
    toast(String(e))
    return false
  }
}

const URL_RE = /^(https?:\/\/|mailto:|www\.)\S+$/i

/** Editor paste handler: images, copied image files, and URLs pasted over a selection. */
export function onPaste(e: ClipboardEvent, view: EditorView): boolean {
  if (app.doc.mode !== 'markdown' || app.doc.readonly) return false
  const cd = e.clipboardData
  const text = cd?.getData('text/plain') ?? ''
  const uris = cd?.getData('text/uri-list') ?? ''
  const file = cd ? imageFile(cd) : null
  // An image wins unless real text came with it (a browser "Copy image" also puts its URL in text).
  if (file && (!text.trim() || URL_RE.test(text.trim()) || imagePaths(text).length)) {
    e.preventDefault()
    void addImageBytes(file)
    return true
  }
  const paths = imagePaths(uris || text)
  if (paths.length) {
    e.preventDefault()
    void addImages(paths)
    return true
  }
  const sel = view.state.selection.main
  const url = text.trim()
  if (!sel.empty && URL_RE.test(url) && !view.state.sliceDoc(sel.from, sel.to).includes('\n')) {
    // Pasting a link over selected words makes them a link.
    e.preventDefault()
    const label = view.state.sliceDoc(sel.from, sel.to)
    const insert = `[${label}](${url.startsWith('www.') ? 'https://' + url : url})`
    view.dispatch({ changes: { from: sel.from, to: sel.to, insert }, selection: { anchor: sel.from + insert.length }, userEvent: 'input.paste' })
    return true
  }
  if (!text && !uris) {
    // Nothing the page can see: probably an image WebKit did not expose. Ask the system.
    e.preventDefault()
    void pasteImageFromSystem(true)
    return true
  }
  return false
}

async function pickImage(): Promise<void> {
  if (!(await ensureSaved())) return
  const picked = await openDialog({ multiple: false, defaultPath: app.doc.dir, filters: [{ name: 'Images', extensions: IMAGE_EXTS }] })
  if (typeof picked === 'string') await addImages([picked])
  app.view.focus()
}

export async function pickFont(slot: 'text' | 'code', onClose?: () => void): Promise<void> {
  const fonts = await ensureFonts()
  const quick = quickPicks(slot, fonts)
  const names = [...quick, ...fonts.filter((f) => !quick.includes(f))]
  openPicker(
    'picker',
    names.map((name) => ({
      label: name,
      hint: name === app.config.font[slot] ? 'In use' : undefined,
      run: () => updateConfig((c) => (c.font[slot] = name)),
    })),
    slot === 'text' ? 'Text font' : 'Code font',
    { start: names.indexOf(app.config.font[slot]), limit: 2000, onClose },
  )
}

async function pickRecent(): Promise<void> {
  const recent = await invoke<string[]>('recent_files')
  if (!recent.length) return toast('No recent files')
  openPicker('open-recent', recent.map(recentItem), 'Open recent')
}

function recentItem(path: string): Item {
  const cut = path.lastIndexOf('/')
  return { label: path.slice(cut + 1), hint: homeShort(path.slice(0, cut)), icon: 'file', run: () => openFile(path) }
}

/** The commands show at once; recent files and fonts join as soon as they are read. */
function showPalette(): void {
  const add = openPalette()
  void invoke<string[]>('recent_files').then((recent) => add(recent.filter((p) => p !== app.doc.path).map(recentItem)), () => {})
  void ensureFonts().then((fonts) => {
    add(
      (['text', 'code'] as const).flatMap((slot) =>
        quickPicks(slot, fonts).map((name) => ({ label: `${slot === 'text' ? 'Text' : 'Code'} font: ${name}`, icon: 'font', run: () => updateConfig((c) => (c.font[slot] = name)) })),
      ),
    )
  })
}

/** Jump to a heading: a picker over every heading in the document. */
function outline(): void {
  const { state } = app.view
  const items: Item[] = []
  let here = 0
  for (const { level, title, from } of headings(state)) {
    if (from <= state.selection.main.head) here = items.length
    items.push({
      label: title || '(empty heading)',
      depth: level - 1,
      run: () => app.view.dispatch({ selection: { anchor: state.doc.lineAt(from).to }, effects: EditorView.scrollIntoView(from, { y: 'start', yMargin: 40 }) }),
    })
  }
  if (!items.length) return toast('No headings in this document')
  openPicker('outline', items, 'Go to heading', { limit: 2000, start: here })
}

async function gotoLine(): Promise<void> {
  const doc = app.view.state.doc
  const typed = await prompt(`Go to line, 1 to ${doc.lines.toLocaleString()}`, 'Line, or line:column')
  const m = /^\s*(\d+)(?:\s*[:,]\s*(\d+))?\s*$/.exec(typed ?? '')
  if (!m) return
  const line = app.view.state.doc.line(Math.max(1, Math.min(app.view.state.doc.lines, Number(m[1]))))
  const pos = Math.min(line.to, line.from + Math.max(0, Number(m[2] ?? 1) - 1))
  app.view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) })
}

function zoom(delta: number): void {
  updateConfig((c) => (c.font.size = delta === 0 ? 16 : Math.max(9, Math.min(40, c.font.size + delta))))
}

/** What the toggle buttons and menus call the heading level of the cursor's line. */
function headingLevel(): number {
  const { doc, selection } = app.view.state
  return /^\s{0,3}(#{1,6})(?:\s|$)/.exec(doc.lineAt(selection.main.head).text)?.[1].length ?? 0
}

export function registerActions(): void {
  const v = () => app.view
  const inMarkdown = () => app.doc.mode === 'markdown' && !app.doc.readonly
  /** A command that edits Markdown text: only offered there, and only with the focus in the text. */
  const fmt = (id: string, label: string, icon: string, keys: string, fn: () => void, extra: Partial<Command> = {}): Command => ({
    id, label, icon, keys, edits: true, enabled: inMarkdown, run: () => (inMarkdown() ? fn() : undefined), ...extra,
  })
  const level = (n: number) => () => mapLines(v(), (t) => headingLine(t, n), n ? isHeading(n) : undefined)
  register(
    { id: 'new', label: 'New file', keys: 'Ctrl+N', icon: 'new', run: newFile },
    { id: 'open', label: 'Open file…', keys: 'Ctrl+O', icon: 'open', run: () => openFile() },
    { id: 'open-recent', label: 'Open recent…', keys: 'Ctrl+Shift+R', icon: 'recent', run: pickRecent },
    { id: 'save', label: 'Save', keys: 'Ctrl+S', icon: 'save', run: () => save() },
    { id: 'save-as', label: 'Save as…', keys: 'Ctrl+Shift+S', icon: 'saveas', run: saveAs },
    { id: 'reload', label: 'Reload from disk', icon: 'reload', enabled: () => !!app.doc.path, run: async () => { if (await guard()) await reloadFromDisk() } },

    { id: 'undo', label: 'Undo', keys: 'Ctrl+Z', icon: 'undo', edits: true, run: () => undo(v()) },
    { id: 'redo', label: 'Redo', keys: 'Ctrl+Shift+Z', icon: 'redo', edits: true, run: () => redo(v()) },

    fmt('bold', 'Bold', 'bold', 'Ctrl+B', () => toggleInline(v(), '**')),
    fmt('italic', 'Italic', 'italic', 'Ctrl+I', () => toggleInline(v(), '*')),
    fmt('strike', 'Strikethrough', 'strike', 'Ctrl+Shift+X', () => toggleInline(v(), '~~')),
    fmt('code', 'Inline code', 'code', 'Ctrl+`', () => toggleInline(v(), '`')),
    fmt('link', 'Link', 'link', 'Ctrl+K', () => insertLink(v())),
    fmt('h1', 'Heading 1', 'heading', 'Ctrl+1', level(1), { checked: () => headingLevel() === 1 }),
    fmt('h2', 'Heading 2', 'heading', 'Ctrl+2', level(2), { checked: () => headingLevel() === 2 }),
    fmt('h3', 'Heading 3', 'heading', 'Ctrl+3', level(3), { checked: () => headingLevel() === 3 }),
    fmt('normal', 'Normal text', 'text', 'Ctrl+0', level(0), { checked: () => headingLevel() === 0 }),
    fmt('bullet', 'Bullet list', 'list', 'Ctrl+Shift+8', () => mapLines(v(), bulletLine, isBullet)),
    fmt('ordered', 'Numbered list', 'ordered', 'Ctrl+Shift+7', () => orderedList(v())),
    fmt('task', 'Task list', 'task', 'Ctrl+Shift+T', () => mapLines(v(), taskLine, isTask)),
    fmt('quote', 'Quote', 'quote', 'Ctrl+Shift+.', () => mapLines(v(), quoteLine, isQuote)),
    fmt('codeblock', 'Code block', 'codeblock', 'Ctrl+Alt+C', () => insertCodeBlock(v())),
    fmt('table', 'Table', 'table', '', () => insertTable(v())),
    fmt('image', 'Image…', 'image', 'Ctrl+Shift+I', () => void pickImage()),
    fmt('rule', 'Horizontal line', 'rule', '', () => insertRule(v())),
    fmt('paste-image', 'Paste image from clipboard', 'image', 'Ctrl+Shift+V', () => void pasteImageFromSystem(false)),
    fmt('heading', 'Heading', 'heading', '', () => openMenu('heading-menu', HEADING_MENU, 'heading'), { hidden: true }),
    fmt('format', 'Format and insert', 'plus', '', () => openMenu('format-menu', FORMAT_MENU, 'format'), { hidden: true }),

    { id: 'find', label: 'Find', keys: 'Ctrl+F', icon: 'search', run: () => openFind(v(), false) },
    { id: 'replace', label: 'Find and replace', keys: 'Ctrl+H', icon: 'replace', run: () => openFind(v(), true) },
    { id: 'outline', label: 'Go to heading…', keys: 'Ctrl+Shift+O', icon: 'outline', enabled: () => app.doc.mode === 'markdown', run: outline },
    { id: 'goto-line', label: 'Go to line…', keys: 'Ctrl+Alt+G', icon: 'numbers', run: gotoLine },

    { id: 'source', label: 'Show Markdown source', keys: 'Ctrl+E', icon: 'source', enabled: () => app.doc.mode === 'markdown', checked: () => app.sourceMode, run: toggleSource },
    {
      id: 'focus', label: 'Focus mode', keys: 'Ctrl+Shift+F', icon: 'focus', checked: () => document.body.classList.contains('focus-mode'),
      run: () => {
        document.body.classList.toggle('focus-mode')
        v().focus()
      },
    },
    {
      id: 'line-numbers', label: 'Line numbers', keys: 'Ctrl+Alt+L', icon: 'numbers', checked: () => app.config.app.line_numbers, enabled: () => app.doc.mode !== 'code',
      run: () => updateConfig((c) => (c.app.line_numbers = !c.app.line_numbers)),
    },
    { id: 'zoom-in', label: 'Larger text', keys: 'Ctrl+=', run: () => zoom(1) },
    { id: 'zoom-out', label: 'Smaller text', keys: 'Ctrl+-', run: () => zoom(-1) },
    { id: 'zoom-reset', label: 'Normal text size', keys: 'Ctrl+Shift+0', run: () => zoom(0) },
    { id: 'text-font', label: 'Text font…', icon: 'font', run: () => pickFont('text') },
    { id: 'code-font', label: 'Code font…', icon: 'font', run: () => pickFont('code') },
    {
      id: 'theme-mode', label: 'Colors: system, light or dark', icon: 'colors',
      run: () => {
        const next = ({ system: 'light', light: 'dark', dark: 'system' } as const)[app.config.app.mode] ?? 'system'
        updateConfig((c) => (c.app.mode = next))
        toast(`Color mode: ${next}`)
      },
    },
    {
      id: 'autosave', label: 'Save automatically', icon: 'save', checked: () => app.config.app.autosave,
      run: () => {
        updateConfig((c) => (c.app.autosave = !c.app.autosave))
        toast(app.config.app.autosave ? 'Changes are saved as you type' : 'Changes are saved when you save')
      },
    },

    { id: 'menu', label: 'Menu', keys: 'F10', icon: 'menu', hidden: true, run: () => openMenu('menu', MAIN_MENU, 'menu') },
    { id: 'palette', label: 'All commands…', keys: 'Ctrl+P', icon: 'palette', hidden: true, run: showPalette },
    { id: 'shortcuts', label: 'Keyboard shortcuts', keys: 'Ctrl+/', icon: 'keyboard', run: openShortcuts },
    { id: 'settings', label: 'Settings', keys: 'Ctrl+,', icon: 'settings', run: openSettings },
    { id: 'quit', label: 'Quit', keys: 'Ctrl+Q', icon: 'close', run: quit },
  )
}
