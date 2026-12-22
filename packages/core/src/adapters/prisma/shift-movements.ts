import { CashMovementType, CashShiftStatus, Prisma, type PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { audit, auditValues } from './audit.js';
import { expectedCash, lockShift } from './shift-cash.js';
import { findCurrentShift, SHIFT_IN_CLOSING_MESSAGE, type ShiftWithRelations } from './shifts.js';

export const SHIFT_NOT_FOUND_MESSAGE = 'Turno no encontrado';
export const NOT_RESPONSIBLE_MESSAGE = 'Solo el responsable del turno puede registrar retiros e ingresos';
export const SHIFT_CLOSED_MESSAGE = 'El turno ya está cerrado';
export const AMOUNT_NOT_POSITIVE_MESSAGE = 'El monto debe ser mayor que cero';
export const WITHDRAWAL_OVER_EXPECTED_MESSAGE =
  'El retiro supera el efectivo esperado del turno: dejaría la caja en negativo';

export const movementInclude = {
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.CashMovementInclude;

export type CashMovementWithCreator = Prisma.CashMovementGetPayload<{ include: typeof movementInclude }>;

export interface ShiftMovementInput {
  type: Extract<CashMovementType, 'WITHDRAWAL' | 'DEPOSIT'>;
  amount: number;
  reason: string;
}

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
    select: { id: true, openedById: true, status: true, base: true, cashRegister: { select: { id: true, storeId: true } } },
  });
  if (shift.openedById !== actor.userId) throw new RuleError('FORBIDDEN', NOT_RESPONSIBLE_MESSAGE);
  if (shift.status === CashShiftStatus.CLOSING) throw new RuleError('CONFLICT', SHIFT_IN_CLOSING_MESSAGE);
  if (shift.status !== CashShiftStatus.OPEN) throw new RuleError('CONFLICT', SHIFT_CLOSED_MESSAGE);
  if (input.type === CashMovementType.WITHDRAWAL && amount.gt(await expectedCash(tx, shift))) {
    throw new RuleError('INVALID', WITHDRAWAL_OVER_EXPECTED_MESSAGE);
  }

  const data = { shiftId: shift.id, type: input.type, amount, reason: input.reason };
  const movement = await tx.cashMovement.create({
    data: { organizationId: actor.organizationId, createdById: actor.userId, ...data },
    include: movementInclude,
  });
  await audit(tx, actor, 'cash_movement.created', {
    targetType: 'cash_movement',
    targetId: movement.id,
    storeId: shift.cashRegister.storeId,
    newValues: auditValues({ ...data, cashRegisterId: shift.cashRegister.id }),
  });
  return movement;
}

export interface ShiftSummary {
  shiftId: string;
  deposits: Prisma.Decimal;
  withdrawals: Prisma.Decimal;
  salesCount: number;
}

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

export interface CurrentShiftContext {
  shift: ShiftWithRelations;
  lastSellerId: string | null;
  movements: CashMovementWithCreator[];
}

export async function getCurrentShiftContext(
  db: Pick<PrismaClient, 'cashShift' | 'cashMovement' | 'sale'>,
  actor: Actor,
): Promise<CurrentShiftContext | null> {
  const shift = await findCurrentShift(db, actor);
  if (!shift) return null;
  const [lastSale, movements] = await Promise.all([
    db.sale.findFirst({
      where: { organizationId: actor.organizationId, shiftId: shift.id, isDeleted: false },
      orderBy: { createdAt: 'desc' },
      select: { sellerId: true },
    }),
    db.cashMovement.findMany({
      where: { organizationId: actor.organizationId, shiftId: shift.id },
      include: movementInclude,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
  ]);
  return { shift, lastSellerId: lastSale?.sellerId ?? null, movements };
}
