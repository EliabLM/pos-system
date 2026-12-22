import test from 'node:test';
import assert from 'node:assert/strict';
import type { CurrentShift, Shift, ShiftReport } from '@pos/dto-types';
import {
  toCloseReport,
  toCountPreview,
  toOpenShiftContext,
  toShiftHistoryView,
  toShiftReport,
  toShiftView,
} from './shifts';

const shift: Shift = {
  id: 'turno-1',
  status: 'CLOSING',
  openedAt: '2026-12-21T13:00:00.000Z',
  base: 100000,
  lastCountedCash: 90000,
  baseDifference: 10000,
  cashRegister: { id: 'caja-1', name: 'Caja 1' },
  store: { id: 'tienda-1', name: 'Tienda Centro' },
  openedBy: { id: 'u-1', name: 'Ana Inventada' },
  count: { countedCash: 150000, expectedCash: 155000, difference: -5000 },
};

const report: ShiftReport = {
  shift: {
    id: 'turno-1',
    status: 'CLOSED',
    openedAt: '2026-12-21T13:00:00.000Z',
    closedAt: '2026-12-21T22:00:00.000Z',
    forced: true,
    cashRegister: { id: 'caja-1', name: 'Caja 1' },
    store: { id: 'tienda-1', name: 'Tienda Centro' },
    openedBy: { id: 'u-1', name: 'Ana Inventada' },
    closedBy: { id: 'u-2', name: 'Dueño Inventado' },
    base: 100000,
    lastCountedCash: 90000,
    baseDifference: 10000,
    expectedCash: 155000,
    countedCash: 150000,
    difference: -5000,
    closingNote: 'Faltó cambio',
  },
  salesCount: 3,
  paymentTotals: [],
  cancelledSales: [],
  movements: [],
};

test('un turno de la API se ve como lo pintan las pantallas: la tienda va dentro de la caja y el conteo plano', () => {
  assert.deepEqual(toShiftView(shift), {
    id: 'turno-1',
    status: 'CLOSING',
    openedAt: '2026-12-21T13:00:00.000Z',
    base: 100000,
    cashRegister: { id: 'caja-1', name: 'Caja 1', store: { id: 'tienda-1', name: 'Tienda Centro' } },
    openedBy: { id: 'u-1', name: 'Ana Inventada' },
    countedCash: 150000,
    expectedCash: 155000,
    difference: -5000,
  });
});

test('un turno abierto no trae conteo: el esperado no se ve antes de contar', () => {
  const view = toShiftView({ ...shift, status: 'OPEN', count: null });
  assert.equal(view.countedCash, null);
  assert.equal(view.expectedCash, null);
  assert.equal(view.difference, null);
});

test('sin turno abierto no hay contexto; con turno trae el último vendedor y los movimientos', () => {
  const none: CurrentShift = { shift: null, lastSellerId: null, movements: [] };
  assert.equal(toOpenShiftContext(none), null);
  const movements = [
    {
      id: 'm-1',
      type: 'DEPOSIT' as const,
      amount: 5000,
      reason: 'Cambio',
      createdAt: '2026-12-21T14:00:00.000Z',
      createdBy: { id: 'u-1', name: 'Ana Inventada' },
    },
  ];
  const context = toOpenShiftContext({ shift, lastSellerId: 'v-1', movements });
  assert.equal(context?.lastSellerId, 'v-1');
  assert.equal(context?.movements, movements);
  assert.equal(context?.shift.cashRegister.store.name, 'Tienda Centro');
});

test('el conteo del cierre es el esperado, lo contado y el descuadre', () => {
  assert.deepEqual(toCountPreview(shift), { expectedCash: 155000, countedCash: 150000, difference: -5000 });
});

test('el reporte de la API trae la tienda dentro de la caja y el cierre anterior como proposedBase', () => {
  const view = toShiftReport(report);
  assert.equal(view.shift.cashRegister.store.name, 'Tienda Centro');
  assert.equal(view.shift.proposedBase, 90000);
  assert.equal(view.shift.closedBy?.name, 'Dueño Inventado');
  assert.equal(view.shift.forced, true);
  assert.equal(view.salesCount, 3);
});

test('al cerrar, el reporte lleva cuántas ventas pendientes canceló el cierre', () => {
  assert.equal(toCloseReport(report, 2).cancelledPendingSales, 2);
});

test('un turno del historial trae su conteo solo si está en cierre', () => {
  const item = {
    id: 'turno-1',
    status: 'CLOSING' as const,
    openedAt: '2026-12-21T13:00:00.000Z',
    closedAt: null,
    forced: false,
    cashRegister: { id: 'caja-1', name: 'Caja 1' },
    store: { id: 'tienda-1', name: 'Tienda Centro' },
    openedBy: { id: 'u-1', name: 'Ana Inventada' },
    count: { countedCash: 150000, expectedCash: 155000, difference: -5000 },
  };
  const view = toShiftHistoryView(item);
  assert.equal(view.cashRegister.store.name, 'Tienda Centro');
  assert.deepEqual(view.count, item.count);
});
