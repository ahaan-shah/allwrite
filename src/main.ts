// Bootstrap: config, theme, editor, UI, then the file from the command line.

import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { addImage, onPaste, openUrl, registerActions } from './actions'
import { all, get, run } from './commands'
import { onEditorUpdate, onFileChanged, openFile, quit, showFile } from './doc'
import { createEditor } from './editor/setup'
import { applyFonts } from './fonts'
import { buildKeymap, comboFromEvent } from './keymap'
import { app, on } from './state'
import { applyTheme } from './theme'
import type { Config, OpenedFile, Theme } from './types'
import { closeOverlay, initOverlay, overlayKind, toast } from './ui/overlay'
import { initTooltips } from './ui/tooltip'
import { initTopbar } from './ui/topbar'

interface Init {
  config: Config
  theme: Theme
  file: OpenedFile | null
  home: string
  error: string | null
}

/** Commands that open a panel. */
const PANELS = ['palette', 'settings', 'shortcuts', 'menu', 'open-recent', 'outline']

const IMAGE = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i

async function main(): Promise<void> {
  const init = await invoke<Init>('init')
  app.config = init.config
  app.home = init.home
  applyTheme(init.theme)
  applyFonts(app.config.font)

  registerActions()
  app.view = createEditor(document.getElementById('editor')!, {
    onUpdate: onEditorUpdate,
    openUrl,
    onPaste,
  })
  ;(window as unknown as { allwrite: typeof app }).allwrite = app // handle for debugging and the test harness
  initOverlay()
  initTopbar()
  initTooltips()
  showFile(init.file)
  if (init.error) toast(init.error)

  // One global key handler: every binding runs a command from the registry.
  let keymap = buildKeymap(all(), app.config.keys)
  on('config', () => (keymap = buildKeymap(all(), app.config.keys)))
  window.addEventListener(
    'keydown',
    (e) => {
      const combo = comboFromEvent(e)
      const id = combo && keymap.get(combo)
      if (!id) return
      const open = overlayKind()
      if (open) {
        // A panel's own key closes it, another panel's key switches to that one; the rest wait.
        if (!PANELS.includes(id) || open === 'ask' || open === 'prompt') return
        e.preventDefault()
        e.stopPropagation()
        if (open === id) closeOverlay()
        else run(id)
        return
      }
      // Editing keys inside a plain field (the find bar) are the field's own.
      if (get(id)?.edits && (e.target as HTMLElement).closest?.('input')) return
      e.preventDefault()
      e.stopPropagation()
      run(id)
    },
    true,
  )

  // Escape leaves focus mode when nothing else (find, several cursors) had a use for it.
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.defaultPrevented && document.body.classList.contains('focus-mode')) run('focus')
  })
  // A scroll bar shows while its list moves, and for a moment after.
  let rest = 0
  let moving: Element | null = null
  const still = () => {
    moving?.classList.remove('scrolling')
    moving = null
  }
  document.addEventListener('scroll', (e) => {
    if (!(e.target instanceof Element)) return
    if (moving !== e.target) {
      still()
      moving = e.target
      moving.classList.add('scrolling')
    }
    clearTimeout(rest)
    rest = window.setTimeout(still, 900)
  }, { capture: true, passive: true })
  window.addEventListener('contextmenu', (e) => {
    if (!(e.target as HTMLElement).closest?.('.cm-content, input')) e.preventDefault()
  })

  const win = getCurrentWindow()
  on('doc', () => void win.setTitle(`${app.doc.dirty ? '• ' : ''}${app.doc.name} — allwrite`))
  void win.setTitle(`${app.doc.name} — allwrite`)

  await listen<Theme>('theme-changed', (e) => applyTheme(e.payload))
  await listen<string>('file-changed', (e) => onFileChanged(e.payload))
  await win.onCloseRequested(async (e) => {
    e.preventDefault()
    await quit()
  })
  await getCurrentWebview().onDragDropEvent((e) => {
    if (e.payload.type !== 'drop') return
    const scale = window.devicePixelRatio || 1
    const pos = app.view.posAtCoords({ x: e.payload.position.x / scale, y: e.payload.position.y / scale }) ?? undefined
    const images = e.payload.paths.filter((p) => IMAGE.test(p))
    if (images.length && app.doc.mode === 'markdown') {
      void (async () => {
        for (const p of images) await addImage(p, pos)
      })()
    } else if (e.payload.paths[0]) {
      void openFile(e.payload.paths[0])
    }
  })
}

main().catch((e) => {
  console.error(e)
  document.body.textContent = `allwrite failed to start: ${e}`
})
