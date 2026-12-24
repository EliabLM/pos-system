import type { PurchaseSummary } from '@pos/dto-types';

import { expenseMoney } from '../expenses/format';

type PurchaseStatus = PurchaseSummary['status'];
type PaymentStatus = PurchaseSummary['paymentStatus'];

export const purchaseMoney = (value: number): string => expenseMoney.format(value);

export type PurchaseTone = 'neutral' | 'warning' | 'danger' | 'success' | 'muted';

export function purchaseStateOf(purchase: { status: PurchaseStatus; paymentStatus: PaymentStatus; overdue: number }): {
  label: string;
  tone: PurchaseTone;
} {
  if (purchase.status === 'PENDING') return { label: 'Pendiente', tone: 'neutral' };
  if (purchase.status === 'CANCELLED') return { label: 'Cancelada', tone: 'danger' };
  switch (purchase.paymentStatus) {
    case 'PAID':
      return { label: 'Pagada', tone: 'success' };
    case 'OWING':
      return purchase.overdue > 0 ? { label: 'Vencida', tone: 'danger' } : { label: 'Con saldo', tone: 'warning' };
    default:
      return { label: 'Sin datos de pago', tone: 'muted' };
  }
}

export type PurchaseListFilter = 'all' | 'pending' | 'received' | 'owing' | 'overdue' | 'cancelled';

export const LIST_FILTERS: { value: PurchaseListFilter; label: string; empty: string }[] = [
  { value: 'all', label: 'Todas', empty: 'No hay compras' },
  { value: 'pending', label: 'Pendientes', empty: 'No hay compras pendientes' },
  { value: 'received', label: 'Recibidas', empty: 'No hay compras recibidas' },
  { value: 'owing', label: 'Con saldo', empty: 'No hay compras con saldo' },
  { value: 'overdue', label: 'Vencidas', empty: 'No hay compras vencidas' },
  { value: 'cancelled', label: 'Canceladas', empty: 'No hay compras canceladas' },
];

export function listQueryOf(filter: PurchaseListFilter): {
  status?: PurchaseStatus;
  paymentStatus?: 'OWING';
  overdue?: 'true';
} {
  if (filter === 'pending') return { status: 'PENDING' };
  if (filter === 'received') return { status: 'RECEIVED' };
  if (filter === 'cancelled') return { status: 'CANCELLED' };
  if (filter === 'overdue') return { overdue: 'true' };
  if (filter === 'owing') return { paymentStatus: 'OWING' };
  return {};
}

export interface PayableView {
  status: PurchaseStatus;
  paymentStatus: PaymentStatus;
  total: number;
  paid: number;
  balance: number;
}

const toCents = (value: number) => Math.round(value * 100);

export function payableNow(purchase: PayableView): number | null {
  if (purchase.status === 'CANCELLED') return null;
  if (purchase.status === 'PENDING') return Math.max(toCents(purchase.total) - toCents(purchase.paid), 0) / 100;
  if (purchase.paymentStatus === 'NO_PAYMENT_DATA') return null;
  return purchase.balance;
}

export interface PaymentDraft {
  amount: number;
  paymentDate: string;
  paymentMethodId: string;
}

export function paymentErrors(draft: PaymentDraft, payable: number, today: string) {
  return {
    amount:
      Number.isNaN(draft.amount) || draft.amount <= 0
        ? 'Escribe un monto mayor a 0.'
        : toCents(draft.amount) > toCents(payable)
          ? `No puede pasar del saldo: ${purchaseMoney(payable)}.`
          : null,
    paymentDate: !draft.paymentDate
      ? 'Escoge la fecha del pago.'
      : draft.paymentDate > today
        ? 'La fecha no puede ser futura.'
        : null,
    paymentMethodId: draft.paymentMethodId ? null : 'Escoge el medio de pago.',
  };
}

export function editLimit(purchase: PayableView, currentAmount: number): number {
  return (toCents(payableNow(purchase) ?? 0) + toCents(currentAmount)) / 100;
}

export function balanceAfterDelete(purchase: PayableView, amount: number): number {
  if (purchase.status === 'PENDING') {
    return Math.max(toCents(purchase.total) - toCents(purchase.paid) + toCents(amount), 0) / 100;
  }
  return (toCents(purchase.balance) + toCents(amount)) / 100;
}

interface EditablePayment {
  amount: number;
  paymentDate: string;
  paymentMethod: { id: string };
  notes: string | null;
}

export interface PaymentChanges {
  amount?: number;
  paymentDate?: string;
  paymentMethodId?: string;
  notes?: string | null;
}

export function changedPayment(
  payment: EditablePayment,
  edit: { amount: number; paymentDate: string; paymentMethodId: string; notes: string },
): PaymentChanges {
  const notes = edit.notes.trim() || null;
  return {
    ...(toCents(edit.amount) !== toCents(payment.amount) ? { amount: edit.amount } : {}),
    ...(edit.paymentDate !== payment.paymentDate ? { paymentDate: edit.paymentDate } : {}),
    ...(edit.paymentMethodId !== payment.paymentMethod.id ? { paymentMethodId: edit.paymentMethodId } : {}),
    ...(notes !== payment.notes ? { notes } : {}),
  };
}
