import test from 'node:test';
import assert from 'node:assert/strict';
import { toBelowCostSummary, toWebKpis, toWebSalesByPeriod, toWebStockAlerts, toWebTopProducts } from './dashboard';

test('toWebKpis: las cifras de hoy y su cambio contra ayer', () => {
  const kpis = toWebKpis({
    date: '2026-11-16',
    today: { revenue: 500, salesCount: 5, averageTicket: 100 },
    yesterday: { revenue: 250, salesCount: 5, averageTicket: 50 },
    change: { revenue: 100, salesCount: 0, averageTicket: 100 },
  });
  assert.deepEqual(kpis, {
    totalSales: 500,
    totalRevenue: 500,
    totalTransactions: 5,
    averageTicket: 100,
    salesChange: 100,
    transactionsChange: 0,
    averageTicketChange: 100,
  });
});

test('toWebSalesByPeriod: cada punto con su periodo y sus ventas', () => {
  assert.deepEqual(toWebSalesByPeriod({ data: [{ period: '2026-11-16', revenue: 10, salesCount: 2, averageTicket: 5 }] }), [
    { date: '2026-11-16', sales: 10, transactions: 2, averageTicket: 5 },
  ]);
});

test('toWebTopProducts: la foto es la ruta de la web y lo vacío queda sin definir', () => {
  const [row] = toWebTopProducts({
    data: [
      { productId: 'p', productName: 'Arroz', productImage: 'https://pos.test/api/images/o/p.webp', quantitySold: 1, totalRevenue: 2, numberOfSales: 1, percentageOfTotal: 100, categoryName: null, brandName: 'X', currentStock: 3 },
    ],
  });
  assert.equal(row.productImage, '/api/images/o/p.webp');
  assert.equal(row.categoryName, undefined);
  assert.equal(row.brandName, 'X');
});

test('toWebStockAlerts: sin ventas no hay días para agotarse', () => {
  const alert = {
    productId: 'p', productName: 'Arroz', productImage: null, currentStock: 0, minStock: 5, stockDifference: -5, percentageRemaining: 0,
    severity: 'critical' as const, dailySalesAverage: 0, categoryName: null, brandName: null, sku: null, barcode: null,
  };
  const [none, some] = toWebStockAlerts({ data: [{ ...alert, daysUntilStockout: null }, { ...alert, daysUntilStockout: 3 }] });
  assert.equal('daysUntilStockout' in none, false);
  assert.equal(some.daysUntilStockout, 3);
  assert.equal(none.productImage, null);
});

test('toBelowCostSummary: cuenta todos y la tarjeta muestra los 5 que más pierden', () => {
  const rows = Array.from({ length: 7 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, costPrice: 100, salePrice: 90 - i, lossPerUnit: 10 + i }));
  const summary = toBelowCostSummary(rows);
  assert.equal(summary.total, 7);
  assert.equal(summary.products.length, 5);
  assert.deepEqual(summary.products[0], { id: 'p0', name: 'P0', costPrice: 100, salePrice: 90, lossPerUnit: 10 });
});
