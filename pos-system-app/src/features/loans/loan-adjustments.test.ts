import { describe, expect, it } from 'vitest';

import { planFor } from '../../../test/stubs/fake-api';
import {
  adjustmentErrors,
  adjustmentRequest,
  emptyAdjustmentDraft,
  leftAfter,
  remainingPlanDraft,
  undoPlanDraft,
  type AdjustmentDraft,
} from './loan-adjustments';

const TODAY = '2026-12-24';
const nb = (text: string | null) => text?.replaceAll('\u00a0', ' ') ?? null;

const exampleB = planFor(
  { frequency: 'DAILY', installments: 60, installmentAmount: 20000, firstDate: '2026-12-02', monthlyRate: 10 },
  1000000,
  { paid: 400000, interestPaid: 66660, outstanding: 666660 },
);

const exampleC = planFor(
  { kind: 'INTEREST_ONLY', frequency: 'MONTHLY', installmentAmount: 300000, firstDate: '2026-12-02', finalDate: '2027-06-02' },
  10000000,
  { paid: 300000, interestPaid: 300000, outstanding: 10000000 },
);

const replaced = planFor(
  { frequency: 'DAILY', installments: 20, installmentAmount: 25000, firstDate: '2026-12-22' },
  400000,
  { paid: 0, interestPaid: 0, outstanding: 400000 },
);

const abono: AdjustmentDraft = { ...emptyAdjustmentDraft(TODAY), amount: '300.000', paymentMethodId: 'pm-Nequi' };

describe('leftAfter', () => {
  it('es el capital menos el abono, sin pasar de cero ni de lo que se escribió', () => {
    expect(leftAfter(666660, '300.000')).toBe(366660);
    expect(leftAfter(666660, '')).toBe(666660);
    expect(leftAfter(666660, 'abc')).toBe(666660);
    expect(leftAfter(666660, '666.660')).toBe(0);
    expect(leftAfter(666660, '700.000')).toBe(0);
  });
});

describe('remainingPlanDraft', () => {
  it('ejemplo B: tras abonar $300.000 propone 22 cuotas de $20.000 desde la cuota sin pagar más vieja', () => {
    const draft = remainingPlanDraft(exampleB, 366660, TODAY);

    expect(draft).toMatchObject({
      enabled: true,
      kind: 'EQUAL',
      frequency: 'DAILY',
      installments: '22',
      installmentAmount: '20.000',
      monthlyRate: '',
      firstDate: '22/12/2026',
    });
  });

  it('tras una rebaja de $100.000 propone 34 cuotas', () => {
    expect(remainingPlanDraft(exampleB, 566660, TODAY).installments).toBe('34');
  });

  it('solo intereses: los intereses bajan en proporción al capital y conserva la fecha final', () => {
    const draft = remainingPlanDraft(exampleC, 8000000, TODAY);

    expect(draft).toMatchObject({ kind: 'INTEREST_ONLY', installmentAmount: '240.000', finalDate: '02/06/2027', firstDate: '02/01/2027' });
  });

  it('sin cuota pendiente propone empezar hoy', () => {
    expect(remainingPlanDraft({ ...exampleB, nextInstallment: null }, 366660, TODAY).firstDate).toBe('24/12/2026');
  });

  it('usa el capital del plan y no el prestado', () => {
    expect(remainingPlanDraft(replaced, 200000, TODAY).installments).toBe('10');
  });
});

describe('undoPlanDraft', () => {
  it('propone el plan vigente sobre el capital que vuelve a deberse', () => {
    expect(undoPlanDraft(replaced, 600000)).toMatchObject({ installments: '30', firstDate: '22/12/2026' });
  });
});

describe('adjustmentErrors', () => {
  it('un abono completo no tiene errores', () => {
    expect(Object.values(adjustmentErrors(abono, 'prepayment', 666660, TODAY)).every((error) => error === null)).toBe(true);
  });

  it('pide monto, medio y fecha que no sea futura, y no pasa de lo que debes', () => {
    const wrong = adjustmentErrors(
      { ...abono, amount: '700.000', paymentDate: '25/12/2026', paymentMethodId: '' },
      'prepayment',
      666660,
      TODAY,
    );

    expect(nb(wrong.amount)).toBe('El abono supera el capital que debes: $ 666.660');
    expect(wrong.paymentDate).toBe('La fecha no puede ser futura.');
    expect(wrong.paymentMethodId).toBe('Escoge el medio de pago.');
    expect(adjustmentErrors({ ...abono, amount: '' }, 'prepayment', 666660, TODAY).amount).toBe('Escribe el monto del abono.');
    expect(adjustmentErrors({ ...abono, paymentDate: '31/02/2026' }, 'prepayment', 666660, TODAY).paymentDate).toBe(
      'Escribe la fecha como DD/MM/AAAA',
    );
  });

  it('la rebaja pide motivo y no pide medio de pago', () => {
    const draft = { ...abono, paymentMethodId: '', reason: '  ' };

    expect(adjustmentErrors(draft, 'discount', 666660, TODAY)).toMatchObject({ reason: 'Escribe el motivo de la rebaja.', paymentMethodId: null });
    expect(nb(adjustmentErrors({ ...draft, amount: '700.000' }, 'discount', 666660, TODAY).amount)).toBe(
      'La rebaja supera el capital que debes: $ 666.660',
    );
  });
});

describe('adjustmentRequest', () => {
  const plan = { frequency: 'DAILY' as const, installments: 22, installmentAmount: 20000, firstDate: '2026-12-22', monthlyRate: null };

  it('arma el abono con su nota y el plan que queda', () => {
    expect(adjustmentRequest({ ...abono, notes: ' prima ' }, 'prepayment', plan)).toEqual({
      amount: 300000,
      paymentDate: TODAY,
      paymentMethodId: 'pm-Nequi',
      notes: 'prima',
      plan,
    });
  });

  it('arma la rebaja con su motivo y sin plan si no lo hay', () => {
    expect(adjustmentRequest({ ...abono, reason: ' Pagó puntual ' }, 'discount', null)).toEqual({
      amount: 300000,
      discountDate: TODAY,
      reason: 'Pagó puntual',
    });
  });
});
