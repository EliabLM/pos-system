import { dayKey } from '../audit/format';
import { purchaseMoney } from './purchase-payments';

export type PaymentPlanFrequency = 'ONCE' | 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY';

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

export interface Installment extends ScheduledInstallment {
  number: number;
  pending: number;
  status: 'PAID' | 'OVERDUE' | 'UPCOMING';
}

export const FREQUENCIES: { value: PaymentPlanFrequency; label: string }[] = [
  { value: 'ONCE', label: 'Una vez' },
  { value: 'WEEKLY', label: 'Semanal' },
  { value: 'BIWEEKLY', label: 'Quincenal' },
  { value: 'MONTHLY', label: 'Mensual' },
];

const EVERY = { WEEKLY: 'cada semana', BIWEEKLY: 'cada 15 días', MONTHLY: 'cada mes' } as const;
const STEP_DAYS = { WEEKLY: 7, BIWEEKLY: 15 } as const;
const DAY_MS = 24 * 60 * 60 * 1000;

const cents = (amount: number) => Math.round(amount * 100);

const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00.000Z`) + days * DAY_MS).toISOString().slice(0, 10);

function addMonthsKeepingDay(firstDate: string, months: number): string {
  const [year = 0, month = 1, day = 1] = firstDate.split('-').map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.toISOString().slice(0, 10);
}

function dueDate(rule: Pick<PaymentPlanRule, 'frequency' | 'firstDate'>, index: number): string {
  if (rule.frequency === 'ONCE') return rule.firstDate;
  if (rule.frequency === 'MONTHLY') return addMonthsKeepingDay(rule.firstDate, index);
  return addDays(rule.firstDate, index * STEP_DAYS[rule.frequency]);
}

export function installmentCount(rule: PaymentPlanRule, amount: number): number {
  const totalCents = cents(amount);
  if (totalCents <= 0) return 0;
  if (rule.frequency === 'ONCE' || rule.installmentAmount === null) return 1;
  const stepCents = cents(rule.installmentAmount);
  return stepCents <= 0 ? 1 : Math.ceil(totalCents / stepCents);
}

export function scheduleInstallments(rule: PaymentPlanRule, amount: number): ScheduledInstallment[] {
  const totalCents = cents(amount);
  const count = installmentCount(rule, amount);
  const stepCents = rule.frequency === 'ONCE' || rule.installmentAmount === null ? totalCents : cents(rule.installmentAmount);
  return Array.from({ length: count }, (_, index) => ({
    dueDate: dueDate(rule, index),
    amount: (index === count - 1 ? totalCents - stepCents * index : stepCents) / 100,
  }));
}

export function coverInstallments(schedule: ScheduledInstallment[], coveredAmount: number, today: string): Installment[] {
  let leftCents = cents(coveredAmount);
  return schedule.map((installment, index) => {
    const amountCents = cents(installment.amount);
    const coveredCents = Math.min(Math.max(leftCents, 0), amountCents);
    leftCents -= coveredCents;
    const pendingCents = amountCents - coveredCents;
    const status = pendingCents === 0 ? 'PAID' : installment.dueDate < today ? 'OVERDUE' : 'UPCOMING';
    return { number: index + 1, dueDate: installment.dueDate, amount: installment.amount, pending: pendingCents / 100, status };
  });
}

export interface PlanDraft {
  frequency: PaymentPlanFrequency;
  installmentAmount: number | null;
  firstDate: string;
}

export function planDescription(plan: PaymentPlanRule, day: (value: string) => string): string {
  if (plan.frequency === 'ONCE') return `Todo el saldo en una sola fecha: el ${day(plan.firstDate)}.`;
  return `${purchaseMoney(plan.installmentAmount ?? 0)} ${EVERY[plan.frequency]} desde el ${day(plan.firstDate)}. La última cuota es lo que reste.`;
}

const validInstallment = (draft: PlanDraft) =>
  draft.frequency === 'ONCE' ||
  (draft.installmentAmount !== null && Number.isFinite(draft.installmentAmount) && draft.installmentAmount > 0);

export function planPreview(draft: PlanDraft, balance: number): ScheduledInstallment[] {
  if (!draft.firstDate || !validInstallment(draft)) return [];
  const rule: PaymentPlanRule = {
    frequency: draft.frequency,
    installmentAmount: draft.frequency === 'ONCE' ? null : draft.installmentAmount,
    firstDate: draft.firstDate,
  };
  return installmentCount(rule, balance) > MAX_INSTALLMENTS ? [] : scheduleInstallments(rule, balance);
}

export function planErrors(draft: PlanDraft, balance: number) {
  const once = draft.frequency === 'ONCE';
  const tooMany =
    !once &&
    installmentCount(
      { frequency: draft.frequency, installmentAmount: draft.installmentAmount, firstDate: draft.firstDate },
      balance,
    ) > MAX_INSTALLMENTS;
  return {
    installmentAmount: !validInstallment(draft)
      ? 'Escribe un valor de cuota mayor a 0.'
      : tooMany
        ? `Serían más de ${MAX_INSTALLMENTS} cuotas: sube el valor de la cuota.`
        : null,
    firstDate: draft.firstDate ? null : once ? 'Escoge la fecha de pago.' : 'Escoge la primera fecha.',
  };
}

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / DAY_MS);

export function installmentNote(installment: Installment, { today, last }: { today: string; last: boolean }): string {
  if (installment.status === 'PAID') return '';
  const partial = installment.pending < installment.amount ? `Faltan ${purchaseMoney(installment.pending)}` : '';
  if (installment.status === 'OVERDUE') {
    const days = daysBetween(installment.dueDate, today);
    const ago = `hace ${days} ${days === 1 ? 'día' : 'días'}`;
    return partial ? `${partial} · venció ${ago}` : `Venció ${ago}`;
  }
  if (partial) return partial;
  return last ? 'Última: lo que reste' : '';
}

export interface PlannedPurchase {
  total: number;
  plan: PaymentPlanRule | null;
  payments: readonly { id: string; amount: number; paymentDate: string }[];
  discounts: readonly { amount: number }[];
}

function installmentsOf(purchase: PlannedPurchase, plan: PaymentPlanRule, payments: PlannedPurchase['payments'], now: Date) {
  const sum = (amounts: number[]) => amounts.reduce((total, amount) => total + cents(amount), 0);
  const covering = sum(payments.filter((payment) => payment.paymentDate >= plan.firstDate).map((payment) => payment.amount));
  const balance = Math.max(
    cents(purchase.total) - sum(payments.map((payment) => payment.amount)) - sum(purchase.discounts.map((discount) => discount.amount)),
    0,
  );
  return coverInstallments(scheduleInstallments(plan, (balance + covering) / 100), covering / 100, dayKey(now));
}

export function reopenedInstallments(purchase: PlannedPurchase, paymentId: string, now: Date): string[] {
  const { plan } = purchase;
  if (!plan) return [];
  const before = installmentsOf(purchase, plan, purchase.payments, now);
  const after = installmentsOf(
    purchase,
    plan,
    purchase.payments.filter((payment) => payment.id !== paymentId),
    now,
  );
  return after
    .filter((installment) => installment.status === 'OVERDUE' && before[installment.number - 1]?.status !== 'OVERDUE')
    .map((installment) => installment.dueDate);
}

export function reopenedText(dueDates: string[], day: (value: string) => string): string {
  if (dueDates.length === 0) return '';
  if (dueDates.length === 1) return `la cuota del ${day(dueDates[0] ?? '')} queda vencida otra vez`;
  const days = dueDates.map(day);
  return `las cuotas del ${days.slice(0, -1).join(', ')} y ${days.at(-1)} quedan vencidas otra vez`;
}
