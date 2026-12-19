import assert from 'node:assert/strict';
import { test } from 'node:test';

import { profitLossExcelRows } from './profit-loss-excel';

const report = {
  summary: {
    totalRevenue: 10_500,
    costOfGoodsSold: 5_700,
    grossProfit: 4_800,
    grossMargin: 45.71,
    operatingExpenses: 2_300,
    expensesByCategory: [
      { categoryId: 'c1', categoryName: 'Arriendo del local', amount: 2_000 },
      { categoryId: 'c2', categoryName: 'Luz y agua', amount: 300 },
    ],
    netProfit: 2_500,
    netMargin: 23.81,
  },
  data: [
    { period: '2026-11-02', revenue: 7_500, cogs: 4_900, grossProfit: 2_600, operatingExpenses: 1_500, netProfit: 1_100 },
    { period: '2026-11-09', revenue: 3_000, cogs: 800, grossProfit: 2_200, operatingExpenses: 800, netProfit: 1_400 },
  ],
};

const plain = (rows: ReturnType<typeof profitLossExcelRows>) =>
  rows.map((row) =>
    Object.fromEntries(Object.entries(row).map(([key, value]) => [key, typeof value === 'string' ? value.replace(/\s/g, ' ') : value]))
  );

test('el Excel de pérdidas y ganancias trae los gastos por periodo, el total y los gastos por categoría', () => {
  assert.deepEqual(plain(profitLossExcelRows(report)), [
    { periodo: '2026-11-02', ingresos: '$ 7.500', costo: '$ 4.900', ganancia_bruta: '$ 2.600', gastos_operacion: '$ 1.500', ganancia_neta: '$ 1.100' },
    { periodo: '2026-11-09', ingresos: '$ 3.000', costo: '$ 800', ganancia_bruta: '$ 2.200', gastos_operacion: '$ 800', ganancia_neta: '$ 1.400' },
    { periodo: 'Total', ingresos: '$ 10.500', costo: '$ 5.700', ganancia_bruta: '$ 4.800', gastos_operacion: '$ 2.300', ganancia_neta: '$ 2.500' },
    { periodo: 'Gastos: Arriendo del local', ingresos: null, costo: null, ganancia_bruta: null, gastos_operacion: '$ 2.000', ganancia_neta: null },
    { periodo: 'Gastos: Luz y agua', ingresos: null, costo: null, ganancia_bruta: null, gastos_operacion: '$ 300', ganancia_neta: null },
  ]);
});

test('una ganancia neta negativa sale con su signo', () => {
  const rows = plain(
    profitLossExcelRows({
      summary: { ...report.summary, totalRevenue: 0, costOfGoodsSold: 0, grossProfit: 0, operatingExpenses: 7_000, netProfit: -7_000, expensesByCategory: [] },
      data: [{ period: '2026-11-16', revenue: 0, cogs: 0, grossProfit: 0, operatingExpenses: 7_000, netProfit: -7_000 }],
    })
  );

  assert.equal(rows[0].ganancia_neta, '-$ 7.000');
});
