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
  discounted: number;
  balance: number;
  paymentStatus: PurchasePaymentStatus | null;
  overdue: number;
  plan: PaymentPlanRule | null;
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
}

export interface PayablePurchase extends PayablePlan {
  status: PurchaseStatus;
  total: Amount;
  paymentsTracked: boolean;
  payments: { amount: Amount; paymentDate: Date }[];
  discounts: { amount: Amount }[];
}

export const toCents = (amount: Amount): number => Math.round(Number(amount.toString()) * 100);

export const paidCentsOf = (purchase: { payments: { amount: Amount }[] }): number =>
  purchase.payments.reduce((sum, payment) => sum + toCents(payment.amount), 0);

export const discountedCentsOf = (purchase: { discounts: { amount: Amount }[] }): number =>
  purchase.discounts.reduce((sum, discount) => sum + toCents(discount.amount), 0);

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
  const discounted = discountedCentsOf(purchase) / 100;
  if (purchase.status !== 'RECEIVED') return { paid, discounted, balance: 0, paymentStatus: null, ...NO_PLAN };
  const balanceCents = payableCents(purchase, paidCents + discountedCentsOf(purchase));
  if (balanceCents === null) return { paid, discounted, balance: 0, paymentStatus: 'NO_PAYMENT_DATA', ...NO_PLAN };
  const balance = balanceCents / 100;
  const paymentStatus = balanceCents === 0 ? 'PAID' : 'OWING';
  const plan = planRuleOf(purchase);
  if (!plan) return { paid, discounted, balance, paymentStatus, ...NO_PLAN };

  const coveringCents = paidCentsOf({
    payments: purchase.payments.filter((payment) => payment.paymentDate.toISOString().slice(0, 10) >= plan.firstDate),
  });
  const coveredByPlan = (balanceCents + coveringCents) / 100;
  const installments = coverInstallments(scheduleInstallments(plan, coveredByPlan), coveringCents / 100, businessDayKey(now));
  const overdueCents = installments
    .filter((installment) => installment.status === 'OVERDUE')
    .reduce((sum, installment) => sum + toCents(installment.pending), 0);
  const next = installments.find((installment) => installment.status !== 'PAID' && installment.status !== 'OVERDUE');
  return {
    paid,
    discounted,
    balance,
    paymentStatus,
    overdue: overdueCents / 100,
    plan,
    installments,
    nextInstallment: next ? { dueDate: next.dueDate, amount: next.pending } : null,
  };
}
