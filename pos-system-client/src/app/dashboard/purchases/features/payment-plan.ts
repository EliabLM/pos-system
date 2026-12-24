import {
  MAX_INSTALLMENTS,
  installmentCount,
  scheduleInstallments,
  type Installment,
  type PaymentPlanFrequency,
  type PaymentPlanRule,
  type ScheduledInstallment,
} from '@pos/core/payment-plan';
import { formatPurchaseMoney } from './purchase-payments';

export type { Installment, PaymentPlanFrequency, PaymentPlanRule };

export const FREQUENCIES: { value: PaymentPlanFrequency; label: string }[] = [
  { value: 'ONCE', label: 'Una sola vez' },
  { value: 'WEEKLY', label: 'Semanal' },
  { value: 'BIWEEKLY', label: 'Quincenal' },
  { value: 'MONTHLY', label: 'Mensual' },
];

const EVERY: Record<Exclude<PaymentPlanFrequency, 'ONCE'>, string> = {
  WEEKLY: 'cada semana',
  BIWEEKLY: 'cada 15 días',
  MONTHLY: 'cada mes',
};

export interface PlanDraft {
  frequency: PaymentPlanFrequency;
  installmentAmount: number | null;
  firstDate: string;
}

export function planDescription(plan: PaymentPlanRule, day: (value: string) => string): string {
  if (plan.frequency === 'ONCE') return `Todo el saldo en una sola fecha: el ${day(plan.firstDate)}.`;
  return `${formatPurchaseMoney(plan.installmentAmount ?? 0)} ${EVERY[plan.frequency]} desde el ${day(plan.firstDate)}. La última cuota es lo que reste.`;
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
  if (installmentCount(rule, balance) > MAX_INSTALLMENTS) return [];
  return scheduleInstallments(rule, balance);
}

export function planErrors(draft: PlanDraft, balance: number) {
  const once = draft.frequency === 'ONCE';
  return {
    installmentAmount: !validInstallment(draft)
      ? 'Escribe un valor de cuota mayor a 0.'
      : !once &&
          installmentCount({ frequency: draft.frequency, installmentAmount: draft.installmentAmount, firstDate: draft.firstDate }, balance) >
            MAX_INSTALLMENTS
        ? `Serían más de ${MAX_INSTALLMENTS} cuotas: sube el valor de la cuota.`
        : null,
    firstDate: draft.firstDate ? null : once ? 'Escoge la fecha de pago.' : 'Escoge la primera fecha.',
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / DAY_MS);

export function installmentNote(installment: Installment, { today, last }: { today: string; last: boolean }): string {
  if (installment.status === 'PAID') return '';
  const partial = installment.pending < installment.amount ? `Faltan ${formatPurchaseMoney(installment.pending)}` : '';
  if (installment.status === 'OVERDUE') {
    const days = daysBetween(installment.dueDate, today);
    const ago = `hace ${days} ${days === 1 ? 'día' : 'días'}`;
    return partial ? `${partial} · venció ${ago}` : `Venció ${ago}`;
  }
  if (partial) return partial;
  return last ? 'Última: lo que reste' : '';
}
