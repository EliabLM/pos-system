import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const client = join(import.meta.dirname, '..');
const outdir = join(client, 'node_modules', '.cache', 'report-export-test');

const reports = [
  ['sales/by-seller', 'useSalesBySeller'],
  ['sales/by-product', 'useSalesByProduct'],
  ['sales/by-category', 'useSalesByCategory'],
  ['sales/by-payment', 'useSalesByPayment'],
  ['financial/profitability', 'useProfitabilityReport'],
  ['customers/segments', 'useCustomerSegments'],
  ['customers/top', 'useTopCustomers'],
  ['customers/retention', 'useCustomerActivitySegments'],
];

const query = (name) => `export const ${name} = () => globalThis.__reportQuery('${name}');`;
const mocks = {
  '@/hooks/useSalesReports': ['useSalesBySeller', 'useSalesByProduct', 'useSalesByCategory', 'useSalesByPayment'].map(query).join('\n'),
  '@/hooks/useFinancialReports': query('useProfitabilityReport'),
  '@/hooks/useCustomerReports': ['useCustomerSummary', 'useTopCustomers', 'useCustomerSegments', 'useCustomerRetention', 'useCohortAnalysis', 'useCustomerActivitySegments'].map(query).join('\n'),
  '@/hooks/useExport': 'export const useExport = () => ({ exportToExcel() {}, isExporting: false });',
  '@/hooks/useStores': 'export const useStores = () => ({ data: [], isLoading: false });',
  '@/hooks/useSystemConfig': 'export const useBusinessType = () => ({ data: undefined });',
};

async function loadPage(path) {
  mkdirSync(outdir, { recursive: true });
  const outfile = join(outdir, `${path.replaceAll('/', '-')}.mjs`);
  await build({
    entryPoints: [join(client, 'src/app/dashboard/reports', path, 'page.tsx')],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    jsx: 'automatic',
    logLevel: 'silent',
    tsconfig: join(client, 'tsconfig.json'),
    plugins: [
      {
        name: 'mocks',
        setup(plugin) {
          plugin.onResolve({ filter: /^@\/hooks\// }, (args) =>
            args.path in mocks ? { path: args.path, namespace: 'mock' } : null,
          );
          plugin.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({
            contents: mocks[args.path],
            loader: 'js',
            resolveDir: dirname(outfile),
          }));
          plugin.onResolve({ filter: /.*/ }, (args) =>
            args.kind === 'entry-point' || /^(\.|\/|@\/)/.test(args.path) ? null : { path: args.path, external: true },
          );
        },
      },
    ],
  });
  return (await import(pathToFileURL(outfile).href)).default;
}

function exportButton(Page, hook, state) {
  globalThis.__reportQuery = (name) => ({
    data: undefined,
    error: null,
    isLoading: false,
    isFetching: false,
    isPlaceholderData: false,
    ...(name === hook ? state : {}),
  });
  const html = renderToStaticMarkup(React.createElement(Page));
  const button = [...html.matchAll(/<button[^>]*>.*?<\/button>/gs)].find(([tag]) => tag.includes('Exportar Excel'));
  assert.ok(button, 'no hay botón de exportar');
  return /\sdisabled=""/.test(button[0].match(/^<button[^>]*>/)[0]);
}

test.after(() => rmSync(outdir, { recursive: true, force: true }));

for (const [path, hook] of reports) {
  test(`${path}: no exporta mientras se ven los datos del filtro anterior`, async () => {
    const Page = await loadPage(path);
    assert.equal(exportButton(Page, hook, { isFetching: true, isPlaceholderData: true }), true);
    assert.equal(exportButton(Page, hook, { isFetching: true }), false);
    assert.equal(exportButton(Page, hook, {}), false);
  });
}
