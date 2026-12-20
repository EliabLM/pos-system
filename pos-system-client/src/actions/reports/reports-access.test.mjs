import test from 'node:test';
import assert from 'node:assert/strict';
import { OWNER_A, OWNER_B, ID, RAW, assertContract, assertScopedTo, foreign, load, prisma, rawOrganizations, reset, state } from '../../../test/catalog-harness.mjs';

const reports = await load('src/actions/reports/index.ts');

const dateRange = { startDate: new Date('2026-11-01T12:00:00Z'), endDate: new Date('2026-11-15T12:00:00Z') };
const filters = { dateRange, period: 'day' };
const financial = { startDate: '2026-11-01', endDate: '2026-11-15' };

const run = {
  getSalesReport: (f = filters) => reports.getSalesReport(f),
  getSalesByProduct: (f = filters) => reports.getSalesByProduct(f),
  getSalesByCategory: (f = filters) => reports.getSalesByCategory(f),
  getSalesByPayment: (f = filters) => reports.getSalesByPayment(f),
  getSalesBySeller: (f = filters) => reports.getSalesBySeller(f),
  getStockStatusReport: (f = filters) => reports.getStockStatusReport(f),
  getStockMovementsReport: (f = filters) => reports.getStockMovementsReport(f),
  getInventoryValuationReport: (f = filters) => reports.getInventoryValuationReport(f),
  getInventoryRotationReport: (f = filters) => reports.getInventoryRotationReport(f),
  getCustomerSummary: (f = filters) => reports.getCustomerSummary(f),
  getTopCustomers: (f = filters) => reports.getTopCustomers(f),
  getCustomerSegments: (f = filters) => reports.getCustomerSegments(f),
  getCustomerRetention: (f = filters) => reports.getCustomerRetention(f),
  getCohortAnalysis: (f = filters) => reports.getCohortAnalysis(f),
  getCustomerActivitySegments: (f = filters) => reports.getCustomerActivitySegments(f),
  getProfitLossReport: (f = financial) => reports.getProfitLossReport(f),
  getProfitabilityReport: (f = financial) => reports.getProfitabilityReport(f),
  getCashFlowReport: (f = financial) => reports.getCashFlowReport(f),
};
const isFinancial = (name) => ['getProfitLossReport', 'getProfitabilityReport', 'getCashFlowReport'].includes(name);

const todayStock = ['getStockStatusReport', 'getInventoryValuationReport'];

for (const [name, fn] of Object.entries(run)) {
  assertContract(test, `reports.${name}`, { run: () => fn(), expectA: 200, adminOnly: true });
}

test('reports: sin rango de fechas, o con el inicio después del fin, responde 400 sin tocar la BD', async () => {
  for (const [name, fn] of Object.entries(run).filter(([name]) => !todayStock.includes(name))) {
    const missing = isFinancial(name) ? {} : { period: 'day' };
    const reversed = isFinancial(name)
      ? { startDate: '2026-11-15', endDate: '2026-11-01' }
      : { dateRange: { startDate: dateRange.endDate, endDate: dateRange.startDate } };
    const invalid = isFinancial(name) ? { startDate: 'no-es-fecha', endDate: '2026-11-01' } : { dateRange: { startDate: 'x', endDate: 'y' } };
    for (const f of [missing, reversed, invalid]) {
      reset(OWNER_A);
      const result = await fn(f);
      assert.equal(result.status, 400, `${name} con ${JSON.stringify(f)}`);
      assert.equal(state.calls.length, 0, name);
    }
  }
});

test('reports: estado y valorización responden sin rango de fechas, son el stock de hoy', async () => {
  for (const name of todayStock) {
    reset(OWNER_A);
    assert.equal((await reports[name]()).status, 200, name);
    assertScopedTo('org-a');
  }
});

test('reports: ignora la organización enviada por el cliente y filtra por la del actor', async () => {
  for (const [name, fn] of Object.entries(run)) {
    reset(OWNER_A);
    const result = await fn({ ...(isFinancial(name) ? financial : filters), ...foreign });
    assert.equal(result.status, 200, name);
    assertScopedTo('org-a');
  }
});

test('reports: control positivo, el admin de B filtra por tienda y vendedor atribuido dentro de su organización', async () => {
  reset(OWNER_B);
  const sellerId = '00000000-0000-4000-8000-0000000000c1';
  state.overrides.$queryRaw = () => [{ sellerId: ID.seller, sellerName: 'Vendedor B', sales: 1, revenue: 10, items: 1 }];
  const result = await reports.getSalesBySeller({ ...filters, storeId: ID.storeB, sellerId });
  assert.equal(result.status, 200);
  const call = state.calls.find((c) => c.model === RAW);
  assert.deepEqual(rawOrganizations(call), ['org-b']);
  assert.match(call.sql, /s\.store_id = \?::uuid/);
  assert.match(call.sql, /s\.seller_id = \?::uuid/, 'filtra por el vendedor atribuido, no por quien registra');
  assert.ok(call.values.includes(ID.storeB) && call.values.includes(sellerId));
  assert.match(call.sql, /GROUP BY s\.seller_id/);
  assert.deepEqual(
    result.data.map((s) => [s.sellerId, s.sellerName, s.salesCount, s.totalRevenue]),
    [[ID.seller, 'Vendedor B', 1, 10]],
    'agrupa por el vendedor atribuido aunque la venta la registre otra persona'
  );
});

test('reports: un ID de filtro mal formado responde 400 sin tocar la BD', async () => {
  for (const f of [{ ...filters, storeId: 'no-es-un-id' }, { ...filters, sellerId: 'x' }]) {
    reset(OWNER_A);
    const result = await reports.getSalesReport(f);
    assert.equal(result.status, 400);
    assert.equal(state.calls.length, 0);
  }
});

test('reports: la utilidad por producto y por categoría lee el costo guardado en cada línea de venta', async () => {
  const groupBy = prisma.saleItem.groupBy;
  const asked = [];
  prisma.saleItem.groupBy = async (args) => {
    asked.push(args.by);
    return [
      { productId: ID.product, unitCost: 1, _sum: { quantity: 3, subtotal: 6 }, _count: { _all: 1 } },
      { productId: ID.product, unitCost: 1.25, _sum: { quantity: 2, subtotal: 4 }, _count: { _all: 1 } },
    ];
  };
  try {
    for (const name of ['getSalesByProduct', 'getProfitabilityReport']) {
      reset(OWNER_B);
      const result = await run[name]();
      assert.equal(result.status, 200, name);
      const load = state.calls.find((c) => c.model === 'product' && c.method === 'findMany');
      assert.ok(load, `${name}: carga los productos vendidos`);
      assert.notEqual(load.select?.costPrice, true, `${name}: no pide el costo actual del producto`);
    }
    assert.ok(asked.every((by) => by.includes('unitCost')), 'agrupa por el costo de la línea');
    reset(OWNER_B);
    assert.equal((await run.getSalesByCategory()).status, 200);
    const category = state.calls.find((c) => c.model === RAW);
    assert.match(category.sql, /si\.quantity \* si\.unit_cost/, 'getSalesByCategory: el costo sale de la línea');
    assert.doesNotMatch(category.sql, /cost_price/);
    assert.deepEqual(rawOrganizations(category), ['org-b']);
    reset(OWNER_B);
    const [row] = (await run.getSalesByProduct()).data;
    assert.equal(row.quantity, 5);
    assert.equal(row.cost, 5.5, 'costo = 3 × 1 + 2 × 1,25');
    assert.equal(row.profit, 4.5);
  } finally {
    prisma.saleItem.groupBy = groupBy;
  }
});
