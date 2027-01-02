#![cfg_attr(
    all(not(debug_assertions), target_os = "windows"),
    windows_subsystem = "windows"
)]

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use notify::{Watcher, RecursiveMode, Event, EventKind};

#[cfg(target_os = "macos")]
use core_foundation::base::TCFType;
#[cfg(target_os = "macos")]
use core_foundation::string::CFString;

#[cfg(target_os = "macos")]
extern "C" {
    fn LSSetDefaultRoleHandlerForContentType(
        inContentType: core_foundation::string::CFStringRef,
        inRole: u32,
        inHandlerBundleID: core_foundation::string::CFStringRef,
    ) -> i32;
}

struct OpenedFiles(Mutex<Vec<String>>);
struct FrontendReady(AtomicU32);
/// One file watcher per window label, so opening a second document never
/// silently stops live reload in the first window.
struct FileWatcher(Mutex<HashMap<String, notify::RecommendedWatcher>>);
static WINDOW_COUNTER: AtomicU32 = AtomicU32::new(1);

/// Serialize a string as a JavaScript string literal (quotes included). JSON
/// escaping covers quotes, backslashes and control characters such as newlines,
/// so an arbitrary path or #fragment can never break the initialization script.
fn js_string_literal(s: &str) -> String {
    serde_json::to_string(s).unwrap_or_else(|_| "\"\"".to_string())
}

/// Make a CLI argument absolute so relative links resolve beside the document.
fn absolutize(p: PathBuf) -> PathBuf {
    if p.is_absolute() {
        p
    } else {
        std::path::absolute(&p).unwrap_or(p)
    }
}

fn create_window(app: &AppHandle, file_path: Option<&str>, fragment: Option<&str>) -> Result<(), String> {
    let id = WINDOW_COUNTER.fetch_add(1, Ordering::Relaxed);
    let label = format!("window-{}", id);

    let mut builder = WebviewWindowBuilder::new(app, &label, WebviewUrl::default())
        .title("")
        .inner_size(1000.0, 750.0)
        .disable_drag_drop_handler();

    #[cfg(target_os = "macos")]
    {
        builder = builder.title_bar_style(tauri::TitleBarStyle::Overlay);
    }

    if let Some(path) = file_path {
        let mut script = format!("window.__INITIAL_FILE__ = {};", js_string_literal(path));
        if let Some(frag) = fragment.filter(|f| !f.is_empty()) {
            script.push_str(&format!(
                " window.__INITIAL_FRAGMENT__ = {};",
                js_string_literal(frag)
            ));
        }
        builder = builder.initialization_script(&script);
    }

    builder.build().map_err(|e: tauri::Error| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn read_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|e| format!("Failed to read {}: {}", path, e))
}

#[tauri::command]
fn get_opened_files(state: State<OpenedFiles>, ready: State<FrontendReady>) -> Vec<String> {
    ready.0.store(1, Ordering::Relaxed);
    state.0.lock().unwrap().drain(..).collect()
}

#[cfg(target_os = "macos")]
#[tauri::command]
fn set_default_md_viewer() -> Result<(), String> {
    const K_LS_ROLES_VIEWER: u32 = 0x00000002;
    let content_type = CFString::new("net.daringfireball.markdown");
    let bundle_id = CFString::new("com.yoaquim.mdviewer");

    let result = unsafe {
        LSSetDefaultRoleHandlerForContentType(
            content_type.as_concrete_TypeRef(),
            K_LS_ROLES_VIEWER,
            bundle_id.as_concrete_TypeRef(),
        )
    };

    if result == 0 {
        Ok(())
    } else {
        Err(format!("Failed to set default handler (error {})", result))
    }
}

#[tauri::command]
fn watch_file(
    app: AppHandle,
    window: tauri::WebviewWindow,
    path: String,
    watcher_state: State<FileWatcher>,
) -> Result<(), String> {
    let watch_path = PathBuf::from(&path);
    let app_handle = app.clone();
    let label = window.label().to_string();
    let target = label.clone();

    let mut watcher = notify::recommended_watcher(move |res: Result<Event, notify::Error>| {
        if let Ok(event) = res {
            if matches!(event.kind, EventKind::Modify(_)) {
                let _ = app_handle.emit_to(&target, "file-changed", path.clone());
            }
        }
    }).map_err(|e| e.to_string())?;

    watcher.watch(watch_path.as_path(), RecursiveMode::NonRecursive)
        .map_err(|e| e.to_string())?;

    // Replaces only this window's previous watcher; other windows keep theirs.
    watcher_state.0.lock().unwrap().insert(label, watcher);
    Ok(())
}

#[tauri::command]
fn open_new_window(app: AppHandle, file_path: Option<String>, fragment: Option<String>) -> Result<(), String> {
    create_window(&app, file_path.as_deref(), fragment.as_deref())
}

#[cfg(target_os = "macos")]
fn handle_opened_files(app: &AppHandle, paths: Vec<PathBuf>) {
    let files: Vec<String> = paths
        .iter()
        .filter_map(|p| p.to_str().map(String::from))
        .collect();

    if files.is_empty() {
        return;
    }

    let is_ready = app
        .try_state::<FrontendReady>()
        .map(|r| r.0.load(Ordering::Relaxed) == 1)
        .unwrap_or(false);

    if is_ready {
        // Frontend is loaded — emit events
        if let Some(main_window) = app.get_webview_window("main") {
            for file in &files {
                let _ = main_window.emit("file-opened", file.clone());
            }
        }
    } else {
        // Frontend not ready — store for pickup via get_opened_files
        if let Some(state) = app.try_state::<OpenedFiles>() {
            state.0.lock().unwrap().extend(files);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn read_file_returns_contents() {
        let dir = std::env::temp_dir().join("covalent_test_read");
        let _ = std::fs::create_dir_all(&dir);
        let path = dir.join("test.md");
        let mut f = std::fs::File::create(&path).unwrap();
        f.write_all(b"# Hello\nWorld").unwrap();

        let result = read_file(path.to_str().unwrap().to_string());
        assert_eq!(result.unwrap(), "# Hello\nWorld");

        let _ = std::fs::remove_dir_all(&dir);
    }

    // test-first-ok: Rust tests live inline in main.rs
    fn app_url(s: &str) -> bool {
        is_app_url(&tauri::Url::parse(s).unwrap())
    }

    #[test]
    fn navigation_stays_on_the_app() {
        assert!(app_url("tauri://localhost/"));
        assert!(app_url("tauri://localhost/index.html#links"));
        assert!(app_url("http://tauri.localhost/"));
        assert!(app_url("https://tauri.localhost/index.html"));
    }

    #[test]
    fn navigation_away_from_the_app_is_refused() {
        for url in [
            "https://evil.example/",
            "http://asset.localhost/C:/Users/me/page.html",
            "asset://localhost/%2FUsers%2Fme%2Fpage.html",
            "tauri://evil.example/",
            "http://tauri.localhost.evil.example/",
            "http://localhost:1420/",
            "file:///etc/passwd",
            "data:text/html,<p>x</p>",
            "javascript:alert(1)",
        ] {
            assert!(!app_url(url), "{url} must be refused");
        }
    }

    // test-first-ok: Rust tests live inline in main.rs
    #[test]
    fn dev_builds_also_allow_the_dev_server() {
        let dev = tauri::Url::parse("http://127.0.0.1:1430/").unwrap();
        let url = |s: &str| tauri::Url::parse(s).unwrap();
        assert!(is_dev_url(true, Some(&dev), &url("http://127.0.0.1:1430/")));
        assert!(is_dev_url(true, Some(&dev), &url("http://127.0.0.1:1430/index.html#links")));
        assert!(!is_dev_url(true, Some(&dev), &url("http://127.0.0.1:1431/")));
        assert!(!is_dev_url(true, Some(&dev), &url("http://localhost:1430/")));
        assert!(!is_dev_url(true, Some(&dev), &url("https://evil.example/")));
        assert!(!is_dev_url(true, None, &url("http://127.0.0.1:1430/")));
        assert!(!is_dev_url(false, Some(&dev), &url("http://127.0.0.1:1430/")));
    }

    #[test]
    fn read_file_returns_error_for_missing() {
        let result = read_file("/nonexistent/path/file.md".to_string());
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("Failed to read"));
    }

    #[test]
    fn path_escape_backslashes() {
        let path = r"C:\Users\test\file.md";
        assert_eq!(js_string_literal(path), r#""C:\\Users\\test\\file.md""#);
    }

    #[test]
    fn path_escape_quotes() {
        let path = r#"/path/to/"quoted".md"#;
        assert_eq!(js_string_literal(path), r#""/path/to/\"quoted\".md""#);
    }

    #[test]
    fn fragment_with_newline_stays_a_valid_js_literal() {
        // other.md#foo%0Abar decodes to "foo\nbar"; the literal must not contain a raw newline
        let lit = js_string_literal("foo\nbar\t\"q\"");
        assert!(!lit.contains('\n'), "raw newline would break the init script: {}", lit);
        assert_eq!(lit, r#""foo\nbar\t\"q\"""#);
        let script = format!("window.__INITIAL_FRAGMENT__ = {};", lit);
        assert_eq!(script.lines().count(), 1);
    }

    #[test]
    fn relative_cli_paths_become_absolute() {
        let abs = absolutize(PathBuf::from("README.md"));
        assert!(abs.is_absolute());
        assert!(abs.ends_with("README.md"));
        let already = PathBuf::from(if cfg!(windows) { r"C:\docs\a.md" } else { "/docs/a.md" });
        assert_eq!(absolutize(already.clone()), already);
    }

    #[test]
    fn watchers_are_kept_per_window() {
        let state = FileWatcher(Mutex::new(HashMap::new()));
        let mk = || notify::recommended_watcher(|_| {}).unwrap();
        state.0.lock().unwrap().insert("main".to_string(), mk());
        state.0.lock().unwrap().insert("window-2".to_string(), mk());
        assert_eq!(state.0.lock().unwrap().len(), 2, "second window must not evict the first");
        state.0.lock().unwrap().insert("window-2".to_string(), mk());
        assert_eq!(state.0.lock().unwrap().len(), 2, "re-watching replaces only that window's watcher");
        state.0.lock().unwrap().remove("window-2");
        assert!(state.0.lock().unwrap().contains_key("main"));
    }

    #[test]
    fn window_label_increments() {
        let a = WINDOW_COUNTER.fetch_add(1, Ordering::Relaxed);
        let b = WINDOW_COUNTER.fetch_add(1, Ordering::Relaxed);
        assert_eq!(b, a + 1);
    }
}

/// The app's own pages: tauri://localhost on macOS, http(s)://tauri.localhost
/// on Windows. A document's links open in the browser instead; anything that
/// still tries to navigate a window elsewhere (a diagram's own click handler,
/// something the sanitizer missed) would hand that page the Tauri API.
// test-first-ok: covered by the navigation tests in mod tests
fn is_app_url(url: &tauri::Url) -> bool {
    match (url.scheme(), url.host_str()) {
        ("tauri", Some("localhost")) => true,
        ("http" | "https", Some("tauri.localhost")) => true,
        _ => false,
    }
}

/// `tauri dev` serves the app from a local server whose address the CLI puts
/// in the config as devUrl; allow exactly that origin, and only in dev builds.
// test-first-ok: covered by the dev-server test in mod tests
fn is_dev_url(dev: bool, dev_url: Option<&tauri::Url>, url: &tauri::Url) -> bool {
    dev && dev_url.is_some_and(|d| d.origin() == url.origin())
}

fn main() {
    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri::plugin::Builder::<tauri::Wry>::new("navigation-guard")
                .on_navigation(|webview, url| {
                    is_app_url(url)
                        || is_dev_url(tauri::is_dev(), webview.config().build.dev_url.as_ref(), url)
                })
                .build(),
        )
        .manage(OpenedFiles(Mutex::new(Vec::new())))
        .manage(FrontendReady(AtomicU32::new(0)))
        .manage(FileWatcher(Mutex::new(HashMap::new())))
        .on_window_event(|window, event| {
            if let WindowEvent::Destroyed = event {
                if let Some(state) = window.app_handle().try_state::<FileWatcher>() {
                    state.0.lock().unwrap().remove(window.label());
                }
            }
        });

    #[cfg(target_os = "macos")]
    {
        builder = builder.invoke_handler(tauri::generate_handler![
            read_file,
            get_opened_files,
            open_new_window,
            set_default_md_viewer,
            watch_file
        ]);
    }

    #[cfg(not(target_os = "macos"))]
    {
        builder = builder.invoke_handler(tauri::generate_handler![
            read_file,
            get_opened_files,
            open_new_window,
            watch_file
        ]);
    }

    builder
        .setup(|_app| {
            #[cfg(not(target_os = "macos"))]
            {
                let files: Vec<PathBuf> = std::env::args()
                    .skip(1)
                    .filter(|a| !a.starts_with('-'))
                    .map(PathBuf::from)
                    .filter(|p| p.exists())
                    .map(absolutize)
                    .collect();
                if !files.is_empty() {
                    let state = _app.state::<OpenedFiles>();
                    state.0.lock().unwrap().extend(
                        files
                            .iter()
                            .filter_map(|p| p.to_str().map(String::from)),
                    );
                }
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = _event {
                let files: Vec<PathBuf> = urls
                    .into_iter()
                    .filter_map(|url| url.to_file_path().ok())
                    .collect();
                handle_opened_files(_app, files);
            }
        });
}
