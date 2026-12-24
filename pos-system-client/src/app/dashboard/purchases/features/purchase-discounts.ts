import { formatPurchaseMoney } from './purchase-payments';

const toCents = (value: number) => Math.round(value * 100);

export interface DiscountDraft {
  amount: number;
  reason: string;
}

export function discountErrors(draft: DiscountDraft, limit: number) {
  return {
    amount:
      Number.isNaN(draft.amount) || draft.amount <= 0
        ? 'Escribe un monto mayor a 0.'
        : toCents(draft.amount) > toCents(limit)
          ? `No puede pasar del saldo: ${formatPurchaseMoney(limit)}.`
          : null,
    reason: draft.reason.trim() ? null : 'Escribe el motivo de la rebaja.',
  };
}

export const discountEditLimit = (purchase: { balance: number }, currentAmount: number): number =>
  (toCents(purchase.balance) + toCents(currentAmount)) / 100;

export const balanceAfterDiscountDelete = (purchase: { balance: number }, amount: number): number =>
  (toCents(purchase.balance) + toCents(amount)) / 100;

export interface DiscountChanges {
  amount?: number;
  reason?: string;
}

export function changedDiscount(
  discount: { amount: number; reason: string },
  edit: { amount: number; reason: string },
): DiscountChanges {
  const reason = edit.reason.trim();
  return {
    ...(toCents(edit.amount) !== toCents(discount.amount) ? { amount: edit.amount } : {}),
    ...(reason !== discount.reason ? { reason } : {}),
  };
}
