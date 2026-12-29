import { dayText } from '../accounts-payable/figures';
import { purchaseMoney } from '../purchases/purchase-payments';
import { bogotaDay } from './figures';

export const WRITE_OFF_REASON_MAX = 500;

export interface WriteOffView {
  reason: string;
  markedAt: string;
  markedBy: { id: string; name: string };
  lost: number;
  recovered: number;
  stillLost: number;
}

export type WriteOffKind = 'SALE' | 'OPENING_BALANCE';

export interface WriteOffTarget {
  kind: WriteOffKind;
  saleNumber: string | null;
  customerName: string;
  balance: number;
}

const isSale = (target: Pick<WriteOffTarget, 'kind'>) => target.kind === 'SALE';

export const markedDay = (markedAt: string, withYear = false): string => dayText(bogotaDay(markedAt), withYear);

export function writeOffPrompt(target: WriteOffTarget & { paid: number }) {
  return {
    loss: purchaseMoney(target.balance),
    paid: purchaseMoney(target.paid),
    strong: 'El stock no vuelve.',
    text: ' Si te devolvió la mercancía, anula la venta. Deja de sumar en lo que te deben y en el Aviso de vencimientos. Puedes deshacerlo cuando quieras.',
    notes: isSale(target)
      ? []
      : ['Es un saldo inicial: POS nunca lo contó como venta, así que no resta en Pérdidas y ganancias.'],
    hint: isSale(target) ? 'Queda en la venta y en la Bitácora.' : 'Queda en el saldo inicial y en la Bitácora.',
    confirm: `Dar por perdido ${purchaseMoney(target.balance)}`,
  };
}

export function writeOffReasonError(reason: string): string | null {
  const trimmed = reason.trim();
  if (!trimmed) return 'Escribe el motivo: te ayuda a recordar qué pasó.';
  if (trimmed.length > WRITE_OFF_REASON_MAX) return 'El motivo admite hasta 500 caracteres.';
  return null;
}

export const writeOffToast = (target: WriteOffTarget): string =>
  isSale(target)
    ? `Saldo de ${target.saleNumber ?? 'la venta'} dado por perdido: ${purchaseMoney(target.balance)}. El stock no cambió.`
    : `Saldo inicial de ${target.customerName} dado por perdido: ${purchaseMoney(target.balance)}.`;

export const undoWriteOffToast = (target: WriteOffTarget): string =>
  isSale(target)
    ? `${target.saleNumber ?? 'La venta'} vuelve a deber ${purchaseMoney(target.balance)}.`
    : `${target.customerName} vuelve a deber ${purchaseMoney(target.balance)} del saldo inicial.`;

export const lastRecoveredAt = (payments: { paymentDate: string; recovered: boolean }[]): string | null =>
  payments.filter((payment) => payment.recovered).reduce<string | null>(
    (last, payment) => (last === null || new Date(payment.paymentDate) > new Date(last) ? payment.paymentDate : last),
    null,
  );

export function writeOffBanner(writeOff: WriteOffView) {
  return {
    title: `Saldo perdido desde el ${markedDay(writeOff.markedAt)}`,
    amount: purchaseMoney(writeOff.lost),
    recovery:
      writeOff.recovered > 0
        ? `recuperado ${purchaseMoney(writeOff.recovered)}, siguen perdidos ${purchaseMoney(writeOff.stillLost)}`
        : null,
    detail: `Lo marcó ${writeOff.markedBy.name}: «${writeOff.reason}»`,
  };
}

export const writtenOffSaleText = ({ stillLost, markedAt }: { stillLost: number; markedAt: string }): string =>
  stillLost === 0
    ? `Recuperado después de darlo por perdido el ${markedDay(markedAt)}`
    : `${purchaseMoney(stillLost)} perdidos desde el ${markedDay(markedAt)}`;

export function recoveredWriteOffNotice({
  kind,
  writeOff,
  lastRecoveredAt,
}: {
  kind: WriteOffKind;
  writeOff: WriteOffView;
  lastRecoveredAt: string | null;
}): string {
  const lost = kind === 'SALE' ? 'perdida' : 'perdido';
  if (writeOff.recovered === 0) {
    const covers = kind === 'SALE' ? 'la cubren' : 'lo cubren';
    return `Se dio por ${lost} el ${markedDay(writeOff.markedAt, true)}, pero los abonos de antes de la marca ya ${covers}: no quedó nada perdido.`;
  }
  const until = lastRecoveredAt ? ` al ${markedDay(lastRecoveredAt, true)}` : '';
  return `Estuvo ${lost} del ${markedDay(writeOff.markedAt, true)}${until}. Se recuperaron ${purchaseMoney(writeOff.recovered)}.`;
}

export function undoWriteOffPrompt(target: WriteOffTarget & { dueDate: string | null; overdue: boolean }) {
  const what = isSale(target) ? `de ${target.saleNumber ?? 'la venta'}` : 'del saldo inicial';
  return {
    lead: `${target.customerName} vuelve a deber ${purchaseMoney(target.balance)} ${what},`,
    due: target.dueDate
      ? target.overdue
        ? `vencidos desde el ${dayText(target.dueDate)}`
        : `que vencen el ${dayText(target.dueDate)}`
      : null,
    tail: '. Vuelve a sumar en Cuentas por cobrar y en el Aviso de vencimientos.',
  };
}

export const isPastDueDay = (dueDate: string | null, now: Date = new Date()): boolean =>
  dueDate !== null && dueDate < bogotaDay(now.toISOString());

export const recoveryNotice = (writeOff: WriteOffView) => ({
  lead: `Faltan ${purchaseMoney(writeOff.stillLost)}, perdidos desde el ${markedDay(writeOff.markedAt)}. Lo que pague cuenta como`,
  strong: 'recuperado',
  tail: '; el resto sigue perdido.',
});

export const recoveryOverMax = (max: number): string => `Faltan ${purchaseMoney(max)}. Escribe ${purchaseMoney(max)} o menos.`;

export function recoveryToast({ kind, amount, stillLost }: { kind: WriteOffKind; amount: number; stillLost: number }): string {
  const left = Math.round((stillLost - amount) * 100) / 100;
  const rest = left > 0 ? `Siguen perdidos ${purchaseMoney(left)}.` : kind === 'SALE' ? 'La venta quedó pagada.' : 'El saldo inicial quedó pagado.';
  return `Abono recibido: ${purchaseMoney(amount)} recuperados. ${rest}`;
}

export const lostWhenSent = (frozen: number | null, current: number): number => frozen ?? current;

interface Summary {
  lost: number;
  recovered: number;
  stillLost: number;
}

export const writtenOffCards = (summary: Summary) => ({
  still: { label: 'Siguen perdidos', value: purchaseMoney(summary.stillLost), hint: 'No cuentan en lo que te deben' },
  lost: { label: 'Dados por perdidos', value: purchaseMoney(summary.lost) },
  recovered: { label: 'Recuperado', value: purchaseMoney(summary.recovered) },
});

export function writtenOffRowTitle({
  kind,
  number,
  store,
  markedAt,
}: {
  kind: WriteOffKind;
  number: string | null;
  store: { name: string };
  markedAt: string;
}): string {
  return `${kind === 'SALE' ? (number ?? 'Venta') : 'Saldo inicial'} · ${store.name} · desde el ${markedDay(markedAt)}`;
}

export const writtenOffRowNote = ({ recovered }: { recovered: number }): string =>
  recovered > 0 ? `Recuperado ${purchaseMoney(recovered)}` : 'Nada recuperado';

export function writtenOffFooter(shown: number, total: number, canUndo = true): string {
  const noun = total === 1 ? 'saldo perdido' : 'saldos perdidos';
  const count = shown === total ? `${total} ${noun}` : `${shown} de ${total} ${noun}`;
  return `${count} · lo más reciente primero.${canUndo ? ' Toca uno para ver el motivo y deshacer.' : ''}`;
}

export function writtenOffEmpty({
  owner,
  store,
  searching,
}: {
  owner: boolean;
  store: { id: string; name: string } | null;
  searching: string | null;
}): { title: string; hint: string } {
  if (searching) return { title: `Ningún saldo perdido coincide con «${searching}»`, hint: 'Revisa el nombre, el documento o el teléfono.' };
  if (!owner) {
    return {
      title: store ? `No hay saldos perdidos en ${store.name}` : 'No hay saldos perdidos',
      hint: 'Solo el propietario puede dar un saldo por perdido.',
    };
  }
  if (store) {
    return {
      title: `No hay saldos perdidos en ${store.name}`,
      hint: 'Prueba con otra tienda o con todas. Para dar uno por perdido, ábrelo en su venta o en su cuenta y elige «Dar por perdido».',
    };
  }
  return {
    title: 'No has dado ningún saldo por perdido',
    hint: 'Cuando un cliente no vaya a pagar, ábrelo en su venta o en su cuenta y elige «Dar por perdido».',
  };
}
