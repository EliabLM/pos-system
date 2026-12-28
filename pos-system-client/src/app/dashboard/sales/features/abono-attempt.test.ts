import assert from 'node:assert/strict';
import { test } from 'node:test';
import { abonoFailureOf, bodyToSend, frozenAfter } from '../../accounts-receivable/features/split-abono';
import { abonoAttemptOf, type AbonoAttempt } from './abono-attempt';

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
