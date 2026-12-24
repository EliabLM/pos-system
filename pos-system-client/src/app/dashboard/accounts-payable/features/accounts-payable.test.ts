import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  countText,
  debtPlanText,
  debtStateOf,
  nextDueText,
  paidAndDiscounted,
  shortDay,
  upcomingText,
} from './accounts-payable';

const plain = (text: string) => text.replace(/\s/g, ' ');

test('el día corto lleva el mes abreviado y, si se pide, el año', () => {
  assert.equal(shortDay('2026-12-26'), '26 dic');
  assert.equal(shortDay('2027-01-05'), '5 ene');
  assert.equal(shortDay('2026-12-12', true), '12 dic 2026');
});

test('los próximos 7 días dicen de qué día a qué día y que no incluyen lo vencido', () => {
  assert.equal(upcomingText({ from: '2026-12-24', to: '2026-12-31' }), 'Del 24 al 31 dic · sin lo vencido');
  assert.equal(upcomingText({ from: '2026-12-28', to: '2027-01-04' }), 'Del 28 dic al 4 ene · sin lo vencido');
});

test('los proveedores se cuentan en singular y plural', () => {
  assert.equal(countText(1), '1 proveedor');
  assert.equal(countText(4), '4 proveedores');
});

test('la próxima fecha dice cuánto y cuándo; sin cuotas por venir, Sin plan o una raya si ya hay vencido', () => {
  assert.equal(plain(nextDueText({ overdue: 600_000, next: { dueDate: '2026-12-26', amount: 600_000 } })), '26 dic · $ 600.000');
  assert.equal(nextDueText({ overdue: 0, next: null }), 'Sin plan');
  assert.equal(nextDueText({ overdue: 280_000, next: null }), '—');
});

test('el estado de lo que se debe es Vencida si hay algo vencido y Con saldo si no', () => {
  assert.equal(debtStateOf({ overdue: 1 }).label, 'Vencida');
  assert.equal(debtStateOf({ overdue: 0 }).label, 'Con saldo');
});

test('el plan se resume en una línea y un saldo inicial suma su nota', () => {
  const weekly = { frequency: 'WEEKLY' as const, installmentAmount: 600_000, firstDate: '2026-12-19' };
  const once = { frequency: 'ONCE' as const, installmentAmount: null, firstDate: '2026-12-30' };
  const text = (debt: Parameters<typeof debtPlanText>[0]) => plain(debtPlanText(debt));
  assert.equal(text({ plan: weekly, notes: null, kind: 'PURCHASE' }), 'Plan: $ 600.000 cada semana');
  assert.equal(text({ plan: once, notes: null, kind: 'PURCHASE' }), 'Plan: una sola vez, el 30 dic');
  assert.equal(text({ plan: null, notes: null, kind: 'PURCHASE' }), 'Sin plan');
  assert.equal(
    text({ plan: null, notes: 'Factura de noviembre, antes de POS', kind: 'OPENING_BALANCE' }),
    'Factura de noviembre, antes de POS · sin plan',
  );
});

test('lo pagado y las rebajas se suman sin errores de coma flotante', () => {
  assert.equal(paidAndDiscounted({ paid: 240_000, discounted: 50_000 }), 290_000);
  assert.equal(paidAndDiscounted({ paid: 0.1, discounted: 0.2 }), 0.3);
});
