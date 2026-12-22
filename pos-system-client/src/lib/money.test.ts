import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { formatCOP } from './money';

const NBSP = ' ';

test('los montos salen con puntos de miles y sin decimales', () => {
  assert.equal(formatCOP(2500), `$${NBSP}2.500`);
  assert.equal(formatCOP(1250), `$${NBSP}1.250`);
  assert.equal(formatCOP(1234567), `$${NBSP}1.234.567`);
  assert.equal(formatCOP(0), `$${NBSP}0`);
});

test('un monto vacío o no numérico sale como cero', () => {
  assert.equal(formatCOP(null), `$${NBSP}0`);
  assert.equal(formatCOP(undefined), `$${NBSP}0`);
  assert.equal(formatCOP('3400'), `$${NBSP}3.400`);
  assert.equal(formatCOP('abc'), `$${NBSP}0`);
});

test('el formato no depende del idioma del navegador', () => {
  const script =
    "import('./src/lib/money.ts').then(m=>console.log(m.formatCOP(2500)+'|'+m.formatCOP(1250)+'|'+(2500).toLocaleString()))";
  for (const locale of ['en_US.UTF-8', 'de_DE.UTF-8', 'en-US']) {
    const out = execFileSync(
      process.execPath,
      ['--import', 'tsx', '-e', script],
      { env: { ...process.env, LC_ALL: locale, LANG: locale, LANGUAGE: locale }, encoding: 'utf8' }
    ).trim();
    const [a, b] = out.split('|');
    assert.equal(a, `$${NBSP}2.500`, locale);
    assert.equal(b, `$${NBSP}1.250`, locale);
  }
});

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

test('ningún componente formatea con toLocaleString sin idioma', () => {
  const offenders = sources('src')
    .filter((file) => file !== 'src/components/ui/chart.tsx')
    .filter((file) => /toLocaleString\(\s*\)/.test(readFileSync(file, 'utf8')));
  assert.deepEqual(offenders, []);
});

test('la tarjeta de Categorías no tiene texto en inglés', () => {
  const source = readFileSync('src/app/dashboard/categories/features/categories-list.tsx', 'utf8');
  assert.ok(!source.includes('Last 3 months'));
});
