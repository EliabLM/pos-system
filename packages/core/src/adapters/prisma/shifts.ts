import { CashShiftStatus, Prisma, type PrismaClient } from '../../generated/prisma/client.js';
import { ActorError, type Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { violatedConstraint } from './violated-constraint.js';

/**
 * Turnos (GLOSSARY.md, ADR 0001), shared by the web and the API (ADR 0002). The
 * rules live here once:
 * - an ADMIN only sees and opens cajas of its store; the OWNER, of any store of
 *   the organization; nobody sees another organization;
 * - one shift not CLOSED per caja and per person (partial unique indexes in
 *   SQL, so of two simultaneous openings only one wins): a shift in closing
 *   (`CLOSING`, see `shift-close.ts`) still holds both;
 * - the base is what the person counted; the count of the caja's last close is
 *   only a reference, and a different base keeps the signed difference.
 *
 * They take the Prisma client of the entry (or a transaction of it), called
 * after `requireActor()` in the same async chain so the tenant reaches it (#26).
 * A rule that says no throws `RuleError`.
 */
type ShiftDb = Pick<PrismaClient, 'cashRegister' | 'cashShift'>;

export const NO_ASSIGNED_STORE_MESSAGE = 'No tienes una tienda asignada. Pide al propietario que te asigne una';
export const REGISTER_BUSY_MESSAGE = 'La caja ya tiene un turno abierto';
export const ALREADY_OPEN_MESSAGE = 'Ya tienes un turno abierto. Ciérralo antes de abrir otro';

/** What a closing shift answers to anything but its close. */
export const SHIFT_IN_CLOSING_MESSAGE = 'Este turno está en cierre';

/** True for the rejection of a database trigger on a closing shift. */
export const isShiftInClosingError = (error: unknown) =>
  error instanceof Error && error.message.includes(SHIFT_IN_CLOSING_MESSAGE);

/** A shift that still holds its caja and its responsible: open or in closing. */
export const NOT_CLOSED = { not: CashShiftStatus.CLOSED };

export const shiftInclude = {
  cashRegister: { include: { store: { select: { id: true, name: true } } } },
  openedBy: { select: { id: true, name: true } },
  closedBy: { select: { id: true, name: true } },
} satisfies Prisma.CashShiftInclude;

export type ShiftWithRelations = Prisma.CashShiftGetPayload<{ include: typeof shiftInclude }>;

const isAdmin = (actor: Actor) => actor.role === 'ADMIN';

/** The store an ADMIN works in; 403 without one. */
function assignedStore(actor: Actor): string {
  if (!actor.storeId) throw new ActorError('FORBIDDEN', NO_ASSIGNED_STORE_MESSAGE);
  return actor.storeId;
}

export const toMoney = (value: number | Prisma.Decimal) =>
  new Prisma.Decimal(value).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

/** Counted cash of the last closed shift of each caja: the reference of the next opening. */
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

/** A caja where the actor could open a shift, and who holds it now. */
export interface ShiftOption {
  id: string;
  name: string;
  store: { id: string; name: string };
  /** Counted cash of the caja's last close: a reference, never the base itself. */
  lastCountedCash: Prisma.Decimal | null;
  openShift: { id: string; openedAt: Date; openedBy: { id: string; name: string } } | null;
}

/**
 * The active cajas of the actor's store (ADMIN) or of the organization (OWNER,
 * optionally of one store), by store and name, each free or with its open shift.
 */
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

/** The shift of the actor that is not closed yet (open or in closing), or null. */
export function findCurrentShift(db: Pick<ShiftDb, 'cashShift'>, actor: Actor): Promise<ShiftWithRelations | null> {
  return db.cashShift.findFirst({
    where: { organizationId: actor.organizationId, openedById: actor.userId, status: NOT_CLOSED },
    include: shiftInclude,
    orderBy: { openedAt: 'desc' },
  });
}

export interface OpenShiftInput {
  cashRegisterId: string;
  /** What the person counted in the caja, never proposed. */
  base: number;
}

/** Which partial unique index a failed opening hit. */
const CONFLICT_BY_INDEX: Record<string, string> = {
  cash_shifts_one_open_per_register: REGISTER_BUSY_MESSAGE,
  cash_shifts_one_open_per_user: ALREADY_OPEN_MESSAGE,
  cash_shifts_one_unclosed_per_register: REGISTER_BUSY_MESSAGE,
  cash_shifts_one_unclosed_per_user: ALREADY_OPEN_MESSAGE,
};

/**
 * Opens a shift of the actor in a free caja. The checks give the clear message;
 * on a race the unique indexes have the last word, told apart by the index name,
 * so no query runs after a failed insert (inside a transaction, as the
 * idempotent API runs it, PostgreSQL would refuse it).
 */
export async function openShift(db: ShiftDb, actor: Actor, input: OpenShiftInput): Promise<ShiftWithRelations> {
  const register = await db.cashRegister.findFirst({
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

  const [busy, mine, counted] = await Promise.all([
    db.cashShift.findFirst({
      where: { organizationId: actor.organizationId, cashRegisterId: register.id, status: NOT_CLOSED },
      select: { id: true },
    }),
    db.cashShift.findFirst({
      where: { organizationId: actor.organizationId, openedById: actor.userId, status: NOT_CLOSED },
      select: { id: true },
    }),
    lastCountedCash(db, actor, [register.id]),
  ]);
  if (busy) throw new RuleError('CONFLICT', REGISTER_BUSY_MESSAGE);
  if (mine) throw new RuleError('CONFLICT', ALREADY_OPEN_MESSAGE);

  const base = toMoney(input.base);
  const proposedBase = counted.get(register.id) ?? null;
  try {
    return await db.cashShift.create({
      data: {
        organizationId: actor.organizationId,
        cashRegisterId: register.id,
        openedById: actor.userId,
        base,
        proposedBase,
        baseDifference: proposedBase === null ? null : base.minus(proposedBase),
      },
      include: shiftInclude,
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      // Another opening won the race between the checks and this insert.
      throw new RuleError('CONFLICT', CONFLICT_BY_INDEX[violatedConstraint(error.meta)] ?? 'Ya hay un turno abierto');
    }
    throw error;
  }
}
