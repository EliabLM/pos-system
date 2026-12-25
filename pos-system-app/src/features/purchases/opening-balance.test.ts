import { describe, expect, it } from 'vitest';

import {
  canDeleteOpeningBalance,
  canUndoStillOwed,
  changedOpeningBalance,
  openingBalanceErrors,
  openingBalanceTitle,
  purchaseName,
} from './opening-balance';

describe('validar un saldo inicial', () => {
  it('pide un monto mayor que 0 y una fecha que no sea futura', () => {
    expect(openingBalanceErrors({ amount: 450_000, date: '2026-11-30' }, '2026-12-24')).toEqual({ amount: null, date: null });
    expect(openingBalanceErrors({ amount: 0, date: '2026-12-30' }, '2026-12-24')).toEqual({
      amount: 'Escribe un monto mayor que 0.',
      date: 'La fecha no puede ser futura.',
    });
    expect(openingBalanceErrors({ amount: NaN, date: '' }, '2026-12-24')).toEqual({
      amount: 'Escribe un monto mayor que 0.',
      date: 'Escoge la fecha del saldo.',
    });
  });

  it('al editar el monto no baja de lo ya pagado, al centavo', () => {
    expect(openingBalanceErrors({ amount: 99_999.99, date: '2026-11-30' }, '2026-12-24', 100_000).amount).toMatch(
      /^No puede bajar de lo ya pagado: \$\s100\.000\.$/,
    );
    expect(openingBalanceErrors({ amount: 100_000, date: '2026-11-30' }, '2026-12-24', 100_000).amount).toBeNull();
  });
});

describe('qué cambia al editar un saldo inicial', () => {
  const balance = { total: 450_000, balanceDate: '2026-11-30', notes: 'Factura de noviembre' };

  it('manda solo lo que cambia', () => {
    expect(changedOpeningBalance(balance, { amount: 450_000, date: '2026-11-30', notes: 'Factura de noviembre' })).toEqual({});
    expect(changedOpeningBalance(balance, { amount: 400_000, date: '2026-11-30', notes: ' Factura de noviembre ' })).toEqual({ amount: 400_000 });
    expect(changedOpeningBalance(balance, { amount: 450_000, date: '2026-11-28', notes: 'Factura de noviembre' })).toEqual({ date: '2026-11-28' });
    expect(changedOpeningBalance(balance, { amount: 450_000, date: '2026-11-30', notes: '  ' })).toEqual({ notes: null });
  });
});

describe('nombres y bloqueos', () => {
  it('un saldo inicial se llama por su fecha y no por SALDO-…', () => {
    expect(openingBalanceTitle('2026-11-30')).toBe('Saldo inicial · 30 nov');
    expect(purchaseName({ kind: 'OPENING_BALANCE', purchaseNumber: 'SALDO-20261130-0001', balanceDate: '2026-11-30' })).toEqual({
      reference: 'Saldo inicial · 30 nov',
      subject: 'El saldo inicial',
      balanceOf: 'Lo que falta del saldo inicial del 30 nov',
    });
    expect(purchaseName({ kind: 'PURCHASE', purchaseNumber: 'C-0198', balanceDate: null })).toEqual({
      reference: 'C-0198',
      subject: 'La compra',
      balanceOf: 'El saldo de C-0198',
    });
  });

  it('Ya no la debo y Borrar solo se ofrecen sin pagos ni rebajas', () => {
    expect(canUndoStillOwed({ stillOwed: true, payments: [], discounts: [] })).toBe(true);
    expect(canUndoStillOwed({ stillOwed: false, payments: [], discounts: [] })).toBe(false);
    expect(canUndoStillOwed({ stillOwed: true, payments: [{}], discounts: [] })).toBe(false);
    expect(canUndoStillOwed({ stillOwed: true, payments: [], discounts: [{}] })).toBe(false);
    expect(canDeleteOpeningBalance({ payments: [], discounts: [] })).toBe(true);
    expect(canDeleteOpeningBalance({ payments: [{}], discounts: [] })).toBe(false);
    expect(canDeleteOpeningBalance({ payments: [], discounts: [{}] })).toBe(false);
  });
});
