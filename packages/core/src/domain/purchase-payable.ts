import type { PurchaseStatus } from '../generated/prisma/enums.js';
import { businessDayKey } from './business-day.js';
import {
  coverInstallments,
  scheduleInstallments,
  type Installment,
  type PaymentPlanFrequency,
  type PaymentPlanRule,
} from './payment-plan.js';

export type PurchasePaymentStatus = 'PAID' | 'OWING' | 'NO_PAYMENT_DATA';

export interface PurchasePayable {
  paid: number;
  balance: number;
  paymentStatus: PurchasePaymentStatus | null;
  overdue: number;
  plan: (PaymentPlanRule & { setAt: string }) | null;
  installments: Installment[];
  nextInstallment: { dueDate: string; amount: number } | null;
}

interface Amount {
  toString(): string;
}

export interface PayablePlan {
  planFrequency: PaymentPlanFrequency | null;
  planInstallment: Amount | null;
  planFirstDate: Date | null;
  planSetAt: Date | null;
}

export interface PayablePurchase extends PayablePlan {
  status: PurchaseStatus;
  total: Amount;
  paymentsTracked: boolean;
  payments: { amount: Amount; createdAt: Date }[];
}

export const toCents = (amount: Amount): number => Math.round(Number(amount.toString()) * 100);

export const paidCentsOf = (purchase: { payments: { amount: Amount }[] }): number =>
  purchase.payments.reduce((sum, payment) => sum + toCents(payment.amount), 0);

export function payableCents(
  purchase: Pick<PayablePurchase, 'status' | 'total' | 'paymentsTracked'>,
  paidCents: number,
): number | null {
  if (purchase.status === 'CANCELLED') return null;
  if (purchase.status === 'RECEIVED' && !purchase.paymentsTracked) return null;
  return Math.max(toCents(purchase.total) - paidCents, 0);
}

export function planRuleOf(purchase: PayablePlan): PaymentPlanRule | null {
  if (!purchase.planFrequency || !purchase.planFirstDate) return null;
  return {
    frequency: purchase.planFrequency,
    installmentAmount: purchase.planInstallment === null ? null : toCents(purchase.planInstallment) / 100,
    firstDate: purchase.planFirstDate.toISOString().slice(0, 10),
  };
}

const NO_PLAN = { overdue: 0, plan: null, installments: [], nextInstallment: null };

export function purchasePayable(purchase: PayablePurchase, now: Date = new Date()): PurchasePayable {
  const paidCents = paidCentsOf(purchase);
  const paid = paidCents / 100;
  if (purchase.status !== 'RECEIVED') return { paid, balance: 0, paymentStatus: null, ...NO_PLAN };
  const balanceCents = payableCents(purchase, paidCents);
  if (balanceCents === null) return { paid, balance: 0, paymentStatus: 'NO_PAYMENT_DATA', ...NO_PLAN };
  const balance = balanceCents / 100;
  const paymentStatus = balanceCents === 0 ? 'PAID' : 'OWING';
  const plan = planRuleOf(purchase);
  if (!plan || !purchase.planSetAt) return { paid, balance, paymentStatus, ...NO_PLAN };

  const setAt = purchase.planSetAt.getTime();
  const paidAfterPlanCents = paidCentsOf({ payments: purchase.payments.filter((payment) => payment.createdAt.getTime() > setAt) });
  const coveredByPlan = (balanceCents + paidAfterPlanCents) / 100;
  const installments = coverInstallments(scheduleInstallments(plan, coveredByPlan), paidAfterPlanCents / 100, businessDayKey(now));
  const overdueCents = installments
    .filter((installment) => installment.status === 'OVERDUE')
    .reduce((sum, installment) => sum + toCents(installment.pending), 0);
  const next = installments.find((installment) => installment.status !== 'PAID' && installment.status !== 'OVERDUE');
  return {
    paid,
    balance,
    paymentStatus,
    overdue: overdueCents / 100,
    plan: { ...plan, setAt: purchase.planSetAt.toISOString() },
    installments,
    nextInstallment: next ? { dueDate: next.dueDate, amount: next.pending } : null,
  };
}
