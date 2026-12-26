import assert from 'node:assert/strict';
import { test } from 'node:test';
import { receiveBody, receivesPayment, receiveErrors, receivedMessage, owingSummary, type ReceiveDraft } from './receive-payment';

const day = (value: string) => value;
const plain = (value: string) => value.replace(/\s/g, ' ');
const NONE: ReceiveDraft['plan'] = null;

const owing = (patch: Partial<ReceiveDraft> = {}): ReceiveDraft => ({
  mode: 'owing',
  methodId: 'cash',
  initial: null,
  plan: NONE,
  ...patch,
});
const plan = { frequency: 'WEEKLY' as const, installmentAmount: 100_000, firstDate: '2026-12-31' };

test('pagada completa envía solo el medio de pago: el servidor cobra lo que falta', () => {
  assert.deepEqual(receiveBody({ mode: 'full', methodId: 'cash', initial: null, plan: NONE }), { payment: { paymentMethodId: 'cash' } });
});

test('queda debiendo sin pago ni plan no envía nada', () => {
  assert.equal(receiveBody(owing()), undefined);
});

test('queda debiendo con pago inicial y plan envía los dos', () => {
  assert.deepEqual(
    receiveBody(owing({ initial: { amount: 111_200, methodId: 'transfer' }, plan })),
    {
      payment: { paymentMethodId: 'transfer', amount: 111_200 },
      plan: { frequency: 'WEEKLY', installmentAmount: 100_000, firstDate: '2026-12-31' },
    },
  );
});

test('un plan de una sola vez no envía valor de cuota', () => {
  assert.deepEqual(receiveBody(owing({ plan: { frequency: 'ONCE', installmentAmount: null, firstDate: '2027-01-15' } })), {
    plan: { frequency: 'ONCE', firstDate: '2027-01-15' },
  });
});

test('con los anticipos cubriendo todo no se envía nada, aunque el borrador tenga algo', () => {
  assert.equal(receiveBody({ mode: 'full', methodId: 'cash', initial: null, plan: NONE }, 0), undefined);
});

test('pagada completa exige el medio de pago', () => {
  assert.equal(receiveErrors({ mode: 'full', methodId: '', initial: null, plan: NONE }, 311_200).method, 'Escoge el medio de pago.');
  assert.equal(receiveErrors({ mode: 'full', methodId: 'cash', initial: null, plan: NONE }, 311_200).method, null);
});

test('el pago inicial no puede pasar de lo que falta', () => {
  const errors = receiveErrors(owing({ initial: { amount: 400_000, methodId: 'transfer' } }), 311_200);
  assert.equal(plain(errors.initialAmount ?? ''), 'No puede pasar de lo que falta: $ 311.200.');
  assert.equal(receiveErrors(owing({ initial: { amount: 311_200, methodId: 'transfer' } }), 311_200).initialAmount, null);
  assert.equal(receiveErrors(owing({ initial: { amount: NaN, methodId: 'transfer' } }), 311_200).initialAmount, 'Escribe el monto del pago inicial.');
  assert.equal(receiveErrors(owing({ initial: { amount: 1, methodId: '' } }), 311_200).initialMethod, 'Escoge el medio de pago.');
});

test('el plan cubre lo que queda después del pago inicial: con el pago inicial completo no hay plan', () => {
  const full = receiveErrors(owing({ initial: { amount: 311_200, methodId: 'cash' }, plan }), 311_200);
  assert.equal(full.plan, 'El pago inicial cubre todo lo que falta: no queda saldo para un plan.');
  const ok = receiveErrors(owing({ initial: { amount: 111_200, methodId: 'cash' }, plan }), 311_200);
  assert.equal(ok.plan, null);
  assert.equal(ok.installmentAmount, null);
});

test('el plan valida cuota, primera fecha y el tope de cuotas sobre lo que queda', () => {
  assert.equal(receiveErrors(owing({ plan: { ...plan, installmentAmount: NaN } }), 311_200).installmentAmount, 'Escribe un valor de cuota mayor a 0.');
  assert.equal(receiveErrors(owing({ plan: { ...plan, firstDate: '' } }), 311_200).firstDate, 'Escoge la primera fecha.');
  assert.equal(
    receiveErrors(owing({ plan: { ...plan, installmentAmount: 1_000 } }), 311_200).installmentAmount,
    'Serían más de 120 cuotas: sube el valor de la cuota.',
  );
});

test('el resumen dice cuánto quedas debiendo y en cuántas cuotas', () => {
  const summary = owingSummary(owing({ initial: { amount: 111_200, methodId: 'cash' }, plan }), 311_200, day);
  assert.equal(plain(summary?.title ?? ''), 'Quedas debiendo $ 200.000 en 2 cuotas');
  assert.equal(plain(summary?.detail ?? ''), '2026-12-31: $ 100.000 · 2027-01-07: $ 100.000');
  assert.equal(plain(owingSummary(owing(), 311_200, day)?.title ?? ''), 'Quedas debiendo $ 311.200');
  assert.equal(owingSummary(owing({ initial: { amount: 311_200, methodId: 'cash' } }), 311_200, day), null);
});

test('el resumen de muchas cuotas muestra las primeras tres y cuenta el resto', () => {
  const summary = owingSummary(owing({ plan: { ...plan, installmentAmount: 50_000 } }), 311_200, day);
  assert.equal(plain(summary?.title ?? ''), 'Quedas debiendo $ 311.200 en 7 cuotas');
  assert.equal(plain(summary?.detail ?? ''), '2026-12-31: $ 50.000 · 2027-01-07: $ 50.000 · 2027-01-14: $ 50.000 · y 4 más');
});

test('el aviso al terminar dice qué quedó debiendo', () => {
  const base = { balance: 200_000, paymentStatus: 'OWING' as const, nextInstallment: { dueDate: '2026-12-31', amount: 100_000 }, installments: [{}, {}] };
  assert.equal(plain(receivedMessage(base, day)), 'Quedas debiendo $ 200.000 en 2 cuotas; la primera el 2026-12-31.');
  assert.equal(
    plain(receivedMessage({ balance: 311_200, paymentStatus: 'OWING', nextInstallment: null, installments: [] }, day)),
    'Quedas debiendo $ 311.200.',
  );
  assert.equal(receivedMessage({ balance: 0, paymentStatus: 'PAID', nextInstallment: null, installments: [] }, day), 'La compra quedó pagada.');
});

test('al recibir, solo hay pago que respaldar si se paga hoy lo que falta o si hay pago inicial', () => {
  const full: ReceiveDraft = { mode: 'full', methodId: 'cash', initial: null, plan: NONE };
  assert.equal(receivesPayment(full, 311_200), true);
  assert.equal(receivesPayment(full, 0), false);
  assert.equal(receivesPayment(owing(), 311_200), false);
  assert.equal(receivesPayment(owing({ initial: { amount: 111_200, methodId: 'transfer' } }), 311_200), true);
  assert.equal(
    receivesPayment(owing({ plan: { frequency: 'ONCE', installmentAmount: null, firstDate: '2027-01-15' } }), 311_200),
    false,
  );
});
