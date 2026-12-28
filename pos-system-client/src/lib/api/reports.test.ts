import test from 'node:test';
import assert from 'node:assert/strict';
import {
  exportFileName,
  monthLabel,
  REPORT_EXPORT_PATHS,
  toExportQuery,
  toFinancialQuery,
  toRangeQuery,
  toWebCohorts,
  toWebMovements,
  toWebTopCustomers,
} from './reports';

test('toRangeQuery: el rango sale como días de Colombia, aunque la hora local sea del día siguiente', () => {
  const query = toRangeQuery({
    storeId: 's1',
    dateRange: { startDate: new Date('2026-11-15T04:30:00.000Z'), endDate: new Date('2026-11-16T04:45:00.000Z') },
  });
  assert.deepEqual(query, { from: '2026-11-14', to: '2026-11-15', storeId: 's1' });
});

test('toRangeQuery y toFinancialQuery: sin tienda no mandan storeId', () => {
  assert.deepEqual(toRangeQuery({ dateRange: { startDate: new Date('2026-11-10T12:00:00Z'), endDate: new Date('2026-11-11T12:00:00Z') } }), {
    from: '2026-11-10',
    to: '2026-11-11',
  });
  assert.deepEqual(toFinancialQuery({ startDate: '2026-11-01', endDate: '2026-11-30' }), { from: '2026-11-01', to: '2026-11-30' });
});

test('toExportQuery: el reporte de hoy no manda rango y el detallado manda su periodo', () => {
  assert.deepEqual(toExportQuery({ report: 'inventory.valuation' }), {});
  assert.deepEqual(
    toExportQuery({ report: 'sales.detailed', storeId: 's1', startDate: new Date('2026-11-10T12:00:00Z'), endDate: '2026-11-12', period: 'day' }),
    { from: '2026-11-10', to: '2026-11-12', storeId: 's1', period: 'day' },
  );
});

test('cada reporte con Excel tiene su ruta de exportación en la API', () => {
  assert.equal(Object.keys(REPORT_EXPORT_PATHS).length, 19);
  assert.ok(Object.values(REPORT_EXPORT_PATHS).every((path) => path.startsWith('/api/v1/') && path.endsWith('/export')));
  assert.equal(REPORT_EXPORT_PATHS['payables.debts'], '/api/v1/accounts-payable/export');
  assert.equal(REPORT_EXPORT_PATHS['loans.list'], '/api/v1/loans/export');
  assert.equal(REPORT_EXPORT_PATHS['receivables.debts'], '/api/v1/accounts-receivable/export');
  assert.equal(REPORT_EXPORT_PATHS['receivables.written_off'], '/api/v1/accounts-receivable/written-off/export');
});

test('exportFileName: usa el nombre del archivo que manda la API', () => {
  assert.equal(exportFileName('attachment; filename="ventas-2026-11-01_2026-11-30.xlsx"', 'sales.detailed'), 'ventas-2026-11-01_2026-11-30.xlsx');
  assert.equal(exportFileName(null, 'sales.by_product'), 'sales-by_product.xlsx');
});

test('toWebMovements: la fecha del movimiento vuelve a ser Date', () => {
  const report = toWebMovements({
    summary: { totalMovements: 1, totalIn: 1, totalOut: 0, totalAdjustments: 0 },
    data: [
      {
        movementId: 'm1',
        productId: 'p1',
        productName: 'Arroz',
        type: 'IN',
        quantity: 5,
        previousStock: 1,
        newStock: 6,
        reason: 'Compra',
        date: '2026-11-10T15:00:00.000Z',
        userName: 'Ana',
      },
    ],
  });
  assert.equal(report.data[0].date.toISOString(), '2026-11-10T15:00:00.000Z');
});

test('toWebTopCustomers: el día de la última compra es una fecha del mismo día y sin correo no hay email', () => {
  const [row] = toWebTopCustomers({
    data: [
      { customerId: 'c1', customerName: 'Luis', email: null, totalPurchases: 3, totalSpent: 90, averageTicket: 30, lastPurchaseDay: '2026-11-15', frequency: 1.5 },
    ],
  });
  assert.equal('email' in row, false);
  assert.equal(row.lastPurchaseDate.toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }), '2026-11-15');
});

test('monthLabel y toWebCohorts: cada mes lleva su rótulo en español', () => {
  assert.equal(monthLabel('2026-09'), 'sept 2026');
  const [cohort] = toWebCohorts({
    data: [{ cohortMonth: '2026-01', cohortSize: 2, retentionByMonth: [{ month: 0, calendarMonth: '2026-01', retainedCustomers: 2, retentionRate: 100 }] }],
  });
  assert.equal(cohort.retentionByMonth[0].monthLabel, 'ene 2026');
});
