#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod clipboard;
mod config;
mod doc;
mod files;
mod fonts;
mod gpu_guard;
mod theme;

use doc::{Doc, Refused};
use notify::{EventKind, RecursiveMode, Watcher};
use serde::Serialize;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};

static PORTAL: Mutex<theme::PortalState> = Mutex::new(theme::PortalState { scheme: None, accent: None });

/// Folders under watch, and the files in them we care about. The files are shared with the watcher's own
/// thread, which drops everything else: other files changing next to the document wake nothing.
#[derive(Default)]
struct Watch {
    watcher: Option<notify::RecommendedWatcher>,
    dirs: Vec<PathBuf>,
    files: Arc<Mutex<Vec<PathBuf>>>,
}

struct AppState {
    doc: Mutex<Doc>,
    config: Mutex<config::Config>,
    /// What is wrong with config.toml, if anything.
    config_error: Option<String>,
    watch: Mutex<Watch>,
    theme: Mutex<Option<theme::Theme>>,
}

/// The palette for the current settings; None while pywal is half way through writing it.
fn current_theme(state: &AppState) -> Option<theme::Theme> {
    let config = state.config.lock().unwrap().clone();
    theme::current(&config.app.mode, *PORTAL.lock().unwrap(), &config.theme)
}

fn first_theme(state: &AppState) -> theme::Theme {
    let theme = current_theme(state).unwrap_or_else(|| {
        let config = state.config.lock().unwrap().clone();
        theme::fallback(&config.app.mode, *PORTAL.lock().unwrap(), &config.theme)
    });
    *state.theme.lock().unwrap() = Some(theme.clone());
    theme
}

/// Tell the page about a new palette, when it is one.
fn refresh_theme(app: &AppHandle) {
    let state = app.state::<AppState>();
    let Some(theme) = current_theme(&state) else { return };
    let mut last = state.theme.lock().unwrap();
    if last.as_ref() == Some(&theme) {
        return;
    }
    *last = Some(theme.clone());
    drop(last);
    paint_window(app, &theme.bg);
    let _ = app.emit("theme-changed", theme);
}

/// The color behind the page: seen at startup and while the window is being resized.
fn paint_window(app: &AppHandle, bg: &str) {
    let ch = |i: usize| bg.get(i..i + 2).and_then(|h| u8::from_str_radix(h, 16).ok()).unwrap_or(0);
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.set_background_color(Some(tauri::window::Color(ch(1), ch(3), ch(5), 255)));
    }
}

/// Watch the document (through a symbolic link: both ends) and pywal's palette, and let the page load images
/// from the document's folder.
fn track(app: &AppHandle, state: &AppState, path: Option<&Path>) {
    let mut files = Vec::from_iter(theme::wal_file());
    let mut dirs = Vec::from_iter(theme::wal_dir().filter(|d| d.is_dir()));
    if let Some(p) = path {
        for p in [p.to_path_buf(), files::resolve(p)] {
            if let Some(d) = p.parent().map(Path::to_path_buf) {
                if d.is_dir() && !dirs.contains(&d) {
                    dirs.push(d.clone());
                }
                files.push(d); // renamed or deleted folders are reported by their own path
            }
            files.push(p);
        }
    }
    let mut watch = state.watch.lock().unwrap();
    *watch.files.lock().unwrap() = files;
    let Watch { watcher: Some(watcher), dirs: old, .. } = &mut *watch else { return };
    for d in old.iter().filter(|d| !dirs.contains(d)) {
        let _ = watcher.unwatch(d);
    }
    // Watching a folder again is free, and picks up one that was deleted and made anew.
    dirs.retain(|d| watcher.watch(d, RecursiveMode::NonRecursive).is_ok());
    let new_dir = path.and_then(Path::parent).filter(|d| !old.iter().any(|o| o == d));
    if let Some(d) = new_dir {
        let _ = app.asset_protocol_scope().allow_directory(d, true);
    }
    *old = dirs;
}

fn open_path(app: &AppHandle, state: &AppState, path: &Path) -> Result<files::OpenedFile, String> {
    let mut doc = state.doc.lock().unwrap();
    let (file, hash) = files::read(path)?;
    doc.open(PathBuf::from(&file.path), hash);
    track(app, state, Some(Path::new(&file.path)));
    drop(doc);
    if file.exists {
        files::add_recent(&file.path);
    }
    Ok(file)
}

/// The file named on the command line, as a path or a file:// address.
fn file_argument(args: impl Iterator<Item = OsString>) -> Option<PathBuf> {
    let mut args = args.skip(1);
    let arg = loop {
        let a = args.next()?;
        if a == "--" {
            break args.next()?;
        }
        if !a.as_encoded_bytes().starts_with(b"-") {
            break a;
        }
    };
    Some(match arg.to_str().and_then(|s| s.strip_prefix("file://")) {
        Some(p) => PathBuf::from(clipboard::percent_decode(p.strip_prefix("localhost").unwrap_or(p))),
        None => PathBuf::from(arg),
    })
}

#[derive(Serialize)]
struct Init {
    config: config::Config,
    theme: theme::Theme,
    file: Option<files::OpenedFile>,
    home: String,
    error: Option<String>,
}

#[tauri::command(async)]
fn init(app: AppHandle, state: State<AppState>) -> Init {
    let mut error = state.config_error.as_ref().map(|e| format!("config.toml has a mistake in {e}. The default settings are in use."));
    let file = file_argument(std::env::args_os()).and_then(|p| open_path(&app, &state, &p).map_err(|e| error = Some(e)).ok());
    // Take the config in its own statement: the guard must drop before first_theme locks again.
    let config = state.config.lock().unwrap().clone();
    let home = dirs::home_dir().map(|h| h.to_string_lossy().into_owned()).unwrap_or_default();
    Init { config, theme: first_theme(&state), file, home, error }
}

#[tauri::command(async)]
fn read_file(app: AppHandle, state: State<AppState>, path: String) -> Result<files::OpenedFile, String> {
    open_path(&app, &state, Path::new(&path))
}

/// Save. Refuses when the file changed since it was read, unless `force` is set.
#[tauri::command(async)]
fn write_file(app: AppHandle, state: State<AppState>, path: String, content: String, bom: bool, force: bool) -> Result<files::OpenedFile, Refused> {
    let path = files::absolute(Path::new(&path));
    let mut doc = state.doc.lock().unwrap();
    let elsewhere = doc.path.as_deref() != Some(&path);
    doc.save(&path, &files::encode(content, bom), force)?;
    track(&app, &state, Some(&path));
    drop(doc);
    let s = path.to_string_lossy().into_owned();
    if elsewhere {
        files::add_recent(&s);
    }
    Ok(files::OpenedFile {
        name: path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
        dir: path.parent().map(|d| d.to_string_lossy().into_owned()).unwrap_or_default(),
        path: s,
        content: String::new(),
        readonly: false,
        exists: true,
        bom,
    })
}

/// The frontend calls this for "New": stop tracking the previous document.
#[tauri::command(async)]
fn close_file(app: AppHandle, state: State<AppState>) {
    let mut doc = state.doc.lock().unwrap();
    *doc = Doc::default();
    track(&app, &state, None);
}

fn doc_path(state: &AppState) -> Result<PathBuf, String> {
    state.doc.lock().unwrap().path.clone().ok_or_else(|| "untitled".to_string())
}

/// Raw body = image bytes, header `ext` = file extension.
#[tauri::command(async)]
fn save_image(request: tauri::ipc::Request<'_>, state: State<AppState>) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected raw image bytes".into());
    };
    let ext = request.headers().get("ext").and_then(|v| v.to_str().ok()).unwrap_or("png");
    files::save_pasted_image(&doc_path(&state)?, bytes, ext)
}

/// Paste from the system clipboard: an image is saved to assets/, copied image files are imported.
/// Returns the relative paths to link (empty when the clipboard holds no image).
/// Async so the clipboard tools never block the GTK main thread.
#[tauri::command]
async fn paste_image(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    let clip = clipboard::read()?;
    if clip == clipboard::Clip::Nothing {
        return Ok(vec![]);
    }
    let doc = doc_path(&state)?;
    match clip {
        clipboard::Clip::Image { bytes, ext } => Ok(vec![files::save_pasted_image(&doc, &bytes, ext)?]),
        clipboard::Clip::Files(paths) => paths
            .iter()
            .filter(|p| files::is_image(Path::new(p)))
            .map(|p| files::import_image(&doc, Path::new(p)))
            .collect(),
        clipboard::Clip::Nothing => Ok(vec![]),
    }
}

#[tauri::command(async)]
fn import_image(state: State<AppState>, src: String) -> Result<String, String> {
    files::import_image(&doc_path(&state)?, Path::new(&src))
}

/// Allow one absolute image path outside the document folder to load via asset://.
#[tauri::command]
fn allow_image(app: AppHandle, path: String) -> Result<(), String> {
    let p = files::absolute(Path::new(&path));
    if !files::is_image(&p) {
        return Err("not an image".into());
    }
    app.asset_protocol_scope().allow_file(&p).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn list_fonts() -> Vec<String> {
    fonts::list()
}

#[tauri::command(async)]
fn recent_files() -> Vec<String> {
    files::recent().into_iter().filter(|p| Path::new(p).exists()).collect()
}

#[tauri::command(async)]
fn set_config(app: AppHandle, state: State<AppState>, config: config::Config) -> Result<(), String> {
    let old = std::mem::replace(&mut *state.config.lock().unwrap(), config.clone());
    if old.app.mode != config.app.mode {
        refresh_theme(&app);
    }
    config::save(&old, &config).inspect_err(|_| *state.config.lock().unwrap() = old)
}

#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    let ok = ["http://", "https://", "mailto:"].iter().any(|p| url.starts_with(p));
    if !ok {
        return Err("only http(s) and mailto links can be opened".into());
    }
    let mut cmd = std::process::Command::new("xdg-open");
    cmd.arg(&url);
    // The browser must not inherit our memory-saving overrides.
    for (k, _) in LEAN_ENV {
        cmd.env_remove(k);
    }
    cmd.spawn()
        .map(|mut child| {
            // Reap in the background so no zombie is left behind.
            std::thread::spawn(move || {
                let _ = child.wait();
            });
        })
        .map_err(|e| e.to_string())
}

/// One inotify watcher for both the pywal cache and the open document's folder.
/// The debounce thread blocks on the channel, so it costs nothing while idle.
fn start_watcher(app: &AppHandle) {
    let (tx, rx) = mpsc::channel::<PathBuf>();
    let state = app.state::<AppState>();
    let files = state.watch.lock().unwrap().files.clone();
    let watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        let Ok(ev) = res else { return };
        if matches!(ev.kind, EventKind::Access(_)) {
            return;
        }
        let files = files.lock().unwrap();
        for p in ev.paths.into_iter().filter(|p| files.contains(p)) {
            let _ = tx.send(p);
        }
    });
    let Ok(watcher) = watcher else { return };
    state.watch.lock().unwrap().watcher = Some(watcher);
    let open = state.doc.lock().unwrap().path.clone();
    track(app, &state, open.as_deref());

    let app = app.clone();
    std::thread::spawn(move || {
        let wal_file = theme::wal_file();
        while let Ok(first) = rx.recv() {
            let mut paths = vec![first];
            // Let a burst settle, but never wait on a file that is written all the time.
            let end = Instant::now() + Duration::from_millis(500);
            while let Ok(p) = rx.recv_timeout(Duration::from_millis(100).min(end.saturating_duration_since(Instant::now()))) {
                paths.push(p);
            }
            if wal_file.as_ref().is_some_and(|w| paths.contains(w)) {
                refresh_theme(&app);
            }
            if paths.iter().any(|p| Some(p) != wal_file.as_ref()) {
                let change = app.state::<AppState>().doc.lock().unwrap().check();
                if let Some((path, change)) = change {
                    let _ = app.emit("file-changed", (path.to_string_lossy(), change));
                }
            }
        }
    });
}

/// Trim WebKit's memory use: we show one local document, no media, no WebGL.
fn tune_webview(app: &AppHandle) {
    let Some(win) = app.get_webview_window("main") else { return };
    let gpu = std::env::var_os("ALLWRITE_GPU").is_some();
    let _ = win.with_webview(move |wv| {
        use webkit2gtk::{CacheModel, HardwareAccelerationPolicy, SettingsExt, WebContextExt, WebViewExt};
        let view = wv.inner();
        if let Some(ctx) = view.context() {
            ctx.set_cache_model(CacheModel::DocumentViewer);
        }
        if let Some(s) = view.settings() {
            if !gpu {
                s.set_hardware_acceleration_policy(HardwareAccelerationPolicy::Never);
            }
            s.set_enable_webgl(false);
            s.set_enable_webaudio(false);
            s.set_enable_media(false);
            s.set_enable_media_stream(false);
            s.set_enable_page_cache(false);
            s.set_enable_html5_database(false);
            s.set_enable_offline_web_application_cache(false);
        }
    });
}

/// Dev hook: `ALLWRITE_SNAPSHOT=/path/out.png` writes a PNG of the page a few seconds after
/// start, so the UI can be checked without the window being visible. Costs nothing when unset.
fn snapshot_hook(app: &AppHandle) {
    let Some(out) = std::env::var_os("ALLWRITE_SNAPSHOT") else { return };
    let delay = std::env::var("ALLWRITE_SNAPSHOT_DELAY").ok().and_then(|s| s.parse().ok()).unwrap_or(3000u64);
    let app = app.clone();
    std::thread::spawn(move || {
        // Optional `ALLWRITE_EVAL=<js>` runs in the page halfway through, to drive the UI in tests.
        std::thread::sleep(Duration::from_millis(delay / 2));
        let Some(win) = app.get_webview_window("main") else { return };
        if let Ok(js) = std::env::var("ALLWRITE_EVAL") {
            let _ = win.eval(js);
        }
        std::thread::sleep(Duration::from_millis(delay - delay / 2));
        let _ = win.with_webview(move |wv| {
            use webkit2gtk::{SnapshotOptions, SnapshotRegion, WebViewExt};
            let out = PathBuf::from(&out);
            wv.inner().snapshot(
                SnapshotRegion::Visible,
                SnapshotOptions::NONE,
                gtk::gio::Cancellable::NONE,
                move |res| match res {
                    Ok(surface) => {
                        let ok = std::fs::File::create(&out)
                            .ok()
                            .and_then(|mut f| surface.write_to_png(&mut f).ok())
                            .is_some();
                        eprintln!("snapshot {}: {}", out.display(), if ok { "written" } else { "failed" });
                    }
                    Err(e) => eprintln!("snapshot failed: {e}"),
                },
            );
        });
    });
}

/// Environment defaults that cut WebKitGTK's memory roughly in half (measured 2026-11-15:
/// ~300 MB -> ~170-185 MB at a 1426x761 @2x window). Applied before GTK starts, only where the
/// user has not set the variable. `ALLWRITE_GPU=1` skips all of them.
const LEAN_ENV: &[(&str, &str)] = &[
    // Software rendering: no GL compositor in the web process.
    ("WEBKIT_DISABLE_COMPOSITING_MODE", "1"),
    ("WEBKIT_DISABLE_DMABUF_RENDERER", "1"),
    // Stop the UI process loading the GPU driver stack (NVIDIA + Mesa/LLVM, ~40 MB) just to probe EGL.
    ("__EGL_VENDOR_LIBRARY_DIRS", "/nonexistent"),
    // Interpreter only: no JIT code or compiler threads (~40 MB). Plenty fast for an editor.
    ("JSC_useJIT", "0"),
    // System malloc instead of bmalloc's per-process caches (~20 MB).
    ("Malloc", "1"),
];

fn lean_env() {
    if std::env::var_os("ALLWRITE_GPU").is_some() {
        return;
    }
    for (k, v) in LEAN_ENV {
        if std::env::var_os(k).is_none() {
            std::env::set_var(k, v);
        }
    }
    gpu_guard::enable();
}

fn main() {
    lean_env();
    let (config, config_error) = config::load();
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState {
            doc: Mutex::new(Doc::default()),
            config: Mutex::new(config),
            config_error,
            watch: Mutex::default(),
            theme: Mutex::default(),
        })
        .setup(|app| {
            let handle = app.handle().clone();
            // Paint the window in the palette background right away (no white flash).
            paint_window(&handle, &first_theme(&handle.state::<AppState>()).bg);
            tune_webview(&handle);
            start_watcher(&handle);
            snapshot_hook(&handle);
            // The portal is only a fallback; skip the D-Bus round trip when pywal is present.
            if !theme::wal_file().is_some_and(|p| p.exists()) {
                let h = handle.clone();
                theme::init_portal(&PORTAL, move || refresh_theme(&h));
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            init,
            read_file,
            write_file,
            close_file,
            save_image,
            paste_image,
            import_image,
            allow_image,
            list_fonts,
            recent_files,
            set_config,
            open_url
        ])
        .run(tauri::generate_context!())
        .expect("error while running allwrite");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn command_line() {
        let file = |args: &[&str]| file_argument(std::iter::once("allwrite").chain(args.iter().copied()).map(OsString::from));
        assert_eq!(file(&[]), None);
        assert_eq!(file(&["--x", "a b.md"]), Some("a b.md".into()));
        assert_eq!(file(&["--", "-dash.md"]), Some("-dash.md".into()));
        assert_eq!(file(&["file:///tmp/a%20b.md"]), Some("/tmp/a b.md".into()));
    }
}
