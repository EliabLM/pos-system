import test from 'node:test';
import assert from 'node:assert/strict';
import { OWNER_A, OWNER_B, ID, RAW, assertContract, assertScopedTo, foreign, load, prisma, rawOrganizations, reset, state } from '../../../test/catalog-harness.mjs';

// Contrato de reportes (#15): son del propietario (lib/rbac.ts), siempre de su organización
// y siempre con un rango de fechas.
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

for (const [name, fn] of Object.entries(run)) {
  assertContract(test, `reports.${name}`, { run: () => fn(), expectA: 200, adminOnly: true });
}

test('reports: sin rango de fechas, o con el inicio después del fin, responde 400 sin tocar la BD', async () => {
  for (const [name, fn] of Object.entries(run)) {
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

// #113: las ventas ya no traen el costo del producto, pero los reportes de utilidad
// del propietario lo siguen leyendo. El costo por día sale del SQL de `dailySales`
// (report-queries.db.test.ts); el costo por producto, del producto que carga `salesPerProduct`, y el
// de cada categoría, del SQL de `salesByCategory` (#359).
test('reports: los reportes de utilidad por producto del propietario siguen leyendo el costo', async () => {
  const groupBy = prisma.saleItem.groupBy;
  prisma.saleItem.groupBy = async () => [{ productId: ID.product, _sum: { quantity: 3, subtotal: 6 }, _count: { _all: 1 } }];
  try {
    for (const name of ['getSalesByProduct', 'getProfitabilityReport']) {
      reset(OWNER_B);
      const result = await run[name]();
      assert.equal(result.status, 200, name);
      const load = state.calls.find((c) => c.model === 'product' && c.method === 'findMany');
      assert.ok(load, `${name}: carga los productos vendidos`);
      assert.ok(load.select ? load.select.costPrice === true : true, `${name}: pide costPrice`);
    }
    reset(OWNER_B);
    assert.equal((await run.getSalesByCategory()).status, 200);
    const category = state.calls.find((c) => c.model === RAW);
    assert.match(category.sql, /si\.quantity \* p\.cost_price/, 'getSalesByCategory: el costo sale del producto');
    assert.deepEqual(rawOrganizations(category), ['org-b']);
    reset(OWNER_B);
    const [row] = (await run.getSalesByProduct()).data;
    assert.equal(row.cost, 3, 'costo = unidades × costPrice (3 × 1)');
    assert.equal(row.profit, 3);
  } finally {
    prisma.saleItem.groupBy = groupBy;
  }
});
