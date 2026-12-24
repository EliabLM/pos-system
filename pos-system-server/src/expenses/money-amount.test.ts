import { describe, expect, it } from 'vitest';
import {
  AMOUNT_DECIMALS_MESSAGE,
  AMOUNT_MESSAGE,
  AMOUNT_TOO_LARGE_MESSAGE,
  amountInCents,
} from '@pos/core/money-amount';

const rejected = (amount: number) => {
  try {
    amountInCents(amount);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return null;
};

describe('amountInCents', () => {
  it.each([
    [9_000_000_000.12, 900_000_000_012],
    [9_999_999_999.99, 999_999_999_999],
    [8_999_999_999.99, 899_999_999_999],
    [10.12, 1012],
    [0.01, 1],
    [0.1, 10],
    [80_000, 8_000_000],
    [1005, 100_500],
  ])('acepta %s como %s centavos', (amount, cents) => {
    expect(amountInCents(amount)).toBe(cents);
  });

  it('acepta la suma 0,1 + 0,2 al redondearla a dos decimales', () => {
    expect(amountInCents(Number((0.1 + 0.2).toFixed(2)))).toBe(30);
  });

  it.each([[10.123], [10.005], [0.1 + 0.2], [9_000_000_000.123], [0.001]])('rechaza %s por decimales', (amount) => {
    expect(rejected(amount)).toBe(AMOUNT_DECIMALS_MESSAGE);
  });

  it.each([[0], [-1], [-0.01], [Number.NaN], [Number.POSITIVE_INFINITY]])('rechaza %s por no ser mayor a 0', (amount) => {
    expect(rejected(amount)).toBe(AMOUNT_MESSAGE);
  });

  it.each([[10_000_000_000], [10_000_000_000.01]])('rechaza %s por pasar del máximo', (amount) => {
    expect(rejected(amount)).toBe(AMOUNT_TOO_LARGE_MESSAGE);
  });
});
