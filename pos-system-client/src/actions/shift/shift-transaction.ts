import {
  CashMovementType,
  Prisma,
  PrismaClient,
} from '@pos/core/prisma/client';
import { ActionResponse } from '@/interfaces';
import { toBusinessDayKey } from '@/lib/time';
import { ActorError, type Actor } from '@/lib/auth/actor';
import { RuleError, type RuleErrorKind } from '@pos/core/errors';
import { InvalidCursorError } from '@pos/core/pagination';
import { closeShift, countShift } from '@pos/core/shift-close';
import { buildShiftReport, getShiftReport, listShifts, type ShiftReport } from '@pos/core/shift-history';
import { movementInclude, recordShiftMovement, type CashMovementWithCreator } from '@pos/core/shift-movements';
import {
  findCurrentShift,
  getShiftOptions,
  openShift,
  type ShiftOption,
  type ShiftWithRelations,
} from '@pos/core/shifts';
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

const TRANSACTION_OPTIONS = { maxWait: 10000, timeout: 30000 };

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
 * First close step (core `countShift`): the count is stored and fixed, the
 * shift goes to «En cierre» and only then the expected cash is revealed.
 */
export const countShiftCloseForActor = async (
  db: PrismaClient,
  actor: Actor,
  shiftId: string,
  input: CountShiftInput
): Promise<ActionResponse<ShiftClosePreview | null>> => {
  const parsed = countShiftInputSchema.safeParse(input);
  if (!parsed.success) return invalidInput(parsed.error.issues[0]?.message ?? 'Datos inválidos');
  try {
    const shift = await db.$transaction((tx) => countShift(tx, actor, shiftId, parsed.data), TRANSACTION_OPTIONS);
    return {
      status: 200,
      message: 'Conteo registrado',
      data: {
        expectedCash: shift.expectedCash!,
        countedCash: shift.countedCash!,
        difference: shift.difference!,
      },
    };
  } catch (error) {
    const known = ruleResponse(error);
    if (known) return known;
    console.error('Error counting shift:', error);
    return internalError();
  }
};

/** Second close step (core `closeShift`): only the note, mandatory on a difference. */
export const closeShiftForActor = async (
  db: PrismaClient,
  actor: Actor,
  shiftId: string,
  input: CloseShiftInput
): Promise<ActionResponse<ShiftReport | null>> => {
  const parsed = closeShiftInputSchema.safeParse(input);
  if (!parsed.success) return invalidInput(parsed.error.issues[0]?.message ?? 'Datos inválidos');
  try {
    const report = await db.$transaction(
      async (tx) => buildShiftReport(tx, await closeShift(tx, actor, shiftId, parsed.data)),
      TRANSACTION_OPTIONS
    );
    return { status: 200, message: 'Turno cerrado exitosamente', data: report };
  } catch (error) {
    const known = ruleResponse(error);
    if (known) return known;
    console.error('Error closing shift:', error);
    return internalError();
  }
};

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

/** The actor's shift that is not closed (open or in closing), with the last seller used in it. */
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
