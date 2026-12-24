import { day } from './purchase-days';
import { formatPurchaseMoney } from './purchase-payments';

const toCents = (value: number) => Math.round(value * 100);

export interface OpeningBalanceDraft {
  amount: number;
  date: string;
}

export function openingBalanceErrors(draft: OpeningBalanceDraft, today: string, paid = 0) {
  return {
    amount:
      Number.isNaN(draft.amount) || draft.amount <= 0
        ? 'Escribe un monto mayor que 0.'
        : toCents(draft.amount) < toCents(paid)
          ? `No puede bajar de lo ya pagado: ${formatPurchaseMoney(paid)}.`
          : null,
    date: !draft.date ? 'Escoge la fecha del saldo.' : draft.date > today ? 'La fecha no puede ser futura.' : null,
  };
}

export interface OpeningBalanceEdit {
  amount: number;
  date: string;
  notes: string;
}

export interface OpeningBalanceChanges {
  amount?: number;
  date?: string;
  notes?: string | null;
}

export function changedOpeningBalance(
  balance: { total: number; balanceDate: string | null; notes: string | null },
  edit: OpeningBalanceEdit,
): OpeningBalanceChanges {
  const notes = edit.notes.trim() || null;
  return {
    ...(toCents(edit.amount) !== toCents(balance.total) ? { amount: edit.amount } : {}),
    ...(edit.date !== balance.balanceDate ? { date: edit.date } : {}),
    ...(notes !== balance.notes ? { notes } : {}),
  };
}

export const openingBalanceTitle = (balanceDate: string): string =>
  `Saldo inicial · ${day(`${balanceDate}T12:00:00-05:00`)}`;

export const canUndoStillOwed = (purchase: {
  stillOwed: boolean;
  payments: readonly unknown[];
  discounts: readonly unknown[];
}): boolean => purchase.stillOwed && purchase.payments.length === 0 && purchase.discounts.length === 0;

export const canDeleteOpeningBalance = (balance: {
  payments: readonly unknown[];
  discounts: readonly unknown[];
}): boolean => balance.payments.length === 0 && balance.discounts.length === 0;

export function purchaseName(purchase: {
  kind: 'PURCHASE' | 'OPENING_BALANCE';
  purchaseNumber: string;
  balanceDate: string | null;
}): { reference: string; subject: string; balanceOf: string } {
  if (purchase.kind === 'OPENING_BALANCE' && purchase.balanceDate) {
    const reference = openingBalanceTitle(purchase.balanceDate);
    return {
      reference,
      subject: 'El saldo inicial',
      balanceOf: `Lo que falta del saldo inicial del ${reference.replace('Saldo inicial · ', '')}`,
    };
  }
  return { reference: purchase.purchaseNumber, subject: 'La compra', balanceOf: `El saldo de ${purchase.purchaseNumber}` };
}
