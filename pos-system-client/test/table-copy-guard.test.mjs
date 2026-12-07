// Table titles and the "Columnas" menu entries must be in Spanish (#220).
// The menus print each column's `header`, so checking the headers covers both.
// "Email", "Stock" and "Total" are current Spanish usage and stay out of the list.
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
  // header: 'Status'
  /\bheader:\s*(['"])(?<text>.*?)\1/g,
  // header: () => <div>Status</div>
  /\bheader:\s*\(\)\s*=>\s*<[^>]*>(?<text>[^<{]*)</g,
  // <th>Status</th> and <TableHead>Status</TableHead>
  /<(th|TableHead)(\s[^>]*)?(?<!\/)>(?<text>.*?)<\/\1>/gs,
  // Accessible name of the row selection checkboxes.
  /\baria-label=(['"])(?<text>Select .*?)\1/g,
];

const titles = sources.flatMap(({ file, code }) =>
  patterns.flatMap((pattern) =>
    [...code.matchAll(pattern)].map((match) => ({
      file,
      // Keep only the literal copy, not JSX expressions or nested tags.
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
