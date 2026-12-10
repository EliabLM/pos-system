import type { Actor } from './actor.js';
import { RuleError } from './errors.js';

export const OWNER_ONLY_MESSAGE = 'Acción no autorizada';

/** Administration is the owner's: the entries check it too, but the rule holds whoever calls. */
export function assertOwner(actor: Actor): void {
  if (actor.role !== 'OWNER') throw new RuleError('FORBIDDEN', OWNER_ONLY_MESSAGE);
}
