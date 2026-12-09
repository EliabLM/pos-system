// Decides whether the APK of the app has to be built (#290). A path filter is not
// enough: one lockfile serves the whole monorepo (#240), so a bump of the web
// would rebuild the app. This follows the app's own dependencies in it.
//
// Usage: node scripts/ci/app-apk-changes.mjs <base-commit>
// Prints `build=true|false`. No dependencies: it runs before `pnpm install`.
import { execFileSync } from 'node:child_process';
import { posix } from 'node:path';
import { pathToFileURL } from 'node:url';

const APP = 'pos-system-app';
// Outside the app and its packages, what also changes the binary.
const BUILD_FILES = ['.nvmrc', '.github/workflows/app-apk.yml'];

const unquote = (text) => text.replace(/^'(.*)'$/, '$1');

/** Entries of a top level section of pnpm-lock.yaml, by name. */
function section(lock, name) {
  const body = lock.split(`\n${name}:\n`)[1]?.split(/\n(?=\S)/)[0] ?? '';
  const entries = new Map();
  for (const block of body.split(/\n(?= {2}\S)/)) {
    const header = block.match(/^\n* {2}(\S.*?):(?: \{\})?$/m);
    if (header) entries.set(unquote(header[1]), block.trim());
  }
  return entries;
}

/** Peers a package can do without: here, what the web and the server bring along. */
function optionalPeers(manifest) {
  const meta = manifest.split('\n    peerDependenciesMeta:\n')[1]?.split(/\n {4}(?=\S)/)[0] ?? '';
  return new Set([...meta.matchAll(/^ {6}(\S+):\n {8}optional: true$/gm)].map(([, name]) => unquote(name)));
}

// `1.7.30(next@15.5.29(react@19.3.0))` → `1.7.30`: the peers are visited on their own.
const withoutPeers = (key) => key.split('(')[0];

/** Workspace folders the app is made of, and a text that changes with its dependencies. */
export function appDependencies(lock) {
  const importers = section(lock, 'importers');
  const packages = section(lock, 'packages');
  const snapshots = section(lock, 'snapshots');
  const dirs = new Set();
  const seen = new Set();
  const lines = new Set();

  function visit(name, version) {
    // An alias (`string-width-cjs: string-width@4.2.3`) carries its own name.
    const key = snapshots.has(`${name}@${version}`) ? `${name}@${version}` : version;
    if (seen.has(key) || !snapshots.has(key)) return;
    seen.add(key);
    const id = withoutPeers(key);
    const manifest = packages.get(id) ?? '';
    lines.add(`${id} ${manifest.match(/resolution: .*/)?.[0] ?? ''}`);
    const optional = optionalPeers(manifest);
    for (const [, dependency, resolved] of snapshots.get(key).matchAll(/^ {6}(\S+): (.+)$/gm)) {
      if (!optional.has(unquote(dependency))) visit(unquote(dependency), unquote(resolved));
    }
  }

  function walk(dir) {
    if (dirs.has(dir)) return;
    dirs.add(dir);
    const block = importers.get(dir) ?? '';
    for (const [, name, version] of block.matchAll(/^ {6}(\S+):\n {8}specifier: .*\n {8}version: (.+)$/gm)) {
      if (version.startsWith('link:')) walk(posix.join(dir, version.slice('link:'.length)));
      else visit(unquote(name), unquote(version));
    }
  }

  walk(APP);
  return { dirs, fingerprint: [...lines].sort().join('\n') };
}

/** `files` changed between the lockfiles `before` and `after`. */
export function needsApk({ files, before, after }) {
  const { dirs, fingerprint } = appDependencies(after);
  const touchesApp = files.some(
    (file) =>
      BUILD_FILES.includes(file) || (!file.endsWith('.md') && [...dirs].some((dir) => file.startsWith(`${dir}/`))),
  );
  return touchesApp || (files.includes('pnpm-lock.yaml') && appDependencies(before).fingerprint !== fingerprint);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const base = process.argv[2];
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const build = needsApk({
    files: git('diff', '--name-only', '--no-renames', base, 'HEAD').split('\n').filter(Boolean),
    before: git('show', `${base}:pnpm-lock.yaml`),
    after: git('show', 'HEAD:pnpm-lock.yaml'),
  });
  console.log(`build=${build}`);
}
