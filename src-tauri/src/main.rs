#![cfg_attr(
    all(not(debug_assertions), target_os = "windows"),
    windows_subsystem = "windows"
)]

use std::collections::HashMap;
// test-first-ok: Path serves follow_links, covered by the localfile tests in mod tests
use std::path::{Path, PathBuf};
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
        plain_path(p)
    } else {
        // test-first-ok: the relative branch can only yield \\?\ on Windows; plain_path is tested
        plain_path(std::path::absolute(&p).unwrap_or(p))
    }
}

/// `\\?\C:\x` as `C:\x` and `\\?\UNC\server\share\x` as `\\server\share\x`, the forms
/// the page and the share checks understand. Any other path is kept as it is.
fn plain_path(p: PathBuf) -> PathBuf {
    let Some(s) = p.to_str() else { return p };
    let Some(rest) = s.strip_prefix(r"\\?\") else { return p };
    // test-first-ok: covered by extended_length_paths_become_plain in mod tests
    if rest.get(..4).is_some_and(|head| head.eq_ignore_ascii_case(r"UNC\")) {
        return PathBuf::from(format!(r"\\{}", &rest[4..]));
    }
    let b = rest.as_bytes();
    if b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && b[2] == b'\\' {
        return PathBuf::from(rest);
    }
    p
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
    remember_share(&path);
    // test-first-ok: covered by the share tests in mod tests
    // Reading the document connects to any share its folder links lead to anyway.
    follow_links(Path::new(&path), &mut |t| {
        t.to_str().inspect(|t| remember_share(t));
        true
    });
    std::fs::read_to_string(&path).map_err(|e| format!("Failed to read {}: {}", path, e))
}

// --- Local images ---
// Opening a path on a network share makes Windows connect to that server and
// send the user's login token. Tauri's asset protocol resolves a path on disk
// before checking its scope, so images load through this protocol instead,
// which refuses such paths before touching the disk.
// test-first-ok: covered by the localfile and share tests in mod tests

const LOCAL_FILE_SCHEME: &str = "localfile";

/// Shares the user opened a document from; images there are allowed.
static OPENED_SHARES: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// `server\share` (lowercase) for a UNC path; None for anything else,
/// including device paths (`\\?\`, `\\.\`).
fn share_root(path: &str) -> Option<String> {
    let b = path.as_bytes();
    let sep = |c: u8| c == b'\\' || c == b'/';
    if b.len() < 3 || !sep(b[0]) || !sep(b[1]) || sep(b[2]) || b[2] == b'?' || b[2] == b'.' {
        return None;
    }
    let mut parts = path[2..].split(['\\', '/']).filter(|s| !s.is_empty());
    let (server, share) = (parts.next()?, parts.next()?);
    Some(format!("{server}\\{share}").to_lowercase())
}

fn remember_share(path: &str) {
    if let Some(share) = share_root(path) {
        let mut shares = OPENED_SHARES.lock().unwrap();
        if !shares.contains(&share) {
            shares.push(share);
        }
    }
}

/// A plainly local absolute path (a drive path, or a POSIX path), or a path on
/// a share the user opened a document from. Everything else is refused.
fn is_local_file_allowed(path: &str, opened_shares: &[String]) -> bool {
    let b = path.as_bytes();
    let sep = |c: u8| c == b'\\' || c == b'/';
    // test-first-ok: covered by network_and_device_paths_are_refused in mod tests
    // A Windows file name has no colon: a second one names an NTFS stream
    // ("x::$INDEX_ALLOCATION" is the folder x), which the link walk would read
    // as a drive. macOS paths may contain colons.
    let drive = b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && sep(b[2]) && !b[2..].contains(&b':');
    let posix = path == "/" || (b.len() >= 2 && b[0] == b'/' && !sep(b[1]) && b[1] != b'?');
    // After the drive, or after \\server\share.
    let plain_parts = |skip: usize| path.split(['\\', '/']).skip(skip).all(is_plain_windows_name);
    (drive && plain_parts(1))
        || posix
        || (!b.contains(&b':') && plain_parts(4) && share_root(path).is_some_and(|s| opened_shares.contains(&s)))
}

// test-first-ok: covered by network_and_device_paths_are_refused and local_files_are_allowed
/// A part of a Windows path that names exactly what Windows opens. Windows
/// strips a last space or dot only from the last part of a path, and reads a
/// device name (whatever its extension) there, so the link walk, which looks
/// each part up as a last part, would see a different name than the read.
fn is_plain_windows_name(part: &str) -> bool {
    if part == "." || part == ".." {
        return true;
    }
    if part.ends_with(' ') || part.ends_with('.') {
        return false;
    }
    let stem = part.split('.').next().unwrap_or(part).trim_end_matches(' ').to_ascii_uppercase();
    let numbered = ["COM", "LPT"].iter().any(|p| {
        stem.strip_prefix(p).is_some_and(|n| matches!(n, "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"))
    });
    !(numbered || matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"))
}

// test-first-ok: covered by the link, share and volume tests in mod tests
/// Walks the symbolic links along `path` the way the system would, reading each
/// one without following it, and passes every link's absolute target to
/// `on_target` before going on from there. False as soon as `on_target` refuses
/// a target, a link can't be read, a folder can't be examined, or there are more
/// than 40 links. A path whose rest doesn't exist passes: the read will fail.
fn follow_links(path: &Path, on_target: &mut dyn FnMut(&Path) -> bool) -> bool {
    use std::path::Component;
    let mut links_left = 40u32;
    let mut todo: Vec<PathBuf> = path.components().rev().map(|c| PathBuf::from(c.as_os_str())).collect();
    let mut resolved = PathBuf::new();
    while let Some(part) = todo.pop() {
        match part.components().next() {
            Some(Component::Prefix(_) | Component::RootDir) => {
                resolved.push(&part);
                continue;
            }
            Some(Component::CurDir) | None => continue,
            // `resolved` holds no links, so its parent is the real one.
            Some(Component::ParentDir) => {
                resolved.pop();
                continue;
            }
            Some(Component::Normal(_)) => {}
        }
        let next = resolved.join(&part);
        let meta = match std::fs::symlink_metadata(&next) {
            Ok(meta) => meta,
            // test-first-ok: covered by localfile_refuses_links_to_shares in mod tests
            // Missing ends the walk, unless a later ".." could step back out of it
            // (Windows drops "missing\.." from the text and opens what follows).
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                return !todo.iter().any(|p| p.as_os_str() == "..");
            }
            Err(_) => return false,
        };
        if !meta.file_type().is_symlink() {
            resolved = next;
            continue;
        }
        if links_left == 0 {
            return false;
        }
        links_left -= 1;
        let Ok(link) = std::fs::read_link(&next) else { return false };
        // test-first-ok: std::path::absolute only drops ".." on Windows, where CI doesn't test
        // As the system will open it: Windows drops ".." from the text first.
        let target = plain_path(resolved.join(link));
        let target = std::path::absolute(&target).unwrap_or(target);
        if !on_target(&target) {
            return false;
        }
        todo.extend(target.components().rev().map(|c| PathBuf::from(c.as_os_str())));
        resolved = PathBuf::new();
    }
    true
}

/// A disk mounted in a folder: the folder is a link to `\\?\Volume{guid}\`.
fn is_volume_target(target: &Path) -> bool {
    target.to_str().is_some_and(|t| t.starts_with(r"\\?\Volume{"))
}

// test-first-ok: covered by the localfile link tests in mod tests
/// A path a document names, as the system will open it, if it's plainly local
/// or on an opened share and no link along it leads anywhere else. Windows drops
/// ".." from the text before opening (without touching the disk); macOS keeps it.
fn checked_local_path(path: &str, opened_shares: &[String]) -> Option<String> {
    if !is_local_file_allowed(path, opened_shares) {
        return None;
    }
    let path = std::path::absolute(path).ok()?.to_str()?.to_string();
    // A link may lead to a local volume mounted in a folder; a document can't name one.
    let mut target_ok = |t: &Path| is_volume_target(t) || t.to_str().is_some_and(|t| is_local_file_allowed(t, opened_shares));
    // test-first-ok: covered by localfile_refuses_links_to_shares in mod tests
    (is_local_file_allowed(&path, opened_shares) && follow_links(Path::new(&path), &mut target_ok)).then_some(path)
}

/// Serves an image for `localfile://localhost/<percent-encoded path>`.
fn local_file_response(uri_path: &str, opened_shares: &[String]) -> tauri::http::Response<Vec<u8>> {
    use tauri::http::{header::CONTENT_TYPE, Response, StatusCode};
    use tauri::utils::mime_type::MimeType;
    let raw = uri_path.strip_prefix('/').unwrap_or(uri_path);
    let path = percent_encoding::percent_decode_str(raw).decode_utf8_lossy().into_owned();
    let empty = |status: StatusCode| Response::builder().status(status).body(Vec::new()).unwrap();
    // test-first-ok: covered by the localfile link tests in mod tests
    let Some(path) = checked_local_path(&path, opened_shares) else {
        return empty(StatusCode::FORBIDDEN);
    };
    // Only a regular file: a device such as /dev/zero never ends.
    let read = std::fs::metadata(&path).and_then(|m| {
        if m.is_file() { std::fs::read(&path) } else { Err(std::io::ErrorKind::InvalidInput.into()) }
    });
    match read {
        Ok(bytes) => {
            let mime = MimeType::parse_with_fallback(&bytes, &path, MimeType::OctetStream);
            // Only images are served as themselves; anything else is inert bytes.
            // test-first-ok: covered by localfile_serves_local_images_and_refuses_shares
            // WebKit also draws a PDF and plays a video in an <img>, picking its
            // decoder by this type.
            let shown = mime.starts_with("image/") || mime.starts_with("video/") || mime == "application/pdf";
            let mime = if shown { mime } else { MimeType::OctetStream.to_string() };
            Response::builder().header(CONTENT_TYPE, mime).body(bytes).unwrap()
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => empty(StatusCode::NOT_FOUND),
        Err(_) => empty(StatusCode::FORBIDDEN),
    }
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

// test-first-ok: covered by the open_new_window wiring test in tests/frontend.test.mjs
// Creating a window in a synchronous command deadlocks on Windows.
#[tauri::command(async)]
fn open_new_window(
    app: AppHandle,
    file_path: Option<String>,
    fragment: Option<String>,
    from_link: Option<bool>,
) -> Result<(), String> {
    // test-first-ok: covered by the wiring test and localfile_refuses_links_to_shares
    // A document's link is checked like a picture: it must not lead to a share
    // through a symbolic link. A file the user opened is theirs to open.
    let file_path = match (file_path, from_link) {
        (Some(path), Some(true)) => {
            let shares = OPENED_SHARES.lock().unwrap().clone();
            Some(checked_local_path(&path, &shares).ok_or_else(|| format!("Refused to open {path}"))?)
        }
        (path, _) => path,
    };
    create_window(&app, file_path.as_deref(), fragment.as_deref())
}

// test-first-ok: covered by the reveal wiring test and localfile_refuses_links_to_shares
/// Shows a file a document links to in Finder or Explorer, checked like a
/// picture first: the file manager follows a symbolic link to a share.
#[tauri::command(async)]
fn reveal_linked_file(path: String) -> Result<(), String> {
    let shares = OPENED_SHARES.lock().unwrap().clone();
    let path = checked_local_path(&path, &shares).ok_or_else(|| format!("Refused to show {path}"))?;
    tauri_plugin_opener::reveal_item_in_dir(path).map_err(|e| e.to_string())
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

    // test-first-ok: Rust tests live inline in main.rs
    #[test]
    fn share_root_names_server_and_share() {
        assert_eq!(share_root(r"\\Server\Share\docs\a.md").as_deref(), Some(r"server\share"));
        assert_eq!(share_root("//server/share/a.png").as_deref(), Some(r"server\share"));
        assert_eq!(share_root(r"\/server\share").as_deref(), Some(r"server\share"));
        assert_eq!(share_root(r"C:\docs\a.md"), None);
        assert_eq!(share_root("/Users/me/a.md"), None);
        assert_eq!(share_root(r"\\?\UNC\server\share\a.png"), None);
        assert_eq!(share_root(r"\\.\C:\a.png"), None);
        assert_eq!(share_root(r"\\server"), None);
    }

    #[test]
    fn local_files_are_allowed() {
        // test-first-ok: Rust tests live inline in main.rs
        // "/" itself: macOS's /Volumes/Macintosh HD is a link to it.
        for path in [
            r"C:\docs\a.png",
            "C:/docs/a.png",
            "/Users/me/a.png",
            r"D:\x y\a.png",
            "/",
            // test-first-ok: Rust tests live inline in main.rs
            r"C:\docs\..\a.png",
            r"C:\docs\.hidden\a.png",
            r"C:\docs\console\com10.png",
            r"C:\docs\nullable.png",
            // macOS names may end in a space or dot.
            "/Users/me/x /a.png.",
        ] {
            assert!(is_local_file_allowed(path, &[]), "{path} must be allowed");
        }
    }

    #[test]
    fn network_and_device_paths_are_refused() {
        for path in [
            r"\\evil.example\s\a.png",
            "//evil.example/s/a.png",
            r"\/evil.example\s\a.png",
            r"/\evil.example\s\a.png",
            r"\\?\UNC\evil.example\s\a.png",
            r"\\?\C:\a.png",
            r"\\.\C:\a.png",
            r"\??\UNC\evil.example\s\a.png",
            // test-first-ok: Rust tests live inline in main.rs
            // An NTFS stream name: "x::$INDEX_ALLOCATION" is the folder x, and
            // alone it parses as a drive, hiding a link at x from the walk.
            r"C:\docs\x::$INDEX_ALLOCATION\a.png",
            r"C:\docs\a.png:hidden", // test-first-ok: share row moved to the opened-share test
            // Windows strips a last space or dot only from the last part of a
            // path, and reads device names there: the walk and the read would
            // see different names.
            r"C:\docs\x \a.png",
            r"C:\docs\x.\a.png",
            r"C:\docs\a.png ",
            r"C:\docs\a.png.",
            r"C:\docs\com1",
            r"C:\docs\COM1.png",
            r"C:\docs\nul \a.png",
            r"C:\docs\lpt9.txt\a.png",
            r"C:\docs\con",
            r"\docs\a.png",
            "docs/a.png",
            "",
        ] {
            assert!(!is_local_file_allowed(path, &[]), "{path} must be refused");
        }
    }

    #[test]
    fn the_share_of_an_opened_document_is_allowed() {
        let opened = vec![r"corp\docs".to_string()];
        assert!(is_local_file_allowed(r"\\corp\docs\img\a.png", &opened));
        assert!(is_local_file_allowed(r"\\CORP\Docs\img\a.png", &opened));
        assert!(!is_local_file_allowed(r"\\evil.example\s\a.png", &opened));
        assert!(!is_local_file_allowed(r"\\corp\other\a.png", &opened));
        // test-first-ok: Rust tests live inline in main.rs
        // A stream name on an opened share: refused for its colon, not its share.
        assert!(!is_local_file_allowed(r"\\corp\docs\x::$INDEX_ALLOCATION\a.png", &opened));
        // test-first-ok: Rust tests live inline in main.rs
        assert!(!is_local_file_allowed(r"\\corp\docs\x \a.png", &opened));
        assert!(!is_local_file_allowed(r"\\corp\docs\aux.png", &opened));
    }

    // test-first-ok: Rust tests live inline in main.rs
    #[test]
    fn opening_a_document_on_a_share_records_its_share() {
        remember_share(r"\\Covalent-Test-Host\Share\docs\a.md");
        remember_share(r"C:\docs\a.md");
        let shares = OPENED_SHARES.lock().unwrap().clone();
        assert!(shares.iter().any(|s| s == r"covalent-test-host\share"), "{shares:?}");
        assert!(!shares.iter().any(|s| s.starts_with("c:")), "{shares:?}");
    }

    #[test]
    fn localfile_serves_local_images_and_refuses_shares() {
        let dir = std::env::temp_dir().join("covalent_test_localfile");
        let _ = std::fs::create_dir_all(&dir);
        let path = dir.join("pixel.png");
        let png: &[u8] = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR";
        std::fs::write(&path, png).unwrap();
        let encoded = format!("/{}", percent_encoding::utf8_percent_encode(path.to_str().unwrap(), percent_encoding::NON_ALPHANUMERIC));

        let ok = local_file_response(&encoded, &[]);
        assert_eq!(ok.status(), 200);
        assert_eq!(ok.headers()["content-type"], "image/png");
        assert_eq!(ok.body().as_slice(), png);

        assert_eq!(local_file_response("/%5C%5Cevil.example%5Cs%5Ca.png", &[]).status(), 403);
        assert_eq!(local_file_response("/%2F%2Fevil.example%2Fs%2Fa.png", &[]).status(), 403);
        assert_eq!(local_file_response("/%2Fnonexistent%2Fcovalent%2Fa.png", &[]).status(), 404);

        let text = dir.join("page.html");
        std::fs::write(&text, b"<script>alert(1)</script>").unwrap();
        let encoded = format!("/{}", percent_encoding::utf8_percent_encode(text.to_str().unwrap(), percent_encoding::NON_ALPHANUMERIC));
        assert_eq!(local_file_response(&encoded, &[]).headers()["content-type"], "application/octet-stream", "only images are served as themselves");

        // test-first-ok: Rust tests live inline in main.rs
        // WebKit draws a PDF in an <img>, choosing its decoder by this type.
        let pdf = dir.join("plot.pdf");
        std::fs::write(&pdf, b"%PDF-1.7\n%\xe2\xe3\xcf\xd3\n").unwrap();
        assert_eq!(local_file_response(&localfile_uri(&pdf), &[]).headers()["content-type"], "application/pdf");
        // test-first-ok: Rust tests live inline in main.rs
        // ...and plays a video in one.
        let clip = dir.join("demo.mp4");
        std::fs::write(&clip, b"\0\0\0\x18ftypmp42\0\0\0\0mp42isom").unwrap();
        assert_eq!(local_file_response(&localfile_uri(&clip), &[]).headers()["content-type"], "video/mp4");

        let _ = std::fs::remove_dir_all(&dir);
    }

    fn localfile_uri(path: &std::path::Path) -> String {
        format!("/{}", percent_encoding::utf8_percent_encode(path.to_str().unwrap(), percent_encoding::NON_ALPHANUMERIC))
    }

    // A device has no end: reading /dev/zero would fill the memory.
    #[cfg(unix)]
    #[test]
    fn localfile_refuses_devices() {
        assert_eq!(local_file_response(&localfile_uri(std::path::Path::new("/dev/zero")), &[]).status(), 403);
    }

    // A local-looking path must not lead to a share through a symbolic link.
    #[cfg(unix)]
    #[test]
    fn localfile_refuses_links_to_shares() {
        use std::os::unix::fs::symlink;
        let dir = std::env::temp_dir().join("covalent_test_links");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("real")).unwrap();
        let png: &[u8] = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR";
        std::fs::write(dir.join("real/pixel.png"), png).unwrap();

        symlink("//evil.example/s/a.png", dir.join("to-share.png")).unwrap();
        symlink("to-share.png", dir.join("chain.png")).unwrap();
        symlink("//evil.example/s", dir.join("share-dir")).unwrap();
        symlink("real/pixel.png", dir.join("local.png")).unwrap();
        symlink(dir.join("real"), dir.join("local-dir")).unwrap();
        symlink("loop-b", dir.join("loop-a")).unwrap();
        symlink("loop-a", dir.join("loop-b")).unwrap();
        // test-first-ok: Rust tests live inline in main.rs
        symlink("/", dir.join("root")).unwrap();
        symlink("//evil.example/s/next.md", dir.join("next.md")).unwrap();
        std::fs::write(dir.join("real/doc.md"), "# doc").unwrap();

        // A document opened by a click on a link gets the same walk as a picture.
        assert_eq!(checked_local_path(dir.join("next.md").to_str().unwrap(), &[]), None);
        assert_eq!(checked_local_path(dir.join("nope/../next.md").to_str().unwrap(), &[]), None);
        assert_eq!(checked_local_path(r"\\evil.example\s\next.md", &[]), None);
        let doc = dir.join("real/doc.md");
        assert_eq!(checked_local_path(doc.to_str().unwrap(), &[]).as_deref(), doc.to_str());

        let through_root = dir.join("root").join(dir.join("real/pixel.png").strip_prefix("/").unwrap());
        assert_eq!(local_file_response(&localfile_uri(&through_root), &[]).status(), 200, "through a link to /");

        // test-first-ok: Rust tests live inline in main.rs
        // Windows drops "nope\.." from the text before opening, so the walk must
        // not approve at the missing "nope" and leave the link behind it unchecked.
        for name in ["to-share.png", "chain.png", "share-dir/a.png", "loop-a", "nope/../to-share.png", "nope/../../x/../to-share.png"] {
            assert_eq!(local_file_response(&localfile_uri(&dir.join(name)), &[]).status(), 403, "{name}");
        }
        for name in ["local.png", "local-dir/pixel.png"] {
            let ok = local_file_response(&localfile_uri(&dir.join(name)), &[]);
            assert_eq!(ok.status(), 200, "{name}");
            assert_eq!(ok.body().as_slice(), png, "{name}");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    // Each link counts once, however deeply relative links nest.
    #[cfg(unix)]
    #[test]
    fn nested_local_links_are_served() {
        use std::os::unix::fs::symlink;
        let dir = std::env::temp_dir().join("covalent_test_nested_links");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("real")).unwrap();
        let png: &[u8] = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR";
        std::fs::write(dir.join("real/pixel.png"), png).unwrap();
        symlink("real/pixel.png", dir.join("file1")).unwrap();
        symlink("real", dir.join("dir1")).unwrap();
        for n in 2..=8 {
            symlink(format!("file{}", n - 1), dir.join(format!("file{n}"))).unwrap();
            symlink(format!("dir{}", n - 1), dir.join(format!("dir{n}"))).unwrap();
        }
        // test-first-ok: Rust tests live inline in main.rs
        // Links under a linked folder: each relative target sits behind the earlier links.
        symlink(".", dir.join("real/here")).unwrap();
        for name in ["file8", "dir8/pixel.png", "dir1/here/here/here/here/here/here/pixel.png"] {
            assert_eq!(local_file_response(&localfile_uri(&dir.join(name)), &[]).status(), 200, "{name}");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    // The document's own read already connects to the share a folder link leads
    // to, so its pictures there are allowed too.
    #[cfg(unix)]
    #[test]
    fn opening_a_document_through_a_folder_link_records_its_share() {
        let dir = std::env::temp_dir().join("covalent_test_linked_share");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::os::unix::fs::symlink("//Covalent-Linked-Host/Work", dir.join("work")).unwrap();
        let _ = read_file(dir.join("work/a.md").to_str().unwrap().to_string());
        let shares = OPENED_SHARES.lock().unwrap().clone();
        assert!(shares.iter().any(|s| s == r"covalent-linked-host\work"), "{shares:?}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    // Only a missing path ends the walk early; any other error refuses it.
    #[cfg(unix)]
    #[test]
    fn link_walk_refuses_on_access_errors() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join("covalent_test_locked");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("locked/inner")).unwrap();
        std::fs::set_permissions(dir.join("locked"), std::fs::Permissions::from_mode(0o000)).unwrap();
        let walked = follow_links(&dir.join("locked/inner/pic.png"), &mut |_| true);
        std::fs::set_permissions(dir.join("locked"), std::fs::Permissions::from_mode(0o755)).unwrap();
        assert!(!walked, "an unreadable folder must not approve the path");
        assert!(follow_links(&dir.join("missing/pic.png"), &mut |_| true), "a missing path ends the walk");
        let _ = std::fs::remove_dir_all(&dir);
    }

    // A disk mounted in a folder is a link to \\?\Volume{guid}\, a local volume.
    #[test]
    fn volume_mount_targets_are_local() {
        assert!(is_volume_target(Path::new(r"\\?\Volume{1b3f2c4d-0000-0000-0000-100000000000}\")));
        assert!(is_volume_target(Path::new(r"\\?\Volume{1b3f}\pics\a.png")));
        for other in [r"\\?\UNC\evil.example\s\a.png", r"\\evil.example\Volume{x}\a.png", r"\\?\GLOBALROOT\Device\x", "/Volume{x}/a.png"] {
            assert!(!is_volume_target(Path::new(other)), "{other}");
        }
    }

    // test-first-ok: Rust tests live inline in main.rs
    #[test]
    fn extended_length_paths_become_plain() {
        assert_eq!(plain_path(PathBuf::from(r"\\?\abcé\a.md")), PathBuf::from(r"\\?\abcé\a.md"), "a non-ASCII start must not panic");
        assert_eq!(plain_path(PathBuf::from(r"\\?\C:\docs\a.md")), PathBuf::from(r"C:\docs\a.md"));
        assert_eq!(plain_path(PathBuf::from(r"\\?\UNC\server\share\a.md")), PathBuf::from(r"\\server\share\a.md"));
        assert_eq!(plain_path(PathBuf::from(r"\\?\unc\server\share\a.md")), PathBuf::from(r"\\server\share\a.md"));
        for kept in [r"C:\docs\a.md", "/Users/me/a.md", r"\\.\C:\a.md", r"\\?\Volume{x}\a.md"] {
            assert_eq!(plain_path(PathBuf::from(kept)), PathBuf::from(kept), "{kept}");
        }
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
        // test-first-ok: registration checked by the JS wiring test
        .register_asynchronous_uri_scheme_protocol(LOCAL_FILE_SCHEME, |_ctx, request, responder| {
            let uri_path = request.uri().path().to_string();
            tauri::async_runtime::spawn_blocking(move || {
                let shares = OPENED_SHARES.lock().unwrap().clone();
                responder.respond(local_file_response(&uri_path, &shares));
            });
        })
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
            reveal_linked_file,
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
            reveal_linked_file,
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
