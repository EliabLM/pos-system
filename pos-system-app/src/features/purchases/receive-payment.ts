import type { ReceivePurchaseRequest } from '@pos/dto-types';

import { shortDay } from '../expenses/format';
import { installmentCount, MAX_INSTALLMENTS, planErrors, scheduleInstallments, type PlanDraft } from './payment-plan';
import { purchaseMoney } from './purchase-payments';

export type ReceiveMode = 'full' | 'owing';

export interface ReceiveDraft {
  mode: ReceiveMode;
  methodId: string;
  initial: { amount: number; methodId: string } | null;
  plan: PlanDraft | null;
}

const toCents = (value: number) => Math.round(value * 100);

export function afterInitial(draft: ReceiveDraft, remaining: number): number {
  if (draft.mode === 'full') return 0;
  const paid = draft.initial && Number.isFinite(draft.initial.amount) ? Math.max(draft.initial.amount, 0) : 0;
  return Math.max(toCents(remaining) - toCents(paid), 0) / 100;
}

export function receiveBody(draft: ReceiveDraft, remaining?: number): ReceivePurchaseRequest | undefined {
  if (remaining !== undefined && remaining <= 0) return undefined;
  if (draft.mode === 'full') return { payment: { paymentMethodId: draft.methodId } };
  const body: ReceivePurchaseRequest = {};
  if (draft.initial) body.payment = { paymentMethodId: draft.initial.methodId, amount: draft.initial.amount };
  if (draft.plan) {
    const { frequency, installmentAmount, firstDate } = draft.plan;
    body.plan = { frequency, firstDate, ...(frequency === 'ONCE' || installmentAmount === null ? {} : { installmentAmount }) };
  }
  return body.payment || body.plan ? body : undefined;
}

export function receiveErrors(draft: ReceiveDraft, remaining: number) {
  const errors = {
    method: null as string | null,
    initialAmount: null as string | null,
    initialMethod: null as string | null,
    plan: null as string | null,
    installmentAmount: null as string | null,
    firstDate: null as string | null,
  };
  if (draft.mode === 'full') return { ...errors, method: draft.methodId ? null : 'Escoge el medio de pago.' };
  if (draft.initial) {
    const { amount, methodId } = draft.initial;
    errors.initialAmount =
      Number.isNaN(amount) || amount <= 0
        ? 'Escribe el monto del pago inicial.'
        : toCents(amount) > toCents(remaining)
          ? `No puede pasar de lo que falta: ${purchaseMoney(remaining)}.`
          : null;
    errors.initialMethod = methodId ? null : 'Escoge el medio de pago.';
  }
  if (draft.plan) {
    const left = afterInitial(draft, remaining);
    if (left <= 0 && !errors.initialAmount) {
      errors.plan = 'El pago inicial cubre todo lo que falta: no queda saldo para un plan.';
    } else {
      const found = planErrors(draft.plan, left);
      errors.installmentAmount = found.installmentAmount;
      errors.firstDate = found.firstDate;
    }
  }
  return errors;
}

const FIRST_SHOWN = 3;

export const receiveDay = (value: string, today: string): string => {
  const text = shortDay(value);
  return value.slice(0, 4) === today.slice(0, 4) ? text.slice(0, text.lastIndexOf(' ')) : text;
};

export interface OwingSummary {
  title: string;
  rows: { date: string; amount: string }[];
  more: number;
}

export function owingSummary(draft: ReceiveDraft, remaining: number, day: (value: string) => string): OwingSummary | null {
  if (draft.mode !== 'owing') return null;
  const left = afterInitial(draft, remaining);
  if (left <= 0) return null;
  const owed = purchaseMoney(left);
  const plan = draft.plan;
  const valid =
    plan && plan.firstDate && (plan.frequency === 'ONCE' || (plan.installmentAmount !== null && plan.installmentAmount > 0));
  const bare = { title: `Quedas debiendo ${owed}`, rows: [], more: 0 };
  if (!plan || !valid) return bare;
  const rule = {
    frequency: plan.frequency,
    installmentAmount: plan.frequency === 'ONCE' ? null : plan.installmentAmount,
    firstDate: plan.firstDate,
  };
  const count = installmentCount(rule, left);
  if (count > MAX_INSTALLMENTS) return bare;
  const schedule = scheduleInstallments(rule, left);
  return {
    title: `${bare.title} en ${count} ${count === 1 ? 'cuota' : 'cuotas'}`,
    rows: schedule.slice(0, FIRST_SHOWN).map((row) => ({ date: day(row.dueDate), amount: purchaseMoney(row.amount) })),
    more: Math.max(schedule.length - FIRST_SHOWN, 0),
  };
}

export function receivedMessage(
  received: {
    balance: number;
    paymentStatus: 'PAID' | 'OWING' | 'NO_PAYMENT_DATA' | null;
    nextInstallment: { dueDate: string } | null;
    installments: unknown[];
  },
  day: (value: string) => string,
): string {
  if (received.paymentStatus === 'PAID') return 'La compra quedó pagada.';
  const owed = purchaseMoney(received.balance);
  const count = received.installments.length;
  if (count === 0 || !received.nextInstallment) return `Quedas debiendo ${owed}.`;
  return `Quedas debiendo ${owed} en ${count} ${count === 1 ? 'cuota' : 'cuotas'}; la primera el ${day(received.nextInstallment.dueDate)}.`;
}

export const receivesPayment = (draft: ReceiveDraft, remaining: number): boolean =>
  receiveBody(draft, remaining)?.payment !== undefined;

export const newPaymentIds = (before: readonly { id: string }[], after: readonly { id: string }[]): string[] => {
  const known = new Set(before.map((payment) => payment.id));
  return after.filter((payment) => !known.has(payment.id)).map((payment) => payment.id);
};
