import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..', 'src');
const sources = readdirSync(root, { recursive: true })
  .filter((file) => file.endsWith('.tsx') && file !== join('components', 'ui', 'table.tsx'))
  .map((file) => ({ file, code: readFileSync(join(root, file), 'utf8') }));
const tables = sources.filter(({ code }) => /<Table[\s>]/.test(code));

const skeletonOutsideTables = [
  'app/dashboard/purchases/features/purchase-detail-dialog.tsx',
  'app/dashboard/purchases/features/receive-purchase-dialog.tsx',
  'app/dashboard/reports/customers/retention/page.tsx',
  'app/dashboard/reports/customers/segments/page.tsx',
  'app/dashboard/reports/customers/top/page.tsx',
  'app/dashboard/reports/financial/profitability/page.tsx',
  'app/dashboard/reports/sales/by-category/page.tsx',
  'app/dashboard/reports/sales/by-payment/page.tsx',
  'app/dashboard/reports/sales/by-product/page.tsx',
  'app/dashboard/reports/sales/by-seller/page.tsx',
  'app/dashboard/sales/features/sale-detail-dialog.tsx',
];

const filesMatching = (list, pattern) =>
  list.filter(({ code }) => pattern.test(code)).map(({ file }) => file);

test('every table is the shared one', () => {
  assert.ok(tables.length > 20);
  assert.deepEqual(filesMatching(sources, /<table[\s>]/), []);
});

test('every table says when it loads and when it refreshes', () => {
  const offenders = tables.flatMap(({ file, code }) =>
    [...code.matchAll(/<Table(?=[\s>])[^>]*>/g)]
      .filter(([tag]) => !/\sloading\b/.test(tag) || !/\srefreshing\b/.test(tag))
      .map(() => file),
  );
  assert.deepEqual(offenders, []);
});

test('a table file has no loading indicator of its own', () => {
  assert.deepEqual(filesMatching(tables, /animate-spin|Loader2|>\s*Cargando|Cargando [a-z]+\.\.\./), []);
  assert.deepEqual(
    filesMatching(tables, /ui\/skeleton/).filter((file) => !skeletonOutsideTables.includes(file)),
    [],
  );
});
