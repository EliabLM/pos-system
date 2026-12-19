import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cashFlowExcelRows } from './cash-flow-excel';

const report = {
  summary: {
    cashInflows: 9_000,
    cashOutflows: 2_300,
    netCashFlow: 6_700,
    cashByMethod: [{ method: 'Tarjeta', amount: 9_000 }],
    outflowsByMethod: [
      { method: 'Efectivo', amount: 2_000 },
      { method: 'Tarjeta', amount: 300 },
    ],
  },
  data: [
    { period: '2026-11-02', inflows: 7_500, outflows: 1_500, net: 6_000 },
    { period: '2026-11-09', inflows: 500, outflows: 800, net: -300 },
  ],
};

const plain = (rows: ReturnType<typeof cashFlowExcelRows>) =>
  rows.map((row) =>
    Object.fromEntries(Object.entries(row).map(([key, value]) => [key, typeof value === 'string' ? value.replace(/\s/g, ' ') : value]))
  );

test('el Excel de flujo de caja trae las salidas por periodo, el total y las salidas por medio de pago', () => {
  assert.deepEqual(plain(cashFlowExcelRows(report)), [
    { periodo: '2026-11-02', entradas: '$ 7.500', salidas: '$ 1.500', flujo_neto: '$ 6.000' },
    { periodo: '2026-11-09', entradas: '$ 500', salidas: '$ 800', flujo_neto: '-$ 300' },
    { periodo: 'Total', entradas: '$ 9.000', salidas: '$ 2.300', flujo_neto: '$ 6.700' },
    { periodo: 'Salidas: Efectivo', entradas: null, salidas: '$ 2.000', flujo_neto: null },
    { periodo: 'Salidas: Tarjeta', entradas: null, salidas: '$ 300', flujo_neto: null },
  ]);
});
