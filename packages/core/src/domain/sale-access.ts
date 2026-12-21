import type { Actor } from './actor.js';
import { NO_ASSIGNED_STORE_MESSAGE, RuleError } from './errors.js';

export const PAYMENT_OTHER_STORE_MESSAGE = 'Solo puedes gestionar los abonos de las ventas de tu tienda asignada';

export const LOCKED_BY_CLOSING_MESSAGE = 'Este turno está en cierre: sus abonos ya no se pueden modificar.';
export const LOCKED_BY_CLOSED_SHIFT_MESSAGE =
  'Este abono es de un turno cerrado y no se puede modificar. Registra la corrección en tu turno abierto.';
export const LOCKED_BY_OTHER_SHIFT_MESSAGE = 'Solo puedes modificar los abonos de tu propio turno abierto.';

export function paymentLockReason(actor: Actor, shift: { status: string; openedById: string }): string | null {
  if (shift.status === 'CLOSING') return LOCKED_BY_CLOSING_MESSAGE;
  if (shift.status !== 'OPEN') return LOCKED_BY_CLOSED_SHIFT_MESSAGE;
  if (actor.role === 'ADMIN' && shift.openedById !== actor.userId) return LOCKED_BY_OTHER_SHIFT_MESSAGE;
  return null;
}

export function assertPaymentStore(actor: Actor, saleStoreId: string): void {
  if (actor.role !== 'ADMIN') return;
  if (!actor.storeId) throw new RuleError('FORBIDDEN', NO_ASSIGNED_STORE_MESSAGE);
  if (saleStoreId !== actor.storeId) throw new RuleError('FORBIDDEN', PAYMENT_OTHER_STORE_MESSAGE);
}
