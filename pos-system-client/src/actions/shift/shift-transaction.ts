import {
  CashMovementType,
  CashShiftStatus,
  MembershipRole,
  Prisma,
  PrismaClient,
} from '@pos/core/prisma/client';
import { ActionResponse } from '@/interfaces';
import { toBusinessDayKey } from '@/lib/time';
import { ActorError, type Actor } from '@/lib/auth/actor';
import { RuleError, type RuleErrorKind } from '@pos/core/errors';
import { ACTIVE_MEMBERSHIP_WHERE } from '@pos/core/membership-rules';
import { InvalidCursorError } from '@pos/core/pagination';
import { expectedCash, lockShift } from '@pos/core/shift-cash';
import { buildShiftReport, getShiftReport, listShifts, type ShiftReport } from '@pos/core/shift-history';
import { movementInclude, recordShiftMovement, type CashMovementWithCreator } from '@pos/core/shift-movements';
import {
  findCurrentShift,
  getShiftOptions,
  openShift,
  shiftInclude,
  type ShiftOption,
  type ShiftWithRelations,
} from '@pos/core/shifts';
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

export type { CashMovementWithCreator, ShiftOption, ShiftReport, ShiftWithRelations };

/** Status of a rule of the core in an `ActionResponse`: invalid input is a 400 here. */
const RULE_STATUS: Record<RuleErrorKind, 400 | 403 | 404 | 409> = {
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  CONFLICT: 409,
  INVALID: 400,
};

/** The answer of a rule (or of a missing store) of the core; null for anything else. */
const ruleResponse = (error: unknown) => {
  if (error instanceof RuleError) return { status: RULE_STATUS[error.kind], message: error.message, data: null } as const;
  if (error instanceof ActorError) return { status: error.status, message: error.message, data: null } as const;
  return null;
};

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

const loadShift = (db: PrismaClient, organizationId: string, shiftId: string) =>
  db.cashShift.findFirst({
    where: { id: shiftId, organizationId },
    include: shiftInclude,
  });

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

/** Opens a shift with the counted base (core `openShift`); the base is never proposed. */
export const openShiftForActor = async (
  db: PrismaClient,
  actor: Actor,
  input: OpenShiftInput
): Promise<ActionResponse<ShiftWithRelations | null>> => {
  const parsed = openShiftInputSchema.safeParse(input);
  if (!parsed.success) return invalidInput(parsed.error.issues[0]?.message ?? 'Datos inválidos');
  try {
    const shift = await openShift(db, actor, parsed.data);
    return { status: 201, message: 'Turno abierto exitosamente', data: shift };
  } catch (error) {
    const known = ruleResponse(error);
    if (known) return known;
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
        return buildShiftReport(tx, closed);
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
/** Retiro or ingreso in an open shift of the actor (core `recordShiftMovement`). */
export const recordShiftMovementForActor = async (
  db: PrismaClient,
  actor: Actor,
  shiftId: string,
  input: RecordShiftMovementInput
): Promise<ActionResponse<CashMovementWithCreator | null>> => {
  const parsed = recordShiftMovementInputSchema.safeParse(input);
  if (!parsed.success) return invalidInput(parsed.error.issues[0]?.message ?? 'Datos inválidos');

  try {
    const saved = await db.$transaction(
      (tx) => recordShiftMovement(tx, actor, shiftId, parsed.data),
      { maxWait: 10000, timeout: 30000 }
    );
    return {
      status: 201,
      message: saved.type === CashMovementType.WITHDRAWAL ? 'Retiro registrado exitosamente' : 'Ingreso registrado exitosamente',
      data: saved,
    };
  } catch (error) {
    const known = ruleResponse(error);
    if (known) return known;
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
    const shift = await findCurrentShift(db, actor);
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

/** Cajas available to open a shift (core `getShiftOptions`); ADMIN only sees its assigned store. */
export const getShiftOptionsForActor = async (
  db: PrismaClient,
  actor: Actor,
  storeId?: string
): Promise<ActionResponse<ShiftOption[] | null>> => {
  try {
    const options = await getShiftOptions(db, actor, { storeId });
    return { status: 200, message: 'Cajas obtenidas exitosamente', data: options };
  } catch (error) {
    const known = ruleResponse(error);
    if (known) return known;
    console.error('Error fetching shift options:', error);
    return internalError();
  }
};

export interface ShiftsFilter {
  /** Business day (YYYY-MM-DD, America/Bogota) in which the shifts were opened. */
  date?: Date | string;
  cashRegisterId?: string;
  /** `nextCursor` of the previous page. */
  cursor?: string;
  /** Page size; defaults to `SHIFTS_PAGE_SIZE`. */
  limit?: number;
}

export interface ShiftsPage {
  items: ShiftWithRelations[];
  /** Value to pass as `cursor` for the next page; `null` on the last page. */
  nextCursor: string | null;
}

export const SHIFTS_PAGE_SIZE = 50;

/** Shift history, newest first and paged by cursor (core `listShifts`): an ADMIN sees its own. */
export const getShiftsForActor = async (
  db: PrismaClient,
  actor: Actor,
  filter: ShiftsFilter = {}
): Promise<ActionResponse<ShiftsPage | null>> => {
  try {
    const page = await listShifts(
      db,
      actor,
      {
        date: filter.date ? toBusinessDayKey(filter.date) : undefined,
        cashRegisterId: filter.cashRegisterId,
      },
      { cursor: filter.cursor, limit: filter.limit ?? SHIFTS_PAGE_SIZE }
    );
    return {
      status: 200,
      message: 'Turnos obtenidos exitosamente',
      data: { items: page.data, nextCursor: page.nextCursor },
    };
  } catch (error) {
    if (error instanceof InvalidCursorError) return invalidInput('Cursor inválido');
    console.error('Error fetching shifts:', error);
    return internalError();
  }
};

/** Close report of a closed shift (core `getShiftReport`). */
export const getShiftReportForActor = async (
  db: PrismaClient,
  actor: Actor,
  shiftId: string
): Promise<ActionResponse<ShiftReport | null>> => {
  try {
    const report = await getShiftReport(db, actor, shiftId);
    return { status: 200, message: 'Reporte obtenido exitosamente', data: report };
  } catch (error) {
    const known = ruleResponse(error);
    if (known) return known;
    console.error('Error fetching shift report:', error);
    return internalError();
  }
};
