// Frontend tests: math regex, path handling, print CSS validation.
// Run: node tests/frontend.test.mjs

const INLINE_START = /\$(?=[^\s$])/;
const INLINE_MATCH = /^\$([^\s$](?:[^$\n]*?[^\s$])?)\$(?![\w$])/;
const BLOCK_MATCH = /^\$\$([\s\S]+?)\$\$/;

let passed = 0;
let failed = 0;

const pendingTests = [];

function test(name, fn) {
  const pass = () => { passed++; console.log(`  ✓ ${name}`); };
  const fail = (e) => { failed++; console.log(`  ✗ ${name}`); console.log(`    ${e.message}`); };
  try {
    const result = fn();
    // Async tests are awaited before the summary, so a rejection still fails.
    if (result && typeof result.then === 'function') pendingTests.push(result.then(pass, fail));
    else pass();
  } catch (e) {
    fail(e);
  }
}

function assert(condition, msg) {
  if (!condition) throw new Error(msg || 'Assertion failed');
}

function assertMatch(regex, str, msg) {
  assert(regex.test(str), msg || `Expected "${str}" to match ${regex}`);
}

function assertNoMatch(regex, str, msg) {
  assert(!regex.test(str), msg || `Expected "${str}" NOT to match ${regex}`);
}

// Simulate the tokenizer: find start position, then try to match from there
function findInlineMath(src) {
  const startMatch = src.match(INLINE_START);
  if (!startMatch) return null;
  const idx = startMatch.index;
  const sub = src.slice(idx);
  const m = sub.match(INLINE_MATCH);
  return m ? { raw: m[0], text: m[1] } : null;
}

function findBlockMath(src) {
  const idx = src.indexOf('$$');
  if (idx === -1) return null;
  const sub = src.slice(idx);
  const m = sub.match(BLOCK_MATCH);
  return m ? { raw: m[0], text: m[1].trim() } : null;
}

// --- Inline math: should match ---

console.log('\nInline math — should match:');

test('simple variable: $x$', () => {
  const r = findInlineMath('$x$');
  assert(r && r.text === 'x');
});

test('simple equation: $E = mc^2$', () => {
  const r = findInlineMath('$E = mc^2$');
  assert(r && r.text === 'E = mc^2');
});

test('quadratic formula inline', () => {
  const r = findInlineMath('$x = \\frac{-b}{2a}$');
  assert(r && r.raw === '$x = \\frac{-b}{2a}$');
});

test('euler identity: $e^{i\\pi} + 1 = 0$', () => {
  const r = findInlineMath('$e^{i\\pi} + 1 = 0$');
  assert(r && r.text === 'e^{i\\pi} + 1 = 0');
});

test('inline math in sentence', () => {
  const r = findInlineMath('The area is $A = \\pi r^2$ for a circle.');
  assert(r && r.text === 'A = \\pi r^2');
});

test('number: $42$', () => {
  const r = findInlineMath('$42$');
  assert(r && r.text === '42');
});

test('subscript: $x_1$', () => {
  const r = findInlineMath('$x_1$');
  assert(r && r.text === 'x_1');
});

test('Greek letter: $\\alpha$', () => {
  const r = findInlineMath('$\\alpha$');
  assert(r && r.text === '\\alpha');
});

// --- Inline math: should NOT match ---

console.log('\nInline math — should NOT match:');

test('currency: $5', () => {
  const r = findInlineMath('This costs $5');
  assert(r === null);
});

test('currency pair: $5 and $10', () => {
  const r = findInlineMath('This costs $5 and $10');
  assert(r === null);
});

test('currency in sentence: costs $5 dollars and costs $10 dollars', () => {
  const r = findInlineMath('This costs $5 dollars and that costs $10 dollars');
  assert(r === null);
});

test('space after opening: $ x$', () => {
  const r = findInlineMath('$ x$');
  assert(r === null);
});

test('space before closing: $x $', () => {
  const r = findInlineMath('$x $');
  assert(r === null);
});

test('empty: $$', () => {
  const r = findInlineMath('$$');
  assert(r === null);
});

test('just spaces: $  $', () => {
  const r = findInlineMath('$  $');
  assert(r === null);
});

test('dollar followed by word char: $x$y', () => {
  // closing $ followed by word char should not match
  const r = findInlineMath('$x$y');
  assert(r === null);
});

// --- Block math ---

console.log('\nBlock math — should match:');

test('simple block equation', () => {
  const r = findBlockMath('$$x = 5$$');
  assert(r && r.text === 'x = 5');
});

test('multiline block equation', () => {
  const r = findBlockMath('$$\nx^2 + y^2 = z^2\n$$');
  assert(r && r.text === 'x^2 + y^2 = z^2');
});

test('block with integral', () => {
  const r = findBlockMath('$$\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}$$');
  assert(r && r.text.includes('\\int'));
});

test('block with aligned environment', () => {
  const src = '$$\\begin{aligned} a &= b \\\\ c &= d \\end{aligned}$$';
  const r = findBlockMath(src);
  assert(r && r.text.includes('\\begin{aligned}'));
});

console.log('\nBlock math — should NOT match:');

test('single $ is not block math', () => {
  const r = findBlockMath('$x$');
  // indexOf('$$') should not find '$$' in '$x$'
  assert(r === null);
});

// --- Path separator (Windows compat) ---

console.log('\nPath handling:');

test('Unix path split', () => {
  const path = '/Users/foo/bar/file.md';
  const name = path.split(/[\\/]/).pop();
  assert(name === 'file.md');
});

test('Windows path split', () => {
  const path = 'C:\\Users\\foo\\bar\\file.md';
  const name = path.split(/[\\/]/).pop();
  assert(name === 'file.md');
});

test('Mixed path split', () => {
  const path = 'C:\\Users/foo\\bar/file.md';
  const name = path.split(/[\\/]/).pop();
  assert(name === 'file.md');
});

// --- Relative asset path resolution (image references in markdown) ---

console.log('\nRelative asset path resolution:');


// Path helpers are taken from the real source in index.html so tests can't drift from the app.
const appSrc = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf-8');
function extractFn(name, deps = {}) {
  const m = appSrc.match(new RegExp(`    function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n    \\}\\n`));
  if (!m) throw new Error(`${name} not found in index.html`);
  return new Function(...Object.keys(deps), m[0] + `\nreturn ${name};`)(...Object.values(deps));
}
const isExternalUrl = extractFn('isExternalUrl');
const isAbsoluteFsPath = extractFn('isAbsoluteFsPath');
const dirname = extractFn('dirname');
const joinPath = extractFn('joinPath');
const safeDecode = extractFn('safeDecode');
const resolveAgainst = extractFn('resolveAgainst', { isAbsoluteFsPath, joinPath });

test('external https URL detected', () => assert(isExternalUrl('https://example.com/x.png')));
test('external http URL detected', () => assert(isExternalUrl('http://example.com/x.png')));
test('data URL detected', () => assert(isExternalUrl('data:image/png;base64,abc')));
test('asset protocol detected', () => assert(isExternalUrl('asset://localhost/x.png')));
test('fragment-only detected as external', () => assert(isExternalUrl('#section')));
test('protocol-relative detected', () => assert(isExternalUrl('//cdn.example.com/x.png')));
test('relative path NOT external', () => assert(!isExternalUrl('images/x.png')));
test('dot-relative NOT external', () => assert(!isExternalUrl('./images/x.png')));
test('parent-relative NOT external', () => assert(!isExternalUrl('../shared/x.png')));

test('unix absolute path detected', () => assert(isAbsoluteFsPath('/Users/x/img.png')));
test('windows absolute path detected', () => assert(isAbsoluteFsPath('C:\\Users\\x\\img.png')));
test('windows absolute with forward slash detected', () => assert(isAbsoluteFsPath('C:/Users/x/img.png')));
test('relative path NOT absolute', () => assert(!isAbsoluteFsPath('images/x.png')));

test('dirname of unix file path', () => {
  assert(dirname('/Users/foo/bar/file.md') === '/Users/foo/bar');
});
test('dirname of windows file path', () => {
  assert(dirname('C:\\Users\\foo\\file.md') === 'C:\\Users\\foo');
});

test('joinPath unix simple', () => {
  assert(joinPath('/Users/foo/bar', 'images/x.png') === '/Users/foo/bar/images/x.png');
});
test('joinPath unix with ./', () => {
  assert(joinPath('/Users/foo/bar', './images/x.png') === '/Users/foo/bar/images/x.png');
});
test('joinPath unix with ../', () => {
  assert(joinPath('/Users/foo/bar', '../shared/x.png') === '/Users/foo/shared/x.png');
});
test('joinPath unix multiple ../', () => {
  assert(joinPath('/Users/foo/bar', '../../etc/x.png') === '/Users/etc/x.png');
});
test('joinPath windows simple', () => {
  assert(joinPath('C:\\Users\\foo', 'images\\x.png') === 'C:\\Users\\foo\\images\\x.png');
});
test('joinPath windows with forward slash in relative', () => {
  assert(joinPath('C:\\Users\\foo', 'images/x.png') === 'C:\\Users\\foo\\images\\x.png');
});
test('joinPath nested directories', () => {
  assert(joinPath('/a/b', 'c/d/e/f.png') === '/a/b/c/d/e/f.png');
});

// --- Print feature ---

console.log('\nPrint feature:');

// Parse the HTML to verify print CSS and button exist
import { readFileSync } from 'fs';
const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf-8');

test('print button exists in HTML', () => {
  assert(html.includes('id="print-btn"'));
});

test('print button has printer icon SVG', () => {
  assert(html.includes('print-btn') && html.includes('<svg'));
});

test('@media print hides UI chrome', () => {
  assert(html.includes('@media print'));
  assert(html.includes('#theme-btn'));
  assert(html.includes('#print-btn'));
  assert(html.includes('.drag-bar'));
  assert(html.includes('.drop-zone'));
  assert(html.includes('.drag-overlay'));
  assert(html.includes('.modal-overlay'));
});

test('@media print forces white background', () => {
  assert(html.includes('background: #ffffff !important'));
});

test('@media print sets print padding and removes max-width', () => {
  assert(html.includes('padding: 20px 40px !important'));
  assert(html.includes('max-width: none !important'));
});

test('Cmd/Ctrl+P shortcut is registered', () => {
  assert(html.includes("e.key === 'p'"));
  assert(html.includes('window.print()'));
});

test('print button is hidden by default (no content)', () => {
  assert(html.includes("display: none"));
  // Verify button gets shown when content renders
  assert(html.includes("printBtn.style.display = 'block'"));
});

test('print button only shows after markdown is rendered', () => {
  const renderIdx = html.indexOf('async function renderMarkdown');
  const showIdx = html.indexOf("printBtn.style.display = 'block'");
  assert(renderIdx < showIdx, 'printBtn shown inside renderMarkdown');
});

// --- Find bar ---

console.log('\nFind bar:');

test('find bar exists in HTML', () => {
  assert(html.includes('id="find-bar"'));
  assert(html.includes('id="find-input"'));
  assert(html.includes('id="find-close"'));
});

test('Cmd/Ctrl+F shortcut is registered', () => {
  assert(html.includes("e.key === 'f'"));
  assert(html.includes('openFind()'));
});

test('/ key opens find bar', () => {
  assert(html.includes("case '/':"));
});

test('find highlights matches as you type', () => {
  assert(html.includes("findInput.addEventListener('input'"));
  assert(html.includes('highlightMatches'));
  assert(html.includes('find-highlight'));
});

test('find bar hidden in print', () => {
  const printMedia = html.slice(html.indexOf('@media print'));
  assert(printMedia.includes('.find-bar'));
});

// --- Vim-like keys ---

console.log('\nVim-like keys:');

test('j/k scroll keys registered', () => {
  assert(html.includes("case 'j':"));
  assert(html.includes("case 'k':"));
});

test('d/e half-page scroll registered', () => {
  assert(html.includes("case 'd':"));
  assert(html.includes("case 'e':"));
  assert(html.includes('halfPage'));
});

test('G/g scroll to top/bottom registered', () => {
  assert(html.includes("case 'G':"));
  assert(html.includes("case 'g':"));
});

test('t toggles theme', () => {
  assert(html.includes("e.key === 't'"));
  assert(html.includes('themeBtn.click()'));
});

test('vim keys disabled when find bar is open', () => {
  assert(html.includes('!findOpen()'));
});

// --- Relative image rewriting wiring ---

console.log('\nRelative image rewriting in HTML:');

test('rewriteRelativeAssets function exists', () => {
  assert(html.includes('function rewriteRelativeAssets'));
});

test('rewriteRelativeAssets called from renderMarkdown', () => {
  assert(html.includes('rewriteRelativeAssets(dirname(currentFilePath))'));
});

test('local images load through the app\'s own localfile protocol', () => {
  assertMatch(/convertFileSrc\(abs, 'localfile'\)/, html);
  assert(!/convertFileSrc\([^,)]*\)/.test(html), 'no image may use Tauri\'s built-in asset protocol');
});

// Tauri's asset protocol resolves the path on disk before checking its scope,
// which on Windows already connects to a network share.
test('Tauri\'s built-in asset protocol is off, in config and in Cargo features', () => {
  const conf = JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf-8'));
  assert(!conf.app.security.assetProtocol || conf.app.security.assetProtocol.enable !== true, 'assetProtocol still enabled');
  const toml = readFileSync(new URL('../src-tauri/Cargo.toml', import.meta.url), 'utf-8');
  assertNoMatch(/protocol-asset/, toml, 'protocol-asset feature still on');
});

test('the localfile protocol is registered in Rust', () => {
  const rs = readFileSync(new URL('../src-tauri/src/main.rs', import.meta.url), 'utf-8');
  assertMatch(/const LOCAL_FILE_SCHEME: &str = "localfile";/, rs);
  assertMatch(/\.register_asynchronous_uri_scheme_protocol\(LOCAL_FILE_SCHEME,/, rs);
  assertMatch(/fn read_file\(path: String\) -> Result<String, String> \{\n\s+remember_share\(&path\);/, rs);
});

// --- Vendored assets (no runtime CDN dependence) ---

console.log('\nVendored assets:');

import { existsSync } from 'fs';

const scriptSrcs = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map(m => m[1]);
const linkHrefs = [...html.matchAll(/<link[^>]+href="([^"]+)"/g)].map(m => m[1]);
const assetRefs = [...scriptSrcs, ...linkHrefs];

test('index.html references at least one script and one stylesheet', () => {
  assert(scriptSrcs.length > 0 && linkHrefs.length > 0);
});

test('no <script> or <link> loads from a remote host', () => {
  const remote = assetRefs.filter(u => /^(https?:)?\/\//i.test(u));
  assert(remote.length === 0, `Remote references found: ${remote.join(', ')}`);
});

test('no CDN hostnames anywhere in index.html', () => {
  const cdn = html.match(/jsdelivr|unpkg\.com|cdnjs|googleapis|gstatic/gi);
  assert(!cdn, `CDN hostnames found: ${cdn && cdn.join(', ')}`);
});

test('no integrity/crossorigin attributes left on local assets', () => {
  assert(!/<(script|link)[^>]+(integrity|crossorigin)=/i.test(html));
});

test('every referenced script/stylesheet exists under dist/', () => {
  const missing = assetRefs.filter(u => !existsSync(new URL(`../dist/${u}`, import.meta.url)));
  assert(missing.length === 0, `Missing local files: ${missing.join(', ')}`);
});

test('vendored paths pin a version directory', () => {
  const unpinned = assetRefs.filter(u => !/^vendor\/[^/]+\/\d+\.\d+\.\d+\//.test(u));
  assert(unpinned.length === 0, `Unpinned vendor paths: ${unpinned.join(', ')}`);
});

test('KaTeX fonts referenced by katex.min.css are vendored', () => {
  const cssRef = linkHrefs.find(u => /katex\.min\.css$/.test(u));
  assert(cssRef, 'katex.min.css not referenced');
  const cssDir = cssRef.replace(/[^/]+$/, '');
  const css = readFileSync(new URL(`../dist/${cssRef}`, import.meta.url), 'utf-8');
  const fonts = [...new Set([...css.matchAll(/url\(([^)]+)\)/g)].map(m => m[1]))];
  assert(fonts.length > 0, 'no font urls found in katex.min.css');
  const missing = fonts.filter(f => !existsSync(new URL(`../dist/${cssDir}${f}`, import.meta.url)));
  assert(missing.length === 0, `Missing fonts: ${missing.join(', ')}`);
});

test('each vendored package directory ships a LICENSE', () => {
  const dirs = [...new Set(assetRefs.map(u => u.match(/^vendor\/[^/]+\/[^/]+\//)?.[0]).filter(Boolean))];
  const missing = dirs.filter(d => !existsSync(new URL(`../dist/${d}LICENSE`, import.meta.url)));
  assert(missing.length === 0, `Missing LICENSE in: ${missing.join(', ')}`);
});

// --- Link handling (issue #4: links must not navigate the viewer away) ---

console.log('\nLink handling:');

test('content click handler intercepts link clicks', () => {
  assert(html.includes("content.addEventListener('click'"));
  assert(html.includes("target.closest('a, [href]')"), 'links are found via closest(\'a, [href]\')');
  assert(html.includes('e.preventDefault()'));
});

test('external links open in the default browser via the opener plugin', () => {
  assert(html.includes('opener.openUrl('));
  assert(html.includes("window.open(") && html.includes("'noopener'"), 'browser fallback for non-Tauri context');
});

test('relative Markdown links open in a new Covalent window', () => {
  assert(/invoke\('open_new_window',\s*\{\s*filePath:\s*action\.path/.test(html));
});

// Revealing checks the path first: on Windows the file manager follows a
// symbolic link to another computer's share.
test('other relative links are revealed in the file manager, never opened', () => {
  assertMatch(/invoke\('reveal_linked_file',\s*\{\s*path:\s*action\.path\s*\}\)/, html);
  assert(!html.includes('opener.revealItemInDir('), 'reveal must go through the checked Rust command');
  assert(!html.includes('opener.openPath('));
  const rs = readFileSync(new URL('../src-tauri/src/main.rs', import.meta.url), 'utf-8');
  const fn = rs.match(/fn reveal_linked_file\([\s\S]*?\n\}/)?.[0] ?? '';
  assertMatch(/checked_local_path\([\s\S]*reveal_item_in_dir\(/, fn, 'reveal_linked_file must check before revealing');
  const handlers = rs.match(/generate_handler!\[[^\]]*\]/g) ?? [];
  assert(handlers.length === 2 && handlers.every(h => h.includes('reveal_linked_file')), 'registered on every platform');
});

test('opener plugin is registered in Rust and Cargo.toml', () => {
  const rs = readFileSync(new URL('../src-tauri/src/main.rs', import.meta.url), 'utf-8');
  const toml = readFileSync(new URL('../src-tauri/Cargo.toml', import.meta.url), 'utf-8');
  assert(rs.includes('.plugin(tauri_plugin_opener::init())'));
  assert(/^tauri-plugin-opener\s*=/m.test(toml));
});

test('a navigation guard keeps every window on the app', () => {
  const rs = readFileSync(new URL('../src-tauri/src/main.rs', import.meta.url), 'utf-8');
  assertMatch(/\.plugin\(\s*tauri::plugin::Builder::<tauri::Wry>::new\("navigation-guard"\)\s*\.on_navigation\(\|webview, url\| \{\s*is_app_url\(url\)\s*\|\|\s*is_dev_url\(tauri::is_dev\(\), webview\.config\(\)\.build\.dev_url\.as_ref\(\), url\)\s*\}\)\s*\.build\(\),?\s*\)/, rs);
});

test('opener:default permission granted to all windows', () => {
  const cap = JSON.parse(readFileSync(new URL('../src-tauri/capabilities/default.json', import.meta.url), 'utf-8'));
  assert(cap.permissions.includes('opener:default'));
  assert(cap.windows.includes('main') && cap.windows.includes('window-*'));
});

// linkAction is exercised from the real source in index.html (extracted, not copied)
const linkActionSrc = html.match(/    function linkAction\(href, baseFile\) \{[\s\S]*?\n    \}\n/);
const linkAction = linkActionSrc
  ? new Function('isAbsoluteFsPath', 'dirname', 'joinPath', 'safeDecode', 'resolveAgainst', linkActionSrc[0] + '\nreturn linkAction;')(isAbsoluteFsPath, dirname, joinPath, safeDecode, resolveAgainst)
  : null;

test('linkAction is defined in index.html', () => assert(typeof linkAction === 'function'));

test('http/https/mailto/tel are external', () => {
  for (const u of ['https://a.b/c', 'http://a.b', 'mailto:x@y.z', 'tel:+1555']) {
    const r = linkAction(u, '/d/doc.md');
    assert(r.type === 'external' && r.url === u, u);
  }
});

test('protocol-relative link is external via https', () => {
  const r = linkAction('//example.org/x', '/d/doc.md');
  assert(r.type === 'external' && r.url === 'https://example.org/x');
});

test('in-page anchor is left to the browser', () => {
  assert(linkAction('#section', '/d/doc.md').type === 'anchor');
});

test('javascript:, data: and file: links are inert', () => {
  for (const u of ['javascript:alert(1)', 'data:text/html,hi', 'file:///etc/passwd']) {
    assert(linkAction(u, '/d/doc.md').type === 'ignore', u);
  }
});

test('relative markdown link resolves against the document directory', () => {
  const r = linkAction('./notes/other.md', '/Users/me/docs/README.md');
  assert(r.type === 'markdown' && r.path === '/Users/me/docs/notes/other.md');
  const w = linkAction('sub\\x.markdown', 'C:\\docs\\a.md');
  assert(w.type === 'markdown' && w.path === 'C:\\docs\\sub\\x.markdown', w.path);
});

test('query and fragment are stripped from file links', () => {
  const r = linkAction('other.md?x=1#top', '/d/doc.md');
  assert(r.type === 'markdown' && r.path === '/d/other.md');
});

test('non-markdown relative file is a local reveal', () => {
  const r = linkAction('assets/pic.png', '/d/doc.md');
  assert(r.type === 'local' && r.path === '/d/assets/pic.png');
});

test('relative link with no document path is inert, not resolved against a stale directory', () => {
  assert(linkAction('other.md', null).type === 'ignore');
});

test('Windows drive-qualified absolute paths are files, not URI schemes (Codex P2)', () => {
  const a = linkAction('C:/docs/next.md', 'C:\\docs\\a.md');
  assert(a.type === 'markdown' && a.path === 'C:/docs/next.md', JSON.stringify(a));
  const b = linkAction('D:\\files\\report.pdf', '/d/doc.md');
  assert(b.type === 'local' && b.path === 'D:\\files\\report.pdf', JSON.stringify(b));
});

test('malformed percent escape does not throw (Codex P2)', () => {
  let r;
  try { r = linkAction('100%.md', '/d/doc.md'); } catch (e) { assert(false, 'threw: ' + e.message); }
  assert(r.type === 'markdown' && r.path === '/d/100%.md', JSON.stringify(r));
});

test('click handler cannot fall through to navigation on error', () => {
  const handler = html.match(/content\.addEventListener\('click', \(e\) => \{[\s\S]*?\n    \}\);\n/);
  assert(handler, 'click handler not found');
  assert(/try \{[\s\S]*\} catch/.test(handler[0]), 'handler must guard with try/catch');
  assert(handler[0].includes('e.preventDefault()'));
});

test('picker/drop loads clear the stale document path (Codex P1)', () => {
  const fn = html.match(/function handleFile\(file\) \{[\s\S]*?\n    \}\n/);
  assert(fn, 'handleFile not found');
  assert(fn[0].includes('currentFilePath = null'), 'handleFile must reset currentFilePath');
});

// Links as the real renderer emits them: marked percent-encodes backslashes and
// spaces, so classify the href marked actually produces, not the Markdown source.
import { createRequire } from 'module';
const { marked: realMarked } = createRequire(import.meta.url)('../dist/vendor/marked/18.0.11/marked.umd.js');
const renderedHref = (md) => realMarked.parse(md).match(/href="([^"]*)"/)?.[1] ?? null;

test('marked encodes backslashes; Windows absolute link still opens (Codex P2 follow-up)', () => {
  const href = renderedHref('[x](C:\\docs\\next.md)');
  assert(href === 'C:%5Cdocs%5Cnext.md', 'renderer output changed: ' + href);
  const r = linkAction(href, 'C:\\docs\\a.md');
  assert(r.type === 'markdown' && r.path === 'C:\\docs\\next.md', JSON.stringify(r));
});

test('encoded relative Windows link resolves against the document', () => {
  const r = linkAction(renderedHref('[x](sub\\x.markdown)'), 'C:\\docs\\a.md');
  assert(r.type === 'markdown' && r.path === 'C:\\docs\\sub\\x.markdown', JSON.stringify(r));
});

test('encoded space in filename is decoded', () => {
  const r = linkAction(renderedHref('[x](<my file.md>)'), '/d/doc.md');
  assert(r.type === 'markdown' && r.path === '/d/my file.md', JSON.stringify(r));
});

test('query-only link never navigates the viewer (Codex P2 follow-up)', () => {
  const r = linkAction(renderedHref('[x](?view=compact)'), '/d/doc.md');
  assert(r.type === 'ignore', JSON.stringify(r));
});

test('empty link never navigates the viewer', () => {
  assert(renderedHref('[x]()') === '');
  const r = linkAction('', '/d/doc.md');
  assert(r && r.type === 'ignore', JSON.stringify(r));
});

test('percent-encoded scheme is still inert', () => {
  assert(linkAction('javascript%3Aalert(1)', '/d/doc.md').type === 'ignore');
});

test('UNC share links are absolute, not joined onto the document folder (Codex P2)', () => {
  // In Markdown, "\\" is an escaped backslash, so a UNC target is written \\\\server\\share\\next.md
  const href = renderedHref(String.raw`[x](\\\\server\\share\\next.md)`);
  assert(href === '%5C%5Cserver%5Cshare%5Cnext.md', 'renderer output changed: ' + href);
  const r = linkAction(href, String.raw`\\server\share\docs\a.md`);
  assert(r.type === 'markdown' && r.path === String.raw`\\server\share\next.md`, JSON.stringify(r));
  assert(isAbsoluteFsPath(String.raw`\\server\share\img.png`), 'images on shares are absolute too');
});

// Which shares are allowed is Rust's decision (checked_local_path refuses a share
// no document was opened from, before touching the disk): a document opened
// through a folder link is on a share its path text doesn't show.
test('a link to a share is left to Rust, which refuses unopened shares', () => {
  const href = renderedHref(String.raw`[x](\\\\corp\\work\\next.md)`);
  const r = linkAction(href, String.raw`C:\work\a.md`);
  assert(r.type === 'markdown' && r.path === String.raw`\\corp\work\next.md`, JSON.stringify(r));
  const rs = readFileSync(new URL('../src-tauri/src/main.rs', import.meta.url), 'utf-8');
  assertMatch(/fn open_new_window[\s\S]*?checked_local_path\(/, rs, 'clicked links reach the Rust check');
});

// Image sources as marked emits them (percent-encoded), resolved by the real helper
const resolveAssetPath = extractFn('resolveAssetPath', { isExternalUrl, safeDecode, resolveAgainst });
const renderedSrc = (md) => realMarked.parse(md).match(/src="([^"]*)"/)?.[1] ?? null;

test('resolveAssetPath is used by rewriteRelativeAssets', () => {
  const fn = html.match(/function rewriteRelativeAssets\(baseDir\) \{[\s\S]*?\n    \}\n/);
  assert(fn && fn[0].includes('resolveAssetPath('));
});

// The localfile address is another origin and sends no CORS header, so an image
// asking for CORS would be blocked; a local file doesn't need it.
test('local images drop crossorigin when they move to the localfile protocol', () => {
  const doc = new (createRequire(import.meta.url)('jsdom').JSDOM)('<div id="c"><img crossorigin="anonymous" src="pic.png"><img crossorigin="anonymous" src="https://example.com/a.png"></div>').window.document;
  const rewrite = extractFn('rewriteRelativeAssets', {
    content: doc.getElementById('c'),
    resolveAssetPath,
    window: { __TAURI__: { core: { convertFileSrc: (p, s) => `http://${s}.localhost/${encodeURIComponent(p)}` } } },
  });
  rewrite('/Users/me/docs');
  const [local, remote] = doc.querySelectorAll('img');
  assert(local.src.startsWith('http://localfile.localhost/'), local.src);
  assert(!local.hasAttribute('crossorigin'), 'local image kept crossorigin');
  assert(remote.getAttribute('crossorigin') === 'anonymous', 'a web image is left alone');
});

test('UNC image source is decoded and kept absolute (Codex P2)', () => {
  const src = renderedSrc(String.raw`![x](\\\\server\\share\\img.png)`);
  assert(src === '%5C%5Cserver%5Cshare%5Cimg.png', 'renderer output changed: ' + src);
  assert(resolveAssetPath(src, String.raw`\\server\share\docs`) === String.raw`\\server\share\img.png`);
  assert(resolveAssetPath(src, String.raw`\\SERVER\Share`) === String.raw`\\server\share\img.png`, 'share names ignore case');
});

// Device paths never name a plain share, so the page refuses them itself.
// Shares go on to the localfile protocol, where Rust refuses unopened ones.
test('images at device paths are refused; share images are left to Rust', () => {
  for (const [src, base] of [
    [String.raw`\\?\UNC\evil.example\s\a.png`, String.raw`\\?\UNC\corp\docs`],
    [String.raw`\\.\UNC\evil.example\s\a.png`, String.raw`C:\docs`],
    [String.raw`\\?\C:\a.png`, String.raw`C:\docs`],
  ]) {
    assert(resolveAssetPath(src, base) === null, `followed ${src} from ${base}: ${resolveAssetPath(src, base)}`);
  }
  for (const base of [String.raw`Z:\notes`, String.raw`C:\work`, '/Users/me/docs']) {
    assert(resolveAssetPath('%5C%5Ccorp%5Cwork%5Cimg%5Ca.png', base) === String.raw`\\corp\work\img\a.png`, `from ${base}`);
  }
  const rs = readFileSync(new URL('../src-tauri/src/main.rs', import.meta.url), 'utf-8');
  assertMatch(/fn local_file_response[\s\S]*?checked_local_path\(/, rs, 'pictures reach the Rust check');
});

test('local images and images on the document\'s own share still resolve', () => {
  assert(resolveAssetPath('pic.png', String.raw`C:\docs`) === String.raw`C:\docs\pic.png`);
  assert(resolveAssetPath('C:/img/a.png', String.raw`C:\docs`) === 'C:/img/a.png');
  assert(resolveAssetPath('/Users/me/a.png', '/Users/me/docs') === '/Users/me/a.png');
  assert(resolveAssetPath(String.raw`..\img\a.png`, String.raw`\\corp\docs\notes`) === String.raw`\\corp\docs\img\a.png`);
  assert(resolveAssetPath(String.raw`\\corp\docs\img\a.png`, String.raw`\\corp\docs\notes`) === String.raw`\\corp\docs\img\a.png`);
});

test('image filename with spaces is decoded before joining', () => {
  const src = renderedSrc('![x](<my pic.png>)');
  assert(src === 'my%20pic.png', 'renderer output changed: ' + src);
  assert(resolveAssetPath(src, '/d/docs') === '/d/docs/my pic.png');
});

test('literal percent in image filename does not throw', () => {
  assert(resolveAssetPath('100%.png', '/d') === '/d/100%.png');
});

test('external and absolute image sources are untouched or kept absolute', () => {
  assert(resolveAssetPath('https://x.y/a.png', '/d') === null);
  assert(resolveAssetPath('data:image/png;base64,AA', '/d') === null);
  assert(resolveAssetPath('/abs/a.png', '/d') === '/abs/a.png');
  assert(resolveAssetPath('C:/pics/a.png', 'D:\\docs') === 'C:/pics/a.png');
  assert(resolveAssetPath('../up.png', '/d/docs') === '/d/up.png');
});

// --- Cross-document fragments and heading ids (Codex follow-up, #7) ---

console.log('\nFragments and heading ids:');

test('linkAction carries the fragment for markdown links', () => {
  const r = linkAction('other.md#usage', '/d/doc.md');
  assert(r.type === 'markdown' && r.path === '/d/other.md' && r.fragment === 'usage', JSON.stringify(r));
  const enc = linkAction(renderedHref('[x](guide.md#getting%20started)'), '/d/doc.md');
  assert(enc.fragment === 'getting started', JSON.stringify(enc));
  assert(linkAction('other.md', '/d/doc.md').fragment === null);
});

test('click handler passes the fragment to open_new_window', () => {
  assert(/invoke\('open_new_window',\s*\{\s*filePath:\s*action\.path,\s*fragment:\s*action\.fragment/.test(html));
});

// A clicked link is checked like a picture (links leading to a share are refused);
// a file the user opened from Finder or Explorer is not.
test('a clicked document link is marked as coming from a document', () => {
  // Rust may refuse it; the rejection is handled, not left unhandled.
  assertMatch(/invoke\('open_new_window',\s*\{\s*filePath:\s*action\.path,\s*fragment:\s*action\.fragment,\s*fromLink:\s*true\s*\}\)\.catch\(/, html);
  assertMatch(/invoke\('open_new_window',\s*\{\s*filePath:\s*event\.payload\s*\}/, html, 'a file opened by the user stays unmarked');
  const rs = readFileSync(new URL('../src-tauri/src/main.rs', import.meta.url), 'utf-8');
  assertMatch(/fn open_new_window\([^)]*from_link: Option<bool>/, rs);
  // Tauri: creating a window in a synchronous command deadlocks on Windows;
  // async also keeps the link walk off the main thread.
  assertMatch(/#\[tauri::command\(async\)\]\s*fn open_new_window\(/, rs);
  assertMatch(/from_link[\s\S]*checked_local_path\(/, rs.match(/fn open_new_window[\s\S]*?\n\}/)?.[0] ?? '', 'a clicked link is checked before its window opens');
});

test('new windows receive and scroll to the initial fragment', () => {
  assert(html.includes('window.__INITIAL_FRAGMENT__'));
  assert(html.includes('function scrollToFragment('));
  const rs = readFileSync(new URL('../src-tauri/src/main.rs', import.meta.url), 'utf-8');
  assert(rs.includes('__INITIAL_FRAGMENT__'), 'Rust must inject the fragment');
  assert(/fn open_new_window\([^)]*fragment: Option<String>/.test(rs), 'open_new_window must accept fragment');
});

// Node has no DOM, so the tests inject a small entity decoder; the browser build uses a <textarea>.
const nodeDecodeEntities = (str) => str
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&(amp|lt|gt|quot|apos|copy|nbsp);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", copy: '\u00a9', nbsp: '\u00a0' })[e]);
const headingId = extractFn('headingId', { decodeEntities: nodeDecodeEntities });

test('headings get GitHub-style ids', () => {
  const used = new Set();
  assert(headingId('Hello World!', used) === 'hello-world');
  assert(headingId('  Getting  Started ', used) === 'getting--started', 'GitHub keeps one hyphen per space');
  assert(headingId('snake_case_name', used) === 'snake_case_name');
  assert(headingId('API v2.0 / usage', used) === 'api-v20--usage');
  assert(headingId('<code>fn</code> main', used) === 'fn-main', 'tags stripped');
  assert(headingId('A &amp; B', used) === 'a--b', 'entities decoded before slugging (Codex P2)');
  assert(headingId('x &lt;T&gt; &quot;q&quot; it&#39;s', used) === 'x-t-q-its');
  assert(headingId('A &copy; B', new Set()) === 'a--b', 'named entity beyond the basic five (Codex P2)');
  assert(headingId('A &#169; B', new Set()) === 'a--b', 'decimal entity');
  assert(headingId('A &#xA9; B', new Set()) === 'a--b', 'hex entity');
});
test('browser build decodes entities with the DOM', () => {
  const fn = html.match(/    function decodeEntities\(str\) \{[\s\S]*?\n    \}\n/);
  assert(fn && fn[0].includes("createElement('textarea')") && fn[0].includes('.innerHTML') && fn[0].includes('.value'));
});

test('duplicate headings get numbered ids', () => {
  const used = new Set();
  assert(headingId('Usage', used) === 'usage');
  assert(headingId('Usage', used) === 'usage-1');
  assert(headingId('Usage', used) === 'usage-2');
});

test('generated ids never collide with a heading that already carries a suffix (Codex P2)', () => {
  const used = new Set();
  const ids = ['Usage', 'Usage', 'Usage-1', 'Usage'].map(h => headingId(h, used));
  assert(new Set(ids).size === ids.length, 'duplicate id emitted: ' + ids.join(','));
  assert(ids[2] === 'usage-1-1' && ids[3] === 'usage-2', ids.join(','));
  const used2 = new Set();
  assert(headingId('Usage-1', used2) === 'usage-1' && headingId('Usage', used2) === 'usage' && headingId('Usage', used2) === 'usage-2');
});

test('renderer emits heading ids', () => {
  assert(html.includes('renderer.heading = function'));
  assert(/<h\$\{depth\} id="\$\{id\}">/.test(html));
});

// --- Per-window file watchers (Codex follow-up) ---

console.log('\nPer-window file watchers:');

test('watchers are keyed per window, not app-wide', () => {
  const rs = readFileSync(new URL('../src-tauri/src/main.rs', import.meta.url), 'utf-8');
  assert(rs.includes('struct FileWatcher(Mutex<HashMap<String, notify::RecommendedWatcher>>)'), 'FileWatcher must be a per-label map');
  assert(/fn watch_file\([^)]*window: tauri::WebviewWindow/.test(rs), 'watch_file must know its window');
  assert(rs.includes('WindowEvent::Destroyed'), 'watchers must be dropped when a window closes');
});

test('".." never escapes a UNC share root (Codex P2)', () => {
  assert(joinPath(String.raw`\\server\share`, String.raw`..\next.md`) === String.raw`\\server\share\next.md`);
  assert(joinPath(String.raw`\\server\share\docs`, String.raw`..\next.md`) === String.raw`\\server\share\next.md`);
  assert(joinPath(String.raw`\\server\share\docs`, String.raw`..\..\..\next.md`) === String.raw`\\server\share\next.md`);
  assert(joinPath('/', '../x.md') === '/x.md');
  assert(joinPath('C:\\', '..\\x.md') === 'C:\\x.md');
  assert(joinPath('/a/b', '../c.md') === '/a/c.md');
});

test('hot-reload listener is registered before the initial-file early return (Codex P2)', () => {
  const init = html.slice(html.indexOf('async function initTauri()'));
  const listen = init.indexOf("listen('file-changed'");
  const early = init.indexOf('if (window.__INITIAL_FILE__)');
  assert(listen >= 0 && early >= 0 && listen < early, 'file-changed must be listened for in every window');
  const opened = init.indexOf("listen('file-opened'");
  assert(opened > early, 'only the main window (no initial file) should react to file-opened');
});

test('a document with no directory yields inert relative links (Codex P2)', () => {
  assert(linkAction('other.md', 'README.md').type === 'ignore');
  assert(resolveAssetPath('pic.png', '') === null);
});

test('a broken Mermaid diagram never rejects rendering or skips the file watcher (Codex P2)', () => {
  const draw = html.match(/    function drawDiagrams\(root\) \{[\s\S]*?\n    \}\n/);
  assert(draw && /mermaid\.run\(\{[\s\S]*suppressErrors: true,/.test(draw[0]), 'drawDiagrams must run Mermaid with suppressErrors');
  const fn = html.match(/async function openFileFromPath\(filePath\) \{[\s\S]*?\n    \}\n/);
  assert(fn, 'openFileFromPath not found');
  const body = fn[0];
  const render = body.indexOf('await renderMarkdown(');
  const renderCatch = body.indexOf('catch', render);
  const watch = body.indexOf("invoke('watch_file'");
  assert(render >= 0 && renderCatch >= 0 && watch > renderCatch, 'watch_file must run after the render try/catch, not inside it');
});

test('single-backslash links are drive-rooted on Windows (Codex P2)', () => {
  const href = renderedHref(String.raw`[x](\next.md)`);
  assert(href === '%5Cnext.md', 'renderer output changed: ' + href);
  const drive = linkAction(href, String.raw`C:\docs\deep\a.md`);
  assert(drive.type === 'markdown' && drive.path === String.raw`C:\next.md`, JSON.stringify(drive));
  const unc = linkAction(href, String.raw`\\server\share\docs\a.md`);
  assert(unc.path === String.raw`\\server\share\next.md`, JSON.stringify(unc));
  const posix = linkAction(href, '/d/docs/a.md');
  assert(posix.path === '/d/docs/next.md', 'POSIX base keeps joining: ' + JSON.stringify(posix));
  assert(resolveAssetPath('%5Cpic.png', String.raw`C:\docs`) === String.raw`C:\pic.png`);
});

// --- Sanitizing rendered Markdown ---
// A Markdown file can carry raw HTML. Rendered output must lose anything that
// could run script before it enters the page, and keep everything the viewer draws.

console.log('\nSanitizing rendered Markdown:');

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const requireVendor = createRequire(import.meta.url);
const sanitizerSrc = html.match(/function createSanitizer\(purify\) \{[\s\S]*?\n    \}\n/);
const freshPurify = () => requireVendor('../dist/vendor/dompurify/3.5.3/purify.min.js')(new JSDOM('').window);
const limitsSrc = html.match(/const SANITIZE_LIMITS = \{[\s\S]*?\n    \};\n/);
const sanitizeLimits = limitsSrc ? new Function(limitsSrc[0] + '\nreturn SANITIZE_LIMITS;')() : null;
const sanitize = sanitizerSrc && limitsSrc
  ? new Function(limitsSrc[0] + sanitizerSrc[0] + '\nreturn createSanitizer;')()(freshPurify())
  : () => { throw new Error('createSanitizer not found in dist/index.html'); };
const renderSafe = (md) => sanitize(realMarked.parse(md));
const katexLib = requireVendor('../dist/vendor/katex/0.16.11/katex.min.js');
const hljsLib = requireVendor('../dist/vendor/highlight.js/11.11.1/highlight.min.js');

const HOSTILE = [
  ['img onerror', '<img src=x onerror="alert(1)">', /onerror/i],
  ['script tag', '<script>alert(1)</script>', /<script/i],
  ['svg onload', '<svg onload="alert(1)"><circle r="1"/></svg>', /onload/i],
  ['iframe srcdoc', '<iframe srcdoc="<script>alert(1)</script>"></iframe>', /<iframe|srcdoc/i],
  ['javascript: link', '[click](javascript:alert(1))', /javascript:/i],
  ['raw javascript: anchor', '<a href="javascript:alert(1)">x</a>', /javascript:/i],
  ['details ontoggle', '<details open ontoggle="alert(1)"><summary>s</summary></details>', /ontoggle/i],
  ['object data', '<object data="javascript:alert(1)"></object>', /<object|javascript:/i],
  ['form action', '<form action="javascript:alert(1)"><button>go</button></form>', /javascript:/i],
  ['math href', '<math><mi xlink:href="javascript:alert(1)">x</mi></math>', /javascript:/i],
  ['form to a web page', '<form action="https://evil.example/"><button>go</button></form>', /<form|evil\.example/i],
  ['form to a local asset page', '<form action="http://asset.localhost/C:/x/a.html"><button>go</button></form>', /<form|asset\.localhost/i],
  ['button formaction', '<button formaction="https://evil.example/">go</button>', /formaction|evil\.example/i],
  ['image map area', '<map name="m"><area shape="rect" coords="0,0,9,9" href="https://evil.example/"></map>', /<area|evil\.example/i],
  ['svg xlink link', '<svg><a xlink:href="https://evil.example/"><text>x</text></a></svg>', /xlink:href|evil\.example/i],
  ['style block', 'Some text.\n\n<div>x<style>body{display:none}</style></div>', /<style|display:none/i],
  ['popover over the app', '<button popovertarget="p" popovertargetaction="show">Read</button><div id="p" popover style="position:fixed;inset:0">x</div>', /popover/i],
  ['modal dialog by command', '<button commandfor="d" command="show-modal">Read</button><dialog id="d">x</dialog>', /command/i],
  ['svg xlink script link', '<svg><a xlink:href="javascript:alert(1)"><text>x</text></a></svg>', /xlink:href|javascript:/i],
  ['label pressing an app button', '<label for="modal-set">Read</label>', /for=/i],
  ['svg image with a script url', '<svg><image xlink:href="javascript:alert(1)"/></svg>', /javascript:/i],
  ['text that drags the window', '<div data-tauri-drag-region>text</div>', /drag-region/i],
  ['css that drags the window', '<div style="-webkit-app-region:drag">text</div>', /app-region/i],
  ['escaped css that drags the window', '<div style="-webkit-app-regi\\6f n:drag">text</div>', /app-regi/i],
  // The file-loading address itself, written into the file, reaches disk (and on
  // Windows a network share) before anything else can check the path.
  ['asset address in an image', '<img src="http://asset.localhost/%5C%5Cevil.example%5Cs%5Ca.png">', /asset/i],
  ['asset address in srcset', '<img srcset="https://asset.localhost/%5C%5Cevil.example%5Cs%5Ca.png 2x">', /asset/i],
  ['asset address in css', '<div style="background:url(http://asset.localhost/%5C%5Cevil.example%5Cs%5Ca.png)">x</div>', /asset/i],
  ['asset address in an svg image', '<svg><image href="http://asset.localhost/%5C%5Cevil.example%5Cs%5Ca.png"/></svg>', /asset/i],
  ['encoded asset host', '<img src="http://asset%2Elocalhost/%5C%5Cevil.example%5Cs%5Ca.png">', /asset/i],
  ['full-width dot in asset host', '<img src="http://asset\uFF0Elocalhost/%5C%5Cevil.example%5Cs%5Ca.png">', /asset/i],
  ['asset scheme', '<img src="asset://localhost/%2FUsers%2Fme%2Fa.png">', /asset/i],
  ['localfile address in an image', '<img src="http://localfile.localhost/%5C%5Cevil.example%5Cs%5Ca.png">', /localfile/i],
  ['localfile address in css', '<div style="background:url(http://localfile.localhost/C%3A%5Cx.png)">x</div>', /localfile/i],
  ['encoded localfile host', '<img srcset="http://localfile%2Elocalhost/C%3A%5Cx.png 2x">', /localfile/i],
  // The browser drops tabs, newlines and soft hyphens from a host name, and one
  // bad escape must not stop the others from being read.
  ['newline inside the localfile host', '<img src="http://local&#10;file.localhost/C%3A%5Cx.png">', /file\.localhost/i],
  ['soft hyphen inside the localfile host', '<img src="http://local\u00ADfile.localhost/C%3A%5Cx.png">', /file\.localhost/i],
  ['escaped host beside a bad escape', '<img src="http://local%66ile.localhost/C%3A%5C%FF.png">', /ile\.localhost/i],
];
for (const [name, md, bad] of HOSTILE) {
  test(`hostile Markdown is neutralized: ${name}`, () => {
    const out = renderSafe(md);
    assertNoMatch(bad, out, `survived sanitizing: ${out}`);
  });
}

// Only an address that loads something is checked for the app's own hosts;
// ordinary words and web links that happen to contain "asset:" stay.
test('text and web links mentioning "asset:" are kept', () => {
  const out = sanitize('<img src="pic.png" alt="Asset: logo" title="localfile: demo"><a href="https://example.com/docs/asset:42">docs</a>');
  assertMatch(/alt="Asset: logo"/, out);
  assertMatch(/title="localfile: demo"/, out);
  assertMatch(/href="https:\/\/example\.com\/docs\/asset:42"/, out);
  const img = sanitize('<img src="https://cdn.example/asset:42.png">');
  assertMatch(/src="https:\/\/cdn\.example\/asset:42\.png"/, img, 'a web address with asset: in its path');
  // Names and labels load nothing.
  const named = sanitize('<h2 id="asset:42">h</h2><a name="asset:42"></a><p aria-label="Asset: logo" class="asset:x">p</p>');
  for (const kept of [/id="asset:42"/, /name="asset:42"/, /aria-label="Asset: logo"/, /class="asset:x"/]) assertMatch(kept, named);
  // src holds one address, so only its start can name a scheme.
  for (const src of ['https://cdn.example/w_100,asset:42.png', 'Diagram%20(asset:%20logo).png']) {
    assertMatch(/src=/, sanitize(`<img src="${src}">`), `lost src ${src}`);
  }
  assertNoMatch(/src=/, sanitize('<img src=" localfile://localhost/C%3A%5Cx.png">'), 'a scheme after leading spaces is still the start');
});

test('rendered Markdown only reaches the page through the sanitizer', () => {
  assertNoMatch(/innerHTML\s*=\s*marked\.parse/, html, 'marked output must not go straight into innerHTML');
  assertMatch(/content\.innerHTML\s*=\s*sanitizeRendered\(marked\.parse\(md\)\)/, html);
  assertMatch(/const sanitizeRendered = createSanitizer\(DOMPurify\);/, html);
});

test('DOMPurify loads from the vendored copy before the app script', () => {
  const tag = html.indexOf('<script src="vendor/dompurify/3.5.3/purify.min.js"></script>');
  const app = html.indexOf('<script>\n');
  assert(tag >= 0, 'vendored DOMPurify script tag missing');
  assert(app > tag, 'DOMPurify must load before the inline app script');
});

test('heading ids survive, even ones named like document properties', () => {
  for (const id of ['links', 'images', 'title', 'location', 'installation']) {
    const out = sanitize(`<h2 id="${id}">${id}</h2>`);
    assertMatch(new RegExp(`<h2 id="${id}">`), out, `lost heading id: ${out}`);
  }
});

test('keeping heading ids lets nothing else through on headings', () => {
  const out = sanitize('<h2 id="x" onclick="alert(1)" onmouseover="alert(2)">x</h2>');
  assertMatch(/<h2 id="x"/, out);
  assertNoMatch(/onclick|onmouseover/i, out, out);
});

test('ids on non-heading elements still get DOM clobbering protection', () => {
  const out = sanitize('<img name="getElementById" id="cookie" src="x.png">');
  assertNoMatch(/getElementById|id="cookie"/, out, out);
});

test('KaTeX math keeps its markup and inline styles', () => {
  const math = katexLib.renderToString('\\frac{a}{b}', { displayMode: true, throwOnError: false });
  const out = sanitize(`<div class="math-block">${math}</div>`);
  assertMatch(/class="katex-display"/, out);
  assertMatch(/<math/, out, 'MathML dropped');
  assertMatch(/style="[^"]+"/, out, 'KaTeX inline styles dropped');
});

test('Mermaid source survives for mermaid.run to draw', () => {
  const out = sanitize('<pre class="mermaid">graph TD\n  A--&gt;B</pre>');
  assertMatch(/<pre class="mermaid">graph TD\n  A--&gt;B<\/pre>/, out, out);
});

test('highlight.js markup keeps its classes', () => {
  const code = hljsLib.highlight('const x = 1;', { language: 'javascript' }).value;
  const out = sanitize(`<pre><code class="hljs language-javascript">${code}</code></pre>`);
  assertMatch(/class="hljs language-javascript"/, out);
  assertMatch(/class="hljs-keyword"/, out);
});

test('links, fragments and local images keep working', () => {
  const out = renderSafe('[site](https://example.com) [doc](other.md#setup) [top](#intro) ![pic](img/a.png) ![d](data:image/png;base64,iVBORw0KGgo=)');
  for (const bit of ['href="https://example.com"', 'href="other.md#setup"', 'href="#intro"', 'src="img/a.png"', 'src="data:image/png;base64,iVBORw0KGgo="']) {
    assert(out.includes(bit), `lost ${bit}: ${out}`);
  }
});

test('plain GFM survives: tables, task lists, strikethrough', () => {
  const out = renderSafe('| a | b |\n|---|---|\n| 1 | 2 |\n\n- [x] done\n\n~~gone~~');
  assertMatch(/<table>/, out);
  assertMatch(/<input[^>]*checked[^>]*type="checkbox"|<input[^>]*type="checkbox"[^>]*checked/, out, out);
  assertMatch(/<del>gone<\/del>/, out);
});

test('Windows drive paths keep their link and image targets', () => {
  const out = renderSafe(String.raw`[a](C:/docs/next.md) [b](C:\docs\next.md) ![c](C:/pics/a.png) ![d](D:\pics\b.png)`);
  for (const bit of ['href="C:/docs/next.md"', 'href="C:%5Cdocs%5Cnext.md"', 'src="C:/pics/a.png"', 'src="D:%5Cpics%5Cb.png"']) {
    assert(out.includes(bit), `lost ${bit}: ${out}`);
  }
  const href = out.match(/href="(C:%5C[^"]*)"/)[1];
  const action = linkAction(href, String.raw`C:\docs\a.md`);
  assert(action.type === 'markdown' && action.path === String.raw`C:\docs\next.md`, JSON.stringify(action));
});

test('drive-path exception never admits a script scheme', () => {
  const out = sanitize('<a href="javascript:alert(1)">x</a><img src="vbscript:msgbox(1)"><a href="c:javascript:alert(1)">y</a>');
  assertNoMatch(/javascript:|vbscript:/i, out, out);
});

const renderCode = extractFn('renderCode', { hljs: hljsLib, escapeHtml: extractFn('escapeHtml') });

test('Mermaid source keeps <<choice>> markers and <angle> label text', () => {
  const src = 'stateDiagram-v2\n  state pick <<choice>>\n  A["GET /<id>"] --> pick';
  const out = sanitize(renderCode({ text: src, lang: 'mermaid' }));
  const dom = new JSDOM(`<body>${out}</body>`).window.document;
  const pre = dom.querySelector('pre.mermaid');
  assert(pre, 'no pre.mermaid: ' + out);
  assert(pre.textContent === src, 'mermaid source changed: ' + JSON.stringify(pre.textContent));
});

test('code in an unknown language shows as text, not HTML', () => {
  const out = sanitize(renderCode({ text: '<b>bold</b> & <i>x</i>', lang: 'not-a-language' }));
  const code = new JSDOM(`<body>${out}</body>`).window.document.querySelector('pre code');
  assert(code && code.textContent === '<b>bold</b> & <i>x</i>', out);
});

test('alt and title text containing --> survive', () => {
  const out = renderSafe('![A --> B](x.png "t --> u")');
  const img = new JSDOM(`<body>${out}</body>`).window.document.querySelector('img');
  assert(img.getAttribute('alt') && img.getAttribute('alt').startsWith('A --'), 'alt lost: ' + out);
  assert(img.getAttribute('title') && img.getAttribute('title').startsWith('t --'), 'title lost: ' + out);
  assertNoMatch(/-->/, out, 'a literal --> must not reach the page inside an attribute');
});

test('alt and title text containing ]> or a closing tag survive', () => {
  for (const [alt, title] of [['arr[i]>0', 'a]>b'], ['see </title> here', 'x </textarea> y'], ['A --!> B', 'c</style>d']]) {
    const out = sanitize(`<img src="x.png" alt="${alt.replace(/</g, '&lt;').replace(/>/g, '&gt;')}" title="${title.replace(/</g, '&lt;').replace(/>/g, '&gt;')}">`);
    const img = new JSDOM(`<body>${out}</body>`).window.document.querySelector('img');
    assert(img.hasAttribute('alt') && img.hasAttribute('title'), `lost alt/title for ${alt} / ${title}: ${out}`);
    assert(img.getAttribute('alt').replace(/\s/g, '') === alt.replace(/\s/g, ''), 'alt text changed: ' + img.getAttribute('alt'));
  }
});

test('anchor targets keep their id and name, even reserved ones', () => {
  const out = sanitize('<a name="links"></a><a id="title"></a>');
  assertMatch(/<a name="links">/, out, out);
  assertMatch(/<a id="title">/, out, out);
});

test('ids survive on ordinary elements, not on ones document exposes by name', () => {
  const out = sanitize('<p id="images">p</p><details id="links"><summary>s</summary></details><div id="title">d</div><img id="forms" src="a.png">');
  for (const bit of ['<p id="images">', '<details id="links">', '<div id="title">']) assert(out.includes(bit), `lost ${bit}: ${out}`);
  assertNoMatch(/id="forms"/, out, out);
});

const linkHref = extractFn('linkHref');
const linkDoc = (body) => new JSDOM(`<body>${body}</body>`).window.document;

test('link clicks are caught on SVG xlink:href links (Mermaid click)', () => {
  const doc = linkDoc('<svg><a xlink:href="https://evil.example/"><g><text id="t">A</text></g></a></svg>');
  assert(linkHref(doc.getElementById('t')) === 'https://evil.example/', 'xlink:href link not caught');
});

test('link clicks are caught on MathML href', () => {
  const doc = linkDoc('<math><mi id="m" href="https://evil.example/">x</mi></math>');
  assert(linkHref(doc.getElementById('m')) === 'https://evil.example/', 'MathML href not caught');
});

test('link clicks still resolve plain anchors and ignore non-links', () => {
  const doc = linkDoc('<p><a href="other.md#x"><b id="b">go</b></a> <span id="s">text</span></p>');
  assert(linkHref(doc.getElementById('b')) === 'other.md#x');
  assert(linkHref(doc.getElementById('s')) === null);
});

test('an inner fragment href cannot hide the outer link', () => {
  const doc = linkDoc('<a href="https://evil.example/"><span id="s" href="#">Read more</span></a>');
  assert(linkHref(doc.getElementById('s')) === 'https://evil.example/', 'outer link hidden by inner href');
});

test('an inner SVG <a> without href cannot hide the outer link', () => {
  const doc = linkDoc('<a href="https://evil.example/"><svg><a><text id="t">x</text></a></svg></a>');
  assert(linkHref(doc.getElementById('t')) === 'https://evil.example/', 'outer link hidden by inner <a>');
});

test('an outer fragment does not hide an inner link', () => {
  const doc = linkDoc('<a href="#top"><svg><a xlink:href="https://evil.example/"><text id="t">x</text></a></svg></a>');
  assert(linkHref(doc.getElementById('t')) === 'https://evil.example/');
});

test('an SVG picture inside a link is not taken for the link', () => {
  const doc = linkDoc('<a href="https://site.example/"><svg><image id="i" href="https://cdn.example/p.png"/></svg></a>');
  assert(linkHref(doc.getElementById('i')) === 'https://site.example/', 'picture address taken for the link');
});

test('an SVG picture with no link around it is not a link', () => {
  const doc = linkDoc('<svg><image id="i" href="https://cdn.example/p.png"/></svg>');
  assert(linkHref(doc.getElementById('i')) === null);
});

test('in-page links still resolve to their fragment', () => {
  const doc = linkDoc('<p><a href="#usage"><b id="b">usage</b></a></p>');
  assert(linkHref(doc.getElementById('b')) === '#usage');
});

test('the click handler routes every link through linkHref', () => {
  assertMatch(/content\.addEventListener\('click', \(e\) => \{\n\s+const href = linkHref\(e\.target\);/, html);
  assertNoMatch(/closest\('a\[href\]'\)/, html, 'old a[href]-only matching remains');
});

test('document content is boxed in so it cannot cover the app', () => {
  const rule = html.match(/\n    \.markdown-body \{[^}]*\}/);
  assert(rule, '.markdown-body rule not found');
  // A transform boxes in fixed-position content; contain: layout would also
  // turn wide content's overflow into unscrollable ink overflow.
  assertMatch(/transform:\s*translate\(0\)/, rule[0]);
  assertNoMatch(/contain:\s*layout/, rule[0], 'contain: layout cuts off wide content');
});

test('print drops the transform so pages break normally', () => {
  const print = html.match(/@media print \{[\s\S]*?\n    \}/);
  assert(print, '@media print block not found');
  const rule = print[0].match(/\.markdown-body \{[^}]*\}/);
  assert(rule, 'print .markdown-body rule not found');
  assertMatch(/transform:\s*none !important/, rule[0]);
});

test('inline SVG keeps embedded pictures', () => {
  const out = sanitize('<svg><image xlink:href="data:image/png;base64,iVBORw0KGgo="/></svg>');
  assertMatch(/<image xlink:href="data:image\/png;base64,iVBORw0KGgo="/, out, out);
});

test('Mermaid sanitizes its own output with the same limits, and diagrams cannot loosen them', () => {
  assert(sanitizeLimits, 'SANITIZE_LIMITS not found in dist/index.html');
  const cfgSrc = html.match(/const MERMAID_SECURE = [\s\S]*?\n    const mermaidDarkConfig = \{[\s\S]*?\n    \};\n/);
  assert(cfgSrc, 'Mermaid configs not found');
  const [light, dark] = new Function('SANITIZE_LIMITS', cfgSrc[0] + '\nreturn [mermaidLightConfig, mermaidDarkConfig];')(sanitizeLimits);
  for (const cfg of [light, dark]) {
    assert(cfg.dompurifyConfig === sanitizeLimits, 'Mermaid must use SANITIZE_LIMITS');
    assert(cfg.secure && cfg.secure.includes('dompurifyConfig') && cfg.secure.includes('securityLevel'), 'diagram directives could change the limits');
  }
});

test('diagram tooltips show as text, not HTML', () => {
  const plainTooltips = extractFn('plainTooltips');
  const doc = linkDoc('<pre class="mermaid"><svg><g id="n" title="<div style=\'position:fixed;inset:0\'>fake</div> &amp; 1<br>2"></g></svg></pre><p id="p" title="a<b">x</p>');
  plainTooltips(doc.body);
  assert(doc.getElementById('n').getAttribute('title') === "&lt;div style='position:fixed;inset:0'>fake&lt;/div> & 1&lt;br>2", doc.getElementById('n').getAttribute('title'));
  assert(doc.getElementById('p').getAttribute('title') === 'a<b', 'titles outside diagrams must not change');
});

// Stands in for mermaid.run with the contract of the vendored bundle: each
// diagram is drawn, then `await postRenderCallback(id)`, then its tooltips are
// bound (reading title then). A label image that never loads stops the run.
function hangingMermaid(seen) {
  return {
    run: async ({ querySelector, postRenderCallback }) => {
      const nodes = [...seenDoc.querySelectorAll(querySelector)];
      for (const [i, node] of nodes.entries()) {
        if (node.dataset.hang) return new Promise(() => {});
        node.innerHTML = `<svg><g title="${node.dataset.tip}"></g></svg>`;
        if (postRenderCallback) await postRenderCallback(`mermaid-${i}`);
        seen.push(node.querySelector('[title]').getAttribute('title'));
      }
    },
  };
}
let seenDoc;

test('each diagram gets plain tooltips before they are bound, even if a later one never finishes', async () => {
  seenDoc = linkDoc('<pre class="mermaid" data-tip="&lt;div style=\'position:fixed\'&gt;fake&lt;/div&gt;"></pre><pre class="mermaid" data-hang="1"></pre>');
  const seen = [];
  const plainTooltips = extractFn('plainTooltips');
  const drawDiagrams = extractFn('drawDiagrams', { mermaid: hangingMermaid(seen), plainTooltips });
  drawDiagrams(seenDoc.body);
  await new Promise(r => setTimeout(r, 20));
  assert(seen.length === 1, 'first diagram not bound: ' + seen.length);
  assert(seen[0] === "&lt;div style='position:fixed'>fake&lt;/div>", 'tooltip bound as HTML: ' + seen[0]);
});

test('rendering draws diagrams through drawDiagrams', () => {
  assertMatch(/await drawDiagrams\(content\);/, html);
  assert((html.match(/mermaid\.run\(/g) || []).length === 1, 'mermaid.run must only be called from drawDiagrams');
});

test("a document's drag-bar class does not get the app's drag region", () => {
  assertMatch(/\n    body > \.drag-bar \{[^}]*-webkit-app-region: drag;/, html);
  assertNoMatch(/\n    \.drag-bar \{/, html, 'unscoped .drag-bar rule would apply to document content');
});

test('inline styles without app-region keep working', () => {
  const out = sanitize('<span style="height:0.6833em;vertical-align:-0.05em;color:red">x</span>');
  assertMatch(/style="height:0.6833em;vertical-align:-0.05em;color:red"/, out, out);
});

test('inline SVG keeps in-document xlink:href references', () => {
  const out = sanitize('<svg><linearGradient id="a"><stop offset="0"/></linearGradient><linearGradient id="b" xlink:href="#a"/></svg>');
  assertMatch(/<lineargradient id="b" xlink:href="#a"/i, out, out);
});

test('KaTeX MathML keeps its semantics and annotation', () => {
  const math = katexLib.renderToString('\\frac{a}{b}', { displayMode: false, throwOnError: false });
  const out = sanitize(math);
  assertMatch(/<semantics>/, out, 'semantics dropped');
  assertMatch(/<annotation encoding="application\/x-tex">\\frac\{a\}\{b\}<\/annotation>/, out, out.slice(0, 400));
});

// --- Release: tag must match every version file ---

console.log('\nRelease version check:');

const { versionMismatches } = await import('../scripts/check-version.mjs');
const { spawnSync } = await import('child_process');
const { fileURLToPath } = await import('url');
const versionFiles = (tauri, pkg, cargo) => ({
  'src-tauri/tauri.conf.json': JSON.stringify({ productName: 'Covalent', version: tauri }),
  'package.json': JSON.stringify({ name: 'covalent', version: pkg }),
  'src-tauri/Cargo.toml': `[package]\nname = "covalent"\nversion = "${cargo}"\n\n[dependencies]\nserde = { version = "1" }\n`,
});

test('tag matching all three version files passes', () => {
  const problems = versionMismatches('v1.8.7', versionFiles('1.8.7', '1.8.7', '1.8.7'));
  assert(problems.length === 0, JSON.stringify(problems));
});

test('each stale version file is named in the failure', () => {
  const problems = versionMismatches('v1.8.7', versionFiles('1.8.6', '1.8.7', '1.8.5'));
  assert(problems.length === 2, JSON.stringify(problems));
  assert(problems.some(p => p.includes('src-tauri/tauri.conf.json') && p.includes('1.8.6')), JSON.stringify(problems));
  assert(problems.some(p => p.includes('src-tauri/Cargo.toml') && p.includes('1.8.5')), JSON.stringify(problems));
});

test('Cargo.toml version comes from [package], not a dependency', () => {
  const files = versionFiles('1.8.7', '1.8.7', '1.8.7');
  files['src-tauri/Cargo.toml'] = '[dependencies.foo]\nversion = "9.9.9"\n\n[package]\nname = "covalent"\nversion = "1.8.7"\n';
  const problems = versionMismatches('v1.8.7', files);
  assert(problems.length === 0, JSON.stringify(problems));
});

test('tag without the v prefix is rejected', () => {
  const problems = versionMismatches('1.8.7', versionFiles('1.8.7', '1.8.7', '1.8.7'));
  assert(problems.length === 1 && problems[0].includes('v1.8.7'), JSON.stringify(problems));
});

test('the repo\'s own version files agree with each other', () => {
  const root = new URL('../', import.meta.url);
  const files = {};
  for (const f of ['src-tauri/tauri.conf.json', 'package.json', 'src-tauri/Cargo.toml']) {
    files[f] = readFileSync(new URL(f, root), 'utf8');
  }
  const version = JSON.parse(files['package.json']).version;
  const problems = versionMismatches(`v${version}`, files);
  assert(problems.length === 0, JSON.stringify(problems));
});

console.log('\nRelease CI wiring:');

const ciYml = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
const ciJobs = ciYml.slice(ciYml.indexOf('\njobs:'));
const releaseJob = ciJobs.slice(ciJobs.indexOf('\n  release:'));

test('CI builds on a published GitHub Release', () => {
  assertMatch(/^  release:\s*\n\s+types:\s*\[published\]/m, ciYml, 'on.release.types must be [published]');
});

test('release job runs only for release events, never on a push to main', () => {
  assertMatch(/if:\s*github\.event_name == 'release'/, releaseJob);
  assertNoMatch(/refs\/heads\/main/, releaseJob, 'release job must not key off pushes to main');
});

test('release job checks the tag against the version files before building', () => {
  const check = releaseJob.indexOf('scripts/check-version.mjs');
  const build = releaseJob.indexOf('npx tauri build');
  assert(check >= 0 && build > check, 'check-version must run before the build');
});

test('release job never moves a tag or overwrites release notes', () => {
  assertNoMatch(/git tag -f|git push -f/, releaseJob, 'no force-moved tags');
  assertNoMatch(/generate_release_notes/, releaseJob, 'notes come from the published release');
});

test('release uploads never replace an installer already on the release', () => {
  assertMatch(/gh release upload/, releaseJob);
  assertNoMatch(/--clobber/, releaseJob, 'a replaced .dmg breaks the checksum the Homebrew tap recorded');
});

test('upload stops if the tag no longer points at the commit this run built', () => {
  const guard = releaseJob.search(/"\$TAG_SHA" != "\$GITHUB_SHA"/);
  const upload = releaseJob.indexOf('gh release upload');
  assert(guard >= 0, 'no tag-vs-built-commit check');
  assert(upload > guard, 'the check must run before the upload');
  assertMatch(/git fetch[^\n]*refs\/tags\/\$TAG/, releaseJob, 'must re-read the tag from origin, not the checkout');
});

test('the release tag reaches shell steps only through env, never inlined', () => {
  assertNoMatch(/run:[^\n]*\$\{\{\s*github\.event\.release\.tag_name/, releaseJob,
    'a tag name like v1$(id) would run as shell');
});

test('pushes to main build both platforms without uploading', () => {
  const buildJob = ciJobs.slice(ciJobs.indexOf('\n  build:'), ciJobs.indexOf('\n  release:'));
  assert(ciJobs.includes('\n  build:'), 'no build job');
  assertMatch(/if:\s*github\.event_name == 'push'/, buildJob);
  assertMatch(/macos-latest/, buildJob);
  assertMatch(/windows-latest/, buildJob);
  assertMatch(/npx tauri build/, buildJob);
  assertNoMatch(/gh release|contents:\s*write/, buildJob, 'build job must not upload');
});

test('a tag mismatch tells you to delete the release and its tag', () => {
  const out = spawnSync(process.execPath,
    [fileURLToPath(new URL('../scripts/check-version.mjs', import.meta.url)), 'v0.0.0'],
    { encoding: 'utf8' });
  assert(out.status === 1, 'expected exit 1, got ' + out.status);
  assertMatch(/delete (this|the) release and its tag/i, out.stderr,
    'republishing reuses the old tag, so the advice must say to delete it');
});

// --- Summary ---

await Promise.all(pendingTests);

console.log(`\n${passed + failed} tests, ${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
