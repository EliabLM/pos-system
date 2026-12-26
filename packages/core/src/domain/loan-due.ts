import type { LoanInstallment, LoanPlanFrequency } from './loan-plan.js';
import { businessDayKey } from './business-day.js';
import { upcomingWindow } from './payable-figures.js';

export interface DueLoan {
  id: string;
  lender: string;
  frequency: LoanPlanFrequency;
  installments: readonly LoanInstallment[];
}

export interface DueLine {
  loanId: string;
  lender: string;
  frequency: LoanPlanFrequency;
  count: number;
  amount: number;
  installmentAmount: number | null;
  firstDate: string;
  lastDate: string;
}

export interface LoansDue {
  withPlan: number;
  overdue: { amount: number; count: number; lines: DueLine[] };
  today: { amount: number; count: number };
  upcoming: { from: string; to: string; amount: number; count: number; lines: DueLine[] };
}

const cents = (amount: number) => Math.round(amount * 100);

interface Group {
  loan: DueLoan;
  rows: { dueDate: string; cents: number }[];
}

function lineOf({ loan, rows }: Group): DueLine {
  const amounts = new Set(rows.map((row) => row.cents));
  const dates = rows.map((row) => row.dueDate).sort();
  return {
    loanId: loan.id,
    lender: loan.lender,
    frequency: loan.frequency,
    count: rows.length,
    amount: rows.reduce((total, row) => total + row.cents, 0) / 100,
    installmentAmount: amounts.size === 1 ? (rows[0] as { cents: number }).cents / 100 : null,
    firstDate: dates[0] as string,
    lastDate: dates[dates.length - 1] as string,
  };
}

const byAmount = (a: DueLine, b: DueLine) =>
  b.amount - a.amount || a.lender.localeCompare(b.lender, 'es') || a.loanId.localeCompare(b.loanId);

function linesOf(groups: Map<string, Group>): DueLine[] {
  return [...groups.values()].map(lineOf).sort(byAmount);
}

export function loansDue(loans: readonly DueLoan[], now: Date = new Date()): LoansDue {
  const window = upcomingWindow(now);
  const today = businessDayKey(now);
  const overdue = new Map<string, Group>();
  const upcoming = new Map<string, Group>();
  let todayCents = 0;
  let todayCount = 0;

  const add = (groups: Map<string, Group>, loan: DueLoan, installment: LoanInstallment) => {
    const group = groups.get(loan.id) ?? { loan, rows: [] };
    group.rows.push({ dueDate: installment.dueDate, cents: cents(installment.pending) });
    groups.set(loan.id, group);
  };

  for (const loan of loans) {
    for (const installment of loan.installments) {
      if (installment.status === 'OVERDUE') add(overdue, loan, installment);
      if (installment.status !== 'UPCOMING' || installment.dueDate > window.to) continue;
      add(upcoming, loan, installment);
      if (installment.dueDate === today) {
        todayCents += cents(installment.pending);
        todayCount += 1;
      }
    }
  }

  const overdueLines = linesOf(overdue);
  const upcomingLines = linesOf(upcoming);
  const sum = (lines: DueLine[]) => lines.reduce((total, line) => total + Math.round(line.amount * 100), 0) / 100;
  const count = (lines: DueLine[]) => lines.reduce((total, line) => total + line.count, 0);

  return {
    withPlan: loans.length,
    overdue: { amount: sum(overdueLines), count: count(overdueLines), lines: overdueLines },
    today: { amount: todayCents / 100, count: todayCount },
    upcoming: { ...window, amount: sum(upcomingLines), count: count(upcomingLines), lines: upcomingLines },
  };
}

export interface NextDue {
  number: number;
  dueDate: string;
  pending: number;
}

export function nextDueOf(installments: readonly LoanInstallment[]): NextDue | null {
  const next = installments.find((installment) => installment.status === 'UPCOMING');
  return next ? { number: next.number, dueDate: next.dueDate, pending: next.pending } : null;
}
