// The open document: new / open / save / reload, dirty tracking, config updates.

import type { ViewUpdate } from '@codemirror/view'
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog'
import { imageCtx } from './editor/images'
import { modeFor } from './editor/languages'
import { setLineNumbers, setLive, showDocument } from './editor/setup'
import { applyFonts } from './fonts'
import { app, emit } from './state'
import { wordDelta } from './stats'
import { difference, lineEnding } from './text'
import type { Config, FileChange, OpenedFile, SaveError } from './types'
import { ask, hideNotice, overlayKind, showNotice, toast } from './ui/overlay'

const LARGE = 5_000_000

export function showFile(f: OpenedFile | null): void {
  const content = f?.content ?? ''
  const large = content.length > LARGE
  const { eol, mixed } = lineEnding(content)
  clearTimeout(autosaveTimer)
  app.doc = {
    path: f?.path ?? '',
    name: f?.name ?? 'Untitled',
    dir: f?.dir ?? '',
    mode: modeFor(f?.name ?? ''),
    dirty: false,
    readonly: f?.readonly ?? false,
    eol,
    bom: f?.bom ?? false,
    conflict: null,
    force: false,
    large,
  }
  imageCtx.dir = app.doc.dir
  imageCtx.remote = app.config.app.remote_images
  setLineNumbers(app.config.app.line_numbers)
  showDocument(app.view, {
    content,
    name: app.doc.name,
    mode: app.doc.mode,
    live: !app.sourceMode && !large,
    readonly: app.doc.readonly,
  })
  app.saved = app.view.state.doc
  app.words = -1
  hideNotice()
  emit('doc')
  emit('mode')
  emit('cursor')
  app.view.focus()
  if (app.doc.readonly) toast('Not valid UTF-8 — opened read-only')
  else if (mixed) toast(`Mixed line endings — saving makes them all ${eol === '\r\n' ? 'Windows' : eol === '\r' ? 'old Mac' : 'Unix'} ones`)
  else if (large && app.doc.mode === 'markdown') toast('Large file — live preview is off')
}

let autosaveTimer = 0

const autosaves = () => app.config.app.autosave && !!app.doc.path && !app.doc.readonly && !app.doc.conflict

function armAutosave(): void {
  clearTimeout(autosaveTimer)
  if (!app.doc.dirty || !autosaves()) return
  autosaveTimer = window.setTimeout(() => {
    if (app.doc.dirty && autosaves()) void save()
  }, 1200)
}

/** Dim the buttons while typing, until the mouse moves. */
function stepBack(): void {
  const c = document.body.classList
  if (c.contains('typing')) return
  c.add('typing')
  window.addEventListener('mousemove', () => c.remove('typing'), { once: true })
}

export function onEditorUpdate(u: ViewUpdate): void {
  if (u.docChanged) {
    if (app.words >= 0) {
      const n = app.words + wordDelta(u.startState.doc, u.state.doc, u.changes)
      app.words = Number.isNaN(n) ? -1 : n
    }
    const saved = app.saved
    const dirty = !saved || u.state.doc.length !== saved.length || !u.state.doc.eq(saved)
    if (dirty !== app.doc.dirty) {
      app.doc.dirty = dirty
      emit('doc')
    }
    if (u.transactions.some((t) => t.isUserEvent('input') || t.isUserEvent('delete'))) {
      stepBack()
    }
    armAutosave()
  }
  if (u.docChanged || u.selectionSet) emit('cursor')
}

/** Returns true when it is fine to replace the current document. */
export async function guard(): Promise<boolean> {
  if (!app.doc.dirty) return true
  if (autosaves() && (await save())) return true
  const changed = app.doc.conflict === 'changed'
  const r = await ask(
    changed ? `${app.doc.name} was also changed by another program. Save your version over it?` : `Save changes to ${app.doc.name}?`,
    [
      { label: changed ? 'Save mine' : 'Save', value: 'save', primary: true },
      { label: 'Discard', value: 'discard' },
      { label: 'Cancel', value: 'cancel' },
    ],
  )
  if (r === 'save') return save(changed)
  if (r === 'discard') clearTimeout(autosaveTimer)
  return r === 'discard'
}

export async function newFile(): Promise<void> {
  if (!(await guard())) return
  await invoke('close_file')
  showFile(null)
}

export async function openFile(path?: string): Promise<void> {
  if (!path) {
    const picked = await openDialog({ multiple: false, directory: false, defaultPath: app.doc.dir || undefined })
    if (typeof picked !== 'string') return
    path = picked
  }
  if (!(await guard())) return
  try {
    showFile(await invoke<OpenedFile>('read_file', { path }))
  } catch (e) {
    toast(String(e))
  }
}

/** Saves run one after another, so an older text never lands on top of a newer one. */
let saving: Promise<unknown> = Promise.resolve()

function writeTo(path: string, force: boolean): Promise<boolean> {
  const mine = app.doc
  const run = saving.then(() => (app.doc === mine ? write(path, force) : false))
  saving = run
  return run
}

async function write(path: string, force: boolean): Promise<boolean> {
  const mine = app.doc
  const text = app.view.state.doc
  clearTimeout(autosaveTimer)
  let f: OpenedFile
  try {
    f = await invoke<OpenedFile>('write_file', { path, content: text.sliceString(0, text.length, mine.eol), bom: mine.bom, force: force || mine.force })
  } catch (e) {
    if (app.doc === mine) saveFailed(path, e as SaveError)
    return false
  }
  if (app.doc !== mine) return true
  const renamed = f.path !== mine.path
  const reopened = mine.readonly
  Object.assign(mine, { path: f.path, name: f.name, dir: f.dir, conflict: null, force: false, readonly: false })
  app.saved = text
  imageCtx.dir = f.dir
  const mode = modeFor(f.name)
  if (mode !== mine.mode || reopened) {
    // Another file type, or no longer read-only: set the editor up again. (Typing went on during the save.)
    const { doc, selection } = app.view.state
    mine.mode = mode
    showDocument(app.view, { content: doc.toString(), name: f.name, mode, live: !app.sourceMode && !mine.large, readonly: false })
    app.view.dispatch({ selection })
    emit('mode')
  } else if (renamed) refreshLive() // images now resolve against the new folder
  mine.dirty = !app.view.state.doc.eq(text)
  hideNotice()
  emit('doc')
  armAutosave()
  return true
}

function saveFailed(path: string, e: SaveError): void {
  if (e?.kind === 'conflict') return onFileChanged([path, e.message])
  const why = e?.kind === 'error' ? e.message : String(e)
  showNotice(`Not saved: ${why}`, [
    { label: 'Try again', run: () => void save() },
    { label: 'Save as…', run: () => void saveAs() },
  ])
}

/** Save. `force` replaces the file even if another program changed it. */
export async function save(force = false): Promise<boolean> {
  if (app.doc.readonly) {
    toast('This file is read-only (not valid UTF-8). Use Save as.')
    return false
  }
  if (!app.doc.path) return saveAs()
  // Saving a file that was deleted brings it back; one that was changed is not replaced without asking.
  return writeTo(app.doc.path, force || app.doc.conflict === 'gone')
}

export async function saveAs(): Promise<boolean> {
  const mine = app.doc
  const suggested = mine.path || (mine.dir ? `${mine.dir}/untitled.md` : 'untitled.md')
  const path = await saveDialog({ defaultPath: suggested })
  if (!path || app.doc !== mine) return false
  return writeTo(path, true) // the dialog has asked about replacing a file
}

/** Take over what is on disk. Undo brings back the text from before. */
export async function reloadFromDisk(): Promise<void> {
  const mine = app.doc
  const before = app.view.state.doc
  if (!mine.path) return
  let f: OpenedFile
  try {
    f = await invoke<OpenedFile>('read_file', { path: mine.path })
  } catch (e) {
    return toast(String(e))
  }
  if (app.doc !== mine) return
  if (!f.exists) return onFileChanged([mine.path, 'gone'])
  // Typed while the file was being read: that is not to be lost.
  if (app.view.state.doc !== before) return onFileChanged([mine.path, 'changed'])
  if (f.readonly !== mine.readonly) return showFile(f)
  const { view } = app
  const change = difference(before.toString(), f.content.replace(/\r\n?/g, '\n'))
  const tr = view.state.update({ changes: change ?? [], userEvent: 'reload' })
  Object.assign(mine, { conflict: null, force: false, eol: lineEnding(f.content).eol, bom: f.bom })
  app.saved = tr.newDoc
  if (change) view.dispatch(tr)
  mine.dirty = false
  hideNotice()
  emit('doc')
}

/** Another program changed, deleted or put back the open file. */
export function onFileChanged([path, change]: [string, FileChange]): void {
  const { doc } = app
  if (path !== doc.path) return
  doc.force = false
  if (change === 'same') {
    doc.conflict = null
    doc.dirty = !app.saved || !app.view.state.doc.eq(app.saved)
    hideNotice()
    armAutosave()
    return emit('doc')
  }
  if (change === 'changed' && !doc.dirty) return void reloadFromDisk()
  doc.conflict = change
  if (change === 'gone') {
    // The only copy is the one in the window now.
    app.saved = null
    doc.dirty = true
    showNotice(`${doc.name} was deleted or moved.`, [{ label: 'Save it again', run: () => void save() }])
  } else {
    showNotice(`${doc.name} was changed by another program.`, [
      { label: 'Reload', run: () => void reloadFromDisk() },
      {
        label: 'Keep mine',
        run: () => {
          doc.conflict = null
          doc.force = true // the next save may replace it
          armAutosave()
        },
      },
    ])
  }
  emit('doc')
}

export function refreshLive(): void {
  setLive(app.view, app.doc.mode, !app.sourceMode && !app.doc.large)
}

export function toggleSource(): void {
  app.sourceMode = !app.sourceMode
  refreshLive()
  emit('mode')
  app.view.focus()
}

// ---- config ----

let configTimer = 0

export function updateConfig(change: (c: Config) => void): void {
  const { mode } = app.config.app
  change(app.config)
  applyFonts(app.config.font)
  if (imageCtx.remote !== app.config.app.remote_images) {
    imageCtx.remote = app.config.app.remote_images
    refreshLive()
  }
  setLineNumbers(app.config.app.line_numbers, app.view, app.doc.mode)
  armAutosave()
  emit('config')
  clearTimeout(configTimer)
  configTimer = window.setTimeout(saveConfig, 300)
  // The colors come from the backend, so a new color mode goes there at once.
  if (mode !== app.config.app.mode) void saveConfig()
}

async function saveConfig(): Promise<void> {
  clearTimeout(configTimer)
  configTimer = 0
  await invoke('set_config', { config: app.config }).catch((e) => toast(`Settings not saved: ${e}`))
}

export async function ensureFonts(): Promise<string[]> {
  if (!app.fonts) app.fonts = await invoke<string[]>('list_fonts').catch(() => [])
  return app.fonts
}

/** Leave the app, unless there are changes to save and the answer is Cancel. */
export async function quit(): Promise<void> {
  if (overlayKind() === 'ask') return // asking already
  if (!(await guard())) return
  await saving.catch(() => {})
  if (configTimer) await saveConfig()
  await getCurrentWindow().destroy()
}

/** A folder with the home folder written as ~. */
export function homeShort(dir: string): string {
  return app.home && (dir + '/').startsWith(app.home + '/') ? '~' + dir.slice(app.home.length) : dir
}
