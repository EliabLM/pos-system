import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allocationNote, allocationTitle, balanceChanged, conflictAmount, paymentTargetText, splitSavedText } from './split-payment';

const plain = (text: string) => text.replace(/\s/g, ' ');

const line = (overrides: Partial<Parameters<typeof allocationNote>[0]> = {}) => ({
  plan: true,
  installmentsCovered: 0,
  installmentsPending: 0,
  installmentsPaid: 0,
  installmentsLeft: 0,
  ...overrides,
});

test('cada línea del reparto dice qué cuotas cubre, o que no tiene plan', () => {
  assert.equal(allocationNote(line({ plan: false })), 'Sin plan');
  assert.equal(allocationNote(line({ installmentsCovered: 4, installmentsPending: 4 })), 'Cubre las 4 cuotas');
  assert.equal(allocationNote(line({ installmentsCovered: 1, installmentsPending: 1 })), 'Cubre la cuota');
  assert.equal(allocationNote(line({ installmentsCovered: 3, installmentsPending: 3, installmentsPaid: 1 })), 'Cubre las 3 cuotas que faltan');
  assert.equal(allocationNote(line({ installmentsCovered: 1, installmentsPending: 1, installmentsPaid: 2 })), 'Cubre la cuota que falta');
  assert.equal(allocationNote(line({ installmentsCovered: 1, installmentsPending: 3, installmentsLeft: 2 })), 'Cubre 1 de las 3 cuotas que faltan');
  assert.equal(allocationNote(line({ installmentsCovered: 0, installmentsPending: 2, installmentsLeft: 2 })), 'Abona a la próxima cuota');
});

test('un pago anterior a la primera cuota dice que baja la deuda y recorta las últimas', () => {
  assert.equal(
    allocationNote(line({ installmentsCovered: 0, installmentsPending: 2, installmentsLeft: 1 })),
    'Baja la deuda y recorta las últimas cuotas',
  );
});

test('una compra se nombra con su número y día; un saldo inicial, con su día', () => {
  assert.equal(
    allocationTitle({ kind: 'PURCHASE', purchaseNumber: 'C-0214', purchaseDate: '2026-12-12T05:00:00.000Z', balanceDate: null }),
    'C-0214 · 12 dic',
  );
  assert.equal(
    allocationTitle({ kind: 'OPENING_BALANCE', purchaseNumber: 'SALDO-1', purchaseDate: '2026-11-30T05:00:00.000Z', balanceDate: '2026-11-30' }),
    'Saldo inicial · 30 nov',
  );
});

test('al guardar dice cuántos pagos quedaron y el saldo nuevo', () => {
  assert.equal(plain(splitSavedText({ payments: [{}, {}], balance: 270_000 })), 'Pago registrado: 2 pagos, uno en cada compra. Saldo: $ 270.000.');
  assert.equal(plain(splitSavedText({ payments: [{}], balance: 0 })), 'Pago registrado. Saldo: $ 0.');
});

test('en la lista de pagos, un pago repartido lo dice', () => {
  const payment = { advance: false, split: true, kind: 'PURCHASE' as const, balanceDate: null, purchaseNumber: 'C-0214' };
  assert.equal(paymentTargetText(payment), 'C-0214 (repartido)');
  assert.equal(paymentTargetText({ ...payment, kind: 'OPENING_BALANCE', balanceDate: '2026-11-30' }), 'Saldo inicial 30 nov (repartido)');
  assert.equal(paymentTargetText({ ...payment, split: false }), 'C-0214');
  assert.equal(paymentTargetText({ ...payment, split: false, advance: true, purchaseNumber: 'C-0221' }), 'Anticipo C-0221');
});

test('el saldo cambió si el nuevo es distinto del que se tenía', () => {
  assert.equal(balanceChanged(2_570_000, 2_240_000), true);
  assert.equal(balanceChanged(2_570_000, 2_570_000), false);
  assert.equal(balanceChanged(2_570_000, undefined), false);
});

test('si el reparto cambió y el saldo bajó del monto, el monto queda en el saldo nuevo', () => {
  assert.equal(conflictAmount(2_300_000, 1_970_000), 1_970_000);
  assert.equal(conflictAmount(600_000, 1_970_000), 600_000);
});
