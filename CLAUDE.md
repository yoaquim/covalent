# Covalent

Lightweight native Markdown viewer built with Tauri 2 (Rust + HTML/JS). Viewer only, not an editor.

## Tech Stack

- **Backend:** Rust / Tauri 2
- **Frontend:** Single `dist/index.html` — vanilla JS, no build step
- **Rendering:** marked.js (GFM), highlight.js (syntax), mermaid (diagrams), KaTeX (math), DOMPurify (sanitizes rendered HTML)
- **All third-party JS/CSS vendored** under `dist/vendor/<pkg>/<version>/` — no bundler, no runtime CDN requests (see `dist/vendor/MANIFEST.md`)

## Project Structure

```
dist/index.html            # Entire frontend (HTML + CSS + JS)
dist/vendor/                # Vendored marked, mermaid, KaTeX, highlight.js, DOMPurify, github-markdown-css (+ MANIFEST.md)
src-tauri/src/main.rs       # Entire backend
src-tauri/tauri.conf.json   # Tauri config, file associations, window setup
src-tauri/Cargo.toml        # Rust dependencies
package.json                # Tauri CLI + test script
tests/frontend.test.mjs     # JS tests for math regex, path handling, print/find wiring, vendored assets
scripts/check-version.mjs   # Release guard: tag must match the version in all three files
.github/workflows/ci.yml    # Tests + audit on every push/PR; builds and uploads installers on a published release
```

## Commands

```bash
npm install              # Install Tauri CLI
npx tauri dev            # Run in dev mode with hot reload
npx tauri build          # Build production .app/.dmg/.exe
npm test                 # Run all tests (JS + Rust)
```

## Testing

Red-green-refactor. Tests must pass before committing.

- **JS tests** (`tests/frontend.test.mjs`): inline/block math regex matching, currency dollar sign rejection, Windows/Unix path splitting, print/find wiring, and a vendored-assets check (no remote `<script>`/`<link>`, every referenced file exists, LICENSE per package), sanitizing of hostile Markdown (via jsdom, a dev dependency), the release version check, and release CI wiring. Run with `node tests/frontend.test.mjs`.
- **Rust tests** (`src-tauri/src/main.rs`): file reading, path escaping, window label incrementing. Run with `cd src-tauri && cargo test`.
- **Combined**: `npm test` runs both.

When adding features, write tests first when feasible. When fixing bugs, add a regression test.

## Key Architecture Details

- **Tauri commands** (Rust → JS): `read_file`, `get_opened_files`, `open_new_window` (a clicked link passes `fromLink` and is checked by `checked_local_path`), `reveal_linked_file` (checked, then shown in Finder/Explorer), `set_default_md_viewer`, `watch_file`
- **Local images** load through the app's own `localfile` protocol (`local_file_response`), never Tauri's asset protocol (off in config and Cargo features). It refuses network-share and device paths before touching the disk, because on Windows opening one sends the user's login token to that server. A share is allowed only once `read_file` opened a document from it. Each symbolic link along the path must lead somewhere that passes the same check, or to a disk mounted in a folder (`follow_links`); `read_file` also remembers the share a folder link leads to, and only regular files are read (a device like `/dev/zero` never ends). The sanitizer drops `localfile`/`asset` addresses written in the file itself, in any attribute that loads something.
- **File watching** uses `notify` crate; emits `file-changed` event for live reload
- **macOS-specific:** `core-foundation` FFI for `LSSetDefaultRoleHandlerForContentType` (set default viewer), title bar overlay style
- **Multi-window:** Each window gets a unique label via `WINDOW_COUNTER`; initial file passed via `initialization_script`
- **Theme:** Persisted to `localStorage`, restored on launch; falls back to system preference
- **Sanitizing:** rendered Markdown always goes through `sanitizeRendered` (DOMPurify) before `innerHTML`. The window can call Tauri commands such as `read_file`, so a file's raw HTML must never reach the page unsanitized. It also forbids `form`/`area`/`style` (window navigation, hiding the viewer) and keeps Windows drive paths, heading/anchor ids and KaTeX's MathML annotation. Code text goes through `escapeHtml` in `renderCode` before it's inserted

## Platform

macOS and Windows. Release CI builds both (`macos-latest` → `.dmg`, `windows-latest` → `.exe` via NSIS).
macOS-specific code (core-foundation FFI, title bar overlay, `set_default_md_viewer`, `RunEvent::Opened`, `handle_opened_files`) is gated behind `#[cfg(target_os = "macos")]`.

## Release

Merging to `main` never releases anything: PRs run audit + tests, and pushes to `main` also build macOS and Windows (no upload) so a broken build shows up before release time.

A release happens when you **publish a GitHub Release**:
1. Bump the version in all three files (`tauri.conf.json`, `package.json`, `Cargo.toml`) in a PR and merge it
2. Publish a GitHub Release with tag `vX.Y.Z` matching that version; write the notes there (GitHub's "Generate release notes" button drafts them from merged PRs)
3. CI runs audit + tests, then `scripts/check-version.mjs` fails the build if the tag doesn't match all three files. To recover, delete the release **and its tag** (GitHub keeps the tag, and republishing would build the old commit again), fix the versions, merge, and publish again
4. macOS (.dmg) and Windows (.exe) build in parallel and are uploaded to that release. Uploads never replace an existing installer. A broken `.exe` can be deleted and rebuilt; a published `.dmg` can't, because the Homebrew tap keeps the checksum it recorded for that version, so release a new version instead
5. The Homebrew tap (`yoaquim/homebrew-tap`) picks up the new release on its nightly schedule; this repo doesn't push to it

Concurrency control cancels stale test runs when new pushes arrive, but never a release build.

**ALWAYS include release notes.** The published release's notes are what users read: lead with what the user gets, not implementation details. Clear PR titles and descriptions make the generated draft a good starting point.

**Version bumps:** Update all three files together: `tauri.conf.json`, `package.json`, `Cargo.toml`.

## Conventions

- Keep it minimal — avoid unnecessary abstraction.
- Frontend is a single HTML file with inline `<style>` and `<script>` — no components, no framework.
- All rendering libraries are vendored from verified npm tarballs into `dist/vendor/` (never loaded from a CDN at runtime). To update one, follow `dist/vendor/MANIFEST.md`.
