import { formatPurchaseMoney } from '../../purchases/features/purchase-payments';
import { shortDay } from './accounts-payable';

type Kind = 'PURCHASE' | 'OPENING_BALANCE';

export function allocationNote(line: {
  plan: boolean;
  installmentsCovered: number;
  installmentsPending: number;
  installmentsPaid: number;
  installmentsLeft: number;
}): string {
  if (!line.plan) return 'Sin plan';
  const { installmentsCovered: covered, installmentsPending: pending, installmentsPaid: paid, installmentsLeft: left } = line;
  if (covered > 0 && left === 0) {
    if (covered === 1) return paid > 0 ? 'Cubre la cuota que falta' : 'Cubre la cuota';
    return paid > 0 ? `Cubre las ${covered} cuotas que faltan` : `Cubre las ${covered} cuotas`;
  }
  if (covered > 0) return `Cubre ${covered} de las ${pending} cuotas que faltan`;
  if (left < pending) return 'Baja la deuda y recorta las últimas cuotas';
  return 'Abona a la próxima cuota';
}

export function allocationTitle(line: {
  kind: Kind;
  purchaseNumber: string;
  purchaseDate: string;
  balanceDate: string | null;
}): string {
  if (line.kind === 'OPENING_BALANCE' && line.balanceDate) return `Saldo inicial · ${shortDay(line.balanceDate)}`;
  return `${line.purchaseNumber} · ${shortDay(line.purchaseDate.slice(0, 10))}`;
}

export function splitSavedText(result: { payments: unknown[]; balance: number }): string {
  const balance = `Saldo: ${formatPurchaseMoney(result.balance)}.`;
  return result.payments.length > 1
    ? `Pago registrado: ${result.payments.length} pagos, uno en cada compra. ${balance}`
    : `Pago registrado. ${balance}`;
}

export function paymentTargetText(payment: {
  advance: boolean;
  split: boolean;
  kind: Kind;
  balanceDate: string | null;
  purchaseNumber: string;
}): string {
  if (payment.advance) return `Anticipo ${payment.purchaseNumber}`;
  const target =
    payment.kind === 'OPENING_BALANCE' && payment.balanceDate
      ? `Saldo inicial ${shortDay(payment.balanceDate)}`
      : payment.purchaseNumber;
  return payment.split ? `${target} (repartido)` : target;
}

export const conflictAmount = (amount: number, balance: number): number =>
  Math.round(amount * 100) > Math.round(balance * 100) ? balance : amount;

export const balanceChanged = (before: number, after: number | undefined): boolean =>
  after !== undefined && Math.round(after * 100) !== Math.round(before * 100);
