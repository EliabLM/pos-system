import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  dueLineText,
  moreLinesText,
  overdueHint,
  todayHint,
  upcomingHint,
  type DueLineView,
} from './loan-due-text';

const plain = (text: string) => text.replace(/\s/g, ' ');

const efrain: DueLineView = {
  loanId: 'a',
  lender: 'Don Efraín Rojas',
  frequency: 'DAILY',
  count: 8,
  amount: 160_000,
  installmentAmount: 20_000,
  firstDate: '2026-12-24',
  lastDate: '2026-12-31',
};

test('el préstamo diario de $20.000 se dice en una línea: cuántas cuotas, de cuánto y de qué día a qué día', () => {
  assert.equal(plain(dueLineText(efrain)), 'Don Efraín Rojas · 8 cuotas diarias de $ 20.000, del 24 al 31 dic');
});

test('al cruzar de mes el rango dice el mes en las dos fechas', () => {
  const line = { ...efrain, firstDate: '2026-12-26', lastDate: '2027-01-02' };
  assert.equal(plain(dueLineText(line)), 'Don Efraín Rojas · 8 cuotas diarias de $ 20.000, del 26 dic al 2 ene');
});

test('una sola cuota se dice con su día, en singular', () => {
  const monthly: DueLineView = {
    ...efrain,
    lender: 'Financiera Monteverde',
    frequency: 'MONTHLY',
    count: 1,
    amount: 1_000_000,
    installmentAmount: 1_000_000,
    firstDate: '2026-12-28',
    lastDate: '2026-12-28',
  };
  assert.equal(plain(dueLineText(monthly)), 'Financiera Monteverde · 1 cuota mensual de $ 1.000.000, el 28 dic');
});

test('si las cuotas no valen lo mismo no se inventa un valor y se dice la suma', () => {
  const line = { ...efrain, installmentAmount: null, amount: 150_000 };
  assert.equal(plain(dueLineText(line)), 'Don Efraín Rojas · 8 cuotas diarias, del 24 al 31 dic');
});

test('lo vencido con un préstamo dice de quién y con varios dice cuántos', () => {
  const overdue = { ...efrain, count: 2, amount: 40_000, firstDate: '2026-12-22', lastDate: '2026-12-23' };
  assert.equal(overdueHint({ amount: 40_000, count: 2, lines: [overdue] }), '2 cuotas de Don Efraín Rojas');
  assert.equal(overdueHint({ amount: 20_000, count: 1, lines: [{ ...overdue, count: 1 }] }), '1 cuota de Don Efraín Rojas');
  assert.equal(
    overdueHint({ amount: 90_000, count: 5, lines: [overdue, { ...overdue, loanId: 'b', lender: 'Marta' }] }),
    '5 cuotas de 2 préstamos',
  );
  assert.equal(overdueHint({ amount: 0, count: 0, lines: [] }), 'Nada vencido');
});

test('la cuota de hoy cuenta en singular, plural o ninguna', () => {
  assert.equal(todayHint(1), '1 cuota');
  assert.equal(todayHint(2), '2 cuotas');
  assert.equal(todayHint(0), 'Ninguna cuota');
});

test('los próximos 7 días dicen la cadencia si es una sola y que hoy está incluida', () => {
  assert.equal(upcomingHint({ count: 8, lines: [efrain] }, 1), '8 cuotas diarias, hoy incluida');
  assert.equal(upcomingHint({ count: 8, lines: [efrain] }, 0), '8 cuotas diarias');
  assert.equal(upcomingHint({ count: 1, lines: [{ ...efrain, count: 1 }] }, 0), '1 cuota diaria');
  assert.equal(
    upcomingHint({ count: 9, lines: [efrain, { ...efrain, loanId: 'b', frequency: 'MONTHLY', count: 1 }] }, 1),
    '9 cuotas, hoy incluida',
  );
  assert.equal(upcomingHint({ count: 0, lines: [] }, 0), 'Ninguna cuota');
});

test('con más líneas de las que caben dice cuántos préstamos faltan', () => {
  assert.equal(moreLinesText(1), 'y 1 préstamo más');
  assert.equal(moreLinesText(3), 'y 3 préstamos más');
});
