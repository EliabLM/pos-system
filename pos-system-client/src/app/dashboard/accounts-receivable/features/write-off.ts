import { businessDayKey } from '@pos/core/business-day';
import { formatPurchaseMoney } from '../../purchases/features/purchase-payments';
import { shortDay } from '../../accounts-payable/features/accounts-payable';

export const WRITE_OFF_REASON_MAX = 500;

export interface WriteOffView {
  reason: string;
  markedAt: string;
  markedBy: { id: string; name: string };
  lost: number;
  recovered: number;
  stillLost: number;
}

export interface WriteOffTarget {
  kind: 'SALE' | 'OPENING_BALANCE';
  saleNumber: string | null;
  customerName: string;
  balance: number;
}

export interface WriteOffBullet {
  strong: string | null;
  text: string;
}

export interface WriteOffPrompt {
  title: string;
  subtitle: string;
  loss: string;
  paid: string;
  bullets: WriteOffBullet[];
  hint: string;
  confirm: string;
}

const isSale = (target: Pick<WriteOffTarget, 'kind'>) => target.kind === 'SALE';

export function writeOffPrompt(target: WriteOffTarget & { paid: number }): WriteOffPrompt {
  return {
    title: isSale(target) ? `Dar por perdido el saldo de ${target.saleNumber ?? ''}`.trim() : 'Dar por perdido el saldo inicial',
    subtitle: target.customerName,
    loss: formatPurchaseMoney(target.balance),
    paid: formatPurchaseMoney(target.paid),
    bullets: [
      { strong: 'El stock no vuelve.', text: 'Si te devolvió la mercancía, anula la venta.' },
      { strong: null, text: 'Deja de sumar en Cuentas por cobrar y en lo vencido, y no sale en el Aviso de vencimientos.' },
      ...(isSale(target)
        ? []
        : [{ strong: null, text: 'Es un saldo inicial: POS nunca lo contó como venta, así que no resta en Pérdidas y ganancias.' }]),
      { strong: null, text: 'Si después paga, recibes el abono como siempre. Puedes deshacerlo cuando quieras.' },
    ],
    hint: isSale(target) ? 'Queda en la venta y en la Bitácora.' : 'Queda en el saldo inicial y en la Bitácora.',
    confirm: `Dar por perdido ${formatPurchaseMoney(target.balance)}`,
  };
}

export function writeOffReasonError(reason: string): string | null {
  const trimmed = reason.trim();
  if (!trimmed) return 'Escribe el motivo: te ayuda a recordar qué pasó.';
  if (trimmed.length > WRITE_OFF_REASON_MAX) return 'El motivo admite hasta 500 caracteres.';
  return null;
}

const markedDay = (writeOff: Pick<WriteOffView, 'markedAt'>) => businessDayKey(new Date(writeOff.markedAt));

export function writeOffBanner({ writeOff }: { writeOff: WriteOffView }) {
  return {
    title: `Saldo perdido desde el ${shortDay(markedDay(writeOff), true)}`,
    amount: formatPurchaseMoney(writeOff.lost),
    recovery:
      writeOff.recovered > 0
        ? `recuperado ${formatPurchaseMoney(writeOff.recovered)}, siguen perdidos ${formatPurchaseMoney(writeOff.stillLost)}`
        : null,
    detail: `Lo marcó ${writeOff.markedBy.name}: «${writeOff.reason}»`,
  };
}

export function recoveredWriteOffNotice({
  kind,
  writeOff,
  lastRecoveredAt,
}: {
  kind: WriteOffTarget['kind'];
  writeOff: WriteOffView;
  lastRecoveredAt: string | null;
}): string {
  const lost = kind === 'SALE' ? 'perdida' : 'perdido';
  if (writeOff.recovered === 0) {
    const covers = kind === 'SALE' ? 'la cubren' : 'lo cubren';
    return `Se dio por ${lost} el ${shortDay(markedDay(writeOff), true)}, pero los abonos de antes de la marca ya ${covers}: no quedó nada perdido.`;
  }
  const until = lastRecoveredAt ? ` al ${shortDay(businessDayKey(new Date(lastRecoveredAt)), true)}` : '';
  return `Estuvo ${lost} del ${shortDay(markedDay(writeOff), true)}${until}. Se recuperaron ${formatPurchaseMoney(writeOff.recovered)}.`;
}

export function recoveryNotice(writeOff: WriteOffView): { lead: string; strong: string; tail: string } {
  return {
    lead: `Faltan ${formatPurchaseMoney(writeOff.stillLost)}, perdidos desde el ${shortDay(markedDay(writeOff))}. Lo que pague cuenta como`,
    strong: 'recuperado',
    tail: '; el resto sigue perdido.',
  };
}

export const recoveryOverMax = (max: number): string =>
  `Faltan ${formatPurchaseMoney(max)}. Escribe ${formatPurchaseMoney(max)} o menos.`;

export function recoveryToast({ kind, amount, stillLost }: { kind: WriteOffTarget['kind']; amount: number; stillLost: number }): string {
  const left = Math.round((stillLost - amount) * 100) / 100;
  const rest =
    left > 0
      ? `Siguen perdidos ${formatPurchaseMoney(left)}.`
      : kind === 'SALE'
        ? 'La venta quedó pagada.'
        : 'El saldo inicial quedó pagado.';
  return `Abono recibido: ${formatPurchaseMoney(amount)} recuperados. ${rest}`;
}

export function undoWriteOffPrompt(
  target: WriteOffTarget & { dueDate: string | null; overdue: boolean; markedAt: string },
): { lead: string; due: string | null; tail: string } {
  const what = isSale(target) ? `de ${target.saleNumber ?? 'la venta'}` : 'del saldo inicial';
  return {
    lead: `${target.customerName} vuelve a deber ${formatPurchaseMoney(target.balance)} ${what},`,
    due: target.dueDate
      ? target.overdue
        ? `vencidos desde el ${shortDay(target.dueDate)}`
        : `que vencen el ${shortDay(target.dueDate)}`
      : null,
    tail: '. Vuelve a sumar en Cuentas por cobrar y en el Aviso de vencimientos.',
  };
}

export const isPastDueDay = (dueDate: string | null, now: Date = new Date()): boolean =>
  dueDate !== null && dueDate < businessDayKey(now);

export function canWriteOffSale(
  sale: { status: 'PAID' | 'CREDIT' | 'CANCELLED'; balance: number; writeOff: WriteOffView | null },
  role: string | null | undefined,
): boolean {
  return role === 'OWNER' && sale.status === 'CREDIT' && sale.balance > 0 && sale.writeOff === null;
}

export const writeOffToast = (target: WriteOffTarget): string =>
  isSale(target)
    ? `Saldo de ${target.saleNumber ?? 'la venta'} dado por perdido: ${formatPurchaseMoney(target.balance)}. El stock no cambió.`
    : `Saldo inicial de ${target.customerName} dado por perdido: ${formatPurchaseMoney(target.balance)}.`;

export const undoWriteOffToast = (target: WriteOffTarget): string =>
  isSale(target)
    ? `${target.saleNumber ?? 'La venta'} vuelve a deber ${formatPurchaseMoney(target.balance)}.`
    : `${target.customerName} vuelve a deber ${formatPurchaseMoney(target.balance)} del saldo inicial.`;

export const WRITE_OFF_UNKNOWN_NOTICE =
  'No sabemos si quedó marcado: se cortó la conexión. Reintentar manda lo mismo y no lo marca dos veces; Descartar revisa cómo quedó.';

export const writeOffOutcome = (status: number | null): 'UNKNOWN' | 'REJECTED' =>
  status === null || status >= 500 ? 'UNKNOWN' : 'REJECTED';

export const recoveryShiftLine = (
  shift: { cashRegister: { name: string; store: { name: string } } } | null,
): string | null => shift && `Entra hoy en tu turno: ${shift.cashRegister.name} · ${shift.cashRegister.store.name}.`;

export const lastRecoveredAt = (payments: { paymentDate: string; recovered: boolean }[]): string | null =>
  payments.filter((payment) => payment.recovered).reduce<string | null>(
    (last, payment) => (last === null || new Date(payment.paymentDate) > new Date(last) ? payment.paymentDate : last),
    null,
  );

export const lostWhenSent = (frozen: number | null, current: number): number => frozen ?? current;
