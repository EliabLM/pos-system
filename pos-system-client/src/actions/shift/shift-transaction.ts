import { CashShiftStatus, PaymentType, Prisma, PrismaClient } from '@/generated/prisma';
import { ActionResponse } from '@/interfaces';
import type { Actor } from '@/lib/auth/actor';
import { NO_ASSIGNED_STORE_MESSAGE } from '../common.schemas';
import { toMoney } from '../sale/sale-totals';
import {
  closeShiftInputSchema,
  countShiftInputSchema,
  openShiftInputSchema,
  type CloseShiftInput,
  type CountShiftInput,
  type OpenShiftInput,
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

export interface ShiftReport {
  shift: ShiftWithRelations;
  paymentTotals: {
    paymentMethodId: string;
    name: string;
    type: PaymentType;
    total: Prisma.Decimal;
  }[];
  salesCount: number;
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
}

class ShiftNoteRequiredError extends Error {}
class ShiftAlreadyClosedError extends Error {}

const isOpen = (status: CashShiftStatus) => status === CashShiftStatus.OPEN;

/** Cash expected in the caja: base + CASH payments collected in the shift. */
const expectedCash = async (
  db: PrismaClient | Prisma.TransactionClient,
  shift: { id: string; base: Prisma.Decimal }
) => {
  const cashPayments = await db.salePayment.findMany({
    where: {
      shiftId: shift.id,
      isDeleted: false,
      paymentMethod: { type: PaymentType.CASH },
      sale: { isDeleted: false, status: { not: 'CANCELLED' } },
    },
    select: { amount: true },
  });
  return cashPayments.reduce((sum, payment) => sum.plus(payment.amount), toMoney(shift.base));
};

const loadShift = (db: PrismaClient, organizationId: string, shiftId: string) =>
  db.cashShift.findFirst({
    where: { id: shiftId, organizationId },
    include: shiftInclude,
  });

const assertResponsible = (actor: Actor, shift: { openedById: string }) => {
  if (shift.openedById !== actor.userId) {
    return forbidden('Solo el responsable del turno puede cerrarlo');
  }
  return null;
};

const reportFor = async (
  db: PrismaClient | Prisma.TransactionClient,
  shift: ShiftWithRelations
): Promise<ShiftReport> => {
  const [groupedPayments, salesCount] = await Promise.all([
    db.salePayment.groupBy({
      by: ['paymentMethodId'],
      where: {
        shiftId: shift.id,
        isDeleted: false,
        sale: { isDeleted: false, status: { not: 'CANCELLED' } },
      },
      _sum: { amount: true },
    }),
    db.sale.count({
      where: { shiftId: shift.id, isDeleted: false, status: { not: 'CANCELLED' } },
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

  return { shift, paymentTotals, salesCount };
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
    const denied = assertResponsible(actor, shift);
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
        const shift = await tx.cashShift.findFirst({
          where: { id: shiftId, organizationId: actor.organizationId },
          include: shiftInclude,
        });
        if (!shift) throw new ShiftNotFoundError();
        if (shift.openedById !== actor.userId) throw new ShiftForbiddenError();
        if (!isOpen(shift.status)) throw new ShiftAlreadyClosedError();

        const expected = await expectedCash(tx, shift);
        const difference = counted.minus(expected);
        if (!difference.isZero() && !note) throw new ShiftNoteRequiredError();

        const updated = await tx.cashShift.updateMany({
          where: {
            id: shift.id,
            organizationId: actor.organizationId,
            openedById: actor.userId,
            status: CashShiftStatus.OPEN,
          },
          data: {
            status: CashShiftStatus.CLOSED,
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

    const lastSale = await db.sale.findFirst({
      where: { shiftId: shift.id, isDeleted: false },
      orderBy: { createdAt: 'desc' },
      select: { sellerId: true },
    });

    return {
      status: 200,
      message: 'Turno abierto obtenido exitosamente',
      data: { shift, lastSellerId: lastSale?.sellerId ?? null },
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

/** Shift history: an ADMIN sees its own shifts, the OWNER every shift of the org. */
export const getShiftsForActor = async (
  db: PrismaClient,
  actor: Actor
): Promise<ActionResponse<ShiftWithRelations[] | null>> => {
  try {
    const shifts = await db.cashShift.findMany({
      where: {
        organizationId: actor.organizationId,
        ...(actor.role === 'ADMIN' ? { openedById: actor.userId } : {}),
      },
      include: shiftInclude,
      orderBy: { openedAt: 'desc' },
      take: 50,
    });
    return { status: 200, message: 'Turnos obtenidos exitosamente', data: shifts };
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
