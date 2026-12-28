import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  abonoShiftNotice,
  changedBalance,
  createdToast,
  debtsCountLongText,
  debtsCountText,
  deleteText,
  dueDateHint,
  hasErrors,
  newCustomerBody,
  notedText,
  openingBalanceErrors,
  openingBalancePath,
  splitDocument,
  splitFullName,
} from './opening-balance';

const nbsp = (text: string) => text.replace(/\u00a0/g, ' ');

test('la columna Ventas distingue los saldos iniciales', () => {
  assert.equal(debtsCountText({ salesCount: 2, openingBalancesCount: 0 }), '2');
  assert.equal(debtsCountText({ salesCount: 2, openingBalancesCount: 1 }), '3 (1 saldo inicial)');
  assert.equal(debtsCountText({ salesCount: 0, openingBalancesCount: 1 }), '1 saldo inicial');
  assert.equal(debtsCountText({ salesCount: 0, openingBalancesCount: 2 }), '2 saldos iniciales');
  assert.equal(debtsCountLongText({ salesCount: 1, openingBalancesCount: 0 }), '1 venta');
  assert.equal(debtsCountLongText({ salesCount: 2, openingBalancesCount: 1 }), '2 ventas y 1 saldo inicial');
  assert.equal(debtsCountLongText({ salesCount: 0, openingBalancesCount: 1 }), '1 saldo inicial');
});

test('el vencimiento puede ser pasado y entonces avisa desde cuándo sale vencido', () => {
  assert.equal(dueDateHint('2027-01-15', '2026-12-28'), 'Puede ser una fecha pasada: entonces sale vencido.');
  assert.equal(dueDateHint('2026-12-28', '2026-12-28'), 'Puede ser una fecha pasada: entonces sale vencido.');
  assert.equal(dueDateHint('2026-10-02', '2026-12-28'), 'Ya pasó: saldrá vencido desde el 2 oct.');
  assert.equal(dueDateHint('', '2026-12-28'), 'Puede ser una fecha pasada: entonces sale vencido.');
});

test('pide cliente, tienda, un monto mayor que 0 y el vencimiento', () => {
  const errors = openingBalanceErrors({ customerId: null, newCustomer: null, storeId: '', amount: 0, dueDate: '' });
  assert.deepEqual(errors, {
    customer: 'Escoge un cliente o créalo aquí mismo.',
    name: null,
    store: 'Escoge la tienda donde le fió.',
    amount: 'Escribe un monto mayor que 0.',
    dueDate: 'Escribe cuándo vence.',
  });
  assert.equal(hasErrors(errors), true);
  const ok = openingBalanceErrors({ customerId: 'c1', newCustomer: null, storeId: 's1', amount: 150_000, dueDate: '2027-01-15' });
  assert.equal(hasErrors(ok), false);
  assert.equal(openingBalanceErrors({ customerId: null, newCustomer: { name: 'Pedro', document: '', phone: '' }, storeId: 's1', amount: NaN, dueDate: '2027-01-15' }).name, 'Escribe el nombre y el apellido.');
});

test('el cliente nuevo se arma con nombre, apellido, documento y celular', () => {
  assert.deepEqual(splitFullName('  Pedro  Vargas Ruiz '), { firstName: 'Pedro', lastName: 'Vargas Ruiz' });
  assert.equal(splitFullName('Pedro'), null);
  assert.deepEqual(splitDocument('CC 1.143.880.214'), { documentType: 'CC', document: '1143880214' });
  assert.deepEqual(splitDocument('nit 901.448.210-3'), { documentType: 'NIT', document: '901448210-3' });
  assert.deepEqual(splitDocument('1 143 880 214'), { documentType: 'CC', document: '1143880214' });
  assert.deepEqual(splitDocument('CC ...'), { documentType: null, document: null });
  assert.deepEqual(splitDocument('1143880214'), { documentType: 'CC', document: '1143880214' });
  assert.deepEqual(splitDocument('  '), { documentType: null, document: null });
  assert.deepEqual(newCustomerBody({ name: 'Pedro Vargas', document: 'CC 1.143.880.214', phone: '312 774 0951' }), {
    firstName: 'Pedro',
    lastName: 'Vargas',
    documentType: 'CC',
    document: '1143880214',
    phone: '312 774 0951',
  });
  assert.equal(newCustomerBody({ name: 'Pedro', document: '', phone: '' }), null);
});

test('los textos del aviso, el borrado y quién lo anotó', () => {
  assert.equal(
    nbsp(createdToast({ customerName: 'Carmen Ruiz', amount: 150_000, storeName: 'Tienda Centro', dueDate: '2027-01-15' })),
    'Saldo inicial anotado: Carmen Ruiz debe $ 150.000 en Tienda Centro, vence el 15 ene.',
  );
  assert.equal(
    nbsp(deleteText('Carmen Ruiz', 150_000)),
    'Deja de contar en Cuentas por cobrar: Carmen Ruiz ya no debe estos $ 150.000. Queda en la Bitácora.',
  );
  assert.equal(notedText({ createdAt: '2026-12-21T02:00:00.000Z', createdBy: { name: 'Luisa' } }), '20 dic 2026 · Luisa');
  assert.equal(openingBalancePath('b1'), '/dashboard/accounts-receivable/saldos-iniciales/b1');
});

test('al editar envía solo lo que cambió', () => {
  const balance = { customer: { id: 'c1' }, store: { id: 's1' }, amount: 150_000, dueDate: '2027-01-15', notes: 'Libreta' };
  assert.deepEqual(changedBalance(balance, { customerId: 'c1', storeId: 's1', amount: 150_000, dueDate: '2027-01-15', notes: ' Libreta ' }), {});
  assert.deepEqual(changedBalance(balance, { customerId: 'c2', storeId: 's2', amount: 120_000, dueDate: '2026-12-01', notes: '' }), {
    customerId: 'c2',
    storeId: 's2',
    amount: 120_000,
    dueDate: '2026-12-01',
    notes: null,
  });
});

test('para recibir un abono hace falta un turno abierto propio', () => {
  assert.equal(abonoShiftNotice('OPEN'), null);
  assert.equal(abonoShiftNotice(null), 'Necesitas un turno abierto para recibir abonos: el abono entra en tu turno. Ábrelo en Turnos.');
  assert.equal(abonoShiftNotice('CLOSING'), 'Tu turno está en cierre. Termina de cerrarlo en Turnos y abre otro para recibir abonos.');
});
