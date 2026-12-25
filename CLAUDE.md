# allwrite

Minimal live-preview Markdown / text / code editor for Linux (Hyprland + pywal).
Rust + Tauri 2 (system WebKitGTK) + CodeMirror 6, plain TypeScript, no UI framework.
`PLAN.md` is the spec: goals, feature tables, keybinds, phases. Read it before changing behavior.

## Priorities

1. **Low RAM** (target under 100 MB total PSS across `allwrite` + `WebKitWebProcess` + `WebKitNetworkProcess`) and 0% idle CPU.
   No polling or idle timers: everything is inotify / D-Bus signal / DOM event driven. One-shot debounce timers after user input are fine.
2. The file on disk is always the plain text the user typed. Live preview is decorations only; never reformat the document.
3. Every action is a command in the registry (`src/commands.ts`, defined in `src/actions.ts`). Buttons, keybinds and the palette all run commands; do not wire behavior anywhere else.

## Do not disturb the desktop

The user works on this machine while sessions run. **Never open the app on their current workspace or grab their screen.** On 2026-11-15 they allowed test launches on **Hyprland workspace 9** (they work on 1); confirm that still holds before relying on it in a new session.

- `scripts/run-ws9.sh [VAR=value ...] [-- file]` starts the release build, with settings of its own, on workspace 9 without switching to it (`hl.exec_cmd(cmd, { workspace = "9 silent" })`). Hyprland here uses the Lua API (`hyprctl eval`); the old `hyprctl dispatch exec "[rules] cmd"` syntax fails.
- Dev hooks in the real app (cost nothing when unset): `ALLWRITE_SNAPSHOT=/path/out.png` writes a PNG of the page after `ALLWRITE_SNAPSHOT_DELAY` ms (default 3000); `ALLWRITE_EVAL='<js>'` runs JS in the page halfway through that delay. `window.allwrite` is the app state (`allwrite.view` is the CodeMirror view); synthetic `keydown` events on `window` trigger commands.
- `scripts/preview-headless.sh out.png 'file=test.md&cursor=420&keys=Ctrl+P&type=font' 900x760` renders the built frontend in headless Chromium with a mocked backend (`tests/harness/mock.js`), no window at all. Needs `npm run build`. Hash options: `file` (test.md or a file in tests/harness/), `cursor`, `scroll`, `keys` (combos separated by `;`), `type`, `after` (combos pressed after `type`), `hover` (top-bar command id; shows its tooltip), `numbers=1` (line numbers on). Chromium is not WebKit: it did not catch the lazy-image bug below.
- Always `pkill -x allwrite` when done and check `hyprctl activeworkspace` is still the user's.

## Commands

```
npm run build                      # typecheck + bundle frontend into dist/
npm test                           # vitest (tests/*.test.ts)
(cd src-tauri && cargo test --release)
tests/harness/in-app.py caret|ui   # tests in the real app on workspace 9: cursor walk, menus / colors / focus mode
tests/harness/safety.py            # file safety in the real app, byte for byte (own folders)
tests/harness/load.py [binary ...] # 10,000 lines and 200 pictures: times, memory, idle CPU, builds side by side
scripts/shoot-ws9.py out-prefix    # pictures of the real app, page by page (--file --size --theme --config --js)
npx tauri build --no-bundle        # release binary: src-tauri/target/release/allwrite (embeds dist/)
npx tauri dev                      # dev mode with hot reload (opens a window)
scripts/measure.sh                 # PSS of a running allwrite + its WebKit processes
scripts/install.sh [--default]     # per-user install into ~/.local
```

`npm run` / `npx` exit with 220 and no message on this machine unless `npm_config_script_shell=/usr/bin/bash` is set; `node_modules/.bin/tsc`, `vitest`, `vite` work directly.

Reuse the release profile for tests (`cargo test --release`) so the dependency build is shared.

## Layout

```
src/                 frontend
  main.ts            bootstrap, global key handler, backend events, drag-drop, close guard
  actions.ts         all command definitions      commands.ts  registry      keymap.ts  combo strings + overrides
  doc.ts             open/save/reload, conflicts, autosave, quit, config     state.ts   shared state + event bus
  text.ts            line endings, smallest difference between two texts     stats.ts   word count
  theme.ts           palette -> CSS variables, contrast check                fonts.ts   font slots -> CSS variables
  editor/setup.ts    CodeMirror extensions per mode (markdown | text | code), highlight style, chrome theme
  editor/livePreview.ts   the core: buildDecorations(state, visibleRanges) + ViewPlugin
  editor/images.ts   image widget, path resolution, paste helpers   widgets.ts  bullet / hr / checkbox / fence label
  editor/tables.ts   GFM table widget                               headings.ts, blocks.ts  heading list, syntax-tree helpers
  editor/lists.ts    Enter / Backspace / Tab in lists: renumber and re-indent in one undoable change
  editor/format.ts   bold, headings, lists...                   languages.ts  mode by file name, lazy language load
  editor/direction.ts     right-to-left lines                   frontMatter.ts  YAML block at the top of a note
  editor/noHtml.ts   stands in for lang-html inside lang-markdown (see vite.config.ts; saves 160 KB of startup JS)
  ui/                topbar, menu, palette (also the generic picker), find, settings, shortcuts, tooltip, overlay (panels/notice/toast), icons
src-tauri/src/
  main.rs            Tauri commands, watcher thread, lean env + WebKit tuning, snapshot/eval dev hooks
  gpu_guard.rs       keeps WebKit from waking a suspended GPU (exports __open_2, see build.rs)
  doc.rs             the open file: open, save, check; refuses to save over a change nobody has seen
  files.rs           read, atomic write (keeps permissions, owner, links, BOM), image import, recent files
  theme.rs           pywal -> portal -> built-in palette        config.rs  config.toml        fonts.rs  fc-list
  clipboard.rs       system clipboard image via wl-paste / xclip
tests/               vitest; tests/harness/ has the headless preview mock, the real-app tests and the notes they use
  harness/kitchen/   the kitchen-sink note with its pictures: can be copied anywhere; pictures from make-kitchen-images.sh
packaging/           .desktop + PKGBUILD
install.sh           release installer (curl | sh); scripts/install.sh installs a local build
.github/workflows/   ci.yml (tests), release.yml (tag -> GitHub release)
docs/screenshots/    README images
```

## Things that are easy to get wrong

- **Non-async Tauri commands run on the GTK main thread.** A blocked or deadlocked command freezes the window. Never hold a `Mutex` guard across a call that locks again; note that a guard created inside a struct literal or call expression lives until the end of that whole statement (this caused a startup hang once, in `init`).
- The watcher ignores our own saves by comparing content hashes (`Doc.hash`), so set the hash before writing.
- Every `<img>` a widget made must be let go in its `destroy()` (`releaseImages`): otherwise pictures stay decoded until garbage collection.
- Live preview only walks `view.visibleRanges`. Each decoration carries `spec.kind` so tests can assert on it. The image widget is identical whether the syntax is hidden or shown, so the image does not reload when the cursor enters.
- Editor colors are CSS variables inside the CodeMirror theme and highlight style, so a palette change is just `applyTheme()`; no editor reconfiguration.
- CodeMirror's base theme beats plain stylesheet rules for its own classes; put those overrides in the `chrome` theme in `editor/setup.ts`, and keep `styles.css` for our own classes.
- Key combos are matched from `event.code` for digits and punctuation (so `Ctrl+Shift+8` works) and from `event.key` for letters.
- Local images load through the asset protocol. The document's folder is allowed when a file opens; absolute paths elsewhere go through the `allow_image` command (image extensions only). The CSP in `tauri.conf.json` must keep `asset:` in `img-src`.
- Permissions for window APIs used from JS live in `src-tauri/capabilities/default.json`; a new `@tauri-apps/api` call usually needs an entry there.

## Deviations from PLAN.md

- Portal fallback uses gio D-Bus from the `gtk` crate (already linked) instead of `zbus`, and is only set up when pywal's `colors.json` is absent.
- Fonts come from `fc-list` rather than linking fontconfig.
- Top bar: undo/redo buttons left of the filename; one heading button (opens a picker); Save As, Replace and zoom are keys + palette only. Tooltips are our own `#tooltip` element (from `data-tip`), not native `title`, so they follow the theme.
- Line numbers: setting `[app] line_numbers` (Settings, `Ctrl+Alt+L`) for Markdown / text, beside the centered column; code files always have them. Heading rows get `gl-hN` gutter classes so numbers line up with big headings. `#editor` has `isolation: isolate` because CodeMirror's gutter z-index would cover overlays.
- Keyboard shortcut cheat sheet: `Ctrl+/` (`ui/shortcuts.ts`), built from the registry plus a short list of CodeMirror's own keys. Not `Ctrl+K`, which is Insert link. Note `Ctrl+/` replaces CodeMirror's toggle-comment in code files.
- No "Start writing…" placeholder in empty documents (removed at the user's request).
- Lists and quotes: each visible line gets a path such as "LQL" (list item / quote); the line's indent and bars come from it, and everything before the text sits in a `.cm-li-box` of zero net width that grows to the left. So the text column depends only on the nesting, never on the marker, and showing the raw marker moves nothing. `in-app.py caret` checks exactly that.
- Interface: docview's design language (sibling app). Panels never leave a lit row behind: one handler decides which row has `.on`, menus and pickers have no `:hover` styling.
- Colors: `[app] mode` = system / light / dark (settings, palette). Light / dark use pywal's palette when it has that lightness, else the built-in one.
- The cursor blinks 8 times after the last key and then stays on: a blinking cursor repaints forever (about 2% CPU).
- Tables render as an HTML table widget (`editor/tables.ts`, a StateField because block widgets cannot come from a ViewPlugin) and show raw when the cursor is inside.
- Headings default to the text color (theme slot `heading = "foreground"`), drawn a step brighter as `--strong`; set `[theme] heading = "color6"` for the old teal.
- Image paste: the page's clipboard data is used when WebKit exposes it; when a paste carries no text at all, the async `paste_image` command reads the system clipboard with `wl-paste` (xclip on X11). `Ctrl+Shift+V` forces that path. Pasting into an untitled document asks where to save it first.

## Memory and speed (measured 2026-12-25)

Before = the build before the redesign. Medians of 4 runs, builds taking turns, 1434x772 window at scale 2. PSS varies by about 2 MB between runs.

| | Before | Now |
|---|---|---|
| Total PSS, small note (allwrite ~77, WebKitWebProcess ~106, WebKitNetworkProcess ~21) | 204 MB | 205 MB |
| Window with its file open | 554 ms | 517 ms |
| Idle CPU, cursor in the window | 0.45 s in 20 s | 0-0.01 s |
| One letter in a 4,700-line note | 43 ms | 25 ms |
| 50,000 characters pasted / replace all in that note | 104 / 326 ms | 72 / 297 ms |
| PSS after scrolling past 200 pictures, at its highest | ~750 MB | ~300 MB |

`tests/harness/load.py old-binary new-binary` repeats the heavy part. In a 10,000-line note one letter takes 65 ms at the top and about 240 ms at the end: the Markdown parser goes over its list of blocks on every change.
The baseline JIT alone (`JSC_useJIT=1 JSC_useDFGJIT=0`) would make typing about 3.6 times faster for 7-10 MB; not taken, memory comes first.

**The sub-100 MB goal is not met and is not reachable on WebKitGTK**: what remains is WebKit/JSC code pages (~75 MB), two full-window software backing stores at scale 2 (~35-40 MB) and heaps. PLAN.md section 3 says to revisit the stack above 150 MB; that decision is the user's (the alternative it names is native GTK4, ~50 MB; docview, native Qt, takes ~75 MB).

What the lean setup does (`LEAN_ENV` + `gpu_guard.rs`; `ALLWRITE_GPU=1` turns all of it off):
- Software rendering, no EGL: otherwise both processes load the NVIDIA + Mesa/LLVM driver stacks (~80 MB).
- `JSC_useJIT=0` (~40 MB) and `Malloc=1` (~20 MB).
- `gpu_guard.rs`: WebKit opens every `/dev/dri/card*` at page load; on this hybrid laptop that woke the sleeping NVIDIA GPU and blocked startup for ~2.2 s on every launch after the GPU had gone back to sleep. The binary exports its own `__open_2` that refuses DRM nodes whose device is runtime-suspended. If startup gets slow again, check `/sys/bus/pci/devices/0000:01:00.0/power/runtime_status` before and after a launch.
- These variables are removed from the environment of `xdg-open` so browsers do not inherit them.

## Status

Phases 1-5 of PLAN.md are implemented; redesigned as docview's sibling in 2026-12.
Verified in the real WebKitGTK app on 2026-12-25: every part of the kitchen-sink note (dark, light, narrow, large text, source view, focus mode), lists and quotes while the cursor walks through, clicks on letters, file safety (38 cases in `safety.py`), pywal live recolor, Light / Dark / System, menus and Escape, closing with unsaved changes, autosave, load test.
**Not yet exercised in the real app:** native open/save dialogs, a real drag-drop, image paste from the system clipboard, the portal fallback, recovery when WebKit's web process crashes.

Known WebKitGTK quirks: `loading="lazy"` images never loaded, so image widgets load eagerly. The user's AT-SPI registry fails to start (harmless warnings on stderr).

## Git and releases

Public repository `ahaan-shah/allwrite` on GitHub, branch `main`. Commit after each working change. Never commit secrets (see `.gitignore`).

Releasing: bump the version in `package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json` and `packaging/PKGBUILD`, add a `## X.Y.Z (date)` section to `CHANGELOG.md` (it becomes the release text), commit, then push a tag `vX.Y.Z`.
`.github/workflows/release.yml` builds on Ubuntu 24.04 (x86-64 and ARM64, glibc 2.39 baseline) and publishes `allwrite-vX.Y.Z-<arch>-linux.tar.gz`, `.deb`, `.rpm` and `checksums.txt`.
The root `install.sh` (the README's one-liner) downloads that tarball. `npx tauri build` without `--no-bundle` also makes the `.deb` / `.rpm` locally.
README screenshots in `docs/screenshots/` come from `scripts/preview-headless.sh` with `tests/harness/readme.md`.
