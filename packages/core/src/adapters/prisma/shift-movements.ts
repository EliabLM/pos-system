import { CashMovementType, CashShiftStatus, Prisma, type PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { expectedCash, lockShift } from './shift-cash.js';
import { findCurrentShift, SHIFT_IN_CLOSING_MESSAGE } from './shifts.js';

/**
 * Retiros e ingresos (GLOSSARY.md), shared by the web and the API (ADR 0002):
 * - only the responsible of the shift records them, not even the OWNER in the
 *   shift of another;
 * - the shift is open: not even a shift in closing, whose count is fixed;
 * - a retiro never leaves the expected cash below zero;
 * - they are never edited or deleted: a mistake is corrected with the opposite
 *   movement and its reason.
 */
export const SHIFT_NOT_FOUND_MESSAGE = 'Turno no encontrado';
export const NOT_RESPONSIBLE_MESSAGE = 'Solo el responsable del turno puede registrar retiros e ingresos';
export const SHIFT_CLOSED_MESSAGE = 'El turno ya está cerrado';
export const AMOUNT_NOT_POSITIVE_MESSAGE = 'El monto debe ser mayor que cero';
/** Without the amount: the count of the close is blind. */
export const WITHDRAWAL_OVER_EXPECTED_MESSAGE =
  'El retiro supera el efectivo esperado del turno: dejaría la caja en negativo';

export const movementInclude = {
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.CashMovementInclude;

export type CashMovementWithCreator = Prisma.CashMovementGetPayload<{ include: typeof movementInclude }>;

export interface ShiftMovementInput {
  /** A devolución (`REFUND`) is only born from cancelling a sale. */
  type: Extract<CashMovementType, 'WITHDRAWAL' | 'DEPOSIT'>;
  amount: number;
  /** Already trimmed and not empty. */
  reason: string;
}

/**
 * Records a retiro or ingreso. Takes a transaction: it locks the shift, so two
 * movements (or a movement and the close) cannot compute the expected cash from
 * the same stale state.
 */
export async function recordShiftMovement(
  tx: Prisma.TransactionClient,
  actor: Actor,
  shiftId: string,
  input: ShiftMovementInput,
): Promise<CashMovementWithCreator> {
  const amount = new Prisma.Decimal(input.amount).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  if (!amount.gt(0)) throw new RuleError('INVALID', AMOUNT_NOT_POSITIVE_MESSAGE);

  if (!(await lockShift(tx, actor.organizationId, shiftId))) {
    throw new RuleError('NOT_FOUND', SHIFT_NOT_FOUND_MESSAGE);
  }
  const shift = await tx.cashShift.findFirstOrThrow({
    where: { id: shiftId, organizationId: actor.organizationId },
    select: { id: true, openedById: true, status: true, base: true },
  });
  if (shift.openedById !== actor.userId) throw new RuleError('FORBIDDEN', NOT_RESPONSIBLE_MESSAGE);
  if (shift.status === CashShiftStatus.CLOSING) throw new RuleError('CONFLICT', SHIFT_IN_CLOSING_MESSAGE);
  if (shift.status !== CashShiftStatus.OPEN) throw new RuleError('CONFLICT', SHIFT_CLOSED_MESSAGE);
  if (input.type === CashMovementType.WITHDRAWAL && amount.gt(await expectedCash(tx, shift))) {
    throw new RuleError('INVALID', WITHDRAWAL_OVER_EXPECTED_MESSAGE);
  }

  return tx.cashMovement.create({
    data: {
      organizationId: actor.organizationId,
      shiftId: shift.id,
      type: input.type,
      amount,
      reason: input.reason,
      createdById: actor.userId,
    },
    include: movementInclude,
  });
}

/** How the open shift is going. Never the expected cash: the count of the close is blind. */
export interface ShiftSummary {
  shiftId: string;
  /** Total of its ingresos. */
  deposits: Prisma.Decimal;
  /** Total of its retiros. */
  withdrawals: Prisma.Decimal;
  /** Its sales, without the cancelled ones. */
  salesCount: number;
}

/** The summary of the actor's open shift, or null. */
export async function getCurrentShiftSummary(
  db: Pick<PrismaClient, 'cashShift' | 'cashMovement' | 'sale'>,
  actor: Actor,
): Promise<ShiftSummary | null> {
  const shift = await findCurrentShift(db, actor);
  if (!shift) return null;
  const [totals, salesCount] = await Promise.all([
    db.cashMovement.groupBy({
      by: ['type'],
      where: { organizationId: actor.organizationId, shiftId: shift.id },
      _sum: { amount: true },
    }),
    db.sale.count({
      where: { organizationId: actor.organizationId, shiftId: shift.id, isDeleted: false, status: { not: 'CANCELLED' } },
    }),
  ]);
  const totalOf = (type: CashMovementType) =>
    totals.find((total) => total.type === type)?._sum.amount ?? new Prisma.Decimal(0);
  return {
    shiftId: shift.id,
    deposits: totalOf(CashMovementType.DEPOSIT),
    withdrawals: totalOf(CashMovementType.WITHDRAWAL),
    salesCount,
  };
}
