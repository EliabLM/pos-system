import type { PurchaseSummary } from '@pos/dto-types';

type PurchaseStatus = PurchaseSummary['status'];
type PaymentStatus = PurchaseSummary['paymentStatus'];

export interface PurchaseState {
  label: string;
  className: string;
}

const TONES = {
  neutral: 'border-border bg-transparent text-muted-foreground',
  warning: 'border-transparent bg-amber-500/10 text-amber-700 dark:text-amber-400',
  danger: 'border-transparent bg-red-500/10 text-red-600 dark:text-red-400',
  success: 'border-transparent bg-green-500/10 text-green-700 dark:text-green-400',
  muted: 'border-transparent bg-muted text-muted-foreground',
} as const;

export function purchaseStateOf(purchase: {
  status: PurchaseStatus;
  paymentStatus: PaymentStatus;
  overdue: number;
}): PurchaseState {
  if (purchase.status === 'PENDING') return { label: 'Pendiente', className: TONES.neutral };
  if (purchase.status === 'CANCELLED') return { label: 'Cancelada', className: TONES.danger };
  switch (purchase.paymentStatus) {
    case 'PAID':
      return { label: 'Pagada', className: TONES.success };
    case 'OWING':
      if (purchase.overdue > 0) return { label: 'Vencida', className: TONES.danger };
      return { label: 'Con saldo', className: TONES.warning };
    default:
      return { label: 'Sin datos de pago', className: TONES.muted };
  }
}

export type PurchaseListFilter = 'all' | 'pending' | 'owing' | 'overdue';

export const LIST_FILTERS: { value: PurchaseListFilter; label: string }[] = [
  { value: 'all', label: 'Todas' },
  { value: 'pending', label: 'Pendientes' },
  { value: 'owing', label: 'Con saldo' },
  { value: 'overdue', label: 'Vencidas' },
];

export function listQueryOf(filter: PurchaseListFilter): {
  status?: 'PENDING';
  paymentStatus?: 'OWING';
  overdue?: 'true';
} {
  if (filter === 'pending') return { status: 'PENDING' };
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

const money = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export const formatPurchaseMoney = (value: number): string => money.format(value);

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
          ? `No puede pasar del saldo: ${formatPurchaseMoney(payable)}.`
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
  const payable = payableNow(purchase) ?? 0;
  return (toCents(payable) + toCents(currentAmount)) / 100;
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

export interface PaymentEdit {
  amount: number;
  paymentDate: string;
  paymentMethodId: string;
  notes: string;
}

export interface PaymentChanges {
  amount?: number;
  paymentDate?: string;
  paymentMethodId?: string;
  notes?: string | null;
}

export function changedPayment(payment: EditablePayment, edit: PaymentEdit): PaymentChanges {
  const notes = edit.notes.trim() || null;
  return {
    ...(toCents(edit.amount) !== toCents(payment.amount) ? { amount: edit.amount } : {}),
    ...(edit.paymentDate !== payment.paymentDate ? { paymentDate: edit.paymentDate } : {}),
    ...(edit.paymentMethodId !== payment.paymentMethod.id ? { paymentMethodId: edit.paymentMethodId } : {}),
    ...(notes !== payment.notes ? { notes } : {}),
  };
}
