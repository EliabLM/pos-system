import { describe, expect, it } from 'vitest';
import {
  loanInstallments,
  loanPlanProblem,
  loanPlanStanding,
  planFigures,
  proposeLoanPayment,
  suggestedInstallment,
  type LoanPlan,
} from '@pos/core/loan-plan';

const bank: LoanPlan = {
  frequency: 'MONTHLY',
  installments: 12,
  installmentAmount: 1_000_000,
  total: 12_000_000,
  firstDate: '2027-01-01',
  monthlyRate: null,
};

const lender: LoanPlan = {
  frequency: 'DAILY',
  installments: 60,
  installmentAmount: 20_000,
  total: 1_200_000,
  firstDate: '2026-12-02',
  monthlyRate: 10,
};

describe('suggestedInstallment', () => {
  it('$1.000.000 al 10 % mensual en 60 cuotas diarias propone $20.000', () => {
    expect(suggestedInstallment({ principal: 1_000_000, monthlyRate: 10, frequency: 'DAILY', installments: 60 })).toBe(20_000);
  });

  it('cuenta 7, 15 y 30 días por cuota y redondea al peso', () => {
    expect(suggestedInstallment({ principal: 1_000_000, monthlyRate: 10, frequency: 'WEEKLY', installments: 10 })).toBe(123_333);
    expect(suggestedInstallment({ principal: 1_000_000, monthlyRate: 10, frequency: 'BIWEEKLY', installments: 4 })).toBe(300_000);
    expect(suggestedInstallment({ principal: 1_000_000, monthlyRate: 2, frequency: 'MONTHLY', installments: 7 })).toBe(162_857);
  });

  it('sin tasa reparte el capital', () => {
    expect(suggestedInstallment({ principal: 1_000_000, monthlyRate: null, frequency: 'MONTHLY', installments: 3 })).toBe(333_333);
  });
});

describe('planFigures', () => {
  it('12 cuotas de $1.000.000 por $10.000.000 devuelven $12.000.000 con $166.667 de intereses por cuota', () => {
    expect(planFigures(bank, 10_000_000)).toEqual({
      total: 12_000_000,
      interest: 2_000_000,
      installmentCapital: 833_333,
      installmentInterest: 166_667,
      lastInstallment: 1_000_000,
      lastDate: '2027-12-01',
    });
  });

  it('las cuotas diarias van del 2 dic 2026 al 30 ene 2027, con $16.667 de capital y $3.333 de intereses', () => {
    expect(planFigures(lender, 1_000_000)).toMatchObject({
      interest: 200_000,
      installmentCapital: 16_667,
      installmentInterest: 3_333,
      lastDate: '2027-01-30',
    });
  });

  it('la última cuota es lo que reste del total', () => {
    expect(planFigures({ ...bank, installments: 3, installmentAmount: 400_000, total: 1_000_000 }, 1_000_000)).toMatchObject({
      interest: 0,
      lastInstallment: 200_000,
    });
  });
});

describe('loanPlanProblem', () => {
  it('acepta un préstamo sin intereses', () => {
    expect(loanPlanProblem({ ...bank, installments: 10, total: 10_000_000 }, 10_000_000, '2026-12-01')).toBeNull();
  });

  it('rechaza devolver menos que el capital', () => {
    expect(loanPlanProblem({ ...lender, installmentAmount: 15_000, total: 900_000 }, 1_000_000, '2026-12-01')).toBe(
      'Con estas cuotas devuelves menos que el capital',
    );
  });

  it('acepta hasta 400 cuotas', () => {
    const daily = { ...lender, installments: 400, installmentAmount: 3_000, total: 1_200_000 };
    expect(loanPlanProblem(daily, 1_000_000, '2026-12-01')).toBeNull();
    expect(loanPlanProblem({ ...daily, installments: 401, total: 1_203_000 }, 1_000_000, '2026-12-01')).toBe(
      'El número de cuotas va de 1 a 400',
    );
  });

  it('el total deja la última cuota entre un peso y el valor de la cuota', () => {
    const message = 'El total no cuadra con las cuotas: la última quedaría en cero o mayor que las demás';
    expect(loanPlanProblem({ ...bank, total: 11_000_000 }, 10_000_000, '2026-12-01')).toBe(message);
    expect(loanPlanProblem({ ...bank, total: 12_000_001 }, 10_000_000, '2026-12-01')).toBe(message);
  });

  it('la primera cuota no va antes del préstamo', () => {
    expect(loanPlanProblem({ ...lender, firstDate: '2026-11-30' }, 1_000_000, '2026-12-01')).toBe(
      'La primera cuota no puede ser antes del préstamo',
    );
  });
});

describe('loanInstallments', () => {
  it('cada cuota trae su fecha, valor, capital, intereses y si está pagada, vencida o por venir', () => {
    const installments = loanInstallments(lender, 1_000_000, { paid: 400_000, status: 'OPEN' }, '2026-12-24');

    expect(installments).toHaveLength(60);
    expect(installments[19]).toEqual({
      number: 20,
      dueDate: '2026-12-21',
      amount: 20_000,
      capital: 16_667,
      interest: 3_333,
      pending: 0,
      status: 'PAID',
    });
    expect(installments[20]).toMatchObject({ dueDate: '2026-12-22', pending: 20_000, status: 'OVERDUE' });
    expect(installments[22]).toMatchObject({ dueDate: '2026-12-24', status: 'UPCOMING' });
    expect(installments[59]).toMatchObject({ dueDate: '2027-01-30', capital: 16_647, interest: 3_353 });
  });

  it('un pago menor que una cuota deja el resto pendiente', () => {
    const installments = loanInstallments(lender, 1_000_000, { paid: 10_000, status: 'OPEN' }, '2026-12-24');
    expect(installments[0]).toMatchObject({ pending: 10_000, status: 'OVERDUE' });
  });

  it('con el capital en cero, las cuotas que faltaban desaparecen', () => {
    const installments = loanInstallments(lender, 1_000_000, { paid: 1_050_000, status: 'PAID' }, '2026-12-24');
    expect(installments).toHaveLength(52);
    expect(installments.every((installment) => installment.status === 'PAID')).toBe(true);
  });

  it('las mensuales conservan el día y el fin de mes', () => {
    const installments = loanInstallments({ ...bank, firstDate: '2027-01-31' }, 10_000_000, { paid: 0, status: 'OPEN' }, '2026-12-24');
    expect(installments.slice(0, 3).map((installment) => installment.dueDate)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
  });
});

describe('loanPlanStanding', () => {
  it('lo que falta con intereses, lo vencido y la próxima cuota', () => {
    const installments = loanInstallments(lender, 1_000_000, { paid: 400_000, status: 'OPEN' }, '2026-12-24');
    expect(loanPlanStanding(installments)).toEqual({
      remaining: 800_000,
      overdue: 40_000,
      nextInstallment: { number: 21, dueDate: '2026-12-22', pending: 20_000 },
    });
  });

  it('tras 5 cuotas del banco faltan $7.000.000 con intereses', () => {
    const installments = loanInstallments(bank, 10_000_000, { paid: 5_000_000, status: 'OPEN' }, '2027-05-15');
    expect(loanPlanStanding(installments)).toEqual({
      remaining: 7_000_000,
      overdue: 0,
      nextInstallment: { number: 6, dueDate: '2027-06-01', pending: 1_000_000 },
    });
  });

  it('si terminan las cuotas no hay nada vencido ni próximo', () => {
    const installments = loanInstallments(bank, 10_000_000, { paid: 12_000_000, status: 'OPEN' }, '2028-01-01');
    expect(loanPlanStanding(installments)).toEqual({ remaining: 0, overdue: 0, nextInstallment: null });
  });
});

describe('proposeLoanPayment', () => {
  it('una cuota diaria propone $16.667 de capital y $3.333 de intereses', () => {
    const proposal = proposeLoanPayment(lender, 1_000_000, { paid: 400_000, outstanding: 666_660 }, 20_000, '2026-12-24');
    expect(proposal).toEqual({
      capital: 16_667,
      interest: 3_333,
      covers: [{ number: 21, dueDate: '2026-12-22', covered: 20_000, pending: 0, status: 'OVERDUE' }],
    });
  });

  it('$60.000 cubren 3 cuotas, primero la más vieja', () => {
    const proposal = proposeLoanPayment(lender, 1_000_000, { paid: 400_000, outstanding: 666_660 }, 60_000, '2026-12-24');
    expect(proposal.capital).toBe(50_001);
    expect(proposal.interest).toBe(9_999);
    expect(proposal.covers.map((cover) => [cover.dueDate, cover.covered, cover.status])).toEqual([
      ['2026-12-22', 20_000, 'OVERDUE'],
      ['2026-12-23', 20_000, 'OVERDUE'],
      ['2026-12-24', 20_000, 'UPCOMING'],
    ]);
  });

  it('media cuota propone la mitad de los intereses y deja el resto pendiente', () => {
    const half = proposeLoanPayment(lender, 1_000_000, { paid: 400_000, outstanding: 666_660 }, 10_000, '2026-12-24');
    expect(half).toEqual({
      capital: 8_334,
      interest: 1_666,
      covers: [{ number: 21, dueDate: '2026-12-22', covered: 10_000, pending: 10_000, status: 'OVERDUE' }],
    });
    const rest = proposeLoanPayment(lender, 1_000_000, { paid: 410_000, outstanding: 658_326 }, 10_000, '2026-12-24');
    expect(rest.interest).toBe(1_667);
  });

  it('el pago que cubre la última cuota propone todo el capital que falte', () => {
    const proposal = proposeLoanPayment(bank, 10_000_000, { paid: 11_000_000, outstanding: 833_337 }, 1_000_000, '2027-12-01');
    expect(proposal).toMatchObject({ capital: 833_337, interest: 166_663 });
  });

  it('nunca propone más capital del que se debe', () => {
    const proposal = proposeLoanPayment(bank, 10_000_000, { paid: 0, outstanding: 500_000 }, 1_000_000, '2027-01-01');
    expect(proposal).toMatchObject({ capital: 500_000, interest: 500_000 });
  });
});
