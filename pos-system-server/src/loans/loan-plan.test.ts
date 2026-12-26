import { describe, expect, it } from 'vitest';
import {
  MONTHLY_RATE_MESSAGE,
  PLAN_TOO_LARGE_MESSAGE,
  TOTAL_MISMATCH_MESSAGE,
  interestOnlyPlan,
  loanInstallments,
  loanPlanProblem,
  loanPlanStanding,
  nextInstallmentAmount,
  planFigures,
  planTotal,
  proposeLoanPayment,
  suggestedInstallment,
  suggestedInterest,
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

describe('planTotal', () => {
  const total = (principal: number, installments: number, installmentAmount: number, monthlyRate: number | null) =>
    planTotal({ principal, frequency: 'MONTHLY', installments, installmentAmount, monthlyRate });

  it('sin tasa, $1.000.000 en 3 cuotas de $333.333 devuelve el capital: la última es $333.334', () => {
    expect(total(1_000_000, 3, 333_333, null)).toBe(1_000_000);
    expect(planFigures({ ...bank, installments: 3, installmentAmount: 333_333, total: 1_000_000 }, 1_000_000)).toMatchObject({
      interest: 0,
      lastInstallment: 333_334,
    });
  });

  it('sin tasa, 3 cuotas de $333.334 tampoco inventan intereses: la última es $333.332', () => {
    expect(total(1_000_000, 3, 333_334, null)).toBe(1_000_000);
  });

  it('sin tasa, cuotas que pasan del capital son intereses', () => {
    expect(total(10_000_000, 12, 1_000_000, null)).toBe(12_000_000);
  });

  it('con tasa, la última cuota absorbe el redondeo: $1.000.000 en 12 mensuales al 2 % devuelven $1.240.000', () => {
    expect(total(1_000_000, 12, 103_333, 2)).toBe(1_240_000);
    expect(planFigures({ ...bank, installmentAmount: 103_333, total: 1_240_000, monthlyRate: 2 }, 1_000_000)).toMatchObject({
      interest: 240_000,
      lastInstallment: 103_337,
    });
  });

  it('con tasa y una cuota escrita a mano, vale la cuota', () => {
    expect(total(1_000_000, 12, 110_000, 2)).toBe(1_320_000);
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
    expect(loanPlanProblem({ ...bank, total: 12_000_012 }, 10_000_000, '2026-12-01')).toBe(message);
  });

  it('la última cuota puede llevar el redondeo de repartir el total al peso', () => {
    const plan = { ...bank, installments: 3, installmentAmount: 333_333, total: 1_000_000 };
    expect(loanPlanProblem(plan, 1_000_000, '2026-12-01')).toBeNull();
    expect(loanPlanProblem({ ...plan, total: 1_000_100 }, 1_000_000, '2026-12-01')).toBe(TOTAL_MISMATCH_MESSAGE);
  });

  it('un plan que no cabe en la base es un error de reglas y no un 500', () => {
    const huge = { ...bank, installments: 400, installmentAmount: 9_000_000_000, total: 9_000_000_000 * 400 };
    expect(loanPlanProblem(huge, 1_000_000, '2026-12-01')).toBe(PLAN_TOO_LARGE_MESSAGE);
  });

  it('la tasa cero dice que debe ser mayor a 0', () => {
    expect(loanPlanProblem({ ...bank, monthlyRate: 0 }, 10_000_000, '2026-12-01')).toBe(MONTHLY_RATE_MESSAGE);
    expect(MONTHLY_RATE_MESSAGE).toContain('mayor a 0');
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

  it('si el capital pendiente pasa del plan, lo que falta con intereses es ese capital más los intereses que quedan', () => {
    const installments = loanInstallments(bank, 10_000_000, { paid: 11_000_000, status: 'OPEN' }, '2027-12-01');
    expect(loanPlanStanding(installments, 2_300_000).remaining).toBe(2_466_663);
    expect(loanPlanStanding(installments, 833_337).remaining).toBe(1_000_000);
  });

  it('si las cuotas se acaban y queda capital, falta ese capital', () => {
    const installments = loanInstallments(bank, 10_000_000, { paid: 12_000_000, status: 'OPEN' }, '2028-01-01');
    expect(loanPlanStanding(installments, 300_000)).toEqual({ remaining: 300_000, overdue: 0, nextInstallment: null });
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

  it('en la última cuota propone todo el capital pendiente más los intereses de esa cuota', () => {
    const loan = { paid: 11_000_000, outstanding: 2_300_000 };
    expect(nextInstallmentAmount(bank, 10_000_000, loan, '2027-12-01')).toBe(2_466_663);
    expect(proposeLoanPayment(bank, 10_000_000, loan, 2_466_663, '2027-12-01')).toMatchObject({
      capital: 2_300_000,
      interest: 166_663,
    });
  });

  it('antes de la última, propone lo que falta de la cuota más vieja', () => {
    expect(nextInstallmentAmount(lender, 1_000_000, { paid: 410_000, outstanding: 658_326 }, '2026-12-24')).toBe(10_000);
    expect(nextInstallmentAmount(bank, 10_000_000, { paid: 0, outstanding: 10_000_000 }, '2027-01-01')).toBe(1_000_000);
  });

  it('la mora de la última cuota va a intereses', () => {
    const loan = { paid: 11_000_000, outstanding: 2_300_000 };
    expect(proposeLoanPayment(bank, 10_000_000, loan, 2_471_663, '2027-12-01')).toMatchObject({
      capital: 2_300_000,
      interest: 171_663,
    });
  });

  it('nunca propone más capital del que se debe', () => {
    const proposal = proposeLoanPayment(bank, 10_000_000, { paid: 0, outstanding: 500_000 }, 1_000_000, '2027-01-01');
    expect(proposal).toMatchObject({ capital: 500_000, interest: 500_000 });
  });
});

describe('plan de solo intereses (ejemplo C)', () => {
  const principal = 10_000_000;
  const interestOnly = interestOnlyPlan(
    { frequency: 'MONTHLY', installmentAmount: 300_000, firstDate: '2027-01-05', finalDate: '2027-06-05', monthlyRate: null },
    principal,
  );
  const loan = (paid: number, outstanding = principal) => ({ paid, outstanding });

  it('$300.000 cada mes del 5 ene al 5 jun son 6 cuotas y devuelven $11.800.000', () => {
    expect(interestOnly).toMatchObject({ kind: 'INTEREST_ONLY', installments: 6, installmentAmount: 300_000, total: 11_800_000 });
    expect(planFigures(interestOnly, principal)).toEqual({
      total: 11_800_000,
      interest: 1_800_000,
      installmentCapital: 0,
      installmentInterest: 300_000,
      lastInstallment: 10_300_000,
      lastDate: '2027-06-05',
    });
  });

  it('las cuotas son solo intereses y la última suma el capital completo', () => {
    const rows = loanInstallments(interestOnly, principal, { paid: 0, status: 'OPEN' }, '2027-01-01');
    expect(rows.map((row) => [row.dueDate, row.amount, row.capital, row.interest])).toEqual([
      ['2027-01-05', 300_000, 0, 300_000],
      ['2027-02-05', 300_000, 0, 300_000],
      ['2027-03-05', 300_000, 0, 300_000],
      ['2027-04-05', 300_000, 0, 300_000],
      ['2027-05-05', 300_000, 0, 300_000],
      ['2027-06-05', 10_300_000, 10_000_000, 300_000],
    ]);
  });

  it('si la fecha final no cae en el ciclo, la última cuota va ese día', () => {
    const off = interestOnlyPlan(
      { frequency: 'MONTHLY', installmentAmount: 300_000, firstDate: '2027-01-05', finalDate: '2027-03-20', monthlyRate: null },
      principal,
    );
    expect(planFigures(off, principal)).toMatchObject({ lastDate: '2027-03-20', lastInstallment: 10_300_000 });
    expect(off.installments).toBe(4);
  });

  it('con la primera fecha igual a la final hay una sola cuota con el capital', () => {
    const single = interestOnlyPlan(
      { frequency: 'MONTHLY', installmentAmount: 300_000, firstDate: '2027-01-05', finalDate: '2027-01-05', monthlyRate: null },
      principal,
    );
    expect(single.installments).toBe(1);
    expect(planFigures(single, principal)).toMatchObject({ total: 10_300_000, interest: 300_000, lastInstallment: 10_300_000 });
  });

  it('Pagar cuota propone todo como intereses hasta la última', () => {
    expect(nextInstallmentAmount(interestOnly, principal, loan(0), '2027-01-05')).toBe(300_000);
    expect(proposeLoanPayment(interestOnly, principal, loan(0), 300_000, '2027-01-05')).toMatchObject({
      capital: 0,
      interest: 300_000,
    });
    expect(proposeLoanPayment(interestOnly, principal, loan(0), 900_000, '2027-03-05')).toMatchObject({
      capital: 0,
      interest: 900_000,
    });
  });

  it('la última propone todo el capital pendiente más los intereses de la cuota', () => {
    const paid = loan(1_500_000);
    expect(nextInstallmentAmount(interestOnly, principal, paid, '2027-06-05')).toBe(10_300_000);
    expect(proposeLoanPayment(interestOnly, principal, paid, 10_300_000, '2027-06-05')).toMatchObject({
      capital: 10_000_000,
      interest: 300_000,
    });
  });

  it('con capital abonado, la última propone el capital que quede', () => {
    const paid = loan(1_500_000, 6_000_000);
    expect(nextInstallmentAmount(interestOnly, principal, paid, '2027-06-05')).toBe(6_300_000);
    expect(proposeLoanPayment(interestOnly, principal, paid, 6_300_000, '2027-06-05')).toMatchObject({
      capital: 6_000_000,
      interest: 300_000,
    });
  });

  it('un pago menor que los intereses de la última cuota es todo intereses', () => {
    expect(proposeLoanPayment(interestOnly, principal, loan(1_500_000), 200_000, '2027-06-05')).toMatchObject({
      capital: 0,
      interest: 200_000,
    });
  });

  it('lo que falta con intereses es el capital más los intereses que quedan', () => {
    const rows = (paid: number, today: string, interestPaid = Math.min(paid, 1_800_000)) =>
      loanInstallments(interestOnly, principal, { paid, interestPaid, status: 'OPEN' }, today);
    expect(loanPlanStanding(rows(0, '2027-01-01'), principal, 'INTEREST_ONLY')).toMatchObject({
      remaining: 11_800_000,
      overdue: 0,
      nextInstallment: { number: 1, dueDate: '2027-01-05', pending: 300_000 },
    });
    expect(loanPlanStanding(rows(600_000, '2027-03-06'), principal, 'INTEREST_ONLY')).toMatchObject({
      remaining: 11_200_000,
      overdue: 300_000,
    });
    expect(loanPlanStanding(rows(11_000_000, '2027-06-06'), 500_000, 'INTEREST_ONLY')).toMatchObject({
      remaining: 800_000,
    });
  });

  it('la tasa mensual propone el valor: $10.000.000 al 3 % son $300.000 al mes', () => {
    expect(suggestedInterest({ principal, monthlyRate: 3, frequency: 'MONTHLY' })).toBe(300_000);
    expect(suggestedInterest({ principal: 1_000_000, monthlyRate: 10, frequency: 'DAILY' })).toBe(3_333);
    expect(suggestedInterest({ principal: 1_000_000, monthlyRate: 10, frequency: 'WEEKLY' })).toBe(23_333);
    expect(suggestedInterest({ principal, monthlyRate: null, frequency: 'MONTHLY' })).toBe(0);
  });

  describe('el capital pagado antes de la última cuota no cubre intereses', () => {
    const afterCapital = { paid: 5_000_000, interestPaid: 0, outstanding: 5_000_000 };

    it('con $5.000.000 solo a capital, ninguna cuota de intereses queda pagada y lo vencido son los intereses', () => {
      const rows = loanInstallments(interestOnly, principal, { paid: 5_000_000, interestPaid: 0, status: 'OPEN' }, '2027-03-06');
      expect(rows.map((row) => [row.status, row.pending])).toEqual([
        ['OVERDUE', 300_000],
        ['OVERDUE', 300_000],
        ['OVERDUE', 300_000],
        ['UPCOMING', 300_000],
        ['UPCOMING', 300_000],
        ['UPCOMING', 5_300_000],
      ]);
      expect(loanPlanStanding(rows, 5_000_000, 'INTEREST_ONLY')).toMatchObject({
        remaining: 6_800_000,
        overdue: 900_000,
        nextInstallment: { number: 1, pending: 300_000 },
      });
    });

    it('Pagar cuota sigue proponiendo $300.000 de intereses y $0 de capital', () => {
      expect(nextInstallmentAmount(interestOnly, principal, afterCapital, '2027-03-06')).toBe(300_000);
      expect(proposeLoanPayment(interestOnly, principal, afterCapital, 300_000, '2027-03-06')).toMatchObject({
        capital: 0,
        interest: 300_000,
      });
    });

    it('pagar todo lo que queda cobra los $1.800.000 de intereses y el capital', () => {
      expect(proposeLoanPayment(interestOnly, principal, afterCapital, 6_800_000, '2027-06-05')).toMatchObject({
        capital: 5_000_000,
        interest: 1_800_000,
      });
    });

    it('la última cuota pide los intereses que falten más el capital que quede', () => {
      const paid = { paid: 6_500_000, interestPaid: 1_500_000, outstanding: 5_000_000 };
      expect(nextInstallmentAmount(interestOnly, principal, paid, '2027-06-05')).toBe(5_300_000);
    });

    it('el préstamo se cubre entero con los intereses de todas las cuotas y todo el capital', () => {
      const rows = loanInstallments(interestOnly, principal, { paid: 11_800_000, interestPaid: 1_800_000, status: 'OPEN' }, '2027-06-06');
      expect(rows.every((row) => row.status === 'PAID')).toBe(true);
    });

    it('al pasar de cuotas iguales a solo intereses con pagos hechos, los pagos cubren intereses solo con su parte de intereses', () => {
      const rows = loanInstallments(interestOnly, principal, { paid: 1_000_000, interestPaid: 166_667, status: 'OPEN' }, '2027-01-06');
      expect(rows[0]).toMatchObject({ status: 'OVERDUE', pending: 133_333 });
      expect(rows[5]).toMatchObject({ pending: 300_000 + 10_000_000 - 833_333 });
      expect(loanPlanStanding(rows, 9_166_667, 'INTEREST_ONLY').remaining).toBe(9_166_667 + 1_800_000 - 166_667);
    });
  });

  describe('loanPlanProblem', () => {
    const problem = (changes: Partial<Parameters<typeof interestOnlyPlan>[0]>, loanDate = '2026-12-01') =>
      loanPlanProblem(
        interestOnlyPlan(
          {
            frequency: 'MONTHLY',
            installmentAmount: 300_000,
            firstDate: '2027-01-05',
            finalDate: '2027-06-05',
            monthlyRate: null,
            ...changes,
          },
          principal,
        ),
        principal,
        loanDate,
      );

    it('acepta el ejemplo C', () => {
      expect(problem({})).toBeNull();
    });

    it('rechaza intereses en cero o con más de dos decimales', () => {
      expect(problem({ installmentAmount: 0 })).toBe('Los intereses por cuota deben ser mayores a 0');
      expect(problem({ installmentAmount: 100.123 })).toBe('Los intereses por cuota admiten como mucho dos decimales');
    });

    it('rechaza una fecha final antes de la primera', () => {
      expect(problem({ finalDate: '2027-01-04' })).toBe('La fecha final no puede ser antes de la primera cuota');
      expect(problem({ finalDate: '2027-02-30' })).toBe('La fecha final no es válida');
    });

    it('rechaza más de 400 cuotas', () => {
      expect(problem({ frequency: 'DAILY', finalDate: '2028-03-01' })).toBe('El número de cuotas va de 1 a 400');
      expect(problem({ frequency: 'DAILY', firstDate: '2027-01-01', finalDate: '2028-02-04' })).toBeNull();
    });

    it('la primera cuota no va antes del préstamo', () => {
      expect(problem({}, '2027-01-06')).toBe('La primera cuota no puede ser antes del préstamo');
    });
  });
});
