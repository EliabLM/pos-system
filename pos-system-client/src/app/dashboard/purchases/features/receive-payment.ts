import { MAX_INSTALLMENTS, installmentCount, scheduleInstallments, type PaymentPlanFrequency } from '@pos/core/payment-plan';
import { planErrors, type PlanDraft } from './payment-plan';
import { formatPurchaseMoney } from './purchase-payments';

export type ReceiveMode = 'full' | 'owing';

export interface ReceiveDraft {
  mode: ReceiveMode;
  methodId: string;
  initial: { amount: number; methodId: string } | null;
  plan: PlanDraft | null;
}

export interface ReceiveBody {
  payment?: { paymentMethodId: string; amount?: number };
  plan?: { frequency: PaymentPlanFrequency; installmentAmount?: number; firstDate: string };
}

const toCents = (value: number) => Math.round(value * 100);

export function afterInitial(draft: ReceiveDraft, remaining: number): number {
  if (draft.mode === 'full') return 0;
  const paid = draft.initial && Number.isFinite(draft.initial.amount) ? Math.max(draft.initial.amount, 0) : 0;
  return Math.max(toCents(remaining) - toCents(paid), 0) / 100;
}

export function receiveBody(draft: ReceiveDraft, remaining?: number): ReceiveBody | undefined {
  if (remaining !== undefined && remaining <= 0) return undefined;
  if (draft.mode === 'full') return { payment: { paymentMethodId: draft.methodId } };
  const body: ReceiveBody = {};
  if (draft.initial) body.payment = { paymentMethodId: draft.initial.methodId, amount: draft.initial.amount };
  if (draft.plan) {
    const { frequency, installmentAmount, firstDate } = draft.plan;
    body.plan = { frequency, firstDate, ...(frequency === 'ONCE' || installmentAmount === null ? {} : { installmentAmount }) };
  }
  return body.payment || body.plan ? body : undefined;
}

export function receiveErrors(draft: ReceiveDraft, remaining: number) {
  const none = { method: null, initialAmount: null, initialMethod: null, plan: null, installmentAmount: null, firstDate: null } as {
    method: string | null;
    initialAmount: string | null;
    initialMethod: string | null;
    plan: string | null;
    installmentAmount: string | null;
    firstDate: string | null;
  };
  if (draft.mode === 'full') return { ...none, method: draft.methodId ? null : 'Escoge el medio de pago.' };
  const errors = { ...none };
  if (draft.initial) {
    const { amount, methodId } = draft.initial;
    errors.initialAmount =
      Number.isNaN(amount) || amount <= 0
        ? 'Escribe el monto del pago inicial.'
        : toCents(amount) > toCents(remaining)
          ? `No puede pasar de lo que falta: ${formatPurchaseMoney(remaining)}.`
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

export function planBalanceOf(draft: ReceiveDraft, remaining: number): number {
  return afterInitial(draft, remaining);
}

const FIRST_SHOWN = 3;

export function owingSummary(
  draft: ReceiveDraft,
  remaining: number,
  day: (value: string) => string,
): { title: string; detail: string | null } | null {
  if (draft.mode !== 'owing') return null;
  const left = afterInitial(draft, remaining);
  if (left <= 0) return null;
  const owed = formatPurchaseMoney(left);
  const plan = draft.plan;
  const valid =
    plan && plan.firstDate && (plan.frequency === 'ONCE' || (plan.installmentAmount !== null && plan.installmentAmount > 0));
  if (!plan || !valid) return { title: `Quedas debiendo ${owed}`, detail: null };
  const rule = { frequency: plan.frequency, installmentAmount: plan.frequency === 'ONCE' ? null : plan.installmentAmount, firstDate: plan.firstDate };
  const count = installmentCount(rule, left);
  if (count > MAX_INSTALLMENTS) return { title: `Quedas debiendo ${owed}`, detail: null };
  const schedule = scheduleInstallments(rule, left);
  const shown = schedule.slice(0, FIRST_SHOWN).map((row) => `${day(row.dueDate)}: ${formatPurchaseMoney(row.amount)}`);
  if (schedule.length > FIRST_SHOWN) shown.push(`y ${schedule.length - FIRST_SHOWN} más`);
  return {
    title: `Quedas debiendo ${owed} en ${count} ${count === 1 ? 'cuota' : 'cuotas'}`,
    detail: shown.join(' · '),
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
  const owed = formatPurchaseMoney(received.balance);
  const count = received.installments.length;
  if (count === 0 || !received.nextInstallment) return `Quedas debiendo ${owed}.`;
  return `Quedas debiendo ${owed} en ${count} ${count === 1 ? 'cuota' : 'cuotas'}; la primera el ${day(received.nextInstallment.dueDate)}.`;
}

export const receivesPayment = (draft: ReceiveDraft, remaining: number): boolean =>
  receiveBody(draft, remaining)?.payment !== undefined;
