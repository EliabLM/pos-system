import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatPurchaseMoney } from './purchase-payments';
import { canUndoStillOwed, changedOpeningBalance, openingBalanceErrors, openingBalanceTitle } from './opening-balance';

const TODAY = '2026-12-24';

test('el saldo inicial pide un monto mayor que 0 y una fecha que no sea futura', () => {
  assert.deepEqual(openingBalanceErrors({ amount: 0, date: '2026-12-30' }, TODAY), {
    amount: 'Escribe un monto mayor que 0.',
    date: 'La fecha no puede ser futura.',
  });
  assert.deepEqual(openingBalanceErrors({ amount: NaN, date: '' }, TODAY), {
    amount: 'Escribe un monto mayor que 0.',
    date: 'Escoge la fecha del saldo.',
  });
  assert.deepEqual(openingBalanceErrors({ amount: 450_000, date: TODAY }, TODAY), { amount: null, date: null });
});

test('al editarlo, el monto no baja de lo ya pagado', () => {
  assert.deepEqual(openingBalanceErrors({ amount: 199_999.99, date: '2026-11-30' }, TODAY, 200_000), {
    amount: `No puede bajar de lo ya pagado: ${formatPurchaseMoney(200_000)}.`,
    date: null,
  });
  assert.equal(openingBalanceErrors({ amount: 200_000, date: '2026-11-30' }, TODAY, 200_000).amount, null);
});

test('la edición manda solo lo que cambió', () => {
  const balance = { total: 450_000, balanceDate: '2026-11-30', notes: 'Factura de noviembre' };

  assert.deepEqual(changedOpeningBalance(balance, { amount: 450_000, date: '2026-11-30', notes: ' Factura de noviembre ' }), {});
  assert.deepEqual(changedOpeningBalance(balance, { amount: 500_000, date: '2026-11-28', notes: '' }), {
    amount: 500_000,
    date: '2026-11-28',
    notes: null,
  });
});

test('el título de un saldo inicial es su fecha', () => {
  assert.equal(openingBalanceTitle('2026-11-30'), 'Saldo inicial · 30 nov 2026');
});

test('Ya no la debo solo aparece en una compra marcada y sin pagos', () => {
  assert.equal(canUndoStillOwed({ stillOwed: true, payments: [] }), true);
  assert.equal(canUndoStillOwed({ stillOwed: true, payments: [{ id: 'p1' }] }), false);
  assert.equal(canUndoStillOwed({ stillOwed: false, payments: [] }), false);
});
