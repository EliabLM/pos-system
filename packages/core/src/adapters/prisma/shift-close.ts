import { CashShiftStatus, MembershipRole, type Prisma } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { ACTIVE_MEMBERSHIP_WHERE } from './membership-rules.js';
import { cancelShiftPendingSales } from './pending-sales.js';
import { expectedCash, lockShift } from './shift-cash.js';
import { NOT_CLOSED, SHIFT_IN_CLOSING_MESSAGE, shiftInclude, toMoney, type ShiftWithRelations } from './shifts.js';

/**
 * Cierre ciego in two steps (GLOSSARY.md, ADR 0001), shared by the web and the
 * API:
 * 1. `countShift` stores the counted cash, which never changes again, moves the
 *    shift to `CLOSING` and only then reveals expected cash and difference;
 * 2. `closeShift` takes the note alone, mandatory when the difference is not 0,
 *    and cancels the ventas pendientes de aprobación of the shift (#329).
 *
 * Only the responsible closes a shift, or an active OWNER (cierre forzado), who
 * has `forceCloseShift` for it: both steps in one, without counting again a
 * shift already in closing.
 * All of them run inside the transaction of the entry, with the shift row locked, so
 * no sale, payment or movement lands between the expected cash and the count.
 */
export const SHIFT_CLOSED_MESSAGE = 'El turno ya está cerrado';
export const NOT_COUNTED_MESSAGE = 'Primero registra el efectivo contado';
export const NOTE_REQUIRED_MESSAGE = 'Escribe una nota que explique el descuadre';
export const NOT_RESPONSIBLE_MESSAGE = 'Solo el responsable del turno puede cerrarlo';
export const ONLY_OWNER_MESSAGE = 'Solo el propietario puede hacer un cierre forzado';
export const OWN_SHIFT_MESSAGE = 'Este turno es tuyo: ciérralo desde tu turno';
export const COUNT_REQUIRED_MESSAGE = 'Cuenta el efectivo de la caja para forzar el cierre';
export const ALREADY_COUNTED_MESSAGE = 'El turno ya tiene su conteo: no se vuelve a contar';

/** A shift just closed, with how many ventas pendientes de aprobación the close cancelled. */
export type ClosedShift = ShiftWithRelations & { cancelledPendingSales: number };

/**
 * The actor's shift that is not closed (of a store, if given), locked FOR SHARE
 * for the rest of the transaction: a count waits for what is writing in it, and
 * the writer sees the status the count left. Selling and abonos use it.
 */
export async function lockOwnShift(
  tx: Prisma.TransactionClient,
  actor: Actor,
  { storeId }: { storeId?: string } = {},
): Promise<{ id: string; status: CashShiftStatus } | null> {
  const shift = await tx.cashShift.findFirst({
    where: {
      organizationId: actor.organizationId,
      openedById: actor.userId,
      status: NOT_CLOSED,
      ...(storeId ? { cashRegister: { storeId, isDeleted: false } } : {}),
    },
    select: { id: true },
  });
  if (!shift) return null;
  const [locked] = await tx.$queryRaw<{ status: CashShiftStatus }[]>`
    SELECT "status"::text AS "status" FROM "cash_shifts" WHERE "id" = ${shift.id}::uuid FOR SHARE`;
  return locked && locked.status !== CashShiftStatus.CLOSED ? { id: shift.id, status: locked.status } : null;
}

/** The role of the session may be stale: reads the membership again. */
async function isActiveOwner(db: Pick<Prisma.TransactionClient, 'membership'>, actor: Actor): Promise<boolean> {
  if (actor.role !== MembershipRole.OWNER) return false;
  const membership = await db.membership.findFirst({
    where: {
      userId: actor.userId,
      organizationId: actor.organizationId,
      role: MembershipRole.OWNER,
      ...ACTIVE_MEMBERSHIP_WHERE,
    },
    select: { id: true },
  });
  return membership !== null;
}

/**
 * Every shift of the organization still open or in closing, the oldest first:
 * what the OWNER may force closed.
 */
export async function listUnclosedShifts(
  db: Pick<Prisma.TransactionClient, 'cashShift' | 'membership'>,
  actor: Actor,
): Promise<ShiftWithRelations[]> {
  if (!(await isActiveOwner(db, actor))) throw new RuleError('FORBIDDEN', ONLY_OWNER_MESSAGE);
  return db.cashShift.findMany({
    where: { organizationId: actor.organizationId, status: NOT_CLOSED },
    include: shiftInclude,
    orderBy: [{ openedAt: 'asc' }, { id: 'asc' }],
  });
}

/**
 * The shift the actor is about to count or close, locked FOR UPDATE; `forced`
 * when it belongs to someone else, which only a still active OWNER may do.
 */
async function lockForClose(tx: Prisma.TransactionClient, actor: Actor, shiftId: string) {
  const locked = await lockShift(tx, actor.organizationId, shiftId);
  const shift = locked && (await tx.cashShift.findFirst({ where: { id: shiftId, organizationId: actor.organizationId } }));
  if (!shift) throw new RuleError('NOT_FOUND', 'Turno no encontrado');

  const forced = shift.openedById !== actor.userId;
  if (forced && !(await isActiveOwner(tx, actor))) throw new RuleError('FORBIDDEN', NOT_RESPONSIBLE_MESSAGE);
  if (shift.status === CashShiftStatus.CLOSED) throw new RuleError('CONFLICT', SHIFT_CLOSED_MESSAGE);
  return { shift, forced };
}

/** First step: the count, fixed from now on. */
export async function countShift(
  tx: Prisma.TransactionClient,
  actor: Actor,
  shiftId: string,
  input: { countedCash: number },
): Promise<ShiftWithRelations> {
  const { shift, forced } = await lockForClose(tx, actor, shiftId);
  if (shift.status === CashShiftStatus.CLOSING) throw new RuleError('CONFLICT', SHIFT_IN_CLOSING_MESSAGE);

  const counted = toMoney(input.countedCash);
  const expected = await expectedCash(tx, shift);
  return tx.cashShift.update({
    where: { id: shift.id },
    data: {
      status: CashShiftStatus.CLOSING,
      countedCash: counted,
      expectedCash: expected,
      difference: counted.minus(expected),
      forced,
    },
    include: shiftInclude,
  });
}

/** Second step: the note. The amounts are the ones the count stored. */
export async function closeShift(
  tx: Prisma.TransactionClient,
  actor: Actor,
  shiftId: string,
  input: { note?: string | null | undefined },
): Promise<ClosedShift> {
  const { shift, forced } = await lockForClose(tx, actor, shiftId);
  if (shift.status !== CashShiftStatus.CLOSING) throw new RuleError('CONFLICT', NOT_COUNTED_MESSAGE);

  const note = input.note?.trim() || null;
  if (!shift.difference?.isZero() && !note) throw new RuleError('INVALID', NOTE_REQUIRED_MESSAGE);

  const cancelledPendingSales = await cancelShiftPendingSales(tx, actor, shift.id);
  const closed = await tx.cashShift.update({
    where: { id: shift.id },
    data: {
      status: CashShiftStatus.CLOSED,
      // A count made by the owner keeps the mark whoever adds the note.
      forced: shift.forced || forced,
      closedById: actor.userId,
      closedAt: new Date(),
      closingNote: note,
    },
    include: shiftInclude,
  });
  return { ...closed, cancelledPendingSales };
}

/**
 * Cierre forzado: the OWNER closes the shift of another person. An open shift
 * needs the owner's own count (there is no close without one); a closing shift
 * keeps the count stored and takes the note alone. If the note is missing, the
 * transaction of the entry also undoes the count.
 */
export async function forceCloseShift(
  tx: Prisma.TransactionClient,
  actor: Actor,
  shiftId: string,
  input: { countedCash?: number | undefined; note?: string | null | undefined },
): Promise<ClosedShift> {
  // Before looking for the shift: an ADMIN gets the same answer for any of them.
  if (!(await isActiveOwner(tx, actor))) throw new RuleError('FORBIDDEN', ONLY_OWNER_MESSAGE);
  const { shift, forced } = await lockForClose(tx, actor, shiftId);
  if (!forced) throw new RuleError('CONFLICT', OWN_SHIFT_MESSAGE);

  if (shift.status === CashShiftStatus.OPEN) {
    if (input.countedCash === undefined) throw new RuleError('INVALID', COUNT_REQUIRED_MESSAGE);
    await countShift(tx, actor, shiftId, { countedCash: input.countedCash });
  } else if (input.countedCash !== undefined) {
    throw new RuleError('INVALID', ALREADY_COUNTED_MESSAGE);
  }
  return closeShift(tx, actor, shiftId, { note: input.note });
}
