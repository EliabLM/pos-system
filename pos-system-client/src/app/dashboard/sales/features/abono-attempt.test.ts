import assert from 'node:assert/strict';
import { test } from 'node:test';
import { abonoFailureOf, bodyToSend, frozenAfter } from '../../accounts-receivable/features/split-abono';
import { IdempotencyKeys } from '@/lib/api/idempotency';
import { abonoAttemptOf, canCloseAbonoDialog, discardAfterReread, type AbonoAttempt } from './abono-attempt';

const form = { methodId: 'm1', amount: 50_000, reference: '', notes: '' };
const payment = { id: 'p1', amount: 50_000, reference: null, notes: null, paymentMethodName: 'Efectivo' };

test('un abono nuevo manda el medio, el monto y null donde no hay texto', () => {
  assert.deepEqual(abonoAttemptOf(undefined, { ...form, reference: 'R-1' }), {
    kind: 'create',
    abono: { paymentMethodId: 'm1', amount: 50_000, reference: 'R-1', notes: null },
  });
});

test('corregir un abono manda su id y solo monto, referencia y notas', () => {
  assert.deepEqual(abonoAttemptOf(payment, { ...form, amount: 45_000, notes: 'ajuste' }), {
    kind: 'update',
    paymentId: 'p1',
    changes: { amount: 45_000, reference: null, notes: 'ajuste' },
  });
});

test('sin monto válido, o sin medio en un abono nuevo, no hay intento', () => {
  assert.equal(abonoAttemptOf(undefined, { ...form, amount: undefined }), null);
  assert.equal(abonoAttemptOf(undefined, { ...form, amount: 0 }), null);
  assert.equal(abonoAttemptOf(undefined, { ...form, methodId: '' }), null);
  assert.equal(abonoAttemptOf(payment, { ...form, methodId: '' })?.kind, 'update');
});

test('tras un fallo de red el intento queda congelado y reintentar manda el mismo cuerpo aunque el formulario cambie', () => {
  const sent = abonoAttemptOf(undefined, form) as AbonoAttempt;
  const frozen = frozenAfter(abonoFailureOf(null, ''), sent);
  const edited = abonoAttemptOf(undefined, { ...form, amount: 60_000 }) as AbonoAttempt;

  assert.equal(bodyToSend(frozen, edited), sent);
});

test('un rechazo del servidor descarta el intento y el siguiente usa lo que se escribió', () => {
  const sent = abonoAttemptOf(undefined, form) as AbonoAttempt;
  const edited = abonoAttemptOf(undefined, { ...form, amount: 10_000 }) as AbonoAttempt;
  const frozen = frozenAfter(abonoFailureOf(422, 'El abono supera el saldo'), sent);

  assert.equal(frozen, null);
  assert.equal(bodyToSend(frozen, edited), edited);
});

test('descartar relee primero y solo entonces suelta la clave', async () => {
  const order: string[] = [];
  const discarded = await discardAfterReread(
    async () => void order.push('relee'),
    () => void order.push('suelta'),
  );

  assert.equal(discarded, true);
  assert.deepEqual(order, ['relee', 'suelta']);
});

test('si la relectura falla, el intento sigue congelado y la clave no se suelta', async () => {
  let released = false;
  const discarded = await discardAfterReread(
    () => Promise.reject(new Error('sin red')),
    () => {
      released = true;
    },
  );

  assert.equal(discarded, false);
  assert.equal(released, false);
});

test('un intento descartado y repetido igual lleva otra clave; sin descartar, la misma', () => {
  const keys = new IdempotencyKeys();
  const body = { paymentMethodId: 'm1', amount: 20_000, reference: null, notes: null };
  const first = keys.keyFor(body);

  assert.equal(keys.keyFor({ ...body }), first);
  keys.settle();
  assert.notEqual(keys.keyFor({ ...body }), first);
});

test('con el intento congelado o enviándose no se puede cerrar el diálogo', () => {
  assert.equal(canCloseAbonoDialog({ frozen: true, pending: false }), false);
  assert.equal(canCloseAbonoDialog({ frozen: false, pending: true }), false);
  assert.equal(canCloseAbonoDialog({ frozen: false, pending: false }), true);
});

test('401, 403 y 429 en un reintento siguen siendo duda; en un primer envío son un rechazo', () => {
  for (const status of [401, 403, 429]) {
    assert.equal(abonoFailureOf(status, '', true), 'network');
    assert.equal(abonoFailureOf(status, '', false), 'rejected');
  }
  assert.equal(abonoFailureOf(422, 'Monto inválido', true), 'rejected');
});
