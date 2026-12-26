import { addDaysToBusinessDay } from './business-day.js';

export const PAYMENT_PLAN_FREQUENCIES = ['ONCE', 'WEEKLY', 'BIWEEKLY', 'MONTHLY'] as const;
export type PaymentPlanFrequency = (typeof PAYMENT_PLAN_FREQUENCIES)[number];
export type ScheduleFrequency = PaymentPlanFrequency | 'DAILY';

export const MAX_INSTALLMENTS = 120;

export interface PaymentPlanRule {
  frequency: PaymentPlanFrequency;
  installmentAmount: number | null;
  firstDate: string;
}

export interface ScheduledInstallment {
  dueDate: string;
  amount: number;
}

export type InstallmentStatus = 'PAID' | 'OVERDUE' | 'UPCOMING';

export interface Installment extends ScheduledInstallment {
  number: number;
  pending: number;
  status: InstallmentStatus;
}

const STEP_DAYS: Record<'WEEKLY' | 'BIWEEKLY', number> = { WEEKLY: 7, BIWEEKLY: 15 };

const cents = (amount: number) => Math.round(amount * 100);

function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

function addMonthsKeepingDay(firstDate: string, months: number): string {
  const [year = 0, month = 1, day = 1] = firstDate.split('-').map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const targetDay = Math.min(day, lastDayOfMonth(target.getUTCFullYear(), target.getUTCMonth()));
  target.setUTCDate(targetDay);
  return target.toISOString().slice(0, 10);
}

export function installmentDueDate(rule: { frequency: ScheduleFrequency; firstDate: string }, index: number): string {
  switch (rule.frequency) {
    case 'ONCE':
      return rule.firstDate;
    case 'DAILY':
      return addDaysToBusinessDay(rule.firstDate, index);
    case 'MONTHLY':
      return addMonthsKeepingDay(rule.firstDate, index);
    case 'WEEKLY':
    case 'BIWEEKLY':
      return addDaysToBusinessDay(rule.firstDate, index * STEP_DAYS[rule.frequency]);
  }
}

export function installmentCount(rule: PaymentPlanRule, amount: number): number {
  const totalCents = cents(amount);
  if (totalCents <= 0) return 0;
  if (rule.frequency === 'ONCE' || rule.installmentAmount === null) return 1;
  const stepCents = cents(rule.installmentAmount);
  if (stepCents <= 0) return 1;
  return Math.ceil(totalCents / stepCents);
}

export function scheduleInstallments(rule: PaymentPlanRule, amount: number): ScheduledInstallment[] {
  const totalCents = cents(amount);
  const count = installmentCount(rule, amount);
  const stepCents = rule.frequency === 'ONCE' || rule.installmentAmount === null ? totalCents : cents(rule.installmentAmount);
  return Array.from({ length: count }, (_, index) => {
    const amountCents = index === count - 1 ? totalCents - stepCents * index : stepCents;
    return { dueDate: installmentDueDate(rule, index), amount: amountCents / 100 };
  });
}

export function coverInstallments(schedule: ScheduledInstallment[], coveredAmount: number, today: string): Installment[] {
  let leftCents = cents(coveredAmount);
  return schedule.map((installment, index) => {
    const amountCents = cents(installment.amount);
    const coveredCents = Math.min(Math.max(leftCents, 0), amountCents);
    leftCents -= coveredCents;
    const pendingCents = amountCents - coveredCents;
    const status: InstallmentStatus = pendingCents === 0 ? 'PAID' : installment.dueDate < today ? 'OVERDUE' : 'UPCOMING';
    return { number: index + 1, dueDate: installment.dueDate, amount: installment.amount, pending: pendingCents / 100, status };
  });
}
