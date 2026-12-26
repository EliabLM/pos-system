import { describe, expect, it } from 'vitest';
import { loanFigures, loansSummary } from '@pos/core/loan-figures';

describe('loanFigures', () => {
  it('con $10.000.000 prestados y $9.800.000 entregados se deben $10.000.000 y se descontaron $200.000', () => {
    expect(loanFigures({ principal: 10_000_000, disbursedAmount: 9_800_000 })).toEqual({
      capitalPaid: 0,
      interestPaid: 0,
      discounted: 0,
      outstanding: 10_000_000,
      deducted: 200_000,
      status: 'OPEN',
    });
  });

  it('sin entrada no hay nada descontado', () => {
    expect(loanFigures({ principal: 1_500_000, disbursedAmount: null })).toMatchObject({ outstanding: 1_500_000, deducted: 0 });
  });

  it('el capital pendiente es el capital menos la parte de capital de los pagos y las rebajas, al centavo', () => {
    const figures = loanFigures({
      principal: 1_000_000,
      disbursedAmount: null,
      payments: [
        { amount: 20_000, interest: 3_333 },
        { amount: 20_000, interest: 3_333 },
        { amount: 60_000, interest: 9_998.5 },
      ],
      discounts: [0.5],
    });

    expect(figures).toMatchObject({
      capitalPaid: 83_335.5,
      interestPaid: 16_664.5,
      discounted: 0.5,
      outstanding: 916_664,
      status: 'OPEN',
    });
  });

  it('un pago que fue todo de intereses no baja el capital', () => {
    const figures = loanFigures({ principal: 10_000_000, disbursedAmount: null, payments: [{ amount: 300_000, interest: 300_000 }] });

    expect(figures).toMatchObject({ capitalPaid: 0, interestPaid: 300_000, outstanding: 10_000_000, status: 'OPEN' });
  });

  it('queda pagado cuando el capital llega a cero', () => {
    const figures = loanFigures({ principal: 3_000_000, disbursedAmount: null, payments: [{ amount: 2_600_000, interest: 100_000 }], discounts: [500_000] });

    expect(figures).toMatchObject({ outstanding: 0, status: 'PAID' });
  });
});

describe('loansSummary', () => {
  it('suma lo que se debe de los abiertos y cuenta abiertos y pagados', () => {
    const open = loanFigures({ principal: 5_833_335, disbursedAmount: null });
    const other = loanFigures({ principal: 10_000_000, disbursedAmount: null });
    const paid = loanFigures({ principal: 3_000_000, disbursedAmount: null, payments: [{ amount: 3_000_000, interest: 0 }] });

    expect(loansSummary([open, other, paid])).toEqual({ outstanding: 15_833_335, open: 2, paid: 1 });
  });
});
