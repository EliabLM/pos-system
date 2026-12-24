import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canDeleteOpeningBalance, canUndoStillOwed } from './opening-balance';
import {
  balanceAfterDiscountDelete,
  changedDiscount,
  discountEditLimit,
  discountErrors,
} from './purchase-discounts';

test('una rebaja exige un monto mayor que 0 que no pase del saldo, y un motivo', () => {
  assert.deepEqual(discountErrors({ amount: 100_000, reason: '1 caja de lenteja' }, 2_120_000), { amount: null, reason: null });
  assert.equal(discountErrors({ amount: NaN, reason: 'x' }, 500).amount, 'Escribe un monto mayor a 0.');
  assert.equal(discountErrors({ amount: 0, reason: 'x' }, 500).amount, 'Escribe un monto mayor a 0.');
  assert.equal(
    discountErrors({ amount: 2_120_000.01, reason: 'x' }, 2_120_000).amount?.replace(/\s/g, ' '),
    'No puede pasar del saldo: $ 2.120.000.',
  );
  assert.equal(discountErrors({ amount: 2_120_000, reason: 'x' }, 2_120_000).amount, null);
  assert.equal(discountErrors({ amount: 10, reason: '   ' }, 500).reason, 'Escribe el motivo de la rebaja.');
});

test('al editar, el monto llega hasta el saldo más la propia rebaja', () => {
  assert.equal(discountEditLimit({ balance: 2_120_000 }, 280_000), 2_400_000);
  assert.equal(discountEditLimit({ balance: 0.1 }, 0.2), 0.3);
});

test('borrar una rebaja devuelve su monto al saldo', () => {
  assert.equal(balanceAfterDiscountDelete({ balance: 2_120_000 }, 280_000), 2_400_000);
});

test('editar solo envía lo que cambió, con el motivo sin espacios sobrantes', () => {
  const discount = { amount: 280_000, reason: '2 bultos de arroz mojados' };

  assert.deepEqual(changedDiscount(discount, { amount: 280_000, reason: ' 2 bultos de arroz mojados ' }), {});
  assert.deepEqual(changedDiscount(discount, { amount: 300_000, reason: discount.reason }), { amount: 300_000 });
  assert.deepEqual(changedDiscount(discount, { amount: 280_000, reason: 'Caja rota' }), { reason: 'Caja rota' });
});

test('un saldo inicial con pagos o rebajas no se borra y una marca con rebajas no se deshace', () => {
  assert.equal(canDeleteOpeningBalance({ payments: [], discounts: [] }), true);
  assert.equal(canDeleteOpeningBalance({ payments: [{}], discounts: [] }), false);
  assert.equal(canDeleteOpeningBalance({ payments: [], discounts: [{}] }), false);
  assert.equal(canUndoStillOwed({ stillOwed: true, payments: [], discounts: [] }), true);
  assert.equal(canUndoStillOwed({ stillOwed: true, payments: [], discounts: [{}] }), false);
});
