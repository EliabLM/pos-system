import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { codeDifference } from './same-code.mjs';

describe('el código es idéntico si solo se quitan comentarios', () => {
  for (const [title, file, before, after] of [
    ['de línea y de bloque', 'a.ts', '// uno\nexport const a = 1; // dos\n/* tres */', 'export const a = 1;\n'],
    ['JSDoc', 'a.ts', 'export interface A {\n  /** El nombre. */\n  name: string;\n}', 'export interface A {\n  name: string;\n}'],
    ['JSDoc en JavaScript', 'a.mjs', '/** @param {string} a */\nexport const f = (a) => a;', 'export const f = (a) => a;'],
    ['dentro de una llamada', 'a.ts', 'f(\n  // uno\n  1,\n);', 'f(\n  1,\n);'],
    ['en JSX', 'a.tsx', 'export const a = (\n  <p>\n    {/* hola */}\n    <b>x</b>\n  </p>\n);', 'export const a = (\n  <p>\n    <b>x</b>\n  </p>\n);'],
    ['en un .d.ts', 'a.d.ts', '/** uno */\ndeclare const a: string;', 'declare const a: string;'],
    ['dentro de una función vacía', 'a.ts', 'try {\n  f();\n} catch {\n  // nada\n}', 'try {\n  f();\n} catch {}'],
  ]) {
    test(title, () => assert.equal(codeDifference(file, before, after), null));
  }
});

describe('el código cambia', () => {
  for (const [title, file, before, after, expected] of [
    ['si cambia una línea', 'a.ts', '// uno\nexport const a = 1;', 'export const a = 2;', /compilado/],
    ['si se borra una línea de código', 'a.ts', '// uno\nf();\ng();', 'g();', /compilado/],
    ['si un comentario de varias líneas cortaba un return', 'a.ts', 'const f = () => {\n  return /*\n*/ 1;\n};', 'const f = () => {\n  return 1;\n};', /compilado/],
    ['si cambia un texto que parece comentario', 'a.ts', "export const a = 'x // hola';", "export const a = 'x ';", /compilado/],
    ['si cambia un tipo', 'a.ts', '// uno\nexport type A = string;', 'export type A = number;', /tipos/],
    ['si cambia un .d.ts', 'a.d.ts', 'declare const a: string;', 'declare const a: number;', /tipos/],
    ['si cambia readonly', 'a.ts', 'interface A { readonly a: 1 }', 'interface A { a: 1 }', /tipos/],
    ['si se junta un texto de JSX', 'a.tsx', 'export const a = (\n  <p>\n    uno\n    {/* x */}\n    dos\n  </p>\n);', 'export const a = (\n  <p>\n    uno\n    dos\n  </p>\n);', /compilado/],
    ['si se borra una directiva', 'a.ts', '// eslint-disable-next-line no-console\nf();', 'f();', /directiva/],
    ['si se borra la línea #!', 'a.mjs', '#!/usr/bin/env node\nf();', 'f();', /compilado|directiva/],
    ['si se borra "use client"', 'a.tsx', "'use client';\n// uno\nf();", 'f();', /compilado/],
  ]) {
    test(title, () => assert.match(codeDifference(file, before, after) ?? 'idéntico', expected));
  }

  test('si el archivo no se puede analizar', () => {
    assert.throws(() => codeDifference('a.ts', 'f();', 'f(;'), /a\.ts/);
  });
});
