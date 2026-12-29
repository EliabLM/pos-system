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

test('no hay actualizaciones de versión de Dependabot', () => {
  for (const path of ['.github/dependabot.yml', '.github/dependabot.yaml']) {
    assert.ok(!existsSync(join(root, path)), path);
  }
  for (const path of workflows) assert.doesNotMatch(read(path), /dependabot/i, path);
});

test('las imágenes arm64 se construyen en runners arm64, sin QEMU', () => {
  for (const [path, job] of [['.github/workflows/pr-ci.yml', 'docker-arm64'], ['.github/workflows/build-push.yml', 'images']]) {
    const body = read(path).split(`\n  ${job}:\n`)[1];
    assert.match(body, /^ {4}runs-on: ubuntu-24\.04-arm$/m, path);
    assert.doesNotMatch(read(path), /setup-qemu-action/, path);
  }
});

test('el client es miembro del workspace y no tiene lockfile ni workspace propios', () => {
  assert.match(read('pnpm-workspace.yaml'), /^ {2}- 'pos-system-client'$/m);
  for (const path of ['pos-system-client/pnpm-lock.yaml', 'pos-system-client/pnpm-workspace.yaml']) {
    assert.ok(!existsSync(join(root, path)), path);
  }
});

test('los overrides viven en la raíz y no se pierde ninguno', () => {
  assert.deepEqual(readJson('package.json').pnpm?.overrides, {
    effect: '^3.20.0',
    'next>postcss': '^8.5.33',
    'deepmerge-ts': '^8.0.2',
    'exceljs>uuid': '^11.1.1',
    'exceljs>unzipper': '0.12.5',
    'archiver-utils>glob': '14.0.6',
    '@expo/fingerprint>minimatch': '11.0.10',
    'test-exclude@6': '7.0.2',
    'test-exclude>glob': '14.0.6',
    'test-exclude>minimatch': '11.0.10',
    '@jest/reporters>glob': '14.0.6',
    'jest-config>glob': '14.0.6',
    'jest-runtime>glob': '14.0.6',
    'cross-spawn@<7.1.1': '7.1.2',
    mysql2: '3.25.0',
    parse5: '8.1.1',
    'css-select': '7.0.0',
  });
  assert.equal(readJson('pos-system-client/package.json').pnpm, undefined);
});

test('la raíz fija los mismos @types/react que el client', () => {
  const types = (path) => readJson(path).devDependencies?.['@types/react'];
  assert.equal(types('package.json'), types('pos-system-client/package.json'));
});

test('las imágenes del server no instalan los peers opcionales', () => {
  const installs = read('pos-system-server/Dockerfile').match(/^RUN pnpm install .*$/gm) ?? [];
  assert.equal(installs.length, 2);
  for (const install of installs) assert.match(install, / --no-optional /, install);
});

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

test('el CI de PR revisa los tipos, el lint y las pruebas de la app', () => {
  const checks = read('.github/workflows/pr-ci.yml').split('\n  checks:\n')[1].split('\n  e2e:\n')[0];
  for (const command of ['typecheck', 'lint', 'test']) {
    assert.match(checks, new RegExp(`^ +pnpm --filter pos-system-app ${command}$`, 'm'));
  }
  assert.equal(readJson('pos-system-app/package.json').scripts.typecheck, 'tsc --noEmit');
  assert.equal(readJson('pos-system-app/package.json').scripts.test, 'vitest run && jest');
});

test('la config de eslint de la app declara la versión de React', () => {
  assert.match(
    read('pos-system-app/eslint.config.js'),
    /settings:\s*\{\s*react:\s*\{\s*version:\s*require\('react\/package\.json'\)\.version/,
  );
});

test('el check obligatorio de PR depende de todos los demás trabajos', () => {
  const jobs = read('.github/workflows/pr-ci.yml').split('\njobs:\n')[1];
  const names = [...jobs.matchAll(/^ {2}([\w-]+):$/gm)].map(([, name]) => name);
  const gate = jobs.split('\n  pos-p0:\n')[1];
  assert.match(gate, /^ {4}name: POS lint, build, server y P0 \(PostgreSQL 17\)$/m);
  assert.match(gate, /^ {4}if: \$\{\{ always\(\) \}\}$/m);
  const needs = gate.match(/^ {4}needs: \[(.+)\]$/m)?.[1].split(', ') ?? [];
  assert.deepEqual([...needs].sort(), names.filter((name) => name !== 'pos-p0').sort());
  for (const job of needs) assert.ok(gate.includes(`needs.${job}.result`), `no se comprueba ${job}`);
});
