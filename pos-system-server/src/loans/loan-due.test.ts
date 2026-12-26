import { describe, expect, it } from 'vitest';
import { loansDue, type DueLoan } from '@pos/core/loan-due';
import { interestOnlyPlan, loanInstallments, type LoanPlan } from '@pos/core/loan-plan';
import { accountsPayableOf, upcomingWindow } from '@pos/core/payable-figures';

const NOW = new Date('2026-12-24T15:00:00.000Z');
const TODAY = '2026-12-24';

const daily = (firstDate: string): LoanPlan => ({
  frequency: 'DAILY',
  installments: 60,
  installmentAmount: 20_000,
  total: 1_200_000,
  firstDate,
  monthlyRate: 10,
});

const bank: LoanPlan = {
  frequency: 'MONTHLY',
  installments: 12,
  installmentAmount: 1_000_000,
  total: 12_000_000,
  firstDate: '2027-01-15',
  monthlyRate: null,
};

const dueLoan = (id: string, lender: string, plan: LoanPlan, principal: number, paid = 0): DueLoan => ({
  id,
  lender,
  frequency: plan.frequency,
  installments: loanInstallments(plan, principal, { paid, status: 'OPEN' }, TODAY),
});

describe('vencido, hoy y próximos 7 días de los préstamos', () => {
  it('un préstamo diario de $20.000 al día muestra 8 cuotas por $160.000 y nada vencido', () => {
    const due = loansDue([dueLoan('a', 'Don Efraín Rojas', daily('2026-12-24'), 1_000_000)], NOW);

    expect(due.overdue).toEqual({ amount: 0, count: 0, lines: [] });
    expect(due.today).toEqual({ amount: 20_000, count: 1 });
    expect(due.upcoming).toEqual({
      from: '2026-12-24',
      to: '2026-12-31',
      amount: 160_000,
      count: 8,
      lines: [
        {
          loanId: 'a',
          lender: 'Don Efraín Rojas',
          frequency: 'DAILY',
          count: 8,
          amount: 160_000,
          installmentAmount: 20_000,
          firstDate: '2026-12-24',
          lastDate: '2026-12-31',
        },
      ],
    });
    expect(due.withPlan).toBe(1);
  });

  it('con dos cuotas atrasadas marca $40.000 vencidos y la de hoy sigue siendo de hoy', () => {
    const due = loansDue([dueLoan('a', 'Don Efraín Rojas', daily('2026-12-22'), 1_000_000)], NOW);

    expect(due.overdue).toEqual({
      amount: 40_000,
      count: 2,
      lines: [
        {
          loanId: 'a',
          lender: 'Don Efraín Rojas',
          frequency: 'DAILY',
          count: 2,
          amount: 40_000,
          installmentAmount: 20_000,
          firstDate: '2026-12-22',
          lastDate: '2026-12-23',
        },
      ],
    });
    expect(due.today).toEqual({ amount: 20_000, count: 1 });
    expect(due.upcoming.amount).toBe(160_000);
    expect(due.upcoming.count).toBe(8);
  });

  it('la ventana de próximos 7 días es la misma de Cuentas por pagar', () => {
    const due = loansDue([dueLoan('a', 'Don Efraín Rojas', daily('2026-12-24'), 1_000_000)], NOW);
    const { summary } = accountsPayableOf([], NOW);

    expect({ from: due.upcoming.from, to: due.upcoming.to }).toEqual(upcomingWindow(NOW));
    expect({ from: summary.upcoming.from, to: summary.upcoming.to }).toEqual({ from: due.upcoming.from, to: due.upcoming.to });
  });

  it('una cuota mensual fuera de los 7 días no suma a próximos pero el préstamo cuenta con plan', () => {
    const due = loansDue([dueLoan('b', 'Financiera Monteverde', bank, 10_000_000)], NOW);

    expect(due.upcoming).toMatchObject({ amount: 0, count: 0, lines: [] });
    expect(due.overdue.amount).toBe(0);
    expect(due.withPlan).toBe(1);
  });

  it('suma varios préstamos en una línea cada uno, la de más plata primero', () => {
    const due = loansDue(
      [
        dueLoan('b', 'Financiera Monteverde', { ...bank, firstDate: '2026-12-28' }, 10_000_000),
        dueLoan('a', 'Don Efraín Rojas', daily('2026-12-24'), 1_000_000),
      ],
      NOW,
    );

    expect(due.upcoming.amount).toBe(1_160_000);
    expect(due.upcoming.count).toBe(9);
    expect(due.upcoming.lines.map((line) => [line.lender, line.count, line.amount])).toEqual([
      ['Financiera Monteverde', 1, 1_000_000],
      ['Don Efraín Rojas', 8, 160_000],
    ]);
  });

  it('si lo pagado deja media cuota pendiente, la línea no dice un valor de cuota único', () => {
    const due = loansDue([dueLoan('a', 'Don Efraín Rojas', daily('2026-12-24'), 1_000_000, 10_000)], NOW);

    expect(due.upcoming.amount).toBe(150_000);
    expect(due.upcoming.lines[0]).toMatchObject({ count: 8, amount: 150_000, installmentAmount: null });
    expect(due.today).toEqual({ amount: 10_000, count: 1 });
  });

  it('sin préstamos con plan todo es cero', () => {
    expect(loansDue([], NOW)).toEqual({
      withPlan: 0,
      overdue: { amount: 0, count: 0, lines: [] },
      today: { amount: 0, count: 0 },
      upcoming: { from: '2026-12-24', to: '2026-12-31', amount: 0, count: 0, lines: [] },
    });
  });

  it('en solo intereses la última cuota, con el capital, entra a los 7 días con todo su valor', () => {
    const plan = interestOnlyPlan(
      { frequency: 'MONTHLY', installmentAmount: 300_000, firstDate: '2026-12-24', finalDate: '2026-12-28', monthlyRate: null },
      10_000_000,
    );
    const due = loansDue([dueLoan('c', 'Inversiones Altamar', plan, 10_000_000)], NOW);

    expect(due.overdue.amount).toBe(0);
    expect(due.today).toEqual({ amount: 300_000, count: 1 });
    expect(due.upcoming.amount).toBe(10_600_000);
    expect(due.upcoming.lines[0]).toMatchObject({
      count: 2,
      amount: 10_600_000,
      installmentAmount: null,
      firstDate: '2026-12-24',
      lastDate: '2026-12-28',
    });
  });

  it('varios vencidos salen del que más debe vencido al que menos, y a igual monto por nombre', () => {
    const due = loansDue(
      [
        dueLoan('a', 'Marta Cárdenas', daily('2026-12-23'), 1_000_000),
        dueLoan('b', 'Don Efraín Rojas', daily('2026-12-21'), 1_000_000),
        dueLoan('c', 'Ana Prestamista', daily('2026-12-23'), 1_000_000),
      ],
      NOW,
    );

    expect(due.overdue.amount).toBe(100_000);
    expect(due.overdue.count).toBe(5);
    expect(due.overdue.lines.map((line) => [line.lender, line.amount])).toEqual([
      ['Don Efraín Rojas', 60_000],
      ['Ana Prestamista', 20_000],
      ['Marta Cárdenas', 20_000],
    ]);
  });
});
