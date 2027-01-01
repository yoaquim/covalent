// Fails a release build whose tag doesn't match the version in every file
// that carries it, so a "v1.8.7" release can't ship an app calling itself 1.8.6.
// Run: node scripts/check-version.mjs v1.8.7

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';

const VERSION_FILES = ['src-tauri/tauri.conf.json', 'package.json', 'src-tauri/Cargo.toml'];

function cargoPackageVersion(toml) {
  const pkg = toml.match(/^\[package\]\s*$([\s\S]*?)(?=^\[|(?![\s\S]))/m);
  const version = pkg && pkg[1].match(/^version\s*=\s*"([^"]+)"/m);
  return version ? version[1] : null;
}

function readVersion(file, text) {
  return file.endsWith('.toml') ? cargoPackageVersion(text) : JSON.parse(text).version;
}

export function versionMismatches(tag, files) {
  const version = JSON.parse(files['package.json']).version;
  if (!tag.startsWith('v')) {
    return [`tag "${tag}" must be "v" + the version, e.g. v${version}`];
  }
  const wanted = tag.slice(1);
  return VERSION_FILES
    .map(file => [file, readVersion(file, files[file])])
    .filter(([, found]) => found !== wanted)
    .map(([file, found]) => `${file} has version ${found}, but the release tag is ${tag}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const tag = process.argv[2];
  if (!tag) {
    console.error('usage: node scripts/check-version.mjs <tag>');
    process.exit(2);
  }
  const root = new URL('../', import.meta.url);
  const files = Object.fromEntries(
    VERSION_FILES.map(f => [f, readFileSync(new URL(f, root), 'utf8')])
  );
  const problems = versionMismatches(tag, files);
  for (const p of problems) console.error(`::error::${p}`);
  if (problems.length) {
    console.error('Delete this release and its tag (republishing reuses the old tag), bump all three files, merge, then publish a new release from main.');
    process.exit(1);
  }
  console.log(`${tag} matches ${VERSION_FILES.join(', ')}`);
}
