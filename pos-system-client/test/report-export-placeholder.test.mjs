import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const client = join(import.meta.dirname, '..');
const outdir = join(client, 'node_modules', '.cache', 'report-export-test');

const rows = [];
const report = { data: [] };
const cashFlow = {
  data: [],
  summary: { cashInflows: 0, expenseOutflows: 0, supplierPaymentOutflows: 0, loanInflows: 0, loanPaymentOutflows: 0, cashOutflows: 0, netCashFlow: 0, cashByMethod: [], outflowsByMethod: [] },
};
const profitLoss = {
  data: [],
  summary: {
    totalRevenue: 0,
    costOfGoodsSold: 0,
    grossProfit: 0,
    grossMargin: 0,
    operatingExpenses: 0,
    expensesByCategory: [],
    loanInterest: 0,
    netProfit: 0,
    netMargin: 0,
  },
};

const reports = [
  ['sales/detailed', 'useSalesReport', report],
  ['sales/by-seller', 'useSalesBySeller', rows],
  ['sales/by-product', 'useSalesByProduct', rows],
  ['sales/by-category', 'useSalesByCategory', rows],
  ['sales/by-payment', 'useSalesByPayment', rows],
  ['financial/cash-flow', 'useCashFlowReport', cashFlow],
  ['financial/profit-loss', 'useProfitLossReport', profitLoss],
  ['financial/profitability', 'useProfitabilityReport', { byProduct: [], byCategory: [] }],
  ['inventory/movements', 'useStockMovementsReport', report],
  ['inventory/rotation', 'useInventoryRotationReport', report],
  ['inventory/stock-status', 'useStockStatusReport', report],
  [
    'inventory/valuation',
    'useInventoryValuationReport',
    { data: [], summary: { totalInventoryValue: 0, totalProducts: 0, valueByCategory: {}, valueByBrand: {} } },
  ],
  ['customers/segments', 'useCustomerSegments', rows],
  ['customers/top', 'useTopCustomers', rows],
  ['customers/retention', 'useCustomerActivitySegments', rows],
];

const queries = (...names) =>
  names.map((name) => `export const ${name} = () => globalThis.__reportQuery('${name}');`).join('\n');
const mocks = {
  '@/hooks/useSalesReports': queries('useSalesReport', 'useSalesBySeller', 'useSalesByProduct', 'useSalesByCategory', 'useSalesByPayment'),
  '@/hooks/useFinancialReports': queries('useCashFlowReport', 'useProfitLossReport', 'useProfitabilityReport'),
  '@/hooks/useInventoryReports': queries('useStockMovementsReport', 'useInventoryRotationReport', 'useStockStatusReport', 'useInventoryValuationReport'),
  '@/hooks/useCustomerReports': queries('useCustomerSummary', 'useTopCustomers', 'useCustomerSegments', 'useCustomerRetention', 'useCohortAnalysis', 'useCustomerActivitySegments'),
  '@/hooks/useExport': 'export const useExport = () => ({ exportToExcel() {}, isExporting: false });',
  '@/hooks/useStores': 'export const useStores = () => ({ data: [], isLoading: false });',
  '@/hooks/useSystemConfig': 'export const useBusinessType = () => ({ data: undefined });',
  'next/link': "import { createElement } from 'react'; export default ({ href, children, ...rest }) => createElement('a', { href, ...rest }, children);",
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
          plugin.onResolve({ filter: /^(@\/hooks\/|next\/link$)/ }, (args) =>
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

test('cubre todos los reportes que exportan', () => {
  const root = join(client, 'src/app/dashboard/reports');
  const pages = readdirSync(root, { recursive: true })
    .filter((file) => file.endsWith('page.tsx') && readFileSync(join(root, file), 'utf8').includes('onExportExcel'))
    .map((file) => dirname(file));
  assert.deepEqual(reports.map(([path]) => path).sort(), pages.sort());
});

for (const [path, hook, data] of reports) {
  test(`${path}: exporta solo con los datos del filtro elegido`, async (t) => {
    const Page = await loadPage(path);
    const states = [
      ['primera carga o filtro nuevo sin datos', { isLoading: true, isFetching: true }, true],
      ['datos del filtro anterior', { data, isFetching: true, isPlaceholderData: true }, true],
      ['recarga con el mismo filtro', { data, isFetching: true }, false],
      ['datos cargados', { data }, false],
    ];
    for (const [name, state, disabled] of states) {
      await t.test(name, () => assert.equal(exportButton(Page, hook, state), disabled));
    }
  });
}
