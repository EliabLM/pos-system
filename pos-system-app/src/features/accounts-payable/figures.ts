import type { PaymentAllocationLine, PaymentPlan, SupplierDebtLine, SupplierOtherLine, SupplierPaymentLine } from '@pos/dto-types';

import { purchaseMoney } from '../purchases/purchase-payments';

type Kind = 'PURCHASE' | 'OPENING_BALANCE';

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'] as const;

const partsOf = (day: string) => {
  const [year = '', month = '1', date = '1'] = day.split('-');
  return { year, month: MONTHS[Number(month) - 1] ?? '', date: Number(date) };
};

export function dayText(day: string, withYear = false): string {
  const { year, month, date } = partsOf(day);
  return `${date} ${month}${withYear ? ` ${year}` : ''}`;
}

export const isoDayText = (iso: string, withYear = false) => dayText(iso.slice(0, 10), withYear);

export function upcomingText({ from, to }: { from: string; to: string }): string {
  const start = partsOf(from);
  const end = partsOf(to);
  const range =
    start.month === end.month && start.year === end.year
      ? `Del ${start.date} al ${end.date} ${end.month}`
      : `Del ${start.date} ${start.month} al ${end.date} ${end.month}`;
  return `${range} · sin lo vencido`;
}

export const countText = (count: number): string => (count === 1 ? '1 proveedor' : `${count} proveedores`);

export function dueText({
  overdue,
  next,
}: {
  overdue: number;
  next: { dueDate: string; amount: number } | null;
}): string {
  if (next) return `Próxima: ${dayText(next.dueDate)} · ${purchaseMoney(next.amount)}`;
  return overdue > 0 ? 'Sin cuotas por venir' : 'Sin plan';
}

export function debtStateOf({ overdue }: { overdue: number }): { label: string; tone: 'danger' | 'warning' } {
  return overdue > 0 ? { label: 'Vencida', tone: 'danger' } : { label: 'Con saldo', tone: 'warning' };
}

const EVERY = { WEEKLY: 'cada semana', BIWEEKLY: 'cada 15 días', MONTHLY: 'cada mes' } as const;

export function debtPlanText(debt: { plan: PaymentPlan | null; notes: string | null; kind: Kind }): string {
  const { plan } = debt;
  const note = debt.kind === 'OPENING_BALANCE' ? debt.notes : null;
  if (!plan) return note ? `Sin plan · ${note}` : 'Sin plan';
  const text =
    plan.frequency === 'ONCE'
      ? `Plan: una sola vez, el ${dayText(plan.firstDate)}`
      : `Plan: ${purchaseMoney(plan.installmentAmount ?? 0)} ${EVERY[plan.frequency]}`;
  return note ? `${text} · ${note}` : text;
}

export const paidAndDiscounted = (debt: Pick<SupplierDebtLine, 'paid' | 'discounted'>): number =>
  (Math.round(debt.paid * 100) + Math.round(debt.discounted * 100)) / 100;

export function allocationNote(line: Pick<
  PaymentAllocationLine,
  'plan' | 'installmentsCovered' | 'installmentsPending' | 'installmentsPaid' | 'installmentsLeft'
>): string {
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

export function allocationTitle(line: Pick<PaymentAllocationLine, 'kind' | 'purchaseNumber' | 'purchaseDate' | 'balanceDate'>): string {
  if (line.kind === 'OPENING_BALANCE' && line.balanceDate) return `Saldo inicial · ${dayText(line.balanceDate)}`;
  return `${line.purchaseNumber} · ${isoDayText(line.purchaseDate)}`;
}

export function splitSavedText(result: { payments: unknown[]; balance: number }): string {
  const balance = `Saldo: ${purchaseMoney(result.balance)}.`;
  return result.payments.length > 1
    ? `Pago registrado: ${result.payments.length} pagos, uno en cada compra. ${balance}`
    : `Pago registrado. ${balance}`;
}

export function paymentTargetText(
  payment: Pick<SupplierPaymentLine, 'advance' | 'split' | 'kind' | 'balanceDate' | 'purchaseNumber'>,
): string {
  if (payment.advance) return `Anticipo ${payment.purchaseNumber}`;
  const target =
    payment.kind === 'OPENING_BALANCE' && payment.balanceDate
      ? `Saldo inicial ${dayText(payment.balanceDate)}`
      : payment.purchaseNumber;
  return payment.split ? `${target} (repartido)` : target;
}

export const conflictAmount = (amount: number, balance: number): number =>
  Math.round(amount * 100) > Math.round(balance * 100) ? balance : amount;

export const balanceChanged = (before: number, after: number | undefined): boolean =>
  after !== undefined && Math.round(after * 100) !== Math.round(before * 100);

export function debtNote(debt: Pick<SupplierDebtLine, 'plan' | 'notes' | 'kind' | 'paid' | 'discounted' | 'total'>): string {
  if (debt.plan || debt.kind === 'OPENING_BALANCE') return debtPlanText(debt);
  return `Pagado y rebajas ${purchaseMoney(paidAndDiscounted(debt))} de ${purchaseMoney(debt.total)}`;
}

export function otherTitle(other: Pick<SupplierOtherLine, 'kind' | 'balanceDate' | 'purchaseNumber' | 'purchaseDate'>): string {
  if (other.kind === 'OPENING_BALANCE' && other.balanceDate) return `Saldo inicial · ${dayText(other.balanceDate)}`;
  return `${other.purchaseNumber} · ${isoDayText(other.purchaseDate)}`;
}

export function otherNote(other: Pick<SupplierOtherLine, 'status' | 'paymentStatus' | 'paid'>): string {
  if (other.status === 'PENDING') return other.paid > 0 ? `Anticipo ${purchaseMoney(other.paid)}` : 'Sin anticipos';
  if (other.paymentStatus === 'PAID') return other.paid > 0 ? 'Pagada' : 'Pagada al recibirla';
  return 'Recibida antes de Cuentas por pagar';
}

export function debtDetails(
  debt: Pick<SupplierDebtLine, 'plan' | 'kind' | 'total' | 'paid' | 'discounted' | 'nextInstallment'>,
): string[] {
  const lines: string[] = [];
  if (debt.plan || debt.kind === 'OPENING_BALANCE') {
    lines.push(`Total ${purchaseMoney(debt.total)} · Pagado y rebajas ${purchaseMoney(paidAndDiscounted(debt))}`);
  }
  if (debt.nextInstallment) {
    lines.push(`Próxima: ${dayText(debt.nextInstallment.dueDate)} · ${purchaseMoney(debt.nextInstallment.amount)}`);
  }
  return lines;
}
