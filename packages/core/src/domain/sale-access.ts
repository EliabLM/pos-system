import type { Actor } from './actor.js';
import { NO_ASSIGNED_STORE_MESSAGE, RuleError } from './errors.js';

export const PAYMENT_OTHER_STORE_MESSAGE = 'Solo puedes gestionar los abonos de las ventas de tu tienda asignada';

export function assertPaymentStore(actor: Actor, saleStoreId: string): void {
  if (actor.role !== 'ADMIN') return;
  if (!actor.storeId) throw new RuleError('FORBIDDEN', NO_ASSIGNED_STORE_MESSAGE);
  if (saleStoreId !== actor.storeId) throw new RuleError('FORBIDDEN', PAYMENT_OTHER_STORE_MESSAGE);
}
