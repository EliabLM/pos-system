// Toolchain guards (#16): one Node version everywhere, pinned actions and CI on
// main. No dependencies needed: runs with `node --test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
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

// #239: exact version, because npm's `latest` tag of `prisma` is the 8 RC.
test('client y server usan la misma versión exacta de Prisma', () => {
  const versions = ['pos-system-client/package.json', 'pos-system-server/package.json'].flatMap((path) => {
    const manifest = readJson(path);
    const all = { ...manifest.dependencies, ...manifest.devDependencies };
    return Object.entries(all).filter(([name]) => name === 'prisma' || name.startsWith('@prisma/')).map(([, v]) => v);
  });
  assert.deepEqual([...new Set(versions)], ['7.10.1']);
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

// #214: dependencies are reviewed by hand when a large spec closes
// (docs/maintenance/dependencias.md), so nothing opens version bump PRs.
test('no hay actualizaciones de versión de Dependabot', () => {
  for (const path of ['.github/dependabot.yml', '.github/dependabot.yaml']) {
    assert.ok(!existsSync(join(root, path)), path);
  }
  for (const path of workflows) assert.doesNotMatch(read(path), /dependabot/i, path);
});

// Native arm64, the hardware of production (under QEMU the build has broken before).
test('las imágenes arm64 se construyen en runners arm64, sin QEMU', () => {
  for (const [path, job] of [['.github/workflows/pr-ci.yml', 'docker-arm64'], ['.github/workflows/build-push.yml', 'images']]) {
    const body = read(path).split(`\n  ${job}:\n`)[1];
    assert.match(body, /^ {4}runs-on: ubuntu-24\.04-arm$/m, path);
    assert.doesNotMatch(read(path), /setup-qemu-action/, path);
  }
});

// Without its own workspace file, `pnpm update` inside the client climbs to the
// root workspace and skips the client lockfile.
test('el client es su propia raíz de pnpm', () => {
  assert.match(read('pos-system-client/pnpm-workspace.yaml'), /^packages:\n {2}- '\.'$/m);
});

// #171: the drift between schema.prisma and the cash migrations (#168) reached main.
test('el CI de PR falla si schema.prisma no coincide con las migraciones', () => {
  const command = read('.github/workflows/pr-ci.yml').match(/prisma migrate diff(?:.*\\\n)*.*/)?.[0] ?? '';
  for (const flag of [
    '--from-migrations prisma/migrations',
    '--to-schema prisma/schema.prisma',
    '--exit-code',
  ]) {
    assert.ok(command.includes(flag), `prisma migrate diff sin ${flag}`);
  }
  assert.match(read('.github/workflows/pr-ci.yml'), /SHADOW_DATABASE_URL=.*prisma migrate diff/);
});

test('el CI de PR migra un PostgreSQL limpio con la imagen del migrador', () => {
  assert.match(read('.github/workflows/pr-ci.yml'), /docker run --rm [^\n]*pos-system-server:migrate-pr\n/);
});

// #201: eslint-plugin-react (inside eslint-config-expo) crashes on eslint 10
// while auto-detecting the React version. CI does not run `expo lint`.
test('la config de eslint de la app declara la versión de React', () => {
  assert.match(
    read('pos-system-app/eslint.config.js'),
    /settings:\s*\{\s*react:\s*\{\s*version:\s*require\('react\/package\.json'\)\.version/,
  );
});
