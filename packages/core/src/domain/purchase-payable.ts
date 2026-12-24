import type { PurchaseStatus } from '../generated/prisma/enums.js';

export type PurchasePaymentStatus = 'PAID' | 'OWING' | 'NO_PAYMENT_DATA';

export interface PurchasePayable {
  paid: number;
  balance: number;
  paymentStatus: PurchasePaymentStatus | null;
}

interface Amount {
  toString(): string;
}

export interface PayablePurchase {
  status: PurchaseStatus;
  total: Amount;
  paymentsTracked: boolean;
  payments: { amount: Amount }[];
}

export const toCents = (amount: Amount): number => Math.round(Number(amount.toString()) * 100);

export const paidCentsOf = (purchase: Pick<PayablePurchase, 'payments'>): number =>
  purchase.payments.reduce((sum, payment) => sum + toCents(payment.amount), 0);

export function payableCents(purchase: Omit<PayablePurchase, 'payments'>, paidCents: number): number | null {
  if (purchase.status === 'CANCELLED') return null;
  if (purchase.status === 'RECEIVED' && !purchase.paymentsTracked) return null;
  return Math.max(toCents(purchase.total) - paidCents, 0);
}

export function purchasePayable(purchase: PayablePurchase): PurchasePayable {
  const paidCents = paidCentsOf(purchase);
  const paid = paidCents / 100;
  if (purchase.status !== 'RECEIVED') return { paid, balance: 0, paymentStatus: null };
  const balanceCents = payableCents(purchase, paidCents);
  if (balanceCents === null) return { paid, balance: 0, paymentStatus: 'NO_PAYMENT_DATA' };
  return { paid, balance: balanceCents / 100, paymentStatus: balanceCents === 0 ? 'PAID' : 'OWING' };
}
