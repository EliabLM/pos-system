import { describe, expect, it } from 'vitest';

import {
  checkPlan,
  differsFromRate,
  emptyPlanDraft,
  planPreview,
  planSummary,
  rateHint,
  typedInstallment,
  withCount,
  withFrequency,
  withKind,
  withLoanDate,
  withRate,
  withRateInstallment,
  type PlanDraft,
} from './loan-plan-draft';

const LOAN_DAY = '2026-12-01';
const TODAY = '2026-12-24';

const plain = (text: string | null) => text?.replace(/\u00a0/g, ' ') ?? null;

describe('Plan al registrar: tasa, cuota y total, con las cifras de la web', () => {
  it('la primera fecha propuesta es una cuota después del préstamo, según la frecuencia', () => {
    expect(emptyPlanDraft(LOAN_DAY).firstDate).toBe('01/01/2027');
    const daily = withFrequency(emptyPlanDraft(LOAN_DAY, true), 'DAILY', LOAN_DAY, 1000000);
    expect(daily.firstDate).toBe('02/12/2026');
    expect(withFrequency(daily, 'WEEKLY', LOAN_DAY, 1000000).firstDate).toBe('08/12/2026');
    expect(withFrequency(daily, 'BIWEEKLY', LOAN_DAY, 1000000).firstDate).toBe('16/12/2026');
  });

  it('una primera fecha escrita a mano no se mueve al cambiar la frecuencia ni la fecha del préstamo', () => {
    const typed: PlanDraft = { ...emptyPlanDraft(LOAN_DAY, true), firstDate: '15/01/2027' };
    expect(withFrequency(typed, 'DAILY', LOAN_DAY, 1000000).firstDate).toBe('15/01/2027');
    expect(withLoanDate(typed, LOAN_DAY, '2026-12-10').firstDate).toBe('15/01/2027');
    expect(withLoanDate(emptyPlanDraft(LOAN_DAY, true), LOAN_DAY, '2026-12-10').firstDate).toBe('10/01/2027');
  });

  it('B: 60 cuotas diarias con tasa 10 % proponen 20.000 y el plan devuelve 1.200.000', () => {
    let draft = withFrequency(emptyPlanDraft(LOAN_DAY, true), 'DAILY', LOAN_DAY, 1000000);
    draft = withCount(draft, '60', 1000000);
    draft = withRate(draft, '10', 1000000);

    expect(draft.installmentAmount).toBe('20.000');
    expect(planPreview(draft, 1000000)).toMatchObject({ total: 1200000, interest: 200000, installmentCapital: 16667, installmentInterest: 3333 });
    expect(plain(planSummary(draft, 1000000, TODAY))).toBe(
      '$ 200.000 de intereses · 60 cuotas de $ 20.000, hasta el 30 ene 2027. Por cuota: $ 16.667 de capital y $ 3.333 de intereses.',
    );
    expect(plain(rateHint(draft, 1000000))).toBe(
      'Calculada con la tasa: $ 1.000.000 × 10 % × 1 día / 30 + capital. Puedes cambiarla.',
    );
  });

  it('la tasa sigue proponiendo mientras no escribas la cuota a mano, y una cuota a mano manda', () => {
    let draft = withFrequency(emptyPlanDraft(LOAN_DAY, true), 'DAILY', LOAN_DAY, 1000000);
    draft = withRate(withCount(draft, '60', 1000000), '10', 1000000);
    draft = withRate(draft, '12', 1000000);
    expect(draft.installmentAmount).toBe('20.667');

    const manual = typedInstallment(draft, '21.000');
    expect(withRate(manual, '15', 1000000).installmentAmount).toBe('21.000');
    expect(differsFromRate(manual, 1000000)).toBe(true);
    expect(plain(rateHint(manual, 1000000))).toBe('La escribiste a mano. Con la tasa sería $ 20.667.');
    expect(withRateInstallment(manual, 1000000).installmentAmount).toBe('20.667');
  });

  it('A: sin tasa, 12 cuotas mensuales de 1.000.000 sobre 10.000.000 devuelven 12.000.000', () => {
    const draft = typedInstallment({ ...emptyPlanDraft(LOAN_DAY, true), installments: '12' }, '1.000.000');
    expect(plain(planSummary(draft, 10000000, TODAY))).toBe(
      '$ 2.000.000 de intereses · 12 cuotas de $ 1.000.000, hasta el 1 dic 2027. Por cuota: $ 833.333 de capital y $ 166.667 de intereses.',
    );
    const { errors, request } = checkPlan(draft, 10000000, LOAN_DAY);
    expect(errors).toEqual({ installments: null, installmentAmount: null, firstDate: null, finalDate: null, monthlyRate: null });
    expect(request).toEqual({
      frequency: 'MONTHLY',
      installments: 12,
      installmentAmount: 1000000,
      firstDate: '2027-01-01',
      monthlyRate: null,
    });
  });

  it('C: solo intereses de 300.000 del 5 ene al 5 jun devuelven 11.800.000 con 10.300.000 al final', () => {
    let draft = withKind(emptyPlanDraft(LOAN_DAY, true), 'INTEREST_ONLY', 10000000);
    draft = typedInstallment({ ...draft, firstDate: '05/01/2027', finalDate: '05/06/2027' }, '300.000');
    expect(planPreview(draft, 10000000)).toMatchObject({ total: 11800000, interest: 1800000, lastInstallment: 10300000 });
    expect(plain(planSummary(draft, 10000000, TODAY))).toBe(
      '$ 1.800.000 de intereses en 6 cuotas de $ 300.000. La del 5 jun 2027 trae también el capital: $ 10.300.000.',
    );
    expect(checkPlan(draft, 10000000, LOAN_DAY).request).toEqual({
      kind: 'INTEREST_ONLY',
      frequency: 'MONTHLY',
      installmentAmount: 300000,
      firstDate: '2027-01-05',
      monthlyRate: null,
      finalDate: '2027-06-05',
    });
  });

  it('solo intereses con tasa propone los intereses por cuota', () => {
    let draft = withKind(emptyPlanDraft(LOAN_DAY, true), 'INTEREST_ONLY', 10000000);
    draft = withRate(draft, '3', 10000000);
    expect(draft.installmentAmount).toBe('300.000');
  });

  it('un plan sin tasa ni cuota no muestra total', () => {
    expect(planPreview(emptyPlanDraft(LOAN_DAY, true), 1000000)).toBeNull();
    expect(planPreview(emptyPlanDraft(LOAN_DAY, false), 1000000)).toBeNull();
  });
});

describe('Plan al registrar: lo que se corrige antes de guardar', () => {
  const equal = (fields: Partial<PlanDraft>): PlanDraft => ({
    ...emptyPlanDraft(LOAN_DAY, true),
    installments: '12',
    installmentAmount: '1.000.000',
    ...fields,
  });

  it('sin plan no hay petición ni errores', () => {
    const { errors, request } = checkPlan(emptyPlanDraft(LOAN_DAY), 1000000, LOAN_DAY);
    expect(request).toBeNull();
    expect(Object.values(errors).every((error) => error === null)).toBe(true);
  });

  it('pide lo que falta, campo por campo', () => {
    const { errors } = checkPlan(emptyPlanDraft(LOAN_DAY, true), 1000000, LOAN_DAY);
    expect(errors).toMatchObject({
      installments: 'Escribe el número de cuotas.',
      installmentAmount: 'Escribe el valor de la cuota.',
    });
    const only = checkPlan(withKind(emptyPlanDraft(LOAN_DAY, true), 'INTEREST_ONLY', 1000000), 1000000, LOAN_DAY).errors;
    expect(only).toMatchObject({ installmentAmount: 'Escribe los intereses por cuota.', finalDate: 'Escoge la fecha final.' });
  });

  it('con estas cuotas devuelves menos que el capital', () => {
    const { errors, request } = checkPlan(equal({ installmentAmount: '800.000' }), 10000000, LOAN_DAY);
    expect(errors.installments).toBe('Con estas cuotas devuelves menos que el capital.');
    expect(request).toBeNull();
  });

  it('más de 400 cuotas y fechas mal escritas o antes del préstamo', () => {
    expect(checkPlan(equal({ installments: '401', installmentAmount: '20.000' }), 1000000, LOAN_DAY).errors.installments).toBe(
      'El número de cuotas va de 1 a 400.',
    );
    expect(checkPlan(equal({ firstDate: '32/01/2027' }), 10000000, LOAN_DAY).errors.firstDate).toBe(
      'Escribe la fecha como DD/MM/AAAA',
    );
    expect(checkPlan(equal({ firstDate: '30/11/2026' }), 10000000, LOAN_DAY).errors.firstDate).toBe(
      'La primera cuota no puede ser antes del préstamo.',
    );
  });

  it('la tasa va de 0 a 100 con dos decimales', () => {
    expect(checkPlan(equal({ monthlyRate: '101' }), 10000000, LOAN_DAY).errors.monthlyRate).toBe(
      'La tasa mensual debe ser mayor a 0 y no pasar de 100 %, con dos decimales como mucho.',
    );
    expect(checkPlan(equal({ monthlyRate: '1,5' }), 10000000, LOAN_DAY).request?.monthlyRate).toBe(1.5);
  });

  it('la fecha final de solo intereses no va antes de la primera', () => {
    const draft = typedInstallment(
      withKind(equal({ firstDate: '05/03/2027', finalDate: '05/02/2027' }), 'INTEREST_ONLY', 10000000),
      '300.000',
    );
    expect(checkPlan(draft, 10000000, LOAN_DAY).errors.finalDate).toBe('La fecha final no puede ser antes de la primera cuota.');
  });
});
