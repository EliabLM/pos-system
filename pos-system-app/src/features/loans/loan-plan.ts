import { coverInstallments } from '../purchases/payment-plan';

export type LoanStatus = 'OPEN' | 'PAID';
export type InstallmentStatus = 'PAID' | 'OVERDUE' | 'UPCOMING';
export type ScheduleFrequency = 'DAILY' | 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY';

const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const isBusinessDay = (value: string) => DATE_ONLY.test(value);
const addDaysToBusinessDay = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00.000Z`) + days * DAY_MS).toISOString().slice(0, 10);

function addMonthsKeepingDay(firstDate: string, months: number): string {
  const [year = 0, month = 1, day = 1] = firstDate.split('-').map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.toISOString().slice(0, 10);
}

export function installmentDueDate(rule: { frequency: ScheduleFrequency; firstDate: string }, index: number): string {
  switch (rule.frequency) {
    case 'DAILY':
      return addDaysToBusinessDay(rule.firstDate, index);
    case 'MONTHLY':
      return addMonthsKeepingDay(rule.firstDate, index);
    case 'WEEKLY':
      return addDaysToBusinessDay(rule.firstDate, index * 7);
    case 'BIWEEKLY':
      return addDaysToBusinessDay(rule.firstDate, index * 15);
  }
}

export const LOAN_PLAN_FREQUENCIES = ['DAILY', 'WEEKLY', 'BIWEEKLY', 'MONTHLY'] as const;
export type LoanPlanFrequency = (typeof LOAN_PLAN_FREQUENCIES)[number];

export const LOAN_PLAN_KINDS = ['EQUAL', 'INTEREST_ONLY'] as const;
export type LoanPlanKind = (typeof LOAN_PLAN_KINDS)[number];

export const MAX_LOAN_INSTALLMENTS = 400;
export const MAX_MONTHLY_RATE = 100;
export const MAX_PLAN_TOTAL = 9_999_999_999.99;

export const DAYS_PER_INSTALLMENT: Record<LoanPlanFrequency, number> = { DAILY: 1, WEEKLY: 7, BIWEEKLY: 15, MONTHLY: 30 };

export const INSTALLMENTS_MESSAGE = `El número de cuotas va de 1 a ${MAX_LOAN_INSTALLMENTS}`;
export const INSTALLMENT_AMOUNT_MESSAGE = 'El valor de la cuota debe ser mayor a 0';
export const INSTALLMENT_DECIMALS_MESSAGE = 'El valor de la cuota admite como mucho dos decimales';
export const TOTAL_MISMATCH_MESSAGE = 'El total no cuadra con las cuotas: la última quedaría en cero o mayor que las demás';
export const BELOW_PRINCIPAL_MESSAGE = 'Con estas cuotas devuelves menos que el capital';
export const FIRST_DATE_MESSAGE = 'La primera fecha no es válida';
export const FIRST_DATE_BEFORE_LOAN_MESSAGE = 'La primera cuota no puede ser antes del préstamo';
export const MONTHLY_RATE_MESSAGE = `La tasa mensual debe ser mayor a 0 y no pasar de ${MAX_MONTHLY_RATE} %, con dos decimales como mucho`;
export const PLAN_TOO_LARGE_MESSAGE = 'El total del plan es demasiado grande';
export const INTEREST_AMOUNT_MESSAGE = 'Los intereses por cuota deben ser mayores a 0';
export const INTEREST_DECIMALS_MESSAGE = 'Los intereses por cuota admiten como mucho dos decimales';
export const LAST_DATE_MESSAGE = 'La fecha final no es válida';
export const LAST_DATE_BEFORE_FIRST_MESSAGE = 'La fecha final no puede ser antes de la primera cuota';

export interface LoanPlan {
  kind?: LoanPlanKind | undefined;
  finalDate?: string | null | undefined;
  frequency: LoanPlanFrequency;
  installments: number;
  installmentAmount: number;
  total: number;
  firstDate: string;
  monthlyRate: number | null;
}

export interface LoanPlanFigures {
  total: number;
  interest: number;
  installmentCapital: number;
  installmentInterest: number;
  lastInstallment: number;
  lastDate: string;
}

export interface LoanInstallment {
  number: number;
  dueDate: string;
  amount: number;
  capital: number;
  interest: number;
  pending: number;
  pendingInterest?: number | undefined;
  status: InstallmentStatus;
}

export interface LoanPlanStanding {
  remaining: number;
  overdue: number;
  nextInstallment: { number: number; dueDate: string; pending: number } | null;
}

export type CoverStatus = Exclude<InstallmentStatus, 'PAID'>;

export interface CoveredInstallment {
  number: number;
  dueDate: string;
  covered: number;
  pending: number;
  status: CoverStatus;
}

export interface LoanPaymentProposal {
  capital: number;
  interest: number;
  covers: CoveredInstallment[];
}

interface ScheduledRow {
  dueDate: string;
  amountCents: number;
  interestCents: number;
  interestFirst: boolean;
}

export interface InterestOnlyInput {
  frequency: LoanPlanFrequency;
  installmentAmount: number;
  firstDate: string;
  finalDate: string;
  monthlyRate: number | null;
}

const validDay = (value: string) =>
  isBusinessDay(value) && new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;

const isInterestOnly = (plan: Pick<LoanPlan, 'kind'>) => plan.kind === 'INTEREST_ONLY';

const cents = (amount: number) => Math.round(amount * 100);
const toPesoCents = (value: number) => Math.round(value / 100) * 100;
const hasTwoDecimals = (value: number) => Number(value.toFixed(2)) === value;

export function suggestedInstallment(input: {
  principal: number;
  monthlyRate: number | null;
  frequency: LoanPlanFrequency;
  installments: number;
}): number {
  const principalCents = cents(input.principal);
  const rate = (input.monthlyRate ?? 0) / 100;
  const perInstallment =
    principalCents / input.installments + (principalCents * rate * DAYS_PER_INSTALLMENT[input.frequency]) / 30;
  return Math.round(perInstallment / 100);
}

export function suggestedInterest(input: {
  principal: number;
  monthlyRate: number | null;
  frequency: LoanPlanFrequency;
}): number {
  const rate = (input.monthlyRate ?? 0) / 100;
  return Math.round((cents(input.principal) * rate * DAYS_PER_INSTALLMENT[input.frequency]) / 30 / 100);
}

export function interestOnlyDates(rule: { frequency: LoanPlanFrequency; firstDate: string; finalDate: string }): string[] {
  const dates: string[] = [];
  for (let index = 0; index <= MAX_LOAN_INSTALLMENTS; index += 1) {
    const day = installmentDueDate(rule, index);
    if (day >= rule.finalDate) break;
    dates.push(day);
  }
  dates.push(rule.finalDate);
  return dates;
}

export function interestOnlyPlan(input: InterestOnlyInput, principal: number): LoanPlan {
  const validLast = validDay(input.finalDate) && validDay(input.firstDate) && input.finalDate >= input.firstDate;
  const installments = validLast ? interestOnlyDates(input).length : 0;
  return {
    kind: 'INTEREST_ONLY',
    frequency: input.frequency,
    installments,
    installmentAmount: input.installmentAmount,
    total: (cents(input.installmentAmount) * installments + cents(principal)) / 100,
    firstDate: input.firstDate,
    finalDate: input.finalDate,
    monthlyRate: input.monthlyRate,
  };
}

export const defaultPlanTotal = (installments: number, installmentAmount: number): number =>
  (cents(installmentAmount) * installments) / 100;

export function planTotal(input: {
  principal: number;
  frequency: LoanPlanFrequency;
  installments: number;
  installmentAmount: number;
  monthlyRate: number | null;
}): number {
  const principalCents = cents(input.principal);
  const rate = (input.monthlyRate ?? 0) / 100;
  const interestCents = toPesoCents((principalCents * rate * DAYS_PER_INSTALLMENT[input.frequency] * input.installments) / 30);
  const expectedCents = principalCents + interestCents;
  const plainCents = cents(input.installmentAmount) * input.installments;
  return Math.abs(plainCents - expectedCents) < roundingRoomCents(input.installments)
    ? expectedCents / 100
    : plainCents / 100;
}

const roundingRoomCents = (installments: number) => installments * 100;

function interestPerInstallmentCents(plan: LoanPlan, principal: number): number {
  const interestCents = Math.max(cents(plan.total) - cents(principal), 0);
  return toPesoCents(interestCents / plan.installments);
}

function interestOnlySchedule(plan: LoanPlan, principal: number): ScheduledRow[] {
  const interestCents = cents(plan.installmentAmount);
  const dates = interestOnlyDates({
    frequency: plan.frequency,
    firstDate: plan.firstDate,
    finalDate: plan.finalDate ?? plan.firstDate,
  });
  return dates.map((dueDate, index) => ({
    dueDate,
    amountCents: index === dates.length - 1 ? interestCents + cents(principal) : interestCents,
    interestCents,
    interestFirst: true,
  }));
}

function scheduleOf(plan: LoanPlan, principal: number): ScheduledRow[] {
  if (isInterestOnly(plan)) return interestOnlySchedule(plan, principal);
  const amountCents = cents(plan.installmentAmount);
  const totalCents = cents(plan.total);
  const interestCents = Math.max(totalCents - cents(principal), 0);
  const perInterest = interestPerInstallmentCents(plan, principal);
  const count = plan.installments;
  return Array.from({ length: count }, (_, index) => {
    const last = index === count - 1;
    const rowAmount = last ? totalCents - amountCents * (count - 1) : amountCents;
    const rowInterest = last ? interestCents - perInterest * (count - 1) : perInterest;
    return {
      dueDate: installmentDueDate(plan, index),
      amountCents: rowAmount,
      interestCents: Math.min(Math.max(rowInterest, 0), rowAmount),
      interestFirst: false,
    };
  });
}

export function planFigures(plan: LoanPlan, principal: number): LoanPlanFigures {
  if (isInterestOnly(plan)) {
    const rows = interestOnlySchedule(plan, principal);
    const last = rows[rows.length - 1] as ScheduledRow;
    const interestCents = rows.reduce((total, row) => total + row.interestCents, 0);
    return {
      total: rows.reduce((total, row) => total + row.amountCents, 0) / 100,
      interest: interestCents / 100,
      installmentCapital: 0,
      installmentInterest: last.interestCents / 100,
      lastInstallment: last.amountCents / 100,
      lastDate: last.dueDate,
    };
  }
  const totalCents = cents(plan.total);
  const amountCents = cents(plan.installmentAmount);
  const perInterest = interestPerInstallmentCents(plan, principal);
  return {
    total: totalCents / 100,
    interest: Math.max(totalCents - cents(principal), 0) / 100,
    installmentCapital: (amountCents - perInterest) / 100,
    installmentInterest: perInterest / 100,
    lastInstallment: (totalCents - amountCents * (plan.installments - 1)) / 100,
    lastDate: installmentDueDate(plan, plan.installments - 1),
  };
}

function interestOnlyProblem(plan: LoanPlan, loanDate: string): string | null {
  const amount = plan.installmentAmount;
  if (!Number.isFinite(amount) || amount <= 0) return INTEREST_AMOUNT_MESSAGE;
  if (!hasTwoDecimals(amount)) return INTEREST_DECIMALS_MESSAGE;
  if (!validDay(plan.firstDate)) return FIRST_DATE_MESSAGE;
  if (!plan.finalDate || !validDay(plan.finalDate)) return LAST_DATE_MESSAGE;
  if (plan.finalDate < plan.firstDate) return LAST_DATE_BEFORE_FIRST_MESSAGE;
  if (plan.installments < 1 || plan.installments > MAX_LOAN_INSTALLMENTS) return INSTALLMENTS_MESSAGE;
  if (cents(plan.total) > cents(MAX_PLAN_TOTAL)) return PLAN_TOO_LARGE_MESSAGE;
  if (plan.firstDate < loanDate) return FIRST_DATE_BEFORE_LOAN_MESSAGE;
  const rate = plan.monthlyRate;
  if (rate !== null && (!Number.isFinite(rate) || rate <= 0 || rate > MAX_MONTHLY_RATE || !hasTwoDecimals(rate))) {
    return MONTHLY_RATE_MESSAGE;
  }
  return null;
}

export function loanPlanProblem(plan: LoanPlan, principal: number, loanDate: string): string | null {
  if (isInterestOnly(plan)) return interestOnlyProblem(plan, loanDate);
  const count = plan.installments;
  if (!Number.isInteger(count) || count < 1 || count > MAX_LOAN_INSTALLMENTS) return INSTALLMENTS_MESSAGE;
  if (!Number.isFinite(plan.installmentAmount) || plan.installmentAmount <= 0) return INSTALLMENT_AMOUNT_MESSAGE;
  if (!hasTwoDecimals(plan.installmentAmount)) return INSTALLMENT_DECIMALS_MESSAGE;
  const amountCents = cents(plan.installmentAmount);
  const totalCents = cents(plan.total);
  const lastCents = totalCents - amountCents * (count - 1);
  if (!Number.isFinite(plan.total) || totalCents > cents(MAX_PLAN_TOTAL)) return PLAN_TOO_LARGE_MESSAGE;
  if (!hasTwoDecimals(plan.total) || lastCents <= 0 || lastCents >= amountCents + roundingRoomCents(count)) {
    return TOTAL_MISMATCH_MESSAGE;
  }
  if (totalCents < cents(principal)) return BELOW_PRINCIPAL_MESSAGE;
  if (!validDay(plan.firstDate)) return FIRST_DATE_MESSAGE;
  if (plan.firstDate < loanDate) return FIRST_DATE_BEFORE_LOAN_MESSAGE;
  const rate = plan.monthlyRate;
  if (rate !== null && (!Number.isFinite(rate) || rate <= 0 || rate > MAX_MONTHLY_RATE || !hasTwoDecimals(rate))) {
    return MONTHLY_RATE_MESSAGE;
  }
  return null;
}

function interestOnlyInstallments(
  rows: readonly ScheduledRow[],
  principal: number,
  loan: { paid: number; interestPaid?: number | undefined },
  today: string,
): LoanInstallment[] {
  const interestPaid = cents(loan.interestPaid ?? loan.paid);
  const capitalPaid = Math.max(cents(loan.paid) - interestPaid, 0);
  let interestLeft = interestPaid;
  return rows.map((row, index) => {
    const last = index === rows.length - 1;
    const interestCovered = Math.min(Math.max(interestLeft, 0), row.interestCents);
    interestLeft -= interestCovered;
    const interestPending = row.interestCents - interestCovered;
    const capitalPending = last ? Math.max(cents(principal) - capitalPaid, 0) : 0;
    const pending = interestPending + capitalPending;
    return {
      number: index + 1,
      dueDate: row.dueDate,
      amount: row.amountCents / 100,
      capital: (row.amountCents - row.interestCents) / 100,
      interest: row.interestCents / 100,
      pending: pending / 100,
      pendingInterest: interestPending / 100,
      status: pending === 0 ? 'PAID' : row.dueDate < today ? 'OVERDUE' : 'UPCOMING',
    };
  });
}

export function loanInstallments(
  plan: LoanPlan,
  principal: number,
  loan: { paid: number; status: LoanStatus; interestPaid?: number | undefined },
  today: string,
): LoanInstallment[] {
  const rows = scheduleOf(plan, principal);
  if (isInterestOnly(plan)) {
    const installments = interestOnlyInstallments(rows, principal, loan, today);
    return loan.status === 'PAID' ? installments.filter((installment) => installment.status === 'PAID') : installments;
  }
  const covered = coverInstallments(
    rows.map((row) => ({ dueDate: row.dueDate, amount: row.amountCents / 100 })),
    loan.paid,
    today,
  );
  const installments = covered.map((installment, index) => {
    const row = rows[index] as ScheduledRow;
    return {
      ...installment,
      capital: (row.amountCents - row.interestCents) / 100,
      interest: row.interestCents / 100,
    };
  });
  return loan.status === 'PAID' ? installments.filter((installment) => installment.status === 'PAID') : installments;
}

function pendingInterestCents(installment: LoanInstallment, kind: LoanPlanKind): number {
  if (kind === 'INTEREST_ONLY' && installment.pendingInterest !== undefined) return cents(installment.pendingInterest);
  const amountCents = cents(installment.amount);
  const interestCents = cents(installment.interest);
  const coveredCents = amountCents - cents(installment.pending);
  if (amountCents <= 0) return 0;
  return interestCents - Math.floor((interestCents * coveredCents) / amountCents / 100) * 100;
}

export function loanPlanStanding(
  installments: readonly LoanInstallment[],
  outstanding = 0,
  kind: LoanPlanKind = 'EQUAL',
): LoanPlanStanding {
  const pendingOf = (list: readonly LoanInstallment[]) => list.reduce((total, item) => total + cents(item.pending), 0) / 100;
  const next = installments.find((installment) => installment.status !== 'PAID');
  const interestLeft = installments.reduce((total, item) => total + pendingInterestCents(item, kind), 0);
  return {
    remaining: Math.max(cents(pendingOf(installments)), cents(outstanding) + interestLeft) / 100,
    overdue: pendingOf(installments.filter((installment) => installment.status === 'OVERDUE')),
    nextInstallment: next ? { number: next.number, dueDate: next.dueDate, pending: next.pending } : null,
  };
}

function interestUpTo(rows: readonly ScheduledRow[], coveredCents: number): number {
  let left = coveredCents;
  let interest = 0;
  for (const row of rows) {
    if (left <= 0) break;
    if (left >= row.amountCents) {
      interest += row.interestCents;
      left -= row.amountCents;
    } else if (row.interestFirst) {
      interest += Math.min(left, row.interestCents);
      left = 0;
    } else {
      interest += Math.floor((row.interestCents * left) / row.amountCents / 100) * 100;
      left = 0;
    }
  }
  return interest;
}

function proposeInterestOnlyPayment(
  rows: readonly ScheduledRow[],
  principal: number,
  loan: { paid: number; outstanding: number; interestPaid?: number | undefined },
  amount: number,
  today: string,
): LoanPaymentProposal {
  const before = interestOnlyInstallments(rows, principal, loan, today);
  const amountCents = Math.max(cents(amount), 0);
  const outstandingCents = cents(loan.outstanding);
  const interestPendingCents = before.reduce((total, row) => total + cents(row.pendingInterest ?? 0), 0);
  const capitalCents = Math.min(Math.max(amountCents - interestPendingCents, 0), outstandingCents);
  const interestCents = amountCents - capitalCents;

  let interestLeft = Math.min(interestCents, interestPendingCents);
  let capitalLeft = capitalCents;
  const covers: CoveredInstallment[] = [];
  before.forEach((row, index) => {
    const last = index === before.length - 1;
    const interestCovered = Math.min(interestLeft, cents(row.pendingInterest ?? 0));
    interestLeft -= interestCovered;
    const capitalPending = cents(row.pending) - cents(row.pendingInterest ?? 0);
    const capitalCovered = last ? Math.min(capitalLeft, capitalPending) : 0;
    capitalLeft -= capitalCovered;
    const covered = interestCovered + capitalCovered;
    if (covered > 0) {
      covers.push({
        number: row.number,
        dueDate: row.dueDate,
        covered: covered / 100,
        pending: (cents(row.pending) - covered) / 100,
        status: row.dueDate < today ? 'OVERDUE' : 'UPCOMING',
      });
    }
  });
  return { capital: capitalCents / 100, interest: interestCents / 100, covers };
}

export function proposeLoanPayment(
  plan: LoanPlan,
  principal: number,
  loan: { paid: number; outstanding: number; interestPaid?: number | undefined },
  amount: number,
  today: string,
): LoanPaymentProposal {
  const rows = scheduleOf(plan, principal);
  if (isInterestOnly(plan)) return proposeInterestOnlyPayment(rows, principal, loan, amount, today);
  const paidCents = cents(loan.paid);
  const amountCents = Math.max(cents(amount), 0);
  const outstandingCents = cents(loan.outstanding);
  const endCents = paidCents + amountCents;
  const totalCents = rows.reduce((total, row) => total + row.amountCents, 0);

  let interestCents = interestUpTo(rows, Math.min(endCents, totalCents)) - interestUpTo(rows, paidCents);
  if (amountCents - interestCents > outstandingCents) interestCents = amountCents - outstandingCents;

  const covers: CoveredInstallment[] = [];
  let start = 0;
  rows.forEach((row, index) => {
    const end = start + row.amountCents;
    const covered = Math.min(end, endCents) - Math.max(start, paidCents);
    if (covered > 0) {
      covers.push({
        number: index + 1,
        dueDate: row.dueDate,
        covered: covered / 100,
        pending: (end - Math.min(end, endCents)) / 100,
        status: row.dueDate < today ? 'OVERDUE' : 'UPCOMING',
      });
    }
    start = end;
  });

  return { capital: (amountCents - interestCents) / 100, interest: interestCents / 100, covers };
}

export function nextInstallmentAmount(
  plan: LoanPlan,
  principal: number,
  loan: { paid: number; outstanding: number; interestPaid?: number | undefined },
  today: string,
): number | null {
  const rows = scheduleOf(plan, principal);
  if (isInterestOnly(plan)) {
    const next = interestOnlyInstallments(rows, principal, loan, today).find((installment) => installment.status !== 'PAID');
    if (!next) return null;
    if (next.number < rows.length) return next.pending;
    return (cents(next.pendingInterest ?? 0) + cents(loan.outstanding)) / 100;
  }
  const paidCents = cents(loan.paid);
  const totalCents = rows.reduce((total, row) => total + row.amountCents, 0);
  if (paidCents >= totalCents) return null;
  const next = loanInstallments(plan, principal, { paid: loan.paid, status: 'OPEN' }, today).find(
    (installment) => installment.status !== 'PAID',
  );
  if (!next) return null;
  if (next.number < rows.length) return next.pending;
  const lastInterestCents = interestUpTo(rows, totalCents) - interestUpTo(rows, paidCents);
  return (cents(loan.outstanding) + lastInterestCents) / 100;
}
