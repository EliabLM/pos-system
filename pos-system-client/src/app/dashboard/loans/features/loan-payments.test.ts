import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  capitalOf,
  emptyPaymentDraft,
  paymentChanges,
  paymentDraftOf,
  paymentErrors,
  paymentRequest,
  payOffTotal,
  savedPaymentText,
  type PaymentDraft,
} from './loan-payments';

const plain = (text: string | null) => text?.replace(/\s/g, ' ') ?? null;
const today = '2026-12-24';

const installment: PaymentDraft = {
  amount: 20_000,
  interest: 3_333,
  paymentDate: today,
  paymentMethodId: 'cash',
  notes: '',
};

test('la parte de capital es el monto menos los intereses, al centavo', () => {
  assert.equal(capitalOf(installment), 16_667);
  assert.equal(capitalOf({ ...installment, amount: 60_000.1, interest: 9_999.05 }), 50_001.05);
  assert.equal(capitalOf({ ...installment, interest: NaN }), 20_000);
  assert.equal(capitalOf({ ...installment, amount: NaN }), 0);
});

test('un pago nuevo empieza hoy, sin intereses y sin medio de pago', () => {
  assert.deepEqual(emptyPaymentDraft(today), { amount: NaN, interest: 0, paymentDate: today, paymentMethodId: '', notes: '' });
});

test('un pago válido no tiene errores', () => {
  assert.deepEqual(paymentErrors(installment, 666_660, today), {
    amount: null,
    interest: null,
    paymentDate: null,
    paymentMethodId: null,
  });
});

test('los intereses pueden ser todo el pago, pero no más', () => {
  assert.equal(paymentErrors({ ...installment, interest: 20_000 }, 666_660, today).interest, null);
  assert.equal(
    paymentErrors({ ...installment, interest: 20_001 }, 666_660, today).interest,
    'Los intereses no pueden superar el monto del pago',
  );
});

test('el capital no pasa del monto: los intereses nunca son negativos', () => {
  assert.equal(
    paymentErrors({ ...installment, amount: 20_000, interest: -5_000 }, 666_660, today).interest,
    'Los intereses no pueden ser negativos: el capital no puede pasar del monto',
  );
});

test('la parte de capital no pasa del capital que debes', () => {
  assert.equal(
    plain(paymentErrors({ ...installment, amount: 900_000, interest: 150_000 }, 666_660, today).amount),
    'La parte de capital no puede pasar del capital que debes: $ 666.660',
  );
  assert.equal(paymentErrors({ ...installment, amount: 706_660, interest: 40_000 }, 666_660, today).amount, null);
});

test('pide el monto, la fecha y el medio, y la fecha nunca es futura', () => {
  const errors = paymentErrors({ amount: NaN, interest: 0, paymentDate: '', paymentMethodId: '', notes: '' }, 1_000, today);
  assert.deepEqual(errors, {
    amount: 'Escribe el monto del pago',
    interest: null,
    paymentDate: 'Escoge la fecha del pago',
    paymentMethodId: 'Escoge el medio de pago',
  });
  assert.equal(paymentErrors({ ...installment, paymentDate: '2026-12-26' }, 666_660, today).paymentDate, 'Puede ser pasada, nunca futura.');
});

test('el pedido lleva la nota recortada o null', () => {
  assert.deepEqual(paymentRequest({ ...installment, notes: '  Cuota del 22  ' }), {
    amount: 20_000,
    interest: 3_333,
    paymentDate: today,
    paymentMethodId: 'cash',
    notes: 'Cuota del 22',
  });
  assert.equal(paymentRequest({ ...installment, notes: '   ', interest: NaN }).notes, null);
  assert.equal(paymentRequest({ ...installment, interest: NaN }).interest, 0);
  assert.equal(paymentRequest(installment, true).payOff, true);
  assert.equal('payOff' in paymentRequest(installment), false);
});

test('editar manda solo lo que cambió', () => {
  const payment = {
    id: 'p1',
    kind: 'PAYMENT' as const,
    deleteNeedsPlan: false,
    deleteRemovesPlan: false,
    paymentDate: '2026-12-22',
    amount: 20_000,
    interest: 3_333,
    capital: 16_667,
    paymentMethod: { id: 'cash', name: 'Efectivo', type: 'CASH' as const },
    notes: null,
    receipts: [],
    createdBy: { id: 'u', name: 'Ana' },
    createdAt: '2026-12-22T10:00:00.000Z',
  };
  const draft = paymentDraftOf(payment);

  assert.deepEqual(draft, { amount: 20_000, interest: 3_333, paymentDate: '2026-12-22', paymentMethodId: 'cash', notes: '' });
  assert.deepEqual(paymentChanges(payment, draft), {});
  assert.deepEqual(paymentChanges(payment, { ...draft, interest: 5_000, notes: 'Con mora' }), { interest: 5_000, notes: 'Con mora' });
});

test('Pagar todo suma el capital que falta y los intereses', () => {
  assert.equal(payOffTotal(666_660, 40_000), 706_660);
  assert.equal(payOffTotal(983_333.5, NaN), 983_333.5);
});

test('el aviso dice el capital nuevo, o que el préstamo quedó pagado', () => {
  assert.equal(
    plain(savedPaymentText(60_000, { outstanding: 616_659, status: 'OPEN' })),
    'Pago de $ 60.000 guardado. Capital que debes: $ 616.659.',
  );
  assert.equal(
    plain(savedPaymentText(706_660, { outstanding: 0, status: 'PAID' })),
    'Pago de $ 706.660 guardado. El préstamo quedó pagado.',
  );
  assert.equal(
    plain(savedPaymentText(706_660, { outstanding: 706_660, status: 'OPEN' }, 'borrado')),
    'Pago de $ 706.660 borrado. Capital que debes: $ 706.660.',
  );
});
