import { formatBusinessDateTime } from '@/lib/date-utils';
import { shortDay } from '../../accounts-payable/features/accounts-payable';
import { formatPurchaseMoney as money } from '../../purchases/features/purchase-payments';
import type { DebtState } from './customer-account';

type StoreRef = { id: string; name: string };

export interface AbonoLine {
  kind: 'SALE' | 'OPENING_BALANCE';
  saleId: string | null;
  saleNumber: string | null;
  openingBalanceId: string | null;
  dueDate: string | null;
  state: DebtState;
  store: StoreRef;
  balance: number;
  amount: number;
  remaining: number;
}

const cents = (amount: number) => Math.round(amount * 100);

export const abonoLineKey = ({ kind, saleId, openingBalanceId }: Pick<AbonoLine, 'kind' | 'saleId' | 'openingBalanceId'>): string =>
  kind === 'OPENING_BALANCE' ? `O:${openingBalanceId ?? ''}` : `S:${saleId ?? ''}`;

const debtName = ({ kind, saleNumber }: Pick<AbonoLine, 'kind' | 'saleNumber'>): string =>
  kind === 'OPENING_BALANCE' ? 'Saldo inicial' : (saleNumber ?? 'Venta');

export const abonoLineTitle = (line: Pick<AbonoLine, 'kind' | 'saleNumber' | 'dueDate'>): string =>
  `${debtName(line)} · ${line.dueDate ? `vence ${shortDay(line.dueDate, true)}` : 'sin vencimiento'}`;

export const abonoLineSubtitle = ({ kind, store, state }: Pick<AbonoLine, 'kind' | 'store' | 'state'>): string =>
  state === 'OVERDUE' ? `${store.name} · ${kind === 'OPENING_BALANCE' ? 'vencido' : 'vencida'}` : store.name;

export type AbonoAllocation = { saleId: string; amount: number } | { openingBalanceId: string; amount: number };

export const abonoAllocationOf = (lines: AbonoLine[]): AbonoAllocation[] =>
  lines.flatMap((line): AbonoAllocation[] => {
    if (cents(line.amount) <= 0) return [];
    if (line.kind === 'OPENING_BALANCE' && line.openingBalanceId) return [{ openingBalanceId: line.openingBalanceId, amount: line.amount }];
    return line.saleId ? [{ saleId: line.saleId, amount: line.amount }] : [];
  });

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
  if (!capped) return 'Primero lo que vence antes; lo que no tiene vencimiento va al final. Queda un abono en cada venta o saldo inicial.';
  return store ? 'Con lo máximo que puedes recibir. Lo de otras tiendas lo cobra cada tienda.' : 'Con lo máximo que puedes recibir.';
}

export const abonoShiftText = (shift: { openedAt: string; cashRegister: { name: string; store: StoreRef } }): string =>
  `Tu turno: ${shift.cashRegister.name} · ${shift.cashRegister.store.name}, abierto a las ${formatBusinessDateTime(shift.openedAt, 'time')}`;

export function abonoSubmitLabel(amount: number, changed: boolean): string {
  if (Number.isNaN(amount) || cents(amount) <= 0) return changed ? 'Confirmar abono' : 'Recibir abono';
  return `${changed ? 'Confirmar' : 'Recibir'} ${money(amount)}`;
}

type ChangedLine = Pick<AbonoLine, 'kind' | 'saleId' | 'saleNumber' | 'openingBalanceId' | 'balance'>;

export function abonoChangedText(before: ChangedLine[], after: ChangedLine[]): string {
  const now = new Map(after.map((line) => [abonoLineKey(line), cents(line.balance)]));
  const lowered = before.flatMap((line) => {
    const left = now.get(abonoLineKey(line));
    return left !== undefined && left < cents(line.balance) ? [{ line, paid: cents(line.balance) - left }] : [];
  });
  const sameSales = before.length > 0 && before.every((line) => now.has(abonoLineKey(line))) && now.size === before.length;
  const [only] = lowered;
  if (sameSales && lowered.length === 1 && only) {
    const target = only.line.kind === 'OPENING_BALANCE' ? 'al saldo inicial' : `a ${only.line.saleNumber ?? 'la venta'}`;
    return `Alguien registró un abono de ${money(only.paid / 100)} ${target} mientras tanto.`;
  }
  return 'Alguien registró otro abono mientras tanto.';
}

function joined(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`;
}

export function abonoSavedText(
  result: { balance: number; payments: { kind?: AbonoLine['kind']; saleNumber: string | null; remaining: number }[] },
  firstName: string,
  store: StoreRef | null = null,
): string {
  const where = store ? ` en ${store.name}` : '';
  const withOpening = result.payments.some((payment) => payment.kind === 'OPENING_BALANCE');
  const head =
    result.payments.length > 1
      ? `Abono recibido: ${result.payments.length} abonos, uno en cada venta${withOpening ? ' o saldo inicial' : ''}.`
      : 'Abono recibido.';
  const owes =
    cents(result.balance) > 0 ? `${firstName} queda debiendo ${money(result.balance)}${where}.` : `${firstName} quedó al día${where}.`;
  const settledOnes = result.payments.filter((payment) => cents(payment.remaining) === 0);
  const paid = settledOnes.flatMap((payment) => (payment.kind !== 'OPENING_BALANCE' && payment.saleNumber ? [payment.saleNumber] : []));
  const openings = settledOnes.filter((payment) => payment.kind === 'OPENING_BALANCE').length;
  const settled = paid.length === 0 ? '' : paid.length === 1 ? ` ${paid[0]} quedó pagada.` : ` ${joined(paid)} quedaron pagadas.`;
  const openingSettled = openings === 0 ? '' : openings === 1 ? ' El saldo inicial quedó pagado.' : ` Los ${openings} saldos iniciales quedaron pagados.`;
  return `${head} ${owes}${settled}${openingSettled}`;
}

export type AbonoFailure = 'shift' | 'changed' | 'rejected' | 'network';

const UNCHECKED_STATUSES = [401, 403, 429];

export function abonoFailureOf(status: number | null, detail: string, retrying = false): AbonoFailure {
  if (status === null || status >= 500) return 'network';
  if (retrying && UNCHECKED_STATUSES.includes(status)) return 'network';
  if (status === 409 && /turno/i.test(detail)) return 'shift';
  if (status === 409) return 'changed';
  if (status === 422 && /^(El abono supera|Este cliente no debe)/.test(detail)) return 'changed';
  return 'rejected';
}

export const frozenAfter = <T,>(failure: AbonoFailure, sent: T): T | null => (failure === 'network' ? sent : null);

export const bodyToSend = <T,>(frozen: T | null, fresh: T): T => frozen ?? fresh;
