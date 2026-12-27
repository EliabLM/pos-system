import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dueDayText, overdueCountsText } from './overdue-summary';

test('cuenta ventas, clientes y las ventas sin cliente aparte', () => {
  assert.equal(
    overdueCountsText({ total: 1_240_000, salesCount: 6, customersCount: 4, withoutCustomerCount: 1 }),
    '6 ventas de 4 clientes y 1 sin cliente',
  );
});

test('en singular y con la tienda', () => {
  assert.equal(
    overdueCountsText({ total: 80_000, salesCount: 1, customersCount: 1, withoutCustomerCount: 0 }, 'Tienda Centro'),
    '1 venta de 1 cliente · Tienda Centro',
  );
});

test('solo ventas sin cliente', () => {
  assert.equal(
    overdueCountsText({ total: 260_000, salesCount: 2, customersCount: 0, withoutCustomerCount: 2 }),
    '2 ventas sin cliente',
  );
});

test('el día de vencimiento sale corto, en español', () => {
  assert.equal(dueDayText('2026-12-27'), '27 dic');
  assert.equal(dueDayText('2027-01-05'), '5 ene');
});
