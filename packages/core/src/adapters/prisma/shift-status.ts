import { MembershipRole, type PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { listUnclosedShifts } from './shift-close.js';
import { getCurrentShiftSummary, type ShiftSummary } from './shift-movements.js';
import { findCurrentShift, type ShiftWithRelations } from './shifts.js';

/**
 * Where the shifts of a person stand (#332, the `estado_turno` tool of the
 * assistant). It composes the rules the API already applies:
 * - the person's own shift, open or in closing, with how it is going; the
 *   expected cash only once the shift was counted (the close is blind);
 * - for the OWNER, besides, the other shifts of the organization still open or
 *   in closing (who is working and at which caja).
 */
export interface ShiftStatus {
  /** The person's shift not closed yet, or null. */
  own: { shift: ShiftWithRelations; summary: ShiftSummary | null } | null;
  /** OWNER only: the other unclosed shifts, the oldest first; null for an ADMIN. */
  others: ShiftWithRelations[] | null;
}

export async function getShiftStatus(
  db: Pick<PrismaClient, 'cashShift' | 'cashMovement' | 'sale' | 'membership'>,
  actor: Actor,
): Promise<ShiftStatus> {
  const shift = await findCurrentShift(db, actor);
  // The summary is of an open shift: in closing the count already says it all.
  const summary = shift?.status === 'OPEN' ? await getCurrentShiftSummary(db, actor) : null;
  const others =
    actor.role === MembershipRole.OWNER
      ? (await listUnclosedShifts(db, actor)).filter((unclosed) => unclosed.id !== shift?.id)
      : null;
  return { own: shift ? { shift, summary } : null, others };
}
