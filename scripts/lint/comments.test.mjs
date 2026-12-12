import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./comments.mjs', import.meta.url));
const folders = [];
after(() => folders.forEach((folder) => rmSync(folder, { recursive: true, force: true })));

const base = (counts) =>
  JSON.stringify(
    Object.fromEntries(Object.entries(counts).map(([file, count]) => [file, { 'pos/no-comments': { count } }])),
  );

function repository(files) {
  const folder = mkdtempSync(join(tmpdir(), 'comments-'));
  folders.push(folder);
  const git = (...args) => execFileSync('git', args, { cwd: folder, stdio: 'pipe' });
  const write = (name, content) => {
    mkdirSync(dirname(join(folder, name)), { recursive: true });
    writeFileSync(join(folder, name), content);
  };
  const commit = () => {
    git('add', '-A');
    git('-c', 'user.name=ci', '-c', 'user.email=ci@example.com', 'commit', '-qm', 'cambio', '--allow-empty');
  };
  git('init', '-qb', 'main');
  for (const [name, content] of Object.entries(files)) write(name, content);
  commit();
  git('switch', '-qc', 'rama');
  const run = (...args) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [script, ...args], {
      cwd: folder,
      encoding: 'utf8',
    });
    return { status, output: stdout + stderr };
  };
  const check = (ref = 'main') => run('check', '--base', ref);
  const verify = (...paths) => run('verify', '--base', 'main', ...paths);
  return { run, verify, check, commit, write, remove: (name) => rmSync(join(folder, name)) };
}

const withBase = () =>
  repository({
    'scripts/lint/no-comments.mjs': 'export {};',
    'eslint-suppressions.json': base({ 'scripts/a.mjs': 1 }),
    'scripts/a.mjs': '// viejo\nexport {};',
    'packages/core/eslint-suppressions.json': base({ 'src/b.ts': 2 }),
    'packages/core/src/b.ts': '// uno\n// dos\nexport {};',
    'packages/dto-types/src/index.ts': '// Generado\nexport {};',
    'packages/core/src/generated/prisma/client.ts': '/* eslint-disable */\nexport {};',
  });

const fails = ({ status, output }, pattern) => {
  assert.equal(status, 1, output);
  assert.match(output, pattern);
};

test('pasa sin cambios y no cuenta el código generado', () => {
  const { status, output } = withBase().check();
  assert.equal(status, 0, output);
  assert.match(output, /3 comentarios/);
});

test('pasa si se borra un comentario y baja la base', () => {
  const { check, write } = withBase();
  write('packages/core/src/b.ts', '// uno\nexport {};');
  write('packages/core/eslint-suppressions.json', base({ 'src/b.ts': 1 }));
  assert.equal(check().status, 0);
});

test('falla si se borra un comentario o un archivo sin bajar la base', () => {
  const edited = withBase();
  edited.write('packages/core/src/b.ts', '// uno\nexport {};');
  fails(edited.check(), /packages\/core\/src\/b\.ts.*lint:comments:prune/);

  const removed = withBase();
  removed.remove('packages/core/src/b.ts');
  fails(removed.check(), /packages\/core\/src\/b\.ts.*lint:comments:prune/);
});

test('falla con un comentario nuevo y dice dónde está', () => {
  const { check, write } = withBase();
  write('pos-system-app/src/nuevo.tsx', 'export const a = <p>{/* hola */}</p>;');
  fails(check(), /pos-system-app\/src\/nuevo\.tsx:1.*ADR/s);
});

test('falla si la base sube, aunque coincida con el código', () => {
  const { check, commit, write } = withBase();
  write('packages/core/src/c.ts', '// tres\nexport {};');
  write('packages/core/eslint-suppressions.json', base({ 'src/b.ts': 2, 'src/c.ts': 1 }));
  commit();
  fails(check(), /sube de 3 a 4/);
});

test('falla si la base sube en un paquete que ya no tenía base', () => {
  const { check, write } = withBase();
  write('pos-system-server/src/c.ts', '// tres\nexport {};');
  write('pos-system-server/eslint-suppressions.json', base({ 'src/c.ts': 1 }));
  fails(check(), /sube de 3 a 4/);
});

for (const directive of [
  '/* eslint-disable */',
  '/* eslint-disable pos/no-comments */',
  '/* eslint pos/no-comments: off */',
]) {
  test(`falla con ${directive}`, () => {
    const { check, write } = withBase();
    write('pos-system-client/src/c.ts', `${directive}\nexport {};`);
    fails(check(), /pos-system-client\/src\/c\.ts:1/);
  });
}

test('falla si un archivo no se puede analizar', () => {
  const { check, write } = withBase();
  write('scripts/roto.mjs', 'export const = ;');
  fails(check(), /scripts\/roto\.mjs:1/);
});

test('falla si no encuentra el commit con el que comparar', () => {
  fails(withBase().check('no-existe'), /no-existe/);
});

test('la primera base pasa: en main todavía no existe la regla', () => {
  const { check, write } = repository({ 'scripts/a.mjs': '// viejo\nexport {};' });
  write('scripts/lint/no-comments.mjs', 'export {};');
  write('eslint-suppressions.json', base({ 'scripts/a.mjs': 1 }));
  const { status, output } = check();
  assert.equal(status, 0, output);
});

test('inventory lista los comentarios de una carpeta y las líneas que se irían', () => {
  const { run, write } = withBase();
  write('pos-system-client/src/[id]/a.tsx', '/**\n * Hola\n */\nexport const a = (\n  <p>\n    {/* dos */}\n  </p>\n); // tres');
  const { status, output } = run('inventory', 'pos-system-client/src/[id]');
  assert.equal(status, 0, output);
  assert.match(output, /^ {2}1: \/\*\*\n {4}\* Hola\n/m);
  assert.match(output, /Total: 3 comentarios en 1 archivos; se irían 4 líneas completas/);
});

test('inventory sin carpeta toma todo el repo y no cuenta el código generado', () => {
  const { status, output } = withBase().run('inventory', '--summary');
  assert.equal(status, 0, output);
  assert.match(output, /Total: 3 comentarios en 2 archivos/);
  assert.doesNotMatch(output, /uno|generated|dto-types/);
});

test('inventory falla si la carpeta no existe', () => {
  fails(withBase().run('inventory', 'no-existe'), /No existe no-existe/);
});

test('verify pasa si solo se quitan comentarios, se agrega un ADR y baja la base', () => {
  const { commit, verify, write } = withBase();
  write('packages/core/src/b.ts', 'export {};');
  write('packages/core/eslint-suppressions.json', '{}');
  commit();
  write('docs/adr/0001-uno.md', '# Uno');
  const { status, output } = verify();
  assert.equal(status, 0, output);
  assert.match(output, /idéntico en 1 archivos.*2 líneas menos/);
});

for (const [title, file, content, expected] of [
  ['cambia una línea de código', 'packages/core/src/b.ts', 'export const b = 1;', /b\.ts: cambia el código/],
  ['aparece un archivo de código', 'packages/core/src/c.ts', 'export {};', /c\.ts: la limpieza no crea/],
  ['cambia el código generado', 'packages/dto-types/src/index.ts', 'export {};', /no toca este archivo/],
  ['cambia una migración', 'pos-system-server/prisma/migrations/1/migration.sql', 'SELECT 1;', /no toca este archivo/],
]) {
  test(`verify falla si ${title}`, () => {
    const { verify, write } = withBase();
    write(file, content);
    fails(verify(), expected);
  });
}

test('verify falla si se borra un archivo de código, y solo mira las rutas que se le dan', () => {
  const { remove, verify, write } = withBase();
  write('packages/core/src/b.ts', 'export {};');
  remove('scripts/a.mjs');
  fails(verify(), /scripts\/a\.mjs: la limpieza no crea, borra/);
  assert.equal(verify('packages/core').status, 0);
});

test('verify falla si no hay nada que comprobar', () => {
  fails(withBase().verify(), /Ningún archivo de código cambió/);
});

test('el CI corre las pruebas de la regla, el lint de la raíz y la comparación con main', () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const checks = read('.github/workflows/pr-ci.yml').split('\n  checks:\n')[1].split('\n  e2e:\n')[0];
  for (const command of [
    'node --test scripts/lint/*.test.mjs',
    'pnpm lint',
    'pnpm lint:comments --base "$base"',
  ]) {
    assert.ok(checks.includes(`\n          ${command}\n`), command);
  }
});
