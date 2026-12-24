import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  formatPurchaseMoney,
  listQueryOf,
  payableNow,
  paymentErrors,
  purchaseStateOf,
} from './purchase-payments';

const TODAY = '2026-12-24';

test('el estado de la lista junta el de la compra y el de su pago', () => {
  assert.equal(purchaseStateOf({ status: 'PENDING', paymentStatus: null }).label, 'Pendiente');
  assert.equal(purchaseStateOf({ status: 'CANCELLED', paymentStatus: null }).label, 'Cancelada');
  assert.equal(purchaseStateOf({ status: 'RECEIVED', paymentStatus: 'OWING' }).label, 'Con saldo');
  assert.equal(purchaseStateOf({ status: 'RECEIVED', paymentStatus: 'PAID' }).label, 'Pagada');
  assert.equal(purchaseStateOf({ status: 'RECEIVED', paymentStatus: 'NO_PAYMENT_DATA' }).label, 'Sin datos de pago');
});

test('cada filtro de la lista pide a la API lo suyo', () => {
  assert.deepEqual(listQueryOf('all'), {});
  assert.deepEqual(listQueryOf('pending'), { status: 'PENDING' });
  assert.deepEqual(listQueryOf('owing'), { paymentStatus: 'OWING' });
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
