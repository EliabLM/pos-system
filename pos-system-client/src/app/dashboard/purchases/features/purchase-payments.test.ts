import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  balanceAfterDelete,
  changedPayment,
  editLimit,
  formatPurchaseMoney,
  listQueryOf,
  payableNow,
  paymentErrors,
  purchaseStateOf,
} from './purchase-payments';

const TODAY = '2026-12-24';

test('el estado de la lista junta el de la compra y el de su pago', () => {
  assert.equal(purchaseStateOf({ status: 'PENDING', paymentStatus: null, overdue: 0 }).label, 'Pendiente');
  assert.equal(purchaseStateOf({ status: 'CANCELLED', paymentStatus: null, overdue: 0 }).label, 'Cancelada');
  assert.equal(purchaseStateOf({ status: 'RECEIVED', paymentStatus: 'OWING', overdue: 0 }).label, 'Con saldo');
  assert.equal(purchaseStateOf({ status: 'RECEIVED', paymentStatus: 'OWING', overdue: 200_000 }).label, 'Vencida');
  assert.equal(purchaseStateOf({ status: 'RECEIVED', paymentStatus: 'PAID', overdue: 0 }).label, 'Pagada');
  assert.equal(purchaseStateOf({ status: 'RECEIVED', paymentStatus: 'NO_PAYMENT_DATA', overdue: 0 }).label, 'Sin datos de pago');
});

test('cada filtro de la lista pide a la API lo suyo', () => {
  assert.deepEqual(listQueryOf('all'), {});
  assert.deepEqual(listQueryOf('pending'), { status: 'PENDING' });
  assert.deepEqual(listQueryOf('owing'), { paymentStatus: 'OWING' });
  assert.deepEqual(listQueryOf('overdue'), { overdue: 'true' });
});

test('lo que se puede pagar: el saldo si está recibida, el total menos los anticipos si está pendiente', () => {
  assert.equal(payableNow({ status: 'RECEIVED', paymentStatus: 'OWING', total: 3_400_000, paid: 1_000_000, balance: 2_400_000 }), 2_400_000);
  assert.equal(payableNow({ status: 'PENDING', paymentStatus: null, total: 511_200, paid: 200_000, balance: 0 }), 311_200);
  assert.equal(payableNow({ status: 'RECEIVED', paymentStatus: 'NO_PAYMENT_DATA', total: 865_000, paid: 0, balance: 0 }), null);
  assert.equal(payableNow({ status: 'CANCELLED', paymentStatus: null, total: 865_000, paid: 0, balance: 0 }), null);
});

test('el monto no pasa de lo que se puede pagar y la fecha nunca es futura', () => {
  assert.deepEqual(paymentErrors({ amount: 600_000, paymentDate: TODAY, paymentMethodId: 'm' }, 2_120_000, TODAY), {
    amount: null,
    paymentDate: null,
    paymentMethodId: null,
  });
  assert.deepEqual(paymentErrors({ amount: 2_500_000, paymentDate: '2026-12-27', paymentMethodId: 'm' }, 2_120_000, TODAY), {
    amount: `No puede pasar del saldo: ${formatPurchaseMoney(2_120_000)}.`,
    paymentDate: 'La fecha no puede ser futura.',
    paymentMethodId: null,
  });
  assert.deepEqual(paymentErrors({ amount: Number.NaN, paymentDate: '', paymentMethodId: '' }, 2_120_000, TODAY), {
    amount: 'Escribe un monto mayor a 0.',
    paymentDate: 'Escoge la fecha del pago.',
    paymentMethodId: 'Escoge el medio de pago.',
  });
  assert.equal(paymentErrors({ amount: 0, paymentDate: TODAY, paymentMethodId: 'm' }, 2_120_000, TODAY).amount, 'Escribe un monto mayor a 0.');
});

test('el dinero sale en pesos sin decimales cuando no los tiene', () => {
  assert.equal(formatPurchaseMoney(1_520_000).replace(/\s/g, ' '), '$ 1.520.000');
  assert.equal(formatPurchaseMoney(0.5).replace(/\s/g, ' '), '$ 0,5');
});

const RECEIVED = { status: 'RECEIVED', paymentStatus: 'OWING', total: 3_400_000, paid: 1_600_000, balance: 1_800_000 } as const;

test('al editar, el tope es el saldo más el pago que se corrige', () => {
  assert.equal(editLimit(RECEIVED, 600_000), 2_400_000);
  assert.equal(editLimit({ status: 'PENDING', paymentStatus: null, total: 3_400_000, paid: 1_500_000, balance: 0 }, 1_000_000), 2_900_000);
  assert.equal(editLimit({ ...RECEIVED, total: 9_000_000_000.12, paid: 8_000_000_000.29, balance: 999_999_999.83 }, 8_000_000_000.29), 9_000_000_000.12);
});

test('al borrar, el saldo vuelve con lo que valía el pago', () => {
  assert.equal(balanceAfterDelete(RECEIVED, 600_000), 2_400_000);
  assert.equal(balanceAfterDelete({ status: 'PENDING', paymentStatus: null, total: 3_400_000, paid: 500_000, balance: 0 }, 500_000), 3_400_000);
});

test('al guardar solo se envía lo que cambió, y sin cambios no se envía nada', () => {
  const payment = { amount: 600_000, paymentDate: '2026-12-24', paymentMethod: { id: 'efectivo' }, notes: 'Cuota del 19 dic' };
  assert.deepEqual(changedPayment(payment, { amount: 600_000, paymentDate: '2026-12-24', paymentMethodId: 'efectivo', notes: 'Cuota del 19 dic' }), {});
  assert.deepEqual(changedPayment(payment, { amount: 800_000, paymentDate: '2026-12-24', paymentMethodId: 'efectivo', notes: '  Cuota del 19 dic ' }), { amount: 800_000 });
  assert.deepEqual(changedPayment(payment, { amount: 600_000, paymentDate: '2026-12-20', paymentMethodId: 'transferencia', notes: '' }), {
    paymentDate: '2026-12-20',
    paymentMethodId: 'transferencia',
    notes: null,
  });
  assert.deepEqual(changedPayment({ ...payment, notes: null }, { amount: 600_000, paymentDate: '2026-12-24', paymentMethodId: 'efectivo', notes: ' ' }), {});
});
