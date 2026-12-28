import type { CustomerPaymentAllocation, SplitCustomerPaymentRequest } from '@pos/dto-types';

import { dayText } from '../accounts-payable/figures';
import { purchaseMoney } from '../purchases/purchase-payments';

type StoreRef = { id: string; name: string };
export type AbonoLine = CustomerPaymentAllocation['lines'][number];

const cents = (amount: number) => Math.round(amount * 100);

export const abonoLineKey = ({ kind, saleId, openingBalanceId }: Pick<AbonoLine, 'kind' | 'saleId' | 'openingBalanceId'>): string =>
  kind === 'OPENING_BALANCE' ? `O:${openingBalanceId ?? ''}` : `S:${saleId ?? ''}`;

export function abonoAllocationOf(lines: AbonoLine[]): SplitCustomerPaymentRequest['allocation'] {
  return lines.flatMap((line): SplitCustomerPaymentRequest['allocation'] => {
    if (cents(line.amount) <= 0) return [];
    if (line.kind === 'OPENING_BALANCE' && line.openingBalanceId) return [{ openingBalanceId: line.openingBalanceId, amount: line.amount }];
    return line.saleId ? [{ saleId: line.saleId, amount: line.amount }] : [];
  });
}

export function abonoLineTitle(line: Pick<AbonoLine, 'kind' | 'saleNumber' | 'dueDate'>): string {
  const name = line.kind === 'OPENING_BALANCE' ? 'Saldo inicial' : (line.saleNumber ?? 'Venta');
  return `${name} · ${line.dueDate ? `vence ${dayText(line.dueDate)}` : 'sin vencimiento'}`;
}

export function abonoLineNote(line: Pick<AbonoLine, 'kind' | 'state' | 'remaining'>): string {
  const overdue = line.state === 'OVERDUE' ? (line.kind === 'OPENING_BALANCE' ? 'Vencido' : 'Vencida') : null;
  const left = `${overdue ? 'queda' : 'Queda'} en ${purchaseMoney(line.remaining)}`;
  return [overdue, left].filter(Boolean).join(' · ');
}

export function allocationHint({ capped, store, lines }: { capped: boolean; store: StoreRef | null; lines: AbonoLine[] }): string {
  if (capped) return store ? 'Con lo máximo que puedes recibir. Lo de otras tiendas lo cobra cada tienda.' : 'Con lo máximo que puedes recibir.';
  const [only] = lines;
  if (lines.length === 1 && only?.kind === 'OPENING_BALANCE') return 'Lo debe todo en este saldo inicial.';
  return 'Primero lo que vence antes; lo sin vencimiento al final. Queda un abono en cada una.';
}

export function abonoAmountError(amount: number, balance: number, firstName: string, store: StoreRef | null): string | null {
  if (Number.isNaN(amount)) return null;
  if (cents(amount) <= 0) return 'Escribe un monto mayor que cero.';
  if (cents(amount) <= cents(balance)) return null;
  const owes = store ? `En ${store.name} ${firstName} debe ${purchaseMoney(balance)}.` : `${firstName} te debe ${purchaseMoney(balance)}.`;
  return `${owes} Escribe ${purchaseMoney(balance)} o menos.`;
}

export const owedHint = (firstName: string, balance: number, store: StoreRef | null): string =>
  `${firstName} te debe ${purchaseMoney(balance)}${store ? ` en ${store.name}` : ''}`;

export const abonoShiftText = (shift: { cashRegister: { name: string }; store: StoreRef }): string =>
  `Entra en tu turno: ${shift.cashRegister.name} · ${shift.store.name}.`;

export function abonoSubmitLabel(amount: number, changed: boolean): string {
  const verb = changed ? 'Confirmar' : 'Recibir';
  if (Number.isNaN(amount) || cents(amount) <= 0) return changed ? 'Confirmar abono' : 'Recibir abono';
  return `${verb} ${purchaseMoney(amount)}`;
}

export function abonoSavedText(
  result: { balance: number; payments: unknown[] },
  firstName: string,
  store: StoreRef | null,
): string {
  const where = store ? ` en ${store.name}` : '';
  const head = result.payments.length > 1 ? `Abono recibido: ${result.payments.length} abonos.` : 'Abono recibido.';
  const owes =
    cents(result.balance) > 0 ? `${firstName} queda debiendo ${purchaseMoney(result.balance)}${where}.` : `${firstName} quedó al día${where}.`;
  return `${head} ${owes}`;
}

export type AbonoFailure = 'shift' | 'changed' | 'rejected' | 'network';

export function abonoFailureOf(status: number | null, detail: string): AbonoFailure {
  if (status === null || status >= 500) return 'network';
  if (status === 409 && /turno/i.test(detail)) return 'shift';
  if (status === 409) return 'changed';
  if (status === 422 && /^(El abono supera|Este cliente no debe)/.test(detail)) return 'changed';
  return 'rejected';
}
