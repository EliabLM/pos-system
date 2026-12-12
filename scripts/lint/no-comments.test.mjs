import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const ruleUrl = new URL('./no-comments.mjs', import.meta.url).href;
const parserUrl = pathToFileURL(
  createRequire(join(root, 'packages/core/package.json')).resolve('@typescript-eslint/parser'),
).href;

const folders = [];
after(() => folders.forEach((folder) => rmSync(folder, { recursive: true, force: true })));

for (const [version, member] of [['9', 'pos-system-client'], ['10', 'packages/core']]) {
  const manifest = createRequire(join(root, member, 'package.json')).resolve('eslint/package.json');
  const bin = join(dirname(manifest), 'bin/eslint.js');

  function project(files = {}) {
    const folder = mkdtempSync(join(tmpdir(), 'no-comments-'));
    folders.push(folder);
    const write = (name, code) => writeFileSync(join(folder, name), code);
    write(
      'eslint.config.mjs',
      `import parser from '${parserUrl}';
       import { commentPolicy } from '${ruleUrl}';
       export default [commentPolicy({ parser })];`,
    );
    for (const [name, code] of Object.entries(files)) write(name, code);
    const eslint = (...args) =>
      spawnSync(process.execPath, [bin, '.', ...args], { cwd: folder, encoding: 'utf8' });
    const read = (name) => readFileSync(join(folder, name), 'utf8');
    return { eslint, write, read };
  }

  const problems = (name, code) => {
    const { stdout } = project({ [name]: code }).eslint('-f', 'json', '--no-inline-config');
    return JSON.parse(stdout).flatMap((file) => file.messages).length;
  };

  describe(`ESLint ${version}`, () => {
    test('el paquete usa la versión que se prueba', () => {
      assert.equal(JSON.parse(readFileSync(manifest, 'utf8')).version.split('.')[0], version);
    });

    for (const [title, name, code] of [
      ['de línea', 'a.ts', '// hola\nexport const a = 1;'],
      ['de bloque', 'a.ts', '/* hola */\nexport const a = 1;'],
      ['JSDoc', 'a.mts', '/** Suma. */\nexport const a = 1;'],
      ['en JSX', 'a.tsx', 'export const a = <p>{/* hola */}</p>;'],
      ['en .mjs', 'a.mjs', 'export const a = 1; // hola'],
      ['en .jsx', 'a.jsx', 'export const a = <p>{/* hola */}</p>;'],
      ['@ts-ignore', 'a.ts', '// @ts-ignore\nexport const a = 1;'],
      ['@type dentro de TypeScript', 'a.ts', '/** @type {string} */\nexport const a = 1;'],
      ['@type con prosa', 'a.mjs', '/** Nombre.\n * @type {string} */\nexport const a = 1;'],
    ]) {
      test(`rechaza un comentario ${title}`, () => {
        assert.equal(problems(name, code), 1);
      });
    }

    for (const [title, name, code] of [
      ['eslint-disable de una regla', 'a.ts', '/* eslint-disable no-console, @typescript-eslint/no-explicit-any */\nexport const a = 1;\n/* eslint-enable no-console */'],
      ['eslint-disable-next-line con motivo', 'a.ts', '// eslint-disable-next-line no-console -- arranque\nconsole.log(1);'],
      ['eslint-disable-line', 'a.ts', 'console.log(1); // eslint-disable-line no-console'],
      ['@ts-expect-error', 'a.ts', '// @ts-expect-error tipo equivocado\nexport const a: string = 1;'],
      ['/// <reference>', 'a.ts', '/// <reference types="node" />\nexport const a = 1;'],
      ['@type en JavaScript', 'a.mjs', "/** @type {import('jest').Config} */\nexport const a = {};"],
      ['#__PURE__', 'a.ts', 'export const a = /* #__PURE__ */ Object.freeze({});'],
      ['la línea #!', 'a.mjs', '#!/usr/bin/env node\nexport const a = 1;'],
      ['una cadena y una URL con //', 'a.ts', "export const a = 'https://posagil.com // hola';\nexport const b = `/* hola */ // ${a}`;\nexport const c = /\\/\\/x/;"],
      ['texto de JSX con //', 'a.tsx', 'export const a = <p>https://posagil.com // hola</p>;'],
    ]) {
      test(`deja pasar ${title}`, () => {
        assert.equal(problems(name, code), 0);
      });
    }

    for (const [title, code] of [
      ['un eslint-disable sin regla', '/* eslint-disable */'],
      ['un eslint-disable-next-line sin regla', '// eslint-disable-next-line'],
      ['un eslint-disable con solo el motivo', '/* eslint-disable -- no-console */'],
      ['esta regla desactivada por su nombre', '/* eslint-disable pos/no-comments */'],
      ['esta regla desactivada entre otras', '/* eslint-disable no-console, pos/no-comments */'],
      ['esta regla desactivada entre comillas', '/* eslint-disable "pos/no-comments" */'],
      ['esta regla apagada con configuración en el archivo', '/* eslint pos/no-comments: off */'],
      ['un eslint-disable con prosa en vez de regla', '// eslint-disable-next-line no-console porque sí'],
      ['una línea que solo parece eslint-disable', '// eslint-disable no-console'],
    ]) {
      test(`rechaza ${title}`, () => {
        assert.equal(problems('a.ts', `${code}\nexport const a = 1;`), 1);
      });
    }

    test('el mensaje dice qué hacer con el comentario', () => {
      const { stdout } = project({ 'a.ts': '// hola' }).eslint();
      for (const word of ['ADR', 'docs/adr/', 'issue', 'bórralo', 'pos/no-comments']) {
        assert.ok(stdout.includes(word), word);
      }
    });

    test('con la base: lo que ya existe pasa, uno más o un archivo nuevo falla, y borrar obliga a bajarla', () => {
      const { eslint, write, read } = project({ 'a.ts': '// uno\n// dos\nexport const a = 1;' });
      assert.equal(eslint('--suppress-rule', 'pos/no-comments').status, 0);
      assert.equal(eslint().status, 0);

      write('a.ts', '// uno\n// dos\n// tres\nexport const a = 1;');
      assert.equal(eslint().status, 1);

      write('a.ts', '// uno\n// dos\nexport const a = 1;');
      write('b.ts', '// nuevo\nexport const b = 1;');
      assert.equal(eslint().status, 1);

      write('b.ts', 'export const b = 1;');
      write('a.ts', '// uno\nexport const a = 1;');
      assert.notEqual(eslint().status, 0);

      assert.equal(eslint('--prune-suppressions').status, 0);
      assert.equal(eslint().status, 0);
      assert.deepEqual(JSON.parse(read('eslint-suppressions.json')), { 'a.ts': { 'pos/no-comments': { count: 1 } } });
    });
  });
}
