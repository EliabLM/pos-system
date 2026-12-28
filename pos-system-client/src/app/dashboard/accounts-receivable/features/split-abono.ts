import { formatBusinessDateTime } from '@/lib/date-utils';
import { shortDay } from '../../accounts-payable/features/accounts-payable';
import { formatPurchaseMoney as money } from '../../purchases/features/purchase-payments';
import type { DebtState } from './customer-account';

type StoreRef = { id: string; name: string };

export interface AbonoLine {
  saleId: string;
  saleNumber: string;
  dueDate: string | null;
  state: DebtState;
  store: StoreRef;
  balance: number;
  amount: number;
  remaining: number;
}

const cents = (amount: number) => Math.round(amount * 100);

export const abonoLineTitle = ({ saleNumber, dueDate }: Pick<AbonoLine, 'saleNumber' | 'dueDate'>): string =>
  `${saleNumber} · ${dueDate ? `vence ${shortDay(dueDate, true)}` : 'sin vencimiento'}`;

export const abonoLineSubtitle = ({ store, state }: Pick<AbonoLine, 'store' | 'state'>): string =>
  state === 'OVERDUE' ? `${store.name} · vencida` : store.name;

export function abonoAmountError(amount: number, balance: number, firstName: string, store: StoreRef | null): string | null {
  if (Number.isNaN(amount)) return null;
  if (cents(amount) <= 0) return 'Escribe un monto mayor que cero.';
  if (cents(amount) <= cents(balance)) return null;
  const owes = store ? `En ${store.name} ${firstName} debe ${money(balance)}.` : `${firstName} te debe ${money(balance)}.`;
  return `${owes} Escribe ${money(balance)} o menos.`;
}

export const owedHint = (firstName: string, balance: number, store: StoreRef | null): string =>
  `${firstName} te debe ${money(balance)}${store ? ` en ${store.name}` : ''}`;

export function allocationHint(capped: boolean, store: StoreRef | null): string {
  if (!capped) return 'Primero lo que vence antes; lo que no tiene vencimiento va al final. Queda un abono en cada venta.';
  return store ? 'Con lo máximo que puedes recibir. Lo de otras tiendas lo cobra cada tienda.' : 'Con lo máximo que puedes recibir.';
}

export const abonoShiftText = (shift: { openedAt: string; cashRegister: { name: string; store: StoreRef } }): string =>
  `Tu turno: ${shift.cashRegister.name} · ${shift.cashRegister.store.name}, abierto a las ${formatBusinessDateTime(shift.openedAt, 'time')}`;

export function abonoSubmitLabel(amount: number, changed: boolean): string {
  if (Number.isNaN(amount) || cents(amount) <= 0) return changed ? 'Confirmar abono' : 'Recibir abono';
  return `${changed ? 'Confirmar' : 'Recibir'} ${money(amount)}`;
}

export function abonoChangedText(
  before: Pick<AbonoLine, 'saleId' | 'saleNumber' | 'balance'>[],
  after: Pick<AbonoLine, 'saleId' | 'balance'>[],
): string {
  const now = new Map(after.map((line) => [line.saleId, cents(line.balance)]));
  const lowered = before.flatMap((line) => {
    const left = now.get(line.saleId);
    return left !== undefined && left < cents(line.balance) ? [{ saleNumber: line.saleNumber, paid: cents(line.balance) - left }] : [];
  });
  const sameSales = before.length > 0 && before.every((line) => now.has(line.saleId)) && now.size === before.length;
  const [only] = lowered;
  if (sameSales && lowered.length === 1 && only) {
    return `Alguien registró un abono de ${money(only.paid / 100)} a ${only.saleNumber} mientras tanto.`;
  }
  return 'Alguien registró otro abono mientras tanto.';
}

function joined(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`;
}

export function abonoSavedText(
  result: { balance: number; payments: { saleNumber: string; remaining: number }[] },
  firstName: string,
  store: StoreRef | null = null,
): string {
  const where = store ? ` en ${store.name}` : '';
  const head =
    result.payments.length > 1 ? `Abono recibido: ${result.payments.length} abonos, uno en cada venta.` : 'Abono recibido.';
  const owes =
    cents(result.balance) > 0 ? `${firstName} queda debiendo ${money(result.balance)}${where}.` : `${firstName} quedó al día${where}.`;
  const paid = result.payments.filter((payment) => cents(payment.remaining) === 0).map((payment) => payment.saleNumber);
  const settled = paid.length === 0 ? '' : paid.length === 1 ? ` ${paid[0]} quedó pagada.` : ` ${joined(paid)} quedaron pagadas.`;
  return `${head} ${owes}${settled}`;
}

export type AbonoFailure = 'shift' | 'changed' | 'rejected' | 'network';

export function abonoFailureOf(status: number | null, detail: string): AbonoFailure {
  if (status === null || status >= 500) return 'network';
  if (status === 409 && /turno/i.test(detail)) return 'shift';
  if (status === 409) return 'changed';
  if (status === 422 && /^(El abono supera|Este cliente no debe)/.test(detail)) return 'changed';
  return 'rejected';
}

export const frozenAfter = <T,>(failure: AbonoFailure, sent: T): T | null => (failure === 'network' ? sent : null);

export const bodyToSend = <T,>(frozen: T | null, fresh: T): T => frozen ?? fresh;
