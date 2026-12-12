import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..', 'src', 'app');
const sources = readdirSync(root, { recursive: true })
  .filter((file) => file.endsWith('.tsx'))
  .map((file) => ({ file, code: readFileSync(join(root, file), 'utf8') }));

const english =
  /\b(status|name|date|actions?|price|quantity|type|description|items?|ranking|amount|customer|product|created|updated|tax id|select|row|all|columns?)\b/i;

const patterns = [
  /\bheader:\s*(['"])(?<text>.*?)\1/g,
  /\bheader:\s*\(\)\s*=>\s*<[^>]*>(?<text>[^<{]*)</g,
  /<(th|TableHead)(\s[^>]*)?(?<!\/)>(?<text>.*?)<\/\1>/gs,
  /\baria-label=(['"])(?<text>Select .*?)\1/g,
];

const titles = sources.flatMap(({ file, code }) =>
  patterns.flatMap((pattern) =>
    [...code.matchAll(pattern)].map((match) => ({
      file,
      text: match.groups.text.replace(/\{[^{}]*\}|<[^>]*>/g, ' ').trim(),
    })),
  ),
);

test('table titles and column menu entries are in Spanish', () => {
  assert.ok(titles.some(({ text }) => text === 'Última actualización'));
  assert.ok(titles.some(({ text }) => text === 'Vendedor'));
  const offenders = titles
    .filter(({ text }) => english.test(text))
    .map(({ file, text }) => `${file}: ${text}`);
  assert.deepEqual(offenders, []);
});
