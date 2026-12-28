import { describe, expect, it } from 'vitest';
import { writtenOffSummaryOf } from '@pos/core/written-off-figures';

describe('las cifras de un saldo perdido', () => {
  it('las tarjetas suman las filas', () => {
    expect(
      writtenOffSummaryOf([
        { kind: 'SALE', lost: 80_000, recovered: 0, stillLost: 80_000 },
        { kind: 'SALE', lost: 60_000, recovered: 0, stillLost: 60_000 },
        { kind: 'OPENING_BALANCE', lost: 120_000, recovered: 20_000, stillLost: 100_000 },
      ]),
    ).toEqual({ count: 3, salesCount: 2, openingBalancesCount: 1, lost: 260_000, recovered: 20_000, stillLost: 240_000 });
    expect(writtenOffSummaryOf([])).toEqual({ count: 0, salesCount: 0, openingBalancesCount: 0, lost: 0, recovered: 0, stillLost: 0 });
  });
});
