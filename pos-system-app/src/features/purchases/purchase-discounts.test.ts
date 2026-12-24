import { describe, expect, it } from 'vitest';

import { balanceAfterDiscountDelete, changedDiscount, discountEditLimit, discountErrors } from './purchase-discounts';

describe('validar una rebaja', () => {
  it('pide un monto mayor que 0 que no pase del saldo, y el motivo', () => {
    expect(discountErrors({ amount: 280_000, reason: '2 pares malos' }, 2_120_000)).toEqual({ amount: null, reason: null });
    expect(discountErrors({ amount: NaN, reason: ' ' }, 2_120_000)).toEqual({
      amount: 'Escribe un monto mayor a 0.',
      reason: 'Escribe el motivo de la rebaja.',
    });
    expect(discountErrors({ amount: 2_120_001, reason: 'x' }, 2_120_000).amount).toMatch(
      /^No puede pasar del saldo: \$\s2\.120\.000\.$/,
    );
  });
});

describe('tope y saldo de una rebaja', () => {
  it('al editar el tope es el saldo más la propia rebaja y al borrar el saldo la recupera', () => {
    expect(discountEditLimit({ balance: 2_120_000 }, 280_000)).toBe(2_400_000);
    expect(balanceAfterDiscountDelete({ balance: 2_120_000 }, 280_000)).toBe(2_400_000);
  });

  it('manda solo lo que cambia', () => {
    const discount = { amount: 280_000, reason: '2 pares malos' };
    expect(changedDiscount(discount, discount)).toEqual({});
    expect(changedDiscount(discount, { amount: 100_000, reason: ' 2 pares malos ' })).toEqual({ amount: 100_000 });
    expect(changedDiscount(discount, { amount: 280_000, reason: '3 pares' })).toEqual({ reason: '3 pares' });
  });
});
