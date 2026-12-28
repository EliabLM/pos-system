import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  customerDetail,
  customerName,
  customersText,
  dueText,
  footerText,
  overdueHint,
  totalHint,
  visibleRows,
} from './accounts-receivable';

const marta = {
  id: 'c1',
  firstName: 'Marta',
  lastName: 'Gómez',
  document: '1.047.392.115',
  documentType: 'CC',
  phone: '300 482 1937',
  isActive: true,
};

const row = (customer: typeof marta | null, overdue: number, oldestDueDate: string | null = '2026-12-12') => ({
  customer,
  balance: 250_000,
  overdue,
  salesCount: 3,
  oldestDueDate,
});

test('el nombre del cliente, o «Sin cliente» para las ventas viejas que no tienen uno', () => {
  assert.equal(customerName(row(marta, 0)), 'Marta Gómez');
  assert.equal(customerName(row(null, 0)), 'Sin cliente');
});

test('debajo del nombre van el documento y el teléfono, o lo que falte', () => {
  assert.equal(customerDetail(marta), 'CC 1.047.392.115 · 300 482 1937');
  assert.equal(customerDetail({ ...marta, phone: null }), 'CC 1.047.392.115 · Sin teléfono');
  assert.equal(customerDetail({ ...marta, document: null, documentType: null }), '300 482 1937');
  assert.equal(customerDetail({ ...marta, document: null, phone: null }), 'Sin teléfono');
  assert.equal(customerDetail(null), 'Ventas viejas sin cliente');
});

test('el vencimiento más viejo: rojo si ya pasó, «Vence» si no, y sin fecha', () => {
  assert.equal(dueText(row(marta, 80_000)), '12 dic');
  assert.equal(dueText(row(marta, 0, '2026-12-31')), 'Vence 31 dic');
  assert.equal(dueText(row(marta, 0, null)), 'Sin vencimiento');
});

test('los clientes se cuentan en singular y plural', () => {
  assert.equal(customersText(1), '1 cliente');
  assert.equal(customersText(6), '6 clientes');
});

test('la tarjeta del total dice cuántos clientes y, si hay una, la tienda', () => {
  assert.equal(totalHint({ customers: 6 }, null), '6 clientes');
  assert.equal(totalHint({ customers: 4 }, { id: 's1', name: 'Tienda Centro' }), '4 clientes · Tienda Centro');
});

test('la tarjeta de lo vencido cuenta «Sin cliente» solo cuando tiene algo vencido', () => {
  assert.equal(overdueHint({ overdue: 0, overdueCustomers: 0, withoutCustomer: null }), 'Nada vencido');
  assert.equal(
    overdueHint({ overdue: 1_280_000, overdueCustomers: 4, withoutCustomer: { balance: 260_000, overdue: 260_000 } }),
    '4 clientes, contando «Sin cliente»',
  );
  assert.equal(overdueHint({ overdue: 80_000, overdueCustomers: 1, withoutCustomer: { balance: 50_000, overdue: 0 } }), '1 cliente');
});

test('Vencidos deja solo las filas con algo vencido', () => {
  const rows = [row(marta, 80_000), row(null, 0), row({ ...marta, id: 'c2' }, 0)];
  assert.equal(visibleRows(rows, 'ALL').length, 3);
  assert.deepEqual(visibleRows(rows, 'OVERDUE'), [rows[0]]);
});

test('el pie dice cuántos se ven de cuántos, y la tienda si hay una', () => {
  assert.equal(footerText({ shown: 6, total: 6, store: null }), '6 clientes');
  assert.equal(footerText({ shown: 1, total: 6, store: null }), '1 de 6 clientes');
  assert.equal(footerText({ shown: 4, total: 4, store: { id: 's1', name: 'Tienda Centro' } }), '4 clientes en Tienda Centro');
  assert.equal(footerText({ shown: 0, total: 1, store: null }), '0 de 1 cliente');
});
