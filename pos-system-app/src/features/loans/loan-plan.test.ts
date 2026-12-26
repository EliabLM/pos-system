import { describe, expect, it } from 'vitest';

import {
  interestOnlyPlan,
  loanInstallments,
  loanPlanProblem,
  nextInstallmentAmount,
  planFigures,
  planTotal,
  proposeLoanPayment,
  suggestedInstallment,
  suggestedInterest,
  type LoanPlan,
} from './loan-plan';

const bank: LoanPlan = {
  kind: 'EQUAL',
  frequency: 'MONTHLY',
  installments: 12,
  installmentAmount: 1000000,
  total: 12000000,
  firstDate: '2027-01-01',
  monthlyRate: null,
};

const lender: LoanPlan = {
  kind: 'EQUAL',
  frequency: 'DAILY',
  installments: 60,
  installmentAmount: 20000,
  total: 1200000,
  firstDate: '2026-12-02',
  monthlyRate: 10,
};

describe('Plan de cuotas: las cifras de los ejemplos del spec', () => {
  it('A: banco a 12 cuotas mensuales de 1.000.000 sobre 10.000.000', () => {
    expect(planFigures(bank, 10000000)).toEqual({
      total: 12000000,
      interest: 2000000,
      installmentCapital: 833333,
      installmentInterest: 166667,
      lastInstallment: 1000000,
      lastDate: '2027-12-01',
    });
  });

  it('B: la tasa del 10 % mensual propone 20.000 diarios y el plan devuelve 1.200.000', () => {
    const rule = { principal: 1000000, monthlyRate: 10, frequency: 'DAILY' as const, installments: 60 };
    expect(suggestedInstallment(rule)).toBe(20000);
    expect(planTotal({ ...rule, installmentAmount: 20000 })).toBe(1200000);
    expect(planFigures(lender, 1000000)).toEqual({
      total: 1200000,
      interest: 200000,
      installmentCapital: 16667,
      installmentInterest: 3333,
      lastInstallment: 20000,
      lastDate: '2027-01-30',
    });
  });

  it('la tasa cuenta 1, 7, 15 o 30 días por cuota', () => {
    const base = { principal: 1000000, monthlyRate: 3 };
    expect(suggestedInterest({ ...base, frequency: 'DAILY' })).toBe(1000);
    expect(suggestedInterest({ ...base, frequency: 'WEEKLY' })).toBe(7000);
    expect(suggestedInterest({ ...base, frequency: 'BIWEEKLY' })).toBe(15000);
    expect(suggestedInterest({ ...base, frequency: 'MONTHLY' })).toBe(30000);
  });

  it('C: solo intereses de 300.000 cada 5 hasta el 5 jun 2027: 6 cuotas y la última trae el capital', () => {
    const plan = interestOnlyPlan(
      { frequency: 'MONTHLY', installmentAmount: 300000, firstDate: '2027-01-05', finalDate: '2027-06-05', monthlyRate: null },
      10000000,
    );
    expect(plan.installments).toBe(6);
    expect(planFigures(plan, 10000000)).toEqual({
      total: 11800000,
      interest: 1800000,
      installmentCapital: 0,
      installmentInterest: 300000,
      lastInstallment: 10300000,
      lastDate: '2027-06-05',
    });
  });

  it('la frecuencia diaria incluye domingos y festivos y la mensual conserva el día', () => {
    const rows = loanInstallments(lender, 1000000, { paid: 0, status: 'OPEN' }, '2026-12-01');
    expect(rows.slice(0, 7).map((row) => row.dueDate)).toEqual([
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
      '2026-12-07',
      '2026-12-08',
    ]);
    const monthly = loanInstallments({ ...bank, firstDate: '2027-01-31' }, 10000000, { paid: 0, status: 'OPEN' }, '2027-01-01');
    expect(monthly.slice(0, 3).map((row) => row.dueDate)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
  });

  it('el máximo es de 400 cuotas y el total no puede ser menor que el capital', () => {
    expect(loanPlanProblem({ ...lender, installments: 401, total: 401 * 20000 }, 1000000, '2026-12-01')).toBe(
      'El número de cuotas va de 1 a 400',
    );
    expect(loanPlanProblem({ ...bank, installmentAmount: 800000, total: 9600000 }, 10000000, '2026-12-01')).toBe(
      'Con estas cuotas devuelves menos que el capital',
    );
    expect(loanPlanProblem(bank, 10000000, '2026-12-01')).toBeNull();
  });
});

describe('Plan de cuotas: pagos y propuesta', () => {
  const standing = { paid: 360000, outstanding: 1000000 - 300000, interestPaid: 60000 };

  it('con 18 cuotas pagadas, la 19 es la más vieja sin pagar y hoy la siguiente', () => {
    const rows = loanInstallments(lender, 1000000, { paid: 360000, status: 'OPEN' }, '2026-12-21');
    expect(rows.filter((row) => row.status === 'PAID')).toHaveLength(18);
    expect(rows[18]).toMatchObject({ number: 19, dueDate: '2026-12-20', status: 'OVERDUE', pending: 20000 });
    expect(rows[20]).toMatchObject({ number: 21, dueDate: '2026-12-22', status: 'UPCOMING' });
  });

  it('un pago de 60.000 cubre 3 cuotas, la más vieja primero, con 10.000 de intereses repartidos', () => {
    const proposal = proposeLoanPayment(lender, 1000000, standing, 60000, '2026-12-21');
    expect(proposal.interest).toBe(9999);
    expect(proposal.capital).toBe(50001);
    expect(proposal.covers.map((cover) => [cover.number, cover.covered, cover.pending])).toEqual([
      [19, 20000, 0],
      [20, 20000, 0],
      [21, 20000, 0],
    ]);
  });

  it('menos de una cuota deja el resto pendiente', () => {
    const proposal = proposeLoanPayment(lender, 1000000, standing, 10000, '2026-12-21');
    expect(proposal.covers).toEqual([{ number: 19, dueDate: '2026-12-20', covered: 10000, pending: 10000, status: 'OVERDUE' }]);
    expect(proposal.capital + proposal.interest).toBe(10000);
  });

  it('el pago que cubre la última cuota propone todo el capital que falta', () => {
    const near = { paid: 1180000, outstanding: 16647, interestPaid: 196647 };
    expect(nextInstallmentAmount(lender, 1000000, near, '2027-01-30')).toBe(20000);
    const proposal = proposeLoanPayment(lender, 1000000, near, 20000, '2027-01-30');
    expect(proposal.capital).toBe(16647);
    expect(proposal.interest).toBe(3353);
  });

  it('en solo intereses, el pago cubre intereses y la última cuota cobra además todo el capital', () => {
    const plan = interestOnlyPlan(
      { frequency: 'MONTHLY', installmentAmount: 300000, firstDate: '2027-01-05', finalDate: '2027-06-05', monthlyRate: null },
      10000000,
    );
    const fresh = { paid: 0, outstanding: 10000000, interestPaid: 0 };
    expect(nextInstallmentAmount(plan, 10000000, fresh, '2027-01-05')).toBe(300000);
    const proposal = proposeLoanPayment(plan, 10000000, fresh, 300000, '2027-01-05');
    expect(proposal).toMatchObject({ capital: 0, interest: 300000 });
    const last = { paid: 1200000, outstanding: 10000000, interestPaid: 1200000 };
    expect(nextInstallmentAmount(plan, 10000000, { ...last, paid: 1500000, interestPaid: 1500000 }, '2027-06-05')).toBe(
      10300000,
    );
  });
});
