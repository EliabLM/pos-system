import { CashShiftStatus, Prisma, type PrismaClient } from '../../generated/prisma/client.js';
import { ActorError, type Actor } from '../../domain/actor.js';
import { NO_ASSIGNED_STORE_MESSAGE, RuleError } from '../../domain/errors.js';
import { audit, auditValues } from './audit.js';
import { assertAccountNotRemoved, REMOVED_ACCOUNT_SHIFT_MESSAGE } from './removed-account.js';
import { violatedConstraint } from './violated-constraint.js';

type ShiftDb = Pick<PrismaClient, 'cashRegister' | 'cashShift'>;

export { NO_ASSIGNED_STORE_MESSAGE };
export const REGISTER_BUSY_MESSAGE = 'La caja ya tiene un turno abierto';
export const ALREADY_OPEN_MESSAGE = 'Ya tienes un turno abierto. Ciérralo antes de abrir otro';

export const SHIFT_IN_CLOSING_MESSAGE = 'Este turno está en cierre';

export const isShiftInClosingError = (error: unknown) =>
  error instanceof Error && error.message.includes(SHIFT_IN_CLOSING_MESSAGE);

export const NOT_CLOSED = { not: CashShiftStatus.CLOSED };

export const shiftInclude = {
  cashRegister: { include: { store: { select: { id: true, name: true } } } },
  openedBy: { select: { id: true, name: true } },
  closedBy: { select: { id: true, name: true } },
} satisfies Prisma.CashShiftInclude;

export type ShiftWithRelations = Prisma.CashShiftGetPayload<{ include: typeof shiftInclude }>;

const isAdmin = (actor: Actor) => actor.role === 'ADMIN';

function assignedStore(actor: Actor): string {
  if (!actor.storeId) throw new ActorError('FORBIDDEN', NO_ASSIGNED_STORE_MESSAGE);
  return actor.storeId;
}

export const toMoney = (value: number | Prisma.Decimal) =>
  new Prisma.Decimal(value).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

async function lastCountedCash(db: ShiftDb, actor: Actor, cashRegisterIds: string[]) {
  const closed = await db.cashShift.findMany({
    where: {
      organizationId: actor.organizationId,
      cashRegisterId: { in: cashRegisterIds },
      status: CashShiftStatus.CLOSED,
      countedCash: { not: null },
    },
    distinct: ['cashRegisterId'],
    orderBy: [{ cashRegisterId: 'asc' }, { closedAt: 'desc' }],
    select: { cashRegisterId: true, countedCash: true },
  });
  return new Map(closed.map((shift) => [shift.cashRegisterId, shift.countedCash]));
}

export interface ShiftOption {
  id: string;
  name: string;
  store: { id: string; name: string };
  lastCountedCash: Prisma.Decimal | null;
  openShift: { id: string; openedAt: Date; openedBy: { id: string; name: string } } | null;
}

export async function getShiftOptions(
  db: ShiftDb,
  actor: Actor,
  { storeId }: { storeId?: string | undefined } = {},
): Promise<ShiftOption[]> {
  const scope = isAdmin(actor) ? assignedStore(actor) : storeId;
  const registers = await db.cashRegister.findMany({
    where: {
      organizationId: actor.organizationId,
      isDeleted: false,
      isActive: true,
      store: { isDeleted: false, isActive: true, ...(scope ? { id: scope } : {}) },
    },
    select: {
      id: true,
      name: true,
      store: { select: { id: true, name: true } },
      shifts: {
        where: { status: NOT_CLOSED },
        select: { id: true, openedAt: true, openedBy: { select: { id: true, name: true } } },
        take: 1,
      },
    },
    orderBy: [{ store: { name: 'asc' } }, { name: 'asc' }, { id: 'asc' }],
  });
  const counted = await lastCountedCash(db, actor, registers.map((register) => register.id));
  return registers.map(({ shifts, ...register }) => ({
    ...register,
    lastCountedCash: counted.get(register.id) ?? null,
    openShift: shifts[0] ?? null,
  }));
}

export function findCurrentShift(db: Pick<ShiftDb, 'cashShift'>, actor: Actor): Promise<ShiftWithRelations | null> {
  return db.cashShift.findFirst({
    where: { organizationId: actor.organizationId, openedById: actor.userId, status: NOT_CLOSED },
    include: shiftInclude,
    orderBy: { openedAt: 'desc' },
  });
}

export interface OpenShiftInput {
  cashRegisterId: string;
  base: number;
}

const CONFLICT_BY_INDEX: Record<string, string> = {
  cash_shifts_one_open_per_register: REGISTER_BUSY_MESSAGE,
  cash_shifts_one_open_per_user: ALREADY_OPEN_MESSAGE,
  cash_shifts_one_unclosed_per_register: REGISTER_BUSY_MESSAGE,
  cash_shifts_one_unclosed_per_user: ALREADY_OPEN_MESSAGE,
};

export async function openShift(
  tx: Prisma.TransactionClient,
  actor: Actor,
  input: OpenShiftInput,
): Promise<ShiftWithRelations> {
  await assertAccountNotRemoved(tx, actor.userId, REMOVED_ACCOUNT_SHIFT_MESSAGE);
  const register = await tx.cashRegister.findFirst({
    where: {
      id: input.cashRegisterId,
      organizationId: actor.organizationId,
      isDeleted: false,
      isActive: true,
      store: { isDeleted: false, isActive: true },
    },
    select: { id: true, storeId: true },
  });
  if (!register) throw new RuleError('NOT_FOUND', 'Caja no encontrada');
  if (isAdmin(actor) && register.storeId !== assignedStore(actor)) {
    throw new RuleError('FORBIDDEN', 'Solo puedes abrir turnos en una caja de tu tienda asignada');
  }

  const busy = await tx.cashShift.findFirst({
    where: { organizationId: actor.organizationId, cashRegisterId: register.id, status: NOT_CLOSED },
    select: { id: true },
  });
  if (busy) throw new RuleError('CONFLICT', REGISTER_BUSY_MESSAGE);
  const mine = await tx.cashShift.findFirst({
    where: { organizationId: actor.organizationId, openedById: actor.userId, status: NOT_CLOSED },
    select: { id: true },
  });
  if (mine) throw new RuleError('CONFLICT', ALREADY_OPEN_MESSAGE);
  const counted = await lastCountedCash(tx, actor, [register.id]);

  const base = toMoney(input.base);
  const proposedBase = counted.get(register.id) ?? null;
  const data = {
    cashRegisterId: register.id,
    base,
    proposedBase,
    baseDifference: proposedBase === null ? null : base.minus(proposedBase),
  };
  let shift: ShiftWithRelations;
  try {
    shift = await tx.cashShift.create({
      data: { organizationId: actor.organizationId, openedById: actor.userId, ...data },
      include: shiftInclude,
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new RuleError('CONFLICT', CONFLICT_BY_INDEX[violatedConstraint(error.meta)] ?? 'Ya hay un turno abierto');
    }
    throw error;
  }
  await audit(tx, actor, 'shift.opened', {
    targetType: 'cash_shift',
    targetId: shift.id,
    storeId: register.storeId,
    newValues: auditValues(data),
  });
  return shift;
}
