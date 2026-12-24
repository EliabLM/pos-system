import { RuleError } from './errors.js';

export const AMOUNT_MESSAGE = 'El monto debe ser mayor a 0';
export const AMOUNT_TOO_LARGE_MESSAGE = 'El monto no puede pasar de 9.999.999.999,99';
export const AMOUNT_DECIMALS_MESSAGE = 'El monto admite como mucho dos decimales';

const MAX_CENTS = 999_999_999_999;

export function amountInCents(amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) throw new RuleError('INVALID', AMOUNT_MESSAGE);
  if (amount > MAX_CENTS / 100) throw new RuleError('INVALID', AMOUNT_TOO_LARGE_MESSAGE);
  const fixed = amount.toFixed(2);
  if (Number(fixed) !== amount) throw new RuleError('INVALID', AMOUNT_DECIMALS_MESSAGE);
  return Number(fixed.replace('.', ''));
}
