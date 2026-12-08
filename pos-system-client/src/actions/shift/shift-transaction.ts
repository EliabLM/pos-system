import {
  CashMovementType,
  CashShiftStatus,
  MembershipRole,
  PaymentType,
  Prisma,
  PrismaClient,
} from '@/generated/prisma/client';
import { ActionResponse } from '@/interfaces';
import { businessDayRange } from '@/lib/time';
import type { Actor } from '@/lib/auth/actor';
import { ACTIVE_MEMBERSHIP_WHERE } from '@/lib/auth/membership-rules';
import { NO_ASSIGNED_STORE_MESSAGE } from '../common.schemas';
import { toMoney } from '../sale/sale-totals';
import {
  closeShiftInputSchema,
  countShiftInputSchema,
  openShiftInputSchema,
  recordShiftMovementInputSchema,
  type CloseShiftInput,
  type CountShiftInput,
  type OpenShiftInput,
  type RecordShiftMovementInput,
} from './shift.schemas';

/**
 * Turnos (GLOSSARY.md / ADR 0001) for an already authorized actor. These are
 * NOT server actions: the files in this module only authorize and delegate.
 * Receiving the Prisma client lets the rules run against real PostgreSQL.
 */

const invalidInput = (message = 'Datos inválidos') =>
  ({ status: 400, message, data: null }) as const;
const forbidden = (message: string) => ({ status: 403, message, data: null }) as const;
const notFound = (message = 'Turno no encontrado') =>
  ({ status: 404, message, data: null }) as const;
const conflict = (message: string) => ({ status: 409, message, data: null }) as const;
const internalError = () =>
  ({ status: 500, message: 'Error interno del servidor', data: null }) as const;

const shiftInclude = {
  cashRegister: { include: { store: { select: { id: true, name: true } } } },
  openedBy: { select: { id: true, name: true } },
  closedBy: { select: { id: true, name: true } },
} satisfies Prisma.CashShiftInclude;

export type ShiftWithRelations = Prisma.CashShiftGetPayload<{ include: typeof shiftInclude }>;

const movementInclude = {
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.CashMovementInclude;

export type CashMovementWithCreator = Prisma.CashMovementGetPayload<{
  include: typeof movementInclude;
}>;

export interface ShiftReport {
  shift: ShiftWithRelations;
  paymentTotals: {
    paymentMethodId: string;
    name: string;
    type: PaymentType;
    total: Prisma.Decimal;
  }[];
  salesCount: number;
  /**
   * Sales of the shift that were cancelled. `afterClose` marks those cancelled
   * once the shift was closed: the closed shift keeps counting them (ADR 0001)
   * and the refund sits in the shift that handed the money back.
   */
  cancelledSales: {
    id: string;
    saleNumber: string;
    total: Prisma.Decimal;
    cancelledAt: Date | null;
    afterClose: boolean;
  }[];
  movements: CashMovementWithCreator[];
}

export interface ShiftOption {
  id: string;
  name: string;
  store: { id: string; name: string };
  proposedBase: Prisma.Decimal | null;
  openShift: { id: string; openedById: string; openedByName: string } | null;
}

export interface ShiftClosePreview {
  expectedCash: Prisma.Decimal;
  countedCash: Prisma.Decimal;
  difference: Prisma.Decimal;
}

export interface OpenShiftContext {
  shift: ShiftWithRelations;
  /** Last seller used in the shift; the sale screens preselect it (#77). */
  lastSellerId: string | null;
  /** Retiros e ingresos registered in the open shift. */
  movements: CashMovementWithCreator[];
}

class ShiftNoteRequiredError extends Error {}
class ShiftAlreadyClosedError extends Error {}

const isOpen = (status: CashShiftStatus) => status === CashShiftStatus.OPEN;

/**
 * Cash expected in the caja: base + CASH payments collected in the shift,
 * minus retiros and devoluciones and plus ingresos (GLOSSARY.md, "Efectivo
 * esperado").
 */
const expectedCash = async (
  db: PrismaClient | Prisma.TransactionClient,
  shift: { id: string; base: Prisma.Decimal }
) => {
  const [cashPayments, movementTotals] = await Promise.all([
    db.salePayment.findMany({
      where: {
        shiftId: shift.id,
        isDeleted: false,
        paymentMethod: { type: PaymentType.CASH },
        sale: { isDeleted: false, status: { not: 'CANCELLED' } },
      },
      select: { amount: true },
    }),
    db.cashMovement.groupBy({
      by: ['type'],
      where: { shiftId: shift.id },
      _sum: { amount: true },
    }),
  ]);
  const netMovements = movementTotals.reduce(
    (sum, movement) =>
      movement.type === CashMovementType.DEPOSIT
        ? sum.plus(movement._sum.amount ?? 0)
        : sum.minus(movement._sum.amount ?? 0),
    toMoney(0)
  );
  return cashPayments
    .reduce((sum, payment) => sum.plus(payment.amount), toMoney(shift.base))
    .plus(netMovements);
};

const loadShift = (db: PrismaClient, organizationId: string, shiftId: string) =>
  db.cashShift.findFirst({
    where: { id: shiftId, organizationId },
    include: shiftInclude,
  });

/**
 * Lock the shift row for the rest of the transaction. Serializes a retiro or
 * ingreso with the close (and with other movements), so the expected cash is
 * never computed from a stale state. Returns false when the shift is not of
 * the actor's organization.
 */
const lockShift = async (
  tx: Prisma.TransactionClient,
  organizationId: string,
  shiftId: string
) => {
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "cash_shifts"
    WHERE "id" = ${shiftId}::uuid AND "organization_id" = ${organizationId}::uuid
    FOR UPDATE`;
  return locked.length > 0;
};

/**
 * Who may close a shift: its responsible, or the OWNER (cierre forzado, spec
 * #73). An ADMIN never closes the shift of another.
 */
const assertCanClose = (actor: Actor, shift: { openedById: string }) => {
  if (shift.openedById !== actor.userId && actor.role !== MembershipRole.OWNER) {
    return forbidden('Solo el responsable del turno puede cerrarlo');
  }
  return null;
};

/** The OWNER is still an active OWNER of the organization when the close runs. */
const isActiveOwner = async (tx: Prisma.TransactionClient, actor: Actor) => {
  const membership = await tx.membership.findFirst({
    where: {
      userId: actor.userId,
      organizationId: actor.organizationId,
      role: MembershipRole.OWNER,
      ...ACTIVE_MEMBERSHIP_WHERE,
    },
    select: { id: true },
  });
  return membership !== null;
};

/**
 * Sales that still count in a closed shift's report: the ones never cancelled
 * and the ones cancelled after the close, because a closed shift does not
 * change (ADR 0001).
 */
const countedSale = (closedAt: Date | null): Prisma.SaleWhereInput => ({
  isDeleted: false,
  OR: [
    { status: { not: 'CANCELLED' } },
    ...(closedAt ? [{ cancelledAt: { gt: closedAt } }] : []),
  ],
});

const reportFor = async (
  db: PrismaClient | Prisma.TransactionClient,
  shift: ShiftWithRelations
): Promise<ShiftReport> => {
  const closedAt = isOpen(shift.status) ? null : shift.closedAt;
  const [groupedPayments, salesCount, cancelled, movements] = await Promise.all([
    db.salePayment.groupBy({
      by: ['paymentMethodId'],
      where: { shiftId: shift.id, isDeleted: false, sale: countedSale(closedAt) },
      _sum: { amount: true },
    }),
    db.sale.count({ where: { shiftId: shift.id, ...countedSale(closedAt) } }),
    db.sale.findMany({
      where: { shiftId: shift.id, isDeleted: false, status: 'CANCELLED' },
      select: { id: true, saleNumber: true, total: true, cancelledAt: true },
      orderBy: [{ saleNumber: 'asc' }],
    }),
    db.cashMovement.findMany({
      where: { shiftId: shift.id },
      include: movementInclude,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
  ]);

  const methods = await db.paymentMethod.findMany({
    where: { id: { in: groupedPayments.map((payment) => payment.paymentMethodId) } },
    select: { id: true, name: true, type: true },
  });
  const methodById = new Map(methods.map((method) => [method.id, method]));

  const paymentTotals = groupedPayments
    .map((payment) => {
      const method = methodById.get(payment.paymentMethodId);
      return {
        paymentMethodId: payment.paymentMethodId,
        name: method?.name ?? 'Método de pago',
        type: method?.type ?? PaymentType.OTHER,
        total: toMoney(payment._sum.amount ?? 0),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const cancelledSales = cancelled.map((sale) => ({
    ...sale,
    afterClose: closedAt !== null && sale.cancelledAt !== null && sale.cancelledAt > closedAt,
  }));

  return { shift, paymentTotals, salesCount, cancelledSales, movements };
};

export const openShiftForActor = async (
  db: PrismaClient,
  actor: Actor,
  input: OpenShiftInput
): Promise<ActionResponse<ShiftWithRelations | null>> => {
  let cashRegisterId: string | undefined;
  try {
    const parsed = openShiftInputSchema.safeParse(input);
    if (!parsed.success) return invalidInput(parsed.error.issues[0]?.message ?? 'Datos inválidos');
    cashRegisterId = parsed.data.cashRegisterId;

    const register = await db.cashRegister.findFirst({
      where: {
        id: cashRegisterId,
        organizationId: actor.organizationId,
        isDeleted: false,
        isActive: true,
        store: { isDeleted: false, isActive: true },
      },
      select: { id: true, storeId: true },
    });
    if (!register) return notFound('Caja no encontrada');

    if (actor.role === 'ADMIN') {
      if (!actor.storeId) return forbidden(NO_ASSIGNED_STORE_MESSAGE);
      if (register.storeId !== actor.storeId) {
        return forbidden('Solo puedes abrir turnos en una caja de tu tienda asignada');
      }
    }

    // The last closed shift of this caja proposes the base; a different base
    // is recorded as a signed difference.
    const lastClosed = await db.cashShift.findFirst({
      where: {
        organizationId: actor.organizationId,
        cashRegisterId: register.id,
        status: CashShiftStatus.CLOSED,
      },
      orderBy: { closedAt: 'desc' },
      select: { countedCash: true },
    });
    const base = toMoney(parsed.data.base);
    const proposedBase = lastClosed?.countedCash ?? null;
    const baseDifference = proposedBase === null ? null : base.minus(proposedBase);

    const shift = await db.cashShift.create({
      data: {
        organizationId: actor.organizationId,
        cashRegisterId: register.id,
        openedById: actor.userId,
        base,
        proposedBase,
        baseDifference,
      },
      include: shiftInclude,
    });

    return { status: 201, message: 'Turno abierto exitosamente', data: shift };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      // Partial unique indexes: only one of two simultaneous openings wins.
      const [openRegister, openUser] = await Promise.all([
        db.cashShift.findFirst({
          where: {
            organizationId: actor.organizationId,
            cashRegisterId,
            status: CashShiftStatus.OPEN,
          },
          select: { id: true },
        }),
        db.cashShift.findFirst({
          where: {
            organizationId: actor.organizationId,
            openedById: actor.userId,
            status: CashShiftStatus.OPEN,
          },
          select: { id: true },
        }),
      ]);
      if (openRegister) return conflict('La caja ya tiene un turno abierto');
      if (openUser) return conflict('Ya tienes un turno abierto. Ciérralo antes de abrir otro');
      return conflict('Ya hay un turno abierto');
    }
    console.error('Error opening shift:', error);
    return internalError();
  }
};

/**
 * First close step: compute the expected cash and the difference for a counted
 * amount WITHOUT closing. The UI shows this only after the count is entered.
 */
export const countShiftCloseForActor = async (
  db: PrismaClient,
  actor: Actor,
  shiftId: string,
  input: CountShiftInput
): Promise<ActionResponse<ShiftClosePreview | null>> => {
  try {
    const parsed = countShiftInputSchema.safeParse(input);
    if (!parsed.success) return invalidInput(parsed.error.issues[0]?.message ?? 'Datos inválidos');

    const shift = await loadShift(db, actor.organizationId, shiftId);
    if (!shift) return notFound();
    const denied = assertCanClose(actor, shift);
    if (denied) return denied;
    if (!isOpen(shift.status)) return conflict('El turno ya está cerrado');

    const expected = await expectedCash(db, shift);
    const counted = toMoney(parsed.data.countedCash);
    return {
      status: 200,
      message: 'Conteo registrado',
      data: { expectedCash: expected, countedCash: counted, difference: counted.minus(expected) },
    };
  } catch (error) {
    console.error('Error counting shift:', error);
    return internalError();
  }
};

/** Second close step: store the arqueo. A non-zero difference requires a note. */
export const closeShiftForActor = async (
  db: PrismaClient,
  actor: Actor,
  shiftId: string,
  input: CloseShiftInput
): Promise<ActionResponse<ShiftReport | null>> => {
  const parsed = closeShiftInputSchema.safeParse(input);
  if (!parsed.success) return invalidInput(parsed.error.issues[0]?.message ?? 'Datos inválidos');
  const counted = toMoney(parsed.data.countedCash);
  const note = parsed.data.note?.trim() ? parsed.data.note.trim() : null;

  try {
    const report = await db.$transaction(
      async (tx) => {
        // Lock the shift row: a retiro or ingreso cannot land between the
        // expected-cash calculation and the close (ADR 0001).
        if (!(await lockShift(tx, actor.organizationId, shiftId))) throw new ShiftNotFoundError();

        const shift = await tx.cashShift.findFirst({
          where: { id: shiftId, organizationId: actor.organizationId },
          include: shiftInclude,
        });
        if (!shift) throw new ShiftNotFoundError();
        const forced = shift.openedById !== actor.userId;
        if (forced && !(actor.role === MembershipRole.OWNER && (await isActiveOwner(tx, actor)))) {
          throw new ShiftForbiddenError();
        }
        if (!isOpen(shift.status)) throw new ShiftAlreadyClosedError();

        const expected = await expectedCash(tx, shift);
        const difference = counted.minus(expected);
        if (!difference.isZero() && !note) throw new ShiftNoteRequiredError();

        const updated = await tx.cashShift.updateMany({
          where: {
            id: shift.id,
            organizationId: actor.organizationId,
            openedById: shift.openedById,
            status: CashShiftStatus.OPEN,
          },
          data: {
            status: CashShiftStatus.CLOSED,
            forced,
            closedById: actor.userId,
            closedAt: new Date(),
            countedCash: counted,
            expectedCash: expected,
            difference,
            closingNote: note,
          },
        });
        if (updated.count === 0) throw new ShiftAlreadyClosedError();

        const closed = await tx.cashShift.findUniqueOrThrow({
          where: { id: shift.id },
          include: shiftInclude,
        });
        return reportFor(tx, closed);
      },
      { maxWait: 10000, timeout: 30000 }
    );

    return { status: 200, message: 'Turno cerrado exitosamente', data: report };
  } catch (error) {
    if (error instanceof ShiftNotFoundError) return notFound();
    if (error instanceof ShiftForbiddenError) return forbidden('Solo el responsable del turno puede cerrarlo');
    if (error instanceof ShiftAlreadyClosedError) return conflict('El turno ya está cerrado');
    if (error instanceof ShiftNoteRequiredError) {
      return invalidInput('Escribe una nota que explique el descuadre');
    }
    console.error('Error closing shift:', error);
    return internalError();
  }
};

class ShiftNotFoundError extends Error {}
class ShiftForbiddenError extends Error {}
class ShiftMovementNotFoundError extends Error {}
class ShiftMovementForbiddenError extends Error {}
class ShiftMovementClosedError extends Error {}
class ShiftMovementLimitError extends Error {
  constructor(readonly expected: Prisma.Decimal) {
    super();
  }
}

/**
 * Retiro or ingreso in an OPEN shift of the responsible administrator. Locks
 * the shift row so two movements (or a movement and the close) cannot compute
 * the expected cash from the same stale state.
 */
export const recordShiftMovementForActor = async (
  db: PrismaClient,
  actor: Actor,
  shiftId: string,
  input: RecordShiftMovementInput
): Promise<ActionResponse<CashMovementWithCreator | null>> => {
  const parsed = recordShiftMovementInputSchema.safeParse(input);
  if (!parsed.success) return invalidInput(parsed.error.issues[0]?.message ?? 'Datos inválidos');
  const amount = toMoney(parsed.data.amount);
  const isWithdrawal = parsed.data.type === CashMovementType.WITHDRAWAL;

  try {
    const saved = await db.$transaction(
      async (tx) => {
        const locked = await lockShift(tx, actor.organizationId, shiftId);
        if (!locked) throw new ShiftMovementNotFoundError();

        const shift = await tx.cashShift.findFirstOrThrow({
          where: { id: shiftId, organizationId: actor.organizationId },
          include: shiftInclude,
        });
        if (shift.openedById !== actor.userId) throw new ShiftMovementForbiddenError();
        if (!isOpen(shift.status)) throw new ShiftMovementClosedError();

        if (isWithdrawal) {
          const expected = await expectedCash(tx, shift);
          if (amount.gt(expected)) throw new ShiftMovementLimitError(expected);
        }

        return tx.cashMovement.create({
          data: {
            organizationId: actor.organizationId,
            shiftId: shift.id,
            type: parsed.data.type,
            amount,
            reason: parsed.data.reason,
            createdById: actor.userId,
          },
          include: movementInclude,
        });
      },
      { maxWait: 10000, timeout: 30000 }
    );

    return {
      status: 201,
      message: isWithdrawal ? 'Retiro registrado exitosamente' : 'Ingreso registrado exitosamente',
      data: saved,
    };
  } catch (error) {
    if (error instanceof ShiftMovementNotFoundError) return notFound();
    if (error instanceof ShiftMovementForbiddenError) {
      return forbidden('Solo el responsable del turno puede registrar retiros e ingresos');
    }
    if (error instanceof ShiftMovementClosedError) return conflict('El turno ya está cerrado');
    if (error instanceof ShiftMovementLimitError) {
      return invalidInput(
        `El retiro supera el efectivo esperado del turno (${error.expected.toFixed(2)})`
      );
    }
    console.error('Error recording shift movement:', error);
    return internalError();
  }
};

/** Current OPEN shift of the actor, with the last seller used in it. */
export const getMyOpenShiftForActor = async (
  db: PrismaClient,
  actor: Actor
): Promise<ActionResponse<OpenShiftContext | null>> => {
  try {
    const shift = await db.cashShift.findFirst({
      where: {
        organizationId: actor.organizationId,
        openedById: actor.userId,
        status: CashShiftStatus.OPEN,
      },
      include: shiftInclude,
      orderBy: { openedAt: 'desc' },
    });
    if (!shift) return { status: 200, message: 'Sin turno abierto', data: null };

    const [lastSale, movements] = await Promise.all([
      db.sale.findFirst({
        where: { shiftId: shift.id, isDeleted: false },
        orderBy: { createdAt: 'desc' },
        select: { sellerId: true },
      }),
      db.cashMovement.findMany({
        where: { shiftId: shift.id },
        include: movementInclude,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    ]);

    return {
      status: 200,
      message: 'Turno abierto obtenido exitosamente',
      data: { shift, lastSellerId: lastSale?.sellerId ?? null, movements },
    };
  } catch (error) {
    console.error('Error fetching open shift:', error);
    return internalError();
  }
};

/** Cajas available to open a shift; ADMIN only sees its assigned store. */
export const getShiftOptionsForActor = async (
  db: PrismaClient,
  actor: Actor,
  storeId?: string
): Promise<ActionResponse<ShiftOption[] | null>> => {
  try {
    const registers = await db.cashRegister.findMany({
      where: {
        organizationId: actor.organizationId,
        isDeleted: false,
        isActive: true,
        store: {
          isDeleted: false,
          isActive: true,
          ...(storeId ? { id: storeId } : {}),
        },
      },
      include: {
        store: { select: { id: true, name: true } },
        shifts: {
          where: { status: CashShiftStatus.OPEN },
          select: { id: true, openedById: true, openedBy: { select: { name: true } } },
          take: 1,
        },
      },
      orderBy: [{ storeId: 'asc' }, { name: 'asc' }],
    });

    const lastClosed = await db.cashShift.findMany({
      where: {
        organizationId: actor.organizationId,
        cashRegisterId: { in: registers.map((register) => register.id) },
        status: CashShiftStatus.CLOSED,
      },
      orderBy: { closedAt: 'desc' },
      select: { cashRegisterId: true, countedCash: true },
    });
    const proposedByRegister = new Map<string, Prisma.Decimal>();
    for (const shift of lastClosed) {
      if (!proposedByRegister.has(shift.cashRegisterId) && shift.countedCash !== null) {
        proposedByRegister.set(shift.cashRegisterId, shift.countedCash);
      }
    }

    const options = registers.map<ShiftOption>((register) => {
      const open = register.shifts[0];
      return {
        id: register.id,
        name: register.name,
        store: register.store,
        proposedBase: proposedByRegister.get(register.id) ?? null,
        openShift: open
          ? { id: open.id, openedById: open.openedById, openedByName: open.openedBy.name }
          : null,
      };
    });

    return { status: 200, message: 'Cajas obtenidas exitosamente', data: options };
  } catch (error) {
    console.error('Error fetching shift options:', error);
    return internalError();
  }
};

export interface ShiftsFilter {
  /** Business day (YYYY-MM-DD, America/Bogota) in which the shifts were opened. */
  date?: Date | string;
  cashRegisterId?: string;
  /** Id of the last shift of the previous page (`nextCursor`). */
  cursor?: string;
  /** Page size; defaults to `SHIFTS_PAGE_SIZE`. */
  limit?: number;
}

export interface ShiftsPage {
  items: ShiftWithRelations[];
  /** Id to pass as `cursor` for the next page; `null` on the last page. */
  nextCursor: string | null;
}

export const SHIFTS_PAGE_SIZE = 50;

/**
 * Shift history, newest first and paged by cursor: an ADMIN sees its own
 * shifts, the OWNER every shift of the org. With `date` and `cashRegisterId`
 * it lists the shifts of that day (open or closed, including the short ones).
 */
export const getShiftsForActor = async (
  db: PrismaClient,
  actor: Actor,
  filter: ShiftsFilter = {}
): Promise<ActionResponse<ShiftsPage | null>> => {
  try {
    const limit = filter.limit ?? SHIFTS_PAGE_SIZE;
    const where = {
      organizationId: actor.organizationId,
      ...(actor.role === 'ADMIN' ? { openedById: actor.userId } : {}),
      ...(filter.cashRegisterId ? { cashRegisterId: filter.cashRegisterId } : {}),
      ...(filter.date ? { openedAt: businessDayRange(filter.date) } : {}),
    };
    if (filter.cursor) {
      // The cursor must be a shift this actor could list; otherwise Prisma
      // would throw (unknown id) or page from a row outside the scope.
      const anchor = await db.cashShift.findFirst({ where: { ...where, id: filter.cursor }, select: { id: true } });
      if (!anchor) return invalidInput('Cursor inválido');
    }
    const rows = await db.cashShift.findMany({
      where,
      include: shiftInclude,
      orderBy: [{ openedAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(filter.cursor ? { cursor: { id: filter.cursor }, skip: 1 } : {}),
    });
    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    return {
      status: 200,
      message: 'Turnos obtenidos exitosamente',
      data: { items, nextCursor: hasMore ? items[items.length - 1].id : null },
    };
  } catch (error) {
    console.error('Error fetching shifts:', error);
    return internalError();
  }
};

/** Basic close report: base, payment totals, expected, counted, difference and sales. */
export const getShiftReportForActor = async (
  db: PrismaClient,
  actor: Actor,
  shiftId: string
): Promise<ActionResponse<ShiftReport | null>> => {
  try {
    const shift = await loadShift(db, actor.organizationId, shiftId);
    if (!shift) return notFound();
    if (actor.role === 'ADMIN' && shift.openedById !== actor.userId) {
      return forbidden('Solo puedes ver los reportes de tus turnos');
    }
    if (isOpen(shift.status)) {
      // An open shift has no arqueo yet; the screen must count before seeing it.
      return conflict('El turno sigue abierto. Cierra el turno para ver el reporte');
    }
    return { status: 200, message: 'Reporte obtenido exitosamente', data: await reportFor(db, shift) };
  } catch (error) {
    console.error('Error fetching shift report:', error);
    return internalError();
  }
};
