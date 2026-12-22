import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shownSaleStatus } from './sale-status';

test('una venta a crédito vencida se muestra Vencida', () => {
  assert.equal(shownSaleStatus({ status: 'PENDING', overdue: true }), 'OVERDUE');
});

test('el OVERDUE antiguo que todavía no vence se muestra Pendiente', () => {
  assert.equal(shownSaleStatus({ status: 'OVERDUE', overdue: false }), 'PENDING');
  assert.equal(shownSaleStatus({ status: 'OVERDUE', overdue: true }), 'OVERDUE');
});

test('los demás estados se muestran como están', () => {
  for (const status of ['PAID', 'PENDING', 'CANCELLED'] as const) {
    assert.equal(shownSaleStatus({ status, overdue: false }), status);
  }
});

test('una venta a crédito de la API se muestra Pendiente, o Vencida si ya venció', () => {
  assert.equal(shownSaleStatus({ status: 'CREDIT', overdue: false }), 'PENDING');
  assert.equal(shownSaleStatus({ status: 'CREDIT', overdue: true }), 'OVERDUE');
});
