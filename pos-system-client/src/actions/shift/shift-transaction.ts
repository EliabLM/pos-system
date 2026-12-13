import {
  CashMovementType,
  Prisma,
  PrismaClient,
} from '@pos/core/prisma/client';
import { ActionResponse } from '@/interfaces';
import { toBusinessDayKey } from '@/lib/time';
import { ActorError, type Actor } from '@/lib/auth/actor';
import { RuleError } from '@pos/core/errors';
import { ruleErrorResponse, TRANSACTION_OPTIONS } from '../transaction-errors';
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

const invalidInput = (message = 'Datos inválidos') =>
  ({ status: 400, message, data: null }) as const;
const internalError = () =>
  ({ status: 500, message: 'Error interno del servidor', data: null }) as const;

export type { CashMovementWithCreator, ShiftOption, ShiftReport, ShiftWithRelations };

const ruleResponse = (error: unknown) => {
  if (error instanceof RuleError) return ruleErrorResponse(error);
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
  lastSellerId: string | null;
  movements: CashMovementWithCreator[];
}

export const openShiftForActor = async (
  db: PrismaClient,
  actor: Actor,
  input: OpenShiftInput
): Promise<ActionResponse<ShiftWithRelations | null>> => {
  const parsed = openShiftInputSchema.safeParse(input);
  if (!parsed.success) return invalidInput(parsed.error.issues[0]?.message ?? 'Datos inválidos');
  try {
    const shift = await db.$transaction((tx) => openShift(tx, actor, parsed.data), TRANSACTION_OPTIONS);
    return { status: 201, message: 'Turno abierto exitosamente', data: shift };
  } catch (error) {
    const known = ruleResponse(error);
    if (known) return known;
    console.error('Error opening shift:', error);
    return internalError();
  }
};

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

export type ShiftCloseReport = ShiftReport & { cancelledPendingSales: number };

export const closeShiftForActor = async (
  db: PrismaClient,
  actor: Actor,
  shiftId: string,
  input: CloseShiftInput
): Promise<ActionResponse<ShiftCloseReport | null>> => {
  const parsed = closeShiftInputSchema.safeParse(input);
  if (!parsed.success) return invalidInput(parsed.error.issues[0]?.message ?? 'Datos inválidos');
  try {
    const report = await db.$transaction(async (tx) => {
      const { cancelledPendingSales, ...shift } = await closeShift(tx, actor, shiftId, parsed.data);
      return { ...(await buildShiftReport(tx, shift)), cancelledPendingSales };
    }, TRANSACTION_OPTIONS);
    return { status: 200, message: 'Turno cerrado exitosamente', data: report };
  } catch (error) {
    const known = ruleResponse(error);
    if (known) return known;
    console.error('Error closing shift:', error);
    return internalError();
  }
};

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
  date?: Date | string;
  cashRegisterId?: string;
  cursor?: string;
  limit?: number;
}

export interface ShiftsPage {
  items: ShiftWithRelations[];
  nextCursor: string | null;
}

export const SHIFTS_PAGE_SIZE = 50;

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
