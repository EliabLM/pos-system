import { MembershipRole, type PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { listUnclosedShifts } from './shift-close.js';
import { getCurrentShiftSummary, type ShiftSummary } from './shift-movements.js';
import { findCurrentShift, type ShiftWithRelations } from './shifts.js';

export interface ShiftStatus {
  own: { shift: ShiftWithRelations; summary: ShiftSummary | null } | null;
  others: ShiftWithRelations[] | null;
}

export async function getShiftStatus(
  db: Pick<PrismaClient, 'cashShift' | 'cashMovement' | 'sale' | 'membership'>,
  actor: Actor,
): Promise<ShiftStatus> {
  const shift = await findCurrentShift(db, actor);
  const summary = shift?.status === 'OPEN' ? await getCurrentShiftSummary(db, actor) : null;
  const others =
    actor.role === MembershipRole.OWNER
      ? (await listUnclosedShifts(db, actor)).filter((unclosed) => unclosed.id !== shift?.id)
      : null;
  return { own: shift ? { shift, summary } : null, others };
}
