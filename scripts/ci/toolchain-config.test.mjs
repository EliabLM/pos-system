// Toolchain guards (#16): one Node version everywhere, pinned actions, CI on
// main and Dependabot. No dependencies needed: runs with `node --test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const read = (path) => readFileSync(join(root, path), 'utf8');
const readJson = (path) => JSON.parse(read(path));
const nodeMajor = read('.nvmrc').trim();
const workflows = readdirSync(join(root, '.github/workflows')).map((file) => `.github/workflows/${file}`);

test('engines y @types/node siguen la versión mayor de .nvmrc', () => {
  for (const path of ['package.json', 'pos-system-client/package.json', 'pos-system-server/package.json']) {
    const manifest = readJson(path);
    assert.equal(manifest.engines?.node, `^${nodeMajor}.0.0`, `engines.node de ${path}`);
    const types = manifest.devDependencies?.['@types/node'];
    if (types) assert.match(types, new RegExp(`^\\^${nodeMajor}\\.`), `@types/node de ${path}`);
  }
});

test('nadie depende de Corepack: Node 25+ ya no lo incluye', () => {
  for (const path of [...workflows, 'pos-system-client/Dockerfile', 'pos-system-server/Dockerfile']) {
    assert.doesNotMatch(read(path), /^[^#\n]*corepack (enable|prepare)/m, path);
  }
});

test('las imágenes instalan la misma versión de pnpm que packageManager', () => {
  const pnpmVersion = readJson('package.json').packageManager.split('@')[1];
  for (const path of ['pos-system-client/Dockerfile', 'pos-system-server/Dockerfile']) {
    assert.ok(read(path).includes(`npm install --global pnpm@${pnpmVersion}`), path);
  }
});

test('client y server usan la misma versión de Prisma', () => {
  const versions = ['pos-system-client/package.json', 'pos-system-server/package.json'].flatMap((path) => {
    const manifest = readJson(path);
    const all = { ...manifest.dependencies, ...manifest.devDependencies };
    return [all.prisma, all['@prisma/client']];
  });
  assert.equal(new Set(versions).size, 1, `versiones distintas: ${versions.join(', ')}`);
});

test('las acciones de GitHub van fijadas por SHA', () => {
  for (const path of workflows) {
    for (const [, action] of read(path).matchAll(/^\s*(?:- )?uses:\s*(.+)$/gm)) {
      assert.match(action, /^[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/, `${path}: ${action}`);
    }
  }
});

test('el CI completo también corre en push a main', () => {
  assert.match(read('.github/workflows/pr-ci.yml'), /^ {2}push:\n {4}branches: \[main\]$/m);
});

test('Dependabot cubre el workspace raíz, el client y las acciones cada semana', () => {
  const config = read('.github/dependabot.yml');
  const entries = config.split(/^ {2}- package-ecosystem: /m).slice(1);
  const covered = entries.map((entry) => `${entry.split('\n')[0]} ${entry.match(/^ {4}directory: (\S+)/m)?.[1]}`);
  assert.deepEqual(covered.sort(), ['github-actions /', 'npm /', 'npm /pos-system-client']);
  for (const entry of entries) {
    assert.match(entry, /interval: weekly/);
    assert.match(entry, /update-types: \[minor, patch\]/);
  }
});

// Under QEMU, Node 26 corrupts the strings Prisma 6 passes to its wasm engine.
test('las imágenes arm64 se construyen en runners arm64, sin QEMU', () => {
  for (const [path, job] of [['.github/workflows/pr-ci.yml', 'docker-arm64'], ['.github/workflows/build-push.yml', 'images']]) {
    const body = read(path).split(`\n  ${job}:\n`)[1];
    assert.match(body, /^ {4}runs-on: ubuntu-24\.04-arm$/m, path);
    assert.doesNotMatch(read(path), /setup-qemu-action/, path);
  }
});

// Without its own workspace file, `pnpm update` inside the client (what
// Dependabot runs) climbs to the root workspace and skips the client lockfile.
test('el client es su propia raíz de pnpm', () => {
  assert.match(read('pos-system-client/pnpm-workspace.yaml'), /^packages:\n {2}- '\.'$/m);
});

const dependabotEntry = (directory) =>
  read('.github/dependabot.yml')
    .split(/^ {2}- package-ecosystem: /m)
    .find((entry) => entry.startsWith('npm') && entry.includes(`directory: ${directory}\n`));

// Each directory gets its own PR, so Dependabot would bump Prisma on one side only.
test('Dependabot no sube Prisma: se sube a mano en client y server', () => {
  for (const directory of ['/', '/pos-system-client']) {
    for (const name of ["'prisma'", "'@prisma/\\*'"]) {
      assert.match(
        dependabotEntry(directory),
        new RegExp(`dependency-name: ${name}\\n {8}update-types: \\[version-update:semver-major, version-update:semver-minor, version-update:semver-patch\\]`),
        `${name} en ${directory}`,
      );
    }
  }
});

test('Dependabot no propone versiones mayores de TypeScript', () => {
  for (const directory of ['/', '/pos-system-client']) {
    assert.match(
      dependabotEntry(directory),
      /dependency-name: 'typescript'\n {8}update-types: \[version-update:semver-major\]/,
      directory,
    );
  }
});

// #171: the drift between schema.prisma and the cash migrations (#168) reached main.
test('el CI de PR falla si schema.prisma no coincide con las migraciones', () => {
  const command = read('.github/workflows/pr-ci.yml').match(/prisma migrate diff(?:.*\\\n)*.*/)?.[0] ?? '';
  for (const flag of [
    '--from-migrations prisma/migrations',
    '--to-schema-datamodel prisma/schema.prisma',
    '--shadow-database-url',
    '--exit-code',
  ]) {
    assert.ok(command.includes(flag), `prisma migrate diff sin ${flag}`);
  }
});

// #201: eslint-plugin-react (inside eslint-config-expo) crashes on eslint 10
// while auto-detecting the React version. CI does not run `expo lint`.
test('la config de eslint de la app declara la versión de React', () => {
  assert.match(
    read('pos-system-app/eslint.config.js'),
    /settings:\s*\{\s*react:\s*\{\s*version:\s*require\('react\/package\.json'\)\.version/,
  );
});
